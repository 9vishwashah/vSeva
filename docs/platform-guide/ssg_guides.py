# Shraman Seva Group (SSG) guides in Hinglish:
#   "SSG Captain Guide (Hinglish).pdf"  (detailed, step by step: routes, Sevaks, New Entry, approvals)
#   "SSG Sevak Guide (Hinglish).pdf"    (quick guide: cover + 8 pages)
# Same page size, fonts and layout as the vSeva Hinglish guides (CSS taken from captain-guide-hinglish.html),
# recoloured to the SSG saffron / maroon, with the SSG logo. No vSeva or VJAS branding: the SSG app is white-label.
# Screens: assets/screens-ssg/*.jpg, the real SSG app (VITE_BRAND=ssg) rendered with sample data.
# Install is from the website (ssg.vjas.in, Install App / Add to Home Screen): the SSG app is not on Google Play.
#   python ssg_guides.py
import pathlib, re, subprocess

here = pathlib.Path(__file__).resolve().parent
CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
SITE = 'ssg.vjas.in'
DATE = 'December 2026'

# ---------------------------------------------------------------- CSS: the vSeva guide's, recoloured for SSG
src = (here / 'captain-guide-hinglish.html').read_text(encoding='utf-8')
CSS = re.search(r'<style>(.*?)</style>', src, re.S).group(1)
for a, b in {'--saffron: #DE6B38': '--saffron: #E8730C', '--saffron-deep: #B5542A': '--saffron-deep: #A3301F',
             '--saffron-soft: #FCEBDD': '--saffron-soft: #FDEBD6', '--card-line: #F0C9AE': '--card-line: #F2CBA6'}.items():
    assert a in CSS, a
    CSS = CSS.replace(a, b)
CSS = re.sub(r'/\*.*?\*/', '', CSS, flags=re.S)  # comments mention the vSeva site
CSS = '\n'.join(l for l in CSS.splitlines() if 'img.vseva' not in l and 'img.vjas' not in l)
CSS += """
.foot img.emb { height: 9mm; mix-blend-mode: multiply; }
.foot img.vjas { height: 5.2mm; width: auto; mix-blend-mode: multiply; }
.foot b { font-family: var(--mono); font-size: 6.4pt; color: var(--saffron-deep); letter-spacing: .06em; }
.toc { display: grid; grid-template-columns: 1fr 1fr; column-gap: 5mm; }
.toc a { font-size: 8.6pt; padding: 1.35mm 0; grid-template-columns: 6.5mm 1fr; }
.toc a span:last-child { display: none; }
.sub { font-family: var(--mono); font-size: 6.6pt; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; color: var(--saffron-deep); }
.steps { display: flex; flex-direction: column; gap: 2.3mm; }
.steps .step p { font-size: 9pt; line-height: 1.42; }
.steps .step h3 { font-size: 10pt; }
.tip { background: var(--saffron-soft); border-radius: 2.6mm; padding: 2.6mm 3.4mm; font-size: 8.6pt; color: var(--ink-2); line-height: 1.45; }
.tip b { color: var(--saffron-deep); }
.field { display: grid; grid-template-columns: 30mm 1fr; gap: 2mm; font-size: 8.5pt; padding: 1.5mm 0; border-bottom: 1px dashed var(--line); color: var(--ink-2); }
.field:last-child { border-bottom: 0; }
.field b { color: var(--ink); }
.flow { display: flex; align-items: center; gap: 1.2mm; flex-wrap: wrap; font-size: 8pt; }
.flow span { background: #fff; border: 1px solid var(--card-line); border-radius: 99px; padding: .8mm 2.4mm; font-weight: 600; color: var(--ink); }
.flow i { font-style: normal; color: var(--saffron); font-weight: 700; }
"""

