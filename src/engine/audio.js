// ==================== audio.js ====================
// ============================================================================
// audio.js — fully synthesized WebAudio: engine, SFX and adaptive synthwave
// ============================================================================
const AUDIO = {
  ctx: null, master: null, comp: null, sfxBus: null, musicBus: null, engineBus: null,
  noiseBuf: null, muted: false, ready: false,
  engine: null, engineBoostGain: 0,
  music: { step: 0, nextTime: 0, timer: 0, mode: 'title', bpm: 122, delay: null, padGain: null, drumGain: null, arpGain: null, bassGain: null },
  lastMode: '',
};

const NEON_MUSIC_CHORDS = [
  { root: 38, notes: [50, 53, 57] }, // Dm
  { root: 34, notes: [46, 50, 53] }, // Bb
  { root: 41, notes: [53, 57, 60] }, // F
  { root: 36, notes: [46, 52, 55] }, // C
];
const NEON_BASS_PATTERN = [0, 0, 12, 0, 0, 12, 0, 7, 0, 0, 12, 0, 7, 12, 10, 12];
const NEON_ARP_PATTERN = [24, 31, 36, 31, 27, 31, 36, 39, 24, 31, 36, 43, 39, 36, 31, 27];
const NEON_LEAD_NOTES = [74, 77, 81, 84];
let MUSIC_CHORDS = NEON_MUSIC_CHORDS;
let BASS_PATTERN = NEON_BASS_PATTERN;
let ARP_PATTERN = NEON_ARP_PATTERN;
let LEAD_NOTES = NEON_LEAD_NOTES;
const midiFreq = m => 440 * Math.pow(2, (m - 69) / 12);

function _audioPrepare() {
  const A = AUDIO;
  if (A.ctx) {
    if (A.ctx.state === 'suspended') A.ctx.resume().catch(() => {});
    return A.ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    const ctx = new AC();
    A.ctx = ctx;
    A.master = ctx.createGain(); A.master.gain.value = A.muted ? 0.0001 : 0.8;
    A.comp = ctx.createDynamicsCompressor();
    A.comp.threshold.value = -15; A.comp.knee.value = 22; A.comp.ratio.value = 5; A.comp.attack.value = 0.004; A.comp.release.value = 0.22;
    A.master.connect(A.comp); A.comp.connect(ctx.destination);
    A.sfxBus = ctx.createGain(); A.sfxBus.gain.value = 0.9; A.sfxBus.connect(A.master);
    A.musicBus = ctx.createGain(); A.musicBus.gain.value = 0.42; A.musicBus.connect(A.master);
    A.engineBus = ctx.createGain(); A.engineBus.gain.value = 0.85; A.engineBus.connect(A.master);
    // noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    A.noiseBuf = buf;
    // delay send for arp/lead
    const delay = ctx.createDelay(1.0); delay.delayTime.value = 0.29;
    const fb = ctx.createGain(); fb.gain.value = 0.30;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 2600;
    delay.connect(dlp); dlp.connect(fb); fb.connect(delay); dlp.connect(A.musicBus);
    const arpIn = ctx.createGain(); arpIn.gain.value = 1.0;
    const arpOut = ctx.createGain(); arpOut.gain.value = 0.9;
    arpIn.connect(arpOut); arpOut.connect(A.musicBus); arpOut.connect(delay);
    A.music.delay = arpIn;
    A.music.arpOut = arpOut;
    // engine graph
    _startEngine(ctx);
    A.ready = true;
    // start scheduler
    A.music.nextTime = ctx.currentTime + 0.08;
    A.music.timer = setInterval(_musicTick, 32);
    SFX.setMusicMode(G.state === 'title' ? 'title' : 'race');
    return ctx;
  } catch (e) {
    console.warn('Audio init failed', e);
    return null;
  }
}

function _startEngine(ctx) {
  const A = AUDIO;
  const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 55;
  const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 55.7;
  const sub = ctx.createOscillator(); sub.type = 'triangle'; sub.frequency.value = 27.5;
  const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 380; filt.Q.value = 4.0;
  const g = ctx.createGain(); g.gain.value = 0;
  o1.connect(filt); o2.connect(filt); sub.connect(filt); filt.connect(g); g.connect(A.engineBus);
  const ng = ctx.createGain(); ng.gain.value = 0;
  const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 950; nf.Q.value = 0.7;
  const nSrc = ctx.createBufferSource(); nSrc.buffer = A.noiseBuf; nSrc.loop = true;
  nSrc.connect(nf); nf.connect(ng); ng.connect(A.engineBus);
  o1.start(); o2.start(); sub.start(); nSrc.start();
  A.engine = { o1, o2, sub, filt, g, ng, nf };
}

// --- low-level synth voices -------------------------------------------------
function _envGain(ctx, dest, when, attack, hold, decay, peak) {
  const g = ctx.createGain();
  const t = when;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
  g.gain.setValueAtTime(Math.max(0.0002, peak), t + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + decay);
  g.connect(dest);
  return g;
}
function _tone(opts) {
  const A = AUDIO, ctx = A.ctx;
  if (!ctx || A.muted) return;
  const { type = 'sine', f0 = 440, f1 = f0, dur = 0.2, vol = 0.3, when = 0, attack = 0.005, hold = 0.0, dest = null, pan = 0, curve = 'exp' } = opts;
  const t = ctx.currentTime + when;
  const osc = ctx.createOscillator(); osc.type = type;
  osc.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) {
    if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    else osc.frequency.linearRampToValueAtTime(f1, t + dur);
  }
  let out = dest || A.sfxBus;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); p.connect(out); out = p;
  }
  const g = _envGain(ctx, out, t, attack, hold, Math.max(0.01, dur - attack - hold), vol);
  osc.connect(g);
  osc.start(t); osc.stop(t + dur + 0.05);
  osc.onended = () => { try { g.disconnect(); if (out !== (dest || A.sfxBus) && out.disconnect) out.disconnect(); } catch (e) { } };
}
function _noise(opts) {
  const A = AUDIO, ctx = A.ctx;
  if (!ctx || A.muted) return;
  const { dur = 0.2, vol = 0.3, type = 'bandpass', f0 = 1200, f1 = f0, q = 1.0, when = 0, attack = 0.004, hold = 0.0, dest = null, pan = 0 } = opts;
  const t = ctx.currentTime + when;
  const src = ctx.createBufferSource(); src.buffer = A.noiseBuf; src.loop = true;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const filt = ctx.createBiquadFilter(); filt.type = type; filt.Q.value = q;
  filt.frequency.setValueAtTime(Math.max(20, f0), t);
  if (f1 !== f0) filt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  let out = dest || A.sfxBus;
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); p.connect(out); out = p;
  }
  const g = _envGain(ctx, out, t, attack, hold, Math.max(0.01, dur - attack - hold), vol);
  src.connect(filt); filt.connect(g);
  src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.06);
  src.onended = () => { try { g.disconnect(); filt.disconnect(); if (out !== (dest || A.sfxBus) && out.disconnect) out.disconnect(); } catch (e) { } };
}
function _panOf(side) { return side < 0 ? 0.45 : -0.45; }

