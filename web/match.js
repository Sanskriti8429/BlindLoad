"use strict";
const COLOR = { attacker: 0xff7446, defender: 0x35d6a4 };
const side = p => p.side.startsWith("att") ? "attacker" : "defender";
const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
let options, games = [], game = null, info = null, round = null, number = 0, asked = 0;
let t = 0, playing = false, speed = 1, last = 0, instant = true, cut = null, turns = 0, looking = false;

// ---- choosing
function matchTile(...parts) {
  const b = mapTile(...parts);
  b.classList.add("match");
  return b;
}
async function pick() {
  playing = false;
  $("menu").hidden = false;
  const show = () => {
    const word = $("search").value.trim().toLowerCase();
    const found = games.filter(g => (g.teams.map(x => x.name).join(" ") + " " + g.map).toLowerCase().includes(word));
    $("tiles").replaceChildren(...found.slice(0, 48).map(g => matchTile(g.map, g.teams.map(x => `${x.name} ${x.won}`).join(", "), options.thumbs[g.map], () => open(g))));
    if (!found.length) make($("tiles"), "p", "", "No match with that name. Check the spelling, or load more matches.");
  };
  $("search").oninput = show;
  show();
}
async function open(g, n) {
  const res = await fetch("/api/match?" + new URLSearchParams({ game: g.id }));
  if (!res.ok) return;
  game = g;
  info = await res.json();
  $("menu").hidden = true;
  $("versus").hidden = $("deck").hidden = $("feed").hidden = false;
  $("floor-hint").hidden = !world;
  $("who").textContent = `${g.teams[0].name} ${g.teams[0].won}, ${g.teams[1].name} ${g.teams[1].won} on ${title(g.map)}`;
  setGround(info.floor, g.map);
  if (world && info.duels.length >= 30) info.fits = { n: info.duels.filter(d => world.clearLine(...d)).length, of: info.duels.length };
  world?.show({ spots: [], points: [], radius: 500, amount: () => 1 });
  load(n || info.rounds[0].round);
}
async function load(n) {
  const mine = ++asked, res = await fetch("/api/round?" + new URLSearchParams({ game: game.id, round: n }));
  if (mine !== asked || !res.ok) return;
  round = await res.json();
  number = n;
  history.replaceState(null, "", "?" + new URLSearchParams({ game: game.id, round: n }));
  endCut();
  closeSight();
  t = 0;
  playing = false;
  const who = Object.fromEntries(round.players.map(p => [p.id, p]));
  round.who = who;
  round.kills = round.kills.filter(k => who[k.killer] && who[k.victim]);
  world?.actors(round.players.map(p => ({ id: p.id, name: p.name, role: p.role, color: COLOR[side(p)] })));
  $("rounds").replaceChildren(...info.rounds.map(r => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = r.round;
    b.className = r.winner === game.teams[0].id ? "a" : "b";
    b.title = `Won by ${game.teams.find(x => x.id === r.winner)?.name || "nobody"}`;
    b.setAttribute("aria-pressed", r.round === n);
    b.onclick = () => load(r.round);
    return b;
  }));
  $("feed").replaceChildren(...round.kills.map(k => {
    const b = document.createElement("button"), a = who[k.killer], v = who[k.victim];
    b.type = "button";
    make(b, "span", side(a), a.name);
    make(b, "small", "", title(k.gun));
    make(b, "span", side(v), v.name);
    b.title = "Watch this kill again";
    b.onclick = () => { playing = false; t = k.t; replay(k, false); };
    return b;
  }));
  $("seek").max = round.length;
  $("pips").replaceChildren();
  for (const [at, kind] of [...round.kills.map(k => [k.t, ""]), ...round.events.map(e => [e.t, "spike"])])
    make($("pips"), "i", kind).style.left = 100 * at / round.length + "%";
  world?.home();
  draw();
}

// ---- where everyone is at one moment
function at(p, time) {
  const path = p.path;
  let i = path.findIndex(q => q[0] > time);
  if (i < 0) i = path.length;
  if (i === 0) return [path[0][1], path[0][2]];
  const a = path[i - 1], b = path[i];
  if (!b || b[0] === a[0]) return [a[1], a[2]];
  const f = (time - a[0]) / (b[0] - a[0]);
  return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}
const angle = (dx, dy) => Math.atan2(dx, dy); // from game directions to the way a figure faces
function positions(time) {
  return round.players.map(p => {
    const [x, y] = at(p, time), down = p.died !== null && time >= p.died;
    const shot = round.kills.find(k => k.killer === p.id && Math.abs(k.t - time) < 0.9), used = !shot && round.casts.find(c => c.player === p.id && (c.ax || c.ay) && Math.abs(c.t - time) < 0.6);
    return { id: p.id, x, y, down, fresh: down && time - p.died < 2.5, way: shot ? angle(shot.x2 - shot.x, shot.y2 - shot.y) : used ? angle(used.ax, used.ay) : null };
  });
}
function draw() {
  if (!round) return;
  const time = cut ? cut.t : t;
  world?.moveActors(positions(time));
  if (!world) flat(time);
  $("seek").value = t;
  $("now").textContent = mmss(t);
  $("run").textContent = cut ? "Skip" : playing ? "Pause" : t >= round.length ? "Play again" : "Play";
  [...$("feed").children].forEach((b, i) => b.classList.toggle("done", round.kills[i].t <= t));
}

