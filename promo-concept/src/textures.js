// 程序化 16×16 Minecraft 电影级像素材质库 v16（官方预告片级自然绿调 + 自动凹凸法线细节 bumpMap + 块边微 AO 倒角）。

import * as THREE from 'three';
import { mulberry32 } from './gfx.js';

const _texCache = new Map();
const _bumpCache = new Map();
const _matCache = new Map();

function makeCanvasTex(key, drawFn, { transparent = false, bevel = true } = {}) {
  if (_texCache.has(key)) return _texCache.get(key);
  const N = 16, S = 16;
  const c = document.createElement('canvas');
  c.width = N * S; c.height = N * S;
  const ctx = c.getContext('2d');
  const px = (x, y, col) => { ctx.fillStyle = col; ctx.fillRect(x * S, y * S, S, S); };
  drawFn(px, ctx, N, S);

  // 精致的 1px 块边微倒角 + 接触 AO（在阳光与 IBL 环境下赋予方块清晰微立体棱边）
  if (bevel && !transparent) {
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fillRect(0, 0, N * S, S * 0.55);
    ctx.fillRect(0, 0, S * 0.55, N * S);
    ctx.fillStyle = 'rgba(8,12,22,0.18)';
    ctx.fillRect(0, N * S - S * 0.75, N * S, S * 0.75);
    ctx.fillRect(N * S - S * 0.75, 0, S * 0.75, N * S);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = transparent ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = !transparent;
  tex.anisotropy = 8;
  _texCache.set(key, tex);

  // 自动生成灰度凹凸贴图（让石砖接缝、木纹、红瓦、矿石在阳光下捕捉真实微高光！）
  const bc = document.createElement('canvas');
  bc.width = N * S; bc.height = N * S;
  const bctx = bc.getContext('2d');
  bctx.drawImage(c, 0, 0);
  const img = bctx.getImageData(0, 0, bc.width, bc.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = Math.min(255, Math.max(0, Math.round(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114)));
    d[i] = d[i + 1] = d[i + 2] = lum;
    d[i + 3] = 255;
  }
  bctx.putImageData(img, 0, 0);
  const bTex = new THREE.CanvasTexture(bc);
  bTex.colorSpace = THREE.NoColorSpace;
  bTex.magFilter = THREE.NearestFilter;
  bTex.minFilter = THREE.LinearMipmapLinearFilter;
  bTex.generateMipmaps = true;
  bTex.anisotropy = 4;
  _bumpCache.set(key, bTex);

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
        // MC 官方预告片级自然翠绿（低黄偏青翠，彻底杜绝荧光黄绿）
        noiseFill(px, N, ['#498d3c', '#519942', '#428036', '#5aa448', '#468739', '#3f7a33'], 101);
      });
    case 'dirt':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#785337', '#6a482f', '#845d3f', '#5e3f28', '#714e34'], 102);
      });
    case 'grass_side':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(103);
        const dirt = ['#785337', '#6a482f', '#845d3f', '#5e3f28'];
        const grass = ['#498d3c', '#539c44', '#417f35', '#5ba649'];
        const edge = [3, 4, 3, 5, 4, 3, 4, 5, 3, 4, 3, 4, 5, 3, 4, 3];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const isGrass = y < edge[x];
          const pal = isGrass ? grass : dirt;
          px(x, y, y === edge[x] ? '#452e1d' : pal[(rnd() * pal.length) | 0]);
        }
      });
    case 'sand':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#dfd09c', '#d5c48c', '#e8daac', '#cbb980', '#dbcb96'], 104);
      });
    case 'stone':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#78808c', '#6c7480', '#848d9a', '#616873', '#717985'], 131);
      });
    case 'cobble':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(105);
        const pal = ['#757e8c', '#67707d', '#848e9c', '#59616e', '#6f7885'];
        noiseFill(px, N, pal, 105);
        const seam = '#3c434f';
        for (let x = 0; x < N; x++) {
          if (x !== 4 && x !== 11) px(x, 4, seam);
          if (x !== 2 && x !== 9) px(x, 9, seam);
          if (x !== 6 && x !== 13) px(x, 14, seam);
        }
        for (let y = 0; y < 5; y++) px(6, y, seam);
        for (let y = 5; y < 10; y++) { px(2, y, seam); px(11, y, seam); }
        for (let y = 10; y < 15; y++) { px(7, y, seam); px(14, y, seam); }
        for (let i = 0; i < 12; i++) px((rnd() * N) | 0, (rnd() * N) | 0, '#9ba6b5');
      });
    case 'stone_brick':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#6c7585', '#616a78', '#798292', '#575f6e'], 106);
        for (let x = 0; x < N; x++) { px(x, 0, '#383f4c'); px(x, 8, '#383f4c'); px(x, 1, '#929cb0'); px(x, 9, '#929cb0'); }
        for (let y = 0; y < 8; y++) px(0, y, '#383f4c');
        for (let y = 8; y < 16; y++) px(8, y, '#383f4c');
      });
    case 'deepslate_brick':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#384050', '#2f3645', '#424b5e', '#282e3b'], 132);
        for (let x = 0; x < N; x++) { px(x, 0, '#161a24'); px(x, 8, '#161a24'); px(x, 1, '#545f76'); px(x, 9, '#545f76'); }
        for (let y = 0; y < 8; y++) px(0, y, '#161a24');
        for (let y = 8; y < 16; y++) px(8, y, '#161a24');
      });
    case 'terracotta_roof':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#a64935', '#96402e', '#b5543e', '#863727'], 133);
        for (let x = 0; x < N; x++) {
          px(x, 3, '#5f2317'); px(x, 7, '#5f2317'); px(x, 11, '#5f2317'); px(x, 15, '#5f2317');
          px(x, 0, '#c86850'); px(x, 8, '#c86850');
        }
        for (let y = 0; y < 4; y++) px(4, y, '#5f2317');
        for (let y = 4; y < 8; y++) px(11, y, '#5f2317');
        for (let y = 8; y < 12; y++) px(2, y, '#5f2317');
        for (let y = 12; y < 16; y++) px(9, y, '#5f2317');
      });
    case 'nether_brick':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#4d222d', '#3f1b24', '#5c2a36', '#34151d'], 134);
        for (let x = 0; x < N; x++) { px(x, 0, '#1f0b10'); px(x, 8, '#1f0b10'); px(x, 1, '#6b3341'); }
        for (let y = 0; y < 8; y++) px(0, y, '#1f0b10');
        for (let y = 8; y < 16; y++) px(8, y, '#1f0b10');
      });
    case 'end_stone':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#e0dca0', '#d3ce8c', '#ebe8b4', '#c4be7a', '#dad697'], 135);
      });
    case 'oak_log_side':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(107);
        const cols = ['#6b4c30', '#5c4026', '#7a5939', '#4d351e', '#64472c'];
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
          px(x, y, d > 6.5 ? '#573c22' : d > 5.0 ? '#bc945e' : d > 3.5 ? '#a17b48' : d > 2.0 ? '#c8a16a' : '#926c3d');
        }
      });
    case 'oak_planks':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(108);
        const pal = ['#c89e64', '#bc9258', '#d4aa70', '#b0864e'];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          if (y % 4 === 0) px(x, y, '#7d5a32');
          else if ((y < 4 && x === 7) || (y >= 4 && y < 8 && x === 12) || (y >= 8 && y < 12 && x === 4) || (y >= 12 && x === 10)) px(x, y, '#886339');
          else px(x, y, pal[(rnd() * pal.length) | 0]);
        }
      });
    case 'spruce_planks':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(109);
        const pal = ['#744528', '#673c21', '#814e2f', '#5c341c'];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          if (y % 4 === 0) px(x, y, '#432210');
          else if ((y < 4 && x === 9) || (y >= 4 && y < 8 && x === 3) || (y >= 8 && y < 12 && x === 11) || (y >= 12 && x === 6)) px(x, y, '#4a2613');
          else px(x, y, pal[(rnd() * pal.length) | 0]);
        }
      });
    case 'leaves':
      return makeCanvasTex(name, (px, _, N) => {
        // 自然橡树绿叶（带深暗孔隙层次，立体丰满不发荧光）
        noiseFill(px, N, ['#317436', '#3d8641', '#27612b', '#48964b', '#367c3b', '#1e4f22'], 110);
      });
    case 'spruce_leaves':
      return makeCanvasTex(name, (px, _, N) => {
        // 深冷松针绿（区分云杉与橡树，丰富山谷与雪山生态层次！）
        noiseFill(px, N, ['#235342', '#2c624e', '#1c4436', '#35705a', '#265947', '#16362b'], 140);
      });
    case 'snow':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#eef5ff', '#e4eefc', '#f8fbff', '#d8e7fa'], 111);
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
        noiseFill(px, N, ['#ffd273', '#ffe094', '#f7bc50', '#ffebb5'], 136);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#58381f'); px(i, 15, '#58381f'); px(0, i, '#58381f'); px(15, i, '#58381f');
          px(i, 7, '#694427'); px(7, i, '#694427');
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
          px(i, 0, '#7a4a12'); px(i, 15, '#7a4a12'); px(0, i, '#7a4a12'); px(15, i, '#7a4a12');
        }
        for (let y = 4; y <= 11; y++) for (let x = 4; x <= 11; x++) px(x, y, '#fff7db');
      }, { bevel: false });
    case 'obsidian':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(117);
        const pal = ['#1a132c', '#251b3e', '#140e24', '#312352', '#473378'];
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const r = rnd();
          px(x, y, r > 0.86 ? '#6a49b0' : pal[(r * 4) | 0]);
        }
      });
    case 'magma':
      return makeCanvasTex(name, (px, _, N) => {
        const rnd = mulberry32(137);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const r = rnd();
          px(x, y, r > 0.80 ? '#ffe570' : r > 0.60 ? '#ff7a24' : r > 0.42 ? '#a32418' : '#2c1317');
        }
      }, { bevel: false });
    case 'starlight_ore':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#384154', '#2e3646', '#444e64', '#272d3c'], 118);
        const gems = [[3, 3, '#7cc4ff'], [4, 3, '#eef6ff'], [4, 4, '#4b86ff'], [11, 4, '#ffd25a'], [12, 4, '#fff4cf'], [11, 5, '#e09f24'],
          [6, 9, '#7cc4ff'], [7, 9, '#eef6ff'], [7, 10, '#4b86ff'], [12, 11, '#7cc4ff'], [11, 12, '#4b86ff'], [3, 12, '#ffd25a'], [4, 12, '#fff4cf']];
        gems.forEach(([x, y, c]) => px(x, y, c));
      });
    case 'gold_block':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#f2be35', '#ffd65c', '#e0a51d', '#ffdf78'], 119);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#b87d0d'); px(i, 15, '#996408'); px(0, i, '#b87d0d'); px(15, i, '#996408');
          if (i >= 2 && i <= 13) { px(i, 2, '#fff2bc'); px(2, i, '#fff2bc'); px(i, 13, '#cc8e14'); px(13, i, '#cc8e14'); }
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
          px(x, y, wave ? '#8ad4ff' : rnd() > 0.5 ? '#2d8ee0' : '#2174c2');
        }
      }, { bevel: false });
    case 'hammer_steel':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#78a6f0', '#6794e0', '#8cb6f7', '#5682d1'], 123);
        for (let i = 0; i < N; i++) { px(i, 0, '#e0f0ff'); px(i, 15, '#3455a6'); }
      });
    case 'dark_window':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#1b2a42', '#152238', '#22344f', '#121d30'], 139);
        for (let i = 0; i < N; i++) {
          px(i, 0, '#462c18'); px(i, 15, '#462c18'); px(0, i, '#462c18'); px(15, i, '#462c18');
          px(i, 7, '#54361f'); px(7, i, '#54361f');
        }
        px(3, 3, '#3b5984'); px(4, 3, '#3b5984'); px(3, 4, '#2d4569');
        px(11, 11, '#3b5984'); px(12, 11, '#2d4569');
      }, { bevel: false });
    case 'bookshelf_side':
      return makeCanvasTex(name, (px, _, N) => {
        const planks = ['#c89e64', '#bc9258', '#d4aa70', '#b0864e'];
        const spines = ['#b83232', '#2f6db5', '#3b8c4a', '#d49a2a', '#7c44a8', '#2b8a8a', '#c95c2b', '#e6dfd0'];
        const rnd = mulberry32(141);
        for (let y = 0; y < N; y++) {
          for (let x = 0; x < N; x++) {
            const isShelf = y <= 1 || y === 7 || y === 8 || y >= 14;
            if (isShelf) {
              px(x, y, (y === 1 || y === 7 || y === 14) ? '#7d5a32' : planks[(rnd() * planks.length) | 0]);
            } else {
              px(x, y, '#1c1510');
            }
          }
        }
        // 两排彩色 MC 经典附魔书脊（带金/白书腰细节！）
        for (const rowY of [2, 9]) {
          let x = 1;
          let bi = rowY * 3;
          while (x < 15) {
            const bw = (x % 5 === 0) ? 3 : 2;
            const col = spines[(bi++ + rowY) % spines.length];
            const trim = (bi % 3 === 0) ? '#ffd25a' : '#e8eef8';
            const topGap = (bi % 4 === 0) ? 1 : 0;
            for (let bx = x; bx < Math.min(15, x + bw); bx++) {
              for (let by = rowY + topGap; by < rowY + 5; by++) {
                px(bx, by, (by === rowY + 2 && bw >= 2) ? trim : col);
              }
            }
            x += bw;
            if (x < 15 && bi % 3 === 0) x += 1;
          }
        }
      });
    case 'enchant_top':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#1a132c', '#251b3e', '#140e24', '#312352'], 142);
        // 经典绯红附魔台绒布 + 璀璨青钻四角嵌饰
        for (let y = 2; y <= 13; y++) for (let x = 2; x <= 13; x++) {
          const edge = x === 2 || x === 13 || y === 2 || y === 13;
          px(x, y, edge ? '#7f1628' : ((x + y) % 3 === 0 ? '#c4243e' : '#a81c34'));
        }
        for (let i = 4; i <= 11; i++) { px(i, 4, '#ffd25a'); px(i, 11, '#ffd25a'); px(4, i, '#ffd25a'); px(11, i, '#ffd25a'); }
        for (const [cx, cy] of [[1, 1], [14, 1], [1, 14], [14, 14], [2, 2], [13, 2], [2, 13], [13, 13]]) {
          px(cx, cy, (cx === 1 || cx === 14) ? '#66f0ff' : '#38bdf8');
        }
      });
    case 'enchant_side':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#1a132c', '#251b3e', '#140e24', '#312352'], 143);
        for (let x = 0; x < N; x++) {
          px(x, 0, '#b82038'); px(x, 1, '#94182c');
          if (x % 3 !== 0) px(x, 2, '#701222');
        }
        for (const cx of [2, 3, 12, 13]) {
          px(cx, 3, '#66f0ff'); px(cx, 4, '#38bdf8');
        }
        for (let x = 5; x <= 10; x++) { px(x, 10, '#6a49b0'); }
      });
    case 'nether_star_core':
      return makeCanvasTex(name, (px, _, N) => {
        noiseFill(px, N, ['#192544', '#22325c', '#141d38'], 144);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5);
          const m = dx + dy;
          if (m < 3.2) px(x, y, '#ffffff');
          else if (m < 5.4) px(x, y, '#fff1b8');
          else if (m < 7.6) px(x, y, '#66e0ff');
          else if (x === 0 || x === 15 || y === 0 || y === 15) px(x, y, '#ffd25a');
        }
      }, { bevel: false });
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

