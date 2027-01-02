"use strict";
/* The 3D world: a map from the match data, floating above the clouds, and
   everything that happens on it. sky.js makes the light, arena.js the map and
   figures.js the people, and finish.js the last touches on the picture.
   Units: 1 = 1 metre. Game x points up the screen, game y to the right. */

function createWorld(stage) {
  const canvas = document.createElement("canvas");
  let renderer;
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  } catch { return null; } // no 3D on this computer: the flat map is used instead
  canvas.className = "world";
  stage.prepend(canvas);
  stage.classList.add("arriving");
  const labels = document.createElement("div");
  labels.className = "labels";
  stage.append(labels);

  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches, FOV = 32;
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(FOV, 1, 1, 900), controls = new T.OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.07, rotateSpeed: 0.7, zoomSpeed: 0.8, maxPolarAngle: 1.36, minDistance: 14, maxDistance: 330, screenSpacePanning: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = T.ACESFilmicToneMapping;

  const sky = createSky(renderer), kit = arenaKit(sky);
  scene.background = sky.picture;
  const fill = new T.HemisphereLight(0xffffff, 0x888888, 1), sun = new T.DirectionalLight(0xffffff, 3), flash = new T.PointLight(0xffc27a, 0, 16, 1.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(fill, sun, sun.target, flash);

  const finish = createFinish(renderer);

  // ---- quality: best where the computer can keep up, lighter where it can't
  // sharp: dots per screen point. most: millions of dots at the very most
  const LEVELS = [{ sharp: 2, most: 4.2, ao: true, shadow: 4096, sky: 0.45, steps: 26, smooth: 4 }, { sharp: 1.5, most: 2.6, ao: true, shadow: 4096, sky: 0.38, steps: 22, smooth: 4 }, { sharp: 1.2, most: 1.8, ao: true, shadow: 2048, sky: 0.33, steps: 20, smooth: 4 },
    { sharp: 1, most: 1.4, ao: false, shadow: 2048, sky: 0.28, steps: 18, smooth: 2 }, { sharp: 0.8, most: 0.9, ao: false, shadow: 1024, sky: 0.22, steps: 16, smooth: 2 }], FAST = 4;
  const kept = store.get("graphics-found") || {}, today = Math.floor(Date.now() / 864e5); // what this computer could keep up with, tried again every week
  let choice = store.get("graphics") || "auto", grade_ = choice === "best" ? 0 : choice === "fast" ? FAST : today - kept.day < 7 ? Math.min(FAST, kept.level) : 1, wide = 1, tall = 1, dpr = 1;
  function setQuality(n) {
    const q = LEVELS[grade_ = n];
    dpr = Math.min(devicePixelRatio || 1, q.sharp, Math.sqrt(q.most * 1e6 / (wide * tall)));
    shadowSize();
    renderer.setPixelRatio(dpr); renderer.setSize(wide, tall, false);
    finish.size(Math.max(1, Math.floor(wide * dpr)), Math.max(1, Math.floor(tall * dpr)), q.smooth, q.ao);
    sky.steps(q.steps); sky.resize(wide * dpr * q.sky, tall * dpr * q.sky); skyAge = 99;
    renderer.shadowMap.needsUpdate = true;
    wake();
  }
  function shadowSize() { // a replay moves its shadows on every frame, so there they are smaller
    const size = Math.min(LEVELS[grade_].shadow, filming ? 2048 : 4096);
    if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; renderer.shadowMap.needsUpdate = true; }
  }

  // ---- the map, built once per map
  let skyAge = 99, filming = null, before = null, turn = 0;
  let arena = null, look = LOOKS.golden, floorCells = null, box = { cx: 0, cz: 0, w: 60, d: 60, size: 70 }, labelled = [], level = 1.9, dim = 0, wantDim = 0;
  const heightAt = (X, Z, near) => arena ? arena.heightAt(X, Z, near) : 0, openAt = (X, Z) => !!arena && arena.openAt(X, Z);
  function wearSky(name) {
    look = lookOf(name);
    scene.environment = sky.wear(look);
    scene.environmentIntensity = 0.72;
    sun.color.set(look.light); fill.color.set(look.fill); fill.groundColor.set(look.floor); fill.intensity = look.fillPower * 0.8;
    renderer.toneMappingExposure = look.exposure * 1.1;
    kit.strip.color.set(look.accent).multiplyScalar(look.strip * 1.5);
    document.documentElement.style.setProperty("--dawn", "#" + new T.Color(look.horizon).getHexString());
  }
  wearSky("");
  function lightOn(X, Y, Z, reach) { // points the shadow camera at the part being looked at
    sun.target.position.set(X, Y, Z);
    sun.position.copy(sun.target.position).addScaledVector(sky.sun, reach * 1.9 + 20);
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: reach * 3.8 + 40 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = reach > 40 ? 0.06 : 0.025;
    renderer.shadowMap.needsUpdate = true;
  }
  async function buildGround(shape) { // shape: what /api/shape gives, or null for just the sky
    if (shape === floorCells) return;
    floorCells = shape;
    const mine = ++turn, plan = shape && await layOut(shape, lookOf(shape.map));
    if (mine !== turn) return; // another map was asked for in the meantime
    if (arena) { scene.remove(arena.group); arena.dispose(); }
    arena = null;
    if (!shape) { wake(); return; }
    wearSky(shape.map);
    arena = buildArena(plan, look, kit);
    box = arena.box;
    scene.add(arena.group);
    arena.setWalls(level = 1.7);
    sky.shadowOf(box.cx, box.cz, box.size * 0.62);
    lightOn(box.cx, box.middle, box.cz, box.size * 0.74);
    placeDust();
    const group = arena.group; // the graphics card prepares first, so the camera flight doesn't stutter
    group.visible = false;
    renderer.setRenderTarget(finish.main);
    const ready = renderer.compileAsync(scene, camera).catch(() => {});
    renderer.setRenderTarget(null);
    await Promise.race([ready, new Promise(go => setTimeout(go, 4000))]);
    group.visible = true;
    if (mine !== turn) return;
    fly("home", calm ? 0 : 2300, true);
    queueMicrotask(wake);
  }

  // ---- shapes used by the marks
  const place = (x, y, lift = 0, z) => { const X = y / 100, Z = -x / 100; return new T.Vector3(X, heightAt(X, Z, z === undefined || !arena ? undefined : z / 100 - arena.zero) + lift, Z); }; // z: game height, to choose between two floors
  const blue = new T.Color(0.08, 0.72, 1.5), hot = new T.Color(2.1, 0.22, 0.12), amber = new T.Color(1.7, 0.72, 0.10), pale = new T.Color(0.62, 0.78, 0.86);
  const glow = (extra = {}) => new T.MeshBasicMaterial({ transparent: true, blending: T.AdditiveBlending, depthWrite: false, toneMapped: true, fog: false, ...extra });
  const fan = new T.BufferGeometry(); // a beam lying on the floor, pointing along +x
  { const pos = [], col = [], n = 10, w = 0.34;
    for (let i = 0; i < n; i++) {
      const a = -w + 2 * w * i / n, b = -w + 2 * w * (i + 1) / n;
      pos.push(0, 0, 0, Math.cos(b), 0, Math.sin(b), Math.cos(a), 0, Math.sin(a));
      col.push(1, 1, 1, 0, 0, 0, 0, 0, 0);
    }
    fan.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    fan.setAttribute("color", new T.Float32BufferAttribute(col, 3)); }
  const bare = g => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute("uv"); return g; };
  const pawn = T.mergeGeometries([ // a simple playing piece holding something forward, for screens with hundreds of marks
    bare(new T.CapsuleGeometry(0.3, 0.62, 4, 12).translate(0, 0.95, 0)), bare(new T.CylinderGeometry(0.2, 0.42, 0.62, 12).translate(0, 0.31, 0)),
    bare(new T.SphereGeometry(0.23, 14, 10).translate(0, 1.82, 0)), bare(new T.BoxGeometry(0.85, 0.11, 0.11).translate(0.48, 1.24, 0.17))]);
  const pin = T.mergeGeometries([bare(new T.CylinderGeometry(0.045, 0.045, 1.5, 6).translate(0, 0.75, 0)), bare(new T.SphereGeometry(0.27, 14, 10).translate(0, 1.62, 0))]);
  const cross = T.mergeGeometries([bare(new T.BoxGeometry(2, 0.2, 0.38).rotateY(Math.PI / 4)), bare(new T.BoxGeometry(2, 0.2, 0.38).rotateY(-Math.PI / 4))]);
  const ringShape = new T.RingGeometry(0.5, 0.74, 40).rotateX(-Math.PI / 2), beamShape = new T.BoxGeometry(1, 1, 1).translate(0.5, 0, 0), ballShape = new T.SphereGeometry(1, 14, 10), hex = new T.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);

  // ---- people
  const FIGURE = 3; // drawn three times life size from far away, or nobody would see them
  const underShape = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), underLook = new T.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: "varying vec2 v; void main() { v = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }", fragmentShader: "varying vec2 v; void main() { float d = 1. - min(1., length(v)); gl_FragColor = vec4(0., 0., .02, d * d * (3. - 2. * d) * .62); }" });
  let size = FIGURE, cast = new Map(), standing = [], stageGroup = new T.Group(), rate = 0;
  scene.add(stageGroup);
  function actors(list) {
    labels.querySelectorAll(".name, .float").forEach(t => t.remove());
    floats = []; flying = new Map(); clearStudy();
    for (const a of cast.values()) FigureKit.dispose(a.f);
    stageGroup.children.forEach(m => { if (m.userData.ring) { m.geometry.dispose(); m.material.dispose(); } });
    scene.remove(stageGroup);
    scene.add(stageGroup = new T.Group());
    sparks = [];
    beacon = null;
    cast = new Map(list.map(p => {
      const f = FigureKit.create(p, p.color), tag = document.createElement("div");
      const ring = new T.Mesh(new T.RingGeometry(0.40, 0.50, 48).rotateX(-Math.PI / 2), glow({ color: new T.Color(p.color).multiplyScalar(2.2), side: T.DoubleSide }));
      ring.userData.ring = true;
      const under = new T.Mesh(underShape, underLook);
      FigureKit.casts(f, false);
      tag.className = "name";
      tag.style.setProperty("--team", "#" + new T.Color(p.color).getHexString());
      tag.textContent = p.name;
      if (p.agent) tag.append(Object.assign(document.createElement("small"), { textContent: p.agent }));
      const bar = p.health ? tag.appendChild(document.createElement("i")) : null;
      labels.append(tag);
      stageGroup.add(f.root, ring, under);
      return [p.id, { id: p.id, f, ring, under, tag, bar, hp: 100, color: new T.Color(p.color), at: new T.Vector3(), way: null, s: {} }];
    }));
  }
  /* list: [{ id, x, y, way: angle or null, speed, aim, shot, cast, dead, hit }], times in seconds since, hit = the angle the shot travelled
     pace: how fast time runs, 0 when paused */
  function moveActors(list, pace = 0) {
    rate = pace;
    for (const p of list) {
      const a = cast.get(p.id);
      if (!a) continue;
      const to = place(p.x, p.y, 0, p.z), jump = a.way === null || a.at.distanceTo(to) > 5;
      if (p.way !== null) a.turn = p.way;
      a.at.copy(to);
      if (jump) a.way = a.turn ?? 0;
      if (p.gun) FigureKit.hold(a.f, p.gun);
      a.s = { speed: p.speed, aim: p.aim, shot: p.shot, cast: p.cast, dead: p.dead, push: p.hit === undefined ? undefined : p.hit - a.way - Math.PI, force: p.force, seed: p.seed };
      a.tag.classList.toggle("down", p.dead !== undefined);
      if (a.bar && p.hp !== undefined && p.hp !== a.hp) { a.hp = p.hp; a.bar.style.setProperty("--hp", `${Math.max(0, Math.min(100, p.hp))}%`); a.bar.classList.toggle("low", p.hp < 50); }
      a.ring.visible = p.dead === undefined;
    }
    wake();
  }
  function groundFor(a) { // the floor and the walls around somebody, in that figure's own directions and size
    const { x, y, z } = a.at, k = size * a.f.scale, c = Math.cos(a.way), n = Math.sin(a.way);
    return (px, py, pz) => { const X = x + k * (px * c + pz * n), Z = z + k * (pz * c - px * n); return arena ? [(arena.heightAt(X, Z, y + py * k) - y) / k, arena.room(X, Z) / k] : [0, 9]; };
  }
  const grit = new T.Color(0.42, 0.38, 0.32), hips = new T.Vector3();
  function thud(a, land) { // the body meets the floor
    const at = a.f.mesh.localToWorld(new T.Vector3(land.x, land.y + 0.04, land.z));
    burst(at, 26, grit, 0.9 * size, 0.06 * size, 0.7);
    if (filming) filming.shake = 1;
    fellDown?.(a.id);
  }
  let fellDown = null;
  function animate(dt) {
    size = filming ? 1.12 : 1.5 + (FIGURE - 1.5) * Math.max(0, Math.min(1, (camera.position.distanceTo(controls.target) - 22) / 55));
    for (const a of cast.values()) {
      if (a.way === null) continue;
      const by = Math.atan2(Math.sin((a.turn ?? 0) - a.way), Math.cos((a.turn ?? 0) - a.way));
      if (a.s.dead === undefined) a.way += by * (1 - Math.exp(-dt * 11));
      a.f.root.position.copy(a.at);
      a.f.root.rotation.y = a.way;
      a.f.root.scale.setScalar(size * a.f.scale);
      a.ring.position.copy(a.at); a.ring.position.y += 0.10; a.ring.scale.setScalar(size * 1.15);
      const far = camera.position.distanceTo(a.at), close = filming ? far < 26 : size < 1.9;
      FigureKit.detail(a.f, close);
      if (a.f.mesh.castShadow !== !!filming) { FigureKit.casts(a.f, !!filming); a.under.visible = !filming; }
      if (!filming) { a.under.position.set(a.at.x - sky.sun.x * size * 0.55, a.at.y + 0.07, a.at.z - sky.sun.z * size * 0.55); a.under.rotation.y = Math.atan2(-sky.sun.z, sky.sun.x); a.under.scale.set(size * 2.3, 1, size * 1.15); }
      if (a.s.dead !== undefined && !a.f.rag) a.s.ground = groundFor(a);
      const fell = a.f.rag?.t;
      FigureKit.pose(a.f, dt * rate, { ...a.s, real: dt });
      const land = a.f.rag?.land;
      if (land && fell > 0 && fell < land.t && a.f.rag.t < land.t + 0.3) thud(a, land);
    }
    for (const f of standing) { f.root.scale.setScalar(FIGURE); FigureKit.pose(f, dt, { aim: f.watching ? 1 : 0 }); }
    if (filming) renderer.shadowMap.needsUpdate = true;
  }

  // ---- short-lived light: shots, hits, abilities and drifting dust
  const MANY = 900, grains = { pos: new Float32Array(MANY * 3), vel: new Float32Array(MANY * 3), col: new Float32Array(MANY * 3), life: new Float32Array(MANY), big: new Float32Array(MANY), next: 0 };
  const cloud = new T.BufferGeometry();
  cloud.setAttribute("position", new T.BufferAttribute(grains.pos, 3)); cloud.setAttribute("color", new T.BufferAttribute(grains.col, 3)); cloud.setAttribute("life", new T.BufferAttribute(grains.life, 1)); cloud.setAttribute("big", new T.BufferAttribute(grains.big, 1));
  const points = new T.Points(cloud, new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { tall: { value: 800 } },
    vertexShader: "attribute vec3 color; attribute float life, big; uniform float tall; varying vec3 c; varying float l; void main() { c = color; l = life; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = l <= 0. ? 0. : max(1., big * projectionMatrix[1][1] * tall / -p.z); }",
    fragmentShader: "varying vec3 c; varying float l; void main() { float d = length(gl_PointCoord - .5); gl_FragColor = vec4(c * smoothstep(.5, .0, d) * min(1., l * 2.), 1.); }" }));
  points.frustumCulled = false;
  scene.add(points);
  let busy = 0;
  function burst(at, n, color, speed, big, life, dir = null) {
    for (let i = 0; i < n; i++) {
      const k = grains.next = (grains.next + 1) % MANY, u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u), v = speed * (0.3 + Math.random());
      grains.pos.set([at.x, at.y, at.z], k * 3);
      grains.vel.set([s * Math.cos(a) * v + (dir ? dir.x * speed * 1.4 : 0), Math.abs(u) * v * 0.9, s * Math.sin(a) * v + (dir ? dir.z * speed * 1.4 : 0)], k * 3);
      grains.col.set([color.r, color.g, color.b], k * 3);
      grains.life[k] = life * (0.5 + Math.random() * 0.7); grains.big[k] = big * (0.5 + Math.random());
    }
    busy = Math.max(busy, life * 1.3);
  }
  function drift(dt) {
    if (busy <= 0) return;
    busy -= dt;
    for (let k = 0; k < MANY; k++) if (grains.life[k] > 0) {
      grains.life[k] -= dt;
      const j = k * 3, slow = Math.exp(-dt * 2.2);
      grains.vel[j] *= slow; grains.vel[j + 2] *= slow; grains.vel[j + 1] = grains.vel[j + 1] * slow - 4 * dt;
      for (let i = 0; i < 3; i++) grains.pos[j + i] += grains.vel[j + i] * dt;
    }
    for (const n of ["position", "color", "life", "big"]) cloud.attributes[n].needsUpdate = true;
  }
  let dust = null; // specks floating in the sunlight
  function placeDust() {
    if (dust) { scene.remove(dust); dust.geometry.dispose(); dust.material.dispose(); }
    const n = 420, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) p.set([box.cx + (Math.random() - 0.5) * box.size * 1.5, Math.random() * 26 - 2, box.cz + (Math.random() - 0.5) * box.size * 1.5], i * 3);
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(p, 3));
    dust = new T.Points(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { time: { value: 0 }, tall: points.material.uniforms.tall, c: { value: new T.Color(look.light).multiplyScalar(0.55) } },
      vertexShader: "uniform float time, tall; varying float b; void main() { vec3 q = position; float k = position.x * 3.1 + position.z * 7.7; q += vec3(sin(time * .13 + k), sin(time * .19 + k * 1.7) * .7, cos(time * .11 + k * .6)) * 1.6; b = .5 + .5 * sin(time * .9 + k * 5.); vec4 p = modelViewMatrix * vec4(q, 1.); gl_Position = projectionMatrix * p; gl_PointSize = clamp(.075 * projectionMatrix[1][1] * tall / -p.z, 1., 14.); }",
      fragmentShader: "uniform vec3 c; varying float b; void main() { gl_FragColor = vec4(c * b * smoothstep(.5, .1, length(gl_PointCoord - .5)), 1.); }" }));
    dust.frustumCulled = false;
    scene.add(dust);
  }

  let sparks = [], beacon = null, floats = [];
  const BODY = { head: 1.62, body: 1.22, leg: 0.5, general: 1.0, "": 1.1 }, pierce = new T.Color(6, 4.6, 0.7); // where on the body a bullet landed
  const TINT = { Flashes: new T.Color(2.4, 2.1, 1.1), Smokes: new T.Color(0.75, 0.85, 1.1), Recon: new T.Color(0.3, 1.1, 2.1), "Damage and stall": new T.Color(2.5, 0.8, 0.2), "Traps and placed utility": new T.Color(0.4, 1.9, 1.1) };
  function say(text, at, lift, cls, seconds, color) { // words that rise from a place and fade
    if (floats.length > 24) floats.shift().tag.remove();
    const tag = Object.assign(document.createElement("div"), { className: "float " + cls, textContent: text });
    if (color) tag.style.setProperty("--tint", color);
    labels.append(tag);
    floats.push({ tag, at: at.clone(), lift, life: 1, seconds, side: (floats.length % 3 - 1) * 34 });
  }
  function ageFloats(dt) {
    floats = floats.filter(f => {
      f.life -= dt / f.seconds;
      if (f.life <= 0) { f.tag.remove(); return false; }
      if (spot.copy(f.at).project(camera).z > 1) { f.tag.style.opacity = 0; return true; } // behind the camera
      pinTo(f.tag, f.at, (f.lift + (1 - f.life) * 0.7) * size, `calc(-50% + ${f.side}px),-100%`);
      f.tag.style.opacity = Math.min(1, f.life * 2.5);
      return true;
    });
  }
  // ---- bullets, placed by match time: they stand still when the round is paused, and run backwards with it
  let flying = new Map();
  function barrel(e) { // where the shooter's gun ends right now
    const from = place(e.x, e.y, 1.36 * size, e.z), k = cast.get(e.by);
    if (k && k.at.distanceTo(from) < 4 * size) { k.f.root.updateWorldMatrix(true, true); FigureKit.muzzle(k.f, from); }
    return from;
  }
  function bullets(list) { // [{ shot, fly: 0 to 1 on its way, gone: 0 to 1 while the trail fades }]
    const now = new Map();
    for (const { shot, fly, gone } of list) {
      const key = shot.id + (filming ? "f" : ""), old = flying.get(key), color = shot.part === "head" ? pierce : fire;
      const b = old || { from: barrel(shot), slug: new T.Mesh(beamShape, glow({ color: color.clone() })), trail: new T.Mesh(beamShape, glow({ color: color.clone() })) };
      if (!old) stageGroup.add(b.slug, b.trail);
      flying.delete(key); now.set(key, b);
      const to = place(shot.x2, shot.y2, (BODY[shot.part] ?? 1.2) * size, shot.z2), dir = to.sub(b.from), long = Math.max(0.01, dir.length());
      dir.divideScalar(long);
      const head = long * fly, tail = Math.max(0, head - Math.min(2.4 * size, long * 0.35)), thick = 0.03 * size;
      for (const m of [b.slug, b.trail]) m.quaternion.setFromUnitVectors(ALONG, dir);
      b.slug.visible = fly < 1 && head > 0.01;
      b.slug.position.copy(b.from).addScaledVector(dir, tail); b.slug.scale.set(Math.max(0.001, head - tail), thick, thick);
      b.trail.position.copy(b.from); b.trail.scale.set(Math.max(0.001, head), thick * 0.3, thick * 0.3);
      b.trail.material.color.copy(color).multiplyScalar(0.3 * (1 - gone) ** 1.5);
    }
    for (const b of flying.values()) for (const m of [b.slug, b.trail]) { stageGroup.remove(m); m.material.dispose(); }
    if (flying.size || now.size) wake();
    flying = now;
  }
  const ALONG = new T.Vector3(1, 0, 0);
  // ---- one fight, laid out: every bullet that landed, the nearest teammate and the nearest cover
  let study = null;
  const SIDE = { attacker: new T.Color(2.6, 0.75, 0.25), defender: new T.Color(0.3, 2.1, 1.3) };
  function showStudy(s) { // s: { lines: [{ x, y, z, x2, y2, z2, part, side, soft }], marks: [{ x, y, z, kind, text }] }
    clearStudy();
    const g = new T.Group();
    study = { g, lines: [], marks: [] };
    for (const l of s.lines) {
      const color = l.soft ? pale.clone().multiplyScalar(0.8) : SIDE[l.side], m = new T.Mesh(beamShape, glow({ color: color.clone(), depthTest: !l.soft })), dot = new T.Mesh(ballShape, glow({ color: (l.part === "head" ? pierce : color).clone() }));
      dot.visible = !l.soft;
      g.add(m, dot);
      study.lines.push({ m, dot, a: place(l.x, l.y, 0, l.z), b: place(l.x2, l.y2, 0, l.z2), up: l.soft ? 0.12 : 1.36, up2: l.soft ? 0.12 : BODY[l.part] ?? 1.1, thick: l.soft ? 0.03 : 0.022 });
    }
    for (const m of s.marks) {
      const at = place(m.x, m.y, 0, m.z), color = m.kind === "cover" ? new T.Color(0.3, 2.2, 1.0) : m.kind === "mate" ? pale : hot, ring = new T.Mesh(ringShape, glow({ color: color.clone(), side: T.DoubleSide, depthTest: m.kind !== "cover" }));
      ring.position.copy(at); ring.position.y += 0.14;
      g.add(ring);
      let post = null;
      if (m.kind === "cover") { post = new T.Mesh(new T.CylinderGeometry(0.16, 0.5, 2.1, 20, 1, true).translate(0, 1.05, 0), glow({ color: color.clone().multiplyScalar(0.35), side: T.DoubleSide, depthTest: false })); post.userData.own = true; post.position.copy(at); g.add(post); }
      const tag = Object.assign(document.createElement("div"), { className: "float mark " + m.kind, textContent: m.text });
      labels.append(tag);
      study.marks.push({ ring, post, tag, at });
    }
    scene.add(g);
    wake();
  }
  function clearStudy() {
    if (!study) return;
    study.marks.forEach(m => m.tag.remove());
    study.g.traverse(m => { m.material?.dispose(); if (m.userData.own) m.geometry.dispose(); });
    scene.remove(study.g); study = null; wake();
  }
  const ends = [new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3(1, 0, 0)];
  function layStudy() { // lines are as thick and as high as the figures are big
    if (!study) return;
    const [p, q, d, along] = ends;
    for (const l of study.lines) {
      p.copy(l.a).y += l.up * size; q.copy(l.b).y += l.up2 * size;
      const long = d.copy(q).sub(p).length() || 0.01;
      l.m.position.copy(p); l.m.quaternion.setFromUnitVectors(along, d.divideScalar(long)); l.m.scale.set(long, l.thick * size, l.thick * size);
      l.dot.position.copy(q); l.dot.scale.setScalar(0.075 * size);
    }
    for (const m of study.marks) { m.ring.scale.setScalar(size * 0.9); m.post?.scale.setScalar(size * 0.75); pinTo(m.tag, m.at, 2.3 * size, "-50%,-100%"); }
  }
  // The closest floor the shooter couldn't see, in a straight walk from where somebody died. Others: enemies to hide from as well, if possible.
  function cover(from, shooter) { // both { x, y, z } in game units
    if (!arena) return null;
    const a = place(from.x, from.y, 0, from.z), s = place(shooter.x, shooter.y, 0, shooter.z);
    for (let d = 1.6; d <= 8; d += 0.4) {
      let found = null;
      for (let i = 0; i < 24; i++) {
        const v = i / 24 * Math.PI * 2, X = a.x + Math.cos(v) * d, Z = a.z + Math.sin(v) * d;
        if (!openAt(X, Z) || arena.room(X, Z) < 0.4) continue;
        let y = a.y, ok = true;
        for (let k = 0.2; k <= d && ok; k += 0.2) { const px = a.x + Math.cos(v) * k, pz = a.z + Math.sin(v) * k, h = heightAt(px, pz, y); ok = openAt(px, pz) && Math.abs(h - y) < 0.6; y = h; }
        if (!ok || sees(s.x, s.z, X, Z, s.y, y)) continue;
        const safe = [0.5, -0.5].every(o => !sees(s.x, s.z, X + Math.cos(v) * o, Z + Math.sin(v) * o, s.y, y)); // not just a thin pillar
        if (!found || safe && !found.safe) found = { X, Z, y, safe };
      }
      if (found) return { x: -found.Z * 100, y: found.X * 100, z: (found.y + arena.zero) * 100, metres: d };
    }
    return null;
  }
  function streak(a, b, color, seconds, kind = "shot") {
    const m = new T.Mesh(beamShape, glow({ color: color.clone() })), dir = b.clone().sub(a);
    m.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), dir.clone().normalize());
    m.userData = { kind, color: color.clone(), life: 1, seconds, a: a.clone(), dir, long: dir.length() };
    m.scale.setScalar(0.0001);
    stageGroup.add(m); sparks.push(m);
  }
  function ripple(at, color, seconds, big) {
    const m = new T.Mesh(ringShape, glow({ color: color.clone(), side: T.DoubleSide }));
    m.position.copy(at); m.position.y += 0.15;
    m.userData = { kind: "ring", color: color.clone(), life: 1, seconds, big };
    stageGroup.add(m); sparks.push(m);
  }
  const fire = new T.Color(6, 3.4, 1.2), blood = new T.Color(3.2, 0.5, 0.25);
  // kind: "shot" { killer, victim, x, y, x2, y2 }, "cast" { player, x, y, ax, ay } or "blast" { x, y }
  function spark(kind, e, slow = 1) {
    if (kind === "fire") { // the gun goes off; the bullet itself is drawn by bullets()
      const from = barrel(e), dir = place(e.x2, e.y2, 1.25 * size, e.z2).sub(from).normalize();
      flash.position.copy(from); flash.intensity = filming ? 16 : 50 * size * size; flash.userData.fade = 15 / slow;
      burst(from, 12, fire, 2.8 * size, 0.045 * size, 0.2 * slow, dir);
    } else if (kind === "shot") { // somebody is killed
      const from = place(e.x, e.y, 1.36 * size, e.z), to = place(e.x2, e.y2, 1.25 * size, e.z2), dir = to.clone().sub(from).normalize();
      burst(to, 34, blood, 2.6 * size, 0.045 * size, 0.6 * slow, dir);
      const v = cast.get(e.victim);
      if (!filming) ripple(place(e.x2, e.y2, 0, e.z2), blood, 0.9 * slow, 1.5 * size);
      if (v) burst(to, 22, v.color.clone().multiplyScalar(2.6), 1.6 * size, 0.05 * size, 1.1 * slow);
    } else if (kind === "hit") { // e: { by, on, x, y, z, x2, y2, z2, part, damage, gun }
      const from = place(e.x, e.y, 1.36 * size, e.z), to = place(e.x2, e.y2, BODY[e.part] * size, e.z2), dir = to.clone().sub(from).normalize(), head = e.part === "head";
      burst(to, head ? 26 : 14, head ? pierce : blood, 2.2 * size, 0.04 * size, 0.5 * slow, dir);
      if (e.damage && (!filming || [e.by, e.on].includes(filming.kill.victim) && (e.on === filming.kill.victim || e.on === filming.kill.killer))) say(`${e.damage}${head ? " head" : e.part === "leg" ? " leg" : ""}`, place(e.x2, e.y2, 0, e.z2), 1.9, head ? "hit head" : "hit", 1.0 * slow);
    } else if (kind === "cast") {
      const p = cast.get(e.player), color = TINT[e.kind] ? TINT[e.kind].clone() : p ? p.color.clone().multiplyScalar(1.8) : blue, at = place(e.x, e.y), hand = at.clone(); hand.y += 1.5 * size;
      ripple(at, color, 1.2, 1.5 * size);
      burst(hand, e.kind === "Smokes" ? 40 : 16, color, (e.kind === "Flashes" ? 2.6 : 1.3) * size, (e.kind === "Smokes" ? 0.13 : 0.05) * size, e.kind === "Smokes" ? 1.8 : 0.8);
      if (e.kind === "Flashes") { flash.position.copy(hand); flash.intensity = 90 * size * size; flash.userData.fade = 7; }
      if (e.kind === "Recon") ripple(at, color, 1.9, 4.5 * size);
      if (e.label) say(e.label, at, 2.5, "used", 1.7, "#" + color.clone().multiplyScalar(0.6).getHexString());
      const l = Math.hypot(e.ax || 0, e.ay || 0);
      if (l) streak(hand, hand.clone().add(new T.Vector3(e.ay / l * 9, 0.6 * size, -e.ax / l * 9)), color, 0.75, "throw");
    } else {
      const at = place(e.x, e.y); at.y += 1.5;
      burst(at, 260, fire, 26, 0.6, 1.7); burst(at, 160, new T.Color(0.6, 2.2, 3.4), 17, 0.5, 2.3);
      for (const [c, s, b] of [[fire, 1.6, 22], [new T.Color(0.6, 2.4, 3.6), 2.2, 34]]) ripple(place(e.x, e.y), c, s, b);
      flash.position.copy(at); flash.position.y += 4; flash.intensity = 5200; flash.userData.fade = 2.6;
    }
    wake();
  }
  function ageSparks(dt) {
    flash.intensity = flash.intensity < 1 ? 0 : flash.intensity * Math.exp(-dt * (flash.userData.fade || 10));
    sparks = sparks.filter(m => {
      const u = m.userData;
      u.life -= dt / u.seconds;
      if (u.life <= 0) { stageGroup.remove(m); m.material.dispose(); return false; }
      const gone = 1 - u.life;
      if (u.kind === "ring") { m.scale.setScalar(1 + (1 - u.life ** 3) * u.big); m.material.color.copy(u.color).multiplyScalar(u.life ** 1.6 * 0.8); }
      else { // the bright part runs along the line, and leaves a thin trail
        const head = Math.min(1, gone * (u.kind === "throw" ? 1.3 : 2.4)), tail = Math.max(0, gone * 1.25 - 0.25), long = Math.max(0.001, (head - tail) * u.long), thick = (u.kind === "throw" ? 0.035 : 0.022) * size * (0.35 + u.life);
        m.position.copy(u.a).addScaledVector(u.dir, tail); m.scale.set(long, thick, thick); m.material.color.copy(u.color).multiplyScalar(u.life ** 0.8);
      }
      return true;
    });
    if (beacon) {
      const t = performance.now() / 1000, k = 0.6 + 0.4 * Math.sin(t * 7);
      beacon.children[0].rotation.y = t * 1.4; beacon.children[1].material.opacity = 0.35 + k * 0.4; beacon.children[2].scale.setScalar(1 + (t * 0.9 % 1) * 5); beacon.children[2].material.opacity = 1 - t * 0.9 % 1;
    }
  }
  function spike(e) { // shows where the spike is planted; null takes it away
    if (!e) { if (beacon) { stageGroup.remove(beacon); beacon.traverse(m => { m.material?.dispose(); if (m.userData.own) m.geometry.dispose(); }); beacon = null; } return; }
    if (beacon) return;
    beacon = new T.Group();
    const core = new T.Mesh(new T.CylinderGeometry(0.05, 0.42, 2.2, 5).translate(0, 1.1, 0), new T.MeshStandardMaterial({ color: 0x20262c, metalness: 0.8, roughness: 0.3, emissive: 0xff6a3a, emissiveIntensity: 1.6 }));
    const beam = new T.Mesh(new T.CylinderGeometry(0.1, 0.5, 16, 16, 1, true).translate(0, 8, 0), glow({ color: new T.Color(2.4, 0.7, 0.25), side: T.DoubleSide })), wave = new T.Mesh(ringShape, glow({ color: hot.clone(), side: T.DoubleSide }));
    core.userData.own = beam.userData.own = true; core.castShadow = true;
    wave.position.y = 0.2;
    beacon.add(core, beam, wave);
    beacon.position.copy(place(e.x, e.y));
    stageGroup.add(beacon);
    wake();
  }

  // ---- the replay camera: over the shooter's shoulder, along the shot, then round the victim
  const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * t * (t * (t * 6 - 15) + 10); };
  function roomy(from, dir, want) { // the longest step that stays off the walls
    let ok = 0;
    for (let d = 0.2; d <= want; d += 0.2) { if (arena && arena.room(from.x + dir.x * d, from.z + dir.z * d) < 0.45) break; ok = d; }
    return ok;
  }
  function film(kill, u) { // u: seconds before (-) or after (+) the shot
    const a = place(kill.x, kill.y, 0, kill.z), b = place(kill.x2, kill.y2, 0, kill.z2), dir = new T.Vector3(b.x - a.x, 0, b.z - a.z), far = Math.max(dir.length(), 0.5);
    dir.normalize();
    if (!filming) { before = now(); filming = { at: new T.Vector3(), to: new T.Vector3(), kill }; finish.uniforms.cut.value = calm ? 0 : 1; flight = null; finish.reach(0.7); shadowSize(); lightOn((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, Math.max(16, far * 0.62 + 9)); document.body.classList.add("filming"); }
    const right = new T.Vector3(-dir.z, 0, dir.x), clear = sees(a.x, a.z, b.x, b.z, a.y, b.y);
    const back = roomy(a, dir.clone().negate(), 3.3), aside = roomy(a, right, 0.85), eye0 = a.clone().addScaledVector(dir, -Math.max(back, 0.9)).addScaledVector(right, aside);
    eye0.y += 2.0 + (back < 2 ? (2 - back) * 0.9 : 0) + 0.10 * Math.max(0, -u);
    const look0 = a.clone().lerp(b, Math.min(1, 7 / far)); look0.y += 1.35;
    const around = v => dir.clone().multiplyScalar(-Math.cos(v)).addScaledVector(right, Math.sin(v));
    if (filming.side === undefined) { // the roomiest angle on the victim, so no wall gets in the way
      let best = -1;
      for (const v of [0.6, -0.6, 1.1, -1.1, 0.2, 1.7, -1.7, 2.3, -2.3]) { const r = Math.min(roomy(b, around(v), 4.6), roomy(b, around(v + Math.sign(v) * 0.5), 4.6)) - Math.abs(v) * 0.25; if (r > best) { best = r; filming.side = v; } }
    }
    const turn = filming.side + Math.sign(filming.side) * Math.max(0, u - 0.4) * 0.30, away = around(turn), step = Math.max(1.6, roomy(b, away, 4.3)), eye1 = b.clone().addScaledVector(away, step);
    eye1.y += 1.5 + (step < 3 ? (3 - step) * 0.7 : 0);
    const look1 = b.clone(), body = cast.get(kill.victim)?.f; look1.y += 1.0;
    if (body?.rag && u > 0) look1.lerp(hips.fromArray(body.rag.points, 0).applyMatrix4(body.mesh.matrixWorld).setY(hips.y + 0.35), smooth(u / 0.9)); // keeps the falling body in the picture
    const e = calm ? (u > 0.1 ? 1 : 0) : smooth((u + 0.08) / Math.min(0.46, 0.32 + far * 0.004)), over = clear ? 0.4 : 5.5;
    filming.at.lerpVectors(eye0, eye1, e); filming.at.y += Math.sin(e * Math.PI) * over;
    filming.to.lerpVectors(look0, look1, smooth((u + 0.10) / 0.5));
    if (filming.shake > 0.02 && !calm) { filming.at.y += Math.sin(u * 70) * 0.022 * filming.shake; filming.shake *= 0.86; }
    if (u > 0 && u < 0.25 && !calm) filming.at.addScaledVector(right, Math.sin(u * 90) * 0.035 * (1 - u * 4));
    wake();
  }
  function endFilm() {
    if (!filming) return;
    filming = null;
    document.body.classList.remove("filming");
    camera.fov = FOV; camera.near = 1; camera.far = 900; frameView();
    finish.reach(2.2); shadowSize();
    if (before) setCamera(before);
    finish.uniforms.cut.value = calm ? 0 : 0.7;
    lightOn(box.cx, box.middle, box.cz, box.size * 0.74);
    wake();
  }

  // ---- blind spots: what can and can't be seen from one place on the floor
  const REACH = 38, HALF = 0.5;
  const sees = (ax, az, bx, bz, ya, yb) => !!arena && arena.sees(ax, az, bx, bz, ya, yb); // eye to head, over boxes and through openings
  let shade = new T.Group(), ghosts = [], reveal = null;
  scene.add(shade);
  function clearBlind() {
    ghosts.forEach(FigureKit.dispose);
    ghosts = []; reveal = null; wantDim = marks?.points.some(p => p.kind !== "stand") ? 1 : 0;
    shade.traverse(m => { if (!m.isSkinnedMesh) { m.geometry?.dispose(); m.material?.dispose(); } });
    scene.remove(shade); scene.add(shade = new T.Group()); wake();
  }
  function blind(x, y, z) {
    clearBlind();
    const X = y / 100, Z = -x / 100, Y = place(x, y, 0, z).y, seen = new Map(), key = (i, j) => i * 4096 + j, pos = [], tint = [], n = REACH / HALF;
    let lit = 0, dark = 0;
    const hidden = [];
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const px = X + i * HALF, pz = Z + j * HALF, d = Math.hypot(px - X, pz - Z);
      if (d > REACH) continue;
      const up = arena.upperAt(px, pz);
      for (const y2 of [openAt(px, pz) ? heightAt(px, pz) : NaN, up]) { // a place can have two floors
        if (Number.isNaN(y2)) continue;
        const ok = d < 0.6 || sees(X, Z, px, pz, Y, y2), upper = y2 === up;
        if (!upper || !seen.has(key(i + n, j + n))) seen.set(key(i + n, j + n), ok);
        if (ok) lit++; else { dark++; hidden.push([i, j, d, px, pz, y2]); }
        const a = px - HALF / 2, b = pz - HALF / 2, h = (p, q) => { const v = heightAt(p, q, y2); return (Math.abs(v - y2) < 0.5 && (openAt(p, q) || upper) ? v : y2) + 0.09; }, c = a + HALF, e = b + HALF;
        pos.push(a, h(a, b), b, a, h(a, e), e, c, h(c, e), e, a, h(a, b), b, c, h(c, e), e, c, h(c, b), b);
        for (let k = 0; k < 6; k++) tint.push(ok ? 1 : 0, d);
      }
    }
    // hiding places: hidden floor right beside floor you can see, close enough to hurt
    const edge = hidden.filter(([i, j, d]) => d <= 26 && d > 2 && [[2, 0], [-2, 0], [0, 2], [0, -2]].some(([p, q]) => seen.get(key(i + p + n, j + q + n)))), spots = [];
    for (const c of edge.sort((p, q) => p[2] - q[2])) if (spots.length < 8 && !spots.some(o => Math.hypot(o[3] - c[3], o[4] - c[4]) < 6) && (arena.room(c[3], c[4]) > 0.4 || Math.abs(c[5] - heightAt(c[3], c[4])) > 1)) spots.push(c);
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("tint", new T.Float32BufferAttribute(tint, 2));
    const carpet = new T.Mesh(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { grow: { value: calm ? 99 : 0 }, time: { value: 0 } },
      vertexShader: "attribute vec2 tint; varying vec2 t; varying vec3 p; void main() { t = tint; p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: `varying vec2 t; varying vec3 p; uniform float grow, time; void main() {
        float on = smoothstep(grow, grow - 2., t.y), wave = smoothstep(1.6, 0., abs(t.y - grow)) * step(grow, 60.), far = 1. - .55 * t.y / ${REACH}.;
        float lines = smoothstep(.86, .97, fract((p.x + p.z) * .9 + time * .25)); vec3 see = vec3(.06, .52, .95), not = vec3(1., .10, .07);
        vec3 c = mix(not * (1. + lines * .8), see, t.x); gl_FragColor = vec4(c + wave * 2.5, on * far * mix(.46 + lines * .22, .40, t.x) + wave * .5); }` }));
    shade.add(carpet);
    reveal = carpet.material.uniforms;
    ghosts = spots.map(c => { // somebody could be standing here
      const f = FigureKit.create({ role: "Duelist", gun: "vandal" }, 0xff3a24);
      f.mesh.material.dispose();
      f.mesh.material = new T.MeshBasicMaterial({ color: new T.Color(1.5, 0.16, 0.10), transparent: true, opacity: 0.0, depthWrite: true });
      f.mesh.material.userData = { gone: { value: 0 } };
      f.gun.material = f.mesh.material;
      FigureKit.casts(f, false);
      f.root.position.set(c[3], c[5], c[4]);
      f.root.rotation.y = Math.atan2(c[4] - Z, X - c[3]);
      f.far = c[2];
      shade.add(f.root);
      return f;
    });
    const eye = new T.Mesh(new T.RingGeometry(0.9, 1.25, 56).rotateX(-Math.PI / 2), glow({ color: amber.clone().multiplyScalar(1.6), side: T.DoubleSide, depthTest: false }));
    eye.position.copy(place(x, y, 0.3, z));
    shade.add(eye);
    wantDim = 0.85;
    wake();
    return { seen: lit, hidden: dark, reach: REACH, spots: spots.map(c => ({ x: -c[4] * 100, y: c[3] * 100, metres: Math.round(c[2]), above: Math.round(c[5] - Y) })) };
  }
  // where a click lands on the floor, in game units; null when it misses
  const ray = new T.Vector3();
  function floorAt(e) {
    const r = canvas.getBoundingClientRect(), dir = ray.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2, 0.5).unproject(camera).sub(camera.position).normalize(), at = camera.position.clone();
    for (let i = 0; i < 6000 && at.y > -4; i++) {
      at.addScaledVector(dir, 0.2);
      if (at.y > 40) continue;
      const y = heightAt(at.x, at.z, at.y);
      if (at.y <= y && at.y > y - 1.2 && (openAt(at.x, at.z) || !Number.isNaN(arena?.upperAt(at.x, at.z) ?? NaN))) return { x: -at.z * 100, y: at.x * 100, z: (y + arena.zero) * 100 };
    }
    return null;
  }
  function onFloor(act) { // a click, not the end of a drag
    let from = null;
    canvas.addEventListener("pointerdown", e => { from = [e.clientX, e.clientY]; });
    canvas.addEventListener("pointerup", e => { if (from && e.button === 0 && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 5) act(floorAt(e)); from = null; });
  }

  let marks = null, group = new T.Group(), pools = {};
  scene.add(group);
  const o = new T.Object3D(), tone = new T.Color(), nothing = new T.Matrix4().makeScale(0, 0, 0);
  function pool(name, shape, material, n, shadow) {
    const m = new T.InstancedMesh(shape, material, Math.max(n, 1));
    m.count = n;
    m.frustumCulled = false;
    m.castShadow = false;
    m.instanceMatrix.setUsage(T.DynamicDrawUsage);
    for (let i = 0; i < n; i++) m.setColorAt(i, tone.set(1, 1, 1));
    group.add(m);
    return pools[name] = m;
  }
  const put = (m, i, at, turnY, sx, sy, sz, color, bright) => {
    if (bright <= 0 || sx <= 0) { m.setMatrixAt(i, nothing); return; }
    o.position.copy(at); o.rotation.set(0, turnY, 0); o.scale.set(sx, sy, sz); o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    m.setColorAt(i, tone.copy(color).multiplyScalar(bright));
  };

  // marks: { points: [{x, y, ax, ay, seconds, kind, x2, y2}], spots, radius, heat, amount(point) }
  function show(next) {
    marks = next;
    standing.forEach(FigureKit.dispose);
    standing = [];
    group.traverse(m => { if (m.isInstancedMesh) { m.material.dispose(); m.dispose(); } else if (m.isMesh && !m.isSkinnedMesh) { m.geometry.dispose(); m.material.dispose(); } });
    scene.remove(group);
    group = new T.Group();
    pools = {};
    scene.add(group);
    const n = marks.points.length;
    marks.at = marks.points.map(p => place(p.x, p.y));
    marks.end = marks.points.map(p => p.x2 == null || p.y2 == null ? null : place(p.x2, p.y2, 1.2));
    pool("fans", fan, glow({ vertexColors: true, side: T.DoubleSide }), n);
    pool("pins", pin, new T.MeshBasicMaterial({ fog: false }), n);
    pool("pawns", pawn, new T.MeshStandardMaterial({ roughness: 0.4, emissive: 0x0a4a70 }), n);
    pool("rings", ringShape, glow({ side: T.DoubleSide }), n);
    pool("lines", beamShape, glow(), n);
    pool("crosses", cross, new T.MeshBasicMaterial({ fog: false }), n);
    marks.points.forEach((p, i) => {
      if (p.kind !== "stand") return;
      const f = FigureKit.create({ ...p, name: p.name || String(i), gun: p.gun || "vandal" }, 0x4fc8ff);
      f.root.position.copy(marks.at[i]);
      f.root.rotation.y = Math.PI / 2 * 3 + (i % 3 - 1) * 0.35;
      group.add(f.root);
      standing.push(f);
    });
    wantDim = marks.points.some(p => p.kind !== "stand") ? 1 : 0;
    renderer.shadowMap.needsUpdate = true;
    if (marks.heat) buildHeat();
    labels.querySelectorAll(".tag").forEach(t => t.remove());
    labelled = marks.spots.map((s, i) => {
      const at = place(s.x, s.y), r = marks.radius / 100, g = new T.Group();
      const ring = new T.Mesh(new T.RingGeometry(r - 0.2, r, 96).rotateX(-Math.PI / 2), glow({ color: amber.clone(), side: T.DoubleSide, depthTest: false }));
      const wallShape = new T.CylinderGeometry(r, r, 1, 72, 1, true).translate(0, 0.5, 0), shades = [];
      for (let j = 0; j < wallShape.attributes.position.count; j++) { const v = wallShape.attributes.position.getY(j) > 0.5 ? 0 : 1; shades.push(v, v, v); }
      wallShape.setAttribute("color", new T.Float32BufferAttribute(shades, 3));
      const column = new T.Mesh(wallShape, glow({ color: amber.clone(), vertexColors: true, side: T.DoubleSide, opacity: 0.2 }));
      ring.position.y = 0.25;
      g.position.copy(at);
      g.add(ring, column);
      group.add(g);
      const tag = document.createElement("button");
      tag.type = "button";
      tag.tabIndex = -1;
      tag.className = "tag";
      if (s.label) tag.append(Object.assign(document.createElement("b"), { textContent: s.label }));
      else {
        tag.innerHTML = `<b></b><span></span>`;
        tag.firstChild.textContent = i + 1;
        tag.lastChild.textContent = percent(s.rounds, s.of) + "%";
      }
      tag.onclick = () => $("spots")?.children[i]?.click();
      labels.append(tag);
      return { at, ring, column, tag, high: s.label ? 2.7 * FIGURE : 0 };
    });
    update();
  }

  function buildHeat() {
    const size = 1.25, bins = new Map(), wide = Math.sqrt(3) * size, tall = 1.5 * size;
    marks.at.forEach(p => {
      let best = null; // nearest hexagon centre, checking the two closest rows
      for (const row of [Math.floor(p.z / tall), Math.ceil(p.z / tall)]) {
        const shift = row & 1 ? wide / 2 : 0, col = Math.round((p.x - shift) / wide), X = col * wide + shift, Z = row * tall;
        const d = Math.hypot(X - p.x, Z - p.z);
        if (!best || d < best.d) best = { d, X, Z, key: col + "," + row };
      }
      const b = bins.get(best.key) || { X: best.X, Z: best.Z, n: 0 };
      b.n++;
      bins.set(best.key, b);
    });
    const list = [...bins.values()], top = Math.max(...list.map(b => b.n), 1);
    const m = pool("heat", hex, new T.MeshStandardMaterial({ roughness: 0.35, metalness: 0.1, transparent: true, opacity: 0.93 }), list.length);
    m.castShadow = true;
    const ramp = [new T.Color(0.01, 0.13, 0.27), new T.Color(0.02, 0.42, 0.85), new T.Color(1.5, 0.5, 0.05), new T.Color(3.2, 1.9, 0.7)];
    list.forEach((b, i) => {
      const t = Math.sqrt(b.n / top) * 2.999, a = Math.floor(t), c = ramp[a].clone().lerp(ramp[a + 1], t - a), tallness = 0.4 + 9 * (b.n / top) ** 0.8;
      put(m, i, new T.Vector3(b.X, heightAt(b.X, b.Z) - 0.1, b.Z), 0, size * 0.93, tallness, size * 0.93, c, 1);
    });
  }

  // Names on the map: where each side starts, and the spike sites
  let signs = [], signGroup = new T.Group();
  scene.add(signGroup);
  function places(list) {
    labels.querySelectorAll(".sign").forEach(t => t.remove());
    signGroup.traverse(m => { m.geometry?.dispose(); m.material?.dispose(); });
    scene.remove(signGroup);
    scene.add(signGroup = new T.Group());
    signs = list.map(p => {
      const at = place(p.x, p.y), site = p.kind === "site", tag = document.createElement("div");
      const ring = new T.Mesh(new T.RingGeometry(site ? 3.6 : 3.1, site ? 4.1 : 3.4, site ? 4 : 48).rotateZ(Math.PI / 4).rotateX(-Math.PI / 2),
        glow({ color: site ? new T.Color(0.75, 0.85, 0.9) : new T.Color(0.25, 0.4, 0.46), side: T.DoubleSide }));
      ring.position.copy(at); ring.position.y += 0.3;
      signGroup.add(ring);
      tag.className = "sign " + p.kind;
      tag.textContent = p.text;
      labels.append(tag);
      return { at, tag, site, aside: ASIDE[0], shown: "" };
    });
    wake();
  }

  function update() { // called again on every step while a round is playing
    if (!marks) return;
    const playing = clock !== null, many = marks.points.length > 500, heat = marks.heat && !playing;
    const { fans, pins, pawns, rings, lines, crosses } = pools;
    if (pools.heat) pools.heat.visible = heat;
    marks.points.forEach((p, i) => {
      const v = heat ? 0 : marks.amount(p), at = marks.at[i], live = playing && p.seconds !== null;
      const pop = live ? Math.min(1, (1 - v) * 14 + 0.25) : 1, turnY = Math.atan2(p.ax || 0, p.ay || 0);
      const aim = p.ax || p.ay;
      const raised = lift => new T.Vector3(at.x, at.y + lift, at.z);
      put(fans, i, raised(0.14), turnY, (live ? 9 : many ? 3 : 4.4), 1, (live ? 9 : many ? 3 : 4.4), blue, aim ? v * (live ? 0.7 : many ? 0.1 : 0.2) : 0);
      const isDeath = p.kind === "death", isSeen = p.kind === "seen", stands = p.kind === "stand";
      const small = many ? 0.85 : 1.35;
      put(pins, i, at, 0, small, small, small, isSeen ? pale : blue, live || isDeath || isSeen || stands ? 0 : v);
      put(pawns, i, at, p.kind === "kill" && marks.end[i] ? Math.atan2(-(marks.end[i].z - at.z), marks.end[i].x - at.x) : turnY,
        3.6 * pop * Math.sqrt(v), 3.6 * pop * Math.sqrt(v), 3.6 * pop * Math.sqrt(v), blue, live && !isDeath ? 0.5 + 0.7 * v : 0);
      put(rings, i, raised(0.16), 0, isSeen ? 1.3 : 1.2 + (live ? (1 - v) * 7 : 0), 1, isSeen ? 1.3 : 1.2 + (live ? (1 - v) * 7 : 0), isDeath ? hot : isSeen ? pale : blue, live ? v * v * 0.8 : isSeen ? v * 0.8 : 0);
      put(crosses, i, raised(0.35), 0, 1.35, 1.35, 1.35, hot, isDeath ? v : 0);
      const to = marks.end[i];
      if (to && v > 0) { // the shot
        const from = raised(1.6), dir = to.clone().sub(from), len = dir.length(), thick = live ? 0.09 + 0.3 * v * v : 0.12;
        o.position.copy(from);
        o.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), dir.normalize());
        o.scale.set(len, thick, thick); o.updateMatrix();
        lines.setMatrixAt(i, o.matrix);
        lines.setColorAt(i, tone.copy(blue).multiplyScalar(live ? 2.4 * v * v : 0.7 * v));
      } else lines.setMatrixAt(i, nothing);
    });
    for (const m of [fans, pins, pawns, rings, lines, crosses]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    labelled.forEach((s, i) => {
      const on = i === picked, dim = (picked < 0 || on ? 1 : 0.25) * (playing ? 0.45 : 1);
      s.ring.material.opacity = dim;
      s.column.material.opacity = (on ? 0.3 : 0.2) * dim;
      s.column.scale.y = on ? 11 : 5;
      s.tag.classList.toggle("on", on);
      s.tag.style.opacity = dim < 0.4 ? 0.45 : 1;
    });
    if (heat || pools.heat) renderer.shadowMap.needsUpdate = true;
    wake();
  }

  // ---- camera
  let flight = null, spin = 0, panel = 0, topBar = 0, bottomBar = 0;
  function homeView(flat) {
    const free = Math.max(0.3, (wide - panel) / Math.max(1, tall - topBar - bottomBar)), half = Math.tan(FOV * Math.PI / 360) * (tall - topBar - bottomBar) / tall;
    const turned = Math.abs(Math.sin(spin)) > 0.7, w = turned ? box.d : box.w, d = turned ? box.w : box.d;
    const lean = flat ? 0.0001 : 0.80, distance = 1.0 * Math.max((flat ? d : d * 0.86) / 2 / half, w / 2 / half / free) + (flat ? 0 : 6);
    return { target: new T.Vector3(box.cx, box.middle || 0, box.cz), radius: distance, polar: lean, angle: spin };
  }
  let aim = "home"; // what the camera is on, kept when the window changes size
  function fly(to, time = 1200, arrive = false) {
    if (calm) time = 0;
    let end;
    aim = to;
    if (to === "home" || to === "top") end = homeView(to === "top");
    else if (to.target) end = { target: to.target.clone(), radius: to.radius, polar: to.polar, angle: spin };
    else { end = { target: to.clone(), radius: Math.max(62, box.size * 0.62), polar: 0.92, angle: spin }; }
    const start = arrive ? { ...end, radius: end.radius * 1.9, polar: 1.28, angle: end.angle - 1.5 } : now();
    while (end.angle - start.angle > Math.PI) start.angle += 2 * Math.PI;
    while (end.angle - start.angle < -Math.PI) start.angle -= 2 * Math.PI;
    flight = { start, end, began: performance.now(), time, long: arrive };
    wake();
  }
  function now() {
    const v = camera.position.clone().sub(controls.target);
    return { target: controls.target.clone(), radius: v.length(), polar: Math.acos(Math.max(-1, Math.min(1, v.y / v.length()))), angle: Math.atan2(v.x, v.z) };
  }
  function setCamera(s) {
    controls.target.copy(s.target);
    camera.position.set(s.target.x + s.radius * Math.sin(s.polar) * Math.sin(s.angle), s.target.y + s.radius * Math.cos(s.polar), s.target.z + s.radius * Math.sin(s.polar) * Math.cos(s.angle));
    camera.lookAt(s.target);
  }
  controls.addEventListener("start", () => { flight = null; wake(); });
  controls.addEventListener("change", wake);

  function frameView() { // keeps the map centred in the space the panels leave free
    camera.aspect = wide / tall;
    if (filming) camera.setViewOffset(wide, tall, panel < 0 ? panel * 0.36 : panel / 2, 0, wide, tall); else camera.setViewOffset(wide, tall, panel / 2, (bottomBar - topBar) / 2, wide, tall);
    camera.updateProjectionMatrix();
  }

  // ---- drawing: full speed while something happens, gently otherwise
  let awake = 0, running = false, lastFrame = 0, gaps = [], rest = 0, skipped = 0, showreel = null;
  const ambient = () => !calm && grade_ < 3 && !document.hidden;
  function wake() { awake = performance.now() + 700; if (!running) { running = true; lastFrame = 0; requestAnimationFrame(loop); } }
  document.addEventListener("visibilitychange", () => { lastFrame = 0; if (!document.hidden) wake(); });
  const spot = new T.Vector3(), eyeWas = new T.Matrix4(), lensWas = new T.Matrix4();
  function pinTo(tag, at, lift, shift = "-50%,-50%") { // moves a label to its place on screen
    spot.copy(at); spot.y += lift; spot.project(camera);
    const x = (spot.x + 1) / 2 * wide, y = (1 - spot.y) / 2 * tall, to = `translate(${shift}) translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    if (tag.at !== to) tag.style.transform = tag.at = to;
    return [x, y];
  }
  const ASIDE = [[0, 0], [0, 32], [0, -34], [66, 0], [-66, 0], [66, 32], [-66, 32], [0, 64]];
  function pinSite(s, names) { // steps aside when a player's name would cover the letter of the site
    const [x, y] = pinTo(s.tag, s.at, 2.8), free = ([dx, dy], more = 0) => names.every(n => Math.abs(n[0] - x - dx) > 62 + more || Math.abs(n[1] - 18 - y - dy) > 31 + more);
    if (s.aside !== ASIDE[0] && free(ASIDE[0], 14)) s.aside = ASIDE[0]; // back home once there is plenty of room
    if (!free(s.aside)) s.aside = ASIDE.find(a => free(a)) || s.aside;
    const [dx, dy] = s.aside, to = dx || dy ? `${dx}px ${dy}px` : "";
    if (s.shown !== to) s.tag.style.translate = s.shown = to;
  }
  function loop(t) {
    const resting = t > awake && !flight && !filming && clock === null && !showreel;
    if (resting && !ambient()) { running = false; return; }
    requestAnimationFrame(loop);
    if (resting && (skipped = (skipped + 1) % 3)) return; // a slower pace is plenty for drifting clouds
    const gap = lastFrame ? t - lastFrame : 16, dt = Math.min(0.05, Math.max(0, gap / 1000));
    lastFrame = t;
    if (choice === "auto" && !resting && gap < 1000 && !document.hidden && arena?.group.visible && grade_ < FAST) { // too slow: make the picture lighter
      if (rest > 0) rest--; else gaps.push(gap);
      if (gaps.length >= 20) {
        const usual = gaps.sort((a, b) => a - b)[10];
        gaps = [];
        if (usual > 23) { setQuality(Math.min(FAST, grade_ + (usual > 45 ? 2 : 1))); store.set("graphics-found", { level: grade_, day: today }); rest = 12; }
      }
    }
    if (filming) {
      camera.fov = 46; camera.near = 0.45; camera.far = 420; frameView();
      camera.position.copy(filming.at); camera.lookAt(filming.to);
    } else if (showreel) showreel(t / 1000, dt);
    else if (flight) {
      const f = flight.time ? Math.min(1, (t - flight.began) / flight.time) : 1, x = Math.max(0, f), e = flight.long ? 1 - (1 - x) ** 4 : x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2, mix = (a, b) => a + (b - a) * e, { start: a, end: b } = flight;
      setCamera({ target: a.target.clone().lerp(b.target, e), radius: mix(a.radius, b.radius), polar: Math.max(0.0001, mix(a.polar, b.polar)), angle: mix(a.angle, b.angle) });
      if (f >= 1) flight = null;
    } else {
      controls.autoRotate = clock !== null && !calm;
      controls.autoRotateSpeed = 0.8;
      controls.update();
    }
    camera.updateMatrixWorld();
    const near = camera.position.distanceTo(filming ? filming.to : controls.target), want = filming ? 3.3 : near < 55 ? 2.4 : 1.7;
    if (Math.abs(want - level) > 0.004) { level = filming ? want : level + (want - level) * (1 - Math.exp(-dt * 5)); if (arena?.setWalls(level)) renderer.shadowMap.needsUpdate = true; }
    dim += (wantDim - dim) * (1 - Math.exp(-dt * 5));
    kit.calm.value = dim * 0.62;
    sun.intensity = look.power * (1 - dim * 0.42);
    animate(dt);
    layStudy();
    ageFloats(dt * (filming ? Math.max(rate, 0.15) : 1));
    ageSparks(dt * (filming ? Math.max(rate, 0.15) : 1));
    drift(dt * (filming ? Math.max(rate, 0.15) : 1));
    if (reveal) { reveal.grow.value = Math.min(99, reveal.grow.value + dt * 34); reveal.time.value = t / 1000; }
    for (const f of ghosts) { f.root.scale.setScalar(size); FigureKit.pose(f, dt, { aim: 1 }); f.mesh.material.opacity += ((reveal.grow.value > f.far ? 0.62 + 0.2 * Math.sin(t / 260) : 0) - f.mesh.material.opacity) * (1 - Math.exp(-dt * 7)); }
    if (dust) dust.material.uniforms.time.value = t / 1000;
    FigureKit.clock.value = t / 1000;
    finish.uniforms.cut.value *= Math.exp(-dt * 9);
    finish.uniforms.film.value = filming ? 1 : 0;
    finish.uniforms.seed.value = t % 7;
    points.material.uniforms.tall.value = tall * dpr / 2;
    // the clouds drift slowly: they are only drawn on every frame while the camera moves
    if (++skyAge > 5 || !eyeWas.equals(camera.matrixWorld) || !lensWas.equals(camera.projectionMatrix)) { skyAge = 0; eyeWas.copy(camera.matrixWorld); lensWas.copy(camera.projectionMatrix); sky.draw(camera, calm ? 40 : t / 1000); }
    finish.draw(scene, camera);
    if (arena?.group.visible && stage.classList.contains("arriving")) requestAnimationFrame(() => stage.classList.remove("arriving"));
    for (const s of labelled) pinTo(s.tag, s.at, s.high || s.column.scale.y * 0.62);
    const names = [];
    if (!filming) for (const a of cast.values()) { const at = pinTo(a.tag, a.at, 2.15 * size, "-50%,-100%"); if (!a.tag.classList.contains("down")) names.push(at); }
    for (const s of signs) if (s.site) pinSite(s, names); else pinTo(s.tag, s.at, 2.8);
  }

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    const over = innerWidth > 900 && !document.body.classList.contains("landing"), bar = document.querySelector(".when"), side = document.querySelector(".findings"), head = document.querySelector("header");
    if (document.body.classList.contains("landing")) panel = 0;
    const next = [document.body.classList.contains("landing") && innerWidth > 900 ? -w * 0.34 : over && side ? side.offsetWidth + 20 : 0, over ? head.offsetHeight : 0, over ? (bar ? bar.offsetHeight + 40 : 30) : 0];
    if (w === wide && h === tall && next[0] === panel && next[1] === topBar && next[2] === bottomBar) return;
    const same = w === wide && h === tall;
    [wide, tall, panel, topBar, bottomBar] = [w, h, ...next];
    if (!same) setQuality(grade_);
    frameView();
    if (arena && !showreel) { if (flight) flight.end = aim === "home" || aim === "top" ? homeView(aim === "top") : flight.end; else fly(aim, 0); }
    wake();
  }
  new ResizeObserver(resize).observe(stage);
  new ResizeObserver(resize).observe(document.querySelector("header"));
  resize();
  document.fonts?.ready.then(resize);
  if (!arena) requestAnimationFrame(() => setTimeout(() => { if (!arena) { setCamera({ target: new T.Vector3(0, 0, 0), radius: 60, polar: 1.50, angle: 0.62 }); stage.classList.remove("arriving"); wake(); } }));

  return {
    canvas, show, update, places, actors, moveActors, bullets, onFall: f => { fellDown = f; }, spark, spike, film, endFilm, refit: () => { resize(); }, showStudy, clearStudy, cover, seen: (a, b) => { const p = place(a.x, a.y, 0, a.z), q = place(b.x, b.y, 0, b.z); return sees(p.x, p.z, q.x, q.z, p.y, q.y); },
    lookAt: (x, y, z, x2, y2, z2, least = 42) => { const a = place(x, y, 0, z), b = place(x2, y2, 0, z2); fly({ target: a.clone().lerp(b, 0.5), radius: Math.min(homeView().radius, Math.max(least, a.distanceTo(b) * 3.2)), polar: 0.55 }, 900); }, blind, clearBlind, onFloor, across: (x, y, z) => { const p = place(x, y, 1, z).project(camera); return p.z > 1 ? 0 : Math.max(-1, Math.min(1, p.x)); }, // where on the screen something is, from left to right
    clearLine: (x, y, x2, y2) => arena?.sees(y / 100, -x / 100, y2 / 100, -x2 / 100) || false,
    ground: buildGround, place, setCamera, box: () => box,
    direct: fn => { showreel = fn; if (fn) flight = null; wake(); }, // hands the camera to a page's own animation
    quality: q => { if (q) { choice = q; store.set("graphics", q); if (q === "auto") store.set("graphics-found", {}); setQuality(q === "fast" ? FAST : q === "best" ? 0 : 1); } return choice; },
    top: () => fly("top"), home: () => fly("home"),
    rotate: () => { spin += Math.PI / 2; fly("home"); },
    focus: i => i < 0 ? fly("home") : fly(labelled[i].at),
    screen: () => { const p = new T.Vector3(); return marks.at.map(a => { p.copy(a); p.y += 1.2; p.project(camera); return [(p.x + 1) / 2 * wide, (1 - p.y) / 2 * tall]; }); },
  };
}
