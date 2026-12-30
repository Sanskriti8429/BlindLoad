"use strict";
/* The sky around the arena: a sun, a sea of clouds, and the light they give.
   Also bakes the stone, plaster and rock surfaces. Everything is computed here;
   no picture files are used. */

// Every map gets its own time of day and its own stone. Colours are linear light.
const LOOKS = {
  golden: { sun: [-0.62, 0.40, -0.48], light: 0xffd9a6, power: 4.2, zenith: 0x2a5fae, horizon: 0xffc58a, lit: 0xffe3c2, dim: 0x5c72b1, fill: 0x8fb4e8, fillPower: 1.0,
    floor: 0xb7a78f, wall: 0xe6d3b6, cap: 0xf3e8d6, roof: 0xb4583c, rock: 0x8d7a68, grass: 0x6f8a45, accent: 0xffb14a, strip: 0.9, exposure: 0.86 },
  dusk: { sun: [-0.66, 0.44, -0.42], light: 0xffd0a8, power: 4.3, zenith: 0x3f5fa0, horizon: 0xffb58a, lit: 0xffd9bd, dim: 0x6b6fae, fill: 0xb4bfe6, fillPower: 1.35,
    floor: 0xb5a897, wall: 0xdfc09c, cap: 0xf5e2c8, roof: 0xa35a48, rock: 0x86706a, grass: 0x80874c, accent: 0xff9a5c, strip: 1.2, exposure: 0.98 },
  morning: { sun: [0.55, 0.44, -0.52], light: 0xfff0cf, power: 3.7, zenith: 0x3f83c4, horizon: 0xd9ecf2, lit: 0xfffaf0, dim: 0x698cc2, fill: 0xa8d2ee, fillPower: 1.05,
    floor: 0x9fa694, wall: 0xd5d6c2, cap: 0xf0efe0, roof: 0x4f7a6c, rock: 0x77796c, grass: 0x5f9150, accent: 0x7fe3b0, strip: 0.7, exposure: 0.80 },
  noon: { sun: [-0.42, 0.72, -0.30], light: 0xffffff, power: 3.9, zenith: 0x1f6ec9, horizon: 0xbfe2f7, lit: 0xffffff, dim: 0x638bd0, fill: 0x9fd0ff, fillPower: 0.95,
    floor: 0xa4adb5, wall: 0xdfe7ec, cap: 0xf7fbfd, roof: 0x3f7fa6, rock: 0x7b858c, grass: 0x6c9a78, accent: 0x5fd0ff, strip: 0.7, exposure: 0.76 },
  night: { sun: [0.50, 0.58, -0.52], light: 0xd6e4ff, power: 3.7, zenith: 0x14306e, horizon: 0x7fa0d8, lit: 0xc3d4f4, dim: 0x41589c, fill: 0x9db8ee, fillPower: 1.4,
    floor: 0x929cad, wall: 0xb4bfd2, cap: 0xe2e9f6, roof: 0x4d6796, rock: 0x646c84, grass: 0x4f7a68, accent: 0x63e0ff, strip: 2.0, exposure: 1.10 },
};
/* Each map is dressed after the real place it is set in. Everything is our own design.
   roofs: tiled, stone, flat or metal. ground: slabs, or soft for sand and snow.
   crates: colours of the boxes. plant: what grows round the edge. */
