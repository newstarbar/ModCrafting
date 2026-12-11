/**
 * ModCrafting promo — temporary original score + SFX.
 *
 * Everything here is synthesized from oscillators and noise, so the track is
 * fully original and can be swapped out by replacing public/audio/score.wav.
 * Timeline is locked to src/constants.ts:
 *   0-10 forest, 10-16 tunnel, 16-25 workbench, 25-40 cottage, 40-50 model,
 *   50-58 montage, 58-87 dragon, 87-97 forge, 97-104 build/exit,
 *   104-111 night clash, 111-117 end card, 117-120 post-credits.
 *
 * Run with: node scripts/make-score.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const SR = 44100;
const DURATION = 120;
const N = Math.round(SR * DURATION);

const L = new Float32Array(N);
const R = new Float32Array(N);

let seed = 20261205;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};
const mtof = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smoother = (t) => t * t * (3 - 2 * t);

function gains(pan) {
  const p = clamp(pan, -1, 1);
  const a = ((p + 1) * Math.PI) / 4;
  return [Math.cos(a) * Math.SQRT2, Math.sin(a) * Math.SQRT2];
}

function add(index, value, gL, gR) {
  if (index < 0 || index >= N) return;
  L[index] += value * gL;
  R[index] += value * gR;
}

function osc(type, ph) {
  if (type === 'sine') return Math.sin(ph * Math.PI * 2);
  if (type === 'saw') return 2 * (ph - Math.floor(ph)) - 1;
  if (type === 'square') return ph - Math.floor(ph) < 0.5 ? 1 : -1;
  const p = ph - Math.floor(ph);
  return 1 - 4 * Math.abs(p - 0.5);
}

/* ------------------------------------------------------------------ */
/* instruments                                                         */
/* ------------------------------------------------------------------ */

function tone({
  start,
  dur,
  midi,
  freq,
  type = 'sine',
  gain = 0.1,
  attack = 0.01,
  release = 0.2,
  pan = 0,
  glideTo,
  vibrato = 0,
  vibratoRate = 5,
  cutoff = 0,
  tremolo = 0,
  tremoloRate = 5,
}) {
  const f0 = freq ?? mtof(midi);
  const f1 = glideTo ?? f0;
  const len = Math.max(1, Math.floor(dur * SR));
  const off = Math.round(start * SR);
  const [gL, gR] = gains(pan);
  let ph = rand();
  let lp = 0;
  const alpha = cutoff > 0 ? 1 - Math.exp((-2 * Math.PI * cutoff) / SR) : 0;
  for (let s = 0; s < len; s += 1) {
    const t = s / SR;
    const p = t / dur;
    let f = f0 * Math.pow(f1 / f0, p);
    if (vibrato > 0) f *= 1 + Math.sin(2 * Math.PI * vibratoRate * t) * vibrato;
    ph += f / SR;
    ph -= Math.floor(ph);
    let x = osc(type, ph);
    if (cutoff > 0) {
      lp += alpha * (x - lp);
      x = lp;
    }
    let env = attack > 0 ? smoother(Math.min(1, t / attack)) : 1;
    if (t > dur - release) env *= clamp((dur - t) / release, 0, 1);
    if (tremolo > 0) {
      env *= 1 - tremolo + tremolo * (0.5 + 0.5 * Math.sin(2 * Math.PI * tremoloRate * t));
    }
    add(off + s, x * env * gain, gL, gR);
  }
}

function pad(start, dur, midis, gain, opts = {}) {
  const {
    attack = 0.6,
    release = 1.2,
    panSpread = 0.5,
    type = 'triangle',
    tremolo = 0,
    tremoloRate = 3,
  } = opts;
  const per = gain / (midis.length * 2.2);
  midis.forEach((midi, index) => {
    const pan = midis.length === 1 ? 0 : panSpread * ((index / (midis.length - 1)) * 2 - 1);
    for (let v = 0; v < 3; v += 1) {
      const det = 1 + (v - 1) * 0.0024;
      tone({
        start,
        dur,
        freq: mtof(midi) * det,
        type,
        gain: per,
        attack,
        release,
        pan,
        tremolo,
        tremoloRate,
      });
    }
  });
}

function bell(start, midi, gain, dur, pan = 0) {
  const f = mtof(midi);
  const parts = [
    [1, 1, 1.8],
    [2.01, 0.45, 2.6],
    [2.99, 0.22, 3.4],
    [4.21, 0.1, 4.2],
    [5.43, 0.05, 5],
  ];
  const len = Math.floor(dur * SR);
  const off = Math.round(start * SR);
  const [gL, gR] = gains(pan);
  for (let s = 0; s < len; s += 1) {
    const t = s / SR;
    let x = 0;
    for (let i = 0; i < parts.length; i += 1) {
      const [ratio, amp, decay] = parts[i];
      x += Math.sin(2 * Math.PI * f * ratio * t) * amp * Math.exp(-t * decay);
    }
    const atk = Math.min(1, t / 0.004);
    add(off + s, x * atk * gain, gL, gR);
  }
}

function pluck(start, midi, gain, dur = 0.32, pan = 0) {
  const f = mtof(midi);
  const off = Math.round(start * SR);
  const len = Math.floor(dur * SR);
  const [gL, gR] = gains(pan);
  for (let s = 0; s < len; s += 1) {
    const t = s / SR;
    const env = Math.exp(-t * 9) * Math.min(1, t / 0.003);
    const x =
      Math.sin(2 * Math.PI * f * t) +
      0.34 * Math.sin(4 * Math.PI * f * t) +
      0.12 * Math.sin(6 * Math.PI * f * t);
    add(off + s, x * env * gain, gL, gR);
  }
}

