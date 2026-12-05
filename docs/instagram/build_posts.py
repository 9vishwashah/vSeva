# vSeva Instagram carousels (Hinglish), Lekha design.
#   python docs/instagram/build_posts.py [slug ...]      (no slug: every post)
# Each post is drawn as ONE wide canvas (slides x 1080 by 1350) so the road, its milestones and anything that crosses
# a slide edge line up exactly when the carousel is swiped; Chrome renders it, then it is cut into 1080 x 1350 slides:
#   docs/instagram/out/<slug>/01.jpg, 02.jpg ...   plus out/<slug>/_strip.jpg (the whole carousel, small)
# Screens in assets/screens are the real app with sample data (no real names or numbers).
import html as H
import json
import pathlib
import re
import subprocess
import sys

from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
REPO = HERE.parent.parent
OUT = HERE / 'out'
BUILD = HERE / 'build'
CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
SW, SH = 1080, 1350          # one slide
ROAD_TOP = 1196              # the road band (bottom of every slide)
DEMO = '+91 93245 03214'     # Guide & demo (Alpesh Shah), as in the guides and the website
FONTS = (REPO / 'public' / 'vseva-site' / 'fonts').as_uri()

# ------------------------------------------------------------------------------------------------ design tokens
INK, INK2, INK3 = '#1D1D1B', '#57534B', '#6F6A60'
CANVAS, SURFACE, SUNKEN, LINE = '#F2EEE7', '#FBFAF7', '#E9E3D8', '#DDD5C7'
SAFFRON, SAFF600, SAFF700, SAFF50, SAFF100, SAFF200 = '#E8730C', '#CF6409', '#A44E07', '#FFF4EA', '#FCE2CC', '#F8C49A'
BLOCK = {'sky': '#9ED6DF', 'tea': '#245E55', 'lavender': '#808BC5', 'mustard': '#EAC119', 'pink': '#EAA7C7', 'seashell': '#EAE4DA'}
WA = '#25D366'

CSS = f"""
*{{box-sizing:border-box;margin:0;padding:0}}
@font-face{{font-family:'Bri';src:url('{FONTS}/BricolageGrotesque.woff2') format('woff2');font-weight:600 900}}
@font-face{{font-family:'Geist';src:url('{FONTS}/Geist.woff2') format('woff2');font-weight:100 900}}
@font-face{{font-family:'GMono';src:url('{FONTS}/GeistMono.woff2') format('woff2');font-weight:100 900}}
html,body{{background:{CANVAS}}}
body{{position:relative;height:{SH}px;overflow:hidden;font-family:'Geist','Nirmala UI',sans-serif;color:{INK};-webkit-font-smoothing:antialiased}}
.slide{{position:absolute;top:0;width:{SW}px;height:{SH}px}}
.abs{{position:absolute}}
.hdr{{position:absolute;left:64px;right:64px;top:52px;height:76px;display:flex;align-items:center;justify-content:space-between}}
.hdr img{{height:96px}}
.tag{{font:600 24px/1 'GMono';letter-spacing:.05em;text-transform:uppercase;color:{INK2};background:{SURFACE};box-shadow:inset 0 0 0 2px {LINE};border-radius:999px;padding:16px 24px}}
.eyebrow{{display:inline-flex;align-self:flex-start;align-items:center;gap:12px;font:700 27px/1 'Geist';letter-spacing:.08em;text-transform:uppercase;color:{SAFF700};background:{SAFF100};border-radius:999px;padding:15px 26px}}
.h1{{font-family:'Bri';font-weight:800;letter-spacing:-.035em;line-height:.96;color:{INK}}}
.h1 em{{font-style:normal;color:{SAFFRON}}}
.body{{font:500 40px/1.32 'Geist';color:{INK2};letter-spacing:-.01em}}
.body b{{color:{INK};font-weight:700}}
.txt{{position:absolute;left:72px;top:170px;width:936px;display:flex;flex-direction:column;gap:30px}}
/* road */
.road{{position:absolute;left:0;top:{ROAD_TOP}px;height:{SH-ROAD_TOP}px;background:{INK};z-index:30}}
.lane{{position:absolute;left:0;right:0;top:74px;height:8px;background:repeating-linear-gradient(90deg,{BLOCK['mustard']} 0 54px,transparent 54px 96px);opacity:.9}}
.stone{{position:absolute;bottom:58px;width:112px;height:140px;border-radius:56px 56px 18px 18px;background:{SURFACE};overflow:hidden;box-shadow:0 14px 30px rgba(0,0,0,.35);z-index:31;text-align:center}}
.stone .cap{{height:54px;background:{SAFFRON};color:#fff;font:800 18px/54px 'Geist';letter-spacing:.12em}}
.stone .n{{font:800 60px/84px 'Bri';color:{INK};letter-spacing:-.04em}}
.stone .w{{font:800 26px/84px 'Bri';color:{INK};letter-spacing:-.01em}}
.roadlabel{{position:absolute;top:44px;height:68px;display:flex;align-items:center;gap:14px;padding:0 26px 0 22px;border-radius:999px;background:{INK};z-index:31}}
.roadlabel .k{{font:600 24px/1 'GMono';letter-spacing:.06em;color:{SAFF200}}}
.roadlabel .v{{font:700 30px/1 'Geist';color:{BLOCK['seashell']}}}
.swipe{{position:absolute;right:64px;top:42px;height:72px;display:flex;align-items:center;gap:12px;padding:0 30px;border-radius:999px;background:{SAFFRON};color:#fff;font:800 30px/1 'Geist';z-index:31}}
.handle{{position:absolute;right:64px;top:42px;height:72px;display:flex;align-items:center;gap:12px;padding:0 28px;border-radius:999px;background:{BLOCK['seashell']};color:{INK};font:800 30px/1 'Geist';z-index:31}}
/* phone: iPhone 17 Pro frame (public/vseva-site/iphone-17-pro-896.webp, "iPhone 17 Mockups" by Max Rudberg, CC BY 4.0).
   On its 448 x 916 canvas the see-through screen is at x 24, y 21, 402 x 874: exactly one captured app screen. */
.phone{{position:absolute;z-index:5;transform-origin:50% 0;filter:drop-shadow(0 40px 46px rgba(29,29,27,.26)) drop-shadow(0 12px 16px rgba(29,29,27,.16))}}
.phone.flow{{position:relative;flex:none}}
.phone .scr{{position:absolute;left:5.357%;top:2.293%;width:89.732%;height:95.415%;overflow:hidden;border-radius:14% / 6.5%;background:#fff}}
.phone .scr img{{position:absolute;left:0;display:block;width:100%;height:auto}}
.phone .sb{{position:absolute;left:0;top:0;width:100%;display:flex;align-items:center;justify-content:space-between;font-family:'Geist';font-weight:700;letter-spacing:-.01em}}
.phone .scr::after{{content:'';position:absolute;inset:0;background:linear-gradient(118deg,rgba(255,255,255,.14) 0%,rgba(255,255,255,.03) 26%,rgba(255,255,255,0) 44%)}}
.phone .frame{{position:absolute;inset:0;width:100%;height:100%}}
.ring{{position:absolute;border:6px solid {SAFFRON};border-radius:24px;box-shadow:0 0 0 12px rgba(232,115,12,.22);z-index:6}}
.ringlabel{{position:absolute;white-space:nowrap;background:{SAFFRON};color:#fff;font:800 28px/1 'Geist';padding:14px 22px;border-radius:999px;z-index:7;box-shadow:0 10px 24px rgba(207,100,9,.35)}}
/* chips (left column next to a phone) */
.chips{{position:absolute;left:72px;width:390px;display:flex;flex-direction:column;gap:18px;z-index:8}}
.chip{{display:flex;gap:16px;align-items:flex-start;background:{SURFACE};border-radius:30px;padding:26px 26px;font:650 33px/1.2 'Geist';color:{INK};box-shadow:0 2px 0 {LINE}}}
.chip i{{flex:none;width:44px;height:44px;border-radius:50%;background:{SAFF100};color:{SAFF700};font:800 24px/44px 'Bri';text-align:center;font-style:normal;margin-top:-2px}}
.card{{background:{SURFACE};border-radius:40px;box-shadow:0 2px 0 {LINE}}}
.pill{{display:inline-flex;align-items:center;gap:12px;border-radius:999px;font:800 30px/1 'Geist';padding:20px 30px}}
.mono{{font-family:'GMono'}}
"""

