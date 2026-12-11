import { withCors } from './_shared/cors.js';
import { requireAdmin, errorResponse, HttpError, scopeQuery, inScope, scopeForEmail } from './_shared/adminAuth.js';
import { whatsappAdmin } from './_shared/whatsappAdmin.js';

// Single authenticated entry point for the Super Admin dashboard's reads and the
// reject action (approval lives in approve-org.js). Every result is narrowed to
// the caller's brand scope on the server — the client can't widen it.
//
//   { action: 'dashboard' }         -> everything the dashboard shows in one request: { scope, pending, stats }
//   { action: 'whoami' }            -> { email, all, brands, owner }
//   { action: 'pending' }           -> pending Captain requests (never includes the stored password)
//   { action: 'stats' }             -> per-organisation activity for the orgs in scope, each with its Captain
//   { action: 'reject', id }        -> marks a pending request rejected
//   { action: 'save_template', key, text } -> saves one WhatsApp message for this site's brand (text empty = back to the
//                                      built-in wording); platform owner only, recorded in admin_audit_log
//   { action: 'open_as', userId }   -> one-time sign-in token for that Captain's account ("Open as Captain"):
//                                      Captains only, brand-scoped, never another Super Admin, recorded in
//                                      admin_audit_log; the Captain's password is never read or changed

const REQUEST_COLUMNS =
    'id, vihar_group_name, sangh_name, captain_name, vice_captain_name, full_address, city, town, pin_code, district, state, mobile, email, status, created_at';

// Pending Captain registration requests for the caller's brand(s)
async function pendingRequests(sb, scope) {
    // `brand` is selected separately so this still works if the column hasn't been added yet (vSeva-only, pre-migration).
    let { data, error } = await scopeQuery(
        sb.from('registration_requests').select(`${REQUEST_COLUMNS}, brand`).eq('status', 'pending'),
        scope
    ).order('created_at', { ascending: false });
    if (error && scope.all && /brand/.test(error.message || '')) {
        ({ data, error } = await sb
            .from('registration_requests')
            .select(REQUEST_COLUMNS)
            .eq('status', 'pending')
            .order('created_at', { ascending: false }));
    }
    if (error) throw error;
    return data || [];
}

// Every group's activity (get_org_activity_stats) with its Captain's contact details, in one go: the four reads run
// side by side and are joined here, so the dashboard shows each row complete (no Captain details arriving later).
async function orgStatsWithCaptains(sb, scope) {
    const [orgsRes, statsRes, captainsRes, statesRes] = await Promise.all([
        scopeQuery(sb.from('organizations').select('id, brand'), scope),
        sb.rpc('get_org_activity_stats'),
        sb.from('profiles').select('id, organization_id, full_name, mobile, town, username, yearly_goal, is_active, created_at').eq('role', 'admin').order('created_at'),
        sb.from('registration_requests').select('email, state'),
    ]);
    let orgs = orgsRes.data;
    if (orgsRes.error) {
        if (!(scope.all && /brand/.test(orgsRes.error.message || ''))) throw orgsRes.error;
        const r = await sb.from('organizations').select('id');
        if (r.error) throw r.error;
        orgs = r.data;
    }
    if (statsRes.error) throw statsRes.error;
    if (captainsRes.error) throw captainsRes.error;

    const brandById = new Map((orgs || []).map((o) => [o.id, o.brand || 'vseva']));
    const stateByEmail = new Map((statesRes.data || []).filter((r) => r.email && r.state).map((r) => [r.email, r.state]));
    const captainByOrg = new Map();
    for (const c of captainsRes.data || []) {
        if (!brandById.has(c.organization_id) || captainByOrg.has(c.organization_id)) continue; // the first Captain
        const email = typeof c.username === 'string' && c.username.includes('@') ? c.username : '';
        captainByOrg.set(c.organization_id, {
            id: c.id,
            full_name: c.full_name || '',
            mobile: c.mobile || '',
            town: c.town || '',
            email,
            state: stateByEmail.get(c.username) || '',
            yearly_goal: typeof c.yearly_goal === 'number' ? c.yearly_goal : undefined,
            is_active: c.is_active !== false,
        });
    }
    return (statsRes.data || [])
        .filter((row) => brandById.has(row.org_id))
        .map((row) => ({ ...row, brand: brandById.get(row.org_id), captain: captainByOrg.get(row.org_id) || null }));
}

