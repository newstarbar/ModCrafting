// S1 STRIKE & WORLD（8–24 拍，4.0–12.0s）：
// 晴空日光主世界！稳健完整的浮空岛已就位（绝不出现乱飞碎块糊镜头！），全身史蒂夫手持完整入画的 3D 风弹星辉重锤两记重击（第 10、16 拍）→
// 冲击波瞬间唤醒瀑布、橡木森林、星辉晶簇与绿意大地，重锤与史蒂夫稳居黄金构图绝不撞挡顶部标题！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, lerp, eout, ein, backOut, decay, TAU, PAL, shake, hash1 } from '../gfx.js';
import { cinemaTitle, titleInOut } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeVoxelClouds, VoxelSparks, Dust } from '../world.js';
import { buildWindMace } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';
import { Island } from '../island.js';
import { createSteveRig } from '../assets3d/steve.ts';

export const s1 = {
  id: 's1', from: 8, to: 24,
  init(env) {
    const scene = new THREE.Scene();
    const sky = makeCinemaSky('day');
    scene.add(sky);
    scene.fog = new THREE.FogExp2(sky.userData.fogColor, 0.0034);

    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    const clouds = makeVoxelClouds({
      count: 26, y: 38, spread: 240, zMin: -210, zMax: 30,
      color: '#ffffff', emissive: '#e6f3ff', emissiveIntensity: 0.22, opacity: 0.94, seed: 21,
    });
    scene.add(clouds);

    const lights = makeCinemaLights('day', { shadow: true, shadowRange: 34 });
    scene.add(lights);

    const flash = new THREE.PointLight('#7dd3fc', 0, 120, 1.35);
    flash.position.set(0, 12, 8);
    scene.add(flash);

    // 浮空岛完整落地成形（一开始就是清晰坚实的 Minecraft 大地，绝无乱飞遮挡镜头的方块！）
    const island = new Island({ size: 26, seed: 3 });
    island.update(1);
    island.group.position.set(0, -1.8, 0);
    // 清理中央高地处的树，给史蒂夫与星辉重锤留出宽阔无遮挡的英雄舞台
    island.trees.forEach((tg) => {
      if (Math.hypot(tg.position.x, tg.position.z) < 5.5) tg.visible = false;
    });
    scene.add(island.group);

    // 中央星辉祭坛石座（承接风弹重锤两记雷霆重击）
    const oreMat = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.42, roughness: 0.45 });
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

    // 全身多关节史蒂夫
    const steveRig = createSteveRig();
    steveRig.pickaxe.visible = false;
    steveRig.shadow.visible = false;
    scene.add(steveRig.root);

    // 完整入画的 3D 风弹星辉重锤
    const mace = buildWindMace();
    scene.add(mace);

    // 双层青金风爆冲击环
    const ringMatA = new THREE.MeshBasicMaterial({ color: '#60d6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(1, 0.13, 10, 56), ringMatA);
    ringA.rotation.x = Math.PI / 2;
    scene.add(ringA);

    const ringMatB = new THREE.MeshBasicMaterial({ color: '#ffd25a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 8, 56), ringMatB);
    ringB.rotation.x = Math.PI / 2;
    scene.add(ringB);

    const sparks = new VoxelSparks(78, { seed: 31, size: 0.44 });
    scene.add(sparks.mesh);

    const dust = new Dust(160, { px: 200, max: 6, seed: 44 });
    scene.add(dust.points);

    scene.userData = { cam, clouds, lights, flash, island, altar, altarY, steveRig, mace, ringA, ringMatA, ringB, ringMatB, sparks, dust };
    env.s1 = scene;
  },

  frame(t, u, env) {
    const { cam, clouds, flash, island, altar, altarY, steveRig, mace, ringA, ringMatA, ringB, ringMatB, sparks, dust, lights } = env.s1.userData;
    env.scene = env.s1; env.camera = cam;
    const bt = u / BP + 8;

    const hit1Age = (bt - EV.slam1) * BP;
    const hit2Age = (bt - EV.slam2) * BP;
    const hit1P = decay(hit1Age, 7.5);
    const hit2P = decay(hit2Age, 6.8);
    const hitP = Math.max(hit1P, hit2P);
    const isSlam2 = bt >= EV.slam2;

    // 岛屿整体微微弹入，Slam 1 唤醒星辉晶簇与水波，Slam 2 瞬间绽放整片阳光森林（零乱飞碎块！）
    const popIsland = eout(sat((bt - 8.0) / 1.2), 2.2);
    island.group.scale.setScalar(lerp(0.86, 1.0, popIsland));
    island.group.position.y = -1.8 - hitP * 0.45;
    island.setProps({
      water: sat((bt - EV.slam1 - 0.1) / 1.8),
      crystals: sat((bt - EV.slam1) / 1.6),
      trees: sat((bt - EV.slam2) / 1.8),
      pick: 0,
    }, t);

    const groundY = altarY + 1.8 - hitP * 0.45;
    altar.position.y = altarY - hitP * 0.45;

    // 史蒂夫与重锤严密联动（始终完整居中下方，绝不飘到顶部遮挡大字！）
    let steveY = groundY;
    let armRSwing = -0.5;
    let bodyLean = 0.08;
    let maceX = 2.0, maceY = groundY + 1.4, maceZ = 0.8, maceRotZ = 0.55;

    if (bt < EV.slam1) {
      const p = sat((bt - 8.0) / 2.0);
      const dive = ein(p, 2.1);
      steveY = groundY + lerp(9.5, 0, dive);
      armRSwing = lerp(-2.6, -0.5, dive);
      bodyLean = lerp(-0.18, 0.34, dive);
      maceX = lerp(3.8, 0.9, dive);
      maceY = steveY + lerp(4.8, 1.0, dive);
      maceRotZ = lerp(-1.15, 0.68, dive);
    } else if (bt < EV.slam2) {
      const p = sat((bt - EV.slam1) / 6.0);
      const arc = Math.sin(Math.PI * sat((p - 0.10) / 0.90));
      const drop = sat((bt - (EV.slam2 - 1.15)) / 1.15);
      steveY = groundY + arc * 8.2 * (1 - ein(drop, 2.8) * 0.98);
      armRSwing = drop > 0 ? lerp(-2.7, -0.45, ein(drop, 2.5)) : lerp(-0.5, -2.7, eout(sat(p / 0.52), 2));
      bodyLean = drop > 0 ? lerp(-0.2, 0.40, ein(drop, 2.4)) : lerp(0.32, -0.2, eout(sat(p / 0.48), 2));
      maceX = lerp(0.9, 0.4, drop) + Math.sin(p * Math.PI) * 1.8;
      maceY = steveY + lerp(3.4, 0.9, ein(drop, 2.5));
      maceRotZ = drop > 0 ? lerp(-1.25, 0.78, ein(drop, 2.5)) : lerp(0.68, -1.25, eout(sat(p / 0.52), 2));
    } else {
      // Slam 2 之后：史蒂夫稳立高地中央，风弹重锤稳稳斜插身旁祭坛发光（高度贴近腰胸，绝不撞顶字！）
      const settle = eout(sat((bt - EV.slam2) / 1.8), 2);
      steveY = groundY;
      armRSwing = lerp(-0.45, -1.15, settle);
      bodyLean = lerp(0.40, 0.06, settle);
      maceX = lerp(0.4, 2.5, settle);
      maceY = groundY + lerp(0.9, 1.8, settle) + Math.sin(t * 2.4) * 0.14;
      maceRotZ = lerp(0.78, -0.22, settle);
    }

    steveRig.update({
      x: -2.0, y: steveY, z: 0.9, yaw: 0.55, scale: 2.0,
      lean: bodyLean, bob: Math.sin(t * 2.8) * 0.04,
      face: hitP > 0.25 ? 'excited' : 'confident',
      cape: true, capeWave: 0.6 + hitP * 1.1,
      armR: { swing: armRSwing, bend: 0.34, spread: 0.16 },
      armL: { swing: -armRSwing * 0.3, bend: 0.28, spread: 0.20 },
      legL: { swing: bt < EV.slam2 ? 0.3 : -0.15, bend: bt < EV.slam2 ? 0.4 : 0.1 },
      legR: { swing: bt < EV.slam2 ? -0.3 : 0.18, bend: bt < EV.slam2 ? 0.3 : 0.14 },
    }, t);

    mace.scale.setScalar(0.33);
    mace.position.set(maceX, maceY, maceZ);
    mace.rotation.set(0.12, -0.38, maceRotZ);
    mace.userData.cap.emissiveIntensity = 1.6 + hitP * 4.2;
    mace.userData.vortexA.rotation.z = t * 5.4;
    mace.userData.vortexB.rotation.z = -t * 7.2;

    const activeAge = isSlam2 ? hit2Age : hit1Age;
    const rp = sat(activeAge / (isSlam2 ? 0.88 : 0.58));
    ringA.visible = activeAge >= 0 && rp < 0.99;
    ringB.visible = activeAge >= 0 && rp < 0.99;
    ringA.position.set(0, groundY + 0.3, 0);
    ringB.position.set(0, groundY + 0.6, 0);
    ringA.scale.setScalar(lerp(2.0, isSlam2 ? 28 : 15, eout(rp, 2.3)));
    ringMatA.opacity = (1 - rp) * (isSlam2 ? 0.92 : 0.78);
    ringB.scale.setScalar(lerp(1.4, isSlam2 ? 22 : 11, eout(rp, 2.0)));
    ringMatB.opacity = (1 - rp) * (isSlam2 ? 0.85 : 0.65);

    if (activeAge >= 0) {
      sparks.update(activeAge, [0.4, groundY + 1.0, 0.8], {
        dur: isSlam2 ? 1.15 : 0.65,
        colA: '#ffd25a', colB: '#60d6ff', gravity: 24,
      });
    } else {
      sparks.update(-1, [0, 0, 0]);
    }

    flash.color.set(isSlam2 ? '#ffe08a' : '#66dcff');
    flash.intensity = hitP * (isSlam2 ? 220 : 120);
    lights.userData.key.intensity = 2.85 + hitP * 0.7;

    // 电影运镜：开场清晰三分法近景 → Slam 2 宏大拉远展岛（主体稳居中下部！）→ 20–24 拍顺滑俯冲进 S2
    const pull = eout(sat((bt - EV.slam2) / 3.2), 2.3);
    const dive = ein(sat((bt - EV.dive) / 4.0), 2.3);
    const orbit = lerp(-0.28, 0.36, sat((bt - 8) / 14));
    const amp = hitP * (isSlam2 ? 0.72 : 0.38);
    const dist = lerp(28, 39, pull) - dive * 24 - hitP * 1.4;
    const camY = lerp(groundY + 7.5, groundY + 15.5, pull) - dive * 7.0;
    cam.position.set(
      Math.sin(orbit) * dist + shake(t, 3) * amp,
      camY + shake(t, 4) * amp,
      Math.cos(orbit) * dist,
    );
    cam.fov = lerp(40, 42, pull) + dive * 20 - hitP * 2.5;
    cam.lookAt(
      shake(t, 5) * amp * 0.3,
      lerp(groundY + 3.0, groundY + 1.2, pull) + shake(t, 6) * amp * 0.3,
      0,
    );
    cam.updateProjectionMatrix();

    clouds.userData.update(t);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.08, r = 14 + c * 46;
      col.set(a > 0.55 ? '#fff3cc' : '#80dcff');
      const tw = 0.35 + 0.65 * hash1(i + Math.floor(t * 7));
      return [Math.cos(ang) * r, 5 + d * 24, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.45 + b * 0.7];
    });
  },

  fx(t, u) {
    const bt = u / BP + 8;
    const hit1P = decay((bt - EV.slam1) * BP, 7.5);
    const hit2P = decay((bt - EV.slam2) * BP, 6.8);
    const hitP = Math.max(hit1P, hit2P);
    const dive = sat((bt - EV.dive) / 4.0);
    const introFlash = decay((bt - 8.0) * BP, 9.5);
    const outFlash = ein(sat((bt - 23.2) / 0.8), 2.4);
    return {
      mb: hitP > 0.18 || dive > 0.4 ? 6 : 3,
      ca: 0.16 + hitP * 0.95 + dive * 0.65,
      zoom: hitP * 0.14 + ein(dive, 2.2) * 0.25,
      flash: introFlash * 0.48 + hitP * 0.08 + outFlash * 0.42,
      flashCol: new THREE.Color('#fff5db'),
      vig: 0.15,
      exposure: 1.06 + hitP * 0.06,
      sat: 1.12,
      warmth: 0.55,
      bloom: 0.22,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 8;
    const t1 = titleInOut(bt, 9.8, 14.4, 0.25, 0.4);
    if (t1.alpha > 0.01) {
      cinemaTitle(ctx, '风弹星辉重锤', 960, 126 + t1.yOff, {
        size: 86, color: PAL.ink, alpha: t1.alpha, scale: t1.scale, ls: 5, strokeWidth: 4,
      });
    }
    const t2 = titleInOut(bt, 16.0, 21.2, 0.25, 0.5);
    if (t2.alpha > 0.01) {
      cinemaTitle(ctx, '一击造出主世界', 960, 126 + t2.yOff, {
        size: 88, color: PAL.gold, alpha: t2.alpha, scale: t2.scale, ls: 5, strokeWidth: 4,
      });
    }
  },
};
