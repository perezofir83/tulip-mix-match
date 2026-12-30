import { Stage } from './scene.js';
import { setLabels } from './models.js';
import { api } from './api.js';
import { waLink, mailLink } from './contact.js';

const Engine = window.Engine;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ils = (n) => '₪' + Math.round(n).toLocaleString('he-IL');
const net = (n) => ils(n) + ' + מע"מ'; // every price and budget says it (Elinor, 29 Dec 2026)
const fmt = (n) => Math.round(n * 10) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const STEPS = ['intro', 'suggest', 'build', 'done'];
const STORE = 'tulip-mm-v4';

let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { /* blocked or broken storage: start fresh */ }
const state = Object.assign({
  step: 'intro', sub: 'edit', budget: 150, qty: 50, boxId: 'tulip_double', items: [], pkgId: null, label: '',
  tab: 'wines', filter: 'all', visited: ['intro'], contact: {}, tried: false, view: '3d',
}, saved);
if (state.step === 'done' || !STEPS.includes(state.step)) state.step = 'intro';

let catalog = [], byId = {}, boxes = [], stage = null;
let evalRes = null, evalPending = false, evalSeq = 0;
let suggestions = null, built = [], suggestFor = '';
let quoteRes = null, quoteKey = ''; // a price is shown only for the exact box it was made for
let editingBudget = false, wantForm = false;
let fitBudget = false;            // a box opened from the home page came without a budget: raise the budget to it once
const boxKey = () => JSON.stringify([state.budget, state.qty, state.boxId, state.items]);

const save = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* private mode */ } };

// Links into the builder:
//   #box=<boxId>:<item>,<item>…  from an AI agent: opens that box in the editor
//   #pkg=<package id>            from the home page: opens that catalog box in the editor
//   #budget=<n>&qty=<n>          opens the boxes in that budget
//   #own=1&budget=<n>&qty=<n>    from "build it myself" on the home page: opens an empty box, no offers first
function openLink() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (!['box', 'pkg', 'budget', 'qty', 'own'].some((k) => h.has(k))) return false;
  const budget = Number(h.get('budget')), qty = Number(h.get('qty')), pkg = byId[h.get('pkg')];
  if (budget) state.budget = clamp(Math.round(budget), 40, 5000);
  if (qty) state.qty = clamp(Math.round(qty), Engine.MIN_QTY, 20000);
  const open = (o) => Object.assign(state, { step: 'build', sub: 'edit', view: '3d', tried: false, tab: 'wines', filter: 'all', visited: ['intro', 'suggest', 'build'] }, o);
  if (pkg && pkg.kind === 'package' && !pkg.paused) {
    open({ pkgId: pkg.id, boxId: pkg.boxId, items: pkg.items.slice() });
    fitBudget = !budget;
  } else if (h.has('own')) {
    open({ boxId: 'tulip_double', items: [], pkgId: null, tab: 'boxes' });
  } else if (h.has('box')) {
    const [boxId, list] = h.get('box').split(':');
    const items = (list || '').split(',').filter((id) => byId[id] && byId[id].kind !== 'box' && !byId[id].paused);
    if (boxes.includes(byId[boxId]) && items.length) open({ boxId, items, pkgId: null });
  } else Object.assign(state, { step: 'suggest', visited: ['intro', 'suggest'] });
  history.replaceState(null, '', location.pathname + location.search);
  evalRes = null;
  save();
  return true;
}

/* ================================================================== product pictures: real photos (tools/make_photos.py). The boxes are renders (dev/shots.html) */
const src = (id) => `img/${byId[id].kind === 'box' ? 'shot' : 'photo'}/${id}.jpg`;
const pic = (it) => `<img src="${src(it.id)}" alt="" loading="lazy" width="360" height="450">`;

/* ================================================================== boot */
async function boot() {
  [catalog] = await Promise.all([
    fetch('data/catalog.json').then((r) => r.json()),
    fetch('data/labels.json').then((r) => r.json()).then(setLabels),
    Promise.race([document.fonts.load('700 40px "Tulip Narrow"', 'טוליפ'), new Promise((r) => setTimeout(r, 1500))]),
  ]);
  byId = Engine.byId(catalog);
  boxes = Engine.realBoxes(catalog);
  state.items = state.items.filter((id) => byId[id] && !byId[id].paused);
  openLink();
  if (!byId[state.boxId] || !boxes.includes(byId[state.boxId])) state.boxId = 'tulip_double';
  bindChrome();
  go(state.step);
  $('#loading').classList.add('gone');
}
window.addEventListener('hashchange', () => { if (openLink()) go(state.step); });

// The studio starts on first use, so the first page opens fast.
function getStage() {
  if (stage !== null) return stage;
  try {
    stage = new Stage($('#stage3d'), { byId, onHover: hover, onPick: pick, onLost: lost3d, onTurn: (t) => { $('[data-act="front"]').hidden = !t || state.view !== '3d'; } });
    window.__mm = { stage, state, byId };
  } catch (e) { console.error(e); stage = false; }
  return stage;
}

// The graphics memory is gone and did not come back: show the catalog photo instead.
function lost3d() { stage = false; $('#stage3d').innerHTML = ''; renderStage(); }

/* ================================================================== navigation */
function go(step) {
  state.step = step; ideas = null;
  if (!state.visited.includes(step)) state.visited.push(step);
  $('#layout').dataset.step = document.body.dataset.step = step;
  document.querySelectorAll('#steps button').forEach((b) => {
    const s = b.dataset.step;
    b.classList.toggle('on', s === step);
    if (s === step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    b.disabled = !state.visited.includes(s) || step === 'done';
  });
  closePop(); $('#toast').hidden = true; wantForm = false; editingBudget = false;
  renderTopBudget();
  if (step === 'intro') renderIntro();
  if (step === 'suggest') renderSuggest();
  if (step === 'build') { renderBuild(); refreshEval(); }
  if (step === 'done') renderDone();
  window.scrollTo(0, 0); $('#page').scrollTop = 0;
  save();
}

function bindChrome() {
  $('#steps').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    go(b.dataset.step);
  });
  $('#stageTools').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.view) { state.view = b.dataset.view; save(); renderStage(); }
    if (b.dataset.act === 'front') stage.frame();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });
}