// Headline totals per platform for the dashboard's KPI tiles (platform owner only). Each site's page still lists
// only its own brand's groups and requests; these are just the counts, so the vSeva page can show vSeva + SSG
// totals with the split on hover. -> { vseva: { groups, sevaks, vihars, pending }, ssg: {...} } or null.
async function platformTotals(sb) {
    const [orgsRes, statsRes, pendingRes] = await Promise.all([
        sb.from('organizations').select('id, brand'),
        sb.rpc('get_org_activity_stats'),
        sb.from('registration_requests').select('brand').eq('status', 'pending'),
    ]);
    if (orgsRes.error || statsRes.error || pendingRes.error) return null; // e.g. no brand column yet: tiles fall back
    const brandById = new Map((orgsRes.data || []).map((o) => [o.id, o.brand || 'vseva']));
    const totals = {};
    const slot = (b) => (totals[b] ||= { groups: 0, sevaks: 0, vihars: 0, pending: 0 });
    for (const row of statsRes.data || []) {
        if (!brandById.has(row.org_id)) continue;
        const t = slot(brandById.get(row.org_id));
        t.groups += 1;
        t.sevaks += Number(row.total_sevaks) || 0;
        t.vihars += Number(row.total_entries) || 0;
    }
    for (const r of pendingRes.data || []) slot(r.brand || 'vseva').pending += 1;
    slot('vseva'); slot('ssg'); // both always present, so the split reads "vSeva | SSG" even when one is 0
    return totals;
}

// Vihar Year start year for a 'YYYY-MM-DD' date. Same rule as services/viharYear.ts: a VY runs Oct 14 -> Jul 13, and
// the Chaturmas gap (Jul 14 - Oct 13) counts toward the VY that starts that October.
function viharYearStart(dateStr) {
    const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
    if (m < 7 || (m === 7 && d <= 13)) return y - 1;
    return y;
}

// Approved Vihars counted per platform by Vihar Year, for the Total Vihars VY picker.
// The platform owner gets every platform (like platformTotals); anyone else only the brands in their scope.
// -> { vseva: { vy: { 2025: n } }, ssg: {...} } or null.
async function viharPeriods(sb, scope) {
    const orgsQuery = sb.from('organizations').select('id, brand');
    const orgsRes = await (scope.owner ? orgsQuery : scopeQuery(orgsQuery, scope));
    if (orgsRes.error) return null;
    const brandById = new Map((orgsRes.data || []).map((o) => [o.id, o.brand || 'vseva']));
    const out = {};
    const PAGE = 1000; // PostgREST returns at most 1000 rows per request
    for (let from = 0; ; from += PAGE) {
        const { data, error } = await sb.from('vihar_entries').select('organization_id, vihar_date')
            .eq('status', 'approved').order('id').range(from, from + PAGE - 1);
        if (error) return null;
        for (const e of data || []) {
            const brand = brandById.get(e.organization_id);
            if (!brand || !e.vihar_date) continue;
            const slot = (out[brand] ||= { vy: {} });
            const vy = viharYearStart(e.vihar_date);
            slot.vy[vy] = (slot.vy[vy] || 0) + 1;
        }
        if (!data || data.length < PAGE) break;
    }
    return out;
}

