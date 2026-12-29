#!/usr/bin/env python3
"""Build data/catalog.json (public, no prices) and private/prices.json (git-ignored)
from the Tulip gift-box Google Sheet "מוצרי מארזים". Needs the `gws` CLI with access to the sheet.

Usage: python3 tools/build_catalog.py
"""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
import os
SHEET_ID = os.environ.get("MM_SHEET_ID") or (ROOT / "private/sheet_id.txt").read_text().strip()

# name in sheet -> (id, brand, style, image key or None)
# style for wines = glass/liquid colour; for add-ons = 3D shape used when there is no photo.
WINES = {
    "וויט טוליפ": ("white_tulip", "tulip", "white", "white_tulip"),
    "וויט פרנק": ("white_franc", "tulip", "white", "white_franc"),
    "וויט פרנק קטן (375 מ\"ל)": ("white_franc_375", "tulip", "white", "white_franc"),
    "טוליפ פטיט סירה": ("petite_sirah", "tulip", "red", "petite_sirah"),
    "טוליפ קברנה": ("cabernet", "tulip", "red", "cabernet"),
    "טוליפ קברנה קטן (375 מ\"ל)": ("cabernet_375", "tulip", "red", "cabernet"),
    "טוליפ כתום": ("orange", "both", "orange", "orange"),
    "אספרו": ("espero_red", "tulip", "red", "espero_red"),
    "אספרו לבן": ("espero_white", "tulip", "white", "espero_white"),
    "אספרו רוזה": ("espero_rose", "tulip", "rose", None),
    "סירה רזרב": ("syrah_reserve", "tulip", "red", "syrah_reserve"),
    "פרנק מרלו רזרב": ("franc_merlot_reserve", "tulip", "red", "franc_merlot_reserve"),
    "נט סוביניון בלאן": ("net_sb", "tulip", "white", "net_sb"),
    "אנפולד אדום": ("unfold_red", "tulip", "red", None),
    "מורבדר מתח גבוה": ("mourvedre", "tulip", "red", "mourvedre"),
    "שרדונה מטע": ("chardonnay_mata", "tulip", "white", "chardonnay_mata"),
    "בלק טוליפ": ("black_tulip", "tulip", "red", "black_tulip"),
    "ג'ין": ("gin", "tulip", "gin", "gin"),
    "מארה וויט": ("mare_white", "maia", "white", "mare_white"),
    "מארה פינק": ("mare_pink", "maia", "rose", "mare_pink"),
    "מארה רד": ("mare_red", "maia", "red", "mare_red"),
    "מארה נוסטרום": ("mare_nostrum", "maia", "red", "mare_nostrum"),
    "פלייגראונד קולומברד": ("pg_colombard", "maia", "white", "pg_colombard"),
    "פלייגראונד גרנאש בלאן חבית": ("pg_grenache", "maia", "white", "pg_grenache"),
    "פלייגראונד רוסאן חבית": ("pg_roussanne", "maia", "white", "pg_roussanne"),
}

DISPLAY = {  # nicer customer-facing names
    "אספרו": "אספרו אדום",
    "ג'ין": "Local Gin by Tulip",
    "וויט פרנק קטן (375 מ\"ל)": "וויט פרנק 375 מ\"ל",
    "טוליפ קברנה קטן (375 מ\"ל)": "טוליפ קברנה 375 מ\"ל",
}

# slot boxes: list of [slotWidth, slotDepth]; open boxes: None
BOXES = {
    "שקית בודד טוליפ": ("bag_single", "tulip", "bag", [[8.7, 7.5]]),
    "שקית זוגי טוליפ": ("bag_double", "tulip", "bag", [[11, 11.5], [11, 11.5]]),
    "מארז בודד טוליפ": ("tulip_single", "tulip", "box", [[8.5, 7.5]]),
    "מארז זוגי טוליפ": ("tulip_double", "tulip", "box", [[8.9, 8.5], [8.9, 8.5]]),
    "מארז שלישיה טוליפ": ("tulip_triple", "tulip", "box", [[9.5, 9], [9.5, 9], [9.5, 9]]),
    "מארז לבקבוקים קטנים טוליפ": ("tulip_small", "tulip", "box", [[7.5, 8.5], [7.5, 8.5], [7.5, 8.5]]),
    "מארז בודד מאיה": ("maia_single", "maia", "box", [[8.5, 8.5]]),
    "מארז זוגי מאיה": ("maia_double", "maia", "box", [[8.75, 8.9], [8.75, 8.9]]),
}

