// The Vihar Seva ID card, drawn straight onto a canvas (components/IDCardBadge.tsx shows it and saves it as a PNG).
//
// It used to be HTML captured with html2canvas, which shifts text down in some browsers and in the Android app:
// the name ended up on top of the SEVAK / MALE chips. Drawing it ourselves gives the same picture everywhere: on
// screen, in the saved PNG and on paper. Every text is measured, so long names and group names shrink, then wrap,
// then end in "…" rather than overlap.
//
// Size: a CR80 card (54 x 85.6 mm, portrait) at 1080 x 1712 px, about 500 dpi, so it also prints sharp.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';

export const ID_W = 1080;
export const ID_H = 1712;

export type IdThemeId = 'saffron' | 'night' | 'tea' | 'paper' | 'lavender';

export interface IdTheme {
  id: IdThemeId;
  label: string;
  swatch: [string, string];      // the picker's two-colour dot
  band: [string, string];        // header gradient (top-left -> bottom-right)
  bandInk: string;               // text on the header
  pattern: 'rings' | 'stripes' | 'dots' | 'none' | 'waves';
  body: string;                  // card background below the header
  ink: string;                   // name
  ink2: string;                  // group, labels
  accent: string;                // photo ring, chip text, footer
  chipBg: string;
  chipLine: string;
  qrTile: string;                // the QR's own background (always light, so every phone can scan it)
  footer: string;                // bottom strip
  footerInk: string;
}

export const ID_THEMES: IdTheme[] = [
  {
    id: 'saffron', label: 'Saffron', swatch: ['#E8730C', '#FBFAF7'],
    band: ['#F59A3A', '#CF6409'], bandInk: '#FFFFFF', pattern: 'rings',
    body: '#FFFFFF', ink: '#1D1D1B', ink2: '#57534B', accent: '#CF6409',
    chipBg: '#FFF4EA', chipLine: '#F8C49A', qrTile: '#FFFFFF', footer: '#1D1D1B', footerInk: '#FBFAF7',
  },
  {
    id: 'night', label: 'Night', swatch: ['#1D1D1B', '#E8730C'],
    band: ['#2A2622', '#141312'], bandInk: '#FBFAF7', pattern: 'stripes',
    body: '#1D1D1B', ink: '#FBFAF7', ink2: '#C9C2B6', accent: '#F08A24',
    chipBg: '#2C2925', chipLine: '#4A453E', qrTile: '#FBFAF7', footer: '#E8730C', footerInk: '#1D1D1B',
  },
  {
    id: 'tea', label: 'Tea', swatch: ['#245E55', '#EAC119'],
    band: ['#2E7368', '#1B4A43'], bandInk: '#FBFAF7', pattern: 'waves',
    body: '#F2EEE7', ink: '#1D1D1B', ink2: '#4F5A56', accent: '#245E55',
    chipBg: '#E1ECE9', chipLine: '#B9D3CD', qrTile: '#FFFFFF', footer: '#EAC119', footerInk: '#1D1D1B',
  },
  {
    id: 'paper', label: 'Paper', swatch: ['#F2EEE7', '#1D1D1B'],
    band: ['#F2EEE7', '#E9E3D8'], bandInk: '#1D1D1B', pattern: 'dots',
    body: '#FBFAF7', ink: '#1D1D1B', ink2: '#6F6A60', accent: '#E8730C',
    chipBg: '#FFFFFF', chipLine: '#DDD5C7', qrTile: '#FFFFFF', footer: '#F2EEE7', footerInk: '#57534B',
  },
  {
    id: 'lavender', label: 'Lavender', swatch: ['#808BC5', '#EAA7C7'],
    band: ['#959FD3', '#6A74B3'], bandInk: '#FFFFFF', pattern: 'rings',
    body: '#FFFFFF', ink: '#1D1D1B', ink2: '#57534B', accent: '#5A64A8',
    chipBg: '#EEF0FA', chipLine: '#C9CEEC', qrTile: '#FFFFFF', footer: '#2E3260', footerInk: '#FFFFFF',
  },
];
export const themeById = (id: string | null | undefined) => ID_THEMES.find(t => t.id === id) || ID_THEMES[0];

