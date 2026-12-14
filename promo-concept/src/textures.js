// 程序化 16×16 Minecraft 像素材质库（无外部版权贴图，NearestFilter 锐利像素边缘）。
// 按物品语义提供草方块、泥土、圆石、石砖、沙子、橡木原木/木板、云杉瓦、树叶、雪、玻璃、工作台、熔炉、红石灯、黑曜石、星辉矿石、金块、青金石块、裂纹红玻璃与水面。

import * as THREE from 'three';
import { mulberry32 } from './gfx.js';

const _texCache = new Map();
const _matCache = new Map();

function makeCanvasTex(key, drawFn, { transparent = false } = {}) {
  if (_texCache.has(key)) return _texCache.get(key);
  const N = 16, S = 16;
  const c = document.createElement('canvas');
  c.width = N * S; c.height = N * S;
  const ctx = c.getContext('2d');
  const px = (x, y, col) => { ctx.fillStyle = col; ctx.fillRect(x * S, y * S, S, S); };
  drawFn(px, ctx, N, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = transparent ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = !transparent;
  tex.anisotropy = 8;
  _texCache.set(key, tex);
  return tex;
}

function noiseFill(px, N, palette, seed) {
  const rnd = mulberry32(seed);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    px(x, y, palette[(rnd() * palette.length) | 0]);
  }
}

