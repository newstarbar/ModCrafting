// S3 MULTI-VERSION REALMS（44–56 拍，22.0–28.0s，Drop #2 前半）：
// v16 升级：
//   1. PMREM 黄金黄昏反射 + 斜射夕阳体积光束 + 真实蓬松树林远景岛 + 末地水晶连接信标紫色光束！
//   2. 彻底告别居中遮挡第 1 岛：左上角无框电影大标题「3 大加载器 × 10 代 MC」+ 底部三段式加载器进度条随无人机飞掠实时点亮（Fabric → NeoForge → Forge），
//      最后三岛同框时全亮汇聚出「30 套官方构建目标 · 一套源码全系适配」，手机与电脑端一眼秒懂！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, shake, hash1 } from '../gfx.js';
import { editorialLockup, loaderStrip, cinemaFrameTicks } from '../ui.js';
import { makeCinemaSky, makeEnvMap, makeCinemaLights, makeSunShafts, makeVoxelClouds, Dust } from '../world.js';
import { mcBlockMaterial } from '../textures.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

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
      const depth = Math.max(1, Math.round((1.05 - d) * 4.8 + hash1(x * 11 + z * 19 + seed) * 1.5));
      top.push([x, hill, z]);
      for (let dy = 1; dy <= depth; dy++) {
        (dy === 1 ? sub : rock).push([x, hill - dy, z]);
      }
    }
  }
  return { top, sub, rock };
}

function buildBeacon(colorHex, beamHeight = 68) {
  const g = new THREE.Group();
  const goldMat = mcBlockMaterial('gold_block', { roughness: 0.24, metalness: 0.68 });
  const bGeo = new THREE.BoxGeometry(1, 1, 1);
  for (let x = -1; x <= 1; x++) {
    for (let z = -1; z <= 1; z++) {
      const b = new THREE.Mesh(bGeo, goldMat);
      b.position.set(x, 0.5, z); b.castShadow = true; b.receiveShadow = true;
      g.add(b);
    }
  }
  const coreMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: colorHex, emissiveIntensity: 0.25, roughness: 0.15 });
  const core = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.92, 0.92),
    coreMat,
  );
  core.position.set(0, 1.46, 0);
  g.add(core);
  // 信标光束锚定于顶部基座 (y=1.6)，通过 scale.y 实现“从底座直冲云霄”的点燃爆射！
  const beamPivot = new THREE.Group();
  beamPivot.position.y = 1.6;
  const innerMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const outerMat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const beamIn = new THREE.Mesh(new THREE.BoxGeometry(0.48, beamHeight, 0.48), innerMat);
  beamIn.position.y = beamHeight / 2;
  const beamOut = new THREE.Mesh(new THREE.BoxGeometry(1.18, beamHeight, 1.18), outerMat);
  beamOut.position.y = beamHeight / 2;
  beamPivot.add(beamIn, beamOut);
  g.add(beamPivot);

  const ringMat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.16, 10, 48), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 1.9;
  ring.visible = false;
  g.add(ring);

  g.userData = { coreMat, beamPivot, beamIn, beamOut, innerMat, outerMat, ring, ringMat };
  return g;
}

