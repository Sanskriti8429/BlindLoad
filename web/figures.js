"use strict";
/* The people on the map. Our own designs, one outfit for each role, with a suit
   colour for each player. They are not the game's agents.
   A figure faces +x, stands 1.8 m tall, and is moved by a skeleton of 21 bones. */

const FigureKit = (() => {
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const BONES = [ // name, parent, resting place
    ["hips", null, 0, 0.95, 0], ["spine", "hips", 0, 1.08, 0], ["chest", "spine", 0, 1.26, 0], ["neck", "chest", 0, 1.50, 0], ["head", "neck", 0.015, 1.57, 0],
    ["armL", "chest", 0, 1.43, -0.2], ["foreL", "armL", 0, 1.15, -0.2], ["handL", "foreL", 0, 0.90, -0.2],
    ["armR", "chest", 0, 1.43, 0.2], ["foreR", "armR", 0, 1.15, 0.2], ["handR", "foreR", 0, 0.90, 0.2],
    ["legL", "hips", 0, 0.92, -0.105], ["shinL", "legL", 0, 0.50, -0.105], ["footL", "shinL", 0, 0.09, -0.105],
    ["legR", "hips", 0, 0.92, 0.105], ["shinR", "legR", 0, 0.50, 0.105], ["footR", "shinR", 0, 0.09, 0.105],
    ["gun", "chest", 0.3, 1.36, 0.08], ["tail", "chest", -0.12, 1.42, 0], ["tail2", "tail", -0.12, 1.12, 0], ["orbit", "hips", 0, 1.62, 0]];
  const at = Object.fromEntries(BONES.map((b, i) => [b[0], i])), rest = Object.fromEntries(BONES.map(b => [b[0], V(b[2], b[3], b[4])]));

  // suits: cloth, second cloth, plates
  const SUITS = [[0x2b3440, 0x3f4c5c, 0x8f9aa6], [0x3a3f33, 0x565d45, 0xa09a80], [0x40302f, 0x5f4540, 0xb09a8c], [0x26323a, 0x3c5a63, 0x9fb2b4],
    [0x37304a, 0x544a70, 0xa7a0bd], [0x4a4238, 0x6d6150, 0xc4b79d], [0x23262c, 0x4b2f36, 0x868b93], [0x2e3a35, 0x3f6156, 0xaab8ab]];

  function build(role, team, suit) {
    const parts = [], [cloth, second, plate] = SUITS[suit % SUITS.length], dark = 0x14181d, rubber = 0x1c2025, steel = 0x4a525b;
    // surf: roughness, metal, own light
    const finish = { cloth: [0.92, 0, 0], plate: [0.42, 0.35, 0], metal: [0.32, 0.85, 0], rubber: [0.78, 0, 0], glass: [0.08, 0.6, 0.25], light: [0.4, 0, 1], paint: [0.45, 0.15, 0.16], skin: [0.6, 0, 0] };
    function add(g, color, kind, bone, blend) { // blend(p) may share a point between two bones
      if (!g.attributes.normal) g.computeVertexNormals();
      g = g.index ? g.toNonIndexed() : g;
      g.deleteAttribute("uv");
      const n = g.attributes.position.count, c = new T.Color(color), col = new Float32Array(n * 3), surf = new Float32Array(n * 3), who = new Uint16Array(n * 4), much = new Float32Array(n * 4), p = V();
      for (let i = 0; i < n; i++) {
        col.set([c.r, c.g, c.b], i * 3); surf.set(finish[kind], i * 3);
        p.fromBufferAttribute(g.attributes.position, i);
        const w = blend ? blend(p) : [[bone, 1]];
        w.slice(0, 4).forEach(([b, k], j) => { who[i * 4 + j] = at[b]; much[i * 4 + j] = k; });
      }
      g.setAttribute("color", new T.BufferAttribute(col, 3)); g.setAttribute("surf", new T.BufferAttribute(surf, 3));
      g.setAttribute("skinIndex", new T.BufferAttribute(who, 4)); g.setAttribute("skinWeight", new T.BufferAttribute(much, 4));
      parts.push(g);
    }
    // A soft tube through level rings [x, y, z, front-back radius, side radius, squareness]
    function loft(rings, sides = 18, open = false, from = 0, to = Math.PI * 2) {
      const pos = [], idx = [], full = to - from > 6.28, row = sides + 1;
      for (const [x, y, z, a, b, sq = 2] of rings) for (let i = 0; i <= sides; i++) {
        const t = from + (to - from) * i / sides, c = Math.cos(t), s = Math.sin(t), e = 2 / sq;
        pos.push(x + a * Math.sign(c) * Math.abs(c) ** e, y, z + b * Math.sign(s) * Math.abs(s) ** e);
      }
      for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < sides; i++) { const p = r * row + i, up = rings[r + 1][1] > rings[r][1]; idx.push(...(up ? [p, p + row, p + 1, p + 1, p + row, p + row + 1] : [p, p + 1, p + row, p + 1, p + row + 1, p + row])); }
      if (!open) for (const [r, top] of [[0, rings[0][1] > rings.at(-1)[1]], [rings.length - 1, rings.at(-1)[1] > rings[0][1]]]) {
        const m = pos.length / 3; pos.push(rings[r][0], rings[r][1], rings[r][2]);
        for (let i = 0; i < sides; i++) idx.push(...(top ? [m, r * row + i + 1, r * row + i] : [m, r * row + i, r * row + i + 1]));
      }
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      if (full) { const N = g.attributes.normal; for (let r = 0; r < rings.length; r++) { const a = r * row, b = a + sides, n = V().fromBufferAttribute(N, a).add(V().fromBufferAttribute(N, b)).normalize(); N.setXYZ(a, n.x, n.y, n.z); N.setXYZ(b, n.x, n.y, n.z); } }
      return g;
    }
    const block = (w, h, d, x, y, z, r = 0.012, tilt = 0, yaw = 0, roll = 0) => new T.RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).rotateX(roll).rotateZ(tilt).rotateY(yaw).translate(x, y, z);
    const ball = (r, x, y, z, fx = 1, fy = 1, fz = 1) => new T.SphereGeometry(r, 16, 12).scale(fx, fy, fz).translate(x, y, z);
    const rod = (r, len, x, y, z, r2 = r, sides = 12) => new T.CylinderGeometry(r2, r, len, sides).rotateZ(-Math.PI / 2).translate(x, y, z); // lies along x
    const ease = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const heavy = role === "Sentinel", slim = role === "Duelist", k = heavy ? 1.12 : slim ? 0.94 : 1;

    // ---- body
    for (const [L, z] of [["L", -0.105], ["R", 0.105]]) {
      const out = Math.sign(z), leg = p => { const knee = ease(p.y, 0.44, 0.56), hip = ease(p.y, 0.82, 0.98), ankle = ease(p.y, 0.06, 0.14); return [["hips", hip], ["leg" + L, (1 - hip) * knee], ["shin" + L, (1 - knee) * ankle], ["foot" + L, 1 - ankle]]; };
      add(loft([[0, 0.98, z * 0.86, 0.118 * k, 0.10 * k], [0.006, 0.86, z, 0.112 * k, 0.102 * k], [0.014, 0.72, z * 1.02, 0.098 * k, 0.090 * k], [0.014, 0.58, z, 0.080 * k, 0.074 * k], [0.012, 0.50, z, 0.074 * k, 0.070 * k], [-0.004, 0.41, z, 0.078 * k, 0.072 * k], [-0.016, 0.33, z, 0.076 * k, 0.068 * k], [-0.008, 0.21, z, 0.060 * k, 0.056 * k], [0, 0.10, z, 0.054 * k, 0.05 * k]]), cloth, "cloth", null, leg);
      add(block(0.07, 0.135, 0.115 * k, 0.076, 0.505, z, 0.03), plate, "plate", null, p => [["leg" + L, 0.45], ["shin" + L, 0.55]]);
      add(block(0.035, 0.05, 0.075, 0.108, 0.515, z, 0.015), dark, "rubber", null, () => [["leg" + L, 0.45], ["shin" + L, 0.55]]);
      add(loft([[0.062, 0.415, z, 0.024, 0.05 * k, 3], [0.060, 0.30, z, 0.026, 0.056 * k, 3], [0.052, 0.18, z, 0.022, 0.044 * k, 3]], 12), plate, "plate", "shin" + L);
      add(loft([[-0.004, 0.235, z, 0.066 * k, 0.062 * k], [0, 0.12, z, 0.066 * k, 0.058 * k], [0.018, 0.075, z, 0.092, 0.060]], 16), rubber, "rubber", null, p => { const a = ease(p.y, 0.07, 0.15); return [["shin" + L, a], ["foot" + L, 1 - a]]; });
      add(block(0.265 * (heavy ? 1.08 : 1), 0.075, 0.108 * k, 0.062, 0.058, z, 0.034), rubber, "rubber", "foot" + L);
      add(block(0.285 * (heavy ? 1.08 : 1), 0.028, 0.114 * k, 0.062, 0.016, z, 0.012), dark, "rubber", "foot" + L);
      add(block(0.05, 0.03, 0.09, 0.168, 0.072, z, 0.012, -0.3), team, "paint", "foot" + L);
      add(block(0.12, 0.13, 0.045, 0.0, 0.74, z + out * 0.104 * k, 0.015, 0, 0, 0), second, "cloth", "leg" + L); // thigh pocket
      add(block(0.125, 0.022, 0.05, 0.0, 0.785, z + out * 0.106 * k, 0.008), dark, "rubber", "leg" + L);

      const az = out * 0.2 * k, arm = p => { const e = ease(p.y, 1.09, 1.21), s = ease(Math.abs(p.z), 0.125 * k, 0.2 * k) * 1; return [["chest", 1 - s], ["arm" + L, s * e], ["fore" + L, s * (1 - e)]]; };
      add(loft([[0, 1.50, az * 0.72, 0.055, 0.06], [0, 1.475, az * 0.93, 0.080 * k, 0.074 * k], [0, 1.42, az * 1.05, 0.080 * k, 0.070 * k], [0, 1.32, az * 1.06, 0.066 * k, 0.058 * k], [0, 1.21, az * 1.02, 0.056 * k, 0.050 * k], [0.002, 1.15, az, 0.052 * k, 0.050 * k], [0.004, 1.08, az, 0.053 * k, 0.048 * k], [0.002, 0.98, az, 0.042 * k, 0.038 * k], [0, 0.93, az, 0.036, 0.033]]), second, "cloth", null, arm);
      add(loft([[0.004, 1.07, az, 0.060 * k, 0.054 * k, 2.6], [0.002, 0.965, az, 0.050 * k, 0.045 * k, 2.6]], 14), plate, "plate", "fore" + L); // forearm guard
      add(block(0.012, 0.075, 0.03, 0.058 * k, 1.02, az, 0.005), team, "light", "fore" + L);
      add(ball(0.05, 0, 1.15, az + out * 0.012, 1.1, 0.95, 1), dark, "rubber", null, () => [["arm" + L, 0.5], ["fore" + L, 0.5]]);
      add(block(0.062, 0.085, 0.036, 0.006, 0.865, az, 0.016), rubber, "rubber", "hand" + L); // hand, with fingers closed round a grip
      add(block(0.050, 0.05, 0.050, 0.026, 0.822, az - out * 0.012, 0.018), rubber, "rubber", "hand" + L);
      add(block(0.045, 0.022, 0.022, 0.030, 0.875, az - out * 0.026, 0.01, -0.5), rubber, "rubber", "hand" + L);
      const pad = heavy ? 1.35 : 1;
      if (!(slim && L === "L")) { add(loft([[0, 1.505, az * 1.02, 0.04, 0.035, 2.5], [0, 1.49, az * 1.12, 0.088 * pad, 0.070 * pad, 2.6], [0, 1.40, az * 1.20, 0.094 * pad, 0.066 * pad, 2.6], [0, 1.345, az * 1.19, 0.078 * pad, 0.052 * pad, 2.6]], 16, true), plate, "plate", null, p => [["chest", 0.35], ["arm" + L, 0.65]]);
        add(block(0.062, 0.062, 0.012, 0, 1.425, az * 1.20 + out * 0.064 * pad, 0.004, Math.PI / 4), team, "paint", null, () => [["chest", 0.35], ["arm" + L, 0.65]]); }
    }
    const trunk = p => { const a = ease(p.y, 0.96, 1.12), b = ease(p.y, 1.12, 1.32); return [["hips", 1 - a], ["spine", a * (1 - b)], ["chest", a * b]]; };
    add(loft([[0, 0.845, 0, 0.085, 0.11], [0, 0.90, 0, 0.122 * k, 0.168 * k, 2.3], [0, 0.98, 0, 0.118 * k, 0.162 * k, 2.3], [0, 1.06, 0, 0.104 * k, 0.144 * k, 2.3], [0.004, 1.16, 0, 0.116 * k, 0.160 * k, 2.3], [0.004, 1.30, 0, 0.130 * k, 0.186 * k, 2.4], [-0.004, 1.42, 0, 0.122 * k, 0.186 * k, 2.4], [-0.008, 1.49, 0, 0.088 * k, 0.130 * k], [0, 1.53, 0, 0.062, 0.066]], 26), cloth, "cloth", null, trunk);
    add(loft([[0, 1.48, 0, 0.066, 0.070], [0.008, 1.56, 0, 0.055, 0.056], [0.012, 1.62, 0, 0.056, 0.056]], 16), dark, "rubber", null, p => { const a = ease(p.y, 1.49, 1.58); return [["neck", 1 - a], ["head", a]]; });
    // vest: carrier, plates, magazines, straps
    add(loft([[0.004, 1.10, 0, 0.132 * k, 0.172 * k, 2.8], [0.004, 1.17, 0, 0.142 * k, 0.184 * k, 2.8], [0.004, 1.30, 0, 0.152 * k, 0.196 * k, 2.8], [0, 1.40, 0, 0.146 * k, 0.178 * k, 2.8], [-0.002, 1.455, 0, 0.118 * k, 0.132 * k, 2.6]], 28, true), second, "cloth", null, trunk);
    add(block(0.045, 0.245, 0.235 * k, 0.142 * k, 1.315, 0, 0.022, 0.06), plate, "plate", "chest");
    add(block(0.02, 0.030, 0.150 * k, 0.166 * k, 1.392, 0, 0.007, 0.06), team, "light", "chest");
    add(block(0.05, 0.27, 0.250 * k, -0.140 * k, 1.315, 0, 0.022), plate, "plate", "chest");
    for (const z of [-0.082, 0, 0.082]) { add(block(0.05, 0.105, 0.066, 0.158 * k, 1.165, z, 0.012), cloth, "cloth", "spine"); add(block(0.034, 0.03, 0.05, 0.158 * k, 1.224, z, 0.006), steel, "metal", "spine"); }
    for (const z of [-0.088, 0.088]) add(loft([[0.118, 1.42, z, 0.012, 0.024, 3], [0.07, 1.505, z * 0.98, 0.014, 0.026, 3], [-0.06, 1.505, z * 0.98, 0.014, 0.026, 3], [-0.115, 1.42, z, 0.012, 0.024, 3]], 8), dark, "rubber", "chest");
    add(loft([[0, 0.965, 0, 0.130 * k, 0.174 * k, 2.5], [0, 1.010, 0, 0.126 * k, 0.168 * k, 2.5]], 26, true), dark, "rubber", "hips");
    add(block(0.02, 0.05, 0.062, 0.133 * k, 0.988, 0, 0.008), steel, "metal", "hips");
    for (const [x, z, w] of [[0.05, 0.165, 0.09], [-0.06, 0.16, 0.08], [-0.06, -0.16, 0.08], [0.05, -0.165, 0.09], [-0.135, 0.05, 0.05], [-0.135, -0.05, 0.05]]) add(block(w, 0.085, 0.056, x * k, 0.955, z * k, 0.014), second, "cloth", "hips");

    // ---- head: helmet, visor and mask, so nobody has a real face
    const hx = 0.018;
    add(loft([[hx + 0.03, 1.575, 0, 0.052, 0.046], [hx + 0.022, 1.61, 0, 0.082, 0.064], [hx + 0.012, 1.67, 0, 0.098, 0.074], [hx, 1.74, 0, 0.100, 0.080], [hx - 0.006, 1.80, 0, 0.082, 0.068], [hx - 0.008, 1.832, 0, 0.040, 0.034]], 22), 0x20262d, "rubber", "head");
    add(loft([[hx - 0.018, 1.645, 0, 0.104, 0.090, 2.2], [hx - 0.012, 1.705, 0, 0.114, 0.096, 2.2], [hx - 0.012, 1.765, 0, 0.118, 0.097, 2.2], [hx - 0.014, 1.815, 0, 0.100, 0.082, 2.1], [hx - 0.016, 1.852, 0, 0.060, 0.050], [hx - 0.016, 1.864, 0, 0.014, 0.012]], 26, false, 0.62, Math.PI * 2 - 0.62), plate, "plate", "head");
    add(loft([[hx + 0.012, 1.752, 0, 0.111, 0.094, 2.3], [hx + 0.006, 1.800, 0, 0.100, 0.084, 2.2], [hx - 0.006, 1.848, 0, 0.066, 0.056], [hx - 0.012, 1.864, 0, 0.018, 0.016]], 20, true, -0.70, 0.70), plate, "plate", "head");
    add(loft([[hx + 0.012, 1.682, 0, 0.104, 0.087, 2.4], [hx + 0.014, 1.715, 0, 0.110, 0.092, 2.4], [hx + 0.010, 1.752, 0, 0.108, 0.091, 2.4]], 22, true, -1.02, 1.02), team, "glass", "head"); // visor
    add(loft([[hx + 0.013, 1.750, 0, 0.113, 0.096, 2.4], [hx + 0.013, 1.760, 0, 0.114, 0.097, 2.4]], 20, true, -0.98, 0.98), dark, "rubber", "head");
    add(loft([[hx + 0.032, 1.590, 0, 0.062, 0.050, 2.4], [hx + 0.030, 1.635, 0, 0.082, 0.066, 2.4], [hx + 0.018, 1.682, 0, 0.098, 0.080, 2.4]], 18, true, -1.2, 1.2), second, "plate", "head"); // mask
    for (const z of [-1, 1]) { add(new T.CylinderGeometry(0.034, 0.036, 0.03, 18).rotateX(Math.PI / 2).translate(hx - 0.004, 1.70, z * 0.096), dark, "rubber", "head"); add(new T.CylinderGeometry(0.014, 0.014, 0.034, 12).rotateX(Math.PI / 2).translate(hx - 0.004, 1.70, z * 0.098), team, "light", "head"); add(new T.CylinderGeometry(0.017, 0.019, 0.022, 14).rotateZ(-Math.PI / 2 + 0.35).rotateY(-z * 0.55).translate(hx + 0.094, 1.612, z * 0.034), dark, "rubber", "head"); }

    // ---- rifle
    const gx = 0.3, gy = 1.36, gz = 0.08, g = (shape, color, kind) => add(shape.translate(gx, gy, gz), color, kind, "gun");
    g(block(0.25, 0.062, 0.034, 0.0, 0.0, 0, 0.008), 0x23282e, "plate"); g(block(0.21, 0.032, 0.030, -0.005, 0.042, 0, 0.006), steel, "metal");
    g(block(0.22, 0.050, 0.040, 0.225, 0.008, 0, 0.012), 0x30373f, "plate"); for (let i = 0; i < 5; i++) g(block(0.018, 0.010, 0.043, 0.145 + i * 0.038, 0.012, 0, 0.002), dark, "rubber");
    g(rod(0.0105, 0.20, 0.42, 0.014, 0), steel, "metal"); g(rod(0.017, 0.058, 0.525, 0.014, 0, 0.015), dark, "metal"); g(block(0.022, 0.034, 0.008, 0.33, 0.046, 0, 0.003), dark, "metal");
    g(block(0.036, 0.125, 0.024, 0.055, -0.088, 0, 0.007, 0.22), dark, "plate"); g(block(0.040, 0.020, 0.028, 0.068, -0.148, 0, 0.005, 0.22), team, "paint");
    g(block(0.034, 0.092, 0.028, -0.070, -0.068, 0, 0.010, -0.32), rubber, "rubber"); g(block(0.056, 0.007, 0.010, -0.020, -0.050, 0, 0.003), steel, "metal");
    g(rod(0.014, 0.14, -0.185, 0.006, 0), steel, "metal"); g(block(0.115, 0.080, 0.032, -0.275, -0.008, 0, 0.012), 0x2a3037, "plate"); g(block(0.018, 0.108, 0.036, -0.335, -0.014, 0, 0.007), rubber, "rubber");
    g(block(0.090, 0.012, 0.026, 0.00, 0.063, 0, 0.003), dark, "metal"); g(rod(0.021, 0.085, 0.00, 0.092, 0, 0.021, 16), 0x23282e, "plate"); g(rod(0.017, 0.004, 0.044, 0.092, 0, 0.017, 16), team, "light"); g(rod(0.017, 0.004, -0.044, 0.092, 0, 0.017, 16), 0x9fd8ff, "glass");
    g(block(0.12, 0.012, 0.037, 0.225, 0.026, 0, 0.003), team, "paint"); g(block(0.030, 0.060, 0.026, 0.255, -0.044, 0, 0.009, -0.15), rubber, "rubber");

    // ---- what makes each role look different from far away
    const cape = p => { const a = ease(p.y, 1.02, 1.34); return [["tail", a], ["tail2", 1 - a]]; };
    if (slim) { // light runner: swept fins and a streaming scarf
      for (const z of [-1, 1]) { const fin = (l, x, y, tilt, yaw) => add(block(l, 0.016, 0.085, -l / 2, 0, 0, 0.007, 0).rotateZ(tilt).rotateY(z * yaw).translate(x, y, z * 0.085), team, "paint", "chest"); fin(0.44, -0.14, 1.42, -0.62, 0.42); fin(0.34, -0.14, 1.34, -0.32, 0.50); fin(0.24, -0.14, 1.27, -0.04, 0.55);
        add(new T.CylinderGeometry(0.030, 0.038, 0.16, 14).rotateZ(0.35).translate(-0.185, 1.33, z * 0.075), steel, "metal", "chest"); add(new T.CylinderGeometry(0.024, 0.024, 0.01, 14).rotateZ(0.35).translate(-0.212, 1.252, z * 0.075), team, "light", "chest"); }
      add(loft([[0.006, 1.475, 0, 0.098, 0.104], [0.012, 1.515, 0, 0.106, 0.112], [0.01, 1.555, 0, 0.084, 0.088], [0.008, 1.565, 0, 0.066, 0.068]], 22, true), team, "cloth", "neck");
      for (const [z, l] of [[-0.05, 0.62], [0.045, 0.50]]) add(loft([[-0.115, 1.50, z, 0.012, 0.042, 3], [-0.150, 1.36, z, 0.010, 0.050, 3], [-0.165, 1.50 - l * 0.6, z, 0.008, 0.052, 3], [-0.170, 1.50 - l, z, 0.006, 0.046, 3]], 10), team, "cloth", null, cape);
      add(block(0.17, 0.045, 0.016, -0.03, 1.872, 0, 0.007, 0.10), team, "paint", "head");
    } else if (role === "Initiator") { // scout: radio pack, dish and a raised lens
      add(block(0.125, 0.33, 0.27, -0.215, 1.30, 0, 0.035), second, "cloth", "chest"); add(block(0.03, 0.17, 0.20, -0.285, 1.25, 0, 0.012), cloth, "cloth", "chest"); add(block(0.012, 0.025, 0.16, -0.302, 1.36, 0, 0.004), team, "light", "chest");
      add(new T.CylinderGeometry(0.004, 0.007, 0.62, 8).rotateZ(0.10).translate(-0.245, 1.74, 0.105), dark, "metal", "chest"); add(ball(0.016, -0.276, 2.05, 0.105), team, "light", "chest");
      add(new T.SphereGeometry(0.13, 22, 8, 0, Math.PI * 2, 0, 0.95).rotateX(Math.PI).rotateZ(-0.75).translate(-0.165, 1.60, -0.13), plate, "plate", "chest"); add(new T.CylinderGeometry(0.006, 0.006, 0.12, 8).rotateZ(-0.75).translate(-0.205, 1.56, -0.13), steel, "metal", "chest"); add(ball(0.013, -0.165, 1.602, -0.13), team, "light", "chest");
      for (const z of [-0.036, 0.036]) { add(rod(0.026, 0.055, 0.115, 1.812, z, 0.029, 14), dark, "metal", "head"); add(rod(0.023, 0.006, 0.144, 1.812, z, 0.023, 14), team, "light", "head"); }
      add(new T.TorusGeometry(0.062, 0.028, 10, 24).rotateY(Math.PI / 2).rotateZ(0.2).scale(1, 0.55, 1.45).translate(-0.17, 1.12, 0), team, "cloth", "spine");
    } else if (role === "Controller") { // deep hood, long split coat and two drifting orbs
      add(loft([[-0.020, 1.490, 0, 0.132, 0.150], [-0.030, 1.560, 0, 0.128, 0.122], [-0.024, 1.660, 0, 0.128, 0.110, 2.2], [-0.020, 1.750, 0, 0.132, 0.112, 2.2], [-0.024, 1.820, 0, 0.120, 0.102], [-0.030, 1.868, 0, 0.082, 0.070], [-0.034, 1.884, 0, 0.022, 0.020]], 26, true, 0.92, Math.PI * 2 - 0.92), second, "cloth", null, p => { const a = ease(p.y, 1.50, 1.62); return [["chest", 1 - a], ["head", a]]; });
      add(loft([[-0.006, 1.778, 0, 0.140, 0.112, 2.2], [-0.014, 1.826, 0, 0.124, 0.102], [-0.026, 1.870, 0, 0.084, 0.071], [-0.034, 1.885, 0, 0.022, 0.020]], 18, true, -0.96, 0.96), second, "cloth", "head");
      add(loft([[-0.030, 1.505, 0, 0.140, 0.158], [-0.036, 1.545, 0, 0.142, 0.146], [-0.036, 1.575, 0, 0.126, 0.124]], 22, true, 0.75, Math.PI * 2 - 0.75), cloth, "cloth", "chest");
      for (const [a, b, L] of [[0.42, Math.PI - 0.06, "R"], [Math.PI + 0.06, Math.PI * 2 - 0.42, "L"]]) { const tail = p => { const h = ease(p.y, 0.62, 1.0); return [["hips", h], ["leg" + L, (1 - h) * 0.72], ["hips", (1 - h) * 0.28]]; };
        add(loft([[0, 1.03, 0, 0.135, 0.178, 2.3], [-0.004, 0.88, 0, 0.158, 0.204, 2.3], [-0.014, 0.66, 0, 0.190, 0.232, 2.3], [-0.024, 0.42, 0, 0.222, 0.258, 2.3]], 16, true, a, b), second, "cloth", null, tail);
        add(loft([[-0.0235, 0.445, 0, 0.221, 0.258, 2.3], [-0.0245, 0.415, 0, 0.226, 0.262, 2.3]], 16, true, a, b), team, "paint", null, tail); }
      add(new T.TorusGeometry(0.13, 0.024, 10, 30).rotateX(Math.PI / 2).translate(-0.01, 1.485, 0), plate, "plate", "chest");
      add(ball(0.052, 0.06, 1.70, 0.40), team, "light", "orbit"); add(ball(0.036, -0.10, 1.86, -0.38), team, "light", "orbit"); for (const [x, y, z, r] of [[0.06, 1.70, 0.40, 0.078], [-0.10, 1.86, -0.38, 0.056]]) add(new T.TorusGeometry(r, 0.005, 6, 30).rotateX(1.2).translate(x, y, z), plate, "metal", "orbit");
    } else if (heavy) { // guardian: high collar, thick plates and a shield on the back
      add(loft([[-0.01, 1.465, 0, 0.138, 0.158, 2.6], [-0.018, 1.545, 0, 0.142, 0.150, 2.6], [-0.02, 1.60, 0, 0.132, 0.140, 2.6]], 24, true, 0.95, Math.PI * 2 - 0.95), plate, "plate", "chest");
      add(new T.CylinderGeometry(0.27, 0.27, 0.030, 6).rotateX(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 1.28, 0.92).translate(-0.225, 1.25, 0), plate, "plate", "chest"); add(new T.CylinderGeometry(0.21, 0.21, 0.040, 6).rotateX(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 1.28, 0.92).translate(-0.225, 1.25, 0), second, "plate", "chest"); add(new T.TorusGeometry(0.165, 0.009, 8, 6).rotateY(Math.PI / 2).rotateX(Math.PI / 6).scale(1, 1.28, 0.92).translate(-0.247, 1.25, 0), team, "light", "chest");
      for (const z of [-0.105, 0.105]) add(block(0.05, 0.21, 0.135, 0.128, 0.73, z * 1.06, 0.022), plate, "plate", null, () => [["leg" + (z < 0 ? "L" : "R"), 0.85], ["hips", 0.15]]);
      add(block(0.05, 0.10, 0.12, 0.152, 0.90, 0, 0.02), plate, "plate", "hips");
    }
    const shape = T.mergeGeometries(parts);
    shape.boundingSphere = new T.Sphere(V(0, 1, 0), 3);
    return shape;
  }

  // ---- one shader for every suit: plates, cloth, lights, and the way they vanish
  const clock_ = { value: 0 };
  function material() {
    const m = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, envMapIntensity: 1.25 });
    m.userData.gone = { value: 0 };
    m.userData.edge = { value: new T.Color(0xffffff) };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { uGone: m.userData.gone, uEdge: m.userData.edge, uTime: clock_ });
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 surf; varying vec3 vSurf; varying vec3 vRest;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvSurf = surf; vRest = position;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
        varying vec3 vSurf; varying vec3 vRest; uniform float uGone, uTime; uniform vec3 uEdge;
        float h31(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float n31(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y), mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + 1.), f.x), f.y), f.z); }`)
        .replace("#include <color_fragment>", `#include <color_fragment>
        float melt = n31(vRest * 14.) * .55 + n31(vRest * 34.) * .25 + vRest.y * .11; if (uGone > 0. && melt < uGone) discard;
        float worn = n31(vRest * 26.) * .6 + n31(vRest * 90.) * .4, isCloth = step(.85, vSurf.x);
        float weave = (sin(vRest.y * 900.) * sin((vRest.x + vRest.z) * 900.)) * isCloth;
        diffuseColor.rgb *= .80 + worn * .42 + weave * .05; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .55 + .05, smoothstep(.62, .74, n31(vRest * vec3(18., 40., 18.))) * (1. - isCloth) * .55);`)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(vSurf.x + (worn - .5) * .22, .05, 1.);")
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurf.y;")
        .replace("#include <emissivemap_fragment>", `totalEmissiveRadiance += vColor.rgb * vSurf.z * (vSurf.z > .9 ? 2.6 : 1.1);
        float rim = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.2); totalEmissiveRadiance += uEdge * rim * .20;
        if (uGone > 0.) totalEmissiveRadiance += uEdge * 7. * smoothstep(.10, .0, melt - uGone);`);
    };
    return m;
  }

  const shapes = new Map();
  function create(role, color, suit = 0) {
    const key = [role, color, suit].join();
    if (!shapes.has(key)) shapes.set(key, build(role, color, suit));
    const bones = BONES.map(() => new T.Bone()), b = Object.fromEntries(BONES.map((d, i) => [d[0], bones[i]]));
    BONES.forEach(([name, parent], i) => { bones[i].position.copy(rest[name]); if (parent) { bones[i].position.sub(rest[parent]); b[parent].add(bones[i]); } });
    const mesh = new T.SkinnedMesh(shapes.get(key), material()), root = new T.Group(), sway = new T.Group();
    mesh.material.userData.edge.value.set(color);
    mesh.add(b.hips);
    mesh.updateMatrixWorld(true);
    mesh.bind(new T.Skeleton(bones));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    sway.add(mesh);
    root.add(sway);
    const f = { root, sway, mesh, b, phase: Math.random() * 6, speed: 0, aim: 0, run: 0, lean: 0, breath: Math.random() * 6, turn: 0, scale: role === "Sentinel" ? 1.05 : 1 };
    pose(f, 0, {});
    return f;
  }

  // ---- movement. Hands and feet are placed first, and the joints follow.
  const q1 = new T.Quaternion(), q2 = new T.Quaternion(), v1 = V(), v2 = V(), v3 = V(), down = V(0, -1, 0), e1 = new T.Euler(), m1 = new T.Matrix4();
  const mix = (a, b, t) => a + (b - a) * t, limit = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), soft = t => { t = limit(t); return t * t * (3 - 2 * t); };
  function leg(f, L, x, y, toe) { // the foot, relative to the hip joint
    const A = 0.42, B = 0.41, d = limit(Math.hypot(x, y), 0.2, A + B - 0.004), dir = Math.atan2(x, -y), a = Math.acos(limit((A * A + d * d - B * B) / (2 * A * d), -1, 1)), k = Math.PI - Math.acos(limit((A * A + B * B - d * d) / (2 * A * B), -1, 1));
    f.b["leg" + L].rotation.set(0, 0, dir + a); f.b["shin" + L].rotation.set(0, 0, -k); f.b["foot" + L].rotation.set(0, 0, k - dir - a + toe);
  }
  function arm(f, L, hand, out) { // the hand, measured from the chest
    const A = 0.28, B = 0.29, s = v1.copy(rest["arm" + L]).sub(rest.chest), to = v2.copy(hand).sub(s), d = limit(to.length(), 0.12, A + B - 0.005);
    to.normalize();
    const pole = v3.set(-0.25, -1, out * 0.75); pole.addScaledVector(to, -pole.dot(to)).normalize();
    const c = limit((A * A + d * d - B * B) / (2 * A * d), -1, 1), elbow = to.clone().multiplyScalar(c * A).addScaledVector(pole, Math.sqrt(1 - c * c) * A);
    q1.setFromUnitVectors(down, elbow.clone().normalize());
    f.b["arm" + L].quaternion.copy(q1);
    q2.setFromUnitVectors(down, to.multiplyScalar(d).sub(elbow).normalize().applyQuaternion(q1.clone().invert()));
    f.b["fore" + L].quaternion.copy(q2);
  }
  const grip = V(-0.075, -0.075, 0), front = V(0.215, -0.030, -0.004), hand = V();
  /* s: speed in metres a second, aim 0 to 1, shot / cast / dead = seconds since (or undefined),
     push = which way the hit came from, in the figure's own directions */
  function pose(f, dt, s) {
    const b = f.b, ease = 1 - Math.exp(-dt * 9), dead = s.dead;
    f.speed = mix(f.speed, s.speed || 0, dt ? ease : 1);
    f.aim = mix(f.aim, s.aim || 0, dt ? 1 - Math.exp(-dt * 13) : 1);
    f.breath += s.real ?? dt;
    const run = f.run = soft(f.speed / 4.2), going = soft(f.speed / 0.7);
    f.phase += dt * (f.speed > 0.05 ? mix(5.2, 9.4, run) * limit(f.speed / 3, 0.5, 1.35) : 0);
    const p = f.phase, kick = s.shot !== undefined ? Math.exp(-s.shot * 11) : 0, throws = s.cast !== undefined && s.cast < 0.8 ? Math.sin(limit(s.cast / 0.8) * Math.PI) : 0;
    const calmly = Math.sin(f.breath * 1.7) * (1 - going), crouch = f.aim * (1 - going) * 0.055;

    b.hips.position.set(0, 0.95 - 0.028 - crouch - run * 0.045 + Math.abs(Math.sin(p)) * going * mix(0.018, 0.050, run) + calmly * 0.004, Math.cos(p) * 0.018 * going);
    b.hips.rotation.set(Math.cos(p) * 0.05 * going, Math.sin(p) * 0.14 * going + f.aim * (1 - going) * -0.30, -run * 0.10);
    b.spine.rotation.set(0, -Math.sin(p) * 0.12 * going + f.aim * (1 - going) * 0.15, -run * 0.09 - 0.03);
    b.chest.rotation.set(-Math.cos(p) * 0.04 * going, -Math.sin(p) * 0.14 * going * (1 - f.aim * 0.7) + f.aim * (1 - going) * 0.15 - throws * 0.35, -run * 0.05 + calmly * 0.012 - f.aim * 0.05 + kick * 0.05);
    b.head.position.y = 0.035;
    b.neck.rotation.set(0, 0, run * 0.12 + 0.03); b.head.rotation.set(-f.aim * 0.10, Math.sin(f.breath * 0.43) * 0.22 * (1 - going) * (1 - f.aim), run * 0.10 - calmly * 0.01);

    for (const [L, off, side] of [["L", 0, -1], ["R", Math.PI, 1]]) {
      const c = ((p + off) / (2 * Math.PI) % 1 + 1) % 1, stride = mix(0.24, 0.42, run) * going, low = -(b.hips.position.y - 0.03 - 0.09);
      let x, y = low, toe = 0;
      if (c < 0.5) { const t = c / 0.5; x = mix(stride, -stride * 1.05, t); toe = -soft((t - 0.72) / 0.28) * 0.7 * going; y += soft((t - 0.72) / 0.28) * 0.07 * going; }
      else { const t = (c - 0.5) / 0.5; x = mix(-stride * 1.05, stride, soft(t)); y += Math.sin(t * Math.PI) ** 0.8 * mix(0.10, 0.30, run) * going; toe = mix(-0.7, 0.22, soft(t)) * going; }
      const stance = (1 - going) * (side < 0 ? mix(0.05, 0.17, f.aim) : mix(-0.05, -0.17, f.aim));
      leg(f, L, x + stance - run * 0.02, y, toe);
    }
    // the rifle: held low at rest, at the shoulder to fire
    const ready = mix(0, 1, f.aim), bob = Math.sin(p * 2) * 0.014 * going;
    b.gun.position.set(mix(0.235, 0.315, ready) - kick * 0.045, mix(-0.045, 0.165, ready) + bob + calmly * 0.004, mix(0.03, 0.085, ready) + Math.sin(p) * 0.018 * going);
    e1.set(mix(0.25, 0, ready), mix(0.62, 0, ready), mix(-0.50, 0.05 + run * 0.24, ready) + kick * 0.10);
    b.gun.quaternion.setFromEuler(e1);
    m1.compose(b.gun.position, b.gun.quaternion, V(1, 1, 1));
    arm(f, "R", hand.copy(grip).applyMatrix4(m1), 1);
    hand.copy(front).applyMatrix4(m1);
    if (throws) hand.lerp(v1.set(0.44, 0.30 + throws * 0.12, -0.24), throws);
    arm(f, "L", hand.clone(), -1);
    b.handL.rotation.set(0, 0, 0.5); b.handR.rotation.set(0, 0, 0.55);
    b.tail.rotation.set(Math.sin(f.breath * 2.3) * 0.05, 0, -0.06 - run * 0.95 + Math.sin(p * 2 + 1) * 0.07 * going); b.tail2.rotation.set(Math.sin(f.breath * 2.9 + 1) * 0.08, 0, -run * 0.32 + Math.sin(p * 2) * 0.14 * going + Math.sin(f.breath * 1.9) * 0.04);
    b.orbit.rotation.set(Math.sin(f.breath) * 0.08, f.breath * 0.9, 0);

    if (dead !== undefined) { // knees give way, then the body falls away from the shot
      const drop = soft(dead / 0.34), fall = limit((dead - 0.12) / 0.62), land = fall < 1 ? fall * fall : 1 - Math.exp(-(dead - 0.74) * 9) * Math.sin((dead - 0.74) * 22) * 0.05, back = s.push === undefined ? 0 : s.push;
      f.sway.rotation.set(0, back, 0); f.mesh.rotation.set(0, -back, 0);
      m1.makeRotationZ(land * 1.50); q1.setFromRotationMatrix(m1); q2.setFromAxisAngle(V(0, 1, 0), back);
      f.sway.quaternion.copy(q2).multiply(q1); f.mesh.quaternion.setFromAxisAngle(V(0, 1, 0), -back);
      f.sway.position.y = land * 0.14;
      b.hips.position.y = mix(b.hips.position.y, 0.80, drop * (1 - land * 0.75));
      leg(f, "L", mix(0.10, 0.16, drop), -mix(0.80, 0.63 + land * 0.10, drop), drop * 0.3); leg(f, "R", mix(-0.12, 0.02, drop), -mix(0.80, 0.52 + land * 0.24, drop), drop * 0.4);
      b.spine.rotation.z = drop * 0.16; b.chest.rotation.set(0.12 * drop, 0.2 * drop, drop * 0.18); b.head.rotation.set(0.22 * land, 0.35 * land, mix(0, 0.28, land));
      arm(f, "L", hand.set(mix(0.30, 0.02, land), mix(0.10, 0.20, land), mix(-0.14, -0.60, land)), -1); arm(f, "R", hand.set(mix(0.24, -0.06, land), mix(0.02, 0.06, land), mix(0.10, 0.62, land)), 1);
      b.gun.position.set(mix(0.30, -0.10, land), mix(0.10, -0.12, land), mix(0.09, 0.62, land)); b.gun.quaternion.setFromAxisAngle(v1.set(0, 0, 1), 1.35 * land).multiply(q1.setFromAxisAngle(v2.set(1, 0, 0), 1.45 * land));
    } else { f.sway.rotation.set(0, 0, 0); f.sway.position.y = 0; f.mesh.rotation.set(0, 0, 0); }
    f.mesh.material.userData.gone.value = dead > 2.0 ? limit((dead - 2.0) / 1.3) * 1.05 : 0;
    f.mesh.visible = !(dead > 3.35);
  }
  const muzzle = (f, out) => f.b.gun.localToWorld(out.set(0.56, 0.014, 0));
  function dispose(f) { f.mesh.material.dispose(); f.mesh.skeleton.dispose(); f.root.removeFromParent(); }
  const suitOf = name => [...name].reduce((n, c) => (n * 33 + c.charCodeAt(0)) >>> 0, 7) % SUITS.length;
  return { create, pose, dispose, muzzle, suitOf, clock: clock_ };
})();
