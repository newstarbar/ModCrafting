// 2D 电影级视觉排版引擎 v16（彻底告别粗框黑胶囊 PPT 模板，转向 Apple Keynote × MC 官方电影预告片无框高质感排版！）：
// 核心升级：
//   - editorialLockup()：无框电影级左下/左上双行排版 + 柔焦底影托底 + 100% 让出中心 3D 动作主视觉！
//   - stepCounter()：右上角极简章节进度刻度（01/04 → 04/04），利用完形心理大幅拉高完播率！
//   - cinemaBanner()：仅在真正的高潮情绪点（S1 成林宣言、S4 劈碎、S5 定版）亮出的电影大银幕巨字 + 扫光！
//   - sleekTag()：极细 1px 镜面高光边 + 半透深空玻璃感轻标签，手机端 16:9 横屏同样一秒扫清！
//   - loaderStrip()：S3 三生态加载器动态进度条，随无人机掠过实时点亮对应加载器并汇聚定标！

import { lerp, sat, ein, eout, eio, expoOut, backOut, mixHex, rgba, FONT, PAL, TAU } from './gfx.js';

const W = 1920, H = 1080, CX = 960, CY = 540;

export function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function text(ctx, str, x, y, { size = 60, font = FONT.sans, color = PAL.ink, align = 'left', alpha = 1, weight = 900, ls = 0, base = 'alphabetic' } = {}) {
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = base;
  try { ctx.letterSpacing = `${ls}px`; } catch {}
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.restore();
}

export function measure(ctx, str, { size = 60, font = FONT.sans, weight = 900, ls = 0 } = {}) {
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  try { ctx.letterSpacing = `${ls}px`; } catch {}
  const w = ctx.measureText(str).width;
  ctx.restore();
  return w;
}

/** 电影级锐利巨字标题（支持局部高光渐变 + 柔影托底，不靠粗硬描边显脏） */
export function cinemaTitle(ctx, str, x, y, {
  size = 84, font = FONT.display, weight = 900, color = PAL.ink, accent = null,
  align = 'center', base = 'middle', alpha = 1, ls = 3, scale = 1,
  shadowAlpha = 0.68, strokeWidth = 0, gradient = null,
} = {}) {
  if (alpha <= 0.005) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (scale !== 1) ctx.scale(scale, scale);
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = base;
  try { ctx.letterSpacing = `${ls}px`; } catch {}

  ctx.shadowColor = `rgba(3, 8, 18, ${shadowAlpha})`;
  ctx.shadowBlur = Math.max(18, size * 0.28);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.max(5, size * 0.08);
  if (strokeWidth > 0) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = strokeWidth;
    ctx.strokeStyle = 'rgba(4, 9, 20, 0.72)';
    ctx.strokeText(str, 0, 0);
  }
  if (gradient) {
    const g = ctx.createLinearGradient(0, -size * 0.55, 0, size * 0.55);
    g.addColorStop(0, gradient[0]);
    g.addColorStop(1, gradient[1]);
    ctx.fillStyle = g;
  } else {
    ctx.fillStyle = color;
  }
  ctx.fillText(str, 0, 0);

  if (accent) {
    ctx.shadowColor = accent;
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 0;
    ctx.globalAlpha = alpha * 0.24;
    ctx.fillText(str, 0, 0);
  }
  ctx.restore();
}

export function glowText(ctx, str, x, y, opts = {}) {
  return cinemaTitle(ctx, str, x, y, {
    ...opts,
    weight: opts.weight || 900,
    base: opts.base || 'alphabetic',
    accent: opts.glow || null,
  });
}

