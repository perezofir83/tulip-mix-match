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
const STORE = 'tulip-mm-v3';

const state = Object.assign({
  step: 'intro', sub: 'edit', budget: 150, qty: 50, boxId: 'tulip_double', items: [], pkgId: null, label: '',
  tab: 'wines', filter: 'all', visited: ['intro'], contact: {}, boxOpen: false, tried: false, view: 'photo',
}, JSON.parse(localStorage.getItem(STORE) || '{}'));
if (state.step === 'done' || !STEPS.includes(state.step)) state.step = 'intro';

let catalog = [], byId = {}, boxes = [], stage = null;
let evalRes = null, evalPending = false, evalSeq = 0;
let suggestions = null, suggestFor = '';
let quoteRes = null, editingBudget = false;

const save = () => localStorage.setItem(STORE, JSON.stringify(state));

/* ================================================================== images (all real photos) */
// tight = a crop that is exactly the product (for the shelf, where height matters)
function photo(it, tight = false) {
  if (it.kind === 'box') return it.realImg ? `img/real/box_${it.id}.jpg` : `img/thumb/r_${it.id}.png`;
  if (it.realImg) return `img/real/${it.id}.jpg`;
  if (it.img && it.style !== 'tin') return tight ? `img/tex/${it.img}.jpg` : `img/thumb/${it.img}.jpg`;
  return null; // no real photo yet
}
function tileImg(it, cls = 'thumb') {
  const src = photo(it);
  return src ? `<img class="${cls}" src="${src}" alt="" loading="lazy">` : `<div class="${cls} nophoto">אין עדיין צילום</div>`;
}

/* ================================================================== boot */
async function boot() {
  const [cat, prof] = await Promise.all([
    fetch('data/catalog.json').then((r) => r.json()),
    fetch('data/profiles.json').then((r) => r.json()),
    Promise.race([Promise.all([document.fonts.load('500 40px "Frank Ruhl Libre"'), document.fonts.load('italic 700 40px "Merriweather"')]),
      new Promise((r) => setTimeout(r, 1500))]),
  ]);
  catalog = cat; setProfiles(prof);
  byId = Engine.byId(catalog);
  await preloadTextures(catalog.filter((i) => i.img).map((i) => i.img).concat(['maia_oil']));
  stage = new Stage($('#stage3d'), { byId, onHover: hover, onPick: () => {} });
  window.__mm = { stage, state, byId };
  boxes = Engine.realBoxes(catalog);
  if (!byId[state.boxId] || !boxes.includes(byId[state.boxId])) state.boxId = 'tulip_double';
  bindChrome();
  go(state.step, true);
  $('#loading').classList.add('gone');
}

/* ================================================================== navigation */
function go(step) {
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
  renderTopBudget();
  renderStage();
  if (step === 'intro') renderIntro();
  if (step === 'suggest') renderSuggest();
  if (step === 'build') { renderBuild(); refreshEval(); }
  if (step === 'done') renderDone();
  window.scrollTo(0, 0);
  save();
}

function bindChrome() {
  $('#steps').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    go(b.dataset.step);
  });
  $('#stageTools').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.view) { state.view = b.dataset.view; save(); renderStage(); return; }
    b.classList.toggle('on');
    if (b.dataset.toggle === 'spin') stage.setAutoRotate(b.classList.contains('on'));
    if (b.dataset.toggle === 'dims') stage.setDims(b.classList.contains('on'));
  });
}

function hover(data, e) {
  const t = $('#tooltip');
  if (!data || state.step !== 'build' || state.view !== '3d') { t.hidden = true; return; }
  const it = byId[data.itemId];
  t.innerHTML = `${esc(it.name)}<small>${sizeLine(it)}</small>`;
  t.style.left = e.clientX + 'px'; t.style.top = e.clientY + 'px';
  t.hidden = false;
}

/* 3D: the box stands, the items stand next to it, like the catalog photos */
let lastBox3d = null;
function show3d(animate) {
  const box = byId[state.boxId];
  const items = state.items.map((id) => byId[id]);
  const gap = 2.2;
  const seen = {};
  let x = 0;
  const list = items.map((it) => {
    seen[it.id] = (seen[it.id] || 0) + 1;
    const w = Math.max(it.w, it.d);
    const p = { key: it.id + '#' + seen[it.id], id: it.id, x: x - w / 2, z: box.d / 2 - Math.max(it.w, it.d) / 2 + 4, rotY: 0, lying: false, fh: it.h };
    x -= w + gap;
    return p;
  });
  const rowW = box.w + (items.length ? gap * 2 : 0) + (-x);
  // the box sits to the right of the items (RTL: start side); centre the whole row
  const boxX = box.w / 2 + gap;
  const shift = (boxX + box.w / 2 + x) / 2;
  list.forEach((p) => (p.x -= shift));
  const newBox = lastBox3d !== box.id;
  if (newBox) { stage.cutaway = false; stage.setBox(box); lastBox3d = box.id; }
  stage.setRow(boxX - shift, rowW);
  stage.setItems(list, animate && !newBox);
  stage.frame('front', newBox || !animate);
}

