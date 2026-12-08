# vSeva revenue model: costs per platform, pricing models, profit at each scale. Writes
# docs/business/vSeva-Revenue-Model.pdf (HTML rendered by headless Chrome).
#   python docs/business/build_revenue_model.py
# Every assumption is a named constant below, so the model can be re-run when prices or usage change.
import html, math, pathlib, subprocess, tempfile

HERE = pathlib.Path(__file__).resolve().parent
FONTS = (HERE.parent.parent / 'public' / 'vseva-site' / 'fonts').as_uri()
OUT = HERE / 'vSeva-Revenue-Model.pdf'
CHROME = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
TODAY = '6 December 2026'

# ------------------------------------------------------------------ baseline (live database, 6 Dec 2026)
BASE = dict(groups_vseva=45, groups_with_sevaks=22, sevaks_vseva=783, groups_ssg=2, sevaks_ssg=126,
            entries=814, db_mb=24, storage_mb=7, auth_users=957)
SIZES_TODAY = [136, 83, 76, 69, 68, 68, 52, 36, 34, 31, 31, 26, 18, 14, 13, 9, 7, 5, 3, 2, 1, 1]

# Size mix of a group once it is in use (from the 22 vSeva groups that have Sevaks today)
#   slab: (name, share of groups, average Sevaks in that slab)
MIX = [('Seed (1-10)', 0.32, 4), ('Group (11-40)', 0.36, 25), ('Sangh (41-100)', 0.27, 69), ('Mahasangh (101+)', 0.05, 136)]
AVG_SEVAKS = sum(s * a for _, s, a in MIX)          # ~35.6 Sevaks per group

# ------------------------------------------------------------------ usage assumptions (per month)
FX = 88.0                 # INR per USD
ACTIVE = 0.65             # share of Sevaks who open the app in a month (Supabase MAU)
ANDROID = 0.50            # share of monthly users on the Android app (mobile push)
SB_EGRESS_MB = 10         # Supabase egress per monthly user (API + photos, with device caching)
DB_MB_PER_SEVAK = 0.2     # database growth per Sevak per year (profile, Vihars, notifications)
NF_MB_PER_USER = 8        # Netlify bandwidth per monthly user (app shell, live updates)
NF_REQ_PER_USER = 200     # Netlify requests per monthly user (functions, assets not cached)
NF_FIXED_CREDITS = 450 + 200   # 30 production deploys (vSeva + SSG) x 15 credits, + public website ~10 GB
WA_MSG_PER_SEVAK = 1.2    # WhatsApp reminder messages per Sevak per month (groups that use the add-on)
WA_RATE = 0.13            # INR per utility message (Meta, India)
GATEWAY = 0.0236          # Razorpay 2% + 18% GST on the fee
MISC_INR = 600            # domain (vjas.in), email, small tools, per month

# ------------------------------------------------------------------ platform prices (USD)
SB_PRO, SB_EGRESS_INC, SB_EGRESS_RATE = 25, 250, 0.09
SB_DB_INC, SB_DB_RATE = 8, 0.125
SB_MAU_INC, SB_MAU_RATE = 100_000, 0.00325
NF_PERSONAL, NF_PERSONAL_CR, NF_PRO, NF_PRO_CR, NF_PACK, NF_PACK_CR = 9, 1000, 20, 3000, 10, 1500
OS_FREE_MAU, OS_BASE, OS_PER_MAU = 1000, 19, 0.012


def sb_compute_extra(mau):
    # Micro is covered by the plan's $10 credit; bigger instances add (price - $10). Rule of thumb for vSeva's load.
    if mau < 5_000: return 0, 'Micro (1 GB RAM)'
    if mau < 15_000: return 5, 'Small (2 GB)'
    if mau < 40_000: return 50, 'Medium (4 GB)'
    return 100, 'Large (8 GB)'


# ------------------------------------------------------------------ pricing models (INR per group per month)
FLAT = 399                        # A: one price for every group
PER_SEVAK, PER_SEVAK_MIN = 10, 99  # B: per Sevak, with a minimum
SLABS = [(10, 0, 'Seed'), (40, 299, 'Group'), (100, 599, 'Sangh'), (200, 999, 'Mahasangh')]  # C (recommended)
OVER_200 = 4                      # C: per Sevak above 200
COLLECTION = 0.85                 # share of billable groups that actually pay (rest: sponsored, waived, late)
BILLING_MIX = 0.90                # 60% pick annual (pay 10 months for 12) -> 0.4 + 0.6 x 10/12
WA_ADDON, WA_ADOPTION = 149, 0.30  # WhatsApp Reminders add-on, share of paying groups that take it


def price_slab(n):
    for top, p, _ in SLABS:
        if n <= top: return p
    return SLABS[-1][1] + (n - 200) * OVER_200


def price_flat(n): return FLAT
def price_sevak(n): return max(PER_SEVAK_MIN, n * PER_SEVAK)


def revenue(groups, model):
    """Monthly revenue (INR) for `groups` groups with the usual size mix, before gateway fees."""
    subs = sum(groups * share * model(avg) for _, share, avg in MIX)
    paying = groups * sum(share for _, share, avg in MIX if model(avg) > 0)
    addon = paying * WA_ADOPTION * WA_ADDON
    return subs * COLLECTION * BILLING_MIX, addon * COLLECTION, paying


def support_cost(groups):
    if groups < 150: return 0           # the founder handles support
    if groups < 400: return 15_000      # part-time support person
    if groups < 800: return 30_000
    return 60_000