BOX_DISPLAY = {
    "מארז לבקבוקים קטנים טוליפ": "מארז שלישייה לבקבוקים קטנים",
    "מארז שלישיה טוליפ": "מארז שלישייה טוליפ",
}

# The 17 boxes of the Rosh Hashana 2026 B2B catalog (wiki: products/gift_boxes/catalog_rosh_hashana_2026_b2b.md).
# They are the real, photographed boxes. The engine uses them as the capacity of each box type.
PACKAGES = [
    ("pkg01", "Festive Mood", "tulip_small", ["white_franc_375", "jar_haroset", "choc_hazelnut"], "01_festive_mood"),
    ("pkg02", "One For Luck", "tulip_single", ["cabernet", "choc_bar"], "02_one_for_luck"),
    ("pkg03", "The Classic", "tulip_double", ["white_tulip", "cabernet"], "03_the_classic"),
    ("pkg04", "Pure Delight", "tulip_double", ["white_franc", "bouquet", "jar_haroset"], "04_pure_delight"),
    ("pkg05", "Holiday Goodies", "tulip_double", ["espero_red", "choc_hazelnut", "choc_dark_salt"], "05_holiday_goodies"),
    ("pkg06", "Holiday Spirit", "tulip_double", ["petite_sirah", "maia_oil_250", "choc_dark_salt", "jar_haroset"], "06_holiday_spirit"),
    ("pkg07", "Northern Flavors", "tulip_double", ["espero_red", "jar_haroset", "maia_oil_750"], "07_northern_flavors"),
    ("pkg08", "המארז החברתי", "tulip_double", ["cabernet", "maia_oil_750", "coasters", "hamsa"], "08_hamaraz_hachevrati"),
    ("pkg09", "Gin Time", "tulip_triple", ["gin", "tumbler_plain", "tumbler_plain", "tonic", "tonic"], "09_gin_time"),
    ("pkg10", "Kitchen Aid", "tulip_double", ["cabernet", "maia_oil_750", "jar_spices", "spoons"], "10_kitchen_aid"),
    ("pkg11", "Trio Tulip", "tulip_triple", ["white_tulip", "cabernet", "white_franc"], "11_trio_tulip"),
    ("pkg12", "Sip of Serenity", "tulip_triple", ["franc_merlot_reserve", "bouquet", "maia_oil_750", "jar_haroset"], "12_sip_of_serenity"),
    ("pkg13", "All You Need", "tulip_triple", ["espero_white", "grinder", "jar_spices", "jar_spices", "maia_oil_250", "spoons"], "13_all_you_need"),
    ("pkg14", "Culinary Trio", "maia_double", ["mare_pink", "maia_oil_250", "jar_spices"], "14_culinary_trio"),
    ("pkg15", "Red Red Wine", "maia_double", ["mare_red", "tumbler_maia", "tumbler_maia", "jar_haroset"], "15_red_red_wine"),
    ("pkg16", "Maia's Flag", "maia_single", ["mare_nostrum"], "16_maias_flag"),
    ("pkg17", "Power Couple", "maia_double", ["mare_red", "mare_white"], "17_power_couple"),
]

# Customer-facing names of the real packaging (from the catalog photos).
BOX_REAL_NAMES = {
    "tulip_small": "קופסת קראפט קטנה",
    "tulip_single": "קופסה בודדת גבוהה",
    "tulip_double": "קופסת נשיאה עם ידית",
    "tulip_triple": "קופסה לבנה גדולה",
    "maia_single": "קופסה בודדת גבוהה של מאיה",
    "maia_double": "קופסת נשיאה של מאיה",
}

BOX_ABOUT = {"tulip_small": "מתאימה לבקבוקי יין קטנים 375 מ\"ל"}  # Elinor, 29.12.2026

