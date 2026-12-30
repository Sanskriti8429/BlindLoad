"use strict";
/* Sounds for "Watch a match". Every sound is made here from noise and simple tones.
   There are no recordings, and nothing is copied from the game. Off until switched on. */
function soundbox(ctx) { // works on the speakers, and on a silent recorder for checking
  const out = ctx.createGain(), limit = ctx.createDynamicsCompressor(), room = ctx.createConvolver(), wet = ctx.createGain(), live = new Set();
  out.gain.value = 0.8;
  limit.threshold.value = -14; limit.ratio.value = 6; limit.attack.value = 0.002; limit.release.value = 0.18;
  out.connect(limit); limit.connect(ctx.destination);
  const rate = ctx.sampleRate, noise = ctx.createBuffer(1, rate * 2, rate), echo = ctx.createBuffer(2, Math.floor(rate * 1.3), rate);
  { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  for (let c = 0; c < 2; c++) { const d = echo.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3.2; } // an open courtyard
  room.buffer = echo; wet.gain.value = 0.9; wet.connect(room); room.connect(out);

  // one layer of a sound: a source that swells and fades, with an optional filter
  function layer(source, at, { peak, attack = 0.001, hold = 0, decay, pan = 0, dry = 1, air = 0.4, filter = null }) {
    const g = ctx.createGain(), side = ctx.createStereoPanner(), end = at + attack + hold + decay, last = end + 0.03;
    g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(peak, at + attack); g.gain.setValueAtTime(peak, at + attack + hold); g.gain.exponentialRampToValueAtTime(peak * 0.03, end); g.gain.linearRampToValueAtTime(0, last);
    side.pan.value = pan;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type; f.Q.value = filter.q ?? 0.7;
      f.frequency.setValueAtTime(filter.from, at); f.frequency.exponentialRampToValueAtTime(filter.to ?? filter.from, end);
      source.connect(f); f.connect(g);
    } else source.connect(g);
    g.connect(side);
    if (dry) { const d = ctx.createGain(); d.gain.value = dry; side.connect(d); d.connect(out); }
    if (air) { const a = ctx.createGain(); a.gain.value = air; side.connect(a); a.connect(wet); }
    live.add(g);
    source.onended = () => { live.delete(g); side.disconnect(); };
    return last;
  }
  function hiss(at, o) { const s = ctx.createBufferSource(); s.buffer = noise; s.loop = true; s.start(at, Math.random() * 1.5); s.stop(layer(s, at, o) + 0.02); }
  function tone(at, from, to, o, shape = "sine") { const s = ctx.createOscillator(); s.type = shape; s.frequency.setValueAtTime(from, at); s.frequency.exponentialRampToValueAtTime(to, at + (o.attack ?? 0.001) + (o.hold ?? 0) + o.decay * 0.7); s.start(at); s.stop(layer(s, at, o) + 0.02); }

  // crack: the sharp start. body: the punch. tail: the rumble after it
  const GUNS = {
    pistol: { crack: 3200, snap: 0.045, low: [215, 72], punch: 0.09, tail: 950, fade: 0.20, loud: 0.62 },
    smg: { crack: 2700, snap: 0.035, low: [185, 78], punch: 0.07, tail: 1150, fade: 0.17, loud: 0.56 },
    rifle: { crack: 2300, snap: 0.050, low: [168, 50], punch: 0.13, tail: 820, fade: 0.36, loud: 0.78 },
    heavy: { crack: 1700, snap: 0.060, low: [142, 42], punch: 0.16, tail: 660, fade: 0.40, loud: 0.82 },
    shotgun: { crack: 1500, snap: 0.090, low: [132, 38], punch: 0.22, tail: 600, fade: 0.52, loud: 0.92 },
    sniper: { crack: 1900, snap: 0.075, low: [122, 32], punch: 0.32, tail: 470, fade: 1.05, loud: 1.0 },
  };
  const KIND = {};
  for (const [kind, names] of Object.entries({ pistol: "classic shorty frenzy ghost sheriff bandit", smg: "stinger spectre", shotgun: "bucky judge", rifle: "bulldog guardian phantom vandal", sniper: "marshal outlaw operator", heavy: "ares odin" })) for (const n of names.split(" ")) KIND[n] = kind;

  const play = {
    shot(at, { gun = "", pan = 0, volume = 1, slow = false } = {}) {
      const k = GUNS[KIND[gun]], v = volume, w = 0.95 + Math.random() * 0.1;
      if (!k) { // an ability or a knife: a soft swing and a thump
        hiss(at, { peak: 0.20 * v, attack: 0.05, decay: 0.14, pan, filter: { type: "bandpass", from: 700, to: 2200, q: 1.2 } });
        tone(at + 0.05, 120, 48, { peak: 0.45 * v, decay: 0.16, pan });
        return;
      }
      const s = slow ? 1.9 : 1, p = (slow ? 0.62 : 1) * w, l = k.loud * v;
      hiss(at, { peak: 0.85 * l, decay: k.snap * s, pan, filter: { type: "highpass", from: k.crack * p } });
      hiss(at, { peak: 0.80 * l, decay: k.punch * s, pan, filter: { type: "lowpass", from: k.crack * 1.2 * p, to: 260 * p } });
      tone(at, k.low[0] * p, k.low[1] * p, { peak: 0.95 * l, decay: k.punch * 1.3 * s, pan, air: 0.2 });
      hiss(at + 0.01, { peak: 0.40 * l, attack: 0.012, decay: k.fade * s, pan: pan * 0.5, air: 0.9, filter: { type: "lowpass", from: k.tail * p, to: 140 } });
    },
    hit(at, { pan = 0, volume = 1, slow = false } = {}) { // the shot lands
      const s = slow ? 1.6 : 1;
      hiss(at, { peak: 0.30 * volume, decay: 0.05 * s, pan, air: 0.15, filter: { type: "lowpass", from: 1300, to: 320 } });
      tone(at, 105, 52, { peak: 0.42 * volume, attack: 0.003, decay: 0.12 * s, pan, air: 0.1 });
    },
    fall(at, { pan = 0, volume = 1 } = {}) { // the player drops to the ground
      tone(at, 78, 38, { peak: 0.46 * volume, attack: 0.006, decay: 0.20, pan, air: 0.25 });
      hiss(at, { peak: 0.14 * volume, attack: 0.008, decay: 0.16, pan, air: 0.3, filter: { type: "lowpass", from: 520, to: 180 } });
    },
    whoosh(at) { // time slows down
      hiss(at, { peak: 0.20, attack: 0.42, decay: 0.38, pan: -0.25, air: 0.5, filter: { type: "bandpass", from: 1500, to: 190, q: 0.9 } });
      hiss(at, { peak: 0.20, attack: 0.46, decay: 0.38, pan: 0.25, air: 0.5, filter: { type: "bandpass", from: 1300, to: 170, q: 0.9 } });
      tone(at, 130, 42, { peak: 0.26, attack: 0.40, decay: 0.45, air: 0.2 });
    },
    plant(at) { for (const [d, f] of [[0, 660], [0.17, 880]]) { tone(at + d, f, f, { peak: 0.36, attack: 0.004, hold: 0.05, decay: 0.10, air: 0.5 }, "triangle"); } },
    defuse(at) { for (const [d, f] of [[0, 523], [0.11, 659], [0.22, 784]]) tone(at + d, f, f, { peak: 0.30, attack: 0.004, hold: 0.04, decay: 0.22, air: 0.6 }, "triangle"); },
    explode(at) {
      tone(at, 95, 26, { peak: 1.0, attack: 0.004, decay: 1.1, air: 0.3 });
      hiss(at, { peak: 0.70, attack: 0.003, decay: 0.9, air: 0.8, filter: { type: "lowpass", from: 2600, to: 90 } });
      hiss(at + 0.05, { peak: 0.20, attack: 0.1, decay: 1.5, air: 0.8, filter: { type: "lowpass", from: 420, to: 70 } });
    },
  };
  function hush() { // fades out what is still sounding, when a replay is skipped
    const now = ctx.currentTime;
    for (const g of live) { g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, 0.03); }
  }
  return { play, hush, busy: () => live.size };
}