function hover(data, e) {
  const t = $('#tooltip');
  if (!data || !$('#pop').hidden) { t.hidden = true; return; }
  t.textContent = byId[data.itemId].name;
  t.style.left = e.clientX + 'px'; t.style.top = e.clientY + 'px';
  t.hidden = false;
}

// A click on a product in the picture: what is it, and take it out.
function pick(data, e) {
  if (!data || state.sub === 'form') { closePop(); return; }
  const it = byId[data.itemId], p = $('#pop');
  $('#tooltip').hidden = true;
  p.innerHTML = `<b>${esc(it.name)}</b><small>${sizeLine(it)}</small><button class="btn dark">להוציא מהמארז</button><button class="link">סגירה</button>`;
  p.hidden = false;
  p.style.left = clamp(e.clientX - 115, 12, innerWidth - 242) + 'px';
  p.style.top = clamp(e.clientY + 14, 12, innerHeight - 160) + 'px';
  const [out, close] = p.querySelectorAll('button');
  out.onclick = () => { closePop(); const n = +data.key.split('#')[1]; let k = 0; removeAt(state.items.findIndex((id) => id === it.id && ++k === n)); };
  close.onclick = closePop;
  out.focus({ preventScroll: true });
}
function closePop() { $('#pop').hidden = true; }

const keyed = () => { const seen = {}; return state.items.map((id) => ({ id, key: id + '#' + (seen[id] = (seen[id] || 0) + 1) })); };
let showing = 0;
async function show3d(animate) {
  const st = getStage(); if (!st) return;
  const n = ++showing, slow = setTimeout(() => { if (n === showing) $('#busy').hidden = false; }, 250);
  try { st.resize(); await st.show(byId[state.boxId], keyed(), animate); }
  catch (e) { console.error(e); if (n === showing) toast('ההדמיה לא נטענה. המארז עצמו נשמר.'); }
  clearTimeout(slow); if (n === showing) $('#busy').hidden = true;
}

function renderTopBudget() {
  $('#topBudget').innerHTML = state.step === 'intro' || state.step === 'done' ? '' :
    `<b>${net(state.budget)}</b> למארז · <b>${Number(state.qty).toLocaleString('he-IL')}</b> מארזים`;
}

/* ================================================================== stage: real photos only */
function sameAsPackage() {
  const p = state.pkgId && byId[state.pkgId];
  if (!p || p.boxId !== state.boxId) return false;
  return p.items.slice().sort().join() === state.items.slice().sort().join();
}

function renderStage(animate = false) {
  if (state.step !== 'build') return;
  const pkg = state.pkgId && byId[state.pkgId], same = sameAsPackage();
  const flat = !getStage(); // no 3D on this device: the catalog photo, or a picture of each chosen product
  if (flat && pkg && same) state.view = 'photo';
  if (state.view === 'photo' && (!pkg || (pkg.render && !flat))) state.view = '3d';
  const ph = state.view === 'photo';
  $('[data-view="photo"]').hidden = ph || !pkg || pkg.render; // render = no photo of this box yet
  $('[data-view="photo"]').textContent = same ? 'צילום מהקטלוג' : 'צילום המארז המקורי';
  $('[data-view="3d"]').hidden = !ph || !stage;
  if (ph) $('[data-act="front"]').hidden = true;
  $('#stagePhoto').hidden = !ph && !flat; $('#stage3d').hidden = ph || flat;
  $('#stagePhoto').innerHTML = ph ? `<img src="img/pkg/${pkg.photo}.jpg" alt="${esc(pkg.name)}">` : flat ? `<div class="flat">${[state.boxId, ...state.items].map((id) => `<img src="${src(id)}" alt="${esc(byId[id].name)}">`).join('')}</div>` : '';
  $('#stageCaption').innerHTML = `<h2>${pkg && same ? esc(pkg.name) : ph ? `${esc(pkg.name)}, המארז המקורי` : 'המארז שלכם'}</h2>${ph ? '' : `<p>${stage ? 'גררו כדי לסובב. לחיצה על מוצר מוציאה אותו.' : 'אלה המוצרים שבחרתם.'}</p>`}`;
  $('#stage3d').setAttribute('role', 'img');
  $('#stage3d').setAttribute('aria-label', `${byId[state.boxId].name}: ${countNames(state.items) || 'ריק'}`);
  if (!ph && !flat) show3d(animate);
}

/* ================================================================== step 1: budget */
function renderIntro() {
  $('#page').innerHTML = `<div class="start"><form id="startForm" novalidate>
      <h1>בונים מארז שי לעסק</h1>
      <p>בוחרים מארז של טוליפ, מחליפים בו מוצרים ורואים אותו מיד.</p>
      <div class="asks">
        <div class="ask"><label for="budgetIn">תקציב למארז, ₪ + מע"מ</label>
          <div class="count"><button type="button" data-b="10" aria-label="להעלות את התקציב ב־10 שקלים">+</button><input id="budgetIn" type="number" inputmode="numeric" min="40" max="5000" value="${state.budget}"><button type="button" data-b="-10" aria-label="להוריד את התקציב ב־10 שקלים">−</button></div>
          <small>כל המחירים באתר הם לפני מע"מ</small></div>
        <div class="ask"><label for="qtyIn">כמה מארזים</label>
          <div class="count"><button type="button" data-q="10" aria-label="עוד 10 מארזים">+</button><input id="qtyIn" type="number" inputmode="numeric" min="${Engine.MIN_QTY}" max="20000" value="${state.qty}"><button type="button" data-q="-10" aria-label="פחות 10 מארזים">−</button></div>
          <small>לפחות ${Engine.MIN_QTY}</small></div>
      </div>
      <div class="start-acts"><button class="btn" type="submit">להראות לי מארזים</button><button class="btn dark" type="button" id="own">להרכיב לבד מאפס</button></div>
    </form></div>`;
  const bIn = $('#budgetIn'), qIn = $('#qtyIn');
  const size = (el) => (el.style.width = Math.max(3.1, el.value.length + 0.3) + 'ch');
  const setB = (v) => { state.budget = clamp(Math.round(+v || 0), 40, 5000); bIn.value = state.budget; size(bIn); save(); };
  const setQ = (v) => { state.qty = clamp(Math.round(+v || 0), Engine.MIN_QTY, 20000); qIn.value = state.qty; size(qIn); save(); };
  bIn.onchange = () => setB(bIn.value); qIn.onchange = () => setQ(qIn.value);
  document.querySelectorAll('[data-b]').forEach((b) => (b.onclick = () => setB(+bIn.value + +b.dataset.b)));
  document.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => setQ(+qIn.value + +b.dataset.q)));
  $('#startForm').onsubmit = (e) => { e.preventDefault(); setB(bIn.value); setQ(qIn.value); go('suggest'); };
  $('#own').onclick = () => {
    setB(bIn.value); setQ(qIn.value);
    if (!state.visited.includes('suggest')) state.visited.push('suggest');
    Object.assign(state, { boxId: 'tulip_double', items: [], pkgId: null, tab: 'boxes', filter: 'all', sub: 'edit', tried: false, view: '3d' });
    evalRes = null; go('build');
  };
  size(bIn); size(qIn);
}