HEAD = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{title}</title>
<meta name="author" content="Shraman Seva Group">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@600;700;800;900&family=Instrument+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet">
<style>{css}</style>
</head>
<body>
"""


# ---------------------------------------------------------------- building blocks
def ui(t):
    return f'<span class="ui">{t}</span>'


def phone(shot, h, cap='', alt=''):
    c = f'<p class="cap">{cap}</p>' if cap else ''
    return f'<div class="fig"><div class="droid" style="height:{h}mm"><img src="assets/screens-ssg/{shot}.jpg" alt="{alt or shot}"></div>{c}</div>'


def step(n, title, text, small=False):
    if small:
        return (f'<div class="step" style="grid-template-columns:5.5mm 1fr; gap:2mm"><span class="dot" style="width:5.5mm;height:5.5mm;font-size:7pt">{n}</span>'
                f'<p class="small">{text}</p></div>')
    h = f'<h3>{title}</h3>' if title else ''
    return f'<div class="step"><span class="dot">{n}</span><div>{h}<p>{text}</p></div></div>'


def steps(*items, gap=None):
    g = f' style="gap:{gap}mm"' if gap else ''
    return f'<div class="steps"{g}>' + ''.join(step(i + 1, *it) for i, it in enumerate(items)) + '</div>'


def card(title, text, tag=None, extra=''):
    t = f'<div class="row"><h3>{title}</h3><span class="tag soft">{tag}</span></div>' if tag else f'<h3>{title}</h3>'
    return f'<div class="card"{extra}>{t}<p class="small">{text}</p></div>'


def note(t):
    return f'<p class="note">{t}</p>'


def tip(t):
    return f'<div class="tip">{t}</div>'


def grid(cols, *cells, gap=4, align='start'):
    return f'<div style="display:grid; grid-template-columns:{cols}; gap:{gap}mm; align-items:{align};">' + ''.join(cells) + '</div>'


def stack(*cells, gap=2.4):
    return f'<div class="stack" style="gap:{gap}mm">' + ''.join(cells) + '</div>'


def fields(*rows):
    return '<div class="card" style="gap:0">' + ''.join(f'<div class="field"><b>{a}</b><span>{b}</span></div>' for a, b in rows) + '</div>'


def flow(*parts):
    return '<div class="flow">' + '<i>→</i>'.join(f'<span>{p}</span>' for p in parts) + '</div>'


# Footer mark (bottom right of every page): the VJAS wordmark, as asked (8 Dec 2026)
VJAS_MARK = '<img class="vjas" src="assets/vjas-wordmark.jpg" alt="VJAS">'

QR_SITE = f'<img src="assets/qr-ssg-site.svg" alt="QR code for {SITE}" style="width:{{w}}mm; height:{{w}}mm; flex:none">'

ANDROID_ICON = '<svg viewBox="0 0 24 24" style="width:6mm;height:6mm;flex:none" aria-hidden="true"><path fill="#3DDC84" d="M17.6 9.48l1.84-3.18a.38.38 0 0 0-.66-.38l-1.87 3.23a11.4 11.4 0 0 0-9.82 0L5.22 5.92a.38.38 0 0 0-.66.38L6.4 9.48A10.8 10.8 0 0 0 1 18h22a10.8 10.8 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z"/></svg>'
APPLE_ICON = '<svg viewBox="0 0 24 24" style="width:6mm;height:6mm;flex:none" fill="#1F1A17" aria-hidden="true"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>'


def install_cards():
    """Android (Chrome) and iPhone (Safari) install cards, side by side."""
    a = (f'<div class="card" style="border-color:#1F1A17; gap:2mm;"><div style="display:flex; align-items:center; gap:2mm;">{ANDROID_ICON}<h3>Android phone</h3></div>'
         + step(1, '', f'<b>Chrome</b> mein <b>{SITE}</b> kholein', True)
         + step(2, '', f'Neeche aaye {ui("Install App")} par tap karein, phir {ui("Install")}', True)
         + step(3, '', f'Banner na dikhe? Chrome menu <b>⋮</b> → <b>Install app</b> ya <b>Add to Home screen</b>', True)
         + step(4, '', 'Home screen par <b>SSG</b> icon se app kholein', True) + '</div>')
    i = (f'<div class="card" style="gap:2mm; background:#F6F3EF; border-color:#D9D2C9;"><div style="display:flex; align-items:center; gap:2mm;">{APPLE_ICON}<h3>iPhone / iPad</h3></div>'
         + step(1, '', f'<b>Safari</b> mein <b>{SITE}</b> kholein', True)
         + step(2, '', '<b>Share ↑</b> (teer wala square) dabayein', True)
         + step(3, '', '<b>Add to Home Screen</b> → <b>Add</b>', True)
         + step(4, '', 'Home Screen se <b>SSG</b> kholein', True) + '</div>')
    return grid('1fr 1fr', a, i, gap=3)


def site_card(text='Phone ke camera se QR scan karein, link khul jaayega.'):
    return (f'<div class="card" style="flex-direction:row; align-items:center; gap:3.5mm;">'
            f'<img src="assets/ssg-emblem.png" alt="" style="width:10mm; height:10mm; mix-blend-mode:multiply; flex:none">'
            f'<div style="flex:1"><p class="small" style="font-family:var(--mono); font-size:6.4pt; letter-spacing:.1em; color:var(--muted)">APP KA LINK · PLAY STORE KI ZAROORAT NAHI</p>'
            f'<h3 style="font-size:13pt">{SITE}</h3><p class="small" style="color:var(--muted)">{text}</p></div>'
            + QR_SITE.format(w=19) + '</div>')


STATUS_SVG = """<svg viewBox="0 0 117 40" style="width:117mm; height:{h}mm" aria-label="Submitted, Pending, Approved or Rejected">
    <g font-family="Schibsted Grotesk, Arial" font-weight="800" font-size="3.6">
      <rect x="0" y="13" width="30" height="13" rx="2.4" fill="#fff" stroke="#1F1A17" stroke-width=".4"/><text x="15" y="21" text-anchor="middle" fill="#1F1A17">{a}</text>
      <line x1="30" y1="19.5" x2="36" y2="19.5" stroke="#E8730C" stroke-width=".6"/><polygon points="36,18 39,19.5 36,21" fill="#E8730C"/>
      <rect x="39" y="13" width="38" height="13" rx="2.4" fill="#FFF2D2"/><text x="58" y="18.6" text-anchor="middle" fill="#8A5A00">Pending</text><text x="58" y="22.8" text-anchor="middle" font-family="Instrument Sans, Arial" font-weight="500" font-size="2.6" fill="#8A5A00">{b}</text>
      <line x1="77" y1="19.5" x2="83" y2="8" stroke="#E8730C" stroke-width=".6"/><line x1="77" y1="19.5" x2="83" y2="31" stroke="#E8730C" stroke-width=".6"/>
      <rect x="83" y="1" width="34" height="13" rx="2.4" fill="#E5F3EA"/><text x="100" y="6.6" text-anchor="middle" fill="#2F7D4F">Approved</text><text x="100" y="10.8" text-anchor="middle" font-family="Instrument Sans, Arial" font-weight="500" font-size="2.6" fill="#2F7D4F">{c}</text>
      <rect x="83" y="25" width="34" height="13" rx="2.4" fill="#FBE7E4"/><text x="100" y="30.6" text-anchor="middle" fill="#A93226">Rejected</text><text x="100" y="34.8" text-anchor="middle" font-family="Instrument Sans, Arial" font-weight="500" font-size="2.6" fill="#A93226">{d}</text>
    </g>
  </svg>"""


def cover(kind, kicker, title, lead, prepared_for):
    return f"""<section class="page" id="cover" style="padding:12mm 10mm 9mm; gap:0; align-items:center; text-align:center;">
  <svg class="path" style="left:0; top:0; width:135mm; height:240mm" viewBox="0 0 135 240" fill="none" aria-hidden="true">
    <g stroke="#E8730C" stroke-opacity=".14" stroke-width=".35">
      <path d="M-5 8 L 46 52 L -5 92"/><path d="M58 -4 L 86 40"/><path d="M140 118 L 92 168 L 140 214"/>
      <path d="M118 128 L 70 244"/><path d="M-6 196 L 54 168 L 30 246"/><path d="M128 -6 L 141 60"/>
    </g>
  </svg>
  <img src="assets/ssg-logo-full.png" alt="Shraman Seva Group" style="width:62mm; height:62mm; object-fit:contain; position:relative; mix-blend-mode:multiply;">
  <p style="position:relative; margin-top:3mm; font-family:var(--display); font-weight:800; font-size:10pt; letter-spacing:.24em; color:var(--ink);">SSG · {kind} · HINGLISH</p>
  <p style="position:relative; margin-top:2mm; font-family:var(--display); font-weight:800; font-size:7pt; letter-spacing:.22em; color:var(--saffron);">{kicker}</p>
  <h1 style="position:relative; margin-top:7mm; font-size:27pt; line-height:1.02; letter-spacing:-.025em;">{title}</h1>
  <p style="position:relative; margin-top:5mm; max-width:104mm; font-size:11pt; line-height:1.5; color:var(--ink-2); font-weight:400;">{lead}</p>
  <div style="position:relative; margin-top:auto; width:100%; text-align:left; background:#fff; border:1.2px solid #F0B27F; border-radius:3.6mm; padding:4.5mm 5.5mm; display:grid; grid-template-columns:1fr auto; gap:2.5mm 4mm; align-items:center;">
    <div style="grid-column:1 / -1"><p style="font-family:var(--display); font-weight:800; font-size:6.8pt; letter-spacing:.22em; color:var(--saffron-deep);">PREPARED FOR</p>
    <p style="font-family:var(--display); font-weight:800; font-size:14pt; color:var(--ink); margin-top:1mm;">{prepared_for}</p></div>
    <div style="display:flex; align-items:center; gap:3mm;"><p style="font-family:var(--display); font-weight:800; font-size:6.8pt; letter-spacing:.22em; color:var(--saffron-deep);">BY</p><img src="assets/ssg-emblem.png" alt="" style="height:9mm; mix-blend-mode:multiply;"><p style="font-family:var(--display); font-weight:800; font-size:10pt; color:var(--ink);">Shraman Seva Group</p></div>
    <p style="font-size:9.6pt; color:var(--ink-2);">{DATE}</p>
  </div>
  <div style="position:relative; width:100%; height:1px; background:#3A302A; margin:5mm 0 4mm;"></div>
  <p style="position:relative; font-family:var(--display); font-weight:800; font-size:8.4pt; letter-spacing:.22em; color:var(--ink);">RECORD <span style="color:var(--saffron)">✱</span> TRACK <span style="color:var(--saffron)">✱</span> SERVE <span style="color:var(--saffron)">✱</span> SHARE</p>
  <p style="position:relative; margin-top:3mm; font-family:var(--display); font-weight:800; font-size:7pt; letter-spacing:.22em; color:var(--saffron);">APP KHOLEIN · {SITE.upper()}</p>
  <p style="position:relative; margin-top:3.5mm; font-size:8.4pt; color:var(--ink-2); line-height:1.6;">Guide &amp; Demo: Shraman Seva Group +91 98241 12292<br>Technical Support: Vishwa Shah +91 95945 03214</p>
