// 3D models of the boxes, bottles and add-ons. 1 unit = 1 cm.
// Every model stands on y = 0, centred on x and z, with its label towards +z.
// All prints are cut from Tulip's own product photos (tools/make_labels.py, tools/make_flats.py).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

let ANISO = 8, LABELS = {};
export const setAnisotropy = (a) => { ANISO = a; };
export const setLabels = (l) => { LABELS = l; };

/* ---------- textures ---------- */
const loader = new THREE.TextureLoader(), cache = new Map();
export function tex(url, repeat) {
  const key = url + (repeat || '');
  if (!cache.has(key)) cache.set(key, loader.loadAsync(url).then((t) => {
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ANISO;
    if (repeat) { t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.repeat.set(...repeat); }
    return t;
  }).catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key);
}
const lab = (name, repeat) => tex(`img/lab/${name}.webp`, repeat);
function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ANISO;
  return t;
}
// Repeatable random numbers, so that a model looks the same on every visit.
function rng(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646; }

/* ---------- materials ---------- */
const std = (o) => new THREE.MeshStandardMaterial(o);
const metal = (color, roughness = 0.3) => std({ color, metalness: 1, roughness });
// Glass: no direct specular (the moving sun would leave white dots) and darker edges, like a real bottle.
function glass(o, edge = 0) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.03, transmission: 1, ior: 1.4, thickness: 1, ...o });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.;')
      .replace('#include <transmission_fragment>', `#include <transmission_fragment>\ntotalDiffuse *= 1. - ${edge.toFixed(2)} * pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.5);`);
  };
  m.customProgramCacheKey = () => 'glass' + edge;
  return m;
}
const darkGlass = (color) => { const m = glass({ color, transmission: 0, ior: 1.52, envMapIntensity: 1.25 }); return m; };

/* ---------- geometry helpers ---------- */
function mesh(g, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; }
const lathe = (pts, m, seg = 96) => mesh(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y)), seg), m);
const smooth = (pts, n = 140) => new THREE.SplineCurve(pts.map((p) => new THREE.Vector2(...p))).getPoints(n).map((p) => [p.x, p.y]);
const slab = (w, h, d, r, m) => mesh(new RoundedBoxGeometry(w, h, d, 4, r), m, 0, h / 2, 0);
function face(m, w, h, x, y, z, ry = 0, rx = 0) { const f = mesh(new THREE.PlaneGeometry(w, h), m, x, y, z); f.rotation.set(rx, ry, 0, 'YXZ'); f.castShadow = false; return f; }
const group = (...c) => { const g = new THREE.Group(); g.add(...c.filter(Boolean)); return g; };

// Put a label back on a cylinder. The photo column u is the sine of the angle, so nothing is stretched.
function wrap(map, R, s0, s1, y0, y1, o = {}) {
  const a = Math.asin(s0), b = Math.asin(s1), n = 72, pos = [], uv = [], nor = [], idx = [];
  for (let i = 0; i <= n; i++) {
    const t = a + ((b - a) * i) / n, q = t + (o.rot || 0);
    for (const k of [0, 1]) { pos.push(R * Math.sin(q), y0 + (y1 - y0) * k, R * Math.cos(q)); nor.push(Math.sin(q), 0, Math.cos(q)); uv.push((Math.sin(t) - s0) / (s1 - s0), k); }
    if (i < n) { const v = i * 2; idx.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  const m = mesh(g, std({ map, roughness: o.rough ?? 0.8, color: o.color ?? 0xffffff, side: 2, alphaTest: map ? 0.5 : 0, metalness: o.metalness || 0 }));
  m.castShadow = !!o.shadow;
  return m;
}
async function labels(id, R, H, o) {
  return Promise.all((LABELS[id] || []).map(async (l, i) => wrap(await lab(`${id}_${i}`), R, l.s0, l.s1, l.y0 * H, l.y1 * H, o)));
}
// A plain name label for a product that has no photo yet. It shows the name only and imitates no real label.
function nameLabel(text, bg = '#f1efea') {
  return canvas(640, 420, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = '#2b2a28'; g.textAlign = 'center'; g.direction = 'rtl';
    const words = text.replace(/\s\d+ מ"ל/, '').split(' '), lines = [''];
    g.font = '600 74px "Noto Sans Hebrew", Arial';
    words.forEach((x) => { const t = (lines[lines.length - 1] + ' ' + x).trim(); if (g.measureText(t).width > w * 0.8 && lines[lines.length - 1]) lines.push(x); else lines[lines.length - 1] = t; });
    lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + 26 + (i - (lines.length - 1) / 2) * 88));
  });
}

