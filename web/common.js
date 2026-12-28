"use strict";
// Shared by the Utility and Operator screens.
const $ = id => document.getElementById(id);
const SIDES = [["defender", "defending"], ["attacker", "attacking"], ["", "on either side"]];
const BUYS = [["", "Any"], ["pistol", "Pistol"], ["eco", "Eco"], ["light", "Light"], ["half", "Half"], ["full", "Full"]];
const WINDOWS = [["setup", "Buy phase", 0, 1], ["early", "0 to 20 s", 1, 5], ["mid", "20 to 40 s", 5, 9], ["late", "After 40 s", 9, 21]];
const SKY = "99,197,242", AMBER = "#ffbe55", CORAL = "#ff7a6b", ROUND = 100;
const title = t => t.replace(/[-_]/g, " ").replace(/^./, c => c.toUpperCase());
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
  const padX = 40, padTop = w < 600 ? 104 : 60, padBottom = 44;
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

// Wires the buttons both screens share
function startMap(draw, hover) {
  world = createWorld(document.querySelector(".stage"));
  $("canvas").hidden = !!world;
  $("home").hidden = $("top").hidden = !world;
  $("home").onclick = () => world.home();
  $("top").onclick = () => world.top();
  if ($("play")) $("play").onclick = () => playRound(draw);
  const surface = world ? world.canvas : $("canvas");
  surface.onpointermove = e => { if (!e.buttons) hover(e); };
  surface.onpointerleave = surface.onpointerdown = () => { $("tip").hidden = true; };
  if (!world) new ResizeObserver(draw).observe($("canvas"));
}

async function getOptions() { // null, with instructions on screen, when there is no data
  const res = await fetch("/api/options"), options = await res.json();
  if (res.ok) return options;
  $("problem").textContent = options.problem;
  $("empty").hidden = false;
  $("main").hidden = true;
  document.querySelector(".ask").hidden = document.querySelector(".narrow").hidden = true;
  return null;
}
