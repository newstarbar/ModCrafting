// S4 TRUTH & DRAGON CLIMAX（56–72 拍，28.0–36.0s，Drop #2 高潮 → 34.0s Final Drop）：
// v15 升级（彻底消除抽离感 + 零神秘空心圆 + 全程清晰角标陪伴）：
//   1. 56.0–57.5 拍：极简 1 行红框破题「只看截图，不算验证！」（轻透压暗，一眼扫清！）→ 57.5 拍史蒂夫挥剑物理劈碎成玻璃渣！
//   2. 57.6–59.6 拍：1 行绿字「进真游戏 · 实机跑测」居中弹入 → 丝滑归位左上角，全程稳驻伴随末影龙决战！
//   3. 59.6–68.6 拍：右上角 3 枚清晰中文实测状态胶囊（真编译 / 真进服 / 实机验测）随战局逐个点亮绿色 ✓，彻底取代神秘空心圆！
//   4. 68.6–71.8 拍：68.0 拍剑龙对撞后，下方通透落位绿色印章「✓ 实机验证 PASS · 全部达标」，不黑屏、不挡住月下史蒂夫与末影龙！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, clamp, lerp, smooth, eout, expoOut, backOut, decay, TAU, PAL, FONT, rgba, shake, hash1 } from '../gfx.js';
import { cinemaTitle, kineticAnchor, drawLightVeil, bigBadge, rr, text, measure } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeStars, makeVoxelClouds, VoxelSparks, Dust, glowTexture } from '../world.js';
import { mcBlockMaterial } from '../textures.js';
import { createSteveRig } from '../assets3d/steve.ts';
import { attachArmor } from '../assets3d/armor.ts';
import { createAllayRig } from '../assets3d/allay.ts';
import { createDragonRig } from '../assets3d/dragon.ts';

const CX = 960, CY = 510;
const CHECK_LABELS = ['真编译', '真进服', '实机验测'];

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
    const bt = u / BP + 56;

    const clashAge = (bt - EV.clash) * BP;
    const inFreeze = bt >= EV.clash && bt < EV.clash + 0.4;
    const animBt = inFreeze ? EV.clash : bt;
    const animT = inFreeze ? (EV.clash - 56) * BP + 28 : t;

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

    const cleaveAge = animBt - EV.shatter;
    if (cleaveAge >= -0.55 && cleaveAge < 0.75) {
      armRSwing = cleaveAge < 0 ? lerp(-0.35, -2.35, sat((cleaveAge + 0.55) / 0.55)) : lerp(-2.35, -0.25, eout(sat(cleaveAge / 0.25), 2.5));
      armRBend = cleaveAge < 0 ? -0.55 : -0.25;
      bodyLean = cleaveAge < 0 ? 0.05 : 0.32;
    }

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
      letter: 0.36,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 56;

    // 1. 极简 1 行红框破题（56.0–57.5 拍）：0.3s 一眼扫清 → 57.5 拍物理劈碎成玻璃渣！
    if (bt >= 56.0 && bt < EV.shatter) {
      const enter = expoOut(sat((bt - 56.0) / 0.30));
      drawLightVeil(ctx, enter, { accent: PAL.red, dim: 0.36, y: CY });
      ctx.save();
      ctx.globalAlpha = enter;
      ctx.translate(CX, CY);
      const sc = lerp(1.14, 1.0, backOut(sat((bt - 56.0) / 0.34), 1.4));
      ctx.scale(sc, sc);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.6)'; ctx.shadowBlur = 32; ctx.shadowOffsetY = 12;
      rr(ctx, -560, -86, 1120, 172, 26);
      ctx.fillStyle = 'rgba(30, 8, 16, 0.90)'; ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.strokeStyle = PAL.red; ctx.lineWidth = 4.5; ctx.stroke();
      cinemaTitle(ctx, '只看截图，不算验证！', 0, 4, { size: 100, color: '#ffffff', ls: 4, shadowAlpha: 0.45 });
      ctx.restore();
    } else if (bt >= EV.shatter && bt <= EV.shatter + 0.90) {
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
    }

    // 2. 劈碎后 1 行绿字居中破题 (57.6..59.0拍) → 丝滑归位左上角全程陪伴龙战！
    const { dockE } = kineticAnchor(ctx, bt, {
      from: EV.s4TitleFrom,
      dockAt: EV.s4TitleDock,
      dockDur: 0.56,
      to: EV.s4TitleTo,
      title: '进真游戏 · 实机跑测',
      accent: PAL.green,
      titleColor: PAL.ink,
      dim: 0.32,
      baseSize: 106,
      dockScale: 0.46,
    });

    // 3. 右上角三项清晰中文实测状态胶囊（随归位优雅浮现，每过一步实时点亮绿色 ✓！）
    if (bt >= EV.s4TitleDock + 0.2 && bt <= EV.s4TitleTo) {
      const aIn = expoOut(sat((bt - (EV.s4TitleDock + 0.2)) / 0.45));
      const aOut = sat((EV.s4TitleTo - bt) / 0.28);
      const a = Math.min(aIn, aOut);
      if (a > 0.01) {
        const fs = 36;
        const ph = 64;
        const padX = 24;
        const gap = 14;
        const items = CHECK_LABELS.map((lbl, idx) => {
          const done = bt >= EV.checks[idx];
          const str = done ? `✓ ${lbl}` : `○ ${lbl}`;
          const w = measure(ctx, str, { size: fs, font: FONT.sans, weight: 900, ls: 1 }) + padX * 2;
          return { str, w, done, pop: done ? backOut(sat((bt - EV.checks[idx]) / 0.30), 1.6) : 1 };
        });
        const totalW = items.reduce((acc, it) => acc + it.w, 0) + gap * (items.length - 1);
        let curX = 1920 - 62 - totalW;
        items.forEach((it) => {
          const cx = curX + it.w / 2;
          ctx.save();
          ctx.globalAlpha = a;
          ctx.translate(cx, 96);
          ctx.scale(it.pop, it.pop);
          rr(ctx, -it.w / 2, -ph / 2, it.w, ph, 14);
          ctx.fillStyle = it.done ? 'rgba(6, 30, 20, 0.86)' : 'rgba(7, 13, 28, 0.72)';
          ctx.fill();
          ctx.lineWidth = 2.4;
          ctx.strokeStyle = it.done ? PAL.green : rgba('#94a3b8', 0.45);
          ctx.stroke();
          text(ctx, it.str, 0, 2, {
            size: fs, font: FONT.sans, weight: 900, color: it.done ? PAL.green : '#cbd5e1', align: 'center', base: 'middle', ls: 1,
          });
          ctx.restore();
          curX += it.w + gap;
        });
      }
    }

    // 4. 剑龙对撞后（68.6–71.8 拍）：下方通透落位绿色胜利印章，不遮挡月下决战余韵！
    if (bt >= EV.passFrom && bt <= EV.s4TitleTo) {
      const p = sat((bt - EV.passFrom) / 0.34);
      const out = sat((EV.s4TitleTo - bt) / 0.28);
      bigBadge(ctx, 960, 932 + (1 - expoOut(p)) * 28, '✓ 实机验证 PASS · 功能全部达标', {
        size: 52, padX: 48, h: 96, borderColor: PAL.green,
        fillColor: 'rgba(6, 26, 18, 0.90)', textColor: PAL.green,
        alpha: Math.min(sat(p * 2.5), out), scale: backOut(p, 1.5), radius: 22,
      });
    }
  },
};