const Sound = (() => {
  let on = store.get("sound") === true, ctx = null, box = null, button = null;
  function wake() { // browsers only allow sound after a click or a key
    if (!on) return;
    try { if (!ctx) { ctx = new AudioContext(); box = soundbox(ctx); } if (ctx.state === "suspended") ctx.resume(); } catch { on = false; }
  }
  function show() {
    if (!button) return;
    button.textContent = `Sound: ${on ? "on" : "off"}`;
    button.setAttribute("aria-pressed", on);
  }
  function toggle() {
    on = !on;
    store.set("sound", on);
    wake();
    show();
    if (on) play("plant"); else { box?.hush(); }
  }
  function play(name, how, wait = 0) {
    if (!on || !box || ctx.state === "closed" || box.busy() > 48) return; // enough at once
    box.play[name](ctx.currentTime + 0.005 + wait, how);
  }
  function addButton() {
    if (!window.AudioContext) return;
    button = document.createElement("button");
    button.type = "button"; button.id = "sound"; button.title = "Gunshots and spike sounds. You can also press M";
    button.onclick = toggle;
    $("help").prepend(button);
    show();
    for (const kind of ["pointerdown", "keydown"]) document.addEventListener(kind, wake, true);
  }
  return { play, toggle, addButton, hush: () => box?.hush() };
})();
