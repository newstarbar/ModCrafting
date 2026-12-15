// S2 CRAFT & FORGE（20–44 拍，10.0–22.0s，Drop #1）：
// 严格执行「文画错开」四连高能演出（每段精确 6 拍 = 3.0s）：
//   - 前 1.85 拍（0.92s 文拍）：暗幕居中吸睛动效大字，一眼看懂 AI 正在自动做哪一步！
//   - 后 4.15 拍（2.08s 纯享画拍）：文字彻底退场！100% 全屏零遮挡展示 3D 像素挤出武器 / 3×3 配方锻锤 / 双层工坊搭建 / 零穿模龙甲着装！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, lerp, eout, expoOut, backOut, decay, TAU, PAL, clamp, hash1, shake } from '../gfx.js';
import { kineticCard, rr } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeVoxelClouds, VoxelSparks, Dust } from '../world.js';
import { SWORD, SWORD_PAL, GEM, GEM_PAL, STICK, STICK_PAL, spriteMesh, buildWindMace, buildDragonWorkshopCells } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';
import { createSteveRig } from '../assets3d/steve.ts';
import { createAllayRig } from '../assets3d/allay.ts';
import { attachArmor } from '../assets3d/armor.ts';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const WORKSHOP_CELLS = buildDragonWorkshopCells();
const WS_COUNT = WORKSHOP_CELLS.length;

const SEG_CARDS = [
  {
    kicker: '01 · 自动美术',
    title: 'AI 绘制 16×16 像素贴图',
    sub: '直接生成 3D 立体武器',
    accent: '#66e0ff',
    subColor: PAL.gold,
    style: 'slash',
  },
  {
    kicker: '02 · 自动合成',
    title: 'AI 编写工作台配方',
    sub: '原料自动入槽 · 铁砧锻造实装',
    accent: PAL.gold,
    subColor: '#7dd3fc',
    style: 'slam',
  },
  {
    kicker: '03 · 自动建造',
    title: 'AI 搭建大型建筑结构',
    sub: '双层龙裔工坊逐块生成',
    accent: PAL.gold,
    subColor: PAL.gold,
    style: 'slash',
  },
  {
    kicker: '04 · 自动装备',
    title: 'AI 锻造全套自定义龙甲',
    sub: '建模 · 穿戴 · 武器属性一次配齐',
    accent: '#66e0ff',
    subColor: PAL.gold,
    style: 'slam',
  },
];

