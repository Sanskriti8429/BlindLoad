"use strict";
/* Works out every surface of a map from the shape that core/build_maps.py measured:
   squares of 20 cm with a height and a kind. Runs beside the page (in a worker), so
   the page never freezes. arena.js turns the result into the 3D map.
   Row r runs along game x and column c along game y; world X = y and Z = -x, in metres. */
const KIND = { none: 0, floor: 1, box: 2, wall: 3, low: 4, opening: 5, stairs: 6, drop: 7 };
const LOW_WALL = 1.1, SILL = 1.0, LINTEL = 2.15, SLAB = 0.3; // our choice: the data shows an opening, not its exact height

const layTools = {
  linear: c => [c >> 16 & 255, c >> 8 & 255, c & 255].map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4),
  mixed: (a, b, t) => a.map((v, i) => v + (b[i] - v) * t),
  scaled: (a, k) => a.map(v => v * k),
  chance: (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); },
  drift: (x, y) => {
    const { chance } = layTools, s = t => t * t * (3 - 2 * t), f = (a, b) => { const i = Math.floor(a), j = Math.floor(b), u = s(a - i), v = s(b - j); return (chance(i, j) * (1 - u) + chance(i + 1, j) * u) * (1 - v) + (chance(i, j + 1) * (1 - u) + chance(i + 1, j + 1) * u) * v; };
    return f(x, y) * 0.6 + f(x * 2.3 + 9, y * 2.3) * 0.4;
  },
};

/* One kind of surface, kept in tiles of 32 metres, so what is out of view costs nothing.
   Every corner: place 3, direction 3, colour 3, picture place 2, rise 2 (moves with the wall height; its picture moves too) */
class Layer {
  constructor(tile = 32) { this.tile = tile; this.tiles = new Map(); this.count = 0; }
  piece(X, Z) {
    const key = Math.floor(X / this.tile) * 4096 + Math.floor(Z / this.tile);
    let t = this.tiles.get(key);
    if (!t) this.tiles.set(key, t = { v: new Float32Array(13 * 512), n: 0, idx: [] });
    return t;
  }
  corner(t, x, y, z, nor, col, u, v, share, slide) {
    if ((t.n + 1) * 13 > t.v.length) { const more = new Float32Array(t.v.length * 2); more.set(t.v); t.v = more; }
    const d = t.v; let o = t.n * 13;
    d[o++] = x; d[o++] = y; d[o++] = z; d[o++] = nor[0]; d[o++] = nor[1]; d[o++] = nor[2]; d[o++] = col[0]; d[o++] = col[1]; d[o++] = col[2]; d[o++] = u; d[o++] = v; d[o++] = share; d[o] = slide;
    return t.n++;
  }
  finish() { // small numbers where small is enough: a third of the memory
    const out = [];
    for (const t of this.tiles.values()) {
      const n = t.n, pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), col = new Uint16Array(n * 4), uv = new Float32Array(n * 2), rise = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) {
        const o = i * 13, d = t.v;
        pos[i * 3] = d[o]; pos[i * 3 + 1] = d[o + 1]; pos[i * 3 + 2] = d[o + 2];
        for (let k = 0; k < 3; k++) { nor[i * 4 + k] = Math.round(d[o + 3 + k] * 127); col[i * 4 + k] = Math.max(0, Math.min(65535, d[o + 6 + k] * 32767)); }
        uv[i * 2] = d[o + 9]; uv[i * 2 + 1] = d[o + 10]; rise[i * 4] = d[o + 11] ? 255 : 0; rise[i * 4 + 1] = d[o + 12] ? 255 : 0;
      }
      out.push({ pos, nor, col, uv, rise, idx: n > 65535 ? new Uint32Array(t.idx) : new Uint16Array(t.idx) });
      this.count += t.idx.length / 3;
    }
    return out;
  }
}

