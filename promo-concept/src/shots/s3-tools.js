// S3 TOOLS（第 9–12 小节，32–48 拍，15.0–22.5s）：
// 纯 3D 可视化重构（零代码、零 IDE、零小字）：
//   32–40 拍：3D 悬浮配方台（宝石+木棍自动入槽）→ 能量光束流向右侧巨型 3D 星辉镐锻造台
//   40–48 拍：全屏 30 格 3D 真实 MC 方块矩阵（10 代版本 × 3 加载器）波浪式点亮 + 80px 巨字！

import * as THREE from 'three';
import { B, BP, EV, VERSIONS } from '../timeline.js';
import { sat, lerp, eout, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { hud, glowText, caption } from '../ui.js';
import { makeStars, makeBackdrop, makeLights, makeVoxelClouds, Dust, VoxelSparks } from '../world.js';
import { PICKAXE, PICK_PAL, GEM, GEM_PAL, STICK, STICK_PAL, spriteMesh } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';

const COLX = (c) => (c - 4.5) * 2.05;
const ROWY = (r) => (1 - r) * 2.15 + 0.35;

export const s3 = {
  id: 's3', from: 32, to: 48,
  init(env) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2('#070d1d', 0.0046);
    const cam = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#040712', bottom: '#09132a', glow: '#132854' }));
    const stars = makeStars(900, 420, 41);
    stars.material.uniforms.uScale.value = 0.65;
    stars.material.uniforms.uGain.value = 0.55;
    scene.add(stars);
    const clouds = makeVoxelClouds({ count: 18, y: 34, spread: 260, zMin: -240, zMax: -115, color: '#8fb4e8', opacity: 0.15, seed: 31 });
    scene.add(clouds);
    scene.add(makeLights({ keyI: 2.6, fillI: 1.25, ambI: 0.80 }));
    const dust = new Dust(110, { px: 210, max: 6 });
    scene.add(dust.points);

    // ── 前半段（32–40 拍）：左侧 3D 配方蓝图台 + 中央能量粒子流 + 右侧巨型 3D 星辉镐锻造台 ──
    const forgeScene = new THREE.Group();
    const baseGeo = new THREE.BoxGeometry(1.75, 1.75, 1.75);
    const matCraft = mcBlockMaterial('crafting', { roughness: 0.75 });
    const matOre = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.38, roughness: 0.45 });
    const matGold = mcBlockMaterial('gold_block', { roughness: 0.3, metalness: 0.35 });
    const matStone = mcBlockMaterial('stone_brick', { roughness: 0.82 });
    const matOak = mcBlockMaterial('oak_planks', { roughness: 0.84 });

    // 左侧 3D 悬浮配方台（3×3 凹槽 + 宝石/木棍自动飞入）
    const craftG = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(6.8, 6.8, 0.5), matOak);
    board.position.set(0, 0, -0.5);
    craftG.add(board);
    const recipeSlots = [];
    const layout = ['gem', 'gem', 'gem', null, 'stick', null, null, 'stick', null];
    layout.forEach((kind, i) => {
      const x = (i % 3 - 1) * 2.0, y = (1 - Math.floor(i / 3)) * 2.0;
      const slot = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.65, 0.35), matStone);
      slot.position.set(x, y, -0.1);
      craftG.add(slot);
      if (kind) {
        const item = spriteMesh(kind === 'gem' ? GEM : STICK, kind === 'gem' ? GEM_PAL : STICK_PAL, { em: 0.5, emHot: 1.15, hot: 'hwy' });
        item.scale.setScalar(0.105);
        item.position.set(x, y, 0.55);
        item.userData.home = new THREE.Vector3(x, y, 0.55);
        craftG.add(item);
        recipeSlots.push(item);
      }
    });
    craftG.position.set(-5.6, 0.5, 0.6);
    craftG.rotation.y = 0.28;
    forgeScene.add(craftG);

    // 右侧 3D 星辉镐主展台
    const wbGroup = new THREE.Group();
    const pedCoords = [
      [-1.75, -2.55, 0, matStone], [0, -2.55, 0, matCraft], [1.75, -2.55, 0, matStone],
      [-1.75, -2.55, -1.75, matOre], [0, -2.55, -1.75, matStone], [1.75, -2.55, -1.75, matOre],
      [-1.75, -2.55, 1.75, matStone], [0, -2.55, 1.75, matGold], [1.75, -2.55, 1.75, matStone],
    ];
    pedCoords.forEach(([x, y, z, mat]) => {
      const b = new THREE.Mesh(baseGeo, mat);
      b.position.set(x, y, z); b.castShadow = true; b.receiveShadow = true;
      wbGroup.add(b);
    });

    const pick = spriteMesh(PICKAXE, PICK_PAL, { em: 0.52, emHot: 1.25, hot: 'hyw' });
    pick.scale.setScalar(0.42);
    pick.position.set(0, 1.8, 0);
    wbGroup.add(pick);

    const orbitGroup = new THREE.Group();
    const oreFloat = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.25, 1.25), matOre);
    oreFloat.position.set(3.9, 1.5, 0);
    const gemFloat = spriteMesh(GEM, GEM_PAL, { em: 0.45, emHot: 1.0, hot: 'hwy' });
    gemFloat.scale.setScalar(0.18);
    gemFloat.position.set(-3.9, 1.8, 0);
    orbitGroup.add(oreFloat, gemFloat);
    wbGroup.add(orbitGroup);

    wbGroup.position.set(5.2, 0.3, 0);
    forgeScene.add(wbGroup);

    // 连接左侧配方台与右侧锻造台的 3D 能量光柱（6 颗悬浮金色能量块沿弧线流动）
    const beamDots = [];
    const dotGeo = new THREE.BoxGeometry(0.42, 0.42, 0.42);
    const dotMat = new THREE.MeshBasicMaterial({ color: '#66f2ff', toneMapped: false });
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(dotGeo, dotMat);
      forgeScene.add(m);
      beamDots.push(m);
    }

    scene.add(forgeScene);

    const sparks = new VoxelSparks(40, { seed: 33, size: 0.30 });
    scene.add(sparks.mesh);

    // ── 后半段（40–48 拍）：全屏 30 目标 3D MC 方块矩阵波浪点亮 ──
    const matGroup = new THREE.Group();
    const cellGeo = new THREE.BoxGeometry(1.68, 1.68, 1.25);
    const matLitFabric = mcBlockMaterial('lapis_block', { emissiveIntensity: 0.36, roughness: 0.35, metalness: 0.18 });
    const matLitNeo = mcBlockMaterial('redstone_lamp_on', { emissiveIntensity: 0.42, roughness: 0.38, metalness: 0.14 });
    const matLitForge = mcBlockMaterial('gold_block', { emissiveIntensity: 0.32, roughness: 0.30, metalness: 0.34 });
    const matHero = mcBlockMaterial('gold_block', { emissiveIntensity: 0.65, roughness: 0.22, metalness: 0.44 });
    const matDim = mcBlockMaterial('stone_brick', { emissiveIntensity: 0.06, roughness: 0.85, metalness: 0.04 });

    const cells = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 10; c++) {
        const isHero = r === 0 && VERSIONS[c] === '1.21.4';
        const litMat = isHero ? matHero : r === 0 ? matLitFabric : r === 1 ? matLitNeo : matLitForge;
        const m = new THREE.Mesh(cellGeo, matDim);
        m.castShadow = true; m.receiveShadow = true;
        m.userData = { r, c, isHero, litMat, dimMat: matDim };
        matGroup.add(m);
        cells.push(m);
      }
    }
    matGroup.visible = false;
    scene.add(matGroup);

    scene.userData = { cam, stars, clouds, dust, forgeScene, craftG, recipeSlots, wbGroup, pick, orbitGroup, oreFloat, beamDots, sparks, matGroup, cells };
    env.s3 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, clouds, dust, forgeScene, craftG, recipeSlots, wbGroup, pick, orbitGroup, oreFloat, beamDots, sparks, matGroup, cells } = env.s3.userData;
    env.scene = env.s3; env.camera = cam;
    const bt = u / BP + 32;
    const isMatrix = bt >= 40;

    forgeScene.visible = !isMatrix;
    matGroup.visible = isMatrix;

    if (!isMatrix) {
      const lp = sat((bt - 32) / 8);
      craftG.rotation.y = 0.28 + Math.sin(t * 1.1) * 0.08;
      recipeSlots.forEach((item, idx) => {
        const ip = sat((bt - (32.4 + idx * 0.45)) / 0.55);
        const h = item.userData.home;
        const e = backOut(ip, 1.8);
        item.position.set(h.x, h.y + (1 - e) * 3.5, h.z + (1 - e) * 5.0);
        item.scale.setScalar(Math.max(0.001, 0.105 * e));
      });

      beamDots.forEach((m, i) => {
        const f = (t * 0.85 + i / 6) % 1;
        m.position.set(lerp(-2.2, 2.8, f), 0.8 + Math.sin(f * Math.PI) * 1.6, Math.sin(f * Math.PI) * 0.8);
        m.rotation.set(t * 2 + i, t * 2.5 + i, 0);
        const s = Math.sin(f * Math.PI) * 0.95;
        m.scale.setScalar(Math.max(0.01, s));
      });

      const pop = backOut(sat((bt - 33.2) / 0.8), 1.5);
      pick.scale.setScalar(Math.max(0.001, 0.42 * pop));
      pick.rotation.y = Math.sin(t * 1.5) * 0.52;
      pick.position.y = 1.8 + Math.sin(t * 2.6) * 0.26;
      orbitGroup.rotation.y = -t * 1.25;
      oreFloat.rotation.x = t * 1.1; oreFloat.rotation.y = t * 1.4;

      sparks.update(((bt - 34.5) % 2.5) * BP, [5.2, 1.8, 0], { dur: 0.85, colA: '#ffd36b', colB: '#66f2ff', gravity: 15 });

      cam.position.set(lerp(-0.8, 0.8, lp), 1.4, lerp(23.5, 21.5, lp));
      cam.fov = 38;
      cam.lookAt(0, 0.5, 0);
    } else {
      const mp = sat((bt - 40) / 8);
      const wave = (bt - 40.3) * 2.1;
      cells.forEach((m) => {
        const { r, c, isHero, litMat, dimMat } = m.userData;
        const lit = wave >= c + r * 0.45;
        const age = Math.max(0, wave - (c + r * 0.45));
        m.material = lit ? litMat : dimMat;
        const pop = lit ? backOut(sat(age / 0.45), 1.7) : 0;
        m.position.set(COLX(c), ROWY(r), pop * (isHero ? 1.8 : 0.85));
        m.scale.setScalar(lit ? (isHero ? 1.14 : 1.0) : 0.84);
        m.rotation.y = lit ? Math.sin(t * 1.8 + c * 0.4) * 0.14 : 0;
      });
      sparks.update(((bt - 42.5) % 2.0) * BP, [COLX(4), ROWY(0), 1.8], { dur: 0.7, colA: '#ffd36b', colB: '#66f2ff', gravity: 14 });
      cam.position.set(lerp(-1.5, 1.5, mp), lerp(1.2, 0.4, mp), lerp(25.5, 23.0, mp));
      cam.fov = 38;
      cam.lookAt(0, 0.3, 0);
    }
    cam.updateProjectionMatrix();

    stars.rotation.y = t * 0.008; stars.material.uniforms.uTime.value = t;
    clouds.userData.update(t);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.04, r = 16 + c * 55;
      col.set(a > 0.72 ? '#ffd36b' : '#66f2ff');
      const tw = 0.25 + 0.55 * hash1(i + Math.floor(t * 5));
      return [Math.cos(ang) * r, (d - 0.5) * 30, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.4 + b * 0.75];
    });
  },

  fx(t, u) {
    const bt = u / BP + 32;
    const cut = decay((bt - 40) * BP, 14);
    return { mb: 3, ca: 0.28 + cut * 0.45, zoom: 0, flash: cut * 0.05, vig: 0.34, exposure: 1.06 };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 32;
    if (bt < 40) {
      const a = sat((bt - 32) / 0.35) * (1 - sat((bt - 39.4) / 0.5));
      if (a > 0.01) {
        glowText(ctx, '47 个工具同步锻造', 960, 146, { size: 74, font: FONT.display, color: PAL.ink, glow: '#66f2ff', align: 'center', blur: 18, alpha: a });
      }
      caption(ctx, t, 32.5, '配方到 3D 模型一站成型', { dur: 3.1 });
    } else {
      const a = sat((bt - 40) / 0.35);
      glowText(ctx, '30 个版本目标全覆盖', 960, 146, { size: 74, font: FONT.display, color: PAL.gold, glow: PAL.gold, align: 'center', blur: 18, alpha: a });
      caption(ctx, t, 40.6, '三大加载器一键打包', { dur: 3.1 });
    }
    hud(ctx, t, { alpha: 0.75 });
  },
};
