#!/usr/bin/env python3
"""Cut the real labels out of the product photos, flatten them, and write img/lab/<id>_<n>.webp + data/labels.json.

Usage: python3 tools/make_labels.py <folder with hi_<id>.png crops>   (needs Pillow and numpy)
A label is stored in photo-x space (x = sin of the angle on the bottle). js/models.js wraps it back on the cylinder.
SPEC units: thousandths of the photo height, x and y. glass = left and right edge of the bottle at label height.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
HI = Path(sys.argv[1]) if len(sys.argv) > 1 else None
OUT = ROOT / 'img/lab'
WARM, WHITE = (244, 240, 232), (244, 243, 241)

# id: source, top, bottom, glass (x0, x1), labels [(x0, x1, y0, y1, corner)], paper colour (None = keep)
SPEC = {
    'white_franc': ('hi', 55, 950, (50, 249), [(59, 244, 450, 752, 12)], WARM),
    'white_franc_375': ('hi', 20, 973, (23, 258), [(40, 243, 450, 808, 10)], WARM),
    'espero_red': ('hi', 44, 958, (42, 246), [(55, 237, 438, 710, 10), (55, 237, 715, 762, 5)], WHITE),
    'espero_rose': ('hi', 53, 955, (49, 261), [(62, 249, 467, 730, 10), (62, 249, 736, 783, 5)], WHITE),
    'petite_sirah': ('hi', 47, 958, (40, 245), [(50, 238, 458, 767, 12)], WARM),
    'cabernet': ('hi', 42, 954, (43, 247), [(50, 238, 451, 760, 12)], WARM),
    'white_tulip': ('hi', 20, 980, (5, 228), [(14, 220, 433, 755, 10)], WARM),
    'franc_merlot_reserve': ('hi', 48, 962, (45, 310), [(61, 295, 627, 834, 14), (61, 295, 842, 903, 14)], (134, 128, 119)),
    'mare_red': ('hi', 55, 963, (44, 301), [(44, 301, 668, 915, 0)], WARM),
    'mare_pink': ('hi', 20, 980, (26, 301), [(26, 301, 652, 918, 0)], WARM),
    'mare_white': ('hi', 20, 990, (22, 299), [(22, 299, 672, 940, 0)], WARM),
    'mare_nostrum': ('hi', 20, 985, (16, 285), [(24, 282, 670, 935, 0)], (226, 227, 216)),
    'gin': ('hi', 58, 975, (42, 343), [(42, 343, 437, 827, 0)], None),
    'black_tulip': ('tex', 5, 1020, (2, 259), [(13, 249, 475, 718, 4), (10, 248, 754, 878, 3)], (62, 63, 66)),
    'chardonnay_mata': ('tex', 1, 972, (9, 286), [(9, 286, 645, 904, 0)], WHITE),
    'mourvedre': ('tex', 1, 980, (17, 277), [(23, 265, 643, 914, 14)], (240, 235, 218)),
    'net_sb': ('tex', 1, 993, (18, 306), [(32, 291, 647, 878, 14), (32, 291, 884, 950, 14)], (232, 219, 196)),
    'orange': ('tex', 2, 1022, (13, 246), [(24, 238, 501, 795, 2)], None),
    'pg_colombard': ('tex', 1, 1023, (14, 306), [(14, 306, 646, 948, 0)], WHITE),
    'pg_grenache': ('tex', 1, 1013, (14, 302), [(14, 302, 642, 925, 0)], WHITE),
    'pg_roussanne': ('tex', 1, 1018, (14, 306), [(14, 306, 646, 938, 0)], WHITE),
    'syrah_reserve': ('tex', 1, 1022, (13, 313), [(34, 297, 645, 880, 14), (34, 297, 885, 955, 14)], (98, 96, 95)),
    'maia_oil_750': ('hi', 32, 893, (1238 - 1194, 1456 - 1194), [(44, 262, 152, 860, 0)], WHITE),
    'maia_oil_250': ('hi', 55, 957, (1582 - 1530, 1810 - 1530), [(52, 280, 222, 925, 0)], WHITE),
}
SPEC.update({
    'jar_honey': ('hi', 72, 940, (62, 584), [(62, 584, 365, 765, 0)], (246, 245, 250)),
    'jar_spices': ('hi', 56, 890, (40, 512), [(105, 447, 337, 758, 0)], WHITE),
    'jar_spices2': ('hi', 56, 944, (16, 492), [(90, 435, 372, 797, 0)], WHITE),
    'tonic': ('hi', 72, 968, (34, 248), [(50, 236, 554, 860, 0)], None),
})
for k in ('maia_oil_750', 'maia_oil_250', 'jar_honey', 'jar_spices', 'jar_spices2', 'tonic'):  # these were read from an 800 px sheet
    s = SPEC[k]
    f = 1.25
    SPEC[k] = (s[0], s[1], s[2], tuple(v * f for v in s[3]), [(l[0] * f, l[1] * f, l[2], l[3], 0) for l in s[4]], s[5])


def sample(a, x, y):
    h, w = a.shape[:2]
    x = np.clip(x, 0, w - 1.001)
    y = np.clip(y, 0, h - 1.001)
    x0, y0 = x.astype(int), y.astype(int)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    return (a[y0, x0] * (1 - fx) + a[y0, x0 + 1] * fx) * (1 - fy) + (a[y0 + 1, x0] * (1 - fx) + a[y0 + 1, x0 + 1] * fx) * fy


def fit_edge(lum, cx, R, half, y, win):
    """Follow a label edge across the bottle: y = a + b*sin + c*cos."""
    s = np.linspace(-half * .93, half * .93, 90)
    xs = np.clip((cx + s * R).astype(int), 1, lum.shape[1] - 2)
    ys = np.arange(max(2, int(y - win)), min(lum.shape[0] - 3, int(y + win)))
    g = np.abs(np.stack([lum[ys + 2, x] + lum[ys + 1, x] - lum[ys - 1, x] - lum[ys - 2, x] for x in xs], 1))
    pk = ys[g.argmax(0)].astype(float)
    M = np.stack([np.ones_like(s), s, np.sqrt(1 - np.clip(s, -.999, .999) ** 2)], 1)
    ok = np.ones(len(s), bool)
    c = np.array([y, 0, 0.])
    for _ in range(12):
        c = np.linalg.lstsq(M[ok], pk[ok], rcond=None)[0]
        r = np.abs(M @ c - pk)
        ok = r < max(1.5, np.median(r) * 2)
    good = ok.mean()
    if good < .45 or abs(c[2]) > win * 1.5:
        return (lambda q: np.full_like(q, y)), good
    return (lambda q: c[0] + c[1] * q + c[2] * np.sqrt(1 - np.clip(q, -.999, .999) ** 2)), good


def flatten(t, paper, on, skip=None):
    """Take the studio light off the paper: fit a smooth 2D light per channel and divide by it."""
    if not on:
        return t
    H, W = t.shape[:2]
    y, x = np.mgrid[-1:1:H * 1j, -1:1:W * 1j]
    B = np.stack([np.ones_like(x), x, y, x * x, x * y, y * y, x ** 3, y ** 3, x ** 4], -1)[::4, ::4].reshape(-1, 9)
    F = np.stack([np.ones_like(x), x, y, x * x, x * y, y * y, x ** 3, y ** 3, x ** 4], -1)
    out = np.empty_like(t)
    lum = t.mean(2)[::4, ::4].ravel()
    use = np.ones(len(lum), bool) if skip is None else ~skip[::4, ::4].ravel()
    ok = use & (lum > np.percentile(lum, 35 if paper else 20))
    for _ in range(5):
        c = np.linalg.lstsq(B[ok], lum[ok], rcond=None)[0]
        r = lum - B @ c
        sd = np.median(np.abs(r[ok])) * 1.5 + 1
        ok = use & (r > -1.6 * sd) & (r < 2.6 * sd)
    for i in range(3):
        v = t[..., i][::4, ::4].ravel()
        c = np.linalg.lstsq(B[ok], v[ok], rcond=None)[0]
        fit = np.maximum(F @ c, 8)
        out[..., i] = t[..., i] / fit * (paper[i] if paper else np.median(fit))
    return out


def clean_border(t, sides):
    """Glass that shows past the label edge becomes paper."""
    H, W = t.shape[:2]
    med = np.median(t.reshape(-1, 3), axis=0)
    bad = Image.fromarray(((np.abs(t - med).max(2) > max(26, med.mean() * .2)) * 255).astype(np.uint8))
    bad = bad.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(11))
    m = np.asarray(bad) > 0
    my, mx = max(int(H * .045) + 2, 14), int(W * .035) + 2
    zone = np.zeros((H, W), bool)
    zone[:my] = zone[-my:] = True
    if sides:
        zone[:, :mx] = zone[:, -mx:] = True
    else:
        m &= np.abs(np.linspace(-1, 1, W))[None, :] > .0
    out = t.copy()
    out[m & zone] = med
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    meta = {}
    for key, (src, top, bot, glass, labels, paper) in SPEC.items():
        im = Image.open(HI / f'hi_{key}.png' if src == 'hi' else ROOT / f'img/tex/{key}.jpg').convert('RGB')
        k = im.height / (1000 if src == 'hi' else 1024)
        a = np.asarray(im).astype(np.float32)
        lum = a.mean(2)
        cx, R = (glass[0] + glass[1]) / 2 * k, (glass[1] - glass[0]) / 2 * k
        meta[key] = []
        for n, (x0, x1, y0, y1, rc) in enumerate(labels):
            full = x0 <= glass[0] and x1 >= glass[1]
            s0, s1 = (-.955, .955) if full else ((x0 * k - cx) / R, (x1 * k - cx) / R)
            half = min(.97, max(abs(s0), abs(s1)))
            win = 9 * k
            ft, gt = fit_edge(lum, cx, R, half, y0 * k, win)
            fb, gb = fit_edge(lum, cx, R, half, y1 * k, win)
            H = int(round((y1 - y0) * k))
            up = 2 if src == 'tex' else 1
            W = int(round((s1 - s0) * R))
            H, W = H * up, W * up
            u, v = np.meshgrid(np.linspace(s0, s1, W), np.linspace(0, 1, H))
            inset = 2.2 / H * up
            v = inset + v * (1 - 2 * inset)
            t = sample(a, cx + u * R, ft(u) * (1 - v) + fb(u) * v)
            m = None
            if key == 'mare_red':  # a honey jar covers this corner of the label
                m = (np.linspace(0, 1, W)[None, :] < .2) & (np.linspace(0, 1, H)[:, None] > .66)
            t = flatten(t, paper, key not in ('gin', 'tonic') and not (key == 'black_tulip' and n == 1), m)
            if m is not None:
                t = np.where(m[..., None], np.array(paper, np.float32), t)
            if key not in ('gin', 'tonic', 'chardonnay_mata', 'jar_spices', 'jar_spices2') and not (key == 'black_tulip' and n == 1):
                t = clean_border(t, sides=not full)
            t = Image.fromarray(t.clip(0, 255).astype(np.uint8))
            if up > 1:
                t = t.filter(ImageFilter.UnsharpMask(1.6, 70, 2))
            mask = Image.new('L', (W * 3, H * 3), 0)
            e = 0 if full else int(.009 * W * 3)
            ImageDraw.Draw(mask).rounded_rectangle((e, e, W * 3 - 1 - e, H * 3 - 1 - e), rc * k * up * 3, fill=255)
            if key == 'tonic':
                mask.paste(0, (0, 0, W * 3, H * 3))
                ImageDraw.Draw(mask).ellipse((6, 6, W * 3 - 7, H * 3 - 7), fill=255)
            t.putalpha(mask.resize((W, H), Image.LANCZOS))
            t.save(OUT / f'{key}_{n}.webp', quality=92, method=6)
            span = bot - top
            meta[key].append({'s0': round(float(s0), 4), 's1': round(float(s1), 4),
                              'y0': round((bot - y1) / span, 4), 'y1': round((bot - y0) / span, 4)})
            print(f'{key}_{n} {W}x{H} fit top {gt:.2f} bottom {gb:.2f}')
    # Espero White was cut by hand from photo 13 (img/lab/espero_white_*.webp)
    meta['espero_white'] = [{'s0': -.874, 's1': .874, 'y0': .276, 'y1': .570}, {'s0': -.874, 's1': .874, 'y0': .2177, 'y1': .2665}]
    (ROOT / 'data/labels.json').write_text(json.dumps(meta, indent=1))


if __name__ == '__main__':
    main()
