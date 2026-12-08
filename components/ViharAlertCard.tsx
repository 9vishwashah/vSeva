import React, { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../services/supabase';
import { invalidate } from '../services/requestCache';
import { UpcomingVihar, UserProfile, UserRole } from '../types';
import { BRAND } from '@brand';
import { useToast } from '../context/ToastContext';
import Modal from './Modal';
import AnnounceViharModal from './AnnounceViharModal';
import { MapPin, Clock, Users, Check, Phone, Accessibility, Car, ShieldCheck, UserRound, Pencil, Trash2, Loader2 } from 'lucide-react';

interface InterestedSevak {
  user_id: string;
  full_name: string;
  mobile: string;
}

const WhatsAppIcon: React.FC<{ size?: number }> = ({ size = 14 }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" width={size} height={size} aria-hidden="true">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
  </svg>
);

interface ViharAlertCardProps {
  vihar: UpcomingVihar;
  currentUser: UserProfile;
  contacts: Record<string, { full_name: string; mobile: string }>;
  isPast?: boolean;
  highlighted?: boolean;
  /** this alert's number in the group (1st announced = 1), shown as "Vihar No." in the WhatsApp message */
  viharNo?: number;
  /** the Captain who announced it edited it */
  onChanged?: (v: UpcomingVihar) => void;
  /** the Captain who announced it deleted it */
  onDeleted?: (id: string) => void;
}

/** "Vihar No." for every alert of a group: the order they were announced in (oldest = 1). */
export const viharNumbers = (list: UpcomingVihar[]): Record<string, number> => {
  const out: Record<string, number> = {};
  [...list].sort((a, b) => (a.created_at || '').localeCompare(b.created_at || '')).forEach((v, i) => { out[v.id] = i + 1; });
  return out;
};

// The link inside the WhatsApp message must open the live site, never the address this copy runs on
// (the Android app runs on http://localhost, a dev machine on localhost:3002).
const shareOrigin = (): string => {
  const here = window.location.origin;
  const local = !/^https?:/.test(here) || /\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.|192\.168\.)/.test(here);
  return BRAND.siteUrl || (local ? 'https://vseva.vjas.in' : here);
};

