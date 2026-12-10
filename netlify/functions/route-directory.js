import { withCors } from './_shared/cors.js';
import { requireAdmin, errorResponse, HttpError } from './_shared/adminAuth.js';
// The verified-tick titles the app shows on profiles (Team vSeva, Developer), so the leaderboard shows them too
import accountBadges from '../../brands/vseva/accountBadges.json' with { type: 'json' };
// Where each group is, for the website map
import { groupPlaces, locate } from './_shared/groupPlaces.js';
// Where each route's places are (geo_places table), and each group's standard city
import { syncGroupCities, syncRoutePlaces } from './_shared/geoResolver.js';

// Public Vihar route directory (vSeva website: landing page section + /vihar-routes).
//
// POST { action: 'refresh', part } (Super Admin only): reads every vSeva group's routes (Manage Routes) and its Captain,
// tidies and merges them, and publishes public files to Supabase Storage:
//   <SUPABASE_URL>/storage/v1/object/public/public-data/route-directory.json
// part (each has its own button on the Super Admin card):
//   'leaderboard' publishes only leaderboard.json (Top Vihar Sevaks / groups), no map lookups
//   'routes'      publishes only route-directory.json, using the map places already saved, no lookups
//   'map'         looks up a batch of new map places (group cities, route places), then publishes both files
//   'all'         (default) everything, as 'map'
// The website only reads that file, so visitors cost no database or Netlify function requests, and the
// "Last updated" date changes only when a Super Admin refreshes. (Owner's decisions, 23 Nov 2026: every vSeva
// group's routes, Captain name and number always shown, vSeva only, manual refresh.)
//
// The Captain's number is stored lightly encoded (digits reversed, base64), decoded by the page for its Call and
// WhatsApp buttons. That only keeps it from being copied as plain text by simple scrapers; it is still public.

