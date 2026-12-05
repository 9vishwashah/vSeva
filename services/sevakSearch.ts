// One search rule for every Sevak search (Add Sevaks list, the Vihar Sevak picker in New Entry / Add Vihar /
// Convert to Entry): by name, username, alias or mobile.
// - Spaces and punctuation are ignored, so "vp10", "VP 10" and "vp-10" all find the alias "VP 10".
// - "tejash shah" finds "Tejash Satishkumar Shah": every word somewhere in the name.
// - Mobile only for an all-digits search, so "vp 4" does not match everyone with a 4 in their number.
// - rankSevaks puts an exact alias match first, so "vp 10" shows VP 10 above VP 100-109.

export interface SearchableSevak {
  full_name: string;
  username?: string | null;
  alias?: string | null;
  mobile?: string | null;
}

export const squash = (s: string | null | undefined) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export function matchesSevak(s: SearchableSevak, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const qs = squash(q);
  const name = s.full_name.toLowerCase();
  if (name.includes(q)) return true;
  const words = q.split(/\s+/).map(squash).filter(Boolean);
  if (words.length > 1 && words.every(w => squash(name).includes(w))) return true;
  if (qs && (squash(name).includes(qs) || squash(s.username).includes(qs) || squash(s.alias).includes(qs))) return true;
  return /^[\d\s+-]+$/.test(q) && !!s.mobile && s.mobile.includes(q.replace(/\D/g, ''));
}

/** Filters, then lists exact alias matches first (keeps the incoming order otherwise). */
export function searchSevaks<T extends SearchableSevak>(list: T[], query: string): T[] {
  if (!query.trim()) return list;
  const qs = squash(query);
  return list
    .filter(s => matchesSevak(s, query))
    .sort((a, b) => Number(squash(b.alias) === qs) - Number(squash(a.alias) === qs));
}
