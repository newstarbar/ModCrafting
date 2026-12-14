// S6 WORLD（第 21–24 小节，80–96 拍，37.5–45.0s）：
// 电影级“逐个 3D 特写 → 弧线丝滑飞跃 → 史诗全景”运镜重构 + 零小字标注（全部 >= 64px 巨字）：
//   80.0–82.8 特写 1：星辉长剑展台
//   82.8–86.0 弧线飞跃 → 特写 2：烟花苦力怕
//   86.0–89.0 弧线飞跃 → 特写 3：穿戴龙裔盔甲大剑的史蒂夫与体素工坊
//   89.0–91.8 弧线拉升 → 特写 4：末影龙与巨型星辉镐
//   91.8–96.0 史诗拉远 → 完整浮空岛生态全景！

import * as THREE from 'three';
import { B, BP } from '../timeline.js';
import { sat, lerp, smooth, eout, expoOut, TAU, PAL, FONT, hash1 } from '../gfx.js';
import { hud, glowText, caption } from '../ui.js';
import { makeStars, makeBackdrop, makeLights, makeVoxelClouds, Dust } from '../world.js';
import { SWORD, SWORD_PAL, GEM, GEM_PAL, spriteMesh, buildFireworkCreeper } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';
import { Island } from '../island.js';
import { createSteveRig } from '../assets3d/steve.ts';
import { attachArmor } from '../assets3d/armor.ts';
import { createDragonRig } from '../assets3d/dragon.ts';

// 5 个电影级运镜关键节点（带平滑驻留 + 弧线飞跃）
const CAM_STAGES = [
  { t0: 80.0, t1: 82.4, pos: [-13.4, 11.0, 14.8], look: [-7.8, 9.1, 6.2],  label: '星辉长剑',   col: '#86b9fe' },
  { t0: 83.4, t1: 85.4, pos: [14.6, 9.6, 15.6],   look: [6.8, 7.0, 5.8],   label: '烟花苦力怕', col: '#ff6b6b' },
  { t0: 86.4, t1: 88.4, pos: [4.6, 9.4, 8.6],     look: [0.2, 7.2, -3.2],  label: '龙裔工坊',   col: '#ffd36b' },
  { t0: 89.4, t1: 91.2, pos: [-12.2, 19.8, 19.0], look: [0.0, 16.0, -3.5], label: '末影龙生态', col: '#c88cff' },
  { t0: 92.4, t1: 96.0, pos: [14.5, 26.0, 58.0],  look: [0.0, 8.4, 0.0],   label: '完整模组世界', col: '#7ee08a' },
];

function evalCamTour(bt) {
  for (let i = 0; i < CAM_STAGES.length; i++) {
    const cur = CAM_STAGES[i];
    if (bt <= cur.t1) {
      // 在当前特写点位微微环绕呼吸
      const drift = (bt - cur.t0) * 0.45;
      return {
        pos: [cur.pos[0] + Math.sin(drift) * 0.7, cur.pos[1] + Math.cos(drift) * 0.25, cur.pos[2]],
        look: cur.look,
        label: cur.label,
        col: cur.col,
        labelAlpha: sat((bt - cur.t0 + 0.2) / 0.35),
      };
    }
    const nxt = CAM_STAGES[i + 1];
    if (nxt && bt < nxt.t0) {
      // 弧线丝滑飞跃到下一个特写（抛物线抬升 arcY + smoothstep 缓动）
      const f = smooth(sat((bt - cur.t1) / (nxt.t0 - cur.t1)));
      const arcY = Math.sin(f * Math.PI) * (i === 3 ? 4.5 : 3.2);
      const arcZ = Math.sin(f * Math.PI) * 3.8;
      return {
        pos: [
          lerp(cur.pos[0], nxt.pos[0], f),
          lerp(cur.pos[1], nxt.pos[1], f) + arcY,
          lerp(cur.pos[2], nxt.pos[2], f) + arcZ,
        ],
        look: [
          lerp(cur.look[0], nxt.look[0], f),
          lerp(cur.look[1], nxt.look[1], f),
          lerp(cur.look[2], nxt.look[2], f),
        ],
        label: f < 0.5 ? cur.label : nxt.label,
        col: f < 0.5 ? cur.col : nxt.col,
        labelAlpha: f < 0.5 ? 1 - f * 2 : (f - 0.5) * 2,
      };
    }
  }
  const last = CAM_STAGES[CAM_STAGES.length - 1];
  return { pos: last.pos, look: last.look, label: last.label, col: last.col, labelAlpha: 1 };
}