const BUCKET = 'public-data';
const FILE = 'route-directory.json';

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// "KURLA WEST" -> "Kurla West", "sumatinathji jinalay, matunga central" -> "Sumatinathji Jinalay, Matunga Central"
const titleCase = (s) => clean(s).toLowerCase()
  .replace(/(^|[\s,(/.-])([a-z])/g, (_, p, c) => p + c.toUpperCase())
  .replace(/\(([a-z]{1,3})\)/gi, (_, x) => `(${x.toUpperCase()})`); // "Raigarh(MH)", not "(Mh)"
const key = (s) => clean(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const last10 = (m) => String(m || '').replace(/\D/g, '').slice(-10);
const encodeMobile = (m) => (m ? Buffer.from(m.split('').reverse().join('')).toString('base64') : '');
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

// PostgREST returns at most 1000 rows per request: read in pages.
async function readAll(build) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

// The groups the website shows: every vSeva organisation (not SSG) that has at least one account. An organisation with
// no account at all is a leftover, not a group (e.g. a registration approved twice leaves an empty twin seconds after
// the real one); it has no Captain, Sevaks, Vihars or routes. Both files list the groups in this same order (id).
async function listOrgs(sb) {
  const orgs = await readAll(() => sb.from('organizations').select('id, name, city, town').is('brand', null).order('id'));
  if (!orgs.length) return orgs;
  const members = await readAll(() => sb.from('profiles').select('id, organization_id').in('organization_id', orgs.map((o) => o.id)).order('id'));
  const used = new Set(members.map((m) => m.organization_id));
  return orgs.filter((o) => used.has(o.id));
}

// Map pins already saved for groups (geo_places, kind 'group'): a pin a Super Admin placed by hand wins over the
// looked-up place; any other saved pin is the fallback when the lookup finds nothing, so every group that has ever
// been placed keeps its dot, routes or not.
async function savedGroupPins(sb, orgIds) {
  if (!orgIds.length) return new Map();
  const rows = await readAll(() => sb.from('geo_places').select('id, organization_id, lat, lng, manual, source').eq('kind', 'group').in('organization_id', orgIds).order('id'));
  const pins = new Map();
  for (const r of rows) {
    if (typeof r.lat !== 'number' || typeof r.lng !== 'number') continue;
    pins.set(r.organization_id, { at: [Math.round(r.lat * 1000) / 1000, Math.round(r.lng * 1000) / 1000], manual: !!r.manual || r.source === 'manual' });
  }
  return pins;
}

async function buildDirectory(sb, { placesByOrg = null } = {}) {
  const orgs = await listOrgs(sb);
  const orgIds = orgs.map((o) => o.id);
  if (orgIds.length === 0) return { routes: [], groups: [] };

  const routes = await readAll(() =>
    sb.from('area_routes')
      .select('id, organization_id, from_name, to_name, distance_km, via, maps_url')
      .in('organization_id', orgIds)
      .order('id'));
  const captains = await readAll(() =>
    sb.from('profiles')
      .select('organization_id, full_name, mobile, created_at')
      .in('organization_id', orgIds)
      .eq('role', 'admin')
      .order('created_at'));

  // Groups that actually shared routes, each with its first Captain
  const captainOf = new Map();
  for (const c of captains) if (!captainOf.has(c.organization_id)) captainOf.set(c.organization_id, c);
  const groupIndex = new Map();
  const groups = [];
  const orgById = new Map(orgs.map((o) => [o.id, o]));
  const orgOrder = new Map(orgs.map((o, i) => [o.id, i]));
  const groupFor = (orgId) => {
    if (groupIndex.has(orgId)) return groupIndex.get(orgId);
    const o = orgById.get(orgId);
    const cap = captainOf.get(orgId);
    groups.push({
      n: clean(o?.name) || 'Vihar Seva Group',
      c: titleCase(o?.city || o?.town || ''),
      cap: titleCase(cap?.full_name || ''),
      m: encodeMobile(last10(cap?.mobile)),
      // the same group's row in leaderboard.json "groups" (both lists follow the organisations' id order), so the
      // website map can show a group's routes when its dot is tapped
      i: orgOrder.get(orgId),
    });
    groupIndex.set(orgId, groups.length - 1);
    return groups.length - 1;
  };

  // The same two places in either direction are one route: kept in the direction first shared, distance = the
  // middle of what the groups entered, and every group that walks it is listed.
  const merged = new Map();
  // where each end of a route is (the group's geo_places, see _shared/geoResolver.js): [lat, lng, 'e' exact | 'a' approx]
  const pointOf = (orgId, name) => {
    const p = placesByOrg?.get(orgId)?.get(key(name));
    return p && p.lat != null && p.accuracy !== 'none' && p.accuracy !== 'pending' ? [p.lat, p.lng, p.accuracy === 'exact' ? 'e' : 'a'] : null;
  };
  for (const r of routes) {
    const from = titleCase(r.from_name);
    const to = titleCase(r.to_name);
    const km = Number(r.distance_km);
    if (!from || !to || !(km > 0)) continue;
    const via = titleCase(r.via || '');
    const k = [key(from), key(to)].sort().join('|') + (via ? `|via ${key(via)}` : '');
    const g = groupFor(r.organization_id);
    let m = merged.get(k);
    if (!m) {
      m = { from, to, kms: [km], groups: new Set([g]), via, maps: clean(r.maps_url), a: null, b: null };
      merged.set(k, m);
    } else {
      m.kms.push(km);
      m.groups.add(g);
      if (!m.maps && r.maps_url) m.maps = clean(r.maps_url);
    }
    // the first group that has both ends placed gives the route its points (in the route's kept direction)
    if (!(m.a && m.b)) {
      const same = key(from) === key(m.from);
      const pa = pointOf(r.organization_id, same ? r.from_name : r.to_name);
      const pb = pointOf(r.organization_id, same ? r.to_name : r.from_name);
      if (pa && pb) { m.a = pa; m.b = pb; } else { m.a ??= pa; m.b ??= pb; }
    }
  }

  // [from, to, km, groupIndexes[], via, mapsUrl, fromPoint, toPoint] (points: [lat, lng, 'e'|'a'] or null)
  const out = [...merged.values()]
    .map((m) => [m.from, m.to, Math.round(median(m.kms) * 10) / 10, [...m.groups], m.via || null, m.maps || null, m.a, m.b])
    .sort((a, b) => b[3].length - a[3].length || a[0].localeCompare(b[0]));
  return { routes: out, groups, rawRoutes: routes, orgs };
}

// A file the last refresh published (e.g. the remembered group places), or {} when there is none yet
async function readPublished(sb, file) {
  try {
    const { data, error } = await sb.storage.from(BUCKET).download(file);
    if (error || !data) return {};
    return JSON.parse(await data.text()) || {};
  } catch {
    return {};
  }
}

async function publish(sb, body, file = FILE) {
  const upload = () => sb.storage.from(BUCKET).upload(file, body, {
    upsert: true,
    contentType: 'application/json',
    cacheControl: '300',
  });
  let { error } = await upload();
  if (error && /not found|does not exist|bucket/i.test(error.message || '')) {
    // First refresh ever: create the public bucket for website data files
    const { error: bucketError } = await sb.storage.createBucket(BUCKET, {
      public: true,
      allowedMimeTypes: ['application/json'],
      fileSizeLimit: '5MB',
    });
    if (bucketError && !/already exists/i.test(bucketError.message || '')) throw bucketError;
    ({ error } = await upload());
  }
  if (error) throw error;
}

// ---------------------------------------------------------------- public leaderboard (leaderboard.json)
// Top Vihar Sevaks and groups across every vSeva group, for the landing page. Counts approved Vihars only, for the
// current Vihar Year (14 Oct to 13 Jul; the Chaturmas months count towards the coming year, as in the app) and
// all time. A Sevak's Vihars = approved entries they are listed in; their km = the sum of those entries' distances.
// A group's Vihars = its approved entries; its km = the sum of their distances. Only names and groups are published.

// Vihar Year a date belongs to, by its start year (same rule as services/viharYear.ts)
const vyStartYear = (iso) => {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7), d = +iso.slice(8, 10);
  if (m > 10 || (m === 10 && d >= 14)) return y;
  if (m < 7 || (m === 7 && d <= 13)) return y - 1;
  return y;
};
const todayIST = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
const genderOf = (g) => {
  const s = String(g || '').trim().toLowerCase();
  if (s === 'female' || s === 'mahila' || g === 'સ્ત્રી') return 'F';
  if (s === 'male') return 'M';
  return '';
};
const round1 = (x) => Math.round(x * 10) / 10;
// Profile photo URL -> its path inside the public "avatars" bucket (keeps the file small); anything else is dropped
const avatarPath = (url) => {
  const m = /\/storage\/v1\/object\/public\/avatars\/([^?#]+)/.exec(String(url || ''));
  return m ? m[1] : '';
};

// Age in whole years for the leaderboard's "Age" ranking (oldest first), from the date of birth; 0 when not given.
// Only the age is published, never the date of birth.
function ageYears(dob) {
  if (!dob || !/^\d{4}-\d{2}-\d{2}/.test(String(dob))) return 0;
  const [ty, tm, td] = todayIST().split('-').map(Number);
  const [y, m, d] = String(dob).slice(0, 10).split('-').map(Number);
  const age = ty - y - (tm < m || (tm === m && td < d) ? 1 : 0);
  return age > 0 && age < 120 ? age : 0;
}

async function buildLeaderboard(sb, { placeCache = {}, lookups = 4, until = Infinity } = {}) {
  const orgs = await listOrgs(sb);
  const orgIds = orgs.map((o) => o.id);
  if (!orgIds.length) return { vy: null, sevaks: [], groups: [] };
  // each group's [lat, lng] for the map (looked up once, then remembered; see _shared/groupPlaces.js)
  const placeInfo = await groupPlaces(sb, orgs, readAll);
  const located = { ...(await locate(placeInfo, placeCache, lookups, until)), places: placeInfo };
  try {
    const pins = await savedGroupPins(sb, orgIds);
    located.coords = orgs.map((o, i) => {
      const pin = pins.get(o.id);
      return pin?.manual ? pin.at : located.coords[i] || pin?.at || null;
    });
  } catch (err) {
    console.warn('[route-directory] saved group pins skipped:', err?.message || err); // looked-up places still publish
  }
  const currentVY = vyStartYear(todayIST());

  const entries = await readAll(() =>
    sb.from('vihar_entries')
      .select('id, organization_id, vihar_date, distance_km, sevaks')
      .in('organization_id', orgIds)
      .eq('status', 'approved')
      .order('id'));
  // Sevak accounts only (the same people as Super Admin's "Total Sevaks"): a Captain account is the group's shared
  // Captain / Vice Captain login, not a person; Captains have their own Sevak account for their Vihars.
  const people = (await readAll(() =>
    sb.from('profiles')
      .select('username, full_name, gender, organization_id, avatar_url, is_active, date_of_birth')
      .in('organization_id', orgIds)
      .eq('role', 'sevak')
      .order('username'))).filter((p) => p.is_active !== false);

  const orgIndex = new Map(orgs.map((o, i) => [o.id, i]));
  // c: where the group is, "Town, City" (just one when the city already names the town, e.g. "Vashi, Navi Mumbai")
  const placeOf = (o) => {
    const town = titleCase(o.town || ''), city = titleCase(o.city || '');
    if (town && city && !key(city).includes(key(town))) return `${town}, ${city}`;
    return city || town;
  };
  const groups = orgs.map((o) => ({ n: clean(o.name) || 'Vihar Seva Group', c: placeOf(o), vyV: 0, vyK: 0, allV: 0, allK: 0, vyS: new Set() }));
  const person = new Map(people.filter((p) => p.username).map((p) => [p.username, p]));
  const sevaks = new Map(); // username -> totals
  const newSevak = (u, p, gi) => ({ n: titleCase(p.full_name || ''), g: genderOf(p.gender), o: orgIndex.get(p.organization_id) ?? gi, a: avatarPath(p.avatar_url), b: accountBadges[String(u).trim().toLowerCase()] || '', y: ageYears(p.date_of_birth), vyV: 0, vyK: 0, allV: 0, allK: 0 });

  for (const e of entries) {
    const gi = orgIndex.get(e.organization_id);
    if (gi === undefined || !e.vihar_date) continue;
    const km = Number(e.distance_km) || 0;
    const inVY = vyStartYear(e.vihar_date) === currentVY;
    const g = groups[gi];
    g.allV += 1; g.allK += km;
    if (inVY) { g.vyV += 1; g.vyK += km; }
    for (const u of new Set(e.sevaks || [])) {
      const p = person.get(u);
      if (!p) continue; // only people who still have an account
      let s = sevaks.get(u);
      if (!s) { s = newSevak(u, p, gi); sevaks.set(u, s); }
      s.allV += 1; s.allK += km;
      if (inVY) { s.vyV += 1; s.vyK += km; g.vyS.add(u); }
    }
  }
  // Everyone else in a vSeva group too, with 0 Vihars: they don't rank, but "Find yourself" finds them
  for (const [u, p] of person) {
    const gi = orgIndex.get(p.organization_id);
    if (!sevaks.has(u) && gi !== undefined) sevaks.set(u, newSevak(u, p, gi));
  }

  return {
    vy: { startYear: currentVY, label: `VY ${currentVY}-${String(currentVY + 1).slice(-2)}` },
    // [name, gender M|F|'', groupIndex, vyVihars, vyKm, allVihars, allKm, photo?, badge?, age?]. photo is the profile
    // photo's path in the public "avatars" bucket (the page adds the bucket's address), '' when there is none; badge is
    // the verified-tick title (e.g. Team vSeva); age (years, see ageYears()) orders the page's "Age" ranking, oldest
    // first. Trailing empty fields are left off. The date of birth itself is never published.
    // Everyone in a vSeva group is listed (0-Vihar Sevaks last), so the page can find any name.
    sevaks: [...sevaks.values()]
      .filter((s) => s.n)
      .sort((a, b) => b.allV - a.allV || a.n.localeCompare(b.n))
      .map((s) => {
        const row = [s.n, s.g, s.o, s.vyV, round1(s.vyK), s.allV, round1(s.allK), s.a || '', s.b || '', s.y || 0];
        while (row.length > 7 && !row[row.length - 1]) row.pop(); // drop trailing empty photo / badge / band
        return row;
      }),
    // [name, city, vyVihars, vyKm, allVihars, allKm, activeSevaksThisVY, lat, lng]. Every group is kept, in the same
    // order as the Sevak rows' group index refers to (the page hides groups with no Vihars). lat / lng place the
    // group on the website map (null until its place is known).
    groups: groups.map((g, i) => [g.n, g.c, g.vyV, round1(g.vyK), g.allV, round1(g.allK), g.vyS.size, located.coords[i]?.[0] ?? null, located.coords[i]?.[1] ?? null]),
    placeCache: located.cache,
    placesPending: located.pending,
    orgs, // not published: lets the refresh line up the groups with their route places
    places: located.places,
  };
}

async function rawHandler(event) {
  try {
    if (event.httpMethod !== 'POST') return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    const { action, part = 'all' } = JSON.parse(event.body || '{}');
    if (action !== 'refresh') throw new HttpError(400, 'Unknown action');
    if (!['all', 'leaderboard', 'routes', 'map'].includes(part)) throw new HttpError(400, 'Unknown part');
    // Only 'map' / 'all' look new places up on the map (slow, external); the others use what is already saved.
    const lookUp = part === 'all' || part === 'map';
    const publishBoard = part !== 'routes';
    const publishRoutes = part !== 'leaderboard';
    // Netlify ends this function after 10 seconds (the "504" the Super Admin saw): map lookups may only start in
    // the first 4 seconds, leaving time to build and publish the files. What is not reached is looked up on the
    // next refresh (the Super Admin card repeats the refresh while placesLeft > 0).
    const lookupsUntil = Date.now() + 4000;
    const budget = (capMs) => (lookUp ? Math.max(0, Math.min(capMs, lookupsUntil - Date.now())) : 0);
    const { sb } = await requireAdmin(event);
    const generatedAt = new Date().toISOString();

    // 1. Top Vihar Sevaks / groups for the landing page, each group with its place on the map
    const placeCache = await readPublished(sb, 'place-coords.json');
    const { placeCache: newCache, placesPending, orgs, places, ...board } = await buildLeaderboard(sb, { placeCache, lookups: lookUp ? 4 : 0, until: lookupsUntil });

    // 2. map data: each group's standard city (Nerul -> Navi Mumbai) and where its route places are. Looked up a
    //    batch at a time; the Super Admin card repeats the refresh while placesLeft > 0.
    const located = (orgs || []).map((o, i) => ({ id: o.id, lat: board.groups[i]?.[7] ?? null, lng: board.groups[i]?.[8] ?? null, area: [places?.[i]?.town, places?.[i]?.city].map((s) => clean(s)).filter(Boolean).join(', ') }));
    let placesByOrg = null, placesLeft = 0;
    try {
      const cities = await syncGroupCities(sb, readAll, located, { budgetMs: budget(1500) });
      board.groups.forEach((g, i) => { g[9] = cities.get(orgs[i].id) || null; });
      if (publishRoutes) {
        const rawRoutes = await readAll(() => sb.from('area_routes').select('organization_id, from_name, to_name, distance_km').in('organization_id', orgs.map((o) => o.id)).order('id'));
        const synced = await syncRoutePlaces(sb, readAll, located.map((g, i) => ({ ...g, area: [cities.get(g.id), g.area].filter(Boolean).join(', ') })), rawRoutes, { budgetMs: budget(4000) });
        placesByOrg = synced.byOrg;
        placesLeft = synced.pending;
      }
      placesLeft += cities.left || 0; // route places and group cities still to look up
    } catch (err) {
      console.warn('[route-directory] map places skipped:', err?.message || err); // the lists still publish
    }

    // 3. the route directory, each route with its two places' points when known
    const { routes, groups } = await buildDirectory(sb, { placesByOrg });
    const cities = new Set(groups.map((g) => g.c).filter(Boolean));
    const doc = {
      v: 1,
      generatedAt,
      stats: { routes: routes.length, groups: groups.length, cities: cities.size },
      groups,
      // [from, to, km, groupIndexes[], via, mapsUrl, fromPoint, toPoint]
      routes,
    };
    if (publishRoutes) await publish(sb, JSON.stringify(doc));
    if (publishBoard) await publish(sb, JSON.stringify({ v: 1, generatedAt, ...board }), 'leaderboard.json');
    if (newCache && JSON.stringify(newCache) !== JSON.stringify(placeCache)) await publish(sb, JSON.stringify(newCache), 'place-coords.json');
    const mapped = board.groups.filter((g) => g[7] != null).length;
    const pointed = routes.filter((r) => r[6] && r[7]).length;

    return { statusCode: 200, body: JSON.stringify({ generatedAt, part, stats: { ...doc.stats, sevaks: board.sevaks.length, mapped, mapPending: placesPending || 0, routesPlaced: pointed, placesLeft } }) };
  } catch (err) {
    return errorResponse(err);
  }
}

export const handler = withCors(rawHandler);
export { buildDirectory, buildLeaderboard }; // also used by scripts to preview the files without publishing
