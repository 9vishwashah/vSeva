import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useCacheRefresh } from '../hooks/useCacheRefresh';
import { UserProfile, ViharEntry, Organization, UserRole, UpcomingVihar } from '../types';
import { dataService } from '../services/dataService';
import { Search, Calendar, User, MessageCircle, Trash2, Pencil, X, ArrowRightLeft, Users, Clock, CircleDot, MapPin } from 'lucide-react';
import { invalidate } from '../services/requestCache';
import EntryCard from '../components/EntryCard';
import { BRAND } from '@brand';
import { viharNumbers, viharUpdateText } from '../services/viharShareText';
import EntriesSkeleton from '../components/EntriesSkeleton';
import StatusScreen from '../components/StatusScreen';
import { isDateInViharYear } from '../services/viharYear';
import { useToast } from '../context/ToastContext';
import { useViharYear } from '../context/ViharYearContext';
import { supabase } from '../services/supabase';


// Names shown on hover in the desktop table. Drawn in a layer over the page (not inside the table), so the
// table's scroll box never cuts it off; opens below the cell, or above it near the bottom of the screen.
const HoverNames: React.FC<{ title: string; names: string[]; children: React.ReactNode }> = ({ title, names, children }) => {
  const [pos, setPos] = useState<{ x: number; y: number; above: boolean } | null>(null);
  if (names.length === 0) return <>{children}</>;
  const open = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const above = r.bottom > window.innerHeight - 180;
    setPos({ x: Math.min(Math.max(r.left + r.width / 2, 120), window.innerWidth - 120), y: above ? r.top - 6 : r.bottom + 6, above });
  };
  return (
    <span
      className="inline-block max-w-full cursor-help"
      onMouseEnter={e => open(e.currentTarget)}
      onMouseLeave={() => setPos(null)}
      onFocus={e => open(e.currentTarget)}
      onBlur={() => setPos(null)}
      tabIndex={0}
    >
      {children}
      {pos && createPortal(
        <div
          role="tooltip"
          className="pointer-events-none fixed z-[100] w-max max-w-[240px] rounded-xl bg-ink px-3 py-2 text-left shadow-lg"
          style={{ left: pos.x, top: pos.y, transform: `translate(-50%, ${pos.above ? '-100%' : '0'})` }}
        >
          <p className="m-0 text-[10px] font-bold uppercase tracking-wider text-white/60">{title} · {names.length}</p>
          <ul className="m-0 mt-1 list-none p-0">
            {names.map(n => <li key={n} className="text-[12px] font-medium leading-snug text-white">{n}</li>)}
          </ul>
        </div>,
        document.body,
      )}
    </span>
  );
};

// Morning and evening Vihars get their own badge colours (sunrise amber / dusk indigo)
const VIHAR_TYPE_STYLE: Record<string, { background: string; color: string }> = {
  morning: { background: '#FFF1C9', color: '#8A5300' },
  evening: { background: '#E4E6FB', color: '#3B4597' },
};

interface ViewEntriesProps {
  currentUser: UserProfile;
  onEdit?: (entry: ViharEntry) => void;
  /** Captain: turn an announced Vihar that has happened into a Vihar Entry */
  onConvert?: (v: UpcomingVihar) => void;
}

const sameVihar = (e: ViharEntry, v: UpcomingVihar) =>
  e.vihar_date === v.vihar_date && e.vihar_from === v.from_location && e.vihar_to === v.to_location;

