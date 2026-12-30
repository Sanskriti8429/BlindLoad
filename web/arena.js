"use strict";
/* Builds the arena from the shape that core/build_maps.py worked out: squares of
   20 cm with a height and a kind. Floors, steps, boxes, walls, openings and upper
   levels are where the match data puts them. Only the grass and rock are decoration.
   Row r runs along game x and column c along game y; world X = y and Z = -x, in metres. */
const KIND = { none: 0, floor: 1, box: 2, wall: 3, low: 4, opening: 5, stairs: 6, drop: 7 };
const LOW_WALL = 1.1, SILL = 1.0, LINTEL = 2.15, SLAB = 0.3; // our choice: the data shows an opening, not its exact height

function buildArena(shape, look, kit) {
  const { w, h, cell, corner } = shape, kind = shape.kind.map(k => k === KIND.drop ? 0 : k), air = i => shape.kind[i] === KIND.drop, S = cell / 100, N = w * h, none = -32000;
  const X0 = corner[1] * S, Z0 = -corner[0] * S; // world place of the grid's corner
  const h0 = shape.h0, h1 = shape.h1, top = new Float32Array(N), smooth = new Float32Array(N), upper = new Float32Array(N).fill(NaN);
  const walk = i => kind[i] === KIND.floor || kind[i] === KIND.stairs || kind[i] === KIND.box;
  let count = 0, sum = 0, lowest = Infinity, highest = -Infinity;
  for (let i = 0; i < N; i++) {
    smooth[i] = h0[i] === none ? 0 : h0[i] / 100;
    if (h1[i] !== none) upper[i] = Math.round(h1[i] / 5) * 0.05;
    if (kind[i] === KIND.floor || kind[i] === KIND.stairs) { count++; sum += smooth[i]; if (smooth[i] < lowest) lowest = smooth[i]; if (smooth[i] > highest) highest = smooth[i]; }
  }
  const zero = lowest; // the lowest floor is height 0
  highest -= zero;
  const middle = sum / Math.max(1, count) - zero;
  for (let i = 0; i < N; i++) if (kind[i]) smooth[i] -= zero;
  for (let i = 0; i < N; i++) upper[i] -= zero;
  const RISE = 0.18; // one step
  for (let i = 0; i < N; i++) {
    const y = smooth[i], k = kind[i];
    if (k === KIND.stairs) top[i] = Math.round(y / RISE) * RISE;
    else if (k === KIND.wall) top[i] = y;
    else if (k === KIND.low) top[i] = Math.round((y + LOW_WALL) * 10) / 10;
    else if (k === KIND.opening) top[i] = Math.round((y + SILL) * 10) / 10;
    else if (k) { // floors that are flat apart from noise are made exactly flat
      const c = i % w, a = Math.floor(i / w), near = [c > 1 ? i - 2 : i, c < w - 2 ? i + 2 : i, a > 1 ? i - 2 * w : i, a < h - 2 ? i + 2 * w : i].filter(j => kind[j] === k);
      const flat = near.every(j => Math.abs(smooth[j] - y) < 0.07);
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

  // ---- straight, clean edges: corners on an edge slide a few centimetres until they line up
  const cw = w + 1, ch = h + 1, px = new Float32Array(cw * ch), pz = new Float32Array(cw * ch), links = new Uint8Array(cw * ch);
  for (let r = 0; r <= h; r++) for (let c = 0; c <= w; c++) {
    const p = r * cw + c; px[p] = c; pz[p] = r;
    const q = (a, b) => a < 0 || b < 0 || a >= h || b >= w ? -1 : a * w + b, nw = q(r - 1, c - 1), ne = q(r - 1, c), sw = q(r, c - 1), se = q(r, c), cut = (a, b) => a >= 0 && b >= 0 && !joined(a, b);
    links[p] = (cut(nw, ne) ? 1 : 0) | (cut(sw, se) ? 2 : 0) | (cut(nw, sw) ? 4 : 0) | (cut(ne, se) ? 8 : 0); // edges leaving up, down, left, right
  }
  const steps = [-cw, cw, -1, 1];
  for (let pass = 0; pass < 4; pass++) {
    const ax = px.slice(), az = pz.slice();
    for (let p = 0; p < links.length; p++) {
      const l = links[p];
      if (!l) continue;
      let n = 0, sx = 0, sz = 0;
      for (let k = 0; k < 4; k++) if (l & 1 << k) { n++; sx += ax[p + steps[k]]; sz += az[p + steps[k]]; }
      if (n !== 2) continue; // where three edges meet, stay put
      const c = p % cw, r = (p - c) / cw, lim = v => Math.max(-0.55, Math.min(0.55, v));
      px[p] = c + lim((ax[p] + sx / 2) / 2 - c); pz[p] = r + lim((az[p] + sz / 2) / 2 - r);
    }
  }
  const wx = p => X0 + px[p] * S, wz = p => Z0 - pz[p] * S;

  // ---- how far each square is from the nearest thing that stops you, in metres
  const room = new Float32Array(N).fill(9), hush = new Float32Array(N).fill(9);
  for (let i = 0; i < N; i++) { if (!walk(i) || kind[i] === KIND.box) room[i] = 0; if (kind[i] !== KIND.wall) hush[i] = 0; }
  for (const d of [room, hush]) for (const back of [false, true]) for (let n = 0; n < N; n++) {
    const i = back ? N - 1 - n : n, c = i % w, r = (i - c) / w, s = back ? 1 : -1;
    const see = (a, b, e) => { if (a >= 0 && b >= 0 && a < h && b < w) d[i] = Math.min(d[i], d[a * w + b] + e * S); };
    see(r, c + s, 1); see(r + s, c, 1); see(r + s, c + s, 1.41); see(r + s, c - s, 1.41);
  }

  // ---- building the shapes
  const group = new T.Group(), V = (x, y, z) => new T.Vector3(x, y, z), linear = c => { const k = new T.Color(c); return [k.r, k.g, k.b]; };
  const mixed = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), scaled = (a, k) => a.map(v => v * k);
  const chance = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const drift = (x, y) => { const f = (a, b) => { const i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, s = t => t * t * (3 - 2 * t); return (chance(i, j) * (1 - s(u)) + chance(i + 1, j) * s(u)) * (1 - s(v)) + (chance(i, j + 1) * (1 - s(u)) + chance(i + 1, j + 1) * s(u)) * s(v); }; return f(x, y) * 0.6 + f(x * 2.3 + 9, y * 2.3) * 0.4; };
  const fresh = () => ({ pos: [], nor: [], col: [], uv: [], edge: [], share: [], ground: [] });
  function mesh(d, material, cast, receive) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(d.pos, 3)); g.setAttribute("color", new T.Float32BufferAttribute(d.col, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(d.uv, 2));
    if (d.edge?.length) g.setAttribute("edge", new T.Float32BufferAttribute(d.edge, 1));
    if (d.nor?.length) g.setAttribute("normal", new T.Float32BufferAttribute(d.nor, 3)); else g.computeVertexNormals();
    const m = new T.Mesh(g, material);
    m.castShadow = cast; m.receiveShadow = receive;
    group.add(m);
    return m;
  }
  const floorTint = linear(look.floor), wallTint = linear(look.wall), capTint = linear(look.cap), rockTint = linear(look.rock), grassTint = linear(look.grass), boxTint = mixed(linear(look.roof), linear(0xc98b52), 0.6), crateTints = look.crates.map(linear);
  // boxes that touch belong together and share a colour
  const crateOf = new Int16Array(N).fill(-1);
  { let n = 0; for (let i = 0; i < N; i++) if (kind[i] === KIND.box && crateOf[i] < 0) { const todo = [i]; crateOf[i] = n; while (todo.length) { const j = todo.pop(); for (const o of [j - 1, j + 1, j - w, j + w]) if (kind[o] === KIND.box && crateOf[o] < 0 && Math.abs(top[o] - top[j]) < 0.35) { crateOf[o] = n; todo.push(o); } } n++; } }
  const crateTint = i => crateTints[Math.floor(chance(crateOf[i], 3) * crateTints.length)];
  const floors = fresh(), solid = fresh(), roofs = fresh(), decks = fresh(), glow = fresh(), crates = fresh();
  const tint = i => { // higher floors are lighter, so levels are easy to tell apart
    const k = kind[i], up = Math.max(0, Math.min(1, smooth[i] / Math.max(2, highest)));
    if (k === KIND.box) return scaled(crateTint(i), 1.1);
    const base = mixed(scaled(floorTint, 1.0), scaled(capTint, 1.25), up * 0.8);
    return k === KIND.stairs ? mixed(base, capTint, 0.35) : base;
  };
  const cornerHeight = (i, r, c) => { // the average of the squares round this corner that belong to the same surface
    let s = 0, n = 0;
    for (const [a, b] of [[r - 1, c - 1], [r - 1, c], [r, c - 1], [r, c]]) { if (a < 0 || b < 0 || a >= h || b >= w) continue; const j = a * w + b; if (j === i || (kind[j] === kind[i] || (walk(i) && walk(j))) && joined(i, j)) { s += top[j]; n++; } }
    return s / n;
  };
  function lid(d, r, c, size, ys, color, share, tile, edges, normal) { // one level piece, size squares wide
    const p = [r * cw + c, r * cw + c + size, (r + size) * cw + c + size, (r + size) * cw + c];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const x = wx(p[k]), z = wz(p[k]);
      d.pos.push(x, ys[k], z); d.nor.push(...normal); d.col.push(...color); d.uv.push(x / tile, -z / tile); d.edge.push(edges[k]); d.share.push(share); d.ground.push(NaN);
    }
  }
  // big flat areas become big pieces, which keeps the picture fast
  const used = new Uint8Array(N), calm = (r, c, n) => {
    const i = r * w + c;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const j = i + a * w + b; if (used[j] || kind[j] !== kind[i] || Math.abs(top[j] - top[i]) > 0.001 || (kind[i] === KIND.wall && hush[j] < 0.35)) return false; }
    for (let a = 0; a <= n; a++) for (let b = 0; b <= n; b++) if (links[(r + a) * cw + c + b]) return false;
    for (const [a, b] of [[-1, 0], [n, 0], [0, -1], [0, n]]) for (let e = 0; e < n; e++) { const j = (r + a + (a ? 0 : e)) * w + c + b + (b ? 0 : e); if (Math.abs(top[j] - top[i]) > 0.001) return false; }
    return true;
  };
  const dirt = (r, c) => { const i = Math.min(h - 1, r) * w + Math.min(w - 1, c); return kind[i] === KIND.box ? 2 : Math.min(3, room[i]); };
  for (const n of [16, 8, 4, 2, 1]) for (let r = 1; r + n < h; r += n) for (let c = 1; c + n < w; c += n) {
    const i = r * w + c, k = kind[i];
    if (!k || used[i] || (n > 1 && !calm(r, c, n))) continue;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) used[i + a * w + b] = 1;
    const ys = n > 1 || k === KIND.stairs || !walk(i) ? [top[i], top[i], top[i], top[i]] : [cornerHeight(i, r, c), cornerHeight(i, r, c + 1), cornerHeight(i, r + 1, c + 1), cornerHeight(i, r + 1, c)];
    const g = V(-(ys[1] + ys[2] - ys[0] - ys[3]) / (2 * S * n), 1, (ys[2] + ys[3] - ys[0] - ys[1]) / (2 * S * n)).normalize(), nor = [g.x, g.y, g.z];
    const edges = [dirt(r, c), dirt(r, c + n), dirt(r + n, c + n), dirt(r + n, c)];
    if (k === KIND.wall) lid(roofs, r, c, n, ys, hush[i] < 0.42 ? scaled(capTint, 0.95) : scaled(mixed(wallTint, floorTint, 0.55), 0.42), 1, 8, edges, nor);
    else if (k === KIND.low || k === KIND.opening) lid(roofs, r, c, n, ys, k === KIND.low ? scaled(boxTint, 0.9) : scaled(capTint, 0.9), 0, 8, edges, nor);
    else lid(k === KIND.box ? crates : floors, r, c, n, ys, tint(i), 0, k === KIND.box ? 2 : 8, edges, nor);
  }

  // upright faces between two heights
  const dark = scaled(mixed(wallTint, floorTint, 0.6), 0.46), body = scaled(wallTint, 1.05), rim = scaled(capTint, 0.98), drop = scaled(mixed(floorTint, wallTint, 0.35), 0.72);
  function upright(d, p, q, y1, y2, s1, s2, color, normal, ground) { // y as [at p, at q]; s = share of the wall height
    const u = Math.abs(normal[0]) > Math.abs(normal[2]) ? [wz(p) / 8, wz(q) / 8] : [wx(p) / 8, wx(q) / 8];
    for (const [k, up] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      const e = k ? q : p, y = up ? y2[k] : y1[k];
      d.pos.push(wx(e), y, wz(e)); d.nor.push(...normal); d.col.push(...color); d.uv.push(u[k], y / 4); d.share.push(up ? s2 : s1); d.ground.push(ground); d.edge.push(2);
    }
  }
  function wallBetween(i, j, p, q, rp, cp, rq, cq, out) { // i is the higher square, out points from i to j
    const nx = wz(p) - wz(q), nz = wx(q) - wx(p), l = Math.hypot(nx, nz) || 1, flip = nx * out[0] + nz * out[1] < 0 ? -1 : 1, normal = [nx / l * flip, 0, nz / l * flip];
    if (flip < 0) { [p, q] = [q, p]; [rp, cp, rq, cq] = [rq, cq, rp, cp]; } // faces turn towards the lower side
    const k = kind[i], at = (s, r, c) => walk(s) && kind[s] !== KIND.stairs ? cornerHeight(s, r, c) : top[s];
    const a = [at(i, rp, cp), at(i, rq, cq)], b = kind[j] ? [at(j, rp, cp), at(j, rq, cq)] : [top[i] - 2.2, top[i] - 2.2], sj = kind[j] === KIND.wall ? 1 : 0, g = Math.min(b[0], b[1]);
    const plus = (y, d) => [y[0] + d, y[1] + d];
    if (k === KIND.wall) {
      if (sj) { upright(solid, p, q, b, a, 1, 1, dark, normal, g); return; }
      const foot = plus(b, 0.34), most = plus(a, -0.13);
      upright(solid, p, q, b, foot, 0, 0, dark, normal, g); upright(solid, p, q, foot, most, 0, 1, body, normal, g); upright(solid, p, q, most, a, 1, 1, rim, normal, g);
      return;
    }
    if (k === KIND.box) { // the sides of a crate, with planks or ribs that start at the floor
      const from = crates.uv.length;
      upright(crates, p, q, b, a, 0, 0, crateTint(i), normal, g);
      for (let n = from; n < crates.uv.length; n += 2) { crates.uv[n] *= 4; crates.uv[n + 1] = crates.uv[n + 1] * 2 - g / 2; }
      return;
    }
    const color = k === KIND.low ? scaled(boxTint, 0.8) : k === KIND.opening ? body : k === KIND.stairs ? scaled(drop, 1.25) : drop;
    if (a[0] - b[0] < 0.36 && a[1] - b[1] < 0.36) { upright(solid, p, q, b, a, 0, 0, color, normal, g); return; }
    const lip = plus(a, -0.09);
    upright(solid, p, q, b, lip, 0, 0, color, normal, g); upright(solid, p, q, lip, a, 0, 0, rim, normal, g);
    if (k === KIND.opening) upright(glow, p, q, plus(a, -0.07), plus(a, -0.01), 0, 0, [1, 1, 1], normal, g);
  }
  const lintels = fresh();
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
    const i = r * w + c;
    for (const side of [0, 1]) { // the neighbour in the next column, then in the next row
      if (side ? r + 1 >= h : c + 1 >= w) continue;
      const j = side ? i + w : i + 1;
      if (joined(i, j)) continue;
      const p = side ? (r + 1) * cw + c : r * cw + c + 1, q = (r + 1) * cw + c + 1, rp = side ? r + 1 : r, cp = side ? c : c + 1, hi = n => !kind[n] ? -1e9 : top[n] + (kind[n] === KIND.wall ? 50 : 0), first = hi(i) >= hi(j), out = side ? [0, -1] : [1, 0];
      wallBetween(first ? i : j, first ? j : i, p, q, rp, cp, r + 1, c + 1, first ? out : out.map(v => -v));
      const o = kind[i] === KIND.opening ? i : kind[j] === KIND.opening ? j : -1, other = o === i ? j : i;
      if (o >= 0 && kind[other] !== KIND.opening && kind[other] !== KIND.wall) { const y = top[o] - SILL; for (const n of [1, -1]) upright(lintels, n > 0 ? p : q, n > 0 ? q : p, [y, y], [y, y], 0, 1, body, side ? [0, 0, n] : [n, 0, 0], y); }
    }
    // upper floors
    if (!Number.isNaN(upper[i])) {
      const y = upper[i];
      lid(decks, r, c, 1, [y, y, y, y], mixed(floorTint, capTint, 0.75), 0, 8, [2, 2, 2, 2], [0, 1, 0]);
      for (const [a, b, p, q, n] of [[r, c + 1, r * cw + c + 1, (r + 1) * cw + c + 1, [1, 0, 0]], [r, c - 1, (r + 1) * cw + c, r * cw + c, [-1, 0, 0]], [r + 1, c, (r + 1) * cw + c + 1, (r + 1) * cw + c, [0, 0, -1]], [r - 1, c, r * cw + c, r * cw + c + 1, [0, 0, 1]]]) {
        const j = a * w + b;
        if (Math.abs(upper[j] - y) < 0.4 || (walk(j) && Math.abs(top[j] - y) < 0.4)) continue;
        upright(decks, p, q, [y - SLAB, y - SLAB], [y, y], 0, 0, rim, n, y);
      }
    }
  }
  mesh(floors, look.ground === "soft" ? kit.soft : kit.floor, true, true);
  if (crates.pos.length) mesh(crates, look.metal ? kit.container : kit.crate, true, true);
  const wallMesh = mesh(solid, kit.wall, true, true), roofMesh = mesh(roofs, kit.flat, true, true);
  if (decks.pos.length) mesh(decks, kit.deck, true, true);
  if (glow.pos.length) mesh(glow, kit.strip, false, false);
  const lintelMesh = lintels.pos.length ? mesh(lintels, kit.wall, true, true) : null;

  // ---- roofs: every solid block is a building, so it gets a roof in the style of its map
  const cover = fresh(), START = 0.5, onTop = [];
  {
    // how deep inside a block every square is, in metres (exact distance, one direction at a time)
    const line = (f, n) => { const v = [0], z = [-1e9, 1e9], out = new Float32Array(n); let k = 0; for (let q = 1; q < n; q++) { let x; do { x = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); } while (x <= z[k] && --k > -1); v[++k] = q; z[k] = x; z[k + 1] = 1e9; } k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; out[q] = (q - v[k]) ** 2 + f[v[k]]; } return out; };
    const deep = new Float32Array(N), base = new Float32Array(N).fill(-1e6);
    for (let i = 0; i < N; i++) deep[i] = kind[i] === KIND.wall ? 1e6 : 0;
    for (let c = 0; c < w; c++) { const f = new Float32Array(h); for (let r = 0; r < h; r++) f[r] = deep[r * w + c]; const o = line(f, h); for (let r = 0; r < h; r++) deep[r * w + c] = o[r]; }
    for (let r = 0; r < h; r++) deep.set(line(deep.slice(r * w, r * w + w), w), r * w);
    for (let i = 0; i < N; i++) deep[i] = Math.max(0, Math.sqrt(Math.min(1e6, deep[i])) - 0.5) * S;
    // the roof rests on the highest wall close by, then the steps between are evened out
    const R = 6, widest = (from, step) => { const to = new Float32Array(N).fill(-1e6); for (let i = 0; i < N; i++) if (deep[i]) for (let e = -R; e <= R; e++) { const j = i + e * step; if (deep[j] && from[j] > to[i]) to[i] = from[j]; } return to; };
    const walls = new Float32Array(N).fill(-1e6);
    for (let i = 0; i < N; i++) if (deep[i]) walls[i] = smooth[i];
    base.set(widest(widest(walls, 1), w));
    for (let pass = 0; pass < 8; pass++) for (const step of [1, w]) { const was = base.slice(); for (let i = 3 * w; i < N - 3 * w; i++) if (deep[i]) { let t = 0, n = 0; for (const e of [-3, -1, 0, 1, 3]) if (deep[i + e * step]) { t += was[i + e * step]; n++; } base[i] = t / n; } }
    // one building has one roof height, unless it runs down a slope
    { const seen = new Uint8Array(N);
      for (let i = 0; i < N; i++) if (deep[i] > 0.75 && !seen[i]) {
        const all = [i]; seen[i] = 1;
        for (let k = 0; k < all.length; k++) for (const o of [all[k] - 1, all[k] + 1, all[k] - w, all[k] + w]) if (!seen[o] && deep[o] > 0.75) { seen[o] = 1; all.push(o); }
        const ys = Float32Array.from(all, j => base[j]).sort(), lo = ys[Math.floor(ys.length * 0.1)], hi = ys[Math.floor(ys.length * 0.9)];
        if (hi - lo > 2.6) continue;
        for (const j of all) for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) { const o = j + a * w + b; if (deep[o] && deep[o] <= 0.75 || o === j) base[o] = hi; }
      } }
    for (let pass = 0; pass < 3; pass++) for (const step of [1, w]) { const was = deep.slice(); for (let i = 2 * w; i < N - 2 * w; i++) if (was[i]) deep[i] = (was[i - step] + was[i] * 2 + was[i + step]) / 4; }
    const style = look.roofs, rise = d => { // how high the roof is this far in
      const e = d - START;
      if (style === "tiled") return 0.10 + Math.min(e, 4.2) * 0.44;
      if (style === "metal") return 0.12 + Math.min(e, 5) * 0.16;
      if (style === "stone") { const n = e / 1.3, step = Math.min(3, Math.floor(n)), part = n - step; return 0.16 + (step + (step < 3 ? Math.max(0, Math.min(1, (part - 0.78) / 0.22)) : 0)) * 0.42; }
      return 0.55 - (e > 0.35 ? Math.min(1, (e - 0.35) / 0.2) * 0.42 : 0); // flat, behind a low edge
    };
    const roofTint = linear(look.roof), edgeTint = scaled(capTint, 0.95), step = 2, put = (p, y, n, color, u, v) => { cover.pos.push(p[0], y, p[1]); cover.nor.push(...n); cover.col.push(...color); cover.uv.push(u, v); cover.share.push(1); cover.ground.push(NaN); };
    const at = (r, c) => { const i = r * w + c; let d = 0, b = 0, n = 0, f = 1e6; for (const j of [i, i - 1, i - w, i - w - 1]) { d += deep[j]; if (deep[j]) { b += base[j]; f = Math.min(f, walls[j]); n++; } } return { x: X0 + c * S, z: Z0 - r * S, d: d / 4, b: n ? b / n : 0, f: n ? f : 0 }; };
    for (let r = step; r + step < h; r += step) for (let c = step; c + step < w; c += step) {
      const q = [at(r, c), at(r, c + step), at(r + step, c + step), at(r + step, c)];
      if (q.every(p => p.d <= START)) continue;
      const poly = [], cuts = [];
      q.forEach((a, i) => { const b = q[(i + 1) % 4]; if (a.d > START) poly.push(a); if (a.d > START !== b.d > START && a.d && b.d) { const t = (START - a.d) / (b.d - a.d), m = k => a[k] + (b[k] - a[k]) * t, p = { x: m("x"), z: m("z"), d: START + 0.001, b: m("b"), f: Math.min(a.f, b.f) }; poly.push(p); cuts.push(p); } });
      if (poly.length < 3) continue;
      const y = p => p.b + rise(p.d), gx = (q[1].d + q[2].d - q[0].d - q[3].d), gz = (q[0].d + q[1].d - q[2].d - q[3].d), sideways = Math.abs(gx) > Math.abs(gz); // uphill direction
      const e1 = poly[1], e0 = poly[0], e2 = poly[2], nn = V(e1.x - e0.x, y(e1) - y(e0), e1.z - e0.z).cross(V(e2.x - e0.x, y(e2) - y(e0), e2.z - e0.z)).normalize();
      if (nn.y < 0) nn.negate();
      const shade = style === "flat" && q[0].d < START + 0.4 ? edgeTint : scaled(roofTint, 0.92 + drift(c / 40, r / 40) * 0.2), tile = style === "tiled" ? 4 : style === "metal" ? 3 : 8;
      for (let i = 1; i < poly.length - 1; i++) for (const p of [poly[0], poly[i], poly[i + 1]]) { const u = sideways ? p.z : p.x, v = sideways ? p.x * Math.sign(gx || 1) : p.z * Math.sign(gz || 1); put([p.x, p.z], y(p), [nn.x, nn.y, nn.z], shade, u / tile, v / tile); }
      if (cuts.length === 2) { // the edge of the roof hangs down to the wall
        const [a, b] = cuts, l = Math.hypot(b.x - a.x, b.z - a.z) || 1, out = [-gx, 0, -gz], ol = Math.hypot(gx, gz) || 1, n = [out[0] / ol, 0, out[2] / ol];
        for (const [p, low] of [[a, 1], [b, 1], [b, 0], [a, 1], [b, 0], [a, 0]]) { const down = low * (y(p) - p.f + 0.3); put([p.x, p.z], y(p) - down, n, low ? wallTint : edgeTint, (p === a ? 0 : l) / 4, down / 4); }
      }
      if (cuts.length === 0 && q[0].d > 1.9 && chance(r, c) < (style === "tiled" ? 0.004 : 0.012)) onTop.push({ x: q[0].x, z: q[0].z, y: y(q[0]), d: q[0].d, s: chance(c, r), sideways });
    }
  }
  const coverMesh = cover.pos.length ? mesh(cover, { tiled: kit.roof, metal: kit.sheet, stone: kit.flat, flat: kit.flat }[look.roofs], true, true) : null;
  if (coverMesh) coverMesh.material.side = T.DoubleSide;
  // ---- things on the roofs, where nobody can stand: chimneys, air conditioners or domes
  const above = new T.Group();
  group.add(above);
  {
    const kept = [], o = new T.Object3D(), shade = new T.Color();
    for (const p of onTop) if (kept.length < 60 && kept.every(q => Math.hypot(q.x - p.x, q.z - p.z) > (look.machines ? 7 : 4.5))) kept.push(p);
    const scatter = (list, shape, material, size, color) => {
      if (!list.length) return;
      const m = new T.InstancedMesh(shape, material, list.length);
      list.forEach((p, i) => { const [a, b, c, up] = size(p); o.position.set(p.x, p.y + up, p.z); o.rotation.set(0, p.sideways ? Math.PI / 2 : 0, 0); o.scale.set(a, b, c); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, shade.set(color(p))); });
      m.castShadow = m.receiveShadow = true; m.frustumCulled = false; above.add(m);
    };
    const cube = new T.BoxGeometry(1, 1, 1);
    if (look.chimneys) { scatter(kept, cube, kit.plain, () => [0.62, 1.5, 0.5, 0.2], () => look.wall); scatter(kept, cube, kit.plain, () => [0.78, 0.12, 0.66, 0.98], () => look.cap); }
    if (look.machines) { scatter(kept, cube, kit.metal, p => [1.1 + p.s, 0.75, 1.0, 0.37], () => 0xb9c2ca); scatter(kept, new T.CylinderGeometry(0.36, 0.36, 0.1, 16), kit.metal, () => [1, 1, 1, 0.78], () => 0x39434d); }
    if (look.domes) { const wide = []; for (const p of kept) if (p.d > 2.4 && wide.length < 7 && wide.every(q => Math.hypot(q.x - p.x, q.z - p.z) > 13)) wide.push(p); scatter(wide, new T.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), kit.plain, () => [1.9, 1.7, 1.9, 0.5], () => look.domes); scatter(wide, new T.CylinderGeometry(2.0, 2.1, 0.6, 28), kit.plain, () => [1, 1, 1, 0.25], () => look.cap); }
  }

  // ---- the ground around it, on a rougher grid of one metre
  const pad = 12, W = Math.ceil(w * S) + 2 * pad, D = Math.ceil(h * S) + 2 * pad;
  const mask = new Float32Array(W * D), high = new Float32Array(W * D), known = new Uint8Array(W * D);
  for (let i = 0; i < N; i++) if (kind[i]) { const c = i % w, j = (Math.floor((i - c) / w * S) + pad) * W + Math.floor(c * S) + pad; high[j] = known[j] ? Math.min(high[j], smooth[i]) : smooth[i]; known[j] = 1; mask[j] = 1; }
  for (let pass = 0; pass < pad + 6; pass++) { // carry heights outwards
    const was = known.slice();
    for (let i = W + 1; i < W * D - W - 1; i++) { if (was[i]) continue; let s = 0, n = 0; for (const o of [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1]) if (was[i + o]) { s += high[i + o]; n++; } if (n) { high[i] = s / n; known[i] = 1; } }
  }
  const soften = (a, times) => { for (let t = 0; t < times; t++) { const b = a.slice(); for (let i = W + 1; i < W * D - W - 1; i++) a[i] = (b[i] * 4 + (b[i - 1] + b[i + 1] + b[i - W] + b[i + W]) * 2 + b[i - W - 1] + b[i - W + 1] + b[i + W - 1] + b[i + W + 1]) / 16; } return a; };
  soften(high, 6);
  const sampler = (a, sw, sd, per) => (c, r) => {
    c = Math.max(0, Math.min(sw - 1.001, c * per)); r = Math.max(0, Math.min(sd - 1.001, r * per));
    const i = Math.floor(c), j = Math.floor(r), u = c - i, v = r - j, p = j * sw + i;
    return (a[p] * (1 - u) + a[p + 1] * u) * (1 - v) + (a[p + sw] * (1 - u) + a[p + sw + 1] * u) * v;
  };
  const level = sampler(high, W, D, 1), toX = c => X0 + c - pad + 0.5, toZ = r => Z0 - (r - pad + 0.5);
  // ---- outlines: follow the edge of a field, used for the island's shore
  const area = p => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
  function outlines(field, w, d, cut) { // closed loops around everything above cut
    const next = new Map(), key = p => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
    for (let r = 0; r < d - 1; r++) for (let c = 0; c < w - 1; c++) {
      const q = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]].map(([a, b]) => [a, b, field[b * w + a] - cut]), up = [], down = [];
      for (let i = 0; i < 4; i++) {
        const a = q[i], b = q[(i + 1) % 4];
        if (a[2] > 0 === b[2] > 0) continue;
        const t = a[2] / (a[2] - b[2]), p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        (a[2] > 0 ? down : up).push(p);
      }
      down.forEach((p, i) => { const to = up.length === 1 ? up[0] : up[i % up.length]; next.set(key(p), [p, to]); });
    }
    const loops = [];
    while (next.size) {
      const loop = [];
      let k = next.keys().next().value;
      while (next.has(k)) { const [p, to] = next.get(k); next.delete(k); loop.push(p); k = key(to); }
      if (loop.length > 5) loops.push(loop);
    }
    return loops;
  }
  const soft = soften(mask.slice(), 2), edges = outlines(soft, W, D, 0.5), biggest = edges.reduce((a, b) => Math.abs(area(b)) > Math.abs(area(a)) ? b : a), sign = Math.sign(area(biggest));
  const outer = edges.filter(l => Math.sign(area(l)) === sign && Math.abs(area(l)) > 12);
  // ---- distance to the nearest wall, in metres: positive on the floor
  const per = 2, w2 = W * per, d2 = D * per;
  function distances(loops) {
    const out = new Float32Array(w2 * d2), edges = loops.flatMap(l => l.map((a, i) => [...a, ...l[(i + 1) % l.length]]));
    for (let r = 0; r < d2; r++) for (let c = 0; c < w2; c++) {
      const x = c / per, y = r / per;
      let near = 1e9, inside = false;
      for (const [ax, ay, bx, by] of edges) {
        const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1))), ex = x - ax - dx * t, ey = y - ay - dy * t, e = ex * ex + ey * ey;
        if (e < near) near = e;
        if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
      }
      out[r * w2 + c] = Math.sqrt(near) * (inside ? 1 : -1);
    }
    return out;
  }
  const land = sampler(distances(outer), w2, d2, per);
  function sheet(field, step, height, shade, tile) { // everything above zero, as a gently sloping surface
    const data = { pos: [], col: [], uv: [], nor: [], edge: [] }, cols = Math.floor((W - 1) / step), rows = Math.floor((D - 1) / step);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const q = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]].map(([a, b]) => [a * step, b * step, field(a * step, b * step)]), poly = [];
      if (q.every(p => p[2] <= 0)) continue;
      q.forEach((a, i) => { const b = q[(i + 1) % 4]; if (a[2] > 0) poly.push(a); if (a[2] > 0 !== b[2] > 0) { const t = a[2] / (a[2] - b[2]); poly.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } });
      for (let i = 1; i < poly.length - 1; i++) for (const p of [poly[0], poly[i], poly[i + 1]]) {
        const y = height(p[0], p[1]), n = V(height(p[0] - 0.5, p[1]) - height(p[0] + 0.5, p[1]), 1, height(p[0], p[1] + 0.5) - height(p[0], p[1] - 0.5)).normalize(), X = toX(p[0]), Z = toZ(p[1]);
        data.pos.push(X, y, Z); data.nor.push(n.x, n.y, n.z); data.uv.push(X / tile, -Z / tile); data.col.push(...shade(p[0], p[1], y)); data.edge.push(3);
      }
    }
    return data;
  }
  // ---- the island: a grassy ledge, then rock that disappears into the cloud
  const ledge = (c, r) => 4.2 + (drift(c / 7, r / 7) - 0.4) * 3.4, shore = (c, r) => land(c, r) + ledge(c, r);
  const bank = (c, r) => { const e = Math.max(0, -land(c, r)); return level(c, r) - 0.5 - 0.05 * e * e + (drift(c / 2.5, r / 2.5) - 0.5) * 0.35 * Math.min(1, e / 1.5); };
  mesh(sheet((c, r) => Math.min(shore(c, r), 1.0 - land(c, r)), 0.5, bank, (c, r) => mixed(scaled(grassTint, 0.62 + drift(c / 1.7, r / 1.7) * 0.55), rockTint, Math.min(1, Math.max(0, 1.1 - shore(c, r)) ** 1.5)), 6), kit.grass, false, true);
  { const field = new Float32Array(W * D);
    for (let r = 0; r < D; r++) for (let c = 0; c < W; c++) field[r * W + c] = shore(c, r);
    const data = { pos: [], col: [], uv: [] };
    for (const loop of outlines(field, W, D, 0)) {
      if (Math.sign(area(loop)) !== sign || Math.abs(area(loop)) < 30) continue;
      const line = []; // even steps along the shore
      loop.forEach(a => { if (!line.length || Math.hypot(a[0] - line.at(-1)[0], a[1] - line.at(-1)[1]) > 0.9) line.push(a); });
      const n = line.length, s = Math.sign(area(line)), mean = [0, 1].map(k => line.reduce((t, p) => t + p[k], 0) / n), rings = 11;
      const at = (i, k) => {
        i = (i + n) % n;
        const p = line[i], a = line[(i + n - 4) % n], b = line[(i + 4) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * s, ny = (b[0] - a[0]) / l * s, t = k / rings;
        const bulge = (drift(i / 5 + k * 3.1, k * 1.7) - 0.45) * 3.4 * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.6), pull_ = t ** 1.5 * 9 - bulge, mid = t ** 2.4 * 0.35;
        const c = p[0] + nx * pull_ + (mean[0] - p[0]) * mid, r = p[1] + ny * pull_ + (mean[1] - p[1]) * mid;
        return V(toX(c), bank(p[0], p[1]) - t * 34 - (k ? drift(i / 3, k) * 1.6 : 0), toZ(r));
      };
      for (let k = 0; k < rings; k++) for (let i = 0; i < n; i++) {
        const q = [at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1)], u = i / 14, order = s > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
        const tint = scaled(rockTint, 0.8 + drift(i / 4, k * 2.3) * 0.5), uv = [[u, -k / 5], [u + 1 / 14, -k / 5], [u + 1 / 14, -(k + 1) / 5], [u, -(k + 1) / 5]];
        for (const w of order) { data.pos.push(q[w].x, q[w].y, q[w].z); data.col.push(...tint); data.uv.push(...uv[w]); }
      }
    }
    mesh(data, kit.rock, false, true);
  }

  // ---- plants round the edge, outside the area people play in
  {
    const parts = { // each plant is one shape with its own colours, one unit is one metre
      bush: () => { const blob = T.mergeVertices(new T.IcosahedronGeometry(1, 3).deleteAttribute("normal").deleteAttribute("uv")), p = blob.attributes.position; for (let i = 0; i < p.count; i++) { const v = V(p.getX(i), p.getY(i), p.getZ(i)), k = 0.72 + drift(v.x * 2.1 + 7 + v.z, v.y * 2.3 + v.z * 1.7 + 5) * 0.6; p.setXYZ(i, v.x * k * 0.8, v.y * k * 0.7 + 0.35, v.z * k * 0.8); } blob.computeVertexNormals(); return [[blob, look.plant === "none" ? 0xffffff : look.ground === "soft" ? 0x7f9455 : look.grass]]; },
      pine: () => [[new T.CylinderGeometry(0.09, 0.15, 1.2, 6).translate(0, 0.6, 0), 0x5a4030], ...[0, 1, 2, 3].map(k => [new T.ConeGeometry(1.05 - k * 0.22, 1.25, 9).rotateY(k).translate(0, 1.35 + k * 0.72, 0), [0x2f5a40, 0x34654a, 0x3b7050, 0x457c58][k]])],
      cypress: () => [[new T.CylinderGeometry(0.08, 0.1, 0.6, 6).translate(0, 0.3, 0), 0x5a4030], [new T.SphereGeometry(1, 10, 10).scale(0.48, 1.9, 0.48).translate(0, 2.3, 0), 0x3f6a3f]],
      palm: () => { const out = []; for (let k = 0; k < 5; k++) out.push([new T.CylinderGeometry(0.11 - k * 0.008, 0.13 - k * 0.008, 0.82, 7).rotateZ(-0.05 * k).translate(0.05 * k * k * 0.8, 0.4 + k * 0.78, 0), k % 2 ? 0x8d6b48 : 0x9c7a55]); for (let k = 0; k < 9; k++) { const leaf = new T.PlaneGeometry(1.9, 0.42, 6, 2).rotateX(-Math.PI / 2).translate(0.95, 0, 0), p = leaf.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, 0.35 * x - 0.36 * x * x - Math.abs(z) * 0.4); p.setZ(i, z * Math.sin(Math.min(1, x / 1.9 + 0.12) * Math.PI) * 1.2); } leaf.computeVertexNormals(); out.push([leaf.rotateY(k * 0.698).translate(0.62, 3.86, 0), k % 2 ? 0x4f8a3c : 0x5f9a45]); } return out; },
      blossom: () => [[new T.CylinderGeometry(0.1, 0.18, 1.5, 7).translate(0, 0.75, 0), 0x5b4238], ...[[0, 2.2, 0, 0.95], [0.6, 1.9, 0.2, 0.7], [-0.55, 1.95, -0.25, 0.72], [0.1, 1.8, 0.62, 0.62]].map(([x, y, z, k]) => [new T.IcosahedronGeometry(k, 2).translate(x, y, z), 0xf2b3c8])],
      cactus: () => [[new T.CapsuleGeometry(0.2, 1.7, 4, 9).translate(0, 1.0, 0), 0x5f8a55], [new T.CapsuleGeometry(0.13, 0.55, 4, 8).translate(0.46, 1.35, 0), 0x6a955e], [new T.CapsuleGeometry(0.12, 0.35, 4, 8).rotateZ(1.57).translate(0.3, 1.0, 0), 0x5f8a55], [new T.CapsuleGeometry(0.12, 0.4, 4, 8).translate(-0.42, 1.6, 0), 0x6a955e], [new T.CapsuleGeometry(0.11, 0.3, 4, 8).rotateZ(1.57).translate(-0.28, 1.3, 0), 0x5f8a55]],
    };
    const grow = (type, spots) => {
      if (!spots.length) return;
      const shape = T.mergeGeometries(parts[type]().map(([g, color]) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute("uv"); const [a, b, c] = linear(color), col = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < col.length; i += 3) { col[i] = a; col[i + 1] = b; col[i + 2] = c; } g.setAttribute("color", new T.BufferAttribute(col, 3)); return g; }));
      const m = new T.InstancedMesh(shape, kit.leaf, spots.length), o = new T.Object3D(), tone = new T.Color();
      spots.forEach(([c, r, y, k], i) => { o.position.set(toX(c), y - 0.1, toZ(r)); o.rotation.set(0, i * 2.4, 0); o.scale.setScalar(k); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, tone.setScalar(0.8 + chance(i, 5) * 0.45)); });
      m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
      group.add(m);
    };
    const low = [], high_ = [];
    for (let i = 0; i < Math.max(W, D) * 9; i++) {
      const c = chance(i, 11) * W, r = chance(i, 12) * D, off = -land(c, r);
      const gc = Math.round((c - pad) / S), gr = Math.round((r - pad) / S);
      if (off < 1.5 || shore(c, r) < 0.7 || [-7, 0, 7].some(a => [-7, 0, 7].some(b => gr + a >= 0 && gr + a < h && gc + b >= 0 && gc + b < w && shape.kind[(gr + a) * w + gc + b]))) continue;
      if (look.plant !== "bush" && look.plant !== "none" && off > 2 && high_.every(q => Math.hypot(q[0] - c, q[1] - r) > 3.2)) high_.push([c, r, bank(c, r), 0.85 + chance(i, 13) * 0.45]);
      else if (low.every(q => Math.hypot(q[0] - c, q[1] - r) > 1.5) && chance(i, 14) < 0.35) low.push([c, r, bank(c, r), 0.45 + chance(i, 13) * 0.6]);
    }
    grow("bush", low);
    if (high_.length) grow(look.plant, high_);
  }

  // ---- walls rise when the camera comes close, and sink for the overview
  let tall = -1;
  const moving = [[wallMesh, solid], [roofMesh, roofs], ...(coverMesh ? [[coverMesh, cover]] : [])].map(([m, d]) => ({ m, base: Float32Array.from(d.pos.filter((_, i) => i % 3 === 1)), share: d.share, ground: d.ground }));
  function setWalls(height) {
    if (Math.abs(height - tall) < 0.004) return false;
    tall = height;
    above.position.y = height;
    for (const { m, base, share, ground } of moving) {
      const p = m.geometry.attributes.position, uv = m.geometry.attributes.uv;
      for (let i = 0; i < base.length; i++) { const y = base[i] + share[i] * height; p.array[i * 3 + 1] = y; if (!Number.isNaN(ground[i])) uv.array[i * 2 + 1] = (y - ground[i]) / 4; }
      p.needsUpdate = uv.needsUpdate = true;
    }
    if (lintelMesh) { // the beam over an opening only shows once the walls are taller than it
      const p = lintelMesh.geometry.attributes.position;
      lintelMesh.visible = height > LINTEL + 0.1;
      for (let i = 0; i < p.count; i++) p.array[i * 3 + 1] = lintels.ground[i] + (lintels.share[i] ? height : LINTEL);
      p.needsUpdate = true;
    }
    return true;
  }
  setWalls(1.7);
  for (const m of [wallMesh, roofMesh, lintelMesh, coverMesh]) if (m) { m.geometry.computeBoundingSphere(); m.frustumCulled = false; }

  // ---- questions the rest of the app asks
  const index = (X, Z) => { const c = Math.floor((X - X0) / S), r = Math.floor((Z0 - Z) / S); return c < 0 || r < 0 || c >= w || r >= h ? -1 : r * w + c; };
  function heightAt(X, Z, near) { // near: the height somebody was at, to tell two floors apart
    const i = index(X, Z);
    if (i < 0 || !kind[i]) return middle;
    const low = walk(i) ? smooth[i] : smooth[i], up = upper[i];
    return near !== undefined && !Number.isNaN(up) && Math.abs(up - near) < Math.abs(low - near) ? up : low;
  }
  const openAt = (X, Z) => { const i = index(X, Z); return i >= 0 && walk(i); };
  function sees(ax, az, bx, bz, ya = heightAt(ax, az), yb = heightAt(bx, bz)) { // from one person's eyes to another's head
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.12), y1 = ya + 1.55, y2 = yb + 1.45;
    for (let k = 2; k < n - 1; k++) {
      const t = k / n, i = index(ax + (bx - ax) * t, az + (bz - az) * t), y = y1 + (y2 - y1) * t;
      if (i >= 0 && air(i)) continue; // straight over an open drop
      if (i < 0 || !kind[i] || kind[i] === KIND.wall) return false;
      if (kind[i] === KIND.low || kind[i] === KIND.opening ? y < top[i] || (kind[i] === KIND.opening && y > top[i] - SILL + LINTEL + 0.6) : y < smooth[i] - 0.05) return false;
      const u = upper[i];
      if (u - SLAB < y && y < u) return false;
    }
    return true;
  }
  return { group, heightAt, openAt, sees, setWalls, zero, room: (X, Z) => { const i = index(X, Z); return i < 0 ? 0 : room[i]; }, upperAt: (X, Z) => { const i = index(X, Z); return i < 0 ? NaN : upper[i]; }, top: Math.max(middle, highest),
    box: (() => { let a = w, b = 0, c = h, d = 0; for (let i = 0; i < N; i++) if (kind[i]) { const x = i % w, r = (i - x) / w; a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, r); d = Math.max(d, r); } const bw = (b - a) * S, bd = (d - c) * S; return { cx: X0 + (a + b) / 2 * S, cz: Z0 - (c + d) / 2 * S, w: bw, d: bd, size: Math.max(bw, bd) + 10, middle }; })(),
    dispose() { group.traverse(m => { m.geometry?.dispose(); m.dispose?.(); }); } };
}

