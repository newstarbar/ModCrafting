// 通用数学 / 缓动 / 随机 / 噪声与电影级视觉色板。全部为无状态纯函数，支持任意乱序并行渲染。

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const sat = (x) => clamp(x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const invlerp = (a, b, x) => sat((x - a) / (b - a));
export const remap = (x, a, b, c, d) => lerp(c, d, invlerp(a, b, x));
export const fract = (x) => x - Math.floor(x);
export const TAU = Math.PI * 2;

export const smooth = (x) => { x = sat(x); return x * x * (3 - 2 * x); };
export const smoother = (x) => { x = sat(x); return x * x * x * (x * (x * 6 - 15) + 10); };
export const eout = (x, p = 3) => 1 - Math.pow(1 - sat(x), p);
export const ein = (x, p = 3) => Math.pow(sat(x), p);
export const eio = (x, p = 3) => { x = sat(x); return x < 0.5 ? 0.5 * Math.pow(2 * x, p) : 1 - 0.5 * Math.pow(2 * (1 - x), p); };
export const expoOut = (x) => { x = sat(x); return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x); };
export const expoIn = (x) => { x = sat(x); return x <= 0 ? 0 : Math.pow(2, 10 * x - 10); };
export const backOut = (x, s = 1.70158) => { x = sat(x) - 1; return 1 + x * x * ((s + 1) * x + s); };
export const elasticOut = (x, k = 10, d = 6) => { x = sat(x); return x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.exp(-k * x) * Math.cos(x * d * Math.PI); };
export const hump = (x, a, b, c, d) => Math.min(smooth(invlerp(a, b, x)), 1 - smooth(invlerp(c, d, x)));
export const prog = (t, t0, dur) => sat((t - t0) / dur);
export const decay = (p, k = 8) => (p >= 0 ? Math.exp(-p * k) : 0);

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hash1 = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453123);
export const hash2 = (x, y) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123);

export function noise1(x) {
  const i = Math.floor(x), f = x - i;
  const u = f * f * (3 - 2 * f);
  return lerp(hash1(i), hash1(i + 1), u);
}
export function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}
export function fbm2(x, y, oct = 4) {
  let s = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise2(x, y); n += a; x = x * 2.03 + 17.3; y = y * 2.03 + 9.1; a *= 0.5; }
  return s / n;
}
export function shake(t, seed = 0) {
  return (noise1(t * 31 + seed * 13.7) - 0.5) * 1.2 + (noise1(t * 57 + seed * 7.1) - 0.5) * 0.7 + (noise1(t * 13 + seed * 3.3) - 0.5) * 0.5;
}

export const hex = (h) => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const rgb = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
export const mixHex = (a, b, t) => { const A = hex(a), Bc = hex(b); return rgb(lerp(A[0], Bc[0], t), lerp(A[1], Bc[1], t), lerp(A[2], Bc[2], t)); };
export const rgba = (h, a) => { const c = hex(h); return rgb(c[0], c[1], c[2], a); };

// v14 字体体系：厚重锐利思源黑体 900 + Unbounded 900（附带系统粗黑兜底，防止任意生僻汉字漏字形）
export const FONT = {
  display: 'MCSans, "Microsoft YaHei", "PingFang SC", sans-serif',
  sans: 'MCSans, "Microsoft YaHei", "PingFang SC", sans-serif',
  wide: 'MCWide, MCSans, "Microsoft YaHei", sans-serif',
  mono: 'MCMono, Consolas, monospace',
  pixel: 'MCPixel, MCSans, sans-serif',
};

export const PAL = {
  void: '#070b14',
  ink: '#f5f8ff',
  dim: '#96a3b8',
  green: '#5ce68a',
  mint: '#9df0b3',
  deep: '#2b6e4e',
  blue: '#7cc4ff',
  azure: '#4b86ff',
  ice: '#d6ecff',
  gold: '#ffd25a',
  amber: '#ff9d3b',
  warm: '#fff4d6',
  red: '#ff5266',
  magenta: '#d966ff',
  teal: '#183e47',
};
