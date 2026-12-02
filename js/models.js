// 3D models for bottles, add-ons and boxes. 1 unit = 1 cm. Every builder returns a Group
// centred on its own bounding box (x/z centre, y centre), standing upright.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const texLoader = new THREE.TextureLoader();
const texCache = new Map();
let PROFILES = {};
let maxAniso = 8;

export function setProfiles(p) { PROFILES = p || {}; }
export function setAnisotropy(a) { maxAniso = a; }

function loadTex(url) {
  if (texCache.has(url)) return texCache.get(url);
  const t = texLoader.load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  texCache.set(url, t);
  return t;
}

/* ---------- canvas helpers ---------- */
const FONT_HE = '"Frank Ruhl Libre", serif';
const FONT_LAT = '"Merriweather", serif';

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.direction = 'rtl';
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  return t;
}

function noise(g, w, h, alpha = 0.06, step = 2) {
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
    const v = Math.random();
    g.fillStyle = `rgba(${v > 0.5 ? 255 : 0},${v > 0.5 ? 255 : 0},${v > 0.5 ? 255 : 0},${alpha * Math.random()})`;
    g.fillRect(x, y, step, step);
  }
}

function woodTex(base = '#c9a77a', dark = '#9c7a4f') {
  return canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(110,75,40,${0.05 + Math.random() * 0.12})`;
      g.lineWidth = 0.6 + Math.random() * 2.2;
      const y = Math.random() * h;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) g.lineTo(x, y + Math.sin(x / 60 + i) * 3);
      g.stroke();
    }
    g.fillStyle = dark; g.globalAlpha = 0.08; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
    noise(g, w, h, 0.05);
  });
}

/* ---------- materials ---------- */
const M = {
  glassClear: () => new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, transmission: 0.92, thickness: 0.4, ior: 1.5, transparent: true, opacity: 1 }),
  metal: (c = 0xcfcfcf, r = 0.25) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.9, roughness: r }),
  matte: (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r }),
};

/* ---------- bottles ---------- */
const GENERIC_PROFILE = (() => { // Bordeaux bottle, bottom -> top, normalised radius
  const r = [];
  for (let k = 0; k < 120; k++) {
    const t = k / 119;
    let v;
    if (t < 0.02) v = 0.92 + t * 4;
    else if (t < 0.64) v = 1;
    else if (t < 0.76) { const s = (t - 0.64) / 0.12; v = 1 - (1 - 0.31) * (0.5 - 0.5 * Math.cos(Math.PI * s)); }
    else if (t < 0.97) v = 0.31 - (t - 0.76) * 0.25;
    else v = 0.33;
    r.push(v);
  }
  return { aspect: 0.25, r };
})();

const GLASS = { red: 0x1b0f0d, white: 0xb9c39a, rose: 0xe6a99a, orange: 0xdda55c, gin: 0xe9eee8 };

function latheFromProfile(prof, R, H, seg = 64) {
  const pts = [];
  const n = prof.r.length;
  pts.push(new THREE.Vector2(0.0001, 0));
  for (let k = 0; k < n; k++) pts.push(new THREE.Vector2(Math.max(0.05, prof.r[k] * R), (k / (n - 1)) * H));
  pts.push(new THREE.Vector2(0.0001, H));
  const geo = new THREE.LatheGeometry(pts, seg);
  // planar front projection: the photo is a front view of the bottle
  const pos = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    uv.setXY(i, 0.5 + (x / (2 * R)) * 0.94, 0.004 + (y / H) * 0.992);
  }
  geo.computeVertexNormals();
  return geo;
}

function labelTexture(item) {
  const glass = '#' + (GLASS[item.style] ?? 0x333333).toString(16).padStart(6, '0');
  return canvasTex(256, 1024, (g, w, h) => {
    g.fillStyle = glass; g.fillRect(0, 0, w, h);
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, 'rgba(0,0,0,.35)'); grad.addColorStop(0.35, 'rgba(255,255,255,.12)'); grad.addColorStop(1, 'rgba(0,0,0,.35)');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    // label
    g.fillStyle = '#f1ece0'; g.fillRect(18, h * 0.16, w - 36, h * 0.36);
    g.fillStyle = '#b2955b'; g.fillRect(18, h * 0.16, w - 36, 6);
    g.fillStyle = '#1b1b1b'; g.textAlign = 'center';
    g.font = `italic 700 34px ${FONT_LAT}`; g.fillText(item.brand === 'maia' ? 'MAIA' : 'TULIP', w / 2, h * 0.27);
    g.font = `500 30px ${FONT_HE}`;
    wrap(g, item.name, w / 2, h * 0.36, w - 60, 36);
    // capsule
    g.fillStyle = item.style === 'red' ? '#1a1a1a' : '#d9d6cf'; g.fillRect(0, h * 0.9, w, h * 0.1);
  });
}

function wrap(g, text, x, y, maxW, lh) {
  const words = String(text).split(' ');
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (g.measureText(t).width > maxW && line) { g.fillText(line, x, y); y += lh; line = w; } else line = t;
  }
  g.fillText(line, x, y);
}

export function buildBottle(item) {
  const R = Math.max(item.w, item.d) / 2, H = item.h;
  const prof = (item.img && PROFILES[item.img]) || GENERIC_PROFILE;
  const geo = latheFromProfile(prof, R, H);
  const map = item.img ? loadTex(`img/tex/${item.img}.jpg`) : labelTexture(item);
  const mat = new THREE.MeshPhysicalMaterial({ map, roughness: 0.42, metalness: 0.0, clearcoat: 0.45, clearcoatRoughness: 0.2, envMapIntensity: 0.6 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.position.y = -H / 2;
  const g = new THREE.Group(); g.add(mesh);
  return g;
}

/* ---------- add-ons ---------- */
function centered(group, h) { group.children.forEach((c) => (c.position.y -= h / 2)); return group; }
function shadowAll(o) { o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; }

function jar(item, fill, lid = 0xb2955b, labelText) {
  const R = item.w / 2, H = item.h, g = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H * 0.84, 48, 1, true), M.glassClear());
  glass.position.y = H * 0.42;
  const content = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.94, R * 0.94, H * 0.72, 48), M.matte(fill, 0.55));
  content.position.y = H * 0.37;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.02, R * 1.02, H * 0.16, 48), M.metal(lid, 0.35));
  cap.position.y = H * 0.92;
  const lab = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.005, R * 1.005, H * 0.34, 48, 1, true, -Math.PI * 0.45, Math.PI * 0.9),
    new THREE.MeshStandardMaterial({ map: textLabel(labelText || item.name, '#f3eee2'), roughness: 0.85 }));
  lab.position.y = H * 0.42;
  g.add(content, glass, cap, lab);
  return centered(g, H);
}

function textLabel(text, bg = '#f3eee2', fg = '#1b1b1b', w = 512, h = 220) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = '#b2955b'; g.fillRect(0, 0, w, 5); g.fillRect(0, h - 5, w, 5);
    g.fillStyle = fg; g.textAlign = 'center'; g.font = `500 44px ${FONT_HE}`;
    wrap(g, text, w / 2, h / 2 + 4, w - 40, 50);
  });
}

function printedBox(item, bg, fg, title) {
  const map = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h); noise(g, w, h, 0.05);
    g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(26, 26, w - 52, h - 52);
    g.fillStyle = fg; g.textAlign = 'center'; g.font = `500 44px ${FONT_HE}`;
    wrap(g, title || item.name, w / 2, h / 2 - 10, w - 90, 54);
  });
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.7 });
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(item.w, item.h, item.d, 2, 0.2), mat);
  return new THREE.Group().add(mesh);
}

function lathe(points, mat, seg = 40) {
  return new THREE.Mesh(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg), mat);
}

export function buildAddon(item) {
  const H = item.h, W = item.w, D = item.d;
  let g;
  switch (item.style) {
    case 'tin': {
      return buildBottle({ ...item, img: 'maia_oil' });
    }
    case 'jug': {
      const R = W / 2;
      const glassM = new THREE.MeshPhysicalMaterial({ color: 0xd8e2c4, roughness: 0.08, transmission: 0.75, thickness: 0.6, transparent: true });
      const body = lathe([[0.01, 0], [R * 0.95, 0], [R, H * 0.08], [R, H * 0.55], [R * 0.75, H * 0.72], [R * 0.34, H * 0.8], [R * 0.32, H * 0.94], [0.01, H * 0.94]], glassM, 48);
      const oil = lathe([[0.01, 0.2], [R * 0.9, 0.2], [R * 0.93, H * 0.55], [R * 0.7, H * 0.68], [0.01, H * 0.68]], M.matte(0x8a8a1e, 0.3), 48);
      const cork = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.33, R * 0.3, H * 0.08, 24), M.matte(0xb08a5a, 0.9));
      cork.position.y = H * 0.96;
      g = new THREE.Group().add(oil, body, cork);
      return shadowAll(centered(g, H));
    }
    case 'box': {
      const dark = item.id.includes('dark');
      g = printedBox(item, dark ? '#3a2219' : '#6b4127', '#d9b98a', dark ? 'שוקולד מריר · מלח ים' : 'שוקולד חלב · אגוזי לוז');
      return shadowAll(g);
    }
    case 'bar': {
      g = printedBox({ ...item, h: item.d, d: item.h }, '#4a2a1d', '#d9b98a', 'שוקולד');
      return shadowAll(g);
    }
    case 'jar': {
      const map = { jar_honey: [0xd08a1c, 0xb2955b, 'דבש'], jar_spices: [0x9a4a2a, 0x2b2b2b, 'תבלינים'],
        jar_tea: [0x7a2032, 0xb2955b, 'חליטת פירות'], jar_haroset: [0x5a3320, 0x2b2b2b, 'חרוסת'] }[item.id] || [0x885533, 0xb2955b];
      return shadowAll(jar(item, map[0], map[1], map[2]));
    }
    case 'coasters': {
      g = new THREE.Group();
      const n = 4, t = D / n;
      const wood = new THREE.MeshStandardMaterial({ map: woodTex('#cfb08a'), roughness: 0.8 });
      for (let i = 0; i < n; i++) {
        const c = new THREE.Mesh(new RoundedBoxGeometry(W, t * 0.92, H, 2, 0.4), wood);
        c.position.y = -D / 2 + t * (i + 0.5);
        g.add(c);
      }
      // stand on edge: height axis = H
      g.rotation.x = Math.PI / 2;
      return shadowAll(new THREE.Group().add(g));
    }
    case 'flat': {
      const isHamsa = item.id === 'hamsa';
      const map = canvasTex(512, 1024, (c, w, h) => {
        c.fillStyle = isHamsa ? '#f2ece0' : '#efe9dc'; c.fillRect(0, 0, w, h);
        if (isHamsa) {
          c.fillStyle = '#e07a2e';
          c.beginPath(); c.moveTo(w / 2, h * 0.78);
          c.bezierCurveTo(w * 0.05, h * 0.5, w * 0.2, h * 0.25, w / 2, h * 0.38);
          c.bezierCurveTo(w * 0.8, h * 0.25, w * 0.95, h * 0.5, w / 2, h * 0.78); c.fill();
        } else {
          for (let i = 0; i < 6; i++) { c.fillStyle = ['#b2955b', '#eba188', '#bdd3de', '#aca4c1', '#c9f0e3', '#58595b'][i]; c.beginPath(); c.arc(w * (0.3 + (i % 2) * 0.4), h * (0.2 + Math.floor(i / 2) * 0.28), 70, 0, 7); c.fill(); }
        }
      });
      const m = new THREE.Mesh(new RoundedBoxGeometry(W, H, Math.max(D, 0.3), 2, 0.1), new THREE.MeshStandardMaterial({ map, roughness: 0.6 }));
      return shadowAll(new THREE.Group().add(m));
    }
    case 'grinder': {
      const R = W / 2;
      const body = lathe([[0.01, 0], [R, 0], [R, H * 0.7], [R * 0.96, H * 0.72], [0.01, H * 0.72]], M.metal(0xd5d5d5, 0.3));
      const top = lathe([[0.01, H * 0.72], [R * 0.96, H * 0.72], [R, H * 0.98], [0.01, H]], M.matte(0x1d1d1d, 0.5));
      g = new THREE.Group().add(body, top);
      return shadowAll(centered(g, H));
    }
    case 'candle': {
      const R = W / 2;
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 48, 1, true), M.glassClear());
      glass.position.y = H / 2;
      const wax = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.93, R * 0.93, H * 0.7, 48), M.matte(0xf1e7d0, 0.9));
      wax.position.y = H * 0.35;
      const lab = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.01, R * 1.01, H * 0.36, 48, 1, true, -Math.PI * 0.4, Math.PI * 0.8),
        new THREE.MeshStandardMaterial({ map: textLabel('HOPE · וניל', '#1f1f1f', '#e2dbc6'), roughness: 0.8 }));
      lab.position.y = H * 0.45;
      g = new THREE.Group().add(wax, glass, lab);
      return shadowAll(centered(g, H));
    }
    case 'bouquet': {
      g = new THREE.Group();
      const stemM = M.matte(0x8c7a52, 0.9);
      const tones = [0xd8b47a, 0xc98e6a, 0xe7d7b5, 0xa86b4c, 0xbfa37a, 0x9e8f6a];
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * W * 0.22;
        const len = H * (0.55 + Math.random() * 0.4);
        const s = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, len, 6), stemM);
        const tilt = 0.08 + Math.random() * 0.12;
        s.position.set(Math.cos(a) * r * 0.4, len / 2, Math.sin(a) * r * 0.4);
        s.rotation.set(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt);
        const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6 + Math.random() * 1.1, 1), M.matte(tones[i % tones.length], 0.95));
        head.position.set(Math.cos(a) * (r + len * tilt), len * 0.98, Math.sin(a) * (r + len * tilt));
        g.add(s, head);
      }
      const wrapM = new THREE.Mesh(new THREE.ConeGeometry(W * 0.22, H * 0.4, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xd8c4a0, roughness: 0.95, side: THREE.DoubleSide }));
      wrapM.rotation.x = Math.PI; wrapM.position.y = H * 0.2;
      g.add(wrapM);
      return shadowAll(centered(g, H));
    }
    case 'stick': {
      const R = W / 2;
      const wood = new THREE.MeshStandardMaterial({ map: woodTex('#c7a477'), roughness: 0.75 });
      const m = lathe([[0.01, 0], [R * 0.9, 0], [R, H * 0.05], [R * 0.95, H * 0.3], [R * 0.5, H * 0.45], [R * 0.45, H * 0.95], [0.01, H]], wood, 24);
      return shadowAll(centered(new THREE.Group().add(m), H));
    }
    case 'spoons': {
      g = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ map: woodTex('#b98d5e'), roughness: 0.7 });
      for (let i = 0; i < 2; i++) {
        const handle = new THREE.Mesh(new RoundedBoxGeometry(1.2, H * 0.68, 0.6, 2, 0.25), wood);
        handle.position.set((i - 0.5) * W * 0.42, H * 0.34, 0);
        const bowl = new THREE.Mesh(new THREE.SphereGeometry(W * 0.2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), wood);
        bowl.scale.set(1, 0.5, 0.55); bowl.rotation.x = Math.PI / 2;
        bowl.position.set((i - 0.5) * W * 0.42, H * 0.84, 0);
        g.add(handle, bowl);
      }
      return shadowAll(centered(g, H));
    }
    case 'knife': {
      const blade = new THREE.Mesh(new RoundedBoxGeometry(Math.max(W, 1.2), H * 0.55, 0.15, 2, 0.05), M.metal(0xe3e3e3, 0.18));
      blade.position.y = H * 0.725;
      const handle = new THREE.Mesh(new RoundedBoxGeometry(Math.max(W, 1.2) * 0.9, H * 0.45, Math.max(D, 1.2), 2, 0.3), M.matte(0x1c1c1c, 0.5));
      handle.position.y = H * 0.225;
      return shadowAll(centered(new THREE.Group().add(blade, handle), H));
    }
    case 'tumbler': {
      const R = W / 2;
      const m = lathe([[0.01, 0], [R * 0.82, 0], [R, H * 0.55], [R * 0.92, H], [R * 0.88, H], [R * 0.94, H * 0.55], [R * 0.76, 0.5], [0.01, 0.5]], M.glassClear(), 48);
      g = new THREE.Group().add(m);
      if (item.id === 'tumbler_maia') {
        const lab = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.985, R * 0.9, H * 0.18, 48, 1, true, -0.5, 1), new THREE.MeshBasicMaterial({ map: textLabel('MAIA', 'rgba(0,0,0,0)', '#eba188', 256, 110), transparent: true }));
        lab.position.y = H * 0.45; g.add(lab);
      }
      return shadowAll(centered(g, H));
    }
    case 'stemglass': {
      const R = W / 2;
      const m = lathe([[0.01, 0], [R * 0.75, 0], [R * 0.7, 0.3], [0.35, 0.6], [0.3, H * 0.42], [R * 0.6, H * 0.5], [R, H * 0.72], [R * 0.82, H], [R * 0.78, H], [R * 0.94, H * 0.72], [R * 0.56, H * 0.52], [0.01, H * 0.48]], M.glassClear(), 48);
      return shadowAll(centered(new THREE.Group().add(m), H));
    }
    case 'teaspoon': {
      const m = lathe([[0.01, 0], [W * 0.45, H * 0.02], [W * 0.5, H * 0.12], [W * 0.3, H * 0.24], [0.2, H * 0.3], [0.2, H], [0.01, H]], M.metal(0xd9d9d9, 0.2), 24);
      return shadowAll(centered(new THREE.Group().add(m), H));
    }
    case 'tonic': {
      const prof = { aspect: 0.27, r: Array.from({ length: 60 }, (_, k) => { const t = k / 59; return t < 0.62 ? 1 : t < 0.8 ? 1 - (t - 0.62) / 0.18 * 0.55 : 0.45; }) };
      const map = canvasTex(256, 512, (c, w, h) => {
        c.fillStyle = '#dfe7dc'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#16354a'; c.fillRect(0, h * 0.28, w, h * 0.3);
        c.fillStyle = '#f3eee2'; c.textAlign = 'center'; c.font = `italic 700 36px ${FONT_LAT}`; c.fillText('TONIC', w / 2, h * 0.45);
        c.fillStyle = '#b2955b'; c.fillRect(0, h * 0.86, w, h * 0.14);
      });
      const geo = latheFromProfile(prof, W / 2, H, 40);
      const mesh = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ map, roughness: 0.25, clearcoat: 0.7 }));
      mesh.position.y = -H / 2;
      return shadowAll(new THREE.Group().add(mesh));
    }
    default: {
      const m = new THREE.Mesh(new RoundedBoxGeometry(W, H, D, 2, 0.3), M.matte(0xbcae94));
      return shadowAll(new THREE.Group().add(m));
    }
  }
}

export function buildItem(item) {
  const g = item.kind === 'wine' ? buildBottle(item) : buildAddon(item);
  g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
  g.userData.itemId = item.id;
  return g;
}

/* ---------- boxes ---------- */
const BOX_LOOK = {
  tulip: { face: '#141414', inner: '#2a2623', ink: '#b2955b', word: 'TULIP' },
  maia: { face: '#eba188', inner: '#f3d9cc', ink: '#ffffff', word: 'MAIA' },
};

function boxFaceTex(look, w, h, withWord) {
  return canvasTex(512, Math.max(64, Math.round(512 * h / w)), (g, cw, ch) => {
    g.fillStyle = look.face; g.fillRect(0, 0, cw, ch); noise(g, cw, ch, 0.04);
    if (withWord) {
      g.fillStyle = look.ink; g.textAlign = 'center';
      g.font = `italic 700 ${Math.round(Math.min(cw, ch) * 0.2)}px ${FONT_LAT}`;
      g.fillText(look.word, cw / 2, ch / 2 + Math.min(cw, ch) * 0.07);
    }
  });
}

// Open-top rigid box with a front cut-away so the customer sees inside.
export function buildBox(box, opts = {}) {
  const g = new THREE.Group();
  const W = box.w, D = box.d, H = box.h, t = 0.35;
  const cut = opts.cutaway !== false;
  let faceMat, innerMat, wordMat;

  if (box.style === 'crate' || box.style === 'basket') {
    const isCrate = box.style === 'crate';
    const wood = isCrate ? new THREE.MeshStandardMaterial({ map: woodTex('#d2b48c'), roughness: 0.78 })
      : new THREE.MeshStandardMaterial({ map: weaveTex(), roughness: 0.95 });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(W + 2 * t, 0.8, D + 2 * t), wood);
    floor.position.y = -0.4; g.add(floor);
    if (isCrate) {
      const slats = 3, gap = 0.9, sh = (H - gap * (slats - 1)) / slats;
      for (let s = 0; s < slats; s++) {
        const y = s * (sh + gap) + sh / 2;
        const lowFront = cut && s > 0;
        [[0, D / 2 + t, W + 2 * t, 1.1], [0, -D / 2 - t, W + 2 * t, 1.1]].forEach(([x, z, len, th], i) => {
          if (i === 0 && lowFront) return;
          const m = new THREE.Mesh(new THREE.BoxGeometry(len, sh, th), wood); m.position.set(x, y, z); g.add(m);
        });
        [-1, 1].forEach((sx) => {
          const m = new THREE.Mesh(new THREE.BoxGeometry(1.1, sh, D + 2 * t), wood);
          m.position.set(sx * (W / 2 + t), y, 0); g.add(m);
        });
      }
      [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(1.6, H + 0.6, 1.6), wood);
        post.position.set(sx * (W / 2 + t), H / 2, sz * (D / 2 + t)); g.add(post);
      }));
    } else {
      const wallH = H;
      const walls = [[0, D / 2, W, 1.0, true], [0, -D / 2, W, 1.0, false]];
      walls.forEach(([x, z, len, th, front]) => {
        const h = front && cut ? wallH * 0.45 : wallH;
        const m = new THREE.Mesh(new RoundedBoxGeometry(len + 2, h, th, 2, 0.45), wood);
        m.position.set(x, h / 2, z); g.add(m);
      });
      [-1, 1].forEach((sx) => {
        const m = new THREE.Mesh(new RoundedBoxGeometry(1.0, wallH, D + 2, 2, 0.45), wood);
        m.position.set(sx * (W / 2 + 0.5), wallH / 2, 0); g.add(m);
        const handle = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.45, 10, 24, Math.PI), M.matte(0x8a6e4b, 0.8));
        handle.position.set(sx * (W / 2 + 0.5), wallH, 0); handle.rotation.y = Math.PI / 2; g.add(handle);
      });
    }
    return shadowAll(g);
  }

  const look = BOX_LOOK[box.brand] || BOX_LOOK.tulip;
  if (box.style === 'bag') {
    faceMat = new THREE.MeshStandardMaterial({ map: kraftTex(look), roughness: 0.92 });
    innerMat = M.matte(0xb08e62, 0.95);
  } else {
    faceMat = new THREE.MeshStandardMaterial({ map: boxFaceTex(look, W, H, false), roughness: 0.65 });
    innerMat = M.matte(new THREE.Color(look.inner), 0.9);
  }
  wordMat = new THREE.MeshStandardMaterial({ map: box.style === 'bag' ? kraftTex(look, true) : boxFaceTex(look, W, H, true), roughness: 0.65 });

  const floor = new THREE.Mesh(new THREE.BoxGeometry(W + 2 * t, t, D + 2 * t), innerMat);
  floor.position.y = -t / 2; g.add(floor);
  const frontH = cut ? Math.min(H * 0.32, 9) : H;
  const back = new THREE.Mesh(new THREE.BoxGeometry(W + 2 * t, H, t), [faceMat, faceMat, faceMat, faceMat, innerMat, wordMat]);
  back.position.set(0, H / 2, -D / 2 - t / 2);
  const frontWord = new THREE.MeshStandardMaterial({ map: box.style === 'bag' ? kraftTex(look, true) : boxFaceTex(look, W, frontH, true), roughness: 0.65 });
  const front = new THREE.Mesh(new THREE.BoxGeometry(W + 2 * t, frontH, t), [faceMat, faceMat, faceMat, faceMat, frontWord, innerMat]);
  front.position.set(0, frontH / 2, D / 2 + t / 2);
  g.add(back, front);
  [-1, 1].forEach((sx) => {
    const side = new THREE.Mesh(new THREE.BoxGeometry(t, H, D), [faceMat, innerMat, faceMat, faceMat, faceMat, faceMat]);
    if (sx < 0) side.material = [innerMat, faceMat, faceMat, faceMat, faceMat, faceMat];
    side.position.set(sx * (W / 2 + t / 2), H / 2, 0); g.add(side);
  });
  // dividers between slots
  if (box.slots && box.slots.length > 1 && box.style !== 'bag') {
    let x = -W / 2;
    box.slots.slice(0, -1).forEach((c) => {
      x += c[0];
      const dv = new THREE.Mesh(new THREE.BoxGeometry(0.2, H * 0.55, D), innerMat);
      dv.position.set(x, H * 0.275, 0); g.add(dv);
    });
  }
  // lid leaning open behind the box
  if (box.style !== 'bag') {
    const lidT = 0.4;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(W + 2 * t + 0.4, D + 2 * t + 0.4, lidT), [faceMat, faceMat, faceMat, faceMat, wordMat, innerMat]);
    const hinge = new THREE.Group();
    hinge.position.set(0, H, -D / 2 - t);
    lid.position.set(0, (D + 2 * t) / 2, -lidT / 2);
    hinge.rotation.x = -0.32;
    hinge.add(lid); g.add(hinge);
  } else {
    [-1, 1].forEach((sz) => {
      const handle = new THREE.Mesh(new THREE.TorusGeometry(Math.min(W, 10) * 0.28, 0.18, 8, 24, Math.PI), M.matte(0x2b2016, 0.9));
      handle.position.set(0, H, sz * (D / 2 + t * 0.6)); g.add(handle);
    });
  }
  return shadowAll(g);
}

function kraftTex(look, withWord = false) {
  return canvasTex(512, 768, (g, w, h) => {
    g.fillStyle = '#b8936a'; g.fillRect(0, 0, w, h); noise(g, w, h, 0.09, 2);
    for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(80,55,30,${Math.random() * 0.06})`; g.beginPath(); g.moveTo(0, Math.random() * h); g.lineTo(w, Math.random() * h); g.stroke(); }
    if (withWord) {
      g.fillStyle = '#1b1b1b'; g.textAlign = 'center'; g.font = `italic 700 96px ${FONT_LAT}`;
      g.fillText(look.word, w / 2, h * 0.45);
    }
  });
}

