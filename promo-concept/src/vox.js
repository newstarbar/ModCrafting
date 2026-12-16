// 体素内容：经典 MC 比例 16×16 像素物品、官方 Logo 立体徽章、3D 角色与苦力怕实体、锤子、地形。

import * as THREE from 'three';
import { mulberry32 } from './gfx.js';
import { mcTexture } from './textures.js';

// ── 星辉镐 16×16（经典 Minecraft 45° 对角线镐：右上弧形镐头 + 斜向星辉金柄） ──
export const PICKAXE = [
  '................',
  '.....oooooo.....',
  '....owwccccoo...',
  '...owccbbccwco..',
  '...oobb..obwcco.',
  '....oo...oohcco.',
  '........ooyhcco.',
  '.......ooyy.cco.',
  '......ooyb..bco.',
  '.....ooyb...bbo.',
  '....ooyb....bbo.',
  '...ooyb......oo.',
  '..ooyb..........',
  '.oohyo..........',
  '.oyyo...........',
  '..oo............',
];
export const PICK_PAL = { o: '#13204a', b: '#4f7df3', c: '#86b9fe', w: '#eef6ff', y: '#ffd36b', h: '#fff4cf' };

// ── 星辉宝石 16×16（经典 MC 多面切角晶体） ──
export const GEM = [
  '................',
  '................',
  '.....oooooo.....',
  '....owwhyyyo....',
  '...owhhyyyyyo...',
  '..owhhyyyddyyo..',
  '..ohhyyddddyyo..',
  '..oyyyddddddyo..',
  '..oyyyddddddyo..',
  '...oyyddddyyo...',
  '....oyyddyyo....',
  '.....oyyyyo.....',
  '......oooo......',
  '................',
  '................',
  '................',
];
export const GEM_PAL = { o: '#5c3b00', d: '#d98a12', y: '#ffc83d', h: '#ffe596', w: '#fff9e0' };

// ── 木棍 16×16（经典 MC 45° 对角线木棍，带木纹明暗） ──
export const STICK = [
  '................',
  '................',
  '............oo..',
  '...........oblo.',
  '..........obblo.',
  '.........odbbo..',
  '........odbbo...',
  '.......odbbo....',
  '......odbbo.....',
  '.....odbbo......',
  '....odbbo.......',
  '...odbbo........',
  '..odbbo.........',
  '..oddo..........',
  '...oo...........',
  '................',
];
export const STICK_PAL = { o: '#362110', d: '#6e4724', b: '#9a6838', l: '#c28b52' };

// ── 苹果 16×16（经典 MC 红苹果：果蒂、绿叶、明暗立体过渡） ──
export const APPLE = [
  '................',
  '........oo......',
  '.......osto.....',
  '.......oogg.....',
  '....oo..oggo....',
  '...oroooorrro...',
  '..orwrrrrrrrro..',
  '..orwwrrrrrrdo..',
  '..orwrrrrrrrdo..',
  '..orrrrrrrrrdo..',
  '..orrrrrrrrddo..',
  '...orrrrrrddo...',
  '...orrrrrddo....',
  '....oorrdoo.....',
  '......oooo......',
  '................',
];
export const APPLE_PAL = { o: '#450c14', d: '#b81d32', r: '#ef3a4d', w: '#ffd4d9', s: '#7d522d', g: '#5ec96e' };