const time12 = (t?: string) => {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  if (Number.isNaN(h)) return t;
  return `${((h + 11) % 12) + 1}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

// Builds the WhatsApp share text in the group's format (plain text: emojis did not show on some phones), ending with a link that opens straight to this card
// (App.tsx's `?vihar=` handling) so whoever taps it can mark "I'm Interested". Lines with nothing to say are left out.
const buildShareMessage = (v: UpcomingVihar, viharNo: number | undefined, contact: string): string => {
  const dateStr = new Date(`${v.vihar_date}T00:00:00`).toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  const type = `${v.vihar_type === 'morning' ? 'Morning' : 'Evening'}${v.route_kind ? (v.route_kind === 'highway' ? ' Highway' : ' Internal') : ''}`;
  const monks = [
    v.sadhu_count > 0 ? `${v.sadhu_count} Sadhu` : '',
    v.sadhvi_count > 0 ? `${v.sadhvi_count} Sadhvi` : '',
  ].filter(Boolean).join(' · ');
  const blocks = [
    `*Vihar No.* ${viharNo ?? ''}`.trimEnd(),
    `*Date:* ${dateStr}`,
    v.vihar_time ? `*Time:* ${time12(v.vihar_time)}` : '',
    `*${type}* Vihar`,
    `*Route:* ${v.from_location} To ${v.to_location}`,
    monks ? `*${monks}*` : '',
    v.samuday ? `*Samuday:* ${v.samuday}` : '',
    contact ? `*Contact:* ${contact}` : '',
    'Jo bhi Sevaks is Vihar mein judna chahte hain, woh neeche diye gaye link par click *"I\'m Interested"*',
    `${shareOrigin()}/?vihar=${v.id}`,
  ];
  return blocks.filter(Boolean).join('\n\n');
};

// A single Vihar alert with its own independent "I'm Interested" state —
// used standalone (list on the Notifications page) or embedded (Dashboard teaser).
const ViharAlertCard: React.FC<ViharAlertCardProps> = ({ vihar: viharProp, currentUser, contacts, isPast = false, highlighted = false, viharNo, onChanged, onDeleted }) => {
  const { showToast } = useToast();
  const [vihar, setVihar] = useState(viharProp);
  useEffect(() => setVihar(viharProp), [viharProp]);
  const [interestedIds, setInterestedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const togglingRef = useRef(false);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const isInterested = interestedIds.includes(currentUser.id);
  // only the Captain who announced it may change it (the table's own rule says the same)
  const canManage = currentUser.role === UserRole.ORG_ADMIN && vihar.created_by === currentUser.id;

  const loadInterests = useCallback(async () => {
    const { data, error } = await supabase
      .from('vihar_interests')
      .select('user_id')
      .eq('vihar_id', vihar.id);

    if (!error && data && !togglingRef.current) {
      setInterestedIds(data.map((row: any) => row.user_id));
    }
    setLoading(false);
  }, [vihar.id]);

  useEffect(() => {
    loadInterests();

    const channel = supabase
      .channel(`vihar_interests_${vihar.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'vihar_interests', filter: `vihar_id=eq.${vihar.id}` },
        () => loadInterests()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [vihar.id, loadInterests]);

  // The button flips at once; the server catches up behind it (and the change is undone if it fails).
  const toggleInterest = async () => {
    if (togglingRef.current) return;
    togglingRef.current = true;
    const was = isInterested;
    setInterestedIds(ids => was ? ids.filter(id => id !== currentUser.id) : [...ids, currentUser.id]);
    try {
      const { error } = was
        ? await supabase.from('vihar_interests').delete().eq('vihar_id', vihar.id).eq('user_id', currentUser.id)
        : await supabase.from('vihar_interests').insert({ vihar_id: vihar.id, user_id: currentUser.id });
      if (error && !(error as any).code?.startsWith?.('23505')) throw error; // already marked = fine
    } catch (err) {
      console.error('Failed to update interest', err);
      setInterestedIds(ids => was ? [...ids, currentUser.id] : ids.filter(id => id !== currentUser.id));
      showToast('Could not update. Check your internet and try again.', 'error');
    } finally {
      togglingRef.current = false;
      loadInterests();
    }
  };

  const deleteVihar = async () => {
    setDeleting(true);
    try {
      const { data, error } = await supabase.from('upcoming_vihars').delete().eq('id', vihar.id).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Only the Captain who announced this Vihar can delete it');
      invalidate(`upcomingVihars:${currentUser.organization_id}`);
      showToast('Vihar alert deleted', 'success');
      setConfirmDelete(false);
      onDeleted?.(vihar.id);
    } catch (err: any) {
      showToast(err?.message || 'Could not delete the Vihar', 'error');
    } finally {
      setDeleting(false);
    }
  };

  // the emergency contact if one was given, otherwise the Captain who announced it
  const captain = contacts[vihar.created_by];
  const shareContact = vihar.emergency_contact_name || vihar.emergency_contact_phone
    ? [vihar.emergency_contact_name, vihar.emergency_contact_phone].filter(Boolean).join(' - ')
    : captain ? [captain.full_name, captain.mobile].filter(Boolean).join(' - ') : '';

  const interested: InterestedSevak[] = interestedIds.map(id => ({
    user_id: id,
    full_name: contacts[id]?.full_name || 'Sevak',
    mobile: contacts[id]?.mobile || '',
  }));

  return (
    <div
      id={`vihar-${vihar.id}`}
      className={`rounded-card bg-surface ring-1 ring-inset ring-line p-4 sm:p-5 space-y-4 ${highlighted ? 'ring-2 ring-brand ring-offset-2 ring-offset-canvas' : ''}`}
    >
      <div className="flex items-center justify-between">
        <div className={`flex items-center gap-2 font-semibold text-[15px] ${isPast ? 'text-ink-3' : 'text-brand-700'}`}>
          <MapPin size={18} />
          <span>{isPast ? 'Past Vihar' : 'Upcoming Vihar'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className={`text-xs font-semibold px-2.5 h-6 inline-flex items-center rounded-full capitalize ${isPast ? 'bg-sunken text-ink-3' : 'bg-brand-50 text-brand-700'}`}>
            {vihar.vihar_type}{vihar.route_kind ? ` · ${vihar.route_kind}` : ''}
          </span>
          {canManage && !isPast && (
            <button type="button" onClick={() => setEditOpen(true)} aria-label="Edit this Vihar" title="Edit"
              className="w-8 h-8 rounded-full bg-sunken text-ink flex items-center justify-center hover:bg-line active:scale-95"><Pencil size={14} /></button>
          )}
          {canManage && (
            <button type="button" onClick={() => setConfirmDelete(true)} aria-label="Delete this Vihar" title="Delete"
              className="w-8 h-8 rounded-full bg-sunken text-err flex items-center justify-center hover:bg-err-soft active:scale-95"><Trash2 size={14} /></button>
          )}
        </div>
      </div>

      <div className="text-sm text-ink-2">
        <div className="display text-[1.3rem] font-bold text-ink">{vihar.from_location} → {vihar.to_location}</div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-ink-2">
          <span className="flex items-center gap-1">
            <Clock size={14} />
            {new Date(`${vihar.vihar_date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
            {vihar.vihar_time ? `, ${time12(vihar.vihar_time)}` : ''}
          </span>
          {(vihar.sadhu_count > 0 || vihar.sadhvi_count > 0) && (
            <span className="flex items-center gap-1">
              <Users size={14} />
              {vihar.sadhu_count > 0 && `${vihar.sadhu_count} Sadhu`}
              {vihar.sadhu_count > 0 && vihar.sadhvi_count > 0 && ' / '}
              {vihar.sadhvi_count > 0 && `${vihar.sadhvi_count} Sadhviji`}
            </span>
          )}
        </div>
      </div>

      <ViharAlertDetails vihar={vihar} />

      {!isPast && (
        <div className="flex items-center gap-2">
          <button
            onClick={toggleInterest}
            className={`flex-1 py-2.5 rounded-xl font-bold transition-all active:scale-95 flex items-center justify-center gap-2 disabled:opacity-60 ${
              isInterested ? 'bg-block-tea text-block-seashell' : 'bg-brand hover:bg-brand-600 text-ink'
            }`}
          >
            <Check size={18} />
            {isInterested ? "You're Interested" : "I'm Interested"}
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(buildShareMessage(vihar, viharNo, shareContact))}`}
            target="_blank"
            rel="noopener noreferrer"
            title="Share to Vihar Group on WhatsApp"
            className="shrink-0 w-[46px] h-[46px] rounded-xl bg-[#e8fdf0] hover:bg-[#25D366] text-[#25D366] hover:text-white transition-colors flex items-center justify-center active:scale-95"
          >
            <WhatsAppIcon size={20} />
          </a>
        </div>
      )}

      <div>
        <div className="text-xs font-bold text-ink uppercase mb-2">
          {loading && interested.length === 0 ? 'Interested' : `${interested.length} Interested`}
        </div>
        {(!loading || interested.length > 0) && (
          interested.length === 0 ? (
            <div className="text-sm text-ink-3">No one has responded yet.</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {interested.map(i => {
                const isSelf = i.user_id === currentUser.id;
                const phoneHref = i.mobile ? `tel:+91${i.mobile}` : undefined;
                const waHref = i.mobile ? `https://wa.me/91${i.mobile}` : undefined;

                return (
                  <div
                    key={i.user_id}
                    className={`flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full border text-xs font-medium ${
                      isSelf ? 'bg-ok-soft text-ok border-ok-soft' : 'bg-brand-50 text-brand-700 border-brand-100'
                    }`}
                  >
                    <span className="truncate max-w-[9rem]">{i.full_name}</span>
                    {!isSelf && phoneHref && (
                      <a
                        href={phoneHref}
                        title={`Call ${i.full_name}`}
                        className="flex items-center justify-center w-5 h-5 rounded-full bg-ok-soft hover:bg-green-500 text-ok hover:text-white transition-colors"
                      >
                        <Phone size={11} strokeWidth={2.5} />
                      </a>
                    )}
                    {!isSelf && waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`WhatsApp ${i.full_name}`}
                        className="flex items-center justify-center w-5 h-5 rounded-full bg-[#e8fdf0] hover:bg-[#25D366] text-[#25D366] hover:text-white transition-colors"
                      >
                        <WhatsAppIcon size={11} />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          )
        )}
      </div>

      {canManage && (
        <AnnounceViharModal open={editOpen} onClose={() => setEditOpen(false)} currentUser={currentUser} editing={vihar}
          onSaved={v => { setVihar(v); onChanged?.(v); }} />
      )}
      {canManage && (
        <Modal open={confirmDelete} onClose={() => !deleting && setConfirmDelete(false)} maxWidth="max-w-sm">
          <div className="p-5 space-y-2">
            <h3 className="display text-[1.3rem] font-bold text-ink">Delete this Vihar alert?</h3>
            <p className="text-sm text-ink-2 m-0">{vihar.from_location} → {vihar.to_location}. It disappears for every Sevak, along with who marked Interested. This cannot be undone.</p>
          </div>
          <div className="p-4 border-t border-line flex gap-3">
            <button type="button" onClick={() => setConfirmDelete(false)} disabled={deleting} className="flex-1 h-11 rounded-full bg-surface ring-1 ring-inset ring-line text-ink font-semibold">Keep</button>
            <button type="button" onClick={deleteVihar} disabled={deleting} className="flex-1 h-11 rounded-full bg-err-solid text-white font-semibold flex items-center justify-center gap-2 disabled:opacity-60">
              {deleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} Delete
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
};

// The optional details the Captain added when announcing the Vihar (only what was filled in).
const ViharAlertDetails: React.FC<{ vihar: UpcomingVihar }> = ({ vihar: v }) => {
  const chips: { icon: React.ReactNode; label: string }[] = [];
  if (v.wheelchair_required) chips.push({ icon: <Accessibility size={13} />, label: `Wheelchair x${v.wheelchair_count || 1}` });
  if (v.car_seva_required) chips.push({ icon: <Car size={13} />, label: 'Car Seva' });
  if (v.police_security) chips.push({ icon: <ShieldCheck size={13} />, label: 'Police security' });
  const hasText = v.sadhu_sadhvi_names || v.samuday || v.emergency_contact_name || v.emergency_contact_phone;
  if (!hasText && chips.length === 0) return null;
  return (
    <div className="rounded-xl bg-surface px-3.5 py-3 space-y-2 text-sm">
      {v.sadhu_sadhvi_names && (
        <p className="m-0 text-ink"><span className="text-ink font-bold">Sadhu / Sadhvi: </span><span className="font-semibold whitespace-pre-wrap">{v.sadhu_sadhvi_names}</span></p>
      )}
      {v.samuday && (
        <p className="m-0 text-ink"><span className="text-ink font-bold">Samuday: </span><span className="font-semibold">{v.samuday}</span></p>
      )}
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chips.map(c => (
            <span key={c.label} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface border border-brand-100 text-xs font-bold text-brand-700">{c.icon}{c.label}</span>
          ))}
        </div>
      )}
      {(v.emergency_contact_name || v.emergency_contact_phone) && (
        <div className="flex items-center justify-between gap-2">
          <p className="m-0 flex items-center gap-1.5 text-ink min-w-0">
            <UserRound size={14} className="text-ink shrink-0" />
            <span className="text-ink font-bold shrink-0">Emergency:</span>
            <span className="font-semibold truncate">{[v.emergency_contact_name, v.emergency_contact_phone].filter(Boolean).join(', ')}</span>
          </p>
          {v.emergency_contact_phone && (
            <a href={`tel:+91${v.emergency_contact_phone}`} aria-label={`Call ${v.emergency_contact_name || 'emergency contact'}`} className="shrink-0 w-8 h-8 rounded-full bg-ok-soft text-ok flex items-center justify-center active:scale-95">
              <Phone size={14} />
            </a>
          )}
        </div>
      )}
    </div>
  );
};

export default ViharAlertCard;
