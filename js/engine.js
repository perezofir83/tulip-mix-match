/* Tulip Mix & Match — shared engine.
 * Runs in three places with the same code:
 *   1. the browser (rules + capacity only, it never gets prices),
 *   2. the local dev server (dev/server.mjs),
 *   3. Google Apps Script (apps_script/Code.gs is built from this file).
 *
 * Capacity comes from real boxes, not from geometry guesses: a box can hold a set of items
 * when Tulip already sells that box with items of the same size (the Rosh Hashana 2026 catalog,
 * catalog entries of kind "package"). Each item of such a package is a "place" in the box.
 * A new item may take a place when it is not bigger than the item that was there.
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

  var OIL_IDS = ['oil_jug_500', 'maia_oil_750', 'maia_oil_250'];

  function byId(catalog) {
    var m = {};
    for (var i = 0; i < catalog.length; i++) m[catalog[i].id] = catalog[i];
    return m;
  }

  function isWine(it) { return it.kind === 'wine'; }
  function isItem(it) { return it.kind === 'wine' || it.kind === 'addon'; }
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
    if (items.filter(function (i) { return OIL_IDS.indexOf(i.id) >= 0; }).length > 1)
      out.push('אפשר שמן זית אחד בכל מארז.');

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

  // Capacity check against every real package of this box.
  function fit(catalog, box, items) {
    var m = byId(catalog);
    var pk = packagesOf(catalog, box.id);
    if (!pk.length) return { ok: false, reason: 'עוד אין לנו מארז אמיתי בארגז הזה, ולכן אי אפשר לבנות בו.' };
    var max = 0;
    for (var i = 0; i < pk.length; i++) {
      var places = pk[i].items.map(function (id) { return m[id]; });
      max = Math.max(max, places.length);
      if (items.length <= places.length && assign(items, places)) return { ok: true, via: pk[i].id };
    }
    if (items.length > max) return { ok: false, reason: 'בארגז הזה יש מקום לעד ' + max + ' פריטים.' };
    return { ok: false, reason: 'אין מקום מתאים בארגז לפריט הזה.' };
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

  function evaluate(catalog, prices, req) {
    var m = byId(catalog), box = m[req.boxId];
    var items = (req.items || []).map(function (id) { return m[id]; });
    var unit = unitCost(prices, req.qty, box, items);
    var within = function (trial) { return unitCost(prices, req.qty, box, trial) <= req.budget; };
    var overItems = [], overBoxes = [], swaps = {};
    catalog.forEach(function (it) {
      if (it.kind === 'box') {
        if (unitCost(prices, req.qty, it, items) > req.budget) overBoxes.push(it.id);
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
    return { budgetPct: Math.round(20 * unit / req.budget) * 5, overItems: overItems, overBoxes: overBoxes, swaps: swaps };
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
      withinBudget: unit <= req.budget };
  }

  /* ---------------- suggestions: the real catalog boxes ---------------- */

  // Catalog packages that fit the budget, closest to the budget first.
  function suggest(catalog, prices, req) {
    var m = byId(catalog);
    var fitting = [];
    catalog.forEach(function (p) {
      if (p.kind !== 'package') return;
      var unit = unitCost(prices, req.qty, m[p.boxId], p.items.map(function (id) { return m[id]; }));
      if (unit <= req.budget) fitting.push({ p: p, unit: unit });
    });
    fitting.sort(function (a, b) { return b.unit - a.unit; });
    return fitting.slice(0, 8).map(function (f) {
      return { packageId: f.p.id, boxId: f.p.boxId, items: f.p.items.slice(), title: f.p.name, budgetPct: Math.round(100 * f.unit / req.budget) };
    });
  }

  function round2(n) { return Math.round(n * 100) / 100; }

  return {
    VAT: VAT, MIN_QTY: MIN_QTY, PRICE_TIER: PRICE_TIER,
    byId: byId, realBoxes: realBoxes, packagesOf: packagesOf, ruleProblems: ruleProblems, blocking: blocking,
    fit: fit, check: check, canHold: canHold, candidates: candidates, swapTarget: swapTarget,
    unitCost: unitCost, evaluate: evaluate, quote: quote, suggest: suggest
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