function bass(start, midi, gain, dur = 0.45, pan = 0) {
  const f = mtof(midi);
  const off = Math.round(start * SR);
  const len = Math.floor(dur * SR);
  const [gL, gR] = gains(pan);
  for (let s = 0; s < len; s += 1) {
    const t = s / SR;
    const env =
      Math.min(1, t / 0.006) *
      Math.exp(-t * 4.2) *
      clamp((dur - t) / 0.05, 0, 1);
    const x =
      Math.sin(2 * Math.PI * f * t) +
      0.28 * Math.sin(4 * Math.PI * f * t) +
      0.08 * Math.sin(6 * Math.PI * f * t);
    add(off + s, x * env * gain, gL, gR);
  }
}

function kick(start, gain = 0.16, hard = 1) {
  const off = Math.round(start * SR);
  const len = Math.floor(0.34 * SR);
  const [gL, gR] = gains(0);
  let ph = 0;
  for (let s = 0; s < len; s += 1) {
    const t = s / SR;
    const f = 46 + 120 * hard * Math.exp(-t * 30);
    ph += f / SR;
    ph -= Math.floor(ph);
    const env = Math.exp(-t * 8) * Math.min(1, t / 0.002);
    add(off + s, Math.sin(2 * Math.PI * ph) * env * gain, gL, gR);
  }
}

function taiko(start, gain = 0.15) {
  const off = Math.round(start * SR);
  const len = Math.floor(0.7 * SR);
  const [gL, gR] = gains(0);
  let ph = 0;
  let lp = 0;
  const alpha = 1 - Math.exp((-2 * Math.PI * 420) / SR);
  for (let s = 0; s < len; s += 1) {
    const t = s / SR;
    const f = 52 + 95 * Math.exp(-t * 12);
    ph += f / SR;
    ph -= Math.floor(ph);
    const raw = rand() * 2 - 1;
    lp += alpha * (raw - lp);
    const env = Math.exp(-t * 4.6) * Math.min(1, t / 0.003);
    add(off + s, (Math.sin(2 * Math.PI * ph) * 0.9 + lp * 0.5) * env * gain, gL, gR);
  }
}

function noiseBurst(start, dur, gain, opts = {}) {
  const { pan = 0, lp = 2000, hp = 0, decay = 8, attack = 0.002 } = opts;
  const off = Math.round(start * SR);
  const len = Math.floor(dur * SR);
  const [gL, gR] = gains(pan);
  let lpState = 0;
  let hpState = 0;
  const aLp = 1 - Math.exp((-2 * Math.PI * lp) / SR);
  const aHp = hp > 0 ? 1 - Math.exp((-2 * Math.PI * hp) / SR) : 0;
  for (let s = 0; s < len; s += 1) {
    const t = s / SR;
    const raw = rand() * 2 - 1;
    lpState += aLp * (raw - lpState);
    let x = lpState;
    if (hp > 0) {
      hpState += aHp * (x - hpState);
      x -= hpState;
    }
    const env =
      Math.min(1, t / attack) * Math.exp(-t * decay) * clamp((dur - t) / 0.03, 0, 1);
    add(off + s, x * env * gain, gL, gR);
  }
}

function whoosh(start, dur, gain, panFrom = 0, panTo = 0, f0 = 250, f1 = 5000) {
  const off = Math.round(start * SR);
  const len = Math.floor(dur * SR);
  let lp = 0;
  for (let s = 0; s < len; s += 1) {
    const t = s / SR;
    const p = t / dur;
    const pan = panFrom + (panTo - panFrom) * p;
    const [gL, gR] = gains(pan);
    const fc = f0 * Math.pow(f1 / f0, p);
    const alpha = 1 - Math.exp((-2 * Math.PI * fc) / SR);
    const raw = rand() * 2 - 1;
    lp += alpha * (raw - lp);
    const amp = Math.pow(Math.sin(Math.PI * p), 1.35);
    const x = (lp + raw * 0.12) * amp;
    add(off + s, x * gain, gL, gR);
  }
}

function riser(start, dur, gain, pan = 0) {
  whoosh(start, dur, gain * 0.9, pan, pan, 180, 7000);
  tone({
    start,
    dur,
    freq: 60,
    glideTo: 540,
    type: 'sine',
    gain: gain * 0.22,
    attack: dur * 0.85,
    release: 0.08,
    pan,
  });
}

function impact(start, gain = 0.3, pan = 0) {
  const off = Math.round(start * SR);
  const len = Math.floor(0.9 * SR);
  const [gL, gR] = gains(pan);
  let ph = 0;
  let lp = 0;
  const alpha = 1 - Math.exp((-2 * Math.PI * 1200) / SR);
  for (let s = 0; s < len; s += 1) {
    const t = s / SR;
    const f = 28 + 95 * Math.exp(-t * 14);
    ph += f / SR;
    ph -= Math.floor(ph);
    const raw = rand() * 2 - 1;
    lp += alpha * (raw - lp);
    const env = Math.min(1, t / 0.004) * Math.exp(-t * 3.8);
    const body = Math.sin(2 * Math.PI * ph) + lp * 0.55;
    add(off + s, body * env * gain, gL, gR);
  }
  noiseBurst(start, 0.22, gain * 0.5, { pan, lp: 2600, hp: 300, decay: 16 });
}