// --- music sequencer --------------------------------------------------------
function _musicTick() {
  const A = AUDIO, ctx = A.ctx;
  if (!ctx || !A.ready) return;
  if (A.muted) { A.music.nextTime = Math.max(A.music.nextTime, ctx.currentTime + 0.05); return; }
  const m = A.music;
  const stepDur = 60 / m.bpm / 4;
  if (m.nextTime < ctx.currentTime - 0.25) m.nextTime = ctx.currentTime + 0.06;
  let guard = 0;
  while (m.nextTime < ctx.currentTime + 0.14 && guard++ < 8) {
    _scheduleStep(m.step, m.nextTime, stepDur);
    m.step++;
    m.nextTime += stepDur;
  }
}
function _scheduleStep(step, when, stepDur) {
  const A = AUDIO, ctx = A.ctx, m = A.music, mode = m.mode;
  const bar = Math.floor(step / 16) % 4, s = step % 16;
  const chord = MUSIC_CHORDS[bar];
  const drums = mode === 'race' ? 1.0 : mode === 'results' ? 0.55 : mode === 'finish' ? 0.18 : 0.28;
  const arpAmt = mode === 'finish' ? 0.85 : mode === 'title' ? 0.42 : mode === 'results' ? 0.9 : 0.7;
  const bassAmt = mode === 'finish' ? 0.45 : mode === 'title' ? 0.62 : 0.78;
  // kick
  if (s % 4 === 0 && drums > 0.2) _kick(when, 0.9 * drums);
  if (s === 14 && mode === 'race' && bar % 2 === 1) _kick(when, 0.45);
  // snare / clap
  if ((s === 4 || s === 12) && drums > 0.2) _snare(when, 0.55 * drums);
  // hats
  if (drums > 0.2) {
    if (s % 2 === 0) _hat(when, (s % 4 === 2 ? 0.3 : 0.2) * drums);
    if (s % 4 === 3) _hat(when, 0.12 * drums);
  }
  // bass
  if (s % 2 === 0 || mode === 'race' || mode === 'results') {
    const off = BASS_PATTERN[s];
    const midi = chord.root + off;
    _bassNote(ctx.currentTime + when, midiFreq(midi), stepDur * 0.92, bassAmt, when);
  }
  // arp
  if (mode === 'title' ? s % 2 === 0 : true) {
    const midi = chord.root + ARP_PATTERN[s];
    _arpNote(when, midiFreq(midi + 12), stepDur * 1.25, arpAmt);
  }
  // pad per bar
  if (s === 0) _padChord(when, chord.notes, stepDur * 16, mode === 'title' ? 0.9 : mode === 'finish' || mode === 'results' ? 0.85 : 0.5);
  // extra triumphant lead in results / finish
  if ((mode === 'results' || mode === 'finish') && s % 8 === 0) {
    _leadNote(when, midiFreq(LEAD_NOTES[(step / 8 | 0) % LEAD_NOTES.length]), stepDur * 7, 0.12);
  }
}
function _kick(when, vol) {
  const ctx = AUDIO.ctx, t = when;
  const osc = ctx.createOscillator(); osc.type = 'sine';
  osc.frequency.setValueAtTime(150, t); osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol * 0.75, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
  g.connect(AUDIO.musicBus); osc.connect(g); osc.start(t); osc.stop(t + 0.3);
  const click = ctx.createBufferSource(); click.buffer = AUDIO.noiseBuf;
  const cf = ctx.createBiquadFilter(); cf.type = 'highpass'; cf.frequency.value = 1800;
  const cg = ctx.createGain(); cg.gain.setValueAtTime(vol * 0.12, t); cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.025);
  click.connect(cf); cf.connect(cg); cg.connect(AUDIO.musicBus); click.start(t, Math.random()); click.stop(t + 0.04);
}
function _snare(when, vol) {
  const ctx = AUDIO.ctx, t = when;
  const src = ctx.createBufferSource(); src.buffer = AUDIO.noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1700; f.Q.value = 0.7;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol * 0.42, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
  src.connect(f); f.connect(g); g.connect(AUDIO.musicBus); src.start(t, Math.random()); src.stop(t + 0.2);
  const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(190, t); o.frequency.exponentialRampToValueAtTime(120, t + 0.09);
  const og = ctx.createGain(); og.gain.setValueAtTime(vol * 0.24, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
  o.connect(og); og.connect(AUDIO.musicBus); o.start(t); o.stop(t + 0.12);
}
function _hat(when, vol) {
  const ctx = AUDIO.ctx, t = when;
  const src = ctx.createBufferSource(); src.buffer = AUDIO.noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7200;
  const g = ctx.createGain(); g.gain.setValueAtTime(vol * 0.34, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
  src.connect(f); f.connect(g); g.connect(AUDIO.musicBus); src.start(t, Math.random() * 1.5); src.stop(t + 0.06);
}
function _bassNote(when, freq, dur, amt) {
  const ctx = AUDIO.ctx, t = when;
  const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = freq;
  const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = freq * 0.5;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 3.5;
  f.frequency.setValueAtTime(240, t); f.frequency.exponentialRampToValueAtTime(760, t + 0.03); f.frequency.exponentialRampToValueAtTime(220, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.20 * amt, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o1.connect(f); o2.connect(f); f.connect(g); g.connect(AUDIO.musicBus);
  o1.start(t); o2.start(t); o1.stop(t + dur + 0.03); o2.stop(t + dur + 0.03);
}
function _arpNote(when, freq, dur, amt) {
  const ctx = AUDIO.ctx, t = when;
  const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = freq;
  const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = freq * 2.003;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(3600, t); f.frequency.exponentialRampToValueAtTime(800, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.075 * amt, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const g2 = ctx.createGain(); g2.gain.value = 0.22;
  o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(AUDIO.music.arpOut || AUDIO.musicBus);
  o.start(t); o2.start(t); o.stop(t + dur + 0.04); o2.stop(t + dur + 0.04);
}
function _leadNote(when, freq, dur, vol) {
  const ctx = AUDIO.ctx, t = when;
  const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = freq;
  const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = freq * 0.5;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(1500, t); f.frequency.exponentialRampToValueAtTime(3600, t + 0.15); f.frequency.exponentialRampToValueAtTime(900, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.04); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f); o2.connect(f); f.connect(g); g.connect(AUDIO.music.arpOut || AUDIO.musicBus);
  o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
}
function _padChord(when, notes, dur, amt) {
  const ctx = AUDIO.ctx, t = when;
  const filt = ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 880 + amt * 520; filt.Q.value = 1.0;
  const g = ctx.createGain();
  const peak = 0.065 * amt;
  g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + 0.32); g.gain.setValueAtTime(peak, t + dur - 0.35); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.25);
  filt.connect(g); g.connect(AUDIO.musicBus);
  for (const n of notes) {
    for (const det of [-7, 6]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = midiFreq(n); o.detune.value = det;
      o.connect(filt); o.start(t); o.stop(t + dur + 0.3);
    }
  }
}

// --- public SFX API ---------------------------------------------------------
const SFX = {
  init() { return _audioPrepare(); },
  isMuted() { return AUDIO.muted; },
  toggleMute() {
    AUDIO.muted = !AUDIO.muted;
    if (AUDIO.ctx) {
      const t = AUDIO.ctx.currentTime;
      AUDIO.master.gain.setTargetAtTime(AUDIO.muted ? 0.0001 : 0.8, t, 0.03);
    }
    return AUDIO.muted;
  },
  setMusicMode(mode) {
    if (!AUDIO.ready) { AUDIO.music.mode = mode; return; }
    const m = AUDIO.music;
    if (m.mode === mode && AUDIO.lastMode === mode) return;
    AUDIO.lastMode = mode;
    m.mode = mode;
    const bpm = currentMap().music?.bpm || {};
    m.bpm = bpm[mode] || (mode === 'race' ? 128 : mode === 'title' ? 108 : mode === 'finish' ? 92 : 120);
    m.nextTime = AUDIO.ctx.currentTime + 0.08;
    const t = AUDIO.ctx.currentTime;
    const vols = { title: 0.36, race: 0.44, finish: 0.4, results: 0.46 };
    AUDIO.musicBus.gain.setTargetAtTime(vols[mode] || 0.42, t, 0.12);
  },
  pause(on) {
    if (!AUDIO.ctx) return;
    const t = AUDIO.ctx.currentTime;
    AUDIO.musicBus.gain.setTargetAtTime(on ? 0.12 : (AUDIO.music.mode === 'race' ? 0.44 : 0.36), t, 0.08);
    if (AUDIO.engine) AUDIO.engine.g.gain.setTargetAtTime(on ? 0.008 : 0.05, t, 0.06);
  },
  engine(p, dt) {
    const A = AUDIO;
    if (!A.ctx || !A.engine) return;
    const e = A.engine, t = A.ctx.currentTime;
    if (A.muted) {
      e.g.gain.setTargetAtTime(0.0, t, 0.03);
      e.ng.gain.setTargetAtTime(0.0, t, 0.03);
      return;
    }
    const alive = p.alive && p.crashTimer <= 0 && G.state === 'race' && G.fx.hitStop <= 0.001;
    const sp = p.speed || 0;
    const boost = p.boosting ? 1 : 0, over = p.overdriveT > 0 ? 1 : 0;
    const f = 44 + sp * 2.45 + boost * 20 + over * 12;
    e.o1.frequency.setTargetAtTime(f, t, 0.035);
    e.o2.frequency.setTargetAtTime(f * 1.007 + 0.6, t, 0.035);
    e.sub.frequency.setTargetAtTime(f * 0.5, t, 0.04);
    e.filt.frequency.setTargetAtTime(aden(280 + sp * 21 + boost * 780 + over * 380), t, 0.05);
    const g = alive ? 0.048 + sp * 0.00055 + boost * 0.03 + over * 0.02 : 0.0;
    e.g.gain.setTargetAtTime(g, t, 0.06);
    e.ng.gain.setTargetAtTime(alive ? 0.012 + sp * 0.00055 + boost * 0.05 + over * 0.03 : 0.0, t, 0.07);
    e.nf.frequency.setTargetAtTime(700 + sp * 14 + boost * 700, t, 0.06);
  },
  engineIdle(rev = 0, silent = false) {
    const A = AUDIO;
    if (!A.ctx || !A.engine) return;
    const e = A.engine, t = A.ctx.currentTime;
    if (A.muted) {
      e.g.gain.setTargetAtTime(0.0, t, 0.03);
      e.ng.gain.setTargetAtTime(0.0, t, 0.03);
      return;
    }
    const f = 48 + rev * 42;
    e.o1.frequency.setTargetAtTime(f, t, 0.08);
    e.o2.frequency.setTargetAtTime(f * 1.01, t, 0.08);
    e.sub.frequency.setTargetAtTime(f * 0.5, t, 0.08);
    e.filt.frequency.setTargetAtTime(320 + rev * 620, t, 0.1);
    e.g.gain.setTargetAtTime(silent ? 0.0 : 0.028 + rev * 0.035, t, 0.1);
    e.ng.gain.setTargetAtTime(silent ? 0.0 : 0.006 + rev * 0.012, t, 0.1);
  },
  click() { _tone({ type: 'triangle', f0: 720, f1: 1100, dur: 0.07, vol: 0.16, attack: 0.003 }); },
  swing(kind) {
    if (kind === 'bat') {
      _noise({ dur: 0.21, vol: 0.26, type: 'bandpass', f0: 260, f1: 1450, q: 1.5 });
      _tone({ type: 'triangle', f0: 290, f1: 110, dur: 0.14, vol: 0.14 });
    } else if (kind === 'kick') { _noise({ dur: 0.18, vol: 0.22, type: 'bandpass', f0: 320, f1: 1100, q: 1.2 }); _tone({ type: 'sine', f0: 150, f1: 70, dur: 0.12, vol: 0.15 }); }
    else _noise({ dur: 0.14, vol: 0.18, type: 'bandpass', f0: 700, f1: 1900, q: 1.4 });
  },
  hit(kind, over) {
    if (kind === 'bat') {
      // aluminum cyber-bat metallic CLANG + heavy impact punch
      _noise({ dur: 0.14, vol: 0.48, type: 'bandpass', f0: 2200, f1: 520, q: 0.9 });
      _tone({ type: 'sine', f0: 195, f1: 52, dur: 0.22, vol: 0.58, attack: 0.002 });
      _tone({ type: 'triangle', f0: 980, f1: 920, dur: 0.26, vol: 0.28, attack: 0.002 });
      _tone({ type: 'sine', f0: 1640, f1: 1560, dur: 0.22, vol: 0.20, attack: 0.002 });
      _tone({ type: 'sine', f0: 2480, f1: 2320, dur: 0.16, vol: 0.12, attack: 0.002 });
      if (over) _tone({ type: 'sawtooth', f0: 1380, f1: 720, dur: 0.14, vol: 0.12 });
      return;
    }
    const heavy = kind === 'kick' || over;
    _noise({ dur: heavy ? 0.16 : 0.11, vol: heavy ? 0.5 : 0.36, type: 'bandpass', f0: heavy ? 1900 : 1400, f1: 380, q: 0.9 });
    _tone({ type: 'sine', f0: heavy ? 180 : 150, f1: 46, dur: heavy ? 0.2 : 0.15, vol: heavy ? 0.55 : 0.4, attack: 0.002 });
    _tone({ type: 'square', f0: heavy ? 620 : 780, f1: 320, dur: 0.06, vol: 0.1, attack: 0.002 });
    if (over) _tone({ type: 'sawtooth', f0: 1320, f1: 660, dur: 0.12, vol: 0.1 });
  },
  hitPlayer(heavy) {
    _tone({ type: 'sine', f0: heavy ? 130 : 150, f1: 36, dur: heavy ? 0.28 : 0.2, vol: heavy ? 0.7 : 0.5, attack: 0.002 });
    _noise({ dur: heavy ? 0.24 : 0.16, vol: heavy ? 0.5 : 0.36, type: 'lowpass', f0: 1100, f1: 160, q: 0.8 });
    _tone({ type: 'sawtooth', f0: 240, f1: 80, dur: 0.16, vol: 0.14 });
  },
  block() {
    _tone({ type: 'triangle', f0: 560, f1: 380, dur: 0.12, vol: 0.24, attack: 0.002 });
    _noise({ dur: 0.08, vol: 0.16, type: 'highpass', f0: 2400, q: 0.6 });
  },
  parry() {
    _tone({ type: 'triangle', f0: 1450, f1: 2100, dur: 0.24, vol: 0.32, attack: 0.002 });
    _tone({ type: 'sine', f0: 2900, f1: 3300, dur: 0.32, vol: 0.18, attack: 0.002 });
    _tone({ type: 'sine', f0: 980, f1: 1400, dur: 0.35, vol: 0.14, when: 0.02 });
    _noise({ dur: 0.14, vol: 0.24, type: 'highpass', f0: 3200, q: 0.5 });
    _tone({ type: 'sine', f0: 88, f1: 42, dur: 0.25, vol: 0.35 });
  },
  crash() {
    _noise({ dur: 0.85, vol: 0.8, type: 'lowpass', f0: 2200, f1: 110, q: 0.9, attack: 0.004 });
    _tone({ type: 'sine', f0: 92, f1: 26, dur: 0.62, vol: 0.8, attack: 0.004 });
    _noise({ dur: 0.28, vol: 0.5, type: 'bandpass', f0: 1700, f1: 420, q: 0.7, when: 0.04 });
    _tone({ type: 'sawtooth', f0: 190, f1: 48, dur: 0.45, vol: 0.22, when: 0.04 });
  },
  crashSmall() {
    _noise({ dur: 0.3, vol: 0.4, type: 'lowpass', f0: 1400, f1: 140, q: 0.8 });
    _tone({ type: 'sine', f0: 105, f1: 42, dur: 0.24, vol: 0.34 });
  },
  takedown(tier, boss) {
    _noise({ dur: 0.42, vol: 0.52, type: 'lowpass', f0: 2400, f1: 140, q: 0.8 });
    _tone({ type: 'sine', f0: 170, f1: 40, dur: 0.36, vol: 0.55, attack: 0.003 });
    if (tier >= 2) { _tone({ type: 'triangle', f0: 1180, f1: 1760, dur: 0.28, vol: 0.16, when: 0.03 }); }
    if (boss) {
      _tone({ type: 'sine', f0: 70, f1: 22, dur: 1.0, vol: 0.85, when: 0.02 });
      _noise({ dur: 1.1, vol: 0.6, type: 'lowpass', f0: 1800, f1: 80, q: 0.8, when: 0.02 });
      _tone({ type: 'sawtooth', f0: 440, f1: 880, dur: 0.5, vol: 0.14, when: 0.05 });
      _tone({ type: 'triangle', f0: 1320, f1: 1760, dur: 0.7, vol: 0.18, when: 0.08 });
    }
  },
  bossDown() {
    _tone({ type: 'sawtooth', f0: 180, f1: 1100, dur: 0.6, vol: 0.24, attack: 0.05 });
    _tone({ type: 'triangle', f0: 880, f1: 1320, dur: 0.8, vol: 0.2, when: 0.12 });
    _tone({ type: 'triangle', f0: 1175, f1: 1760, dur: 0.9, vol: 0.18, when: 0.2 });
    _noise({ dur: 1.2, vol: 0.35, type: 'highpass', f0: 2000, f1: 6000, q: 0.4, when: 0.05 });
  },
  whoosh(gain = 1) { _noise({ dur: 0.24, vol: 0.22 * gain, type: 'bandpass', f0: 450, f1: 2400, q: 1.1, attack: 0.03 }); },
  radioCall(boss) {
    // crisp radio squelch burst + dual synth ping (deeper/bolder for boss, restrained volume)
    _noise({ dur: 0.09, vol: 0.16, type: 'bandpass', f0: 1700, f1: 2700, q: 1.6, attack: 0.003 });
    _noise({ dur: 0.06, vol: 0.09, type: 'highpass', f0: 3200, q: 0.8, when: 0.075 });
    const base = boss ? 320 : 440;
    _tone({ type: 'triangle', f0: base, f1: base * 1.01, dur: 0.17, vol: boss ? 0.2 : 0.15, when: 0.08, attack: 0.004 });
    _tone({ type: 'square', f0: base * 1.5, f1: base * 1.5, dur: 0.14, vol: boss ? 0.09 : 0.06, when: 0.15, attack: 0.004 });
    if (boss) _tone({ type: 'sine', f0: 92, f1: 58, dur: 0.24, vol: 0.22, when: 0.08, attack: 0.006 });
  },
  aiNitro() {
    // subtle filtered turbo ignition whoosh, distinct from the player's louder nitro
    _noise({ dur: 0.34, vol: 0.13, type: 'bandpass', f0: 620, f1: 2350, q: 1.7, attack: 0.05 });
    _tone({ type: 'sawtooth', f0: 170, f1: 380, dur: 0.24, vol: 0.05, attack: 0.045 });
    _noise({ dur: 0.18, vol: 0.05, type: 'highpass', f0: 2800, q: 0.7, when: 0.05 });
  },
  pickup(type) {
    if (type === 'health') {
      // warm rising major chime
      [523, 659, 784, 1046].forEach((f, i) => _tone({ type: 'triangle', f0: f, f1: f * 1.01, dur: 0.16, vol: 0.2, when: i * 0.06, attack: 0.004 }));
      _tone({ type: 'sine', f0: 262, f1: 262, dur: 0.28, vol: 0.1, when: 0.02, attack: 0.01 });
      _noise({ dur: 0.2, vol: 0.07, type: 'highpass', f0: 5000, q: 0.5 });
    } else if (type === 'nitro') {
      // bright quick sparkle with airy whoosh
      [659, 880, 1175].forEach((f, i) => _tone({ type: 'triangle', f0: f, f1: f * 1.01, dur: 0.14, vol: 0.2, when: i * 0.065, attack: 0.004 }));
      _tone({ type: 'sine', f0: 140, f1: 460, dur: 0.22, vol: 0.12, when: 0.02, attack: 0.02 });
      _noise({ dur: 0.3, vol: 0.16, type: 'bandpass', f0: 800, f1: 3600, q: 0.8, attack: 0.03 });
    } else if (type === 'shield') {
      // glassy shimmering bell chord
      [392, 523, 659, 784].forEach((f, i) => _tone({ type: 'sine', f0: f, f1: f * 1.005, dur: 0.24, vol: 0.19, when: i * 0.055, attack: 0.006 }));
      _tone({ type: 'triangle', f0: 1568, f1: 1568, dur: 0.32, vol: 0.1, when: 0.16, attack: 0.01 });
      _tone({ type: 'sine', f0: 196, f1: 196, dur: 0.35, vol: 0.13, when: 0.1 });
      _noise({ dur: 0.28, vol: 0.07, type: 'highpass', f0: 6000, q: 0.4, when: 0.05 });
    } else if (type === 'weapon') {
      // gritty saw/square arp with a metallic growl
      [440, 554, 659, 880].forEach((f, i) => _tone({ type: 'sawtooth', f0: f, f1: f * 1.01, dur: 0.1, vol: 0.09, when: i * 0.055, attack: 0.004 }));
      [880, 1108, 1318, 1760].forEach((f, i) => _tone({ type: 'square', f0: f, f1: f, dur: 0.08, vol: 0.06, when: i * 0.055, attack: 0.003 }));
      _tone({ type: 'sawtooth', f0: 1320, f1: 660, dur: 0.16, vol: 0.09, when: 0.16 });
      _noise({ dur: 0.18, vol: 0.1, type: 'bandpass', f0: 3200, f1: 1200, q: 1.2, when: 0.02 });
    } else if (type === 'ram') {
      // low, weighty mechanical fanfare with a thump
      [196, 247, 294, 392].forEach((f, i) => _tone({ type: 'sawtooth', f0: f, f1: f * 1.02, dur: 0.2, vol: 0.15, when: i * 0.075, attack: 0.008 }));
      _tone({ type: 'sine', f0: 110, f1: 55, dur: 0.3, vol: 0.28, when: 0.05, attack: 0.004 });
      _noise({ dur: 0.34, vol: 0.18, type: 'lowpass', f0: 700, f1: 2400, q: 0.7, when: 0.02, attack: 0.02 });
    } else if (type === 'emp') {
      // eerie sci-fi arpeggio with electric sweep and sub pulse
      [784, 988, 1175, 1568].forEach((f, i) => _tone({ type: 'sine', f0: f, f1: f * 1.02, dur: 0.2, vol: 0.16, when: i * 0.055, attack: 0.006 }));
      _tone({ type: 'square', f0: 1760, f1: 440, dur: 0.28, vol: 0.07, when: 0.06 });
      _tone({ type: 'sine', f0: 74, f1: 74, dur: 0.36, vol: 0.2, when: 0.02, attack: 0.01 });
      _noise({ dur: 0.25, vol: 0.09, type: 'bandpass', f0: 2600, f1: 800, q: 2.0, when: 0.04 });
    } else if (type === 'lightning') {
      // crisp high-voltage electric spark arpeggio
      [1046, 1397, 1760, 2349].forEach((f, i) => _tone({ type: 'square', f0: f, f1: f * 1.02, dur: 0.08, vol: 0.08, when: i * 0.045, attack: 0.002 }));
      [1568, 2093, 2637].forEach((f, i) => _tone({ type: 'triangle', f0: f, f1: f * 1.03, dur: 0.16, vol: 0.16, when: i * 0.05, attack: 0.002 }));
      _tone({ type: 'sawtooth', f0: 2637, f1: 880, dur: 0.22, vol: 0.08, when: 0.08, attack: 0.002 });
      _noise({ dur: 0.26, vol: 0.16, type: 'highpass', f0: 3600, f1: 7200, q: 0.5, attack: 0.002 });
      _tone({ type: 'sine', f0: 110, f1: 58, dur: 0.24, vol: 0.16, when: 0.04, attack: 0.004 });
    } else {
      const base = [659, 880, 1175];
      base.forEach((f, i) => _tone({ type: 'triangle', f0: f, f1: f * 1.01, dur: 0.14, vol: 0.2, when: i * 0.065, attack: 0.004 }));
      _noise({ dur: 0.2, vol: 0.08, type: 'highpass', f0: 5000, q: 0.5 });
    }
  },
  purpleLightning(near = true) {
    // crackle + sharp high-voltage snap + deep rolling thunder decay
    const g = near ? 1.0 : 0.45;
    _noise({ dur: 0.07, vol: 0.18 * g, type: 'highpass', f0: 5200, f1: 2600, q: 0.8, attack: 0.001 });
    _noise({ dur: 0.12, vol: 0.3 * g, type: 'highpass', f0: 6000, f1: 3000, q: 0.6, attack: 0.001, when: 0.02 });
    _tone({ type: 'square', f0: 2800, f1: 180, dur: 0.18, vol: 0.15 * g, attack: 0.001 });
    _tone({ type: 'sawtooth', f0: 1900, f1: 90, dur: 0.24, vol: 0.13 * g, attack: 0.001, when: 0.01 });
    _noise({ dur: 0.55, vol: 0.34 * g, type: 'bandpass', f0: 3800, f1: 640, q: 1.2, attack: 0.002 });
    _tone({ type: 'sine', f0: 84, f1: 24, dur: 1.15, vol: 0.55 * g, when: 0.04, attack: 0.012 });
    _noise({ dur: 1.25, vol: 0.42 * g, type: 'lowpass', f0: 320, f1: 70, q: 0.7, when: 0.05, attack: 0.02 });
    _tone({ type: 'sawtooth', f0: 52, f1: 20, dur: 0.9, vol: 0.18 * g, when: 0.08, attack: 0.03 });
  },
  lightningTaunt() {
    // bold cyber-electric chord + short thunder flourish for the #1 leader taunt
    [220, 330, 440, 660].forEach((f, i) => _tone({ type: 'sawtooth', f0: f, f1: f * 1.01, dur: 0.5, vol: 0.14, when: 0.02 + i * 0.03, attack: 0.006 }));
    [880, 1320, 1760].forEach((f, i) => _tone({ type: 'triangle', f0: f, f1: f * 1.02, dur: 0.36, vol: 0.15, when: i * 0.045, attack: 0.004 }));
    _tone({ type: 'square', f0: 2349, f1: 392, dur: 0.24, vol: 0.08, when: 0.06, attack: 0.002 });
    _noise({ dur: 0.3, vol: 0.2, type: 'highpass', f0: 4200, f1: 1800, q: 0.5, when: 0.03, attack: 0.004 });
    _tone({ type: 'sine', f0: 96, f1: 34, dur: 0.85, vol: 0.5, when: 0.08, attack: 0.01 });
    _noise({ dur: 0.9, vol: 0.3, type: 'lowpass', f0: 520, f1: 90, q: 0.7, when: 0.08, attack: 0.02 });
  },
  itemUse(type) {
    if (type === 'ram') {
      // punchy low-mid turbine roar / ignition thump
      _noise({ dur: 0.16, vol: 0.42, type: 'lowpass', f0: 1600, f1: 220, q: 0.8 });
      _tone({ type: 'sine', f0: 130, f1: 42, dur: 0.26, vol: 0.6, attack: 0.003 });
      _tone({ type: 'sawtooth', f0: 70, f1: 240, dur: 0.5, vol: 0.22, when: 0.02, attack: 0.02 });
      _tone({ type: 'square', f0: 140, f1: 420, dur: 0.45, vol: 0.1, when: 0.02, attack: 0.02 });
      _noise({ dur: 0.6, vol: 0.32, type: 'bandpass', f0: 320, f1: 2200, q: 0.8, when: 0.02, attack: 0.04 });
    } else if (type === 'emp') {
      // descending electric zap + sub-bass pulse
      _tone({ type: 'square', f0: 2400, f1: 180, dur: 0.36, vol: 0.16, attack: 0.002 });
      _tone({ type: 'sawtooth', f0: 1600, f1: 90, dur: 0.42, vol: 0.16, when: 0.02, attack: 0.002 });
      _tone({ type: 'sine', f0: 90, f1: 32, dur: 0.55, vol: 0.7, when: 0.02, attack: 0.004 });
      _noise({ dur: 0.55, vol: 0.3, type: 'bandpass', f0: 3600, f1: 500, q: 1.6, attack: 0.004 });
      _tone({ type: 'triangle', f0: 220, f1: 220, dur: 0.14, vol: 0.12, when: 0.12 });
      _tone({ type: 'triangle', f0: 220, f1: 220, dur: 0.14, vol: 0.09, when: 0.22 });
    } else if (type === 'ramSmash') {
      // metallic crunch + impact punch
      _noise({ dur: 0.24, vol: 0.55, type: 'bandpass', f0: 2200, f1: 420, q: 1.1 });
      _tone({ type: 'square', f0: 190, f1: 70, dur: 0.12, vol: 0.22, attack: 0.002 });
      _tone({ type: 'sine', f0: 150, f1: 40, dur: 0.26, vol: 0.62, attack: 0.002 });
      _noise({ dur: 0.4, vol: 0.28, type: 'lowpass', f0: 1400, f1: 140, q: 0.8, when: 0.02 });
    } else if (type === 'empty') {
      // subtle short low dull click
      _tone({ type: 'square', f0: 210, f1: 150, dur: 0.05, vol: 0.1, attack: 0.002 });
      _noise({ dur: 0.04, vol: 0.08, type: 'lowpass', f0: 600, q: 0.8 });
    } else {
      _tone({ type: 'triangle', f0: 520, f1: 380, dur: 0.09, vol: 0.1, attack: 0.003 });
    }
  },
  shieldBreak() {
    // crystalline glass/energy shatter sweep
    _tone({ type: 'triangle', f0: 1900, f1: 760, dur: 0.34, vol: 0.3, attack: 0.002 });
    _tone({ type: 'sine', f0: 2600, f1: 1100, dur: 0.3, vol: 0.18, when: 0.02, attack: 0.002 });
    _tone({ type: 'square', f0: 1400, f1: 280, dur: 0.22, vol: 0.08, when: 0.03, attack: 0.002 });
    _noise({ dur: 0.38, vol: 0.3, type: 'highpass', f0: 5200, f1: 1200, q: 0.6, attack: 0.002 });
    _tone({ type: 'sine', f0: 120, f1: 48, dur: 0.28, vol: 0.4, attack: 0.003 });
  },
  sector(idx) {
    const notes = [440, 554, 659, 880];
    notes.forEach((f, i) => _tone({ type: 'triangle', f0: f, f1: f * 1.005, dur: 0.28, vol: 0.18, when: i * 0.075, attack: 0.008 }));
    _noise({ dur: 0.45, vol: 0.2, type: 'bandpass', f0: 600, f1: 2800, q: 0.8, attack: 0.05 });
    _tone({ type: 'sine', f0: 70, f1: 45, dur: 0.4, vol: 0.35 });
  },
  countdown(n) {
    if (n > 0) {
      _tone({ type: 'square', f0: 420, f1: 420, dur: 0.16, vol: 0.16, attack: 0.003 });
      _tone({ type: 'sine', f0: 840, f1: 840, dur: 0.16, vol: 0.12, attack: 0.003 });
    } else {
      _tone({ type: 'sawtooth', f0: 880, f1: 880, dur: 0.42, vol: 0.22, attack: 0.004 });
      _tone({ type: 'triangle', f0: 1320, f1: 1320, dur: 0.45, vol: 0.2, attack: 0.004 });
      _tone({ type: 'sine', f0: 90, f1: 45, dur: 0.4, vol: 0.5 });
      _noise({ dur: 0.35, vol: 0.28, type: 'highpass', f0: 2500, q: 0.6 });
    }
  },
  finish() {
    const notes = [392, 523, 659, 784, 1046];
    notes.forEach((f, i) => _tone({ type: 'sawtooth', f0: f, f1: f, dur: 0.5, vol: 0.13, when: 0.06 + i * 0.09, attack: 0.01 }));
    notes.forEach((f, i) => _tone({ type: 'triangle', f0: f * 2, f1: f * 2, dur: 0.4, vol: 0.12, when: 0.07 + i * 0.09, attack: 0.01 }));
    _tone({ type: 'sine', f0: 80, f1: 40, dur: 0.6, vol: 0.5 });
    _noise({ dur: 0.7, vol: 0.24, type: 'bandpass', f0: 500, f1: 4200, q: 0.6, attack: 0.06 });
  },
  nitro(on) {
    if (on) {
      _noise({ dur: 0.55, vol: 0.32, type: 'bandpass', f0: 300, f1: 3600, q: 0.8, attack: 0.06 });
      _tone({ type: 'sawtooth', f0: 120, f1: 520, dur: 0.45, vol: 0.14, attack: 0.03 });
    } else {
      _noise({ dur: 0.18, vol: 0.15, type: 'bandpass', f0: 2400, f1: 500, q: 0.9 });
    }
  },
  firework() { _noise({ dur: 0.55, vol: 0.22, type: 'lowpass', f0: 500, f1: 110, q: 0.7 }); _tone({ type: 'sine', f0: 110, f1: 45, dur: 0.5, vol: 0.28 }); _noise({ dur: 0.35, vol: 0.08, type: 'highpass', f0: 4200, q: 0.4, when: 0.08 }); },
  stamp(gi) {
    const power = 0.7 + gi * 0.05;
    _tone({ type: 'sine', f0: 92, f1: 32, dur: 0.55, vol: 0.85 * power, attack: 0.002 });
    _noise({ dur: 0.42, vol: 0.55 * power, type: 'lowpass', f0: 2600, f1: 140, q: 0.8 });
    _noise({ dur: 0.1, vol: 0.25, type: 'highpass', f0: 3000, q: 0.5, when: 0.01 });
    const root = [220, 247, 262, 294, 330, 370, 440][clamp(gi, 0, 6)];
    _tone({ type: 'sawtooth', f0: root, f1: root, dur: 0.9, vol: 0.09, attack: 0.01, when: 0.02 });
    _tone({ type: 'triangle', f0: root * 1.5, f1: root * 1.5, dur: 0.9, vol: 0.09, attack: 0.01, when: 0.02 });
    _tone({ type: 'triangle', f0: root * 2, f1: root * 2, dur: 0.9, vol: 0.07, attack: 0.01, when: 0.02 });
    if (gi >= 4) {
      [1320, 1760, 2640].forEach((f, i) => _tone({ type: 'triangle', f0: f, f1: f * 1.02, dur: 0.8, vol: 0.11, when: 0.06 + i * 0.05, attack: 0.008 }));
      _noise({ dur: 0.9, vol: 0.16, type: 'highpass', f0: 5200, q: 0.4, when: 0.05 });
    }
  },
  achievement(isMythic = false) {
    const A = AUDIO;
    if (!A.ctx || A.muted) return;
    if (isMythic) {
      // deep resonant gong + sub-bass impact
      _tone({ type: 'sine', f0: 96, f1: 28, dur: 1.35, vol: 0.8, attack: 0.003 });
      _tone({ type: 'triangle', f0: 196, f1: 92, dur: 1.6, vol: 0.26, attack: 0.008 });
      _tone({ type: 'sawtooth', f0: 73.42, f1: 41.2, dur: 1.2, vol: 0.16, attack: 0.02 });
      _noise({ dur: 0.9, vol: 0.38, type: 'lowpass', f0: 1400, f1: 90, q: 0.8, attack: 0.004 });
      // metallic gong partials ringing out
      _tone({ type: 'sine', f0: 392, f1: 368, dur: 1.8, vol: 0.1, attack: 0.01, when: 0.01 });
      _tone({ type: 'sine', f0: 587.33, f1: 550, dur: 1.5, vol: 0.06, attack: 0.01, when: 0.02 });
      // dramatic minor-heroic 5-note golden fanfare (D minor arpeggio)
      const notes = [293.66, 349.23, 440.0, 523.25, 587.33];
      notes.forEach((f, i) => {
        const t = 0.12 + i * 0.11;
        _tone({ type: 'sawtooth', f0: f, f1: f, dur: i === 4 ? 0.95 : 0.4, vol: 0.19, attack: 0.012, hold: 0.05, when: t, pan: i % 2 ? 0.18 : -0.18 });
        _tone({ type: 'triangle', f0: f * 2, f1: f * 2, dur: i === 4 ? 0.9 : 0.34, vol: 0.13, attack: 0.01, when: t + 0.005, pan: i % 2 ? 0.25 : -0.25 });
      });
      // golden shimmer chord + airy noise tail
      [1174.66, 1479.98, 1760.0].forEach((f, i) => _tone({ type: 'triangle', f0: f, f1: f * 1.01, dur: 1.1, vol: 0.09, attack: 0.02, when: 0.62 + i * 0.045 }));
      _noise({ dur: 1.4, vol: 0.2, type: 'highpass', f0: 4200, f1: 7600, q: 0.4, attack: 0.15, when: 0.42 });
      _noise({ dur: 0.6, vol: 0.12, type: 'bandpass', f0: 1800, f1: 5200, q: 0.6, attack: 0.08, when: 0.3 });
    } else {
      // crisp futuristic 4-note ascending chime arpeggio
      const notes = [587.33, 739.99, 880.0, 1174.66];
      notes.forEach((f, i) => {
        const t = i * 0.075;
        _tone({ type: 'triangle', f0: f, f1: f * 1.005, dur: 0.34, vol: 0.19, attack: 0.005, when: t, pan: i % 2 ? 0.16 : -0.16 });
        _tone({ type: 'sine', f0: f * 2, f1: f * 2, dur: 0.3, vol: 0.07, attack: 0.006, when: t + 0.008 });
      });
      _tone({ type: 'sine', f0: 1174.66, f1: 1760.0, dur: 0.42, vol: 0.08, attack: 0.01, when: notes.length * 0.075 });
      // subtle airy highpass sparkle
      _noise({ dur: 0.38, vol: 0.07, type: 'highpass', f0: 5600, q: 0.5, attack: 0.03, when: 0.03 });
    }
  },
  equip() {
    const A = AUDIO;
    if (!A.ctx || A.muted) return;
    // quick cyber-lock pitch snap + servo settle thunk
    _tone({ type: 'triangle', f0: 1180, f1: 620, dur: 0.065, vol: 0.16, attack: 0.002 });
    _tone({ type: 'square', f0: 1480, f1: 880, dur: 0.04, vol: 0.07, attack: 0.001, when: 0.008 });
    _tone({ type: 'sine', f0: 190, f1: 110, dur: 0.075, vol: 0.14, attack: 0.002 });
    // short mechanical highpass click (~0.09s total)
    _noise({ dur: 0.055, vol: 0.16, type: 'highpass', f0: 4200, f1: 2400, q: 0.8, attack: 0.001 });
    _noise({ dur: 0.03, vol: 0.08, type: 'bandpass', f0: 1800, q: 1.8, when: 0.012 });
  },
  overdrive() {
    _tone({ type: 'sawtooth', f0: 140, f1: 980, dur: 0.55, vol: 0.24, attack: 0.04 });
    _tone({ type: 'square', f0: 280, f1: 1960, dur: 0.4, vol: 0.08, attack: 0.04, when: 0.03 });
    _noise({ dur: 0.65, vol: 0.3, type: 'bandpass', f0: 400, f1: 4200, q: 0.7, attack: 0.05 });
    _tone({ type: 'sine', f0: 70, f1: 34, dur: 0.6, vol: 0.65 });
    _tone({ type: 'triangle', f0: 1480, f1: 1976, dur: 0.5, vol: 0.12, when: 0.08 });
  },
  warn(side, heavy) {
    const p = _panOf(side);
    _tone({ type: 'square', f0: heavy ? 660 : 780, f1: heavy ? 880 : 980, dur: 0.11, vol: heavy ? 0.16 : 0.11, pan: p, attack: 0.003 });
    _tone({ type: 'square', f0: heavy ? 880 : 980, f1: heavy ? 660 : 780, dur: 0.11, vol: heavy ? 0.16 : 0.11, when: 0.13, pan: p, attack: 0.003 });
    if (heavy) _tone({ type: 'sawtooth', f0: 120, f1: 70, dur: 0.3, vol: 0.2, pan: p });
  },
  enemyWindup(side) {
    _noise({ dur: 0.18, vol: 0.12, type: 'bandpass', f0: 380, f1: 1700, q: 1.2, pan: _panOf(side), attack: 0.04 });
  },
  combo(n) {
    const base = 780 + Math.min(6, n / 4) * 80;
    [1, 1.26, 1.5].forEach((m, i) => _tone({ type: 'triangle', f0: base * m, f1: base * m * 1.01, dur: 0.22, vol: 0.16, when: i * 0.055, attack: 0.004 }));
  },
  respawn() {
    _tone({ type: 'triangle', f0: 240, f1: 720, dur: 0.28, vol: 0.2, attack: 0.02 });
    _tone({ type: 'sine', f0: 880, f1: 1320, dur: 0.2, vol: 0.1, when: 0.12 });
  },
  scrape() {
    _noise({ dur: 0.08, vol: 0.15, type: 'bandpass', f0: 2600, f1: 1800, q: 2.2 });
    _tone({ type: 'square', f0: 1350, f1: 940, dur: 0.055, vol: 0.045, attack: 0.002 });
  },
};
function aden(v) { return Math.max(20, v); }

