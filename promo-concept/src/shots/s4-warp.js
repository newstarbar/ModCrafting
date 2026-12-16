// S4 TRUTH & DRAGON CLIMAX（56–72 拍，28.0–36.0s，Drop #2 高潮 → 34.0s Final Drop）：
// v16 电影级月夜史诗决战 + 强反差破题：
//   1. 纯正冷暖分离月夜光影（MC 方形满月 + 深邃幽蓝夜色 + 暖黄灯笼池光 + PMREM 龙甲/巨剑银紫反光，彻底告别“白天涂蓝”假夜景！）
//   2. 56.0–57.5 拍：高危警示红牌「只看截图，不算验证！」→ 57.5 拍亮出贯穿屏幕的青白月牙剑光一刀劈碎成 36 片飞散碎晶！
//   3. 57.8–68.0 拍：左上角无框绿标「进真游戏 · 实机跑测 / 内置 Observer V2 · 自动断言」+ 右上角三项实时勾选（真编译 / 真进服 / 实机验测），
//      中央 100% 爽看史蒂夫零滑步疾奔与末影龙吐息俯冲！
//   4. 68.0 拍（34.0s Final Drop）：3D 青蓝巨剑月牙斩击波 × 紫红末影龙冲击对撞 + 0.18s 电影顿帧 + 变形宽银幕眩光 → 68.6 拍落位「✓ 实机验证 PASS · 功能全部达标」！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, clamp, lerp, smooth, eout, expoOut, backOut, decay, TAU, PAL, FONT, rgba, shake, hash1 } from '../gfx.js';
import { cinemaTitle, editorialLockup, drawLightVeil, bigBadge, mcBossBar, rr, text, measure } from '../ui.js';
import { makeCinemaSky, makeEnvMap, makeCinemaLights, makeStars, makeVoxelClouds, VoxelSparks, Dust, glowTexture } from '../world.js';
import { mcBlockMaterial } from '../textures.js';
import { createSteveRig } from '../assets3d/steve.ts';
import { attachArmor } from '../assets3d/armor.ts';
import { createAllayRig } from '../assets3d/allay.ts';
import { createDragonRig } from '../assets3d/dragon.ts';

const CX = 960, CY = 510;
const CHECK_LABELS = ['真编译', '真进服', '实机验测'];

const SHARDS = Array.from({ length: 36 }, (_, i) => ({
  dx: (hash1(i * 3.1 + 1) - 0.5) * 1080,
  dy: (hash1(i * 5.7 + 2) - 0.45) * 560,
  rot: (hash1(i * 7.3 + 3) - 0.5) * 7.5,
  w: 28 + hash1(i * 2.9 + 4) * 58,
  h: 20 + hash1(i * 4.1 + 5) * 42,
  ox: (hash1(i * 6.3 + 6) - 0.5) * 760,
  oy: (hash1(i * 8.9 + 7) - 0.5) * 160,
  hot: i % 4 === 0,
}));

const _m = new THREE.Matrix4();

const DRAGON_CURVE = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-20.0, 22.5, -34.0),
  new THREE.Vector3(-3.0,  20.5, -36.0),
  new THREE.Vector3(10.5,  18.5, -26.0),
  new THREE.Vector3(4.0,   8.2,  -11.2),
  new THREE.Vector3(-6.5,  15.2, -18.5),
], false, 'centripetal', 0.5);

