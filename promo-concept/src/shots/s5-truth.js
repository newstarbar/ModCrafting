// S5 STARLIT ENCHANTING SANCTUARY & FINALE（72–88 拍，36.0–44.0s，Final Surge + 原曲鼓掌定版尾奏）：
// 方案 A 彻底重构：告别赛博蓝网格、黑柱子与平庸八面体！100% 回归纯正 Minecraft「星夜附魔圣殿」世界观！
//   1. 舞台：无缝承接 S4 月夜星空，悬浮于方块云海之上的 MC 深板岩砖/石砖/镶金纹圆形浮空圣殿祭坛 + 8 盏暖光灯笼池光！
//   2. 中央核心：三层金块+黑曜石信标基座 + 纯正红绒青钻 MC 附魔台 + 翻页魔法书 + 玻璃下界之星体素信标核 + 冲天金青光柱！
//   3. 26+ AI 宿主：经典 MC「附魔台书架环阵」（22 座彩色书脊附魔书架）+ 4 座高耸旗舰符文灯塔（Claude Code / Cursor / Codex / Gemini CLI），
//      点亮时飘出经典 MC 附魔符文粒子流汇入中央信标，4 枚宿主铭牌带精致引导线精准锚定各灯塔顶端水晶！
//   4. 40.0s（80 拍）定版：风弹重锤凌空砸开金光，在璀璨星夜圣殿正上方定格官方 3D Logo + 开源免费 GitHub + 开发者一键终端安装命令，结尾微光聚拢无缝回环首屏！

import * as THREE from 'three';
import { BP, EV, FLAGSHIP_HOSTS, TAGLINE, REPO_URL } from '../timeline.js';
import { sat, lerp, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, rgba, shake, hash1, clamp } from '../gfx.js';
import { cinemaTitle, editorialLockup, bigBadge, sleekTag, anchoredHostTag, terminalPill, text, rr, measure } from '../ui.js';
import { makeCinemaSky, makeEnvMap, makeCinemaLights, makeStars, makeVoxelClouds, VoxelSparks, Dust, glowTexture, project } from '../world.js';
import { buildWindMace, buildLogo } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';

const W = 1920, H = 1080;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

const INSTALL_CMD = 'npx github:newstarbar/ModCrafting#release install --auto';

const FLAGSHIP_SPECS = [
  { pos: [-8.2, -3.2, 2.2],  col: PAL.gold,  uiX: 82,        uiY: 590, align: 'left'  }, // Claude Code (front-left)
  { pos: [8.2,  -3.2, 2.2],  col: '#7dd3fc', uiX: 1920 - 82, uiY: 590, align: 'right' }, // Cursor (front-right)
  { pos: [-9.8, -2.0, -5.0], col: PAL.green, uiX: 82,        uiY: 365, align: 'left'  }, // Codex (mid-left)
  { pos: [9.8,  -2.0, -5.0], col: '#d8b4fe', uiX: 1920 - 82, uiY: 365, align: 'right' }, // Gemini CLI (mid-right)
];

function addIm(parent, coords, geo, mat, shadow = true) {
  if (!coords.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, coords.length);
  coords.forEach(([x, y, z], i) => {
    _m.makeTranslation(x, y, z);
    im.setMatrixAt(i, _m);
  });
  im.castShadow = shadow;
  im.receiveShadow = true;
  parent.add(im);
  return im;
}

function buildSanctuaryPlatform(parent, boxGeo) {
  const matSlate = mcBlockMaterial('deepslate_brick', { roughness: 0.72 });
  const matStone = mcBlockMaterial('stone_brick', { roughness: 0.78 });
  const matObs = mcBlockMaterial('obsidian', { roughness: 0.36, metalness: 0.45 });
  const matGold = mcBlockMaterial('gold_block', { roughness: 0.24, metalness: 0.72 });
  const matCobble = mcBlockMaterial('cobble', { roughness: 0.90 });
  const matLantern = mcBlockMaterial('lantern', { emissiveIntensity: 1.55, roughness: 0.22 });

  const slate = [], stone = [], obs = [], gold = [], cobble = [], lanterns = [];
  const floorY = -4.2;

  // 1. 圆形浮空圣殿主平台（半径 12.5 格，带十字镶金神圣纹路 + 浮空岩底！）
  for (let x = -13; x <= 13; x++) {
    for (let z = -13; z <= 13; z++) {
      const r = Math.hypot(x, z);
      if (r > 12.6) continue;
      const isCross = (Math.abs(x) <= 1 || Math.abs(z) <= 1) && r >= 4.2 && r <= 10.6;
      const isRing = Math.abs(r - 11.4) < 0.75 || Math.abs(r - 6.2) < 0.55;
      if (isCross && (Math.abs(x) === 0 || Math.abs(z) === 0)) {
        gold.push([x, floorY, z]);
      } else if (isRing) {
        slate.push([x, floorY, z]);
      } else {
        stone.push([x, floorY, z]);
      }

      // 浮空岛锥形岩底（向下收束入云海，一眼就是纯正 MC 天空浮岛！）
      const underDepth = Math.max(1, Math.round((1.04 - r / 13.0) * 4.6 + hash1(x * 7.3 + z * 13.1) * 1.4));
      for (let dy = 1; dy <= underDepth; dy++) {
        (dy === 1 ? slate : cobble).push([x, floorY - dy, z]);
      }
    }
  }

  // 2. 中央抬升黑曜石镶金祭坛（半径 4.4，高出 1 格 + 四向石砖台阶）
  for (let x = -4; x <= 4; x++) {
    for (let z = -4; z <= 4; z++) {
      const r = Math.hypot(x, z);
      if (r > 4.4) continue;
      const isEdge = r > 3.5;
      if (isEdge && (Math.abs(x) <= 1 || Math.abs(z) <= 1)) {
        stone.push([x, floorY + 0.65, z]); // 四向入口台阶
      } else if (Math.abs(x) <= 1 && Math.abs(z) <= 1) {
        gold.push([x, floorY + 1.0, z]); // 中央 3×3 信标金座底层
      } else if (isEdge) {
        slate.push([x, floorY + 1.0, z]);
      } else {
        obs.push([x, floorY + 1.0, z]);
      }
    }
  }

  // 3. 外圈 8 盏 MC 暖光圣殿灯笼柱（照亮整座书架与石砖地面，温暖高贵！）
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * TAU + Math.PI / 8;
    const lx = Math.round(Math.cos(ang) * 11.2);
    const lz = Math.round(Math.sin(ang) * 11.2);
    slate.push([lx, floorY + 1.0, lz], [lx, floorY + 2.0, lz]);
    lanterns.push([lx, floorY + 3.0, lz]);
  }

  addIm(parent, slate, boxGeo, matSlate, true);
  addIm(parent, stone, boxGeo, matStone, true);
  addIm(parent, obs, boxGeo, matObs, true);
  addIm(parent, gold, boxGeo, matGold, true);
  addIm(parent, cobble, boxGeo, matCobble, false);
  addIm(parent, lanterns, boxGeo, matLantern, false);
}

