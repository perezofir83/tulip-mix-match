// Checks the cases from Elinor's mail of 29 Dec 2026. Run: node dev/fit_test.mjs  (needs private/prices.json)
import { createRequire } from 'module'; import fs from 'fs'; const require = createRequire(import.meta.url);
const E = require('../js/engine.js'), read = (f) => JSON.parse(fs.readFileSync(new URL('../' + f, import.meta.url)));
const cat = read('data/catalog.json'), prices = read('private/prices.json'), m = E.byId(cat);
let bad = 0; const is = (name, got, want) => { if (got !== want) { bad++; console.log('FAIL', name, '| got', got, 'want', want); } };
const can = (box, ...ids) => E.canHold(cat, m[box], ids.map((i) => m[i]));
for (const p of cat.filter((x) => x.kind === 'package')) is(p.name, can(p.boxId, ...p.items), true);
const T = 'tulip_double', B = 'tulip_triple', J = 'jar_haroset', G = 'tumbler_plain';
is('two glasses + charoset + wine', can(T, 'cabernet', G, G, J), true);
is('two chocolate boxes', can(T, 'cabernet', 'choc_hazelnut', 'choc_hazelnut'), true);
is('two oils', can(T, 'maia_oil_750', 'maia_oil_250'), true);
is('two reserve bottles', can(T, 'syrah_reserve', 'net_sb'), true);
is('three bottles in a double', can(T, 'cabernet', 'cabernet', 'cabernet'), false);
is('four bottles in a triple', can(B, 'cabernet', 'cabernet', 'cabernet', 'cabernet'), false);
is('full bottle in the small box', can('tulip_small', 'cabernet'), false);
is('three small bottles', can('tulip_small', 'cabernet_375', 'cabernet_375', 'white_franc_375'), true);
is('bottle in a single + jar', can('tulip_single', 'cabernet', J), false);
is('two bottles + spices in a double', can(T, 'cabernet', 'cabernet', 'jar_spices'), false);
const wines = cat.filter((i) => i.kind === 'wine' && !i.paused);
for (const a of wines) for (const b of wines) for (const [box, brand] of [[T, 'tulip'], ['maia_double', 'maia']])
  if ([a, b].every((w) => w.brand === brand || w.brand === 'both')) is(`${a.id}+${b.id} in ${box}`, can(box, a.id, b.id), true);
const cost = (o) => E.unitCost(prices, 50, m[o.boxId], o.items.map((i) => m[i]));
for (const budget of [40, 60, 80, 100, 120, 150, 180, 200, 250, 300, 400, 600]) {
  const s = E.suggest(cat, prices, { budget, qty: 50 }), t0 = Date.now();
  const c = E.complete(cat, prices, { budget, qty: 50, items: [], boxId: T, count: 6 }), ms = Date.now() - t0;
  s.forEach((o) => is(`suggest ${budget}`, Math.abs(cost(o) - budget) <= 10, true));
  c.forEach((o) => { if (o.range === 'in') is(`complete ${budget}`, Math.abs(cost(o) - budget) <= 10, true); is('valid', E.check(cat, m[o.boxId], o.items.map((i) => m[i]), { complete: true }).ok, true); });
  console.log(budget, 'catalog', s.length, '| built', c.length, c.filter((o) => o.range === 'in').length, 'in range |', ms, 'ms');
}
// finish a box: start from random hand-built boxes
let n = 0, inR = 0, none = 0;
for (let k = 0; k < 150; k++) {
  const box = ['tulip_double', 'tulip_triple', 'tulip_small', 'maia_double'][k % 4]; let items = [];
  for (let j = 0; j < 1 + k % 3; j++) { const c = E.candidates(cat, box, items), ok = Object.keys(c).filter((i) => c[i].ok); if (ok.length) items.push(ok[Math.floor(Math.random() * ok.length)]); }
  const o = E.complete(cat, prices, { budget: 150, qty: 50, items, boxId: box }); n += o.length; inR += o.filter((x) => x.range === 'in').length; if (!o.length) none++;
}
console.log('finish at 150:', n, 'ideas,', inR, 'in range,', none, 'without an idea');
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
