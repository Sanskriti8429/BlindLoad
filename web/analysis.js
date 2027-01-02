"use strict";
/* The analysis beside a match: how the round was won, every fight hit by hit, what could have
   been done, what each player did, and the match as a whole. Facts come from /api/fights and /api/report. */
let facts = null, report = null, pane = "round", fightNo = 0, scope = "round", wantedFacts = 0;
const PANES = [["round", "Round"], ["fight", "Fight"], ["players", "Players"], ["abilities", "Abilities"], ["match", "Match"]];
const WAYS = { opponentEliminated: "by killing the whole team", bombExploded: "with the spike", bombDefused: "by defusing the spike", timeExpired: "on time" };
const KIND = { Flashes: ["Flash", "#ffe9a8"], Smokes: ["Smoke", "#a9bbdd"], Recon: ["Recon", "#6fc8ff"], "Damage and stall": ["Damage", "#ff9a5c"], "Traps and placed utility": ["Trap or placed", "#6fe0ac"], "Movement, healing and other": ["Movement or other", "#c9d2e4"] };
const points = v => Math.round(Math.abs(v) * 100), pts = v => plural(points(v), "point"), share = v => `${Math.round(v * 100)}%`;
const names = list => list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0] || "";
const who = id => round?.who[id]?.name || report?.players.find(p => p.id === id)?.name || "Somebody";
const sideOf = id => round.who[id] ? side(round.who[id]) : "attacker";
const PART = { head: "head", body: "body", leg: "leg" };
// The same mistakes the coach looks for, said about a team
const TEAM = {
  unused: ["Die before using abilities", "before the player had used any ability that round", "Plan one ability for the first fight of every round."],
  casting: ["Caught using abilities", "within 2 seconds of the player using an ability", "Use abilities from behind a wall, and let a teammate hold the angle."],
  alone: ["Fight too far apart", "more than 20 metres from the nearest teammate", "Move in pairs, within about 8 metres."],
  untraded: ["Deaths go unanswered", "without a teammate killing the killer within 5 seconds", "Call out the fight first, and have two players look at the same angle."],
  stayed: ["Stay after a kill", "within 3 seconds of their own kill, from the same spot", "Move behind cover after every kill."],
  ahead: ["Give away leads", "alone while the team had more players alive", "With more players alive, regroup and let the other team come."],
  first: ["Lose the first fight", "as the first player of the round", "Let an ability go in before the first player."],
  crowded: ["Get surrounded", "with more enemies than teammates nearby", "Fall back and hold one narrow angle."],
};

async function loadFacts(n) { // the round can be watched before this has arrived
  const mine = ++wantedFacts;
  facts = null; fightNo = 0;
  drawPane();
  const res = await fetch("/api/fights?" + new URLSearchParams({ game: game.id, round: n }));
  if (mine !== wantedFacts) return;
  facts = res.ok ? await res.json() : { ready: false, fights: [], players: [], casts: [], before: [], line: [], teams: [] };
  drawPane();
}
async function loadReport() {
  const id = game.id, res = await fetch("/api/report?" + new URLSearchParams({ game: id }));
  if (res.ok && id === game.id) { report = await res.json(); report.game = id; drawPane(); }
}
function openPane(name) { pane = name; if (name !== "fight") clearFight(true); drawPane(); }

function drawPane() {
  const shown = cut ? "fight" : pane, box = $("study");
  if (box.hidden) { box.hidden = false; world?.refit(); }
  const tabs = $("panes");
  if (!tabs.children.length) for (const [id, name] of PANES) { const b = make(tabs, "button", "", name); b.type = "button"; b.dataset.id = id; b.onclick = () => { if (cut) { endCut(); Sound.hush(); } openPane(id); if (id === "fight" && facts?.fights.length) choose(fightNo, false); draw(); }; }
  for (const b of tabs.children) b.setAttribute("aria-pressed", b.dataset.id === shown);
  const body = $("pane"), top = body.dataset.shown === shown + number ? body.scrollTop : 0;
  body.replaceChildren();
  body.dataset.shown = shown + number;
  if (!facts && shown !== "match") { make(body, "p", "quiet", "Studying this round. The first time takes a few seconds, because the coach learns from all matches first."); return; }
  if (facts && !facts.hits && facts.ready) note(body);
  ({ round: roundPane, fight: fightPane, players: playersPane, abilities: abilitiesPane, match: matchPane })[shown](body);
  body.scrollTop = top;
}
function note(body) { const p = make(body, "p", "warn", "Hits, health and unused abilities need one more read of your match files. Stop the app and run: "); make(p, "code", "", "python core/parse_match.py --again"); }
const button = (parent, text, act, cls = "") => { const b = make(parent, "button", cls, text); b.type = "button"; b.onclick = act; return b; };
const fightAt = i => facts.fights.findIndex(f => f.i === i);