/* ---------- bottles ---------- */
// Outlines: [radius / body radius, height / bottle height]
const BASE = [[0, 0.036], [0.34, 0.024], [0.7, 0.004], [0.825, 0], [0.925, 0.003], [0.985, 0.014], [1, 0.03]];
const SHAPE = {
  bordeaux: { body: [...BASE, [1, 0.16], [1, 0.38], [1, 0.58], [0.995, 0.628], [0.955, 0.667], [0.853, 0.702], [0.685, 0.729], [0.531, 0.749], [0.453, 0.769], [0.428, 0.795], [0.422, 0.83]], neck: 0.426, foil: 0.803, seam: 0.946, fill: 0.757 },
  reserve: { body: [...BASE, [1, 0.12], [1, 0.27], [1, 0.38], [0.975, 0.45], [0.912, 0.51], [0.80, 0.565], [0.655, 0.617], [0.485, 0.67], [0.39, 0.724], [0.358, 0.785], [0.35, 0.82]], neck: 0.355, foil: 0.784, seam: 0.945 },
  burgundy: { body: [...BASE, [1, 0.12], [1, 0.27], [0.995, 0.392], [0.955, 0.451], [0.865, 0.503], [0.725, 0.554], [0.565, 0.606], [0.425, 0.66], [0.36, 0.71], [0.345, 0.77], [0.342, 0.82]], neck: 0.346, foil: 0.795, seam: 0.947 },
};
const RED = 0x050607, GREY = 0x8d8d8f, BLACK = 0x141416, PAPER = 0xeceae6, CREAM = 0xe9e8e1;
// glass: colour seen through the wine, or dark = opaque; cap = [top, sleeve]
const WINE = {
  white_tulip: ['bordeaux', { glass: 0xd8cf86 }, [GREY, PAPER]],
  white_franc: ['bordeaux', { glass: 0xffae88 }, [GREY, PAPER]],
  white_franc_375: ['bordeaux', { glass: 0xffae88 }, [GREY, PAPER]],
  petite_sirah: ['bordeaux', { dark: RED }, [BLACK, PAPER]],
  cabernet: ['bordeaux', { dark: RED }, [BLACK, PAPER]],
  cabernet_375: ['bordeaux', { dark: RED }, [BLACK, PAPER], 'cabernet'],
  orange: ['bordeaux', { glass: 0xf2b648 }, [0x7d777b, 0xb9b2b6]],
  espero_red: ['bordeaux', { dark: RED }, [BLACK, PAPER]],
  espero_white: ['bordeaux', { glass: 0xb59d4a, full: 1 }, [GREY, PAPER]],
  espero_rose: ['bordeaux', { glass: 0xf5b592 }, [GREY, PAPER]],
  syrah_reserve: ['reserve', { dark: RED }, [BLACK, 0x77777a]],
  franc_merlot_reserve: ['reserve', { dark: RED }, [BLACK, 0xc3beb6]],
  net_sb: ['reserve', { dark: 0x0b0b06 }, [BLACK, 0xe2d8d2]],
  unfold_red: ['burgundy', { dark: RED }, [BLACK, BLACK]],
  mourvedre: ['burgundy', { dark: RED }, [0x2a2a2c, 0xe4e0e8]],
  chardonnay_mata: ['burgundy', { glass: 0xc98f2c, full: 1 }, [BLACK, 0xe6e4ea]],
  black_tulip: ['bordeaux', { dark: RED }, [BLACK, 0x34383d]],
  mare_white: ['burgundy', { glass: 0xa06c20, full: 1 }, [CREAM, CREAM]],
  mare_pink: ['burgundy', { glass: 0xffb780, full: 1 }, [CREAM, CREAM]],
  mare_red: ['burgundy', { dark: RED }, [CREAM, CREAM]],
  mare_nostrum: ['burgundy', { dark: RED }, [0xe3e4da, 0xe3e4da]],
  pg_colombard: ['burgundy', { glass: 0xeed988, full: 1 }, [PAPER, PAPER]],
  pg_grenache: ['burgundy', { glass: 0xa06c20, full: 1 }, [PAPER, PAPER]],
  pg_roussanne: ['burgundy', { glass: 0xa06c20, full: 1 }, [PAPER, PAPER]],
};

async function bottle(item) {
  if (item.id === 'gin') return gin(item);
  const [shape, look, cap, art] = WINE[item.id] || ['bordeaux', { dark: RED }, [BLACK, BLACK]];
  const S = SHAPE[shape], R = Math.max(item.w, item.d) / 2, H = item.h, g = new THREE.Group();
  const line = smooth(S.body, 240).map(([r, y]) => [Math.min(r, 1) * R, y * H]);
  if (look.dark != null) g.add(lathe(line, darkGlass(look.dark)));
  else {
    const wine = (o) => glass({ attenuationColor: new THREE.Color(look.glass), attenuationDistance: 1, envMapIntensity: 1.5, ior: 1.34, emissive: new THREE.Color(look.glass), emissiveIntensity: look.full ? 0.07 : 0.15, ...o }, 0.62);
    const fill = look.full ? 2 : S.fill;
    const cut = line.filter((p) => p[1] <= fill * H);
    const body = lathe(cut, wine()); body.receiveShadow = false; g.add(body);
    if (!look.full) {
      const up = lathe([cut[cut.length - 1], ...line.filter((p) => p[1] > fill * H)], glass({ color: 0xf4f6f2, envMapIntensity: 1.4 }, 0.5)); up.receiveShadow = false;
      g.add(up);
      const c = new THREE.Color(look.glass).multiplyScalar(0.5);
      g.add(mesh(new THREE.CylinderGeometry(cut[cut.length - 1][0] * 0.93, cut[cut.length - 1][0] * 0.97, 0.12, 64), std({ color: c, roughness: 0.2 }), 0, fill * H, 0));
    }
    // the raised glass bottom, seen through the wine
    const deep = new THREE.Color(look.glass).multiplyScalar(0.34);
    g.add(lathe(smooth([[0, 0.062 * H], [R * 0.3, 0.055 * H], [R * 0.62, 0.026 * H], [R * 0.86, 0.008 * H]], 40), std({ color: deep, roughness: 0.25 })));
    g.add(wrap(null, R * 0.975, -0.8, 0.8, (LABELS[item.id] ? Math.min(...LABELS[item.id].map((l) => l.y0)) + 0.02 : 0.15) * H, (LABELS[item.id] ? Math.max(...LABELS[item.id].map((l) => l.y1)) - 0.03 : 0.3) * H, { rot: Math.PI, color: new THREE.Color(look.glass).lerp(new THREE.Color(0xffffff), 0.25) }));
  }
  const n = S.neck * R, f = S.foil * H, s = S.seam * H, t = H;
  g.add(lathe([[n + 0.02, f], [n + 0.03, f + 0.04], [n + 0.015, s]], std({ color: cap[1], roughness: 0.42 })));
  g.add(lathe([[n, s], [n + 0.06, s + 0.06], [n + 0.07, s + 0.14], [n + 0.07, s + 0.36 * (t - s)], [n + 0.03, s + 0.45 * (t - s)], [n + 0.02, s + 0.86 * (t - s)], [n - 0.08, t - 0.04], [n * 0.6, t], [0, t]],
    std({ color: cap[0], roughness: 0.36, metalness: cap[0] === GREY ? 0.25 : 0 })));
  if (LABELS[art || item.id]) {
    if (art) { // the half bottle uses the same print, on the half bottle's own label size
      const l = LABELS.white_franc_375[0], m = (await lab(`${art}_0`)).clone(); m.repeat.x = 0.875; m.offset.x = 0.0625;
      g.add(wrap(m, R + 0.012, l.s0, l.s1, l.y0 * H, l.y1 * H));
    } else g.add(...(await labels(item.id, R + 0.012, H)));
  } else g.add(wrap(nameLabel(item.name), R + 0.012, -0.8, 0.8, 0.13 * H, 0.33 * H));
  return g;
}

