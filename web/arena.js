"use strict";
/* Turns the squares where players were seen into a floating arena: paved floor,
   walls along its edge, buildings in the gaps, and an island to stand on.
   The floor's shape comes from match data. Buildings, plants and rock are
   decoration for places where nobody walked.
   Grid (c, r) is in metres; world X = c + y0 + 0.5 and Z = -(r + x0 + 0.5). */

function buildArena(cells, look, kit) {
  const pad = 12;
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of cells) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  x0 -= pad; y0 -= pad;
  const W = y1 - y0 + pad + 1, D = x1 - x0 + pad + 1;
  let mask = new Float32Array(W * D), high = new Float32Array(W * D), known = new Uint8Array(W * D);
  for (const [x, y, h = 0] of cells) { const i = (x - x0) * W + (y - y0); mask[i] = 1; high[i] = h; known[i] = 1; }
  const around = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
  const spread = (a, want) => a.map((v, i) => { // grow (1) or shrink (0) the shape by one square
    const r = Math.floor(i / W), c = i % W;
    return r < 1 || c < 1 || r > D - 2 || c > W - 2 ? 0 : around.some(o => a[i + o] === want) ? want : v;
  });
  mask = spread(spread(mask, 1), 0); // closes gaps of up to 2 m left by patchy data
  for (let pass = 0; pass < pad; pass++) { // carry heights outwards
    const was = known.slice();
    for (let i = W + 1; i < W * D - W - 1; i++) {
      if (was[i]) continue;
      let sum = 0, n = 0;
      for (const o of around) if (was[i + o]) { sum += high[i + o]; n++; }
      if (n) { high[i] = sum / n; known[i] = 1; }
    }
  }
  const smooth = (a, sigma) => {
    const reach = Math.ceil(sigma * 3), k = [], mid = new Float32Array(a.length), out = new Float32Array(a.length), clamp = (v, n) => Math.max(0, Math.min(n - 1, v));
    for (let i = -reach; i <= reach; i++) k.push(Math.exp(-0.5 * (i / sigma) ** 2));
    const total = k.reduce((p, q) => p + q);
    for (let r = 0; r < D; r++) for (let c = 0; c < W; c++) { let s = 0; for (let j = -reach; j <= reach; j++) s += a[r * W + clamp(c + j, W)] * k[j + reach]; mid[r * W + c] = s / total; }
    for (let r = 0; r < D; r++) for (let c = 0; c < W; c++) { let s = 0; for (let j = -reach; j <= reach; j++) s += mid[clamp(r + j, D) * W + c] * k[j + reach]; out[r * W + c] = s / total; }
    return out;
  };
  high = smooth(high, 1.0);
  const sampler = (a, w, d, per) => (c, r) => { // bilinear; per = samples in one metre
    c = Math.max(0, Math.min(w - 1.001, c * per)); r = Math.max(0, Math.min(d - 1.001, r * per));
    const i = Math.floor(c), j = Math.floor(r), u = c - i, v = r - j, p = j * w + i;
    return (a[p] * (1 - u) + a[p + 1] * u) * (1 - v) + (a[p + w] * (1 - u) + a[p + w + 1] * u) * v;
  };
  const level = sampler(high, W, D, 1), toX = c => c + y0 + 0.5, toZ = r => -(r + x0 + 0.5), toC = X => X - y0 - 0.5, toR = Z => -Z - x0 - 0.5;

  // ---- outlines: follow the edge of a field, then straighten it into walls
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
  function simplify(loop, slack) {
    const far = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return l < 1e-6 ? Math.hypot(p[0] - a[0], p[1] - a[1]) : Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / l; };
    const part = (from, to) => { // keeps the points that matter between two others
      let worst = slack, at = -1;
      for (let i = from + 1; i < to; i++) { const e = far(loop[i % loop.length], loop[from % loop.length], loop[to % loop.length]); if (e > worst) { worst = e; at = i; } }
      return at < 0 ? [loop[from % loop.length]] : [...part(from, at), ...part(at, to)];
    };
    let a = 0, b = 0, best = -1;
    loop.forEach((p, i) => { const e = Math.hypot(p[0] - loop[0][0], p[1] - loop[0][1]); if (e > best) { best = e; a = i; } });
    best = -1;
    loop.forEach((p, i) => { const e = Math.hypot(p[0] - loop[a][0], p[1] - loop[a][1]); if (e > best) { best = e; b = i; } });
    if (a > b) [a, b] = [b, a];
    return [...part(a, b), ...part(b, a + loop.length)];
  }
  function straighten(loop) { // walls run square to the map, or at 45 degrees
    const n = loop.length, lines = loop.map((a, i) => {
      const b = loop[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]), turn = Math.atan2(b[1] - a[1], b[0] - a[0]), q = Math.PI / 4, k = Math.round(turn / q), off = Math.abs(turn - k * q);
      const to = len > 1.2 && off < (k % 2 ? 0.16 : 0.34) ? k * q : turn;
      return { m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], d: [Math.cos(to), Math.sin(to)] };
    });
    const out = [];
    loop.forEach((p, i) => {
      const a = lines[(i + n - 1) % n], b = lines[i], cross = a.d[0] * b.d[1] - a.d[1] * b.d[0];
      const drop = l => { const t = (p[0] - l.m[0]) * l.d[0] + (p[1] - l.m[1]) * l.d[1]; return [l.m[0] + l.d[0] * t, l.m[1] + l.d[1] * t]; };
      if (Math.abs(cross) > 0.3) {
        const t = ((b.m[0] - a.m[0]) * b.d[1] - (b.m[1] - a.m[1]) * b.d[0]) / cross, x = [a.m[0] + a.d[0] * t, a.m[1] + a.d[1] * t];
        if (Math.hypot(x[0] - p[0], x[1] - p[1]) < 2.2) { out.push(x); return; }
      }
      out.push(drop(a), drop(b));
    });
    const neat = [];
    for (const p of out) if (!neat.length || Math.hypot(p[0] - neat.at(-1)[0], p[1] - neat.at(-1)[1]) > 0.35) neat.push(p);
    while (neat.length > 3 && Math.hypot(neat[0][0] - neat.at(-1)[0], neat[0][1] - neat.at(-1)[1]) <= 0.35) neat.pop();
    const flat = neat.filter((p, i) => { // drop points in the middle of a straight wall
      const a = neat[(i + neat.length - 1) % neat.length], b = neat[(i + 1) % neat.length];
      return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 0.04;
    });
    const was = area(loop), is = area(flat);
    return flat.length > 2 && is / was > 0.8 && is / was < 1.25 ? flat : loop;
  }
  let walls = outlines(smooth(mask, 0.9), W, D, 0.5).map(l => straighten(simplify(l, 0.85)));
  const biggest = Math.max(...walls.map(l => Math.abs(area(l)))), sign = Math.sign(area(walls.find(l => Math.abs(area(l)) === biggest)));
  walls = walls.filter(l => Math.abs(area(l)) > (Math.sign(area(l)) === sign ? 24 : 5));
  const outer = walls.filter(l => Math.sign(area(l)) === sign), holes = walls.filter(l => Math.sign(area(l)) !== sign);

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
  const floorField = distances(walls), islandField = holes.length ? distances(outer) : floorField;
  const room = sampler(floorField, w2, d2, per), land = sampler(islandField, w2, d2, per);
  const heightAt = (X, Z) => level(toC(X), toR(Z)), openAt = (X, Z) => room(toC(X), toR(Z)) > 0;

  // ---- building the shapes
  const group = new T.Group(), V = (x, y, z) => new T.Vector3(x, y, z), linear = c => { const k = new T.Color(c); return [k.r, k.g, k.b]; };
  const mixed = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), scaled = (a, k) => a.map(v => v * k);
  const chance = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  const drift = (x, y) => { const f = (a, b) => { const i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, s = t => t * t * (3 - 2 * t); return (chance(i, j) * (1 - s(u)) + chance(i + 1, j) * s(u)) * (1 - s(v)) + (chance(i, j + 1) * (1 - s(u)) + chance(i + 1, j + 1) * s(u)) * s(v); }; return f(x, y) * 0.6 + f(x * 2.3 + 9, y * 2.3) * 0.4; };
  function mesh(data, material, cast, receive) {
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(data.pos, 3));
    g.setAttribute("color", new T.Float32BufferAttribute(data.col, 3));
    g.setAttribute("uv", new T.Float32BufferAttribute(data.uv, 2));
    if (data.edge) g.setAttribute("edge", new T.Float32BufferAttribute(data.edge, 1));
    if (data.nor) g.setAttribute("normal", new T.Float32BufferAttribute(data.nor, 3)); else g.computeVertexNormals();
    const m = new T.Mesh(g, material);
    m.castShadow = cast; m.receiveShadow = receive;
    group.add(m);
    return m;
  }
  function sheet(field, step, height, shade, tile) { // everything above zero, as a gently sloping surface
    const data = { pos: [], col: [], uv: [], nor: [], edge: [] }, cols = Math.floor((W - 1) / step), rows = Math.floor((D - 1) / step);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const q = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]].map(([a, b]) => [a * step, b * step, field(a * step, b * step)]), poly = [];
      if (q.every(p => p[2] <= 0)) continue;
      q.forEach((a, i) => {
        const b = q[(i + 1) % 4];
        if (a[2] > 0) poly.push(a);
        if (a[2] > 0 !== b[2] > 0) { const t = a[2] / (a[2] - b[2]); poly.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
      });
      for (let i = 1; i < poly.length - 1; i++) for (const p of [poly[0], poly[i], poly[i + 1]]) {
        const h = height(p[0], p[1]), n = V(height(p[0] - 0.5, p[1]) - height(p[0] + 0.5, p[1]), 1, height(p[0], p[1] + 0.5) - height(p[0], p[1] - 0.5)).normalize(), X = toX(p[0]), Z = toZ(p[1]);
        data.pos.push(X, h, Z); data.nor.push(n.x, n.y, n.z); data.uv.push(X / tile, -Z / tile); data.col.push(...shade(p[0], p[1], h)); data.edge.push(room(p[0], p[1]));
      }
    }
    return data;
  }
  const floorTint = linear(look.floor), wallTint = linear(look.wall), capTint = linear(look.cap), roofTint = linear(look.roof), rockTint = linear(look.rock), grassTint = linear(look.grass);
  mesh(sheet((c, r) => room(c, r) + 0.4, 0.5, level, (c, r) => mixed(floorTint, wallTint, (drift(c / 19, r / 19) - 0.35) * 0.6), 8), kit.floor, false, true);

  // Walls are one side view (offset towards the floor, height, colour) pulled along each outline.
  // Heights are kept as "ground + share of wall height", so walls can rise and sink.
  const lifts = { base: [], share: [], ground: [] }, faces = { pos: [], col: [], uv: [] }, strip = { pos: [], col: [], uv: [] }, stripLifts = { base: [], share: [] };
  const dark = scaled(mixed(wallTint, floorTint, 0.6), 0.42), body = scaled(wallTint, 1.12), rim = scaled(capTint, 1.0);
  function pull(loop, profile, top, hole) {
    const n = loop.length, s = Math.sign(area(loop));
    const side = loop.map((a, i) => { const b = loop[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l * s, (b[0] - a[0]) / l * s]; }); // points into the loop
    const corner = loop.map((_, i) => { const a = side[(i + n - 1) % n], b = side[i], k = Math.max(0.35, 1 + a[0] * b[0] + a[1] * b[1]); return [(a[0] + b[0]) / k, (a[1] + b[1]) / k]; });
    const inward = hole ? -1 : 1; // towards the floor
    let along = 0;
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % n], len = Math.hypot(b[0] - a[0], b[1] - a[1]), parts = Math.max(1, Math.ceil(len / 1.6)), ca = corner[i], cb = corner[(i + 1) % n];
      for (let j = 0; j < parts; j++) {
        const ends = [j / parts, (j + 1) / parts].map(t => ({ p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], o: [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t], u: (along + len * t) / 8 }));
        for (const e of ends) { e.g = level(e.p[0], e.p[1]); e.t = top === null ? e.g : Math.max(top, e.g - 0.4); }
        for (let k = 0; k < profile.length - 1; k++) {
          const [o1, up1, dy1] = profile[k], [o2, up2, dy2, color] = profile[k + 1], glow = color === "strip", to = glow ? strip : faces, lift = glow ? stripLifts : lifts;
          const at = (e, o, up, dy) => ({ x: toX(e.p[0] + e.o[0] * o * inward), z: toZ(e.p[1] + e.o[1] * o * inward), base: (up ? e.t : e.g) + dy, up, g: e.g, u: e.u, v: up ? null : dy });
          const q = [at(ends[0], o1, up1, dy1), at(ends[1], o1, up1, dy1), at(ends[1], o2, up2, dy2), at(ends[0], o2, up2, dy2)];
          const order = s * inward > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
          for (const w of order) {
            const p = q[w];
            to.pos.push(p.x, p.base, p.z); lift.base.push(p.base); lift.share.push(p.up); to.uv.push(p.u, 0);
            if (!glow) { lifts.ground.push(p.g); to.col.push(...color); } else to.col.push(1, 1, 1);
          }
        }
      }
      along += len;
    });
  }
  // [offset, 1 = hangs from the top, height above that, colour of the face leading here]
  const face = [[0.10, 0, -0.3], [0.10, 0, 0.38, dark], [0.02, 0, 0.44, dark], [0.02, 1, -0.44, body], [0.05, 1, -0.44, body], [0.05, 1, -0.36, "strip"], [0.13, 1, -0.32, rim], [0.13, 1, 0, rim]];
  for (const l of outer) pull(l, [...face, [-0.55, 1, 0, rim], [-0.55, 1, -0.4, rim], [-0.48, 1, -0.4, body], [-0.48, 0, -1.2, body]], null, false);
  const roofs = [];
  for (const l of holes) {
    const ground = l.flatMap((a, i) => { const b = l[(i + 1) % l.length]; return [level(...a), level((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)]; }).sort((p, q) => p - q);
    const size = Math.abs(area(l)), top = ground[Math.floor(ground.length * 0.75)] + (size > 60 ? 0.35 + chance(size, 1) * 0.7 : 0);
    pull(l, [...face, [-0.42, 1, 0, rim], [-0.42, 1, -0.45, body]], top, true);
    roofs.push({ l, top, size });
  }
  const wallMesh = mesh(faces, kit.wall, true, true), stripMesh = mesh(strip, kit.strip, false, false);
  const roofMesh = new T.Group(); // sits at the walls' height
  group.add(roofMesh);
  const looks = [];
  for (const { l, top, size } of roofs) {
    const flat = size < 22 || (size > 90 && chance(size, 2) > 0.62), tint = flat ? scaled(mixed(wallTint, floorTint, 0.5), 0.8) : scaled(mixed(roofTint, wallTint, chance(size, 5) * 0.25), 1.05), data = { pos: [], col: [], uv: [] };
    const long = l.reduce((m, a, i) => { const b = l[(i + 1) % l.length], e = Math.hypot(b[0] - a[0], b[1] - a[1]); return e > m[0] ? [e, Math.atan2(b[1] - a[1], b[0] - a[0])] : m; }, [0, 0])[1];
    const pts = l.map(p => new T.Vector2(p[0], p[1]));
    if (T.ShapeUtils.isClockWise(pts)) pts.reverse();
    // tiled roofs rise towards the middle of the building
    const rise = (c, r) => flat ? 0 : Math.min(2.2, Math.max(0, -room(c, r) - 0.42) * 0.42);
    const split = (a, b, c, depth) => {
      if (depth) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); split(a, ab, ca, depth - 1); split(ab, b, bc, depth - 1); split(ca, bc, c, depth - 1); split(ab, bc, ca, depth - 1); return; }
      for (const p of [a, b, c]) {
        const u = p.x * Math.cos(long) + p.y * Math.sin(long), v = -p.x * Math.sin(long) + p.y * Math.cos(long);
        data.pos.push(toX(p.x), top - 0.42 + rise(p.x, p.y), toZ(p.y)); data.uv.push(u / (flat ? 8 : 4), v / (flat ? 8 : 4)); data.col.push(...tint);
      }
    };
    const mid = (a, b) => new T.Vector2((a.x + b.x) / 2, (a.y + b.y) / 2), deep = flat ? 0 : size > 150 ? 4 : 3;
    if (flat) for (const [a, b, c] of T.ShapeUtils.triangulateShape(pts, [])) split(pts[a], pts[b], pts[c], 0);
    else { // an even grid cut to the building, so the ridge stays straight
      const xs = l.map(p => p[0]), ys = l.map(p => p[1]), local = sheetOver(Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1, l);
      for (const t of local) split(t[0], t[1], t[2], 0);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(data.pos, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(data.uv, 2)); g.setAttribute("color", new T.Float32BufferAttribute(data.col, 3));
    g.computeVertexNormals();
    const m = new T.Mesh(g, flat ? kit.flat : kit.roof);
    m.castShadow = m.receiveShadow = true;
    roofMesh.add(m);
    looks.push({ l, top, size, flat, rise, long });
  }
  function inside(l, x, y) { let k = false; l.forEach((a, i) => { const b = l[(i + 1) % l.length]; if (a[1] > y !== b[1] > y && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) k = !k; }); return k; }
  function sheetOver(ax, ay, bx, by, l) {
    const out = [], step = 0.7, value = (x, y) => { const e = -room(x, y) - 0.36; return inside(l, x, y) ? e : -Math.abs(e) - 0.01; };
    for (let y = ay; y < by; y += step) for (let x = ax; x < bx; x += step) {
      const q = [[x, y], [x + step, y], [x + step, y + step], [x, y + step]].map(([a, b]) => [a, b, value(a, b)]), poly = [];
      q.forEach((a, i) => { const b = q[(i + 1) % 4]; if (a[2] > 0) poly.push(new T.Vector2(a[0], a[1])); if (a[2] > 0 !== b[2] > 0) { const t = a[2] / (a[2] - b[2]); poly.push(new T.Vector2(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)); } });
      for (let i = 1; i < poly.length - 1; i++) out.push([poly[0], poly[i], poly[i + 1]]);
    }
    return out;
  }

  // ---- the island: a grassy ledge, then rock that disappears into the cloud
  const ledge = (c, r) => 4.2 + (drift(c / 7, r / 7) - 0.4) * 3.4, shore = (c, r) => land(c, r) + ledge(c, r);
  const bank = (c, r) => { const e = Math.max(0, -land(c, r)); return level(c, r) - 0.12 - 0.05 * e * e + (drift(c / 2.5, r / 2.5) - 0.5) * 0.35 * Math.min(1, e / 1.5); };
  mesh(sheet((c, r) => Math.min(shore(c, r), 0.1 - land(c, r)), 0.5, bank, (c, r) => mixed(scaled(grassTint, 0.62 + drift(c / 1.7, r / 1.7) * 0.55), rockTint, Math.min(1, Math.max(0, 1.1 - shore(c, r)) ** 1.5)), 6), kit.grass, false, true);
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

  // ---- decoration, only where nobody walks: roof units, bushes and small trees
  const props = { vents: [], glass: [], trunks: [], leaves: [] }, near = Math.max(W, D);
  for (const { l, top, size, flat, long } of looks) {
    if (!flat || size < 22) continue;
    const xs = l.map(p => p[0]), ys = l.map(p => p[1]);
    for (let i = 0; i < Math.min(26, size / 26); i++) {
      const x = Math.min(...xs) + chance(i, size) * (Math.max(...xs) - Math.min(...xs)), y = Math.min(...ys) + chance(size, i + 3) * (Math.max(...ys) - Math.min(...ys)), k = chance(i + 9, size + 4);
      if (!inside(l, x, y) || room(x, y) > -2.4) continue;
      const green = k > 0.72;
      if (green) props.leaves.push([x, y, top + 0.2, 1.0 + k * 0.6, 1]);
      else (k > 0.42 ? props.glass : props.vents).push([x, y, top - 0.42, 1 + k * 2.2, 0.5 + chance(i, 7) * 0.9, 1 + chance(i, 8) * 1.6, long]);
    }
  }
  for (let i = 0; i < near * 3.2; i++) {
    const c = chance(i, 11) * W, r = chance(i, 12) * D, e = -land(c, r), k = chance(i, 13);
    if (e < 1.5 || shore(c, r) < 0.8) continue;
    if (k > 0.55) { const h = 1.1 + k * 1.2; props.trunks.push([c, r, bank(c, r), h]); props.leaves.push([c, r, bank(c, r) + h, 1.1 + k * 0.9, 0]); }
    else props.leaves.push([c, r, bank(c, r) + 0.15, 0.5 + k, 0]);
  }
  const o = new T.Object3D(), tone = new T.Color();
  const many = (shape, material, list, put, parent) => {
    if (!list.length) return;
    const m = new T.InstancedMesh(shape, material, list.length);
    list.forEach((p, i) => { o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); put(p, i); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, tone); });
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    parent.add(m);
  };
  const box = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), blob = T.mergeVertices(new T.IcosahedronGeometry(1, 4).deleteAttribute("normal").deleteAttribute("uv")), bp = blob.attributes.position;
  for (let i = 0; i < bp.count; i++) { const p = V(bp.getX(i), bp.getY(i), bp.getZ(i)), k = 0.70 + drift(p.x * 2.1 + 7 + p.z, p.y * 2.3 + p.z * 1.7 + 5) * 0.62 + drift(p.x * 6 + 3, p.y * 6 + p.z * 5) * 0.16; bp.setXYZ(i, p.x * k, p.y * k * 0.86, p.z * k); }
  blob.computeVertexNormals();
  const stand = ([x, y, h, w, t, d, a]) => { o.position.set(toX(x), h, toZ(y)); o.rotation.y = a; o.scale.set(w, t, d); };
  many(box, kit.metal, props.vents, p => { stand(p); tone.set(look.cap).multiplyScalar(0.55); }, roofMesh);
  many(box, kit.glass, props.glass, p => { stand([...p.slice(0, 4), 0.22, p[5], p[6]]); tone.set(0xffffff); }, roofMesh);
  many(new T.CylinderGeometry(0.09, 0.15, 1, 7).translate(0, 0.5, 0), kit.bark, props.trunks, ([c, r, h, t]) => { o.position.set(toX(c), h, toZ(r)); o.scale.set(1, t, 1); tone.set(0x6b5140); }, group);
  const leafy = roof => many(blob, kit.leaf, props.leaves.filter(p => p[4] === roof), ([c, r, h, s], i) => { o.position.set(toX(c), h + s * 0.5, toZ(r)); o.rotation.set(0, i, 0); o.scale.set(s, s * (0.8 + chance(i, 2) * 0.3), s); tone.set(look.grass).multiplyScalar(0.75 + chance(i, 5) * 0.6); }, roof ? roofMesh : group);
  leafy(0); leafy(1);

  // ---- walls rise when the camera comes close, and sink for the overview
  let tall = -1;
  function setWalls(h) {
    if (Math.abs(h - tall) < 0.004) return false;
    tall = h;
    const p = wallMesh.geometry.attributes.position, uv = wallMesh.geometry.attributes.uv, q = stripMesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = lifts.base[i] + lifts.share[i] * h; p.array[i * 3 + 1] = y; uv.array[i * 2 + 1] = (y - lifts.ground[i]) / 4; }
    for (let i = 0; i < q.count; i++) q.array[i * 3 + 1] = stripLifts.base[i] + stripLifts.share[i] * h;
    p.needsUpdate = uv.needsUpdate = q.needsUpdate = true;
    roofMesh.position.y = h;
    return true;
  }
  setWalls(2);
  for (const m of [wallMesh, stripMesh]) { m.geometry.computeVertexNormals(); m.geometry.computeBoundingSphere(); } // only once the walls stand up
  return { group, heightAt, openAt, setWalls, room: (X, Z) => room(toC(X), toR(Z)),
    box: { cx: toX(W / 2 - 0.5), cz: toZ(D / 2 - 0.5), w: W - 2 * pad, d: D - 2 * pad, size: Math.max(W, D) - 2 * (pad - 7) },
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
        .replace("#include <opaque_fragment>", m.userData.mist ? "#include <opaque_fragment>\nfloat deep = smoothstep(-7., -27., vPlace.y); gl_FragColor.rgb = mix(gl_FragColor.rgb, uMist * .62, deep);" : "#include <opaque_fragment>");
    };
    m.customProgramCacheKey = () => color + rough + !!m.userData.mist; // without this, all of them would share one shader
    return m;
  };
  const floor = patch(std({ ...s.paving, normalScale: bumps(0.85) }), true, `
    float wide = texture2D(uNoise, vPlace.xz * .011).b, stain = texture2D(uNoise, vPlace.xz * .047 + .3).g;
    diffuseColor.rgb *= .70 + wide * .62; diffuseColor.rgb *= mix(vec3(1.), vec3(.74, .78, .86), smoothstep(.5, .72, stain) * .6);
    diffuseColor.rgb *= mix(.50, 1., smoothstep(.0, 1.15 + stain * 1.4, vEdge)); // dirt gathers along the walls
    float gutter = smoothstep(.10, .0, abs(vEdge - .62)); diffuseColor.rgb *= 1. - gutter * .42;
    float slope = 1. - normalize(vUp).y; float rise = vPlace.y / .24, tread = fract(rise); // steep ground is drawn as steps
    diffuseColor.rgb *= mix(1., mix(.60, 1.12, smoothstep(.0, .35, tread)), smoothstep(.035, .075, slope));`,
    `float wet = smoothstep(.56, .70, texture2D(uNoise, vPlace.xz * .021 + .6).b) * .7; roughnessFactor = mix(roughnessFactor, .30, wet); diffuseColor.rgb *= 1. - wet * .22;`);
  const grass = patch(std({ map: s.rock.map, normalMap: s.rock.normalMap, normalScale: bumps(0.5), roughness: 0.95 }), true, "diffuseColor.rgb *= 1.35 + texture2D(uNoise, vPlace.xz * .3).g * .7;");
  const rock = std({ ...s.rock, normalScale: bumps(1.3) });
  rock.userData.mist = true;
  patch(rock, false, "diffuseColor.rgb *= 1.5;");
  return {
    calm: uCalm, floor, grass, rock,
    wall: patch(std({ ...s.plaster, normalScale: bumps(0.8) }), false, "diffuseColor.rgb *= .82 + texture2D(uNoise, vPlace.xz * .03 + vPlace.y * .05).b * .42;"),
    roof: patch(std({ ...s.tiles, normalScale: bumps(1.2) }), false, "diffuseColor.rgb *= .86 + texture2D(uNoise, vPlace.xz * .05).b * .5;"),
    flat: patch(std({ ...s.plaster, normalScale: bumps(0.6) }), false, "diffuseColor.rgb *= .72 + texture2D(uNoise, vPlace.xz * .04).b * .6;"),
    strip: new T.MeshBasicMaterial({ color: 0xffffff }),
    metal: new T.MeshStandardMaterial({ roughness: 0.42, metalness: 0.65 }),
    glass: new T.MeshStandardMaterial({ color: 0x20313d, roughness: 0.08, metalness: 0.9 }),
    bark: new T.MeshStandardMaterial({ roughness: 0.95 }),
    leaf: new T.MeshStandardMaterial({ roughness: 0.8 }),
  };
}
