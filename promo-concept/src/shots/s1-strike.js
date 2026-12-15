// S1 STRIKE & WORLD（4–20 拍，2.0–10.0s）：
// v15 升级：
//   1. 新增 6 座环绕远景晴空浮空群岛 + 悬崖瀑布与橡树，彻底消除主岛四周空荡蓝天虚空感！
//   2. 连续角标锚定 + 居中破题滑行归位：
//      - 4.2–14.2 拍（俯冲→双连砸地）：左上角轻巧承接「星辉风弹重锤」，右上角同步提示「第一人称实装俯冲 → 风弹连击 · 地形重塑」，边缘饱满且 0% 遮挡中心动作！
//      - 14.4–19.7 拍（成林大景）：仅 1 行简明大字「一句话 · 造出可玩模组」在中央轻暗幕破题 0.7s → 丝滑滑行归位左上角，右上角呼应「武器·贴图·配方·建筑·装备」，零抽离感！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, lerp, eout, ein, expoOut, decay, TAU, PAL, shake, hash1 } from '../gfx.js';
import { kineticAnchor, cornerPill, cinemaFrameTicks } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeVoxelClouds, VoxelSparks, Dust, WarpLines } from '../world.js';
import { buildWindMace } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';
import { Island } from '../island.js';
import { createSteveRig } from '../assets3d/steve.ts';

const V0_FALL1 = 6.0;
const G_FALL1 = 24.0;
const G_ARC2 = 16.0;
const _m = new THREE.Matrix4();

function addDistantArchipelago(scene) {
  const boxGeo = new THREE.BoxGeometry(2.0, 2.0, 2.0);
  const grass = [], dirt = [], stone = [], log = [], leaf = [], water = [];

  const specs = [
    { x: -46, y: -4,  z: -32, rx: 5, rz: 4, tree: true,  fall: true,  seed: 11 },
    { x:  48, y: -2,  z: -28, rx: 6, rz: 5, tree: true,  fall: true,  seed: 23 },
    { x: -38, y:  5,  z: -62, rx: 7, rz: 5, tree: true,  fall: false, seed: 37 },
    { x:  36, y:  7,  z: -68, rx: 6, rz: 5, tree: true,  fall: true,  seed: 41 },
    { x: -58, y: -8,  z:  10, rx: 5, rz: 4, tree: true,  fall: false, seed: 53 },
    { x:  56, y: -6,  z:  14, rx: 5, rz: 5, tree: true,  fall: false, seed: 67 },
    { x:   0, y: 10,  z: -86, rx: 9, rz: 6, tree: true,  fall: true,  seed: 79 },
  ];

  for (const sp of specs) {
    for (let ix = -sp.rx; ix <= sp.rx; ix++) {
      for (let iz = -sp.rz; iz <= sp.rz; iz++) {
        const d = Math.hypot(ix / sp.rx, iz / sp.rz);
        if (d > 1.0 + (hash1(ix * 5 + iz * 13 + sp.seed) - 0.5) * 0.25) continue;
        const h = d < 0.55 && hash1(ix * 7 + iz * 3 + sp.seed) > 0.5 ? 1 : 0;
        const dep = Math.max(1, Math.round((1.05 - d) * 3.5));
        const wx = sp.x + ix * 2, wy = sp.y + h * 2, wz = sp.z + iz * 2;
        grass.push([wx, wy, wz]);
        for (let dy = 1; dy <= dep; dy++) {
          (dy === 1 ? dirt : stone).push([wx, wy - dy * 2, wz]);
        }
      }
    }
    if (sp.tree) {
      for (let ty = 1; ty <= 2; ty++) log.push([sp.x, sp.y + ty * 2, sp.z]);
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
        leaf.push([sp.x + dx * 2, sp.y + 6, sp.z + dz * 2]);
      }
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        leaf.push([sp.x + dx * 2, sp.y + 8, sp.z + dz * 2]);
      }
    }
    if (sp.fall) {
      for (let fy = 0; fy >= -8; fy--) water.push([sp.x + 2, sp.y + fy * 2, sp.z + sp.rz * 2]);
    }
  }

  const pushIm = (coords, mat) => {
    if (!coords.length) return;
    const im = new THREE.InstancedMesh(boxGeo, mat, coords.length);
    coords.forEach(([x, y, z], i) => { _m.makeTranslation(x, y, z); im.setMatrixAt(i, _m); });
    scene.add(im);
  };
  pushIm(grass, mcBlockMaterial('grass', { roughness: 0.9 }));
  pushIm(dirt, mcBlockMaterial('dirt', { roughness: 0.92 }));
  pushIm(stone, mcBlockMaterial('cobble', { roughness: 0.9 }));
  pushIm(log, mcBlockMaterial('oak_log'));
  pushIm(leaf, mcBlockMaterial('leaves'));
  pushIm(water, mcBlockMaterial('water', { emissiveIntensity: 0.22, transparent: true, opacity: 0.85 }));
}