async function gin(item) {
  const R = item.w / 2, H = item.h, g = new THREE.Group();
  const out = smooth([[0, 0.012], [0.8, 0.004], [0.95, 0.004], [1, 0.02], [1, 0.3], [1, 0.6], [0.985, 0.66], [0.9, 0.705], [0.72, 0.738], [0.52, 0.765], [0.44, 0.8], [0.42, 0.85], [0.44, 0.885], [0.6, 0.91], [0.64, 0.92]], 200).map(([r, y]) => [Math.min(1, r) * R, y * H]);
  const b = lathe(out, glass({ color: 0xf7f8f5, thickness: 0.8, envMapIntensity: 1.6 }, 0.55)); b.receiveShadow = false;
  const wood = std({ map: await tex('img/lab/wood_light.png', [3, 1]), color: 0xf0c9a8, roughness: 0.55 });
  const cork = canvas(256, 128, (c, w, h) => { const r = rng(4); c.fillStyle = '#c69a62'; c.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { c.fillStyle = ['#8f6334', '#d9b27c', '#a67a45'][(r() * 3) | 0]; c.globalAlpha = 0.6; c.fillRect(r() * w, r() * h, 1 + r() * 5, 1 + r() * 3); } });
  g.add(b, mesh(new THREE.CylinderGeometry(0.655 * R, 0.655 * R, 0.066 * H, 96), wood, 0, 0.962 * H, 0), mesh(new THREE.CylinderGeometry(0.37 * R, 0.35 * R, 0.088 * H, 64), std({ map: cork, roughness: 0.9 }), 0, 0.886 * H, 0));
  g.add(lathe([[0, 0.05 * H], [0.86 * R, 0.05 * H], [0.93 * R, 0.062 * H], [0.86 * R, 0.07 * H], [0, 0.07 * H]], std({ color: 0xb9bdb6, roughness: 0.15 })));
  const l = LABELS.gin[0];
  g.add(wrap(await lab('gin_0'), R + 0.012, l.s0, l.s1, l.y0 * H, l.y1 * H, { rough: 0.35 }), wrap(null, R * 0.98, -0.95, 0.95, l.y0 * H, l.y1 * H, { rot: Math.PI, color: 0x6d6a34 }));
  return g;
}

/* ---------- jars, tins, glasses ---------- */
const JAR = [[0, 0.03], [0.62, 0.018], [0.82, 0], [0.93, 0.025], [0.985, 0.09], [0.985, 0.3], [0.985, 0.66], [0.96, 0.73], [0.89, 0.79], [0.88, 0.87]];
async function jar(item, fill) {
  const R = item.w / 2, H = item.h, g = new THREE.Group();
  const o = smooth(JAR, 120).map(([r, y]) => [r * R, y * H]);
  const top = fill.top ?? 0.8;
  const inner = lathe([[0, 0.045 * H], ...o.filter((p) => p[1] > 0.045 * H && p[1] < top * H).map(([r, y]) => [r * 0.955, y]), [0.6 * R, (top + 0.012) * H], [0, (top + 0.016) * H]], fill.mat, 160);
  if (fill.rough) {
    const p = inner.geometry.attributes.position, r = rng(9);
    for (let i = 0; i < p.count; i++) { const k = 1 - r() * fill.rough; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    inner.geometry.computeVertexNormals();
  }
  const shell = lathe(o, glass({ color: 0xf5faf6, thickness: 0.3, ior: 1.45, envMapIntensity: 1.5 }, 0.35)); shell.receiveShadow = false;
  g.add(shell, inner);
  g.add(lathe([[0.95 * R, 0.862 * H], [0.995 * R, 0.866 * H], [R, 0.88 * H], [R, 0.965 * H], [0.98 * R, 0.988 * H], [0.93 * R, H], [0.88 * R, 0.993 * H], [0, 0.99 * H]], metal(0xd6bd86, 0.32)));
  if (LABELS[item.id]) g.add(...(await labels(item.id, R * 0.99, H, { rough: 0.65 })));
  else g.add(wrap(nameLabel(item.name), R * 0.99, -0.82, 0.82, 0.2 * H, 0.62 * H, { rough: 0.7 }));
  return g;
}
function grains(base, colors, n, size) {
  const t = canvas(1024, 1024, (g, w, h) => { const r = rng(7); g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { g.fillStyle = colors[(r() * colors.length) | 0]; g.globalAlpha = 0.6; const s = size * (0.4 + r()); g.fillRect(r() * w, r() * h, s, s * (0.5 + r())); } });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 1);
  return std({ map: t, bumpMap: t, bumpScale: 3, roughness: 0.9 });
}

async function tin(item) {
  const R = item.w / 2, H = item.h, id = item.id, l = LABELS[id][0], g = new THREE.Group();
  const big = id === 'maia_oil_750', c = big ? 0.475 : 0.655, top = big ? 0.905 : 0.878, steel = () => metal(0xd0c9bb, 0.28), blk = () => std({ color: 0x17181b, roughness: 0.45 });
  g.add(lathe([[0, 0.012 * H], [R * 0.96, 0.006 * H], [R * 1.015, 0], [R * 1.03, 0.008 * H], [R * 1.01, 0.022 * H], [R * 0.99, 0.024 * H]], steel()));
  g.add(lathe([[R, 0.022 * H], [R, l.y0 * H]], blk()), lathe([[R * 0.998, l.y0 * H], [R * 0.998, l.y1 * H]], std({ color: 0xf0efed, roughness: 0.45 })));
  g.add(wrap(await lab(`${id}_0`), R + 0.004, l.s0, l.s1, l.y0 * H, l.y1 * H, { rough: 0.45 }), lathe([[R, l.y1 * H], [R, l.y1 * H + 0.021 * H]], blk()));
  const e = l.y1 * H + 0.021 * H;
  g.add(lathe([[R, e], [R * 1.035, e + 0.07], [R * 1.035, e + 0.2], [R * 0.97, e + 0.27], [R * 0.86, e + 0.24], [c * R, top * H]], steel()));
  const cap = [[c * R, top * H - 0.25], [c * R, top * H + 0.1]], step = (H - top * H - 0.5) / 7;
  for (let i = 0; i < 4; i++) { const y = top * H + 0.12 + i * step; cap.push([c * R * 1.03, y], [c * R * 1.03, y + step * 0.72], [c * R * 0.99, y + step * 0.76], [c * R * 0.99, y + step * 0.96]); }
  cap.push([c * R * 1.03, H - 3 * step], [c * R * 1.02, H - 0.12], [c * R * 0.95, H], [0, H]);
  g.add(lathe(cap, blk()));
  return g;
}

