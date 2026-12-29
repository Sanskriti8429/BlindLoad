"use strict";
const FILTERS = ["team", "weapon", "map", "side", "player", "agent", "comp", "buy", "patch"];
const SPAN = { early: "First 20 seconds", mid: "20 to 40 seconds", late: "After 40 seconds" };
let options, data, time = "", turns = 0, view = [], asked = 0;

function fillMaps(value) {
  const maps = options.maps[$("team").value] || options.all_maps;
  fill("map", [...maps.map(m => [m, title(m)]), ["", "every map"]], value);
}

async function load() {
  const mine = ++asked, q = new URLSearchParams();
  for (const id of FILTERS) if ($(id).value) q.set(id, $(id).value);
  let fresh;
  try {
    const res = await fetch("/api/operator?" + q);
    if (!res.ok) throw new Error();
    fresh = await res.json();
  } catch {
    $("head").textContent = "The app stopped answering. Start it again with: python app/server.py";
    return;
  }
  if (mine !== asked) return;
  data = fresh;
  fill("patch", [["", "Any"], ...data.patches.map(p => [p, p])], $("patch").value);
  for (const id of ["player", "agent"]) {
    const kept = $(id).value, list = data.choices[id].map(c => [c.value, `${id === "agent" ? title(c.value) : c.value} (${c.count})`]);
    if (kept && !list.some(([v]) => v === kept)) list.unshift([kept, `${id === "agent" ? title(kept) : kept} (0)`]);
    fill(id, [["", "Any"], ...list], kept);
  }
  fillComps(data.comps);
  lit($("buy"));
  time = "";
  stopPlaying();
  $("tip").hidden = true;
  tell();
  explain($("short"), $("facts"), $("spots"));
  remember(FILTERS);
  await setGround(data.floor, $("map").value);
  world?.show({ spots: data.spots, radius: data.spot_radius, amount: shown,
    points: data.marks });
  $("legend").hidden = !data.floor.length;
  draw();
}

function showBars() { // here the time bar only chooses which marks the map shows
  showTimeline(data.timeline, time, t => { time = t; showBars(); draw(); });
}
const shown = p => (time && windowOf(p.seconds) !== time ? 0 : visible(p.seconds));

function fact(heading) {
  const box = make($("facts"), "div", "fact");
  make(box, "h3", "", heading);
  return box;
}
function row(box, name, n, of) {
  const r = make(box, "div", "row");
  make(r, "span", "", name);
  make(r, "span", "", of ? `${percent(n, of)}%, ${n} of ${of}` : "not seen");
  make(make(r, "div", "bar"), "i").style.width = percent(n, of) + "%";
}

function tell() {
  const gun = title($("weapon").value), d = data;
  $("facts").replaceChildren();
  listSpots([], null, draw);
  showBars();
  $("warning").hidden = !(d.few && d.rounds);
  $("warning").textContent = `Only ${plural(d.rounds, "round")}. Treat this as a hint, not a habit.`;
  $("head").textContent = !d.rounds ? "The parsed matches have no rounds like this. Try another map, side or filter."
    : d.held ? `How often they hold the ${gun}` : `Nobody held the ${gun} in these ${plural(d.rounds, "round")}`;
  const lead = d.players[0];
  $("short").textContent = d.held ? `In short: they have it in ${about(d.held, d.rounds)}, and ${lead.player} is the one to watch.` : "";
  if (!d.held) return;

  const often = make($("facts"), "div", "fact");
  shareLine(often, d.held, d.rounds);
  if (d.full.of) make(often, "p", "", `On full buys: ${d.full.held} of ${d.full.of} (${percent(d.full.held, d.full.of)}%).`);

  const who = fact("Who holds it");
  for (const p of d.players) row(who, `${p.player} (${p.agents.map(title).join(", ")})`, p.rounds, d.held);
  if (d.changes.of) make(who, "p", "", `Changed hands in ${d.changes.n} of ${plural(d.changes.of, "back-to-back round")} with it.`);

  const push = fact("Forward or patient?");
  const [early, middle] = d.forward;
  if (early?.of >= 3 && middle?.of >= 3)
    make(push, "p", "", `${lead.player === d.players.at(-1).player || lead.rounds / d.held > 0.8 ? lead.player : "The holder"} plays forward ${percent(early.forward, early.of)}% of the time in the first 20 seconds, and ${percent(middle.forward, middle.of)}% from 20 to 40 seconds.`);
  if (d.forward.length) {
    for (const f of d.forward) row(push, SPAN[f.time], f.forward, f.of);
    make(push, "p", "note", "Out of rounds where we saw the holder in that time. Forward means over 5 metres past where defenders set up in the buy phase.");
  } else make(push, "p", "", d.forward_note);

  const res = fact("What it wins them");
  make(res, "p", "", `${plural(d.kills, "kill")} with it, ${d.opening_kills} of them the first kill of the round.` +
    (d.later ? ` ${d.later} came from someone who picked it up later.` : ""));
  make(res, "p", "", `The holder was the first to die in ${plural(d.opening_deaths, "round")}.`);
  if (d.full_with.of && d.full_without.of)
    make(res, "p", "", `Full buys won: ${d.full_with.won} of ${d.full_with.of} with it, ${d.full_without.won} of ${d.full_without.of} without.`);

  if (!d.spots.length) return;
  fact("Where the holder keeps turning up");
  listSpots(d.spots, s => `${title(whenText(s.when))}.`, draw);
}

