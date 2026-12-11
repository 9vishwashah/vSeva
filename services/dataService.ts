import { BRAND } from '@brand';
import { supabase } from './supabase';
import { callFn } from './apiBase';
import { getCached, invalidate, clearAll } from './requestCache';
import { UserProfile, ViharEntry, AreaRoute, UserRole, StatSummary, Organization, ContactNumber, IncidentReport } from '../types';

// Super Admin calls are server-authorised and brand-scoped (netlify/functions/super-admin.js).
async function superAdminCall<T = any>(action: string, extra: Record<string, unknown> = {}, retry = false): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Please sign in again.');
  return callFn<T>('super-admin', {
    headers: { Authorization: `Bearer ${session.access_token}` },
    // siteBrand: a branded site's Super Admin page only shows its own brand (netlify/functions/_shared/adminAuth.js)
    body: { action, ...extra, siteBrand: BRAND.id },
    retry,
  });
}

// Downscales a picked photo so uploads stay small on mobile data.
async function shrinkImage(file: File, maxSide: number, quality: number): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('That file is not a photo we can read.'));
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not prepare the photo.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not prepare the photo.'))), 'image/jpeg', quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// How long a read stays fresh on this device before it is checked again. Changes made anywhere are picked up
// sooner than this by services/dataSync.ts (checked on open, on return, on page moves and every 2 minutes),
// so these are only the fallback for when that check can't run.
const SLOW_TTL = 30 * 60_000;   // members, routes, contacts, settings: change rarely
const ACTIVE_TTL = 10 * 60_000; // Vihar entries, stats, ranks, pending approvals, incidents

// Group reads that used to go through a Netlify Function now run as a Supabase function with the same
// "your own group only" check (scripts/perf_read_rpcs_and_versions.sql): faster, and no Netlify compute.
// If the database function isn't there or fails for an infrastructure reason, the Netlify Function is used.
async function groupRead<T = any>(rpc: string, args: Record<string, unknown>, fn: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(rpc, args);
  if (!error && data !== null && data !== undefined) return data as T;
  if (error?.code === '42501') throw error; // not this person's group: the function would refuse too
  return callFn<T>(fn, { body, retry: true });
}