async function tonic(item) {
  const R = item.w / 2, H = item.h, l = LABELS.tonic[0], g = new THREE.Group();
  const o = smooth([[0, 0.03], [0.7, 0.012], [0.88, 0], [0.98, 0.012], [1, 0.03], [1, 0.25], [1, 0.45], [0.98, 0.515], [0.86, 0.575], [0.69, 0.63], [0.58, 0.69], [0.53, 0.76], [0.49, 0.86], [0.47, 0.905], [0.5, 0.92], [0.5, 0.95]], 180).map(([r, y]) => [Math.min(1, r) * R, y * H]);
  const a = lathe(o.filter((p) => p[1] <= 0.74 * H), glass({ color: 0xeef2dd, thickness: 1.4, envMapIntensity: 1.5 }, 0.55)), b = lathe(o.filter((p) => p[1] > 0.735 * H), glass({ color: 0xf4faf6, thickness: 0.3, envMapIntensity: 1.5 }, 0.45));
  a.receiveShadow = b.receiveShadow = false;
  const teeth = new THREE.CylinderGeometry(0.5 * R, 0.55 * R, 0.035 * H, 84, 1), p = teeth.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) { const t = Math.atan2(p.getX(i), p.getZ(i)), k = 1 + 0.05 * Math.cos(t * 21); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  teeth.computeVertexNormals();
  const y = std({ color: 0xf0b705, roughness: 0.32, metalness: 0.2 });
  g.add(a, b, mesh(teeth, y, 0, 0.966 * H, 0), lathe([[0.5 * R, 0.983 * H], [0.44 * R, 0.996 * H], [0, H]], y));
  const lb = wrap(await lab('tonic_0'), R + 0.012, l.s0, l.s1, l.y0 * H, l.y1 * H, { rough: 0.45 });
  g.add(lb, wrap(null, R * 0.97, -0.6, 0.6, 0.16 * H, 0.42 * H, { rot: Math.PI, color: 0xdfe3c4 }));
  return g;
}

const thin = () => glass({ color: 0xffffff, thickness: 0.12, ior: 1.3, side: THREE.DoubleSide, envMapIntensity: 1.7, emissive: 0x1c1d1e }, 0.18);
async function tumbler(item) {
  const R = item.w / 2, H = item.h, g = new THREE.Group();
  const bowl = lathe(smooth([[0, 0.045], [0.4, 0.045], [0.6, 0.05], [0.66, 0.08], [0.86, 0.17], [0.985, 0.24], [1, 0.3], [0.97, 0.42], [0.9, 0.66], [0.82, 0.86], [0.76, 1]], 120).map(([r, y]) => [r * R, y * H]), thin(), 128);
  bowl.receiveShadow = false;
  const foot = lathe([[0, 0], [0.6 * R, 0], [0.64 * R, 0.012 * H], [0.63 * R, 0.05 * H], [0, 0.045 * H]], glass({ color: 0xe9eeee, thickness: 0.8, envMapIntensity: 1.8 }, 0.4)); foot.receiveShadow = false;
  g.add(bowl, foot, mesh(new THREE.TorusGeometry(0.76 * R, 0.045, 10, 128).rotateX(Math.PI / 2), std({ color: 0xffffff, roughness: 0.1 }), 0, H, 0));
  if (item.id === 'tumbler_maia') {
    const w = wrap(await lab('maia_print'), R * 0.965, -0.42, 0.42, 0.33 * H, 0.77 * H, { rough: 0.6 });
    const p = w.geometry.attributes.position; // follow the slope of the glass
    for (let i = 0; i < p.count; i++) { const k = 1 - 0.19 * ((p.getY(i) / H - 0.33) / 0.44) + 0.045; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
    w.material.emissive = new THREE.Color(0x555555); w.material.alphaTest = 0.4;
    g.add(w);
  }
  return g;
}
function stemGlass(item) {
  const R = item.w / 2, H = item.h;
  const b = lathe(smooth([[1.0 * 0.9, 0.004], [0.5, 0.012], [0.16, 0.03], [0.085, 0.08], [0.075, 0.25], [0.085, 0.4], [0.2, 0.445], [0.62, 0.49], [0.92, 0.57], [1, 0.66], [0.95, 0.8], [0.8, 0.94], [0.74, 1]], 200).map(([r, y]) => [r * R, y * H]), thin(), 128);
  b.receiveShadow = false;
  return group(b, mesh(new THREE.TorusGeometry(0.74 * R, 0.045, 10, 128).rotateX(Math.PI / 2), std({ color: 0xffffff, roughness: 0.1 }), 0, H, 0));
}

async function grinder(item) {
  const R = item.w / 2, H = item.h, wood = std({ map: await tex('img/lab/wood_light.png', [3, 1]), roughness: 0.5 }), white = std({ color: 0xf2f3f5, roughness: 0.36 });
  const y = (p) => ((96 - p) / 91.5) * H, clear = lathe([[0.97 * R, y(80)], [0.97 * R, y(65.5)]], glass({ thickness: 0.15, side: 2 }, 0.4));
  clear.receiveShadow = false;
  return group(lathe([[0, 0], [1.02 * R, 0], [1.04 * R, 0.06], [1.02 * R, y(94)]], white), mesh(new THREE.CylinderGeometry(R, R, y(80) - y(94), 96), wood, 0, (y(80) + y(94)) / 2, 0), clear,
    mesh(new THREE.CylinderGeometry(0.15 * R, 0.15 * R, y(65.5) - y(80), 40), metal(0xc4c7cb, 0.24), 0, (y(65.5) + y(80)) / 2, 0), mesh(new THREE.CylinderGeometry(0.24 * R, 0.3 * R, 0.7, 40), white, 0, y(80) + 0.35, 0),
    lathe([[0, y(65.5)], [0.985 * R, y(65.5)], [R, y(65.2)], [R, y(6.6)], [0.97 * R, y(6)], [0, y(6)]], white), mesh(new THREE.CylinderGeometry(0.71 * R, 0.72 * R, y(4.5) - y(6), 96), wood, 0, (y(4.5) + y(6)) / 2, 0));
}

/* ---------- printed cartons ---------- */
const TOPS = { choc_hazelnut: 0x9a5b52, choc_dark_salt: 0x7fa9a8, choc_bar: 0xb58fae };
async function carton(item) {
  const { w, h, d } = item, paper = std({ color: 0xefeeec, roughness: 0.62 });
  return group(slab(w, h, d, 0.06, paper), face(std({ map: await lab(item.id), roughness: 0.6 }), w - 0.06, h - 0.06, 0, h / 2, d / 2 + 0.008),
    face(std({ color: TOPS[item.id], roughness: 0.6 }), w - 0.1, d - 0.1, 0, h + 0.006, 0, 0, -Math.PI / 2));
}

async function coasters(item) {
  const g = new THREE.Group(), n = 6, W = 9.2, H = 9.2, step = 0.8;
  const sh = new THREE.Shape(), r = 0.62, a = W / 2, b = H / 2;
  sh.moveTo(-a + r, -b); sh.lineTo(a - r, -b); sh.quadraticCurveTo(a, -b, a, -b + r); sh.lineTo(a, b - r); sh.quadraticCurveTo(a, b, a - r, b); sh.lineTo(-a + r, b); sh.quadraticCurveTo(-a, b, -a, b - r); sh.lineTo(-a, -b + r); sh.quadraticCurveTo(-a, -b, -a + r, -b);
  for (let i = 0; i < n; i++) {
    const map = await lab(`coaster_${i}`), k = i ? step * 1.24 / W : 1;
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.2, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2, curveSegments: 12 });
    const p = geo.attributes.position, uv = geo.attributes.uv;
    for (let j = 0; j < p.count; j++) uv.setXY(j, ((p.getX(j) + a) / W) / k, (p.getY(j) + b) / H);
    const m = i ? map.clone() : map; m.wrapS = m.wrapT = THREE.MirroredRepeatWrapping;
    const c = mesh(geo, [std({ map: m, roughness: 0.4 }), std({ color: 0x4b3a2c, roughness: 0.8 })], (2.5 - i) * step * 0.62, H / 2, 0.75 - i * 0.27);
    g.add(c);
  }
  return g;
}