export interface IdCardData {
  fullName: string;
  role: 'Sevak' | 'Captain';
  gender?: string | null;
  bloodGroup?: string | null;
  groupName: string;
  city?: string | null;     // the group's place line: "Town, City"
  mobile?: string | null;   // the Sevak's mobile, printed under the name
  generatedAt?: Date;       // printed at the bottom: when this copy was made
  // 'side' (vSeva): logo with the brand name under it on the left of the header, the photo on its right.
  // Default: logo + brand name + "VIHAR SEVA ID CARD" in a row, the photo centred over the header's edge.
  layout?: 'side' | 'centre';
  idText: string;          // printed small at the bottom (the username)
  verifyUrl: string;       // what the QR opens
  host: string;            // e.g. vseva.vjas.in
  brandName: string;       // vSeva / Shraman Seva Group
}

export interface IdCardAssets {
  logo: HTMLImageElement | null;
  photo: HTMLImageElement | null;
  qr: HTMLImageElement | null;
  mark?: HTMLImageElement | null; // maker's logo for the footer (vSeva: VJAS); without it the footer shows the host
}

const FONT = 'Manrope, "Noto Sans Gujarati", "Noto Sans Devanagari", Roboto, "Segoe UI", system-ui, sans-serif';
const DISPLAY = '"Bricolage Grotesque", Manrope, "Noto Sans Gujarati", "Noto Sans Devanagari", system-ui, sans-serif';
const font = (w: number, px: number, family = FONT) => `${w} ${Math.round(px)}px ${family}`;
type Ctx = CanvasRenderingContext2D;

function loadImage(src: string, crossOrigin = false, timeoutMs = 8000): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => { window.clearTimeout(timer); resolve(img); };
    img.onerror = () => { window.clearTimeout(timer); resolve(null); };
    img.src = src;
  });
}

// A photo from another server can only be drawn if that server allows it; otherwise the PNG could not be saved.
function canExport(img: HTMLImageElement): boolean {
  try {
    const c = document.createElement('canvas');
    c.width = 2; c.height = 2;
    const ctx = c.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, 2, 2);
    ctx.getImageData(0, 0, 1, 1);
    return true;
  } catch {
    return false;
  }
}

async function waitForFonts() {
  if (!document.fonts?.load) return;
  const loads = [
    ...[800, 700, 600].map(w => document.fonts.load(`${w} 64px Manrope`)),
    document.fonts.load('800 64px "Bricolage Grotesque"'),
  ].map(p => p.catch(() => []));
  await Promise.race([Promise.all(loads), new Promise(r => window.setTimeout(r, 2500))]);
}

