"use strict";
const TOP = ["team", "category", "map", "side"];
const MORE = ["agent", "player", "ability", "comp", "buy", "patch"];
let options, data, time = "", style = "dots", turns = 0, view = [], asked = 0;
const nameOf = (id, v) => id === "player" ? v : title(v);

function fillMaps(value) {
  const maps = options.maps[$("team").value] || options.all_maps;
  fill("map", maps.map(m => [m, title(m)]), value);
}

async function load() {
  const mine = ++asked, q = new URLSearchParams();
  for (const id of [...TOP, ...MORE]) if ($(id).value) q.set(id, $(id).value);
  if (time) q.set("time", time);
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
    const now = $(id).value, list = data.choices[id].map(c => [c.value, `${nameOf(id, c.value)} (${c.count})`]);
    if (now && !list.some(([v]) => v === now)) list.unshift([now, `${nameOf(id, now)} (0)`]);
    fill(id, [["", "Any"], ...list], now);
  }
  fill("patch", [["", "Any"], ...data.patches.map(p => [p, p])], $("patch").value);
  fillComps(data.comps);
  lit($("buy"));
  stopPlaying();
  $("tip").hidden = true;
  tell();
  remember([...TOP, ...MORE]);
  await setGround(data.floor, $("map").value);
  show();
}

function show() { // hands new marks to the 3D map
  if (!data) return;
  world?.show({ heat: style === "heat", spots: data.spots, radius: data.spot_radius, amount: p => visible(p.seconds),
    points: data.casts.map(c => ({ x: c[0], y: c[1], ax: c[2], ay: c[3], seconds: c[8] })) });
  draw();
}

function tell() {
  const who = data.base_agent ? ` with ${title(data.base_agent)}` : "";
  $("basis").textContent = data.rounds
    ? `Based on ${plural(data.rounds, "round")}${who}. Used in ${data.rounds_used} of them, across ${plural(data.matches, "match")}.`
    : data.played
      ? `The parsed matches have ${plural(data.played, "round")} like this, but nobody used this type of utility in them. Try another type above.`
      : "The parsed matches have no rounds like this. Try another map, side or filter.";
  const best = data.spots[0];
  $("short").textContent = best ? `In short: look at spot 1. They use ${title(best.ability)} there in ${about(best.rounds, best.of)}.` : "";
  $("warning").hidden = !(data.few && data.rounds);
  $("warning").textContent = `Only ${plural(data.rounds, "round")}. Treat this as a hint, not a habit.`;
  legend();
  showTimeline(data.timeline, time, t => { time = t; load(); });
  listSpots(data.spots, s => `Mostly ${title(s.ability)} (${title(s.agent || "unknown agent")}), ${whenText(s.when)}.`, draw);
  if (!data.spots.length && data.rounds)
    make(make($("spots"), "li"), "p", "none", "No spot was used in 3 or more rounds. Try a wider filter.");
  explain($("short"), $("basis"), $("spots"));
}
function legend() {
  $("legend").textContent = plural(data.casts.length, "cast") +
    (style === "heat" ? ". Taller and brighter means used more often." : data.aim_ok ? ". Beams show where the player was aiming." : ".");
}

function draw() {
  if (!data) return;
  if (world) return world.update();
  const m = openMap($("canvas"), data.floor, turns);
  if (!m) return;
  const g = m.g, many = data.casts.length > 500;
  view = data.casts.map(c => m.at(c[0], c[1]));
  if (style === "heat" && clock === null) heat(m);
  else {
    if (data.aim_ok) data.casts.forEach((c, i) => {
      const show = visible(c[8]);
      if (!show || (!c[2] && !c[3])) return;
      const [x, y] = view[i], [a, b] = turn(c[2], c[3], turns), way = Math.atan2(b, a), long = clock === null ? (many ? 16 : 30) : 52;
      const beam = g.createRadialGradient(x, y, 0, x, y, long);
      beam.addColorStop(0, `rgba(${SKY},${(many ? 0.28 : 0.55) * show})`);
      beam.addColorStop(1, `rgba(${SKY},0)`);
      g.fillStyle = beam;
      g.beginPath(); g.moveTo(x, y); g.arc(x, y, long, way - 0.24, way + 0.24); g.fill();
    });
    data.casts.forEach((c, i) => {
      const show = visible(c[8]);
      if (!show) return;
      g.globalAlpha = show * (many ? 0.7 : 0.95);
      dot(g, view[i][0], view[i][1], clock !== null ? 5 : many ? 2.6 : 3.8);
    });
    g.globalAlpha = 1;
  }
  markSpots(m, data.spots, data.spot_radius);
}

