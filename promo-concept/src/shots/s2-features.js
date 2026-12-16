// S2 CRAFT & FORGE（20–44 拍，10.0–22.0s，Drop #1）：
// v16 电影级四连锻造蒙太奇：
//   1. PMREM 暖金环境反射 + 体积阳光斜射光束 + 自然翠绿草甸/缤纷野花/橡树云杉混交山谷（彻底告别荧光绿塑料感！）
//   2. 彻底消灭遮挡 3D 主体的居中 PPT 标题！改为左下角无框电影编辑排版 + 右上角 01/04 → 04/04 极简完播进度刻度！
//   3. Seg 0 实现真·逐行 2D→3D 体素挤出成型 + 光丝传导；Seg 1 配方能量光束汇入铁砧爆锻重锤；Seg 2 零延迟开建 + 烟囱升起体积炊烟与暖窗溢光；Seg 3 PMREM 液态黑曜石质感龙甲五连锁装！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, lerp, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, clamp, hash1, shake, rgba } from '../gfx.js';
import { editorialLockup, stepCounter, cinemaFrameTicks, mcItemTooltip, mcArmorBar, sleekTag, rr, text } from '../ui.js';
import { makeCinemaSky, makeEnvMap, makeCinemaLights, makeSunShafts, makeVoxelClouds, DebrisBurst, VoxelSparks, Dust, glowTexture, project } from '../world.js';
import { SWORD, SWORD_PAL, GEM, GEM_PAL, STICK, STICK_PAL, spriteMesh, buildWindMace, buildDragonWorkshopCells } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';
import { createSteveRig } from '../assets3d/steve.ts';
import { createAllayRig } from '../assets3d/allay.ts';
import { attachArmor } from '../assets3d/armor.ts';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const WORKSHOP_CELLS = buildDragonWorkshopCells();
const WS_COUNT = WORKSHOP_CELLS.length;

// Seg 0 开场 0.45s 搞笑反差：「灵魂画手火柴棍草稿剑」→ AI 扫描瞬间进化成 16×16 星辉龙裔巨剑！
const NOOB_SWORD = [
  '................',
  '.............g..',
  '............gg..',
  '...........gg...',
  '..........gg....',
  '.........gg.....',
  '........g.g.....',
  '.......gg.......',
  '......gg........',
  '....b.g.........',
  '.....bb.........',
  '....bb.b........',
  '...bb...........',
  '..b.............',
  '.b..............',
  '................',
];
const NOOB_PAL = { g: '#9ca3af', b: '#8b5e3c' };

const SEG_FLOW = [
  {
    num: '01',
    title: 'AI 画贴图 · 挤出 3D 武器',
    subtitle: '16×16 像素贴图自动生成 → 3D 立体实装',
    accent: '#66e0ff',
    short: '像素贴图',
  },
  {
    num: '02',
    title: 'AI 写配方 · 锻造重锤',
    subtitle: '3×3 工作台自动配置 · 铁砧成品验证',
    accent: PAL.gold,
    short: '合成配方',
  },
  {
    num: '03',
    title: 'AI 建工坊 · 百块自动搭',
    subtitle: '双层石木结构逐层生成 · 暖光烟囱一气呵成',
    accent: '#ffaa44',
    short: '建筑生成',
  },
  {
    num: '04',
    title: 'AI 锻龙甲 · 全套实装',
    subtitle: '四件套自定义护甲 + 星辉巨剑完整绑定',
    accent: '#66e0ff',
    short: '全套装备',
  },
];

function buildScenicValley(scene) {
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const grassList = [], stoneList = [], pathList = [], logList = [], leafList = [], pineList = [], flowerList = [];

  const cell = 2.0;
  for (let gx = -26; gx <= 26; gx++) {
    for (let gz = -28; gz <= 14; gz++) {
      const wx = gx * cell, wz = gz * cell;
      const dist = Math.hypot(wx, wz);
      let elev = 0;
      if (dist > 17.5) {
        const ring = (dist - 17.5) / 26.0;
        const wave = Math.sin(gx * 0.24) * 1.4 + Math.cos(gz * 0.22) * 1.4 + hash1(gx * 7.3 + gz * 11.9) * 1.2;
        elev = Math.max(0, Math.round(ring * 5.2 + wave * sat(ring * 1.8)));
      }
      if (wz > 9 && Math.abs(wx) < 16) elev = 0;
      // 前院铺设细腻圆石步道增强地景细节
      const isWalk = elev === 0 && Math.abs(wx) <= 2.2 && wz >= 5.5 && wz <= 14.5;
      if (isWalk) pathList.push([wx, -1.0, wz]);
      else grassList.push([wx, elev * cell - 1.0, wz]);

      if (elev >= 2) {
        for (let dy = 1; dy <= Math.min(3, elev); dy++) {
          stoneList.push([wx, (elev - dy) * cell - 1.0, wz]);
        }
      }
      // 点缀少量红黄小花与草簇，打破大面积平草单调感
      if (elev === 0 && !isWalk && dist > 7.5 && dist < 17.5 && hash1(gx * 19.7 + gz * 31.3) > 0.88) {
        flowerList.push([wx + (hash1(gx * 3.1) - 0.5) * 0.9, 0.28, wz + (hash1(gz * 5.3) - 0.5) * 0.9, (gx + gz) % 2]);
      }
    }
  }

  // 橡树与深绿云杉混交山谷林脊线（远近景层次分明！）
  const treeCoords = [
    [-12.5, -10.5, 0, 'oak'],  [12.5, -10.0, 0, 'pine'], [-14.5, -2.5, 0, 'pine'], [14.5, -2.0, 0, 'oak'],
    [-20, -16, 1, 'pine'],     [20, -15, 1, 'oak'],      [-8, -22, 1, 'oak'],      [8, -23, 1, 'pine'], [0, -26, 2, 'pine'],
    [-26, -8, 1, 'oak'],       [26, -7, 1, 'pine'],      [-24, 4, 1, 'pine'],      [24, 5, 1, 'oak'],
    [-32, -20, 3, 'pine'],     [32, -19, 3, 'oak'],      [-18, -32, 3, 'oak'],     [18, -31, 3, 'pine'], [-6, -36, 4, 'pine'], [7, -37, 4, 'oak'],
    [-38, -30, 4, 'oak'],      [38, -28, 4, 'pine'],     [-28, -38, 5, 'pine'],    [28, -38, 5, 'oak'],
    [-42, -10, 3, 'pine'],     [42, -12, 3, 'oak'],      [-36, 6, 2, 'oak'],       [36, 6, 2, 'pine'],
  ];
  for (const [tx, tz, baseH, kind] of treeCoords) {
    const by = baseH * cell;
    if (kind === 'oak') {
      for (let y = 0; y < 3; y++) logList.push([tx, by + 1.0 + y * 1.6, tz]);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        leafList.push([tx + dx * 1.8, by + 5.6, tz + dz * 1.8]);
      }
      leafList.push([tx, by + 7.4, tz]);
    } else {
      for (let y = 0; y < 4; y++) logList.push([tx, by + 1.0 + y * 1.6, tz]);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        pineList.push([tx + dx * 1.8, by + 4.8, tz + dz * 1.8]);
        if (Math.abs(dx) + Math.abs(dz) <= 1) pineList.push([tx + dx * 1.5, by + 6.6, tz + dz * 1.5]);
      }
      pineList.push([tx, by + 8.4, tz]);
    }
  }

  const mkIm = (list, sx, sy, sz, mat, shadow = false) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(boxGeo, mat, list.length);
    list.forEach(([x, y, z], i) => {
      _p.set(x, y, z); _s.set(sx, sy, sz);
      _m.compose(_p, _q.identity(), _s);
      im.setMatrixAt(i, _m);
    });
    im.receiveShadow = true;
    im.castShadow = shadow;
    scene.add(im);
  };
  mkIm(grassList, cell, cell, cell, mcBlockMaterial('grass', { roughness: 0.90 }));
  mkIm(pathList, cell, cell, cell, mcBlockMaterial('cobble', { roughness: 0.88 }));
  if (stoneList.length) mkIm(stoneList, cell, cell, cell, mcBlockMaterial('cobble', { roughness: 0.92 }));
  mkIm(logList, 1.4, 1.65, 1.4, mcBlockMaterial('oak_log'), true);
  mkIm(leafList, 1.9, 1.85, 1.9, mcBlockMaterial('leaves'), true);
  mkIm(pineList, 1.9, 1.85, 1.9, mcBlockMaterial('spruce_leaves'), true);

  if (flowerList.length) {
    const flMat = new THREE.MeshStandardMaterial({ roughness: 0.72, emissive: '#ffffff', emissiveIntensity: 0.12 });
    const flIm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.45, 0.62, 0.45), flMat, flowerList.length);
    const col = new THREE.Color();
    flowerList.forEach(([x, y, z, tp], i) => {
      _p.set(x, y, z); _s.set(1, 1, 1);
      _m.compose(_p, _q.identity(), _s);
      flIm.setMatrixAt(i, _m);
      col.set(tp === 0 ? '#ffd25a' : '#ff6274');
      flIm.setColorAt(i, col);
    });
    flIm.instanceColor.needsUpdate = true;
    scene.add(flIm);
  }
}