// ---- the round
function roundPane(body) {
  const { teams, story, fights } = facts, w = facts.winner, winner = teams[w], loser = teams[1 - w];
  make(body, "h2", "", winner ? `${winner.name} win round ${number}` : `Round ${number}`);
  if (winner) make(body, "p", "lead", `${winner.side === "attacker" ? "Attacking" : "Defending"}, ${WAYS[facts.how] || ""}. ${winner.value !== null && loser.value !== null ? `Their gear was worth ${winner.value.toLocaleString("en")} against ${loser.value.toLocaleString("en")}.` : ""}`);
  if (facts.line.length > 1) chart(body);
  if (story.fixes?.length) {
    make(body, "h3", "", `What ${loser.name} could have done`);
    for (const f of story.fixes) {
      const d = make(body, "div", "fix-row"), k = fights[fightAt(f.i)];
      make(d, "b", "", f.what);
      make(d, "p", "", f.why);
      const row = make(d, "div", "foot");
      button(row, `Watch ${mmss(f.t)}`, () => choose(fightAt(f.i), true));
      make(row, "small", "", `${k ? who(k.victim) + "'s death cost" : "Cost"} ${pts(f.cost)} of win chance`);
    }
  }
  const o = story.opening, turn = story.turn, list = [];
  if (o) list.push(`${who(o.killer)} opened the round for ${teams[o.team].name} by killing ${who(o.victim)} after ${Math.round(o.t)} seconds. Pro teams win 70% of rounds after the first kill.`);
  if (turn) list.push(`Turning point at ${mmss(turn.t)}: ${turn.what === "plant" ? "the spike was planted" : turn.kill !== undefined && round.kills[turn.kill] ? `${who(round.kills[turn.kill].killer)} killed ${who(round.kills[turn.kill].victim)}` : "a kill"}. ${winner.name} went from ${share(turn.from)} to ${share(turn.to)}.`);
  if (story.peak?.p >= 0.65) list.push(`${loser.name} was at ${share(story.peak.p)} to win at ${mmss(story.peak.t)} and still lost.`);
  if (story.trades[0] + story.trades[1]) list.push(`Kills that answered for a teammate: ${teams[0].name} ${story.trades[0]}, ${teams[1].name} ${story.trades[1]}.`);
  list.push(`Abilities used before the first kill: ${teams[0].name} ${story.early[0]}, ${teams[1].name} ${story.early[1]}.`);
  if (facts.hits) list.push(`Abilities never used: ${teams[0].name} ${story.left[0]}, ${teams[1].name} ${story.left[1]}.`);
  make(body, "h3", "", "How it went");
  const ul = make(body, "ul", "told"); list.forEach(x => make(ul, "li", "", x));
  make(body, "h3", "", "Kills");
  killList(body);
}
function killList(body) {
  const box = make(body, "div", "kills");
  fights_(box);
}
function fights_(box) {
  facts.fights.forEach((f, i) => {
    const b = button(box, "", () => choose(i, true));
    b.dataset.t = f.t;
    make(b, "small", "", mmss(f.t)); make(b, "span", sideOf(f.killer), who(f.killer)); make(b, "em", "", title(f.gun)); make(b, "span", sideOf(f.victim), who(f.victim));
    make(b, "small", "swing", f.swing ? `+${points(f.swing)}` : "");
    b.title = "Watch and study this fight";
  });
}
function chart(body) { // the first team's chance to win, moment by moment
  const W = 350, H = 118, line = facts.line, [a, b] = facts.teams, x = s => 4 + (W - 8) * Math.min(1, s / round.length), y = p => 6 + (H - 12) * (1 - p), NS = "http://www.w3.org/2000/svg";
  const head = make(body, "div", "chart-head"); make(head, "span", a.side, a.name); make(head, "small", "", "Chance to win"); make(head, "span", b.side, b.name);
  const svg = document.createElementNS(NS, "svg"), add = (tag, at, to = svg) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); to.append(e); return e; };
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "chance"); svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Chance of ${a.name} to win the round: ${line.map(q => `${mmss(q.t)} ${share(q.p)}`).join(", ")}`);
  let d = `M${x(0)} ${y(line[0].p)}`; line.slice(1).forEach(q => { d += `H${x(q.t)}V${y(q.p)}`; }); d += `H${W - 4}`;
  add("path", { d: `${d}V${H - 6}H4Z`, class: "under " + a.side }); add("path", { d: `${d}V6H4Z`, class: "under " + b.side });
  add("line", { x1: 4, x2: W - 4, y1: y(0.5), y2: y(0.5), class: "half" });
  add("path", { d, class: "chance-line" });
  for (const q of line.slice(1)) {
    const dot = add("circle", { cx: x(q.t), cy: y(q.p), r: q.what === "plant" ? 5 : 4.5, class: q.what === "plant" ? "plant" : "kill" });
    const label = add("title", {}, dot); label.textContent = q.what === "plant" ? `${mmss(q.t)} spike planted: ${a.name} ${share(q.p)}` : `${mmss(q.t)}: ${a.name} ${share(q.p)}`;
    if (q.kill !== undefined && q.kill !== null) dot.onclick = () => choose(fightAt(q.kill), true);
  }
  add("line", { x1: 0, x2: 0, y1: 0, y2: H, class: "playhead", id: "playhead" });
  body.append(svg);
  svg.dataset.w = W;
  make(body, "p", "quiet", "Orange dot: spike planted. White dots are kills: click one to study it.");
}
function followTime(time) { // called on every frame while the round plays
  const head = document.getElementById("playhead");
  if (head) { const X = 4 + 342 * Math.min(1, time / round.length); head.setAttribute("x1", X); head.setAttribute("x2", X); }
  for (const b of document.querySelectorAll("#pane .kills button")) b.classList.toggle("done", Number(b.dataset.t) <= time + 0.01);
}

// ---- one fight
function choose(i, replayIt) {
  if (i < 0) return;
  fightNo = i; pane = "fight";
  const k = round.kills[facts.fights[i].i];
  playing = false; t = facts.fights[i].t;
  if (replayIt && k) replay(k, false); else study(i);
  drawPane(); draw();
}
function studied() { return facts?.fights[fightNo]; }
function study(i, move = true) { // draws the fight on the map, seen from above
  const f = facts?.fights[i], k = f && round.kills[f.i];
  clearFight();
  if (!world || !k) return;
  const near = h => Math.abs(h.t - f.t) <= 7 && (h.on === f.victim || h.by === f.victim && h.on === f.killer) && h.t >= (f.hits[0]?.t ?? f.t) - 0.02 && h.t <= f.t + 0.06;
  const lines = (round.hits || []).filter(h => h.gun && near(h)).map(h => ({ ...h, side: sideOf(h.by) }));
  if (!lines.length) lines.push({ x: k.x, y: k.y, z: k.z, x2: k.x2, y2: k.y2, z2: k.z2, part: "body", side: sideOf(f.killer) });
  const marks = [], here = { x: k.x2, y: k.y2, z: k.z2 }, there = { x: k.x, y: k.y, z: k.z }, people = stageAt(round, Math.max(0, f.t - 0.05));
  const clear = world.seen(there, here), safe = clear ? world.cover(here, there) : null, mates = people.filter(p => !p.down && p.id !== f.victim && sideOf(p.id) === sideOf(f.victim)).sort((p, q) => Math.hypot(p.x - here.x, p.y - here.y) - Math.hypot(q.x - here.x, q.y - here.y));
  f.cover = safe; f.line = clear;
  f.watched = people.filter(p => !p.down && sideOf(p.id) !== sideOf(f.victim) && Math.hypot(p.x - here.x, p.y - here.y) < 4000 && world.seen(p, here)).length;
  if (safe) marks.push({ ...safe, kind: "cover", text: `Cover, ${Math.max(1, Math.round(safe.metres))} m` });
  if (mates[0]) lines.push({ x: here.x, y: here.y, z: here.z, x2: mates[0].x, y2: mates[0].y, z2: mates[0].z, soft: true, side: "defender" });
  marks.push({ ...here, kind: "fell", text: who(f.victim) });
  world.showStudy({ lines, marks });
  if (move) world.lookAt(k.x, k.y, k.z, k.x2, k.y2, k.z2);
  document.body.classList.add("studying");
}
function clearFight(back) { if (back && document.body.classList.contains("studying")) world?.home(); world?.clearStudy(); document.body.classList.remove("studying"); }

function fightPane(body) {
  if (!facts.fights.length) { make(body, "p", "", "Nobody was killed in this round."); return; }
  const f = studied(), a = who(f.killer), v = who(f.victim), c = f.coach, mine = sideOf(f.killer);
  const nav = make(body, "div", "fight-nav");
  button(nav, "Previous", () => choose(Math.max(0, fightNo - 1), false)).disabled = !fightNo;
  make(nav, "span", "", `Fight ${fightNo + 1} of ${facts.fights.length}, ${mmss(f.t)}`);
  button(nav, "Next", () => choose(Math.min(facts.fights.length - 1, fightNo + 1), false)).disabled = fightNo === facts.fights.length - 1;
  const h = make(body, "h2"); make(h, "span", mine, a); h.append(" kills "); make(h, "span", sideOf(f.victim), v);
  make(body, "p", "lead", [f.victim_gun && round.who[f.victim] ? `${title(f.gun)} against ${title(f.victim_gun)}` : title(f.gun), f.metres === null ? "" : plural(f.metres, "metre"), `${f.numbers[1]} against ${f.numbers[0]} alive`, f.post ? "spike planted" : ""].filter(Boolean).join(", ") + ".");
  if (!cut) button(body, "Watch it again", () => choose(fightNo, true), "go");
  if (f.hits.length) {
    const box = make(body, "div", "hits"), start = f.hits[0].t;
    for (const x of f.hits) {
      const row = make(box, "div", "hit-row " + sideOf(x.by));
      make(row, "small", "", x.t === start ? "first" : `+${(x.t - start).toFixed(2)} s`);
      make(row, "b", "", who(x.by));
      make(row, "span", x.part === "head" ? "head" : "", `${title(x.source)}${PART[x.part] ? `, ${PART[x.part]}` : ""}`);
      make(row, "strong", "", `-${x.damage}`);
      const bar = make(row, "i"); bar.style.setProperty("--hp", `${Math.max(0, Math.min(100, x.health ?? 0))}%`); bar.title = `${who(x.on)}: ${Math.round(x.health ?? 0)} health left`;
    }
    const mineHits = f.hits.filter(x => x.by === f.killer), all = mineHits.reduce((n, x) => n + x.damage, 0);
    make(body, "p", "", `${a} did ${all} damage${f.took > 0.04 ? ` in ${f.took.toFixed(1)} seconds` : " with one hit"}. ${f.back ? `${v} did ${f.back} back, and ${a} had ${Math.round(f.left_health)} health left.` : `${v} never hit back.`}`);
  }
  if (f.could.length || f.cover || f.watched > 1) {
    make(body, "h3", "", "What could have been done");
    for (const x of f.could) { const d = make(body, "div", "fix-row"); make(d, "b", "", x.what); make(d, "p", "", x.why); }
    if (f.cover || f.watched > 1) { const d = make(body, "div", "fix-row place"); make(d, "b", "", f.cover ? `Use the cover ${Math.max(1, Math.round(f.cover.metres))} ${Math.round(f.cover.metres) > 1 ? "metres" : "metre"} away` : "Leave this spot"); make(d, "p", "", [f.cover ? `The green mark on the map is the closest place ${a} couldn't see.` : "", f.watched > 1 ? `About ${f.watched} enemies could see where ${v} stood.` : ""].filter(Boolean).join(" ")); }
  } else make(body, "p", "", `Nothing stands out for ${v} here. ${a} won a fair fight.`);
  if (f.worked.length) { make(body, "h3", "", `Why ${a} won it`); const ul = make(body, "ul", "chips"); f.worked.forEach(x => make(ul, "li", "", x)); }
  const ul = [];
  if (c) ul.push(`${facts.teams.find(x => x.id === round.who[f.victim]?.team)?.name || "Their team"} went from ${share(c.before)} to ${share(c.after)} to win the round.`);
  if (f.traded) ul.push(`${who(f.traded.by)} answered after ${f.traded.after} seconds, so the numbers were even again.`); else if (f.numbers[0] > 1) ul.push("Nobody answered within 5 seconds.");
  if (f.left?.length) ul.push(`${v} died with ${names(f.left.map(title))} unused.`); else if (f.left) ul.push(`${v} had used everything.`);
  make(body, "h3", "", "What it meant"); const list = make(body, "ul", "told"); ul.forEach(x => make(list, "li", "", x));
}

