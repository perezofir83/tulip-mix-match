# Tulip Mix & Match — gift box builder

An internal page for Tulip Winery. A business customer picks a budget per box and a quantity. The page suggests boxes, then the customer adds and removes wines and add-ons in a 3D view at real size. The customer sends the box to the Tulip team for approval.

The customer never sees a price per item. Only the total is shown.

## How it works

| Part | Where | What it does |
|---|---|---|
| Page | `index.html`, `css/`, `js/` | Static page (GitHub Pages). three.js 3D scene. |
| Engine | `js/engine.js` | Fit, rules, packing, cost, suggestions. The same file runs in the browser, the dev server and Apps Script. |
| Catalog | `data/catalog.json` | Items with sizes in cm. No prices. |
| Bottle shapes | `data/profiles.json`, `img/tex/`, `img/thumb/` | Built from the product photos on tulip-winery.co.il. |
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
3. New add-on or box: open the dev server and run `await __mm.exportThumbs()` in the browser console.
4. Engine or email changed: run `tools/build_apps_script.sh` and paste `apps_script/Code.gs` into the Apps Script editor. Then deploy a new version.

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
3. No photos yet for Espero Rosé, Unfold Red and the add-ons. They show as 3D models.