ARROW = '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
CHECK = '<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
CROSS = '<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
PLAY = '<svg width="{s}" height="{s}" viewBox="0 0 24 24"><path d="M4 3.5v17c0 .8.9 1.3 1.6.9l14.6-8.5c.7-.4.7-1.4 0-1.8L5.6 2.6C4.9 2.2 4 2.7 4 3.5z" fill="currentColor"/></svg>'
APPLE = '<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="currentColor"><path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.4.8c1.4 0 2.3-1.2 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4.1zM13.9 4.9c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.1.1 2.3-.6 3-1.5z"/></svg>'
WAICON = '<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="currentColor"><path d="M17.5 14.4c-.3-.1-1.8-.9-2-1-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.8-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.2-.3-.3-.6-.4zM12 21.8a9.9 9.9 0 01-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.9 9.9 0 1112 21.8zm8.4-18.3A11.8 11.8 0 0012 0C5.5 0 .2 5.3.2 11.9c0 2.1.5 4.1 1.6 5.9L0 24l6.3-1.7a11.9 11.9 0 005.7 1.4c6.6 0 11.9-5.3 11.9-11.9 0-3.2-1.2-6.2-3.5-8.3z"/></svg>'
BELL = '<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 1112 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 003.4 0"/></svg>'
CLOCK = '<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>'


def ic(svg, s=30):
    return svg.format(s=s)


def esc(s):
    return H.escape(s, quote=True)


def md(s):
    """*word* -> saffron emphasis, **word** -> bold; everything else escaped."""
    s = esc(s)
    s = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', s)
    return re.sub(r'\*(.+?)\*', r'<em>\1</em>', s)


# ------------------------------------------------------------------------------------------------ building blocks
# A real iPhone has a status bar over the top of every app: the screens were captured without one, so each sits
# under a drawn status bar (time, signal, wifi, battery) in the screen's own top colour, as on a phone.
SB = 50                               # status bar height, screen css px
_sbcol = {}


OWN_SB = {'idcard'}                    # captured with a status bar of its own


def status_bar(src, k):
    if src in OWN_SB:
        return ''
    if src not in _sbcol:
        im = Image.open(HERE / 'assets' / 'screens' / f'{src}.jpg').convert('RGB')
        r, g, b = im.getpixel((6, 4))
        _sbcol[src] = (f'#{r:02x}{g:02x}{b:02x}', '#fff' if (r * 299 + g * 587 + b * 114) / 1000 < 128 else '#111')
    bg, fg = _sbcol[src]
    icons = (f'<svg width="{62 * k:.0f}" height="{13 * k:.0f}" viewBox="0 0 62 13" fill="{fg}">'
             '<rect x="0" y="8" width="3" height="5" rx="1"/><rect x="4.5" y="6" width="3" height="7" rx="1"/>'
             '<rect x="9" y="3.5" width="3" height="9.5" rx="1"/><rect x="13.5" y="1" width="3" height="12" rx="1"/>'
             '<path d="M28.5 12.4l2.2-2.3a3.2 3.2 0 0 0-4.4 0zM24.6 8.3l1.3 1.3a4.3 4.3 0 0 1 5.2 0l1.3-1.3a6.2 6.2 0 0 0-7.8 0zM22.4 6.1l1.3 1.3a7.4 7.4 0 0 1 9.6 0l1.3-1.3a9.3 9.3 0 0 0-12.2 0z"/>'
             f'<rect x="38.5" y=".8" width="20" height="11.4" rx="3.4" fill="none" stroke="{fg}" stroke-opacity=".4"/>'
             '<rect x="40.3" y="2.6" width="16.4" height="7.8" rx="2"/><path d="M60 4.5v4a2 2 0 0 0 0-4z" opacity=".45"/></svg>')
    return (f'<div class="sb" style="height:{SB * k:.1f}px;background:{bg};color:{fg};padding:{6 * k:.0f}px {30 * k:.0f}px 0 {42 * k:.0f}px;'
            f'font-size:{16 * k:.1f}px"><span>9:41</span>{icons}</div>')


def phone(src, x=None, y=None, w=480, tilt=0, hl=()):
    """A real app screen in the iPhone frame, never cropped or scaled out of shape. x/y None = in the page flow.
    hl: (x, y, w, h, label[, 'above'|'below']) in the screen's own css px (402 x 874), drawn as rings."""
    k = w / 448                      # frame px -> slide px; the screen is 402 css px wide on a 448 canvas
    h = round(916 * k)
    rings = ''
    for r in hl:
        hx, hy, hw, hh = r[:4]
        label = r[4] if len(r) > 4 else ''
        pos = r[5] if len(r) > 5 else 'above'
        L, T = (24 + hx) * k - 12, (21 + SB + hy) * k - 12
        W_, H_ = hw * k + 24, hh * k + 24
        rings += f'<div class="ring" style="left:{L:.0f}px;top:{T:.0f}px;width:{W_:.0f}px;height:{H_:.0f}px"></div>'
        if label:
            ly = T - 70 if pos == 'above' else T + H_ + 14
            rings += f'<div class="ringlabel" style="left:{L + W_ / 2:.0f}px;top:{ly:.0f}px;transform:translateX(-50%)">{esc(label)}</div>'
    place = 'class="phone flow" style="' if x is None else f'class="phone" style="left:{x}px;top:{y}px;'
    return (f'<div {place}width:{w}px;height:{h}px;transform:rotate({tilt}deg)">'
            f'<div class="scr"><img src="assets/screens/{src}.jpg" style="top:{(0 if src in OWN_SB else SB) * k:.1f}px">{status_bar(src, k)}</div>'
            f'<img class="frame" src="assets/iphone-frame.png">{rings}</div>')


def header(tag):
    return f'<div class="hdr"><img src="assets/vseva-logo.png"><span class="tag">{esc(tag)}</span></div>'


def text_block(eyebrow, title, body='', size=96, top=170, width=936, body_size=40, body_w=None):
    eb = f'<span class="eyebrow">{esc(eyebrow)}</span>' if eyebrow else ''
    bd = f'<p class="body" style="font-size:{body_size}px;{f"max-width:{body_w}px" if body_w else ""}">{md(body)}</p>' if body else ''
    return (f'<div class="txt" style="top:{top}px;width:{width}px">{eb}'
            f'<h1 class="h1" style="font-size:{size}px">{md(title)}</h1>{bd}</div>')


def chips(items, top, left=72, width=390):
    out = ''.join(f'<div class="chip"><i>{i + 1}</i><span>{md(t)}</span></div>' for i, t in enumerate(items))
    return f'<div class="chips" style="top:{top}px;left:{left}px;width:{width}px">{out}</div>'


def install_card(top):
    return f"""
<div class="abs card" style="left:72px;top:{top}px;width:936px;padding:38px 44px;display:flex;gap:40px;align-items:center">
  <div style="flex:1">
    <div class="pill" style="background:{INK};color:#fff;padding:18px 28px">{ic(PLAY, 30)} Android</div>
    <p class="h1" style="font-size:58px;margin-top:26px">Google Play mein <em>“vSeva”</em> search karein</p>
    <p class="body" style="margin-top:18px;font-size:34px">Install dabayein, phir Open. Notifications <b>Allow</b> karein.</p>
  </div>
  <div style="flex:none;width:250px;text-align:center">
    <div style="background:#fff;border-radius:30px;padding:18px"><img src="assets/qr-play-store.svg" style="width:214px;display:block"></div>
    <p class="mono" style="font-size:22px;color:{INK3};margin-top:14px;letter-spacing:.04em">SCAN KARKE INSTALL</p>
  </div>
</div>
<div class="abs" style="left:72px;top:{top + 412}px;width:936px;padding:34px 44px;border-radius:40px;background:{BLOCK['lavender']};color:{INK}">
  <div class="pill" style="background:{INK};color:#fff;padding:18px 28px">{ic(APPLE, 30)} iPhone</div>
  <p class="h1" style="font-size:52px;margin-top:24px">Safari mein <em style="color:#fff">vseva.vjas.in</em> kholein</p>
  <p class="body" style="margin-top:14px;font-size:34px;color:{INK}">Share ↑ → <b>Add to Home Screen</b> → Add</p>
</div>"""


