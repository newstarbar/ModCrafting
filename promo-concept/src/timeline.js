// ModCrafting 概念宣传片 —— 画面与配乐共用的唯一时间表（P0+P1 爆款重构版）。
// 128 BPM × 32 小节 = 128 拍 = 60.000 s = 3600 帧 @ 60fps。

export const BPM = 128;
export const BP = 60 / BPM; // 一拍 0.46875 s
export const BAR = BP * 4; // 一小节 1.875 s
export const FPS = 60;
export const TOTAL_BEATS = 128;
export const DURATION = TOTAL_BEATS * BP; // 60 s
export const TOTAL_FRAMES = Math.round(DURATION * FPS); // 3600

/** 拍 → 秒 */
export const B = (n) => n * BP;
/** 秒 → 拍 */
export const beats = (t) => t / BP;

/**
 * 混合幂函数加速拍点生成器（锁死起止拍 b0 -> b1，由慢到快加速）
 * @param {number} b0 起始拍
 * @param {number} b1 结束拍
 * @param {number} n  事件总数
 * @param {number} p  加速幂次（推荐 1.8 ~ 2.3）
 * @param {number} m  末端保底占比（推荐 0.22 ~ 0.35，防止 60fps 下低于 2 帧）
 */
export function accelRange(b0, b1, n, p = 2.0, m = 0.25) {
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
  { id: 'prompt', name: 'PROMPT', cn: '一句话', from: 0, to: 8 },
  { id: 'strike', name: 'STRIKE', cn: '重锤', from: 8, to: 16 },
  { id: 'features', name: 'BUILD', cn: '造', from: 16, to: 32 },
  { id: 'tools', name: 'TOOLS', cn: '工具', from: 32, to: 48 },
  { id: 'warp', name: 'WARP', cn: '版本', from: 48, to: 64 },
  { id: 'truth', name: 'TRUTH', cn: '真验', from: 64, to: 80 },
  { id: 'world', name: 'WORLD', cn: '世界', from: 80, to: 96 },
  { id: 'hosts', name: 'HOSTS', cn: '宿主', from: 96, to: 112 },
  { id: 'finale', name: 'FINALE', cn: '定版', from: 112, to: 128 },
];

export const sectionAt = (beat) => SECTIONS.find((s) => beat >= s.from && beat < s.to) || SECTIONS[SECTIONS.length - 1];

// ───────────────────────── 事实（严格对齐 ModCrafting v0.4.1 真实边界） ─────────────────────────
export const PROMPT_TEXT = '帮我做一把带风爆的星辉重锤！';
export const VERSIONS = ['1.20.1', '1.20.4', '1.20.6', '1.21.1', '1.21.4', '1.21.5', '1.21.8', '1.21.11', '26.1', '26.3'];
export const LOADERS = ['Fabric', 'NeoForge', 'Forge'];
export const HOSTS = [
  'Claude Code', 'Codex', 'Cursor', 'Copilot', 'Qoder', 'Gemini CLI', 'Cline', 'Roo Code',
  'Windsurf', 'Devin CLI', 'OpenCode', 'Trae', 'WorkBuddy', 'CodeBuddy', 'Kimi Code', 'Kiro',
  'Qwen Code', 'Amazon Q', 'Goose', 'Crush', 'Junie', 'Zed', 'Warp', 'Pi', 'ZCode', 'DeepSeek',
];
export const TOOLS = [
  'fabric_project_scaffold', 'fabric_content_workspace', 'fabric_recipe_workspace', 'fabric_texture_workspace',
  'fabric_voxel_workspace', 'fabric_build_start', 'minecraft_test_start', 'minecraft_screenshot',
];
export const PLAN_TOOLS = ['fabric_project_scaffold', 'fabric_content_workspace', 'fabric_texture_workspace', 'fabric_build_start', 'minecraft_test_start'];
export const INSTALL_CMD = 'npx -y github:newstarbar/ModCrafting#release install --auto';
export const REPO_URL = 'github.com/newstarbar/ModCrafting';
export const TAGLINE = '一句话，造一个世界';

// ───────────────────────── 事件表（单位：拍） ─────────────────────────
const range = (a, b, step = 1) => { const o = []; for (let x = a; x < b - 1e-9; x += step) o.push(+x.toFixed(4)); return o; };

export const EV = {
  // S0 PROMPT（第 1–2 小节）：混合幂函数加速打字（14字）+ 5规划标签加速弹入
  type: accelRange(0.50, 4.25, [...PROMPT_TEXT].length, 2.1, 0.24),
  send: 4.5, // 回车
  chips: accelRange(4.75, 7.25, 5, 2.0, 0.25), // 5 个规划芯片加速弹出
  gather: 7.35, // 汇聚
  implode: 7.55, // 吸入光点拉束（0.45拍悬念真空）

  // S1 STRIKE（第 3–4 小节）：风弹重锤 6 连加速暴击（前 5 击蓄力提速 + 第 6 击 12.0 终爆）
  strikes1: [8.0, 9.25, 10.125, 10.75, 11.125],
  burst: 12.0, // 第 6 击高空俯冲砸爆浮空岛

  // S2 FEATURES（第 5–8 小节）：每小节一个能力
  feature: [16, 20, 24, 28],

  // S3 TOOLS（第 9–12 小节）
  toolCuts: range(32, 40),
  matrixSlam: 40,

  // S4 WARP（第 13–16 小节）
  gates: [48, 49, 50, 51, 52, 53, 54, 55, 56, 57],
  warpAccel: 58,
  warpBuild: 60,
  warpCut: 63.5,

  // S5 TRUTH（第 17–20 小节）
  truth: [64, 68, 72, 76],

  // S6 WORLD（第 21–24 小节）
  worldCuts: range(80, 88),
  stats: [88, 90, 92, 94],

  // S7 HOSTS（第 25–28 小节）：严格对齐 HOSTS.length = 26（彻底修复 Bug 3 幽灵音效）
  hostChips: accelRange(100.0, 104.0, HOSTS.length - 4, 2.0, 0.35),
  cmdType: [104, 107.5],
  cmdEnter: 108,
  cmdDone: 110,
  hostImplode: 111,

  // S8 FINALE（第 29–32 小节）
  finaleHit: 112,
  wordmark: range(112.5, 118, 0.5),
  tagline: 118,
  logoHit: 120,
  fade: 126.2, // 留出最后 0.8s（bt 126.3..128）黑屏 Herobrine 发光白眼彩蛋！
};

/** 每拍一个衰减脉冲：t 秒处、强度 k */
export const beatPulse = (t, k = 7) => { const p = ((t % BP) + BP) % BP; return Math.exp(-p * k); };
/** 事件 hit（拍）之后的衰减脉冲 */
export const hit = (t, beat, k = 9, len = 1.2) => { const p = t - B(beat); return p >= 0 && p < B(len) ? Math.exp(-p * k) : 0; };
/** 最近一次事件距今的秒数（没有则 Infinity） */
export const since = (t, list) => { let best = Infinity; for (const b of list) { const p = t - B(b); if (p >= 0 && p < best) best = p; } return best; };
