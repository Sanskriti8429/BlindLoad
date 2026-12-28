"use strict";
/* The sky around the arena: a sun, a sea of clouds, and the light they give.
   Also bakes the stone, plaster and rock surfaces. Everything is computed here;
   no picture files are used. */

// Every map gets its own time of day and its own stone. Colours are linear light.
const LOOKS = {
  golden: { sun: [-0.62, 0.40, -0.48], light: 0xffd9a6, power: 4.2, zenith: 0x2a5fae, horizon: 0xffc58a, lit: 0xffe3c2, dim: 0x5c72b1, fill: 0x8fb4e8, fillPower: 1.0,
    floor: 0xb7a78f, wall: 0xe6d3b6, cap: 0xf3e8d6, roof: 0xb4583c, rock: 0x8d7a68, grass: 0x6f8a45, accent: 0xffb14a, strip: 0.9, exposure: 0.86 },
  dusk: { sun: [-0.72, 0.26, -0.40], light: 0xffb08a, power: 3.9, zenith: 0x2d2f7a, horizon: 0xff8f7a, lit: 0xffb9a4, dim: 0x423f8d, fill: 0x9a8fe6, fillPower: 1.15,
    floor: 0xa8917f, wall: 0xd9ad8c, cap: 0xefd3bb, roof: 0x7a4a63, rock: 0x7a5f63, grass: 0x7c7f4a, accent: 0xff8d5c, strip: 1.7, exposure: 0.95 },
  morning: { sun: [0.55, 0.44, -0.52], light: 0xfff0cf, power: 3.7, zenith: 0x3f83c4, horizon: 0xd9ecf2, lit: 0xfffaf0, dim: 0x698cc2, fill: 0xa8d2ee, fillPower: 1.05,
    floor: 0x9fa694, wall: 0xd5d6c2, cap: 0xf0efe0, roof: 0x4f7a6c, rock: 0x77796c, grass: 0x5f9150, accent: 0x7fe3b0, strip: 0.7, exposure: 0.80 },
  noon: { sun: [-0.42, 0.72, -0.30], light: 0xffffff, power: 3.9, zenith: 0x1f6ec9, horizon: 0xbfe2f7, lit: 0xffffff, dim: 0x638bd0, fill: 0x9fd0ff, fillPower: 0.95,
    floor: 0xa4adb5, wall: 0xdfe7ec, cap: 0xf7fbfd, roof: 0x3f7fa6, rock: 0x7b858c, grass: 0x6c9a78, accent: 0x5fd0ff, strip: 0.7, exposure: 0.76 },
  night: { sun: [0.50, 0.52, -0.56], light: 0xa9c4ff, power: 2.7, zenith: 0x0a1440, horizon: 0x3d5aa8, lit: 0x8fa9e6, dim: 0x192564, fill: 0x5f7fd8, fillPower: 1.1,
    floor: 0x77839c, wall: 0x8f9cbb, cap: 0xc3cde6, roof: 0x3a4570, rock: 0x4a5270, grass: 0x3d6660, accent: 0x63e0ff, strip: 3.4, exposure: 1.18 },
};
const MAP_LOOK = { ascent: "golden", bind: "dusk", haven: "morning", icebox: "noon", split: "night", lotus: "morning", pearl: "noon", fracture: "dusk", breeze: "noon", sunset: "golden", abyss: "night", corrode: "dusk" };
function lookOf(map = "") {
  const names = Object.keys(LOOKS);
  let n = 0;
  for (const c of map) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return LOOKS[MAP_LOOK[map] || names[n % names.length]];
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
  const surfaces = {
    // 8 by 8 metres of worn stone slabs, laid like brickwork
    paving: surface(1024, `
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
    plaster: surface(1024, `
      vec2 g = vec2(uv.x * 4., uv.y * 2.), f = fract(g); vec2 e = min(f, 1. - f) * vec2(2., 2.); float grainy = fbm(uv * vec2(64., 32.), 64.), broad = fbm(uv * vec2(8., 4.) + 4., 8.);
      float joint = smoothstep(.0, .022, min(e.x, e.y)), own = hash(mod(floor(g), vec2(4., 2.)) + 2.);
      float rain = fbm(vec2(uv.x * 48., uv.y * 3.), 48.) * smoothstep(.2, 1., fract(uv.y * 2.));
      float chip = smoothstep(.63, .70, broad + grainy * .16) * joint;
      return vec3(joint * .8 + grainy * .10 - chip * .22, (.66 + own * .12 + broad * .16 + grainy * .10) * mix(.55, 1., joint) - rain * .16 - chip * .14, .78 + grainy * .2 - chip * .1);`, 7),
    // 4 by 4 metres of curved roof tiles
    tiles: surface(512, `
      vec2 g = uv * vec2(12., 8.); float row = floor(g.y); vec2 id = vec2(mod(floor(g.x), 12.), mod(row, 8.)), f = fract(g);
      float round_ = sqrt(max(0., 1. - pow(abs(f.x * 2. - 1.), 2.4))), own = hash(id + 4.), worn = fbm(uv * 32., 32.);
      return vec3(round_ * .7 + (1. - f.y) * .35 + worn * .06, (.55 + own * .3) * (.55 + round_ * .5) * (.72 + .38 * (1. - f.y)) + worn * .12, .62 + worn * .3);`, 5),
    // 16 by 16 metres of broken rock
    rock: surface(1024, `
      float a = cells(uv * 6. + fbm(uv * 6., 6.) * .6, 6.), b = cells(uv * 18. + 3., 18.), c = fbm(uv * 48., 48.), layers = fbm(vec2(uv.x * 3., uv.y * 24.), 24.);
      float h = a * .55 + b * .22 + c * .22 + layers * .3; return vec3(h, .30 + h * .52, .9);`, 11),
  };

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
  const backdrop = new T.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: COVER, fragmentShader: `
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
      float seen = 1., t = t0, span = min(depth / -d.y, 520.); vec3 c = vec3(0.); const int N = 26;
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
