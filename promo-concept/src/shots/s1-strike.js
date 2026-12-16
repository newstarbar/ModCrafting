// S1 STRIKE & WORLD（4–20 拍，2.0–10.0s）：
// v16.2 方案二 MC 玩家 DNA 暴击版（前 5s 喜剧钩子 + 10s 零冷场留存）：
//   1. 2.0–3.0s：第一人称真像素皮肤史蒂夫穿云俯冲 → 3.0s 顿帧首砸 + 36 枚 3D 泥石碎块爆飞弹射！
//   2. 3.5s / 4.0s / 4.5s（踩 120 BPM 三连鼓点）：风弹重锤开启 MC 紫光附魔流光，锤头 Q 弹果冻三连暴涨至 4.5× 巨无霸！
//      - 伴随正宗 MC 紫框附魔浮窗：✦ 风爆 III → ✦ 风爆 X → ✦ 风爆 255（致密 V · 数值溢出!）
//      - 史蒂夫切 'shocked' 惊恐瞪眼抬头仰望 + 空中双脚慌张乱蹬 + 最高点 0.38s 经典卡通滞空颤抖悬停！
//      - 摄像机被巨锤“吓得”连续急退拉广角，4.5s 音爆气浪震飞高空云块！
//   3. 6.0s 核爆暴扣：三层青金紫冲击波 + MC 暴击星花 + 99999! 像素暴击闪现 → 巨锤弹性缩回帅气尺寸，绽放森林花海与悦灵精灵 → 7.15s 宣言 → 9.1s 俯冲切入 S2！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, rgba, shake, hash1 } from '../gfx.js';
import { sleekTag, cinemaBanner, cinemaFrameTicks, rr, text, measure } from '../ui.js';
import { makeCinemaSky, makeEnvMap, makeCinemaLights, makeSunShafts, makeVoxelClouds, VoxelSparks, DebrisBurst, Dust, WarpLines, project } from '../world.js';
import { buildWindMace } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';
import { Island } from '../island.js';
import { createSteveRig } from '../assets3d/steve.ts';
import { createAllayRig } from '../assets3d/allay.ts';

const V0_FALL1 = 6.0;
const G_FALL1 = 24.0;
const H_PEAK = 11.4;
const SWELL_BEATS = [7.0, 8.0, 9.0];
const _m = new THREE.Matrix4();
const _vHead = new THREE.Vector3();

// MC 暴击星花预设种子（6.0s 砸地瞬间炸裂！）
const CRIT_STARS = Array.from({ length: 18 }, (_, i) => ({
  ang: (i / 18) * TAU + hash1(i * 3.7) * 0.25,
  dist: 150 + hash1(i * 7.1) * 340,
  size: 16 + hash1(i * 11.3) * 20,
  rot: hash1(i * 5.9) * TAU,
  gold: i % 3 !== 0,
}));

/** 史诗多生态远景天空群岛（大小错落、厚实悬崖锥底、真正蓬松多树冠橡树/云杉、发光暖屋与瀑布水雾） */
function addEpicArchipelago(scene) {
  const boxGeo = new THREE.BoxGeometry(2.0, 2.0, 2.0);
  const grass = [], dirt = [], stone = [], log = [], leaf = [], pineLeaf = [], water = [], mist = [], plank = [], roof = [], glow = [];

  const specs = [
    { x: -50, y: -4,  z: -30, rx: 7, rz: 6, trees: [[-2, -1, 'oak'], [3, 1, 'pine']], fall: true,  hut: true,  seed: 11 },
    { x:  52, y: -2,  z: -26, rx: 8, rz: 6, trees: [[-3, 0, 'pine'], [2, -2, 'oak'], [3, 2, 'oak']], fall: true, hut: false, seed: 23 },
    { x: -44, y:  9,  z: -74, rx: 9, rz: 7, trees: [[-3, -1, 'oak'], [1, 1, 'pine'], [4, -2, 'pine']], fall: true, hut: false, seed: 37 },
    { x:  44, y: 12,  z: -78, rx: 8, rz: 7, trees: [[-2, 1, 'pine'], [2, -1, 'oak']], fall: true, hut: true,  seed: 41 },
    { x: -68, y: -7,  z:  12, rx: 6, rz: 5, trees: [[0, 0, 'oak'], [2, -1, 'pine']], fall: false, hut: false, seed: 53 },
    { x:  66, y: -5,  z:  16, rx: 6, rz: 5, trees: [[-1, 0, 'pine'], [2, 1, 'oak']], fall: false, hut: false, seed: 67 },
    { x:  -2, y: 15,  z: -104, rx: 12, rz: 8, trees: [[-5, 0, 'pine'], [-1, -2, 'oak'], [3, 1, 'oak'], [6, -1, 'pine']], fall: true, hut: false, seed: 79 },
  ];

  for (const sp of specs) {
    for (let ix = -sp.rx; ix <= sp.rx; ix++) {
      for (let iz = -sp.rz; iz <= sp.rz; iz++) {
        const ang = Math.atan2(iz, ix);
        const jitter = 1.0 + 0.16 * Math.sin(ang * 3 + sp.seed) + 0.10 * Math.cos(ang * 5 + sp.seed * 2);
        const d = Math.hypot(ix / sp.rx, iz / sp.rz) / jitter;
        if (d > 1.0) continue;
        const mound = d < 0.52 ? Math.round((0.52 - d) * 3.0 + hash1(ix * 7 + iz * 3 + sp.seed) * 0.6) : 0;
        const dep = Math.max(1, Math.round(Math.pow(1.06 - d, 1.35) * 6.0 + hash1(ix * 5 + iz * 13 + sp.seed) * 1.6));
        const wx = sp.x + ix * 2, wy = sp.y + mound * 2, wz = sp.z + iz * 2;
        grass.push([wx, wy, wz]);
        for (let dy = 1; dy <= dep; dy++) {
          (dy <= 1 ? dirt : stone).push([wx, wy - dy * 2, wz]);
        }
      }
    }

    for (const [ox, oz, kind] of sp.trees) {
      const tx = sp.x + ox * 2, tz = sp.z + oz * 2;
      const baseH = Math.hypot(ox / sp.rx, oz / sp.rz) < 0.48 ? 2 : 0;
      const by = sp.y + baseH;
      if (kind === 'oak') {
        for (let ty = 1; ty <= 3; ty++) log.push([tx, by + ty * 2, tz]);
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
          if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
          leaf.push([tx + dx * 2, by + 6, tz + dz * 2]);
          leaf.push([tx + dx * 2, by + 8, tz + dz * 2]);
        }
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          leaf.push([tx + dx * 2, by + 10, tz + dz * 2]);
        }
      } else {
        for (let ty = 1; ty <= 4; ty++) log.push([tx, by + ty * 2, tz]);
        for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
          if (Math.abs(dx) + Math.abs(dz) <= 2) pineLeaf.push([tx + dx * 2, by + 6, tz + dz * 2]);
        }
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          pineLeaf.push([tx + dx * 2, by + 8, tz + dz * 2]);
          if (Math.abs(dx) + Math.abs(dz) <= 1) pineLeaf.push([tx + dx * 2, by + 10, tz + dz * 2]);
        }
        pineLeaf.push([tx, by + 12, tz]);
      }
    }

    if (sp.hut) {
      const hx = sp.x - 2, hy = sp.y + 2, hz = sp.z + 2;
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        plank.push([hx + dx * 2, hy, hz + dz * 2]);
        roof.push([hx + dx * 2, hy + 2, hz + dz * 2]);
      }
      roof.push([hx, hy + 4, hz]);
      glow.push([hx, hy, hz + 2]);
    }

    if (sp.fall) {
      const fx = sp.x + 2, fz = sp.z + (sp.rz - 1) * 2;
      for (let fy = 0; fy >= -10; fy--) water.push([fx, sp.y + fy * 2, fz]);
      mist.push([fx - 2, sp.y - 20, fz], [fx, sp.y - 22, fz], [fx + 2, sp.y - 20, fz]);
    }
  }

  const pushIm = (coords, mat) => {
    if (!coords.length) return;
    const im = new THREE.InstancedMesh(boxGeo, mat, coords.length);
    coords.forEach(([x, y, z], i) => { _m.makeTranslation(x, y, z); im.setMatrixAt(i, _m); });
    scene.add(im);
  };
  pushIm(grass, mcBlockMaterial('grass', { roughness: 0.90 }));
  pushIm(dirt, mcBlockMaterial('dirt', { roughness: 0.92 }));
  pushIm(stone, mcBlockMaterial('cobble', { roughness: 0.90 }));
  pushIm(log, mcBlockMaterial('oak_log'));
  pushIm(leaf, mcBlockMaterial('leaves'));
  pushIm(pineLeaf, mcBlockMaterial('spruce_leaves'));
  pushIm(plank, mcBlockMaterial('oak_planks'));
  pushIm(roof, mcBlockMaterial('terracotta_roof'));
  pushIm(glow, mcBlockMaterial('warm_window', { emissiveIntensity: 0.85 }));
  pushIm(water, mcBlockMaterial('water', { emissiveIntensity: 0.20, transparent: true, opacity: 0.84 }));
  pushIm(mist, new THREE.MeshBasicMaterial({ color: '#e6f6ff', transparent: true, opacity: 0.45, depthWrite: false }));
}

