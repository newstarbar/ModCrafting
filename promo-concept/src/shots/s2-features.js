// S2 FEATURES（第 5–8 小节，16–32 拍）：
// 极简大字 + 纯视觉版：彻底移除所有英文小副标、属性表、配方小列表、9行小字断言列表，仅留 84px+ 巨字标题与高精度 3D 演绎。

import * as THREE from 'three';
import { B, BP } from '../timeline.js';
import { sat, lerp, eout, expoOut, backOut, decay, TAU, PAL, FONT, hash1, clamp } from '../gfx.js';
import { hud, glowText, caption, rr } from '../ui.js';
import { makeStars, makeGrid, makeBackdrop, makeLights, Dust } from '../world.js';
import { PICKAXE, PICK_PAL, GEM, GEM_PAL, STICK, STICK_PAL, spriteMesh } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';
import { createSteveRig } from '../assets3d/steve.ts';
import { createAllayRig } from '../assets3d/allay.ts';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const W = 1920, H = 1080;

function buildHouseCells() {
  const hc = [];
  const used = new Set();
  const put = (x, y, z, kind) => {
    const key = `${x},${y},${z}`;
    if (used.has(key)) return;
    used.add(key);
    hc.push({ p: [x, y, z], kind });
  };
  for (let y = 0; y < 4; y++) {
    for (let x = -3; x <= 3; x++) {
      for (let z = -2; z <= 2; z++) {
        if (!(Math.abs(x) === 3 || Math.abs(z) === 2)) continue;
        if (z === 2 && x === 0 && (y === 1 || y === 2)) { put(x, y, z, 'spruce_planks'); continue; }
        if (z === 2 && Math.abs(x) === 2 && y === 2) { put(x, y, z, 'glass'); continue; }
        if (Math.abs(x) === 3 && z === 0 && y === 2) { put(x, y, z, 'glass'); continue; }
        if (Math.abs(x) === 3 && Math.abs(z) === 2) { put(x, y, z, y === 0 ? 'cobble' : 'oak_log'); continue; }
        if (y === 0) { put(x, y, z, 'cobble'); continue; }
        put(x, y, z, 'oak_planks');
      }
    }
  }
  for (let l = 1; l <= 2; l++) {
    const zMax = 3 - l;
    for (const x of [-3, 3]) {
      for (let z = -(zMax - 1); z <= zMax - 1; z++) put(x, 3 + l, z, 'oak_planks');
    }
  }
  for (let l = 0; l <= 3; l++) {
    const zSpan = 3 - l;
    for (let x = -4; x <= 4; x++) {
      if (zSpan === 0) put(x, 4 + l, 0, 'spruce_planks');
      else { put(x, 4 + l, zSpan, 'spruce_planks'); put(x, 4 + l, -zSpan, 'spruce_planks'); }
    }
  }
  for (let y = 5; y <= 8; y++) put(2, y, -1, 'cobble');
  hc.sort((a, b) => (a.p[1] - b.p[1]) || (a.p[0] - b.p[0]) || (a.p[2] - b.p[2]));
  return hc;
}
const HOUSE_CELLS = buildHouseCells();
const HC_COUNT = HOUSE_CELLS.length;

function bigHeading(ctx, t, beat, idx, cn) {
  const p = t - B(beat);
  if (p < 0) return;
  const a = sat(p / 0.14);
  const slide = (1 - expoOut(sat(p / 0.42))) * 56;
  ctx.save();
  ctx.globalAlpha = a;
  glowText(ctx, `0${idx + 1}`, 120 + slide, 168, { size: 58, font: FONT.wide, weight: 900, color: PAL.gold, glow: PAL.gold, blur: 10 });
  glowText(ctx, cn, 240 + slide, 174, { size: 84, font: FONT.display, color: PAL.ink, glow: PAL.azure, blur: 18 });
  ctx.restore();
}