// The materials the arena is made of, shared by every map
function arenaKit(sky) {
  const bumps = k => new T.Vector2(k, k), s = sky.surfaces, uMist = { value: sky.mist }, uNoise = { value: sky.noise };
  const uCalm = { value: 0 }; // 1 dims the ground, so marks on it stand out
  const std = extra => new T.MeshStandardMaterial({ vertexColors: true, metalness: 0, shadowSide: T.DoubleSide, ...extra });
  const patch = (m, vertex, color, rough = "") => {
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { uMist, uNoise, uCalm });
      sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\nvarying vec3 vPlace; varying vec3 vUp; ${vertex ? "attribute float edge; varying float vEdge;" : ""}`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>\nvPlace = position; vUp = normal; ${vertex ? "vEdge = edge;" : ""}`);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vPlace; varying vec3 vUp; uniform vec3 uMist; uniform float uCalm; uniform sampler2D uNoise; ${vertex ? "varying float vEdge;" : ""}`)
        .replace("#include <color_fragment>", `#include <color_fragment>\n${color}\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))) * vec3(.34, .42, .56), uCalm);`)
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${rough}`)
        .replace("#include <opaque_fragment>", m.userData.mist ? "#include <opaque_fragment>\nfloat deep = smoothstep(-9., -29., vPlace.y); gl_FragColor.rgb = mix(gl_FragColor.rgb, uMist * .62, deep);" : "#include <opaque_fragment>");
    };
    m.customProgramCacheKey = () => color + rough + !!m.userData.mist; // without this, all of them would share one shader
    return m;
  };
  const floor = patch(std({ ...s.paving, normalScale: bumps(0.85) }), true, `
    float wide = texture2D(uNoise, vPlace.xz * .011).b, stain = texture2D(uNoise, vPlace.xz * .047 + .3).g;
    diffuseColor.rgb *= .70 + wide * .62; diffuseColor.rgb *= mix(vec3(1.), vec3(.74, .78, .86), smoothstep(.5, .72, stain) * .6);
    diffuseColor.rgb *= mix(.50, 1., smoothstep(.0, 1.15 + stain * 1.4, vEdge)); // dirt gathers along the walls
    float gutter = smoothstep(.10, .0, abs(vEdge - .62)); diffuseColor.rgb *= 1. - gutter * .42;
