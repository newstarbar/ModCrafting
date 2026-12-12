// 2D 绘制工具：文字、HUD、聊天界面、代码行、像素图标。
// 所有函数都接收 ctx，可画到任意画布（主叠加层或离屏缓存）。

import { clamp, lerp, sat, eout, backOut, expoOut, decay, rgba, mixHex, FONT, PAL, TAU } from './gfx.js';
import { B, BP, EV, SECTIONS, sectionAt, beats } from './timeline.js';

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

export function glowText(ctx, text, x, y, { size = 60, font = FONT.display, color = PAL.ink, glow = PAL.azure, blur = 24, align = 'left', alpha = 1, weight = 400, ls = 0, base = 'alphabetic' } = {}) {
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = base;
  try { ctx.letterSpacing = `${ls}px`; } catch {}
  ctx.globalAlpha = alpha;
  if (blur > 0) { ctx.shadowColor = glow; ctx.shadowBlur = blur; ctx.fillStyle = color; ctx.fillText(text, x, y); ctx.shadowBlur = 0; }
  ctx.fillStyle = color; ctx.fillText(text, x, y);
  ctx.restore();
}

export function text(ctx, str, x, y, { size = 24, font = FONT.mono, color = PAL.ink, align = 'left', alpha = 1, weight = 400, ls = 0, base = 'alphabetic' } = {}) {
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align; ctx.textBaseline = base;
  try { ctx.letterSpacing = `${ls}px`; } catch {}
  ctx.globalAlpha = alpha; ctx.fillStyle = color;
  ctx.fillText(str, x, y);
  ctx.restore();
}

export function measure(ctx, str, { size = 24, font = FONT.mono, weight = 400, ls = 0 } = {}) {
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  try { ctx.letterSpacing = `${ls}px`; } catch {}
  const w = ctx.measureText(str).width;
  ctx.restore();
  return w;
}

/** 逐字入场：每个字从下方弹入，可带解码乱码 */
export function charReveal(ctx, str, x, y, t, { size = 120, font = FONT.display, color = PAL.ink, glow = PAL.azure, blur = 30, align = 'center', gap = 0, stagger = 0.045, dur = 0.32, weight = 400, ls = 0, alpha = 1, rise = 60 } = {}) {
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textBaseline = 'alphabetic';
  try { ctx.letterSpacing = `${ls}px`; } catch {}
  const widths = [...str].map((ch) => ctx.measureText(ch).width + gap);
  const total = widths.reduce((a, b) => a + b, 0);
  let cx = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  [...str].forEach((ch, i) => {
    const p = sat((t - i * stagger) / dur);
    if (p > 0) {
      const e = backOut(p, 1.9);
      const a = sat(p * 2.2) * alpha;
      ctx.globalAlpha = a;
      ctx.shadowColor = glow; ctx.shadowBlur = blur * (0.4 + 0.6 * (1 - p));
      ctx.fillStyle = color;
      ctx.fillText(ch, cx, y + (1 - e) * rise);
      ctx.shadowBlur = 0;
    }
    cx += widths[i];
  });
  ctx.restore();
}

/** 四角取景框 */
export function brackets(ctx, x, y, w, h, len = 26, { color = PAL.ink, alpha = 0.6, lw = 2, inset = 0 } = {}) {
  ctx.save();
  ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.lineWidth = lw; ctx.lineCap = 'square';
  const x0 = x + inset, y0 = y + inset, x1 = x + w - inset, y1 = y + h - inset;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + len); ctx.lineTo(x0, y0); ctx.lineTo(x0 + len, y0);
  ctx.moveTo(x1 - len, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + len);
  ctx.moveTo(x1, y1 - len); ctx.lineTo(x1, y1); ctx.lineTo(x1 - len, y1);
  ctx.moveTo(x0 + len, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - len);
  ctx.stroke();
  ctx.restore();
}

/** 十字准星 */
export function crosshair(ctx, x, y, r, { color = PAL.ink, alpha = 0.5, lw = 1.5, gap = 6 } = {}) {
  ctx.save();
  ctx.strokeStyle = color; ctx.globalAlpha = alpha; ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(x - r, y); ctx.lineTo(x - gap, y); ctx.moveTo(x + gap, y); ctx.lineTo(x + r, y);
  ctx.moveTo(x, y - r); ctx.lineTo(x, y - gap); ctx.moveTo(x, y + gap); ctx.lineTo(x, y + r);
  ctx.stroke();
  ctx.restore();
}

