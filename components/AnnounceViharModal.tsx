import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MapPin, Minus, Plus, Save, X } from 'lucide-react';
import Modal from './Modal';
import DateInputDMY from './DateInputDMY';
import TimeField from './TimeField';
import ThemedSelect from './ThemedSelect';
import { BRAND } from '@brand';
import { supabase } from '../services/supabase';
import { dataService } from '../services/dataService';
import { invalidate } from '../services/requestCache';
import { placeOptions, type PlaceAliases } from '../services/placeAliases';
import { toLocalDateKey } from '../services/dateUtils';
import { useToast } from '../context/ToastContext';
import type { UpcomingVihar, UserProfile } from '../types';

// "Announce Upcoming Vihar" (a new alert: every Sevak is notified) and "Edit Upcoming Vihar" (an alert already
// sent: the card every Sevak sees changes; nobody is notified again). Used by the Dashboard and the alert cards.

interface Props {
  open: boolean;
  onClose: () => void;
  currentUser: UserProfile;
  /** the alert being edited; leave out to announce a new one */
  editing?: UpcomingVihar | null;
  /** the saved alert, so the screen can show it at once (before any reload) */
  onSaved?: (v: UpcomingVihar) => void;
}

// an alert being edited keeps its place even if that place is no longer in the route list
const withValue = (list: string[], v: string) => (v && !list.includes(v) ? [...list, v].sort() : list);

const tomorrowKey = () => { const d = new Date(); d.setDate(d.getDate() + 1); return toLocalDateKey(d); };

const blank = () => ({
  date: tomorrowKey(), time: '06:00', from: '', to: '', type: 'morning' as 'morning' | 'evening', routeKind: 'internal' as 'internal' | 'highway',
  sadhu: 0, sadhvi: 0, samuday: '', names: '', wheelchair: false, wheelchairCount: 1, carSeva: false, contactName: '', contactPhone: '', police: false,
});

const fromVihar = (v: UpcomingVihar) => ({
  date: v.vihar_date, time: (v.vihar_time || '06:00').slice(0, 5), from: v.from_location, to: v.to_location, type: v.vihar_type,
  routeKind: (v.route_kind || 'internal') as 'internal' | 'highway', sadhu: v.sadhu_count || 0, sadhvi: v.sadhvi_count || 0,
  samuday: v.samuday || '', names: v.sadhu_sadhvi_names || '', wheelchair: !!v.wheelchair_required, wheelchairCount: v.wheelchair_count || 1,
  carSeva: !!v.car_seva_required, contactName: v.emergency_contact_name || '', contactPhone: v.emergency_contact_phone || '', police: !!v.police_security,
});

const field = 'w-full h-12 px-4 rounded-field bg-white ring-1 ring-inset ring-line outline-none focus:ring-2 focus:ring-ink font-medium text-ink text-[16px] placeholder:text-ink-3/70';
const label = 'block text-sm font-semibold text-ink mb-1.5';

