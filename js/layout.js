// Where every item stands next to the box. It follows the catalog photos: the box behind, bottles in front of its
// edge, small things in front of or on top of concrete blocks, spoons on the floor in front.
const LYING = { spoons: 24, knife: 25, crusher: 24, tea_spoon: 16 };
const LEAN = { hamsa: [9, 15, 5], coasters: [8, 6, 4], choc_bar: [6, 5.5, 4], markers: [6, 7, 4] };

// items: [{ key, item }] in the order the customer chose. Returns { box, places, blocks, bounds }.
export function layout(box, items) {
  const W = (it) => (it.id === 'coasters' ? 12 : it.id === 'hamsa' ? 11 : Math.max(it.w, it.style === 'box' || it.style === 'bar' ? 0 : it.d));
  const lying = items.filter(({ item }) => LYING[item.id]), flowers = items.filter(({ item }) => item.id === 'bouquet');
  const rest = items.filter(({ item }) => !LYING[item.id] && item.id !== 'bouquet');
  const tall = rest.filter(({ item }) => item.h > 15 && item.id !== 'hamsa').sort((a, b) => (b.item.kind === 'wine') - (a.item.kind === 'wine') || b.item.h - a.item.h);
  const small = rest.filter((x) => !tall.includes(x)).sort((a, b) => b.item.h - a.item.h);
  const places = [], blocks = [];
  const bz = -7, front = bz + (box ? box.d / 2 : 0);
  const right = box ? box.w / 2 : -4;
  let x = box && items.length ? right - (box.w > 15 ? Math.min(3.6, box.w * 0.16) : -1.6) : right;
  const put = (o, px, pz, y = 0, ry = 0, rx = 0, rz = 0) => places.push({ key: o.key, id: o.item.id, x: px, y, z: pz, rx, ry, rz });

  tall.forEach((o, i) => {
    const w = W(o.item), px = x + w / 2, back = i % 2 === 1;
    if (back) { const h = tall.length > 3 ? 4 : 6.5; blocks.push({ x: px, z: -4.5, w: w + 2, h, d: w + 2.2, ry: 0.05 }); put(o, px, -4.5, h, -0.04); x += w + 1.3; }
    else { put(o, px, Math.max(front + w / 2 + 1.4, 3), 0, 0.02); x += w + 1.1; }
  });

  const stand = (o, px, pz, y, ry) => {
    const l = LEAN[o.item.id];
    if (l) { // thin things lean back on a small block
      const t = o.item.id === 'coasters' ? 0.1 : 0.13;
      blocks.push({ x: px + 0.6, z: pz - 0.5 - l[2] / 2 - Math.tan(t) * Math.min(l[1], o.item.h) - (o.item.id === 'coasters' ? 0.7 : 0.05), y, w: l[0], h: l[1], d: l[2], ry: 0 });
      put(o, px, pz, y, 0, -t);
    } else put(o, px, pz, y, ry);
  };

  for (const f of flowers) {
    const len = 25;
    x += 0.5;
    blocks.push({ x: x + len * 0.52, z: -6, w: 24, h: 5, d: 9, ry: 0.02 }, { x: x + 15.4, z: -6, y: 5, w: 6.4, h: 2.7, d: 7, ry: 0.06 });
    // the cone lies on the block: stem on the left and low, flowers on the right and high
    put(f, x + 0.6, -4.4, 5.6, 0, 0, -1.18);
    const row = small.filter(({ item }) => item.h < 16).slice(0, 2);
    row.forEach((o) => small.splice(small.indexOf(o), 1));
    const total = row.reduce((s, o) => s + W(o.item) + 1.6, -1.6);
    let sx = x + 3 + Math.max(0, (len - 5 - total) / 2);
    row.forEach((o, i) => { const w = W(o.item); stand(o, sx + w / 2, 5 + i * 1.2, 0, i ? -0.12 : 0.08); sx += w + 1.6; });
    x += Math.max(len + 0.5, 3 + total);
  }
  while (small.length) {
    // pairs: the higher one on a block behind, the other one in front of it, half a step to the side
    const a = small.shift(), b = small.length && !LEAN[a.item.id] ? small.shift() : null, wa = W(a.item);
    if (b) {
      const wb = W(b.item), h = Math.round(b.item.h * 0.9), col = Math.max(wa, wb) + 2.6;
      blocks.push({ x: x + wa / 2 + 0.8, z: -4, w: wa + 3, h, d: 9, ry: -0.05 });
      stand(a, x + wa / 2 + 0.6, -3.2, h, 0.05);
      stand(b, x + col - wb / 2, 6, 0, -0.1);
      x += col + 0.9;
    } else { stand(a, x + wa / 2 + 0.3, tall.length ? 5.2 : 3, 0, -0.06); x += wa + 1.5; }
  }
  if (x - (box ? right : 0) < 22 && lying.length) x = Math.max(x, right + 20);
  let lz = 14;
  lying.forEach((o, i) => { const w = LYING[o.item.id]; put(o, Math.max((box ? 0 : -6) + w / 2 - 2, x - w / 2 + 3 - i * 3), lz, 0, i % 2 ? -0.1 : 0.06); lz += 6.5; });

  const x0 = box ? -box.w / 2 : -8, h = Math.max(box ? box.h + (box.w === 18 ? 4.6 : 0) : 0, ...places.map((p) => p.y + (LYING[p.id] ? 3 : p.id === 'bouquet' ? 15 : items.find((q) => q.key === p.key).item.h)));
  const x1 = Math.max(x, box ? box.w / 2 : 8), mid = (x0 + x1) / 2;
  places.forEach((p) => (p.x -= mid)); blocks.forEach((b) => (b.x -= mid));
  return { box: box ? { x: -mid, z: bz, ry: 0.05 } : null, places, blocks, bounds: { w: x1 - x0, h, front: lying.length ? lz - 3 : 9 } };
}
