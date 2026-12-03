#!/usr/bin/env python3
"""Cut real product and box photos out of the Rosh Hashana 2026 catalog photos.

Usage: python3 tools/cut_catalog.py <folder with the catalog package photos>
The folder holds the full-size photos extracted with `pdfimages` and named like 05_holiday_goodies.jpg.
Output: img/real/<id>.jpg (tight crop, height 900) and img/pkg/<package>.jpg (whole photo, width 1600).
Boxes in the photos are in units of a 1100-px-wide preview.
"""
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = Path(sys.argv[1])

CROPS = {
    'white_franc': ('04_pure_delight', (285, 120, 395, 575)),
    'jar_honey': ('04_pure_delight', (425, 450, 535, 590)),
    'bouquet': ('04_pure_delight', (410, 165, 770, 390)),
    'espero_red': ('05_holiday_goodies', (395, 125, 500, 580)),
    'choc_hazelnut': ('05_holiday_goodies', (528, 315, 660, 525)),
    'choc_dark_salt': ('06_holiday_spirit', (497, 380, 602, 570)),
    'petite_sirah': ('06_holiday_spirit', (315, 170, 405, 565)),
    'maia_oil_250': ('06_holiday_spirit', (415, 200, 485, 390)),
    'cabernet': ('08_hamaraz_hachevrati', (315, 160, 410, 570)),
    'maia_oil_750': ('08_hamaraz_hachevrati', (560, 50, 705, 385)),
    'hamsa': ('08_hamaraz_hachevrati', (425, 295, 565, 540)),
    'coasters': ('08_hamaraz_hachevrati', (630, 415, 815, 540)),
    'gin': ('09_gin_time', (170, 305, 270, 600)),
    'tonic': ('09_gin_time', (505, 205, 575, 425)),
    'tumbler_plain': ('09_gin_time', (298, 445, 400, 590)),
    'spoons': ('10_kitchen_aid', (40, 450, 415, 580)),
    'jar_spices': ('10_kitchen_aid', (110, 310, 210, 430)),
    'franc_merlot_reserve': ('12_sip_of_serenity', (90, 145, 210, 545)),
    'grinder': ('13_all_you_need', (490, 155, 560, 425)),
    'espero_white': ('13_all_you_need', (365, 175, 455, 560)),
    'choc_bar': ('02_one_for_luck', (205, 395, 340, 535)),
    'tumbler_maia': ('15_red_red_wine', (130, 420, 250, 575)),
    'mare_red': ('15_red_red_wine', (455, 100, 580, 515)),
    'espero_rose': ('11_trio_of_hope', (285, 120, 390, 540)),
    'box_tulip_double': ('05_holiday_goodies', (75, 30, 370, 590)),
    'box_tulip_triple': ('11_trio_of_hope', (260, 130, 635, 545)),
    'box_tulip_single': ('02_one_for_luck', (128, 50, 268, 520)),
    'box_maia_double': ('15_red_red_wine', (190, 40, 445, 555)),
    'box_maia_single': ('16_maias_flag', (175, 50, 312, 612)),
    'box_tulip_small': ('01_festive_mood', (30, 240, 355, 600)),
}


def main():
    (ROOT / 'img/real').mkdir(parents=True, exist_ok=True)
    (ROOT / 'img/pkg').mkdir(parents=True, exist_ok=True)
    for key, (src, (x0, y0, x1, y1)) in CROPS.items():
        im = Image.open(SRC / f'{src}.jpg').convert('RGB')
        f = im.width / 1100
        m = 0.05 * max(x1 - x0, y1 - y0)
        box = [max(0, (x0 - m) * f), max(0, (y0 - m) * f), min(im.width, (x1 + m) * f), min(im.height, (y1 + m) * f)]
        t = im.crop(tuple(int(v) for v in box))
        t = t.resize((max(1, round(t.width * 900 / t.height)), 900), Image.LANCZOS)
        t.save(ROOT / f'img/real/{key}.jpg', quality=86)
    for p in sorted(SRC.glob('[01]*.jpg')):
        im = Image.open(p).convert('RGB')
        im.resize((1600, round(im.height * 1600 / im.width)), Image.LANCZOS).save(ROOT / f'img/pkg/{p.stem}.jpg', quality=84)
    print('done')


if __name__ == '__main__':
    main()