export const s6 = {
  id: 's6', from: 80, to: 96,
  init(env) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2('#08132a', 0.0036);
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#040814', bottom: '#0c1a38', glow: '#18346a' }));
    const stars = makeStars(1000, 420, 71);
    stars.material.uniforms.uScale.value = 0.7;
    stars.material.uniforms.uGain.value = 0.65;
    scene.add(stars);
    const clouds = makeVoxelClouds({ count: 20, y: 38, spread: 260, zMin: -280, zMax: -115, color: '#9cc0f2', opacity: 0.16, seed: 61 });
    scene.add(clouds);
    scene.add(makeLights({ keyI: 2.7, fillI: 1.35, ambI: 0.84 }));
    const dust = new Dust(110, { px: 220, max: 7 });
    scene.add(dust.points);

    const showcase = new THREE.Group();
    const island = new Island({ size: 26, seed: 3 });
    island.update(1);
    island.setProps({ water: 1, trees: 1, crystals: 1, pick: 1 }, 0);
    island.group.position.set(0, -4.4, 0);

    const clearZones = [
      { x: 0, z: -5.8, r: 6.5 },
      { x: -7.8, z: 6.2, r: 5.8 },
      { x: 6.8, z: 5.8, r: 6.2 },
      { x: -8.2, z: -3.4, r: 4.8 },
    ];
    island.trees.forEach((tg) => {
      const hit = clearZones.some((cz) => Math.hypot(tg.position.x - cz.x, tg.position.z - cz.z) < cz.r);
      if (hit) tg.visible = false;
    });

    island.pickHome.set(0, island.top + 10.6, 1.5);
    island.pickScale = 0.42;
    showcase.add(island.group);

    const bGeo = new THREE.BoxGeometry(1.4, 1.4, 1.4);
    const matPlank = mcBlockMaterial('oak_planks', { roughness: 0.82 });
    const matSpruce = mcBlockMaterial('spruce_planks', { roughness: 0.84 });
    const matGlass = mcBlockMaterial('glass', { roughness: 0.25, transparent: true, opacity: 0.75 });
    const matOre = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.58 });
    const matStone = mcBlockMaterial('stone', { roughness: 0.92 });
    const matBrick = mcBlockMaterial('stone_brick', { roughness: 0.8 });
    const matGold = mcBlockMaterial('gold_block', { roughness: 0.3, metalness: 0.35 });
    const matLamp = mcBlockMaterial('redstone_lamp_on', { emissiveIntensity: 0.65 });

    const cabin = new THREE.Group();
    for (let x = -2; x <= 2; x++) {
      for (let z = -1; z <= 1; z++) {
        for (let y = 0; y < 3; y++) {
          const isEdge = Math.abs(x) === 2 || Math.abs(z) === 1;
          if (!isEdge) continue;
          if (z === 1 && x === 0 && y < 2) continue;
          const isWin = y === 1 && Math.abs(x) === 1 && z === 1;
          const m = new THREE.Mesh(bGeo, isWin ? matGlass : matPlank);
          m.position.set(x * 1.4, y * 1.4, z * 1.4);
          m.castShadow = true;
          cabin.add(m);
        }
      }
    }
    for (let x = -2; x <= 2; x++) {
      for (let z = -1; z <= 1; z++) {
        const r1 = new THREE.Mesh(bGeo, matSpruce);
        r1.position.set(x * 1.4, 4.2, z * 1.4);
        cabin.add(r1);
      }
      const r2 = new THREE.Mesh(bGeo, matSpruce);
      r2.position.set(x * 1.4, 5.6, 0);
      cabin.add(r2);
    }
    const lamp = new THREE.Mesh(bGeo, matLamp); lamp.position.set(0, 2.8, 1.4); cabin.add(lamp);
    cabin.position.set(0, 4.2, -5.8);
    showcase.add(cabin);

    const steveRig = createSteveRig();
    steveRig.pickaxe.visible = false;
    steveRig.shadow.visible = false;
    const armorRig = attachArmor(steveRig);
    armorRig.setAll(1);
    showcase.add(steveRig.root);

    const dragonRig = createDragonRig();
    showcase.add(dragonRig.root);

    const ped1 = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.4, 2.4), matGold);
    ped1.position.set(-7.8, 4.4, 6.2); showcase.add(ped1);
    const sword = spriteMesh(SWORD, SWORD_PAL, { em: 0.6, emHot: 1.4, hot: 'wh' });
    sword.scale.setScalar(0.32); sword.position.set(-7.8, 8.8, 6.2);
    showcase.add(sword);

    const padGeo = new THREE.BoxGeometry(5.6, 0.8, 5.6);
    const creeperPad = new THREE.Mesh(padGeo, matBrick);
    creeperPad.position.set(6.8, 4.2, 5.8);
    creeperPad.receiveShadow = true;
    showcase.add(creeperPad);

    const fwCreeper = buildFireworkCreeper();
    fwCreeper.scale.setScalar(0.44);
    fwCreeper.position.set(6.8, 4.6, 5.8);
    showcase.add(fwCreeper);

    const rockShell = [
      [-9.6, 3.2, -3.4], [-9.6, 4.6, -3.4], [-8.2, 3.2, -4.8], [-6.8, 3.2, -4.8], [-8.2, 3.2, -2.0],
    ];
    rockShell.forEach(([x, y, z]) => {
      const sb = new THREE.Mesh(bGeo, matStone); sb.position.set(x, y, z); showcase.add(sb);
    });
    const oreVein = [
      [-8.2, 3.2, -3.4], [-8.2, 4.6, -3.4], [-6.8, 4.6, -3.4], [-8.2, 4.6, -2.0],
    ];
    oreVein.forEach(([x, y, z]) => {
      const ob = new THREE.Mesh(bGeo, matOre); ob.position.set(x, y, z); showcase.add(ob);
    });
    const gem = spriteMesh(GEM, GEM_PAL, { em: 0.65, emHot: 1.4, hot: 'hwy' });
    gem.scale.setScalar(0.24); gem.position.set(-7.8, 7.6, -3.2);
    showcase.add(gem);

    scene.add(showcase);
    scene.userData = { cam, stars, clouds, dust, island, showcase, sword, fwCreeper, gem, steveRig, armorRig, dragonRig };
    env.s6 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, clouds, dust, island, sword, fwCreeper, gem, steveRig, armorRig, dragonRig } = env.s6.userData;
    env.scene = env.s6; env.camera = cam;
    const bt = u / BP + 80;
    const p = sat((bt - 80) / 16);

    island.setProps({ water: 1, trees: 1, crystals: 1, pick: 1 }, t);

    sword.rotation.y = Math.sin(t * 1.55) * 0.52;
    sword.position.y = 8.8 + Math.sin(t * 2.5) * 0.32;
    gem.rotation.y = Math.sin(t * 1.65 + 1.0) * 0.55;
    gem.position.y = 7.6 + Math.cos(t * 2.6) * 0.30;

    const px = 6.8 + Math.sin(t * 0.9) * 1.0;
    const pz = 5.8 + Math.cos(t * 0.9) * 0.75;
    const vx = Math.cos(t * 0.9) * 1.0;
    const vz = -Math.sin(t * 0.9) * 0.75;
    fwCreeper.position.set(px, 4.6 + Math.abs(Math.sin(t * 5.0)) * 0.10, pz);
    fwCreeper.rotation.y = Math.atan2(vx, vz);
    fwCreeper.rotation.z = Math.sin(t * 5.0) * 0.04;
    if (fwCreeper.userData.sparkTip) {
      fwCreeper.userData.sparkTip.rotation.y = t * 4;
      fwCreeper.userData.sparkTip.scale.setScalar(0.85 + Math.sin(t * 14) * 0.28);
    }

    steveRig.update({
      x: 0.3, y: 4.1, z: -2.4,
      yaw: 0.18 + Math.sin(t * 0.9) * 0.18,
      scale: 1.58,
      bob: Math.sin(t * 2.2) * 0.04,
      headYaw: Math.sin(t * 1.2) * 0.14,
      face: 'confident',
      cape: true,
      capeWave: 0.55,
      armR: { swing: -0.45 + Math.sin(t * 1.8) * 0.08, bend: 0.35, spread: 0.18 },
      armL: { swing: 0.15, bend: 0.2, spread: 0.12 },
    }, t);
    armorRig.update(t);

    const dAng = lerp(-0.85, 0.95, p);
    const dR = 15.5;
    const dx = Math.sin(dAng) * dR;
    const dz = -Math.cos(dAng) * dR * 0.62 - 6.8;
    const dy = 16.8 + Math.sin(t * 1.9) * 1.0;
    const tangX = Math.cos(dAng) * dR;
    const tangZ = Math.sin(dAng) * dR * 0.62;
    dragonRig.update({
      x: dx, y: dy, z: dz,
      yaw: Math.atan2(tangX, tangZ) + Math.PI,
      scale: 1.55,
      flap: Math.sin(t * 3.8),
      wingSpread: 0.85,
      bodyRoll: -0.22,
      bodyPitch: 0.06,
      neckPitch: -0.15,
      headPitch: -0.1,
      jaw: 0.22 + Math.max(0, Math.sin(t * 1.6)) * 0.38,
      tailAmp: 0.65,
      tailCurl: 0.35,
      glow: 0.95,
    }, t);

    // 电影级逐个特写 → 弧线飞跃 → 全景运镜
    const tour = evalCamTour(bt);
    cam.position.set(tour.pos[0], tour.pos[1], tour.pos[2]);
    cam.fov = bt >= 92.0 ? 38 : 40;
    cam.lookAt(tour.look[0], tour.look[1], tour.look[2]);
    cam.updateProjectionMatrix();

    stars.rotation.y = t * 0.008; stars.material.uniforms.uTime.value = t;
    clouds.userData.update(t);
    dust.update((i, a, b, c, d, col) => {
      const a2 = a * TAU + t * 0.04, r = 18 + c * 60;
      col.set(a > 0.72 ? '#ffd36b' : a > 0.56 ? '#a855f7' : '#86b9fe');
      const tw = 0.25 + 0.55 * hash1(i + Math.floor(t * 5));
      return [Math.cos(a2) * r, (d - 0.15) * 34, Math.sin(a2) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.45 + b * 0.8];
    });
  },

  fx() {
    return { mb: 4, ca: 0.28, zoom: 0.02, flash: 0, vig: 0.34, exposure: 1.06 };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 80;
    const tour = evalCamTour(bt);

    // 极简单个 76px 巨字标题随特写丝滑切换（零小字标注卡片！）
    if (tour.labelAlpha > 0.02) {
      glowText(ctx, tour.label, 960, 108, {
        size: 76, font: FONT.display, color: PAL.ink, glow: tour.col, align: 'center', blur: 18, alpha: tour.labelAlpha,
      });
    }

    if (bt >= 92.4) {
      caption(ctx, t, 92.5, '47 工具 · 30 目标 · 完整生态', { dur: 3.2 });
    }

    hud(ctx, t, { alpha: 0.72 });
  },
};
