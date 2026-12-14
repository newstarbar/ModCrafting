// S4 WARP（第 13–16 小节，48–64 拍，22.5–30.0s）：
// 真实演示 2 —— 流动 MC 传送门旋涡材质 + 10 代 MC 版本【10 种完全不重复的模组展示物】+ 烟花苦力怕（脚底贴合绝不穿模）+ 锐利加载弹窗！

import * as THREE from 'three';
import { B, BP, VERSIONS } from '../timeline.js';
import { sat, lerp, smooth, eout, expoOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { hud, text, glowText, caption, rr, dot } from '../ui.js';
import { makeStars, makeBackdrop, makeLights, Dust, WarpLines } from '../world.js';
import {
  PICKAXE, PICK_PAL, SWORD, SWORD_PAL, GEM, GEM_PAL,
  BATTLE_AXE, AXE_PAL, STAR_WAND, WAND_PAL, STAR_SHIELD, SHIELD_PAL, STAR_POTION, POTION_PAL,
  spriteMesh, buildFireworkCreeper,
} from '../vox.js';
import { mcBlockMaterial, mcTexture } from '../textures.js';

const SP = 24, FRONT = 17;
const PORTAL_W = 11.4, PORTAL_H = 7.2;

// 10 代 MC 版本 × 10 种完全不重复的模组实体/物品/方块/祭坛展示！
const BIOME_SPECS = [
  { ver: '1.20.1',  tag: 'FABRIC · FORGE',    floor: 'grass',         accent: 'oak_log',          prop: 'pick',             col: '#7ee08a' },
  { ver: '1.20.4',  tag: 'FABRIC · NEOFORGE', floor: 'cobble',        accent: 'furnace',          prop: 'sword',            col: '#86b9fe' },
  { ver: '1.20.6',  tag: 'DATA COMPONENTS',   floor: 'sand',          accent: 'gold_block',       prop: 'gem',              col: '#ffd36b' },
  { ver: '1.21.1',  tag: 'FABRIC · NEOFORGE', floor: 'stone_brick',   accent: 'crafting',         prop: 'firework_creeper', col: '#ff6b6b' },
  { ver: '1.21.4',  tag: 'OBSERVER V2 实测',  floor: 'grass',         accent: 'starlight_ore',    prop: 'ore_cluster',      col: '#ffd36b' },
  { ver: '1.21.5',  tag: 'FABRIC · NEOFORGE', floor: 'spruce_planks', accent: 'redstone_lamp_on', prop: 'axe',              col: '#86b9fe' },
  { ver: '1.21.8',  tag: 'FABRIC · NEOFORGE', floor: 'snow',          accent: 'lapis_block',      prop: 'wand',             col: '#e879f9' },
  { ver: '1.21.11', tag: 'FABRIC · NEOFORGE', floor: 'obsidian',      accent: 'starlight_ore',    prop: 'shield',           col: '#60a5fa' },
  { ver: '26.1',    tag: 'NEXT-GEN TARGET',   floor: 'stone_brick',   accent: 'gold_block',       prop: 'potion',           col: '#f472b6' },
  { ver: '26.3',    tag: 'NEXT-GEN TARGET',   floor: 'grass',         accent: 'starlight_ore',    prop: 'altar',            col: '#ffd36b' },
];

function camZ(bt) {
  if (bt < 58) {
    const i = Math.floor(bt - 48), p = bt - 48 - i;
    return -SP * (i - 1 + eout(Math.min(1, p / 0.35), 3)) - p * 1.4;
  }
  const q = bt - 58;
  return -SP * 10 - SP * (1.8 * q + 1.1 * q * q);
}

export const s4 = {
  id: 's4', from: 48, to: 64,
  init(env) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2('#050a18', 0.0045);
    const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 1800);
    scene.add(makeBackdrop({ top: '#03050c', bottom: '#070e22', glow: '#10224a' }));
    const stars = makeStars(1000, 420, 51);
    stars.material.uniforms.uScale.value = 0.7;
    stars.material.uniforms.uGain.value = 0.65;
    scene.add(stars);
    scene.add(makeLights({ keyI: 2.6, fillI: 1.25, ambI: 0.82 }));
    const warp = new WarpLines(680, 17);
    scene.add(warp.lines);
    const dust = new Dust(110, { px: 220, max: 7 });
    scene.add(dust.points);

    const blkGeo = new THREE.BoxGeometry(1.15, 1.15, 1.15);
    const matObs = mcBlockMaterial('obsidian', { roughness: 0.55, metalness: 0.12 });
    const matGold = mcBlockMaterial('gold_block', { roughness: 0.3, metalness: 0.35 });
    const matOre = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.55 });
    const matLapis = mcBlockMaterial('lapis_block', { roughness: 0.4, metalness: 0.2 });

    const swirlTex = mcTexture('portal_swirl');
    swirlTex.wrapS = THREE.RepeatWrapping;
    swirlTex.wrapT = THREE.RepeatWrapping;

    const FLOOR_TOP_Y = -2.1 + 1.15 / 2; // = -1.525

    const portals = BIOME_SPECS.map((sp, i) => {
      const g = new THREE.Group();
      const frameMat = sp.ver === '1.21.4' || sp.ver.startsWith('26') ? matGold : matObs;

      for (let x = -5; x <= 5; x++) {
        const topB = new THREE.Mesh(blkGeo, frameMat); topB.position.set(x * 1.15, PORTAL_H / 2, 0); g.add(topB);
        const botB = new THREE.Mesh(blkGeo, frameMat); botB.position.set(x * 1.15, -PORTAL_H / 2, 0); g.add(botB);
      }
      for (let y = -2; y <= 2; y++) {
        const lB = new THREE.Mesh(blkGeo, frameMat); lB.position.set(-5 * 1.15, y * 1.15, 0); g.add(lB);
        const rB = new THREE.Mesh(blkGeo, frameMat); rB.position.set(5 * 1.15, y * 1.15, 0); g.add(rB);
      }

      const swirlMat = new THREE.MeshBasicMaterial({
        map: swirlTex,
        color: sp.col,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const portalPlane = new THREE.Mesh(new THREE.PlaneGeometry(PORTAL_W - 1.1, PORTAL_H - 1.1), swirlMat);
      portalPlane.position.z = -3.4;
      g.add(portalPlane);

      const dio = new THREE.Group();
      const floorMat = mcBlockMaterial(sp.floor, { roughness: 0.8 });
      const accMat = mcBlockMaterial(sp.accent, { emissiveIntensity: sp.accent === 'starlight_ore' || sp.accent === 'redstone_lamp_on' ? 0.42 : 0.14 });
      for (let gx = -2; gx <= 2; gx++) {
        for (let gz = -1; gz <= 1; gz++) {
          const tb = new THREE.Mesh(blkGeo, (gx === 0 && gz === 0) ? accMat : floorMat);
          tb.position.set(gx * 1.15, -2.1, gz * 1.15);
          dio.add(tb);
        }
      }
      const p1 = new THREE.Mesh(blkGeo, accMat); p1.position.set(-2.3, -0.95, -1.15); dio.add(p1);
      const p2 = new THREE.Mesh(blkGeo, accMat); p2.position.set(2.3, -0.95, -1.15); dio.add(p2);

      let hero;
      if (sp.prop === 'pick') {
        hero = spriteMesh(PICKAXE, PICK_PAL, { em: 0.45, emHot: 1.2, hot: 'hyw' });
        hero.scale.setScalar(0.32); hero.position.set(0, 0.85, 0);
      } else if (sp.prop === 'sword') {
        hero = spriteMesh(SWORD, SWORD_PAL, { em: 0.45, emHot: 1.2, hot: 'wh' });
        hero.scale.setScalar(0.32); hero.position.set(0, 0.85, 0);
      } else if (sp.prop === 'gem') {
        hero = spriteMesh(GEM, GEM_PAL, { em: 0.45, emHot: 1.2, hot: 'hwy' });
        hero.scale.setScalar(0.30); hero.position.set(0, 0.85, 0);
      } else if (sp.prop === 'firework_creeper') {
        // 烟花苦力怕：脚底严格对齐 FLOOR_TOP_Y (-1.525)，绝不穿出砖台底面！
        hero = buildFireworkCreeper();
        hero.scale.setScalar(0.35);
        hero.position.set(0, FLOOR_TOP_Y, 0);
        hero.rotation.y = 0;
      } else if (sp.prop === 'ore_cluster') {
        // 3D 发光星辉矿脉方块群
        hero = new THREE.Group();
        const ob1 = new THREE.Mesh(blkGeo, matOre); ob1.position.set(0, 0.575, 0);
        const ob2 = new THREE.Mesh(blkGeo, matOre); ob2.position.set(-1.15, 0.575, 0);
        const ob3 = new THREE.Mesh(blkGeo, matOre); ob3.position.set(1.15, 0.575, 0);
        const ob4 = new THREE.Mesh(blkGeo, matOre); ob4.position.set(0, 1.725, 0);
        hero.add(ob1, ob2, ob3, ob4);
        hero.position.set(0, FLOOR_TOP_Y, 0);
      } else if (sp.prop === 'axe') {
        hero = spriteMesh(BATTLE_AXE, AXE_PAL, { em: 0.45, emHot: 1.2, hot: 'hyw' });
        hero.scale.setScalar(0.32); hero.position.set(0, 0.85, 0);
      } else if (sp.prop === 'wand') {
        hero = spriteMesh(STAR_WAND, WAND_PAL, { em: 0.5, emHot: 1.4, hot: 'wmh' });
        hero.scale.setScalar(0.32); hero.position.set(0, 0.85, 0);
      } else if (sp.prop === 'shield') {
        hero = spriteMesh(STAR_SHIELD, SHIELD_PAL, { em: 0.45, emHot: 1.2, hot: 'wy' });
        hero.scale.setScalar(0.32); hero.position.set(0, 0.85, 0);
      } else if (sp.prop === 'potion') {
        hero = spriteMesh(STAR_POTION, POTION_PAL, { em: 0.5, emHot: 1.35, hot: 'wmy' });
        hero.scale.setScalar(0.32); hero.position.set(0, 0.85, 0);
      } else {
        // 26.3: 3D 星辉附魔祭坛（黑曜石基座 + 蓝金柱 + 悬浮旋转星辉晶核）
        hero = new THREE.Group();
        const base = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.1, 2.1), matObs);
        base.position.set(0, 0.55, 0);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.35, 1.5), matGold);
        cap.position.set(0, 1.28, 0);
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), new THREE.MeshStandardMaterial({
          color: '#ffd36b', emissive: '#86b9fe', emissiveIntensity: 1.25, roughness: 0.18, metalness: 0.25,
        }));
        core.position.set(0, 2.65, 0);
        const ring = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.45), matLapis);
        ring.position.set(1.25, 2.45, 0);
        const ring2 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.45), matLapis);
        ring2.position.set(-1.25, 2.45, 0);
        hero.add(base, cap, core, ring, ring2);
        hero.position.set(0, FLOOR_TOP_Y, 0);
      }
      dio.add(hero);
      dio.position.set(0, 0, -1.6);
      g.add(dio);

      g.position.set(0, 0.25, -SP * i - FRONT);
      g.userData = { hero, dio, prop: sp.prop };
      scene.add(g);
      return g;
    });

    scene.userData = { cam, stars, warp, dust, portals, swirlTex };
    env.s4 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, warp, dust, portals, swirlTex } = env.s4.userData;
    env.scene = env.s4; env.camera = cam;
    const bt = u / BP + 48;
    const z = camZ(bt);
    const warpAmt = smooth(sat((bt - 58) / 5.5));
    const curIdx = Math.min(9, Math.floor(Math.max(0, bt - 48)));

    swirlTex.offset.set(t * 0.22, t * 0.16);

    cam.position.set(shake(t, 9) * (0.015 + warpAmt * 0.12), 0.35 + shake(t, 10) * (0.015 + warpAmt * 0.1), z);
    cam.rotation.set(0, 0, 0);
    cam.fov = 42 + decay(((bt - 48) % 1) * BP, 10) * 1.2 * (bt < 58 ? 1 : 0) + warpAmt * 24;
    cam.updateProjectionMatrix();

    portals.forEach((g, i) => {
      g.visible = bt < 59.2 && (i === curIdx || i === curIdx + 1);
      if (g.visible) {
        g.userData.hero.rotation.y = Math.sin(t * 2.1 + i) * 0.46;
        g.userData.dio.rotation.y = Math.sin(t * 0.8 + i) * 0.14;
      }
    });

    const len = 3 + warpAmt * 26;
    const gain = 0.28 + warpAmt * 0.68;
    warp.update((i, a, b, c, d) => {
      const ang = a * TAU;
      const rad = 8.5 + b * 24;
      const lz = z - 8 - ((c * 140 + t * (28 + warpAmt * 140)) % 140);
      const gold = d > 0.78;
      return [Math.cos(ang) * rad, Math.sin(ang) * rad, lz, len, (gold ? 1.0 : 0.52) * gain, (gold ? 0.83 : 0.72) * gain, (gold ? 0.42 : 1.0) * gain];
    });
    stars.rotation.y = t * 0.008; stars.material.uniforms.uTime.value = t;
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.04, r = 14 + c * 50;
      col.set(a > 0.78 ? '#ffd36b' : '#86b9fe');
      const tw = 0.25 + 0.55 * hash1(i + Math.floor(t * 5));
      return [Math.cos(ang) * r, (d - 0.5) * 28, z - 12 - b * 55, col.r * tw, col.g * tw, col.b * tw, 0.45 + b * 0.75];
    });
  },

  fx(t, u) {
    const bt = u / BP + 48;
    const warpAmt = smooth(sat((bt - 58) / 5.5));
    const cut = sat((bt - 63.4) / 0.5);
    return {
      mb: 3 + Math.round(warpAmt * 3),
      ca: 0.25 + warpAmt * 0.9,
      zoom: warpAmt * 0.28,
      flash: cut * 0.18,
      vig: 0.34 + warpAmt * 0.26,
      exposure: 1.04 + warpAmt * 0.06,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 48;
    const curIdx = Math.min(9, Math.floor(Math.max(0, bt - 48)));
    const spec = BIOME_SPECS[curIdx];

    if (bt < 58.2) {
      const fade = 1 - sat((bt - 57.6) / 0.5);
      ctx.save();
      ctx.globalAlpha = fade;
      // 76px 巨字版本标（零小字角标）
      glowText(ctx, `MC ${spec.ver}`, 960, 152, { size: 76, font: FONT.wide, weight: 900, color: PAL.ink, glow: spec.col, align: 'center', blur: 16 });

      // 纯视觉 10 段高亮能量条（零底部小字）
      const barW = 1040, bx = (1920 - barW) / 2, by = 868;
      VERSIONS.forEach((v, idx) => {
        const vx = bx + idx * (barW / 10), vw = barW / 10 - 12;
        const active = idx <= curIdx;
        const isCur = idx === curIdx;
        rr(ctx, vx, by, vw, isCur ? 12 : 8, 6);
        ctx.fillStyle = isCur ? spec.col : active ? 'rgba(126,224,138,0.65)' : 'rgba(255,255,255,0.16)';
        ctx.fill();
      });
      ctx.restore();
      caption(ctx, t, 48.4, '穿越 10 代 MC 版本', { dur: 4.4 });
    } else {
      const wp = sat((bt - 58.3) / 0.45);
      glowText(ctx, '实机启动', 960, 540, { size: 112, font: FONT.display, color: PAL.ink, glow: '#66f2ff', align: 'center', base: 'middle', blur: 24, alpha: wp });
    }
    hud(ctx, t, { alpha: 0.72 });
  },
};