function draw() {
  if (!data) return;
  $("pick-map").hidden = !!data.floor.length;
  if (world) return world.update();
  const m = openMap($("canvas"), data.floor, turns);
  view = [];
  if (!m) return;
  const g = m.g;
  view = data.marks.map(p => m.at(p.x, p.y));
  data.marks.forEach((p, i) => { // lines first, so they stay under the marks
    if (p.kind !== "kill" || p.x2 === null || p.y2 === null || !shown(p)) return;
    const [x, y] = view[i], [a, b] = m.at(p.x2, p.y2), line = g.createLinearGradient(x, y, a, b);
    line.addColorStop(0, `rgba(${SKY},.9)`); line.addColorStop(1, `rgba(${SKY},.12)`);
    g.globalAlpha = shown(p); g.strokeStyle = line; g.lineWidth = clock === null ? 1.6 : 3;
    g.beginPath(); g.moveTo(x, y); g.lineTo(a, b); g.stroke();
  });
  data.marks.forEach((p, i) => {
    const [x, y] = view[i], show = shown(p);
    if (!show) return;
    g.globalAlpha = show;
    if (p.kind === "seen") { g.strokeStyle = "#c4d6dc"; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.stroke(); }
    if (p.kind === "kill") dot(g, x, y, 5.5);
    if (p.kind === "death") {
      g.strokeStyle = CORAL; g.lineWidth = 2.5; g.beginPath();
      g.moveTo(x - 5, y - 5); g.lineTo(x + 5, y + 5); g.moveTo(x + 5, y - 5); g.lineTo(x - 5, y + 5); g.stroke();
    }
  });
  g.globalAlpha = 1;
  markSpots(m, data.spots, data.spot_radius);
}

function hover(e) {
  if (world) view = world.screen();
  const [best, mx, my, width] = nearest(e, view, i => shown(data.marks[i]) > 0);
  if (best < 0) return showTip(best);
  const p = data.marks[best];
  showTip(best, mx, my, width, `${p.player} ${{ kill: "got a kill", death: "died", seen: "used an ability" }[p.kind]}, round ${p.round}` +
    (p.seconds === null ? "" : `, ${Math.round(p.seconds)} seconds in`));
}

async function start() {
  options = await getOptions();
  if (!options) return;
  const busiest = options.teams.reduce((a, b) => b.rounds > a.rounds ? b : a);
  fill("team", [["", "any team"], ...options.teams.map(t => [t.id, t.name])], given.get("team") ?? busiest.id);
  fill("weapon", ["operator", "odin", "marshal", "outlaw"].map(w => [w, title(w)]), given.get("weapon"));
  fillMaps(given.get("map"));
  fill("side", SIDES, given.get("side"));
  fill("buy", BUYS, given.get("buy"));
  for (const id of ["player", "agent", "comp", "patch"]) fill(id, [["", "Any"]]);
  $("team").onchange = () => { fillMaps($("map").value); for (const id of ["player", "agent", "comp"]) $(id).value = ""; load(); };
  for (const id of FILTERS.slice(1)) $(id).onchange = load;
  $("clear").onclick = () => { for (const id of FILTERS.slice(4)) $(id).value = ""; load(); };
  $("rotate").onclick = () => {
    if (world) return world.rotate();
    turns = (turns + 1) % 4; $("tip").hidden = true; draw(); };
  foldFilters();
  startMap(draw, e => { if (data) hover(e); });
  load();
}
start();
