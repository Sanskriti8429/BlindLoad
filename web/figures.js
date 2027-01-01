"use strict";
/* The people on the map. Our own designs: every agent always wears the same outfit in its own
   colours, so you can tell them apart, but the outfits are made up here and don't copy the game's.
   What glows (visor, chest, arms) has the team's colour.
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
  const SUITS = [[0x2b3440, 0x4a6078, 0x9aa6b2], [0x3a3f33, 0x6b7346, 0xb3ab86], [0x3d2b2c, 0x8a4036, 0xc2a898], [0x20343a, 0x2f7f86, 0xa6c0c0], [0x33294a, 0x6a4fa0, 0xb0a6cc],
    [0x4a4238, 0xa07c48, 0xd6c6a4], [0x1f2126, 0x8c2f44, 0x8b9098], [0x26352c, 0x3f7a52, 0xaebfa8], [0x4c525a, 0xc9ced2, 0xe8ebec], [0x3a2a22, 0xb8612c, 0xccb49c]];
  const HEADS = ["visor", "goggles", "crest", "cap", "dome", "wrap", "hood", "plate"], BODIES = ["vest", "jacket", "armour", "poncho", "coat"], BACKS = ["pack", "fins", "tanks", "shield", "roll", "dish", "scarf"];
  // agent: head, body, back, plain suit. Chosen only to look different from each other.
  const OUTFITS = Object.fromEntries(Object.entries({
    astra: "0 2 3 8", breach: "3 1 4 3", brimstone: "4 0 5 4", chamber: "5 1 0 7", clove: "2 2 2 1", cypher: "0 1 1 9", deadlock: "7 3 4 2", fade: "4 2 6 5", gekko: "7 0 3 0", harbor: "2 1 5 6",
    iso: "3 0 6 1", jett: "7 2 2 9", kayo: "6 3 4 8", killjoy: "2 4 1 4", miks: "1 2 0 2", neon: "5 3 3 6", omen: "1 1 2 5", phoenix: "4 4 0 3", raze: "0 4 6 7", reyna: "3 3 1 0",
    sage: "1 0 1 6", skye: "0 3 0 4", sova: "4 1 2 9", tejo: "5 0 1 8", veto: "2 3 6 9", viper: "3 2 5 8", vyse: "1 2 3 7", waylay: "6 0 0 2", yoru: "5 4 2 1" }).map(([k, v]) => [k, v.split(" ").map(Number)]));
  const PLAIN = { Duelist: [2, 0, 1], Initiator: [1, 0, 5], Controller: [6, 4, 0], Sentinel: [0, 2, 3] };
  // agent: cloth, second cloth, plates, details. Only the colours follow the agent, never the shapes.
  const COLOURS = { astra: [0x3a2560, 0x6a3fa8, 0xd9b24a, 0xf0c95a], breach: [0x33302e, 0x8a5530, 0xa9adb0, 0xf07a28], brimstone: [0x4a3524, 0xb5622c, 0xcdb891, 0xff8a3c], chamber: [0x1f2a44, 0xece6d8, 0xc9a24a, 0xe2bd5e],
    clove: [0x2c2740, 0xe88fc0, 0xb9a3e8, 0xff9fd6], cypher: [0x2b3350, 0xe6e4dc, 0x8fa0b8, 0x58b7e8], deadlock: [0x2a323c, 0xdfe6ea, 0x9fb4c2, 0x7fd0ee], fade: [0x17181c, 0x3a3440, 0x8f8a90, 0xd0483e],
    gekko: [0x23262a, 0x9ad63a, 0xd8e0c8, 0xf5e04a], harbor: [0x1d3a4a, 0x1f8f96, 0xd2aa55, 0x55d3d6], iso: [0x241d3c, 0x5b3fb0, 0xb9b4cf, 0x9a6bff], jett: [0x26324a, 0xdfeaf2, 0x8cc4ea, 0x5fb4f0],
    kayo: [0x2a3140, 0x55647c, 0xaeb9c6, 0x9b5cf0], killjoy: [0x2a5a48, 0xf4c522, 0x3a3f4a, 0xffd93a], miks: [0x40276e, 0xf2b61e, 0x8a5ad0, 0x7ad860], neon: [0x16245c, 0x2347b8, 0xffd21f, 0xffe23a],
    omen: [0x1d1f36, 0x3b3d6a, 0x6f7898, 0x6f8cff], phoenix: [0x23211f, 0xf2ede2, 0xd8a036, 0xff7a1e], raze: [0x4a4a34, 0xe87722, 0x8c8f7a, 0x35b7a6], reyna: [0x2a1838, 0x7a2a8c, 0xc9a050, 0xd04bf0],
    sage: [0xdfeeea, 0x39c0b4, 0xf4f8f6, 0x6ff0de], skye: [0x4a3a2a, 0x3f9a58, 0x2b8f8a, 0xf2a13c], sova: [0x2c3a58, 0x3f6ea8, 0xcfd6dc, 0xe0b45a], tejo: [0x2f3a52, 0xd9a93a, 0x6b5a3c, 0xf07a2a],
    veto: [0x5a2530, 0x1f2a30, 0xe2d5b8, 0x3f9be0], viper: [0x17231c, 0x2f6a3c, 0x59635c, 0x7dff4a], vyse: [0x33303f, 0xe8e6ee, 0x7a5ab0, 0xf2cc3a], waylay: [0x15161c, 0xf0b93a, 0x2a4a9a, 0x6fe0f0], yoru: [0x141c3a, 0x2c55d8, 0xe6ebf5, 0x6fa0ff] };
  function outfit(agent, role, name = "") { // for somebody whose agent isn't known: the usual outfit of the role
    const who = String(agent || "").toLowerCase().replace(/[^a-z]/g, ""), o = OUTFITS[who] || [...(PLAIN[role] || PLAIN.Duelist), [...name].reduce((n, c) => (n * 33 + c.charCodeAt(0)) >>> 0, 7) % SUITS.length], size = role === "Sentinel" ? 2 : role === "Duelist" ? 0 : 1;
    return { head: HEADS[o[0]], body: BODIES[o[1]], back: BACKS[o[2]], suit: COLOURS[who] || SUITS[o[3]], size, key: `${COLOURS[who] ? who : o.join()},${size}` };
  }

  function maker(team, suit, fine) { // fine: 1 for close by, 0 for far away
    const parts = [], [cloth, second, plate, detail = team] = suit, dark = 0x14181d, rubber = 0x1c2025, steel = 0x4a525b;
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
      sides = fine ? sides : Math.max(5, Math.round(sides * 0.36));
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
    const block = (w, h, d, x, y, z, r = 0.012, tilt = 0, yaw = 0, roll = 0) => (fine ? new T.RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1)) : new T.BoxGeometry(w, h, d)).rotateX(roll).rotateZ(tilt).rotateY(yaw).translate(x, y, z);
    const ball = (r, x, y, z, fx = 1, fy = 1, fz = 1) => new T.SphereGeometry(r, fine ? 14 : 6, fine ? 10 : 5).scale(fx, fy, fz).translate(x, y, z);
    const rod = (r, len, x, y, z, r2 = r, sides = 12) => new T.CylinderGeometry(r2, r, len, fine ? sides : 5).rotateZ(-Math.PI / 2).translate(x, y, z); // lies along x
    const ease = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const can = (r1, r2, len, sides) => new T.CylinderGeometry(r1, r2, len, fine ? sides : 6), hoop = (r, w, sides) => new T.TorusGeometry(r, w, fine ? 8 : 4, fine ? sides : 10);
    const done = () => { const shape = T.mergeGeometries(parts); shape.boundingSphere = new T.Sphere(V(0, 1, 0), 3); return shape; };
    return { add, loft, block, ball, rod, ease, can, hoop, done, cloth, second, plate, detail, dark, rubber, steel };
  }

  function build(o, team, fine) {
    const { add, loft, block, ball, rod, ease, can, hoop, done, cloth, second, plate, detail, dark, rubber, steel } = maker(team, o.suit, fine);
    const heavy = o.size === 2, k = heavy ? 1.10 : o.size ? 1 : 0.95, armour = o.body === "armour", loose = o.body === "jacket" || o.body === "coat" || o.body === "poncho";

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
      add(block(0.05, 0.03, 0.09, 0.168, 0.072, z, 0.012, -0.3), detail, "paint", "foot" + L);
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
      const pad = armour ? 1.35 : 1;
      if (o.body === "jacket") add(loft([[0, 1.50, az * 0.80, 0.070, 0.066], [0, 1.44, az * 1.06, 0.098 * k, 0.086 * k], [0, 1.30, az * 1.08, 0.088 * k, 0.078 * k], [0, 1.18, az * 1.03, 0.078 * k, 0.070 * k], [0, 1.03, az, 0.070 * k, 0.062 * k], [0, 0.955, az, 0.052 * k, 0.046 * k]]), second, "cloth", null, arm);
      else if (!loose) { add(loft([[0, 1.505, az * 1.02, 0.04, 0.035, 2.5], [0, 1.49, az * 1.12, 0.088 * pad, 0.070 * pad, 2.6], [0, 1.40, az * 1.20, 0.094 * pad, 0.066 * pad, 2.6], [0, 1.345, az * 1.19, 0.078 * pad, 0.052 * pad, 2.6]], 16, true), plate, "plate", null, p => [["chest", 0.35], ["arm" + L, 0.65]]);
        add(block(0.062, 0.062, 0.012, 0, 1.425, az * 1.20 + out * 0.064 * pad, 0.004, Math.PI / 4), detail, "paint", null, () => [["chest", 0.35], ["arm" + L, 0.65]]); }
    }
    const trunk = p => { const a = ease(p.y, 0.96, 1.12), b = ease(p.y, 1.12, 1.32); return [["hips", 1 - a], ["spine", a * (1 - b)], ["chest", a * b]]; };
    add(loft([[0, 0.845, 0, 0.085, 0.11], [0, 0.90, 0, 0.122 * k, 0.168 * k, 2.3], [0, 0.98, 0, 0.118 * k, 0.162 * k, 2.3], [0, 1.06, 0, 0.104 * k, 0.144 * k, 2.3], [0.004, 1.16, 0, 0.116 * k, 0.160 * k, 2.3], [0.004, 1.30, 0, 0.130 * k, 0.186 * k, 2.4], [-0.004, 1.42, 0, 0.122 * k, 0.186 * k, 2.4], [-0.008, 1.49, 0, 0.088 * k, 0.130 * k], [0, 1.53, 0, 0.062, 0.066]], 26), cloth, "cloth", null, trunk);
    add(loft([[0, 1.48, 0, 0.066, 0.070], [0.008, 1.56, 0, 0.055, 0.056], [0.012, 1.62, 0, 0.056, 0.056]], 16), dark, "rubber", null, p => { const a = ease(p.y, 1.49, 1.58); return [["neck", 1 - a], ["head", a]]; });
    if (o.body === "vest" || armour) {
    // vest: carrier, plates, magazines, straps
    add(loft([[0.004, 1.10, 0, 0.132 * k, 0.172 * k, 2.8], [0.004, 1.17, 0, 0.142 * k, 0.184 * k, 2.8], [0.004, 1.30, 0, 0.152 * k, 0.196 * k, 2.8], [0, 1.40, 0, 0.146 * k, 0.178 * k, 2.8], [-0.002, 1.455, 0, 0.118 * k, 0.132 * k, 2.6]], 28, true), second, "cloth", null, trunk);
    add(block(0.045, 0.245, 0.235 * k, 0.142 * k, 1.315, 0, 0.022, 0.06), plate, "plate", "chest");
    add(block(0.02, 0.030, 0.150 * k, 0.166 * k, 1.392, 0, 0.007, 0.06), team, "light", "chest");
    add(block(0.05, 0.27, 0.250 * k, -0.140 * k, 1.315, 0, 0.022), plate, "plate", "chest");
    for (const z of [-0.082, 0, 0.082]) { add(block(0.05, 0.105, 0.066, 0.158 * k, 1.165, z, 0.012), cloth, "cloth", "spine"); add(block(0.034, 0.03, 0.05, 0.158 * k, 1.224, z, 0.006), steel, "metal", "spine"); }
    for (const z of [-0.088, 0.088]) add(loft([[0.118, 1.42, z, 0.012, 0.024, 3], [0.07, 1.505, z * 0.98, 0.014, 0.026, 3], [-0.06, 1.505, z * 0.98, 0.014, 0.026, 3], [-0.115, 1.42, z, 0.012, 0.024, 3]], 8), dark, "rubber", "chest");
    }
    if (armour) { // thick plates with a high collar
      add(loft([[-0.01, 1.465, 0, 0.138, 0.158, 2.6], [-0.018, 1.535, 0, 0.142, 0.150, 2.6], [-0.02, 1.575, 0, 0.132, 0.140, 2.6]], 24, true, 0.95, Math.PI * 2 - 0.95), plate, "plate", "chest");
      add(block(0.06, 0.12, 0.30 * k, 0.150 * k, 1.40, 0, 0.03, 0.10), plate, "plate", "chest");
      for (const z of [-0.105, 0.105]) add(block(0.05, 0.21, 0.135, 0.128, 0.73, z * 1.06, 0.022), plate, "plate", null, () => [["leg" + (z < 0 ? "L" : "R"), 0.85], ["hips", 0.15]]);
      add(block(0.05, 0.10, 0.12, 0.152, 0.90, 0, 0.02), plate, "plate", "hips");
    } else if (o.body === "jacket") { // padded jacket with a bright zip
      add(loft([[0, 1.015, 0, 0.132 * k, 0.178 * k, 2.4], [0.004, 1.05, 0, 0.150 * k, 0.196 * k, 2.4], [0.006, 1.16, 0, 0.158 * k, 0.204 * k, 2.5], [0.004, 1.30, 0, 0.162 * k, 0.212 * k, 2.5], [0, 1.42, 0, 0.146 * k, 0.204 * k, 2.4], [-0.004, 1.49, 0, 0.108 * k, 0.144 * k]], 26, true), second, "cloth", null, trunk);
      for (const y of [1.10, 1.21, 1.32]) add(loft([[0.005, y - 0.006, 0, 0.163 * k, 0.210 * k, 2.5], [0.005, y + 0.006, 0, 0.163 * k, 0.210 * k, 2.5]], 24, true), cloth, "cloth", null, trunk);
      add(loft([[-0.006, 1.465, 0, 0.112, 0.128], [-0.010, 1.545, 0, 0.114, 0.118], [-0.010, 1.575, 0, 0.100, 0.104]], 22, true), second, "cloth", "chest");
      add(block(0.014, 0.36, 0.020, 0.166 * k, 1.24, 0, 0.005), detail, "paint", null, trunk);
      add(block(0.03, 0.055, 0.09, 0.160 * k, 1.36, -0.09, 0.01, 0.05), plate, "plate", "chest");
    } else if (o.body === "coat") { // long coat, open at the front, over a plain vest
      add(loft([[0.004, 1.00, 0, 0.140 * k, 0.184 * k, 2.4], [0.004, 1.16, 0, 0.146 * k, 0.190 * k, 2.6], [0.004, 1.32, 0, 0.154 * k, 0.206 * k, 2.6], [0, 1.43, 0, 0.142 * k, 0.200 * k, 2.4], [-0.004, 1.49, 0, 0.100 * k, 0.138 * k]], 26, true, 0.40, Math.PI * 2 - 0.40), second, "cloth", null, trunk);
      for (const z of [-1, 1]) add(loft([[0.150 * k, 1.12, z * 0.075, 0.014, 0.030, 3], [0.158 * k, 1.30, z * 0.080, 0.016, 0.040, 3], [0.120 * k, 1.46, z * 0.085, 0.018, 0.034, 3]], 8), plate, "cloth", null, trunk);
      add(loft([[-0.014, 1.450, 0, 0.128, 0.150], [-0.026, 1.530, 0, 0.132, 0.138], [-0.030, 1.565, 0, 0.124, 0.128]], 22, true, 0.85, Math.PI * 2 - 0.85), second, "cloth", "chest");
      add(block(0.02, 0.030, 0.090 * k, 0.142 * k, 1.36, 0, 0.007, 0.06), team, "light", "chest");
      for (const [a, b, L] of [[0.42, Math.PI - 0.06, "R"], [Math.PI + 0.06, Math.PI * 2 - 0.42, "L"]]) { const tail = p => { const h = ease(p.y, 0.62, 1.0); return [["hips", h], ["leg" + L, (1 - h) * 0.72], ["hips", (1 - h) * 0.28]]; };
        add(loft([[0, 1.03, 0, 0.135, 0.178, 2.3], [-0.004, 0.88, 0, 0.158, 0.204, 2.3], [-0.014, 0.66, 0, 0.190, 0.232, 2.3], [-0.024, 0.46, 0, 0.216, 0.252, 2.3]], 16, true, a, b), second, "cloth", null, tail);
        add(loft([[-0.0235, 0.485, 0, 0.215, 0.252, 2.3], [-0.0245, 0.455, 0, 0.220, 0.256, 2.3]], 16, true, a, b), detail, "paint", null, tail); }
    } else if (o.body === "poncho") { // short cloak over the shoulders
      const drape = p => { const out = ease(Math.abs(p.z), 0.16, 0.30), L = p.z < 0 ? "L" : "R"; return [["chest", 1 - out * 0.45], ["arm" + L, out * 0.45]]; };
      add(loft([[0, 1.075, 0, 0.215 * k, 0.330 * k, 2.2], [0, 1.16, 0, 0.206 * k, 0.318 * k, 2.2], [0, 1.30, 0, 0.184 * k, 0.290 * k, 2.2], [0, 1.41, 0, 0.158 * k, 0.246 * k, 2.2], [-0.004, 1.475, 0, 0.120 * k, 0.170 * k], [-0.006, 1.52, 0, 0.090, 0.096]], 28, true), second, "cloth", null, drape);
      add(loft([[0, 1.070, 0, 0.219 * k, 0.334 * k, 2.2], [0, 1.100, 0, 0.217 * k, 0.331 * k, 2.2]], 28, true), detail, "paint", null, drape);
      add(loft([[0, 1.225, 0, 0.199 * k, 0.309 * k, 2.2], [0, 1.255, 0, 0.195 * k, 0.303 * k, 2.2]], 28, true), plate, "cloth", null, drape);
      add(loft([[0.0, 1.480, 0, 0.112, 0.124], [0.004, 1.530, 0, 0.114, 0.118], [0.004, 1.560, 0, 0.092, 0.094]], 20, true), second, "cloth", "neck");
      add(can(0.026, 0.026, 0.014, 12).rotateZ(-Math.PI / 2).translate(0.128 * k, 1.455, 0), team, "light", "chest");
    }
    add(loft([[0, 0.965, 0, 0.130 * k, 0.174 * k, 2.5], [0, 1.010, 0, 0.126 * k, 0.168 * k, 2.5]], 26, true), dark, "rubber", "hips");
    add(block(0.02, 0.05, 0.062, 0.133 * k, 0.988, 0, 0.008), steel, "metal", "hips");
    for (const [x, z, w] of [[0.05, 0.165, 0.09], [-0.06, 0.16, 0.08], [-0.06, -0.16, 0.08], [0.05, -0.165, 0.09], [-0.135, 0.05, 0.05], [-0.135, -0.05, 0.05]]) add(block(w, 0.085, 0.056, x * k, 0.955, z * k, 0.014), second, "cloth", "hips");

    // ---- head: everybody wears a mask, so nobody has a real face
    const hx = 0.018, H = o.head, soft = H === "cap" || H === "wrap" || H === "hood";
    add(loft([[hx + 0.03, 1.575, 0, 0.052, 0.046], [hx + 0.022, 1.61, 0, 0.082, 0.064], [hx + 0.012, 1.67, 0, 0.098, 0.074], [hx, 1.74, 0, 0.100, 0.080], [hx - 0.006, 1.80, 0, 0.082, 0.068], [hx - 0.008, 1.832, 0, 0.040, 0.034]], 20), 0x20262d, "rubber", "head");
    const shell = () => { // a hard helmet
      add(loft([[hx - 0.018, 1.645, 0, 0.104, 0.090, 2.2], [hx - 0.012, 1.705, 0, 0.114, 0.096, 2.2], [hx - 0.012, 1.765, 0, 0.118, 0.097, 2.2], [hx - 0.014, 1.815, 0, 0.100, 0.082, 2.1], [hx - 0.016, 1.852, 0, 0.060, 0.050], [hx - 0.016, 1.864, 0, 0.014, 0.012]], 24, false, 0.62, Math.PI * 2 - 0.62), plate, "plate", "head");
      add(loft([[hx + 0.012, 1.752, 0, 0.111, 0.094, 2.3], [hx + 0.006, 1.800, 0, 0.100, 0.084, 2.2], [hx - 0.006, 1.848, 0, 0.066, 0.056], [hx - 0.012, 1.864, 0, 0.018, 0.016]], 18, true, -0.70, 0.70), plate, "plate", "head");
    };
    const glass = () => { add(loft([[hx + 0.012, 1.682, 0, 0.104, 0.087, 2.4], [hx + 0.014, 1.715, 0, 0.110, 0.092, 2.4], [hx + 0.010, 1.752, 0, 0.108, 0.091, 2.4]], 20, true, -1.02, 1.02), team, "glass", "head"); add(loft([[hx + 0.013, 1.750, 0, 0.113, 0.096, 2.4], [hx + 0.013, 1.760, 0, 0.114, 0.097, 2.4]], 18, true, -0.98, 0.98), dark, "rubber", "head"); };
    const mask = color => add(loft([[hx + 0.032, 1.590, 0, 0.062, 0.050, 2.4], [hx + 0.030, 1.635, 0, 0.082, 0.066, 2.4], [hx + 0.018, 1.682, 0, 0.098, 0.080, 2.4]], 16, true, -1.2, 1.2), color, soft ? "cloth" : "plate", "head");
    const ears = () => { for (const z of [-1, 1]) { add(can(0.034, 0.036, 0.03, 16).rotateX(Math.PI / 2).translate(hx - 0.004, 1.70, z * 0.096), dark, "rubber", "head"); add(can(0.014, 0.014, 0.034, 10).rotateX(Math.PI / 2).translate(hx - 0.004, 1.70, z * 0.098), team, "light", "head"); } };
    const lenses = (size, y) => { for (const z of [-1, 1]) { add(can(size, size * 1.1, 0.036, 16).rotateZ(-Math.PI / 2).rotateY(-z * 0.18).translate(hx + 0.098, y, z * 0.040), dark, "rubber", "head"); add(can(size * 0.82, size * 0.82, 0.008, 16).rotateZ(-Math.PI / 2).rotateY(-z * 0.18).translate(hx + 0.117, y, z * 0.043), team, "light", "head"); } add(loft([[hx - 0.006, y - 0.012, 0, 0.116, 0.096, 2.2], [hx - 0.006, y + 0.012, 0, 0.116, 0.096, 2.2]], 22, true), dark, "rubber", "head"); };
    if (H === "visor") { shell(); glass(); mask(second); ears(); for (const z of [-1, 1]) add(can(0.017, 0.019, 0.022, 12).rotateZ(-Math.PI / 2 + 0.35).rotateY(-z * 0.55).translate(hx + 0.094, 1.612, z * 0.034), dark, "rubber", "head"); }
    else if (H === "goggles") { shell(); mask(cloth); ears(); lenses(0.034, 1.718); add(block(0.05, 0.035, 0.07, hx + 0.085, 1.832, 0, 0.01, -0.5), dark, "metal", "head"); }
    else if (H === "crest") { shell(); glass(); mask(plate); for (let i = 0; i < 5; i++) add(block(0.062, 0.050 - i * 0.004, 0.014, hx + 0.075 - i * 0.045, 1.868 - Math.abs(i - 1.2) * 0.013, 0, 0.005, -0.38 + i * 0.26), detail, "paint", "head"); }
    else if (H === "cap") { // field cap, headset and a scarf over the face
      add(loft([[hx - 0.008, 1.752, 0, 0.112, 0.094, 2.1], [hx - 0.008, 1.800, 0, 0.114, 0.096, 2.1], [hx - 0.010, 1.838, 0, 0.098, 0.084], [hx - 0.012, 1.852, 0, 0.050, 0.044], [hx - 0.012, 1.855, 0, 0.012, 0.010]], 22), second, "cloth", "head");
      add(block(0.105, 0.012, 0.135, hx + 0.128, 1.758, 0, 0.005, -0.16), second, "cloth", "head"); add(block(0.012, 0.030, 0.055, hx + 0.103, 1.800, 0, 0.004), detail, "paint", "head");
      mask(cloth); ears(); add(block(0.022, 0.034, 0.145, hx + 0.090, 1.712, 0, 0.010), team, "glass", "head"); add(rod(0.005, 0.085, hx + 0.050, 1.640, -0.088), dark, "metal", "head"); add(ball(0.012, hx + 0.094, 1.640, -0.084), dark, "rubber", "head");
    } else if (H === "dome") { // round glass helmet on a ring
      add(new T.SphereGeometry(0.128, fine ? 26 : 9, fine ? 18 : 7).scale(1, 1.05, 0.92).translate(hx, 1.722, 0), team, "glass", "head"); add(hoop(0.104, 0.017, 28).rotateX(Math.PI / 2).translate(hx - 0.004, 1.612, 0), plate, "plate", "head");
      add(loft([[hx - 0.030, 1.62, 0, 0.110, 0.108, 2.1], [hx - 0.032, 1.74, 0, 0.108, 0.124, 2.1], [hx - 0.034, 1.83, 0, 0.082, 0.088], [hx - 0.034, 1.868, 0, 0.020, 0.020]], 20, true, 1.25, Math.PI * 2 - 1.25), plate, "plate", "head"); ears();
    } else if (H === "wrap") { // cloth wound round the head, one wide lens
      const wind = (from, to, color, a, b, open) => add(loft([[hx - 0.004, from, 0, a * 0.94, b * 0.94, 2.1], [hx - 0.004, from + (to - from) * 0.25, 0, a, b, 2.1], [hx - 0.004, from + (to - from) * 0.75, 0, a, b, 2.1], [hx - 0.004, to, 0, a * 0.94, b * 0.94, 2.1]], 22, true, open, Math.PI * 2 - open), color, "cloth", "head");
      wind(1.585, 1.635, second, 0.092, 0.078, 0); wind(1.632, 1.688, cloth, 0.106, 0.088, 0); wind(1.684, 1.750, second, 0.110, 0.093, 1.0); wind(1.744, 1.790, second, 0.118, 0.099, 0); wind(1.784, 1.822, cloth, 0.112, 0.094, 0);
      add(loft([[hx - 0.006, 1.812, 0, 0.106, 0.090], [hx - 0.008, 1.842, 0, 0.088, 0.075], [hx - 0.010, 1.864, 0, 0.050, 0.044], [hx - 0.010, 1.870, 0, 0.012, 0.010]], 20), second, "cloth", "head");
      add(block(0.030, 0.052, 0.150, hx + 0.092, 1.712, 0, 0.014), dark, "rubber", "head"); add(block(0.010, 0.034, 0.128, hx + 0.107, 1.712, 0, 0.004), team, "light", "head");
    } else if (H === "hood") { // cloth hood over a smooth faceplate
      add(loft([[-0.020, 1.490, 0, 0.132, 0.150], [-0.030, 1.560, 0, 0.128, 0.122], [-0.024, 1.660, 0, 0.128, 0.110, 2.2], [-0.020, 1.750, 0, 0.132, 0.112, 2.2], [-0.024, 1.820, 0, 0.120, 0.102], [-0.030, 1.868, 0, 0.082, 0.070], [-0.034, 1.884, 0, 0.022, 0.020]], 24, true, 0.92, Math.PI * 2 - 0.92), second, "cloth", null, p => { const a = ease(p.y, 1.50, 1.62); return [["chest", 1 - a], ["head", a]]; });
      add(loft([[-0.006, 1.778, 0, 0.140, 0.112, 2.2], [-0.014, 1.826, 0, 0.124, 0.102], [-0.026, 1.870, 0, 0.084, 0.071], [-0.034, 1.885, 0, 0.022, 0.020]], 18, true, -0.96, 0.96), second, "cloth", "head"); mask(plate); add(block(0.016, 0.020, 0.150, hx + 0.098, 1.722, 0, 0.006), team, "light", "head");
    } else { // plate: an angular faceplate with a chin guard
      shell(); add(block(0.050, 0.120, 0.150, hx + 0.082, 1.715, 0, 0.022, 0.10), plate, "plate", "head"); add(block(0.052, 0.050, 0.105, hx + 0.078, 1.625, 0, 0.018, -0.25), second, "plate", "head"); for (const z of [-1, 1]) add(block(0.012, 0.014, 0.052, hx + 0.107, 1.728, z * 0.037, 0.004, 0.10, 0, z * 0.32), team, "light", "head"); ears();
    }

    // ---- what they carry on their back
    const B = o.back, off = o.body === "jacket" ? -0.02 : o.body === "poncho" ? -0.045 : 0, cape = p => { const a = ease(p.y, 1.02, 1.34); return [["tail", a], ["tail2", 1 - a]]; };
    if (B === "pack") { add(block(0.125, 0.33, 0.27, -0.215 + off, 1.30, 0, 0.035), second, "cloth", "chest"); add(block(0.03, 0.17, 0.20, -0.285 + off, 1.25, 0, 0.012), cloth, "cloth", "chest"); add(block(0.012, 0.025, 0.16, -0.302 + off, 1.36, 0, 0.004), team, "light", "chest"); for (const z of [-0.155, 0.155]) add(block(0.09, 0.14, 0.05, -0.215 + off, 1.22, z, 0.015), cloth, "cloth", "chest"); }
    else if (B === "fins") for (const z of [-1, 1]) { const fin = (l, y, tilt, yaw) => add(block(l, 0.016, 0.085, -l / 2, 0, 0, 0.007, 0).rotateZ(tilt).rotateY(z * yaw).translate(-0.14 + off, y, z * 0.085), detail, "paint", "chest"); fin(0.40, 1.42, -0.62, 0.42); fin(0.31, 1.34, -0.32, 0.50); fin(0.22, 1.27, -0.04, 0.55); add(can(0.030, 0.038, 0.16, 12).rotateZ(0.35).translate(-0.185 + off, 1.33, z * 0.075), steel, "metal", "chest"); }
    else if (B === "tanks") for (const z of [-0.068, 0.068]) { add(new T.CapsuleGeometry(0.056, 0.20, fine ? 5 : 2, fine ? 14 : 6).translate(-0.205 + off, 1.29, z), plate, "metal", "chest"); add(hoop(0.058, 0.007, 16).rotateX(Math.PI / 2).translate(-0.205 + off, 1.34, z), team, "light", "chest"); add(can(0.016, 0.02, 0.05, 10).translate(-0.205 + off, 1.47, z), steel, "metal", "chest"); add(block(0.03, 0.05, 0.16, -0.17 + off, 1.24, 0, 0.01), dark, "rubber", "chest"); }
    else if (B === "shield") { add(can(0.25, 0.25, 0.030, 6).rotateX(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 1.22, 0.90).translate(-0.215 + off, 1.25, 0), plate, "plate", "chest"); add(can(0.19, 0.19, 0.040, 6).rotateX(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 1.22, 0.90).translate(-0.215 + off, 1.25, 0), second, "plate", "chest"); add(new T.TorusGeometry(0.150, 0.009, 6, 6).rotateY(Math.PI / 2).rotateX(Math.PI / 6).scale(1, 1.22, 0.90).translate(-0.237 + off, 1.25, 0), team, "light", "chest"); }
    else if (B === "roll") { add(can(0.072, 0.072, 0.36, 14).rotateX(Math.PI / 2).translate(-0.205 + off, 1.13, 0), second, "cloth", "spine"); for (const z of [-0.11, 0.11]) add(hoop(0.074, 0.010, 16).translate(-0.205 + off, 1.13, z), dark, "rubber", "spine"); add(block(0.10, 0.18, 0.20, -0.195 + off, 1.32, 0, 0.03), cloth, "cloth", "chest"); add(block(0.012, 0.05, 0.05, -0.250 + off, 1.34, 0, 0.005), team, "light", "chest"); }
    else if (B === "dish") { add(block(0.105, 0.27, 0.23, -0.205 + off, 1.29, 0, 0.03), second, "cloth", "chest"); add(can(0.004, 0.007, 0.58, 6).rotateZ(0.10).translate(-0.235 + off, 1.70, 0.095), dark, "metal", "chest"); add(ball(0.016, -0.264 + off, 1.99, 0.095), team, "light", "chest"); add(new T.SphereGeometry(0.12, fine ? 20 : 8, fine ? 7 : 3, 0, Math.PI * 2, 0, 0.95).rotateX(Math.PI).rotateZ(-0.75).translate(-0.165 + off, 1.57, -0.12), plate, "plate", "chest"); add(ball(0.013, -0.165 + off, 1.572, -0.12), team, "light", "chest"); }
    else { add(loft([[0.006, 1.475, 0, 0.098, 0.104], [0.012, 1.515, 0, 0.110, 0.116], [0.01, 1.555, 0, 0.088, 0.092], [0.008, 1.565, 0, 0.066, 0.068]], 22, true), detail, "cloth", "neck"); for (const [z, l] of [[-0.05, 0.62], [0.045, 0.50]]) add(loft([[-0.115 + off, 1.50, z, 0.012, 0.042, 3], [-0.150 + off, 1.36, z, 0.010, 0.050, 3], [-0.165 + off, 1.50 - l * 0.6, z, 0.008, 0.052, 3], [-0.170 + off, 1.50 - l, z, 0.006, 0.046, 3]], 10), detail, "cloth", null, cape); }
    return done();
  }

  // ---- weapons, by kind. Our own shapes. The barrel lies along +x, and 0 is above the grip.
  const GUNS = { classic: "pistol", shorty: "pistol", frenzy: "pistol", ghost: "pistol", sheriff: "pistol", bandit: "pistol", stinger: "smg", spectre: "smg", bucky: "shotgun", judge: "shotgun", bulldog: "rifle", guardian: "rifle", phantom: "rifle", vandal: "rifle", marshal: "sniper", outlaw: "sniper", operator: "sniper", ares: "heavy", odin: "heavy" };
  const HOLD = { // where the hands go, how high it sits, and where the shot leaves
    pistol: { grip: [-0.045, -0.060, 0.004], front: [-0.030, -0.070, -0.030], muzzle: 0.19, out: 0.12 }, smg: { grip: [-0.075, -0.075, 0], front: [0.150, -0.040, -0.004], muzzle: 0.37, out: 0 }, shotgun: { grip: [-0.095, -0.065, 0], front: [0.205, -0.045, -0.004], muzzle: 0.53, out: 0 },
    rifle: { grip: [-0.075, -0.075, 0], front: [0.215, -0.030, -0.004], muzzle: 0.56, out: 0 }, sniper: { grip: [-0.085, -0.075, 0], front: [0.230, -0.035, -0.004], muzzle: 0.86, out: 0 }, heavy: { grip: [-0.085, -0.080, 0], front: [0.190, -0.075, -0.004], muzzle: 0.62, out: -0.02 } };
  function buildGun(type, team, fine) {
    const { add, block, rod, done, dark, rubber, steel } = maker(team, [], fine), g = (shape, color, kind) => add(shape, color, kind, "gun"), body = 0x23282e, light = 0x30373f;
    const grip = (x = -0.070, y = -0.068) => { g(block(0.034, 0.092, 0.028, x, y, 0, 0.010, -0.32), rubber, "rubber"); g(block(0.056, 0.007, 0.010, x + 0.05, y + 0.018, 0, 0.003), steel, "metal"); };
    const stock = (from, to, y = -0.008) => { g(rod(0.014, Math.abs(to - from) * 0.55, from - (from - to) * 0.25, 0.006, 0), steel, "metal"); g(block(Math.abs(to - from) * 0.55, 0.078, 0.032, to + (from - to) * 0.27, y, 0, 0.012), 0x2a3037, "plate"); g(block(0.018, 0.104, 0.036, to, y - 0.006, 0, 0.007), rubber, "rubber"); };
    const sight = (x, big = 1) => { g(block(0.090 * big, 0.012, 0.026, x, 0.063, 0, 0.003), dark, "metal"); g(rod(0.021 * big ** 0.4, 0.085 * big, x, 0.092, 0, 0.021 * big ** 0.4, 14), body, "plate"); g(rod(0.017, 0.004, x + 0.044 * big, 0.092, 0, 0.017, 14), team, "light"); if (big > 1) for (const e of [-1, 1]) g(rod(0.029, 0.05, x + e * 0.052 * big, 0.092, 0, 0.029, 14), body, "plate"); };
    if (type === "pistol") {
      g(block(0.195, 0.040, 0.030, 0.045, 0.012, 0, 0.007), body, "plate"); g(block(0.200, 0.022, 0.032, 0.045, 0.030, 0, 0.005), steel, "metal"); g(rod(0.008, 0.03, 0.155, 0.020, 0), dark, "metal"); grip(-0.030, -0.052); g(block(0.030, 0.012, 0.032, -0.044, -0.098, 0, 0.004), team, "paint"); g(block(0.008, 0.010, 0.008, 0.130, 0.046, 0, 0.002), team, "light");
    } else if (type === "smg") {
      g(block(0.27, 0.070, 0.038, 0.02, 0.004, 0, 0.010), body, "plate"); g(rod(0.016, 0.16, 0.225, 0.012, 0), light, "plate"); g(rod(0.011, 0.07, 0.335, 0.012, 0), dark, "metal"); g(block(0.032, 0.175, 0.022, 0.050, -0.105, 0, 0.006, 0.05), dark, "plate"); g(block(0.036, 0.018, 0.026, 0.054, -0.188, 0, 0.004, 0.05), team, "paint"); grip(); stock(-0.12, -0.25); g(block(0.026, 0.058, 0.024, 0.170, -0.044, 0, 0.008), rubber, "rubber"); sight(0.0, 0.7);
    } else if (type === "shotgun") {
      g(block(0.23, 0.060, 0.036, 0.0, 0.0, 0, 0.010), body, "plate"); g(rod(0.015, 0.40, 0.310, 0.018, 0), steel, "metal"); g(rod(0.014, 0.34, 0.280, -0.016, 0), dark, "metal"); g(rod(0.030, 0.14, 0.215, -0.012, 0, 0.030, 10), light, "plate"); for (let i = 0; i < 4; i++) g(rod(0.031, 0.008, 0.170 + i * 0.030, -0.012, 0, 0.031, 10), dark, "rubber"); g(block(0.24, 0.070, 0.034, -0.215, -0.030, 0, 0.014, 0.14), 0x5b4030, "plate"); g(block(0.018, 0.100, 0.036, -0.330, -0.048, 0, 0.007), rubber, "rubber"); for (let i = 0; i < 4; i++) g(rod(0.009, 0.045, -0.02 + i * 0.022 - 0.02, 0.004, 0.026), i % 2 ? team : 0xb8683a, "paint");
    } else if (type === "sniper") {
      g(block(0.34, 0.058, 0.036, 0.0, 0.0, 0, 0.010), body, "plate"); g(block(0.26, 0.044, 0.040, 0.250, 0.000, 0, 0.012), light, "plate"); g(rod(0.012, 0.42, 0.560, 0.014, 0), steel, "metal"); g(rod(0.021, 0.080, 0.810, 0.014, 0, 0.021), dark, "metal"); g(block(0.060, 0.095, 0.026, 0.040, -0.070, 0, 0.007), dark, "plate"); grip(-0.085); stock(-0.17, -0.37, -0.012); g(block(0.12, 0.030, 0.030, -0.265, 0.040, 0, 0.010), light, "plate"); sight(0.0, 1.9); g(rod(0.006, 0.05, -0.09, 0.020, 0.036).rotateY(0.0), steel, "metal"); for (const z of [-1, 1]) g(rod(0.005, 0.17, 0.300, -0.030, z * 0.022), steel, "metal"); g(block(0.14, 0.012, 0.043, 0.260, 0.020, 0, 0.003), team, "paint");
    } else if (type === "heavy") {
      g(block(0.33, 0.090, 0.052, 0.010, 0.000, 0, 0.012), body, "plate"); g(rod(0.024, 0.30, 0.330, 0.016, 0, 0.024, 12), light, "plate"); for (let i = 0; i < 6; i++) g(rod(0.027, 0.010, 0.215 + i * 0.044, 0.016, 0, 0.027, 12), dark, "metal"); g(rod(0.013, 0.12, 0.530, 0.016, 0), steel, "metal"); g(rod(0.022, 0.05, 0.595, 0.016, 0, 0.026), dark, "metal"); g(block(0.110, 0.120, 0.095, 0.070, -0.105, 0, 0.018), 0x39403a, "plate"); g(block(0.112, 0.014, 0.097, 0.070, -0.060, 0, 0.004), team, "paint"); grip(-0.085, -0.080); stock(-0.16, -0.33); g(block(0.12, 0.020, 0.018, 0.02, 0.080, 0, 0.006), steel, "metal"); g(block(0.030, 0.075, 0.030, 0.215, -0.055, 0, 0.008), rubber, "rubber");
    } else {
      g(block(0.25, 0.062, 0.034, 0.0, 0.0, 0, 0.008), body, "plate"); g(block(0.21, 0.032, 0.030, -0.005, 0.042, 0, 0.006), steel, "metal"); g(block(0.22, 0.050, 0.040, 0.225, 0.008, 0, 0.012), light, "plate"); for (let i = 0; i < 5; i++) g(block(0.018, 0.010, 0.043, 0.145 + i * 0.038, 0.012, 0, 0.002), dark, "rubber");
      g(rod(0.0105, 0.20, 0.42, 0.014, 0), steel, "metal"); g(rod(0.017, 0.058, 0.525, 0.014, 0, 0.015), dark, "metal"); g(block(0.022, 0.034, 0.008, 0.33, 0.046, 0, 0.003), dark, "metal"); g(block(0.036, 0.125, 0.024, 0.055, -0.088, 0, 0.007, 0.22), dark, "plate"); g(block(0.040, 0.020, 0.028, 0.068, -0.148, 0, 0.005, 0.22), team, "paint"); grip(); stock(-0.12, -0.335); sight(0); g(block(0.12, 0.012, 0.037, 0.225, 0.026, 0, 0.003), team, "paint"); g(block(0.030, 0.060, 0.026, 0.255, -0.044, 0, 0.009, -0.15), rubber, "rubber");
    }
    const shape = done();
    shape.deleteAttribute("skinIndex"); shape.deleteAttribute("skinWeight");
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

  const shapes = new Map(), kept = (key, make) => { if (!shapes.has(key)) shapes.set(key, make()); return shapes.get(key); };
  /* who: { agent, role, name, gun }. A figure starts in its light version; detail(f, true) swaps in the fine one. */
  function create(who, color) {
    const wear = outfit(who.agent, who.role, who.name);
    const bones = BONES.map(() => new T.Bone()), b = Object.fromEntries(BONES.map((d, i) => [d[0], bones[i]]));
    BONES.forEach(([name, parent], i) => { bones[i].position.copy(rest[name]); if (parent) { bones[i].position.sub(rest[parent]); b[parent].add(bones[i]); } });
    const mesh = new T.SkinnedMesh(kept(`${wear.key} ${color} 0`, () => build(wear, color, 0)), material()), root = new T.Group();
    mesh.material.userData.edge.value.set(color);
    mesh.add(b.hips);
    mesh.updateMatrixWorld(true);
    mesh.bind(new T.Skeleton(bones));
    const gun = new T.Mesh(mesh.geometry, mesh.material); // held by the hand bones
    b.gun.add(gun);
    gun.castShadow = gun.receiveShadow = true;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);
    const f = { root, mesh, gun, b, wear, color, fine: false, holds: "", phase: Math.random() * 6, speed: 0, aim: 0, run: 0, lean: 0, breath: Math.random() * 6, turn: 0, scale: wear.size === 2 ? 1.05 : 1 };
    hold(f, who.gun);
    pose(f, 0, {});
    return f;
  }

  function hold(f, name) { // puts a weapon in the hands
    const type = GUNS[name] || (name ? "rifle" : "pistol");
    if (f.holds === type) return;
    f.holds = type; f.grip = HOLD[type];
    f.gun.geometry = kept(`${type} ${f.color} ${+f.fine}`, () => buildGun(type, f.color, +f.fine));
  }
  function detail(f, fine) {
    if (f.fine === fine) return;
    f.fine = fine;
    f.mesh.geometry = kept(`${f.wear.key} ${f.color} ${+fine}`, () => build(f.wear, f.color, +fine));
    f.gun.geometry = kept(`${f.holds} ${f.color} ${+fine}`, () => buildGun(f.holds, f.color, +fine));
  }
  function casts(f, on) { f.mesh.castShadow = f.gun.castShadow = on; }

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
  const hand = V();
  /* s: speed in metres a second, aim 0 to 1, shot / cast / dead = seconds since (or undefined),
     push = which way the hit came from, in the figure's own directions, force = how hard it hits, seed = makes every
     fall its own, ground = answers how high the floor is and how far the walls are */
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
    b.gun.position.set(mix(0.235, 0.315 + f.grip.out, ready) - kick * 0.045, mix(-0.045, 0.165, ready) + bob + calmly * 0.004, mix(0.03, 0.085, ready) + Math.sin(p) * 0.018 * going);
    e1.set(mix(0.25, 0, ready), mix(0.62, 0, ready), mix(-0.50, 0.05 + run * 0.24, ready) + kick * 0.10);
    b.gun.quaternion.setFromEuler(e1);
    m1.compose(b.gun.position, b.gun.quaternion, V(1, 1, 1));
    arm(f, "R", hand.set(...f.grip.grip).applyMatrix4(m1), 1);
    hand.set(...f.grip.front).applyMatrix4(m1);
    if (throws) hand.lerp(v1.set(0.44, 0.30 + throws * 0.12, -0.24), throws);
    arm(f, "L", hand.clone(), -1);
    b.handL.rotation.set(0, 0, 0.5); b.handR.rotation.set(0, 0, 0.55);
    b.tail.rotation.set(Math.sin(f.breath * 2.3) * 0.05, 0, -0.06 - run * 0.95 + Math.sin(p * 2 + 1) * 0.07 * going); b.tail2.rotation.set(Math.sin(f.breath * 2.9 + 1) * 0.08, 0, -run * 0.32 + Math.sin(p * 2) * 0.14 * going + Math.sin(f.breath * 1.9) * 0.04);
    b.orbit.rotation.set(Math.sin(f.breath) * 0.08, f.breath * 0.9, 0);

    if (dead === undefined) f.rag = null; else if (dead < GONE[1] || f.rag) fall(f, s); // from the shot on, physics moves the body
    f.mesh.material.userData.gone.value = dead > GONE[0] ? limit((dead - GONE[0]) / (GONE[1] - GONE[0])) * 1.05 : 0;
    f.mesh.visible = !(dead > GONE[1]);
  }

  // ---- falling: ragdoll.js moves the points, and the bones follow them
  const GONE = [3.0, 4.3]; // when a body starts to vanish, and when it is gone
  const DEPTH = { pack: 0.27, fins: 0.21, tanks: 0.24, shield: 0.25, roll: 0.25, dish: 0.28, scarf: 0.18 }, NOWHERE = { way: Math.PI, force: 0.7 };
  const inv = new T.Matrix4(), qH = new T.Quaternion(), qS = new T.Quaternion(), qC = new T.Quaternion(), qA = new T.Quaternion(), qB = new T.Quaternion(), qT = new T.Quaternion(), UP = V(0, 1, 0), toe = V(0.17, -0.06, 0).normalize();
  function limp(f, s) { // takes over from the pose at the moment of the shot
    f.mesh.updateWorldMatrix(true, true); inv.copy(f.mesh.matrixWorld).invert();
    const ends = [-0.05 - (f.grip.muzzle > 0.3 ? 0.24 : 0), f.grip.muzzle], at = [];
    for (const [name, bone, x, y, z] of Ragdoll.POINTS) { v1.set(x, y, z).sub(rest[bone]); if (bone === "gun") v1.set(ends[name === "gunF" ? 1 : 0], 0, 0); at.push(...f.b[bone].localToWorld(v1).applyMatrix4(inv).toArray()); }
    const hit = s.push === undefined ? NOWHERE : { way: s.push + Math.PI, force: s.force || 2.4 }, turn = f.b.gun.getWorldQuaternion(new T.Quaternion()).premultiply(f.mesh.getWorldQuaternion(q1).invert());
    f.rag = Ragdoll.start(at, { ...hit, seed: s.seed || 1, speed: Math.min(2.4, f.speed * 0.45), depth: DEPTH[f.wear.back], gun: ends[1] - ends[0], turn }, s.ground || (() => [0, 9]));
    f.rag.back = -ends[0];
  }
  const face = (out, up, right) => { // a turn from two directions: up, and roughly right
    v1.copy(up).normalize(); v2.copy(right).addScaledVector(v1, -right.dot(v1)).normalize(); v3.crossVectors(v1, v2);
    return out.setFromRotationMatrix(m1.makeBasis(v3, v1, v2));
  };
  const swing = (out, from, dir, way) => out.setFromUnitVectors(v1.copy(from).applyQuaternion(way), v2.copy(dir).normalize()).multiply(way); // turns a bone the shortest way
  function fall(f, s) {
    if (!f.rag) limp(f, s);
    if (!f.rag.seek(s.dead)) { const back = f.rag.back; f.rag = f.rag.again(); f.rag.back = back; f.rag.seek(s.dead); } // somebody went back in time
    const b = f.b, q = f.rag.points, at_ = n => V().fromArray(q, Ragdoll.P[n] * 3), way = (a, c) => at_(c).sub(at_(a)), hips = at_("hipL").add(at_("hipR")).multiplyScalar(0.5), top = at_("shL").add(at_("shR")).multiplyScalar(0.5);
    const up = top.clone().sub(hips);
    face(qH, up, way("hipL", "hipR")); face(qC, up, way("shL", "shR")); qS.copy(qH).slerp(qC, 0.5);
    b.hips.position.copy(hips).add(v1.set(0, 0.03, 0).applyQuaternion(qH)); b.hips.quaternion.copy(qH);
    b.spine.quaternion.copy(qH).invert().multiply(qS); b.chest.quaternion.copy(qS).invert().multiply(qC);
    const chest = b.hips.position.clone().add(v1.copy(b.spine.position).applyQuaternion(qH)).add(v1.copy(b.chest.position).applyQuaternion(qS));
    swing(qA, UP, at_("head").sub(chest).sub(v1.set(0, 0.24, 0).applyQuaternion(qC)), qC); // the neck and the head share the turn
    b.neck.quaternion.identity().slerp(q1.copy(qC).invert().multiply(qA), 0.5); b.head.quaternion.copy(b.neck.quaternion); b.head.position.y = 0.05;
    for (const L of ["L", "R"]) {
      swing(qA, down, way("sh" + L, "el" + L), qC); b["arm" + L].quaternion.copy(qC).invert().multiply(qA);
      swing(qB, down, way("el" + L, "ha" + L), qA); b["fore" + L].quaternion.copy(qA).invert().multiply(qB);
      b["hand" + L].rotation.set(0, 0, 0.25);
      swing(qA, down, way("hip" + L, "kn" + L), qH); b["leg" + L].quaternion.copy(qH).invert().multiply(qA);
      swing(qB, down, way("kn" + L, "ft" + L), qA); b["shin" + L].quaternion.copy(qA).invert().multiply(qB);
      swing(qT, toe, way("ft" + L, "to" + L), qB); b["foot" + L].quaternion.copy(qB).invert().multiply(qT);
    }
    qC.invert();
    b.gun.position.copy(at_("gunB")).add(v1.set(f.rag.back, 0, 0).applyQuaternion(f.rag.gunTurn)).sub(chest).applyQuaternion(qC); b.gun.quaternion.copy(qC).multiply(f.rag.gunTurn);
    b.tail.rotation.set(0, 0, 0); b.tail2.rotation.set(0, 0, 0);
  }
  const muzzle = (f, out) => f.b.gun.localToWorld(out.set(f.grip.muzzle, 0.014, 0));
  function dispose(f) { f.mesh.material.dispose(); f.mesh.skeleton.dispose(); f.root.removeFromParent(); }
  return { create, pose, dispose, muzzle, hold, detail, casts, outfit, OUTFITS, clock: clock_, DEAD: GONE[1] };
})();
