"use strict";
let options, team = "", map = "", data, step = 0, turns = 0, view = [], asked = 0;
const TOOL = { Recon: "scouting", Flashes: "a flash", "Damage and stall": "a damage ability", Smokes: "a smoke" };
const teamName = () => options.teams.find(t => t.id === team).name;
const tenth = (n, of) => Math.round(10 * n / of);
const inTen = (n, of) => { const t = tenth(n, of); return t === 0 ? "almost never" : t === 10 ? "nearly always" : `${t} in 10 rounds`; };

// ---- the menu: first a team, then a map
function pickTeam() {
  $("menu").hidden = false;
  $("menu-title").textContent = "Who are we playing?";
  $("menu-help").textContent = "Pick a team to see their habits and what to do about them.";
  $("menu-back").hidden = true;
  $("search").hidden = options.teams.length < 13;
  const list = () => {
    const word = $("search").value.trim().toLowerCase();
    $("tiles").replaceChildren(...options.teams.filter(t => t.name.toLowerCase().includes(word)).sort((a, b) => a.us - b.us || b.rounds - a.rounds).map(t => {
      const b = document.createElement("button");
      b.type = "button";
      if (t.us) b.className = "us";
      make(b, "b", "", t.name);
      make(b, "span", "", t.us ? "That's us. See what opponents see" : plural(t.rounds, "round") + " to learn from");
      b.onclick = () => { team = t.id; pickMap(); };
      return b;
    }));
    const last = store.get("last");
    if (!word && last && options.maps[last.team]?.includes(last.map)) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "again";
      make(b, "b", "", options.teams.find(t => t.id === last.team).name);
      make(b, "span", "", `Carry on with ${title(last.map)}`);
      b.onclick = () => { ({ team, map } = last); $("menu").hidden = true; load(); };
      $("tiles").prepend(b);
    }
    if (!$("tiles").children.length) make($("tiles"), "p", "", "No team has that name. Check the spelling, or load more matches.");
  };
  $("search").oninput = list;
  list();
}
function pickMap() {
  $("menu").hidden = false;
  $("menu").scrollTop = 0;
  $("search").hidden = true;
  $("menu-back").hidden = false;
  $("menu-title").textContent = "Which map?";
  $("menu-help").textContent = `Maps ${teamName()} has played. More rounds means a more reliable plan.`;
  const played = options.map_rounds[team];
  $("tiles").replaceChildren(...options.maps[team].map(m => mapTile(m, plural(played[m], "round"), options.thumbs[m], () => { map = m; $("menu").hidden = true; load(); })));
}
// ---- the plan: each point becomes one step
async function load() {
  const mine = ++asked;
  const res = await fetch("/api/brief?" + new URLSearchParams({ team, map }));
  if (mine !== asked) return;
  if (!res.ok) { pickTeam(); return; }
  data = await res.json();
  store.set("last", { team, map });
  const q = new URLSearchParams({ team, map });
  history.replaceState(null, "", "?" + q);
  document.querySelectorAll("nav a").forEach(a => { a.href = a.pathname + "?" + q; });
  $("versus").hidden = $("plan").hidden = false;
  $("who").textContent = data.us ? `Our habits on ${title(map)}` : `Playing ${teamName()} on ${title(map)}`;
  await setGround(data.floor, map);
  go(0);
}