// ── 剑 16×16（经典 MC 45° 对角线星辉剑：中脊高光 + 垂直金护手 + 金剑首） ──
export const SWORD = [
  '................',
  '............ooo.',
  '...........owcco',
  '..........owwcco',
  '.........owwcco.',
  '........owwcco..',
  '.......owwcco...',
  '...oo.owwcco....',
  '...oyyowcco.....',
  '....oyycco......',
  '....ooyyo.......',
  '...obboyyo......',
  '..obbo..oyyo....',
  '.ohyo....oo.....',
  '.oyyo...........',
  '..oo............',
];
export const SWORD_PAL = { o: '#13204a', c: '#86b9fe', w: '#eef6ff', b: '#4f7df3', y: '#ffd36b', h: '#fff4cf' };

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
  const steelTex = mcTexture('hammer_steel');
  const woodTex = mcTexture('oak_planks');
  const steel = new THREE.MeshStandardMaterial({ map: steelTex, roughness: 0.34, metalness: 0.45, emissive: '#4f7df3', emissiveMap: steelTex, emissiveIntensity: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ map: woodTex, color: '#d4b48c', roughness: 0.68, metalness: 0.1, emissive: '#4a321a', emissiveIntensity: 0.18 });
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

// ── 官方 Logo 资源（由 main.js 预加载 modcrafting.png 注入） ──
let _logoImage = null;
export function setLogoImage(img) { _logoImage = img; }

/** 官方 ModCrafting Logo 立体徽章：直接渲染真实 modcrafting.png（高清晰度 + 轻景深立体衬层） */
export function buildLogo() {
  const group = new THREE.Group();
  let tex;
  if (_logoImage) {
    tex = new THREE.Texture(_logoImage);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
  } else {
    // 兜底空纹理，避免非浏览器环境报错
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    tex = new THREE.CanvasTexture(c);
  }
  const SIZE = 10.6;
  // 轻微立体厚度衬影（深青发光剪影，增加 3D 厚度感而不遮挡原图）
  const backMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, alphaTest: 0.08,
    color: new THREE.Color('#2448c0'), opacity: 0.42, toneMapped: false, depthWrite: false,
  });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(SIZE * 1.02, SIZE * 1.02), backMat);
  back.position.set(0, -0.18, -0.45);
  group.add(back);

  // 正面：100% 忠实还原官方 ModCrafting Logo
  const frontMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, alphaTest: 0.05,
    color: new THREE.Color(1.06, 1.06, 1.06), toneMapped: false, side: THREE.DoubleSide,
  });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), frontMat);
  front.position.set(0, 0, 0);
  group.add(front);

  group.userData = { front, back };
  return group;
}

// ── 3D Minecraft 比例方块角色（用于 S2 游戏测试跑道，支持四肢摆动动画） ──
export function buildPlayer() {
  const g = new THREE.Group();
  const faceRows = [
    'hhhhhhhh',
    'hhhhhhhh',
    'hssssssh',
    'ssssssss',
    'sweesews',
    'ssssssss',
    'sssmmmss',
    'ssssssss',
  ];
  const hairRows = [
    'hhhhhhhh', 'hhhhhhhh', 'hhhhhhhh', 'hhhhhhhh',
    'hhhhhhhh', 'hhhhhhhh', 'hhhhhhhh', 'hhhhhhhh',
  ];
  const sideHairRows = [
    'hhhhhhhh', 'hhhhhhhh', 'hhhhhhss', 'hhhhssss',
    'ssssssss', 'ssssssss', 'ssssssss', 'ssssssss',
  ];
  const fPal = { h: '#3b281a', s: '#f0c49a', w: '#ffffff', e: '#23325c', m: '#b57b5b' };
  const mkFace = (rows) => new THREE.MeshStandardMaterial({ map: pixelTexture(rows, fPal, { scale: 16 }), roughness: 0.72, emissive: '#ffffff', emissiveMap: pixelTexture(rows, fPal, { scale: 16 }), emissiveIntensity: 0.14 });
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.1, 1.1), [
    mkFace(sideHairRows), mkFace(sideHairRows), mkFace(hairRows), mkFace(hairRows), mkFace(faceRows), mkFace(hairRows),
  ]);
  head.position.set(0, 2.85, 0); head.castShadow = true;
  g.add(head);

  const tunicMat = new THREE.MeshStandardMaterial({ color: '#3b82f6', emissive: '#1d4ed8', emissiveIntensity: 0.35, roughness: 0.6 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: '#60a5fa', emissive: '#2563eb', emissiveIntensity: 0.28, roughness: 0.65 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: '#27355c', emissive: '#17203a', emissiveIntensity: 0.25, roughness: 0.75 });
  const skinMat = new THREE.MeshStandardMaterial({ color: '#f0c49a', emissive: '#7a583a', emissiveIntensity: 0.16, roughness: 0.72 });
  const beltMat = new THREE.MeshStandardMaterial({ color: '#ffd36b', emissive: '#b47b00', emissiveIntensity: 0.45, roughness: 0.45 });

  const torso = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.45, 0.56), tunicMat);
  torso.position.set(0, 1.58, 0); torso.castShadow = true;
  g.add(torso);
  const belt = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.18, 0.6), beltMat);
  belt.position.set(0, 1.02, 0);
  g.add(belt);

  const makeLimb = (x, y, w, h, d, upperMat, lowerMat) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.45, d), upperMat);
    upper.position.y = -h * 0.225; upper.castShadow = true;
    const lower = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.55, d), lowerMat);
    lower.position.y = -h * 0.725; lower.castShadow = true;
    pivot.add(upper, lower);
    g.add(pivot);
    return pivot;
  };
  const armL = makeLimb(-0.8, 2.25, 0.46, 1.35, 0.46, sleeveMat, skinMat);
  const armR = makeLimb(0.8, 2.25, 0.46, 1.35, 0.46, sleeveMat, skinMat);
  const legL = makeLimb(-0.28, 0.9, 0.5, 1.35, 0.5, pantsMat, pantsMat);
  const legR = makeLimb(0.28, 0.9, 0.5, 1.35, 0.5, pantsMat, pantsMat);

  g.userData = { head, torso, armL, armR, legL, legR };
  return g;
}