def wa_bubble(top, lines, hl=()):
    rows = ''
    for i, ln in enumerate(lines):
        t = esc(ln)
        t = re.sub(r'\*(.+?)\*', r'<b>\1</b>', t) if ln else '&nbsp;'
        mark = f'background:{SAFF100};box-shadow:0 0 0 6px {SAFF100};border-radius:6px;' if i in hl else ''
        rows += f'<div style="{mark}">{t}</div>'
    return f"""
<div class="abs" style="left:72px;top:{top}px;width:936px;border-radius:44px;background:#E7DED0;padding:40px 44px 48px">
  <div style="display:flex;align-items:center;gap:18px;margin-bottom:28px">
    <div style="width:72px;height:72px;border-radius:50%;background:{SAFFRON};color:#fff;font:800 30px/72px 'Bri';text-align:center">VM</div>
    <div><p style="font:700 32px/1.1 'Geist'">Vijay Mehta (Captain)</p><p style="font:500 24px/1.4 'Geist';color:{INK3}">WhatsApp</p></div>
    <div style="margin-left:auto;color:{WA}">{ic(WAICON, 54)}</div>
  </div>
  <div style="background:#fff;border-radius:6px 34px 34px 34px;padding:30px 34px;font:500 31px/1.42 'Geist';color:{INK};box-shadow:0 2px 0 rgba(0,0,0,.06)">{rows}
    <div style="text-align:right;font:500 22px/1 'Geist';color:{INK3};margin-top:6px">9:41 AM</div>
  </div>
</div>"""


def notif(top, left, width, app, title, line, when='abhi', tone=SAFFRON):
    return f"""
<div class="abs" style="left:{left}px;top:{top}px;width:{width}px;border-radius:38px;background:rgba(251,250,247,.96);padding:28px 32px;box-shadow:0 30px 60px -24px rgba(29,29,27,.45);display:flex;gap:22px;align-items:flex-start">
  <div style="flex:none;width:76px;height:76px;border-radius:22px;background:#fff;box-shadow:inset 0 0 0 2px {LINE};display:flex;align-items:center;justify-content:center"><img src="assets/vseva-logo.png" style="width:66px"></div>
  <div style="flex:1;min-width:0">
    <div style="display:flex;justify-content:space-between;font:600 23px/1 'Geist';color:{INK3};letter-spacing:.02em"><span>{esc(app)}</span><span>{esc(when)}</span></div>
    <p style="font:800 32px/1.2 'Geist';margin-top:12px;color:{INK}">{esc(title)}</p>
    <p style="font:500 29px/1.3 'Geist';margin-top:6px;color:{INK2}">{esc(line)}</p>
  </div>
</div>"""


def cta(title, steps, extra='', title_size=104):
    rows = ''.join(
        f'<div style="display:flex;align-items:center;gap:26px"><span style="flex:none;width:76px;height:76px;border-radius:50%;background:{SAFFRON};color:#fff;font:800 40px/76px \'Bri\';text-align:center">{i + 1}</span>'
        f'<span style="font:700 40px/1.2 \'Geist\';color:{INK}">{md(t)}</span></div>' for i, t in enumerate(steps))
    return f"""
<div class="txt" style="top:170px"><span class="eyebrow">Aaj hi shuru karein</span><h1 class="h1" style="font-size:{title_size}px">{md(title)}</h1></div>
<div class="abs" style="left:72px;top:{520 if title_size >= 100 else 480}px;width:936px;display:flex;flex-direction:column;gap:24px">{rows}</div>
<div class="abs" style="left:72px;top:820px;width:936px;height:270px;border-radius:44px;background:{INK};color:#fff;display:flex;align-items:center;gap:36px;padding:0 40px">
  <div style="flex:none;background:#fff;border-radius:28px;padding:14px"><img src="assets/qr-play-store.svg" style="width:196px;display:block"></div>
  <div style="flex:1;display:flex;flex-direction:column;gap:18px">
    <div style="display:flex;align-items:center;gap:14px;font:800 36px/1 'Geist'">{ic(PLAY, 34)} Google Play: vSeva</div>
    <div style="display:flex;align-items:center;gap:14px;font:600 30px/1 'Geist';color:{BLOCK['seashell']}">{ic(APPLE, 32)} iPhone: vseva.vjas.in</div>
    <div style="display:flex;align-items:center;gap:14px;font:600 30px/1 'Geist';color:{SAFF200}">{ic(WAICON, 32)} Demo: {DEMO}</div>
  </div>
</div>{extra}"""


# ------------------------------------------------------------------------------------------------ the posts
# Each slide: dict(kind, ...). The road under each slide shows a milestone: 'START' on the cover, numbers on step
# slides (counted in order), a flag on the last slide. `label` is the short road label.
POSTS = []


def post(slug, tag, caption, slides):
    POSTS.append(dict(slug=slug, tag=tag, caption=caption, slides=slides))


def cover(eyebrow, title, sub, phone_src=None, scroll=0, size=138, extra='', tilt=6, px=590, py=640, pw=450):
    html = text_block(eyebrow, title, sub, size=size, top=180, width=940, body_size=42, body_w=500 if phone_src else None)
    if phone_src:
        html += phone(phone_src, px, py, w=pw, tilt=tilt)
    return dict(kind='cover', html=html + extra, label='Swipe karein')


def step(label, eyebrow, title, body='', shot=None, scroll=0, hl=(), items=None, size=88, phone_top=None, phone_x=None,
         pw=470, extra='', number=True, text_top=170, chips_top=None):
    # scroll / phone_top / phone_x / chips_top: older layout options, no longer used (screens are always shown whole)
    eb = f'<span class="eyebrow">{esc(eyebrow)}</span>' if eyebrow else ''
    left = ''
    if body:
        left += f'<p class="body" style="font-size:36px">{md(body)}</p>'
    if items:
        left += ''.join(f'<div class="chip"><i>{i + 1}</i><span>{md(t)}</span></div>' for i, t in enumerate(items))
    row = ''
    if shot:
        col = f'<div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:20px;padding-top:6px">{left}</div>' if left else ''
        row = (f'<div style="display:flex;gap:34px;align-items:flex-start;justify-content:{"space-between" if left else "center"}">'
               f'{col}{phone(shot, w=pw, hl=hl)}</div>')
    elif left:
        row = f'<div style="display:flex;flex-direction:column;gap:20px">{left}</div>'
    html = (f'<div class="txt" style="top:{text_top}px;gap:34px">{eb}<h1 class="h1" style="font-size:{size}px">{md(title)}</h1>{row}</div>')
    return dict(kind='step' if number else 'plain', html=html + extra, label=label)


def custom(label, html, number=True):
    return dict(kind='step' if number else 'plain', html=html, label=label)


def last(html, label='Follow @vseva.app'):
    return dict(kind='last', html=html, label=label)


# ---------- 01 Pehle vs Ab (intro / hook)
notes = [('Diary mein naam aur km likhna', BLOCK['mustard'], -4, 72, 560), ("WhatsApp par “Kal kaun aa raha hai?”", BLOCK['pink'], 3, 548, 520),
         ('Saal ke end mein Excel ka jhanjhat', BLOCK['sky'], 2, 92, 850), ('Kisne kitni Seva ki? Kisi ko pata nahi.', BLOCK['lavender'], -3, 560, 820)]
notes_html = ''.join(
    f'<div class="abs" style="left:{x}px;top:{y}px;width:430px;height:270px;background:{c};border-radius:18px;transform:rotate({r}deg);padding:38px 36px;box-shadow:0 26px 40px -22px rgba(29,29,27,.45)">'
    f'<p class="h1" style="font-size:44px;line-height:1.08">{esc(t)}</p>'
    f'<div style="position:absolute;right:26px;bottom:22px;width:62px;height:62px;border-radius:50%;background:{INK};color:#fff;display:flex;align-items:center;justify-content:center">{ic(CROSS, 34)}</div></div>'
    for t, c, r, x, y in notes)
