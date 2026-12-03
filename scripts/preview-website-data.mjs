// Local preview of the files "Refresh website data" publishes (route-directory.json, leaderboard.json), built the same
// way as the refresh (netlify/functions/route-directory.js) but without publishing anything:
//   node scripts/preview-website-data.mjs            (map places: no new lookups)
//   node scripts/preview-website-data.mjs --lookup   (also looks up new group cities and route places, saving them to
//                                                     the geo_places table; slow: OpenStreetMap allows one a second)
//   node scripts/preview-website-data.mjs --cities   (only looks up group cities)
// Writes public/_preview/ (gitignored). In the dev site, point the pages at them once (browser console):
//   localStorage.leaderboardSrc = '/_preview/leaderboard.json'; localStorage.routeDirectorySrc = '/_preview/route-directory.json'
// Reads with SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY from .env.local.
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { buildDirectory, buildLeaderboard } from '../netlify/functions/route-directory.js';
import { syncGroupCities, syncRoutePlaces } from '../netlify/functions/_shared/geoResolver.js';

const root = path.resolve(import.meta.dirname, '..');
dotenv.config({ path: path.join(root, '.env.local'), quiet: true });
const lookup = process.argv.includes('--lookup');
const citiesOnly = process.argv.includes('--cities');
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const readAll = async (build) => {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw error;
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
};
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const out = path.join(root, 'public/_preview');
fs.mkdirSync(out, { recursive: true });
const generatedAt = new Date().toISOString();

const { placeCache, placesPending, orgs, places, ...board } = await buildLeaderboard(sb, { lookups: 0 });
const located = orgs.map((o, i) => ({ id: o.id, lat: board.groups[i]?.[7] ?? null, lng: board.groups[i]?.[8] ?? null, area: [places[i]?.town, places[i]?.city].map(clean).filter(Boolean).join(', ') }));
const cities = await syncGroupCities(sb, readAll, located, { budgetMs: lookup || citiesOnly ? 10 * 60 * 1000 : 0 });
board.groups.forEach((g, i) => { g[9] = cities.get(orgs[i].id) || null; });
const rawRoutes = await readAll(() => sb.from('area_routes').select('organization_id, from_name, to_name, distance_km').in('organization_id', orgs.map((o) => o.id)).order('id'));
const synced = await syncRoutePlaces(sb, readAll, located.map((g) => ({ ...g, area: [cities.get(g.id), g.area].filter(Boolean).join(', ') })), rawRoutes, { budgetMs: lookup ? 30 * 60 * 1000 : 0 });
const { routes, groups } = await buildDirectory(sb, { placesByOrg: synced.byOrg });

fs.writeFileSync(path.join(out, 'route-directory.json'), JSON.stringify({ v: 1, generatedAt, stats: { routes: routes.length, groups: groups.length, cities: new Set(groups.map((g) => g.c)).size }, groups, routes }));
fs.writeFileSync(path.join(out, 'leaderboard.json'), JSON.stringify({ v: 1, generatedAt, ...board }));
const placed = routes.filter((r) => r[6] && r[7]).length;
console.log(`groups: ${board.groups.length}, ${board.groups.filter((g) => g[7] != null).length} on the map, ${cities.size} with a map city`);
console.log(`routes: ${routes.length}, ${placed} with both places on the map (${routes.filter((r) => r[6] && r[7] && r[6][2] === 'e' && r[7][2] === 'e').length} exact); places still to look up: ${synced.pending}`);
