# vSeva App Guide & User Manual

The external guide for Vihar Seva groups, Captains and Sevaks.

| File | What it is |
|---|---|
| `vSeva App Guide & User Manual.pdf` | Final PDF in a phone-shaped page size (135 × 240 mm, 9:16), 21 pages, about 3.5 MB, so it can be shared on WhatsApp |
| `guide.html` | Editable source: every page, its text and its layout |
| `assets/vjas-logo.jpg` | VJAS logo for the footer (copied from `SSG/VJAS.jpeg`) |
| `assets/vseva-logo.png` | Official vSeva logo (copied from `assets/vseva-logo-removebg-preview.png`) |
| `assets/screens/*.jpg` | Real app screenshots used in the guide (anonymised, 760 px wide) |
| `assets/qr-vseva-site.svg` | QR code for https://vseva.vjas.in (decoded and verified) |
| `assets/qr-instagram.png` | Instagram QR with the vSeva logo, supplied by the owner (decodes to https://www.instagram.com/the.vseva) |
| `CONTENT_AUDIT.md` | What was verified in the app, what was left out, and the open points |

## Captain and Sevak guides

`vSeva Captain Guide.pdf` (19 pages) and `vSeva Sevak Guide.pdf` (17 pages) are built from `guide.html` by
`python build_guides.py`. That script picks each guide's pages by id, adds the "Install the vSeva app" page
(Google Play first, QR in `assets/qr-play-store.svg`), the Captain "Approve Vihars" page and the Sevak "Submit
for approval" page, and applies the text fixes (Play Store instead of web app, date of birth, Instagram
@vseva.app in `assets/qr-instagram-vseva-app.svg`). Edit `guide.html` or the script, then run it again.

The script also publishes both PDFs to the website at fixed addresses, overwriting the old files:
`public/vseva-site/vSeva-Captain-Guide.pdf` and `public/vseva-site/vSeva-Sevak-Guide.pdf` (linked from the
landing page, the Documentation page and the footer through `GUIDES` in `brands/vseva/site/content.ts`). The old
address `vSeva-App-Guide.pdf` now serves the Captain Guide. The Sevak guide is now a short quick guide (cover + 7 pages, no contents page) in English and Hinglish, from
`quick_guide.py`: `vSeva Sevak Quick Guide.pdf` is published as `public/vseva-site/vSeva-Sevak-Guide.pdf` and the
Hinglish one as `public/vseva-site/vSeva-Sevak-Guide-Hinglish.pdf`. Links shared earlier keep working. Rebuild, then
push: the links stay the same and visitors get the new version.

## Editing and regenerating

1. Edit `guide.html`. Each page is a `<section class="page">`; the colours and fonts are the CSS tokens at the top of the file.
2. Preview it by opening `guide.html` in Chrome.
3. Regenerate the PDF from this folder:

```bash
"C:/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --no-pdf-header-footer --virtual-time-budget=15000 --print-to-pdf="vSeva App Guide & User Manual.pdf" "file:///C:/Users/Admin/Desktop/VISHWA/vSeva/vSeva/docs/platform-guide/guide.html"
```

The fonts (Schibsted Grotesk, Instrument Sans, JetBrains Mono) load from Google Fonts, so regenerate while online; Chrome embeds them in the PDF.

## Screenshots

The screenshots were taken from the vSeva Android app on an emulator, signed in to a real group. Before each capture, the names and phone numbers on screen were replaced inside the app (members became "Sevak A", "Sevak B"…; the Captain became "Captain Name"; numbers became "98XXX XXXXX"; emails became "yourgroup@email.com"), and profile photos and the ID-card QR were blurred. No data in the app was changed, and no entry was submitted.

To retake a screen, sign in on the emulator, capture it, then resize it to 760 px wide as JPEG (quality 86) into `assets/screens/` with the same file name.

## Shraman Seva Group (SSG) guides

`SSG Captain Guide (Hinglish).pdf` (23 pages) and `SSG Sevak Guide (Hinglish).pdf` (cover + 8 pages) come from
`python ssg_guides.py`. That script also writes the HTML sources `ssg-captain-guide-hinglish.html` and
`ssg-sevak-guide-hinglish.html`. It reuses the CSS of `captain-guide-hinglish.html`, recoloured to SSG saffron and maroon,
and uses the SSG logo (`assets/ssg-logo-full.png`, `assets/ssg-emblem.png`). There is no vSeva or VJAS branding, and the
script stops if either name appears in the output.

- The Captain guide has step-by-step pages for Manage Routes (2 pages), Add Sevaks (2 pages) and New Entry (one page per step).
- Installation is from the website `ssg.vjas.in` (Install App, or Safari → Add to Home Screen), because the SSG app is not on
  Google Play. The QR code is `assets/qr-ssg-site.svg`.
- The screens in `assets/screens-ssg/` are the real SSG build (`VITE_BRAND=ssg`) rendered with sample data, not a real
  group. They are 760 px JPEGs taken from 402 × 874 @2x captures.
- The PDFs are not published to the SSG website yet.