export const s2 = {
  id: 's2', from: 20, to: 44,
  init(env) {
    const scene = new THREE.Scene();
    const sky = makeCinemaSky('forge');
    scene.add(sky);
    scene.fog = new THREE.FogExp2(sky.userData.fogColor, 0.0044);

    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 1800);
    const clouds = makeVoxelClouds({
      count: 22, y: 30, spread: 220, zMin: -200, zMax: 30,
      color: '#fff6ea', emissive: '#ffdfb8', emissiveIntensity: 0.25, opacity: 0.92, seed: 35,
    });
    scene.add(clouds);

    const lights = makeCinemaLights('forge', { shadow: true, shadowRange: 28 });
    scene.add(lights);

    const warmGlow = new THREE.PointLight('#ffaa44', 32, 48, 1.4);
    warmGlow.position.set(4, 5, 6);
    scene.add(warmGlow);

    const dust = new Dust(160, { px: 210, max: 6, seed: 52 });
    scene.add(dust.points);
    const sparks = new VoxelSparks(64, { seed: 55, size: 0.34 });
    scene.add(sparks.mesh);

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);

    const ground = new THREE.Group();
    const grassIm = new THREE.InstancedMesh(boxGeo, mcBlockMaterial('grass', { roughness: 0.9 }), 27 * 23);
    let gi = 0;
    for (let x = -13; x <= 13; x++) {
      for (let z = -11; z <= 11; z++) {
        _m.makeTranslation(x * 1.4, -0.7, z * 1.4);
        _s.set(1.4, 1.4, 1.4);
        _m.scale(_s);
        grassIm.setMatrixAt(gi++, _m);
      }
    }
    grassIm.receiveShadow = true;
    ground.add(grassIm);
    const logM = mcBlockMaterial('oak_log');
    const leafM = mcBlockMaterial('leaves');
    const addBgTree = (tx, tz, sc = 1) => {
      const tg = new THREE.Group();
      const tr = new THREE.Mesh(new THREE.BoxGeometry(1.3, 4.8, 1.3), logM);
      tr.position.y = 2.4; tr.castShadow = true; tg.add(tr);
      const lf1 = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.4, 4.4), leafM);
      lf1.position.y = 5.2; lf1.castShadow = true; tg.add(lf1);
      const lf2 = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.8, 2.8), leafM);
      lf2.position.y = 7.0; lf2.castShadow = true; tg.add(lf2);
      tg.position.set(tx, 0, tz); tg.scale.setScalar(sc);
      ground.add(tg);
    };
    addBgTree(-12.5, -10.0, 1.15);
    addBgTree(12.2, -9.5, 1.25);
    addBgTree(-14.0, -2.5, 0.95);
    addBgTree(14.2, -1.8, 1.05);
    scene.add(ground);

    // ── SEG 0：露天橡木展台 + 3D 星辉龙裔巨剑 + 悦灵 ──
    const seg0 = new THREE.Group();
    const ped0 = new THREE.Mesh(new THREE.BoxGeometry(6.4, 1.4, 6.4), mcBlockMaterial('stone_brick'));
    ped0.position.set(2.4, 0.7, 0); ped0.receiveShadow = true; ped0.castShadow = true;
    seg0.add(ped0);
    const goldTop = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.45, 4.2), mcBlockMaterial('gold_block', { roughness: 0.32, metalness: 0.45 }));
    goldTop.position.set(2.4, 1.62, 0); goldTop.castShadow = true;
    seg0.add(goldTop);
    const heroSword = spriteMesh(SWORD, SWORD_PAL, { depth: 1.4, em: 0.25, emHot: 1.5, hot: 'wh', roughness: 0.25, metalness: 0.35 });
    heroSword.position.set(2.4, 7.6, 0);
    seg0.add(heroSword);
    const allayRig = createAllayRig();
    allayRig.shadow.visible = false;
    seg0.add(allayRig.root);
    seg0.add(allayRig.trail);
    scene.add(seg0);

    // ── SEG 1：暖光熔炉 + 3×3 橡木锻造台 → 锻出 3D 风弹星辉重锤 ──
    const seg1 = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(10.6, 10.6, 0.9), mcBlockMaterial('oak_planks'));
    board.position.set(-4.2, 6.2, -1.6); board.castShadow = true; board.receiveShadow = true;
    seg1.add(board);
    const slotMat = mcBlockMaterial('deepslate_brick', { roughness: 0.82 });
    const craftSlots = [];
    const layout = ['gem', 'gem', 'gem', null, 'stick', null, null, 'stick', null];
    layout.forEach((kind, i) => {
      const x = -4.2 + (i % 3 - 1) * 3.1;
      const y = 6.2 + (1 - Math.floor(i / 3)) * 3.1;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.65, 2.65, 0.45), slotMat);
      frame.position.set(x, y, -1.0); frame.receiveShadow = true;
      seg1.add(frame);
      if (kind) {
        const item = spriteMesh(kind === 'stick' ? STICK : GEM, kind === 'stick' ? STICK_PAL : GEM_PAL, { depth: 1.2, em: 0.3, emHot: 1.1, hot: 'hwy' });
        item.scale.setScalar(0.15);
        item.position.set(x, y, 0.0);
        item.userData.home = new THREE.Vector3(x, y, 0.0);
        seg1.add(item);
        craftSlots.push(item);
      }
    });
    const furn = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 3.2), mcBlockMaterial('furnace'));
    furn.position.set(5.4, 1.6, -2.0); furn.castShadow = true; furn.receiveShadow = true;
    seg1.add(furn);
    const anvilBase = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.0, 4.4), mcBlockMaterial('deepslate_brick'));
    anvilBase.position.set(5.4, 1.0, 2.2); anvilBase.castShadow = true; anvilBase.receiveShadow = true;
    seg1.add(anvilBase);
    const anvilTrim = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.45, 3.2), mcBlockMaterial('gold_block', { roughness: 0.28, metalness: 0.5 }));
    anvilTrim.position.set(5.4, 2.22, 2.2);
    seg1.add(anvilTrim);
    const outMace = buildWindMace();
    outMace.position.set(5.4, 2.6, 2.2);
    outMace.scale.setScalar(0.0001);
    seg1.add(outMace);
    scene.add(seg1);

    // ── SEG 2：双层石木龙裔工坊逐层建造 ──
    const seg2 = new THREE.Group();
    const wsGroups = {};
    WORKSHOP_CELLS.forEach((c, idx) => {
      if (!wsGroups[c.kind]) wsGroups[c.kind] = [];
      wsGroups[c.kind].push({ ...c, idx });
    });
    const wsMeshes = [];
    for (const [kind, list] of Object.entries(wsGroups)) {
      const isGlow = kind === 'warm_window' || kind === 'lantern' || kind === 'furnace';
      const mat = mcBlockMaterial(kind, {
        emissiveIntensity: kind === 'lantern' ? 0.95 : kind === 'warm_window' ? 0.62 : 0,
        roughness: isGlow ? 0.35 : 0.86,
      });
      const im = new THREE.InstancedMesh(boxGeo, mat, list.length);
      im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      seg2.add(im);
      wsMeshes.push({ list, im });
    }
    scene.add(seg2);

    // ── SEG 3：工坊前院英雄低机位，史蒂夫自然全身动态着装龙裔四件套 + 零穿模拔剑展锋 ──
    const seg3 = new THREE.Group();
    const forgePillarL = new THREE.Mesh(new THREE.BoxGeometry(1.6, 5.2, 1.6), mcBlockMaterial('deepslate_brick'));
    forgePillarL.position.set(-5.8, 2.6, -4.2); forgePillarL.castShadow = true;
    const lanternL = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), mcBlockMaterial('lantern', { emissiveIntensity: 1.1 }));
    lanternL.position.set(-5.8, 5.75, -4.2);
    const forgePillarR = forgePillarL.clone(); forgePillarR.position.set(5.8, 2.6, -4.2);
    const lanternR = lanternL.clone(); lanternR.position.set(5.8, 5.75, -4.2);
    const heroPed = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.8, 5.6), mcBlockMaterial('stone_brick'));
    heroPed.position.set(0, 0.4, 0); heroPed.receiveShadow = true; heroPed.castShadow = true;
    seg3.add(forgePillarL, lanternL, forgePillarR, lanternR, heroPed);

    const steveRig = createSteveRig();
    steveRig.pickaxe.visible = false;
    steveRig.shadow.visible = false;
    const armorRig = attachArmor(steveRig);
    armorRig.setAll(0);
    seg3.add(steveRig.root);

    const armorRingMat = new THREE.MeshBasicMaterial({ color: '#60e6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const armorRing = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.14, 10, 48), armorRingMat);
    armorRing.rotation.x = Math.PI / 2;
    seg3.add(armorRing);
    scene.add(seg3);

    scene.userData = {
      cam, clouds, lights, warmGlow, dust, sparks,
      seg0, heroSword, allayRig,
      seg1, craftSlots, outMace,
      seg2, wsMeshes,
      seg3, steveRig, armorRig, armorRing, armorRingMat,
    };
    env.s2 = scene;
  },

  frame(t, u, env) {
    const S = env.s2.userData;
    const { cam, clouds, warmGlow, dust, sparks } = S;
    env.scene = env.s2; env.camera = cam;
    const bt = u / BP + 20; // 20..44 拍
    const seg = clamp(Math.floor((bt - 20) / 6), 0, 3);
    const lb = bt - (20 + seg * 6); // 0..6 拍；0..1.85 文拍，1.85..6.00 纯享 3D 展示！

    S.seg0.visible = seg === 0;
    S.seg1.visible = seg === 1;
    S.seg2.visible = seg === 2;
    S.seg3.visible = seg === 3;
    cam.fov = 38;

    if (seg === 0) {
      // 文拍结束后（lb >= 1.75）像素画扫描完毕、3D 巨剑震撼成型旋转 + 悦灵环飞！
      const actP = sat((lb - 1.65) / 4.2);
      const grow = expoOut(sat((lb - 1.85) / 1.9));
      S.heroSword.scale.setScalar(Math.max(0.001, lerp(0.14, 0.54, grow)));
      S.heroSword.position.set(3.2, 6.2 + Math.sin(t * 2.6) * 0.35, 0);
      S.heroSword.rotation.set(0.08, lerp(-0.95, 0.72, eout(actP, 1.7)), -0.06);
      S.allayRig.update({
        x: 3.2 + Math.cos(t * 2.8) * 4.4,
        y: 7.4 + Math.sin(t * 4.4) * 0.9,
        z: Math.sin(t * 2.8) * 3.8,
        yaw: -t * 2.8 + Math.PI * 0.5,
        scale: 2.3, wing: 1.0, glow: 1.0, tilt: 0.16,
      }, t);
      warmGlow.position.set(4, 7, 6); warmGlow.intensity = 28;
      sparks.update(-1, [0, 0, 0]);
      cam.position.set(lerp(-1.2, 1.4, actP), 7.2, lerp(23.5, 20.2, actP));
      cam.lookAt(0.4, 6.0, 0);
    } else if (seg === 1) {
      // 文拍退场瞬间（lb = 1.80）5 件原料高速砸入 3×3 槽位 → lb = 4.0（bt = 30.0 强拍！）铁砧火花锻出风弹重锤！
      const land = [1.80, 2.15, 2.50, 2.85, 3.20];
      S.craftSlots.forEach((item, k) => {
        const p = sat((lb - land[k]) / 0.42);
        const h = item.userData.home;
        const e = backOut(p, 1.8);
        item.position.set(h.x + (1 - e) * 2.2 * (k % 2 ? 1 : -1), h.y + (1 - e) * 5.0, h.z + (1 - e) * 8.0);
        item.rotation.set((1 - p) * 1.8, (1 - p) * 2.2, 0);
        item.scale.setScalar(0.15 * Math.max(0.0001, e));
      });
      const forgeLb = EV.forgeAnvil - 26; // 4.0 拍
      const forgeAge = (lb - forgeLb) * BP;
      const pop = backOut(sat((lb - forgeLb) / 0.65), 1.9);
      S.outMace.scale.setScalar(Math.max(0.0001, pop * 0.36));
      S.outMace.position.set(5.4, 2.6 + Math.sin(t * 3.0) * 0.25, 2.2);
      S.outMace.rotation.set(0.12, lb > forgeLb ? (lb - forgeLb) * 0.85 - 0.5 : -0.5, -0.18);
      S.outMace.userData.vortexA.rotation.z = t * 5.8;
      S.outMace.userData.vortexB.rotation.z = -t * 7.6;
      S.outMace.userData.cap.emissiveIntensity = 1.8 + decay(forgeAge, 5) * 4.5;
      warmGlow.position.set(5.4, 6.5, 4.5); warmGlow.intensity = 42 + decay(forgeAge, 4) * 95;
      sparks.update(forgeAge, [5.4, 7.6, 2.2], { dur: 0.95, colA: '#ffd25a', colB: '#66dcff', gravity: 22 });
      const push = eout(sat((lb - 3.4) / 2.6), 2);
      cam.position.set(lerp(0.2, 3.0, push), lerp(7.8, 7.0, push), lerp(25.5, 20.6, push));
      cam.lookAt(lerp(0.5, 2.4, push), 5.8, 0.4);
    } else if (seg === 2) {
      // 文拍一退（lb = 1.70..5.45）整座双层龙裔工坊从地基到红瓦屋顶高速拼装落成，绝不浪费在暗幕后！
      const built = sat((lb - 1.65) / 3.65) * WS_COUNT;
      for (const { list, im } of S.wsMeshes) {
        for (let j = 0; j < list.length; j++) {
          const c = list[j];
          const p = sat((built - c.idx) / 3.5);
          const e = backOut(p, 1.8);
          _p.set(c.p[0] * 1.12, c.p[1] * 1.12 + 0.56 + (1 - e) * 6.5, c.p[2] * 1.12);
          _s.setScalar(p <= 0 ? 0.0001 : (0.35 + 0.65 * e) * 1.12);
          _m.compose(_p, _q.identity(), _s);
          im.setMatrixAt(j, _m);
        }
        im.instanceMatrix.needsUpdate = true;
      }
      warmGlow.position.set(0, 5.5, 6); warmGlow.intensity = 34;
      sparks.update(((lb - 2.0) % 1.8) * BP, [3.3, 12.2, -2.2], { dur: 0.75, colA: '#ffaa44', colB: '#fff0c2', gravity: -5 });
      const actP = sat((lb - 1.6) / 4.4);
      const ang = lerp(-0.56, 0.52, eout(actP, 1.5));
      const rad = lerp(24.0, 21.2, actP);
      cam.position.set(Math.sin(ang) * rad, lerp(11.0, 9.2, actP), Math.cos(ang) * rad);
      cam.lookAt(0, 4.8, 0);
    } else {
      // ④ 锻龙甲：文拍 38.0..39.75 退场后，40.0..43.8 纯享 5 连发力着装 + 拔剑展锋（零穿模、全员解剖精确！）
      const pieces = ['boots', 'legs', 'chest', 'helmet', 'sword'];
      let latestHitAge = 99;
      let latestY = 2.0;
      const pieceYs = [1.2, 2.3, 3.6, 5.0, 3.5];
      const hitPulses = pieces.map((piece, idx) => {
        const hb = EV.armorHits[idx];
        const p = sat((bt - hb) / 0.36);
        S.armorRig.show(piece, p);
        const age = (bt - hb) * BP;
        if (age >= 0 && age < latestHitAge) { latestHitAge = age; latestY = pieceYs[idx]; }
        return decay(age, 9.0);
      });

      const [pBoot, pLeg, pChest, pHelm, pSword] = hitPulses;
      const hitP = Math.max(...hitPulses);
      const chestOn = eout(sat((bt - EV.armorHits[2]) / 0.65), 2);
      const helmOn = eout(sat((bt - EV.armorHits[3]) / 0.55), 2);
      const swordDraw = eout(sat((bt - EV.armorHits[4]) / 0.75), 2.2);

      const crouch = pBoot * 0.22 + pLeg * 0.12;
      const bodyLean = lerp(0.04, -0.07, chestOn) + pBoot * 0.14 + lerp(0, 0.15, swordDraw);
      const headPitch = pHelm * 0.24 - helmOn * 0.08 + Math.sin(t * 2.2) * 0.025;
      const headYaw = lerp(0.14, -0.06, helmOn) + Math.sin(t * 1.6) * 0.04;

      const armRSwing = lerp(-0.18, -0.46, chestOn) + lerp(0, -0.42, swordDraw) - pSword * 0.22;
      const armRBend = lerp(-0.24, -0.78, chestOn) + lerp(0, 0.46, swordDraw);
      const armRSpread = lerp(0.10, 0.22, chestOn) + lerp(0, 0.14, swordDraw);

      const armLSwing = lerp(-0.14, -0.38, chestOn) + lerp(0, 0.54, swordDraw);
      const armLBend = lerp(-0.24, -0.72, chestOn) + lerp(0, 0.28, swordDraw);
      const armLSpread = -(lerp(0.10, 0.22, chestOn) + lerp(0, 0.06, swordDraw));

      const legLSwing = lerp(-0.08, -0.24, swordDraw) - crouch * 0.45;
      const legLBend = 0.08 + crouch * 0.95 + lerp(0, 0.18, swordDraw);
      const legRSwing = lerp(0.08, 0.28, swordDraw) - crouch * 0.35;
      const legRBend = 0.08 + crouch * 0.95 + lerp(0, 0.12, swordDraw);

      S.steveRig.update({
        x: 0, y: 0.82 - crouch * 0.32, z: 0,
        yaw: lerp(-0.22, 0.24, swordDraw) + Math.sin(lb * 0.5) * 0.05,
        scale: 2.52,
        squash: 1.0 - pBoot * 0.09 - pChest * 0.05,
        lean: bodyLean,
        bob: Math.sin(t * 3.0) * 0.03,
        headPitch, headYaw,
        face: helmOn > 0.3 ? 'confident' : 'focused',
        cape: chestOn > 0.15,
        capeWave: 0.45 + hitP * 0.9 + swordDraw * 0.45,
        armR: { swing: armRSwing, bend: armRBend, spread: armRSpread },
        armL: { swing: armLSwing, bend: armLBend, spread: armLSpread },
        legL: { swing: legLSwing, bend: legLBend, spread: -0.07 },
        legR: { swing: legRSwing, bend: legRBend, spread: 0.07 },
      }, t);
      S.armorRig.update(t);

      const rp = sat(latestHitAge / 0.34);
      S.armorRing.visible = latestHitAge >= 0 && rp < 0.99;
      S.armorRing.position.set(0, latestY, 0);
      S.armorRing.scale.setScalar(lerp(0.6, 2.3, eout(rp, 2.2)));
      S.armorRingMat.opacity = (1 - rp) * 0.88;

      sparks.update(latestHitAge, [0, latestY, 0.6], { dur: 0.60, colA: '#60e6ff', colB: '#ffd25a', gravity: 18 });
      warmGlow.position.set(2.5, 4.5, 5.2); warmGlow.intensity = 45 + hitP * 75;

      const actP = sat((lb - 1.6) / 4.4);
      const ang = lerp(-0.55, 0.52, eout(actP, 1.4));
      const amp = hitP * 0.18;
      cam.position.set(
        Math.sin(ang) * lerp(13.2, 11.4, actP) + shake(t, 7) * amp,
        lerp(4.0, 4.6, actP) + shake(t, 8) * amp,
        Math.cos(ang) * lerp(13.2, 11.4, actP),
      );
      cam.lookAt(0.25, 3.6, 0.35);
    }
    cam.updateProjectionMatrix();

    clouds.userData.update(t);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.06, r = 10 + c * 38;
      col.set(a > 0.5 ? '#ffcf70' : '#7dd3fc');
      const tw = 0.3 + 0.65 * hash1(i + Math.floor(t * 6));
      return [Math.cos(ang) * r, 1 + ((d * 24 + t * 1.4) % 24), Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.45 + b * 0.7];
    });
  },

  fx(t, u) {
    const bt = u / BP + 20;
    const seg = clamp(Math.floor((bt - 20) / 6), 0, 3);
    const lb = bt - (20 + seg * 6);
    const cut = decay(lb * BP, 14);
    const evt = seg === 1 ? decay((bt - EV.forgeAnvil) * BP, 7) : seg === 3 ? Math.max(...EV.armorHits.map((h) => decay((bt - h) * BP, 9))) : 0;
    return {
      mb: evt > 0.2 ? 6 : 3,
      ca: 0.2 + cut * 0.55 + evt * 0.65,
      zoom: cut * 0.1 + evt * 0.11,
      flash: evt * 0.07,
      vig: 0.18,
      exposure: 1.07 + evt * 0.06,
      sat: 1.12,
      warmth: seg >= 2 ? 0.70 : 0.55,
      bloom: 0.26,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 20;
    const seg = clamp(Math.floor((bt - 20) / 6), 0, 3);
    const segStart = 20 + seg * 6;
    const lb = bt - segStart;

    // 1. 文拍（每段 0.00..1.85 拍 = 0.92s）：居中高存在感动效大字，退场后 100% 让给纯享 3D！
    const card = SEG_CARDS[seg];
    kineticCard(ctx, bt, {
      from: segStart,
      to: segStart + 1.85,
      kicker: card.kicker,
      title: card.title,
      sub: card.sub,
      accent: card.accent,
      titleColor: PAL.ink,
      subColor: card.subColor,
      style: card.style,
      dim: 0.68,
      titleSize: 110,
      inDur: 0.34,
      outDur: 0.28,
    });

    // 2. Seg 0 画拍专属（仅在文拍退场后 lb >= 1.75 显现）：左侧 16×16 像素画扫描板与右侧 3D 武器同框呼应！
    if (seg === 0 && lb >= 1.72) {
      const ba = Math.min(sat((lb - 1.72) / 0.30), sat((5.75 - lb) / 0.28));
      if (ba > 0.01) {
        const px = 26, ox = 148, oy = 316, sz = px * 16;
        const slide = (1 - expoOut(sat((lb - 1.72) / 0.35))) * -36;
        ctx.save();
        ctx.globalAlpha = ba;
        ctx.translate(slide, 0);
        ctx.shadowColor = 'rgba(0,0,0,0.48)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 12;
        rr(ctx, ox - 18, oy - 18, sz + 36, sz + 36, 20);
        ctx.fillStyle = 'rgba(10, 16, 30, 0.86)'; ctx.fill();
        ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
        ctx.strokeStyle = 'rgba(255, 210, 90, 0.72)'; ctx.lineWidth = 2.8; ctx.stroke();

        const rows = sat((lb - 1.80) / 1.75) * 16;
        SWORD.forEach((row, y) => {
          if (y > rows) return;
          for (let x = 0; x < 16; x++) {
            const ch = row[x];
            ctx.fillStyle = SWORD_PAL[ch] || ((x + y) % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)');
            ctx.fillRect(ox + x * px, oy + y * px, px, px);
          }
        });
        if (rows < 16) {
          ctx.fillStyle = '#ffd25a';
          ctx.fillRect(ox, oy + Math.floor(rows) * px, sz, 4);
        }
        ctx.restore();
      }
    }
  },
};