async function rawHandler(event) {
    try {
        if (event.httpMethod !== 'POST') {
            return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
        }

        const body = JSON.parse(event.body || '{}');
        const { sb, user, scope } = await requireAdmin(event);

        // WhatsApp reminders (platform owner only): see _shared/whatsappAdmin.js
        if (typeof body.action === 'string' && body.action.startsWith('wa_')) return ok(await whatsappAdmin(sb, user, scope, body));

        switch (body.action) {
            case 'whoami':
                return ok({ email: user.email, all: scope.all, brands: scope.brands, owner: !!scope.owner });

            // Everything the Super Admin dashboard shows, in one request (scope, pending requests, groups + Captains)
            case 'dashboard': {
                const [pending, stats, totals, periods, templates] = await Promise.all([
                    pendingRequests(sb, scope),
                    orgStatsWithCaptains(sb, scope),
                    scope.owner ? platformTotals(sb) : Promise.resolve(null),
                    viharPeriods(sb, scope),
                    savedTemplates(sb, scope),
                ]);
                return ok({ scope: { email: user.email, all: scope.all, brands: scope.brands, owner: !!scope.owner }, pending, stats, totals, viharPeriods: periods, templates });
            }

            case 'save_template':
                return ok({ templates: await saveTemplate(sb, user, scope, body) });

            case 'open_as': {
                if (!body.userId) throw new HttpError(400, 'userId is required');
                const { data: target, error: targetError } = await sb
                    .from('profiles').select('id, full_name, role, organization_id, is_active').eq('id', body.userId).maybeSingle();
                if (targetError) throw targetError;
                if (!target) throw new HttpError(404, 'Account not found.');
                if (target.role !== 'admin') throw new HttpError(400, 'Only Captain accounts can be opened.');
                if (target.is_active === false) throw new HttpError(400, 'This Captain account is inactive.');
                const { data: org } = await sb.from('organizations').select('id, name, brand').eq('id', target.organization_id).maybeSingle();
                if (!org) throw new HttpError(404, 'This Captain has no group.');
                if (!inScope(scope, org.brand)) throw new HttpError(403, 'This group belongs to a different brand.');
                const { data: pa } = await sb.from('platform_admins').select('user_id').eq('user_id', target.id).maybeSingle();
                const { data: au, error: auError } = await sb.auth.admin.getUserById(target.id);
                if (auError || !au?.user?.email) throw new HttpError(404, 'This Captain has no login.');
                const email = au.user.email;
                if (pa || scopeForEmail(email)) throw new HttpError(403, 'A Super Admin account cannot be opened this way.');

                // record first: no audit row, no sign-in
                const { error: auditError } = await sb.from('admin_audit_log').insert({
                    actor_id: user.id, actor_email: user.email, action: 'open_as_captain',
                    target_user_id: target.id, target_email: email, organization_id: org.id,
                    detail: { org_name: org.name, captain: target.full_name },
                });
                if (auditError) throw new Error('Could not record this action, so the account was not opened: ' + auditError.message);

                const { data: link, error: linkError } = await sb.auth.admin.generateLink({ type: 'magiclink', email });
                if (linkError || !link?.properties?.hashed_token) throw new Error('Could not open the account: ' + (linkError?.message || 'no token'));
                return ok({ tokenHash: link.properties.hashed_token, email, name: target.full_name, orgName: org.name });
            }

            case 'pending':
                return ok(await pendingRequests(sb, scope));

            case 'stats':
                return ok(await orgStatsWithCaptains(sb, scope));

            case 'reject': {
                if (!body.id) throw new HttpError(400, 'id is required');
                const { data: request, error: findError } = await sb
                    .from('registration_requests')
                    .select('*')
                    .eq('id', body.id)
                    .maybeSingle();
                if (findError) throw findError;
                if (!request) throw new HttpError(404, 'Request not found');
                if (!inScope(scope, request.brand)) throw new HttpError(403, 'This request belongs to a different brand.');
                if (request.status !== 'pending') throw new HttpError(409, 'This request has already been processed.');

                const { error } = await sb
                    .from('registration_requests')
                    .update({ status: 'rejected' })
                    .eq('id', body.id)
                    .eq('status', 'pending');
                if (error) throw error;
                return ok({ ok: true });
            }

            default:
                throw new HttpError(400, 'Unknown action');
        }
    } catch (err) {
        return errorResponse(err);
    }
}

// WhatsApp messages edited in Super Admin (scripts/message_templates.sql). Each site reads and saves only its own brand.
const TEMPLATE_KEYS = ['review', 'activity_reminder', 'captain_approved', 'sevak_login', 'sevak_reminder', 'vihar_entry', 'route'];
const TEMPLATE_MAX = 1500;

// The one brand the request is about: requireAdmin has already narrowed the scope to the site's brand
const templateBrand = (scope) => (!scope.all && scope.brands.length === 1 ? scope.brands[0] : null);

// -> { key: text } for the changed messages, or null when they can't be read (the page then keeps the built-in ones)
async function savedTemplates(sb, scope) {
    const brand = templateBrand(scope);
    if (!brand) return null;
    const { data, error } = await sb.from('message_templates').select('key, body').eq('brand', brand);
    return error ? null : Object.fromEntries((data || []).map((r) => [r.key, r.body]));
}

async function saveTemplate(sb, user, scope, body) {
    if (!scope.owner) throw new HttpError(403, 'Only the platform owner can edit these messages.');
    const brand = templateBrand(scope);
    if (!brand) throw new HttpError(400, 'Open Super Admin on the vSeva or SSG site to edit its messages.');
    if (!TEMPLATE_KEYS.includes(body.key)) throw new HttpError(400, 'Unknown message.');
    const text = typeof body.text === 'string' ? body.text.replace(/\r\n/g, '\n').trim() : '';
    if (text.length > TEMPLATE_MAX) throw new HttpError(400, `The message is too long (${TEMPLATE_MAX} characters at most).`);
    const { error } = text
        ? await sb.from('message_templates').upsert({ brand, key: body.key, body: text, updated_at: new Date().toISOString(), updated_by: user.email })
        : await sb.from('message_templates').delete().eq('brand', brand).eq('key', body.key);
    if (error) {
        if (/message_templates/.test(error.message || '') && /(does not exist|schema cache)/.test(error.message)) throw new HttpError(503, 'Saving is not switched on yet: the message_templates database script has to be run first.');
        throw error;
    }
    const { error: auditError } = await sb.from('admin_audit_log').insert({
        actor_id: user.id, actor_email: user.email, action: text ? 'message_template_saved' : 'message_template_reset', detail: { brand, key: body.key },
    });
    if (auditError) console.warn('[super-admin] template change not recorded:', auditError.message);
    return (await savedTemplates(sb, scope)) || {};
}

const ok = (payload) => ({ statusCode: 200, body: JSON.stringify(payload) });

export const handler = withCors(rawHandler);