export const s2 = {
  id: 's2', from: 16, to: 32,
  init(env) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2('#070c18', 0.0055);
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#04060d', bottom: '#091121', glow: '#12203b' }));
    const stars = makeStars(900, 420, 31);
    stars.material.uniforms.uScale.value = 0.65;
    scene.add(stars);
    const grid = makeGrid(700, 140, '#223868', 0.1);
    grid.position.y = -3.8;
    scene.add(grid);
    scene.add(makeLights({ key: '#fff7e8', keyI: 2.8, fill: '#6ca0ff', fillI: 1.1, amb: '#b8ccff', ambI: 0.72 }));
    const dust = new Dust(150, { px: 220, max: 7 });
    scene.add(dust.points);

    const pick = spriteMesh(PICKAXE, PICK_PAL, { depth: 1, em: 0.5, emHot: 1.5, hot: 'yh' });
    scene.add(pick);
    const pickLight = new THREE.PointLight('#ffd36b', 0, 60, 1.5);
    scene.add(pickLight);

    const craft = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(11.6, 11.6, 0.7), mcBlockMaterial('oak_planks', { emissiveIntensity: 0.12, roughness: 0.85 }));
    board.position.set(0, 0, -2.25); board.receiveShadow = true;
    craft.add(board);
    const slots = [];
    const layout = ['gem', 'gem', 'gem', null, 'stick', null, null, 'stick', null];
    const slotMat = mcBlockMaterial('stone_brick', { emissiveIntensity: 0.08, roughness: 0.8 });
    layout.forEach((kind, i) => {
      const x = (i % 3 - 1) * 3.4, y = (1 - Math.floor(i / 3)) * 3.4;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(2.9, 2.9, 0.45), slotMat);
      frame.position.set(x, y, -1.75); frame.receiveShadow = true;
      craft.add(frame);
      let item = null;
      if (kind) {
        const rows = kind === 'stick' ? STICK : GEM, pal = kind === 'stick' ? STICK_PAL : GEM_PAL;
        item = spriteMesh(rows, pal, { depth: 1, em: 0.55, emHot: 0.9, hot: 'hwy' });
        item.scale.setScalar(0.17); item.position.set(x, y, -0.55);
        item.userData.home = new THREE.Vector3(x, y, -0.55);
        craft.add(item);
      }
      slots.push({ kind, item, pos: new THREE.Vector3(x, y, -0.55) });
    });
    const outBoard = new THREE.Mesh(new THREE.BoxGeometry(5.4, 5.4, 0.7), mcBlockMaterial('gold_block', { emissiveIntensity: 0.22, roughness: 0.45, metalness: 0.25 }));
    outBoard.position.set(11.5, 0, -2.35);
    craft.add(outBoard);
    const outInner = new THREE.Mesh(new THREE.BoxGeometry(4.4, 4.4, 0.4), slotMat);
    outInner.position.set(11.5, 0, -1.9);
    craft.add(outInner);
    const outPick = spriteMesh(PICKAXE, PICK_PAL, { depth: 1, em: 0.55, emHot: 1.5, hot: 'yh' });
    outPick.scale.setScalar(0.0001); outPick.position.set(11.5, 0, -0.2);
    craft.add(outPick);
    const craftLight = new THREE.PointLight('#ffd36b', 0, 50, 1.5);
    craftLight.position.set(11.5, 0, 4);
    craft.add(craftLight);
    scene.add(craft);

    const house = new THREE.Group();
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const houseGroups = {};
    HOUSE_CELLS.forEach((c, idx) => {
      if (!houseGroups[c.kind]) houseGroups[c.kind] = [];
      houseGroups[c.kind].push({ ...c, idx });
    });
    const houseMeshes = [];
    for (const [kind, list] of Object.entries(houseGroups)) {
      const mat = mcBlockMaterial(kind, {
        emissiveIntensity: kind === 'glass' ? 0.35 : 0.14,
        roughness: kind === 'glass' ? 0.25 : 0.85,
      });
      const im = new THREE.InstancedMesh(boxGeo, mat, list.length);
      im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
      house.add(im);
      houseMeshes.push({ list, im });
    }
    const yard = new THREE.InstancedMesh(boxGeo, mcBlockMaterial('grass', { emissiveIntensity: 0.12, roughness: 0.88 }), 13 * 11);
    let yi = 0;
    for (let x = -6; x <= 6; x++) for (let z = -5; z <= 5; z++) {
      _m.makeTranslation(x, -0.5, z); yard.setMatrixAt(yi++, _m);
    }
    yard.receiveShadow = true;
    house.add(yard);
    scene.add(house);

    const track = new THREE.Group();
    const lampOff = mcBlockMaterial('redstone_lamp_off', { emissiveIntensity: 0.14, roughness: 0.72 });
    const lampOn = mcBlockMaterial('redstone_lamp_on', { emissiveIntensity: 0.85, roughness: 0.45 });
    const pads = [];
    for (let i = 0; i < 9; i++) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.0, 3.2), lampOff);
      pad.position.set(0, 0.5, -i * 4.2);
      pad.castShadow = true; pad.receiveShadow = true;
      track.add(pad);
      pads.push(pad);
    }

    const steveRig = createSteveRig();
    steveRig.pickaxe.visible = false;
    steveRig.shadow.visible = false;
    track.add(steveRig.root);

    const allayRig = createAllayRig();
    allayRig.shadow.visible = false;
    track.add(allayRig.root);
    track.add(allayRig.trail);

    const botLight = new THREE.PointLight('#ffd36b', 0, 32, 1.5);
    track.add(botLight);

    const gate = new THREE.Group();
    const obsMat = mcBlockMaterial('obsidian', { emissiveIntensity: 0.18, roughness: 0.55 });
    for (const sx of [-2.8, 2.8]) {
      for (let py = 0; py < 5; py++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), obsMat);
        b.position.set(sx, 1.05 + py * 1.1, 0); b.castShadow = true; gate.add(b);
      }
    }
    for (let px = -2; px <= 2; px++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), obsMat);
      b.position.set(px * 1.12, 6.55, 0); b.castShadow = true; gate.add(b);
    }
    const portalMat = new THREE.MeshBasicMaterial({ color: '#7b61ff', transparent: true, opacity: 0.48, side: THREE.DoubleSide, toneMapped: false });
    const portal = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 5.4), portalMat);
    portal.position.set(0, 3.3, 0);
    gate.add(portal);
    gate.position.set(0, 0, -8 * 4.2);
    track.add(gate);
    scene.add(track);

    scene.userData = { cam, stars, grid, dust, pick, pickLight, craft, slots, outPick, craftLight, house, houseMeshes, track, pads, lampOff, lampOn, steveRig, allayRig, botLight, portalMat };
    env.s2 = scene;
  },

  frame(t, u, env) {
    const S = env.s2.userData;
    const { cam, stars, grid, dust } = S;
    env.scene = env.s2; env.camera = cam;
    const bt = u / BP + 16;
    const seg = clamp(Math.floor((bt - 16) / 4), 0, 3);
    const lb = bt - (16 + seg * 4);

    S.pick.visible = false; S.craft.visible = false; S.house.visible = false; S.track.visible = false;
    S.pickLight.intensity = 0; S.craftLight.intensity = 0;
    cam.fov = 40;

    if (seg === 0) {
      S.pick.visible = true;
      const grow = expoOut(sat(lb / 1.2));
      const sc = lerp(0.38, 0.65, grow);
      S.pick.scale.setScalar(sc);
      S.pick.position.set(lerp(0.5, 3.2, eout(sat(lb / 3.5), 2)), 8.2, 0);
      S.pick.rotation.set(0.1, lerp(-0.55, 0.45, eout(sat(lb / 3.6), 2)) + Math.sin(lb * 0.5) * 0.08, -0.05);
      S.pickLight.position.set(4, 10, 9); S.pickLight.intensity = 65 * sat(lb / 1.5);
      cam.position.set(0, 9, 32); cam.lookAt(0.5, 8.2, 0);
    } else if (seg === 1) {
      S.craft.visible = true;
      const land = [0.3, 0.5, 0.7, 0.9, 1.1];
      let k = 0;
      for (const s of S.slots) {
        if (!s.item) continue;
        const p = sat((lb - land[k]) / 0.35);
        const h = s.item.userData.home;
        s.item.position.set(h.x + (1 - eout(p, 3)) * 2.4 * (k % 2 ? 1 : -1), h.y + (1 - eout(p, 3)) * 7, h.z + (1 - eout(p, 3)) * 10);
        s.item.rotation.set((1 - p) * 2.0, (1 - p) * 2.2, 0);
        s.item.scale.setScalar(0.17 * Math.max(0.0001, backOut(sat(p * 1.6), 2)));
        k++;
      }
      const make = sat((lb - 2) / 0.6);
      const pop = backOut(make, 2.0);
      S.outPick.scale.setScalar(Math.max(0.0001, pop * 0.30 * (1 + decay((lb - 2) * BP, 6) * 0.08)));
      S.outPick.rotation.set(0, lb > 2 ? Math.sin((lb - 2) * 1.5) * 0.4 : 0, 0);
      S.craftLight.intensity = decay((lb - 2) * BP, 5) * 55;
      const push = eout(sat((lb - 2) / 2), 2);
      cam.position.set(lerp(4.2, 5.2, push), lerp(0.5, 1.4, push), lerp(32, 28, push));
      cam.lookAt(4.5, 0, 0);
    } else if (seg === 2) {
      S.house.visible = true;
      const built = sat(lb / 3.4) * HC_COUNT;
      for (const { list, im } of S.houseMeshes) {
        for (let j = 0; j < list.length; j++) {
          const c = list[j];
          const p = sat(built - c.idx);
          const e = backOut(p, 2.0);
          _p.set(c.p[0], c.p[1] + 0.5 + (1 - e) * 6, c.p[2]);
          _s.setScalar(p <= 0 ? 0.0001 : 0.35 + 0.65 * e);
          _m.compose(_p, _q.identity(), _s);
          im.setMatrixAt(j, _m);
        }
        im.instanceMatrix.needsUpdate = true;
      }
      const a = lerp(-0.62, 0.72, eout(sat(lb / 4), 1.6));
      cam.position.set(Math.sin(a) * 25, 11.2 - sat(lb / 4) * 1.5, Math.cos(a) * 25);
      cam.lookAt(0, 3.6, 0);
    } else {
      S.track.visible = true;
      const run = eout(sat(lb / 3.4), 1.5) * 8;
      const z = -run * 4.2;
      const stride = Math.sin(run * TAU);
      const hop = Math.abs(Math.sin(run * Math.PI)) * 0.95;

      S.steveRig.update({
        x: 0, y: 1.0 + hop, z, yaw: Math.PI, scale: 1.65, lean: 0.22, bob: Math.abs(stride) * 0.08,
        headPitch: -0.08, face: 'excited', cape: true, capeWave: 0.9,
        legL: { swing: -stride * 0.95, bend: Math.max(0, stride) * 0.72 },
        legR: { swing: stride * 0.95, bend: Math.max(0, -stride) * 0.72 },
        armL: { swing: stride * 0.85, bend: 0.45, spread: 0.12 },
        armR: { swing: -stride * 0.85, bend: 0.45, spread: 0.12 },
      }, t);

      S.allayRig.update({
        x: 2.1 + Math.sin(t * 3.2) * 0.55, y: 3.6 + Math.sin(t * 5.2) * 0.45, z: z - 2.4,
        yaw: Math.PI - 0.18, scale: 2.2, wing: 1.0, glow: 1.0, tilt: Math.sin(t * 3.2) * 0.16, pitch: 0.12,
      }, t);

      S.botLight.position.set(0, 4.8, z + 2); S.botLight.intensity = 28;
      S.pads.forEach((pad, i) => {
        const passed = i <= run && run > i - 0.4;
        pad.material = passed ? S.lampOn : S.lampOff;
        pad.position.y = 0.5 - decay((run - i) * 0.18, 6) * 0.22 * (run >= i ? 1 : 0);
      });
      S.portalMat.opacity = 0.42 + Math.sin(t * 6) * 0.08 + decay((lb - 3.4) * BP, 5) * 0.35;
      const a = lerp(0.48, 0.08, sat(lb / 4));
      cam.position.set(Math.sin(a) * 15, 9.2, z + 15 * Math.cos(a));
      cam.lookAt(0.3, 3.0, z - 6);
    }
    cam.updateProjectionMatrix();
    stars.rotation.y = t * 0.01; stars.material.uniforms.uTime.value = t;
    grid.position.z = (t * 4) % 5;
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.05, r = 18 + c * 60;
      col.set(a > 0.85 ? '#ffd36b' : '#86b9fe');
      const tw = 0.25 + 0.6 * hash1(i + Math.floor(t * 6));
      return [Math.cos(ang) * r, (d - 0.2) * 36, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.5 + b];
    });
  },

  fx(t, u) {
    const bt = u / BP + 16;
    const seg = clamp(Math.floor((bt - 16) / 4), 0, 3);
    const lb = bt - (16 + seg * 4);
    const cut = decay(lb * BP, 14);
    const evt = seg === 1 ? decay((lb - 2) * BP, 7) : seg === 3 ? decay((lb - 3.4) * BP, 7) : 0;
    return { mb: 5, ca: 0.3 + cut * 0.8 + evt * 0.9, zoom: cut * 0.14 + evt * 0.16, flash: 0, vig: 0.38, exposure: 1.06 + evt * 0.06 };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 16;
    const seg = clamp(Math.floor((bt - 16) / 4), 0, 3);
    const lb = bt - (16 + seg * 4);
    const lp = lb * BP;

    if (seg === 0) {
      bigHeading(ctx, t, 16, 0, '像素贴图');
      const a = sat(lp / 0.3);
      const px = 24, ox = 150, oy = 310, size = px * 16;
      ctx.save();
      ctx.globalAlpha = a;
      rr(ctx, ox - 14, oy - 14, size + 28, size + 28, 12);
      ctx.fillStyle = 'rgba(8,12,24,0.82)'; ctx.fill();
      ctx.strokeStyle = 'rgba(134,185,254,0.55)'; ctx.lineWidth = 2; ctx.stroke();
      const rows = sat(lb / 1.4) * 16;
      PICKAXE.forEach((row, y) => {
        if (y > rows) return;
        for (let x = 0; x < 16; x++) {
          const ch = row[x];
          ctx.fillStyle = PICK_PAL[ch] || ((x + y) % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.06)');
          ctx.fillRect(ox + x * px, oy + y * px, px, px);
        }
      });
      if (rows < 16) { ctx.fillStyle = 'rgba(134,185,254,0.6)'; ctx.fillRect(ox, oy + Math.floor(rows) * px, size, 4); }
      ctx.restore();
      const la = sat((lb - 1.2) / 0.4);
      if (la > 0) {
        ctx.save();
        ctx.strokeStyle = '#66f2ff'; ctx.globalAlpha = 0.65 * la; ctx.lineWidth = 3; ctx.setLineDash([8, 10]); ctx.lineDashOffset = -u * 55;
        ctx.beginPath(); ctx.moveTo(ox + size + 24, oy + size / 2); ctx.lineTo(lerp(ox + size + 24, 960, eout(la, 2)), lerp(oy + size / 2, 510, eout(la, 2))); ctx.stroke();
        ctx.restore();
      }
      caption(ctx, t, 16.6, '像素画直接变 3D', { dur: 1.6 });
    } else if (seg === 1) {
      bigHeading(ctx, t, 20, 1, '自动配方');
      caption(ctx, t, 21.8, '合成配方自动生成', { dur: 1.6 });
    } else if (seg === 2) {
      bigHeading(ctx, t, 24, 2, '体素建筑');
      const built = Math.floor(sat(lb / 3.4) * HC_COUNT);
      ctx.save(); ctx.globalAlpha = sat(lp / 0.25);
      glowText(ctx, String(built).padStart(3, '0'), 1620, 520, { size: 120, font: FONT.wide, weight: 900, color: PAL.ink, glow: PAL.azure, blur: 16, align: 'center' });
      ctx.fillStyle = 'rgba(238,243,255,0.16)'; ctx.fillRect(1490, 558, 260, 8);
      ctx.fillStyle = '#66f2ff'; ctx.fillRect(1490, 558, 260 * sat(lb / 3.4), 8);
      ctx.restore();
      caption(ctx, t, 24.6, '方块垒出你的世界', { dur: 1.6 });
    } else {
      bigHeading(ctx, t, 28, 3, '实机测试');
      if (lb >= 2.8) {
        const pp = backOut(sat((lb - 2.8) / 0.35), 1.6);
        ctx.save();
        ctx.translate(1620, 520); ctx.scale(pp, pp);
        glowText(ctx, 'PASS', 0, 0, { size: 96, font: FONT.wide, weight: 900, color: PAL.green, glow: PAL.green, align: 'center', base: 'middle', blur: 14 });
        ctx.restore();
      }
      caption(ctx, t, 28.6, '真进游戏跑一遍', { dur: 1.6 });
    }
    hud(ctx, t, { alpha: 0.85 });
  },
};
