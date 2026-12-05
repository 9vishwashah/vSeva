import React, { useEffect, useState } from 'react';
import { ExternalLink, Loader2, MapPin, RefreshCw, Route, Trophy } from 'lucide-react';
import { dataService } from '../services/dataService';
import { useToast } from '../context/ToastContext';
import { BRAND } from '@brand';

// Super Admin: the public website data (vseva.vjas.in), one button per job (netlify/functions/route-directory.js):
//   Leaderboard      leaderboard.json, the Top Vihar Sevaks / groups (quick, no map lookups)
//   Route directory  route-directory.json, /vihar-routes and the landing page section (uses map places already saved)
//   Map places       looks up new route places and group cities, then republishes both files with their points
//   Refresh all      all three. The website only changes when one of these is tapped.
const BASE = `${import.meta.env.VITE_SUPABASE_URL || ''}/storage/v1/object/public/public-data`;

type Part = 'all' | 'leaderboard' | 'routes' | 'map';
interface RouteInfo { generatedAt: string; stats: { routes: number; groups: number; cities: number } }

const fmt = (iso: string | number) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

const RouteDirectoryAdminCard: React.FC = () => {
  const { showToast } = useToast();
  const [routeInfo, setRouteInfo] = useState<RouteInfo | null>(null);
  const [boardAt, setBoardAt] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState<Part | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  // after a map / all refresh: how many places are still to look up (null = not known this visit)
  const [placesLeft, setPlacesLeft] = useState<number | null>(null);

  useEffect(() => {
    const t = Date.now();
    Promise.all([
      fetch(`${BASE}/route-directory.json?t=${t}`, { cache: 'no-store' })
        .then(r => (r.ok ? r.json() : null))
        .then(d => { if (d?.generatedAt) setRouteInfo({ generatedAt: d.generatedAt, stats: d.stats }); })
        .catch(() => undefined),
      // the leaderboard file is large: only its date is needed, from the response header
      fetch(`${BASE}/leaderboard.json?t=${t}`, { method: 'HEAD', cache: 'no-store' })
        .then(r => { const lm = r.ok && r.headers.get('last-modified'); if (lm) setBoardAt(new Date(lm).toISOString()); })
        .catch(() => undefined),
    ]).finally(() => setChecked(true));
  }, []);

  const refresh = async (part: Part) => {
    if (busy) return;
    setBusy(part);
    try {
      let res = await dataService.refreshRouteDirectory(part);
      // Map lookups go a batch at a time: while places are left (a first run, or after many new routes), refresh
      // again, showing how many remain.
      if (part === 'map' || part === 'all') {
        let last = Infinity;
        for (let round = 0; round < 25; round++) {
          const remaining = Number(res.stats.placesLeft) || 0;
          if (!remaining || remaining >= last) break; // done, or no progress (lookups failing): stop
          last = remaining;
          setLeft(remaining);
          res = await dataService.refreshRouteDirectory(part);
        }
        setPlacesLeft(Number(res.stats.placesLeft) || 0);
      }
      const s = res.stats;
      if (part !== 'leaderboard') setRouteInfo({ generatedAt: res.generatedAt, stats: s });
      if (part !== 'routes') setBoardAt(res.generatedAt);
      const msg = {
        leaderboard: `Leaderboard updated: ${s.sevaks ?? 0} Sevaks`,
        routes: `Route directory updated: ${s.routes} routes (${s.routesPlaced ?? 0} on the map)`,
        map: `Map updated: ${s.routesPlaced ?? 0} routes and ${s.mapped ?? 0} groups placed`,
        all: `Website updated: ${s.routes} routes (${s.routesPlaced ?? 0} on the map), ${s.sevaks ?? 0} Sevaks on the leaderboard`,
      }[part];
      showToast(`${msg}${s.placesLeft && (part === 'map' || part === 'all') ? `; ${s.placesLeft} places still to look up: refresh again later` : ''}`, 'success');
    } catch (e: any) {
      showToast(e?.message || 'Could not refresh the website data', 'error');
    } finally {
      setBusy(null);
      setLeft(null);
    }
  };

  const rows: { part: Exclude<Part, 'all'>; icon: React.ReactNode; title: string; desc: string; status: string; label: string }[] = [
    {
      part: 'leaderboard', icon: <Trophy size={18} />, title: 'Leaderboard',
      desc: 'Top Vihar Sevaks and groups on the landing page.',
      status: !checked ? 'Checking…' : boardAt ? `Last updated ${fmt(boardAt)}` : 'Not published yet',
      label: 'Refresh',
    },
    {
      part: 'routes', icon: <Route size={18} />, title: 'Route directory',
      desc: 'Every group’s routes, with each Captain’s name and number.',
      status: !checked ? 'Checking…' : routeInfo
        ? `Last updated ${fmt(routeInfo.generatedAt)} · ${routeInfo.stats.routes} routes · ${routeInfo.stats.groups} groups · ${routeInfo.stats.cities} cities`
        : 'Not published yet',
      label: 'Refresh',
    },
    {
      part: 'map', icon: <MapPin size={18} />, title: 'Map places',
      desc: 'Looks up new route places and group cities, then updates both lists on the map.',
      status: placesLeft == null ? 'Run after adding many new routes or groups' : placesLeft ? `${placesLeft} places still to look up` : 'All places looked up',
      label: 'Look up',
    },
  ];

  return (
    <div className="bg-surface rounded-card ring-1 ring-inset ring-line p-5">
      <div className="flex flex-col sm:flex-row sm:items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-bold text-ink">Public website data</h2>
          <p className="text-[12px] text-ink-3 mt-1">What the website shows changes only when you refresh it here.</p>
        </div>
        <div className="flex gap-2 shrink-0">
          <a href={`${BRAND.siteUrl}/vihar-routes`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-surface ring-1 ring-inset ring-line text-ink text-sm font-semibold hover:bg-sunken/60">
            <ExternalLink size={15} /> View
          </a>
          <button type="button" onClick={() => refresh('all')} disabled={!!busy} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-brand hover:bg-brand-600 text-ink text-sm font-semibold disabled:opacity-60">
            {busy === 'all' ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            {busy === 'all' ? (left ? `Mapping places… ${left} left` : 'Refreshing…') : 'Refresh all'}
          </button>
        </div>
      </div>

      <ul className="mt-4 divide-y divide-line rounded-2xl ring-1 ring-inset ring-line">
        {rows.map(r => (
          <li key={r.part} className="flex flex-col sm:flex-row sm:items-center gap-3 p-4">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <span className="w-10 h-10 rounded-2xl bg-brand-50 text-brand-700 flex items-center justify-center shrink-0">{r.icon}</span>
              <div className="min-w-0">
                <p className="text-[15px] font-bold text-ink">{r.title}</p>
                <p className="text-[13px] text-ink-2 mt-0.5">{r.desc}</p>
                <p className="num text-[12px] text-ink-3 mt-1">{r.status}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => refresh(r.part)}
              disabled={!!busy}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full bg-surface ring-1 ring-inset ring-line text-ink text-[13px] font-semibold hover:bg-sunken/60 disabled:opacity-60 shrink-0 sm:min-w-[132px]"
            >
              {busy === r.part ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              {busy === r.part ? (left ? `${left} left…` : 'Refreshing…') : r.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default RouteDirectoryAdminCard;
