// S6 WORLD（第 21–24 小节，80–96 拍）：每拍一个世界快切（8 拍）→ 四个数字（每两拍一个）。

import * as THREE from 'three';
import { B, BP, EV } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1, clamp } from '../gfx.js';
import { hud, text, glowText, caption, measure } from '../ui.js';
import { makeStars, makeGrid, makeBackdrop, makeLights, Dust } from '../world.js';
import { glowMat, addEdgeGlow, APPLE, APPLE_PAL, SWORD, SWORD_PAL, GEM, GEM_PAL, STICK, STICK_PAL, spriteMesh } from '../vox.js';
import { Island } from '../island.js';

const W = 1920, H = 1080;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();
const _e = new THREE.Euler();

const STATS = [
  { n: 47, suf: '', cn: '个 MCP 工具', en: 'MCP TOOLS' },
  { n: 30, suf: '', cn: '个版本目标', en: 'TARGETS · 10 VERSIONS × 3 LOADERS' },
  { n: 26, suf: '+', cn: '个 AI 宿主', en: 'AGENT HOSTS' },
  { n: 3, suf: '', cn: '种结论', en: 'PASS · FAIL · INSUFFICIENT EVIDENCE' },
];

// 每拍一个小场景
const SCENES = [
  { cn: '一个苹果', en: 'FOOD', build: (g) => { const m = spriteMesh(APPLE, APPLE_PAL, { em: 0.6 }); m.scale.setScalar(0.9); g.add(m); return m; } },
  { cn: '一把剑', en: 'TOOL', build: (g) => { const m = spriteMesh(SWORD, SWORD_PAL, { em: 0.6 }); m.scale.setScalar(0.9); g.add(m); return m; } },
  { cn: '一颗宝石', en: 'ITEM', build: (g) => { const m = spriteMesh(GEM, GEM_PAL, { em: 0.6, emHot: 1.2, hot: 'hwy' }); m.scale.setScalar(0.9); g.add(m); return m; } },
  { cn: '一座浮空岛', en: 'WORLD', island: true },
  { cn: '一只小怪', en: 'ENTITY', build: (g) => {
    const body = new THREE.Mesh(new THREE.BoxGeometry(6, 6, 6), glowMat({ em: 0.45, color: '#5fbf78', roughness: 0.6 }));
    const eye = new THREE.MeshStandardMaterial({ color: '#0b1020', emissive: '#000000' });
    for (const sx of [-1.5, 1.5]) { const e = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.5, 0.4), eye); e.position.set(sx, 1, 3.05); g.add(e); }
    for (const sx of [-1.7, 1.7]) { const f = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.2, 1.5), body.material); f.position.set(sx, -4, 0); g.add(f); }
    g.add(body); return g;
  } },
  { cn: '一条配方', en: 'RECIPE', build: (g) => {
    const a = spriteMesh(STICK, STICK_PAL, { em: 0.6 }); a.scale.setScalar(0.3); a.position.set(-2.4, 1.2, 0);
    const b = spriteMesh(GEM, GEM_PAL, { em: 0.6, emHot: 1.2, hot: 'hwy' }); b.scale.setScalar(0.3); b.position.set(2.4, 1.2, 0);
    const c = spriteMesh(GEM, GEM_PAL, { em: 0.6, emHot: 1.2, hot: 'hwy' }); c.scale.setScalar(0.3); c.position.set(0, -1.6, 0);
    g.add(a, b, c); return g;
  } },
  { cn: '一次构建', en: 'BUILD', build: (g) => {
    const mat = addEdgeGlow(new THREE.MeshStandardMaterial({ color: '#1a2238', roughness: 0.4 }), { gain: 2.2, width: 0.06 });
    for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat); b.position.set((i - 2) * 2.5, 0, 0); b.castShadow = true; g.add(b); }
    return g;
  } },
  { cn: '一份报告', en: 'REPORT', build: (g) => {
    const mat = new THREE.MeshStandardMaterial({ color: '#86b9fe', emissive: '#5b8cff', emissiveIntensity: 1.6, roughness: 0.3 });
    for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.7, 0.5), mat); b.position.set(i === 3 ? -0.8 : 0, 2.4 - i * 1.5, 0); g.add(b); }
    const ok = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 0.6), new THREE.MeshStandardMaterial({ color: '#ffd36b', emissive: '#ffd36b', emissiveIntensity: 1.8 }));
    ok.position.set(2.2, -2.1, 0); g.add(ok); return g;
  } },
];

