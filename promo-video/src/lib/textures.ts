import * as THREE from 'three';
import { seeded } from './math';
import { STEVE_SKIN_RGBA_BASE64, STEVE_SKIN_SIZE } from './steveSkinData';
import {
  DRAGON_TEXTURE_INDICES_BASE64,
  DRAGON_TEXTURE_PALETTE,
  DRAGON_TEXTURE_SIZE,
} from './dragonTextureData';

type TextureOptions = {
  pixel?: boolean;
  repeat?: boolean;
  linear?: boolean;
  mipmap?: boolean;
};

const cache = new Map<string, THREE.Texture>();

function canvas2d(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas unavailable');
  return [canvas, context];
}

function finishTexture(
  key: string,
  canvas: HTMLCanvasElement,
  options: TextureOptions = {}
): THREE.Texture {
  const existing = cache.get(key);
  if (existing) return existing;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const pixel = options.pixel ?? true;
  const filter = pixel ? THREE.NearestFilter : THREE.LinearFilter;
  texture.magFilter = filter;
  texture.minFilter = options.mipmap
    ? THREE.LinearMipmapLinearFilter
    : options.linear
      ? THREE.LinearFilter
      : filter;
  texture.generateMipmaps = options.mipmap ?? false;
  if (options.repeat) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
  }
  texture.needsUpdate = true;
  cache.set(key, texture);
  return texture;
}

function makeTexture(
  key: string,
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D, width: number, height: number) => void,
  options: TextureOptions = {}
): THREE.Texture {
  const cached = cache.get(key);
  if (cached) return cached;
  const [canvas, context] = canvas2d(width, height);
  draw(context, width, height);
  return finishTexture(key, canvas, options);
}

function noisePixels(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  base: [number, number, number],
  variance: number,
  seed: number,
  alpha = 1
) {
  const random = seeded(seed);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const shift = (random() - 0.5) * variance;
      const r = Math.max(0, Math.min(255, Math.round(base[0] + shift)));
      const g = Math.max(0, Math.min(255, Math.round(base[1] + shift)));
      const b = Math.max(0, Math.min(255, Math.round(base[2] + shift)));
      context.fillStyle = `rgba(${r},${g},${b},${alpha})`;
      context.fillRect(x, y, 1, 1);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Steve                                                               */
/* ------------------------------------------------------------------ */

export type FaceExpression = 'neutral' | 'worried' | 'shocked' | 'determined' | 'blink';

const FACE_EXPRESSIONS: FaceExpression[] = ['neutral', 'worried', 'shocked', 'determined', 'blink'];

let steveSkinCanvasCache: HTMLCanvasElement | null = null;

const steveSkinCanvas = (): HTMLCanvasElement => {
  if (steveSkinCanvasCache) return steveSkinCanvasCache;
  const binary = atob(STEVE_SKIN_RGBA_BASE64);
  const bytes = new Uint8ClampedArray(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const [canvas, context] = canvas2d(STEVE_SKIN_SIZE, STEVE_SKIN_SIZE);
  context.putImageData(new ImageData(bytes, STEVE_SKIN_SIZE, STEVE_SKIN_SIZE), 0, 0);
  steveSkinCanvasCache = canvas;
  return canvas;
};

export const steveSkinTexture = (): THREE.Texture =>
  makeTexture('steve-skin', STEVE_SKIN_SIZE, STEVE_SKIN_SIZE, (ctx) => {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(steveSkinCanvas(), 0, 0);
  });

/**
 * Faces live on the skin's own 8x8 face grid: every stroke lands on a real
 * skin pixel, and the colors (eye white, pupil, mouth, hair) are sampled from
 * the skin itself so expressions never look like a decal on top of it.
 */
export const steveFaceTexture = (expression: FaceExpression): THREE.Texture =>
  makeTexture(`steve-face-${expression}`, 8, 8, (ctx) => {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(steveSkinCanvas(), 8, 8, 8, 8, 0, 0, 8, 8);
    if (expression === 'neutral') return;

    const image = ctx.getImageData(0, 0, 8, 8);
    const data = image.data;
    const get = (x: number, y: number): [number, number, number] => {
      const index = (y * 8 + x) * 4;
      return [data[index], data[index + 1], data[index + 2]];
    };
    const put = (x: number, y: number, color: [number, number, number]) => {
      const index = (y * 8 + x) * 4;
      data[index] = color[0];
      data[index + 1] = color[1];
      data[index + 2] = color[2];
      data[index + 3] = 255;
    };
    const luminance = (color: [number, number, number]) =>
      color[0] * 0.299 + color[1] * 0.587 + color[2] * 0.114;
    const saturation = (color: [number, number, number]) =>
      Math.max(...color) - Math.min(...color);

    // Palette: take the actual face pixels, with a small fallback scan.
    let white = get(1, 4);
    let pupil = get(2, 4);
    if (luminance(white) < 190) {
      for (let x = 0; x < 8; x += 1) {
        const candidate = get(x, 4);
        if (luminance(candidate) > luminance(white)) white = candidate;
      }
    }
    if (saturation(pupil) < 24) {
      for (let x = 0; x < 8; x += 1) {
        const candidate = get(x, 4);
        if (saturation(candidate) > saturation(pupil)) pupil = candidate;
      }
    }
    let mouth = get(2, 6);
    for (const x of [3, 4, 5]) {
      const candidate = get(x, 6);
      if (luminance(candidate) < luminance(mouth)) mouth = candidate;
    }
    let ink = get(0, 0);
    for (let y = 0; y < 2; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const candidate = get(x, y);
        if (luminance(candidate) < luminance(ink)) ink = candidate;
      }
    }

    if (expression === 'blink') {
      // Pixel-closed eyes keep the lid line on the original eye row.
      put(1, 4, ink);
      put(2, 4, ink);
      put(5, 4, ink);
      put(6, 4, ink);
    } else if (expression === 'worried') {
      // Inner brow tips raised, frown corners dropped under the mouth.
      put(1, 3, ink);
      put(2, 2, ink);
      put(5, 2, ink);
      put(6, 3, ink);
      put(2, 6, get(2, 5));
      put(5, 6, get(5, 5));
      put(2, 7, mouth);
      put(5, 7, mouth);
    } else if (expression === 'determined') {
      // Brows angled in, small firm mouth.
      put(1, 2, ink);
      put(2, 3, ink);
      put(5, 3, ink);
      put(6, 2, ink);
      put(2, 6, get(2, 5));
      put(5, 6, get(5, 5));
    } else if (expression === 'shocked') {
      // Wide eyes one pixel taller, pupils bottom-inner, small dark O.
      put(1, 3, white);
      put(2, 3, white);
      put(1, 4, white);
      put(2, 4, white);
      put(2, 4, pupil);
      put(5, 3, white);
      put(6, 3, white);
      put(5, 4, white);
      put(6, 4, white);
      put(5, 4, pupil);
      put(2, 6, get(2, 5));
      put(5, 6, get(5, 5));
      put(3, 6, ink);
      put(4, 6, ink);
      put(3, 7, ink);
      put(4, 7, ink);
    }

    ctx.putImageData(image, 0, 0);
  });

export const steveHeadSideTexture = () =>
  makeTexture('steve-head-side', 16, 16, (ctx) => {
    const random = seeded(7);
    ctx.fillStyle = '#c98e5f';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#39281d';
    ctx.fillRect(0, 0, 16, 4);
    ctx.fillRect(10, 4, 6, 9);
    ctx.fillStyle = '#4b3524';
    ctx.fillRect(2, 1, 5, 1);
    ctx.fillRect(11, 5, 3, 1);
    for (let index = 0; index < 20; index += 1) {
      const x = Math.floor(random() * 10);
      const y = 6 + Math.floor(random() * 9);
      ctx.fillStyle = random() > 0.5 ? '#bd8255' : '#d49a6c';
      ctx.fillRect(x, y, 1, 1);
    }
  });

export const steveHeadBackTexture = () =>
  makeTexture('steve-head-back', 16, 16, (ctx) => {
    const random = seeded(11);
    ctx.fillStyle = '#39281d';
    ctx.fillRect(0, 0, 16, 16);
    for (let index = 0; index < 40; index += 1) {
      const x = Math.floor(random() * 16);
      const y = Math.floor(random() * 16);
      ctx.fillStyle = random() > 0.6 ? '#4b3524' : '#2f2118';
      ctx.fillRect(x, y, 1, 1);
    }
  });

export const steveHeadTopTexture = () =>
  makeTexture('steve-head-top', 16, 16, (ctx) => {
    const random = seeded(17);
    ctx.fillStyle = '#39281d';
    ctx.fillRect(0, 0, 16, 16);
    for (let index = 0; index < 60; index += 1) {
      const x = Math.floor(random() * 16);
      const y = Math.floor(random() * 16);
      ctx.fillStyle = random() > 0.5 ? '#4b3524' : '#2f2118';
      ctx.fillRect(x, y, 1, 1);
    }
  });

export const steveHeadBottomTexture = () =>
  makeTexture('steve-head-bottom', 16, 16, (ctx) => {
    ctx.fillStyle = '#a86f45';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#c98e5f';
    ctx.fillRect(2, 2, 12, 12);
  });

export const steveBodyTexture = () =>
  makeTexture('steve-body', 16, 16, (ctx) => {
    ctx.fillStyle = '#00a8a8';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#008d8d';
    for (let y = 2; y < 14; y += 3) ctx.fillRect(0, y, 16, 1);
    ctx.fillStyle = '#007474';
    ctx.fillRect(4, 0, 8, 3);
    ctx.fillStyle = '#00bcbc';
    ctx.fillRect(2, 5, 12, 1);
    ctx.fillRect(2, 9, 12, 1);
    // belt
    ctx.fillStyle = '#2a2a78';
    ctx.fillRect(0, 14, 16, 2);
    ctx.fillStyle = '#4a4a4a';
    ctx.fillRect(7, 14, 2, 2);
  });

export const steveArmTexture = () =>
  makeTexture('steve-arm', 16, 16, (ctx) => {
    ctx.fillStyle = '#00a8a8';
    ctx.fillRect(0, 0, 16, 7);
    ctx.fillStyle = '#008d8d';
    ctx.fillRect(0, 6, 16, 1);
    ctx.fillStyle = '#c98e5f';
    ctx.fillRect(0, 7, 16, 9);
    ctx.fillStyle = '#bd8255';
    ctx.fillRect(0, 12, 16, 1);
    ctx.fillStyle = '#d49a6c';
    ctx.fillRect(2, 9, 4, 1);
    ctx.fillRect(10, 8, 3, 1);
  });

export const steveLegTexture = () =>
  makeTexture('steve-leg', 16, 16, (ctx) => {
    ctx.fillStyle = '#3b3b9e';
    ctx.fillRect(0, 0, 16, 12);
    ctx.fillStyle = '#2f2f85';
    ctx.fillRect(0, 4, 16, 1);
    ctx.fillRect(0, 9, 16, 1);
    ctx.fillStyle = '#4a4a4a';
    ctx.fillRect(0, 12, 16, 4);
    ctx.fillStyle = '#5a5a5a';
    ctx.fillRect(2, 13, 12, 1);
  });

/* ------------------------------------------------------------------ */
/* Dragon                                                              */
/* ------------------------------------------------------------------ */

/**
 * Better-Ender-Dragon palette: near-black chitin, magenta scale chips that
 * burn like embers, and hard pixel edges that stay crisp on the rig.
 */
const DRAGON_SCALE_SIZE = 512;
const SCALE_CELL_W = 20;
const SCALE_CELL_H = 12;
const SCALE_ROWS = [4, 8, 12, 14, 14, 12, 8, 4];

type DragonScaleCell = { x: number; y: number; kind: 0 | 1 | 2 };

const DRAGON_SCALE_CELLS: DragonScaleCell[] = (() => {
  const random = seeded(380690);
  const cells: DragonScaleCell[] = [];
  const rowCount = DRAGON_SCALE_SIZE / SCALE_CELL_H + 2;
  const colCount = DRAGON_SCALE_SIZE / SCALE_CELL_W + 2;
  for (let row = -1; row < rowCount; row += 1) {
    for (let col = -1; col < colCount; col += 1) {
      const x =
        col * SCALE_CELL_W +
        (Math.abs(row) % 2 === 0 ? 0 : SCALE_CELL_W / 2) +
        Math.round((random() - 0.5) * 6);
      const y = row * SCALE_CELL_H + Math.round((random() - 0.5) * 10);
      const roll = random();
      cells.push({ x, y, kind: roll < 0.22 ? 2 : roll < 0.62 ? 1 : 0 });
    }
  }
  return cells;
})();

const SCALE_ALBEDO: Record<0 | 1 | 2, string[]> = {
  2: ['#4f0a5e', '#a116b8', '#d414e8', '#ff43e6', '#ff43e6', '#d414e8', '#a116b8', '#2a0633'],
  1: ['#1f0a2b', '#2a0b3a', '#3d1450', '#5c1168', '#6b1879', '#4a0d57', '#2a0b3a', '#120318'],
  0: ['#0c0614', '#120718', '#180b22', '#1f0e2b', '#1f0e2b', '#180b22', '#120718', '#050208'],
};

const SCALE_EMISSIVE: Record<0 | 1 | 2, string[]> = {
  2: ['#5c0b6b', '#a116b8', '#ff2bd6', '#ff5ce8', '#ff8af0', '#ff5ce8', '#d414e8', '#5c0b6b'],
  1: ['#120318', '#2a0633', '#4a0d57', '#6b1879', '#7a1f8a', '#5c1168', '#2a0633', '#120318'],
  0: ['#000000', '#000000', '#000000', '#000000', '#000000', '#000000', '#000000', '#000000'],
};

const drawScaleChip = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  kind: 0 | 1 | 2,
  emissive: boolean
) => {
  const palette = emissive ? SCALE_EMISSIVE[kind] : SCALE_ALBEDO[kind];
  for (let row = 0; row < SCALE_ROWS.length; row += 1) {
    const width = SCALE_ROWS[row];
    const offset = (SCALE_CELL_W - width) / 2;
    ctx.fillStyle = palette[row];
    ctx.fillRect(x + offset, y + row, width, 1);
  }
  if (kind === 2) {
    ctx.fillStyle = emissive ? '#ffe1fb' : '#ffb8f2';
    ctx.fillRect(x + 7, y + 3, 2, 1);
    ctx.fillRect(x + 7, y + 5, 1, 1);
  }
};

