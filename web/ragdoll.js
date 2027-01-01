"use strict";
/* The physics of a falling body. Eighteen points stand for the joints, the head, the back and the
   weapon. Gravity pulls them, and rules between them keep the bones their length and the joints from
   bending the wrong way. Every fall is worked out in equal small steps from the moment of the shot, so the same
   kill always looks the same, in slow motion too, and you can jump to any moment of it.
   Everything is measured in the figure's own directions: +x is its front, y is up, +z its right. */
const Ragdoll = (() => {
  const STEP = 1 / 120, REST = 3.2, TURNS = 10; // seconds in a step, when the body lies still, how often the rules are applied
  // point: the bone it sits on, its resting place, its radius, and how easily it is moved
  const POINTS = [["hipL", "legL", 0, 0.92, -0.105, 0.125, 0.5], ["hipR", "legR", 0, 0.92, 0.105, 0.125, 0.5], ["shL", "armL", 0, 1.43, -0.2, 0.115, 0.6], ["shR", "armR", 0, 1.43, 0.2, 0.115, 0.6],
    ["head", "head", 0.015, 1.70, 0, 0.13, 1], ["back", "chest", -0.16, 1.28, 0, 0.08, 0.7], ["elL", "foreL", 0, 1.15, -0.2, 0.055, 2], ["elR", "foreR", 0, 1.15, 0.2, 0.055, 2], ["haL", "handL", 0, 0.86, -0.2, 0.045, 3], ["haR", "handR", 0, 0.86, 0.2, 0.045, 3],
    ["knL", "shinL", 0, 0.50, -0.105, 0.075, 1.2], ["knR", "shinR", 0, 0.50, 0.105, 0.075, 1.2], ["ftL", "footL", 0, 0.09, -0.105, 0.075, 1.6], ["ftR", "footR", 0, 0.09, 0.105, 0.075, 1.6], ["toL", "footL", 0.17, 0.03, -0.105, 0.03, 4], ["toR", "footR", 0.17, 0.03, 0.105, 0.03, 4],
    ["gunB", "gun", 0, 0, 0, 0.034, 1.5], ["gunF", "gun", 0, 0, 0, 0.034, 1.5]];
  const N = POINTS.length, P = Object.fromEntries(POINTS.map((p, i) => [p[0], i])), GUN = P.gunB;
  // rules: two points, the shortest and the longest they may be apart, and how firmly
  const LINKS = [["hipL", "hipR", 0.21, 0.21, 1], ["shL", "shR", 0.40, 0.40, 1], ["back", "shL", 0.297, 0.297, 1], ["back", "shR", 0.297, 0.297, 1], ["back", "hipL", 0.35, 0.45, 0.9], ["back", "hipR", 0.35, 0.45, 0.9],
    ["shL", "hipL", 0.45, 0.53, 0.9], ["shR", "hipR", 0.45, 0.53, 0.9], ["shL", "hipR", 0.545, 0.61, 0.9], ["shR", "hipL", 0.545, 0.61, 0.9],
    ["head", "shL", 0.31, 0.345, 0.9], ["head", "shR", 0.31, 0.345, 0.9], ["head", "back", 0.39, 0.52, 0.7], ["head", "hipL", 0.62, 9, 0.6], ["head", "hipR", 0.62, 9, 0.6]];
  for (const S of ["L", "R"]) LINKS.push(["sh" + S, "el" + S, 0.28, 0.28, 1], ["el" + S, "ha" + S, 0.29, 0.29, 1], ["sh" + S, "ha" + S, 0.20, 9, 0.6], ["hip" + S, "kn" + S, 0.42, 0.42, 1], ["kn" + S, "ft" + S, 0.41, 0.41, 1], ["hip" + S, "ft" + S, 0.30, 9, 0.6],
    ["ft" + S, "to" + S, 0.18, 0.18, 1], ["kn" + S, "to" + S, 0.41, 0.565, 0.8], ["sh" + S, "kn" + S, 0.42, 9, 0.5], ["back", "ha" + S, 0.20, 9, 0.5], ["back", "el" + S, 0.22, 9, 0.4], ["hip" + S, "ha" + S, 0.17, 9, 0.4]);
  LINKS.push(["knL", "knR", 0.15, 0.75, 0.6], ["ftL", "ftR", 0.15, 9, 0.5], ["haL", "haR", 0.09, 9, 0.5]);
  const RULES = LINKS.map(([a, b, lo, hi, k]) => [P[a], P[b], lo, hi, k]);
  const seeded = seed => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  /* at: every point's place at the moment of the shot. how: { way, force, seed, speed, depth, gun: length of the weapon }
     ground(x, y, z) answers [height of the floor, distance to the nearest wall] */
  function start(at, how, ground) {
    const now = Float64Array.from(at), old = Float64Array.from(at), was = Float64Array.from(at), ease = POINTS.map(p => p[6]), round = POINTS.map(p => p[5]), rnd = seeded(how.seed | 0);
    round[P.back] = Math.max(0.03, how.depth - 0.16);
    const floor = new Float64Array(N), near = new Float64Array(N), seen = (i, x, y, z) => { const g = ground(x, y, z); floor[i] = g[0]; near[i] = g[1]; };
    for (let i = 0; i < N; i++) seen(i, now[i * 3], now[i * 3 + 1], now[i * 3 + 2]);
    // where the shot lands decides how the body moves: chest, head, stomach or shoulder
    const kind = rnd(), side = rnd() < 0.5 ? -1 : 1, v = how.force, hx = Math.cos(how.way), hz = -Math.sin(how.way);
    const shove = (name, k, up = 0) => { const i = P[name] * 3; old[i] -= hx * v * k * STEP; old[i + 1] -= up * STEP; old[i + 2] -= hz * v * k * STEP; };
    const near1 = side < 0 ? "L" : "R", other = side < 0 ? "R" : "L";
    if (kind < 0.42) { shove("shL", 1, 0.3); shove("shR", 1, 0.3); shove("back", 0.9, 0.3); shove("head", 0.7); shove("hipL", 0.35); shove("hipR", 0.35); }
    else if (kind < 0.64) { shove("head", 1.7, 0.4); shove("shL", 0.75, 0.2); shove("shR", 0.75, 0.2); shove("back", 0.6); shove("hipL", 0.2); shove("hipR", 0.2); }
    else if (kind < 0.80) { shove("hipL", 0.9); shove("hipR", 0.9); shove("back", 0.45); shove("shL", 0.1); shove("shR", 0.1); shove("head", -0.3); }
    else { shove("sh" + near1, 1.7, 0.4); shove("sh" + other, 0.1); shove("el" + near1, 1.4); shove("back", 0.7); shove("head", 0.8); shove("hip" + near1, 0.5); shove("hip" + other, 0.2); }
    for (let i = 0; i < N; i++) old[i * 3] -= how.speed * STEP; // whoever was running keeps going
    const span = (a, b) => Math.hypot(now[a * 3] - now[b * 3], now[a * 3 + 1] - now[b * 3 + 1], now[a * 3 + 2] - now[b * 3 + 2]);
    // for a moment the muscles still hold; one leg gives way before the other
    const holds = [["hip" + near1, "ft" + near1, 0.10 + rnd() * 0.08], ["hip" + other, "ft" + other, 0.24 + rnd() * 0.14], ["shL", "haL", 0.16], ["shR", "haR", 0.2]].map(([a, b, t]) => [P[a], P[b], span(P[a], P[b]), t]);
    const grip = 0.06 + rnd() * 0.16, held = [[P.haR, GUN, span(P.haR, GUN)], [P.haR, GUN + 1, span(P.haR, GUN + 1)]];
    const rag = { t: 0, points: new Float64Array(at), turn: how.turn.clone(), turned: how.turn.clone(), gunTurn: how.turn.clone(), land: null, seek, again: () => start(at, how, ground) };

    function pull(a, b, lo, hi, k) {
      const i = a * 3, j = b * 3, x = now[j] - now[i], y = now[j + 1] - now[i + 1], z = now[j + 2] - now[i + 2], d = Math.sqrt(x * x + y * y + z * z) || 1e-6, want = d < lo ? lo : d > hi ? hi : 0;
      if (!want) return;
      const e = (d - want) / d * k / (ease[a] + ease[b]), p = e * ease[a], q = e * ease[b];
      now[i] += x * p; now[i + 1] += y * p; now[i + 2] += z * p; now[j] -= x * q; now[j + 1] -= y * q; now[j + 2] -= z * q;
    }
    const F = [1, 0, 0];
    function front() { // the way the chest faces: up times right
      const a = P.shL * 3, b = P.shR * 3, c = P.hipL * 3, d = P.hipR * 3, u = [0, 1, 2].map(k => now[a + k] + now[b + k] - now[c + k] - now[d + k]), r = [0, 1, 2].map(k => now[b + k] - now[a + k] + now[d + k] - now[c + k]);
      const x = u[1] * r[2] - u[2] * r[1], y = u[2] * r[0] - u[0] * r[2], z = u[0] * r[1] - u[1] * r[0], l = Math.hypot(x, y, z) || 1;
      F[0] = x / l; F[1] = y / l; F[2] = z / l;
    }
    const along = (a, b) => (now[b * 3] - now[a * 3]) * F[0] + (now[b * 3 + 1] - now[a * 3 + 1]) * F[1] + (now[b * 3 + 2] - now[a * 3 + 2]) * F[2];
    const push = (i, by) => { now[i * 3] += F[0] * by; now[i * 3 + 1] += F[1] * by; now[i * 3 + 2] += F[2] * by; };
    function joints(S) { // knees fold forwards, elbows backwards, and thighs don't go far behind the back
      const hip = P["hip" + S], kn = P["kn" + S], ft = P["ft" + S], to = P["to" + S], sh = P["sh" + S], el = P["el" + S], ha = P["ha" + S];
      let d = (along(hip, kn) + along(ft, kn)) / 2;
      if (d < 0) { push(kn, -d * 0.4); push(hip, d * 0.12); push(ft, d * 0.3); }
      d = along(hip, kn) + 0.15; if (d < 0) { push(kn, -d * 0.4); push(hip, d * 0.15); }
      d = along(ft, to); if (d < 0) push(to, -d * 0.4);
      d = (along(sh, el) + along(ha, el)) / 2 - 0.02; if (d > 0) { push(el, -d * 0.3); push(ha, d * 0.2); }
      d = along(sh, el) + 0.17; if (d < 0) push(el, -d * 0.4);
    }
    function solid(i, last) { // the floor carries the body, and walls stop it
      const k = i * 3, r = round[i];
      let x = now[k], y = now[k + 1], z = now[k + 2], g = ground(x, y, z);
      const shut = q => (q[1] < r && q[1] < near[i] - 1e-4) || (q[0] > y + 0.28 && q[0] > floor[i] + 0.1);
      if (shut(g)) { // slide along the wall if that works, or stay
        const a = ground(x, y, was[k + 2]), b = ground(was[k], y, z);
        if (!shut(a)) { z = was[k + 2]; g = a; } else if (!shut(b)) { x = was[k]; g = b; } else { x = was[k]; z = was[k + 2]; g = ground(x, y, z); }
        now[k] = x; now[k + 2] = z;
        old[k] += (x - old[k]) * 0.5; old[k + 2] += (z - old[k + 2]) * 0.5;
      }
      if (last) { floor[i] = g[0]; near[i] = g[1]; }
      const deep = g[0] + r - y;
      if (deep > 0) {
        const hard = (old[k + 1] - y) / STEP;
        if (!rag.land && rag.t > 0.15 && i < 6 && hard > 0.8) rag.land = { t: rag.t, x, y: g[0], z, hard };
        now[k + 1] = y + Math.min(deep, 0.06);
        const rub = i >= GUN ? 0.10 : 0.16; // rubbing on the floor
        old[k] += (now[k] - old[k]) * rub; old[k + 2] += (now[k + 2] - old[k + 2]) * rub; old[k + 1] = now[k + 1] + Math.min(0, (old[k + 1] - now[k + 1]) * 0.12);
      }
    }
    const x0 = new T.Vector3(), x1 = new T.Vector3(), q = new T.Quaternion(), X = new T.Vector3(1, 0, 0), Z = new T.Vector3();
    function step() {
      was.set(now); rag.turned.copy(rag.turn);
      rag.t += STEP;
      const slow = rag.t > 2.1 ? 0.75 : rag.t > 1.5 ? 0.93 : 0.996;
      for (let k = 0; k < N * 3; k++) { const v = Math.max(-0.12, Math.min(0.12, (now[k] - old[k]) * slow)); old[k] = now[k]; now[k] += v - (k % 3 === 1 ? 9.8 * STEP * STEP : 0); }
      // nobody stays kneeling: a body that folded up tips over to one side
      const high = (now[P.hipL * 3 + 1] + now[P.hipR * 3 + 1] + now[P.shL * 3 + 1] + now[P.shR * 3 + 1]) / 4 - floor[P.hipL];
      if (rag.t > 0.45 && rag.t < 2.2 && high > 0.26) { front(); const by = 7 * side * STEP * STEP * Math.min(1, (high - 0.26) * 6); for (const i of [P.hipL, P.hipR, P.shL, P.shR, P.head]) { now[i * 3] -= F[2] * by * (i > 1 ? 1.4 : 0.7); now[i * 3 + 2] += F[0] * by * (i > 1 ? 1.4 : 0.7); if (Math.abs(F[1]) > 0.8) now[i * 3 + 2] += by; } }
      for (let n = 0; n < TURNS; n++) {
        for (const [a, b, long, until] of holds) { const k = 0.35 * Math.max(0, 1 - rag.t / until); if (k) pull(a, b, long, long, k); }
        for (const [a, b, lo, hi, k] of RULES) pull(a, b, lo, hi, k);
        front(); joints("L"); joints("R");
        pull(GUN, GUN + 1, how.gun, how.gun, 1);
        if (rag.t < grip) for (const [a, b, d] of held) pull(a, b, d, d, 0.6);
        if (n === 4 || n === TURNS - 1) for (let i = 0; i < N; i++) solid(i, n > 4);
      }
      // the weapon turns with its two ends, and tips on its side once it lies down
      x0.copy(X).applyQuaternion(rag.turn); x1.set(now[GUN * 3 + 3] - now[GUN * 3], now[GUN * 3 + 4] - now[GUN * 3 + 1], now[GUN * 3 + 5] - now[GUN * 3 + 2]).normalize();
      rag.turn.premultiply(q.setFromUnitVectors(x0, x1));
      if (now[GUN * 3 + 1] < floor[GUN] + 0.12) { Z.set(0, 0, 1).applyQuaternion(rag.turn); const up = Z.y >= 0 ? 1 : -1, tip = Math.asin(Math.min(1, Math.sqrt(Math.max(0, 1 - Z.y * Z.y)))); Z.crossVectors(Z, x0.set(0, up, 0)); rag.turn.premultiply(q.setFromAxisAngle(x1, Math.sign(Z.dot(x1) || 1) * Math.min(tip, 0.09))); }
      rag.turn.normalize();
    }
    let steps = 0;
    function seek(time) { // moves on to this many seconds after the shot; false if that lies in the past
      const full = Math.min(time, REST) / STEP;
      if (full < steps - 1) return false;
      while (steps < full) { step(); steps++; }
      const f = 1 - (steps - full);
      for (let k = 0; k < N * 3; k++) rag.points[k] = was[k] + (now[k] - was[k]) * f;
      rag.gunTurn.copy(rag.turned).slerp(rag.turn, f);
      return true;
    }
    return rag;
  }
  return { start, POINTS, P };
})();
