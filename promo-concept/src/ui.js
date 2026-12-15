// 2D 电影级动态排版引擎 v14（文画错开 · 居中吸睛 · 干脆利落不拖沓）：
// 核心组件：
//   - kineticCard()：居中高存在感动效字卡（暗底 cinema scrim 压暗 3D 画面，让观众 100% 聚焦阅读 0.85–1.1s，随后极速退场归还纯享 3D！）
//     支持 'slash'（光刃横切上下剪裁揭幕）/ 'slam'（重击聚拢+能量横条+清晰胶囊列）/ 'split'（中轴对开+字距锁紧）三种吸睛动效！
//   - cinemaTitle() / glassPrompt() / bigBadge()：全片字体 >= 46px，零细碎小字，零模糊发光脏字。

import { lerp, sat, ein, eout, expoOut, backOut, mixHex, rgba, FONT, PAL, TAU } from './gfx.js';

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

/**
 * 电影级锐利巨字标题（柔和深色立体投影 + 可选清晰外轮廓保护）
 */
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

/**
 * 压暗背景的电影暗幕带（用于「文拍」瞬间把视觉焦点 100% 锁定到居中巨字上，退场即刻恢复 3D 通透！）
 */
export function drawCinemaScrim(ctx, alpha, { accent = PAL.gold, dim = 0.66, y = CY } = {}) {
  if (alpha <= 0.004) return;
  ctx.save();
  // 全屏柔和暗幕 + 中央深色电影带
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0.0, `rgba(4, 8, 18, ${(dim * 0.62 * alpha).toFixed(4)})`);
  grad.addColorStop(0.24, `rgba(5, 10, 24, ${(dim * 0.96 * alpha).toFixed(4)})`);
  grad.addColorStop(0.50, `rgba(6, 12, 28, ${(Math.min(0.92, dim * 1.06) * alpha).toFixed(4)})`);
  grad.addColorStop(0.76, `rgba(5, 10, 24, ${(dim * 0.96 * alpha).toFixed(4)})`);
  grad.addColorStop(1.0, `rgba(4, 8, 18, ${(dim * 0.62 * alpha).toFixed(4)})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // 居中微弱主题色径向光晕（增加高级质感，绝不糊字）
  const rad = ctx.createRadialGradient(CX, y, 20, CX, y, 760);
  rad.addColorStop(0, rgba(accent, 0.14 * alpha));
  rad.addColorStop(1, rgba(accent, 0));
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();
}

/**
 * 绘制一排清晰大字胶囊（如 Fabric · NeoForge · Forge 或 真编译通过 · 真启动进服 · 实机交互达标）
 */
function drawPillsRow(ctx, pills, y, pIn, outA, defaultAccent) {
  if (!pills || !pills.length) return;
  const fs = 46;
  const padX = 34;
  const ph = 78;
  const gap = 24;
  const items = pills.map((item) => (typeof item === 'string' ? { label: item, color: defaultAccent } : item));
  const widths = items.map((it) => measure(ctx, it.label, { size: fs, font: FONT.sans, weight: 900 }) + padX * 2);
  const totalW = widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1);
  let curX = CX - totalW / 2;

  items.forEach((it, idx) => {
    const w = widths[idx];
    const lp = sat((pIn - idx * 0.12) / 0.55);
    const sc = lerp(0.84, 1.0, backOut(lp, 1.5));
    const a = sat(lp * 2.2) * outA;
    if (a > 0.01) {
      const cx = curX + w / 2;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(cx, y + (1 - expoOut(lp)) * 18);
      ctx.scale(sc, sc);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 6;
      rr(ctx, -w / 2, -ph / 2, w, ph, ph / 2);
      ctx.fillStyle = 'rgba(8, 15, 32, 0.90)';
      ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.lineWidth = 3;
      ctx.strokeStyle = it.color || defaultAccent;
      ctx.stroke();
      text(ctx, it.label, 0, 2, {
        size: fs, font: FONT.sans, weight: 900, color: it.textColor || it.color || PAL.ink, align: 'center', base: 'middle',
      });
      ctx.restore();
    }
    curX += w + gap;
  });
}

/**
 * 居中吸睛动态标题卡（v14 核心「文拍」引擎）：
 *   - 快速入场 (inDur=0.36 拍 ≈ 0.18s) → 清晰稳停阅读 → 干脆退场 (outDur=0.30 拍 ≈ 0.15s)，绝不拖沓！
 *   - 三种吸睛动效：
 *     1. 'slash'：主题色光刃横切中线 → 上下遮罩剪裁弹射揭幕 → 退场横扫收束
 *     2. 'slam'：主标题 1.22→1.0 能量重击落位 + 冲击波环 + 主题色能量横条向外张开
 *     3. 'split'：中轴竖线绽放 + 宽字距极速锁紧成锐利巨字
 * 返回当前暗幕权重 (0..1)，便于外层联动。
 */
export function kineticCard(ctx, bt, {
  from, to,
  kicker = '',
  title = '',
  sub = '',
  pills = null,
  accent = PAL.gold,
  titleColor = PAL.ink,
  subColor = PAL.gold,
  style = 'slash',
  dim = 0.66,
  y = CY,
  titleSize = 114,
  inDur = 0.38,
  outDur = 0.30,
  scrim = true,
} = {}) {
  if (bt < from || bt > to) return 0;

  const pIn = sat((bt - from) / inDur);
  const pOut = sat((to - bt) / outDur);
  const eIn = expoOut(pIn);
  const eOut = eout(pOut, 2.0);
  const envA = Math.min(sat(pIn * 2.4), eOut);

  // 1. 电影暗幕压底（文画彻底分层，文字拥有 100% 统治级存在感！）
  if (scrim) {
    drawCinemaScrim(ctx, Math.min(eIn, eOut), { accent, dim, y });
  }

  // 退出位移：极速向右上/上方干脆甩出，绝不慢吞吞淡出！
  const exitLift = (1 - eOut) * -46;
  const hasKicker = Boolean(kicker);
  const hasSub = Boolean(sub);
  const hasPills = Boolean(pills && pills.length);

  // 垂直排版中心对齐
  const titleY = y + (hasSub || hasPills ? -18 : 6) + exitLift;
  const kickerY = titleY - titleSize * 0.88 - 22;
  const subY = titleY + titleSize * 0.78 + 30;
  const pillsY = hasSub ? subY + 92 : titleY + titleSize * 0.80 + 46;

  // 2. 顶部 Kicker 徽标（46px 清晰大字，如「01 · 自动美术」「MODCRAFTING · AI 自动开发」）
  if (hasKicker) {
    const kp = sat((bt - from - 0.04) / (inDur * 0.9));
    const ka = sat(kp * 2.5) * eOut;
    if (ka > 0.01) {
      const kfs = 46;
      const kw = measure(ctx, kicker, { size: kfs, font: FONT.sans, weight: 900, ls: 4 }) + 66;
      const kh = 68;
      const ky = kickerY + (1 - expoOut(kp)) * 22;
      ctx.save();
      ctx.globalAlpha = ka;
      ctx.translate(CX, ky);
      // 胶囊暗底 + 主题色左竖条点缀
      rr(ctx, -kw / 2, -kh / 2, kw, kh, 14);
      ctx.fillStyle = 'rgba(8, 15, 32, 0.86)';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = rgba(accent, 0.78);
      ctx.stroke();
      // 左侧能量方块点
      ctx.fillStyle = accent;
      ctx.fillRect(-kw / 2 + 16, -12, 10, 24);
      text(ctx, kicker, 8, 2, {
        size: kfs, font: FONT.sans, weight: 900, color: accent, align: 'center', base: 'middle', ls: 4,
      });
      ctx.restore();
    }
  }

  // 3. 三种核心吸睛入场动效绘制巨字主标题
  if (style === 'slash') {
    // ── 光刃横切揭幕 ──
    const lineP = expoOut(sat((bt - from) / (inDur * 0.72)));
    const lineW = lerp(40, 1180, lineP) * eOut;
    const slashY = titleY + titleSize * 0.54;

    // 剪裁区域：主标题从光刃线上方极速弹射而出
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, titleY - titleSize * 0.85, W, titleSize * 1.44);
    ctx.clip();
    const slideY = (1 - eIn) * (titleSize * 1.15);
    cinemaTitle(ctx, title, CX, titleY + slideY, {
      size: titleSize, color: titleColor, accent, alpha: envA, ls: lerp(14, 4, eIn), strokeWidth: 5,
    });
    ctx.restore();

    // 锐利光刃横线（中心纯白，两侧渐变主题色）
    if (lineW > 8) {
      ctx.save();
      ctx.globalAlpha = eOut;
      const g = ctx.createLinearGradient(CX - lineW / 2, slashY, CX + lineW / 2, slashY);
      g.addColorStop(0.0, rgba(accent, 0));
      g.addColorStop(0.18, accent);
      g.addColorStop(0.5, '#ffffff');
      g.addColorStop(0.82, accent);
      g.addColorStop(1.0, rgba(accent, 0));
      ctx.shadowColor = accent;
      ctx.shadowBlur = 22;
      ctx.fillStyle = g;
      ctx.fillRect(CX - lineW / 2, slashY - 3, lineW, 6);
      ctx.restore();
    }

    // 副标题从光刃线下方顺滑弹出
    if (hasSub) {
      const sp = sat((bt - from - 0.10) / (inDur * 0.9));
      const se = expoOut(sp);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, slashY, W, 130);
      ctx.clip();
      cinemaTitle(ctx, sub, CX, subY - (1 - se) * 76, {
        size: 52, color: subColor, alpha: sat(sp * 2.5) * eOut, ls: 4, strokeWidth: 3,
      });
      ctx.restore();
    }
  } else if (style === 'slam') {
    // ── 重击聚拢印章 + 冲击环 + 能量横条 ──
    const slamE = backOut(pIn, 1.35);
    const sc = lerp(1.26, 1.0, slamE);
    // 短暂冲击波环（入场 0.35 拍一闪而过）
    const ringP = sat((bt - from) / 0.55);
    if (ringP > 0 && ringP < 0.99) {
      ctx.save();
      ctx.globalAlpha = (1 - ringP) * 0.55 * eOut;
      ctx.strokeStyle = accent;
      ctx.lineWidth = lerp(8, 2, ringP);
      const rw = lerp(380, 1280, eout(ringP, 2.2));
      const rh = lerp(120, 290, eout(ringP, 2.2));
      rr(ctx, CX - rw / 2, titleY - rh / 2, rw, rh, 28);
      ctx.stroke();
      ctx.restore();
    }

    cinemaTitle(ctx, title, CX, titleY, {
      size: titleSize, color: titleColor, accent, alpha: envA, scale: sc, ls: 5, strokeWidth: 5,
    });

    // 底部简洁主题色能量短杠
    const barW = lerp(0, 420, expoOut(sat((bt - from - 0.06) / 0.35))) * eOut;
    if (barW > 4) {
      ctx.save();
      ctx.globalAlpha = eOut;
      ctx.shadowColor = accent;
      ctx.shadowBlur = 16;
      ctx.fillStyle = accent;
      rr(ctx, CX - barW / 2, titleY + titleSize * 0.58, barW, 7, 4);
      ctx.fill();
      ctx.restore();
    }

    if (hasSub) {
      const sp = sat((bt - from - 0.12) / 0.35);
      cinemaTitle(ctx, sub, CX, subY + (1 - expoOut(sp)) * 24, {
        size: 52, color: subColor, alpha: sat(sp * 2.4) * eOut, ls: 4, strokeWidth: 3,
      });
    }
  } else {
    // ── 'split'：中轴极速聚拢锁字 ──
    const ls = lerp(32, 5, eIn);
    const sc = lerp(0.92, 1.0, expoOut(pIn));
    cinemaTitle(ctx, title, CX, titleY, {
      size: titleSize, color: titleColor, accent, alpha: envA, scale: sc, ls, strokeWidth: 5,
    });
    if (hasSub) {
      const sp = sat((bt - from - 0.12) / 0.36);
      cinemaTitle(ctx, sub, CX, subY + (1 - expoOut(sp)) * 20, {
        size: 52, color: subColor, alpha: sat(sp * 2.4) * eOut, ls: 5, strokeWidth: 3,
      });
    }
  }

  // 4. 可选清晰大字胶囊列（Fabric / NeoForge / Forge 等）
  if (hasPills) {
    const pp = sat((bt - from - 0.16) / 0.45);
    drawPillsRow(ctx, pills, pillsY, pp, eOut, accent);
  }

  return Math.min(eIn, eOut);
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

  // 右侧回车键帽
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

/** 极简大徽章（仅用于 S5 旗舰宿主名等 >= 54px 视觉印章） */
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
