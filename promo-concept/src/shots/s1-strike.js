// S1 STRIKE & WORLD（4–20 拍，2.0–10.0s）：
// 100% 纯正 MC 第一人称视角 → 丝滑切第三人称全景 + 真重力加速度 + 风弹重锤死锁右手！
//   - 4–8 拍（2.0–4.0s）：纯第一人称视角（相机附带右下角 MC 第一人称右手 + 风弹重锤，迎面高速风流线 + 重力加速度 y = 0.5*g*(T-dt)^2 狂飙俯冲砸向祭坛！）
//   - 8–14 拍（4.0–7.0s）：首砸冲击瞬间切换全身史蒂夫（重锤绑定在 armR.grip 右手拳心），借风弹抛物线 y = v0*dt - 0.5*g*dt^2 弹射至滞空顶点，相机丝滑拉远转第三人称仰拍，再加速砸爆主世界！
//   - 14–20 拍（7.0–10.0s）：绿意橡树、瀑布与晶簇随冲击波全岛绽放，史蒂夫稳健持锤矗立！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, decay, TAU, PAL, shake, hash1 } from '../gfx.js';
import { cinemaTitle, titleInOut } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeVoxelClouds, VoxelSparks, Dust, WarpLines } from '../world.js';
import { buildWindMace } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';
import { Island } from '../island.js';
import { createSteveRig } from '../assets3d/steve.ts';

const G_FALL1 = 20.0;
const G_ARC2 = 22.0;

