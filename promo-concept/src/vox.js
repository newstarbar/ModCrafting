// 体素内容：星辉镐（16×16 像素画 → 3D 体素）、Logo 方块与锤、锤子模型、随机地形。
// 像素画是手工排的字符画，和 Minecraft 物品贴图同一尺寸（16×16）。

import * as THREE from 'three';
import { mulberry32 } from './gfx.js';

// ── 星辉镐 16×16（程序生成：月牙形锤头 + 斜柄 + 描边 + 星辉金柄尾） ──
function genPickaxe() {
  const N = 16;
  const shape = Array.from({ length: N }, () => Array(N).fill(0));
  const O = [7.5, 9.6], R = 7.1; // 锤头：圆心在下方，弧线横跨上方，两端收尖
  const A0 = -188, A1 = 8;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = x - O[0], dy = y - O[1], r = Math.hypot(dx, dy);
    let ang = Math.atan2(dy, dx) * 180 / Math.PI;
    if (ang > 90) ang -= 360;
    if (ang >= A0 && ang <= A1) {
      const tip = Math.min(ang - A0, A1 - ang) / ((A1 - A0) / 2); // 0 两端 → 1 中段
      const half = 0.5 + Math.pow(tip, 0.8) * 2.45;
      if (Math.abs(r - R) <= half) shape[y][x] = r > R + half - 1.15 && tip > 0.25 ? 2 : 1;
    }
    // 柄：从弧线内侧中点斜向左下
    const ax = 7.6, ay = 4.6, bx = 2.3, by = 13.6;
    const t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2);
    if (t >= 0 && t <= 1.04 && Math.hypot(x - (ax + t * (bx - ax)), y - (ay + t * (by - ay))) <= 1.55) shape[y][x] = t > 0.8 ? 3 : 4;
  }
  const g = Array.from({ length: N }, () => Array(N).fill('.'));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const v = shape[y][x];
    if (!v) continue;
    const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const xx = x + dx, yy = y + dy; return xx < 0 || yy < 0 || xx >= N || yy >= N || !shape[yy][xx]; });
    g[y][x] = edge ? 'o' : v === 3 ? 'y' : v === 2 ? 'w' : v === 1 ? 'c' : 'b';
  }
  return g.map((r) => r.join(''));
}
export const PICKAXE = genPickaxe();
export const PICK_PAL = { o: '#16224f', b: '#4f7df3', c: '#86b9fe', w: '#eaf4ff', y: '#ffd36b', h: '#fff3cf' };

// 宝石（配方原料）
export const GEM = [
  '................',
  '................',
  '......oooo......',
  '.....oyyyyo.....',
  '....oyyhhwyo....',
  '...oyyhhwwyyo...',
  '...oyhhyyyyyo...',
  '...oyyyyyyyyo...',
  '....oyyyyyyo....',
  '.....oyyyyo.....',
  '......oooo......',
  '................',
  '................',
  '................',
  '................',
  '................',
];
export const GEM_PAL = { o: '#5a3b00', y: '#ffc23d', h: '#ffe08a', w: '#fff7d6' };

// 木棍（配方原料）
export const STICK = [
  '................',
  '................',
  '...........ooo..',
  '..........obboo.',
  '.........obbbbo.',
  '........obbbbo..',
  '.......obbbbo...',
  '......obbbbo....',
  '.....obbbbo.....',
  '....obbbbo......',
  '...obbbbo.......',
  '..obbbbo........',
  '..obbbo.........',
  '...ooo..........',
  '................',
  '................',
];
export const STICK_PAL = { o: '#3a2613', b: '#9a6b3c' };

// 苹果（食物内容）
export const APPLE = [
  '................',
  '........oo......',
  '.......oggo.....',
  '....ooorooo.....',
  '...orrrrrrro....',
  '..orwrrrrrrro...',
  '..orwrrrrrrro...',
  '..orrrrrrrrro...',
  '..orrrrrrrrro...',
  '..orrrrrrrrro...',
  '...orrrrrrro....',
  '....orrrrro.....',
  '.....ooooo......',
  '................',
  '................',
  '................',
];
export const APPLE_PAL = { o: '#4a0d14', r: '#ff4d5e', w: '#ffc9cf', g: '#7ee08a' };

