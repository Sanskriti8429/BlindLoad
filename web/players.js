"use strict";
let options, data, one = null, turns = 0, view = [], asked = 0, marks = [], spots = [];
const initials = n => n.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2).toUpperCase() || "?";
const ask = () => ({ team: $("team").value, map: $("map").value, side: $("side").value });

async function get(path, q) {
  const mine = ++asked, res = await fetch(path + "?" + new URLSearchParams(q));
  const answer = res.ok ? await res.json() : null;
  return mine === asked ? answer : undefined;
}

async function load(keep) {
  const answer = await get("/api/lineup", ask());
  if (answer === undefined) return;
  data = answer;
  remember(["team", "map", "side"]);
  await setGround(data.floor, $("map").value);
  const still = keep && data.players.some(p => p.id === keep);
  if (still) openPlayer(keep); else team();
}

function badge(parent, p) {
  const b = make(parent, "div", "badge", initials(p.name));
  b.dataset.role = p.role;
  b.setAttribute("aria-hidden", "true");
}

function show(newSpots, newMarks, focus) {
  spots = newSpots;
  marks = newMarks;
  picked = -1;
  world?.show({ spots, points: marks, radius: data.spot_radius, amount: () => 1 });
  world?.focus(focus);
  draw();
}

function team() { // everyone at once, each where they usually play
  one = null;
  const panel = $("panel"), side = SIDES.find(([v]) => v === $("side").value)[1];
  panel.replaceChildren();
  make(panel, "h2", "", $("team").selectedOptions[0].text);
  if (!data.players.length) { make(panel, "p", "", "No rounds like this are loaded. Try another map or side."); show([], [], -1); return; }
  make(panel, "p", "def", `Where each player spends most of their time when ${side}. Click one to open their profile.`).style.marginBottom = "14px";
  for (const p of data.players) {
    const b = make(panel, "button", "who");
    b.type = "button";
    badge(b, p);
    make(b, "b", "", p.name);
    make(b, "em", "", `${p.kills} kills, ${p.deaths} deaths`);
    make(b, "span", "", `${title(p.agent)}. ${p.style}`);
    b.onclick = () => openPlayer(p.id);
  }
  const placed = data.players.filter(p => p.spots[0]);
  show(placed.map(p => ({ ...p.spots[0], label: p.name })), placed.map(p => ({ kind: "stand", role: p.role, agent: p.agent, name: p.name, x: p.spots[0].x, y: p.spots[0].y, ay: 1, seconds: 0 })), -1);
  $("legend").textContent = "Each figure stands at that player's most used spot";
}

const HOW = {
  "Sniper": "They often hold the Operator. Don't cross long lanes in front of them without a smoke.",
  "First into fights": "They start fights early. Be ready for them, and have a teammate close to answer.",
  "Waits for the right moment": "They let others go first. Expect them late in the round, and check behind you.",
  "Plays a bit of everything": "They don't lean one way. Go by their favorite places below.",
};

async function openPlayer(id) {
  const p = await get("/api/player", { ...ask(), player: id });
  if (!p) return;
  one = p;
  const panel = $("panel");
  panel.replaceChildren();
  panel.scrollTop = 0;
  const back = make(panel, "button", "", "Back to the team");
  back.type = "button";
  back.onclick = team;
  const top = make(panel, "div", "card-top");
  badge(top, p);
  const names = make(top, "div");
  make(names, "h2", "", p.name);
  make(names, "p", "", `${title(p.agent)}${p.role ? `, ${p.role.toLowerCase()}` : ""}. ${p.team}`);
  const s = make(panel, "div", "stats");
  for (const [n, text] of [[p.kills, "kills"], [p.deaths, "deaths"], [p.rounds, "rounds seen"], [p.first_kills, "first kills"], [p.first_deaths, "died first"], [percent(p.sniper, p.rounds) + "%", "with sniper"]]) {
    const d = make(s, "div");
    make(d, "b", "", String(n));
    make(d, "span", "", text);
  }
  if (p.rounds < 20) make(panel, "p", "def", `Only ${plural(p.rounds, "round")}, so treat this as a hint.`);
  const style = make(panel, "div", "fact");
  make(style, "h3", "", p.style);
  make(style, "p", "", HOW[p.style]);
  if (p.spots.length) {
    const where = make(panel, "div", "fact");
    make(where, "h3", "", "Favorite places");
    p.spots.forEach((q, i) => make(where, "p", "", `${i + 1}. ${q.where ? q.where.replace(/^./, c => c.toUpperCase()) : "Marked on the map"}, seen in ${q.rounds} of ${plural(q.of, "round")}.`));
  }
  const kit = make(panel, "div", "fact");
  make(kit, "h3", "", "What they use");
  if (p.guns.length) make(kit, "p", "", "Kills with: " + p.guns.map(g => `${title(g.name)} (${g.kills})`).join(", ") + ".");
  if (p.abilities.length) make(kit, "p", "", "Abilities: " + p.abilities.map(a => title(a.name)).join(", ") + ".");
  if (p.agents.length > 1) make(kit, "p", "", "Also plays: " + p.agents.slice(1).map(a => title(a.name)).join(", ") + ".");
  explain(panel);
  show(p.spots.map((q, i) => ({ ...q, label: `${i + 1}` })), p.marks.map(m => ({ ...m, seconds: 0, at: m.seconds })), -1);
  $("legend").textContent = "Blue lines: their kills. Red crosses: where they died.";
}

function draw() {
  if (!data) return;
  if (world) return world.update();
  const m = openMap($("canvas"), data.floor, turns);
  if (!m) return;
  for (const p of marks) dot(m.g, ...m.at(p.x, p.y), 4);
  markSpots(m, spots, data.spot_radius);
}

function hover(e) {
  if (!one) return;
  view = world ? world.screen() : [];
  const [best, mx, my, width] = nearest(e, view, () => true), m = marks[best];
  if (!m) return showTip(-1);
  showTip(best, mx, my, width, `${m.kind === "kill" ? "Got a kill" : "Died"} in round ${m.round}` + (m.at === null ? "" : `, ${Math.round(m.at)} seconds in`));
}

async function start() {
  options = await getOptions();
  if (!options) return;
  const last = store.get("last"), busiest = options.teams.reduce((a, b) => !b.us && b.rounds > a.rounds ? b : a);
  const maps = value => fill("map", options.maps[$("team").value].map(m => [m, title(m)]), value);
  fill("team", options.teams.map(t => [t.id, t.name]), given.get("team") ?? last?.team ?? busiest.id);
  maps(given.get("map") ?? last?.map);
  fill("side", SIDES.slice(0, 2), given.get("side"));
  $("team").onchange = () => { maps($("map").value); load(); };
  $("map").onchange = $("side").onchange = () => load(one?.id);
  $("rotate").onclick = () => { if (world) return world.rotate(); turns = (turns + 1) % 4; draw(); };
  startMap(draw, hover);
  load(given.get("player"));
}
start();
