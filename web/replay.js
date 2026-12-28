"use strict";
const WHYS = ["Walked into them", "Hit from the side", "Went in alone", "Lost a fair fight", "Holding the site"];
const FIX = {
  "Walked into them": "Stop before each corner and look at one angle at a time. Use an ability to check first.",
  "Hit from the side": "Before you settle, ask which way someone could come from behind. Ask a teammate to watch it.",
  "Went in alone": "Wait for a teammate within a few steps, so someone can answer if you die.",
  "Lost a fair fight": "Your position was fine. This is aim practice: keep your crosshair at head height where they'll appear.",
  "Holding the site": "Move after your first shot or kill. Good players aim at the last place they saw you.",
};
let options, name = "", map = "", floor = [], side = "defender", moments = [], waiting = null, report = null, focus = null;
const video = $("video"), clock2 = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

// ---- 1. the video, which is opened here and never sent anywhere
function open(file) {
  if (!file) return;
  if (!file.type.startsWith("video/") && !/\.(mkv|mp4|mov|webm|avi)$/i.test(file.name)) {
    $("add-problem").textContent = "That isn't a video. Choose the recording of your match.";
    return;
  }
  $("add-problem").textContent = "";
  name = `${file.name}|${file.size}`;
  video.src = URL.createObjectURL(file);
  video.onerror = () => {
    $("add").hidden = false;
    $("choose").hidden = $("work").hidden = true;
    $("add-problem").textContent = "Your browser can't play this file. Save or convert it as MP4 (H.264) and add it again.";
  };
  const saved = store.get("replay:" + name);
  $("add").hidden = true;
  if (saved && options.thumbs[saved.map]) { moments = saved.moments; side = saved.side; begin(saved.map); return; }
  moments = [];
  $("choose").hidden = false;
  $("tiles").replaceChildren(...options.all_maps.map(m => mapTile(m, "", options.thumbs[m], () => begin(m))));
}

// ---- 2. marking fights
async function begin(m) {
  map = m;
  $("choose").hidden = true;
  $("work").hidden = false;
  floor = (await (await fetch("/api/ground?" + new URLSearchParams({ map }))).json()).floor;
  setSide(side);
  refresh();
}
const save = () => store.set("replay:" + name, { map, side, moments });

function setSide(s) {
  side = s;
  $("def").setAttribute("aria-pressed", s === "defender");
  $("att").setAttribute("aria-pressed", s === "attacker");
  save();
}
function mark(kind) {
  video.pause();
  waiting = { kind, t: video.currentTime };
  report = focus = null;
  $("whys").hidden = true;
  refresh();
}
function place(e) {
  if (!waiting) return;
  const box = $("canvas").getBoundingClientRect(), m = openMap($("canvas"), floor, 0), [cx, cy] = m.at(0, 0);
  const y = (e.clientX - box.left - cx) / m.k, x = -(e.clientY - box.top - cy) / m.k;
  if (!floor.some(([a, b]) => Math.hypot(a * 100 + 50 - x, b * 100 + 50 - y) < 500)) { $("hint").textContent = "That's outside the map. Click on the lit floor, where you were standing."; draw(); return; }
  const moment = { ...waiting, side, x: Math.round(x), y: Math.round(y), why: "" };
  moments.push(moment);
  moments.sort((a, b) => a.t - b.t);
  waiting = null;
  save();
  refresh();
  if (moment.kind === "kill") { video.play(); return; }
  $("hint").textContent = "What happened? One click, or skip it.";
  $("whys").hidden = false;
  $("whys").replaceChildren(...[...WHYS, "Skip"].map(w => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = w;
    b.onclick = () => { moment.why = w === "Skip" ? "" : w; $("whys").hidden = true; save(); refresh(); video.play(); };
    return b;
  }));
}

