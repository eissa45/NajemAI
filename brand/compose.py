import re, json
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.transformPen import TransformPen

PURPLE, GOLD, IVORY, PLUM = '#3B0D6A', '#C8A56A', '#F7F3EA', '#1A0B2E'

def potrace_path(fn):
    s = open(fn).read()
    return ' '.join(re.findall(r'<path d="([^"]+)"', s, re.S)).replace('\n', ' ')

# Monogram canvas: potrace output with transform translate(0,1584) scale(.1,-.1).
N_D, S_D = potrace_path('n.svg'), potrace_path('s.svg')
POT = 'translate(0,1584) scale(0.1,-0.1)'
MB = (87, 234, 1892, 1428)  # union bbox of N and star in canvas px
cx, cy, aL, aR, aU, aD, W, H = map(float, open('star.txt').read().split())

def mark_group(n_fill, star_fill, star_cls='najem-star'):
    return (f'<g transform="{POT}"><path fill="{n_fill}" d="{N_D}"/></g>'
            f'<g class="{star_cls}" style="transform-box:fill-box;transform-origin:center"><g transform="{POT}"><path fill="{star_fill}" d="{S_D}"/></g></g>')

def small_star(x, y, size, fill):
    # The letter star: the monogram star scaled so its height is `size`, centred on (x, y).
    k = size / (aU + aD)
    return f'<g transform="translate({x:.1f},{y:.1f}) scale({k:.5f}) translate({-cx:.1f},{-cy:.1f}) {POT}"><path fill="{fill}" d="{S_D}"/></g>'

def contours(glyphset, name, dx, dy, scale):
    rp = DecomposingRecordingPen(glyphset); glyphset[name].draw(rp)
    out, cur = [], []
    for op, args in rp.value:
        cur.append((op, args))
        if op in ('closePath', 'endPath'):
            out.append(cur); cur = []
    res = []
    for c in out:
        sp = SVGPathPen(None); bp = BoundsPen(None)
        t = (scale, 0, 0, -scale, dx, dy)
        tp, tb = TransformPen(sp, t), TransformPen(bp, t)
        for op, args in c:
            getattr(tp, op)(*args); getattr(tb, op)(*args)
        res.append((sp.getCommands(), bp.bounds))
    return res

def shape(fontfile, text, rtl=False):
    blob = hb.Blob.from_file_path(fontfile); face = hb.Face(blob); font = hb.Font(face)
    buf = hb.Buffer(); buf.add_str(text); buf.guess_segment_properties()
    hb.shape(font, buf, {'kern': True, 'liga': True})
    tt = TTFont(fontfile); order = tt.getGlyphOrder()
    return tt, [(order[i.codepoint], i.cluster, p.x_advance, p.x_offset, p.y_offset) for i, p in zip(buf.glyph_infos, buf.glyph_positions)]

def setline(fontfile, text, width, baseline, dot_cluster, dotless_text):
    """Outlines of `dotless_text` scaled to `width`; returns (paths, star centre, dot height, bbox)."""
    tt, glyphs = shape(fontfile, dotless_text)
    adv = sum(g[2] for g in glyphs); scale = width / adv
    gs = tt.getGlyphSet(); x = 0; paths = []; bb = [1e9, 1e9, -1e9, -1e9]
    for name, cl, a, xo, yo in glyphs:
        for d, b in contours(gs, name, x + xo * scale, baseline - yo * scale, scale):
            if b: paths.append(d); bb = [min(bb[0], b[0]), min(bb[1], b[1]), max(bb[2], b[2]), max(bb[3], b[3])]
        x += a * scale
    # Where the dot sits in the normal spelling.
    tt2, g2 = shape(fontfile, text); gs2 = tt2.getGlyphSet(); x = 0; dot = None
    for name, cl, a, xo, yo in g2:
        if cl == dot_cluster:
            cs = contours(gs2, name, x + xo * scale, baseline - yo * scale, scale)
            cs = [b for d, b in cs if b]
            if not cs:
                x += a * scale; continue
            top = min(cs, key=lambda b: b[1])  # highest on the page (smallest y)
            if dot is None or top[1] < dot[1]: dot = top
        x += a * scale
    centre = ((dot[0] + dot[2]) / 2, (dot[1] + dot[3]) / 2)
    return paths, centre, dot[3] - dot[1], bb

PF = 'Playfair-600.ttf'; AR = '/root/najem-engines/assets/fonts/IBMPlexSansArabic-Bold.ttf'
mw = MB[2] - MB[0]
LAT_W = mw * 860 / 505; AR_W = mw * 840 / 505
lat, lat_star, lat_dot, lat_bb = setline(PF, 'Najem AI', LAT_W, 0, 2, 'Naȷem AI')
ara, ara_star, ara_dot, ara_bb = setline(AR, 'نجم للذكاء الاصطناعي', AR_W, 0, 0, 'ٮجم للذكاء الاصطناعي')
json.dump({'lat_bb': lat_bb, 'ara_bb': ara_bb, 'lat_star': lat_star, 'ara_star': ara_star, 'lat_dot': lat_dot, 'ara_dot': ara_dot}, open('metrics.json', 'w'), indent=1)