function renderTopBudget() {
  $('#topBudget').innerHTML = state.step === 'intro' || state.step === 'done' ? '' :
    `<b>${ils(state.budget)}</b> למארז · <b>${Number(state.qty).toLocaleString('he-IL')}</b> מארזים`;
}

/* ================================================================== stage: real photos only */
function sameAsPackage() {
  const p = state.pkgId && byId[state.pkgId];
  if (!p || p.boxId !== state.boxId) return false;
  return p.items.slice().sort().join() === state.items.slice().sort().join();
}

function renderStage(animate = false) {
  const ph = $('#stagePhoto'), tools = $('#stageTools');
  const pkg = state.pkgId && byId[state.pkgId];
  const unchanged = sameAsPackage();
  if (state.step === 'intro' || state.step === 'done' || state.step === 'suggest') {
    ph.innerHTML = state.step === 'suggest' ? '' : `<img class="scene" src="img/pkg/00_cover_mailer_fun_begins.jpg" alt="מארז שי של טוליפ">`;
    ph.hidden = false; $('#stage3d').hidden = true; tools.hidden = true;
    $('#stageCaption').innerHTML = '';
    return;
  }
  tools.hidden = false;
  const photoBtn = tools.querySelector('[data-view="photo"]');
  photoBtn.disabled = !pkg;
  photoBtn.textContent = unchanged ? 'צילום מהקטלוג' : 'צילום המארז המקורי';
  if (state.view === 'photo' && !pkg) state.view = '3d';
  tools.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === state.view));
  tools.querySelectorAll('[data-toggle]').forEach((b) => (b.hidden = state.view !== '3d'));
  const box = byId[state.boxId];
  if (state.view === 'photo') {
    ph.innerHTML = `<img class="scene" src="img/pkg/${pkg.photo}.jpg" alt="${esc(pkg.name)}">`;
    ph.hidden = false; $('#stage3d').hidden = true; stage.setAutoRotate(false);
    $('#stageCaption').innerHTML = `<div class="cap"><h2>${esc(pkg.name)}</h2><div class="dimtag">${unchanged ? 'צילום אמיתי של המארז מהקטלוג' : 'הצילום של המארז המקורי, לפני השינויים שלכם'}</div></div>`;
    return;
  }
  ph.hidden = true; $('#stage3d').hidden = false;
  stage.resize();
  show3d(animate);
  $('#stageCaption').innerHTML = `<div class="cap"><h2>${unchanged && pkg ? esc(pkg.name) : 'המארז שלכם'}</h2>
    <div class="dimtag">${esc(box.name)} · ${fmt(box.w)} × ${fmt(box.d)} × ${fmt(box.h)} ס"מ · גררו כדי לסובב</div></div>`;
}

// keep every photo on the shelf: shrink the whole row when it is wider than the stage
function fitShelf() {
  const sh = $('.shelf'); if (!sh) return;
  const run = () => {
    sh.style.setProperty('--k', 1);
    const k = Math.min(1, sh.clientWidth / Math.max(1, sh.scrollWidth));
    sh.style.setProperty('--k', k.toFixed(3));
  };
  sh.querySelectorAll('img').forEach((im) => im.complete || im.addEventListener('load', run, { once: true }));
  requestAnimationFrame(run);
}
window.addEventListener('resize', () => fitShelf());

