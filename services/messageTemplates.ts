import { useEffect, useSyncExternalStore } from 'react';
import { BRAND } from '@brand';
import { supabase } from './supabase';

// Every ready-made WhatsApp message the app sends, and the wording the platform owner can change in Super Admin
// ("Edit WhatsApp messages"). Each app has its own set (vSeva's and SSG's never mix): the built-in wording below comes
// from this build's BRAND, and saved changes are rows of public.message_templates for this brand only
// (scripts/message_templates.sql). Captains and Sevaks can only read them.
//
// {name}-style fields are filled in when the message is sent. A line whose fields are all empty is left out, so
// "*{vice_captain}*" simply disappears for a group without a Vice Captain.

export type TemplateKey = 'review' | 'activity_reminder' | 'captain_approved' | 'sevak_login' | 'sevak_reminder' | 'vihar_entry' | 'route';

export interface MessageTemplate {
  key: TemplateKey;
  label: string;
  who: string;                                   // who sends it to whom, and from where
  fields: { token: string; label: string; must?: boolean; sample: string }[];
  text: string;                                  // built-in wording
}

export const TEMPLATE_MAX = 1500;
export const REVIEW_URL = BRAND.playStoreUrl?.split('&')[0];
const ssg = BRAND.id === 'ssg';
const site = BRAND.siteUrl || (typeof window !== 'undefined' ? window.location.origin : '');
// WhatsApp shows the app's logo and name for the site's /install page, then it opens the Play Store
const installLines = (forPhone: string) => (BRAND.playStoreUrl ? [forPhone, `${site}/install`] : [`${BRAND.name} App install karein:`, `${site}/`]);

const NAME = { token: 'name', label: 'Captain name', sample: 'Hardik Shah' };
const GROUP = { token: 'group', label: 'Group name', sample: ssg ? 'Shraman Seva Group, Vapi' : 'Vihar Seva Group, Vasai' };
const SEVAK = { token: 'name', label: 'Sevak name', sample: 'Ramesh Mehta' };
const SIGNED = [
  { token: 'captain', label: 'Captain name', sample: 'Hardik Shah' },
  { token: 'vice_captain', label: 'Vice Captain name', sample: 'Vijay Jain' },
];

