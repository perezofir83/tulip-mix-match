import { Stage } from './scene.js';
import { setProfiles, preloadTextures } from './models.js';
import { api } from './api.js';

const Engine = window.Engine;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ils = (n) => '₪' + Math.round(n).toLocaleString('he-IL');
const fmt = (n) => Math.round(n * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const STEPS = ['intro', 'suggest', 'build', 'done'];
const STORE = 'tulip-mm-v2';

const state = Object.assign({
  step: 'intro', sub: 'edit', budget: 150, qty: 50, boxId: 'crate_m', items: [], label: '',
  tab: 'wines', filter: 'all', visited: ['intro'], contact: {}, boxOpen: false, tried: false,
}, JSON.parse(localStorage.getItem(STORE) || '{}'));
if (state.step === 'done' || !STEPS.includes(state.step)) state.step = 'intro';

let catalog = [], byId = {}, stage, snap;
const thumbs = {};
let evalRes = null, evalPending = false, evalSeq = 0;
let suggestions = null, suggestFor = '';
let quoteRes = null, editingBudget = false;

const save = () => localStorage.setItem(STORE, JSON.stringify(state));

/* ================================================================== boot */
async function boot() {
  const [cat, prof] = await Promise.all([
    fetch('data/catalog.json').then((r) => r.json()),
    fetch('data/profiles.json').then((r) => r.json()),
    // fonts are drawn inside 3D labels; wait for them, but never more than 1.5 s
    Promise.race([Promise.all([document.fonts.load('500 40px "Frank Ruhl Libre"'), document.fonts.load('italic 700 40px "Merriweather"')]),
      new Promise((r) => setTimeout(r, 1500))]),
  ]);
  catalog = cat; byId = Engine.byId(catalog); setProfiles(prof);
  await preloadTextures(catalog.filter((i) => i.img).map((i) => i.img).concat(['maia_oil']));

  stage = new Stage($('#stage'), { byId, onHover: hover, onPick: () => {} });
  snap = new Stage(document.createElement('div'), { byId, snapshot: true });
  // wines: product photos; add-ons and boxes: pre-rendered PNGs (__mm.exportThumbs on the dev server)
  catalog.forEach((it) => {
    thumbs[it.id] = it.img && it.style !== 'tin' ? `img/thumb/${it.img}.jpg` : `img/thumb/r_${it.id}.png`;
  });
  devHooks();
  bindChrome();
  if (!byId[state.boxId]) state.boxId = 'crate_m';
  if (state.step === 'build') applyStage(true); else showHero();
  go(state.step, true);
  $('#loading').classList.add('gone');
}

function devHooks() {
  window.__mm = { stage, snap, state, byId,
    exportThumbs: async () => {
      for (const it of catalog) {
        if (it.img && it.style !== 'tin') continue;
        if (it.kind === 'box') snap.snapshot(it, [], 240, 240); else snap.snapshotItem(it);
        await fetch('/__thumb?id=' + it.id, { method: 'POST', body: snap.renderer.domElement.toDataURL('image/png') });
      }
      return 'done';
    },
    shot: async (w = 1400, h = 900) => {
      const r = stage.renderer;
      r.setPixelRatio(1); r.setSize(w, h, false); stage.camera.aspect = w / h; stage.camera.updateProjectionMatrix();
      r.render(stage.scene, stage.camera); const url = r.domElement.toDataURL('image/png');
      r.setPixelRatio(Math.min(window.devicePixelRatio, 2)); stage.resize();
      return fetch('/__shot', { method: 'POST', body: url }).then((x) => x.text());
    } };
}

/* ================================================================== navigation */
function go(step, first = false) {
  state.step = step;
  if (!state.visited.includes(step)) state.visited.push(step);
  $('#layout').dataset.step = step;
  document.querySelectorAll('#steps button').forEach((b) => {
    const s = b.dataset.step;
    b.classList.toggle('on', s === step);
    b.classList.toggle('done', state.visited.includes(s) && STEPS.indexOf(s) < STEPS.indexOf(step));
    b.disabled = !state.visited.includes(s) || step === 'done';
  });
  $('#overlay').hidden = step !== 'suggest' && step !== 'done';
  $('#tooltip').hidden = true;
  stage.setAutoRotate(step === 'intro');
  renderTopBudget();
  if (step === 'intro') renderIntro();
  if (step === 'suggest') renderSuggest();
  if (step === 'build') { if (!first) applyStage(false); renderBuild(); refreshEval(); }
  if (step === 'done') renderDone();
  window.scrollTo(0, 0);
  save();
}

function bindChrome() {
  $('#steps').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.step === 'intro' && state.step === 'build') showHero();
    go(b.dataset.step);
  });
  $('#stageTools').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    b.classList.toggle('on');
    const on = b.classList.contains('on');
    if (b.dataset.toggle === 'spin') stage.setAutoRotate(on);
    if (b.dataset.toggle === 'dims') stage.setDims(on);
  });
}

