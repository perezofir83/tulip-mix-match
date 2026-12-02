import { createRequire } from 'module'; const require = createRequire(import.meta.url);
const E = require('../js/engine.js'); const fs = require('fs');
const cat = JSON.parse(fs.readFileSync('data/catalog.json')); const pr = JSON.parse(fs.readFileSync('private/prices.json'));
const m = E.byId(cat);
for (const b of [60, 120, 200, 350]) {
  console.time('suggest '+b); const s = E.suggest(cat, pr, {budget:b, qty:50}); console.timeEnd('suggest '+b);
  for (const x of s) console.log(' ', b, x.boxId, x.budgetPct+'%', x.title, '|', x.items.map(i=>m[i].name).join(', '));
}
console.log(E.check(m.tulip_single, [m.syrah_reserve]).problems);
console.log(E.check(m.tulip_small, [m.cabernet_375]).problems);
console.log(E.candidates(cat, 'crate_m', ['gin']).tonic, E.candidates(cat, 'tulip_double', ['cabernet']).jar_honey);
