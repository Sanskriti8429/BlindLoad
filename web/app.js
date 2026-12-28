"use strict";
const $ = id => document.getElementById(id);
const TOP = ["team", "category", "map", "side"];
const MORE = ["agent", "player", "ability", "buy", "time", "patch"];
const SIDES = [["defender", "defending"], ["attacker", "attacking"], ["", "on either side"]];
const BUYS = [["", "Any"], ["pistol", "Pistol"], ["eco", "Eco"], ["light", "Light"], ["half", "Half"], ["full", "Full"]];
const TIMES = [["", "Any"], ["setup", "Buy phase"], ["early", "First 20 s"], ["mid", "20 to 40 s"], ["late", "After 40 s"]];
let options, data, style = "dots", turns = 0, view, asked = 0;

const title = t => t.replace(/[-_]/g, " ").replace(/^./, c => c.toUpperCase());
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function fill(id, items, value) {
  const el = $(id);
  el.replaceChildren(...items.map(([v, text]) => new Option(text, v)));
  el.value = items.some(([v]) => v === value) ? value : items[0][0];
  el.classList.toggle("on", MORE.includes(id) && el.value !== "");
}

function fillMaps(value) {
  const maps = options.maps[$("team").value] || options.all_maps;
  fill("map", maps.map(m => [m, title(m)]), value);
}

async function load() {
  const mine = ++asked;
  const q = new URLSearchParams();
  for (const id of [...TOP, ...MORE]) if ($(id).value) q.set(id, $(id).value);
  let fresh;
  try {
    const res = await fetch("/api/utility?" + q);
    if (!res.ok) throw new Error();
    fresh = await res.json();
  } catch {
    $("basis").textContent = "The app stopped answering. Start it again with: python app/server.py";
    return;
  }
  if (mine !== asked) return; // a newer question is already on its way
  data = fresh;
  for (const id of ["agent", "player", "ability"]) {
    const now = $(id).value, list = data.choices[id].map(c => [c.value, `${title2(id, c.value)} (${c.count})`]);
    if (now && !list.some(([v]) => v === now)) list.unshift([now, `${title2(id, now)} (0)`]);
    fill(id, [["", "Any"], ...list], now);
  }
  fill("patch", [["", "Any"], ...data.patches.map(p => [p, p])], $("patch").value);
  for (const id of ["buy", "time"]) $(id).classList.toggle("on", $(id).value !== "");
  $("tip").hidden = true;
  tell();
  draw();
}
const title2 = (id, v) => id === "ability" ? title(v) : v;

function tell() {
  const who = data.base_agent ? ` with ${data.base_agent}` : "";
  $("basis").textContent = data.rounds
    ? `Based on ${plural(data.rounds, "round")}${who}. Used in ${data.rounds_used} of them, across ${plural(data.matches, "match").replace("matchs", "matches")}.`
    : data.played
      ? `The parsed matches have ${plural(data.played, "round")} like this, but nobody used this type of utility in them. Try another type above.`
      : "The parsed matches have no rounds like this. Try another map, side or filter.";
  $("warning").hidden = !(data.few && data.rounds);
  $("warning").textContent = `Only ${plural(data.rounds, "round")}. Treat this as a hint, not a habit.`;
  $("legend").textContent = style === "dots"
    ? `${plural(data.casts.length, "cast")}${data.aim_ok ? ". Lines show aim direction." : ""}`
    : `${plural(data.casts.length, "cast")}. Darker means used more often.`;
  $("spots").replaceChildren(...data.spots.map((s, i) => {
    const li = document.createElement("li");
    const add = (parent, tag, cls, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      parent.append(e);
      return e;
    };
    add(li, "span", "mark", String(i + 1));
    const box = add(li, "div");
    const share = Math.round(100 * s.rounds / s.of);
    add(add(box, "p", "share", `${share}% `), "small", "", `${s.rounds} of ${plural(s.of, "round")}`);
    add(add(box, "div", "bar"), "i").style.width = share + "%";
    const when = s.when === "setup" ? "usually in the buy phase" : `usually ${s.when} seconds in`;
    add(box, "p", "", `Mostly ${title(s.ability)} (${s.agent || "unknown agent"}), ${when}.`);
    add(box, "p", "", `By ${s.players.join(" and ")}.`);
    return li;
  }));
  if (!data.spots.length && data.rounds) {
    const li = document.createElement("li");
    li.innerHTML = '<p class="none">No spot was used in 3 or more rounds. Try a wider filter.</p>';
    $("spots").append(li);
  }
}

// Game x and y are turned the way the in-game minimap usually shows them.
function turn(x, y) {
  let p = [y, -x];
  for (let i = 0; i < turns; i++) p = [-p[1], p[0]];
  return p;
}

