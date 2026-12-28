"use strict";
let options, data, turns = 0, view = [], asked = 0;
const SIDE = { defender: "defending", attacker: "attacking" };
const ICONS = {
  operator: "M2 15h7l2-4h13v3h8v2h-9l-2 4h-3l1-4h-6l-3 6H5l1-4H2z",
  money: "M17 3a12 12 0 1 0 0 24 12 12 0 0 0 0-24zm1.5 5v2c2 .3 3.4 1.400 3.600 3.200h-2.900c-.3-.7-1-1-2-1-1.200 0-1.900.4-1.900 1.100 0 2 7 .6 7 5 0 2-1.500 3.200-3.800 3.500V24h-2.600v-2.200c-2.400-.3-3.900-1.500-4-3.600h2.900c.2.9 1 1.300 2.300 1.300 1.300 0 2.100-.4 2.100-1.200 0-2.200-7-.7-7-4.900 0-1.800 1.400-3 3.700-3.400V8z",
};

async function load() {
  const mine = ++asked, team = $("team").value;
  const res = await fetch("/api/brief?" + new URLSearchParams({ team, map: $("map").value }));
  if (mine !== asked) return;
  if (!res.ok) { $("head").textContent = "There is nothing on this team and map yet. Choose another map."; return; }
  data = await res.json();
  remember(["team", "map"]);
  $("tip").hidden = true;
  tell();
  showMaps();
  world?.ground(data.floor);
  world?.show({ spots: spots(), radius: data.spot_radius, amount: () => 1,
    points: data.casts.map(c => ({ x: c[0], y: c[1], ax: c[2], ay: c[3], seconds: c[8] })) });
  draw();
}
const spots = () => data.points.filter(p => p.spot).map(p => p.spot);
const teamName = () => $("team").selectedOptions[0].text;

function write(p) { // the words for one point
  const s = p.spot, map = title($("map").value), more = p.n / p.of - (p.others.of ? p.others.n / p.others.of : 0);
  if (p.type === "spot") {
    const defending = p.side === "defender", who = s.players[0];
    return {
      heading: defending ? `${title(s.ability)} waiting for you` : `${p.n / p.of >= 0.4 ? "They often" : "They sometimes"} use ${title(s.ability)} from here when attacking`,
      text: `When ${SIDE[p.side]}, ${who} (${title(s.agent)}) ${defending ? "uses it" : "stands here"} in ${about(p.n, p.of)}, ${whenText(s.when)}.`,
      idea: defending ? "Don't walk in blind. Clear this spot with an ability first, or attack somewhere else."
        : "When you see it, an attack may be coming nearby. Be ready to help your teammates.",
      link: ["/utility", { category: p.kind, side: p.side }, `See everything they do ${SIDE[p.side]}`],
    };
  }
  if (p.type === "operator") {
    const rare = p.n / p.of < 0.25, less = !rare && p.others.of >= 8 && more < -0.15;
    return {
      heading: rare ? "They rarely use the Operator" : less ? "They use the Operator less than most teams" : `Watch out for ${p.who.player}'s Operator`,
      text: rare ? `On full buys here they have it in ${about(p.n, p.of)}.`
        : `On full buys here they have it in ${about(p.n, p.of)}, mostly ${p.who.player} on ${title(p.who.agents[0])}.`,
      idea: rare ? "You can take long lanes with less fear of a one-shot kill." : "Smoke long, straight lanes before crossing them, and never peek alone.",
      link: ["/operator", {}, "See where they hold it"],
    };
  }
  return {
    heading: more > 0.05 ? "They keep buying after a loss" : more < -0.05 ? "They like to save after a loss" : "Normal spending after a loss",
    text: `After losing a round, they still buy guns in ${about(p.n, p.of)}, on any map.`,
    idea: more > 0.05 ? "Don't relax after winning a round. They'll often be back with real guns."
      : more < -0.05 ? "After you win a round, expect weaker guns. Keep your distance and don't give any away." : "Use Buy Radar to check each round as it comes.",
    link: ["/radar", {}, "Try to call their buys"],
  };
}