/** 轻透景深暗幕（仅用于高潮情绪爆点，绝不黑屏） */
export function drawLightVeil(ctx, alpha, { accent = PAL.gold, dim = 0.34, y = CY } = {}) {
  if (alpha <= 0.004) return;
  ctx.save();
  const rad = ctx.createRadialGradient(CX, y, 40, CX, y, 960);
  rad.addColorStop(0.0, `rgba(4, 8, 20, ${(dim * 1.15 * alpha).toFixed(4)})`);
  rad.addColorStop(0.55, `rgba(4, 8, 20, ${(dim * 0.65 * alpha).toFixed(4)})`);
  rad.addColorStop(1.0, `rgba(3, 6, 16, ${(dim * 0.22 * alpha).toFixed(4)})`);
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(CX, y, 10, CX, y, 540);
  glow.addColorStop(0, rgba(accent, 0.14 * alpha));
  glow.addColorStop(1, rgba(accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/** 局部边缘渐变托底（让无框电影大字在明亮晴空/绿草上同样 100% 锐利可读，完全摆脱廉价黑框！） */
export function edgeScrim(ctx, { position = 'bottom-left', alpha = 1, strength = 0.52 } = {}) {
  if (alpha <= 0.01) return;
  ctx.save();
  let g;
  if (position === 'bottom-left') {
    g = ctx.createRadialGradient(220, H - 60, 40, 260, H - 110, 860);
    g.addColorStop(0, `rgba(4, 9, 20, ${(strength * alpha).toFixed(4)})`);
    g.addColorStop(0.65, `rgba(4, 9, 20, ${(strength * 0.42 * alpha).toFixed(4)})`);
    g.addColorStop(1, 'rgba(4, 9, 20, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, H - 460, 1180, 460);
  } else if (position === 'top') {
    g = ctx.createLinearGradient(0, 0, 0, 240);
    g.addColorStop(0, `rgba(4, 9, 20, ${(strength * alpha).toFixed(4)})`);
    g.addColorStop(1, 'rgba(4, 9, 20, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, 240);
  } else if (position === 'bottom') {
    g = ctx.createLinearGradient(0, H, 0, H - 250);
    g.addColorStop(0, `rgba(4, 9, 20, ${(strength * alpha).toFixed(4)})`);
    g.addColorStop(1, 'rgba(4, 9, 20, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, H - 250, W, 250);
  }
  ctx.restore();
}

/** 极简电影四角取景细线 */
export function cinemaFrameTicks(ctx, alpha = 0.28, color = '#ffffff') {
  if (alpha <= 0.01) return;
  const m = 42, len = 24;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'square';
  const corners = [
    [m, m, 1, 1],
    [W - m, m, -1, 1],
    [m, H - m, 1, -1],
    [W - m, H - m, -1, -1],
  ];
  for (const [x, y, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x + dx * len, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * len);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 极细镜面高光轻玻璃角标（v16：告别厚重彩框黑胶囊！1px 高光描边 + 柔润玻璃底 + 呼吸光点）
 */
export function sleekTag(ctx, label, x, y, {
  align = 'left',
  accent = PAL.gold,
  textColor = '#f4f8ff',
  size = 38,
  alpha = 1,
  scale = 1,
  dotOn = true,
  h = 66,
  padX = 26,
  sub = '',
} = {}) {
  if (alpha <= 0.006 || !label) return 0;
  const dotSpace = dotOn ? 22 : 0;
  const tw = measure(ctx, label, { size, font: FONT.sans, weight: 900, ls: 1.5 });
  const subW = sub ? measure(ctx, sub, { size: size * 0.72, font: FONT.sans, weight: 700, ls: 1 }) + 26 : 0;
  const w = tw + subW + padX * 2 + dotSpace;
  const x0 = align === 'right' ? -w : align === 'center' ? -w / 2 : 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (scale !== 1) ctx.scale(scale, scale);

  ctx.shadowColor = 'rgba(2, 6, 16, 0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  rr(ctx, x0, -h / 2, w, h, 14);
  ctx.fillStyle = 'rgba(7, 13, 28, 0.64)';
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  // 1.5px 镜面细边（顶部高光更亮、底部柔和融入）
  const bg = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  bg.addColorStop(0, rgba('#ffffff', 0.26));
  bg.addColorStop(0.5, rgba(accent, 0.42));
  bg.addColorStop(1, rgba('#ffffff', 0.08));
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = bg;
  ctx.stroke();

  if (dotOn) {
    ctx.fillStyle = accent;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(x0 + padX + 5, 0, 5.5, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  text(ctx, label, x0 + padX + dotSpace, 2, {
    size, font: FONT.sans, weight: 900, color: textColor, align: 'left', base: 'middle', ls: 1.5,
  });

  if (sub) {
    const sx = x0 + padX + dotSpace + tw + 14;
    ctx.fillStyle = rgba('#ffffff', 0.28);
    ctx.fillRect(sx, -13, 2, 26);
    text(ctx, sub, sx + 14, 2, {
      size: Math.round(size * 0.72), font: FONT.sans, weight: 700, color: accent, align: 'left', base: 'middle', ls: 1,
    });
  }
  ctx.restore();
  return w;
}

/** 兼容旧名 cornerPill -> 直接映射至更精致的 sleekTag */
export function cornerPill(ctx, label, x, y, opts = {}) {
  return sleekTag(ctx, label, x, y, opts);
}

/**
 * 电影预告片级无框编辑排版（Editorial Lower-Left / Top-Left Lockup）：
 * 100% 避让画面中央 3D 英雄动作，绝不遮脸、绝不套黑盒、移动端横屏一眼秒懂！
 */
export function editorialLockup(ctx, bt, {
  from,
  to,
  num = '',
  title = '',
  subtitle = '',
  accent = PAL.gold,
  position = 'bottom-left', // 'bottom-left' | 'top-left'
  inDur = 0.34,
  outDur = 0.26,
  titleSize = 68,
  subSize = 34,
} = {}) {
  if (bt < from || bt > to) return 0;
  const pIn = sat((bt - from) / inDur);
  const eIn = expoOut(pIn);
  const pOut = sat((to - bt) / outDur);
  const eOut = eout(pOut, 2.0);
  const alpha = Math.min(sat(pIn * 2.4), eOut);
  if (alpha <= 0.005) return 0;

  // 柔和角落底影托出白字，无需粗丑黑盒
  edgeScrim(ctx, { position: position === 'top-left' ? 'top' : 'bottom-left', alpha, strength: 0.56 });

  const x0 = 76;
  const yBase = position === 'top-left' ? 114 : H - 122;
  const slideX = (1 - eIn) * -38 + (1 - eOut) * -22;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x0 + slideX, yBase);

  // 左侧高质感发光竖条（带自上而下能量展开动效）
  const barH = subtitle ? 116 : 68;
  const barY = subtitle ? -34 : -34;
  ctx.save();
  ctx.fillStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 18;
  rr(ctx, 0, barY, 7, barH * eIn, 4);
  ctx.fill();
  ctx.restore();

  let tx = 28;
  if (num) {
    // 醒目大号章节序号（半透明高质感无框数字）
    ctx.save();
    ctx.font = `900 ${Math.round(titleSize * 0.96)}px ${FONT.wide}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = accent;
    ctx.shadowColor = 'rgba(3, 8, 20, 0.72)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 5;
    ctx.fillText(num, tx, 2);
    tx += ctx.measureText(num).width + 22;
    ctx.restore();
  }

  cinemaTitle(ctx, title, tx, 2, {
    size: titleSize,
    color: '#ffffff',
    accent,
    align: 'left',
    base: 'middle',
    alpha: 1,
    ls: 2.5,
    shadowAlpha: 0.78,
    strokeWidth: 3.5,
  });

  if (subtitle) {
    const subIn = expoOut(sat((bt - from - 0.12) / 0.34));
    cinemaTitle(ctx, subtitle, 28 + (1 - subIn) * -18, 60, {
      size: subSize,
      font: FONT.sans,
      weight: 700,
      color: '#dceaff',
      align: 'left',
      base: 'middle',
      alpha: subIn * 0.94,
      ls: 2.0,
      shadowAlpha: 0.78,
      strokeWidth: 2,
    });
  }

  ctx.restore();
  return alpha;
}

/**
 * 右上角极简章节完播进度刻度（01 / 04 + 4 道发光刻度条，自带柔光玻璃底板确保明亮树林前 100% 锐利可读！）
 */
export function stepCounter(ctx, activeIdx, total, x, y, { accent = PAL.gold, alpha = 1, label = '' } = {}) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);

  const curStr = String(activeIdx + 1).padStart(2, '0');
  const totStr = String(total).padStart(2, '0');
  const wTot = measure(ctx, `/ ${totStr}`, { size: 30, font: FONT.wide, weight: 700 });
  const wCur = measure(ctx, curStr, { size: 44, font: FONT.wide, weight: 900 });
  const wLbl = label ? measure(ctx, label, { size: 30, font: FONT.sans, weight: 800, ls: 1.5 }) + 26 : 0;
  const barW = 44, gap = 10;
  const totalBarW = total * barW + (total - 1) * gap;
  const boxW = Math.max(totalBarW, wTot + wCur + wLbl + 14) + 46;
  const boxH = 88;

  // 轻透深蓝镜面玻璃托底（彻底解决明亮山林前数字对比度不足！）
  ctx.shadowColor = 'rgba(2, 6, 16, 0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  rr(ctx, -boxW + 22, -38, boxW, boxH, 16);
  ctx.fillStyle = 'rgba(7, 13, 28, 0.66)';
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = rgba('#ffffff', 0.18);
  ctx.stroke();

  text(ctx, `/ ${totStr}`, 0, -4, { size: 30, font: FONT.wide, weight: 700, color: '#cbd5e1', align: 'right', base: 'middle' });
  text(ctx, curStr, -wTot - 10, -6, { size: 44, font: FONT.wide, weight: 900, color: accent, align: 'right', base: 'middle' });

  if (label) {
    text(ctx, label, -wTot - wCur - 26, -4, { size: 30, font: FONT.sans, weight: 800, color: '#f1f6ff', align: 'right', base: 'middle', ls: 1.5 });
  }

  // 底部极细发光进度条
  const bx0 = -totalBarW;
  for (let i = 0; i < total; i++) {
    const bx = bx0 + i * (barW + gap);
    const done = i < activeIdx;
    const isCur = i === activeIdx;
    ctx.fillStyle = isCur ? accent : done ? rgba(accent, 0.58) : rgba('#ffffff', 0.24);
    if (isCur) {
      ctx.shadowColor = accent;
      ctx.shadowBlur = 12;
    } else {
      ctx.shadowBlur = 0;
    }
    rr(ctx, bx, 28, barW, isCur ? 6 : 4, 3);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 居中电影巨幕宣言（仅用于 S1 成林高潮与真正的情绪爆点，带金属扫光，零廉价黑框！）
 */
export function cinemaBanner(ctx, bt, {
  from,
  to,
  title = '',
  sub = '',
  accent = PAL.gold,
  y = 490,
  size = 112,
  dim = 0.26,
  inDur = 0.36,
  outDur = 0.30,
} = {}) {
  if (bt < from || bt > to) return 0;
  const pIn = sat((bt - from) / inDur);
  const eIn = expoOut(pIn);
  const pOut = sat((to - bt) / outDur);
  const eOut = eout(pOut, 2.0);
  const alpha = Math.min(sat(pIn * 2.4), eOut);
  if (alpha <= 0.005) return 0;

  if (dim > 0) drawLightVeil(ctx, alpha, { accent, dim, y });

  const scale = lerp(1.10, 1.0, eIn) * lerp(0.96, 1.0, eOut);
  const yOff = (1 - eIn) * 26 - (1 - eOut) * 18;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(CX, y + yOff);
  ctx.scale(scale, scale);

  cinemaTitle(ctx, title, 0, 0, {
    size,
    color: '#ffffff',
    accent,
    align: 'center',
    base: 'middle',
    alpha: 1,
    ls: 5,
    shadowAlpha: 0.78,
    strokeWidth: 4.5,
  });

  // 锐利主题色光刃横线
  const lineW = lerp(120, Math.min(1180, measure(ctx, title, { size, font: FONT.display, weight: 900, ls: 5 }) + 120), eIn);
  const ly = size * 0.62;
  const g = ctx.createLinearGradient(-lineW / 2, ly, lineW / 2, ly);
  g.addColorStop(0, rgba(accent, 0));
  g.addColorStop(0.2, accent);
  g.addColorStop(0.5, '#ffffff');
  g.addColorStop(0.8, accent);
  g.addColorStop(1, rgba(accent, 0));
  ctx.shadowColor = accent;
  ctx.shadowBlur = 22;
  ctx.fillStyle = g;
  ctx.fillRect(-lineW / 2, ly - 2.5, lineW, 5);
  ctx.shadowBlur = 0;

  if (sub) {
    const subP = expoOut(sat((bt - from - 0.16) / 0.36));
    cinemaTitle(ctx, sub, 0, ly + 46 + (1 - subP) * 14, {
      size: 40,
      font: FONT.sans,
      weight: 800,
      color: '#eaf4ff',
      align: 'center',
      base: 'middle',
      alpha: subP * 0.96,
      ls: 5,
      shadowAlpha: 0.75,
      strokeWidth: 2.5,
    });
  }

  ctx.restore();
  return alpha;
}

/**
 * S3 三生态加载器实景底部双行进度卡（零文字重叠！上行醒目加载器名，下行清晰版本号，三岛全景齐亮定标！）
 */
export function loaderStrip(ctx, activeIdx, allLit, alpha, { y = H - 96, summaryText = '' } = {}) {
  if (alpha <= 0.01) return;
  const items = [
    { name: 'Fabric',   ver: 'MC 1.20.1 — 1.21.4',  col: PAL.gold },
    { name: 'NeoForge', ver: 'MC 1.21.5 — 1.21.11', col: '#66e0ff' },
    { name: 'Forge',    ver: 'MC 26.1 — 26.3',      col: '#ff9d4d' },
  ];
  edgeScrim(ctx, { position: 'bottom', alpha, strength: 0.56 });

  const cardW = 472, cardH = 98, gap = 28;
  const totalW = cardW * 3 + gap * 2;
  const x0 = CX - totalW / 2;

  ctx.save();
  ctx.globalAlpha = alpha;
  items.forEach((it, idx) => {
    const lit = allLit || idx === activeIdx;
    const cx = x0 + idx * (cardW + gap);
    const lift = lit ? -6 : 0;
    ctx.save();
    ctx.translate(cx, y + lift);

    ctx.shadowColor = lit ? rgba(it.col, 0.38) : 'rgba(2, 6, 16, 0.45)';
    ctx.shadowBlur = lit ? 28 : 16;
    ctx.shadowOffsetY = 8;
    rr(ctx, 0, -cardH / 2, cardW, cardH, 16);
    ctx.fillStyle = lit ? 'rgba(9, 16, 34, 0.88)' : 'rgba(7, 12, 26, 0.62)';
    ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

    ctx.lineWidth = lit ? 2.4 : 1.2;
    ctx.strokeStyle = lit ? rgba(it.col, 0.92) : rgba('#ffffff', 0.16);
    ctx.stroke();

    // 顶部细亮条
    if (lit) {
      ctx.fillStyle = it.col;
      rr(ctx, 24, -cardH / 2, cardW - 48, 4, 2);
      ctx.fill();
    }

    // 上行：状态灯点 + 加载器大字（居中对齐，大气零拥挤！）
    const nameW = measure(ctx, it.name, { size: 34, font: FONT.wide, weight: 900 });
    const row1X = cardW / 2 - nameW / 2 - 12;
    ctx.fillStyle = lit ? it.col : rgba('#94a3b8', 0.45);
    if (lit) { ctx.shadowColor = it.col; ctx.shadowBlur = 10; }
    ctx.beginPath();
    ctx.arc(row1X, -17, 6, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;

    text(ctx, it.name, row1X + 18, -16, {
      size: 34, font: FONT.wide, weight: 900, color: lit ? '#ffffff' : rgba('#cbd5e1', 0.64), align: 'left', base: 'middle',
    });

    // 下行：清晰单行版本区间
    text(ctx, it.ver, cardW / 2, 22, {
      size: 25, font: FONT.mono, weight: 700, color: lit ? it.col : rgba('#94a3b8', 0.56), align: 'center', base: 'middle',
    });
    ctx.restore();
  });

  if (summaryText) {
    const sw = measure(ctx, summaryText, { size: 42, font: FONT.sans, weight: 900, ls: 2.5 }) + 72;
    const sy = y - 102;
    ctx.save();
    ctx.shadowColor = 'rgba(2, 6, 16, 0.55)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
    rr(ctx, CX - sw / 2, sy - 34, sw, 68, 34);
    ctx.fillStyle = 'rgba(7, 13, 28, 0.84)'; ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.lineWidth = 2; ctx.strokeStyle = rgba(PAL.gold, 0.85); ctx.stroke();
    text(ctx, summaryText, CX, sy + 2, {
      size: 42, font: FONT.sans, weight: 900, color: PAL.gold, align: 'center', base: 'middle', ls: 2.5,
    });
    ctx.restore();
  }
  ctx.restore();
}

/** 精致暗色磨砂玻璃 AI 指令框（v16：Cursor/Apple 级镜面光泽 + AI 标签 + 金色触发按钮！） */
export function glassPrompt(ctx, x, y, w, h, typed, { caret = true, t = 0, pulse = 0, placeholder = '', btnLabel = '生成' } = {}) {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.68)';
  ctx.shadowBlur = 48;
  ctx.shadowOffsetY = 18;
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(7, 13, 28, 0.88)';
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  // 镜面玻璃内顶光泽
  ctx.save();
  rr(ctx, x + 2, y + 2, w - 4, h * 0.45, h / 2);
  const sheen = ctx.createLinearGradient(x, y, x, y + h * 0.45);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fill();
  ctx.restore();

  // 动态扫光边框
  const borderGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  borderGrad.addColorStop(0, mixHex('#66e0ff', '#ffd25a', Math.max(0.25, pulse)));
  borderGrad.addColorStop(0.5, mixHex('#ffffff', '#ffd25a', 0.55));
  borderGrad.addColorStop(1, mixHex('#4b86ff', '#ffd25a', Math.max(0.35, pulse)));
  ctx.lineWidth = 2.6 + pulse * 2.2;
  rr(ctx, x, y, w, h, h / 2);
  ctx.strokeStyle = borderGrad;
  ctx.stroke();

  // 左侧 AI 徽章
  const chipW = 92, chipH = 56;
  const cx0 = x + 30, cy0 = y + (h - chipH) / 2;
  rr(ctx, cx0, cy0, chipW, chipH, 28);
  ctx.fillStyle = rgba('#60e6ff', 0.16);
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = rgba('#60e6ff', 0.68);
  ctx.stroke();
  text(ctx, 'AI', cx0 + chipW / 2, y + h / 2 + 2, {
    size: 32, font: FONT.wide, weight: 900, color: '#7ce8ff', align: 'center', base: 'middle',
  });

  const fs = 50;
  const tx = cx0 + chipW + 26, ty = y + h / 2 + 2;
  if (!typed && placeholder) {
    text(ctx, placeholder, tx, ty, { size: fs, font: FONT.sans, weight: 700, color: PAL.dim, alpha: 0.45, base: 'middle' });
  }
  const tw = measure(ctx, typed, { size: fs, font: FONT.sans, weight: 700 });
  text(ctx, typed, tx, ty, { size: fs, font: FONT.sans, weight: 800, color: '#ffffff', base: 'middle' });

  if (caret && Math.floor(t * 3.4) % 2 === 0) {
    ctx.fillStyle = PAL.gold;
    ctx.shadowColor = PAL.gold;
    ctx.shadowBlur = 10;
    ctx.fillRect(tx + tw + 8, ty - fs * 0.48, 5, fs * 0.96);
    ctx.shadowBlur = 0;
  }

  // 右侧金色「↵ 生成」发射按钮
  const btnW = 166, btnH = h * 0.64;
  const kx = x + w - btnW - 22;
  const ky = y + (h - btnH) / 2;
  rr(ctx, kx, ky, btnW, btnH, btnH / 2);
  const btnG = ctx.createLinearGradient(kx, ky, kx + btnW, ky + btnH);
  btnG.addColorStop(0, mixHex('#ffd25a', '#ffffff', pulse * 0.45));
  btnG.addColorStop(1, mixHex('#ff9d3b', '#ffd25a', pulse * 0.5));
  ctx.fillStyle = btnG;
  ctx.shadowColor = rgba(PAL.gold, 0.35 + pulse * 0.5);
  ctx.shadowBlur = 18 + pulse * 20;
  ctx.fill();
  ctx.shadowBlur = 0;

  text(ctx, `↵ ${btnLabel}`, kx + btnW / 2, y + h / 2 + 2, {
    size: 36, font: FONT.sans, weight: 900, color: '#070e1d', align: 'center', base: 'middle', ls: 2,
  });

  ctx.restore();
  return tx + tw;
}

/** 极简大徽章（1px 镜面质感，用于 S5 旗舰宿主名 / S4 PASS 印章） */
export function bigBadge(ctx, x, y, label, {
  size = 54, font = FONT.sans, weight = 900, padX = 40, h = 92,
  borderColor = PAL.gold, fillColor = 'rgba(7, 13, 28, 0.84)', textColor = PAL.ink,
  alpha = 1, scale = 1, align = 'center', radius = 20, dotColor = null,
} = {}) {
  if (alpha <= 0.005) return 0;
  const dotSpace = dotColor ? 26 : 0;
  const tw = measure(ctx, label, { size, font, weight });
  const w = tw + padX * 2 + dotSpace;
  const x0 = align === 'center' ? -w / 2 : align === 'right' ? -w : 0;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (scale !== 1) ctx.scale(scale, scale);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.54)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  rr(ctx, x0, -h / 2, w, h, radius);
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  ctx.lineWidth = 2.2;
  ctx.strokeStyle = borderColor;
  ctx.stroke();

  if (dotColor) {
    ctx.fillStyle = dotColor;
    ctx.shadowColor = dotColor;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(x0 + padX + 6, 0, 7, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  text(ctx, label, x0 + padX + dotSpace + tw / 2, 3, { size, font, weight, color: textColor, align: 'center', base: 'middle' });
  ctx.restore();
  return w;
}

/** 兼容旧版 kineticAnchor（如有调用则自动使用极简无框归位） */
export function kineticAnchor(ctx, bt, opts = {}) {
  const a = editorialLockup(ctx, bt, {
    from: opts.from,
    to: opts.to,
    num: opts.num || '',
    title: opts.title || '',
    subtitle: opts.cornerTag || '',
    accent: opts.accent || PAL.gold,
    position: 'top-left',
  });
  return { dockE: a, active: a > 0 };
}

export function dot(ctx, x, y, r, color, glow = 0) {
  ctx.save();
  if (glow > 0) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.restore();
}

export function pixelArt(ctx, rows, palette, x, y, px, { alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const c = palette[row[i]];
      if (!c) continue;
      ctx.fillStyle = c;
      ctx.fillRect(x + i * px, y + j * px, px + 0.5, px + 0.5);
    }
  });
  ctx.restore();
}

export function titleInOut(bt, bStart, bEnd, fadeIn = 0.35, fadeOut = 0.35) {
  if (bt < bStart || bt > bEnd) return { alpha: 0, scale: 1, yOff: 0 };
  const pIn = sat((bt - bStart) / fadeIn);
  const pOut = sat((bEnd - bt) / fadeOut);
  const alpha = Math.min(expoOut(pIn), pOut);
  const scale = lerp(1.08, 1.0, expoOut(pIn));
  const yOff = (1 - expoOut(pIn)) * 18;
  return { alpha, scale, yOff };
}

/**
 * 纯正 Minecraft 物品属性悬浮提示框（深紫黑半透底 + 紫罗兰双层内框 + 传说装备词条）
 */
export function mcItemTooltip(ctx, x, y, title, lines = [], {
  alpha = 1, scale = 1, titleColor = PAL.gold, align = 'left',
} = {}) {
  if (alpha <= 0.01) return;
  const padX = 28, padY = 20;
  const titleSz = 34, lineSz = 25;
  let maxW = measure(ctx, title, { size: titleSz, font: FONT.sans, weight: 900, ls: 1 });
  for (const ln of lines) {
    const str = typeof ln === 'string' ? ln : ln.text;
    const lw = measure(ctx, str, { size: lineSz, font: FONT.sans, weight: 700, ls: 0.8 });
    if (lw > maxW) maxW = lw;
  }
  const w = maxW + padX * 2;
  const h = padY * 2 + titleSz + (lines.length ? 12 + lines.length * (lineSz + 10) : 0);
  const x0 = align === 'center' ? -w / 2 : align === 'right' ? -w : 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (scale !== 1) ctx.scale(scale, scale);

  // 经典 MC 深紫黑外框 + 紫罗兰渐变内细框
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  rr(ctx, x0, 0, w, h, 8);
  ctx.fillStyle = 'rgba(16, 4, 24, 0.93)';
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  const gBorder = ctx.createLinearGradient(0, 0, 0, h);
  gBorder.addColorStop(0, '#8b5cf6');
  gBorder.addColorStop(0.5, '#5000ff');
  gBorder.addColorStop(1, '#28007f');
  rr(ctx, x0 + 3, 3, w - 6, h - 6, 5);
  ctx.strokeStyle = gBorder;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  let cy = padY + titleSz * 0.5;
  text(ctx, title, x0 + padX, cy, {
    size: titleSz, font: FONT.sans, weight: 900, color: titleColor, align: 'left', base: 'middle', ls: 1,
  });

  if (lines.length) {
    cy += titleSz * 0.5 + 10;
    ctx.fillStyle = 'rgba(168, 85, 247, 0.34)';
    ctx.fillRect(x0 + padX, cy, w - padX * 2, 1.5);
    cy += 14 + lineSz * 0.45;
    lines.forEach((ln) => {
      const str = typeof ln === 'string' ? ln : ln.text;
      const col = typeof ln === 'string' ? '#cbd5e1' : (ln.color || '#cbd5e1');
      text(ctx, str, x0 + padX, cy, {
        size: lineSz, font: FONT.sans, weight: 700, color: col, align: 'left', base: 'middle', ls: 0.8,
      });
      cy += lineSz + 10;
    });
  }
  ctx.restore();
}

/**
 * 纯正 Minecraft 龙裔护甲值条（10 枚像素护盾图标逐格点亮 + 满甲流光闪耀！）
 */
export function mcArmorBar(ctx, rightX, y, filled, {
  alpha = 1, flashP = 0, fullP = 0, t = 0,
} = {}) {
  if (alpha <= 0.01) return;
  const count = 10;
  const sz = 30, gap = 8;
  const rowW = count * sz + (count - 1) * gap;
  const boxW = rowW + 46;
  const boxH = 92;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(rightX, y);

  // 轻透深蓝镜面玻璃托底（确保在明亮草地上 100% 清晰锐利）
  ctx.shadowColor = 'rgba(2, 6, 16, 0.52)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  rr(ctx, -boxW, -boxH / 2, boxW, boxH, 16);
  ctx.fillStyle = 'rgba(7, 13, 28, 0.78)';
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.lineWidth = fullP > 0.05 ? 2.2 : 1.5;
  ctx.strokeStyle = fullP > 0.05 ? rgba(PAL.gold, 0.85) : rgba('#66e0ff', 0.48);
  ctx.stroke();

  // 顶部信息行（精简短标，确保与右侧 20 / 20 保留充裕留白，绝不碰字！）
  const label = filled >= 10 ? '龙裔满甲 · MAX' : '护甲值 ARMOR';
  text(ctx, label, -boxW + 22, -22, {
    size: 22, font: FONT.sans, weight: 900, color: filled >= 10 ? PAL.gold : '#8be8ff', align: 'left', base: 'middle', ls: 1.5,
  });
  text(ctx, `${filled * 2} / 20`, -22, -22, {
    size: 24, font: FONT.mono, weight: 700, color: filled >= 10 ? '#fff3c4' : '#e2e8f0', align: 'right', base: 'middle',
  });

  // 10 枚像素风护甲盾牌图标
  const xStart = -22 - rowW;
  const iy = 16;
  for (let i = 0; i < count; i++) {
    const on = i < filled;
    const ix = xStart + i * (sz + gap) + sz / 2;
    const isFresh = on && i >= filled - 3 && flashP > 0.05;
    const sheen = fullP > 0.05 ? Math.max(0, Math.sin((t * 7.5 - i * 0.42))) * fullP : 0;
    const sc = 1 + (isFresh ? flashP * 0.24 : 0) + sheen * 0.12;

    ctx.save();
    ctx.translate(ix, iy);
    ctx.scale(sc, sc);

    // 经典 MC 护胸/盾牌轮廓
    ctx.beginPath();
    ctx.moveTo(-12, -11);
    ctx.lineTo(-4, -11);
    ctx.lineTo(-2, -7);
    ctx.lineTo(2, -7);
    ctx.lineTo(4, -11);
    ctx.lineTo(12, -11);
    ctx.lineTo(13, 0);
    ctx.lineTo(8, 10);
    ctx.lineTo(0, 13);
    ctx.lineTo(-8, 10);
    ctx.lineTo(-13, 0);
    ctx.closePath();

    if (on) {
      const g = ctx.createLinearGradient(0, -12, 0, 13);
      if (filled >= 10) {
        g.addColorStop(0, sheen > 0.4 ? '#ffffff' : '#fff0b3');
        g.addColorStop(0.45, '#66e0ff');
        g.addColorStop(1, '#3b82f6');
      } else {
        g.addColorStop(0, '#c8f5ff');
        g.addColorStop(0.5, '#60d6ff');
        g.addColorStop(1, '#2563eb');
      }
      ctx.fillStyle = g;
      ctx.shadowColor = filled >= 10 ? PAL.gold : '#60e6ff';
      ctx.shadowBlur = isFresh || sheen > 0.3 ? 14 : 6;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = filled >= 10 ? '#ffe89c' : '#e0f7ff';
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(30, 41, 59, 0.85)';
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

/**
 * 纯正 Minecraft 末影龙紫色 Boss 血条（10 段刻度 + 受伤白闪震动 + 红色延迟扣血尾迹 + 暴击飘字！）
 */
export function mcBossBar(ctx, title, ratio, trailRatio, {
  cx = CX, y = 104, w = 440, alpha = 1, hurtFlash = 0, shakeX = 0, shakeY = 0, dmgPop = 0,
} = {}) {
  if (alpha <= 0.01) return;
  const h = 16;
  const x0 = -w / 2;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx + shakeX, y + shakeY);

  // 柔暗描边与阴影确保 Boss 名在明亮爆炸帧中依然 100% 锐利可读
  cinemaTitle(ctx, title, 0, -24, {
    size: 26, font: FONT.sans, weight: 900,
    color: hurtFlash > 0.2 ? '#ffe4e6' : '#f5d0fe',
    align: 'center', base: 'middle', ls: 2.5, shadowAlpha: 0.88, strokeWidth: 3.0,
  });

  // 外框底槽
  ctx.shadowColor = hurtFlash > 0.15 ? 'rgba(255, 70, 110, 0.65)' : 'rgba(192, 38, 211, 0.45)';
  ctx.shadowBlur = 18;
  rr(ctx, x0 - 4, -h / 2 - 4, w + 8, h + 8, 6);
  ctx.fillStyle = 'rgba(18, 6, 28, 0.88)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = hurtFlash > 0.2 ? '#ff6b81' : 'rgba(232, 121, 249, 0.72)';
  ctx.stroke();

  // 延迟红色扣血尾迹
  const tw = Math.max(0, w * sat(trailRatio));
  if (tw > 1) {
    rr(ctx, x0, -h / 2, tw, h, 3);
    ctx.fillStyle = '#fb7185';
    ctx.fill();
  }

  // 主紫色 MC Boss 血条
  const fw = Math.max(0, w * sat(ratio));
  if (fw > 1) {
    const bg = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    bg.addColorStop(0, hurtFlash > 0.25 ? '#ffffff' : '#f0abfc');
    bg.addColorStop(0.45, hurtFlash > 0.25 ? '#fecdd3' : '#d946ef');
    bg.addColorStop(1, '#86198f');
    rr(ctx, x0, -h / 2, fw, h, 3);
    ctx.fillStyle = bg;
    ctx.fill();
  }

  // 经典 MC 10 段分割刻线
  ctx.fillStyle = 'rgba(16, 4, 24, 0.65)';
  for (let i = 1; i < 10; i++) {
    ctx.fillRect(x0 + (w * i) / 10 - 1, -h / 2, 2, h);
  }

  // 暴击命中飘字
  if (dmgPop > 0.01) {
    const dp = sat(dmgPop);
    const popY = 26 + (1 - expoOut(sat(dp * 3))) * 10 - dp * 14;
    const popA = Math.min(sat(dp * 6), sat((1 - dp) * 2.5));
    cinemaTitle(ctx, '⚡ -58% 暴击命中!', 0, popY, {
      size: 28, color: '#ffe066', accent: '#ff5277', alpha: popA, ls: 1.5, shadowAlpha: 0.82, strokeWidth: 2.5,
    });
  }
  ctx.restore();
}

/**
 * S5 星夜附魔圣殿：带空间引导线的旗舰宿主锚定铭牌（精准连线至对应 3D 符文灯塔！）
 */
export function anchoredHostTag(ctx, x, y, targetX, targetY, label, {
  accent = PAL.gold, alpha = 1, scale = 1, align = 'left',
} = {}) {
  if (alpha <= 0.01) return;
  const fs = 40;
  const h = 72;
  const padX = 28;
  const dotSpace = 22;
  const tw = measure(ctx, label, { size: fs, font: FONT.sans, weight: 900, ls: 1 });
  const w = tw + padX * 2 + dotSpace;
  const x0 = align === 'right' ? x - w : x;
  const anchorX = align === 'right' ? x0 : x0 + w;

  ctx.save();
  ctx.globalAlpha = alpha;

  // 精致折线引导至 3D 符文灯塔顶端发光水晶
  const midX = lerp(anchorX, targetX, 0.45);
  const gLine = ctx.createLinearGradient(anchorX, y, targetX, targetY);
  gLine.addColorStop(0, rgba(accent, 0.90));
  gLine.addColorStop(1, rgba(accent, 0.35));
  ctx.strokeStyle = gLine;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(anchorX, y);
  ctx.lineTo(midX, y);
  ctx.lineTo(targetX, targetY);
  ctx.stroke();

  // 目标端菱形微光准星
  ctx.save();
  ctx.translate(targetX, targetY);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 14;
  ctx.fillRect(-5, -5, 10, 10);
  ctx.restore();

  // 悬浮磨砂星辉宿主卡片
  ctx.save();
  ctx.translate(x0 + w / 2, y);
  if (scale !== 1) ctx.scale(scale, scale);

  ctx.shadowColor = 'rgba(2, 6, 18, 0.55)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  rr(ctx, -w / 2, -h / 2, w, h, 14);
  ctx.fillStyle = 'rgba(7, 13, 30, 0.80)';
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  // 左侧/右侧主色能量细条 + 镜面边
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = rgba(accent, 0.78);
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.shadowColor = accent;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(-w / 2 + padX + 5, 0, 6, 0, TAU);
  ctx.fill();
  ctx.shadowBlur = 0;

  text(ctx, label, -w / 2 + padX + dotSpace, 2, {
    size: fs, font: FONT.sans, weight: 900, color: '#ffffff', align: 'left', base: 'middle', ls: 1,
  });
  ctx.restore();

  ctx.restore();
}

/**
 * S5 开发者一键收藏命令行胶囊（$ npx github:newstarbar/ModCrafting#release install --auto ▌）
 */
export function terminalPill(ctx, cx, y, cmd, { alpha = 1, t = 0 } = {}) {
  if (alpha <= 0.01) return;
  const fs = 28;
  const promptW = measure(ctx, '$ ', { size: fs, font: FONT.mono, weight: 700 });
  const cmdW = measure(ctx, cmd, { size: fs, font: FONT.mono, weight: 700 });
  const padX = 30;
  const w = promptW + cmdW + padX * 2 + 22;
  const h = 56;
  const x0 = cx - w / 2;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(2, 6, 18, 0.72)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  rr(ctx, x0, y - h / 2, w, h, 14);
  ctx.fillStyle = 'rgba(4, 9, 22, 0.90)';
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = rgba('#7dd3fc', 0.58);
  ctx.stroke();

  text(ctx, '$', x0 + padX, y + 1, {
    size: fs, font: FONT.mono, weight: 700, color: PAL.green, align: 'left', base: 'middle',
  });
  text(ctx, cmd, x0 + padX + promptW, y + 1, {
    size: fs, font: FONT.mono, weight: 700, color: '#dbeafe', align: 'left', base: 'middle',
  });

  if (Math.floor(t * 3.2) % 2 === 0) {
    ctx.fillStyle = PAL.gold;
    ctx.fillRect(x0 + padX + promptW + cmdW + 8, y - 13, 10, 26);
  }
  ctx.restore();
}

export function hud() {}
