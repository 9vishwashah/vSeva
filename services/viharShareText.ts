// The WhatsApp "Vihar Update" text sent with a Vihar (the caption under the card image, and the table's WhatsApp
// link). Its wording, per app, is in services/messageTemplates.ts ('vihar_entry') and can be edited in Super Admin.
// Plain text only: emojis did not show on some phones, so none are used.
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
import { messageText } from './messageTemplates';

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
  return messageText('vihar_entry', {
    vihar_no: opts.viharNo,
    date: BRAND.id === 'ssg' ? ddmmyyyy(entry.vihar_date) : entry.vihar_date,
    from: entry.vihar_from,
    to: entry.vihar_to,
    km: BRAND.id === 'ssg' ? km(entry.distance_km) : entry.distance_km,
    sadhu: entry.no_sadhubhagwan || 0,
    sadhvi: entry.no_sadhvijibhagwan || 0,
    mumukshu: entry.no_mumukshu || 0,
    sevaks: (opts.sevakNames || []).filter(Boolean).join(', ') || '-',
  });
}
