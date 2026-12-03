// The 3D stage: renderer, lights, camera, the current box and its items.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildBox, buildItem, buildDimensions, setAnisotropy } from './models.js';

const ease = (t) => 1 - Math.pow(1 - t, 3);

export class Stage {
  constructor(container, opts = {}) {
    this.container = container;
    this.byId = opts.byId;
    this.onHover = opts.onHover || (() => {});
    this.onPick = opts.onPick || (() => {});
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: !!opts.snapshot }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    setAnisotropy(r.capabilities.getMaxAnisotropy());
    container.appendChild(r.domElement);

    const scene = (this.scene = new THREE.Scene());
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;

    this.camera = new THREE.PerspectiveCamera(30, 1, 1, 2000);
    this.camera.position.set(0, 60, 120);

    const key = new THREE.DirectionalLight(0xfff4e6, 2.4);
    key.position.set(-60, 120, 80);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 10, far: 400 });
    key.shadow.radius = 6; key.shadow.bias = -0.0004;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0xe8eefc, 0.6); fill.position.set(80, 40, -40); scene.add(fill);
    scene.add(new THREE.HemisphereLight(0xfffaf0, 0xd8cdb8, 0.55));

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.ShadowMaterial({ opacity: 0.16 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.01; ground.receiveShadow = true;
    scene.add(ground);

    this.root = new THREE.Group(); scene.add(this.root);
    this.boxGroup = null; this.dims = null; this.itemNodes = new Map(); // key -> node
    this.showDims = !opts.snapshot; this.cutaway = true;
    if (opts.snapshot) r.setClearColor(0xf1ece2, 1);
    this.anims = [];

    if (!opts.snapshot) {
      const c = (this.controls = new OrbitControls(this.camera, r.domElement));
      c.enableDamping = true; c.dampingFactor = 0.08; c.enablePan = false;
      c.minPolarAngle = 0.05; c.maxPolarAngle = Math.PI * 0.47;
      c.minDistance = 30; c.maxDistance = 260;
      c.autoRotateSpeed = 0.6;
      this.raycaster = new THREE.Raycaster(); this.mouse = new THREE.Vector2();
      r.domElement.addEventListener('pointermove', (e) => this._hover(e));
      r.domElement.addEventListener('click', (e) => this._click(e));
      new ResizeObserver(() => this.resize()).observe(container);
      this.resize();
      const loop = () => { this._tick(); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
  }

  resize() {
    const w = this.container.clientWidth || 800, h = this.container.clientHeight || 600;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  _tick() {
    const now = performance.now();
    this.anims = this.anims.filter((a) => {
      const t = Math.min(1, (now - a.t0) / a.dur);
      a.step(ease(t), t);
      if (t >= 1) { a.done && a.done(); return false; }
      return true;
    });
    if (this.camAnim) {
      const a = this.camAnim, t = ease(Math.min(1, (now - a.t0) / a.dur));
      this.camera.position.lerpVectors(a.from, a.to, t);
      this.controls.target.lerpVectors(a.tFrom, a.tTo, t);
      if (t >= 1) this.camAnim = null;
    }
    this.controls && this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  /* ---- box ---- */
  setBox(box) {
    if (this.boxGroup) this.root.remove(this.boxGroup);
    if (this.dims) this.root.remove(this.dims);
    this.box = box;
    this.boxGroup = buildBox(box, { cutaway: this.cutaway });
    this.root.add(this.boxGroup);
    this.dims = buildDimensions(box);
    this.dims.visible = this.showDims;
    this.root.add(this.dims);
    this.itemNodes.forEach((n) => this.root.remove(n));
    this.itemNodes.clear();
    // pop-in
    this.boxGroup.scale.setScalar(0.94);
    this.anims.push({ t0: performance.now(), dur: 500, step: (e) => this.boxGroup && this.boxGroup.scale.setScalar(0.94 + 0.06 * e) });
  }

  setCutaway(on) { this.cutaway = on; if (this.box) { const items = this._lastPlacements; this.setBox(this.box); if (items) this.setItems(items, false); } }
  setDims(on) { this.showDims = on; if (this.dims) this.dims.visible = on; }
  // Catalog-style row: the box stands at x = offset, the items stand next to it.
  setRow(boxOffset, rowWidth) {
    this.rowWidth = rowWidth;
    if (this.boxGroup) this.boxGroup.position.x = boxOffset;
    if (this.dims) this.dims.position.x = boxOffset;
  }

  /* ---- items ----
   * placements: [{key, id, x, z, rotY, lying, fh}] from Engine.pack */
  setItems(placements, animate = true) {
    this._lastPlacements = placements;
    const keep = new Set();
    placements.forEach((p) => {
      const key = p.key;
      keep.add(key);
      let node = this.itemNodes.get(key);
      const item = this.byId[p.id];
      const target = new THREE.Vector3(p.x, p.fh / 2 + 0.02, p.z);
      if (!node) {
        node = new THREE.Group();
        const model = new THREE.Group();
        const inner = buildItem(item);
        model.add(inner);
        if (p.lying) { inner.rotation.y = Math.PI / 2; model.rotation.z = Math.PI / 2; } // label faces up
        node.add(model);
        node.userData = { itemId: p.id, key, lying: p.lying };
        node.rotation.y = p.rotY || 0;
        this.root.add(node);
        this.itemNodes.set(key, node);
        if (animate) {
          const from = target.clone().add(new THREE.Vector3(0, 26, 0));
          node.position.copy(from);
          node.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.transparent = true; m.material.opacity = 0; } });
          this.anims.push({ t0: performance.now(), dur: 620, step: (e, t) => {
            node.position.lerpVectors(from, target, e);
            node.traverse((m) => { if (m.isMesh) m.material.opacity = Math.min(1, t * 2.2); });
          }, done: () => node.traverse((m) => { if (m.isMesh && m.material.opacity >= 1 && !m.material.userData.keepTransparent) m.material.transparent = m.material.transmission > 0; }) });
        } else node.position.copy(target);
      } else {
        // moved: glide
        if (node.userData.lying !== p.lying) {
          const model = node.children[0];
          model.rotation.z = p.lying ? Math.PI / 2 : 0;
          model.children[0].rotation.y = p.lying ? Math.PI / 2 : 0;
          node.userData.lying = p.lying;
        }
        const from = node.position.clone(), r0 = node.rotation.y, r1 = p.rotY || 0;
        this.anims.push({ t0: performance.now(), dur: 420, step: (e) => { node.position.lerpVectors(from, target, e); node.rotation.y = r0 + (r1 - r0) * e; } });
      }
    });
    [...this.itemNodes.keys()].forEach((key) => {
      if (keep.has(key)) return;
      const node = this.itemNodes.get(key);
      this.itemNodes.delete(key);
      const from = node.position.clone(), to = from.clone().add(new THREE.Vector3(0, 22, 0));
      node.traverse((m) => { if (m.isMesh) { m.material = m.material.clone(); m.material.transparent = true; } });
      this.anims.push({ t0: performance.now(), dur: 380, step: (e) => {
        node.position.lerpVectors(from, to, e);
        node.traverse((m) => { if (m.isMesh) m.material.opacity = 1 - e; });
      }, done: () => this.root.remove(node) });
    });
  }

  /* ---- camera ---- */
  frame(view = 'hero', instant = false) {
    if (!this.box) return;
    const b = this.box, span = Math.max(this.rowWidth ? this.rowWidth * 0.85 : 0, b.w, b.d, b.h * 1.15);
    const dist = (span * 2.0 + 24) * Math.max(1, 1.55 / this.camera.aspect);
    const target = new THREE.Vector3(0, Math.min(b.h, 30) * 0.42, 0);
    const views = {
      hero: new THREE.Vector3(-dist * 0.42, dist * 0.55, dist * 0.82),
      front: new THREE.Vector3(-dist * 0.18, dist * 0.3, dist),
      top: new THREE.Vector3(0.01, dist * 1.08, 0.6),
      side: new THREE.Vector3(dist * 0.95, dist * 0.28, dist * 0.2),
    };
    const to = views[view].clone().add(target);
    if (instant || !this.controls) {
      this.camera.position.copy(to); this.camera.lookAt(target);
      if (this.controls) this.controls.target.copy(target);
      return;
    }
    this.camAnim = { t0: performance.now(), dur: 900, from: this.camera.position.clone(), to,
      tFrom: this.controls.target.clone(), tTo: target };
  }

  setAutoRotate(on) { if (this.controls) this.controls.autoRotate = on; }

  /* ---- picking ---- */
  _pick(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const hits = this.raycaster.intersectObjects([...this.itemNodes.values()], true);
    if (!hits.length) return null;
    let o = hits[0].object;
    while (o && !o.userData.key) o = o.parent;
    return o;
  }
  _hover(e) {
    const o = this._pick(e);
    this.renderer.domElement.style.cursor = o ? 'pointer' : 'grab';
    this.onHover(o ? o.userData : null, e);
  }
  _click(e) { const o = this._pick(e); if (o) this.onPick(o.userData); }

  /* ---- snapshot (offscreen stage only) ---- */
  snapshot(box, placements, w = 520, h = 400) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.setBox(box); this.anims = [];
    this.boxGroup.scale.setScalar(1);
    this.setItems(placements, false);
    this.frame('hero', true);
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL('image/jpeg', 0.86);
  }
}

// Thumbnail of one item, rendered by the offscreen stage.
Stage.prototype.snapshotItem = function (item, w = 240, h = 320) {
  this.renderer.setSize(w, h, false);
  this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  if (this.boxGroup) { this.root.remove(this.boxGroup); this.boxGroup = null; }
  if (this.dims) { this.root.remove(this.dims); this.dims = null; }
  this.itemNodes.forEach((n) => this.root.remove(n)); this.itemNodes.clear();
  this.anims = [];
  const flat = item.style === 'flat' || item.style === 'bar';
  this.setItems([{ key: 't', id: item.id, x: 0, z: 0, rotY: 0, lying: false, fh: item.h }], false);
  const span = Math.max(item.h, item.w * 1.3);
  const target = new THREE.Vector3(0, item.h * 0.5, 0);
  const dist = span * 2.35 + 4;
  this.camera.position.set(dist * 0.28, item.h * 0.5 + dist * (flat ? 0.45 : 0.22), dist);
  this.camera.lookAt(target);
  this.renderer.render(this.scene, this.camera);
  return this.renderer.domElement.toDataURL('image/png');
};