const AnnounceViharModal: React.FC<Props> = ({ open, onClose, currentUser, editing, onSaved }) => {
  const { showToast } = useToast();
  const [data, setData] = useState(blank);
  const [areas, setAreas] = useState<string[]>([]);
  const [aliases, setAliases] = useState<PlaceAliases>({});
  const [saving, setSaving] = useState(false);
  const [openTo, setOpenTo] = useState(0);
  const savingRef = useRef(false); // a double tap must not announce (and notify everyone) twice
  const countsRef = useRef<HTMLDivElement>(null);
  const set = (patch: Partial<ReturnType<typeof blank>>) => setData(d => ({ ...d, ...patch }));

  // each time it opens: a new alert starts on tomorrow's date; an edit starts from the alert
  useEffect(() => {
    if (!open) return;
    setData(editing ? fromVihar(editing) : blank());
    dataService.getRoutes(currentUser.organization_id).then(routes => {
      const s = new Set<string>();
      routes.forEach(r => { s.add(r.from_name); s.add(r.to_name); });
      setAreas(Array.from(s).sort());
    }).catch(() => {});
    dataService.getPlaceAliases(currentUser.organization_id).then(setAliases).catch(() => {});
  }, [open, editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current) return;
    if (!data.from || !data.to) { showToast('Select both From and To locations', 'warning'); return; }
    if (data.contactPhone && data.contactPhone.length !== 10) { showToast('Emergency contact number must be 10 digits', 'error'); return; }
    savingRef.current = true;
    setSaving(true);
    const row = {
      vihar_date: data.date,
      vihar_time: `${data.time}:00`.slice(0, 8),
      from_location: data.from,
      to_location: data.to,
      vihar_type: data.type,
      sadhu_count: Math.max(0, data.sadhu),
      sadhvi_count: Math.max(0, data.sadhvi),
      samuday: data.samuday.trim() || null,
      sadhu_sadhvi_names: data.names.trim() || null,
      wheelchair_required: data.wheelchair,
      wheelchair_count: data.wheelchair ? Math.max(1, data.wheelchairCount || 1) : null,
      car_seva_required: data.carSeva,
      emergency_contact_name: data.contactName.trim() || null,
      emergency_contact_phone: data.contactPhone || null,
      police_security: data.police,
      ...(BRAND.viharEntryExtras ? { route_kind: data.routeKind } : {}),
    };
    try {
      let saved: UpcomingVihar;
      if (editing) {
        const { data: upd, error } = await supabase.from('upcoming_vihars').update(row).eq('id', editing.id).select('*').maybeSingle();
        if (error) throw error;
        if (!upd) throw new Error('Only the Captain who announced this Vihar can edit it');
        saved = upd as UpcomingVihar;
        showToast('Vihar updated for every Sevak', 'success');
      } else {
        const { data: res, error } = await supabase.rpc('create_upcoming_alert', {
          vihar_date_input: row.vihar_date,
          vihar_time_input: data.time,
          from_loc: row.from_location,
          to_loc: row.to_location,
          v_type: row.vihar_type,
          s_count: row.sadhu_count,
          sv_count: row.sadhvi_count,
          p_samuday: row.samuday,
          p_sadhu_sadhvi_names: row.sadhu_sadhvi_names,
          p_wheelchair_required: row.wheelchair_required,
          p_wheelchair_count: row.wheelchair_count,
          p_car_seva_required: row.car_seva_required,
          p_emergency_contact_name: row.emergency_contact_name,
          p_emergency_contact_phone: row.emergency_contact_phone,
          p_police_security: row.police_security,
          ...(BRAND.viharEntryExtras ? { p_route_kind: data.routeKind } : {}),
        });
        if (error) throw error;
        // the card shows straight away from what was just sent; the list reloads behind it
        saved = {
          ...row,
          id: (res as any)?.vihar_id,
          organization_id: currentUser.organization_id,
          created_by: currentUser.id,
          created_at: new Date().toISOString(),
          route_kind: BRAND.viharEntryExtras ? data.routeKind : null,
        } as UpcomingVihar;
        showToast('Alert sent to every Sevak', 'success');
      }
      invalidate(`upcomingVihars:${currentUser.organization_id}`);
      onSaved?.(saved);
      onClose();
    } catch (err: any) {
      console.error('Upcoming Vihar save failed', err);
      showToast(err?.message || 'Could not save the Vihar', 'error');
    } finally {
      setSaving(false);
      savingRef.current = false;
    }
  };

  return (
    <Modal open={open} onClose={onClose}>
      <div className="p-5 flex justify-between items-center gap-3 shrink-0 border-b border-line">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-brand text-ink flex items-center justify-center shrink-0"><MapPin size={20} /></div>
          <div className="min-w-0">
            <h3 className="display text-[1.45rem] font-bold text-ink">{editing ? 'Edit Upcoming Vihar' : 'Announce Upcoming Vihar'}</h3>
            <p className="text-[13px] text-ink-2 mt-0.5">{editing ? 'Every Sevak sees the change on the card' : 'Every Sevak gets notified instantly'}</p>
          </div>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-sunken text-ink hover:bg-line transition-colors shrink-0">
          <X size={18} />
        </button>
      </div>

      <form id="announceViharForm" onSubmit={submit} className="p-5 sm:p-6 space-y-4 overflow-y-auto">
        {/* the date's column is a little wider, so DD/MM/YYYY is never cut on a narrow phone */}
        <div className="grid grid-cols-[1.2fr_1fr] gap-x-3 gap-y-4 items-end">
          <div className="min-w-0">
            <label className={label}>Date</label>
            <DateInputDMY required aria-label="Vihar date" className="w-full h-12 px-3 rounded-field bg-white ring-1 ring-inset ring-line font-medium text-[16px]"
              value={data.date} onChange={v => set({ date: v })} />
          </div>
          <div className="min-w-0">
            <label className={label}>Time</label>
            <TimeField title="Vihar time" className={field.replace('px-4', 'px-3')} value={data.time} onChange={v => set({ time: v })} />
          </div>
        </div>

        <div>
          <label className={label}>{BRAND.viharEntryExtras ? 'Vihar Session' : 'Type'}</label>
          <Segmented value={data.type} options={['morning', 'evening']} onChange={v => set({ type: v as 'morning' | 'evening' })} />
        </div>

        {BRAND.viharEntryExtras && (
          <div>
            <label className={label}>Vihar Type</label>
            <Segmented value={data.routeKind} options={['internal', 'highway']} onChange={v => set({ routeKind: v as 'internal' | 'highway' })} />
          </div>
        )}

        <div className="grid grid-cols-2 gap-x-3 gap-y-4 items-end">
          <div>
            <label className={label}>From</label>
            <ThemedSelect value={data.from} onChange={v => { set({ from: v, to: '' }); if (v) setOpenTo(n => n + 1); }} options={placeOptions(withValue(areas, data.from), aliases)} placeholder="Start Location" title="Vihar From" clearable={false} className={field} />
          </div>
          <div>
            <label className={label}>To</label>
            <ThemedSelect value={data.to} openSignal={openTo} onChange={v => { set({ to: v }); window.setTimeout(() => countsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80); }} options={placeOptions(withValue(areas, data.to).filter(a => a !== data.from), aliases)} placeholder="End Location" title="Vihar To" disabled={!data.from} clearable={false} className={field} />
          </div>
        </div>

        <div ref={countsRef} className="grid grid-cols-2 gap-x-3 gap-y-4 items-end">
          <div>
            <label className={label}>Sadhu Bhagwan</label>
            <Stepper value={data.sadhu} onChange={v => set({ sadhu: v })} label="Sadhu Bhagwan" />
          </div>
          <div>
            <label className={label}>Sadhviji Bhagwan</label>
            <Stepper value={data.sadhvi} onChange={v => set({ sadhvi: v })} label="Sadhviji Bhagwan" />
          </div>
        </div>

        <div>
          <label className={label}>Name of Samuday</label>
          <input type="text" maxLength={120} placeholder="e.g. Tapagachchh" className={field} value={data.samuday} onChange={e => set({ samuday: e.target.value })} />
        </div>

        <div>
          <label className={label}>Name of Sadhu / Sadhvi</label>
          <textarea rows={2} maxLength={500} placeholder="Names of the Maharaj Saheb / Sadhviji" className={`${field} h-auto py-3 resize-none`} value={data.names} onChange={e => set({ names: e.target.value })} />
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-4 items-end">
          <YesNo label="Wheelchair required" value={data.wheelchair} onChange={v => set({ wheelchair: v })} />
          {data.wheelchair ? (
            <div>
              <label className={label}>How many?</label>
              <Stepper value={data.wheelchairCount} min={1} max={50} onChange={v => set({ wheelchairCount: v })} label="Wheelchairs" />
            </div>
          ) : <div />}
          <YesNo label="Car Seva required" value={data.carSeva} onChange={v => set({ carSeva: v })} />
          <YesNo label="Police security" value={data.police} onChange={v => set({ police: v })} />
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-4 items-end">
          <div>
            <label className={label}>Emergency contact</label>
            <input type="text" maxLength={80} placeholder="Name" className={field} value={data.contactName} onChange={e => set({ contactName: e.target.value })} />
          </div>
          <div>
            <label className={label}>Their mobile</label>
            <input type="tel" inputMode="numeric" maxLength={10} placeholder="10 digits" className={field} value={data.contactPhone} onChange={e => set({ contactPhone: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
          </div>
        </div>
      </form>

      <div className="p-4 sm:p-5 border-t border-line flex gap-3 shrink-0">
        <button type="button" onClick={onClose} className="flex-1 h-12 rounded-full bg-surface ring-1 ring-inset ring-line text-ink font-semibold hover:bg-white transition-colors">Cancel</button>
        <button type="submit" form="announceViharForm" disabled={saving} className="flex-[1.4] flex items-center justify-center gap-2 h-12 rounded-full bg-brand hover:bg-brand-600 text-ink font-semibold transition active:translate-y-px disabled:opacity-60">
          {saving ? <Loader2 size={18} className="animate-spin" /> : editing ? <Save size={18} /> : <MapPin size={18} />}
          {saving ? (editing ? 'Saving…' : 'Sending…') : editing ? 'Save Changes' : 'Send Alert to All'}
        </button>
      </div>
    </Modal>
  );
};

// − count + : no typing, no keyboard
const Stepper: React.FC<{ value: number; onChange: (v: number) => void; min?: number; max?: number; label: string }> = ({ value, onChange, min = 0, max = 99, label: name }) => (
  <div className="flex items-center justify-between h-12 rounded-field bg-white ring-1 ring-inset ring-line px-1.5" role="group" aria-label={name}>
    <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Fewer ${name}`}
      className="w-9 h-9 rounded-full bg-sunken text-ink flex items-center justify-center active:scale-95 disabled:opacity-40"><Minus size={16} /></button>
    <span className="num text-[18px] font-bold text-ink tabular-nums" aria-live="polite">{value}</span>
    <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`More ${name}`}
      className="w-9 h-9 rounded-full bg-brand text-ink flex items-center justify-center active:scale-95 disabled:opacity-40"><Plus size={16} /></button>
  </div>
);

const Segmented: React.FC<{ value: string; options: string[]; onChange: (v: string) => void }> = ({ value, options, onChange }) => (
  <div className="flex gap-1 bg-sunken p-1 rounded-full">
    {options.map(o => (
      <button key={o} type="button" onClick={() => onChange(o)} className={`flex-1 h-10 rounded-full text-sm font-semibold capitalize transition-colors ${value === o ? 'bg-brand text-ink' : 'text-ink-2'}`}>{o}</button>
    ))}
  </div>
);

const YesNo: React.FC<{ label: string; value: boolean; onChange: (v: boolean) => void }> = ({ label: name, value, onChange }) => (
  <div>
    <label className={label}>{name}</label>
    <div className="flex gap-1 bg-sunken p-1 rounded-full" role="radiogroup" aria-label={name}>
      {[true, false].map(v => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={`flex-1 h-10 rounded-full text-sm font-semibold transition-colors ${value === v ? 'bg-brand text-ink' : 'text-ink-2'}`}>{v ? 'Yes' : 'No'}</button>
      ))}
    </div>
  </div>
);

export default AnnounceViharModal;
