// 渲染若干静帧并拼成 contact sheet，用来检查构图。
// 用法：node scripts/stills.mjs <名字> <帧号,帧号,...> [列数] [缩放宽度]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { openFilm, b64ToBuf, OUT, FFMPEG } from './lib.mjs';

const name = process.argv[2] || 'sheet';
const frames = (process.argv[3] || '0,300,600,900').split(',').map(Number);
const cols = +(process.argv[4] || 3);
const tw = +(process.argv[5] || 640);

const { browser, page, logs } = await openFilm();
const dir = path.join(OUT, 'stills', name);
fs.mkdirSync(dir, { recursive: true });
let ms = 0, n = 0;
for (const f of frames) {
  ms = await page.evaluate((i) => window.film.renderFrame(i), f);
  const buf = b64ToBuf(await page.evaluate(() => window.film.capture('image/png')));
  fs.writeFileSync(path.join(dir, `n${String(n++).padStart(4, '0')}.png`), buf);
  console.log(`frame ${f} t=${(f / 60).toFixed(2)}s beat=${(f / 60 / (60 / 128)).toFixed(2)} render=${ms.toFixed(0)}ms`);
}
if (logs.length) console.log(logs.slice(0, 30).join('\n'));
await browser.close();

const rows = Math.ceil(frames.length / cols);
const args = ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', '1', '-i', path.join(dir, 'n%04d.png'),
  '-vf', `scale=${tw}:-1,tile=${cols}x${rows}:padding=6:margin=6:color=0x202020`, '-frames:v', '1', '-q:v', '3', path.join(OUT, 'stills', `${name}.jpg`)];
const r = spawnSync(FFMPEG, args, { encoding: 'utf8' });
if (r.status !== 0) console.error(r.stderr);
console.log('sheet →', path.join(OUT, 'stills', `${name}.jpg`));
