// Piano sheet music — playback with a small Web Audio piano-ish synth.
// (On iPhone/iPad the ring/silent switch can mute web audio; turn it off to hear playback.)
import { timeline, tempoMap } from './model.js';

let ctx = null, master = null;
function build() {
  const C = window.AudioContext || window.webkitAudioContext;
  ctx = new C();
  master = ctx.createDynamicsCompressor();
  master.threshold.value = -18; master.ratio.value = 4;
  const g = ctx.createGain(); g.gain.value = 0.9;
  master.connect(g); g.connect(ctx.destination);
}
// iPhone/iPad can leave the sound engine 'suspended' or 'interrupted' (a notification, the screen
// dimming, headphones reconnecting…). Always nudge it awake; rebuild it if it's been closed.
function ac() {
  if (!ctx || ctx.state === 'closed') build();
  if (ctx.state !== 'running') { try { const r = ctx.resume(); if (r && r.catch) r.catch(() => {}); } catch {} }
  return ctx;
}
function rebuild() { try { ctx && ctx.close(); } catch {} ctx = null; master = null; return ac(); }
// a silent blip inside the tap keeps iOS treating the engine as allowed to play
function unlock(c) {
  try { const b = c.createBuffer(1, 1, c.sampleRate), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0); } catch {}
}

const freq = (m) => 440 * Math.pow(2, (m - 69) / 12);

// One piano-like note: bright attack, falling brightness, pitch-dependent decay.
export function tone(midi, when, dur, vel = 0.5, dest = null, timbre = 'piano') {
  const c = ac(); when = Math.max(when, c.currentTime);
  const f = freq(midi);
  const pluck = timbre === 'pluck';
  const out = c.createGain();
  const lp = c.createBiquadFilter(); lp.type = 'lowpass';
  lp.frequency.setValueAtTime(Math.min(12000, f * 9), when);
  lp.frequency.exponentialRampToValueAtTime(Math.max(300, f * (pluck ? 1.6 : 2.2)), when + (pluck ? 0.25 : 0.6));
  lp.connect(out); out.connect(dest || master);
  const decay = pluck ? Math.max(0.5, 2.2 - (midi - 40) * 0.03) : Math.max(0.6, 3.2 - (midi - 40) * 0.045); // low notes ring longer
  const peak = vel * (midi < 48 ? 0.32 : 0.26);
  const rel = when + Math.max(0.05, dur);
  out.gain.setValueAtTime(0.0001, when);
  out.gain.exponentialRampToValueAtTime(peak, when + 0.006);
  out.gain.setTargetAtTime(peak * 0.4, when + 0.006, 0.12);       // quick initial drop
  out.gain.setTargetAtTime(0.0001, when + 0.25, decay / 3);       // long natural decay
  out.gain.setTargetAtTime(0.0001, rel, 0.07);                    // key released
  const end = Math.min(rel + 0.5, when + decay + 0.3);
  const parts = pluck ? [[1, 'sawtooth', 0.55], [2, 'triangle', 0.3], [1.004, 'triangle', 0.35]] : [[1, 'triangle', 1], [2, 'sine', 0.35], [3, 'sine', 0.12], [1.003, 'sine', 0.4]];
  for (const [mul, type, amp] of parts) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f * mul; g.gain.value = amp;
    o.connect(g); g.connect(lp);
    o.start(when); o.stop(end);
  }
}

// Preview a single key/chord (used while entering notes).
export function preview(midis, timbre) { const c = ac(); midis.forEach((m, k) => tone(m, c.currentTime + 0.01 + (timbre === 'pluck' ? k * 0.018 : 0), 0.6, 0.45, null, timbre)); }

