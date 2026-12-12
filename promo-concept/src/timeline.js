// ModCrafting 概念宣传片 —— 画面与配乐共用的唯一时间表。
// 纯函数、无依赖：浏览器（three.js 场景）与 Node（音频合成）都直接 import 它，
// 所以“卡点”是结构上保证的，而不是靠事后对齐。
//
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

export const SECTIONS = [
  { id: 'prompt', name: 'PROMPT', cn: '一句话', from: 0, to: 8 },
  { id: 'strike', name: 'STRIKE', cn: '一锤', from: 8, to: 16 },
  { id: 'features', name: 'BUILD', cn: '造', from: 16, to: 32 },
  { id: 'tools', name: 'TOOLS', cn: '工具', from: 32, to: 48 },
  { id: 'warp', name: 'WARP', cn: '版本', from: 48, to: 64 },
  { id: 'truth', name: 'TRUTH', cn: '真验', from: 64, to: 80 },
  { id: 'world', name: 'WORLD', cn: '世界', from: 80, to: 96 },
  { id: 'hosts', name: 'HOSTS', cn: '宿主', from: 96, to: 112 },
  { id: 'finale', name: 'FINALE', cn: '定版', from: 112, to: 128 },
];

export const sectionAt = (beat) => SECTIONS.find((s) => beat >= s.from && beat < s.to) || SECTIONS[SECTIONS.length - 1];

// ───────────────────────── 事实（来自 README / docs，勿夸大） ─────────────────────────
export const PROMPT_TEXT = '帮我做一把会发光的星辉镐';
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
  // S0 PROMPT（第 1–2 小节）
  type: range(0.5, 3.5, 0.25), // 12 个字，每 16 分音符敲一个：0.5 → 3.25
  send: 3.5, // 回车
  chips: [4.5, 5, 5.5, 6, 6.5], // Agent 规划：5 个工具名依次亮起
  gather: 7, // 汇聚
  implode: 7.5, // 吸入一个点（屏息）

  // S1 STRIKE（第 3–4 小节）
  strikes1: [8, 9, 10, 11], // 一锤一个数量级：1 → 8 → 64 → 512
  burst: 12, // 512 块炸开成地形

  // S2 FEATURES（第 5–8 小节）：每小节一个能力
  feature: [16, 20, 24, 28],

  // S3 TOOLS（第 9–12 小节）
  toolCuts: range(32, 40), // 每拍一切
  matrixSlam: 40, // 47 个工具 → 30 个目标矩阵

  // S4 WARP（第 13–16 小节）
  gates: [48, 49, 50, 51, 52, 53, 54, 55, 56, 57], // 10 个版本门，每拍穿过一个
  warpAccel: 58, // 进入光速
  warpBuild: 60, // 滚奏
  warpCut: 63.5, // 半拍静音

  // S5 TRUTH（第 17–20 小节）
  truth: [64, 68, 72, 76], // 四锤：截图 / 构建成功 / 连上游戏 / 真跑一遍

  // S6 WORLD（第 21–24 小节）
  worldCuts: range(80, 88), // 每拍一切
  stats: [88, 90, 92, 94], // 四个数字

  // S7 HOSTS（第 25–28 小节）
  hostChips: range(96, 104, 0.25), // 26 个宿主名，每 16 分音符飞入一个
  cmdType: [104, 107.5], // 敲安装命令
  cmdEnter: 108,
  cmdDone: 110,
  hostImplode: 111,

  // S8 FINALE（第 29–32 小节）
  finaleHit: 112,
  wordmark: range(112.5, 118, 0.5), // M-O-D-C-R-A-F-T-I-N-G 11 个字母
  tagline: 118,
  logoHit: 120, // 最后一锤，定版
  fade: 127.5,
};

/** 每拍一个衰减脉冲：t 秒处、强度 k */
export const beatPulse = (t, k = 7) => { const p = ((t % BP) + BP) % BP; return Math.exp(-p * k); };
/** 事件 hit（拍）之后的衰减脉冲；可带一个很短的起音时间 attack */
export const hit = (t, beat, k = 9, len = 1.2) => { const p = t - B(beat); return p >= 0 && p < B(len) ? Math.exp(-p * k) : 0; };
/** 最近一次事件距今的秒数（没有则 Infinity） */
export const since = (t, list) => { let best = Infinity; for (const b of list) { const p = t - B(b); if (p >= 0 && p < best) best = p; } return best; };