post('01-pehle-vs-ab', 'vSeva', 'Vihar Seva ka hisaab, ab ek app mein', [
    cover('Vihar Seva Groups ke liye', 'Vihar ka *hisaab*, ab diary mein nahi.', 'Swipe karein aur dekhiye, vSeva kaise kaam aata hai.', 'sevak-home', size=132),
    custom('Pehle', text_block('Pehle', 'Pehle aisa *hota tha*…', size=104) + notes_html, number=False),
    step('Ab', 'Ab vSeva ke saath', 'Har Vihar, *1 minute* mein record.', 'Vihar ke baad app kholein, **Add Vihar** dabayein. Bas.',
         'sevak-home', hl=[(16, 231, 370, 48, 'Add Vihar')], items=['Distance apne aap aati hai', 'Captain approve karte hain', 'Sab record ek jagah']),
    step('Captain', 'Captain ke liye', 'Poora group, *ek screen* par.', 'Kitne km, kitne Vihar, kitne Bhagwant ki Seva, kaun active hai.',
         'dashboard', items=['Approvals', 'PDF / Excel reports', 'Upcoming Vihar alert']),
    step('Sevak', 'Sevak ke liye', 'Apni Seva *dekhein* aur share karein.', 'Sankalp ring, day streak, rank aur sundar Seva card.',
         'share-sheet', items=['My Sankalp', 'Day Streak', 'Seva Card']),
    last(cta('Apne group ko *vSeva* par laayein.', ['Play Store se **vSeva** install karein', '**Create Captain Account** dabayein', 'Sevaks add karein. Bas!'],
             extra=f'<div class="abs mono" style="left:72px;top:820px;font-size:24px;color:{INK3};letter-spacing:.05em"></div>')),
])

# ---------- 02 How to Onboard (Captain)
approval_card = f"""
<div class="abs card" style="left:220px;top:650px;width:788px;padding:40px 52px 40px;text-align:center;border-radius:48px;box-shadow:0 40px 80px -30px rgba(29,29,27,.35)">
  <div style="width:130px;height:130px;margin:0 auto;border-radius:50%;background:{SAFF100};color:{SAFFRON};display:flex;align-items:center;justify-content:center">{ic(CLOCK, 70)}</div>
  <p class="h1" style="font-size:64px;margin-top:26px">Request Submitted!</p>
  <p class="body" style="font-size:31px;margin-top:16px">vSeva team har group ko khud verify karti hai.</p>
  <div style="position:relative;margin-top:34px;height:98px;border-radius:999px;background:{WA};color:#fff;display:flex;align-items:center;justify-content:center;gap:16px;font:800 34px/1 'Geist'">{ic(WAICON, 40)} Send request for approval
    <div style="position:absolute;inset:-16px;border:6px solid {SAFFRON};border-radius:999px;box-shadow:0 0 0 12px rgba(232,115,12,.22)"></div></div>
</div>"""
checklist = ''.join(
    f'<div style="display:flex;align-items:center;gap:22px;background:{SURFACE};border-radius:28px;padding:22px 28px;font:700 36px/1.15 \'Geist\'">'
    f'<span style="flex:none;width:58px;height:58px;border-radius:50%;background:{BLOCK["tea"]};color:#fff;display:flex;align-items:center;justify-content:center">{ic(CHECK, 32)}</span>{esc(t)}</div>'
    for t in ['Captain account approve hua', 'Routes add kiye', 'Sevaks add kiye', 'Emergency contacts add kiye'])
post('02-group-onboard', 'vSeva Seekho · Captain', 'How to Onboard? Apne group ko vSeva par kaise laayein', [
    cover('How to Onboard?', 'Apne group ko vSeva par *kaise laayein?*', 'Captain ke liye, 7 aasaan steps.', 'register', size=124),
    custom('Install', text_block('Step 1', 'vSeva *install* karein.', size=104) + install_card(370)),
    step('Sign-up', 'Step 2', '*Create Captain Account* dabayein.', 'Sign-in screen par, neeche.', 'login',
         hl=[(40, 673, 322, 47, 'Yahan dabayein')], pw=400),
    step('Details', 'Step 3', 'Group ki *details* bharein.', 'Captain, Vice Captain, Sangh aur group ka naam, address. Phir Submit.',
         'register', items=['Captain ka naam aur mobile', 'Email = aapka username', 'Sangh aur Vihar group ka naam']),
    custom('Approval', text_block('Step 4', 'vSeva team *verify* karegi.', 'Har group ko hum khud check karte hain, **24–48 ghante** mein. Jaldi chahiye? Ye button dabayein.', size=92) + approval_card),
    step('Sign in', 'Step 5', 'Approve hote hi *sign in* karein.', '', 'login',
         hl=[(40, 412, 322, 46), (40, 502, 322, 48)], items=['**Username** = aapka email', '**Password** = aapka mobile number']),
    step('Routes', 'Step 6', 'Group ke *routes* add karein.', '**More → Manage Routes:** From, To aur km. Har Vihar mein distance apne aap aayegi.',
         'routes', pw=480),
    step('Sevaks', 'Step 7', '*Sevaks* add karein.', '**More → Add Sevaks:** naam, mobile, gender. Login ek tap mein WhatsApp par jaata hai.',
         'add-sevaks', items=['Password = Sevak ka mobile', 'Khud ko bhi Sevak add karein']),
    last(text_block('Ho gaya!', 'Group *taiyaar!*', size=124) +
         f'<div class="abs" style="left:72px;top:380px;width:936px;display:flex;flex-direction:column;gap:14px">{checklist}</div>'
         f'<div class="abs" style="left:220px;top:896px;width:788px;border-radius:44px;background:{INK};color:#fff;padding:40px 48px">'
         f'<p class="h1" style="font-size:58px;color:#fff">Madad chahiye?</p>'
         f'<p style="font:600 36px/1.35 \'Geist\';margin-top:14px;color:{BLOCK["seashell"]}">Demo ke liye WhatsApp karein</p>'
         f'<p style="display:flex;align-items:center;gap:16px;font:800 46px/1 \'Geist\';margin-top:20px;color:{SAFF200}">{ic(WAICON, 46)} {DEMO}</p></div>'),
])

# ---------- 03 How to Login as Sevak
wa_lines = ['Pranam *Rahul Shah*', '', 'Aapko *Vihar Seva Group* ne vSeva App me successfully add kar diya hai.', '',
            'Login Details:', 'Username: rahulshah', 'Password: 98XXXXXX50']
post('03-sevak-login', 'vSeva Seekho · Sevak', 'How to Login as Sevak? Bas 4 steps', [
    cover('How to Login as Sevak?', 'Sevak ho? *Aise* login karein.', 'Captain ne aapko add kar diya hai. Ab bas 4 steps.', 'login-filled', size=136),
    custom('WhatsApp', text_block('Step 1', 'Captain ka *WhatsApp* dekhein.', 'Usme aapka username aur password hai.', size=96) + wa_bubble(520, wa_lines, hl=(5, 6))),
    custom('Install', text_block('Step 2', 'vSeva *install* karein.', size=104) + install_card(370)),
    step('Sign in', 'Step 3', 'Username aur password *daalein*.', '', 'login-filled',
         hl=[(40, 412, 322, 46), (40, 502, 322, 48)],
         items=['**Username:** WhatsApp wala', '**Password:** aapka mobile number', 'Bhool gaye? **Forgot Password?**']),
    custom('Sankalp', text_block('Step 4', 'Apna *Sankalp* set karein.', 'Is Vihar Year mein kitne Vihar karenge? **5, 12, 25 ya 50** chunein, ya khud likhein.', size=96)
           + f'<img class="abs" src="assets/sankalp-popup.png" style="left:300px;top:610px;width:600px;border-radius:44px;transform:rotate(-3deg);box-shadow:0 50px 90px -30px rgba(29,29,27,.5)">'),
    step('Profile', 'Step 5', 'Profile *100%* karein.', 'Photo, blood group aur family ka emergency number: emergency mein group turant call kar sake.',
         'profile', hl=[(33, 140, 102, 108, 'Ring 100%', 'below')], items=['Profile photo', 'Blood group', 'Emergency contact']),
    last(text_block('Ho gaya!', 'Jai Jinendra! *Ab Seva shuru.*', size=110) +
         f'<div class="abs" style="left:72px;top:470px;width:936px;display:flex;flex-direction:column;gap:14px">'
         + ''.join(f'<div class="chip" style="font-size:34px;padding:24px 30px"><i style="width:56px;height:56px;line-height:56px;font-size:28px">{n}</i><span>{md(t)}</span></div>'
                   for n, t in [(1, 'Notifications ON: **Profile → Push Notifications**'), (2, 'Password bhool gaye? Captain **reset** kar denge'), (3, 'Login ki dikkat? Apne **Captain** se baat karein')])
         + f'</div><div class="abs" style="left:72px;top:860px;width:936px;border-radius:44px;background:{SAFFRON};color:#fff;padding:34px 48px;display:flex;align-items:center;justify-content:space-between">'
           f'<p class="h1" style="font-size:50px;color:#fff;max-width:520px">Updates ke liye follow karein</p><p style="font:800 42px/1 \'Geist\'">@vseva.app</p></div>'),
])