function between(a, b) { // light up what happened since the last draw
  for (const c of round.casts) if (c.t > a && c.t <= b) world?.spark("cast", c, null, 1.4);
  for (const k of round.kills) if (k.t > a && k.t <= b) {
    world?.spark("shot", k, { x: k.x2, y: k.y2 }, cut ? 1.3 : 0.7);
    world?.spark("hit", { x: k.x2, y: k.y2 }, null, cut ? 1.6 : 0.9);
  }
}
function tick(now) {
  const dt = Math.max(0, Math.min(0.25, (now - last) / 1000)); // the first frame can carry an earlier time
  last = now;
  if (cut) {
    const before = cut.t;
    cut.t += dt * 0.55; // slow motion
    between(before, cut.t);
    if (cut.t > cut.kill.t + 1.3) { const go = cut.resume; endCut(); world?.home(); if (go) playing = true; }
    draw();
  } else if (playing) {
    const before = t;
    t = Math.min(round.length, t + dt * speed);
    const kill = instant && round.kills.find(k => k.t > before && k.t <= t);
    if (kill) { t = kill.t; between(before, t); replay(kill, true); } else between(before, t);
    if (t >= round.length) playing = false;
    draw();
  }
  if (playing || cut) requestAnimationFrame(tick); else moving = false;
}
let moving = false;
function run() { if (!moving) { moving = true; last = performance.now(); requestAnimationFrame(tick); } }

function replay(kill, resume) { // the instant replay of one kill
  const a = round.who[kill.killer], v = round.who[kill.victim];
  closeSight();
  playing = false;
  cut = { kill, t: Math.max(0, kill.t - 1.6), resume };
  $("banner").hidden = false;
  $("banner").firstChild.textContent = `${a.name} kills ${v.name}`;
  $("banner").lastChild.textContent = `${title(kill.gun)}, ${kill.metres} metres`;
  document.body.classList.add("cut");
  world?.killCam(kill, { x: kill.x2, y: kill.y2 });
  run();
}
function endCut() {
  cut = null;
  $("banner").hidden = true;
  document.body.classList.remove("cut");
}

// ---- blind spots
function sight(place) {
  if (!round || cut) return;
  if (!place) { closeSight(); return; }
  playing = false;
  looking = true;
  const s = world.blind(place.x, place.y), share = percent(s.hidden, s.seen + s.hidden), box = $("sight");
  const died = info.duels.filter(d => Math.hypot(d[2] - place.x, d[3] - place.y) < 500);
  box.querySelector("h3").textContent = s.spots.length ? `${plural(s.spots.length, "blind spot")} near here` : "No blind spots close by";
  box.querySelector("p").textContent = `From here you can't see ${share}% of the floor within ${s.reach} metres.` +
    (s.spots.length ? ` The closest hiding place is ${s.spots[0].metres} metres away. Red pillars mark where an enemy could wait just out of sight.` : "") +
    (died.length ? ` In this data, players were shot within 5 metres of here ${plural(died.length, "time")}.` : "");
  box.querySelector("small").textContent = "Walls are estimated from where players walked. Boxes and height aren't included." +
    (info.fits ? ` Of ${info.fits.of} real gun kills checked on this map, ${percent(info.fits.n, info.fits.of)}% had a clear line here${info.fits.n < 0.7 * info.fits.of ? ", so treat this as a rough guide" : ""}.` : "");
  box.hidden = false;
  draw();
}
function closeSight() { if (looking) world?.clearBlind(); looking = false; $("sight").hidden = true; }

function flat(time) { // without 3D
  const m = openMap($("canvas"), info.floor, turns);
  if (!m) return;
  positions(time).forEach((p, i) => { if (p.down) return; const [x, y] = m.at(p.x, p.y); m.g.fillStyle = side(round.players[i]) === "attacker" ? "#ff7446" : "#35d6a4"; m.g.beginPath(); m.g.arc(x, y, 7, 0, 7); m.g.fill(); m.g.fillStyle = "#fff"; m.g.font = "13px sans-serif"; m.g.fillText(round.players[i].name, x + 10, y + 4); });
}

async function start() {
  options = await getOptions();
  if (!options) return;
  const answer = await (await fetch("/api/matches")).json();
  games = answer.games;
  if (!answer.tracks) {
    $("problem").textContent = "Your match data was made with an older version, without the players' movement.";
    $("empty").hidden = false;
    $("main").hidden = true;
    return;
  }
  startMap(draw, () => {});
  world?.onFloor(sight);
  $("change").onclick = () => { endCut(); pick(); };
  $("run").onclick = () => { if (cut) { playing = !cut.resume; endCut(); world?.home(); } closeSight(); if (t >= round.length) t = 0; playing = !playing; draw(); run(); };
  $("seek").oninput = () => { endCut(); t = Number($("seek").value); draw(); };
  $("speed").onclick = () => { speed = { 1: 2, 2: 4, 4: 1 }[speed]; $("speed").textContent = speed + "x"; };
  $("instant").onclick = () => { instant = !instant; $("instant").setAttribute("aria-pressed", instant); $("instant").textContent = `Instant replays ${instant ? "on" : "off"}`; };
  $("sight").querySelector("button").onclick = closeSight;
  $("rotate").onclick = () => { if (world) return world.rotate(); turns = (turns + 1) % 4; draw(); };
  document.addEventListener("keydown", e => {
    if (!round || !$("menu").hidden || document.querySelector("dialog[open]") || e.target.closest("input, select, button")) return;
    if (e.key === " ") { e.preventDefault(); $("run").click(); }
    if (e.key === "Escape") { endCut(); closeSight(); world?.home(); draw(); }
  });
  const wanted = games.find(g => g.id === given.get("game"));
  if (wanted) open(wanted, Number(given.get("round")) || undefined); else pick();
}
start();