// ---- the players
function partsBar(parent, parts) {
  const sum = parts[0] + parts[1] + parts[2], bar = make(parent, "div", "parts");
  ["head", "body", "leg"].forEach((n, i) => { if (parts[i]) { const s = make(bar, "i", n); s.style.flexGrow = parts[i]; s.title = `${plural(parts[i], "hit")} to the ${n}`; } });
  return sum;
}
function playersPane(body) {
  const sw = make(body, "div", "switch");
  for (const [id, text] of [["round", "This round"], ["match", "Whole match"]]) button(sw, text, () => { scope = id; drawPane(); }).setAttribute("aria-pressed", scope === id);
  const whole = scope === "match";
  if (whole && !report) { make(body, "p", "quiet", "Studying every round of this match."); return; }
  const list = whole ? report.players : facts.players, usual = (whole ? report : facts).head, teams = whole ? report.teams : facts.teams;
  make(body, "p", "quiet", "The bar shows where their bullets landed: head, body, legs. Missed shots aren't recorded.");
  for (const team of teams) {
    make(body, "h3", "", team.name);
    const heads = make(body, "div", "player heads"); for (const x of ["", "Kills", "Deaths", whole ? "Damage a round" : "Damage", "Head"]) make(heads, "small", "", x);
    for (const p of list.filter(q => q.team === team.id).sort((p, q) => q.damage - p.damage)) {
      const row = make(body, "div", "player"), name = make(row, "div");
      make(name, "b", "", p.name); make(name, "small", "", title(p.agent || ""));
      for (const x of [p.kills, whole ? p.deaths : p.died === null ? 0 : 1, !(whole ? report : facts).hits ? "" : whole ? Math.round(p.damage / p.rounds) : p.damage]) make(row, "span", "", String(x));
      const sum = p.parts.reduce((x, y) => x + y, 0), head = percent(p.parts[0], sum);
      make(row, "span", whole && sum >= 20 && head >= usual * 100 + 6 ? "good" : "", sum ? `${head}%` : "");
      partsBar(row, p.parts);
      make(row, "p", "", whole
        ? `First kills ${p.first}, first deaths ${p.first_died}. ${p.trades} kills answered for a teammate, ${p.traded} of ${p.deaths} deaths were answered. ${(p.used / p.rounds).toFixed(1)} abilities a round.`
        : [p.gun ? title(p.gun) : "", p.armor ? `${p.armor} armour` : p.armor === 0 ? "no armour" : "", `${plural(p.used, "ability").replace("abilitys", "abilities")} used`, p.left && Object.keys(p.left).length ? `unused: ${Object.entries(p.left).map(([n, c]) => title(n) + (c > 1 ? ` x${c}` : "")).join(", ")}` : ""].filter(Boolean).join(", "));
    }
  }
  if (usual) make(body, "p", "quiet", `In all loaded matches, ${share(usual)} of bullets that hit landed on the head.`);
}