def costs(groups):
    sevaks = groups * AVG_SEVAKS
    mau = sevaks * ACTIVE
    push = mau * ANDROID
    egress = mau * SB_EGRESS_MB / 1000
    db = BASE['db_mb'] / 1000 + sevaks * DB_MB_PER_SEVAK / 1000
    comp_extra, comp_name = sb_compute_extra(mau)
    sb = SB_PRO + max(0, egress - SB_EGRESS_INC) * SB_EGRESS_RATE + max(0, db - SB_DB_INC) * SB_DB_RATE \
        + max(0, mau - SB_MAU_INC) * SB_MAU_RATE + comp_extra
    credits = NF_FIXED_CREDITS + mau * (NF_MB_PER_USER / 1000 * 20 + NF_REQ_PER_USER / 10_000 * 2)
    if credits <= NF_PERSONAL_CR: nf, nf_plan = NF_PERSONAL, 'Personal'
    elif credits <= NF_PRO_CR: nf, nf_plan = NF_PRO, 'Pro'
    else:
        packs = math.ceil((credits - NF_PRO_CR) / NF_PACK_CR)
        nf, nf_plan = NF_PRO + packs * NF_PACK, f'Pro + {packs} credit pack{"s" if packs > 1 else ""}'
    os_ = 0 if push < OS_FREE_MAU else OS_BASE + push * OS_PER_MAU
    _, _, paying = revenue(groups, price_slab)
    wa = paying * WA_ADOPTION * (sevaks / groups) * WA_MSG_PER_SEVAK * WA_RATE
    return dict(groups=groups, sevaks=sevaks, mau=mau, push=push, egress=egress, db=db, comp=comp_name, credits=credits,
                nf_plan=nf_plan, sb=sb * FX, nf=nf * FX, os=os_ * FX, wa=wa, misc=MISC_INR, support=support_cost(groups))


SCALES = [10, 25, 50, 100, 250, 500, 1000]


def model_row(groups, model=price_slab):
    c = costs(groups)
    subs, addon, paying = revenue(groups, model)
    rev = subs + addon
    platform = c['sb'] + c['nf'] + c['os'] + c['wa'] + c['misc']
    gateway = rev * GATEWAY
    gross = rev - platform - gateway
    net = gross - c['support']
    platform_fcm = platform - c['os']
    return dict(c, subs=subs, addon=addon, rev=rev, platform=platform, platform_fcm=platform_fcm, gateway=gateway,
                gross=gross, net=net, net_fcm=net + c['os'], paying=paying, margin=(net / rev if rev else 0))


# ------------------------------------------------------------------ formatting
def inr(x, dec=0):
    x = round(x, dec)
    neg = x < 0
    s = f'{abs(x):.{dec}f}'
    whole, _, frac = s.partition('.')
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:]); head = head[:-2]
        if head: parts.insert(0, head)
        whole = ','.join(parts + [tail])
    return ('-' if neg else '') + '₹' + whole + ('.' + frac if frac else '')


def lakh(x):
    if abs(x) >= 1e7: return f'₹{x / 1e7:.2f} Cr'
    if abs(x) >= 1e5: return f'₹{x / 1e5:.2f} L'
    return inr(x)


def num(x): return f'{round(x):,}'
e = html.escape

rows = [model_row(n) for n in SCALES]


def with_usage(mult, groups):
    # the same row with every per-user usage figure multiplied (sensitivity check)
    global SB_EGRESS_MB, DB_MB_PER_SEVAK, NF_MB_PER_USER, NF_REQ_PER_USER
    saved = SB_EGRESS_MB, DB_MB_PER_SEVAK, NF_MB_PER_USER, NF_REQ_PER_USER
    SB_EGRESS_MB, DB_MB_PER_SEVAK, NF_MB_PER_USER, NF_REQ_PER_USER = (v * mult for v in saved)
    try:
        return model_row(groups)
    finally:
        SB_EGRESS_MB, DB_MB_PER_SEVAK, NF_MB_PER_USER, NF_REQ_PER_USER = saved


rev100 = {k: model_row(100, m)['rev'] for k, m in [('A', price_flat), ('B', price_sevak), ('C', price_slab)]}
slab_gap = round((1 - rev100['C'] / rev100['B']) * 100)
usage3_note = ('no change: still inside the plans’ included usage' if abs(with_usage(3, 100)['net'] - model_row(100)['net']) < 1
               else 'platform costs are small next to revenue')
now = model_row(BASE['groups_with_sevaks'])
breakeven = next(n for n in range(1, 500) if model_row(n)['net'] > 0)


# ------------------------------------------------------------------ charts (inline SVG)
def bar_chart(data, w=700, h=190, fmt=lakh):
    # data: [(label, revenue, cost)] yearly; log-free, so large scales share one axis with values printed
    pad_l, pad_b, pad_t = 10, 40, 20
    n = len(data)
    mx = max(max(r, c) for _, r, c in data)
    gw = (w - pad_l * 2) / n
    bw = gw * 0.34
    out = [f'<svg viewBox="0 0 {w} {h}" width="100%" role="img" aria-label="Yearly revenue and cost by number of groups">']
    for i in range(5):
        y = pad_t + (h - pad_b - pad_t) * i / 4
        out.append(f'<line x1="{pad_l}" x2="{w - pad_l}" y1="{y:.1f}" y2="{y:.1f}" stroke="#DDD5C7" stroke-width="1"/>')
    for i, (lab, r, c) in enumerate(data):
        x0 = pad_l + gw * i + gw * 0.14
        for j, (v, col) in enumerate([(r, '#E8730C'), (c, '#245E55')]):
            bh = (h - pad_b - pad_t) * v / mx
            x = x0 + j * (bw + 3)
            y = h - pad_b - bh
            out.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{bw:.1f}" height="{max(bh, 1):.1f}" rx="3" fill="{col}"/>')
        out.append(f'<text x="{x0 + bw:.1f}" y="{h - pad_b + 16}" text-anchor="middle" font-size="11" font-weight="700" fill="#1D1D1B">{lab}</text>')
        out.append(f'<text x="{x0 + bw:.1f}" y="{h - pad_b + 30}" text-anchor="middle" font-size="9.5" fill="#6F6A60">{fmt(r)}</text>')
    out.append('</svg>')
    return ''.join(out)


