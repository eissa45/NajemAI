import subprocess, re
from PIL import Image, ImageDraw, ImageFilter, ImageChops
S = 12
im = Image.open('reference.jpg').convert('L').crop((1325, 60, 1495, 192))
im = im.resize((im.width*S, im.height*S), Image.BICUBIC).filter(ImageFilter.GaussianBlur(S*0.35))
bw = im.point(lambda v: 0 if v < 150 else 255, 'L')
W, H = bw.size
# Star: flood fill from its centre (preview 700px wide ~ crop*4.12; star centre ~ (540,190) in preview).
f = W / 700
seed = (int(540*f), int(190*f))
assert bw.getpixel(seed) == 0, bw.getpixel(seed)
star = bw.copy(); ImageDraw.floodfill(star, seed, 128)
starmask = star.point(lambda v: 255 if v == 128 else 0)
nmask = ImageChops.subtract(bw.point(lambda v: 255 - v), starmask)  # white = N
bbox = starmask.getbbox(); print('star bbox', bbox, 'N bbox', nmask.getbbox())
# Measured star centre: row/column of greatest width/height.
px = starmask.load()
x0, y0, x1, y1 = bbox
cy = max(range(y0, y1), key=lambda y: sum(1 for x in range(x0, x1) if px[x, y]))
cx = max(range(x0, x1), key=lambda x: sum(1 for y in range(y0, y1) if px[x, y]))
print('centre', cx, cy, 'arms L R U D', cx-x0, x1-cx, cy-y0, y1-cy)
# Waist: half-width of the star at 1/2 of the upper arm.
nmask.point(lambda v: 0 if v else 255).convert('1').save('n.pbm')
subprocess.run(['potrace', 'n.pbm', '-s', '-o', 'n.svg', '-t', '40', '-a', '1.0', '-O', '0.4', '--flat'], check=True)
open('star.txt', 'w').write(f'{cx} {cy} {cx-x0} {x1-cx} {cy-y0} {y1-cy} {W} {H}')
starmask.point(lambda v: 0 if v else 255).convert('1').save('s.pbm')
subprocess.run(['potrace', 's.pbm', '-s', '-o', 's.svg', '-t', '40', '-a', '1.0', '-O', '0.4', '--flat'], check=True)
