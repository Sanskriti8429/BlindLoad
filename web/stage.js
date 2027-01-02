"use strict";
/* Turns one recorded round into what everybody is doing at any moment, so the
   round can be played, slowed down and dragged back and forth. */
const COLOR = { attacker: 0xff7446, defender: 0x35d6a4 };
const side = p => p.side.startsWith("att") ? "attacker" : "defender";
const HOLDABLE = new Set("classic shorty frenzy ghost sheriff bandit stinger spectre bucky judge bulldog guardian phantom vandal marshal outlaw operator ares odin".split(" "));
const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

function onPath(path, time) {
  let a = 0, b = path.length;
  while (a < b) { const m = (a + b) >> 1; if (path[m][0] > time) b = m; else a = m + 1; }
  if (a === 0) return [path[0][1], path[0][2], path[0][3]];
  const p = path[a - 1], q = path[a];
  if (!q || q[0] === p[0]) return [p[1], p[2], p[3]];
  const f = (time - p[0]) / (q[0] - p[0]);
  return [p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f, p[3] + (q[3] - p[3]) * f];
}
// Rounds off corners by averaging a short stretch of the walk
function smoothPath(p, time) {
  const end = p.died ?? Infinity;
  const now = onPath(p.path, Math.max(0, Math.min(end, time)));
  let x = 0, y = 0, n = 0;
  for (const d of [-0.32, -0.16, 0, 0.16, 0.32]) { const q = onPath(p.path, Math.max(0, Math.min(end, time + d))); if (Math.hypot(q[0] - now[0], q[1] - now[1]) < 330) { x += q[0]; y += q[1]; n++; } } // never blurs a teleport into a walk
  return [x / n, y / n, now[2]];
}
const angle = (dx, dy) => Math.atan2(dx, dy); // from game directions to the way a figure faces

// How hard a hit throws the body, in metres a second: our own choice, only for the picture
const FORCE = { operator: 4.2, marshal: 3.3, outlaw: 3.6, judge: 3.6, bucky: 3.8, shorty: 3.4, sheriff: 2.9, guardian: 2.9, odin: 2.7, ares: 2.4, vandal: 2.6, phantom: 2.4, bulldog: 2.3, spectre: 1.9, stinger: 1.8, classic: 1.6, ghost: 1.8, frenzy: 1.7, bandit: 2.2 };

function stageBook(round) { // the shots, hits and abilities of each player, looked up once
  const book = Object.fromEntries(round.players.map(p => [p.id, { shots: [], hurt: [], casts: [] }]));
  for (const k of round.kills) book[k.killer]?.shots.push(k);
  for (const h of round.hits || []) { if (h.gun) book[h.by]?.shots.push({ t: h.t, gun: h.source, x: h.x, y: h.y, x2: h.x2, y2: h.y2 }); book[h.on]?.hurt.push(h); }
  for (const c of round.casts) book[c.player]?.casts.push(c);
  for (const b of Object.values(book)) b.shots.sort((a, c) => a.t - c.t);
  return book;
}
function stageAt(round, time) {
  const book = round.book ||= stageBook(round);
  return round.players.map(p => {
    const { shots, hurt, casts } = book[p.id];
    const dead = p.died !== null && time >= p.died ? time - p.died : undefined, now = Math.min(time, p.died ?? time);
    const [x, y, z] = smoothPath(p, now), [x0, y0] = smoothPath(p, Math.max(0, now - 0.12)), [x1, y1] = smoothPath(p, now + 0.12);
    const speed = Math.min(6, Math.hypot(x1 - x0, y1 - y0) / 24), out = { id: p.id, x, y, z, dead, down: dead !== undefined, speed: dead === undefined ? speed : 0, way: speed > 0.4 ? angle(x1 - x0, y1 - y0) : null, aim: 0, gun: p.gun, hp: 100 };
    for (const h of hurt) if (h.t <= time && h.health !== null) out.hp = h.health;
    for (const k of shots) if (k.gun && k.t < time + 0.9 && HOLDABLE.has(k.gun)) out.gun = k.gun; // what they fired is what they hold, from just before the shot
    let shot = null;
    for (const k of shots) if (time > k.t - 0.9 && time < k.t + 0.8 && (!shot || Math.abs(k.t - time) < Math.abs(shot.t - time))) shot = k;
    // at the shot itself, both stand exactly where the data says
    const pin = (px, py, gap) => { const w = Math.max(0, Math.min(1, (1.0 - gap) / 0.45)); out.x += (px - out.x) * w; out.y += (py - out.y) * w; };
    if (shot) pin(shot.x, shot.y, Math.abs(time - shot.t));
    if (shot) { out.way = angle(shot.x2 - shot.x, shot.y2 - shot.y); out.aim = 1; if (time >= shot.t) out.shot = time - shot.t; }
    else {
      const used = casts.find(c => time >= c.t - 0.35 && time < c.t + 0.7);
      if (used) { if (used.ax || used.ay) out.way = angle(used.ax, used.ay); if (time >= used.t) out.cast = time - used.t; }
    }
    const end = round.kills.find(q => q.victim === p.id);
    if (end && time > end.t - 1) pin(end.x2, end.y2, Math.max(0, end.t - time));
    if (dead !== undefined) { const k = end; if (k) { out.hit = angle(k.x2 - k.x, k.y2 - k.y); out.way = out.hit + Math.PI; out.force = FORCE[k.gun] || 2.3; out.seed = Math.round(k.t * 100) + Math.round(k.x2) * 7 + Math.round(k.y2) * 13; } }
    return out;
  });
}
// Lights up everything that happened between two moments
function stageEvents(world, round, a, b, slow = 1) {
  if (!world) return;
  for (const c of round.casts) if (c.t > a && c.t <= b) world.spark("cast", c);
  for (const h of round.hits || []) if (h.t > a && h.t <= b) world.spark("hit", h, slow);
  for (const k of round.kills) if (k.t > a && k.t <= b) world.spark("shot", k, slow);
  for (const e of round.events) if (e.kind === "explode" && e.t > a && e.t <= b) { const p = round.events.find(q => q.kind === "plant" && q.x !== null); if (p) world.spark("blast", p); }
}
function stageSpike(world, round, time) {
  const plant = round.events.find(e => e.kind === "plant" && e.x !== null && e.t <= time), over = round.events.some(e => e.kind !== "plant" && e.t <= time);
  world?.spike(plant && !over ? plant : null);
}
// A replay slows right down as the shot lands
const REPLAY = { from: -1.5, to: 2.3, pace: u => u < -0.22 ? 0.85 : u < 0.42 ? 0.20 : 0.62 };
