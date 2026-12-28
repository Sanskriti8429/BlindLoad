"use strict";
// Shared by the Utility and Operator screens.
const $ = id => document.getElementById(id);
const SIDES = [["defender", "defending"], ["attacker", "attacking"], ["", "on either side"]];
const BUYS = [["", "Any"], ["pistol", "Pistol"], ["eco", "Eco"], ["light", "Light"], ["half", "Half"], ["full", "Full"]];
const title = t => t.replace(/[-_]/g, " ").replace(/^./, c => c.toUpperCase());
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : word.endsWith("ch") ? "es" : "s"}`;
const percent = (n, of) => of ? Math.round(100 * n / of) : 0;
const lit = el => el.classList.toggle("on", !!el.closest(".narrow") && el.value !== "");

function fill(id, items, value) {
  const el = $(id);
  el.replaceChildren(...items.map(([v, text]) => new Option(text, v)));
  el.value = items.some(([v]) => v === value) ? value : items[0][0];
  lit(el);
}

function make(parent, tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  parent.append(e);
  return e;
}

function shareLine(box, n, of, unit = "round") {
  make(make(box, "p", "share", `${percent(n, of)}% `), "small", "", `${n} of ${plural(of, unit)}`);
  make(make(box, "div", "bar"), "i").style.width = percent(n, of) + "%";
}

const whenText = when => when === "setup" ? "usually in the buy phase"
  : when < 2 ? "usually as the round starts" : `usually ${when} seconds in`;

function spotItem(s, i, text) {
  const li = document.createElement("li");
  make(li, "span", "mark", String(i + 1));
  const box = make(li, "div");
  shareLine(box, s.rounds, s.of);
  make(box, "p", "", text);
  make(box, "p", "", `By ${s.players.join(" and ")}.`);
  return li;
}

// Game x and y are turned the way the in-game minimap usually shows them.
function turn(x, y, turns) {
  let p = [y, -x];
  for (let i = 0; i < turns; i++) p = [-p[1], p[0]];
  return p;
}

function openMap(canvas, cells, turns) {
  const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const g = canvas.getContext("2d");
  g.scale(dpr, dpr);
  if (!cells.length) return null;
  const floor = cells.map(([x, y]) => turn(x * 100 + 50, y * 100 + 50, turns));
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of floor) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const pad = 26, k = Math.min((w - 2 * pad) / (x1 - x0 || 1), (h - 2 * pad) / (y1 - y0 || 1));
  const ox = (w - k * (x1 - x0)) / 2, oy = (h - k * (y1 - y0)) / 2;
  g.fillStyle = "#cfd9dc";
  const cell = Math.max(100 * k * 1.6, 2);
  for (const [x, y] of floor) g.fillRect(ox + (x - x0) * k - cell / 2, oy + (y - y0) * k - cell / 2, cell, cell);
  return { g, k, at: (x, y) => { const [a, b] = turn(x, y, turns); return [ox + (a - x0) * k, oy + (b - y0) * k]; } };
}

function markSpots(m, spots, radius) {
  const g = m.g;
  spots.forEach((s, i) => {
    const [x, y] = m.at(s.x, s.y), r = Math.max(radius * m.k, 14);
    g.strokeStyle = g.fillStyle = "#c8203a"; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
    const bx = x + r * 0.71, by = y - r * 0.71;
    g.beginPath(); g.arc(bx, by, 11, 0, 7); g.fill();
    g.fillStyle = "#fff"; g.font = "600 14px Bahnschrift, 'Arial Narrow', sans-serif";
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(i + 1, bx, by + 1);
  });
}

async function getOptions() { // null, with instructions on screen, when there is no data
  const res = await fetch("/api/options"), options = await res.json();
  if (res.ok) return options;
  $("problem").textContent = options.problem;
  $("empty").hidden = false;
  $("main").hidden = true;
  document.querySelector(".ask").hidden = document.querySelector(".narrow").hidden = true;
  return null;
}
