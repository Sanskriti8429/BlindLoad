"use strict";
/* Puts the 3D map together from the surfaces that lay.js worked out, and answers
   questions about it: how high the floor is, and who can see whom. */
let layWorker = null, layNext = 0;
const layWaiting = new Map(), layKept = new Map();
function layOut(shape, look) { // the work happens beside the page, so the page never freezes
  if (layKept.has(shape)) return layKept.get(shape);
  if (!layWorker) {
    layWorker = new Worker("/lay.js");
    layWorker.onmessage = e => { layWaiting.get(e.data.id)?.[0](e.data.data); layWaiting.delete(e.data.id); };
    layWorker.onerror = e => { for (const [, no] of layWaiting.values()) no(new Error(e.message)); layWaiting.clear(); };
  }
  const { map, w, h, cell, corner, kind, h0, h1 } = shape, id = ++layNext;
  const done = new Promise((yes, no) => layWaiting.set(id, [yes, no]));
  layWorker.postMessage({ id, shape: { map, w, h, cell, corner, kind, h0, h1 }, look });
  layKept.set(shape, done);
  if (layKept.size > 3) layKept.delete(layKept.keys().next().value);
  return done;
}

function buildArena(plan, look, kit) {
  const { w, h, S, X0, Z0, zero, middle, meshes } = plan, { kind, air, top, smooth, upper, room } = plan.grid, group = new T.Group();
  const linear = layLinear;
  function show(name, material, cast, receive) {
    return (meshes[name] || []).map(d => {
      const g = new T.BufferGeometry(), set = (key, array, size, norm) => g.setAttribute(key, new T.BufferAttribute(array, size, norm));
      set("position", d.pos, 3); set("normal", d.nor, 4, true); set("color", d.col, 4, true); set("uv", d.uv, 2); set("rise", d.rise, 4, true);
      g.setIndex(new T.BufferAttribute(d.idx, 1));
      g.computeBoundingSphere(); g.boundingSphere.radius += 4; // room for the walls to rise
      const m = new T.Mesh(g, material);
      m.castShadow = cast; m.receiveShadow = receive; m.customDepthMaterial = kit.shadow; m.matrixAutoUpdate = false;
      group.add(m);
      return m;
    });
  }
  const near = new T.DataTexture(plan.near, w, h, T.RedFormat, T.UnsignedByteType); // how far every place is from a wall, for the dirt along it
  near.minFilter = near.magFilter = T.LinearFilter; near.unpackAlignment = 1; near.needsUpdate = true;
  kit.near.value = near; kit.nearAt.value.set(X0, Z0, 1 / (w * S), 1 / (h * S));
  show("floors", look.ground === "soft" ? kit.soft : kit.floor, true, true);
  show("crates", look.metal ? kit.container : kit.crate, true, true);
  show("solid", kit.wall, true, true); show("lids", kit.flat, true, true); show("decks", kit.deck, true, true); show("glow", kit.strip, false, false);
  const beams = show("lintels", kit.wall, true, true);
  show("cover", { tiled: kit.roof, metal: kit.sheet, stone: kit.flat, flat: kit.flat }[look.roofs], true, true);
  show("grass", kit.grass, false, true); show("rock", kit.rock, false, true);

  // ---- things on the roofs, where nobody can stand: chimneys, air conditioners or domes
  const above = new T.Group(), o = new T.Object3D(), shade = new T.Color();
  group.add(above);
  const many = (home, shape, material, list, place, color) => {
    if (!list.length) return;
    const m = new T.InstancedMesh(shape, material, list.length);
    list.forEach((p, i) => { place(p, i); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, color(p, i)); });
    m.castShadow = m.receiveShadow = true; m.computeBoundingSphere();
    home.add(m);
  };
  {
    const scatter = (list, shape, material, size, color) => many(above, shape, material, list, p => { const [a, b, c, up] = size(p); o.position.set(p[0], p[1] + up, p[2]); o.rotation.set(0, p[5] ? Math.PI / 2 : 0, 0); o.scale.set(a, b, c); }, () => shade.set(color));
    const cube = new T.BoxGeometry(1, 1, 1), kept = plan.kept;
    if (look.chimneys) { scatter(kept, cube, kit.plain, () => [0.62, 1.5, 0.5, 0.2], look.wall); scatter(kept, cube, kit.plain, () => [0.78, 0.12, 0.66, 0.98], look.cap); }
    if (look.machines) { scatter(kept, cube, kit.metal, p => [1.1 + p[4], 0.75, 1.0, 0.37], 0xb9c2ca); scatter(kept, new T.CylinderGeometry(0.36, 0.36, 0.1, 12), kit.metal, () => [1, 1, 1, 0.78], 0x39434d); }
    if (look.domes) { const wide = []; for (const p of kept) if (p[3] > 2.4 && wide.length < 7 && wide.every(q => Math.hypot(q[0] - p[0], q[2] - p[2]) > 13)) wide.push(p); scatter(wide, new T.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), kit.plain, () => [1.9, 1.7, 1.9, 0.5], look.domes); scatter(wide, new T.CylinderGeometry(2.0, 2.1, 0.6, 28), kit.plain, () => [1, 1, 1, 0.25], look.cap); }
  }
  // ---- plants round the edge
  {
    const V = (x, y, z) => new T.Vector3(x, y, z), wave = (x, y) => Math.sin(x * 1.7 + y) * 0.25 + Math.sin(y * 2.3 - x * 0.6) * 0.25 + 0.5;
    const parts = { // each plant is one shape with its own colours, one unit is one metre
      bush: () => { const blob = T.mergeVertices(new T.IcosahedronGeometry(1, 2).deleteAttribute("normal").deleteAttribute("uv")), p = blob.attributes.position; for (let i = 0; i < p.count; i++) { const v = V(p.getX(i), p.getY(i), p.getZ(i)), k = 0.72 + wave(v.x * 2.1 + 7 + v.z, v.y * 2.3 + v.z * 1.7 + 5) * 0.6; p.setXYZ(i, v.x * k * 0.8, v.y * k * 0.7 + 0.35, v.z * k * 0.8); } blob.computeVertexNormals(); return [[blob, look.plant === "none" ? 0xffffff : look.ground === "soft" ? 0x7f9455 : look.grass]]; },
      pine: () => [[new T.CylinderGeometry(0.09, 0.15, 1.2, 6).translate(0, 0.6, 0), 0x5a4030], ...[0, 1, 2, 3].map(k => [new T.ConeGeometry(1.05 - k * 0.22, 1.25, 9).rotateY(k).translate(0, 1.35 + k * 0.72, 0), [0x2f5a40, 0x34654a, 0x3b7050, 0x457c58][k]])],
      cypress: () => [[new T.CylinderGeometry(0.08, 0.1, 0.6, 6).translate(0, 0.3, 0), 0x5a4030], [new T.SphereGeometry(1, 10, 10).scale(0.48, 1.9, 0.48).translate(0, 2.3, 0), 0x3f6a3f]],
      palm: () => { const out = []; for (let k = 0; k < 5; k++) out.push([new T.CylinderGeometry(0.11 - k * 0.008, 0.13 - k * 0.008, 0.82, 7).rotateZ(-0.05 * k).translate(0.05 * k * k * 0.8, 0.4 + k * 0.78, 0), k % 2 ? 0x8d6b48 : 0x9c7a55]); for (let k = 0; k < 9; k++) { const leaf = new T.PlaneGeometry(1.9, 0.42, 6, 2).rotateX(-Math.PI / 2).translate(0.95, 0, 0), p = leaf.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, 0.35 * x - 0.36 * x * x - Math.abs(z) * 0.4); p.setZ(i, z * Math.sin(Math.min(1, x / 1.9 + 0.12) * Math.PI) * 1.2); } leaf.computeVertexNormals(); out.push([leaf.rotateY(k * 0.698).translate(0.62, 3.86, 0), k % 2 ? 0x4f8a3c : 0x5f9a45]); } return out; },
      blossom: () => [[new T.CylinderGeometry(0.1, 0.18, 1.5, 7).translate(0, 0.75, 0), 0x5b4238], ...[[0, 2.2, 0, 0.95], [0.6, 1.9, 0.2, 0.7], [-0.55, 1.95, -0.25, 0.72], [0.1, 1.8, 0.62, 0.62]].map(([x, y, z, k]) => [new T.IcosahedronGeometry(k, 2).translate(x, y, z), 0xf2b3c8])],
      cactus: () => [[new T.CapsuleGeometry(0.2, 1.7, 4, 9).translate(0, 1.0, 0), 0x5f8a55], [new T.CapsuleGeometry(0.13, 0.55, 4, 8).translate(0.46, 1.35, 0), 0x6a955e], [new T.CapsuleGeometry(0.12, 0.35, 4, 8).rotateZ(1.57).translate(0.3, 1.0, 0), 0x5f8a55], [new T.CapsuleGeometry(0.12, 0.4, 4, 8).translate(-0.42, 1.6, 0), 0x6a955e], [new T.CapsuleGeometry(0.11, 0.3, 4, 8).rotateZ(1.57).translate(-0.28, 1.3, 0), 0x5f8a55]],
    };
    const grow = (type, spots) => {
      if (!spots.length) return;
      const shape = T.mergeGeometries(parts[type]().map(([g, color]) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute("uv"); const [a, b, c] = linear(color), col = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < col.length; i += 3) { col[i] = a; col[i + 1] = b; col[i + 2] = c; } g.setAttribute("color", new T.BufferAttribute(col, 3)); return g; }));
      many(group, shape, kit.leaf, spots, ([x, y, z, k], i) => { o.position.set(x, y, z); o.rotation.set(0, i * 2.4, 0); o.scale.setScalar(k); }, (p, i) => shade.setScalar(0.8 + (Math.sin(i * 91.7) * 0.5 + 0.5) * 0.45));
    };
    grow("bush", plan.low);
    if (plan.tall.length) grow(look.plant, plan.tall);
  }

  // ---- walls rise when the camera comes close, and sink for the overview. The graphics card does the moving.
  let height = -1;
  function setWalls(to) {
    if (Math.abs(to - height) < 0.004) return false;
    height = kit.rise.value = to;
    above.position.y = to;
    for (const m of beams) m.visible = to > 2.25; // the beam over an opening only shows once the walls are taller than it
    return true;
  }
  setWalls(1.7);

  // ---- questions the rest of the app asks
  const NONE = 0, BOX = 2, WALL = 3, LOW = 4, OPENING = 5, STAIRS = 6, walk = i => { const k = kind[i]; return k === 1 || k === BOX || k === STAIRS; };
  const index = (X, Z) => { const c = Math.floor((X - X0) / S), r = Math.floor((Z0 - Z) / S); return c < 0 || r < 0 || c >= w || r >= h ? -1 : r * w + c; };
  function heightAt(X, Z, near) { // near: the height somebody was at, to tell two floors apart
    const i = index(X, Z);
    if (i < 0 || kind[i] === NONE) return middle;
    const low = smooth[i], up = upper[i];
    return near !== undefined && !Number.isNaN(up) && Math.abs(up - near) < Math.abs(low - near) ? up : low;
  }
  const openAt = (X, Z) => { const i = index(X, Z); return i >= 0 && walk(i); };
  function sees(ax, az, bx, bz, ya = heightAt(ax, az), yb = heightAt(bx, bz)) { // from one person's eyes to another's head
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.12), y1 = ya + 1.55, y2 = yb + 1.45;
    for (let k = 2; k < n - 1; k++) {
      const t = k / n, i = index(ax + (bx - ax) * t, az + (bz - az) * t), y = y1 + (y2 - y1) * t;
      if (i >= 0 && air[i]) continue; // straight over an open drop
      if (i < 0 || kind[i] === NONE || kind[i] === WALL) return false;
      if (kind[i] === LOW || kind[i] === OPENING ? y < top[i] || (kind[i] === OPENING && y > top[i] + 1.75) : y < smooth[i] - 0.05) return false;
      const u = upper[i];
      if (u - 0.3 < y && y < u) return false;
    }
    return true;
  }
  return { group, heightAt, openAt, sees, setWalls, zero, room: (X, Z) => { const i = index(X, Z); return i < 0 ? 0 : room[i]; }, upperAt: (X, Z) => { const i = index(X, Z); return i < 0 ? NaN : upper[i]; }, top: plan.top, box: plan.box,
    dispose() { group.traverse(m => { m.geometry?.dispose(); m.dispose?.(); }); near.dispose(); } };
}
const layLinear = c => { const k = new T.Color(c); return [k.r, k.g, k.b]; };

