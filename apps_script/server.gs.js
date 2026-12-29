/* Apps Script web app: the private price engine + email sender for Tulip Mix & Match.
 * Built into apps_script/Code.gs by tools/build_apps_script.sh (Engine + Mail + this file).
 *
 * Script Properties (Project Settings > Script properties):
 *   SHEET_ID     Google Sheet "מוצרי מארזים" (prices are read live from it)
 *   CATALOG_URL  public URL of data/catalog.json on GitHub Pages
 *   RECIPIENTS   comma separated emails that get each submitted box
 *   EXTRA_ITEMS  JSON prices for items not in the sheet, e.g. {"item_id":{"max":0,"min":0}}
 */

var TABS = { wine: 'יינות', box: 'מארזים', addon: 'מוצרים נלווים' };

function doGet() {
  return ContentService.createTextOutput('Tulip Mix & Match API is running.');
}

function doPost(e) {
  var out;
  try {
    out = handle_(JSON.parse(e.postData.contents));
  } catch (err) {
    console.error(err);
    out = { error: 'server' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(body) {
  var data = loadData_();
  var cat = data.catalog, prices = data.prices;
  var budget = Number(body.budget), qty = Math.max(Engine.MIN_QTY, Math.round(Number(body.qty) || 0));
  if (!(budget >= 30 && budget <= 5000)) throw new Error('budget');
  if (qty > 20000) throw new Error('qty');
  var req = { budget: budget, qty: qty, boxId: body.boxId, items: (body.items || []).slice(0, 40) };
  if (req.boxId && !Engine.byId(cat)[req.boxId]) throw new Error('unknown box');

  switch (body.action) {
    case 'suggest': return { suggestions: Engine.suggest(cat, prices, req) };
    case 'complete':
      req.skip = (body.skip || []).slice(0, 60).map(String);
      req.count = Math.min(6, Math.max(1, Math.round(Number(body.count) || 3)));
      return { options: Engine.complete(cat, prices, req) };
    case 'evaluate': return Engine.evaluate(cat, prices, req);
    case 'quote': return Engine.quote(cat, prices, req);
    case 'submit': return submit_(cat, prices, req, body);
    default: return { error: 'unknown action' };
  }
}

var EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

function submit_(cat, prices, req, body) {
  var c = body.contact || {};
  if (body.website) return { ok: true, ref: 'MM-0' }; // honeypot: bots fill hidden fields
  if (!c.name || !c.company || !c.phone || !EMAIL_RE.test(c.email || '')) return { ok: false, problems: ['חסרים פרטי קשר.'] };

  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var cache = CacheService.getScriptCache();
    var who = 'mm-who-' + String(c.email).toLowerCase();
    var hour = Number(cache.get('mm-hour') || 0), day = Number(cache.get('mm-day') || 0), mine = Number(cache.get(who) || 0);
    if (mine >= 3 || hour >= 30 || day >= 80) return { ok: false, problems: ['יותר מדי שליחות. נסו שוב מאוחר יותר.'] };
    cache.put(who, String(mine + 1), 3600);
    cache.put('mm-hour', String(hour + 1), 3600);
    cache.put('mm-day', String(day + 1), 21600); // the cache keeps 6 hours at most
  } finally {
    lock.releaseLock();
  }

  var q = Engine.quote(cat, prices, req);
  if (!q.ok) return { ok: false, problems: q.problems };
  var full = { budget: req.budget, qty: req.qty, boxId: req.boxId, items: req.items, label: String(body.label || '').slice(0, 600),
    contact: { name: s_(c.name), company: s_(c.company), phone: s_(c.phone), email: s_(c.email), note: String(c.note || '').slice(0, 1000) } };
  var to = PropertiesService.getScriptProperties().getProperty('RECIPIENTS');
  MailApp.sendEmail({
    to: to,
    replyTo: full.contact.email,
    subject: Mail.subject(full),
    htmlBody: Mail.render(cat, full, q),
    name: 'בונה המארזים · טוליפ',
  });
  return { ok: true, ref: Mail.ref(full) };
}

function s_(v) { return String(v || '').replace(/[\r\n]+/g, ' ').slice(0, 200); }

function loadData_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('mm-data');
  if (hit) return JSON.parse(hit);
  var props = PropertiesService.getScriptProperties();
  var catalog = JSON.parse(UrlFetchApp.fetch(props.getProperty('CATALOG_URL')).getContentText());
  var ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
  var rows = {};
  Object.keys(TABS).forEach(function (k) {
    var v = ss.getSheetByName(TABS[k]).getDataRange().getValues();
    rows[k] = {};
    v.slice(1).forEach(function (r) { if (String(r[0]).trim()) rows[k][String(r[0]).trim()] = r; });
  });
  var extra = JSON.parse(props.getProperty('EXTRA_ITEMS') || '{}');
  var prices = {};
  catalog.forEach(function (it) {
    if (it.kind === 'package') return;
    if (extra[it.id]) { prices[it.id] = extra[it.id]; return; }
    var r = it.sheetName && rows[it.kind][it.sheetName];
    if (!r) throw new Error('No price row for ' + it.name);
    if (it.kind === 'addon') prices[it.id] = { max: num_(r[6]), min: num_(r[6]) };
    else prices[it.id] = { max: num_(r[6]), min: num_(r[7]) || num_(r[6]) };
  });
  var data = { catalog: catalog, prices: prices };
  cache.put('mm-data', JSON.stringify(data), 600); // 10 minutes
  return data;
}

function num_(v) { return Number(String(v).replace(/[₪,\s]/g, '')) || 0; }

/* Run once from the editor to check the setup. */
function selfTest() {
  var d = loadData_();
  Logger.log('items: ' + d.catalog.length + ', prices: ' + Object.keys(d.prices).length);
  Logger.log(JSON.stringify(Engine.suggest(d.catalog, d.prices, { budget: 150, qty: 50 }).slice(0, 3)));
}
