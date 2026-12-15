// S4 TRUTH & DRAGON CLIMAX（56–72 拍，28.0–36.0s，Drop #2 高潮 → 34.0s Final Drop）：
// 严格「文画错开」+ 零滑步史蒂夫 + 真空气动力学飞行末影龙：
//   1. 56.0–59.6 拍（28.0–29.8s 文拍冲突与劈碎）：居中醒目红框「AI 写完代码就结束？/ 只看截图，不算验证！」→ 57.6 拍史蒂夫挥剑劈碎成玻璃渣 →
//      居中绿字重击「真编译 · 启动游戏实测 / AI 亲自进服验证每一项功能」→ 59.6 拍全部清空！
//   2. 59.6–68.8 拍（29.8–34.4s 纯享画拍 · 零文字零神秘空心圆！）：4.6 秒无遮挡满月末影龙决战！
//      弧长锁定无滑步冲刺 + 末影龙掠月向心滚转俯冲 + 真实重力起跳 → 68.0 拍(34.0s Final Drop) 剑龙对撞顿帧！
//   3. 68.8–71.8 拍（34.4–35.9s 文拍实机印章）：居中绿色重击印章「✓ 实机验证 PASS」+ 三枚清晰达标胶囊（真编译通过 / 真启动进服 / 实机交互达标）！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, clamp, lerp, smooth, eout, expoOut, backOut, decay, TAU, PAL, FONT, rgba, shake, hash1 } from '../gfx.js';
import { cinemaTitle, kineticCard, drawCinemaScrim, rr, text, measure } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeStars, makeVoxelClouds, VoxelSparks, Dust, glowTexture } from '../world.js';
import { mcBlockMaterial } from '../textures.js';
import { createSteveRig } from '../assets3d/steve.ts';
import { attachArmor } from '../assets3d/armor.ts';
import { createAllayRig } from '../assets3d/allay.ts';
import { createDragonRig } from '../assets3d/dragon.ts';

const W = 1920, CX = 960, CY = 520;

const SHARDS = Array.from({ length: 22 }, (_, i) => ({
  dx: (hash1(i * 3.1 + 1) - 0.5) * 860,
  dy: (hash1(i * 5.7 + 2) - 0.45) * 440,
  rot: (hash1(i * 7.3 + 3) - 0.5) * 6.0,
  w: 38 + hash1(i * 2.9 + 4) * 62,
  h: 26 + hash1(i * 4.1 + 5) * 44,
  ox: (hash1(i * 6.3 + 6) - 0.5) * 680,
  oy: (hash1(i * 8.9 + 7) - 0.5) * 160,
}));

const _m = new THREE.Matrix4();

const DRAGON_CURVE = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-22.0, 21.5, -34.0),
  new THREE.Vector3(-4.0,  19.0, -38.0),
  new THREE.Vector3(14.0,  16.0, -28.0),
  new THREE.Vector3(4.2,   7.2,  -11.2),
  new THREE.Vector3(-6.5,  14.5, -18.5),
], false, 'centripetal', 0.5);