export const MESSAGE_TEMPLATES: MessageTemplate[] = [
  ...(REVIEW_URL ? [{
    key: 'review' as const,
    label: 'Review request',
    who: 'Super Admin to Captain, from the Review column',
    fields: [NAME, GROUP, { token: 'vihars', label: 'Vihar count', sample: '27' }, { token: 'link', label: 'Play Store link', must: true, sample: REVIEW_URL }],
    text: [
      'Jai Jinendra {name} ji,',
      '',
      `*{group}* ${BRAND.shortName} parivaar ka hissa hai, iske liye dil se dhanyavaad!`,
      '',
      // asks for an honest review and offers nothing: Google Play removes rewarded or "5 star" reviews
      `Ek chhoti si request hai: 1 minute nikaal kar Google Play par ${BRAND.shortName} ka apna honest review dijiye. Aapke shabdon se dusre Vihar Seva groups ko bhi app ke baare mein pata chalega.`,
      '',
      'Review yahan dein:',
      '{link}',
      '',
      'iPhone use karte hain? To apna anubhav isi chat mein 2 line mein likh dijiye.',
      '',
      'Koi problem ho ya kuch behtar chahiye, to bhi zaroor batayein.',
      '',
      'Pranam,',
      `Team ${BRAND.shortName}`,
    ].join('\n'),
  }] : []),
  {
    key: 'activity_reminder',
    label: 'Activity reminder',
    who: 'Super Admin to Captain, from the green WhatsApp button in Actions',
    fields: [NAME, GROUP, { token: 'last_activity', label: 'Last activity date', sample: '02/12/2026' }],
    text: [
      '\u{1F64F} Jai Jinendra \u{1F64F}',
      '',
      'Pranam {name},',
      '',
      'A gentle reminder that your Captain Profile Activity is currently showing as {last_activity}.',
      '',
      'Kindly request you to please update your profile by adding Vihar entries or adding Sevaks at your convenience.',
      '',
      'In case of any difficulty, please feel free to get in touch or use the link below for assistance:',
      '',
      `\u{1F517} ${site}`,
    ].join('\n'),
  },
  {
    key: 'captain_approved',
    label: 'Captain approved',
    who: 'Super Admin to a new Captain, opens when you approve their request',
    fields: [NAME, GROUP, { token: 'username', label: 'Username', must: true, sample: 'captain@example.com' }, { token: 'password', label: 'Password', must: true, sample: '98XXXXXXXX' }],
    text: [
      'Pranam {name} \u{1F64F}',
      `Your ${BRAND.name} Captain account has been approved \u{2705}`,
      '',
      ...(BRAND.playStoreUrl ? [`Android App ~ ${BRAND.playStoreUrl}`, `iPhone / Laptop ~ ${site}/`] : [`Install App ~ ${site}/`]),
      '',
      'Username: {username}',
      'Password: {password}',
      '',
      ...(BRAND.docsUrl ? [`How to use ${BRAND.name} ~ ${BRAND.docsUrl}`, ''] : []),
      `For Demo & Guide : ${BRAND.contact.demoContact}`,
      ...(BRAND.instagram ? ['', `Connect on Instagram ${BRAND.instagram.url}`] : []),
    ].join('\n'),
  },
  {
    key: 'sevak_login',
    label: 'Sevak login',
    who: 'Captain to Sevak, from the "last seen" button in Manage Sevaks',
    fields: [SEVAK, GROUP, { token: 'username', label: 'Username', must: true, sample: 'rameshmehta' }, { token: 'password', label: 'Password', must: true, sample: '98XXXXXXXX' }, ...SIGNED],
    text: [
      'Pranam *{name}*',
      '',
      `Aapko *{group}* ne ${BRAND.name} App me successfully add kar diya hai.`,
      '',
      'Login Details:',
      'Username: {username}',
      'Password: {password}',
      '',
      ...installLines(`Android ke liye ${BRAND.name} App install karein:`),
      ...(BRAND.instagram ? ['', 'Instagram pe follow karein:', BRAND.instagram.url] : []),
      '',
      'For More Detail Contact,',
      '*{captain}*',
      '*{vice_captain}*',
    ].join('\n'),
  },
  {
    key: 'sevak_reminder',
    label: 'Sevak Vihar reminder',
    who: 'Captain to Sevak, from the last Vihar button in Manage Sevaks',
    fields: [SEVAK, GROUP, { token: 'last_vihar_line', label: 'Last Vihar sentence', sample: 'Aapka pichhla Vihar *7 December 2026* ko hua tha.' }, ...SIGNED],
    text: [
      'Pranam {name}',
      '',
      'Aapko {group} ke sambandh mein ek vinamra yaad dilayi ja rahi hai.',
      '',
      '{last_vihar_line}',
      '',
      '*Aapse nivedan hai ki kripya Vihar karein aur apni Seva ko nirantar jaari rakhein.*',
      '',
      ...installLines(`${BRAND.name} App Android par install karein:`),
      '',
      '*Adhik jaankari ke liye sampark karein:*',
      '{captain}',
      '{vice_captain}',
    ].join('\n'),
  },
  {
    key: 'vihar_entry',
    label: 'Vihar entry',
    who: 'Captain or Sevak sharing a Vihar, from View Entries',
    fields: [
      { token: 'vihar_no', label: 'Vihar number', sample: '12' },
      { token: 'date', label: 'Date', sample: ssg ? '07-12-2026' : '2026-12-07' },
      { token: 'from', label: 'From', sample: 'VAPI' },
      { token: 'to', label: 'To', sample: 'UDVADA' },
      { token: 'km', label: 'Km', sample: '14.2' },
      { token: 'sadhu', label: 'Sadhu', sample: '0' },
      { token: 'sadhvi', label: 'Sadhvi', sample: '10' },
      ...(BRAND.viharEntryExtras ? [{ token: 'mumukshu', label: 'Mumukshu', sample: '2' }] : []),
      { token: 'sevaks', label: 'Sevak names', sample: 'Hitesh Doshi, Ronak Gala' },
    ],
    text: (ssg
      ? [
        '*Vihar Update*', '', 'Vihar No {vihar_no}', 'Date: {date}', 'Route: {from} To {to}', 'KM: {km}',
        'Sadhu: {sadhu} | Sadhvi: {sadhvi} | Mumukshu: {mumukshu}', 'Sevaks: {sevaks}', '',
        'પ.પૂ. આચાર્ય ભગવંત શ્રીમદ્ વિજય યશોવર્મસૂરીશ્વરજી મહારાજા',
      ]
      : [
        '*Vihar Update*', '', 'Date: {date}', 'Route: {from} to {to}', 'Distance: {km} km',
        'Sadhu: {sadhu} | Sadhvi: {sadhvi}', '',
        'प्रेरणादाता: प. पु. महाबोधि सुरीश्वरजी महाराजा',
      ]).join('\n'),
  },
  {
    key: 'route',
    label: 'Vihar route',
    who: 'Captain sharing a route, from Manage Routes',
    fields: [
      { token: 'from', label: 'From', sample: 'VAPI' },
      { token: 'to', label: 'To', sample: 'UDVADA' },
      { token: 'via', label: 'Via', sample: 'PARDI' },
      { token: 'km', label: 'Km', sample: '14.2' },
      { token: 'map_link', label: 'Map link', sample: 'https://maps.app.goo.gl/example' },
      GROUP,
    ],
    text: [
      '*Vihar Route*', '', '*From:* {from}', '*To:* {to}', '*Via:* {via}', '*Distance:* {km} km', '',
      '*Route map:* {map_link}', '', `{group} · ${BRAND.name}`,
    ].join('\n'),
  },
];