# ---------- 04 How Sevak Can Add Vihar
flow = ''.join(
    f'<div style="display:flex;flex-direction:column;align-items:flex-start;gap:10px"><span style="padding:20px 28px;border-radius:999px;background:{bg};color:{fg};font:800 32px/1 \'Geist\';box-shadow:inset 0 0 0 2px rgba(0,0,0,.06)">{t}</span>'
    + (f'<span style="color:{INK3};margin-left:34px;transform:rotate(90deg);display:inline-flex">{ic(ARROW, 32)}</span>' if i < 2 else '') + '</div>'
    for i, (t, bg, fg) in enumerate([('Submit', SURFACE, INK), ('Pending', BLOCK['mustard'], INK), ('Approved', BLOCK['tea'], '#fff')]))
post('04-add-vihar', 'vSeva Seekho · Sevak', 'How Sevak Can Add Vihar? 1 minute, 4 steps', [
    cover('How to Add Vihar?', 'Vihar kiya? *1 minute* mein add karein.', 'Sevak ke liye, 4 chhote steps.', 'sevak-entry-2', size=130),
    step('Add Vihar', 'Shuruaat', 'Home par *Add Vihar* dabayein.', 'Vihar khatam hote hi, wahin se.', 'sevak-home',
         hl=[(16, 231, 370, 48, 'Yahan dabayein')]),
    step('Date', 'Step 1', '*Date* aur session.', 'Aaj ki date pehle se bhari hoti hai. **Morning** ya **Evening** chunein.', 'sevak-entry-1',
         hl=[(18, 572, 366, 58, 'Morning / Evening')]),
    step('Route', 'Step 2', 'Kiska Vihar aur *route*.', 'Sadhu / Sadhvi bhagwant ki sankhya, phir From aur To. **km apne aap** aa jaata hai.', 'sevak-entry-2',
         hl=[(300, 499, 64, 22, 'Auto km')]),
    step('Sevaks', 'Step 3', 'Saath wale *Sevak* add karein.', 'Naam ya alias search karke tap karein. Wheelchair / Car Seva hui ho to batayein.', 'sevak-entry-3',
         hl=[(36, 346, 330, 84, 'Saath wale Sevak')]),
    step('Submit', 'Step 4', '*Submit* for Approval.', 'Samuday aur notes chahein to likhein, phir submit.', 'sevak-entry-4',
         hl=[(122, 565, 264, 56, 'Submit')]),
    step('Approval', 'Uske baad', 'Captain *approve* karenge.', 'Tab tak **My Vihars** mein Pending dikhta hai. Approve hote hi aapke stats mein judta hai.',
         'my-vihars', hl=[(105, 208, 160, 24, 'Pending')], pw=480,
         extra=f'<div class="abs" style="left:72px;top:610px;display:flex;flex-direction:column;gap:10px">{flow}</div>'),
    last(text_block('Yaad rakhein', 'Ek Vihar = *ek entry.*', 'Sirf **ek Sevak** sabke liye submit kare. Baaki log dobara submit na karein.', size=118) +
         f'<div class="abs" style="left:72px;top:690px;width:450px;height:430px;border-radius:44px;background:{BLOCK["tea"]};color:#fff;padding:44px">'
         f'<div style="width:86px;height:86px;border-radius:50%;background:#fff;color:{BLOCK["tea"]};display:flex;align-items:center;justify-content:center">{ic(CHECK, 50)}</div>'
         f'<p class="h1" style="font-size:60px;color:#fff;margin-top:30px">4 Sevak, 1 entry</p><p style="font:600 32px/1.3 \'Geist\';margin-top:16px;color:#D9EAE5">Sabke naam ek hi entry mein</p></div>'
         f'<div class="abs" style="left:558px;top:690px;width:450px;height:430px;border-radius:44px;background:{BLOCK["pink"]};color:{INK};padding:44px">'
         f'<div style="width:86px;height:86px;border-radius:50%;background:{INK};color:#fff;display:flex;align-items:center;justify-content:center">{ic(CROSS, 46)}</div>'
         f'<p class="h1" style="font-size:60px;margin-top:30px">4 Sevak, 4 entry</p><p style="font:600 32px/1.3 \'Geist\';margin-top:16px;color:{INK2}">Vihar 4 baar gina jaayega</p></div>'),
])

# ---------- 05 Feature: Stats & Sankalp
tiles = [('343.5', 'km', 'Total KM', BLOCK['mustard'], INK), ('21', '', 'Vihars', BLOCK['sky'], INK), ('90', '', 'Sadhu / Sadhvi', BLOCK['pink'], INK),
         ('#1', '', 'Rank in Org', SURFACE, INK), ('12', 'din', 'Day Streak', BLOCK['tea'], '#fff'), ('25', '', 'Sankalp', BLOCK['lavender'], INK)]
tiles_html = ''.join(
    f'<div style="border-radius:36px;background:{bg};color:{fg};padding:30px 32px;height:220px;display:flex;flex-direction:column;justify-content:space-between;box-shadow:0 2px 0 {LINE}">'
    f'<span style="font:700 28px/1 \'Geist\';opacity:.8">{esc(l)}</span><span class="h1" style="font-size:96px;color:{fg}">{esc(v)}<small style="font-size:36px;margin-left:8px">{esc(u)}</small></span></div>'
    for v, u, l, bg, fg in tiles)
vy = f"""
<div class="abs card" style="left:72px;top:640px;width:936px;padding:56px 50px 50px;border-radius:44px">
  <div style="display:flex;justify-content:space-between;font:700 30px/1 'GMono';color:{INK3};letter-spacing:.04em"><span>14 OCT</span><span>13 JUL</span><span>13 OCT</span></div>
  <div style="position:relative;margin-top:28px;height:120px;display:flex;border-radius:28px;overflow:hidden">
    <div style="flex:9;background:{SAFFRON};color:#fff;display:flex;align-items:center;padding-left:34px;font:800 44px/1 'Bri'">VY 2026-27</div>
    <div style="flex:3;background:{BLOCK['seashell']};color:{INK2};display:flex;align-items:center;justify-content:center;font:800 28px/1.1 'Geist';text-align:center">Chatur-<br>mas</div>
  </div>
  <p class="body" style="font-size:34px;margin-top:34px">Chaturmas ke mahine aane wale saal mein gine jaate hain. Saal badalne ke liye <b>VY menu</b>.</p>
</div>"""
feature_cta = lambda t: last(cta(t, ['Play Store se **vSeva** install karein', 'Captain: **Create Captain Account**', 'Sevak: Captain se login lein']))
post('05-stats-sankalp', 'vSeva Feature', 'Har kadam ginta hai: Stats, Sankalp aur Group Analytics', [
    cover('Feature · Stats & Sankalp', 'Har kadam *ginta* hai.', 'Every Step Counts. Aapki Seva, numbers mein.', 'sevak-home', size=150),
    custom('Stats', text_block('Your Stats', 'Aapki Seva, *ek nazar* mein.', 'Home par: km, Vihar, Bhagwant, rank aur streak.', size=96)
           + f'<div class="abs" style="left:72px;top:560px;width:936px;display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px">{tiles_html}</div>'),
    step('Sankalp', 'My Sankalp', 'Saal ka *Sankalp*.', 'Target set karein; Home par ring progress dikhati hai, jaise **21 / 25**.', 'sevak-home',
         hl=[(16, 295, 370, 86, 'Sankalp ring')], items=['Shuru 5 se', '5, 12, 25 ya 50', 'Captain group ka Sankalp bhi rakhte hain']),
    custom('Vihar Year', text_block('Vihar Year', 'Saal: *14 Oct* se 13 July.', 'Har saal naya Sankalp, naye numbers.', size=96) + vy),
    step('Analytics', 'Group Analytics', 'Group ki *Seva*, ek jagah.', 'Top Vihar Sevaks, sabse lamba Vihar, pichhle 7 din aur mahine ka calendar.', 'group-analytics'),
    feature_cta('Aapke group ki Seva bhi *ginti* mein aaye.'),
])

