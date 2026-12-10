// Where each vSeva group is, for the website map (route-directory.js, "Refresh website data").
//
// A group's place comes from its Captain's registration: the pin code first (most precise), else town / city /
// state. Places are looked up once on OpenStreetMap (Nominatim, free) and remembered: in place-coords.json
// next to this file (the seed, committed) and in public-data/place-coords.json (filled by each refresh). So a
// refresh only looks up groups it has never seen, a few at a time, at Nominatim's polite rate of one per second.
// Only place names and pin codes are sent, never a person's details. Positions are rounded to ~100 m (a town, not
// an address).
import seed from './place-coords.json' with { type: 'json' };

const UA = 'vSeva-website-map/1.0 (+https://vseva.vjas.in)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// One map request never holds up the website refresh for long (the whole function must answer within Netlify's
// 10 seconds); a request that times out is simply tried again on the next refresh.
const LOOKUP_TIMEOUT_MS = 2500;
const norm = (s) => String(s || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const round3 = (n) => Math.round(n * 1000) / 1000;
// India's rough box: anything outside is a bad lookup
const inIndia = (lat, lng) => lat > 6 && lat < 37.5 && lng > 68 && lng < 97.5;

/** The keys a group can be found by: its pin code (if it looks valid), then its place names. */
export function placeKeys(p) {
  const keys = [];
  const pin = String(p.pin || '').replace(/\D/g, '');
  if (/^[1-8]\d{5}$/.test(pin)) keys.push(`pin:${pin}|${norm(p.state)}`);
  const place = [p.town, p.city, p.state].map(norm).filter(Boolean).join('|');
  if (place) keys.push(`place:${place}`);
  return keys;
}

async function nominatim(params) {
  const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ format: 'jsonv2', addressdetails: '1', limit: '1', countrycodes: 'in', ...params })}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Nominatim ${res.status}`);
  const [hit] = await res.json();
  return hit || null;
}

// A pin code lookup is trusted only when it lands in the state the Captain gave (a mistyped pin can be in
// another state entirely, e.g. a Mumbai group with a Kashmir pin)
const stateMatches = (hit, state) => !state || norm(hit?.address?.state).includes(norm(state)) || norm(state).includes(norm(hit?.address?.state));

async function byPin(p) {
  const hit = await nominatim({ postalcode: String(p.pin).replace(/\D/g, '') });
  await sleep(1100);
  return hit && stateMatches(hit, p.state) && inIndia(+hit.lat, +hit.lon) ? [round3(+hit.lat), round3(+hit.lon)] : null;
}

async function byPlace(p) {
  const q = [p.town, p.city, p.district, p.state].map((s) => String(s || '').replace(/\(.*?\)/g, ' ').trim()).filter(Boolean);
  if (!q.length) return null;
  const hit = await nominatim({ q: [...new Set(q)].join(', ') });
  await sleep(1100);
  return hit && inIndia(+hit.lat, +hit.lon) ? [round3(+hit.lat), round3(+hit.lon)] : null;
}

/**
 * Finds every group's [lat, lng]. `places` = [{ town, city, district, state, pin }] in group order; `cache` = known
 * key -> [lat, lng] (null = looked up, not found). A pin code answer is remembered under the pin only and a town
 * answer under the town only, so two groups in one city with different pins get their own dots. Makes at most
 * `budget` lookups, none started after `until` (a Date.now() time). Returns { coords, cache, pending } (pending = groups still to look up next time).
 */
export async function locate(places, cache = {}, budget = 4, until = Infinity) {
  const known = { ...seed, ...cache };
  const coords = [];
  let pending = 0;
  const ask = async (key, fn, p) => {
    if (Array.isArray(known[key])) return known[key];
    if (key in known) return null; // looked up before: not found
    if (budget <= 0 || Date.now() >= until) { pending += 1; return null; } // out of lookups or out of time
    budget -= 1;
    try { known[key] = await fn(p); } catch { return null; } // network trouble: try again next refresh
    return known[key];
  };
  for (const p of places) {
    const keys = placeKeys(p);
    const pinKey = keys.find((k) => k.startsWith('pin:'));
    const placeKey = keys.find((k) => k.startsWith('place:'));
    let hit = pinKey ? await ask(pinKey, byPin, p) : null;
    if (!hit && placeKey) hit = await ask(placeKey, byPlace, p);
    coords.push(hit || null);
  }
  return { coords, cache: known, pending };
}

/** Each group's place details from its first Captain's registration request (pin code, town, city, state). */
export async function groupPlaces(sb, orgs, readAll) {
  const ids = orgs.map((o) => o.id);
  const captains = await readAll(() =>
    sb.from('profiles').select('organization_id, username, created_at').in('organization_id', ids).eq('role', 'admin').order('created_at'));
  const emailOf = new Map();
  const asTyped = new Set();
  for (const c of captains) {
    if (emailOf.has(c.organization_id) || !c.username) continue;
    emailOf.set(c.organization_id, String(c.username).toLowerCase());
    asTyped.add(String(c.username));
  }
  // the request may carry the email in other letter case than the login: ask for both spellings
  const emails = [...new Set([...asTyped, ...emailOf.values()])];
  const reqs = emails.length
    ? await readAll(() => sb.from('registration_requests').select('email, pin_code, town, city, district, state, created_at').in('email', emails).order('created_at'))
    : [];
  const reqOf = new Map();
  for (const r of reqs) reqOf.set(String(r.email || '').toLowerCase(), r); // the latest request wins (ordered oldest first)
  return orgs.map((o) => {
    const r = reqOf.get(emailOf.get(o.id)) || {};
    return { town: o.town || r.town || '', city: o.city || r.city || '', district: r.district || '', state: r.state || '', pin: r.pin_code || '' };
  });
}