// ---- the abilities
function abilitiesPane(body) {
  const own = id => facts.players.find(p => p.id === id), teams = facts.teams;
  for (const [i, x] of teams.entries()) {
    const box = make(body, "div", "team-line"); make(box, "b", x.side, x.name);
    make(box, "span", "", `${facts.story.abilities[i]} used${facts.hits ? `, ${facts.story.left[i]} never used` : ""}`);
  }
  const good = facts.casts.filter(c => c.kill?.after <= 3 || c.damage >= 40);
  make(body, "h3", "", "Abilities that paid off");
  if (good.length) good.forEach(c => castRow(body, c)); else make(body, "p", "", "No ability did much damage, or came within 3 seconds before the same player's kill.");
  const wasted = facts.players.filter(p => p.died !== null && p.left && Object.keys(p.left).length).sort((p, q) => p.used - q.used);
  if (wasted.length) {
    make(body, "h3", "", "Died with abilities unused");
    for (const p of wasted) { const d = make(body, "div", "fix-row"); make(d, "b", sideOf(p.id), `${p.name}${p.used ? "" : ", used none"}`); make(d, "p", "", Object.entries(p.left).map(([n, c]) => title(n) + (c > 1 ? ` x${c}` : "")).join(", ")); }
  }
  make(body, "h3", "", "All abilities, in order");
  if (facts.before.length) make(body, "p", "", `Placed before the round: ${facts.before.map(b => `${who(b.player)} ${Object.entries(b.abilities).map(([n, c]) => title(n) + (c > 1 ? ` x${c}` : "")).join(", ")}`).join("; ")}.`);
  facts.casts.forEach(c => castRow(body, c));
  make(body, "p", "quiet", "The data shows where a player stood and aimed, not where the ability landed.");
}
function castRow(body, c) {
  const b = button(body, "", () => { endCut(); t = Math.max(0, c.t - 0.3); playing = true; const at = round.casts.find(x => x.player === c.player && Math.abs(x.t - c.t) < 0.01); if (at) world?.lookAt(at.x, at.y, undefined, at.x, at.y, undefined, 70); draw(); run(); }, "cast"), [kind, color] = KIND[c.kind] || KIND["Movement, healing and other"];
  b.style.setProperty("--kind", color);
  b.title = "Watch this moment";
  make(b, "small", "", mmss(c.t)); make(b, "span", sideOf(c.player), who(c.player)); make(b, "b", "", title(c.ability));
  make(b, "small", "", [kind, c.damage ? `${c.damage} damage to ${names(c.hurt)}` : "", c.kill ? `killed ${who(c.kill.victim)} ${c.kill.after} s later` : ""].filter(Boolean).join(", "));
}

