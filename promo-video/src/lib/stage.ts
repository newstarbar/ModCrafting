import * as THREE from 'three';

const TAU = Math.PI * 2;

export const repeatTexture = (texture: THREE.Texture, x: number, y: number) => {
  const clone = texture.clone();
  clone.wrapS = THREE.RepeatWrapping;
  clone.wrapT = THREE.RepeatWrapping;
  clone.repeat.set(x, y);
  clone.needsUpdate = true;
  return clone;
};

const roundRectPath = (
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) => {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.lineTo(x + width - radius, y);
  context.quadraticCurveTo(x + width, y, x + width, y + radius);
  context.lineTo(x + width, y + height - radius);
  context.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  context.lineTo(x + radius, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - radius);
  context.lineTo(x, y + radius);
  context.quadraticCurveTo(x, y, x + radius, y);
  context.closePath();
};

/** A floating holographic label rendered in the stage. */
export const labelTexture = (title: string, subtitle: string, accent = '#7fe6ff') => {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 220;
  const context = canvas.getContext('2d')!;
  context.clearRect(0, 0, 512, 220);

  context.fillStyle = 'rgba(7, 17, 27, 0.82)';
  roundRectPath(context, 18, 26, 476, 168, 14);
  context.fill();
  context.strokeStyle = 'rgba(127, 230, 255, 0.55)';
  context.lineWidth = 3;
  context.stroke();

  context.fillStyle = accent;
  context.fillRect(42, 55, 5, 110);

  context.fillStyle = '#eefaff';
  context.font = '600 52px "Microsoft YaHei", "PingFang SC", sans-serif';
  context.textBaseline = 'top';
  context.fillText(title, 66, 56);

  context.fillStyle = 'rgba(127, 230, 255, 0.78)';
  context.font = '500 24px "Cascadia Code", "Consolas", monospace';
  context.fillText(subtitle, 66, 126);

  context.fillStyle = 'rgba(127, 230, 255, 0.4)';
  context.fillRect(66, 162, 336, 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

/** The glowing circular deck under the UI stage. */
export const stageFloorTexture = () => {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d')!;
  const center = size / 2;
  context.clearRect(0, 0, size, size);

  const disc = context.createRadialGradient(center, center, size * 0.04, center, center, size * 0.48);
  disc.addColorStop(0, 'rgba(16, 28, 40, 0.96)');
  disc.addColorStop(0.62, 'rgba(9, 16, 24, 0.94)');
  disc.addColorStop(0.93, 'rgba(8, 14, 21, 0.7)');
  disc.addColorStop(1, 'rgba(8, 14, 21, 0)');
  context.fillStyle = disc;
  context.beginPath();
  context.arc(center, center, size * 0.48, 0, TAU);
  context.fill();

  [0.1, 0.2, 0.31, 0.4, 0.458].forEach((radius, index) => {
    context.strokeStyle = `rgba(77, 159, 255, ${index === 4 ? 0.5 : 0.16 + index * 0.03})`;
    context.lineWidth = index === 4 ? 3 : 1.5;
    context.beginPath();
    context.arc(center, center, size * radius, 0, TAU);
    context.stroke();
  });

  for (let index = 0; index < 24; index += 1) {
    const angle = (index / 24) * TAU;
    const inner = size * (index % 3 === 0 ? 0.1 : 0.31);
    const outer = size * 0.442;
    context.strokeStyle = `rgba(77, 159, 255, ${index % 3 === 0 ? 0.2 : 0.07})`;
    context.lineWidth = index % 3 === 0 ? 2 : 1;
    context.beginPath();
    context.moveTo(center + Math.cos(angle) * inner, center + Math.sin(angle) * inner);
    context.lineTo(center + Math.cos(angle) * outer, center + Math.sin(angle) * outer);
    context.stroke();
  }

  for (let index = 0; index < 96; index += 1) {
    const angle = (index / 96) * TAU;
    const inner = size * 0.47;
    const outer = size * (index % 8 === 0 ? 0.487 : 0.478);
    context.strokeStyle = `rgba(127, 230, 255, ${index % 8 === 0 ? 0.55 : 0.22})`;
    context.lineWidth = index % 8 === 0 ? 3 : 1.5;
    context.beginPath();
    context.moveTo(center + Math.cos(angle) * inner, center + Math.sin(angle) * inner);
    context.lineTo(center + Math.cos(angle) * outer, center + Math.sin(angle) * outer);
    context.stroke();
  }

  context.strokeStyle = 'rgba(127, 230, 255, 0.4)';
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(center, center - 40);
  context.lineTo(center + 40, center);
  context.lineTo(center, center + 40);
  context.lineTo(center - 40, center);
  context.closePath();
  context.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};
