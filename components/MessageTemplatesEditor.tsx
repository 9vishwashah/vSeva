import React, { useEffect, useRef, useState } from 'react';
import { Loader2, MessageCircle, X } from 'lucide-react';
import { BRAND } from '@brand';
import { dataService } from '../services/dataService';
import { useToast } from '../context/ToastContext';
import { MESSAGE_TEMPLATES, TEMPLATE_MAX, fillTemplate, setSavedTemplates, useMessageTemplates, type TemplateKey } from '../services/messageTemplates';
import Modal from './Modal';

// Super Admin → "Edit WhatsApp messages": pick a message, change its wording, save it for this app (vSeva or SSG).
// Platform owner only; the server checks that again (netlify/functions/super-admin.js 'save_template').
const MessageTemplatesEditor: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { showToast } = useToast();
  const saved = useMessageTemplates(false); // the dashboard request brings the saved wording
  const [key, setKey] = useState<TemplateKey>(MESSAGE_TEMPLATES[0].key);
  // Unsaved text per message, so switching to another message and back loses nothing
  const [drafts, setDrafts] = useState<Partial<Record<TemplateKey, string>>>({});
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (open) setDrafts({}); }, [open]);

  const template = MESSAGE_TEMPLATES.find(t => t.key === key)!;
  const current = (k: TemplateKey) => saved[k] || MESSAGE_TEMPLATES.find(t => t.key === k)!.text;
  const draft = drafts[key] ?? current(key);
  const text = draft.trim();
  const unsaved = (k: TemplateKey) => drafts[k] !== undefined && drafts[k]!.trim() !== current(k).trim();
  const anyUnsaved = MESSAGE_TEMPLATES.some(t => unsaved(t.key));
  const tooLong = draft.length > TEMPLATE_MAX;
  const missing = text ? template.fields.filter(f => f.must && !text.includes(`{${f.token}}`)) : [];
  const setDraft = (v: string) => setDrafts(d => ({ ...d, [key]: v }));

  const insert = (token: string) => {
    const el = boxRef.current;
    const from = el?.selectionStart ?? draft.length, to = el?.selectionEnd ?? draft.length;
    setDraft(`${draft.slice(0, from)}{${token}}${draft.slice(to)}`);
    const at = from + token.length + 2;
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at, at); });
  };

  const close = () => {
    if (busy) return;
    if (anyUnsaved && !window.confirm('Close without saving your changes?')) return;
    onClose();
  };

  const save = async () => {
    setBusy(true);
    try {
      // the built-in wording is stored as "nothing", so later improvements to it still arrive
      setSavedTemplates(await dataService.saveMessageTemplate(key, text === template.text ? '' : text));
      setDrafts(d => { const { [key]: _done, ...rest } = d; return rest; });
      showToast(`${template.label} message saved`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not save the message', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={close} maxWidth="max-w-4xl" closeOnBackdrop={!busy && !anyUnsaved}>
      <div className="flex items-start justify-between gap-3 p-5 pb-3">
        <div className="min-w-0">
          <h2 className="display m-0 flex items-center gap-2 text-[1.5rem] font-extrabold text-ink"><MessageCircle size={20} className="shrink-0 text-[#128C4B]" aria-hidden="true" /> WhatsApp messages</h2>
          <p className="m-0 mt-0.5 text-[13px] text-ink-2">For {BRAND.name} only. Everyone can still change the text in WhatsApp before sending.</p>
        </div>
        <button type="button" onClick={close} disabled={busy} aria-label="Close" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sunken text-ink hover:bg-line"><X size={18} /></button>
      </div>

      <div className="max-h-[66vh] overflow-y-auto px-5 pb-4">
        <div role="tablist" aria-label="Message" className="flex flex-wrap gap-1.5">
          {MESSAGE_TEMPLATES.map(t => {
            const on = t.key === key;
            return (
              <button key={t.key} type="button" role="tab" aria-selected={on} disabled={busy} onClick={() => setKey(t.key)}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${on ? 'bg-ink text-surface' : 'bg-surface text-ink ring-1 ring-inset ring-line hover:bg-sunken/60'}`}>
                {t.label}
                {unsaved(t.key)
                  ? <span className="rounded-full bg-block-mustard px-1.5 text-[11px] font-bold text-ink">Not saved</span>
                  : saved[t.key] && <span className={`rounded-full px-1.5 text-[11px] font-bold ${on ? 'bg-white/20' : 'bg-sunken text-ink-2'}`}>Edited</span>}
              </button>
            );
          })}
        </div>
        <p className="m-0 mt-2.5 text-[13px] text-ink-2">{template.who}</p>

        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor="message-template" className="text-[13px] font-semibold text-ink">Your message</label>
            <textarea
              key={key} /* a new box per message, so it starts at the top */
              id="message-template"
              ref={boxRef}
              value={draft}
              onChange={e => setDraft(e.target.value)}
              rows={13}
              aria-describedby="message-template-count"
              className="mt-1.5 block w-full resize-y rounded-2xl bg-white p-3.5 text-[14px] leading-relaxed text-ink outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-ink"
            />
            <p id="message-template-count" className={`num m-0 mt-1 text-right text-[12px] ${tooLong ? 'font-semibold text-err' : 'text-ink-2'}`}>{draft.length}/{TEMPLATE_MAX}</p>
            <p className="m-0 mt-1 text-[12px] font-semibold text-ink-2">Add a detail (filled in when it is sent)</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {template.fields.map(f => (
                <button key={f.token} type="button" onClick={() => insert(f.token)} className="inline-flex h-8 items-center rounded-full bg-surface px-3 text-[12.5px] font-semibold text-ink ring-1 ring-inset ring-line hover:bg-sunken/60">+ {f.label}</button>
              ))}
            </div>
          </div>

          <div className="min-w-0">
            <p className="m-0 text-[13px] font-semibold text-ink">Preview with sample details</p>
            <div className="mt-1.5 rounded-2xl bg-[#E7DED2] p-3.5">
              <p data-testid="template-preview" className="m-0 whitespace-pre-wrap rounded-xl rounded-tr-sm bg-[#D9FDD3] p-3 text-[13.5px] leading-relaxed text-ink [overflow-wrap:anywhere]">
                {/* *words* are bold in WhatsApp */}
                {fillTemplate(text, Object.fromEntries(template.fields.map(f => [f.token, f.sample]))).split(/(\*[^*\n]+\*)/g).map((part, i) =>
                  /^\*[^*\n]+\*$/.test(part) ? <b key={i}>{part.slice(1, -1)}</b> : <React.Fragment key={i}>{part}</React.Fragment>)}
              </p>
            </div>
            {missing.length > 0 && (
              <p role="alert" className="m-0 mt-2 text-[13px] font-semibold text-err">Missing: {missing.map(f => f.label).join(' and ')}. Without it the person can't use this message.</p>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-line p-4">
        <button type="button" onClick={() => setDraft(template.text)} disabled={busy || text === template.text} className="h-11 w-full rounded-full px-3 text-[14px] font-semibold text-brand-700 hover:underline disabled:opacity-40 sm:w-auto">Use original wording</button>
        <button type="button" onClick={close} disabled={busy} className="h-11 flex-1 rounded-full bg-surface px-5 text-[14px] font-semibold text-ink ring-1 ring-inset ring-line hover:bg-sunken/60 disabled:opacity-60 sm:ml-auto sm:flex-none">Close</button>
        <button type="button" onClick={save} disabled={busy || !unsaved(key) || !text || tooLong || missing.length > 0} className="inline-flex h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-brand px-6 text-[14px] font-semibold text-ink hover:bg-brand-600 disabled:opacity-50 sm:flex-none">
          {busy && <Loader2 size={15} className="animate-spin" />} Save message
        </button>
      </div>
    </Modal>
  );
};

export default MessageTemplatesEditor;