// ── 3D 经典 Minecraft 苦力怕比例小怪（用于 S6 世界快切） ──
export function buildCreeper() {
  const g = new THREE.Group();
  const cPal = { a: '#4aa854', b: '#5ec266', c: '#3d8f47', d: '#76d479', k: '#0c1210' };
  const skinRows = [
    'abcbdabg'.replace(/g/g, 'a'),
    'bcdabcbd',
    'dabcbdab',
    'cbdabcbd',
    'abdbacbd',
    'bcadbdca',
    'dacbabdc',
    'cbdabcba',
  ];
  const faceRows = [
    'abcbdabc',
    'bkkbbkkb',
    'bkkbbkkb',
    'dabkkdab',
    'cbkkkkbd',
    'abkkkkbd',
    'bckbbkca',
    'dacbabdc',
  ];
  const mkMat = (rows) => {
    const tex = pixelTexture(rows, cPal, { scale: 16 });
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.16 });
  };
  const sideMat = mkMat(skinRows);
  const faceMat = mkMat(faceRows);

  // 8×8×8 经典头部
  const head = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.4, 3.4), [sideMat, sideMat, sideMat, sideMat, faceMat, sideMat]);
  head.position.set(0, 3.7, 0); head.castShadow = true;
  g.add(head);

  // 8×12×4 经典修长躯干
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.6, 1.9), sideMat);
  body.position.set(0, -0.3, 0); body.castShadow = true;
  g.add(body);

  // 四足（前二后二错开）
  const legGeo = new THREE.BoxGeometry(1.5, 2.3, 1.5);
  for (const [lx, lz] of [[-0.85, 1.25], [0.85, 1.25], [-0.85, -1.25], [0.85, -1.25]]) {
    const leg = new THREE.Mesh(legGeo, sideMat);
    leg.position.set(lx, -3.7, lz);
    leg.castShadow = true;
    g.add(leg);
  }
  return g;
}