function renderTopBudget() {
  $('#topBudget').innerHTML = state.step === 'intro' || state.step === 'done' ? '' :
    `<b>${ils(state.budget)}</b> למארז · <b>${Number(state.qty).toLocaleString('he-IL')}</b> מארזים`;
}

/* ================================================================== stage */
function placements(boxId = state.boxId, items = state.items) {
  const p = Engine.pack(byId[boxId], items.map((id) => byId[id]));
  const seen = {};
  const keys = items.map((id) => { seen[id] = (seen[id] || 0) + 1; return id + '#' + seen[id]; });
  if (!p.ok) return { ok: false, list: [], reason: p.reason };
  return { ok: true, list: p.placements.map((pl, i) => ({ ...pl, key: keys[pl.idx ?? i] })) };
}

function applyStage(instant) {
  const box = byId[state.boxId];
  if (stage.box !== box) { stage.setBox(box); stage.frame('hero', instant); }
  stage.setItems(placements().list, !instant);
  renderCaption();
}

function showHero() {
  stage.setBox(byId.crate_m);
  stage.setItems(placements('crate_m', ['mare_pink', 'syrah_reserve', 'maia_oil_250', 'jar_honey', 'candle', 'choc_dark_salt']).list, false);
  stage.frame('hero', true);
  stage.setAutoRotate(true);
  $('#stageCaption').innerHTML = '';
}

function cellsText(n) { return n === 1 ? 'תא אחד לבקבוק' : `${n} תאים לבקבוקים`; }
function boxUse(box) { return box.slots ? cellsText(box.slots.length) : 'ליין ולמוצרים נלווים'; }

function renderCaption() {
  const box = byId[state.boxId];
  if (state.step !== 'build') { $('#stageCaption').innerHTML = ''; return; }
  $('#stageCaption').innerHTML = `
    <div><h2>${esc(box.name)}</h2>
      <div class="dimtag">${fmt(box.w)} × ${fmt(box.d)} × ${fmt(box.h)} ס"מ · ${boxUse(box)}</div></div>
    <div class="note">גררו כדי לסובב. הכל מוצג בגודל אמיתי.</div>`;
}

function hover(data, e) {
  const t = $('#tooltip');
  if (!data || state.step !== 'build') { t.hidden = true; return; }
  const it = byId[data.itemId];
  t.innerHTML = `${esc(it.name)}<small>${sizeLine(it)}</small>`;
  t.style.left = e.clientX + 'px'; t.style.top = e.clientY + 'px';
  t.hidden = false;
}

function sizeLine(it) {
  const parts = [];
  if (it.ml) parts.push(`${it.ml} מ"ל`);
  else if (it.g) parts.push(`${it.g} גרם`);
  parts.push(it.w === it.d ? `גובה ${fmt(it.h)} ס"מ` : `${fmt(it.h)} × ${fmt(it.w)} × ${fmt(it.d)} ס"מ`);
  return parts.join(' · ');
}