/* ================================================================== step 2: real catalog boxes */
async function renderSuggest() {
  const pg = $('#page'), key = state.budget + ':' + state.qty;
  const own = `<div class="own"><div><h3>להרכיב מארז מאפס</h3><p>מתחילים מקופסה ריקה ובוחרים כל מוצר.</p></div><div class="own-acts"><button class="btn" id="surprise">להציע לי מארז</button><button class="btn dark" id="blank">להתחיל מקופסה ריקה</button></div></div>`;
  if (!suggestions || suggestFor !== key) {
    pg.innerHTML = `<div class="choose"><div class="choose-head"><h2>מחפשים מארזים…</h2></div><div class="cards">${'<div class="card"><div class="wait"></div></div>'.repeat(3)}</div></div>`;
    try {
      const [a, b] = await Promise.all([api('suggest', { budget: state.budget, qty: state.qty }),
        api('complete', { budget: state.budget, qty: state.qty, boxId: 'tulip_double', items: [], count: 6 })]);
      const got = a.suggestions;
      if (key !== state.budget + ':' + state.qty) return;
      if (got.some((s) => !byId[s.packageId])) throw new Error('The price engine is older than this page. Deploy apps_script/Code.gs.');
      const known = got.map((s) => Engine.choiceKey(s.boxId, s.items.map((id) => byId[id])));
      built = b.options.filter((o) => !known.includes(o.key)).slice(0, Math.max(3, 6 - got.length));
      if (got.length) built = built.filter((o) => o.range === 'in');
      suggestions = got; suggestFor = key;
    } catch (e) {
      if (state.step !== 'suggest') return;
      pg.innerHTML = `<div class="choose"><div class="choose-head"><h2>המארזים לא נטענו</h2></div><p>בדקו את החיבור לאינטרנט ונסו שוב.</p><button class="btn" id="retry">לנסות שוב</button></div>`;
      $('#retry').onclick = () => renderSuggest();
      return;
    }
  }
  if (state.step !== 'suggest') return;
  const n = suggestions.length + built.length, near = !suggestions.length && built.length && built[0].range !== 'in';
  pg.innerHTML = `<div class="choose">
    <div class="choose-head"><h2>${near ? 'המארזים הכי קרובים לתקציב' : n ? `${n === 1 ? 'מארז אחד' : n + ' מארזים'} סביב ${ils(state.budget)}` : `אין מארז סביב ${ils(state.budget)}`}</h2>
      <button class="link" id="backIntro">לשנות תקציב או כמות</button>${n && !near ? `<p>המחיר של כל מארז: ${ils(Math.max(0, state.budget - Engine.SLACK))} עד ${net(state.budget + Engine.SLACK)}.</p>` : ''}</div>
    <div class="cards">${suggestions.map((s, i) => { const p = byId[s.packageId]; return `<button class="card" data-i="${i}">
      <img src="img/pkg/${p.photo}.jpg" alt="" ${i > 2 ? 'loading="lazy"' : ''}>${p.render ? '<span class="sim">הדמיה</span>' : ''}<h3>${esc(p.name)}</h3><p>${esc(countNames(p.items))}</p></button>`; }).join('')}${built.map((o, i) => `<button class="card" data-b="${i}">
      <span class="lineup${o.items.length > 3 ? ' two' : ''}" style="--n:${o.items.length > 3 ? Math.ceil(o.items.length / 2) : o.items.length}">${o.items.map((id) => `<img src="${src(id)}" alt="">`).join('')}</span><h3>הרכבנו לתקציב שלכם</h3><p>${esc(countNames(o.items))} · ${esc(byId[o.boxId].name)}</p></button>`).join('')}</div>
    ${own}</div>`;
  $('#backIntro').onclick = () => go('intro');
  const start = (o) => {
    Object.assign(state, { tab: 'wines', filter: 'all', sub: 'edit', tried: false, view: '3d' }, o);
    evalRes = null; go('build');
  };
  $('#surprise').onclick = () => { start({ items: [], pkgId: null }); loadIdeas(); };
  $('#blank').onclick = () => start({ items: [], pkgId: null, tab: 'boxes' });
  pg.querySelectorAll('.card[data-b]').forEach((c) => (c.onclick = () => { const o = built[+c.dataset.b]; start({ pkgId: null, boxId: o.boxId, items: o.items.slice() }); }));
  pg.querySelectorAll('[data-i]').forEach((c) => (c.onclick = () => { const s = suggestions[+c.dataset.i]; start({ pkgId: s.packageId, boxId: s.boxId, items: s.items.slice() }); }));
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

let trayKey = '';
function renderCatalog() {
  const tab = state.tab, el = $('#panelStart'), key = tab + state.filter, old = el.querySelector('.shelf'), at = old && trayKey === key ? old.scrollLeft : 0;
  const focus = el.contains(document.activeElement) ? document.activeElement.dataset : null;
  const fsel = focus && ['id', 'tab', 'filter', 'box', 'series'].filter((k) => focus[k]).map((k) => `[data-${k}="${focus[k]}"]`)[0];
  el.innerHTML = `<div class="tray-head">
      <div class="tabs">${[['boxes', 'קופסאות'], ['wines', 'יינות'], ['addons', 'מוצרים נלווים']].map(([k, t]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}" aria-pressed="${tab === k}">${t}</button>`).join('')}</div>
      ${tab === 'wines' ? `<div class="filters">${Object.entries(FILTERS).map(([k, [t]]) => `<button data-filter="${k}" class="${state.filter === k ? 'on' : ''}" aria-pressed="${state.filter === k}">${t}</button>`).join('')}</div>` : ''}
    </div>
    <div class="shelf">${tab === 'boxes' ? boxTiles() : itemTiles()}</div>`;
  const sh = el.querySelector('.shelf'); sh.scrollLeft = at; trayKey = key;
  if (fsel) { const b = el.querySelector(fsel); if (b) b.focus({ preventScroll: true }); }
  el.onclick = (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.tab) { state.tab = t.dataset.tab; save(); renderCatalog(); renderRoom(); }
    if (t.dataset.filter) { state.filter = t.dataset.filter; save(); renderCatalog(); }
    if (t.dataset.box) switchBox(t.dataset.box);
    if (t.dataset.series) askWine(t.dataset.series, t);
    else if (t.dataset.id) want(t.dataset.id, t);
  };
}

// What a click on this product does: add it, or ask (a bigger box, or what goes out). It never replaces a product by itself.
function wayIn(id) {
  const box = byId[state.boxId], now = state.items.map((x) => byId[x]), stop = Engine.blocking(box, now.concat([byId[id]]));
  if (!stop.length && Engine.fit(catalog, box, now.concat([byId[id]])).ok) return { add: true };
  const grow = growFor(id), out = Engine.swapChoices(catalog, box, now, byId[id]);
  return { grow, out, why: grow || out.length ? '' : stop[0] || Engine.fit(catalog, box, now.concat([byId[id]])).reason };
}
function itemTiles() {
  const kind = state.tab === 'wines' ? 'wine' : 'addon', over = new Set(evalRes ? evalRes.overItems : []);
  const counts = {}; state.items.forEach((id) => (counts[id] = (counts[id] || 0) + 1));
  const list = catalog.filter((i) => i.kind === kind && !i.paused && (kind !== 'wine' || FILTERS[state.filter][1](i))).map((it, i) => ({ it, i, way: wayIn(it.id), n: counts[it.id] || 0 }));
  list.sort((a, b) => !!a.way.why - !!b.way.why || a.i - b.i); // what the customer can use now comes first
  const seen = new Set();
  return list.map(({ it, way, n }) => {
    const s = it.series;
    if (!s) return tile(`data-id="${it.id}"`, it, it.name, way, n, sizeLine(it), over.has(it.id));
    if (seen.has(s)) return '';
    seen.add(s); // one tile for each wine series: a click opens the list of its wines
    const group = list.filter((x) => x.it.series === s), best = group.find((x) => x.way.add) || group.find((x) => !x.way.why) || group[0];
    return tile(`data-series="${s}"`, best.it, it.seriesName, best.way, group.reduce((k, x) => k + x.n, 0), inSeries(s).map((w) => w.short).join(', '), group.every((x) => over.has(x.it.id)));
  }).join('');
}
function tile(data, it, name, way, n, meta, over) {
  const note = way.why || (way.add ? (over ? 'מעל התקציב שבחרתם' : meta) : way.grow ? (byId[way.grow].brand === byId[state.boxId].brand ? 'בקופסה גדולה יותר' : `ב${byId[way.grow].name}`) : 'במקום מוצר אחר');
  return `<button class="tile" ${data} ${way.why ? 'disabled' : ''}>
      <span class="pic">${pic(it)}${n ? `<span class="in">${n > 1 ? n + ' ' : ''}במארז</span>` : ''}${way.why ? '' : `<span class="act">${way.add || way.grow ? 'להוסיף' : 'להחליף'}</span>`}</span>
      <span class="nm">${esc(name)}</span><span class="meta">${esc(note)}</span></button>`;
}
const inSeries = (s) => catalog.filter((w) => w.series === s && !w.paused);

function openPop(html, tile) {
  const p = $('#pop'), t = tile.getBoundingClientRect();
  p.innerHTML = html + '<button class="link" data-close="1">סגירה</button>'; p.hidden = false;
  p.style.left = clamp(t.left + t.width / 2 - p.offsetWidth / 2, 12, innerWidth - p.offsetWidth - 12) + 'px';
  p.style.top = clamp(t.top - p.offsetHeight + 40, 12, innerHeight - p.offsetHeight - 12) + 'px';
  p.querySelector('[data-close]').onclick = closePop;
  p.querySelector('button').focus({ preventScroll: true });
  return p;
}
function askWine(s, tile) {
  const all = inSeries(s);
  const p = openPop(`<b>${esc(all[0].seriesName)}</b><small>איזה יין להוסיף?</small><div class="picks">${all.map((w) => { const way = wayIn(w.id); return `<button data-wine="${w.id}" ${way.why ? 'disabled' : ''}>${pic(w)}<span>${esc(w.short)}</span></button>`; }).join('')}</div>`, tile);
  p.querySelectorAll('[data-wine]').forEach((b) => (b.onclick = () => { closePop(); want(b.dataset.wine, tile); }));
}
function want(id, tile) {
  const way = wayIn(id), now = state.items;
  if (way.add) { add(id); return; }
  if (way.why) { toast(way.why); return; }
  const p = openPop(`<b>${esc(byId[id].name)}</b><small>${esc(Engine.blocking(byId[state.boxId], now.map((x) => byId[x]).concat([byId[id]]))[0] || Engine.fit(catalog, byId[state.boxId], now.concat([id]).map((x) => byId[x])).reason)}</small>
    ${way.grow ? `<button class="btn" data-grow="1">להוסיף ולעבור ל${esc(byId[way.grow].name)}</button>` : ''}
    ${way.out.length ? `<small class="or">${way.grow ? 'או להוציא מוצר אחד במקומו:' : 'מה להוציא במקומו?'}</small>${way.out.map((i) => `<button class="btn dark" data-out="${i}">${esc(byId[now[i]].name)}</button>`).join('')}` : ''}`, tile);
  if (way.grow) p.querySelector('[data-grow]').onclick = () => { closePop(); grow(id, way.grow); };
  p.querySelectorAll('[data-out]').forEach((b) => (b.onclick = () => { closePop(); swap(id, +b.dataset.out); }));
}
// The other wines of the same series, at the same price: one click changes the bottle.
function seriesRow(id, i) {
  const it = byId[id]; if (!it.series) return '';
  return `<div class="series" role="group" aria-label="${esc(it.seriesName)}: בחירת יין">${inSeries(it.series).map((w) => `<button data-to="${w.id}" data-at="${i}" class="${w.id === id ? 'on' : ''}" aria-pressed="${w.id === id}">${esc(w.short)}</button>`).join('')}</div>
    <select class="series-pick" data-at="${i}" aria-label="${esc(it.seriesName)}: בחירת יין">${inSeries(it.series).map((w) => `<option value="${w.id}" ${w.id === id ? 'selected' : ''}>${esc(w.short)}</option>`).join('')}</select>`; // on a phone
}

function boxTiles() {
  const overBoxes = new Set(evalRes ? evalRes.overBoxes : []);
  return boxes.map((b) => {
    const cur = b.id === state.boxId, out = cur ? 0 : keepFitting(b.id).dropped, much = !cur && overBoxes.has(b.id) ? ' · מעל התקציב' : '';
    const note = cur ? `הקופסה שלכם${b.about ? ' · ' + b.about : ''}` : out === 1 ? 'מוצר אחד ייצא' : out ? `${out} מוצרים ייצאו` : boxSize(b);
    return `<button class="tile box ${cur ? 'current' : ''}" data-box="${b.id}" ${cur ? 'disabled' : ''}><span class="pic">${pic(b)}${cur ? '' : '<span class="act">לבחור</span>'}</span><span class="nm">${esc(b.name)}</span><span class="meta">${esc(note + much)}</span></button>`;
  }).join('');
}
const boxSize = (b) => `${b.about ? b.about + ' · ' : ''}${fmt(b.w)} × ${fmt(b.d)} × ${fmt(b.h)} ס"מ`;