export function mcBumpMap(name) {
  mcTexture(name);
  return _bumpCache.get(name) || null;
}

const BUMP_KINDS = new Set([
  'cobble', 'stone_brick', 'deepslate_brick', 'terracotta_roof', 'nether_brick',
  'oak_log_side', 'oak_planks', 'spruce_planks', 'gold_block', 'starlight_ore', 'obsidian',
  'bookshelf_side', 'enchant_top', 'enchant_side',
]);

/**
 * 真实 PBR 受光 16×16 MC 方块材质（支持 IBL 环境高光反射 + 程序化微凹凸法线细节！）
 */
export function mcBlockMaterial(kind, { emissiveIntensity = 0, roughness = 0.84, metalness = 0.05, transparent = false, opacity = 1, bumpScale = null } = {}) {
  const key = `${kind}:${emissiveIntensity}:${roughness}:${metalness}:${transparent}:${opacity}:${bumpScale}`;
  if (_matCache.has(key)) return _matCache.get(key);

  const single = (texName, extra = {}) => {
    const tex = mcTexture(texName);
    const emI = extra.emissiveIntensity !== undefined ? extra.emissiveIntensity : emissiveIntensity;
    const useBump = bumpScale !== null ? bumpScale : (BUMP_KINDS.has(texName) ? 0.045 : 0.018);
    const params = {
      map: tex,
      roughness,
      metalness,
      transparent,
      opacity,
      envMapIntensity: metalness > 0.2 ? 1.35 : 0.65,
      ...extra,
    };
    if (useBump > 0 && !transparent) {
      const bm = mcBumpMap(texName);
      if (bm) {
        params.bumpMap = bm;
        params.bumpScale = useBump;
      }
    }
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
    mat = [side, side, single('stone_brick'), single('cobble'), single('furnace_front', { emissiveIntensity: 0.65 }), side];
  } else if (kind === 'bookshelf') {
    const side = single('bookshelf_side');
    const planks = single('oak_planks');
    mat = [side, side, planks, planks, side, side];
  } else if (kind === 'enchant_table') {
    const side = single('enchant_side');
    mat = [side, side, single('enchant_top'), single('obsidian'), side, side];
  } else {
    mat = single(kind);
  }
  _matCache.set(key, mat);
  return mat;
}
