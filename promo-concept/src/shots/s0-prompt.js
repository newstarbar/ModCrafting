// S0 PROMPT（第 1–2 小节，0–8 拍）：一句话 → Agent 规划 → 汇聚成一点。

import * as THREE from 'three';
import { B, BP, EV, PROMPT_TEXT, PLAN_TOOLS } from '../timeline.js';
import { clamp, sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, noise1 } from '../gfx.js';
import { hud, promptBox, chip, text, glowText, rr, measure, crosshair } from '../ui.js';
import { makeStars, makeGrid, makeBackdrop, Dust } from '../world.js';

const chipPos = (i) => {
  const row = i < 2 ? 0 : 1;
  const xs = row === 0 ? [640, 1280] : [400, 960, 1520];
  const k = row === 0 ? i : i - 2;
  return { x: xs[k], y: row === 0 ? 500 : 596 };
};
const CX = 960, CY = 540;

export const s0 = {
  id: 's0', from: 0, to: 8,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#02030a', bottom: '#060d24', glow: '#0b1c46' }));
    const stars = makeStars(1800, 420, 11);
    stars.material.uniforms.uScale.value = 0.8;
    scene.add(stars);
    const grid = makeGrid(700, 140, '#2448c0', 0.26);
    grid.position.y = -1.2;
    scene.add(grid);
    const dust = new Dust(300, { px: 260, max: 9 });
    scene.add(dust.points);
    scene.userData = { cam, stars, grid, dust };
    env.s0 = scene;
  },
  frame(t, u, env) {
    const { cam, stars, grid, dust } = env.s0.userData;
    env.scene = env.s0; env.camera = cam;
    const bt = u / BP;
    const gather = sat((bt - EV.gather) / 0.5);
    const imp = sat((bt - EV.implode) / 0.5);
    const push = 1 - Math.exp(-u * 0.5) * 0.55;
    const recoil = decay(u - B(EV.send), 9) * 1.3;
    const z = 46 - push * 14 + recoil - ein(gather, 2) * 20 - ein(imp, 3) * 26;
    const amp = 0.04 + decay(u - B(EV.send), 8) * 0.4 + gather * 0.35;
    const sx = shake(t, 1) * amp, sy = shake(t, 2) * amp;
    cam.position.set(sx, 7.5 + sy - gather * 3.5, z);
    cam.fov = 50 + decay(u - B(EV.send), 7) * 2.5 + gather * 16 + imp * 26;
    cam.lookAt(sx * 0.4, 4.2 - gather * 3.4, 0);
    cam.updateProjectionMatrix();
    stars.rotation.y = t * 0.012;
    stars.material.uniforms.uTime.value = t;
    grid.position.z = (t * 5) % 5;
    grid.material.opacity = 0.26 * (1 - gather * 0.7);
    const sendP = sat((bt - EV.send) / 1.5);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * (0.08 + b * 0.22);
      const r0 = 14 + c * 70, y0 = (d - 0.3) * 40;
      let x = Math.cos(ang) * r0, y = y0 + Math.sin(t * 0.6 + a * 30) * 1.2, z = Math.sin(ang) * r0 * 0.7 - 10;
      const g = eout(gather, 2.2) * (0.7 + a * 0.3);
      const ga = ang + g * 6;
      const gr = lerp(1, 0.015, ein(imp, 2.2)) * lerp(r0, 2 + b * 4, g);
      x = lerp(x, Math.cos(ga) * gr, g); y = lerp(y, 4.2 + Math.sin(ga * 1.7) * gr * 0.6, g); z = lerp(z, Math.sin(ga) * gr * 0.7, g);
      col.set(a > 0.86 ? '#ffd36b' : b > 0.45 ? '#86b9fe' : '#eef3ff');
      const tw = (0.3 + 0.7 * noise1(t * 3 + a * 50)) * (0.45 + sendP * 0.9 + g * 2.6);
      return [x, y, z, col.r * tw, col.g * tw, col.b * tw, 0.5 + b * 1.1];
    });
  },
  fx(t, u) {
    const bt = u / BP;
    const send = decay(u - B(EV.send), 11);
    const gather = sat((bt - EV.gather) / 0.5);
    const imp = sat((bt - EV.implode) / 0.5);
    return {
      mb: 5,
      ca: 1.2 + send * 5 + gather * 3 + imp * 7,
      zoom: send * 0.32 + ein(imp, 2) * 1.2,
      flash: send * 0.1,
      vig: 0.4 + gather * 0.25 + imp * 0.35,
      exposure: 1.1 + gather * 0.1 - imp * 0.25,
    };
  },
  draw(ctx, t, u) {
    const bt = u / BP;
    const W = 1920, H = 1080;
    const breathe = 0.5 + 0.5 * Math.sin(u * 1.6);
    const g = ctx.createRadialGradient(CX, 560, 40, CX, 560, 880);
    g.addColorStop(0, `rgba(60,110,255,${0.1 + breathe * 0.025})`); g.addColorStop(0.5, 'rgba(20,40,110,0.04)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    const sendP = sat((bt - EV.send) / 0.55);
    const gather = sat((bt - EV.gather) / 0.5);
    const imp = sat((bt - EV.implode) / 0.5);
    const out = ein(imp, 2);
    // 汇聚时所有 2D 元素被吸向中心
    const suck = (x, y) => { const k = ein(gather, 2.2); return [lerp(x, CX, k), lerp(y, CY, k), 1 - k * 0.8 - out]; };

    // ── 标题（发送后让位给对话气泡） ──
    const titleA = sat(u / 0.5) * (1 - sat(sendP * 2.2));
    if (titleA > 0.01) {
      const ty = 430 + (1 - expoOut(sat(u / 0.9))) * 40;
      glowText(ctx, '和 AI 一起造模组', CX, ty, { size: 84, align: 'center', color: PAL.ink, glow: PAL.azure, blur: 30, alpha: titleA });
      text(ctx, 'DESCRIBE IT.  ONE SENTENCE.', CX, ty + 52, { size: 17, font: FONT.mono, color: PAL.dim, align: 'center', ls: 9, alpha: titleA * 0.85 });
    }

    // ── 输入框 ──
    const bw = 1180, bh = 124, bx = (W - bw) / 2, by = 640;
    const typedN = EV.type.filter((b) => bt >= b).length;
    const typed = [...PROMPT_TEXT].slice(0, typedN).join('');
    const intro = expoOut(sat(u / 0.8));
    const boxA = sat(u / 0.3) * lerp(1, 0.0, sat(sendP * 1.4)) * (1 - sat(gather * 2));
    if (boxA > 0.01) {
      const sc = lerp(0.9, 1, intro) * (1 + decay(u - B(EV.send), 12) * 0.04);
      ctx.save();
      ctx.globalAlpha = boxA;
      ctx.translate(CX, by + bh / 2 + (1 - intro) * 70 + sendP * 60); ctx.scale(sc, sc); ctx.translate(-CX, -(by + bh / 2));
      // 敲键光圈
      const last = EV.type.filter((b) => bt >= b).pop();
      if (last !== undefined) {
        const kp = (bt - last) / 0.6;
        if (kp < 1) {
          const cw = measure(ctx, typed, { size: bh * 0.4, font: FONT.sans });
          ctx.save();
          ctx.strokeStyle = PAL.blue; ctx.globalAlpha = (1 - kp) * 0.55 * boxA; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(bx + bh * 0.62 + cw, by + bh / 2, 14 + kp * 150, 0, TAU); ctx.stroke();
          ctx.restore();
        }
      }
      promptBox(ctx, bx, by, bw, bh, typed, { t: u, glow: decay(u - B(EV.send), 6), caret: bt < EV.send, placeholder: '说出你想要的模组…' });
      ctx.restore();
    }

    // ── 发送后：文字升成对话气泡 ──
    if (sendP > 0) {
      const fs = 50;
      const tw = measure(ctx, PROMPT_TEXT, { size: fs, font: FONT.sans, weight: 700 });
      const pw = tw + 110, ph = 112;
      const e = expoOut(sendP);
      const [px, py, ps] = suck(CX, lerp(by + bh / 2, 318, e));
      if (ps > 0.01) {
        ctx.save();
        ctx.translate(px, py); ctx.scale(ps * lerp(0.7, 1, e), ps * lerp(0.7, 1, e)); ctx.translate(-px, -py);
        ctx.globalAlpha = sat(sendP * 4) * (1 - out);
        const gl = decay(u - B(EV.send), 5);
        ctx.save();
        ctx.shadowColor = PAL.azure; ctx.shadowBlur = 20 + gl * 50;
        rr(ctx, px - pw / 2, py - ph / 2, pw, ph, 30);
        const bg = ctx.createLinearGradient(px - pw / 2, 0, px + pw / 2, 0);
        bg.addColorStop(0, 'rgba(40,84,220,0.92)'); bg.addColorStop(1, 'rgba(74,120,255,0.92)');
        ctx.fillStyle = bg; ctx.fill();
        ctx.restore();
        ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(207,230,255,0.8)'; ctx.stroke();
        text(ctx, PROMPT_TEXT, px, py + 2, { size: fs, font: FONT.sans, weight: 700, color: '#ffffff', align: 'center', base: 'middle' });
        // “你” 的小头像点
        ctx.restore();
      }
    }

    // ── Agent 规划：5 个工具名 ──
    if (bt >= EV.chips[0]) {
      const tp = sat((bt - EV.chips[0]) / 0.5) * (1 - sat(gather * 3));
      text(ctx, 'AGENT  ·  PLAN', CX, 428, { size: 18, font: FONT.mono, color: PAL.gold, align: 'center', alpha: tp * 0.95, ls: 10 });
      for (let i = 1; i < PLAN_TOOLS.length; i++) {
        const lp = sat((bt - EV.chips[i]) / 0.4);
        if (lp <= 0) continue;
        const a = chipPos(i - 1), b = chipPos(i);
        const [ax, ay, as] = suck(a.x, a.y), [bx2, by2] = suck(b.x, b.y);
        ctx.save();
        ctx.strokeStyle = PAL.blue; ctx.globalAlpha = 0.4 * lp * (1 - gather) * (1 - out); ctx.lineWidth = 1.5; ctx.setLineDash([5, 9]); ctx.lineDashOffset = -u * 40;
        ctx.beginPath(); ctx.moveTo(ax, ay + 26 * as); ctx.lineTo(lerp(ax, bx2, eout(lp)), lerp(ay + 26 * as, by2 - 26, eout(lp))); ctx.stroke();
        ctx.restore();
      }
      PLAN_TOOLS.forEach((lab, i) => {
        const p = sat((bt - EV.chips[i]) / 0.5);
        if (p <= 0) return;
        const { x, y } = chipPos(i);
        const [gx, gy, gs] = suck(x, y);
        const a = sat(p * 3) * (1 - out);
        if (a <= 0.01 || gs <= 0.01) return;
        const sc = lerp(0.55, 1, backOut(p, 2.4)) * gs;
        ctx.save();
        ctx.translate(gx, gy); ctx.scale(sc, sc); ctx.translate(-gx, -gy);
        chip(ctx, gx, gy, lab, { size: 24, h: 54, padX: 22, alpha: a, glow: decay((bt - EV.chips[i]) * BP, 7), align: 'center', color: i === 0 ? PAL.gold : PAL.blue, textColor: i === 0 ? PAL.warm : PAL.ice });
        ctx.restore();
      });
    }

    // ── 汇聚 → 坍缩成一条线、一个点 ──
    if (gather > 0) {
      const r = lerp(420, 0, ein(imp, 2.6)) * (1 - gather * 0.3);
      const gr = ctx.createRadialGradient(CX, CY, 0, CX, CY, Math.max(1, r));
      gr.addColorStop(0, `rgba(238,243,255,${0.8 * gather})`); gr.addColorStop(0.2, `rgba(134,185,254,${0.36 * gather})`); gr.addColorStop(1, 'rgba(91,140,255,0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 3; i++) {
        const rp = sat(gather * 1.25 - i * 0.16);
        if (rp <= 0) continue;
        ctx.save();
        ctx.strokeStyle = PAL.ice; ctx.globalAlpha = 0.45 * rp * (1 - imp * 0.7); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.ellipse(CX, CY, lerp(560 - i * 110, 26, eout(rp, 2)), lerp(210 - i * 44, 10, eout(rp, 2)), u * 2.2 + i, 0, TAU); ctx.stroke();
        ctx.restore();
      }
      // 核心：极小的高亮点 + 横向细线（变形宽银幕光晕）
      const core = lerp(2, 13, eout(gather, 2)) * lerp(1, 0.3, ein(imp, 2));
      const lw = lerp(0, 1500, eout(imp, 2));
      ctx.save();
      ctx.shadowColor = '#cfe6ff'; ctx.shadowBlur = 40; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(CX, CY, core, 0, TAU); ctx.fill();
      ctx.fillRect(CX - lw / 2, CY - 1.2, lw, 2.4);
      ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(134,185,254,0.55)';
      ctx.fillRect(CX - lw / 2, CY - 4, lw, 8);
      ctx.restore();
    }

    crosshair(ctx, 250, H - 130, 12, { alpha: 0.3 });
    hud(ctx, t, { alpha: 0.9 * (1 - imp * 0.6) });
  },
};
