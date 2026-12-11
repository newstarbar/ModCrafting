export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const clamp01 = (value: number) => clamp(value, 0, 1);
export const lerp = (from: number, to: number, t: number) => from + (to - from) * t;
export const invLerp = (from: number, to: number, value: number) =>
  from === to ? 0 : clamp01((value - from) / (to - from));

export const smoothstep = (t: number) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};

export const easeInCubic = (t: number) => {
  const x = clamp01(t);
  return x * x * x;
};

export const easeOutCubic = (t: number) => {
  const x = 1 - clamp01(t);
  return 1 - x * x * x;
};

export const easeInOutCubic = (t: number) => {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

export const easeOutBack = (t: number, overshoot = 1.70158) => {
  const x = clamp01(t) - 1;
  return 1 + (overshoot + 1) * x * x * x + overshoot * x * x;
};

export const easeOutElastic = (t: number) => {
  const x = clamp01(t);
  if (x === 0 || x === 1) return x;
  return Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
};

/** Piecewise keyframes with per-segment easing. */
export const kf = (
  t: number,
  keys: ReadonlyArray<readonly [number, number]>,
  easing: (value: number) => number = smoothstep
): number => {
  if (keys.length === 0) return 0;
  if (t <= keys[0][0]) return keys[0][1];
  for (let index = 1; index < keys.length; index += 1) {
    const [t1, v1] = keys[index];
    const [t0, v0] = keys[index - 1];
    if (t <= t1) {
      const p = t1 === t0 ? 1 : (t - t0) / (t1 - t0);
      return lerp(v0, v1, easing(p));
    }
  }
  return keys[keys.length - 1][1];
};

/** 0→1 over [start, end]. */
export const seg = (t: number, start: number, end: number, easing: (value: number) => number = smoothstep) =>
  easing(clamp01((t - start) / Math.max(0.0001, end - start)));

export const wave = (t: number, frequency = 1, phase = 0, amplitude = 1) =>
  Math.sin(t * frequency * Math.PI * 2 + phase) * amplitude;

export const pulse = (t: number, frequency = 1, phase = 0) => 0.5 + 0.5 * Math.sin(t * frequency * Math.PI * 2 + phase);

/** Deterministic PRNG: mulberry32. */
export const seeded = (seed: number) => {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};

/** Smooth deterministic 1D value noise in [0,1]. */
export const noise1 = (t: number, seed = 0) => {
  const index = Math.floor(t);
  const fraction = t - index;
  const a = seeded(seed + index * 9187)();
  const b = seeded(seed + (index + 1) * 9187)();
  return lerp(a, b, smoothstep(fraction));
};

export const range = (count: number, start = 0, step = 1) =>
  Array.from({ length: count }, (_, index) => start + index * step);

export const pick = <T,>(items: readonly T[], random: () => number): T =>
  items[Math.min(items.length - 1, Math.floor(random() * items.length))];
