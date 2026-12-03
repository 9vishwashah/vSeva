// Fills netlify/functions/_shared/place-coords.json with every vSeva group's map position (run once, or when many new
// groups joined), so "Refresh website data" doesn't have to look up dozens of places in one go:
//   node scripts/seed-place-coords.mjs
// Reads (never writes) the database with SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY from .env.local. The file holds only
// place keys (pin code / town names) and coordinates, no names or contact details.
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { groupPlaces, locate } from '../netlify/functions/_shared/groupPlaces.js';

const root = path.resolve(import.meta.dirname, '..');
dotenv.config({ path: path.join(root, '.env.local') });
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

const file = path.join(root, 'netlify/functions/_shared/place-coords.json');
const orgs = await readAll(() => sb.from('organizations').select('id, name, city, town').is('brand', null).order('id'));
const places = await groupPlaces(sb, orgs, readAll);
console.log(`${orgs.length} groups; looking up places (about one per second)...`);
const { coords, cache } = await locate(places, JSON.parse(fs.readFileSync(file, 'utf8')), Infinity);
const keep = Object.fromEntries(Object.entries(cache).sort());
fs.writeFileSync(file, JSON.stringify(keep, null, 1) + '\n');
orgs.forEach((o, i) => console.log(`${coords[i] ? coords[i].join(', ').padEnd(16) : 'NOT FOUND'.padEnd(16)} ${[places[i].town, places[i].city, places[i].state, places[i].pin].filter(Boolean).join(' · ')}`));
console.log(`\nplaced ${coords.filter(Boolean).length} of ${orgs.length}; seed has ${Object.keys(keep).length} entries`);