/* ================================================================== step 1: budget */
function renderIntro() {
  $('#panelStart').innerHTML = `
    <div class="panel-inner">
      <h1>מארזי שי לעסקים,<br>מהקטלוג של טוליפ.</h1>
      <p class="lede">כמה תרצו להוציא על כל מארז, וכמה מארזים צריך?</p>
      <div class="field">
        <div class="field-label"><label for="budgetIn">תקציב למארז אחד</label><span class="small muted">לפני מע"מ</span></div>
        <div class="bignum">₪<input id="budgetIn" type="number" inputmode="numeric" min="40" max="5000" step="5" value="${state.budget}" aria-label="תקציב למארז בשקלים"></div>
        <input id="budgetRange" type="range" min="60" max="300" step="5" value="${clamp(state.budget, 60, 300)}" aria-label="תקציב למארז">
        <div class="range-scale"><span>₪60</span><span>₪300</span></div>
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
      <p class="small muted" style="margin-top:22px">מציגים לכם את המארזים מקטלוג ראש השנה שמתאימים לתקציב. אפשר להחליף בהם פריטים, וצוות טוליפ מאשר בסוף.</p>
    </div>`;
  const bIn = $('#budgetIn'), bR = $('#budgetRange'), qIn = $('#qtyIn');
  const paint = () => bR.style.setProperty('--p', ((bR.value - 60) / 240 * 100) + '%');
  const setB = (v) => { state.budget = clamp(Math.round(+v || 0), 40, 5000); bIn.value = state.budget; bR.value = clamp(state.budget, 60, 300); paint(); save(); };
  const setQ = (v) => { state.qty = clamp(Math.round(+v || 0), Engine.MIN_QTY, 20000); qIn.value = state.qty; save(); };
  bR.oninput = () => setB(bR.value); bIn.onchange = () => setB(bIn.value);
  qIn.onchange = () => setQ(qIn.value);
  document.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => setQ(state.qty + +b.dataset.q)));
  $('#toSuggest').onclick = () => { setB(bIn.value); setQ(qIn.value); go('suggest'); };
  paint();
  $('#panelEnd').innerHTML = '';
}

/* ================================================================== step 2: real catalog boxes */
async function renderSuggest() {
  $('#panelStart').innerHTML = `
    <div class="panel-inner">
      <h2>בחרו מארז</h2>
      <p class="lede">אלה המארזים מהקטלוג שמתאימים לתקציב. בשלב הבא אפשר להחליף בהם פריטים.</p>
      <div class="facts">
        <div><b>${ils(state.budget)}</b>למארז, לפני מע"מ</div>
        <div><b>${Number(state.qty).toLocaleString('he-IL')}</b>מארזים</div>
      </div>
      <p style="margin-top:22px"><button class="link" id="backIntro">לשנות תקציב או כמות</button></p>
    </div>`;
  $('#backIntro').onclick = () => go('intro');
  const ov = $('#overlay');
  const key = state.budget + ':' + state.qty;
  if (!suggestions || suggestFor !== key) {
    ov.innerHTML = `<div class="overlay-head"><h2>מחפשים מארזים בתקציב…</h2></div>
      <div class="cards">${'<div class="card ghost-card"></div>'.repeat(4)}</div>`;
    try {
      suggestions = (await api('suggest', { budget: state.budget, qty: state.qty })).suggestions;
      suggestFor = key;
    } catch (e) {
      ov.innerHTML = `<div class="overlay-head"><h2>לא הצלחנו להציג מארזים כרגע.</h2></div><button class="btn ghost" id="retry">לנסות שוב</button>`;
      $('#retry').onclick = () => renderSuggest();
      return;
    }
  }
  if (state.step !== 'suggest') return;
  const cards = suggestions.map((s, i) => {
    const p = byId[s.packageId];
    return `<button class="card" data-i="${i}" style="animation-delay:${i * 60}ms">
      <img class="shot" src="img/pkg/${p.photo}.jpg" alt="" loading="lazy">
      <div class="body">
        <h3>${esc(p.name)}</h3>
        <div class="boxname">${esc(byId[p.boxId].name)} · ${esc(countLine(p.items))}</div>
        <div class="items">${esc(countNames(p.items))}</div>
      </div></button>`;
  }).join('');
  const none = !suggestions.length
    ? `<p class="lede">אין מארז מהקטלוג בתקציב הזה. <button class="link" id="raise">להגדיל תקציב</button>, או לבנות לבד.</p>` : '';
  ov.innerHTML = `
    <div class="overlay-head"><div><h2>${suggestions.length ? `${suggestions.length} מארזים בתקציב של ${ils(state.budget)}` : 'בונים מארז'}</h2></div></div>
    ${none}
    <div class="cards">${cards}
      <button class="card blank" id="blank">
        <div><div class="plus">+</div><h3>אני רוצה לבנות לבד</h3><p class="muted small">בוחרים קופסה, ואז ממלאים אותה.</p></div>
      </button>
    </div>`;
  ov.onclick = (e) => {
    if (e.target.id === 'raise') { go('intro'); return; }
    const c = e.target.closest('.card'); if (!c || c.classList.contains('ghost-card')) return;
    if (c.id === 'blank') { state.items = []; state.pkgId = null; state.boxOpen = true; state.view = '3d'; }
    else { const s = suggestions[+c.dataset.i]; state.pkgId = s.packageId; state.boxId = s.boxId; state.items = s.items.slice(); state.boxOpen = false; state.view = 'photo'; }
    lastBox3d = null;
    state.tab = 'wines'; state.sub = 'edit'; state.tried = false; quoteRes = null; evalRes = null;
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
  renderStage();
}

function boxExample(b) {
  const p = Engine.packagesOf(catalog, b.id);
  return p.length ? `כמו ${p.slice(0, 2).map((x) => x.name).join(', ')}` : '';
}

function renderCatalog() {
  const box = byId[state.boxId];
  const head = `
    <div class="boxbar">
      <img src="${photo(box)}" alt="">
      <div><small>הקופסה</small><b>${esc(box.name)}</b><span>${esc(boxExample(box))}</span></div>
      <button class="pick" id="boxToggle">${state.boxOpen ? 'סגירה' : 'החלפת קופסה'}</button>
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
      <div class="items-list">${itemRows()}</div>`;
  }
  $('#panelStart').innerHTML = `<div class="panel-inner catalog">${head}${body}</div>`;
  $('#panelStart').onclick = (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.id === 'boxToggle') { state.boxOpen = !state.boxOpen; save(); renderCatalog(); }
    if (t.dataset.tab) { state.tab = t.dataset.tab; save(); renderCatalog(); }
    if (t.dataset.filter) { state.filter = t.dataset.filter; save(); renderCatalog(); }
    if (t.dataset.add) add(t.dataset.add);
    if (t.dataset.swap) swap(t.dataset.swap, +t.dataset.idx);
    if (t.dataset.box) switchBox(t.dataset.box);
  };
}