export const s1 = {
  id: 's1', from: 4, to: 20,
  init(env) {
    const scene = new THREE.Scene();
    const sky = makeCinemaSky('day');
    scene.add(sky);
    scene.fog = new THREE.FogExp2(sky.userData.fogColor, 0.0026);

    const cam = new THREE.PerspectiveCamera(62, 16 / 9, 0.08, 2000);
    scene.add(cam);

    const clouds = makeVoxelClouds({
      count: 32, y: 38, spread: 260, zMin: -220, zMax: 50,
      color: '#ffffff', emissive: '#e6f3ff', emissiveIntensity: 0.22, opacity: 0.94, seed: 21,
    });
    scene.add(clouds);

    const lights = makeCinemaLights('day', { shadow: true, shadowRange: 34 });
    scene.add(lights);

    const flash = new THREE.PointLight('#7dd3fc', 0, 130, 1.3);
    flash.position.set(0, 12, 8);
    scene.add(flash);

    // 远景晴空浮空群岛群，填满天际线景深！
    addDistantArchipelago(scene);

    const island = new Island({ size: 26, seed: 3 });
    island.update(1);
    island.group.position.set(0, -1.8, 0);
    island.trees.forEach((tg) => {
      if (Math.hypot(tg.position.x, tg.position.z) < 6.0) tg.visible = false;
    });
    scene.add(island.group);

    const oreMat = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.85, roughness: 0.36 });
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

    const beamMat = new THREE.MeshBasicMaterial({ color: '#66e0ff', transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const targetBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.6, 36, 16, 1, true), beamMat);
    targetBeam.position.set(0, altarY + 19.5, 0);
    scene.add(targetBeam);

    const tunnelRings = [];
    for (let i = 0; i < 3; i++) {
      const tm = new THREE.MeshBasicMaterial({ color: i % 2 ? '#ffd25a' : '#66e0ff', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const tr = new THREE.Mesh(new THREE.TorusGeometry(3.2 + i * 1.1, 0.10, 10, 48), tm);
      tr.rotation.x = Math.PI / 2;
      tr.position.set(0, altarY + 4.5 + i * 5.2, 0);
      scene.add(tr);
      tunnelRings.push({ mesh: tr, mat: tm, baseY: altarY + 4.5 + i * 5.2 });
    }

    // ── 第一人称 Viewmodel ──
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
    fpMace.scale.setScalar(0.038);
    fpMace.position.set(-0.02, -0.03, -0.08);
    fpMace.rotation.set(-0.32, 0.25, 0.22);
    fpArm.add(fpMace);
    fpArm.position.set(0.54, -0.42, -0.94);
    fpRig.add(fpArm);
    cam.add(fpRig);

    // ── 第三人称全身史蒂夫 + 风弹重锤锁在右手 ──
    const steveRig = createSteveRig();
    steveRig.pickaxe.visible = false;
    steveRig.shadow.visible = false;

    const mace = buildWindMace();
    mace.scale.setScalar(0.088);
    mace.position.set(0, -0.03, 0.07);
    mace.rotation.set(Math.PI * 0.46, 0, -0.04);
    steveRig.parts.armR.grip.add(mace);
    scene.add(steveRig.root);

    const ringMatA = new THREE.MeshBasicMaterial({ color: '#60d6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(1, 0.15, 10, 56), ringMatA);
    ringA.rotation.x = Math.PI / 2;
    scene.add(ringA);

    const ringMatB = new THREE.MeshBasicMaterial({ color: '#ffd25a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(1, 0.09, 8, 56), ringMatB);
    ringB.rotation.x = Math.PI / 2;
    scene.add(ringB);

    const burstMat = new THREE.MeshBasicMaterial({ color: '#7ce8ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const windBurstCol = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.8, 12, 16, 1, true), burstMat);
    scene.add(windBurstCol);

    const windStreaks = new WarpLines(200, 41);
    windStreaks.lines.rotation.x = Math.PI / 2;
    scene.add(windStreaks.lines);

    const sparks = new VoxelSparks(90, { seed: 31, size: 0.36 });
    scene.add(sparks.mesh);

    const dust = new Dust(160, { px: 210, max: 6.5, seed: 44 });
    scene.add(dust.points);

    scene.userData = {
      cam, clouds, lights, flash, island, altar, altarY,
      targetBeam, beamMat, tunnelRings, windBurstCol, burstMat,
      fpRig, fpArm, fpMace, steveRig, mace,
      ringA, ringMatA, ringB, ringMatB, windStreaks, sparks, dust,
    };
    env.s1 = scene;
  },

  frame(t, u, env) {
    const S = env.s1.userData;
    const {
      cam, clouds, flash, island, altar, altarY,
      targetBeam, beamMat, tunnelRings, windBurstCol, burstMat,
      fpRig, fpArm, fpMace, steveRig, mace,
      ringA, ringMatA, ringB, ringMatB, windStreaks, sparks, dust, lights,
    } = S;
    env.scene = env.s1; env.camera = cam;
    const bt = u / BP + 4;

    const hit1Age = (bt - EV.slam1) * BP;
    const hit2Age = (bt - EV.slam2) * BP;
    const hit1P = decay(hit1Age, 8.0);
    const hit2P = decay(hit2Age, 6.4);
    const hitP = Math.max(hit1P, hit2P);
    const isSlam2 = bt >= EV.slam2;

    island.group.position.y = -1.8 - hitP * 0.52;
    island.setProps({
      water: sat((bt - EV.slam1) / 1.6),
      crystals: sat((bt - EV.slam1) / 1.3),
      trees: sat((bt - EV.slam2) / 1.6),
      pick: 0,
    }, t);

    const groundY = altarY + 1.8 - hitP * 0.52;
    altar.position.y = altarY - hitP * 0.52;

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
      const T1 = (EV.slam1 - 4.0) * BP;
      const dt = Math.max(0, (bt - 4.0) * BP);
      const H0 = V0_FALL1 * T1 + 0.5 * G_FALL1 * T1 * T1;
      steveY = groundY + Math.max(0, H0 - V0_FALL1 * dt - 0.5 * G_FALL1 * dt * dt);
      vy = -(V0_FALL1 + G_FALL1 * dt);
    } else if (bt < EV.slam2) {
      const hold = 0.11;
      const dtRaw = (bt - EV.slam1) * BP;
      if (dtRaw < hold) {
        steveY = groundY;
        vy = 0;
        squash = lerp(0.75, 0.92, dtRaw / hold);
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
          const whip = ein(sat((uArc - 0.78) / 0.22), 2.5);
          squash = lerp(1.0, 1.10, pFall * 0.75);
          armRSwing = lerp(-2.72, -0.48, whip);
          armRBend = lerp(-0.52, -0.18, whip);
          armRSpread = lerp(0.24, 0.10, whip);
          armLSwing = lerp(-0.85, 0.55, whip); armLBend = -0.42; armLSpread = -0.30;
          bodyLean = lerp(-0.24, 0.46, whip);
          legLSwing = lerp(-0.55, -0.22, pFall); legLBend = lerp(0.78, 0.32, pFall);
          legRSwing = lerp(0.42, 0.32, pFall); legRBend = lerp(0.62, 0.38, pFall);
          headPitch = lerp(0.35, 0.42, pFall);
        }
      }
    } else {
      const post = sat((bt - EV.slam2) / 1.4);
      const rise = eout(sat((bt - EV.slam2 - 0.30) / 1.3), 2.2);
      steveY = groundY;
      vy = 0;
      squash = 1.0 - decay(hit2Age, 9) * 0.25;
      bodyLean = lerp(0.45, 0.04, rise);
      armRSwing = lerp(-0.48, -0.78, rise);
      armRBend = lerp(-0.18, -0.44, rise);
      armRSpread = lerp(0.10, 0.24, rise);
      armLSwing = lerp(0.55, 0.14, rise);
      armLBend = -0.30;
      armLSpread = -0.16;
      legLSwing = lerp(-0.35, -0.16, rise); legLBend = lerp(0.65, 0.12, rise);
      legRSwing = lerp(0.35, 0.18, rise); legRBend = lerp(0.62, 0.14, rise);
      headPitch = lerp(0.32, -0.06, post);
    }

    const preSlamA = 1 - sat((bt - EV.slam1 + 0.1) / 0.35);
    targetBeam.visible = preSlamA > 0.01;
    beamMat.opacity = preSlamA * (0.28 + sat((bt - 4.0) / 2.0) * 0.24);
    targetBeam.rotation.y = t * 3.0;
    tunnelRings.forEach(({ mesh, mat, baseY }, i) => {
      mesh.visible = preSlamA > 0.01;
      mesh.position.y = baseY;
      mesh.rotation.z = t * (3.5 + i * 1.4) * (i % 2 ? -1 : 1);
      const distCam = Math.abs(steveY + 2.6 - baseY);
      const nearBoost = Math.exp(-distCam * 0.22);
      mesh.scale.setScalar(1.0 + nearBoost * 0.45);
      mat.opacity = preSlamA * (0.35 + nearBoost * 0.55);
    });

    const burstP = sat(hit1Age / 0.50);
    windBurstCol.visible = hit1Age >= 0 && burstP < 0.99;
    windBurstCol.position.set(0, groundY + 3.2 + burstP * 3.0, -0.5);
    windBurstCol.scale.set(0.8 + burstP * 0.75, 0.45 + burstP * 1.0, 0.8 + burstP * 0.75);
    windBurstCol.rotation.y = t * 8.0;
    burstMat.opacity = (1 - burstP) * 0.36;

    const inFP = bt < EV.slam1;
    const pullOut = inFP ? 0 : 1;
    fpRig.visible = inFP;
    steveRig.root.visible = !inFP;

    if (inFP) {
      const fallP = sat((bt - 4.0) / 2.0);
      const strikeDown = ein(sat((bt - 5.45) / 0.55), 2.4);
      fpArm.position.set(
        0.52 - strikeDown * 0.16 + Math.sin(t * 11) * 0.012,
        -0.40 + fallP * 0.12 - strikeDown * 0.24 + Math.cos(t * 9) * 0.01,
        -0.92 - strikeDown * 0.20,
      );
      fpArm.rotation.set(
        lerp(0.24, -0.74, strikeDown),
        lerp(-0.20, 0.18, strikeDown),
        lerp(0.14, -0.26, strikeDown),
      );
      fpMace.userData.vortexA.rotation.z = t * (8.0 + fallP * 14.0);
      fpMace.userData.vortexB.rotation.z = -t * (10.0 + fallP * 16.0);
      fpMace.userData.cap.emissiveIntensity = 2.4 + fallP * 3.2;
    }

    steveRig.update({
      x: 0, y: steveY, z: 0, yaw: 0, scale: 2.05, squash,
      lean: bodyLean, bob: Math.sin(t * 2.8) * 0.03,
      headPitch,
      face: hitP > 0.2 || vy < -10 ? 'excited' : 'confident',
      cape: true, capeWave: 0.70 + sat(-vy / 24) * 0.95 + hitP * 1.0,
      armR: { swing: armRSwing, bend: armRBend, spread: armRSpread },
      armL: { swing: armLSwing, bend: armLBend, spread: armLSpread },
      legL: { swing: legLSwing, bend: legLBend, spread: -0.06 },
      legR: { swing: legRSwing, bend: legRBend, spread: 0.06 },
    }, t);

    mace.userData.cap.emissiveIntensity = 1.8 + sat(-vy / 22) * 1.8 + hitP * 4.6;
    mace.userData.vortexA.rotation.z = t * (5.5 + sat(-vy / 18) * 8.5);
    mace.userData.vortexB.rotation.z = -t * (7.2 + sat(-vy / 18) * 10.5);

    const fpCamPos = new THREE.Vector3(0.0, steveY + 2.6, 2.5);
    const fpLookAt = new THREE.Vector3(0.0, groundY + 0.5, 0.0);

    const launchPull = eout(sat((bt - EV.slam1) / 2.2), 2.0);
    const wide = eout(sat((bt - EV.slam2) / 2.4), 2.1);
    const diveOut = ein(sat((bt - EV.dive) / 1.4), 2.2);
    const orbit = lerp(-0.52, 0.36, sat((bt - EV.slam1) / 10.5));
    const dist3 = lerp(lerp(9.6, 13.8, launchPull), 31.5, wide) - diveOut * 16.0 - hitP * 0.8;
    const tpCamPos = new THREE.Vector3(
      Math.sin(orbit) * dist3,
      lerp(steveY + 3.4, groundY + 13.0, wide) - diveOut * 5.0,
      Math.cos(orbit) * dist3,
    );
    const tpLookAt = new THREE.Vector3(
      0,
      lerp(steveY + 2.8, groundY + 2.5, wide),
      0,
    );

    const amp = hitP * (isSlam2 ? 0.80 : 0.56) + sat(-vy / 30) * 0.16;
    cam.position.lerpVectors(fpCamPos, tpCamPos, pullOut);
    cam.position.x += shake(t, 3) * amp;
    cam.position.y += shake(t, 4) * amp;
    const lookTarget = new THREE.Vector3().lerpVectors(fpLookAt, tpLookAt, pullOut);
    lookTarget.x += shake(t, 5) * amp * 0.35;
    lookTarget.y += shake(t, 6) * amp * 0.35;

    const fallSpeedNorm = sat(-vy / 30);
    const fpFov = 62 + fallSpeedNorm * 22;
    const tpFov = lerp(42, 44, wide) + diveOut * 22 - hitP * 2.5;
    cam.fov = lerp(fpFov, tpFov, pullOut);
    cam.lookAt(lookTarget);
    cam.updateProjectionMatrix();

    const windGain = inFP ? (0.68 + fallSpeedNorm * 0.32) : sat((-vy - 5) / 20) * 0.85;
    windStreaks.lines.visible = windGain > 0.02;
    if (windStreaks.lines.visible) {
      const len = 4.5 + fallSpeedNorm * 16.0;
      windStreaks.update((i, a, b, c) => {
        const ang = a * TAU;
        const rad = lerp(2.6, 12.0, pullOut) + b * 13.0;
        const ly = -((steveY + 26 - ((c * 65 + t * (38 + fallSpeedNorm * 60)) % 65)));
        return [Math.cos(ang) * rad, Math.sin(ang) * rad, ly, len, 0.85 * windGain, 0.96 * windGain, 1.0 * windGain];
      });
    }

    const activeAge = isSlam2 ? hit2Age : hit1Age;
    const rp = sat(activeAge / (isSlam2 ? 0.92 : 0.62));
    ringA.visible = activeAge >= 0 && rp < 0.99;
    ringB.visible = activeAge >= 0 && rp < 0.99;
    ringA.position.set(0, groundY + 0.3, 0);
    ringB.position.set(0, groundY + 0.6, 0);
    ringA.scale.setScalar(lerp(2.0, isSlam2 ? 29 : 16, eout(rp, 2.3)));
    ringMatA.opacity = (1 - rp) * (isSlam2 ? 0.92 : 0.85);
    ringB.scale.setScalar(lerp(1.4, isSlam2 ? 22 : 11, eout(rp, 2.0)));
    ringMatB.opacity = (1 - rp) * (isSlam2 ? 0.86 : 0.72);

    if (activeAge >= 0) {
      sparks.update(activeAge, [0, groundY + 0.6, -0.6], {
        dur: isSlam2 ? 1.15 : 0.72,
        colA: '#ffd25a', colB: '#60d6ff', gravity: 24,
      });
    } else {
      sparks.update(-1, [0, 0, 0]);
    }

    flash.color.set(isSlam2 ? '#ffe08a' : '#66dcff');
    flash.intensity = hitP * (isSlam2 ? 230 : 160);
    lights.userData.key.intensity = 2.85 + hitP * 0.75;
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
    const hit2P = decay((bt - EV.slam2) * BP, 6.4);
    const hitP = Math.max(hit1P, hit2P);
    const dive = sat((bt - EV.dive) / 1.4);
    const introFlash = decay((bt - 4.0) * BP, 11.0);
    const outFlash = ein(sat((bt - 19.35) / 0.65), 2.2);
    const fallingFast = (bt >= 4.0 && bt < 6.1) || (bt > 10.6 && bt < 12.2);
    return {
      mb: fallingFast || hitP > 0.18 || dive > 0.3 ? 6 : 3,
      ca: 0.16 + hitP * 0.95 + dive * 0.75 + (fallingFast ? 0.38 : 0),
      zoom: hitP * 0.14 + ein(dive, 2.2) * 0.28 + (fallingFast ? 0.12 : 0),
      flash: introFlash * 0.56 + hitP * 0.12 + outFlash * 0.42,
      flashCol: new THREE.Color('#eef9ff'),
      vig: 0.15,
      exposure: 1.07 + hitP * 0.06,
      sat: 1.13,
      warmth: 0.55,
      bloom: 0.24,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 4;

    // 1. 动作段（4.2–14.3 拍）：精致对称双角标紧扣 S0 提示词，绝不遮挡中心高空俯冲与暴扣，也绝不让画面四周显得空荡！
    if (bt >= 4.2 && bt < EV.s1TitleFrom + 0.1) {
      const aIn = expoOut(sat((bt - 4.2) / 0.35));
      const aOut = sat((EV.s1TitleFrom + 0.1 - bt) / 0.3);
      const a = Math.min(aIn, aOut);
      cinemaFrameTicks(ctx, 0.28 * a, '#ffffff');
      cornerPill(ctx, '实装武器 · 星辉风弹重锤', 62, 96, {
        align: 'left', accent: PAL.gold, alpha: a, size: 42,
      });
      const stageTag = bt < EV.slam1 ? '第一人称 · 俯冲蓄力' : bt < EV.slam2 ? '风弹腾空 · 蓄力暴扣' : '冲击波 · 重塑生态';
      const stageCol = bt < EV.slam1 ? '#66e0ff' : bt < EV.slam2 ? PAL.gold : PAL.green;
      cornerPill(ctx, stageTag, 1920 - 62, 96, {
        align: 'right', accent: stageCol, alpha: a, size: 42,
      });
    }

    // 2. 成林全景段（14.4–19.7 拍）：1 行大字居中破题 0.7s → 丝滑归位左上角，右上角亮出全链能力标签！
    kineticAnchor(ctx, bt, {
      from: EV.s1TitleFrom,
      dockAt: EV.s1TitleDock,
      dockDur: 0.56,
      to: EV.s1TitleTo,
      title: '一句话 · 造出可玩模组',
      accent: PAL.gold,
      cornerTag: '武器 · 贴图 · 配方 · 建筑 · 装备',
      cornerColor: '#7dd3fc',
      dim: 0.34,
      baseSize: 108,
      dockScale: 0.46,
    });
  },
};
