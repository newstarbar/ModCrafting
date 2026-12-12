// S8 FINALE（第 29–32 小节，112–128 拍）：一锤定版。
// 112 从一条线炸开 → MODCRAFTING 逐字母 → 118 口号 → 120 最后一锤把 Logo 方块砸到位 → 126 收束。

import * as THREE from 'three';
import { B, BP, EV, TAGLINE, REPO_URL, INSTALL_CMD } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { hud, text, glowText, measure } from '../ui.js';
import { makeStars, makeGrid, makeBackdrop, makeLights, Dust, glowTexture } from '../world.js';
import { buildHammer, buildLogo } from '../vox.js';
import { swingOf } from './s1-strike.js';

const W = 1920, H = 1080;
const WORD = 'MODCRAFTING';
const HS = 0.9; // 锤子的缩放
const LOGO_Y = 11.5, LOGO_S = 1.5, LOGO_TOP = LOGO_Y + 4 * LOGO_S;

export const s8 = {
  id: 's8', from: 112, to: 128,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#02030a', bottom: '#070f2a', glow: '#0d2252' }));
    const stars = makeStars(1500, 420, 91);
    stars.material.uniforms.uScale.value = 0.8;
    scene.add(stars);
    const grid = makeGrid(700, 140, '#2448c0', 0.22);
    grid.position.y = -0.01;
    scene.add(grid);
    const lights = makeLights({ keyI: 2.6, fillI: 1.4 });
    scene.add(lights);
    const flash = new THREE.PointLight('#bcd8ff', 0, 140, 1.3);
    flash.position.set(0, 16, 12);
    scene.add(flash);
    const hammer = buildHammer();
    hammer.scale.setScalar(HS);
    scene.add(hammer);
    const logo = buildLogo();
    logo.visible = false;
    scene.add(logo);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#86b9fe', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    halo.scale.setScalar(80);
    halo.position.set(0, 10, -5);
    scene.add(halo);
    const dust = new Dust(200, { px: 260, max: 9 });
    scene.add(dust.points);
    scene.userData = { cam, stars, grid, lights, flash, hammer, logo, halo, dust };
    env.s8 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, grid, flash, hammer, logo, halo, dust, lights } = env.s8.userData;
    env.scene = env.s8; env.camera = cam;
    const bt = u / BP + 112;
    const hit1 = decay((bt - EV.finaleHit) * BP, 7);
    const hit2 = decay((bt - EV.logoHit) * BP, 6);
    const settle = eout(sat((bt - 120) / 5), 2);

    // 锤：119.1 起蓄力，120 砸在 Logo 方块顶面，随后弹起飞走
    const phi = swingOf(bt, [120], [0.9]);
    const gone = sat((bt - 120.15) / 0.8);
    const enterIn = 1 - eout(sat((bt - 118.9) / 0.35), 3);
    hammer.visible = bt >= 118.9 && gone < 1;
    hammer.rotation.z = Math.PI / 2 - phi + gone * 1.8;
    hammer.position.set(19.5 * HS + enterIn * 26 - ein(gone, 2) * 40, LOGO_TOP + 6.6 * HS + enterIn * 22 - hit2 * 0.25 + ein(gone, 2) * 36, 0);
    hammer.userData.cap.emissiveIntensity = 1.5 + hit2 * 6;

    // Logo 方块：119.55 起下落，120 被砸到位
    const drop = sat((bt - 119.55) / 0.45);
    logo.visible = bt >= 119.55;
    const sq = 1 - decay((bt - 120) * BP, 9) * 0.24;
    logo.scale.set(LOGO_S * (2 - sq), LOGO_S * sq, LOGO_S * (2 - sq));
    logo.position.set(0, lerp(52, LOGO_Y, ein(drop, 2)) + Math.sin((bt - 120) * 0.8) * 0.35 * settle, 0);
    logo.rotation.set(0.05, lerp(-1.2, 0.4, eout(sat((bt - 120) / 2.6), 2)) + Math.sin((bt - 120) * 0.5) * 0.1 * settle, 0);
    halo.material.opacity = sat((bt - 120) / 0.4) * (0.2 + hit2 * 0.3);

    flash.intensity = hit1 * 300 + hit2 * 800;
    lights.userData.key.intensity = 2.6 + hit1 * 1.0 + hit2 * 1.6;

    const amp = hit1 * 0.9 + hit2 * 1.7;
    const a = 0.08 + settle * 0.14 + (bt - 112) * 0.012;
    cam.position.set(Math.sin(a) * lerp(46, 42, settle) + shake(t, 3) * amp, lerp(11, 12.5, settle) + shake(t, 4) * amp, Math.cos(a) * lerp(46, 42, settle));
    cam.fov = 40 - hit1 * 2 - hit2 * 3;
    cam.lookAt(shake(t, 5) * amp * 0.5, lerp(11.5, 7.4, settle) + shake(t, 6) * amp * 0.5, 0);
    cam.updateProjectionMatrix();
    stars.rotation.y = t * 0.01; stars.material.uniforms.uTime.value = t;
    grid.position.z = (t * 4) % 5;
    dust.update((i, a2, b, c, d, col) => {
      const ang = a2 * TAU + t * 0.06, r = 18 + c * 60;
      col.set(a2 > 0.85 ? '#ffd36b' : '#86b9fe');
      const tw = 0.3 + 0.7 * hash1(i + Math.floor(t * 8));
      const push = hit2 * 18 * (b - 0.3);
      return [Math.cos(ang) * (r + push), (d - 0.2) * 36, Math.sin(ang) * (r + push) * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.5 + b];
    });
  },

  fx(t, u) {
    const bt = u / BP + 112;
    const hit1 = decay((bt - EV.finaleHit) * BP, 7);
    const hit2 = decay((bt - EV.logoHit) * BP, 6);
    const end = sat((bt - EV.fade) / 0.5);
    return {
      mb: 12,
      ca: 1.2 + hit1 * 7 + hit2 * 9 + end * 3,
      zoom: hit1 * 0.7 + hit2 * 1.0,
      flash: hit1 * 0.3 + hit2 * 0.55,
      vig: 0.45 + end * 0.4,
      exposure: 1.1 + hit2 * 0.12,
      fade: 1 - end,
      crt: end * 0.35,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 112;
    const hit1 = decay((bt - EV.finaleHit) * BP, 7);
    const hit2 = decay((bt - EV.logoHit) * BP, 6);
    const lifted = eout(sat((bt - 119.5) / 0.5), 3); // Logo 落下前字上移让位
    const wmY = lerp(560, 900, lifted);
    const wmSize = lerp(170, 92, lifted);

    // 开场：一条线炸开（接上一段的坍缩）
    if (bt < 113) {
      const p = sat((bt - 112) / 0.5);
      const lw = W * expoOut(p);
      ctx.save();
      ctx.shadowColor = '#cfe6ff'; ctx.shadowBlur = 40;
      ctx.fillStyle = `rgba(238,243,255,${1 - p})`;
      ctx.fillRect(W / 2 - lw / 2, 540 - 2 - p * 3, lw, 4 + p * 6);
      ctx.restore();
    }

    // 字标：逐字母弹入，整体宽度自适应画幅
    ctx.save();
    ctx.font = `900 ${wmSize}px ${FONT.wide}`;
    const gap = wmSize * 0.05;
    try { ctx.letterSpacing = '0px'; } catch {}
    const widths = [...WORD].map((ch) => ctx.measureText(ch).width + gap);
    const total = widths.reduce((a, b) => a + b, 0);
    const fit = Math.min(1, 1500 / total);
    ctx.translate(W / 2, wmY); ctx.scale(fit, fit); ctx.translate(-W / 2, -wmY);
    let x = W / 2 - total / 2;
    [...WORD].forEach((ch, i) => {
      const p = sat((bt - EV.wordmark[i]) / 0.3);
      if (p > 0) {
        const e = backOut(p, 2.2);
        ctx.save();
        ctx.globalAlpha = sat(p * 2.5);
        ctx.shadowColor = i < 3 ? '#ffd36b' : '#5b8cff'; ctx.shadowBlur = (34 + hit1 * 40 + hit2 * 50) / fit;
        ctx.fillStyle = i < 3 ? PAL.gold : PAL.ink;
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(ch, x, wmY + (1 - e) * 70 + hit2 * 10);
        ctx.restore();
      }
      x += widths[i];
    });
    ctx.restore();

    // 口号
    const tp = sat((bt - EV.tagline) / 0.5);
    if (tp > 0) {
      const fs = lerp(62, 44, lifted);
      const y = wmY + lerp(96, 58, lifted);
      ctx.save();
      ctx.globalAlpha = tp;
      ctx.font = `700 ${fs}px ${FONT.sans}`;
      try { ctx.letterSpacing = `${fs * 0.32}px`; } catch {}
      const tw = ctx.measureText(TAGLINE).width;
      ctx.shadowColor = '#5b8cff'; ctx.shadowBlur = 22; ctx.fillStyle = PAL.ink; ctx.textAlign = 'left';
      ctx.fillText(TAGLINE, W / 2 - tw / 2, y + (1 - expoOut(tp)) * 20);
      ctx.restore();
    }

    // 定版后：仓库地址 + 安装命令
    const ip = sat((bt - 122) / 0.6);
    if (ip > 0) {
      ctx.save(); ctx.globalAlpha = ip * (1 - sat((bt - EV.fade) / 0.3));
      const y = 1012 + (1 - expoOut(ip)) * 18;
      const a = REPO_URL, b = INSTALL_CMD;
      const wa = measure(ctx, a, { size: 28, font: FONT.mono, weight: 700 });
      const wb = measure(ctx, b, { size: 22, font: FONT.mono });
      const gap = 64;
      const x0 = W / 2 - (wa + gap + wb) / 2;
      text(ctx, a, x0, y, { size: 28, font: FONT.mono, weight: 700, color: PAL.gold });
      text(ctx, b, x0 + wa + gap, y, { size: 22, font: FONT.mono, color: PAL.ice, alpha: 0.85 });
      ctx.restore();
    }
    hud(ctx, t, { alpha: 0.9 * (1 - lifted) * (1 - sat((bt - EV.fade) / 0.3)) });
  },
};