function clang(start, gain = 0.08, pan = 0, base = 196) {
  const ratios = [1, 2.76, 5.4, 8.93, 13.34];
  const amps = [1, 0.6, 0.42, 0.28, 0.16];
  const decays = [1.6, 2.6, 3.4, 4.4, 6];
  const len = Math.floor(1.15 * SR);
  const off = Math.round(start * SR);
  const [gL, gR] = gains(pan);
  for (let s = 0; s < len; s += 1) {
    const t = s / SR;
    let x = 0;
    for (let i = 0; i < ratios.length; i += 1) {
      x += Math.sin(2 * Math.PI * base * ratios[i] * t + ratios[i]) * amps[i] * Math.exp(-t * decays[i]);
    }
    x += (rand() * 2 - 1) * Math.exp(-t * 90) * 0.7;
    add(off + s, x * gain, gL, gR);
  }
}

function roar(start, dur, gain, pan = 0) {
  const off = Math.round(start * SR);
  const len = Math.floor(dur * SR);
  const [gL, gR] = gains(pan);
  let ph = 0;
  let lp = 0;
  const alpha = 1 - Math.exp((-2 * Math.PI * 550) / SR);
  for (let s = 0; s < len; s += 1) {
    const t = s / SR;
    const p = t / dur;
    const f = 78 - 28 * p + Math.sin(t * 19) * 2.5 + Math.sin(t * 6.3) * 3 + Math.sin(t * 41) * 1.2;
    ph += f / SR;
    ph -= Math.floor(ph);
    const saw = 2 * ph - 1;
    const raw = rand() * 2 - 1;
    lp += alpha * (raw - lp);
    const sub = Math.sin(2 * Math.PI * 38 * t);
    let x = saw * 0.8 + lp * 0.8 + sub * 0.35;
    x = Math.tanh(x * 2.4);
    const env =
      Math.min(1, t / 0.1) *
      Math.min(1, (dur - t) / 0.5) *
      (0.8 + 0.2 * Math.sin(t * 30));
    add(off + s, x * env * gain, gL, gR);
  }
}

function click(start, gain = 0.05, pan = 0, freq = 1900) {
  tone({ start, dur: 0.06, freq, type: 'sine', gain: gain * 0.55, attack: 0.001, release: 0.055, pan });
  noiseBurst(start, 0.02, gain * 0.45, { pan, lp: 9000, hp: 2000, decay: 150 });
}

function pop(start, gain = 0.04, pan = 0, freq = 420) {
  tone({
    start,
    dur: 0.12,
    freq,
    glideTo: freq * 0.55,
    type: 'sine',
    gain,
    attack: 0.002,
    release: 0.11,
    pan,
  });
  noiseBurst(start, 0.02, gain * 0.25, { pan, lp: 5000, hp: 800, decay: 120 });
}

function spring(start, gain, dir = 1, pan = 0) {
  const f0 = dir > 0 ? 160 : 680;
  const f1 = dir > 0 ? 700 : 150;
  tone({
    start,
    dur: 0.72,
    freq: f0,
    glideTo: f1,
    type: 'sine',
    gain,
    attack: 0.006,
    release: 0.45,
    pan,
    vibrato: 0.07,
    vibratoRate: 17,
  });
  noiseBurst(start, 0.18, gain * 0.15, { pan, lp: 3200, hp: 600, decay: 12 });
}

function chirp(start, pan) {
  const f = 1700 + rand() * 700;
  tone({
    start,
    dur: 0.09,
    freq: f,
    glideTo: f * 1.35,
    type: 'sine',
    gain: 0.012,
    attack: 0.004,
    release: 0.08,
    pan,
  });
}

function arp(start, notes, step, gain, dur = 0.22, spread = 0.6, octave = 12) {
  notes.forEach((midi, i) => {
    pluck(start + i * step, midi + octave, gain, dur, Math.sin(i * 1.7) * spread);
  });
}

/* ------------------------------------------------------------------ */
/* 1. FOREST — 0–10                                                    */
/* ------------------------------------------------------------------ */

tone({ start: 0.1, dur: 9.7, freq: 27.5, type: 'sine', gain: 0.05, attack: 1.6, release: 1.4 });
pad(0.3, 9.2, [45, 52, 59, 60, 64], 0.075, { attack: 2.4, release: 1.6, panSpread: 0.55 });
pad(0.6, 8.6, [76, 83], 0.016, { attack: 3, release: 2, panSpread: 0.8, tremolo: 0.3, tremoloRate: 0.6 });

bell(1.15, 76, 0.05, 3.2, -0.25);
bell(2.7, 72, 0.045, 3.0, 0.2);
bell(3.95, 69, 0.04, 2.8, -0.1);
bell(5.2, 71, 0.045, 2.8, 0.25);
bell(6.6, 76, 0.04, 2.6, -0.2);
bell(8.0, 72, 0.035, 2.4, 0.1);

chirp(2.1, -0.5);
chirp(2.35, -0.3);
chirp(3.35, 0.5);
chirp(4.7, -0.1);
chirp(6.1, 0.4);

for (const t of [5.85, 7.19, 8.52, 9.86]) {
  impact(t, 0.17);
  clang(t, 0.05, -0.15, 620);
  noiseBurst(t + 0.02, 0.22, 0.05, { pan: 0.2, lp: 3400, hp: 300, decay: 14 });
}

riser(8.55, 1.45, 0.1);
whoosh(9.45, 0.6, 0.18, -0.3, 0.3, 300, 5200);
impact(9.72, 0.1);

/* ------------------------------------------------------------------ */
/* 2. TUNNEL — 10–16                                                   */
/* ------------------------------------------------------------------ */

pad(10, 5.9, [33, 40, 45, 52], 0.08, { attack: 0.7, release: 1.2, panSpread: 0.4 });
for (const t of [10.4, 12.4, 14.4]) {
  noiseBurst(t, 1.3, 0.045, { pan: -0.2, lp: 700, hp: 80, decay: 1.4, attack: 0.5 });
}
for (const t of [10.6, 11.4, 12.2, 13.0]) {
  impact(t, 0.12);
  noiseBurst(t + 0.03, 0.3, 0.035, { pan: 0.25, lp: 2600, hp: 200, decay: 12 });
}
bell(13.2, 64, 0.03, 2.0, -0.3);
bell(14.2, 69, 0.03, 1.8, 0.3);