function words(p) {
  const s = p.spot, us = data.us, they = us ? "We" : "They", at = p.where ? ` ${p.where}` : "";
  if (p.type === "spot") {
    const name = title(s.ability), defending = p.side === "defender", a = p.answers, b = a?.best, l = a?.lineup;
    const when = s.when === "setup" ? "before the round starts" : `about ${s.when} seconds in`;
    if (defending) return {
      tab: us ? "Our trap" : "Their trap", label: name,
      head: us ? `We ${p.n / p.of >= 0.7 ? "nearly always" : p.n / p.of >= 0.4 ? "often" : "sometimes"} trap this spot` : `Watch out for a trap here`,
      line: `${s.players[0]} (${title(s.agent)}) puts a ${name} here${at ? "," + at : ""}, ${when}. ${meaning(s.ability) || ""}`,
      act: us ? "Put it somewhere else some of the time. Opponents can plan for this spot."
        : b ? `Use ${TOOL[b.tool]} on this spot before walking in, such as ${title(b.ability)}. Teams that did won ${percent(b.won, b.of)}% of those rounds, against ${percent(b.rest_won, b.rest_of)}% without.`
        : a?.rounds >= 10 && a.won / a.rounds < 0.45 ? `Attack somewhere else if you can. Teams that faced this trap won only ${percent(a.won, a.rounds)}% of those rounds.`
        : "Check this spot with an ability before anyone walks in.",
      more: l && !us ? `The blue line shows where ${l.players[0]} (${title(l.agent)}) has thrown ${title(l.ability)} at this spot from.` : "",
      link: ["/utility", { category: p.kind, side: p.side }, "See every ability they use when defending"],
    };
    return {
      tab: us ? "Our attack" : "Their attack", label: name,
      head: `${they} ${p.n / p.of >= 0.4 ? "often" : "sometimes"} use ${name} from here when attacking`,
      line: `${s.players[0]} (${title(s.agent)}) stands here${at ? "," + at : ""}, ${when}. ${meaning(s.ability) || ""}`,
      act: us ? "Do this from other places too, so it doesn't give our attack away." : `When you see the ${name}, expect an attack close to here and get ready to help.`,
      more: "", link: ["/utility", { category: p.kind, side: p.side }, "See every ability they use when attacking"],
    };
  }
  if (p.type === "operator") {
    const rare = p.n / p.of < 0.25, who = p.who?.player;
    return {
      tab: us ? "Our sniper" : "Their sniper", label: rare ? "" : `${who}'s sniper spot`,
      head: rare ? `${they} rarely use the big sniper` : us ? `Everyone knows ${who} is our sniper` : `${who} is their sniper`,
      line: rare ? `The Operator kills with one body shot, but ${they.toLowerCase()} seldom buy it on this map.`
        : `${title(p.who.agents[0])} with an Operator, a rifle that kills with one body shot.${s ? ` When defending, often${at || " here"}.` : ""}`,
      act: us ? "Let someone else hold it now and then, or hold a different angle." : rare ? "You can cross long, open lanes with less fear."
        : "Block their view with a smoke before crossing long, open lanes, and don't peek alone.",
      more: "These rounds are full buys only, when the team could afford everything. The blue lines are kills made from this spot.", link: ["/operator", {}, "See every sniper kill on this map"],
    };
  }
  if (p.type === "habit") return {
    tab: us ? "How we die" : "How they die", label: "",
    head: p.more ? `${they} die alone more than most teams` : `${they} stay closer together than most teams`,
    line: `The blocks show how many of ${us ? "our" : "their"} deaths happen more than 20 metres from the nearest teammate. A lone death is answered only ${Math.round(p.traded_alone * 100)}% of the time, and a death near a teammate ${Math.round(p.traded_near * 100)}%.`,
    act: us ? (p.more ? "Move in pairs: whoever goes first needs a teammate within 8 metres to answer." : "Keep it up, but spread out when you hear grenades.")
      : p.more ? "Look for the player who stands alone and attack with two. It's an easy lead." : "Killing one of them brings the next one at once. Hit them together with abilities, and fall back after a kill.",
    more: "This one covers all their maps. The marks are their lone deaths on this map.", link: ["/players", {}, "See their players"],
  };
  const more = p.n / p.of - (p.others.of ? p.others.n / p.others.of : 0);
  return {
    tab: us ? "Our money" : "Their money", label: "",
    head: more > 0.05 ? `${they} still buy guns after losing` : more < -0.05 ? `${they} save up after losing` : "Their spending is normal",
    line: `After losing a round, a team can buy guns anyway or save for later. The blocks show how often ${they.toLowerCase()} buy.`,
    act: us ? "Opponents can guess our next buy from this." : more > 0.05 ? "After we win a round, stay careful. They'll often be back with real guns."
      : more < -0.05 ? "After we win a round, expect weaker guns. Keep our distance and don't lose good guns to them." : "Nothing special to plan for. Check each round on Guess their buy.",
    more: "This one covers all their maps.", link: ["/radar", {}, "Practice guessing their buys"],
  };
}

function go(i) {
  step = i;
  const p = data.points[i];
  $("steps").replaceChildren(...data.points.map((q, j) => {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", j === i);
    b.textContent = words(q).tab;
    b.onclick = () => go(j);
    return b;
  }));
  $("proof").hidden = $("back").hidden = $("next").hidden = !p;
  if (!p) {
    $("headline").textContent = "Not enough rounds to find a habit";
    $("line").textContent = `Only ${plural(data.rounds, "round")} of ${teamName()} on ${title(map)} are loaded.`;
    $("often").replaceChildren();
    $("do-head").textContent = "What to do";
    $("do-text").textContent = "Pick another map, or load more of their matches.";
    world?.show({ spots: [], points: [], radius: data.spot_radius, amount: () => 1 });
    return;
  }
  const w = words(p);
  $("headline").textContent = w.head;
  $("line").textContent = w.line.trim();
  $("often").className = "blocks";
  $("often").replaceChildren();
  blocks(data.us ? "Us" : "This team", p.n, p.of, false);
  if (p.others.of >= 8) blocks("Other teams", p.others.n, p.others.of, true);
  $("do-head").textContent = data.us ? "How to fix it" : "What to do";
  $("do-text").textContent = w.act;
  if (w.more && p.type === "spot") make($("do-text"), "span", "def", " " + w.more);
  $("back").disabled = i === 0;
  $("next").textContent = i < data.points.length - 1 ? "Next" : "Another map";
  explain($("line"), $("do-text"));
  const l = !data.us && p.answers?.lineup;
  let marks = (p.marks || []).map(m => ({ seconds: 0, ...m }));
  if (p.type === "operator") // only the kills made from this spot, so the picture stays readable
    marks = w.label && p.spot ? marks.filter(m => m.kind === "kill" && Math.hypot(m.x - p.spot.x, m.y - p.spot.y) <= data.spot_radius).slice(-12) : [];
  if (l) marks.push({ kind: "kill", x: l.x, y: l.y, x2: p.spot.x, y2: p.spot.y, seconds: 0 });
  shownMarks = marks;
  picked = -1;
  world?.show({ spots: p.spot && w.label ? [{ ...p.spot, label: w.label }] : [], radius: data.spot_radius, points: marks, amount: () => 1 });
  world?.focus(p.spot && w.label ? 0 : -1);
  draw();
}
let shownMarks = [];

