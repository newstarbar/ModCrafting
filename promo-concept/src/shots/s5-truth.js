// S5 TRUTH（第 17–20 小节，64–80 拍）：四锤，一小节一个结论。
// 截图不算验证 → 真实编译 → 连上游戏 → 真跑一遍才叫验证。

import * as THREE from 'three';
import { B, BP, EV } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake } from '../gfx.js';
import { hud, text, glowText, rr, measure, crosshair } from '../ui.js';
import { makeStars, makeGrid, makeBackdrop, makeLights, Dust } from '../world.js';
import { buildHammer, addEdgeGlow } from '../vox.js';
import { swingOf } from './s1-strike.js';

const HITS = EV.truth, SWINGS = [0.9, 0.9, 0.9, 0.9];
const WORDS = [
  { cn: '截图', en: 'SCREENSHOT', stamp: '不算验证', ok: false, col: '#ff4d5e' },
  { cn: '编译', en: 'GRADLE BUILD', stamp: '真实编译', ok: true, col: '#86b9fe' },
  { cn: '进游戏', en: 'OBSERVER V2', stamp: '连上游戏', ok: true, col: '#7ee08a' },
  { cn: '真跑一遍', en: 'RUN · ASSERT · REPORT', stamp: '才叫验证', ok: true, col: '#ffd36b' },
];
const HS = 0.62, TOP = 6;