function itemRows() {
  const kind = state.tab === 'wines' ? 'wine' : 'addon';
  const cand = Engine.candidates(catalog, state.boxId, state.items);
  const over = new Set(evalRes ? evalRes.overItems : []);
  const swaps = (evalRes && evalRes.swaps) || {};
  const counts = {}; state.items.forEach((id) => (counts[id] = (counts[id] || 0) + 1));
  let list = catalog.filter((i) => i.kind === kind);
  if (kind === 'wine') list = list.filter(FILTERS[state.filter][1]);
  // real photos first
  list.sort((a, b) => (photo(b) ? 1 : 0) - (photo(a) ? 1 : 0));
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
      note = `<div class="why">${esc(c && !c.ok ? c.why : 'אין מספיק תקציב לפריט הזה.')}</div>`;
    }
    const off = !canAdd && sw == null;
    return `<div class="item-row ${off ? 'off' : ''}">
      ${tileImg(it)}
      <div><div class="nm">${esc(it.name)}${counts[it.id] ? ` <span class="count">· ${counts[it.id] > 1 ? counts[it.id] + ' ' : ''}במארז</span>` : ''}</div>
        <div class="meta">${sizeLine(it)}</div>${note}</div>
      ${action}
    </div>`;
  }).join('');
}

function sizeLine(it) {
  const parts = [];
  if (it.ml) parts.push(`${it.ml} מ"ל`);
  else if (it.g) parts.push(`${it.g} גרם`);
  parts.push(it.w === it.d ? `גובה ${fmt(it.h)} ס"מ` : `${fmt(it.h)} × ${fmt(it.w)} × ${fmt(it.d)} ס"מ`);
  return parts.join(' · ');
}

function boxGrid() {
  const overBoxes = new Set(evalRes ? evalRes.overBoxes : []);
  const cards = boxes.map((b) => {
    const cur = b.id === state.boxId;
    const dropped = cur ? 0 : keepFitting(b.id).dropped;
    const tooMuch = !cur && overBoxes.has(b.id);
    let note = boxExample(b);
    if (tooMuch) note = 'חורג מהתקציב עם הפריטים שבחרתם';
    else if (dropped) note = dropped === 1 ? 'פריט אחד ייצא' : `${dropped} פריטים ייצאו`;
    return `<button class="boxcard ${cur ? 'current' : ''}" data-box="${b.id}" ${cur || tooMuch ? 'disabled' : ''}>
      <img src="${photo(b)}" alt="">
      <b>${esc(b.name)}</b>
      <span class="${tooMuch ? 'why' : ''}">${cur ? 'הקופסה הנוכחית' : esc(note)}</span>
    </button>`;
  }).join('');
  return `<p class="hint">כל הקופסאות כאן אמיתיות, מהקטלוג. מה שלא נכנס לקופסה החדשה ייצא, ואפשר לבטל.</p><div class="boxgrid">${cards}</div>`;
}