function buildEnchantingCenterpiece(parent) {
  const g = new THREE.Group();
  const baseY = -2.7;

  // 1. 经典 MC 附魔台（黑曜石底 + 绯红绒布顶 + 青钻四角嵌饰）
  const enchantTable = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 1.35, 2.1),
    mcBlockMaterial('enchant_table', { roughness: 0.42, metalness: 0.25 }),
  );
  enchantTable.position.set(0, baseY + 0.68, 0);
  enchantTable.castShadow = true;
  enchantTable.receiveShadow = true;
  g.add(enchantTable);

  // 2. 漂浮在附魔台上的经典翻页魔法书（左右两页随节拍优雅开合！）
  const bookGroup = new THREE.Group();
  bookGroup.position.set(0, baseY + 1.95, 1.35);
  bookGroup.rotation.x = 0.42;
  const coverMat = new THREE.MeshStandardMaterial({ color: '#991b2e', roughness: 0.55, metalness: 0.15 });
  const pageMat = new THREE.MeshStandardMaterial({ color: '#fef3c7', emissive: '#ffd25a', emissiveIntensity: 0.45, roughness: 0.72 });
  const pageL = new THREE.Group();
  const cL = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 0.92), coverMat); cL.position.x = -0.34;
  const pL = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.84), pageMat); pL.position.set(-0.32, 0.06, 0);
  pageL.add(cL, pL);
  const pageR = new THREE.Group();
  const cR = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 0.92), coverMat); cR.position.x = 0.34;
  const pR = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.07, 0.84), pageMat); pR.position.set(0.32, 0.06, 0);
  pageR.add(cR, pR);
  bookGroup.add(pageL, pageR);
  g.add(bookGroup);

  // 3. 悬浮玻璃信标壳 + 旋转下界之星体素晶核（彻底告别廉价纯黄八面体！）
  const beaconCore = new THREE.Group();
  beaconCore.position.set(0, 1.85, 0);
  const starCube = new THREE.Mesh(
    new THREE.BoxGeometry(1.38, 1.38, 1.38),
    mcBlockMaterial('nether_star_core', { emissiveIntensity: 1.65, roughness: 0.15, metalness: 0.35 }),
  );
  const glassShell = new THREE.Mesh(
    new THREE.BoxGeometry(2.15, 2.15, 2.15),
    mcBlockMaterial('glass', { transparent: true, opacity: 0.42, roughness: 0.10, metalness: 0.15 }),
  );
  // 围绕下界之星的 8 枚金色体素微角饰
  const cornerMat = mcBlockMaterial('gold_block', { emissiveIntensity: 0.55, roughness: 0.22, metalness: 0.78 });
  const cornerGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const c = new THREE.Mesh(cornerGeo, cornerMat);
    c.position.set(sx * 1.06, sy * 1.06, sz * 1.06);
    glassShell.add(c);
  }
  beaconCore.add(starCube, glassShell);
  g.add(beaconCore);

  // 4. 经典 MC 信标冲天光柱（双层方柱，柔金+亮青，直入星海！）
  const beamH = 90;
  const beamInMat = new THREE.MeshBasicMaterial({ color: '#fff8dc', transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const beamOutMat = new THREE.MeshBasicMaterial({ color: '#ffd25a', transparent: true, opacity: 0.30, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const beamIn = new THREE.Mesh(new THREE.BoxGeometry(0.42, beamH, 0.42), beamInMat);
  beamIn.position.y = 1.85 + beamH / 2;
  const beamOut = new THREE.Mesh(new THREE.BoxGeometry(1.08, beamH, 1.08), beamOutMat);
  beamOut.position.y = 1.85 + beamH / 2;
  g.add(beamIn, beamOut);

  parent.add(g);
  return { group: g, bookGroup, pageL, pageR, beaconCore, starCube, glassShell, beamIn, beamOut, beamInMat, beamOutMat };
}

export const s5 = {
  id: 's5', from: 72, to: 88,
  init(env) {
    const scene = new THREE.Scene();
    const skyOpts = {
      zenith: '#03081a', mid: '#0b1d4a', horizon: '#214685', ground: '#050d22',
      haloColor: '#5c9eff', haloStrength: 0.42, sunDir: [-0.36, 0.42, -0.84],
      sunColor: '#e6f0ff', sunSize: 0.056, squareSun: 1.0,
    };
    const sky = makeCinemaSky('moon', skyOpts);
    scene.add(sky);
    scene.environment = makeEnvMap(env.renderer, 'moon', skyOpts);
    scene.fog = new THREE.FogExp2('#0b1a3d', 0.0046);

    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 1800);
    const stars = makeStars(1500, 420, 95);
    stars.material.uniforms.uScale.value = 0.80;
    stars.material.uniforms.uGain.value = 0.88;
    scene.add(stars);

    // 圣殿下方的柔美方块云海（承接天空世界观，彻底告别虚空网格！）
    const clouds = makeVoxelClouds({
      count: 26, y: -12.5, spread: 210, zMin: -190, zMax: 45,
      color: '#5a7cb8', emissive: '#233b72', emissiveIntensity: 0.35, opacity: 0.72, seed: 91,
    });
    scene.add(clouds);

    const lights = makeCinemaLights('moon', { shadow: true, shadowRange: 26 });
    lights.userData.hemi.intensity = 0.92;
    lights.userData.key.intensity = 2.45;
    lights.userData.key.color.set('#dcebff');
    lights.userData.key.position.set(-16, 26, 20);
    lights.userData.rim.intensity = 1.65;
    lights.userData.rim.color.set('#ffd27a');
    scene.add(lights);

    // 圣殿温暖灯笼池光（把书架彩色书脊、金块与石砖彻底照活！）
    const sanctuaryWarm = new THREE.PointLight('#ffbb55', 75, 42, 1.25);
    sanctuaryWarm.position.set(0, 2.2, 4.5);
    scene.add(sanctuaryWarm);
    const lanternPoolL = new THREE.PointLight('#ffaa44', 44, 28, 1.35);
    lanternPoolL.position.set(-9, 1.5, 4);
    const lanternPoolR = new THREE.PointLight('#7dd3fc', 44, 28, 1.35);
    lanternPoolR.position.set(9, 1.5, 4);
    scene.add(lanternPoolL, lanternPoolR);

    const flash = new THREE.PointLight('#ffd25a', 0, 160, 1.3);
    flash.position.set(0, 10, 10);
    scene.add(flash);

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);

    // ═══════════ 1. 浮空 MC 石砖镶金圣殿平台 + 中央附魔信标祭坛 ═══════════
    const sanctuary = new THREE.Group();
    sanctuary.position.set(0, 0, -1.0);
    buildSanctuaryPlatform(sanctuary, boxGeo);
    const centerpiece = buildEnchantingCenterpiece(sanctuary);
    scene.add(sanctuary);

    // ═══════════ 2. 经典 MC 附魔书架环阵（22 座真实书架方碑，稀疏通透绝不扎堆！） ═══════════
    const matShelf = mcBlockMaterial('bookshelf', { roughness: 0.72 });
    const matGold = mcBlockMaterial('gold_block', { roughness: 0.24, metalness: 0.72 });
    const matSlate = mcBlockMaterial('deepslate_brick', { roughness: 0.72 });
    const matObs = mcBlockMaterial('obsidian', { roughness: 0.36, metalness: 0.45 });
    const accentCols = [PAL.gold, '#7dd3fc', PAL.green, '#d8b4fe'];
    const offGemMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.45, metalness: 0.4 });
    const litGemMats = accentCols.map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2.2, roughness: 0.16 }));

    const bookshelves = [];
    const shelfCount = 22;
    for (let i = 0; i < shelfCount; i++) {
      // 后半圆双弧阶梯排布（只占后方半弧，正前方留出开阔朝圣视野！）
      const outer = i >= 10;
      const idx = outer ? i - 10 : i;
      const cnt = outer ? 12 : 10;
      const ang = lerp(-Math.PI * 0.66, Math.PI * 0.66, idx / (cnt - 1));
      const rad = outer ? 11.6 : 8.4;
      const baseY = outer ? -1.4 : -2.6;
      const pos = new THREE.Vector3(Math.sin(ang) * rad, baseY, -Math.cos(ang) * rad * 0.86 - 0.6);

      const sg = new THREE.Group();
      const shelf1 = new THREE.Mesh(new THREE.BoxGeometry(1.28, 1.28, 1.28), matShelf);
      shelf1.castShadow = true; shelf1.receiveShadow = true;
      const shelf2 = new THREE.Mesh(new THREE.BoxGeometry(1.28, 1.28, 1.28), matShelf);
      shelf2.position.y = 1.28; shelf2.castShadow = true; shelf2.receiveShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.22, 1.36), matGold);
      cap.position.y = 2.04;
      const runeGem = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), offGemMat);
      runeGem.position.y = 2.62;
      sg.add(shelf1, shelf2, cap, runeGem);
      sg.position.copy(pos);
      sg.lookAt(0, baseY, 0);
      sg.userData = {
        homeY: baseY,
        runeGem,
        litMat: litGemMats[i % 4],
        actBt: 72.35 + i * 0.18,
        worldTop: new THREE.Vector3(pos.x, baseY + 2.7, pos.z - 1.0),
      };
      sanctuary.add(sg);
      bookshelves.push(sg);
    }

    // ═══════════ 3. 四座旗舰 AI 宿主符文灯塔（Claude Code / Cursor / Codex / Gemini CLI） ═══════════
    const flagshipTowers = [];
    const beamGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 6);
    const beaconTargetLocal = new THREE.Vector3(0, 1.85, 0);

    FLAGSHIP_SPECS.forEach((sp, idx) => {
      const tg = new THREE.Group();
      const [tx, ty, tz] = sp.pos;
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.1, 1.7), matSlate);
      plinth.position.y = 0.55; plinth.castShadow = true; plinth.receiveShadow = true;
      const midShelf = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.45, 1.45), matShelf);
      midShelf.position.y = 1.82; midShelf.castShadow = true; midShelf.receiveShadow = true;
      const collar = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.36, 1.58), matObs);
      collar.position.y = 2.72;
      const goldCap = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.26, 1.25), matGold);
      goldCap.position.y = 3.04;

      const crystalMat = new THREE.MeshStandardMaterial({
        color: sp.col, emissive: sp.col, emissiveIntensity: 0.35, roughness: 0.14, metalness: 0.25,
      });
      const crystal = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.92, 0.92), crystalMat);
      crystal.position.y = 4.15;

      const haloRingMat = new THREE.MeshBasicMaterial({
        color: sp.col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.08, 8, 32), haloRingMat);
      haloRing.rotation.x = Math.PI / 2;
      haloRing.position.y = 4.15;

      tg.add(plinth, midShelf, collar, goldCap, crystal, haloRing);
      tg.position.set(tx, ty, tz);
      sanctuary.add(tg);

      // 旗舰灯塔水晶直连中央下界之星的柔美附魔光链
      const origin = new THREE.Vector3(tx, ty + 4.15, tz);
      const dir = beaconTargetLocal.clone().sub(origin);
      const bMat = new THREE.MeshBasicMaterial({
        color: sp.col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const linkBeam = new THREE.Mesh(beamGeo, bMat);
      linkBeam.position.copy(origin.clone().add(beaconTargetLocal).multiplyScalar(0.5));
      linkBeam.scale.set(1, dir.length(), 1);
      linkBeam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      sanctuary.add(linkBeam);

      flagshipTowers.push({
        group: tg, crystal, crystalMat, haloRing, haloRingMat, linkBeam, bMat,
        worldCrystal: new THREE.Vector3(tx, ty + 4.15, tz - 1.0),
        spec: sp,
        actBt: EV.hostBadges[idx],
        screenPos: [sp.uiX, sp.uiY],
      });
    });

    // ═══════════ 4. 经典 MC 附魔符文粒子流（从周围书架与灯塔弧线飞入中央附魔台！） ═══════════
    const runeCount = 110;
    const runeGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
    const runeMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    const runeInst = new THREE.InstancedMesh(runeGeo, runeMat, runeCount);
    const runeSeeds = Array.from({ length: runeCount }, (_, i) => {
      const fromTower = i < 32;
      const srcIdx = fromTower ? (i % 4) : (i % shelfCount);
      const col = fromTower ? FLAGSHIP_SPECS[srcIdx].col : accentCols[i % 4];
      return {
        fromTower,
        srcIdx,
        phase: hash1(i * 17.3 + 5.1),
        speed: 0.55 + hash1(i * 9.7) * 0.45,
        arcH: 1.6 + hash1(i * 23.1) * 2.6,
        swirl: (hash1(i * 11.3) - 0.5) * 2.2,
        col,
      };
    });
    const cTmp = new THREE.Color();
    runeSeeds.forEach((rs, i) => { cTmp.set(rs.col); runeInst.setColorAt(i, cTmp); });
    runeInst.instanceColor.needsUpdate = true;
    runeInst.frustumCulled = false;
    sanctuary.add(runeInst);

    // ═══════════ 5. PART B（80–88 拍）：风弹重锤凌空一击 + 官方 3D Logo（圣殿与星河继续托底！） ═══════════
    const mace = buildWindMace();
    mace.visible = false;
    scene.add(mace);

    const logo = buildLogo();
    logo.visible = false;
    scene.add(logo);

    const slamRingMat = new THREE.MeshBasicMaterial({ color: '#ffd25a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const slamRing = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.14, 12, 64), slamRingMat);
    slamRing.position.set(0, 7.6, 0);
    scene.add(slamRing);

    // 结尾 43.3–44.0s 回环首屏的星辉微环
    const loopRingMat = new THREE.MeshBasicMaterial({ color: '#66e0ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const loopRing = new THREE.Mesh(new THREE.TorusGeometry(5.5, 0.09, 10, 64), loopRingMat);
    loopRing.position.set(0, 7.4, 1.5);
    loopRing.visible = false;
    scene.add(loopRing);

    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#86b9fe', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    halo.scale.setScalar(50);
    halo.position.set(0, 7.6, -4);
    scene.add(halo);

    const sparks = new VoxelSparks(104, { seed: 99, size: 0.44 });
    scene.add(sparks.mesh);

    const dust = new Dust(200, { px: 240, max: 7.2, seed: 105 });
    scene.add(dust.points);

    scene.userData = {
      cam, stars, clouds, lights, sanctuaryWarm, flash,
      sanctuary, centerpiece, bookshelves, offGemMat, flagshipTowers,
      runeInst, runeSeeds, beaconTargetLocal,
      mace, logo, slamRing, slamRingMat, loopRing, loopRingMat, halo, sparks, dust,
    };
    env.s5 = scene;
  },

  frame(t, u, env) {
    const S = env.s5.userData;
    const {
      cam, stars, clouds, lights, sanctuaryWarm, flash,
      sanctuary, centerpiece, bookshelves, offGemMat, flagshipTowers,
      runeInst, runeSeeds, beaconTargetLocal,
      mace, logo, slamRing, slamRingMat, loopRing, loopRingMat, halo, sparks, dust,
    } = S;
    env.scene = env.s5; env.camera = cam;
    const bt = u / BP + 72;

    const converge = ein(sat((bt - EV.hostConverge) / 1.5), 2.1);
    const slamAge = (bt - EV.logoSlam) * BP;
    const slamP = decay(slamAge, 6.2);
    const finalPulse = decay((bt - EV.finalHit) * BP, 7.5);
    const isFinale = bt >= EV.logoSlam;

    // 1. 中央附魔台魔法书翻页 + 下界之星信标旋转 + 冲天光柱脉动（全程保持存活，定版时化作圣殿托底！）
    const flap = Math.sin(t * 4.2) * 0.22;
    centerpiece.bookGroup.position.y = -0.75 + Math.sin(t * 2.8) * 0.16;
    centerpiece.bookGroup.rotation.y = Math.sin(t * 0.9) * 0.18;
    centerpiece.pageL.rotation.z = -0.35 - flap;
    centerpiece.pageR.rotation.z = 0.35 + flap;

    centerpiece.starCube.rotation.set(t * 1.1, t * 1.65, t * 0.55);
    centerpiece.glassShell.rotation.set(Math.sin(t * 0.8) * 0.14, -t * 0.65, 0);
    const corePulse = 1 + Math.sin(t * 5.2) * 0.05 + converge * 0.26 + slamP * 0.32;
    centerpiece.beaconCore.scale.setScalar(corePulse);
    centerpiece.beamIn.rotation.y = t * 1.6;
    centerpiece.beamOut.rotation.y = -t * 1.0;
    centerpiece.beamInMat.opacity = (isFinale ? 0.42 : 0.78) + converge * 0.20 + slamP * 0.45;
    centerpiece.beamOutMat.opacity = (isFinale ? 0.20 : 0.32) + converge * 0.28 + slamP * 0.40;

    // 2. 22 座 MC 附魔书架方碑依次点亮微浮
    bookshelves.forEach((sg, i) => {
      const lit = bt >= sg.userData.actBt;
      const pop = lit ? backOut(sat((bt - sg.userData.actBt) / 0.34), 1.5) : 0;
      sg.position.y = sg.userData.homeY + pop * 0.52 + (lit ? Math.sin(t * 2.4 + i) * 0.12 : 0);
      sg.userData.runeGem.material = lit ? sg.userData.litMat : offGemMat;
      sg.userData.runeGem.rotation.set(t * 1.2 + i, t * 1.8, 0);
      sg.userData.runeGem.scale.setScalar(lit ? 1.18 : 0.72);
    });

    // 3. 四座旗舰 AI 宿主符文灯塔逐一亮起 + 附魔光链汇入中央信标
    flagshipTowers.forEach((tw, idx) => {
      const age = (bt - tw.actBt) * BP;
      const lit = age >= 0;
      const pop = lit ? backOut(sat(age / 0.22), 1.7) : 0;
      tw.crystal.rotation.set(t * 1.1 + idx, t * 1.9 + idx, 0);
      tw.crystal.position.y = 4.15 + Math.sin(t * 2.8 + idx) * 0.18 + pop * 0.24;
      tw.crystal.scale.setScalar(lit ? lerp(0.85, 1.22, pop) : 0.85);
      tw.crystalMat.emissiveIntensity = lit ? (2.3 + decay(age, 5) * 3.8) : 0.28;

      tw.haloRing.position.y = tw.crystal.position.y;
      tw.haloRing.rotation.z = t * 1.5;
      tw.haloRing.scale.setScalar(lit ? (1.0 + Math.sin(t * 4 + idx) * 0.10) : 0.001);
      tw.haloRingMat.opacity = lit ? (isFinale ? 0.28 : 0.76) : 0;

      tw.bMat.opacity = lit ? ((isFinale ? 0.18 : 0.48) + Math.sin(t * 6 + idx) * 0.08 + converge * 0.35) : 0;
    });

    // 4. 经典 MC 附魔符文粒子流（从点亮的书架与 4 座主灯塔划出优雅弧线涌入中央下界之星！）
    runeSeeds.forEach((rs, i) => {
      let active = false;
      let startPos;
      if (rs.fromTower) {
        const tw = flagshipTowers[rs.srcIdx];
        active = bt >= tw.actBt;
        startPos = tw.group.position.clone().add(new THREE.Vector3(0, 4.15, 0));
      } else {
        const sg = bookshelves[rs.srcIdx];
        active = bt >= sg.userData.actBt;
        startPos = sg.position.clone().add(new THREE.Vector3(0, 2.5, 0));
      }
      if (!active) {
        _p.set(0, -100, 0);
        _s.setScalar(0.0001);
        _m.compose(_p, _q.identity(), _s);
        runeInst.setMatrixAt(i, _m);
        return;
      }
      const f = (t * rs.speed * (1 + converge * 0.9) + rs.phase) % 1;
      const arc = Math.sin(f * Math.PI);
      _p.lerpVectors(startPos, beaconTargetLocal, eout(f, 1.25));
      _p.y += arc * rs.arcH;
      _p.x += arc * Math.cos(f * Math.PI * 2 + i) * rs.swirl * 0.45;
      _e.set(t * 2.5 + i, t * 3.1, t * 1.7);
      _q.setFromEuler(_e);
      const sc = arc * (rs.fromTower ? 1.35 : 0.95) * (isFinale ? 0.72 : 1.0);
      _s.setScalar(Math.max(0.0001, sc));
      _m.compose(_p, _q, _s);
      runeInst.setMatrixAt(i, _m);
    });
    runeInst.instanceMatrix.needsUpdate = true;

    // 5. 风弹重锤凌空一击 + 官方 3D Logo（悬于星夜圣殿正上方！）
    const swingIn = sat((bt - 79.3) / 0.70);
    const swingOut = sat((bt - 80.02) / 0.24);
    mace.visible = bt >= 79.3 && swingOut < 1;
    if (mace.visible) {
      const phi = bt < EV.logoSlam ? lerp(1.4, 0, ein(swingIn, 2.6)) : -ein(swingOut, 2) * 2.1;
      mace.scale.setScalar(0.50);
      mace.rotation.set(0.1, -0.2, Math.PI / 2 - phi);
      mace.position.set(
        lerp(14, 10.5, swingIn) + ein(swingOut, 2) * 32,
        lerp(24, 13.8, ein(swingIn, 2.6)) + ein(swingOut, 2) * 28,
        -0.5,
      );
      mace.userData.cap.emissiveIntensity = 2.2 + slamP * 5.2;
      mace.userData.vortexA.rotation.z = t * 7.5;
      mace.userData.vortexB.rotation.z = -t * 9.5;
    }

    logo.visible = isFinale;
    if (isFinale) {
      const pop = backOut(sat((bt - EV.logoSlam) / 0.42), 1.6);
      const sq = 1 - slamP * 0.14;
      const baseS = 1.18 * pop * (1 + finalPulse * 0.04);
      logo.scale.set(baseS * (2 - sq), baseS * sq, baseS);
      logo.position.set(0, 8.6 + Math.sin((bt - EV.logoSlam) * 1.6) * 0.18, 0.5);
      logo.rotation.set(0.02, Math.sin((bt - EV.logoSlam) * 0.7) * 0.08, 0);
      halo.position.set(0, 8.6, -4);
      halo.material.opacity = sat((bt - EV.logoSlam) / 0.3) * (0.28 + slamP * 0.30 + finalPulse * 0.16);

      const rp = sat(slamAge / 0.85);
      slamRing.visible = slamAge >= 0 && rp < 0.99;
      slamRing.position.set(0, 8.6, 0);
      slamRing.scale.setScalar(lerp(2.2, 22.0, eout(rp, 2.2)));
      slamRingMat.opacity = (1 - rp) * 0.88;

      // 末尾 43.3–44.0s（86.6–88.0 拍）微妙星辉回环聚拢，呼应首屏 00:00 传送门！
      const loopP = sat((bt - 86.6) / 1.35);
      loopRing.visible = loopP > 0.01;
      if (loopRing.visible) {
        loopRing.position.set(0, 8.2, 1.8);
        loopRing.scale.setScalar(lerp(2.6, 0.55, ein(loopP, 1.8)));
        loopRing.rotation.set(0.35, t * 1.4, t * 1.9);
        loopRingMat.opacity = Math.sin(loopP * Math.PI) * 0.65;
      }
    } else {
      slamRing.visible = false;
      loopRing.visible = false;
      halo.position.set(0, 2.2, -4);
      halo.material.opacity = 0.12 + converge * 0.28;
    }

    sparks.update(slamAge, [0, 8.6, 1.2], { dur: 1.35, colA: '#ffd25a', colB: '#7dd3fc', gravity: 18 });
    flash.intensity = slamP * 290 + finalPulse * 95;
    sanctuaryWarm.intensity = 72 + converge * 48 + slamP * 85;
    lights.userData.key.intensity = 2.45 + slamP * 1.1;

    // 6. 摄像机运动：Part A 庄严推镜巡礼星夜附魔圣殿 → Part B 优雅抬升让圣殿托起官方 3D Logo！
    const amp = slamP * 0.64 + finalPulse * 0.16;
    if (!isFinale) {
      const p = sat((bt - 72) / 8);
      cam.position.set(
        Math.sin(p * 0.72) * 2.2,
        lerp(7.2, 5.8, p) + converge * 2.4,
        lerp(27.8, 23.6, p) - converge * 2.6,
      );
      cam.fov = 40 + converge * 7;
      cam.lookAt(0, lerp(1.0, 2.6, converge), -1.0);
    } else {
      const settle = eout(sat((bt - EV.logoSlam) / 4.0), 2);
      cam.position.set(
        shake(t, 15) * amp,
        lerp(8.4, 7.6, settle) + shake(t, 16) * amp,
        lerp(31.8, 29.4, settle),
      );
      cam.fov = 40 - slamP * 2.4;
      cam.lookAt(shake(t, 17) * amp * 0.3, 5.5 + shake(t, 18) * amp * 0.3, 0);
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    // 实时投影 4 座旗舰灯塔顶端水晶屏幕坐标，用于精准拉出空间引导线！
    flagshipTowers.forEach((tw) => {
      tw.screenPos = project(cam, tw.worldCrystal.x, tw.worldCrystal.y, tw.worldCrystal.z);
    });

    clouds.userData.update(t);
    stars.rotation.y = t * 0.008;
    stars.material.uniforms.uTime.value = t;
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.05, r = 14 + c * 46;
      col.set(a > 0.45 ? '#ffd25a' : '#7dd3fc');
      const tw = 0.32 + 0.68 * hash1(i + Math.floor(t * 5));
      const yRise = ((d + t * 0.055) % 1) * 34 - 6;
      return [Math.cos(ang) * r, yRise, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.50 + b * 0.85];
    });
  },

  fx(t, u) {
    const bt = u / BP + 72;
    const converge = sat((bt - EV.hostConverge) / 1.5);
    const slamP = decay((bt - EV.logoSlam) * BP, 6.2);
    const fadeOut = sat((bt - EV.fadeOut) / 0.7);
    return {
      mb: bt >= 79.2 && bt <= 80.8 ? 8 : 3,
      ca: 0.18 + converge * 0.65 + slamP * 1.10,
      zoom: ein(converge, 2) * 0.18 + slamP * 0.18,
      flash: slamP * 0.22,
      flashCol: new THREE.Color('#fff6dc'),
      vig: 0.24,
      exposure: 1.08 + slamP * 0.10,
      sat: 1.12,
      warmth: 0.26,
      bloom: 0.34,
      streak: 0.15 + slamP * 0.42,
      fade: 1 - ein(fadeOut, 1.8),
    };
  },

  draw(ctx, t, u, env) {
    const S = env.s5.userData;
    const bt = u / BP + 72;

    if (bt < EV.logoSlam) {
      // 1. 左上角无框电影大字 + 右上角开放 MCP 轻标签（零遮挡中央星夜附魔圣殿与冲天信标！）
      editorialLockup(ctx, bt, {
        from: EV.s5TitleFrom,
        to: EV.s5TitleTo,
        title: '接入你的 AI 编程助手',
        subtitle: '原生 MCP 协议 · 一行命令无缝配置',
        accent: '#7dd3fc',
        position: 'top-left',
        titleSize: 60,
        subSize: 28,
      });

      const out = 1 - ein(sat((bt - EV.hostConverge) / 1.15), 2);
      const tagA = Math.min(expoOut(sat((bt - 72.3) / 0.35)), out);
      sleekTag(ctx, '开放 MCP · 47 项专业工具', 1920 - 68, 114, {
        align: 'right', accent: PAL.gold, alpha: tagA, size: 34,
      });

      // 2. 四枚带空间引导线的旗舰宿主铭牌（精准连线到对应 3D 符文灯塔水晶，绝不乱压画面！）
      if (out > 0.02) {
        FLAGSHIP_HOSTS.forEach((name, idx) => {
          const hb = EV.hostBadges[idx];
          const p = sat((bt - hb) / 0.30);
          if (p <= 0) return;
          const tw = S.flagshipTowers[idx];
          const sp = tw.spec;
          const tx = tw.screenPos ? clamp(tw.screenPos[0], 280, 1640) : (sp.align === 'left' ? 580 : 1340);
          const ty = tw.screenPos ? clamp(tw.screenPos[1], 220, 760) : sp.uiY;
          anchoredHostTag(ctx, sp.uiX, sp.uiY, tx, ty, name, {
            accent: sp.col,
            alpha: sat(p * 2.5) * out,
            scale: lerp(0.86, 1.0, backOut(p, 1.5)),
            align: sp.align,
          });
        });

        if (bt >= 76.2) {
          const bp = sat((bt - 76.2) / 0.35);
          bigBadge(ctx, 960, 962 + (1 - expoOut(bp)) * 20, '26+ 主流 AI 宿主 · 一键即用', {
            size: 40, padX: 38, h: 72, borderColor: rgba(PAL.gold, 0.85),
            fillColor: 'rgba(8, 14, 28, 0.86)', textColor: PAL.gold,
            alpha: sat(bp * 2.4) * out, scale: backOut(bp, 1.4), radius: 18,
          });
        }
      }
      return;
    }

    // ── PART B（80–88 拍）：高转化硬核开源品牌定版 + 开发者一键安装命令行！ ──
    const finalPulse = decay((bt - EV.finalHit) * BP, 7.5);

    // 底部柔和深蓝星夜托底渐变：让下方闪耀的星夜附魔圣殿与上方纯白文字完美分离、100% 锐利可读！
    const scrimA = sat((bt - EV.wordmarkLock + 0.25) / 0.55);
    if (scrimA > 0.01) {
      ctx.save();
      const fg = ctx.createLinearGradient(0, 560, 0, H);
      fg.addColorStop(0, 'rgba(3, 8, 22, 0)');
      fg.addColorStop(0.28, `rgba(3, 8, 22, ${(0.56 * scrimA).toFixed(4)})`);
      fg.addColorStop(0.70, `rgba(3, 8, 22, ${(0.76 * scrimA).toFixed(4)})`);
      fg.addColorStop(1, `rgba(3, 8, 22, ${(0.84 * scrimA).toFixed(4)})`);
      ctx.fillStyle = fg;
      ctx.fillRect(0, 560, W, H - 560);
      ctx.restore();
    }

    const wmP = sat((bt - EV.wordmarkLock) / 0.35);
    if (wmP > 0) {
      const e = backOut(wmP, 1.5);
      const sc = lerp(1.14, 1.0, e) * (1 + finalPulse * 0.028);
      const y = 648 + (1 - e) * 24;
      ctx.save();
      ctx.globalAlpha = sat(wmP * 2.4);
      ctx.translate(W / 2, y);
      ctx.scale(sc, sc);
      ctx.font = `900 106px ${FONT.wide}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const wMod = ctx.measureText('MOD').width;
      const wCraft = ctx.measureText('CRAFTING').width;
      const total = wMod + wCraft;
      ctx.shadowColor = 'rgba(4, 8, 20, 0.84)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
      const gMod = ctx.createLinearGradient(0, -54, 0, 54);
      gMod.addColorStop(0, '#fff3c4'); gMod.addColorStop(1, '#ffbd38');
      ctx.fillStyle = gMod;
      ctx.fillText('MOD', -total / 2, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillText('CRAFTING', -total / 2 + wMod, 0);
      ctx.restore();
    }

    const tgP = sat((bt - EV.taglineLock) / 0.35);
    if (tgP > 0) {
      cinemaTitle(ctx, TAGLINE, W / 2, 742 + (1 - expoOut(tgP)) * 16, {
        size: 52, color: '#edf4ff', alpha: sat(tgP * 2.2), ls: 8, shadowAlpha: 0.68, strokeWidth: 2.5,
      });
    }

    // 强记忆转化胶囊：「开源免费」翠绿芯片 + GitHub 仓库直达！
    const rpP = sat((bt - EV.repoLock) / 0.40);
    if (rpP > 0) {
      const a = sat(rpP * 2.2);
      const py = 804 + (1 - expoOut(rpP)) * 16;
      const chipText = '开源免费';
      const chipW = 188;
      const urlW = measure(ctx, REPO_URL, { size: 40, font: FONT.mono, weight: 700 });
      const pw = chipW + urlW + 96;
      const ph = 78;
      const px = (W - pw) / 2;

      ctx.save();
      ctx.globalAlpha = a;
      ctx.shadowColor = rgba(PAL.gold, 0.24 + finalPulse * 0.28);
      ctx.shadowBlur = 30;
      ctx.shadowOffsetY = 10;
      rr(ctx, px, py, pw, ph, 39);
      ctx.fillStyle = 'rgba(7, 14, 30, 0.90)'; ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      ctx.strokeStyle = rgba(PAL.gold, 0.80 + finalPulse * 0.20);
      ctx.lineWidth = 2.4; ctx.stroke();

      rr(ctx, px + 13, py + 12, chipW, ph - 24, 27);
      ctx.fillStyle = 'rgba(22, 163, 74, 0.24)'; ctx.fill();
      ctx.strokeStyle = rgba(PAL.green, 0.85); ctx.lineWidth = 1.8; ctx.stroke();
      text(ctx, chipText, px + 13 + chipW / 2, py + ph / 2 + 2, {
        size: 32, font: FONT.sans, weight: 900, color: PAL.green, align: 'center', base: 'middle', ls: 2,
      });

      text(ctx, REPO_URL, px + 13 + chipW + 32, py + ph / 2 + 2, {
        size: 40, font: FONT.mono, weight: 700, color: PAL.gold, align: 'left', base: 'middle',
      });
      ctx.restore();
    }

    // 开发者收藏钩子：一行命令即可安装（83.6 拍优雅淡入，带闪烁光标！）
    const cmdP = sat((bt - 83.6) / 0.42);
    if (cmdP > 0) {
      terminalPill(ctx, W / 2, 942 + (1 - expoOut(cmdP)) * 14, INSTALL_CMD, {
        alpha: sat(cmdP * 2.2),
        t: u,
      });
    }
  },
};
