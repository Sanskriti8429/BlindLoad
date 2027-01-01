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
  const saved = store.get("replay2:" + name);
  $("add").hidden = true;
  if (saved && options.thumbs[saved.map]) { moments = saved.moments; side = saved.side; turns = saved.turns || 0; begin(saved.map); return; }
  moments = [];
  const answer = await readAll();
  if (answer.ok) for (const m of answer.moments) moments.push({ ...m, why: "", found: true });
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
const save = () => store.set("replay2:" + name, { map, side, moments, turns });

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
// The coach's words for each mistake: what it is, what to do, and what to practise in the next match
const COACH = {
  alone: ["You fight too far from your team", "than 20 metres from your nearest teammate", "Before you look round a corner, check the minimap. If nobody is within about 8 metres, wait two seconds or go back.", "Stay within 8 metres of one teammate in every round."],
  untraded: ["Nobody answers when you die", "without a teammate killing your killer within 5 seconds", "Say where you're about to fight before you do it, and fight where a teammate can see the same enemy.", "Tell your team \"I'm going in\" before every fight."],
  stayed: ["You stay after a kill", "within 3 seconds of your own kill, from the same spot", "After a kill, move behind cover at once. The next enemy already knows where you are.", "After every kill, move before you shoot again."],
  ahead: ["You give away leads", "alone while your team had more players alive", "With more players alive, the other team has to come to you. Stay together and let them.", "When you're a player up, stop looking for fights."],
  first: ["You're often the first to die", "as the first player of the round", "Use an ability before you show yourself, or let a teammate go first and answer for them.", "Let an ability go in before you do."],
  crowded: ["You fight too many at once", "with more enemies than teammates around you", "When two or more enemies are close, fall back and hold one narrow angle.", "Count the enemies you hear. More than one means fall back."],
};
const WELL = { alone: "You stay close to your team", untraded: "Your team answers your deaths", stayed: "You move after a kill", ahead: "You protect a lead", first: "You rarely die first", crowded: "You avoid being surrounded" };
const points = v => Math.round(Math.abs(v) * 100);
function advice(e) { // one death, in the order that matters
  const c = e.coach, w = new Set(c.wrong);
  if (w.has("stayed")) return `You had a kill ${plural(Math.max(1, Math.round(e.after)), "second")} earlier and fought again from the same spot. Move first.`;
  if (c.mate !== undefined && w.has("alone")) return `Your nearest teammate was ${c.mate} metres away, so a trade was only ${points(c.trade)}% likely. With someone within 8 metres it's ${points(c.trade_close)}%.`;
  if (w.has("crowded")) return "There were more enemies than teammates around you. Fall back and make them come one at a time.";
  if (c.traded) return "A teammate killed your killer right away, so this death cost your team little. That's good team play.";
  if (c.mate !== undefined && c.traded === false) return `A teammate was ${c.mate} metres away, but nobody answered. Say where you're fighting, so they can look at the same enemy.`;
  return e.us === 1 ? "You were the last one alive, so there was nobody to help. Use the time you have and fight them one by one." : "Nothing stands out in the numbers. Watch the clip for your aim and crosshair.";
}
function coaching(box, add, c) {
  if (!c || !c.deaths && !c.kills) return;
  const talk = make(box, "div", "coach"), when = t => at_({ part: Math.floor(t / LONG), t: t % LONG });
  make(talk, "h3", "", "Your coach");
  const top = c.habits[0], net = c.won - c.lost;
  make(talk, "p", "", `${c.kills ? `Your kills were worth ${points(c.won)} points of round chance and your deaths cost ${points(c.lost)}, so you ${net >= 0 ? "helped" : "cost"} your team ${points(net)} points overall. ` : ""}${!c.enough ? `With ${plural(c.deaths, "death")} I can only talk about single fights. After ${c.needed} I start looking for habits, and a full match is best.` : top ? `Work on one thing first: ${COACH[top.name][0].replace(/^You're/, "you're").replace(/^(You|Nobody)/, w => w.toLowerCase())}.` : "No mistake stands out against the pros, so keep doing what you do and work on your aim."}`);
  for (const h of c.habits) add(COACH[h.name][0], `${h.n} of your ${h.of} deaths came ${h.name === "alone" ? "more " : ""}${COACH[h.name][1]} (${percent(h.n, h.of)}%). For pros it's ${Math.round(h.usual * 100)}%.${h.clear ? "" : " This could still be bad luck, so check it in your next match."}`, COACH[h.name][2], h.times);
  for (const g of c.good) add(WELL[g.name], `Only ${g.n} of your ${g.of} deaths came ${g.name === "alone" ? "more " : ""}${COACH[g.name][1]}. Pros: ${Math.round(g.usual * 100)}%. Keep it up.`);
  if (c.habits.length) { const d = make(box, "div", "fix"); make(d, "h3", "", "For your next match"); const ol = make(d, "ol", "goals"); c.habits.forEach(h => make(ol, "li", "", COACH[h.name][3])); }
  const deaths = report.moments.filter(m => m.coach).sort((a, b) => (b.coach.gain || 0) - (a.coach.gain || 0) || b.coach.cost - a.coach.cost).slice(0, 5);
  if (deaths.length) make(box, "h2", "", deaths.length > 1 ? "Deaths to look at first" : "This death");
  for (const m of deaths) add(`${m.us} against ${m.them}, ${m.side === "defender" ? "defending" : "attacking"}${m.post ? ", spike planted" : ""}`, `Your team's chance to win the round fell from ${points(m.coach.before)}% to ${points(m.coach.after)}% (${when(m.t)}).`, advice(m), [m.t], m);
  if (c.best) add("Your best kill", `It raised your team's chance to win the round by ${points(c.best.swing)} points, in a ${c.best.us} against ${c.best.them}.`, "", [c.best.t]);
  make(box, "p", "note", `The coach is an AI model trained on this computer with ${c.size.deaths.toLocaleString("en")} pro deaths from ${plural(c.size.matches, "match").replace("matchs", "matches")}. It knows numbers, distances, sides and the spike. It can't see aim or hear your team. Pros play as a fixed team, so ranked numbers are often a bit worse.`);
}
async function analyse() {
  if (report) { report = null; refresh(); return; }
  video.pause();
  const q = moments.filter(placed).map(({ kind, side: s, x, y, t, part, why, us, them, post, mates, foes, traded, after, moved }) => ({ kind, side: s, x, y, t: (part || 0) * LONG + Math.floor(t), why, us, them, post, mates, foes, traded, after, moved }));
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
  coaching(box, add, report.coach);
  for (const r of report.repeats) {
    const d = add(`You died here ${r.n} times`, `When ${doing(r.side)}${r.where ? `, ${r.where}` : ""}. Enemies learn a place quickly.`, "Hold it from somewhere else next time, or leave after your first shot.", r.times, r);
    learn(d, { ...r.pros, side: r.side });
  }
  if (report.why && report.why.n >= 2) add(`Most common: ${report.why.what.toLowerCase()}`, `${report.why.n} of the ${report.why.of} deaths you explained.`, FIX[report.why.what], report.why.times);
  const { attacker: a, defender: b } = report.sides;
  if (a.kills + a.deaths >= 3 && b.kills + b.deaths >= 3) {
    const ra = a.kills / (a.kills + a.deaths), rb = b.kills / (b.kills + b.deaths), weak = ra < rb ? "attacking" : "defending";
    if (Math.abs(ra - rb) >= 0.15) add(`Work on ${weak}`, `Attacking: ${plural(a.kills, "kill")}, ${plural(a.deaths, "death")}. Defending: ${plural(b.kills, "kill")}, ${plural(b.deaths, "death")}.`, "Look at those rounds first. That's where you have the most to gain.");
  }
  if (!box.children.length) add("No clear pattern yet", "The coach needs to see who was alive and how far away they were. It reads that from recordings of the replay viewer.", "Add a full match recorded there. Patterns usually need 10 or more deaths.");
  if (report.moments.length < 12) make(box, "p", "note", `From ${plural(report.moments.length, "moment")}. Add a full match for advice you can trust.`);
  explain(box);
  refresh();
  $("hint").textContent = "Press Watch to see the clip. Point at a tip to see the place on the map.";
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