export const s6 = {
  id: 's6', from: 80, to: 96,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#02030a', bottom: '#070f2a', glow: '#0d2252' }));
    const stars = makeStars(1300, 420, 71);
    stars.material.uniforms.uScale.value = 0.8;
    scene.add(stars);
    const grid = makeGrid(700, 140, '#2448c0', 0.22);
    grid.position.y = -0.01;
    scene.add(grid);
    scene.add(makeLights({ keyI: 2.6, fillI: 1.3 }));
    const dust = new Dust(160, { px: 260, max: 8 });
    scene.add(dust.points);

    const props = SCENES.map((sc, i) => {
      if (sc.island) return null;
      const g = new THREE.Group();
      sc.build(g);
      g.position.set(0, 7, 0);
      g.visible = false;
      scene.add(g);
      return g;
    });
    const island = new Island({ size: 26, seed: 3 });
    island.update(1);
    island.setProps({ water: 1, trees: 1, crystals: 1, pick: 1 }, 0);
    island.group.visible = false;
    scene.add(island.group);
    scene.userData = { cam, stars, grid, dust, props, island };
    env.s6 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, grid, dust, props, island } = env.s6.userData;
    env.scene = env.s6; env.camera = cam;
    const bt = u / BP + 80;
    props.forEach((p) => { if (p) p.visible = false; });
    island.group.visible = false;
    island.group.scale.setScalar(1);

    if (bt < 88) {
      const i = Math.min(7, Math.floor(bt - 80)), p = bt - 80 - i;
      const dir = i % 2 ? 1 : -1;
      const pop = backOut(sat(p / 0.3), 2.2);
      const spin = (i * 1.7) % TAU;
      if (SCENES[i].island) {
        island.group.visible = true;
        island.setProps({ water: 1, trees: 1, crystals: 1, pick: 1 }, t);
        island.group.rotation.y = 0.6 + p * 0.25;
        island.group.position.y = -5;
        const a = 0.5 + p * 0.1;
        cam.position.set(Math.sin(a) * 46, 20, Math.cos(a) * 46);
        cam.fov = 40 - decay(p * BP, 10) * 3;
        cam.lookAt(0, 6, 0);
      } else {
        const g = props[i];
        g.visible = true;
        g.scale.setScalar(pop * (1 + decay(p * BP, 9) * 0.05));
        g.rotation.set(0.12, dir * (0.75 - p * 0.6), 0);
        g.position.y = 7 + (1 - eout(sat(p / 0.3), 3)) * -3;
        cam.position.set(dir * (5 - p * 2), 7.5, 26);
        cam.fov = 40 - decay(p * BP, 10) * 4;
        cam.lookAt(0, 7, 0);
      }
    } else {
      // 数字段：镜头缓慢后拉，岛在远处
      island.group.visible = true;
      island.setProps({ water: 1, trees: 1, crystals: 1, pick: 1 }, t);
      const q = bt - 88;
      island.group.rotation.y = 0.9 + q * 0.07;
      island.group.position.set(27, -5, 0);
      island.group.scale.setScalar(0.85);
      const a = 0.2 + q * 0.03;
      const k = Math.min(3, Math.floor(q / 2));
      const hitP = decay((q - k * 2) * BP, 8);
      cam.position.set(Math.sin(a) * 62 + shake(t, 3) * hitP * 0.8, 22 + shake(t, 4) * hitP * 0.8, Math.cos(a) * 62);
      cam.fov = 40 - hitP * 2;
      cam.lookAt(0, 6, 0);
    }
    cam.updateProjectionMatrix();
    stars.rotation.y = t * 0.01; stars.material.uniforms.uTime.value = t;
    grid.position.z = (t * 4) % 5;
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.06, r = 18 + c * 60;
      col.set(a > 0.85 ? '#ffd36b' : '#86b9fe');
      const tw = 0.3 + 0.7 * hash1(i + Math.floor(t * 8));
      return [Math.cos(ang) * r, (d - 0.2) * 36, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.5 + b];
    });
  },

  fx(t, u) {
    const bt = u / BP + 80;
    if (bt < 88) { const p = bt - 80 - Math.floor(bt - 80); return { mb: 8, ca: 1.2 + decay(p * BP, 12) * 6, zoom: decay(p * BP, 12) * 0.8, flash: decay(p * BP, 14) * 0.16, vig: 0.42, exposure: 1.1 }; }
    const q = bt - 88, k = Math.min(3, Math.floor(q / 2)), hitP = decay((q - k * 2) * BP, 8);
    return { mb: 8, ca: 1.2 + hitP * 7, zoom: hitP * 0.6, flash: hitP * 0.22, vig: 0.42, exposure: 1.1 + hitP * 0.1 };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 80;
    if (bt < 88) {
      const i = Math.min(7, Math.floor(bt - 80)), p = bt - 80 - i;
      const sc = SCENES[i];
      const a = sat(p / 0.08);
      const slide = (1 - expoOut(sat(p / 0.3))) * 90 * (i % 2 ? 1 : -1);
      ctx.save(); ctx.globalAlpha = a;
      text(ctx, sc.en, 150 + slide, 820, { size: 20, font: FONT.mono, color: PAL.gold, ls: 10 });
      glowText(ctx, sc.cn, 150 + slide, 910, { size: 96, color: PAL.ink, glow: PAL.azure, blur: 30 });
      ctx.restore();
      for (let k = 0; k < 8; k++) {
        ctx.fillStyle = k < i ? 'rgba(238,243,255,0.6)' : k === i ? PAL.blue : 'rgba(238,243,255,0.15)';
        ctx.fillRect(150 + k * 58, 950, 48, 5);
      }
    } else {
      const q = bt - 88;
      for (let k = 0; k < 4; k++) {
        const p = q - k * 2;
        if (p < 0) continue;
        const a = 1 - sat((p - 1.75) / 0.25);
        if (a <= 0) continue;
        const hitP = decay(p * BP, 7);
        const st = STATS[k];
        const v = Math.round(st.n * eout(sat(p / 0.5), 4));
        const sc = lerp(1.35, 1, expoOut(sat(p / 0.2))) * (1 + hitP * 0.03);
        ctx.save();
        ctx.globalAlpha = sat(p / 0.08) * a;
        ctx.translate(150, 430); ctx.scale(sc, sc); ctx.translate(-150, -430);
        const num = String(v) + st.suf;
        glowText(ctx, num, 150, 500, { size: 300, font: FONT.wide, weight: 900, color: PAL.ink, glow: k === 3 ? PAL.gold : PAL.azure, blur: 44 + hitP * 50 });
        const nw = measure(ctx, String(st.n) + st.suf, { size: 300, font: FONT.wide, weight: 900 });
        text(ctx, st.en, 150 + nw + 40, 372, { size: 19, font: FONT.mono, color: k === 3 ? PAL.gold : PAL.dim, ls: 5 });
        glowText(ctx, st.cn, 150 + nw + 38, 490, { size: 84, color: PAL.ink, glow: PAL.azure, blur: 22 });
        ctx.restore();
      }
      caption(ctx, t, 94, '跑不了，就老实说', { dur: 1.8 });
    }
    hud(ctx, t, { alpha: 0.9 });
  },
};