const PLACES = {
  ascent: { look: "golden", roofs: "tiled", roof: 0xb8735a, wall: 0xecd2a8, cap: 0xf6ead4, floor: 0xbdae98, crates: [0xb08a62, 0x96704f, 0x8a9a92], plant: "cypress", chimneys: true }, // Venice
  bind: { look: "golden", roofs: "flat", roof: 0xc79a70, wall: 0xe8bd86, cap: 0xf7dfb8, floor: 0xd8b98a, grass: 0xd9b47c, rock: 0xa9805a, crates: [0xa87a55, 0x6f9a98, 0xbf9c66], plant: "palm", ground: "soft", domes: 0x5aa39f }, // Rabat
  haven: { look: "morning", roofs: "tiled", roof: 0x93594a, wall: 0xe4dcc6, cap: 0xb0705e, floor: 0xa3a693, grass: 0x5d8f48, crates: [0x8f6a4c, 0xad865c, 0xa0685a], plant: "pine" }, // Thimphu
  split: { look: "noon", exposure: 0.74, light: 0xffeedd, roofs: "flat", roof: 0x66707f, wall: 0xbfc3c8, cap: 0xe6e8ea, floor: 0x80858c, grass: 0x6a9468, crates: [0xc07a6c, 0x6a92bb, 0xcdb06a], plant: "blossom", machines: true }, // Tokyo
  icebox: { look: "noon", exposure: 0.54, roofs: "metal", roof: 0x7f97ab, wall: 0xb9c8d4, cap: 0xe6eef5, floor: 0xc3d2e0, grass: 0xd6e2ec, rock: 0x7e93a8, crates: [0xc4704f, 0x5a8fb5, 0xd0aa5c, 0x6fa08a], metal: true, plant: "none", ground: "soft", machines: true }, // Arctic island
  lotus: { look: "golden", roofs: "stone", roof: 0xb79f78, wall: 0xc9ad84, cap: 0xe3cfa8, floor: 0xa8a083, grass: 0x4f8a3e, rock: 0x7a6f5a, crates: [0x9b7a4e, 0xb89a68, 0x7c8a5a], plant: "palm" }, // Western Ghats
  pearl: { look: "morning", roofs: "tiled", roof: 0xb87a66, wall: 0xdfe9ec, cap: 0x4f9fc4, floor: 0xb3b3a8, grass: 0x3f9a8a, zenith: 0x1f7f9c, horizon: 0xb4ecec, dim: 0x4a94aa, crates: [0x3f86a8, 0xc9a05e, 0x8a5c40], plant: "bush", chimneys: true }, // Lisbon, under a dome
  fracture: { look: "dusk", roofs: "metal", roof: 0xb48a70, wall: 0xe0b48c, cap: 0xf6dcbc, floor: 0xc79a74, grass: 0xc98f5e, rock: 0xa0603e, crates: [0xd98a3a, 0x4f8f96, 0x9a4f36], metal: true, plant: "cactus", ground: "soft", machines: true }, // New Mexico
  breeze: { look: "noon", exposure: 0.64, light: 0xffeccb, roofs: "stone", roof: 0xb7a37a, wall: 0xd9c496, cap: 0xf2e6c4, floor: 0xcfae72, grass: 0xd9bb80, rock: 0xb3a27e, crates: [0xa8743f, 0xc99a5c, 0x3f8f9a], plant: "palm", ground: "soft" }, // Atlantic island
  sunset: { look: "dusk", roofs: "flat", roof: 0xd9a58c, wall: 0xf2c9a6, cap: 0xffeeda, floor: 0xb8a79c, grass: 0x8d9a4c, crates: [0xc67c6e, 0x72a8a2, 0xd6b272], plant: "palm", machines: true }, // Los Angeles
  abyss: { look: "night", light: 0xffeede, fill: 0xb9c6da, fillPower: 1.15, exposure: 1.0, dim: 0x4c6184, zenith: 0x1d3d66, roofs: "stone", roof: 0x7d7f82, wall: 0xa3a19c, cap: 0xdbd9d2, floor: 0x918f8b, grass: 0x59756c, rock: 0x565d6d, crates: [0x8a5f42, 0x5c7488, 0xb58a4a], plant: "pine" }, // Norway
  corrode: { look: "morning", roofs: "tiled", roof: 0x74808c, wall: 0xdcd6c6, cap: 0xf4f1e6, floor: 0xb9b8ad, grass: 0x86a06a, crates: [0x9a6d45, 0xbfae8c, 0x6d8792], plant: "cypress", chimneys: true }, // Norman coast
};
const WORN = new Map();
function lookOf(map = "") {
  if (!WORN.has(map)) {
    const p = PLACES[map] || { look: "morning" };
    WORN.set(map, { roofs: "tiled", crates: [0xb98352, 0x9a6b43], plant: "bush", ground: "slabs", ...LOOKS[p.look], ...p });
  }
  return WORN.get(map);
}

