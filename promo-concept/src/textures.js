// 程序化 16×16 Minecraft 电影级像素材质库 v12（官方预告片级暖色调色 + 块边微 AO 倒角 + 真实受光，杜绝塑料自发光）。

import * as THREE from 'three';
import { mulberry32 } from './gfx.js';

const _texCache = new Map();
const _matCache = new Map();

function makeCanvasTex(key, drawFn, { transparent = false, bevel = true } = {}) {
  if (_texCache.has(key)) return _texCache.get(key);
  const N = 16, S = 16;
  const c = document.createElement('canvas');
  c.width = N * S; c.height = N * S;
  const ctx = c.getContext('2d');
  const px = (x, y, col) => { ctx.fillStyle = col; ctx.fillRect(x * S, y * S, S, S); };
  drawFn(px, ctx, N, S);
  // 极克制的 1px 块边微倒角 + 接触 AO（让相邻方块的棱线在阳光下像 MC 官方预告片一样立体清晰）
  if (bevel && !transparent) {
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, 0, N * S, S * 0.65);
    ctx.fillRect(0, 0, S * 0.65, N * S);
    ctx.fillStyle = 'rgba(10,14,24,0.16)';
    ctx.fillRect(0, N * S - S * 0.85, N * S, S * 0.85);
    ctx.fillRect(N * S - S * 0.85, 0, S * 0.85, N * S);
  }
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
        // MC 官方预告片级柔和暖草绿（告别刺眼荧光绿）
        noiseFill(px, N, ['#5a9e3d', '#63ab44', '#519136', '#6db54b', '#56983b'], 101);
      });
    case 'dirt':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#7e583b', '#704d33', '#8a6242', '#64432b', '#775337'], 102);
      });
    case 'grass_side':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(103);
        const dirt = ['#7e583b', '#704d33', '#8a6242', '#64432b'];
        const grass = ['#5a9e3d', '#66ad46', '#4e8f34', '#70b84f'];
        const edge = [3, 4, 3, 5, 4, 3, 4, 5, 3, 4, 3, 4, 5, 3, 4, 3];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const isGrass = y < edge[x];
          const pal = isGrass ? grass : dirt;
          px(x, y, y === edge[x] ? '#4c3320' : pal[(rnd() * pal.length) | 0]);
        }
      });
    case 'sand':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#e2d29f', '#d9c68f', '#ebdcb0', '#cfbc84', '#dfd09c'], 104);
      });
    case 'stone':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#7b828c', '#707780', '#878e99', '#666c75', '#757c85'], 131);
      });
    case 'cobble':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(105);
        const pal = ['#7a828e', '#6c737f', '#89919e', '#5d646f', '#737b87'];
        noiseFill(px, N, pal, 105);
        const seam = '#444b55';
        for (let x = 0; x < N; x++) {
          if (x !== 4 && x !== 11) px(x, 4, seam);
          if (x !== 2 && x !== 9) px(x, 9, seam);
          if (x !== 6 && x !== 13) px(x, 14, seam);
        }
        for (let y = 0; y < 5; y++) px(6, y, seam);
        for (let y = 5; y < 10; y++) { px(2, y, seam); px(11, y, seam); }
        for (let y = 10; y < 15; y++) { px(7, y, seam); px(14, y, seam); }
        for (let i = 0; i < 12; i++) px((rnd() * N) | 0, (rnd() * N) | 0, '#9ba4b2');
      });
    case 'stone_brick':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#6e7684', '#636b78', '#7a8391', '#5a616e'], 106);
        for (let x = 0; x < N; x++) { px(x, 0, '#3e4450'); px(x, 8, '#3e4450'); px(x, 1, '#8c95a6'); px(x, 9, '#8c95a6'); }
        for (let y = 0; y < 8; y++) px(0, y, '#3e4450');
        for (let y = 8; y < 16; y++) px(8, y, '#3e4450');
      });
    case 'deepslate_brick':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#363c4a', '#2e3340', '#3f4656', '#272c38'], 132);
        for (let x = 0; x < N; x++) { px(x, 0, '#181c24'); px(x, 8, '#181c24'); px(x, 1, '#4c5468'); px(x, 9, '#4c5468'); }
        for (let y = 0; y < 8; y++) px(0, y, '#181c24');
        for (let y = 8; y < 16; y++) px(8, y, '#181c24');
      });
    case 'terracotta_roof':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#9e4632', '#913e2c', '#ad503b', '#823626'], 133);
        for (let x = 0; x < N; x++) {
          px(x, 3, '#632619'); px(x, 7, '#632619'); px(x, 11, '#632619'); px(x, 15, '#632619');
          px(x, 0, '#bd614a'); px(x, 8, '#bd614a');
        }
        for (let y = 0; y < 4; y++) px(4, y, '#632619');
        for (let y = 4; y < 8; y++) px(11, y, '#632619');
        for (let y = 8; y < 12; y++) px(2, y, '#632619');
        for (let y = 12; y < 16; y++) px(9, y, '#632619');
      });
    case 'nether_brick':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#4a222b', '#3d1b23', '#592933', '#33151c'], 134);
        for (let x = 0; x < N; x++) { px(x, 0, '#210c11'); px(x, 8, '#210c11'); }
        for (let y = 0; y < 8; y++) px(0, y, '#210c11');
        for (let y = 8; y < 16; y++) px(8, y, '#210c11');
      });
    case 'end_stone':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#e2dfa0', '#d6d18d', '#edeab5', '#c7c17b', '#dcd898'], 135);
      });
    case 'oak_log_side':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(107);
        const cols = ['#6d4f32', '#5e4228', '#7c5b3b', '#4f3720', '#66492d'];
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
          px(x, y, d > 6.5 ? '#593e23' : d > 5.0 ? '#bd9660' : d > 3.5 ? '#a37d4a' : d > 2.0 ? '#c9a36c' : '#946e3f');
        }
      });
    case 'oak_planks':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(108);
        const pal = ['#c89e66', '#bc9259', '#d4aa72', '#b0864f'];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          if (y % 4 === 0) px(x, y, '#825f35');
          else if ((y < 4 && x === 7) || (y >= 4 && y < 8 && x === 12) || (y >= 8 && y < 12 && x === 4) || (y >= 12 && x === 10)) px(x, y, '#8a663b');
          else px(x, y, pal[(rnd() * pal.length) | 0]);
        }
      });
    case 'spruce_planks':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(109);
        const pal = ['#784729', '#6b3e22', '#855131', '#60361d'];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          if (y % 4 === 0) px(x, y, '#472512');
          else if ((y < 4 && x === 9) || (y >= 4 && y < 8 && x === 3) || (y >= 8 && y < 12 && x === 11) || (y >= 12 && x === 6)) px(x, y, '#4d2814');
          else px(x, y, pal[(rnd() * pal.length) | 0]);
        }
      });
    case 'leaves':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#3b853e', '#479948', '#2e6e31', '#54ab53', '#3f8f42', '#265c29'], 110);
      });
    case 'snow':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#eef5ff', '#e4eefc', '#f8fbff', '#dae8fa'], 111);
      });
    case 'glass':
      return makeCanvasTex(name, (px, _, N) => {
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const border = x === 0 || y === 0 || x === 15 || y === 15;
          const glint = (x + y === 6 && x >= 2 && x <= 4) || (x + y === 7 && x >= 2 && x <= 3) || (x + y === 22 && x >= 11 && x <= 13);
          px(x, y, border ? '#78a6db' : glint ? '#ffffff' : '#bfe2ff');
        }
      }, { bevel: false });
    case 'warm_window':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#ffcf6e', '#ffdc8a', '#f5b84c', '#ffe8ad'], 136);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#5c3c22'); px(i, 15, '#5c3c22'); px(0, i, '#5c3c22'); px(15, i, '#5c3c22');
          px(i, 7, '#6b4729'); px(7, i, '#6b4729');
        }
      }, { bevel: false });
    case 'crafting_top':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#ba8c52', '#ad8048', '#c4965b'], 112);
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
        noiseFill(px, N, ['#ba8c52', '#ad8048', '#c4965b'], 113);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#6b4724'); px(i, 15, '#6b4724'); px(0, i, '#6b4724'); px(15, i, '#6b4724');
          px(i, 4, '#6b4724');
        }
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
    case 'lantern':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#f5b841', '#ffcf66', '#e39e2b', '#ffe49e'], 116);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#7d4c14'); px(i, 15, '#7d4c14'); px(0, i, '#7d4c14'); px(15, i, '#7d4c14');
        }
        for (let y = 4; y <= 11; y++) for (let x = 4; x <= 11; x++) px(x, y, '#fff4cf');
      }, { bevel: false });
    case 'obsidian':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(117);
        const pal = ['#1a1329', '#231a38', '#140e21', '#2d2147', '#422f6e'];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const r = rnd();
          px(x, y, r > 0.88 ? '#5a3d96' : pal[(r * 4) | 0]);
        }
      });
    case 'magma':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(137);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const r = rnd();
          px(x, y, r > 0.82 ? '#ffe066' : r > 0.62 ? '#ff7b29' : r > 0.44 ? '#9e261b' : '#2e1518');
        }
      }, { bevel: false });
    case 'starlight_ore':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#3a4254', '#303747', '#454e63', '#292f3d'], 118);
        const gems = [[3, 3, '#7cc4ff'], [4, 3, '#eef6ff'], [4, 4, '#4b86ff'], [11, 4, '#ffd25a'], [12, 4, '#fff4cf'], [11, 5, '#e09f24'],
          [6, 9, '#7cc4ff'], [7, 9, '#eef6ff'], [7, 10, '#4b86ff'], [12, 11, '#7cc4ff'], [11, 12, '#4b86ff'], [3, 12, '#ffd25a'], [4, 12, '#fff4cf']];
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
    case 'water':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(122);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const wave = ((x + y * 2) % 6 === 0);
          px(x, y, wave ? '#73c6ff' : rnd() > 0.5 ? '#2f8ce0' : '#2475c4');
        }
      }, { bevel: false });
    case 'hammer_steel':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#78a6f0', '#6794e0', '#8cb6f7', '#5682d1'], 123);
        for (let i = 0; i < N; i++) { px(i, 0, '#d6ebff'); px(i, 15, '#3658a8'); }
      });
    case 'portal_swirl':
      return makeCanvasTex(name, (px, _, N) => {
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const dx = x - 7.5, dy = y - 7.5;
          const r = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          const v = Math.sin(r * 1.15 - ang * 2.0) * 0.5 + 0.5;
          px(x, y, v > 0.78 ? '#d6a4ff' : v > 0.52 ? '#9a4dff' : v > 0.28 ? '#6528c4' : '#3a1478');
        }
      }, { bevel: false });
    default:
      return mcTexture('cobble');
  }
}