/* ================================================================== step 1: budget */
function renderIntro() {
  $('#panelStart').innerHTML = `
    <div class="panel-inner">
      <p class="eyebrow">מארזי שי לעסקים</p>
      <h1>מרכיבים מארז שי<br>בשלוש דקות.</h1>
      <p class="lede">כמה תרצו להוציא על כל מארז, וכמה מארזים צריך?</p>
      <div class="field">
        <div class="field-label"><label for="budgetIn">תקציב למארז אחד</label><span class="small muted">לפני מע"מ</span></div>
        <div class="bignum">₪<input id="budgetIn" type="number" inputmode="numeric" min="40" max="5000" step="5" value="${state.budget}" aria-label="תקציב למארז בשקלים"></div>
        <input id="budgetRange" type="range" min="40" max="800" step="5" value="${Math.min(800, state.budget)}" aria-label="תקציב למארז">
        <div class="range-scale"><span>₪40</span><span>₪800</span></div>
      </div>
      <div class="field">
        <div class="field-label"><label for="qtyIn">כמה מארזים</label><span class="small muted">לפחות ${Engine.MIN_QTY}</span></div>
        <div class="stepper-row">
          <button class="pm" data-q="-10" aria-label="פחות 10">−</button>
          <div class="bignum"><input id="qtyIn" type="number" inputmode="numeric" min="${Engine.MIN_QTY}" max="20000" step="1" value="${state.qty}" aria-label="כמות מארזים"></div>
          <button class="pm" data-q="10" aria-label="עוד 10">+</button>
        </div>
      </div>
      <div class="primary-wrap"><button class="btn wide primary" id="toSuggest">הראו לי מארזים <span class="arrow">←</span></button></div>
      <div class="facts">
        <div><b>01</b>מקבלים כמה מארזים מוכנים שמתאימים לתקציב.</div>
        <div><b>02</b>משנים מה שרוצים, ורואים את המארז בגודל אמיתי.</div>
        <div><b>03</b>שולחים לצוות טוליפ, והם חוזרים אליכם עם אישור ומחיר סופי.</div>
      </div>
    </div>`;
  const bIn = $('#budgetIn'), bR = $('#budgetRange'), qIn = $('#qtyIn');
  const paint = () => bR.style.setProperty('--p', ((bR.value - 40) / 760 * 100) + '%');
  const setB = (v) => { state.budget = clamp(Math.round(+v || 0), 40, 5000); bIn.value = state.budget; bR.value = Math.min(800, state.budget); paint(); save(); };
  const setQ = (v) => { state.qty = clamp(Math.round(+v || 0), Engine.MIN_QTY, 20000); qIn.value = state.qty; save(); };
  bR.oninput = () => setB(bR.value); bIn.onchange = () => setB(bIn.value);
  qIn.onchange = () => setQ(qIn.value);
  document.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => setQ(state.qty + +b.dataset.q)));
  $('#toSuggest').onclick = () => { setB(bIn.value); setQ(qIn.value); go('suggest'); };
  paint();
  $('#panelEnd').innerHTML = '';
}

/* ================================================================== step 2: pick a box */
async function renderSuggest() {
  $('#panelStart').innerHTML = `
    <div class="panel-inner">
      <p class="eyebrow">שלב 2 מתוך 3</p>
      <h2>בחרו מארז להתחלה</h2>
      <p class="lede">כל המארזים כאן מתאימים לתקציב. בשלב הבא אפשר להחליף כל פריט.</p>
      <div class="facts">
        <div><b>${ils(state.budget)}</b>למארז, לפני מע"מ</div>
        <div><b>${state.qty.toLocaleString('he-IL')}</b>מארזים</div>
      </div>
      <p style="margin-top:22px"><button class="link" id="backIntro">לשנות תקציב או כמות</button></p>
    </div>`;
  $('#backIntro').onclick = () => go('intro');
  const ov = $('#overlay');
  const key = state.budget + ':' + state.qty;
  if (!suggestions || suggestFor !== key) {
    ov.innerHTML = `<div class="overlay-head"><div><h2>מרכיבים לכם מארזים…</h2></div></div>
      <div class="cards">${'<div class="card ghost-card"></div>'.repeat(4)}</div>`;
    try {
      suggestions = (await api('suggest', { budget: state.budget, qty: state.qty })).suggestions;
      suggestFor = key;
    } catch (e) {
      ov.innerHTML = `<div class="overlay-head"><h2>לא הצלחנו להציע מארזים כרגע.</h2></div><button class="btn ghost" id="retry">לנסות שוב</button>`;
      $('#retry').onclick = () => renderSuggest();
      return;
    }
  }
  if (state.step !== 'suggest') return;
  const used = {};
  const cards = suggestions.map((s, i) => {
    const box = byId[s.boxId];
    let title = s.title;
    if (used[title] || title === box.name) title = contentsTitle(s.items);
    used[title] = 1;
    const img = snap.snapshot(box, placements(s.boxId, s.items).list, 520, 400);
    return `<button class="card" data-i="${i}" style="animation-delay:${i * 70}ms">
      <img class="shot" src="${img}" alt="">
      <div class="body">
        <h3>${esc(title)}</h3>
        <div class="boxname">${esc(box.name)} · ${esc(countLine(s.items))}</div>
        <div class="items">${esc(countNames(s.items))}</div>
        <div class="foot"><span>לבחירה</span><span class="arrow">←</span></div>
      </div></button>`;
  }).join('');
  ov.innerHTML = `
    <div class="overlay-head"><div><p class="eyebrow">${suggestions.length} מארזים בתקציב של ${ils(state.budget)}</p><h2>איזה מארז מתאים לכם?</h2></div></div>
    <div class="cards">${cards}
      <button class="card blank" id="blank" style="animation-delay:${suggestions.length * 70}ms">
        <div><div class="plus">+</div><h3>אני רוצה לבנות לבד</h3><p class="muted small">בוחרים ארגז, ואז ממלאים אותו.</p></div>
      </button>
    </div>`;
  ov.onclick = (e) => {
    const c = e.target.closest('.card'); if (!c || c.classList.contains('ghost-card')) return;
    if (c.id === 'blank') { state.items = []; state.boxOpen = true; }
    else { const s = suggestions[+c.dataset.i]; state.boxId = s.boxId; state.items = s.items.slice(); state.boxOpen = false; }
    state.tab = 'wines'; state.sub = 'edit'; state.tried = false; quoteRes = null; evalRes = null;
    stage.setBox(byId[state.boxId]); stage.frame('hero', true);
    go('build');
  };
}