const NOISE = `
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 71.7)); }
  float value(vec2 p, float n) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); // repeats every n
    return mix(mix(hash(mod(i, n)), hash(mod(i + vec2(1, 0), n)), f.x), mix(hash(mod(i + vec2(0, 1), n)), hash(mod(i + 1., n)), f.x), f.y); }
  float fbm(vec2 p, float n) { float s = 0., a = .5; for (int i = 0; i < 6; i++) { s += a * value(p, n); p *= 2.; n *= 2.; a *= .5; } return s; }
  float cells(vec2 p, float n) { vec2 i = floor(p), f = fract(p); float d = 1.; for (int x = -1; x < 2; x++) for (int y = -1; y < 2; y++) { vec2 g = vec2(x, y); d = min(d, length(g + hash2(mod(i + g, n)) - f)); } return d; }
`;
const COVER = "varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }";

function createSky(renderer) {
  const quad = new T.FullScreenQuad();
  function paint(target, fragment, uniforms = {}) {
    const m = new T.ShaderMaterial({ vertexShader: COVER, fragmentShader: "varying vec2 v;\n" + NOISE + fragment, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    const was = renderer.getRenderTarget();
    quad.material = m;
    renderer.setRenderTarget(target);
    quad.render(renderer);
    renderer.setRenderTarget(was);
    m.dispose();
    return target.texture;
  }
  const sheetOf = (size, half) => {
    const t = new T.WebGLRenderTarget(size, size, { type: half ? T.HalfFloatType : T.UnsignedByteType, depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping });
    t.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return t;
  };
  // r: billowing cloud tops, g: fine detail, b: broad drifts
  const noise = paint(sheetOf(1024, true), `void main() {
    float puffs = 0., a = .55, n = 6.; for (int i = 0; i < 5; i++) { puffs += a * (1. - cells(v * n + fbm(v * n * .5, n * .5) * .0, n)); a *= .5; n *= 2.; }
    gl_FragColor = vec4(puffs * mix(.62, 1.12, fbm(v * 5., 5.)), fbm(v * 24., 24.), fbm(v * 3., 3.), 1.); }`);

  /* A surface is one height drawing, turned into colour, roughness and bumps.
     The drawing returns: height, tone (0 to 1), roughness. */
  function surface(size, drawing, bump, color = "vec3(tone)") {
    const heights = sheetOf(size, true);
    const code = `vec3 draw(vec2 uv) { ${drawing} }`;
    paint(heights, `${code} void main() { gl_FragColor = vec4(draw(v), 1.); }`);
    const u = { h: { value: heights.texture }, px: { value: 1 / size } };
    const map = paint(sheetOf(size), "uniform sampler2D h; void main() { float tone = texture2D(h, v).g; gl_FragColor = vec4(" + color + ", 1.); }", u);
    const normalMap = paint(sheetOf(size), `uniform sampler2D h; uniform float px; void main() {
      float l = texture2D(h, v - vec2(px, 0)).r, r = texture2D(h, v + vec2(px, 0)).r, d = texture2D(h, v - vec2(0, px)).r, t = texture2D(h, v + vec2(0, px)).r;
      gl_FragColor = vec4(normalize(vec3((l - r) * ${bump.toFixed(1)}, (d - t) * ${bump.toFixed(1)}, 1.)) * .5 + .5, 1.); }`, u);
    const roughnessMap = paint(sheetOf(size), "uniform sampler2D h; void main() { float r = texture2D(h, v).b; gl_FragColor = vec4(1., r, 0., 1.); }", u);
    heights.dispose();
    return { map, normalMap, roughnessMap };
  }
  const drawings = {
    // 8 by 8 metres of worn stone slabs, laid like brickwork
    paving: () => surface(1024, `
      vec2 g = uv * vec2(4., 8.); float row = floor(g.y); g.x += mod(row, 2.) * .5 + hash(vec2(mod(row, 8.), 3.)) * .22;
      vec2 id = vec2(mod(floor(g.x), 4.), mod(row, 8.)), f = fract(g); float own = hash(id + 5.), half_ = step(.62, hash(id + 9.));
      if (half_ > .5) { f.x = fract(f.x * 2.); id.x += .5 * step(.5, fract(g.x)); own = hash(id * 3. + 7.); }
      vec2 e = min(f, 1. - f) * vec2(half_ > .5 ? 1. : 2., 1.); float wear = fbm(uv * 32., 32.), edge = min(e.x, e.y) + (wear - .5) * .05;
      float slab = smoothstep(.012, .055, edge), pits = smoothstep(.6, .72, fbm(uv * 64. + 9., 64.));
      float crack = smoothstep(.018, .0, abs(fbm(uv * 8. + 3., 8.) - .5)) * step(.7, hash(id + 2.));
      float h = slab * (.72 + own * .2) + wear * .12 - pits * .07 - crack * .22 * slab;
      float tone = mix(.34, .74 + (own - .5) * .30, slab) * (.80 + wear * .42) - pits * .10 - crack * .25;
      return vec3(h, tone, mix(.95, .55 + .3 * wear + own * .12, slab));`, 9),
    // 8 metres wide and 4 high: plaster with panel joints and rain marks
    plaster: () => surface(1024, `
      vec2 g = vec2(uv.x * 4., uv.y * 2.), f = fract(g); vec2 e = min(f, 1. - f) * vec2(2., 2.); float grainy = fbm(uv * vec2(64., 32.), 64.), broad = fbm(uv * vec2(8., 4.) + 4., 8.);
      float joint = smoothstep(.0, .022, min(e.x, e.y)), own = hash(mod(floor(g), vec2(4., 2.)) + 2.);
      float rain = fbm(vec2(uv.x * 48., uv.y * 3.), 48.) * smoothstep(.2, 1., fract(uv.y * 2.));
      float chip = smoothstep(.63, .70, broad + grainy * .16) * joint;
      return vec3(joint * .8 + grainy * .10 - chip * .22, (.66 + own * .12 + broad * .16 + grainy * .10) * mix(.55, 1., joint) - rain * .16 - chip * .14, .78 + grainy * .2 - chip * .1);`, 7),
    // 4 by 4 metres of curved roof tiles
    tiles: () => surface(512, `
      vec2 g = uv * vec2(12., 8.); float row = floor(g.y); vec2 id = vec2(mod(floor(g.x), 12.), mod(row, 8.)), f = fract(g);
      float round_ = sqrt(max(0., 1. - pow(abs(f.x * 2. - 1.), 2.4))), own = hash(id + 4.), worn = fbm(uv * 32., 32.);
      return vec3(round_ * .7 + (1. - f.y) * .35 + worn * .06, (.55 + own * .3) * (.55 + round_ * .5) * (.72 + .38 * (1. - f.y)) + worn * .12, .62 + worn * .3);`, 5),
    // 2 by 2 metres of planks in a frame, for crates
    planks: () => surface(512, `
      vec2 g = vec2(uv.x * 7., uv.y), f = fract(g); float id = floor(g.x), own = hash(vec2(id, 2.)), grain = fbm(vec2(uv.x * 64., uv.y * 4.) + own, 64.);
      vec2 e = min(uv, 1. - uv); float frame = step(min(e.x, e.y), .10), gap = smoothstep(.0, .07, min(f.x, 1. - f.x)), rim = smoothstep(.0, .012, abs(min(e.x, e.y) - .10));
      float cross_ = step(abs(uv.x - uv.y), .075), top = max(frame, cross_);
      float h = mix(gap * .5 + grain * .1, .95 + grain * .08, top) * mix(.75, 1., rim);
      return vec3(h, mix((.52 + own * .22 + grain * .2) * mix(.45, 1., gap), .80 + grain * .22, top) * mix(.6, 1., rim), .82);`, 5),
    // 2 by 2 metres of ribbed metal, for containers and metal roofs
    ribs: () => surface(512, `
      float x = fract(uv.x * 8.), rib = smoothstep(.12, .24, x) * smoothstep(.88, .76, x), dirt = fbm(vec2(uv.x * 32., uv.y * 5.), 32.), seam = smoothstep(.0, .012, min(uv.y, 1. - uv.y));
      return vec3(rib * .8 * seam + dirt * .04, (.66 + rib * .2 - dirt * .18) * mix(.6, 1., seam), .42 + dirt * .4);`, 7),
    // 8 by 8 metres of wind-blown sand or snow
    soft: () => surface(512, `
      float a = fbm(uv * 6., 6.), wave = sin((uv.y * 24. + a * 5.) * 6.2832) * .5 + .5, grain = fbm(uv * 96., 96.);
      return vec3(a * .5 + wave * .16 + grain * .12, .74 + a * .16 + wave * .07 + grain * .08, .93);`, 5),
    // 16 by 16 metres of broken rock
    rock: () => surface(1024, `
      float a = cells(uv * 6. + fbm(uv * 6., 6.) * .6, 6.), b = cells(uv * 18. + 3., 18.), c = fbm(uv * 48., 48.), layers = fbm(vec2(uv.x * 3., uv.y * 24.), 24.);
      float h = a * .55 + b * .22 + c * .22 + layers * .3; return vec3(h, .30 + h * .52, .9);`, 11),
  };
  const surfaces = {}; // each is drawn the first time a map uses it
  for (const name of Object.keys(drawings)) { let made; Object.defineProperty(surfaces, name, { get: () => made || (made = drawings[name]()) }); }

  // ---- the sky itself
  const SKY = `
    uniform vec3 sun, light, zenith, horizon, lit, dim; uniform sampler2D noise; uniform float time;
    vec3 skyAt(vec3 d) {
      float up = max(d.y, 0.), s = max(dot(d, sun), 0.);
      vec3 c = mix(horizon, zenith, pow(smoothstep(0., .62, up), .62));
      c += light * (pow(s, 6.) * .20 + pow(s, 48.) * .55 + pow(s, 900.) * 5. + smoothstep(.99955, .99985, s) * 26.);
      if (d.y > .02) { vec2 p = d.xz / (d.y + .16); float w = texture2D(noise, p * .06 + time * .0006).g * .6 + texture2D(noise, p * vec2(.03, .17) + time * .0009).g * .7; c = mix(c, lit * 1.05 + light * pow(s, 8.) * .5, smoothstep(.66, 1.05, w) * .55 * smoothstep(.02, .2, d.y)); }
      return c;
    }`;
  const uniforms = {
    sun: { value: new T.Vector3(0, 1, 0) }, light: { value: new T.Color() }, zenith: { value: new T.Color() }, horizon: { value: new T.Color() }, lit: { value: new T.Color() }, dim: { value: new T.Color() },
    noise: { value: noise }, time: { value: 0 }, eye: { value: new T.Vector3() }, unproject: { value: new T.Matrix4() }, turn: { value: new T.Matrix4() }, middle: { value: new T.Vector4(0, 0, 60, 0) }, level: { value: -26 }, steps: { value: 1 },
  };
  const backdrop = new T.ShaderMaterial({ uniforms, defines: { STEPS: 26 }, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: COVER, fragmentShader: `
    varying vec2 v; uniform vec3 eye; uniform mat4 unproject, turn; uniform vec4 middle; uniform float level;
    ${SKY}
    float tops(vec2 p) { // height of the cloud sea, 0 to 1
      vec2 q = p * .0021 + vec2(time * .00035, time * .0001);
      float broad = texture2D(noise, q * .33 + .2).b, a = texture2D(noise, q).r, b = texture2D(noise, q * 3.1 + vec2(-time * .0006, .3)).r;
      return clamp((a * .70 + b * .30 - .34) * 1.75 + (broad - .5) * .9, 0., 1.);
    }
    float speck(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
    void main() {
      vec4 far = unproject * vec4(v * 2. - 1., 1., 1.); vec3 d = normalize(mat3(turn) * (far.xyz / far.w));
      vec3 sky = skyAt(d); float depth = 58., t0 = (level - eye.y) / d.y;
      if (d.y > -.004 || t0 < 0.) { gl_FragColor = vec4(mix(horizon * 1.02, sky, smoothstep(-.004, .05, d.y)), 1.); return; }
      vec3 haze = mix(skyAt(normalize(vec3(d.x, .015, d.z))), horizon, .35);
      float seen = 1., t = t0, span = min(depth / -d.y, 520.); vec3 c = vec3(0.); const int N = STEPS;
      float dt = span / float(N); t += dt * speck(gl_FragCoord.xy);
      float ahead = max(dot(d, sun), 0.);
      for (int i = 0; i < N; i++) {
        vec3 p = eye + d * t; float y = (p.y - level) / depth + 1., h = tops(p.xz), thick = smoothstep(0., .20, h - y);
        if (thick > .003) {
          vec2 to = sun.xz * 20.; float lean = tops(p.xz + to) - h, up = smoothstep(.05, .95, y);
          float bright = clamp(.16 + up * .95 - clamp(lean, -.3, .5) * 1.7, 0., 1.3);
          vec2 under = (p.xz - middle.xy + sun.xz / sun.y * (0. - p.y)) / middle.z; bright *= 1. - .50 * exp(-dot(under, under) * 2.2);
          vec3 tone = mix(dim, lit, clamp(bright, 0., 1.)) + light * max(bright - .8, 0.) * .55 + light * pow(ahead, 5.) * (1. - thick) * .6;
          float a = 1. - exp(-thick * dt * .16); c += seen * a * tone * 1.12; seen *= 1. - a; if (seen < .02) break;
        }
        t += dt;
      }
      c += seen * dim * .92;
      c = mix(c, haze, 1. - exp(-pow(t0 / 1500., 1.35)));
      gl_FragColor = vec4(c, 1.);
    }` });
  const picture = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, depthBuffer: false });
  const dome = new T.Mesh(new T.SphereGeometry(50, 48, 32), new T.ShaderMaterial({ uniforms, side: T.BackSide, depthWrite: false, toneMapped: false,
    vertexShader: "varying vec3 w; void main() { w = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: `varying vec3 w; ${SKY} void main() { vec3 d = normalize(w); vec3 c = min(skyAt(normalize(vec3(d.x, max(d.y, 0.), d.z))), vec3(9.)); gl_FragColor = vec4(d.y < 0. ? mix(c, mix(dim, lit, .55), smoothstep(0., -.25, d.y)) : c, 1.); }` }));
  const around = new T.Scene();
  around.add(dome);
  const maker = new T.PMREMGenerator(renderer);
  let glowMap = null;

  return {
    surfaces, picture: picture.texture, noise, horizon: uniforms.horizon.value, sun: uniforms.sun.value, mist: uniforms.lit.value,
    wear(look) { // change the time of day; returns the light from all around
      for (const k of ["light", "zenith", "horizon", "lit", "dim"]) uniforms[k].value.set(look[k]);
      uniforms.sun.value.set(...look.sun).normalize();
      const next = maker.fromScene(around, 0.01);
      glowMap?.dispose();
      glowMap = next;
      return next.texture;
    },
    shadowOf(x, z, size) { uniforms.middle.value.set(x, z, size, 0); },
    level(y) { uniforms.level.value = y; },
    steps(n) { if (backdrop.defines.STEPS !== n) { backdrop.defines.STEPS = n; backdrop.needsUpdate = true; } },
    resize(w, h) { picture.setSize(Math.max(4, Math.round(w)), Math.max(4, Math.round(h))); },
    draw(camera, time) {
      uniforms.time.value = time;
      uniforms.eye.value.copy(camera.position);
      uniforms.unproject.value.copy(camera.projectionMatrixInverse);
      uniforms.turn.value.copy(camera.matrixWorld);
      quad.material = backdrop;
      const was = renderer.getRenderTarget();
      renderer.setRenderTarget(picture);
      quad.render(renderer);
      renderer.setRenderTarget(was);
    },
  };
}
