import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, MapPin, Pause, Play, RotateCcw, Route as RouteIcon, Search, X } from 'lucide-react';
import type { Map as MlMap, Marker as MlMarker } from 'maplibre-gl';
import { useBoard, type Board } from './Leaderboard';
import { useDirectory, type Directory, type RouteRow } from './RouteDirectory';
import { MAP_GROUPS } from './content';

// "Where vSeva walks": a live map of every vSeva group (landing page, loaded lazily).
//
// Data: the two files the Super Admin "Refresh website data" button publishes. leaderboard.json lists every group with
// its Vihars and its map position (route-directory.js, _shared/groupPlaces.js); route-directory.json lists the routes,
// each group carrying its row in the leaderboard ("i"). So the map changes only when a Super Admin refreshes.
//
// Zoomed out, groups near each other show as one city dot with a count, joined to the busiest city by dashed arcs
// ("the vSeva network"). Zoomed in, every group gets its own dot and name. Tapping a group opens its card and makes its
// routes "bloom" out of the dot: one petal per route, its length showing the distance (a picture of the routes, not
// their real path: routes are kept as place names, not coordinates). "Play tour" flies through the busiest groups,
// made for screen recordings.

const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const NEAR_ZOOM = 7.6; // below this, groups merge into city dots
const MERGE_KM = 38; // groups closer than this share a city dot
const ROUTE_LIST_MAX = 40; // routes listed in a group's card

type Pt = { lat: number; lng: number };
interface MapGroup extends Pt {
  i: number; name: string; place: string; city: string;
  vyV: number; vyK: number; allV: number; allK: number; active: number;
  routes: RouteRow[];
}
interface City extends Pt { key: string; name: string; groups: MapGroup[] }

