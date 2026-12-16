// ModCrafting 概念宣传片 v16（44.000s 16:9 电影预告片精修版）—— 画面与配乐共用的唯一时间表。
// 严格锁死 Split_Second_Torque.mp3：120.000 BPM × 22 小节 = 88 拍 = 44.000 s = 2640 帧 @ 60fps。
// 保持 6 幕大结构不动，全面拉升前 2s/5s/10s 停刷钩子、PMREM 物理光影、无框电影排版与完播节奏。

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
  { id: 'spark',   name: 'SPARK',   cn: '高能开场', from: 0,  to: 4  },
  { id: 'strike',  name: 'STRIKE',  cn: '风弹重锤', from: 4,  to: 20 },
  { id: 'forge',   name: 'FORGE',   cn: '工坊锻造', from: 20, to: 44 },
  { id: 'matrix',  name: 'MATRIX',  cn: '多版本',   from: 44, to: 56 },
  { id: 'truth',   name: 'TRUTH',   cn: '实机决战', from: 56, to: 72 },
  { id: 'finale',  name: 'FINALE',  cn: '宿主定版', from: 72, to: 88 },
];

export const sectionAt = (beat) => SECTIONS.find((s) => beat >= s.from && beat < s.to) || SECTIONS[SECTIONS.length - 1];

export const PROMPT_TEXT = '帮我造星辉重锤、龙裔工坊和末影龙！';
export const VERSIONS = ['1.20.1', '1.20.4', '1.20.6', '1.21.1', '1.21.4', '1.21.5', '1.21.8', '1.21.11', '26.1', '26.3'];
export const LOADERS = ['Fabric', 'NeoForge', 'Forge'];
export const FLAGSHIP_HOSTS = ['Claude Code', 'Cursor', 'Codex', 'Gemini CLI'];
export const REPO_URL = 'github.com/newstarbar/ModCrafting';
export const TAGLINE = '一句话，让 AI 造一个我的世界';

// ───────────────────────── 精确 88 拍事件表（全部与原曲鼓点/呼吸毫秒对齐） ─────────────────────────
export const EV = {
  // S0 SPARK（0–4 拍，0.0–2.0s）：第 0 帧即亮核心词，1.12s 敲完留 0.25s 读完，1.375s 回车冲门！
  type: accelRange(0.08, 2.25, [...PROMPT_TEXT].length, 1.55, 0.35),
  send: 2.75,
  portal: 2.95,

  // S1 STRIKE（4–20 拍，2.0–10.0s）：2–3s 第一人称穿云俯冲 → 3s 顿帧首砸弹射 → 6s 暴扣成林+花海+悦灵升空 → 7.15s 宣言 → 9.1s 俯冲切谷！
  slam1: 6.0,        // 3.0s 第一人称真重力首砸
  apex: 9.0,         // 4.5s 第三人称云端滞空
  slam2: 12.0,       // 6.0s 第三人称终极暴扣成林
  s1TitleFrom: 14.3, // 7.15s 成林全景电影宣言入场
  s1TitleTo: 18.9,   // 9.45s 俯冲前丝滑收起
  dive: 18.2,        // 9.10s 高速旋转俯冲切入 S2

  // S2 FORGE（20–44 拍，10.0–22.0s：4 × 6 拍，零遮挡无框左下角排版 + 右上角 01/04 进度刻度！）
  forgeSegs: [20, 26, 32, 38],
  forgeAnvil: 29.8, // 14.9s 铁砧锻出风弹重锤
  armorHits: [39.0, 39.85, 40.70, 41.55, 42.40], // Seg 3 五连龙甲着装 + 拔剑展锋（节奏提前半拍更紧凑！）

  // S3 MULTI-VERSION REALMS（44–56 拍，22.0–28.0s：三生态岛无人机航拍 + 底部三加载器实时高亮进度条！）
  s3TitleFrom: 44.1,
  s3TitleTo: 55.8,
  s3OutroFrom: 53.4,

  // S4 TRUTH & DRAGON（56–72 拍，28.0–36.0s：红警破题 → 57.5 拍剑光一刀劈碎 → 月下末影龙激战 + 三项实时勾选 → 68.0 拍剑龙对撞 → 68.6 拍 PASS！）
  shatter: 57.5,
  s4TitleFrom: 57.8,
  s4TitleTo: 71.8,
  checks: [61.0, 64.0, 67.0], // 真编译 / 真进服 / 实机验测
  clash: 68.0,
  passFrom: 68.6,

  // S5 HOSTS & FINALE（72–88 拍，36.0–44.0s：26 宿主石碑共振 + 4 旗舰 → 80.0 拍风弹重锤一击定版 + 开源免费 CTA！）
  s5TitleFrom: 72.1,
  s5TitleTo: 79.4,
  hostBadges: [73.6, 74.5, 75.4, 76.3],
  hostConverge: 78.5,
  logoSlam: 80.0,
  wordmarkLock: 81.0,
  taglineLock: 82.0,
  repoLock: 83.0,
  finalHit: 85.0,
  fadeOut: 87.3,
};

export const beatPulse = (t, k = 7) => { const p = ((t % BP) + BP) % BP; return Math.exp(-p * k); };
export const hit = (t, beat, k = 9, len = 1.5) => { const p = t - B(beat); return p >= 0 && p < B(len) ? Math.exp(-p * k) : 0; };
export const since = (t, list) => { let best = Infinity; for (const b of list) { const p = t - B(b); if (p >= 0 && p < best) best = p; } return best; };