ADDONS = {
    "אחינועם כד שמן זית זכוכית 500 מ\"ל": ("oil_jug_500", "jug", None, "שמן זית אחינועם 500 מ\"ל"),
    "שמן זית מאיה 750 מ\"ל": ("maia_oil_750", "tin", "maia_oil", None),
    "שמן זית מאיה 250 מ\"ל": ("maia_oil_250", "tin", "maia_oil", None),
    "שברי שוקולד 100 גרם חלב עם אגוזי לוז": ("choc_hazelnut", "box", None, "שברי שוקולד חלב ואגוזי לוז"),
    "שברי שוקולד 100 גרם מריר עם מלח ים אטלנטי": ("choc_dark_salt", "box", None, "שברי שוקולד מריר ומלח ים"),
    "טבלת שוקולד 60 גרם": ("choc_bar", "bar", None, None),
    "צנצנת תערובת תבלינים לבישול 100 גרם": ("jar_spices", "jar", None, "צנצנת תבלינים לבישול"),
    "צנצנת חליטת פירות 100 גרם": ("jar_tea", "jar", None, "צנצנת חליטת פירות"),
    "צנצנת חרוסת גלילית 240 גרם": ("jar_haroset", "jar", None, "חרוסת גלילית"),
    "צנצנת דבש 250 גרם": ("jar_honey", "jar", None, "צנצנת דבש"),
    "סט תחתיות כפר תקווה": ("coasters", "coasters", None, None),
    "חמסה מעוצבת \"הלב הכתום\"": ("hamsa", "flat", None, None),
    "מטחנה אלקטרונית פוד אפיל": ("grinder", "grinder", None, "מטחנה חשמלית"),
    "נר HOPE בעבודת יד בניחוח וניל": ("candle", "candle", None, "נר HOPE בניחוח וניל"),
    "זר פרחים מיובשים": ("bouquet", "bouquet", None, None),
    "כותש לימון עץ 4CHEF": ("crusher", "stick", None, "כותש לימון מעץ"),
    "זוג כפות הגשה 4CHEF": ("spoons", "spoons", None, "זוג כפות הגשה"),
    "סכין ארקוסטיל": ("knife", "knife", None, "סכין ארקוסטיל"),
    "כוס בלי רגל מאיה": ("tumbler_maia", "tumbler", None, "כוס יין בלי רגל, מאיה"),
    "כוס בלי רגל בלי מיתוג": ("tumbler_plain", "tumbler", None, "כוס יין בלי רגל"),
    "כוס יין קלאסית עם רגל": ("stem_glass", "stemglass", None, None),
    "מסמני כוסות": ("markers", "flat", None, None),
    "כפית חליטה": ("tea_spoon", "teaspoon", None, None),
    "מי טוניק": ("tonic", "tonic", None, None),
}


# Measured sizes from Tulip's document "מידות מארזים ותוויות" (3.12.2026). They win over the sheet.
# Wine series: (height, base diameter). Boxes: (height, width, depth).
SERIES = {
    "tulip": (32, 7), "espero": (32, 7), "reserve": (29.2, 8.7), "black": (31, 7.5),
    "small": (24, 5.7), "maia": (29, 7.5), "nostrum": (29, 7.5),
}
WINE_SERIES = {
    "white_tulip": "tulip", "white_franc": "tulip", "petite_sirah": "tulip", "cabernet": "tulip", "orange": "tulip",
    "espero_red": "espero", "espero_white": "espero", "espero_rose": "espero",
    "syrah_reserve": "reserve", "franc_merlot_reserve": "reserve", "net_sb": "reserve",
    "black_tulip": "black", "white_franc_375": "small", "cabernet_375": "small",
    "mare_white": "maia", "mare_pink": "maia", "mare_red": "maia", "mare_nostrum": "nostrum",
}
# maia_double height: 33 cm from the printer dieline (Elinor, 2026-12-14).
# Boxes with real face textures cut from the printer dielines: img/tex/box_<id>_{front,back,left,right}.jpg
# 2026-12-15 (Ofir's files): tulip_single 7.8 x 7.8 x 32.3, bags measured from fold lines
# (body height = top turn-over fold to bottom fold), reserve bottle from the Vetrobalsamo drawing (29.2 x 8.7).
DIELINE_FACES = {"tulip_double", "maia_double", "tulip_single", "tulip_triple", "bag_single", "bag_double"}