riser(14.1, 1.9, 0.13);
whoosh(15.15, 0.9, 0.2, -0.4, 0.3, 300, 5600);
bell(15.68, 75, 0.04, 2.0, -0.2);
bell(15.76, 79, 0.03, 1.9, 0.2);
bell(15.84, 83, 0.025, 1.8, 0);

/* ------------------------------------------------------------------ */
/* 3. WORKBENCH — 16–25                                                */
/* ------------------------------------------------------------------ */

const chords3 = [
  [48, 55, 59, 64],
  [45, 52, 57, 60],
  [41, 48, 52, 57],
  [43, 50, 55, 59],
  [48, 52, 55, 60],
];
const roots3 = [36, 33, 41, 43, 36];

chords3.forEach((chord, i) => {
  pad(16 + i * 2, 2.05, chord, 0.05, { attack: 0.25, release: 0.5, panSpread: 0.45 });
});
for (let i = 0; i < 18; i += 1) {
  const t = 16.5 + i * 0.5;
  if (t >= 25) break;
  const root = roots3[Math.min(4, Math.floor((t - 16) / 2))];
  bass(t, root + (i % 4 === 3 ? 12 : 0), 0.058, 0.4);
}
for (let i = 0; i < 34; i += 1) {
  const t = 16.25 + i * 0.25;
  if (t >= 24.7) break;
  const ci = Math.min(4, Math.floor((t - 16) / 2));
  const chord = chords3[ci];
  const note = chord[i % chord.length] + 12;
  pluck(t, note, 0.026, 0.2, Math.sin(i * 1.9) * 0.55);
}
for (let i = 0; i < 16; i += 1) {
  const t = 16.5 + i * 0.5;
  if (t > 24.6) break;
  kick(t, 0.12);
  if (i % 2 === 1) click(t + 0.25, 0.012, 0.3, 7000);
}
for (const t of [18.0, 20.0, 22.0, 24.0]) {
  noiseBurst(t, 0.18, 0.032, { pan: 0, lp: 4200, hp: 800, decay: 18 });
}

click(18.28, 0.085, 0.15, 2100);
click(21.46, 0.08, -0.1, 2400);
click(21.62, 0.04, 0.2, 1600);
for (let i = 0; i < 7; i += 1) click(19.0 + i * 0.12, 0.014, 0.35, 4200);

riser(24.3, 0.75, 0.11);
whoosh(24.5, 0.55, 0.14, 0.2, -0.2, 400, 6000);

/* ------------------------------------------------------------------ */
/* 4. COTTAGE — 25–40                                                  */
/* ------------------------------------------------------------------ */

const chords4 = [
  [41, 48, 53, 57],
  [36, 48, 52, 55],
  [43, 50, 55, 59],
  [45, 52, 57, 60],
];
const roots4 = [41, 36, 43, 45];
chords4.forEach((chord, i) => {
  pad(25 + i * 4, 4.05, chord, 0.055, { attack: 0.5, release: 0.9, panSpread: 0.5 });
});
for (let i = 0; i < 30; i += 1) {
  const t = 25.25 + i * 0.5;
  if (t >= 39.7) break;
  const ci = Math.min(3, Math.floor((t - 25) / 4));
  bass(t, roots4[ci] + (i % 8 === 7 ? 12 : 0), 0.052, 0.42);
}
for (let i = 0; i < 29; i += 1) {
  const t = 25.5 + i * 0.5;
  if (t > 39.5) break;
  kick(t, 0.13);
  if (i % 4 === 2) noiseBurst(t, 0.16, 0.04, { pan: 0.1, lp: 5000, hp: 900, decay: 20 });
  if (i % 2 === 1) noiseBurst(t + 0.25, 0.05, 0.014, { pan: -0.3, lp: 9000, hp: 2500, decay: 40 });
}
for (let i = 0; i < 22; i += 1) {
  const t = 27.4 + i * 0.37;
  if (t > 35.2) break;
  pop(t, 0.028, Math.sin(i * 2.3) * 0.6, 300 + rand() * 240);
}
bell(26.4, 77, 0.035, 2.8, -0.2);
bell(30.4, 79, 0.033, 2.8, 0.25);
bell(34.4, 74, 0.03, 2.6, -0.15);
bell(38.0, 81, 0.03, 2.4, 0.2);

riser(37.4, 2.6, 0.12);
for (let i = 0; i < 12; i += 1) {
  noiseBurst(38.5 + i * 0.125, 0.09, 0.016 + i * 0.002, { pan: 0, lp: 7000, hp: 1500, decay: 30 });
}
whoosh(39.15, 0.85, 0.18, -0.2, 0.2, 350, 6200);

/* ------------------------------------------------------------------ */
/* 5. MODEL — 40–50                                                    */
/* ------------------------------------------------------------------ */