function layArena(shape, look) {
  const { linear, mixed, scaled, chance, drift } = layTools;
  const { w, h, cell, corner } = shape, S = cell / 100, N = w * h, none = -32000, kind = new Uint8Array(N), air = new Uint8Array(N);
  for (let i = 0; i < N; i++) { const k = shape.kind[i]; if (k === KIND.drop) air[i] = 1; else kind[i] = k; }
  const X0 = corner[1] * S, Z0 = -corner[0] * S; // world place of the grid's corner
  const h0 = shape.h0, h1 = shape.h1, top = new Float32Array(N), smooth = new Float32Array(N), upper = new Float32Array(N).fill(NaN);
  const WALK = new Uint8Array(8); WALK[KIND.floor] = WALK[KIND.stairs] = WALK[KIND.box] = 1;
  const walk = i => WALK[kind[i]] === 1;
  let count = 0, sum = 0, lowest = Infinity, highest = -Infinity;
  for (let i = 0; i < N; i++) {
    smooth[i] = h0[i] === none ? 0 : h0[i] / 100;
    if (h1[i] !== none) upper[i] = Math.round(h1[i] / 5) * 0.05;
    if (kind[i] === KIND.floor || kind[i] === KIND.stairs) { count++; sum += smooth[i]; if (smooth[i] < lowest) lowest = smooth[i]; if (smooth[i] > highest) highest = smooth[i]; }
  }
  const zero = lowest; // the lowest floor is height 0
  highest -= zero;
  const middle = sum / Math.max(1, count) - zero;
  for (let i = 0; i < N; i++) { if (kind[i]) smooth[i] -= zero; upper[i] -= zero; }
  const RISE = 0.18; // one step
  for (let i = 0; i < N; i++) {
    const y = smooth[i], k = kind[i];
    if (!k) continue;
    if (k === KIND.stairs) top[i] = Math.round(y / RISE) * RISE;
    else if (k === KIND.wall) top[i] = Math.round(y * 10) / 10;
    else if (k === KIND.low) top[i] = Math.round((y + LOW_WALL) * 10) / 10;
    else if (k === KIND.opening) top[i] = Math.round((y + SILL) * 10) / 10;
    else { // floors that are flat apart from noise are made exactly flat
      const c = i % w, a = (i - c) / w, ok = j => kind[j] !== k || Math.abs(smooth[j] - y) < 0.07;
      const flat = (c < 2 || ok(i - 2)) && (c > w - 3 || ok(i + 2)) && (a < 2 || ok(i - 2 * w)) && (a > h - 3 || ok(i + 2 * w));
      top[i] = flat ? Math.round(y * 10) / 10 : y;
    }
  }
  // two neighbouring squares either join into one surface, or there is an edge between them
  const joined = (i, j) => {
    const a = kind[i], b = kind[j];
    if (!a || !b) return a === b;
    const d = Math.abs(top[i] - top[j]);
    if (a === KIND.stairs || b === KIND.stairs) return walk(i) && walk(j) && d < 0.05;
    if (a !== b) return false;
    return d < (a === KIND.floor ? 0.32 : a === KIND.box ? 0.2 : 0.02);
  };

  // ---- edges: slanted ones slide a few centimetres until they line up, straight ones and corners stay sharp
  const cw = w + 1, ch = h + 1, px = new Float32Array(cw * ch), pz = new Float32Array(cw * ch), links = new Uint8Array(cw * ch);
  for (let r = 0; r <= h; r++) for (let c = 0; c <= w; c++) { const p = r * cw + c; px[p] = c; pz[p] = r; }
  for (let r = 1; r < h; r++) for (let c = 1; c < w; c++) {
    const p = r * cw + c, se = r * w + c, sw = se - 1, ne = se - w, nw = ne - 1;
    links[p] = (joined(nw, ne) ? 0 : 1) | (joined(sw, se) ? 0 : 2) | (joined(nw, sw) ? 0 : 4) | (joined(ne, se) ? 0 : 8); // edges leaving up, down, left, right
  }
  const steps = [-cw, cw, -1, 1], long = (p, k) => { for (let n = 0; n < 4; n++) { if (!(links[p] & 1 << k)) return false; p += steps[k]; if (n < 3 && links[p] !== (k < 2 ? 3 : 12)) return n >= 3; } return true; };
  const firm = new Uint8Array(cw * ch);
  for (let r = 5; r < h - 4; r++) for (let c = 5; c < w - 4; c++) { // a real corner: two straight arms
    const p = r * cw + c, l = links[p];
    if (l && l !== 3 && l !== 12 && [0, 1, 2, 3].filter(k => l & 1 << k && long(p, k)).length >= 2) firm[p] = 1;
  }
  const edgy = [];
  for (let p = 0; p < links.length; p++) { const l = links[p]; if (l && !firm[p] && (l & 1) + (l >> 1 & 1) + (l >> 2 & 1) + (l >> 3 & 1) === 2) edgy.push(p); }
  for (let pass = 0; pass < 4; pass++) {
    const ax = px.slice(), az = pz.slice();
    for (const p of edgy) {
      const l = links[p], c = p % cw, r = (p - c) / cw;
      let sx = 0, sz = 0;
      for (let k = 0; k < 4; k++) if (l & 1 << k) { sx += ax[p + steps[k]]; sz += az[p + steps[k]]; }
      px[p] = c + Math.max(-0.55, Math.min(0.55, (ax[p] + sx / 2) / 2 - c)); pz[p] = r + Math.max(-0.55, Math.min(0.55, (az[p] + sz / 2) / 2 - r));
    }
  }
  const still = new Uint8Array(cw * ch); // corners that didn't move
  for (const p of edgy) { const c = p % cw, r = (p - c) / cw; if (Math.abs(px[p] - c) < 0.02 && Math.abs(pz[p] - r) < 0.02) { px[p] = c; pz[p] = r; } else still[p] = 1; }
  const wx = p => X0 + px[p] * S, wz = p => Z0 - pz[p] * S;

  // ---- exact distances, one direction at a time
  function reach(inside, W, H, unit) { // for every square: how far to the nearest one that isn't inside, in metres
    const d = new Float32Array(W * H), size = Math.max(W, H), f = new Float32Array(size), v = new Int32Array(size), z = new Float32Array(size + 1);
    for (let i = 0; i < W * H; i++) d[i] = inside(i) ? 1e6 : 0;
    const line = (start, step, n) => {
      let any = false;
      for (let q = 0; q < n; q++) if ((f[q] = d[start + q * step])) any = true;
      if (!any) return;
      let k = 0; v[0] = 0; z[0] = -1e9; z[1] = 1e9;
      for (let q = 1; q < n; q++) { let x; do { x = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); } while (x <= z[k] && --k > -1); v[++k] = q; z[k] = x; z[k + 1] = 1e9; }
      k = 0;
      for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[start + q * step] = (q - v[k]) ** 2 + f[v[k]]; }
    };
    for (let c = 0; c < W; c++) line(c, W, H);
    for (let r = 0; r < H; r++) line(r * W, 1, W);
    for (let i = 0; i < W * H; i++) d[i] = Math.max(0, Math.sqrt(Math.min(1e6, d[i])) - 0.5) * unit;
    return d;
  }
  const room = reach(i => walk(i) && kind[i] !== KIND.box, w, h, S), hush = reach(i => kind[i] === KIND.wall, w, h, S);

  // ---- colours
  const floorTint = linear(look.floor), wallTint = linear(look.wall), capTint = linear(look.cap), rockTint = linear(look.rock), grassTint = linear(look.grass), boxTint = mixed(linear(look.roof), linear(0xc98b52), 0.6), crateTints = look.crates.map(linear);
  const crateOf = new Int16Array(N).fill(-1); // boxes that touch belong together and share a colour
  { let n = 0; for (let i = 0; i < N; i++) if (kind[i] === KIND.box && crateOf[i] < 0) { const todo = [i]; crateOf[i] = n; while (todo.length) { const j = todo.pop(); for (const o of [j - 1, j + 1, j - w, j + w]) if (kind[o] === KIND.box && crateOf[o] < 0 && Math.abs(top[o] - top[j]) < 0.35) { crateOf[o] = n; todo.push(o); } } n++; } }
  const crateTint = i => crateTints[Math.floor(chance(crateOf[i], 3) * crateTints.length)];
  const floors = new Layer(), solid = new Layer(), lids = new Layer(), decks = new Layer(), glow = new Layer(1e4), crates = new Layer(), lintels = new Layer(1e4), cover = new Layer(), grass = new Layer(64), rock = new Layer(1e4);
  const floorColor = i => { const base = mixed(floorTint, scaled(capTint, 1.25), Math.max(0, Math.min(1, smooth[i] / Math.max(2, highest))) * 0.8); return kind[i] === KIND.stairs ? mixed(base, capTint, 0.35) : base; }; // higher floors are lighter
  const rimLid = scaled(capTint, 0.95), innerLid = scaled(mixed(wallTint, floorTint, 0.55), 0.42), lowLid = scaled(boxTint, 0.9), sillLid = scaled(capTint, 0.9), deckTint = mixed(floorTint, capTint, 0.75);
  const cornerHeight = (i, r, c) => { // the average of the squares round this corner that belong to the same surface
    let s = 0, n = 0;
    for (let k = 0; k < 4; k++) { const a = r - 1 + (k >> 1), b = c - 1 + (k & 1); if (a < 0 || b < 0 || a >= h || b >= w) continue; const j = a * w + b; if (j === i || (kind[j] === kind[i] || (walk(i) && walk(j))) && joined(i, j)) { s += top[j]; n++; } }
    return s / n;
  };
  const UP = [0, 1, 0];
  function lid(d, r, c, rows, cols, y0, y1, y2, y3, color, share, tile, normal) { // one level piece
    const p0 = r * cw + c, p1 = p0 + cols, p2 = (r + rows) * cw + c + cols, p3 = p2 - cols, t = d.piece(wx(p0), wz(p0)), put = (p, y) => { const x = wx(p), z = wz(p); return d.corner(t, x, y, z, normal, color, x / tile, -z / tile, share, 0); };
    const a = put(p0, y0), b = put(p1, y1), e = put(p2, y2), g = put(p3, y3);
    t.idx.push(a, b, e, a, e, g);
  }
  // squares whose whole neighbourhood is level, with corners that didn't move, can join into big pieces
  const plain = new Uint8Array(N);
  for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) {
    const i = r * w + c, p = r * cw + c;
    if (!kind[i] || still[p] || still[p + 1] || still[p + cw] || still[p + cw + 1]) continue;
    let ok = 1;
    if (kind[i] === KIND.floor || kind[i] === KIND.box) for (let a = -1; a < 2 && ok; a++) for (let b = -1; b < 2; b++) { const j = i + a * w + b; if (walk(j) && top[j] !== top[i] && joined(i, j)) { ok = 0; break; } }
    plain[i] = ok;
  }
  const used = new Uint8Array(N), LIMIT = 80;
  function spread(i, r, c, same) { // the largest rectangle from here
    let cols = 1, rows = 1;
    while (cols < LIMIT && c + cols < w - 1 && !used[i + cols] && same(i + cols)) cols++;
    grow: while (rows < LIMIT && r + rows < h - 1) { for (let b = 0; b < cols; b++) { const j = i + rows * w + b; if (used[j] || !same(j)) break grow; } rows++; }
    for (let a = 0; a < rows; a++) used.fill(1, i + a * w, i + a * w + cols);
    return [rows, cols];
  }
  for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) {
    const i = r * w + c, k = kind[i], y = top[i];
    if (!k || used[i]) continue;
    if (k === KIND.wall && hush[i] > 0.9) continue; // under a roof
    const inner = hush[i] >= 0.42;
    let rows = 1, cols = 1;
    if (plain[i]) [rows, cols] = spread(i, r, c, j => plain[j] && kind[j] === k && top[j] === y && (k !== KIND.wall || hush[j] <= 0.9 && hush[j] >= 0.42 === inner) && (k !== KIND.box || crateOf[j] === crateOf[i]));
    let ys = null;
    if (!plain[i] && walk(i) && k !== KIND.stairs) ys = [cornerHeight(i, r, c), cornerHeight(i, r, c + 1), cornerHeight(i, r + 1, c + 1), cornerHeight(i, r + 1, c)];
    let nor = UP;
    if (ys) { const gx = -(ys[1] + ys[2] - ys[0] - ys[3]) / (2 * S), gz = (ys[2] + ys[3] - ys[0] - ys[1]) / (2 * S), l = Math.hypot(gx, 1, gz); nor = [gx / l, 1 / l, gz / l]; } else ys = [y, y, y, y];
    const d = k === KIND.box ? crates : walk(i) ? floors : lids, color = k === KIND.wall ? inner ? innerLid : rimLid : k === KIND.low ? lowLid : k === KIND.opening ? sillLid : k === KIND.box ? scaled(crateTint(i), 1.1) : floorColor(i);
    lid(d, r, c, rows, cols, ys[0], ys[1], ys[2], ys[3], color, k === KIND.wall ? 1 : 0, k === KIND.box ? 2 : 8, nor);
  }

  // ---- upright faces between two heights
  const dark = scaled(mixed(wallTint, floorTint, 0.6), 0.46), body = scaled(wallTint, 1.05), rim = scaled(capTint, 0.98), drop = scaled(mixed(floorTint, wallTint, 0.35), 0.72), stepTint = scaled(drop, 1.25), lowTint = scaled(boxTint, 0.8), white = [1, 1, 1];
  function upright(d, p, q, y1, y2, s1, s2, color, normal, ground, wide = 8, tall = 4) { // y as [at p, at q]; s = 1 where it moves with the wall height
    const along = Math.abs(normal[0]) > Math.abs(normal[2]), X1 = wx(p), Z1 = wz(p), X2 = wx(q), Z2 = wz(q), t = d.piece(X1, Z1), u1 = (along ? Z1 : X1) / wide, u2 = (along ? Z2 : X2) / wide, v = y => (y - ground) / tall;
    const a = d.corner(t, X1, y1[0], Z1, normal, color, u1, v(y1[0]), s1, s1), b = d.corner(t, X2, y1[1], Z2, normal, color, u2, v(y1[1]), s1, s1), e = d.corner(t, X2, y2[1], Z2, normal, color, u2, v(y2[1]), s2, s2), g = d.corner(t, X1, y2[0], Z1, normal, color, u1, v(y2[0]), s2, s2);
    t.idx.push(a, b, e, a, e, g);
  }
  function wallBetween(i, j, p, q, rp, cp, rq, cq, ox, oz) { // i is the higher square, (ox, oz) points from i to j
    const nx = wz(p) - wz(q), nz = wx(q) - wx(p), l = Math.hypot(nx, nz) || 1, flip = nx * ox + nz * oz < 0 ? -1 : 1, normal = [nx / l * flip, 0, nz / l * flip];
    if (flip < 0) { [p, q] = [q, p]; [rp, cp, rq, cq] = [rq, cq, rp, cp]; } // faces turn towards the lower side
    const k = kind[i], at = (s, r, c) => plain[s] || !walk(s) || kind[s] === KIND.stairs ? top[s] : cornerHeight(s, r, c);
    const a = [at(i, rp, cp), at(i, rq, cq)], b = kind[j] ? [at(j, rp, cp), at(j, rq, cq)] : [top[i] - 2.2, top[i] - 2.2], g = Math.min(b[0], b[1]), plus = (y, d) => [y[0] + d, y[1] + d];
    if (k === KIND.wall) {
      if (kind[j] === KIND.wall) { if (hush[i] < 1.3) upright(solid, p, q, b, a, 1, 1, dark, normal, g); return; }
      const foot = plus(b, 0.34), most = plus(a, -0.13);
      upright(solid, p, q, b, foot, 0, 0, dark, normal, g); upright(solid, p, q, foot, most, 0, 1, body, normal, g); upright(solid, p, q, most, a, 1, 1, rim, normal, g);
      return;
    }
    if (k === KIND.box) { upright(crates, p, q, b, a, 0, 0, crateTint(i), normal, g, 2, 2); return; } // planks or ribs that start at the floor
    const color = k === KIND.low ? lowTint : k === KIND.opening ? body : k === KIND.stairs ? stepTint : drop;
    if (a[0] - b[0] < 0.36 && a[1] - b[1] < 0.36) { upright(solid, p, q, b, a, 0, 0, color, normal, g); return; }
    const lip = plus(a, -0.09);
    upright(solid, p, q, b, lip, 0, 0, color, normal, g); upright(solid, p, q, lip, a, 0, 0, rim, normal, g);
    if (k === KIND.opening) upright(glow, p, q, plus(a, -0.07), plus(a, -0.01), 0, 0, white, normal, g);
  }
  function beam(o, p, q, side) { const y = [top[o] - SILL, top[o] - SILL], low = y.map(v => v + LINTEL), g = y[0]; for (const n of [1, -1]) upright(lintels, n > 0 ? p : q, n > 0 ? q : p, low, y, 0, 1, body, side ? [0, 0, n] : [n, 0, 0], g); }
  const rank = n => !kind[n] ? -1e9 : top[n] + (kind[n] === KIND.wall ? 50 : 0);
  for (const side of [0, 1]) { // walls between columns, then between rows; straight runs become one piece
    const lines = side ? h - 1 : w - 1, long_ = side ? w : h, over = side ? w : 1, on = side ? 1 : w, pOn = side ? 1 : cw;
    for (let a = 0; a < lines; a++) for (let b = 0; b < long_; b++) {
      const i = side ? a * w + b : b * w + a, j = i + over;
      if (joined(i, j)) continue;
      const p = side ? (a + 1) * cw + b : b * cw + a + 1, first = rank(i) >= rank(j), easy = n => plain[n] || !kind[n] || (!walk(n) || kind[n] === KIND.stairs);
      let run = 1;
      if (!still[p] && !still[p + pOn] && easy(i) && easy(j)) {
        const deep = kind[i] === KIND.wall && kind[j] === KIND.wall;
        while (run < 200 && b + run < long_) { const m = i + run * on, n = m + over; if (kind[m] !== kind[i] || kind[n] !== kind[j] || top[m] !== top[i] || top[n] !== top[j] || still[p + (run + 1) * pOn] || !easy(m) || !easy(n) || crateOf[m] !== crateOf[i] || crateOf[n] !== crateOf[j] || deep && hush[m] < 1.3 !== hush[i] < 1.3) break; run++; }
      }
      const q = p + run * pOn, rp = side ? a + 1 : b, cp = side ? b : a + 1, rq = side ? a + 1 : b + run, cq = side ? b + run : a + 1, s = first ? 1 : -1;
      wallBetween(first ? i : j, first ? j : i, p, q, rp, cp, rq, cq, side ? 0 : s, side ? -s : 0);
      const o = kind[i] === KIND.opening ? i : kind[j] === KIND.opening ? j : -1, other = o === i ? j : i;
      if (o >= 0 && kind[other] !== KIND.opening && kind[other] !== KIND.wall) beam(o, p, q, side);
      b += run - 1;
    }
  }
  // ---- upper floors
  used.fill(0);
  for (let r = 1; r < h - 1; r++) for (let c = 1; c < w - 1; c++) {
    const i = r * w + c, y = upper[i], p = r * cw + c;
    if (Number.isNaN(y)) continue;
    if (!used[i]) {
      const firm_ = j => { const m = Math.floor(j / w) * cw + j % w; return !(still[m] || still[m + 1] || still[m + cw] || still[m + cw + 1]); };
      let rows = 1, cols = 1;
      if (firm_(i)) [rows, cols] = spread(i, r, c, j => upper[j] === y && firm_(j));
      lid(decks, r, c, rows, cols, y, y, y, y, deckTint, 0, 8, UP);
    }
    for (const [j, a, b, n] of [[i + 1, p + 1, p + cw + 1, [1, 0, 0]], [i - 1, p + cw, p, [-1, 0, 0]], [i + w, p + cw + 1, p + cw, [0, 0, -1]], [i - w, p, p + 1, [0, 0, 1]]]) {
      if (Math.abs(upper[j] - y) < 0.4 || (walk(j) && Math.abs(top[j] - y) < 0.4)) continue;
      upright(decks, a, b, [y - SLAB, y - SLAB], [y, y], 0, 0, rim, n, y);
    }
  }

  // ---- roofs: every solid block is a building, so it gets a roof in the style of its map
  const START = 0.5, onTop = [];
  {
    const deep = hush.slice(), base = new Float32Array(N).fill(-1e6), walls = new Float32Array(N).fill(-1e6), inside = [];
    for (let i = 0; i < N; i++) if (deep[i]) { walls[i] = top[i]; inside.push(i); }
    // the roof rests on the highest wall close by, then the steps between are evened out
    const widest = (from, step) => { const to = new Float32Array(N).fill(-1e6); for (const i of inside) for (let e = -6; e <= 6; e++) { const j = i + e * step; if (deep[j] && from[j] > to[i]) to[i] = from[j]; } return to; };
    base.set(widest(widest(walls, 1), w));
    const wideEnough = inside.filter(i => i > 3 * w && i < N - 3 * w);
    for (let pass = 0; pass < 6; pass++) for (const step of [1, w]) { const was = base.slice(); for (const i of wideEnough) { let t = 0, n = 0; for (const e of [-3, -1, 0, 1, 3]) if (deep[i + e * step]) { t += was[i + e * step]; n++; } base[i] = t / n; } }
    // one building has one roof height, unless it runs down a slope
    const seen = new Uint8Array(N), fixed = new Uint8Array(N);
    for (const i of inside) if (deep[i] > 0.75 && !seen[i]) {
      const all = [i]; seen[i] = 1;
      for (let k = 0; k < all.length; k++) for (const o of [all[k] - 1, all[k] + 1, all[k] - w, all[k] + w]) if (!seen[o] && deep[o] > 0.75) { seen[o] = 1; all.push(o); }
      const ys = Float32Array.from(all, j => base[j]).sort(), lo = ys[Math.floor(ys.length * 0.1)], hi = Math.round(ys[Math.floor(ys.length * 0.9)] * 20) / 20;
      if (hi - lo > 2.6) continue;
      for (const j of all) { base[j] = hi; fixed[j] = 1; if (deep[j] < 1.1) for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) { const o = j + a * w + b; if (deep[o] && deep[o] <= 0.75) { base[o] = hi; fixed[o] = 1; } } }
    }
    const style = look.roofs, rise = d => { // how high the roof is this far in
      const e = d - START;
      if (style === "tiled") return 0.10 + Math.min(e, 4.2) * 0.44;
      if (style === "metal") return 0.12 + Math.min(e, 5) * 0.16;
      if (style === "stone") { const n = e / 1.3, step = Math.min(3, Math.floor(n)), part = n - step; return 0.16 + (step + (step < 3 ? Math.max(0, Math.min(1, (part - 0.72) / 0.28)) : 0)) * 0.42; }
      return 0.55 - (e > 0.35 ? Math.min(1, (e - 0.35) / 0.2) * 0.42 : 0); // flat, behind a low edge
    };
    const roofTint = linear(look.roof), edgeTint = scaled(capTint, 0.95), step = 2, tile = style === "tiled" ? 4 : style === "metal" ? 3 : 8, cols = Math.floor((w - 1) / step), rows = Math.floor((h - 1) / step);
    const D = new Float32Array(cols * rows), B = new Float32Array(cols * rows), F = new Float32Array(cols * rows), Y = new Float32Array(cols * rows);
    for (let r = 1; r < rows; r++) for (let c = 1; c < cols; c++) {
      const i = r * step * w + c * step, k = r * cols + c;
      let d = 0, b = 0, n = 0, f = 1e6;
      for (const j of [i, i - 1, i - w, i - w - 1]) { d += deep[j]; if (deep[j]) { b += base[j]; f = Math.min(f, walls[j]); n++; } }
      D[k] = d / 4; B[k] = n ? b / n : 0; F[k] = n ? f : 0; Y[k] = Math.round((B[k] + rise(D[k])) * 100) / 100;
    }
    const X = c => X0 + c * step * S, Z = r => Z0 - r * step * S, taken = new Uint8Array(cols * rows), full = k => D[k] > START && D[k + 1] > START && D[k + cols] > START && D[k + cols + 1] > START;
    const shadeAt = d => style === "flat" && d < START + 0.4 ? edgeTint : roofTint;
    function slab(points, nor, shade, gx, gz) { // a flat piece of roof, tiles running downhill
      const sideways = Math.abs(gx) > Math.abs(gz), t = cover.piece(points[0][0], points[0][2]);
      const at = points.map(([x, y, z]) => cover.corner(t, x, y, z, nor, shade, (sideways ? z : x) / tile, (sideways ? x * Math.sign(gx || 1) : z * Math.sign(gz || 1)) / tile, 1, 0));
      for (let i = 1; i < at.length - 1; i++) t.idx.push(at[0], at[i], at[i + 1]);
    }
    const facing = (a, b, c) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const l = Math.hypot(...n) || 1; return n.map(v => v / l * (n[1] < 0 ? -1 : 1)); };
    for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) { // places for chimneys and machines
      const k = r * cols + c;
      if (D[k] > 1.9 && chance(r * 2, c * 2) < (style === "tiled" ? 0.004 : 0.012)) onTop.push([X(c), Y[k], Z(r), D[k], chance(c, r), Math.abs(D[k + 1] - D[k - 1]) > Math.abs(D[k + cols] - D[k - cols]) ? 1 : 0]);
    }
    for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) {
      const k = r * cols + c, q = [k, k + 1, k + cols + 1, k + cols];
      if (taken[k] || q.every(i => D[i] <= START)) continue;
      const gx = D[k + 1] + D[k + cols + 1] - D[k] - D[k + cols], gz = D[k] + D[k + 1] - D[k + cols] - D[k + cols + 1];
      if (full(k)) {
        let wide = 1, tall = 1;
        const [y0, y1, y2, y3] = q.map(i => Y[i]), shade = shadeAt(D[k]);
        const like = (i, left, right, below, belowR) => !taken[i] && full(i) && Y[i] === left && Y[i + 1] === right && Y[i + cols + 1] === belowR && Y[i + cols] === below && shadeAt(D[i]) === shade;
        if (y0 === y1 && y3 === y2) { while (wide < 90 && like(k + wide, y0, y1, y3, y2)) wide++; if (y0 === y3) more: while (tall < 90) { for (let a = 0; a < wide; a++) if (!like(k + tall * cols + a, y0, y0, y0, y0)) break more; tall++; } }
        else if (y0 === y3 && y1 === y2) while (tall < 90 && like(k + tall * cols, y0, y1, y3, y2)) tall++;
        for (let a = 0; a < tall; a++) taken.fill(1, k + a * cols, k + a * cols + wide);
        const pts = [[X(c), y0, Z(r)], [X(c + wide), y1, Z(r)], [X(c + wide), y2, Z(r + tall)], [X(c), y3, Z(r + tall)]];
        slab(pts, facing(pts[0], pts[1], pts[2]), shade, gx, gz);
        continue;
      }
      const at = [[X(c), 0, Z(r)], [X(c + 1), 0, Z(r)], [X(c + 1), 0, Z(r + 1)], [X(c), 0, Z(r + 1)]], poly = [], cuts = [];
      for (let i = 0; i < 4; i++) {
        const a = q[i], b = q[(i + 1) % 4], pa = at[i], pb = at[(i + 1) % 4];
        if (D[a] > START) poly.push([pa[0], Y[a], pa[2]]);
        if (D[a] > START !== D[b] > START) { const t = (START - D[a]) / (D[b] - D[a]), hold = D[a] > START ? a : b, p = [pa[0] + (pb[0] - pa[0]) * t, B[hold] + rise(START + 0.001), pa[2] + (pb[2] - pa[2]) * t]; poly.push(p); cuts.push([p, F[hold]]); }
      }
      if (poly.length < 3) continue;
      slab(poly, facing(poly[0], poly[1], poly[2]), shadeAt(START), gx, gz);
      if (cuts.length === 2) { // the edge of the roof hangs down to the wall
        const [[a, fa], [b, fb]] = cuts, l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, ol = Math.hypot(gx, gz) || 1, n = [-gx / ol, 0, -gz / ol], t = cover.piece(a[0], a[2]), da = a[1] - fa + 0.3, db = b[1] - fb + 0.3;
        const i0 = cover.corner(t, a[0], a[1] - da, a[2], n, wallTint, 0, da / 4, 1, 0), i1 = cover.corner(t, b[0], b[1] - db, b[2], n, wallTint, l / 4, db / 4, 1, 0), i2 = cover.corner(t, b[0], b[1], b[2], n, edgeTint, l / 4, 0, 1, 0), i3 = cover.corner(t, a[0], a[1], a[2], n, edgeTint, 0, 0, 1, 0);
        t.idx.push(i0, i1, i2, i0, i2, i3);
      }
    }
  }
  const kept = [];
  for (const p of onTop) if (kept.length < 60 && kept.every(q => Math.hypot(q[0] - p[0], q[2] - p[2]) > (look.machines ? 7 : 4.5))) kept.push(p);

  // ---- the ground around it, on a rougher grid of one metre
  const pad = 12, W = Math.ceil(w * S) + 2 * pad, D = Math.ceil(h * S) + 2 * pad, mask = new Float32Array(W * D), high = new Float32Array(W * D), known = new Uint8Array(W * D);
  for (let i = 0; i < N; i++) if (kind[i] || air[i]) { const c = i % w, j = (Math.floor((i - c) / w * S) + pad) * W + Math.floor(c * S) + pad; mask[j] = 1; if (kind[i]) { high[j] = known[j] ? Math.min(high[j], smooth[i]) : smooth[i]; known[j] = 1; } }
  for (let pass = 0; pass < pad + 6; pass++) { // carry heights outwards
    const was = known.slice();
    for (let i = W + 1; i < W * D - W - 1; i++) { if (was[i]) continue; let s = 0, n = 0; for (const o of [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1]) if (was[i + o]) { s += high[i + o]; n++; } if (n) { high[i] = s / n; known[i] = 1; } }
  }
  const soften = (a, ww, dd, times) => { for (let t = 0; t < times; t++) { const b = a.slice(); for (let r = 1; r < dd - 1; r++) for (let i = r * ww + 1; i < r * ww + ww - 1; i++) a[i] = (b[i] * 4 + (b[i - 1] + b[i + 1] + b[i - ww] + b[i + ww]) * 2 + b[i - ww - 1] + b[i - ww + 1] + b[i + ww - 1] + b[i + ww + 1]) / 16; } return a; };
  soften(high, W, D, 6);
  const sampler = (a, sw, sd, per) => (c, r) => {
    c = Math.max(0, Math.min(sw - 1.001, c * per)); r = Math.max(0, Math.min(sd - 1.001, r * per));
    const i = Math.floor(c), j = Math.floor(r), u = c - i, v = r - j, p = j * sw + i;
    return (a[p] * (1 - u) + a[p + 1] * u) * (1 - v) + (a[p + sw] * (1 - u) + a[p + sw + 1] * u) * v;
  };
  const level = sampler(high, W, D, 1), toX = c => X0 + c - pad + 0.5, toZ = r => Z0 - (r - pad + 0.5);
  // how far outside the map a place is, in metres: positive inside. Holes in the map count as inside.
  const per = 2, w2 = W * per, d2 = D * per, covered = sampler(soften(mask, W, D, 2), W, D, 1), out = new Uint8Array(w2 * d2), todo = [0];
  out[0] = 1;
  while (todo.length) { const i = todo.pop(), c = i % w2; for (const [o, ok] of [[i - 1, c > 0], [i + 1, c < w2 - 1], [i - w2, i >= w2], [i + w2, i < w2 * (d2 - 1)]]) if (ok && !out[o] && covered((o % w2) / per, Math.floor(o / w2) / per) <= 0.5) { out[o] = 1; todo.push(o); } }
  const into = reach(i => !out[i], w2, d2, 1 / per), away = reach(i => out[i], w2, d2, 1 / per), signed = new Float32Array(w2 * d2);
  for (let i = 0; i < signed.length; i++) signed[i] = into[i] - away[i];
  const land = sampler(soften(signed, w2, d2, 2), w2, d2, per);
  const ledge = (c, r) => 4.2 + (drift(c / 7, r / 7) - 0.4) * 3.4, shore = (c, r) => land(c, r) + ledge(c, r);
  const bank = (c, r) => { const e = Math.max(0, -land(c, r)); return level(c, r) - 0.5 - 0.05 * e * e + (drift(c / 2.5, r / 2.5) - 0.5) * 0.35 * Math.min(1, e / 1.5); };
  { // the island: a grassy ledge, then rock that disappears into the cloud
    const step = 0.5, cols = Math.floor((W - 1) / step) + 1, rows = Math.floor((D - 1) / step) + 1, field = new Float32Array(cols * rows), ids = new Map();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const a = c * step, b = r * step, l = land(a, b); field[r * cols + c] = l > 1 || l < -9 ? -1 : Math.min(shore(a, b), 1 - l); }
    const vertex = (c, r) => {
      const key = Math.round(c * 256) * 65536 + Math.round(r * 256);
      if (ids.has(key)) return ids.get(key);
      const y = bank(c, r), n = [bank(c - 0.5, r) - bank(c + 0.5, r), 1, bank(c, r + 0.5) - bank(c, r - 0.5)], l = Math.hypot(...n), X = toX(c), Z = toZ(r), t = grass.piece(0, 0);
      const id = grass.corner(t, X, y, Z, n.map(v => v / l), mixed(scaled(grassTint, 0.62 + drift(c / 1.7, r / 1.7) * 0.55), rockTint, Math.min(1, Math.max(0, 1.1 - shore(c, r)) ** 1.5)), X / 6, -Z / 6, 0, 0);
      ids.set(key, id);
      return id;
    };
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const k = r * cols + c, q = [[c, r, field[k]], [c + 1, r, field[k + 1]], [c + 1, r + 1, field[k + cols + 1]], [c, r + 1, field[k + cols]]], poly = [];
      if (q.every(p => p[2] <= 0)) continue;
      q.forEach((a, i) => { const b = q[(i + 1) % 4]; if (a[2] > 0) poly.push(vertex(a[0] * step, a[1] * step)); if (a[2] > 0 !== b[2] > 0) { const t = a[2] / (a[2] - b[2]); poly.push(vertex((a[0] + (b[0] - a[0]) * t) * step, (a[1] + (b[1] - a[1]) * t) * step)); } });
      const t = grass.piece(0, 0);
      for (let i = 1; i < poly.length - 1; i++) t.idx.push(poly[0], poly[i], poly[i + 1]);
    }
  }
  const area = p => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
  function outlines(field, w, d) { // closed loops around everything above zero
    const next = new Map(), key = p => `${p[0].toFixed(3)},${p[1].toFixed(3)}`, loops = [];
    for (let r = 0; r < d - 1; r++) for (let c = 0; c < w - 1; c++) {
      const q = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]].map(([a, b]) => [a, b, field[b * w + a]]), up = [], down = [];
      if (q.every(p => p[2] > 0) || q.every(p => p[2] <= 0)) continue;
      for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; if (a[2] > 0 === b[2] > 0) continue; const t = a[2] / (a[2] - b[2]); (a[2] > 0 ? down : up).push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      down.forEach((p, i) => next.set(key(p), [p, up.length === 1 ? up[0] : up[i % up.length]]));
    }
    while (next.size) { const loop = []; let k = next.keys().next().value; while (next.has(k)) { const [p, to] = next.get(k); next.delete(k); loop.push(p); k = key(to); } if (loop.length > 5) loops.push(loop); }
    return loops;
  }
  { const field = new Float32Array(W * D), t = rock.piece(0, 0);
    for (let r = 0; r < D; r++) for (let c = 0; c < W; c++) field[r * W + c] = shore(c, r);
    const all = outlines(field, W, D).filter(l => Math.abs(area(l)) > 30), sign = Math.sign(area(all.reduce((a, b) => Math.abs(area(b)) > Math.abs(area(a)) ? b : a)));
    for (const loop of all) {
      if (Math.sign(area(loop)) !== sign) continue;
      const line = []; // even steps along the shore
      loop.forEach(a => { if (!line.length || Math.hypot(a[0] - line.at(-1)[0], a[1] - line.at(-1)[1]) > 0.9) line.push(a); });
      const n = line.length, mean = [0, 1].map(k => line.reduce((t, p) => t + p[k], 0) / n), rings = 11, grid = [];
      for (let k = 0; k <= rings; k++) for (let i = 0; i <= n; i++) {
        const m = i % n, p = line[m], a = line[(m + n - 4) % n], b = line[(m + 4) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * sign, ny = (b[0] - a[0]) / l * sign, t = k / rings;
        const bulge = (drift(m / 5 + k * 3.1, k * 1.7) - 0.45) * 3.4 * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.6), pull = t ** 1.5 * 9 - bulge, mid = t ** 2.4 * 0.35;
        const c = p[0] + nx * pull + (mean[0] - p[0]) * mid, r = p[1] + ny * pull + (mean[1] - p[1]) * mid;
        grid.push([toX(c), bank(p[0], p[1]) - t * 34 - (k ? drift(m / 3, k) * 1.6 : 0), toZ(r)]);
      }
      const go = n + 1;
      for (let k = 0; k < rings; k++) for (let i = 0; i < n; i++) { // sharp facets, like broken stone
        const q = [grid[k * go + i], grid[k * go + i + 1], grid[(k + 1) * go + i + 1], grid[(k + 1) * go + i]], order = sign > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3], tint = scaled(rockTint, 0.8 + drift(i / 4, k * 2.3) * 0.5), uv = [[i / 14, -k / 5], [(i + 1) / 14, -k / 5], [(i + 1) / 14, -(k + 1) / 5], [i / 14, -(k + 1) / 5]];
        for (const f of [0, 3]) {
          const [a, b, c] = [0, 1, 2].map(e => q[order[f + e]]), u = b.map((v, i) => v - a[i]), v = c.map((e, i) => e - a[i]), nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...nn) || 1, nor = nn.map(e => e / l);
          for (let e = 0; e < 3; e++) { const m = order[f + e]; t.idx.push(rock.corner(t, q[m][0], q[m][1], q[m][2], nor, tint, uv[m][0], uv[m][1], 0, 0)); }
        }
      }
    }
  }
  // ---- plants round the edge, outside the area people play in
  const low = [], tall = [];
  for (let i = 0; i < Math.max(W, D) * 9; i++) {
    const c = chance(i, 11) * W, r = chance(i, 12) * D, off = -land(c, r);
    if (off < 1.5 || off > 9 || shore(c, r) < 0.7) continue;
    const gc = Math.round((c - pad) / S), gr = Math.round((r - pad) / S);
    if ([-7, 0, 7].some(a => [-7, 0, 7].some(b => gr + a >= 0 && gr + a < h && gc + b >= 0 && gc + b < w && shape.kind[(gr + a) * w + gc + b]))) continue;
    const spot = k => [toX(c), bank(c, r) - 0.1, toZ(r), k];
    if (look.plant !== "bush" && look.plant !== "none" && off > 2 && tall.every(q => Math.hypot(q[0] - toX(c), q[2] - toZ(r)) > 3.2)) tall.push(spot(0.85 + chance(i, 13) * 0.45));
    else if (low.every(q => Math.hypot(q[0] - toX(c), q[2] - toZ(r)) > 1.5) && chance(i, 14) < 0.35) low.push(spot(0.45 + chance(i, 13) * 0.6));
  }

  let a = w, b = 0, c = h, d = 0;
  for (let i = 0; i < N; i++) if (kind[i]) { const x = i % w, r = (i - x) / w; if (x < a) a = x; if (x > b) b = x; if (r < c) c = r; if (r > d) d = r; }
  const bw = (b - a) * S, bd = (d - c) * S, near = new Uint8Array(N);
  for (let i = 0; i < N; i++) near[i] = kind[i] === KIND.box ? 170 : Math.min(255, room[i] / 3 * 255);
  const layers = { floors, crates, solid, lids, decks, glow, lintels, cover, grass, rock }, meshes = Object.fromEntries(Object.entries(layers).map(([k, l]) => [k, l.finish()]));
  return { w, h, S, X0, Z0, zero, middle, top: Math.max(middle, highest), meshes, kept, low, tall, near, grid: { kind, air, top, smooth, upper, room }, triangles: Object.values(layers).reduce((s, l) => s + l.count, 0),
    box: { cx: X0 + (a + b) / 2 * S, cz: Z0 - (c + d) / 2 * S, w: bw, d: bd, size: Math.max(bw, bd) + 10, middle } };
}

if (typeof document === "undefined" && typeof self !== "undefined") self.onmessage = e => {
  const data = layArena(e.data.shape, e.data.look), move = [data.near.buffer, ...Object.values(data.grid).map(a => a.buffer)];
  for (const tiles of Object.values(data.meshes)) for (const t of tiles) for (const a of Object.values(t)) move.push(a.buffer);
  self.postMessage({ id: e.data.id, data }, move);
};
