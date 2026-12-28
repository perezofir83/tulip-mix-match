// The studio: camera, concrete set, light, and a renderer that sharpens the picture while nothing moves.
// Each sample moves the sun inside a window-sized area and the sky light over a dome. The average of many samples
// gives soft shadows, contact shadows and clean edges, like a photo. While something moves, a few samples are shown.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { buildBox, buildItem, setAnisotropy, tex } from './models.js';
import { layout } from './layout.js';

const PHONE = matchMedia('(pointer: coarse)').matches;
const MAX = PHONE ? 80 : 144;
const CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => 1 - Math.pow(1 - t, 3);
const halton = (i, b) => { let f = 1, x = 0; while (i > 0) { f /= b; x += f * (i % b); i = Math.floor(i / b); } return x; };
const VERT = 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }';

class Film { // one accumulation buffer at one resolution
  constructor(r) {
    this.r = r; this.n = 0;
    this.type = r.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType;
  }
  size(w, h) {
    if (this.w === w && this.h === h) return;
    this.dispose(); this.w = w; this.h = h; this.n = 0;
    const o = { type: this.type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    if (this.type === THREE.FloatType && !this.r.extensions.has('OES_texture_float_linear')) o.minFilter = o.magFilter = THREE.NearestFilter;
    this.a = new THREE.WebGLRenderTarget(w, h, o); this.b = this.a.clone();
    this.s = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
  }
  dispose() { [this.a, this.b, this.s].forEach((t) => t && t.dispose()); }
}

export class Stage {
  constructor(container, opts = {}) {
    this.container = container; this.byId = opts.byId; this.onHover = opts.onHover || (() => {}); this.onPick = opts.onPick || (() => {}); this.onTurn = opts.onTurn || (() => {}); this.onLost = opts.onLost || (() => {}); this.canReload = opts.canReload || (() => true);
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true }));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.14;
    setAnisotropy(Math.min(8, r.capabilities.getMaxAnisotropy()));
    container.appendChild(r.domElement);
    this.scene = new THREE.Scene(); this.root = new THREE.Group(); this.scene.add(this.root);
    this.camera = new THREE.PerspectiveCamera(21, 1, 5, 900);
    this.nodes = new Map(); this.blocks = new THREE.Group(); this.root.add(this.blocks);
    this.anims = []; this.sharp = new Film(r); this.quick = new Film(r); this.quickScale = PHONE ? 0.75 : 1; this.per = PHONE ? 1 : 2; this.turn = 0;
    this._light(); this._quads();
    this.ready = this._set();
    const c = (this.controls = new OrbitControls(this.camera, r.domElement));
    Object.assign(c, { enableDamping: !CALM, dampingFactor: 0.09, enablePan: false, minPolarAngle: 1.02, maxPolarAngle: 1.535, minAzimuthAngle: -0.8, maxAzimuthAngle: 0.8 });
    c.touches.ONE = THREE.TOUCH.ROTATE;
    r.domElement.style.touchAction = 'pan-y'; // the page still scrolls on a phone
    c.addEventListener('change', () => { this._move(); if (this.dragging) this.onTurn(true); });
    c.addEventListener('start', () => { this.dragging = true; this.anims = this.anims.filter((a) => a.o !== c); });
    c.addEventListener('end', () => { this.dragging = false; });
    // Lost graphics memory: one reload brings the scene back (the choice is saved). If that is not possible, the page shows a photo.
    r.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = setTimeout(() => this.onLost(), 4000); });
    r.domElement.addEventListener('webglcontextrestored', () => {
      clearTimeout(this.lost);
      let last = Infinity; try { last = +sessionStorage.getItem('tulip-reload') || 0; sessionStorage.setItem('tulip-reload', Date.now()); } catch (e) { /* no storage: do not risk a loop */ }
      if (this.canReload() && Date.now() - last > 60000) location.reload(); else this.onLost();
    });
    this.ray = new THREE.Raycaster();
    const el = r.domElement;
    el.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) this._hover(e); });
    el.addEventListener('pointerleave', () => this.onHover(null));
    el.addEventListener('pointerdown', (e) => { this.down = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', (e) => { if (this.down && Math.hypot(e.clientX - this.down[0], e.clientY - this.down[1]) < 6) { const o = this._pick(e); this.onPick(o ? o.userData : null, e); } this.down = null; });
    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    const loop = (t) => { this._tick(t); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }

  /* ---- light and set ---- */
  _light() {
    const e = new THREE.Scene(), add = (w, h, p, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(i, i, i * 0.97), side: 2 })); m.position.set(...p); m.lookAt(0, 0, 0); e.add(m); };
    e.add(new THREE.Mesh(new THREE.BoxGeometry(40, 40, 40), new THREE.MeshBasicMaterial({ color: 0x4a463f, side: THREE.BackSide })));
    add(6, 17, [14, 5, 8], 9); add(2.6, 18, [-15, 3, 6], 3.4); add(26, 14, [0, 17, 2], 1.7); add(40, 40, [0, -19, 0], 0.22);
    this.scene.environment = new THREE.PMREMGenerator(this.renderer).fromScene(e, 0.008).texture; this.scene.environmentIntensity = 0.62;
    const mk = (i, c, s) => {
      const l = new THREE.DirectionalLight(c, i); l.castShadow = true; l.shadow.mapSize.set(s, s);
      Object.assign(l.shadow.camera, { left: -62, right: 62, top: 52, bottom: -52, near: 1, far: 270 }); l.shadow.bias = -0.0006; l.shadow.normalBias = 0.05;
      l.target.position.set(0, 12, -2); this.scene.add(l, l.target); return l;
    };
    this.key = mk(2.45, 0xfff3e2, PHONE ? 1536 : 2048); this.dome = mk(1.85, 0xeef2fa, 1024);
    // a flag off camera makes the diagonal light on the wall, as in the catalog photos
    const f = new THREE.Mesh(new THREE.PlaneGeometry(60, 130), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: 2 }));
    f.position.set(74, 76, 6); f.rotation.set(0, 1.1, 0.5); f.castShadow = true; this.flag = f; this.scene.add(f);
  }
  async _set() {
    const [floor, wall, plaster] = await Promise.all([tex('img/lab/t_floor.jpg', [7.8, 2.2]), tex('img/lab/t_wall.jpg', [18, 2]), tex('img/lab/t_plaster.jpg', [0.8, 0.4])]);
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(1380, 220).rotateX(-Math.PI / 2), std({ map: floor, color: 0xf1f3f6, roughness: 0.36 })); f.position.set(0, 0, 70);
    const w = new THREE.Mesh(new THREE.PlaneGeometry(1380, 220), std({ map: wall, color: new THREE.Color(1.22, 1.2, 1.17), roughness: 0.95 })); w.position.set(0, 110, -30);
    [f, w].forEach((m) => { m.receiveShadow = m.castShadow = true; this.scene.add(m); });
    this.plaster = std({ map: plaster, bumpMap: plaster, bumpScale: 2.2, roughness: 0.95 });
    this.dirty();
  }
  _quads() {
    const quad = (u, f, tone) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: f, toneMapped: tone, depthTest: false, depthWrite: false }));
    this.mix = quad({ a: { value: null }, b: { value: null }, k: { value: 1 } }, 'uniform sampler2D a, b; uniform float k; varying vec2 v; void main() { gl_FragColor = vec4(mix(texture2D(a, v).rgb, min(texture2D(b, v).rgb, vec3(12.)), k), 1.); }', false);
    this.out = quad({ a: { value: null }, vig: { value: 0.35 } }, 'uniform sampler2D a; uniform float vig; varying vec2 v; void main() { vec3 c = texture2D(a, v).rgb; float d = distance(v, vec2(.5)); gl_FragColor = vec4(c * (1. - vig * d * d), 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}', true);
  }

  /* ---- drawing ---- */
  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight; if (!w || !h) return;
    const p = Math.min(window.devicePixelRatio || 1, PHONE ? 1.75 : 2);
    if (this.cw === w && this.ch === h && this.renderer.getPixelRatio() === p) return;
    this.cw = w; this.ch = h; this.renderer.setPixelRatio(p); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this._fit(); this.frame(true); this.dirty();
  }
  dirty() { this.sharp.n = 0; this.quick.n = 0; }
  _move() { this.dirty(); this.moved = performance.now(); }
  _sample(film, i) {
    const { camera: c, key, dome, renderer: r } = this, w = film.w, h = film.h;
    c.setViewOffset(w, h, halton(i, 2) - 0.5, halton(i, 3) - 0.5, w, h);
    const a = halton(i, 5) * 6.283, q = Math.sqrt(halton(i, 7)) * 13; key.position.set(62 + Math.cos(a) * q * 0.7, 74 + Math.sin(a) * q, 66 - Math.cos(a) * q * 0.7);
    const ph = halton(i, 11) * 6.283, ct = Math.sqrt(1 - halton(i, 13) * 0.93), st = Math.sqrt(1 - ct * ct); dome.position.set(Math.cos(ph) * st * 110, 12 + ct * 110, Math.abs(Math.sin(ph)) * st * 110 + 8);
    r.setRenderTarget(film.s); r.render(this.scene, c);
    const u = this.mix.material.uniforms; u.a.value = film.a.texture; u.b.value = film.s.texture; u.k.value = 1 / (film.n + 1);
    r.setRenderTarget(film.b); this.mix.render(r); [film.a, film.b] = [film.b, film.a]; film.n++;
    r.setRenderTarget(null); c.clearViewOffset();
  }
  _show(film) { this.out.material.uniforms.a.value = film.a.texture; this.renderer.setRenderTarget(null); this.out.render(this.renderer); }
  _tick(now) {
    const gap = now - (this.last || now); this.last = now;
    if (this.lost || this.container.hidden || document.hidden || !this.cw || !this.plaster) return;
    this.controls.update();
    if (this.anims.length) {
      const t = performance.now();
      this.anims = this.anims.filter((a) => { const k = Math.min(1, (t - a.t0) / a.dur); a.step(ease(k)); if (k >= 1) a.done && a.done(); return k < 1; });
      this._move();
    }
    const p = this.renderer.getPixelRatio(), moving = performance.now() - (this.moved || 0) < 140;
    if (moving) {
      const side = Math.max(0, Math.abs(this.controls.getAzimuthalAngle()) - 0.1); // seen from the side, the set needs a wider view
      this.camera.zoom = 1 / (1 + side * 0.36); this.camera.updateProjectionMatrix();
      if (gap > 45 && gap < 400) this.slow = (this.slow || 0) + 1; else if (gap < 45) this.slow = Math.max(0, (this.slow || 0) - 0.5);
      if (this.slow > 6 && this.quickScale > 0.5) { this.quickScale -= 0.25; this.slow = 0; } // few fixed sizes: a new size costs memory
      const s = Math.min(p, 1.25) * this.quickScale, f = this.quick;
      f.size(Math.round(this.cw * s), Math.round(this.ch * s)); f.n = 0;
      for (const i of PHONE ? [9, 38] : [9, 38, 21]) this._sample(f, i);
      this._show(f); this.sharp.n = 0; return;
    }
    const f = this.sharp;
    if (f.n >= MAX) return;
    f.size(Math.round(this.cw * p), Math.round(this.ch * p));
    this.per = Math.max(1, Math.min(PHONE ? 2 : 4, this.per + (gap < 24 ? 0.1 : gap > 40 ? -0.3 : 0)));
    for (let i = 0; i < Math.floor(this.per) && f.n < MAX; i++) this._sample(f, f.n + 1);
    if (f.n >= 6 || !this.quick.a) this._show(f);
  }

  /* ---- content ---- */
  // items: [{ key, id }]. Loads what is missing, then moves everything to its new place.
  async show(box, items, animate = true) {
    const turn = ++this.turn;
    await (this.ready = this.ready.catch(() => this._set())); // a picture that failed to load gets another try
    const [b, ...models] = await Promise.all([box ? buildBox(box) : null, ...items.map((i) => (this.nodes.has(i.key) ? null : buildItem(this.byId[i.id])))]);
    if (turn !== this.turn) return; // a newer choice arrived while loading
    const L = layout(box, items.map((i) => ({ key: i.key, item: this.byId[i.id] })));
    animate = animate && !CALM && !this.container.hidden;
    if (this.box !== b) { if (this.box) this.root.remove(this.box); this.box = b; if (b) this.root.add(b); if (b) { b.position.set(L.box.x, 0, L.box.z); b.rotation.y = L.box.ry; } }
    else if (b) this._glide(b, L.box.x, 0, L.box.z, animate);
    const keep = new Set(L.places.map((p) => p.key));
    [...this.nodes].forEach(([k, n]) => { if (!keep.has(k)) { this.nodes.delete(k); this._leave(n, animate); } });
    L.places.forEach((p) => {
      let n = this.nodes.get(p.key);
      if (!n) {
        n = new THREE.Group(); n.add(models[items.findIndex((i) => i.key === p.key)]); n.userData = { key: p.key, itemId: p.id };
        this.nodes.set(p.key, n); this.root.add(n); n.rotation.set(p.rx, p.ry, p.rz, 'YXZ'); n.position.set(p.x, p.y, p.z);
        if (animate) { n.position.y += 16; n.visible = true; this._glide(n, p.x, p.y, p.z, true, 620); }
      } else { n.rotation.set(p.rx, p.ry, p.rz, 'YXZ'); this._glide(n, p.x, p.y, p.z, animate); }
    });
    this._blocks(L.blocks, animate);
    this.bounds = L.bounds; this._fit(); this.frame(!animate);
    this._move();
  }
  _glide(o, x, y, z, animate, dur = 480) {
    this.anims = this.anims.filter((a) => a.o !== o);
    if (!animate) { o.position.set(x, y, z); return; }
    const from = o.position.clone(), to = new THREE.Vector3(x, y, z);
    if (from.distanceTo(to) < 0.01) return;
    this.anims.push({ o, t0: performance.now(), dur, step: (e) => o.position.lerpVectors(from, to, e) });
  }
  _leave(o, animate) {
    this.anims = this.anims.filter((a) => a.o !== o);
    if (!animate) { this.root.remove(o); return; }
    const y = o.position.y;
    this.anims.push({ o, t0: performance.now(), dur: 300, step: (e) => { o.position.y = y + e * 9; o.scale.setScalar(Math.max(0.001, 1 - e)); }, done: () => this.root.remove(o) });
  }
  _blocks(list) {
    this.blocks.children.slice().forEach((m) => { m.geometry.dispose(); this.blocks.remove(m); });
    list.forEach((b, i) => {
      const g = new RoundedBoxGeometry(b.w, b.h, b.d, 4, 0.3), p = g.attributes.position, uv = g.attributes.uv;
      for (let k = 0; k < p.count; k++) uv.setXY(k, uv.getX(k) * Math.max(b.w, b.d) / 14 + i * 0.37, uv.getY(k) * b.h / 14 + i * 0.21);
      const m = new THREE.Mesh(g, this.plaster); m.castShadow = m.receiveShadow = true;
      m.position.set(b.x, (b.y || 0) + b.h / 2, b.z); m.rotation.y = b.ry; this.blocks.add(m);
    });
  }

  /* ---- camera ---- */
  _fit() {
    const b = this.bounds; if (!b || !this.cw) return;
    const v = Math.tan((this.camera.fov * Math.PI) / 360), h = v * this.camera.aspect;
    const d = Math.max((b.w / 2 + 3) / h + b.front, ((b.h + 8) / 2) / v + 8, 62);
    this.fit = { d, ty: b.h / 2 + 0.6 };
    this.controls.minDistance = d * 0.45; this.controls.maxDistance = d * 1.25; this.camera.far = d * 1.25 + 700; this.camera.updateProjectionMatrix();
  }
  // One product fills the picture (for the product tiles).
  closeUp() {
    const n = [...this.nodes.values()][0], flat = n && ['spoons', 'knife', 'crusher', 'tea_spoon'].includes(n.userData.itemId);
    if (flat) n.rotation.y = 0.75;
    this.root.updateMatrixWorld(true);
    const bb = new THREE.Box3(); [this.box, ...this.nodes.values()].forEach((o) => o && bb.expandByObject(o));
    const c = bb.getCenter(new THREE.Vector3()), z = bb.getSize(new THREE.Vector3()), v = Math.tan((this.camera.fov * Math.PI) / 360);
    const d = Math.max((z.y * 1.22) / 2 / v, (z.x * 1.24) / 2 / (v * this.camera.aspect), 24) + z.z / 2;
    this.anims = []; this.controls.minDistance = 5; this.controls.target.set(c.x, c.y + z.y * 0.02, c.z); this.controls.minPolarAngle = 0.4; this.camera.position.set(c.x - 0.07 * d, c.y + (flat ? 0.95 : 0.13) * d, c.z + d * (flat ? 0.7 : 1)); this.controls.update(); this.dirty();
  }
  frame(instant = false) {
    if (!this.fit) return;
    this.onTurn(false);
    const { d, ty } = this.fit, to = new THREE.Vector3(-0.07 * d, ty + 0.075 * d, d), t1 = new THREE.Vector3(0, ty, 0), c = this.controls;
    this.anims = this.anims.filter((a) => a.o !== c);
    if (instant) { this.camera.position.copy(to); c.target.copy(t1); c.update(); this._move(); return; }
    const f = this.camera.position.clone(), t0 = c.target.clone();
    this.anims.push({ o: c, t0: performance.now(), dur: 700, step: (e) => { this.camera.position.lerpVectors(f, to, e); c.target.lerpVectors(t0, t1, e); } });
  }

  /* ---- picking ---- */
  _pick(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    let o = (this.ray.intersectObjects([...this.nodes.values()], true)[0] || {}).object;
    while (o && !o.userData.key) o = o.parent;
    return o || null;
  }
  _hover(e) {
    const t = performance.now(); if (t - (this.hv || 0) < 60) return; this.hv = t;
    const o = this._pick(e); this.renderer.domElement.style.cursor = o ? 'pointer' : 'grab'; this.onHover(o ? o.userData : null, e);
  }
  // A finished picture, without waiting for the screen (used for tests and thumbnails).
  picture(n = 64, type = 'image/jpeg') {
    this.anims.forEach((a) => { a.step(1); a.done && a.done(); }); this.anims = []; this.controls.update();
    const p = this.renderer.getPixelRatio(); this.sharp.size(Math.round(this.cw * p), Math.round(this.ch * p)); this.sharp.n = 0;
    for (let i = 1; i <= n; i++) this._sample(this.sharp, i);
    this._show(this.sharp); return this.renderer.domElement.toDataURL(type, 0.9);
  }
}