# ---------- 06 Feature: Alerts & reminders
lock = f"""
<div class="abs" style="left:72px;top:600px;width:936px;height:560px;border-radius:48px;background:linear-gradient(160deg,{BLOCK['tea']},#163C36);overflow:hidden">
  <p style="position:absolute;left:0;right:0;top:46px;text-align:center;font:600 30px/1 'Geist';color:#D9EAE5">Shanivar, 20 January</p>
  <p class="h1" style="position:absolute;left:0;right:0;top:86px;text-align:center;font-size:150px;color:#fff;font-weight:700">9:41</p>
</div>
{notif(880, 110, 860, 'vSeva · Upcoming Vihar', 'Vashi → Panvel, kal 6:00 AM', "Sadhu Bhagwant 4 · I'm Interested dabayein")}"""
bday = f"""
<div class="abs" style="left:72px;top:590px;width:936px;height:500px;border-radius:48px;background:{BLOCK['pink']};overflow:hidden">
  <div style="position:absolute;right:-80px;top:-80px;width:360px;height:360px;border-radius:50%;background:{BLOCK['mustard']};opacity:.8"></div>
  <div style="position:absolute;left:-60px;bottom:-90px;width:300px;height:300px;border-radius:50%;background:{BLOCK['lavender']};opacity:.7"></div>
</div>
{notif(650, 110, 860, 'vSeva · 8:00 AM', 'Aaj Pooja Jain ka birthday hai', 'Group ki taraf se shubhkaamnayein bhejein', when='8:00')}
{notif(870, 110, 860, 'vSeva · 9:00 AM', 'Chalo, agla Vihar saath mein karein!', 'Vihar reminder: kuch din se Vihar nahi hua', when='9:00')}"""
post('06-alerts-reminders', 'vSeva Feature', 'Koi Vihar miss nahi hoga: alerts aur reminders', [
    cover('Feature · Alerts', 'Kal Vihar hai? *Sabko* pata chalega.', 'Upcoming Vihar alerts, reminders aur birthdays.', 'upcoming-vihar', size=128),
    step('Alert Vihar', 'Captain', 'Captain *Alert Vihar* dabate hain.', 'Statistics screen par, sabse upar.', 'dashboard',
         hl=[(16, 198, 200, 48, 'Alert Vihar')]),
    step('Details', 'Captain', 'Details bharein, *Send*.', 'Date, time, route, Sadhu / Sadhvi, wheelchair, car seva aur emergency contact.', 'upcoming-vihar',
         hl=[(180, 766, 190, 48, 'Send Alert to All')], pw=380),
    custom('Notification', text_block('Har Sevak', 'Har phone par *notification*.', "Judna hai? **I'm Interested** dabayein.", size=96) + lock),
    step('Reminders', 'Vihar reminders', '*Subah 9 baje*, pyaar se yaad.', 'Kuch din se Vihar nahi kiya? vSeva yaad dilata hai. Din aur message Captain chunte hain.', 'reminder-settings', pw=480),
    custom('Birthdays', text_block('Birthdays', '*Birthday* bhi yaad, subah 8 baje.', 'Group mein aaj kiska birthday hai, sabko pata chalta hai.', size=92) + bday),
    last(cta('Notifications *ON* rakhein.', ['**Profile → Push Notifications** → Enable', 'Phone settings mein vSeva ko **Allow**', 'Notification dabayein, sahi screen khulegi'], title_size=104)),
])

# ---------- 07 Feature: Captain tools
post('07-captain-tools', 'vSeva Feature · Captain', 'Captain ka kaam, aadha: approvals, reports, routes', [
    cover('Feature · Captain Tools', 'Captain ka kaam, *aadha*.', 'Approvals, reports, routes, Sevaks aur contacts.', 'dashboard', size=146),
    step('Approvals', 'Pending Approvals', 'Sevak submit kare, aap *approve* karein.', '**More → Pending Approvals.** Edit ya Reject bhi kar sakte hain.', 'pending',
         hl=[(16, 180, 370, 108, 'Tap karke check karein', 'below')]),
    step('Reports', 'Export', 'Report chahiye? *PDF ya Excel*.', '**Statistics → Export:** date range, report type aur columns.', 'export',
         hl=[(32, 724, 338, 48, 'Ek tap')], pw=390),
    step('Routes', 'Manage Routes', 'Route ek baar, *km hamesha*.', 'Distance save karein; har Vihar mein apne aap aati hai.', 'routes'),
    step('Sevaks', 'Add Sevaks', 'Kaun *active* hai, sab dikhe.', 'Har Sevak ka last seen. Login message ek tap mein WhatsApp par.', 'add-sevak-list',
         hl=[(282, 290, 88, 28, 'Last seen')]),
    step('Contacts', 'Contacts', '*Emergency contacts*, sabke paas.', 'Captain add karein, har Sevak ko dikhte hain. Ek tap Call ya WhatsApp.', 'contacts',
         hl=[(20, 160, 362, 280, '')]),
    feature_cta('Group chalana ab *aasaan*.'),
])

# ---------- 08 Feature: Seva card & ID card
formats = f"""
<div class="abs" style="left:110px;top:620px;width:330px;height:560px;border-radius:30px;overflow:hidden;transform:rotate(-5deg);box-shadow:0 40px 70px -30px rgba(29,29,27,.5)"><img src="assets/seva-card.jpg" style="width:100%;height:100%;object-fit:cover"></div>
<div class="abs" style="left:520px;top:700px;width:440px;height:440px;border-radius:30px;overflow:hidden;transform:rotate(4deg);box-shadow:0 40px 70px -30px rgba(29,29,27,.5)"><img src="assets/seva-card.jpg" style="width:100%;height:100%;object-fit:cover;object-position:50% 30%"></div>
<span class="abs pill" style="left:150px;top:590px;background:{INK};color:#fff;z-index:9">Story 9:16</span>
<span class="abs pill" style="left:640px;top:660px;background:{INK};color:#fff;z-index:9">Square 1:1</span>"""
post('08-seva-card', 'vSeva Feature', 'Apni Seva share karein: Seva Card aur ID Card', [
    cover('Feature · Seva Card', 'Seva dikhao, *sabko inspire* karo.', 'Apne Vihar, km aur Sankalp ka sundar card.', 'share-sheet', size=128),
    step('Inspire', 'Step 1', 'Your Stats ke paas *Inspire* dabayein.', '', 'sevak-home', hl=[(23, 440, 95, 30, 'Inspire')]),
    step('Card', 'Step 2', 'Apna *card* chunein.', 'Vihars, Milestone, Distance, Sankalp ya Year.', 'share-sheet',
         hl=[(18, 630, 322, 120, 'Card chunein')], pw=400),
    custom('Share', text_block('Step 3', '*Story* ya *Square*, share karein.', 'WhatsApp Status, Instagram, ya phone mein save.', size=92) + formats),
    step('ID Card', 'Bonus', 'Aapka *Vihar Seva ID Card*.', '**Profile → ID Card.** QR se verification page khulta hai, emergency details ke saath.', 'idcard', pw=480),
    feature_cta('Aapki Seva, *sabko inspire* kare.'),
])