const chords5 = [
  [41, 48, 53, 57],
  [36, 48, 52, 55],
  [43, 50, 55, 59],
  [45, 52, 57, 60],
  [41, 48, 53, 57],
];
const roots5 = [41, 36, 43, 45, 41];
chords5.forEach((chord, i) => {
  pad(40 + i * 2, 2.05, chord, 0.048, { attack: 0.2, release: 0.45, panSpread: 0.45 });
});
for (let i = 0; i < 19; i += 1) {
  const t = 40.5 + i * 0.5;
  if (t > 49.5) break;
  kick(t, 0.13);
  if (i % 2 === 1) noiseBurst(t, 0.14, 0.035, { pan: 0, lp: 5200, hp: 1000, decay: 22 });
}
for (let i = 0; i < 20; i += 1) {
  const t = 40.25 + i * 0.5;
  if (t > 49.6) break;
  const ci = Math.min(4, Math.floor((t - 40) / 2));
  bass(t, roots5[ci] + (i % 4 === 3 ? 12 : 0), 0.05, 0.4);
}
for (let i = 0; i < 38; i += 1) {
  const t = 40.25 + i * 0.25;
  if (t > 49.6) break;
  const ci = Math.min(4, Math.floor((t - 40) / 2));
  const chord = chords5[ci];
  pluck(t, chord[i % chord.length] + 12, 0.03, 0.18, Math.sin(i * 1.6) * 0.6);
}

// arm stretch: zing out, boing back
bell(43.05, 84, 0.022, 0.8, -0.3);
bell(43.08, 85, 0.018, 0.8, 0.3);
spring(43.12, 0.1, 1, -0.2);
spring(44.55, 0.08, -1, 0.2);
for (let i = 0; i < 6; i += 1) {
  noiseBurst(44.4 + i * 0.09, 0.05, 0.022, { pan: 0.15, lp: 4200, hp: 500, decay: 45 });
}
pop(45.45, 0.05, -0.25, 190);
impact(48.55, 0.1);
bell(48.55, 84, 0.035, 2.6, 0);
bell(48.62, 88, 0.026, 2.4, -0.2);
bell(48.7, 91, 0.02, 2.2, 0.2);
whoosh(49.2, 0.8, 0.16, 0.2, -0.2, 400, 6400);

/* ------------------------------------------------------------------ */
/* 6. MONTAGE — 50–58                                                  */
/* ------------------------------------------------------------------ */

const chords6 = [
  [45, 52, 57, 60],
  [41, 48, 53, 57],
  [36, 48, 52, 55],
  [43, 50, 55, 59],
];
const roots6 = [45, 41, 36, 43];
chords6.forEach((chord, i) => {
  pad(50 + i * 2, 2.02, chord, 0.05, { attack: 0.06, release: 0.3, panSpread: 0.5 });
});
for (let i = 0; i < 16; i += 1) {
  const t = 50 + i * 0.5;
  kick(t, 0.17);
  noiseBurst(t + 0.25, 0.12, 0.026, { pan: 0.2, lp: 8000, hp: 2200, decay: 30 });
  const ci = Math.min(3, Math.floor((t - 50) / 2));
  bass(t + 0.25, roots6[ci] + (i % 4 === 3 ? 12 : 0), 0.06, 0.22);
}
for (let i = 0; i < 8; i += 1) {
  const t = 51 + i * 2;
  noiseBurst(t, 0.16, 0.05, { pan: 0, lp: 5200, hp: 900, decay: 20 });
}
for (let i = 0; i < 32; i += 1) {
  const t = 50 + i * 0.25;
  if (t > 57.8) break;
  const ci = Math.min(3, Math.floor((t - 50) / 2));
  const chord = chords6[ci];
  pluck(t, chord[(i * 3) % chord.length] + 12, 0.02, 0.15, ((i % 2) - 0.5) * 1.2);
}
for (const [i, t] of [50, 52, 54, 56].entries()) {
  whoosh(t, 0.55, 0.16, i % 2 === 0 ? -0.7 : 0.7, i % 2 === 0 ? 0.4 : -0.4, 300, 6500);
  impact(t, 0.1);
}
bell(53.02, 84, 0.06, 2.4, 0.1);
click(55.22, 0.07, 0.15, 2500);
bell(57.38, 81, 0.035, 1.8, -0.1);
pop(57.42, 0.04, 0.1, 600);

riser(56.2, 1.8, 0.17);
for (let i = 0; i < 14; i += 1) {
  noiseBurst(56.45 + i * 0.11, 0.08, 0.02 + i * 0.0015, { pan: 0, lp: 7500, hp: 1600, decay: 32 });
}
impact(58.0, 0.16);

/* ------------------------------------------------------------------ */
/* 7. DRAGON — 58–87                                                   */
/* ------------------------------------------------------------------ */

pad(58, 7.4, [38, 45, 50, 53], 0.075, { attack: 0.5, release: 0.8, panSpread: 0.5 });
tone({ start: 58, dur: 7.3, freq: 27, type: 'sine', gain: 0.05, attack: 0.8, release: 1.0 });
taiko(58.0, 0.26);
taiko(60.0, 0.18);
taiko(62.0, 0.2);
taiko(64.0, 0.22);

const chargeTicks = [
  60, 60.5, 61, 61.5, 62, 62.4, 62.8, 63.2, 63.6, 64, 64.25, 64.5, 64.75, 65, 65.15, 65.28,
];
chargeTicks.forEach((t, i) => {
  click(t, 0.012 + (i / chargeTicks.length) * 0.035, Math.sin(i * 2.2) * 0.5, 900 + i * 45);
});
riser(61.8, 3.5, 0.16);

// pod burst
impact(65.3, 0.46);
clang(65.34, 0.09, 0.1, 140);
roar(65.42, 1.55, 0.24, 0.05);
for (let i = 0; i < 16; i += 1) {
  bell(65.36 + rand() * 0.9, 88 + Math.floor(rand() * 16), 0.012, 1.4, rand() * 2 - 1);
}
tone({ start: 65.35, dur: 2.2, freq: 64, glideTo: 24, type: 'sine', gain: 0.14, attack: 0.01, release: 1.4 });