</section>
"""


def build(pages, label, title, cover_html):
    total = len(pages) + 1
    out = [HEAD.format(title=title, css=CSS), cover_html]
    for i, (pid, run, h1, body) in enumerate(pages):
        n = i + 2
        dark = pid == 'support'
        if dark:
            out.append(body.replace('{PG}', f'{n:02d} / {total:02d}'))
            continue
        foot = (f'<div class="foot"><img class="emb" src="assets/ssg-emblem.png" alt="SSG">'
                f'<span>Shraman Seva Group · {label}</span>{VJAS_MARK}</div>')
        out.append(f'<section class="page" id="{pid}">\n  <div class="run"><span>{run}</span><span class="pg">{n:02d} / {total:02d}</span></div>\n'
                   f'  <h1>{h1}</h1>\n  {body}\n  {foot}\n</section>\n')
    out.append('</body>\n</html>\n')
    return '\n'.join(out)


def support_page(label, extra_line):
    return f"""<section class="page" id="support" style="background:#1F1A17; color:#fff; gap:4.5mm;">
  <div style="display:flex; flex-direction:column; align-items:center; text-align:center; gap:3mm; margin-top:2mm;">
    <img src="assets/ssg-logo-full.png" alt="Shraman Seva Group" style="width:34mm; height:34mm; object-fit:contain; background:#fff; border-radius:5mm; padding:1.5mm;">
    <h1 style="color:#fff; font-size:19pt">Madad chahiye?<em>Hum yahan hain.</em></h1>
    <p style="color:#E8DFD5; font-size:9.6pt; max-width:104mm">{extra_line}</p>
  </div>
  <div class="stack" style="gap:2.4mm">
    <div class="card" style="background:#2A2420; border-color:#4A3F38"><span class="tag">Guide &amp; demo</span><p style="color:#fff; font-family:var(--display); font-weight:800; font-size:12pt">Shraman Seva Group</p><p style="color:#E8DFD5; font-family:var(--mono); font-size:9pt">+91 98241 12292 · WhatsApp</p></div>
    <div class="card" style="background:#2A2420; border-color:#4A3F38"><span class="tag">Technical support</span><p style="color:#fff; font-family:var(--display); font-weight:800; font-size:12pt">Vishwa Shah</p><p style="color:#E8DFD5; font-family:var(--mono); font-size:9pt">+91 95945 03214 · WhatsApp</p></div>
  </div>
  <div style="display:flex; flex-direction:column; align-items:center; gap:2mm; margin-top:auto; margin-bottom:7mm;">
    <div style="background:#fff; border-radius:3mm; padding:2.5mm; width:36mm; height:36mm;"><img src="assets/qr-ssg-site.svg" alt="QR code for {SITE}" style="width:31mm; height:31mm; display:block"></div>
    <span style="font-family:var(--mono); font-size:8pt; color:#fff; font-weight:700">{SITE}</span>
    <span style="font-size:7.6pt; color:#B3A79C">Android: Install App · iPhone: Safari → Add to Home Screen</span>
  </div>
  <div class="foot" style="border-top-color:#4A3F38;"><img class="emb" src="assets/ssg-emblem.png" alt="SSG" style="mix-blend-mode:normal; background:#fff; border-radius:1.5mm; padding:.4mm;"><span style="color:#B3A79C">Shraman Seva Group · {label} · {{PG}}</span><span style="background:#fff; border-radius:1.5mm; padding:.6mm 1.4mm; display:inline-flex">{VJAS_MARK}</span></div>
