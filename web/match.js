"use strict";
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
  $("versus").hidden = $("deck").hidden = false;
  report = null; scope = "round";
  $("floor-hint").hidden = !world;
  $("who").textContent = `${g.teams[0].name} ${g.teams[0].won}, ${g.teams[1].name} ${g.teams[1].won} on ${title(g.map)}`;
  await setGround(info.floor, g.map);
  if (world && info.duels.length >= 30) info.fits = { n: info.duels.filter(d => world.clearLine(...d)).length, of: info.duels.length };
  world?.show({ spots: [], points: [], radius: 500, amount: () => 1 });
  await load(n || info.rounds[0].round);
  loadReport();
}
async function load(n) {
  const mine = ++asked, res = await fetch("/api/round?" + new URLSearchParams({ game: game.id, round: n }));
  if (mine !== asked || !res.ok) return;
  round = await res.json();
  number = n;
  history.replaceState(null, "", "?" + new URLSearchParams({ game: game.id, round: n }));
  endCut();
  Sound.hush();
  closeSight();
  clearFight();
  t = 0;
  playing = false;
  const who = Object.fromEntries(round.players.map(p => [p.id, p]));
  round.who = who;
  round.kills = round.kills.filter(k => who[k.killer] && who[k.victim]);
  world?.actors(round.players.map(p => ({ id: p.id, name: p.name, agent: title(p.agent), role: p.role, gun: p.gun, health: !!round.hits?.length, color: COLOR[side(p)] })));
  $("rounds").replaceChildren(...info.rounds.map(r => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = r.round;
    b.className = r.winner === game.teams[0].id ? "a" : "b";
    b.title = `Round ${r.round}, won by ${game.teams.find(x => x.id === r.winner)?.name || "nobody"}`;
    b.setAttribute("aria-pressed", r.round === n);
    b.onclick = () => load(r.round);
    return b;
  }));
  $("seek").max = round.length;
  $("pips").replaceChildren();
  for (const [at, kind] of [...round.kills.map(k => [k.t, ""]), ...round.events.map(e => [e.t, "spike"])])
    make($("pips"), "i", kind).style.left = 100 * at / round.length + "%";
  for (const c of round.casts) c.label = title(c.ability);
  world?.home();
  loadFacts(n);
  draw();
}

// The round itself is worked out in stage.js, shared with the front page
const positions = time => stageAt(round, time);
function draw() {
  if (!round) return;
  const time = cut ? cut.t : t;
  if (cut) world?.film(cut.kill, cut.t - cut.kill.t);
  world?.moveActors(positions(time), cut ? REPLAY.pace(cut.t - cut.kill.t) : playing ? speed : t === 0 ? 1 : 0);
  stageBullets(world, round, time);
  stageSpike(world, round, time);
  if (!world) flat(time);
  $("seek").value = t;
  $("now").textContent = mmss(t);
  $("run").textContent = cut ? "Skip" : playing ? "Pause" : t >= round.length ? "Play again" : "Play";
  followTime(time);
}

