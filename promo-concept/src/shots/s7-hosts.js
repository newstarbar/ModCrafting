// S7 HOSTS（第 25–28 小节，96–112 拍，45.0–52.5s）：
// 纯 3D 可视化重构（彻底删除终端、配置路径与密密麻麻小字）：
//   全屏 3D AI 宿主星环阵列（26 颗发光能量方块双环环绕）逐一点亮并发射激光束汇入中央巨型 3D 星辉长剑锻造祭坛
//   + 顶部 76px 巨字标题 + 4 枚 50px 核心 AI 宿主大徽章！

import * as THREE from 'three';
import { B, BP, EV } from '../timeline.js';
import { sat, lerp, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, hash1 } from '../gfx.js';
import { hud, glowText, caption, chip } from '../ui.js';
import { makeStars, makeBackdrop, makeLights, makeVoxelClouds, Dust, VoxelSparks } from '../world.js';
import { SWORD, SWORD_PAL, GEM, GEM_PAL, spriteMesh } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';

const HERO_BADGES = [
  { name: 'Claude Code', x: 310,  y: 360, bt: 97.5, col: '#ffd36b' },
  { name: 'Cursor',      x: 1610, y: 360, bt: 99.0, col: '#66f2ff' },
  { name: 'Codex',       x: 310,  y: 660, bt: 100.5, col: '#7ee08a' },
  { name: 'Gemini CLI',  x: 1610, y: 660, bt: 102.0, col: '#c88cff' },
];