const drawPixelCrack = (
  ctx: CanvasRenderingContext2D,
  random: () => number,
  size: number,
  color: string,
  steps: number
) => {
  let x = Math.floor(random() * size);
  let y = Math.floor(random() * size);
  ctx.fillStyle = color;
  for (let step = 0; step < steps; step += 1) {
    const run = 1 + Math.floor(random() * 3);
    ctx.fillRect(x, y, run, 1);
    x = (x + run) % size;
    if (random() > 0.42) y = (y + (random() > 0.5 ? 1 : size - 1)) % size;
  }
};

const WING_TEXTURE_SIZE = 256;

const wingRootTipPoints = () => {
  const size = WING_TEXTURE_SIZE;
  return {
    root: [14, size - 20] as [number, number],
    tips: [
      [size - 6, 20],
      [size - 24, 88],
      [size - 58, 146],
      [size - 110, 194],
      [size - 162, 222],
    ] as [number, number][],
  };
};

const paintPixelCurve = (
  ctx: CanvasRenderingContext2D,
  from: [number, number],
  control: [number, number],
  to: [number, number],
  color: string,
  thickness: number
) => {
  ctx.fillStyle = color;
  for (let step = 0; step <= 120; step += 1) {
    const t = step / 120;
    const x = Math.round(
      (1 - t) * (1 - t) * from[0] + 2 * (1 - t) * t * control[0] + t * t * to[0]
    );
    const y = Math.round(
      (1 - t) * (1 - t) * from[1] + 2 * (1 - t) * t * control[1] + t * t * to[1]
    );
    ctx.fillRect(x - (thickness >> 1), y - (thickness >> 1), thickness, thickness);
  }
};