function sizeLine(it) {
  const parts = [];
  if (it.ml) parts.push(`${it.ml} מ"ל`);
  else if (it.g) parts.push(`${it.g} גרם`);
  parts.push(it.w === it.d ? `גובה ${fmt(it.h)} ס"מ` : `${fmt(it.h)} × ${fmt(it.w)} × ${fmt(it.d)} ס"מ`);
  return parts.join(' · ');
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
  state.boxId = boxId; state.items = kept;
  changed();
  if (!prev.items.length) { $('#toast').hidden = true; return; } // an empty box: nothing to lose, so no message (Ofir, 30 Dec 2026)
  toast(dropped ? `החלפנו ל${byId[boxId].name}. ${dropped === 1 ? 'פריט אחד יצא' : dropped + ' פריטים יצאו'}.` : `החלפנו ל${byId[boxId].name}.`, restore(prev));
}

function add(id) {
  const prev = { items: state.items.slice() }, next = state.items.concat([id]);
  const f = Engine.fit(catalog, byId[state.boxId], next.map((x) => byId[x]));
  if (!f.ok) { toast(f.reason); return; }
  state.items = next;
  changed();
  toast(`הוספנו את ${byId[id].name}.`, restore(prev));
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

function changed(keepIdeas) {
  if (!keepIdeas) ideas = null;
  wantForm = false; evalPending = true;
  state.view = '3d'; closePop();
  save();
  renderCatalog();
  if (state.sub === 'form') state.sub = 'edit';
  renderSummary();
  renderStage(true);
  refreshEval();
}

/* ---- finish the box for me: three ready ways, and "more ideas" for other ones ---- */
let ideas = null; // { base: the box before the first idea, list, on: the chosen idea, seen: keys, busy, fail }
async function loadIdeas() {
  const me = ideas = ideas || { base: { boxId: state.boxId, items: state.items.slice() }, seen: [], on: -1, list: [] };
  me.busy = true; me.fail = ''; renderIdeas();
  const ask = () => api('complete', { budget: state.budget, qty: state.qty, ...me.base, skip: me.seen });
  try {
    let got = (await ask()).options;
    if (!got.length && me.seen.length) { me.seen = []; got = (await ask()).options; } // all were shown: start again
    if (ideas !== me) return; // the customer changed the box while we waited
    me.list = got; me.on = -1; me.seen = me.seen.concat(got.map((o) => o.key)).slice(-60);
    if (!got.length) me.fail = 'אין מארז שלם בתקציב הזה. אפשר להגדיל את התקציב.';
  } catch (e) { if (ideas !== me) return; me.fail = 'לא הצלחנו למצוא רעיונות. נסו שוב.'; }
  me.busy = false; renderIdeas();
}
function take(o, on) {
  Object.assign(state, { boxId: o.boxId, items: o.items.slice() });
  ideas.on = on; changed(true);
}
const minus = (a, b) => { const left = b.slice(); return a.filter((id) => { const i = left.indexOf(id); if (i < 0) return true; left.splice(i, 1); return false; }); };
function ideaCard(o, i) {
  const base = ideas.base, plus = minus(o.items, base.items), out = minus(base.items, o.items);
  const names = (ids) => esc(countNames(ids).replace(/ · /g, ', '));
  return `<button class="idea ${ideas.on === i ? 'on' : ''}" data-idea="${i}" aria-pressed="${ideas.on === i}">
      <span class="strip">${[...new Set(o.items)].map((id) => `<img src="${src(id)}" alt="">`).join('')}</span>
      <span>${base.items.length ? '<b>להוסיף:</b> ' : ''}${names(plus)}</span>
      ${out.length ? `<span><b>להוציא:</b> ${names(out)}</span>` : ''}
      <small>${o.boxId !== base.boxId ? `${esc(byId[o.boxId].name)} · ` : ''}${budgetWords(o)[0]}</small></button>`;
}
function renderIdeas() {
  const el = $('#ideas'); if (!el) return;
  if ($('#room')) $('#room').hidden = !!ideas || !$('#room').innerHTML;
  const focus = el.contains(document.activeElement) && document.activeElement.dataset;
  el.innerHTML = !ideas ? `<button class="btn line wide" data-ideas="open">${state.items.length ? 'להשלים לי את המארז' : 'להציע לי מארז'}</button>`
    : `<div class="ideas-top"><b>${ideas.base.items.length ? 'רעיונות להשלמה' : 'רעיונות למארז'}</b><button class="link" data-ideas="close">סגירה</button></div>
      ${ideas.fail ? `<p>${esc(ideas.fail)}</p>` : `<div class="idea-list ${ideas.busy ? 'wait' : ''}">${ideas.list.map(ideaCard).join('') || '<p>מחפשים…</p>'}</div>`}
      <button class="btn line wide" data-ideas="more" ${ideas.busy ? 'disabled' : ''}>${ideas.fail ? 'לנסות שוב' : 'רעיונות אחרים'}</button>
      ${ideas.on >= 0 ? '<button class="link" data-ideas="back">לחזור למארז שלי</button>' : ''}`;
  if (focus) { const b = el.querySelector(focus.idea != null ? `[data-idea="${focus.idea}"]` : `[data-ideas="${focus.ideas === 'open' ? 'more' : focus.ideas}"]`) || el.querySelector('button'); if (b) b.focus({ preventScroll: true }); }
}
function ideaClick(b) {
  if (b.dataset.idea != null) { take(ideas.list[+b.dataset.idea], +b.dataset.idea); return true; }
  const act = b.dataset.ideas;
  if (act === 'open' || act === 'more') loadIdeas();
  if (act === 'close') { ideas = null; renderIdeas(); }
  if (act === 'back') take(ideas.base, -1);
  return !!act;
}

/* ---- the box is full ---- */
const COMPANION = { tonic: ['gin'], crusher: ['gin', 'tonic'], tea_spoon: ['jar_tea'] }; // useful only next to these
// The smallest other box that holds everything and this product too. A box of the same winery comes first.
function growFor(id) {
  if (!state.items.length && byId[id].brand === byId[state.boxId].brand) return null;
  const here = byId[state.boxId], next = state.items.concat([id]).map((x) => byId[x]);
  const fits = boxes.filter((b) => b !== here && (b.brand !== here.brand || b.slots.length >= here.slots.length) && Engine.canHold(catalog, b, next));
  fits.sort((a, b) => (b.brand === here.brand) - (a.brand === here.brand) || a.w * a.d * a.h - b.w * b.d * b.h);
  return fits.length ? fits[0].id : null;
}
function grow(id, boxId) {
  const prev = { boxId: state.boxId, items: state.items.slice() };
  Object.assign(state, { boxId, items: state.items.concat([id]) });
  changed();
  toast(`הוספנו את ${byId[id].name} ועברנו ל${byId[boxId].name}.`, restore(prev));
}
function renderRoom() {
  const el = $('#room'); if (!el) return;
  const c = Engine.candidates(catalog, state.boxId, state.items), wine = state.items.some((id) => byId[id].kind === 'wine');
  const full = state.items.length > 0 && !Object.keys(c).some((id) => c[id].ok && (!COMPANION[id] || COMPANION[id].some((x) => state.items.includes(x))));
  el.innerHTML = !full ? '' : wine ? '<b>הקופסה מלאה.</b> בחירה של עוד מוצר תציע קופסה גדולה יותר, או מוצר להחלפה.' : '<b>הקופסה מלאה, אבל חסר בה יין.</b> בחרו יין, ותוכלו להחליף בו מוצר.';
  el.hidden = !full || !!ideas; // the ideas below already answer it
}

let evalTimer;
function refreshEval() {
  evalPending = true; renderMeters();
  clearTimeout(evalTimer);
  const seq = ++evalSeq;
  evalTimer = setTimeout(async () => {
    const items = state.items.slice();
    try {
      const r = await api('evaluate', { budget: state.budget, qty: state.qty, boxId: state.boxId, items });
      if (seq !== evalSeq) return;
      if (fitBudget) { // budgetPct is rounded to 5%, so ask for the real price of this box
        const q = await api('quote', { budget: state.budget, qty: state.qty, boxId: state.boxId, items });
        if (seq !== evalSeq) return;
        fitBudget = false;
        if (q.ok && !q.withinBudget) {
          setBudget(Math.ceil(q.unit / 10) * 10);
          toast(`התאמנו את התקציב למארז הזה: ${net(state.budget)}. אפשר לשנות.`);
          return;
        }
      }
      const crossed = isOver(r) && !isOver(evalRes);
      evalRes = r; evalPending = false;
      if (crossed) addToToast(overText(r.budgetPct));
      renderCatalog();
      if (state.sub === 'edit') renderSummary(); else renderMeters();
    } catch (e) {
      if (seq !== evalSeq) return;
      evalPending = false; renderCatalog(); renderMeters(); toast('לא הצלחנו לבדוק את התקציב. נסו שוב.');
    }
    if (wantForm) toForm();
  }, 160);
}

function problemsNow() {
  const box = byId[state.boxId];
  return Engine.check(catalog, box, state.items.map((id) => byId[id]), { complete: true }).problems;
}

// The budget answer must be about this box. If it is on its way, wait for it.
function toForm() {
  state.tried = true; wantForm = evalPending;
  if (wantForm) { const b = $('#toForm'); b.textContent = 'בודקים…'; return; }
  if (problemsNow().length) { renderSummary(); $('#probs').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  state.sub = 'form'; save(); renderForm(); $('#panelEnd').scrollTop = 0;
  $('#panelEnd h3').focus({ preventScroll: true });
  if (small()) window.scrollTo({ top: 0 });
}

function renderSummary() {
  $('#layout').dataset.sub = 'edit';
  const act = $('#panelEnd').contains(document.activeElement) ? document.activeElement : null, had = act && { id: act.id, rm: act.dataset.rm, to: act.dataset.to, at: act.dataset.at, idea: act.dataset.idea, ideas: act.dataset.ideas };
  const box = byId[state.boxId], pkg = state.pkgId && byId[state.pkgId], same = sameAsPackage();
  const probs = state.tried ? problemsNow() : [];
  $('#panelEnd').innerHTML = `<div class="side-in">
      <h3>מה במארז</h3>
      ${pkg && !same ? `<p class="sub">התחלתם מ־${esc(pkg.name)}</p>` : ''}
      <div id="meters"></div>
      <div id="room" class="room-note" role="status" hidden></div>
      <div id="ideas" class="ideas"></div>
      <div class="rowbox">${pic(box)}<div class="nm">${esc(box.name)}<small>${boxSize(box)}</small></div><button class="x" id="otherBox">החלפה</button></div>
      <div class="rows">${state.items.map((id, i) => `<div class="inrow">${pic(byId[id])}<div class="nm">${esc(byId[id].name)}<small>${byId[id].series && byId[id].ml > 400 ? `${esc(byId[id].seriesName)} · ${byId[id].ml} מ"ל` : sizeLine(byId[id])}</small></div><button class="x" data-rm="${i}" aria-label="להוציא את ${esc(byId[id].name)}">להוציא</button>${seriesRow(id, i)}</div>`).join('') || '<div class="empty">הקופסה ריקה. בחרו מוצרים מהמדף.</div>'}</div>
      ${probs.length ? `<div class="problems" id="probs" role="alert">${probs.map((p) => `<div>${esc(p)}</div>`).join('')}</div>` : ''}
    </div>
    <div class="cta"><button class="btn wide" id="toForm">המארז מוכן, להמשיך</button><button class="link" id="toSug">חזרה לכל המארזים</button></div>`;
  $('#panelEnd').querySelectorAll('.series-pick').forEach((p) => { p.onchange = () => swap(p.value, +p.dataset.at); });
  $('#panelEnd').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (ideaClick(b)) return;
    if (b.dataset.to) { if (state.items[+b.dataset.at] !== b.dataset.to) swap(b.dataset.to, +b.dataset.at); return; }
    if (b.dataset.rm != null) removeAt(+b.dataset.rm);
    if (b.id === 'otherBox') { state.tab = 'boxes'; save(); renderCatalog(); if (small()) window.scrollTo({ top: $('#panelStart').offsetTop - $('#stageWrap').offsetHeight, behavior: 'smooth' }); }
    if (b.id === 'toSug') go('suggest');
    if (b.id === 'budgetEditBtn') { editingBudget = true; renderMeters(); $('#budgetEdit').focus(); $('#budgetEdit').select(); }
    if (b.id === 'budgetOk') setBudget($('#budgetEdit').value);
    if (b.id === 'toForm') toForm();
  };
  renderMeters(); renderIdeas();
  if (had && !$('#panelEnd').contains(document.activeElement)) { // keep the keyboard where it was
    const rows = document.querySelectorAll('#panelEnd [data-rm]');
    const to = had.idea != null ? $(`#ideas [data-idea="${had.idea}"]`) : had.ideas ? $('#ideas button') : had.to ? $(`#panelEnd [data-to="${had.to}"][data-at="${had.at}"]`) : had.rm != null ? rows[Math.min(+had.rm, rows.length - 1)] || $('#otherBox') : had.id && document.getElementById(had.id);
    if (to) to.focus({ preventScroll: true });
  }
}
const small = () => matchMedia('(max-width: 900px)').matches;

function setBudget(v) {
  state.budget = clamp(Math.round(+v || state.budget), 40, 5000);
  editingBudget = false; typed = ''; suggestions = null; ideas = null;
  save(); renderTopBudget(); renderSummary(); refreshEval();
}

// 'in' = up to 10 shekels under or over the budget. An older engine sends only the percent.
function budgetWords(r) {
  const at = r.range || (r.budgetPct > 105 ? 'over' : r.budgetPct >= 90 ? 'in' : 'under');
  return at === 'over' ? ['מעל התקציב', 'over'] : at === 'in' ? ['מתאים לתקציב', 'full'] : ['נשאר מקום בתקציב', 'room'];
}

// Over the budget is allowed: we warn, and say about how much, never the exact sum (Ofir, 30 Dec 2026).
// budgetPct is rounded to 5%, so the real price is up to 2.5% away from it.
function overText(pct) {
  const at = (p) => state.budget * (p - 100) / 1000;
  return `המארז חורג מהתקציב ב־${ils(Math.max(1, Math.floor(at(pct - 2.5))) * 10)} עד ${ils(Math.ceil(at(pct + 2.5)) * 10)}. אפשר להמשיך כך.`;
}
const isOver = (r) => !!r && budgetWords(r)[1] === 'over';

let typed = '';
function renderMeters() {
  const el = $('#meters'); if (!el) return;
  renderRoom();
  const pct = evalRes ? evalRes.budgetPct : 0;
  const [words, cls] = evalRes ? budgetWords(evalRes) : ['בודקים…', 'room'];
  const inField = document.activeElement && document.activeElement.id === 'budgetEdit';
  el.innerHTML = `<div class="meter ${cls}"><div class="meter-top">
      ${editingBudget ? `<span class="bedit"><label for="budgetEdit">₪ + מע"מ</label><input id="budgetEdit" type="number" inputmode="numeric" min="40" value="${esc(editingBudget && typed || state.budget)}"><button class="link" id="budgetOk">עדכון</button></span>`
      : `<span><b>${net(state.budget)}</b> למארז <button class="link" id="budgetEditBtn">לשנות</button></span>`}
      <span class="words">${words}</span></div>
    <div class="bar ${evalPending ? 'pending' : ''}"><i style="width:${Math.min(100, pct)}%"></i></div>${isOver(evalRes) && !evalPending ? `<p class="over-note" role="status">${overText(pct)}</p>` : ''}</div>`;
  const be = $('#budgetEdit');
  if (be) { if (inField) be.focus({ preventScroll: true }); be.oninput = () => { typed = be.value; }; be.onkeydown = (e) => { if (e.key === 'Enter') setBudget(be.value); }; }
}

/* ---- form (end of step 3) ---- */
async function renderForm() {
  $('#layout').dataset.sub = 'form';
  const c = state.contact || {};
  const f = (name, label, attrs = '') => `<label>${label}<input class="input" name="${name}" value="${esc(c[name])}" ${attrs}><span class="err" data-err="${name}"></span></label>`;
  $('#panelEnd').onclick = null;
  $('#panelEnd').innerHTML = `
    <div class="side-in">
      <h3 tabindex="-1">פרטים ושליחה</h3>
      <div class="price" id="priceBlock"></div>
      <form id="sendForm" class="form-grid" novalidate>
        ${f('name', 'שם מלא', 'autocomplete="name" required')}
        ${f('company', 'חברה', 'autocomplete="organization" required')}
        ${f('when', 'למתי צריך? (לא חובה)', 'placeholder="למשל: שבוע לפני פסח"')}
        <label>רוצים תווית עם לוגו החברה? (לא חובה)<input class="input" name="label" value="${esc(state.label)}" placeholder="למשל: שם החברה וברכה לחג"></label>
        <label>הערה (לא חובה)<textarea class="input" name="note" placeholder="כתובת, ברכה, בקשה מיוחדת">${esc(c.note)}</textarea></label>
      </form>
      <p class="fine">תיפתח הודעה מוכנה עם כל פרטי המארז. אדם מטוליפ יחזור אליכם עם אישור ומחיר סופי. אין התחייבות.</p>
      <p><button class="link" id="backEdit">חזרה לעריכת המארז</button></p>
    </div>
    <div class="cta"><div class="send"><button class="btn" type="submit" form="sendForm" value="wa">לשלוח בוואטסאפ</button><button class="btn dark" type="submit" form="sendForm" value="mail">במייל</button></div></div>`;
  const form = $('#sendForm');
  form.oninput = () => {
    const d = Object.fromEntries(new FormData(form));
    state.label = d.label; delete d.label; state.contact = d; save();
  };
  form.onsubmit = submit;
  $('#backEdit').onclick = () => { state.sub = 'edit'; save(); renderSummary(); };
  getPrice();
}

async function getPrice() {
  const key = boxKey();
  if (quoteKey === key && quoteRes && !quoteRes.error) { renderPrice(); return; }
  quoteKey = key; quoteRes = null; renderPrice();
  let r;
  try { r = await api('quote', { budget: state.budget, qty: state.qty, boxId: state.boxId, items: state.items }); }
  catch (e) { r = { error: 'לא הצלחנו לחשב את המחיר.' }; }
  if (quoteKey !== key || key !== boxKey()) return; // the box changed while we waited
  quoteRes = r; renderPrice();
}

function renderPrice() {
  const el = $('#priceBlock'); if (!el) return;
  const q = quoteRes, blocked = !!q && !q.error && q.ok === false, over = q && q.ok && q.withinBudget === false;
  document.querySelectorAll('.send button').forEach((b) => { b.disabled = blocked; });
  el.innerHTML = !q ? '<div>מחשבים מחיר…</div>' : q.error ? `<div class="problems">${esc(q.error)} <button type="button" class="link" id="retryPrice">לנסות שוב</button></div>` : q.ok === false ? `<div class="problems">${esc(q.problems.join(' '))}</div>` : `<div><span>${q.qty.toLocaleString('he-IL')} מארזים, ${net(q.unit)} למארז</span></div>
      ${over ? `<div class="note">${overText(Math.round(20 * q.unit / state.budget) * 5)}</div>` : ''}
      <div class="total"><span>סה"כ + מע"מ</span><b>${ils(q.total)}</b></div>
      <div><span>כולל מע"מ</span><b>${ils(q.totalVat)}</b></div>${state.items.some((id) => byId[id].tempPrice) ? '<p class="fine">המחיר עוד לא סופי: מחירון פסח בעדכון.</p>' : ''}`;
  if ($('#retryPrice')) $('#retryPrice').onclick = getPrice;
}