function refresh() {
  const deaths = moments.filter(m => m.kind === "death").length;
  $("hint").textContent = waiting ? "Now click the map where you were." : moments.length ? "Keep watching. Press D or K at the next fight." : "Press play. When you die press D, and when you get a kill press K.";
  document.querySelector(".mini").classList.toggle("ask-here", !!waiting);
  $("count").textContent = moments.length ? `${plural(deaths, "death")}, ${plural(moments.length - deaths, "kill")}` : "Nothing marked yet";
  $("undo").hidden = !moments.length;
  $("insights").disabled = moments.length < 3;
  $("insights").textContent = moments.length < 3 ? `Mark ${3 - moments.length} more` : report ? "Back to marking" : "See what to fix";
  $("moments").hidden = !!report;
  $("report").hidden = !report;
  $("moments").replaceChildren(...moments.map((m, i) => {
    const li = document.createElement("li");
    make(li, "span", "", `${m.kind === "death" ? "Died" : "Got a kill"} ${m.side === "defender" ? "defending" : "attacking"}${m.why ? `. ${m.why}` : ""}`);
    clip(li, m.t);
    const x = make(li, "button", "", "Remove");
    x.type = "button";
    x.onclick = () => { moments.splice(i, 1); save(); refresh(); };
    return li;
  }));
  draw();
}
function clip(parent, t) {
  const b = make(parent, "button", "", `Watch ${clock2(t)}`);
  b.type = "button";
  b.onclick = () => { video.currentTime = Math.max(0, t - 5); video.play(); };
}

function draw() {
  if (!floor.length || $("work").hidden) return;
  const m = openMap($("canvas"), floor, 0), g = m?.g;
  if (!m) return;
  g.font = "600 13px 'Saira Condensed', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  for (const p of atlas[map] || []) {
    const [x, y] = m.at(p.x, p.y), w = g.measureText(p.text).width + 12;
    g.fillStyle = p.kind === "site" ? "#dbe7eb" : "rgba(7,13,18,.75)"; g.fillRect(x - w / 2, y - 10, w, 20);
    g.fillStyle = p.kind === "site" ? "#070d12" : "#a5bfca"; g.fillText(p.text, x, y + 1);
  }
  for (const s of moments) {
    const [x, y] = m.at(s.x, s.y);
    if (s.kind === "kill") { dot(g, x, y, 5.5); continue; }
    g.strokeStyle = CORAL; g.lineWidth = 3; g.beginPath();
    g.moveTo(x - 5, y - 5); g.lineTo(x + 5, y + 5); g.moveTo(x + 5, y - 5); g.lineTo(x - 5, y + 5); g.stroke();
  }
  for (const r of report?.repeats || []) {
    const [x, y] = m.at(r.x, r.y);
    g.strokeStyle = AMBER; g.lineWidth = focus === r ? 5 : 2.5; g.beginPath(); g.arc(x, y, Math.max(800 * m.k, 16), 0, 7); g.stroke();
  }
}

