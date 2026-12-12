import re
GOLD = '#C8A56A'
def inner(fn):
    s = open(fn).read()
    s = re.sub(r'^.*?<svg[^>]*>', '', s, flags=re.S).replace('</svg>', '').strip()
    s = re.sub(r'<title>.*?</title>', '', s)
    vb = re.search(r'viewBox="([^"]+)"', open(fn).read()).group(1)
    return vb, s
hvb, h = inner('out/najem-logo-horizontal.svg')
# Theme-aware fills: the N and the wordmarks follow the theme; the stars stay gold.
h = h.replace('fill="#3B0D6A"', 'fill="var(--najem-logo-ink)"')
h = h.replace('<g transform="translate(0,1584) scale(0.1,-0.1)"><path fill="var(--najem-logo-ink)"', '<g transform="translate(0,1584) scale(0.1,-0.1)"><path fill="var(--najem-logo-mark)"', 1)
ivb, i = inner('out/najem-app-icon.svg')
mvb, m = inner('out/najem-monogram.svg')
m = m.replace('fill="#3B0D6A"', 'fill="var(--najem-logo-mark)"')
out = f"""// Generated from the approved Najem AI logo (brand/compose.py). Do not edit by hand.
export const LOGO_HORIZONTAL = {{ viewBox: '{hvb}', body: {h!r} }};
export const LOGO_ICON = {{ viewBox: '{ivb}', body: {i!r} }};
export const LOGO_MONOGRAM = {{ viewBox: '{mvb}', body: {m!r} }};
"""
open('/mnt/c/najem-build/ws-tools/frontend/src/components/branding/logoPaths.ts', 'w').write(out.replace("body: '", "body: '"))
print(len(out))
