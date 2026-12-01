// Google Play + Instagram images for vSeva (Lekha theme), from scripts/site-sources/store/store.html.
//   node scripts/store-images.mjs            -> docs/play-assets-lekha/{phone,tablet-7in,tablet-10in,instagram}
// Phone screens come from scripts/site-sources/app-screens, tablet screens from scripts/site-sources/store/tablet.
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const page = pathToFileURL(path.join(root, 'scripts/site-sources/store/store.html')).href;
const out = path.join(root, 'docs/play-assets-lekha');
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const NAMES = ['1-every-vihar', '2-record', '3-my-vihars', '4-captain-dashboard', '5-alert-vihar', '6-group-analytics', '7-contacts', '8-share'];
// folder, format, CSS size, scale  (Play: 9:16 / 16:9; Instagram feed: 4:5)
const SETS = [
  ['phone', 'phone', 1080, 1920, 1],
  ['instagram', 'ig', 1080, 1350, 1],
  ['tablet-7in', 'tab', 1920, 1080, 1],
  ['tablet-10in', 'tab', 1920, 1080, 4 / 3],   // 2560 x 1440
];

for (const [dir, f, w, h, scale] of SETS) {
  mkdirSync(path.join(out, dir), { recursive: true });
  for (let s = 1; s <= NAMES.length; s++) {
    const tmp = path.join(out, dir, `_raw-${s}.png`);
    execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files',
      `--force-device-scale-factor=${scale}`, `--window-size=${w},${h}`, '--virtual-time-budget=8000',
      `--screenshot=${tmp}`, `${page}?f=${f}&s=${s}`], { stdio: 'ignore' });
    const W = Math.round(w * scale), H = Math.round(h * scale);
    await sharp(tmp).extract({ left: 0, top: 0, width: W, height: H }).flatten({ background: '#ffffff' })
      .png({ compressionLevel: 9 }).toFile(path.join(out, dir, `${NAMES[s - 1]}.png`));
    rmSync(tmp);
  }
  console.log(dir, 'done');
}
