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

# Large open boxes. They are NOT in the gift-box sheet: they come from the Feb 2026 giftbox_ai
# prototype and are still unconfirmed. Their prices live only in private/extra_prices.json
# (and in the Apps Script property EXTRA_ITEMS).
EXTRA_BOXES = [
    {"id": "crate_m", "name": "ארגז עץ פתוח", "brand": "general", "style": "crate",
     "h": 12, "w": 35, "d": 28, "unconfirmed": True},
    {"id": "basket_l", "name": "סלסלת בד גדולה", "brand": "general", "style": "basket",
     "h": 15, "w": 40, "d": 30, "unconfirmed": True},
]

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
        catalog.append({"id": iid, "kind": "box", "name": BOX_DISPLAY.get(name, name), "sheetName": name,
                        "brand": brand, "style": style, "slots": slots, "note": r[8].strip(),
                        "h": num(r[3]), "w": num(r[4]), "d": num(r[5])})
        prices[iid] = {"max": num(r[6]), "min": num(r[7]) or num(r[6])}

    extra_prices = json.loads((ROOT / "private/extra_prices.json").read_text())
    for b in EXTRA_BOXES:
        prices[b["id"]] = extra_prices[b["id"]]
        catalog.append({**b, "kind": "box", "slots": None, "sheetName": None})

    for r in read_tab("מוצרים נלווים"):
        name = r[0].strip()
        if name not in ADDONS:
            unknown.append(("נלווים", name)); continue
        iid, style, img, disp = ADDONS[name]
        catalog.append({"id": iid, "kind": "addon", "name": disp or name, "sheetName": name,
                        "brand": "general", "style": style, "img": img, "ml": num(r[1]), "g": num(r[2]),
                        "h": num(r[3]), "w": num(r[4]), "d": num(r[5])})
        p = num(r[6])
        prices[iid] = {"max": p, "min": p}

    (ROOT / "data").mkdir(exist_ok=True)
    (ROOT / "private").mkdir(exist_ok=True)
    (ROOT / "data/catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, indent=1))
    (ROOT / "private/prices.json").write_text(json.dumps(prices, ensure_ascii=False, indent=1))
    print(f"catalog: {len(catalog)} items, prices: {len(prices)}")
    if unknown:
        print("UNKNOWN rows (add them to the maps):", unknown, file=sys.stderr)


if __name__ == "__main__":
    main()