export function mcTexture(name) {
  switch (name) {
    case 'grass_top':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#4e9c42', '#59ad4a', '#448c39', '#64ba54', '#52a345'], 101);
      });
    case 'dirt':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#7a5436', '#6b472d', '#875f3e', '#5e3d25', '#734f33'], 102);
      });
    case 'grass_side':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(103);
        const dirt = ['#7a5436', '#6b472d', '#875f3e', '#5e3d25'];
        const grass = ['#52a345', '#5eb34f', '#458f3a', '#6ac25a'];
        const edge = [3, 4, 3, 5, 4, 3, 4, 5, 3, 4, 3, 4, 5, 3, 4, 3];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const isGrass = y < edge[x];
          const pal = isGrass ? grass : dirt;
          px(x, y, y === edge[x] ? '#4c321e' : pal[(rnd() * pal.length) | 0]);
        }
      });
    case 'sand':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#dfd09c', '#d5c48d', '#e8dcad', '#cbb880', '#ddd09a'], 104);
      });
    case 'cobble':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(105);
        const pal = ['#747b86', '#636a75', '#858d99', '#535a64', '#6d7480'];
        noiseFill(px, N, pal, 105);
        // 经典圆石缝隙线条
        const seam = '#3f454e';
        for (let x = 0; x < N; x++) {
          if (x !== 4 && x !== 11) px(x, 4, seam);
          if (x !== 2 && x !== 9) px(x, 9, seam);
          if (x !== 6 && x !== 13) px(x, 14, seam);
        }
        for (let y = 0; y < 5; y++) px(6, y, seam);
        for (let y = 5; y < 10; y++) { px(2, y, seam); px(11, y, seam); }
        for (let y = 10; y < 15; y++) { px(7, y, seam); px(14, y, seam); }
        for (let i = 0; i < 14; i++) px((rnd() * N) | 0, (rnd() * N) | 0, '#969faa');
      });
    case 'stone_brick':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#495264', '#3f4758', '#525c70', '#394050'], 106);
        for (let x = 0; x < N; x++) { px(x, 0, '#2a303d'); px(x, 8, '#2a303d'); px(x, 1, '#5e6980'); px(x, 9, '#5e6980'); }
        for (let y = 0; y < 8; y++) px(0, y, '#2a303d');
        for (let y = 8; y < 16; y++) px(8, y, '#2a303d');
      });
    case 'oak_log_side':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(107);
        const cols = ['#66482b', '#573c22', '#755434', '#4a321c', '#614327'];
        for (let x = 0; x < N; x++) {
          const base = x % 4 === 0 ? 3 : x % 2 === 0 ? 1 : 0;
          for (let y = 0; y < N; y++) {
            const idx = Math.min(cols.length - 1, Math.max(0, base + (((rnd() * 3) | 0) - 1)));
            px(x, y, cols[idx]);
          }
        }
      });
    case 'oak_log_top':
      return makeCanvasTex(name, (px, _, N) => {
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
          px(x, y, d > 6.5 ? '#593e23' : d > 5.0 ? '#b8925c' : d > 3.5 ? '#9e7845' : d > 2.0 ? '#c49d66' : '#8f6a3b');
        }
      });
    case 'oak_planks':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(108);
        const pal = ['#c49b63', '#b88e56', '#cfa66e', '#ab814b'];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          if (y % 4 === 0) px(x, y, '#7d5b32');
          else if ((y < 4 && x === 7) || (y >= 4 && y < 8 && x === 12) || (y >= 8 && y < 12 && x === 4) || (y >= 12 && x === 10)) px(x, y, '#856237');
          else px(x, y, pal[(rnd() * pal.length) | 0]);
        }
      });
    case 'spruce_planks':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(109);
        const pal = ['#734326', '#663a1f', '#804c2d', '#5c331b'];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          if (y % 4 === 0) px(x, y, '#422211');
          else if ((y < 4 && x === 9) || (y >= 4 && y < 8 && x === 3) || (y >= 8 && y < 12 && x === 11) || (y >= 12 && x === 6)) px(x, y, '#472512');
          else px(x, y, pal[(rnd() * pal.length) | 0]);
        }
      });
    case 'leaves':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#2f7d3e', '#3d964d', '#246631', '#4dad5c', '#348743', '#1d5428'], 110);
      });
    case 'snow':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#eef5ff', '#e2edfc', '#f7fbff', '#d6e5f8'], 111);
      });
    case 'glass':
      return makeCanvasTex(name, (px, _, N) => {
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const border = x === 0 || y === 0 || x === 15 || y === 15;
          const glint = (x + y === 6 && x >= 2 && x <= 4) || (x + y === 7 && x >= 2 && x <= 3) || (x + y === 22 && x >= 11 && x <= 13);
          px(x, y, border ? '#7aa8dc' : glint ? '#ffffff' : '#a9d4ff');
        }
      });
    case 'crafting_top':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#b88a50', '#aa7d46', '#c29459'], 112);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#6b4724'); px(i, 15, '#6b4724'); px(0, i, '#6b4724'); px(15, i, '#6b4724');
          if (i >= 2 && i <= 13) {
            px(i, 5, '#59391b'); px(i, 10, '#59391b');
            px(5, i, '#59391b'); px(10, i, '#59391b');
          }
        }
      });
    case 'crafting_side':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#b88a50', '#aa7d46', '#c29459'], 113);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#6b4724'); px(i, 15, '#6b4724'); px(0, i, '#6b4724'); px(15, i, '#6b4724');
          px(i, 4, '#6b4724');
        }
        // 工具剪影（锯子与锤）
        for (let y = 6; y <= 12; y++) { px(4, y, '#363d4a'); px(11, y, '#363d4a'); }
        px(3, 6, '#8ea4c8'); px(4, 6, '#8ea4c8'); px(5, 6, '#8ea4c8');
        px(10, 7, '#8ea4c8'); px(11, 7, '#8ea4c8'); px(12, 7, '#8ea4c8');
      });
    case 'furnace_front':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#6e7580', '#5f6670', '#7c8490', '#535a64'], 114);
        for (let i = 0; i < N; i++) { px(i, 0, '#3a404a'); px(i, 15, '#3a404a'); px(0, i, '#3a404a'); px(15, i, '#3a404a'); }
        for (let x = 4; x <= 11; x++) for (let y = 3; y <= 6; y++) px(x, y, '#1d2129');
        for (let x = 4; x <= 11; x++) for (let y = 10; y <= 14; y++) px(x, y, y >= 12 ? '#ff9b38' : '#241c1a');
        px(6, 12, '#ffe066'); px(9, 12, '#ffe066'); px(7, 13, '#fff3b0'); px(8, 13, '#ff6b2b');
      });
    case 'redstone_lamp_off':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#5c3d28', '#4d3220', '#694730'], 115);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#2e1d12'); px(i, 15, '#2e1d12'); px(0, i, '#2e1d12'); px(15, i, '#2e1d12');
          px(i, i, '#3a2417'); px(15 - i, i, '#3a2417');
        }
      });
    case 'redstone_lamp_on':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#f5b841', '#ffcf66', '#e39e2b', '#ffe49e'], 116);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#9c6216'); px(i, 15, '#9c6216'); px(0, i, '#9c6216'); px(15, i, '#9c6216');
        }
        for (let y = 5; y <= 10; y++) for (let x = 5; x <= 10; x++) px(x, y, '#fff3cc');
      });
    case 'obsidian':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(117);
        const pal = ['#171124', '#1f1733', '#120d1c', '#291e42', '#3d2a66'];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const r = rnd();
          px(x, y, r > 0.88 ? '#4e3582' : pal[(r * 4) | 0]);
        }
      });
    case 'starlight_ore_crack1':
    case 'starlight_ore_crack2': {
      const stage = name.endsWith('2') ? 2 : 1;
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#495264', '#3f4758', '#525b6e', '#384050'], 97);
        const gems = [[3,3],[4,3],[3,4],[11,2],[12,2],[11,3],[7,8],[8,8],[8,9],[2,11],[3,11],[12,12],[13,12]];
        for (const [x, y] of gems) px(x, y, (x + y) % 2 ? '#ffd36b' : '#86b9fe');
        const c1 = [[7,6],[8,7],[7,8],[6,9],[9,7],[10,8],[6,6],[5,5],[8,9],[9,10]];
        const c2 = [
          [7,6],[8,7],[7,8],[6,9],[9,7],[10,8],[6,6],[5,5],[8,9],[9,10],
          [4,4],[3,5],[5,10],[4,11],[11,7],[12,6],[10,11],[11,12],[7,4],[8,3],
          [2,7],[3,8],[13,9],[12,10],[6,12],[7,13],[9,4],[10,3]
        ];
        for (const [x, y] of (stage === 2 ? c2 : c1)) {
          px(x, y, '#07090f');
          if (x + 1 < N) px(x + 1, y, '#141824');
        }
      });
    }
    case 'portal_swirl':
      return makeCanvasTex(name, (px, _, N) => {
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const dx = x - 7.5, dy = y - 7.5;
          const r = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          const v = Math.sin(r * 1.15 - ang * 2.0) * 0.5 + 0.5;
          const col = v > 0.78 ? '#d6a4ff' : v > 0.52 ? '#9a4dff' : v > 0.28 ? '#6528c4' : '#3a1478';
          px(x, y, col);
        }
      });
    case 'starlight_ore':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#363d4f', '#2d3342', '#40485e', '#262b38'], 118);
        const gems = [[3, 3, '#86b9fe'], [4, 3, '#eef6ff'], [4, 4, '#5b8cff'], [11, 4, '#ffd36b'], [12, 4, '#fff4cf'], [11, 5, '#e09f24'],
          [6, 9, '#86b9fe'], [7, 9, '#eef6ff'], [7, 10, '#5b8cff'], [12, 11, '#86b9fe'], [11, 12, '#5b8cff'], [3, 12, '#ffd36b'], [4, 12, '#fff4cf']];
        gems.forEach(([x, y, c]) => px(x, y, c));
      });
    case 'gold_block':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#f2be35', '#ffd65c', '#e0a51d', '#ffdf78'], 119);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#b87d0d'); px(i, 15, '#996408'); px(0, i, '#b87d0d'); px(15, i, '#996408');
          if (i >= 2 && i <= 13) { px(i, 2, '#fff0b3'); px(2, i, '#fff0b3'); px(i, 13, '#cc8e14'); px(13, i, '#cc8e14'); }
        }
      });
    case 'lapis_block':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#2a56b8', '#3668d4', '#1f4499', '#497ef0'], 120);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#183375'); px(i, 15, '#183375'); px(0, i, '#183375'); px(15, i, '#183375');
          if (i >= 2 && i <= 13) { px(i, 2, '#6999ff'); px(2, i, '#6999ff'); }
        }
      });
    case 'cracked_red':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#26141a', '#1e0f14', '#301820'], 121);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#992634'); px(i, 15, '#992634'); px(0, i, '#992634'); px(15, i, '#992634');
        }
        // 红色裂纹与叉号
        for (let i = 3; i <= 12; i++) {
          px(i, i, '#ff4d5e'); px(15 - i, i, '#ff4d5e');
          if (i < 12) { px(i + 1, i, '#c92a3e'); px(14 - i, i, '#c92a3e'); }
        }
      });
    case 'water':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(122);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const wave = ((x + y * 2) % 6 === 0);
          px(x, y, wave ? '#4da3ff' : rnd() > 0.5 ? '#2872d6' : '#1f5eb8');
        }
      });
    case 'hammer_steel':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#7aa9f5', '#6998e8', '#8eb8fa', '#5886db'], 123);
        for (let i = 0; i < N; i++) { px(i, 0, '#cfe6ff'); px(i, 15, '#3b5eb8'); }
      });
    default:
      return mcTexture('cobble');
  }
}

