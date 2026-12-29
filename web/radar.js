"use strict";
const NAMES = { full: "Full buy", half: "Half buy", save: "Save", pistol: "Pistol round" };
let games = [], match, expected, at = 0, shown = new Set(), turns = 0, view = [], asked = 0;

const game = () => games.find(g => g.id === $("game").value);
const now = () => match.rounds[at];
const credits = n => (n / 1000).toFixed(1) + "k";

function fillTeams(value) {
  fill("team", game().teams.map(t => [t.id, t.name]), value);
}

async function loadMatch(round) {
  const mine = ++asked;
  const res = await fetch("/api/radar?" + new URLSearchParams({ game: $("game").value, team: $("team").value, view: $("view").value }));
  if (mine !== asked) return;
  if (!res.ok) { $("call").textContent = "This match can't be forecast yet. Choose another one."; return; }
  match = await res.json();
  remember(["team"]);
  shown = new Set();
  const first = match.rounds.findIndex(r => r.forecast);
  const wanted = match.rounds.findIndex(r => r.round === round);
  go(wanted < 0 ? first : wanted);
}

async function go(i) {
  at = i;
  fill("round", match.rounds.map(r => [String(r.round), String(r.round)]), String(now().round));
  tell();
  const mine = ++asked, r = now();
  const res = await fetch("/api/radar/expect?" + new URLSearchParams({ game: $("game").value, team: $("team").value, round: r.round, buy: r.forecast?.pick || "" }));
  if (mine !== asked || !res.ok) return;
  expected = await res.json();
  await setGround(expected.floor, match.map);
  tell();
  listSpots(expected.spots, s => `Mostly ${title(s.ability)} (${title(s.agent)}), ${whenText(s.when)}.`, draw);
  explain($("spots"));
  world?.show({ spots: expected.spots, radius: expected.spot_radius, amount: () => 1,
    points: expected.casts.map(c => ({ x: c[0], y: c[1], ax: c[2], ay: c[3], seconds: c[8] })) });
  draw();
}

function tell() {
  const r = now(), team = $("team").selectedOptions[0].text, open = shown.has(at), f = r.forecast;
  $("state").textContent = `${title(match.map)}, round ${r.round}. ${team} ${r.side.startsWith("att") ? "attack" : "defend"} at ${r.score[0]}–${r.score[1]}` +
    ($("view").value === "full" ? ` with ${credits(r.money)} credits.` : ".");
  $("call").textContent = f ? `Expect a ${NAMES[f.pick].toLowerCase()}` : r.buy === "pistol" ? "Pistol round" : "No forecast for this round";
  $("chances").hidden = !f;
  if (f) {
    if (!$("chances").children.length) for (const k of ["save", "half", "full"]) {
      const c = make($("chances"), "div", "chance");
      c.dataset.buy = k;
      make(c, "i"); make(c, "b"); make(c, "span", "", NAMES[k]); make(c, "small", "", { save: "little gear", half: "some gear", full: "best gear" }[k]);
    }
    for (const c of $("chances").children) {
      const p = f.chances[c.dataset.buy];
      c.classList.toggle("best", c.dataset.buy === f.pick);
      c.children[0].style.height = 100 * p + "%";
      c.children[1].textContent = p > 0.99 ? ">99%" : p < 0.01 ? "<1%" : Math.round(100 * p) + "%"; // never claim to be certain
    }
  }
  $("result").hidden = !open || !f;
  if (open && f) {
    const right = r.buy === f.pick;
    $("result").className = right ? "" : "miss";
    $("result").replaceChildren();
    make($("result"), "strong", "", right ? `Called it: ${NAMES[r.buy].toLowerCase()}` : `Missed: it was a ${NAMES[r.buy].toLowerCase()}`);
    make($("result"), "span", "", `They carried ${credits(r.loadout)} of gear and ${r.won ? "won" : "lost"} the round.`);
  }
  $("facts").replaceChildren();
  if (f?.why.length) {
    const why = make($("facts"), "div", "fact"), list = (make(why, "h3", "", "Why"), make(why, "ul"));
    for (const w of f.why) make(list, "li", "", w + ".");
  }
  if (expected) {
    const e = expected, box = make($("facts"), "div", "fact"), side = r.side.startsWith("att") ? "attacking" : "defending";
    make(box, "h3", "", e.same_buy && f ? `What a ${NAMES[f.pick].toLowerCase()} looks like` : "What they usually do here");
    if (!e.rounds) make(box, "p", "", `No earlier rounds of ${team} ${side} on ${title(match.map)}, so there is nothing to show yet.`);
    else {
      make(box, "p", "", `From ${plural(e.rounds, "earlier round")} ${side} on ${title(match.map)}${e.same_buy ? "" : ", any buy"}.`);
      make(box, "p", "", e.operator.held ? `Operator held in ${e.operator.held} of ${e.operator.of}, mostly by ${e.operator.who.player} (${title(e.operator.who.agents[0])}).` : `No Operator in any of them.`);
      if (e.rounds < 10) make(box, "p", "note", "A small sample, so treat this as a hint.");
    }
  }
  $("legend").textContent = expected?.casts.length ? `Map: ${expected.kind.toLowerCase()} used in those earlier rounds` : "";
  const tried = [...shown].filter(i => match.rounds[i].forecast), good = tried.filter(i => match.rounds[i].buy === match.rounds[i].forecast.pick);
  $("how").textContent = (tried.length ? `${good.length} of ${tried.length} called right so far on this map. ` : "") +
    `The forecast learned only from the ${match.learned_from} matches played before this one.`;
  $("next").textContent = !open && f ? "Reveal" : at < match.rounds.length - 1 ? "Next round" : "Start again";
  explain($("state"), $("facts"), $("result"));
  strip();
}