// 剑（工具内容）
export const SWORD = [
  '................',
  '............ooo.',
  '...........occo.',
  '..........occco.',
  '.........occco..',
  '........occco...',
  '.......occco....',
  '......occco.....',
  '..oo.occco......',
  '..oyooccco......',
  '...oyyyco.......',
  '....oyyo........',
  '...oboyyo.......',
  '..obbo.oo.......',
  '.obbo...........',
  '..oo............',
];
export const SWORD_PAL = { o: '#16224f', c: '#cfe6ff', b: '#5b8cff', y: '#ffd36b' };

/** 标准材质 + “自发光 = 实例颜色 × em”，让体素在暗场里也能读出颜色 */
export function glowMat({ em = 0.5, ...params } = {}) {
  const m = new THREE.MeshStandardMaterial(params);
  const uEm = { value: em };
  m.userData.uEm = uEm;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uEm = uEm;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uEm;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n\ttotalEmissiveRadiance += vColor.rgb * uEm;\n#endif');
  };
  return m;
}

/** 给方块材质加“发光描边”：按方块局部坐标算出棱线，棱线处加自发光 */
export function addEdgeGlow(mat, { color = '#cfe6ff', gain = 1.4, width = 0.06, half = [0.5, 0.5, 0.5] } = {}) {
  const u = { uEdgeCol: { value: new THREE.Color(color) }, uEdgeGain: { value: gain }, uEdgeW: { value: width }, uHalf: { value: new THREE.Vector3(...half) } };
  mat.userData.edge = u;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLp = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLp;\nuniform vec3 uEdgeCol; uniform float uEdgeGain; uniform float uEdgeW; uniform vec3 uHalf;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 a = abs(vLp) / uHalf; float e = max(min(a.x, a.y), max(min(a.y, a.z), min(a.x, a.z)));
          totalEmissiveRadiance += uEdgeCol * smoothstep(1.0 - uEdgeW, 1.0, e) * uEdgeGain; }`);
  };
  return mat;
}

/** 把字符画变成 [{x,y,ch,color}]（y 向下为正，0..15） */
export function spriteCells(rows, palette) {
  const out = [];
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch !== '.' && palette[ch]) out.push({ x, y, ch, color: palette[ch] });
    }
  });
  return out;
}

/**
 * 字符画 → 3D 体素组。每个像素一个立方体，z 方向 depth 格厚。
 * hot 里的字符（高光/发光像素）单独成一个网格，自发光更强。
 */
export function spriteMesh(rows, palette, { depth = 1, bevel = 0.94, em = 0.35, emHot = 2.2, hot = '', roughness = 0.4, metalness = 0.1 } = {}) {
  const cells = spriteCells(rows, palette);
  const group = new THREE.Group();
  const geo = new THREE.BoxGeometry(bevel, bevel, depth);
  const make = (list, e) => {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(geo, glowMat({ em: e, roughness, metalness }), list.length);
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), c = new THREE.Color();
    list.forEach((cell, i) => {
      p.set(cell.x - 7.5, 7.5 - cell.y, 0);
      m.makeTranslation(p.x, p.y, p.z);
      mesh.setMatrixAt(i, m);
      c.set(cell.color);
      mesh.setColorAt(i, c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.cells = list;
    group.add(mesh);
    return mesh;
  };
  group.userData.base = make(cells.filter((c) => !hot.includes(c.ch)), em);
  group.userData.hot = make(cells.filter((c) => hot.includes(c.ch)), emHot);
  group.userData.cells = cells;
  return group;
}

/** 锤子：枢轴在原点，柄沿 +y，锤头长轴沿 x，敲击面是 -x 端。单位与方块一致。 */
export function buildHammer() {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: '#86b9fe', roughness: 0.26, metalness: 0.6, emissive: '#4f7df3', emissiveIntensity: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: '#3550c0', roughness: 0.38, metalness: 0.5, emissive: '#25379a', emissiveIntensity: 0.45 });
  const cap = new THREE.MeshStandardMaterial({ color: '#eaf4ff', roughness: 0.2, metalness: 0.2, emissive: '#9cc8ff', emissiveIntensity: 2.6 });
  const add = (geo, mat, x, y, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m; };
  add(new THREE.BoxGeometry(12, 7, 7), steel, 0, 19.5);
  add(new THREE.BoxGeometry(1.6, 7.4, 7.4), dark, -3.4, 19.5);
  add(new THREE.BoxGeometry(1.6, 7.4, 7.4), dark, 3.4, 19.5);
  add(new THREE.BoxGeometry(0.7, 7.8, 7.8), cap, -6.25, 19.5);
  add(new THREE.BoxGeometry(0.7, 7.8, 7.8), cap, 6.25, 19.5);
  add(new THREE.BoxGeometry(2.4, 16, 2.4), dark, 0, 8);
  add(new THREE.BoxGeometry(3.1, 5, 3.1), steel, 0, 2.5);
  add(new THREE.BoxGeometry(3.4, 0.9, 3.4), cap, 0, 5.4);
  g.userData = { steel, dark, cap, face: [-6.6, 19.5] };
  return g;
}

/** 高度图地形：返回 nx×nz 的整数高度数组 */
export function terrain(nx, nz, seed, { base = 1, amp = 7 } = {}) {
  const rnd = mulberry32(seed);
  const g = 12;
  const gw = Math.ceil(nx / g) + 3, gh = Math.ceil(nz / g) + 3;
  const lattice = () => { const a = new Float32Array(gw * gh); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; };
  const L1 = lattice(), L2 = lattice(), L3 = lattice();
  const sample = (L, x, z, sc) => {
    const fx = x / sc, fz = z / sc;
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const ux = tx * tx * (3 - 2 * tx), uz = tz * tz * (3 - 2 * tz);
    const at = (a, b) => L[(((a % gw) + gw) % gw) + (((b % gh) + gh) % gh) * gw];
    const a = at(ix, iz), b = at(ix + 1, iz), c = at(ix, iz + 1), d = at(ix + 1, iz + 1);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  };
  const h = new Int16Array(nx * nz);
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      let v = sample(L1, x, z, 9) * 0.58 + sample(L2, x + 31, z + 17, 4.5) * 0.3 + sample(L3, x + 9, z + 71, 2.2) * 0.12;
      v = Math.pow(Math.min(1, Math.max(0, (v - 0.18) / 0.64)), 1.25);
      const ex = Math.min(x, nx - 1 - x) / (nx * 0.5), ez = Math.min(z, nz - 1 - z) / (nz * 0.5);
      const edge = Math.min(1, Math.pow(Math.min(ex, ez) * 2.4, 0.75));
      h[z * nx + x] = Math.max(0, Math.round(base + v * amp * edge));
    }
  }
  return h;
}

export const TOP_COLORS = ['#2f7d5b', '#3f8f6a', '#4fa878', '#7fc98a', '#a0dd9c', '#dff5cf'];
export const SIDE_COLORS = ['#3b3a36', '#4a443c', '#5a4f43', '#6b5a48'];

// ── Logo：草方块（六面像素纹理）+ 正面蓝色像素锤 + 两侧括号 ──
export const LOGO_ICON = [
  '................',
  '.......oooooo...',
  '......owwcccco..',
  '.....owwccccbbo.',
  '.....owccccbbbo.',
  '.....occcbbbbbo.',
  '......obbbbbbo..',
  '.......oooooo...',
  '......obbo......',
  '.....obbo.......',
  '....obbo........',
  '...obbo.........',
  '..oybo..........',
  '.oyhyo..........',
  '.oyyo...........',
  '..oo............',
];
export const LOGO_ICON_PAL = { o: '#3f6fe0', w: '#eaf4ff', b: '#5b8cff', c: '#86b9fe', y: '#ffd36b', h: '#fff3cf' };
export const LOGO_BRACKET = [
  '.oooooo.', '.occcco.', '.owccco.', '.owccoo.', '.owcco..', '.owcco..', '.owcco..', 'oowcco..',
  'oowcco..', '.owcco..', '.owcco..', '.owcco..', '.owccoo.', '.owccco.', '.occcco.', '.oooooo.',
];
const CUBE = {
  pz: ['gGggggGg', 'ggggggGg', 'gGgggggg', 'ggggGggg', 'ggggggGg', 'gGgggggg', 'ggggggGg', 'ggggGggg'],
  py: ['tTttttTt', 'tttttTtt', 'tTtttttt', 'tttTtttt', 'tttttTtt', 'tTtttttt', 'tttttTtt', 'tttTtttt'],
  px: ['dDddddDd', 'ddddddDd', 'dDdddddd', 'dddDdddd', 'ddddddDd', 'dDdddddd', 'ddddddDd', 'dddDdddd'],
  nx: ['ddddddDd', 'dDdddddd', 'ddddddDd', 'dDdddddd', 'dddDdddd', 'ddddddDd', 'dDdddddd', 'ddddddDd'],
  nz: ['dDddddDd', 'ddddddDd', 'dddDdddd', 'ddddddDd', 'dDdddddd', 'ddddddDd', 'dddDdddd', 'dDdddddd'],
  ny: ['bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb', 'bbbbbbbb'],
};
const CUBE_PAL = { g: '#6fbf85', G: '#8ad69b', d: '#4c9c6a', D: '#5fae78', t: '#a0dd9c', T: '#b9eab3', b: '#2f7d5b' };
export const LOGO_PAL = { o: '#0b1418', c: '#86b9fe', w: '#eaf4ff' };

/** 字符画 → 像素贴图（最近邻放大） */
export function pixelTexture(rows, palette, { scale = 32, transparent = false } = {}) {
  const h = rows.length, w = rows[0].length;
  const c = document.createElement('canvas'); c.width = w * scale; c.height = h * scale;
  const x = c.getContext('2d');
  rows.forEach((row, j) => { for (let i = 0; i < w; i++) { const col = palette[row[i]]; if (!col) continue; x.fillStyle = col; x.fillRect(i * scale, j * scale, scale, scale); } });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = transparent ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = !transparent;
  tex.anisotropy = 8;
  return tex;
}

/** Logo 3D：8×8×8 草方块，正面一把发光的蓝锤，两侧悬浮括号。 */
export function buildLogo() {
  const group = new THREE.Group();
  const face = (rows) => new THREE.MeshStandardMaterial({ map: pixelTexture(rows, CUBE_PAL, { scale: 16 }), roughness: 0.62, metalness: 0, emissive: '#ffffff', emissiveMap: pixelTexture(rows, CUBE_PAL, { scale: 16 }), emissiveIntensity: 0.2 });
  const cube = new THREE.Mesh(new THREE.BoxGeometry(8, 8, 8), [face(CUBE.px), face(CUBE.nx), face(CUBE.py), face(CUBE.ny), face(CUBE.pz), face(CUBE.nz)]);
  cube.castShadow = true; cube.receiveShadow = true;
  group.add(cube);
  const flat = (rows, pal, w, h, gain, x, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: pixelTexture(rows, pal, { scale: 24, transparent: true }), alphaTest: 0.5, color: new THREE.Color(gain, gain, gain), toneMapped: false }));
    m.position.set(x, 0, z);
    group.add(m);
    return m;
  };
  const icon = flat(LOGO_ICON, LOGO_ICON_PAL, 8, 8, 1.25, 0, 4.04);
  const bl = flat(LOGO_BRACKET, LOGO_PAL, 2.3, 4.6, 1.2, -4.25, 4.08);
  const br = flat(LOGO_BRACKET.map((r) => [...r].reverse().join('')), LOGO_PAL, 2.3, 4.6, 1.2, 4.25, 4.08);
  group.userData = { cube, icon, bl, br };
  return group;
}