BOX_SIZES = {
    "tulip_single": (32.3, 7.8, 7.8), "tulip_double": (33, 18, 9), "tulip_triple": (32, 29.5, 9.5),
    "maia_single": (34, 9, 9), "maia_double": (33, 18, 9), "bag_single": (39.5, 9, 7.5),
    "bag_double": (39, 22, 12),
}


# Add-on sizes from Elinor's mail of 24.12.2026: (height, diameter). They win over the sheet.
ADDON_SIZES = {"jar_haroset": (8.6, 6.7), "tumbler_maia": (11, 8), "tumbler_plain": (11, 8)}
# Not offered for now (Elinor, 24.12.2026). The page hides these products and the catalog boxes that hold them.
# The boxes stay in the data because they show what fits in each box type.
# The other eight are not in the Pesach 2027 catalog (Elinor's reply of 24.12.2026) and have no photo.
PAUSED = {"jar_honey", "unfold_red", "oil_jug_500", "jar_tea", "crusher", "knife", "stem_glass", "markers", "tea_spoon",
          "tumbler_maia", "candle"}  # these two do not exist any more (Elinor, 29.12.2026). This also hides Red Red Wine, which had the Maia glass.
ADDON_GRAMS = {"jar_haroset": 220}  # the new Pesach jar. The sheet still has the old 240 g jar.
TEMP_PRICE = {"jar_haroset"}  # the sheet price is for the old jar. The page says that the price is not final.
# Charoset replaces honey in these boxes (Elinor, 24.12.2026). The catalog photos show honey, so the page uses a render
# (img/pkg/r_<photo>.jpg, made with dev/studio.html) until Elinor sends the new photo.
# Her photos of 28.12.2026 cover boxes 1 to 13. Box 13 (All You Need) now shows a Tulip Chardonnay, which is not in the price sheet:
# the page keeps the old photo and Espero White until Tulip gives the price.
RENDERED = {"pkg15"}
# A customer chooses a series and changes the wine inside it. All wines of a series must have the same price.
WINE_CHOICE = {
    "tulip": ("סדרת טוליפ", {"white_tulip": "וויט טוליפ", "white_franc": "וויט פרנק", "cabernet": "קברנה", "petite_sirah": "פטיט סירה"}),
    "espero": ("סדרת אספרו", {"espero_red": "אדום", "espero_white": "לבן", "espero_rose": "רוזה"}),
    "reserve": ("סדרת רזרב", {"franc_merlot_reserve": "פרנק מרלו", "syrah_reserve": "סירה", "net_sb": "נט סוביניון בלאן"}),
    "mare": ("סדרת מארה", {"mare_red": "רד", "mare_white": "וויט", "mare_pink": "פינק"}),
    "pg_barrel": ("פלייגראונד חבית", {"pg_grenache": "גרנאש בלאן", "pg_roussanne": "רוסאן"}),
}


def read_tab(tab):
    out = subprocess.run(
        ["gws", "sheets", "spreadsheets", "values", "get", "--params",
         json.dumps({"spreadsheetId": SHEET_ID, "range": f"'{tab}'!A1:Q200"})],
        capture_output=True, text=True, check=True)
    txt = out.stdout[out.stdout.index("{"):]
    rows = json.loads(txt).get("values", [])
    return [r + [""] * (10 - len(r)) for r in rows[1:] if r and r[0].strip()]


def num(v):
    v = str(v).replace("₪", "").replace(",", "").strip()
    return float(v) if v else None


