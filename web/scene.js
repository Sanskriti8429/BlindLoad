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

  { // light from all around, so metal and wet floor have something to reflect
    const maker = new T.PMREMGenerator(renderer);
    scene.environment = maker.fromScene(new T.RoomEnvironment(), 0.03).texture;
    scene.environmentIntensity = 0.34;
    maker.dispose();
  }
  const composer = new T.EffectComposer(renderer, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 }));
  composer.addPass(new T.RenderPass(scene, camera));
  const corners = new T.GTAOPass(scene, camera, 4, 4); // soft shade where walls meet the floor
  corners.updateGtaoMaterial({ radius: 2.6, distanceExponent: 1.4, thickness: 1.5, scale: 1.25, samples: 12 });
  corners.blendIntensity = 0.9;
  corners._overrideVisibility = () => scene.traverse(o => { // light, lines and glass cast no soft shade
    if (o.visible && (o.isLine || o.isPoints || o.material?.transparent)) { o.visible = false; corners._visibilityCache.push(o); }
  });
  corners._restoreVisibility = () => { corners._visibilityCache.forEach(o => { o.visible = true; }); corners._visibilityCache.length = 0; };
  composer.addPass(corners);
  const bloom = new T.UnrealBloomPass(new T.Vector2(4, 4), 0.5, 0.5, 0.8);
  composer.addPass(bloom);
  composer.addPass(new T.OutputPass());
  composer.addPass(new T.ShaderPass({ // final grade: cooler shadows, warmer lights, darker edges
    uniforms: { tDiffuse: { value: null } },
    vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 v;
      void main(){ vec3 c = texture2D(tDiffuse, v).rgb; float l = dot(c, vec3(.2126, .7152, .0722));
        c = mix(vec3(l), c, 1.14); c += mix(vec3(-.006, .004, .014), vec3(.016, .006, -.012), smoothstep(.15, .75, l));
        c = mix(c, c * c * (3. - 2. * c), .28); vec2 d = v - .5; c *= 1. - .55 * smoothstep(.28, .85, length(d));
        gl_FragColor = vec4(c, 1.); }` }));

  // ---- the ground, built once per map
  let model = null, heightAt = () => 0, box = { cx: 0, cz: 0, w: 60, d: 60 }, floorCells = null, labelled = [];

  function surfaceMaterial() {
    const m = new T.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.62, metalness: 0.12 });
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
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        float puddle = sin(vPlace.x * .21 + sin(vPlace.z * .13) * 2.) * sin(vPlace.z * .17 + 1.7);
        roughnessFactor = mix(roughnessFactor, .2, smoothstep(.35, .85, puddle)) + grain(vPlace.xz * 5.) * .1;`)
        .replace("#include <color_fragment>", `#include <color_fragment>
        float slab = grain(vPlace.xz / 2.0) * 0.10 + grain(vPlace.xz * 5.0) * 0.05;
        diffuseColor.rgb *= 0.92 + slab;
        diffuseColor.rgb *= 1.0 - 0.16 * max(stripe(vPlace.x, 2.0, 1.2), stripe(vPlace.z, 2.0, 1.2));
        diffuseColor.rgb += vec3(0.012, 0.045, 0.062) * max(stripe(vPlace.x, 10.0, 1.4), stripe(vPlace.z, 10.0, 1.4));
        diffuseColor.rgb += vec3(0.008, 0.04, 0.055) * stripe(vPlace.y, 1.0, 1.3);`);
    };
    return m;
  }

  let openAt = () => false; // is there floor at this place?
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
    openAt = (X, Z) => sample(field, X - y0 - 0.5, -Z - x0 - 0.5) > 0.44;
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
    const wallHeight = 1.5, solid = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.55, side: T.DoubleSide });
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
    queueMicrotask(wake);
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

  // Original playing pieces, one shape per role. They are not the game's agents.
  const figures = new Map();
  function paint(g, color) {
    g = g.index ? g.toNonIndexed() : g;
    g.deleteAttribute("uv");
    const c = new T.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new T.Float32BufferAttribute(a, 3));
    return g;
  }
  function figureShape(role, color) { // faces along +x
    const key = role + color;
    if (figures.has(key)) return figures.get(key);
    const dark = 0x1b262d, cloth = 0x3d4f58, armour = 0x5d717b, V = (x, y, z) => new T.Vector3(x, y, z);
    const b = (w, h, d, x, y, z, c, tilt = 0, yaw = 0) => paint(new T.BoxGeometry(w, h, d).rotateZ(tilt).rotateY(yaw).translate(x, y, z), c);
    const ball = (r, x, y, z, c, flat = 1) => paint(new T.SphereGeometry(r, 18, 12).scale(1, flat, 1).translate(x, y, z), c);
    const limb = (a, z, thick, thin, c, sides = 10) => { // a tapered part from one point to another
      const way = z.clone().sub(a), m = new T.Matrix4().compose(a.clone().lerp(z, 0.5), new T.Quaternion().setFromUnitVectors(V(0, 1, 0), way.clone().normalize()), V(1, 1, 1));
      return paint(new T.CylinderGeometry(thin, thick, way.length(), sides).applyMatrix4(m), c);
    };
    const leg = (z, front) => [limb(V(0, 0.92, z * 0.8), V(front + 0.1, 0.5, z), 0.125, 0.09, cloth), limb(V(front + 0.1, 0.5, z), V(front, 0.1, z), 0.09, 0.062, dark),
      b(0.1, 0.16, 0.13, front + 0.16, 0.5, z, armour, 0.15), b(0.31, 0.11, 0.13, front + 0.06, 0.055, z, dark), b(0.09, 0.05, 0.135, front + 0.17, 0.13, z, color, -0.3)];
    const arm = (z, elbow, hand) => [ball(0.105, 0, 1.44, z, cloth), limb(V(0, 1.44, z), elbow, 0.082, 0.064, cloth), limb(elbow, hand, 0.068, 0.05, dark), ball(0.058, hand.x, hand.y, hand.z, armour)];
    const parts = [
      ...leg(0.14, 0.12), ...leg(-0.14, -0.14),
      limb(V(-0.01, 0.86, 0), V(0, 1.06, 0), 0.19, 0.16, dark), limb(V(0, 1.04, 0), V(0, 1.5, 0), 0.165, 0.25, cloth), b(0.34, 0.055, 0.4, 0, 0.98, 0, armour),
      b(0.12, 0.3, 0.34, 0.17, 1.31, 0, armour, -0.08), b(0.03, 0.2, 0.07, 0.24, 1.33, 0, color, -0.08), b(0.14, 0.36, 0.32, -0.19, 1.3, 0, armour), b(0.03, 0.22, 0.05, -0.27, 1.3, 0, color),
      ...arm(-0.27, V(0.12, 1.14, -0.31), V(0.34, 1.25, -0.02)), ...arm(0.27, V(0.24, 1.17, 0.3), V(0.62, 1.28, 0.05)),
      limb(V(0, 1.48, 0), V(0.02, 1.6, 0), 0.075, 0.07, dark), ball(0.135, 0.03, 1.7, 0, cloth, 1.12), b(0.1, 0.075, 0.215, 0.12, 1.71, 0, color), b(0.13, 0.08, 0.16, 0.09, 1.61, 0, dark),
      b(0.26, 0.11, 0.055, 0.22, 1.32, -0.02, dark, 0.12), b(0.42, 0.075, 0.055, 0.54, 1.33, 0.02, armour), limb(V(0.7, 1.34, 0.03), V(1.02, 1.34, 0.05), 0.018, 0.018, dark), b(0.06, 0.17, 0.04, 0.46, 1.21, 0.01, dark, 0.2), b(0.13, 0.05, 0.035, 0.48, 1.41, 0.01, dark), b(0.18, 0.02, 0.06, 0.58, 1.33, 0.021, color)];
    if (role === "Duelist") parts.push( // swept fins and a crest
      b(0.5, 0.035, 0.13, -0.36, 1.6, 0.21, color, -0.6, 0.35), b(0.5, 0.035, 0.13, -0.36, 1.6, -0.21, color, -0.6, -0.35), b(0.36, 0.03, 0.1, -0.33, 1.28, 0.24, armour, -0.35, 0.35), b(0.36, 0.03, 0.1, -0.33, 1.28, -0.24, armour, -0.35, -0.35), b(0.24, 0.09, 0.03, -0.05, 1.87, 0, color, -0.35));
    if (role === "Initiator") parts.push( // radio pack with a dish
      b(0.2, 0.44, 0.34, -0.33, 1.32, 0, dark), limb(V(-0.36, 1.5, 0.12), V(-0.42, 2.15, 0.12), 0.013, 0.008, armour), ball(0.03, -0.42, 2.16, 0.12, color), limb(V(-0.36, 1.6, -0.11), V(-0.28, 1.72, -0.11), 0.03, 0.14, color, 16), ball(0.075, 0.03, 1.72, 0.14, armour), b(0.03, 0.05, 0.2, -0.44, 1.38, 0, color));
    if (role === "Controller") parts.push( // hood, long coat and two drifting orbs
      paint(new T.CylinderGeometry(0.2, 0.4, 0.82, 16, 1, true, Math.PI * 0.62, Math.PI * 1.76).translate(-0.03, 0.72, 0), cloth), paint(new T.TorusGeometry(0.4, 0.014, 6, 28).rotateX(Math.PI / 2).translate(-0.03, 0.32, 0), color),
      paint(new T.SphereGeometry(0.19, 18, 12, Math.PI * 1.25, Math.PI * 1.5, 0, Math.PI * 0.72).rotateY(Math.PI * 0.5).translate(-0.01, 1.71, 0), armour), ball(0.075, 0.05, 1.98, 0.36, color), ball(0.055, -0.16, 2.12, -0.32, color));
    if (role === "Sentinel") parts.push( // heavy shoulders and a shield on the back
      b(0.26, 0.09, 0.2, 0, 1.55, 0.31, armour, 0, 0), b(0.26, 0.09, 0.2, 0, 1.55, -0.31, armour), b(0.27, 0.025, 0.21, 0, 1.6, 0.31, color), b(0.27, 0.025, 0.21, 0, 1.6, -0.31, color),
      paint(new T.CylinderGeometry(0.36, 0.36, 0.05, 6).rotateZ(Math.PI / 2).translate(-0.35, 1.2, 0), dark), paint(new T.TorusGeometry(0.27, 0.018, 6, 6).rotateY(Math.PI / 2).translate(-0.39, 1.2, 0), color));
    const shape = T.mergeGeometries(parts);
    figures.set(key, shape);
    return shape;
  }
  const skin = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25, side: T.DoubleSide, envMapIntensity: 2.4 });
  skin.onBeforeCompile = sh => { // the coloured parts give off a little light
    sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nfloat bright = max(vColor.r, max(vColor.g, vColor.b)); totalEmissiveRadiance += vColor.rgb * smoothstep(.45, .8, bright) * .6;");
  };
  const FIGURE = 3; // figures are drawn three times life size, or nobody would see them
  let size = FIGURE; // and closer to life size when the camera is near
  function figure(role, color) {
    const m = new T.Mesh(figureShape(role, color), skin);
    m.castShadow = true;
    m.scale.setScalar(FIGURE);
    return m;
  }

  // ---- a real round: ten players who move
  let cast = new Map(), stageGroup = new T.Group();
  scene.add(stageGroup);
  function actors(list) {
    labels.querySelectorAll(".name").forEach(t => t.remove());
    stageGroup.children.filter(m => m.userData.ring).forEach(m => { m.geometry.dispose(); m.material.dispose(); });
    scene.remove(stageGroup);
    scene.add(stageGroup = new T.Group());
    cast = new Map(list.map(p => {
      const body = figure(p.role, p.color), tag = document.createElement("div");
      const ring = new T.Mesh(new T.RingGeometry(1.25, 1.55, 40).rotateX(-Math.PI / 2), glow({ color: new T.Color(p.color).multiplyScalar(1.4), side: T.DoubleSide }));
      ring.userData.ring = true;
      tag.className = "name";
      tag.style.setProperty("--team", "#" + new T.Color(p.color).getHexString());
      tag.textContent = p.name;
      labels.append(tag);
      stageGroup.add(body, ring);
      return [p.id, { body, ring, tag, at: new T.Vector3(), way: 0, down: false }];
    }));
  }
  function moveActors(list) { // [{ id, x, y, way: angle or null, down }]
    for (const p of list) {
      const a = cast.get(p.id);
      if (!a) continue;
      const to = place(p.x, p.y), gone = Math.hypot(to.x - a.at.x, to.z - a.at.z);
      if (p.way !== null) a.way = p.way; else if (gone > 0.02 && gone < 4) a.way = Math.atan2(-(to.z - a.at.z), to.x - a.at.x);
      a.at.copy(to);
      a.down = p.down;
      a.body.position.copy(to);
      let turnBy = a.way - a.body.rotation.y;
      turnBy = Math.atan2(Math.sin(turnBy), Math.cos(turnBy));
      a.body.rotation.y += gone > 4 ? turnBy : turnBy * 0.25;
      a.body.rotation.z = p.down ? Math.PI / 2 : 0;
      a.body.position.y += p.down ? 0.2 * size : gone > 0.01 ? Math.abs(Math.sin(performance.now() / 110)) * 0.22 : 0;
      a.body.visible = !p.down || p.fresh;
      a.ring.position.copy(to); a.ring.position.y += 0.18;
      a.ring.visible = !p.down;
      a.tag.classList.toggle("down", p.down);
    }
    renderer.shadowMap.needsUpdate = true;
    wake();
  }

  // Short-lived light: shots, hits and abilities
  let sparks = [];
  function spark(kind, from, to, seconds) {
    const a = place(from.x, from.y, 1.34 * size), color = kind === "shot" ? new T.Color(3.4, 2.1, 0.9) : kind === "hit" ? new T.Color(3, 0.45, 0.3) : sky.clone().multiplyScalar(1.3);
    let m;
    if (kind === "shot") {
      const b = place(to.x, to.y, 1.25 * size), dir = b.clone().sub(a);
      m = new T.Mesh(beamShape, glow({ color }));
      m.position.copy(a); m.scale.set(dir.length(), 0.1, 0.1);
      m.quaternion.setFromUnitVectors(new T.Vector3(1, 0, 0), dir.normalize());
    } else {
      m = new T.Mesh(ringShape, glow({ color, side: T.DoubleSide }));
      m.position.copy(place(from.x, from.y, 0.3));
    }
    m.userData = { kind, color: color.clone(), life: 1, seconds };
    stageGroup.add(m);
    sparks.push(m);
    wake();
  }
  function ageSparks(dt) {
    sparks = sparks.filter(m => {
      const u = m.userData;
      u.life -= dt / u.seconds;
      if (u.life <= 0) { stageGroup.remove(m); m.material.dispose(); return false; }
      m.material.color.copy(u.color).multiplyScalar(u.life ** 2);
      if (u.kind === "shot") m.scale.y = m.scale.z = (0.02 + 0.05 * u.life ** 3) * size; else m.scale.setScalar(1 + (1 - u.life) * (u.kind === "hit" ? 2.4 : 1.7) * size);
      return true;
    });
    if (sparks.length) awake = performance.now() + 100;
  }

  // The instant replay camera: over the killer's shoulder, looking at the victim
  function killCam(from, to, time = 650) {
    const a = place(from.x, from.y), b = place(to.x, to.y), dir = new T.Vector3(b.x - a.x, 0, b.z - a.z), far = Math.max(dir.length(), 1);
    dir.normalize();
    const target = a.clone().lerp(b, Math.min(0.55, 10 / far)); target.y += 1.6;
    const eye = a.clone().addScaledVector(dir, -7).add(new T.Vector3(-dir.z * 2.6, 4.6, dir.x * 2.6)), v = eye.sub(target), radius = v.length();
    const end = { target, radius, polar: Math.acos(v.y / radius), angle: Math.atan2(v.x, v.z) }, start = now();
    while (end.angle - start.angle > Math.PI) start.angle += 2 * Math.PI;
    while (end.angle - start.angle < -Math.PI) start.angle -= 2 * Math.PI;
    flight = { start, end, began: performance.now(), time: calm ? 0 : time };
    wake();
  }

  // ---- blind spots: what can and can't be seen from one place on the floor
  const REACH = 38;
  function sees(ax, az, bx, bz) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) * 2.5);
    for (let i = 1; i < n; i++) if (!openAt(ax + (bx - ax) * i / n, az + (bz - az) * i / n)) return false;
    return true;
  }
  let shade = new T.Group();
  scene.add(shade);
  function clearBlind() { shade.traverse(m => { m.geometry?.dispose(); m.material?.dispose(); }); scene.remove(shade); scene.add(shade = new T.Group()); wake(); }
  function blind(x, y) {
    clearBlind();
    const X = y / 100, Z = -x / 100, lit = [], hidden = [], key = (a, b) => a + "," + b;
    for (let cx = Math.floor(-Z - REACH); cx <= -Z + REACH; cx++) for (let cy = Math.floor(X - REACH); cy <= X + REACH; cy++) {
      const px = cy + 0.5, pz = -(cx + 0.5), d = Math.hypot(px - X, pz - Z);
      if (d <= REACH && openAt(px, pz)) (sees(X, Z, px, pz) ? lit : hidden).push([cx, cy, d]);
    }
    // hiding places: hidden floor right next to floor you can see, close enough to hurt
    const litSet = new Set(lit.map(c => key(c[0], c[1]))), edge = hidden.filter(([a, b, d]) => d <= 26 && d > 2 && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([p, q]) => litSet.has(key(a + p, b + q))));
    const spots = [];
    for (const c of edge.sort((p, q) => p[2] - q[2])) if (!spots.some(o => Math.hypot(o[0] - c[0], o[1] - c[1]) < 6)) spots.push(c);
    const carpet = (cells, color, power) => {
      if (!cells.length) return;
      const pos = [], col = [];
      for (const [cx, cy, d] of cells) {
        const a = cy, b = -cx, h = heightAt(cy + 0.5, -(cx + 0.5)) + 0.22, k = power * (1 - 0.6 * d / REACH);
        pos.push(a, h, b, a + 1, h, b - 1, a, h, b - 1, a, h, b, a + 1, h, b, a + 1, h, b - 1);
        for (let i = 0; i < 6; i++) col.push(color.r * k, color.g * k, color.b * k);
      }
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new T.Float32BufferAttribute(col, 3));
      shade.add(new T.Mesh(g, glow({ vertexColors: true, side: T.DoubleSide, opacity: 0.6 })));
    };
    carpet(lit, new T.Color(0x1478c8), 0.75); carpet(hidden, new T.Color(0xff2a1c), 0.85);
    for (const [cx, cy] of spots.slice(0, 8)) {
      const m = new T.Mesh(hex, glow({ color: hot.clone(), opacity: 0.4 }));
      m.position.set(cy + 0.5, heightAt(cy + 0.5, -(cx + 0.5)), -(cx + 0.5)); m.scale.set(1.1, 5, 1.1);
      shade.add(m);
    }
    const eye = new T.Mesh(new T.RingGeometry(0.9, 1.5, 40).rotateX(-Math.PI / 2), glow({ color: amber.clone().multiplyScalar(1.6), side: T.DoubleSide, depthTest: false }));
    eye.position.copy(place(x, y, 0.4));
    shade.add(eye);
    wake();
    return { seen: lit.length, hidden: hidden.length, reach: REACH, spots: spots.slice(0, 8).map(([a, b, d]) => ({ x: a * 100 + 50, y: b * 100 + 50, metres: Math.round(d) })) };
  }
  // where a click lands on the floor, in game units; null when it misses
  function floorAt(e) {
    const r = canvas.getBoundingClientRect(), p = new T.Vector3((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2, 0.5).unproject(camera);
    const dir = p.sub(camera.position).normalize(), at = camera.position.clone();
    for (let i = 0; i < 4000 && at.y > -4; i++) {
      at.addScaledVector(dir, 0.25);
      if (at.y < 40 && openAt(at.x, at.z) && at.y <= heightAt(at.x, at.z)) return { x: -at.z * 100, y: at.x * 100 };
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
    group.traverse(m => { if (m.isInstancedMesh) { m.material.dispose(); m.dispose(); } else if (m.isMesh && m.material !== skin) { m.geometry.dispose(); m.material.dispose(); } });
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
      const m = figure(p.role, 0x54cdf7);
      m.position.copy(marks.at[i]);
      m.rotation.y = Math.PI / 2 * 3;
      group.add(m);
    });
    renderer.shadowMap.needsUpdate = true;
    if (marks.heat) buildHeat();
    labels.querySelectorAll(".tag").forEach(t => t.remove());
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
      if (site) {
        const lamp = new T.PointLight(0xffc98a, 420, 34, 1.9);
        lamp.position.copy(at); lamp.position.y += 7;
        signGroup.add(lamp);
      }
      signGroup.add(ring);
      tag.className = "sign " + p.kind;
      tag.textContent = p.text;
      labels.append(tag);
      return { at, tag };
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
      put(fans, i, raised(0.14), turnY, (live ? 9 : many ? 3 : 4.4), 1, (live ? 9 : many ? 3 : 4.4), sky, aim ? v * (live ? 0.7 : many ? 0.1 : 0.2) : 0);
      const isDeath = p.kind === "death", isSeen = p.kind === "seen", stands = p.kind === "stand";
      const small = many ? 0.85 : 1.35;
      put(pins, i, at, 0, small, small, small, isSeen ? pale : sky, live || isDeath || isSeen || stands ? 0 : v);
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
  let aim = "home"; // what the camera is on, kept when the window changes size
  function fly(to, time = 900, arrive = false) {
    let end;
    aim = to;
    if (to === "home" || to === "top") end = homeView(to === "top");
    else { end = { target: to.clone(), radius: Math.max(90, box.size * 0.9), polar: 0.82, angle: spin }; }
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
  let awake = 0, running = false, lastFrame = 0, slow = 0;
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
    ageSparks(Math.max(0, Math.min(0.1, (t - lastFrame) / 1000)));
    if (running && t - lastFrame < 3000 && corners.enabled) { // on slow computers, leave out the soft shade
      slow = t - lastFrame > 48 ? slow + 1 : Math.max(0, slow - 1);
      if (slow > 25) corners.enabled = false;
    }
    lastFrame = t;
    composer.render();
    const p = new T.Vector3();
    for (const s of labelled) {
      p.copy(s.at); p.y += s.high || s.column.scale.y * 0.62; p.project(camera);
      s.tag.style.transform = `translate(-50%,-50%) translate(${((p.x + 1) / 2 * wide).toFixed(1)}px,${((1 - p.y) / 2 * tall).toFixed(1)}px)`;
    }
    size = 1.35 + (FIGURE - 1.35) * Math.max(0, Math.min(1, (camera.position.distanceTo(controls.target) - 14) / 50));
    for (const a of cast.values()) {
      p.copy(a.at); a.body.scale.setScalar(size); a.ring.scale.setScalar(size / FIGURE); p.y += 2.3 * size; p.project(camera);
      a.tag.style.transform = `translate(-50%,-100%) translate(${((p.x + 1) / 2 * wide).toFixed(1)}px,${((1 - p.y) / 2 * tall).toFixed(1)}px)`;
    }
    for (const s of signs) {
      p.copy(s.at); p.y += 2.4; p.project(camera);
      s.tag.style.transform = `translate(-50%,-50%) translate(${((p.x + 1) / 2 * wide).toFixed(1)}px,${((1 - p.y) / 2 * tall).toFixed(1)}px)`;
    }
    if (t < awake) requestAnimationFrame(loop); else running = false;
  }

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    const over = innerWidth > 900, bar = document.querySelector(".when"), side = document.querySelector(".findings"), head = document.querySelector("header");
    const next = [over && side ? side.offsetWidth + 20 : 0, over ? head.offsetHeight : 40, over ? (bar ? bar.offsetHeight + 40 : 30) : 10];
    if (w === wide && h === tall && next[0] === panel && next[1] === topBar && next[2] === bottomBar) return;
    [wide, tall, panel, topBar, bottomBar] = [w, h, ...next];
    const dpr = Math.min(devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr); composer.setSize(w, h);
    camera.aspect = w / h;
    camera.setViewOffset(w, h, panel / 2, (bottomBar - topBar) / 2, w, h); // keeps the map centred in the free space
    if (model) fly(aim, flight ? 900 : 0);
    wake();
  }
  new ResizeObserver(resize).observe(stage);
  new ResizeObserver(resize).observe(document.querySelector("header"));
  resize();
  document.fonts?.ready.then(resize);

  return {
    canvas, show, update, places, actors, moveActors, spark, killCam, blind, clearBlind, onFloor, clearLine: (x, y, x2, y2) => sees(y / 100, -x / 100, y2 / 100, -x2 / 100),
    ground: buildGround,
    top: () => fly("top"), home: () => fly("home"),
    rotate: () => { spin += Math.PI / 2; fly("home"); },
    focus: i => i < 0 ? fly("home") : fly(labelled[i].at),
    screen: () => { const p = new T.Vector3(); return marks.at.map(a => { p.copy(a); p.y += 1.2; p.project(camera); return [(p.x + 1) / 2 * wide, (1 - p.y) / 2 * tall]; }); },
  };
}