// The materials the arena is made of, shared by every map
function arenaKit(sky) {
  const bumps = k => new T.Vector2(k, k), s = sky.surfaces, uMist = { value: sky.mist }, uNoise = { value: sky.noise };
  const uRise = { value: 1.7 }, uNear = { value: null }, uNearAt = { value: new T.Vector4(0, 0, 1, 1) };
  const uCalm = { value: 0 }; // 1 dims the ground, so marks on it stand out
  const std = extra => new T.MeshStandardMaterial({ color: new T.Color(2, 2, 2), vertexColors: true, metalness: 0, shadowSide: T.DoubleSide, ...extra }); // colours are kept at half strength, to leave room for bright ones
  const lift = "transformed.y += rise.x * uRise;";
  const patch = (m, dirty, color, rough = "") => { // dirty: knows how far the nearest wall is
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { uMist, uNoise, uCalm, uRise, uNear, uNearAt });
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 rise; uniform float uRise; varying vec3 vPlace;")
        .replace("#include <uv_vertex>", `#include <uv_vertex>
          float slide = rise.y * uRise * .25;
          #ifdef USE_MAP
            vMapUv.y += slide;
          #endif
          #ifdef USE_NORMALMAP
            vNormalMapUv.y += slide;
          #endif
          #ifdef USE_ROUGHNESSMAP
            vRoughnessMapUv.y += slide;
          #endif`)
        .replace("#include <begin_vertex>", `#include <begin_vertex>\n${lift} vPlace = transformed;`);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vPlace; uniform vec3 uMist; uniform float uCalm; uniform sampler2D uNoise; uniform sampler2D uNear; uniform vec4 uNearAt;`)
        .replace("#include <color_fragment>", `#include <color_fragment>\n${dirty ? "float vEdge = texture2D(uNear, vec2((vPlace.x - uNearAt.x) * uNearAt.z, (uNearAt.y - vPlace.z) * uNearAt.w)).r * 3.;" : ""}\n${color}\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))) * vec3(.34, .42, .56), uCalm);`)
        .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${rough}`)
        .replace("#include <opaque_fragment>", m.userData.mist ? "#include <opaque_fragment>\nfloat deep = smoothstep(-9., -29., vPlace.y); gl_FragColor.rgb = mix(gl_FragColor.rgb, uMist * .62, deep);" : "#include <opaque_fragment>");
    };
    m.customProgramCacheKey = () => color + rough + !!m.userData.mist; // without this, all of them would share one shader
    return m;
  };
  const makers = {
    floor: () => patch(std({ ...s.paving, normalScale: bumps(0.85) }), true, `
    float wide = texture2D(uNoise, vPlace.xz * .011).b, stain = texture2D(uNoise, vPlace.xz * .047 + .3).g;
    diffuseColor.rgb *= .70 + wide * .62; diffuseColor.rgb *= mix(vec3(1.), vec3(.74, .78, .86), smoothstep(.5, .72, stain) * .6);
    diffuseColor.rgb *= mix(.50, 1., smoothstep(.0, 1.15 + stain * 1.4, vEdge)); // dirt gathers along the walls
    float gutter = smoothstep(.10, .0, abs(vEdge - .62)); diffuseColor.rgb *= 1. - gutter * .42;
`,
    `float wet = smoothstep(.56, .70, texture2D(uNoise, vPlace.xz * .021 + .6).b) * .7; roughnessFactor = mix(roughnessFactor, .30, wet); diffuseColor.rgb *= 1. - wet * .22;`),
    grass: () => patch(std({ map: s.rock.map, normalMap: s.rock.normalMap, normalScale: bumps(0.5), roughness: 0.95 }), false, "diffuseColor.rgb *= 1.35 + texture2D(uNoise, vPlace.xz * .3).g * .7;"),
    rock: () => { const m = std({ ...s.rock, normalScale: bumps(1.3) }); m.userData.mist = true; return patch(m, false, "diffuseColor.rgb *= 1.5;"); },
    soft: () => patch(std({ ...s.soft, normalScale: bumps(0.7) }), true, `
      diffuseColor.rgb *= .84 + texture2D(uNoise, vPlace.xz * .011).b * .36; diffuseColor.rgb *= mix(.62, 1., smoothstep(.0, 1.3, vEdge));`),
    crate: () => patch(std({ ...s.planks, normalScale: bumps(0.9) }), false, "diffuseColor.rgb *= .9 + texture2D(uNoise, vPlace.xz * .06).b * .4;"),
    container: () => patch(std({ ...s.ribs, normalScale: bumps(0.9) }), false, "diffuseColor.rgb *= .88 + texture2D(uNoise, vPlace.xz * .05 + vPlace.y * .1).b * .4;"),
    sheet: () => patch(std({ side: T.DoubleSide, ...s.ribs, normalScale: bumps(0.7) }), false, "diffuseColor.rgb *= .92 + texture2D(uNoise, vPlace.xz * .04).b * .3;"),
    plain: () => new T.MeshStandardMaterial({ roughness: 0.75 }),
    wall: () => patch(std({ ...s.plaster, normalScale: bumps(0.8) }), false, "diffuseColor.rgb *= .82 + texture2D(uNoise, vPlace.xz * .03 + vPlace.y * .05).b * .42;"),
    roof: () => patch(std({ side: T.DoubleSide, ...s.tiles, normalScale: bumps(1.2) }), false, "diffuseColor.rgb *= .86 + texture2D(uNoise, vPlace.xz * .05).b * .5;"),
    flat: () => patch(std({ side: T.DoubleSide, ...s.plaster, normalScale: bumps(0.6) }), false, "diffuseColor.rgb *= .72 + texture2D(uNoise, vPlace.xz * .04).b * .6;"),
    deck: () => Object.assign(patch(std({ ...s.plaster, normalScale: bumps(0.5) }), false, "diffuseColor.rgb *= .95;"), { transparent: true, opacity: 0.72, depthWrite: true }),
    strip: () => new T.MeshBasicMaterial({ color: 0xffffff }),
    metal: () => new T.MeshStandardMaterial({ roughness: 0.42, metalness: 0.65 }),
    leaf: () => new T.MeshStandardMaterial({ roughness: 0.8, vertexColors: true, side: T.DoubleSide }),
    shadow: () => { // the same rising walls, for their shadows
      const m = new T.MeshDepthMaterial({ depthPacking: 3201 });
      m.onBeforeCompile = sh => { sh.uniforms.uRise = uRise; sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 rise; uniform float uRise;").replace("#include <begin_vertex>", `#include <begin_vertex>\n${lift}`); };
      return m;
    },
  };
  // a material, and the drawing on it, is only made when a map needs it
  const made = { calm: uCalm, rise: uRise, near: uNear, nearAt: uNearAt };
  for (const name of Object.keys(makers)) { let m; Object.defineProperty(made, name, { get: () => m || (m = makers[name]()) }); }
  return made;
}