function weaveTex() {
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#d9c9a8'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 8) {
      g.fillStyle = ((x + y) / 8) % 2 ? 'rgba(120,95,60,.18)' : 'rgba(255,255,255,.12)'; g.fillRect(x, y, 8, 8);
    }
    noise(g, w, h, 0.06);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 2);
  return t;
}

/* ---------- dimension lines ---------- */
export function buildDimensions(box) {
  const g = new THREE.Group();
  const W = box.w, D = box.d, H = box.h, off = 3.2;
  const mat = new THREE.LineBasicMaterial({ color: 0x7a6a4a, transparent: true, opacity: 0.85 });
  const line = (a, b) => g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), mat));
  const tick = (p, dir) => line(p.clone().addScaledVector(dir, -0.8), p.clone().addScaledVector(dir, 0.8));
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // width along the front
  const a = V(-W / 2, 0, D / 2 + off), b = V(W / 2, 0, D / 2 + off);
  line(a, b); tick(a, V(0, 0, 1)); tick(b, V(0, 0, 1));
  g.add(label(fmt(W), V(0, 0.2, D / 2 + off + 2.2)));
  // depth along the right side
  const c = V(W / 2 + off, 0, -D / 2), d = V(W / 2 + off, 0, D / 2);
  line(c, d); tick(c, V(1, 0, 0)); tick(d, V(1, 0, 0));
  g.add(label(fmt(D), V(W / 2 + off + 3, 0.2, 0)));
  // height on the left back corner
  const e = V(-W / 2 - off, 0, -D / 2), f = V(-W / 2 - off, H, -D / 2);
  line(e, f); tick(e, V(1, 0, 0)); tick(f, V(1, 0, 0));
  g.add(label(fmt(H), V(-W / 2 - off - 3, H / 2, -D / 2)));
  return g;
}

