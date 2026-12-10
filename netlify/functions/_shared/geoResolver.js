// Where the places on each group's routes are, for the website map (public.geo_places, see scripts/geo_places.sql).
//
// "Refresh website data" calls syncRoutePlaces(): every place name a group uses in Manage Routes gets a row; new ones
// are looked up near that group (Google Places first, OpenStreetMap as the free fallback), a few dozen per refresh so
// the function stays within its time limit (the Super Admin card repeats the refresh until none are left).
//
// Choosing the right match: a name like "Octroi Naka" exists in many towns. Each lookup keeps up to 3 candidates near
// the group, and the one kept is the one that best fits the group's routes: a route's two places should be closer, in
// a straight line, than the route's km (about 45% to 105% of it, since roads bend). So "Octroi Naka" for Vashi ends
// up at Vashi's Octroi Naka, not Mulund's, and nothing lands in the sea because a route said 12 km.
//
// Accuracy: exact = a Google match that fits its routes; approx = an OpenStreetMap match, or one that doesn't fit;
// none = not found near the group. Rows a Super Admin fixed by hand (manual) are never changed by a lookup.

const UA = 'vSeva-website-map/1.0 (+https://vseva.vjas.in)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// One map request never holds up the website refresh for long (the whole function must answer within Netlify's
// 10 seconds); a request that times out is simply tried again on the next refresh.
const LOOKUP_TIMEOUT_MS = 2500;
export const nameKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const round5 = (n) => Math.round(n * 1e5) / 1e5;
const km = (a, b) => {
  const r = Math.PI / 180, d1 = (b.lat - a.lat) * r, d2 = (b.lng - a.lng) * r;
  const h = Math.sin(d1 / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(d2 / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

// ---------------------------------------------------------------- lookups
async function googleCandidates(name, area, center, radiusKm, key) {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.displayName,places.location,places.formattedAddress' },
    body: JSON.stringify({
      textQuery: area ? `${name}, ${area}` : name,
      locationBias: { circle: { center: { latitude: center.lat, longitude: center.lng }, radius: Math.min(50000, radiusKm * 1000) } },
      regionCode: 'IN',
      maxResultCount: 3,
    }),
  });
  if (!res.ok) throw new Error(`google ${res.status}`);
  const j = await res.json();
  return (j.places || []).map((p) => ({ lat: round5(p.location.latitude), lng: round5(p.location.longitude), name: p.displayName?.text || '', address: p.formattedAddress || '', src: 'google' }));
}

let nominatimDown = false; // blocked or unreachable once this run: don't wait on it again
async function osmCandidates(name, area, center) {
  const vb = [center.lng - 0.3, center.lat + 0.3, center.lng + 0.3, center.lat - 0.3].join(',');
  const ask = async (q) => {
    if (nominatimDown) throw new Error('osm down');
    const url = `https://nominatim.openstreetmap.org/search?${new URLSearchParams({ q, format: 'jsonv2', limit: '3', viewbox: vb, bounded: '1', countrycodes: 'in' })}`;
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
    await sleep(1100); // Nominatim's limit: one request a second
    if (!res.ok) { if ([403, 429, 503, 629].includes(res.status)) nominatimDown = true; throw new Error(`osm ${res.status}`); }
    return (await res.json()).map((h) => ({ lat: round5(+h.lat), lng: round5(+h.lon), name: String(h.display_name || '').split(',')[0], address: h.display_name || '', src: 'osm' }));
  };
  let out = [];
  let failed = null;
  try {
    out = area ? await ask(`${name}, ${area}`) : [];
    if (!out.length) out = await ask(name);
  } catch (err) { failed = err; if (!/^osm \d/.test(err?.message || '')) nominatimDown = true; } // Nominatim busy or blocking: Photon (same map data, its own limits) still answers
  if (!out.length) {
    try { out = await photonCandidates(name, area, center); } catch (err) { if (failed) throw failed; throw err; }
  }
  return out;
}

// Photon (photon.komoot.io): OpenStreetMap search tuned for partial names, biased to the group's spot
async function photonCandidates(name, area, center) {
  const bbox = [center.lng - 0.3, center.lat - 0.3, center.lng + 0.3, center.lat + 0.3].join(',');
  const ask = async (q) => {
    const url = `https://photon.komoot.io/api/?${new URLSearchParams({ q, lat: String(center.lat), lon: String(center.lng), bbox, limit: '3', lang: 'en' })}`;
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
    await sleep(600);
    if (!res.ok) throw new Error(`photon ${res.status}`);
    return ((await res.json()).features || []).map((f) => {
      const p = f.properties || {};
      const [lng, lat] = f.geometry?.coordinates || [];
      return { lat: round5(+lat), lng: round5(+lng), name: p.name || '', address: [p.name, p.street, p.district, p.city, p.county, p.state].filter(Boolean).join(', '), src: 'osm' };
    });
  };
  let out = await ask(name);
  if (!out.length && area) out = await ask(`${name} ${area.split(',')[0]}`);
  // a house, small temple or farm isn't on the map, but its locality usually is: "Samta Bhawan Tatibandh" ->
  // Tatibandh, "Sadar Bazar Jain Mandir" -> Sadar Bazar (kept as approximate, near the right area)
  if (!out.length) {
    const words = nameKey(name).split(' ').filter((w) => w.length > 2 && !LOCAL_GENERIC.has(w));
    const tries = [words.slice(-2).join(' '), words.slice(-1)[0], words.slice(0, 2).join(' ')].filter((q, i, a) => q && q !== nameKey(name) && a.indexOf(q) === i);
    for (const q of tries) {
      out = (await ask(q)).map((c) => ({ ...c, name: c.name || q }));
      if (out.length) break;
    }
  }
  return out;
}
const LOCAL_GENERIC = new Set(['jain', 'mandir', 'derasar', 'jinalay', 'jinalaya', 'temple', 'nivas', 'niwas', 'bhawan', 'bhavan', 'society', 'school',
  'vasti', 'wasti', 'road', 'station', 'east', 'west', 'north', 'south', 'near', 'opp', 'tirth', 'dham', 'shri', 'shree', 'sri', 'farm', 'house',
  'hotel', 'factory', 'hospital', 'highway', 'colony', 'phata', 'naka', 'chowk', 'circle', 'building', 'tower', 'apartment', 'complex', 'upashray',
  'sthanak', 'dadabadi', 'akhada', 'sevadham', 'seva', 'the', 'and', 'new', 'old']);

/**
 * The standard city a point is in, from map data ("Nerul" -> "Navi Mumbai"): the city when the point is inside one,
 * otherwise its district ("Ahmedabad", "Kolhapur"), never a taluka. Throws when the lookup fails, so a saved city is
 * kept rather than wiped.
 */
export async function cityAt(p) {
  const url = `https://nominatim.openstreetmap.org/reverse?${new URLSearchParams({ lat: String(p.lat), lon: String(p.lng), zoom: '10', format: 'jsonv2', addressdetails: '1' })}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
  await sleep(1100);
  if (!res.ok) throw new Error(`osm ${res.status}`);
  const hit = await res.json();
  const a = hit.address || {};
  const district = String(a.state_district || '').replace(/\s+district$/i, '').trim();
  // a taluka / tehsil / subdistrict is not a city people know (Ghatlodiya Taluka -> Ahmedabad): use the district
  const sub = (s) => /(taluka|tal(u|a)k|tehsil|tahsil|subdistrict|sub-district|mandal|block)\s*$/i.test(String(s || ''));
  const pick = (s) => (s && !sub(s) ? s : null);
  if (['city', 'municipality'].includes(hit.addresstype)) { const n = pick(hit.name); if (n) return n; }
  return pick(a.city) || district || pick(a.town) || pick(a.county) || null;
}

// ---------------------------------------------------------------- choosing among candidates
// How badly a pair of points fits a route of `routeKm`: 0 when the straight line is 45%-105% of it
function misfit(a, b, routeKm) {
  if (!(routeKm > 0)) return 0;
  const d = km(a, b), lo = routeKm * 0.45, hi = routeKm * 1.05;
  return d < lo ? lo - d : d > hi ? d - hi : 0;
}

/**
 * For one group: picks each place's candidate so the group's routes fit their distances best.
 * places: Map(name_key -> { cands, manual, lat, lng }); routes: [{ a: key, b: key, km }]; center: the group's point.
 * Returns Map(name_key -> { lat, lng, accuracy, src, name, address } | null).
 */
export function choose(places, routes, center, areaWords = []) {
  const pick = new Map();
  const options = new Map();
  // Does a candidate's address name the group's area (its town or city)? "Mulund Octroi Naka, Mumbai" for a Vashi
  // group does not; far from the group as well, such a match is more likely another place with the same name.
  const words = [...new Set(areaWords.map((w) => nameKey(w)).filter((w) => w.length > 2))];
  const inArea = (c) => !words.length || words.some((w) => nameKey(c.address || c.name).includes(w));
  for (const [k, p] of places) {
    if (p.manual && p.lat != null) { options.set(k, [{ lat: p.lat, lng: p.lng, src: 'manual', name: '', address: '' }]); continue; }
    options.set(k, (p.cands || [])
      .filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng))
      .filter((c) => inArea(c) || km(center, c) <= 8));
  }
  // start from the candidate nearest the group, then improve each place given its partners' current picks
  for (const [k, cs] of options) pick.set(k, cs.length ? [...cs].sort((x, y) => km(center, x) - km(center, y))[0] : null);
  const routesOf = new Map();
  for (const r of routes) {
    for (const [me, other] of [[r.a, r.b], [r.b, r.a]]) routesOf.set(me, [...(routesOf.get(me) || []), { other, km: r.km }]);
  }
  for (let round = 0; round < 4; round++) {
    for (const [k, cs] of options) {
      if (cs.length < 2) continue;
      let best = null, bestCost = Infinity;
      for (const c of cs) {
        let cost = km(center, c) * 0.02 + (inArea(c) ? 0 : 3); // nearer the group, and in its area, wins a tie
        for (const r of routesOf.get(k) || []) {
          const o = pick.get(r.other);
          if (o) cost += misfit(c, o, r.km);
        }
        if (c.src === 'google') cost -= 0.5; // Google knows local landmarks better
        if (cost < bestCost) { bestCost = cost; best = c; }
      }
      pick.set(k, best);
    }
  }
  const out = new Map();
  for (const [k, c] of pick) {
    if (!c) { out.set(k, null); continue; }
    if (c.src === 'manual') { out.set(k, { ...c, accuracy: 'exact' }); continue; }
    const rs = routesOf.get(k) || [];
    const fits = rs.some((r) => pick.get(r.other) && misfit(c, pick.get(r.other), r.km) === 0);
    out.set(k, { ...c, accuracy: c.src === 'google' && (fits || !rs.length) ? 'exact' : 'approx' });
  }
  return out;
}

// ---------------------------------------------------------------- the refresh step
/**
 * Makes sure every place on every group's routes has a row, looks up pending ones (within `budgetMs`), re-chooses the
 * best candidates and saves them. Returns { byOrg: Map(orgId -> Map(name_key -> {lat,lng,accuracy})), pending }.
 * groups: [{ id, lat, lng, area }] (area = "Town, City" to add to the search); routes: area_routes rows.
 */
export async function syncRoutePlaces(sb, readAll, groups, routes, { budgetMs = 5000, googleKey = process.env.GOOGLE_API_KEY } = {}) {
  const started = Date.now();
  const groupById = new Map(groups.filter((g) => g.lat != null).map((g) => [g.id, g]));
  // 1. a row for every place name each group uses
  const wanted = new Map();
  for (const r of routes) {
    if (!groupById.has(r.organization_id)) continue;
    for (const n of [r.from_name, r.to_name]) {
      const k = nameKey(n);
      if (k) wanted.set(`${r.organization_id}|${k}`, { organization_id: r.organization_id, kind: 'route_place', name_key: k, name: String(n).trim() });
    }
  }
  const rows = await readAll(() => sb.from('geo_places').select('id, organization_id, name_key, name, lat, lng, accuracy, source, candidates, manual, checked_at').eq('kind', 'route_place').order('id'));
  const have = new Set(rows.map((r) => `${r.organization_id}|${r.name_key}`));
  const fresh = [...wanted.entries()].filter(([k]) => !have.has(k)).map(([, v]) => v);
  for (let i = 0; i < fresh.length; i += 500) {
    const { data, error } = await sb.from('geo_places').upsert(fresh.slice(i, i + 500), { onConflict: 'organization_id,kind,name_key', ignoreDuplicates: true }).select('id, organization_id, name_key, name, lat, lng, accuracy, source, candidates, manual, checked_at');
    if (error) throw error;
    rows.push(...(data || []));
  }

  // 2. look up places never looked up, nearest groups first, until the time budget is used
  const maxKmOf = new Map();
  for (const r of routes) maxKmOf.set(r.organization_id, Math.max(maxKmOf.get(r.organization_id) || 0, Number(r.distance_km) || 0));
  const live = (r) => !r.manual && groupById.has(r.organization_id) && wanted.has(`${r.organization_id}|${r.name_key}`);
  // never looked up first; then places that only have OpenStreetMap answers (e.g. looked up where the Google key is
  // refused, like a local test) get one Google try, as soon as Google answers in this run
  const googleTried = (r) => (r.candidates || []).some((c) => c.src === 'google' || c.src === 'google-none');
  const todo = [
    ...rows.filter((r) => live(r) && !r.checked_at),
    ...(googleKey ? rows.filter((r) => live(r) && r.checked_at && !googleTried(r)) : []),
  ];
  let useGoogle = Boolean(googleKey);
  const lookOne = async (row) => {
    const g = groupById.get(row.organization_id);
    const radius = Math.max(30, (maxKmOf.get(row.organization_id) || 0) * 1.5);
    const upgrade = Boolean(row.checked_at);
    if (upgrade && !useGoogle) return; // Google refused this run: leave the OpenStreetMap answer for now
    let cands = [];
    let fromGoogle = false;
    if (useGoogle) {
      try { cands = await googleCandidates(row.name, g.area, g, radius, googleKey); fromGoogle = true; } catch { useGoogle = false; } // key refused: fall back for the rest
    }
    const kept = upgrade ? (row.candidates || []).filter((c) => c.src === 'osm') : [];
    if (!cands.length && !upgrade) {
      try { cands = await osmCandidates(row.name, g.area, g); } catch { if (!fromGoogle) return; } // try again next refresh
    }
    cands = [...cands.filter((c) => km(g, c) <= radius), ...kept];
    // remember that Google was asked even when it found nothing, so it isn't asked again
    if (fromGoogle && !cands.some((c) => c.src === 'google')) cands.push({ src: 'google-none' });
    if (upgrade && !fromGoogle) return;
    const { error } = await sb.from('geo_places').update({ candidates: cands, checked_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', row.id);
    if (!error) { row.candidates = cands; row.checked_at = new Date().toISOString(); }
  };
  let next = 0;
  const worker = async () => {
    while (next < todo.length && Date.now() - started < budgetMs) {
      const row = todo[next++];
      await lookOne(row);
    }
  };
  // Google answers quickly and allows several at once; OpenStreetMap wants one at a time
  await Promise.all(Array.from({ length: useGoogle ? 5 : 1 }, worker));
  // still to do: never looked up, plus (while Google answers) places waiting for their Google try
  const pending = todo.filter((r) => !r.checked_at || (useGoogle && !googleTried(r))).length;

  // 3. choose each group's best candidates from its routes, and save what changed
  const byOrg = new Map();
  const updates = [];
  for (const [orgId, g] of groupById) {
    const mine = rows.filter((r) => r.organization_id === orgId && wanted.has(`${orgId}|${r.name_key}`));
    if (!mine.length) continue;
    const places = new Map(mine.map((r) => [r.name_key, { cands: r.candidates || [], manual: r.manual, lat: r.lat, lng: r.lng }]));
    const rs = routes.filter((r) => r.organization_id === orgId).map((r) => ({ a: nameKey(r.from_name), b: nameKey(r.to_name), km: Number(r.distance_km) || 0 }));
    const chosen = choose(places, rs, g, String(g.area || '').split(/[,/]/));
    const out = new Map();
    for (const r of mine) {
      const c = chosen.get(r.name_key);
      const accuracy = !r.checked_at && !r.manual ? 'pending' : c ? c.accuracy : 'none';
      if (c) out.set(r.name_key, { lat: c.lat, lng: c.lng, accuracy });
      if (!r.manual && (r.lat !== (c?.lat ?? null) || r.lng !== (c?.lng ?? null) || r.accuracy !== accuracy)) {
        updates.push({ id: r.id, organization_id: r.organization_id, kind: 'route_place', name_key: r.name_key, name: r.name, lat: c?.lat ?? null, lng: c?.lng ?? null, accuracy, source: c?.src && c.src !== 'manual' ? c.src : r.source || null, matched_name: c?.name || null, matched_address: c?.address || null, updated_at: new Date().toISOString() });
      }
    }
    byOrg.set(orgId, out);
  }
  // in bulk (one request per 500 rows), so a first run over hundreds of places stays within the time limit
  for (let i = 0; i < updates.length; i += 500) {
    const { error } = await sb.from('geo_places').upsert(updates.slice(i, i + 500), { onConflict: 'id' });
    if (error) throw error;
  }
  return { byOrg, pending, looked: todo.length - pending };
}

/**
 * Each group's standard city from map data (stored on its 'group' row), looked up once per group within `budgetMs`.
 * groups: [{ id, lat, lng }]. Returns Map(orgId -> city).
 */
export async function syncGroupCities(sb, readAll, groups, { budgetMs = 2500 } = {}) {
  const started = Date.now();
  const rows = await readAll(() => sb.from('geo_places').select('id, organization_id, city, lat, lng, checked_at, manual').eq('kind', 'group').order('id'));
  const byOrg = new Map(rows.map((r) => [r.organization_id, r]));
  const out = new Map();
  let left = 0;
  for (const g of groups) {
    if (g.lat == null) continue;
    let row = byOrg.get(g.id);
    const moved = row && !row.manual && (row.lat !== g.lat || row.lng !== g.lng);
    if ((!row || moved || !row.checked_at) && !row?.manual && Date.now() - started < budgetMs) {
      let city;
      try { city = await cityAt(g); } catch { city = undefined; } // lookup failed: keep what is saved, try next time
      if (city !== undefined) {
        const fields = { organization_id: g.id, kind: 'group', name_key: '', lat: g.lat, lng: g.lng, city, accuracy: city ? 'exact' : 'area', source: 'pin', checked_at: new Date().toISOString(), updated_at: new Date().toISOString() };
        const { data } = await sb.from('geo_places').upsert(fields, { onConflict: 'organization_id,kind,name_key' }).select('id, organization_id, city, lat, lng, checked_at, manual').maybeSingle();
        row = data || { ...fields };
      }
    }
    if (row?.city) out.set(g.id, row.city);
    if (!row?.manual && (!row?.city || !row?.checked_at)) left += 1; // no city yet, or saved one still to recheck
  }
  out.left = left; // groups whose city is still to look up (the Super Admin card keeps refreshing while any are left)
  return out;
}
