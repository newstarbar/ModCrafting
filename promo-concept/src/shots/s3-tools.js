// S3 TOOLS（第 9–12 小节，32–48 拍）：每拍切一个工具门（8 拍）→ 47 个工具砸成 30 格目标矩阵。

import * as THREE from 'three';
import { B, BP, EV, VERSIONS, LOADERS } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { hud, text, glowText, caption, rr, measure } from '../ui.js';
import { makeStars, makeGrid, makeBackdrop, makeLights, Dust, textPlane, project } from '../world.js';
import { addEdgeGlow } from '../vox.js';

const TOOLS8 = [
  ['fabric_project_scaffold', '新建模组工程', 'SCAFFOLD'],
  ['fabric_content_workspace', '物品 · 方块 · 食物 · 工具', 'CONTENT'],
  ['fabric_texture_workspace', '画物品贴图', 'TEXTURE'],
  ['fabric_voxel_workspace', '捏 3D 体素模型', 'VOXEL'],
  ['fabric_recipe_workspace', '配合成配方', 'RECIPE'],
  ['fabric_build_start', '跑 Gradle 构建', 'BUILD'],
  ['minecraft_test_start', '进游戏跑断言', 'TEST'],
  ['modcrafting_open_workbench', '打开浏览器工作台', 'WORKBENCH'],
];
const SP = 16, FRONT = 14.5, GW = 11.2, GH = 6.3;
const WALL_Z = -SP * 8 - 34;
const COLX = (c) => (c - 4.5) * 2.05, ROWY = (r) => (1 - r) * 2.05 + 0.6;
// 证据等级（docs/core-contracts.md）：8 格 Fabric 真实编译；fabric@1.21.4 另有内置 Observer；其余 declared
const statusOf = (r, c) => (r === 0 && VERSIONS[c] === '1.21.4' ? 2 : r === 0 && VERSIONS[c] !== '26.1' && VERSIONS[c] !== '26.3' ? 1 : 0);
const ST_COL = ['#27304a', '#5b8cff', '#ffd36b'];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();

function drawGate(ctx, w, h, i) {
  const [name, cn, tag] = TOOLS8[i];
  ctx.fillStyle = '#04060e'; ctx.fillRect(0, 0, w, h); // 底色：遮住后面的门框，文字才读得清
  const gold = i === 5 || i === 6;
  const col = gold ? PAL.gold : PAL.blue;
  ctx.strokeStyle = 'rgba(134,185,254,0.16)'; ctx.lineWidth = 2;
  for (let k = 1; k < 8; k++) { ctx.beginPath(); ctx.moveTo(0, (h * k) / 8); ctx.lineTo(w, (h * k) / 8); ctx.stroke(); }
  ctx.fillStyle = col; ctx.font = `700 44px ${FONT.wide}`; ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left'; ctx.fillText(`0${i + 1}`, 70, 110);
  ctx.fillStyle = 'rgba(238,243,255,0.5)'; ctx.font = `500 34px ${FONT.mono}`; ctx.fillText('/ 08', 150, 110);
  ctx.textAlign = 'right'; ctx.fillStyle = col; ctx.font = `500 34px ${FONT.mono}`; ctx.fillText(tag, w - 70, 110);
  ctx.textAlign = 'center';
  ctx.shadowColor = col; ctx.shadowBlur = 30; ctx.fillStyle = '#ffffff';
  // 工具名自适应画幅
  let fs = 78;
  ctx.font = `700 ${fs}px ${FONT.mono}`;
  const mw = ctx.measureText(name).width;
  if (mw > w - 150) { fs = Math.floor((fs * (w - 150)) / mw); ctx.font = `700 ${fs}px ${FONT.mono}`; }
  ctx.fillText(name, w / 2, h / 2 + 10);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(238,243,255,0.86)'; ctx.font = `700 58px ${FONT.sans}`; ctx.fillText(cn, w / 2, h / 2 + 120);
}

