"use strict";
// Shared by the Utility and Operator screens.
const $ = id => document.getElementById(id);
const SIDES = [["defender", "defending"], ["attacker", "attacking"], ["", "on either side"]];
const BUYS = [["", "Any"], ["pistol", "Pistol"], ["eco", "Eco"], ["light", "Light"], ["half", "Half"], ["full", "Full"]];
const WINDOWS = [["setup", "Buy phase", 0, 1], ["early", "0 to 20 s", 1, 5], ["mid", "20 to 40 s", 5, 9], ["late", "After 40 s", 9, 21]];
const SKY = "99,197,242", AMBER = "#ffbe55", CORAL = "#ff7a6b", ROUND = 100;
const title = t => t.replace(/[-_]/g, " ").replace(/^./, c => c.toUpperCase());
const about = (n, of) => { // a share in everyday words
  const t = Math.round(10 * n / of);
  return n === of ? "every round" : t >= 10 ? "almost every round" : t === 0 ? "almost never" : t === 5 ? "about half of rounds" : `about ${t} in 10 rounds`;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : word.endsWith("ch") ? "es" : "s"}`;
const percent = (n, of) => of ? Math.round(100 * n / of) : 0;
const lit = el => el.classList.toggle("on", !!el.closest(".narrow") && el.value !== "");
const windowOf = s => s === null ? "setup" : s < 20 ? "early" : s < 40 ? "mid" : "late";

function fill(id, items, value) {
  const el = $(id);
  el.replaceChildren(...items.map(([v, text]) => new Option(text, v)));
  el.value = items.some(([v]) => v === value) ? value : items[0][0];
  lit(el);
}

function make(parent, tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  parent.append(e);
  return e;
}

function shareLine(box, n, of) {
  make(make(box, "p", "share", `${percent(n, of)}% `), "small", "", `${n} of ${plural(of, "round")}`);
  make(make(box, "div", "bar"), "i").style.width = percent(n, of) + "%";
}

const whenText = when => when === "setup" ? "usually in the buy phase"
  : when < 2 ? "usually as the round starts" : `usually ${when} seconds in`;

let atlas = {}; // names to show on each map
let world = null; // the 3D map, or null when this computer cannot show it
let picked = -1; // the spot being looked at, or -1
function listSpots(spots, text, redraw) {
  picked = -1;
  $("spots").replaceChildren(...spots.map((s, i) => {
    const li = document.createElement("li");
    li.tabIndex = 0;
    make(li, "span", "mark", String(i + 1));
    const box = make(li, "div");
    shareLine(box, s.rounds, s.of);
    make(box, "p", "", text(s));
    make(box, "p", "", `By ${s.players.join(" and ")}.`);
    if (s.ability && meaning(s.ability)) make(box, "p", "def", meaning(s.ability));
    const pick = () => {
      picked = picked === i ? -1 : i;
      world?.focus(picked);
      [...$("spots").children].forEach((e, j) => e.classList.toggle("picked", j === picked));
      redraw();
    };
    li.onclick = pick;
    li.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } };
    return li;
  }));
}

// ---- time bar and playback
let clock = null, frame = 0; // clock: seconds into the round while playing, otherwise null
function showTimeline(counts, chosen, choose) {
  const top = Math.max(...counts.slice(1), 1);
  $("bars").querySelectorAll("button").forEach(b => b.remove());
  for (const [key, label, from, to] of WINDOWS) {
    const b = make($("bars"), "button");
    b.type = "button";
    b.setAttribute("aria-pressed", key === chosen);
    const total = counts.slice(from, to).reduce((a, n) => a + n, 0);
    b.title = `${total} in this time. Click to show only these.`;
    const col = make(b, "div", "col");
    for (const n of counts.slice(from, to)) make(col, "i").style.height = Math.min(100, 100 * n / (key === "setup" ? Math.max(top, n) : top)) + "%";
    make(b, "span", "", label);
    b.onclick = () => choose(key === chosen ? "" : key);
  }
}
function stopPlaying() {
  cancelAnimationFrame(frame);
  clock = null;
  $("head-line").hidden = true;
  $("play").textContent = "Play round";
}
function playRound(redraw) {
  if (clock !== null) { stopPlaying(); redraw(); return; }
  const began = performance.now();
  clock = 0;
  $("play").textContent = "Stop";
  $("head-line").hidden = false;
  const step = now => {
    clock = (now - began) / 130; // a 100-second round in 13 seconds
    if (clock > ROUND) { stopPlaying(); redraw(); return; }
    const cells = [...$("bars").querySelectorAll("button")].slice(1);
    const part = clock < 20 ? 0 : clock < 40 ? 1 : 2, share = part === 0 ? clock / 20 : part === 1 ? (clock - 20) / 20 : (clock - 40) / 60;
    $("head-line").style.left = cells[part].offsetLeft + share * cells[part].offsetWidth + "px";
    $("play").textContent = `Stop at ${Math.floor(clock)} s`;
    redraw();
    frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
}
// How visible a mark is: full normally, and fading out over 7 seconds while playing
function visible(seconds) {
  if (clock === null) return 1;
  if (seconds === null) return 0.18;
  const age = clock - Math.min(seconds, ROUND - 1);
  return age < 0 || age > 7 ? 0 : 1 - age / 9;
}

// ---- the map
// Game x and y are turned the way the in-game minimap usually shows them.
function turn(x, y, turns) {
  let p = [y, -x];
  for (let i = 0; i < turns; i++) p = [-p[1], p[0]];
  return p;
}

const sheet = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
function tint(mask, color) {
  const c = sheet(mask.width, mask.height), g = c.getContext("2d");
  g.drawImage(mask, 0, 0);
  g.globalCompositeOperation = "source-in";
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

// Turns the squares where players were seen into one smooth, raised model.
let cached = { cells: null };
function floorLayer(cells, turns, w, h, dpr) {
  if (cached.cells === cells && cached.turns === turns && cached.w === w && cached.h === h && cached.dpr === dpr) return cached;
  const floor = cells.map(([x, y]) => turn(x * 100 + 50, y * 100 + 50, turns));
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of floor) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const small = h < 450, padX = small ? 18 : 40, padTop = small ? 20 : w < 600 ? 104 : 60, padBottom = small ? 30 : 44;
  const k = Math.min((w - 2 * padX) / (x1 - x0 || 1), (h - padTop - padBottom) / (y1 - y0 || 1));
  const ox = (w - k * (x1 - x0)) / 2, oy = padTop + (h - padTop - padBottom - k * (y1 - y0)) / 2;
  const W = Math.round(w * dpr), H = Math.round(h * dpr), cell = 100 * k * dpr;

  const rough = sheet(W, H), r = rough.getContext("2d"), s = cell * 2.3;
  for (const [x, y] of floor) r.fillRect((ox + (x - x0) * k) * dpr - s / 2, (oy + (y - y0) * k) * dpr - s / 2, s, s);
  const soft = sheet(W, H), g = soft.getContext("2d", { willReadFrequently: true });
  g.filter = `blur(${(cell * 0.85).toFixed(1)}px)`;
  g.drawImage(rough, 0, 0);
  g.filter = "none";
  const cut = level => { // a crisp edge where the blur passes this level
    const img = g.getImageData(0, 0, W, H), d = img.data;
    for (let i = 3; i < d.length; i += 4) d[i] = Math.max(0, Math.min(255, (d[i] - level) * 9));
    const c = sheet(W, H);
    c.getContext("2d").putImageData(img, 0, 0);
    return c;
  };
  const outer = cut(118), inner = cut(150);
  const layer = sheet(W, H), o = layer.getContext("2d");
  const side = tint(outer, "#0a1920"), depth = Math.round(9 * dpr);
  o.shadowColor = "rgba(0,0,0,.55)"; o.shadowBlur = 26 * dpr; o.shadowOffsetY = 14 * dpr;
  o.drawImage(side, 0, depth);
  o.shadowColor = "transparent";
  for (let i = depth; i > 0; i--) o.drawImage(side, 0, i);
  o.drawImage(tint(outer, "#86aebd"), 0, 0);
  const face = tint(inner, "#37586a"), f = face.getContext("2d");
  f.globalCompositeOperation = "source-atop";
  const light = f.createLinearGradient(0, 0, W * 0.6, H);
  light.addColorStop(0, "rgba(140,190,205,.30)"); light.addColorStop(1, "rgba(10,30,40,.28)");
  f.fillStyle = light; f.fillRect(0, 0, W, H);
  f.strokeStyle = "rgba(220,240,245,.055)"; f.lineWidth = dpr; // 10 m grid
  const grid = 1000 * k * dpr;
  for (let x = (ox * dpr) % grid; x < W; x += grid) { f.beginPath(); f.moveTo(x, 0); f.lineTo(x, H); f.stroke(); }
  for (let y = (oy * dpr) % grid; y < H; y += grid) { f.beginPath(); f.moveTo(0, y); f.lineTo(W, y); f.stroke(); }
  o.drawImage(face, 0, 0);
  cached = { cells, turns, w, h, dpr, layer, k,
    at: (x, y) => { const [a, b] = turn(x, y, turns); return [ox + (a - x0) * k, oy + (b - y0) * k]; } };
  return cached;
}

function openMap(canvas, cells, turns) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  const W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
  const g = canvas.getContext("2d");
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, W, H);
  if (!cells.length || !w || !h) { g.scale(dpr, dpr); return null; }
  const m = floorLayer(cells, turns, w, h, dpr);
  g.drawImage(m.layer, 0, 0);
  g.scale(dpr, dpr);
  const len = 1000 * m.k; // scale bar
  g.strokeStyle = "#a3bcc5"; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(20, h - 24); g.lineTo(20, h - 18); g.lineTo(20 + len, h - 18); g.lineTo(20 + len, h - 24); g.stroke();
  g.fillStyle = "#a3bcc5"; g.font = "13px 'Segoe UI', sans-serif"; g.textAlign = "left"; g.textBaseline = "alphabetic";
  g.fillText("10 m", 26 + len, h - 17);
  return { g, k: m.k, at: m.at, w, h };
}

function markSpots(m, spots, radius) {
  const g = m.g;
  spots.forEach((s, i) => {
    const [x, y] = m.at(s.x, s.y), r = Math.max(radius * m.k, 15), on = i === picked;
    g.globalAlpha = (picked < 0 || on ? 1 : 0.3) * (clock === null ? 1 : 0.45);
    g.strokeStyle = g.fillStyle = AMBER;
    if (on) { g.globalAlpha *= 0.2; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.globalAlpha = 1; }
    g.lineWidth = on ? 4 : 2.5;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
    const bx = x + r * 0.71, by = y - r * 0.71;
    g.beginPath(); g.arc(bx, by, 11, 0, 7); g.fill();
    g.fillStyle = "#0f212b"; g.font = "600 14px Bahnschrift, 'Arial Narrow', sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(i + 1, bx, by + 1);
  });
  g.globalAlpha = 1;
}

function dot(g, x, y, size) {
  g.fillStyle = `rgb(${SKY})`;
  g.beginPath(); g.arc(x, y, size, 0, 7); g.fill();
  g.strokeStyle = "rgba(8,24,32,.75)"; g.lineWidth = 1; g.stroke();
}

function nearest(e, points, usable) {
  const box = e.currentTarget.getBoundingClientRect(), mx = e.clientX - box.left, my = e.clientY - box.top;
  let best = -1, near = 12;
  points.forEach(([x, y], i) => { const d = Math.hypot(x - mx, y - my); if (d < near && usable(i)) { near = d; best = i; } });
  return [best, mx, my, box.width];
}
function showTip(best, mx, my, width, text) {
  const tip = $("tip");
  tip.hidden = best < 0;
  if (best < 0) return;
  tip.textContent = text;
  tip.style.left = Math.max(4, Math.min(mx + 14, width - 240)) + "px";
  tip.style.top = Math.max(4, my - 56) + "px";
}

// Fetches a map's real shape once, then builds it
const shapes = new Map();
function shapeOf(map) {
  if (!shapes.has(map)) shapes.set(map, fetch("/api/shape?" + new URLSearchParams({ map })).then(r => r.ok ? r.json() : null).then(s => {
    if (!s) return null;
    const read = (text, Kind) => new Kind(Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer);
    return { ...s, kind: read(s.kind, Uint8Array), h0: read(s.h0, Int16Array), h1: read(s.h1, Int16Array) };
  }));
  return shapes.get(map);
}
let mapShape = null;
function simpleShape(cells, map) { // one floor with walls round it, from the squares where players were seen
  const xs = cells.map(c => c[0]), ys = cells.map(c => c[1]), x0 = Math.min(...xs) - 2, y0 = Math.min(...ys) - 2, h = (Math.max(...xs) - x0 + 3) * 5, w = (Math.max(...ys) - y0 + 3) * 5;
  const kind = new Uint8Array(w * h), h0 = new Int16Array(w * h).fill(-32000), h1 = h0.slice();
  const fill = (x, y, k, up) => { for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) { const i = ((x - x0) * 5 + a) * w + (y - y0) * 5 + b; if (kind[i] !== 1) { kind[i] = k; h0[i] = Math.max(h0[i], up); } } };
  for (const [x, y, up] of cells) fill(x, y, 1, Math.round((up || 0) * 100));
  for (const [x, y, up] of cells) for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) fill(x + a, y + b, 3, Math.round((up || 0) * 100));
  return { map, w, h, cell: 20, corner: [x0 * 5, y0 * 5], kind, h0, h1, facts: null, old: true };
}
async function setGround(cells, map) {
  const next = map && cells.length ? await shapeOf(map).catch(() => null) || simpleShape(cells, map) : null;
  mapShape = next;
  await world?.ground(next);
  let note = $("simple-map");
  if (!note && world) { note = document.createElement("p"); note.id = "simple-map"; document.querySelector(".stage").append(note); }
  if (note) {
    note.hidden = !next || !!next.facts;
    note.textContent = next?.old ? "An old copy of BlindLoad is still running. Close every terminal, then run: python app/server.py" : "Simple map. To see stairs, boxes, windows and upper levels, run: python core/build_maps.py";
  }
  world?.places(atlas[map] || []);
}

// Wires the buttons both screens share
function startMap(draw, hover) {
  world = createWorld(document.querySelector(".stage"));
  $("canvas").hidden = !!world;
  graphicsButton();
  $("home").hidden = $("top").hidden = !world;
  $("home").onclick = () => world.home();
  $("top").onclick = () => world.top();
  if ($("play")) $("play").onclick = () => playRound(draw);
  const surface = world ? world.canvas : $("canvas");
  surface.onpointermove = e => { if (!e.buttons) hover(e); };
  surface.onpointerleave = surface.onpointerdown = () => { $("tip").hidden = true; };
  if (!world) new ResizeObserver(draw).observe($("canvas"));
}

// Lets people choose between looks and speed
function graphicsButton() {
  if (!world) return;
  const names = { auto: "Graphics: auto", best: "Graphics: best", fast: "Graphics: fast" }, b = document.createElement("button");
  b.type = "button";
  b.id = "graphics";
  b.title = "Auto makes the picture lighter if this computer is struggling";
  b.textContent = names[world.quality()];
  b.onclick = () => { b.textContent = names[world.quality({ auto: "best", best: "fast", fast: "auto" }[world.quality()])]; };
  $("help").prepend(b);
}

// ---- the same team, map and side follow you from screen to screen, and the address can be shared
const given = new URLSearchParams(location.search);
function remember(ids) {
  const all = new URLSearchParams(), shared = new URLSearchParams();
  for (const id of ids) if ($(id).value) all.set(id, $(id).value);
  for (const id of ["team", "map", "side"]) {
    const v = ids.includes(id) ? $(id).value : given.get(id);
    if (v) shared.set(id, v);
  }
  history.replaceState(null, "", "?" + all);
  document.querySelectorAll("nav a").forEach(a => { a.href = a.pathname + "?" + shared; });
}

// Long lists of agents, such as a team composition
function fillComps(list) {
  const now = $("comp").value;
  if (now && !list.some(c => c.value === now)) list = [{ value: now, count: 0 }, ...list];
  fill("comp", [["", "Any"], ...list.map(c => [c.value, `${c.value.split(";").map(title).join(", ")} (${c.count})`])], now);
}

// The smaller filters stay out of the way until someone wants them
function foldFilters() {
  const open = $("more-open"), box = $("more");
  const set = on => { box.hidden = !on; open.setAttribute("aria-expanded", on); open.textContent = on ? "Fewer filters" : "More filters"; };
  open.onclick = () => set(box.hidden);
  set([...box.querySelectorAll("select")].some(s => given.get(s.id)));
}

async function getOptions() { // null, with instructions on screen, when there is no data
  const res = await fetch("/api/options"), options = await res.json();
  if (res.ok) { atlas = options.places || {}; return options; }
  $("problem").textContent = options.problem;
  $("empty").hidden = false;
  $("main").hidden = true;
  document.querySelectorAll(".ask, .narrow").forEach(e => { e.hidden = true; });
  return null;
}

// ---- help for people who are new to VALORANT
const WORDS = {
  "operator": "A powerful sniper rifle that kills with one body shot. It is slow and costs 4,700 credits, so holding one is a big choice.",
  "full buy": "Everyone can afford a rifle, shields and abilities: the strongest a team can be.",
  "half buy": "The team buys some gear but can't afford everything.",
  "save": "The team spends little this round so it can afford a full buy later.",
  "pistol round": "The first round of each half. Everyone starts with 800 credits, so almost everyone uses pistols.",
  "buy phase": "The time before a round starts, when players buy gear and set up behind barriers.",
  "credits": "In-game money, earned from kills and rounds and spent on guns, shields and abilities.",
  "utility": "Abilities used to block vision, find enemies, or slow and trap them.",
  "first kill": "The first kill of a round leaves the other team a player short, so it often decides the round.",
};
const ABILITIES = {
  trapwire: "A hidden wire that catches and reveals anyone who walks through.", cybercage: "A cage that blocks vision and can be set off from far away.",
  spycam: "A hidden camera that can mark enemies.", alarmbot: "A hidden robot that chases enemies and makes them easier to damage.", turret: "A gun that spots and shoots enemies by itself.",
  nanoswarm: "A hidden grenade that burns an area when set off.", lockdown: "A device that stops everyone in a large area from fighting back.", trademark: "A trap that slows enemies who come near.",
  rendezvous: "Two anchors the player can teleport between.", shear: "A hidden trap that raises a wall behind enemies.", razorvine: "Hidden vines that slow and hurt anyone moving through.",
  gravnet: "A net that forces enemies to crouch and slow down.", sonicsensor: "A sensor that stuns enemies who make noise.", barriermesh: "Walls that block movement.",
  barrierorb: "A solid wall that blocks a path.", sloworb: "Ice that slows anyone crossing it.", reconbolt: "An arrow that reveals enemies nearby.", owldrone: "A flying drone used to look ahead safely.",
  haunt: "An eye that reveals enemies it can see.", prowler: "A creature that hunts and blinds enemies.", zeropoint: "A knife that shows which enemies are close and turns off their abilities.",
  darkcover: "A smoke that blocks vision for about 15 seconds.", skysmoke: "Smokes dropped from above to block vision.", nebula: "A star turned into a smoke that blocks vision.",
  poisoncloud: "A reusable gas cloud that blocks vision.", toxicscreen: "A long wall of gas that blocks vision.", cove: "A ball of water that blocks vision.", hightide: "A wall of water that blocks vision.",
  cloudburst: "A short smoke, often used to escape.", ruse: "Smokes placed from a map to block vision.", curveball: "A flash that bends around corners to blind enemies.",
  flashpoint: "A flash fired through a wall.", leer: "An eye that blurs the vision of enemies who see it.", blindside: "A flash that bounces off a wall.", paranoia: "A shadow that blinds everyone it passes through.",
  flashdrive: "A flash grenade.", guidinglight: "A bird that can be set off to blind enemies.", dizzy: "A creature that blinds enemies it sees.", arcrose: "A hidden flower that blinds enemies.",
  snakebite: "Acid that burns an area.", hothands: "A fireball that burns an area.", incendiary: "A grenade that burns an area.", paintshells: "A grenade that splits into smaller ones.",
  shockbolt: "An explosive arrow.", aftershock: "A blast that goes off through a wall.", faultline: "A quake that stuns enemies.", gravitywell: "A pull that drags enemies in.", novapulse: "A blast that stuns enemies.",
};
const meaning = ability => ABILITIES[ability.toLowerCase().replace(/[^a-z0-9]/g, "")];
const plainWords = Object.keys(WORDS).sort((a, b) => b.length - a.length).join("|");

// Underlines the first use of each game word, with its meaning on hover, focus or tap
function explain(...roots) {
  const done = new Set(), find = new RegExp(`\\b(${plainWords})\\b`, "i");
  for (const root of roots) {
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), texts = [];
    while (walk.nextNode()) texts.push(walk.currentNode);
    for (let node of texts) {
      if (node.parentElement.closest(".word, .share, .chance")) continue;
      const hit = find.exec(node.data);
      if (!hit || done.has(hit[1].toLowerCase())) continue;
      done.add(hit[1].toLowerCase());
      const rest = node.splitText(hit.index);
      rest.splitText(hit[1].length);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "word";
      b.textContent = hit[1];
      rest.replaceWith(b);
      const open = () => {
        const tip = $("word-tip"), r = b.getBoundingClientRect();
        tip.textContent = WORDS[hit[1].toLowerCase()];
        tip.hidden = false;
        tip.style.left = Math.max(10, Math.min(r.left, innerWidth - tip.offsetWidth - 10)) + "px";
        tip.style.top = (r.top > tip.offsetHeight + 16 ? r.top - tip.offsetHeight - 8 : r.bottom + 8) + "px";
      };
      b.onpointerenter = b.onfocus = open;
      b.onclick = e => { e.stopPropagation(); open(); };
      b.onkeydown = e => e.stopPropagation();
      b.onpointerleave = b.onblur = () => { $("word-tip").hidden = true; };
    }
  }
}

const GUIDES = {
  "/buy": ["One answer: what to buy", ["Say who we're playing, which round we're planning for, and how many credits each player has.",
    "Say how last round went. BlindLoad finds earlier rounds where this team was in the same situation.",
    "Press the button. You'll see save, half buy or full buy, with the exact gun and shields.",
    "The other screens show where this team plays and what they do with their abilities."]],
  "/": ["Welcome to BlindLoad", ["BlindLoad learns from recorded professional matches. Nothing here touches your game.",
    "Start with Scout a team. Pick who you're playing and the map, and you'll get a short plan.",
    "Watch a match plays real rounds in 3D, with a replay of every kill.",
    "My replay helps you learn from a recording of your own game."]],
  "/plan": ["Your game plan", ["Pick who we're playing, then the map.",
    "You'll see one habit at a time: what they do, where, and how often. Ten blocks stand for ten rounds.",
    "The box on the right says what to do about it.",
    "Press Next for the next habit. Press Show the proof to see the numbers behind it."]],
  "/players": ["Who you're up against", ["Each figure is one player, standing where they spend most of their time.",
    "Click a player on the right to see how they play: their role, their guns and their habits.",
    "On a profile, blue lines are their kills and red crosses are where they died.",
    "Switch between defending and attacking at the top. Most players stand somewhere different."]],
  "/match": ["Watch a real match", ["Pick a match, then a round, and press Play. Orange figures attack and green ones defend.",
    "On the right, Round shows who was winning at each moment and what the losing team could have done. Click a kill to watch it and study it.",
    "Fight shows every hit: which gun, which part of the body, how much damage. On the map you see the bullets, the nearest teammate and the closest cover in green.",
    "Players, Abilities and Match show who did what, what was never used, and what each team should work on.",
    "At every kill the picture stops and shows it again up close, in slow motion. You can turn that off.",
    "Press Sound at the top to hear the shots and the spike. The M key does the same.",
    "Click anywhere on the floor to see its blind spots: blue is what you can see from there, red is where an enemy could hide."]],
  "/replay": ["Your coach", ["Open your match in VALORANT's replay viewer, follow yourself, and record the screen in 1080p. Add the recording here. That's all you do.",
    "The coach watches it, finds your kills and deaths, and explains what went wrong. Press Play my review to see each one with its comment.",
    "Deaths and Kills show every fight: the time left, health, bullets, abilities and what to do better. Abilities shows what you leave unused. Rounds lists the whole match.",
    "If it watched the wrong player, press That's not me and choose yourself. It will remember you. Your video never leaves this computer."]],
  "/utility": ["Where they use their abilities", ["Fill in the question at the top: which team, what type of ability, which map and side.",
    "Each pin is one use of an ability, placed where the player stood. The beam shows where they were aiming.",
    "Amber circles are places they keep going back to. Those are the ones to plan for.",
    "Press Play round to watch a typical round, or click the time bar to see one part of it."]],
  "/operator": ["How they play the sniper rifle", ["Start with the big number: how often they have the gun, and who holds it.",
    "Blue lines are kills, from the shooter to the victim. Red crosses are where the holder died.",
    "\"Plays forward\" means they push towards you instead of waiting near the site.",
    "Amber circles are places the holder keeps turning up. Check these first."]],
  "/radar": ["What will they buy next?", ["Teams can't afford the best guns every round. Knowing what they'll buy tells you how to play against it.",
    "The three bars are the chances of a save, a half buy and a full buy.",
    "Make your own guess, then press Reveal to see what really happened.",
    "The map shows what the team did in earlier matches with that kind of buy."]],
};
function showGuide() {
  const [heading, steps] = GUIDES[location.pathname], box = $("guide");
  box.replaceChildren();
  make(box, "h2", "", heading);
  const list = make(box, "ol");
  for (const s of steps) make(list, "li", "", s);
  make(box, "h3", "", "New to VALORANT?");
  make(box, "p", "", "Two teams of five play rounds. Attackers try to plant a bomb called the spike at a site. Defenders try to stop them. Teams swap sides after 12 rounds, and the first to 13 wins the map.");
  make(box, "p", "", "Dotted words explain themselves when you point at them.");
  closer(box, "Got it");
  box.showModal();
}
function showAbout() {
  const box = $("about");
  box.replaceChildren();
  make(box, "h2", "", "About BlindLoad");
  make(box, "p", "", "BlindLoad turns professional VALORANT and Game Changers matches into habits a coach can plan for. It is made for match preparation, not for betting.");
  make(box, "p", "", "Match data is provided by GRID through the Cloud9 x JetBrains Sky's The Limit hackathon. Maps are worked out from player positions and shots in that data, so walls and heights are approximate. All artwork and sounds are our own.");
  make(box, "p", "note", "BlindLoad isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are trademarks or registered trademarks of Riot Games, Inc.");
  closer(box, "Close");
  box.showModal();
}
function closer(box, text) {
  const b = make(box, "button", "go", text);
  b.type = "button";
  b.onclick = () => box.close();
}
{ // both windows and the word tip are the same on every screen
  for (const id of ["guide", "about"]) {
    const box = make(document.body, "dialog");
    box.id = id;
    box.onclick = e => { if (e.target === box) box.close(); };
  }
  make(document.body, "div").id = "word-tip";
  $("word-tip").hidden = true;
  $("guide-open").onclick = showGuide;
  $("about-open").onclick = showAbout;
}
// Closes the More menu when you click elsewhere
document.addEventListener("click", e => { document.querySelectorAll("details.menu[open]").forEach(d => { if (!d.contains(e.target)) d.open = false; }); });
const store = { // small things worth keeping between visits; some browsers block this
  get(key) { try { return JSON.parse(localStorage.getItem("blindload-" + key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem("blindload-" + key, JSON.stringify(value)); } catch { /* not kept */ } },
};
// A small raised picture of a map, for tiles, in that map's own colours
const drawn = new Map(); // each map's picture is drawn once
function outline(canvas, cells, name) {
  const w = canvas.width = canvas.clientWidth * 2, h = canvas.height = canvas.clientHeight * 2, g = canvas.getContext("2d");
  if (!w || !cells?.length) return;
  const had = drawn.get(name);
  if (had && had.width === w && had.height === h) { g.drawImage(had, 0, 0); return; }
  drawn.set(name, canvas);
  const fine = cells.some(c => c[0] % 1 || c[1] % 1), size = n => fine ? n > 1.3 ? 0.44 : n > 1 ? 0.6 : 0.27 : n;
  const look = typeof lookOf === "function" ? lookOf(name) : null, css = (n, k = 1) => `rgb(${[n >> 16, n >> 8 & 255, n & 255].map(v => Math.min(255, Math.round(v * k))).join()})`;
  const at = cells.map(([x, y]) => [y * 0.98 - x * 0.17, (-x * 0.98 - y * 0.17) * 0.66]), xs = at.map(p => p[0]), ys = at.map(p => p[1]); // seen from an angle
  const x0 = Math.min(...xs), y0 = Math.min(...ys), k = Math.min(w / (Math.max(...xs) - x0 + 5), h / (Math.max(...ys) - y0 + 9));
  const ox = (w - k * (Math.max(...xs) - x0)) / 2, oy = (h - k * (Math.max(...ys) - y0 + 4)) / 2;
  const layer = (lift, color, wide) => { const big = size(wide); g.fillStyle = color; g.beginPath(); for (const [x, y] of at) g.rect(ox + (x - x0) * k - k * big, oy + (y - y0) * k - k * big * 0.8 + lift * k, k * big * 2, k * big * 1.6); g.fill(); };
  const stone = look ? look.floor : 0x9fb2c4;
  g.filter = `blur(${Math.round(k * 1.6)}px)`; layer(8, "rgba(6,12,28,.55)", 1.2); g.filter = "none";
  for (let i = 9; i > 1; i--) layer(i * 0.55, css(look ? look.rock : 0x5c6b7c, 0.72 - i * 0.045), 1.45);
  layer(0.4, css(look ? look.cap : 0xdfe8f0, 1), 1.45);
  layer(fine ? 0.75 : 0.6, css(stone, 0.94), 0.92);
}
function mapTile(name, note, thumb, onPick) {
  const b = document.createElement("button"), c = make(b, "canvas");
  b.type = "button";
  b.className = "map";
  make(b, "b", "", title(name));
  make(b, "span", "", note);
  b.onclick = onPick;
  const look = typeof lookOf === "function" ? lookOf(name) : null, hex = n => "#" + n.toString(16).padStart(6, "0");
  if (look) { b.style.setProperty("--high", hex(look.zenith)); b.style.setProperty("--low", hex(look.horizon)); }
  requestAnimationFrame(() => outline(c, thumb, name));
  return b;
}
function welcome() { // the guide opens by itself once, on the first visit
  try {
    if (localStorage.getItem("blindload-seen")) return;
    localStorage.setItem("blindload-seen", "1");
  } catch { return; }
  showGuide();
}
