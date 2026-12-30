// The stage: real product photos (img/stage/, cut out by tools/make_photos.py and tools/make_stage_boxes.py) stand together
// at their real relative size, on the wall and floor of the catalog photos. All lengths here are centimetres.
const SIZE = { // width and height of each picture; other products use the catalog height and the picture's own shape
  tulip_single: [9.9, 32.3], tulip_double: [19.7, 37.8], tulip_triple: [29.5, 32], tulip_small: [23.5, 24.5], maia_single: [9.2, 34], maia_double: [20.2, 37.8],
  spoons: [23, 7.9], bouquet: [27, 11.1], coasters: [13, 8.8],
};
const PX = 26;            // picture pixels per cm (the same number is in the tools)
const HORIZON = 0.605;    // where the floor meets the wall in bg.jpg, from the top
const FLOOR = 10;         // cm from that line down to the foot of the box
const LYING = ['spoons', 'bouquet'];
const PAD = { top: 3, side: 2.5, front: 4 };

// sprites: [{ key, id, w, h }] in the order the customer chose. Returns places (x = left edge, y = cm in front of the box) and bounds.
export function arrange(box, sprites) {
  const out = [], put = (s, x, y) => out.push({ ...s, x, y });
  const tall = sprites.filter((s) => s.h > 15 && !LYING.includes(s.id)), low = sprites.filter((s) => s.h <= 15 && !LYING.includes(s.id)).sort((a, b) => b.h - a.h);
  const lying = sprites.filter((s) => LYING.includes(s.id));
  tall.sort((a, b) => b.h - a.h);
  // tall things: the first one to the right of the box, the second one at its left corner, the others to the right
  let right = box.w - (box.w > 15 ? 1.2 : -0.8), left = 0;
  tall.forEach((s, i) => {
    if (i === 1 && box.w > 15) { const x = box.w > 25 ? -s.w * 0.35 : 2.2 - s.w; put(s, x, 3.4); left = x + s.w; return; }
    put(s, right, i % 2 ? 1.6 : 3); right += s.w + 0.7;
  });
  // small things: one row in front, the highest before the box; what does not fit goes on to the right
  let x = tall.length > 1 && box.w > 15 ? left + 0.6 : box.w > 15 ? 0.8 : right;
  low.forEach((s, i) => {
    if (tall.length && box.w > 15 && x < right && x + s.w > box.w + 0.8) x = right; // do not hide the label of the bottle
    put(s, x, 5.4 + (i % 2) * 0.9); x += s.w + 0.7;
  });
  // things that lie on the floor
  const end = Math.max(right, x);
  let y = low.length ? 9.5 : 6.6;
  lying.forEach((s) => { if (s.id === 'bouquet') put(s, end - 1.5, 4.6); else { put(s, Math.max(1, end - s.w * 0.8), y); y += 3.4; } }); // flowers: beside the bottles
  const all = [{ x: 0, w: box.w, h: box.h, y: 0 }, ...out];
  return { places: out, x0: Math.min(...all.map((p) => p.x)), x1: Math.max(...all.map((p) => p.x + p.w)), h: Math.max(...all.map((p) => p.h - p.y)), front: Math.max(...all.map((p) => p.y)) };
}

const loaded = new Map();
function load(id) {
  if (!loaded.has(id)) {
    const src = `img/stage/${id}.webp`;
    loaded.set(id, new Promise((ok, bad) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => { loaded.delete(id); bad(new Error('no picture: ' + src)); }; im.src = src; })); // a failed picture gets another try
  }
  return loaded.get(id);
}

