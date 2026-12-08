import React, { useEffect, useState } from 'react';
import { dataService } from '../services/dataService';
import { AlertCircle, BadgeCheck, Building2, Droplet, Loader2, MapPin, Phone, ShieldAlert, UserRound } from 'lucide-react';
import { BRAND } from '@brand';

// The page the ID card's QR opens (/verify/<username>). Public: no sign-in is needed. Its data comes from the
// get_public_sevak_profile database function, which anyone may call (scripts/public_sevak_profile_v2.sql).
// Made for the moment it is used: someone scans a Sevak's card on the road, sees at once that the person is a
// Sevak registered with that group, and can call the Sevak or their family in an emergency.

interface PublicProfile {
  full_name: string;
  role?: string | null;
  is_active?: boolean | null;
  gender?: string | null;
  blood_group?: string | null;
  mobile?: string | null;
  emergency_number?: string | null;
  emergency_contact_name?: string | null;
  address?: string | null;
  org_name?: string | null;
  org_city?: string | null;
  organization_id?: string | null;
  avatar_url?: string | null;
}

const digits = (s?: string | null) => (s || '').replace(/\D/g, '').slice(-10);
const prettyPhone = (s?: string | null) => {
  const d = digits(s);
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : (s || '');
};
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0]).join('').toUpperCase();

