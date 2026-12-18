// Offline sound-effect synthesizer: builds game sounds (coin, jump, laser, explosion...) from
// oscillators, noise, pitch slides and envelopes, and writes 16-bit mono WAV files. No models needed.
'use strict';
const RATE = 44100;

// small deterministic random generator so a seed always gives the same sound
function rng(seed) {
  let s = (Number(seed) >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const lerp = (a, b, t) => a + (b - a) * t;

// Each preset returns parameters; r() adds variation so every sound is a little different.
const PRESETS = {
  coin:      (r) => ({ wave: 'square', freq: lerp(700, 1200, r()), slide: 0, arp: lerp(1.25, 1.6, r()), arpAt: lerp(0.04, 0.09, r()), attack: 0, sustain: lerp(0.04, 0.09, r()), decay: lerp(0.15, 0.3, r()), duty: 0.5, punch: 0.4 }),
  pickup:    (r) => ({ wave: r() < 0.5 ? 'square' : 'triangle', freq: lerp(500, 900, r()), slide: lerp(300, 900, r()), attack: 0, sustain: 0.05, decay: lerp(0.1, 0.2, r()), duty: 0.35 }),
  jump:      (r) => ({ wave: 'square', freq: lerp(250, 450, r()), slide: lerp(500, 1100, r()), attack: 0, sustain: lerp(0.05, 0.1, r()), decay: lerp(0.12, 0.22, r()), duty: lerp(0.2, 0.5, r()) }),
  laser:     (r) => ({ wave: r() < 0.6 ? 'saw' : 'square', freq: lerp(900, 1600, r()), slide: -lerp(1500, 3500, r()), attack: 0, sustain: lerp(0.03, 0.08, r()), decay: lerp(0.1, 0.25, r()), duty: lerp(0.1, 0.4, r()), vibrato: r() < 0.3 ? 30 : 0 }),
  shoot:     (r) => ({ wave: 'noise', freq: lerp(800, 1500, r()), slide: -lerp(800, 1500, r()), attack: 0, sustain: 0.02, decay: lerp(0.12, 0.25, r()), lowpass: lerp(3000, 7000, r()), punch: 0.6 }),
  explosion: (r) => ({ wave: 'noise', freq: lerp(80, 200, r()), slide: -lerp(20, 80, r()), attack: 0, sustain: lerp(0.1, 0.25, r()), decay: lerp(0.5, 1.2, r()), lowpass: lerp(600, 1800, r()), lowpassSlide: -0.6, punch: 0.8, rumble: true }),
  hit:       (r) => ({ wave: r() < 0.5 ? 'noise' : 'saw', freq: lerp(200, 500, r()), slide: -lerp(200, 600, r()), attack: 0, sustain: 0.02, decay: lerp(0.08, 0.18, r()), lowpass: 4000, punch: 0.7 }),
  hurt:      (r) => ({ wave: 'square', freq: lerp(300, 500, r()), slide: -lerp(300, 600, r()), attack: 0, sustain: 0.04, decay: lerp(0.15, 0.3, r()), duty: 0.3, vibrato: lerp(20, 40, r()), vibDepth: 0.15 }),
  powerup:   (r) => ({ wave: r() < 0.5 ? 'square' : 'triangle', freq: lerp(250, 400, r()), slide: lerp(400, 900, r()), attack: 0, sustain: lerp(0.2, 0.35, r()), decay: lerp(0.2, 0.4, r()), duty: 0.4, vibrato: lerp(12, 20, r()), vibDepth: 0.08, repeat: lerp(0.07, 0.12, r()) }),
  blip:      (r) => ({ wave: r() < 0.5 ? 'square' : 'sine', freq: lerp(600, 1100, r()), slide: 0, attack: 0, sustain: lerp(0.02, 0.05, r()), decay: lerp(0.03, 0.08, r()), duty: 0.5 }),
  click:     (r) => ({ wave: 'sine', freq: lerp(1500, 2500, r()), slide: -2000, attack: 0, sustain: 0.005, decay: 0.03, punch: 0.5 }),
  select:    (r) => ({ wave: 'triangle', freq: lerp(500, 800, r()), slide: 0, arp: 1.5, arpAt: 0.05, attack: 0, sustain: 0.06, decay: 0.12 }),
  error:     (r) => ({ wave: 'square', freq: lerp(150, 220, r()), slide: 0, arp: 0.8, arpAt: 0.1, attack: 0, sustain: 0.18, decay: 0.12, duty: 0.5 }),
  footstep:  (r) => ({ wave: 'noise', freq: lerp(200, 400, r()), slide: -200, attack: 0.002, sustain: 0.01, decay: lerp(0.05, 0.1, r()), lowpass: lerp(800, 1600, r()), volume: 0.7 }),
  whoosh:    (r) => ({ wave: 'noise', freq: 400, slide: 0, attack: lerp(0.08, 0.15, r()), sustain: 0.05, decay: lerp(0.2, 0.35, r()), lowpass: lerp(1200, 2500, r()), lowpassSlide: 1.5, volume: 0.8 }),
  door:      (r) => ({ wave: 'saw', freq: lerp(60, 110, r()), slide: lerp(-20, 20, r()), attack: 0.02, sustain: lerp(0.25, 0.45, r()), decay: 0.2, lowpass: 900, vibrato: 9, vibDepth: 0.05, volume: 0.8 }),
  thunder:   (r) => ({ wave: 'noise', freq: 60, slide: -10, attack: 0.05, sustain: lerp(0.4, 0.8, r()), decay: lerp(1.2, 2.2, r()), lowpass: lerp(300, 700, r()), lowpassSlide: -0.5, punch: 0.5, rumble: true }),
  magic:     (r) => ({ wave: 'sine', freq: lerp(600, 1000, r()), slide: lerp(200, 600, r()), attack: 0.02, sustain: lerp(0.25, 0.4, r()), decay: lerp(0.3, 0.5, r()), vibrato: lerp(25, 45, r()), vibDepth: 0.12, repeat: lerp(0.05, 0.08, r()), sparkle: true }),
  bounce:    (r) => ({ wave: 'sine', freq: lerp(150, 250, r()), slide: lerp(400, 700, r()), attack: 0, sustain: 0.03, decay: lerp(0.08, 0.15, r()), punch: 0.3 }),
  win:       (r) => ({ wave: 'square', freq: lerp(400, 520, r()), slide: 0, notes: [1, 1.26, 1.5, 2], noteLen: lerp(0.09, 0.13, r()), attack: 0, sustain: 0.5, decay: 0.3, duty: 0.4 }),
  lose:      (r) => ({ wave: 'triangle', freq: lerp(350, 450, r()), slide: -60, notes: [1, 0.94, 0.89, 0.75], noteLen: lerp(0.16, 0.22, r()), attack: 0, sustain: 0.75, decay: 0.4 }),
};
const SFX_TYPES = Object.keys(PRESETS);

// pick the closest preset from free text, e.g. "big boss explosion" -> explosion
function presetFor(text) {
  const t = String(text || '').toLowerCase();
  const map = [['coin', /coin|money|gold|collect|ring/], ['pickup', /pick ?up|item|gem|loot/], ['powerup', /power|upgrade|level ?up|buff/], ['jump', /jump|hop/], ['laser', /laser|zap|blaster|beam|pew/], ['shoot', /shoot|gun|shot|fire|bullet/], ['explosion', /explo|boom|blast|bomb|destroy/], ['thunder', /thunder|storm|rumble/], ['hurt', /hurt|damage|ouch|pain|die|death/], ['hit', /hit|punch|kick|impact|smash|thud|sword|slash/], ['footstep', /step|walk|run/], ['whoosh', /whoosh|swoosh|swing|dash|wind/], ['door', /door|creak|gate/], ['magic', /magic|spell|sparkle|heal|teleport|fairy/], ['bounce', /bounce|spring|boing/], ['win', /win|victory|success|complete|fanfare/], ['lose', /lose|game over|fail|sad/], ['error', /error|wrong|denied|buzz/], ['click', /click|tap|button/], ['select', /select|menu|confirm|ok/], ['blip', /blip|beep|ui|text|dialog/]];
  for (const [k, re] of map) if (re.test(t)) return k;
  return 'blip';
}

function synth(p, r) {
  const notes = p.notes || null;
  const dur = notes ? notes.length * p.noteLen + p.decay : p.attack + p.sustain + p.decay;
  const n = Math.max(1, Math.floor(dur * RATE));
  const out = new Float32Array(n);
  let phase = 0, lp = 0, hpPrev = 0, hpOut = 0, noiseVal = 0, noisePhase = 0, brown = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    // pitch
    let f;
    if (notes) f = p.freq * notes[Math.min(notes.length - 1, Math.floor(t / p.noteLen))];
    else {
      const tt = p.repeat ? t % p.repeat : t;
      f = p.freq + (p.slide || 0) * tt;
      if (p.arp && t > p.arpAt) f *= p.arp;
    }
    if (p.vibrato) f *= 1 + Math.sin(2 * Math.PI * p.vibrato * t) * (p.vibDepth || 0.05);
    f = Math.max(20, Math.min(12000, f));
    phase += f / RATE; if (phase >= 1) phase -= Math.floor(phase);
    // oscillator
    let v;
    switch (p.wave) {
      case 'square': v = phase < (p.duty || 0.5) ? 0.8 : -0.8; break;
      case 'saw': v = 1.6 * phase - 0.8; break;
      case 'triangle': v = (phase < 0.5 ? 4 * phase - 1 : 3 - 4 * phase) * 0.9; break;
      case 'sine': v = Math.sin(2 * Math.PI * phase); break;
      default: { // noise, re-sampled at the pitch so lower pitch = darker noise
        noisePhase += f / RATE * 8; if (noisePhase >= 1) { noisePhase -= Math.floor(noisePhase); noiseVal = r() * 2 - 1; }
        v = noiseVal;
        if (p.rumble) { brown = (brown + (r() * 2 - 1) * 0.08) * 0.985; v = v * 0.5 + brown * 3; }
      }
    }
    if (p.sparkle && r() < 0.002) v += (r() - 0.5) * 3;
    // low-pass filter (with optional sweep)
    if (p.lowpass) {
      const cut = Math.max(80, p.lowpass * (1 + (p.lowpassSlide || 0) * (t / dur)));
      const a = 1 - Math.exp(-2 * Math.PI * cut / RATE); lp += a * (v - lp); v = lp;
    }
    // high-pass to remove DC thump
    hpOut = 0.995 * (hpOut + v - hpPrev); hpPrev = v; v = hpOut;
    // envelope
    let env;
    if (notes) { const nt = t % p.noteLen; const last = t >= (notes.length - 1) * p.noteLen; env = last ? Math.max(0, 1 - (t - (notes.length - 1) * p.noteLen) / (p.noteLen + p.decay)) : Math.min(1, nt / 0.005) * (1 - 0.3 * nt / p.noteLen); }
    else if (t < p.attack) env = t / p.attack;
    else if (t < p.attack + p.sustain) env = 1 + (p.punch || 0) * (1 - (t - p.attack) / Math.max(0.001, p.sustain));
    else env = Math.max(0, 1 - (t - p.attack - p.sustain) / p.decay) ** 2;
    out[i] = v * env * (p.volume || 1);
  }
  // normalize to a safe level and fade the last 5 ms
  let peak = 0; for (const x of out) peak = Math.max(peak, Math.abs(x));
  const g = peak > 0 ? 0.85 / peak : 1;
  const fade = Math.floor(0.005 * RATE);
  for (let i = 0; i < n; i++) out[i] *= g * (i > n - fade ? (n - i) / fade : 1);
  return out;
}

function toWav(samples) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2);
  return buf;
}

// o: { type, description, seed, pitch (0.5-2), length (0.5-3), volume (0-1) }
function make(o = {}) {
  const type = PRESETS[o.type] ? o.type : presetFor(o.type || o.description);
  const seed = o.seed != null && o.seed !== '' && Number(o.seed) >= 0 ? Number(o.seed) : Math.floor(Math.random() * 1e9);
  const r = rng(seed);
  const p = PRESETS[type](r);
  const pitch = Math.max(0.25, Math.min(4, Number(o.pitch) || 1));
  const len = Math.max(0.25, Math.min(4, Number(o.length) || 1));
  p.freq *= pitch; if (p.slide) p.slide *= pitch;
  p.sustain *= len; p.decay *= len; if (p.noteLen) p.noteLen *= len;
  p.volume = (p.volume || 1) * Math.max(0.05, Math.min(1, o.volume == null ? 1 : Number(o.volume)));
  const samples = synth(p, r);
  return { type, seed, seconds: samples.length / RATE, wav: toWav(samples) };
}

module.exports = { make, presetFor, SFX_TYPES };
