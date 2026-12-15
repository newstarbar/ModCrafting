// S0 SPARK（0–4 拍，0.0–2.0s）：
// 黄金 2 秒极速钩子！开帧即高能入场，1.2s 内疾速打完「帮我造星辉重锤、龙裔工坊和末影龙！」，1.32s 回车金光竖劈暗幕，1.45–2.0s 瞬间撕裂直冲 S1 晴空俯冲！

import * as THREE from 'three';
import { B, BP, EV, PROMPT_TEXT } from '../timeline.js';
import { sat, lerp, eout, ein, expoOut, decay, TAU, PAL, FONT, shake, noise1 } from '../gfx.js';
import { glassPrompt, cinemaTitle, measure } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeStars, makeSpotlightStage, Dust } from '../world.js';

const W = 1920, H = 1080, CX = 960;

export const s0 = {
  id: 's0', from: 0, to: 4,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 1500);
    const sky = makeCinemaSky('studio', {
      zenith: '#030610', mid: '#070f24', horizon: '#122552', ground: '#03060f',
      haloColor: '#3f7cff', haloStrength: 0.24, sunDir: [0, 0.14, -1],
    });
    scene.add(sky);
    scene.fog = new THREE.FogExp2('#050b1a', 0.008);

    const stars = makeStars(1000, 420, 11);
    stars.material.uniforms.uScale.value = 0.72;
    stars.material.uniforms.uGain.value = 0.85;
    scene.add(stars);
    scene.add(makeCinemaLights('studio', { shadow: false }));

    const stage = makeSpotlightStage({ floorY: -9.5, beamColor: '#5c94ff', beamOpacity: 0.08, floorColor: '#060b18' });
    scene.add(stage);

    const dust = new Dust(220, { px: 240, max: 7, seed: 19 });
    scene.add(dust.points);

    scene.userData = { cam, stars, stage, dust };
    env.s0 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, stage, dust } = env.s0.userData;
    env.scene = env.s0; env.camera = cam;
    const bt = u / BP;
    const sendP = sat((bt - EV.send) / 0.35);
    const crackP = sat((bt - EV.crack) / 1.1);

    const push = eout(sat(bt / 3.0), 1.6) * 10;
    const recoil = decay(u - B(EV.send), 12) * 1.1;
    const amp = 0.03 + decay(u - B(EV.send), 10) * 0.36 + crackP * 0.28;
    cam.position.set(
      shake(t, 1) * amp,
      1.8 + shake(t, 2) * amp,
      34 - push + recoil - ein(crackP, 2.2) * 24,
    );
    cam.fov = 46 + ein(crackP, 2.0) * 26;
    cam.lookAt(0, 1.2, -16);
    cam.updateProjectionMatrix();

    stage.userData.beamMat.opacity = 0.08 + sendP * 0.10;
    stars.rotation.y = t * 0.018;
    stars.material.uniforms.uTime.value = t;

    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * (0.12 + b * 0.28);
      const r0 = 10 + c * 52;
      let x = Math.cos(ang) * r0;
      let y = (d - 0.35) * 32 + Math.sin(t * 1.2 + a * 20) * 1.1;
      let z = -10 + Math.sin(ang) * r0 * 0.6;
      if (sendP > 0) {
        const pull = eout(sendP, 2) * 0.7;
        x = lerp(x, 0, pull);
        y = lerp(y, 1.5, pull);
      }
      col.set(a > 0.55 ? '#ffd25a' : '#7cc4ff');
      const tw = (0.4 + 0.6 * noise1(t * 5 + a * 40)) * (0.65 + sendP * 1.6);
      return [x, y, z, col.r * tw, col.g * tw, col.b * tw, 0.55 + b * 1.0];
    });
  },

  fx(t, u) {
    const bt = u / BP;
    const send = decay(u - B(EV.send), 12);
    const crack = sat((bt - EV.crack) / 1.1);
    return {
      mb: 3,
      ca: 0.2 + send * 0.9 + crack * 1.3,
      zoom: send * 0.1 + ein(crack, 2.2) * 0.32,
      flash: ein(sat((bt - 3.55) / 0.45), 2.4) * 0.85,
      flashCol: new THREE.Color('#dff2ff'),
      vig: 0.26 * (1 - crack),
      exposure: 1.08 + crack * 0.32,
      warmth: 0.18,
      bloom: 0.32,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP;
    const sendP = sat((bt - EV.send) / 0.32);
    const crackP = sat((bt - EV.crack) / 1.02);
    const fadeUI = 1 - sat((bt - EV.send - 0.05) / 0.28);

    // 极速 0.12s 内即刻弹出标题与输入框，不让首帧发空！
    const intro = expoOut(sat(u / 0.16));
    const titleA = sat(u / 0.10) * fadeUI;
    if (titleA > 0.01) {
      cinemaTitle(ctx, '一句话，开启我的世界', CX, 374 + (1 - intro) * 18, {
        size: 88, color: PAL.ink, alpha: titleA, ls: 4,
      });
    }

    const bw = 1360, bh = 132, bx = (W - bw) / 2, by = 520;
    const typedN = Math.max(2, EV.type.filter((b) => bt >= b).length);
    const typed = [...PROMPT_TEXT].slice(0, typedN).join('');
    const boxA = sat(u / 0.08) * fadeUI;
    if (boxA > 0.01) {
      const sc = lerp(0.96, 1, intro) * (1 + decay(u - B(EV.send), 14) * 0.05);
      ctx.save();
      ctx.globalAlpha = boxA;
      ctx.translate(CX, by + bh / 2 + (1 - intro) * 18);
      ctx.scale(sc, sc);
      ctx.translate(-CX, -(by + bh / 2));

      const last = EV.type.filter((b) => bt >= b).pop();
      if (last !== undefined) {
        const kp = (bt - last) / 0.35;
        if (kp < 1) {
          const cw = measure(ctx, typed, { size: 52, font: FONT.sans, weight: 700 });
          ctx.save();
          ctx.strokeStyle = PAL.gold;
          ctx.globalAlpha = (1 - kp) * 0.45 * boxA;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(bx + 64 + cw, by + bh / 2, 10 + kp * 80, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
      }
      glassPrompt(ctx, bx, by, bw, bh, typed, {
        t: u, pulse: decay(u - B(EV.send), 7), caret: bt < EV.send, placeholder: '',
      });
      ctx.restore();
    }

    if (sendP > 0) {
      const splitW = ein(crackP, 2.0) * (W + 160);
      const beamW = Math.max(4, splitW);
      if (crackP > 0.01) {
        const skyGrad = ctx.createLinearGradient(0, 0, 0, H);
        skyGrad.addColorStop(0, '#2474d6');
        skyGrad.addColorStop(0.55, '#78c3fa');
        skyGrad.addColorStop(1, '#fff3d6');
        ctx.save();
        ctx.fillStyle = skyGrad;
        ctx.globalAlpha = sat(crackP * 1.45);
        ctx.fillRect(CX - beamW / 2, 0, beamW, H);
        ctx.restore();
      }
      const edgeA = sat(sendP * 3.5) * (1 - sat((crackP - 0.72) / 0.28));
      if (edgeA > 0.01) {
        ctx.save();
        ctx.globalAlpha = edgeA;
        ctx.shadowColor = '#ffd25a';
        ctx.shadowBlur = 28;
        ctx.fillStyle = '#ffffff';
        const lw = lerp(10, 18, sendP);
        ctx.fillRect(CX - beamW / 2 - lw / 2, 0, lw, H);
        ctx.fillRect(CX + beamW / 2 - lw / 2, 0, lw, H);
        ctx.restore();
      }
    }
  },
};