export const dragonScaleTexture = () =>
  makeTexture(
    'dragon-scale',
    DRAGON_SCALE_SIZE,
    DRAGON_SCALE_SIZE,
    (ctx) => {
      ctx.fillStyle = '#07020c';
      ctx.fillRect(0, 0, DRAGON_SCALE_SIZE, DRAGON_SCALE_SIZE);
      const random = seeded(151022);
      for (let index = 0; index < 9000; index += 1) {
        const x = Math.floor(random() * DRAGON_SCALE_SIZE);
        const y = Math.floor(random() * DRAGON_SCALE_SIZE);
        ctx.fillStyle = random() > 0.5 ? '#0d0517' : '#030106';
        ctx.fillRect(x, y, random() > 0.86 ? 2 : 1, 1);
      }
      DRAGON_SCALE_CELLS.forEach((cell) =>
        drawScaleChip(ctx, cell.x, cell.y, cell.kind, false)
      );
      for (let index = 0; index < 36; index += 1) {
        drawPixelCrack(
          ctx,
          random,
          DRAGON_SCALE_SIZE,
          'rgba(255, 70, 230, 0.5)',
          5 + Math.floor(random() * 8)
        );
      }
    },
    { pixel: true }
  );

/**
 * One large glowing scale, tiled whole over each small scale plate so the
 * little ellipsoids read as hot chips instead of black pebbles.
 */
export const dragonScaleChipTexture = () =>
  makeTexture(
    'dragon-scale-chip',
    32,
    32,
    (ctx) => {
      ctx.fillStyle = '#0a0310';
      ctx.fillRect(0, 0, 32, 32);
      const widths = [6, 10, 14, 18, 20, 20, 18, 14, 10, 6];
      widths.forEach((width, row) => {
        ctx.fillStyle =
          row < 2 || row > 7
            ? '#5c0b6b'
            : row < 4
              ? '#d414e8'
              : '#ff2bd6';
        ctx.fillRect((32 - width) / 2, 1 + row * 3, width, 3);
      });
      ctx.fillStyle = '#ffd6fa';
      ctx.fillRect(14, 7, 4, 3);
      ctx.fillRect(13, 13, 6, 2);
    },
    { pixel: true }
  );

/** Black map with magenta scale chips; drives the body's emissive detail. */
export const dragonScaleEmissiveTexture = () =>
  makeTexture(
    'dragon-scale-emissive',
    DRAGON_SCALE_SIZE,
    DRAGON_SCALE_SIZE,
    (ctx) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, DRAGON_SCALE_SIZE, DRAGON_SCALE_SIZE);
      const random = seeded(314159);
      DRAGON_SCALE_CELLS.forEach((cell) =>
        drawScaleChip(ctx, cell.x, cell.y, cell.kind, true)
      );
      for (let index = 0; index < 30; index += 1) {
        drawPixelCrack(
          ctx,
          random,
          DRAGON_SCALE_SIZE,
          'rgba(255, 60, 220, 0.75)',
          5 + Math.floor(random() * 9)
        );
      }
      for (let index = 0; index < 260; index += 1) {
        ctx.fillStyle = random() > 0.5 ? '#ff8af0' : '#ffd6fa';
        ctx.fillRect(
          Math.floor(random() * DRAGON_SCALE_SIZE),
          Math.floor(random() * DRAGON_SCALE_SIZE),
          1,
          1
        );
      }
    },
    { pixel: true }
  );

/**
 * Both belly maps are painted from the same seeded layout so the albedo and
 * the emissive cracks line up exactly.
 */
const paintBelly = (ctx: CanvasRenderingContext2D, emissive: boolean) => {
  const random = seeded(772);
  ctx.fillStyle = emissive ? '#000000' : '#08030c';
  ctx.fillRect(0, 0, 64, 64);
  if (!emissive) {
    for (let y = 0; y < 64; y += 8) {
      ctx.fillStyle = '#1b0c26';
      ctx.fillRect(0, y, 64, 2);
      ctx.fillStyle = '#020105';
      ctx.fillRect(0, y + 6, 64, 2);
    }
  }
  for (let index = 0; index < 28; index += 1) {
    const x = Math.floor(random() * 64);
    const y = Math.floor(random() * 64);
    const tone = random();
    ctx.fillStyle = emissive ? '#141014' : tone > 0.5 ? '#2a0f3d' : '#000000';
    ctx.fillRect(x, y, 1, 1);
  }
  for (let index = 0; index < 18; index += 1) {
    const x = Math.floor(random() * 64);
    const y = Math.floor(random() * 64);
    const height = 2 + Math.floor(random() * 3);
    const width = random() > 0.62 ? 2 : 1;
    const hot = random() > 0.5;
    ctx.fillStyle = emissive
      ? hot
        ? '#ff8af0'
        : '#ff2bd6'
      : hot
        ? '#ff2bd6'
        : '#8a129e';
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = emissive ? '#5c1168' : '#3d0946';
    ctx.fillRect(x + width, y + 1, 1, Math.max(1, height - 1));
  }
};

/** Horizontal belly scutes with hot vents between the plates. */
export const dragonBellyTexture = () =>
  makeTexture('dragon-belly', 64, 64, (ctx) => paintBelly(ctx, false), {
    pixel: true,
  });

/** Only the belly vents and plate seams glow. */
export const dragonBellyEmissiveTexture = () =>
  makeTexture('dragon-belly-emissive', 64, 64, (ctx) => paintBelly(ctx, true), {
    pixel: true,
  });

/** Tattered black membrane, pixel-fire trailing edge and radiating veins. */
export const dragonWingTexture = () =>
  makeTexture(
    'dragon-wing',
    WING_TEXTURE_SIZE,
    WING_TEXTURE_SIZE,
    (ctx) => {
      const size = WING_TEXTURE_SIZE;
      const random = seeded(227755);
      ctx.fillStyle = '#050107';
      ctx.fillRect(0, 0, size, size);

      // Pink fire eats in from the wing tip and trailing edge.
      for (let y = 0; y < 208; y += 2) {
        for (let x = 88; x < size; x += 2) {
          const span = (x - 88) / (size - 88);
          const trail = 1 - y / 208;
          const heat = span * 0.85 + trail * 0.6;
          if (random() > heat * 0.36) continue;
          const roll = random();
          ctx.fillStyle =
            roll > 0.94
              ? '#ff8af0'
              : roll > 0.8
                ? '#d414e8'
                : roll > 0.55
                  ? '#8a129e'
                  : '#2a0b3a';
          ctx.fillRect(x, y, 2, 2);
        }
      }

      const { root, tips } = wingRootTipPoints();
      tips.forEach((tip, index) => {
        const control: [number, number] = [
          root[0] + (tip[0] - root[0]) * 0.45,
          root[1] + (tip[1] - root[1]) * 0.25 - 28,
        ];
        paintPixelCurve(ctx, root, control, tip, index < 2 ? '#3d0946' : '#24062e', 4);
        paintPixelCurve(
          ctx,
          root,
          control,
          tip,
          index === 0 ? '#ff43e6' : index < 3 ? '#b01cc6' : '#6b1879',
          2
        );
        for (let dot = 0; dot < 18; dot += 1) {
          const dx = Math.round((random() - 0.5) * (22 - index * 2));
          const dy = Math.round((random() - 0.5) * (18 - index));
          ctx.fillStyle = random() > 0.55 ? '#ff43e6' : '#8a129e';
          ctx.fillRect(tip[0] + dx, tip[1] + dy, random() > 0.75 ? 2 : 1, 1);
        }
        // Flames licking along the outer half of each finger.
        for (let step = 0; step < 26; step += 1) {
          const t = 0.6 + (step / 26) * 0.4;
          const bx = Math.round(
            (1 - t) * (1 - t) * root[0] + 2 * (1 - t) * t * control[0] + t * t * tip[0]
          );
          const by = Math.round(
            (1 - t) * (1 - t) * root[1] + 2 * (1 - t) * t * control[1] + t * t * tip[1]
          );
          const spread = 4 + Math.round((1 - t) * 12);
          for (let dot = 0; dot < 3; dot += 1) {
            if (random() > 0.55) continue;
            const px = bx + Math.round((random() - 0.5) * spread);
            const py = by + Math.round((random() - 0.5) * spread);
            const roll = random();
            ctx.fillStyle =
              roll > 0.72 ? '#ff8af0' : roll > 0.45 ? '#d414e8' : '#8a129e';
            ctx.fillRect(px, py, random() > 0.7 ? 2 : 1, 1);
          }
        }
      });

      // Burning border along the outer edges of the membrane.
      ctx.fillStyle = '#ff2bd6';
      ctx.fillRect(0, 0, size, 2);
      ctx.fillRect(size - 2, 0, 2, size);
      for (let x = 0; x < size; x += 2) {
        if (random() > 0.45) {
          ctx.fillStyle = random() > 0.5 ? '#8a129e' : '#3d0946';
          ctx.fillRect(x, 2 + Math.floor(random() * 4) * 2, 2, 2);
        }
      }
      for (let y = 0; y < size; y += 2) {
        if (random() > 0.45) {
          ctx.fillStyle = random() > 0.5 ? '#8a129e' : '#3d0946';
          ctx.fillRect(size - 4 - Math.floor(random() * 4) * 2, y, 2, 2);
        }
      }

      // Blocky shadow where the membrane meets the shoulder.
      for (let y = 168; y < size; y += 2) {
        for (let x = 0; x < 84; x += 2) {
          if (random() < 0.78) {
            ctx.fillStyle = random() > 0.55 ? '#050107' : '#0a0310';
            ctx.fillRect(x, y, 2, 2);
          }
        }
      }

      // Sparse ember chips across the whole membrane.
      for (let index = 0; index < 90; index += 1) {
        ctx.fillStyle =
          random() > 0.7 ? '#ff8af0' : random() > 0.4 ? '#b01cc6' : '#4b1160';
        ctx.fillRect(
          Math.floor(random() * size),
          Math.floor(random() * size),
          random() > 0.82 ? 2 : 1,
          1
        );
      }
    },
    { pixel: true }
  );

