// S4 WARP（第 13–16 小节，48–64 拍）：每拍穿过一个版本门（10 个）→ 加速 → 曲速 → 画面压成一条线。

import * as THREE from 'three';
import { B, BP, EV, VERSIONS } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { hud, text, glowText, caption } from '../ui.js';
import { makeStars, makeGrid, makeBackdrop, Dust, WarpLines, textPlane } from '../world.js';

const SP = 18, FRONT = 15, GW = 12, GH = 6.75;
// 曲速隧道（init 与 frame 共用，必须在模块级）
const TUN0 = -SP * 11.6 - 30, TUN1 = -SP * 34, STEP = 6, TUN_N = Math.floor((TUN0 - TUN1) / STEP);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();

/** 相机 z（世界坐标）：48–58 每拍一个门；58–60 加速；60 之后曲速 */
function camZ(bt) {
  // 每拍开头 0.2 拍冲过上一道门，之后整拍逼近下一道门（文字挂在正在逼近的那道上）
  if (bt < 58) { const i = Math.floor(bt - 48), p = bt - 48 - i; return -SP * (i - 1 + eout(Math.min(1, p / 0.2), 3)) - p * 1.0; }
  // 58 起连续加速：58–60 速度 1→2.2，之后 2.2→…（速度连续，没有跳变）
  if (bt < 60) { const q = bt - 58; return -SP * 10 - SP * (q + 0.3 * q * q); }
  const q = bt - 60;
  return -SP * 11.6 - SP * (2.2 * q + 1.3 * q * q);
}
const speed = (bt) => (camZ(bt + 0.01) - camZ(bt - 0.01)) / 0.02; // 单位 / 拍

function drawVersion(ctx, w, h, i) {
  const v = VERSIONS[i], gold = v.startsWith('26');
  ctx.fillStyle = '#04060e'; ctx.fillRect(0, 0, w, h); // 底色：遮住后面的门框
  const col = gold ? PAL.gold : PAL.blue;
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = col; ctx.font = `500 36px ${FONT.mono}`;
  ctx.fillText(`MILESTONE  ${String(i + 1).padStart(2, '0')} / 10`, w / 2, 120);
  ctx.shadowColor = col; ctx.shadowBlur = 40; ctx.fillStyle = '#ffffff';
  let fs = 300;
  ctx.font = `900 ${fs}px ${FONT.wide}`;
  const mw = ctx.measureText(v).width;
  if (mw > w - 170) { fs = Math.floor((fs * (w - 170)) / mw); ctx.font = `900 ${fs}px ${FONT.wide}`; }
  ctx.fillText(v, w / 2, h / 2 + fs * 0.36);
  ctx.shadowBlur = 0;
}