function fmt(n) { return Math.round(n * 10) / 10; }

function label(num, pos) {
  // number on the right, unit on the left (Hebrew order), drawn separately to avoid bidi issues
  const tex = canvasTex(256, 80, (g, w, h) => {
    g.fillStyle = 'rgba(250,247,240,.92)'; g.fillRect(8, 12, w - 16, h - 24);
    g.strokeStyle = '#b2955b'; g.lineWidth = 2; g.strokeRect(8, 12, w - 16, h - 24);
    g.direction = 'ltr'; g.fillStyle = '#2b2b2b';
    g.font = `500 34px ${FONT_HE}`;
    const unit = 'ס"מ', gap = 10;
    const nw = g.measureText(String(num)).width, uw = g.measureText(unit).width;
    const x0 = (w - nw - uw - gap) / 2, y = h / 2 + 12;
    g.textAlign = 'left';
    g.fillText(unit, x0, y);
    g.fillText(String(num), x0 + uw + gap, y);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(7.2, 2.25, 1); s.position.copy(pos); s.renderOrder = 10;
  return s;
}

// Load every photo texture before snapshots, so thumbnails never render blank.
export async function preloadTextures(keys) {
  await Promise.all([...new Set(keys)].map(async (k) => {
    const url = `img/tex/${k}.jpg`;
    if (texCache.has(url) && texCache.get(url).image) return;
    const t = await texLoader.loadAsync(url);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
    texCache.set(url, t);
  }));
}