function draw() {
  if (!data) return;
  const canvas = $("canvas"), w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const g = canvas.getContext("2d");
  g.scale(dpr, dpr);
  if (!data.floor.length) return;
  const floor = data.floor.map(([x, y]) => turn(x * 100 + 50, y * 100 + 50));
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of floor) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const pad = 26, k = Math.min((w - 2 * pad) / (x1 - x0 || 1), (h - 2 * pad) / (y1 - y0 || 1));
  const ox = (w - k * (x1 - x0)) / 2, oy = (h - k * (y1 - y0)) / 2;
  const at = (x, y) => { const [a, b] = turn(x, y); return [ox + (a - x0) * k, oy + (b - y0) * k]; };
  g.fillStyle = "#cfd9dc";
  const cell = Math.max(100 * k * 1.6, 2);
  for (const [x, y] of floor) g.fillRect(ox + (x - x0) * k - cell / 2, oy + (y - y0) * k - cell / 2, cell, cell);

  view = data.casts.map(c => at(c[0], c[1]));
  if (style === "heat") heat(g, k);
  else {
    const many = data.casts.length > 600;
    g.strokeStyle = g.fillStyle = "#1b55c4";
    g.lineWidth = 1.5;
    g.globalAlpha = many ? 0.3 : 0.55;
    data.casts.forEach((c, i) => {
      const [x, y] = view[i];
      if (!c[2] && !c[3]) return;
      const [a, b] = turn(c[2], c[3]);
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + a * 14, y + b * 14); g.stroke();
    });
    g.globalAlpha = many ? 0.45 : 0.8;
    for (const [x, y] of view) { g.beginPath(); g.arc(x, y, many ? 2.5 : 3.5, 0, 7); g.fill(); }
    g.globalAlpha = 1;
  }
  data.spots.forEach((s, i) => {
    const [x, y] = at(s.x, s.y), r = Math.max(data.spot_radius * k, 14);
    g.strokeStyle = "#c8203a"; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
    const bx = x + r * 0.71, by = y - r * 0.71;
    g.fillStyle = "#c8203a"; g.beginPath(); g.arc(bx, by, 11, 0, 7); g.fill();
    g.fillStyle = "#fff"; g.font = "600 14px Bahnschrift, 'Arial Narrow', sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(i + 1, bx, by + 1);
  });
}

function heat(g, k) {
  const size = 200, cells = new Map(); // 2 m squares, softened with their neighbours
  for (const c of data.casts) {
    const i = Math.floor(c[0] / size), j = Math.floor(c[1] / size);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const key = (i + a) + "," + (j + b);
      cells.set(key, (cells.get(key) || 0) + (a || b ? (a && b ? 0.25 : 0.5) : 1));
    }
  }
  const top = Math.max(...cells.values(), 1);
  const base = placer(k), s = size * k + 0.6;
  for (const [key, n] of cells) {
    const [i, j] = key.split(",").map(Number), t = Math.sqrt(n / top);
    const [x, y] = base((i + 0.5) * size, (j + 0.5) * size);
    g.fillStyle = `rgba(${Math.round(120 - 105 * t)},${Math.round(165 - 130 * t)},${Math.round(235 - 115 * t)},${0.15 + 0.8 * t})`;
    g.fillRect(x - s / 2, y - s / 2, s, s);
  }
}
function placer(k) { // same placement as draw(), taken from the first cast
  const c = data.casts[0];
  if (!c) return () => [0, 0];
  const [a0, b0] = turn(c[0], c[1]), [vx, vy] = view[0];
  return (x, y) => { const [a, b] = turn(x, y); return [vx + (a - a0) * k, vy + (b - b0) * k]; };
}

function hover(e) {
  const tip = $("tip"), box = $("canvas").getBoundingClientRect();
  const mx = e.clientX - box.left, my = e.clientY - box.top;
  let best = -1, near = 12;
  if (view) view.forEach(([x, y], i) => { const d = Math.hypot(x - mx, y - my); if (d < near) { near = d; best = i; } });
  tip.hidden = best < 0;
  if (best < 0) return;
  const [, , , , player, agent, ability, round, seconds] = data.casts[best];
  tip.textContent = `${title(ability)} by ${player} (${agent}), round ${round}, ` +
    (seconds === null ? "buy phase" : `${Math.round(seconds)} seconds in`);
  tip.style.left = Math.max(0, Math.min(mx + 14, box.width - 235)) + "px";
  tip.style.top = Math.max(0, my - 54) + "px";
}

function setStyle(s) {
  style = s;
  $("dots").setAttribute("aria-pressed", s === "dots");
  $("heat").setAttribute("aria-pressed", s === "heat");
  if (data) { tell(); draw(); }
}

async function start() {
  const res = await fetch("/api/options");
  options = await res.json();
  if (!res.ok) {
    $("problem").textContent = options.problem;
    $("empty").hidden = false;
    $("main").hidden = true;
    document.querySelector(".ask").hidden = document.querySelector(".narrow").hidden = true;
    return;
  }
  const busiest = options.teams.reduce((a, b) => b.rounds > a.rounds ? b : a);
  fill("team", [["", "any team"], ...options.teams.map(t => [t.id, t.name])], busiest.id);
  fill("category", [...options.categories.map(c => [c, c.toLowerCase()]), ["", "any ability"]]);
  fillMaps();
  fill("side", SIDES);
  fill("buy", BUYS);
  fill("time", TIMES);
  for (const id of ["agent", "player", "ability", "patch"]) fill(id, [["", "Any"]]);
  $("team").onchange = () => { fillMaps($("map").value); for (const id of ["agent", "player", "ability"]) $(id).value = ""; load(); };
  $("category").onchange = () => { for (const id of ["agent", "ability"]) $(id).value = ""; load(); };
  for (const id of ["map", "side", ...MORE]) $(id).onchange = load;
  $("clear").onclick = () => { for (const id of MORE) $(id).value = ""; load(); };
  $("dots").onclick = () => setStyle("dots");
  $("heat").onclick = () => setStyle("heat");
  $("rotate").onclick = () => { turns = (turns + 1) % 4; $("tip").hidden = true; draw(); };
  $("canvas").onpointermove = hover;
  $("canvas").onpointerleave = () => { $("tip").hidden = true; };
  new ResizeObserver(draw).observe($("canvas"));
  load();
}
start();
