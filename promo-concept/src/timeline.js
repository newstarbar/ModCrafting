// ModCrafting 概念宣传片 v12（46s 16:9 电影标杆版）—— 画面与配乐共用的唯一时间表。
// 严格锁死 Split_Second_Torque.mp3：120.000 BPM × 23 小节 = 92 拍 = 46.000 s = 2760 帧 @ 60fps。

export const BPM = 120;
export const BP = 60 / BPM; // 一拍 0.500 s
export const BAR = BP * 4;  // 一小节 2.000 s
export const FPS = 60;
export const TOTAL_BEATS = 92;
export const DURATION = TOTAL_BEATS * BP; // 46.000 s
export const TOTAL_FRAMES = Math.round(DURATION * FPS); // 2760

/** 拍 → 秒 */
export const B = (n) => n * BP;
/** 秒 → 拍 */
export const beats = (t) => t / BP;

/**
 * 混合幂函数加速拍点生成器（锁死起止拍 b0 -> b1，由慢到快加速）
 */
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

// 6 幕零重复英雄旅程（每幕长度严丝合缝贴合 Split_Second_Torque.mp3 段落与 Drop）
export const SECTIONS = [
  { id: 'spark',   name: 'SPARK',   cn: '一句话',   from: 0,  to: 8  }, // 0.0–4.0s  科技前奏 → 破幕
  { id: 'strike',  name: 'STRIKE',  cn: '风弹重锤', from: 8,  to: 24 }, // 4.0–12.0s 晴空主世界 → 蓄力拉升
  { id: 'forge',   name: 'FORGE',   cn: '工坊锻造', from: 24, to: 48 }, // 12.0–24.0s Drop #1 四连演化
  { id: 'matrix',  name: 'MATRIX',  cn: '多版本',   from: 48, to: 60 }, // 24.0–30.0s Drop #2 黄金黄昏圣殿
  { id: 'truth',   name: 'TRUTH',   cn: '实机决战', from: 60, to: 76 }, // 30.0–38.0s 满月森林 × 末影龙 × 实机 PASS
  { id: 'finale',  name: 'FINALE',  cn: '宿主定版', from: 76, to: 92 }, // 38.0–46.0s 26+ AI 宿主 → 一锤定版
];

export const sectionAt = (beat) => SECTIONS.find((s) => beat >= s.from && beat < s.to) || SECTIONS[SECTIONS.length - 1];

// ───────────────────────── 事实口径（严格对齐 ModCrafting 仓库真实边界） ─────────────────────────
export const PROMPT_TEXT = '帮我造星辉重锤、龙裔工坊和末影龙！';
export const VERSIONS = ['1.20.1', '1.20.4', '1.20.6', '1.21.1', '1.21.4', '1.21.5', '1.21.8', '1.21.11', '26.1', '26.3'];
export const LOADERS = ['Fabric', 'NeoForge', 'Forge'];
export const FLAGSHIP_HOSTS = ['Claude Code', 'Cursor', 'Codex', 'Gemini CLI'];
export const REPO_URL = 'github.com/newstarbar/ModCrafting';
export const TAGLINE = '一句话，造一个世界';

// ───────────────────────── 精确事件表（单位：拍 @ 120 BPM） ─────────────────────────
export const EV = {
  // S0 SPARK（0–8 拍，0.0–4.0s）
  type: accelRange(0.4, 4.8, [...PROMPT_TEXT].length, 1.85, 0.30),
  send: 5.5,       // 回车爆发
  crack: 6.2,      // 暗幕竖向撕开透出晴空

  // S1 STRIKE（8–24 拍，4.0–12.0s）
  slam1: 10.0,     // 第一次重锤砸地（5.0s）
  slam2: 16.0,     // 第二次终极重击，绿意/瀑布/森林炸开（8.0s）
  dive: 20.0,      // 10.0–12.0s 随音乐拉升，镜头加速俯冲切入工坊

  // S2 FORGE（24–48 拍，12.0–24.0s，Drop #1：4 × 6 拍零重复演化）
  forgeSegs: [24, 30, 36, 42], // 画贴图 / 配配方 / 建工坊 / 锻龙甲
  armorHits: [42.5, 43.5, 44.5, 45.5, 46.5], // 靴 / 腿 / 胸 / 盔 / 巨剑卡点着装

  // S3 MATRIX（48–60 拍，24.0–30.0s，Drop #2 前半）
  arches: [48.5, 49.5, 50.5, 51.5, 52.5, 53.5, 54.5, 55.5, 56.5, 57.5],
  matrixPeak: 58.0,

  // S4 TRUTH & DRAGON（60–76 拍，30.0–38.0s，满月森林 × 末影龙 × 36.0s Final Drop）
  shatter: 63.0,   // 劈碎「截图不算验证」
  dragonReveal: 64.5,
  dragonSwoop: 68.0,
  checks: [65.0, 67.0, 69.0, 71.0, 72.0], // 5 颗视觉绿灯依次点亮
  clash: 72.0,     // 36.0s Final Drop 剑龙对撞顿帧 + 实机 PASS！

  // S5 HOSTS & FINALE（76–92 拍，38.0–46.0s）
  hostBadges: [77.0, 78.5, 80.0, 81.5], // 4 旗舰宿主干净轮显
  hostConverge: 82.5,
  logoSlam: 84.0,  // 42.0s 重锤一击砸出官方 3D Logo（对齐原曲自带鼓掌尾奏起点）
  wordmarkLock: 85.0,
  taglineLock: 86.0,
  repoLock: 87.0,
  finalHit: 89.0,  // 原曲最后重鼓点
  fadeOut: 91.2,   // 干净收黑
};

/** 每拍衰减脉冲 */
export const beatPulse = (t, k = 7) => { const p = ((t % BP) + BP) % BP; return Math.exp(-p * k); };
/** 指定拍号之后的衰减脉冲 */
export const hit = (t, beat, k = 9, len = 1.5) => { const p = t - B(beat); return p >= 0 && p < B(len) ? Math.exp(-p * k) : 0; };
/** 最近一次事件距今秒数 */
export const since = (t, list) => { let best = Infinity; for (const b of list) { const p = t - B(b); if (p >= 0 && p < best) best = p; } return best; };