export const s7 = {
  id: 's7', from: 96, to: 112,
  init(env) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2('#070d1d', 0.0042);
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#040712', bottom: '#0a1530', glow: '#152c5e' }));
    const stars = makeStars(950, 420, 81);
    stars.material.uniforms.uScale.value = 0.68;
    stars.material.uniforms.uGain.value = 0.58;
    scene.add(stars);
    const clouds = makeVoxelClouds({ count: 18, y: 34, spread: 230, zMin: -260, zMax: -115, color: '#94b8ec', opacity: 0.15, seed: 77 });
    scene.add(clouds);
    scene.add(makeLights({ keyI: 2.7, fillI: 1.35, ambI: 0.80 }));
    const dust = new Dust(120, { px: 220, max: 7 });
    scene.add(dust.points);

    // ── 中央巨型 3D 锻造祭坛 + 悬空星辉长剑 ──
    const hub = new THREE.Group();
    const bGeo = new THREE.BoxGeometry(1.85, 1.85, 1.85);
    const matCraft = mcBlockMaterial('crafting', { roughness: 0.76 });
    const matLapis = mcBlockMaterial('lapis_block', { roughness: 0.42, metalness: 0.18 });
    const matGold = mcBlockMaterial('gold_block', { roughness: 0.3, metalness: 0.35 });
    const matObs = mcBlockMaterial('obsidian', { roughness: 0.55 });

    const pedLayout = [
      [0, -3.2, 0, matCraft], [-1.85, -3.2, 0, matObs], [1.85, -3.2, 0, matObs],
      [0, -3.2, -1.85, matLapis], [0, -3.2, 1.85, matGold],
    ];
    pedLayout.forEach(([x, y, z, mat]) => {
      const m = new THREE.Mesh(bGeo, mat);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
      hub.add(m);
    });

    const sword = spriteMesh(SWORD, SWORD_PAL, { em: 0.65, emHot: 1.55, hot: 'wh' });
    sword.scale.setScalar(0.46);
    sword.position.set(0, 1.8, 0);
    hub.add(sword);

    const gemRing = new THREE.Group();
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU;
      const gm = spriteMesh(GEM, GEM_PAL, { em: 0.6, emHot: 1.35, hot: 'hwy' });
      gm.scale.setScalar(0.16);
      gm.position.set(Math.cos(a) * 3.8, 1.65 + Math.sin(a * 2) * 0.35, Math.sin(a) * 3.8);
      gemRing.add(gm);
    }
    hub.add(gemRing);

    // ── 26 颗 3D AI 宿主能量方块双环轨道 + 激光连线 ──
    const ringGroup = new THREE.Group();
    const nodeGeo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
    const matOff = new THREE.MeshStandardMaterial({ color: '#1b2848', roughness: 0.55, metalness: 0.25 });
    const nodeCols = ['#66f2ff', '#ffd36b', '#7ee08a', '#c88cff'];
    const litMats = nodeCols.map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.35, roughness: 0.25, metalness: 0.3 }));
    const nodes = [];
    const beams = [];
    const beamGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 6);
    for (let i = 0; i < 26; i++) {
      const outer = i >= 12;
      const idx = outer ? i - 12 : i;
      const cnt = outer ? 14 : 12;
      const ang = (idx / cnt) * TAU + (outer ? 0.2 : 0);
      const rad = outer ? 11.4 : 8.4;
      const ny = outer ? Math.sin(ang * 2) * 2.4 + 0.6 : Math.cos(ang * 2) * 1.5 + 1.2;
      const pos = new THREE.Vector3(Math.cos(ang) * rad, ny, Math.sin(ang) * rad * 0.68);
      const m = new THREE.Mesh(nodeGeo, matOff);
      m.position.copy(pos);
      m.userData = { litMat: litMats[i % 4], offMat: matOff, home: pos.clone(), actBt: 96.4 + i * 0.30 };
      ringGroup.add(m);
      nodes.push(m);

      // 能量连线指向剑心 (0, 1.8, 0)
      const bMat = new THREE.MeshBasicMaterial({ color: nodeCols[i % 4], transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const beam = new THREE.Mesh(beamGeo, bMat);
      const target = new THREE.Vector3(0, 1.8, 0);
      const mid = pos.clone().add(target).multiplyScalar(0.5);
      beam.position.copy(mid);
      const dir = target.clone().sub(pos);
      beam.scale.set(1, dir.length(), 1);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      ringGroup.add(beam);
      beams.push(beam);
    }
    ringGroup.position.z = -2.2;
    hub.add(ringGroup);
    scene.add(hub);

    const sparks = new VoxelSparks(52, { seed: 88, size: 0.34 });
    scene.add(sparks.mesh);

    scene.userData = { cam, stars, clouds, dust, hub, sword, gemRing, ringGroup, nodes, beams, sparks };
    env.s7 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, clouds, dust, hub, sword, gemRing, ringGroup, nodes, beams, sparks } = env.s7.userData;
    env.scene = env.s7; env.camera = cam;
    const bt = u / BP + 96;
    const imp = sat((bt - EV.hostImplode) / 1.0);
    const k = ein(imp, 2.4);

    hub.scale.setScalar(Math.max(0.001, (1 - k * 0.92)));
    ringGroup.rotation.y = (bt - 96) * 0.12 + k * 2.4;

    sword.rotation.y = Math.sin(t * (bt >= 104.5 ? 2.2 : 1.35)) * 0.55;
    sword.position.y = 1.8 + Math.sin(t * 2.8) * 0.32;
    gemRing.rotation.y = -t * 1.5;

    nodes.forEach((m, i) => {
      const lit = bt >= m.userData.actBt;
      m.material = lit ? m.userData.litMat : m.userData.offMat;
      const pop = lit ? backOut(sat((bt - m.userData.actBt) / 0.35), 1.8) : 0.72;
      m.scale.setScalar(pop);
      m.rotation.set(t * 0.9 + i, t * 1.2 + i, 0);
      beams[i].material.opacity = lit ? (0.24 + Math.sin(t * 6 + i) * 0.08) * (1 - k) : 0;
    });

    if (bt >= 104.5) {
      sparks.update(((bt - 104.5) % 2) * BP, [0, 1.8, 0], { dur: 0.9, colA: '#ffd36b', colB: '#66f2ff', gravity: 14 });
    } else {
      sparks.update(99, [0, -99, 0], { dur: 0.5 });
    }

    cam.position.set(Math.sin((bt - 96) * 0.08) * 3.5, 2.8, lerp(24.5, 21.8, sat((bt - 96) / 14)) - k * 5.0);
    cam.fov = 40 + k * 14;
    cam.lookAt(0, 0.8, 0);
    cam.updateProjectionMatrix();

    stars.rotation.y = t * 0.008; stars.material.uniforms.uTime.value = t;
    clouds.userData.update(t);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.04, r = 16 + c * 55;
      col.set(a > 0.7 ? '#ffd36b' : '#66f2ff');
      const tw = 0.25 + 0.55 * hash1(i + Math.floor(t * 5));
      return [Math.cos(ang) * r, (d - 0.5) * 30, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.45 + b * 0.75];
    });
  },

  fx(t, u) {
    const bt = u / BP + 96;
    const imp = sat((bt - EV.hostImplode) / 1.0);
    return { mb: 4, ca: 0.3 + imp * 1.4, zoom: ein(imp, 2) * 0.28, flash: ein(imp, 3) * 0.12, vig: 0.34, exposure: 1.06 };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 96;
    const imp = sat((bt - EV.hostImplode) / 0.8);
    const out = 1 - ein(imp, 2);

    if (out > 0.02) {
      glowText(ctx, '26+ AI 工具一键接入', 960, 146, { size: 74, font: FONT.display, color: PAL.ink, glow: '#66f2ff', align: 'center', blur: 18, alpha: out });

      HERO_BADGES.forEach((b) => {
        const p = sat((bt - b.bt) / 0.35);
        if (p <= 0) return;
        const sc = backOut(p, 1.8);
        ctx.save();
        ctx.translate(b.x, b.y); ctx.scale(sc, sc); ctx.translate(-b.x, -b.y);
        chip(ctx, b.x, b.y, b.name, {
          size: 50, font: FONT.sans, weight: 900, h: 88, padX: 36, alpha: p * out,
          color: b.col, textColor: PAL.ink, align: 'center', glow: decay((bt - b.bt) * BP, 7),
        });
        ctx.restore();
      });

      caption(ctx, t, 96.6, '开口即出可运行模组', { dur: 6.2 });
    }
    hud(ctx, t, { alpha: 0.75 * out });
  },
};