/** Emissive wing map: burning veins and a glowing outer border. */
export const dragonWingEmissiveTexture = () =>
  makeTexture(
    'dragon-wing-emissive',
    WING_TEXTURE_SIZE,
    WING_TEXTURE_SIZE,
    (ctx) => {
      const size = WING_TEXTURE_SIZE;
      const random = seeded(661299);
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, size, size);

      for (let y = 0; y < 208; y += 2) {
        for (let x = 88; x < size; x += 2) {
          const span = (x - 88) / (size - 88);
          const trail = 1 - y / 208;
          const heat = span * 0.85 + trail * 0.6;
          if (random() > heat * 0.36) continue;
          const roll = random();
          ctx.fillStyle =
            roll > 0.9 ? '#ffb8f2' : roll > 0.66 ? '#ff2bd6' : roll > 0.38 ? '#8a129e' : '#2a0b3a';
          ctx.fillRect(x, y, 2, 2);
        }
      }

      const { root, tips } = wingRootTipPoints();
      tips.forEach((tip, index) => {
        const control: [number, number] = [
          root[0] + (tip[0] - root[0]) * 0.45,
          root[1] + (tip[1] - root[1]) * 0.25 - 28,
        ];
        paintPixelCurve(ctx, root, control, tip, index < 2 ? '#ff8af0' : '#ff2bd6', 2);
        for (let dot = 0; dot < 14; dot += 1) {
          const dx = Math.round((random() - 0.5) * (20 - index * 2));
          const dy = Math.round((random() - 0.5) * (16 - index));
          ctx.fillStyle = random() > 0.5 ? '#ffb8f2' : '#ff2bd6';
          ctx.fillRect(tip[0] + dx, tip[1] + dy, random() > 0.8 ? 2 : 1, 1);
        }
        for (let step = 0; step < 26; step += 1) {
          const t = 0.6 + (step / 26) * 0.4;
          const bx = Math.round(
            (1 - t) * (1 - t) * root[0] + 2 * (1 - t) * t * control[0] + t * t * tip[0]
          );
          const by = Math.round(
            (1 - t) * (1 - t) * root[1] + 2 * (1 - t) * t * control[1] + t * t * tip[1]
          );
          const spread = 4 + Math.round((1 - t) * 12);
          for (let dot = 0; dot < 3; dot += 1) {
            if (random() > 0.55) continue;
            const px = bx + Math.round((random() - 0.5) * spread);
            const py = by + Math.round((random() - 0.5) * spread);
            ctx.fillStyle = random() > 0.5 ? '#ff8af0' : '#ff2bd6';
            ctx.fillRect(px, py, random() > 0.7 ? 2 : 1, 1);
          }
        }
      });

      ctx.fillStyle = '#ff2bd6';
      ctx.fillRect(0, 0, size, 2);
      ctx.fillRect(size - 2, 0, 2, size);
      for (let x = 0; x < size; x += 2) {
        if (random() > 0.5) {
          ctx.fillStyle = random() > 0.4 ? '#8a129e' : '#ff43e6';
          ctx.fillRect(x, 2 + Math.floor(random() * 5) * 2, 2, 2);
        }
      }
      for (let y = 0; y < size; y += 2) {
        if (random() > 0.5) {
          ctx.fillStyle = random() > 0.4 ? '#8a129e' : '#ff43e6';
          ctx.fillRect(size - 4 - Math.floor(random() * 5) * 2, y, 2, 2);
        }
      }

      for (let index = 0; index < 60; index += 1) {
        ctx.fillStyle = random() > 0.55 ? '#ff8af0' : '#ff2bd6';
        ctx.fillRect(
          Math.floor(random() * size),
          Math.floor(random() * size),
          random() > 0.85 ? 2 : 1,
          1
        );
      }
    },
    { pixel: true }
  );

/* ------------------------------------------------------------------ */
/* Vanilla dragon atlas                                                */
/* ------------------------------------------------------------------ */

/**
 * The vanilla 256x256 Ender Dragon sheet is embedded as palette indices so it
 * can be uploaded synchronously inside a Remotion frame. The base art keeps
 * the original black/grey chitin; a generated emissive layer adds the magenta
 * glow scales and cracks over every opaque texel.
 */
type DragonAtlas = { albedo: Uint8Array; emissive: Uint8Array };

let dragonAtlasData: DragonAtlas | null = null;

const atlasNoise = (x: number, y: number): number => {
  let hash = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
};

const decodeDragonIndices = (size: number): Uint8Array => {
  const binary = atob(DRAGON_TEXTURE_INDICES_BASE64);
  const indices = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    indices[index] = binary.charCodeAt(index);
  }
  if (indices.length !== size * size) {
    throw new Error(`dragon atlas has ${indices.length} texels, expected ${size * size}`);
  }
  return indices;
};

