"use strict";
/* Reads a recording of VALORANT's replay viewer: who died in the kill feed, where the watched player
   stood on the minimap, which map it is and which side they were on. Everything happens in the browser.
   It looks only at a few small parts of the picture, and compares shapes: names with names, and the
   minimap with the floors we worked out from match data. No pictures from the game are stored here. */
const Reader = (() => {
  // the parts of a 1920 x 1080 picture: left, top, width, height
  const BOX = { map: [10, 30, 355, 350], card: [28, 793, 380, 84], feed: [1180, 90, 720, 204], spike: [440, 86, 1050, 46], bars: [440, 66, 1050, 20], clock: [925, 20, 70, 60], top: [800, 26, 320, 44], hud: [560, 1000, 780, 60] };
  const STEP = 1.5, EVERY = 39, TALL = 34, TEXT_END = 652, SLOTS = 5; // seconds between looks; the feed's rows; where a victim's name ends
  const limit = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const team = (d, i) => { const r = d[i], g = d[i + 1], b = d[i + 2]; return g > r + 30 && g > b + 12 && b > r + 8 ? 1 : r > g + 60 && r > b + 45 ? 2 : 0; }; // 1 green, 2 red

  // ---- pictures from the video
  function camera(video) {
    const can = Object.fromEntries(Object.entries(BOX).map(([name, [, , w, h]]) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [name, c.getContext("2d", { willReadFrequently: true })]; }));
    return {
      part(name) { const [x, y, w, h] = BOX[name], k = video.videoWidth / 1920, g = can[name]; g.drawImage(video, x * k, y * k, w * k, h * k, 0, 0, w, h); return g.getImageData(0, 0, w, h); },
      picture(name) { return can[name].canvas.toDataURL(); },
      cut(name, x, y, w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; c.getContext("2d").drawImage(can[name].canvas, x, y, w, h, 0, 0, w, h); return c.toDataURL("image/jpeg", 0.85); },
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
  const pack = s => ({ w: s.w, h: s.h, d: Array.from(s.d, v => Math.round(v * 9)).join("") }), unpack = s => ({ w: s.w, h: s.h, d: Float32Array.from(s.d, v => v / 9) }); // a name's shape, small enough to remember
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
      if (next[killer] < 14 || killer === victim) { rows.push({ victim, killer: 0, edge, top, text, name: tight(cut(text, Math.max(from, TEXT_END - 190), 6, TEXT_END + 2 - Math.max(from, TEXT_END - 190), 22)) }); continue; }
      rows.push({ victim, killer, edge, top, text, name: tight(cut(text, from, 6, TEXT_END + 2 - from, 22)) });
    }
    for (const r of rows) { // the killer's portrait, where the row begins
      const line = x => team(img.data, ((r.top + TALL - 3) * w + x) * 4); let gap = 0, from = r.edge; for (let x = r.edge - 1; x > 0 && gap < 66; x--) if (line(x) === (r.killer || r.victim)) { from = x; gap = 0; } else gap++;
      r.from = Math.max(0, from - 1); r.head = r.killer ? headshot(r.text, r.edge) : false;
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
    const hurt = x0 => { let n = 0; for (let y = 10; y < 15; y++) for (let x = x0; x < x0 + 5; x++) { const i = (y * img.width + x) * 4; n += img.data[i] > 175 && img.data[i + 1] < 105 && img.data[i + 2] < 115; } return n > 9; };
    return [466, 1191].map(from => { let n = 0; for (let i = 0; i < 5; i++) { const x = from + 66 * i - BOX.bars[0]; if ([x - 20, x + 11].some(a => light(a, 10, 9, 5)[0] > 0.35 && light(a, 4, 9, 3)[1] < 215) || hurt(x - 20)) n++; } return n; });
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

  function cross(before, after) { // the viewer puts a small blue X where somebody of the green team dies. (The red one drowns in the enemies' icons.)
    const { width: w, height: h } = after, tone = (d, i) => d[i + 2] - d[i], more = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) more[i] = limit((tone(after.data, i * 4) - tone(before.data, i * 4)) / 70);
    let best = { v: 0 };
    for (let y = 6; y < h - 6; y++) for (let x = 6; x < w - 6; x++) {
      const i = y * w + x; if (more[i] < 0.5) continue;
      let on = more[i], off = 0; // both diagonals have the colour, and the gaps between them don't
      for (let k = 1; k <= 4; k++) for (const q of [i - k * w - k, i - k * w + k, i + k * w - k, i + k * w + k]) on += more[q];
      for (const k of [3, 4, 5]) off += more[i - k] + more[i + k] + more[i - k * w] + more[i + k * w];
      const v = on / 17 - off / 12; if (v > best.v) best = { v, x, y };
    }
    return best;
  }

  // ---- numbers: the clock, the score, health and bullets. The shapes of the digits come from our own font.
  let shapes = null;
  function blobs(d, w, h, tall) { // connected white shapes, from left to right
    const seen = new Uint8Array(w * h), out = [];
    for (let i = 0; i < w * h; i++) if (d[i] > 0.5 && !seen[i]) {
      const stack = [i], b = [1e9, 1e9, -1, -1]; seen[i] = 1;
      while (stack.length) { const p = stack.pop(), x = p % w, y = (p / w) | 0; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const X = x + k, Y = y + j, q = Y * w + X; if (X >= 0 && Y >= 0 && X < w && Y < h && !seen[q] && d[q] > 0.5) { seen[q] = 1; stack.push(q); } } }
      if (b[3] - b[1] + 1 >= tall) out.push(b);
    }
    return out.sort((a, b) => a[0] - b[0]);
  }
  const shape = (d, w, [x0, y0, x1, y1]) => { const s = resize(cut({ w, h: d.length / w, d }, x0, y0, x1 - x0 + 1, y1 - y0 + 1), 8, 12); s.a = (x1 - x0 + 1) / (y1 - y0 + 1); return s; };
  async function learnDigits() {
    if (shapes) return;
    await document.fonts.load("500 60px 'Saira Condensed'");
    const c = document.createElement("canvas"); c.width = 60; c.height = 80; const g = c.getContext("2d", { willReadFrequently: true });
    shapes = Array.from({ length: 10 }, (_, n) => { g.fillStyle = "#000"; g.fillRect(0, 0, 60, 80); g.fillStyle = "#fff"; g.font = "500 60px 'Saira Condensed'"; g.fillText(n, 12, 62); const im = g.getImageData(0, 0, 60, 80).data, d = Float32Array.from({ length: 4800 }, (_, i) => im[i * 4] / 255); return shape(d, 60, blobs(d, 60, 80, 20)[0]); });
  }
  function digits(img, x0, y0, w, h, tall) { // null when a shape isn't clearly a digit
    const d = new Float32Array(w * h); let out = "";
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = ((y0 + y) * img.width + x0 + x) * 4; d[y * w + x] = limit((Math.min(img.data[i], img.data[i + 1], img.data[i + 2]) - 185) / 50); }
    for (const b of blobs(d, w, h, tall)) { const s = shape(d, w, b); let best = 0.5, n = -1; shapes.forEach((t, k) => { const v = alike(s, t, 0, 0) - Math.abs(s.a - t.a) * 0.8; if (v > best) { best = v; n = k; } }); if (n < 0) return null; out += n; }
    return out || null;
  }
  const number = (s, most) => s && s.length < 4 && +s <= most ? +s : null;
  function scoreboard(img) { // round clock in seconds, and the rounds won by the left and the right team
    const c = digits(img, 115, 2, 90, 38, 14), clock = c?.length === 3 && +c[1] < 6 && +c[0] < 2 ? c[0] * 60 + +c.slice(1) : null;
    const l = number(digits(img, 5, 6, 40, 34, 12), 30), r = number(digits(img, 276, 6, 40, 34, 12), 30);
    return { clock, score: l === null || r === null ? null : [l, r] };
  }
  const SLOT = [230, 343, 456, 569]; // C, Q, E and X on the ability bar
  function hud(img) { // the watched player's health, bullets and the abilities they still have
    const hp = number(digits(img, 10, 2, 90, 48, 20), 150); if (hp === null) return null;
    const lit = x => { let n = 0; for (let y = 41; y < 48; y++) { const i = (y * img.width + x) * 4, a = Math.max(img.data[i], img.data[i + 1], img.data[i + 2]), b = Math.min(img.data[i], img.data[i + 1], img.data[i + 2]); n += a > 205 && a - b > 85; } return n >= 4; };
    const left = SLOT.map(c => { let n = 0, run = 0; for (let x = c - 40; x <= c + 40; x++) { run = lit(x) ? run + 1 : 0; if (run === 7) n++; } return n; });
    return { hp, ammo: number(digits(img, 702, 2, 68, 46, 20), 200), left };
  }
  function headshot(text, edge) { // a small crosshair between the weapon and the victim
    const on = (x, y) => text.d[y * text.w + x] > 0.5 ? 1 : 0;
    for (let cx = edge - 30; cx <= edge - 8; cx++) for (let cy = 14; cy <= 19; cy++) {
      let n = 0, off = 0;
      for (const k of [6, 7, 8, 9, 10]) n += on(cx, cy - k) + on(cx, cy + k) + on(cx - k, cy) + on(cx + k, cy);
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) off += on(cx + i, cy + j);
      for (const [i, j] of [[-9, -9], [9, -9], [-9, 9], [9, 9], [-3, -9], [4, -9], [-3, 9], [4, 9]]) off += on(cx + i, cy + j);
      if (n >= 17 && off <= 1) return true;
    }
    return false;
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
     Answers { ok, reason, map, name: picture of the player's name, moments: [{ kind, t, part, x, y, side, and if seen: us, them, post, mates, foes, traded, trade, after, moved, walked, hp, hurt, shots, left, used, cast, head, photo, clock, n }],
     rounds: [{ n, won, side, used, had, kills, died }], turns: how often the minimap is turned,
     players: everybody who can be chosen, of(i): the moments and rounds of one of them, facts(moment, i): what a moment marked by hand is missing } */
  async function read(files, floors, tell, stopped = () => false, mine = null) {
    await learnDigits();
    const looks = [], seen = [], pictures = [], kills = [], players = []; const videos = []; let long = 0;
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
      const c = card(cams[part].part("card")), look = { part, t, team: c?.team || 0, who: -1, spike: spike(cams[part].part("spike")), ...scoreboard(cams[part].part("top")), hud: c && hud(cams[part].part("hud")) };
      if (c) {
        look.who = seen.findIndex(p => sameName(p.name, c.name) > 0.7);
        if (look.who < 0) { seen.push({ name: c.name, n: 0, picture: cams[part].picture("card") }); look.who = seen.length - 1; }
        seen[look.who].n++;
        if (looks.length % want === 0 || pictures.length < 5) pictures.push(cams[part].part("map"));
      }
      looks.push(look);
      for (const r of feed(cams[part].part("feed"))) { // one kill stays in the feed for several looks: put them together by the victim's name
        const known = kills.findLast(k => k.part === part && t - k.last < 4.6 && k.victim === r.victim && sameName(k.rows[0].name, r.name) > 0.72);
        const photo = () => cams[part].cut("feed", r.from, r.top, BOX.feed[2] - r.from, TALL);
        if (known) { known.last = t; known.head ||= r.head; if (known.rows.length < 3) { known.rows.push(r); known.photo = photo(); } } else kills.push({ photo: photo(), head: r.head, part, first: t, last: t, victim: r.victim, killer: r.killer, rows: [r] });
        if (r.killer && !players.some(p => p.team === r.victim && sameName(p.name, r.name) > 0.72)) players.push({ team: r.victim, name: r.name, picture: cams[part].cut("feed", r.edge + 4, r.top, BOX.feed[2] - r.edge - 4, TALL) });
      }
      tell((videos.slice(0, part).reduce((n, q) => n + q.duration, 0) + t) / long * 0.9, "Reading the kill feed");
    }
    tell(0.92, "Finding the map");
    if (!seen.length) return { ok: false, reason: "viewer" };
    const shape = outline(pictures.slice(0, 25)), map = fit(shape, floors), floor = map.v > 0.6 ? near(shape) : null, known = map.v > 0.6 && map.v - map.second > 0.03;
    const shrunk = card => [0.69, 0.715, 0.74].map(k => padded(resize(card, Math.round(card.w * k), Math.round(card.h * k)), 2)); // the name on the card is larger than in the feed
    const has = (t, r, mine) => [r.victim === mine ? search(t, r.text, TEXT_END - t.w - 2, TEXT_END - t.w + 7).v : 0, r.killer === mine && r.victim !== mine ? search(t, r.text, Math.max(0, r.edge - 480), r.edge - t.w - 10).v : 0];
    const match = (k, ts, mine) => { let d = 0, v = 0; for (const r of k.rows) for (const t of ts) { const [x, y] = has(t, r, mine); d = Math.max(d, x); v = Math.max(v, y); } return [d, v]; };
    const green = mine => mine === 1, sides = (img, mine) => { const [l, r] = alive(img); return green(mine) ? [l, r] : [r, l]; };
    const ringTeam = async (cam, mini) => { const c = card(cam.part("card")), r = c && ring(mini, floor); return r && r.v > 0.43 ? { team: c.team, at: [r.x, r.y], name: c.name } : null; };
    async function spots(cam, mine, n) { // everybody of one team on the minimap; the watched player has a ring and no number
      const mini = cam.part("map"), r = await ringTeam(cam, mini), own = r?.team === mine ? [r.at] : [];
      return [...own, ...people(mini, green(mine), Math.max(0, n - own.length), floor)];
    }
    const metres = (from, list) => list.map(([x, y]) => Math.round(Math.hypot(x - from[0], y - from[1]) / map.k)).sort((a, b) => a - b);
    const answered = (k, mine) => { // did a teammate kill the killer within 5 seconds?
      const after = kills.filter(o => o.part === k.part && o.victim !== mine && o.first >= k.first && o.first - k.first <= 5.5 && o !== k);
      if (after.some(o => k.rows.some(r => search(padded(o.rows[0].name, 2), r.text, Math.max(0, r.edge - 480), r.edge - o.rows[0].name.w - 14).v > 0.82))) return true;
      return videos[k.part].duration - k.first > 5.5 ? false : null;
    };
    const sideAt = (part, t, mine) => {
      const before = l => l.part < part || (l.part === part && l.t <= t + 1), votes = looks.filter(l => l.spike && before(l)).slice(-7), later = looks.filter(l => l.spike && !before(l)).slice(0, 5), sum = (votes.length ? votes : later).reduce((n, l) => n + l.spike, 0);
      return sum && Math.sign(sum) === (green(mine) ? -1 : 1) ? "attacker" : "defender";
    };

    // ---- the rounds: the clock runs from 1:40, and between rounds there is a short one for buying
    const rounds = [];
    for (let part = 0; part < videos.length; part++) {
      const runs = []; // stretches in which the clock runs without a jump
      for (const l of looks) if (l.part === part && l.clock !== null) { const zero = l.clock + l.t, last = runs.at(-1); if (last && Math.abs(last.zero - zero) < 2.2) { last.n++; last.end = l.t; last.low = l.clock; } else runs.push({ zero, n: 1, begin: l.t, end: l.t, high: l.clock, low: l.clock }); }
      const real = runs.filter((r, i) => r.n > 1 || r.high > 95 && runs[i + 1]?.n > 1), live = real.filter(r => r.high > 46);
      for (const [i, r] of live.entries()) {
        const start = Math.max(0, r.zero - 100), buy = real.find(b => b.begin > r.end && b.high <= 46), stop = Math.min(buy ? buy.begin : videos[part].duration, live[i + 1] ? live[i + 1].zero - 100 : 1e9), count = {};
        for (const l of looks) if (l.part === part && l.score && l.t >= start + 1 && l.t < r.end + 1) { const k = l.score.join(); count[k] = (count[k] || 0) + 1; }
        const score = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0].split(",").map(Number) || null;
        rounds.push({ part, zero: r.zero - 100, start, stop, score, n: score ? score[0] + score[1] + 1 : null });
      }
    }
    rounds.forEach(r => { // the first later picture with one more round played
      const sure = {}; for (const l of looks) if (r.score && l.score && l.score[0] + l.score[1] === r.n && l.score[0] >= r.score[0] && l.score[1] >= r.score[1]) { const k = l.score[0] > r.score[0]; sure[k] = (sure[k] || 0) + 1; }
      r.left = (sure[true] || 0) + (sure[false] || 0) < 2 ? null : (sure[true] || 0) > (sure[false] || 0);
    }); // did the left team win it?
    const roundAt = (part, t) => rounds.findLast(r => r.part === part && r.start <= t + 0.5 && t < r.stop + 1);

    // ---- one player's kills and deaths. who: { team, names: pictures to look for, sure: how alike they must be, card: their name on the card, if the camera followed them }
    async function of(who, say) {
      const watched = new Set(seen.map((p, i) => who.card && sameName(p.name, who.card) > 0.45 ? i : -1).filter(i => i >= 0)), bar = looks.filter(l => l.hud && watched.has(l.who)), uses = [];
      for (let i = 1; i < bar.length; i++) { // an ability was used when one charge less is lit, and stays so
        const a = bar[i - 1], b = bar[i], after = bar[i + 1], r = roundAt(b.part, b.t);
        if (a.part !== b.part || b.t - a.t > 6 || !r || a.t < r.start) continue;
        for (let k = 0; k < 4; k++) { const n = a.hud.left[k] - b.hud.left[k]; if (n > 0 && (!after || after.part !== b.part || after.hud.left[k] <= b.hud.left[k])) uses.push({ part: b.part, a: a.t, t: b.t, key: k, n }); }
      }
      const mine = who.team, found = [], moments = [], marks = new Map(kills.map(k => [k, match(k, who.names, mine)]));
      let sure = who.sure;
      const clear = who.card && kills.reduce((a, k) => marks.get(k)[0] > (a ? marks.get(a)[0] : 0.8) ? k : a, null); // once the player has died, the feed itself shows the name at the right size
      if (clear) { sure = 0.8; for (const k of kills) { const [d, v] = match(k, [padded(clear.rows[0].name, 2)], mine), m = marks.get(k); marks.set(k, [Math.max(d, m[0]), Math.max(v, m[1])]); } }
      for (const k of kills) { const [d, v] = marks.get(k); if (Math.max(d, v) > sure) {
        const kind = d >= v ? "death" : "kill", again = found.find(f => f.kind === kind && f.k.part === k.part && k.first - f.k.last < 6 && (kind === "death" || sameName(f.k.rows[0].name, k.rows[0].name) > 0.5)); // the same row, read badly for a moment
        if (!again) found.push({ kind, k });
      } }
      for (const [i, { kind, k }] of found.entries()) {
        say(i / found.length);
        const cam = cams[k.part], length = videos[k.part].duration; let a = Math.max(0, k.first - STEP), b = k.first;
        if (k.first < 0.2) b = a = k.first; // it was already there when the recording began
        while (b - a > 0.2) { const m = (a + b) / 2; await cam.seek(m); if (feed(cam.part("feed")).some(r => r.victim === k.victim && sameName(r.name, k.rows[0].name) > 0.66)) b = m; else a = m; }
        let spot = null, facts = null, at = null;
        await cam.seek(b + 0.15); // the numbers right after it, and then the one who just died counts as alive again
        if (k.first >= 0.2 && card(cam.part("card"))) { const [l, r] = sides(cam.part("bars"), mine), us = l + (kind === "death"), them = r + (kind === "kill"); if (us >= 1 && us <= 5 && them <= 5 && them > 0) facts = { us, them, post: planted(cam.part("clock")) }; }
        const around = (mini, from) => { spot = toWorld(map, ...from, floors[map.name]); at = from; if (spot && facts) facts.foes = metres(from, people(mini, !green(mine), facts.them, floor)); };
        if (floor && who.card) for (const back of [0.35, 0.7, 1.1, 1.6, 2.2]) {
          if (b - back < 0) break;
          await cam.seek(b - back);
          const c = card(cam.part("card")); if (!c || sameName(c.name, who.card) < 0.7) continue;
          const mini = cam.part("map"), r = ring(mini, floor); if (r.v <= 0.43) continue;
          around(mini, [r.x, r.y]); if (spot) { if (facts) facts.mates = metres(at, people(mini, green(mine), facts.us - 1, floor)); break; }
        }
        if (spot && facts && kind === "death" && b > 5.5) { // did they hold a place, or walk into it?
          const way = [at];
          for (const back of [1.5, 2.7, 3.9, 5.1]) { await cam.seek(b - back); const c = card(cam.part("card")); if (!c || sameName(c.name, who.card) < 0.7) break; const r = ring(cam.part("map"), floor), last = way.at(-1); if (r.v > 0.43 && Math.hypot(r.x - last[0], r.y - last[1]) / map.k < 14 * (way.length > 1 ? 1 : 1.5)) way.push([r.x, r.y]); }
          if (way.length >= 4) facts.walked = Math.round(way.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - way[i][0], p[1] - way[i][1]), 0) / map.k);
        }
        if (floor && !spot && facts && kind === "death" && green(mine) && b > 0.3) { // nobody followed them: look for the X where they fell
          let before = null, team = null;
          for (let back = 0.1; back < 2.1 && b - back > 0 && !before; back += 0.2) { await cam.seek(b - back); if (sides(cam.part("bars"), mine)[0] >= facts.us) { await cam.seek(b - back - 0.4); before = cam.part("map"); team = await spots(cam, mine, facts.us); } }
          for (const on of before ? [0.15, 0.7, 1.4] : []) {
            await cam.seek(Math.min(length - 0.05, b + on));
            const x = cross(before, cam.part("map")); if (x.v < 0.5 || !team.some(p => Math.hypot(p[0] - x.x, p[1] - x.y) < 14)) continue; // and somebody of that team stood there
            around(before, [x.x, x.y]);
            if (spot) { const own = team.reduce((a, p, j) => Math.hypot(p[0] - at[0], p[1] - at[1]) < Math.hypot(team[a][0] - at[0], team[a][1] - at[1]) ? j : a, 0); facts.mates = metres(at, team.filter((p, j) => j !== own || Math.hypot(p[0] - at[0], p[1] - at[1]) > 7)).slice(0, facts.us - 1); }
            break;
          }
        }
        const own = {}, r = roundAt(k.part, b);
        if (who.card && b > 1) { // health, bullets and abilities, a few pictures before and one after
          const line = [];
          for (let back = 3.5; back >= -0.1; back -= 0.3) { if (b - back < 0) continue; await cam.seek(b - back); const c = card(cam.part("card")), h = c && sameName(c.name, who.card) > 0.7 && hud(cam.part("hud")); if (h) line.push({ back, ...h }); }
          if (line.length > 3) {
            const last = line.at(-1), full = Math.max(...line.slice(0, 4).map(l => l.hp)), hit = line.findIndex((l, i) => i && l.hp < line[i - 1].hp), am = line.map(l => l.ammo).filter(v => v !== null);
            let shots = 0; for (let i = 1; i < am.length; i++) if (am[i] < am[i - 1] && am[i - 1] - am[i] <= 14) shots += am[i - 1] - am[i];
            Object.assign(own, { hp: kind === "kill" ? last.hp : full, shots, left: line[0].left });
            if (kind === "death") own.hurt = hit > 0 ? Math.round((line[hit - 1].back - last.back) * 10) / 10 : 0; // seconds from the first hit to the end
          }
          const mineNow = uses.filter(u => r && u.part === k.part && u.a >= r.start - 1 && u.a <= b);
          if (r && own.left) { own.used = mineNow.reduce((n, u) => n + u.n, 0); const u = mineNow.at(-1); own.cast = u ? Math.max(0, Math.round((b - (u.a + u.t) / 2) * 10) / 10) : null; }
        }
        const before = kills.filter(o => o !== k && o.part === k.part && o.victim === mine && o.first <= k.first && k.first - o.first <= 5.5);
        moments.push({ kind, part: k.part, t: Math.round(Math.min(b, length) * 10) / 10, side: sideAt(k.part, b, mine), x: spot?.[0], y: spot?.[1], ...facts, ...own, photo: k.photo, head: !!k.head, n: r?.n ?? null, clock: r ? Math.max(0, Math.round(b - r.zero)) : null,
          traded: kind === "death" ? answered(k, mine) : undefined, // and for a kill: did it answer for a teammate?
          trade: kind === "kill" ? before.some(o => o.rows.some(q => search(padded(k.rows[0].name, 2), q.text, Math.max(0, q.edge - 480), q.edge - k.rows[0].name.w - 14).v > 0.82)) : undefined });
      }
      for (const m of moments) { // did somebody fight again from the same place right after a kill?
        const own = moments.filter(o => o.kind === "kill" && o.part === m.part && o.t < m.t && m.t - o.t < 15 && o.x !== undefined).at(-1);
        if (own && m.x !== undefined) { m.after = Math.round((m.t - own.t) * 10) / 10; m.moved = Math.round(Math.hypot(own.x - m.x, own.y - m.y) / 10) / 10; }
      }
      const mineRounds = rounds.map(r => { // round by round: who won, what was used, what was left at the end
        const inside = bar.filter(l => l.part === r.part && l.t >= r.start && l.t < r.stop), used = [0, 0, 0, 0], had = [0, 1, 2, 3].map(k => Math.max(0, ...inside.slice(0, 4).map(l => l.hud.left[k])));
        uses.forEach(u => { if (u.part === r.part && u.a >= r.start - 1 && u.t <= r.stop) used[u.key] += u.n; });
        return { part: r.part, start: Math.round(r.start), n: r.n, won: r.left === null ? null : r.left === green(mine), side: sideAt(r.part, (r.start + r.stop) / 2, mine), seen: inside.length > 5, whole: r.zero >= 0, used, had: had.map((h, k) => Math.max(h, used[k])), kills: moments.filter(m => m.kind === "kill" && m.part === r.part && m.t >= r.start && m.t < r.stop + 1).length, died: moments.some(m => m.kind === "death" && m.part === r.part && m.t >= r.start && m.t < r.stop + 1) };
      });
      return { moments, rounds: mineRounds };
    }
    const teamOf = i => { const n = [0, 0, 0]; looks.forEach(l => { if (l.who === i) n[l.team]++; }); return n[1] >= n[2] ? 1 : 2; };
    // everybody who can be chosen: the players the camera followed, and everybody who died in the kill feed
    const everyone = seen.map((p, i) => ({ team: teamOf(i), names: shrunk(p.name), sure: 0.74, name: p.name, card: p.name, picture: p.picture, followed: true, n: p.n }));
    for (const p of players) { const same = everyone.find(e => e.card && e.team === p.team && sameName(e.card, p.name) > 0.6); if (same) { same.names.push(padded(p.name, 2)); same.sure = 0.8; same.fed = true; continue; } everyone.push({ team: p.team, names: [padded(p.name, 2)], sure: 0.82, name: p.name, card: null, picture: p.picture, followed: false, n: 0 }); }
    for (let i = everyone.length - 1; i > 0; i--) { // the same card seen in front of a bright wall counts once
      const p = everyone[i], twin = p.followed && everyone.findIndex((e, j) => j < i && e.followed && e.team === p.team && sameName(e.card, p.card) > 0.45);
      if (twin !== false && twin >= 0) { everyone[twin].n += p.n; if (p.n > seen[twin].n) { const keep = everyone[twin].n; everyone[twin] = { ...p, n: keep }; } everyone.splice(i, 1); }
    }
    // who it is about: the name chosen last time if it is here, otherwise the player the camera followed most
    const alikeMe = everyone.map(p => mine ? sameName(unpack(mine), p.name) : 0), known_ = alikeMe.indexOf(Math.max(...alikeMe));
    const me = mine && alikeMe[known_] > 0.6 ? known_ : everyone.reduce((a, p, i) => p.n > everyone[a].n ? i : a, 0);
    const first = await of(everyone[me], p => tell(0.93 + 0.07 * p, "Finding where you stood"));
    return {
      ok: true, map: known ? map.name : null, turns: map.turn, name: everyone[me].picture, me, ...first, all: kills.length,
      players: everyone.map(({ name, picture, team, followed }) => ({ name: pack(name), picture, team, followed })), of: (i, say = () => {}) => of(everyone[i], say),
      close() { for (const v of videos) { URL.revokeObjectURL(v.src); v.removeAttribute("src"); v.load(); } },
      async facts(m, i) { // for a fight marked by hand: who was alive, and how far away
        if (!floor) return {};
        const mine = everyone[i].team, cam = cams[m.part || 0];
        await cam.seek(m.t);
        if (!card(cam.part("card"))) return {};
        const [l, them] = sides(cam.part("bars"), mine), spot = toMini(map, m.x, m.y), r = await ringTeam(cam, cam.part("map")), here = r && everyone[i].card && sameName(r.name, everyone[i].card) > 0.7; // still standing in this picture?
        const us = l + (m.kind === "death" && !here && l < 5 ? 1 : 0);
        if (us < 1 || us + them < 2 || m.kind === "death" && them < 1) return {};
        const mini = cam.part("map"), mates = people(mini, green(mine), us - 1, floor).concat(r && !here && r.team === mine ? [r.at] : []);
        return { us, them, post: planted(cam.part("clock")), mates: metres(spot, mates).slice(0, us - 1), foes: metres(spot, people(mini, !green(mine), them, floor)), traded: null };
      },
      debug: { map, people: seen.map(p => p.n), rounds, kills: kills.map(k => [k.part, +k.first.toFixed(1), k.victim, k.killer, k.head]) },
    };
  }
  const toMini = (f, x, y) => { const [u, v] = TURNS[f.turn](x / 100, y / 100); return [u * f.k + f.tx, v * f.k + f.ty]; };
  function near(shape) { // the floor of the minimap and two pixels around it
    const { w, h, mask } = shape, out = new Uint8Array(w * h);
    for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) { let on = 0; for (let j = -3; j <= 3 && !on; j++) for (let i = -3; i <= 3; i++) if (mask[(y + j) * w + x + i]) { on = 1; break; } out[y * w + x] = on; }
    return out;
  }
  return { read, parts: { camera, load, feed, search, sameName, padded, ring, card, alive, people, planted, cross } };
})();