const ViewEntries: React.FC<ViewEntriesProps> = ({ currentUser, onEdit, onConvert }) => {
  const { showToast } = useToast();

  const [entries, setEntries] = useState<ViharEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<'offline' | 'error' | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [sevakMap, setSevakMap] = useState<Record<string, string>>({}); // username -> fullname
  // Captain: announced Vihars whose time has passed and that are not in the ledger yet
  const [toConvert, setToConvert] = useState<UpcomingVihar[]>([]);
  const [interestCount, setInterestCount] = useState<Record<string, number>>({});

  // Same Vihar Year (VY) segregation as Dashboard/Group Analytics — shared
  // app-wide via ViharYearContext, set only from the Dashboard's selector.
  const { selectedVY } = useViharYear();
  const fetchData = async (silent = false) => {
      if (!silent) {
        setLoading(true);
        setLoadError(null);
      }
      try {
        // Admin's "View Entries" is the official ledger (approved only). A Sevak's
        // "My Vihars" also needs to show their own pending submissions, so it uses
        // a dedicated query rather than the approved-only getEntries() — but
        // rejected ones are dropped entirely rather than shown, per request.
        const data = currentUser.role === UserRole.SEVAK
          ? await dataService.getMyViharEntries(currentUser.organization_id, currentUser.id, currentUser.username)
          : await dataService.getEntries(currentUser.organization_id);

        let filteredData = (data || []).filter(e => e.status !== 'rejected');
        setEntries(filteredData);
        if (onConvert && currentUser.role === UserRole.ORG_ADMIN) loadToConvert(filteredData);

        // Collect all unique usernames across all entries, then do a single targeted query
        const allUsernames = Array.from(
          // Car Seva / wheelchair Sevaks too, so their names show instead of their usernames
          new Set(filteredData.flatMap(e => [...(e.sevaks || []), ...(e.car_seva_sevaks || []), ...(e.wheelchair_sevaks || [])]))
        );

        if (allUsernames.length > 0) {
          // Attempt direct pull for admin or self, fallback to secure endpoint
          let orgMap: Record<string, string> = {};
          let avatarMap: Record<string, string> = {};
          if (currentUser.role === UserRole.ORG_ADMIN) {
            const { data: profiles } = await supabase
              .from('profiles')
              .select('username, full_name, avatar_url')
              .in('username', allUsernames);
            (profiles || []).forEach((p: any) => {
              orgMap[p.username] = p.full_name;
              if (p.avatar_url) avatarMap[p.username] = p.avatar_url;
            });
          } else {
            [orgMap, avatarMap] = await Promise.all([
              dataService.getSevakNameMap(currentUser.organization_id),
              dataService.getSevakAvatarMap(currentUser.organization_id),
            ]);
          }

          const map: Record<string, { name: string; blood?: string; avatar_url?: string }> = {};
          allUsernames.forEach(username => {
            const fullName = orgMap[username] || username.split('@')[0];
            const info = { name: fullName, avatar_url: avatarMap[username] };
            map[username] = info;               // exact match
            map[username.toLowerCase()] = info;
            map[username.split('@')[0]] = info; // part before @
            map[username.split('@')[0].toLowerCase()] = info;
          });

          setSevakMap(map as any);
        }

      } catch (err) {
        console.error('Failed to load entries', err);
        if (!silent) setLoadError(navigator.onLine ? 'error' : 'offline');
      } finally {
        setLoading(false);
      }
  };

  // An announced Vihar counts as done once an entry (approved or waiting for approval) has the same date and route.
  const loadToConvert = async (approved: ViharEntry[]) => {
    try {
      const [upcoming, pending] = await Promise.all([
        dataService.getUpcomingVihars(currentUser.organization_id),
        dataService.getPendingViharEntries(currentUser.organization_id).catch(() => [] as ViharEntry[]),
      ]);
      const now = Date.now();
      const logged = [...approved, ...(pending || [])];
      const list = (upcoming as UpcomingVihar[])
        .filter(v => new Date(`${v.vihar_date}T${v.vihar_time || '00:00:00'}`).getTime() <= now)
        .filter(v => !logged.some(e => sameVihar(e, v)))
        .sort((a, b) => b.vihar_date.localeCompare(a.vihar_date));
      setToConvert(list);
      if (list.length) {
        const { data } = await supabase.from('vihar_interests').select('vihar_id').in('vihar_id', list.map(v => v.id));
        const counts: Record<string, number> = {};
        (data || []).forEach((r: any) => { counts[r.vihar_id] = (counts[r.vihar_id] || 0) + 1; });
        setInterestCount(counts);
      }
    } catch (err) {
      console.error('Could not load announced Vihars to convert', err);
    }
  };

  const deleteAnnounced = async (v: UpcomingVihar) => {
    if (!window.confirm(`Delete the announced Vihar ${v.from_location} → ${v.to_location}? It is removed for every Sevak and cannot be undone.`)) return;
    const { data, error } = await supabase.from('upcoming_vihars').delete().eq('id', v.id).select('id');
    if (error || !data?.length) { showToast(error?.message || 'Only the Captain who announced this Vihar can delete it', 'error'); return; }
    invalidate(`upcomingVihars:${currentUser.organization_id}`);
    setToConvert(l => l.filter(x => x.id !== v.id));
    showToast('Announced Vihar deleted', 'success');
  };

  useEffect(() => {
    fetchData();
  }, [currentUser.organization_id]);
  useCacheRefresh(() => fetchData(true));

  const entriesInVY = entries.filter(e => isDateInViharYear(e.vihar_date, selectedVY));

  const filteredEntries = entriesInVY.filter((e) => {
    // Text search
    const textMatch =
      (e.vihar_from || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (e.vihar_to || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (e.sevaks || []).some(
        (s) => sevakMap[s]?.name?.toLowerCase().includes(searchTerm.toLowerCase())
      );

    return textMatch;
  });

  const formatDateDivider = (dateStr: string) => {
    const d = new Date(`${dateStr}T00:00:00`);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((today.getTime() - d.getTime()) / 86400000);
    const dm = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }).toUpperCase();
    if (diffDays === 0) return `TODAY · ${dm}`;
    if (diffDays === 1) return `YESTERDAY · ${dm}`;
    return dm;
  };

  // "Vihar No." in the WhatsApp Vihar Update: each entry's place in its Vihar Year (services/viharShareText.ts)
  const viharNos = React.useMemo(() => viharNumbers(entries), [entries]);

  const formatWhatsAppLink = (entry: ViharEntry) => {
    const text = viharUpdateText(entry, { viharNo: entry.id != null ? viharNos.get(entry.id) : undefined, sevakNames: (entry.sevaks || []).map(u => getSevakInfo(u).name) });
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  };

  const getSevakInfo = (username: string) => {
    const plainUsername = username.split('@')[0];
    const info = (sevakMap as any)[username] || (sevakMap as any)[username.toLowerCase()] || (sevakMap as any)[plainUsername] || (sevakMap as any)[plainUsername.toLowerCase()];
    return info || { name: plainUsername };
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm("Are you sure you want to delete this entry?")) return;
    try {
      await dataService.deleteViharEntry(id);
      showToast("Entry deleted successfully", "success");
      setEntries(prev => prev.filter(e => e.id !== id));
    } catch (err) {
      console.error(err);
      showToast("Failed to delete entry", "error");
    }
  };

  return (
    <div className="space-y-6 animate-fade-in pb-20 md:pb-0">
      {/* Plain top bar — matches the tangerine redesign mock (no gradient banner) */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="display text-[1.7rem] sm:text-[2.3rem] font-extrabold text-ink truncate">
            {currentUser.role === UserRole.SEVAK ? 'My Vihars' : 'Vihar Entries'}
          </h1>
          {!loading && (
            <span className="hidden sm:inline-block text-xs font-semibold text-ink-2 shrink-0">
              {entriesInVY.length} {entriesInVY.length === 1 ? 'Entry' : 'Entries'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-full bg-brand-50 text-brand-700 text-[11px] font-extrabold shrink-0">
            {selectedVY.label}
          </span>
          <div className="relative w-40 sm:w-56 shrink-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" size={16} />
            <input
              type="text"
              placeholder="Search..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-surface shadow-[0_1px_3px_rgba(0,0,0,0.06)] border-none text-sm text-ink placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
          </div>
        </div>
      </div>

      {loading ? (
        <EntriesSkeleton />
      ) : loadError ? (
        <StatusScreen variant={loadError} onRetry={() => fetchData()} />
      ) : (
        <>
          {/* Announced Vihars that have happened: one tap turns each into an entry */}
          {toConvert.filter(v => isDateInViharYear(v.vihar_date, selectedVY)).length > 0 && (
            <section aria-labelledby="convert-title" className="space-y-2.5">
              <div className="flex items-center gap-2.5 px-1">
                <h2 id="convert-title" className="text-xs font-extrabold tracking-wide text-ink uppercase shrink-0">Announced Vihars to record</h2>
                <div className="flex-1 h-px bg-[#EEE8E1]" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {toConvert.filter(v => isDateInViharYear(v.vihar_date, selectedVY)).map(v => (
                  <div key={v.id} className="rounded-card bg-block-lavender p-4 space-y-3 ring-1 ring-inset ring-ink/10">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="inline-flex items-center h-6 px-2.5 rounded-full bg-ink text-white text-[11px] font-bold uppercase tracking-wide">Upcoming Vihar · done</span>
                        <p className="display text-[1.2rem] font-bold text-ink mt-2 m-0 truncate">{v.from_location} → {v.to_location}</p>
                      </div>
                      {v.created_by === currentUser.id && (
                        <button type="button" onClick={() => deleteAnnounced(v)} aria-label="Delete this announced Vihar" title="Delete"
                          className="shrink-0 w-9 h-9 rounded-full bg-white/70 text-err flex items-center justify-center hover:bg-white active:scale-95"><Trash2 size={15} /></button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-semibold text-ink">
                      <span className="flex items-center gap-1"><Clock size={13} />{v.vihar_date.split('-').reverse().join('-')} · <span className="capitalize">{v.vihar_type}</span></span>
                      {(v.sadhu_count > 0 || v.sadhvi_count > 0) && (
                        <span>{[v.sadhu_count > 0 ? `${v.sadhu_count} Sadhu` : '', v.sadhvi_count > 0 ? `${v.sadhvi_count} Sadhvi` : ''].filter(Boolean).join(' · ')}</span>
                      )}
                      <span className="flex items-center gap-1"><Users size={13} />{interestCount[v.id] || 0} Interested</span>
                    </div>
                    <button type="button" onClick={() => onConvert?.(v)}
                      className="w-full h-11 rounded-full bg-ink text-white font-semibold flex items-center justify-center gap-2 active:translate-y-px">
                      <ArrowRightLeft size={16} /> Convert to Entry
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Desktop Table View: compact, in the Super Admin table style (pinned header, rows scroll inside the box,
              fixed column widths, From → To together so long place names wrap in one cell) */}
          <div className="hidden md:block bg-surface rounded-card ring-1 ring-inset ring-line overflow-hidden">
            <div className="overflow-auto overscroll-contain max-h-[min(74vh,760px)]">
              <table className={`w-full ${BRAND.viharEntryExtras ? 'min-w-[1080px]' : 'min-w-[1000px]'} table-fixed text-left text-[13px] text-ink`}>
                <colgroup>
                  <col className="w-[104px]" />
                  <col />
                  <col className="w-[64px]" />
                  <col className="w-[64px]" />
                  {BRAND.viharEntryExtras && <col className="w-[84px]" />}
                  <col className="w-[76px]" />
                  <col className="w-[100px]" />
                  <col className="w-[96px]" />
                  <col className="w-[120px]" />
                  <col className="w-[96px]" />
                  <col className="w-[64px]" />
                  <col className="w-[108px]" />
                </colgroup>
                <thead className="sticky top-0 z-10 bg-brand [&_th]:bg-brand text-ink/75 text-[11px] uppercase font-semibold tracking-wider">
                  <tr>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Route</th>
                    <th className="px-3 py-2.5 text-center">Sadhu</th>
                    <th className="px-3 py-2.5 text-center">Sadhvi</th>
                    {BRAND.viharEntryExtras && <th className="px-3 py-2.5 text-center">Mumukshu</th>}
                    <th className="px-3 py-2.5 text-center">Sevaks</th>
                    <th className="px-3 py-2.5 text-center">Wheelchair</th>
                    <th className="px-3 py-2.5 text-center">Car Seva</th>
                    <th className="px-3 py-2.5">Samuday</th>
                    <th className="px-3 py-2.5">Type</th>
                    <th className="px-3 py-2.5 text-center">Kms</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredEntries.map(entry => {
                    const sevakNames = (entry.sevaks || []).map(u => getSevakInfo(u).name);
                    const wheelchairNames = (entry.wheelchair_sevaks || []).map(u => getSevakInfo(u).name);
                    const carNames = (entry.car_seva_sevaks || []).map(u => getSevakInfo(u).name);
                    const pending = entry.status === 'pending';
                    return (
                      <tr
                        key={entry.id}
                        className={`h-[56px] align-middle transition-colors ${pending ? 'bg-brand-50 hover:bg-brand-100/70' : 'hover:bg-canvas/70'}`}
                        style={pending ? { boxShadow: `inset 4px 0 0 ${BRAND.themeColor}` } : undefined}
                      >
                        <td className="px-3 py-2 whitespace-nowrap">
                          <p className="m-0 font-semibold leading-snug num">{entry.vihar_date ? entry.vihar_date.split('-').reverse().join('-') : '-'}</p>
                          {entry.status === 'pending' && (
                            <span className="mt-0.5 inline-block px-1.5 py-px rounded text-[10px] font-bold uppercase bg-brand-100 text-brand-700">Pending</span>
                          )}
                          {entry.status === 'rejected' && (
                            <span className="mt-0.5 inline-block px-1.5 py-px rounded text-[10px] font-bold uppercase bg-err-soft text-err">Rejected</span>
                          )}
                        </td>
                        {/* From on the first line, To on the second; each kept to one line (full name on hover) so every
                            row has the same height */}
                        <td className="px-3 py-2 min-w-0">
                          <p className="m-0 flex min-w-0 items-center gap-2 font-semibold leading-snug" title={`From: ${entry.vihar_from || '-'}`}>
                            <CircleDot size={13} className="shrink-0 text-ok" aria-label="From" />
                            <span className="truncate">{entry.vihar_from || '-'}</span>
                          </p>
                          <p className="m-0 mt-0.5 flex min-w-0 items-center gap-2 text-ink-2 leading-snug" title={`To: ${entry.vihar_to || '-'}`}>
                            <MapPin size={13} className="shrink-0 text-err" aria-label="To" />
                            <span className="truncate">{entry.vihar_to || '-'}</span>
                          </p>
                        </td>
                        <td className="px-3 py-2 text-center font-semibold num">{entry.no_sadhubhagwan || <span className="text-ink-3">-</span>}</td>
                        <td className="px-3 py-2 text-center font-semibold num">{entry.no_sadhvijibhagwan || <span className="text-ink-3">-</span>}</td>
                        {BRAND.viharEntryExtras && <td className="px-3 py-2 text-center font-semibold num">{entry.no_mumukshu || <span className="text-ink-3">-</span>}</td>}
                        <td className="px-3 py-2 text-center">
                          <HoverNames title="Sevaks" names={sevakNames}>
                            <span className="num inline-flex h-6 min-w-[2.25rem] items-center justify-center gap-1 px-2 bg-ok-soft text-ok text-xs font-bold rounded-full">
                              <User size={12} />{sevakNames.length}
                            </span>
                          </HoverNames>
                        </td>
                        {/* Wheelchair / Car Seva: only "Yes" and how many; the names show on hover, like the Sevaks */}
                        <td className="px-3 py-2 text-center">
                          {entry.wheelchair ? (
                            <HoverNames title="Wheelchair" names={wheelchairNames}>
                              <span className="num inline-flex h-6 items-center justify-center gap-1 px-2.5 bg-info-soft text-info text-xs font-bold rounded-full">
                                Yes{wheelchairNames.length > 0 && <span className="opacity-70">· {wheelchairNames.length}</span>}
                              </span>
                            </HoverNames>
                          ) : <span className="text-ink-3">-</span>}
                        </td>
                        <td className="px-3 py-2 text-center">
                          {entry.car_seva ? (
                            <HoverNames title="Car Seva" names={carNames}>
                              <span className="num inline-flex h-6 items-center justify-center gap-1 px-2.5 bg-ok-soft text-ok text-xs font-bold rounded-full">
                                Yes{carNames.length > 0 && <span className="opacity-70">· {carNames.length}</span>}
                              </span>
                            </HoverNames>
                          ) : <span className="text-ink-3">-</span>}
                        </td>
                        <td className="px-3 py-2 min-w-0">
                          <p className="m-0 leading-snug truncate" title={entry.samuday}>{entry.samuday || <span className="text-ink-3">-</span>}</p>
                        </td>
                        <td className="px-3 py-2">
                          <span className="inline-block max-w-full truncate align-middle px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase" style={VIHAR_TYPE_STYLE[(entry.vihar_type || '').toLowerCase()] || { background: '#FFF0E5', color: '#B5602C' }} title={entry.vihar_type}>
                            {entry.vihar_type}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span className="num inline-flex h-6 min-w-[2.25rem] items-center justify-center px-2 bg-info-soft text-info text-xs font-bold rounded-full">{entry.distance_km}</span>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center justify-end gap-0.5">
                            {entry.status !== 'pending' && entry.status !== 'rejected' && (
                              <a
                                href={formatWhatsAppLink(entry)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-ok p-1.5 hover:bg-ok-soft rounded-full inline-flex transition-colors"
                                title="Share on WhatsApp"
                                aria-label="Share on WhatsApp"
                              >
                                <MessageCircle size={16} />
                              </a>
                            )}
                            {currentUser.role === UserRole.ORG_ADMIN && onEdit && (
                              <button
                                onClick={() => onEdit(entry)}
                                className="text-blue-400 hover:text-info p-1.5 hover:bg-info-soft rounded-full inline-flex transition-colors"
                                title="Edit Entry"
                                aria-label="Edit Entry"
                              >
                                <Pencil size={16} />
                              </button>
                            )}
                            {currentUser.role === UserRole.ORG_ADMIN && (
                              <button
                                onClick={() => handleDelete(entry.id)}
                                className="text-red-400 hover:text-err p-1.5 hover:bg-err-soft rounded-full inline-flex transition-colors"
                                title="Delete Entry"
                                aria-label="Delete Entry"
                              >
                                <Trash2 size={16} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden grid grid-cols-1 gap-2.5">
            {(() => {
              let lastDate: string | null = null;
              return filteredEntries.map(entry => {
                const isNewGroup = entry.vihar_date !== lastDate;
                lastDate = entry.vihar_date;
                return (
                  <React.Fragment key={entry.id}>
                    {isNewGroup && (
                      <div className="flex items-center gap-2.5 px-1 pt-1 first:pt-0">
                        <span className="text-xs font-extrabold tracking-wide text-ink-2 uppercase shrink-0">
                          {formatDateDivider(entry.vihar_date)}
                        </span>
                        <div className="flex-1 h-px bg-[#EEE8E1]" />
                      </div>
                    )}
                    <EntryCard
                      entry={entry}
                      viharNo={entry.id != null ? viharNos.get(entry.id) : undefined}
                      getSevakInfo={getSevakInfo}
                      onDelete={currentUser.role === UserRole.ORG_ADMIN ? handleDelete : undefined}
                      onEdit={currentUser.role === UserRole.ORG_ADMIN && onEdit ? onEdit : undefined}
                    />
                  </React.Fragment>
                );
              });
            })()}
          </div>

          {filteredEntries.length === 0 && (
            <div className="text-center py-12 bg-surface rounded-xl border border-dashed border-line">
              <div className="bg-sunken/60 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-3">
                <Calendar className="text-ink-3" size={24} />
              </div>
              <p className="text-ink-2 font-medium">No entries found matching your search.</p>
              <p className="text-sm text-ink-3 mt-1">Try adjusting the filter or add a new entry.</p>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default ViewEntries;