export const s4 = {
  id: 's4', from: 56, to: 72,
  init(env) {
    const scene = new THREE.Scene();
    const sky = makeCinemaSky('moon', {
      zenith: '#071128', mid: '#12264d', horizon: '#2a4d82', ground: '#0b1830',
      sunDir: [0.06, 0.24, -0.97],
      sunColor: '#f5faff',
      haloColor: '#7cb5ff',
      sunSize: 0.11,
      haloPower: 8.5,
      haloStrength: 0.72,
    });
    scene.add(sky);
    scene.fog = new THREE.FogExp2('#162c52', 0.0095);

    const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 1600);
    const stars = makeStars(1500, 420, 71);
    stars.material.uniforms.uScale.value = 0.75;
    stars.material.uniforms.uGain.value = 0.85;
    scene.add(stars);

    const clouds = makeVoxelClouds({
      count: 20, y: 34, spread: 240, zMin: -240, zMax: -20,
      color: '#8eb2e6', emissive: '#385d99', emissiveIntensity: 0.35, opacity: 0.52, seed: 73,
    });
    scene.add(clouds);

    const lights = makeCinemaLights('moon', { shadow: true, shadowRange: 34 });
    lights.userData.hemi.intensity = 1.18;
    lights.userData.key.intensity = 2.65;
    lights.userData.key.position.set(-10, 32, 24);
    lights.userData.rim.intensity = 1.55;
    lights.userData.rim.color.set('#c084fc');
    scene.add(lights);

    const blkGeo = new THREE.BoxGeometry(2, 2, 2);
    const grassMat = mcBlockMaterial('grass', { roughness: 0.88 });
    const stoneMat = mcBlockMaterial('deepslate_brick', { roughness: 0.8 });
    const cobbleMat = mcBlockMaterial('cobble', { roughness: 0.86 });
    const oreMat = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.55, roughness: 0.45 });
    const logMat = mcBlockMaterial('oak_log');
    const leafMat = mcBlockMaterial('leaves');
    const lampMat = mcBlockMaterial('lantern', { emissiveIntensity: 1.25 });

    const grassList = [], pathList = [];
    for (let x = -22; x <= 22; x++) {
      for (let z = -22; z <= 14; z++) {
        const isPath = Math.abs(x) <= 2 && z >= -10 && z <= 12;
        const hill = (Math.abs(x) > 10 || z < -12) ? Math.round(Math.min(3, (Math.max(Math.abs(x) - 10, -z - 12)) * 0.25)) : 0;
        const pos = [x * 2, -1 + hill * 2, z * 2];
        if (isPath) pathList.push(pos);
        else grassList.push(pos);
      }
    }
    const grassIm = new THREE.InstancedMesh(blkGeo, grassMat, grassList.length);
    grassList.forEach(([x, y, z], i) => { _m.makeTranslation(x, y, z); grassIm.setMatrixAt(i, _m); });
    grassIm.receiveShadow = true;
    scene.add(grassIm);

    const pathIm = new THREE.InstancedMesh(blkGeo, cobbleMat, pathList.length);
    pathList.forEach(([x, y, z], i) => { _m.makeTranslation(x, y, z); pathIm.setMatrixAt(i, _m); });
    pathIm.receiveShadow = true;
    scene.add(pathIm);

    for (const [lx, lz] of [[-10.5, 8], [10.5, 8], [-10.5, -4], [10.5, -4]]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.4, 0.9), logMat);
      post.position.set(lx, 2.2, lz); post.castShadow = true; scene.add(post);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), lampMat);
      lamp.position.set(lx, 5.0, lz); scene.add(lamp);
      const pl = new THREE.PointLight('#ffba5a', 18, 24, 1.6);
      pl.position.set(lx, 5.2, lz); scene.add(pl);
    }

    for (let x = -2; x <= 2; x++) {
      const b = new THREE.Mesh(blkGeo, Math.abs(x) === 1 ? oreMat : stoneMat);
      b.position.set(x * 2, 0.2, -8); b.receiveShadow = true; b.castShadow = true;
      scene.add(b);
    }

    const addRimTree = (tx, tz, sc = 1) => {
      const tg = new THREE.Group();
      const tr = new THREE.Mesh(new THREE.BoxGeometry(2.0, 8.0, 2.0), logMat);
      tr.position.y = 4.0; tr.castShadow = true; tg.add(tr);
      const lf1 = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.0, 7.2), leafMat);
      lf1.position.y = 9.0; lf1.castShadow = true; tg.add(lf1);
      const lf2 = new THREE.Mesh(new THREE.BoxGeometry(4.6, 3.0, 4.6), leafMat);
      lf2.position.y = 12.2; lf2.castShadow = true; tg.add(lf2);
      tg.position.set(tx, 0, tz); tg.scale.setScalar(sc);
      scene.add(tg);
    };
    const treeSpots = [
      [-18, 4, 1.1], [18, 3, 1.15], [-20, -8, 1.25], [20, -9, 1.2],
      [-18, -22, 1.35], [18, -23, 1.3], [-26, -15, 1.4], [26, -16, 1.4],
    ];
    treeSpots.forEach(([x, z, sc]) => addRimTree(x, z, sc));

    const steveRig = createSteveRig();
    steveRig.pickaxe.visible = false;
    steveRig.shadow.visible = false;
    const armorRig = attachArmor(steveRig);
    armorRig.setAll(1);
    scene.add(steveRig.root);

    const allayRig = createAllayRig();
    allayRig.shadow.visible = false;
    scene.add(allayRig.root);
    scene.add(allayRig.trail);

    const dragonRig = createDragonRig();
    scene.add(dragonRig.root);

    const clashRingMat = new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const clashRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.16, 12, 56), clashRingMat);
    clashRing.rotation.x = Math.PI * 0.42;
    scene.add(clashRing);

    const dragonLight = new THREE.PointLight('#e879f9', 65, 75, 1.3);
    scene.add(dragonLight);
    const swordLight = new THREE.PointLight('#60e6ff', 38, 42, 1.4);
    scene.add(swordLight);

    const clashGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#bfeaff', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    clashGlow.scale.setScalar(15);
    scene.add(clashGlow);

    const sparks = new VoxelSparks(90, { seed: 91, size: 0.40 });
    scene.add(sparks.mesh);

    const fireflies = new Dust(200, { px: 230, max: 7, seed: 83 });
    scene.add(fireflies.points);

    scene.userData = {
      cam, stars, clouds, lights, steveRig, armorRig, allayRig, dragonRig,
      clashRing, clashRingMat, dragonLight, swordLight, clashGlow, sparks, fireflies,
    };
    env.s4 = scene;
  },

  frame(t, u, env) {
    const S = env.s4.userData;
    const { cam, stars, clouds, steveRig, armorRig, allayRig, dragonRig, clashRing, clashRingMat, dragonLight, swordLight, clashGlow, sparks, fireflies } = S;
    env.scene = env.s4; env.camera = cam;
    const bt = u / BP + 56; // 56..72 拍

    const clashAge = (bt - EV.clash) * BP;
    const inFreeze = bt >= EV.clash && bt < EV.clash + 0.4;
    const animBt = inFreeze ? EV.clash : bt;
    const animT = inFreeze ? (EV.clash - 56) * BP + 28 : t;

    // ═══════════ 1. 史蒂夫弧长锁定步态 + 真实重力起跳迎击（彻底零滑步！） ═══════════
    const runDurSec = 10.4 * BP;
    const uRun = sat((animBt - 56.0) / 10.4);
    const fRun = smooth(uRun);
    const fDeriv = 6 * uRun * (1 - uRun);
    const totalDist = 14.0;
    const distTraveled = totalDist * fRun;
    const instSpeed = uRun < 1 ? (totalDist * fDeriv) / runDurSec : 0;

    const sx = lerp(-1.5, -2.2, fRun);
    const sz = lerp(9.8, -4.2, fRun);
    const STEP_LEN = 1.65;
    const phase = (distTraveled / STEP_LEN) * Math.PI;
    const walkAmp = smooth(sat(instSpeed / 1.8));

    const crouchP = bt >= 66.0 && bt < 67.0 ? Math.sin(sat((bt - 66.0) / 1.0) * Math.PI) : 0;
    let jumpY = 0;
    let inAir = false;
    if (animBt >= 67.0 && animBt < 69.6) {
      inAir = true;
      const dtJ = (animBt - 67.0) * BP;
      const T_J = 1.3;
      const G_J = 20.0;
      const v0J = 0.5 * G_J * T_J;
      jumpY = Math.max(0, v0J * dtJ - 0.5 * G_J * dtJ * dtJ);
    }
    const landSquash = bt >= 69.6 ? decay((bt - 69.6) * BP, 11) * 0.16 : 0;

    let legLSwing, legLBend, legRSwing, legRBend;
    let armLSwing, armLBend, armLSpread;
    let armRSwing, armRBend, armRSpread;
    let bodyLean, bodyBob;

    if (!inAir) {
      legLSwing = -Math.sin(phase) * 0.82 * walkAmp - crouchP * 0.25 - (1 - walkAmp) * 0.16;
      legLBend = Math.max(0, Math.sin(phase + 0.45)) * 0.78 * walkAmp + 0.08 + crouchP * 0.65 + landSquash * 1.4;
      legRSwing = Math.sin(phase) * 0.82 * walkAmp + crouchP * 0.20 + (1 - walkAmp) * 0.18;
      legRBend = Math.max(0, -Math.sin(phase + 0.45)) * 0.78 * walkAmp + 0.08 + crouchP * 0.65 + landSquash * 1.4;

      armLSwing = Math.sin(phase) * 0.68 * walkAmp + (1 - walkAmp) * 0.22;
      armLBend = -0.32 - 0.36 * walkAmp - crouchP * 0.25;
      armLSpread = -0.16 - crouchP * 0.10;

      armRSwing = -Math.sin(phase) * 0.52 * walkAmp - 0.35;
      armRBend = -0.38 - 0.22 * walkAmp;
      armRSpread = 0.18;

      bodyLean = 0.08 + 0.20 * walkAmp + crouchP * 0.26;
      bodyBob = Math.abs(Math.cos(phase)) * 0.14 * walkAmp - crouchP * 0.22;
    } else {
      const jFrac = sat((animBt - 67.0) / 2.6);
      legLSwing = lerp(-0.55, -0.25, jFrac); legLBend = 0.68;
      legRSwing = lerp(0.45, 0.28, jFrac); legRBend = 0.48;
      armLSwing = 0.45; armLBend = -0.45; armLSpread = -0.30;
      const slash = sat((animBt - EV.clash + 0.25) / 0.45);
      armRSwing = lerp(-2.55, -0.45, eout(slash, 2.4));
      armRBend = lerp(-0.52, -0.24, eout(slash, 2.2));
      armRSpread = 0.24;
      bodyLean = lerp(-0.18, 0.38, eout(slash, 2.4));
      bodyBob = 0;
    }

    // 第 57.6 拍疾冲挥剑劈碎「只看截图，不算验证！」
    const cleaveAge = animBt - EV.shatter;
    if (cleaveAge >= -0.55 && cleaveAge < 0.75) {
      armRSwing = cleaveAge < 0 ? lerp(-0.35, -2.35, sat((cleaveAge + 0.55) / 0.55)) : lerp(-2.35, -0.25, eout(sat(cleaveAge / 0.25), 2.5));
      armRBend = cleaveAge < 0 ? -0.55 : -0.25;
      bodyLean = cleaveAge < 0 ? 0.05 : 0.32;
    }

    // ═══════════ 2. 末影龙真实空气动力学样条飞行 + 全身四肢头颈联动 ═══════════
    const sD = sat((animBt - 56.0) / 16.0);
    const eps = 0.004;
    const pNow = DRAGON_CURVE.getPoint(sD);
    const pPrev = DRAGON_CURVE.getPoint(Math.max(0, sD - eps));
    const pNext = DRAGON_CURVE.getPoint(Math.min(1, sD + eps));

    const velD = pNext.clone().sub(pPrev).divideScalar(2 * eps);
    const accD = pNext.clone().add(pPrev).sub(pNow.clone().multiplyScalar(2)).divideScalar(eps * eps);

    const horizSpd = Math.max(0.01, Math.hypot(velD.x, velD.z));
    const flightYaw = Math.atan2(velD.x, velD.z);
    const flightPitch = -Math.atan2(velD.y, horizSpd);
    const turnCurv = (velD.x * accD.z - velD.z * accD.x) / (horizSpd * horizSpd + 1.0);
    const flightRoll = clamp(-turnCurv * 0.14, -0.56, 0.56);

    const strikeP = smooth(sat((animBt - 63.5) / 4.2));
    const flareP = Math.sin(sat((animBt - 67.2) / 3.4) * Math.PI);

    const wingPhase = (animBt - 56.0) * 3.85 + flareP * 1.4;
    const liftHeave = -Math.cos(wingPhase) * 0.58;
    const dx = pNow.x;
    const dy = pNow.y + liftHeave;
    const dz = pNow.z;

    const toSteveYaw = Math.atan2(sx - dx, sz - dz);
    let relYaw = toSteveYaw - flightYaw;
    while (relYaw > Math.PI) relYaw -= TAU;
    while (relYaw < -Math.PI) relYaw += TAU;
    const trackYaw = clamp(relYaw, -0.65, 0.65);

    const finalPitch = clamp(flightPitch - flareP * 0.42, -0.58, 0.55);
    const roarP = Math.max(
      Math.sin(sat((animBt - 60.5) / 3.5) * Math.PI) * 0.85,
      smooth(sat((animBt - 65.5) / 2.5)),
    );

    dragonRig.update({
      x: dx, y: dy, z: dz,
      yaw: flightYaw,
      bodyPitch: finalPitch,
      bodyRoll: flightRoll * (1 - flareP * 0.6),
      scale: 2.15,
      wingPhase,
      wingAmp: 1.15 + flareP * 0.25,
      wingSpread: 0.72 + flareP * 0.42,
      fold: 0.08 * (1 - flareP),
      neckYaw: trackYaw * 0.62,
      headYaw: trackYaw * 0.38,
      neckPitch: lerp(-0.08, 0.22, strikeP) - flareP * 0.25,
      neckArc: 0.22 + roarP * 0.65,
      headPitch: lerp(0.06, 0.28, strikeP) - flareP * 0.12,
      jaw: 0.14 + roarP * 0.78,
      tailAmp: 0.85,
      tailYaw: -flightRoll * 1.2,
      tailLift: -finalPitch * 0.55,
      tailCurl: 0.25 + strikeP * 0.42,
      legTuckFront: lerp(0.88, 0.12, strikeP),
      legTuckHind: lerp(0.94, 0.26, strikeP),
      legPaddle: lerp(0.32, 0.12, strikeP),
      legReach: lerp(0.0, 0.96, strikeP),
      legSpread: lerp(0.10, 0.82, strikeP),
      glow: 1.25 + decay(clashAge, 5) * 1.5,
    }, animT);

    const steveLookYaw = Math.atan2(dx - sx, dz - sz);
    const steveYaw = lerp(Math.PI, steveLookYaw, smooth(sat((animBt - 62.0) / 5.0)));
    steveRig.update({
      x: sx, y: 0.05 + jumpY, z: sz,
      yaw: steveYaw,
      scale: 2.05,
      squash: 1.0 - crouchP * 0.08 - landSquash,
      lean: bodyLean, bob: bodyBob,
      headPitch: lerp(-0.08, -0.34, strikeP),
      face: animBt >= 65 ? 'excited' : 'focused',
      cape: true, capeWave: 0.5 + walkAmp * 0.65 + (inAir ? 0.8 : 0) + decay(clashAge, 5) * 1.0,
      legL: { swing: legLSwing, bend: legLBend, spread: -0.06 },
      legR: { swing: legRSwing, bend: legRBend, spread: 0.06 },
      armL: { swing: armLSwing, bend: armLBend, spread: armLSpread },
      armR: { swing: armRSwing, bend: armRBend, spread: armRSpread },
    }, animT);
    armorRig.update(animT);
    swordLight.position.set(sx + 1.0, 3.2 + jumpY, sz - 1.0);
    swordLight.intensity = 34 + decay(clashAge, 4) * 140;

    allayRig.update({
      x: sx - 2.6 + Math.sin(animT * 3.4) * 0.6,
      y: 4.2 + Math.sin(animT * 4.8) * 0.45 + jumpY * 0.5,
      z: sz - 1.2,
      yaw: steveYaw - 0.15,
      scale: 2.05, wing: 1.0, glow: 1.2, tilt: Math.sin(animT * 3.4) * 0.18,
    }, animT);

    dragonLight.position.set(dx - 1.5, dy + 1.0, dz + 4.5);
    dragonLight.intensity = 70 + decay(clashAge, 5) * 150;

    const clashPoint = [(sx + dx) * 0.48, (3.6 + jumpY + dy) * 0.48, (sz + dz) * 0.52];
    const rp = sat(clashAge / 0.85);
    clashRing.visible = clashAge >= 0 && rp < 0.99;
    clashRing.position.set(...clashPoint);
    clashRing.scale.setScalar(lerp(1.4, 13.5, eout(rp, 2.2)));
    clashRingMat.opacity = (1 - rp) * 0.72;

    clashGlow.position.set(...clashPoint);
    clashGlow.material.opacity = decay(clashAge, 6.5) * 0.52;

    if (clashAge >= 0) {
      sparks.update(clashAge, clashPoint, { dur: 1.25, colA: '#60e6ff', colB: '#e879f9', gravity: 14 });
    } else if (bt >= EV.shatter) {
      sparks.update((bt - EV.shatter) * BP, [sx + 0.8, 3.2, sz - 2.0], { dur: 0.75, colA: '#ff6b6b', colB: '#5ce68a', gravity: 20 });
    } else {
      sparks.update(-1, [0, 0, 0]);
    }

    const shShake = decay((bt - EV.shatter) * BP, 10) * 0.32 + decay(clashAge, 7) * 0.76;
    let cx, cy, cz, lx, ly, lz;
    if (bt < 60.5) {
      const f = smooth(sat((bt - 56) / 4.5));
      cx = lerp(sx - 3.6, sx - 5.0, f);
      cy = lerp(4.2, 3.5, f);
      cz = lerp(sz + 8.5, sz + 9.2, f);
      lx = lerp(sx + 0.8, (sx + dx) * 0.35, f);
      ly = lerp(3.4, 6.5, f);
      lz = lerp(sz - 6.0, -14.0, f);
    } else if (bt < EV.clash) {
      const f = smooth(sat((bt - 60.5) / 7.5));
      cx = lerp(sx - 5.0, sx - 7.5, f);
      cy = lerp(3.5, 4.8, f);
      cz = lerp(sz + 9.2, sz + 11.8, f);
      lx = lerp((sx + dx) * 0.35, (sx + dx) * 0.52, f);
      ly = lerp(6.5, 6.8, f);
      lz = lerp(-14.0, (sz + dz) * 0.55, f);
    } else {
      const f = eout(sat((bt - EV.clash) / 4.0), 2.1);
      cx = lerp(sx - 7.5, -11.2, f);
      cy = lerp(4.8, 8.8, f);
      cz = lerp(sz + 11.8, 12.2, f);
      lx = lerp((sx + dx) * 0.52, 0.8, f);
      ly = lerp(6.8, 7.6, f);
      lz = lerp((sz + dz) * 0.55, -10.5, f);
    }

    cam.position.set(cx + shake(t, 13) * shShake, cy + shake(t, 14) * shShake, cz);
    cam.fov = 42 - decay(clashAge, 6) * 4.5 + sat((bt - EV.clash) / 4) * 3.5;
    cam.lookAt(lx, ly, lz);
    cam.updateProjectionMatrix();

    stars.rotation.y = t * 0.008;
    stars.material.uniforms.uTime.value = t;
    clouds.userData.update(t);
    fireflies.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.14, r = 5 + c * 28;
      col.set(a > 0.62 ? '#ffd25a' : a > 0.35 ? '#7dd3fc' : '#e879f9');
      const tw = 0.38 + 0.62 * Math.sin(t * 4.5 + i);
      return [Math.cos(ang) * r, 1.2 + d * 18 + Math.sin(t * 2 + i) * 0.6, -4 + Math.sin(ang) * r * 0.85, col.r * tw, col.g * tw, col.b * tw, 0.52 + b * 0.9];
    });
  },

  fx(t, u) {
    const bt = u / BP + 56;
    const sh = decay((bt - EV.shatter) * BP, 10);
    const cl = decay((bt - EV.clash) * BP, 7);
    return {
      mb: cl > 0.15 ? 6 : 3,
      ca: 0.22 + sh * 0.68 + cl * 1.2,
      zoom: sh * 0.12 + cl * 0.22,
      flash: sh * 0.10 + cl * 0.18,
      flashCol: new THREE.Color('#e0f4ff'),
      vig: 0.24,
      exposure: 1.18 + cl * 0.10,
      sat: 1.16,
      warmth: -0.12,
      bloom: 0.34,
      letter: 0.42,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 56;

    // 1. 开场文拍（56.0–59.6 拍）：居中挑战标语 → 57.6 拍被龙剑物理劈碎 → 居中绿字重击阐明真机验证！
    if (bt >= 56.0 && bt < EV.shatter) {
      const enter = expoOut(sat((bt - 56.0) / 0.32));
      drawCinemaScrim(ctx, enter, { accent: PAL.red, dim: 0.64, y: CY });
      // 顶部红字疑问 Kicker
      const kStr = 'AI 写完代码就结束？';
      const kw = measure(ctx, kStr, { size: 46, font: FONT.sans, weight: 900, ls: 4 }) + 64;
      ctx.save();
      ctx.globalAlpha = enter;
      ctx.translate(CX, CY - 146 + (1 - enter) * 18);
      rr(ctx, -kw / 2, -33, kw, 66, 14);
      ctx.fillStyle = 'rgba(34, 10, 18, 0.90)'; ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = PAL.red; ctx.stroke();
      text(ctx, kStr, 0, 2, { size: 46, font: FONT.sans, weight: 900, color: '#ff7a8a', align: 'center', base: 'middle', ls: 4 });
      ctx.restore();

      // 居中巨幅红框警示牌
      ctx.save();
      ctx.globalAlpha = enter;
      ctx.translate(CX, CY + 12);
      const sc = lerp(1.14, 1.0, backOut(sat((bt - 56.0) / 0.35), 1.4));
      ctx.scale(sc, sc);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.6)'; ctx.shadowBlur = 32; ctx.shadowOffsetY = 12;
      rr(ctx, -560, -86, 1120, 172, 26);
      ctx.fillStyle = 'rgba(30, 8, 16, 0.94)'; ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.strokeStyle = PAL.red; ctx.lineWidth = 4.5; ctx.stroke();
      cinemaTitle(ctx, '只看截图，不算验证！', 0, 4, { size: 102, color: '#ffffff', ls: 4, shadowAlpha: 0.45 });
      ctx.restore();
    } else if (bt >= EV.shatter && bt <= EV.s4ClearAt + 0.15) {
      // 劈碎玻璃渣飞溅特效
      const sp = sat((bt - EV.shatter) / 0.85);
      const aShard = 1 - sp;
      if (aShard > 0.02) {
        SHARDS.forEach((s) => {
          const x = CX + s.ox + s.dx * eout(sp, 2);
          const y = CY + s.oy + s.dy * eout(sp, 2) + sp * sp * 220;
          ctx.save();
          ctx.globalAlpha = aShard * 0.92;
          ctx.translate(x, y);
          ctx.rotate(s.rot * sp);
          ctx.fillStyle = 'rgba(255, 82, 102, 0.45)';
          ctx.strokeStyle = 'rgba(255, 226, 230, 0.92)';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(-s.w * 0.5, -s.h * 0.4);
          ctx.lineTo(s.w * 0.5, -s.h * 0.2);
          ctx.lineTo(s.w * 0.3, s.h * 0.5);
          ctx.lineTo(-s.w * 0.4, s.h * 0.3);
          ctx.closePath();
          ctx.fill(); ctx.stroke();
          ctx.restore();
        });
      }

      // 劈碎瞬间居中绿字重击点题 → 59.6 拍彻底退场把 100% 画面还给末影龙空战！
      kineticCard(ctx, bt, {
        from: EV.shatter + 0.06,
        to: EV.s4ClearAt,
        kicker: '自动编译 · 真实启动',
        title: '进真游戏 · 实机跑测验证',
        sub: 'AI 亲自进入我的世界验收每个功能',
        accent: PAL.green,
        titleColor: PAL.green,
        subColor: PAL.ink,
        style: 'slam',
        dim: 0.58,
        y: CY,
        titleSize: 108,
        inDur: 0.30,
        outDur: 0.28,
      });
    }

    // 59.6–68.8 拍（4.6s）：100% 零文字、零右上角空心圆！纯享无滑步史蒂夫 × 真空气动力学末影龙高空决战！

    // 2. 决战对撞后胜利验证印章（68.8–71.8 拍，1.5s）：居中绿色重击印章 + 三项清晰实测指标！
    kineticCard(ctx, bt, {
      from: EV.passFrom,
      to: EV.passTo,
      kicker: 'MODCRAFTING · 自动化实机验测',
      title: '✓ 实机验证 PASS',
      pills: [
        { label: '真编译通过',   color: PAL.green },
        { label: '真启动进服',   color: '#7dd3fc' },
        { label: '实机交互达标', color: PAL.gold },
      ],
      accent: PAL.green,
      titleColor: PAL.green,
      style: 'slam',
      dim: 0.62,
      y: 530,
      titleSize: 118,
      inDur: 0.34,
      outDur: 0.30,
    });
  },
};