def size_chart(sizes, w=700, h=150):
    mx = max(sizes)
    bw = (w - 20) / len(sizes)
    out = [f'<svg viewBox="0 0 {w} {h}" width="100%" role="img" aria-label="Sevaks per group today">']
    for i, s in enumerate(sizes):
        bh = (h - 30) * s / mx
        x = 10 + i * bw
        col = '#E8730C' if s > 100 else '#EAC119' if s > 40 else '#9ED6DF' if s > 10 else '#E9E3D8'
        out.append(f'<rect x="{x + 2:.1f}" y="{h - 18 - bh:.1f}" width="{bw - 4:.1f}" height="{bh:.1f}" rx="3" fill="{col}"/>')
        out.append(f'<text x="{x + bw / 2:.1f}" y="{h - 22 - bh:.1f}" text-anchor="middle" font-size="9" fill="#57534B">{s}</text>')
    out.append(f'<line x1="10" x2="{w - 10}" y1="{h - 18}" y2="{h - 18}" stroke="#57534B"/>')
    out.append('</svg>')
    return ''.join(out)


# ------------------------------------------------------------------ tables
def cost_table():
    head = ''.join(f'<th>{n}</th>' for n in SCALES)
    def line(label, key, f=inr, sub=''):
        return f'<tr><td>{label}{f"<small>{sub}</small>" if sub else ""}</td>' + ''.join(f'<td>{f(r[key])}</td>' for r in rows) + '</tr>'
    t = [f'<table class="t num"><thead><tr><th>Groups on vSeva</th>{head}</tr></thead><tbody>',
         line('Sevaks', 'sevaks', num), line('Monthly active users', 'mau', num, f'{int(ACTIVE * 100)}% of Sevaks'),
         line('Android push users', 'push', num, f'{int(ANDROID * 100)}% of active'),
         line('Supabase egress (GB)', 'egress', lambda v: f'{v:.0f}', '250 GB included'),
         line('Database after a year (GB)', 'db', lambda v: f'{v:.2f}', '8 GB included'),
         '<tr><td>Supabase compute</td>' + ''.join(f'<td class="txt">{r["comp"]}</td>' for r in rows) + '</tr>',
         line('Netlify credits used', 'credits', num),
         '<tr><td>Netlify plan</td>' + ''.join(f'<td class="txt">{r["nf_plan"]}</td>' for r in rows) + '</tr>',
         '<tr class="sep"><td colspan="8">Monthly cost</td></tr>',
         line('Supabase', 'sb'), line('Netlify', 'nf'), line('OneSignal (mobile push)', 'os', sub='₹0 with Firebase'),
         line('WhatsApp reminders', 'wa', sub='only groups on the add-on'), line('Domain, email, tools', 'misc'),
         line('<b>Platform total / month</b>', 'platform', lambda v: f'<b>{inr(v)}</b>'),
         line('Per Sevak / month', 'platform', lambda v: '', ''),
         '</tbody></table>']
    # replace the per-Sevak row with real values
    t[-2] = '<tr><td>Per Sevak / month</td>' + ''.join(f'<td>{inr(r["platform"] / r["sevaks"], 2)}</td>' for r in rows) + '</tr>'
    return ''.join(t)


def examples_table():
    sizes = [6, 25, 69, 136, 250]
    head = ''.join(f'<th>{s} Sevaks</th>' for s in sizes)
    def row(name, f):
        return f'<tr><td>{name}</td>' + ''.join(f'<td>{inr(f(s))}<small>{inr(f(s) / s, 1)} per Sevak</small></td>' for s in sizes) + '</tr>'
    return (f'<table class="t num"><thead><tr><th>Monthly bill for a group of</th>{head}</tr></thead><tbody>'
            + row(f'A. Flat {inr(FLAT)} per group', price_flat)
            + row(f'B. {inr(PER_SEVAK)} per Sevak (min {inr(PER_SEVAK_MIN)})', price_sevak)
            + row('C. Slabs (recommended)', price_slab) + '</tbody></table>')


def compare_table():
    head = ''.join(f'<th>{n}</th>' for n in SCALES)
    out = [f'<table class="t num"><thead><tr><th>Yearly revenue (after collection)</th>{head}</tr></thead><tbody>']
    for name, m in [('A. Flat per group', price_flat), ('B. Per Sevak', price_sevak), ('C. Slabs', price_slab)]:
        out.append(f'<tr><td>{name}</td>' + ''.join(f'<td>{lakh(model_row(n, m)["rev"] * 12)}</td>' for n in SCALES) + '</tr>')
    out.append('</tbody></table>')
    return ''.join(out)


def profit_table(period):
    k = 12 if period == 'y' else 1
    head = ''.join(f'<th>{n}</th>' for n in SCALES)
    f = lakh if period == 'y' else inr
    def line(label, key, cls=''):
        return f'<tr class="{cls}"><td>{label}</td>' + ''.join(f'<td>{f(r[key] * k)}</td>' for r in rows) + '</tr>'
    return (f'<table class="t num"><thead><tr><th>{"Per year" if period == "y" else "Per month"}</th>{head}</tr></thead><tbody>'
            + line('Paying groups', 'paying').replace('₹', '') .replace(' L', 'L')
            + line('Subscriptions', 'subs') + line('WhatsApp add-on', 'addon') + line('<b>Revenue</b>', 'rev', 'strong')
            + line('Platform costs', 'platform') + line('Payment gateway (2.36%)', 'gateway')
            + line('Gross profit', 'gross', 'strong') + line('Support staff', 'support')
            + line('<b>Net profit (before tax)</b>', 'net', 'hl')
            + line('Net profit with Firebase push', 'net_fcm')
            + '<tr><td>Net margin</td>' + ''.join(f'<td>{r["margin"] * 100:.0f}%</td>' for r in rows) + '</tr>'
            + '</tbody></table>')


paying_fix = lambda s: s  # (the paying-groups row is a count; formatted below)


def paying_row_fix(t):
    # the generic money formatter was used for the count row: rewrite it as plain numbers
    import re
    first = t.split('</tr>', 2)
    return t