function keepFitting(boxId) {
  const box = byId[boxId], kept = [];
  state.items.forEach((id) => {
    const trial = kept.concat([id]).map((x) => byId[x]);
    if (Engine.canHold(catalog, box, trial)) kept.push(id);
  });
  return { kept, dropped: state.items.length - kept.length };
}

function restore(prev) {
  return () => { Object.assign(state, prev); changed(); };
}

function switchBox(boxId) {
  const prev = { boxId: state.boxId, items: state.items.slice() };
  const { kept, dropped } = keepFitting(boxId);
  state.boxId = boxId; state.items = kept; state.boxOpen = false;
  changed();
  toast(dropped ? `החלפנו ל${byId[boxId].name}. ${dropped === 1 ? 'פריט אחד יצא' : dropped + ' פריטים יצאו'}.` : `החלפנו ל${byId[boxId].name}.`, restore(prev));
}

function add(id) {
  const next = state.items.concat([id]);
  const f = Engine.fit(catalog, byId[state.boxId], next.map((x) => byId[x]));
  if (!f.ok) { toast(f.reason); return; }
  state.items = next;
  changed();
}

function swap(id, idx) {
  const prev = { items: state.items.slice() };
  const out = state.items[idx];
  state.items[idx] = id;
  changed();
  toast(`החלפנו את ${byId[out].name} ב${byId[id].name}.`, restore(prev));
}

function removeAt(idx) {
  const prev = { items: state.items.slice() };
  const id = state.items[idx];
  state.items.splice(idx, 1);
  changed();
  toast(`הוצאנו את ${byId[id].name}.`, restore(prev));
}

function changed() {
  quoteRes = null;
  if (!sameAsPackage()) state.view = '3d';
  save();
  renderCatalog();
  if (state.sub === 'form') renderForm(); else renderSummary();
  renderStage(true);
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
  const out = Engine.check(catalog, box, state.items.map((id) => byId[id]), { complete: true }).problems.slice();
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
    <div class="inbox-row">${tileImg(byId[id], 'mini')}
      <div class="nm">${esc(byId[id].name)}<small>${sizeLine(byId[id])}</small></div>
      <button class="x" data-rm="${i}" aria-label="הוצאת ${esc(byId[id].name)}">×</button>
    </div>`).join('');
  const probs = state.tried ? problemsNow() : [];
  const pkg = state.pkgId && byId[state.pkgId];
  $('#panelEnd').innerHTML = `
    <div class="panel-inner">
      <h3>${pkg && sameAsPackage() ? esc(pkg.name) : 'המארז שלכם'}</h3>
      <p class="small muted" style="margin:4px 0 0">${esc(box.name)}${pkg && !sameAsPackage() ? ` · התחלתם מ־${esc(pkg.name)}` : ''}</p>
      ${budgetBlock()}
      <div id="meters"></div>
      ${state.items.length ? `<div class="inbox">${rows}</div>` : '<div class="empty">הוסיפו פריטים מהרשימה.</div>'}
      ${probs.length ? `<div class="problems" id="probs">${probs.map((p) => `<div>${esc(p)}</div>`).join('')}</div>` : ''}
      <div class="primary-wrap"><button class="btn wide primary" id="toForm">המארז מוכן, לפרטים ושליחה <span class="arrow">←</span></button></div>
      <p class="center"><button class="link" id="toSug">חזרה למארזים</button></p>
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
  const pct = evalRes ? evalRes.budgetPct : 0;
  const [words, cls] = evalRes ? budgetWords(pct) : ['בודקים…', 'room'];
  el.innerHTML = `
    <div class="meter budget ${cls}"><div class="meter-top"><span>תקציב</span><b>${words}</b></div>
      <div class="bar ${evalPending ? 'pending' : ''}"><i style="width:${Math.min(100, pct)}%"></i></div></div>`;
}

/* ---- form (end of step 3) ---- */
async function renderForm() {
  const c = state.contact || {};
  const f = (name, label, attrs = '') => `<label>${label}<input class="input" name="${name}" value="${esc(c[name])}" ${attrs}><span class="err" data-err="${name}"></span></label>`;
  $('#panelEnd').innerHTML = `
    <div class="panel-inner">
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
  const pkg = state.pkgId && byId[state.pkgId];
  if (pkg) contact.note = `[התחיל מ־${pkg.name}${sameAsPackage() ? ', בלי שינוי' : ', עם שינויים'}] ` + (contact.note || '');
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
    Object.assign(state, { visited: ['intro'], items: [], pkgId: null, sub: 'edit', tried: false, label: '' });
    quoteRes = null; suggestions = null; go('intro');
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
