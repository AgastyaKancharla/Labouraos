"""make-store-images.py PAGES OUT : store pictures from page pictures of the example-data build (390 px wide pages at 3x)."""
import os, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter
SRC, OUT = sys.argv[1], sys.argv[2]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
FONTS = os.path.join(ROOT, 'node_modules/@expo-google-fonts')
SORA = os.path.join(FONTS, 'sora/800ExtraBold/Sora_800ExtraBold.ttf')
PLEX = os.path.join(FONTS, 'ibm-plex-sans/500Medium/IBMPlexSans_500Medium.ttf')
NAVY, BLUE = (8, 30, 84), (0, 85, 192)
SIZES = {'google': (1080, 1920), 'iphone': (1320, 2868)}
SHOTS = [
    ('job_d1home', 'Jobs near\nyour home', 'Free to join and look around'),
    ('job_d3job', 'See the pay\nand timing first', 'Tap Interested. It is free'),
    ('job_e5interview', 'Your interview,\nplace and time', 'When both sides say yes'),
    ('biz_c1people', 'People who suit\nyour vacancy', 'Looking is free'),
    ('biz_d3person', 'Both say yes,\nthen you meet', 'Phone numbers are not shown'),
    ('job_a1welcome', 'In your\nlanguage', 'English, Hindi, Kannada, Telugu, Tamil, Malayalam'),
]

def fade(w, h, across=False):
    im = Image.new('RGB', (w, h)); d = ImageDraw.Draw(im); n = w if across else h
    for i in range(n):
        c = tuple(int(NAVY[k] + (BLUE[k] - NAVY[k]) * i / n) for k in range(3))
        d.line([(i, 0), (i, h)] if across else [(0, i), (w, i)], fill=c)
    return im

def mask(size, r):
    m = Image.new('L', size, 0); ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], r, fill=255); return m

def page(name, W, H, title, sub, path):
    im = fade(W, H); d = ImageDraw.Draw(im); k = W / 1080
    y = int(96 * k * (1 if H / W < 2 else 1.7))
    big, small = ImageFont.truetype(SORA, int(74 * k)), ImageFont.truetype(PLEX, int(40 * k))
    for line in title.split('\n'):
        d.text((W / 2, y), line, font=big, fill='white', anchor='mt'); y += int(92 * k)
    d.text((W / 2, y + int(14 * k)), sub, font=small, fill=(252, 206, 0), anchor='mt'); top = y + int(104 * k)
    ph = Image.open(os.path.join(SRC, name + '.png')).convert('RGB')
    w = int(W * .80); ph = ph.resize((w, int(ph.height * w / ph.width)), Image.LANCZOS)
    h = H - top
    screen = Image.new('RGB', (w, h), (238, 243, 252)); screen.paste(ph, (0, 0))
    x, r, b = (W - w) // 2, int(46 * k), int(12 * k)
    shade = Image.new('RGBA', im.size, (0, 0, 0, 0)); ImageDraw.Draw(shade).rounded_rectangle([x - b, top, x + w + b, H + 200], r, fill=(0, 0, 0, 120))
    im.paste((0, 0, 0), (0, 0), shade.filter(ImageFilter.GaussianBlur(int(22 * k))).split()[3])
    frame = Image.new('RGB', (w + 2 * b, h + 200), 'white'); im.paste(frame, (x - b, top - b), mask(frame.size, r + b))
    tall = Image.new('RGB', (w, h + 200)); tall.paste(screen, (0, 0)); im.paste(tall, (x, top), mask(tall.size, r))
    im.save(path, quality=93)

for store, (W, H) in SIZES.items():
    os.makedirs(os.path.join(OUT, store), exist_ok=True)
    for i, (name, title, sub) in enumerate(SHOTS, 1):
        page(name, W, H, title, sub, os.path.join(OUT, store, f'phone-{i}.jpg'))

fg = fade(1024, 500, True); d = ImageDraw.Draw(fg)
icon = Image.open(os.path.join(ROOT, 'assets/icon.png')).convert('RGB').resize((300, 300), Image.LANCZOS); fg.paste(icon, (70, 100), mask(icon.size, 66))
wm = Image.open(os.path.join(ROOT, 'assets/wordmark.png')).convert('RGBA'); wm = wm.resize((520, int(wm.height * 520 / wm.width)), Image.LANCZOS); fg.paste(wm, (430, 158), wm)
d.text((434, 158 + wm.height + 30), 'Find work. Find staff.', font=ImageFont.truetype(PLEX, 38), fill='white')
fg.save(os.path.join(OUT, 'feature-graphic.png'))
