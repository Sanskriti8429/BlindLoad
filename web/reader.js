"use strict";
/* Reads a recording of VALORANT's replay viewer: who died in the kill feed, where the watched player
   stood on the minimap, which map it is and which side they were on. Everything happens in the browser.
   It looks only at a few small parts of the picture, and compares shapes: names with names, and the
   minimap with the floors we worked out from match data. No pictures from the game are stored here. */
const Reader = (() => {
  // the parts of a 1920 x 1080 picture: left, top, width, height
  const BOX = { map: [10, 30, 355, 350], card: [28, 793, 380, 84], feed: [1180, 90, 720, 204], spike: [440, 86, 1050, 46], bars: [440, 66, 1050, 20], clock: [925, 20, 70, 60] };
  const STEP = 1.5, EVERY = 39, TALL = 34, TEXT_END = 652, SLOTS = 5; // seconds between looks; the feed's rows; where a victim's name ends
  const limit = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const team = (d, i) => { const r = d[i], g = d[i + 1], b = d[i + 2]; return g > r + 30 && g > b + 12 && b > r + 8 ? 1 : r > g + 60 && r > b + 45 ? 2 : 0; }; // 1 green, 2 red

  // ---- pictures from the video
  function camera(video) {
    const can = Object.fromEntries(Object.entries(BOX).map(([name, [, , w, h]]) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [name, c.getContext("2d", { willReadFrequently: true })]; }));
    return {
      part(name) { const [x, y, w, h] = BOX[name], k = video.videoWidth / 1920, g = can[name]; g.drawImage(video, x * k, y * k, w * k, h * k, 0, 0, w, h); return g.getImageData(0, 0, w, h); },
      picture(name) { return can[name].canvas.toDataURL(); },
      seek(t) {
        return new Promise(done => {
          const at = limit(t, 0, Math.max(0, video.duration - 0.05));
          if (Math.abs(video.currentTime - at) < 0.004 && video.readyState >= 2) return done();
          const end = () => { clearTimeout(late); video.removeEventListener("seeked", end); done(); }, late = setTimeout(end, 5000);
          video.addEventListener("seeked", end); video.currentTime = at;
        });
      },
    };
  }
  function load(file) {
    return new Promise((ok, bad) => {
      const v = document.createElement("video");
      v.muted = true; v.preload = "auto"; v.playsInline = true;
      v.onloadeddata = () => ok(v); v.onerror = () => bad(new Error("video"));
      v.src = URL.createObjectURL(file);
    });
  }

  // ---- white text as a small grey picture
  function letters(img, x0, y0, w, h) {
    const d = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((y0 + y) * img.width + x0 + x) * 4; d[y * w + x] = limit((Math.min(img.data[i], img.data[i + 1], img.data[i + 2]) - 165) / 65); }
    return { w, h, d };
  }
  function tight(s) { // cut to the text itself
    let a = s.w, b = -1, c = s.h, e = -1;
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.d[y * s.w + x] > 0.55) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); e = Math.max(e, y); }
    return b - a < 8 || e - c < 6 ? null : cut(s, a, c, b - a + 1, e - c + 1);
  }
  function cut(s, x0, y0, w, h) { const d = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x0 + x >= 0 && x0 + x < s.w && y0 + y >= 0 && y0 + y < s.h) d[y * w + x] = s.d[(y0 + y) * s.w + x0 + x]; return { w, h, d }; }
  function resize(s, w, h) {
    const d = new Float32Array(w * h), n = 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) sum += s.d[Math.min(s.h - 1, ((y + (j + 0.5) / n) * s.h / h) | 0) * s.w + Math.min(s.w - 1, ((x + (i + 0.5) / n) * s.w / w) | 0)];
      d[y * w + x] = sum / n / n;
    }
    return { w, h, d };
  }
  const padded = (s, p) => cut(s, -p, -p, s.w + 2 * p, s.h + 2 * p);
  function alike(t, s, x0, y0) { // 1 when the picture t sits in s at this place, 0 when it has nothing to do with it
    let a = 0, b = 0, aa = 0, bb = 0, ab = 0; const n = t.w * t.h;
    for (let y = 0; y < t.h; y++) for (let x = 0; x < t.w; x++) { const X = x0 + x, Y = y0 + y, v = X < 0 || Y < 0 || X >= s.w || Y >= s.h ? 0 : s.d[Y * s.w + X], u = t.d[y * t.w + x]; a += u; b += v; aa += u * u; bb += v * v; ab += u * v; }
    const q = (aa - a * a / n) * (bb - b * b / n);
    return q > 1e-6 ? (ab - a * b / n) / Math.sqrt(q) : 0;
  }
  function search(t, s, xs, xe) { let best = { v: 0, x: 0, y: 0 }; for (let y = -1; y <= s.h - t.h + 1; y++) for (let x = xs; x <= xe; x++) { const v = alike(t, s, x, y); if (v > best.v) best = { v, x, y }; } return best; }
  const sameName = (a, b) => Math.abs(a.w / a.h - b.w / b.h) < 0.14 * (a.w / a.h) ? alike(resize(a, 72, 14), resize(b, 72, 14), 0, 0) : 0;

  // ---- what one picture tells
  function card(img) { // the watched player's card at the left: a portrait on the team's colour, then the name
    const seen = [0, 0, 0]; let n = 0;
    for (let k = 4; k < 62; k += 2) for (const [x, y] of [[4, k], [k + 14, 4]]) { seen[team(img.data, (y * img.width + x) * 4)]++; n++; }
    const t = seen[1] >= seen[2] ? 1 : 2;
    if (seen[t] / n < 0.55) return null;
    const name = tight(letters(img, 88, 26, 290, 34));
    return name && { team: t, name };
  }
  function feed(img) { // the rows of the kill feed: killer, weapon, victim
    const rows = [], w = img.width;
    for (let k = 0; k < SLOTS; k++) {
      const top = 6 + k * EVERY, line = x => { const a = team(img.data, ((top + 2) * w + x) * 4), b = team(img.data, ((top + TALL - 3) * w + x) * 4); return a === b ? a : 0; };
      let victim = 0, run = 0, x = TEXT_END; // the victim's colour begins beside the portrait, which can cover a bit of it
      for (; x > TEXT_END - 62 && run < 12; x--) { const c = line(x); run = c && c === victim ? run + 1 : c ? 1 : 0; victim = c || victim; }
      if (run < 12) continue;
      let gap = 0, edge = x; // walk left to where that colour ends
      for (; x > 40; x--) { if (line(x) === victim) { gap = 0; edge = x; } else if (++gap > 7) break; }
      const next = [0, 0, 0]; for (let i = edge - 46; i < edge - 14; i++) next[line(Math.max(0, i))]++;
      const killer = next[1] > next[2] ? 1 : 2, text = letters(img, 0, top, w, TALL), from = edge + 6;
      if (next[killer] < 14 || killer === victim) { rows.push({ victim, killer: 0, edge, text, name: tight(cut(text, Math.max(from, TEXT_END - 190), 6, TEXT_END + 2 - Math.max(from, TEXT_END - 190), 22)) }); continue; }
      rows.push({ victim, killer, edge, text, name: tight(cut(text, from, 6, TEXT_END + 2 - from, 22)) });
    }
    return rows.filter(r => r.name);
  }
  const AROUND = Array.from({ length: 32 }, (_, i) => [Math.cos(i / 16 * Math.PI), Math.sin(i / 16 * Math.PI)]);
  function ring(img, floor) { // the watched player has a pale yellow ring on the minimap
    const { width: w, height: h, data: d } = img, s = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; s[i] = r > g - 45 ? limit((Math.min(r, g) - 150) / 50) * limit(((r + g) / 2 - b - 12) / 28) : 0; }
    let best = { v: 0, x: 0, y: 0 };
    for (let y = 9; y < h - 9; y++) for (let x = 9; x < w - 9; x++) {
      if (floor && !floor[y * w + x]) continue;
      let v = 0;
      for (let k = 0; k < 32; k++) { const [c, e] = AROUND[k]; v += Math.max(s[Math.round(y + 6.5 * e) * w + Math.round(x + 6.5 * c)], s[Math.round(y + 7.5 * e) * w + Math.round(x + 7.5 * c)]); if (k === 15 && v < 3) break; }
      if (v / 32 > best.v) best = { v: v / 32, x, y };
    }
    return best;
  }
  function spike(img) { // the spike's sign hangs under whoever carries it: -1 on the left team, 1 on the right, 0 not seen
    const white = (x, y) => { const i = (Math.round(y - BOX.spike[1]) * img.width + Math.round(x - BOX.spike[0])) * 4; return Math.min(img.data[i], img.data[i + 1], img.data[i + 2]) > 205; };
    const corner = [[-17, 92.5], [17, 92.5], [0, 124]], score = cx => {
      let on = 0, off = 0, n = 0;
      for (let k = 0; k < 3; k++) { const [ax, ay] = corner[k], [bx, by] = corner[(k + 1) % 3]; for (let u = 0.12; u < 0.9; u += 0.07) { const x = ax + (bx - ax) * u, y = ay + (by - ay) * u; n++; on += white(cx + x, y) || white(cx + x, y + 1) || white(cx + x * 0.94, y + 0.5); off += white(cx + x * 0.62, 103 + (y - 103) * 0.62) ? 0.5 : 0; off += white(cx + x * 1.42, 103 + (y - 103) * 1.42) ? 0.5 : 0; } }
      return (on - off) / n;
    };
    let best = [0.5, 0];
    for (let i = 0; i < 5; i++) for (const [side, x] of [[-1, 466 + 66 * i], [1, 1191 + 66 * i]]) for (const dx of [-1, 0, 1]) { const v = score(x + dx); if (v > best[0]) best = [v, side]; }
    return best[1];
  }

  function alive(img) { // the white health bars under the portraits at the top: [left team, right team]
    const light = (x0, y0, w, h) => { let n = 0, sum = 0; for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const i = (y * img.width + x) * 4, v = Math.min(img.data[i], img.data[i + 1], img.data[i + 2]); n += v > 200; sum += v; } return [n / w / h, sum / w / h]; };
    return [466, 1191].map(from => { let n = 0; for (let i = 0; i < 5; i++) { const x = from + 66 * i - BOX.bars[0]; if ([x - 20, x + 11].some(a => light(a, 10, 9, 5)[0] > 0.35 && light(a, 4, 9, 3)[1] < 215)) n++; } return n; });
  }
  function planted(img) { let n = 0; for (let i = 0; i < img.data.length; i += 4) n += img.data[i] > 170 && img.data[i + 1] < 75 && img.data[i + 2] < 90; return n / (img.data.length / 4) > 0.12; }
  const DISC = Array.from({ length: 24 }, (_, i) => [Math.cos(i / 12 * Math.PI), Math.sin(i / 12 * Math.PI)]);
  function people(img, green, most, floor) { // the numbered discs on the minimap: a coloured ring with a white number inside
    const { width: w, height: h, data: d } = img, s = new Float32Array(w * h), lo = new Float32Array(w * h), v = new Float32Array(w * h), out = [];
    for (let i = 0; i < w * h; i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      s[i] = green ? limit(((g - r) / Math.max(g, 1) - 0.32) / 0.2) * limit((g - 130) / 40) * (g > b) : limit(((Math.min(r, b) - g) / Math.max(r, b, 1) - 0.4) / 0.25) * limit((Math.max(r, b) - 100) / 40);
      lo[i] = limit((Math.min(r, g, b) - 150) / 60);
    }
    for (let y = 8; y < h - 8; y++) for (let x = 8; x < w - 8; x++) {
      if (floor && !floor[y * w + x] && !floor[Math.max(0, y - 11) * w + x]) continue;
      let c = 0, n = 0;
      for (const [a, b] of DISC) { for (const r of [4.5, 5.5, 6.5]) c += s[Math.round(y + b * r) * w + Math.round(x + a * r)]; for (const r of [1, 2, 3]) n += lo[Math.round(y + b * r) * w + Math.round(x + a * r)]; }
      v[y * w + x] = c / 72 + 0.8 * Math.min(0.5, n / 72);
    }
    while (out.length < most) {
      let k = 0; for (let i = 1; i < v.length; i++) if (v[i] > v[k]) k = i;
      if (v[k] < 0.7) break;
      const x = k % w, y = (k / w) | 0; out.push([x, y - 11.5]); // the portrait, which marks the place, sits above the number
      for (let j = -8; j <= 8; j++) for (let i = -8; i <= 8; i++) { const q = (y + j) * w + x + i; if (q >= 0 && q < v.length) v[q] = 0; }
    }
    return out;
  }

  // ---- which map the minimap shows, and how to get from it to our own map
  function outline(pictures) { // what stays the same while the world behind it moves
    const { width: w, height: h } = pictures[0], mask = new Uint8Array(w * h), v = new Array(pictures.length), mid = [0, 0, 0];
    for (let i = 0; i < w * h; i++) {
      for (let c = 0; c < 3; c++) { for (let k = 0; k < pictures.length; k++) v[k] = pictures[k].data[i * 4 + c]; v.sort((a, b) => a - b); mid[c] = v[v.length >> 1]; }
      const lo = Math.min(...mid), hi = Math.max(...mid);
      mask[i] = (hi - lo < 16 && lo > 88) || (mid[0] > 120 && mid[1] >= mid[0] && mid[0] - mid[2] > 20 && mid[1] < 190); // grey floors, white lines, olive sites
    }
    // keep the big connected shapes
    const seen = new Int32Array(w * h), sizes = [0];
    for (let i = 0; i < w * h; i++) if (mask[i] && !seen[i]) {
      const id = sizes.length, stack = [i]; let n = 0; seen[i] = id;
      while (stack.length) { const p = stack.pop(); n++; for (const q of [p - 1, p + 1, p - w, p + w, p - 2, p + 2, p - 2 * w, p + 2 * w]) if (q >= 0 && q < w * h && mask[q] && !seen[q]) { seen[q] = id; stack.push(q); } }
      sizes.push(n);
    }
    const big = Math.max(...sizes);
    for (let i = 0; i < w * h; i++) mask[i] = seen[i] && sizes[seen[i]] > big * 0.08 ? 1 : 0;
    return { w, h, mask, area: mask.reduce((a, b) => a + b, 0) };
  }
  const TURNS = [(x, y) => [y, -x], (x, y) => [x, y], (x, y) => [-y, x], (x, y) => [-x, -y]]; // our map (x up, y right) turned by quarters
  function fit(shape, floors) { // tries every map in every quarter turn; the best overlap wins
    const box = [1e9, 1e9, -1e9, -1e9];
    for (let y = 0; y < shape.h; y++) for (let x = 0; x < shape.w; x++) if (shape.mask[y * shape.w + x]) { box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
    const all = [];
    for (const [name, cells] of Object.entries(floors)) for (let turn = 0; turn < 4; turn++) {
      const pts = cells.map(([a, b]) => TURNS[turn](a + 0.5, b + 0.5)); // metres
      if (pts.length < 200) continue;
      const b = [1e9, 1e9, -1e9, -1e9]; for (const [x, y] of pts) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); }
      const score = (k, tx, ty) => { let hit = 0; for (const [x, y] of pts) { const X = Math.round(x * k + tx), Y = Math.round(y * k + ty); if (X >= 0 && Y >= 0 && X < shape.w && Y < shape.h && shape.mask[Y * shape.w + X]) hit++; } const r = hit / pts.length, p = Math.min(1, hit * k * k / shape.area); return r + p ? 2 * r * p / (r + p) : 0; };
      let k = Math.sqrt((box[2] - box[0]) * (box[3] - box[1]) / ((b[2] - b[0]) * (b[3] - b[1]))), tx = (box[0] + box[2]) / 2 - k * (b[0] + b[2]) / 2, ty = (box[1] + box[3]) / 2 - k * (b[1] + b[3]) / 2, v = score(k, tx, ty);
      for (let step = 8; step >= 0.25; step /= 2) for (let again = true, n = 0; again && n < 12; n++) {
        again = false;
        for (const [dk, dx, dy] of [[0, step, 0], [0, -step, 0], [0, 0, step], [0, 0, -step], [step / 250, 0, 0], [-step / 250, 0, 0]]) {
          const k2 = k * (1 + dk), cx = 177, cy = 175, x2 = dk ? cx + (tx - cx) * (1 + dk) : tx + dx, y2 = dk ? cy + (ty - cy) * (1 + dk) : ty + dy, s = score(k2, x2, y2);
          if (s > v + 1e-5) { v = s; k = k2; tx = x2; ty = y2; again = true; }
        }
      }
      all.push({ name, turn, k, tx, ty, v });
    }
    all.sort((a, b) => b.v - a.v);
    return { ...all[0], second: all.find(a => a.name !== all[0].name)?.v || 0 };
  }
  function toWorld(f, px, py, cells) { // centimetres on our map, moved onto the floor if it is just beside it
    const u = (px - f.tx) / f.k, v = (py - f.ty) / f.k, [x, y] = [[-v, u], [u, v], [v, -u], [-u, -v]][f.turn];
    let best = null, near = 3.5; for (const [a, b] of cells) { const d = Math.hypot(a + 0.5 - x, b + 0.5 - y); if (d < near) { near = d; best = [a + 0.5, b + 0.5]; } }
    return best && (near < 0.8 ? [x * 100, y * 100] : [best[0] * 100, best[1] * 100]).map(Math.round);
  }

  /* files: the recordings in order. floors: { map: [[x, y] in metres] }. tell(progress 0..1, text).
     Answers { ok, reason, map, name: picture of the player's name, moments: [{ kind, t, part, x, y, side, and if seen: us, them, post, mates, foes, traded, after, moved }], turns: how often the minimap is turned } */
  async function read(files, floors, tell, stopped = () => false) {
    const looks = [], seen = [], pictures = [], kills = []; const videos = []; let long = 0;
    for (const f of files) { const v = await load(f); videos.push(v); long += v.duration; }
    const cams = videos.map(camera);
    if (videos.some(v => Math.abs(v.videoWidth / v.videoHeight - 16 / 9) > 0.02)) return { ok: false, reason: "shape" };
    // a quick first look, so that other recordings don't have to wait for nothing
    let cards = 0, tried = 0;
    for (const [i, v] of videos.entries()) for (let n = 0; n < Math.max(2, Math.round(10 * v.duration / long)); n++) { await cams[i].seek(v.duration * (n + 0.5) / Math.max(2, Math.round(10 * v.duration / long))); cards += !!card(cams[i].part("card")); tried++; if (stopped()) return { ok: false, reason: "stopped" }; }
    if (cards < Math.max(2, tried * 0.3)) return { ok: false, reason: "viewer" };
    const want = Math.max(1, Math.floor(long / STEP / 24));
    for (const [part, v] of videos.entries()) for (let t = 0.1; t < v.duration; t += STEP) {
      await cams[part].seek(t);
      if (stopped()) return { ok: false, reason: "stopped" };
      const c = card(cams[part].part("card")), look = { part, t, team: c?.team || 0, who: -1, spike: spike(cams[part].part("spike")) };
      if (c) {
        look.who = seen.findIndex(p => sameName(p.name, c.name) > 0.8);
        if (look.who < 0) { seen.push({ name: c.name, n: 0, picture: cams[part].picture("card") }); look.who = seen.length - 1; }
        seen[look.who].n++;
        if (looks.length % want === 0 || pictures.length < 5) pictures.push(cams[part].part("map"));
      }
      looks.push(look);
      for (const r of feed(cams[part].part("feed"))) { // one kill stays in the feed for several looks: put them together by the victim's name
        const known = kills.findLast(k => k.part === part && t - k.last < 4.6 && k.victim === r.victim && sameName(k.rows[0].name, r.name) > 0.72);
        if (known) { known.last = t; if (known.rows.length < 3) known.rows.push(r); } else kills.push({ part, first: t, last: t, victim: r.victim, killer: r.killer, rows: [r] });
      }
      tell((videos.slice(0, part).reduce((n, q) => n + q.duration, 0) + t) / long * 0.9, "Reading the kill feed");
    }
    tell(0.92, "Finding the map");
    const me = seen.reduce((a, p, i) => p.n > (seen[a]?.n || 0) ? i : a, 0), shape = outline(pictures.slice(0, 25)), map = fit(shape, floors);
    if (!seen.length) return { ok: false, reason: "viewer" };
    // the name on the card is larger than in the feed: shrink it, find it once, then look for that exact picture
    const mine = looks.find(l => l.who === me).team, big = seen[me].name, tries = [0.69, 0.715, 0.74].map(k => padded(resize(big, Math.round(big.w * k), Math.round(big.h * k)), 2));
    const test = (r, ts) => { let d = 0, k = 0; for (const t of ts) { if (r.victim === mine) d = Math.max(d, search(t, r.text, TEXT_END - t.w - 2, TEXT_END - t.w + 7).v); if (r.killer === mine && r.victim !== mine) k = Math.max(k, search(t, r.text, Math.max(0, r.edge - 480), r.edge - t.w - 10).v); } return [d, k]; };
    const found = [];
    const match = (k, ts) => { const s = k.rows.slice(0, 3).map(r => test(r, ts)); return [Math.max(...s.map(v => v[0])), Math.max(...s.map(v => v[1]))]; };
    for (const k of kills) [k.death, k.kill] = match(k, tries);
    const clear = kills.reduce((a, k) => k.death > (a?.death || 0.8) ? k : a, null); // once the player has died, the feed itself shows the name at the right size
    if (clear) for (const k of kills) { const [d, v] = match(k, [padded(clear.rows[0].name, 2)]); k.death = Math.max(k.death, d); k.kill = Math.max(k.kill, v); }
    for (const k of kills) if (Math.max(k.death, k.kill) > (clear ? 0.8 : 0.74)) {
      const kind = k.death >= k.kill ? "death" : "kill", again = found.find(f => f.kind === kind && f.k.part === k.part && k.first - f.k.last < 6 && (kind === "death" || sameName(f.k.rows[0].name, k.rows[0].name) > 0.5)); // the same row, read badly for a moment
      if (!again) found.push({ kind, k });
    }
    const answered = k => { // did a teammate kill the killer within 5 seconds?
      const after = kills.filter(o => o.part === k.part && o.victim !== mine && o.first >= k.first && o.first - k.first <= 5.5 && o !== k);
      if (after.some(o => k.rows.some(r => search(padded(o.rows[0].name, 2), r.text, Math.max(0, r.edge - 480), r.edge - o.rows[0].name.w - 14).v > 0.82))) return true;
      return videos[k.part].duration - k.first > 5.5 ? false : null;
    };
    const floor = map.v > 0.6 ? near(shape) : null, moments = [];
    for (const [i, { kind, k }] of found.entries()) {
      tell(0.93 + 0.07 * i / found.length, "Finding where you stood");
      const cam = cams[k.part], length = videos[k.part].duration; let a = Math.max(0, k.first - STEP), b = k.first;
      if (k.first < 0.2) b = a = k.first; // it was already there when the recording began
      while (b - a > 0.2) { const m = (a + b) / 2; await cam.seek(m); if (feed(cam.part("feed")).some(r => r.victim === k.victim && sameName(r.name, k.rows[0].name) > 0.66)) b = m; else a = m; }
      let spot = null, facts = null;
      await cam.seek(b + 0.15); // the numbers right after it, and then the one who just died counts as alive again
      if (card(cam.part("card"))) { const [l, r] = alive(cam.part("bars")), us = (mine === 1 ? l : r) + (kind === "death"), them = (mine === 1 ? r : l) + (kind === "kill"); if (us >= 1 && us <= 5 && them <= 5 && us + them > 1) facts = { us, them, post: planted(cam.part("clock")) }; }
      if (floor && b > 0.3) for (const back of [0.35, 0.7, 1.1, 1.6, 2.2]) { if (b - back < 0) break; await cam.seek(b - back); const c = card(cam.part("card")); if (!c || sameName(c.name, big) < 0.7) continue; const mini = cam.part("map"), r = ring(mini, floor);
        if (r.v > 0.43) { spot = toWorld(map, r.x, r.y, floors[map.name]); if (spot) { if (facts) for (const [name, green, most] of [["mates", mine === 1, facts.us - 1], ["foes", mine !== 1, facts.them]]) facts[name] = people(mini, green, most, floor).map(([x, y]) => Math.round(Math.hypot(x - r.x, y - r.y) / map.k)).sort((a, b) => a - b); break; } } }
      const votes = looks.filter(l => l.spike && (l.part < k.part || (l.part === k.part && l.t <= b + 1))).slice(-7), later = looks.filter(l => l.spike && !(l.part < k.part || (l.part === k.part && l.t <= b + 1))).slice(0, 5), sum = (votes.length ? votes : later).reduce((n, l) => n + l.spike, 0), left = mine === 1 ? -1 : 1;
      moments.push({ kind, part: k.part, t: Math.round(Math.min(b, length) * 10) / 10, side: sum && Math.sign(sum) === left ? "attacker" : "defender", x: spot?.[0], y: spot?.[1], ...facts, traded: kind === "death" ? answered(k) : undefined });
    }
    for (const m of moments) { // did somebody fight again from the same place right after a kill?
      const own = moments.filter(o => o.kind === "kill" && o.part === m.part && o.t < m.t && m.t - o.t < 15 && o.x !== undefined).at(-1);
      if (own && m.x !== undefined) { m.after = Math.round((m.t - own.t) * 10) / 10; m.moved = Math.round(Math.hypot(own.x - m.x, own.y - m.y) / 10) / 10; }
    }
    for (const v of videos) { URL.revokeObjectURL(v.src); v.removeAttribute("src"); v.load(); }
    return { ok: true, map: map.v > 0.6 && map.v - map.second > 0.03 ? map.name : null, turns: map.turn, name: seen[me].picture, moments, all: kills.length, debug: { map, people: seen.map(p => p.n), kills: kills.map(k => [k.part, +k.first.toFixed(1), k.victim, k.killer, +k.death.toFixed(2), +k.kill.toFixed(2)]), spikes: looks.map(l => l.spike) } };
  }
  function near(shape) { // the floor of the minimap and two pixels around it
    const { w, h, mask } = shape, out = new Uint8Array(w * h);
    for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) { let on = 0; for (let j = -3; j <= 3 && !on; j++) for (let i = -3; i <= 3; i++) if (mask[(y + j) * w + x + i]) { on = 1; break; } out[y * w + x] = on; }
    return out;
  }
  return { read, parts: { camera, load, feed, search, sameName, padded, ring, card, alive, people, planted } };
})();
