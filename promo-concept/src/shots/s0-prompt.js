// S0 SPARK（0–4 拍，0.0–2.0s）：
// 黄金 2 秒高能开屏！不再是空旷黑屏等打字：
//   - 第 0 帧即亮眼：3D 星辉风弹重锤悬浮舞台中央旋转蓄能，青蓝风弹气环 + 金色星尘环绕！
//   - 清晰三段式构图：上方「MODCRAFTING · AI 模组工坊 / 一句话，让 AI 做 MC 模组」点明身份，中间 100% 无遮挡 3D 蓄能重锤，下方极速输入框！
//   - 每敲一字向 3D 重锤注入金光能量；1.375s(2.75拍) 回车瞬间，输入框能量化作光束直灌重锤，风弹气环炸裂化作 3D 传送门，相机全速冲穿旋涡无缝俯冲切入 S1 晴空！

import * as THREE from 'three';
import { B, BP, EV, PROMPT_TEXT } from '../timeline.js';
import { sat, lerp, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, rgba, shake, noise1 } from '../gfx.js';
import { glassPrompt, cinemaTitle, measure, rr, text } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeStars, makeSpotlightStage, Dust, VoxelSparks, WarpLines } from '../world.js';
import { buildWindMace } from '../vox.js';

const W = 1920, H = 1080, CX = 960;

