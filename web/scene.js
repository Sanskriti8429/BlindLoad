"use strict";
/* The 3D map. Everything is built from the match data: the floor from where
   players were seen, its height from where abilities were cast. The low walls
   mark the edge of that area; they are not the game's real walls.
   Units: 1 = 1 metre. Game x points up the screen, game y to the right. */

function createWorld(stage) {
  const canvas = document.createElement("canvas");
  let renderer;
  try {
    renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  } catch { return null; } // no 3D on this computer: the flat map is used instead
  canvas.className = "world";
  stage.prepend(canvas);
  const labels = document.createElement("div");
  labels.className = "labels";
  stage.append(labels);

  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const scene = new T.Scene();
  scene.background = new T.Color(0x070d12);
  scene.fog = new T.FogExp2(0x070d12, 0.0032);
  const camera = new T.PerspectiveCamera(32, 1, 1, 900);
  const controls = new T.OrbitControls(camera, canvas);
  Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, maxPolarAngle: 1.38, minDistance: 18, maxDistance: 330, screenSpacePanning: false });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  scene.add(new T.HemisphereLight(0x8fc4e0, 0x0a141b, 1.0));
  const sun = new T.DirectionalLight(0xffe2bd, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);
  const rim = new T.DirectionalLight(0x3aa8e0, 1.5);
  scene.add(rim, rim.target);

  const composer = new T.EffectComposer(renderer, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 }));
  composer.addPass(new T.RenderPass(scene, camera));
  const bloom = new T.UnrealBloomPass(new T.Vector2(4, 4), 0.5, 0.5, 0.8);
  composer.addPass(bloom);
  composer.addPass(new T.OutputPass());

  // ---- the ground, built once per map
  let model = null, heightAt = () => 0, box = { cx: 0, cz: 0, w: 60, d: 60 }, floorCells = null, labelled = [];

  function surfaceMaterial() {
    const m = new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.86, metalness: 0.06 });
    m.onBeforeCompile = s => { // grid, height lines and a little grain, drawn in the shader
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vPlace;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPlace = position;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
        varying vec3 vPlace;
        float grain(vec2 p) { return fract(sin(dot(floor(p), vec2(127.1, 311.7))) * 43758.5453); }
        float stripe(float v, float every, float width) {
          float d = abs(fract(v / every - 0.5) - 0.5) * every;
          return 1.0 - smoothstep(0.0, max(fwidth(v), 1e-4) * width, d);
        }`)
        .replace("#include <color_fragment>", `#include <color_fragment>
        float slab = grain(vPlace.xz / 2.0) * 0.10 + grain(vPlace.xz * 5.0) * 0.05;
        diffuseColor.rgb *= 0.92 + slab;
        diffuseColor.rgb *= 1.0 - 0.16 * max(stripe(vPlace.x, 2.0, 1.2), stripe(vPlace.z, 2.0, 1.2));
        diffuseColor.rgb += vec3(0.012, 0.045, 0.062) * max(stripe(vPlace.x, 10.0, 1.4), stripe(vPlace.z, 10.0, 1.4));
        diffuseColor.rgb += vec3(0.008, 0.04, 0.055) * stripe(vPlace.y, 1.0, 1.3);`);
    };
    return m;
  }

  function buildGround(cells) {
    if (cells === floorCells) return;
    floorCells = cells;
    if (model) { scene.remove(model); model.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); }); }
    model = null;
    if (!cells.length) return;
    const pad = 7;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of cells) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    x0 -= pad; y0 -= pad;
    const W = y1 - y0 + pad + 1, D = x1 - x0 + pad + 1; // columns follow game y, rows follow game x
    let mask = new Float32Array(W * D), high = new Float32Array(W * D), known = new Uint8Array(W * D);
    for (const [x, y, h = 0] of cells) { const i = (x - x0) * W + (y - y0); mask[i] = 1; high[i] = h; known[i] = 1; }

    const around = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
    const spread = (a, want) => a.map((v, i) => { // grow (1) or shrink (0) the shape by one square
      const r = Math.floor(i / W), c = i % W;
      if (r < 1 || c < 1 || r > D - 2 || c > W - 2) return 0;
      return around.some(o => a[i + o] === want) ? want : v;
    });
    mask = spread(spread(mask, 1), 0); // closes gaps of up to 2 m left by patchy data
    for (let pass = 0; pass < pad; pass++) { // carry heights outwards for the walls
      const was = known.slice();
      for (let i = W + 1; i < W * D - W - 1; i++) {
        if (was[i]) continue;
        let sum = 0, n = 0;
        for (const o of around) if (was[i + o]) { sum += high[i + o]; n++; }
        if (n) { high[i] = sum / n; known[i] = 1; }
      }
    }
    const smooth = (a, sigma) => {
      const reach = Math.ceil(sigma * 3), k = [];
      for (let i = -reach; i <= reach; i++) k.push(Math.exp(-0.5 * (i / sigma) ** 2));
      const total = k.reduce((p, q) => p + q), out = new Float32Array(a.length), mid = new Float32Array(a.length);
      const clamp = (v, n) => Math.max(0, Math.min(n - 1, v));
      for (let r = 0; r < D; r++) for (let c = 0; c < W; c++) { let s = 0; for (let j = -reach; j <= reach; j++) s += a[r * W + clamp(c + j, W)] * k[j + reach]; mid[r * W + c] = s / total; }
      for (let r = 0; r < D; r++) for (let c = 0; c < W; c++) { let s = 0; for (let j = -reach; j <= reach; j++) s += mid[clamp(r + j, D) * W + c] * k[j + reach]; out[r * W + c] = s / total; }
      return out;
    };
    const field = smooth(mask, 1.0), shade = smooth(mask, 2.4);
    high = smooth(high, 0.7);
    const sample = (a, c, r) => { // bilinear, in grid units
      c = Math.max(0, Math.min(W - 1.001, c)); r = Math.max(0, Math.min(D - 1.001, r));
      const i = Math.floor(c), j = Math.floor(r), u = c - i, v = r - j, p = j * W + i;
      return (a[p] * (1 - u) + a[p + 1] * u) * (1 - v) + (a[p + W] * (1 - u) + a[p + W + 1] * u) * v;
    };
    // grid (c, r) -> world. Square centres sit at +0.5 m.
    const toX = c => c + y0 + 0.5, toZ = r => -(r + x0 + 0.5);
    heightAt = (X, Z) => sample(high, X - y0 - 0.5, -Z - x0 - 0.5);
    const base = -3.2;

    // Marching squares: cuts a smooth outline and returns its surface and its edge.
    const step = 0.5, inside = 0.5, rimEdge = 0.17;
    function cut(value) {
      const cols = Math.floor((W - 1) / step), rows = Math.floor((D - 1) / step), v = new Float32Array((cols + 1) * (rows + 1));
      for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) v[r * (cols + 1) + c] = value(sample(field, c * step, r * step));
      const faces = [], edges = [];
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const p = r * (cols + 1) + c;
        const q = [[c, r, v[p]], [c + 1, r, v[p + 1]], [c + 1, r + 1, v[p + cols + 2]], [c, r + 1, v[p + cols + 1]]];
        const n = (q[0][2] > 0) + (q[1][2] > 0) + (q[2][2] > 0) + (q[3][2] > 0);
        if (!n) continue;
        const poly = [];
        for (let i = 0; i < 4; i++) {
          const a = q[i], b = q[(i + 1) % 4];
          if (a[2] > 0) poly.push([a[0] * step, a[1] * step, 0]);
          if ((a[2] > 0) !== (b[2] > 0)) {
            const t = a[2] / (a[2] - b[2]);
            poly.push([(a[0] + (b[0] - a[0]) * t) * step, (a[1] + (b[1] - a[1]) * t) * step, a[2] > 0 ? 1 : 2]);
          }
        }
        for (let i = 1; i < poly.length - 1; i++) faces.push(poly[0], poly[i], poly[i + 1]);
        poly.forEach((a, i) => { const b = poly[(i + 1) % poly.length]; if (a[2] === 1 && b[2] === 2) edges.push([a, b]); });
      }
      return { faces, edges };
    }
    const geometry = (pos, col, nor) => {
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
      if (nor) g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); else g.computeVertexNormals();
      return g;
    };
    const levels = cells.map(c => c[2] || 0).sort((a, b) => a - b), topY = Math.max(levels[Math.floor(levels.length * 0.9)], 1);
    function top(part, lift, paint) {
      const pos = [], col = [], nor = [];
      for (const [c, r] of part.faces) {
        const h = sample(high, c, r);
        pos.push(toX(c), h + lift, toZ(r));
        const dx = sample(high, c + 0.5, r) - sample(high, c - 0.5, r), dz = sample(high, c, r - 0.5) - sample(high, c, r + 0.5);
        const len = Math.hypot(dx, 1, dz);
        nor.push(-dx / len, 1 / len, -dz / len);
        col.push(...paint(c, r, h));
      }
      return geometry(pos, col, nor);
    }
    function sides(part, from, to, low, up) { // vertical faces along the outline
      const pos = [], col = [];
      for (const [a, b] of part.edges) {
        const ha = sample(high, a[0], a[1]), hb = sample(high, b[0], b[1]);
        const A0 = [toX(a[0]), from(ha), toZ(a[1])], A1 = [A0[0], to(ha), A0[2]], B0 = [toX(b[0]), from(hb), toZ(b[1])], B1 = [B0[0], to(hb), B0[2]];
        pos.push(...A0, ...B0, ...B1, ...A0, ...B1, ...A1);
        col.push(...low, ...low, ...up, ...low, ...up, ...up);
      }
      return geometry(pos, col);
    }
    model = new T.Group();
    const add = (g, material, cast, receive) => { const m = new T.Mesh(g, material); m.castShadow = cast; m.receiveShadow = receive; model.add(m); return m; };
    const floor = cut(v => v - inside + 0.05), wall = cut(v => Math.min(v - rimEdge, inside - v)), whole = cut(v => v - rimEdge);
    const surface = surfaceMaterial();
    add(top(floor, 0, (c, r, h) => {
      const near = Math.min(1, Math.max(0, (sample(shade, c, r) - 0.42) / 0.5)), t = Math.max(0, Math.min(1, h / topY)), k = 0.62 + 0.38 * near;
      return [(0.05 + 0.10 * t * t) * k, (0.128 + 0.12 * t) * k, (0.19 + 0.12 * t) * k];
    }), surface, false, true);
    const wallHeight = 1.5, solid = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15, side: T.DoubleSide });
    add(top(wall, wallHeight, () => [0.17, 0.33, 0.42]), solid, true, true);
    add(sides(wall, h => h - 0.05, h => h + wallHeight, [0.02, 0.05, 0.07], [0.08, 0.16, 0.205]), solid, true, true);
    add(sides(whole, () => base, h => h + 0.02, [0.012, 0.025, 0.035], [0.075, 0.13, 0.16]), solid, false, false);
    const line = []; // thin light on top of the wall
    for (const [a, b] of whole.edges) for (const p of [a, b]) line.push(toX(p[0]), sample(high, p[0], p[1]) + wallHeight + 0.03, toZ(p[1]));
    const lg = new T.BufferGeometry();
    lg.setAttribute("position", new T.Float32BufferAttribute(line, 3));
    model.add(new T.LineSegments(lg, new T.LineBasicMaterial({ color: new T.Color(0.16, 0.72, 1.05) })));
    // the table it stands on
    const size = Math.max(W, D);
    box = { cx: toX(W / 2 - 0.5), cz: toZ(D / 2 - 0.5), w: W - 2 * pad, d: D - 2 * pad, size };
    const table = new T.Mesh(new T.CircleGeometry(size * 2.4, 96).rotateX(-Math.PI / 2), new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { r: { value: size } },
      vertexShader: "varying vec2 p; void main(){ p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
      fragmentShader: `varying vec2 p; uniform float r;
        float ln(float v, float e){ float d = abs(fract(v/e-.5)-.5)*e; return 1.-smoothstep(0., fwidth(v)*1.3, d); }
        void main(){ float d = length(p)/r; float g = max(ln(p.x,10.), ln(p.y,10.));
          float a = exp(-d*d*2.1); gl_FragColor = vec4(mix(vec3(.018,.05,.07), vec3(.06,.17,.22), g*.55), a); }` }));
    table.position.set(box.cx, base, box.cz);
    model.add(table);
    scene.add(model);
    sun.target.position.set(box.cx, 0, box.cz);
    sun.position.set(box.cx - size * 0.5, size * 1.05, box.cz - size * 0.34);
    rim.target.position.copy(sun.target.position);
    rim.position.set(box.cx + size, size * 0.35, box.cz + size * 0.7);
    const s = size * 0.72;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: size * 2.6 });
    sun.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
    fly("home", calm ? 0 : 1500, true);
  }

  // ---- marks
  const place = (x, y, lift = 0) => { const X = y / 100, Z = -x / 100; return new T.Vector3(X, heightAt(X, Z) + lift, Z); };
  const sky = new T.Color(0.05, 0.62, 1.25), hot = new T.Color(1.9, 0.2, 0.12), amber = new T.Color(1.35, 0.58, 0.07), pale = new T.Color(0.42, 0.56, 0.62);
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
  const pawn = T.mergeGeometries([ // a simple playing piece holding something forward
    bare(new T.CapsuleGeometry(0.3, 0.62, 4, 12).translate(0, 0.95, 0)), bare(new T.CylinderGeometry(0.2, 0.42, 0.62, 12).translate(0, 0.31, 0)),
    bare(new T.SphereGeometry(0.23, 14, 10).translate(0, 1.82, 0)), bare(new T.BoxGeometry(0.85, 0.11, 0.11).translate(0.48, 1.24, 0.17))]);
  const pin = T.mergeGeometries([bare(new T.CylinderGeometry(0.045, 0.045, 1.5, 6).translate(0, 0.75, 0)), bare(new T.SphereGeometry(0.27, 14, 10).translate(0, 1.62, 0))]);
  const cross = T.mergeGeometries([bare(new T.BoxGeometry(2, 0.2, 0.38).rotateY(Math.PI / 4)), bare(new T.BoxGeometry(2, 0.2, 0.38).rotateY(-Math.PI / 4))]);
  const ringShape = new T.RingGeometry(0.5, 0.74, 28).rotateX(-Math.PI / 2);
  const beamShape = new T.BoxGeometry(1, 1, 1).translate(0.5, 0, 0);
  const hex = new T.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);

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
    group.traverse(m => { if (m.isInstancedMesh) { m.material.dispose(); m.dispose(); } else if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } });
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
    if (marks.heat) buildHeat();
    labels.replaceChildren();
    labelled = marks.spots.map((s, i) => {
      const at = place(s.x, s.y), r = marks.radius / 100, g = new T.Group();
      const ring = new T.Mesh(new T.RingGeometry(r - 0.22, r, 72).rotateX(-Math.PI / 2), glow({ color: amber.clone(), side: T.DoubleSide, depthTest: false }));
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
      tag.innerHTML = `<b></b><span></span>`;
      tag.firstChild.textContent = i + 1;
      tag.lastChild.textContent = percent(s.rounds, s.of) + "%";
      tag.onclick = () => $("spots").children[i]?.click();
      labels.append(tag);
      return { at, ring, column, tag };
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
      put(fans, i, raised(0.14), turnY, (live ? 9 : many ? 3 : 4.4), 1, (live ? 9 : many ? 3 : 4.4), sky, aim ? v * (live ? 0.7 : many ? 0.1 : 0.2) : 0);
      const isDeath = p.kind === "death", isSeen = p.kind === "seen";
      const small = many ? 0.85 : 1.35;
      put(pins, i, at, 0, small, small, small, isSeen ? pale : sky, live || isDeath || isSeen ? 0 : v);
      put(pawns, i, at, p.kind === "kill" && marks.end[i] ? Math.atan2(-(marks.end[i].z - at.z), marks.end[i].x - at.x) : turnY,
        3.6 * pop * Math.sqrt(v), 3.6 * pop * Math.sqrt(v), 3.6 * pop * Math.sqrt(v), sky, live && !isDeath ? 0.5 + 0.7 * v : 0);
      put(rings, i, raised(0.16), 0, isSeen ? 1.3 : 1.2 + (live ? (1 - v) * 7 : 0), 1, isSeen ? 1.3 : 1.2 + (live ? (1 - v) * 7 : 0), isDeath ? hot : isSeen ? pale : sky, live ? v * v * 0.8 : isSeen ? v * 0.8 : 0);
      put(crosses, i, raised(0.35), 0, 1.35, 1.35, 1.35, hot, isDeath ? v : 0);
      const to = marks.end[i];
      if (to && v > 0) { // the shot
        const from = raised(1.6), dir = to.clone().sub(from), len = dir.length(), thick = live ? 0.09 + 0.3 * v * v : 0.12;
        o.position.copy(from);
        o.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), dir.normalize());
        o.scale.set(len, thick, thick); o.updateMatrix();
        lines.setMatrixAt(i, o.matrix);
        lines.setColorAt(i, tone.copy(sky).multiplyScalar(live ? 2.4 * v * v : 0.7 * v));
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
  let flight = null, spin = 0, panel = 0, topBar = 0, bottomBar = 0, wide = 1, tall = 1;
  function homeView(flat) {
    const free = Math.max(0.3, (wide - panel) / Math.max(1, tall - topBar - bottomBar)), half = Math.tan(camera.fov * Math.PI / 360) * (tall - topBar - bottomBar) / tall;
    const turned = Math.abs(Math.sin(spin)) > 0.7, w = turned ? box.d : box.w, d = turned ? box.w : box.d;
    const lean = flat ? 0.0001 : 0.72, distance = 1.06 * Math.max((flat ? d : d * 0.86) / 2 / half, w / 2 / half / free) + (flat ? 0 : 6);
    return { target: new T.Vector3(box.cx, 0, box.cz), radius: distance, polar: lean, angle: spin };
  }
  function fly(to, time = 900, arrive = false) {
    let end;
    if (to === "home" || to === "top") end = homeView(to === "top");
    else { end = { ...now(), target: to.clone(), radius: 62, polar: 0.92 }; }
    const start = arrive ? { ...end, radius: end.radius * 1.5, polar: 0.05, angle: end.angle - 0.9 } : now();
    while (end.angle - start.angle > Math.PI) start.angle += 2 * Math.PI;
    while (end.angle - start.angle < -Math.PI) start.angle -= 2 * Math.PI;
    flight = { start, end, began: performance.now(), time };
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

  // ---- drawing: only when something moves
  let awake = 0, running = false;
  function wake() { awake = performance.now() + 350; if (!running) { running = true; requestAnimationFrame(loop); } }
  function loop(t) {
    if (flight) {
      const f = flight.time ? Math.min(1, (t - flight.began) / flight.time) : 1, e = 1 - (1 - Math.max(0, f)) ** 3, mix = (a, b) => a + (b - a) * e;
      const { start: a, end: b } = flight;
      setCamera({ target: a.target.clone().lerp(b.target, e), radius: mix(a.radius, b.radius), polar: Math.max(0.0001, mix(a.polar, b.polar)), angle: mix(a.angle, b.angle) });
      if (f >= 1) flight = null;
      awake = t + 350;
    } else {
      controls.autoRotate = clock !== null && !calm;
      controls.autoRotateSpeed = 0.9;
      controls.update();
    }
    if (clock !== null) awake = t + 350;
    composer.render();
    const p = new T.Vector3();
    for (const s of labelled) {
      p.copy(s.at); p.y += s.column.scale.y * 0.62; p.project(camera);
      s.tag.style.transform = `translate(-50%,-50%) translate(${((p.x + 1) / 2 * wide).toFixed(1)}px,${((1 - p.y) / 2 * tall).toFixed(1)}px)`;
    }
    if (t < awake) requestAnimationFrame(loop); else running = false;
  }

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    const over = innerWidth > 900, bar = document.querySelector(".when"), side = document.querySelector(".findings"), head = document.querySelector("header");
    const next = [over ? side.offsetWidth + 20 : 0, over ? head.offsetHeight : 40, over ? bar.offsetHeight + 40 : 10];
    if (w === wide && h === tall && next[0] === panel && next[1] === topBar && next[2] === bottomBar) return;
    [wide, tall, panel, topBar, bottomBar] = [w, h, ...next];
    const dpr = Math.min(devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr); composer.setSize(w, h);
    camera.aspect = w / h;
    camera.setViewOffset(w, h, panel / 2, (bottomBar - topBar) / 2, w, h); // keeps the map centred in the free space
    if (model) fly("home", 0);
    wake();
  }
  new ResizeObserver(resize).observe(stage);
  new ResizeObserver(resize).observe(document.querySelector("header"));
  resize();
  document.fonts?.ready.then(resize);

  return {
    canvas, show, update,
    ground: buildGround,
    top: () => fly("top"), home: () => fly("home"),
    rotate: () => { spin += Math.PI / 2; fly("home"); },
    focus: i => i < 0 ? fly("home") : fly(labelled[i].at),
    screen: () => { const p = new T.Vector3(); return marks.at.map(a => { p.copy(a); p.y += 1.2; p.project(camera); return [(p.x + 1) / 2 * wide, (1 - p.y) / 2 * tall]; }); },
  };
}