export const s1 = {
  id: 's1', from: 4, to: 20,
  init(env) {
    const scene = new THREE.Scene();
    const sky = makeCinemaSky('day');
    scene.add(sky);
    scene.fog = new THREE.FogExp2(sky.userData.fogColor, 0.0032);

    const cam = new THREE.PerspectiveCamera(58, 16 / 9, 0.08, 2000);
    scene.add(cam); // 加入场景使第一人称 Viewmodel 随相机精确渲染！

    const clouds = makeVoxelClouds({
      count: 26, y: 42, spread: 240, zMin: -210, zMax: 40,
      color: '#ffffff', emissive: '#e6f3ff', emissiveIntensity: 0.22, opacity: 0.94, seed: 21,
    });
    scene.add(clouds);

    const lights = makeCinemaLights('day', { shadow: true, shadowRange: 34 });
    scene.add(lights);

    const flash = new THREE.PointLight('#7dd3fc', 0, 120, 1.35);
    flash.position.set(0, 12, 8);
    scene.add(flash);

    const island = new Island({ size: 26, seed: 3 });
    island.update(1);
    island.group.position.set(0, -1.8, 0);
    island.trees.forEach((tg) => {
      if (Math.hypot(tg.position.x, tg.position.z) < 6.0) tg.visible = false;
    });
    scene.add(island.group);

    const oreMat = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.55, roughness: 0.42 });
    const stoneMat = mcBlockMaterial('deepslate_brick', { roughness: 0.78 });
    const altar = new THREE.Group();
    const bGeo = new THREE.BoxGeometry(1.8, 1.8, 1.8);
    for (let x = -1; x <= 1; x++) {
      for (let z = -1; z <= 1; z++) {
        const b = new THREE.Mesh(bGeo, (x === 0 && z === 0) ? oreMat : stoneMat);
        b.position.set(x * 1.8, 0.9, z * 1.8);
        b.castShadow = true; b.receiveShadow = true;
        altar.add(b);
      }
    }
    const altarY = island.heightAt(0, 0) - 1.8;
    altar.position.set(0, altarY, 0);
    scene.add(altar);

    // ── 第一人称专属 Viewmodel（相机子对象：纯正 MC 右下角手握 3D 风弹重锤，绝无躯干遮挡！） ──
    const fpRig = new THREE.Group();
    const fpSkinMat = new THREE.MeshStandardMaterial({ color: '#d49a6a', roughness: 0.85 });
    const fpSleeveMat = new THREE.MeshStandardMaterial({ color: '#14b8a6', roughness: 0.88 });
    const fpArm = new THREE.Group();
    const fpForearm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.52), fpSkinMat);
    fpForearm.position.set(0, -0.06, 0.16);
    const fpSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.19, 0.28), fpSleeveMat);
    fpSleeve.position.set(0, -0.06, 0.46);
    fpArm.add(fpForearm, fpSleeve);

    const fpMace = buildWindMace();
    fpMace.scale.setScalar(0.036);
    fpMace.position.set(-0.02, -0.04, -0.08);
    fpMace.rotation.set(-0.32, 0.25, 0.22);
    fpArm.add(fpMace);
    fpArm.position.set(0.56, -0.44, -0.96);
    fpRig.add(fpArm);
    cam.add(fpRig);

    // ── 第三人称全身史蒂夫 + 直接锁在 armR.grip 右手拳心的大尺寸风弹星辉重锤！ ──
    const steveRig = createSteveRig();
    steveRig.pickaxe.visible = false;
    steveRig.shadow.visible = false;

    const mace = buildWindMace();
    mace.scale.setScalar(0.086);
    mace.position.set(0, -0.03, 0.07);
    mace.rotation.set(Math.PI * 0.46, 0, -0.04);
    steveRig.parts.armR.grip.add(mace);
    scene.add(steveRig.root);

    const ringMatA = new THREE.MeshBasicMaterial({ color: '#60d6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(1, 0.14, 10, 56), ringMatA);
    ringA.rotation.x = Math.PI / 2;
    scene.add(ringA);

    const ringMatB = new THREE.MeshBasicMaterial({ color: '#ffd25a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 8, 56), ringMatB);
    ringB.rotation.x = Math.PI / 2;
    scene.add(ringB);

    const windStreaks = new WarpLines(180, 41);
    windStreaks.lines.rotation.x = Math.PI / 2;
    scene.add(windStreaks.lines);

    const sparks = new VoxelSparks(84, { seed: 31, size: 0.34 });
    scene.add(sparks.mesh);

    const dust = new Dust(150, { px: 200, max: 6, seed: 44 });
    scene.add(dust.points);

    scene.userData = { cam, clouds, lights, flash, island, altar, altarY, fpRig, fpArm, fpMace, steveRig, mace, ringA, ringMatA, ringB, ringMatB, windStreaks, sparks, dust };
    env.s1 = scene;
  },

  frame(t, u, env) {
    const { cam, clouds, flash, island, altar, altarY, fpRig, fpArm, fpMace, steveRig, mace, ringA, ringMatA, ringB, ringMatB, windStreaks, sparks, dust, lights } = env.s1.userData;
    env.scene = env.s1; env.camera = cam;
    const bt = u / BP + 4; // 4..20 拍

    const hit1Age = (bt - EV.slam1) * BP;
    const hit2Age = (bt - EV.slam2) * BP;
    const hit1P = decay(hit1Age, 8.0);
    const hit2P = decay(hit2Age, 6.8);
    const hitP = Math.max(hit1P, hit2P);
    const isSlam2 = bt >= EV.slam2;

    island.group.position.y = -1.8 - hitP * 0.48;
    island.setProps({
      water: sat((bt - EV.slam1) / 1.8),
      crystals: sat((bt - EV.slam1) / 1.5),
      trees: sat((bt - EV.slam2) / 1.7),
      pick: 0,
    }, t);

    const groundY = altarY + 1.8 - hitP * 0.48;
    altar.position.y = altarY - hitP * 0.48;

    // ── 真实物理重力运动学 ──
    let steveY = groundY;
    let vy = 0;
    let squash = 1.0;
    let bodyLean = 0.08;
    let armRSwing = -0.8, armRBend = -0.42, armRSpread = 0.16;
    let armLSwing = 0.25, armLBend = -0.35, armLSpread = -0.22;
    let legLSwing = -0.15, legLBend = 0.15;
    let legRSwing = 0.18, legRBend = 0.18;
    let headPitch = 0.0;

    if (bt < EV.slam1) {
      const dt = (bt - 4.0) * BP;
      const T1 = 2.0;
      const rem = Math.max(0, T1 - dt);
      steveY = groundY + 0.5 * G_FALL1 * rem * rem; // 40m → 0m 真实重力加速！
      vy = -G_FALL1 * dt;
    } else if (bt < EV.slam2) {
      const hold = 0.12;
      const dtRaw = (bt - EV.slam1) * BP;
      if (dtRaw < hold) {
        steveY = groundY;
        vy = 0;
        squash = lerp(0.76, 0.92, dtRaw / hold);
        bodyLean = 0.42;
        armRSwing = -0.45; armRBend = -0.2;
        legLSwing = -0.35; legLBend = 0.65;
        legRSwing = 0.35; legRBend = 0.65;
      } else {
        const T2 = (EV.slam2 - EV.slam1) * BP - hold;
        const dt = dtRaw - hold;
        const v0 = 0.5 * G_ARC2 * T2;
        steveY = groundY + Math.max(0, v0 * dt - 0.5 * G_ARC2 * dt * dt);
        vy = v0 - G_ARC2 * dt;

        const uArc = sat(dt / T2);
        if (uArc < 0.52) {
          const pUp = eout(sat(uArc / 0.52), 1.8);
          squash = lerp(1.12, 1.0, pUp);
          armRSwing = lerp(-0.55, -2.72, pUp);
          armRBend = lerp(-0.22, -0.52, pUp);
          armRSpread = lerp(0.12, 0.24, pUp);
          armLSwing = lerp(0.35, -0.85, pUp); armLBend = -0.45; armLSpread = -0.32;
          bodyLean = lerp(0.28, -0.24, pUp);
          legLSwing = lerp(0.35, -0.55, pUp); legLBend = lerp(0.25, 0.78, pUp);
          legRSwing = lerp(-0.25, 0.42, pUp); legRBend = lerp(0.2, 0.62, pUp);
          headPitch = lerp(0.1, 0.35, pUp);
        } else {
          const pFall = sat((uArc - 0.52) / 0.48);
          const whip = ein(sat((uArc - 0.78) / 0.22), 2.6);
          squash = lerp(1.0, 1.09, pFall * 0.7);
          armRSwing = lerp(-2.72, -0.48, whip);
          armRBend = lerp(-0.52, -0.18, whip);
          armRSpread = lerp(0.24, 0.10, whip);
          armLSwing = lerp(-0.85, 0.55, whip); armLBend = -0.42; armLSpread = -0.30;
          bodyLean = lerp(-0.24, 0.45, whip);
          legLSwing = lerp(-0.55, -0.22, pFall); legLBend = lerp(0.78, 0.32, pFall);
          legRSwing = lerp(0.42, 0.32, pFall); legRBend = lerp(0.62, 0.38, pFall);
          headPitch = lerp(0.35, 0.42, pFall);
        }
      }
    } else {
      const post = sat((bt - EV.slam2) / 1.4);
      const rise = eout(sat((bt - EV.slam2 - 0.35) / 1.4), 2.2);
      steveY = groundY;
      vy = 0;
      squash = 1.0 - decay(hit2Age, 9) * 0.24;
      bodyLean = lerp(0.45, 0.05, rise);
      armRSwing = lerp(-0.48, -0.78, rise);
      armRBend = lerp(-0.18, -0.45, rise);
      armRSpread = lerp(0.10, 0.24, rise);
      armLSwing = lerp(0.55, 0.14, rise);
      armLBend = -0.30;
      armLSpread = -0.16;
      legLSwing = lerp(-0.35, -0.16, rise); legLBend = lerp(0.65, 0.12, rise);
      legRSwing = lerp(0.35, 0.18, rise); legRBend = lerp(0.62, 0.14, rise);
      headPitch = lerp(0.32, -0.06, post);
    }

    // ── 第一人称 (4..8.0 拍) → 砸地瞬间丝滑拉远切第三人称全身史蒂夫 (8.0..20 拍) ──
    const inFP = bt < EV.slam1;
    const pullOut = eout(sat((bt - EV.slam1) / 1.8), 2.0);
    fpRig.visible = inFP;
    steveRig.root.visible = !inFP;

    if (inFP) {
      // 第一人称右手持风弹重锤随下坠加速上扬蓄力 → 临触地猛砸压下！
      const fallP = sat((bt - 4.0) / 4.0);
      const strikeDown = ein(sat((bt - 7.15) / 0.85), 2.5);
      fpArm.position.set(
        0.54 - strikeDown * 0.14 + Math.sin(t * 9) * 0.012,
        -0.44 + fallP * 0.10 - strikeDown * 0.22 + Math.cos(t * 7) * 0.01,
        -0.96 - strikeDown * 0.18,
      );
      fpArm.rotation.set(
        lerp(0.18, -0.68, strikeDown),
        lerp(-0.18, 0.16, strikeDown),
        lerp(0.12, -0.24, strikeDown),
      );
      fpMace.userData.vortexA.rotation.z = t * (6.0 + fallP * 10.0);
      fpMace.userData.vortexB.rotation.z = -t * (8.0 + fallP * 12.0);
      fpMace.userData.cap.emissiveIntensity = 1.8 + fallP * 2.4;
    }

    steveRig.update({
      x: 0, y: steveY, z: 0, yaw: 0, scale: 2.05, squash,
      lean: bodyLean, bob: Math.sin(t * 2.8) * 0.03,
      headPitch,
      face: hitP > 0.2 || vy < -12 ? 'excited' : 'confident',
      cape: true, capeWave: 0.65 + sat(-vy / 25) * 0.9 + hitP * 1.0,
      armR: { swing: armRSwing, bend: armRBend, spread: armRSpread },
      armL: { swing: armLSwing, bend: armLBend, spread: armLSpread },
      legL: { swing: legLSwing, bend: legLBend, spread: -0.06 },
      legR: { swing: legRSwing, bend: legRBend, spread: 0.06 },
    }, t);

    mace.userData.cap.emissiveIntensity = 1.6 + sat(-vy / 25) * 1.6 + hitP * 4.5;
    mace.userData.vortexA.rotation.z = t * (5.0 + sat(-vy / 20) * 8.0);
    mace.userData.vortexB.rotation.z = -t * (6.8 + sat(-vy / 20) * 10.0);

    // 第一人称机位：干净俯视脚下飞速逼近的星辉祭坛（绝不穿史蒂夫躯干！）
    const fpCamPos = new THREE.Vector3(0.0, steveY + 2.8, 1.4);
    const fpLookAt = new THREE.Vector3(0.0, groundY + 0.4, 0.0);

    // 第三人称英雄机位（贴近展示空中持锤动作 → Slam2 震撼拉远展岛 → 俯冲进 S2！）
    const wide = eout(sat((bt - EV.slam2) / 2.6), 2.2);
    const diveOut = ein(sat((bt - EV.dive) / 3.5), 2.3);
    const orbit = lerp(0.45, -0.32, sat((bt - EV.slam1) / 10.0));
    const dist3 = lerp(12.8, 32.0, wide) - diveOut * 18.0 - hitP * 1.2;
    const tpCamPos = new THREE.Vector3(
      Math.sin(orbit) * dist3,
      lerp(steveY + 2.6, groundY + 13.5, wide) - diveOut * 6.0,
      Math.cos(orbit) * dist3,
    );
    const tpLookAt = new THREE.Vector3(
      0,
      lerp(steveY + 3.0, groundY + 2.6, wide),
      0,
    );

    const amp = hitP * (isSlam2 ? 0.78 : 0.55) + sat(-vy / 35) * 0.14;
    cam.position.lerpVectors(fpCamPos, tpCamPos, pullOut);
    cam.position.x += shake(t, 3) * amp;
    cam.position.y += shake(t, 4) * amp;
    const lookTarget = new THREE.Vector3().lerpVectors(fpLookAt, tpLookAt, pullOut);
    lookTarget.x += shake(t, 5) * amp * 0.35;
    lookTarget.y += shake(t, 6) * amp * 0.35;

    const fallSpeedNorm = sat(-vy / 36);
    const fpFov = 58 + fallSpeedNorm * 20;
    const tpFov = lerp(42, 44, wide) + diveOut * 20 - hitP * 2.5;
    cam.fov = lerp(fpFov, tpFov, pullOut);
    cam.lookAt(lookTarget);
    cam.updateProjectionMatrix();

    const windGain = sat((-vy - 6) / 24) * 0.85;
    windStreaks.lines.visible = windGain > 0.02;
    if (windStreaks.lines.visible) {
      const len = 3.5 + fallSpeedNorm * 16.0;
      windStreaks.update((i, a, b, c, d) => {
        const ang = a * TAU;
        const rad = lerp(2.8, 12.0, pullOut) + b * 14.0;
        const ly = -((steveY + 30 - ((c * 70 + t * (28 + fallSpeedNorm * 55)) % 70)));
        return [Math.cos(ang) * rad, Math.sin(ang) * rad, ly, len, 0.88 * windGain, 0.96 * windGain, 1.0 * windGain];
      });
    }

    const activeAge = isSlam2 ? hit2Age : hit1Age;
    const rp = sat(activeAge / (isSlam2 ? 0.9 : 0.6));
    ringA.visible = activeAge >= 0 && rp < 0.99;
    ringB.visible = activeAge >= 0 && rp < 0.99;
    ringA.position.set(0, groundY + 0.3, 0);
    ringB.position.set(0, groundY + 0.6, 0);
    ringA.scale.setScalar(lerp(2.0, isSlam2 ? 28 : 16, eout(rp, 2.3)));
    ringMatA.opacity = (1 - rp) * (isSlam2 ? 0.92 : 0.82);
    ringB.scale.setScalar(lerp(1.4, isSlam2 ? 22 : 11, eout(rp, 2.0)));
    ringMatB.opacity = (1 - rp) * (isSlam2 ? 0.85 : 0.68);

    if (activeAge >= 0) {
      sparks.update(activeAge, [0, groundY + 0.6, -0.6], {
        dur: isSlam2 ? 1.15 : 0.7,
        colA: '#ffd25a', colB: '#60d6ff', gravity: 24,
      });
    } else {
      sparks.update(-1, [0, 0, 0]);
    }

    flash.color.set(isSlam2 ? '#ffe08a' : '#66dcff');
    flash.intensity = hitP * (isSlam2 ? 220 : 140);
    lights.userData.key.intensity = 2.85 + hitP * 0.7;
    clouds.userData.update(t);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.08, r = 14 + c * 46;
      col.set(a > 0.55 ? '#fff3cc' : '#80dcff');
      const tw = 0.35 + 0.65 * hash1(i + Math.floor(t * 7));
      return [Math.cos(ang) * r, 5 + d * 28, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.45 + b * 0.7];
    });
  },

  fx(t, u) {
    const bt = u / BP + 4;
    const hit1P = decay((bt - EV.slam1) * BP, 8.0);
    const hit2P = decay((bt - EV.slam2) * BP, 6.8);
    const hitP = Math.max(hit1P, hit2P);
    const dive = sat((bt - EV.dive) / 3.5);
    const introFlash = decay((bt - 4.0) * BP, 10.0);
    const outFlash = ein(sat((bt - 19.2) / 0.8), 2.4);
    const fallingFast = (bt > 6.4 && bt < 8.1) || (bt > 12.6 && bt < 14.2);
    return {
      mb: fallingFast || hitP > 0.18 || dive > 0.4 ? 6 : 3,
      ca: 0.16 + hitP * 0.95 + dive * 0.65 + (fallingFast ? 0.35 : 0),
      zoom: hitP * 0.14 + ein(dive, 2.2) * 0.25 + (fallingFast ? 0.10 : 0),
      flash: introFlash * 0.48 + hitP * 0.12 + outFlash * 0.42,
      flashCol: new THREE.Color('#fff5db'),
      vig: 0.15,
      exposure: 1.06 + hitP * 0.06,
      sat: 1.12,
      warmth: 0.55,
      bloom: 0.22,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 4;
    const t1 = titleInOut(bt, 7.8, 12.2, 0.25, 0.4);
    if (t1.alpha > 0.01) {
      cinemaTitle(ctx, '风弹星辉重锤', 960, 126 + t1.yOff, {
        size: 86, color: PAL.ink, alpha: t1.alpha, scale: t1.scale, ls: 5, strokeWidth: 4,
      });
    }
    const t2 = titleInOut(bt, 14.0, 18.0, 0.25, 0.45);
    if (t2.alpha > 0.01) {
      cinemaTitle(ctx, '一击造出主世界', 960, 126 + t2.yOff, {
        size: 88, color: PAL.gold, alpha: t2.alpha, scale: t2.scale, ls: 5, strokeWidth: 4,
      });
    }
  },
};