</section>
"""


# =============================================================================================== CAPTAIN GUIDE
CL = 'Captain Guide (Hinglish)'
C = []

C.append(('install', 'Yahan se shuru', 'SSG app<em>install karein.</em>',
    '<p class="intro">SSG app website se install hota hai, <b>Play Store ki zaroorat nahi</b>. Ek hi link, Captain aur Sevak dono ke liye.</p>'
    + site_card() + install_cards()
    + grid('1fr 46mm',
           stack(card('Sign in', f'<b>Captain:</b> username = aapka <b>Email ID</b>, password = aapka <b>mobile number</b> (approval ke baad).<br><b>Sevak:</b> username Captain bhejte hain, password = unka mobile number.'),
                 note('<b>Bhasha:</b> app Gujarati mein khul sakta hai; upar <b>文A</b> dabakar English ya हिंदी chunein. <b>Notifications Allow</b> karein.'), gap=2),
           phone('login', 60, '<b>Sign in</b>'), gap=4, align='center')))

C.append(('glance', 'Platform', 'SSG app kya<em>karta hai.</em>',
    stack(*[f'<div class="card"><div class="num-row"><span class="n">{i:02d}</span><div><h3>{t}</h3><p class="small">{d}</p></div></div></div>' for i, (t, d) in enumerate([
        ('Vihar record karein', 'Chaar steps ka form. Route chunte hi distance apne aap aa jaati hai. Vihar Type, Mumukshu aur Vihar photo bhi.'),
        ('Captain approval', 'Sevakon ke bheje Vihar Captain ke approve karne ke baad hi ginte hain.'),
        ('Routes aur Sevaks', 'Captain routes ki list aur Sevakon ke logins banate hain, WhatsApp par ek tap mein share.'),
        ('Upcoming Vihar alert', 'Aane wale Vihar ki khabar sabko turant; Sevak <b>I\'m Interested</b> dabate hain.'),
        ('Stats aur Sankalp', 'Kilometre, Vihar, rank, Top Sevaks aur saal ka Sankalp (target).'),
        ('Reminders', 'Kai din se Vihar na karne wale Sevakon ko roz subah 9 baje yaad.'),
        ('Contacts, VChat, Reports', 'Emergency contacts, group chat, PDF / Excel reports.')], 1)], gap=2.2)
    + '<p class="small" style="color:var(--muted)">Is guide ke screenshots English app ke hain, sample data ke saath (naam aur number asli nahi).</p>'))

C.append(('roles', 'Roles', 'Captain<em>aur Sevak.</em>',
    '<p class="intro">Har group mein <b>ek Captain account</b> aur kitne bhi <b>Sevak accounts</b>. <b>Captain aur Vice Captain ek hi Captain account</b> (same username, same password) use karte hain.</p>'
    + note('<b>Captain aur Vice Captain bhi Vihar karte hain:</b> dono apna <b>alag Sevak account</b> bhi banayein (neeche <b>Sevaks</b> tab → Manage Sevaks), taaki unke Vihar unke apne stats mein judein.')
    + """<table>
    <thead><tr><th>Kaam</th><th>Captain</th><th>Sevak</th></tr></thead>
    <tbody>
      <tr><td>Vihar record karna</td><td>Turant judta hai</td><td>Approval ke baad</td></tr>
      <tr><td>Entries approve karna</td><td>Haan</td><td>Nahi</td></tr>
      <tr><td>Entries edit / delete</td><td>Haan</td><td>Nahi</td></tr>
      <tr><td>Routes aur Sevaks</td><td>Manage karte hain</td><td>Nahi</td></tr>
      <tr><td>Upcoming Vihar alert</td><td>Bhejte hain</td><td>Paate hain, Interested</td></tr>
      <tr><td>Statistics</td><td>Poora group</td><td>Apne + Group Analytics</td></tr>
      <tr><td>Sankalp</td><td>Group ka; lock kar sakte</td><td>Apna</td></tr>
      <tr><td>Contacts</td><td>Add karte hain</td><td>Dekhte hain</td></tr>
      <tr><td>Reports export</td><td>Haan</td><td>Nahi</td></tr>
    </tbody>
  </table>"""))

C.append(('setup', 'Shuruaat · 1', 'Captain account<em>banayein.</em>',
    grid('1fr 50mm',
         steps(('Create Captain Account', f'Sign-in screen par sabse neeche {ui("Create Captain Account")} dabayein.'),
               ('Form bharein', 'Captain ka naam aur mobile, Vice Captain ka naam aur mobile, Captain Email ID, Pin Code, Town / Area, City, District, State.'),
               ('Submit karein', 'Request SSG team ke paas jaati hai. Review mein <b>24–48 ghante</b> lag sakte hain; jaldi ke liye WhatsApp button se baat karein.'),
               ('Sign in karein', f'Approve hone ke baad: <b>Username</b> = Captain Email ID, <b>Password</b> = Captain mobile number.')),
         phone('register', 100, '<b>Create Captain Account</b>'), gap=4)
    + tip('<b>SSG ke sabhi town groups ka Captain account taiyaar hai.</b> Seedha sign in karein: <b>Username</b> = Captain Email ID, <b>Password</b> = Captain mobile number. Yeh form sirf <b>naye group</b> ke liye hai.')))

C.append(('setup-2', 'Shuruaat · 2', 'Pehle din ke<em>6 kaam.</em>',
    grid('1fr 52mm',
         steps(('Profile check karein', f'Upar right mein apni photo → {ui("Profile &amp; Settings")} → group ka naam, city, Vice Captain check karein.'),
               ('Group Sankalp set karein', f'Profile mein <b>Group Sankalp</b> par {ui("Edit")}: is saal group kitne Vihar karega.'),
               ('Routes add karein', f'{ui("More → Manage Routes")} (aage step by step).'),
               ('Sevaks dekhein / add karein', f'Neeche {ui("Sevaks")} tab ({ui("Manage Sevaks")}). Khud ko aur Vice Captain ko bhi Sevak add karein.'),
               ('Contacts add karein', f'{ui("More → Contacts")}: ambulance, Captain, Vice Captain.'),
               ('Reminders on rakhein', 'Profile mein <b>Vihar reminders</b>: kitne din baad Sevak ko yaad dilana hai.'), gap=2),
         phone('captain-profile', 104, '<b>Profile &amp; Settings</b>'), gap=4)
    + """<div class="card"><span class="tag">Setup checklist</span>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:1.6mm 4mm; margin-top:1.2mm; font-size:8.8pt; color:var(--ink-2)">
      <span>☐ Captain approve hua</span><span>☐ Group Sankalp set kiya</span>
      <span>☐ Routes add kiye</span><span>☐ Sevaks add kiye</span>
      <span>☐ Logins WhatsApp kiye</span><span>☐ Contacts add kiye</span>
    </div></div>"""))

C.append(('home', 'Captain guide', 'Captain ki<em>home screen.</em>',
    f'<p class="intro">Neeche ki bar: {ui("Statistics")}, {ui("View Entries")}, {ui("New Entry")} (orange button), <b>naya</b> {ui("Sevaks")} (Manage Sevaks) aur {ui("⋯ More")} (baaki sab).</p>'
    + '<div class="pair">' + phone('dashboard', 80, '<b>Statistics</b> (home)') + phone('captain-more', 80, '<b>More</b> menu') + '</div>'
    + """<table style="font-size:8.2pt">
      <thead><tr><th>Kya karna hai</th><th>Kahan jayein</th></tr></thead>
      <tbody>
        <tr><td>Vihar record karna</td><td>New Entry</td></tr>
        <tr><td>Sevak ka Vihar approve</td><td>More → Pending Approvals</td></tr>
        <tr><td>Sevaks add / login bhejna</td><td>Sevaks tab (Manage Sevaks)</td></tr>
        <tr><td>Sevak ki profile / Vihar reminder</td><td>Sevaks tab → photo ring / Vihar button</td></tr>
        <tr><td>Routes</td><td>More → Manage Routes</td></tr>
        <tr><td>Aane wale Vihar ka alert</td><td>Statistics → Alert Vihar</td></tr>
        <tr><td>Edit / delete / Convert</td><td>View Entries</td></tr>
        <tr><td>Report (PDF / Excel)</td><td>Statistics → Export</td></tr>
      </tbody>
    </table>"""))

# ---- Manage Routes (detailed)
C.append(('routes', 'Manage Routes · 1', 'Routes add karein<em>step by step.</em>',
    '<p class="intro">Routes ek baar add karein; phir har entry mein <b>From–To</b> chunte hi km apne aap aate hain.</p>'
    + grid('1fr 50mm',
           steps((ui('More → Manage Routes'), f'Upar {ui("Add Routes")} tab khula hota hai.'),
                 ('From (Start Location)', 'Jahan se Vihar shuru hota hai, jaise <b>Palghar</b>.'),
                 ('To (End Location)', 'Jahan tak, jaise <b>Kelva Road</b>.'),
                 ('Distance (Km)', 'Dono ke beech ki doori, jaise <b>9.5</b>.'),
                 ('Via aur Maps link', '<b>Via</b> (beech ka gaon) aur <b>Google Maps link</b> optional hain.'), gap=2),
           phone('routes-add', 100, '<b>Add Routes</b> tab'), gap=4)
    + stack(step(6, ui('Add Another Route'), 'Ek saath kai routes bharne ke liye. Galat row ko <b>Remove</b> se hatayein.'),
            step(7, ui('Save All Routes'), 'Sab routes ek saath save. <b>Ulta route apne aap judta hai</b>: Palghar → Kelva Road save kiya to Kelva Road → Palghar bhi ban jaata hai.'), gap=2.2)
    + tip('<b>Tip:</b> Jagah ka naam har baar ek hi spelling mein likhein (Palghar, na ki Palghar Stn). Wahi naam entry mein dikhte hain.')))

C.append(('routes-2', 'Manage Routes · 2', 'Routes dekhein,<em>badlein, share karein.</em>',
    '<div class="pair">' + phone('routes-list', 94, '<b>View All</b>') + phone('routes-short', 94, '<b>Short Forms</b>') + '</div>'
    + stack(card('View All', f'Saare routes km ke saath. Search box se dhoondhein. <b>✎</b> se naam ya km badlein, <b>🗑</b> se delete, hare <b>WhatsApp</b> se route group mein bhejein.', 'Tab 2'),
            card('Short Forms', 'Lambe naam ka chhota roop, jaise <b>SP</b> = Shree Parshwanath Road. Short form likhkar <b>Save</b>; phir New Entry aur Alert Vihar mein SP likhte hi jagah mil jaati hai. 12 akshar tak.', 'Tab 3'),
            gap=2.2)
    + note('<b>Route list mein nahi hai?</b> Sevak entry mein route nahi chun paayenge. Pehle yahan add karein.')))

# ---- Manage Sevaks (detailed)
C.append(('sevaks', 'Manage Sevaks · 1', 'Naya Sevak<em>add karein.</em>',
    grid('1fr 56mm',
         steps((ui('Sevaks tab'), f'Neeche ki bar mein {ui("Sevaks")} dabayein: <b>Manage Sevaks</b> page khulta hai. Upar {ui("Add Sevak")} dabayein.'),
               ('Full Name', 'Poora naam, jaise <b>Hardik Shah</b>. Isi se username banta hai.'),
               ('Mobile Number', '10 ank ka number. <b>Yahi Sevak ka password</b> hoga.'),
               ('Alias (optional)', 'Ghar ka ya chhota naam, jaise <b>Bhai</b>; search mein madad karta hai.'),
               ('Gender', '<b>Male</b> ya <b>Female</b> (Sevak / Sevika).'),
               (ui('Create Sevak Account'), 'Account turant ban jaata hai.'), gap=1.9),
         phone('add-sevak-form', 114, '<b>Add New Sevak</b>'), gap=4)
    + fields(('Username', 'naam se banta hai: Hardik Shah → <b>hardikshah</b>. Same naam pehle se ho to aage number judta hai (hardikshah2).'),
             ('Password', 'Sevak ka <b>mobile number</b>. Badalna ho to Sevak ki Profile → <b>Reset password</b>.'))))

C.append(('sevaks-2', 'Manage Sevaks · 2', 'Login share karein,<em>list sambhalein.</em>',
    '<div class="pair">' + phone('add-sevak-done', 104, '<b>Sevak added</b>: login details') + phone('add-sevaks', 104, 'Sevakon ki <b>list</b>') + '</div>'
    + stack(step(1, 'Login bhejein', f'Sevak ke card par upar right hara <b>WhatsApp</b> button (us par likha hai Sevak ne aakhri baar app kab khola, jaise <b>Just now</b> ya <b>Never</b>): naam, username, password aur app ka link (<b>{SITE}</b>) ke saath message taiyaar milta hai. Bas <b>Send</b>.'),
            step(2, 'Bahut saare Sevak?', f'{ui("Bulk upload")} → <b>Download template</b> → Excel / CSV mein <b>Full Name, Mobile Number, Alias, Gender</b> bharein → upload. Sabke logins ki Excel file milti hai.'),
            step(3, 'Profile aur Vihar reminder', '<b>Photo ring</b> par tap = Sevak ki poori profile. Neeche ka <b>Vihar button</b> = aakhri Vihar kab hua; tap karke Vihar ki yaad WhatsApp karein. Agle page par step by step.'), gap=2.2)))

C.append(('sevaks-3', 'Manage Sevaks · 3', 'Sevak ki profile,<em>Vihar ki yaad.</em>',
    '<div class="pair">' + phone('add-sevaks', 80, '<b>Sevaks</b> tab: Sevak card') + phone('sevak-profile', 80, 'Photo ring tap: <b>Sevak Details</b>') + '</div>'
    + grid('1fr 1fr',
           stack('<p class="sub">Sevak ki profile kholein</p>',
                 step(1, 'Photo ring par tap', 'Sevak ki photo ke chaaron or ki <b>ring</b> par tap. Rang = profile kitni poori: <b>hara</b> 100%, <b>orange</b> aadhi, <b>laal</b> kam.'),
                 step(2, 'Sevak Details', 'Username, mobile, <b>Date of Birth</b>, <b>Anniversary</b>, blood group, emergency, occupation, Vihar Type, address.'),
                 step(3, 'Buttons', f'{ui("Edit Profile")}, {ui("Reset password")}, {ui("ID Card")}, 🗑 delete.'), gap=1.6),
           stack('<p class="sub">Vihar ki yaad (reminder) bhejein</p>',
                 step(1, 'Vihar button', '👣 wala button batata hai <b>aakhri Vihar kab hua</b>: Today, 3 days ago, 2w ago ya date. <b>No Vihar</b> = is saal abhi tak nahi.'),
                 step(2, 'Rang', '<b>Hara</b> 7 din ke andar, <b>peela</b> 30 din ke andar, <b>laal</b> usse purana.'),
                 step(3, 'Tap → WhatsApp', 'WhatsApp mein <b>reminder message</b> taiyaar khulta hai (pichhla Vihar kab hua, app ka link). Bas <b>Send</b>.'), gap=1.6), gap=4)
    + tip('<b>Subah 9 baje</b> app khud bhi reminder bhejta hai (Profile → Vihar reminders); yeh button turant, personal message ke liye hai.')))

# ---- New Entry (one page per step)
C.append(('entry', 'New Entry · Step 1', 'Vihar entry<em>1 · Date &amp; Type</em>',
    f'<p class="intro">Neeche beech ka orange {ui("New Entry")} button. Form ke <b>4 steps</b> hain; upar ki patti batati hai aap kis step par hain.</p>'
    + flow('1 Date &amp; Type', '2 Vihar Of &amp; Route', '3 Seva', '4 Review &amp; Submit')
    + grid('1fr 59mm',
           steps(('Date', 'Default <b>aaj ki</b> date. Purana Vihar ho to calendar se date badlein.'),
                 ('Vihar Session', '<b>Morning</b> ya <b>Evening</b>.'),
                 ('Vihar Type', '<b>Internal</b> (shehar / gaon ke andar) ya <b>Highway</b> (highway wala Vihar).'),
                 (ui('Next'), 'Agle step par. Bahar nikalna ho to <b>Cancel</b>.')),
           phone('entry-1', 120, '<b>Step 1 · Date &amp; Type</b>'), gap=4)
    + tip('<b>Captain ki entry turant judti hai</b>, approval ki zaroorat nahi. Sevak ki entry pehle aapke paas aati hai.')))

C.append(('entry-2', 'New Entry · Step 2', 'Vihar entry<em>2 · Vihar Of &amp; Route</em>',
    grid('1fr 59mm',
         steps(('Vihar Of chunein', 'Jinka Vihar tha unke box par tap karein: <b>Sadhu</b>, <b>Sadhvi</b>, <b>Mumukshu</b>. Ek se zyada bhi chun sakte hain.'),
               ('Sankhya likhein', 'Har chune box mein <b>Count</b>, jaise Sadhu <b>4</b>.'),
               ('From chunein', 'Route Details mein <b>From</b> dabayein, list se jagah chunein (ya short form likhein).'),
               ('To chunein', '<b>To</b> chunein. Route mil gaya to upar <b>km</b> apne aap dikhta hai, jaise <b>16.4 km</b>.'),
               (ui('Next'), 'Peeche jaana ho to <b>Back</b>; bhara hua sab bachta hai.'), gap=2.1),
         phone('entry-2', 120, '<b>Step 2</b>: Sadhu 4, Palghar → Boisar'), gap=4)
    + note('<b>Km nahi aaya?</b> Yeh route abhi Manage Routes mein nahi hai. Pehle route add karein, phir entry karein.')))

C.append(('entry-3', 'New Entry · Step 3', 'Vihar entry<em>3 · Seva Requirements</em>',
    grid('1fr 59mm',
         steps(('Assign Sevaks', f'{ui("Search &amp; add sevaks...")} mein naam ke 2–3 akshar likhein, list se naam par tap karein.'),
               ('Sabko add karein', 'Saath chalne wale <b>har Sevak</b> ko add karein (kam se kam ek). Upar <b>2 selected</b> jaisa count dikhta hai; galat naam ✕ se hatayein.'),
               ('Wheelchair Provided?', '<b>Yes</b> ho to kitni aur kis Sevak ne ki, woh chunein. Warna <b>No</b>.'),
               ('Car Seva (Updhi)', 'Updhi ke liye car thi to <b>Yes</b> aur kisne ki; warna <b>No</b>.'),
               (ui('Next'), 'Aakhri step par.'), gap=2.1),
         phone('entry-3', 120, '<b>Step 3</b>: 2 Sevak chune'), gap=4)
    + tip('<b>Kyun zaroori:</b> jis Sevak ka naam yahan hai, usi ke stats, km aur Sankalp mein yeh Vihar judta hai.')))

C.append(('entry-4', 'New Entry · Step 4', 'Vihar entry<em>4 · Instructions &amp; Review</em>',
    grid('1fr 59mm',
         steps(('Samuday', 'Jaise <b>Tapagachh</b>, Labdhi Vikram.'),
               ('Mukhya Bhagwant', '<b>Mukhya Sadhu Bhagwant / Sadhviji Bhagwant</b> ka naam, jaise P.P. Acharya Shri …'),
               ('Notes / Remark', 'Optional: koi khaas baat.'),
               ('Vihar Photo', f'Optional: {ui("Add a photo of the Vihar")} dabayein, <b>camera</b> se lein ya <b>gallery</b> se chunein.'),
               (ui('Submit Entry'), 'Ho gaya! Entry <b>View Entries</b> mein dikhegi.'), gap=2.1),
         phone('entry-4', 120, '<b>Step 4</b>: Review'), gap=4)
    + stack(note('<b>Ek Vihar = ek entry.</b> Ek hi Vihar ko do log submit na karein; jo submit kare, woh sabke naam add kare.'),
            note('<b>Galti ho gayi?</b> View Entries mein entry kholkar <b>Edit</b> ya <b>Delete</b> karein.'), gap=2)))

C.append(('approvals', 'Approvals', 'Sevakon ke Vihar<em>approve karein.</em>',
    STATUS_SVG.format(h=30, a='Sevak submit', b='aapke paas', c='stats mein judta', d='Sevak ko khabar')
    + '<div class="pair">' + phone('pending', 84, '<b>More → Pending Approvals</b>') + phone('pending-review', 84, 'Entry kholne par <b>details</b>') + '</div>'
    + steps(('Pending Approvals kholein', f'{ui("More → Pending Approvals")}. Nayi entry aane par notification bhi aata hai.'),
            ('Entry par tap karein', 'Date, km, Sadhu / Sadhvi / Mumukshu, Vihar Type, route, wheelchair, car seva aur Sevak check karein.'),
            ('Faisla karein', f'Neeche {ui("Approve")}; sudhaarna ho to {ui("Edit")}; galat ho to {ui("Reject")} (Sevak ko notification jaata hai).'), gap=2)))

C.append(('entries', 'View Entries', 'Saari entries<em>ek jagah.</em>',
    grid('59mm 1fr',
         phone('entries', 120, '<b>View Entries</b>'),
         stack(card('Har entry ka card', 'Route, date, km, Sadhu / Sadhvi, Sevak. <b>Save</b> (image) aur <b>WhatsApp</b> se share. Captain <b>Edit</b> / <b>Delete</b> kar sakte hain.'),
               card('Announced Vihars to record', 'Jis Upcoming Vihar ka din nikal gaya aur entry nahi bani, woh upar purple card mein dikhta hai.'),
               card('Convert to Entry', f'{ui("Convert to Entry")} dabayein: date, route, Sadhu aur Interested Sevak pehle se bhare milte hain. Bas check karke Submit.'),
               card('Search', 'Upar search mein jagah ya Sevak ka naam likhein.'), gap=2.2), gap=4)))

C.append(('alert', 'Upcoming Vihar', 'Aane wale Vihar ka<em>alert bhejein.</em>',
    '<div class="pair">' + phone('upcoming-vihar', 90, '<b>Statistics → Alert Vihar</b>') + phone('upcoming-card', 90, 'Sevakon ko dikhta <b>alert</b>') + '</div>'
    + steps(('Alert Vihar dabayein', 'Date (default kal), Time, Morning / Evening, Internal / Highway.'),
            ('Route aur Bhagwant', 'From, To, Sadhu / Sadhviji ki sankhya (+ / −), Samuday aur naam.'),
            ('Baaki details', 'Wheelchair, Car Seva, Police security, emergency contact.'),
            (ui('Send Alert to All'), 'Har Sevak ko turant notification. Sevak <b>I\'m Interested</b> dabate hain; aap list aur unke Call / WhatsApp dekhte hain.'), gap=1.9)
    + note('<b>Badlav?</b> Alert par <b>✎</b> se edit, <b>🗑</b> se delete. WhatsApp button se poori details group mein bhejein.')))

C.append(('stats', 'Statistics &amp; Sankalp', 'Group ke numbers<em>aur Sankalp.</em>',
    '<div class="pair">' + phone('group-analytics', 92, '<b>More → Group Analytics</b>') + phone('captain-profile', 92, '<b>Profile</b>: Sankalp, reminders') + '</div>'
    + stack(card('Group Analytics', 'Total km, total Vihar, Sadhu / Sadhvi, sabse lamba Vihar, Group Sankalp ki ring aur <b>Top Vihar Sevaks</b>.'),
            card('Vihar Year aur Sankalp', 'Vihar Year <b>14 October se 13 July</b>. Group Sankalp = group ka saal ka target. <b>Allow Sevaks to edit their Sankalp</b> band karke sabka target lock karein.'),
            card('Vihar reminders', 'Jo Sevak kai din se Vihar mein nahi aaye, unhe <b>subah 9 baje</b> yaad. <b>Remind after</b> mein din chunein (jaise 7, 8, 15; 3 tak) aur apna message likhein.'), gap=2.2)))

C.append(('tools', 'Reports &amp; contacts', 'Reports, contacts<em>aur VChat.</em>',
    grid('1fr 1fr', phone('export', 84, '<b>Statistics → Export</b>'), phone('contacts', 84, '<b>More → Contacts</b>'), gap=4)
    + stack(card('Reports', 'Date range, report type (All / Sevak / Sevika) aur columns (Vihar Type, Mumukshu, Mukhya Bhagwant …) chunein → <b>Download PDF</b> ya <b>Export Excel</b>.', 'Export'),
            card('Emergency contacts', 'Captain add karte hain, har Sevak dekhta hai. Neeche <b>Sevak directory</b>: naam search karke Call ya WhatsApp.', 'Contacts'),
            card('VChat', 'Group ki chat aur doosre groups ke updates. Messages 30 din rehte hain.', 'More'),
            card('Incidents', 'Sevakon ki bheji ghatna reports, photo / video ke saath.', 'More'), gap=2)))

C.append(('faq', 'Sawaal &amp; Jawaab', 'Sawaal<em>&amp; Jawaab.</em>',
    stack(card('Sevak sign in nahi kar pa raha.', 'Username wahi likhein jo aapne bheja (chhote akshar, bina space), password = mobile number. Na ho to Profile → <b>Reset password</b>.'),
          card('Entry mein km nahi aaya.', 'Route Manage Routes mein add karein. Ulta route apne aap ban jaata hai.'),
          card('Sevak ka Vihar stats mein nahi dikh raha.', 'Shayad Pending hai: More → Pending Approvals mein approve karein.'),
          card('Do logon ne ek hi Vihar bhej diya.', 'Ek ko Reject karein (ya View Entries se delete). Sevakon ko yaad dilayein: ek Vihar = ek entry.'),
          card('Numbers badle hue lag rahe hain.', 'Upar <b>VY</b> menu mein sahi Vihar Year chunein.'),
          card('App purana dikh raha hai.', 'App band karke dobara kholein; naya version apne aap aa jaata hai.'),
          card('Notifications nahi aa rahe.', 'Profile → Push Notifications → Enable, aur phone settings mein permission dein.'),
          card('Kisi Sevak ko Vihar ki yaad dilani hai.', 'Sevaks tab → us Sevak ke card par 👣 <b>Vihar button</b> → WhatsApp mein message taiyaar → Send.'), gap=2)))

C.append(('support', '', '', support_page(CL, 'Guide, demo ya training chahiye, ya app mein koi dikkat? Seedha WhatsApp ya call karein.')))

toc_items = [('install', 'App install karein'), ('glance', 'App kya karta hai'), ('roles', 'Captain aur Sevak'),
             ('setup', 'Captain account banayein'), ('setup-2', 'Pehle din ke 6 kaam'), ('home', 'Captain ki home screen'),
             ('routes', 'Routes add karein'), ('routes-2', 'Routes: View All, Short Forms'), ('sevaks', 'Naya Sevak add karein'),
             ('sevaks-2', 'Login share, Bulk upload'), ('sevaks-3', 'Sevak profile, Vihar reminder'), ('entry', 'Entry 1 · Date &amp; Type'), ('entry-2', 'Entry 2 · Vihar Of &amp; Route'),
             ('entry-3', 'Entry 3 · Seva'), ('entry-4', 'Entry 4 · Review &amp; Submit'), ('approvals', 'Vihar approve karein'),
             ('entries', 'View Entries, Convert'), ('alert', 'Upcoming Vihar alert'), ('stats', 'Numbers aur Sankalp'),
             ('tools', 'Reports, contacts, VChat'), ('faq', 'Sawaal &amp; Jawaab'), ('support', 'Support')]
ids = [p[0] for p in C]
toc = '<div class="toc">' + ''.join(f'<a href="#{pid}"><span>{ids.index(pid) + 3:02d}</span><span>{t}</span><span></span></a>' for pid, t in toc_items) + '</div>'
C.insert(0, ('welcome', 'Swagat', 'Har Vihar ka<em>ek record.</em>',
    '<p class="intro"><b>Shraman Seva Group</b> ka app Vihar Seva ke liye hai. Sevak har Vihar ek minute mein record karte hain; Captain poora group dekhte hain: kisne Seva ki, kaun-se routes, kitne kilometre, aur saal ka Sankalp kahan tak pahuncha.</p>'
    + tip('<b>Naya kya hai (December update):</b> neeche ki bar mein naya <b>Sevaks</b> tab (Manage Sevaks) · photo ring se <b>Sevak ki profile</b> · 👣 <b>Vihar button</b> se WhatsApp reminder · profile mein <b>Anniversary</b>.')
    + toc
    + '<p style="text-align:center; font-family:var(--display); font-weight:800; font-size:10pt; color:var(--saffron-deep); margin-top:auto; margin-bottom:2mm">મને સેવા શ્રમણની મળજો રે…</p>'))

captain_cover = cover('CAPTAIN GUIDE', 'CAPTAINS AUR VICE CAPTAINS KE LIYE · STEP BY STEP',
                      'Apne Vihar<br>Sevakon ka<br>Record Rakhein<span style="color:var(--saffron)">.</span>',
                      'Routes banayein, Sevak jodein, har Vihar record aur approve karein, aur group ka Sankalp follow karein, apne phone se.',
                      'Vihar Captain &amp; Vice Captain')

# =============================================================================================== SEVAK GUIDE
SL = 'Sevak Guide (Hinglish)'
S = []

S.append(('q-install', 'Step 1', 'Install karein &amp;<em>sign in karein.</em>',
    site_card('Captain ke bheje WhatsApp message mein bhi yahi link hai.') + install_cards()
    + grid('1fr 44mm',
           stack(card('Sign in', '<b>Username:</b> Captain ne WhatsApp par bheja hai (jaise <b>rahulshah</b>).<br><b>Password:</b> aapka mobile number.<br>Bhool gaye? <b>Forgot Password?</b> dabayein; Captain reset kar denge.'),
                 note('<b>Bhasha:</b> app Gujarati mein khul sakta hai; upar <b>文A</b> dabakar English ya हिंदी chunein. <b>Notifications Allow</b> karein, taaki Vihar ki khabar turant mile.'), gap=2),
           phone('login', 74, '<b>Sign in</b>'), gap=4, align='center')))

S.append(('q-home', 'Home', 'Aapki<em>home screen.</em>',
    '<div class="pair">' + phone('sevak-home', 96, '<b>Home</b>') + phone('sevak-more', 96, '<b>More</b> menu') + '</div>'
    + stack(card(ui('Add Vihar'), 'Bada orange button: Vihar ke baad entry bharne ke liye.'),
            card('My Sankalp', 'Ring dikhati hai saal ke target mein se kitne Vihar ho gaye.'),
            card('Upcoming Vihar', f'Captain ka bheja agla Vihar. Judna ho to {ui("I&#39;m Interested")}.'),
            card('Neeche ki bar', f'{ui("Home")}, {ui("My Vihars")} (aapke saare Vihar) aur {ui("More")}: Group Analytics, VChat, Contacts, Notifications.'), gap=2)))

S.append(('q-profile', 'Steps 2 &amp; 3', 'Profile &amp;<em>Sankalp.</em>',
    '<h3 style="color:var(--saffron-deep)">2 · Apni profile poori karein</h3>'
    + grid('1fr 46mm',
           stack('<div class="card"><div style="display:flex; flex-direction:column; gap:1.4mm; font-size:8.5pt; color:var(--ink-2);"><span>☐ <b>Profile photo</b> (photo par camera)</span><span>☐ <b>Date of birth</b></span><span>☐ <b>Blood group</b></span><span>☐ <b>Family emergency</b> naam aur number</span><span>☐ <b>Occupation</b> aur <b>Address</b></span><span>☐ <b>Vihar Type</b>: Internal / Highway / Both</span><span>☐ <b>Seva Preference</b>: Walking, Car Seva (Updhi), Wheelchair Seva</span></div></div>'
           , note('<b>Kyun:</b> emergency mein family ko turant call ho sake, aur Captain sahi Seva ke liye bula sakein.'), gap=2),
           phone('profile', 76, 'Ring <b>100%</b> tak bharein'), gap=4, align='center')
    + '<h3 style="color:var(--saffron-deep); margin-top:1mm">3 · Saal ka Sankalp set karein</h3>'
    + grid('1fr 48mm',
           stack(step(1, '', 'Sign in karte hi app poochta hai: <b>Set your Sankalp</b>', True),
                 step(2, '', 'Is Vihar Year mein kitne Vihar karenge, likhein, ya <b>5, 12, 25, 50</b> dabayein', True),
                 step(3, '', f'{ui("Save Sankalp")}. Baad mein Profile → My Sankalp → Edit', True), gap=2.2),
           '<div class="fig"><img src="assets/screens-lekha/sankalp-popup.png" alt="Set your Sankalp pop-up" style="width:48mm; border-radius:3mm; box-shadow:0 1.5mm 4mm rgba(60,30,10,.18)"><p class="cap"><b>Sankalp</b> pop-up</p></div>', gap=4, align='center')))

S.append(('q-vihar', 'Step 4', 'Vihar entry<em>steps 1–2</em>',
    f'<p class="intro">Vihar ke baad Home par {ui("Add Vihar")}. Pehle upar ka box padhein, phir 4 chhote steps.</p>'
    + '<div class="pair">' + phone('sevak-entry-1', 96, '<b>1 · Date &amp; Type</b>') + phone('entry-2', 96, '<b>2 · Vihar Of &amp; Route</b>') + '</div>'
    + stack(card('1 · Date &amp; Type', '<b>Date</b> (default aaj), <b>Morning / Evening</b>, aur <b>Internal / Highway</b>. Phir <b>Next</b>.'),
            card('2 · Vihar Of &amp; Route', '<b>Sadhu</b>, <b>Sadhvi</b> ya <b>Mumukshu</b> par tap karke sankhya likhein. <b>From</b> aur <b>To</b> chunein; km apne aap aata hai. Phir <b>Next</b>.'), gap=2)))

S.append(('q-vihar-2', 'Step 4', 'Vihar entry<em>steps 3–4</em>',
    '<div class="pair">' + phone('entry-3', 96, '<b>3 · Seva Requirements</b>') + phone('entry-4', 96, '<b>4 · Instructions &amp; Review</b>') + '</div>'
    + stack(card('3 · Sevaks', 'Search mein naam likhkar saath chalne wale <b>har Sevak</b> ko add karein. Wheelchair / Car Seva (Updhi) thi to <b>Yes</b>.'),
            card('4 · Review', 'Samuday, Mukhya Bhagwant, Notes, aur chahein to <b>Vihar Photo</b> (camera / gallery). Phir <b>Submit Entry</b>.'), gap=2)
    + '<div class="card" style="background:var(--saffron); border-color:var(--saffron);"><h3 style="color:#fff">Ek Vihar = ek entry</h3><p class="small" style="color:#fff">Sirf <b>ek Sevak</b> sabke liye submit kare aur sabke naam add kare. Baaki log dobara submit na karein.</p></div>'))

S.append(('q-after', 'Step 4', 'Submit ke<em>baad.</em>',
    STATUS_SVG.format(h=36, a='Submit kiya', b='Captain ke paas', c='stats mein judta', d='aapko khabar')
    + grid('1fr 52mm',
           stack('<p class="small" style="font-size:9.4pt">Captain ke approve karne tak <span class="ui">My Vihars</span> mein <span class="tag amber">Pending Captain Approval</span> dikhta hai.</p>',
                 card('Approve hone par', 'Vihar aapke km, Vihar count, rank aur Sankalp mein judta hai.'),
                 card('Card se share', 'Har Vihar card par <b>Save</b> (image) aur <b>WhatsApp</b>.'), gap=2.4),
           phone('my-vihars', 108, '<b>My Vihars</b>, pending entry ke saath'), gap=4, align='center')
    + note('<b>Galat entry?</b> Captain ko batayein, woh edit kar sakte hain. <b>Kaafi der se pending?</b> Captain ko yaad dilayein.')))

S.append(('q-notify', 'Alerts', 'Aane wale Vihar<em>ki khabar.</em>',
    grid('61mm 1fr',
         phone('upcoming-card', 124, '<b>More → Notifications</b>'),
         stack(card('Upcoming Vihar', f'Captain date, time, route aur Bhagwant ki details bhejte hain. Judna ho to {ui("I&#39;m Interested")}; kaun-kaun aa raha hai, woh bhi dikhta hai.', 'Turant'),
               card('Vihar reminder', 'Kai din se Vihar nahi kiya to ek yaad.', 'Subah 9'),
               card('Aapke Vihar', 'Entry approve ya reject hone par, aur Captain aisa Vihar darj karein jisme aap hon.', 'Usi samay'),
               card('VChat', 'Group mein naya message.', 'More'), gap=2.2), gap=4)
    + note('<b>Notifications band hain?</b> Profile → Push Notifications → Enable, aur phone Settings → Apps → SSG → Notifications → On.')))

S.append(('q-share', 'Step 5', 'Contacts &amp;<em>Seva card.</em>',
    '<div class="pair">' + phone('contacts', 92, '<b>More → Contacts</b>') + phone('share-sheet', 92, '<b>Share your Seva</b>') + '</div>'
    + stack(card('Turant sampark', 'Emergency contacts aur Sevak directory: naam search karein, hara <b>WhatsApp</b> ya neela <b>Call</b>.'),
            card('Apna Seva card', 'Home par Stats ke paas share badge → card chunein (Vihars, Distance, Sankalp, Year) → <b>Story 9:16</b> ya <b>Square 1:1</b> → <b>Share</b> → WhatsApp Status.'), gap=2)
    + """<div class="card" style="background:#1F1A17; border-color:#1F1A17; flex-direction:row; align-items:center; gap:4mm;">
    <div style="flex:1">
      <p style="color:#fff; font-family:var(--display); font-weight:800; font-size:10pt;">Madad chahiye?</p>
      <p style="color:#E8DFD5; font-size:8.2pt; margin-top:.8mm; line-height:1.5">Guide &amp; Demo: <b style="color:#fff">Shraman Seva Group</b><br><span style="color:#25D366; font-weight:700">+91 98241 12292</span><br>Technical Support: <b style="color:#fff">Vishwa Shah</b><br><span style="color:#25D366; font-weight:700">+91 95945 03214</span></p>
    </div>
    <div style="text-align:center; flex:none;"><div style="background:#fff; border-radius:2mm; padding:1.5mm; width:22mm; height:22mm;"><img src="assets/qr-ssg-site.svg" alt="QR code for ssg.vjas.in" style="width:100%;height:100%"></div><p style="color:#E8DFD5; font-size:6.8pt; margin-top:1mm">ssg.vjas.in</p></div>
  </div>"""))

sevak_cover = cover('SEVAK GUIDE', 'SEVAKS AUR SEVIKAS KE LIYE · AASAAN STEPS',
                    '<span style="font-size:25pt">Har Vihar<br>Record Karein &amp;<br>Sabko Inspire Karein<span style="color:var(--saffron)">.</span></span>',
                    'App install karein, profile poori karein, Sankalp set karein, Vihar submit karein aur apni Seva share karein.',
                    'Vihar Sevaks &amp; Sevikas')

# =============================================================================================== write + print
for name, pages, label, cov in [('ssg-captain-guide-hinglish', C, CL, captain_cover), ('ssg-sevak-guide-hinglish', S, SL, sevak_cover)]:
    title = f'SSG {label}'
    html = build(pages, label, title, cov)
    for bad in ('vSeva', 'VJAS', 'vseva', 'play.google'):
        # the footer's VJAS wordmark is the one deliberate exception
        assert bad not in html.replace(VJAS_MARK, '').replace('screens-lekha', '').replace(SITE, '').replace(SITE.upper(), ''), f'{name}: "{bad}" found'
    p = here / f'{name}.html'
    p.write_text(html, encoding='utf-8')
    pdf = here / ('SSG Captain Guide.pdf' if name.startswith('ssg-captain') else 'SSG Sevak Guide.pdf')
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--virtual-time-budget=15000',
                    f'--print-to-pdf={pdf}', p.as_uri()], check=True, capture_output=True)
    print('ok ->', pdf.name, f'({len(pages) + 1} pages)')