const buildDragonAtlas = (): DragonAtlas => {
  if (dragonAtlasData) return dragonAtlasData;
  const size = DRAGON_TEXTURE_SIZE;
  const indices = decodeDragonIndices(size);
  const source = new Uint8Array(size * size * 4);
  const alpha = new Uint8Array(size * size);
  const hot = new Uint8Array(size * size); // 0 none, 1 deep, 2 mid, 3 hot, 4 core
  const eyes = new Uint8Array(size * size);
  const rim = new Uint8Array(size * size);

  for (let index = 0; index < indices.length; index += 1) {
    const [r, g, b, a] = DRAGON_TEXTURE_PALETTE[indices[index]];
    source[index * 4] = r;
    source[index * 4 + 1] = g;
    source[index * 4 + 2] = b;
    source[index * 4 + 3] = a;
    alpha[index] = a;
  }

  const indexAt = (x: number, y: number) => y * size + x;

  const markHot = (x: number, y: number, tier: number) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const index = indexAt(x, y);
    if (alpha[index] === 0) return;
    if (hot[index] < tier) hot[index] = tier;
  };

  // Fine scale field: one atlas texel is one model pixel, so the same chips
  // read consistently across body, neck, tail, legs and wing sails. Short
  // horizontal/vertical strokes keep the surface reading as scales rather than
  // a grid of large blocks.
  for (let cellY = -2; cellY < size; cellY += 3) {
    for (let cellX = -2; cellX < size; cellX += 3) {
      if (atlasNoise(cellX + 17, cellY + 29) < 0.84) continue;
      const offsetX = Math.floor(atlasNoise(cellX + 3, cellY + 5) * 3);
      const offsetY = Math.floor(atlasNoise(cellX + 7, cellY + 11) * 3);
      const width = 1 + Math.floor(atlasNoise(cellX + 13, cellY + 17) * 3);
      const tierRoll = atlasNoise(cellX + 23, cellY + 31);
      const tier = tierRoll > 0.97 ? 3 : tierRoll > 0.75 ? 2 : 1;
      const horizontal = atlasNoise(cellX + 19, cellY + 23) > 0.42;
      const originX = cellX + offsetX;
      const originY = cellY + offsetY;
      if (horizontal) {
        for (let step = 0; step < width; step += 1) markHot(originX + step, originY, tier);
        if (tier >= 2) markHot(originX + 1, originY + 1, tier);
      } else {
        for (let step = 0; step < width; step += 1) markHot(originX, originY + step, tier);
        if (tier >= 2) markHot(originX + 1, originY + 1, tier);
      }
    }
  }

  // Sparse embers between the scales.
  for (let cellY = 0; cellY < size; cellY += 3) {
    for (let cellX = 0; cellX < size; cellX += 3) {
      const roll = atlasNoise(cellX + 53, cellY + 61);
      if (roll > 0.03) continue;
      markHot(cellX + Math.floor(roll * 3), cellY + (Math.floor(roll * 7) % 3), 1);
    }
  }

  // Stair-step cracks: the brighter veins between the scales.
  const directions = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  for (let crack = 0; crack < 3; crack += 1) {
    let x = Math.floor(atlasNoise(crack + 5, 71) * size);
    let y = Math.floor(atlasNoise(crack + 9, 173) * size);
    let direction = Math.floor(atlasNoise(crack + 13, 211) * 4);
    const length = 12 + Math.floor(atlasNoise(crack + 17, 251) * 16);
    for (let step = 0; step < length; step += 1) {
      const turn = atlasNoise(crack * 131 + step, 293);
      if (turn > 0.82) direction = (direction + 1) % 4;
      else if (turn < 0.18) direction = (direction + 3) % 4;
      x += directions[direction][0];
      y += directions[direction][1];
      markHot(x, y, 2);
      markHot(x + 1, y, 1);
    }
  }

  // The vanilla sheet already carries the dragon's eyes; keep them identifiable.
  for (let index = 0; index < indices.length; index += 1) {
    const r = source[index * 4];
    const g = source[index * 4 + 1];
    const b = source[index * 4 + 2];
    if (r > 120 && b > 120 && g + 60 < r && g + 60 < b) eyes[index] = 1;
  }

  // Hot rim only along the wing sails' cut-out silhouette. Applying this to
  // every atlas island would outline every cuboid and turn the dragon into a
  // neon wireframe.
  for (let y = 88; y < 200; y += 1) {
    for (let x = 0; x < 56; x += 1) {
      const index = indexAt(x, y);
      if (alpha[index] === 0) continue;
      for (const [dx, dy] of directions) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 88 || nx >= 56 || ny >= 200 || alpha[indexAt(nx, ny)] === 0) {
          rim[index] = 1;
          break;
        }
      }
    }
  }

  const scaleColors: [number, number, number][] = [
    [110, 14, 102],
    [214, 32, 182],
    [255, 72, 212],
    [255, 150, 235],
    [255, 210, 248],
  ];

  const albedo = new Uint8Array(size * size * 4);
  const emissive = new Uint8Array(size * size * 4);

  const sail = (x: number, y: number) => x >= 0 && x < 56 && y >= 88 && y < 200;

  for (let index = 0; index < indices.length; index += 1) {
    const a = alpha[index];
    if (a === 0) {
      albedo[index * 4 + 3] = 0;
      continue;
    }

    const x = index % size;
    const y = Math.floor(index / size);
    const tier = hot[index];
    // Keep the vanilla chitin readable; the glow scales are small accents, not a
    // neon skin. Chill the warm tan tones toward the End's violet-grey.
    let r = source[index * 4] * 0.72 + 2;
    let g = source[index * 4 + 1] * 0.8 + 2;
    let b = source[index * 4 + 2] * 0.9 + 6;

    if (tier > 0) {
      const color = scaleColors[tier - 1];
      const mix = tier >= 4 ? 0.45 : 0.28;
      r = r * (1 - mix) + color[0] * mix;
      g = g * (1 - mix) + color[1] * mix;
      b = b * (1 - mix) + color[2] * mix;
    } else if (sail(x, y)) {
      // Faint inner glow so the black membranes keep their silhouette against
      // the night sky while the scale chips do the heavy lifting.
      r = r * 0.82 + 22;
      g = g * 0.82 + 4;
      b = b * 0.82 + 24;
    }
    if (eyes[index]) {
      r = 255;
      g = 132;
      b = 246;
    }
    if (rim[index]) {
      r = 250;
      g = 78;
      b = 214;
    }

    albedo[index * 4] = r;
    albedo[index * 4 + 1] = g;
    albedo[index * 4 + 2] = b;
    albedo[index * 4 + 3] = 255;

    if (eyes[index]) {
      emissive[index * 4] = 255;
      emissive[index * 4 + 1] = 120;
      emissive[index * 4 + 2] = 244;
    } else if (rim[index]) {
      emissive[index * 4] = 235;
      emissive[index * 4 + 1] = 52;
      emissive[index * 4 + 2] = 196;
    } else if (tier > 0) {
      const color = scaleColors[tier - 1];
      emissive[index * 4] = color[0];
      emissive[index * 4 + 1] = color[1];
      emissive[index * 4 + 2] = color[2];
    } else if (sail(x, y)) {
      emissive[index * 4] = 40;
      emissive[index * 4 + 1] = 5;
      emissive[index * 4 + 2] = 36;
    }
    emissive[index * 4 + 3] = 255;
  }

  dragonAtlasData = { albedo, emissive };
  return dragonAtlasData;
};