export const s4 = {
  id: 's4', from: 48, to: 64,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(44, 16 / 9, 0.1, 3000);
    scene.add(makeBackdrop({ top: '#02030a', bottom: '#070f2a', glow: '#0d2252' }));
    const stars = makeStars(1200, 420, 51);
    stars.material.uniforms.uScale.value = 0.8;
    scene.add(stars);
    const warp = new WarpLines(900, 17);
    scene.add(warp.lines);
    const dust = new Dust(160, { px: 260, max: 8 });
    scene.add(dust.points);

    // 10 个版本门
    const barGeo = new THREE.BoxGeometry(1, 1, 1);
    const gates = [];
    VERSIONS.forEach((_, i) => {
      const gold = VERSIONS[i].startsWith('26');
      const g = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: gold ? '#ffd36b' : '#86b9fe', toneMapped: false });
      const t = 0.1;
      const mk = (sx, sy, x, y) => { const m = new THREE.Mesh(barGeo, mat); m.scale.set(sx, sy, t); m.position.set(x, y, 0); g.add(m); };
      mk(GW, t, 0, GH / 2); mk(GW, t, 0, -GH / 2); mk(t, GH, -GW / 2, 0); mk(t, GH, GW / 2, 0);
      const plane = textPlane(GW - 0.4, GH - 0.4, (ctx, w, h) => drawVersion(ctx, w, h, i), { pxPerUnit: 100 });
      plane.position.z = -0.05;
      g.add(plane);
      g.userData = { plane };
      g.position.set(0, 0, -SP * i - FRONT);
      scene.add(g);
      gates.push(g);
    });

    // 曲速段的门框隧道（纯线框）
    const n = TUN_N;
    const tunBase = [];
    const tunnel = new THREE.InstancedMesh(barGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, transparent: true, opacity: 0.9 }), n * 4);
    tunnel.frustumCulled = false;
    for (let k = 0; k < n; k++) {
      const z = TUN0 - k * STEP;
      const tint = hash1(k * 3.7);
      _c.set(tint > 0.8 ? '#ffd36b' : tint > 0.4 ? '#86b9fe' : '#eef3ff');
      tunBase[k] = _c.clone();
      const put = (j, sx, sy, x, y) => { _p.set(x, y, z); _s.set(sx, sy, 0.12); _m.compose(_p, _q.identity(), _s); tunnel.setMatrixAt(k * 4 + j, _m); tunnel.setColorAt(k * 4 + j, _c); };
      put(0, GW, 0.1, 0, GH / 2); put(1, GW, 0.1, 0, -GH / 2); put(2, 0.1, GH, -GW / 2, 0); put(3, 0.1, GH, GW / 2, 0);
    }
    scene.add(tunnel);
    scene.userData = { cam, stars, warp, dust, gates, tunnel, tunBase };
    env.s4 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, warp, dust, gates, tunnel, tunBase } = env.s4.userData;
    env.scene = env.s4; env.camera = cam;
    const bt = u / BP + 48;
    const z = camZ(bt), v = Math.abs(speed(bt));
    const warpAmt = smooth(invWarp(bt));
    const roll = bt >= 58 ? (bt - 58) * 0.05 : 0;
    const amp = 0.05 + warpAmt * 0.35;
    cam.position.set(shake(t, 9) * amp, shake(t, 10) * amp, z);
    cam.rotation.set(shake(t, 11) * amp * 0.01, 0, roll + (bt < 58 ? (Math.floor(bt - 48) % 2 ? -1 : 1) * 0.035 : 0));
    cam.fov = 44 + decay(((bt - 48) % 1) * BP, 10) * 4 * (bt < 58 ? 1 : 0) + warpAmt * 34;
    cam.updateProjectionMatrix();
    const cur = Math.min(9, Math.floor(bt - 48));
    gates.forEach((g, i) => {
      g.visible = bt < 60;
      g.userData.plane.visible = i === cur && bt < 58;
    });
    // 隧道线框：贴近镜头时变细到消失，避免线框糊满整屏
    tunnel.visible = bt >= 57.6;
    if (tunnel.visible) {
      for (let k = 0; k < TUN_N; k++) {
        const zf = TUN0 - k * STEP;
        const d = z - zf; // 镜头到这道框的距离（>0 在前方）
        const th = 0.12 * sat((d - 0.6) / 7) * sat((380 - d) / 120);
        // 贴近镜头的框同时变暗：被运动模糊抹开后是暗蓝光，而不是一片灰
        const lum = 0.1 + 0.9 * sat((d - 2) / 12);
        _c.copy(tunBase[k]).multiplyScalar(lum);
        for (let j = 0; j < 4; j++) {
          if (j === 0) { _p.set(0, GH / 2, zf); _s.set(GW, th, th); }
          else if (j === 1) { _p.set(0, -GH / 2, zf); _s.set(GW, th, th); }
          else if (j === 2) { _p.set(-GW / 2, 0, zf); _s.set(th, GH, th); }
          else { _p.set(GW / 2, 0, zf); _s.set(th, GH, th); }
          _m.compose(_p, _q.identity(), _s);
          tunnel.setMatrixAt(k * 4 + j, _m);
          tunnel.setColorAt(k * 4 + j, _c);
        }
      }
      tunnel.instanceMatrix.needsUpdate = true;
      tunnel.instanceColor.needsUpdate = true;
    }

    const RANGE = 320;
    warp.update((i, a, b, c, d) => {
      const ang = a * TAU, r = 5.5 + Math.pow(c, 1.6) * 60;
      const x = Math.cos(ang) * r, y = Math.sin(ang) * r * 0.75;
      const wz = a * 7919 % RANGE;
      const zz = z - ((z - wz) % RANGE + RANGE) % RANGE + 12;
      const tail = Math.min(70, 0.6 + v * 0.9);
      const far = sat((z - zz) / RANGE); // 远处淡出
      const br = (0.25 + b * 0.9) * (0.5 + warpAmt * 2.2) * far * (1 - warpAmt * 0.25 * d);
      return [x, y, zz, -tail, 0.6 * br, 0.78 * br, 1.0 * br];
    });
    stars.rotation.y = t * 0.01; stars.material.uniforms.uTime.value = t;
    dust.points.visible = bt < 58;
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.06, r = 14 + c * 60;
      col.set(a > 0.85 ? '#ffd36b' : '#86b9fe');
      const tw = 0.3 + 0.7 * hash1(i + Math.floor(t * 8));
      return [Math.cos(ang) * r, (d - 0.5) * 30, z - 30 - c * 120, col.r * tw, col.g * tw, col.b * tw, 0.5 + b];
    });
  },

  fx(t, u) {
    const bt = u / BP + 48;
    const v = Math.abs(speed(bt));
    const k = sat((v - 18) / 60);
    const cut = bt < 58 ? decay(((bt - 48) % 1) * BP, 12) : 0;
    const off = sat((bt - EV.warpCut) / 0.36); // 63.5 起：压成一条线
    return {
      mb: bt >= 57.8 ? 12 : 10,
      ca: 1.2 + cut * 5 + k * 5 + off * 6,
      zoom: cut * 0.7 + k * 0.55,
      flash: cut * 0.14 + off * 0.25,
      vig: 0.42 + k * 0.2,
      exposure: 1.1 + k * 0.15 + off * 0.5,
      crt: off * 0.9,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 48;
    if (bt >= EV.warpCut + 0.1) return;
    if (bt < 58) {
      const i = Math.min(9, Math.floor(bt - 48));
      for (let k = 0; k < 10; k++) {
        ctx.fillStyle = k < i ? 'rgba(238,243,255,0.6)' : k === i ? (VERSIONS[k].startsWith('26') ? PAL.gold : PAL.blue) : 'rgba(238,243,255,0.15)';
        ctx.fillRect(150 + k * 46, 880, 36, 5);
      }
      text(ctx, `${String(i + 1).padStart(2, '0')} / 10`, 150, 860, { size: 18, font: FONT.mono, color: PAL.dim, ls: 4 });
      caption(ctx, t, 48.3, '从 1.20.1 一路到 26.3', { dur: 3.4 });
    } else {
      const v = Math.abs(speed(bt));
      const a = sat((bt - 58) / 0.3) * (1 - sat((bt - EV.warpCut) / 0.2));
      ctx.save(); ctx.globalAlpha = a;
      text(ctx, 'SPEED', 150, 846, { size: 18, font: FONT.mono, color: PAL.dim, ls: 6 });
      glowText(ctx, `×${(v / SP).toFixed(1)}`, 150, 916, { size: 76, font: FONT.wide, weight: 900, color: PAL.ink, glow: PAL.azure, blur: 26 });
      ctx.restore();
    }
    hud(ctx, t, { alpha: 0.9 * (1 - sat((bt - EV.warpCut) / 0.2)) });
  },
};

function invWarp(bt) { return sat((bt - 58) / 3.5); }