/* ---------- the wire hand ---------- */
// The wire, traced from the product photo (card corner = 95,100; card = 705 x 1355 units).
const WIRE = [[452, 150], [375, 158], [300, 195], [235, 262], [200, 345], [150, 500], [115, 640], [90, 745], [95, 805], [130, 828], [168, 790], [205, 690], [240, 625], [285, 615], [303, 665], [292, 850], [278, 1000], [268, 1110], [285, 1165], [325, 1172], [357, 1110], [375, 980], [388, 860], [408, 805], [440, 803], [455, 860], [447, 1000], [432, 1150], [432, 1280], [460, 1325], [498, 1295], [525, 1140], [545, 930], [560, 845], [592, 824], [618, 860], [615, 1000], [604, 1150], [615, 1240], [645, 1262], [678, 1215], [688, 1050], [688, 860], [708, 808], [738, 815], [760, 900], [780, 1005], [805, 1042], [830, 1010], [825, 900], [798, 690], [770, 520], [742, 400], [695, 290], [625, 200], [540, 152], [480, 146]];
const EYE = [[463, 170], [462, 280], [440, 420], [440, 470], [480, 492], [560, 510], [604, 548], [560, 585], [460, 595], [360, 568], [310, 525], [350, 498], [430, 492], [485, 512], [500, 548], [470, 580], [432, 570], [420, 540], [440, 510], [470, 508]];
async function hamsa(item) {
  const W = 10.5, H = 20, k = W / 705, P = (p, z) => p.map(([x, y]) => new THREE.Vector3((x - 95) * k - W / 2, H - (y - 100) * (H / 1355), z));
  const wire = std({ color: 0x161616, roughness: 0.42 });
  const tube = (pts, z) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(P(pts, z), false, 'centripetal'), pts.length * 14, 0.1, 12), wire);
  const st = face(std({ map: await lab('hamsa_stamp'), transparent: true, roughness: 0.9 }), 200 * k, 200 * k, (275 - 95) * k - W / 2, H - (1255 - 100) * (H / 1355), 0.16);
  return group(slab(W, H, 0.3, 0.03, std({ map: await lab('kraft_card', [2, 2]), roughness: 0.95 })), st, tube(WIRE, 0.42), tube(EYE, 0.5),
    mesh(new THREE.TorusGeometry(0.42, 0.13, 10, 40), std({ color: 0x35bfd0, roughness: 0.8 }), (452 - 95) * k - W / 2, H - (138 - 100) * (H / 1355), 0.42));
}

/* ---------- carved wood ---------- */
// A solid from a 2D outline: d(x, z) > 0 inside. The thickness goes to zero at the edge in a round curve.
function carve(x0, x1, z0, z1, step, d, mid, thick, edge) {
  const nx = Math.ceil((x1 - x0) / step), nz = Math.ceil((z1 - z0) / step), id = new Int32Array((nx + 1) * (nz + 1)).fill(-1), pts = [];
  const raw = d;
  // distance to the outline: value divided by slope
  d = (x, z) => { const e = 0.02, v = raw(x, z), g = Math.hypot(raw(x + e, z) - raw(x - e, z), raw(x, z + e) - raw(x, z - e)) / (2 * e); return v / Math.max(1, g); };
  const D = (i, j) => d(x0 + i * step, z0 + j * step);
  const val = new Float32Array(id.length);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) val[i * (nz + 1) + j] = D(i, j);
  const V = (i, j) => {
    const n = i * (nz + 1) + j;
    if (id[n] >= 0) return id[n];
    let x = x0 + i * step, z = z0 + j * step, v = val[n];
    for (let k = 0; k < 6 && v < -0.002; k++) { const e = 0.01, gx = (d(x + e, z) - d(x - e, z)) / (2 * e), gz = (d(x, z + e) - d(x, z - e)) / (2 * e), q = gx * gx + gz * gz || 1; x -= (v * gx) / q; z -= (v * gz) / q; v = d(x, z); }
    pts.push([x, z, Math.max(0, v)]);
    return (id[n] = pts.length - 1);
  };
  const quads = [];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const c = [val[i * (nz + 1) + j], val[(i + 1) * (nz + 1) + j], val[(i + 1) * (nz + 1) + j + 1], val[i * (nz + 1) + j + 1]];
    if (Math.max(...c) > 0 && c.every((v) => v > -step * 2.2)) quads.push([V(i, j), V(i + 1, j), V(i + 1, j + 1), V(i, j + 1)]);
  }
  const pos = [], uv = [], idx = [], n = pts.length;
  for (const s of [1, -1]) for (const [x, z, v] of pts) { const q = 1 - Math.min(1, v / edge), t = (thick(x) / 2) * Math.sqrt(Math.max(0, 1 - q * q)); pos.push(x, mid(x, z) + s * t, z); uv.push(x / 9, z / 5); }
  for (const [a, b, c, e] of quads) { idx.push(a, c, b, a, e, c, n + a, n + b, n + c, n + a, n + c, n + e); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const lerpT = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a))), ss = (t) => t * t * (3 - 2 * t);
