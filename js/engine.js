/* Tulip Mix & Match — shared engine.
 * Runs in three places with the same code:
 *   1. the browser (rules + capacity only, it never gets prices),
 *   2. the local dev server (dev/server.mjs),
 *   3. Google Apps Script (apps_script/Code.gs is built from this file).
 *
 * Capacity has two sources. One is enough (Elinor, 29 Dec 2026):
 *   1. Cells. A box has one cell for each bottle. A cell holds one bottle, or a column of other products
 *      up to the height of the box. Thin things (coasters, hamsa, spoons) go next to the cells.
 *   2. Real boxes. Tulip already sells that box with items of the same size (catalog entries of kind "package").
 * All sizes are in cm. Prices are before VAT.
 */
var Engine = (function () {
  'use strict';

  var VAT = 0.18;
  var MIN_QTY = 20;
  // The 2026 catalog prices equal the sheet's "max" prices. Use them until Tulip says when "min" applies.
  var PRICE_TIER = 'max';
  var TOL = 0.3;          // cm: an item may be this much bigger than the place it takes
  var BOTTLE_H_DIFF = 3;  // cm: a bottle may take a bottle place only if the heights are this close

  var SLACK = 10;         // ILS: an offer may be this much under or over the budget (Elinor, 29 Dec 2026)
  var THIN = 3;           // cm: a product this thin goes next to the cells
  var SOFT = { bouquet: 24 }; // cm of column height: dried flowers in paper bend, and the catalog has a jar under them

  var OIL_IDS = ['oil_jug_500', 'maia_oil_750', 'maia_oil_250'];

  function byId(catalog) {
    var m = {};
    for (var i = 0; i < catalog.length; i++) m[catalog[i].id] = catalog[i];
    return m;
  }

  function isWine(it) { return it.kind === 'wine'; }
  function isItem(it) { return (it.kind === 'wine' || it.kind === 'addon') && !it.paused; } // paused = not offered now
  function packagesOf(catalog, boxId) {
    return catalog.filter(function (p) { return p.kind === 'package' && p.boxId === boxId; });
  }
  function realBoxes(catalog) {
    var used = {};
    catalog.forEach(function (p) { if (p.kind === 'package') used[p.boxId] = 1; });
    return catalog.filter(function (b) { return b.kind === 'box' && used[b.id]; });
  }

  /* ---------------- rules ---------------- */

  // Rules that do not depend on space. Returns a list of Hebrew reasons (empty = ok).
  function ruleProblems(box, items, opts) {
    opts = opts || {};
    var out = [];
    var ids = items.map(function (i) { return i.id; });
    var has = function (id) { return ids.indexOf(id) >= 0; };
    var wines = items.filter(isWine);

    if (box.brand === 'maia' && wines.some(function (w) { return w.brand === 'tulip'; }))
      out.push('במארז של מאיה נכנסים רק יינות מאיה.');
    if (box.brand === 'tulip' && wines.some(function (w) { return w.brand === 'maia'; }))
      out.push('במארז של טוליפ נכנסים רק יינות טוליפ.');

    if (has('tonic') && !has('gin')) out.push('מי טוניק מגיעים רק יחד עם הג\'ין.');
    if (has('crusher') && !has('gin') && !has('tonic')) out.push('כותש הלימון מגיע רק עם ג\'ין או טוניק.');
    if (has('tea_spoon') && !has('jar_tea')) out.push('כפית החליטה מגיעה רק עם צנצנת חליטת הפירות.');

    if (opts.complete && !wines.length) out.push('כל מארז צריך לפחות בקבוק אחד.');
    return out.filter(function (m, i) { return out.indexOf(m) === i; });
  }

  /* ---------------- capacity ---------------- */

  // Can item `it` take the place of item `place`?
  function fitsPlace(it, place) {
    if (isWine(it) !== isWine(place)) {
      // a non-bottle may take a bottle place when it is smaller; a bottle never takes a small place
      if (isWine(it)) return false;
    }
    if (isWine(it) && isWine(place)) {
      if (Math.abs(it.h - place.h) > BOTTLE_H_DIFF) return false;
      return Math.max(it.w, it.d) <= Math.max(place.w, place.d) + TOL;
    }
    var a = [it.w, it.d].sort(function (x, y) { return x - y; });
    var b = [place.w, place.d].sort(function (x, y) { return x - y; });
    return it.h <= place.h + TOL && a[0] <= b[0] + TOL && a[1] <= b[1] + TOL;
  }

  // Assign items to places (backtracking, small n). Returns true if every item has a place.
  function assign(items, places) {
    var order = items.slice().sort(function (x, y) { return y.h * Math.max(y.w, y.d) - x.h * Math.max(x.w, x.d); });
    var used = places.map(function () { return false; });
    function rec(k) {
      if (k === order.length) return true;
      for (var i = 0; i < places.length; i++) {
        if (used[i] || !fitsPlace(order[k], places[i])) continue;
        used[i] = true;
        if (rec(k + 1)) return true;
        used[i] = false;
      }
      return false;
    }
    return rec(0);
  }

  // Two round things next to each other on the floor of one cell (they stand on the diagonal).
  function sideBySide(a, b, W, D) {
    var r = (a + b) / 2;
    if (W < Math.max(a, b) || D < Math.max(a, b)) return false;
    return Math.sqrt(Math.pow(W - r, 2) + Math.pow(D - r, 2)) >= r;
  }
  // The height that a product needs in a cell, or Infinity. Only a flat-sided product may lie down.
  function columnHeight(it, W, D, H) {
    if (SOFT[it.id]) return it.h <= H + TOL ? SOFT[it.id] : Infinity;
    var turns = [[it.h, it.w, it.d]];
    if (it.w !== it.d) turns.push([it.w, it.h, it.d], [it.d, it.h, it.w]);
    var lo = Math.min(W, D) + TOL, hi = Math.max(W, D) + TOL, best = Infinity;
    turns.forEach(function (t) {
      if (Math.min(t[1], t[2]) <= lo && Math.max(t[1], t[2]) <= hi) best = Math.min(best, t[0]);
    });
    return best;
  }
  function inCells(box, items) {
    var slots = box.slots || [], H = box.h, wines = items.filter(isWine), rest = items.filter(function (i) { return !isWine(i); });
    if (!slots.length || wines.length > slots.length) return false;
    var W = slots[0][0], D = slots[0][1];
    if (!wines.every(function (w) { return w.h <= H + TOL && Math.max(w.w, w.d) <= Math.min(W, D) + TOL; })) return false;
    var cells = slots.slice(wines.length).map(function () { return { h: 0, open: null }; });
    var wide = items.some(function (i) { return i.w === i.d && i.w >= 8.5; }), room = wide ? 1.6 : THIN + TOL; // next to the cells
    var face = [box.w, H].sort(function (a, b) { return a - b; });
    rest.sort(function (a, b) { return b.h - a.h; });
    function rec(k, thick, thinN) {
      if (k === rest.length) return true;
      var it = rest[k], dim = [it.w, it.d, it.h].sort(function (a, b) { return a - b; });
      if (dim[0] <= THIN && thinN < slots.length && thick + dim[0] <= room && dim[1] <= face[0] + TOL && dim[2] <= face[1] + TOL &&
        rec(k + 1, thick + dim[0], thinN + 1)) return true;
      var need = columnHeight(it, W, D, H), dia = Math.max(it.w, it.d);
      for (var c = 0; c < cells.length; c++) {
        var cell = cells[c], h = cell.h, open = cell.open;
        if (open && it.w === it.d && sideBySide(open, dia, W, D)) { // rest is sorted, so this one is not higher
          cell.open = null;
          if (rec(k + 1, thick, thinN)) return true;
          cell.open = open;
        }
        if (h + need <= H + TOL) {
          cell.h = h + need; cell.open = it.w === it.d ? dia : null;
          if (rec(k + 1, thick, thinN)) return true;
          cell.h = h; cell.open = open;
        }
      }
      return false;
    }
    return rec(0, 0, 0);
  }

  // Capacity check: the cells of the box first, then every real package of this box.
  function fit(catalog, box, items) {
    var m = byId(catalog);
    var pk = packagesOf(catalog, box.id);
    if (!pk.length) return { ok: false, reason: 'עוד אין לנו מארז אמיתי בקופסה הזאת, ולכן אי אפשר לבנות בה.' };
    if (inCells(box, items)) return { ok: true, via: 'cells' };
    for (var i = 0; i < pk.length; i++) {
      var places = pk[i].items.map(function (id) { return m[id]; });
      if (items.length <= places.length && assign(items, places)) return { ok: true, via: pk[i].id };
    }
    var n = box.slots.length, wines = items.filter(isWine);
    if (wines.some(function (w) { return w.h > box.h + TOL; })) return { ok: false, reason: 'הבקבוק גבוה מהקופסה הזאת.' };
    if (wines.length > n) return { ok: false, reason: n === 1 ? 'בקופסה הזאת יש מקום לבקבוק אחד.' : 'בקופסה הזאת יש מקום ל־' + n + ' בקבוקים.' };
    if (items.length === 1) return { ok: false, reason: 'המוצר גדול מהקופסה הזאת.' };
    return { ok: false, reason: 'אין עוד מקום בקופסה למוצר הזה.' };
  }

  function check(catalog, box, items, opts) {
    var probs = ruleProblems(box, items, opts);
    var f = fit(catalog, box, items);
    if (!f.ok) probs.push(f.reason);
    return { ok: probs.length === 0, problems: probs, fit: f };
  }

  // Problems that block an action now (a "needs X" rule is fine while building).
  function blocking(box, items) {
    return ruleProblems(box, items, {}).filter(function (msg) { return !/מגיע(ים)? רק/.test(msg); });
  }

  function canHold(catalog, box, items) {
    return !blocking(box, items).length && fit(catalog, box, items).ok;
  }

  // For the catalog panel: can each item be added right now? (no prices involved)
  function candidates(catalog, boxId, itemIds) {
    var m = byId(catalog), box = m[boxId];
    var items = itemIds.map(function (id) { return m[id]; });
    var out = {};
    catalog.forEach(function (it) {
      if (!isItem(it)) return;
      var next = items.concat([it]);
      var probs = blocking(box, next);
      if (probs.length) { out[it.id] = { ok: false, why: probs[0] }; return; }
      var f = fit(catalog, box, next);
      out[it.id] = f.ok ? { ok: true } : { ok: false, why: f.reason };
    });
    return out;
  }

  // Every item that can go out so that `it` can come in. The customer chooses, the page never decides alone.
  function swapChoices(catalog, box, items, it) {
    var seen = {}, out = [];
    items.forEach(function (o, i) {
      if (o.id === it.id || seen[o.id]) return;
      seen[o.id] = 1;
      var trial = items.slice(); trial[i] = it;
      if (canHold(catalog, box, trial)) out.push(i);
    });
    return out;
  }

  // Index of an item in the box that `it` can replace (same kind, most similar first), or -1.
  function swapTarget(catalog, box, items, it, within) {
    var order = [];
    for (var i = items.length - 1; i >= 0; i--) {
      if (items[i].kind !== it.kind || items[i].id === it.id) continue;
      order.push(i);
    }
    order.sort(function (a, b) { return (items[b].style === it.style) - (items[a].style === it.style); });
    for (var k = 0; k < order.length; k++) {
      var trial = items.slice(); trial[order[k]] = it;
      if (!canHold(catalog, box, trial)) continue;
      if (within && !within(trial)) continue;
      return order[k];
    }
    return -1;
  }

  /* ---------------- prices (server side only) ---------------- */

  function unitCost(prices, qty, box, items) {
    var sum = price(prices, box.id, PRICE_TIER);
    for (var i = 0; i < items.length; i++) sum += price(prices, items[i].id, PRICE_TIER);
    return Math.round(sum * 100) / 100;
  }
  function price(prices, id, tier) {
    var p = prices[id];
    if (!p) throw new Error('missing price for ' + id);
    return Number(p[tier] != null ? p[tier] : p.max);
  }

  // Is the price close to the budget? 'under' and 'over' are more than SLACK away.
  function range(unit, budget) { return unit > budget + SLACK ? 'over' : unit < budget - SLACK ? 'under' : 'in'; }

  function evaluate(catalog, prices, req) {
    var m = byId(catalog), box = m[req.boxId];
    var items = (req.items || []).map(function (id) { return m[id]; });
    var unit = unitCost(prices, req.qty, box, items);
    var within = function (trial) { return range(unitCost(prices, req.qty, box, trial), req.budget) !== 'over'; };
    var overItems = [], overBoxes = [], swaps = {};
    catalog.forEach(function (it) {
      if (it.kind === 'box') {
        if (range(unitCost(prices, req.qty, it, items), req.budget) === 'over') overBoxes.push(it.id);
        return;
      }
      if (!isItem(it)) return;
      var next = items.concat([it]);
      var addable = canHold(catalog, box, next);
      var affordable = within(next);
      if (addable && !affordable) overItems.push(it.id);
      if (!addable || !affordable) {
        var idx = swapTarget(catalog, box, items, it, within);
        if (idx >= 0) swaps[it.id] = idx;
      }
    });
    return { range: range(unit, req.budget), budgetPct: Math.round(20 * unit / req.budget) * 5, overItems: overItems, overBoxes: overBoxes, swaps: swaps };
  }

  function quote(catalog, prices, req) {
    var m = byId(catalog), box = m[req.boxId];
    var items = req.items.map(function (id) { return m[id]; });
    var c = check(catalog, box, items, { complete: true });
    if (!c.ok) return { ok: false, problems: c.problems }; // never price an incomplete box
    var unit = unitCost(prices, req.qty, box, items);
    var total = Math.round(unit * req.qty);
    return { ok: true, problems: [], unit: unit, unitVat: round2(unit * (1 + VAT)),
      total: total, totalVat: Math.round(total * (1 + VAT)), vat: VAT, qty: req.qty,
      withinBudget: range(unit, req.budget) !== 'over' };
  }

  /* ---------------- suggestions: the real catalog boxes ---------------- */

  // Catalog packages within SLACK of the budget, closest first.
  function suggest(catalog, prices, req) {
    var m = byId(catalog);
    var fitting = [];
    catalog.forEach(function (p) {
      if (p.kind !== 'package' || p.paused) return;
      var unit = unitCost(prices, req.qty, m[p.boxId], p.items.map(function (id) { return m[id]; }));
      if (range(unit, req.budget) === 'in') fitting.push({ p: p, unit: unit });
    });
    fitting.sort(function (a, b) { return Math.abs(a.unit - req.budget) - Math.abs(b.unit - req.budget); });
    return fitting.slice(0, 8).map(function (f) {
      return { packageId: f.p.id, boxId: f.p.boxId, items: f.p.items.slice(), title: f.p.name, budgetPct: Math.round(100 * f.unit / req.budget) };
    });
  }

  /* ---------------- ways to finish a box ---------------- */

  // The wines of one series count as the same choice, because the customer changes them in one click.
  function choiceKey(boxId, items) {
    return boxId + ':' + items.map(function (i) { return i.series || i.id; }).sort().join(',');
  }
  // Tulip puts these in a box in pairs, so a suggestion never has one glass.
  var GLASS = { tumbler_plain: 1 };
  // What a suggestion adds. The customer can still build other boxes by hand.
  function suitsBox(box, it) {
    return !(isWine(it) && it.ml < 400) || box.id === 'tulip_small'; // 375 ml bottles go in the small-bottle box only
  }
  // A box looks empty with fewer products than the smallest catalog box of its kind.
  function leastIn(catalog, box) {
    if ((box.slots || []).length === 1) return 1; // one bottle alone in a one-bottle box is a complete gift
    return Math.min.apply(null, packagesOf(catalog, box.id).map(function (p) { return p.items.length; }));
  }

  // Finished boxes within SLACK of the budget, always with a wine. They start from the customer's box.
  // If no box gets that close, the closest cheaper ones come back with range 'under'. req.count = how many (3, up to 6).
  // First: keep every product. If there are not enough: change one product, then keep the wines only, then a new box.
  // req.skip = keys that the customer already saw. rnd = a random source (for tests).
  function complete(catalog, prices, req, rnd) {
    rnd = rnd || Math.random;
    var want = Math.max(1, Math.min(6, Number(req.count) || 3)), top = req.budget + SLACK, spare = [];
    var m = byId(catalog), now = (req.items || []).map(function (id) { return m[id]; }).filter(function (i) { return i && isItem(i); });
    var pool = catalog.filter(isItem), all = realBoxes(catalog), seen = {}, out = [];
    var here = m[req.boxId], boxes = all;
    (req.skip || []).forEach(function (k) { seen[k] = 1; });
    if (now.length) seen[choiceKey(req.boxId, now)] = 1;
    var pick = function (list) { return list[Math.floor(rnd() * list.length)]; };
    var shuffled = function (list) {
      var a = list.slice();
      for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
      return a;
    };
    var without = function (list, k) { return list.filter(function (_, i) { return i !== k; }); };
    var starts = [function () { return now; }];
    if (now.length > 1) starts.push(function () { return without(now, Math.floor(rnd() * now.length)); });
    if (now.some(isWine) && !now.every(isWine)) starts.push(function () { return now.filter(isWine); });
    if (now.length) starts.push(function () { return []; });

    function build(box, base) {
      var items = base.slice(), cost = unitCost(prices, req.qty, box, items);
      if (cost > top || (items.length && !canHold(catalog, box, items))) return null;
      var has = function (id) { return items.filter(function (i) { return i.id === id; }).length; };
      var add = function (list) {
        for (var i = 0; i < list.length; i++) {
          var it = list[i], more = GLASS[it.id] ? [it, it].slice(has(it.id)) : [it];
          if (!more.length || has(it.id) >= (it.id === 'tonic' ? 2 : 1) + (GLASS[it.id] ? 1 : 0) || !suitsBox(box, it)) continue;
          var next = items.concat(more), c = price(prices, it.id, PRICE_TIER) * more.length;
          if (cost + c > top) continue;
          if (OIL_IDS.indexOf(it.id) >= 0 && items.some(function (x) { return OIL_IDS.indexOf(x.id) >= 0; })) continue;
          if (it.kind === 'addon' && ruleProblems(box, next, {}).length) continue; // for example tonic without gin
          if (!canHold(catalog, box, next)) continue;
          items = next; cost += c;
          return true;
        }
        return false;
      };
      if (has('tonic') && !has('gin') && !add([m.gin])) return null;
      if (!items.some(isWine) && !add(shuffled(pool.filter(isWine)))) return null;
      while (add(shuffled(pool))) { /* until nothing else fits the box or the budget */ }
      if (items.length < leastIn(catalog, box) || !items.every(function (i) { return suitsBox(box, i); })) return null;
      return check(catalog, box, items, { complete: true }).ok ? { box: box, items: items, cost: cost, use: 1 - Math.abs(cost - req.budget) / req.budget } : null;
    }

    for (var s = 0; s < starts.length && out.length < want; s++) {
      var found = [];
      for (var t = 0; t < 160; t++) {
        var r = build(t % 2 && boxes.indexOf(here) >= 0 ? here : pick(boxes), starts[s]());
        if (!r) continue;
        r.key = choiceKey(r.box.id, r.items);
        if (seen[r.key]) continue;
        seen[r.key] = 1; (range(r.cost, req.budget) === 'in' ? found : spare).push(r);
      }
      found.sort(function (a, b) { return b.use - a.use; });
      found = found.slice(0, Math.max(6, Math.ceil(found.length / 2))); // the ones that use the budget well
      while (found.length && out.length < want) {
        // the next one shares as little as possible with the ones that are already chosen
        var best = 0, low = Infinity;
        found.forEach(function (f, i) {
          var same = out.reduce(function (n, o) {
            return n + (o.box === f.box ? 1 : 0) + f.items.filter(function (x) { return now.indexOf(x) < 0 && o.items.some(function (y) { return (x.series || x.id) === (y.series || y.id); }); }).length;
          }, 0) - f.use + rnd() * 0.3;
          if (same < low) { low = same; best = i; }
        });
        out.push(found.splice(best, 1)[0]);
      }
    }
    if (!out.length) out = spare.sort(function (a, b) { return b.use - a.use; }).slice(0, want);
    return out.map(function (o) {
      return { boxId: o.box.id, items: o.items.map(function (i) { return i.id; }), key: o.key, range: range(o.cost, req.budget), budgetPct: Math.round(20 * o.cost / req.budget) * 5 };
    });
  }

  function round2(n) { return Math.round(n * 100) / 100; }

  return {
    VAT: VAT, MIN_QTY: MIN_QTY, SLACK: SLACK, choiceKey: choiceKey, swapChoices: swapChoices, PRICE_TIER: PRICE_TIER,
    byId: byId, realBoxes: realBoxes, packagesOf: packagesOf, ruleProblems: ruleProblems, blocking: blocking,
    fit: fit, check: check, canHold: canHold, candidates: candidates, swapTarget: swapTarget,
    unitCost: unitCost, evaluate: evaluate, quote: quote, suggest: suggest, complete: complete
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
