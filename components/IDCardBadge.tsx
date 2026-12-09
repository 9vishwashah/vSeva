import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, Loader2, Printer, Share2 } from 'lucide-react';
import { UserProfile, UserRole } from '../types';
import { dataService } from '../services/dataService';
import { BRAND } from '@brand';
import { saveImage, shareImage, canShareFiles } from '../services/shareImage';
import { ID_THEMES, ID_W, ID_H, IdThemeId, IdCardAssets, idCardBlob, loadIdCardAssets, renderIdCard, themeById } from '../services/idCard';

interface IDCardBadgeProps {
  user: UserProfile;
  orgName: string;
  orgCity?: string | null;
}

// The Vihar Seva ID card: drawn on a canvas (services/idCard.ts), so the picture on screen is exactly the saved PNG
// and the printout. Five themes; the choice is remembered on this device.
const THEME_KEY = 'idCardTheme';

// Where the QR leads: the public verification page on the brand's website. Inside the Android app the page's own
// address is the app's internal https://localhost, and in local testing it is localhost: use the website then.
const verifyUrl = (username: string) => {
  const origin = window.location.origin;
  const native = !!(globalThis as any).Capacitor?.isNativePlatform?.();
  const base = native || /\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? (BRAND.siteUrl || origin) : origin;
  return `${base.replace(/\/+$/, '')}/verify/${encodeURIComponent(username)}`;
};