def words(fill, star, dy_lat, dy_ara, dx_lat, dx_ara):
    f = mw / 505
    s = f'<g transform="translate({dx_lat:.1f},{dy_lat:.1f})" fill="{fill}"><path d="{" ".join(lat)}"/></g>'
    s += f'<g transform="translate({dx_lat:.1f},{dy_lat:.1f})">' + small_star(lat_star[0], lat_star[1] - 6 * f, 64 * f, star) + '</g>'
    s += f'<g transform="translate({dx_ara:.1f},{dy_ara:.1f})" fill="{fill}"><path d="{" ".join(ara)}"/></g>'
    s += f'<g transform="translate({dx_ara:.1f},{dy_ara:.1f})">' + small_star(ara_star[0], ara_star[1] - 8 * f, 56 * f, star) + '</g>'
    return s

def svg(vb, body, bg=None, title='Najem AI — نجم للذكاء الاصطناعي'):
    x, y, w, h = vb
    r = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{bg}"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x:.0f} {y:.0f} {w:.0f} {h:.0f}" role="img" aria-label="{title}"><title>{title}</title>{r}{body}</svg>\n'

import os; os.makedirs('out', exist_ok=True)
pad = 60
# Monogram alone.
for nm, nf in (('monogram', PURPLE), ('monogram-gold', GOLD), ('monogram-ivory', IVORY)):
    open(f'out/najem-{nm}.svg', 'w').write(svg((MB[0]-pad, MB[1]-pad, mw+2*pad, MB[3]-MB[1]+2*pad), mark_group(nf, GOLD), title='Najem AI'))

# Primary (stacked): measured gaps from the reference.
f = mw / 505
lat_top = MB[3] + 40 * f
dy_lat = lat_top - lat_bb[1]
mid = (MB[0] + MB[2]) / 2
dx_lat = mid - (lat_bb[0] + lat_bb[2]) / 2
ara_top = dy_lat + lat_bb[3] + 30 * f
dy_ara = ara_top - ara_bb[1]
dx_ara = mid - (ara_bb[0] + ara_bb[2]) / 2
left = min(MB[0], dx_lat + lat_bb[0], dx_ara + ara_bb[0]) - pad
right = max(MB[2], dx_lat + lat_bb[2], dx_ara + ara_bb[2]) + pad
top = min(MB[1], dy_lat + lat_star[1] - 45 * f) - pad
bottom = dy_ara + ara_bb[3] + pad
vb = (left, top, right - left, bottom - top)
open('out/najem-logo-primary.svg', 'w').write(svg(vb, mark_group(PURPLE, GOLD) + words(PURPLE, GOLD, dy_lat, dy_ara, dx_lat, dx_ara)))
open('out/najem-logo-dark.svg', 'w').write(svg(vb, mark_group(GOLD, GOLD) + words(IVORY, GOLD, dy_lat, dy_ara, dx_lat, dx_ara)))

# Horizontal: monogram, a thin gold rule, then the two wordmarks stacked (as in the reference header).
hscale = 0.62
lat_h = lat_bb[3] - lat_bb[1]
x0 = MB[2] + 160; rule = x0
tx = rule + 160
lw = (lat_bb[2] - lat_bb[0]) * hscale
mark_mid = (MB[1] + MB[3]) / 2
block_h = (lat_bb[3] - lat_bb[1] + 30 * f + ara_bb[3] - ara_bb[1]) * hscale
btop = mark_mid - block_h / 2
def hwords(fill, star):
    g = f'<g transform="translate({tx:.1f},{btop:.1f}) scale({hscale})">'
    inner = words(fill, star, -lat_bb[1], (lat_bb[3] - lat_bb[1]) + 30 * f - ara_bb[1], -lat_bb[0], -lat_bb[0] + ((lat_bb[2]-lat_bb[0]) - (ara_bb[2]-ara_bb[0])) / 2 - ara_bb[0] + lat_bb[0])
    return g + inner + '</g>'
hvb = (MB[0] - pad, min(MB[1], btop - lat_dot) - pad, tx + lw - MB[0] + 2 * pad + 45 * f, max(MB[3], btop + block_h) - min(MB[1], btop - lat_dot) + 2 * pad)
rl = f'<rect x="{rule-4}" y="{MB[1]+120}" width="8" height="{MB[3]-MB[1]-240}" fill="{GOLD}"/>'
open('out/najem-logo-horizontal.svg', 'w').write(svg(hvb, mark_group(PURPLE, GOLD) + rl + hwords(PURPLE, GOLD)))
open('out/najem-logo-horizontal-dark.svg', 'w').write(svg(hvb, mark_group(GOLD, GOLD) + rl + hwords(IVORY, GOLD)))

# App icon: rounded royal-purple square, gold monogram, nothing else.
side = max(mw, MB[3] - MB[1]) * 1.55
ix, iy = (MB[0] + MB[2]) / 2 - side / 2, (MB[1] + MB[3]) / 2 - side / 2
icon = f'<rect x="{ix:.1f}" y="{iy:.1f}" width="{side:.1f}" height="{side:.1f}" rx="{side*0.225:.1f}" fill="{PURPLE}"/>' + mark_group(GOLD, GOLD)
open('out/najem-app-icon.svg', 'w').write(svg((ix, iy, side, side), icon, title='Najem AI'))
print('done')