const between = (a, b) => { stageEvents(world, round, a, b, cut ? 2.6 : 1); noises(a, b); };
function noises(a, b) { // the sounds of what happened between two moments
  const passed = at => at > a && at <= b, pan = (x, y, z) => (world ? world.across(x, y, z) : 0) * 0.7;
  if (cut && passed(cut.kill.t - 0.55)) Sound.play("whoosh");
  for (const k of round.kills) {
    const mine = cut?.kill === k, volume = cut ? mine ? 1 : 0.4 : 0.55, there = { pan: pan(k.x2, k.y2, k.z2), volume, slow: !!cut };
    if (passed(k.t)) Sound.play("hit", there);
  }
  for (const h of stageFlights(round)) if (passed(h.from)) Sound.play("shot", { gun: h.gun, pan: pan(h.x, h.y, h.z), volume: (cut ? h.on === cut.kill.victim ? 1 : 0.4 : 0.55) * (h.kill ? 1 : 0.7), slow: !!cut });
  if (!cut) for (const e of round.events) if (passed(e.t) && ["plant", "defuse", "explode"].includes(e.kind)) Sound.play(e.kind);
}
function tick(now) {
  const dt = Math.max(0, Math.min(0.25, (now - last) / 1000)); // the first frame can carry an earlier time
  last = now;
  if (cut) {
    const before = cut.t;
    cut.t += dt * REPLAY.pace(cut.t - cut.kill.t);
    between(before, cut.t);
    if (cut.t > cut.kill.t + REPLAY.to) { const go = cut.resume; endCut(); if (go) playing = true; else if (facts) study(fightNo); drawPane(); }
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
  clearFight();
  if (cut) Sound.hush();
  playing = false;
  cut = { kill, t: Math.max(0, kill.t + REPLAY.from), resume };
  $("banner").hidden = false;
  $("banner").firstChild.textContent = `${a.name} (${title(a.agent)}) kills ${v.name} (${title(v.agent)})`;
  $("banner").lastChild.textContent = `${title(kill.gun)}, ${plural(kill.metres, "metre")}`;
  document.body.classList.add("cut");
  const i = facts ? facts.fights.findIndex(f => round.kills[f.i] === kill) : -1;
  if (i >= 0) fightNo = i;
  drawPane();
  run();
}
function endCut() {
  cut = null;
  world?.endFilm();
  $("banner").hidden = true;
  document.body.classList.remove("cut");
}

// ---- blind spots
function sight(place) { // place: { x, y, z } in game units
  if (!round || cut) return;
  if (!place) { closeSight(); return; }
  playing = false;
  clearFight();
  looking = true;
  const s = world.blind(place.x, place.y, place.z), share = percent(s.hidden, s.seen + s.hidden), box = $("sight");
  const died = info.duels.filter(d => Math.hypot(d[2] - place.x, d[3] - place.y) < 500);
  box.querySelector("h3").textContent = s.spots.length ? `${plural(s.spots.length, "blind spot")} near here` : "No blind spots close by";
  box.querySelector("p").textContent = `From here you can't see ${share}% of the floor within ${s.reach} metres.` +
    (s.spots.length ? ` The closest hiding place is ${s.spots[0].metres} metres away. Red figures show where an enemy could wait just out of sight.` : "") +
    (died.length ? ` In this data, players were shot within 5 metres of here ${plural(died.length, "time")}.` : "");
  box.querySelector("small").textContent = (mapShape?.facts ? `This map was measured from ${mapShape.facts.places.toLocaleString("en")} places where players stood. Doors, windows and thin objects can still be missing.` : "Walls are estimated from where players walked. Boxes and height aren't included.") +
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
  world?.onFall(id => { if (cut?.kill.victim === id) Sound.play("fall", { pan: 0, volume: 1, slow: true }); }); // when the body really meets the floor
  Sound.addButton();
  $("change").onclick = () => { endCut(); pick(); };
  $("run").onclick = () => { if (!round) return; const was = !!cut; if (cut) { playing = !cut.resume; endCut(); Sound.hush(); drawPane(); } if (!playing || was) clearFight(true); closeSight(); if (t >= round.length) t = 0; playing = !playing; draw(); run(); };
  $("seek").oninput = () => { const was = cut; endCut(); clearFight(true); if (was) drawPane(); Sound.hush(); t = Number($("seek").value); draw(); };
  $("speed").onclick = () => { speed = { 1: 2, 2: 4, 4: 1 }[speed]; $("speed").textContent = speed + "x"; };
  $("instant").onclick = () => { instant = !instant; $("instant").setAttribute("aria-pressed", instant); $("instant").textContent = `Instant replays ${instant ? "on" : "off"}`; };
  $("sight").querySelector("button").onclick = closeSight;
  $("rotate").onclick = () => { if (world) return world.rotate(); turns = (turns + 1) % 4; draw(); };
  document.addEventListener("keydown", e => {
    if (!round || !$("menu").hidden || document.querySelector("dialog[open]") || e.target.closest("input, select, button")) return;
    if (e.key === " ") { e.preventDefault(); $("run").click(); }
    if (e.key.toLowerCase() === "m" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) Sound.toggle();
    if (e.key === "Escape") { endCut(); Sound.hush(); closeSight(); clearFight(); world?.home(); drawPane(); draw(); }
  });
  const wanted = games.find(g => g.id === given.get("game"));
  if (wanted) open(wanted, Number(given.get("round")) || undefined); else pick();
}
start();
