// S7 HOSTS（第 25–28 小节，96–112 拍）：26 个宿主飞入成墙 → 敲一行安装命令 → 回车 → 全部点亮 → 吸入一点。

import * as THREE from 'three';
import { B, BP, EV, HOSTS, INSTALL_CMD } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { hud, text, glowText, caption, measure, promptBox } from '../ui.js';
import { makeStars, makeGrid, makeBackdrop, makeLights, Dust, textPlane } from '../world.js';

const W = 1920, H = 1080;
const COLS = 6, CW = 300, CH = 86, CHIP_W = 270, CHIP_H = 66;
const PX = 1 / 90; // 屏幕像素 → 世界单位（相机距离 16.5、fov 40° 时 1 单位 = 90px）
const GRID_Y = 520;
const pos = (i) => {
  const row = Math.floor(i / COLS), col = i % COLS;
  const last = row === Math.floor((HOSTS.length - 1) / COLS);
  const k = last ? col + (COLS - (HOSTS.length - row * COLS)) / 2 : col; // 最后一行居中
  return { x: 960 + (k - (COLS - 1) / 2) * CW, y: GRID_Y + (row - 2) * CH };
};
const CMDS = [...INSTALL_CMD];
const T0 = EV.cmdType[0], T1 = EV.cmdType[1];

function drawHost(ctx, w, h, name) {
  ctx.fillStyle = '#070b16'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(134,185,254,0.6)'; ctx.lineWidth = 4; ctx.strokeRect(5, 5, w - 10, h - 10);
  let fs = 66;
  ctx.font = `700 ${fs}px ${FONT.mono}`;
  const mw = ctx.measureText(name).width;
  if (mw > w - 56) { fs = Math.floor((fs * (w - 56)) / mw); ctx.font = `700 ${fs}px ${FONT.mono}`; }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = '#5b8cff'; ctx.shadowBlur = 16; ctx.fillStyle = '#eef3ff';
  ctx.fillText(name, w / 2, h / 2 + 2);
  ctx.shadowBlur = 0;
}