// ---- 3. what to fix
async function analyse() {
  if (report) { report = null; refresh(); return; }
  video.pause();
  const q = moments.map(({ kind, side: s, x, y, t, why }) => ({ kind, side: s, x, y, t: Math.round(t), why }));
  const res = await fetch("/api/replay?" + new URLSearchParams({ map, moments: JSON.stringify(q) }));
  if (!res.ok) { $("hint").textContent = "That didn't work. Check that the app is still running, then try again."; return; }
  report = await res.json();
  const box = $("report");
  box.replaceChildren();
  const add = (heading, text, tip, times, target) => {
    const d = make(box, "div", "fix");
    make(d, "h3", "", heading);
    make(d, "p", "", text);
    if (tip) make(d, "p", "try", tip);
    if (times?.length) { const c = make(d, "div", "clips"); times.slice(0, 6).forEach(t => clip(c, t)); }
    if (target) d.onpointerenter = () => { focus = target; draw(); };
    return d;
  };
  const doing = s => s === "defender" ? "defending" : "attacking";
  const learn = (d, p) => {
    if (!p.best) return;
    const line = make(d, "p", "", `Learn from ${p.best.name} (${title(p.best.agent)}), who got ${plural(p.best.kills, "kill")} from here and died ${plural(p.best.deaths, "time")}. `), a = make(line, "a", "", "Open their profile");
    a.href = "/players?" + new URLSearchParams({ team: p.best.team_id, map, player: p.best.id, side: p.side });
  };
  for (const r of report.repeats) {
    const rate = r.pros.of ? r.pros.won / r.pros.of : 0, known = r.pros.of >= 8;
    const d = add(`You died here ${r.n} times`, `When ${doing(r.side)}${r.where ? `, ${r.where}` : ""}.` + (known ? ` Pros won ${r.pros.won} of ${plural(r.pros.of, "fight")} from this place (${percent(r.pros.won, r.pros.of)}%).` : " We haven't seen enough pro fights here to compare."),
      !known ? "Try a different place next time and see if it changes." : rate <= 0.45 ? "Even pros struggle here. Pick another place to stand." : "This place can work. Look at how you got caught, not where you stood.", r.times, r);
    learn(d, { ...r.pros, side: r.side });
  }
  if (report.why && report.why.n >= 2) add(`Most common: ${report.why.what.toLowerCase()}`, `${report.why.n} of the ${report.why.of} deaths you explained.`, FIX[report.why.what], report.why.times);
  const { attacker: a, defender: b } = report.sides;
  if (a.kills + a.deaths >= 3 && b.kills + b.deaths >= 3) {
    const ra = a.kills / (a.kills + a.deaths), rb = b.kills / (b.kills + b.deaths), weak = ra < rb ? "attacking" : "defending";
    if (Math.abs(ra - rb) >= 0.15) add(`Work on ${weak}`, `Attacking: ${plural(a.kills, "kill")}, ${plural(a.deaths, "death")}. Defending: ${plural(b.kills, "kill")}, ${plural(b.deaths, "death")}.`, "Look at those rounds first. That's where you have the most to gain.");
  }
  const single = report.risky.filter(m => !report.repeats.some(r => Math.hypot(r.x - m.x, r.y - m.y) < 800));
  for (const m of single.slice(0, 2)) add("A risky place to fight", `At ${clock2(m.t)} you died ${doing(m.side)}${m.where ? ` ${m.where}` : ""}. Pros won only ${m.pros.won} of ${m.pros.of} fights from there.`, "Avoid standing here, or use an ability before you do.", [m.t]);
  if (!box.children.length) add("No clear pattern yet", "Your deaths are in different places, for different reasons.", "Mark a full match. Patterns usually need 10 or more deaths.");
  if (moments.length < 12) make(box, "p", "note", `From ${plural(moments.length, "moment")}. Mark a full match for advice you can trust.`);
  explain(box);
  refresh();
  $("hint").textContent = "Point at a tip to see it on the map. Press Watch to see the clip.";
}

async function start() {
  options = await getOptions();
  if (!options) return;
  $("file").onchange = e => open(e.target.files[0]);
  for (const kind of ["dragover", "dragleave", "drop"]) $("drop").addEventListener(kind, e => { e.preventDefault(); $("drop").classList.toggle("over", kind === "dragover"); if (kind === "drop") open(e.dataTransfer.files[0]); });
  $("def").onclick = () => setSide("defender");
  $("att").onclick = () => setSide("attacker");
  $("died").onclick = () => mark("death");
  $("killed").onclick = () => mark("kill");
  $("fast").onclick = () => { video.playbackRate = { 1: 1.5, 1.5: 2, 2: 1 }[video.playbackRate] || 1; $("fast").textContent = `Speed ${video.playbackRate}x`; };
  $("canvas").onclick = place;
  $("undo").onclick = () => { if (waiting) waiting = null; else moments.pop(); $("whys").hidden = true; report = null; save(); refresh(); };
  $("insights").onclick = analyse;
  document.addEventListener("keydown", e => {
    if ($("work").hidden || document.querySelector("dialog[open]") || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const key = e.key.toLowerCase();
    if (key === "d") mark("death");
    if (key === "k") { e.preventDefault(); mark("kill"); }
    if (key === "escape" && waiting) { waiting = null; refresh(); }
  });
  new ResizeObserver(draw).observe($("canvas"));
}
start();