function countLine(ids) {
  const w = ids.filter((id) => byId[id].kind === 'wine').length, a = ids.length - w;
  const parts = [];
  if (w) parts.push(w === 1 ? 'בקבוק אחד' : `${w} בקבוקים`);
  if (a) parts.push(a === 1 ? 'מוצר נלווה אחד' : `${a} מוצרים נלווים`);
  return parts.join(' ו־') || 'ריק';
}
function contentsTitle(ids) {
  const w = ids.filter((id) => byId[id].kind === 'wine').length;
  return ids.length > w ? 'יין ומעדנים' : w === 1 ? byId[ids[0]].name : w === 2 ? 'זוג יינות' : 'שלישיית יינות';
}
function countNames(ids) {
  const c = {}; ids.forEach((id) => (c[id] = (c[id] || 0) + 1));
  return Object.keys(c).map((id) => (c[id] > 1 ? `${c[id]} × ` : '') + byId[id].name).join(' · ');
}

/* ================================================================== step 3: customise + send */
const FILTERS = {
  all: ['הכל', () => true],
  red: ['אדום', (i) => i.style === 'red'],
  white: ['לבן', (i) => i.style === 'white'],
  rose: ['רוזה וכתום', (i) => i.style === 'rose' || i.style === 'orange'],
  maia: ['יקב מאיה', (i) => i.brand === 'maia'],
  small: ['375 מ"ל', (i) => i.ml && i.ml < 400],
  gin: ['ג\'ין', (i) => i.style === 'gin'],
};

function renderBuild() {
  renderCatalog();
  if (state.sub === 'form') renderForm(); else renderSummary();
  renderCaption();
}

function renderCatalog() {
  const box = byId[state.boxId];
  const head = `
    <div class="boxbar">
      <img src="${thumbs[box.id]}" alt="">
      <div><small>הארגז</small><b>${esc(box.name)}</b><span>${boxUse(box)}</span></div>
      <button class="pick" id="boxToggle">${state.boxOpen ? 'סגירה' : 'החלפת ארגז'}</button>
    </div>`;
  let body;
  if (state.boxOpen) body = boxGrid();
  else {
    const n = (k) => catalog.filter((i) => i.kind === k).length;
    body = `
      <div class="tabs">
        <button data-tab="wines" class="${state.tab === 'wines' ? 'on' : ''}">יינות<sup>${n('wine')}</sup></button>
        <button data-tab="addons" class="${state.tab === 'addons' ? 'on' : ''}">מוצרים נלווים<sup>${n('addon')}</sup></button>
      </div>
      ${state.tab === 'wines' ? `<div class="filters">${Object.entries(FILTERS).map(([k, [t]]) => `<button data-filter="${k}" class="${state.filter === k ? 'on' : ''}">${t}</button>`).join('')}</div>` : ''}
      ${state.tab === 'addons' && box.slots ? `<div class="hint">בארגז הזה יש תאים לבקבוקים בלבד. <button class="link" data-openbox="1">לבחור ארגז פתוח</button> כדי להוסיף מוצרים נלווים.</div>` : ''}
      <div class="items-list">${itemRows()}</div>`;
  }
  $('#panelStart').innerHTML = `<div class="panel-inner catalog">${head}${body}</div>`;
  $('#panelStart').onclick = (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.id === 'boxToggle') { state.boxOpen = !state.boxOpen; save(); renderCatalog(); }
    if (t.dataset.openbox) { state.boxOpen = true; save(); renderCatalog(); }
    if (t.dataset.tab) { state.tab = t.dataset.tab; save(); renderCatalog(); }
    if (t.dataset.filter) { state.filter = t.dataset.filter; save(); renderCatalog(); }
    if (t.dataset.add) add(t.dataset.add);
    if (t.dataset.swap) swap(t.dataset.swap, +t.dataset.idx);
    if (t.dataset.box) switchBox(t.dataset.box);
  };
}

