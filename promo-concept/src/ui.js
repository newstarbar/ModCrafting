// 2D 电影级排版工具 v12（极简少字大片风）：
// 全面采用厚重锐利思源黑体 900 + Unbounded 900，使用干净偏移软阴影替代糊屏霓虹青色大光晕，移除冗余底部字幕与进度条。

import { lerp, sat, expoOut, backOut, mixHex, FONT, PAL, TAU } from './gfx.js';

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

/**
 * 电影级锐利巨字标题（无糊屏青色光晕！采用柔和深色立体投影 + 清晰外轮廓保护，确保晴空/暗夜都如刀刻般清晰）
 */
export function cinemaTitle(ctx, str, x, y, {
  size = 84, font = FONT.display, weight = 900, color = PAL.ink, accent = null,
  align = 'center', base = 'middle', alpha = 1, ls = 3, scale = 1,
  shadowAlpha = 0.58, strokeWidth = 0,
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

  // 深色柔和物理投影（确保亮蓝天背景下白字依然有极强可读性）
  ctx.shadowColor = `rgba(4, 9, 20, ${shadowAlpha})`;
  ctx.shadowBlur = Math.max(12, size * 0.22);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.max(4, size * 0.08);
  if (strokeWidth > 0) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = strokeWidth;
    ctx.strokeStyle = 'rgba(6, 11, 24, 0.72)';
    ctx.strokeText(str, 0, 0);
  }
  ctx.fillStyle = color;
  ctx.fillText(str, 0, 0);

  // 可选微弱精致主题色内辉
  if (accent) {
    ctx.shadowColor = accent;
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 0;
    ctx.globalAlpha = alpha * 0.25;
    ctx.fillText(str, 0, 0);
  }
  ctx.restore();
}

/** 兼容别称 */
export function glowText(ctx, str, x, y, opts = {}) {
  return cinemaTitle(ctx, str, x, y, {
    ...opts,
    weight: opts.weight || 900,
    base: opts.base || 'alphabetic',
    accent: opts.glow || null,
  });
}

/** 精致暗色磨砂玻璃输入框（S0 开场专用） */
export function glassPrompt(ctx, x, y, w, h, typed, { caret = true, t = 0, pulse = 0, placeholder = '' } = {}) {
  ctx.save();
  // 柔和外投影
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 16;
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(10, 15, 28, 0.84)';
  ctx.fill();
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

  // 精致双层描边（顶部微亮金属反光感）
  const borderGrad = ctx.createLinearGradient(x, y, x, y + h);
  borderGrad.addColorStop(0, mixHex('#7aa8ff', '#ffd25a', pulse));
  borderGrad.addColorStop(1, 'rgba(122, 168, 255, 0.25)');
  ctx.lineWidth = 2.5 + pulse * 1.5;
  ctx.strokeStyle = borderGrad;
  ctx.stroke();

  const fs = 52;
  const tx = x + 64, ty = y + h / 2 + 2;
  if (!typed && placeholder) {
    text(ctx, placeholder, tx, ty, { size: fs, font: FONT.sans, weight: 700, color: PAL.dim, alpha: 0.45, base: 'middle' });
  }
  const tw = measure(ctx, typed, { size: fs, font: FONT.sans, weight: 700 });
  text(ctx, typed, tx, ty, { size: fs, font: FONT.sans, weight: 700, color: PAL.ink, base: 'middle' });

  if (caret && Math.floor(t * 2.5) % 2 === 0) {
    ctx.fillStyle = PAL.gold;
    ctx.fillRect(tx + tw + 8, ty - fs * 0.5, 4.5, fs * 1.0);
  }

  // 右侧回车键帽
  const ks = h * 0.58;
  const kx = x + w - ks - (h - ks) / 2 - 4;
  const ky = y + (h - ks) / 2;
  rr(ctx, kx, ky, ks, ks, 18);
  ctx.fillStyle = mixHex('#1a2540', '#ffd25a', pulse);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.strokeStyle = pulse > 0.4 ? '#08101f' : PAL.ink;
  ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  const ax = kx + ks * 0.65, ay = ky + ks * 0.5;
  ctx.moveTo(ax, ay - ks * 0.18); ctx.lineTo(ax, ay + ks * 0.14); ctx.lineTo(ax - ks * 0.40, ay + ks * 0.14);
  ctx.moveTo(ax - ks * 0.25, ay - ks * 0.02); ctx.lineTo(ax - ks * 0.40, ay + ks * 0.14); ctx.lineTo(ax - ks * 0.25, ay + ks * 0.30);
  ctx.stroke();
  ctx.restore();
  return tx + tw;
}

/** 极简大徽章（仅用于 S5 旗舰宿主名 / S4 实机 PASS 等 >= 56px 视觉印章） */
export function bigBadge(ctx, x, y, label, {
  size = 60, font = FONT.sans, weight = 900, padX = 44, h = 104,
  borderColor = PAL.gold, fillColor = 'rgba(8, 13, 26, 0.86)', textColor = PAL.ink,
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
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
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

/** 电影级平滑标题条入场辅助（自动计算缩放与透明） */
export function titleInOut(bt, bStart, bEnd, fadeIn = 0.35, fadeOut = 0.35) {
  if (bt < bStart || bt > bEnd) return { alpha: 0, scale: 1, yOff: 0 };
  const pIn = sat((bt - bStart) / fadeIn);
  const pOut = sat((bEnd - bt) / fadeOut);
  const alpha = Math.min(expoOut(pIn), pOut);
  const scale = lerp(1.08, 1.0, expoOut(pIn));
  const yOff = (1 - expoOut(pIn)) * 18;
  return { alpha, scale, yOff };
}

/** 兼容空占位：v12 极简大片版不绘制底部细碎进度条 */
export function hud() {}
