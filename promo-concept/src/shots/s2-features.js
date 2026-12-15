// S2 CRAFT & FORGE（20–44 拍，10.0–22.0s，Drop #1）：
// 四连零重复日光/暖金实景演化（每段精确 6 拍 = 3.0s）：
//   ① 20–26 拍 · 画贴图：晴空露天木台，16×16 像素画直接挤出为 3D 星辉长剑 + 悦灵环绕
//   ② 26–32 拍 · 配配方：暖金熔炉与 3×3 橡木合成台，晶核 + 旋风棒铁砧火花锻出 3D 风弹星辉重锤
//   ③ 32–38 拍 · 建工坊：晴空草地逐层建造高精度双层石木龙裔工坊（石基/木柱/暖窗/红瓦屋顶/烟囱）
//   ④ 38–44 拍 · 锻龙甲：彻底修正史蒂夫解剖朝向（肘部向前自然弯 bend<0、左臂向外展 spread<0、剑刃朝前绝不穿模！）+ 5 拍连贯发力着装与拔剑展锋！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, lerp, eout, expoOut, backOut, decay, TAU, PAL, clamp, hash1, shake } from '../gfx.js';
import { cinemaTitle, rr } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeVoxelClouds, VoxelSparks, Dust } from '../world.js';
import { SWORD, SWORD_PAL, GEM, GEM_PAL, STICK, STICK_PAL, spriteMesh, buildWindMace, buildDragonWorkshopCells } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';
import { createSteveRig } from '../assets3d/steve.ts';
import { createAllayRig } from '../assets3d/allay.ts';
import { attachArmor } from '../assets3d/armor.ts';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const WORKSHOP_CELLS = buildDragonWorkshopCells();
const WS_COUNT = WORKSHOP_CELLS.length;
const SEG_LABELS = ['画贴图', '配配方', '建工坊', '锻龙甲'];
const SEG_COLORS = [PAL.ink, PAL.gold, PAL.ink, PAL.gold];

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

    // 共享阳光草地庭院 + 背景橡树林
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

    // ── SEG 3：工坊前院英雄低机位，史蒂夫自然全身动态着装 64px 龙裔四件套 + 拔剑展锋！ ──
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
    const lb = bt - (20 + seg * 6); // 0..6 拍

    S.seg0.visible = seg === 0;
    S.seg1.visible = seg === 1;
    S.seg2.visible = seg === 2;
    S.seg3.visible = seg === 3;
    cam.fov = 38;

    if (seg === 0) {
      const grow = expoOut(sat((lb - 0.5) / 2.2));
      S.heroSword.scale.setScalar(Math.max(0.001, lerp(0.18, 0.52, grow)));
      S.heroSword.position.set(3.2, 6.2 + Math.sin(t * 2.4) * 0.35, 0);
      S.heroSword.rotation.set(0.08, lerp(-0.85, 0.65, eout(sat(lb / 5.5), 1.8)), -0.06);
      S.allayRig.update({
        x: 3.2 + Math.cos(t * 2.6) * 4.4,
        y: 7.4 + Math.sin(t * 4.2) * 0.9,
        z: Math.sin(t * 2.6) * 3.8,
        yaw: -t * 2.6 + Math.PI * 0.5,
        scale: 2.3, wing: 1.0, glow: 1.0, tilt: 0.16,
      }, t);
      warmGlow.position.set(4, 7, 6); warmGlow.intensity = 28;
      sparks.update(-1, [0, 0, 0]);
      cam.position.set(lerp(-1.2, 1.4, sat(lb / 6)), 7.2, lerp(23.5, 20.5, sat(lb / 6)));
      cam.lookAt(0.4, 6.0, 0);
    } else if (seg === 1) {
      const land = [0.4, 0.85, 1.3, 1.75, 2.2];
      S.craftSlots.forEach((item, k) => {
        const p = sat((lb - land[k]) / 0.5);
        const h = item.userData.home;
        const e = backOut(p, 1.8);
        item.position.set(h.x + (1 - e) * 2.2 * (k % 2 ? 1 : -1), h.y + (1 - e) * 5.0, h.z + (1 - e) * 8.0);
        item.rotation.set((1 - p) * 1.8, (1 - p) * 2.2, 0);
        item.scale.setScalar(0.15 * Math.max(0.0001, e));
      });
      const forgeAge = (lb - 3.0) * BP;
      const pop = backOut(sat((lb - 3.0) / 0.85), 1.9);
      S.outMace.scale.setScalar(Math.max(0.0001, pop * 0.34));
      S.outMace.position.set(5.4, 2.6 + Math.sin(t * 3.0) * 0.25, 2.2);
      S.outMace.rotation.set(0.12, lb > 3 ? (lb - 3) * 0.75 - 0.5 : -0.5, -0.18);
      S.outMace.userData.vortexA.rotation.z = t * 5.5;
      S.outMace.userData.vortexB.rotation.z = -t * 7.2;
      S.outMace.userData.cap.emissiveIntensity = 1.8 + decay(forgeAge, 5) * 4.0;
      warmGlow.position.set(5.4, 6.5, 4.5); warmGlow.intensity = 42 + decay(forgeAge, 4) * 90;
      sparks.update(forgeAge, [5.4, 7.6, 2.2], { dur: 1.0, colA: '#ffd25a', colB: '#66dcff', gravity: 22 });
      const push = eout(sat((lb - 2.6) / 3.4), 2);
      cam.position.set(lerp(0.2, 2.8, push), lerp(7.8, 7.0, push), lerp(25.5, 21.0, push));
      cam.lookAt(lerp(0.5, 2.2, push), 5.8, 0.4);
    } else if (seg === 2) {
      const built = sat(lb / 5.0) * WS_COUNT;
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
      sparks.update(((lb - 2.0) % 2.0) * BP, [3.3, 12.2, -2.2], { dur: 0.75, colA: '#ffaa44', colB: '#fff0c2', gravity: -5 });
      const ang = lerp(-0.58, 0.52, eout(sat(lb / 6), 1.5));
      const rad = lerp(24, 21.5, sat(lb / 6));
      cam.position.set(Math.sin(ang) * rad, lerp(11.0, 9.2, sat(lb / 6)), Math.cos(ang) * rad);
      cam.lookAt(0, 4.8, 0);
    } else {
      // ④ 锻龙甲：5 拍充满力量感的自然全身动画（彻底修正肘部与外展方向 + 零穿模拔剑！）
      const pieces = ['boots', 'legs', 'chest', 'helmet', 'sword'];
      let latestHitAge = 99;
      let latestY = 2.0;
      const pieceYs = [1.2, 2.3, 3.6, 5.0, 3.5];
      const hitPulses = pieces.map((piece, idx) => {
        const hb = EV.armorHits[idx];
        const p = sat((bt - hb) / 0.42);
        S.armorRig.show(piece, p);
        const age = (bt - hb) * BP;
        if (age >= 0 && age < latestHitAge) { latestHitAge = age; latestY = pieceYs[idx]; }
        return decay(age, 8.5);
      });

      const [pBoot, pLeg, pChest, pHelm, pSword] = hitPulses;
      const hitP = Math.max(...hitPulses);
      const chestOn = eout(sat((bt - EV.armorHits[2]) / 0.8), 2);
      const helmOn = eout(sat((bt - EV.armorHits[3]) / 0.7), 2);
      const swordDraw = eout(sat((bt - EV.armorHits[4]) / 0.9), 2.2);

      // 动态全身肢体语言：
      // 1. 穿靴蹲稳蓄力(pBoot) → 2. 穿胸甲挺胸收臂发力(chestOn) → 3. 戴头盔先微低再锐利抬头(helmOn) → 4. 拔剑右臂舒展前举、左臂格斗平衡、双腿弓步站稳(swordDraw)!
      const crouch = pBoot * 0.22 + pLeg * 0.12;
      const bodyLean = lerp(0.04, -0.07, chestOn) + pBoot * 0.14 + lerp(0, 0.15, swordDraw);
      const headPitch = pHelm * 0.24 - helmOn * 0.08 + Math.sin(t * 2.2) * 0.025;
      const headYaw = lerp(0.14, -0.06, helmOn) + Math.sin(t * 1.6) * 0.04;

      // 严格解剖符号：arm.bend < 0（前臂向前自然弯！），armL.spread < 0（左臂向外展！），armR.spread > 0（右臂向外展！）
      const armRSwing = lerp(-0.18, -0.46, chestOn) + lerp(0, -0.42, swordDraw) - pSword * 0.22;
      const armRBend = lerp(-0.24, -0.78, chestOn) + lerp(0, 0.46, swordDraw); // 始终保持负值：-0.78 → -0.32！
      const armRSpread = lerp(0.10, 0.22, chestOn) + lerp(0, 0.14, swordDraw);

      const armLSwing = lerp(-0.14, -0.38, chestOn) + lerp(0, 0.54, swordDraw);
      const armLBend = lerp(-0.24, -0.72, chestOn) + lerp(0, 0.28, swordDraw); // 始终保持负值：-0.72 → -0.44！
      const armLSpread = -(lerp(0.10, 0.22, chestOn) + lerp(0, 0.06, swordDraw)); // 负数向左外展，绝不夹进身体！

      const legLSwing = lerp(-0.08, -0.24, swordDraw) - crouch * 0.45;
      const legLBend = 0.08 + crouch * 0.95 + lerp(0, 0.18, swordDraw); // 膝盖向后弯 > 0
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

      const rp = sat(latestHitAge / 0.36);
      S.armorRing.visible = latestHitAge >= 0 && rp < 0.99;
      S.armorRing.position.set(0, latestY, 0);
      S.armorRing.scale.setScalar(lerp(0.6, 2.3, eout(rp, 2.2)));
      S.armorRingMat.opacity = (1 - rp) * 0.88;

      sparks.update(latestHitAge, [0, latestY, 0.6], { dur: 0.65, colA: '#60e6ff', colB: '#ffd25a', gravity: 18 });
      warmGlow.position.set(2.5, 4.5, 5.2); warmGlow.intensity = 45 + hitP * 70;

      // 镜头从左前环绕到右前，3/4 英雄视角清清楚楚展示出鞘巨剑与完整龙甲，绝无死角穿模！
      const ang = lerp(-0.55, 0.52, eout(sat(lb / 6), 1.4));
      const amp = hitP * 0.18;
      cam.position.set(
        Math.sin(ang) * lerp(13.2, 11.4, sat(lb / 6)) + shake(t, 7) * amp,
        lerp(4.0, 4.6, sat(lb / 6)) + shake(t, 8) * amp,
        Math.cos(ang) * lerp(13.2, 11.4, sat(lb / 6)),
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
    const evt = seg === 1 ? decay((lb - 3.0) * BP, 7) : seg === 3 ? Math.max(...EV.armorHits.map((h) => decay((bt - h) * BP, 9))) : 0;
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
    const lb = bt - (20 + seg * 6);

    const pIn = sat(lb / 0.35);
    const pOut = sat((6 - lb) / 0.3);
    const a = Math.min(expoOut(pIn), pOut);
    const slide = (1 - expoOut(pIn)) * 42;
    cinemaTitle(ctx, SEG_LABELS[seg], 116 + slide, 128, {
      size: 84, color: SEG_COLORS[seg], align: 'left', base: 'middle', alpha: a, ls: 4, strokeWidth: 4,
    });

    if (seg === 0) {
      const ba = Math.min(sat(lb / 0.35), sat((5.7 - lb) / 0.3));
      if (ba > 0.01) {
        const px = 26, ox = 148, oy = 316, sz = px * 16;
        ctx.save();
        ctx.globalAlpha = ba;
        ctx.shadowColor = 'rgba(0,0,0,0.45)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 12;
        rr(ctx, ox - 18, oy - 18, sz + 36, sz + 36, 20);
        ctx.fillStyle = 'rgba(10, 16, 30, 0.84)'; ctx.fill();
        ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
        ctx.strokeStyle = 'rgba(255, 210, 90, 0.65)'; ctx.lineWidth = 2.5; ctx.stroke();

        const rows = sat(lb / 2.2) * 16;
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
