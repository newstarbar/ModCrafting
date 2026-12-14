// 公共：打包 + 启动无头 Chromium（Windows 独显 D3D11 / Linux SwiftShader）+ 定位 ffmpeg。
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OUT = path.join(ROOT, 'out');
import { spawnSync } from 'node:child_process';

/** ffmpeg：环境变量 FFMPEG > PATH 里的 ffmpeg > imageio-ffmpeg 自带的（通过 python 定位） */
function findFfmpeg() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  if (spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0) return 'ffmpeg';
  // 路径用 JSON（ASCII 转义）输出：直接 print 时，Windows 控制台编码会让中文路径在 Node 里变成乱码
  const py = spawnSync('python', ['-c', "import json, imageio_ffmpeg; print(json.dumps({'p': imageio_ffmpeg.get_ffmpeg_exe()}))"], { encoding: 'utf8' });
  try {
    const p = JSON.parse((py.stdout || '').trim()).p;
    if (py.status === 0 && p && fs.existsSync(p)) return p;
  } catch { /* 落到下面的报错 */ }
  throw new Error('找不到 ffmpeg：请设置环境变量 FFMPEG，或把 ffmpeg 加进 PATH');
}
export const FFMPEG = findFfmpeg();

/** Chromium：环境变量 CHROME > Playwright 缓存里的 chromium > 系统 Chrome */
function findChrome() {
  const candidates = [process.env.CHROME];
  const cache = process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'ms-playwright');
  if (cache && fs.existsSync(cache)) {
    for (const d of fs.readdirSync(cache).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse()) candidates.push(path.join(cache, d, 'chrome-win64', 'chrome.exe'));
  }
  candidates.push('C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/chromium', '/usr/bin/google-chrome');
  const hit = candidates.find((c) => c && fs.existsSync(c));
  if (!hit) throw new Error('找不到 Chromium：请设置环境变量 CHROME');
  return hit;
}
const CHROME = findChrome();

const require = createRequire(path.join(ROOT, 'package.json'));
const { chromium } = require('playwright-core');

export async function bundle() {
  fs.mkdirSync(OUT, { recursive: true });
  await build({
    entryPoints: [path.join(ROOT, 'src/main.js')],
    bundle: true, format: 'iife', outfile: path.join(OUT, 'bundle.js'),
    loader: { '.woff': 'dataurl', '.woff2': 'dataurl', '.png': 'dataurl', '.glsl': 'text' },
    target: 'chrome130', logLevel: 'warning', legalComments: 'none',
    minify: false,
  });
  fs.copyFileSync(path.join(ROOT, 'src/index.html'), path.join(OUT, 'index.html'));
  return path.join(OUT, 'index.html');
}

export async function openFilm({ bundle: doBundle = true, query = "" } = {}) {
  const html = doBundle ? await bundle() : path.join(OUT, 'index.html');
  const glArgs = process.platform === 'win32'
    ? ['--use-angle=d3d11', '--enable-gpu']
    : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
  const browser = await chromium.launch({
    executablePath: CHROME, headless: true,
    args: ['--no-sandbox', ...glArgs, '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required', '--force-color-profile=srgb', '--hide-scrollbars'],
  });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  const logs = [];
  page.on('console', (m) => { const s = m.text(); if (!/Download the React|GPU stall|GL Driver Message|X3595|gradient instruction/.test(s)) logs.push(`[${m.type()}] ${s}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  await page.goto(pathToFileURL(html).href + (query ? `?${query}` : ""), { waitUntil: 'load', timeout: 600000 });
  await page.waitForFunction(() => window.film && (window.film.ready || window.film.error), null, { timeout: 900000, polling: 250 });
  const err = await page.evaluate(() => window.film.error || null);
  if (err) { console.error(logs.join('\n')); await browser.close(); throw new Error('film boot failed: ' + err); }
  return { browser, page, logs };
}

export function b64ToBuf(s) { return Buffer.from(s.slice(s.indexOf(',') + 1), 'base64'); }
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
