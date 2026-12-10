import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Printer, Share2 } from 'lucide-react';
import { UserProfile, UserRole } from '../types';
import { dataService } from '../services/dataService';
import { BRAND } from '@brand';
import { saveImage, shareImage, canShareFiles } from '../services/shareImage';
import { ID_W, ID_H, IdThemeId, IdCardAssets, idCardBlob, loadIdCardAssets, renderIdCard, themeById } from '../services/idCard';

interface IDCardBadgeProps {
  user: UserProfile;
  orgName: string;
  orgCity?: string | null;
  orgTown?: string | null;
  orgPincode?: string | null;
}

// The Vihar Seva ID card: drawn on a canvas (services/idCard.ts), so the picture on screen is exactly the saved PNG
// and the printout. One look for everyone: the Saffron theme.
const CARD_THEME: IdThemeId = 'saffron';

// Where the QR leads: the public verification page on the brand's website. Inside the Android app the page's own
// address is the app's internal https://localhost, and in local testing it is localhost: use the website then.
const verifyUrl = (username: string) => {
  const origin = window.location.origin;
  const native = !!(globalThis as any).Capacitor?.isNativePlatform?.();
  const base = native || /\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ? (BRAND.siteUrl || origin) : origin;
  return `${base.replace(/\/+$/, '')}/verify/${encodeURIComponent(username)}`;
};

const IDCardBadge: React.FC<IDCardBadgeProps> = ({ user, orgName, orgCity, orgTown, orgPincode }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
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
  // "Town, City" (each once; the looked-up profile only knows one of them)
  const groupPlace = [
    Array.from(new Set([orgTown, orgCity || lookedUp?.city].map(v => (v || '').trim()).filter(Boolean))).join(', '),
    (orgPincode || '').trim(),
  ].filter(Boolean).join(' ') || null;
  // When this copy of the card was made (printed small on it), so an old printout can be told from a new one
  const [generatedAt, setGeneratedAt] = useState(() => new Date());
  useEffect(() => { setGeneratedAt(new Date()); }, [user.id, groupName, groupPlace, user.full_name, user.mobile, user.avatar_url]);

  useEffect(() => {
    let alive = true;
    loadIdCardAssets(BRAND.logo, user.avatar_url, url, BRAND.designerLogo).then(a => { if (alive) setAssets(a); });
    return () => { alive = false; };
  }, [user.avatar_url, url]);

  const data = useMemo(() => ({
    fullName: user.full_name || 'Sevak',
    role: (user.role === UserRole.ORG_ADMIN ? 'Captain' : 'Sevak') as 'Sevak' | 'Captain',
    groupName,
    city: groupPlace,
    mobile: user.mobile || null,
    generatedAt,
    layout: (BRAND.id === 'vseva' ? 'side' : 'centre') as 'side' | 'centre',
    idText: user.username,
    verifyUrl: url,
    host: BRAND.host || window.location.host,
    brandName: BRAND.name,
  }), [user, groupName, groupPlace, url, generatedAt]);

  useEffect(() => {
    if (assets && canvasRef.current) renderIdCard(canvasRef.current, data, assets, themeById(CARD_THEME));
  }, [assets, data]);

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
        Anyone who scans the QR sees the name, mobile and group, with the Captain and emergency contacts.
      </p>
    </div>
  );
};

export default IDCardBadge;
