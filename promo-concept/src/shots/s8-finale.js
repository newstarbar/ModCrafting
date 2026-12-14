// S8 FINALE（第 29–32 小节，112–128 拍，52.5–60.0s）：
// P0+P1 升级：远景 MC 云海剪影 + 一锤定版官方 Logo + 金蓝 3D 体素火花爆发 + 锐利品牌收束 + 结尾 0.8s 黑屏 Herobrine 发光白眼彩蛋！

import * as THREE from 'three';
import { B, BP, EV, TAGLINE, REPO_URL, INSTALL_CMD } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { hud, text, rr } from '../ui.js';
import { makeStars, makeBackdrop, makeLights, makeVoxelClouds, VoxelSparks, Dust, glowTexture } from '../world.js';
import { buildHammer, buildLogo } from '../vox.js';
import { swingOf } from './s1-strike.js';

const W = 1920, H = 1080;
const WORD = 'MODCRAFTING';
const HS = 0.9;
const LOGO_Y = 13.6, LOGO_S = 1.24, LOGO_TOP = LOGO_Y + 5.1 * LOGO_S;

export const s8 = {
  id: 's8', from: 112, to: 128,
  init(env) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2('#081024', 0.0038);
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#030610', bottom: '#09132a', glow: '#122652' }));
    const stars = makeStars(1200, 420, 91);
    stars.material.uniforms.uScale.value = 0.72;
    stars.material.uniforms.uGain.value = 0.72;
    scene.add(stars);
    const clouds = makeVoxelClouds({ count: 20, y: 34, spread: 250, zMin: -260, zMax: -115, color: '#8ab0e6', opacity: 0.15, seed: 88 });
    scene.add(clouds);

    const lights = makeLights({ keyI: 2.6, fillI: 1.4, ambI: 0.75 });
    scene.add(lights);
    const flash = new THREE.PointLight('#bcd8ff', 0, 140, 1.4);
    flash.position.set(0, 16, 12);
    scene.add(flash);
    const hammer = buildHammer();
    hammer.scale.setScalar(HS);
    scene.add(hammer);
    const logo = buildLogo();
    logo.visible = false;
    scene.add(logo);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#86b9fe', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    halo.scale.setScalar(62);
    halo.position.set(0, 13.0, -5);
    scene.add(halo);

    const sparks = new VoxelSparks(64, { seed: 88, size: 0.46 });
    scene.add(sparks.mesh);

    const dust = new Dust(160, { px: 240, max: 8 });
    scene.add(dust.points);
    scene.userData = { cam, stars, clouds, lights, flash, hammer, logo, halo, sparks, dust };
    env.s8 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, clouds, flash, hammer, logo, halo, sparks, dust, lights } = env.s8.userData;
    env.scene = env.s8; env.camera = cam;
    const bt = u / BP + 112;
    const hit1 = decay((bt - EV.finaleHit) * BP, 7);
    const hit2 = decay((bt - EV.logoHit) * BP, 6);
    const settle = eout(sat((bt - 120) / 4.5), 2);

    const phi = swingOf(bt, [120], [0.9]);
    const gone = sat((bt - 120.15) / 0.8);
    const enterIn = 1 - eout(sat((bt - 118.9) / 0.35), 3);
    hammer.visible = bt >= 118.9 && gone < 1;
    hammer.rotation.z = Math.PI / 2 - phi + gone * 1.8;
    hammer.position.set(19.5 * HS + enterIn * 26 - ein(gone, 2) * 40, LOGO_TOP + 6.6 * HS + enterIn * 22 - hit2 * 0.22 + ein(gone, 2) * 36, 0);
    hammer.userData.cap.emissiveIntensity = 1.4 + hit2 * 3.5;

    const drop = sat((bt - 119.55) / 0.45);
    logo.visible = bt >= 119.55;
    const sq = 1 - decay((bt - 120) * BP, 9) * 0.16;
    logo.scale.set(LOGO_S * (2 - sq), LOGO_S * sq, LOGO_S);
    logo.position.set(0, lerp(52, LOGO_Y, ein(drop, 2)) + Math.sin((bt - 120) * 1.15) * 0.24 * settle, 0);
    const a = 0.06 + settle * 0.07 + (bt - 112) * 0.005;
    logo.rotation.set(0.02, a + lerp(-0.2, 0.02, eout(sat((bt - 120) / 2.2), 2)) + Math.sin((bt - 120) * 0.55) * 0.045 * settle, 0);
    halo.material.opacity = sat((bt - 120) / 0.4) * (0.18 + hit2 * 0.2);

    sparks.update((bt - EV.logoHit) * BP, [0, LOGO_TOP - 1.0, 0], { dur: 0.95, colA: '#ffd36b', colB: '#86b9fe', gravity: 24 });

    flash.intensity = hit1 * 110 + hit2 * 210;
    lights.userData.key.intensity = 2.6 + hit1 * 0.55 + hit2 * 0.9;

    const amp = hit1 * 0.4 + hit2 * 0.75;
    cam.position.set(Math.sin(a) * lerp(46, 43, settle) + shake(t, 3) * amp, lerp(11.5, 13.0, settle) + shake(t, 4) * amp, Math.cos(a) * lerp(46, 43, settle));
    cam.fov = 40 - hit1 * 1.0 - hit2 * 1.8;
    cam.lookAt(shake(t, 5) * amp * 0.35, lerp(11.5, 7.6, settle) + shake(t, 6) * amp * 0.35, 0);
    cam.updateProjectionMatrix();

    stars.rotation.y = t * 0.008; stars.material.uniforms.uTime.value = t;
    clouds.userData.update(t);
    dust.update((i, a2, b, c, d, col) => {
      const ang = a2 * TAU + t * 0.045, r = 16 + c * 58;
      col.set(a2 > 0.55 ? '#ffd36b' : '#86b9fe');
      const tw = 0.32 + 0.58 * hash1(i + Math.floor(t * 5));
      const push = hit2 * 12 * (b - 0.3);
      const yRise = ((d + t * 0.065) % 1) * 44 - 8;
      return [Math.cos(ang) * (r + push), yRise, Math.sin(ang) * (r + push) * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.5 + b * 0.85];
    });
  },

  fx(t, u) {
    const bt = u / BP + 112;
    const hit1 = decay((bt - EV.finaleHit) * BP, 7);
    const hit2 = decay((bt - EV.logoHit) * BP, 6);
    const finalCut = sat((bt - 127.85) / 0.15);
    return {
      mb: 5,
      ca: 0.45 + hit1 * 0.45 + hit2 * 0.7,
      zoom: hit1 * 0.1 + hit2 * 0.16,
      flash: hit1 * 0.07 + hit2 * 0.12,
      vig: 0.40,
      exposure: 1.06 + hit2 * 0.06,
      // 保持 uFade = 1 至 127.85，由 2D 顶层先落黑幕再亮起 Herobrine 发光白眼彩蛋！
      fade: 1 - finalCut,
      crt: 0,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 112;
    const hit1 = decay((bt - EV.finaleHit) * BP, 7);
    const hit2 = decay((bt - EV.logoHit) * BP, 6);
    const lifted = eout(sat((bt - 119.5) / 0.5), 3);
    const wmY = lerp(560, 764, lifted);
    const wmSize = lerp(166, 86, lifted);

    if (bt < 113) {
      const p = sat((bt - 112) / 0.5);
      const lw = W * expoOut(p);
      ctx.save();
      ctx.shadowColor = '#cfe6ff'; ctx.shadowBlur = 18;
      ctx.fillStyle = `rgba(238,243,255,${1 - p})`;
      ctx.fillRect(W / 2 - lw / 2, 540 - 2 - p * 3, lw, 4 + p * 6);
      ctx.restore();
    }

    // ── 锐利 MODCRAFTING 主字标 ──
    ctx.save();
    ctx.font = `900 ${wmSize}px ${FONT.wide}`;
    const gap = wmSize * 0.05;
    try { ctx.letterSpacing = '0px'; } catch {}
    const widths = [...WORD].map((ch) => ctx.measureText(ch).width + gap);
    const total = widths.reduce((a, b) => a + b, 0);
    const fit = Math.min(1, 1480 / total);
    ctx.translate(W / 2, wmY); ctx.scale(fit, fit); ctx.translate(-W / 2, -wmY);
    let x = W / 2 - total / 2;
    [...WORD].forEach((ch, i) => {
      const p = sat((bt - EV.wordmark[i]) / 0.3);
      if (p > 0) {
        const e = backOut(p, 2.0);
        const cy = wmY + (1 - e) * 60 + hit2 * 6;
        ctx.save();
        ctx.globalAlpha = sat(p * 2.5);
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 4.5 / fit;
        ctx.strokeStyle = 'rgba(4, 8, 20, 0.88)';
        ctx.strokeText(ch, x, cy);
        ctx.shadowColor = i < 3 ? '#ffd36b' : '#5b8cff';
        ctx.shadowBlur = (7 + hit1 * 5 + hit2 * 7) / fit;
        ctx.fillStyle = i < 3 ? PAL.gold : PAL.ink;
        ctx.fillText(ch, x, cy);
        ctx.restore();
      }
      x += widths[i];
    });
    ctx.restore();

    // ── 中文 Slogan ──
    const tp = sat((bt - EV.tagline) / 0.5);
    if (tp > 0) {
      const fs = lerp(64, 52, lifted);
      const y = wmY + lerp(94, 62, lifted);
      ctx.save();
      ctx.globalAlpha = tp;
      ctx.font = `700 ${fs}px ${FONT.sans}`;
      try { ctx.letterSpacing = `${fs * 0.28}px`; } catch {}
      const tw = ctx.measureText(TAGLINE).width;
      ctx.shadowColor = '#5b8cff'; ctx.shadowBlur = 8;
      ctx.fillStyle = PAL.ink; ctx.textAlign = 'left';
      ctx.fillText(TAGLINE, W / 2 - tw / 2, y + (1 - expoOut(tp)) * 16);
      ctx.restore();
    }

    // ── 底部居中双行磨砂胶囊条 ──
    const ip = sat((bt - 121.6) / 0.6);
    if (ip > 0) {
      ctx.save();
      ctx.globalAlpha = ip;
      const pw = 1220, ph = 94;
      const px = (W - pw) / 2;
      const py = 886 + (1 - expoOut(ip)) * 16;
      rr(ctx, px, py, pw, ph, 45);
      ctx.fillStyle = 'rgba(6, 12, 28, 0.88)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255, 211, 107, 0.55)'; ctx.lineWidth = 2.2; ctx.stroke();

      text(ctx, REPO_URL, W / 2, py + ph / 2 + 2, { size: 50, font: FONT.mono, weight: 700, color: PAL.gold, align: 'center', base: 'middle' });
      ctx.restore();
    }

    const hudFade = 1 - smooth(sat((bt - 117.6) / 1.8));
    hud(ctx, t, { alpha: 0.82 * hudFade });

    // ── 结尾黑幕（126.2–126.55）+ 0.8s Herobrine 发光像素白眼彩蛋（126.6–127.85） ──
    const blackout = sat((bt - EV.fade) / 0.35);
    if (blackout > 0) {
      ctx.save();
      ctx.fillStyle = `rgba(0, 0, 0, ${blackout})`;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    if (bt >= 126.6 && bt <= 127.88) {
      const ep = sat((bt - 126.6) / 0.22);
      const fadeEyes = 1 - sat((bt - 127.55) / 0.3);
      const alpha = ep * fadeEyes;
      const eyeW = 68, eyeH = 28, sep = 112;
      const cy = H / 2 - 12;
      const pulse = 0.88 + 0.12 * Math.sin((bt - 126.6) * 18);
      ctx.save();
      ctx.globalAlpha = alpha;
      // 外层冷白微光
      ctx.shadowColor = '#cfe8ff';
      ctx.shadowBlur = 34 * pulse;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(W / 2 - sep / 2 - eyeW, cy - eyeH / 2, eyeW, eyeH);
      ctx.fillRect(W / 2 + sep / 2, cy - eyeH / 2, eyeW, eyeH);
      // 像素内芯高光
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#eef8ff';
      ctx.fillRect(W / 2 - sep / 2 - eyeW + 8, cy - eyeH / 2 + 5, eyeW - 16, eyeH - 10);
      ctx.fillRect(W / 2 + sep / 2 + 8, cy - eyeH / 2 + 5, eyeW - 16, eyeH - 10);
      ctx.restore();
    }
  },
};