// wings and roars on the way to the ceiling
for (const [i, t] of [66.3, 67.6, 68.9, 70.05].entries()) {
  whoosh(t, 0.65, 0.1, i % 2 === 0 ? -0.85 : 0.85, i % 2 === 0 ? 0.5 : -0.5, 180, 3400);
}
roar(67.8, 1.2, 0.11, 0.4);
roar(69.4, 0.95, 0.09, -0.35);
pad(65.4, 5.1, [38, 45, 50, 53, 57], 0.05, { attack: 0.3, release: 0.6, panSpread: 0.6 });

// ceiling breach
impact(70.55, 0.44);
noiseBurst(70.5, 0.9, 0.22, { pan: 0.1, lp: 3200, hp: 200, decay: 4.5 });
whoosh(70.3, 0.9, 0.24, 0.25, -0.7, 220, 4200);
for (let i = 0; i < 14; i += 1) {
  const t = 70.58 + i * 0.07 + rand() * 0.05;
  pop(t, 0.02, rand() * 2 - 1, 250 + rand() * 500);
}
roar(70.75, 1.6, 0.19, 0.1);

// flight around the hall
pad(70.6, 6.4, [38, 45, 50, 53, 57], 0.055, { attack: 0.4, release: 0.8, panSpread: 0.55 });
for (const [i, t] of [71.9, 73.3, 74.7, 76.1].entries()) {
  whoosh(t, 0.75, 0.11, i % 2 === 0 ? -0.8 : 0.8, i % 2 === 0 ? 0.6 : -0.6, 200, 3800);
  if (i % 2 === 0) taiko(t + 0.1, 0.11);
}
roar(75.1, 1.25, 0.14, -0.5);
roar(76.7, 1.0, 0.1, 0.55);

// disaster realization
pad(77, 6.2, [34, 41, 46, 50, 53], 0.06, { attack: 0.6, release: 1.0, panSpread: 0.5 });
tone({ start: 77, dur: 6, freq: 29, type: 'sine', gain: 0.045, attack: 0.6, release: 1.2 });
for (let i = 0; i < 5; i += 1) {
  const t = 77.5 + i * 1.2;
  kick(t, 0.1);
  kick(t + 0.22, 0.07);
}
for (let i = 0; i < 34; i += 1) {
  const t = 78 + i * 0.125;
  if (t > 82.2) break;
  click(t, 0.009, -0.5, 3200);
}
impact(78.5, 0.1);
impact(81.0, 0.11);
impact(83.0, 0.13);
roar(80.0, 1.1, 0.07, -0.6);

// decision + launch into forge
riser(84.0, 3.0, 0.2);
for (let i = 0; i < 20; i += 1) {
  noiseBurst(84.5 + i * 0.12, 0.09, 0.018 + i * 0.0012, { pan: 0, lp: 7800, hp: 1600, decay: 34 });
}
taiko(84.0, 0.15);
taiko(85.4, 0.17);
taiko(86.4, 0.2);
whoosh(86.1, 0.95, 0.22, 0.3, -0.2, 300, 7200);
impact(87.0, 0.18);

/* ------------------------------------------------------------------ */
/* 8. FORGE — 87–97                                                    */
/* ------------------------------------------------------------------ */

const chords8 = [
  { t: 87.0, d: 2.0, notes: [38, 50, 53, 57] },
  { t: 89.0, d: 2.0, notes: [34, 46, 50, 53] },
  { t: 91.0, d: 2.0, notes: [41, 48, 53, 57] },
  { t: 93.0, d: 2.0, notes: [36, 48, 52, 55] },
  { t: 95.0, d: 1.5, notes: [38, 50, 53, 57] },
  { t: 96.5, d: 0.5, notes: [33, 45, 52, 57] },
];
chords8.forEach(({ t, d, notes }) => {
  pad(t, d + 0.05, notes, 0.058, { attack: 0.25, release: 0.55, panSpread: 0.5 });
});
for (let i = 0; i < 19; i += 1) {
  const t = 87.5 + i * 0.5;
  if (t > 96.4) break;
  kick(t, 0.15);
  if (i % 2 === 1) taiko(t, 0.07);
}
for (let i = 0; i < 19; i += 1) {
  const t = 87.25 + i * 0.5;
  if (t > 96.4) break;
  const ci = Math.min(5, Math.floor((t - 87) / 2));
  const root = chords8[ci].notes[0];
  bass(t, root + (i % 4 === 3 ? 12 : 0), 0.055, 0.4);
}

const hammerTimes = [88.45, 89.08, 89.7, 90.32, 91.62];
hammerTimes.forEach((t, i) => {
  clang(t, i === hammerTimes.length - 1 ? 0.16 : 0.11, -0.1 + (i % 2) * 0.2, 196 + i * 12);
  noiseBurst(t, 0.18, 0.06, { pan: 0, lp: 5000, hp: 500, decay: 14 });
  for (let k = 0; k < 4; k += 1) {
    bell(t + 0.02 + rand() * 0.18, 92 + Math.floor(rand() * 10), 0.008, 0.8, rand() * 2 - 1);
  }
});
for (const t of [88.0, 89.3, 90.0, 90.8]) {
  impact(t, 0.07);
  clang(t + 0.01, 0.04, 0.2, 300);
}

whoosh(91.45, 0.65, 0.16, 0, 0.2, 400, 5200);
impact(92.0, 0.15);
bell(92.3, 74, 0.04, 2.6, -0.3);
bell(92.8, 77, 0.038, 2.6, 0.2);
bell(93.3, 81, 0.035, 2.4, 0);
bell(93.9, 86, 0.028, 2.2, -0.2);
whoosh(94.3, 0.85, 0.16, 0.2, -0.2, 350, 6200);

riser(94.6, 2.4, 0.17);
for (let i = 0; i < 12; i += 1) {
  kick(94.5 + i * 0.25, 0.1);
}
impact(97.0, 0.2);