const byKey = new Map(MESSAGE_TEMPLATES.map(t => [t.key, t]));

type Values = Record<string, string | number | null | undefined>;
export function fillTemplate(text: string, values: Values): string {
  let dropped = false;
  const lines = text.split('\n').filter(line => {
    const used = [...line.matchAll(/\{([a-z_]+)\}/g)].map(m => m[1]).filter(t => t in values);
    const empty = used.length > 0 && used.every(t => String(values[t] ?? '').trim() === '');
    dropped ||= empty;
    return !empty;
  });
  const out = lines.join('\n').replace(/\{([a-z_]+)\}/g, (all, t) => (t in values ? String(values[t] ?? '').trim() : all));
  return (dropped ? out.replace(/\n{3,}/g, '\n\n') : out).trim();
}

// ---------------------------------------------------------------- saved changes (this brand's rows)
export type SavedTemplates = Partial<Record<TemplateKey, string>>;
const STORE_KEY = `messageTemplates:${BRAND.id}`;
const FRESH_MS = 10 * 60_000;
let saved: SavedTemplates = (() => { try { return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch { return {}; } })();
let checkedAt = 0;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function setSavedTemplates(next: SavedTemplates) {
  saved = next;
  checkedAt = Date.now();
  try { localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch { /* storage full or blocked */ }
  listeners.forEach(l => l());
}

// A failed read keeps the last known wording (or the built-in one) and is tried again on the next page
function refresh() {
  if (loading || Date.now() - checkedAt < FRESH_MS) return;
  loading = (async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const { data, error } = await supabase.from('message_templates').select('key, body').eq('brand', BRAND.id);
      if (!error && data) setSavedTemplates(Object.fromEntries(data.map((r: any) => [r.key, r.body])));
    } catch { /* offline */ } finally { loading = null; }
  })();
}

/** The ready message for `key`, in the saved wording if there is one. Use useMessageTemplates() in the component too. */
export const messageText = (key: TemplateKey, values: Values) => fillTemplate(saved[key] || byKey.get(key)?.text || '', values);
export const isEdited = (key: TemplateKey) => !!saved[key];

/** Loads this app's saved wording and re-renders when it arrives or changes. */
export function useMessageTemplates(load = true): SavedTemplates {
  useEffect(() => { if (load) refresh(); }, [load]);
  return useSyncExternalStore(cb => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => saved, () => saved);
}