export const s5 = {
  id: 's5', from: 64, to: 80,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#02030a', bottom: '#070f2a', glow: '#0d2252' }));
    const stars = makeStars(1300, 420, 61);
    stars.material.uniforms.uScale.value = 0.8;
    scene.add(stars);
    const grid = makeGrid(700, 140, '#2448c0', 0.22);
    grid.position.y = -0.01;
    scene.add(grid);
    const lights = makeLights({ keyI: 2.4, fillI: 1.2 });
    scene.add(lights);
    const flash = new THREE.PointLight('#bcd8ff', 0, 120, 1.3);
    flash.position.set(0, 10, 8);
    scene.add(flash);
    const block = new THREE.Mesh(new THREE.BoxGeometry(6, 6, 6), addEdgeGlow(new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.2 }), { gain: 1.4, width: 0.03, half: [3, 3, 3] }));
    block.position.y = 3; block.castShadow = true; block.receiveShadow = false;
    scene.add(block);
    const hammer = buildHammer();
    hammer.scale.setScalar(HS);
    scene.add(hammer);
    const dust = new Dust(160, { px: 260, max: 8 });
    scene.add(dust.points);
    scene.userData = { cam, stars, grid, lights, flash, block, hammer, dust };
    env.s5 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, grid, flash, block, hammer, dust, lights } = env.s5.userData;
    env.scene = env.s5; env.camera = cam;
    const bt = u / BP + 64;
    const k = Math.min(3, Math.floor((bt - 64) / 4));
    const last = HITS.filter((b) => bt >= b).pop() ?? 64;
    const hitP = decay((bt - B(last)), 8);
    const w = WORDS[k];

    const phi = swingOf(bt, HITS, SWINGS);
    hammer.rotation.z = Math.PI / 2 - phi;
    hammer.position.set(19.5 * HS, TOP + 6.6 * HS - hitP * 0.3, 0);
    hammer.userData.cap.emissiveIntensity = 1.5 + hitP * 5;
    block.scale.set(1 + hitP * 0.05, 1 - hitP * 0.14, 1 + hitP * 0.05);
    block.material.color.set('#141b30');
    block.material.userData.edge.uEdgeCol.value.set(w.col);
    block.material.userData.edge.uEdgeGain.value = 1.0 + hitP * 3 + sat((bt - last - 1.5) / 0.3) * 1.4;
    flash.color.set(w.col);
    flash.intensity = hitP * 150;
    lights.userData.key.intensity = 2.4 + hitP * 1.2;

    const amp = hitP * 1.1 + 0.05;
    const a = -0.22 + (bt - 64) * 0.03;
    // 左文右锤：镜头偏左看，让方块和锤子落在画面右半边
    cam.position.set(-10 + Math.sin(a) * 40 + shake(t, 3) * amp, 9.5 + shake(t, 4) * amp, Math.cos(a) * 40);
    cam.fov = 40 - hitP * 2.5;
    cam.lookAt(-10 + shake(t, 5) * amp * 0.5, 10.5 + shake(t, 6) * amp * 0.5, 0);
    cam.updateProjectionMatrix();
    stars.rotation.y = t * 0.01; stars.material.uniforms.uTime.value = t;
    grid.position.z = (t * 4) % 5;
    dust.update((i, a2, b, c, d, col) => {
      const ang = a2 * TAU + t * 0.06, r = 18 + c * 60;
      col.set(a2 > 0.85 ? '#ffd36b' : '#86b9fe');
      const tw = 0.3 + 0.7 * Math.abs(Math.sin(i * 12.9898 + Math.floor(t * 8) * 78.233));
      return [Math.cos(ang) * r, (d - 0.2) * 36, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.5 + b];
    });
  },

  fx(t, u) {
    const bt = u / BP + 64;
    const last = HITS.filter((b) => bt >= b).pop() ?? 64;
    const hitP = decay((bt - B(last)), 8);
    return { mb: 16, ca: 1.2 + hitP * 8, zoom: hitP * 0.8, flash: hitP * 0.4, vig: 0.45, exposure: 1.08 + hitP * 0.12 };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 64;
    const k = Math.min(3, Math.floor((bt - 64) / 4));
    const lb = bt - 64 - k * 4;
    const w = WORDS[k];
    const hitP = decay(lb * BP, 7);
    const out = sat((lb - 3.7) / 0.3);

    // 章节标题
    text(ctx, '真验', 150, 196, { size: 26, font: FONT.sans, weight: 900, color: PAL.gold, ls: 8 });
    text(ctx, 'TRUTH  ·  WHAT COUNTS AS VERIFIED', 232, 194, { size: 17, font: FONT.mono, color: PAL.dim, ls: 5 });
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i < k ? 'rgba(238,243,255,0.6)' : i === k ? w.col : 'rgba(238,243,255,0.15)';
      ctx.fillRect(150 + i * 58, 226, 48, 5);
    }

    // 大字：随锤击砸下
    const a = (1 - out);
    const sc = lerp(1.5, 1, expoOut(sat(lb / 0.22))) * (1 + hitP * 0.03);
    const size = w.cn.length >= 4 ? 210 : 290;
    const tx = 150;
    ctx.save();
    ctx.globalAlpha = sat(lb / 0.08) * a;
    ctx.translate(tx, 480); ctx.scale(sc, sc); ctx.translate(-tx, -480);
    glowText(ctx, w.cn, tx, 480 + size * 0.34, { size, color: PAL.ink, glow: w.col, blur: 40 + hitP * 50 });
    ctx.restore();
    ctx.save(); ctx.globalAlpha = a;
    text(ctx, w.en, tx + 6, 660, { size: 24, font: FONT.mono, color: w.col, ls: 10, alpha: 0.95 });
    ctx.restore();

    // 印章：+1.5 拍盖上去
    const sp = sat((lb - 1.5) / 0.25);
    if (sp > 0) {
      const e = eout(sp, 3);
      const rot = -0.12 + (1 - e) * 0.5;
      const fs = 58;
      const tw = measure(ctx, w.stamp, { size: fs, font: FONT.sans, weight: 900, ls: 8 });
      const bw = tw + 150, bh = 112;
      const cx = 150 + bw / 2 + 10, cy = 800;
      ctx.save();
      ctx.globalAlpha = sat(sp * 2) * a;
      ctx.translate(cx, cy); ctx.rotate(rot); ctx.scale(lerp(2.4, 1, e), lerp(2.4, 1, e)); ctx.translate(-cx, -cy);
      ctx.shadowColor = w.col; ctx.shadowBlur = 30;
      rr(ctx, cx - bw / 2, cy - bh / 2, bw, bh, 14);
      ctx.fillStyle = 'rgba(6,9,18,0.82)'; ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 6; ctx.strokeStyle = w.col; ctx.stroke();
      rr(ctx, cx - bw / 2 + 9, cy - bh / 2 + 9, bw - 18, bh - 18, 8);
      ctx.lineWidth = 2; ctx.stroke();
      // ✓ / ✗
      const ix = cx - bw / 2 + 62, iy = cy;
      ctx.lineWidth = 9; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = w.col;
      ctx.beginPath();
      if (w.ok) { ctx.moveTo(ix - 22, iy + 2); ctx.lineTo(ix - 6, iy + 18); ctx.lineTo(ix + 24, iy - 18); }
      else { ctx.moveTo(ix - 18, iy - 18); ctx.lineTo(ix + 18, iy + 18); ctx.moveTo(ix + 18, iy - 18); ctx.lineTo(ix - 18, iy + 18); }
      ctx.stroke();
      text(ctx, w.stamp, cx - bw / 2 + 108, cy + 3, { size: fs, font: FONT.sans, weight: 900, color: w.col, base: 'middle', ls: 8 });
      ctx.restore();
    }
    hud(ctx, t, { alpha: 0.9 });
  },
};