# ---------- 09 Feature: Community (contacts, VChat, directory, languages)
langs = ''.join(
    f'<div style="border-radius:40px;background:{bg};color:{fg};height:176px;padding:24px 40px 30px;display:flex;flex-direction:column;justify-content:space-between">'
    f'<span style="font:700 26px/1 \'GMono\';letter-spacing:.06em;opacity:.75">{k}</span><span style="font:800 {fs}px/1 \'Bri\',\'Nirmala UI\';letter-spacing:-.02em">{t}</span></div>'
    for k, t, bg, fg, fs in [('EN', 'English', BLOCK['sky'], INK, 76), ('GU', 'ગુજરાતી', BLOCK['mustard'], INK, 76), ('HI', 'हिंदी', BLOCK['tea'], '#fff', 68)])
post('09-community', 'vSeva Feature', 'Group se judein: Contacts, VChat, Directory', [
    cover('Feature · Community', 'Group se judein, *turant*.', 'Contacts, VChat, Directory aur Find Derasar.', 'contacts', size=140),
    step('Directory', 'Sevak directory', 'Naam search, *ek tap* Call.', 'Har Sevak ka number app mein. Save karne ki zaroorat nahi.', 'contacts',
         hl=[(296, 250, 72, 200, 'WhatsApp / Call')]),
    step('VChat', 'VChat', '*VChat*: group ki chat.', 'Updates ek jagah. Doosre groups ko follow bhi kar sakte hain.', 'vchat'),
    step('Derasar', 'Directory', 'Derasar, Upashray, *groups*.', '**Find Derasar:** aapke paas, 100 km tak ke Derasar.', 'directory'),
    custom('Bhasha', text_block('Languages', 'Apni *bhasha* mein.', 'Kisi bhi screen par upar **EN** dabayein.', size=110)
           + f'<div class="abs" style="left:72px;top:500px;width:936px;display:flex;flex-direction:column;gap:18px">{langs}</div>'),
    feature_cta('Poora group, *ek app* mein.'),
])

# ---------- 10 Website: leaderboard, routes, map (marketing)
# India outline from the website (brands/vseva/site/indiaStates.ts) with every vSeva group that has a place
states = re.findall(r'"([^"]+)":"(M[^"]+)"', (REPO / 'brands' / 'vseva' / 'site' / 'indiaStates.ts').read_text(encoding='utf-8'))
pts = json.loads((HERE / 'assets' / 'group-points.json').read_text())
dots = ''.join(f'<circle cx="{(lng - 68.18) * 26.14:.1f}" cy="{(37.1 - lat) * 26.1:.1f}" r="11" fill="{SAFFRON}" stroke="#fff" stroke-width="3.5"/>' for lat, lng in pts)
india = (f'<svg viewBox="0 0 764 792" style="width:100%;height:100%">'
         + ''.join(f'<path d="{d}" fill="{SUNKEN}" stroke="{CANVAS}" stroke-width="1.6"/>' for _, d in states) + dots + '</svg>')
lb_rows = [('1', 'Rahul Shah', 'Vihar Seva Group, Vashi', '20'), ('2', 'Riya Mehta', 'Navkar Vihar Group', '18'), ('3', 'Dhruv Doshi', 'Parel Vihar Seva Group', '15'), ('4', 'Pooja Jain', 'Vihar Seva Group, Vashi', '12')]
medal = {'1': BLOCK['mustard'], '2': BLOCK['seashell'], '3': SAFF200}
lb = ''.join(
    f'<div style="display:flex;align-items:center;gap:22px;padding:18px 30px;background:{SURFACE};border-radius:30px">'
    f'<span style="flex:none;width:66px;height:66px;border-radius:50%;background:{medal.get(r, SUNKEN)};font:800 32px/66px \'Bri\';text-align:center">{r}</span>'
    f'<span style="flex:1"><b style="display:block;font:800 36px/1.1 \'Geist\'">{esc(n)}</b><span style="font:500 26px/1.3 \'Geist\';color:{INK3}">{esc(g)}</span></span>'
    f'<span class="h1" style="font-size:54px">{v}<small style="font:600 22px \'Geist\';color:{INK3};margin-left:6px">VIHARS</small></span></div>'
    for r, n, g, v in lb_rows)
rd_rows = [('Vashi', 'Panvel', '14.2'), ('Thane', 'Kalyan', '18.4'), ('Panvel', 'Khopoli', '31.5')]
rd = ''.join(
    f'<div style="padding:22px 30px;background:{SURFACE};border-radius:30px">'
    f'<div style="display:flex;align-items:center;justify-content:space-between"><b class="h1" style="font-size:46px">{a} <span style="color:{SAFFRON}">→</span> {b}</b>'
    f'<span style="padding:12px 18px;border-radius:999px;background:{BLOCK["mustard"]};font:800 26px/1 \'Geist\'">{km} km</span></div>'
    f'<div style="display:flex;align-items:center;gap:16px;margin-top:14px;font:600 27px/1 \'Geist\';color:{INK3}">Vihar Seva Group · Captain'
    f'<span style="margin-left:auto;display:flex;gap:10px"><span style="width:52px;height:52px;border-radius:50%;background:{WA};color:#fff;display:flex;align-items:center;justify-content:center">{ic(WAICON, 28)}</span></span></div></div>'
    for a, b, km in rd_rows)
post('10-website', 'vseva.vjas.in', 'Aapka group, India ke map par: vseva.vjas.in', [
    cover('vseva.vjas.in', 'Aapka group, *India ke map* par.', 'vSeva ki website par har group ki Seva.', size=132,
          extra=f'<div class="abs" style="left:430px;top:660px;width:580px;height:601px">{india}</div>'
                + f'<div class="abs" style="left:72px;top:820px;width:360px;display:flex;flex-direction:column;gap:18px">'
                  f'<span style="display:flex;align-items:center;gap:14px;font:700 30px/1.2 Geist;color:{INK2}"><i style="flex:none;width:22px;height:22px;border-radius:50%;background:{SAFFRON};box-shadow:0 0 0 4px #fff"></i>vSeva groups</span>'
                  f'<span style="font:600 28px/1.35 Geist;color:{INK3}">Leaderboard, routes aur map: sab vseva.vjas.in par.</span></div>'),
    custom('Leaderboard', text_block('vseva.vjas.in/leaderboard', '*Top Vihar Sevaks*, website par.', 'Har Vihar Year ka leaderboard, groups ke saath.', size=92)
           + f'<div class="abs" style="left:72px;top:590px;width:936px;display:flex;flex-direction:column;gap:12px">{lb}</div>'
           + f'<p class="abs mono" style="right:72px;top:1050px;font-size:20px;color:{INK3}">SAMPLE NAAM</p>'),
    custom('Routes', text_block('vseva.vjas.in/vihar-routes', 'Har group ke *routes*, ek jagah.', 'Doosre shehar mein Vihar? Wahan ke group ke Captain se sampark, route ke saath.', size=88)
           + f'<div class="abs" style="left:72px;top:610px;width:936px;display:flex;flex-direction:column;gap:12px">{rd}</div>'),
    last(cta('Aapka group bhi *map* par aaye.', ['Group vSeva par laayein', 'Routes aur Vihar record karein', 'Website par aapki Seva dikhegi'])),
])


# A chubby Sevak and Guru Maharaj in white with his staff, walking along the road. Two stride frames, alternated
# slide by slide, so swiping the carousel walks them forward. Drawn here (flat shapes), facing right.
SKIN, SKIN2 = '#E7AE80', '#D39567'