// Play a score from a time (in 32nds). onStep(refs, t32) fires as each new onset sounds; onEnd() at the end.
// Play with a watchdog: if the engine's clock doesn't move (stuck after an interruption),
// rebuild it and start again, so Play never just sits there silently.
export function play(score, bpm, fromT, onStep, onEnd, opts = {}) {
  let inner = null, stopped = false, lastStep = fromT, retried = false;
  const step = (refs, t) => { lastStep = t; onStep && onStep(refs, t); };
  const start = (from, c) => { inner = playNow(c, score, bpm, from, step, () => { if (!stopped) onEnd && onEnd(); }, opts); };
  const c0 = ac(); unlock(c0);
  const startClock = c0.currentTime;
  start(fromT, c0);
  const check = () => {
    if (stopped) return;
    if (ctx === c0 && c0.state === 'running' && c0.currentTime > startClock + 0.05) return; // all good
    if (retried) { opts.onStuck && opts.onStuck(); return; }
    retried = true;
    inner.stop();
    const c = rebuild(); unlock(c);
    start(lastStep, c);
    setTimeout(() => { if (!stopped && (c.state !== 'running' || c.currentTime < 0.05)) opts.onStuck && opts.onStuck(); }, 900);
  };
  setTimeout(check, 700);
  return { stop: () => { stopped = true; inner && inner.stop(); } };
}
function playNow(c, score, bpm, fromT, onStep, onEnd, opts) {
  const tl = timeline(score, opts.pitches);
  // opts.toT: stop at this time (for looping a few bars); notes ringing past it are cut there
  const total = opts.toT != null ? Math.min(opts.toT, tl.total) : tl.total;
  const events = opts.toT != null ? tl.events.filter(e => e.time < total).map(e => (e.time + e.dur > total ? { ...e, dur: total - e.time } : e)) : tl.events;
  const sec = tempoMap(score, bpm || 80); // follows tempo changes bar by bar
  const t0 = c.currentTime + 0.12 - sec(fromT);
  const evs = events.filter(e => e.time >= fromT);
  const bus = c.createGain(); bus.connect(master);
  let k = 0, stopped = false;
  const onsets = [...new Set(evs.map(e => e.time))].sort((a, b) => a - b);
  let oi = 0;
  const timer = setInterval(tick, 25);
  tick();
  function tick() {
    if (stopped) return;
    const horizon = c.currentTime + 0.15;
    while (k < evs.length && t0 + sec(evs[k].time) < horizon) {
      const e = evs[k++];
      const at = sec(e.time), d = sec(e.time + e.dur) - at;
      if (!e.silent) e.midi.forEach((m, j) => tone(m, t0 + at + (opts.timbre === 'pluck' ? j * 0.012 : 0), d * 0.95, e.ref.s === 'b' ? 0.42 : 0.5, bus, opts.timbre));
    }
    while (oi < onsets.length && t0 + sec(onsets[oi]) <= c.currentTime) {
      const t = onsets[oi++];
      onStep && onStep(evs.filter(e => e.time <= t && e.time + e.dur > t).map(e => e.ref), t);
    }
    if (t0 + sec(total) < c.currentTime - 0.05 && k >= evs.length) { stop(); onEnd && onEnd(); }
  }
  function stop() { stopped = true; clearInterval(timer); }
  return { stop: () => { stop(); bus.gain.setTargetAtTime(0, c.currentTime, 0.06); setTimeout(() => bus.disconnect(), 1500); } };
}

// ---------- quiz sounds
// A short happy two-note chime for a right answer.
export function chime() {
  const c = ac(); unlock(c); const t = c.currentTime + 0.02;
  [[76, 0], [83, 0.09], [88, 0.18]].forEach(([m, dt]) => tone(m, t + dt, 0.35, 0.33));
}
// Wrong-answer sounds. 'gentle' (default): a soft, muted "bwomp" — two low notes a half step apart
// sliding down, no distortion. 'rock': the original crunchy distorted chord, but quieter.
export function buzz(style = 'gentle') {
  if (style === 'off') return;
  const c = ac(); unlock(c); const t = c.currentTime + 0.02;
  if (style === 'rock') {
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 4); }
    shaper.curve = curve; shaper.oversample = '4x';
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.015);
    g.gain.setTargetAtTime(0.0001, t + 0.28, 0.06);
    shaper.connect(lp); lp.connect(g); g.connect(master);
    [40, 41, 46].forEach((m, k) => {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq(m) * (1 + (k - 1) * 0.004);
      const og = c.createGain(); og.gain.value = 0.3; o.connect(og); og.connect(shaper);
      o.start(t + k * 0.012); o.stop(t + 0.6);
    });
    return;
  }
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(350, t + 0.35);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.13, t + 0.02);
  g.gain.setTargetAtTime(0.0001, t + 0.22, 0.07);
  lp.connect(g); g.connect(master);
  [52, 53].forEach((m) => { // E3 + F3, bending down a little: "uh-oh"
    const o = c.createOscillator(); o.type = 'triangle';
    o.frequency.setValueAtTime(freq(m), t); o.frequency.exponentialRampToValueAtTime(freq(m - 1.5), t + 0.4);
    o.connect(lp); o.start(t); o.stop(t + 0.6);
  });
}
// A single plucked string note (for fretboard taps) or a strummed chord.
export function pluck(midis, strum = 0.035) {
  const c = ac(); unlock(c); const t = c.currentTime + 0.02;
  [].concat(midis).forEach((m, k) => tone(m, t + k * strum, 1.4, 0.5, null, 'pluck'));
}
// A steady reference pitch for the tuner.
export function reference(midi, a4 = 440, secs = 1.8) {
  const c = ac(); unlock(c); const t = c.currentTime + 0.02;
  const f = a4 * Math.pow(2, (midi - 69) / 12);
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.04); g.gain.setTargetAtTime(0.0001, t + secs, 0.12);
  g.connect(master);
  [[1, 'triangle', 1], [2, 'sine', 0.25]].forEach(([mul, type, amp]) => { const o = c.createOscillator(), og = c.createGain(); o.type = type; o.frequency.value = f * mul; og.gain.value = amp; o.connect(og); og.connect(g); o.start(t); o.stop(t + secs + 0.6); });
}

// A metronome click for the count-in (higher and louder on the accent).
export function click(accent = false) {
  const c = ac(); unlock(c); const t = c.currentTime + 0.01;
  const o = c.createOscillator(), g = c.createGain();
  o.type = 'square'; o.frequency.value = accent ? 1760 : 1175;
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 4000;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(accent ? 0.16 : 0.1, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  o.connect(lp); lp.connect(g); g.connect(master); o.start(t); o.stop(t + 0.09);
}
