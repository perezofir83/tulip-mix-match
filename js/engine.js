/* Tulip Mix & Match — shared engine.
 * Runs in three places with the same code:
 *   1. the browser (geometry + rules only, it never gets prices),
 *   2. the local dev server (dev/server.mjs),
 *   3. Google Apps Script (apps_script/Code.gs is built from this file).
 * All sizes are in cm. Prices are before VAT.
 */
var Engine = (function () {
  'use strict';

  var VAT = 0.18;
  var MIN_QTY = 20;
  var HEIGHT_TOL = 1.0;   // a bottle may be up to 1 cm taller than a closed box
  var WIDTH_TOL = 0.15;   // cardboard gives a little
  var GAP = 0.4;          // space between items in an open box
  var OPEN_STAND_FACTOR = 1.6; // in an open box an item stands if h <= boxH * factor

  var OIL_IDS = ['oil_jug_500', 'maia_oil_750', 'maia_oil_250'];

  function byId(catalog) {
    var m = {};
    for (var i = 0; i < catalog.length; i++) m[catalog[i].id] = catalog[i];
    return m;
  }

  function isBottle(it) { return it.kind === 'wine' || it.id === 'tonic'; }
  function isWine(it) { return it.kind === 'wine'; }
  function is375(it) { return it.kind === "wine" && it.ml && it.ml < 400; }
  function diameter(it) { return Math.max(it.w, it.d); }

  /* ---------------- rules ---------------- */

  // Rules that do not depend on space. Returns a list of Hebrew reasons (empty = ok).
  function ruleProblems(box, items, opts) {
    opts = opts || {};
    var out = [];
    var ids = items.map(function (i) { return i.id; });
    var has = function (id) { return ids.indexOf(id) >= 0; };
    var wines = items.filter(isWine);

    if (box.slots) {
      items.forEach(function (it) {
        if (!isWine(it)) out.push('במארז הזה יש תאים לבקבוקים בלבד. למוצרים נלווים בחרו ארגז פתוח.');
      });
      if (items.length > box.slots.length) out.push('אין עוד תא פנוי במארז.');
    }
    var smallBox = box.id === 'tulip_small';
    if (!smallBox && items.some(is375)) out.push('בקבוקי 375 מ"ל נכנסים רק למארז לבקבוקים קטנים.');
    if (smallBox && items.some(function (it) { return isWine(it) && !is375(it); }))
      out.push('במארז הזה נכנסים רק בקבוקי 375 מ"ל.');

    if (box.brand === 'maia' && wines.some(function (w) { return w.brand === 'tulip'; }))
      out.push('במארז של מאיה נכנסים רק יינות מאיה.');
    if (box.brand === 'tulip' && wines.some(function (w) { return w.brand === 'maia'; }))
      out.push('במארז של טוליפ נכנסים רק יינות טוליפ. לשילוב של שני היקבים בחרו ארגז פתוח.');

    if (has('tonic') && !has('gin')) out.push('מי טוניק מגיעים רק יחד עם הג\'ין.');
    if (has('crusher') && !has('gin') && !has('tonic')) out.push('כותש הלימון מגיע רק עם ג\'ין או טוניק.');
    if (has('tea_spoon') && !has('jar_tea')) out.push('כפית החליטה מגיעה רק עם צנצנת חליטת הפירות.');
    if (items.filter(function (i) { return OIL_IDS.indexOf(i.id) >= 0; }).length > 1)
      out.push('אפשר שמן זית אחד בכל מארז.');

    if (opts.complete) {
      if (!wines.length) out.push('כל מארז צריך לפחות בקבוק אחד.');
      if (box.slots && items.length < box.slots.length)
        out.push('יש במארז תא ריק. מלאו את כל התאים.');
    }
    // unique messages
    return out.filter(function (m, i) { return out.indexOf(m) === i; });
  }

  /* ---------------- geometry ---------------- */

  // Slot boxes: each bottle goes into its own cell.
  function packSlots(box, items) {
    var n = box.slots.length, placements = [];
    var totalW = box.slots.reduce(function (s, c) { return s + c[0]; }, 0);
    var x = -totalW / 2;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (i >= n) return { ok: false, reason: 'אין עוד תא פנוי במארז.' };
      var cell = box.slots[i];
      var cellMin = Math.min(cell[0], cell[1]);
      if (diameter(it) > cellMin + WIDTH_TOL)
        return { ok: false, reason: it.name + ' רחב מדי לתא (' + fmt(diameter(it)) + ' ס"מ, התא ' + fmt(cellMin) + ' ס"מ).' };
      if (it.h > box.h + HEIGHT_TOL)
        return { ok: false, reason: it.name + ' גבוה מדי למארז (' + fmt(it.h) + ' ס"מ, המארז ' + fmt(box.h) + ' ס"מ).' };
      placements.push({ id: it.id, x: x + cell[0] / 2, z: 0, lying: false, rotY: 0,
        fw: diameter(it), fd: diameter(it), fh: it.h, slot: i });
      x += cell[0];
    }
    return { ok: true, placements: placements, fill: items.length / n };
  }

  // Orientation of an item inside an open box.
  function orient(box, it) {
    var stand = it.h <= box.h * OPEN_STAND_FACTOR;
    if (isBottle(it) && it.h > box.h) stand = false;
    if (stand) return { fw: it.w, fd: it.d, fh: it.h, lying: false };
    // lying: the long side goes flat on the floor
    var a = Math.max(it.w, it.d), b = Math.min(it.w, it.d);
    return { fw: it.h, fd: a, fh: b, lying: true };
  }

  // MaxRects (best short side fit) on the floor of an open box.
  function packOpen(box, items) {
    var W = box.w, D = box.d;
    var free = [{ x: 0, y: 0, w: W, h: D }];
    var order = items.map(function (it, idx) { return { it: it, idx: idx, o: orient(box, it) }; });
    order.sort(function (a, b) { return (b.o.fw * b.o.fd) - (a.o.fw * a.o.fd); });
    var placed = [], used = 0;

    for (var k = 0; k < order.length; k++) {
      var e = order[k], best = null;
      var dims = [[e.o.fw + GAP, e.o.fd + GAP, 0], [e.o.fd + GAP, e.o.fw + GAP, 1]];
      for (var f = 0; f < free.length; f++) {
        for (var r = 0; r < 2; r++) {
          var w = dims[r][0], h = dims[r][1], fr = free[f];
          if (w <= fr.w + 1e-6 && h <= fr.h + 1e-6) {
            var ss = Math.min(fr.w - w, fr.h - h), ls = Math.max(fr.w - w, fr.h - h);
            if (!best || ss < best.ss || (ss === best.ss && ls < best.ls))
              best = { x: fr.x, y: fr.y, w: w, h: h, rot: dims[r][2], ss: ss, ls: ls };
          }
        }
      }
      if (!best) return { ok: false, reason: 'אין מספיק מקום בארגז ל' + e.it.name + '.' };
      // split free rects
      var next = [];
      for (var j = 0; j < free.length; j++) {
        var F = free[j];
        if (best.x >= F.x + F.w || best.x + best.w <= F.x || best.y >= F.y + F.h || best.y + best.h <= F.y) { next.push(F); continue; }
        if (best.x > F.x) next.push({ x: F.x, y: F.y, w: best.x - F.x, h: F.h });
        if (best.x + best.w < F.x + F.w) next.push({ x: best.x + best.w, y: F.y, w: F.x + F.w - best.x - best.w, h: F.h });
        if (best.y > F.y) next.push({ x: F.x, y: F.y, w: F.w, h: best.y - F.y });
        if (best.y + best.h < F.y + F.h) next.push({ x: F.x, y: best.y + best.h, w: F.w, h: F.y + F.h - best.y - best.h });
      }
      free = next.filter(function (a, i) {
        for (var q = 0; q < next.length; q++) {
          if (q === i) continue;
          var b = next[q];
          if (a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h && (q < i || a.w * a.h < b.w * b.h)) return false;
        }
        return true;
      });
      used += e.o.fw * e.o.fd;
      placed.push({ id: e.it.id, idx: e.idx, x: best.x + best.w / 2 - W / 2, z: best.y + best.h / 2 - D / 2,
        rotY: best.rot ? Math.PI / 2 : 0, lying: e.o.lying, fw: e.o.fw, fd: e.o.fd, fh: e.o.fh });
    }
    placed.sort(function (a, b) { return a.idx - b.idx; });
    return { ok: true, placements: placed, fill: used / (W * D) };
  }

  function pack(box, items) {
    return box.slots ? packSlots(box, items) : packOpen(box, items);
  }

  // Full check of one combination.
  function check(box, items, opts) {
    var probs = ruleProblems(box, items, opts);
    var p = pack(box, items);
    if (!p.ok) probs.push(p.reason);
    return { ok: probs.length === 0, problems: probs, pack: p };
  }

  // For the catalog panel: can each item be added right now? (no prices involved)
  function candidates(catalog, boxId, itemIds) {
    var m = byId(catalog), box = m[boxId];
    var items = itemIds.map(function (id) { return m[id]; });
    var out = {};
    catalog.forEach(function (it) {
      if (it.kind === 'box') return;
      var next = items.concat([it]);
      var probs = ruleProblems(box, next, {}).filter(function (msg) {
        // a "needs X" rule is fine while building: the customer may add X next
        return !/מגיע(ים)? רק/.test(msg);
      });
      if (probs.length) { out[it.id] = { ok: false, why: probs[0] }; return; }
      var p = pack(box, next);
      out[it.id] = p.ok ? { ok: true } : { ok: false, why: box.slots ? p.reason : 'אין מספיק מקום בארגז. הוציאו פריט כדי לפנות מקום.' };
    });
    return out;
  }

  /* ---------------- prices (server side only) ---------------- */

  function unitCost(prices, qty, box, items) {
    var tier = qty >= MIN_QTY ? 'min' : 'max';
    var sum = price(prices, box.id, tier);
    for (var i = 0; i < items.length; i++) sum += price(prices, items[i].id, tier);
    return Math.round(sum * 100) / 100;
  }
  function price(prices, id, tier) {
    var p = prices[id];
    if (!p) throw new Error('missing price for ' + id);
    return Number(p[tier] != null ? p[tier] : p.max);
  }

  // Problems that block an action now (a "needs X" rule is fine while building).
  function blocking(box, items) {
    return ruleProblems(box, items, {}).filter(function (msg) { return !/מגיע(ים)? רק/.test(msg); });
  }

  // Index of an item in the box that `it` can replace (same kind, most similar first), or -1.
  function swapTarget(box, items, it, fits) {
    var order = [];
    for (var i = items.length - 1; i >= 0; i--) {
      if (items[i].kind !== it.kind || items[i].id === it.id) continue;
      order.push(i);
    }
    order.sort(function (a, b) { return (items[b].style === it.style) - (items[a].style === it.style); });
    for (var k = 0; k < order.length; k++) {
      var trial = items.slice(); trial[order[k]] = it;
      if (blocking(box, trial).length || !pack(box, trial).ok) continue;
      if (fits && !fits(trial)) continue;
      return order[k];
    }
    return -1;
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
      var next = items.concat([it]);
      var addable = !blocking(box, next).length && pack(box, next).ok;
      var affordable = within(next);
      if (addable && !affordable) overItems.push(it.id);
      if (!addable || !affordable) {
        var idx = swapTarget(box, items, it, within);
        if (idx >= 0) swaps[it.id] = idx;
      }
    });
    return { budgetPct: Math.round(20 * unit / req.budget) * 5, overItems: overItems, overBoxes: overBoxes, swaps: swaps };
  }

  function quote(catalog, prices, req) {
    var m = byId(catalog), box = m[req.boxId];
    var items = req.items.map(function (id) { return m[id]; });
    var c = check(box, items, { complete: true });
    if (!c.ok) return { ok: false, problems: c.problems }; // never price an incomplete box
    var unit = unitCost(prices, req.qty, box, items);
    var total = Math.round(unit * req.qty);
    return { ok: c.ok, problems: c.problems, unit: unit, unitVat: round2(unit * (1 + VAT)),
      total: total, totalVat: Math.round(total * (1 + VAT)), vat: VAT, qty: req.qty,
      withinBudget: unit <= req.budget };
  }

  /* ---------------- suggestions ---------------- */

  function rng(seed) {
    var s = seed >>> 0 || 1;
    return function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
  }

  function tagsFor(items) {
    var ids = items.map(function (i) { return i.id; }), t = [];
    var has = function (id) { return ids.indexOf(id) >= 0; };
    if (has('gin') && has('tonic')) t.push('ערב ג\'ין');
    if (['syrah_reserve', 'franc_merlot_reserve', 'net_sb'].every(has)) t.push('שלישיית רזרב');
    if (ids.some(function (i) { return OIL_IDS.indexOf(i) >= 0; }) && (has('jar_spices') || has('grinder'))) t.push('מטבח ים־תיכוני');
    if (has('jar_honey') || has('choc_hazelnut') || has('choc_dark_salt') || has('choc_bar')) t.push('נגיעה מתוקה');
    if (has('candle') || has('bouquet')) t.push('אווירה');
    return t;
  }

  function titleFor(box, items, tags) {
    if (tags.length) return tags[0];
    var wines = items.filter(isWine);
    if (box.slots && wines.length === 1) return wines[0].name;
    if (box.slots && wines.every(function (w) { return w.id === wines[0].id; })) return wines.length + ' × ' + wines[0].name;
    if (box.brand === 'maia') return 'מאיה';
    return box.slots ? box.name : 'מארז עשיר';
  }

  function suggest(catalog, prices, req) {
    var budget = req.budget, qty = req.qty;
    var wines = catalog.filter(isWine);
    var addons = catalog.filter(function (i) { return i.kind === 'addon'; });
    var boxes = catalog.filter(function (i) { return i.kind === 'box'; });
    var rand = rng(Math.round(budget * 7919 + qty * 31));
    var found = [];

    function consider(box, items) {
      var unit = unitCost(prices, qty, box, items);
      if (unit > budget) return;
      var c = check(box, items, { complete: true });
      if (!c.ok) return;
      var util = unit / budget;
      var tags = tagsFor(items);
      var distinct = {}; items.forEach(function (i) { distinct[i.id] = 1; });
      var variety = Object.keys(distinct).length / items.length;
      var score = util * 100 - (util < 0.8 ? (0.8 - util) * 250 : 0) + tags.length * 6 + variety * 6 +
        (box.slots ? 0 : c.pack.fill * 25);
      found.push({ boxId: box.id, items: items.map(function (i) { return i.id; }), score: score,
        budgetPct: Math.round(util * 100), tags: tags, title: titleFor(box, items, tags), style: box.style });
    }

    boxes.forEach(function (box) {
      if (box.slots) {
        var n = box.slots.length;
        var fits = wines.filter(function (w) { return pack(box, [w]).ok && !ruleProblems(box, [w]).length; });
        // multisets of size n
        (function rec(start, acc) {
          if (acc.length === n) { consider(box, acc.slice()); return; }
          for (var i = start; i < fits.length; i++) { acc.push(fits[i]); rec(i, acc); acc.pop(); }
        })(0, []);
      } else {
        var bigWines = wines.filter(function (w) { return !is375(w); });
        for (var t = 0; t < 2500; t++) {
          var items = [], nb = 1 + Math.floor(rand() * 3);
          for (var b = 0; b < nb; b++) items.push(bigWines[Math.floor(rand() * bigWines.length)]);
          var pool = addons.slice();
          for (var a = 0; a < 7 && pool.length; a++) {
            var pick = pool.splice(Math.floor(rand() * pool.length), 1)[0];
            var trial = items.concat([pick]);
            if (pick.id === 'tonic' && items.every(function (x) { return x.id !== 'gin'; })) continue;
            if (unitCost(prices, qty, box, trial) > budget) continue;
            if (ruleProblems(box, trial, {}).length) continue;
            if (!pack(box, trial).ok) continue;
            items = trial;
            if (rand() < 0.18) break;
          }
          consider(box, items);
        }
      }
    });

    found.sort(function (a, b) { return b.score - a.score; });
    // pick a varied set: best per box style first, then the best of the rest
    var out = [], seenBox = {}, seenKey = {};
    found.forEach(function (f) {
      var key = f.boxId + ':' + f.items.slice().sort().join(',');
      if (seenKey[key] || seenBox[f.boxId] || out.length >= 5) return;
      seenKey[key] = 1; seenBox[f.boxId] = 1; out.push(f);
    });
    found.forEach(function (f) {
      var key = f.boxId + ':' + f.items.slice().sort().join(',');
      if (out.length >= 5 || seenKey[key]) return;
      seenKey[key] = 1; out.push(f);
    });
    out.sort(function (a, b) { return b.score - a.score; });
    return out.map(function (f) { return { boxId: f.boxId, items: f.items, budgetPct: f.budgetPct, tags: f.tags, title: f.title }; });
  }

  function fmt(n) { return (Math.round(n * 10) / 10).toString(); }
  function round2(n) { return Math.round(n * 100) / 100; }

  return {
    VAT: VAT, MIN_QTY: MIN_QTY,
    byId: byId, ruleProblems: ruleProblems, blocking: blocking, swapTarget: swapTarget, pack: pack, check: check, candidates: candidates, orient: orient,
    unitCost: unitCost, evaluate: evaluate, quote: quote, suggest: suggest, tagsFor: tagsFor
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
