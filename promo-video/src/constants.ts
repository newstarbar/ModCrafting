export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;
export const DURATION_SECONDS = 120;

export const COLORS = {
  bg: '#141414',
  bg2: '#1c1c1c',
  surface: '#2a2a2a',
  text: '#ffffff',
  muted: '#a0a0a0',
  accent: '#4d9fff',
  success: '#55ff55',
  error: '#ff5555',
  warning: '#ffff55',
  green: '#2f7a2f',
  greenBorder: '#4a9a4a',
  uiBlue: '#93beef',
  purple: '#b79fe0',
  gold: '#f0c66e',
};

export type SceneTiming = { start: number; end: number };

/** Timeline in seconds. All scene components receive their local frame. */
export const TIMELINE = {
  forest: { start: 0, end: 10 },
  tunnel: { start: 10, end: 16 },
  workbench: { start: 16, end: 25 },
  cottage: { start: 25, end: 40 },
  model: { start: 40, end: 50 },
  montage: { start: 50, end: 58 },
  dragon: { start: 58, end: 87 },
  forge: { start: 87, end: 97 },
  build: { start: 97, end: 104 },
  night: { start: 104, end: 111 },
  endcard: { start: 111, end: 117 },
  postcredits: { start: 117, end: 120 },
} satisfies Record<string, SceneTiming>;

export const seconds = (value: number) => Math.round(value * FPS);
export const sceneFrames = (scene: SceneTiming) => seconds(scene.end - scene.start);
