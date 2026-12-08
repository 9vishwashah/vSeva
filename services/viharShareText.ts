// The WhatsApp "Vihar Update" text sent with a Vihar (the caption under the card image, and the table's WhatsApp
// link). Plain text only: emojis did not show on some phones, so none are used.
//
// Shraman Seva Group uses its own format, ending with the Acharya's name:
//   *Vihar Update*
//
//   Vihar No 12
//   Date: 07-12-2026
//   Route: Vapi To Udvada
//   KM: 14.2
//   Sadhu: 0 | Sadhvi: 10 | Mumukshu: 0
//   Sevaks: Hitesh Doshi, Ronak Gala
//
//   પ.પૂ. આચાર્ય ભગવંત શ્રીમદ્ વિજય યશોવર્મસૂરીશ્વરજી મહારાજા
import { BRAND } from '@brand';
import { ViharEntry } from '../types';
import { getViharYearForDate } from './viharYear';

const SSG_FOOTER = 'પ.પૂ. આચાર્ય ભગવંત શ્રીમદ્ વિજય યશોવર્મસૂરીશ્વરજી મહારાજા';

const ddmmyyyy = (iso: string) => {
  const [y, m, d] = (iso || '').slice(0, 10).split('-');
  return y && m && d ? `${d}-${m}-${y}` : iso;
};
const km = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n * 10) / 10) : String(v ?? '');
};

/**
 * "Vihar No." for every entry: its place, oldest first, among the entries of the same Vihar Year in the list
 * (a Captain's list is the group's Vihars; a Sevak's "My Vihars" is their own, so there it counts their Vihars).
 */
export function viharNumbers(entries: ViharEntry[]): Map<number, number> {
  const byYear = new Map<number, ViharEntry[]>();
  for (const e of entries) {
    if (e.id == null || !e.vihar_date || e.status === 'rejected') continue;
    const y = getViharYearForDate(e.vihar_date).startYear;
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y)!.push(e);
  }
  const out = new Map<number, number>();
  for (const list of byYear.values()) {
    list.sort((a, b) => a.vihar_date.localeCompare(b.vihar_date) || (a.id! - b.id!));
    list.forEach((e, i) => out.set(e.id!, i + 1));
  }
  return out;
}

export function viharUpdateText(entry: ViharEntry, opts: { viharNo?: number; sevakNames?: string[] } = {}): string {
  const names = (opts.sevakNames || []).filter(Boolean).join(', ');
  if (BRAND.id === 'ssg') {
    return [
      '*Vihar Update*',
      '',
      `Vihar No ${opts.viharNo ?? ''}`.trimEnd(),
      `Date: ${ddmmyyyy(entry.vihar_date)}`,
      `Route: ${entry.vihar_from} To ${entry.vihar_to}`,
      `KM: ${km(entry.distance_km)}`,
      `Sadhu: ${entry.no_sadhubhagwan || 0} | Sadhvi: ${entry.no_sadhvijibhagwan || 0} | Mumukshu: ${entry.no_mumukshu || 0}`,
      `Sevaks: ${names || '-'}`,
      '',
      SSG_FOOTER,
    ].join('\n');
  }
  // vSeva: its existing message, without emojis
  return [
    '*Vihar Update*',
    '',
    `Date: ${entry.vihar_date}`,
    `Route: ${entry.vihar_from} to ${entry.vihar_to}`,
    `Distance: ${entry.distance_km} km`,
    `Sadhu: ${entry.no_sadhubhagwan || 0} | Sadhvi: ${entry.no_sadhvijibhagwan || 0}`,
    '',
    'प्रेरणादाता: प. पु. महाबोधि सुरीश्वरजी महाराजा',
  ].join('\n');
}
