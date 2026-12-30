"""Real photos of the six boxes for the builder stage. Writes img/stage/<box>.webp (transparent), img/stage/bg.jpg and img/photo/<box>.jpg.
Usage: python3 tools/make_stage_boxes.py <folder with Elinor's *-wide.png photos> <folder with the catalog package photos>
Each box is cut along its measured outline. Where a product hid a part of the box, the part comes from a second photo
(large white box) or from the clean cardboard next to it (tall single box, Maia carry box)."""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
R = Path(__file__).parents[1]; WIDE, PKG = Path(sys.argv[1]), Path(sys.argv[2]); OUT = R / 'img/stage'; OUT.mkdir(exist_ok=True)
cat = {i['id']: i for i in json.loads((R / 'data/catalog.json').read_text())}
PX = 26  # pixels per cm: sharp on a 2x screen

def crop(path, box, base):  # box in units of a <base> px wide copy of the photo
    im = Image.open(path).convert('RGB'); k = im.width / base; return im.crop([round(v * k) for v in box])
def off(p, dx, dy): return [(x + dx, y + dy) for x, y in p]
def cut(im, body, handle=None, hole=None):
    k = 3; m = Image.new('L', (im.width * k, im.height * k), 0); d = ImageDraw.Draw(m); up = lambda q: [(x * k, y * k) for x, y in q]
    if handle: d.polygon(up(handle), fill=255); d.polygon(up(hole), fill=0)
    d.polygon(up(body), fill=255)
    m = m.resize(im.size, Image.LANCZOS).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(.7))
    im = im.convert('RGBA'); im.putalpha(m); return im.crop(m.point(lambda v: 255 if v > 30 else 0).getbbox())

def single():
    im = crop(WIDE / '02_one_for_luck-wide.png', (135, 25, 245, 285), 533)
    # the chocolate hid the lower right part: copy the clean cardboard above it, with the real light of each row
    a = np.asarray(im).astype(float).copy()
    row = lambda y, c0=225, c1=285: a[min(y, 1690) - 15:min(y, 1690) + 15, c0:c1].mean((0, 1))
    src = a[850:1310, 275:620].copy(); base = a[1262:1294, 335:570].mean((0, 1))
    g = np.array([(row(1296 + i) / row(1279)) ** .8 * base / row(850 + i, 330, 565) for i in range(460)])
    new = a.copy(); new[1296:1756, 280:625] = np.clip(src * g[:, None], 0, 255)
    w = np.clip((np.arange(im.width) - 282) / 54, 0, 1)[None, :, None] * np.clip((np.arange(im.height) - 1297) / 11, 0, 1)[:, None, None]
    w[1756:] = 0; w[:, 625:] = 0
    im = Image.fromarray((a * (1 - w) + new * w).astype('uint8'))
    return cut(im, [(76, 102), (83, 95), (100, 92), (240, 91), (497, 85), (541, 86), (559, 96), (569, 108), (582, 1303), (587, 1737), (195, 1757), (107, 1693)])
def double():
    im = crop(WIDE / '05_holiday_goodies-wide.png', (60, 12, 212, 282), 533)
    return cut(im, [(88, 343), (171, 319), (234, 300), (400, 297), (850, 297), (1008, 303), (1073, 331), (1081, 344), (1082, 1966), (215, 2008), (109, 1952)],
               off([(37, 232), (65, 65), (72, 48), (85, 35), (108, 28), (515, 28), (540, 42), (555, 62), (585, 232)], 260, 70),
               off([(187, 232), (196, 180), (205, 162), (220, 156), (415, 156), (433, 166), (441, 180), (449, 232)], 260, 70))
def small():
    im = crop(WIDE / '01_Festive_Mood-wide.png', (15, 95, 200, 290), 533)
    return cut(im, [(127, 151), (203, 149), (368, 148), (1250, 145), (1320, 154), (1327, 155), (1315, 1306), (1286, 1313), (1241, 1320), (381, 1388), (322, 1394), (298, 1391), (241, 1375), (154, 1343), (129, 1327)])
def maia_single():
    im = crop(PKG / '16_maias_flag.jpg', (28, 0, 82, 132), 240)
    return cut(im, [(173, 122), (752, 118), (761, 2270), (754, 2281), (741, 2288), (500, 2287), (252, 2288), (187, 2290), (175, 2265)])