/** 胶片时间码 */
export function timecode(t) {
  const fr = Math.floor(t * 60 + 1e-6);
  const s = Math.floor(fr / 60), f = fr % 60;
  return `00:${String(s).padStart(2, '0')}:${String(f).padStart(2, '0')}`;
}

/** 全片常驻 HUD：章节、拍号、时间码、进度条。alpha 可被镜头压低 */
export function hud(ctx, t, { alpha = 1, showChapter = true, bar = true } = {}) {
  if (alpha <= 0.001) return;
  const W = 1920, H = 1080;
  const bt = beats(t);
  const sec = sectionAt(bt);
  const local = Math.floor(bt - sec.from) + 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  // 左上：品牌 + 章节
  text(ctx, 'MODCRAFTING', 64, 72, { size: 17, font: FONT.wide, weight: 700, color: PAL.ink, alpha: 0.9, ls: 4 });
  if (showChapter) {
    text(ctx, `// ${sec.name}`, 64 + 230, 72, { size: 17, font: FONT.mono, color: sec.id === 'truth' || sec.id === 'strike' ? PAL.gold : PAL.blue, alpha: 0.85, ls: 2 });
    text(ctx, `${String(local).padStart(2, '0')} / 16`, 64 + 230 + 190, 72, { size: 17, font: FONT.mono, color: PAL.dim, alpha: 0.75 });
  }
  // 右上：时间码 + BPM
  text(ctx, timecode(t), W - 64, 72, { size: 17, font: FONT.mono, color: PAL.ink, align: 'right', alpha: 0.7, ls: 1 });
  text(ctx, `128 BPM · BAR ${String(Math.floor(bt / 4) + 1).padStart(2, '0')}.${Math.floor(bt % 4) + 1}`, W - 64, 98, { size: 13, font: FONT.mono, color: PAL.dim, align: 'right', alpha: 0.7, ls: 1 });
  // 左下：声明
  text(ctx, 'CONCEPT FILM · NOT GAMEPLAY FOOTAGE', 64, H - 52, { size: 12, font: FONT.mono, color: PAL.dim, alpha: 0.6, ls: 2 });
  // 底部进度：32 小节刻度，每小节一小段，当前小节亮起
  if (bar) {
    const x0 = 64, x1 = W - 64, y = H - 30;
    const n = 32, seg = (x1 - x0) / n;
    for (let i = 0; i < n; i++) {
      const on = i < Math.floor(bt / 4), cur = i === Math.floor(bt / 4);
      ctx.fillStyle = cur ? PAL.blue : on ? 'rgba(238,243,255,0.55)' : 'rgba(238,243,255,0.14)';
      const hgt = cur ? 4 : 2;
      ctx.fillRect(x0 + i * seg, y - hgt / 2, seg - 5, hgt);
      if (cur) {
        const f = (bt / 4) % 1;
        ctx.fillStyle = PAL.ink;
        ctx.fillRect(x0 + i * seg, y - 2, (seg - 5) * f, 4);
      }
    }
  }
  ctx.restore();
}

