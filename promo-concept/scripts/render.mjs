// 并行渲染整片 v12：把 2760 帧（46s @ 60fps）切成 N 段，每段一个无头浏览器 + 一条 ffmpeg 编码管线，最后无损拼接并可选自动混音。
// 用法：node scripts/render.mjs [--workers 4] [--from 0] [--to 2760] [--step 2] [--max-mb 2] [--fmt jpeg] [--crf 15] [--preset fast] [--out out/v12_video.mp4] [--audio out/audio_v12_torque.wav]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { bundle, openFilm, b64ToBuf, OUT, FFMPEG, ROOT } from './lib.mjs';

const SELF = fileURLToPath(import.meta.url);
const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const WORKERS = +arg('workers', 4);
const FROM = +arg('from', 0), TO = +arg('to', 2760);
const STEP = +arg('step', 2);
const MAX_MB = +arg('max-mb', 2);
const FMT = arg('fmt', 'jpeg');
const CRF = arg('crf', '15'), PRESET = arg('preset', 'fast');
const OUTFILE = path.resolve(ROOT, arg('out', 'out/v12_video.mp4'));
const AUDIO = arg('audio', '');
const FPS = Math.round(60 / STEP);

if (process.argv.includes('--worker')) {
  const a = +arg('a'), b = +arg('b'), seg = arg('seg');
  const { browser, page, logs } = await openFilm({ bundle: false, query: MAX_MB > 0 ? `maxMb=${MAX_MB}` : '' });
  const inCodec = FMT === 'jpeg' ? 'mjpeg' : 'png';
  const mime = FMT === 'jpeg' ? 'image/jpeg' : 'image/png';
  const ff = spawn(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', inCodec, '-i', '-',
    '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
    '-c:v', 'libx264', '-preset', PRESET, '-crf', CRF, '-g', String(FPS), '-bf', '2',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-video_track_timescale', '15360', seg], { stdio: ['pipe', 'inherit', 'inherit'] });
  const ffDone = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exit ${c}`)))));
  const t0 = Date.now();
  let count = 0;
  const totalCount = Math.ceil((b - a) / STEP);
  for (let i = a; i < b; i += STEP) {
    await page.evaluate((k) => window.film.renderFrame(k), i);
    const buf = b64ToBuf(await page.evaluate((m) => window.film.capture(m, 0.96), mime));
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    count++;
    if (count % 60 === 0 || i + STEP >= b) {
      const el = (Date.now() - t0) / 1000;
      fs.writeFileSync(`${seg}.progress`, `${count}/${totalCount} ${(el / count * 1000).toFixed(0)}ms/frame\n`);
    }
  }
  ff.stdin.end();
  await ffDone;
  await browser.close();
  const errs = logs.filter((l) => /error|pageerror/i.test(l));
  if (errs.length) fs.writeFileSync(`${seg}.log`, errs.join('\n'));
  fs.writeFileSync(`${seg}.done`, 'ok\n');
  process.exit(0);
}

// ───────── 主进程 ─────────
fs.mkdirSync(path.dirname(OUTFILE), { recursive: true });
await bundle();
const frames = [];
for (let i = FROM; i < TO; i += STEP) frames.push(i);
const per = Math.ceil(frames.length / WORKERS);
const segDir = path.join(OUT, 'segments');
fs.rmSync(segDir, { recursive: true, force: true });
fs.mkdirSync(segDir, { recursive: true });
const jobs = [];
for (let w = 0; w < WORKERS; w++) {
  const startIdx = w * per;
  if (startIdx >= frames.length) break;
  const endIdx = Math.min(frames.length, startIdx + per);
  const a = frames[startIdx];
  const b = endIdx < frames.length ? frames[endIdx] : TO;
  const seg = path.join(segDir, `seg${String(w).padStart(2, '0')}.mp4`);
  const args = [SELF, '--worker', '--a', a, '--b', b, '--step', STEP, '--max-mb', MAX_MB, '--fmt', FMT, '--seg', seg, '--crf', CRF, '--preset', PRESET];
  const child = spawn(process.execPath, args, { stdio: 'inherit' });
  jobs.push({ a, b, seg, child });
}
const t0 = Date.now();
const failed = [];
await Promise.all(jobs.map((j) => new Promise((res) => j.child.on('close', (c) => { if (c !== 0) failed.push(`${j.seg} exit ${c}`); res(); }))));
if (failed.length) { console.error('渲染失败：\n' + failed.join('\n')); process.exit(1); }

const list = path.join(segDir, 'list.txt');
fs.writeFileSync(list, jobs.map((j) => `file '${j.seg.replace(/\\/g, '/')}'`).join('\n') + '\n');
const videoOnly = AUDIO ? path.join(segDir, 'video_only.mp4') : OUTFILE;
const r = spawnSync(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', videoOnly], { encoding: 'utf8' });
if (r.status !== 0) { console.error(r.stderr); process.exit(1); }

if (AUDIO) {
  const audioPath = path.resolve(ROOT, AUDIO);
  const mux = spawnSync(FFMPEG, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', videoOnly, '-i', audioPath,
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', OUTFILE,
  ], { encoding: 'utf8' });
  if (mux.status !== 0) { console.error(mux.stderr); process.exit(1); }
}

console.log(`完成 ${frames.length} 帧 (${FPS}fps)，用时 ${((Date.now() - t0) / 1000).toFixed(0)}s → ${OUTFILE}`);