// ── 星辉战斧 16×16（S4 10代版本不重复展示） ──
export const BATTLE_AXE = [
  '................',
  '.......ooooo....',
  '......owwccco...',
  '.....owwcbccwo..',
  '.....owcbbccco..',
  '.....oocbbycco..',
  '......ooyhyco...',
  '.......ooyyoo...',
  '......ooybo.....',
  '.....ooybo......',
  '....ooybo.......',
  '...ooybo........',
  '..ooybo.........',
  '.oohyo..........',
  '.oyyo...........',
  '..oo............',
];
export const AXE_PAL = { o: '#13204a', b: '#4f7df3', c: '#86b9fe', w: '#eef6ff', y: '#ffd36b', h: '#fff4cf' };

// ── 星辉法杖 16×16（紫青发光晶核 + 金杖身） ──
export const STAR_WAND = [
  '................',
  '..........oooo..',
  '.........owmppo.',
  '........owmmpppo',
  '........ommmpppo',
  '.........oopppo.',
  '........ooyyoo..',
  '.......ooyho....',
  '......ooyyo.....',
  '.....ooyyo......',
  '....ooyyo.......',
  '...ooyyo........',
  '..ooyyo.........',
  '.oohyo..........',
  '.oyyo...........',
  '..oo............',
];
export const WAND_PAL = { o: '#1c1238', p: '#a855f7', m: '#e879f9', w: '#fdf4ff', y: '#ffd36b', h: '#fff4cf' };

// ── 星辉护盾 16×16（深蓝金边鸢尾盾 + 中心星辉晶核） ──
export const STAR_SHIELD = [
  '................',
  '...oooooooooo...',
  '..oyyyyyyyyyyo..',
  '..oybbbbbbbbyo..',
  '..oybbccccbbyo..',
  '..oybbcwwcbbyo..',
  '..oybbcwwcbbyo..',
  '..oybbccccbbyo..',
  '..oybbbbbbbbyo..',
  '...oybbbbbbbyo..',
  '...oybbccbbbyo..',
  '....oybbbbyo....',
  '.....oybbyo.....',
  '......oyyo......',
  '.......oo.......',
  '................',
];
export const SHIELD_PAL = { o: '#13204a', b: '#2563eb', c: '#86b9fe', w: '#eef6ff', y: '#ffd36b' };

// ── 星辉药水瓶 16×16（经典 MC 药水轮廓 + 粉金星辉液体） ──
export const STAR_POTION = [
  '................',
  '......oooo......',
  '......okko......',
  '.....ooccoo.....',
  '......occo......',
  '.....occcco.....',
  '....ocmwwmco....',
  '...ocmmwwmmco...',
  '...ocmmmmppco...',
  '...ocmmyyppco...',
  '...ocmmyyppco...',
  '...ocmppppcco...',
  '....ocppppco....',
  '.....oooooo.....',
  '................',
  '................',
];
export const POTION_PAL = { o: '#1c1238', k: '#a16207', c: '#bae6fd', m: '#f472b6', p: '#a855f7', y: '#ffd36b', w: '#fff1f2' };

