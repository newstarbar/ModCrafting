// 2D 电影级动态排版引擎 v15（居中一眼破题 → 丝滑归位角标锚定，彻底消除抽离感与四周空洞！）：
// 核心组件：
//   - kineticAnchor()：先在画面中央用极简 1 行大字（6–9字，0.3秒扫清！）高能破题（仅配轻透景深压暗，3D 世界保持鲜活），
//     随后同一个标题平滑缩放位移至左上角固定成磨砂玻璃角标，同时右上角呼应浮现简洁场景标签 + 极细四角电影取景框！
//     文画既错开主焦点，又 100% 连续不抽离，四周不再空洞！
//   - cinemaFrameTicks()：克制的电影四角极细取景线，自然收束 16:9 画面边缘。
//   - cornerPill()：干净锐利的单行角标胶囊（>= 44px）。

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

/** 电影级锐利巨字标题 */
export function cinemaTitle(ctx, str, x, y, {
  size = 84, font = FONT.display, weight = 900, color = PAL.ink, accent = null,
  align = 'center', base = 'middle', alpha = 1, ls = 3, scale = 1,
  shadowAlpha = 0.62, strokeWidth = 0,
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

  ctx.shadowColor = `rgba(4, 9, 20, ${shadowAlpha})`;
  ctx.shadowBlur = Math.max(14, size * 0.24);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.max(5, size * 0.08);
  if (strokeWidth > 0) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = strokeWidth;
    ctx.strokeStyle = 'rgba(5, 10, 22, 0.78)';
    ctx.strokeText(str, 0, 0);
  }
  ctx.fillStyle = color;
  ctx.fillText(str, 0, 0);

  if (accent) {
    ctx.shadowColor = accent;
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 0;
    ctx.globalAlpha = alpha * 0.28;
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

/** 轻透景深暗幕（仅在居中破题 0.6s 柔和压暗中心对比度，绝不做死黑 PPT 定格页！） */
export function drawLightVeil(ctx, alpha, { accent = PAL.gold, dim = 0.36, y = CY } = {}) {
  if (alpha <= 0.004) return;
  ctx.save();
  const rad = ctx.createRadialGradient(CX, y, 40, CX, y, 920);
  rad.addColorStop(0.0, `rgba(5, 10, 22, ${(dim * 1.15 * alpha).toFixed(4)})`);
  rad.addColorStop(0.55, `rgba(5, 10, 22, ${(dim * 0.72 * alpha).toFixed(4)})`);
  rad.addColorStop(1.0, `rgba(4, 8, 18, ${(dim * 0.28 * alpha).toFixed(4)})`);
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(CX, y, 10, CX, y, 520);
  glow.addColorStop(0, rgba(accent, 0.14 * alpha));
  glow.addColorStop(1, rgba(accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/** 极简克制的四角电影取景框细线（自然收束 16:9 四周虚空边缘，绝不杂乱！） */
export function cinemaFrameTicks(ctx, alpha = 0.35, color = '#ffffff') {
  if (alpha <= 0.01) return;
  const m = 42, len = 28;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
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

/** 干净锐利的单行磨砂角标胶囊（用于右上角 / 左下角实时场景标注，确保画面不空且一眼懂！） */
export function cornerPill(ctx, label, x, y, {
  align = 'right',
  accent = PAL.gold,
  textColor = PAL.ink,
  size = 42,
  alpha = 1,
  scale = 1,
  dotOn = true,
  h = 74,
  padX = 30,
} = {}) {
  if (alpha <= 0.006 || !label) return 0;
  const dotSpace = dotOn ? 24 : 0;
  const tw = measure(ctx, label, { size, font: FONT.sans, weight: 900, ls: 2 });
  const w = tw + padX * 2 + dotSpace;
  const x0 = align === 'right' ? -w : align === 'center' ? -w / 2 : 0;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (scale !== 1) ctx.scale(scale, scale);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
  ctx.shadowBlur = 20;
  ctx.shadowOffsetY = 6;
  rr(ctx, x0, -h / 2, w, h, 16);
  ctx.fillStyle = 'rgba(7, 13, 28, 0.78)';
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  ctx.lineWidth = 2.2;
  ctx.strokeStyle = rgba(accent, 0.72);
  ctx.stroke();

  if (dotOn) {
    ctx.fillStyle = accent;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(x0 + padX + 5, 0, 7, 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  text(ctx, label, x0 + padX + dotSpace, 2, {
    size, font: FONT.sans, weight: 900, color: textColor, align: 'left', base: 'middle', ls: 2,
  });
  ctx.restore();
  return w;
}

/**
 * 居中一眼破题 → 平滑归位左上角锚定（v15 核心连续排版引擎！）：
 *   1. [from .. dockAt]（约 0.55–0.70s）：仅 1 行简明大字（6–9 字，一眼扫清！）伴随光刃横切在画面中央亮相，
 *      背景仅轻透压暗（dim≈0.36），3D 世界保持鲜活运动，绝无 PPT 黑屏抽离感！
 *   2. [dockAt .. dockAt + dockDur]（约 0.28s）：同一个标题丝滑缩小并滑行至左上角，背景渐显精致磨砂玻璃底 + 主题色竖条！
 *   3. [dockAt + dockDur .. to]：标题稳驻左上角，同时右上角呼应淡入简洁动态标签（cornerTag），
 *      既让中央 100% 爽看 3D 特效，又彻底填满画面四周虚空，让观众全程清晰知道自己在看什么！
 */
export function kineticAnchor(ctx, bt, {
  from,
  dockAt,
  dockDur = 0.56,
  to,
  num = '',
  title = '',
  accent = PAL.gold,
  titleColor = PAL.ink,
  cornerTag = '',
  cornerColor = accent,
  dim = 0.36,
  baseSize = 104,
  dockScale = 0.48,
  centerY = 505,
  inDur = 0.32,
  outDur = 0.26,
  showTicks = true,
} = {}) {
  if (bt < from || bt > to) return { dockE: 0, active: false };

  const pIn = sat((bt - from) / inDur);
  const eIn = expoOut(pIn);
  const pOut = sat((to - bt) / outDur);
  const eOut = eout(pOut, 2.0);
  const dockP = sat((bt - dockAt) / dockDur);
  const dockE = eio(dockP, 2.6);

  // 1. 轻透景深压暗：居中亮相时托出巨字，随着滑向左上角丝滑消散至 0！
  const veilA = eIn * (1 - dockE) * eOut;
  if (veilA > 0.01 && dim > 0) {
    drawLightVeil(ctx, veilA, { accent, dim, y: centerY });
  }

  // 2. 四角极细电影取景框（随归位优雅浮现，优雅收束 16:9 画面边缘）
  if (showTicks) {
    cinemaFrameTicks(ctx, 0.30 * eIn * eOut, '#e8f2ff');
  }

  // 3. 计算「居中状态」与「左上角归位状态」的精确几何中心，保证 100% 连续平滑无跳变！
  const hasNum = Boolean(num);
  const numGap = hasNum ? 24 : 0;
  const numBoxW = hasNum ? 92 : 0;
  const tw = measure(ctx, title, { size: baseSize, font: FONT.display, weight: 900, ls: 4 });
  const contentW = numBoxW + numGap + tw;
  const pillPadL = hasNum ? 56 : 64;
  const pillPadR = 44;
  const pillW = contentW + pillPadL + pillPadR;
  const pillH = baseSize * 1.48;

  // 居中锚点 → 左上角锚点 (左边距固定 62px，顶中心固定 96px)
  const dockCX = 62 + (pillW * dockScale) / 2;
  const dockCY = 96;
  const curCX = lerp(CX, dockCX, dockE);
  const curCY = lerp(centerY + (1 - eIn) * 32, dockCY, dockE) - (1 - eOut) * 36;
  const curScale = lerp(lerp(1.12, 1.0, eIn), dockScale, dockE);
  const envA = Math.min(sat(pIn * 2.5), eOut);

  ctx.save();
  ctx.globalAlpha = envA;
  ctx.translate(curCX, curCY);
  ctx.scale(curScale, curScale);

  // 3a. 归位时平滑浮现的磨砂玻璃胶囊底 + 左侧发光主题色能量竖条
  if (dockE > 0.02) {
    ctx.save();
    ctx.globalAlpha = envA * dockE;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    rr(ctx, -pillW / 2, -pillH / 2, pillW, pillH, 28);
    ctx.fillStyle = 'rgba(7, 13, 28, 0.80)';
    ctx.fill();
    ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    ctx.lineWidth = 4;
    ctx.strokeStyle = rgba(accent, 0.78);
    ctx.stroke();

    // 左侧醒目主题色竖杠
    ctx.fillStyle = accent;
    rr(ctx, -pillW / 2 + 16, -pillH * 0.30, 12, pillH * 0.60, 6);
    ctx.fill();
    ctx.restore();
  }

  // 3b. 居中破题瞬间：锐利主题色光刃横线（随滑行归位优雅收起！）
  const slashA = eIn * (1 - sat(dockP * 1.5)) * eOut;
  if (slashA > 0.01) {
    const sw = lerp(60, contentW + 140, eIn);
    const sy = baseSize * 0.62;
    ctx.save();
    ctx.globalAlpha = slashA;
    const g = ctx.createLinearGradient(-sw / 2, sy, sw / 2, sy);
    g.addColorStop(0.0, rgba(accent, 0));
    g.addColorStop(0.18, accent);
    g.addColorStop(0.5, '#ffffff');
    g.addColorStop(0.82, accent);
    g.addColorStop(1.0, rgba(accent, 0));
    ctx.shadowColor = accent;
    ctx.shadowBlur = 22;
    ctx.fillStyle = g;
    ctx.fillRect(-sw / 2, sy - 3, sw, 6);
    ctx.restore();
  }

  // 3c. 居中状态严格几何居中 → 归位状态自动避开左侧能量竖条
  const startX = lerp(-contentW / 2, -pillW / 2 + pillPadL, dockE);
  if (hasNum) {
    const nx = startX + numBoxW / 2;
    ctx.save();
    rr(ctx, startX, -38, numBoxW, 76, 16);
    ctx.fillStyle = accent;
    ctx.fill();
    text(ctx, num, nx, 3, {
      size: 50, font: FONT.wide, weight: 900, color: '#070e1d', align: 'center', base: 'middle',
    });
    ctx.restore();
  }

  cinemaTitle(ctx, title, startX + numBoxW + numGap, 4, {
    size: baseSize,
    color: titleColor,
    accent: dockE < 0.5 ? accent : null,
    align: 'left',
    base: 'middle',
    alpha: 1,
    ls: 4,
    strokeWidth: lerp(5, 3, dockE),
    shadowAlpha: 0.64,
  });

  ctx.restore();

  // 4. 右上角呼应角标（在主标题滑向左上角过半时顺滑浮现，对称收束画面边缘！）
  if (cornerTag && dockP > 0.35) {
    const cp = sat((dockP - 0.35) / 0.65);
    const ce = expoOut(cp);
    cornerPill(ctx, cornerTag, W - 62 + (1 - ce) * 32, 96, {
      align: 'right',
      accent: cornerColor,
      textColor: PAL.ink,
      size: 42,
      alpha: ce * eOut,
      dotOn: true,
    });
  }

  return { dockE, active: true };
}

/** 精致暗色磨砂玻璃输入框（S0 开场专用） */
export function glassPrompt(ctx, x, y, w, h, typed, { caret = true, t = 0, pulse = 0, placeholder = '' } = {}) {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 16;
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(8, 13, 26, 0.88)';
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  const borderGrad = ctx.createLinearGradient(x, y, x, y + h);
  borderGrad.addColorStop(0, mixHex('#88b8ff', '#ffd25a', Math.max(0.28, pulse)));
  borderGrad.addColorStop(1, mixHex('#3b5998', '#ffd25a', pulse));
  ctx.lineWidth = 3 + pulse * 2.0;
  ctx.strokeStyle = borderGrad;
  ctx.stroke();

  const fs = 52;
  const tx = x + 64, ty = y + h / 2 + 2;
  if (!typed && placeholder) {
    text(ctx, placeholder, tx, ty, { size: fs, font: FONT.sans, weight: 700, color: PAL.dim, alpha: 0.45, base: 'middle' });
  }
  const tw = measure(ctx, typed, { size: fs, font: FONT.sans, weight: 700 });
  text(ctx, typed, tx, ty, { size: fs, font: FONT.sans, weight: 700, color: PAL.ink, base: 'middle' });

  if (caret && Math.floor(t * 3.0) % 2 === 0) {
    ctx.fillStyle = PAL.gold;
    ctx.fillRect(tx + tw + 8, ty - fs * 0.5, 5, fs * 1.0);
  }

  const ks = h * 0.58;
  const kx = x + w - ks - (h - ks) / 2 - 4;
  const ky = y + (h - ks) / 2;
  rr(ctx, kx, ky, ks, ks, 18);
  ctx.fillStyle = mixHex('#1e2c4d', '#ffd25a', pulse);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.strokeStyle = pulse > 0.35 ? '#08101f' : PAL.ink;
  ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  const ax = kx + ks * 0.65, ay = ky + ks * 0.5;
  ctx.moveTo(ax, ay - ks * 0.18); ctx.lineTo(ax, ay + ks * 0.14); ctx.lineTo(ax - ks * 0.40, ay + ks * 0.14);
  ctx.moveTo(ax - ks * 0.25, ay - ks * 0.02); ctx.lineTo(ax - ks * 0.40, ay + ks * 0.14); ctx.lineTo(ax - ks * 0.25, ay + ks * 0.30);
  ctx.stroke();
  ctx.restore();
  return tx + tw;
}

/** 极简大徽章（用于 S5 旗舰宿主名 / S4 PASS 印章等 >= 52px 视觉印章） */
export function bigBadge(ctx, x, y, label, {
  size = 58, font = FONT.sans, weight = 900, padX = 42, h = 100,
  borderColor = PAL.gold, fillColor = 'rgba(8, 13, 26, 0.88)', textColor = PAL.ink,
  alpha = 1, scale = 1, align = 'center', radius = 22,
} = {}) {
  if (alpha <= 0.005) return 0;
  const tw = measure(ctx, label, { size, font, weight });
  const w = tw + padX * 2;
  const x0 = align === 'center' ? -w / 2 : align === 'right' ? -w : 0;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  if (scale !== 1) ctx.scale(scale, scale);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  rr(ctx, x0, -h / 2, w, h, radius);
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  ctx.lineWidth = 3;
  ctx.strokeStyle = borderColor;
  ctx.stroke();
  text(ctx, label, x0 + w / 2, 3, { size, font, weight, color: textColor, align: 'center', base: 'middle' });
  ctx.restore();
  return w;
}

/** 圆点 */
export function dot(ctx, x, y, r, color, glow = 0) {
  ctx.save();
  if (glow > 0) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.restore();
}

/** 像素画绘制 */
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

/** 电影级平滑标题条入场辅助 */
export function titleInOut(bt, bStart, bEnd, fadeIn = 0.35, fadeOut = 0.35) {
  if (bt < bStart || bt > bEnd) return { alpha: 0, scale: 1, yOff: 0 };
  const pIn = sat((bt - bStart) / fadeIn);
  const pOut = sat((bEnd - bt) / fadeOut);
  const alpha = Math.min(expoOut(pIn), pOut);
  const scale = lerp(1.08, 1.0, expoOut(pIn));
  const yOff = (1 - expoOut(pIn)) * 18;
  return { alpha, scale, yOff };
}

/** 兼容空占位：不绘制底部细碎进度条 */
export function hud() {}