const km = (a: Pt, b: Pt) => {
  const r = Math.PI / 180, d1 = (b.lat - a.lat) * r, d2 = (b.lng - a.lng) * r;
  const h = Math.sin(d1 / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(d2 / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
const fmtKm = (k: number) => (k % 1 ? k.toFixed(1) : String(k));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
// "Kandivali West, Mumbai" -> "Mumbai"; "Pune" -> "Pune"
const cityOf = (place: string) => (place.split(',').pop() || place).trim();

/** Every group with a known position, its routes attached; groups at the same spot are fanned out slightly. */
function buildGroups(board: Board | null, dir: Directory | null): { groups: MapGroup[]; unplaced: string[] } {
  const routesOf = new Map<number, RouteRow[]>();
  if (dir) {
    dir.groups.forEach((g, j) => {
      if (g.i === undefined) return;
      routesOf.set(g.i, dir.routes.filter((r) => r[3].includes(j)));
    });
  }
  const rows = board?.groups || [];
  let groups: MapGroup[] = rows
    .map((g, i) => ({ g, i }))
    .filter(({ g }) => typeof g[7] === 'number' && typeof g[8] === 'number')
    .map(({ g, i }) => ({
      // the city from map data when known (Nerul -> Navi Mumbai), else the last part of what the Captain typed
      i, name: g[0], place: g[1], city: g[9] || cityOf(g[1]), lat: g[7] as number, lng: g[8] as number,
      vyV: g[2], vyK: g[3], allV: g[4], allK: g[5], active: g[6], routes: routesOf.get(i) || [],
    }));
  let unplaced = rows.filter((g) => typeof g[7] !== 'number').map((g) => g[0]);
  // A file published before groups had positions: fall back to the hand-placed list
  if (!groups.length) {
    unplaced = [];
    groups = MAP_GROUPS.map((m, i) => ({
      i: -1 - i, name: m.name, place: `${m.place}, ${m.region.split(',')[0]}`, city: m.region.split(',')[0], lat: m.lat, lng: m.lon,
      vyV: 0, vyK: 0, allV: 0, allK: 0, active: 0, routes: [],
    }));
  }
  // same spot (e.g. two groups with one pin code): spread them on a small ring so both dots can be tapped
  const bySpot = new Map<string, MapGroup[]>();
  for (const g of groups) {
    const k = `${g.lat.toFixed(3)},${g.lng.toFixed(3)}`;
    bySpot.set(k, [...(bySpot.get(k) || []), g]);
  }
  for (const same of bySpot.values()) {
    if (same.length < 2) continue;
    same.forEach((g, n) => {
      const a = (n / same.length) * Math.PI * 2;
      g.lat += Math.sin(a) * 0.012;
      g.lng += Math.cos(a) * 0.012;
    });
  }
  return { groups, unplaced };
}

/** Groups within MERGE_KM of each other share a city dot, named after the city most of them are in. */
function buildCities(groups: MapGroup[]): City[] {
  const cities: City[] = [];
  for (const g of [...groups].sort((a, b) => b.allV - a.allV)) {
    const c = cities.find((x) => km(x, g) < MERGE_KM);
    if (c) {
      c.groups.push(g);
      c.lat = c.groups.reduce((s, m) => s + m.lat, 0) / c.groups.length;
      c.lng = c.groups.reduce((s, m) => s + m.lng, 0) / c.groups.length;
    } else cities.push({ key: String(g.i), name: g.city, lat: g.lat, lng: g.lng, groups: [g] });
  }
  for (const c of cities) {
    const count = new Map<string, number>();
    for (const g of c.groups) count.set(g.city, (count.get(g.city) || 0) + 1);
    c.name = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
    c.key = c.groups.map((g) => g.i).sort((a, b) => a - b).join('-');
  }
  return cities;
}

/** A gentle curve from a to b, as [lng, lat] points. */
function arc(a: Pt, b: Pt, steps = 40): [number, number][] {
  const cx = (a.lng + b.lng) / 2 + (b.lat - a.lat) * 0.2;
  const cy = (a.lat + b.lat) / 2 - (b.lng - a.lng) * 0.2;
  return Array.from({ length: steps + 1 }, (_, n) => {
    const t = n / steps;
    return [(1 - t) ** 2 * a.lng + 2 * (1 - t) * t * cx + t ** 2 * b.lng, (1 - t) ** 2 * a.lat + 2 * (1 - t) * t * cy + t ** 2 * b.lat];
  });
}

/** A group's routes in display order: those with both places on the map first, then by distance. */
const placed = (r: RouteRow) => Boolean(r[6] && r[7]);
const sortRoutes = (routes: RouteRow[]) => [...routes].sort((a, b) => Number(placed(b)) - Number(placed(a)) || b[2] - a[2]);
const shortName = (s: string) => (s.length > 22 ? `${s.slice(0, 21)}…` : s);

const TOUR_FLY_MS = 1500; // the camera's move between tour stops
const TOUR_STOP_MS = TOUR_FLY_MS + 1000; // the move, then a 1 s look
const PETALS_MAX = 12;
type Place = { lat: number; lng: number; name: string };
type Seg = { n: number; a: Pt; b: Pt; acc: 'e' | 'a' | 'p'; km: number };
// What a group's routes draw. Routes whose two places are known: from the real start to the real end. A group with
// none placed yet (its places still to look up): its routes fan out round its dot as petals, each as long as its km
// and named after where it goes, so every group still shows its routes (acc 'p': not the real direction).
function layoutOf(g: Pt, routes: RouteRow[]) {
  const places = new Map<string, Place>();
  const segs: Seg[] = [];
  routes.forEach((r, n) => {
    const a = r[6], b = r[7];
    if (!a || !b) return;
    segs.push({ n, a: { lat: a[0], lng: a[1] }, b: { lat: b[0], lng: b[1] }, acc: a[2] === 'e' && b[2] === 'e' ? 'e' : 'a', km: r[2] });
    places.set(r[0], { lat: a[0], lng: a[1], name: r[0] });
    places.set(r[1], { lat: b[0], lng: b[1], name: r[1] });
  });
  if (!segs.length && routes.length) {
    // the place most of its routes touch sits on the dot; each other place, once, on a petal
    const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const count = new Map<string, number>();
    for (const r of routes) for (const nm of [r[0], r[1]]) count.set(key(nm), (count.get(key(nm)) || 0) + 1);
    const hub = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const petals: { n: number; name: string; km: number }[] = [];
    const seen = new Set([hub]);
    routes.forEach((r, n) => {
      const other = key(r[0]) === hub ? r[1] : key(r[1]) === hub ? r[0] : r[1];
      if (seen.has(key(other)) || petals.length >= PETALS_MAX) return;
      seen.add(key(other));
      petals.push({ n, name: other, km: r[2] });
    });
    petals.forEach((pt, k) => {
      const ang = (k / petals.length) * Math.PI * 2;
      const d = Math.min(14, Math.max(1.5, (pt.km || 2) * 0.6)); // km out from the dot
      const end = { lat: g.lat + (d / 111) * Math.cos(ang), lng: g.lng + (d / (111 * Math.cos((g.lat * Math.PI) / 180))) * Math.sin(ang) };
      segs.push({ n: pt.n, a: g, b: end, acc: 'p', km: pt.km });
      places.set(`p|${key(pt.name)}`, { ...end, name: pt.name });
    });
  }
  return { places, segs };
}
const framePad = (box: HTMLElement | null) =>
  // place names sit to the right of their dots, so leave room on the right for the longest ones
  (box?.clientWidth || 800) < 640 ? { top: 70, bottom: 260, left: 30, right: 90 } : { top: 80, bottom: 50, left: 380, right: 130 };

// Downloads the basemap tiles a view will need before the camera gets there (the browser keeps them, so the map's
// own requests are answered at once and the area names appear with the camera, not after it)
const fetchedTiles = new Set<string>();
function prefetchView(map: MlMap, center: Pt, zoom: number, depth = [0, 2, 4, 6]) {
  // the view itself, and the same spot further out: while the camera flies in, the map draws those (already here)
  // instead of a blank page
  for (const d of depth.slice(1)) if (zoom - d >= 3) prefetchView(map, center, zoom - d, [0]);
  const w = map.getCanvas().clientWidth, h = map.getCanvas().clientHeight;
  const mercY = (lat: number) => { const r = (lat * Math.PI) / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2; };
  const world = 512 * 2 ** zoom; // vector tiles are 512 px
  const cx = ((center.lng + 180) / 360) * world, cy = mercY(center.lat) * world;
  const sources = Object.keys(map.getStyle().sources || {}).map((id) => map.getSource(id) as any).filter((src) => src?.type === 'vector' && src.tiles?.length);
  for (const src of sources) {
    const z = Math.max(0, Math.min(src.maxzoom ?? 14, Math.floor(zoom)));
    const n = 2 ** z, scale = n / world;
    const x0 = Math.floor((cx - w / 2) * scale), x1 = Math.floor((cx + w / 2) * scale);
    const y0 = Math.max(0, Math.floor((cy - h / 2) * scale)), y1 = Math.min(n - 1, Math.floor((cy + h / 2) * scale));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 48) continue;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const url = String(src.tiles[0]).replace('{z}', String(z)).replace('{x}', String(((x % n) + n) % n)).replace('{y}', String(y));
      if (fetchedTiles.has(url)) continue;
      fetchedTiles.add(url);
      fetch(url, { mode: 'cors' }).catch(() => fetchedTiles.delete(url));
    }
  }
}

const IndiaMap: React.FC = () => {
  const { board } = useBoard();
  const { dir } = useDirectory();
  const { groups, unplaced } = useMemo(() => buildGroups(board, dir), [board, dir]);
  const cities = useMemo(() => buildCities(groups), [groups]);
  const hub = useMemo(() => [...cities].sort((a, b) => b.groups.length - a.groups.length || b.groups[0].allV - a.groups[0].allV)[0], [cities]);
  const totalRoutes = dir?.stats.routes ?? 0;

  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const mlRef = useRef<typeof import('maplibre-gl') | null>(null);
  const markers = useRef<MlMarker[]>([]);
  const placeMarkers = useRef<MlMarker[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [near, setNear] = useState(false);
  const [sel, setSel] = useState<MapGroup | null>(null);
  const [hot, setHot] = useState<number | null>(null);
  const [touring, setTouring] = useState(false);
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const fitAll = (animate = true) => {
    const map = mapRef.current, ml = mlRef.current;
    if (!map || !ml || !groups.length) return;
    const b = new ml.LngLatBounds();
    groups.forEach((g) => b.extend([g.lng, g.lat]));
    const narrow = (boxRef.current?.clientWidth || 800) < 640;
    map.fitBounds(b, { padding: narrow ? { top: 70, bottom: 40, left: 30, right: 30 } : { top: 80, bottom: 60, left: 60, right: 60 }, maxZoom: 9, duration: animate && !reduce ? 1200 : 0 });
  };

  // ---------------------------------------------------------------- the map (once)
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    let map: MlMap | null = null;
    let cancelled = false;
    (async () => {
      try {
        const ml = await import('maplibre-gl');
        await import('maplibre-gl/dist/maplibre-gl.css');
        if (cancelled) return;
        mlRef.current = ml;
        map = new ml.Map({
          container: el,
          style: STYLE_URL,
          center: [77, 21.5],
          zoom: 3.6,
          // keep the view on India and around it
          maxBounds: [[55, -2], [105, 40]],
          minZoom: 3,
          cooperativeGestures: true,
          attributionControl: { compact: true },
          dragRotate: false,
          pitchWithRotate: false,
          touchPitch: false,
          fadeDuration: 0,
          maxTileCacheSize: 800, // keep the tour's areas once seen
        });
        map.touchZoomRotate.disableRotation();
        map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
        mapRef.current = map;
        // as soon as the style is in (not after every tile and font, which can take a while far out)
        let setUp = false;
        const onStyle = () => {
          if (!map || setUp) return;
          setUp = true;
          // a quiet basemap: no road names, villages or small towns competing with the group dots, place names in English
          for (const layer of map.getStyle().layers || []) {
            if (layer.type !== 'symbol') continue;
            if (/(highway|road|poi|airport|village|hamlet|suburb|neighbourhood|label_other|label_town|water_name|housenumber)/.test(layer.id)) {
              map.setLayoutProperty(layer.id, 'visibility', 'none');
            } else if (map.getLayoutProperty(layer.id, 'text-field')) {
              map.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ['get', 'name']]);
              // city names help far out; up close the group labels take over
              if (/label_city/.test(layer.id)) map.setLayerZoomRange(layer.id, 0, 7);
            }
          }
          map.addSource('net', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          map.addLayer({ id: 'net', type: 'line', source: 'net', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#1d1d1b', 'line-opacity': 0.42, 'line-width': 1.6, 'line-dasharray': [2, 2.5] } });
          map.addLayer({ id: 'net-hot', type: 'line', source: 'net', filter: ['==', ['get', 'to'], ''], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#e8730c', 'line-width': 3 } });
          // the selected group's routes, from each route's real start to its real end: solid when both places were
          // found exactly, dashed when one is approximate; the hovered route on top, its km along the line
          map.addSource('sel', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          map.addLayer({ id: 'sel-line', type: 'line', source: 'sel', filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'acc'], 'e']], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#e8730c', 'line-width': 2.4, 'line-opacity': 0.85 } });
          map.addLayer({ id: 'sel-line-approx', type: 'line', source: 'sel', filter: ['all', ['==', ['geometry-type'], 'LineString'], ['in', ['get', 'acc'], ['literal', ['a', 'p']]]], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#e8730c', 'line-width': 2, 'line-opacity': 0.7, 'line-dasharray': [1.6, 1.6] } });
          map.addLayer({ id: 'sel-hot', type: 'line', source: 'sel', filter: ['==', ['get', 'n'], -1], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#1d1d1b', 'line-width': 4.5 } });
          map.addLayer({ id: 'sel-km', type: 'symbol', source: 'sel', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'km'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': false }, paint: { 'text-color': '#1d1d1b', 'text-halo-color': '#fbfaf7', 'text-halo-width': 2 } });
          map.addLayer({ id: 'sel-pt', type: 'circle', source: 'sel', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-color': '#e8730c', 'circle-stroke-width': 2.2 } });
          setReady(true);
        };
        map.on('style.load', onStyle);
        map.on('load', onStyle);
        map.on('zoom', () => setNear((map?.getZoom() || 0) >= NEAR_ZOOM));
        map.on('error', (e) => console.warn('[map]', e?.error?.message || e));
      } catch {
        setFailed(true); // no WebGL: the city list below still works
      }
    })();
    return () => { cancelled = true; markers.current.forEach((m) => m.remove()); placeMarkers.current.forEach((m) => m.remove()); map?.remove(); mapRef.current = null; };
  }, []);

  // first fit once the data and the map are both there
  const fitted = useRef(false);
  useEffect(() => { if (ready && groups.length && !fitted.current) { fitted.current = true; fitAll(false); } }, [ready, groups.length]);

  // ---------------------------------------------------------------- network arcs: hub city to every other city
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !hub) return;
    const src = map.getSource('net') as any;
    src?.setData({
      type: 'FeatureCollection',
      features: cities.filter((c) => c !== hub).map((c) => ({ type: 'Feature', properties: { to: c.key }, geometry: { type: 'LineString', coordinates: arc(hub, c) } })),
    });
    map.setLayoutProperty('net', 'visibility', near ? 'none' : 'visible');
    map.setLayoutProperty('net-hot', 'visibility', near ? 'none' : 'visible');
    // the dashes walk along the arcs (paused for reduced motion and while the map is off screen)
    if (reduce || near) return;
    const seq = [[0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0], [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5]];
    let step = 0, visible = true;
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; });
    if (boxRef.current) io.observe(boxRef.current);
    const t = window.setInterval(() => {
      if (!visible || !map.getLayer('net')) return;
      step = (step + 1) % seq.length;
      map.setPaintProperty('net', 'line-dasharray', seq[step]);
    }, 90);
    return () => { window.clearInterval(t); io.disconnect(); };
  }, [ready, cities, hub, near, reduce]);

  // ---------------------------------------------------------------- dots: merged by distance ON SCREEN at this zoom
  // Groups whose dots would touch at the current zoom share one numbered dot (named after the city most of them are
  // in); zooming in splits them apart, down to one dot per group with its name. Redone after every zoom.
  const [viewTick, setViewTick] = useState(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const bump = () => setViewTick((t) => t + 1);
    map.on('zoomend', bump);
    return () => { map.off('zoomend', bump); };
  }, [ready]);

  useEffect(() => {
    const map = mapRef.current, ml = mlRef.current;
    if (!ready || !map || !ml) return;
    markers.current.forEach((m) => m.remove());
    markers.current = [];
    const add = (el: HTMLElement, p: Pt, left: boolean) => {
      const label = el.getAttribute('aria-label') || '';
      markers.current.push(new ml.Marker({ element: el, anchor: left ? 'right' : 'left', offset: [left ? 11 : -11, 0] }).setLngLat([p.lng, p.lat]).addTo(map));
      el.setAttribute('aria-label', label); // MapLibre sets its own "Map marker" label
    };

    const RADIUS = 52; // px: closer than this, two dots merge
    const pts = groups.map((g) => ({ g, p: map.project([g.lng, g.lat]) }));
    const clusters: { members: MapGroup[]; x: number; y: number }[] = [];
    for (const { g, p } of [...pts].sort((a, b) => b.g.allV - a.g.allV)) {
      const c = clusters.find((k) => Math.hypot(k.x - p.x, k.y - p.y) < RADIUS);
      if (c) {
        c.members.push(g);
        c.x = (c.x * (c.members.length - 1) + p.x) / c.members.length;
        c.y = (c.y * (c.members.length - 1) + p.y) / c.members.length;
      } else clusters.push({ members: [g], x: p.x, y: p.y });
    }
    // labels alternate sides, left to right across the screen, so neighbours don't cover each other
    const byX = [...clusters].sort((a, b) => a.x - b.x);
    const hubKeys = new Set(hub?.groups.map((g) => g.i));
    for (const c of clusters) {
      const left = byX.indexOf(c) % 2 === 1;
      const el = document.createElement('button');
      el.type = 'button';
      const where = map.unproject([c.x, c.y]);
      if (c.members.length > 1) {
        const count = new Map<string, number>();
        for (const g of c.members) count.set(g.city, (count.get(g.city) || 0) + 1);
        const name = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
        const isHub = !near && c.members.some((g) => hubKeys.has(g.i));
        el.className = `vs-mk${isHub ? ' vs-mk--hub' : ''}${left ? ' vs-mk--left' : ''}`;
        el.setAttribute('aria-label', `${name}: ${c.members.length} Vihar Seva groups. Zoom in`);
        el.innerHTML = `<span class="vs-mk-dot">${c.members.length}</span><span class="vs-mk-label">${esc(name)}</span>`;
        el.addEventListener('click', () => {
          setTouring(false);
          const b = new ml.LngLatBounds();
          c.members.forEach((g) => b.extend([g.lng, g.lat]));
          map.fitBounds(b, { padding: 110, maxZoom: 12.5, duration: reduce ? 0 : 1100 });
        });
        add(el, { lat: where.lat, lng: where.lng }, left);
      } else {
        const g = c.members[0];
        el.className = `vs-mk vs-mk--group${left ? ' vs-mk--left' : ''}${sel?.i === g.i ? ' is-active' : ''}${!near && hubKeys.has(g.i) ? ' vs-mk--hub' : ''}`;
        el.setAttribute('aria-label', `${g.name}, ${g.place}`);
        // far out a lone group is named by its city; up close by the group's own name
        el.innerHTML = near
          ? `<span class="vs-mk-dot"></span><span class="vs-mk-label">${esc(g.name)}<small>${esc(g.place)}</small></span>`
          : `<span class="vs-mk-dot"></span><span class="vs-mk-label">${esc(g.city)}</span>`;
        el.addEventListener('click', () => { setTouring(false); setSel(g); });
        add(el, g, left);
      }
    }
  }, [ready, near, viewTick, groups, hub, sel?.i]);

  // where the camera goes for a group: the group and every mapped place on its routes
  const touringRef = useRef(false);
  const frameOf = (g: MapGroup) => {
    const map = mapRef.current, ml = mlRef.current;
    if (!map || !ml) return null;
    const pad = framePad(boxRef.current);
    const { places } = layoutOf(g, sortRoutes(g.routes));
    const bounds = new ml.LngLatBounds([g.lng, g.lat], [g.lng, g.lat]);
    places.forEach((p) => bounds.extend([p.lng, p.lat]));
    // no mapped places: just the group's spot, at street-ish zoom (or closer if already closer)
    const cam = map.cameraForBounds(bounds, { padding: pad, maxZoom: places.size ? 13.5 : Math.max(map.getZoom(), 11) });
    if (!cam?.center || cam.zoom == null) return null;
    const c = ml.LngLat.convert(cam.center);
    return { center: [c.lng, c.lat] as [number, number], zoom: cam.zoom };
  };

  // ---------------------------------------------------------------- the selected group: its routes on the real map
  const selRoutes = useMemo(() => (sel ? sortRoutes(sel.routes) : []), [sel]);
  useEffect(() => {
    const map = mapRef.current, ml = mlRef.current;
    placeMarkers.current.forEach((m) => m.remove());
    placeMarkers.current = [];
    const src = map?.getSource('sel') as any;
    if (!ready || !map || !ml) return;
    if (!sel) { src?.setData({ type: 'FeatureCollection', features: [] }); return; }
    const features: any[] = [];
    const { places, segs } = layoutOf(sel, selRoutes);
    for (const sg of segs) features.push({ type: 'Feature', properties: { n: sg.n, acc: sg.acc, km: `${fmtKm(sg.km)} km` }, geometry: { type: 'LineString', coordinates: arc(sg.a, sg.b, 24) } });
    for (const p of places.values()) features.push({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } });
    src?.setData({ type: 'FeatureCollection', features });
    // each place's name next to its dot
    for (const p of places.values()) {
      const el = document.createElement('span');
      el.className = 'vs-place';
      el.textContent = shortName(p.name);
      placeMarkers.current.push(new ml.Marker({ element: el, anchor: 'left', offset: [8, 0] }).setLngLat([p.lng, p.lat]).addTo(map));
    }
    // frame the group and all its mapped places, leaving room for the card (quicker during the tour)
    const view = frameOf(sel);
    // flyTo rises out and back in, through views the map already has, so it never shows a blank page on the way
    if (view) map.flyTo({ ...view, duration: reduce ? 0 : touringRef.current ? TOUR_FLY_MS : 1600, essential: true });
  }, [ready, sel, selRoutes]);

  // the hovered route in the card, highlighted on the map
  useEffect(() => {
    const map = mapRef.current;
    if (ready && map?.getLayer('sel-hot')) map.setFilter('sel-hot', ['==', ['get', 'n'], hot ?? -1]);
  }, [ready, hot]);

  // ---------------------------------------------------------------- tour: the busiest groups, one after another
  useEffect(() => {
    if (!touring) return;
    // groups with routes on the real map first, then groups with routes (petals), busiest first
    const rank = (g: MapGroup) => (g.routes.some(placed) ? 2 : g.routes.length ? 1 : 0);
    const stops = [...groups].sort((a, b) => rank(b) - rank(a) || b.allV - a.allV).slice(0, 8);
    if (!stops.length) return;
    // fetch every stop's map tiles first, so each area's names are already there when the camera arrives
    const map = mapRef.current;
    if (map) {
      const views = stops.map(frameOf);
      views.forEach((v, k) => {
        if (!v) return;
        prefetchView(map, { lng: v.center[0], lat: v.center[1] }, v.zoom);
        // halfway to the next stop, where the flight is at its highest
        const nx = views[k + 1];
        if (nx) prefetchView(map, { lng: (v.center[0] + nx.center[0]) / 2, lat: (v.center[1] + nx.center[1]) / 2 }, Math.max(4, Math.min(v.zoom, nx.zoom) - 5), [0, 2]);
      });
    }
    touringRef.current = true;
    let n = 0;
    setSel(stops[0]);
    const t = window.setInterval(() => {
      n += 1;
      if (n >= stops.length) { setTouring(false); setSel(null); fitAll(); return; }
      setSel(stops[n]);
    }, TOUR_STOP_MS);
    return () => { window.clearInterval(t); touringRef.current = false; };
  }, [touring]);

  const close = () => { setSel(null); setHot(null); setTouring(false); };

  // A city: one group opens its card, several zoom to fit them all
  const goCity = (c: City) => {
    setTouring(false);
    const map = mapRef.current, ml = mlRef.current;
    if (c.groups.length === 1) { setSel(c.groups[0]); }
    else if (map && ml) { setSel(null); const b = new ml.LngLatBounds(); c.groups.forEach((g) => b.extend([g.lng, g.lat])); map.fitBounds(b, { padding: 90, maxZoom: 11.5, duration: reduce ? 0 : 1100 }); }
    boxRef.current?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  };
  const goGroup = (g: MapGroup) => {
    setTouring(false); setHot(null); setSel(g); // selecting a group flies the map to it and opens its card
    boxRef.current?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  };

  // Search: cities and groups whose name, town or city contains what was typed
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState(0);
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9\u0900-\u0aff]+/g, ' ').trim();
  const results = useMemo(() => {
    const n = norm(q);
    if (n.length < 2) return [];
    const hit = (t: string) => norm(t).includes(n);
    const starts = (t: string) => norm(t).startsWith(n);
    const cityHits = cities
      .filter((c) => c.groups.length > 1 && hit(c.name))
      .sort((a, b) => Number(starts(b.name)) - Number(starts(a.name)) || b.groups.length - a.groups.length)
      .map((c) => ({ kind: 'city' as const, key: `c${c.key}`, title: c.name, sub: `${c.groups.length} groups`, c }));
    const groupHits = groups
      .filter((g) => hit(g.name) || hit(g.place) || hit(g.city))
      .sort((a, b) => Number(starts(b.name) || starts(b.city)) - Number(starts(a.name) || starts(a.city)) || b.allV - a.allV)
      .map((g) => ({ kind: 'group' as const, key: `g${g.i}`, title: g.name, sub: g.place || g.city, g }));
    return [...cityHits, ...groupHits].slice(0, 8);
  }, [q, cities, groups]);
  type Result = (typeof results)[number];
  const pick = (r: Result | undefined) => {
    if (!r) return;
    if (r.kind === 'city') goCity(r.c); else goGroup(r.g);
    setQ(r.title); setOpen(false);
  };
  const listRoutes = selRoutes.slice(0, ROUTE_LIST_MAX);
  const mappedCount = selRoutes.filter(placed).length;
  const stats = [
    [String(groups.length), 'groups on the map'],
    [String(new Set(cities.map((c) => c.name)).size), 'cities'],
    ...(totalRoutes ? [[String(totalRoutes), 'Vihar routes']] : []),
  ];

  return (
    <div>
      {/* search a city or a group: picks fly the map there */}
      <div className="vs-map-search" role="search">
        <label htmlFor="vs-map-q" className="sr-only">Search a city or Vihar Seva group on the map</label>
        <Search size={17} className="vs-map-search-ic" aria-hidden />
        <input
          id="vs-map-q"
          type="search"
          value={q}
          placeholder="Search a city or group, e.g. Surat, Nimbahera"
          autoComplete="off"
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls="vs-map-q-list"
          aria-activedescendant={open && results[cur] ? `vs-map-q-${results[cur].key}` : undefined}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setCur(0); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setCur((i) => Math.min(i + 1, results.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setCur((i) => Math.max(i - 1, 0)); }
            else if (e.key === 'Enter') { e.preventDefault(); pick(results[cur]); }
            else if (e.key === 'Escape') { setOpen(false); }
          }}
        />
        {q && <button type="button" className="vs-map-search-x" aria-label="Clear search" onClick={() => { setQ(''); setOpen(false); }}><X size={15} /></button>}
        {open && norm(q).length >= 2 && (
          <ul id="vs-map-q-list" role="listbox" className="vs-map-search-list">
            {results.length ? results.map((r, n) => (
              <li
                key={r.key}
                id={`vs-map-q-${r.key}`}
                role="option"
                aria-selected={n === cur}
                className={n === cur ? 'is-cur' : ''}
                onMouseEnter={() => setCur(n)}
                onMouseDown={(e) => { e.preventDefault(); pick(r); }}
              >
                <MapPin size={15} className="shrink-0 text-[color:var(--saffron-deep)]" aria-hidden />
                <span className="min-w-0 flex-1"><b className="block truncate">{r.title}</b><small className="block truncate">{r.sub}</small></span>
                <em>{r.kind === 'city' ? 'City' : 'Group'}</em>
              </li>
            )) : <li className="vs-map-search-none">No vSeva group there yet. <a href="/contact#onboarding">Bring yours →</a></li>}
          </ul>
        )}
      </div>

      <div className="vs-map relative overflow-hidden rounded-[28px] border border-[color:var(--line)] bg-[#f4f3ef]">
        <div ref={boxRef} className="vs-map-canvas h-[520px] w-full sm:h-[600px]" />
        {!ready && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-[color:var(--muted)]">
            {failed ? 'The map needs WebGL. The groups are listed below.' : 'Loading the map…'}
          </div>
        )}

        {/* top bar: what the map shows + tour / reset */}
        <div className="pointer-events-none absolute left-3 right-14 top-3 flex flex-wrap items-start gap-2 sm:left-4 sm:top-4">
          <div className="vs-map-chip pointer-events-auto">
            {stats.map(([n, l]) => <span key={l}><b>{n}</b> {l}</span>)}
          </div>
          <button type="button" onClick={() => (touring ? close() : (setHot(null), setTouring(true)))} className="vs-map-btn pointer-events-auto" disabled={!ready}>
            {touring ? <Pause size={15} /> : <Play size={15} />} {touring ? 'Stop tour' : 'Play tour'}
          </button>
          {(sel || near) && (
            <button type="button" onClick={() => { close(); fitAll(); }} className="vs-map-btn pointer-events-auto">
              <RotateCcw size={15} /> All of India
            </button>
          )}
        </div>

        {/* the selected group's card */}
        {sel && (
          <aside className="vs-map-card" aria-live="polite">
            <button type="button" onClick={close} className="vs-map-card-x" aria-label="Close"><X size={16} /></button>
            <p className="vs-eyebrow !text-[color:var(--saffron-deep)]"><MapPin size={12} className="mr-1 inline" />{sel.place}</p>
            <h3 className="mt-1 text-[1.15rem] font-bold leading-tight text-[color:var(--ink)]">{sel.name}</h3>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="vs-map-stat"><dt>{board?.vy?.label || 'This year'}</dt><dd>{sel.vyV}<small> Vihars</small></dd></div>
              <div className="vs-map-stat"><dt>Kilometres</dt><dd>{fmtKm(sel.vyK)}<small> km</small></dd></div>
              <div className="vs-map-stat"><dt>Active</dt><dd>{sel.active}<small> Sevaks</small></dd></div>
            </dl>
            {listRoutes.length ? (
              <>
                <p className="mt-4 flex items-center gap-1.5 text-[0.8rem] font-semibold text-[color:var(--ink)]">
                  <RouteIcon size={14} /> {sel.routes.length} route{sel.routes.length === 1 ? '' : 's'}{mappedCount ? ` · ${mappedCount} on the map` : ''}
                </p>
                <ul className="vs-map-routes" onMouseLeave={() => setHot(null)}>
                  {listRoutes.map((r, n) => {
                    const acc = !placed(r) ? 'none' : r[6]![2] === 'e' && r[7]![2] === 'e' ? 'exact' : 'approx';
                    return (
                      <li key={n} onMouseEnter={() => setHot(placed(r) || !mappedCount ? n : null)} className={hot === n ? 'is-hot' : ''}>
                        <i className={`vs-acc vs-acc--${acc}`} title={acc === 'exact' ? 'Both places found' : acc === 'approx' ? 'Places found approximately' : 'Not on the map yet'} />
                        <span className="min-w-0 flex-1 truncate">{r[0]} → {r[1]}{r[4] ? <small> via {r[4]}</small> : null}</span>
                        <b>{fmtKm(r[2])} km</b>
                        {r[5] && <a href={r[5]} target="_blank" rel="noopener" aria-label={`Open ${r[0]} to ${r[1]} in Maps`} onClick={(e) => e.stopPropagation()}><ExternalLink size={13} /></a>}
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[0.7rem] text-[color:var(--muted)]">
                  <span><i className="vs-acc vs-acc--exact" /> found</span>
                  <span><i className="vs-acc vs-acc--approx" /> approximate</span>
                  <span><i className="vs-acc vs-acc--none" /> not on the map yet</span>
                  <span>Lines join start and end, not the road itself.</span>
                </p>
              </>
            ) : (
              <p className="mt-4 text-[0.8rem] text-[color:var(--muted)]">This group hasn’t shared its routes on vSeva yet.</p>
            )}
            <a href="/vihar-routes" className="mt-3 inline-flex items-center gap-1 text-[0.82rem] font-semibold text-[color:var(--saffron-deep)] hover:underline">All Vihar routes →</a>
          </aside>
        )}
      </div>

      {/* every city and its groups, as tappable chips (also the fallback when the map can't load) */}
      <ul className="mt-5 flex flex-wrap gap-2" aria-label="Vihar Seva groups by city">
        {[...cities].sort((a, b) => b.groups.length - a.groups.length).map((c) => (
          <li key={c.key}>
            <button type="button" onClick={() => goCity(c)} className="vs-map-city">
              {c.name} <span>{c.groups.length}</span>
            </button>
          </li>
        ))}
      </ul>
      {unplaced.length > 0 && <p className="mt-2 text-[0.75rem] text-[color:var(--muted)]">Also on vSeva: {unplaced.join(', ')}.</p>}
      <p className="mt-2 text-[0.75rem] text-[color:var(--muted)]">Tap a city to zoom in, a group to see its routes. Use two fingers, or Ctrl + scroll, to zoom the map.</p>
    </div>
  );
};

export default IndiaMap;
