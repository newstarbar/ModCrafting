// 入口：注册字体与官方 Logo 资源、组装镜头、暴露 window.film = { ready, renderFrame(i), capture() }。

import { Engine, W, H } from './engine.js';
import { buildShots } from './shots/index.js';
import { setLogoImage } from './vox.js';
import logoUrl from '../../promo-video/public/modcrafting.png';

import f0 from '@fontsource/zcool-qingke-huangyou/files/zcool-qingke-huangyou-chinese-simplified-400-normal.woff';
import f1 from '@fontsource/zcool-qingke-huangyou/files/zcool-qingke-huangyou-latin-400-normal.woff';
import f2 from '@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-400-normal.woff';
import f3 from '@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-500-normal.woff';
import f4 from '@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-700-normal.woff';
import f5 from '@fontsource/noto-sans-sc/files/noto-sans-sc-chinese-simplified-900-normal.woff';
import f6 from '@fontsource/noto-sans-sc/files/noto-sans-sc-latin-400-normal.woff';
import f7 from '@fontsource/noto-sans-sc/files/noto-sans-sc-latin-700-normal.woff';
import f8 from '@fontsource/noto-sans-sc/files/noto-sans-sc-latin-900-normal.woff';
import f9 from '@fontsource/unbounded/files/unbounded-latin-500-normal.woff';
import f10 from '@fontsource/unbounded/files/unbounded-latin-700-normal.woff';
import f11 from '@fontsource/unbounded/files/unbounded-latin-900-normal.woff';
import f12 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff';
import f13 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff';
import f14 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff';
import f15 from '@fontsource/silkscreen/files/silkscreen-latin-400-normal.woff';
import f16 from '@fontsource/silkscreen/files/silkscreen-latin-700-normal.woff';

const FONTS = [
  ['MCDisplay', f0, { weight: '400' }],
  ['MCDisplay', f1, { weight: '400' }],
  ['MCSans', f2, { weight: '400' }],
  ['MCSans', f3, { weight: '500' }],
  ['MCSans', f4, { weight: '700' }],
  ['MCSans', f5, { weight: '900' }],
  ['MCSans', f6, { weight: '400' }],
  ['MCSans', f7, { weight: '700' }],
  ['MCSans', f8, { weight: '900' }],
  ['MCWide', f9, { weight: '500' }],
  ['MCWide', f10, { weight: '700' }],
  ['MCWide', f11, { weight: '900' }],
  ['MCMono', f12, { weight: '400' }],
  ['MCMono', f13, { weight: '500' }],
  ['MCMono', f14, { weight: '700' }],
  ['MCPixel', f15, { weight: '400' }],
  ['MCPixel', f16, { weight: '700' }],
];

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(new Error('logo image load failed: ' + err));
    img.src = src;
  });
}

async function loadFonts() {
  const jobs = FONTS.map(async ([family, path, desc]) => {
    try {
      const face = new FontFace(family, `url(${path})`, desc);
      await face.load();
      document.fonts.add(face);
    } catch (e) { console.warn('font fail', family, path, e.message); }
  });
  await Promise.all(jobs);
  await document.fonts.ready;
  // 预热：让所有字形真正栅格化一次，避免首帧回退字体
  const c = document.createElement('canvas').getContext('2d');
  for (const [family, , desc] of FONTS) { c.font = `${desc.weight} 40px ${family}`; c.fillText('ModCrafting 一句话造一个世界 0123', 0, 0); }
}

async function boot() {
  const status = document.getElementById('status');
  try {
    const [, logoImg] = await Promise.all([loadFonts(), loadImage(logoUrl)]);
    setLogoImage(logoImg);
    const glCanvas = document.getElementById('gl');
    const ovCanvas = document.getElementById('ov');
    const shots = buildShots();
    const engine = new Engine(glCanvas, ovCanvas, shots);
    await engine.init();
    window.film = {
      ready: true,
      engine,
      renderFrame: (i) => engine.renderFrame(i),
      capture: (type, q) => engine.capture(type, q),
      W, H,
    };
    if (status) status.remove();
  } catch (e) {
    console.error('BOOT ERROR', e && e.stack || e);
    window.film = { ready: false, error: String(e && e.stack || e) };
    if (status) status.textContent = 'ERR: ' + e.message;
  }
}
boot();
