// ModCrafting 概念宣传片 v13（44.000s 16:9 电影标杆精修版）—— 画面与配乐共用的唯一时间表。
// 严格锁死 Split_Second_Torque.mp3：120.000 BPM × 22 小节 = 88 拍 = 44.000 s = 2640 帧 @ 60fps。
// v13 极速开场（S0 仅 2.0s 瞬间抓人）→ 第一人称转第三人称重力俯冲重锤 → 零穿模龙甲 → 实景三生态版本群岛 → 无滑步真物理末影龙决战！

export const BPM = 120;
export const BP = 60 / BPM; // 一拍 0.500 s
export const BAR = BP * 4;  // 一小节 2.000 s
export const FPS = 60;
export const TOTAL_BEATS = 88;
export const DURATION = TOTAL_BEATS * BP; // 44.000 s
export const TOTAL_FRAMES = Math.round(DURATION * FPS); // 2640

export const B = (n) => n * BP;
export const beats = (t) => t / BP;

export function accelRange(b0, b1, n, p = 2.0, m = 0.28) {
  if (n <= 1) return [b0];
  const out = [];
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const w = m * u + (1 - m) * (1 - Math.pow(1 - u, p));
    out.push(+(b0 + (b1 - b0) * w).toFixed(4));
  }
  return out;
}

export const SECTIONS = [
  { id: 'spark',   name: 'SPARK',   cn: '极速开场', from: 0,  to: 4  }, // 0.0–2.0s  黄金2秒破幕入场！
  { id: 'strike',  name: 'STRIKE',  cn: '风弹重锤', from: 4,  to: 20 }, // 2.0–10.0s 1st→3rd人称重力俯冲砸出世界
  { id: 'forge',   name: 'FORGE',   cn: '工坊锻造', from: 20, to: 44 }, // 10.0–22.0s Drop #1 四连零重复演化
  { id: 'matrix',  name: 'MATRIX',  cn: '多版本',   from: 44, to: 56 }, // 22.0–28.0s Drop #2 真实三生态群岛飞跃
  { id: 'truth',   name: 'TRUTH',   cn: '实机决战', from: 56, to: 72 }, // 28.0–36.0s 满月森林 × 真实飞行末影龙 × PASS
  { id: 'finale',  name: 'FINALE',  cn: '宿主定版', from: 72, to: 88 }, // 36.0–44.0s 26+ AI 宿主 → 一锤定版
];

export const sectionAt = (beat) => SECTIONS.find((s) => beat >= s.from && beat < s.to) || SECTIONS[SECTIONS.length - 1];

export const PROMPT_TEXT = '帮我造星辉重锤、龙裔工坊和末影龙！';
export const VERSIONS = ['1.20.1', '1.20.4', '1.20.6', '1.21.1', '1.21.4', '1.21.5', '1.21.8', '1.21.11', '26.1', '26.3'];
export const LOADERS = ['Fabric', 'NeoForge', 'Forge'];
export const FLAGSHIP_HOSTS = ['Claude Code', 'Cursor', 'Codex', 'Gemini CLI'];
export const REPO_URL = 'github.com/newstarbar/ModCrafting';
export const TAGLINE = '一句话，造一个世界';

// ───────────────────────── 精确 88 拍事件表（全部与原曲鼓点毫秒对齐） ─────────────────────────
export const EV = {
  // S0 SPARK（0–4 拍，0.0–2.0s：极速黄金 2 秒钩子！）
  type: accelRange(0.08, 2.35, [...PROMPT_TEXT].length, 1.7, 0.35),
  send: 2.65,      // 1.325s 极速回车！
  crack: 2.90,     // 1.45s 瞬间撕裂暗幕直冲 S1 晴空！

  // S1 STRIKE（4–20 拍，2.0–10.0s：第一人称重力俯冲 → 砸地风弹弹起 → 丝滑切第三人称终极暴扣！）
  slam1: 8.0,      // 4.0s 第一人称重力俯冲首砸！
  apex: 11.0,      // 5.5s 弹射至最高点滞空悬停（此时已完全切至第三人称全景！）
  slam2: 14.0,     // 7.0s 真重力加速度终极第二砸，绿意森林爆发！
  dive: 16.5,      // 8.25–10.0s 镜头俯冲切入 S2 暖金工坊

  // S2 FORGE（20–44 拍，10.0–22.0s，Drop #1：4 × 6 拍）
  forgeSegs: [20, 26, 32, 38], // 画贴图 / 配配方 / 建工坊 / 锻龙甲
  armorHits: [38.5, 39.5, 40.5, 41.5, 42.5], // 靴 / 腿 / 胸 / 盔 / 拔剑展锋

  // S3 MULTI-VERSION REALMS（44–56 拍，22.0–28.0s，Drop #2 前半：3 座真实 MC 生态群岛）
  realms: [44, 48, 52],
  matrixPeak: 54.0,

  // S4 TRUTH & DRAGON（56–72 拍，28.0–36.0s，无滑步史蒂夫 × 真空气动力学飞行末影龙 × 34.0s Final Drop）
  shatter: 59.0,   // 29.5s 疾冲劈碎「截图不算验证」
  checks: [61.0, 63.0, 65.0, 67.0, 68.0],
  clash: 68.0,     // 34.0s Final Drop 剑龙对撞顿帧 + 实机 PASS！

  // S5 HOSTS & FINALE（72–88 拍，36.0–44.0s）
  hostBadges: [73.0, 74.5, 76.0, 77.5],
  hostConverge: 78.5,
  logoSlam: 80.0,  // 40.0s 重锤砸出官方 3D Logo（对齐原曲自带鼓掌尾奏起点！）
  wordmarkLock: 81.0,
  taglineLock: 82.0,
  repoLock: 83.0,
  finalHit: 85.0,
  fadeOut: 87.2,
};

export const beatPulse = (t, k = 7) => { const p = ((t % BP) + BP) % BP; return Math.exp(-p * k); };
export const hit = (t, beat, k = 9, len = 1.5) => { const p = t - B(beat); return p >= 0 && p < B(len) ? Math.exp(-p * k) : 0; };
export const since = (t, list) => { let best = Infinity; for (const b of list) { const p = t - B(b); if (p >= 0 && p < best) best = p; } return best; };