/** 获取带真实 16×16 MC 贴图的材质（自动缓存；草方块/原木/工作台/熔炉返回六面材质数组） */
export function mcBlockMaterial(kind, { emissiveIntensity = 0.14, roughness = 0.78, metalness = 0.05, transparent = false, opacity = 1 } = {}) {
  const key = `${kind}:${emissiveIntensity}:${roughness}:${metalness}:${transparent}:${opacity}`;
  if (_matCache.has(key)) return _matCache.get(key);

  const single = (texName, extra = {}) => {
    const tex = mcTexture(texName);
    return new THREE.MeshStandardMaterial({
      map: tex,
      emissive: '#ffffff',
      emissiveMap: tex,
      emissiveIntensity,
      roughness,
      metalness,
      transparent,
      opacity,
      ...extra,
    });
  };

  let mat;
  if (kind === 'grass') {
    const side = single('grass_side');
    mat = [side, side, single('grass_top'), single('dirt'), side, side];
  } else if (kind === 'oak_log') {
    const side = single('oak_log_side');
    const top = single('oak_log_top');
    mat = [side, side, top, top, side, side];
  } else if (kind === 'crafting') {
    const side = single('crafting_side');
    mat = [side, side, single('crafting_top'), single('oak_planks'), side, side];
  } else if (kind === 'furnace') {
    const side = single('cobble');
    mat = [side, side, single('stone_brick'), single('cobble'), single('furnace_front', { emissiveIntensity: 0.28 }), side];
  } else {
    mat = single(kind);
  }
  _matCache.set(key, mat);
  return mat;
}
