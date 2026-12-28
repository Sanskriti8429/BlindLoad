"use strict";
const BUY = { save: "Save", half: "Half buy", full: "Full buy", pistol: "Pistol round" };
// Simple outlines, one per type of gun
const SHAPES = {
  sidearm: "M34 14h42v9H56l-2 5h-8l-3 14H31l5-20h-2z", smg: "M14 16h52v-3h6v3h20v5H72v6h-8l3 15h-9l-4-15h-9l-4 12H31l5-14H26l-3 7H12z",
  shotgun: "M6 20l26-5h72v5H84v4h20v4H80v3H58v-3H42l-4 11H28l4-12-19 6H6z", rifle: "M4 17h20l3-3h32v-4h12v4h14v2h25v4H88v5H70l5 17h-10l-6-17h-9l-5 12H34l4-13H27L13 33H4z",
  sniper: "M3 21l22-4h15V9h28v6h-5v2h53v4H74v6H58l-2 8h-9l2-8H36l-4 9H22l3-9-17 5H3z", heavy: "M4 16h26v-4h36v4h12v3h36v4H78v5h-8v15H48V29H38l-4 11H24l3-13H16l-6 7H4z",
};
const KIND = { classic: "sidearm", shorty: "sidearm", frenzy: "sidearm", ghost: "sidearm", bandit: "sidearm", sheriff: "sidearm", stinger: "smg", spectre: "smg",
  bucky: "shotgun", judge: "shotgun", marshal: "sniper", outlaw: "sniper", operator: "sniper", ares: "heavy", odin: "heavy" };
const SHIELD = "M23 3l18 6v14c0 11-8 18-18 22C13 41 5 34 5 23V9z", SPARK = "M25 2L8 27h12l-4 19 20-27H23z";
const chosen = name => document.querySelector(`input[name="${name}"]:checked`).value;
const money = n => n.toLocaleString("en-US");
let teams = {};

function shape(parent, path, width) {
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), p = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", `0 0 ${width} 48`); svg.setAttribute("aria-hidden", "true");
  p.setAttribute("d", path); p.setAttribute("fill", "currentColor");
  svg.append(p); parent.append(svg);
}

function refresh() { // hides questions that don't matter for this round
  const n = Number($("round").value), kind = n === 1 || n === 13 ? "pistol" : n === 2 || n === 14 ? "second" : n >= 25 ? "overtime" : "normal";
  document.querySelectorAll("[data-hide]").forEach(e => { e.hidden = e.dataset.hide.split(" ").includes(kind); });
  if (chosen("last") === "won" || kind === "second") $("streak-field").hidden = true;
  $("amount").textContent = money(Number($("credits").value));
}
function setRound(n) {
  $("round").value = Math.max(1, Math.min(60, n || 1));
  const now = Number($("round").value);
  if (now === 1 || now === 13) $("credits").value = 800;
  if (now >= 25) $("credits").value = 5000;
  refresh();
}

async function ask(event) {
  event?.preventDefault();
  const q = { team: $("team").value, round: $("round").value, credits: $("credits").value, last: chosen("last"), their_last: chosen("their_last"),
    streak: ["2", "14"].includes($("round").value) ? "1" : chosen("streak") };
  let a = null;
  try { const res = await fetch("/api/advice?" + new URLSearchParams(q)); if (res.ok) a = await res.json(); } catch { /* handled below */ }
  const box = $("answer");
  box.replaceChildren();
  if (!a) {
    const p = make(box, "div", "because");
    make(p, "h3", "", "No answer yet");
    make(p, "p", "", "Check the round and credits. If that doesn't help, start the app again with: python app/server.py");
    closer(p, "Close");
  } else show(box, a, Number(q.round));
  box.showModal();
}

function show(box, a, round) {
  const name = teams[$("team").value] || "Teams", top = make(box, "div", "verdict");
  top.dataset.buy = a.buy;
  make(top, "h2", "", BUY[a.buy]).id = "buy-name";
  make(top, "p", "", a.why.join(" "));

  const gear = make(box, "div", "gear"), gun = make(gear, "div"), shield = make(gear, "div"), rest = make(gear, "div");
  shape(gun, SHAPES[KIND[a.gun.name] || "rifle"], 120);
  make(gun, "b", "", title(a.gun.name));
  make(gun, "span", "", (a.gun.price ? money(a.gun.price) : "Free") + (a.or.length ? `. Or ${a.or.map(g => title(g.name)).join(" or ")}` : ""));
  shape(shield, SHIELD, 46);
  make(shield, "b", "", a.shield.price ? title(a.shield.name) + " shields" : "No shields");
  make(shield, "span", "", a.shield.price ? money(a.shield.price) : "Not this round");
  shape(rest, SPARK, 46);
  make(rest, "b", "", money(a.abilities));
  make(rest, "span", "", a.keep ? `for abilities. Keep ${money(a.keep)}` : "left for abilities");

  const why = make(box, "div", "because");
  if (a.they) {
    make(why, "h3", "", `${name} will probably ${{ save: "save", half: "half buy", full: "full buy" }[a.they.pick]}`);
    for (const k of ["full", "half", "save"]) {
      const r = make(why, "div", "row" + (k === a.they.pick ? " best" : ""));
      make(r, "span", "", BUY[k]);
      make(r, "span", "", percent(a.they.chances[k], 1) + "%");
      make(make(r, "div", "bar"), "i").style.width = 100 * a.they.chances[k] + "%";
    }
    const t = a.they.team, all = a.they.all, verb = { save: "saved", half: "half bought", full: "full bought" }[a.they.pick];
    make(why, "p", "", t.of ? `In ${plural(t.of, "earlier round")} like this, ${name} ${verb} ${t.n[a.they.pick] || 0} times.` +
        (t.of < 8 ? ` That's a small number, so ${plural(all.of, "round")} from all teams were used too.` : "")
      : `Based on ${plural(all.of, "round")} like this from all teams.`).style.marginTop = "12px";
    if (a.record.of >= 10) make(why, "p", "def", `Pro teams with a ${BUY[a.buy].toLowerCase()} against a ${BUY[a.they.pick].toLowerCase()} won ${a.record.won} of ${a.record.of} rounds.`);
  }
  make(why, "p", "def", "If you survived with a better gun, keep it and spend on shields and abilities. Agree on the buy with your team first.");
  const buttons = make(why, "div", "buttons"), next = make(buttons, "button", "go", "Next round"), back = make(buttons, "button", "", "Change something");
  next.type = back.type = "button";
  next.onclick = () => { $("answer").close(); setRound(round + 1); $("credits").focus(); };
  back.onclick = () => $("answer").close();
  explain(why);
}

async function start() {
  const options = await getOptions();
  if (!options) return;
  teams = Object.fromEntries(options.teams.map(t => [t.id, t.name]));
  fill("team", [["", "I don't know (use all teams)"], ...options.teams.map(t => [t.id, t.name])], given.get("team") ?? options.teams.reduce((a, b) => b.rounds > a.rounds ? b : a).id);
  $("team").onchange = () => remember(["team"]);
  remember(["team"]);
  $("less").onclick = () => setRound(Number($("round").value) - 1);
  $("more").onclick = () => setRound(Number($("round").value) + 1);
  $("round").onchange = () => setRound(Number($("round").value));
  $("form").oninput = refresh;
  $("form").onsubmit = ask;
  $("answer").onclick = e => { if (e.target === $("answer")) $("answer").close(); };
  refresh();
}
start();
