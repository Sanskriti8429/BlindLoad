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

let files = [], part = 0, turns = 0, me = null, session = null, rounds = [], tab = "coach"; // several recordings can belong to one match

// ---- 1. the recordings, which are opened here and never sent anywhere
async function open(list) {
  const chosen = [...list || []].filter(f => f.type.startsWith("video/") || /\.(mkv|mp4|mov|webm|avi)$/i.test(f.name));
  if (!chosen.length) { if (list?.length) $("add-problem").textContent = "That isn't a video. Choose the recording of your match."; return; }
  files = chosen.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  $("add-problem").textContent = "";
  name = files.map(f => `${f.name}|${f.size}`).join("|");
  const saved = store.get("replay5:" + name);
  $("add").hidden = true;
  session?.close?.(); session = null; me = null; rounds = []; tab = "coach";
  if (saved && options.thumbs[saved.map]) { ({ moments, side, me = null, rounds = [] } = saved); turns = saved.turns || 0; await begin(saved.map); if (me) await coachMe(); return; }
  moments = [];
  const answer = await readAll();
  if (answer.ok && answer.map) { await found(answer); return; }
  if (answer.ok) answer.close();
  if (answer.reason === "stopped") { $("add").hidden = false; return; }
  $("choose-why").textContent = { viewer: "This isn't a recording of VALORANT's replay viewer. Open the match there, follow yourself and record it: then the coach does everything.", shape: "The coach can only read widescreen (16:9) recordings. Record in 1920 x 1080." }[answer.reason] ?? "The map couldn't be read from this recording.";
  if (answer.reason === "video") { $("add").hidden = false; $("add-problem").textContent = "Your browser can't play this file. Save or convert it as MP4 (H.264) and add it again."; return; }
  $("choose").hidden = false;
  $("tiles").replaceChildren(...options.all_maps.map(m => mapTile(m, "", options.thumbs[m], () => begin(m))));
}
async function found(answer) { // the recording could be read: show what was found
  session = answer; turns = answer.turns; // the map lies the way the minimap does in the video
  take(answer, answer.me);
  await begin(answer.map);
  await coachMe();
}
async function coachMe() { // nothing to mark and nothing to press: the report is already there
  $("work").classList.add("auto"); document.querySelector(".film").append(document.querySelector(".mini"));
  waiting = report = null;
  $("report").replaceChildren();
  tellFound();
  await analyse();
}
function take({ moments: list, rounds: all }, i) {
  rounds = all; // the moments of one player; what was marked by hand stays
  me = { i, picture: session.players[i].picture, followed: session.players[i].followed };
  moments = [...moments.filter(m => !m.found), ...list.map(m => ({ ...m, why: "", found: true }))].sort((a, b) => (a.part || 0) - (b.part || 0) || a.t - b.t);
  side = moments[0]?.side || side;
}
function tellFound() {
  const mine = moments.filter(m => m.found), cutOff = mine.filter(m => !m.us).length, n = mine.filter(m => m.kind === "death").length;
  $("me").src = me.picture; $("me").hidden = false;
  $("found-text").textContent = mine.length ? `I watched this player on ${title(map)} and found ${plural(n, "death")} and ${plural(mine.length - n, "kill")}.${cutOff ? ` ${cutOff === 1 ? "One of them is" : `${cutOff} of them are`} cut off at the start of a clip, so I couldn't judge ${cutOff === 1 ? "it" : "them"}.` : ""}` : `This is ${title(map)}, but this player has no kill or death in the recording. Record a longer part of the match.`;
  $("found").hidden = false; $("who").hidden = true;
}
async function chooseMe() {
  if (!$("who").hidden) { $("who").hidden = true; return; }
  if (!session) { // opened again later: the names are only known after reading the recording once more
    $("work").hidden = true; video.pause();
    const answer = await readAll();
    $("work").hidden = false;
    if (!answer.ok || !answer.map) { $("found-text").textContent = "The recording couldn't be read again. Add it again to choose another player."; return; }
    session = answer;
  }
  $("who").hidden = false;
  $("who-note").textContent = "I'll remember you for next time. Players show up here once they died in the recording. Follow yourself while you record, so I see everything you do.";
  $("names").replaceChildren(...session.players.map((p, i) => {
    const b = document.createElement("button"), img = document.createElement("img");
    b.type = "button"; b.setAttribute("aria-pressed", me?.picture === p.picture); b.setAttribute("aria-label", `Player ${i + 1}, ${p.team === 1 ? "green" : "red"} team`);
    img.src = p.picture; img.alt = ""; b.append(img);
    b.onclick = async () => {
      $("names").querySelectorAll("button").forEach(x => { x.disabled = true; });
      try { const list = await session.of(i, v => { $("who-note").textContent = `Looking for this player's fights. ${Math.round(v * 100)}%`; }); store.set("my-name", p.name); endReview(); take(list, i); setSide(side); await coachMe(); }
      catch (e) { console.warn(e); $("who-note").textContent = "That didn't work. Try another name."; $("names").querySelectorAll("button").forEach(x => { x.disabled = false; }); }
    };
    return b;
  }));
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
    return await Reader.read(files, floors, tell, () => stopped, store.get("my-name") || null);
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
const save = () => store.set("replay5:" + name, { map, side, moments, turns, me, rounds });

function setSide(s) {
  side = s;
  $("def").setAttribute("aria-pressed", s === "defender");
  $("att").setAttribute("aria-pressed", s === "attacker");
  save();
}
function mark(kind) {
  if ($("work").classList.contains("auto")) return;
  video.pause();
  waiting = { kind, t: video.currentTime, part };
  report = focus = null;
  $("whys").hidden = true;
  refresh();
  seeMap();
}
function seeMap() { // the map has to be on the screen, whatever the size of the window
  if (document.fullscreenElement) document.exitFullscreen();
  const r = $("canvas").getBoundingClientRect();
  if (r.top < 0 || r.bottom > innerHeight) document.querySelector(".mini").scrollIntoView({ block: r.height > innerHeight ? "start" : "center" });
}
let clicked = null;
function place(e) {
  $("pick").hidden = true;
  if ($("work").classList.contains("auto")) return;
  if (!waiting) { // a click on the map without pressing anything first: ask what happened there
    const r = $("canvas").getBoundingClientRect();
    video.pause(); clicked = e;
    $("pick").style.left = `${Math.max(90, Math.min(r.width - 90, e.clientX - r.left))}px`; $("pick").style.top = `${Math.min(r.height - 100, e.clientY - r.top)}px`;
    $("pick").hidden = false;
    return;
  }
  const box = $("canvas").getBoundingClientRect(), m = openMap($("canvas"), floor, turns), [cx, cy] = m.at(0, 0), [ax, ay] = m.at(1000, 0), [bx, by] = m.at(0, 1000);
  const u = e.clientX - box.left - cx, v = e.clientY - box.top - cy, n = (ax - cx) * (by - cy) - (ay - cy) * (bx - cx); // from the screen back to the map, whichever way it is turned
  const x = 1000 * (u * (by - cy) - v * (bx - cx)) / n, y = 1000 * (v * (ax - cx) - u * (ay - cy)) / n;
  if (!floor.some(([a, b]) => Math.hypot(a * 100 + 50 - x, b * 100 + 50 - y) < 500)) { $("ask").hidden = false; $("ask").firstElementChild.textContent = "That's outside the map. Click on the floor."; return; }
  const old = waiting.again, moment = old || { ...waiting, side, why: "" };
  moment.x = Math.round(x); moment.y = Math.round(y);
  if (!old) moments.push(moment);
  moments.sort((a, b) => (a.part || 0) - (b.part || 0) || a.t - b.t);
  waiting = null;
  save();
  refresh();
  if (session && me) { // the recording also shows who was alive and how near they were, which the coach needs
    const kept = { part: moment.part, traded: moment.traded };
    session.facts(moment, me.i).then(f => { Object.assign(moment, old && moment.us ? { mates: f.mates ?? moment.mates, foes: f.foes ?? moment.foes } : f, kept); save(); }).catch(err => console.warn(err));
  }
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
  $("hint").hidden = $("work").classList.contains("auto");
  $("hint").textContent = waiting ? "Now click the map where you were." : moments.some(m => m.found) ? "Something missing? Stop the video at the fight and click the map where you were." : moments.length ? "Keep watching. At the next fight, press D or K, or click the map." : "Press play. At a fight, stop the video and click the map where you were.";
  document.querySelector(".mini").classList.toggle("ask-here", !!waiting);
  $("ask").hidden = !waiting; $("pick").hidden = true;
  if (waiting) $("ask").firstElementChild.textContent = waiting.kind === "death" ? "Click where you died" : "Click where you stood for the kill";
  $("count").textContent = moments.length ? `${plural(deaths, "death")}, ${plural(moments.length - deaths, "kill")}` : "Nothing marked yet";
  $("undo").hidden = !moments.length;
  const ready = moments.filter(m => placed(m) || m.us).length;
  $("insights").disabled = !ready;
  $("insights").textContent = !ready ? "Nothing to compare yet" : report ? "Back to the list" : "Show the advice";
  $("moments").hidden = !!report;
  $("report").hidden = !report;
  $("moments").replaceChildren(...moments.map((m, i) => {
    const li = document.createElement("li");
    make(li, "span", "", `${m.kind === "death" ? "Died" : "Got a kill"} ${m.side === "defender" ? "defending" : "attacking"}${m.why ? `. ${m.why}` : ""}`);
    clip(li, m);
    const p = make(li, "button", "", placed(m) ? "Move" : "Place"); p.type = "button"; p.onclick = () => { waiting = { kind: m.kind, t: m.t, again: m }; report = null; refresh(); seeMap(); };
    if (waiting?.again === m) li.className = "here";
    const x = make(li, "button", "", "Remove");
    x.type = "button";
    x.onclick = () => { moments.splice(i, 1); waiting = null; save(); refresh(); };
    return li;
  }));
  draw();
}
function clip(parent, m) { // m: a moment, or its time as the server knows it
  const at = typeof m === "number" ? { part: Math.floor(m / LONG), t: m % LONG } : m, b = make(parent, "button", "", `Watch ${at_(at)}`);
  b.type = "button";
  b.onclick = () => jump(at);
}
function jump(at) { // five seconds before it
  endReview();
  const go = () => { video.currentTime = Math.max(0, at.t - 5); video.play(); };
  if ((at.part || 0) === part) go(); else { show(at.part || 0); video.onloadedmetadata = () => { video.onloadedmetadata = null; go(); }; }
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
  unused: ["You die before using your abilities", "before you had used a single ability that round", "Use your first ability before your first fight: to look, to block a view, or to slow them down.", "Use at least one ability in every round before you fight."],
  casting: ["You're caught with an ability in your hands", "within 2 seconds of using an ability", "Use abilities from behind a wall, get your gun up, and only then step out.", "Ability first, gun up, then step out."],
  alone: ["You fight too far from your team", "than 20 metres from your nearest teammate", "Before you look round a corner, check the minimap. If nobody is within about 8 metres, wait two seconds or go back.", "Stay within 8 metres of one teammate in every round."],
  untraded: ["Nobody answers when you die", "without a teammate killing your killer within 5 seconds", "Say where you're about to fight before you do it, and fight where a teammate can see the same enemy.", "Tell your team \"I'm going in\" before every fight."],
  stayed: ["You stay after a kill", "within 3 seconds of your own kill, from the same spot", "After a kill, move behind cover at once. The next enemy already knows where you are.", "After every kill, move before you shoot again."],
  ahead: ["You give away leads", "alone while your team had more players alive", "With more players alive, the other team has to come to you. Stay together and let them.", "When you're a player up, stop looking for fights."],
  first: ["You're often the first to die", "as the first player of the round", "Use an ability before you show yourself, or let a teammate go first and answer for them.", "Let an ability go in before you do."],
  crowded: ["You fight too many at once", "with more enemies than teammates around you", "When two or more enemies are close, fall back and hold one narrow angle.", "Count the enemies you hear. More than one means fall back."],
};
const WELL = { unused: "You use your abilities before you die", casting: "You have your gun ready in fights", alone: "You stay close to your team", untraded: "Your team answers your deaths", stayed: "You move after a kill", ahead: "You protect a lead", first: "You rarely die first", crowded: "You avoid being surrounded" };
const points = v => Math.round(Math.abs(v) * 100);
const KEYS = ["C", "Q", "E", "ultimate"], ready = m => (m.own?.left || []).flatMap((n, k) => n > 0 ? [KEYS[k]] : []), both = list => list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : list[0];
function advice(e) { // one death: the reasons that matter most, and what to do instead
  const c = e.coach, w = new Set(c.wrong), near = (e.foes || []).filter(d => d <= 30).length, out = [];
  if (w.has("stayed")) out.push(`You had a kill ${plural(Math.max(1, Math.round(e.after)), "second")} earlier and fought again from the same spot. Move first.`);
  if (w.has("casting")) out.push("You had just used an ability, so your gun may not have been ready. Use it from behind a wall, then step out.");
  if (e.walked >= 8 && near) out.push(`You moved ${e.walked} metres in the last 5 seconds with ${near > 1 ? `${near} enemies` : "an enemy"} close by. ${e.side === "defender" ? "Hold your spot and let them come to you." : "Let an ability or a teammate go in first."}`);
  if (c.mate !== undefined && w.has("alone")) out.push(`Your nearest teammate was ${c.mate} metres away, so a trade was only ${points(c.trade)}% likely. With someone within 8 metres it's ${points(c.trade_close)}%.`);
  else if (w.has("crowded")) out.push("There were more enemies than teammates around you. Fall back and make them come one at a time.");
  else if (c.mate !== undefined && c.traded === false) out.push(`A teammate was ${c.mate} metres away, but nobody answered. Say where you're fighting, so they can look at the same enemy.`);
  if (w.has("unused") && ready(e).length) out.push(`You still had your ${both(ready(e))} and hadn't used any ability this round.`);
  if (c.traded) out.push("A teammate killed your killer right away, so this death cost your team little. That's good team play.");
  if (!out.length) out.push(e.us === 1 ? "You were the last one alive, so there was nobody to help. Use the time you have and fight them one by one." : "Nothing stands out in the numbers. Watch the clip for your aim and crosshair.");
  return out.slice(0, 3).join(" ");
}
const left_ = m => m.own?.clock == null ? "" : m.post ? "after the plant" : m.own.clock <= 100 ? `${clock2(100 - m.own.clock)} left` : "", title_ = m => [m.own?.n ? `Round ${m.own.n}` : "", left_(m)].filter(Boolean).join(", ");
function praise(m) { // what one kill teaches
  const o = m.own || {};
  if (o.hp <= 40) return `You came out with only ${o.hp} health. Fall back now and let a teammate take the next fight.`;
  if (m.setup) return "Ability first, then the fight. Do this more often.";
  if (m.trade) return "You were close enough to answer for your teammate. Keep that distance.";
  if (m.opening) return "First kill of the round. Now stay alive and let your team use the extra player.";
  if (o.shots >= 15) return `It took ${o.shots} bullets. Stand still and shoot in short bursts.`;
  return "";
}
function facts(m) { // what the picture showed, in short pieces
  const o = m.own || {}, out = [];
  if (m.kind === "kill") {
    if (m.opening) out.push("Opening kill"); if (m.trade) out.push("Answered for a teammate"); if (o.head) out.push("Headshot"); if (m.setup) out.push("Right after your ability");
    if (Number.isFinite(o.hp)) out.push(`${o.hp} health left`); if (o.shots) out.push(plural(o.shots, "bullet"));
  } else {
    if (o.head) out.push("Headshot");
    if (o.hurt !== undefined) out.push(o.hurt <= 0.3 ? "Dead at once, no time to react" : `${o.hurt} seconds from the first hit`);
    if (o.shots !== undefined) out.push(o.shots ? `You fired ${plural(o.shots, "bullet")}` : "You didn't fire");
    if (o.left) out.push(ready(m).length ? `Not used: ${both(ready(m))}` : "Nothing left to use");
  }
  return out;
}
const scene = m => `${m.us} against ${m.them}, ${m.side === "defender" ? "defending" : "attacking"}${m.post ? ", spike planted" : ""}`;
const fell = m => `Your team's chance to win the round fell from ${points(m.coach.before)}% to ${points(m.coach.after)}%`;
const worst = () => report.moments.filter(m => m.coach).sort((a, b) => (b.coach.gain || 0) - (a.coach.gain || 0) || b.coach.cost - a.coach.cost);

// ---- the review that plays by itself: every important death, then the best kill, with the coach's words
let tour = null;
function playReview(kills) {
  const mine = report.moments.filter(m => m.kind === "kill");
  const list = kills === true ? mine.map(m => ({ t: m.t, what: title_(m) || "Your kill", say: [...facts(m), m.swing ? `Worth ${plural(points(m.swing), "point")} of round chance` : ""].filter(Boolean).map(x => `${x}.`).join(" ") || "A clean kill.", focus: m })) : worst().slice(0, 6).sort((a, b) => a.t - b.t).map(m => ({ t: m.t, what: scene(m), say: `${fell(m)}. ${advice(m)}`, focus: m, death: true })), best = report.coach?.best;
  if (best && kills !== true) list.push({ t: best.t, what: "Your best kill", say: `It raised your team's chance to win the round by ${points(best.swing)} points, in a ${best.us} against ${best.them}.`, focus: best });
  tour = { list, i: -1, late: 0 };
  $("review").hidden = false;
  next();
}
function next() {
  clearTimeout(tour.late);
  const s = tour.list[++tour.i];
  if (!s) { endReview(); return; }
  tour.told = false; focus = s.focus; draw();
  $("review-n").textContent = `${tour.i + 1} of ${tour.list.length}`;
  $("review-what").textContent = s.what;
  $("review-say").textContent = s.death ? "Watch what happens before you die." : "Watch this one.";
  $("review-next").textContent = tour.i + 1 < tour.list.length ? "Next" : "Finish";
  const at = { part: Math.floor(s.t / LONG), t: s.t % LONG }, go = () => { video.currentTime = Math.max(0, at.t - 6); video.play().catch(() => {}); };
  tour.until = at.t + 1.5; tour.part = at.part;
  if (at.part === part) go(); else { show(at.part); video.onloadedmetadata = () => { video.onloadedmetadata = null; if (tour) go(); }; }
}
function endReview() {
  if (!tour) return;
  clearTimeout(tour.late); tour = null; focus = null;
  video.pause(); $("review").hidden = true; draw();
}
video.addEventListener("timeupdate", () => { // after the death the picture stops, and the coach explains
  if (!tour || tour.told || part !== tour.part || video.currentTime < tour.until && !video.ended) return;
  tour.told = true; video.pause();
  const s = tour.list[tour.i];
  $("review-say").textContent = s.say;
  tour.late = setTimeout(() => tour && next(), 3000 + s.say.length * 65); // long enough to read it
});

const when = t => at_({ part: Math.floor(t / LONG), t: t % LONG });
function coaching(box, add, c) {
  if (!c || !c.deaths && !c.kills) return;
  const talk = make(box, "div", "coach");
  make(talk, "h3", "", "Your coach");
  const top = c.habits[0], net = c.won - c.lost;
  make(talk, "p", "", `${c.kills ? `Your kills were worth ${points(c.won)} points of round chance and your deaths cost ${points(c.lost)}, so you ${net >= 0 ? "helped" : "cost"} your team ${points(net)} points overall. ` : ""}${!c.enough ? `So far I've seen only ${plural(c.deaths, "death")}, so I can talk about single fights. From ${c.needed} deaths on I find your habits: give me a full match.` : top ? `Work on one thing first: ${COACH[top.name][0].replace(/^You're/, "you're").replace(/^(You|Nobody)/, w => w.toLowerCase())}.` : "No mistake stands out against the pros, so keep doing what you do and work on your aim."}`);
  if (worst().length || c.best) { const b = make(box, "button", "go", "Play my review"); b.id = "play"; b.type = "button"; b.onclick = () => playReview(); }
  for (const h of c.habits) add(COACH[h.name][0], `${h.n} of your ${h.of} deaths came ${h.name === "alone" ? "more " : ""}${COACH[h.name][1]} (${percent(h.n, h.of)}%). For pros it's ${Math.round(h.usual * 100)}%.${h.clear ? "" : " This could still be bad luck, so check it in your next match."}`, COACH[h.name][2], h.times);
  for (const g of c.good) add(WELL[g.name], `Only ${g.n} of your ${g.of} deaths came ${g.name === "alone" ? "more " : ""}${COACH[g.name][1]}. Pros: ${Math.round(g.usual * 100)}%. Keep it up.`);
  const lesson = worst()[0];
  if (lesson) { make(box, "h2", "part", worst().length > 1 ? "Your most expensive death" : "Look at this death"); fight(box, lesson, `${fell(lesson)}.`, advice(lesson)); }
  const all_ = report.moments.filter(m => m.kind === "kill").length, star = report.moments.filter(m => m.kind === "kill" && m.swing).sort((a, b) => b.swing - a.swing)[0];
  if (star) { make(box, "h2", "part", all_ > 1 ? "Your best kill" : "Your kill"); fight(box, star, `It raised your team's chance to win the round by ${plural(points(star.swing), "point")}.`, praise(star)); }
  if (c.habits.length) { const d = make(box, "div", "fix"); make(d, "h3", "", "For your next match"); const ol = make(d, "ol", "goals"); c.habits.forEach(h => make(ol, "li", "", COACH[h.name][3])); }
}
function fight(box, m, text, tip) { // one kill or death with everything that was read
  const d = make(box, "div", "fix");
  make(d, "h3", "", [title_(m), scene(m)].filter(Boolean).join(". "));
  if (m.own?.photo) { const i = make(d, "img", "row"); i.src = m.own.photo; i.alt = m.kind === "kill" ? "Your kill in the kill feed" : "Your death in the kill feed"; }
  const list = facts(m); if (list.length) { const ul = make(d, "ul", "bits"); list.forEach(f => make(ul, "li", "", f)); }
  if (text) make(d, "p", "", text);
  if (tip) make(d, "p", "try", tip);
  clip(make(d, "div", "clips"), m.t);
  if (m.x !== null) d.onpointerenter = () => { focus = m; draw(); };
}
function deathsTab(box) {
  const all = worst();
  if (!all.length) { make(box, "p", "", "No death was recorded from beginning to end."); return; }
  if (all.length > 1) make(box, "p", "note", "The ones with the most to learn come first.");
  for (const m of all) fight(box, m, `${fell(m)}.`, advice(m));
}
function killsTab(box, c) {
  const all = report.moments.filter(m => m.kind === "kill" && m.us);
  if (!all.length) { make(box, "p", "", "No kill of yours is in this recording."); return; }
  const s = c?.shape, line = (what, k) => `${s[k].n} of ${s[k].of} ${what}${s[k].usual === undefined || s[k].of < 5 ? "" : ` (${percent(s[k].n, s[k].of)}%, pros ${Math.round(s[k].usual * 100)}%)`}`;
  const by = {}; all.forEach(m => { if (m.own?.n) by[m.own.n] = (by[m.own.n] || 0) + 1; });
  const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
  if (s) { const ul = make(box, "ul", "sums"); make(ul, "li", "", line("were headshots", "head")); make(ul, "li", "", `${line("opened the round", "opening")}. Pro teams win 70% of rounds after an opening kill.`); make(ul, "li", "", line("answered for a teammate", "trade")); if (s.setup.of) make(ul, "li", "", line("came within 5 seconds of your own ability", "setup")); if (top?.[1] > 1) make(ul, "li", "", `Best round: ${top[1]} kills in round ${top[0]}`); }
  const b = make(box, "button", "go", "Play my kills"); b.type = "button"; b.onclick = () => playReview(true);
  for (const m of all) fight(box, m, m.swing !== undefined ? `It raised your team's chance to win the round by ${plural(points(m.swing), "point")}.` : "", praise(m));
}
function abilitiesTab(box, c) {
  const seen = rounds.filter(r => r.seen);
  if (!seen.length) { make(box, "p", "", "Abilities can only be read while the camera follows you. Follow yourself in the replay viewer and record again."); return; }
  const rows = KEYS.map((name, k) => ({ name, had: seen.filter(r => r.had[k] > 0).length, used: seen.filter(r => r.used[k] > 0).length, times: seen.reduce((n, r) => n + r.used[k], 0) })), idle = rows.filter(r => r.had >= 2 && !r.used);
  for (const r of rows) {
    const d = make(box, "div", "ability"); make(d, "b", "", r.name === "ultimate" ? "X" : r.name);
    make(d, "span", "", r.had ? `Used in ${r.used} of the ${plural(r.had, "round")} you had it${r.times > r.used ? `, ${r.times} times in all` : ""}` : r.name === "ultimate" ? "Never ready" : "You never had it");
    const bar = make(d, "i"); bar.style.setProperty("--part", `${r.had ? r.used / r.had * 100 : 0}%`);
  }
  const a = c?.abilities;
  if (a?.of) make(box, "p", "", `You died without using any ability in ${a.n} of ${plural(a.of, "round")}.${a.of >= 5 ? ` For pros it's ${Math.round(a.usual * 100)}%.` : ` Pros: ${Math.round(a.usual * 100)}% of their deaths.`}`);
  if (idle.length) make(box, "p", "try", `You had your ${both(idle.map(r => r.name))} ready in ${plural(Math.max(...idle.map(r => r.had)), "round")} and never used ${idle.length > 1 ? "them" : "it"}. Decide at the start of the round where you'll use ${idle.length > 1 ? "them" : "it"}.`);
  make(box, "p", "note", "Use an ability to prepare a fight, not during it: pros won only 40% of fights within 2 seconds of using one. Abilities placed before the round starts aren't counted.");
}
function roundsTab(box) {
  if (!rounds.length) { make(box, "p", "", "No round could be read from the clock."); return; }
  const ul = make(box, "ul", "rounds");
  for (const r of rounds) {
    const li = make(ul, "li", r.won === null ? "" : r.won ? "won" : "lost"), did = KEYS.flatMap((n, k) => r.used[k] ? [r.used[k] > 1 ? `${n} ${r.used[k]} times` : n] : []);
    make(li, "b", "", r.n ? `Round ${r.n}` : "Round"); make(li, "span", "", `${r.won === null ? "" : r.won ? "Won, " : "Lost, "}${r.side === "defender" ? "defending" : "attacking"}`);
    make(li, "span", "", `${plural(r.kills, "kill")}${r.died ? ", died" : ""}`); make(li, "span", "", r.seen ? did.length ? `Used ${both(did)}` : r.whole ? "No ability used" : "No ability seen in the part you recorded" : "");
    const b = make(li, "button", "", "Watch"); b.type = "button"; b.onclick = () => jump({ part: r.part, t: r.start + 5 });
  }
}
async function analyse() {
  if (report) { endReview(); report = null; refresh(); return; }
  video.pause();
  const sent = moments.filter(m => placed(m) || m.us), q = sent.map(({ t, part, kind, side: s, x, y, why, us, them, post, mates, foes, traded, trade, after, moved, walked, used, cast, head }) => ({ kind, side: s, x, y, t: (part || 0) * LONG + Math.floor(t), why, us, them, post, mates, foes, traded, trade, after, moved, walked, used, cast, head }));
  const res = await fetch("/api/replay?" + new URLSearchParams({ map, moments: JSON.stringify(q) }));
  if (!res.ok) { $("hint").textContent = "That didn't work. Check that the app is still running, then try again."; return; }
  report = await res.json();
  if (report.moments.length === sent.length) report.moments.forEach((m, i) => { m.own = sent[i]; });
  write();
}
function write() {
  const all = $("report"), c = report.coach;
  all.replaceChildren();
  const tabs = make(all, "div", "switch tabs"), box = make(all, "div", "tab-body");
  tabs.setAttribute("role", "group"); tabs.setAttribute("aria-label", "Parts of the report");
  for (const [id, name] of [["coach", "Coach"], ["deaths", "Deaths"], ["kills", "Kills"], ["abilities", "Abilities"], ["rounds", "Rounds"]]) { const b = make(tabs, "button", "", name); b.type = "button"; b.setAttribute("aria-pressed", tab === id); b.onclick = () => { tab = id; focus = null; write(); }; }
  if (tab !== "coach") { ({ deaths: deathsTab, kills: killsTab, abilities: abilitiesTab, rounds: roundsTab })[tab](box, c); refresh(); return; }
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
  if (c) make(box, "p", "note", `The coach is an AI model trained on this computer with ${c.size.deaths.toLocaleString("en")} pro deaths from ${plural(c.size.matches, "match").replace("matchs", "matches")}. It knows numbers, distances, sides, abilities and the spike. It can't see aim or hear your team. Pros play as a fixed team, so ranked numbers are often a bit worse.`);
  if (!box.children.length) add("No clear pattern yet", "I need to see at least one death from beginning to end.", "Record a full match in the replay viewer and add it here.");
  if (report.moments.length && !report.coach?.deaths && report.moments.length < 12) make(box, "p", "note", `From ${plural(report.moments.length, "moment")}. Add a full match for advice you can trust.`);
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
  $("ask-stop").onclick = () => { waiting = null; refresh(); };
  for (const [id, kind] of [["pick-died", "death"], ["pick-killed", "kill"]]) $(id).onclick = () => { const e = clicked; mark(kind); place(e); };
  $("not-me").onclick = chooseMe;
  $("review-next").onclick = () => next(); $("review-stop").onclick = endReview;
  $("edit").onclick = () => { endReview(); report = null; $("work").classList.remove("auto"); document.querySelector(".side").prepend(document.querySelector(".mini")); refresh(); };
  $("again").onclick = () => { $("choose").hidden = true; $("add").hidden = false; };
  $("undo").onclick = () => { if (waiting) waiting = null; else moments.pop(); $("whys").hidden = true; report = null; save(); refresh(); };
  $("insights").onclick = analyse;
  document.addEventListener("keydown", e => {
    if ($("work").hidden || document.querySelector("dialog[open]") || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const key = e.key.toLowerCase();
    if (key === "d") mark("death");
    if (key === "k") { e.preventDefault(); mark("kill"); }
    if (key === "escape") { waiting = null; refresh(); }
  });
  new ResizeObserver(draw).observe($("canvas"));
}
start();