function blocks(name, n, of, small) {
  const box = $("often"), t = tenth(n, of);
  make(box, "span", "", name);
  const row = make(box, "div", "ten" + (small ? " small" : ""));
  row.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 10; i++) make(row, "i", i < t ? "on" : "");
  make(box, small ? "span" : "b", "", (step >= 0 && data.points[step].type === "habit") ? inTen(n, of).replace("rounds", "deaths") : inTen(n, of));
}

function proof() {
  const p = data.points[step], w = words(p), a = p.answers, box = $("evidence");
  box.replaceChildren();
  make(box, "h2", "", "The proof");
  make(box, "p", "", `${data.us ? "We" : teamName()} ${p.type === "habit" ? `died alone in ${p.n} of ${plural(p.of, "death")}` : `did this in ${p.n} of ${plural(p.of, "round")}`} (${percent(p.n, p.of)}%).` +
    (p.others.of ? ` Other teams in the same league: ${p.others.n} of ${p.others.of} (${percent(p.others.n, p.others.of)}%).` : ""));
  if (p.of < 20) make(box, "p", "", "That's a small number of rounds, so treat it as a hint.");
  if (a?.rounds) {
    make(box, "p", "", `Attackers won ${a.won} of the ${plural(a.rounds, "round")} where this spot was trapped.`);
    for (const t of a.tried) make(box, "p", "", `With ${TOOL[t.tool]} aimed at it: won ${t.won} of ${t.of}. Without: ${t.rest_won} of ${t.rest_of}.`);
    if (a.tried.length) make(box, "p", "note", "This shows what went together, not what caused the wins. We estimate what was aimed at the spot from where the player stood and looked.");
  }
  if (p.with?.of) make(box, "p", "", `Full buys won with the Operator: ${p.with.won} of ${p.with.of}. Without it: ${p.without.won} of ${p.without.of}.`);
  const seen = (p.forward || []).filter(f => f.of >= 3);
  if (seen.length) make(box, "p", "", "How often the sniper pushes forward: " + seen.map(f => `${percent(f.forward, f.of)}% ${{ early: "in the first 20 seconds", mid: "from 20 to 40 seconds", late: "after that" }[f.time]}`).join(", ") + ".");
  if (w.more) make(box, "p", "", w.more);
  const link = make(make(box, "p"), "a", "", w.link[2]);
  link.href = w.link[0] + "?" + new URLSearchParams({ team, map, ...w.link[1] });
  closer(box, "Close");
  box.showModal();
}

function draw() {
  if (!data) return;
  if (world) return world.update();
  const m = openMap($("canvas"), data.floor, turns);
  if (!m) return;
  const p = data.points[step];
  view = shownMarks.map(c => m.at(c.x, c.y));
  for (const [x, y] of view) dot(m.g, x, y, 3.8);
  if (p?.spot) markSpots(m, [p.spot], data.spot_radius);
}

async function start() {
  options = await getOptions();
  if (!options) return;
  startMap(draw, () => {});
  $("change").onclick = pickTeam;
  $("menu-back").onclick = pickTeam;
  $("back").onclick = () => go(step - 1);
  $("next").onclick = () => step < data.points.length - 1 ? go(step + 1) : pickMap();
  $("proof").onclick = proof;
  $("evidence").onclick = e => { if (e.target === $("evidence")) $("evidence").close(); };
  $("rotate").onclick = () => { if (world) return world.rotate(); turns = (turns + 1) % 4; draw(); };
  document.addEventListener("keydown", e => {
    if (!data?.points.length || !$("menu").hidden || document.querySelector("dialog[open]") || e.target.closest("input, select")) return;
    if (e.key === "ArrowRight" && step < data.points.length - 1) go(step + 1);
    if (e.key === "ArrowLeft" && step > 0) go(step - 1);
  });
  team = given.get("team") || "";
  map = given.get("map") || "";
  if (options.maps[team]?.includes(map)) load();
  else if (options.maps[team]) pickMap();
  else { team = ""; pickTeam(); }
}
start();