async function spoons() {
  const wood = std({ map: await lab('wood_handle', [1, 1]), roughness: 0.5, side: 2, color: 0xc4ab9c });
  const half = (x) => { // half width along the 23 cm: head first, then neck, then handle
    if (x < 9) { const t = x / 9; return 3.1 * Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(t * 1.12 - 0.5) / 0.62, 2.6))); }
    return 0;
  };
  const outline = (x, z) => {
    const head = half(Math.max(0, x)) - Math.abs(z) - Math.max(0, -x);
    const h = 0.62 + 0.26 * lerpT(x, 9, 23) + 1.5 * (1 - ss(lerpT(x, 6.6, 11.5)));
    const handle = Math.min(h - Math.abs(z), x - 6.2, 23 - x);
    return Math.max(head, handle);
  };
  // the fork: three pointed, spread teeth
  const gap = (x, z, s) => { const c = s * (1.5 - 0.13 * x), w = 0.8 - 0.11 * x, dz = Math.abs(z - c); return x < 4 ? w - dz : 0.36 - Math.hypot(x - 4, dz); };
  const wide = (x, z) => { const t = Math.max(0, Math.min(1, x / 9)), h = 3.35 * (1 - Math.pow(t, 3.2)); return Math.min(h - Math.abs(z), x - 0.32 * Math.pow(Math.abs(Math.abs(z) - 2.55 * (Math.abs(z) > 1.4)), 2) * 3); };
  const fork = (x, z) => Math.min(Math.max(wide(x, z), x > 5 ? outline(x, z) : -9), -Math.max(gap(x, z, 1), gap(x, z, -1)));
  const mid = (x, z) => 0.55 + 1.25 * Math.pow(lerpT(x, 7, 0), 1.7) + 0.075 * z * z * (1 - ss(lerpT(x, 6, 10))) + 0.95 * ss(lerpT(x, 5.5, 11)) - 0.55 * lerpT(x, 11, 23);
  const th = (x) => 0.5 + 0.55 * ss(lerpT(x, 6, 11));
  const mk = (fn) => mesh(carve(-0.3, 23.3, -3.6, 3.6, 0.1, fn, mid, th, 0.42), wood);
  const a = mk(fork), b = mk(outline);
  a.position.set(-11.4, 1.1, -0.9); a.rotation.set(0.12, -0.16, -0.05); b.position.set(-9.6, 0.05, 2.0); b.rotation.set(-0.05, 0.13, 0);
  return group(a, b);
}
function knife() {
  const steel = metal(0xc9ccd0, 0.22), black = std({ color: 0x1b1b1d, roughness: 0.45 });
  const blade = (x, z) => Math.min(x, 13.5 - x, z + 1.85 - Math.pow(lerpT(x, 5, 0), 2) * 1.9, 1.85 - z - Math.pow(lerpT(x, 5, 0), 2) * 1.7);
  const handle = (x, z) => Math.min(x - 13.2, 24.5 - x, 1.25 + 0.16 * Math.cos((x - 13) * 0.55) - Math.abs(z + 0.5));
  const g = group(mesh(carve(0, 13.6, -2, 2, 0.12, blade, () => 0.85, () => 0.2, 1.4), steel), mesh(carve(13, 24.7, -2.2, 1.6, 0.12, handle, () => 0.85, () => 1.6, 0.8), black));
  for (const x of [15.4, 18.6, 21.8]) g.add(mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.62, 24), steel, x, 0.85, -0.5));
  g.children.forEach((c) => (c.position.x -= 12.25));
  return g;
}
async function crusher() {
  const w = std({ map: await tex('img/lab/wood_light.png', [2, 1]), color: 0xf3dcc0, roughness: 0.6 }), pts = smooth([[0, 0], [1.2, 0.05], [1.75, 0.5], [1.8, 1.6], [1.55, 4], [1.15, 7], [1.0, 12], [1.05, 17], [1.3, 20.5], [1.35, 22.6], [0.9, 23.8], [0, 24]], 120);
  const m = lathe(pts, w, 64); m.rotation.z = Math.PI / 2; m.position.set(12, 1.8, 0);
  return group(m);
}
function teaSpoon() {
  const s = metal(0xd3d5d8, 0.2), o = (x, z) => Math.max(1.55 * Math.sqrt(Math.max(0, 1 - Math.pow((x - 2.2) / 2.2, 2))) - Math.abs(z) - (Math.abs(x - 2.2) > 2.2 ? 0.3 : 0), Math.min(0.26 + 0.2 * lerpT(x, 9, 16) - Math.abs(z), x - 3.5, 16 - x));
  const m = mesh(carve(-0.2, 16.2, -1.8, 1.8, 0.08, o, (x, z) => 0.35 + 0.13 * (z * z) * (1 - ss(lerpT(x, 3, 5))) + 0.09 * Math.pow(Math.max(0, 2.2 - x), 2) + 0.75 * ss(lerpT(x, 3, 8)) - 0.6 * lerpT(x, 9, 16), () => 0.18, 0.12), s, -8);
  m.material.side = 2;
  return group(m);
}

/* ---------- other add-ons ---------- */
async function candle(item) {
  const R = item.w / 2, H = item.h, blk = std({ color: 0x18181a, roughness: 0.4 });
  const label = canvas(640, 460, (g, w, h) => {
    g.fillStyle = '#c8a273'; g.fillRect(0, 0, w, h); const r = rng(5);
    for (let i = 0; i < 2600; i++) { g.fillStyle = r() > 0.5 ? '#a9824f' : '#dbb98b'; g.globalAlpha = 0.35; g.fillRect(r() * w, r() * h, 2 + r() * 9, 1.5); }
    g.globalAlpha = 1; g.fillStyle = '#1d1712'; g.textAlign = 'center'; g.font = 'italic 150px "Snell Roundhand", "Segoe Script", Georgia, serif'; g.fillText('hope', w / 2, 220); g.font = '600 52px Georgia, serif'; g.fillText('by TULIP', w / 2, 320);
  });
  return group(lathe([[0, 0], [0.92 * R, 0], [0.98 * R, 0.04 * H], [0.98 * R, 0.74 * H], [0.93 * R, 0.79 * H], [0, 0.79 * H]], glass({ color: 0x2b1206, transmission: 0, envMapIntensity: 1.3 })),
    lathe([[0.97 * R, 0.79 * H], [R, 0.8 * H], [R, 0.97 * H], [0.97 * R, H], [0, H]], blk), wrap(label, 0.985 * R + 0.01, -0.86, 0.86, 0.12 * H, 0.66 * H));
}
function oilJug(item) {
  const R = item.w / 2, H = item.h;
  const b = lathe(smooth([[0, 0.02], [0.8, 0], [0.95, 0.02], [1, 0.08], [1, 0.4], [0.97, 0.56], [0.78, 0.68], [0.42, 0.76], [0.3, 0.82], [0.29, 0.9], [0.34, 0.92], [0.34, 0.94]], 160).map(([r, y]) => [Math.min(1, r) * R, y * H]), glass({ attenuationColor: new THREE.Color(0xa99a35), attenuationDistance: 1, envMapIntensity: 1.5 }, 0.6));
  b.receiveShadow = false;
  const h = mesh(new THREE.TorusGeometry(1.35, 0.3, 14, 40, Math.PI * 1.25), glass({ color: 0xe8ecd8, thickness: 0.4 }, 0.4), R * 0.62, 0.8 * H, 0); h.rotation.z = -1.7;
  return group(b, h, mesh(new THREE.CylinderGeometry(0.27 * R, 0.25 * R, 0.09 * H, 40), std({ color: 0xb58a57, roughness: 0.9 }), 0, 0.96 * H, 0), wrap(nameLabel(item.name), R + 0.012, -0.8, 0.8, 0.14 * H, 0.44 * H));
}
function markers(item) {
  const g = group(slab(item.w, item.h, 0.12, 0.05, std({ color: 0xefeeea, roughness: 0.7 }))), cols = [0xc2452f, 0x2f6f8f, 0xd9a02b, 0x4d8050, 0x8a4f86, 0x35322f];
  cols.forEach((c, i) => g.add(mesh(new THREE.TorusGeometry(0.78, 0.17, 14, 40), std({ color: c, roughness: 0.45 }), ((i % 3) - 1) * 2.2, 3.1 + Math.floor(i / 3) * 2.4, 0.2)));
  g.add(face(std({ map: canvas(600, 130, (c, w, h) => { c.fillStyle = '#efeeea'; c.fillRect(0, 0, w, h); c.fillStyle = '#2b2a28'; c.font = '600 72px "Noto Sans Hebrew", Arial'; c.textAlign = 'center'; c.fillText('מסמני כוסות', w / 2, 90); }), roughness: 0.7 }), 5.6, 1.2, 0, 8.6, 0.075));
  return g;
}

