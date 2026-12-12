// 浮空岛：体素地形（沙 / 草 / 石 / 雪 + 水面）+ 树 + 发光晶簇 + 星辉镐。
// S1（炸开成形）、S6（世界）、S8（定版背景）共用。

import * as THREE from 'three';
import { terrain, glowMat, addEdgeGlow, PICKAXE, PICK_PAL, spriteMesh } from './vox.js';
import { glowTexture } from './world.js';
import { mulberry32, TAU, lerp, sat, smooth, backOut, eout } from './gfx.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler(), _c = new THREE.Color();
const SRC = new THREE.Color('#5b8cff').multiplyScalar(1.5);
const TOP = ['#d9c98a', '#4fa878', '#3f8f6a', '#7fc98a', '#86a08e', '#8d98a3', '#b9c2cc', '#eef4ff'];

export class Island {
  constructor({ size = 26, seed = 3, amp = 11 } = {}) {
    const n = size;
    this.n = n;
    this.group = new THREE.Group();
    const rnd = mulberry32(seed * 7 + 1);
    const h = terrain(n, n, seed, { base: 1, amp: 6 });
    const peak = { x: n * 0.64, z: n * 0.3, r: n * 0.36, h: 9 };
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
      const d = Math.hypot(x + 0.5 - peak.x, z + 0.5 - peak.z) / peak.r;
      if (d < 1) h[z * n + x] += Math.round(peak.h * Math.pow(1 - d, 1.25) + (rnd() - 0.5) * 1.2 * (1 - d));
    }
    let minH = 1e9, maxH = -1e9;
    for (let i = 0; i < h.length; i++) { minH = Math.min(minH, h[i]); maxH = Math.max(maxH, h[i]); }
    this.h = h; this.minH = minH; this.maxH = maxH;
    this.sea = minH + 2;
    this.top = maxH - minH + 1;
    const span = Math.max(1, maxH - this.sea);