function strip() {
  const top = Math.max(...match.rounds.map(r => r.loadout), 1);
  $("strip").replaceChildren(...match.rounds.map((r, i) => {
    const b = document.createElement("button"), known = i < at || shown.has(i);
    b.type = "button";
    b.setAttribute("aria-pressed", i === at);
    b.className = (known || i === at ? "" : "later") + (i && r.side !== match.rounds[i - 1].side ? " switch-side" : "");
    b.title = known ? `Round ${r.round}: ${NAMES[r.buy].toLowerCase()}, ${r.won ? "won" : "lost"}` : `Round ${r.round}`;
    const col = make(b, "div", "col " + (known ? r.buy : ""), known ? "" : "?");
    if (known) make(col, "i").style.height = Math.max(6, 100 * r.loadout / top) + "%";
    if (known && r.forecast && r.forecast.pick !== r.buy) col.classList.add("wrong");
    make(b, "span", "", String(r.round));
    b.onclick = () => go(i);
    return b;
  }));
}

function draw() {
  if (!expected) return;
  if (world) return world.update();
  const m = openMap($("canvas"), expected.floor, turns);
  if (!m) return;
  view = expected.casts.map(c => m.at(c[0], c[1]));
  for (const [x, y] of view) dot(m.g, x, y, 3.8);
  markSpots(m, expected.spots, expected.spot_radius);
}

function hover(e) {
  if (!expected?.casts.length) return;
  if (world) view = world.screen();
  const [best, mx, my, width] = nearest(e, view, () => true);
  if (best < 0) return showTip(best);
  const [, , , , player, agent, ability] = expected.casts[best];
  showTip(best, mx, my, width, `${title(ability)} by ${player} (${title(agent)}) in an earlier match`);
}

async function start() {
  if (!await getOptions()) return;
  const answer = await (await fetch("/api/radar/games")).json();
  games = answer.games;
  if (!games.length) {
    $("problem").textContent = `Buy Radar needs at least ${answer.needed} matches to learn from, and only ${answer.matches} are loaded.`;
    $("empty").hidden = false;
    $("main").hidden = true;
    return;
  }
  fill("game", games.map(g => [g.id, `${g.teams.map(t => t.name).join(" vs ")}, ${title(g.map)}`]));
  const mine = games.find(g => g.teams.some(t => t.id === given.get("team")));
  if (mine) $("game").value = mine.id;
  fillTeams(given.get("team"));
  fill("view", [["full", "exact credits"], ["match", "only what a viewer can see"]]);
  startMap(draw, hover);
  $("game").onchange = () => { fillTeams($("team").value); expected = null; loadMatch(); };
  $("team").onchange = () => { expected = null; loadMatch(); };
  $("view").onchange = () => loadMatch(now().round);
  $("round").onchange = () => go(match.rounds.findIndex(r => String(r.round) === $("round").value));
  $("rotate").onclick = () => { if (world) return world.rotate(); turns = (turns + 1) % 4; draw(); };
  $("next").onclick = () => {
    if (!shown.has(at) && now().forecast) { shown.add(at); tell(); }
    else if (at < match.rounds.length - 1) go(at + 1);
    else { shown = new Set(); go(match.rounds.findIndex(r => r.forecast)); }
  };
  loadMatch();
}
start();
