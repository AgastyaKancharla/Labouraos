#!/usr/bin/env python3
"""Copies the pictures of the approved design into customer/assets/blue/ (small files) and writes src/blue/images.ts.

    python3 customer/scripts/blue-assets.py        needs Pillow, fontTools, brotli and Playwright (Chromium)
"""
import glob, os, re, sys
from fontTools.ttLib import TTFont
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
DESIGN = os.environ.get('LABOURA_DESIGN', '/home/claude/laboura')
SRC, OUT = DESIGN + '/project/assets/', os.path.join(HERE, '..', 'assets', 'blue') + '/'
for d in ('work', 'dots', 'pics', 'fonts'):
    os.makedirs(OUT + d, exist_ok=True)

for f in sorted(glob.glob(SRC + 'work/*.jpg')):
    im = Image.open(f).convert('RGB')
    im.thumbnail((640, 640))
    im.save(OUT + 'work/' + os.path.basename(f)[:-4] + '.webp', quality=68, method=6)
for f in sorted(glob.glob(SRC + 'dots/*.webp')):
    im = Image.open(f).convert('RGBA')
    im.thumbnail((400, 400))
    im.save(OUT + 'dots/' + os.path.basename(f), quality=74, method=6)
em = Image.open(SRC + 'emblem.webp').convert('RGBA')
em.save(OUT + 'pics/emblem.webp', quality=86, method=6)
for n in ('land-day', 'land-night'):
    Image.open(SRC + f'sky/{n}.webp').convert('RGBA').save(OUT + f'pics/{n}.webp', quality=72, method=6)

# Drawings (SVG) become pictures: (file, width, height) in points, drawn three times as large.
DRAWN = {'skyline-night': ('skyline-night.svg', 390, 0), 'india-night': ('india-night.svg', 390, 0), 'india-row': ('india-row.svg', 390, 0), 'card-waves': ('card/waves.svg', 362, 150), 'card-waves-light': ('card/waves2.svg', 362, 150),
         'card-rose': ('card/rose.svg', 76, 76), 'card-rose-light': ('card/rose2.svg', 76, 76), 'card-me': ('card/me.svg', 70, 84), 'card-shop': ('card/shop.svg', 70, 84), 'card-seal': ('card/seal.svg', 34, 34), 'glass-shop': ('glass/shop-w.svg', 84, 84)}
with sync_playwright() as p:
    b = p.chromium.launch()
    g = b.new_page(viewport={'width': 400, 'height': 900}, device_scale_factor=3)

    def shot(svg, name):
        g.set_content('<body style="margin:0;background:transparent"><div id="x" style="display:inline-block;line-height:0;overflow:hidden">' + svg + '</div>')
        g.wait_for_timeout(80)
        g.locator('#x').screenshot(path='/tmp/_blue.png', omit_background=True)
        im = Image.open('/tmp/_blue.png')
        im.save(OUT + f'pics/{name}.webp', quality=80, method=6)
        print(name, im.size)

    for name, (f, w, h) in DRAWN.items():
        svg = open(SRC + f, encoding='utf8').read()
        vb = [float(x) for x in re.search(r'viewBox="([^"]+)"', svg)[1].split()]
        h = h or round(w * vb[3] / vb[2])
        head = re.sub(r'\s(width|height|preserveAspectRatio)="[^"]*"', '', re.search(r'<svg[^>]*>', svg)[0])
        keep = ' preserveAspectRatio="none"' if 'preserveAspectRatio="none"' in svg else ' preserveAspectRatio="xMidYMid slice"'
        shot(re.sub(r'<svg[^>]*>', lambda m: head[:-1] + f' width="{w}" height="{h}"{keep}>', svg, count=1), name)
    land = re.search(r'<svg class="land".*?</svg>', open(DESIGN + '/src/Main.html', encoding='utf8').read(), re.S)[0]
    shot(land.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ', 1), 'open-land')
    b.close()

# The LABOURA lettering as a font: the word "Laboura" in a sentence is drawn with it (ui/Txt.tsx).
font = TTFont(DESIGN + '/fonts_src/laboura.woff2')
font.flavor = None
font.save(OUT + 'fonts/laboura.otf')


def key(f):
    return os.path.basename(f).rsplit('.', 1)[0]


with open(os.path.join(HERE, '..', 'src', 'blue', 'images.ts'), 'w', encoding='utf8') as f:
    f.write('/* Made by customer/scripts/blue-assets.py. Do not edit by hand. */\n')
    f.write("import type { ImageSourcePropType } from 'react-native';\n")
    for const, d, say in (('WORK', 'work', 'Photos of people at work.'), ('DOTS', 'dots', 'The dot-art pictures ("living dots").'), ('PICS', 'pics', 'Logo, skies, skylines and the parts of the Laboura card.')):
        fs = sorted(glob.glob(OUT + d + '/*.webp'))
        f.write(f'\n/** {say} */\nconst {const} = {{\n' + ''.join(f"  '{key(x)}': require('../../assets/blue/{d}/{os.path.basename(x)}') as ImageSourcePropType,\n" for x in fs) + '} as const;\n')
    f.write('\nexport const images = { work: WORK, dots: DOTS, pics: PICS } as const;\nexport type WorkPhoto = keyof typeof WORK;\nexport type DotShape = keyof typeof DOTS;\nexport type Pic = keyof typeof PICS;\n')
size = sum(os.path.getsize(x) for x in glob.glob(OUT + '**/*.*', recursive=True))
print(len(glob.glob(OUT + 'work/*')), 'photos,', size // 1024, 'KB in all')