function itemRows() {
  const box = byId[state.boxId];
  const kind = state.tab === 'wines' ? 'wine' : 'addon';
  const cand = Engine.candidates(catalog, state.boxId, state.items);
  const over = new Set(evalRes ? evalRes.overItems : []);
  const swaps = (evalRes && evalRes.swaps) || {};
  const counts = {}; state.items.forEach((id) => (counts[id] = (counts[id] || 0) + 1));
  let list = catalog.filter((i) => i.kind === kind);
  if (kind === 'wine') list = list.filter(FILTERS[state.filter][1]);
  const slotOnly = kind === 'addon' && box.slots;
  return list.map((it) => {
    const c = cand[it.id];
    const canAdd = c && c.ok && !over.has(it.id);
    const sw = swaps[it.id];
    let action, note = '';
    if (canAdd) action = `<button class="add" data-add="${it.id}" aria-label="הוספת ${esc(it.name)}">+</button>`;
    else if (sw != null && state.items[sw]) {
      action = `<button class="swap" data-swap="${it.id}" data-idx="${sw}">החלפה</button>`;
      note = `<div class="swapnote">במקום ${esc(byId[state.items[sw]].name)}</div>`;
    } else {
      action = `<button class="add" disabled aria-label="לא זמין">+</button>`;
      if (!slotOnly) note = `<div class="why">${esc(c && !c.ok ? c.why : 'אין מספיק תקציב לפריט הזה.')}</div>`;
    }
    const off = !canAdd && sw == null;
    return `<div class="item-row ${off ? 'off' : ''}">
      <img class="thumb" src="${thumbs[it.id]}" alt="" loading="lazy">
      <div><div class="nm">${esc(it.name)}${counts[it.id] ? ` <span class="count">· ${counts[it.id] > 1 ? counts[it.id] + ' ' : ''}במארז</span>` : ''}</div>
        <div class="meta">${sizeLine(it)}</div>${note}</div>
      ${action}
    </div>`;
  }).join('');
}

function boxGrid() {
  const overBoxes = new Set(evalRes ? evalRes.overBoxes : []);
  const cards = catalog.filter((b) => b.kind === 'box').map((b) => {
    const cur = b.id === state.boxId;
    const dropped = cur ? 0 : keepFitting(b.id).dropped;
    const tooMuch = !cur && overBoxes.has(b.id);
    let note = boxUse(b);
    if (tooMuch) note = 'חורג מהתקציב עם הפריטים שבחרתם';
    else if (dropped) note += ` · ${dropped === 1 ? 'פריט אחד ייצא' : dropped + ' פריטים ייצאו'}`;
    return `<button class="boxcard ${cur ? 'current' : ''}" data-box="${b.id}" ${cur || tooMuch ? 'disabled' : ''}>
      <img src="${thumbs[b.id]}" alt="">
      <b>${esc(b.name)}</b>
      <span class="${tooMuch ? 'why' : ''}">${cur ? 'הארגז הנוכחי' : note}</span>
    </button>`;
  }).join('');
  return `<p class="hint">בחרו ארגז. מה שלא נכנס לארגז החדש ייצא, ואפשר לבטל.</p><div class="boxgrid">${cards}</div>`;
}

function keepFitting(boxId) {
  const box = byId[boxId], kept = [];
  state.items.forEach((id) => {
    const trial = kept.concat([id]).map((x) => byId[x]);
    if (!Engine.blocking(box, trial).length && Engine.pack(box, trial).ok) kept.push(id);
  });
  return { kept, dropped: state.items.length - kept.length };
}

