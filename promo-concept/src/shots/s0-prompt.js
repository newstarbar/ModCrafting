// S0 PROMPT（第 1–2 小节，0–8 拍，0.0–3.75s）：
// 极简大字重构：全屏只留 50px+ 巨字（主标题 88px + 输入框/气泡 50px + 3 个大字阶段徽章 50px）→ 垂直金蓝能量柱直劈 S1。

import * as THREE from 'three';
import { B, BP, EV, PROMPT_TEXT } from '../timeline.js';
import { sat, lerp, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, noise1 } from '../gfx.js';
import { hud, promptBox, chip, text, glowText, rr, measure } from '../ui.js';
import { makeStars, makeBackdrop, makeSpotlightStage, makeLights, Dust } from '../world.js';

const BIG_STEPS = ['画贴图', '写配方', '造世界'];
const STEP_XS = [520, 960, 1400];
const CX = 960, CY = 540;

export const s0 = {
  id: 's0', from: 0, to: 8,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 2000);
    scene.fog = new THREE.FogExp2('#05070e', 0.008);
    scene.add(makeBackdrop({ top: '#030408', bottom: '#070a14', glow: '#0e162a' }));
    const stars = makeStars(900, 420, 11);
    stars.material.uniforms.uScale.value = 0.65;
    scene.add(stars);
    scene.add(makeLights({ keyI: 1.6, fillI: 0.7, ambI: 0.4, shadow: false }));
    const stage = makeSpotlightStage({ floorY: -4.5, beamColor: '#6fa3ff', beamOpacity: 0.12, floorColor: '#080b14' });
    scene.add(stage);
    const dust = new Dust(220, { px: 240, max: 7 });
    scene.add(dust.points);
    scene.userData = { cam, stars, stage, dust };
    env.s0 = scene;
  },
  frame(t, u, env) {
    const { cam, stars, stage, dust } = env.s0.userData;
    env.scene = env.s0; env.camera = cam;
    const bt = u / BP;
    const gather = sat((bt - EV.gather) / 0.35);
    const imp = sat((bt - EV.implode) / 0.45);
    const push = 1 - Math.exp(-u * 0.55) * 0.55;
    const recoil = decay(u - B(EV.send), 9) * 1.4;
    const z = 46 - push * 14 + recoil - ein(gather, 2) * 20 - ein(imp, 3) * 28;
    const amp = 0.04 + decay(u - B(EV.send), 8) * 0.42 + gather * 0.38;
    const sx = shake(t, 1) * amp, sy = shake(t, 2) * amp;
    cam.position.set(sx, 7.5 + sy - gather * 3.5, z);
    cam.fov = 50 + decay(u - B(EV.send), 7) * 2.8 + gather * 16 + imp * 28;
    cam.lookAt(sx * 0.4, 4.2 - gather * 3.4, 0);
    cam.updateProjectionMatrix();
    stars.rotation.y = t * 0.014;
    stars.material.uniforms.uTime.value = t;
    stage.userData.beamMat.opacity = 0.12 * (1 - gather * 0.5) + decay(u - B(EV.send), 8) * 0.09;
    const sendP = sat((bt - EV.send) / 1.4);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * (0.09 + b * 0.24);
      const r0 = 14 + c * 70, y0 = (d - 0.3) * 40;
      let x = Math.cos(ang) * r0, y = y0 + Math.sin(t * 0.6 + a * 30) * 1.2, z = Math.sin(ang) * r0 * 0.7 - 10;
      const g = eout(gather, 2.2) * (0.7 + a * 0.3);
      const ga = ang + g * 6;
      const gr = lerp(1, 0.015, ein(imp, 2.2)) * lerp(r0, 2 + b * 4, g);
      x = lerp(x, Math.cos(ga) * gr, g); y = lerp(y, 4.2 + Math.sin(ga * 1.7) * gr * 0.6, g); z = lerp(z, Math.sin(ga) * gr * 0.7, g);
      col.set(a > 0.82 ? '#ffd36b' : b > 0.45 ? '#66f2ff' : '#86b9fe');
      const tw = (0.3 + 0.7 * noise1(t * 3 + a * 50)) * (0.45 + sendP * 0.9 + g * 2.8);
      return [x, y, z, col.r * tw, col.g * tw, col.b * tw, 0.5 + b * 1.1];
    });
  },
  fx(t, u) {
    const bt = u / BP;
    const send = decay(u - B(EV.send), 11);
    const gather = sat((bt - EV.gather) / 0.35);
    const imp = sat((bt - EV.implode) / 0.45);
    return {
      mb: 5,
      ca: 0.3 + send * 1.1 + gather * 0.9 + imp * 1.8,
      zoom: send * 0.12 + ein(imp, 2) * 0.38,
      flash: ein(imp, 3) * 0.14,
      vig: 0.4 + gather * 0.25 + imp * 0.35,
      exposure: 1.1 + gather * 0.12 - imp * 0.18,
    };
  },
  draw(ctx, t, u) {
    const bt = u / BP;
    const W = 1920, H = 1080;
    const breathe = 0.5 + 0.5 * Math.sin(u * 1.8);
    const g = ctx.createRadialGradient(CX, 560, 40, CX, 560, 880);
    g.addColorStop(0, `rgba(60,115,255,${0.11 + breathe * 0.025})`);
    g.addColorStop(0.5, 'rgba(20,40,110,0.04)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    const sendP = sat((bt - EV.send) / 0.5);
    const gather = sat((bt - EV.gather) / 0.35);
    const imp = sat((bt - EV.implode) / 0.45);
    const out = ein(imp, 2);
    const suck = (x, y) => { const k = ein(gather, 2.2); return [lerp(x, CX, k), lerp(y, CY, k), 1 - k * 0.8 - out]; };

    // ── 主标题（92px 巨字，零英文小副标） ──
    const titleA = sat(u / 0.4) * (1 - sat(sendP * 2.2));
    if (titleA > 0.01) {
      const ty = 430 + (1 - expoOut(sat(u / 0.7))) * 36;
      glowText(ctx, '和 AI 一起造模组', CX, ty, { size: 92, align: 'center', color: PAL.ink, glow: PAL.azure, blur: 28, alpha: titleA });
    }

    // ── 输入框（50px 基准大字） ──
    const bw = 1220, bh = 126, bx = (W - bw) / 2, by = 590;
    const typedN = EV.type.filter((b) => bt >= b).length;
    const typed = [...PROMPT_TEXT].slice(0, typedN).join('');
    const intro = expoOut(sat(u / 0.65));
    const boxA = sat(u / 0.25) * lerp(1, 0.0, sat(sendP * 1.4)) * (1 - sat(gather * 2));
    if (boxA > 0.01) {
      const sc = lerp(0.9, 1, intro) * (1 + decay(u - B(EV.send), 12) * 0.045);
      ctx.save();
      ctx.globalAlpha = boxA;
      ctx.translate(CX, by + bh / 2 + (1 - intro) * 64 + sendP * 56); ctx.scale(sc, sc); ctx.translate(-CX, -(by + bh / 2));
      const last = EV.type.filter((b) => bt >= b).pop();
      if (last !== undefined) {
        const kp = (bt - last) / 0.45;
        if (kp < 1) {
          const cw = measure(ctx, typed, { size: bh * 0.4, font: FONT.sans });
          ctx.save();
          ctx.strokeStyle = '#66f2ff'; ctx.globalAlpha = (1 - kp) * 0.58 * boxA; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(bx + bh * 0.62 + cw, by + bh / 2, 14 + kp * 140, 0, TAU); ctx.stroke();
          ctx.restore();
        }
      }
      promptBox(ctx, bx, by, bw, bh, typed, { t: u, glow: decay(u - B(EV.send), 6), caret: bt < EV.send, placeholder: '说出你想要的模组…' });
      ctx.restore();
    }

    // ── 发送后：文字升成 54px 大气泡 ──
    if (sendP > 0) {
      const fs = 54;
      const tw = measure(ctx, PROMPT_TEXT, { size: fs, font: FONT.sans, weight: 700 });
      const pw = tw + 116, ph = 118;
      const e = expoOut(sendP);
      const [px, py, ps] = suck(CX, lerp(by + bh / 2, 340, e));
      if (ps > 0.01) {
        ctx.save();
        ctx.translate(px, py); ctx.scale(ps * lerp(0.7, 1, e), ps * lerp(0.7, 1, e)); ctx.translate(-px, -py);
        ctx.globalAlpha = sat(sendP * 4) * (1 - out);
        const gl = decay(u - B(EV.send), 5);
        ctx.save();
        ctx.shadowColor = PAL.azure; ctx.shadowBlur = 20 + gl * 50;
        rr(ctx, px - pw / 2, py - ph / 2, pw, ph, 32);
        const bg = ctx.createLinearGradient(px - pw / 2, 0, px + pw / 2, 0);
        bg.addColorStop(0, 'rgba(40,84,220,0.92)'); bg.addColorStop(1, 'rgba(74,120,255,0.92)');
        ctx.fillStyle = bg; ctx.fill();
        ctx.restore();
        ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(207,230,255,0.85)'; ctx.stroke();
        text(ctx, PROMPT_TEXT, px, py + 2, { size: fs, font: FONT.sans, weight: 700, color: '#ffffff', align: 'center', base: 'middle' });
        ctx.restore();
      }
    }

    // ── 3 个 52px 大字阶段徽章（极简无小字） ──
    const stepBeats = [EV.chips[0], EV.chips[2], EV.chips[4]];
    BIG_STEPS.forEach((lab, i) => {
      const p = sat((bt - stepBeats[i]) / 0.35);
      if (p <= 0) return;
      const [gx, gy, gs] = suck(STEP_XS[i], 580);
      const a = sat(p * 3.2) * (1 - out);
      if (a <= 0.01 || gs <= 0.01) return;
      const sc = lerp(0.6, 1, backOut(p, 2.2)) * gs;
      ctx.save();
      ctx.translate(gx, gy); ctx.scale(sc, sc); ctx.translate(-gx, -gy);
      chip(ctx, gx, gy, lab, {
        size: 52, font: FONT.sans, weight: 900, h: 92, padX: 44, alpha: a,
        glow: decay((bt - stepBeats[i]) * BP, 7), align: 'center',
        color: i === 2 ? PAL.gold : '#66f2ff', textColor: i === 2 ? PAL.gold : PAL.ink,
      });
      ctx.restore();
    });

    // ── 汇聚 → 垂直金蓝能量柱，直劈进 S1 ──
    if (gather > 0) {
      const r = lerp(420, 0, ein(imp, 2.4)) * (1 - gather * 0.25);
      const gr = ctx.createRadialGradient(CX, CY, 0, CX, CY, Math.max(1, r));
      gr.addColorStop(0, `rgba(255,230,150,${0.85 * gather})`);
      gr.addColorStop(0.25, `rgba(102,242,255,${0.42 * gather})`);
      gr.addColorStop(1, 'rgba(91,140,255,0)');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 3; i++) {
        const rp = sat(gather * 1.25 - i * 0.16);
        if (rp <= 0) continue;
        ctx.save();
        ctx.strokeStyle = i === 0 ? PAL.gold : '#66f2ff';
        ctx.globalAlpha = 0.5 * rp * (1 - imp * 0.65); ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(CX, CY, lerp(560 - i * 110, 22, eout(rp, 2)), lerp(210 - i * 44, 10, eout(rp, 2)), u * 2.5 + i, 0, TAU); ctx.stroke();
        ctx.restore();
      }
      const core = lerp(3, 15, eout(gather, 2)) * lerp(1, 0.35, ein(imp, 2));
      const lw = lerp(0, 1560, eout(imp, 2));
      const beamH = lerp(0, H * 1.15, ein(imp, 1.8));
      const beamW = lerp(4, 22, ein(imp, 2.2));
      ctx.save();
      ctx.shadowColor = '#ffd36b'; ctx.shadowBlur = 42; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(CX, CY, core, 0, TAU); ctx.fill();
      ctx.fillRect(CX - lw / 2, CY - 1.2, lw, 2.4);
      if (beamH > 2) {
        const bg = ctx.createLinearGradient(0, CY - beamH / 2, 0, CY + beamH / 2);
        bg.addColorStop(0, 'rgba(102,242,255,0)');
        bg.addColorStop(0.35, 'rgba(255,211,107,0.85)');
        bg.addColorStop(0.5, '#ffffff');
        bg.addColorStop(0.65, 'rgba(102,242,255,0.85)');
        bg.addColorStop(1, 'rgba(102,242,255,0)');
        ctx.fillStyle = bg;
        ctx.fillRect(CX - beamW / 2, CY - beamH / 2, beamW, beamH);
      }
      ctx.restore();
    }

    hud(ctx, t, { alpha: 0.85 * (1 - imp * 0.6) });
  },
};