/**
 * 获取真实受光 16×16 MC 方块材质：
 * 默认 emissiveIntensity = 0（彻底消除塑料平光，完全依靠阳光/天光/柔阴影塑造立体感！）
 */
export function mcBlockMaterial(kind, { emissiveIntensity = 0, roughness = 0.86, metalness = 0.04, transparent = false, opacity = 1 } = {}) {
  const key = `${kind}:${emissiveIntensity}:${roughness}:${metalness}:${transparent}:${opacity}`;
  if (_matCache.has(key)) return _matCache.get(key);

  const single = (texName, extra = {}) => {
    const tex = mcTexture(texName);
    const emI = extra.emissiveIntensity !== undefined ? extra.emissiveIntensity : emissiveIntensity;
    const params = {
      map: tex,
      roughness,
      metalness,
      transparent,
      opacity,
      ...extra,
    };
    if (emI > 0.001) {
      params.emissive = new THREE.Color('#ffffff');
      params.emissiveMap = tex;
      params.emissiveIntensity = emI;
    }
    return new THREE.MeshStandardMaterial(params);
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
    mat = [side, side, single('stone_brick'), single('cobble'), single('furnace_front', { emissiveIntensity: 0.55 }), side];
  } else {
    mat = single(kind);
  }
  _matCache.set(key, mat);
  return mat;
}