/* ------------------------------------------------------------------ */
/* 9. BUILD / EXIT — 97–104                                            */
/* ------------------------------------------------------------------ */

const chords9 = [
  { t: 97.0, notes: [36, 48, 51, 55], root: 36 },
  { t: 99.0, notes: [32, 44, 48, 51], root: 32 },
  { t: 101.0, notes: [39, 51, 55, 58], root: 39 },
  { t: 103.0, notes: [34, 46, 50, 53], root: 34 },
];
chords9.forEach(({ t, notes }) => {
  pad(t, 2.02, notes, 0.046, { attack: 0.06, release: 0.28, panSpread: 0.5 });
});
for (let i = 0; i < 28; i += 1) {
  const t = 97 + i * 0.25;
  if (t > 103.6) break;
  const ci = Math.min(3, Math.floor((t - 97) / 2));
  const chord = chords9[ci].notes;
  pluck(t, chord[(i * 3) % chord.length] + 12, 0.024, 0.13, ((i % 2) - 0.5) * 1.3);
  if (i % 2 === 0) kick(t, 0.13);
  if (i % 2 === 1) noiseBurst(t, 0.06, 0.012, { pan: 0.2, lp: 9500, hp: 3000, decay: 40 });
  bass(t, chords9[ci].root + (i % 4 === 3 ? 12 : 0), 0.045, 0.24);
}
for (const t of [98.0, 100.0, 102.0]) {
  noiseBurst(t, 0.15, 0.035, { pan: 0, lp: 5200, hp: 900, decay: 22 });
}

for (let i = 0; i < 8; i += 1) click(97.3 + i * 0.22, 0.018, 0.25, 3000 + i * 150);
click(99.5, 0.06, -0.1, 2600);
impact(99.5, 0.14);
spring(100.0, 0.1, 1, 0);
whoosh(99.95, 0.7, 0.18, 0, 0.3, 300, 5800);
for (let i = 0; i < 11; i += 1) {
  const t = 100.35 + i * 0.27;
  if (t > 103.2) break;
  noiseBurst(t, 0.09, 0.045, { pan: (i % 2 ? 1 : -1) * 0.35, lp: 1400, hp: 150, decay: 28 });
  kick(t, 0.045);
}
riser(102.2, 1.35, 0.17);
for (let i = 0; i < 10; i += 1) {
  kick(102.5 + i * 0.12, 0.06);
}
impact(103.45, 0.2);
for (let i = 0; i < 12; i += 1) {
  bell(103.42 + rand() * 0.55, 84 + Math.floor(rand() * 15), 0.015, 1.6, rand() * 2 - 1);
}
tone({ start: 103.5, dur: 1.6, freq: 70, glideTo: 26, type: 'sine', gain: 0.11, attack: 0.01, release: 1.0 });

/* ------------------------------------------------------------------ */
/* 10. NIGHT CLASH — 104–111                                           */
/* ------------------------------------------------------------------ */

pad(104, 4.1, [38, 45, 50, 53, 57], 0.07, { attack: 0.6, release: 0.9, panSpread: 0.55 });
tone({ start: 104, dur: 4.2, freq: 27, type: 'sine', gain: 0.05, attack: 0.5, release: 0.8 });
for (let i = 0; i < 4; i += 1) {
  const t = 104.5 + i * 0.8;
  kick(t, 0.1);
  kick(t + 0.2, 0.07);
}
whoosh(104.6, 0.8, 0.11, -0.8, 0.5, 200, 3600);
roar(105.35, 1.4, 0.16, -0.4);
whoosh(105.9, 0.7, 0.1, 0.8, -0.4, 220, 3800);
roar(106.55, 1.25, 0.13, 0.4);
riser(106.3, 1.85, 0.2);

// clash at 108.1
impact(108.1, 0.55);
clang(108.12, 0.2, 0, 210);
noiseBurst(108.1, 0.6, 0.2, { pan: 0, lp: 3800, hp: 250, decay: 7 });
tone({ start: 108.1, dur: 2.4, freq: 55, glideTo: 24, type: 'sine', gain: 0.2, attack: 0.004, release: 1.5 });
for (let i = 0; i < 18; i += 1) {
  bell(108.12 + rand() * 0.7, 88 + Math.floor(rand() * 15), 0.012, 1.8, rand() * 2 - 1);
}
whoosh(108.3, 0.9, 0.16, 0.3, -0.8, 300, 4600);

// heroic answer
const nightChords = [
  { t: 108.55, notes: [38, 50, 53, 57] },
  { t: 109.25, notes: [34, 46, 50, 53] },
  { t: 109.95, notes: [41, 48, 53, 57] },
  { t: 110.55, notes: [36, 48, 52, 55] },
];
nightChords.forEach(({ t, notes }) => {
  pad(t, 0.8, notes, 0.075, { attack: 0.08, release: 0.4, panSpread: 0.55 });
  taiko(t, 0.15);
  bass(t, notes[0] - 12, 0.07, 0.55);
});
roar(109.5, 1.15, 0.08, -0.55);
riser(110.15, 0.95, 0.15);
bell(110.55, 81, 0.03, 2.4, 0.2);
impact(111.0, 0.16);

/* ------------------------------------------------------------------ */
/* 11. END CARD — 111–117                                              */
/* ------------------------------------------------------------------ */