export const s3 = {
  id: 's3', from: 32, to: 48,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#02030a', bottom: '#070f2a', glow: '#0d2252' }));
    const stars = makeStars(1400, 420, 41);
    stars.material.uniforms.uScale.value = 0.8;
    scene.add(stars);
    const grid = makeGrid(700, 140, '#2448c0', 0.22);
    grid.position.y = -3.2;
    scene.add(grid);
    scene.add(makeLights({ keyI: 2.2, fillI: 1.2 }));
    const dust = new Dust(180, { px: 260, max: 8 });
    scene.add(dust.points);

    const barMat = new THREE.MeshBasicMaterial({ color: '#86b9fe', toneMapped: false });
    const barMatG = new THREE.MeshBasicMaterial({ color: '#ffd36b', toneMapped: false });
    const barGeo = new THREE.BoxGeometry(1, 1, 1);
    const gates = [];
    TOOLS8.forEach((_, i) => {
      const g = new THREE.Group();
      const mat = i === 5 || i === 6 ? barMatG : barMat;
      const t = 0.09;
      const mk = (sx, sy, x, y) => { const m = new THREE.Mesh(barGeo, mat); m.scale.set(sx, sy, t); m.position.set(x, y, 0); g.add(m); };
      mk(GW, t, 0, GH / 2); mk(GW, t, 0, -GH / 2); mk(t, GH, -GW / 2, 0); mk(t, GH, GW / 2, 0);
      const plane = textPlane(GW - 0.4, GH - 0.4, (ctx, w, h) => drawGate(ctx, w, h, i), { pxPerUnit: 100 });
      plane.position.z = -0.05;
      g.add(plane);
      g.userData = { plane };
      g.position.set(0, 0, -SP * i - FRONT);
      scene.add(g);
      gates.push(g);
    });

    // 30 格目标矩阵
    const wall = new THREE.InstancedMesh(new THREE.BoxGeometry(1.75, 1.75, 1.1),
      addEdgeGlow(new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.25 }), { gain: 1.3, width: 0.06, half: [0.875, 0.875, 0.55] }), 30);
    wall.castShadow = true; wall.receiveShadow = true; wall.frustumCulled = false;
    wall.material.onBeforeCompile = ((prev) => (sh, r) => { prev(sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n\ttotalEmissiveRadiance += vColor.rgb * 0.4;\n#endif'); })(wall.material.onBeforeCompile);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 10; c++) wall.setColorAt(r * 10 + c, _c.set(ST_COL[statusOf(r, c)]));
    scene.add(wall);
    scene.userData = { cam, stars, grid, dust, gates, wall };
    env.s3 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, grid, dust, gates, wall } = env.s3.userData;
    env.scene = env.s3; env.camera = cam;
    const bt = u / BP + 32;
    const slam = sat((bt - EV.matrixSlam) / 0.35);
    const hitP = decay((bt - EV.matrixSlam) * BP, 7);

    if (bt < EV.matrixSlam) {
      const i = Math.min(7, Math.floor(bt - 32)), p = bt - 32 - i;
      const whip = eout(Math.min(1, p / 0.2), 3);
      cam.position.set((i % 2 ? 1 : -1) * 0.9 * (1 - p * 0.4), 0.2 + (i % 3 - 1) * 0.35, -SP * (i - 1 + whip) - p * 1.0);
      cam.rotation.set(0, 0, (i % 2 ? -1 : 1) * 0.05 * (1 - whip * 0.6));
      cam.fov = 40 + decay(p * BP, 12) * 5;
      cam.updateProjectionMatrix();
    } else {
      const a = 0.12 + (bt - EV.matrixSlam) * 0.03;
      cam.position.set(Math.sin(a) * 7 + shake(t, 7) * hitP * 0.8, 1.4 + shake(t, 8) * hitP * 0.8, WALL_Z + lerp(40, 30, eout(slam, 3)) - (bt - EV.matrixSlam) * 0.25);
      cam.fov = 40 - hitP * 3;
      cam.lookAt(0, 0.4, WALL_Z);
      cam.updateProjectionMatrix();
    }
    const cur = Math.min(7, Math.floor(bt - 32));
    gates.forEach((g, i) => {
      g.visible = bt < EV.matrixSlam + 0.3;
      g.userData.plane.visible = i === cur; // 文字只挂在当前这道门上，后面的门框保持干净的隧道感
    });

    // 矩阵：按列弹入
    for (let r = 0; r < 3; r++) for (let c = 0; c < 10; c++) {
      const p = sat((bt - EV.matrixSlam - c * 0.2 - r * 0.05) / 0.3);
      const e = backOut(p, 2.2);
      const pulse = decay((bt - 44) * BP, 5) * (r === 0 && VERSIONS[c] === '1.21.4' ? 0.35 : 0);
      _p.set(COLX(c), ROWY(r), WALL_Z - (1 - e) * 14);
      _s.set(Math.max(0.0001, e * (1 + pulse)), Math.max(0.0001, e * (1 + pulse)), Math.max(0.0001, e));
      _m.compose(_p, _q.identity(), _s);
      wall.setMatrixAt(r * 10 + c, _m);
    }
    wall.instanceMatrix.needsUpdate = true;
    wall.material.userData.edge.uEdgeGain.value = 1.3 + hitP * 3;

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
    const bt = u / BP + 32;
    const cut = bt < EV.matrixSlam ? decay((bt % 1) * BP, 12) : 0;
    const hitP = decay((bt - EV.matrixSlam) * BP, 7);
    return { mb: 10, ca: 1.2 + cut * 5 + hitP * 8, zoom: cut * 0.7 + hitP * 0.9, flash: cut * 0.14 + hitP * 0.38, vig: 0.42, exposure: 1.1 + hitP * 0.1 };
  },

  draw(ctx, t, u, env) {
    const bt = u / BP + 32;
    const hitP = decay((bt - EV.matrixSlam) * BP, 6);
    if (bt < EV.matrixSlam) {
      const i = Math.min(7, Math.floor(bt - 32)), p = bt - 32 - i;
      // 8 段进度
      for (let k = 0; k < 8; k++) {
        ctx.fillStyle = k < i ? 'rgba(238,243,255,0.6)' : k === i ? PAL.blue : 'rgba(238,243,255,0.15)';
        ctx.fillRect(150 + k * 58, 880, 48, 5);
      }
      text(ctx, `${String(i + 1).padStart(2, '0')} / 08`, 150, 860, { size: 18, font: FONT.mono, color: PAL.dim, ls: 4 });
      caption(ctx, t, 32.3, '47 个 MCP 工具，Agent 直接调用', { dur: 3.4 });
    } else {
      const cam = env.camera;
      const a0 = sat((bt - EV.matrixSlam) / 0.4);
      // 标题
      ctx.save(); ctx.globalAlpha = a0;
      const sc = 1 + hitP * 0.08;
      ctx.translate(150, 200); ctx.scale(sc, sc); ctx.translate(-150, -200);
      glowText(ctx, '47', 150, 236, { size: 150, font: FONT.wide, weight: 900, color: PAL.gold, glow: PAL.gold, blur: 34 });
      const w46 = measure(ctx, '47', { size: 150, font: FONT.wide, weight: 900 });
      glowText(ctx, '个 MCP 工具', 150 + w46 + 28, 222, { size: 62, color: PAL.ink, glow: PAL.azure, blur: 22 });
      ctx.restore();
      // 行 / 列标签（跟着 3D 矩阵走）
      const la = sat((bt - EV.matrixSlam - 0.6) / 0.5);
      ctx.save(); ctx.globalAlpha = la;
      for (let r = 0; r < 3; r++) {
        const [x, y] = project(cam, COLX(-0.5) - 1.1, ROWY(r), WALL_Z);
        text(ctx, LOADERS[r], x, y, { size: 22, font: FONT.mono, weight: 700, color: r === 0 ? PAL.blue : PAL.dim, align: 'right', base: 'middle' });
      }
      for (let c = 0; c < 10; c++) {
        const [x, y] = project(cam, COLX(c), ROWY(0) + 1.35, WALL_Z);
        const gold = VERSIONS[c].startsWith('26');
        text(ctx, VERSIONS[c], x, y, { size: 17, font: FONT.mono, weight: 500, color: gold ? PAL.gold : PAL.ink, align: 'center', base: 'middle', alpha: 0.9 });
      }
      ctx.restore();
      // 公式
      const f = sat((bt - 42) / 0.4);
      if (f > 0) {
        const y = 868 + (1 - expoOut(f)) * 24;
        ctx.save(); ctx.globalAlpha = f;
        text(ctx, '30', 150, y, { size: 76, font: FONT.wide, weight: 900, color: PAL.ink });
        text(ctx, '个目标  =  10 个版本  ×  3 个加载器', 262, y - 6, { size: 34, font: FONT.sans, weight: 700, color: PAL.ink, ls: 2 });
        ctx.restore();
      }
      // 图例
      const lg = sat((bt - 44) / 0.4);
      if (lg > 0) {
        ctx.save(); ctx.globalAlpha = lg;
        const items = [[PAL.gold, '内置 Observer 实机测试'], [PAL.blue, '真实编译通过'], ['#4a5578', '已声明 · 尚未编译']];
        let x = 150;
        items.forEach(([col, lab]) => {
          ctx.fillStyle = col; ctx.fillRect(x, 912, 22, 22);
          text(ctx, lab, x + 34, 930, { size: 20, font: FONT.sans, color: PAL.dim, base: 'middle' });
          x += 34 + measure(ctx, lab, { size: 20, font: FONT.sans }) + 48;
        });
        ctx.restore();
      }
    }
    hud(ctx, t, { alpha: 0.9 });
  },
};
