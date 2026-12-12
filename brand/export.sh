set -e
cd /mnt/c/najem-build/brand
P=/root/najem-engines/export-venv/bin/python
$P compose.py
mkdir -p dist/svg dist/png
cp out/*.svg dist/svg/
cd dist
for f in svg/*.svg; do n=$(basename $f .svg); rsvg-convert -w 2048 $f -o png/$n.png; done
# Favicons from the app icon.
for s in 16 32 48 180 192 512; do rsvg-convert -w $s -h $s svg/najem-app-icon.svg -o png/najem-icon-$s.png; done
$P -c "
from PIL import Image
im=Image.open('png/najem-icon-512.png'); im.save('png/favicon.ico', sizes=[(16,16),(32,32),(48,48)])
"
cp svg/najem-app-icon.svg svg/favicon.svg
ls png svg
