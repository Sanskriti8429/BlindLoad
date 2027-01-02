"use strict";
/* The front page. One real match plays behind the text, and scrolling moves the
   camera from one idea to the next. */
let round = null, info = null, game = null, habit = null, chapter = "round", t = 0, last = 0, swing = 0, kill = 0, cut = null, view = null, blindAt = null, shown = [];

const wide = () => innerWidth > 900;
function aims() { // where the camera wants to be in each chapter
  const b = world.box(), middle = new T.Vector3(b.cx, b.middle || 0, b.cz), far = Math.max(b.size * 1.18, 80) * (wide() ? 1 : 1.5);
  if (chapter === "habit" && habit) return { target: world.place(habit.spot.x, habit.spot.y), radius: 46, polar: 1.0, spin: 0.10 };
  if (chapter === "blind" && blindAt) return { target: world.place(blindAt.x, blindAt.y), radius: 74, polar: 0.80, spin: 0.05 };
  if (chapter === "home") return { target: middle, radius: far * 1.5, polar: 1.18, spin: 0.05 };
  return { target: middle, radius: far, polar: 1.02, spin: 0.055 };
}
function camera(now, dt) {
  const to = aims(), k = 1 - Math.exp(-dt * 1.9);
  swing += dt * to.spin;
  if (!view) view = { target: to.target.clone(), radius: to.radius * 1.7, polar: 1.3 };
  view.target.lerp(to.target, k); view.radius += (to.radius - view.radius) * k; view.polar += (to.polar - view.polar) * k;
  world.setCamera({ ...view, angle: swing - 0.5 });
  play(dt);
}
function play(dt) {
  if (!round) return;
  if (cut) return;
  const before = t;
  if (chapter === "round" || chapter === "home") { t += dt; if (t > round.length + 1) t = 0; else stageEvents(world, round, before, t); }
  world.moveActors(stageAt(round, t), 1);
  stageBullets(world, round, t);
  stageSpike(world, round, t);
}
function replayLoop(now) { // the kill chapter shows one kill after another
  if (!cut) return;
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)), before = cut.t;
  last = now;
  const u = cut.t - cut.kill.t;
  cut.t += dt * REPLAY.pace(u);
  stageEvents(world, round, before, cut.t, 2.6);
  world.film(cut.kill, cut.t - cut.kill.t);
  world.moveActors(stageAt(round, cut.t), REPLAY.pace(u));
  stageBullets(world, round, cut.t);
  if (cut.t - cut.kill.t > REPLAY.to) nextKill();
  requestAnimationFrame(replayLoop);
}
function nextKill() {
  const k = shown[kill++ % shown.length], name = id => round.players.find(p => p.id === id).name;
  cut = { kill: k, t: Math.max(0, k.t + REPLAY.from) };
  $("kill-line").textContent = `${name(k.killer)} kills ${name(k.victim)} with a ${title(k.gun)}, ${plural(k.metres, "metre")} away.`;
}
function enter(name) {
  if (name === chapter || !world || !round) return;
  if (chapter === "kill") { cut = null; world.endFilm(); }
  if (chapter === "blind") world.clearBlind();
  chapter = name;
  const spots = name === "habit" && habit ? [{ ...habit.spot, label: title(habit.spot.ability) }] : [];
  world.show({ spots, radius: habit?.radius || 500, points: spots.length ? habit.marks : [], amount: () => 1 });
  if (name === "kill" && round.kills.length) { nextKill(); last = performance.now(); requestAnimationFrame(replayLoop); }
  if (name === "blind" && blindAt) world.blind(blindAt.x, blindAt.y);
}

async function start() {
  const options = await getOptions();
  if (!options) return;
  const rounds = Object.values(options.map_rounds).reduce((n, m) => n + Object.values(m).reduce((a, b) => a + b, 0), 0) / 2;
  $("count").textContent = `${plural(options.matches, "match")}, ${plural(Math.round(rounds), "round")} and ${plural(options.all_maps.length, "map")} loaded on this computer.`;
  world = createWorld(document.querySelector(".stage"));
  $("canvas").hidden = !!world;
  if (!world) { document.body.classList.add("flat"); return; }
  graphicsButton();
  const answer = await (await fetch("/api/matches")).json();
  const opponent = g => g.teams.find(x => !options.teams.find(o => o.id === x.id)?.us) || g.teams[0], known = g => options.map_rounds[opponent(g).id]?.[g.map] || 0;
  game = answer.games.slice().sort((a, b) => known(b) - known(a))[0];
  if (!game) return;
  const q = new URLSearchParams({ team: opponent(game).id, map: game.map });
  const [a, b] = await Promise.all([fetch("/api/match?" + new URLSearchParams({ game: game.id })), fetch("/api/brief?" + q)]);
  info = await a.json();
  const brief = b.ok ? await b.json() : null, point = brief?.points.find(p => p.type === "spot" && p.spot);
  await setGround(info.floor, game.map);
  if (point) {
    habit = { spot: point.spot, radius: brief.spot_radius, marks: (point.marks || []).map(m => ({ seconds: 0, ...m })) };
    $("habit").textContent = `On ${title(game.map)}, ${opponent(game).name} used ${title(point.spot.ability)} from this same spot in ${point.n} of ${plural(point.of, "round")}. ${meaning(point.spot.ability) || ""}`;
    const box = $("habit-blocks"), ten = make(box, "div", "ten");
    ten.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 10; i++) make(ten, "i", i < Math.round(10 * point.n / point.of) ? "on" : "");
    make(box, "b", "", `${percent(point.n, point.of)}% of the time`);
    $("habit-link").href = "/plan?" + q;
  }
  const busy = info.rounds.slice().sort((x, y) => y.kills - x.kills)[0];
  $("kill-link").href = $("blind-link").href = "/match?" + new URLSearchParams({ game: game.id, round: busy.round });
  round = await (await fetch("/api/round?" + new URLSearchParams({ game: game.id, round: busy.round }))).json();
  const here = new Set(round.players.map(p => p.id));
  round.kills = round.kills.filter(k => here.has(k.killer) && here.has(k.victim));
  const open = round.kills.filter(k => world.clearLine(k.x, k.y, k.x2, k.y2)); // the best ones to show
  shown = open.length ? open : round.kills;
  world.actors(round.players.map(p => ({ id: p.id, name: p.name, agent: title(p.agent), role: p.role, gun: p.gun, color: COLOR[side(p)] })));
  blindAt = (atlas[game.map] || []).find(p => p.kind === "site") || (round.kills[0] && { x: round.kills[0].x2, y: round.kills[0].y2 });
  world.direct(camera);
  const watcher = new IntersectionObserver(list => { for (const e of list) if (e.isIntersecting) enter(e.target.dataset.scene); }, { rootMargin: "-48% 0px -48% 0px" });
  document.querySelectorAll(".chapter").forEach(c => watcher.observe(c));
}
start();