function addDistantSkyIslands(scene, matTop, matRock, matLog, matLeaf) {
  const g = new THREE.BoxGeometry(2.2, 2.2, 2.2);
  const tops = [], rocks = [], logs = [], leaves = [];
  const specs = [
    [-56, -4, -36, 5, 4, 1],
    [-40, 12, -88, 6, 5, 2],
    [50,  -2, -26, 5, 4, 3],
    [62,  10, -82, 7, 5, 4],
    [-8,  16, -122, 8, 5, 5],
    [36,  18, -126, 7, 5, 6],
  ];
  for (const [cx, cy, cz, rx, rz, sd] of specs) {
    for (let x = -rx; x <= rx; x++) for (let z = -rz; z <= rz; z++) {
      const d = Math.hypot(x / rx, z / rz);
      if (d > 1.0) continue;
      const dep = Math.max(1, Math.round((1.05 - d) * 3.2));
      tops.push([cx + x * 2.2, cy, cz + z * 2.2]);
      for (let dy = 1; dy <= dep; dy++) rocks.push([cx + x * 2.2, cy - dy * 2.2, cz + z * 2.2]);
    }
    // 给每座远景黄昏浮空岛加上两棵蓬松双层冠松树，轮廓自然饱满
    for (const [ox, oz] of [[-2, 0], [2, -1]]) {
      const tx = cx + ox * 2.2, tz = cz + oz * 2.2;
      logs.push([tx, cy + 2.2, tz], [tx, cy + 4.4, tz]);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        leaves.push([tx + dx * 2.2, cy + 4.4, tz + dz * 2.2]);
        if (Math.abs(dx) + Math.abs(dz) <= 1) leaves.push([tx + dx * 2.2, cy + 6.6, tz + dz * 2.2]);
      }
      leaves.push([tx, cy + 8.8, tz]);
    }
  }
  const add = (arr, m) => {
    if (!arr.length) return;
    const im = new THREE.InstancedMesh(g, m, arr.length);
    arr.forEach(([x, y, z], i) => { _m.makeTranslation(x, y, z); im.setMatrixAt(i, _m); });
    scene.add(im);
  };
  add(tops, matTop);
  add(rocks, matRock);
  add(logs, matLog);
  add(leaves, matLeaf);
}