export class Stage {
  constructor(el, { byId, onHover, onPick }) {
    Object.assign(this, { el, byId, onHover, onPick, nodes: new Map(), turn: 0 });
    el.innerHTML = '<div class="set"></div><div class="scene"></div>';
    [this.set, this.scene] = el.children;
    new ResizeObserver(() => this.fit(false)).observe(el);
  }
  // items: [{ key, id }]
  async show(boxId, items, animate = true) {
    const turn = ++this.turn;
    const pics = await Promise.all([boxId, ...items.map((i) => i.id)].map(load));
    if (turn !== this.turn) return; // a newer choice arrived while loading
    const size = (id, im) => { const [w, h] = SIZE[id] || [im.naturalWidth / PX, im.naturalHeight / PX]; return { id, w, h }; };
    const box = { key: 'box:' + boxId, ...size(boxId, pics[0]) };
    const plan = arrange(box, items.map((i, n) => ({ key: i.key, ...size(i.id, pics[n + 1]) })));
    const all = [{ ...box, x: 0, y: 0 }, ...plan.places];
    if (!this.nodes.size) animate = false;
    this.scene.classList.toggle('still', !animate);
    const keep = new Set(all.map((p) => p.key));
    for (const [k, n] of this.nodes) if (!keep.has(k)) { this.nodes.delete(k); if (animate) { n.classList.add('out'); setTimeout(() => n.remove(), 320); } else n.remove(); }
    all.forEach((p) => {
      let n = this.nodes.get(p.key); const fresh = !n;
      if (fresh) { n = this.make(p); this.nodes.set(p.key, n); this.scene.append(n); if (animate) { n.classList.add('in'); } }
      this.place(n, p);
      if (fresh && animate) { n.getBoundingClientRect(); n.classList.remove('in'); }
    });
    this.plan = plan; this.fit(animate);
  }
  make(p) {
    const own = p.key.startsWith('box:'), n = document.createElement(own ? 'div' : 'button'), src = `img/stage/${p.id}.webp`;
    n.className = 'thing' + (LYING.includes(p.id) ? ' lying' : '') + (p.id === 'tumbler_plain' ? ' glass' : '');
    n.innerHTML = `<i class="cast"><b></b></i><i class="foot"></i><img class="mirror" src="${src}" alt=""><img src="${src}" alt="" draggable="false">`;
    if (!own) {
      const d = { key: p.key, itemId: p.id };
      n.type = 'button'; n.setAttribute('aria-label', `${this.byId[p.id].name}: פרטים והוצאה מהמארז`);
      n.onclick = (e) => { const r = n.getBoundingClientRect(); this.onPick(d, e.detail ? e : { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }); };
      n.onpointermove = (e) => { if (e.pointerType === 'mouse') this.onHover(d, e); };
      n.onpointerleave = () => this.onHover(null);
    }
    return n;
  }
  place(n, p) { // the scene is drawn at 10 px per cm and then scaled as one piece
    n.style.cssText = `width:${p.w * 10}px;height:${p.h * 10}px;left:${p.x * 10}px;top:${(p.y - p.h) * 10}px;z-index:${Math.round(p.y * 10) + 1}`;
  }
  fit(animate) {
    const W = this.el.clientWidth, full = this.el.clientHeight, b = this.plan; if (!W || !full || !b) return;
    if (!animate) this.scene.classList.add('still');
    const title = W < 620 ? 44 : 0, H = full - title; // on a phone the title stands above the box
    const wide = b.x1 - b.x0, u = Math.min(W / (wide + PAD.side * 2), H / (b.h + b.front + PAD.top + PAD.front), H / 40);
    const foot = full - (b.front + PAD.front) * u - Math.max(0, H - (b.h + b.front + PAD.top + PAD.front) * u) * 0.45;
    const aside = W < 620 ? 0 : Math.min(130, (W - (wide + PAD.side * 2) * u) * 0.35); // on a wide screen the title stands to the right
    this.scene.style.transform = `translate(${W / 2 - aside - ((b.x0 + b.x1) / 2) * u}px, ${foot}px) scale(${u / 10})`;
    // the wall and the floor: the floor line stays the same distance behind the box, and the picture always covers the stage
    const line = foot - FLOOR * u, h = Math.max(W / 1.6, line / HORIZON, (full - line) / (1 - HORIZON));
    this.set.style.cssText = `width:${h * 1.6}px;height:${h}px;left:${(W - h * 1.6) / 2}px;top:${line - h * HORIZON}px`;
  }
}