function restore(prev, msg) {
  return () => {
    Object.assign(state, prev);
    if (stage.box !== byId[state.boxId]) { stage.setBox(byId[state.boxId]); stage.frame('hero'); }
    stage.setItems(placements().list, true);
    changed();
    if (msg) toast(msg);
  };
}

function switchBox(boxId) {
  const prev = { boxId: state.boxId, items: state.items.slice() };
  const { kept, dropped } = keepFitting(boxId);
  state.boxId = boxId; state.items = kept; state.boxOpen = false;
  stage.setBox(byId[boxId]); stage.frame('hero');
  stage.setItems(placements().list, true);
  changed();
  toast(dropped ? `החלפנו ל${byId[boxId].name}. ${dropped === 1 ? 'פריט אחד יצא' : dropped + ' פריטים יצאו'}.` : `החלפנו ל${byId[boxId].name}.`, restore(prev));
}

function add(id) {
  state.items.push(id);
  const p = placements();
  if (!p.ok) { state.items.pop(); toast(p.reason); return; }
  stage.setItems(p.list, true);
  changed();
}

function swap(id, idx) {
  const prev = { items: state.items.slice() };
  const out = state.items[idx];
  state.items[idx] = id;
  const p = placements();
  if (!p.ok) { state.items = prev.items; toast(p.reason); return; }
  stage.setItems(p.list, true);
  changed();
  toast(`החלפנו את ${byId[out].name} ב${byId[id].name}.`, restore(prev));
}

function removeAt(idx) {
  const prev = { items: state.items.slice() };
  const id = state.items[idx];
  state.items.splice(idx, 1);
  stage.setItems(placements().list, true);
  changed();
  toast(`הוצאנו את ${byId[id].name}.`, restore(prev));
}

function changed() {
  quoteRes = null;
  save();
  renderBuild();
  refreshEval();
}

let evalTimer;
function refreshEval() {
  evalPending = true; renderMeters();
  clearTimeout(evalTimer);
  evalTimer = setTimeout(async () => {
    const seq = ++evalSeq;
    try {
      const r = await api('evaluate', { budget: state.budget, qty: state.qty, boxId: state.boxId, items: state.items });
      if (seq !== evalSeq) return;
      evalRes = r; evalPending = false;
      renderCatalog();
      if (state.sub === 'edit') renderSummary(); else renderMeters();
    } catch (e) { evalPending = false; renderMeters(); toast('לא הצלחנו לבדוק את התקציב. נסו שוב.'); }
  }, 160);
}

function problemsNow() {
  const box = byId[state.boxId];
  const out = Engine.check(box, state.items.map((id) => byId[id]), { complete: true }).problems.slice();
  if (evalRes && evalRes.budgetPct > 100) out.unshift('המארז חורג מהתקציב. הוציאו או החליפו פריט, או הגדילו את התקציב.');
  return out;
}

function budgetBlock() {
  return `<div class="budget-line">
    ${editingBudget
      ? `<label for="budgetEdit">תקציב למארז</label><span class="bedit">₪<input id="budgetEdit" type="number" inputmode="numeric" min="40" step="5" value="${state.budget}"></span><button class="link" id="budgetOk">עדכון</button>`
      : `<span>תקציב למארז: <b>${ils(state.budget)}</b></span><button class="link" id="budgetEditBtn">שינוי</button>`}
  </div>`;
}