// The request leaves from the customer's own WhatsApp or email, with the whole box written in it.
function requestText() {
  const c = state.contact, pkg = state.pkgId && byId[state.pkgId], n = {};
  state.items.forEach((id) => { n[id] = (n[id] || 0) + 1; });
  return ['שלום, אנחנו רוצים הצעה למארז שבנינו באתר.', '',
    !pkg ? null : `מארז: ${pkg.name}${sameAsPackage() ? '' : ', עם שינויים'}`,
    `קופסה: ${byId[state.boxId].name}`,
    ...Object.keys(n).map((id) => `- ${n[id] > 1 ? n[id] + ' × ' : ''}${byId[id].name}`), '',
    `כמות: ${state.qty} מארזים`, `תקציב: ${net(state.budget)} למארז`,
    quoteRes && quoteRes.ok && quoteKey === boxKey() ? `מחיר באתר: ${net(quoteRes.unit)} למארז` : null,
    c.when ? `למתי: ${c.when}` : null, state.label ? `תווית: ${state.label}` : null, c.note ? `הערה: ${c.note}` : null, '',
    `שם: ${c.name}`, `חברה: ${c.company}`].filter((l) => typeof l === 'string').filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
}

function submit(e) {
  e.preventDefault();
  const { label, ...contact } = Object.fromEntries(new FormData(e.target));
  const errs = {};
  if (!contact.name.trim()) errs.name = 'חסר שם.';
  if (!contact.company.trim()) errs.company = 'חסר שם החברה.';
  document.querySelectorAll('[data-err]').forEach((s) => (s.textContent = errs[s.dataset.err] || ''));
  const first = Object.keys(errs)[0];
  if (first) { e.target.elements[first].focus(); return; }
  Object.assign(state, { label, contact, via: e.submitter && e.submitter.value === 'mail' ? 'mail' : 'wa' });
  openMessage();
  go('done');
}
function openMessage() {
  if (state.via === 'mail') location.href = mailLink(requestText()); else window.open(waLink(requestText()), '_blank', 'noopener');
}

