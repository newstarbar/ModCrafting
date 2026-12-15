// ModCrafting 概念宣传片 v14（44.000s 16:9 文画错开·吸睛动效精修版）—— 画面与配乐共用的唯一时间表。
// 严格锁死 Split_Second_Torque.mp3：120.000 BPM × 22 小节 = 88 拍 = 44.000 s = 2640 帧 @ 60fps。
// v14 核心升级：
//   1. 黄金 2 秒开屏即 3D 蓄能风弹重锤 + 清晰定位大字 + 回车能量直灌重锤穿越风弹传送门，零断层衔接 S1！
//   2. 彻底修正 S1 重力公式 (H0 - v0*dt - 0.5*g*dt^2)，消除 2–3s 高空停顿，3.0s(6拍)极速首砸 → 丝滑 1st→3rd 人称 → 6.0s(12拍)暴扣成林！
//   3. 全片严格执行「文拍（0.85–1.1s 居中吸睛动效字卡，一眼看懂）↔ 画拍（纯享无字 3D 高光演出）」交替节奏，文字与画面彻底错开不打架！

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
  { id: 'spark',   name: 'SPARK',   cn: '高能开场', from: 0,  to: 4  }, // 0.0–2.0s  3D 蓄能重锤 + 清晰钩子 → 穿门直入 S1
  { id: 'strike',  name: 'STRIKE',  cn: '风弹重锤', from: 4,  to: 20 }, // 2.0–10.0s 零停顿真重力 1st→3rd 暴扣 + 音乐呼吸居中点题
  { id: 'forge',   name: 'FORGE',   cn: '工坊锻造', from: 20, to: 44 }, // 10.0–22.0s 四连「0.9s 居中动效开题 → 2.1s 纯享 3D」
  { id: 'matrix',  name: 'MATRIX',  cn: '多版本',   from: 44, to: 56 }, // 22.0–28.0s 居中开题 → 纯享三生态岛航拍 → 30目标定标
  { id: 'truth',   name: 'TRUTH',   cn: '实机决战', from: 56, to: 72 }, // 28.0–36.0s 劈碎伪验证 → 纯享末影龙决战 → 实机 PASS 印章
  { id: 'finale',  name: 'FINALE',  cn: '宿主定版', from: 72, to: 88 }, // 36.0–44.0s 居中开题 → 26宿主矩阵 → 40.0s 一锤定版 Logo
];

export const sectionAt = (beat) => SECTIONS.find((s) => beat >= s.from && beat < s.to) || SECTIONS[SECTIONS.length - 1];

export const PROMPT_TEXT = '帮我造星辉重锤、龙裔工坊和末影龙！';
export const VERSIONS = ['1.20.1', '1.20.4', '1.20.6', '1.21.1', '1.21.4', '1.21.5', '1.21.8', '1.21.11', '26.1', '26.3'];
export const LOADERS = ['Fabric', 'NeoForge', 'Forge'];
export const FLAGSHIP_HOSTS = ['Claude Code', 'Cursor', 'Codex', 'Gemini CLI'];
export const REPO_URL = 'github.com/newstarbar/ModCrafting';
export const TAGLINE = '一句话，让 AI 造一个我的世界';

// ───────────────────────── 精确 88 拍事件表（全部与原曲鼓点/能量呼吸毫秒对齐） ─────────────────────────
export const EV = {
  // S0 SPARK（0–4 拍，0.0–2.0s：开屏即 3D 风弹重锤蓄能 + 极速打字 → 1.375s 回车穿越风弹传送门！）
  type: accelRange(0.18, 2.45, [...PROMPT_TEXT].length, 1.65, 0.35),
  send: 2.75,      // 1.375s 回车：输入能量化作金流直灌 3D 重锤！
  portal: 2.95,    // 1.475s 相机全速穿过风弹旋涡传送门，带初速度冲入 S1 晴空！

  // S1 STRIKE（4–20 拍，2.0–10.0s：零停顿 1.0s 第一人称加速俯冲 → 6拍首砸 → 1st→3rd 抛物线 → 12拍暴扣成林 → 15.6–19.2 音乐呼吸居中点题！）
  slam1: 6.0,      // 3.0s 第一人称真重力加速首砸！（彻底消灭 2–3s 空档！）
  apex: 9.0,       // 4.5s 弹射最高点（已完全丝滑拉远为第三人称英雄视角！）
  slam2: 12.0,     // 6.0s Bar 4 重音拍第三人称终极暴扣，森林与瀑布全岛绽放！
  s1TitleFrom: 15.6, // 7.8s 音乐能量自然回落呼吸处：居中吸睛大字点题！
  s1TitleTo: 19.2,   // 9.6s 干脆退场，让路俯冲切入 Drop #1！
  dive: 18.6,      // 9.3–10.0s 极速俯冲切入 S2 工坊

  // S2 FORGE（20–44 拍，10.0–22.0s，Drop #1：4 × 6 拍，每段严格「0.9s 文拍开题 → 2.1s 纯享 3D」）
  forgeSegs: [20, 26, 32, 38],
  forgeAnvil: 30.0, // 15.0s Seg 1 铁砧锻出风弹重锤（精准踩半小节强拍！）
  armorHits: [40.0, 40.7, 41.4, 42.1, 42.8], // Seg 3 纯享画拍内 5 连龙甲着装 + 拔剑展锋！

  // S3 MULTI-VERSION REALMS（44–56 拍，22.0–28.0s：44–46.4 居中开题 → 46.4–53.6 纯享三岛航拍 → 53.6–55.8 30目标定标）
  s3IntroFrom: 44.0,
  s3IntroTo: 46.4,
  s3OutroFrom: 53.6,
  s3OutroTo: 55.8,

  // S4 TRUTH & DRAGON（56–72 拍，28.0–36.0s：56–59.6 劈碎「只看截图不算验证」→ 59.6–68.8 零文字纯享末影龙决战 → 68.8–71.8 实机验证 PASS 印章）
  shatter: 57.6,   // 28.8s 史蒂夫一剑劈碎红框挑战标语！
  s4ClearAt: 59.6, // 29.8s 全部文字退场，100% 纯享末影龙空战！（精准踩 60 拍音乐爆点！）
  clash: 68.0,     // 34.0s Final Drop 剑龙对撞顿帧！
  passFrom: 68.8,  // 34.4s 对撞绽放后弹出居中绿色「✓ 实机验证 PASS」清晰印章！
  passTo: 71.8,

  // S5 HOSTS & FINALE（72–88 拍，36.0–44.0s：72–74.2 居中开题 → 74.2–79.6 26宿主石碑+4旗舰 → 80.0 一锤定版官方 Logo）
  s5IntroFrom: 72.0,
  s5IntroTo: 74.2,
  hostBadges: [74.4, 75.3, 76.2, 77.1],
  hostConverge: 78.6,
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
