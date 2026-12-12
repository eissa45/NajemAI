import re, numpy as np, uharfbuzz as hb
from svgpathtools import parse_path
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import RecordingPen, DecomposingRecordingPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen

RP='#3B0D6A'; DP='#6A2EBB'; GOLD='#C8A56A'; IVORY='#F7F3EA'; PLUM='#1A0B2E'
F='/tmp/w/fonts/'

# ---------- monogram (traced N + fitted star), units = 1/8 source px
src=open('/tmp/w/n.svg').read()
d=' '.join(re.findall(r'<path d="([^"]+)"',src,re.S))
N=parse_path(d)
# undo potrace transform translate(0,960) scale(1,-1)
N=N.scaled(1,-1).translated(complex(0,960))
x0,x1,y0,y1=N.bbox()
STAR_C=(1086,291); STAR_A=211; STAR_B=203; Q=0.067
def star_d(cx,cy,a,b,q=Q):
    pts=[(0,-a),(b,0),(0,a),(-b,0)]
    s=f'M{cx:.2f},{cy-a:.2f}'
    for i in range(4):
        p0=pts[i];p1=pts[(i+1)%4]
        c=(q*(p0[0]+p1[0]),q*(p0[1]+p1[1]))
        s+=f' Q{cx+c[0]:.2f},{cy+c[1]:.2f} {cx+p1[0]:.2f},{cy+p1[1]:.2f}'
    return s+' Z'
# normalize monogram: origin at bbox(N ∪ star) top-left, scale 1/8
MX0=min(x0,STAR_C[0]-STAR_B); MY0=min(y0,STAR_C[1]-STAR_A)
MX1=max(x1,STAR_C[0]+STAR_B); MY1=max(y1,STAR_C[1]+STAR_A)
SC=1/8
Nn=N.translated(complex(-MX0,-MY0)).scaled(SC)
MW=(MX1-MX0)*SC; MH=(MY1-MY0)*SC
N_D=Nn.d()
N_D=re.sub(r'(\d+\.\d{3})\d+',r'\1',N_D)
STAR_MAIN=star_d((STAR_C[0]-MX0)*SC,(STAR_C[1]-MY0)*SC,STAR_A*SC,STAR_B*SC)
print('monogram size',MW,MH)

def mono_group(color, x, y, w):
    s=w/MW
    return f'<g transform="translate({x:.3f},{y:.3f}) scale({s:.5f})" fill="{color}"><path d="{N_D}"/><path d="{STAR_MAIN}"/></g>'

# ---------- text shaping
def glyph_paths(fontfile, text, features=None, replace=None):
    blob=hb.Blob.from_file_path(fontfile); face=hb.Face(blob); font=hb.Font(face)
    buf=hb.Buffer(); buf.add_str(text); buf.guess_segment_properties()
    hb.shape(font,buf,features or {})
    tt=TTFont(fontfile); gs=tt.getGlyphSet(); order=tt.getGlyphOrder()
    out=[]; x=0
    for info,pos in zip(buf.glyph_infos,buf.glyph_positions):
        name=order[info.codepoint]
        out.append((name,x+pos.x_offset,pos.y_offset,info.cluster))
        x+=pos.x_advance
    return out,x,gs,tt

def contours(gs,name):
    p=DecomposingRecordingPen(gs); gs[name].draw(p)
    cs=[];cur=[]
    for op,args in p.value:
        cur.append((op,args))
        if op in('closePath','endPath'): cs.append(cur);cur=[]
    return cs
def cbbox(c):
    pts=[pt for op,args in c for pt in args]
    xs=[p[0] for p in pts];ys=[p[1] for p in pts]
    return min(xs),min(ys),max(xs),max(ys)
def contour_d(c,dx,dy,s):
    # font units y-up -> svg y-down, scale s, offset
    def P(p): return f'{dx+p[0]*s:.2f},{dy-p[1]*s:.2f}'
    out=''
    for op,args in c:
        if op=='moveTo': out+='M'+P(args[0])
        elif op=='lineTo': out+='L'+P(args[0])
        elif op=='curveTo': out+='C'+' '.join(P(a) for a in args)
        elif op=='qCurveTo':
            # expand implied on-curve points
            pts=list(args)
            if len(pts)==2: out+='Q'+P(pts[0])+' '+P(pts[1])
            else:
                for i in range(len(pts)-1):
                    c0=pts[i]
                    if i<len(pts)-2:
                        n=pts[i+1]; on=((c0[0]+n[0])/2,(c0[1]+n[1])/2)
                    else: on=pts[i+1]
                    out+='Q'+P(c0)+' '+P(on)
        elif op=='closePath': out+='Z'
    return out

def english(width, baseline_y, cx, weight=700):
    f=F+f'Playfair-{weight}.ttf'
    gl,adv,gs,tt=glyph_paths(f,'Najem AI')
    upm=tt['head'].unitsPerEm
    s=width/adv*1.0
    # measure ink bbox
    left=cx-width/2
    d='';dot=None
    for name,x,y,cl in gl:
        cs=contours(gs,name)
        if name=='j':
            # dot = contour with highest yMin
            hi=max(cs,key=lambda c:cbbox(c)[1])
            b=cbbox(hi); dot=((left+(x+(b[0]+b[2])/2)*s),(baseline_y-((b[1]+b[3])/2)*s),(b[3]-b[1])*s)
            cs=[c for c in cs if c is not hi]
        for c in cs: d+=contour_d(c,left+x*s,baseline_y-y*s,s)
    capH=tt['OS/2'].sCapHeight*s
    return d,dot,capH

