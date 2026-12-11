import React, { useCallback } from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  ThreeCanvas,
  addLights,
  createParticles,
  glowSprite,
  type ThreeContext,
} from '../lib/three';
import { createSteveRig } from '../lib/steve';
import { createAllayRig } from '../lib/allay';
import { attachArmor } from '../lib/armor';
import { grassGroundTexture, panelTexture } from '../lib/textures';
import { kf, seg } from '../lib/math';
import { repeatTexture, stageFloorTexture } from '../lib/stage';
import '../ui/build.css';

const SEAM_X = 2.25;
const WALL_Z = -2.6;

const makeScreenTexture = (label: string, sub: string) => {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 768;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#05070c';
  ctx.fillRect(0, 0, 512, 768);
  const glow = ctx.createRadialGradient(256, 340, 40, 256, 340, 380);
  glow.addColorStop(0, 'rgba(30, 70, 110, 0.35)');
  glow.addColorStop(1, 'rgba(5, 8, 14, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 512, 768);
  ctx.strokeStyle = 'rgba(127, 230, 255, 0.055)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 512; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 768);
    ctx.stroke();
  }
  for (let y = 0; y <= 768; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(127, 230, 255, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(22, 22, 468, 724, 16);
  ctx.stroke();
  ctx.fillStyle = 'rgba(143, 228, 255, 0.5)';
  ctx.font = '500 19px "Cascadia Code", "Consolas", monospace';
  ctx.fillText(label, 44, 74);
  ctx.fillStyle = 'rgba(120, 160, 185, 0.32)';
  ctx.font = '400 12px "Cascadia Code", "Consolas", monospace';
  ctx.fillText(sub, 44, 96);
  ctx.fillStyle = 'rgba(143, 228, 255, 0.18)';
  ctx.font = '700 64px "Microsoft YaHei", sans-serif';
  ctx.fillText('预览', 44, 690);
  ctx.strokeStyle = 'rgba(143, 228, 255, 0.3)';
  ctx.strokeRect(44, 620, 66, 3);
  [0, 1, 2, 3].forEach((index) => {
    const x = index % 2 === 0 ? 44 : 468;
    const y = index < 2 ? 130 : 706;
    ctx.strokeStyle = 'rgba(143, 228, 255, 0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 12, y);
    ctx.lineTo(x + 12, y);
    ctx.moveTo(x, y - 12);
    ctx.lineTo(x, y + 12);
    ctx.stroke();
  });
  for (let y = 0; y < 768; y += 4) {
    ctx.fillStyle = 'rgba(180, 230, 255, 0.018)';
    ctx.fillRect(0, y, 512, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

const makeVistaTexture = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;
  const sky = ctx.createLinearGradient(0, 0, 0, 640);
  sky.addColorStop(0, '#03050c');
  sky.addColorStop(0.45, '#0a1424');
  sky.addColorStop(0.78, '#14263c');
  sky.addColorStop(1, '#060c14');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1024, 640);

  const moonGlow = ctx.createRadialGradient(690, 286, 24, 690, 286, 250);
  moonGlow.addColorStop(0, 'rgba(214, 236, 255, 0.5)');
  moonGlow.addColorStop(0.35, 'rgba(160, 200, 255, 0.18)');
  moonGlow.addColorStop(1, 'rgba(120, 160, 255, 0)');
  ctx.fillStyle = moonGlow;
  ctx.fillRect(0, 0, 1024, 640);
  ctx.fillStyle = '#e8f2ff';
  ctx.beginPath();
  ctx.arc(690, 286, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(160, 190, 220, 0.4)';
  ctx.beginPath();
  ctx.arc(674, 272, 10, 0, Math.PI * 2);
  ctx.arc(704, 300, 7, 0, Math.PI * 2);
  ctx.fill();

  for (let index = 0; index < 110; index += 1) {
    const x = (index * 137.5) % 1024;
    const y = (index * 73.3) % 380;
    const size = index % 7 === 0 ? 2 : 1;
    ctx.fillStyle = `rgba(200, 226, 255, ${0.18 + (index % 5) * 0.06})`;
    ctx.fillRect(x, y, size, size);
  }

  // Distant hills.
  ctx.fillStyle = '#0b1524';
  ctx.beginPath();
  ctx.moveTo(0, 470);
  ctx.quadraticCurveTo(180, 400, 360, 468);
  ctx.quadraticCurveTo(560, 520, 760, 452);
  ctx.quadraticCurveTo(920, 408, 1024, 464);
  ctx.lineTo(1024, 640);
  ctx.lineTo(0, 640);
  ctx.closePath();
  ctx.fill();

  // Tree silhouettes.
  const tree = (x: number, baseY: number, scale: number, hue: string) => {
    ctx.fillStyle = hue;
    ctx.fillRect(x - 7 * scale, baseY - 130 * scale, 14 * scale, 130 * scale);
    const clusters = [
      [0, -150, 74],
      [-44, -118, 52],
      [46, -122, 56],
      [-24, -186, 46],
      [26, -194, 44],
    ];
    clusters.forEach(([dx, dy, size]) => {
      ctx.beginPath();
      ctx.arc(x + dx * scale, baseY + dy * scale, size * scale, 0, Math.PI * 2);
      ctx.fill();
    });
  };
  tree(120, 620, 1.5, '#07101c');
  tree(300, 636, 1.1, '#0a1524');
  tree(860, 620, 1.6, '#07101c');
  tree(980, 644, 1.0, '#0a1524');

  // Ground fog.
  const fog = ctx.createLinearGradient(0, 500, 0, 640);
  fog.addColorStop(0, 'rgba(60, 96, 140, 0)');
  fog.addColorStop(1, 'rgba(52, 84, 120, 0.5)');
  ctx.fillStyle = fog;
  ctx.fillRect(0, 480, 1024, 160);

  for (let index = 0; index < 24; index += 1) {
    const x = (index * 61.7 + 40) % 1024;
    const y = 500 + ((index * 29.3) % 120);
    ctx.fillStyle = `rgba(180, 240, 255, ${0.2 + (index % 3) * 0.12})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

const CAPTIONS: Array<{ in: number; out: number; text: string }> = [
  { in: 0.5, out: 2.1, text: '有了这套，才有资格追它。' },
  { in: 2.3, out: 3.5, text: '屏幕的右缘，就是出口。' },
  { in: 3.8, out: 5.3, text: '回到游戏。' },
  { in: 5.6, out: 6.85, text: '它就在前面。' },
];

const captionAt = (time: number) => {
  const found = CAPTIONS.find((caption) => time >= caption.in && time <= caption.out);
  if (!found) return { text: '', opacity: 0 };
  return {
    text: found.text,
    opacity: Math.min(seg(time, found.in, found.in + 0.28), 1 - seg(time, found.out - 0.24, found.out)),
  };
};

const box = (
  width: number,
  height: number,
  depth: number,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0
) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  return mesh;
};

export const BuildScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const build = useCallback((ctx: ThreeContext) => {
    const { scene, camera } = ctx;
    scene.background = new THREE.Color('#04060a');
    scene.fog = new THREE.FogExp2('#04060a', 0.032);

    addLights(scene, {
      hemisphere: ['#a6d8ff', '#050810', 0.6],
      ambient: ['#dceeff', 0.3],
    });
    const key = new THREE.DirectionalLight('#ffe0b0', 1.7);
    key.position.set(-4, 6, 6);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#4d9fff', 1.8);
    rim.position.set(3, 5, -6);
    scene.add(rim);
    const back = new THREE.DirectionalLight('#a855f7', 0.9);
    back.position.set(-2, 4, -7);
    scene.add(back);
    const moonRim = new THREE.DirectionalLight('#9fc9ff', 0.65);
    moonRim.position.set(5, 6, -9);
    scene.add(moonRim);

    /* -------------------------------- stage -------------------------------- */
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 12.6),
      new THREE.MeshBasicMaterial({
        map: stageFloorTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.95,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.004, 3.7);
    scene.add(floor);

    const edgeRingMaterial = new THREE.MeshBasicMaterial({
      color: '#7fe6ff',
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const edgeRing = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.56, 96), edgeRingMaterial);
    edgeRing.rotation.x = -Math.PI / 2;
    edgeRing.position.set(SEAM_X, 0.03, -1.9);
    scene.add(edgeRing);

    // Floating UI cards behind the runner.
    const cardSpecs: Array<[string, string, string, number, number, number, number]> = [
      ['texture', '贴图', '#7fe6ff', -4.1, 2.7, -0.9, 0.26],
      ['recipe', '配方', '#ffcf5c', -2.4, 3.9, -1.6, 0.18],
      ['build', '构建', '#7fe6ff', 0.4, 4.5, -1.9, -0.12],
    ];
    const cards = cardSpecs.map(([keyName, title, accent, x, y, z, rotation]) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.25, 1.88),
        new THREE.MeshBasicMaterial({
          map: panelTexture(keyName, title, accent),
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      mesh.position.set(x, y, z);
      mesh.rotation.y = rotation;
      scene.add(mesh);
      return { mesh, baseY: y };
    });

    const uiGlow = glowSprite('#2c6fa8', 9, 0.16);
    uiGlow.position.set(-1.2, 3.2, -2.2);
    scene.add(uiGlow);

    const dust = createParticles(120, '#8fe4ff', 0.055, [10, 5, 6], 53);
    dust.position.set(0, 2.4, -0.4);
    scene.add(dust);

    /* ---------------------------- the right edge ---------------------------- */
    const panelWidth = 4.55;
    const panelHeight = 6.6;
    const leftTexture = makeScreenTexture('MODCRAFTING · PREVIEW', 'WORLD / FOREST_CABIN · 30 FPS');
    const rightTexture = makeScreenTexture('RIGHT EDGE / EXIT', 'SESSION #f3a9 · DETACH READY');
    const makePanel = (texture: THREE.Texture, x: number) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(panelWidth, panelHeight),
        new THREE.MeshBasicMaterial({ map: texture, transparent: true })
      );
      mesh.position.set(x, panelHeight / 2, WALL_Z);
      scene.add(mesh);
      return mesh;
    };
    const leftPanel = makePanel(leftTexture, SEAM_X - panelWidth / 2);
    const rightPanel = makePanel(rightTexture, SEAM_X + panelWidth / 2);

    const frameMaterial = new THREE.MeshStandardMaterial({
      color: '#0c131d',
      metalness: 0.6,
      roughness: 0.42,
      transparent: true,
      opacity: 1,
    });
    const leftPanelMaterial = leftPanel.material as THREE.MeshBasicMaterial;
    const rightPanelMaterial = rightPanel.material as THREE.MeshBasicMaterial;
    const edgeMaterial = new THREE.MeshBasicMaterial({
      color: '#bdf4ff',
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const leftFrame = new THREE.Group();
    const rightFrame = new THREE.Group();
    [leftFrame, rightFrame].forEach((frameGroup, sideIndex) => {
      const centerX = sideIndex === 0 ? SEAM_X - panelWidth / 2 : SEAM_X + panelWidth / 2;
      frameGroup.position.set(centerX, panelHeight / 2, WALL_Z + 0.02);
      frameGroup.add(box(panelWidth + 0.1, 0.07, 0.08, frameMaterial, 0, panelHeight / 2, 0));
      frameGroup.add(box(panelWidth + 0.1, 0.07, 0.08, frameMaterial, 0, -panelHeight / 2, 0));
      const outerX = sideIndex === 0 ? -panelWidth / 2 : panelWidth / 2;
      frameGroup.add(box(0.07, panelHeight, 0.08, frameMaterial, outerX, 0, 0));
      frameGroup.add(box(0.028, panelHeight, 0.09, edgeMaterial, -outerX, 0, 0.01));
      scene.add(frameGroup);
    });

    const seamMaterial = new THREE.MeshBasicMaterial({
      color: '#d6f8ff',
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const seam = new THREE.Mesh(new THREE.PlaneGeometry(0.08, panelHeight), seamMaterial);
    seam.position.set(SEAM_X, panelHeight / 2, WALL_Z + 0.05);
    scene.add(seam);
    const seamGlow = glowSprite('#bdf4ff', 1.6, 0.2);
    seamGlow.position.set(SEAM_X, 3.0, WALL_Z + 0.12);
    scene.add(seamGlow);
    const slashLineMaterial = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const slashLine = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 5.4), slashLineMaterial);
    slashLine.position.set(SEAM_X, 3.0, WALL_Z + 0.1);
    scene.add(slashLine);
    const seamLight = new THREE.PointLight('#8fe4ff', 0, 10, 2);
    seamLight.position.set(SEAM_X, 1.8, WALL_Z + 1.2);
    scene.add(seamLight);

    // Painted world beyond the screen.
    const vista = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 9.2),
      new THREE.MeshBasicMaterial({ map: makeVistaTexture() })
    );
    vista.position.set(2.2, 3.4, -7.6);
    scene.add(vista);

    const grass = new THREE.Mesh(
      new THREE.PlaneGeometry(13, 11),
      new THREE.MeshStandardMaterial({
        map: repeatTexture(grassGroundTexture(), 5, 5),
        color: '#3c5568',
        roughness: 1,
      })
    );
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(2.2, 0.002, -5.6);
    scene.add(grass);

    const worldGlow = glowSprite('#9fd7ff', 3.4, 0.12);
    worldGlow.position.set(SEAM_X, 2.8, WALL_Z - 0.6);
    scene.add(worldGlow);

    /* ------------------------------- characters ----------------------------- */
    const steve = createSteveRig();
    scene.add(steve.root);
    scene.add(steve.shadow);
    const armor = attachArmor(steve);
    armor.setAll(1);

    const allay = createAllayRig();
    scene.add(allay.root);
    scene.add(allay.shadow);
    scene.add(allay.trail);

    const steveLight = new THREE.PointLight('#ffe0b0', 1.6, 7, 2);
    scene.add(steveLight);

    const slashSpark = createParticles(70, '#d6f8ff', 0.06, [0.7, 2.6, 0.8], 77);
    slashSpark.position.set(SEAM_X, 3.0, WALL_Z + 0.2);
    scene.add(slashSpark);
    const slashSparkBase = (slashSpark.geometry.getAttribute('position') as THREE.BufferAttribute).array.slice() as Float32Array;

    const slashGlow = glowSprite('#ffffff', 2.4, 0);
    slashGlow.position.set(SEAM_X, 3.0, WALL_Z + 0.2);
    scene.add(slashGlow);

    camera.position.set(-0.8, 2.15, 7.4);
    camera.lookAt(0.2, 1.2, -0.6);
    camera.fov = 42;
    camera.updateProjectionMatrix();

    const look = new THREE.Vector3();

    return (inner: ThreeContext) => {
      const t = inner.time;
      armor.update(t);

      const crack = seg(t, 2.38, 2.6);
      const open = seg(t, 2.72, 3.45);
      const tear = Math.max(crack * 0.2, open);
      const run = 1 - seg(t, 2.3, 2.55);
      const leap = seg(t, 3.0, 3.28) * (1 - seg(t, 3.95, 4.3));
      const slash = seg(t, 2.4, 2.66) * (1 - seg(t, 2.95, 3.25));

      const steveX = kf(t, [
        [0, -2.7],
        [2.3, 1.78],
        [2.55, 1.96],
        [3.15, 1.98],
        [4.3, 2.08],
        [6.9, 2.12],
      ]);
      const steveZ = kf(t, [
        [0, 1.4],
        [2.3, -1.5],
        [2.55, -1.62],
        [3.1, -1.7],
        [3.55, -2.7],
        [4.3, -3.6],
        [6.9, -5.25],
      ]);
      const steveY = kf(t, [
        [0, 0],
        [3.05, 0],
        [3.35, 0.78],
        [3.7, 0.94],
        [4.25, 0],
        [6.9, 0],
      ]);
      const yaw = kf(t, [
        [0, 2.14],
        [2.3, 2.2],
        [2.5, 2.72],
        [3.0, 2.78],
        [3.5, 2.95],
        [4.4, 3.14],
        [6.9, 3.14],
      ]);

      const exitRun = seg(t, 4.02, 4.42) * (1 - seg(t, 6.5, 6.85));
      const runAll = Math.max(run, exitRun);
      const phase = t * 10.5;
      const stride = Math.sin(phase) * 0.82 * runAll;
      const bob = Math.abs(Math.sin(phase)) * 0.03 * runAll;

      const armRSwingBase = kf(t, [
        [0, 0.25],
        [2.3, 0.22],
        [2.48, -1.35],
        [2.62, -2.55],
        [2.9, -0.35],
        [3.05, -0.3],
        [3.4, -1.5],
        [4.2, -0.2],
        [6.9, 0.25],
      ]);
      const armRSpread = kf(t, [
        [0, 0.08],
        [2.35, 0.08],
        [2.5, 0.32],
        [2.7, 0.16],
        [3.2, 0.1],
        [3.6, 0.4],
        [4.4, 0.1],
        [6.9, 0.08],
      ]);
      const armRBend = kf(t, [
        [0, -0.1],
        [2.3, -0.1],
        [2.5, -0.35],
        [2.7, -0.1],
        [3.4, -0.55],
        [4.5, -0.1],
        [6.9, -0.1],
      ]);
      const armLSwing = -stride * 0.55 + kf(t, [
        [0, 0.2],
        [3.3, 0.2],
        [3.7, -0.9],
        [4.3, 0.1],
        [6.9, 0.2],
      ]);
      const armLSpread = kf(t, [
        [0, 0.1],
        [3.3, 0.1],
        [3.7, 0.85],
        [4.3, 0.12],
        [6.9, 0.1],
      ]);

      steve.update(
        {
          x: steveX,
          y: steveY,
          z: steveZ,
          yaw,
          face: 'determined',
          lean: 0.32 * runAll + leap * 0.12,
          headPitch: -0.04 + leap * -0.1,
          headYaw: Math.sin(t * 1.2) * 0.04,
          bob,
          squash: 1 + leap * 0.08,
          cape: true,
          armR: { swing: armRSwingBase + (runAll > 0.2 ? -stride * 0.28 : 0), spread: armRSpread, bend: armRBend },
          armL: { swing: armLSwing, spread: armLSpread, bend: 0.15 + leap * 0.3 },
          legL: { swing: stride + leap * 0.5, bend: Math.max(0, -stride) * 0.9 - leap * 1.2, length: 1 - leap * 0.1 },
          legR: { swing: -stride + leap * 0.55, bend: Math.max(0, stride) * 0.9 - leap * 1.25, length: 1 - leap * 0.1 },
        },
        t
      );

      const swordGroup = armor.pieces.sword[0];
      swordGroup.rotation.x = kf(t, [
        [0, -0.3],
        [2.3, -0.3],
        [2.48, -0.1],
        [2.62, 0.55],
        [2.95, -0.25],
        [3.15, -0.2],
        [3.5, 1.05],
        [4.15, 0.15],
        [4.5, -0.3],
        [6.9, -0.3],
      ]);
      swordGroup.rotation.z = -0.18 + slash * 0.08;

      steveLight.position.set(steveX - 0.6, 2.6, steveZ + 1.6);
      steveLight.intensity = 1.35 + open * 1.15 + Math.sin(t * 2.4) * 0.08;
      moonRim.intensity = 0.55 + open * 0.55;

      // ---------------- allay ----------------
      // The allay leads the run: ahead of Steve's shoulder and above his head,
      // so the leap through the seam never reads as the two clipping together.
      const allayX = kf(t, [
        [0, -3.2],
        [2.3, 2.0],
        [3.4, 3.35],
        [4.4, 3.5],
        [6.9, 3.8],
      ]);
      const allayY = 2.15 + Math.sin(t * 2.6) * 0.12 + leap * 0.5;
      const allayZ = kf(t, [
        [0, 1.1],
        [2.3, -2.35],
        [3.4, -3.55],
        [4.4, -4.35],
        [6.9, -5.4],
      ]);
      allay.update(
        {
          x: allayX,
          y: allayY,
          z: allayZ,
          yaw: Math.PI + Math.sin(t * 1.2) * 0.18,
          tilt: -0.16 + Math.sin(t * 3) * 0.06,
          pitch: -0.06 + Math.sin(t * 1.4) * 0.04,
          wing: Math.sin(t * 19) * 0.52,
          scale: 0.9,
          glow: 1 + tear * 0.5,
        },
        t
      );

      // ---------------- the right edge ----------------
      leftPanel.position.x = SEAM_X - panelWidth / 2 - open * 2.4;
      rightPanel.position.x = SEAM_X + panelWidth / 2 + open * 2.4;
      leftFrame.position.x = leftPanel.position.x;
      rightFrame.position.x = rightPanel.position.x;

      // Once the camera steps past the wall, the preview UI is behind us.
      const uiFade = 1 - seg(t, 4.15, 4.9);
      leftPanelMaterial.opacity = uiFade;
      rightPanelMaterial.opacity = uiFade;
      frameMaterial.opacity = uiFade;
      leftPanel.visible = rightPanel.visible = uiFade > 0.004;
      leftFrame.visible = rightFrame.visible = uiFade > 0.004;

      const edgeOpacity = (0.4 + crack * 0.45 + Math.sin(t * 5) * 0.05) * uiFade;
      edgeMaterial.opacity = edgeOpacity;
      const seamFade = 1 - seg(t, 2.72, 3.55);
      seamMaterial.opacity = (0.35 + crack * 0.5) * seamFade;
      seam.scale.x = (1 + crack * 2) * seamFade;
      seam.scale.y = 0.75 + crack * 0.25;
      seam.visible = seamFade > 0.004;
      seamGlow.scale.setScalar((1.1 + crack * 2) * (1 - open * 0.75));
      (seamGlow.material as THREE.SpriteMaterial).opacity = (0.14 + crack * 0.4) * seamFade;
      seamGlow.visible = seamFade > 0.004;
      seamLight.intensity = (crack * 2.4 + open * 0.8) * seamFade;
      worldGlow.scale.setScalar(2.6 + open * 1.6);
      (worldGlow.material as THREE.SpriteMaterial).opacity = (0.08 + open * 0.08) * (1 - seg(t, 4.8, 5.8));
      edgeRingMaterial.opacity = (0.16 + open * 0.25) * uiFade;

      const slashFade = t > 2.52 ? Math.max(0, 1 - (t - 2.52) / 0.55) : 0;
      slashLineMaterial.opacity = slashFade * 0.7;
      slashLine.scale.set(1, 0.55 + slashFade * 0.45, 1);
      (slashGlow.material as THREE.SpriteMaterial).opacity = slashFade * 0.32;
      slashGlow.scale.setScalar(1.4 + slashFade * 1.6);

      const sparkAttribute = slashSpark.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let index = 0; index < sparkAttribute.count; index += 1) {
        const base = index * 3;
        const spread = 0.4 + (1 - slashFade) * 1.1;
        sparkAttribute.setX(index, slashSparkBase[base] * spread * (1 + (index % 5) * 0.12));
        sparkAttribute.setY(index, slashSparkBase[base + 1] * (0.4 + slashFade * 1.4) + (index % 4) * 0.3);
        sparkAttribute.setZ(index, slashSparkBase[base + 2] * spread);
      }
      sparkAttribute.needsUpdate = true;
      (slashSpark.material as THREE.PointsMaterial).opacity = slashFade * 0.8;

      // ---------------- ambient ----------------
      cards.forEach((card, index) => {
        card.mesh.position.y = card.baseY + Math.sin(t * 0.8 + index * 1.4) * 0.07;
        card.mesh.position.x -= t * 0.08;
      });
      dust.rotation.y = t * 0.06;
      (uiGlow.material as THREE.SpriteMaterial).opacity = 0.12 + Math.sin(t * 1.2) * 0.03;

      // ---------------- camera ----------------
      const camX = kf(t, [
        [0, -0.8],
        [2.3, 0.3],
        [3.3, 1.25],
        [4.3, 1.75],
        [5.2, 1.85],
        [6.9, 1.9],
      ]);
      const camY = kf(t, [
        [0, 2.15],
        [2.3, 2.05],
        [3.3, 2.5],
        [4.3, 2.0],
        [5.2, 1.85],
        [6.9, 1.7],
      ]);
      const camZ = kf(t, [
        [0, 7.4],
        [2.3, 5.5],
        [3.3, 4.2],
        [4.3, 1.5],
        [5.2, 0.9],
        [6.9, 0.4],
      ]);
      const lookX = kf(t, [
        [0, 0.2],
        [2.3, 1.9],
        [3.3, 2.2],
        [4.3, 2.1],
        [6.9, 2.05],
      ]);
      const lookY = kf(t, [
        [0, 1.25],
        [2.3, 1.65],
        [3.4, 2.4],
        [4.3, 1.45],
        [5.2, 1.3],
        [6.9, 1.1],
      ]);
      const lookZ = kf(t, [
        [0, -0.8],
        [2.3, -2.3],
        [3.4, -3.2],
        [4.3, -4.2],
        [5.2, -5.0],
        [6.9, -6.3],
      ]);
      camera.position.set(
        camX + Math.sin(t * 0.42) * 0.05,
        camY + Math.sin(t * 1.6) * 0.016,
        camZ
      );
      look.set(lookX, lookY, lookZ);
      camera.lookAt(look);
      camera.rotation.z = Math.sin(t * 0.55) * 0.008 + seg(t, 2.5, 3.2) * 0.028;
      camera.fov = 42 + open * 3 + leap * 1.6;
      camera.updateProjectionMatrix();
    };
  }, []);

  const caption = captionAt(time);
  const tear = Math.max(seg(time, 2.38, 2.6) * 0.2, seg(time, 2.72, 3.45));
  const runFade = 1 - seg(time, 2.3, 2.55);
  const flash = seg(time, 2.5, 2.58) * (1 - seg(time, 2.58, 2.95)) * 0.28;
  const endFlash = seg(time, 6.45, 6.86);

  return (
    <AbsoluteFill style={{ background: '#04060a' }}>
      <ThreeCanvas build={build} cameraFov={42} clearColor="#04060a" />
      <AbsoluteFill
        style={{
          background: 'radial-gradient(circle at 50% 52%, transparent 40%, rgba(0,0,0,0.55) 100%)',
          pointerEvents: 'none',
        }}
      />
      <div className="bd-root">
        <header
          className="bd-top"
          style={{ opacity: 1 - tear, transform: `translateY(${-tear * 70}px)` }}
        >
          <div className="bd-logo">M</div>
          <div className="bd-brand">
            <b>ModCrafting</b>
            <span>EXPORT · 主世界</span>
          </div>
          <div className="bd-crumbs">
            <span>工作台</span>
            <i>/</i>
            <span>导出</span>
            <i>/</i>
            <span className="hot">离开预览</span>
          </div>
          <div className="bd-top-right">
            <span className="bd-chip">PACK · OK</span>
            <span className="bd-chip">1.21.4 · FABRIC</span>
            <span className="bd-chip hot">EXIT →</span>
          </div>
        </header>

        <div
          className="bd-edge"
          style={{ opacity: (0.55 + tear * 0.45) * (1 - seg(time, 3.9, 4.8)) }}
        >
          <span>屏幕右缘</span>
          <i />
          <b>RIGHT EDGE</b>
        </div>

        <div className="bd-log" style={{ opacity: 1 - seg(time, 3.1, 3.6) }}>
          <div className="bd-log-head">
            <span>导出 · 会话 #f3a9</span>
            <small>EXPORT</small>
          </div>
          {[
            ['SAVE', '角色状态已写入', 0.35],
            ['SYNC', '主世界 · 夜晚', 0.85],
            ['EXIT', '从屏幕右缘离开', 1.35],
          ].map(([tag, text, at]) => (
            <div className="bd-log-line" key={tag as string} style={{ opacity: seg(time, at as number, (at as number) + 0.3) }}>
              <i>✓</i>
              <span className="tag">{tag}</span>
              <span className="text">{text}</span>
            </div>
          ))}
        </div>

        {runFade > 0.01 ? (
          <div className="bd-speed" style={{ opacity: runFade * 0.8 }}>
            {Array.from({ length: 9 }).map((_, index) => {
              const progress = (time * 1100 + index * 260) % 2200;
              return (
                <span
                  key={index}
                  style={{
                    left: `${progress - 160}px`,
                    top: `${140 + ((index * 97) % 700)}px`,
                    width: `${70 + (index % 4) * 60}px`,
                    opacity: 0.2 + (index % 3) * 0.14,
                  }}
                />
              );
            })}
          </div>
        ) : null}

        <div className="bd-caption" style={{ opacity: caption.opacity }}>
          {caption.text}
        </div>

        <div className="bd-foot" style={{ opacity: 1 - seg(time, 3.8, 4.6) }}>
          <span className="tag">PACK</span>
          <span>forest_cabin · 128 blocks · 5 items</span>
          <span className="spacer" />
          <span>FPS 30</span>
          <span>DETAIL 64</span>
        </div>

        {flash > 0.001 ? <div className="bd-flash" style={{ opacity: flash }} /> : null}
        {endFlash > 0.001 ? <div className="bd-white" style={{ opacity: endFlash }} /> : null}
      </div>
    </AbsoluteFill>
  );
};