const IDCardBadge: React.FC<IDCardBadgeProps> = ({ user, orgName, orgCity }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [theme, setTheme] = useState<IdThemeId>(() => {
    try { return themeById(localStorage.getItem(THEME_KEY)).id; } catch { return 'saffron'; }
  });
  const [assets, setAssets] = useState<IdCardAssets | null>(null);
  const [busy, setBusy] = useState<'save' | 'share' | null>(null);
  const url = useMemo(() => verifyUrl(user.username), [user.username]);

  // The group's name and city: as passed in, else looked up from the Sevak's public profile (always has them), so
  // the card never shows an internal ID or just the brand name.
  const isId = (v?: string | null) => !v || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(v);
  const [lookedUp, setLookedUp] = useState<{ name?: string; city?: string } | null>(null);
  useEffect(() => {
    if (!isId(orgName) || !user.username) return;
    let alive = true;
    dataService.getPublicProfile(user.username)
      .then((p: any) => { if (alive && p?.org_name) setLookedUp({ name: p.org_name, city: p.org_city || undefined }); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [orgName, user.username]);
  const groupName = !isId(orgName) ? orgName : lookedUp?.name || BRAND.name;
  const groupCity = orgCity || lookedUp?.city || null;

  useEffect(() => {
    let alive = true;
    loadIdCardAssets(BRAND.logo, user.avatar_url, url).then(a => { if (alive) setAssets(a); });
    return () => { alive = false; };
  }, [user.avatar_url, url]);

  const data = useMemo(() => ({
    fullName: user.full_name || 'Sevak',
    role: (user.role === UserRole.ORG_ADMIN ? 'Captain' : 'Sevak') as 'Sevak' | 'Captain',
    gender: user.gender || null,
    bloodGroup: user.blood_group || null,
    groupName,
    city: groupCity,
    idText: user.username,
    verifyUrl: url,
    host: BRAND.host || window.location.host,
    brandName: BRAND.name,
  }), [user, groupName, groupCity, url]);

  useEffect(() => {
    if (assets && canvasRef.current) renderIdCard(canvasRef.current, data, assets, themeById(theme));
  }, [assets, data, theme]);

  const pick = (id: IdThemeId) => {
    setTheme(id);
    try { localStorage.setItem(THEME_KEY, id); } catch { /* optional */ }
  };

  const fileName = () => `${BRAND.shortName}_ID_${(user.full_name || 'Sevak').trim().replace(/\s+/g, '_')}.png`;

  const save = async () => {
    if (!canvasRef.current || !assets) return;
    setBusy('save');
    try {
      await saveImage(await idCardBlob(canvasRef.current), fileName());
    } catch (err) {
      console.error('Could not save the ID card', err);
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    if (!canvasRef.current || !assets) return;
    setBusy('share');
    try {
      await shareImage(await idCardBlob(canvasRef.current), fileName(), { title: `${BRAND.name} ID card`, text: `My ${BRAND.name} Vihar Seva ID card. Verify: ${url}` });
    } catch (err) {
      console.error('Could not share the ID card', err);
    } finally {
      setBusy(null);
    }
  };

  // Print: the card's PNG alone on the page, at real ID-card size (54 x 85.6 mm)
  const print = async () => {
    if (!canvasRef.current) return;
    const src = canvasRef.current.toDataURL('image/png');
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<!doctype html><title>${BRAND.shortName} ID card</title><style>@page{size:A4;margin:15mm}body{margin:0}img{width:53.98mm;height:85.6mm;border-radius:3mm}</style><img src="${src}" onload="setTimeout(()=>{print();},150)">`);
    w.document.close();
  };

  return (
    <div className="flex w-full flex-col items-center gap-5">
      {/* the card, shown at phone size; the canvas itself is 1080 x 1712 */}
      <div className="relative w-[min(300px,78vw)]" style={{ aspectRatio: `${ID_W} / ${ID_H}` }}>
        <canvas
          ref={canvasRef}
          width={ID_W}
          height={ID_H}
          aria-label={`${BRAND.name} ID card for ${user.full_name}`}
          role="img"
          className={`h-full w-full rounded-[18px] shadow-[0_24px_60px_-24px_rgba(29,29,27,0.45)] transition-opacity ${assets ? 'opacity-100' : 'opacity-0'}`}
        />
        {!assets && (
          <div className="absolute inset-0 flex items-center justify-center rounded-[18px] bg-sunken/60">
            <Loader2 className="animate-spin text-ink-3" size={28} />
          </div>
        )}
      </div>

      {/* theme picker */}
      <div className="w-full max-w-sm">
        <p className="mb-2 text-center text-[12px] font-semibold uppercase tracking-[0.12em] text-ink-3">Card theme</p>
        <div role="radiogroup" aria-label="ID card theme" className="flex flex-wrap justify-center gap-2">
          {ID_THEMES.map(t => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={theme === t.id}
              onClick={() => pick(t.id)}
              className={`inline-flex h-10 items-center gap-2 rounded-full pl-1.5 pr-3.5 text-[13px] font-semibold transition ${theme === t.id ? 'bg-ink text-white' : 'bg-surface text-ink ring-1 ring-inset ring-line hover:bg-sunken/60'}`}
            >
              <span className="relative flex h-7 w-7 items-center justify-center overflow-hidden rounded-full ring-1 ring-black/10" style={{ background: `linear-gradient(135deg, ${t.swatch[0]} 50%, ${t.swatch[1]} 50%)` }}>
                {theme === t.id && <Check size={14} className="text-white drop-shadow" strokeWidth={3} />}
              </span>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* actions */}
      <div className="flex w-full max-w-sm flex-wrap justify-center gap-2 print:hidden">
        <button
          type="button"
          onClick={save}
          disabled={!assets || !!busy}
          className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-brand px-5 text-[15px] font-bold text-ink hover:bg-brand-600 active:scale-[0.98] disabled:opacity-60"
        >
          {busy === 'save' ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />} Save image
        </button>
        {canShareFiles() && (
          <button
            type="button"
            onClick={share}
            disabled={!assets || !!busy}
            className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[15px] font-bold text-white hover:bg-ink/90 active:scale-[0.98] disabled:opacity-60"
          >
            {busy === 'share' ? <Loader2 size={18} className="animate-spin" /> : <Share2 size={18} />} Share
          </button>
        )}
        <button
          type="button"
          onClick={print}
          disabled={!assets}
          className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-surface px-5 text-[15px] font-bold text-ink ring-1 ring-inset ring-line hover:bg-sunken/60 disabled:opacity-60"
        >
          <Printer size={18} /> Print
        </button>
      </div>
      <p className="max-w-sm text-center text-[12px] text-ink-3">
        Anyone who scans the QR sees your verified profile: name, group, blood group and emergency contact.
      </p>
    </div>
  );
};

export default IDCardBadge;