    // ── 地块 ──
    const blocks = [];
    let maxDist = 0;
    const cols = [];
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
      const hh = h[z * n + x];
      const dist = Math.hypot(x - n / 2 + 0.5, z - n / 2 + 0.5);
      maxDist = Math.max(maxDist, dist);
      cols.push({ x, z, hh, dist });
    }
    for (const { x, z, hh, dist } of cols) {
      const f = (hh - this.sea) / span;
      const depth = 2 + Math.round(Math.pow(1 - dist / maxDist, 1.25) * 8 + rnd() * 1.6);
      for (let d = 0; d < depth; d++) {
        if (d === 0) {
          const idx = f < 0 ? 0 : Math.min(TOP.length - 1, 1 + Math.floor(f * (TOP.length - 1) + (rnd() - 0.5) * 0.8));
          _c.set(TOP[idx]);
        } else if (d <= 2) _c.set(['#5a4a3a', '#4a4036', '#6b5a48'][(rnd() * 3) | 0]);
        else _c.set(['#3a3d46', '#474b55', '#2f3239'][(rnd() * 3) | 0]).multiplyScalar(0.75 + rnd() * 0.4);
        const j = blocks.length;
        const home = [x - n / 2 + 0.5, hh - d - minH + 0.5, z - n / 2 + 0.5];
        blocks.push({
          home, src: [(j % 8) - 3.5, (Math.floor(j / 8) % 8) + 0.5, Math.floor(j / 64) - 3.5],
          color: _c.clone(), dist, arc: 4 + rnd() * 11, spin: [(rnd() - 0.5) * 10, (rnd() - 0.5) * 10, (rnd() - 0.5) * 10], q: -1,
        });
      }
    }
    for (const b of blocks) b.delay = (b.dist / maxDist) * 0.5;
    this.blocks = blocks;
    this.mat = addEdgeGlow(glowMat({ em: 0.1, roughness: 0.8, metalness: 0.02 }), { gain: 0.16, width: 0.05 });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.mat, blocks.length);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    this.update(0);

    // ── 水面：只铺在低于海平面的格子上 ──
    this.waterMat = new THREE.MeshStandardMaterial({ color: '#2f6fe0', emissive: '#1b4fd6', emissiveIntensity: 0.9, transparent: true, opacity: 0.86, roughness: 0.12, metalness: 0.35 });
    const wcells = [];
    for (let z = 3; z < n - 3; z++) for (let x = 3; x < n - 3; x++) if (h[z * n + x] < this.sea) wcells.push([x - n / 2 + 0.5, z - n / 2 + 0.5]);
    this.water = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.7, 1), this.waterMat, Math.max(1, wcells.length));
    this.waterY = this.sea - minH + 1 - 0.36;
    wcells.forEach((c, i) => { _m.makeTranslation(c[0], this.waterY, c[1]); this.water.setMatrixAt(i, _m); });
    this.water.receiveShadow = true;
    this.water.scale.setScalar(0.0001);
    this.group.add(this.water);

    // ── 树 ──
    this.trees = [];
    const spots = [];
    let tries = 0;
    while (spots.length < 8 && tries++ < 6000) {
      const x = 2 + ((rnd() * (n - 4)) | 0), z = 2 + ((rnd() * (n - 4)) | 0);
      const hh = h[z * n + x];
      if (hh <= this.sea + 1 || hh > this.sea + span * 0.5) continue;
      if (Math.hypot(x - peak.x, z - peak.z) < peak.r * 0.62) continue;
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 5)) continue;
      spots.push({ x, z, hh });
    }
    const leafMat = glowMat({ em: 0.12, roughness: 0.8 });
    const woodMat = glowMat({ em: 0.05, roughness: 0.9 });
    const box = new THREE.BoxGeometry(1, 1, 1);
    spots.forEach((s, ti) => {
      const th = 3 + ((rnd() * 2) | 0);
      const cells = [];
      for (let y = 0; y < th; y++) cells.push({ p: [0, y, 0], c: '#6b4a2f', wood: true });
      const leaf = (dy, r) => {
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) === r && Math.abs(dz) === r) continue;
          if (dx === 0 && dz === 0 && dy < 2) continue;
          cells.push({ p: [dx, th + dy - 1, dz], c: ['#3f8f6a', '#4fa878', '#7fc98a', '#2f7d5b', '#a0dd9c'][(rnd() * 5) | 0], wood: false });
        }
      };
      leaf(0, 2); leaf(1, 2); leaf(2, 1);
      const tg = new THREE.Group();
      const mk = (list, mat) => {
        const im = new THREE.InstancedMesh(box, mat, list.length);
        list.forEach((c, i) => { _m.makeTranslation(c.p[0], c.p[1], c.p[2]); im.setMatrixAt(i, _m); _c.set(c.c).multiplyScalar(0.85 + rnd() * 0.3); im.setColorAt(i, _c); });
        im.castShadow = true; im.receiveShadow = true;
        return im;
      };
      tg.add(mk(cells.filter((c) => c.wood), woodMat), mk(cells.filter((c) => !c.wood), leafMat));
      tg.position.set(s.x - n / 2 + 0.5, s.hh - minH + 1, s.z - n / 2 + 0.5);
      tg.userData = { delay: (ti / spots.length) * 0.6, rot: rnd() * TAU, scale: 0.85 + rnd() * 0.5 };
      tg.rotation.y = tg.userData.rot;
      tg.scale.setScalar(0.0001);
      this.group.add(tg);
      this.trees.push(tg);
    });

    // ── 晶簇 ──
    this.crystals = [];
    this.crystalMat = new THREE.MeshStandardMaterial({ color: '#9cc8ff', emissive: '#4f8dff', emissiveIntensity: 2.6, roughness: 0.18, metalness: 0.1 });
    const cg = new THREE.OctahedronGeometry(0.6, 0);
    let ct = 0;
    while (this.crystals.length < 8 && ct++ < 6000) {
      const x = 2 + ((rnd() * (n - 4)) | 0), z = 2 + ((rnd() * (n - 4)) | 0);
      const hh = h[z * n + x];
      if (hh <= this.sea + 1 || Math.hypot(x - peak.x, z - peak.z) < peak.r * 0.75) continue;
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 2.5)) continue;
      if (this.crystals.some((c) => Math.hypot(c.userData.x - x, c.userData.z - z) < 5)) continue;
      const g = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const m = new THREE.Mesh(cg, this.crystalMat);
        const s = i === 0 ? 1.6 : 0.8 + rnd() * 0.5;
        m.scale.set(s * 0.55, s * (1.3 + rnd() * 0.8), s * 0.55);
        m.position.set((i - 1) * 0.55 + (rnd() - 0.5) * 0.3, s * 0.6, (rnd() - 0.5) * 0.6);
        m.rotation.set((rnd() - 0.5) * 0.7, rnd() * TAU, (rnd() - 0.5) * 0.7);
        m.castShadow = true;
        g.add(m);
      }
      g.position.set(x - n / 2 + 0.5, hh - minH + 1, z - n / 2 + 0.5);
      g.userData = { x, z, delay: (this.crystals.length / 8) * 0.6 };
      g.scale.setScalar(0.0001);
      this.group.add(g);
      this.crystals.push(g);
    }

    // ── 星辉镐 ──
    this.pick = spriteMesh(PICKAXE, PICK_PAL, { depth: 1, em: 0.55, emHot: 2.0, hot: 'yh' });
    this.pick.scale.setScalar(0.0001);
    this.pickScale = 0.5;
    this.pickHome = new THREE.Vector3(0, this.top + 7.5, 0);
    this.group.add(this.pick);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#ffd36b', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    this.halo.scale.setScalar(15);
    this.group.add(this.halo);
    this.pickLight = new THREE.PointLight('#ffd36b', 0, 46, 1.5);
    this.pickLight.position.copy(this.pickHome);
    this.group.add(this.pickLight);
    this.glow = 1;
  }

  /** p: 0..1，炸开 → 落位 */
  update(p) {
    const blocks = this.blocks, mesh = this.mesh;
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      const q = sat((p - b.delay) / 0.5);
      if (q === b.q) continue;
      b.q = q;
      const e = eout(q, 3);
      _p.set(lerp(b.src[0], b.home[0], e), lerp(b.src[1], b.home[1], e) + Math.sin(Math.PI * q) * b.arc, lerp(b.src[2], b.home[2], e));
      const r = 1 - e;
      _e.set(b.spin[0] * r, b.spin[1] * r, b.spin[2] * r);
      _q.setFromEuler(_e);
      const s = q <= 0 ? 0.0001 : 0.4 + 0.6 * e;
      _s.set(s, s, s);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(i, _m);
      _c.copy(SRC).lerp(b.color, smooth((q - 0.45) / 0.5));
      mesh.setColorAt(i, _c);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }

  /** 道具弹出：water / trees / crystals / pick 各自 0..1 */
  setProps({ water = 0, trees = 0, crystals = 0, pick = 0 } = {}, t = 0) {
    this.water.scale.set(1, Math.max(0.0001, eout(sat(water), 3)), 1);
    this.water.visible = water > 0.001;
    for (const tr of this.trees) {
      const p = sat((trees - tr.userData.delay) / 0.4);
      tr.scale.setScalar(Math.max(0.0001, backOut(p, 2.4) * tr.userData.scale));
    }
    for (const c of this.crystals) {
      const p = sat((crystals - c.userData.delay) / 0.4);
      c.scale.setScalar(Math.max(0.0001, backOut(p, 3)));
    }
    const pp = sat(pick);
    const s = backOut(pp, 1.8) * this.pickScale;
    this.pick.scale.setScalar(Math.max(0.0001, s));
    const py = this.pickHome.y + Math.sin(t * 1.7) * 0.5 + (1 - eout(pp, 3)) * 10;
    this.pick.position.set(this.pickHome.x, py, this.pickHome.z);
    this.pick.rotation.set(0, Math.sin(t * 0.9) * 0.6, Math.sin(t * 0.7) * 0.1 - 0.3);
    this.pickLight.position.y = py;
    this.pickLight.intensity = pp * 90 * this.glow;
    this.halo.position.set(this.pickHome.x, py, this.pickHome.z - 0.5);
    this.halo.material.opacity = pp * 0.2 * this.glow;
    this.crystalMat.emissiveIntensity = 2.6 * this.glow;
  }

  /** 世界坐标里 (x,z) 处的地表高度（顶面 y） */
  heightAt(x, z) {
    const n = this.n;
    const ix = Math.max(0, Math.min(n - 1, Math.floor(x + n / 2))), iz = Math.max(0, Math.min(n - 1, Math.floor(z + n / 2)));
    return this.h[iz * n + ix] - this.minH + 1;
  }
}