async function bouquet() {
  const g = new THREE.Group(), kraft = std({ map: await lab('kraft_wrap', [2, 2]), roughness: 0.92, side: 2 }), r = rng(11);
  // a paper cone, open at the front of the flowers, with a wavy cut edge
  const n = 90, m = 40, pos = [], uv = [], idx = [];
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    const a = (i / n) * Math.PI * 2 * 1.04, v = j / m, len = 17.5 + 5.5 * Math.pow(0.5 - 0.5 * Math.cos(a), 1.4) + 0.16 * Math.sin(a * 13) + 0.1 * Math.sin(a * 29);
    const y = 2.4 + v * (len - 2.4), R = 0.95 + 0.255 * Math.max(0, y - 3.4) + 0.05 * Math.sin(a * 5 + y * 0.5) * (y / 12) + (i / n) * 0.12;
    pos.push(Math.sin(a) * R, y, Math.cos(a) * R * 0.72); uv.push(i / n * 3, v * 2);
    if (i < n && j < m) { const q = i * (m + 1) + j; idx.push(q, q + m + 1, q + 1, q + 1, q + m + 1, q + m + 2); }
  }
  const cone = new THREE.BufferGeometry(); cone.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cone.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); cone.setIndex(idx); cone.computeVertexNormals();
  g.add(mesh(cone, kraft));
  const stick = face(std({ map: await lab('bouquet_sticker'), transparent: true, roughness: 0.6 }), 3.2, 3.2, 0, 12.2, 2.62); stick.rotation.x = 0.185; g.add(stick);
  const green = std({ color: 0x5d6f3c, roughness: 0.8 });
  for (let i = 0; i < 14; i++) { const s = mesh(new THREE.CylinderGeometry(0.13, 0.15, 4, 7), green, (r() - 0.5) * 1.1, 1.6, (r() - 0.5) * 0.8); s.rotation.z = (r() - 0.5) * 0.12; g.add(s); }
  const twine = std({ color: 0xb08d5d, roughness: 1 });
  for (let i = 0; i < 4; i++) { const t = mesh(new THREE.TorusGeometry(1.02, 0.1, 8, 40).rotateX(Math.PI / 2), twine, 0, 3.15 + i * 0.17, 0); t.scale.z = 0.75; g.add(t); }
  const bow = new THREE.CatmullRomCurve3([[0, 3.4, 0.8], [1.1, 4.4, 1.3], [1.9, 3.7, 1.2], [0, 3.35, 0.95], [-1.3, 4.3, 1.3], [-1.8, 3.4, 1.2], [0, 3.4, 0.9], [0.9, 1.9, 1.3]].map((p) => new THREE.Vector3(...p)));
  g.add(mesh(new THREE.TubeGeometry(bow, 90, 0.075, 7), twine));
  // statice flowers: small folded petals in clusters
  const petal = new THREE.PlaneGeometry(0.4, 0.46, 3, 3), pp = petal.attributes.position;
  for (let i = 0; i < pp.count; i++) { const x = pp.getX(i), y = pp.getY(i); pp.setXYZ(i, x * (y > 0.2 ? 0.62 : 0.7 + 0.9 * (y + 0.23)), y + 0.23, 1.1 * x * x + 0.9 * y * y); }
  petal.computeVertexNormals();
  const N = 12500, im = new THREE.InstancedMesh(petal, std({ roughness: 0.75, side: 2 }), N), q = new THREE.Object3D(), c = new THREE.Color(), pal = [0xe08fe0, 0xcf7fd6, 0xf0b4ee, 0xc06fcf, 0xf7d3f3, 0xdc9ce4];
  const leaf = new THREE.InstancedMesh(petal, std({ color: 0x7c8a4a, roughness: 0.85, side: 2 }), 420);
  let k = 0, lf = 0;
  for (let b = 0; b < 74; b++) {
    const a = r() * 6.283, u = Math.sqrt(r()), top = 19.4 + 6.2 * (1 - u * u * 0.75) * (0.75 + r() * 0.35) + 1.5 * Math.cos(a + Math.PI) * u;
    const cx = Math.sin(a) * u * 5.0, cz = Math.cos(a) * u * 3.7, rad = 0.95 + r() * 0.5;
    const p0 = new THREE.Vector3(cx * 0.2, 6, cz * 0.2), p1 = new THREE.Vector3(cx * 0.92, top - 0.4, cz * 0.92), stem = mesh(new THREE.CylinderGeometry(0.06, 0.07, p0.distanceTo(p1), 5), green); stem.position.copy(p0).lerp(p1, 0.5); stem.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize()); g.add(stem);
    for (let i = 0; i < 5; i++) if (lf < 420) { const e = r() * 6.283; q.position.set(cx + Math.sin(e) * 0.5, top - 1.1 - r(), cz + Math.cos(e) * 0.5); q.rotation.set(0.9, e, 0, 'YXZ'); q.scale.set(1.2, 3, 1); q.updateMatrix(); leaf.setMatrixAt(lf++, q.matrix); }
    for (let i = 0; i < 165 && k < N; i++) {
      const y = 1 - 1.35 * r(), e = r() * 6.283, s = Math.sqrt(Math.max(0, 1 - y * y));
      const v = new THREE.Vector3(Math.sin(e) * s, y, Math.cos(e) * s);
      q.position.set(cx, top, cz).addScaledVector(v, rad * (0.6 + r() * 0.42)); q.up.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
      q.lookAt(q.position.x + v.x, q.position.y + v.y, q.position.z + v.z); q.rotateX(0.6 + r() * 0.9); q.rotateY((r() - 0.5) * 1.5); q.scale.setScalar(0.8 + r() * 0.5); q.updateMatrix();
      im.setMatrixAt(k, q.matrix); im.setColorAt(k++, c.set(pal[(r() * pal.length) | 0]));
    }
  }
  im.count = k; leaf.count = lf; im.castShadow = im.receiveShadow = leaf.castShadow = leaf.receiveShadow = true;
  g.add(im, leaf);
  return g;
}