function renderDone() {
  $('#page').innerHTML = `<div class="sent"><div>
    <h1>נשאר רק ללחוץ על שליחה</h1>
    <p>ההודעה עם המארז שלכם נפתחה ${state.via === 'mail' ? 'במייל' : 'בוואטסאפ'}. אחרי שתשלחו אותה, אדם מטוליפ יחזור אליכם עם הצעה.</p>
    <div class="send"><button class="btn" id="reopen">לפתוח את ההודעה שוב</button><button class="btn dark" id="other">${state.via === 'mail' ? 'לשלוח בוואטסאפ' : 'לשלוח במייל'}</button></div>
    <p><button class="link" id="again">לבנות עוד מארז</button></p></div></div>`;
  $('#reopen').onclick = openMessage;
  $('#other').onclick = () => { state.via = state.via === 'mail' ? 'wa' : 'mail'; openMessage(); renderDone(); };
  $('#again').onclick = () => {
    Object.assign(state, { visited: ['intro'], items: [], pkgId: null, sub: 'edit', tried: false, label: '' });
    suggestions = null; go('intro');
  };
}

/* ================================================================== toast */
let toastTimer;
function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button>ביטול</button>' : ''}`;
  t.hidden = false;
  if (undo) t.querySelector('button').onclick = () => { t.hidden = true; undo(); };
  toastTime();
}
function toastTime() {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('#toast').hidden = true), 5000);
}
// The price answer comes a moment after the change, so the warning joins the message that is on the screen.
function addToToast(msg) {
  const t = $('#toast'), s = t.querySelector('span');
  if (t.hidden || !s) return;
  s.textContent += ' ' + msg; toastTime();
}

boot().catch((e) => {
  console.error(e);
  $('#loading').innerHTML = 'משהו השתבש בטעינה. רעננו את הדף.';
});