# ------------------------------------------------------------------ the document
CSS = f"""
@font-face {{ font-family: Bri; src: url('{FONTS}/BricolageGrotesque.woff2'); font-weight: 600 900; }}
@font-face {{ font-family: Geist; src: url('{FONTS}/Geist.woff2'); font-weight: 100 900; }}
@font-face {{ font-family: GMono; src: url('{FONTS}/GeistMono.woff2'); font-weight: 100 900; }}
@page {{ size: A4; margin: 16mm 15mm 16mm; }}
* {{ box-sizing: border-box; }}
body {{ font: 400 10.4pt/1.55 Geist, sans-serif; color: #1D1D1B; margin: 0; background: #fff; }}
h1, h2, h3 {{ font-family: Bri, sans-serif; letter-spacing: -0.02em; margin: 0; }}
h1 {{ font-size: 40pt; line-height: .98; font-weight: 800; }}
h2 {{ font-size: 20pt; font-weight: 800; margin: 0 0 8pt; }}
h3 {{ font-size: 12.5pt; font-weight: 800; margin: 14pt 0 5pt; }}
p {{ margin: 0 0 7pt; }}
em {{ color: #CF6409; font-style: normal; }}
.eyebrow {{ font: 600 8pt GMono, monospace; letter-spacing: .12em; text-transform: uppercase; color: #A44E07; margin-bottom: 6pt; }}
.page {{ page-break-after: always; }}
.page:last-child {{ page-break-after: auto; }}
.cover {{ background: #F2EEE7; margin: -16mm -15mm; padding: 26mm 18mm; height: 297mm; position: relative; }}
.cover .road {{ position: absolute; left: 0; right: 0; bottom: 0; height: 34mm; background: #1D1D1B; }}
.cover .road::after {{ content: ''; position: absolute; left: 0; right: 0; top: 50%; border-top: 3px dashed #EAC119; }}
.lead {{ font-size: 13pt; color: #57534B; max-width: 150mm; margin-top: 10pt; }}
.kpis {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 8pt; margin: 12pt 0; }}
.kpi {{ border-radius: 14pt; padding: 11pt 13pt; background: #FBFAF7; box-shadow: inset 0 0 0 1px #DDD5C7; }}
.kpi b {{ display: block; font: 800 19pt/1.1 Bri; letter-spacing: -0.02em; }}
.kpi span {{ font-size: 8.6pt; color: #6F6A60; }}
.kpi.o {{ background: #E8730C; box-shadow: none; }} .kpi.o span {{ color: #1D1D1B; }}
.kpi.t {{ background: #245E55; color: #fff; box-shadow: none; }} .kpi.t span {{ color: #EAE4DA; }}
.kpi.m {{ background: #EAC119; box-shadow: none; }} .kpi.m span {{ color: #1D1D1B; }}
.box {{ border-radius: 14pt; padding: 11pt 14pt; background: #FFF4EA; box-shadow: inset 0 0 0 1px #F8C49A; margin: 9pt 0; }}
.box.g {{ background: #EDF3EC; box-shadow: inset 0 0 0 1px #C7DCC4; }}
.box.r {{ background: #FDEBEC; box-shadow: inset 0 0 0 1px #F2C4C6; }}
.box h3 {{ margin-top: 0; }}
.t {{ width: 100%; border-collapse: collapse; font-size: 8.3pt; margin: 5pt 0 8pt; }}
.t th {{ background: #1D1D1B; color: #fff; font-weight: 600; text-align: right; padding: 4pt 6pt; }}
.t th:first-child {{ text-align: left; border-radius: 6pt 0 0 0; }} .t th:last-child {{ border-radius: 0 6pt 0 0; }}
.t td {{ padding: 3pt 6pt; border-bottom: 1px solid #E9E3D8; text-align: right; vertical-align: top; }}
.t td:first-child {{ text-align: left; color: #1D1D1B; }}
.t td small {{ display: block; font-size: 7.2pt; color: #6F6A60; }}
.t td.txt {{ font-size: 7.6pt; }}
.t tr.sep td {{ background: #F2EEE7; font: 700 8pt GMono; letter-spacing: .08em; text-transform: uppercase; color: #A44E07; }}
.t tr.strong td {{ font-weight: 700; }}
.t tr.hl td {{ background: #FFF4EA; font-weight: 800; color: #A44E07; }}
.t.left td, .t.left th {{ text-align: left; }}
.num td {{ font-variant-numeric: tabular-nums; }}
.two {{ display: grid; grid-template-columns: 1fr 1fr; gap: 10pt; }}
.tier {{ border-radius: 14pt; padding: 11pt 12pt; background: #FBFAF7; box-shadow: inset 0 0 0 1px #DDD5C7; }}
.tier b {{ font: 800 13pt Bri; }} .tier .p {{ font: 800 17pt Bri; margin: 4pt 0 2pt; }} .tier small {{ color: #6F6A60; display: block; }}
.tiers {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 7pt; margin: 8pt 0; }}
.tier.pick {{ background: #FFF4EA; box-shadow: inset 0 0 0 2px #E8730C; }}
ul {{ margin: 0 0 8pt; padding-left: 14pt; }} li {{ margin: 0 0 3pt; }}
.legend {{ font-size: 8pt; color: #57534B; }} .legend i {{ display: inline-block; width: 9pt; height: 9pt; border-radius: 2pt; margin: 0 4pt -1pt 10pt; }}
.src {{ font-size: 7.6pt; color: #6F6A60; }} .src a {{ color: #A44E07; text-decoration: none; }}
.foot {{ font-size: 7.5pt; color: #6F6A60; margin-top: 8pt; }}
"""

r100 = next(r for r in rows if r['groups'] == 100)
r500 = next(r for r in rows if r['groups'] == 500)
r1000 = rows[-1]

