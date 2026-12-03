import { createRequire } from 'module'; const require = createRequire(import.meta.url);
const E = require('../js/engine.js'); const fs = require('fs');
const cat = JSON.parse(fs.readFileSync('data/catalog.json')); const pr = JSON.parse(fs.readFileSync('private/prices.json'));
const m = E.byId(cat);
const catalogPrice = {pkg01:84,pkg02:86,pkg03:123,pkg04:127,pkg05:134,pkg06:142,pkg07:145,pkg08:164,pkg09:165,pkg10:170,pkg11:220,pkg12:224,pkg13:240,pkg14:110,pkg15:113,pkg16:115,pkg17:125};
let bad = 0;
for (const p of cat.filter(x => x.kind === 'package')) {
  const c = E.check(cat, m[p.boxId], p.items.map(i => m[i]), { complete: true });
  const u = E.unitCost(pr, 50, m[p.boxId], p.items.map(i => m[i]));
  if (!c.ok) bad++;
  console.log(p.id, p.name.padEnd(18), c.ok ? 'fits' : 'FAIL ' + c.problems, '| engine', u, 'catalog', catalogPrice[p.id], u === catalogPrice[p.id] ? '' : '(diff ' + (u - catalogPrice[p.id]) + ')');
}
console.log('failing packages:', bad);
console.log('suggest 150:', E.suggest(cat, pr, { budget: 150, qty: 50 }).map(s => s.title + ' ' + s.budgetPct + '%').join(' | '));
console.log('swap in classic -> syrah?', E.evaluate(cat, pr, { budget: 200, qty: 50, boxId: 'tulip_double', items: ['white_tulip', 'cabernet'] }).swaps.syrah_reserve);
console.log('add oil to classic:', E.candidates(cat, 'tulip_double', ['white_tulip', 'cabernet']).maia_oil_250);
