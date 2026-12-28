#!/usr/bin/env python3
"""Straighten flat printed faces (chocolate, coasters, boxes, cards) from the product photos into img/lab/.

Usage: python3 tools/make_flats.py <folder with hi_<id>.png crops>   (needs Pillow and numpy)
Corners are read on a preview of the given width: top-left, top-right, bottom-right, bottom-left.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from make_labels import OUT, WHITE, flatten, sample

HI = Path(sys.argv[1])


def quad(src, base, pts, size):
    im = Image.open(HI / f'hi_{src}.png').convert('RGB')
    k = im.width / base
    W, H = size
    A, B = [], []
    for (x, y), (u, v) in zip(pts, [(0, 0), (1, 0), (1, 1), (0, 1)]):
        A += [[u, v, 1, 0, 0, 0, -u * x, -v * x], [0, 0, 0, u, v, 1, -u * y, -v * y]]
        B += [x, y]
    c = np.append(np.linalg.solve(np.array(A, float), np.array(B, float)), 1).reshape(3, 3)
    u, v = np.meshgrid(np.linspace(.004, .996, W), np.linspace(.004, .996, H))
    p = c @ np.stack([u.ravel(), v.ravel(), np.ones(u.size)])
    return sample(np.asarray(im).astype(np.float32), (p[0] / p[2] * k).reshape(H, W), (p[1] / p[2] * k).reshape(H, W))


def save(t, name, alpha=None, q=90):
    im = Image.fromarray(np.clip(t, 0, 255).astype(np.uint8))
    if alpha is not None:
        im.putalpha(alpha)
    im.save(OUT / f'{name}.webp', quality=q, method=6)


def rect(t, x0, y0, x1, y1, c):
    H, W = t.shape[:2]
    t[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)] = c


def main():
    paper = (244, 243, 241)
    t = flatten(quad('choc_hazelnut', 600, [(62, 86), (537, 72), (543, 874), (78, 883)], (504, 852)), paper, True)
    save(t, 'choc_hazelnut')
    sw = t[int(.93 * 852), int(.80 * 504)]
    t = flatten(quad('choc_dark_salt', 600, [(34, 92), (555, 84), (560, 970), (42, 981)], (504, 852)), paper, True)
    teal = np.median(t[int(.895 * 852):int(.93 * 852), int(.78 * 504):int(.85 * 504)].reshape(-1, 3), axis=0)
    H, W = t.shape[:2]
    cols = np.where(np.abs(t[int(.915 * H)] - teal).max(1) < 28)[0]
    rect(t, .56, .935, 1, 1, paper)                       # nuts lie in front of this corner: finish the print
    t[int(.9 * H):, cols.min():cols.max() + 1] = teal
    save(t, 'choc_dark_salt')
    t = flatten(quad('choc_bar', 600, [(62, 59), (563, 40), (573, 565), (70, 591)], (560, 560)), paper, True)
    rect(t, .6, .78, 1, 1, paper)
    rect(t, .45, .95, 1, 1, paper)
    save(t, 'choc_bar')
    save(quad('coasters', 900, [(327, 80), (830, 78), (843, 592), (332, 592)], (640, 640)) * 1.08, 'coaster_0')
    for i, (a, b) in enumerate([(256, 326), (195, 255), (143, 195), (102, 142), (66, 101)]):
        save(quad('coasters', 900, [(a + 3, 84), (b, 84), (b + 3, 586), (a + 6, 586)], (int((b - a) * 1.24), 640)) * 1.08, f'coaster_{i + 1}')
    t = flatten(quad('box_tulip_small', 650, [(127, 82), (577, 72), (570, 605), (127, 639)], (900, 980)), (208, 164, 116), True)
    save(t, 'small_front')
    t = flatten(quad('box_tulip_small', 650, [(41, 72), (115, 82), (112, 636), (50, 618)], (340, 980)), (208, 164, 116), True)
    save(t, 'small_left')
    t = quad('box_maia_single', 650, [(80, 15), (582, 14), (585, 1946), (82, 1948)], (560, 2116))
    col = np.percentile(t.mean(2), 60, axis=0)
    x = np.linspace(-1, 1, 560)
    fit = np.polyval(np.polyfit(x, col, 5), x)
    t = t * (fit.max() / fit)[None, :, None] * 1.16
    save(t, 'maia_single_front')
    # the ship and MAIA, black on the box, become the white print of the glass
    g = quad('box_maia_single', 650, [(215, 480), (450, 480), (450, 775), (215, 775)], (470, 590)).mean(2)
    bg = np.percentile(g, 80)
    al = np.clip((bg * .80 - g) / (bg * .38), 0, 1) * 255
    save(np.full((590, 470, 3), 255.), 'maia_print', Image.fromarray(al.astype(np.uint8)))
    # hamsa card: clean kraft and the stamp
    k = quad('hamsa', 900, [(330, 625), (690, 625), (690, 780), (330, 780)], (500, 215))
    k = flatten(k, (196, 176, 156), True)
    save(np.concatenate([k, k[::-1]]), 'kraft_card')
    st = quad('hamsa', 900, [(175, 1155), (375, 1155), (375, 1355), (175, 1355)], (400, 400)).mean(2)
    al = np.clip((np.percentile(st, 60) * .82 - st) / 55, 0, 1) * 255
    yy, xx = np.mgrid[-1:1:400j, -1:1:400j]
    al[(yy < -.76) & (xx > -.5) & (xx < .75) & (st < 45)] = 0   # the wire crosses the stamp here
    save(np.full((400, 400, 3), 34.), 'hamsa_stamp', Image.fromarray(al.astype(np.uint8)))
    # bouquet paper and sticker, spoon wood
    b = 1225
    save(flatten(quad('bouquet', b, [(620, 385), (800, 440), (800, 540), (620, 540)], (512, 360)), (178, 142, 108), True), 'kraft_wrap')
    m = Image.new('L', (900, 900), 0)
    ImageDraw.Draw(m).ellipse((6, 6, 893, 893), fill=255)
    save(quad('bouquet', b, [(458, 333), (604, 333), (604, 479), (458, 479)], (300, 300)) * 1.05, 'bouquet_sticker', m.resize((300, 300), Image.LANCZOS))
    w = quad('spoons', 1804, [(370, 190), (520, 200), (545, 330), (400, 330)], (512, 400))
    save(flatten(w, (150, 78, 38), True), 'wood_red')
    w = quad('spoons', 1804, [(960, 470), (1260, 540), (1240, 600), (940, 525)], (900, 180))
    save(flatten(w, (150, 78, 38), True), 'wood_handle')

    boxes()


def even(t, paper, size=61, blur=34):
    """Divide by the local paper brightness: only the ink stays."""
    g = Image.fromarray(np.clip(t.mean(2), 0, 255).astype(np.uint8)).resize((t.shape[1] // 2, t.shape[0] // 2))
    g = g.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MaxFilter(size // 2 | 1)).filter(ImageFilter.GaussianBlur(blur / 2))
    bg = np.asarray(g.resize((t.shape[1], t.shape[0]), Image.BICUBIC)).astype(np.float32)
    o = t / np.maximum(bg, 20)[..., None]
    c = np.percentile(o.reshape(-1, 3), 60, axis=0)
    return np.minimum(o / c, 1.06) * np.array(paper)


def boxes():
    white = (238, 236, 232)
    save(flatten(quad('box_tulip_double', 450, [(81, 132), (414, 131), (415, 751), (86, 766)], (1000, 1834)), white, True), 'double_front')
    # single box: a chocolate box hides the lower right corner, so the drawing fades out there
    t = quad('box_tulip_single', 450, [(123, 78), (400, 69), (409, 1236), (139, 1236)], (560, 2320))
    t = t * (np.array(white) / np.percentile(t[900:1500].reshape(-1, 3), 60, axis=0))
    H, W = t.shape[:2]
    y0, y1 = int(.715 * H), int(.965 * H)
    t[int(.226 * H):y1] = even(t[int(.226 * H):y1], white)
    t[:int(.226 * H)] *= (1 / (np.percentile(t[int(.3 * H):], 60) / 232))
    clean = t[int(.45 * H):int(.45 * H) + (y1 - y0)]
    x = np.linspace(0, 1, W)[None, :, None]
    a = np.clip((x - .16) / .2, 0, 1)
    t[y0:y1] = t[y0:y1] * (1 - a) + clean * a
    band = np.median(t[int(.978 * H):int(.99 * H), int(.05 * W):int(.3 * W)].reshape(-1, 3), axis=0)
    a2 = np.clip((x - .25) / .1, 0, 1)
    t[y1:] = t[y1:] * (1 - a2) + (band + (clean[:H - y1] - clean.mean((0, 1)))) * a2
    save(t, 'single_front')
    t = quad('box_tulip_single', 450, [(54, 59), (121, 79), (136, 1236), (71, 1150)], (360, 2320))
    t = t * (np.array(white) / np.percentile(t[900:1500].reshape(-1, 3), 60, axis=0))
    save(t, 'single_side')
    # Maia carrier: left part from photo 14, right part from photo 15, sea under the jar from photo 14
    lilac = (214, 220, 236)
    S = (1000, 1834)
    a = quad('box_maia14', 450, [(22, 122), (421, 121), (425, 854), (28, 857)], S)
    b = quad('box_maia_double', 450, [(40, 126), (409, 124), (411, 801), (46, 804)], S)
    a, b = even(a, lilac), even(b, lilac)
    x = np.linspace(0, 1, S[0])[None, :, None]
    m = np.clip((x - .70) / .05, 0, 1)
    t = a * (1 - m) + b * m
    y = int(.795 * S[1])
    sea = np.concatenate([t[y:, 460:690], t[y:, 600:690][:, ::-1]], 1)
    q = np.clip((np.linspace(0, 1, 320)[None, :, None] - .05) / .1, 0, 1)
    t[y:, 680:1000] = t[y:, 680:1000] * (1 - q) + sea * q
    t[-24:] = t[-48:-24][::-1]
    h = int(.36 * len(t)); t[:h, 660:] = t[:h, :340][:, ::-1]  # a shadow in the photo
    save(t, 'maia_front')


if __name__ == '__main__':
    main()