`,
    `float wet = smoothstep(.56, .70, texture2D(uNoise, vPlace.xz * .021 + .6).b) * .7; roughnessFactor = mix(roughnessFactor, .30, wet); diffuseColor.rgb *= 1. - wet * .22;`);
  const grass = patch(std({ map: s.rock.map, normalMap: s.rock.normalMap, normalScale: bumps(0.5), roughness: 0.95 }), true, "diffuseColor.rgb *= 1.35 + texture2D(uNoise, vPlace.xz * .3).g * .7;");
  const rock = std({ ...s.rock, normalScale: bumps(1.3) });
  rock.userData.mist = true;
  patch(rock, false, "diffuseColor.rgb *= 1.5;");
  return {
    calm: uCalm, floor, grass, rock,
    soft: patch(std({ ...s.soft, normalScale: bumps(0.7) }), true, `
      diffuseColor.rgb *= .84 + texture2D(uNoise, vPlace.xz * .011).b * .36; diffuseColor.rgb *= mix(.62, 1., smoothstep(.0, 1.3, vEdge));`),
    crate: patch(std({ ...s.planks, normalScale: bumps(0.9) }), false, "diffuseColor.rgb *= .9 + texture2D(uNoise, vPlace.xz * .06).b * .4;"),
    container: patch(std({ ...s.ribs, normalScale: bumps(0.9) }), false, "diffuseColor.rgb *= .88 + texture2D(uNoise, vPlace.xz * .05 + vPlace.y * .1).b * .4;"),
    sheet: patch(std({ ...s.ribs, normalScale: bumps(0.7) }), false, "diffuseColor.rgb *= .92 + texture2D(uNoise, vPlace.xz * .04).b * .3;"),
    plain: new T.MeshStandardMaterial({ roughness: 0.75 }),
    wall: patch(std({ ...s.plaster, normalScale: bumps(0.8) }), false, "diffuseColor.rgb *= .82 + texture2D(uNoise, vPlace.xz * .03 + vPlace.y * .05).b * .42;"),
    roof: patch(std({ ...s.tiles, normalScale: bumps(1.2) }), false, "diffuseColor.rgb *= .86 + texture2D(uNoise, vPlace.xz * .05).b * .5;"),
    flat: patch(std({ ...s.plaster, normalScale: bumps(0.6) }), false, "diffuseColor.rgb *= .72 + texture2D(uNoise, vPlace.xz * .04).b * .6;"),
    deck: Object.assign(patch(std({ ...s.plaster, normalScale: bumps(0.5) }), false, "diffuseColor.rgb *= .95;"), { transparent: true, opacity: 0.72, depthWrite: true }),
    strip: new T.MeshBasicMaterial({ color: 0xffffff }),
    metal: new T.MeshStandardMaterial({ roughness: 0.42, metalness: 0.65 }),
    glass: new T.MeshStandardMaterial({ color: 0x20313d, roughness: 0.08, metalness: 0.9 }),
    bark: new T.MeshStandardMaterial({ roughness: 0.95 }),
    leaf: new T.MeshStandardMaterial({ roughness: 0.8, vertexColors: true, side: T.DoubleSide }),
  };
}
