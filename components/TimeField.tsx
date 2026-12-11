import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock } from 'lucide-react';

// A time field that always shows its time ("6:00 AM"). It replaces <input type="time">: Android's own picker has a
// Clear button, and a cleared box there is simply blank, with nothing to say a time is still needed. Tapping opens a
// sheet in the app's theme (like ThemedSelect); the value stays the usual 24-hour "HH:MM".

interface Props {
  value: string;
  onChange: (hhmm: string) => void;
  /** title at the top of the sheet */
  title: string;
  /** the closed field's look, so it matches the inputs beside it */
  className: string;
}

const HOURS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
const two = (n: number) => String(n).padStart(2, '0');
const parse = (v: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(v || '');
  const h = m ? Math.min(23, Number(m[1])) : 6;
  return { hour: h % 12 || 12, minute: m ? Math.min(59, Number(m[2])) : 0, pm: h >= 12 };
};
type Parts = ReturnType<typeof parse>;
const toValue = (p: Parts) => `${two((p.hour % 12) + (p.pm ? 12 : 0))}:${two(p.minute)}`;
const toLabel = (p: Parts) => `${p.hour}:${two(p.minute)} ${p.pm ? 'PM' : 'AM'}`;

const TimeField: React.FC<Props> = ({ value, onChange, title, className }) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Parts>(() => parse(value));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // a saved time such as 6:37 keeps its own button among the five-minute steps
  const minutes = MINUTES.includes(draft.minute) ? MINUTES : [...MINUTES, draft.minute].sort((a, b) => a - b);
  const cell = (on: boolean) => `num h-11 rounded-2xl text-[16px] font-semibold transition-colors active:scale-95 ${on ? 'bg-brand text-ink' : 'bg-white text-ink ring-1 ring-inset ring-line'}`;

  return (
    <>
      <button
        type="button"
        onClick={() => { setDraft(parse(value)); setOpen(true); }}
        aria-haspopup="dialog"
        aria-label={`${title}: ${value ? toLabel(parse(value)) : 'not set'}`}
        className={`${className} flex items-center justify-between gap-2 text-left`}
      >
        <span className={`num truncate ${value ? '' : 'text-ink-3/70'}`}>{value ? toLabel(parse(value)) : 'Select time'}</span>
        <Clock size={18} className="shrink-0 text-ink-3" aria-hidden="true" />
      </button>
      {open && createPortal(
        // z-[150]: above the pop-ups it opens from, below toasts (same as ThemedSelect)
        <div className="fixed inset-0 z-[150] flex items-end justify-center sm:items-center" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-ink/45 app-modal-backdrop" />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={e => e.stopPropagation()}
            className="relative max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-sheet bg-surface p-4 shadow-sheet app-sheet-up sm:rounded-[28px]"
            style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 16px)', overscrollBehavior: 'contain' }}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line sm:hidden" />
            <div className="flex items-center justify-between gap-3 px-1 pb-3">
              <p className="display m-0 text-[1.6rem] font-bold text-ink">{title}</p>
              <p className="num m-0 text-[1.4rem] font-bold text-ink" aria-live="polite">{toLabel(draft)}</p>
            </div>

            <div className="flex gap-1 rounded-full bg-sunken p-1" role="radiogroup" aria-label="AM or PM">
              {[false, true].map(pm => (
                <button key={String(pm)} type="button" role="radio" aria-checked={draft.pm === pm} onClick={() => setDraft(d => ({ ...d, pm }))}
                  className={`h-10 flex-1 rounded-full text-[15px] font-semibold transition-colors ${draft.pm === pm ? 'bg-brand text-ink' : 'text-ink-2'}`}>{pm ? 'PM' : 'AM'}</button>
              ))}
            </div>

            <p className="m-0 mt-4 px-1 text-[13px] font-semibold text-ink-2">Hour</p>
            <div className="mt-1.5 grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Hour">
              {HOURS.map(h => <button key={h} type="button" role="radio" aria-checked={draft.hour === h} onClick={() => setDraft(d => ({ ...d, hour: h }))} className={cell(draft.hour === h)}>{h}</button>)}
            </div>

            <p className="m-0 mt-4 px-1 text-[13px] font-semibold text-ink-2">Minutes</p>
            <div className="mt-1.5 grid grid-cols-6 gap-1.5" role="radiogroup" aria-label="Minutes">
              {minutes.map(m => <button key={m} type="button" role="radio" aria-checked={draft.minute === m} onClick={() => setDraft(d => ({ ...d, minute: m }))} className={cell(draft.minute === m)}>{two(m)}</button>)}
            </div>

            <div className="mt-5 flex gap-2">
              <button type="button" onClick={() => setOpen(false)} className="h-12 flex-1 rounded-full bg-surface text-[15px] font-semibold text-ink ring-1 ring-inset ring-line">Cancel</button>
              <button type="button" onClick={() => { onChange(toValue(draft)); setOpen(false); }} className="h-12 flex-[1.4] rounded-full bg-brand text-[15px] font-semibold text-ink hover:bg-brand-600">Set {toLabel(draft)}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default TimeField;