// ── 自定义模组生物：3D 烟花苦力怕（脚底严格位于 y=0，绝不穿模！） ──
export function buildFireworkCreeper() {
  const g = new THREE.Group();
  const fwPal = { r: '#e63946', d: '#b91c1c', w: '#f8fafc', y: '#ffd36b', k: '#0c1210', s: '#fca5a5' };
  const bodyRows = [
    'rrwwrrww',
    'drrwwrrw',
    'ddrrwwrr',
    'yyddrrww',
    'wwyyddrr',
    'rrwwyydd',
    'drrwwyyd',
    'ddrrwwyy',
  ];
  const headRows = [
    'rrsrrsrr',
    'rkkrkkrd',
    'rkkrkkrd',
    'drskksrd',
    'rykkkkyr',
    'rykkkkyr',
    'rdkrrkdr',
    'drrwwrrd',
  ];
  const sideHeadRows = [
    'rrsrrsrr',
    'drrwwrrd',
    'rryyyrrd',
    'drrwwrrd',
    'rrsrrsrr',
    'drrwwrrd',
    'rrsrrsrr',
    'drrwwrrd',
  ];
  const mkMat = (rows, em = 0.24) => {
    const tex = pixelTexture(rows, fwPal, { scale: 16 });
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.58, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: em });
  };
  const bodyMat = mkMat(bodyRows, 0.24);
  const headSideMat = mkMat(sideHeadRows, 0.24);
  const headFaceMat = mkMat(headRows, 0.22);
  const goldMat = new THREE.MeshStandardMaterial({ color: '#ffd36b', emissive: '#f59e0b', emissiveIntensity: 0.65, roughness: 0.35, metalness: 0.3 });
  const redMat = new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#dc2626', emissiveIntensity: 0.35, roughness: 0.45 });
  const sparkMat = new THREE.MeshStandardMaterial({ color: '#fff9e0', emissive: '#ffd36b', emissiveIntensity: 2.2, roughness: 0.2 });

  // 四足：高度 2.3，中心在 y = 1.15 → 脚底严格贴合 y = 0.0！
  const legGeo = new THREE.BoxGeometry(1.5, 2.3, 1.5);
  for (const [lx, lz] of [[-0.85, 1.25], [0.85, 1.25], [-0.85, -1.25], [0.85, -1.25]]) {
    const leg = new THREE.Mesh(legGeo, bodyMat);
    leg.position.set(lx, 1.15, lz);
    leg.castShadow = true;
    g.add(leg);
  }

  // 红白金条纹烟花躯干：y = 2.3 .. 6.9
  const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.6, 1.9), bodyMat);
  body.position.set(0, 4.6, 0); body.castShadow = true;
  g.add(body);

  // 金色腰带环饰
  const belt = new THREE.Mesh(new THREE.BoxGeometry(3.38, 0.55, 2.08), goldMat);
  belt.position.set(0, 3.6, 0);
  g.add(belt);

  // 头部：y = 6.9 .. 10.3
  const head = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.4, 3.4), [headSideMat, headSideMat, headSideMat, headSideMat, headFaceMat, headSideMat]);
  head.position.set(0, 8.6, 0); head.castShadow = true;
  g.add(head);

  // 头顶烟花引信 + 发光火花星点
  const fuse = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.4, 0.42), goldMat);
  fuse.position.set(0, 10.9, 0);
  g.add(fuse);
  const sparkTip = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 0), sparkMat);
  sparkTip.position.set(0, 11.9, 0);
  g.add(sparkTip);

  // 背部绑定的双联烟花火箭背包（侧面/环绕视角辨识度拉满！）
  for (const rx of [-0.95, 0.95]) {
    const tube = new THREE.Mesh(new THREE.BoxGeometry(0.95, 3.6, 0.95), bodyMat);
    tube.position.set(rx, 5.2, -1.45);
    g.add(tube);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.3, 4), redMat);
    cone.position.set(rx, 7.6, -1.45);
    cone.rotation.y = Math.PI / 4;
    g.add(cone);
    const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.7), goldMat);
    nozzle.position.set(rx, 3.25, -1.45);
    g.add(nozzle);
  }

  g.userData = { sparkTip };
  return g;
}