const dragonAtlasTextureFor = (layer: 'albedo' | 'emissive'): THREE.Texture => {
  const key = `dragon-atlas-${layer}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const texture = new THREE.DataTexture(
    buildDragonAtlas()[layer],
    DRAGON_TEXTURE_SIZE,
    DRAGON_TEXTURE_SIZE,
    THREE.RGBAFormat
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.needsUpdate = true;
  cache.set(key, texture);
  return texture;
};

export const dragonAtlasTexture = () => dragonAtlasTextureFor('albedo');
export const dragonAtlasEmissiveTexture = () => dragonAtlasTextureFor('emissive');

/* ------------------------------ wing sails ------------------------------ */

const WING_SAIL_WIDTH = 112;
const WING_SAIL_HEIGHT = 56;

/** Trailing edge of the sail, in texture pixels from the leading edge. */
const wingSailTrailing = (x: number): number => {
  const points: [number, number][] = [
    [0, 55],
    [16, 54],
    [32, 50],
    [48, 46],
    [64, 41],
    [80, 33],
    [96, 22],
    [108, 11],
    [111, 4],
  ];
  for (let index = 0; index < points.length - 1; index += 1) {
    const [x0, y0] = points[index];
    const [x1, y1] = points[index + 1];
    if (x <= x1) {
      const t = Math.max(0, Math.min(1, (x - x0) / Math.max(1, x1 - x0)));
      return Math.round((y0 + (y1 - y0) * t) / 2) * 2;
    }
  }
  return points[points.length - 1][1];
};

const drawWingSail = (ctx: CanvasRenderingContext2D) => {
  const random = seeded(90210);
  ctx.clearRect(0, 0, WING_SAIL_WIDTH, WING_SAIL_HEIGHT);

  // Membrane silhouette: dark purple sail with a pixel-stepped trailing edge.
  for (let x = 0; x < WING_SAIL_WIDTH; x += 1) {
    const edge = Math.max(2, wingSailTrailing(x));
    for (let y = 0; y < edge; y += 1) {
      const shade = (x * 13 + y * 7) % 11;
      ctx.fillStyle = shade < 3 ? '#2b1d34' : shade < 7 ? '#231629' : '#1b1121';
      ctx.fillRect(x, y, 1, 1);
    }
  }

  // Sparse magenta scales with irregular widths and gaps: accents over a dark
  // membrane, not a solid neon sheet.
  for (let y = 3; y < WING_SAIL_HEIGHT - 1; ) {
    const rowHeight = 1 + (random() > 0.7 ? 1 : 0);
    let x = 1 + Math.floor(random() * 3);
    while (x < WING_SAIL_WIDTH - 1) {
      if (y > wingSailTrailing(x) - 4) {
        x += 2;
        continue;
      }
      const width = 1 + Math.floor(random() * 2);
      const roll = random();
      if (roll > 0.85) {
        ctx.fillStyle = '#4e0b4a';
        ctx.fillRect(x, y, width, rowHeight);
        ctx.fillStyle = roll > 0.95 ? '#a31498' : '#7a1174';
        ctx.fillRect(x, y, width, 1);
      }
      x += width + 1 + Math.floor(random() * 3);
    }
    y += rowHeight + 1;
  }

  // Thin glowing veins running from the arm into the membrane.
  const veined = [
    [0, 8, 28, 44],
    [0, 16, 52, 43],
    [0, 24, 76, 33],
    [0, 32, 98, 20],
  ] as const;
  for (const [x0, y0, x1, y1] of veined) {
    const steps = 46;
    for (let step = 0; step <= steps; step += 1) {
      const x = Math.round(x0 + ((x1 - x0) * step) / steps);
      const y = Math.round(y0 + ((y1 - y0) * step) / steps);
      ctx.fillStyle = step % 9 === 0 ? '#ff5ce8' : '#c81aab';
      ctx.fillRect(x, y, 1, 1);
    }
  }

  // Subtle hot trailing rim and a dark leading edge.
  for (let x = 0; x < WING_SAIL_WIDTH; x += 1) {
    const edge = Math.max(2, wingSailTrailing(x));
    ctx.fillStyle = x % 6 === 0 ? '#ff8ff0' : '#d91fbb';
    ctx.fillRect(x, Math.max(0, edge - 2), 1, 2);
    ctx.fillStyle = x % 6 === 0 ? '#6b5c7c' : '#4e4060';
    ctx.fillRect(x, 0, 1, 2);
  }
};

let wingSailTextures: { albedo: THREE.Texture; emissive: THREE.Texture } | null = null;

export const dragonWingSailTexture = (): THREE.Texture => {
  if (wingSailTextures) return wingSailTextures.albedo;
  const [canvas, context] = canvas2d(WING_SAIL_WIDTH, WING_SAIL_HEIGHT);
  drawWingSail(context);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  // Emissive layer: the same art again, repainted as a light mask.
  const [emissiveCanvas, emissiveContext] = canvas2d(WING_SAIL_WIDTH, WING_SAIL_HEIGHT);
  drawWingSail(emissiveContext);
  const image = emissiveContext.getImageData(0, 0, WING_SAIL_WIDTH, WING_SAIL_HEIGHT);
  const data = image.data;
  for (let index = 0; index < data.length; index += 4) {
    if (data[index + 3] === 0) {
      continue;
    }
    const r = data[index];
    const g = data[index + 1];
    const b = data[index + 2];
    const magenta = r > 110 && b > 110 && g < 150;
    if (magenta) {
      data[index] = Math.min(255, r + 8);
      data[index + 1] = Math.max(0, g - 6);
      data[index + 2] = Math.min(255, b + 6);
    } else {
      data[index] = 30;
      data[index + 1] = 4;
      data[index + 2] = 27;
    }
    data[index + 3] = 255;
  }
  emissiveContext.putImageData(image, 0, 0);
  const emissive = new THREE.CanvasTexture(emissiveCanvas);
  emissive.colorSpace = THREE.SRGBColorSpace;
  emissive.magFilter = THREE.NearestFilter;
  emissive.minFilter = THREE.NearestFilter;
  emissive.generateMipmaps = false;
  emissive.needsUpdate = true;

  wingSailTextures = { albedo: texture, emissive };
  return texture;
};

export const dragonWingSailEmissiveTexture = (): THREE.Texture => {
  if (!wingSailTextures) dragonWingSailTexture();
  return (wingSailTextures as { albedo: THREE.Texture; emissive: THREE.Texture }).emissive;
};

/* ------------------------------------------------------------------ */
/* Environment                                                         */
/* ------------------------------------------------------------------ */

export const grassGroundTexture = () =>
  makeTexture(
    'grass-ground',
    64,
    64,
    (ctx) => {
      noisePixels(ctx, 64, 64, [92, 148, 72], 34, 12);
      const random = seeded(31);
      for (let index = 0; index < 220; index += 1) {
        const x = Math.floor(random() * 64);
        const y = Math.floor(random() * 64);
        ctx.fillStyle = random() > 0.5 ? 'rgba(124, 180, 92, 0.7)' : 'rgba(64, 112, 52, 0.7)';
        ctx.fillRect(x, y, 1, 1);
      }
    },
    { repeat: true }
  );

export const dirtTexture = () =>
  makeTexture(
    'dirt',
    32,
    32,
    (ctx) => {
      noisePixels(ctx, 32, 32, [104, 78, 52], 26, 77);
      const random = seeded(78);
      for (let index = 0; index < 50; index += 1) {
        ctx.fillStyle = random() > 0.5 ? '#6e5237' : '#8b6a48';
        ctx.fillRect(Math.floor(random() * 32), Math.floor(random() * 32), 1, 1);
      }
    },
    { repeat: true }
  );

export const barkTexture = () =>
  makeTexture(
    'bark',
    32,
    32,
    (ctx) => {
      noisePixels(ctx, 32, 32, [88, 61, 38], 22, 115);
      ctx.fillStyle = 'rgba(48, 32, 20, 0.55)';
      for (let x = 2; x < 32; x += 7) ctx.fillRect(x, 0, 1, 32);
      ctx.fillStyle = 'rgba(132, 96, 60, 0.45)';
      for (let x = 5; x < 32; x += 9) ctx.fillRect(x, 0, 1, 32);
    },
    { repeat: true }
  );

export const leafTexture = () =>
  makeTexture(
    'leaves',
    32,
    32,
    (ctx) => {
      const random = seeded(211);
      ctx.fillStyle = '#3f7a3a';
      ctx.fillRect(0, 0, 32, 32);
      for (let index = 0; index < 280; index += 1) {
        const x = Math.floor(random() * 32);
        const y = Math.floor(random() * 32);
        const shade = random();
        ctx.fillStyle = shade > 0.66 ? '#61a34f' : shade > 0.33 ? '#4b8b41' : '#2f6130';
        ctx.fillRect(x, y, random() > 0.8 ? 2 : 1, 1);
      }
    },
    { repeat: true }
  );

export const birchBarkTexture = () =>
  makeTexture(
    'birch-bark',
    32,
    32,
    (ctx) => {
      noisePixels(ctx, 32, 32, [216, 214, 196], 18, 512);
      const random = seeded(513);
      ctx.fillStyle = '#4c4a42';
      for (let index = 0; index < 16; index += 1) {
        ctx.fillRect(Math.floor(random() * 30), Math.floor(random() * 32), 2 + Math.floor(random() * 4), 1);
      }
    },
    { repeat: true }
  );

export const autumnLeafTexture = () =>
  makeTexture(
    'autumn-leaves',
    32,
    32,
    (ctx) => {
      const random = seeded(611);
      ctx.fillStyle = '#7a5a2a';
      ctx.fillRect(0, 0, 32, 32);
      for (let index = 0; index < 240; index += 1) {
        const x = Math.floor(random() * 32);
        const y = Math.floor(random() * 32);
        const shade = random();
        ctx.fillStyle = shade > 0.66 ? '#d49a3e' : shade > 0.33 ? '#a86e2c' : '#6e4a20';
        ctx.fillRect(x, y, 1, 1);
      }
    },
    { repeat: true }
  );

export const woodTexture = () =>
  makeTexture('wood-planks', 16, 16, (ctx) => {
    const random = seeded(801);
    ctx.fillStyle = '#8a5d34';
    ctx.fillRect(0, 0, 16, 16);
    for (let y = 0; y < 16; y += 4) {
      ctx.fillStyle = '#6f4828';
      ctx.fillRect(0, y, 16, 1);
      ctx.fillStyle = '#a07242';
      ctx.fillRect(0, y + 1, 16, 1);
    }
    for (let index = 0; index < 20; index += 1) {
      ctx.fillStyle = random() > 0.5 ? '#7a502d' : '#9b6a3b';
      ctx.fillRect(Math.floor(random() * 16), Math.floor(random() * 16), 2, 1);
    }
  });

export const stoneTexture = () =>
  makeTexture('stone-bricks', 16, 16, (ctx) => {
    const random = seeded(811);
    ctx.fillStyle = '#7b7f84';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#5f6368';
    ctx.fillRect(0, 7, 16, 1);
    ctx.fillRect(0, 15, 16, 1);
    ctx.fillRect(5, 0, 1, 7);
    ctx.fillRect(11, 8, 1, 7);
    for (let index = 0; index < 26; index += 1) {
      ctx.fillStyle = random() > 0.5 ? '#8e9398' : '#6a6e73';
      ctx.fillRect(Math.floor(random() * 16), Math.floor(random() * 16), 1, 1);
    }
  });

export const roofTexture = () =>
  makeTexture('roof-tiles', 16, 16, (ctx) => {
    const random = seeded(821);
    ctx.fillStyle = '#9a4b35';
    ctx.fillRect(0, 0, 16, 16);
    for (let y = 0; y < 16; y += 4) {
      ctx.fillStyle = '#7a3828';
      ctx.fillRect(0, y, 16, 1);
      for (let x = (y / 4) % 2 === 0 ? 0 : 4; x < 16; x += 8) {
        ctx.fillRect(x, y + 1, 1, 3);
      }
    }
    for (let index = 0; index < 18; index += 1) {
      ctx.fillStyle = random() > 0.5 ? '#b15a40' : '#873f2d';
      ctx.fillRect(Math.floor(random() * 16), Math.floor(random() * 16), 1, 1);
    }
  });

export const doorTexture = () =>
  makeTexture('door', 16, 16, (ctx) => {
    ctx.fillStyle = '#5e3a20';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#7a4c2a';
    ctx.fillRect(1, 1, 14, 14);
    ctx.fillStyle = '#4a2c18';
    ctx.fillRect(7, 1, 1, 14);
    ctx.fillRect(1, 7, 14, 1);
    ctx.fillStyle = '#d6b15a';
    ctx.fillRect(12, 8, 2, 2);
  });

export const plasterTexture = () =>
  makeTexture('plaster', 16, 16, (ctx) => {
    const random = seeded(831);
    ctx.fillStyle = '#ded5c2';
    ctx.fillRect(0, 0, 16, 16);
    for (let index = 0; index < 40; index += 1) {
      ctx.fillStyle = random() > 0.5 ? '#d3c9b4' : '#e8e0cf';
      ctx.fillRect(Math.floor(random() * 16), Math.floor(random() * 16), random() > 0.7 ? 2 : 1, 1);
    }
    ctx.fillStyle = 'rgba(150, 136, 112, 0.32)';
    ctx.fillRect(0, 15, 16, 1);
  });

export const grassSideTexture = () =>
  makeTexture('grass-side', 16, 16, (ctx) => {
    const random = seeded(841);
    ctx.fillStyle = '#684c31';
    ctx.fillRect(0, 0, 16, 16);
    for (let index = 0; index < 30; index += 1) {
      ctx.fillStyle = random() > 0.5 ? '#7c5c3b' : '#59402a';
      ctx.fillRect(Math.floor(random() * 16), 4 + Math.floor(random() * 12), 1, 1);
    }
    ctx.fillStyle = '#5c9a48';
    ctx.fillRect(0, 0, 16, 4);
    ctx.fillStyle = '#4a833c';
    for (let x = 0; x < 16; x += 2) {
      ctx.fillRect(x, 3 + (x % 3), 1, 1 + (x % 2));
    }
    ctx.fillStyle = '#70b055';
    ctx.fillRect(0, 0, 16, 1);
  });

/* ------------------------------------------------------------------ */
/* Effects                                                             */
/* ------------------------------------------------------------------ */

export const glowTexture = (color = '#8fe4ff') =>
  makeTexture(
    `glow-${color}`,
    128,
    128,
    (ctx) => {
      const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(0.28, color);
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);
    },
    { pixel: false, linear: true }
  );

export const shadowTexture = () =>
  makeTexture(
    'soft-shadow',
    128,
    128,
    (ctx) => {
      const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
      gradient.addColorStop(0, 'rgba(0,0,0,0.55)');
      gradient.addColorStop(0.55, 'rgba(0,0,0,0.28)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);
    },
    { pixel: false, linear: true }
  );

export const sparkTexture = () =>
  makeTexture(
    'spark',
    32,
    32,
    (ctx) => {
      ctx.fillStyle = 'rgba(255,255,255,0)';
      ctx.fillRect(0, 0, 32, 32);
      const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(0.3, 'rgba(255,255,255,0.9)');
      gradient.addColorStop(0.65, 'rgba(190,235,255,0.35)');
      gradient.addColorStop(1, 'rgba(190,235,255,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 32, 32);
    },
    { pixel: false, linear: true }
  );

export const panelTexture = (key: string, title: string, accent = '#4d9fff') =>
  makeTexture(
    `panel-${key}`,
    256,
    384,
    (ctx) => {
      ctx.fillStyle = '#151515';
      ctx.fillRect(0, 0, 256, 384);
      ctx.fillStyle = '#1c1c1c';
      ctx.fillRect(10, 10, 236, 364);
      ctx.strokeStyle = '#3d3d3d';
      ctx.lineWidth = 2;
      ctx.strokeRect(10, 10, 236, 364);
      ctx.fillStyle = '#101010';
      ctx.fillRect(10, 10, 236, 44);
      ctx.fillStyle = accent;
      ctx.fillRect(10, 54, 236, 3);
      ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = '#d7eaff';
      ctx.fillText(title, 26, 40);
      ctx.fillStyle = '#5b5b5b';
      for (let row = 0; row < 8; row += 1) {
        ctx.fillRect(26, 78 + row * 26, 120 + (row % 3) * 28, 8);
      }
      ctx.fillStyle = '#2b2b2b';
      for (let row = 0; row < 3; row += 1) {
        ctx.fillRect(26, 300 + row * 20, 204, 10);
      }
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.45;
      ctx.fillRect(26, 300, 120, 10);
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(10, 10, 236, 2);
    },
    { pixel: false, linear: true }
  );

export const browserPortalTexture = () =>
  makeTexture(
    'browser-portal',
    384,
    480,
    (ctx) => {
      ctx.clearRect(0, 0, 384, 480);

      // Window body.
      ctx.save();
      ctx.shadowColor = 'rgba(143, 228, 255, 0.65)';
      ctx.shadowBlur = 26;
      ctx.fillStyle = 'rgba(6, 14, 24, 0.94)';
      ctx.beginPath();
      ctx.roundRect(14, 14, 356, 452, 14);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = '#8fe4ff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.roundRect(14, 14, 356, 452, 14);
      ctx.stroke();

      // Title bar.
      ctx.fillStyle = 'rgba(16, 34, 54, 0.96)';
      ctx.beginPath();
      ctx.roundRect(14, 14, 356, 52, 14);
      ctx.fill();
      ctx.fillStyle = 'rgba(143, 228, 255, 0.24)';
      ctx.fillRect(14, 66, 356, 2);

      const dots = ['#ff7a6e', '#ffd27a', '#6ee08a'];
      dots.forEach((color, index) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(38 + index * 22, 40, 6, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.fillStyle = '#d6f8ff';
      ctx.font = 'bold 21px "Microsoft YaHei", sans-serif';
      ctx.fillText('ModCrafting 工作台', 118, 47);

      // Tabs.
      ctx.fillStyle = '#8fe4ff';
      ctx.font = '17px "Microsoft YaHei", sans-serif';
      ctx.fillText('内容', 34, 100);
      ctx.fillText('模型', 104, 100);
      ctx.fillText('构建', 174, 100);
      ctx.fillStyle = 'rgba(143, 228, 255, 0.16)';
      ctx.fillRect(34, 110, 32, 3);

      // Sidebar rows.
      ctx.fillStyle = 'rgba(77, 159, 255, 0.16)';
      ctx.fillRect(30, 128, 82, 300);
      ctx.fillStyle = '#4d9fff';
      for (let row = 0; row < 9; row += 1) {
        ctx.globalAlpha = row === 2 ? 0.9 : 0.34;
        ctx.fillRect(40, 144 + row * 30, 62 - (row % 3) * 10, 4);
      }
      ctx.globalAlpha = 1;

      // Preview viewport with a small building silhouette.
      ctx.fillStyle = 'rgba(10, 30, 48, 0.85)';
      ctx.strokeStyle = 'rgba(143, 228, 255, 0.3)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(128, 128, 220, 232, 8);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = 'rgba(77, 159, 255, 0.22)';
      ctx.lineWidth = 1;
      for (let x = 136; x < 348; x += 24) {
        ctx.beginPath();
        ctx.moveTo(x, 128);
        ctx.lineTo(x, 360);
        ctx.stroke();
      }
      for (let y = 136; y < 360; y += 24) {
        ctx.beginPath();
        ctx.moveTo(128, y);
        ctx.lineTo(348, y);
        ctx.stroke();
      }

      // A tiny house preview: wall, roof, door.
      ctx.fillStyle = '#3f7d5a';
      ctx.fillRect(186, 268, 104, 56);
      ctx.fillStyle = '#8a5230';
      ctx.beginPath();
      ctx.moveTo(172, 268);
      ctx.lineTo(238, 214);
      ctx.lineTo(304, 268);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#f2d45c';
      ctx.fillRect(226, 290, 24, 34);
      ctx.fillStyle = 'rgba(143, 228, 255, 0.55)';
      ctx.fillRect(198, 282, 16, 14);
      ctx.fillRect(262, 282, 16, 14);

      // Status rows under the viewport.
      ctx.fillStyle = 'rgba(77, 159, 255, 0.34)';
      for (let row = 0; row < 5; row += 1) {
        ctx.fillRect(30, 444 - row * 14 - 40, 0, 0);
      }
      ctx.fillStyle = '#8fe4ff';
      ctx.fillRect(128, 378, 150, 4);
      ctx.fillStyle = 'rgba(77, 159, 255, 0.4)';
      ctx.fillRect(128, 394, 220, 3);
      ctx.fillRect(128, 406, 180, 3);
      ctx.fillRect(128, 418, 200, 3);

      // Status bar.
      ctx.fillStyle = 'rgba(16, 34, 54, 0.96)';
      ctx.fillRect(14, 432, 356, 34);
      ctx.fillStyle = '#6ee08a';
      ctx.beginPath();
      ctx.arc(34, 449, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#9fd8c0';
      ctx.font = '15px "Cascadia Code", monospace';
      ctx.fillText('MCP · 已连接', 50, 455);
    },
    { pixel: false, linear: true }
  );

export const hologramGridTexture = () =>
  makeTexture(
    'hologram-grid',
    256,
    256,
    (ctx) => {
      ctx.clearRect(0, 0, 256, 256);
      ctx.strokeStyle = 'rgba(77, 159, 255, 0.35)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= 256; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 256);
        ctx.stroke();
      }
      for (let y = 0; y <= 256; y += 32) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(256, y);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(143, 228, 255, 0.22)';
      for (let x = 8; x <= 256; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, 256);
        ctx.stroke();
      }
    },
    { pixel: false, linear: true, repeat: true }
  );

export const cookieTexture = () =>
  makeTexture('cookie', 16, 16, (ctx) => {
    ctx.fillStyle = '#c98a4b';
    ctx.beginPath();
    ctx.arc(8, 8, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8c5526';
    for (const [x, y] of [
      [4, 5],
      [9, 4],
      [6, 9],
      [11, 8],
      [8, 12],
    ] as const) {
      ctx.fillRect(x, y, 2, 2);
    }
  });

export type TextureKey =
  | 'grassGround'
  | 'dirt'
  | 'bark'
  | 'leaves'
  | 'birchBark'
  | 'autumnLeaves'
  | 'wood'
  | 'stone'
  | 'roof'
  | 'door'
  | 'dragonScale'
  | 'dragonWing';

export const textureFor = (key: TextureKey): THREE.Texture => {
  switch (key) {
    case 'grassGround':
      return grassGroundTexture();
    case 'dirt':
      return dirtTexture();
    case 'bark':
      return barkTexture();
    case 'leaves':
      return leafTexture();
    case 'birchBark':
      return birchBarkTexture();
    case 'autumnLeaves':
      return autumnLeafTexture();
    case 'wood':
      return woodTexture();
    case 'stone':
      return stoneTexture();
    case 'roof':
      return roofTexture();
    case 'door':
      return doorTexture();
    case 'dragonScale':
      return dragonScaleTexture();
    case 'dragonWing':
      return dragonWingTexture();
  }
};

export { FACE_EXPRESSIONS };

/* ------------------------------------------------------------------ */
/* Moonwood Hollow voxel map (grayscale grain, tinted per face colour) */
/* ------------------------------------------------------------------ */

export const moonwoodGrainTexture = () =>
  makeTexture('moonwood-grain', 16, 16, (ctx) => {
    const random = seeded(9101);
    ctx.fillStyle = '#e8e8e8';
    ctx.fillRect(0, 0, 16, 16);
    for (let index = 0; index < 90; index += 1) {
      const shift = Math.floor(random() * 40) - 20;
      const tone = 232 + shift;
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      ctx.fillRect(Math.floor(random() * 16), Math.floor(random() * 16), 1, 1);
    }
    ctx.fillStyle = 'rgba(90,90,90,0.35)';
    for (let index = 0; index < 10; index += 1) {
      ctx.fillRect(Math.floor(random() * 16), Math.floor(random() * 16), 2, 1);
    }
  });

export const moonwoodBarkTexture = () =>
  makeTexture('moonwood-bark', 16, 16, (ctx) => {
    const random = seeded(9102);
    ctx.fillStyle = '#e2ddd6';
    ctx.fillRect(0, 0, 16, 16);
    for (let x = 0; x < 16; x += 1) {
      const shade = 205 + Math.floor(random() * 44);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(x, 0, 1, 16);
    }
    ctx.fillStyle = 'rgba(96,82,70,0.32)';
    for (let index = 0; index < 9; index += 1) {
      const x = Math.floor(random() * 16);
      ctx.fillRect(x, Math.floor(random() * 8), 1, 4 + Math.floor(random() * 8));
    }
    ctx.fillStyle = 'rgba(255,250,240,0.35)';
    for (let index = 0; index < 6; index += 1) {
      ctx.fillRect(Math.floor(random() * 16), Math.floor(random() * 16), 1, 2 + Math.floor(random() * 4));
    }
  });

export const moonwoodLeafTexture = () =>
  makeTexture('moonwood-leaf', 16, 16, (ctx) => {
    const random = seeded(9103);
    ctx.fillStyle = '#d9d9d9';
    ctx.fillRect(0, 0, 16, 16);
    for (let index = 0; index < 120; index += 1) {
      const tone = 150 + Math.floor(random() * 105);
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      const size = random() > 0.82 ? 2 : 1;
      ctx.fillRect(Math.floor(random() * 16), Math.floor(random() * 16), size, size);
    }
    ctx.fillStyle = 'rgba(80,88,72,0.22)';
    for (let index = 0; index < 14; index += 1) {
      ctx.fillRect(Math.floor(random() * 16), Math.floor(random() * 16), 2, 1);
    }
  });

export const moonwoodPlantTexture = () =>
  makeTexture('moonwood-plant', 16, 16, (ctx) => {
    const random = seeded(9104);
    ctx.clearRect(0, 0, 16, 16);
    for (let blade = 0; blade < 11; blade += 1) {
      const baseX = 2 + Math.floor(random() * 12);
      const height = 5 + Math.floor(random() * 10);
      const tone = 190 + Math.floor(random() * 65);
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      for (let y = 0; y < height; y += 1) {
        const sway = Math.round(Math.sin((y / height) * 2.2 + blade) * 1.3);
        ctx.fillRect(baseX + sway, 15 - y, 1, 1);
      }
    }
    for (let dot = 0; dot < 14; dot += 1) {
      const tone = 200 + Math.floor(random() * 55);
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      ctx.fillRect(Math.floor(random() * 16), Math.floor(random() * 8), 1, 1);
    }
  });

export const moonwoodWaterTexture = () =>
  makeTexture('moonwood-water', 32, 32, (ctx) => {
    const random = seeded(9105);
    ctx.fillStyle = 'rgba(232,244,255,0.92)';
    ctx.fillRect(0, 0, 32, 32);
    for (let index = 0; index < 40; index += 1) {
      const y = Math.floor(random() * 32);
      const x = Math.floor(random() * 32);
      ctx.fillStyle = random() > 0.5 ? 'rgba(255,255,255,0.85)' : 'rgba(160,200,230,0.55)';
      ctx.fillRect(x, y, 2 + Math.floor(random() * 4), 1);
    }
  });

export const moonwoodCrackTexture = () =>
  makeTexture('moonwood-crack', 128, 128, (ctx) => {
    const random = seeded(9106);
    ctx.clearRect(0, 0, 128, 128);
    const branches = 7;
    for (let branch = 0; branch < branches; branch += 1) {
      let x = 56 + random() * 16;
      let y = 20 + random() * 88;
      for (let step = 0; step < 16; step += 1) {
        const nx = x + (random() - 0.5) * 16;
        const ny = y + (random() - 0.5) * 9;
        ctx.strokeStyle = step < 3 ? 'rgba(170,240,255,0.85)' : 'rgba(20,26,34,0.9)';
        ctx.lineWidth = step < 3 ? 2.4 : 1.6;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        x = nx;
        y = ny;
      }
    }
  });
