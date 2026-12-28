"use strict";
const FILTERS = ["team", "weapon", "map", "side", "buy", "patch"];
const WINDOWS = { early: "First 20 seconds", mid: "20 to 40 seconds", late: "After 40 seconds" };
let options, data, turns = 0, view = [], asked = 0;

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
  lit($("buy"));
  $("tip").hidden = true;
  tell();
  draw();
}

function fact(heading) {
  const box = make($("facts"), "div", "fact");
  make(box, "h3", "", heading);
  return box;
}
function row(box, name, n, of) {
  const r = make(box, "div", "row");
  make(r, "span", "", name);
  make(r, "span", "", `${n} of ${of}`);
  make(make(r, "div", "bar"), "i").style.width = percent(n, of) + "%";
}

function tell() {
  const gun = title($("weapon").value), d = data;
  $("facts").replaceChildren();
  $("spots").replaceChildren();
  $("warning").hidden = !(d.few && d.rounds);
  $("warning").textContent = `Only ${plural(d.rounds, "round")}. Treat this as a hint, not a habit.`;
  $("head").textContent = !d.rounds ? "The parsed matches have no rounds like this. Try another map, side or filter."
    : d.held ? `How often they hold the ${gun}` : `Nobody held the ${gun} in these ${plural(d.rounds, "round")}`;
  if (!d.held) return;

  const often = make($("facts"), "div", "fact");
  shareLine(often, d.held, d.rounds);
  if (d.full.of) make(often, "p", "", `On full buys: ${d.full.held} of ${d.full.of} (${percent(d.full.held, d.full.of)}%).`);

  const who = fact("Who holds it");
  for (const p of d.players) row(who, `${p.player} (${p.agents.map(title).join(", ")})`, p.rounds, d.held);
  if (d.changes.of) make(who, "p", "", `Changed hands in ${d.changes.n} of ${plural(d.changes.of, "back-to-back round")} with it.`);

  const push = fact("How often the holder plays forward");
  if (d.forward.length) {
    for (const f of d.forward) row(push, WINDOWS[f.time], f.forward, f.of);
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
  $("spots").replaceChildren(...d.spots.map((s, i) => spotItem(s, i, `${title(whenText(s.when))}.`)));
}

function draw() {
  if (!data) return;
  const m = openMap($("canvas"), data.floor, turns);
  view = [];
  if (!m) {
    const c = $("canvas"), g = c.getContext("2d");
    g.fillStyle = "#51656e"; g.font = "18px 'Segoe UI', sans-serif"; g.textAlign = "center";
    g.fillText("Choose one map to see positions", c.clientWidth / 2, c.clientHeight / 2);
    return;
  }
  const g = m.g;
  view = data.marks.map(p => m.at(p.x, p.y));
  g.lineWidth = 1.5;
  data.marks.forEach((p, i) => {
    const [x, y] = view[i];
    if (p.kind === "kill" && p.x2 !== null && p.y2 !== null) {
      const [a, b] = m.at(p.x2, p.y2);
      g.strokeStyle = "rgba(27,85,196,.35)"; g.beginPath(); g.moveTo(x, y); g.lineTo(a, b); g.stroke();
    }
    if (p.kind === "seen") { g.strokeStyle = "#51656e"; g.beginPath(); g.arc(x, y, 3.5, 0, 7); g.stroke(); }
  });
  data.marks.forEach((p, i) => {
    const [x, y] = view[i];
    if (p.kind === "kill") { g.fillStyle = "#1b55c4"; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
    if (p.kind === "death") {
      g.strokeStyle = "#c8203a"; g.lineWidth = 2.5; g.beginPath();
      g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4); g.moveTo(x + 4, y - 4); g.lineTo(x - 4, y + 4); g.stroke();
    }
  });
  markSpots(m, data.spots, data.spot_radius);
}

function hover(e) {
  const tip = $("tip"), box = $("canvas").getBoundingClientRect(), mx = e.clientX - box.left, my = e.clientY - box.top;
  let best = -1, near = 12;
  view.forEach(([x, y], i) => { const d = Math.hypot(x - mx, y - my); if (d < near) { near = d; best = i; } });
  tip.hidden = best < 0;
  if (best < 0) return;
  const p = data.marks[best];
  tip.textContent = `${p.player} ${{ kill: "got a kill", death: "died", seen: "used an ability" }[p.kind]}, round ${p.round}` +
    (p.seconds === null ? "" : `, ${Math.round(p.seconds)} seconds in`);
  tip.style.left = Math.max(0, Math.min(mx + 14, box.width - 235)) + "px";
  tip.style.top = Math.max(0, my - 54) + "px";
}

async function start() {
  options = await getOptions();
  if (!options) return;
  const busiest = options.teams.reduce((a, b) => b.rounds > a.rounds ? b : a);
  fill("team", [["", "any team"], ...options.teams.map(t => [t.id, t.name])], busiest.id);
  fill("weapon", ["operator", "odin", "marshal", "outlaw"].map(w => [w, title(w)]));
  fillMaps();
  fill("side", SIDES);
  fill("buy", BUYS);
  fill("patch", [["", "Any"]]);
  $("team").onchange = () => { fillMaps($("map").value); load(); };
  for (const id of ["weapon", "map", "side", "buy", "patch"]) $(id).onchange = load;
  $("clear").onclick = () => { $("buy").value = $("patch").value = ""; load(); };
  $("rotate").onclick = () => { turns = (turns + 1) % 4; $("tip").hidden = true; draw(); };
  $("canvas").onpointermove = hover;
  $("canvas").onpointerleave = () => { $("tip").hidden = true; };
  new ResizeObserver(draw).observe($("canvas"));
  load();
}
start();
