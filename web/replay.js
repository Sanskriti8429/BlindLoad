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

let files = [], part = 0, turns = 0; // several recordings can belong to one match

// ---- 1. the recordings, which are opened here and never sent anywhere
async function open(list) {
  const chosen = [...list || []].filter(f => f.type.startsWith("video/") || /\.(mkv|mp4|mov|webm|avi)$/i.test(f.name));
  if (!chosen.length) { if (list?.length) $("add-problem").textContent = "That isn't a video. Choose the recording of your match."; return; }
  files = chosen.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  $("add-problem").textContent = "";
  name = files.map(f => `${f.name}|${f.size}`).join("|");
  const saved = store.get("replay:" + name);
  $("add").hidden = true;
  if (saved && options.thumbs[saved.map]) { moments = saved.moments; side = saved.side; turns = saved.turns || 0; begin(saved.map); return; }
  moments = [];
  const answer = await readAll();
  if (answer.ok) for (const { kind, part, t, side, x, y } of answer.moments) moments.push({ kind, part, t, side, x, y, why: "", found: true });
  if (answer.ok && answer.map) {
    side = moments[0]?.side || side; turns = answer.turns; // the map lies the way the minimap does in the video
    const n = moments.filter(m => m.kind === "death").length, lost = moments.filter(m => m.x === undefined).length;
    $("found").textContent = moments.length ? `Found by BlindLoad on ${title(answer.map)}: ${plural(n, "death")} and ${plural(moments.length - n, "kill")}.${lost ? ` For ${lost} of them it couldn't see where you stood. Press "Place" to show it.` : ""} Press Watch to check them.` : `This is ${title(answer.map)}, but the kill feed shows no kill or death of the player you followed. You can still mark fights by hand.`;
    const who = document.createElement("img"); who.src = answer.name; who.alt = "The player you followed"; $("found").prepend(who);
    $("found").hidden = false;
    begin(answer.map);
    return;
  }
  $("choose-why").textContent = { stopped: "", video: "", viewer: "This doesn't look like VALORANT's replay viewer, so please mark your fights by hand. First choose the map.", shape: "Only widescreen (16:9) recordings can be read automatically, so please mark your fights by hand. First choose the map." }[answer.reason] ?? "The map couldn't be read from this recording.";
  if (answer.reason === "video") { $("add").hidden = false; $("add-problem").textContent = "Your browser can't play this file. Save or convert it as MP4 (H.264) and add it again."; return; }
  $("choose").hidden = false;
  $("tiles").replaceChildren(...options.all_maps.map(m => mapTile(m, "", options.thumbs[m], () => begin(m))));
}
async function readAll() {
  let stopped = false;
  $("reading").hidden = false; $("by-hand").onclick = () => { stopped = true; };
  const began = performance.now(), tell = (p, text) => {
    const left = (performance.now() - began) / 1000 * (1 / Math.max(p, 0.01) - 1);
    $("reading-bar").style.width = `${Math.round(p * 100)}%`;
    $("reading-text").textContent = `${text}.${p > 0.04 && left > 8 ? ` About ${left > 90 ? plural(Math.round(left / 60), "minute") : `${Math.round(left / 5) * 5} seconds`} left.` : ""}`;
  };
  tell(0, "Opening");
  try {
    const floors = Object.fromEntries(await Promise.all(options.all_maps.map(async m => [m, (await (await fetch("/api/ground?" + new URLSearchParams({ map: m }))).json()).floor])));
    return await Reader.read(files, floors, tell, () => stopped);
  } catch (e) { console.warn(e); return { ok: false, reason: e.message === "video" ? "video" : "other" }; } finally { $("reading").hidden = true; }
}
function show(i) { // puts one of the recordings on the screen
  part = i;
  if (video.src) URL.revokeObjectURL(video.src);
  video.src = URL.createObjectURL(files[i]);
  video.playbackRate = rate;
  video.onerror = () => { $("hint").textContent = "Your browser can't play this clip. Save or convert it as MP4 (H.264)."; };
  $("parts").hidden = files.length < 2;
  $("parts").replaceChildren(...files.map((_, k) => { const b = document.createElement("button"); b.type = "button"; b.textContent = `Clip ${k + 1}`; b.setAttribute("aria-pressed", k === i); b.onclick = () => show(k); return b; }));
}
let rate = 1;
const placed = m => Number.isFinite(m.x), at_ = m => `${files.length > 1 ? `clip ${(m.part || 0) + 1}, ` : ""}${clock2(m.t)}`;