function renderSummary() {
  const box = byId[state.boxId];
  const rows = state.items.map((id, i) => `
    <div class="inbox-row"><img src="${thumbs[id]}" alt="">
      <div class="nm">${esc(byId[id].name)}<small>${sizeLine(byId[id])}</small></div>
      <button class="x" data-rm="${i}" aria-label="הוצאת ${esc(byId[id].name)}">×</button>
    </div>`).join('');
  const probs = state.tried ? problemsNow() : [];
  $('#panelEnd').innerHTML = `
    <div class="panel-inner">
      <p class="eyebrow">המארז שלכם</p>
      <h3>${esc(box.name)}</h3>
      ${budgetBlock()}
      <div id="meters"></div>
      ${state.items.length ? `<div class="inbox">${rows}</div>` : `<div class="empty">${box.slots ? 'הוסיפו בקבוקים מהרשימה.' : 'הוסיפו יינות ומוצרים נלווים מהרשימה.'}</div>`}
      ${probs.length ? `<div class="problems" id="probs">${probs.map((p) => `<div>${esc(p)}</div>`).join('')}</div>` : ''}
      <div class="primary-wrap"><button class="btn wide primary" id="toForm">המארז מוכן, לפרטים ושליחה <span class="arrow">←</span></button></div>
      <p class="center"><button class="link" id="toSug">חזרה למארזים המוצעים</button></p>
    </div>`;
  $('#panelEnd').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.rm != null) removeAt(+b.dataset.rm);
    if (b.id === 'toSug') go('suggest');
    if (b.id === 'budgetEditBtn') { editingBudget = true; renderSummary(); $('#budgetEdit').focus(); }
    if (b.id === 'budgetOk') setBudget($('#budgetEdit').value);
    if (b.id === 'toForm') {
      state.tried = true;
      if (problemsNow().length) { renderSummary(); $('#probs') && $('#probs').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
      state.sub = 'form'; save(); renderForm(); $('#panelEnd').scrollTop = 0;
      if (matchMedia('(max-width: 900px)').matches) $('#panelEnd').scrollIntoView({ behavior: 'smooth' });
    }
  };
  const be = $('#budgetEdit');
  if (be) be.onkeydown = (e) => { if (e.key === 'Enter') setBudget(be.value); };
  renderMeters();
}

function setBudget(v) {
  state.budget = clamp(Math.round(+v || state.budget), 40, 5000);
  editingBudget = false; suggestions = null; quoteRes = null;
  save(); renderTopBudget(); renderSummary(); refreshEval();
}

function budgetWords(pct) {
  if (pct > 100) return ['חורג מהתקציב', 'over'];
  if (pct >= 97) return ['התקציב מנוצל במלואו', 'full'];
  if (pct >= 85) return ['התקציב כמעט מלא', 'full'];
  return ['נשאר מקום בתקציב', 'room'];
}

function renderMeters() {
  const el = $('#meters'); if (!el) return;
  const box = byId[state.boxId];
  const pct = evalRes ? evalRes.budgetPct : 0;
  const [words, cls] = evalRes ? budgetWords(pct) : ['בודקים…', 'room'];
  const n = state.items.length;
  const cells = box.slots ? `<div class="meter"><div class="meter-top"><span>בקבוקים בארגז</span><b>${n} מתוך ${box.slots.length}</b></div>
      <div class="slots">${box.slots.map((_, i) => `<span class="${i < n ? 'full' : ''}"></span>`).join('')}</div></div>` : '';
  el.innerHTML = `
    <div class="meter budget ${cls}"><div class="meter-top"><span>תקציב</span><b>${words}</b></div>
      <div class="bar ${evalPending ? 'pending' : ''}"><i style="width:${Math.min(100, pct)}%"></i></div></div>
    ${cells}`;
}

/* ---- form (end of step 3) ---- */
async function renderForm() {
  const c = state.contact || {};
  const f = (name, label, attrs = '') => `<label>${label}<input class="input" name="${name}" value="${esc(c[name])}" ${attrs}><span class="err" data-err="${name}"></span></label>`;
  $('#panelEnd').innerHTML = `
    <div class="panel-inner">
      <p class="eyebrow">כמעט סיימנו</p>
      <h3>פרטים ושליחה</h3>
      <div class="price-block" id="priceBlock"></div>
      <form id="sendForm" class="form-grid" novalidate>
        ${f('name', 'שם מלא', 'autocomplete="name" required')}
        ${f('company', 'חברה', 'autocomplete="organization" required')}
        ${f('phone', 'טלפון', 'autocomplete="tel" inputmode="tel" dir="ltr" required')}
        ${f('email', 'אימייל', 'type="email" autocomplete="email" dir="ltr" required')}
        <label>רוצים תווית עם לוגו החברה? (לא חובה)<input class="input" name="label" value="${esc(state.label)}" placeholder="למשל: שם החברה וברכה לחג"></label>
        <label>הערה (לא חובה)<textarea class="input" name="note" placeholder="תאריך אספקה, כתובת">${esc(c.note)}</textarea></label>
        <input type="text" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" class="hp">
        <div class="problems" id="formErr" hidden></div>
        <div class="primary-wrap"><button class="btn wide primary" id="sendBtn" type="submit">שליחה לצוות טוליפ <span class="arrow">←</span></button></div>
      </form>
      <p class="small muted">הצוות יבדוק את המארז ויחזור אליכם עם אישור ומחיר סופי. אין התחייבות.</p>
      <p class="center"><button class="link" id="backEdit">חזרה לעריכת המארז</button></p>
    </div>`;
  const form = $('#sendForm');
  form.oninput = () => {
    const d = Object.fromEntries(new FormData(form));
    state.label = d.label; delete d.label; delete d.website; state.contact = d; save();
  };
  form.onsubmit = submit;
  $('#backEdit').onclick = () => { state.sub = 'edit'; save(); renderSummary(); };
  renderPrice();
  if (!quoteRes) {
    try { quoteRes = await api('quote', { budget: state.budget, qty: state.qty, boxId: state.boxId, items: state.items }); }
    catch (e) { quoteRes = { error: 'לא הצלחנו לחשב את העלות. נסו שוב.' }; }
    renderPrice();
  }
}

