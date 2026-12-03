import React, { useEffect, useState } from 'react';
import { ExternalLink, Loader2, RefreshCw, Route } from 'lucide-react';
import { dataService } from '../services/dataService';
import { useToast } from '../context/ToastContext';
import { BRAND } from '@brand';

// Super Admin: publish the public Vihar route directory (vseva.vjas.in/vihar-routes and the landing page section).
// The website only changes when this button is tapped (netlify/functions/route-directory.js).
const SRC = `${import.meta.env.VITE_SUPABASE_URL || ''}/storage/v1/object/public/public-data/route-directory.json`;

interface Info { generatedAt: string; stats: { routes: number; groups: number; cities: number; sevaks?: number } }

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

const RouteDirectoryAdminCard: React.FC = () => {
  const { showToast } = useToast();
  const [info, setInfo] = useState<Info | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`${SRC}?t=${Date.now()}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (d?.generatedAt) setInfo({ generatedAt: d.generatedAt, stats: d.stats }); })
      .catch(() => undefined)
      .finally(() => setChecked(true));
  }, []);

  // One refresh publishes everything and looks up a batch of new route places for the website map; while some are
  // left (a first run, or after many new routes), it simply refreshes again, showing how many remain.
  const [left, setLeft] = useState<number | null>(null);
  const refresh = async () => {
    if (busy) return;
    setBusy(true);
    try {
      let res = await dataService.refreshRouteDirectory();
      let last = Infinity;
      for (let round = 0; round < 25; round++) {
        const remaining = Number((res.stats as any).placesLeft) || 0;
        if (!remaining || remaining >= last) break; // done, or no progress (lookups failing): stop
        last = remaining;
        setLeft(remaining);
        res = await dataService.refreshRouteDirectory();
      }
      setInfo(res);
      const s = res.stats as any;
      showToast(`Website updated: ${s.routes} routes (${s.routesPlaced ?? 0} on the map), ${s.sevaks ?? 0} Sevaks on the leaderboard${s.placesLeft ? `; ${s.placesLeft} places still to look up: refresh again later` : ''}`, 'success');
    } catch (e: any) {
      showToast(e?.message || 'Could not refresh the route directory', 'error');
    } finally {
      setBusy(false);
      setLeft(null);
    }
  };

  return (
    <div className="bg-surface rounded-card ring-1 ring-inset ring-line p-5 flex flex-col sm:flex-row sm:items-center gap-4">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <span className="w-11 h-11 rounded-2xl bg-brand-50 text-brand-700 flex items-center justify-center shrink-0"><Route size={20} /></span>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-ink">Public website data</h2>
          <p className="text-[13px] text-ink-2 mt-0.5">
            {!checked ? 'Checking…'
              : info ? <>Last updated {fmt(info.generatedAt)} · {info.stats.routes} routes · {info.stats.groups} groups · {info.stats.cities} cities{info.stats.sevaks ? ` · ${info.stats.sevaks} Sevaks on the leaderboard` : ''}</>
              : 'Not published yet. Tap Refresh to publish every group’s routes on the website.'}
          </p>
          <p className="text-[12px] text-ink-3 mt-1">The Vihar route directory (with each Captain&rsquo;s name and number) and the Top Vihar Sevaks leaderboard on the website. They change only when you refresh.</p>
        </div>
      </div>
      <div className="flex gap-2 shrink-0">
        <a href={`${BRAND.siteUrl}/vihar-routes`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-surface ring-1 ring-inset ring-line text-ink text-sm font-semibold hover:bg-sunken/60">
          <ExternalLink size={15} /> View
        </a>
        <button type="button" onClick={refresh} disabled={busy} className="inline-flex items-center gap-1.5 h-10 px-4 rounded-full bg-brand hover:bg-brand-600 text-ink text-sm font-semibold disabled:opacity-60">
          {busy ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          {busy ? (left ? `Mapping places… ${left} left` : 'Refreshing…') : 'Refresh website data'}
        </button>
      </div>
    </div>
  );
};

export default RouteDirectoryAdminCard;