def guru(frame):
    feet = ((38, 70) if frame == 0 else (48, 60))
    return f"""<svg width="116" height="160" viewBox="0 0 116 160" style="overflow:visible">
  <ellipse cx="56" cy="154" rx="40" ry="6" fill="rgba(0,0,0,.35)"/>
  <line x1="94" y1="26" x2="100" y2="152" stroke="#A9733F" stroke-width="5.5" stroke-linecap="round"/>
  <circle cx="94" cy="24" r="5" fill="#8A5A2B"/>
  <ellipse cx="{feet[0]}" cy="149" rx="10" ry="5" fill="{SKIN2}"/>
  <ellipse cx="{feet[1]}" cy="149" rx="10" ry="5" fill="{SKIN}"/>
  <path d="M36 56 Q54 46 72 56 L82 142 Q54 150 24 142 Z" fill="#FFFFFF"/>
  <path d="M38 58 Q60 72 80 120 L82 142 Q70 146 62 146 Q56 100 36 66 Z" fill="#E8E2D7"/>
  <path d="M36 56 Q30 90 24 142" stroke="#D9D2C5" stroke-width="2" fill="none"/>
  <path d="M68 62 Q84 72 93 84" stroke="#FFFFFF" stroke-width="13" stroke-linecap="round" fill="none"/>
  <circle cx="95" cy="86" r="6.5" fill="{SKIN}"/>
  <rect x="49" y="44" width="10" height="10" rx="4" fill="{SKIN2}"/>
  <circle cx="54" cy="32" r="16" fill="{SKIN}"/>
  <path d="M40 27 Q54 12 68 27" stroke="#F3C9A6" stroke-width="3" fill="none" stroke-linecap="round" opacity=".7"/>
  <ellipse cx="41" cy="34" rx="3.5" ry="5" fill="{SKIN2}"/>
  <circle cx="62" cy="31" r="1.9" fill="#3A2A20"/>
  <path d="M59 39 Q63 41 66 38" stroke="#7A4A30" stroke-width="1.8" fill="none" stroke-linecap="round"/>
</svg>"""


def sevak(frame):
    a = frame == 0
    back_leg = 'M42 116 L32 146' if a else 'M44 116 L40 146'
    front_leg = 'M56 116 L68 146' if a else 'M54 116 L58 146'
    back_arm = 'M28 76 Q14 88 12 104' if a else 'M26 78 Q18 92 18 108'
    front_arm = 'M68 76 Q84 86 88 100' if a else 'M70 78 Q80 92 80 108'
    return f"""<svg width="104" height="160" viewBox="0 0 104 160" style="overflow:visible">
  <ellipse cx="50" cy="154" rx="36" ry="6" fill="rgba(0,0,0,.35)"/>
  <path d="{back_arm}" stroke="{SKIN2}" stroke-width="11" stroke-linecap="round" fill="none"/>
  <path d="{back_leg}" stroke="#E6DCC9" stroke-width="15" stroke-linecap="round"/>
  <ellipse cx="{30 if a else 39}" cy="149" rx="9" ry="5" fill="#6B4A32"/>
  <path d="{front_leg}" stroke="#F6EFE2" stroke-width="15" stroke-linecap="round"/>
  <ellipse cx="{71 if a else 60}" cy="149" rx="9" ry="5" fill="#7B5539"/>
  <path d="M48 118 Q20 118 20 92 Q20 62 48 62 Q76 62 76 92 Q76 118 48 118 Z" fill="#F4B53F"/>
  <path d="M30 100 Q48 112 66 100" stroke="#E29E24" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path d="M30 70 Q24 60 34 62" fill="#F4B53F"/>
  <path d="{front_arm}" stroke="{SKIN}" stroke-width="10" stroke-linecap="round" fill="none"/>
  <circle cx="{89 if a else 80}" cy="{102 if a else 110}" r="6.5" fill="{SKIN}"/>
  <circle cx="50" cy="42" r="19" fill="{SKIN}"/>
  <path d="M31 40 Q30 20 50 20 Q70 20 70 36 Q60 28 46 30 Q38 32 33 44 Z" fill="#2A2420"/>
  <circle cx="60" cy="42" r="2" fill="#2A2420"/>
  <circle cx="62" cy="49" r="4" fill="#F09A8C" opacity=".55"/>
  <path d="M55 51 Q60 55 65 50" stroke="#7A4A30" stroke-width="2" fill="none" stroke-linecap="round"/>
  <ellipse cx="34" cy="44" rx="3.5" ry="5" fill="{SKIN2}"/>
</svg>"""


def walkers_at(x, frame):
    """Guru Maharaj in front, the Sevak a step behind; x = left edge, feet on the road."""
    top = ROAD_TOP + 4
    return (f'<div class="abs" style="left:{x}px;top:{top}px;z-index:32;transform:scale(.86);transform-origin:0 0">{sevak(frame)}</div>'
            f'<div class="abs" style="left:{x + 98}px;top:{top}px;z-index:32;transform:scale(.86);transform-origin:0 0">{guru(frame)}</div>')


# ------------------------------------------------------------------------------------------------ assembly
def road(slides):
    n = len(slides)
    out = f'<div class="road" style="width:{n * SW}px"><div class="lane"></div></div>'
    k = 0
    for i, s in enumerate(slides):
        x0 = i * SW
        if s['kind'] == 'cover':
            stone, key = '<div class="w">START</div>', 'START'
        elif s['kind'] == 'last':
            stone, key = f'<div class="w" style="color:{BLOCK["tea"]}">{ic(CHECK, 54)}</div>', 'MANZIL'
        elif s['kind'] == 'step':
            k += 1
            stone, key = f'<div class="n">{k}</div>', f'STEP {k:02d}'
        else:
            stone, key = f'<div class="w">{ic(ARROW, 44)}</div>', '•'
        out += f'<div class="stone" style="left:{x0 + 64}px;top:{ROAD_TOP - 82}px;bottom:auto"><div class="cap">{"KM" if s["kind"] == "step" else "VSEVA"}</div>{stone}</div>'
        lbl = '' if s['kind'] == 'last' else f'<span class="v">{esc(s["label"])}</span>'
        out += (f'<div class="roadlabel" style="left:{x0 + 196}px;top:{ROAD_TOP + 44}px"><span class="k">{esc(key)}</span>{lbl}</div>')
        out += walkers_at(x0 + (600 if i < n - 1 else 430), i % 2)
        if i < n - 1:
            out += f'<div class="swipe" style="left:{x0 + SW - 64 - 196}px;right:auto;top:{ROAD_TOP + 42}px">Swipe {ARROW}</div>'
        else:
            out += f'<div class="handle" style="left:{x0 + SW - 64 - 300}px;right:auto;top:{ROAD_TOP + 42}px;width:300px;justify-content:center">@vseva.app</div>'
    return out


def build(p):
    slides = p['slides']
    n = len(slides)
    body = ''.join(f'<section class="slide" style="left:{i * SW}px">{header(p["tag"])}{s["html"]}</section>' for i, s in enumerate(slides))
    doc = (f'<!doctype html><html><head><meta charset="utf-8"><style>{CSS} body{{width:{n * SW}px}}</style></head>'
           f'<body>{body}{road(slides)}</body></html>')
    BUILD.mkdir(exist_ok=True)
    page = HERE / f'_{p["slug"]}.html'          # beside assets/, so relative image paths work
    page.write_text(doc, encoding='utf-8')
    png = BUILD / f'{p["slug"]}.png'
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
                    f'--window-size={n * SW},{SH}', '--virtual-time-budget=8000', '--default-background-color=00000000',
                    f'--screenshot={png}', page.as_uri()], check=True, capture_output=True)
    page.unlink()
    strip = Image.open(png).convert('RGB')
    dest = OUT / p['slug']
    dest.mkdir(parents=True, exist_ok=True)
    for old in dest.glob('*.jpg'):
        old.unlink()
    for i in range(n):
        strip.crop((i * SW, 0, (i + 1) * SW, SH)).save(dest / f'{i + 1:02d}.jpg', quality=93, subsampling=0)
    small = strip.resize((n * SW // 4, SH // 4))
    small.save(dest / '_strip.jpg', quality=85)
    print(f'{p["slug"]}: {n} slides')


if __name__ == '__main__':
    want = set(sys.argv[1:])
    for p in POSTS:
        if not want or p['slug'] in want or p['slug'][:2] in want:
            build(p)