/** 经典清晰 MC 像素风史蒂夫第一人称右臂（暖肤像素前臂 + 标志性青蓝短袖！） */
function buildFirstPersonArm() {
  const mkArmTex = (palette, seed) => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 96;
    const ctx = c.getContext('2d');
    for (let y = 0; y < 12; y++) for (let x = 0; x < 8; x++) {
      const idx = Math.floor(hash1(x * 7.1 + y * 13.3 + seed) * palette.length);
      ctx.fillStyle = palette[idx];
      ctx.fillRect(x * 8, y * 8, 8, 8);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.02 });
  };
  const skinMat = mkArmTex(['#c99166', '#bd8359', '#d49e72', '#b37950', '#c48a60'], 31);
  const sleeveMat = mkArmTex(['#15aabf', '#1098ad', '#22b8cf', '#0c8599'], 57);

  const fpArm = new THREE.Group();
  const fpForearm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.36), skinMat);
  fpForearm.position.set(0, -0.05, 0.10);
  const fpSleeve = new THREE.Mesh(new THREE.BoxGeometry(0.195, 0.195, 0.32), sleeveMat);
  fpSleeve.position.set(0, -0.05, 0.42);
  fpArm.add(fpForearm, fpSleeve);
  return fpArm;
}

/** 绘制 MC 经典四角暴击十字星 */
function drawCritStar(ctx, x, y, r, rot, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const rad = i % 2 === 0 ? r : r * 0.28;
    if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export const s1 = {
  id: 's1', from: 4, to: 20,
  init(env) {
    const scene = new THREE.Scene();
    const sky = makeCinemaSky('day');
    scene.add(sky);
    scene.environment = makeEnvMap(env.renderer, 'day');
    scene.fog = new THREE.FogExp2(sky.userData.fogColor, 0.0028);

    const cam = new THREE.PerspectiveCamera(62, 16 / 9, 0.08, 2000);
    scene.add(cam);

    const sunShafts = makeSunShafts({ count: 5, color: '#fff3cc', opacity: 0.075, spread: 54, y: 20, z: -18, tilt: -0.36, seed: 29 });
    scene.add(sunShafts);

    const clouds = makeVoxelClouds({
      count: 34, y: 36, spread: 260, zMin: -230, zMax: 55,
      color: '#ffffff', emissive: '#e6f3ff', emissiveIntensity: 0.22, opacity: 0.94, seed: 21,
    });
    scene.add(clouds);

    // 2.0–2.45s 俯冲穿刺云环
    const diveCloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#eaf6ff', emissiveIntensity: 0.35, transparent: true, opacity: 0.78, roughness: 0.95, depthWrite: false });
    const diveClouds = new THREE.Group();
    const dcPos = [[-6.5, 22, -2], [6.8, 20.5, -1.5], [-4.2, 24, 5.5], [5.2, 23, 4.8], [0, 26, -7.5]];
    dcPos.forEach(([x, y, z], i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(6 + (i % 3) * 2.5, 2.2, 5 + (i % 2) * 2), diveCloudMat);
      m.position.set(x, y, z);
      diveClouds.add(m);
    });
    scene.add(diveClouds);

    // 4.5s 风爆 255 最高点被巨锤气浪震飞的搞笑方块云块！
    const popCloudMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#f2f9ff', emissiveIntensity: 0.28, transparent: true, opacity: 0.90, roughness: 0.94 });
    const popClouds = [
      { home: [-5.8, 19.5, -2.2], dir: [-13, 4.5, -5], sz: [4.2, 1.8, 3.4] },
      { home: [6.4,  20.2, -1.8], dir: [14,  5.2, -4], sz: [4.6, 1.9, 3.6] },
      { home: [-2.8, 22.8, -4.5], dir: [-6,  9.0, -8], sz: [3.8, 1.6, 3.0] },
      { home: [3.6,  22.2, -4.0], dir: [8,   8.2, -7], sz: [4.0, 1.6, 3.2] },
    ].map((c) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(...c.sz), popCloudMat);
      m.position.set(...c.home);
      scene.add(m);
      return { ...c, mesh: m };
    });

    const lights = makeCinemaLights('day', { shadow: true, shadowRange: 34 });
    scene.add(lights);

    const flash = new THREE.PointLight('#7dd3fc', 0, 140, 1.25);
    flash.position.set(0, 12, 8);
    scene.add(flash);

    addEpicArchipelago(scene);

    const island = new Island({ size: 26, seed: 3 });
    island.update(1);
    island.group.position.set(0, -1.8, 0);
    island.trees.forEach((tg) => {
      if (Math.hypot(tg.position.x, tg.position.z) < 6.0) tg.visible = false;
    });
    scene.add(island.group);

    // 暴扣后绽放的缤纷 MC 野花
    const flowerSpecs = [];
    for (let i = 0; i < 42; i++) {
      const ang = hash1(i * 17.3) * TAU;
      const rad = 4.6 + hash1(i * 29.1) * 7.2;
      const fx = Math.cos(ang) * rad;
      const fz = Math.sin(ang) * rad;
      const fy = island.heightAt(fx, fz) - 1.8;
      if (fy < 2.2) continue;
      flowerSpecs.push({
        x: fx, y: fy, z: fz,
        delay: (rad - 4.2) / 9.0,
        col: i % 3 === 0 ? '#ff5c72' : i % 3 === 1 ? '#ffd25a' : '#7ce8ff',
      });
    }
    const flowerGeo = new THREE.BoxGeometry(0.42, 0.65, 0.42);
    const flowerMat = new THREE.MeshStandardMaterial({ roughness: 0.7, emissive: '#ffffff', emissiveIntensity: 0.18 });
    const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, Math.max(1, flowerSpecs.length));
    const _fc = new THREE.Color();
    flowerSpecs.forEach((fl, i) => { _fc.set(fl.col); flowerMesh.setColorAt(i, _fc); });
    if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
    flowerMesh.frustumCulled = false;
    scene.add(flowerMesh);

    const oreMat = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.95, roughness: 0.32 });
    const stoneMat = mcBlockMaterial('deepslate_brick', { roughness: 0.72 });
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

    const beamMat = new THREE.MeshBasicMaterial({ color: '#66e0ff', transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const targetBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 1.7, 38, 16, 1, true), beamMat);
    targetBeam.position.set(0, altarY + 20.5, 0);
    scene.add(targetBeam);

    const tunnelRings = [];
    for (let i = 0; i < 3; i++) {
      const tm = new THREE.MeshBasicMaterial({ color: i % 2 ? '#ffd25a' : '#66e0ff', transparent: true, opacity: 0.58, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const tr = new THREE.Mesh(new THREE.TorusGeometry(3.2 + i * 1.1, 0.10, 10, 48), tm);
      tr.rotation.x = Math.PI / 2;
      tr.position.set(0, altarY + 4.5 + i * 5.2, 0);
      scene.add(tr);
      tunnelRings.push({ mesh: tr, mat: tm, baseY: altarY + 4.5 + i * 5.2 });
    }

    // ── 第一人称真像素手臂 + 风弹重锤 Viewmodel ──
    const fpRig = new THREE.Group();
    const fpArm = buildFirstPersonArm();
    const fpMace = buildWindMace();
    fpMace.scale.setScalar(0.036);
    fpMace.position.set(-0.02, -0.02, -0.09);
    fpMace.rotation.set(-0.30, 0.24, 0.20);
    fpArm.add(fpMace);
    fpArm.position.set(0.54, -0.42, -0.94);
    fpRig.add(fpArm);
    cam.add(fpRig);

    // ── 第三人称全身史蒂夫 + 可膨胀附魔风弹重锤 ──
    const steveRig = createSteveRig();
    steveRig.pickaxe.visible = false;
    steveRig.shadow.visible = false;

    const mace = buildWindMace();
    mace.scale.setScalar(0.088);
    mace.position.set(0, -0.03, 0.07);
    mace.rotation.set(Math.PI * 0.46, 0, -0.04);
    steveRig.parts.armR.grip.add(mace);
    scene.add(steveRig.root);

    const allayRig = createAllayRig();
    allayRig.shadow.visible = false;
    allayRig.root.visible = false;
    allayRig.trail.visible = false;
    scene.add(allayRig.root);
    scene.add(allayRig.trail);

    // 三重冲击波环（青 + 金 + 附魔紫！）
    const ringMatA = new THREE.MeshBasicMaterial({ color: '#60d6ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(1, 0.16, 10, 56), ringMatA);
    ringA.rotation.x = Math.PI / 2;
    scene.add(ringA);

    const ringMatB = new THREE.MeshBasicMaterial({ color: '#ffd25a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(1, 0.10, 8, 56), ringMatB);
    ringB.rotation.x = Math.PI / 2;
    scene.add(ringB);

    const ringMatC = new THREE.MeshBasicMaterial({ color: '#e879f9', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringC = new THREE.Mesh(new THREE.TorusGeometry(1, 0.14, 10, 56), ringMatC);
    ringC.rotation.x = Math.PI / 2;
    scene.add(ringC);

    // 空中附魔膨胀瞬间在巨锤周围炸出的紫色气环！
    const swellRingMat = new THREE.MeshBasicMaterial({ color: '#e879f9', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const swellRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.12, 10, 48), swellRingMat);
    scene.add(swellRing);

    const burstMat = new THREE.MeshBasicMaterial({ color: '#7ce8ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const windBurstCol = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 3.0, 13, 16, 1, true), burstMat);
    scene.add(windBurstCol);

    const windStreaks = new WarpLines(220, 41);
    windStreaks.lines.rotation.x = Math.PI / 2;
    scene.add(windStreaks.lines);

    const sparks = new VoxelSparks(110, { seed: 31, size: 0.36 });
    scene.add(sparks.mesh);

    // 附魔三连暴涨专属紫金符文火花！
    const enchantSparks = new VoxelSparks(70, { seed: 67, size: 0.30 });
    scene.add(enchantSparks.mesh);

    const debris = new DebrisBurst(40, { seed: 73, size: 0.56 });
    scene.add(debris.mesh);

    const dust = new Dust(180, { px: 220, max: 6.5, seed: 44 });
    scene.add(dust.points);

    scene.userData = {
      cam, sunShafts, clouds, diveClouds, diveCloudMat, popClouds, popCloudMat, lights, flash,
      island, flowerSpecs, flowerMesh, altar, altarY,
      targetBeam, beamMat, tunnelRings, windBurstCol, burstMat,
      fpRig, fpArm, fpMace, steveRig, mace, allayRig,
      ringA, ringMatA, ringB, ringMatB, ringC, ringMatC, swellRing, swellRingMat,
      windStreaks, sparks, enchantSparks, debris, dust,
      headScreenPos: [1220, 320],
    };
    env.s1 = scene;
  },

  frame(t, u, env) {
    const S = env.s1.userData;
    const {
      cam, sunShafts, clouds, diveClouds, diveCloudMat, popClouds, popCloudMat, flash,
      island, flowerSpecs, flowerMesh, altar, altarY,
      targetBeam, beamMat, tunnelRings, windBurstCol, burstMat,
      fpRig, fpArm, fpMace, steveRig, mace, allayRig,
      ringA, ringMatA, ringB, ringMatB, ringC, ringMatC, swellRing, swellRingMat,
      windStreaks, sparks, enchantSparks, debris, dust, lights,
    } = S;
    env.scene = env.s1; env.camera = cam;
    const bt = u / BP + 4;

    const inHitStop1 = bt >= EV.slam1 && bt < EV.slam1 + 0.09;
    const inHitStop2 = bt >= EV.slam2 && bt < EV.slam2 + 0.12;
    const animBt = inHitStop1 ? EV.slam1 : inHitStop2 ? EV.slam2 : bt;

    const hit1Age = (bt - EV.slam1) * BP;
    const hit2Age = (bt - EV.slam2) * BP;
    const hit1P = decay(hit1Age, 7.6);
    const hit2P = decay(hit2Age, 5.6);
    const hitP = Math.max(hit1P, hit2P);
    const isSlam2 = bt >= EV.slam2;

    // ── 三连附魔暴涨曲线（beat 7.0 风爆 III → beat 8.0 风爆 X → beat 9.0 风爆 255 → beat 12.18 弹性缩回！） ──
    const sw1 = backOut(sat((animBt - SWELL_BEATS[0]) / 0.34), 2.8);
    const sw2 = backOut(sat((animBt - SWELL_BEATS[1]) / 0.36), 3.0);
    const sw3 = backOut(sat((animBt - SWELL_BEATS[2]) / 0.42), 3.4);
    const shrink = eout(sat((animBt - 12.18) / 0.65), 2.2);
    const megaEnv = 1 - shrink;
    const enchantLvl = sat((sw1 * 0.33 + sw2 * 0.33 + sw3 * 0.34) * megaEnv);

    // 每次膨胀节拍上的 Q 弹果冻压扁回弹
    let latestSwAge = 99;
    for (const sb of SWELL_BEATS) {
      const a = (bt - sb) * BP;
      if (a >= 0 && a < latestSwAge) latestSwAge = a;
    }
    const swPop = decay(latestSwAge, 8.5);
    const wobble = latestSwAge < 0.45 ? Math.exp(-latestSwAge * 10) * Math.sin(latestSwAge * 38) * 0.16 : 0;

    // 4.50s–4.86s 经典卡通最高点悬停颤抖！
    const inApexHang = animBt >= 8.95 && animBt < 9.72;
    const hangTension = inApexHang ? sat((animBt - 8.95) / 0.25) : 0;

    island.group.position.y = -1.8 - hitP * 0.62;
    island.setProps({
      water: sat((bt - EV.slam1) / 1.5),
      crystals: sat((bt - EV.slam1) / 1.25),
      trees: sat((bt - EV.slam2) / 1.5),
      pick: 0,
    }, t);

    const flowerP = sat((bt - EV.slam2 - 0.15) / 1.7);
    const _qI = new THREE.Quaternion(), _pF = new THREE.Vector3(), _sF = new THREE.Vector3();
    flowerSpecs.forEach((fl, i) => {
      const p = sat((flowerP - fl.delay * 0.55) / 0.35);
      const sc = p <= 0.001 ? 0.0001 : backOut(p, 2.2);
      _pF.set(fl.x, fl.y - hitP * 0.62 + 0.32 * sc, fl.z);
      _sF.set(sc, sc, sc);
      _m.compose(_pF, _qI, _sF);
      flowerMesh.setMatrixAt(i, _m);
    });
    flowerMesh.instanceMatrix.needsUpdate = true;

    const groundY = altarY + 1.8 - hitP * 0.62;
    altar.position.y = altarY - hitP * 0.62;

    let steveY = groundY;
    let vy = 0;
    let squash = 1.0;
    let bodyLean = 0.08;
    let armRSwing = -0.8, armRBend = -0.42, armRSpread = 0.16;
    let armLSwing = 0.25, armLBend = -0.35, armLSpread = -0.22;
    let legLSwing = -0.15, legLBend = 0.15;
    let legRSwing = 0.18, legRBend = 0.18;
    let headPitch = 0.0;
    let steveYaw = 0;
    let faceExpr = 'neutral';

    if (animBt < EV.slam1) {
      const T1 = (EV.slam1 - 4.0) * BP;
      const dt = Math.max(0, (animBt - 4.0) * BP);
      const H0 = V0_FALL1 * T1 + 0.5 * G_FALL1 * T1 * T1;
      steveY = groundY + Math.max(0, H0 - V0_FALL1 * dt - 0.5 * G_FALL1 * dt * dt);
      vy = -(V0_FALL1 + G_FALL1 * dt);
      faceExpr = 'determined';
    } else if (animBt < EV.slam2) {
      const hold = 0.10;
      const dtRaw = (animBt - EV.slam1) * BP;
      if (dtRaw < hold) {
        steveY = groundY;
        vy = 0;
        squash = lerp(0.72, 0.92, dtRaw / hold);
        bodyLean = 0.44;
        armRSwing = -0.45; armRBend = -0.2;
        legLSwing = -0.35; legLBend = 0.68;
        legRSwing = 0.35; legRBend = 0.68;
        faceExpr = 'determined';
      } else if (animBt < 8.95) {
        // Phase 1：风弹弹射升空（6.2..8.95 拍），期间 7.0 拍风爆 III → 8.0 拍风爆 X 史蒂夫吓得瞪眼！
        const uUp = sat((animBt - 6.20) / (8.95 - 6.20));
        const pUp = 1 - Math.pow(1 - uUp, 2.0);
        steveY = groundY + H_PEAK * pUp;
        vy = (2 * H_PEAK * (1 - uUp)) / ((8.95 - 6.20) * BP);

        const panic = sat((animBt - 7.92) / 0.35);
        squash = lerp(1.14, 1.0, sat(uUp * 2.2)) + swPop * 0.08;
        // 8.0 拍风爆 X 后：史蒂夫切惊恐表情，抬头望向头顶巨锤，左手慌忙上抬、双脚在空中开始乱蹬！
        const kick = Math.sin(t * 24) * 0.55 * panic;
        armRSwing = lerp(-0.55, -2.35, eout(uUp, 1.7));
        armRBend = lerp(-0.22, -0.26, eout(uUp, 1.7));
        armRSpread = lerp(0.12, 0.24, eout(uUp, 1.7));
        armLSwing = lerp(lerp(0.35, -0.95, uUp), -2.15, panic);
        armLBend = lerp(-0.46, -0.45, panic);
        armLSpread = lerp(-0.34, -0.18, panic);
        bodyLean = lerp(0.28, -0.22, eout(uUp, 1.6)) - panic * 0.06;
        legLSwing = lerp(lerp(0.35, -0.52, uUp), kick, panic);
        legLBend = lerp(0.45, 0.55 + Math.max(0, kick) * 0.6, panic);
        legRSwing = lerp(lerp(-0.25, 0.42, uUp), -kick, panic);
        legRBend = lerp(0.40, 0.55 + Math.max(0, -kick) * 0.6, panic);
        headPitch = lerp(0.08, -0.48, panic); // 抬头惊恐仰望头顶巨无霸重锤！
        faceExpr = animBt >= 7.95 ? 'shocked' : 'determined';
      } else if (animBt < 9.72) {
        // Phase 2：4.50s–4.86s 经典卡通滞空悬停（风爆 255 顶满，史蒂夫吓得双脚狂蹬！）
        steveY = groundY + H_PEAK + Math.sin(t * 22) * 0.14;
        vy = 0;
        const kick = Math.sin(t * 30) * 0.78;
        squash = 1.0 + Math.sin(t * 48) * 0.04;
        armRSwing = -2.38 + Math.sin(t * 52) * 0.04;
        armRBend = -0.24;
        armRSpread = 0.24;
        armLSwing = -2.20 + Math.cos(t * 46) * 0.08;
        armLBend = -0.42;
        armLSpread = -0.18;
        bodyLean = -0.26 + Math.sin(t * 38) * 0.03;
        legLSwing = kick;
        legLBend = 0.58 + Math.max(0, kick) * 0.55;
        legRSwing = -kick;
        legRBend = 0.58 + Math.max(0, -kick) * 0.55;
        headPitch = -0.54;
        faceExpr = 'shocked';
      } else {
        // Phase 3：4.86s–6.00s 头重脚轻陨石级俯冲暴扣！
        const uDown = sat((animBt - 9.72) / (EV.slam2 - 9.72));
        const pDown = ein(uDown, 2.35);
        steveY = groundY + H_PEAK * (1 - pDown);
        vy = -(2.35 * H_PEAK * Math.pow(Math.max(0.05, uDown), 1.35)) / ((EV.slam2 - 9.72) * BP);

        const whip = ein(sat((uDown - 0.58) / 0.42), 2.4);
        squash = lerp(1.0, 1.15, pDown * 0.8);
        armRSwing = lerp(-2.38, -0.52, whip);
        armRBend = lerp(-0.24, -0.18, whip);
        armRSpread = lerp(0.24, 0.14, whip);
        armLSwing = lerp(-2.20, 0.62, whip);
        armLBend = -0.42;
        armLSpread = -0.30;
        bodyLean = lerp(-0.26, 0.44, whip);
        legLSwing = lerp(-0.55, -0.22, uDown); legLBend = lerp(0.82, 0.34, uDown);
        legRSwing = lerp(0.45, 0.32, uDown); legRBend = lerp(0.68, 0.38, uDown);
        headPitch = lerp(-0.42, 0.42, whip);
        faceExpr = uDown > 0.65 ? 'determined' : 'shocked';
      }
    } else {
      // 终极暴扣落地 → 英雄起身振臂高举回归帅气尺寸的风弹重锤！
      const rise = eout(sat((animBt - EV.slam2 - 0.25) / 1.15), 2.1);
      const hoist = eout(sat((animBt - EV.slam2 - 1.35) / 1.35), 2.0);
      steveY = groundY;
      vy = 0;
      squash = 1.0 - decay(hit2Age, 9) * 0.28;
      bodyLean = lerp(0.48, -0.06, rise);
      armRSwing = lerp(lerp(-0.46, -0.82, rise), -2.42, hoist);
      armRBend = lerp(lerp(-0.18, -0.42, rise), -0.32, hoist);
      armRSpread = lerp(0.10, 0.32, hoist);
      armLSwing = lerp(0.62, -0.22, rise);
      armLBend = -0.34;
      armLSpread = -0.24;
      legLSwing = lerp(-0.35, -0.18, rise); legLBend = lerp(0.66, 0.12, rise);
      legRSwing = lerp(0.35, 0.22, rise); legRBend = lerp(0.64, 0.14, rise);
      headPitch = lerp(0.34, -0.14, hoist);
      steveYaw = lerp(0, 0.26, hoist);
      faceExpr = hitP > 0.18 ? 'determined' : 'neutral';
    }

    const preSlamA = 1 - sat((bt - EV.slam1 + 0.1) / 0.35);
    targetBeam.visible = preSlamA > 0.01;
    beamMat.opacity = preSlamA * (0.30 + sat((bt - 4.0) / 2.0) * 0.28);
    targetBeam.rotation.y = t * 3.2;
    diveClouds.visible = bt < EV.slam1 + 0.4;
    diveCloudMat.opacity = preSlamA * 0.72;

    // 4.5s 风爆 255 最高点被巨锤气浪轰飞的高空云块！
    const cloudBlastP = sat((bt - SWELL_BEATS[2]) / 1.4);
    popClouds.forEach((pc) => {
      pc.mesh.visible = bt >= EV.slam1 && bt < EV.slam2 + 1.5;
      if (pc.mesh.visible) {
        const e = eout(cloudBlastP, 2.2);
        pc.mesh.position.set(
          pc.home[0] + pc.dir[0] * e,
          pc.home[1] + pc.dir[1] * e,
          pc.home[2] + pc.dir[2] * e,
        );
        pc.mesh.rotation.set(e * 1.4, e * 1.9, e * 1.1);
        pc.mesh.scale.setScalar(Math.max(0.01, 1 - cloudBlastP * 0.75));
      }
    });
    popCloudMat.opacity = (1 - sat((bt - 11.2) / 0.8)) * 0.90;

    tunnelRings.forEach(({ mesh, mat, baseY }, i) => {
      mesh.visible = preSlamA > 0.01;
      mesh.position.y = baseY;
      mesh.rotation.z = t * (3.5 + i * 1.4) * (i % 2 ? -1 : 1);
      const distCam = Math.abs(steveY + 2.6 - baseY);
      const nearBoost = Math.exp(-distCam * 0.22);
      mesh.scale.setScalar(1.0 + nearBoost * 0.45);
      mat.opacity = preSlamA * (0.38 + nearBoost * 0.56);
    });

    const burstP = sat(hit1Age / 0.52);
    windBurstCol.visible = hit1Age >= 0 && burstP < 0.99;
    windBurstCol.position.set(0, groundY + 3.2 + burstP * 3.2, -0.5);
    windBurstCol.scale.set(0.85 + burstP * 0.85, 0.45 + burstP * 1.1, 0.85 + burstP * 0.85);
    windBurstCol.rotation.y = t * 8.5;
    burstMat.opacity = (1 - burstP) * 0.24;

    const inFP = bt < EV.slam1;
    const pullOut = inFP ? 0 : 1;
    fpRig.visible = inFP;
    steveRig.root.visible = !inFP;

    if (inFP) {
      const fallP = sat((bt - 4.0) / 2.0);
      const strikeDown = ein(sat((bt - 5.45) / 0.55), 2.4);
      fpArm.position.set(
        0.54 - strikeDown * 0.16 + Math.sin(t * 11) * 0.012,
        -0.42 + fallP * 0.12 - strikeDown * 0.24 + Math.cos(t * 9) * 0.01,
        -0.94 - strikeDown * 0.22,
      );
      fpArm.rotation.set(
        lerp(0.22, -0.76, strikeDown),
        lerp(-0.20, 0.18, strikeDown),
        lerp(0.14, -0.26, strikeDown),
      );
      fpMace.userData.vortexA.rotation.z = t * (8.5 + fallP * 15.0);
      fpMace.userData.vortexB.rotation.z = -t * (10.5 + fallP * 17.0);
      fpMace.userData.cap.emissiveIntensity = 2.6 + fallP * 3.6;
    }

    // ── 核心喜剧动画：风弹重锤 3 拍弹性暴涨 + 精确竖直高举朝天（绝不翻到史蒂夫背后，绝不怼镜头！） ──
    const maceMult = 1.0 + (sw1 * 0.10 + sw2 * 0.14 + sw3 * 0.16) * megaEnv;
    const headScale = 1.0 + (sw1 * 0.45 + sw2 * 0.72 + sw3 * 1.05) * megaEnv;
    mace.scale.setScalar(0.088 * maceMult);
    // 空中举锤阶段动态补偿 X 旋转角，使巨型锤头始终威风凛凛高悬在史蒂夫正上方天空，彻底与小人上下分离！
    const uprightW = sat((animBt - 6.5) / 0.8) * (1 - sat((animBt - 10.9) / 0.9));
    mace.rotation.set(
      lerp(Math.PI * 0.46, 2.74, uprightW),
      0,
      lerp(-0.04, 0.14, uprightW),
    );
    const hg = mace.userData.headGroup;
    const jit = hangTension * 0.42;
    hg.scale.set(
      headScale * (1 + wobble),
      headScale * (1 - wobble * 0.65),
      headScale * (1 + wobble),
    );
    // 严格锁定锤头底缘在旋风棒顶端，只向上膨胀绝不穿插史蒂夫的头与手！
    hg.position.set(
      Math.sin(t * 68) * jit,
      19.5 + (headScale - 1.0) * 5.4,
      Math.cos(t * 59) * jit,
    );

    // MC 标志性紫色附魔滚动流光！
    mace.userData.enchantMat.opacity = enchantLvl * (0.48 + 0.18 * Math.sin(t * 14) + swPop * 0.35);
    mace.userData.enchantTex.offset.set(t * 0.55, t * 0.42);
    mace.userData.vMat.color.set(enchantLvl > 0.55 ? '#e879f9' : '#7dd3fc');
    mace.userData.cap.emissive.set(enchantLvl > 0.3 ? '#d946ef' : '#8b5cf6');
    mace.userData.cap.emissiveIntensity = 2.0 + enchantLvl * 3.2 + sat(-vy / 22) * 2.0 + hitP * 5.2;
    mace.userData.vortexA.rotation.z = t * (6.0 + enchantLvl * 14.0 + sat(-vy / 18) * 9.0);
    mace.userData.vortexB.rotation.z = -t * (7.8 + enchantLvl * 16.0 + sat(-vy / 18) * 11.0);

    steveRig.update({
      x: 0, y: steveY, z: 0, yaw: steveYaw, scale: 2.08, squash,
      lean: bodyLean, bob: Math.sin(t * 2.8) * 0.03,
      headPitch,
      face: faceExpr,
      cape: true, capeWave: 0.72 + sat(-vy / 24) * 1.0 + hitP * 1.1 + enchantLvl * 0.45,
      armR: { swing: armRSwing, bend: armRBend, spread: armRSpread },
      armL: { swing: armLSwing, bend: armLBend, spread: armLSpread },
      legL: { swing: legLSwing, bend: legLBend, spread: -0.06 },
      legR: { swing: legRSwing, bend: legRBend, spread: 0.06 },
    }, t);

    // 获取巨锤头部的精确世界坐标（驱动紫色音爆环、附魔火花与屏幕附魔浮窗！）
    steveRig.root.updateWorldMatrix(true, true);
    hg.getWorldPosition(_vHead);

    // 每次膨胀节拍在巨锤周围爆出紫色附魔音爆环 + 紫金符文火花
    const srp = sat(latestSwAge / 0.48);
    swellRing.visible = !inFP && !isSlam2 && latestSwAge >= 0 && srp < 0.99;
    if (swellRing.visible) {
      swellRing.position.copy(_vHead);
      swellRing.lookAt(cam.position);
      swellRing.scale.setScalar(lerp(1.4, 5.5 + enchantLvl * 4.5, eout(srp, 2.2)));
      swellRingMat.opacity = (1 - srp) * 0.92;
    }
    if (!inFP && !isSlam2 && latestSwAge >= 0 && latestSwAge < 0.65) {
      enchantSparks.update(latestSwAge, [_vHead.x, _vHead.y, _vHead.z], {
        dur: 0.62, colA: '#e879f9', colB: '#ffd25a', gravity: 8,
      });
    } else {
      enchantSparks.update(-1, [0, 0, 0]);
    }

    // 6.4s 起悦灵从祭坛冲出环绕史蒂夫盘旋飞舞
    const allayP = sat((bt - EV.slam2 - 0.5) / 1.4);
    allayRig.root.visible = allayP > 0.01;
    allayRig.trail.visible = allayP > 0.01;
    if (allayP > 0.01) {
      const aAng = (bt - EV.slam2) * 1.55;
      const aRad = lerp(1.5, 5.2, eout(allayP, 2.0));
      allayRig.update({
        x: Math.cos(aAng) * aRad,
        y: groundY + 1.8 + eout(allayP, 2.0) * 4.4 + Math.sin(t * 4.5) * 0.55,
        z: Math.sin(aAng) * aRad,
        yaw: -aAng + Math.PI * 0.5,
        scale: 2.35 * backOut(sat(allayP * 2.2), 1.6),
        wing: 1.0, glow: 1.25, tilt: 0.18,
      }, t);
    }

    const fpCamPos = new THREE.Vector3(0.0, steveY + 2.6, 2.5);
    const fpLookAt = new THREE.Vector3(0.0, groundY + 0.5, 0.0);

    // 喜剧镜头语言：巨锤第 2、3 次暴涨时，镜头被“吓得”两连急退拉广角；6.0s 砸地瞬间保持 3/4 高位史诗全景完整框住巨锤砸祭坛！
    const launchPull = eout(sat((bt - EV.slam1) / 2.2), 2.0);
    const scaredBack = (sw2 * 4.4 + sw3 * 6.8) * megaEnv;
    const slamWide = smooth(sat((bt - 10.5) / 1.5)) * (1 - eout(sat((bt - EV.slam2) / 3.4), 1.7));
    const wide = eout(sat((bt - EV.slam2) / 3.4), 1.7);
    const diveOut = ein(sat((bt - EV.dive) / 1.8), 2.4);
    const orbit = lerp(-0.56, 0.62, sat((bt - EV.slam1) / 13.5)) + slamWide * 0.58 + diveOut * 0.48;
    const dist3 = lerp(lerp(11.8, 14.2, launchPull) + scaredBack + slamWide * 5.2, 33.0, wide) - diveOut * 21.0 - hitP * 0.45;
    const tpCamPos = new THREE.Vector3(
      Math.sin(orbit) * dist3,
      lerp(steveY + 3.6 + (sw2 * 1.2 + sw3 * 2.4) * megaEnv + slamWide * 6.8, groundY + 14.5, wide) - diveOut * 8.5,
      Math.cos(orbit) * dist3,
    );
    const tpLookAt = new THREE.Vector3(
      0,
      lerp(steveY + 3.6 + (sw2 * 1.4 + sw3 * 3.0) * megaEnv * (1 - slamWide * 0.6), groundY + 4.2, wide) - diveOut * 2.4,
      0,
    );

    const amp = hitP * (isSlam2 ? 1.05 : 0.64) + sat(-vy / 30) * 0.18 + swPop * 0.34 + hangTension * 0.12;
    cam.position.lerpVectors(fpCamPos, tpCamPos, pullOut);
    cam.position.x += shake(t, 3) * amp;
    cam.position.y += shake(t, 4) * amp;
    const lookTarget = new THREE.Vector3().lerpVectors(fpLookAt, tpLookAt, pullOut);
    lookTarget.x += shake(t, 5) * amp * 0.35;
    lookTarget.y += shake(t, 6) * amp * 0.35;

    const fallSpeedNorm = sat(-vy / 30);
    const fpFov = 62 + fallSpeedNorm * 24;
    const tpFov = lerp(42 + (sw2 * 4.5 + sw3 * 6.5) * megaEnv, 46, wide) + diveOut * 28 - hitP * 3.0;
    cam.fov = lerp(fpFov, tpFov, pullOut);
    cam.lookAt(lookTarget);
    cam.updateProjectionMatrix();

    // 记录巨锤头部屏幕投影位置供 2D 附魔浮窗精准跟随
    S.headScreenPos = project(cam, _vHead.x, _vHead.y, _vHead.z);

    const windGain = inFP ? (0.72 + fallSpeedNorm * 0.34) : Math.max(sat((-vy - 5) / 20) * 0.92, diveOut * 0.85);
    windStreaks.lines.visible = windGain > 0.02;
    if (windStreaks.lines.visible) {
      const len = 4.8 + fallSpeedNorm * 18.0 + diveOut * 14.0;
      windStreaks.update((i, a, b, c) => {
        const ang = a * TAU;
        const rad = lerp(2.6, 12.0, pullOut) + b * 13.0;
        const ly = -((steveY + 26 - ((c * 65 + t * (40 + fallSpeedNorm * 64)) % 65)));
        const col = enchantLvl > 0.5 && !inFP ? [0.92, 0.58, 1.0] : [0.85, 0.96, 1.0];
        return [Math.cos(ang) * rad, Math.sin(ang) * rad, ly, len, col[0] * windGain, col[1] * windGain, col[2] * windGain];
      });
    }

    const activeAge = isSlam2 ? hit2Age : hit1Age;
    const rp = sat(activeAge / (isSlam2 ? 1.05 : 0.65));
    ringA.visible = activeAge >= 0 && rp < 0.99;
    ringB.visible = activeAge >= 0 && rp < 0.99;
    ringC.visible = isSlam2 && activeAge >= 0 && rp < 0.99;
    ringA.position.set(0, groundY + 0.3, 0);
    ringB.position.set(0, groundY + 0.6, 0);
    ringC.position.set(0, groundY + 1.0, 0);
    ringA.scale.setScalar(lerp(2.0, isSlam2 ? 35 : 17, eout(rp, 2.3)));
    ringMatA.opacity = (1 - rp) * (isSlam2 ? 0.95 : 0.88);
    ringB.scale.setScalar(lerp(1.4, isSlam2 ? 27 : 12, eout(rp, 2.0)));
    ringMatB.opacity = (1 - rp) * (isSlam2 ? 0.90 : 0.76);
    ringC.scale.setScalar(lerp(1.8, 30, eout(rp, 2.1)));
    ringMatC.opacity = (1 - rp) * 0.86;

    if (activeAge >= 0) {
      sparks.update(activeAge, [0, groundY + 0.6, -0.6], {
        dur: isSlam2 ? 1.25 : 0.74,
        colA: isSlam2 ? '#e879f9' : '#ffd25a', colB: '#60d6ff', gravity: 24,
      });
      debris.update(activeAge, [0, groundY + 0.5, 0], {
        dur: isSlam2 ? 1.20 : 0.82,
        gravity: 30,
        floorY: groundY - 0.8,
      });
    } else {
      sparks.update(-1, [0, 0, 0]);
      debris.update(-1, [0, 0, 0]);
    }

    flash.color.set(isSlam2 ? '#f0abfc' : swPop > 0.2 ? '#d946ef' : '#66dcff');
    flash.intensity = hitP * (isSlam2 ? 290 : 185) + swPop * 140;
    lights.userData.key.intensity = 2.95 + hitP * 0.95;
    sunShafts.userData.update(t);
    clouds.userData.update(t);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.09, r = 13 + c * 46;
      col.set(enchantLvl > 0.5 && a > 0.45 ? '#e879f9' : a > 0.55 ? '#fff3cc' : '#80dcff');
      const tw = 0.35 + 0.65 * hash1(i + Math.floor(t * 7));
      return [Math.cos(ang) * r, 5 + d * 28, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.48 + b * 0.75];
    });
  },

  fx(t, u) {
    const bt = u / BP + 4;
    const hit1P = decay((bt - EV.slam1) * BP, 7.6);
    const hit2P = decay((bt - EV.slam2) * BP, 5.6);
    const hitP = Math.max(hit1P, hit2P);
    const swPop = Math.max(...SWELL_BEATS.map((sb) => decay((bt - sb) * BP, 9.0)));
    const dive = sat((bt - EV.dive) / 1.8);
    const introFlash = decay((bt - 4.0) * BP, 11.0);
    const outFlash = ein(sat((bt - 19.38) / 0.62), 2.1);
    const fallingFast = (bt >= 4.0 && bt < 6.1) || (bt > 10.2 && bt < 12.2);
    return {
      mb: fallingFast || hitP > 0.16 || dive > 0.25 ? 6 : 3,
      ca: 0.15 + hitP * 1.15 + swPop * 0.55 + dive * 0.88 + (fallingFast ? 0.38 : 0),
      zoom: hitP * 0.18 + swPop * 0.08 + ein(dive, 2.1) * 0.36 + (fallingFast ? 0.12 : 0),
      flash: introFlash * 0.56 + hitP * 0.16 + swPop * 0.06 + outFlash * 0.48,
      flashCol: new THREE.Color(hit2P > 0.2 ? '#fae8ff' : '#f4fbff'),
      vig: 0.14,
      exposure: 1.06 + hitP * 0.08,
      sat: 1.09,
      warmth: 0.36,
      bloom: 0.28 + swPop * 0.10,
      streak: 0.10 + hitP * 0.40 + swPop * 0.22 + outFlash * 0.25,
    };
  },

  draw(ctx, t, u, env) {
    const bt = u / BP + 4;
    const S = env.s1.userData;

    // 1. 左上角极简实装轻标签（动作段 4.15–14.2 拍）
    if (bt >= 4.15 && bt < EV.s1TitleFrom + 0.05) {
      const aIn = expoOut(sat((bt - 4.15) / 0.32));
      const aOut = sat((EV.s1TitleFrom + 0.05 - bt) / 0.28);
      const a = Math.min(aIn, aOut);
      cinemaFrameTicks(ctx, 0.22 * a, '#ffffff');
      const stageSub = bt < EV.slam1
        ? '第一人称俯冲'
        : bt < SWELL_BEATS[0]
          ? '风弹腾空'
          : bt < EV.slam2
            ? '附魔超载 · 蓄力暴扣'
            : '冲击波生态重塑';
      const stageCol = bt < EV.slam1
        ? '#66e0ff'
        : bt >= SWELL_BEATS[0] && bt < EV.slam2
          ? '#e879f9'
          : bt < EV.slam2
            ? PAL.gold
            : PAL.green;
      sleekTag(ctx, '星辉风弹重锤', 64, 88, {
        align: 'left', accent: stageCol, sub: stageSub, alpha: a, size: 36,
      });
    }

    // 2. 方案二核心 MC 紫光附魔浮窗（7.0 拍风爆 III → 8.0 拍风爆 X → 9.0 拍风爆 255 溢出！）
    if (bt >= SWELL_BEATS[0] && bt < EV.slam2 + 0.06) {
      const step = bt >= SWELL_BEATS[2] ? 2 : bt >= SWELL_BEATS[1] ? 1 : 0;
      const stepStart = SWELL_BEATS[step];
      const popP = sat((bt - stepStart) / 0.28);
      const fadeOut = sat((EV.slam2 + 0.06 - bt) / 0.16);
      const sc = lerp(0.72, 1.0, backOut(popP, 2.2)) * (step === 2 ? 1.12 : step === 1 ? 1.04 : 0.96);

      const titleStr = step === 0 ? '✦ 风爆 III' : step === 1 ? '✦ 风爆 X' : '✦ 风爆 255';
      const subStr = step === 2 ? '致密 V · 数值溢出!' : '';
      const titleCol = step === 2 ? '#f5d0fe' : step === 1 ? '#e879f9' : '#d8b4fe';

      // 锚定在巨锤头右侧清晰留白区（留出呼吸间隙，与巨锤及史蒂夫互不重叠！）
      const [hx, hy] = S.headScreenPos || [1060, 290];
      const boxW = step === 2 ? 364 : 284;
      const boxH = step === 2 ? 114 : 74;
      const tx = Math.max(1450, Math.min(1920 - boxW / 2 - 58, hx + 410));
      const ty = Math.max(175, Math.min(440, hy));
      const jitX = step === 2 ? Math.sin(t * 78) * 3.5 : 0;
      const jitY = step === 2 ? Math.cos(t * 64) * 2.8 : 0;

      ctx.save();
      ctx.globalAlpha = Math.min(sat(popP * 3.0), fadeOut);
      ctx.translate(tx + jitX, ty + jitY);
      ctx.scale(sc, sc);

      // 经典 Minecraft 紫黑附魔 Tooltip 面板（高还原 MC 质感！）
      ctx.shadowColor = rgba('#c084fc', step === 2 ? 0.62 : 0.40);
      ctx.shadowBlur = step === 2 ? 36 : 22;
      ctx.shadowOffsetY = 8;
      rr(ctx, -boxW / 2, -boxH / 2, boxW, boxH, 14);
      ctx.fillStyle = 'rgba(18, 5, 32, 0.92)';
      ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;

      // 双层 MC 紫框边
      ctx.lineWidth = step === 2 ? 3.2 : 2.4;
      ctx.strokeStyle = step === 2 ? '#e879f9' : '#a855f7';
      ctx.stroke();
      rr(ctx, -boxW / 2 + 5, -boxH / 2 + 5, boxW - 10, boxH - 10, 10);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = rgba('#f0abfc', 0.42);
      ctx.stroke();

      text(ctx, titleStr, 0, subStr ? -17 : 2, {
        size: step === 2 ? 46 : 42, font: FONT.sans, weight: 900, color: titleCol, align: 'center', base: 'middle', ls: 2,
      });
      if (subStr) {
        text(ctx, subStr, 0, 26, {
          size: 26, font: FONT.sans, weight: 800, color: PAL.gold, align: 'center', base: 'middle', ls: 2,
        });
      }
      ctx.restore();
    }

    // 3. 6.0s 核爆暴扣瞬间：MC 经典暴击十字星花 + 0.55s 闪逝像素伤害「99999!」
    if (bt >= EV.slam2 && bt < EV.slam2 + 1.15) {
      const p = sat((bt - EV.slam2) / 1.15);
      const aCrit = Math.sin(sat(p / 0.2) * Math.PI * 0.5) * (1 - ein(sat((p - 0.35) / 0.65), 1.8));
      if (aCrit > 0.01) {
        ctx.save();
        ctx.globalAlpha = aCrit;
        // 18 枚 MC 金白暴击星花从撞击点爆散
        const cx = 960, cy = 580;
        const spread = eout(sat(p * 1.4), 2.0);
        for (const st of CRIT_STARS) {
          const sx = cx + Math.cos(st.ang) * st.dist * spread;
          const sy = cy + Math.sin(st.ang) * st.dist * spread * 0.65 - spread * 40;
          drawCritStar(ctx, sx, sy, st.size * (1 - p * 0.45), st.rot + p * 2.4, st.gold ? '#ffe066' : '#f5d0fe');
        }
        // 亮眼弹跳暴击数字「99999!」
        const popSc = lerp(0.55, 1.0, backOut(sat(p / 0.24), 2.2));
        ctx.translate(cx + 220, cy - 110 - eout(p, 1.8) * 90);
        ctx.scale(popSc, popSc);
        ctx.shadowColor = 'rgba(168, 85, 247, 0.75)';
        ctx.shadowBlur = 24;
        ctx.lineWidth = 7;
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(20, 6, 36, 0.90)';
        ctx.font = `900 72px ${FONT.wide}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeText('99999!', 0, 0);
        const dg = ctx.createLinearGradient(0, -34, 0, 34);
        dg.addColorStop(0, '#fff7cc');
        dg.addColorStop(0.55, '#ffd25a');
        dg.addColorStop(1, '#f472b6');
        ctx.fillStyle = dg;
        ctx.fillText('99999!', 0, 0);
        ctx.restore();
      }
    }

    // 4. 成林全景段（14.3–18.9 拍）：纯净电影巨幕宣言，无缝承接后续四连工坊！
    cinemaBanner(ctx, bt, {
      from: EV.s1TitleFrom,
      to: EV.s1TitleTo,
      title: '一句话 · 造出可玩模组',
      sub: '贴图  ·  配方  ·  建筑  ·  装备  ·  实机验测',
      accent: PAL.gold,
      y: 206,
      size: 100,
      dim: 0.28,
      inDur: 0.36,
      outDur: 0.30,
    });
  },
};