// ---- 2. marking fights
async function begin(m) {
  map = m;
  $("choose").hidden = true;
  $("work").hidden = false;
  show(0);
  floor = (await (await fetch("/api/ground?" + new URLSearchParams({ map }))).json()).floor;
  setSide(side);
  refresh();
}
const save = () => store.set("replay:" + name, { map, side, moments, turns });

function setSide(s) {
  side = s;
  $("def").setAttribute("aria-pressed", s === "defender");
  $("att").setAttribute("aria-pressed", s === "attacker");
  save();
}
function mark(kind) {
  video.pause();
  waiting = { kind, t: video.currentTime, part };
  report = focus = null;
  $("whys").hidden = true;
  refresh();
}
function place(e) {
  if (!waiting) return;
  const box = $("canvas").getBoundingClientRect(), m = openMap($("canvas"), floor, turns), [cx, cy] = m.at(0, 0), [ax, ay] = m.at(1000, 0), [bx, by] = m.at(0, 1000);
  const u = e.clientX - box.left - cx, v = e.clientY - box.top - cy, n = (ax - cx) * (by - cy) - (ay - cy) * (bx - cx); // from the screen back to the map, whichever way it is turned
  const x = 1000 * (u * (by - cy) - v * (bx - cx)) / n, y = 1000 * (v * (ax - cx) - u * (ay - cy)) / n;
  if (!floor.some(([a, b]) => Math.hypot(a * 100 + 50 - x, b * 100 + 50 - y) < 500)) { $("hint").textContent = "That's outside the map. Click on the lit floor, where you were standing."; draw(); return; }
  const old = waiting.again, moment = old || { ...waiting, side, why: "" };
  moment.x = Math.round(x); moment.y = Math.round(y);
  if (!old) moments.push(moment);
  moments.sort((a, b) => (a.part || 0) - (b.part || 0) || a.t - b.t);
  waiting = null;
  save();
  refresh();
  if (old) return;
  if (moment.kind === "kill") { video.play(); return; }
  askWhy(moment);
}
function askWhy(moment) {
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
  $("hint").textContent = waiting ? "Now click the map where you were." : moments.some(m => m.found) ? "Something missing? Press D when you die or K when you get a kill." : moments.length ? "Keep watching. Press D or K at the next fight." : "Press play. When you die press D, and when you get a kill press K.";
  document.querySelector(".mini").classList.toggle("ask-here", !!waiting);
  $("count").textContent = moments.length ? `${plural(deaths, "death")}, ${plural(moments.length - deaths, "kill")}` : "Nothing marked yet";
  $("undo").hidden = !moments.length;
  const ready = moments.filter(placed).length;
  $("insights").disabled = !ready;
  $("insights").textContent = !ready ? "Nothing to compare yet" : report ? "Back to the list" : "See what to fix";
  $("moments").hidden = !!report;
  $("report").hidden = !report;
  $("moments").replaceChildren(...moments.map((m, i) => {
    const li = document.createElement("li");
    make(li, "span", "", `${m.kind === "death" ? "Died" : "Got a kill"} ${m.side === "defender" ? "defending" : "attacking"}${m.why ? `. ${m.why}` : ""}`);
    clip(li, m);
    if (!placed(m)) { const p = make(li, "button", "", "Place"); p.type = "button"; p.onclick = () => { waiting = { kind: m.kind, t: m.t, again: m }; report = null; refresh(); }; }
    if (waiting?.again === m) li.className = "here";
    const x = make(li, "button", "", "Remove");
    x.type = "button";
    x.onclick = () => { moments.splice(i, 1); save(); refresh(); };
    return li;
  }));
  draw();
}
function clip(parent, m) { // m: a moment, or its time as the server knows it
  const at = typeof m === "number" ? { part: Math.floor(m / LONG), t: m % LONG } : m, b = make(parent, "button", "", `Watch ${at_(at)}`);
  b.type = "button";
  b.onclick = () => { if (at.kind === "death" && !at.why) askWhy(at); const go = () => { video.currentTime = Math.max(0, at.t - 5); video.play(); }; if ((at.part || 0) === part) go(); else { show(at.part || 0); video.onloadedmetadata = () => { video.onloadedmetadata = null; go(); }; } };
}
const LONG = 100000; // the server only knows one time, so the clip's number goes in front

