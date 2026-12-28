"use strict";
const TOP = ["team", "category", "map", "side"];
const MORE = ["agent", "player", "ability", "buy", "time", "patch"];
const TIMES = [["", "Any"], ["setup", "Buy phase"], ["early", "First 20 s"], ["mid", "20 to 40 s"], ["late", "After 40 s"]];
let options, data, style = "dots", turns = 0, view, asked = 0;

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
  for (const id of ["buy", "time"]) lit($(id));
  $("tip").hidden = true;
  tell();
  draw();
}
const title2 = (id, v) => id === "player" ? v : title(v);

function tell() {
  const who = data.base_agent ? ` with ${title(data.base_agent)}` : "";
  $("basis").textContent = data.rounds
    ? `Based on ${plural(data.rounds, "round")}${who}. Used in ${data.rounds_used} of them, across ${plural(data.matches, "match")}.`
    : data.played
      ? `The parsed matches have ${plural(data.played, "round")} like this, but nobody used this type of utility in them. Try another type above.`
      : "The parsed matches have no rounds like this. Try another map, side or filter.";
  $("warning").hidden = !(data.few && data.rounds);
  $("warning").textContent = `Only ${plural(data.rounds, "round")}. Treat this as a hint, not a habit.`;
  $("legend").textContent = style === "dots"
    ? `${plural(data.casts.length, "cast")}${data.aim_ok ? ". Lines show aim direction." : ""}`
    : `${plural(data.casts.length, "cast")}. Darker means used more often.`;
  $("spots").replaceChildren(...data.spots.map((p, i) => spotItem(p, i,
    `Mostly ${title(p.ability)} (${title(p.agent || "unknown agent")}), ${whenText(p.when)}.`)));
  if (!data.spots.length && data.rounds) {
    const li = document.createElement("li");
    li.innerHTML = '<p class="none">No spot was used in 3 or more rounds. Try a wider filter.</p>';
    $("spots").append(li);
  }
}

function draw() {
  if (!data) return;
  const m = openMap($("canvas"), data.floor, turns);
  if (!m) return;
  const g = m.g;
  view = data.casts.map(c => m.at(c[0], c[1]));
  if (style === "heat") heat(m);
  else {
    const many = data.casts.length > 600;
    g.strokeStyle = g.fillStyle = "#1b55c4";
    g.lineWidth = 1.5;
    g.globalAlpha = many ? 0.3 : 0.55;
    data.casts.forEach((c, i) => {
      if (!c[2] && !c[3]) return;
      const [x, y] = view[i], [a, b] = turn(c[2], c[3], turns);
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + a * 14, y + b * 14); g.stroke();
    });
    g.globalAlpha = many ? 0.45 : 0.8;
    for (const [x, y] of view) { g.beginPath(); g.arc(x, y, many ? 2.5 : 3.5, 0, 7); g.fill(); }
    g.globalAlpha = 1;
  }
  markSpots(m, data.spots, data.spot_radius);
}

function heat(m) {
  const size = 200, cells = new Map(); // 2 m squares, softened with their neighbours
  for (const c of data.casts) {
    const i = Math.floor(c[0] / size), j = Math.floor(c[1] / size);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const key = (i + a) + "," + (j + b);
      cells.set(key, (cells.get(key) || 0) + (a || b ? (a && b ? 0.25 : 0.5) : 1));
    }
  }
  const top = Math.max(...cells.values(), 1), s = size * m.k + 0.6;
  for (const [key, n] of cells) {
    const [i, j] = key.split(",").map(Number), t = Math.sqrt(n / top);
    const [x, y] = m.at((i + 0.5) * size, (j + 0.5) * size);
    m.g.fillStyle = `rgba(${Math.round(120 - 105 * t)},${Math.round(165 - 130 * t)},${Math.round(235 - 115 * t)},${0.15 + 0.8 * t})`;
    m.g.fillRect(x - s / 2, y - s / 2, s, s);
  }
}

function hover(e) {
  const tip = $("tip"), box = $("canvas").getBoundingClientRect();
  const mx = e.clientX - box.left, my = e.clientY - box.top;
  let best = -1, near = 12;
  if (view) view.forEach(([x, y], i) => { const d = Math.hypot(x - mx, y - my); if (d < near) { near = d; best = i; } });
  tip.hidden = best < 0;
  if (best < 0) return;
  const [, , , , player, agent, ability, round, seconds] = data.casts[best];
  tip.textContent = `${title(ability)} by ${player} (${title(agent)}), round ${round}, ` +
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
  options = await getOptions();
  if (!options) return;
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
