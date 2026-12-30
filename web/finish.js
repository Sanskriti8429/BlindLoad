"use strict";
/* The last steps of every picture: soft shade in corners, a glow round bright things,
   then film colours. The map is drawn once; everything here works from that one drawing. */
function createFinish(renderer) {
  const quad = new T.FullScreenQuad(), cover = "varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }";
  const pass = (fragmentShader, uniforms, extra = {}) => new T.ShaderMaterial({ vertexShader: cover, fragmentShader: "varying vec2 v;\n" + fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
  const main = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4, depthTexture: new T.DepthTexture(4, 4) });
  const thin = () => new T.WebGLRenderTarget(4, 4, { type: T.UnsignedByteType, format: T.RedFormat, depthBuffer: false }), shadeA = thin(), shadeB = thin();
  const glows = Array.from({ length: 5 }, () => new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, depthBuffer: false }));

  // ---- soft shade: how much of the space round a point is filled
  const back = { value: new T.Matrix4() }, px = { value: new T.Vector2() }, depth = { value: main.depthTexture };
  const shade = pass(`uniform sampler2D depth; uniform mat4 back; uniform vec2 px; uniform float radius, zoom;
    vec3 at(vec2 p) { vec4 q = back * vec4(vec3(p, texture2D(depth, p).r) * 2. - 1., 1.); return q.xyz / q.w; }
    void main() {
      float d = texture2D(depth, v).r; if (d >= 1.) { gl_FragColor = vec4(1.); return; }
      vec3 p = at(v), l = p - at(v - vec2(px.x, 0.)), r = at(v + vec2(px.x, 0.)) - p, b = p - at(v - vec2(0., px.y)), t = at(v + vec2(0., px.y)) - p;
      vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
      float wide = clamp(radius * zoom / -p.z, 3., 70.), turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))) * 6.2832, sum = 0.;
      for (int i = 0; i < 9; i++) {
        float k = (float(i) + .5) / 9., a = float(i) * 2.39996 + turn; vec3 q = at(v + vec2(cos(a), sin(a)) * sqrt(k) * wide * px) - p;
        float dd = dot(q, q), f = max(0., 1. - dd / (radius * radius)); sum += f * f * max(0., dot(q, n) - .015 * -p.z * .05 - .02) / (sqrt(dd) + .05);
      }
      gl_FragColor = vec4(clamp(1. - sum / 9. * 2.6, 0., 1.)); }`, { depth, back, px, radius: { value: 2.2 }, zoom: { value: 1 } });
  const blur = pass(`uniform sampler2D from, depth; uniform vec2 px, planes;
    float far(vec2 p) { float d = texture2D(depth, p).r; return planes.x * planes.y / (planes.y - d * (planes.y - planes.x)); }
    void main() { float c = far(v), s = 0., n = 0.;
      for (int i = 0; i < 16; i++) { vec2 p = v + (vec2(float(i % 4), float(i / 4)) - 1.5) * px; float k = max(.001, 1. - abs(far(p) - c) / (c * .03)); s += texture2D(from, p).r * k; n += k; }
      gl_FragColor = vec4(s / n); }`, { from: { value: null }, depth, px, planes: { value: new T.Vector2(1, 900) } });

  // ---- glow: the bright parts, spread by making the picture smaller and larger again
  const from = { value: null }, step = { value: new T.Vector2() };
  const bright = pass(`uniform sampler2D from; uniform vec2 step_; void main() { vec3 c = vec3(0.); for (int i = 0; i < 4; i++) { vec3 a = min(texture2D(from, v + (vec2(float(i % 2), float(i / 2)) - .5) * step_).rgb, vec3(24.)); c += a * smoothstep(1., 1.25, dot(a, vec3(.2126, .7152, .0722))); } gl_FragColor = vec4(c / 4., 1.); }`, { from, step_: step });
  const smaller = pass(`uniform sampler2D from; uniform vec2 step_; void main() { vec3 c = texture2D(from, v).rgb * 4.; for (int i = 0; i < 4; i++) c += texture2D(from, v + (vec2(float(i % 2), float(i / 2)) * 2. - 1.) * step_).rgb; gl_FragColor = vec4(c / 8., 1.); }`, { from, step_: step });
  const larger = pass(`uniform sampler2D from; uniform vec2 step_; void main() { vec3 c = vec3(0.); for (int i = 0; i < 4; i++) { float a = float(i) * 1.5708; c += texture2D(from, v + vec2(cos(a), sin(a)) * step_ * 2.).rgb + texture2D(from, v + vec2(cos(a + .7854), sin(a + .7854)) * step_ * 1.41).rgb * 2.; } gl_FragColor = vec4(c / 12., 1.); }`, { from, step_: step }, { blending: T.AdditiveBlending, transparent: true });

  // ---- film: brightness, richer colour, darker edges, a little grain, and the flash of a cut
  const last = pass(`uniform sampler2D from, shade, glow; uniform float cut, film, seed, exposure, corner;
    vec3 fit(vec3 c) { // ACES film curve
      const mat3 a = mat3(vec3(.59719, .07600, .02840), vec3(.35458, .90834, .13383), vec3(.04823, .01566, .83777)), b = mat3(vec3(1.60475, -.10208, -.00327), vec3(-.53108, 1.10813, -.07276), vec3(-.07367, -.00605, 1.07602));
      c = a * (c * exposure / .6); c = (c * (c + .0245786) - .000090537) / (c * (.983729 * c + .4329510) + .238081); return clamp(b * c, 0., 1.); }
    void main() {
      vec2 d = v - .5; float split = (.0007 + film * .0010 + cut * .02) * dot(d, d) * 4.;
      vec3 c = vec3(texture2D(from, v - d * split).r, texture2D(from, v).g, texture2D(from, v + d * split).b);
      c *= mix(1., texture2D(shade, v).r, corner); c += texture2D(glow, v).rgb * .16;
      c = fit(c); c = mix(c * 12.92, 1.055 * pow(c, vec3(.41666)) - .055, step(.0031308, c));
      float l = dot(c, vec3(.2126, .7152, .0722)); c = mix(vec3(l), c, 1.20); c = mix(c, c * c * (3. - 2. * c), .22 + film * .14);
      c *= 1. - (.34 + film * .22) * smoothstep(.30, .86, length(d));
      c += (fract(sin(dot(v + seed, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .014;
      gl_FragColor = vec4(mix(c, vec3(1., .97, .92), cut * .85), 1.); }`,
    { from: { value: main.texture }, shade: { value: shadeB.texture }, glow: { value: glows[0].texture }, cut: { value: 0 }, film: { value: 0 }, seed: { value: 0 }, exposure: { value: 1 }, corner: { value: 0.85 } });

  let soft = true, tall = 1;
  const run = (material, target) => { quad.material = material; renderer.setRenderTarget(target); quad.render(renderer); };
  const stepOf = t => step.value.set(1 / t.width, 1 / t.height);
  return {
    main, uniforms: last.uniforms, reach: r => { shade.uniforms.radius.value = r; },
    size(w, h, samples, corners) { // in real dots
      if (main.samples !== samples) { main.samples = samples; main.dispose(); }
      soft = corners; tall = h;
      main.setSize(w, h);
      const half = [Math.max(1, w >> 1), Math.max(1, h >> 1)];
      shadeA.setSize(...(soft ? half : [1, 1])); shadeB.setSize(...(soft ? half : [1, 1])); px.value.set(1 / half[0], 1 / half[1]);
      glows.forEach((g, i) => g.setSize(Math.max(1, w >> i + 1), Math.max(1, h >> i + 1)));
    },
    draw(scene, camera) {
      const clear = renderer.autoClear;
      renderer.setRenderTarget(main); renderer.render(scene, camera);
      renderer.autoClear = false;
      if (soft) {
        back.value.copy(camera.projectionMatrixInverse); shade.uniforms.zoom.value = camera.projectionMatrix.elements[5] * tall / 4;
        blur.uniforms.planes.value.set(camera.near, camera.far); blur.uniforms.from.value = shadeA.texture;
        run(shade, shadeA); run(blur, shadeB);
      }
      last.uniforms.corner.value = soft ? 0.85 : 0;
      from.value = main.texture; stepOf(main); run(bright, glows[0]);
      for (let i = 1; i < glows.length; i++) { from.value = glows[i - 1].texture; stepOf(glows[i - 1]); run(smaller, glows[i]); }
      for (let i = glows.length - 1; i > 0; i--) { from.value = glows[i].texture; stepOf(glows[i]); run(larger, glows[i - 1]); }
      last.uniforms.exposure.value = renderer.toneMappingExposure;
      run(last, null);
      renderer.autoClear = clear;
    },
  };
}