function heat(m) {
  if (!view.length) return;
  const c = sheet(Math.ceil(m.w / 2), Math.ceil(m.h / 2)), h = c.getContext("2d", { willReadFrequently: true });
  const reach = Math.max(260 * m.k, 7), counts = new Map();
  for (const p of data.casts) { const key = Math.floor(p[0] / 250) + "," + Math.floor(p[1] / 250); counts.set(key, (counts.get(key) || 0) + 1); }
  const each = Math.max(0.02, Math.min(0.5, 1.6 / Math.max(...counts.values())));
  for (const [x, y] of view) {
    const s = h.createRadialGradient(x / 2, y / 2, 0, x / 2, y / 2, reach);
    s.addColorStop(0, `rgba(0,0,0,${each})`); s.addColorStop(1, "rgba(0,0,0,0)");
    h.fillStyle = s; h.fillRect(x / 2 - reach, y / 2 - reach, reach * 2, reach * 2);
  }
  const img = h.getImageData(0, 0, c.width, c.height), d = img.data;
  const ramp = [[45, 125, 175], [99, 197, 242], [255, 190, 85], [255, 246, 220]];
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const t = d[i + 3] / 255 * 3, a = Math.min(2, Math.floor(t)), f = t - a;
    for (let j = 0; j < 3; j++) d[i + j] = ramp[a][j] + (ramp[a + 1][j] - ramp[a][j]) * f;
    d[i + 3] = Math.min(235, d[i + 3] * 4);
  }
  h.putImageData(img, 0, 0);
  m.g.drawImage(c, 0, 0, m.w, m.h);
}

function hover(e) {
  if (style === "heat" && clock === null) return;
  if (world) view = world.screen();
  const [best, mx, my, width] = nearest(e, view, i => visible(data.casts[i][8]) > 0);
  if (best < 0) return showTip(best);
  const [, , , , player, agent, ability, round, seconds] = data.casts[best];
  showTip(best, mx, my, width, `${title(ability)} by ${player} (${title(agent)}), round ${round}, ` +
    (seconds === null ? "buy phase" : `${Math.round(seconds)} seconds in`));
}

function setStyle(s) {
  style = s;
  $("dots").setAttribute("aria-pressed", s === "dots");
  $("heat").setAttribute("aria-pressed", s === "heat");
  if (data) { legend(); show(); }
}

async function start() {
  options = await getOptions();
  if (!options) return;
  const busiest = options.teams.reduce((a, b) => b.rounds > a.rounds ? b : a);
  fill("team", [["", "any team"], ...options.teams.map(t => [t.id, t.name])], given.get("team") ?? busiest.id);
  fill("category", [...options.categories.map(c => [c, c.toLowerCase()]), ["", "any ability"]], given.get("category"));
  fillMaps(given.get("map"));
  fill("side", SIDES, given.get("side"));
  fill("buy", BUYS, given.get("buy"));
  for (const id of ["agent", "player", "ability", "comp", "patch"]) fill(id, [["", "Any"]]);
  $("team").onchange = () => { fillMaps($("map").value); for (const id of ["agent", "player", "ability", "comp"]) $(id).value = ""; load(); };
  $("category").onchange = () => { for (const id of ["agent", "ability"]) $(id).value = ""; load(); };
  for (const id of ["map", "side", ...MORE]) $(id).onchange = load;
  $("clear").onclick = () => { for (const id of MORE) $(id).value = ""; time = ""; load(); };
  $("dots").onclick = () => setStyle("dots");
  $("heat").onclick = () => setStyle("heat");
  $("rotate").onclick = () => {
    if (world) return world.rotate();
    turns = (turns + 1) % 4; $("tip").hidden = true; draw(); };
  foldFilters();
  startMap(draw, e => { if (data) hover(e); });
  load();
}
start();
