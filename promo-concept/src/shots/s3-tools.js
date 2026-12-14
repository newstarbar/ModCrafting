// S3 MULTIVERSE MATRIX（48–60 拍，24.0–30.0s，Drop #2 前半）：
// 黄金黄昏天穹 · 3 加载器天空圣道（左 Fabric / 中 NeoForge / 右 Forge）× 10 座巨型版本石拱门（1.20.1 → 26.3）
// 两侧穿插 3 组代表生态切片（森林 / 下界熔炉 / 末地黑曜石塔），彻底告别无名麻将方块与 3 秒空转黑线！

import * as THREE from 'three';
import { BP, VERSIONS } from '../timeline.js';
import { sat, lerp, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { cinemaTitle } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeVoxelClouds, Dust, WarpLines } from '../world.js';
import { mcBlockMaterial } from '../textures.js';

const ARCH_SP = 24;
const LANE_XS = [-8.4, 0, 8.4]; // 左 Fabric / 中 NeoForge / 右 Forge

export const s3 = {
  id: 's3', from: 48, to: 60,
  init(env) {
    const scene = new THREE.Scene();
    const sky = makeCinemaSky('sunset');
    scene.add(sky);
    scene.fog = new THREE.FogExp2('#6e4b62', 0.0052);

    const cam = new THREE.PerspectiveCamera(44, 16 / 9, 0.1, 1800);
    const clouds = makeVoxelClouds({
      count: 24, y: 36, spread: 260, zMin: -320, zMax: 20,
      color: '#ffd7b0', emissive: '#ff9650', emissiveIntensity: 0.35, opacity: 0.88, seed: 47,
    });
    scene.add(clouds);
    scene.add(makeCinemaLights('sunset', { shadow: false }));
    // 正面暖色补光：照亮 10 座版本拱门正面金砖与深板岩纹理，告别纯黑剪影！
    const frontWarm = new THREE.DirectionalLight('#ffd8a8', 1.75);
    frontWarm.position.set(6, 14, 34);
    scene.add(frontWarm);

    const matStone = mcBlockMaterial('deepslate_brick', { roughness: 0.72, metalness: 0.14 });
    const matGold = mcBlockMaterial('gold_block', { roughness: 0.25, metalness: 0.55 });
    const matObs = mcBlockMaterial('obsidian', { roughness: 0.55, metalness: 0.18 });
    const matFabric = new THREE.MeshStandardMaterial({ color: '#ffd25a', emissive: '#f59e0b', emissiveIntensity: 1.4, roughness: 0.25, metalness: 0.4 });
    const matNeo = new THREE.MeshStandardMaterial({ color: '#60d6ff', emissive: '#0ea5e9', emissiveIntensity: 1.25, roughness: 0.28, metalness: 0.35 });
    const matForge = new THREE.MeshStandardMaterial({ color: '#ff944d', emissive: '#ea580c', emissiveIntensity: 1.2, roughness: 0.28, metalness: 0.35 });
    const matDim = new THREE.MeshStandardMaterial({ color: '#2b3552', roughness: 0.75, metalness: 0.15 });
    const laneMats = [matFabric, matNeo, matForge];

    // 3 条并行悬空天空圣道（延伸至 10 座版本拱门尽头）
    const roadLen = ARCH_SP * 12;
    const roadGeo = new THREE.BoxGeometry(4.4, 0.8, roadLen);
    const railGeo = new THREE.BoxGeometry(0.32, 0.32, roadLen);
    LANE_XS.forEach((lx, li) => {
      const road = new THREE.Mesh(roadGeo, matStone);
      road.position.set(lx, -3.2, -roadLen * 0.45);
      scene.add(road);
      for (const sx of [-2.05, 2.05]) {
        const rail = new THREE.Mesh(railGeo, laneMats[li]);
        rail.position.set(lx + sx, -2.65, -roadLen * 0.45);
        scene.add(rail);
      }
    });

    // 10 座巨型版本石拱门（每座含 3 条加载器能量灯柱：Fabric 前 8 里程碑真实编译验证呈炽金，其余呈晶蓝/暖橙）
    const arches = [];
    const pillarGeo = new THREE.BoxGeometry(1.8, 13.5, 1.8);
    const beamGeo = new THREE.BoxGeometry(27.0, 1.8, 1.8);
    const orbGeo = new THREE.BoxGeometry(1.9, 1.9, 1.9);

    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      const isHero = VERSIONS[i] === '1.21.4';
      const frameMat = isHero ? matGold : matStone;

      // 拱门外双立柱与横梁
      const pl = new THREE.Mesh(pillarGeo, frameMat); pl.position.set(-13.2, 3.4, 0); g.add(pl);
      const pr = new THREE.Mesh(pillarGeo, frameMat); pr.position.set(13.2, 3.4, 0); g.add(pr);
      const top = new THREE.Mesh(beamGeo, frameMat); top.position.set(0, 10.6, 0); g.add(top);

      // 3 条加载器光核节点（位于每条航道正上方拱顶处）
      const orbs = LANE_XS.map((lx, li) => {
        // 严格对齐产品真实边界：NeoForge 无 1.20.1
        const valid = !(li === 1 && i === 0);
        const m = new THREE.Mesh(orbGeo, matDim);
        m.position.set(lx, 8.6, 0.4);
        m.visible = valid;
        m.userData = { litMat: laneMats[li], dimMat: matDim, isVerified: li === 0 && i <= 7 };
        g.add(m);
        return m;
      });

      // 两侧穿插 3 组代表 Minecraft 生态微缩峰（主世界橡树 / 下界炽热熔岩塔 / 末地黑曜石水晶柱）
      if (i === 1 || i === 4 || i === 7) {
        const biomeKind = i === 1 ? 'overworld' : i === 4 ? 'nether' : 'end';
        const makeSidePeak = (side) => {
          const pk = new THREE.Group();
          const baseMat = biomeKind === 'overworld' ? mcBlockMaterial('grass')
            : biomeKind === 'nether' ? mcBlockMaterial('nether_brick')
              : mcBlockMaterial('end_stone');
          const accMat = biomeKind === 'overworld' ? mcBlockMaterial('leaves')
            : biomeKind === 'nether' ? mcBlockMaterial('magma', { emissiveIntensity: 0.9 })
              : matObs;
          const plat = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 8), baseMat);
          plat.position.set(0, -1.5, 0); pk.add(plat);
          if (biomeKind === 'overworld') {
            const tr = new THREE.Mesh(new THREE.BoxGeometry(1.6, 6.5, 1.6), mcBlockMaterial('oak_log'));
            tr.position.set(0, 3.2, 0); pk.add(tr);
            const lf = new THREE.Mesh(new THREE.BoxGeometry(5.6, 4.2, 5.6), accMat);
            lf.position.set(0, 7.6, 0); pk.add(lf);
          } else if (biomeKind === 'nether') {
            const tow = new THREE.Mesh(new THREE.BoxGeometry(3.2, 10.5, 3.2), baseMat);
            tow.position.set(0, 5.0, 0); pk.add(tow);
            const lava = new THREE.Mesh(new THREE.BoxGeometry(1.8, 7.5, 3.6), accMat);
            lava.position.set(0, 4.5, 0); pk.add(lava);
          } else {
            const spire = new THREE.Mesh(new THREE.BoxGeometry(3.0, 14.0, 3.0), accMat);
            spire.position.set(0, 6.8, 0); pk.add(spire);
            const crys = new THREE.Mesh(new THREE.OctahedronGeometry(1.5, 0), new THREE.MeshStandardMaterial({ color: '#f0abfc', emissive: '#c026d3', emissiveIntensity: 1.8 }));
            crys.position.set(0, 15.6, 0); pk.add(crys);
          }
          pk.position.set(side * 22.5, -2.0, -4);
          return pk;
        };
        g.add(makeSidePeak(-1), makeSidePeak(1));
      }

      g.position.set(0, 0, -i * ARCH_SP - 16);
      g.userData = { orbs, index: i };
      scene.add(g);
      arches.push(g);
    }

    const warp = new WarpLines(460, 29);
    scene.add(warp.lines);
    const dust = new Dust(140, { px: 220, max: 6, seed: 63 });
    scene.add(dust.points);

    scene.userData = { cam, clouds, arches, warp, dust };
    env.s3 = scene;
  },

  frame(t, u, env) {
    const { cam, clouds, arches, warp, dust } = env.s3.userData;
    env.scene = env.s3; env.camera = cam;
    const bt = u / BP + 48;
    const p = sat((bt - 48) / 12);

    // 丝滑高速穿行 10 座拱门（48..58 拍均匀飞穿，58..60 拍在黄金拱门尽头壮丽升空！）
    const travel = bt < 58
      ? (bt - 48) * ARCH_SP
      : 10 * ARCH_SP - 16 + ein(sat((bt - 58) / 2), 1.8) * 18;
    const z = 4 - travel;
    const curIdx = Math.min(9, Math.max(0, Math.floor(bt - 48)));
    const surge = sat((bt - 57.5) / 2.5);

    const amp = 0.04 + surge * 0.18;
    cam.position.set(
      Math.sin(p * Math.PI * 2) * 2.4 + shake(t, 11) * amp,
      2.6 + Math.sin(p * Math.PI) * 1.4 + surge * 4.5 + shake(t, 12) * amp,
      z,
    );
    cam.fov = 44 + decay(((bt - 48) % 1) * BP, 9) * 1.8 + surge * 18;
    cam.lookAt(0, 3.2 + surge * 2.0, z - 36);
    cam.updateProjectionMatrix();

    // 随摄像机飞近波浪点亮拱门节点
    arches.forEach((g, i) => {
      const lit = bt >= 48 + i - 0.65;
      const age = Math.max(0, bt - (48 + i - 0.65));
      const pop = lit ? backOut(sat(age / 0.35), 1.6) : 0.72;
      g.userData.orbs.forEach((orb) => {
        if (!orb.visible) return;
        orb.material = lit ? orb.userData.litMat : orb.userData.dimMat;
        orb.scale.setScalar(pop * (orb.userData.isVerified ? 1.15 : 0.92));
        orb.rotation.set(t * 1.5 + i, t * 2.0 + i, 0);
      });
    });

    const len = 5 + surge * 26;
    const gain = 0.35 + surge * 0.55;
    warp.update((i, a, b, c, d) => {
      const ang = a * TAU;
      const rad = 12 + b * 24;
      const lz = z - 10 - ((c * 150 + t * (45 + surge * 130)) % 150);
      const gold = d > 0.52;
      return [Math.cos(ang) * rad, Math.sin(ang) * rad + 4, lz, len, (gold ? 1.0 : 0.45) * gain, (gold ? 0.80 : 0.75) * gain, (gold ? 0.36 : 1.0) * gain];
    });

    clouds.userData.update(t);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.05, r = 14 + c * 42;
      col.set(a > 0.5 ? '#ffd25a' : '#7cc4ff');
      const tw = 0.3 + 0.6 * hash1(i + Math.floor(t * 6));
      return [Math.cos(ang) * r, (d - 0.2) * 26, z - 14 - b * 60, col.r * tw, col.g * tw, col.b * tw, 0.45 + b * 0.7];
    });
  },

  fx(t, u) {
    const bt = u / BP + 48;
    const surge = sat((bt - 57.5) / 2.5);
    const outDark = ein(sat((bt - 59.3) / 0.7), 2);
    return {
      mb: 4 + Math.round(surge * 3),
      ca: 0.25 + surge * 0.85,
      zoom: surge * 0.24,
      flash: decay((bt - 48) * BP, 10) * 0.14,
      vig: 0.22 + surge * 0.18,
      exposure: 1.05 - outDark * 0.35,
      sat: 1.14,
      warmth: 0.85,
      bloom: 0.30,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 48;
    const curIdx = Math.min(9, Math.max(0, Math.floor(bt - 48)));

    if (bt < 57.8) {
      const a = Math.min(sat((bt - 48) / 0.3), sat((57.8 - bt) / 0.35));
      // 顶部极简大版本数字（88px Unbounded Heavy）
      cinemaTitle(ctx, `MC ${VERSIONS[curIdx]}`, 960, 126, {
        size: 88, font: FONT.wide, color: curIdx === 4 ? PAL.gold : PAL.ink, alpha: a, ls: 3, strokeWidth: 4,
      });
      // 三大加载器洁净横排标识（与下方 3 条天空圣道严格垂直对齐！）
      const labels = [
        { name: 'Fabric', x: 540, col: PAL.gold },
        { name: 'NeoForge', x: 960, col: '#7dd3fc' },
        { name: 'Forge', x: 1380, col: '#ffaa5e' },
      ];
      labels.forEach((l) => {
        cinemaTitle(ctx, l.name, l.x, 938, {
          size: 58, font: FONT.wide, color: l.col, alpha: a * 0.96, ls: 2, strokeWidth: 4,
        });
      });
    } else {
      // 57.8..60 拍：30 目标收束强印，直切 S4 月夜实机决战！
      const p = sat((bt - 57.8) / 0.35);
      const out = sat((60 - bt) / 0.35);
      cinemaTitle(ctx, '30 目标 · 全系覆盖', 960, 540, {
        size: 96, color: PAL.gold, alpha: Math.min(expoOut(p), out), scale: lerp(1.12, 1, expoOut(p)), ls: 5, strokeWidth: 5,
      });
    }
  },
};