// ---- the whole match
function matchPane(body) {
  if (!report) { make(body, "p", "quiet", "Studying every round of this match. This takes a few seconds."); return; }
  const [a, b] = report.teams, rate = (n, of) => of ? `${percent(n, of)}%` : "none";
  make(body, "h2", "", `${game.teams[0].name} ${game.teams[0].won}, ${game.teams[1].name} ${game.teams[1].won}`);
  const table = make(body, "div", "versus-table");
  const row = (what, x, y, better = null) => { make(table, "span", better !== null && better > 0 ? "best" : "", String(x)); make(table, "small", "", what); make(table, "span", better !== null && better < 0 ? "best" : "", String(y)); };
  make(table, "b", "", a.name); make(table, "small", "", ""); make(table, "b", "", b.name);
  row("First kills", a.opened, b.opened, a.opened - b.opened);
  row("Won after the first kill", rate(a.opened_won, a.opened), rate(b.opened_won, b.opened), a.opened_won / (a.opened || 1) - b.opened_won / (b.opened || 1));
  row("Deaths answered", rate(a.answered, a.deaths), rate(b.answered, b.deaths), a.answered / (a.deaths || 1) - b.answered / (b.deaths || 1));
  row("Won after planting", rate(a.plants_won, a.plants), rate(b.plants_won, b.plants), a.plants_won / (a.plants || 1) - b.plants_won / (b.plants || 1));
  row("Abilities used a round", (a.used / a.rounds).toFixed(1), (b.used / b.rounds).toFixed(1));
  if (report.hits) row("Left unused a round", (a.left / a.rounds).toFixed(1), (b.left / b.rounds).toFixed(1));
  for (const team of report.teams) {
    const w = report.work[team.id];
    if (!w) continue;
    make(body, "h3", "", `What ${team.name} should work on`);
    for (const h of w.habits) { const d = make(body, "div", "fix-row"), x = TEAM[h.name]; make(d, "b", "", x[0]); make(d, "p", "", `${h.n} of ${h.of} deaths came ${x[1]} (${percent(h.n, h.of)}%, pros ${share(h.usual)}). ${x[2]}${h.clear ? "" : " This may still be chance."}`); }
    if (!w.habits.length) make(body, "p", "", "No mistake happens clearly more often than with other pros.");
    for (const h of w.good) make(body, "p", "well", `Good: only ${h.n} of ${h.of} deaths came ${TEAM[h.name][1]} (pros ${share(h.usual)}).`);
  }
  if (report.slipped.length) {
    make(body, "h3", "", "Rounds that slipped away");
    for (const r of report.slipped) { const team = report.teams.find(x => x.id === r.loser); button(body, `Round ${r.round}: ${team.name} had ${share(r.peak)} and lost`, () => { pane = "round"; load(r.round); }, "wide"); }
  }
  const star = [...report.players].sort((p, q) => q.value - p.value)[0];
  if (star?.value) make(body, "p", "", `Most valuable kills: ${star.name}. They added ${points(star.value)} points of win chance over the match.`);
}
