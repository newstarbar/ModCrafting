// 浮空岛：真实 16×16 MC 像素材质地形（草方块六面 / 沙 / 泥土 / 圆石 / 雪 / 水波）+ 橡木原木与树叶树 + 发光晶簇 + 星辉镐。
// S1（炸开成形）、S6（世界）共用。

import * as THREE from 'three';
import { terrain, PICKAXE, PICK_PAL, spriteMesh } from './vox.js';
import { mcBlockMaterial } from './textures.js';
import { glowTexture } from './world.js';
import { mulberry32, TAU, lerp, sat, backOut, eout } from './gfx.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();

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

    // ── 按真实 MC 方块类型分组（草方块 / 沙子 / 泥土 / 圆石 / 雪块） ──
    const groups = { grass: [], sand: [], dirt: [], cobble: [], snow: [] };
    let maxDist = 0;
    const cols = [];
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
      const hh = h[z * n + x];
      const dist = Math.hypot(x - n / 2 + 0.5, z - n / 2 + 0.5);
      maxDist = Math.max(maxDist, dist);
      cols.push({ x, z, hh, dist });
    }
    let totalIdx = 0;
    for (const { x, z, hh, dist } of cols) {
      const f = (hh - this.sea) / span;
      const depth = 2 + Math.round(Math.pow(1 - dist / maxDist, 1.25) * 8 + rnd() * 1.6);
      for (let d = 0; d < depth; d++) {
        let kind;
        if (d === 0) {
          kind = f < 0.04 ? 'sand' : f > 0.78 ? 'snow' : f > 0.6 ? 'cobble' : 'grass';
        } else if (d <= 2) {
          kind = f < 0.04 ? 'sand' : 'dirt';
        } else {
          kind = 'cobble';
        }
        const j = totalIdx++;
        const home = [x - n / 2 + 0.5, hh - d - minH + 0.5, z - n / 2 + 0.5];
        groups[kind].push({
          home,
          src: [(j % 8) - 3.5, (Math.floor(j / 8) % 8) + 0.5, Math.floor(j / 64) - 3.5],
          dist,
          delay: (dist / maxDist) * 0.5,
          arc: 4 + rnd() * 11,
          spin: [(rnd() - 0.5) * 10, (rnd() - 0.5) * 10, (rnd() - 0.5) * 10],
          q: -1,
        });
      }
    }

    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    this.layers = [];
    for (const [kind, list] of Object.entries(groups)) {
      if (!list.length) continue;
      const mat = mcBlockMaterial(kind, { emissiveIntensity: 0, roughness: kind === 'snow' ? 0.65 : 0.88 });
      const mesh = new THREE.InstancedMesh(boxGeo, mat, list.length);
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
      this.group.add(mesh);
      this.layers.push({ kind, list, mesh });
    }
    this.update(0);

    // ── 水面：带像素水波纹理的半透明方块水 ──
    this.waterMat = mcBlockMaterial('water', { emissiveIntensity: 0.14, roughness: 0.16, metalness: 0.22, transparent: true, opacity: 0.86 });
    const wcells = [];
    for (let z = 3; z < n - 3; z++) for (let x = 3; x < n - 3; x++) if (h[z * n + x] < this.sea) wcells.push([x - n / 2 + 0.5, z - n / 2 + 0.5]);
    this.water = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.72, 1), this.waterMat, Math.max(1, wcells.length));
    this.waterY = this.sea - minH + 1 - 0.36;
    wcells.forEach((c, i) => { _m.makeTranslation(c[0], this.waterY, c[1]); this.water.setMatrixAt(i, _m); });
    this.water.receiveShadow = true;
    this.water.scale.setScalar(0.0001);
    this.group.add(this.water);

    // ── 树（真实橡木原木六面贴图 + 像素树叶贴图） ──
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
    const leafMat = mcBlockMaterial('leaves', { emissiveIntensity: 0, roughness: 0.90 });
    const woodMat = mcBlockMaterial('oak_log', { emissiveIntensity: 0, roughness: 0.92 });
    spots.forEach((s, ti) => {
      const th = 3 + ((rnd() * 2) | 0);
      const woods = [], leaves = [];
      for (let y = 0; y < th; y++) woods.push([0, y, 0]);
      const addLeaf = (dy, r) => {
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) === r && Math.abs(dz) === r) continue;
          if (dx === 0 && dz === 0 && dy < 2) continue;
          leaves.push([dx, th + dy - 1, dz]);
        }
      };
      addLeaf(0, 2); addLeaf(1, 2); addLeaf(2, 1);
      const tg = new THREE.Group();
      const mk = (list, mat) => {
        const im = new THREE.InstancedMesh(boxGeo, mat, list.length);
        list.forEach((p, i) => { _m.makeTranslation(p[0], p[1], p[2]); im.setMatrixAt(i, _m); });
        im.castShadow = true; im.receiveShadow = true;
        return im;
      };
      tg.add(mk(woods, woodMat), mk(leaves, leafMat));
      tg.position.set(s.x - n / 2 + 0.5, s.hh - minH + 1, s.z - n / 2 + 0.5);
      tg.userData = { delay: (ti / spots.length) * 0.6, rot: rnd() * TAU, scale: 0.85 + rnd() * 0.45 };
      tg.rotation.y = tg.userData.rot;
      tg.scale.setScalar(0.0001);
      this.group.add(tg);
      this.trees.push(tg);
    });

    // ── 晶簇 ──
    this.crystals = [];
    this.crystalMat = new THREE.MeshStandardMaterial({ color: '#9cc8ff', emissive: '#4f8dff', emissiveIntensity: 1.9, roughness: 0.18, metalness: 0.1 });
    const cg = new THREE.OctahedronGeometry(0.6, 0);
    let ct = 0;
    while (this.crystals.length < 7 && ct++ < 6000) {
      const x = 2 + ((rnd() * (n - 4)) | 0), z = 2 + ((rnd() * (n - 4)) | 0);
      const hh = h[z * n + x];
      if (hh <= this.sea + 1 || Math.hypot(x - peak.x, z - peak.z) < peak.r * 0.75) continue;
      if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 2.5)) continue;
      if (this.crystals.some((c) => Math.hypot(c.userData.x - x, c.userData.z - z) < 5)) continue;
      const g = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const m = new THREE.Mesh(cg, this.crystalMat);
        const s = i === 0 ? 1.5 : 0.75 + rnd() * 0.45;
        m.scale.set(s * 0.55, s * (1.3 + rnd() * 0.7), s * 0.55);
        m.position.set((i - 1) * 0.55 + (rnd() - 0.5) * 0.3, s * 0.6, (rnd() - 0.5) * 0.6);
        m.rotation.set((rnd() - 0.5) * 0.7, rnd() * TAU, (rnd() - 0.5) * 0.7);
        m.castShadow = true;
        g.add(m);
      }
      g.position.set(x - n / 2 + 0.5, hh - minH + 1, z - n / 2 + 0.5);
      g.userData = { x, z, delay: (this.crystals.length / 7) * 0.6 };
      g.scale.setScalar(0.0001);
      this.group.add(g);
      this.crystals.push(g);
    }

    // ── 星辉镐 ──
    this.pick = spriteMesh(PICKAXE, PICK_PAL, { depth: 1, em: 0.55, emHot: 1.7, hot: 'yh' });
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
    for (const layer of this.layers) {
      const { list, mesh } = layer;
      let dirty = false;
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        const q = sat((p - b.delay) / 0.5);
        if (q === b.q) continue;
        b.q = q; dirty = true;
        const e = eout(q, 3);
        _p.set(lerp(b.src[0], b.home[0], e), lerp(b.src[1], b.home[1], e) + Math.sin(Math.PI * q) * b.arc, lerp(b.src[2], b.home[2], e));
        const r = 1 - e;
        _e.set(b.spin[0] * r, b.spin[1] * r, b.spin[2] * r);
        _q.setFromEuler(_e);
        const s = q <= 0 ? 0.0001 : 0.4 + 0.6 * e;
        _s.set(s, s, s);
        _m.compose(_p, _q, _s);
        mesh.setMatrixAt(i, _m);
      }
      if (dirty) mesh.instanceMatrix.needsUpdate = true;
    }
  }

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
    this.pick.visible = pp > 0.001;
    this.halo.visible = pp > 0.001;
    const s = backOut(pp, 1.8) * this.pickScale;
    this.pick.scale.setScalar(Math.max(0.0001, s));
    const py = this.pickHome.y + Math.sin(t * 1.7) * 0.5 + (1 - eout(pp, 3)) * 10;
    this.pick.position.set(this.pickHome.x, py, this.pickHome.z);
    this.pick.rotation.set(0, Math.sin(t * 0.9) * 0.6, Math.sin(t * 0.7) * 0.1 - 0.15);
    this.pickLight.position.y = py;
    this.pickLight.intensity = pp * 80 * this.glow;
    this.halo.position.set(this.pickHome.x, py, this.pickHome.z - 0.5);
    this.halo.material.opacity = pp * 0.18 * this.glow;
    this.crystalMat.emissiveIntensity = 1.9 * this.glow;
  }

  heightAt(x, z) {
    const n = this.n;
    const ix = Math.max(0, Math.min(n - 1, Math.floor(x + n / 2))), iz = Math.max(0, Math.min(n - 1, Math.floor(z + n / 2)));
    return this.h[iz * n + ix] - this.minH + 1;
  }
}