function tell() {
  $("head").textContent = `${teamName()} on ${title($("map").value)}`;
  $("basis").textContent = `From ${plural(data.rounds, "round")} in ${plural(data.matches, "match")}. They won ${data.won} of them.`;
  picked = -1;
  let number = 0;
  $("spots").replaceChildren(...data.points.map((p, i) => {
    const li = document.createElement("li"), w = write(p), has = !!p.spot;
    li.className = "point";
    if (has) make(li, "span", "mark", String(++number));
    else {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      svg.setAttribute("viewBox", "0 0 34 30"); svg.setAttribute("class", "icon"); svg.setAttribute("aria-hidden", "true");
      path.setAttribute("d", ICONS[p.type]); path.setAttribute("fill", "currentColor");
      svg.append(path); li.append(svg);
    }
    const box = make(li, "div");
    make(box, "h3", "", w.heading);
    shareLine(box, p.n, p.of);
    if (p.others.of >= 8) {
      make(box.querySelector(".bar"), "em").style.left = percent(p.others.n, p.others.of) + "%";
      make(box, "p", "versus", `Other teams: ${percent(p.others.n, p.others.of)}%`);
    }
    make(box, "p", "", w.text);
    if (has && meaning(p.spot.ability)) make(box, "p", "def", meaning(p.spot.ability));
    make(box, "p", "idea", w.idea);
    if (p.of < 20) make(box, "p", "def", `Only ${plural(p.of, "round")}, so treat this as a hint.`);
    const [path, extra, text] = w.link, a = make(box, "a", "", text);
    a.href = path + "?" + new URLSearchParams({ team: $("team").value, map: $("map").value, ...extra });
    if (has) {
      li.tabIndex = 0;
      const pick = () => {
        picked = picked === i ? -1 : i;
        world?.focus(picked);
        [...$("spots").children].forEach((e, j) => e.classList.toggle("picked", j === picked));
        draw();
      };
      li.onclick = e => { if (!e.target.closest("a")) pick(); };
      li.onkeydown = e => { if (e.target === li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pick(); } };
    }
    return li;
  }));
  if (!data.points.length) make(make($("spots"), "li"), "p", "none", "Not enough rounds on this map to find a habit. Try one of their other maps below.");
  $("legend").textContent = data.casts.length ? "Pins: traps when defending, smokes when attacking" : "";
  explain($("spots"));
}

function showMaps() {
  const played = options.map_rounds[$("team").value] || {};
  $("maps").replaceChildren(...(options.maps[$("team").value] || []).map(m => {
    const b = document.createElement("button");
    b.type = "button";
    b.setAttribute("aria-pressed", m === $("map").value);
    make(b, "b", "", title(m));
    b.append(plural(played[m], "round"));
    b.onclick = () => { $("map").value = m; load(); };
    return b;
  }));
}

function draw() {
  if (!data) return;
  if (world) return world.update();
  const m = openMap($("canvas"), data.floor, turns);
  if (!m) return;
  view = data.casts.map(c => m.at(c[0], c[1]));
  for (const [x, y] of view) dot(m.g, x, y, 3.8);
  markSpots(m, spots(), data.spot_radius);
}

function hover(e) {
  if (!data) return;
  if (world) view = world.screen();
  const [best, mx, my, width] = nearest(e, view, () => true);
  if (best < 0) return showTip(best);
  const [, , , , player, agent, ability, round] = data.casts[best];
  showTip(best, mx, my, width, `${title(ability)} by ${player} (${title(agent)}), round ${round}`);
}

function fillMaps(value) { fill("map", options.maps[$("team").value].map(m => [m, title(m)]), value); }

async function start() {
  options = await getOptions();
  if (!options) return;
  const busiest = options.teams.reduce((a, b) => b.rounds > a.rounds ? b : a);
  fill("team", options.teams.map(t => [t.id, t.name]), given.get("team") ?? busiest.id);
  fillMaps(given.get("map"));
  $("team").onchange = () => { fillMaps($("map").value); load(); };
  $("map").onchange = load;
  $("rotate").onclick = () => { if (world) return world.rotate(); turns = (turns + 1) % 4; draw(); };
  startMap(draw, hover);
  await load();
  welcome();
}
start();
