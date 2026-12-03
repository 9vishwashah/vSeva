import React, { useState, useEffect, useMemo } from 'react';
import { dataService } from '../services/dataService';
import { UpcomingVihar, UserProfile } from '../types';
import { ArrowRight } from 'lucide-react';
import ViharAlertCard, { viharNumbers } from './ViharAlertCard';

interface UpcomingViharCardProps {
  currentUser: UserProfile;
  onViewAll?: () => void;
  /** a Vihar the Captain has just announced: shown at once, before the list reloads */
  justAnnounced?: UpcomingVihar | null;
}

const whenOf = (v: UpcomingVihar) => new Date(`${v.vihar_date}T${v.vihar_time || '00:00:00'}`).getTime();

// Dashboard teaser: shows only the single soonest upcoming Vihar.
// The full list (every alert, past and upcoming) lives on the Notifications page.
const UpcomingViharCard: React.FC<UpcomingViharCardProps> = ({ currentUser, onViewAll, justAnnounced }) => {
  const [list, setList] = useState<UpcomingVihar[]>([]);
  const [contacts, setContacts] = useState<Record<string, { full_name: string; mobile: string }>>({});
  const [loaded, setLoaded] = useState(false);

  const load = async () => {
    const [vihars, contactsMap] = await Promise.all([
      dataService.getUpcomingVihars(currentUser.organization_id).catch(() => null),
      dataService.getOrgSevakContacts(currentUser.organization_id).catch(() => ({})),
    ]);
    setContacts(contactsMap as any);
    if (vihars) setList(vihars as UpcomingVihar[]);
    setLoaded(true);
  };

  useEffect(() => { load(); }, [currentUser.organization_id]); // eslint-disable-line react-hooks/exhaustive-deps

  // a new announcement: show it straight away, then reload behind it (fills in anything the server added)
  useEffect(() => {
    if (!justAnnounced?.id) return;
    setList(l => [...l.filter(v => v.id !== justAnnounced.id), justAnnounced]);
    load();
  }, [justAnnounced]); // eslint-disable-line react-hooks/exhaustive-deps

  const numbers = useMemo(() => viharNumbers(list), [list]);
  const vihar = useMemo(() => {
    const now = Date.now();
    return list.filter(v => whenOf(v) > now).sort((a, b) => whenOf(a) - whenOf(b))[0] || null;
  }, [list]);

  if (!loaded && !justAnnounced) return null;
  if (!vihar) return null;

  return (
    <div className="space-y-2">
      <ViharAlertCard
        key={vihar.id}
        vihar={vihar}
        currentUser={currentUser}
        contacts={contacts}
        viharNo={numbers[vihar.id]}
        onChanged={v => setList(l => l.map(x => (x.id === v.id ? v : x)))}
        onDeleted={id => setList(l => l.filter(x => x.id !== id))}
      />
      {onViewAll && (
        <button
          onClick={onViewAll}
          className="w-full flex items-center justify-center gap-1.5 h-10 rounded-full text-[13px] font-semibold text-brand-700 hover:bg-brand-50 transition-colors"
        >
          View all Vihar alerts <ArrowRight size={13} />
        </button>
      )}
    </div>
  );
};

export default UpcomingViharCard;
