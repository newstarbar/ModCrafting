// S3 MULTI-VERSION REALMS（44–56 拍，22.0–28.0s，Drop #2 前半）：
// v15 升级：
//   1. 新增 6 座远景黄金黄昏浮空岛轮廓，消除天空边缘空洞感！
//   2. 连续「居中 1 行破题 (3 大加载器 × 10 代 MC) → 丝滑归位左上角」+ 右上角随无人机掠过三岛实时高亮当前加载器与版本段 + 底部通透定标胶囊（绝不黑屏遮挡三岛全景！）

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, lerp, smooth, ein, expoOut, backOut, decay, TAU, PAL, shake, hash1 } from '../gfx.js';
import { kineticAnchor, cornerPill, bigBadge } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeVoxelClouds, Dust } from '../world.js';
import { mcBlockMaterial } from '../textures.js';

const _m = new THREE.Matrix4();

function addInstancedBlocks(parent, coords, mat, geo) {
  if (!coords.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, coords.length);
  coords.forEach(([x, y, z], i) => {
    _m.makeTranslation(x, y, z);
    im.setMatrixAt(i, _m);
  });
  im.castShadow = true;
  im.receiveShadow = true;
  parent.add(im);
  return im;
}

function buildIslandBase(topKind, subKind, rockKind, rx, rz, seed) {
  const top = [], sub = [], rock = [];
  for (let x = -rx; x <= rx; x++) {
    for (let z = -rz; z <= rz; z++) {
      const d = Math.hypot(x / rx, z / rz);
      if (d > 1.0 + (hash1(x * 7.1 + z * 13.3 + seed) - 0.5) * 0.22) continue;
      const hill = d < 0.65 && hash1(x * 3.1 + z * 5.7 + seed) > 0.58 ? 1 : 0;
      const depth = Math.max(1, Math.round((1.05 - d) * 4.5 + hash1(x * 11 + z * 19 + seed) * 1.4));
      top.push([x, hill, z]);
      for (let dy = 1; dy <= depth; dy++) {
        (dy === 1 ? sub : rock).push([x, hill - dy, z]);
      }
    }
  }
  return { top, sub, rock };
}

function buildBeacon(colorHex, beamHeight = 65) {
  const g = new THREE.Group();
  const goldMat = mcBlockMaterial('gold_block', { roughness: 0.28, metalness: 0.55 });
  const bGeo = new THREE.BoxGeometry(1, 1, 1);
  for (let x = -1; x <= 1; x++) {
    for (let z = -1; z <= 1; z++) {
      const b = new THREE.Mesh(bGeo, goldMat);
      b.position.set(x, 0.5, z); b.castShadow = true; b.receiveShadow = true;
      g.add(b);
    }
  }
  const core = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.92, 0.92),
    new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: colorHex, emissiveIntensity: 2.2, roughness: 0.15 }),
  );
  core.position.set(0, 1.46, 0);
  g.add(core);
  const innerMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const outerMat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const beamIn = new THREE.Mesh(new THREE.BoxGeometry(0.45, beamHeight, 0.45), innerMat);
  beamIn.position.y = 1.6 + beamHeight / 2;
  const beamOut = new THREE.Mesh(new THREE.BoxGeometry(1.05, beamHeight, 1.05), outerMat);
  beamOut.position.y = 1.6 + beamHeight / 2;
  g.add(beamIn, beamOut);
  g.userData = { beamIn, beamOut, innerMat, outerMat };
  return g;
}

function addDistantSkyIslands(scene, matTop, matRock) {
  const g = new THREE.BoxGeometry(2.2, 2.2, 2.2);
  const tops = [], rocks = [];
  const specs = [
    [-54, -4, -36, 5, 4, 1],
    [-38, 12, -88, 6, 5, 2],
    [48,  -2, -26, 5, 4, 3],
    [60,  10, -82, 7, 5, 4],
    [-8,  16, -120, 8, 5, 5],
    [34,  18, -124, 7, 5, 6],
  ];
  for (const [cx, cy, cz, rx, rz, sd] of specs) {
    for (let x = -rx; x <= rx; x++) for (let z = -rz; z <= rz; z++) {
      const d = Math.hypot(x / rx, z / rz);
      if (d > 1.0) continue;
      const dep = Math.max(1, Math.round((1.05 - d) * 3.0));
      tops.push([cx + x * 2.2, cy, cz + z * 2.2]);
      for (let dy = 1; dy <= dep; dy++) rocks.push([cx + x * 2.2, cy - dy * 2.2, cz + z * 2.2]);
    }
  }
  const add = (arr, m) => {
    const im = new THREE.InstancedMesh(g, m, arr.length);
    arr.forEach(([x, y, z], i) => { _m.makeTranslation(x, y, z); im.setMatrixAt(i, _m); });
    scene.add(im);
  };
  add(tops, matTop);
  add(rocks, matRock);
}