def arabic(width, baseline_y, cx, weight=700):
    f=F+f'Plex-{weight}.ttf'
    text='نجم للذكاء الاصطناعي'
    gl,adv,gs,tt=glyph_paths(f,text)
    s=width/adv; left=cx-width/2
    # find the glyph for cluster 0 (ن)
    d='';dot=None
    noon=[g for g in gl if g[3]==0]
    for name,x,y,cl in gl:
        cs=contours(gs,name)
        if cl==0:
            hi=max(cs,key=lambda c:cbbox(c)[1])
            b=cbbox(hi); dot=((left+(x+(b[0]+b[2])/2)*s),(baseline_y-((b[1]+b[3])/2)*s),(b[3]-b[1])*s)
            print('noon glyph',name,'contours',len(cs),'dot bbox',b)
            cs=[c for c in cs if c is not hi]
        for c in cs: d+=contour_d(c,left+x*s,baseline_y-y*s,s)
    return d,dot

def letter_star(cx,cy,h,color):
    a=h/2; b=a*STAR_B/STAR_A
    return f'<path fill="{color}" d="{star_d(cx,cy,a,b,0.1)}"/>'

# reference proportions (source px, primary panel): mono w125 at y56..136; EN width 216 baseline 179.5; AR width 210 baseline ~210; j-star h15 @y145; ar-star h11.5
def stacked(fg_mono, fg_text, star, bg=None, pad=14):
    cx=128.0
    mono=mono_group(fg_mono, cx-125/2-0.5, 56, 125)
    en,jdot,capH=english(216,179.5,cx)
    ar,ndot=arabic(210,210.5,cx)
    js=letter_star(jdot[0],145,17,star)
    ns=letter_star(ndot[0],194,14.5,star)
    x0,y0,x1,y1=cx-216/2-pad,56-pad,cx+216/2+pad,222+pad
    bgr=f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="{bg}"/>' if bg else ''
    return svg(x0,y0,x1-x0,y1-y0, bgr+mono+f'<path fill="{fg_text}" d="{en}"/><path fill="{fg_text}" d="{ar}"/>'+js+ns), (jdot,ndot,capH)

def horizontal(fg_mono, fg_text, star, rule, bg=None, pad=14):
    # matches the header lockup: monogram | divider | EN over AR
    mono=mono_group(fg_mono, 0, 4, 150)
    mh=150*MH/MW
    tx=190; en_w=300
    en,jdot,capH=english(en_w,70,tx+en_w/2)
    ar,ndot=arabic(en_w*0.78,113,tx+en_w/2)
    js=letter_star(jdot[0],jdot[1]+0.009*en_w,17/216*en_w,star)
    ns=letter_star(ndot[0],ndot[1]-0.014*en_w*0.78,14.5/210*en_w*0.78,star)
    rl=f'<rect x="168" y="10" width="1.6" height="{mh-6}" fill="{rule}"/>'
    w=tx+en_w; h=max(mh+4,125)
    x0,y0=-pad,-pad
    bgr=f'<rect x="{x0}" y="{y0}" width="{w+2*pad}" height="{h+2*pad}" fill="{bg}"/>' if bg else ''
    return svg(x0,y0,w+2*pad,h+2*pad,bgr+mono+rl+f'<path fill="{fg_text}" d="{en}"/><path fill="{fg_text}" d="{ar}"/>'+js+ns)

def svg(x,y,w,h,body):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x:.2f} {y:.2f} {w:.2f} {h:.2f}" width="{w:.0f}" height="{h:.0f}">{body}</svg>\n'

O='/tmp/w/out/'
def W(n,s): open(O+n,'w').write(s)
p,info=stacked(RP,RP,GOLD); W('najem-logo-primary.svg',p); print(info)
W('najem-logo-dark.svg',stacked(GOLD,IVORY,GOLD,bg=PLUM)[0])
W('najem-logo-dark-transparent.svg',stacked(GOLD,IVORY,GOLD)[0])
W('najem-monogram.svg',svg(0,0,MW,MH,mono_group(RP,0,0,MW)))
W('najem-monogram-gold.svg',svg(0,0,MW,MH,mono_group(GOLD,0,0,MW)))
W('najem-logo-horizontal.svg',horizontal(RP,RP,GOLD,GOLD))
W('najem-logo-horizontal-dark.svg',horizontal(GOLD,IVORY,GOLD,GOLD,bg=PLUM))
# app icon 1024, rounded square radius ~ 22.5%, monogram ~62% width, optically centred
S=1024; mw=S*0.64; mh=mw*MH/MW
icon=f'<rect width="{S}" height="{S}" rx="{S*0.225}" fill="{RP}"/>'+mono_group(GOLD,(S-mw)/2,(S-mh)/2+S*0.01,mw)
W('najem-app-icon.svg',svg(0,0,S,S,icon))
# favicon: rounded square, bigger monogram for small sizes
mw=S*0.78; mh=mw*MH/MW
fav=f'<rect width="{S}" height="{S}" rx="{S*0.2}" fill="{RP}"/>'+mono_group(GOLD,(S-mw)/2,(S-mh)/2,mw)
W('favicon.svg',svg(0,0,S,S,fav))
print('done')