export const dataService = {

  // --- Profiles & Sevaks ---

  async getProfile(userId: string): Promise<UserProfile | null> {
    return getCached(`profile:${userId}`, async () => {
      const cols = 'id, organization_id, role, full_name, username, mobile, gender, date_of_birth, anniversary_date, blood_group, emergency_number, emergency_contact_name, occupation, occupation_details, address, is_active, last_login_at, created_at, alias, vihar_scope, seva_preferences';
      let { data, error } = await supabase.from('profiles').select(cols).eq('id', userId).single();
      // date_of_birth needs scripts/date_of_birth_birthdays.sql run first; until then sign in without it
      if (error?.code === '42703') {
        ({ data, error } = await supabase.from('profiles').select(cols.replace(', date_of_birth, anniversary_date', '')).eq('id', userId).single());
      }

      if (error || !data) {
        // Never cached: offline, or a refused read (e.g. while the login is refreshing, the database sees a
        // signed-out request and returns no row). getCached then uses the copy kept on this device, if any;
        // without one the caller gets null, as before.
        throw error || new Error('Profile not found');
      }
      return data as UserProfile;
    }, SLOW_TTL, { persist: true }).catch(err => {
      console.error('Error fetching profile:', err);
      return null;
    });
  },

  // Fetched separately from getProfile (not on the login-critical path) since it
  // needs scripts/add_yearly_goal.sql run first. Falls back to 25 if that
  // migration hasn't been applied yet, or on any other error.
  async getYearlyGoal(userId: string): Promise<number> {
    return getCached(`yearlyGoal:${userId}`, async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('yearly_goal')
          .eq('id', userId)
          .single();
        if (!error && data && typeof (data as any).yearly_goal === 'number') {
          return (data as any).yearly_goal;
        }
      } catch {
        // ignore — column likely doesn't exist yet
      }
      return 25;
    }, SLOW_TTL, { persist: true });
  },

  // Same defensive pattern as getYearlyGoal — fetched separately from
  // getProfile so a missing scripts/add_avatar_url.sql migration can never
  // break login. Returns null (→ initials fallback) on any error.
  async getAvatarUrl(userId: string): Promise<string | null> {
    return getCached(`avatarUrl:${userId}`, async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('avatar_url')
        .eq('id', userId)
        .single();
      if (error || !data) throw error || new Error('No profile row'); // a failed read is not "no photo": never cached
      return typeof (data as any).avatar_url === 'string' ? (data as any).avatar_url : null;
    }, SLOW_TTL, { persist: true }).catch(() => null);
  },

  async uploadAvatar(userId: string, file: File): Promise<string> {
    const fileExt = file.name.split('.').pop() || 'jpg';
    const filePath = `${userId}/avatar_${Date.now()}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(filePath, file, { cacheControl: '3600' });
    if (uploadError) throw uploadError;

    const { data } = supabase.storage.from('avatars').getPublicUrl(filePath);
    const publicUrl = data.publicUrl;

    const { error: updateError } = await supabase
      .from('profiles')
      .update({ avatar_url: publicUrl })
      .eq('id', userId);
    if (updateError) throw updateError;

    invalidate(userId);
    return publicUrl;
  },

  async getPublicProfile(username: string): Promise<Partial<UserProfile> | null> {
    return getCached(`publicProfile:${username}`, async () => {
      // 1. Attempt RPC first (bypasses RLS for unauthenticated QR code scans)
      const { data: rpcData, error: rpcError } = await supabase.rpc('get_public_sevak_profile', { p_username: username });

      if (!rpcError && rpcData && rpcData.length > 0) {
         return rpcData[0];
      }

      // 2. Fallback if RPC isn't deployed yet (works if logged in, but fails for public scans due to RLS)
      const { data, error } = await supabase
        .from('profiles')
        .select('full_name, organization_id, is_active, blood_group, mobile, emergency_number, emergency_contact_name, address, gender, role')
        .eq('username', username)
        .single();

      if (error) {
        console.warn("Could not fetch public profile:", error.message);
        return null;
      }
      return data;
    }, 30_000);
  },

  async getOrganization(orgId: string): Promise<Organization | null> {
    if (!orgId) return null;
    // A read that fails (e.g. at app start while the login is still being refreshed, when the database sees a
    // signed-out request and returns no row) must never be cached: it used to be saved on the device as "no
    // group", and the change check then kept that copy, so the Profile and ID card showed the group's ID instead
    // of its name. The fetch now throws on failure (getCached never caches a failure) and this returns null
    // without saving it. The key has a version so copies saved by the old code are not read.
    return getCached(`org:v3:${orgId}`, async () => {
      // vice_captain_mobile needs scripts/add_vice_captain_mobile.sql: until then read without it
      const { data: withPin, error: pinError } = await supabase
        .from('organizations')
        .select('id, name, city, town, pincode, created_by, vice_captain_name, vice_captain_mobile')
        .eq('id', orgId)
        .single();
      if (!pinError) return withPin as Organization;

      const { data, error } = await supabase
        .from('organizations')
        .select('id, name, city, town, created_by, vice_captain_name, vice_captain_mobile')
        .eq('id', orgId)
        .single();

      if (!error) return data as Organization;

      const { data: noMobile, error: noMobileError } = await supabase
        .from('organizations')
        .select('id, name, city, town, created_by, vice_captain_name')
        .eq('id', orgId)
        .single();
      if (!noMobileError) return noMobile as Organization;

      // town/vice_captain_name need scripts/add_vice_captain_name.sql run first —
      // fall back to the original narrow select rather than breaking org name/city
      // everywhere until the migration runs.
      const { data: fallbackData, error: fallbackError } = await supabase
        .from('organizations')
        .select('id, name, city, created_by')
        .eq('id', orgId)
        .single();

      if (fallbackError || !fallbackData) throw new Error(`Could not fetch org details: ${fallbackError?.message || 'no row'}`);
      return fallbackData as Organization;
    }, SLOW_TTL, { persist: true }).catch(err => {
      console.warn(err?.message || err);
      return null;
    });
  },

  async updateOrgLeadership(updates: { captainName?: string; viceCaptainName?: string; viceCaptainMobile?: string; captainMobile?: string; groupName?: string; city?: string; town?: string; pincode?: string }): Promise<void> {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error('Admin session required. Please login again.');

    try {
      await callFn('update-org-leadership', {
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: updates,
      });
    } catch (e: any) {
      throw new Error(e?.message || 'Failed to update organization details.');
    }
    clearAll(); // no orgId in scope here — this is a rare admin action, a full clear is cheap
  },

  async getOrgSevaks(orgId: string): Promise<UserProfile[]> {
    return getCached(`orgSevaks:${orgId}`, async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, organization_id, role, full_name, username, mobile, gender, date_of_birth, anniversary_date, blood_group, emergency_number, emergency_contact_name, occupation, occupation_details, address, is_active, last_login_at, created_at, avatar_url, alias, vihar_scope, seva_preferences')
        .eq('organization_id', orgId)
        .eq('role', 'sevak')
        .eq('is_active', true);

      if (!error) return data as UserProfile[];

      // avatar_url / date_of_birth need their scripts run first — fall back to the
      // original select rather than breaking the whole Organization Members list.
      const { data: fallbackData, error: fallbackError } = await supabase
        .from('profiles')
        .select('id, organization_id, role, full_name, username, mobile, gender, blood_group, emergency_number, address, is_active, last_login_at, created_at')
        .eq('organization_id', orgId)
        .eq('role', 'sevak')
        .eq('is_active', true);

      if (fallbackError) throw fallbackError;
      return fallbackData as UserProfile[];
    }, SLOW_TTL, { persist: true });
  },

  async getAllOrgUsers(orgId: string, includeInactive: boolean = false): Promise<UserProfile[]> {
    return getCached(`allOrgUsers:${orgId}:${includeInactive}`, async () => {
      let query = supabase
        .from('profiles')
        .select('*')
        .eq('organization_id', orgId);

      if (!includeInactive) {
        query = query.eq('is_active', true);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data as UserProfile[];
    }, SLOW_TTL, { persist: true });
  },

  // --- Super Admin ---

  // Publishes the public Vihar route directory file (netlify/functions/route-directory.js). Super Admin only.
  // Public website data (netlify/functions/route-directory.js). part: 'leaderboard' | 'routes' | 'map' (look up new
  // map places, then publish both files) | 'all'.
  async refreshRouteDirectory(part: 'all' | 'leaderboard' | 'routes' | 'map' = 'all'): Promise<{ generatedAt: string; part?: string; stats: { routes: number; groups: number; cities: number; sevaks?: number; mapped?: number; routesPlaced?: number; placesLeft?: number } }> {
    return callFn('route-directory', { body: { action: 'refresh', part }, timeoutMs: 60000 });
  },

  async getSuperAdminScope(): Promise<{ email: string; all: boolean; brands: string[]; owner?: boolean }> {
    return superAdminCall('whoami', {}, true);
  },

  async getPendingRegistrationRequests(): Promise<any[]> {
    return superAdminCall<any[]>('pending', {}, true);
  },

  async rejectRegistrationRequest(id: string): Promise<void> {
    await superAdminCall('reject', { id });
  },

  // Everything the Super Admin dashboard shows, in ONE request: the caller's scope, pending Captain requests, and every
  // group's activity with its Captain (netlify/functions/super-admin.js 'dashboard'). Server-scoped to the caller's brand.
  async getSuperAdminDashboard(): Promise<{ scope: { email: string; all: boolean; brands: string[]; owner?: boolean }; pending: any[]; stats: any[]; totals?: Record<string, { groups: number; sevaks: number; vihars: number; pending: number }> | null }> {
    return superAdminCall('dashboard', {}, true);
  },

  // Super Admin → "Edit WhatsApp messages": saves one message for this site's brand (empty text = built-in wording).
  // Returns every changed message. Platform owner only, checked on the server.
  async saveMessageTemplate(key: string, text: string): Promise<Record<string, string>> {
    return (await superAdminCall<{ templates: Record<string, string> }>('save_template', { key, text })).templates;
  },

  // Super Admin → "Open as Captain": signs this browser into the Captain's account with a one-time token from the
  // server (checked and recorded there). The Super Admin session is replaced; the page then reloads into the app.
  async openAsCaptain(userId: string): Promise<{ name: string; orgName: string }> {
    const res = await superAdminCall<{ tokenHash: string; email: string; name: string; orgName: string }>('open_as', { userId });
    const { data: { session } } = await supabase.auth.getSession();
    const adminEmail = session?.user?.email || '';
    let { error } = await supabase.auth.verifyOtp({ token_hash: res.tokenHash, type: 'magiclink' });
    if (error) ({ error } = await supabase.auth.verifyOtp({ token_hash: res.tokenHash, type: 'email' }));
    if (error) throw error;
    try {
      sessionStorage.setItem('openedAs', JSON.stringify({ name: res.name, orgName: res.orgName, adminEmail }));
    } catch { /* optional: only drives the "viewing as" banner */ }
    clearAll();
    return { name: res.name, orgName: res.orgName };
  },

  // Super Admin → WhatsApp reminders (platform owner only; see netlify/functions/_shared/whatsappAdmin.js)
  async superAdminWhatsApp<T = any>(action: string, params: Record<string, unknown> = {}): Promise<T> {
    return superAdminCall<T>(action, params);
  },

  // A Sevak's own WhatsApp opt-in. null when WhatsApp reminders are not set up (not migrated / not offered).
  async getMyWhatsAppStatus(): Promise<{ org_enabled: boolean; opted_in: boolean; consent_at: string | null } | null> {
    const { data, error } = await supabase.rpc('get_my_whatsapp_status');
    if (error) return null;
    return (Array.isArray(data) ? data[0] : data) ?? null;
  },

  async setMyWhatsAppOptIn(optIn: boolean): Promise<void> {
    const { error } = await supabase.rpc('set_my_whatsapp_opt_in', { p_opt_in: optIn });
    if (error) throw new Error(error.message || 'Could not save your WhatsApp choice');
  },

  // The Captain's name for the signed-in user's own organisation (a Sevak can't read other profiles).
  // Returns '' if it can't be found.
  async getMyCaptainName(): Promise<string> {
    return getCached('myCaptainName', async () => {
      const { data, error } = await supabase.rpc('get_my_org_captain');
      if (error) { console.warn('Could not load Captain name:', error.message); return ''; }
      return (Array.isArray(data) ? data[0]?.full_name : (data as any)?.full_name) || '';
    }, SLOW_TTL, { persist: true });
  },

  async getDashboardStats(orgId: string) {
    return getCached(`dashboardStats:${orgId}`, async () => {
      try {
        return await groupRead('get_dashboard_stats', { p_org: orgId }, 'get-dashboard-stats', { orgId });
      } catch (e: any) {
        throw new Error(e?.message || "Failed to fetch dashboard stats");
      }
    }, ACTIVE_TTL, { persist: true });
  },

  async getSevakNameMap(orgId: string): Promise<Record<string, string>> {
    // A failed read is never cached (an empty list was saved before; "v2" skips such copies)
    return getCached(`sevakNameMap:v2:${orgId}`, () =>
      groupRead<Record<string, string>>('get_sevak_names', { p_org: orgId }, 'get-sevak-names', { orgId }),
    SLOW_TTL, { persist: true }).catch(() => {
      console.warn("Failed to fetch secure sevak name config via serverless");
      return {} as Record<string, string>;
    });
  },

  // Username -> avatar_url, same shape/scope as getSevakNameMap. Kept separate
  // so callers of getSevakNameMap (which expect plain string values) are
  // never affected by adding this.
  async getSevakAvatarMap(orgId: string): Promise<Record<string, string>> {
    return getCached(`sevakAvatarMap:v2:${orgId}`, () =>
      groupRead<Record<string, string>>('get_sevak_avatars', { p_org: orgId }, 'get-sevak-avatars', { orgId }),
    SLOW_TTL, { persist: true }).catch(() => {
      console.warn("Failed to fetch secure sevak avatar map via serverless");
      return {} as Record<string, string>;
    });
  },

  async getOrgSevakContacts(orgId: string): Promise<Record<string, { full_name: string; mobile: string; avatar_url?: string | null; role?: string; is_active?: boolean }>> {
    return getCached(`orgSevakContacts:${orgId}`, async () => {
      try {
        return await groupRead<Record<string, any>>('get_org_sevak_contacts', { p_org: orgId }, 'get-org-sevak-contacts', { orgId });
      } catch (e) {
        console.warn("Failed to fetch secure sevak contacts via serverless");
        return {};
      }
    }, SLOW_TTL, { persist: true });
  },

  // profiles has no "same org" SELECT policy — a Sevak's session can only read
  // their own row. Used by the Vihar Sevak picker so a Sevak submitting an entry
  // can still search/select org-mates by name; returns only username/full_name/
  // gender (never mobile/blood group/emergency contact/address).
  async getOrgRoster(orgId: string, includeInactive: boolean = false): Promise<Pick<UserProfile, 'username' | 'full_name' | 'gender' | 'avatar_url' | 'alias'>[]> {
    return getCached(`orgRoster:v2:${orgId}:${includeInactive}`, () =>
      groupRead<any[]>('get_org_roster', { p_org: orgId, p_include_inactive: includeInactive }, 'get-org-roster', { orgId, includeInactive }),
    SLOW_TTL, { persist: true }).catch(() => {
      console.warn("Failed to fetch org roster via serverless");
      return [] as any[];
    });
  },

  // Same data as getOrgRoster (username/full_name/gender), via a plain
  // Postgres RPC instead of the Netlify function — used specifically where
  // that data feeds a leaderboard/participation split that would otherwise
  // silently render "empty" (rather than visibly error) if the serverless
  // fetch ever failed for infra reasons (deployment, env vars, CORS on
  // native). Throws on failure instead of swallowing it, so callers surface
  // a real error rather than a quietly-wrong empty leaderboard.
  async getOrgRosterForStats(orgId: string, includeInactive: boolean = false): Promise<{ username: string; full_name: string; gender: string | null }[]> {
    return getCached(`orgRosterForStats:${orgId}:${includeInactive}`, async () => {
      const { data, error } = await supabase.rpc('get_org_roster_for_stats', {
        p_organization_id: orgId,
        p_include_inactive: includeInactive,
      });
      if (error) throw error;
      return (data || []) as { username: string; full_name: string; gender: string | null }[];
    }, SLOW_TTL, { persist: true });
  },

  async createSevak(
    adminOrgId: string,
    sevakData: { fullName: string; mobile: string; gender: string; bloodGroup?: string; emergencyNumber?: string; address?: string; alias?: string }
  ) {
    // 1. Username = the name in lowercase letters/digits. Both apps (vSeva and Shraman Seva Group) share one
    // login system, so two different people can have the same name: the server then picks the next free
    // username (alpeshshah2, alpeshshah3, ...). Only the same name AND the same mobile number is refused.
    const cleanName = sevakData.fullName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');
    if (cleanName.length < 2) throw new Error('Please enter the Sevak\'s full name.');
    let username = cleanName;
    const password = sevakData.mobile;

    // 2. Get Admin Session (REQUIRED)
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();

    if (sessionError || !session?.access_token) {
      throw new Error('Admin session not found. Please login again.');
    }

    // 3. Create Auth User via Netlify Function (ADMIN ONLY). Never retried —
    // a retry after an ambiguous timeout could create two auth users for one
    // Sevak.
    let newUserId: string | undefined;
    try {
      const result = await callFn<{ user_id?: string; username?: string }>('create-user', {
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: {
          username_base: cleanName,
          mobile: sevakData.mobile,
          password: password,
          user_metadata: {
            full_name: sevakData.fullName,
            role: UserRole.SEVAK,
            organization_id: adminOrgId
          }
        },
      });
      newUserId = result.user_id;
      if (result.username) username = result.username;
    } catch (e: any) {
      throw new Error(e?.message || 'Could not create login credentials.');
    }

    if (!newUserId) {
      throw new Error('No User ID returned from auth creation');
    }

    // 4. Create Profile (RLS-protected, admin allowed)
    const { error: profileError } = await supabase
      .from('profiles')
      .insert({
        id: newUserId,
        organization_id: adminOrgId,
        role: UserRole.SEVAK,
        full_name: sevakData.fullName,
        username: username,
        mobile: sevakData.mobile,
        gender: sevakData.gender,
        blood_group: sevakData.bloodGroup,
        emergency_number: sevakData.emergencyNumber,
        address: sevakData.address,
        alias: sevakData.alias?.trim() || null,
        is_active: true,
      });

    if (profileError) throw profileError;

    // 5. Create Sevak Record
    const { error: sevakError } = await supabase
      .from('sevaks')
      .insert({
        id: newUserId,
        organization_id: adminOrgId,
      });

    if (sevakError) throw sevakError;

    invalidate(adminOrgId);
    return { username, password };
  },

  async deleteSevak(userId: string) {
    const { data: { session } } = await supabase.auth.getSession();

    // Call Netlify function to delete from Auth (service role required).
    // Never retried — delete is not safely repeatable.
    try {
      await callFn('delete-user', {
        headers: { Authorization: `Bearer ${session?.access_token || ''}` },
        body: { user_id: userId },
      });
    } catch (e: any) {
      throw new Error(e?.message || "Failed to delete user");
    }

    // Optionally delete from public profiles if cascade isn't set up
    // We attempt it, but ignore 404s or permissions issues if auth delete succeeded
    await supabase.from('profiles').delete().eq('id', userId);

    clearAll(); // no orgId in scope here — rare admin action, a full clear is cheap
    return true;
  },

  async updateSevakDetails(userId: string, updates: { mobile?: string; dateOfBirth?: string; anniversaryDate?: string | null; bloodGroup?: string; emergencyNumber?: string; emergencyContactName?: string; address?: string; gender?: string; occupation?: string; occupationDetails?: string; alias?: string; viharScope?: string; sevaPreferences?: string[] }) {
    const { data: { session } } = await supabase.auth.getSession();

    if (!session?.access_token) {
      throw new Error('Admin session not found. Please login again.');
    }

    // 1. Call Netlify function to update Auth password if mobile changed.
    // Never retried — not safely repeatable.
    if (updates.mobile) {
      try {
        await callFn('update-user-phone', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          body: { user_id: userId, new_mobile: updates.mobile },
        });
      } catch (e: any) {
        throw new Error(e?.message || 'Could not update contact number in Auth.');
      }
    }

    // 2. Update Profile table using secure RPC
    const { error: rpcError } = await supabase.rpc('update_sevak_profile_by_admin', {
      p_target_user_id: userId,
      p_mobile: updates.mobile !== undefined ? updates.mobile : null,
      p_age: null,
      p_date_of_birth: updates.dateOfBirth || null,
      p_blood_group: updates.bloodGroup !== undefined ? updates.bloodGroup : null,
      p_emergency_number: updates.emergencyNumber !== undefined ? updates.emergencyNumber : null,
      p_address: updates.address !== undefined ? updates.address : null,
      p_gender: updates.gender !== undefined ? updates.gender : null,
      p_emergency_contact_name: updates.emergencyContactName !== undefined ? updates.emergencyContactName : null,
      p_occupation: updates.occupation !== undefined ? updates.occupation : null,
      p_occupation_details: updates.occupationDetails !== undefined ? updates.occupationDetails : null,
      p_alias: updates.alias !== undefined ? updates.alias : null,
      p_vihar_scope: updates.viharScope !== undefined ? updates.viharScope : null,
      p_seva_preferences: updates.sevaPreferences !== undefined ? updates.sevaPreferences : null,
    });

    // Anniversary: its own small call (scripts/anniversary_edit.sql); null clears it
    if (!rpcError && updates.anniversaryDate !== undefined) {
      const { error: annErr } = await supabase.rpc('set_sevak_anniversary_by_admin', { p_target_user_id: userId, p_anniversary: updates.anniversaryDate || null });
      if (annErr) throw annErr;
    }

    if (rpcError) {
      console.error("RPC Error:", rpcError);

      // Fallback: direct table update when RPC signature mismatch (PGRST202) or missing
      if (rpcError.code === 'PGRST202' || (rpcError.message && rpcError.message.includes('Could not find the function'))) {
        console.warn("RPC signature mismatch — falling back to direct profile update. Run scripts/fix_update_sevak_rpc.sql in Supabase SQL Editor to fix permanently.");

        const directUpdates: Record<string, any> = {};
        if (updates.mobile !== undefined)          directUpdates.mobile           = updates.mobile;
        if (updates.dateOfBirth)                   directUpdates.date_of_birth    = updates.dateOfBirth;
        if (updates.bloodGroup !== undefined)      directUpdates.blood_group      = updates.bloodGroup;
        if (updates.emergencyNumber !== undefined) directUpdates.emergency_number = updates.emergencyNumber;
        if (updates.address !== undefined)         directUpdates.address          = updates.address;
        if (updates.gender !== undefined)          directUpdates.gender           = updates.gender;
        if (updates.emergencyContactName !== undefined) directUpdates.emergency_contact_name = updates.emergencyContactName || null;
        if (updates.occupation !== undefined)      directUpdates.occupation       = updates.occupation || null;
        if (updates.occupationDetails !== undefined) directUpdates.occupation_details = updates.occupationDetails || null;
        if (updates.alias !== undefined)           directUpdates.alias            = updates.alias.trim() || null;
        if (updates.viharScope !== undefined)      directUpdates.vihar_scope      = updates.viharScope || null;
        if (updates.sevaPreferences !== undefined) directUpdates.seva_preferences = updates.sevaPreferences.length ? updates.sevaPreferences : null;

        const { error: directError } = await supabase
          .from('profiles')
          .update(directUpdates)
          .eq('id', userId);

        if (directError) {
          console.error("Direct update also failed:", directError);
          throw new Error("Could not update profile. Please contact your administrator.");
        }

        invalidate(userId);
        return true;
      }

      throw rpcError;
    }

    invalidate(userId);
    return true;
  },

  async updateOwnProfile(updates: { dateOfBirth?: string | null; anniversaryDate?: string | null; bloodGroup?: string; emergencyNumber?: string; emergencyContactName?: string; address?: string; occupation?: string; occupationDetails?: string; yearlyGoal?: number; viharScope?: string; sevaPreferences?: string[] }) {
    const { data: { session } } = await supabase.auth.getSession();
    const selfId = session?.user?.id;

    // Date of birth directly (not covered by the existing RPC); null clears it
    if (updates.dateOfBirth !== undefined && selfId) {
      const { error: dobError } = await supabase
        .from('profiles')
        .update({ date_of_birth: updates.dateOfBirth || null })
        .eq('id', selfId);
      if (dobError) {
        console.error('updateOwnProfile date_of_birth error:', dobError);
        throw dobError;
      }
    }

    // Anniversary directly, like the date of birth; null clears it
    if (updates.anniversaryDate !== undefined && selfId) {
      const { error: annError } = await supabase
        .from('profiles')
        .update({ anniversary_date: updates.anniversaryDate || null })
        .eq('id', selfId);
      if (annError) {
        console.error('updateOwnProfile anniversary_date error:', annError);
        throw annError;
      }
    }

    // yearly_goal is a separate call: needs scripts/add_yearly_goal.sql run first,
    // and its failure (column not yet migrated) must not block date of birth/blood group/etc.
    if (updates.yearlyGoal !== undefined && selfId) {
      const { error: goalError } = await supabase
        .from('profiles')
        .update({ yearly_goal: updates.yearlyGoal })
        .eq('id', selfId);
      if (goalError) {
        console.warn('updateOwnProfile yearly_goal error (has scripts/add_yearly_goal.sql been run?):', goalError);
      }
    }

    const { error } = await supabase.rpc('update_own_profile', {
      p_blood_group:      updates.bloodGroup      ?? '',
      p_emergency_number: updates.emergencyNumber ?? '',
      p_address:          updates.address         ?? '',
      // new fields: undefined/null = leave as is, '' = clear
      p_emergency_contact_name: updates.emergencyContactName ?? null,
      p_occupation:             updates.occupation ?? null,
      p_occupation_details:     updates.occupationDetails ?? null,
      // Shraman Seva Group: '' / [] = clear
      p_vihar_scope:            updates.viharScope ?? null,
      p_seva_preferences:       updates.sevaPreferences ?? null,
    });
    if (error) {
      console.error('updateOwnProfile RPC error:', error);
      throw error;
    }
    if (selfId) invalidate(selfId);
    return true;
  },

  // The server builds the org + Captain from the stored request (and checks the
  // caller's brand scope), so only the request id is sent.
  async approveOrgAdmin(requestId: string) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error("Admin session required");

    // Call Secure Netlify Function. Never retried — would create a second org/admin.
    try {
      await callFn('approve-org', {
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: { requestId, siteBrand: BRAND.id },
      });
    } catch (e: any) {
      throw new Error(e?.message || "Failed to approve organization");
    }

    clearAll(); // creates a brand new org — nothing scoped to invalidate against
    return true;
  },

  // --- Routes & Areas ---

  async getRoutes(orgId?: string): Promise<AreaRoute[]> {
    return getCached(`routes:${orgId || 'all'}`, async () => {
      let query = supabase.from('area_routes').select('*');
      if (orgId) {
        query = query.eq('organization_id', orgId);
      }
      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    }, SLOW_TTL, { persist: true });
  },

  // Short forms for long place names (e.g. "SP" for "SHREE PARSHWANATH ROAD"), one per place per group, so place
  // pickers can be searched by them. Returns { placeName: alias }; an empty map if none (or the table is missing).
  async getPlaceAliases(orgId: string): Promise<Record<string, string>> {
    return getCached(`placeAliases:v2:${orgId}`, async () => {
      const { data, error } = await supabase.from('place_aliases').select('place_name, alias').eq('organization_id', orgId);
      if (error) throw error; // never cached
      return Object.fromEntries((data || []).map((r: { place_name: string; alias: string }) => [r.place_name, r.alias]));
    }, SLOW_TTL, { persist: true }).catch((err: any) => {
      console.warn('Could not load place aliases:', err?.message || err);
      return {} as Record<string, string>;
    });
  },

  // Captain only (RLS). An empty alias removes it.
  async setPlaceAlias(orgId: string, placeName: string, alias: string) {
    const clean = alias.trim().toUpperCase();
    const { error } = clean
      ? await supabase.from('place_aliases').upsert(
          { organization_id: orgId, place_name: placeName, alias: clean },
          { onConflict: 'organization_id,place_name' },
        )
      : await supabase.from('place_aliases').delete().eq('organization_id', orgId).eq('place_name', placeName);
    if (error) throw error;
    invalidate(orgId);
    return clean;
  },

  async getDistance(from: string, to: string, orgId?: string): Promise<number> {
    return getCached(`distance:${from}:${to}:${orgId || ''}`, async () => {
      let query = supabase
        .from('area_routes')
        .select('distance_km, via')
        .eq('from_name', from)
        .eq('to_name', to);

      if (orgId) {
        query = query.eq('organization_id', orgId);
      }

      // "A -> B" and "A -> B via C" can both exist; the direct one sets the distance when there is one.
      const { data } = await query.order('via', { ascending: true, nullsFirst: true }).limit(1);

      return data && data[0] ? data[0].distance_km : 0;
    }, SLOW_TTL);
  },

  async addRoute(route: Omit<AreaRoute, 'id' | 'created_at'>) {
    const { data, error } = await supabase
      .from('area_routes')
      .insert(route)
      .select()
      .single();

    if (error) {
      // Handle unique violation gracefully if needed, or let UI handle it
      throw error;
    }

    // Auto-update any existing Vihar Entries that have these locations but 0 km (or any km really).
    // Only a direct route does this; a "via" variant is an alternative and must not overwrite entries.
    if (data && data.organization_id && !data.via) {
      await supabase
        .from('vihar_entries')
        .update({ distance_km: route.distance_km })
        .eq('organization_id', data.organization_id)
        .eq('vihar_from', route.from_name)
        .eq('vihar_to', route.to_name);

      // Optionally update the reverse direction too if needed, but strict matching is better
      await supabase
        .from('vihar_entries')
        .update({ distance_km: route.distance_km })
        .eq('organization_id', data.organization_id)
        .eq('vihar_from', route.to_name)
        .eq('vihar_to', route.from_name);

      invalidate(data.organization_id);
    }

    return data;
  },

  async deleteRoute(routeId: number) {
    const { error } = await supabase
      .from('area_routes')
      .delete()
      .eq('id', routeId);

    if (error) throw error;
    clearAll(); // no orgId in scope here — rare action, a full clear is cheap
    return true;
  },

  async updateRoute(id: number, updates: Partial<AreaRoute>) {
    const { data, error } = await supabase
      .from('area_routes')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    // Auto-update existing Vihar Entries if distance has changed (direct routes only, as in addRoute)
    if (data && data.organization_id && updates.distance_km !== undefined && !data.via) {
      await supabase
        .from('vihar_entries')
        .update({ distance_km: updates.distance_km })
        .eq('organization_id', data.organization_id)
        .eq('vihar_from', data.from_name)
        .eq('vihar_to', data.to_name);

      await supabase
        .from('vihar_entries')
        .update({ distance_km: updates.distance_km })
        .eq('organization_id', data.organization_id)
        .eq('vihar_from', data.to_name)
        .eq('vihar_to', data.from_name);
    }

    if (data && data.organization_id) invalidate(data.organization_id);
    return data;
  },

  // --- Vihar Entries ---

  async createViharEntry(entry: ViharEntry) {
    const safeEntry = entry as any;
    // No status set here — the DB column defaults to 'approved', so a Captain's
    // direct entry becomes official immediately, exactly as it did before this feature.
    const { data, error } = await supabase
      .from('vihar_entries')
      .insert(safeEntry)
      .select()
      .single();

    if (error) throw error;

    // Best-effort: notify the selected Vihar Sevaks that their Vihar was recorded.
    // Fire-and-forget so a notification hiccup never blocks the Captain's save.
    supabase.rpc('notify_vihar_participants', { p_entry_id: data.id }).then(({ error: notifyErr }) => {
      if (notifyErr) console.warn('Failed to notify Vihar participants:', notifyErr.message);
    });

    if (data?.organization_id) invalidate(data.organization_id);
    return data;
  },

  // Sevak-submitted Vihar entry. Always lands as 'pending' — only a Captain's
  // approve_vihar_entry RPC can turn it into an official record.
  // Optional Vihar photo: shrunk on the device (longest side 1600 px, JPEG) and stored under the group's
  // folder in the "vihar-photos" bucket. Returns the public URL saved on the entry.
  async uploadViharPhoto(orgId: string, file: File): Promise<string> {
    const blob = await shrinkImage(file, 1600, 0.82);
    const path = `${orgId}/${Date.now()}_${Math.random().toString(36).slice(2, 10)}.jpg`;
    const { error } = await supabase.storage
      .from('vihar-photos')
      .upload(path, blob, { cacheControl: '31536000', contentType: 'image/jpeg' });
    if (error) throw error;
    return supabase.storage.from('vihar-photos').getPublicUrl(path).data.publicUrl;
  },

  async submitViharEntry(entry: ViharEntry) {
    const payload = { ...(entry as any), status: 'pending' };
    const { data, error } = await supabase
      .from('vihar_entries')
      .insert(payload)
      .select()
      .single();

    if (error) throw error;

    // Best-effort: let the org's Captains know a submission is awaiting review.
    supabase.rpc('notify_captains_new_vihar_submission', { p_entry_id: data.id }).then(({ error: notifyErr }) => {
      if (notifyErr) console.warn('Failed to notify Captains of new submission:', notifyErr.message);
    });

    if (data?.organization_id) invalidate(data.organization_id);
    return data;
  },

  async getEntries(orgId: string): Promise<ViharEntry[]> {
    return getCached(`entries:${orgId}`, async () => {
      // Only official (approved) Vihars feed stats, KPIs, leaderboard and exports.
      const { data, error } = await supabase
        .from('vihar_entries')
        .select('id, organization_id, created_by, vihar_date, group_sadhu, group_sadhvi, no_sadhubhagwan, no_sadhvijibhagwan, vihar_from, vihar_to, sevaks, notes, wheelchair, wheelchair_sevaks, car_seva, car_seva_sevaks, distance_km, haversine_km, vihar_type, samuday, created_at, status, reviewed_by, reviewed_at, photo_url, no_mumukshu, mukhya_bhagwant, route_kind')
        .eq('organization_id', orgId)
        .eq('status', 'approved')
        .order('vihar_date', { ascending: false });

      if (error) throw error;
      return data as ViharEntry[];
    }, ACTIVE_TTL, { persist: true });
  },

  // Org-wide (vihar_date, distance_km, sevaks) only — for rank/leaderboard
  // computation. getEntries() above is RLS-limited for a Sevak caller to
  // just their own participation rows (sevak_can_read_own_entries), which
  // silently breaks any client-side ranking built on top of it — every
  // Sevak's "whole org" would really just be themselves. This goes through
  // a narrow SECURITY DEFINER RPC scoped to the caller's own org instead.
  async getOrgEntriesForRanking(orgId: string): Promise<ViharEntry[]> {
    return getCached(`entriesForRanking:${orgId}`, async () => {
      const { data, error } = await supabase.rpc('get_org_entries_for_ranking', {
        p_organization_id: orgId,
        p_from: null,
        p_to: null,
      });
      if (error) throw error;
      return (data || []) as ViharEntry[];
    }, ACTIVE_TTL, { persist: true });
  },

  async getSevakEntries(username: string): Promise<ViharEntry[]> {
    return getCached(`sevakEntries:${username}`, async () => {
      // We filter where the username is in the text[] array 'sevaks'
      const { data, error } = await supabase
        .from('vihar_entries')
        .select('*')
        .eq('status', 'approved')
        .contains('sevaks', [username])
        .order('vihar_date', { ascending: false });

      if (error) throw error;
      return data as ViharEntry[];
    }, ACTIVE_TTL, { persist: true });
  },

  // A Sevak's own Vihar history: their own submissions (any status — pending/approved/
  // rejected) plus any already-approved entry a Captain added them to. Used by the
  // Sevak-facing "My Vihars" screen so a pending submission is still visible to its
  // submitter even though getEntries() above excludes it from official stats.
  async getMyViharEntries(orgId: string, userId: string, username: string): Promise<ViharEntry[]> {
    return getCached(`myViharEntries:${orgId}:${userId}`, async () => {
      const [ownSubmissions, participantEntries] = await Promise.all([
        supabase.from('vihar_entries').select('*').eq('organization_id', orgId).eq('created_by', userId),
        supabase.from('vihar_entries').select('*').eq('organization_id', orgId).eq('status', 'approved').contains('sevaks', [username]),
      ]);

      if (ownSubmissions.error) throw ownSubmissions.error;
      if (participantEntries.error) throw participantEntries.error;

      const byId = new Map<number, ViharEntry>();
      [...(ownSubmissions.data || []), ...(participantEntries.data || [])].forEach((e: any) => byId.set(e.id, e));

      return Array.from(byId.values()).sort((a, b) => (a.vihar_date < b.vihar_date ? 1 : -1));
    }, ACTIVE_TTL, { persist: true });
  },

  // --- Vihar Approval Workflow (Captain review) ---

  async getPendingViharEntries(orgId: string): Promise<ViharEntry[]> {
    return getCached(`pendingViharEntries:${orgId}`, async () => {
      const { data, error } = await supabase
        .from('vihar_entries')
        .select('*')
        .eq('organization_id', orgId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data as ViharEntry[];
    }, ACTIVE_TTL, { persist: true });
  },

  async approveViharEntry(entryId: number): Promise<ViharEntry> {
    const { data, error } = await supabase.rpc('approve_vihar_entry', { p_entry_id: entryId });
    if (error) throw error;
    if ((data as any)?.organization_id) invalidate((data as any).organization_id);
    return data as ViharEntry;
  },

  async rejectViharEntry(entryId: number, reason?: string): Promise<ViharEntry> {
    const { data, error } = await supabase.rpc('reject_vihar_entry', { p_entry_id: entryId, p_reason: reason || null });
    if (error) throw error;
    if ((data as any)?.organization_id) invalidate((data as any).organization_id);
    return data as ViharEntry;
  },

  async deleteViharEntry(entryId: number) {
    const { error } = await supabase
      .from('vihar_entries')
      .delete()
      .eq('id', entryId);

    if (error) throw error;
    clearAll(); // no orgId in scope here — a full clear is cheap for this rare action
    return true;
  },

  async updateViharEntry(entryId: number, updates: Partial<ViharEntry>) {
    const { data, error } = await supabase
      .from('vihar_entries')
      .update(updates as any)
      .eq('id', entryId)
      .select()
      .single();

    if (error) throw error;
    if (data?.organization_id) invalidate(data.organization_id);
    return data;
  },

  // --- Analytics ---

  calculateStats: (entries: ViharEntry[], currentUsername?: string, nameMap?: Record<string, string>): StatSummary => {
    let totalKm = 0;
    let totalSadhu = 0;
    let totalSadhvi = 0;
    let longestVihar = 0;
    const synergyMap: Record<string, number> = {};

    entries.forEach(e => {
      const km = Number(e.distance_km || 0);
      totalKm += km;
      totalSadhu += e.no_sadhubhagwan || 0;
      totalSadhvi += e.no_sadhvijibhagwan || 0;
      if (km > longestVihar) longestVihar = km;

      // Synergy Calculation
      if (currentUsername && e.sevaks) {
        e.sevaks.forEach(sevak => {
          if (sevak !== currentUsername) {
            synergyMap[sevak] = (synergyMap[sevak] || 0) + 1;
          }
        });
      }
    });

    // Find highest synergy
    let vSynergy = "N/A";
    if (currentUsername) {
      let maxCount = 0;
      let topSevaks: string[] = [];

      Object.entries(synergyMap).forEach(([sevak, count]) => {
        if (count > maxCount) {
          maxCount = count;
          topSevaks = [sevak];
        } else if (count === maxCount) {
          topSevaks.push(sevak);
        }
      });

      if (topSevaks.length > 0) {
        // Map usernames to full names if map provided
        vSynergy = topSevaks.map(u => nameMap ? (nameMap[u] || u.split('@')[0]) : u.split('@')[0]).join(', ');
      }
    }

    // Simple streak logic
    let streak = 0;
    if (entries.length > 0) {
      // Assuming entries are sorted desc
      streak = 1;
      for (let i = 0; i < entries.length - 1; i++) {
        const curr = new Date(entries[i].vihar_date);
        const prev = new Date(entries[i + 1].vihar_date);
        const diffTime = Math.abs(curr.getTime() - prev.getTime());
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

        if (diffDays === 1) {
          streak++;
        } else if (diffDays > 1) {
          break;
        }
      }
    }

    return {
      totalVihars: entries.length,
      totalKm: parseFloat(totalKm.toFixed(2)),
      totalSadhu,
      totalSadhvi,
      longestVihar,
      streak,
      vSynergy,
      vRank: "N/A" // Populated separately
    };
  },

  // Client-side equivalent of the get_top_sevaks_leaderboard RPC, but over
  // whatever entries the caller passes in (e.g. a Vihar-Year-filtered subset)
  // instead of always the full org history — same {male, female, overall}
  // shape LeaderboardCard already expects.
  getTopSevaksLeaderboard(
    entries: ViharEntry[],
    nameMap: Record<string, string>,
    genderMap: Record<string, string>
  ): { male: any[]; female: any[]; overall: any[] } {
    const statsByUser: Record<string, { km: number; count: number }> = {};
    entries.forEach(e => {
      (e.sevaks || []).forEach(u => {
        if (!statsByUser[u]) statsByUser[u] = { km: 0, count: 0 };
        statsByUser[u].km += Number(e.distance_km || 0);
        statsByUser[u].count += 1;
      });
    });

    const all = Object.entries(statsByUser).map(([username, s]) => ({
      username,
      name: nameMap[username] || username.split('@')[0],
      km: parseFloat(s.km.toFixed(2)),
      count: s.count,
      gender: (genderMap[username] || '').toLowerCase(),
    }));

    const sortFn = (a: { count: number; km: number }, b: { count: number; km: number }) =>
      (b.count - a.count) || (b.km - a.km);

    const withRank = (list: typeof all) => [...list].sort(sortFn).map((s, i) => ({ ...s, rank: i + 1 }));

    return {
      male: withRank(all.filter(s => s.gender === 'male')),
      female: withRank(all.filter(s => s.gender === 'female')),
      overall: withRank(all),
    };
  },

  // Every sevak's current "consecutive calendar days with a Vihar" streak,
  // sorted highest first — for the Captain's "Highest Streaks" leaderboard.
  // Highest Streaks (Captain's Statistics): each Sevak's LONGEST run of consecutive calendar days with an approved
  // Vihar, within the entries passed in (the selected Vihar Year). Sevaks with no Vihar there don't appear.
  getStreakLeaderboard(entries: ViharEntry[], nameMap: Record<string, string>): { username: string; name: string; streak: number }[] {
    const datesByUser: Record<string, string[]> = {};
    entries.forEach(e => {
      (e.sevaks || []).forEach(u => {
        if (!datesByUser[u]) datesByUser[u] = [];
        datesByUser[u].push(e.vihar_date);
      });
    });
    const dayNumber = (d: string) => Math.round(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000);

    return Object.entries(datesByUser)
      .map(([username, dates]) => {
        const days = Array.from(new Set(dates.map(dayNumber))).sort((a, b) => a - b);
        let best = days.length ? 1 : 0;
        let run = best;
        for (let i = 1; i < days.length; i++) {
          run = days[i] - days[i - 1] === 1 ? run + 1 : 1;
          if (run > best) best = run;
        }
        return { username, name: nameMap[username] || username.split('@')[0], streak: best };
      })
      .filter(s => s.streak > 0)
      .sort((a, b) => b.streak - a.streak || a.name.localeCompare(b.name));
  },

  calculateRank: (allEntries: ViharEntry[], currentUsername: string): number | string => {
    const sevakStats: Record<string, { count: number; km: number }> = {};

    // 1. Aggregate stats per sevak
    allEntries.forEach(entry => {
      (entry.sevaks || []).forEach(sevak => {
        if (!sevakStats[sevak]) {
          sevakStats[sevak] = { count: 0, km: 0 };
        }
        sevakStats[sevak].count += 1;
        sevakStats[sevak].km += Number(entry.distance_km || 0);
      });
    });

    // 2. Convert to array
    const leaderboard = Object.entries(sevakStats).map(([username, stats]) => ({
      username,
      count: stats.count,
      km: stats.km
    }));

    if (leaderboard.length === 0) return "N/A";

    // 3. Sort: Desc Vihar count, Desc KM
    leaderboard.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return b.km - a.km;
    });

    // 4. Assign ranks
    let rank = 1;
    let lastCount = leaderboard[0].count;
    let lastKm = leaderboard[0].km;

    for (let i = 0; i < leaderboard.length; i++) {
      if (
        leaderboard[i].count !== lastCount ||
        leaderboard[i].km !== lastKm
      ) {
        rank = i + 1;
        lastCount = leaderboard[i].count;
        lastKm = leaderboard[i].km;
      }

      if (leaderboard[i].username === currentUsername) {
        return rank;
      }
    }

    return "N/A";
  },

  async getSevakRank(orgId: string, username: string): Promise<number | string> {
    return getCached(`sevakRank:${orgId}:${username}`, async () => {
      const { data, error } = await supabase.rpc('get_sevak_rank', {
        org_id: orgId,
        sevak_username: username
      });

      if (error) {
        console.error("Error fetching rank:", error);
        // Fallback to "N/A" instead of breaking
        return "N/A";
      }
      return data || "N/A";
    }, ACTIVE_TTL, { persist: true });
  },

  async getTotalOrgSevaks(orgId: string): Promise<number | null> {
    return getCached(`totalOrgSevaks:${orgId}`, async () => {
      const { data, error } = await supabase.rpc('get_total_org_sevaks', {
        org_id: orgId
      });

      if (error) throw error; // never cached
      return data as number;
    }, ACTIVE_TTL, { persist: true }).catch(err => {
      console.error("Error fetching total org sevaks:", err);
      return null;
    });
  },

  async getTopSevaks(orgId: string, limit: number = 1000) {
    return getCached(`topSevaks:${orgId}:${limit}`, async () => {
      try {
        // Use RPC to bypass RLS and get all org stats
        const { data, error } = await supabase.rpc('get_top_sevaks_leaderboard', {
          org_id: orgId,
          limit_val: limit
        });

        if (error) {
          throw new Error("RPC failed: " + error.message);
        }

        // The RPC returns { male: [], female: [], overall: [] } JSON
        // Remap SQL column names (full_name, gender_rank) to what LeaderboardCard expects (name, rank)
        if (data) {
          const remap = (arr: any[], useGenderRank = false) =>
            (arr || []).map((s: any) => ({
              username: s.username,
              name: s.full_name,
              km: parseFloat(parseFloat(s.km || 0).toFixed(2)),
              count: Number(s.count || 0),
              gender: s.gender,
              rank: useGenderRank ? Number(s.gender_rank) : Number(s.overall_rank)
            }));

          return {
            male: remap(data.male, true),
            female: remap(data.female, true),
            overall: remap(data.overall, false)
          };
        }

        return { male: [], female: [], overall: [] };
      } catch (err) {
        console.error(err);
        return { male: [], female: [], overall: [] };
      }
    }, ACTIVE_TTL, { persist: true });
  },

  // Upcoming Vihar alerts for the group, soonest first (Dashboard card + Notifications page share this).
  async getUpcomingVihars(orgId: string): Promise<any[]> {
    return getCached(`upcomingVihars:${orgId}`, async () => {
      const { data, error } = await supabase
        .from('upcoming_vihars')
        .select('*')
        .eq('organization_id', orgId)
        .order('vihar_date', { ascending: true })
        .order('vihar_time', { ascending: true });
      if (error) throw error;
      return data || [];
    }, ACTIVE_TTL, { persist: true });
  },

  // --- Contact Numbers ---

  async getContactNumbers(orgId: string): Promise<ContactNumber[]> {
    return getCached(`contactNumbers:${orgId}`, async () => {
      const { data, error } = await supabase
        .from('contact_numbers')
        .select('*')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data as ContactNumber[];
    }, SLOW_TTL, { persist: true });
  },

  async addContactNumber(contact: { organization_id: string; label: string; phone: string; description?: string }): Promise<ContactNumber> {
    const { data, error } = await supabase
      .from('contact_numbers')
      .insert(contact)
      .select()
      .single();
    if (error) throw error;
    invalidate(contact.organization_id);
    return data as ContactNumber;
  },

  async deleteContactNumber(id: number): Promise<void> {
    const { error } = await supabase
      .from('contact_numbers')
      .delete()
      .eq('id', id);
    if (error) throw error;
    clearAll(); // no orgId in scope here — rare action, a full clear is cheap
  },

  // --- Incident Reports ---

  async createIncidentReport(report: IncidentReport) {
    const { data, error } = await supabase
      .from('incident_reports')
      .insert(report)
      .select()
      .single();

    if (error) throw error;
    if (data?.organization_id) invalidate(data.organization_id);
    return data as IncidentReport;
  },

  async getIncidentReports(orgId: string): Promise<IncidentReport[]> {
    return getCached(`incidentReports:${orgId}`, async () => {
      const { data, error } = await supabase
        .from('incident_reports')
        .select('*')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data as IncidentReport[];
    }, ACTIVE_TTL, { persist: true });
  },

  async updateIncidentReportStatus(reportId: string, status: IncidentReport['status']) {
    const { data, error } = await supabase
      .from('incident_reports')
      .update({ status })
      .eq('id', reportId)
      .select()
      .single();

    if (error) throw error;
    if (data?.organization_id) invalidate(data.organization_id);
    return data as IncidentReport;
  },

  // Captain only (scripts/incident_reports_delete_policy.sql). The database answers "nothing deleted" (not an
  // error) when the delete rule isn't in place, so that case is reported as an error too.
  async deleteIncidentReport(reportId: string, orgId: string): Promise<void> {
    const { data, error } = await supabase
      .from('incident_reports')
      .delete()
      .eq('id', reportId)
      .select('id');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('This report could not be deleted yet (permission pending). Please try again later.');
    invalidate(orgId);
  },

};