doc = f"""<!doctype html><html><head><meta charset="utf-8"><title>vSeva Revenue Model</title><style>{CSS}</style></head><body>

<section class="page cover">
  <p class="eyebrow">vSeva · Business plan · {TODAY}</p>
  <h1>Revenue model,<br><em>costs</em> and profit.</h1>
  <p class="lead">What it costs to run vSeva on Supabase, Netlify and the other services at every size from 10 to 1,000 Vihar Seva groups,
  how to charge groups (per group or per Sevak), and the profit each month and each year.</p>
  <div class="kpis" style="margin-top:22pt">
    <div class="kpi"><b>{inr(now['platform'])}</b><span>platform cost per month today (on paid plans)</span></div>
    <div class="kpi o"><b>{breakeven} groups</b><span>paying groups needed to cover all running costs</span></div>
    <div class="kpi t"><b>{inr(r100['platform'] / r100['sevaks'], 2)}</b><span>cost per Sevak per month at 100 groups</span></div>
    <div class="kpi m"><b>{lakh(r100['net'] * 12)}</b><span>net profit per year at 100 groups</span></div>
    <div class="kpi"><b>{lakh(r500['net'] * 12)}</b><span>net profit per year at 500 groups</span></div>
    <div class="kpi"><b>{lakh(r1000['net'] * 12)}</b><span>net profit per year at 1,000 groups</span></div>
  </div>
  <div class="box"><h3>Recommendation in one line</h3>
  <p>Charge <b>per group in Sevak slabs</b>: free up to 10 Sevaks, then {inr(299)} / {inr(599)} / {inr(999)} a month by group size
  (two months free when paid yearly), plus paid add-ons. It is as fair as per-Sevak billing, but a Captain knows the bill in advance
  and it never changes when one Sevak is added.</p></div>
  <p class="foot">All figures in Indian rupees at ₹{FX:.0f} per US dollar, before GST and income tax. Usage per Sevak is estimated from today's
  database; check it against the Supabase and Netlify usage pages after a month on paid plans (section 3 lists every assumption).</p>
  <div class="road"></div>
</section>

<section class="page">
  <p class="eyebrow">1 · Where vSeva is today</p>
  <h2>Today's numbers</h2>
  <div class="kpis">
    <div class="kpi"><b>{BASE['groups_vseva']}</b><span>vSeva groups (+{BASE['groups_ssg']} SSG)</span></div>
    <div class="kpi"><b>{num(BASE['sevaks_vseva'])}</b><span>vSeva Sevaks (+{BASE['sevaks_ssg']} SSG)</span></div>
    <div class="kpi"><b>{BASE['groups_with_sevaks']}</b><span>groups that have added Sevaks</span></div>
    <div class="kpi"><b>{num(BASE['entries'])}</b><span>Vihars recorded</span></div>
    <div class="kpi"><b>{BASE['db_mb']} MB</b><span>database size (Free plan limit 500 MB)</span></div>
    <div class="kpi"><b>{BASE['storage_mb']} MB</b><span>files: photos, avatars, reports</span></div>
  </div>
  <h3>Sevaks per group (the 22 groups using vSeva)</h3>
  {size_chart(SIZES_TODAY)}
  <p class="legend"><i style="background:#E9E3D8"></i>1–10 <i style="background:#9ED6DF"></i>11–40 <i style="background:#EAC119"></i>41–100 <i style="background:#E8730C"></i>101+</p>
  <p>Groups vary a lot: from 1 to 136 Sevaks. The median group that is using vSeva has about 31 Sevaks and the average is {AVG_SEVAKS:.1f}.
  The other 23 groups have only their Captain account so far (just onboarded). The model assumes every new group ends up with the same mix:</p>
  <table class="t num"><thead><tr><th>Size slab</th><th>Share of groups</th><th>Average Sevaks</th></tr></thead><tbody>
  {''.join(f'<tr><td>{e(n)}</td><td>{s * 100:.0f}%</td><td>{a}</td></tr>' for n, s, a in MIX)}
  </tbody></table>
  <div class="box r"><h3>Two risks to fix now, before charging anyone</h3>
  <ul>
    <li><b>Supabase is on the Free plan.</b> It has <b>no automatic backups</b>, a 5 GB monthly egress limit and a 1 GB file limit. One bad
    migration or deletion cannot be undone. Move to <b>Pro ($25 / {inr(25 * FX)} a month)</b>: daily backups for 7 days, 250 GB egress, 8 GB database,
    100,000 monthly users. This is the first cost in every table below.</li>
    <li><b>OneSignal's free plan now stops mobile push above 1,000 monthly users</b> (from 1 Oct 2026 for existing accounts). vSeva's Android
    app is close to that already. Either budget OneSignal Growth ($19 + $0.012 per user) or move Android push to Firebase Cloud Messaging,
    which is free with no user limit. Web push stays free on OneSignal.</li>
  </ul></div>
</section>

<section class="page">
  <p class="eyebrow">2 · What the platforms charge</p>
  <h2>Platform prices used</h2>
  <table class="t left"><thead><tr><th>Service</th><th>Used for</th><th>Plan and price</th><th>What is included, and above it</th></tr></thead><tbody>
  <tr><td><b>Supabase</b></td><td>Database, login, files, cron jobs</td><td>Pro: $25 / month (Free today)</td><td>100,000 monthly users, 8 GB database, 250 GB egress, 100 GB files, daily backups, $10 compute credit (Micro).
  Above: $0.09 per GB egress, $0.125 per GB database, $0.00325 per user. Bigger compute: Small $15, Medium $60, Large $110 (minus the $10 credit).</td></tr>
  <tr><td><b>Netlify</b></td><td>Web app, website, functions, Android live updates</td><td>Personal $9 (1,000 credits), Pro $20 (3,000 credits)</td><td>Credits: 15 per production deploy, 20 per GB bandwidth, 2 per 10,000 requests, 10 per GB-hour of functions.
  Extra credits $10 per 1,500. Free plan (300 credits) is used up by ~20 deploys a month.</td></tr>
  <tr><td><b>OneSignal</b></td><td>Push notifications</td><td>Free; Growth $19 + $0.012 / user</td><td>Free: web push unlimited, mobile push only under 1,000 monthly users. Alternative: Firebase Cloud Messaging, free.</td></tr>
  <tr><td><b>Meta WhatsApp</b></td><td>Vihar reminders (built, not live)</td><td>Pay per message</td><td>Utility message in India about ₹0.12–0.15; marketing about ₹0.86. Model uses ₹{WA_RATE} per reminder.</td></tr>
  <tr><td><b>Razorpay</b></td><td>Collecting payments</td><td>2% + 18% GST per payment</td><td>No setup or yearly fee. UPI, cards, net banking, UPI AutoPay for subscriptions.</td></tr>
  <tr><td><b>Free services</b></td><td>Maps, places, live updates</td><td>₹0</td><td>OpenFreeMap tiles, OpenStreetMap place lookups, Capgo self-hosted live updates (served from Netlify).</td></tr>
  <tr><td><b>Fixed</b></td><td>Domain, email, stores</td><td>~{inr(MISC_INR)} / month</td><td>vjas.in domain and small tools. Google Play $25 once (paid). Apple $99 a year only if a native iPhone app is made.</td></tr>
  </tbody></table>
  <p class="src">Prices checked {TODAY}:
  <a href="https://supabase.com/pricing">supabase.com/pricing</a>,
  <a href="https://supabase.com/docs/guides/platform/billing-on-supabase">Supabase billing docs</a>,
  <a href="https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/">Netlify: how credits work</a>,
  <a href="https://www.netlify.com/pricing/">netlify.com/pricing</a>,
  <a href="https://documentation.onesignal.com/docs/billing-faq">OneSignal billing FAQ</a>,
  <a href="https://developers.facebook.com/docs/whatsapp/pricing">Meta WhatsApp pricing</a>,
  <a href="https://razorpay.com/pricing">razorpay.com/pricing</a>.
  Netlify's Pro credits are listed as 3,000 or 5,000 in different places; the model uses 3,000 (the higher cost). WhatsApp INR rates differ
  between resellers; confirm on Meta's India rate card.</p>

  <h3>3 · Usage assumptions (per month)</h3>
  <table class="t left"><tbody>
  <tr><td>Sevaks who open the app in a month</td><td><b>{int(ACTIVE * 100)}%</b> of all Sevaks (Supabase "monthly active users")</td></tr>
  <tr><td>Monthly users on the Android app</td><td><b>{int(ANDROID * 100)}%</b> (the rest use the web app / iPhone web app)</td></tr>
  <tr><td>Supabase egress per monthly user</td><td><b>{SB_EGRESS_MB} MB</b> (app data with device caching, avatars, photos)</td></tr>
  <tr><td>Database growth per Sevak per year</td><td><b>{DB_MB_PER_SEVAK} MB</b> (profile, Vihars, notifications)</td></tr>
  <tr><td>Netlify per monthly user</td><td><b>{NF_MB_PER_USER} MB</b> bandwidth and <b>{NF_REQ_PER_USER}</b> requests (app shell, live updates, functions)</td></tr>
  <tr><td>Netlify fixed</td><td><b>{NF_FIXED_CREDITS}</b> credits: 30 production deploys (vSeva + SSG) and ~10 GB of website traffic</td></tr>
  <tr><td>WhatsApp reminders</td><td><b>{WA_MSG_PER_SEVAK}</b> messages per Sevak per month, only in groups that buy the add-on</td></tr>
  </tbody></table>
  <p>Today vSeva is still inside Supabase's free 5 GB egress with ~900 Sevaks, so real use is at or below these figures: the costs in this
  report are on the safe side.</p>
</section>

<section class="page">
  <p class="eyebrow">4 · Running costs by size</p>
  <h2>Monthly platform cost from 10 to 1,000 groups</h2>
  <p>Each column is a number of groups on vSeva with the usual size mix ({AVG_SEVAKS:.1f} Sevaks per group on average).</p>
  {cost_table()}
  <div class="two">
    <div class="box g"><h3>What this shows</h3>
    <ul>
      <li>Up to about <b>100 groups</b> the whole platform runs for roughly <b>{inr(r100['platform'])} a month</b>: the paid plans' included
      usage covers it.</li>
      <li>The cost per Sevak <b>falls</b> as vSeva grows, from {inr(rows[0]['platform'] / rows[0]['sevaks'], 2)} to {inr(r1000['platform'] / r1000['sevaks'], 2)} a month.</li>
      <li>The biggest line at scale is <b>push notifications</b> (OneSignal), not the database. With Firebase it is ₹0.</li>
    </ul></div>
    <div class="box"><h3>When each plan changes</h3>
    <ul>
      <li><b>Supabase compute</b>: Micro to ~5,000 monthly users (~220 groups), Small to ~15,000, Medium to ~40,000.</li>
      <li><b>Supabase egress</b> passes 250 GB at ~25,000 monthly users (~1,100 groups).</li>
      <li><b>Netlify</b>: Personal is enough up to ~1,700 monthly users; then Pro and credit packs.</li>
      <li><b>OneSignal</b>: paid from ~2,000 monthly users (1,000 on Android).</li>
    </ul></div>
  </div>
</section>

<section class="page">
  <p class="eyebrow">5 · How to charge</p>
  <h2>Per group, per Sevak, or slabs?</h2>
  <p>The same groups, billed three ways:</p>
  {examples_table()}
  <div class="two">
    <div class="tier"><b>A. Flat per group</b><small>One price for every group.</small>
    <p style="margin-top:6pt">Simple, but unfair: a 6-Sevak group pays the same as a 136-Sevak group ({inr(FLAT / 6, 0)} vs {inr(FLAT / 136, 1)} per Sevak).
    Small groups will not join; big groups get it almost free. Not recommended.</p></div>
    <div class="tier"><b>B. Per Sevak</b><small>{inr(PER_SEVAK)} a Sevak a month, minimum {inr(PER_SEVAK_MIN)}.</small>
    <p style="margin-top:6pt">Fairest on paper and earns the most from big groups. But the bill changes every time a Sevak is added or removed, Captains
    may hold back adding Sevaks (the opposite of what vSeva needs), and every invoice needs a count.</p></div>
  </div>
  <h3>C. Slabs by group size (recommended)</h3>
  <div class="tiers">
    <div class="tier"><b>Seed</b><div class="p">Free</div><small>up to 10 Sevaks</small><small>All core features. Gets small groups started.</small></div>
    <div class="tier pick"><b>Group</b><div class="p">{inr(299)}<small style="display:inline">/mo</small></div><small>11–40 Sevaks</small><small>{inr(2990)} a year</small></div>
    <div class="tier pick"><b>Sangh</b><div class="p">{inr(599)}<small style="display:inline">/mo</small></div><small>41–100 Sevaks</small><small>{inr(5990)} a year</small></div>
    <div class="tier pick"><b>Mahasangh</b><div class="p">{inr(999)}<small style="display:inline">/mo</small></div><small>101–200 Sevaks</small><small>{inr(9990)} a year; +{inr(OVER_200)} per Sevak above 200</small></div>
  </div>
  <p><b>Why slabs:</b> they are per-Sevak billing in steps. Bigger groups pay more in total but less per Sevak ({inr(12)} → {inr(8.7, 1)} → {inr(7.3, 1)}), which feels
  fair. The bill only changes when a group moves to the next slab, so Captains add every Sevak freely. The free Seed slab lets new groups try vSeva and
  is where most growth will come from; the platform cost of a Seed group is about {inr(4 * r100['platform'] / r100['sevaks'])} a month.</p>
  <h3>Yearly revenue of each model</h3>
  {compare_table()}
  <p>Per Sevak earns the most, because it charges small and large groups fully. Slabs earn about {slab_gap}% less than per-Sevak billing but bring in more groups
  (the free slab) and are easier to sell to volunteer-run groups. The add-ons in section 8 close most of the gap.</p>
</section>

<section class="page">
  <p class="eyebrow">6 · Profit</p>
  <h2>Monthly and yearly profit (slab pricing)</h2>
  <p>Assumes {int(COLLECTION * 100)}% of billable groups actually pay (others sponsored, waived or late), 60% pay yearly (two months free), and
  {int(WA_ADOPTION * 100)}% of paying groups take the WhatsApp Reminders add-on at {inr(WA_ADDON)} a month.</p>
  <div class="box g" style="margin:4pt 0 2pt"><p style="margin:0"><b>Break-even:</b> about <b>{breakeven} groups</b> in the usual mix cover every running cost. Above that, more than
  {int(min(r['margin'] for r in rows if r['groups'] >= 50) * 100)}% of every rupee is profit, because the platforms cost very little per Sevak.</p></div>
  <h3>Per month</h3>
  {profit_table('m')}
  <h3>Per year</h3>
  {profit_table('y')}
</section>

<section class="page">
  <p class="eyebrow">7 · Scalability</p>
  <h2>How far vSeva can grow</h2>
  <p>vSeva is a small, read-heavy app: a Sevak records a few Vihars a month and checks stats. That load is light for Postgres.</p>
  <h3>Yearly revenue and costs as vSeva grows</h3>
  <div style="margin-top:4pt">{bar_chart([(str(r['groups']), r['rev'] * 12, (r['platform'] + r['gateway'] + r['support']) * 12) for r in rows])}</div>
  <p class="legend"><i style="background:#E8730C"></i>Yearly revenue <i style="background:#245E55"></i>Yearly costs (platforms, gateway, support) · number of groups below each pair</p>
  <table class="t left"><thead><tr><th>Groups</th><th>Sevaks</th><th>What is needed</th></tr></thead><tbody>
  <tr><td>Up to 200</td><td>~7,000</td><td>Supabase Pro on Micro compute, Netlify Personal or Pro. No code changes. Cost under {inr(model_row(200)['platform'])} a month.</td></tr>
  <tr><td>200–700</td><td>~25,000</td><td>Supabase Small compute ($15). Keep the read RPCs and device caching (already built). Move Android push to Firebase.</td></tr>
  <tr><td>700–1,700</td><td>~60,000</td><td>Supabase Medium ($60), egress overage starts (~$0.09 per GB). Serve the public website files from a CDN cache. Add database indexes as tables grow.</td></tr>
  <tr><td>1,700+</td><td>100,000+</td><td>Supabase Large; a read replica for the website and reports; MAU overage above 100,000 ($0.00325 each). Still under ₹1 per Sevak a month.</td></tr>
  </tbody></table>
  <div class="two">
    <div class="box g"><h3>Already in place</h3><ul>
      <li>One database for vSeva and SSG with brand separation (white-label ready).</li>
      <li>Read RPCs and change versions: the app downloads only what changed.</li>
      <li>Device caching and a slim service worker: repeat visits barely touch Netlify.</li>
      <li>Website data published as static files (leaderboard, routes), not live queries.</li>
      <li>Android live updates (Capgo, self-hosted): no store review for fixes.</li>
    </ul></div>
    <div class="box"><h3>Limits to watch</h3><ul>
      <li><b>Push notifications</b>: OneSignal cost grows per user. Firebase removes it.</li>
      <li><b>Netlify deploys</b>: each push deploys two sites (30 credits). Batch changes.</li>
      <li><b>Database connections</b>: Micro allows ~60 direct; the pooler handles more.</li>
      <li><b>Photos</b>: compress before upload (already done for avatars) so files stay small.</li>
      <li><b>Support time</b>: the real limit at scale is people, not servers (section 6 budgets it).</li>
    </ul></div>
  </div>
  <p><b>In short:</b> the current architecture can serve <b>1,000+ groups and 35,000+ Sevaks</b> with plan upgrades only, at a platform cost of about
  {inr(r1000['platform'] / r1000['sevaks'], 2)} per Sevak a month ({inr(r1000['platform_fcm'] / r1000['sevaks'], 2)} with Firebase push).</p>
</section>

<section class="page">
  <p class="eyebrow">8 · More ways to earn</p>
  <h2>Other payment methods and paid features</h2>
  <div class="two">
    <div>
      <h3>How groups can pay</h3>
      <ul>
        <li><b>Yearly plan with two months free</b>: one payment a year suits groups that collect funds once a year (Paryushan, new Vihar Year in October).</li>
        <li><b>UPI AutoPay (Razorpay Subscriptions)</b>: monthly mandate, no reminders needed.</li>
        <li><b>Payment link or UPI QR on WhatsApp</b>: Super Admin sends a Razorpay link; the Captain pays from the chat.</li>
        <li><b>Sangh / trust sponsorship</b>: a Sangh, trust or donor pays for one or more groups ("Sponsored by …" on the group's page). Fits the community well.</li>
        <li><b>Donations</b>: the website's Support us page, with 80G receipts if routed through a registered trust.</li>
        <li><b>Bank transfer with invoice</b> for trusts that need a GST invoice.</li>
      </ul>
      <h3>In the app, to make it work</h3>
      <ul>
        <li>A <b>Plan & billing</b> page for Captains: current slab, Sevak count, next bill, pay button, invoices.</li>
        <li><b>Grace period</b> of 15 days, then read-only (data kept, adding Vihars paused). Never delete a group's data for non-payment.</li>
        <li>Super Admin: plan per group, waive / sponsor switch, payment history (Razorpay webhook to a Netlify function).</li>
        <li>Automatic slab change when a group passes 10, 40 or 100 Sevaks, with a heads-up to the Captain.</li>
      </ul>
    </div>
    <div>
      <h3>Paid add-ons</h3>
      <table class="t left"><thead><tr><th>Add-on</th><th>Price idea</th></tr></thead><tbody>
      <tr><td><b>WhatsApp Vihar reminders</b> (built)</td><td>{inr(149)}–{inr(249)} / month</td></tr>
      <tr><td><b>White-label app</b> like SSG: own name, logo, Play Store app</td><td>{inr(4999)}+ / month or yearly licence + setup</td></tr>
      <tr><td><b>Onboarding & data import</b> (Sevaks, routes from Excel)</td><td>{inr(999)} one time</td></tr>
      <tr><td><b>Printed Vihar Seva ID cards</b> (QR, PVC)</td><td>{inr(60)}–{inr(100)} per card</td></tr>
      <tr><td><b>Advanced reports</b>: year-end PDF book, Sangh summary</td><td>{inr(499)} / year</td></tr>
      <tr><td><b>Federation view</b>: one dashboard for a Sangh with many groups</td><td>{inr(1999)} / month</td></tr>
      <tr><td><b>Featured listing</b> in the Jain Directory and map</td><td>{inr(199)} / month</td></tr>
      </tbody></table>
      <div class="box"><h3>Keep free for Sevaks</h3>
      <p style="margin:0">Never charge individual Sevaks: they are volunteers. The group or a sponsor pays; Sevaks always use vSeva free.
      Seva cards, the leaderboard and the Vihar route directory stay free; they are vSeva's marketing.</p></div>
    </div>
  </div>
  <h3>Upside not in the profit tables</h3>
  <p>One white-label licence per 100 groups at {inr(4999)} a month adds about {lakh(4999 * 12)} a year each; onboarding fees and ID cards add a few
  thousand rupees per new group. These are left out of section 6 so the profit figures stay conservative.</p>
</section>

<section class="page">
  <p class="eyebrow">9 · Next steps</p>
  <h2>What to do, in order</h2>
  <ol>
    <li><b>Upgrade Supabase to Pro now</b> ({inr(25 * FX)} a month) for daily backups, before any group pays.</li>
    <li><b>Check real usage</b> after a month on the Supabase and Netlify usage pages, and update the assumptions at the top of
    <code>docs/business/build_revenue_model.py</code>; the PDF rebuilds in seconds.</li>
    <li><b>Move Android push to Firebase Cloud Messaging</b> before passing 1,000 Android users (keeps push free).</li>
    <li><b>Announce pricing 60 days ahead</b>: existing groups stay free until the next Vihar Year (14 Oct 2027) as founding groups, or get the first year at half price.</li>
    <li><b>Build Plan & billing</b>: slabs from the Sevak count, Razorpay Subscriptions + payment links, grace period, Super Admin waive/sponsor.</li>
    <li><b>Register for GST</b> once yearly revenue nears ₹20 lakh (services threshold); prices in this report exclude GST.</li>
    <li><b>Launch the WhatsApp Reminders add-on</b> (already built and tested) as the first paid feature.</li>
  </ol>
  <h3>Sensitivity: what if the assumptions are off?</h3>
  <table class="t left"><thead><tr><th>Change</th><th>Effect at 100 groups (yearly net profit)</th></tr></thead><tbody>
  <tr><td>Base case</td><td>{lakh(r100['net'] * 12)}</td></tr>
  <tr><td>Only half the billable groups pay</td><td>{lakh((r100['net'] - r100['rev'] * (1 - 0.5 / COLLECTION) * (1 - GATEWAY)) * 12)}</td></tr>
  <tr><td>Usage per Sevak is 3× the estimate</td><td>{lakh(with_usage(3, 100)['net'] * 12)} ({usage3_note}); at 1,000 groups {lakh(with_usage(3, 1000)['net'] * 12)} instead of {lakh(r1000['net'] * 12)}</td></tr>
  <tr><td>Firebase push instead of OneSignal</td><td>{lakh(r100['net_fcm'] * 12)}</td></tr>
  <tr><td>No WhatsApp add-on sales</td><td>{lakh((r100['net'] - r100['addon'] * (1 - GATEWAY)) * 12)}</td></tr>
  </tbody></table>
  <p class="foot">Prepared for VJAS / vSeva. Model, assumptions and sources: docs/business/build_revenue_model.py. Not tax or legal advice; confirm GST
  and invoicing with a chartered accountant.</p>
</section>
</body></html>"""

# the "Paying groups" rows were formatted as money: show them as counts
import re
doc = re.sub(r'(<tr class=""><td>Paying groups</td>)(.*?)(</tr>)',
             lambda m: m.group(1) + re.sub(r'<td>[^<]*</td>', '', m.group(2)) + ''.join(
                 f'<td>{round(r["paying"])}</td>' for r in rows) + m.group(3), doc)

with tempfile.TemporaryDirectory() as tmp:
    src = pathlib.Path(tmp) / 'model.html'
    src.write_text(doc, encoding='utf-8')
    (HERE / 'vSeva-Revenue-Model.html').write_text(doc, encoding='utf-8')
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--no-pdf-header-footer', f'--print-to-pdf={OUT}', src.as_uri()],
                   check=True, capture_output=True, timeout=120)
print('wrote', OUT)
for r in rows:
    print(r['groups'], 'sevaks', round(r['sevaks']), 'platform', round(r['platform']), 'rev', round(r['rev']), 'net', round(r['net']), 'net/yr', round(r['net'] * 12))
print('today', round(now['platform']), 'breakeven', breakeven)