/** 聊天输入框：逐字敲入 + 光标 */
export function promptBox(ctx, x, y, w, h, typed, { caret = true, t = 0, glow = 0, placeholder = '', focus = 1 } = {}) {
  ctx.save();
  rr(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(10,14,24,0.82)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = mixHex('#2a3550', PAL.blue, glow);
  ctx.stroke();
  if (glow > 0.01) { ctx.shadowColor = PAL.azure; ctx.shadowBlur = 30 * glow; ctx.stroke(); ctx.shadowBlur = 0; }
  const fs = h * 0.4;
  const tx = x + h * 0.62, ty = y + h / 2;
  if (!typed && placeholder) text(ctx, placeholder, tx, ty, { size: fs, font: FONT.sans, color: PAL.dim, alpha: 0.55, base: 'middle' });
  const tw = measure(ctx, typed, { size: fs, font: FONT.sans });
  text(ctx, typed, tx, ty, { size: fs, font: FONT.sans, color: PAL.ink, base: 'middle' });
  if (caret && Math.floor(t * 2.2) % 2 === 0) {
    ctx.fillStyle = PAL.blue;
    ctx.fillRect(tx + tw + 6, ty - fs * 0.55, 4, fs * 1.1);
  }
  // 回车键帽
  const kx = x + w - h * 0.86, ks = h * 0.56;
  rr(ctx, kx, y + (h - ks) / 2, ks, ks, 12);
  ctx.fillStyle = mixHex('#1b2438', PAL.azure, glow);
  ctx.fill();
  ctx.strokeStyle = 'rgba(134,185,254,0.55)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.strokeStyle = PAL.ink; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  const ax = kx + ks * 0.66, ay = y + h / 2;
  ctx.moveTo(ax, ay - ks * 0.2); ctx.lineTo(ax, ay + ks * 0.16); ctx.lineTo(ax - ks * 0.44, ay + ks * 0.16);
  ctx.moveTo(ax - ks * 0.28, ay); ctx.lineTo(ax - ks * 0.44, ay + ks * 0.16); ctx.lineTo(ax - ks * 0.28, ay + ks * 0.32);
  ctx.stroke();
  ctx.restore();
  return tx + tw;
}

/** 工具名小标签（胶囊） */
export function chip(ctx, x, y, label, { size = 22, padX = 16, h = 40, alpha = 1, color = PAL.blue, fill = 'rgba(12,18,32,0.85)', textColor = PAL.ice, glow = 0, align = 'left', font = FONT.mono, weight = 500 } = {}) {
  const w = measure(ctx, label, { size, font, weight }) + padX * 2;
  const x0 = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (glow > 0.01) { ctx.shadowColor = color; ctx.shadowBlur = 26 * glow; }
  rr(ctx, x0, y - h / 2, w, h, 10);
  ctx.fillStyle = fill; ctx.fill();
  ctx.shadowBlur = 0;
  ctx.lineWidth = 1.5; ctx.strokeStyle = color; ctx.stroke();
  text(ctx, label, x0 + padX, y + 1, { size, font, color: textColor, weight, base: 'middle' });
  ctx.restore();
  return w;
}

/** 带图标的状态点 */
export function dot(ctx, x, y, r, color, glow = 0) {
  ctx.save();
  if (glow > 0) { ctx.shadowColor = color; ctx.shadowBlur = glow; }
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  ctx.restore();
}

/** 扫描线 */
export function scanlines(ctx, x, y, w, h, { alpha = 0.08, step = 4, color = '#000' } = {}) {
  ctx.save();
  ctx.fillStyle = color; ctx.globalAlpha = alpha;
  for (let yy = y; yy < y + h; yy += step) ctx.fillRect(x, yy, w, 1);
  ctx.restore();
}

/** 像素化方块图标（字符画） */
export function pixelArt(ctx, rows, palette, x, y, px, { alpha = 1, shadow = 0 } = {}) {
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

/** 大数字滚动（老虎机式），到 target 后落定 */
export function rollNumber(t, t0, target, { dur = 0.7, pad = 0, suffix = '', seed = 1 } = {}) {
  const p = sat((t - t0) / dur);
  if (p >= 1) return String(target).padStart(pad, '0') + suffix;
  const e = eout(p, 4);
  const v = Math.round(target * e);
  return String(v).padStart(pad, '0') + suffix;
}

/** 故障条：在画面上随机画几条横向亮/暗条 */
export function glitchBars(ctx, t, amount, seed = 0) {
  if (amount <= 0.01) return;
  const tq = Math.floor(t * 30);
  ctx.save();
  for (let i = 0; i < 9; i++) {
    const n = Math.sin((i + seed) * 91.7 + tq * 12.9898) * 43758.5453;
    const r = n - Math.floor(n);
    if (r > amount) continue;
    const n2 = Math.sin((i + seed) * 47.3 + tq * 78.233) * 12543.123;
    const r2 = n2 - Math.floor(n2);
    const y = r2 * 1080, h = 4 + (r * 97 % 1) * 46;
    ctx.fillStyle = i % 3 === 0 ? `rgba(134,185,254,${0.22 * amount})` : i % 3 === 1 ? `rgba(238,243,255,${0.16 * amount})` : `rgba(0,0,0,${0.35 * amount})`;
    ctx.fillRect(0, y, 1920, h);
  }
  ctx.restore();
}

/** 底部中文字幕条（每段一句，简洁有力） */
export function caption(ctx, t, beat, str, { y = 962, size = 34, dur = 2.0, sub = '' } = {}) {
  const p = t - B(beat);
  if (p < 0 || p > dur) return;
  const a = Math.min(sat(p / 0.18), sat((dur - p) / 0.25));
  const rise = (1 - expoOut(sat(p / 0.35))) * 18;
  ctx.save();
  ctx.globalAlpha = a;
  text(ctx, str, 960, y + rise, { size, font: FONT.sans, weight: 700, color: PAL.ink, align: 'center', ls: 6 });
  if (sub) text(ctx, sub, 960, y + rise + 40, { size: 16, font: FONT.mono, color: PAL.dim, align: 'center', ls: 3 });
  ctx.restore();
}
