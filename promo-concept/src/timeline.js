// ModCrafting 概念宣传片 v15（44.000s 16:9 居中破题→丝滑归位锚定 + 实景景深精修版）—— 画面与配乐共用的唯一时间表。
// 严格锁死 Split_Second_Torque.mp3：120.000 BPM × 22 小节 = 88 拍 = 44.000 s = 2640 帧 @ 60fps。
// v15 核心升级：
//   1. 彻底消灭「PPT 黑屏定格 → 全无文字空屏」的抽离感！每个章节用极简 1 行大字（6–9 字，0.3s 一眼扫清！）居中破题，
//      随后同一个标题丝滑缩放滑行归位至左上角磨砂角标，同时右上角呼应亮出简洁实时标签 + 极细电影四角框！
//   2. 全面补足 S1/S2/S3 远景地平线地形（浮空群岛远景、延绵阳光山丘与松橡林脊线），彻底消除画面四周空荡虚空感！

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
  // S0 SPARK（0–4 拍，0.0–2.0s）
  type: accelRange(0.18, 2.45, [...PROMPT_TEXT].length, 1.65, 0.35),
  send: 2.75,
  portal: 2.95,

  // S1 STRIKE（4–20 拍，2.0–10.0s）
  slam1: 6.0,       // 3.0s 第一人称真重力首砸
  apex: 9.0,        // 4.5s 第三人称云端滞空
  slam2: 12.0,      // 6.0s 第三人称终极暴扣成林
  s1TitleFrom: 14.4, // 7.2s 森林绽放后居中破题 → 15.8 拍滑行归位左上角 → 19.6 拍切出！
  s1TitleDock: 15.8,
  s1TitleTo: 19.7,
  dive: 18.6,

  // S2 FORGE（20–44 拍，10.0–22.0s：4 × 6 拍，每段 1.15 拍居中破题 → 0.55 拍丝滑归位左上角 → 4.3 拍伴随角标爽看 3D！）
  forgeSegs: [20, 26, 32, 38],
  forgeAnvil: 29.8, // 14.9s 铁砧锻出风弹重锤
  armorHits: [39.6, 40.35, 41.1, 41.85, 42.6], // Seg 3 五连龙甲着装 + 拔剑展锋

  // S3 MULTI-VERSION REALMS（44–56 拍，22.0–28.0s：居中破题 → 归位左上角 + 右上角实时切换三生态岛版本 → 底部定标 30 目标！）
  s3TitleFrom: 44.0,
  s3TitleDock: 45.4,
  s3TitleTo: 55.8,
  s3OutroFrom: 53.6,

  // S4 TRUTH & DRAGON（56–72 拍，28.0–36.0s：红牌破题 → 57.5 拍一剑劈碎 → 绿字居中破题→丝滑归位左上角 + 右上角三项实时达标 → 68.0 拍对撞 + 68.7 拍实机 PASS 印章！）
  shatter: 57.5,
  s4TitleFrom: 57.6,
  s4TitleDock: 59.0,
  s4TitleTo: 71.8,
  checks: [61.0, 64.0, 67.0], // 真编译 / 真进服 / 实机验测
  clash: 68.0,
  passFrom: 68.6,

  // S5 HOSTS & FINALE（72–88 拍，36.0–44.0s：居中破题→归位左上角 → 26 石碑 + 4 旗舰 → 80.0 拍一锤定版！）
  s5TitleFrom: 72.0,
  s5TitleDock: 73.4,
  s5TitleTo: 79.4,
  hostBadges: [74.2, 75.1, 76.0, 76.9],
  hostConverge: 78.6,
  logoSlam: 80.0,
  wordmarkLock: 81.0,
  taglineLock: 82.0,
  repoLock: 83.0,
  finalHit: 85.0,
  fadeOut: 87.2,
};

export const beatPulse = (t, k = 7) => { const p = ((t % BP) + BP) % BP; return Math.exp(-p * k); };
export const hit = (t, beat, k = 9, len = 1.5) => { const p = t - B(beat); return p >= 0 && p < B(len) ? Math.exp(-p * k) : 0; };
export const since = (t, list) => { let best = Infinity; for (const b of list) { const p = t - B(b); if (p >= 0 && p < best) best = p; } return best; };
