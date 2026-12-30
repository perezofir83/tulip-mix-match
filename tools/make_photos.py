"""Real product photos for the shelf (Elinor, 29 Dec 2026: real photos, not renders). Writes img/photo/<id>.jpg,
and img/stage/<id>.webp: the same cut-out with a transparent background, for the builder stage (js/stage.js).
Usage: python3 tools/make_photos.py <folder with <id>.png cut-outs>
Cut-outs: Elinor's PNG files, or tools/cutout.swift on a photo (swiftc -O tools/cutout.swift -o cutter; ./cutter <out> <photos>)."""
import json, sys
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter
R = Path(__file__).parents[1]; SRC = Path(sys.argv[1]); OUT = R / 'img/photo'; OUT.mkdir(exist_ok=True); STAGE = R / 'img/stage'; STAGE.mkdir(exist_ok=True)
PX = 26; WIDE = {'spoons': 23, 'bouquet': 27, 'coasters': 13}  # pixels per cm; things that lie down are measured by their width
sizes = {}
W, H, BG = 480, 600, (243, 243, 243)
cat = {i['id']: i for i in json.loads((R / 'data/catalog.json').read_text())}

def symmetric(im, cx):  # a bottle that touches its neighbour: keep only what is inside its own mirror image
    a = im.getchannel('A'); m = Image.new('L', im.size, 0); m.paste(a.transpose(Image.FLIP_LEFT_RIGHT), (round(2 * cx - im.width), 0))
    im.putalpha(ImageChops.multiply(a, m)); return im
def gained(im, k): return Image.merge('RGBA', [c.point(lambda v: min(255, round(v * k))) for c in im.split()[:3]] + [im.getchannel('A')])
def patch(im, poly, move, gain=1):  # a corner of a flat box that something small covered: copy the clean cardboard next to it
    m = Image.new('L', im.size, 0); ImageDraw.Draw(m).polygon([(x * im.width, y * im.height) for x, y in poly], fill=255)
    src = Image.new('RGBA', im.size, 0); src.paste(gained(im, gain), (round(move[0] * im.width), round(move[1] * im.height)))
    im.paste(src, (0, 0), m.filter(ImageFilter.GaussianBlur(2))); return im
FIX = json.loads((R / 'tools/photo_fixes.json').read_text())  # small repairs, in fractions of the cut-out

for f in sorted(SRC.glob('*.png')):
    it = cat.get(f.stem)
    if not it: print('skip', f.stem); continue
    im = Image.open(f).convert('RGBA'); fx = FIX.get(f.stem, {})
    if 'cx' in fx: im = symmetric(im, fx['cx'] * im.width)
    for p in fx.get('patch', []): im = patch(im, *p)
    im = gained(im, fx.get('bright', 1))
    if 'keep' in fx: x0, y0, x1, y1 = fx['keep']; im = im.crop([round(v) for v in (x0 * im.width, y0 * im.height, x1 * im.width, y1 * im.height)])
    im = im.crop(im.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox())
    flat = im
    if it['id'] == 'bouquet': im = im.rotate(-19, Image.BICUBIC, expand=True); im = im.crop(im.getchannel('A').point(lambda v: 255 if v > 40 else 0).getbbox())  # it lies on the floor, not on a block
    cm = WIDE[it['id']] * im.height / im.width if it['id'] in WIDE else it['h']
    k = cm * PX / im.height; st = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS); a = st.getchannel('A').filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(.5)); st.putalpha(a)
    st.save(STAGE / f'{f.stem}.webp', quality=88, method=6); sizes[f.stem] = [round(st.width / PX, 1), round(cm, 1)]
    im = flat
    # bottles keep their real size next to each other: 32 cm = 90% of the picture
    if it['kind'] == 'wine': k = 0.90 * H * it['h'] / 32 / im.height
    else: k = min(0.80 * W / im.width, 0.72 * H / im.height)
    if it['id'] == 'maia_oil_250': k *= 16.5 / 23  # next to the 750 ml can
    im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    x, base = (W - im.width) // 2, round(H * (0.955 if it['kind'] == 'wine' else 0.86))
    if it['id'] in ('spoons', 'bouquet', 'coasters'): base = round(H * 0.5 + im.height / 2)
    pic = Image.new('RGB', (W, H), BG); sh = Image.new('L', (W, H), 0)
    ImageDraw.Draw(sh).ellipse((x + im.width * .04, base - 9, x + im.width * .96, base + 9), fill=95)
    if it['id'] not in ('spoons', 'bouquet', 'hamsa', 'coasters'): pic.paste((90, 90, 90), (0, 0), sh.filter(ImageFilter.GaussianBlur(7)))
    pic.paste(im, (x, base - im.height), im); pic.save(OUT / f'{f.stem}.jpg', quality=88, optimize=True, progressive=True)
miss = [i for i, it in cat.items() if it['kind'] in ('wine', 'addon') and not it.get('paused') and not (OUT / f'{i}.jpg').exists()]
print('no real photo:', miss)
print(json.dumps(sizes))