// ── MC 1.21+ 顶流神器：风弹星辉重锤 v16（独立可膨胀 headGroup + 紫金附魔流光外壳 + 双层旋风环，零穿模支持 5× 巨锤演出！） ──
export function buildWindMace() {
  const g = new THREE.Group();
  const steelTex = mcTexture('hammer_steel');
  const coreMat = new THREE.MeshStandardMaterial({
    map: steelTex, color: '#2b344d', roughness: 0.28, metalness: 0.70,
    emissive: '#4c1d95', emissiveMap: steelTex, emissiveIntensity: 0.34,
  });
  const trimGold = new THREE.MeshStandardMaterial({
    color: '#ffd25a', roughness: 0.22, metalness: 0.68,
    emissive: '#f59e0b', emissiveIntensity: 0.38,
  });
  const breezeRod = new THREE.MeshStandardMaterial({
    color: '#93c5fd', roughness: 0.30, metalness: 0.30,
    emissive: '#38bdf8', emissiveIntensity: 0.60,
  });
  const cap = new THREE.MeshStandardMaterial({
    color: '#f5faff', roughness: 0.16, metalness: 0.25,
    emissive: '#8b5cf6', emissiveIntensity: 2.0,
  });

  const addTo = (parent, geo, mat, x, y, z = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  };

  // 独立锤头组（枢轴位于 y=19.5，可在空中独立弹性暴涨至 4-5 倍而不穿插史蒂夫手掌与头部！）
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 19.5, 0);
  g.add(headGroup);

  // Heavy Core 八角重锤主体
  addTo(headGroup, new THREE.BoxGeometry(10.6, 9.4, 9.4), coreMat, 0, 0);
  addTo(headGroup, new THREE.BoxGeometry(8.8, 10.4, 8.8), coreMat, 0, 0);
  // 紫金装甲棱框
  addTo(headGroup, new THREE.BoxGeometry(11.2, 1.35, 10.0), trimGold, 0, 4.0);
  addTo(headGroup, new THREE.BoxGeometry(11.2, 1.35, 10.0), trimGold, 0, -4.0);
  addTo(headGroup, new THREE.BoxGeometry(1.35, 9.8, 10.0), trimGold, -4.9, 0);
  addTo(headGroup, new THREE.BoxGeometry(1.35, 9.8, 10.0), trimGold, 4.9, 0);
  // 发光撞击端面
  addTo(headGroup, new THREE.BoxGeometry(0.9, 7.6, 7.6), cap, -5.75, 0);
  addTo(headGroup, new THREE.BoxGeometry(0.9, 7.6, 7.6), cap, 5.75, 0);

  // MC 标志性紫色附魔流光外壳（平时隐藏，附魔暴涨时亮起滚动紫色符文高光！）
  const enchantTex = mcTexture('portal_swirl').clone();
  enchantTex.wrapS = enchantTex.wrapT = THREE.RepeatWrapping;
  enchantTex.needsUpdate = true;
  const enchantMat = new THREE.MeshBasicMaterial({
    map: enchantTex, color: '#e879f9', transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const enchantShell = new THREE.Mesh(new THREE.BoxGeometry(11.7, 10.9, 10.5), enchantMat);
  headGroup.add(enchantShell);

  // 旋风棒握柄 + 螺旋金箍
  addTo(g, new THREE.BoxGeometry(2.3, 15.6, 2.3), breezeRod, 0, 7.8);
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.85, 3.6), trimGold);
    ring.position.set(0, 4.2 + i * 3.6, 0);
    ring.rotation.y = i * 0.55;
    ring.castShadow = true;
    g.add(ring);
  }
  addTo(g, new THREE.BoxGeometry(3.3, 3.0, 3.3), coreMat, 0, 1.5);

  // 可动态旋转的 3D 旋风风环
  const vMat = new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const vortexA = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.28, 8, 32), vMat);
  vortexA.position.set(0, 0, 0); vortexA.rotation.x = Math.PI * 0.42;
  headGroup.add(vortexA);
  const vortexB = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.22, 8, 28), vMat);
  vortexB.position.set(0, 11.5, 0); vortexB.rotation.x = Math.PI * 0.5;
  g.add(vortexB);

  g.userData = { cap, coreMat, trimGold, breezeRod, vortexA, vortexB, vMat, headGroup, enchantShell, enchantMat, enchantTex };
  return g;
}

/**
 * 高精度双层石木龙裔工坊体素列表（用于 S2 逐层建造演化）：
 * 包含石砖地基与门阶、橡木柱梁与木墙、暖光窗格、红棕瓦片人字双坡屋顶、圆石烟囱与门口金灯笼。
 */