function renderPrice() {
  const el = $('#priceBlock'); if (!el) return;
  const q = quoteRes;
  el.innerHTML = `
    <div class="price-row"><span>${esc(byId[state.boxId].name)}</span><span>${esc(countLine(state.items))}</span></div>
    ${!q ? '<div class="price-row"><span>מחשבים עלות…</span></div>' : q.error ? `<div class="problems">${esc(q.error)}</div>` : `
      <div class="price-row"><span>${q.qty.toLocaleString('he-IL')} מארזים · ${ils(q.unit)} למארז</span></div>
      <div class="price-row total"><span>סה"כ לפני מע"מ</span><b>${ils(q.total)}</b></div>
      <div class="price-row"><span>כולל מע"מ</span><b>${ils(q.totalVat)}</b></div>`}`;
}

async function submit(e) {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  const errs = {};
  if (!d.name.trim()) errs.name = 'חסר שם.';
  if (!d.company.trim()) errs.company = 'חסר שם החברה.';
  if (!/^[0-9+\-\s()]{9,}$/.test(d.phone.trim())) errs.phone = 'בדקו את מספר הטלפון.';
  if (!/^\S+@\S+\.\S+$/.test(d.email.trim())) errs.email = 'בדקו את כתובת האימייל.';
  document.querySelectorAll('[data-err]').forEach((s) => (s.textContent = errs[s.dataset.err] || ''));
  const first = Object.keys(errs)[0];
  if (first) { e.target.elements[first].focus(); return; }
  const err = $('#formErr'); err.hidden = true;
  const btn = $('#sendBtn'); btn.disabled = true; btn.textContent = 'שולחים…';
  const { label, website, ...contact } = d;
  try {
    const r = await api('submit', { budget: state.budget, qty: state.qty, boxId: state.boxId, items: state.items, label, contact, website });
    if (!r.ok) throw new Error((r.problems || ['שגיאה']).join(' '));
    state.ref = r.ref;
    go('done');
  } catch (ex) {
    err.hidden = false; err.textContent = 'השליחה לא הצליחה. נסו שוב בעוד רגע.';
    btn.disabled = false; btn.innerHTML = 'שליחה לצוות טוליפ <span class="arrow">←</span>';
  }
}

function renderDone() {
  $('#overlay').innerHTML = `<div class="done"><div>
    <div class="seal">${esc(state.ref || '')}</div>
    <h1>תודה, קיבלנו.</h1>
    <p class="lede" style="margin:14px auto 26px">שלחנו את המארז לצוות טוליפ. הצוות יחזור אליכם בהקדם עם אישור ומחיר סופי.</p>
    <button class="btn ghost" id="again">בונים מארז נוסף</button></div></div>`;
  $('#again').onclick = () => {
    Object.assign(state, { visited: ['intro'], items: [], sub: 'edit', tried: false, label: '' });
    quoteRes = null; suggestions = null; showHero(); go('intro');
  };
}

/* ================================================================== toast */
let toastTimer;
function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>ביטול</button>' : ''}`;
  t.hidden = false;
  if (undo) t.querySelector('button').onclick = () => { t.hidden = true; undo(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 5000);
}

boot().catch((e) => {
  console.error(e);
  $('#loading').innerHTML = 'משהו השתבש בטעינה. רעננו את הדף.';
});
