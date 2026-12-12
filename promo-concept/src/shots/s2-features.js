// S2 FEATURES（第 5–8 小节，16–32 拍）：四个能力，每个一小节。
//   16–20 内容    → 像素贴图放大成 3D 体素物品（星辉镐），带 16×16 网格与调色板
//   20–24 配方    → 合成台 3×3：木棍 ×2 + 宝石 ×3 → 星辉镐
//   24–28 体素    → 小屋逐块搭建，镜头环绕
//   28–32 游戏测试 → 角色跑过方块跑道，每步一个断言通过

import * as THREE from 'three';
import { B, BP, EV } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1, hash2, clamp } from '../gfx.js';
import { hud, text, glowText, charReveal, caption, rr, chip, brackets, crosshair, measure } from '../ui.js';
import { makeStars, makeGrid, makeBackdrop, makeLights, Dust, glowTexture } from '../world.js';
import { PICKAXE, PICK_PAL, GEM, GEM_PAL, STICK, STICK_PAL, spriteMesh, spriteCells, glowMat, addEdgeGlow } from '../vox.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();
const _e = new THREE.Euler();
const W = 1920, H = 1080;
const F0 = EV.feature[0];

// ── 跑道上的小角色（像素小人，12×16） ──
const BOT = [
  '....oooo....',
  '...ohhhho...',
  '...ohsssho..',
  '...ossssso..',
  '....oooo....',
  '..oobbbboo..',
  '.obbbbbbbbo.',
  '.osbbbbbbso.',
  '.osbbbbbbso.',
  '..obbbbbbo..',
  '...oddddo...',
  '...odd.ddo..',
  '...odd.ddo..',
  '...ooo.ooo..',
];
const BOT_PAL = { o: '#101827', h: '#ffd36b', s: '#f2c9a0', b: '#5b8cff', d: '#2b3a67' };

function heading(ctx, t, beat, idx, cn, en, { y = 190 } = {}) {
  const p = t - B(beat);
  if (p < 0) return;
  const a = sat(p / 0.12);
  const slide = (1 - expoOut(sat(p / 0.45))) * 70;
  ctx.save();
  ctx.globalAlpha = a;
  // 序号
  text(ctx, `0${idx + 1}`, 150 + slide, y + 6, { size: 30, font: FONT.wide, weight: 900, color: PAL.gold, alpha: 0.95 });
  ctx.fillStyle = PAL.gold; ctx.fillRect(150 + slide, y + 26, 46, 3);
  glowText(ctx, cn, 222 + slide, y + 18, { size: 78, color: PAL.ink, glow: PAL.azure, blur: 26 });
  const w = measure(ctx, cn, { size: 78, font: FONT.display });
  text(ctx, en, 222 + slide + w + 30, y + 12, { size: 19, font: FONT.mono, color: PAL.dim, ls: 5 });
  ctx.restore();
}