export async function loadIdCardAssets(logoUrl: string, photoUrl: string | null | undefined, verifyUrl: string, markUrl?: string | null): Promise<IdCardAssets> {
  // the QR as crisp vector art (same encoder as the old card), drawn as an image
  let qrSvg = renderToStaticMarkup(createElement(QRCodeSVG, { value: verifyUrl, size: 512, level: 'M', marginSize: 0, bgColor: '#FFFFFF', fgColor: '#1D1D1B' }));
  // an SVG loaded as an image needs its namespace, which React leaves out
  if (!/xmlns=/.test(qrSvg)) qrSvg = qrSvg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const [logo, photo, qr, mark] = await Promise.all([
    loadImage(logoUrl),
    photoUrl ? loadImage(photoUrl, true) : Promise.resolve(null),
    loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`),
    markUrl ? loadImage(markUrl) : Promise.resolve(null),
    waitForFonts(),
  ]);
  return { logo, photo: photo && canExport(photo) ? photo : null, qr, mark };
}

// ------------------------------------------------------------------------------------------------ drawing helpers

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function ellipsize(ctx: Ctx, text: string, maxW: number) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function wrap(ctx: Ctx, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(test).width <= maxW) line = test;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) lines.splice(maxLines - 1, lines.length, lines.slice(maxLines - 1).join(' '));
  return lines.map(l => ellipsize(ctx, l, maxW));
}

// The largest size (from start down to min) at which the text fits in maxLines lines
function fitLines(ctx: Ctx, text: string, weight: number, family: string, start: number, min: number, maxW: number, maxLines: number) {
  for (let px = start; px >= min; px -= 2) {
    ctx.font = font(weight, px, family);
    const words = text.split(/\s+/).filter(Boolean);
    const lines = wrap(ctx, text, maxW, 99);
    if (lines.length <= maxLines && words.every(w => ctx.measureText(w).width <= maxW)) return { px, lines };
  }
  ctx.font = font(weight, min, family);
  return { px: min, lines: wrap(ctx, text, maxW, maxLines) };
}

function spaced(ctx: Ctx, text: string, x: number, y: number, spacing: number, align: 'center' | 'left' = 'center') {
  const chars = [...text];
  const w = chars.reduce((s, ch) => s + ctx.measureText(ch).width, 0) + spacing * Math.max(0, chars.length - 1);
  let cx = align === 'center' ? x - w / 2 : x;
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  for (const ch of chars) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + spacing; }
  ctx.textAlign = prev;
  return w;
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => [...w][0]).join('').toUpperCase() || '?';
}

function pattern(ctx: Ctx, t: IdTheme, h: number) {
  ctx.save();
  ctx.beginPath(); ctx.rect(0, 0, ID_W, h); ctx.clip();
  const light = t.bandInk === '#FFFFFF' || t.bandInk === '#FBFAF7';
  const line = light ? 'rgba(255,255,255,0.13)' : 'rgba(29,29,27,0.07)';
  ctx.strokeStyle = line; ctx.fillStyle = line;
  if (t.pattern === 'rings') {
    ctx.lineWidth = 3;
    for (let r = 120; r < 900; r += 70) { ctx.beginPath(); ctx.arc(ID_W + 40, -60, r, 0, Math.PI * 2); ctx.stroke(); }
  } else if (t.pattern === 'stripes') {
    ctx.lineWidth = 22;
    for (let x = -h; x < ID_W + h; x += 70) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + h, 0); ctx.stroke(); }
    ctx.fillStyle = t.accent; ctx.fillRect(0, h - 14, ID_W, 14);
  } else if (t.pattern === 'dots') {
    for (let y = 30; y < h; y += 44) for (let x = 30 + ((y / 44) % 2) * 22; x < ID_W; x += 44) { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); }
  } else if (t.pattern === 'waves') {
    ctx.lineWidth = 4;
    for (let y = 40; y < h + 60; y += 46) {
      ctx.beginPath();
      for (let x = 0; x <= ID_W; x += 12) ctx.lineTo(x, y + Math.sin(x / 70) * 14);
      ctx.stroke();
    }
  }
  ctx.restore();
}

// The logo art has transparent padding: crop to what is visible so it sizes by what you see.
function visibleBounds(img: HTMLImageElement) {
  const w = img.naturalWidth, h = img.naturalHeight;
  try {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); if (!g) throw new Error();
    g.drawImage(img, 0, 0);
    const { data } = g.getImageData(0, 0, w, h);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 12) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return x1 < 0 ? { sx: 0, sy: 0, sw: w, sh: h } : { sx: x0, sy: y0, sw: x1 - x0 + 1, sh: y1 - y0 + 1 };
  } catch { return { sx: 0, sy: 0, sw: w, sh: h }; }
}

function chip(ctx: Ctx, text: string, x: number, y: number, t: IdTheme, opts: { bg?: string; ink?: string; line?: string } = {}) {
  ctx.font = font(800, 30);
  const w = [...text].reduce((s, ch) => s + ctx.measureText(ch).width, 0) + 3 * Math.max(0, [...text].length - 1) + 56;
  roundRect(ctx, x, y, w, 64, 32);
  ctx.fillStyle = opts.bg || t.chipBg; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = opts.line || t.chipLine; ctx.stroke();
  ctx.fillStyle = opts.ink || t.accent;
  ctx.textBaseline = 'middle';
  spaced(ctx, text, x + 28, y + 33, 3, 'left');
  ctx.textBaseline = 'alphabetic';
  return w;
}

// ------------------------------------------------------------------------------------------------ the card

export function renderIdCard(canvas: HTMLCanvasElement, d: IdCardData, a: IdCardAssets, t: IdTheme) {
  canvas.width = ID_W; canvas.height = ID_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const R = 64; // corner radius
  ctx.clearRect(0, 0, ID_W, ID_H);
  ctx.save();
  roundRect(ctx, 0, 0, ID_W, ID_H, R); ctx.clip();

  const side = d.layout === 'side';
  // body + header band
  ctx.fillStyle = t.body; ctx.fillRect(0, 0, ID_W, ID_H);
  const BAND = side ? 400 : 440;
  const g = ctx.createLinearGradient(0, 0, ID_W, BAND);
  g.addColorStop(0, t.band[0]); g.addColorStop(1, t.band[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, ID_W, BAND);
  pattern(ctx, t, BAND);

  const drawPhoto = (cxp: number, cyp: number, PH: number) => {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.18)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10;
    ctx.beginPath(); ctx.arc(cxp, cyp, PH / 2 + 14, 0, Math.PI * 2); ctx.fillStyle = t.body; ctx.fill();
    ctx.restore();
    ctx.beginPath(); ctx.arc(cxp, cyp, PH / 2 + 8, 0, Math.PI * 2); ctx.fillStyle = t.accent; ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.arc(cxp, cyp, PH / 2 - 2, 0, Math.PI * 2); ctx.clip();
    const px = cxp - PH / 2, py = cyp - PH / 2;
    if (a.photo) {
      const k = Math.max(PH / a.photo.naturalWidth, PH / a.photo.naturalHeight);
      const w = a.photo.naturalWidth * k, h = a.photo.naturalHeight * k;
      ctx.drawImage(a.photo, px + (PH - w) / 2, py + (PH - h) / 2, w, h);
    } else {
      ctx.fillStyle = t.chipBg; ctx.fillRect(px, py, PH, PH);
      ctx.fillStyle = t.accent; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = font(800, PH * 0.39, DISPLAY);
      ctx.fillText(initials(d.fullName), cxp, cyp + 6);
      ctx.textBaseline = 'alphabetic';
    }
    ctx.restore();
  };

  const drawLogoTile = (x: number, y0: number, tile: number) => {
    roundRect(ctx, x, y0, tile, tile, tile * 0.27);
    ctx.fillStyle = '#FFFFFF'; ctx.fill();
    if (t.id === 'paper') { ctx.lineWidth = 3; ctx.strokeStyle = '#DDD5C7'; ctx.stroke(); }
    if (a.logo) {
      const b = visibleBounds(a.logo);
      const k = Math.min((tile - 26) / b.sw, (tile - 26) / b.sh);
      ctx.drawImage(a.logo, b.sx, b.sy, b.sw, b.sh, x + (tile - b.sw * k) / 2, y0 + (tile - b.sh * k) / 2, b.sw * k, b.sh * k);
    }
  };

  let y: number;
  if (side) {
    // left: logo tile, the brand name under it; right: the photo
    const tile = 170, lx = 80, ly = 70;
    drawLogoTile(lx, ly, tile);
    ctx.fillStyle = t.bandInk; ctx.textAlign = 'center';
    const brand = fitLines(ctx, d.brandName, 800, DISPLAY, 64, 40, 360, 1);
    ctx.font = font(800, brand.px, DISPLAY);
    ctx.fillText(brand.lines[0], lx + tile / 2, ly + tile + 78);
    const PH = 290;
    drawPhoto(ID_W - 80 - PH / 2 - 14, BAND / 2 + 4, PH);
    y = BAND + 120;
  } else {
    // header: logo tile + brand name + card title
    const tile = 132;
    drawLogoTile(72, 68, tile);
    ctx.fillStyle = t.bandInk; ctx.textAlign = 'left';
    const brand = fitLines(ctx, d.brandName, 800, DISPLAY, 58, 36, ID_W - 72 - tile - 36 - 72, 1);
    ctx.font = font(800, brand.px, DISPLAY);
    ctx.fillText(brand.lines[0], 72 + tile + 36, 68 + 66);
    ctx.font = font(700, 26);
    ctx.globalAlpha = 0.85;
    spaced(ctx, 'VIHAR SEVA ID CARD', 72 + tile + 38, 68 + 112, 5, 'left');
    ctx.globalAlpha = 1;
    // photo (or initials), overlapping the header's bottom edge
    const PH = 330, py = BAND - PH / 2 - 10;
    drawPhoto(ID_W / 2, py + PH / 2, PH);
    y = py + PH + 110;
  }

  // name
  ctx.textAlign = 'center'; ctx.fillStyle = t.ink;
  const nm = fitLines(ctx, d.fullName.trim(), 800, DISPLAY, 92, 54, ID_W - 150, 2);
  ctx.font = font(800, nm.px, DISPLAY);
  nm.lines.forEach((l, i) => ctx.fillText(l, ID_W / 2, y + i * nm.px * 1.08));
  y += (nm.lines.length - 1) * nm.px * 1.08 + 46;

  // mobile number (no role / gender / blood group tags on the card)
  const mob = (d.mobile || '').replace(/\D/g, '').slice(-10);
  if (mob.length === 10) {
    ctx.textAlign = 'center'; ctx.fillStyle = t.ink;
    ctx.font = font(700, 44);
    ctx.fillText(`+91 ${mob.slice(0, 5)} ${mob.slice(5)}`, ID_W / 2, y + 22);
    y += 22 + 84;
  } else {
    y += 40;
  }

  // Sangh (group) name, then its town and city
  ctx.textAlign = 'center'; ctx.fillStyle = t.ink2;
  const grp = fitLines(ctx, d.groupName, 700, FONT, 44, 32, ID_W - 160, 2);
  ctx.font = font(700, grp.px);
  grp.lines.forEach((l, i) => ctx.fillText(l, ID_W / 2, y + i * grp.px * 1.25));
  y += (grp.lines.length - 1) * grp.px * 1.25;
  if (d.city) {
    y += 52;
    ctx.font = font(600, 32); ctx.globalAlpha = 0.85;
    ctx.fillText(ellipsize(ctx, d.city, ID_W - 200), ID_W / 2, y);
    ctx.globalAlpha = 1;
  }

  // QR, in the space left above the footer
  const FOOT = 128;
  // as large as the space allows (up to 460 px), centred in it
  const room = ID_H - FOOT - 160 - (y + 76);
  const qrSize = Math.max(300, Math.min(460, room));
  const qrTop = y + 76 + Math.max(0, (room - qrSize) / 2);
  const tileP = 26;
  const qx = (ID_W - qrSize) / 2;
  roundRect(ctx, qx - tileP, qrTop - tileP, qrSize + tileP * 2, qrSize + tileP * 2, 36);
  ctx.fillStyle = t.qrTile; ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = t.id === 'night' ? t.accent : t.chipLine; ctx.stroke();
  if (a.qr) ctx.drawImage(a.qr, qx, qrTop, qrSize, qrSize);
  ctx.fillStyle = t.ink2; ctx.font = font(800, 26); ctx.textAlign = 'center';
  spaced(ctx, 'SCAN TO CONTACT', ID_W / 2, qrTop + qrSize + tileP + 52, 6);
  if (d.generatedAt) {
    const g = d.generatedAt;
    const when = `${g.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}, ${g.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase()}`;
    ctx.font = font(600, 24); ctx.globalAlpha = 0.75; ctx.textAlign = 'center'; ctx.fillStyle = t.ink2;
    ctx.fillText(`Generated on ${when}`, ID_W / 2, qrTop + qrSize + tileP + 96);
    ctx.globalAlpha = 1;
  }

  // footer strip: no ID text. With the maker's logo (vSeva: VJAS) the strip takes the logo's own colours: a pale
  // VJAS green with an orange-to-green line on top, the logo centred. Without it (SSG): the website, centred.
  ctx.textBaseline = 'middle';
  if (a.mark) {
    ctx.fillStyle = '#F2F8E8'; ctx.fillRect(0, ID_H - FOOT, ID_W, FOOT);
    const line = ctx.createLinearGradient(0, 0, ID_W, 0);
    line.addColorStop(0, '#F57000'); line.addColorStop(1, '#6FB000');
    ctx.fillStyle = line; ctx.fillRect(0, ID_H - FOOT, ID_W, 8);
    const mh = 62, mw = Math.min(320, (a.mark.width / a.mark.height) * mh);
    ctx.drawImage(a.mark, (ID_W - mw) / 2, ID_H - FOOT / 2 - mh / 2 + 4, mw, mh);
  } else {
    ctx.fillStyle = t.footer; ctx.fillRect(0, ID_H - FOOT, ID_W, FOOT);
    ctx.fillStyle = t.footerInk; ctx.textAlign = 'center'; ctx.font = font(800, 30);
    ctx.fillText(ellipsize(ctx, d.host, ID_W - 144), ID_W / 2, ID_H - FOOT / 2);
  }
  ctx.textBaseline = 'alphabetic';

  ctx.restore();
  // a thin edge so a light card still shows its shape on a white page
  roundRect(ctx, 1.5, 1.5, ID_W - 3, ID_H - 3, R - 1.5);
  ctx.lineWidth = 3; ctx.strokeStyle = t.id === 'night' ? '#000000' : 'rgba(29,29,27,0.14)'; ctx.stroke();
}

export function idCardBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Could not create the image'))), 'image/png');
  });
}