pad(111.05, 5.7, [36, 48, 52, 55, 60, 64, 67], 0.082, {
  attack: 1.2,
  release: 1.6,
  panSpread: 0.65,
});
tone({ start: 111.1, dur: 5.2, freq: 32.7, type: 'sine', gain: 0.06, attack: 0.8, release: 1.4 });
const endBells = [72, 76, 79, 84];
endBells.forEach((midi, i) => {
  bell(111.28 + i * 0.3, midi, 0.038, 4.2, i % 2 === 0 ? -0.3 : 0.3);
});
for (let i = 0; i < 15; i += 1) {
  const t = 111.2 + i * 0.11;
  if (t > 112.9) break;
  pop(t, 0.008, (i % 2 ? 1 : -1) * 0.5, 340 + rand() * 300);
}
const shimmer = [84, 88, 91, 96];
shimmer.forEach((midi, i) => {
  bell(114.3 + i * 0.22, midi, 0.021, 2.4, i % 2 === 0 ? -0.4 : 0.4);
});
pad(114.4, 1.6, [41, 53, 57, 60, 65], 0.028, { attack: 0.5, release: 0.8, panSpread: 0.7 });
bell(116.0, 79, 0.026, 3.2, 0);
bell(116.12, 84, 0.018, 3.0, 0.25);

/* ------------------------------------------------------------------ */
/* 12. POST-CREDITS — 117–120                                          */
/* ------------------------------------------------------------------ */

pad(117.0, 2.95, [38, 45, 50, 52, 57], 0.045, {
  attack: 0.7,
  release: 0.7,
  panSpread: 0.55,
  tremolo: 0.2,
  tremoloRate: 0.8,
});
tone({ start: 117.0, dur: 2.8, freq: 27.5, type: 'sine', gain: 0.05, attack: 0.5, release: 0.7 });
whoosh(117.62, 0.42, 0.09, 0, 0, 500, 2800);
bell(118.0, 96, 0.026, 1.8, 0.15);
pop(118.02, 0.05, 0, 240);
impact(118.08, 0.07);
kick(118.62, 0.05);
kick(119.05, 0.045);
bell(119.1, 34, 0.03, 1.4, -0.3);
bell(119.12, 35, 0.026, 1.4, 0.3);
whoosh(119.2, 0.6, 0.08, 0.2, -0.2, 600, 2400);
tone({ start: 119.3, dur: 0.65, freq: 48, glideTo: 22, type: 'sine', gain: 0.07, attack: 0.01, release: 0.6 });

/* ------------------------------------------------------------------ */
/* reverb + master                                                     */
/* ------------------------------------------------------------------ */

const wetL = new Float32Array(N);
const wetR = new Float32Array(N);
const taps = [
  [0.083, 0.26, 0],
  [0.127, 0.2, 0.011],
  [0.181, 0.15, -0.013],
  [0.251, 0.11, 0.009],
  [0.337, 0.075, -0.007],
];
for (const [delay, gain, offset] of taps) {
  const d = Math.round(delay * SR);
  const dR = Math.round((delay + offset) * SR);
  for (let i = 0; i < N; i += 1) {
    const jL = i - d;
    const jR = i - dR;
    if (jL >= 0) wetL[i] += L[jL] * gain;
    if (jR >= 0) wetR[i] += R[jR] * gain;
  }
}

let peak = 0;
const out = new Float32Array(N * 2);
for (let i = 0; i < N; i += 1) {
  const t = i / SR;
  const fade = Math.min(1, t / 0.3) * clamp((DURATION - t) / 0.5, 0, 1);
  let l = (L[i] + wetL[i] * 0.42) * fade;
  let r = (R[i] + wetR[i] * 0.42) * fade;
  l = Math.tanh(l * 2.0);
  r = Math.tanh(r * 2.0);
  out[i * 2] = l;
  out[i * 2 + 1] = r;
  peak = Math.max(peak, Math.abs(l), Math.abs(r));
}
const normalize = peak > 0.001 ? 0.94 / peak : 1;

const wav = Buffer.alloc(44 + N * 4);
wav.write('RIFF', 0);
wav.writeUInt32LE(36 + N * 4, 4);
wav.write('WAVE', 8);
wav.write('fmt ', 12);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(2, 22);
wav.writeUInt32LE(SR, 24);
wav.writeUInt32LE(SR * 4, 28);
wav.writeUInt16LE(4, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(N * 4, 40);
let offset = 44;
for (let i = 0; i < N * 2; i += 1) {
  const v = clamp(out[i] * normalize, -1, 1);
  wav.writeInt16LE(Math.round(v * 32767), offset);
  offset += 2;
}

const outPath = path.join(process.cwd(), 'public', 'audio', 'score.wav');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, wav);

const reportSections = [
  ['forest', 0, 10],
  ['tunnel', 10, 16],
  ['workbench', 16, 25],
  ['cottage', 25, 40],
  ['model', 40, 50],
  ['montage', 50, 58],
  ['dragon', 58, 87],
  ['forge', 87, 97],
  ['build', 97, 104],
  ['night', 104, 111],
  ['end', 111, 117],
  ['post', 117, 120],
];
const lines = reportSections.map(([name, a, b]) => {
  let sum = 0;
  let count = 0;
  let localPeak = 0;
  for (let i = Math.round(a * SR); i < Math.round(b * SR); i += 1) {
    const l = out[i * 2] * normalize;
    const r = out[i * 2 + 1] * normalize;
    sum += l * l + r * r;
    count += 2;
    localPeak = Math.max(localPeak, Math.abs(l), Math.abs(r));
  }
  const rms = Math.sqrt(sum / count);
  return `${name.padEnd(10)} rms ${rms.toFixed(3)}  peak ${localPeak.toFixed(2)}`;
});

console.log(`wrote ${outPath}`);
console.log(`duration ${(N / SR).toFixed(2)}s  size ${(wav.length / 1024 / 1024).toFixed(1)} MB  normalize ${normalize.toFixed(2)}`);
console.log(lines.join('\n'));
