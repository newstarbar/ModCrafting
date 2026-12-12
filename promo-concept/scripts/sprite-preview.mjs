// 把 16×16 字符画渲染成放大的预览图：node scripts/sprite-preview.mjs <名字> <模块导出名>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { OUT } from './lib.mjs';
const require = createRequire(import.meta.url);
// sharp 不在本工程的依赖里：优先用工程内的，找不到就用 ffmpeg 栅格化 SVG
let sharp = null;
try { sharp = require('sharp'); } catch { /* 见下方 fallback */ }
const vox = await import('../src/vox.js');
const name = process.argv[2] || 'PICKAXE', palName = process.argv[3] || 'PICK_PAL';
const rows = vox[name], pal = vox[palName], S = 28;
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${16 * S}" height="${16 * S}"><rect width="100%" height="100%" fill="#141a30"/>`;
rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) svg += `<rect x="${x * S}" y="${y * S}" width="${S}" height="${S}" fill="${pal[ch]}"/>`; }));
svg += '</svg>';
const out = path.join(OUT, 'stills', `sprite-${name}.png`);
fs.mkdirSync(path.dirname(out), { recursive: true });
if (sharp) await sharp(Buffer.from(svg)).png().toFile(out);
else {
  const { spawnSync } = await import('node:child_process');
  const { FFMPEG } = await import('./lib.mjs');
  const tmp = out.replace(/\.png$/, '.svg');
  fs.writeFileSync(tmp, svg);
  const r = spawnSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-i', tmp, '-frames:v', '1', out], { encoding: 'utf8' });
  fs.rmSync(tmp, { force: true });
  if (r.status !== 0) throw new Error(r.stderr || 'SVG 栅格化失败');
}
console.log(rows.join('\n')); console.log('→', out);