export function buildDragonWorkshopCells() {
  const cells = [];
  const used = new Set();
  const put = (x, y, z, kind) => {
    const k = `${x},${y},${z}`;
    if (used.has(k)) return;
    used.add(k);
    cells.push({ p: [x, y, z], kind });
  };

  // 1. 地基与前廊石阶 (y = 0)
  for (let x = -4; x <= 4; x++) {
    for (let z = -3; z <= 3; z++) {
      const edge = Math.abs(x) === 4 || Math.abs(z) === 3;
      put(x, 0, z, edge ? 'deepslate_brick' : 'stone_brick');
    }
  }
  for (let x = -1; x <= 1; x++) put(x, 0, 4, 'cobble');

  // 2. 一层与二层主墙体 (y = 1..4)
  for (let y = 1; y <= 4; y++) {
    for (let x = -4; x <= 4; x++) {
      for (let z = -3; z <= 3; z++) {
        const isWall = Math.abs(x) === 4 || Math.abs(z) === 3;
        if (!isWall) continue;
        // 拱形正门留空
        if (z === 3 && Math.abs(x) <= 0 && (y === 1 || y === 2)) continue;
        // 四角粗橡木柱 + 二层横向梁
        if (Math.abs(x) === 4 && Math.abs(z) === 3) { put(x, y, z, 'oak_log'); continue; }
        if (y === 1) { put(x, y, z, 'stone_brick'); continue; }
        if (y === 4 && (Math.abs(z) === 3 || Math.abs(x) === 4)) { put(x, y, z, 'oak_log'); continue; }
        // 暖光玻璃窗
        if (z === 3 && Math.abs(x) === 2 && (y === 2 || y === 3)) { put(x, y, z, 'warm_window'); continue; }
        if (Math.abs(x) === 4 && (z === -1 || z === 1) && (y === 2 || y === 3)) { put(x, y, z, 'warm_window'); continue; }
        if (z === -3 && Math.abs(x) === 2 && (y === 2 || y === 3)) { put(x, y, z, 'warm_window'); continue; }
        put(x, y, z, 'oak_planks');
      }
    }
  }
  // 门廊木柱 + 门口两盏暖光灯笼 + 一侧屋外星辉锻造熔炉
  put(-2, 1, 4, 'oak_log'); put(2, 1, 4, 'oak_log');
  put(-2, 2, 4, 'lantern'); put(2, 2, 4, 'lantern');
  put(5, 0, 1, 'stone_brick'); put(5, 0, 0, 'stone_brick');
  put(5, 1, 1, 'furnace'); put(5, 1, 0, 'crafting');

  // 3. 山墙三角填充 (x = -4 / +4)
  for (let l = 1; l <= 3; l++) {
    const zMax = 3 - l;
    for (const x of [-4, 4]) {
      for (let z = -zMax; z <= zMax; z++) {
        put(x, 4 + l, z, z === 0 && l === 1 ? 'warm_window' : 'oak_planks');
      }
    }
  }

  // 4. 人字双坡红棕瓦片屋顶（悬挑檐口，精致屋脊）
  for (let l = 0; l <= 4; l++) {
    const zSpan = 4 - l;
    for (let x = -5; x <= 5; x++) {
      const isTrim = Math.abs(x) === 5 || l === 4;
      const mat = isTrim ? 'spruce_planks' : 'terracotta_roof';
      if (zSpan === 0) {
        put(x, 5 + l, 0, 'spruce_planks');
      } else {
        put(x, 5 + l, zSpan, mat);
        put(x, 5 + l, -zSpan, mat);
      }
    }
  }

  // 5. 圆石烟囱
  for (let y = 5; y <= 10; y++) put(3, y, -2, y === 10 ? 'deepslate_brick' : 'cobble');

  // 按楼层由低到高排序，支持清脆施工节奏
  cells.sort((a, b) => (a.p[1] - b.p[1]) || (a.p[0] - b.p[0]) || (a.p[2] - b.p[2]));
  return cells;
}