export const s2 = {
  id: 's2', from: 16, to: 32,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#02030a', bottom: '#070f2a', glow: '#0d2252' }));
    const stars = makeStars(1400, 420, 31);
    stars.material.uniforms.uScale.value = 0.8;
    scene.add(stars);
    const grid = makeGrid(700, 140, '#2448c0', 0.22);
    grid.position.y = -0.01;
    scene.add(grid);
    scene.add(makeLights({ keyI: 2.6, fillI: 1.3 }));
    const dust = new Dust(180, { px: 260, max: 8 });
    scene.add(dust.points);

    // A. 内容：体素星辉镐
    const pick = spriteMesh(PICKAXE, PICK_PAL, { depth: 1, em: 0.55, emHot: 1.7, hot: 'yh' });
    scene.add(pick);
    const pickLight = new THREE.PointLight('#ffd36b', 0, 60, 1.5);
    scene.add(pickLight);

    // B. 配方：合成台 + 原料
    const craft = new THREE.Group();
    const slots = [];
    const layout = [null, 'stick', 'stick', null, 'gem', null, 'gem', 'gem', 'gem'];
    layout.forEach((kind, i) => {
      const x = (i % 3 - 1) * 3.4, y = (1 - Math.floor(i / 3)) * 3.4;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 0.5), new THREE.MeshStandardMaterial({ color: '#1c2742', roughness: 0.5, metalness: 0.4, emissive: '#2448c0', emissiveIntensity: 0.35 }));
      frame.position.set(x, y, -1.6); frame.receiveShadow = true;
      craft.add(frame);
      let item = null;
      if (kind) {
        const rows = kind === 'stick' ? STICK : GEM, pal = kind === 'stick' ? STICK_PAL : GEM_PAL;
        item = spriteMesh(rows, pal, { depth: 1, em: 0.6, emHot: 0.9, hot: 'hwy' });
        item.scale.setScalar(0.17); item.position.set(x, y, -0.8);
        item.userData.home = new THREE.Vector3(x, y, -0.8);
        craft.add(item);
      }
      slots.push({ kind, item, pos: new THREE.Vector3(x, y, -0.8), land: -1 });
    });
    const outSlot = new THREE.Mesh(new THREE.BoxGeometry(4.4, 4.4, 0.5), addEdgeGlow(new THREE.MeshStandardMaterial({ color: '#141c33', roughness: 0.6, metalness: 0.3 }), { color: '#ffd36b', gain: 1.6, width: 0.07 }));
    outSlot.position.set(11.5, 0, -1.6);
    craft.add(outSlot);
    const outPick = spriteMesh(PICKAXE, PICK_PAL, { depth: 1, em: 0.55, emHot: 1.7, hot: 'yh' });
    outPick.scale.setScalar(0.0001); outPick.position.set(11.5, 0, -0.6);
    craft.add(outPick);
    const craftLight = new THREE.PointLight('#ffd36b', 0, 50, 1.5);
    craftLight.position.set(11.5, 0, 4);
    craft.add(craftLight);
    scene.add(craft);

    // C. 体素：小屋逐块搭建
    const house = new THREE.Group();
    const hc = [];
    const wall = (x, z) => { for (let y = 0; y < 4; y++) hc.push({ p: [x, y, z], c: y === 0 ? '#6b5a48' : ((x + z + y) % 2 ? '#d9c9a3' : '#c8b68e'), roof: false }); };
    for (let x = -3; x <= 3; x++) for (let z = -2; z <= 2; z++) if (Math.abs(x) === 3 || Math.abs(z) === 2) wall(x, z);
    for (let y = 1; y < 3; y++) { hc.push({ p: [3, y, 0], c: '#86b9fe', roof: false, glass: true }); hc.push({ p: [-3, y, 0], c: '#86b9fe', roof: false, glass: true }); }
    hc.push({ p: [-3, 0, 0], c: '#5a4a3a', roof: false }, { p: [-3, 1, 0], c: '#5a4a3a', roof: false }, { p: [-3, 2, 0], c: '#5a4a3a', roof: false });
    for (let l = 0; l < 4; l++) for (let x = -3 - l * 0 ; x <= 3 + l * 0; x++) for (let z = -2 - 1; z <= 2 + 1; z++) {
      if (Math.abs(z) <= 2 - l) continue;
      hc.push({ p: [x, 4 + l, z], c: l % 2 ? '#c0392b' : '#e0563f', roof: true });
    }
    for (let x = -3; x <= 3; x++) for (let z = -2; z <= 2; z++) if (!(Math.abs(x) === 3 || Math.abs(z) === 2)) hc.push({ p: [x, 3, z], c: '#8a6f4d', roof: false });
    hc.sort((a, b) => (a.p[1] - b.p[1]) || (a.p[0] - b.p[0]));
    const hMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), addEdgeGlow(glowMat({ em: 0.16, roughness: 0.75 }), { gain: 0.35, width: 0.05 }), hc.length);
    hMesh.castShadow = true; hMesh.receiveShadow = true; hMesh.frustumCulled = false;
    hc.forEach((c, i) => { _c.set(c.c); hMesh.setColorAt(i, _c); });
    house.add(hMesh);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(11, 0.4, 9), new THREE.MeshStandardMaterial({ color: '#2f7d5b', roughness: 0.85 }));
    floor.position.y = -0.2; floor.receiveShadow = true;
    house.add(floor);
    scene.add(house);

    // D. 游戏测试：跑道 + 角色
    const track = new THREE.Group();
    const pads = [];
    for (let i = 0; i < 9; i++) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1, 3.2), glowMat({ em: 0.25, roughness: 0.5 }));
      pad.position.set(0, 0.5, -i * 4.2);
      pad.castShadow = true; pad.receiveShadow = true;
      _c.set('#2a3550'); pad.material.color.set('#2a3550');
      track.add(pad);
      pads.push(pad);
    }
    const bot = spriteMesh(BOT, BOT_PAL, { depth: 0.8, em: 0.5 });
    bot.scale.setScalar(0.16);
    track.add(bot);
    const botLight = new THREE.PointLight('#86b9fe', 0, 30, 1.6);
    track.add(botLight);
    const gate = new THREE.Group();
    const gmat = new THREE.MeshStandardMaterial({ color: '#86b9fe', emissive: '#5b8cff', emissiveIntensity: 1.6, roughness: 0.3 });
    for (const sx of [-2.6, 2.6]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6, 0.5), gmat); p.position.set(sx, 3.5, 0); gate.add(p); }
    const top = new THREE.Mesh(new THREE.BoxGeometry(5.7, 0.5, 0.5), gmat); top.position.set(0, 6.5, 0); gate.add(top);
    gate.position.set(0, 0, -8 * 4.2);
    track.add(gate);
    scene.add(track);

    scene.userData = { cam, stars, grid, dust, pick, pickLight, craft, slots, outPick, outSlot, craftLight, house, hMesh, hc, track, pads, bot, botLight, gate, gmat };
    env.s2 = scene;
  },

  frame(t, u, env) {
    const S = env.s2.userData;
    const { cam, stars, grid, dust } = S;
    env.scene = env.s2; env.camera = cam;
    const bt = u / BP + 16;
    const seg = clamp(Math.floor((bt - 16) / 4), 0, 3);
    const lb = bt - (16 + seg * 4); // 本小节内的拍
    const lp = lb * BP; // 本小节内的秒

    // 复位
    S.pick.visible = false; S.craft.visible = false; S.house.visible = false; S.track.visible = false;
    S.pickLight.intensity = 0; S.craftLight.intensity = 0;
    cam.fov = 40;

    if (seg === 0) {
      // ── 内容：贴图 → 体素 ──
      S.pick.visible = true;
      const grow = expoOut(sat(lb / 1.2));
      const sc = lerp(0.3, 0.6, grow) * (1 + decay(lb * BP, 7) * 0.03);
      S.pick.scale.setScalar(sc);
      S.pick.position.set(lerp(-3, 2.2, eout(sat(lb / 3.5), 2)), 8.2, 0);
      S.pick.rotation.set(0.1, lerp(-1.1, 0.45, eout(sat(lb / 3.6), 2)) + Math.sin(lb * 0.5) * 0.08, -0.2);
      S.pickLight.position.set(4, 10, 9); S.pickLight.intensity = 70 * sat(lb / 1.5);
      cam.position.set(0, 9, 34); cam.lookAt(0, 8.2, 0);
    } else if (seg === 1) {
      // ── 配方：原料落位 → 合成 ──
      S.craft.visible = true;
      const land = [0.3, 0.5, 0.7, 0.9, 1.1]; // 五个原料落位时刻（拍）
      let k = 0;
      for (const s of S.slots) {
        if (!s.item) continue;
        const p = sat((lb - land[k]) / 0.35);
        const h = s.item.userData.home;
        s.item.position.set(h.x + (1 - eout(p, 3)) * 3 * (k % 2 ? 1 : -1), h.y + (1 - eout(p, 3)) * 9, h.z + (1 - eout(p, 3)) * 14);
        s.item.rotation.set((1 - p) * 2.5, (1 - p) * 3, 0);
        s.item.scale.setScalar(0.17 * Math.max(0.0001, backOut(sat(p * 1.6), 2)));
        k++;
      }
      const make = sat((lb - 2) / 0.6);
      const pop = backOut(make, 2.2);
      S.outPick.scale.setScalar(Math.max(0.0001, pop * 0.3 * (1 + decay((lb - 2) * BP, 6) * 0.12)));
      S.outPick.rotation.set(0, lb > 2 ? Math.sin((lb - 2) * 1.5) * 0.55 : 0, -0.2);
      S.outSlot.material.userData.edge.uEdgeGain.value = 1.4 + decay((lb - 2) * BP, 6) * 5;
      S.craftLight.intensity = decay((lb - 2) * BP, 5) * 70;
      const push = eout(sat((lb - 2) / 2), 2);
      cam.position.set(lerp(3.5, 6, push), lerp(-0.5, 1.2, push), lerp(36, 31, push));
      cam.lookAt(5, 0, 0);
    } else if (seg === 2) {
      // ── 体素：逐块搭建 ──
      S.house.visible = true;
      const total = S.hc.length;
      const built = sat(lb / 3.4) * total;
      for (let i = 0; i < total; i++) {
        const p = sat(built - i);
        const e = backOut(p, 2.2);
        const c = S.hc[i];
        _p.set(c.p[0], c.p[1] + 0.5 + (1 - e) * 7, c.p[2]);
        _s.setScalar(p <= 0 ? 0.0001 : 0.3 + 0.7 * e);
        _m.compose(_p, _q.identity(), _s);
        S.hMesh.setMatrixAt(i, _m);
      }
      S.hMesh.instanceMatrix.needsUpdate = true;
      const a = lerp(-0.75, 0.9, eout(sat(lb / 4), 1.6));
      cam.position.set(Math.sin(a) * 25, 9.5 - sat(lb / 4) * 1.5, Math.cos(a) * 25);
      cam.lookAt(0, 3.2, 0);
    } else {
      // ── 游戏测试：角色跑过跑道 ──
      S.track.visible = true;
      const run = eout(sat(lb / 3.4), 1.5) * 8; // 0..8 个垫子
      const z = -run * 4.2;
      const hop = Math.abs(Math.sin(run * Math.PI)) * 1.3;
      S.bot.position.set(0, 1 + hop, z);
      S.bot.rotation.y = Math.PI; // 背对镜头往前跑
      const squash = 1 + Math.cos(run * TAU) * 0.08;
      S.bot.scale.set(0.16 / squash, 0.16 * squash, 0.16);
      S.botLight.position.set(0, 4, z + 2); S.botLight.intensity = 14;
      S.pads.forEach((pad, i) => {
        const passed = i <= run && run > i - 0.4;
        pad.material.color.set(passed ? '#3f8f6a' : '#2a3550');
        pad.position.y = 0.5 - decay((run - i) * 0.18, 6) * 0.25 * (run >= i ? 1 : 0);
      });
      S.gmat.emissiveIntensity = 1.6 + decay((lb - 3.4) * BP, 5) * 5;
      const a = lerp(0.55, 0.1, sat(lb / 4));
      cam.position.set(Math.sin(a) * 15, 9, z + 15 * Math.cos(a));
      cam.lookAt(0, 2.5, z - 6);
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
    const bt = u / BP + 16;
    const seg = clamp(Math.floor((bt - 16) / 4), 0, 3);
    const lb = bt - (16 + seg * 4);
    const cut = decay(lb * BP, 16);
    const evt = seg === 1 ? decay((lb - 2) * BP, 7) : seg === 3 ? decay((lb - 3.4) * BP, 7) : 0;
    return {
      mb: 6,
      ca: 1.2 + cut * 5 + evt * 5,
      zoom: cut * 0.6 + evt * 0.5,
      flash: cut * 0.3 + evt * 0.3,
      vig: 0.42,
      exposure: 1.1 + evt * 0.12,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 16;
    const seg = clamp(Math.floor((bt - 16) / 4), 0, 3);
    const lb = bt - (16 + seg * 4);
    const lp = lb * BP;

    // 切镜瞬间：一道横向光带扫过
    const sweep = decay(lp, 9);
    if (sweep > 0.02) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(134,185,254,0)'); g.addColorStop(0.5, `rgba(134,185,254,${0.22 * sweep})`); g.addColorStop(1, 'rgba(134,185,254,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }

    if (seg === 0) {
      heading(ctx, t, 16, 0, '内容', 'ITEM · BLOCK · FOOD · TOOL · ARMOR · ENTITY');
      // 左侧：16×16 像素画布（放大镜）
      const a = sat(lp / 0.3);
      const px = 22, ox = 150, oy = 330, size = px * 16;
      ctx.save();
      ctx.globalAlpha = a;
      rr(ctx, ox - 14, oy - 14, size + 28, size + 28, 10);
      ctx.fillStyle = 'rgba(8,12,24,0.78)'; ctx.fill();
      ctx.strokeStyle = 'rgba(134,185,254,0.6)'; ctx.lineWidth = 1.5; ctx.stroke();
      // 逐行扫描上色
      const rows = sat(lb / 1.4) * 16;
      PICKAXE.forEach((row, y) => {
        if (y > rows) return;
        for (let x = 0; x < 16; x++) {
          const ch = row[x];
          ctx.fillStyle = PICK_PAL[ch] || ((x + y) % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.06)');
          ctx.fillRect(ox + x * px, oy + y * px, px, px);
        }
      });
      if (rows < 16) { ctx.fillStyle = 'rgba(134,185,254,0.5)'; ctx.fillRect(ox, oy + Math.floor(rows) * px, size, 3); }
      // 像素网格
      ctx.strokeStyle = 'rgba(255,255,255,0.09)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < 16; i++) { ctx.moveTo(ox + i * px, oy); ctx.lineTo(ox + i * px, oy + size); ctx.moveTo(ox, oy + i * px); ctx.lineTo(ox + size, oy + i * px); }
      ctx.stroke();
      text(ctx, '16 × 16 px', ox, oy + size + 44, { size: 18, font: FONT.mono, color: PAL.dim, ls: 3 });
      text(ctx, 'assets/mod/texture/starlight_pickaxe.png', ox, oy + size + 72, { size: 15, font: FONT.mono, color: PAL.blue, alpha: 0.8 });
      // 调色板
      ['o', 'b', 'c', 'w', 'y', 'h'].forEach((k, i) => {
        ctx.fillStyle = PICK_PAL[k]; ctx.fillRect(ox + i * 44, oy + size + 96, 34, 34);
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.strokeRect(ox + i * 44, oy + size + 96, 34, 34);
      });
      ctx.restore();
      // 指向 3D 物体的连线
      const la = sat((lb - 1.2) / 0.4);
      if (la > 0) {
        ctx.save();
        ctx.strokeStyle = PAL.blue; ctx.globalAlpha = 0.55 * la; ctx.lineWidth = 1.5; ctx.setLineDash([6, 8]); ctx.lineDashOffset = -u * 50;
        ctx.beginPath(); ctx.moveTo(ox + size + 20, oy + size / 2); ctx.lineTo(lerp(ox + size + 20, 1010, eout(la, 2)), lerp(oy + size / 2, 520, eout(la, 2))); ctx.stroke();
        ctx.restore();
      }
      // 右侧参数面板
      const pa = sat((lb - 1.8) / 0.4);
      if (pa > 0) {
        ctx.save(); ctx.globalAlpha = pa;
        const bx = 1500 + (1 - expoOut(pa)) * 50;
        text(ctx, 'PROPERTIES', bx, 372, { size: 16, font: FONT.mono, color: PAL.dim, ls: 5 });
        const rowsD = [['id', 'starlight_pickaxe'], ['type', 'tool'], ['material', 'diamond'], ['durability', '1561'], ['attack', '+5'], ['light', 'level 12']];
        rowsD.forEach((r, i) => {
          const ra = sat((lb - 2 - i * 0.2) / 0.25);
          if (ra <= 0) return;
          const y = 420 + i * 50;
          ctx.globalAlpha = pa * ra;
          text(ctx, r[0], bx, y, { size: 20, font: FONT.mono, color: PAL.dim });
          text(ctx, r[1], bx + 140, y, { size: 20, font: FONT.mono, color: i === 5 ? PAL.gold : PAL.ink });
          ctx.fillStyle = 'rgba(238,243,255,0.1)'; ctx.fillRect(bx, y + 16, 300, 1);
        });
        ctx.restore();
      }
      caption(ctx, t, 16.6, '先画出来，再变成真的', { dur: 1.5 });
    } else if (seg === 1) {
      heading(ctx, t, 20, 1, '配方', 'SHAPELESS · SHAPED · SMELTING');
      const pa = sat(lp / 0.25);
      ctx.save(); ctx.globalAlpha = pa;
      text(ctx, 'RECIPE', 150, 372, { size: 16, font: FONT.mono, color: PAL.dim, ls: 6 });
      const land = [0.3, 0.5, 0.7, 0.9, 1.1];
      const names = ['stick', 'stick', 'gem', 'gem', 'gem'];
      names.forEach((n, i) => {
        const p = sat((lb - land[i]) / 0.3);
        if (p <= 0) return;
        chip(ctx, 150, 430 + i * 58, `${n}  ×1`, { size: 22, h: 44, alpha: p, color: n === 'gem' ? PAL.gold : PAL.blue });
      });
      const mp = sat((lb - 2) / 0.4);
      if (mp > 0) {
        ctx.globalAlpha = pa * mp;
        text(ctx, '→', 150, 430 + 5 * 58 - 8, { size: 34, font: FONT.wide, weight: 700, color: PAL.gold });
        chip(ctx, 210, 430 + 5 * 58 - 18, 'starlight_pickaxe', { size: 22, h: 44, color: PAL.gold, textColor: PAL.warm, glow: decay((lb - 2) * BP, 5) });
      }
      ctx.restore();
      // 合成完成的闪光圈
      const fl = decay((lb - 2) * BP, 6);
      if (fl > 0.02) {
        ctx.save();
        ctx.strokeStyle = PAL.warm; ctx.globalAlpha = fl * 0.9; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(1262, 540, 60 + (1 - fl) * 420, 0, TAU); ctx.stroke();
        ctx.restore();
      }
      caption(ctx, t, 22, '配方交给 Agent 写', { dur: 1.5 });
    } else if (seg === 2) {
      heading(ctx, t, 24, 2, '体素', '3D MODEL · ENTITY · BLOCK');
      const total = S_HC();
      const built = Math.floor(sat(lb / 3.4) * total);
      ctx.save(); ctx.globalAlpha = sat(lp / 0.25);
      text(ctx, 'VOXEL', 1560, 372, { size: 16, font: FONT.mono, color: PAL.dim, ls: 6 });
      glowText(ctx, String(built).padStart(3, '0'), 1560, 470, { size: 96, font: FONT.wide, weight: 900, color: PAL.ink, glow: PAL.azure, blur: 24 });
      text(ctx, 'BLOCKS PLACED', 1560, 510, { size: 16, font: FONT.mono, color: PAL.dim, ls: 4 });
      ctx.fillStyle = 'rgba(238,243,255,0.14)'; ctx.fillRect(1560, 536, 230, 4);
      ctx.fillStyle = PAL.blue; ctx.fillRect(1560, 536, 230 * sat(lb / 3.4), 4);
      ctx.restore();
      caption(ctx, t, 24.6, '方块垒方块，垒出你的世界', { dur: 1.5 });
    } else {
      heading(ctx, t, 28, 3, '游戏测试', 'RUN · ASSERT · REPORT');
      // 每过一个垫子弹出一条断言
      const run = eout(sat(lb / 3.4), 1.5) * 8;
      const checks = ['canRunTests = true', 'block placed', 'item in inventory', 'recipe crafts', 'entity spawned', 'no crash in log', 'screenshot ok', 'cleanup done', 'PASS'];
      ctx.save(); ctx.globalAlpha = sat(lp / 0.25);
      text(ctx, 'ASSERTIONS', 1520, 372, { size: 16, font: FONT.mono, color: PAL.dim, ls: 6 });
      checks.forEach((c, i) => {
        const p = sat((run - i + 0.6) / 0.3);
        if (p <= 0) return;
        const y = 412 + i * 44;
        const last = i === checks.length - 1;
        const fl = decay((run - i + 0.6) * 0.14, 8) * (p < 1 ? 1 : 0.25);
        ctx.globalAlpha = sat(lp / 0.25) * p;
        ctx.fillStyle = last ? PAL.gold : PAL.green;
        ctx.beginPath(); ctx.moveTo(1522, y - 14); ctx.lineTo(1534, y - 4); ctx.lineTo(1522, y + 6); ctx.lineTo(1518, y + 2); ctx.lineTo(1528, y - 4); ctx.lineTo(1518, y - 10); ctx.closePath(); ctx.fill();
        text(ctx, c, 1550, y, { size: 22, font: FONT.mono, weight: last ? 700 : 500, color: last ? PAL.gold : PAL.ink });
        if (fl > 0.05) { ctx.fillStyle = `rgba(126,224,138,${0.25 * fl})`; ctx.fillRect(1510, y - 26, 330, 36); }
      });
      ctx.restore();
      caption(ctx, t, 28.6, '不是截图，是真跑一遍', { dur: 1.5 });
    }
    hud(ctx, t, { alpha: 0.9 });
  },
};

// 建造块数（draw 里用，避免依赖 scene）
let _hc = 0;
function S_HC() { if (!_hc) { const n = 0; _hc = 1; } return HC_COUNT; }
const HC_COUNT = (() => {
  let n = 0;
  for (let x = -3; x <= 3; x++) for (let z = -2; z <= 2; z++) if (Math.abs(x) === 3 || Math.abs(z) === 2) n += 4;
  n += 6 + 3;
  for (let l = 0; l < 4; l++) for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) if (Math.abs(z) > 2 - l) n++;
  n += 5 * 3;
  return n;
})();