def maia_double():
    im = crop(R / 'img/raw/maia_double_box.jpg', (130, 8, 220, 168), 240)
    lay = im.copy(); lay.paste(im.crop((101, 950, 137, 1545)).transpose(Image.FLIP_LEFT_RIGHT), (65, 950))  # a bottle hid 25 px of the left edge
    m = Image.new('L', im.size, 0); ImageDraw.Draw(m).rectangle((60, 960, 99, 1545), fill=255); im.paste(lay, (0, 0), m.filter(ImageFilter.GaussianBlur(1.5)))
    return cut(im, [(65, 274), (134, 271), (687, 257), (692, 257), (766, 266), (823, 266), (836, 277), (843, 287), (846, 316), (846, 1470), (843, 1525), (837, 1531), (771, 1545), (693, 1567), (626, 1564), (98, 1534), (77, 1532)],
               off([(38, 201), (50, 90), (60, 65), (85, 50), (355, 31), (370, 32), (395, 50), (408, 75), (440, 191)], 210, 70),
               off([(134, 198), (142, 145), (158, 136), (305, 127), (322, 133), (330, 150), (333, 192)], 210, 70))
def triple():  # the left third from Gin Time, the rest from Trio Tulip: in each photo products hid the other side
    W, H = 1330, 1443
    def flat(im, *q):
        A, B = [], []
        for (x, y), (u, v) in zip([(0, 0), (W, 0), (W, H), (0, H)], q):
            A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]; B += [u, v]
        return np.asarray(im.transform((W, H), Image.PERSPECTIVE, np.linalg.solve(np.array(A, float), np.array(B, float)).tolist(), Image.BICUBIC)).astype(float).copy()
    a = flat(crop(WIDE / '09_gin_time-wide.png', (140, 10, 330, 215), 533), (99, 87), (1360, 84), (1366, 1461), (108, 1459))
    b = flat(crop(WIDE / '11_Trio_Tulip-wide.png', (170, 50, 370, 265), 533), (92, 104), (1441, 98), (1434, 1566), (101, 1569))
    g, y0 = int(.052 * W), int(.80 * H); m = np.clip(np.arange(H - y0) / 12, 0, 1)[:, None, None]
    a[y0:, :g] = a[y0:, :g] * (1 - m) + a[y0:, g:2 * g][:, ::-1] * m  # the gin bottle in front of the corner
    s0, s1, n = int(.355 * W), int(.40 * W), 81
    soft = lambda v: np.stack([np.convolve(np.pad(v[:, c], n // 2, 'edge'), np.ones(n) / n, 'valid') for c in range(3)], 1)
    gain = soft(b[:, s0:s1].mean(1)) / soft(a[:, s0:s1].mean(1)); low = int(.93 * H); gain[low:] = gain[low]  # same light on both sides
    a = np.clip(a * gain[:, None], 0, 255); x = np.arange(W)
    w = np.clip((x - s0) / (s1 - s0), 0, 1)[None].repeat(H, 0); foot = np.clip((x - .42 * W) / (.04 * W), 0, 1)[None]
    k = np.clip((np.arange(H)[:, None] - .93 * H) / (.012 * H), 0, 1); w = (w * (1 - k) + np.minimum(w, foot) * k)[..., None]
    return Image.fromarray((a * (1 - w) + b * w).astype('uint8')).convert('RGBA')

# the share of the picture height that is the box body (without the handle): it carries the real height in cm
BODY = {'tulip_double': .874, 'maia_double': .872}
TONE = {'tulip_triple': .94, 'maia_double': .95, 'maia_single': 1.1}
sizes = {}
for bid, make in {'tulip_single': single, 'tulip_double': double, 'tulip_triple': triple, 'tulip_small': small, 'maia_single': maia_single, 'maia_double': maia_double}.items():
    im = make(); h = cat[bid]['h'] / BODY.get(bid, 1); k = h * PX / im.height; im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    t = TONE.get(bid, 1); r, gg, b, al = im.split(); im = Image.merge('RGBA', [c.point(lambda v: min(255, round(v * t))) for c in (r, gg, b)] + [al])
    im.save(OUT / f'{bid}.webp', quality=88, method=6); sizes[bid] = [round(im.width / PX, 1), round(h, 1)]
    # shelf picture, in the style of tools/make_photos.py
    s = im.copy(); s.thumbnail((400, 500), Image.LANCZOS); x, base = (480 - s.width) // 2, 300 + s.height // 2
    pic = Image.new('RGB', (480, 600), (243, 243, 243)); sh = Image.new('L', pic.size, 0); ImageDraw.Draw(sh).ellipse((x + s.width * .02, base - 8, x + s.width * .98, base + 8), fill=95)
    pic.paste((90, 90, 90), (0, 0), sh.filter(ImageFilter.GaussianBlur(7))); pic.paste(s, (x, base - s.height), s); pic.save(R / 'img/photo' / f'{bid}.jpg', quality=88, optimize=True, progressive=True)
Image.open(WIDE / '02_one_for_luck-wide.png').convert('RGB').crop((2400, 1130, 4090, 2186)).resize((1760, 1100), Image.LANCZOS).filter(ImageFilter.GaussianBlur(2.6)).save(OUT / 'bg.jpg', quality=84, optimize=True, progressive=True)
print(json.dumps(sizes))