const PublicSevakProfile: React.FC = () => {
  const [p, setP] = useState<PublicProfile | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading');
  const [checkedAt] = useState(() => new Date());

  useEffect(() => {
    const raw = window.location.pathname.replace(/^\/verify\/?/, '').replace(/\/+$/, '');
    const username = raw ? decodeURIComponent(raw) : '';
    if (!username) { setState('missing'); return; }
    (async () => {
      try {
        const data = await dataService.getPublicProfile(username) as PublicProfile | null;
        if (!data) { setState('missing'); return; }
        if (!data.org_name && data.organization_id) {
          // a database without the newer function: the group is read separately (works when signed in)
          const org = await dataService.getOrganization(data.organization_id).catch(() => null);
          if (org) { data.org_name = org.name; data.org_city = org.city; }
        }
        setP(data);
        setState('ok');
        document.title = `${data.full_name} · ${data.org_name || BRAND.name}`;
      } catch {
        setState('error');
      }
    })();
  }, []);

  const shell = (children: React.ReactNode) => (
    <div className="min-h-screen bg-canvas font-sans text-ink">
      <header className="mx-auto flex max-w-md items-center gap-3 px-4 pt-5">
        <a href="/" className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white ring-1 ring-inset ring-line">
            <img src={BRAND.logo} alt="" className="h-8 w-8 object-contain" />
          </span>
          <span className="display truncate text-[1.15rem] font-extrabold">{BRAND.name}</span>
        </a>
        <span className="ml-auto shrink-0 rounded-full bg-surface px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-ink-2 ring-1 ring-inset ring-line">ID check</span>
      </header>
      <main className="mx-auto max-w-md px-4 pb-10 pt-5">{children}</main>
    </div>
  );

  if (state === 'loading') {
    return shell(
      <div className="flex flex-col items-center justify-center gap-3 py-32 text-ink-2">
        <Loader2 className="animate-spin" size={32} />
        <p className="text-[15px] font-medium">Checking this ID card…</p>
      </div>,
    );
  }

  if (state !== 'ok' || !p) {
    return shell(
      <div className="rounded-[28px] bg-surface p-7 text-center ring-1 ring-inset ring-line">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-err-soft text-err"><AlertCircle size={32} /></span>
        <h1 className="display mt-4 text-[1.6rem] font-extrabold leading-tight">{state === 'error' ? 'Could not check this card' : 'No Sevak found'}</h1>
        <p className="mt-2 text-[15px] text-ink-2">
          {state === 'error'
            ? 'Check the internet connection and scan the QR code again.'
            : `This QR code does not match any ${BRAND.name} Sevak. The card may be old or not genuine.`}
        </p>
        <a href="/" className="mt-6 inline-flex h-12 items-center justify-center rounded-full bg-brand px-6 font-bold text-ink hover:bg-brand-600">Go to {BRAND.host || BRAND.name}</a>
      </div>,
    );
  }

  const active = p.is_active !== false;
  const role = p.role === 'admin' ? 'Captain' : 'Sevak';
  const mob = digits(p.mobile);
  const emer = digits(p.emergency_number);

  return shell(
    <>
      {/* verdict */}
      <div className={`flex items-center gap-3 rounded-[22px] px-4 py-3.5 ${active ? 'bg-ok-soft text-ok' : 'bg-err-soft text-err'}`}>
        {active ? <BadgeCheck size={26} className="shrink-0" /> : <ShieldAlert size={26} className="shrink-0" />}
        {active ? (
          <p className="min-w-0 text-[15px] font-extrabold leading-snug">Registered with {p.org_name || BRAND.name}</p>
        ) : (
          <div className="min-w-0">
            <p className="text-[15px] font-extrabold leading-tight">This account is not active</p>
            <p className="text-[12.5px] font-medium opacity-90">The group has switched this account off. Contact the group to confirm.</p>
          </div>
        )}
      </div>

      {/* who */}
      <section className="mt-4 overflow-hidden rounded-[28px] bg-surface ring-1 ring-inset ring-line">
        <div className="h-20 bg-gradient-to-br from-brand to-brand-600" />
        <div className="-mt-12 px-5 pb-6 text-center">
          <div className="mx-auto h-24 w-24 overflow-hidden rounded-full bg-brand-50 ring-4 ring-surface">
            {p.avatar_url
              ? <img src={p.avatar_url} alt={p.full_name} className="h-full w-full object-cover" />
              : <span className="display flex h-full w-full items-center justify-center text-[2rem] font-extrabold text-brand-700">{initials(p.full_name)}</span>}
          </div>
          <h1 className="display mt-3 text-[1.85rem] font-extrabold leading-[1.05] tracking-[-0.02em]">{p.full_name}</h1>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <span className="rounded-full bg-brand-50 px-3 py-1 text-[12px] font-bold uppercase tracking-[0.1em] text-brand-700 ring-1 ring-inset ring-brand-100">{role}</span>
            {p.gender && <span className="rounded-full bg-sunken/70 px-3 py-1 text-[12px] font-bold uppercase tracking-[0.1em] text-ink-2">{p.gender}</span>}
          </div>
          {(p.org_name || p.org_city) && (
            <p className="mt-4 flex items-start justify-center gap-1.5 text-[15px] font-semibold text-ink-2">
              <Building2 size={17} className="mt-0.5 shrink-0" />
              <span>{p.org_name}{p.org_city ? <span className="font-medium text-ink-3"> · {p.org_city}</span> : null}</span>
            </p>
          )}
        </div>
      </section>

      {/* emergency */}
      <h2 className="mb-2 mt-6 px-1 text-[12px] font-bold uppercase tracking-[0.12em] text-ink-3">In an emergency</h2>
      <section className="grid grid-cols-[auto_1fr] gap-3">
        <div className="flex w-28 flex-col items-center justify-center rounded-[22px] bg-[#FDEBEC] px-3 py-4 text-[#B42318]">
          <Droplet size={22} className="fill-current" />
          <p className="display mt-1 text-[2rem] font-extrabold leading-none">{p.blood_group || '—'}</p>
          <p className="mt-1 text-center text-[11px] font-bold uppercase leading-tight tracking-[0.1em]">Blood group</p>
        </div>
        <div className="flex min-w-0 flex-col justify-between rounded-[22px] bg-surface p-4 ring-1 ring-inset ring-line">
          <p className="text-[12px] font-bold uppercase tracking-[0.1em] text-ink-3">Family contact</p>
          <p className="mt-1 truncate text-[16px] font-bold">{p.emergency_contact_name || 'Family'}</p>
          {emer.length === 10 ? (
            <a href={`tel:+91${emer}`} className="mt-3 inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#B42318] px-4 text-[15px] font-bold text-white active:scale-[0.98]">
              <Phone size={17} /> {prettyPhone(emer)}
            </a>
          ) : (
            <p className="mt-2 text-[14px] text-ink-3">Not added yet</p>
          )}
        </div>
      </section>

      {/* contact the Sevak */}
      {mob.length === 10 && (
        <section className="mt-3 flex items-center gap-3 rounded-[22px] bg-surface p-4 ring-1 ring-inset ring-line">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-sunken/70 text-ink-2"><UserRound size={20} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-bold uppercase tracking-[0.1em] text-ink-3">{role}'s mobile</p>
            <p className="num truncate text-[16px] font-bold">{prettyPhone(mob)}</p>
          </div>
          <a href={`tel:+91${mob}`} aria-label={`Call ${p.full_name}`} className="flex h-11 w-11 items-center justify-center rounded-full bg-ink text-white"><Phone size={18} /></a>
          <a href={`https://wa.me/91${mob}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${p.full_name}`} className="flex h-11 w-11 items-center justify-center rounded-full bg-[#25D366] text-white">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.1-4.7-4-4.9-4.2-.1-.2-1.2-1.6-1.2-3s.8-2.1 1-2.4c.3-.3.6-.4.8-.4h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.1.5.1.7-.1l.9-1.1c.2-.3.4-.2.7-.1l2 .9c.3.2.5.2.6.4.1.1.1.7-.1 1.2Z" /></svg>
          </a>
        </section>
      )}

      {p.address && (
        <section className="mt-3 flex gap-3 rounded-[22px] bg-surface p-4 ring-1 ring-inset ring-line">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-sunken/70 text-ink-2"><MapPin size={20} /></span>
          <div className="min-w-0">
            <p className="text-[12px] font-bold uppercase tracking-[0.1em] text-ink-3">Address</p>
            <p className="mt-0.5 text-[15px] font-medium leading-snug">{p.address}</p>
          </div>
        </section>
      )}

      <p className="mt-6 text-center text-[12px] leading-relaxed text-ink-3">
        Checked {checkedAt.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })} on {BRAND.host || BRAND.name}.
        <br />Details are kept up to date by the Sevak and their group.
      </p>
    </>,
  );
};

export default PublicSevakProfile;