export const s4 = {
  id: 's4', from: 56, to: 72,
  init(env) {
    const scene = new THREE.Scene();
    const skyOpts = {
      zenith: '#020612', mid: '#081532', horizon: '#162f5c', ground: '#040a18',
      sunDir: [0.06, 0.25, -0.96],
      sunColor: '#f2f8ff',
      haloColor: '#66a3ff',
      sunSize: 0.095,
      haloPower: 7.5,
      haloStrength: 0.68,
      squareSun: 1.0,
    };
    const sky = makeCinemaSky('moon', skyOpts);
    scene.add(sky);
    scene.environment = makeEnvMap(env.renderer, 'moon', skyOpts);
    scene.fog = new THREE.FogExp2('#0d1d3a', 0.0115);

    const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 1600);
    const stars = makeStars(1700, 420, 71);
    stars.material.uniforms.uScale.value = 0.80;
    stars.material.uniforms.uGain.value = 0.92;
    scene.add(stars);

    const clouds = makeVoxelClouds({
      count: 20, y: 34, spread: 240, zMin: -240, zMax: -20,
      color: '#5a7db5', emissive: '#223e70', emissiveIntensity: 0.30, opacity: 0.45, seed: 73,
    });
    scene.add(clouds);

    // 真·月夜冷暖电影布光：压低环境底亮，凸显暖黄路灯、银蓝月光与紫红龙焰的高反差！
    const lights = makeCinemaLights('moon', { shadow: true, shadowRange: 34 });
    lights.userData.hemi.intensity = 0.52;
    lights.userData.key.intensity = 1.75;
    lights.userData.key.position.set(-10, 32, 24);
    lights.userData.rim.intensity = 1.55;
    lights.userData.rim.color.set('#c084fc');
    scene.add(lights);

    const blkGeo = new THREE.BoxGeometry(2, 2, 2);
    const grassMat = mcBlockMaterial('grass', { roughness: 0.92 });
    const stoneMat = mcBlockMaterial('deepslate_brick', { roughness: 0.72 });
    const cobbleMat = mcBlockMaterial('cobble', { roughness: 0.86 });
    const oreMat = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.85, roughness: 0.36 });
    const logMat = mcBlockMaterial('oak_log');
    const leafMat = mcBlockMaterial('spruce_leaves');
    const lampMat = mcBlockMaterial('lantern', { emissiveIntensity: 1.45 });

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
      const pl = new THREE.PointLight('#ffaa42', 36, 26, 1.5);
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
    // 周边环林避让末影龙 15.5m 翼展俯冲航道（右侧拉宽为开阔月下林间空域，彻底杜绝穿树穿模！）
    const treeSpots = [
      [-19, 4, 1.08],  [21, 7, 1.05],
      [-22, -8, 1.18], [28, -5, 1.12],
      [-24, -22, 1.25], [31, -20, 1.18],
      [-30, -15, 1.32], [35, -34, 1.25],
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

    // 剑龙对撞双层冲击环 + 3D 青白月牙斩击波！
    const clashRingMat = new THREE.MeshBasicMaterial({ color: '#60e6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const clashRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.18, 12, 56), clashRingMat);
    clashRing.rotation.x = Math.PI * 0.42;
    scene.add(clashRing);

    const clashRing2Mat = new THREE.MeshBasicMaterial({ color: '#f0abfc', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const clashRing2 = new THREE.Mesh(new THREE.TorusGeometry(1, 0.12, 10, 56), clashRing2Mat);
    clashRing2.rotation.x = Math.PI * 0.56;
    clashRing2.rotation.y = 0.45;
    scene.add(clashRing2);

    // 3D 月牙青蓝剑气弧
    const slashGeo = new THREE.RingGeometry(2.6, 4.4, 32, 1, -Math.PI * 0.42, Math.PI * 0.84);
    const slashMat = new THREE.MeshBasicMaterial({ color: '#a5f3fc', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    const swordSlash = new THREE.Mesh(slashGeo, slashMat);
    scene.add(swordSlash);

    const dragonLight = new THREE.PointLight('#e879f9', 80, 82, 1.25);
    scene.add(dragonLight);
    const swordLight = new THREE.PointLight('#60e6ff', 48, 48, 1.35);
    scene.add(swordLight);

    const clashGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#e0f7ff', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    clashGlow.scale.setScalar(18);
    scene.add(clashGlow);

    const sparks = new VoxelSparks(92, { seed: 91, size: 0.26 });
    scene.add(sparks.mesh);

    const fireflies = new Dust(220, { px: 240, max: 7.5, seed: 83 });
    scene.add(fireflies.points);

    scene.userData = {
      cam, stars, clouds, lights, steveRig, armorRig, allayRig, dragonRig,
      clashRing, clashRingMat, clashRing2, clashRing2Mat, swordSlash, slashMat,
      dragonLight, swordLight, clashGlow, sparks, fireflies,
    };
    env.s4 = scene;
  },

  frame(t, u, env) {
    const S = env.s4.userData;
    const {
      cam, stars, clouds, steveRig, armorRig, allayRig, dragonRig,
      clashRing, clashRingMat, clashRing2, clashRing2Mat, swordSlash, slashMat,
      dragonLight, swordLight, clashGlow, sparks, fireflies,
    } = S;
    env.scene = env.s4; env.camera = cam;
    const bt = u / BP + 56;

    const clashAge = (bt - EV.clash) * BP;
    const inFreeze = bt >= EV.clash && bt < EV.clash + 0.36;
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
      scale: 2.22,
      wingPhase,
      wingAmp: 1.18 + flareP * 0.25,
      wingSpread: 0.74 + flareP * 0.42,
      fold: 0.08 * (1 - flareP),
      neckYaw: trackYaw * 0.62,
      headYaw: trackYaw * 0.38,
      neckPitch: lerp(-0.08, 0.22, strikeP) - flareP * 0.25,
      neckArc: 0.24 + roarP * 0.68,
      headPitch: lerp(0.06, 0.28, strikeP) - flareP * 0.12,
      jaw: 0.14 + roarP * 0.82,
      tailAmp: 0.88,
      tailYaw: -flightRoll * 1.2,
      tailLift: -finalPitch * 0.55,
      tailCurl: 0.25 + strikeP * 0.45,
      legTuckFront: lerp(0.88, 0.12, strikeP),
      legTuckHind: lerp(0.94, 0.26, strikeP),
      legPaddle: lerp(0.32, 0.12, strikeP),
      legReach: lerp(0.0, 0.96, strikeP),
      legSpread: lerp(0.10, 0.82, strikeP),
      glow: 1.45 + decay(clashAge, 4.5) * 1.8,
    }, animT);

    const steveLookYaw = Math.atan2(dx - sx, dz - sz);
    const steveYaw = lerp(Math.PI, steveLookYaw, smooth(sat((animBt - 62.0) / 5.0)));
    steveRig.update({
      x: sx, y: 0.05 + jumpY, z: sz,
      yaw: steveYaw,
      scale: 2.08,
      squash: 1.0 - crouchP * 0.08 - landSquash,
      lean: bodyLean, bob: bodyBob,
      headPitch: lerp(-0.08, -0.34, strikeP),
      face: 'determined',
      cape: true, capeWave: 0.55 + walkAmp * 0.68 + (inAir ? 0.85 : 0) + decay(clashAge, 5) * 1.1,
      legL: { swing: legLSwing, bend: legLBend, spread: -0.06 },
      legR: { swing: legRSwing, bend: legRBend, spread: 0.06 },
      armL: { swing: armLSwing, bend: armLBend, spread: armLSpread },
      armR: { swing: armRSwing, bend: armRBend, spread: armRSpread },
    }, animT);
    armorRig.update(animT);
    swordLight.position.set(sx + 1.0, 3.2 + jumpY, sz - 1.0);
    swordLight.intensity = 42 + decay(clashAge, 4) * 180;

    allayRig.update({
      x: sx - 2.6 + Math.sin(animT * 3.4) * 0.6,
      y: 4.2 + Math.sin(animT * 4.8) * 0.45 + jumpY * 0.5,
      z: sz - 1.2,
      yaw: steveYaw - 0.15,
      scale: 2.08, wing: 1.0, glow: 1.35, tilt: Math.sin(animT * 3.4) * 0.18,
    }, animT);

    dragonLight.position.set(dx - 1.5, dy + 1.0, dz + 4.5);
    dragonLight.intensity = 82 + decay(clashAge, 4.5) * 180;

    const clashPoint = [(sx + dx) * 0.48, (3.6 + jumpY + dy) * 0.48, (sz + dz) * 0.52];
    const rp = sat(clashAge / 0.92);
    clashRing.visible = clashAge >= 0 && rp < 0.99;
    clashRing.position.set(...clashPoint);
    clashRing.scale.setScalar(lerp(1.5, 15.5, eout(rp, 2.2)));
    clashRingMat.opacity = (1 - rp) * 0.85;

    clashRing2.visible = clashAge >= 0 && rp < 0.99;
    clashRing2.position.set(...clashPoint);
    clashRing2.scale.setScalar(lerp(1.1, 12.2, eout(rp, 2.0)));
    clashRing2Mat.opacity = (1 - rp) * 0.78;

    // 3D 月牙斩击波在碰撞瞬间划出震撼半弧！
    const slAge = (bt - (EV.clash - 0.18)) * BP;
    const slP = sat(slAge / 0.55);
    swordSlash.visible = slAge >= 0 && slP < 0.99;
    if (swordSlash.visible) {
      swordSlash.position.set(clashPoint[0], clashPoint[1], clashPoint[2] + 0.6);
      swordSlash.rotation.set(0.35, -0.45, lerp(-1.2, 0.85, eout(slP, 2.0)));
      swordSlash.scale.setScalar(lerp(0.75, 2.45, eout(slP, 2.2)));
      slashMat.opacity = Math.sin(slP * Math.PI) * 0.95;
    }

    clashGlow.position.set(...clashPoint);
    clashGlow.material.opacity = decay(clashAge, 6.2) * 0.40;

    if (clashAge >= 0) {
      sparks.update(clashAge, clashPoint, { dur: 1.35, colA: '#60e6ff', colB: '#f0abfc', gravity: 13 });
    } else if (bt >= EV.shatter) {
      sparks.update((bt - EV.shatter) * BP, [sx + 1.0, 3.0, sz - 4.4], { dur: 0.72, colA: '#ff6b6b', colB: '#5ce68a', gravity: 20 });
    } else {
      sparks.update(-1, [0, 0, 0]);
    }

    const shShake = decay((bt - EV.shatter) * BP, 10) * 0.36 + decay(clashAge, 6.5) * 0.88;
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
    cam.fov = 42 - decay(clashAge, 5.5) * 5.2 + sat((bt - EV.clash) / 4) * 3.5;
    cam.lookAt(lx, ly, lz);
    cam.updateProjectionMatrix();

    stars.rotation.y = t * 0.008;
    stars.material.uniforms.uTime.value = t;
    clouds.userData.update(t);
    fireflies.update((i, a, b, c, d, col) => {
      // 约 35% 粒子化作环绕末影龙轨迹飘散的紫红龙息余烬！
      if (i < 75) {
        const lag = ((i / 75) * 0.22);
        const pt = DRAGON_CURVE.getPoint(Math.max(0, sD - lag));
        col.set(i % 2 === 0 ? '#f0abfc' : '#c084fc');
        const tw = 0.55 + 0.45 * Math.sin(t * 7 + i);
        return [
          pt.x + (a - 0.5) * 5.2,
          pt.y + (b - 0.5) * 3.8 + Math.sin(t * 3 + i) * 0.5,
          pt.z + (c - 0.5) * 5.2,
          col.r * tw * 1.2, col.g * tw * 1.2, col.b * tw * 1.2, 0.65 + d * 1.1,
        ];
      }
      const ang = a * TAU + t * 0.14, r = 5 + c * 28;
      col.set(a > 0.62 ? '#ffd25a' : a > 0.35 ? '#7dd3fc' : '#e879f9');
      const tw = 0.38 + 0.62 * Math.sin(t * 4.5 + i);
      return [Math.cos(ang) * r, 1.2 + d * 18 + Math.sin(t * 2 + i) * 0.6, -4 + Math.sin(ang) * r * 0.85, col.r * tw, col.g * tw, col.b * tw, 0.52 + b * 0.9];
    });
  },

  fx(t, u) {
    const bt = u / BP + 56;
    const sh = decay((bt - EV.shatter) * BP, 10);
    const cl = decay((bt - EV.clash) * BP, 6.5);
    const warn = bt < EV.shatter ? 0.16 * Math.sin(t * 28) * 0.5 + 0.08 : 0;
    return {
      mb: cl > 0.14 ? 6 : 3,
      ca: 0.20 + sh * 0.85 + cl * 1.45,
      zoom: sh * 0.14 + cl * 0.26,
      flash: sh * 0.14 + cl * 0.22,
      glitch: warn > 0 && bt > 57.15 ? 0.25 : 0,
      flashCol: new THREE.Color('#e2f6ff'),
      vig: 0.28,
      exposure: 1.04 + cl * 0.14,
      sat: 1.15,
      warmth: -0.18,
      bloom: 0.36,
      streak: 0.14 + sh * 0.30 + cl * 0.44,
      letter: 0.38,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 56;

    // 1. 强反差红警破题（56.0–57.5 拍）→ 57.5 拍被亮青剑气一刀斜劈粉碎！
    if (bt >= 56.0 && bt < EV.shatter) {
      const enter = expoOut(sat((bt - 56.0) / 0.28));
      drawLightVeil(ctx, enter, { accent: PAL.red, dim: 0.40, y: CY });
      ctx.save();
      ctx.globalAlpha = enter;
      ctx.translate(CX, CY);
      const sc = lerp(1.14, 1.0, backOut(sat((bt - 56.0) / 0.32), 1.4));
      ctx.scale(sc, sc);
      ctx.shadowColor = 'rgba(255, 50, 80, 0.38)'; ctx.shadowBlur = 42; ctx.shadowOffsetY = 10;
      rr(ctx, -600, -88, 1200, 176, 22);
      ctx.fillStyle = 'rgba(26, 6, 14, 0.90)'; ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      // 警示顶部红条 + 细框
      ctx.strokeStyle = PAL.red; ctx.lineWidth = 3.5; ctx.stroke();
      ctx.fillStyle = PAL.red;
      rr(ctx, -560, -88, 1120, 6, 3); ctx.fill();
      cinemaTitle(ctx, '⚠  只看截图，不算验证！', 0, 4, { size: 94, color: '#ffffff', accent: PAL.red, ls: 4, shadowAlpha: 0.48 });
      ctx.restore();
    } else if (bt >= EV.shatter && bt <= EV.shatter + 0.95) {
      const sp = sat((bt - EV.shatter) / 0.88);
      // 劈碎瞬间的亮青斜向剑痕光带！
      if (sp < 0.35) {
        const slA = 1 - sp / 0.35;
        ctx.save();
        ctx.globalAlpha = slA;
        ctx.translate(CX, CY);
        ctx.rotate(-0.32);
        const sg = ctx.createLinearGradient(-820, 0, 820, 0);
        sg.addColorStop(0, 'rgba(96,230,255,0)');
        sg.addColorStop(0.5, '#ffffff');
        sg.addColorStop(1, 'rgba(96,230,255,0)');
        ctx.shadowColor = '#60e6ff'; ctx.shadowBlur = 34;
        ctx.fillStyle = sg;
        ctx.fillRect(-820, -10 * slA, 1640, 20 * slA);
        ctx.restore();
      }
      const aShard = 1 - sp;
      if (aShard > 0.02) {
        SHARDS.forEach((s) => {
          const x = CX + s.ox + s.dx * eout(sp, 2);
          const y = CY + s.oy + s.dy * eout(sp, 2) + sp * sp * 240;
          ctx.save();
          ctx.globalAlpha = aShard * 0.94;
          ctx.translate(x, y);
          ctx.rotate(s.rot * sp);
          ctx.fillStyle = s.hot ? 'rgba(96, 230, 255, 0.55)' : 'rgba(255, 72, 96, 0.52)';
          ctx.strokeStyle = s.hot ? '#ffffff' : 'rgba(255, 226, 230, 0.92)';
          ctx.lineWidth = 2.0;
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

    // 2. 劈碎后左上角无框翠绿电影排版（中央 100% 爽看月夜剑龙大战！）
    editorialLockup(ctx, bt, {
      from: EV.s4TitleFrom,
      to: EV.s4TitleTo,
      title: '进真游戏 · 实机跑测',
      subtitle: '内置 Observer V2 · 全自动实机断言',
      accent: PAL.green,
      position: 'top-left',
      titleSize: 60,
      subSize: 28,
    });

    // 3. 右上角三项实时实测状态胶囊（真编译 → 真进服 → 实机验测，每步清脆点亮翠绿 ✓！）
    if (bt >= EV.s4TitleFrom + 0.15 && bt <= EV.s4TitleTo) {
      const aIn = expoOut(sat((bt - (EV.s4TitleFrom + 0.15)) / 0.38));
      const aOut = sat((EV.s4TitleTo - bt) / 0.28);
      const a = Math.min(aIn, aOut);
      if (a > 0.01) {
        const fs = 34;
        const ph = 60;
        const padX = 22;
        const gap = 14;
        const items = CHECK_LABELS.map((lbl, idx) => {
          const done = bt >= EV.checks[idx];
          const str = done ? `✓ ${lbl}` : `○ ${lbl}`;
          const w = measure(ctx, str, { size: fs, font: FONT.sans, weight: 900, ls: 1 }) + padX * 2;
          return { str, w, done, pop: done ? lerp(0.84, 1.0, backOut(sat((bt - EV.checks[idx]) / 0.28), 1.8)) : 1 };
        });
        const totalW = items.reduce((acc, it) => acc + it.w, 0) + gap * (items.length - 1);
        let curX = 1920 - 68 - totalW;
        items.forEach((it) => {
          const cx = curX + it.w / 2;
          ctx.save();
          ctx.globalAlpha = a;
          ctx.translate(cx, 114);
          ctx.scale(it.pop, it.pop);
          rr(ctx, -it.w / 2, -ph / 2, it.w, ph, 14);
          ctx.fillStyle = it.done ? 'rgba(6, 34, 22, 0.84)' : 'rgba(6, 12, 26, 0.62)';
          ctx.fill();
          ctx.lineWidth = it.done ? 2.2 : 1.4;
          ctx.strokeStyle = it.done ? PAL.green : rgba('#94a3b8', 0.36);
          ctx.stroke();
          text(ctx, it.str, 0, 2, {
            size: fs, font: FONT.sans, weight: 900, color: it.done ? PAL.green : '#cbd5e1', align: 'center', base: 'middle', ls: 1,
          });
          ctx.restore();
          curX += it.w + gap;
        });
      }
    }

    // 3.5 正上方纯正 MC 末影龙紫色 Boss 血条（居中留白带，零遮挡左右标题与状态灯！68.0 拍对撞瞬间怒掉一截血量+白红闪震！）
    if (bt >= 58.6 && bt <= EV.s4TitleTo) {
      const baIn = expoOut(sat((bt - 58.6) / 0.38));
      const baOut = sat((EV.s4TitleTo - bt) / 0.28);
      const bossA = Math.min(baIn, baOut);
      const clashAge = (bt - EV.clash) * BP;
      const hit = clashAge >= 0;
      const ratio = hit ? 0.42 : 1.0;
      const trailRatio = hit ? lerp(1.0, 0.42, eout(sat((clashAge - 0.14) / 0.65), 2.2)) : 1.0;
      const hurtFlash = hit ? decay(clashAge, 6.5) : 0;
      const shAmp = hit ? decay(clashAge, 11.0) * 9.0 : 0;
      const dmgPop = hit ? sat(clashAge / 1.35) : 0;
      mcBossBar(ctx, '末影龙  ·  实机 BOSS', ratio, trailRatio, {
        cx: 960,
        y: 124 + (1 - baIn) * -14,
        w: 410,
        alpha: bossA,
        hurtFlash,
        shakeX: shake(t, 31) * shAmp,
        shakeY: shake(t, 32) * shAmp * 0.6,
        dmgPop,
      });
    }

    // 4. 剑龙对撞后（68.6–71.8 拍）：底部通透落位翠绿 PASS 印章！
    if (bt >= EV.passFrom && bt <= EV.s4TitleTo) {
      const p = sat((bt - EV.passFrom) / 0.34);
      const out = sat((EV.s4TitleTo - bt) / 0.28);
      bigBadge(ctx, 960, 932 + (1 - expoOut(p)) * 28, '✓ 实机验证 PASS · 功能全部达标', {
        size: 50, padX: 46, h: 90, borderColor: PAL.green,
        fillColor: 'rgba(5, 28, 18, 0.88)', textColor: PAL.green,
        alpha: Math.min(sat(p * 2.5), out), scale: backOut(p, 1.5), radius: 20,
      });
    }
  },
};
