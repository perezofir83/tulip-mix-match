# Tulip Mix & Match — gift box builder

An internal page for Tulip Winery. A business customer picks a budget per box and a quantity. The page suggests boxes, then the customer adds and removes wines and add-ons in a 3D view at real size. The customer sends the box to the Tulip team for approval.

The customer never sees a price per item. Only the total is shown.

## How it works

| Part | Where | What it does |
|---|---|---|
| Home page | `index.html`, `css/home.css`, `js/ask.js` | Built by `python3 tools/build_home.py`. Do not edit `index.html` by hand. |
| Builder | `build.html`, `css/app.css`, `js/` | Static page (GitHub Pages). three.js 3D scene. |
| Request | `js/contact.js` | Every path ends in a ready WhatsApp or email message to the Tulip team. The page sends nothing itself. |
| Engine | `js/engine.js` | Fit, rules, packing, cost, suggestions. The same file runs in the browser, the dev server and Apps Script. |
| Catalog | `data/catalog.json` | Items with sizes in cm. No prices. |
| Studio | `js/scene.js` | Camera, concrete set and light. It averages up to 144 samples while nothing moves, so shadows and edges look like a photo. |
| Models | `js/models.js`, `data/labels.json`, `img/lab/` | Every box, bottle and add-on. Labels and box prints are cut from the catalog photos. |
| Arrangement | `js/layout.js` | Where each item stands next to the box. |
| Product pictures | `img/shot/` | Rendered in the same studio. |
| Prices + email | Google Apps Script (`apps_script/Code.gs`) | Reads prices live from the Google Sheet, returns only totals and yes/no answers, sends the email. |

Prices are never in this repository. Locally they are in `private/` (git-ignored).

## Run locally

```bash
python3 tools/build_catalog.py      # needs gws access to the sheet and private/sheet_id.txt, private/extra_prices.json
node dev/server.mjs                 # http://localhost:8787 — emails are written to dev/outbox/
```

## Rebuild after changes

1. Sheet sizes or new rows changed: run `python3 tools/build_catalog.py`. Add new row names to the maps in that file.
2. New product photos: put them in `img/raw/`, run `python3 tools/process_images.py`.
3. New label or box print: add it to `tools/make_labels.py` or `tools/make_flats.py`. Both read crops of the catalog photos (folder argument).
4. New or changed product: add its model to `js/models.js`. Open `/dev/shots.html` on the dev server and run `await all(['<id>'])` in the console. Then run `python3 tools/make_shots.py`.
5. Engine or email changed: run `tools/build_apps_script.sh` and paste `apps_script/Code.gs` into the Apps Script editor. Then deploy a new version.

Price changes in the sheet need no rebuild. Apps Script reads them (10-minute cache).

## Deploy the Apps Script (one time)

1. Open https://script.google.com and create a new project with the Tulip Google account.
2. Paste `apps_script/Code.gs` into `Code.gs`.
3. In Project Settings, add Script Properties: `SHEET_ID`, `CATALOG_URL`, `RECIPIENTS`, `EXTRA_ITEMS`.
4. Run `selfTest` once and approve the permissions.
5. Deploy > New deployment > Web app. Execute as: me. Who has access: Anyone.
6. Put the `/exec` URL in `js/config.js`.

## Open items

1. The crate (35×28×12) and the basket (40×30×15) come from the February 2026 prototype. Their sizes and prices are not confirmed. The page marks them "מידות לא מאושרות".
2. Personal label design: waiting for a decision. The page collects a free-text request only.
3. Eight products without a photo are paused, because they are not in the Pesach 2027 catalog. See `PAUSED` in `tools/build_catalog.py`. The candle label is redrawn from the catalog cover.
4. Red Red Wine holds charoset in place of honey and shows a render (tag "הדמיה") until Elinor sends its photo. All You Need keeps the old photo: the new one shows a Tulip Chardonnay, which is not in the price sheet. See `RENDERED` in `tools/build_catalog.py`.
5. The charoset price is the price of the old 240 g jar. The page says that the price is not final (`TEMP_PRICE`).
6. A wine series (`WINE_CHOICE`) must have one price. The build stops when the prices are different.