export const s7 = {
  id: 's7', from: 96, to: 112,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#02030a', bottom: '#070f2a', glow: '#0d2252' }));
    const stars = makeStars(1300, 420, 81);
    stars.material.uniforms.uScale.value = 0.8;
    scene.add(stars);
    const grid = makeGrid(700, 140, '#2448c0', 0.22);
    grid.position.y = -6;
    scene.add(grid);
    scene.add(makeLights({ keyI: 2.0, fillI: 1.0 }));
    const dust = new Dust(160, { px: 260, max: 8 });
    scene.add(dust.points);
    const chips = HOSTS.map((name, i) => {
      const m = textPlane(CHIP_W * PX, CHIP_H * PX, (ctx, w, h) => drawHost(ctx, w, h, name), { pxPerUnit: 220 });
      const p = pos(i);
      m.userData.home = new THREE.Vector3((p.x - 960) * PX, -(p.y - 540) * PX, 0);
      m.position.copy(m.userData.home);
      m.scale.setScalar(0.0001);
      scene.add(m);
      return m;
    });
    scene.userData = { cam, stars, grid, dust, chips };
    env.s7 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, grid, dust, chips } = env.s7.userData;
    env.scene = env.s7; env.camera = cam;
    const bt = u / BP + 96;
    const enter = decay((bt - EV.cmdEnter) * BP, 6);
    const done = sat((bt - EV.cmdDone) / 0.3);
    const imp = sat((bt - EV.hostImplode) / 1.0);
    const dolly = eout(sat((bt - 104) / 2), 2);
    cam.position.set(shake(t, 3) * enter * 0.04, 0, lerp(16.0, 16.9, dolly) - imp * 5);
    cam.fov = 40 + enter * 2 + imp * 24;
    cam.rotation.set(0, 0, 0);
    cam.updateProjectionMatrix();

    const k = ein(imp, 2.4);
    chips.forEach((m, i) => {
      const p = sat((bt - EV.hostChips[i]) / 0.5);
      const e = backOut(p, 2.0);
      const home = m.userData.home;
      const ang = (i * 2.399) % TAU;
      const wave = done * Math.sin((bt - EV.cmdDone) * 9 - i * 0.5) * 0.05 * Math.exp(-(bt - EV.cmdDone) * 2.2);
      m.position.set(
        lerp(home.x + Math.cos(ang) * 5, home.x, e) * (1 - k),
        lerp(home.y + Math.sin(ang) * 3, home.y, e) * (1 - k) + wave,
        lerp(-9 + hash1(i) * 4, 0, e),
      );
      m.scale.setScalar(Math.max(0.0001, e * (1 - k * 0.92) * (1 + enter * 0.05)));
      m.rotation.z = (1 - e) * (hash1(i * 3.3) - 0.5) * 1.6 + k * (hash1(i * 5.1) - 0.5) * 4;
    });
    stars.rotation.y = t * 0.01; stars.material.uniforms.uTime.value = t;
    grid.position.z = (t * 4) % 5;
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.06, r = 14 + c * 60;
      col.set(a > 0.85 ? '#ffd36b' : '#86b9fe');
      const tw = 0.3 + 0.7 * hash1(i + Math.floor(t * 8));
      return [Math.cos(ang) * r, (d - 0.5) * 30, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.5 + b];
    });
  },

  fx(t, u) {
    const bt = u / BP + 96;
    const enter = decay((bt - EV.cmdEnter) * BP, 7);
    const done = decay((bt - EV.cmdDone) * BP, 6);
    const imp = sat((bt - EV.hostImplode) / 1.0);
    return {
      mb: 6,
      ca: 1.2 + enter * 6 + done * 4 + imp * 8,
      zoom: enter * 0.5 + imp * 1.3,
      flash: enter * 0.16 + done * 0.12,
      vig: 0.42 + imp * 0.35,
      exposure: 1.1 + imp * 0.2 - imp * imp * 0.3,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 96;
    const imp = sat((bt - EV.hostImplode) / 1.0);
    const out = ein(imp, 2);
    const done = sat((bt - EV.cmdDone) / 0.3);
    const CX = 960, CY = GRID_Y;

    // 标题
    const ta = sat((bt - 96.2) / 0.4) * (1 - out);
    ctx.save(); ctx.globalAlpha = ta;
    glowText(ctx, '26+', 150, 214, { size: 120, font: FONT.wide, weight: 900, color: PAL.gold, glow: PAL.gold, blur: 32 });
    const w26 = measure(ctx, '26+', { size: 120, font: FONT.wide, weight: 900 });
    glowText(ctx, '个 AI 宿主，装好就能用', 150 + w26 + 28, 200, { size: 54, color: PAL.ink, glow: PAL.azure, blur: 20 });
    text(ctx, 'EACH HOST WRITTEN THE WAY ITS OFFICIAL DOCS SAY', 150 + w26 + 30, 248, { size: 16, font: FONT.mono, color: PAL.dim, ls: 5 });
    ctx.restore();

    // 安装命令
    if (bt >= T0 - 0.2) {
      const a = sat((bt - T0 + 0.2) / 0.3) * (1 - out);
      const bw = 1500, bh = 104, bx = (W - bw) / 2, by = 800;
      const n = Math.min(CMDS.length, Math.floor(sat((bt - T0) / (T1 - T0)) * CMDS.length + 1e-6));
      const typed = CMDS.slice(0, n).join('');
      const enter = decay((bt - EV.cmdEnter) * BP, 6);
      ctx.save();
      ctx.globalAlpha = a;
      const sc = 1 + enter * 0.04 + done * 0.02;
      ctx.translate(W / 2, by + bh / 2); ctx.scale(sc, sc); ctx.translate(-W / 2, -(by + bh / 2));
      text(ctx, '$', bx + 40, by + bh / 2 + 2, { size: 34, font: FONT.mono, weight: 700, color: PAL.gold, base: 'middle' });
      promptBox(ctx, bx, by, bw, bh, typed, { t: u, glow: Math.max(enter, done * 0.7), caret: bt < EV.cmdEnter, placeholder: '' });
      ctx.restore();
      if (bt >= EV.cmdEnter) {
        const p = backOut(sat((bt - EV.cmdEnter) / 0.4), 2.4) * (1 - out);
        const col = bt >= EV.cmdDone ? PAL.green : PAL.blue;
        ctx.save();
        ctx.globalAlpha = a * sat((bt - EV.cmdEnter) / 0.1);
        ctx.translate(150, 964); ctx.scale(p, p);
        ctx.strokeStyle = col; ctx.lineWidth = 7; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.shadowColor = col; ctx.shadowBlur = 18;
        ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(-4, 12); ctx.lineTo(18, -14); ctx.stroke();
        ctx.restore();
        text(ctx, bt >= EV.cmdDone ? 'ok: true · problems: []' : 'installing…', 186, 966, { size: 22, font: FONT.mono, color: col, alpha: a, base: 'middle' });
      }
    }
    caption(ctx, t, 108.3, '一行命令，自动认你的 AI 工具', { dur: 1.5 });

    // 吸入一点
    if (imp > 0) {
      const r = lerp(460, 0, ein(imp, 2.4));
      const g = ctx.createRadialGradient(CX, CY, 0, CX, CY, Math.max(1, r));
      g.addColorStop(0, `rgba(238,243,255,${0.85 * imp})`); g.addColorStop(0.2, `rgba(134,185,254,${0.36 * imp})`); g.addColorStop(1, 'rgba(91,140,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const lw = lerp(0, 1500, eout(imp, 2));
      ctx.save();
      ctx.shadowColor = '#cfe6ff'; ctx.shadowBlur = 40; ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(CX, CY, lerp(2, 14, eout(imp, 2)), 0, TAU); ctx.fill();
      ctx.fillRect(CX - lw / 2, CY - 1.2, lw, 2.4);
      ctx.restore();
    }
    hud(ctx, t, { alpha: 0.9 * (1 - imp * 0.6) });
  },
};