export const s0 = {
  id: 's0', from: 0, to: 4,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 1500);
    const sky = makeCinemaSky('studio', {
      zenith: '#030816', mid: '#091838', horizon: '#1b3d7a', ground: '#040a18',
      haloColor: '#4fa3ff', haloStrength: 0.34, sunDir: [0, 0.18, -1],
    });
    scene.add(sky);
    scene.fog = new THREE.FogExp2('#060f24', 0.0068);

    const stars = makeStars(1100, 420, 11);
    stars.material.uniforms.uScale.value = 0.78;
    stars.material.uniforms.uGain.value = 0.90;
    scene.add(stars);

    const lights = makeCinemaLights('studio', { shadow: false });
    lights.userData.key.intensity = 2.85;
    lights.userData.key.position.set(12, 18, 22);
    scene.add(lights);

    const stage = makeSpotlightStage({ floorY: -9.5, beamColor: '#66b2ff', beamOpacity: 0.11, floorColor: '#060c1b' });
    scene.add(stage);

    // ── 核心 3D 视觉钩子：开帧即在舞台中央旋转蓄能的星辉风弹重锤！ ──
    const maceAnchor = new THREE.Group();
    const mace = buildWindMace();
    mace.scale.setScalar(0.31);
    // 让重锤重心落在屏幕中央偏下一点，彻底避开顶部两行标题与底部输入框！
    mace.position.set(0, -3.2, 0);
    maceAnchor.add(mace);
    maceAnchor.position.set(0, -0.35, 0);
    scene.add(maceAnchor);

    // 环绕重锤的双层 3D 蓄能风弹传送门光环（回车瞬间极速扩张成传送门！）
    const portalMatA = new THREE.MeshBasicMaterial({ color: '#60e6ff', transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const portalRingA = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.10, 12, 64), portalMatA);
    portalRingA.position.set(0, -0.35, -0.5);
    scene.add(portalRingA);

    const portalMatB = new THREE.MeshBasicMaterial({ color: '#ffd25a', transparent: true, opacity: 0.58, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const portalRingB = new THREE.Mesh(new THREE.TorusGeometry(4.8, 0.08, 10, 64), portalMatB);
    portalRingB.position.set(0, -0.35, -1.2);
    scene.add(portalRingB);

    const maceLight = new THREE.PointLight('#66dcff', 55, 65, 1.35);
    maceLight.position.set(0, 2.5, 6.5);
    scene.add(maceLight);
    const goldLight = new THREE.PointLight('#ffd25a', 42, 55, 1.4);
    goldLight.position.set(-5, -1.5, 8);
    scene.add(goldLight);

    // 穿越传送门时的 3D 高速风流速度线
    const warp = new WarpLines(170, 17);
    scene.add(warp.lines);

    // 回车爆发的 3D 金青体素火花
    const sparks = new VoxelSparks(68, { seed: 23, size: 0.34 });
    scene.add(sparks.mesh);

    const dust = new Dust(240, { px: 250, max: 7.5, seed: 19 });
    scene.add(dust.points);

    scene.userData = {
      cam, stars, stage, maceAnchor, mace,
      portalRingA, portalMatA, portalRingB, portalMatB,
      maceLight, goldLight, warp, sparks, dust,
    };
    env.s0 = scene;
  },

  frame(t, u, env) {
    const S = env.s0.userData;
    const { cam, stars, stage, maceAnchor, mace, portalRingA, portalMatA, portalRingB, portalMatB, maceLight, goldLight, warp, sparks, dust } = S;
    env.scene = env.s0; env.camera = cam;
    const bt = u / BP; // 0..4 拍

    const charge = sat(bt / EV.send); // 0→1 随打字持续充能
    const sendAge = (bt - EV.send) * BP;
    const sendP = decay(sendAge, 8.5);
    const portalP = sat((bt - EV.portal) / 1.05);
    const portalE = ein(portalP, 2.2);

    // 每次击键给重锤微脉冲反馈！
    const lastKey = EV.type.filter((b) => bt >= b).pop();
    const keyPulse = lastKey !== undefined ? decay((bt - lastKey) * BP, 18) : 0;

    // 3D 重锤姿态：斜 38° 英雄陈列慢转蓄能 → 回车猛然充能前倾甩出，为相机冲门让出能量中心！
    const introPop = backOut(sat(bt / 0.45), 1.4);
    maceAnchor.scale.setScalar(Math.max(0.01, introPop * (1.0 + keyPulse * 0.035 + sendP * 0.14 + portalE * 0.65)));
    maceAnchor.position.set(
      lerp(0, 3.8, portalE),
      -0.35 + Math.sin(t * 3.2) * 0.20 - portalE * 1.2,
      lerp(0, 6.0, portalE),
    );
    maceAnchor.rotation.set(
      lerp(0.18, -0.75, portalE),
      t * (0.95 + charge * 1.1) + portalE * 1.8,
      lerp(-0.56, -0.20, portalE) + Math.sin(t * 2.4) * 0.05,
    );
    mace.userData.vortexA.rotation.z = t * (5.5 + charge * 8.0 + portalP * 14.0);
    mace.userData.vortexB.rotation.z = -t * (7.2 + charge * 10.0 + portalP * 16.0);
    mace.userData.cap.emissiveIntensity = 2.0 + charge * 1.8 + keyPulse * 1.4 + sendP * 4.5 + portalP * 3.0;

    // 3D 风弹传送门双环：平时优雅慢转环绕重锤 → 回车瞬间爆裂扩张，相机从环心呼啸穿过！
    portalRingA.rotation.set(0.35 + Math.sin(t * 2) * 0.12, t * 0.9, t * 1.6);
    portalRingA.scale.setScalar(lerp(0.95, 1.18, charge) + keyPulse * 0.05 + portalE * 4.8);
    portalMatA.opacity = (0.48 + charge * 0.32 + sendP * 0.25) * (1 - sat((portalP - 0.8) / 0.2));

    portalRingB.rotation.set(-0.42 + Math.cos(t * 1.8) * 0.1, -t * 0.75, -t * 1.2);
    portalRingB.scale.setScalar(lerp(0.92, 1.22, charge) + portalE * 6.2);
    portalMatB.opacity = (0.36 + charge * 0.28 + sendP * 0.35) * (1 - sat((portalP - 0.8) / 0.2));

    maceLight.intensity = 52 + charge * 45 + keyPulse * 26 + sendP * 160 + portalE * 180;
    goldLight.intensity = 38 + charge * 32 + sendP * 120;

    // 回车瞬间火花从重锤炸开
    if (sendAge >= 0) {
      sparks.update(sendAge, [0, 0.8, 0.8], { dur: 0.75, colA: '#ffd25a', colB: '#60e6ff', gravity: 8 });
    } else {
      sparks.update(-1, [0, 0, 0]);
    }

    // 穿门加速 3D 速度线（从回车即亮，直冲 S1 晴空俯冲无缝衔接！）
    const warpGain = sat((bt - EV.send + 0.15) / 0.55);
    warp.lines.visible = warpGain > 0.02;
    if (warp.lines.visible) {
      const len = 3.5 + portalE * 18.0;
      warp.update((i, a, b, c) => {
        const ang = a * TAU;
        const rad = 2.6 + b * 12.0;
        const z = 18 - ((c * 60 + t * (32 + portalE * 80)) % 60);
        const col = a > 0.45 ? [0.42, 0.90, 1.0] : [1.0, 0.85, 0.38];
        return [Math.cos(ang) * rad, 0.6 + Math.sin(ang) * rad, z, len, col[0] * warpGain, col[1] * warpGain, col[2] * warpGain];
      });
    }

    // 摄像机：平滑缓推聚焦重锤 → 回车微震 → 1.475–2.0s 全速穿越风弹传送门直入 S1！
    const push = eout(sat(bt / 2.8), 1.5) * 3.8;
    const amp = 0.03 + sendP * 0.38 + portalP * 0.32;
    cam.position.set(
      shake(t, 1) * amp,
      0.8 + shake(t, 2) * amp,
      24.0 - push - portalE * 22.0,
    );
    cam.fov = 46 + portalE * 36;
    cam.lookAt(0, 0.6, -12);
    cam.updateProjectionMatrix();

    stage.userData.beamMat.opacity = 0.11 + charge * 0.08 + sendP * 0.14;
    stars.rotation.y = t * 0.024;
    stars.material.uniforms.uTime.value = t;

    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * (0.28 + b * 0.45 + charge * 0.5);
      const r0 = lerp(16 + c * 34, 4 + c * 14, charge * 0.65);
      let x = Math.cos(ang) * r0;
      let y = 0.6 + (d - 0.5) * 24 * (1 - charge * 0.35);
      let z = -4 + Math.sin(ang) * r0 * 0.55;
      if (portalP > 0) {
        z += portalE * 38;
      }
      col.set(a > 0.52 ? '#ffd25a' : '#66e0ff');
      const tw = (0.45 + 0.55 * noise1(t * 6 + a * 40)) * (0.75 + charge * 0.8 + sendP * 1.5);
      return [x, y, z, col.r * tw, col.g * tw, col.b * tw, 0.6 + b * 1.05];
    });
  },

  fx(t, u) {
    const bt = u / BP;
    const send = decay(u - B(EV.send), 11);
    const portal = sat((bt - EV.portal) / 1.05);
    return {
      mb: portal > 0.2 ? 6 : 3,
      ca: 0.22 + send * 0.95 + portal * 1.45,
      zoom: send * 0.12 + ein(portal, 2.0) * 0.42,
      // 3.65..4.00 拍纯净晴空蓝白爆闪，无痕切入 S1 蓝天高速俯冲！
      flash: ein(sat((bt - 3.62) / 0.38), 2.2) * 0.92,
      flashCol: new THREE.Color('#e6f6ff'),
      vig: 0.22 * (1 - portal),
      exposure: 1.12 + portal * 0.34,
      sat: 1.16,
      warmth: 0.25,
      bloom: 0.36,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP;
    const sendA = sat((bt - EV.send) / 0.16);
    const fadeUI = 1 - ein(sendA, 1.8);

    // 1. 顶部清晰定位大字（留出充足垂直空间，100% 不与中央 3D 蓄能重锤重叠！）
    const intro = expoOut(sat(u / 0.16));
    const liftOut = ein(sendA, 2.0) * -48;
    const titleA = sat(u / 0.09) * fadeUI;
    if (titleA > 0.01) {
      const kStr = 'MODCRAFTING · AI 模组工坊';
      const kw = measure(ctx, kStr, { size: 42, font: FONT.sans, weight: 900, ls: 4 }) + 58;
      const ky = 90 + (1 - intro) * 14 + liftOut;
      ctx.save();
      ctx.globalAlpha = titleA;
      ctx.translate(CX, ky);
      rr(ctx, -kw / 2, -31, kw, 62, 14);
      ctx.fillStyle = 'rgba(8, 15, 32, 0.84)'; ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = rgba(PAL.gold, 0.82); ctx.stroke();
      ctx.fillStyle = PAL.gold;
      ctx.fillRect(-kw / 2 + 16, -11, 9, 22);
      text(ctx, kStr, 6, 2, { size: 42, font: FONT.sans, weight: 900, color: PAL.gold, align: 'center', base: 'middle', ls: 4 });
      ctx.restore();

      cinemaTitle(ctx, '一句话，让 AI 做 MC 模组', CX, 184 + (1 - intro) * 18 + liftOut, {
        size: 92, color: PAL.ink, accent: '#60e6ff', alpha: titleA, ls: 4, strokeWidth: 5,
      });
    }

    // 2. 下方极速磨砂输入框（与中央 3D 重锤留足呼吸空隙；回车瞬间飞跃汇入重锤！）
    const bw = 1380, bh = 128, bx = (W - bw) / 2, by = 826;
    const typedN = Math.max(2, EV.type.filter((b) => bt >= b).length);
    const typed = [...PROMPT_TEXT].slice(0, typedN).join('');
    const boxFade = 1 - ein(sat((bt - EV.send) / 0.34), 2.0);
    const boxA = sat(u / 0.08) * boxFade;
    if (boxA > 0.01) {
      const pullToMace = ein(sat((bt - EV.send) / 0.34), 2.2);
      const cyNow = lerp(by + bh / 2 + (1 - intro) * 20, 520, pullToMace);
      const scX = lerp(0.96, 1, intro) * lerp(1.0, 0.22, pullToMace);
      const scY = lerp(0.96, 1, intro) * lerp(1.0, 0.45, pullToMace);

      ctx.save();
      ctx.globalAlpha = boxA;
      ctx.translate(CX, cyNow);
      ctx.scale(scX, scY);
      ctx.translate(-CX, -(by + bh / 2));

      const last = EV.type.filter((b) => bt >= b).pop();
      if (last !== undefined && bt < EV.send) {
        const kp = (bt - last) / 0.32;
        if (kp < 1) {
          const cw = measure(ctx, typed, { size: 52, font: FONT.sans, weight: 700 });
          ctx.save();
          ctx.strokeStyle = PAL.gold;
          ctx.globalAlpha = (1 - kp) * 0.52 * boxA;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(bx + 64 + cw, by + bh / 2, 10 + kp * 76, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
      }
      glassPrompt(ctx, bx, by, bw, bh, typed, {
        t: u, pulse: decay(u - B(EV.send), 6), caret: bt < EV.send, placeholder: '',
      });
      ctx.restore();
    }

    // 3. 回车瞬间：金色光束从输入框直冲中央 3D 风弹重锤 + 传送门炫光圆环（零廉价矩形遮挡！）
    if (bt >= EV.send && bt < 3.85) {
      const sp = sat((bt - EV.send) / 0.42);
      const beamA = Math.sin(sp * Math.PI);
      if (beamA > 0.02) {
        ctx.save();
        ctx.globalAlpha = beamA * 0.92;
        const g = ctx.createLinearGradient(CX, 860, CX, 500);
        g.addColorStop(0, rgba(PAL.gold, 0));
        g.addColorStop(0.5, PAL.gold);
        g.addColorStop(1, '#ffffff');
        ctx.shadowColor = PAL.gold;
        ctx.shadowBlur = 32;
        ctx.fillStyle = g;
        const bwBeam = lerp(26, 6, sp);
        ctx.fillRect(CX - bwBeam / 2, 500, bwBeam, 360 * (1 - sp * 0.5));
        ctx.restore();
      }
    }
  },
};