export const s2 = {
  id: 's2', from: 20, to: 44,
  init(env) {
    const scene = new THREE.Scene();
    const sky = makeCinemaSky('forge');
    scene.add(sky);
    scene.environment = makeEnvMap(env.renderer, 'forge');
    scene.fog = new THREE.FogExp2(sky.userData.fogColor, 0.0044);

    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 1800);
    const clouds = makeVoxelClouds({
      count: 26, y: 30, spread: 240, zMin: -210, zMax: 35,
      color: '#fff6ea', emissive: '#ffdfb8', emissiveIntensity: 0.25, opacity: 0.92, seed: 35,
    });
    scene.add(clouds);

    const sunShafts = makeSunShafts({ count: 5, color: '#ffdfa0', opacity: 0.08, spread: 48, y: 17, z: -12, tilt: 0.34, seed: 59 });
    scene.add(sunShafts);

    const lights = makeCinemaLights('forge', { shadow: true, shadowRange: 28 });
    scene.add(lights);

    const warmGlow = new THREE.PointLight('#ffaa44', 36, 52, 1.35);
    warmGlow.position.set(4, 5, 6);
    scene.add(warmGlow);

    const dust = new Dust(180, { px: 220, max: 6.5, seed: 52 });
    scene.add(dust.points);
    const sparks = new VoxelSparks(78, { seed: 55, size: 0.24 });
    scene.add(sparks.mesh);
    const dirtDebris = new DebrisBurst(32, { seed: 73, size: 0.52 });
    scene.add(dirtDebris.mesh);

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    buildScenicValley(scene);

    // ── SEG 0：露天展台 + 2D 像素飞出立体磁吸成剑 + 悦灵点剑高光闪耀 ──
    const seg0 = new THREE.Group();
    const ped0 = new THREE.Mesh(new THREE.BoxGeometry(6.4, 1.4, 6.4), mcBlockMaterial('stone_brick'));
    ped0.position.set(3.2, 0.7, 0); ped0.receiveShadow = true; ped0.castShadow = true;
    seg0.add(ped0);
    const goldTop = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.45, 4.2), mcBlockMaterial('gold_block', { roughness: 0.26, metalness: 0.62 }));
    goldTop.position.set(3.2, 1.62, 0); goldTop.castShadow = true;
    seg0.add(goldTop);
    const heroSword = spriteMesh(SWORD, SWORD_PAL, { depth: 1.5, em: 0.28, emHot: 1.7, hot: 'wh', roughness: 0.22, metalness: 0.45 });
    heroSword.position.set(3.2, 6.5, 0);
    seg0.add(heroSword);
    // 悦灵点触剑尖瞬间的星辉耀斑
    const swordGlint = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(), color: '#ffffff', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0,
    }));
    swordGlint.position.set(5.4, 8.8, 0.8);
    swordGlint.scale.setScalar(6.2);
    seg0.add(swordGlint);
    const allayRig = createAllayRig();
    allayRig.shadow.visible = false;
    seg0.add(allayRig.root);
    seg0.add(allayRig.trail);
    scene.add(seg0);

    // ── SEG 1：暖光熔炉 + 3×3 橡木工作台 + 能量导流束 → 铁砧爆锻风弹重锤 ──
    const seg1 = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(10.6, 10.6, 0.9), mcBlockMaterial('oak_planks'));
    board.position.set(-4.2, 6.4, -1.6); board.castShadow = true; board.receiveShadow = true;
    seg1.add(board);
    const slotMat = mcBlockMaterial('deepslate_brick', { roughness: 0.76 });
    const craftSlots = [];
    const craftBeams = [];
    const layout = ['gem', 'gem', 'gem', null, 'stick', null, null, 'stick', null];
    const anvilTarget = new THREE.Vector3(5.4, 5.2, 2.2);
    const beamGeo = new THREE.CylinderGeometry(0.08, 0.08, 1, 6);
    layout.forEach((kind, i) => {
      const x = -4.2 + (i % 3 - 1) * 3.1;
      const y = 6.4 + (1 - Math.floor(i / 3)) * 3.1;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.65, 2.65, 0.45), slotMat);
      frame.position.set(x, y, -1.0); frame.receiveShadow = true;
      seg1.add(frame);
      if (kind) {
        const item = spriteMesh(kind === 'stick' ? STICK : GEM, kind === 'stick' ? STICK_PAL : GEM_PAL, { depth: 1.2, em: 0.32, emHot: 1.3, hot: 'hwy' });
        item.scale.setScalar(0.15);
        item.position.set(x, y, 0.0);
        item.userData.home = new THREE.Vector3(x, y, 0.0);
        seg1.add(item);
        craftSlots.push(item);

        // 连接至铁砧的金色能量导流光束
        const bMat = new THREE.MeshBasicMaterial({ color: kind === 'gem' ? '#ffd25a' : '#7dd3fc', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
        const bm = new THREE.Mesh(beamGeo, bMat);
        const orig = new THREE.Vector3(x, y, 0.2);
        const dir = anvilTarget.clone().sub(orig);
        bm.position.copy(orig.clone().add(anvilTarget).multiplyScalar(0.5));
        bm.scale.set(1, dir.length(), 1);
        bm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        seg1.add(bm);
        craftBeams.push(bm);
      }
    });
    const furn = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 3.2), mcBlockMaterial('furnace'));
    furn.position.set(5.4, 1.6, -2.0); furn.castShadow = true; furn.receiveShadow = true;
    seg1.add(furn);
    const anvilBase = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.0, 4.4), mcBlockMaterial('deepslate_brick'));
    anvilBase.position.set(5.4, 1.0, 2.2); anvilBase.castShadow = true; anvilBase.receiveShadow = true;
    seg1.add(anvilBase);
    const anvilTrim = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.45, 3.2), mcBlockMaterial('gold_block', { roughness: 0.24, metalness: 0.65 }));
    anvilTrim.position.set(5.4, 2.22, 2.2);
    seg1.add(anvilTrim);
    const outMace = buildWindMace();
    outMace.position.set(5.4, 2.6, 2.2);
    outMace.scale.setScalar(0.0001);
    seg1.add(outMace);

    const forgeRingMat = new THREE.MeshBasicMaterial({ color: '#ffd25a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const forgeRing = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.14, 10, 48), forgeRingMat);
    forgeRing.rotation.x = Math.PI / 2;
    forgeRing.position.set(5.4, 3.0, 2.2);
    seg1.add(forgeRing);
    scene.add(seg1);

    // ── SEG 2：经典 3×3 泥土火柴盒 → 金色扫描炸碎升级双层龙裔工坊 + 全屋瞬间一键亮灯 + 体积炊烟 ──
    const seg2 = new THREE.Group();
    // 1. 经典 MC 新手 3×3×3 泥土火柴盒（前门留空 + 屋顶一根歪火把）
    const dirtCells = [];
    for (let y = 0; y < 3; y++) {
      for (let x = -1; x <= 1; x++) {
        for (let z = -1; z <= 1; z++) {
          if (x === 0 && z === 1 && y <= 1) continue; // 1×2 简陋门口
          if (x === 0 && z === 0 && y <= 1) continue; // 内部中空
          dirtCells.push([x * 1.15, y * 1.15 + 0.58, z * 1.15]);
        }
      }
    }
    const dirtHutMesh = new THREE.InstancedMesh(boxGeo, mcBlockMaterial('dirt', { roughness: 0.94 }), dirtCells.length);
    dirtHutMesh.castShadow = true; dirtHutMesh.receiveShadow = true; dirtHutMesh.frustumCulled = false;
    seg2.add(dirtHutMesh);
    // 屋顶简陋小火把
    const hutTorch = new THREE.Group();
    const torchStick = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.9, 0.18), mcBlockMaterial('oak_planks'));
    torchStick.position.y = 0.45;
    const torchFlame = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), new THREE.MeshStandardMaterial({ color: '#ffd25a', emissive: '#ff9d2e', emissiveIntensity: 2.2 }));
    torchFlame.position.y = 0.96;
    hutTorch.add(torchStick, torchFlame);
    hutTorch.position.set(0.32, 3.45, 0.22);
    hutTorch.rotation.z = -0.14;
    seg2.add(hutTorch);

    // 金色地面升级扫描环（扫过泥土火柴盒并炸开升级成龙裔工坊！）
    const scanRingMat = new THREE.MeshBasicMaterial({ color: '#ffd25a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const scanRing = new THREE.Mesh(new THREE.TorusGeometry(4.2, 0.18, 12, 56), scanRingMat);
    scanRing.rotation.x = Math.PI / 2;
    scanRing.visible = false;
    seg2.add(scanRing);

    // 2. 双层龙裔工坊（支持建好前关灯 → 封顶瞬间全屋暖窗与门灯同步点亮！）
    const wsGroups = {};
    WORKSHOP_CELLS.forEach((c, idx) => {
      if (!wsGroups[c.kind]) wsGroups[c.kind] = [];
      wsGroups[c.kind].push({ ...c, idx });
    });
    const wsMeshes = [];
    const matDarkWin = mcBlockMaterial('dark_window', { roughness: 0.48, metalness: 0.12 });
    const matWarmWinOn = mcBlockMaterial('warm_window', { emissiveIntensity: 1.18, roughness: 0.26 });
    const matLampOff = mcBlockMaterial('redstone_lamp_off', { roughness: 0.78 });
    const matLampOn = mcBlockMaterial('lantern', { emissiveIntensity: 1.65, roughness: 0.24 });
    for (const [kind, list] of Object.entries(wsGroups)) {
      const isWin = kind === 'warm_window';
      const isLamp = kind === 'lantern';
      const mat = isWin ? matDarkWin : isLamp ? matLampOff : mcBlockMaterial(kind, {
        emissiveIntensity: 0,
        roughness: kind === 'furnace' ? 0.55 : 0.84,
      });
      const im = new THREE.InstancedMesh(boxGeo, mat, list.length);
      im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      seg2.add(im);
      wsMeshes.push({ kind, list, im, isWin, isLamp });
    }
    // 全屋亮灯瞬间扩展的暖金光环
    const lightsOnRingMat = new THREE.MeshBasicMaterial({ color: '#ffcf66', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const lightsOnRing = new THREE.Mesh(new THREE.TorusGeometry(4.8, 0.16, 10, 56), lightsOnRingMat);
    lightsOnRing.rotation.x = Math.PI / 2;
    lightsOnRing.position.set(0, 1.4, 0);
    lightsOnRing.visible = false;
    seg2.add(lightsOnRing);

    // 烟囱体积方块炊烟（工坊建好亮灯后缓缓升腾！）
    const smokeMat = new THREE.MeshStandardMaterial({ color: '#eef4ff', emissive: '#ffe4c4', emissiveIntensity: 0.25, transparent: true, opacity: 0.65, roughness: 0.95, depthWrite: false });
    const smokePuffs = Array.from({ length: 7 }, (_, i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.95, 0.95), smokeMat);
      m.visible = false;
      seg2.add(m);
      return { mesh: m, offset: i / 7 };
    });
    scene.add(seg2);

    // ── SEG 3：工坊前院英雄低机位，PMREM 金属质感龙裔四件套 + 零穿模拔剑 ──
    const seg3 = new THREE.Group();
    const forgePillarL = new THREE.Mesh(new THREE.BoxGeometry(1.6, 5.2, 1.6), mcBlockMaterial('deepslate_brick'));
    forgePillarL.position.set(-5.8, 2.6, -4.2); forgePillarL.castShadow = true;
    const lanternL = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), mcBlockMaterial('lantern', { emissiveIntensity: 1.25 }));
    lanternL.position.set(-5.8, 5.75, -4.2);
    const forgePillarR = forgePillarL.clone(); forgePillarR.position.set(5.8, 2.6, -4.2);
    const lanternR = lanternL.clone(); lanternR.position.set(5.8, 5.75, -4.2);
    const heroPed = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.8, 5.8), mcBlockMaterial('stone_brick'));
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
      cam, clouds, sunShafts, lights, warmGlow, dust, sparks, dirtDebris,
      seg0, heroSword, swordGlint, allayRig,
      seg1, craftSlots, craftBeams, outMace, forgeRing, forgeRingMat, anvilTarget,
      seg2, dirtCells, dirtHutMesh, hutTorch, scanRing, scanRingMat, wsMeshes,
      matDarkWin, matWarmWinOn, matLampOff, matLampOn, lightsOnRing, lightsOnRingMat, smokePuffs,
      seg3, steveRig, armorRig, armorRing, armorRingMat,
      maceTipScreen: [1120, 310],
      dirtLabelScreen: [960, 360],
      swordTipScreen: [1260, 340],
    };
    env.s2 = scene;
  },

  frame(t, u, env) {
    const S = env.s2.userData;
    const { cam, clouds, sunShafts, warmGlow, dust, sparks, dirtDebris } = S;
    env.scene = env.s2; env.camera = cam;
    const bt = u / BP + 20;
    const seg = clamp(Math.floor((bt - 20) / 6), 0, 3);
    const lb = bt - (20 + seg * 6); // 0..6 拍，零延迟直入 3D 动作！

    S.seg0.visible = seg === 0;
    S.seg1.visible = seg === 1;
    S.seg2.visible = seg === 2;
    S.seg3.visible = seg === 3;
    dirtDebris.mesh.visible = seg === 2;
    cam.fov = 38;

    if (seg === 0) {
      // 0.0..0.90 拍：左侧展示新手火柴棍涂鸦草稿 → 0.90..3.15 拍：金色 AI 扫描升级，2D 像素真·飞出画板呈弧线磁吸拼成 3D 星辉巨剑！
      const scanRow = sat((lb - 0.90) / 2.25) * 16;
      const updateInst = (im) => {
        if (!im) return;
        const cells = im.userData.cells;
        for (let i = 0; i < cells.length; i++) {
          const cell = cells[i];
          const p = sat((scanRow - cell.y) / 2.3);
          const e = backOut(p, 1.55);
          const fly = 1 - eout(p, 2.2);
          const sc = p <= 0.001 ? 0.0001 : lerp(0.55, 1.0, e);
          const arcY = Math.sin(sat(p) * Math.PI) * (2.6 + (cell.x % 3) * 0.8);
          _p.set(
            cell.x - 7.5 - fly * 16.5,
            7.5 - cell.y + arcY,
            fly * (2.8 + (cell.y % 4) * 0.5),
          );
          _e.set(fly * 2.4, fly * 3.1, fly * 1.6);
          _q.setFromEuler(_e);
          _s.set(sc, sc, sc * lerp(0.25, 1.0, e));
          _m.compose(_p, _q, _s);
          im.setMatrixAt(i, _m);
        }
        im.instanceMatrix.needsUpdate = true;
      };
      updateInst(S.heroSword.userData.base);
      updateInst(S.heroSword.userData.hot);

      S.heroSword.scale.setScalar(0.55);
      S.heroSword.position.set(3.2, 6.4 + Math.sin(t * 2.8) * 0.30, 0);
      S.heroSword.rotation.set(0.08, lerp(-0.82, 0.72, eout(sat(lb / 5.8), 1.6)), -0.06);

      // 悦灵：前期绕剑伴飞 → 3.65 拍俯冲轻点剑尖触发星辉高光闪烁！
      const tapP = sat((lb - 3.0) / 0.85);
      const tapHold = sat((lb - 3.85) / 1.4);
      const orbitX = 3.2 + Math.cos(t * 2.9) * 4.5;
      const orbitY = 7.4 + Math.sin(t * 4.4) * 0.9;
      const orbitZ = Math.sin(t * 2.9) * 3.8;
      const tipX = 5.6 + Math.sin(t * 3.8) * 0.35 + tapHold * 0.9;
      const tipY = 9.4 + Math.cos(t * 4.6) * 0.25 + tapHold * 0.4;
      const tipZ = 1.9 + tapHold * 0.6;
      const ax = lerp(orbitX, tipX, eout(tapP, 2.0));
      const ay = lerp(orbitY, tipY, eout(tapP, 2.0));
      const az = lerp(orbitZ, tipZ, eout(tapP, 2.0));
      S.allayRig.update({
        x: ax, y: ay, z: az,
        yaw: lerp(-t * 2.9 + Math.PI * 0.5, -0.55, tapP),
        scale: 2.35, wing: 1.0 + decay((lb - 3.85) * BP, 6) * 0.5, glow: 1.15 + decay((lb - 3.85) * BP, 5) * 1.4, tilt: 0.16,
      }, t);

      const glintAge = (lb - 3.85) * BP;
      const glintP = decay(glintAge, 5.5);
      S.swordGlint.position.set(4.8, 9.1, 1.0);
      S.swordGlint.material.opacity = glintP * 0.95;
      S.swordGlint.scale.setScalar(4.0 + glintP * 5.8);

      warmGlow.position.set(4, 7, 6); warmGlow.intensity = 34 + glintP * 75;
      if (lb >= 3.85) {
        sparks.update(glintAge, [4.8, 9.1, 1.0], { dur: 0.82, colA: '#ffffff', colB: '#ffd25a', gravity: 11 });
      } else {
        sparks.update(((lb - 0.9) % 1.2) * BP, [3.2, 6.4, 0.6], { dur: 0.55, colA: '#66e0ff', colB: '#ffd25a', gravity: 10 });
      }
      cam.position.set(lerp(-1.2, 1.8, sat(lb / 6)), 7.2, lerp(23.5, 19.6, sat(lb / 6)));
      cam.lookAt(0.5, 5.7, 0);
      cam.updateMatrixWorld();
      S.swordTipScreen = project(cam, 4.8, 9.1, 1.0);
    } else if (seg === 1) {
      // 3×3 配方极速落格（0.35..1.65 拍）→ 5 格材料拔出槽位沿金色螺旋旋涡吸入铁砧（2.05..3.80 拍）→ 3.80 拍铁砧 CLANG 爆锻重锤！
      const land = [0.35, 0.65, 0.95, 1.25, 1.55];
      const forgeLb = EV.forgeAnvil - 26; // 3.8 拍
      const suck = ein(sat((lb - 2.05) / (forgeLb - 2.05)), 2.0);
      S.craftSlots.forEach((item, k) => {
        const p = sat((lb - land[k]) / 0.36);
        const h = item.userData.home;
        const e = backOut(p, 1.8);
        if (lb >= forgeLb) {
          item.scale.setScalar(0.0001);
        } else if (suck > 0.001) {
          // 旋涡吸入铁砧：沿三维螺旋弧向铁砧中心加速坍缩！
          const spiralR = Math.sin(suck * Math.PI) * (2.6 + (k % 2) * 1.1);
          const ang = suck * TAU * 1.35 + k * 1.25;
          const bx = lerp(h.x, S.anvilTarget.x, suck) + Math.cos(ang) * spiralR;
          const by = lerp(h.y, S.anvilTarget.y + 0.4, suck) + Math.sin(ang) * spiralR * 0.72 + Math.sin(suck * Math.PI) * 1.4;
          const bz = lerp(h.z, S.anvilTarget.z, suck) + Math.sin(ang) * spiralR * 0.65;
          item.position.set(bx, by, bz);
          item.rotation.set(suck * 8.5 + k, suck * 10.2, suck * 5.0);
          item.scale.setScalar(0.15 * lerp(1.0, 0.28, suck));
        } else {
          item.position.set(h.x + (1 - e) * 2.0 * (k % 2 ? 1 : -1), h.y + (1 - e) * 4.5, h.z + (1 - e) * 7.2);
          item.rotation.set((1 - p) * 1.6, (1 - p) * 2.0, 0);
          item.scale.setScalar(0.15 * Math.max(0.0001, e));
        }

        const beamOn = sat((lb - land[k] - 0.20) / 0.30) * (1 - sat((lb - forgeLb - 0.35) / 0.25));
        S.craftBeams[k].material.opacity = beamOn * (0.28 + suck * 0.68);
      });
      const forgeAge = (lb - forgeLb) * BP;
      const pop = backOut(sat((lb - forgeLb) / 0.54), 1.9);
      S.outMace.scale.setScalar(Math.max(0.0001, pop * 0.38));
      S.outMace.position.set(5.4, 2.7 + Math.sin(t * 3.0) * 0.24, 2.2);
      S.outMace.rotation.set(0.12, lb > forgeLb ? (lb - forgeLb) * 0.92 - 0.5 : -0.5, -0.18);
      S.outMace.userData.vortexA.rotation.z = t * 6.4;
      S.outMace.userData.vortexB.rotation.z = -t * 8.2;
      S.outMace.userData.cap.emissiveIntensity = 2.0 + decay(forgeAge, 5) * 5.2;

      const frp = sat(forgeAge / 0.65);
      S.forgeRing.visible = forgeAge >= 0 && frp < 0.99;
      S.forgeRing.scale.setScalar(lerp(1.2, 11.5, eout(frp, 2.2)));
      S.forgeRingMat.opacity = (1 - frp) * 0.90;

      warmGlow.position.set(5.4, 6.5, 4.5); warmGlow.intensity = 46 + decay(forgeAge, 4) * 140;
      sparks.update(forgeAge, [5.4, 7.6, 2.2], { dur: 1.0, colA: '#ffd25a', colB: '#66dcff', gravity: 22 });
      const push = eout(sat((lb - 2.2) / 3.8), 2);
      const imp = decay(forgeAge, 8) * 0.30;
      cam.position.set(lerp(0.2, 3.2, push) + shake(t, 5) * imp, lerp(7.8, 7.0, push) + shake(t, 6) * imp, lerp(25.2, 20.0, push));
      cam.lookAt(lerp(0.4, 2.5, push), 5.8, 0.4);
      cam.updateMatrixWorld();
      S.maceTipScreen = project(cam, 5.4, 7.8, 2.2);
    } else if (seg === 2) {
      // 0.0..0.95 拍：经典 3×3 泥土火柴盒登场 → 0.95 拍金色扫描环轰然炸碎泥土屋 → 1.05..4.15 拍极速盖起 2 层龙裔工坊 → 4.18 拍全屋瞬间一键亮灯 + 烟囱升炊烟！
      const hutDrop = backOut(sat(lb / 0.32), 1.6);
      const shatterP = sat((lb - 0.95) / 0.48);
      S.dirtHutMesh.visible = shatterP < 0.99;
      if (S.dirtHutMesh.visible) {
        for (let i = 0; i < S.dirtCells.length; i++) {
          const [bx, by, bz] = S.dirtCells[i];
          const dirX = bx === 0 ? (hash1(i * 3.1) - 0.5) * 2 : bx;
          const dirZ = bz === 0 ? (hash1(i * 5.7) - 0.5) * 2 : bz;
          const burst = ein(shatterP, 1.5);
          _p.set(
            bx + dirX * burst * 5.2,
            by + (1 - hutDrop) * 4.5 + burst * (3.8 + hash1(i * 7.3) * 3.2) - burst * burst * 4.2,
            bz + dirZ * burst * 5.2,
          );
          _e.set(burst * (2.5 + i * 0.2), burst * 3.2, burst * 1.8);
          _q.setFromEuler(_e);
          const sc = (1 - burst * 0.95) * 1.15;
          _s.setScalar(Math.max(0.0001, sc));
          _m.compose(_p, _q, _s);
          S.dirtHutMesh.setMatrixAt(i, _m);
        }
        S.dirtHutMesh.instanceMatrix.needsUpdate = true;
      }
      S.hutTorch.visible = shatterP < 0.65;
      S.hutTorch.position.set(0.32 + shatterP * 2.5, 3.45 + (1 - hutDrop) * 4.5 + shatterP * 4.5, 0.22 + shatterP * 2.0);
      S.hutTorch.rotation.set(shatterP * 4.0, 0, -0.14 - shatterP * 3.5);

      // 泥土碎块飞溅
      dirtDebris.update((lb - 0.95) * BP, [0, 2.2, 0], { dur: 0.72, speed: 12, gravity: 24 });

      // 金色升级扫描环（0.82..1.45 拍自下而上扫过！）
      const scanP = sat((lb - 0.82) / 0.64);
      S.scanRing.visible = scanP > 0.01 && scanP < 0.99;
      if (S.scanRing.visible) {
        S.scanRing.position.set(0, lerp(0.4, 9.8, eout(scanP, 1.8)), 0);
        S.scanRing.scale.setScalar(lerp(0.85, 2.4, eout(scanP, 1.6)));
        S.scanRingMat.opacity = Math.sin(scanP * Math.PI) * 0.95;
      }

      // 双层龙裔工坊逐层极速搭建（1.05..4.15 拍）
      const built = sat((lb - 1.05) / 3.10) * WS_COUNT;
      const lightsOn = lb >= 4.18;
      const lightsAge = (lb - 4.18) * BP;
      const lightsPulse = decay(lightsAge, 6.5);
      for (const item of S.wsMeshes) {
        const { list, im, isWin, isLamp } = item;
        if (isWin) im.material = lightsOn ? S.matWarmWinOn : S.matDarkWin;
        if (isLamp) im.material = lightsOn ? S.matLampOn : S.matLampOff;
        for (let j = 0; j < list.length; j++) {
          const c = list[j];
          const p = sat((built - c.idx) / 3.2);
          const e = backOut(p, 1.8);
          _p.set(c.p[0] * 1.12, c.p[1] * 1.12 + 0.56 + (1 - e) * 6.5, c.p[2] * 1.12);
          _s.setScalar(p <= 0 ? 0.0001 : (0.35 + 0.65 * e) * 1.12);
          _m.compose(_p, _q.identity(), _s);
          im.setMatrixAt(j, _m);
        }
        im.instanceMatrix.needsUpdate = true;
      }

      // 4.18 拍全屋亮灯瞬间：暖金溢光环 + 烟囱升腾炊烟！
      const lrp = sat(lightsAge / 0.58);
      S.lightsOnRing.visible = lightsOn && lrp < 0.99;
      if (S.lightsOnRing.visible) {
        S.lightsOnRing.scale.setScalar(lerp(0.95, 2.8, eout(lrp, 2.0)));
        S.lightsOnRingMat.opacity = (1 - lrp) * 0.85;
      }

      const smokeOn = sat((lb - 4.18) / 0.55);
      S.smokePuffs.forEach(({ mesh, offset }, i) => {
        mesh.visible = smokeOn > 0.02;
        if (mesh.visible) {
          const cyc = (t * 0.55 + offset) % 1;
          mesh.position.set(3.36 + Math.sin(t * 2 + i) * 0.35 + cyc * 1.2, 12.1 + cyc * 4.8, -2.24);
          const sc = (0.45 + cyc * 0.95) * smokeOn * (1 - cyc * 0.55);
          mesh.scale.setScalar(Math.max(0.01, sc));
          mesh.rotation.set(cyc * 1.2, cyc * 1.8, 0);
        }
      });
      warmGlow.position.set(0, 4.5, 6.2);
      warmGlow.intensity = lightsOn ? (76 + lightsPulse * 92) : 18;
      if (lightsOn) {
        sparks.update(lightsAge, [0, 6.8, 3.8], { dur: 0.78, colA: '#ffd25a', colB: '#fff3c4', gravity: -4 });
      } else {
        sparks.update((lb - 0.95) * BP, [0, 2.5, 0], { dur: 0.60, colA: '#ffd25a', colB: '#ffaa44', gravity: 14 });
      }

      const ang = lerp(-0.56, 0.54, eout(sat(lb / 6), 1.35));
      const rad = lerp(24.0, 20.6, sat(lb / 6));
      const shImp = decay((lb - 0.95) * BP, 10) * 0.18 + lightsPulse * 0.10;
      cam.position.set(Math.sin(ang) * rad + shake(t, 13) * shImp, lerp(10.6, 8.8, sat(lb / 6)) + shake(t, 14) * shImp, Math.cos(ang) * rad);
      cam.lookAt(0, 4.8, 0);
      cam.updateMatrixWorld();
      S.dirtLabelScreen = project(cam, 0, 5.2, 0);
    } else {
      // SEG 3：龙甲五连极速着装 + MC 护甲条 0→10 逐格点亮 + 末尾剑气斜劈无缝切进 S3！
      const pieces = ['boots', 'legs', 'chest', 'helmet', 'sword'];
      let latestHitAge = 99;
      let latestY = 2.0;
      const pieceYs = [1.2, 2.3, 3.6, 5.0, 3.5];
      const hitPulses = pieces.map((piece, idx) => {
        const hb = EV.armorHits[idx];
        const p = sat((bt - hb) / 0.34);
        S.armorRig.show(piece, p);
        const age = (bt - hb) * BP;
        if (age >= 0 && age < latestHitAge) { latestHitAge = age; latestY = pieceYs[idx]; }
        return decay(age, 9.0);
      });

      const [pBoot, pLeg, pChest, pHelm, pSword] = hitPulses;
      const hitP = Math.max(...hitPulses);
      const chestOn = eout(sat((bt - EV.armorHits[2]) / 0.60), 2);
      const helmOn = eout(sat((bt - EV.armorHits[3]) / 0.50), 2);
      const swordDraw = eout(sat((bt - EV.armorHits[4]) / 0.70), 2.2);
      // 末尾 5.10..5.75 拍：史蒂夫顺势斜挥巨剑劈开转场！
      const slashWind = sat((lb - 5.05) / 0.25);
      const slashStrike = eout(sat((lb - 5.30) / 0.38), 2.5);

      const crouch = pBoot * 0.22 + pLeg * 0.12;
      const bodyLean = lerp(0.04, -0.07, chestOn) + pBoot * 0.14 + lerp(0, 0.15, swordDraw) + slashStrike * 0.18;
      const headPitch = pHelm * 0.24 - helmOn * 0.08 + Math.sin(t * 2.2) * 0.025;
      const headYaw = lerp(0.14, -0.06, helmOn) + Math.sin(t * 1.6) * 0.04;

      const armRSwing = lerp(-0.18, -0.46, chestOn) + lerp(0, -0.44, swordDraw) - pSword * 0.24 - slashWind * 1.45 + slashStrike * 2.25;
      const armRBend = lerp(-0.24, -0.78, chestOn) + lerp(0, 0.46, swordDraw) - slashWind * 0.25 + slashStrike * 0.25;
      const armRSpread = lerp(0.10, 0.22, chestOn) + lerp(0, 0.14, swordDraw) + slashWind * 0.35 - slashStrike * 0.48;

      const armLSwing = lerp(-0.14, -0.38, chestOn) + lerp(0, 0.54, swordDraw);
      const armLBend = lerp(-0.24, -0.72, chestOn) + lerp(0, 0.28, swordDraw);
      const armLSpread = -(lerp(0.10, 0.22, chestOn) + lerp(0, 0.06, swordDraw));

      const legLSwing = lerp(-0.08, -0.24, swordDraw) - crouch * 0.45;
      const legLBend = 0.08 + crouch * 0.95 + lerp(0, 0.18, swordDraw);
      const legRSwing = lerp(0.08, 0.28, swordDraw) - crouch * 0.35;
      const legRBend = 0.08 + crouch * 0.95 + lerp(0, 0.12, swordDraw);

      S.steveRig.update({
        x: 0, y: 0.82 - crouch * 0.32, z: 0,
        yaw: lerp(-0.24, 0.26, swordDraw) + Math.sin(lb * 0.5) * 0.05 - slashStrike * 0.42,
        scale: 2.55,
        squash: 1.0 - pBoot * 0.09 - pChest * 0.05,
        lean: bodyLean,
        bob: Math.sin(t * 3.0) * 0.03,
        headPitch, headYaw,
        face: helmOn > 0.2 ? 'determined' : 'neutral',
        cape: chestOn > 0.15,
        capeWave: 0.48 + hitP * 0.95 + swordDraw * 0.50 + slashStrike * 0.9,
        armR: { swing: armRSwing, bend: armRBend, spread: armRSpread },
        armL: { swing: armLSwing, bend: armLBend, spread: armLSpread },
        legL: { swing: legLSwing, bend: legLBend, spread: -0.07 },
        legR: { swing: legRSwing, bend: legRBend, spread: 0.07 },
      }, t);
      S.armorRig.update(t);

      const rp = sat(latestHitAge / 0.34);
      S.armorRing.visible = latestHitAge >= 0 && rp < 0.99;
      S.armorRing.position.set(0, latestY, 0);
      S.armorRing.scale.setScalar(lerp(0.6, 2.5, eout(rp, 2.2)));
      S.armorRingMat.opacity = (1 - rp) * 0.64;

      sparks.update(latestHitAge, [0, latestY - 0.55, -0.45], { dur: 0.58, colA: '#60e6ff', colB: '#ffd25a', gravity: 18 });
      warmGlow.position.set(2.5, 4.5, 5.2); warmGlow.intensity = 48 + hitP * 85 + slashStrike * 95;

      // 末尾 0.65 拍随剑气斜劈仰升切向黄昏天空，丝滑斩进 S3 天际群岛！
      const liftOut = ein(sat((lb - 5.32) / 0.68), 2.1);
      const ang = lerp(-0.56, 0.52, eout(sat(lb / 5.35), 1.4));
      const amp = hitP * 0.20 + slashStrike * 0.16;
      cam.position.set(
        Math.sin(ang) * lerp(13.2, 11.0, sat(lb / 5.35)) + shake(t, 7) * amp,
        lerp(3.8, 4.4, sat(lb / 5.35)) + liftOut * 4.2 + shake(t, 8) * amp,
        Math.cos(ang) * lerp(13.2, 11.0, sat(lb / 5.35)),
      );
      cam.fov = 38 + liftOut * 16;
      cam.lookAt(0.25 + liftOut * 2.5, 3.6 + liftOut * 7.5, 0.35);
    }
    cam.updateProjectionMatrix();

    sunShafts.userData.update(t);
    clouds.userData.update(t);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.06, r = 10 + c * 38;
      col.set(a > 0.5 ? '#ffcf70' : '#7dd3fc');
      const tw = 0.32 + 0.68 * hash1(i + Math.floor(t * 6));
      return [Math.cos(ang) * r, 1 + ((d * 24 + t * 1.4) % 24), Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.48 + b * 0.72];
    });
  },

  fx(t, u) {
    const bt = u / BP + 20;
    const seg = clamp(Math.floor((bt - 20) / 6), 0, 3);
    const lb = bt - (20 + seg * 6);
    const cut = decay(lb * BP, 14);
    const seg0Glint = seg === 0 ? decay((lb - 3.85) * BP, 8) : 0;
    const seg2Flash = seg === 2 ? Math.max(decay((lb - 0.95) * BP, 9) * 0.65, decay((lb - 4.18) * BP, 8) * 0.85) : 0;
    const seg3Slash = seg === 3 ? decay((lb - 5.32) * BP, 6.5) : 0;
    const evt = seg === 1
      ? decay((bt - EV.forgeAnvil) * BP, 7)
      : seg === 3
        ? Math.max(...EV.armorHits.map((h) => decay((bt - h) * BP, 9)), seg3Slash)
        : Math.max(seg0Glint, seg2Flash);
    return {
      mb: evt > 0.18 || seg3Slash > 0.1 ? 6 : 3,
      ca: 0.18 + cut * 0.55 + evt * 0.68 + seg3Slash * 0.85,
      zoom: cut * 0.10 + evt * 0.12 + seg3Slash * 0.22,
      flash: evt * 0.08 + seg3Slash * 0.32,
      flashCol: new THREE.Color('#e8f8ff'),
      vig: 0.16,
      exposure: 1.05 + evt * 0.08 + seg3Slash * 0.18,
      sat: 1.07,
      warmth: seg >= 2 ? 0.56 : 0.42,
      bloom: 0.28 + seg2Flash * 0.08,
      streak: 0.09 + evt * 0.28 + seg3Slash * 0.42,
    };
  },

  draw(ctx, t, u, env) {
    const S = env.s2.userData;
    const bt = u / BP + 20;
    const seg = clamp(Math.floor((bt - 20) / 6), 0, 3);
    const segStart = 20 + seg * 6;
    const lb = bt - segStart;
    const flow = SEG_FLOW[seg];

    cinemaFrameTicks(ctx, 0.22, '#f0f7ff');

    // 1. 零遮挡左下角无框电影排版（把中央 65% 舞台 100% 让给 3D 武器/工作台/工坊/史蒂夫龙甲！）
    editorialLockup(ctx, bt, {
      from: segStart + 0.06,
      to: segStart + 5.88,
      num: flow.num,
      title: flow.title,
      subtitle: flow.subtitle,
      accent: flow.accent,
      position: 'bottom-left',
      titleSize: 64,
      subSize: 32,
    });

    // 2. 右上角极简 01 / 04 章节进度刻度（激发完形心理追看完播！）
    const stepA = Math.min(sat((lb + 0.1) / 0.25), sat((5.92 - lb) / 0.22));
    stepCounter(ctx, seg, 4, 1920 - 72, 92, {
      accent: flow.accent,
      alpha: stepA,
      label: flow.short,
    });

    // 3. Seg 0 左侧 16×16 画板：前 0.45s 展示新手粗糙火柴剑草稿 → AI 扫描瞬间升级并飞出像素磁吸拼成 3D 巨剑！
    if (seg === 0 && lb >= 0.08) {
      const ba = Math.min(sat((lb - 0.08) / 0.24), sat((5.78 - lb) / 0.26));
      if (ba > 0.01) {
        const px = 25, ox = 152, oy = 224, sz = px * 16;
        const slide = (1 - expoOut(sat((lb - 0.08) / 0.30))) * -34;
        const scanRows = sat((lb - 0.90) / 2.25) * 16;
        const isDraft = lb < 0.90;
        const isScanning = lb >= 0.90 && scanRows < 16;

        ctx.save();
        ctx.globalAlpha = ba;
        ctx.translate(slide, 0);

        // 精致深蓝玻璃画板（草稿期灰蓝框 → 扫描期鎏金亮蓝框）
        ctx.shadowColor = 'rgba(0,0,0,0.52)'; ctx.shadowBlur = 32; ctx.shadowOffsetY = 14;
        rr(ctx, ox - 20, oy - 54, sz + 40, sz + 76, 20);
        ctx.fillStyle = 'rgba(8, 14, 28, 0.86)'; ctx.fill();
        ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
        ctx.strokeStyle = isDraft ? 'rgba(148, 163, 184, 0.55)' : rgba('#66e0ff', 0.78);
        ctx.lineWidth = isDraft ? 1.8 : 2.4; ctx.stroke();

        // 顶栏状态（粗糙草稿 → AI 重绘 → LIVE 完成！）
        text(ctx, isDraft ? 'DRAFT · 粗糙草稿' : '16×16 TEXTURE', ox, oy - 24, {
          size: 22, font: isDraft ? FONT.sans : FONT.mono, weight: 800,
          color: isDraft ? '#94a3b8' : '#7dd3fc', base: 'middle',
        });
        text(ctx, isDraft ? 'RAW' : isScanning ? 'AI 升级中' : '✓ LIVE', ox + sz, oy - 24, {
          size: 22, font: isScanning ? FONT.sans : FONT.mono, weight: 800,
          color: isDraft ? '#f59e0b' : isScanning ? PAL.gold : PAL.green, align: 'right', base: 'middle',
        });

        for (let y = 0; y < 16; y++) {
          const upgraded = !isDraft && y <= scanRows;
          const row = upgraded ? SWORD[y] : NOOB_SWORD[y];
          const pal = upgraded ? SWORD_PAL : NOOB_PAL;
          for (let x = 0; x < 16; x++) {
            const ch = row[x];
            ctx.fillStyle = pal[ch] || ((x + y) % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.06)');
            ctx.fillRect(ox + x * px, oy + y * px, px, px);
          }
        }

        // 扫描激光线 + 飞离画板射向 3D 巨剑的发光像素粒子流！
        if (isScanning && scanRows > 0.15) {
          const sy = oy + Math.floor(scanRows) * px;
          ctx.fillStyle = '#ffd25a';
          ctx.shadowColor = '#ffd25a'; ctx.shadowBlur = 16;
          ctx.fillRect(ox, sy, sz, 4);
          ctx.shadowBlur = 0;

          const gBeam = ctx.createLinearGradient(ox + sz + 18, sy, 1060, sy + 20);
          gBeam.addColorStop(0, rgba('#ffd25a', 0.90));
          gBeam.addColorStop(0.55, rgba('#66e0ff', 0.55));
          gBeam.addColorStop(1, rgba('#66e0ff', 0));
          ctx.strokeStyle = gBeam;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(ox + sz + 18, sy + 2);
          ctx.quadraticCurveTo(ox + sz + 200, sy - 45, 1040, sy + 18);
          ctx.stroke();

          // 6 颗飞向右侧 3D 剑身的发光体素方块粒子
          for (let k = 0; k < 6; k++) {
            const f = (t * 2.6 + k * 0.17) % 1;
            const pxX = lerp(ox + sz + 10, 1080, f);
            const pxY = lerp(sy, sy + 18, f) - Math.sin(f * Math.PI) * (36 + (k % 3) * 18);
            const ps = lerp(13, 6, f);
            ctx.fillStyle = k % 2 ? '#66e0ff' : '#ffd25a';
            ctx.globalAlpha = ba * Math.sin(f * Math.PI);
            ctx.fillRect(pxX - ps / 2, pxY - ps / 2, ps, ps);
          }
          ctx.globalAlpha = ba;
        }
        ctx.restore();
      }

      // 悦灵轻点剑尖瞬间的 2D 十字星芒闪光！
      const gAge = (lb - 3.85) * BP;
      if (gAge >= 0 && gAge < 0.70 && S.swordTipScreen) {
        const gp = decay(gAge, 5.2);
        const sx = clamp(S.swordTipScreen[0], 700, 1650);
        const sy = clamp(S.swordTipScreen[1], 140, 620);
        ctx.save();
        ctx.globalAlpha = gp * 0.95;
        ctx.translate(sx, sy);
        ctx.rotate(gAge * 1.4);
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = '#66e0ff';
        ctx.shadowBlur = 24;
        const arm = 92 * gp;
        ctx.beginPath();
        ctx.moveTo(0, -arm); ctx.lineTo(10 * gp, -10 * gp);
        ctx.lineTo(arm, 0); ctx.lineTo(10 * gp, 10 * gp);
        ctx.lineTo(0, arm); ctx.lineTo(-10 * gp, 10 * gp);
        ctx.lineTo(-arm, 0); ctx.lineTo(-10 * gp, -10 * gp);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // 4. Seg 1 铁砧爆锻后（4.05..5.78 拍）：弹出经典 MC 传说物品属性卡！
    if (seg === 1 && lb >= 4.02 && lb <= 5.82) {
      const tipIn = sat((lb - 4.02) / 0.26);
      const tipOut = sat((5.82 - lb) / 0.22);
      const tipA = Math.min(sat(tipIn * 2.5), tipOut);
      const tipSc = lerp(0.86, 1.0, backOut(tipIn, 1.5));
      // 放在左上方清爽留白区（避开右侧铁砧重锤、右上 02/04、左下标题）
      const tx = 132;
      const ty = 198 + (1 - expoOut(tipIn)) * 16;
      mcItemTooltip(ctx, tx, ty, '★ 星辉风弹重锤', [
        { text: '自定义 3×3 配方 · AI 自动配置', color: '#7dd3fc' },
        { text: '+18 攻击伤害  |  风弹腾空暴扣', color: PAL.green },
      ], { alpha: tipA, scale: tipSc });
    }

    // 5. Seg 2：泥土火柴盒小标 + 实时 BLOCKS 方块建造计数器 + 全屋亮灯提示！
    if (seg === 2) {
      // 0.08..0.95 拍：泥土火柴盒头顶俏皮小标
      if (lb >= 0.08 && lb <= 0.96 && S.dirtLabelScreen) {
        const da = Math.min(sat((lb - 0.08) / 0.20), sat((0.96 - lb) / 0.16));
        const dx = clamp(S.dirtLabelScreen[0], 420, 1500);
        const dy = clamp(S.dirtLabelScreen[1] - 28, 190, 560);
        sleekTag(ctx, '新手火柴盒.mc', dx, dy, {
          align: 'center', accent: '#f59e0b', textColor: '#fef3c7', size: 28, h: 52, padX: 20, alpha: da,
        });
      }

      // 1.05..5.80 拍：右上角 03/04 下方实时 BLOCKS 计数条（268 块完工 + 全屋亮灯！）
      if (lb >= 1.05 && lb <= 5.82) {
        const ca = Math.min(sat((lb - 1.05) / 0.22), sat((5.82 - lb) / 0.22));
        const builtCount = Math.min(WS_COUNT, Math.round(sat((lb - 1.05) / 3.10) * WS_COUNT));
        const done = lb >= 4.18;
        const lbl = done ? `✓ ${WS_COUNT} 块 · 全屋亮灯` : `BLOCKS  ${String(builtCount).padStart(3, '0')} / ${WS_COUNT}`;
        sleekTag(ctx, lbl, 1920 - 72, 184, {
          align: 'right',
          accent: done ? PAL.gold : '#ffaa44',
          textColor: done ? '#fff3c4' : '#f8fafc',
          size: 27, h: 54, padX: 22, alpha: ca,
          scale: done ? lerp(1.12, 1.0, eout(sat((lb - 4.18) / 0.35), 2)) : 1,
        });
      }
    }

    // 6. Seg 3：右下角纯正 MC 龙裔护甲值条（0 → 10 随穿甲鼓点跳满）+ 末尾青白剑气斜劈切进 S3！
    if (seg === 3) {
      const barA = Math.min(sat((lb - 0.12) / 0.24), sat((5.45 - lb) / 0.28));
      const filled = bt < EV.armorHits[0] ? 0
        : bt < EV.armorHits[1] ? 2
        : bt < EV.armorHits[2] ? 5
        : bt < EV.armorHits[3] ? 8
        : 10;
      const armorPulse = Math.max(...EV.armorHits.slice(0, 4).map((h) => decay((bt - h) * BP, 8)));
      const fullP = sat((bt - EV.armorHits[3]) / 0.45);
      mcArmorBar(ctx, 1920 - 72, 956, filled, { alpha: barA, flashP: armorPulse, fullP, t });

      // 末尾 5.30..5.98 拍：高燃斜向青白剑气弧斩劈开屏幕切向 S3 夕阳天际！
      if (lb >= 5.28) {
        const sp = sat((lb - 5.28) / 0.62);
        const slA = Math.sin(Math.min(1, sp * 1.15) * Math.PI);
        if (slA > 0.01) {
          ctx.save();
          ctx.globalAlpha = slA * 0.96;
          ctx.translate(960, 540);
          ctx.rotate(-0.46);
          const len = lerp(320, 2400, expoOut(sat(sp * 1.6)));
          const thick = lerp(38, 6, sp);
          const sg = ctx.createLinearGradient(-len / 2, 0, len / 2, 0);
          sg.addColorStop(0, 'rgba(96, 230, 255, 0)');
          sg.addColorStop(0.25, '#66e0ff');
          sg.addColorStop(0.5, '#ffffff');
          sg.addColorStop(0.75, '#66e0ff');
          sg.addColorStop(1, 'rgba(96, 230, 255, 0)');
          ctx.shadowColor = '#60e6ff';
          ctx.shadowBlur = 42;
          ctx.fillStyle = sg;
          ctx.beginPath();
          ctx.ellipse(0, 0, len / 2, thick, 0, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  },
};
