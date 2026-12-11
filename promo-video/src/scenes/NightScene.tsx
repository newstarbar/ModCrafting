import React, { useCallback } from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  ThreeCanvas,
  addLights,
  createParticles,
  glowSprite,
  shakeCamera,
  type ThreeContext,
} from '../lib/three';
import { createForest } from '../lib/forest';
import { createSteveRig } from '../lib/steve';
import { createAllayRig } from '../lib/allay';
import { attachArmor } from '../lib/armor';
import { createDragonRig } from '../lib/dragon';
import { kf, seg, seeded } from '../lib/math';
import { sparkTexture } from '../lib/textures';
import '../ui/night.css';

const CLASH = 4.1;

const makeMoonTexture = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const halo = ctx.createRadialGradient(256, 256, 60, 256, 256, 250);
  halo.addColorStop(0, 'rgba(206, 228, 255, 0.55)');
  halo.addColorStop(0.34, 'rgba(170, 204, 255, 0.2)');
  halo.addColorStop(1, 'rgba(140, 180, 255, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = '#eef5ff';
  ctx.beginPath();
  ctx.arc(256, 256, 104, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(186, 208, 232, 0.5)';
  [
    [222, 220, 22],
    [286, 288, 17],
    [236, 300, 12],
    [292, 214, 9],
  ].forEach(([x, y, r]) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
};

const CAPTIONS: Array<{ in: number; out: number; text: string }> = [
  { in: 0.55, out: 1.75, text: '它听见了。' },
  { in: 2.05, out: 3.2, text: '躲不掉了。' },
  { in: 3.45, out: 4.32, text: '那就，正面来。' },
  { in: 4.85, out: 5.95, text: '追上去。' },
  { in: 6.05, out: 6.9, text: '在它飞远之前。' },
];

const captionAt = (time: number) => {
  const found = CAPTIONS.find((caption) => time >= caption.in && time <= caption.out);
  if (!found) return { text: '', opacity: 0 };
  return {
    text: found.text,
    opacity: Math.min(seg(time, found.in, found.in + 0.24), 1 - seg(time, found.out - 0.2, found.out)),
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

export const NightScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const build = useCallback((ctx: ThreeContext) => {
    const { scene, camera } = ctx;
    const forest = createForest(scene, {
      night: true,
      seed: 51,
      treeCount: 0,
      framingTrees: false,
      grass: false,
      rays: false,
    });
    if (forest.moon) forest.moon.visible = false;
    scene.background = new THREE.Color('#050b16');
    scene.fog = new THREE.FogExp2('#050b16', 0.017);

    addLights(scene, {
      hemisphere: ['#7d9ec9', '#04060b', 0.55],
      ambient: ['#cfe0ff', 0.2],
    });
    const moonKey = new THREE.DirectionalLight('#bcd8ff', 1.85);
    moonKey.position.set(8, 14, -22);
    scene.add(moonKey);
    const fill = new THREE.DirectionalLight('#89a6c9', 0.55);
    fill.position.set(0, 4, 10);
    scene.add(fill);
    const rim = new THREE.DirectionalLight('#8e7dff', 0.5);
    rim.position.set(-6, 5, -12);
    scene.add(rim);

    /* ------------------------------- sky ------------------------------- */
    const moonTexture = makeMoonTexture();
    const moon = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: moonTexture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      })
    );
    moon.position.set(8.5, 13, -42);
    moon.scale.set(16, 16, 1);
    scene.add(moon);
    const moonHalo = glowSprite('#cfe2ff', 52, 0.3);
    moonHalo.position.set(8.5, 13, -43);
    const moonHaloMaterial = moonHalo.material as THREE.SpriteMaterial;
    moonHaloMaterial.toneMapped = false;
    moonHaloMaterial.fog = false;
    scene.add(moonHalo);

    // Distant tree line, kept wide of the fight lane.
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: '#243239', roughness: 1 });
    const leafMaterial = new THREE.MeshStandardMaterial({ color: '#2d484a', roughness: 0.95 });
    const treeAt = (x: number, z: number, scale: number, spin: number) => {
      const tree = new THREE.Group();
      tree.position.set(x, 0, z);
      tree.scale.setScalar(scale);
      tree.rotation.y = spin;
      tree.add(box(0.6, 4.2, 0.6, trunkMaterial, 0, 2.1, 0));
      tree.add(box(2.6, 1.6, 2.6, leafMaterial, 0, 4.05, 0));
      tree.add(box(1.9, 1.2, 1.9, leafMaterial, 0.65, 4.95, 0.2));
      tree.add(box(1.7, 1.1, 1.7, leafMaterial, -0.6, 4.7, -0.25));
      tree.add(box(1.4, 0.9, 1.4, leafMaterial, 0.1, 5.45, -0.1));
      scene.add(tree);
    };
    [
      [-8.5, -3.2, 1.22, 0.3],
      [15.5, -7.5, 1.36, 1.1],
      [-12.5, -9.5, 1.48, 2.0],
      [17, -13, 1.3, 0.6],
      [-9.5, -17, 1.15, 1.7],
      [16, -21, 1.42, 2.4],
      [-16.5, -22, 1.25, 0.9],
      [-12, 6, 1.05, 0.2],
      [12.5, 7, 1.12, 1.8],
    ].forEach(([x, z, scale, spin]) => treeAt(x, z, scale, spin));

    const random = seeded(19);
    const starCount = 240;
    const starPositions = new Float32Array(starCount * 3);
    for (let index = 0; index < starCount; index += 1) {
      starPositions[index * 3] = (random() - 0.5) * 90;
      starPositions[index * 3 + 1] = 7 + random() * 30;
      starPositions[index * 3 + 2] = -26 - random() * 54;
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const stars = new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({
        map: sparkTexture(),
        color: '#d7e6ff',
        size: 0.5,
        transparent: true,
        opacity: 0.8,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
        fog: false,
      })
    );
    stars.frustumCulled = false;
    scene.add(stars);

    /* ----------------------------- characters ---------------------------- */
    const steve = createSteveRig();
    scene.add(steve.root);
    scene.add(steve.shadow);
    const armor = attachArmor(steve);
    armor.setAll(1);

    const allay = createAllayRig();
    scene.add(allay.root);
    scene.add(allay.shadow);
    scene.add(allay.trail);

    const dragon = createDragonRig();
    scene.add(dragon.root);

    const steveFill = new THREE.PointLight('#cfe3ff', 1.4, 6, 2);
    scene.add(steveFill);
    const steveRim = new THREE.PointLight('#9fc4ff', 1.1, 7, 2);
    scene.add(steveRim);
    const heroGlow = glowSprite('#9fd0ff', 2.2, 0.12);
    scene.add(heroGlow);

    /* ------------------------------- fx ------------------------------- */
    const clashPos = new THREE.Vector3(0.2, 3.7, -1.2);
    const clashGlow = glowSprite('#f3e8ff', 2, 0);
    clashGlow.position.copy(clashPos);
    scene.add(clashGlow);
    const clashPurple = glowSprite('#c084fc', 8, 0);
    clashPurple.position.copy(clashPos);
    scene.add(clashPurple);

    const ringMaterial = new THREE.MeshBasicMaterial({
      color: '#f2e6ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const clashRings = [0, 1].map((index) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.022, 8, 96), ringMaterial.clone());
      ring.position.copy(clashPos);
      ring.rotation.z = -0.4 + index * 0.28;
      if (index === 1) {
        (ring.material as THREE.MeshBasicMaterial).color.set('#c4a0ff');
      }
      scene.add(ring);
      return ring;
    });

    const groundRingMaterial = new THREE.MeshBasicMaterial({
      color: '#bcd8ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const groundRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.03, 8, 96), groundRingMaterial);
    groundRing.rotation.x = -Math.PI / 2;
    groundRing.position.set(0.2, 0.06, 0.45);
    scene.add(groundRing);

    const slashMaterial = new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const slash = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.055, 8, 64, Math.PI * 0.92), slashMaterial);
    slash.position.copy(clashPos);
    slash.rotation.set(-0.85, 0.1, 2.15);
    scene.add(slash);

    const clashShards = createParticles(150, '#ead7ff', 0.13, [1.6, 1.6, 1.6], 91);
    clashShards.position.copy(clashPos);
    scene.add(clashShards);
    const clashShardBase = (
      clashShards.geometry.getAttribute('position') as THREE.BufferAttribute
    ).array.slice() as Float32Array;

    const diveDust = createParticles(90, '#8aa4c8', 0.1, [8, 0.6, 8], 47);
    diveDust.position.set(0.5, 0.25, -1.5);
    scene.add(diveDust);

    const glare = glowSprite('#d9c8ff', 4.5, 0);
    scene.add(glare);

    const camBase = new THREE.Vector3();
    const camLook = new THREE.Vector3();

    camera.position.set(0.4, 2.3, 9.8);

    return (inner: ThreeContext) => {
      const t = inner.time;

      const leap = seg(t, 3.62, 3.96) * (1 - seg(t, 4.3, 4.62));
      const brace = seg(t, 2.25, 2.65) * (1 - seg(t, 3.6, 3.95));
      const hero = seg(t, 4.95, 5.45);
      const breath = Math.sin(t * 1.6) * 0.015;

      const steveY = kf(t, [
        [0, 0],
        [3.55, 0],
        [3.72, 0.06],
        [3.95, 1.28],
        [4.08, 1.46],
        [4.3, 0.9],
        [4.52, 0],
        [6.9, 0],
      ]);
      const steveZ = kf(t, [
        [0, 1.2],
        [1.35, 1.2],
        [1.7, 1.62],
        [2.4, 1.5],
        [3.6, 1.05],
        [4.5, 1.18],
        [6.9, 1.2],
      ]);
      const headYaw = kf(t, [
        [0, 0],
        [1.15, 0],
        [1.5, 0.72],
        [2.0, 0.62],
        [2.35, 0],
        [4.9, 0],
        [5.4, 0.24],
        [6.9, 0.2],
      ]);
      const headPitch = kf(t, [
        [0, -0.34],
        [1.3, -0.12],
        [1.55, -0.52],
        [2.2, -0.3],
        [2.6, -0.12],
        [3.5, -0.08],
        [4.0, -0.4],
        [4.7, -0.05],
        [5.3, -0.48],
        [6.9, -0.4],
      ]);
      const lean = kf(t, [
        [0, 0.03],
        [2.2, 0.02],
        [2.6, -0.14],
        [3.5, -0.1],
        [3.8, 0.16],
        [4.5, -0.18],
        [5.2, 0.04],
        [6.9, 0.02],
      ]);

      const armRSwing = kf(t, [
        [0, 0.05],
        [1.45, 0.05],
        [1.8, -0.42],
        [2.45, -0.9],
        [3.55, -1.0],
        [3.72, -0.45],
        [4.02, -2.5],
        [4.18, -2.6],
        [4.55, -2.4],
        [4.95, -1.5],
        [5.45, -2.55],
        [6.9, -2.58],
      ]);
      const armRSpread = kf(t, [
        [0, 0.06],
        [1.6, 0.08],
        [2.1, 0.34],
        [2.6, 0.2],
        [3.5, 0.18],
        [4.0, 0.3],
        [4.6, 0.26],
        [5.2, 0.14],
        [6.9, 0.1],
      ]);
      const armRBend = kf(t, [
        [0, 0.04],
        [2.3, 0.04],
        [2.7, -0.42],
        [3.5, -0.48],
        [4.0, -0.18],
        [4.6, -0.14],
        [6.9, -0.1],
      ]);
      const armLSwing = kf(t, [
        [0, 0.05],
        [1.6, 0.05],
        [2.2, -0.55],
        [2.8, -0.7],
        [3.5, -0.62],
        [3.8, 0.4],
        [4.4, 0.2],
        [5.2, -0.72],
        [6.9, -0.68],
      ]);
      const armLSpread = kf(t, [
        [0, 0.08],
        [1.9, 0.08],
        [2.3, 0.42],
        [3.4, 0.5],
        [3.9, 0.26],
        [4.5, 0.2],
        [5.2, 0.38],
        [6.9, 0.34],
      ]);

      const crouch = Math.max(brace * 0.55, seg(t, 4.4, 4.62) * (1 - seg(t, 4.75, 5.1)));
      steve.update(
        {
          x: 0,
          y: steveY,
          z: steveZ,
          yaw: Math.PI,
          face: 'determined',
          lean,
          headPitch,
          headYaw,
          bob: breath + Math.abs(Math.sin(t * 1.2)) * 0.006,
          squash: 1 - crouch * 0.08 + leap * 0.06,
          cape: true,
          armR: { swing: armRSwing, spread: armRSpread, bend: armRBend },
          armL: { swing: armLSwing, spread: armLSpread, bend: 0.12 + brace * 0.2 },
          legL: {
            swing: -0.05 + crouch * 0.28 + leap * 0.42,
            bend: crouch * 0.6 - leap * 1.15,
            length: 1 - leap * 0.08,
          },
          legR: {
            swing: 0.06 - crouch * 0.2 + leap * 0.5,
            bend: crouch * 0.5 - leap * 1.2,
            length: 1 - leap * 0.08,
          },
        },
        t
      );

      const swordGroup = armor.pieces.sword[0];
      const gripHold = seg(t, 3.78, 3.94) * (1 - seg(t, 6.75, 6.95));
      swordGroup.rotation.x = 0.06 + gripHold * -(armRSwing + armRBend);
      swordGroup.rotation.z = -0.08 + gripHold * -0.16 + hero * 0.04;

      steveFill.position.set(0.2, 2.3, steveZ + 1.3);
      steveFill.intensity = 1.15 + brace * 0.35 + hero * 0.25;
      steveRim.position.set(0.5, 3.1, steveZ - 2.2);
      steveRim.intensity = 0.9 + brace * 0.4 + hero * 0.3;
      heroGlow.position.set(0, 1.55, steveZ - 0.1);
      (heroGlow.material as THREE.SpriteMaterial).opacity = 0.07 + hero * 0.07;

      /* ------------------------------ allay ------------------------------ */
      const hide = seg(t, 1.35, 1.9) * (1 - seg(t, 4.7, 5.15));
      const orbit = t - 5.1;
      const allayX = kf(t, [
        [0, 1.25],
        [1.35, 1.4],
        [1.8, -1.2],
        [3.9, -1.0],
        [4.5, -1.35],
        [5.0, -1.25],
        [6.9, -1.0],
      ]) + (orbit > 0 ? Math.sin(orbit * 2.4) * 0.45 * seg(orbit, 0, 0.5) : 0);
      const allayY = 1.9 + Math.sin(t * 2.4) * 0.12 - hide * 0.35 + leap * 0.15 + (orbit > 0 ? Math.abs(Math.sin(orbit * 2.2)) * 0.35 : 0);
      const allayZ = kf(t, [
        [0, 0.75],
        [1.4, 0.9],
        [1.85, 1.35],
        [4.3, 1.15],
        [4.9, 0.8],
        [5.6, 0.35],
        [6.9, 0.25],
      ]);
      const allayYaw = Math.atan2(-allayX, 1.2 - allayZ);
      allay.update(
        {
          x: allayX,
          y: allayY,
          z: allayZ,
          yaw: allayYaw + Math.sin(t * 1.7) * 0.14,
          tilt: Math.sin(t * 2.1) * 0.08 - hide * 0.15,
          pitch: Math.sin(t * 2.6 + 0.5) * 0.04,
          wing: Math.sin(t * (14 + brace * 8)) * (0.5 + brace * 0.3),
          scale: 0.9,
          glow: 1 + seg(t, CLASH, CLASH + 0.3) * 0.9,
        },
        t
      );

      /* ------------------------------ dragon ----------------------------- */
      const dragonX = kf(t, [
        [0, -22],
        [0.6, -12],
        [1.2, -2],
        [1.8, 8],
        [2.3, 11],
        [2.8, 9.5],
        [3.2, 8.2],
        [3.6, 7],
        [4.0, 5.9],
        [4.1, 5.5],
        [4.45, 6.8],
        [5.0, 9.5],
        [5.5, 11.5],
        [6.0, 12.5],
        [6.5, 11.5],
        [6.9, 10.3],
      ]);
      const dragonY = kf(t, [
        [0, 10.8],
        [1.2, 10.2],
        [2.2, 8.8],
        [2.8, 7.2],
        [3.3, 5.6],
        [3.7, 4.4],
        [4.0, 3.5],
        [4.1, 3.2],
        [4.45, 5.0],
        [5.0, 7.2],
        [5.5, 9.6],
        [6.0, 11.8],
        [6.5, 12.6],
        [6.9, 12.5],
      ]);
      const dragonZ = kf(t, [
        [0, -29],
        [1.2, -26],
        [2.2, -19],
        [2.8, -14],
        [3.3, -10],
        [3.7, -7.4],
        [4.0, -6.0],
        [4.1, -5.7],
        [4.45, -7.5],
        [5.0, -12.5],
        [5.5, -19],
        [6.0, -29],
        [6.5, -33],
        [6.9, -36.5],
      ]);
      const dragonYaw = kf(t, [
        [0, 1.56],
        [1.8, 1.62],
        [2.4, 1.2],
        [2.9, 0.2],
        [3.3, -0.5],
        [3.7, -0.88],
        [4.0, -1.0],
        [4.1, -1.04],
        [4.45, -0.55],
        [5.0, 0.15],
        [5.5, 0.8],
        [6.0, 1.25],
        [6.5, 1.5],
        [6.9, 1.62],
      ]);
      const dragonScale = kf(t, [
        [0, 2.15],
        [2.4, 2.2],
        [3.4, 2.3],
        [4.1, 2.3],
        [4.6, 2.35],
        [5.5, 2.2],
        [6.9, 2.02],
      ]);
      const dive = seg(t, 2.7, 3.5) * (1 - seg(t, 4.1, 4.55));
      const recoil = seg(t, 4.12, 4.6);
      const roar = seg(t, 3.65, 4.06);
      const flapAmount =
        0.3 +
        Math.sin(t * 3.1) * 0.13 +
        dive * 0.18 +
        seg(t, 4.5, 4.9) * 0.35 +
        (seg(t, 5.0, 6.9) > 0 ? Math.sin(t * 4.2) * 0.22 + 0.25 : 0);
      const jawAmount = kf(t, [
        [0, 0.05],
        [2.4, 0.12],
        [3.0, 0.32],
        [3.7, 0.62],
        [4.05, 0.82],
        [4.4, 0.72],
        [4.9, 0.3],
        [5.6, 0.12],
        [6.9, 0.08],
      ]);

      dragon.update(
        {
          x: dragonX,
          y: dragonY,
          z: dragonZ,
          yaw: dragonYaw,
          scale: dragonScale,
          flap: flapAmount,
          fold: dive * 0.55,
          neckPitch: kf(t, [
            [0, -0.3],
            [2.2, -0.05],
            [2.8, 0.4],
            [3.3, 0.9],
            [3.8, 1.25],
            [4.1, 1.35],
            [4.5, 0.7],
            [4.9, -0.5],
            [5.5, -0.2],
            [6.9, -0.12],
          ]),
          neckYaw: Math.sin(t * 0.9) * 0.12,
          headPitch: kf(t, [
            [0, -0.1],
            [3.4, 0.12],
            [4.1, 0.25],
            [4.5, 0.0],
            [4.9, -0.18],
            [6.9, -0.1],
          ]),
          headYaw: Math.sin(t * 1.1) * 0.09,
          jaw: jawAmount,
          tailAmp: 0.6 + dive * 0.6 + recoil * 0.4,
          tailLift: -0.2 + recoil * -0.45 - dive * 0.1,
          tailYaw: Math.sin(t * 1.2) * 0.3,
          bodyPitch: kf(t, [
            [0, 0.02],
            [2.4, 0.04],
            [3.3, 0.15],
            [4.1, 0.22],
            [4.45, -0.38],
            [5.2, -0.2],
            [6.0, -0.05],
            [6.9, 0],
          ]),
          bodyRoll: kf(t, [
            [0, -0.14],
            [1.6, -0.24],
            [2.4, 0.18],
            [3.2, 0.12],
            [3.8, -0.06],
            [4.1, 0],
            [4.6, -0.28],
            [5.6, -0.32],
            [6.4, -0.18],
            [6.9, -0.08],
          ]),
          legTuck: 0.2 + dive * 0.35 + recoil * 0.4,
          glow: 0.5 + dive * 0.35 + roar * 0.4 + recoil * 0.25,
        },
        t
      );

      /* -------------------------------- fx -------------------------------- */
      const clash = seg(t, CLASH - 0.06, CLASH + 0.04) * (1 - seg(t, CLASH + 0.04, CLASH + 0.5));
      (clashGlow.material as THREE.SpriteMaterial).opacity = clash * 0.6;
      clashGlow.scale.setScalar(1.5 + clash * 9);
      (clashPurple.material as THREE.SpriteMaterial).opacity = clash * 0.4;
      clashPurple.scale.setScalar(3 + clash * 10);

      clashRings.forEach((ring, index) => {
        const start = CLASH + index * 0.03;
        const p = seg(t, start, start + 0.26);
        const fade = 1 - seg(t, start + 0.04, start + 0.3);
        ring.scale.setScalar(0.4 + p * (3.4 + index * 1.4));
        (ring.material as THREE.MeshBasicMaterial).opacity = fade * 0.5;
        ring.visible = p > 0.001 && fade > 0.001;
      });

      const groundP = seg(t, CLASH + 0.02, CLASH + 0.58);
      groundRing.scale.setScalar(0.5 + groundP * 4.5);
      groundRingMaterial.opacity = (1 - groundP) * 0.38;

      const slashP = seg(t, CLASH - 0.1, CLASH + 0.24);
      slash.scale.setScalar(0.5 + slashP * 1.9);
      const slashFade = seg(t, CLASH - 0.1, CLASH + 0.02) * (1 - seg(t, CLASH + 0.02, CLASH + 0.3));
      slashMaterial.opacity = slashFade * 0.85;
      slash.visible = slashFade > 0.001;

      const sparkAttribute = clashShards.geometry.getAttribute('position') as THREE.BufferAttribute;
      const shardScale = 0.25 + clash * 4.4;
      for (let index = 0; index < sparkAttribute.count; index += 1) {
        const base = index * 3;
        sparkAttribute.setX(index, clashShardBase[base] * shardScale);
        sparkAttribute.setY(index, clashShardBase[base + 1] * shardScale + clash * 0.8);
        sparkAttribute.setZ(index, clashShardBase[base + 2] * shardScale);
      }
      sparkAttribute.needsUpdate = true;
      (clashShards.material as THREE.PointsMaterial).opacity = clash * 0.95;

      const dustP = seg(t, 2.8, 4.0);
      diveDust.scale.set(1 + dustP * 1.8, 1 + dustP * 0.6, 1 + dustP * 1.8);
      (diveDust.material as THREE.PointsMaterial).opacity = dustP * (1 - seg(t, 4.1, 4.8)) * 0.4;

      const glareP = seg(t, 3.7, 4.02) * (1 - seg(t, 4.06, 4.4));
      const headWorld = new THREE.Vector3();
      dragon.parts.head.getWorldPosition(headWorld);
      glare.position.copy(headWorld);
      (glare.material as THREE.SpriteMaterial).opacity = glareP * 0.3;
      glare.scale.setScalar(2.5 + glareP * 2.5);

      /* ------------------------------ camera ------------------------------ */
      const camX = kf(t, [
        [0, 0.4],
        [2.5, 0.6],
        [4.0, 0.4],
        [5.2, 0.9],
        [6.9, 2.0],
      ]);
      const camY = kf(t, [
        [0, 2.3],
        [2.8, 2.2],
        [4.0, 2.2],
        [4.6, 2.35],
        [5.4, 2.45],
        [6.9, 2.5],
      ]);
      const camZ = kf(t, [
        [0, 9.8],
        [2.6, 9.4],
        [3.8, 8.9],
        [4.5, 9.2],
        [5.4, 10.4],
        [6.9, 12.2],
      ]);
      const lookX = kf(t, [
        [0, 0],
        [1.5, 0.5],
        [2.6, 1.2],
        [3.4, 3.0],
        [4.0, 2.4],
        [4.6, 3.5],
        [5.2, 4.5],
        [6.0, 6.0],
        [6.9, 8.0],
      ]);
      const lookY = kf(t, [
        [0, 4.3],
        [1.5, 5.2],
        [2.6, 4.6],
        [3.4, 3.8],
        [4.0, 4.4],
        [4.6, 4.2],
        [5.2, 6.4],
        [6.0, 8.8],
        [6.9, 8.8],
      ]);
      const lookZ = kf(t, [
        [0, -10],
        [1.5, -12],
        [2.6, -8],
        [3.4, -4],
        [4.0, -2.5],
        [4.6, -5],
        [5.2, -12],
        [6.0, -22],
        [6.9, -27],
      ]);
      camBase.set(camX, camY + Math.sin(t * 1.5) * 0.01, camZ);
      camLook.set(lookX, lookY, lookZ);
      const shake =
        seg(t, 2.7, 3.0) * (1 - seg(t, 3.3, 3.7)) * 0.02 +
        seg(t, 3.5, 3.8) * (1 - seg(t, 4.2, 4.4)) * 0.045 +
        seg(t, CLASH - 0.03, CLASH) * (1 - seg(t, CLASH, CLASH + 0.42)) * 0.1;
      shakeCamera(camera, camBase, camLook, t, shake);
      camera.rotation.z +=
        seg(t, 2.1, 3.4) * 0.03 +
        seg(t, 4.9, 5.5) * 0.015 -
        seg(t, 5.9, 6.9) * 0.02;
      camera.fov = 42 + dive * 3 + seg(t, 5.6, 6.9) * 6;
      camera.updateProjectionMatrix();
    };
  }, []);

  const caption = captionAt(time);
  const clashFlash =
    seg(time, CLASH - 0.04, CLASH + 0.02) * (1 - seg(time, CLASH + 0.02, CLASH + 0.18)) * 0.92;
  const fadeIn = 1 - seg(time, 0, 0.5);
  const fadeOut = seg(time, 6.88, 6.995);

  return (
    <AbsoluteFill style={{ background: '#050b16' }}>
      <ThreeCanvas build={build} cameraFov={42} clearColor="#050b16" />
      <AbsoluteFill className="ns-vignette" />
      <div className="ns-root">
        <div className="ns-bar top" />
        <div className="ns-bar bottom" />
        <div className="ns-title" style={{ opacity: seg(time, 0.7, 1.3) * (1 - seg(time, 3.1, 3.7)) }}>
          <span>主世界 · 夜晚</span>
          <i />
          <b>OVERWORLD / NIGHT</b>
        </div>
        <div className="ns-caption" style={{ opacity: caption.opacity }}>
          {caption.text}
        </div>
        {clashFlash > 0.001 ? <div className="ns-flash" style={{ opacity: clashFlash }} /> : null}
        <div className="ns-streak" style={{ opacity: clashFlash * 0.8 }} />
        <div className="ns-fade white" style={{ opacity: fadeIn }} />
        <div className="ns-fade black" style={{ opacity: fadeOut }} />
      </div>
    </AbsoluteFill>
  );
};