/* ---------- items ---------- */
const FILL = {
  jar_honey: () => ({ mat: std({ color: 0xc87a16, roughness: 0.25, emissive: 0x3a1c00 }), top: 0.79 }),
  jar_spices: () => ({ mat: grains('#8f3410', ['#b5501f', '#7a2408', '#a5410f', '#cf7434', '#5e1a06', '#93330d'], 42000, 4), top: 0.76, rough: 0.012 }),
  jar_tea: () => ({ mat: grains('#5a1d1c', ['#7d2a26', '#3d1212', '#a5553a', '#8a6a3a', '#c98a55'], 9000, 15), top: 0.76, rough: 0.05 }),
  jar_haroset: () => ({ mat: grains('#46180f', ['#54201a', '#3a120b', '#64291a', '#4c1c10'], 22000, 5), top: 0.77, rough: 0.02 }),
};
const items = new Map();
async function make(item) {
  if (item.kind === 'wine') return bottle(item);
  if (FILL[item.id]) return jar(item, FILL[item.id]());
  switch (item.style) {
    case 'tin': return tin(item);
    case 'box': case 'bar': return carton(item);
    case 'tumbler': return tumbler(item);
  }
  const f = { oil_jug_500: oilJug, coasters, hamsa, grinder, candle, bouquet, crusher, spoons, knife, stem_glass: stemGlass, markers, tea_spoon: teaSpoon, tonic }[item.id];
  if (!f) throw new Error('no model for ' + item.id);
  return f(item);
}
export async function buildItem(item) {
  if (!items.has(item.id)) items.set(item.id, make(item).catch((e) => { items.delete(item.id); throw e; }));
  return (await items.get(item.id)).clone();
}

/* ---------- boxes ---------- */
const BOX = {
  tulip_double: { front: 'double_front', handle: true, paper: 0xeceae6, mat: 0.62 },
  tulip_triple: { front: 'triple_front', paper: 0xe8e6e2, mat: 0.58 },
  tulip_single: { paper: 0xe8e6e2, mat: 0.62 },
  tulip_small: { front: 'small_front', left: 'small_left', paper: 0xb88e63, mat: 0.85, kraft: true },
  maia_double: { front: 'maia_front', handle: true, paper: 0xd8def0, mat: 0.62 },
  maia_single: { front: 'maia_single_front', paper: 0xd8d5cc, mat: 0.7 },
};
const boxCache = new Map();
export async function buildBox(box) {
  if (!boxCache.has(box.id)) boxCache.set(box.id, makeBox(box).catch((e) => { boxCache.delete(box.id); throw e; }));
  return boxCache.get(box.id);
}
async function makeBox(box) {
  const L = BOX[box.id] || { paper: 0xe6e4e0, mat: 0.6 }, { w, h, d } = box, g = new THREE.Group();
  const paper = std({ color: L.paper, roughness: L.mat, map: L.kraft ? await lab('kraft_wrap', [2, 2]) : null });
  if (L.kraft) paper.color.set(0xffffff);
  g.add(slab(w, h, d, 0.13, paper));
  const print = async (name) => std({ map: await (name.includes('/') ? tex(name) : lab(name)), roughness: L.mat });
  const side = async (s) => L[s] || (box.faces ? `img/tex/box_${box.id}_${s}.jpg` : null);
  const e = 0.012, add = async (s, W, x, z, ry) => { const n = await side(s); if (n) g.add(face(await print(n), W - 0.18, h - 0.18, x, h / 2, z, ry)); };
  await Promise.all([add('front', w, 0, d / 2 + e, 0), add('back', w, 0, -d / 2 - e, Math.PI), add('left', d, -w / 2 - e, 0, -Math.PI / 2), add('right', d, w / 2 + e, 0, Math.PI / 2)]);
  const seam = std({ color: new THREE.Color(L.paper).multiplyScalar(0.5) });
  g.add(mesh(new THREE.BoxGeometry(w - 0.4, 0.02, 0.05), seam, 0, h + 0.004, d / 2 - 0.45));
  if (L.kraft) for (const s of [-1, 1]) g.add(mesh(new THREE.BoxGeometry(0.09, h - 0.3, 0.02), seam, s * (w / 2 - 0.42), h / 2, d / 2 + 0.018));
  if (box.id === 'maia_single') { // the blue lower half goes around the box
    const blue = std({ color: 0x9fb9d3, roughness: 0.7 });
    for (const s of [-1, 1]) { const y = s < 0 ? 0.415 * h : 0.35 * h; g.add(face(blue, d - 0.18, y, s * (w / 2 + e), y / 2 + 0.06, 0, (s * Math.PI) / 2)); }
  }
  if (L.handle) {
    const a = w * 0.325, b = w * 0.27, t = 4.6, s = new THREE.Shape(), o = new THREE.Path(), r = 0.8;
    s.moveTo(-a, 0); s.lineTo(-b, t - r); s.quadraticCurveTo(-b + 0.1, t, -b + r, t); s.lineTo(b - r, t); s.quadraticCurveTo(b - 0.1, t, b, t - r); s.lineTo(a, 0);
    const c = w * 0.155, y0 = 0.12, y1 = 1.55; o.moveTo(-c, y0); o.lineTo(-c, y1 - 0.4); o.quadraticCurveTo(-c, y1, -c + 0.4, y1); o.lineTo(c - 0.4, y1); o.quadraticCurveTo(c, y1, c, y1 - 0.4); o.lineTo(c, y0); s.holes.push(o);
    g.add(mesh(new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: false, curveSegments: 10 }), std({ color: L.paper, roughness: L.mat }), 0, h - 0.02, -0.08));
  }
  return g;
}