def main():
    catalog, prices, unknown = [], {}, []

    for r in read_tab("יינות"):
        name = r[0].strip()
        if name not in WINES:
            unknown.append(("יינות", name)); continue
        iid, brand, style, img = WINES[name]
        catalog.append({"id": iid, "kind": "wine", "name": DISPLAY.get(name, name), "sheetName": name,
                        "brand": brand, "style": style, "img": img, "ml": num(r[1]),
                        "h": num(r[3]), "w": num(r[4]), "d": num(r[5])})
        prices[iid] = {"max": num(r[6]), "min": num(r[7]) or num(r[6])}

    for r in read_tab("מארזים"):
        name = r[0].strip()
        if name not in BOXES:
            unknown.append(("מארזים", name)); continue
        iid, brand, style, slots = BOXES[name]
        catalog.append({"id": iid, "kind": "box", "name": BOX_REAL_NAMES.get(iid, BOX_DISPLAY.get(name, name)), "sheetName": name,
                        "brand": brand, "style": style, "slots": slots, "note": r[8].strip(),
                        "h": num(r[3]), "w": num(r[4]), "d": num(r[5])})
        prices[iid] = {"max": num(r[6]), "min": num(r[7]) or num(r[6])}


    for r in read_tab("מוצרים נלווים"):
        name = r[0].strip()
        if name not in ADDONS:
            unknown.append(("נלווים", name)); continue
        iid, style, img, disp = ADDONS[name]
        catalog.append({"id": iid, "kind": "addon", "name": (disp or name).replace("כפר תקווה", "כפר תקוה"), "sheetName": name,
                        "brand": "general", "style": style, "img": img, "ml": num(r[1]), "g": num(r[2]),
                        "h": num(r[3]), "w": num(r[4]), "d": num(r[5])})
        p = num(r[6])
        prices[iid] = {"max": p, "min": p}

    for c in catalog:
        if c["kind"] == "wine" and c["id"] in WINE_SERIES:
            h, dia = SERIES[WINE_SERIES[c["id"]]]
            c.update(h=h, w=dia, d=dia, sizeSource="doc-2026-12")
        if c["id"] in ADDON_SIZES:
            h, dia = ADDON_SIZES[c["id"]]
            c.update(h=h, w=dia, d=dia, sizeSource="mail-2026-12-24")
        if c["id"] in ADDON_GRAMS:
            c["g"] = ADDON_GRAMS[c["id"]]
        if c["id"] in TEMP_PRICE:
            c["tempPrice"] = True
        for sid, (sname, wines) in WINE_CHOICE.items():
            if c["id"] in wines:
                c.update(series=sid, seriesName=sname, short=wines[c["id"]])
        if c["kind"] == "box" and c["id"] in BOX_SIZES:
            h, w, d = BOX_SIZES[c["id"]]
            c.update(h=h, w=w, d=d, sizeSource="doc-2026-12")
        if c["id"] in BOX_ABOUT:
            c["about"] = BOX_ABOUT[c["id"]]
        if c["kind"] == "box" and c["id"] in BOX_SIZES:
            if c.get("slots"):
                n = len(c["slots"])
                c["slots"] = [[round(w / n, 2), d] for _ in range(n)]

    for sid, (_, wines) in WINE_CHOICE.items():
        if len({(prices[w]["max"], prices[w]["min"]) for w in wines}) != 1:
            sys.exit(f"The wines of series {sid} do not have one price. Change WINE_CHOICE.")

    ids = {c["id"] for c in catalog}
    for pid, pname, box, items, photo in PACKAGES:
        missing = [i for i in items + [box] if i not in ids]
        if missing:
            unknown.append(("package " + pid, missing)); continue
        catalog.append({"id": pid, "kind": "package", "name": pname, "boxId": box, "items": items,
                        "photo": "r_" + photo if pid in RENDERED else photo, **({"render": True} if pid in RENDERED else {})})
    for c in catalog:
        if c["id"] in PAUSED or PAUSED & set(c.get("items", [])):
            c["paused"] = True
        if (ROOT / f"img/real/{c['id'] if c['kind'] != 'box' else 'box_' + c['id']}.jpg").exists():
            c["realImg"] = True
        if c["id"] in DIELINE_FACES:
            c["faces"] = True

    (ROOT / "data").mkdir(exist_ok=True)
    (ROOT / "private").mkdir(exist_ok=True)
    (ROOT / "data/catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=1))
    (ROOT / "private/prices.json").write_text(json.dumps(prices, ensure_ascii=False, indent=1))
    print(f"catalog: {len(catalog)} items, prices: {len(prices)}")
    if unknown:
        print("UNKNOWN rows (add them to the maps):", unknown, file=sys.stderr)


if __name__ == "__main__":
    main()