function draw() {
  if (!floor.length || $("work").hidden) return;
  const m = openMap($("canvas"), floor, turns), g = m?.g;
  if (!m) return;
  g.font = "600 13px 'Saira Condensed', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  for (const p of atlas[map] || []) {
    const [x, y] = m.at(p.x, p.y), w = g.measureText(p.text).width + 12;
    g.fillStyle = p.kind === "site" ? "#dbe7eb" : "rgba(7,13,18,.75)"; g.fillRect(x - w / 2, y - 10, w, 20);
    g.fillStyle = p.kind === "site" ? "#070d12" : "#a5bfca"; g.fillText(p.text, x, y + 1);
  }
  for (const s of moments.filter(placed)) {
    const [x, y] = m.at(s.x, s.y);
    if (s.kind === "kill") { dot(g, x, y, 5.5); continue; }
    g.strokeStyle = CORAL; g.lineWidth = 3; g.beginPath();
    g.moveTo(x - 5, y - 5); g.lineTo(x + 5, y + 5); g.moveTo(x + 5, y - 5); g.lineTo(x - 5, y + 5); g.stroke();
  }
  for (const r of [...report?.repeats || [], ...focus && !report?.repeats.includes(focus) ? [focus] : []]) {
    const [x, y] = m.at(r.x, r.y);
    g.strokeStyle = AMBER; g.lineWidth = focus === r ? 5 : 2.5; g.beginPath(); g.arc(x, y, Math.max(800 * m.k, 16), 0, 7); g.stroke();
  }
}

// ---- 3. what to fix
async function analyse() {
  if (report) { report = null; refresh(); return; }
  video.pause();
  const q = moments.filter(placed).map(({ kind, side: s, x, y, t, part, why }) => ({ kind, side: s, x, y, t: (part || 0) * LONG + Math.floor(t), why }));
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
  const inRepeat = m => report.repeats.some(r => Math.hypot(r.x - m.x, r.y - m.y) < 800), when = m => at_({ part: Math.floor(m.t / LONG), t: m.t % LONG });
  const single = report.moments.filter(m => m.kind === "death" && m.pros.of >= 8 && !inRepeat(m)).sort((a, b) => a.pros.won / a.pros.of - b.pros.won / b.pros.of);
  for (const m of single.slice(0, 3)) {
    const won = m.pros.won / m.pros.of, d = add(won <= 0.42 ? "A risky place to fight" : won >= 0.55 ? "A good place, but it went wrong" : "An even fight", `You died here ${doing(m.side)}${m.where ? `, ${m.where}` : ""} (${when(m)}). Pros won ${m.pros.won} of ${m.pros.of} fights from this place (${percent(m.pros.won, m.pros.of)}%).`,
      won <= 0.42 ? "Avoid standing here, or use an ability before you do." : won >= 0.55 ? "Watch the clip: look at how you were caught, not at where you stood." : "It could go either way. Make it uneven: bring a teammate or use an ability first.", [m.t], m);
    learn(d, { ...m.pros, side: m.side });
  }
  if (!box.children.length) add("No clear pattern yet", "We have too few pro fights from the places where you died, and no place comes back.", "Add a full match. Patterns usually need 10 or more deaths.");
  if (report.moments.length < 12) make(box, "p", "note", `From ${plural(report.moments.length, "moment")}. Add a full match for advice you can trust.`);
  explain(box);
  refresh();
  $("hint").textContent = "Point at a tip to see it on the map. Press Watch to see the clip.";
}

async function start() {
  options = await getOptions();
  if (!options) return;
  $("file").onchange = e => open(e.target.files);
  for (const kind of ["dragover", "dragleave", "drop"]) $("drop").addEventListener(kind, e => { e.preventDefault(); $("drop").classList.toggle("over", kind === "dragover"); if (kind === "drop") open(e.dataTransfer.files); });
  $("def").onclick = () => setSide("defender");
  $("att").onclick = () => setSide("attacker");
  $("died").onclick = () => mark("death");
  $("killed").onclick = () => mark("kill");
  $("fast").onclick = () => { video.playbackRate = rate = { 1: 1.5, 1.5: 2, 2: 1 }[video.playbackRate] || 1; $("fast").textContent = `Speed ${video.playbackRate}x`; };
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