export const s3 = {
  id: 's3', from: 44, to: 56,
  init(env) {
    const scene = new THREE.Scene();
    const skyOpts = {
      zenith: '#142b68', mid: '#486cb0', horizon: '#f7b272', ground: '#343052',
      sunDir: [0.22, 0.24, -0.94],
      sunColor: '#fff4d4', haloColor: '#ffaa55', sunSize: 0.064, haloStrength: 0.90,
    };
    const sky = makeCinemaSky('sunset', skyOpts);
    scene.add(sky);
    scene.environment = makeEnvMap(env.renderer, 'sunset', skyOpts);
    scene.fog = new THREE.FogExp2('#9682a0', 0.0040);

    const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 1800);
    const clouds = makeVoxelClouds({
      count: 32, y: 28, spread: 260, zMin: -280, zMax: 50,
      color: '#fff4e6', emissive: '#ffbe82', emissiveIntensity: 0.30, opacity: 0.90, seed: 47,
    });
    scene.add(clouds);

    const sunShafts = makeSunShafts({ count: 5, color: '#ffcf88', opacity: 0.085, spread: 75, y: 22, z: -48, tilt: -0.25, seed: 88 });
    scene.add(sunShafts);

    const lights = makeCinemaLights('sunset', { shadow: true, shadowRange: 55 });
    lights.userData.hemi.intensity = 1.24;
    lights.userData.key.intensity = 3.10;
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
    const matPineLeaves = mcBlockMaterial('spruce_leaves');
    const matSnow = mcBlockMaterial('snow', { roughness: 0.68 });
    const matWater = mcBlockMaterial('water', { emissiveIntensity: 0.24, roughness: 0.14, metalness: 0.22, transparent: true, opacity: 0.86 });
    const matWarmWin = mcBlockMaterial('warm_window', { emissiveIntensity: 0.88 });
    const matLantern = mcBlockMaterial('lantern', { emissiveIntensity: 1.35 });
    const matNether = mcBlockMaterial('nether_brick');
    const matEnd = mcBlockMaterial('end_stone');
    const matObs = mcBlockMaterial('obsidian', { roughness: 0.36, metalness: 0.42 });
    const matMagma = mcBlockMaterial('magma', { emissiveIntensity: 1.18 });

    addDistantSkyIslands(scene, matGrass, matCobble, matOakLog, matPineLeaves);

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
    addInstancedBlocks(r2, pineLeaves, matPineLeaves, boxGeo);
    const crysMat = new THREE.MeshStandardMaterial({ color: '#7dd3fc', emissive: '#38bdf8', emissiveIntensity: 1.8, roughness: 0.16, metalness: 0.2 });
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
    const ecMat = new THREE.MeshStandardMaterial({ color: '#f5d0fe', emissive: '#d946ef', emissiveIntensity: 2.3, roughness: 0.14 });
    const crystalBeamMat = new THREE.MeshBasicMaterial({ color: '#e879f9', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const cBeamGeo = new THREE.CylinderGeometry(0.14, 0.14, 1, 6);
    const beaconTip = new THREE.Vector3(0, 10.5, 0);
    for (const [cx, cy, cz] of [[-6, 13.0, -4], [6, 15.0, -4]]) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(1.3, 0), ecMat);
      m.position.set(cx, cy, cz);
      r3.add(m);
      endCrystals.push(m);
      // 末地水晶向中央 Forge 信标汇聚的紫色能量束！
      const orig = new THREE.Vector3(cx, cy, cz);
      const dir = beaconTip.clone().sub(orig);
      const bm = new THREE.Mesh(cBeamGeo, crystalBeamMat);
      bm.position.copy(orig.clone().add(beaconTip).multiplyScalar(0.5));
      bm.scale.set(1, dir.length(), 1);
      bm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      r3.add(bm);
    }
    const beacon3 = buildBeacon('#ff9d3b');
    beacon3.position.set(0, 8.6, 0);
    r3.add(beacon3);
    r3.position.set(22, 6.0, -72);
    scene.add(r3);

    // 动态逐块铺设的木质悬索桥（随无人机推进实时在前方逐块弹落搭通！）
    const makeBridgeCoords = (p0, p1, steps) => {
      const arr = [];
      for (let i = 0; i <= steps; i++) {
        const f = i / steps;
        const bx = lerp(p0[0], p1[0], f);
        const by = lerp(p0[1], p1[1], f) - Math.sin(f * Math.PI) * 1.4;
        const bz = lerp(p0[2], p1[2], f);
        arr.push([Math.round(bx), Math.round(by), Math.round(bz), f]);
        arr.push([Math.round(bx) + 1, Math.round(by), Math.round(bz), f]);
      }
      return arr;
    };
    const bridge1Coords = makeBridgeCoords([-10, 0.5, -13], [-1, 3.2, -31], 24);
    const bridge2Coords = makeBridgeCoords([9, 3.5, -45], [16, 6.2, -64], 24);
    const makeDynBridge = (coords) => {
      const im = new THREE.InstancedMesh(boxGeo, matOakPlank, coords.length);
      im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      scene.add(im);
      return { im, coords };
    };
    const dynBridges = [
      { ...makeDynBridge(bridge1Coords), fromBt: 45.2, dur: 2.55 },
      { ...makeDynBridge(bridge2Coords), fromBt: 48.6, dur: 2.50 },
    ];

    const dust = new Dust(180, { px: 220, max: 6.5, seed: 63 });
    scene.add(dust.points);

    scene.userData = { cam, clouds, sunShafts, r1, r2, r3, beacons: [beacon1, beacon2, beacon3], endCrystals, crystalBeamMat, dynBridges, dust };
    env.s3 = scene;
  },

  frame(t, u, env) {
    const { cam, clouds, sunShafts, beacons, endCrystals, crystalBeamMat, dynBridges, dust } = env.s3.userData;
    env.scene = env.s3; env.camera = cam;
    const bt = u / BP + 44;

    const pFly = sat((bt - 44.3) / 11.1);

    // 1. 动态悬索桥在镜头前方逐块落木搭通（绝非死板静态桥！）
    for (const br of dynBridges) {
      const prog = sat((bt - br.fromBt) / br.dur);
      for (let i = 0; i < br.coords.length; i++) {
        const [x, y, z, f] = br.coords[i];
        const p = sat((prog - f * 0.92) / 0.14);
        if (p <= 0.001) {
          _p.set(x, y - 50, z);
          _s.setScalar(0.0001);
        } else {
          const e = backOut(p, 1.7);
          _p.set(x, y + (1 - e) * 3.8, z);
          _s.setScalar(lerp(0.3, 1.0, e));
        }
        _m.compose(_p, _q.identity(), _s);
        br.im.setMatrixAt(i, _m);
      }
      br.im.instanceMatrix.needsUpdate = true;
    }

    // 2. 三座信标随航拍抵达依次轰然点燃冲天 + 水平光环爆发！
    const igniteBts = [44.45, 47.85, 51.15];
    beacons.forEach((bc, i) => {
      const age = (bt - igniteBts[i]) * BP;
      const onP = sat(age / 0.34);
      const ignited = age >= 0;
      bc.userData.coreMat.emissiveIntensity = ignited ? (2.4 + decay(age, 5) * 4.5) : 0.25;
      bc.userData.beamPivot.scale.set(
        ignited ? lerp(1.5, 1.0, eout(onP, 2)) : 0.001,
        ignited ? Math.max(0.001, eout(onP, 2.2)) : 0.001,
        ignited ? lerp(1.5, 1.0, eout(onP, 2)) : 0.001,
      );
      bc.userData.beamIn.rotation.y = t * 1.8;
      bc.userData.beamOut.rotation.y = -t * 1.1;
      bc.userData.innerMat.opacity = ignited ? 0.92 * onP : 0;
      bc.userData.outerMat.opacity = ignited ? (0.48 + Math.sin(t * 5 + i) * 0.08 + decay(age, 4) * 0.35) * onP : 0;

      const rp = sat(age / 0.72);
      bc.userData.ring.visible = ignited && rp < 0.99;
      if (bc.userData.ring.visible) {
        bc.userData.ring.scale.setScalar(lerp(1.0, 10.5, eout(rp, 2.1)));
        bc.userData.ringMat.opacity = (1 - rp) * 0.92;
      }
    });

    // Forge 岛末地水晶光链随第 3 座信标同步拉亮！
    const cChainP = sat((bt - igniteBts[2]) / 0.42);
    crystalBeamMat.opacity = cChainP * (0.52 + Math.sin(t * 7) * 0.10);

    endCrystals.forEach((c, i) => {
      c.rotation.set(t * 1.6 + i, t * 2.2, 0);
      c.position.y = (i === 0 ? 13.0 : 15.0) + Math.sin(t * 3 + i) * 0.45;
    });

    const pts = [
      { pos: [-28, 10.6, 17],  look: [-15, 2.8, -6]  },
      { pos: [-11, 10.4, -14], look: [3, 5.2, -38]   },
      { pos: [14, 13.6, -47],  look: [22, 9.0, -72]  },
      { pos: [28, 24.5, 17],   look: [2, 4.8, -38]   },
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

    sunShafts.userData.update(t);
    clouds.userData.update(t);
    dust.update((i, aa, bb, cc, dd, col) => {
      const ang = aa * TAU + t * 0.05, r = 18 + cc * 55;
      col.set(aa > 0.5 ? '#ffd25a' : '#7cc4ff');
      const tw = 0.32 + 0.65 * hash1(i + Math.floor(t * 6));
      return [cam.position.x + Math.cos(ang) * r, 4 + dd * 24, cam.position.z - 18 + Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.48 + bb * 0.72];
    });
  },

  fx(t, u) {
    const bt = u / BP + 44;
    const outDark = ein(sat((bt - 55.3) / 0.7), 2);
    return {
      mb: 3,
      ca: 0.16,
      zoom: 0,
      flash: decay((bt - 44) * BP, 10) * 0.14,
      vig: 0.18,
      exposure: 1.07 - outDark * 0.38,
      sat: 1.12,
      warmth: 0.54,
      bloom: 0.30,
      streak: 0.16,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 44;
    cinemaFrameTicks(ctx, 0.22, '#fff4e0');

    // 1. 左上角无框电影标题（绝不挡住第一座生态岛，全程清晰锚定主题！）
    editorialLockup(ctx, bt, {
      from: EV.s3TitleFrom,
      to: EV.s3TitleTo,
      title: '3 大加载器 × 10 代 MC',
      subtitle: '一套源码跨版本适配 · 全系生态一网打尽',
      accent: PAL.gold,
      position: 'top-left',
      titleSize: 64,
      subSize: 30,
    });

    // 2. 底部三加载器实时高亮进度条（随航拍依次点亮 Fabric → NeoForge → Forge，三岛全景齐亮并定标 30 套目标！）
    const activeIdx = bt < 48.2 ? 0 : bt < 51.4 ? 1 : 2;
    const allLit = bt >= EV.s3OutroFrom;
    const stripA = Math.min(expoOut(sat((bt - 44.35) / 0.35)), sat((EV.s3TitleTo - bt) / 0.28));
    const summaryText = allLit ? '30 套官方构建目标 · 一套源码全系适配' : '';
    loaderStrip(ctx, activeIdx, allLit, stripA, { y: 980, summaryText });
  },
};