export const s3 = {
  id: 's3', from: 44, to: 56,
  init(env) {
    const scene = new THREE.Scene();
    const sky = makeCinemaSky('sunset', {
      zenith: '#1b3b7a', mid: '#4e79b8', horizon: '#f7ba7c', ground: '#3e3d5c',
      sunDir: [0.22, 0.24, -0.94],
      sunColor: '#fff4d4', haloColor: '#ffae5c', sunSize: 0.062, haloStrength: 0.85,
    });
    scene.add(sky);
    scene.fog = new THREE.FogExp2('#9d8ea8', 0.0042);

    const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 1800);
    const clouds = makeVoxelClouds({
      count: 30, y: 28, spread: 260, zMin: -280, zMax: 50,
      color: '#fff4e6', emissive: '#ffbe82', emissiveIntensity: 0.28, opacity: 0.90, seed: 47,
    });
    scene.add(clouds);

    const lights = makeCinemaLights('forge', { shadow: true, shadowRange: 55 });
    lights.userData.hemi.intensity = 1.28;
    lights.userData.key.intensity = 3.05;
    lights.userData.key.position.set(28, 38, 22);
    scene.add(lights);

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const matGrass = mcBlockMaterial('grass');
    const matDirt = mcBlockMaterial('dirt');
    const matCobble = mcBlockMaterial('cobble');
    const matStone = mcBlockMaterial('stone_brick');
    const matSlate = mcBlockMaterial('deepslate_brick');
    const matOakLog = mcBlockMaterial('oak_log');
    const matOakPlank = mcBlockMaterial('oak_planks');
    const matSpruce = mcBlockMaterial('spruce_planks');
    const matRoof = mcBlockMaterial('terracotta_roof');
    const matLeaves = mcBlockMaterial('leaves');
    const matSnow = mcBlockMaterial('snow', { roughness: 0.72 });
    const matWater = mcBlockMaterial('water', { emissiveIntensity: 0.22, roughness: 0.16, transparent: true, opacity: 0.86 });
    const matWarmWin = mcBlockMaterial('warm_window', { emissiveIntensity: 0.75 });
    const matLantern = mcBlockMaterial('lantern', { emissiveIntensity: 1.2 });
    const matNether = mcBlockMaterial('nether_brick');
    const matEnd = mcBlockMaterial('end_stone');
    const matObs = mcBlockMaterial('obsidian', { roughness: 0.48, metalness: 0.2 });
    const matMagma = mcBlockMaterial('magma', { emissiveIntensity: 1.05 });

    // 远景黄昏浮空岛轮廓，增加世界层次
    addDistantSkyIslands(scene, matGrass, matCobble);

    // ═══════════ REALM 1：阳光橡木溪谷村落岛（Fabric） ═══════════
    const r1 = new THREE.Group();
    const b1 = buildIslandBase('grass', 'dirt', 'cobble', 9, 8, 11);
    addInstancedBlocks(r1, b1.top, matGrass, boxGeo);
    addInstancedBlocks(r1, b1.sub, matDirt, boxGeo);
    addInstancedBlocks(r1, b1.rock, matCobble, boxGeo);
    const hutPlanks = [], hutLogs = [], hutRoof = [], hutWin = [];
    for (let x = -5; x <= -1; x++) {
      for (let z = -4; z <= 0; z++) {
        const edge = x === -5 || x === -1 || z === -4 || z === 0;
        if (!edge) continue;
        for (let y = 1; y <= 3; y++) {
          if (z === 0 && x === -3 && y <= 2) continue;
          if ((x === -5 || x === -1) && (z === -4 || z === 0)) hutLogs.push([x, y, z]);
          else if (y === 2 && ((z === 0 && (x === -4 || x === -2)) || (x === -1 && z === -2))) hutWin.push([x, y, z]);
          else hutPlanks.push([x, y, z]);
        }
      }
    }
    for (let l = 0; l <= 2; l++) {
      for (let x = -6; x <= 0; x++) hutRoof.push([x, 4 + l, -4 + l], [x, 4 + l, 0 - l]);
    }
    addInstancedBlocks(r1, hutPlanks, matOakPlank, boxGeo);
    addInstancedBlocks(r1, hutLogs, matOakLog, boxGeo);
    addInstancedBlocks(r1, hutRoof, matRoof, boxGeo);
    addInstancedBlocks(r1, hutWin, matWarmWin, boxGeo);
    const t1Logs = [], t1Leaves = [];
    for (const [tx, tz, th] of [[4, -4, 4], [-6, 4, 3], [5, 3, 4]]) {
      for (let y = 1; y <= th; y++) t1Logs.push([tx, y, tz]);
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
        t1Leaves.push([tx + dx, th + 1, tz + dz]);
        if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) t1Leaves.push([tx + dx, th + 2, tz + dz]);
      }
    }
    addInstancedBlocks(r1, t1Logs, matOakLog, boxGeo);
    addInstancedBlocks(r1, t1Leaves, matLeaves, boxGeo);
    const fall1 = [];
    for (let z = 2; z <= 8; z++) fall1.push([1, 0.8, z], [2, 0.8, z]);
    for (let y = 0; y >= -12; y--) fall1.push([1, y, 8], [2, y, 8]);
    addInstancedBlocks(r1, fall1, matWater, boxGeo);
    const beacon1 = buildBeacon('#ffd25a');
    beacon1.position.set(3.5, 1.0, -0.5);
    r1.add(beacon1);
    r1.position.set(-16, 0, -6);
    scene.add(r1);

    // ═══════════ REALM 2：雪山松林与星辉堡垒岛（NeoForge） ═══════════
    const r2 = new THREE.Group();
    const b2 = buildIslandBase('snow', 'stone_brick', 'deepslate_brick', 9, 8, 29);
    addInstancedBlocks(r2, b2.top, matSnow, boxGeo);
    addInstancedBlocks(r2, b2.sub, matStone, boxGeo);
    addInstancedBlocks(r2, b2.rock, matSlate, boxGeo);
    const keepBlocks = [], keepLanterns = [];
    for (let y = 1; y <= 7; y++) {
      for (let x = -3; x <= 3; x++) {
        for (let z = -3; z <= 3; z++) {
          const edge = Math.abs(x) === 3 || Math.abs(z) === 3;
          if (!edge) continue;
          if (y === 7 && (x + z) % 2 !== 0) continue;
          if (z === 3 && Math.abs(x) <= 1 && y <= 3) continue;
          keepBlocks.push([x, y, z]);
        }
      }
    }
    keepLanterns.push([-2, 3, 4], [2, 3, 4], [-3, 8, -3], [3, 8, -3], [-3, 8, 3], [3, 8, 3]);
    addInstancedBlocks(r2, keepBlocks, matSlate, boxGeo);
    addInstancedBlocks(r2, keepLanterns, matLantern, boxGeo);
    const pineLogs = [], pineLeaves = [];
    for (const [tx, tz] of [[-6, -3], [6, -2], [-5, 4], [6, 4]]) {
      for (let y = 1; y <= 5; y++) pineLogs.push([tx, y, tz]);
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        if (Math.abs(dx) + Math.abs(dz) <= 2) pineLeaves.push([tx + dx, 3, tz + dz]);
        if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) pineLeaves.push([tx + dx, 5, tz + dz]);
      }
      pineLeaves.push([tx, 6, tz]);
    }
    addInstancedBlocks(r2, pineLogs, matSpruce, boxGeo);
    addInstancedBlocks(r2, pineLeaves, matLeaves, boxGeo);
    const crysMat = new THREE.MeshStandardMaterial({ color: '#7dd3fc', emissive: '#38bdf8', emissiveIntensity: 1.5, roughness: 0.2 });
    for (const [cx, cz, s] of [[-5, 1, 1.4], [5, 1, 1.2], [0, 5, 1.1]]) {
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.9 * s, 0), crysMat);
      c.scale.set(0.65, 1.85, 0.65);
      c.position.set(cx, 1.8 * s, cz);
      r2.add(c);
    }
    const beacon2 = buildBeacon('#60d6ff');
    beacon2.position.set(0, 7.0, 0);
    r2.add(beacon2);
    r2.position.set(4, 3.2, -38);
    scene.add(r2);

    // ═══════════ REALM 3：下界要塞与末地尖塔岛（Forge） ═══════════
    const r3 = new THREE.Group();
    const b3 = buildIslandBase('end_stone', 'nether_brick', 'obsidian', 10, 9, 43);
    addInstancedBlocks(r3, b3.top, matEnd, boxGeo);
    addInstancedBlocks(r3, b3.sub, matNether, boxGeo);
    addInstancedBlocks(r3, b3.rock, matObs, boxGeo);
    const nfBlocks = [], magmaBlocks = [];
    for (let y = 1; y <= 6; y++) {
      for (const sx of [-4, -3, 3, 4]) for (let z = -1; z <= 1; z++) nfBlocks.push([sx, y, z]);
    }
    for (let x = -4; x <= 4; x++) for (let z = -1; z <= 1; z++) nfBlocks.push([x, 7, z], [x, 8, z]);
    for (let z = 1; z <= 9; z++) magmaBlocks.push([0, 0.7, z], [-1, 0.7, z]);
    for (let y = 0; y >= -12; y--) magmaBlocks.push([0, y, 9], [-1, y, 9]);
    addInstancedBlocks(r3, nfBlocks, matNether, boxGeo);
    addInstancedBlocks(r3, magmaBlocks, matMagma, boxGeo);
    const obsSpire = [];
    for (const [sx, sz, h] of [[-6, -4, 11], [6, -4, 13]]) {
      for (let y = 1; y <= h; y++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        if (Math.abs(dx) === 1 && Math.abs(dz) === 1 && y > 3) continue;
        obsSpire.push([sx + dx, y, sz + dz]);
      }
    }
    addInstancedBlocks(r3, obsSpire, matObs, boxGeo);
    const endCrystals = [];
    const ecMat = new THREE.MeshStandardMaterial({ color: '#f5d0fe', emissive: '#d946ef', emissiveIntensity: 2.0, roughness: 0.15 });
    for (const [cx, cy, cz] of [[-6, 13.0, -4], [6, 15.0, -4]]) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(1.25, 0), ecMat);
      m.position.set(cx, cy, cz);
      r3.add(m);
      endCrystals.push(m);
    }
    const beacon3 = buildBeacon('#ff9d3b');
    beacon3.position.set(0, 8.6, 0);
    r3.add(beacon3);
    r3.position.set(22, 6.0, -72);
    scene.add(r3);

    const bridgeBlocks = [];
    const addBridge = (p0, p1, steps) => {
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        const bx = lerp(p0[0], p1[0], f);
        const by = lerp(p0[1], p1[1], f) - Math.sin(f * Math.PI) * 1.4;
        const bz = lerp(p0[2], p1[2], f);
        bridgeBlocks.push([Math.round(bx), Math.round(by), Math.round(bz)]);
        bridgeBlocks.push([Math.round(bx) + 1, Math.round(by), Math.round(bz)]);
      }
    };
    addBridge([-10, 0.5, -13], [-1, 3.2, -31], 24);
    addBridge([9, 3.5, -45], [16, 6.2, -64], 24);
    addInstancedBlocks(scene, bridgeBlocks, matOakPlank, boxGeo);

    const dust = new Dust(160, { px: 210, max: 6, seed: 63 });
    scene.add(dust.points);

    scene.userData = { cam, clouds, r1, r2, r3, beacons: [beacon1, beacon2, beacon3], endCrystals, dust };
    env.s3 = scene;
  },

  frame(t, u, env) {
    const { cam, clouds, beacons, endCrystals, dust } = env.s3.userData;
    env.scene = env.s3; env.camera = cam;
    const bt = u / BP + 44;

    // 无人机全程保持顺滑飞行（绝不冻帧！）
    const pFly = sat((bt - 44.8) / 10.6);

    endCrystals.forEach((c, i) => {
      c.rotation.set(t * 1.6 + i, t * 2.2, 0);
      c.position.y += Math.sin(t * 3 + i) * 0.008;
    });
    beacons.forEach((bc, i) => {
      const active = bt >= 45.2 + i * 3.0;
      bc.userData.beamIn.rotation.y = t * 1.8;
      bc.userData.beamOut.rotation.y = -t * 1.1;
      bc.userData.outerMat.opacity = active ? 0.44 + Math.sin(t * 5 + i) * 0.08 : 0.20;
    });

    const pts = [
      { pos: [-28, 11.0, 18],  look: [-15, 2.8, -6]  },
      { pos: [-11, 10.5, -14], look: [3, 5.2, -38]   },
      { pos: [14, 13.5, -47],  look: [22, 9.0, -72]  },
      { pos: [28, 24.0, 16],   look: [2, 4.5, -38]   },
    ];
    const segF = pFly * 3;
    const idx = Math.min(2, Math.floor(segF));
    const f = smooth(segF - idx);
    const a = pts[idx], b = pts[idx + 1];
    const arcLift = Math.sin(f * Math.PI) * 2.2;
    cam.position.set(
      lerp(a.pos[0], b.pos[0], f) + shake(t, 11) * 0.06,
      lerp(a.pos[1], b.pos[1], f) + arcLift + shake(t, 12) * 0.06,
      lerp(a.pos[2], b.pos[2], f),
    );
    cam.fov = lerp(42, 46, sat((bt - 52.5) / 3));
    cam.lookAt(
      lerp(a.look[0], b.look[0], f),
      lerp(a.look[1], b.look[1], f),
      lerp(a.look[2], b.look[2], f),
    );
    cam.updateProjectionMatrix();

    clouds.userData.update(t);
    dust.update((i, aa, bb, cc, dd, col) => {
      const ang = aa * TAU + t * 0.05, r = 18 + cc * 55;
      col.set(aa > 0.5 ? '#ffd25a' : '#7cc4ff');
      const tw = 0.3 + 0.6 * hash1(i + Math.floor(t * 6));
      return [cam.position.x + Math.cos(ang) * r, 4 + dd * 24, cam.position.z - 18 + Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.45 + bb * 0.7];
    });
  },

  fx(t, u) {
    const bt = u / BP + 44;
    const outDark = ein(sat((bt - 55.3) / 0.7), 2);
    return {
      mb: 3,
      ca: 0.18,
      zoom: 0,
      flash: decay((bt - 44) * BP, 10) * 0.14,
      vig: 0.18,
      exposure: 1.07 - outDark * 0.36,
      sat: 1.15,
      warmth: 0.68,
      bloom: 0.28,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 44;

    // 随无人机航拍实时更新右上角当前生态岛对应的加载器与版本区间！
    const realm = bt < 48.6
      ? { tag: 'Fabric · MC 1.20.1 — 1.21.4', col: PAL.gold }
      : bt < 51.8
        ? { tag: 'NeoForge · MC 1.21.5 — 1.21.11', col: '#7dd3fc' }
        : { tag: 'Forge · MC 26.1 — 26.3', col: '#ffaa5e' };

    // 1. 居中 1 行破题 (44.0..45.4拍) → 丝滑归位左上角，全程伴随右上角加载器版本实时标签！
    kineticAnchor(ctx, bt, {
      from: EV.s3TitleFrom,
      dockAt: EV.s3TitleDock,
      dockDur: 0.56,
      to: EV.s3TitleTo,
      title: '3 大加载器 × 10 代 MC',
      accent: PAL.gold,
      cornerTag: realm.tag,
      cornerColor: realm.col,
      dim: 0.34,
      baseSize: 104,
      dockScale: 0.46,
    });

    // 2. 全景三岛同框时（53.6–55.8 拍），下方通透浮现金色定标徽章，完全不遮挡上方三座生态岛！
    if (bt >= EV.s3OutroFrom && bt <= EV.s3TitleTo) {
      const p = sat((bt - EV.s3OutroFrom) / 0.35);
      const out = sat((EV.s3TitleTo - bt) / 0.28);
      bigBadge(ctx, 960, 946 + (1 - expoOut(p)) * 28, '30 套官方构建目标 · 一套源码全系适配', {
        size: 48, padX: 46, h: 90, borderColor: PAL.gold,
        fillColor: 'rgba(8, 14, 28, 0.86)', textColor: PAL.gold,
        alpha: Math.min(sat(p * 2.5), out), scale: backOut(p, 1.4), radius: 22,
      });
    }
  },
};
