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
import { panelTexture } from '../lib/textures';
import { clamp01, easeOutBack, kf, lerp, seg } from '../lib/math';
import { labelTexture, stageFloorTexture } from '../lib/stage';
import { ForgeUI } from '../ui/ForgeUI';

const PIECE_WINDOWS: Array<[number, number]> = [
  [1.05, 1.45],
  [1.68, 2.08],
  [2.3, 2.7],
  [2.92, 3.32],
  [4.2, 4.62],
];

const CAPTIONS: Array<{ in: number; out: number; text: string }> = [
  { in: 0.7, out: 2.2, text: '先来一套，真正能打的。' },
  { in: 2.35, out: 4.0, text: '每一块甲片，都按 64 像素重新锻过。' },
  { in: 4.15, out: 5.45, text: '还有一把，配得上它的剑。' },
  { in: 5.7, out: 7.25, text: '这次，轮到我们了。' },
  { in: 7.55, out: 9.7, text: '从屏幕右侧，出去。' },
];

const captionAt = (time: number) => {
  const found = CAPTIONS.find((caption) => time >= caption.in && time <= caption.out);
  if (!found) return { text: '', opacity: 0 };
  const opacity = Math.min(seg(time, found.in, found.in + 0.32), 1 - seg(time, found.out - 0.28, found.out));
  return { text: found.text, opacity };
};

const standard = (options: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.2, ...options });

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

export const ForgeScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const build = useCallback((ctx: ThreeContext) => {
    const { scene, camera } = ctx;
    scene.background = new THREE.Color('#05060a');
    scene.fog = new THREE.FogExp2('#05060a', 0.04);

    addLights(scene, {
      hemisphere: ['#ffd9a0', '#0b0a12', 0.55],
      ambient: ['#ffe8c8', 0.26],
    });

    const key = new THREE.DirectionalLight('#ffcf8a', 2.3);
    key.position.set(4, 6, 6);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#4d9fff', 1.6);
    rim.position.set(-5, 4, -7);
    scene.add(rim);
    const back = new THREE.DirectionalLight('#a855f7', 0.75);
    back.position.set(0, 5, -8);
    scene.add(back);
    const fill = new THREE.DirectionalLight('#ffe6c0', 0.85);
    fill.position.set(-4, 3, 5);
    scene.add(fill);

    /* ------------------------------- stage ------------------------------- */
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 12),
      new THREE.MeshBasicMaterial({
        map: stageFloorTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.96,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.004;
    scene.add(floor);

    const amberRimMaterial = new THREE.MeshBasicMaterial({
      color: '#ffcf5c',
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const amberRim = new THREE.Mesh(new THREE.RingGeometry(3.9, 3.98, 128), amberRimMaterial);
    amberRim.rotation.x = -Math.PI / 2;
    amberRim.position.y = 0.018;
    scene.add(amberRim);

    const cyanRimMaterial = amberRimMaterial.clone();
    cyanRimMaterial.color = new THREE.Color('#7fe6ff');
    cyanRimMaterial.opacity = 0.16;
    const cyanRim = new THREE.Mesh(new THREE.RingGeometry(2.62, 2.68, 96), cyanRimMaterial);
    cyanRim.rotation.x = -Math.PI / 2;
    cyanRim.position.y = 0.02;
    scene.add(cyanRim);

    // Rune rings around the smith.
    const runeRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.42, 0.016, 6, 96),
      new THREE.MeshBasicMaterial({
        color: '#ffcf5c',
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    runeRing.rotation.x = Math.PI / 2;
    runeRing.position.y = 0.035;
    scene.add(runeRing);
    const innerRune = new THREE.Mesh(
      new THREE.TorusGeometry(1.1, 0.008, 6, 96),
      new THREE.MeshBasicMaterial({
        color: '#7fe6ff',
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    innerRune.rotation.x = Math.PI / 2;
    innerRune.position.y = 0.04;
    scene.add(innerRune);

    // Holographic gyroscope behind the character.
    const gyro: THREE.Mesh[] = [];
    [
      { radius: 1.55, color: '#ffcf5c', opacity: 0.3, x: 1.15, z: 0.2 },
      { radius: 1.78, color: '#7fe6ff', opacity: 0.22, x: 1.4, z: -0.5 },
      { radius: 1.3, color: '#c18df2', opacity: 0.18, x: 0.8, z: 1.1 },
    ].forEach((spec) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(spec.radius, 0.009, 6, 120),
        new THREE.MeshBasicMaterial({
          color: spec.color,
          transparent: true,
          opacity: spec.opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      ring.position.set(0, 1.5, -0.9);
      ring.rotation.set(spec.x, 0, spec.z);
      scene.add(ring);
      gyro.push(ring);
    });

    /* ------------------------------ backdrop ----------------------------- */
    const panelSpecs: Array<[string, string, string, number, number, number, number, number]> = [
      ['recipe', '配方', '#ffcf5c', -4.8, 3.0, -5.4, 0.2, 0.16],
      ['model', '属性', '#7fe6ff', 4.8, 3.35, -5.5, -0.22, 0.14],
      ['gui', '界面', '#ffcf5c', 1.9, 5.2, -6.4, -0.1, 0.1],
    ];
    const floatPanels = panelSpecs.map(([keyName, title, accent, x, y, z, rotation, opacity]) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.5, 2.25),
        new THREE.MeshBasicMaterial({
          map: panelTexture(keyName, title, accent),
          transparent: true,
          opacity,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      mesh.position.set(x, y, z);
      mesh.rotation.y = rotation;
      scene.add(mesh);
      return { mesh, baseY: y };
    });

    const backdropWarm = glowSprite('#ff9d3c', 11, 0.11);
    backdropWarm.position.set(0, 3.2, -5.6);
    scene.add(backdropWarm);
    const backdropCool = glowSprite('#2c6fa8', 6, 0.12);
    backdropCool.position.set(4.2, 2.4, -5.0);
    scene.add(backdropCool);

    // Anvil.
    const pillarMaterial = standard({ color: '#17141c', metalness: 0.5, roughness: 0.55 });
    const slotMaterial = new THREE.MeshBasicMaterial({
      color: '#ffcf5c',
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const anvil = new THREE.Group();
    anvil.position.set(-1.8, 0, -0.35);
    scene.add(anvil);
    anvil.add(box(0.68, 0.18, 0.56, pillarMaterial, 0, 0.09, 0));
    anvil.add(box(0.5, 0.3, 0.4, pillarMaterial, 0, 0.36, 0));
    anvil.add(box(0.72, 0.14, 0.46, standard({ color: '#232028', metalness: 0.62, roughness: 0.4 }), 0, 0.57, 0));
    const horn = new THREE.Mesh(
      new THREE.ConeGeometry(0.1, 0.46, 8),
      standard({ color: '#232028', metalness: 0.62, roughness: 0.4 })
    );
    horn.position.set(0.5, 0.57, 0);
    horn.rotation.z = -Math.PI / 2;
    anvil.add(horn);
    anvil.add(box(0.34, 0.025, 0.02, slotMaterial, 0, 0.41, 0.21));
    const anvilGlow = glowSprite('#ff9d3c', 1.1, 0.2);
    anvilGlow.position.set(0.1, 0.62, 0.15);
    anvil.add(anvilGlow);

    /* --------------------------- material grid --------------------------- */
    const grid = new THREE.Group();
    grid.position.set(-1.8, 2.28, -0.85);
    grid.scale.setScalar(0.82);
    scene.add(grid);
    const gridFrame = new THREE.Mesh(
      new THREE.PlaneGeometry(1.16, 1.16),
      new THREE.MeshBasicMaterial({
        color: '#ffcf5c',
        transparent: true,
        opacity: 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    grid.add(gridFrame);
    const gridLines = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(1.16, 1.16)),
      new THREE.LineBasicMaterial({
        color: '#ffcf5c',
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      })
    );
    grid.add(gridLines);
    [-0.36, 0, 0.36].forEach((offset) => {
      const v = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(offset, -0.56, 0.01),
          new THREE.Vector3(offset, 0.56, 0.01),
        ]),
        new THREE.LineBasicMaterial({ color: '#ffcf5c', transparent: true, opacity: 0.14, depthWrite: false })
      );
      grid.add(v);
      const h = new THREE.LineSegments(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-0.56, offset, 0.01),
          new THREE.Vector3(0.56, offset, 0.01),
        ]),
        new THREE.LineBasicMaterial({ color: '#ffcf5c', transparent: true, opacity: 0.14, depthWrite: false })
      );
      grid.add(h);
    });

    const cubeColors = [
      '#ffb347', '#ffb347', '#ffb347',
      '#7fe6ff', '#d6f8ff', '#7fe6ff',
      '#c18df2', '#a855f7', '#ffd27a',
    ];
    const gridCubes = cubeColors.map((color, index) => {
      const cube = new THREE.Mesh(
        new THREE.BoxGeometry(0.15, 0.15, 0.15),
        standard({
          color,
          emissive: color,
          emissiveIntensity: 1.35,
          metalness: 0.3,
          roughness: 0.35,
          transparent: true,
          opacity: 0.94,
        })
      );
      const column = index % 3;
      const row = Math.floor(index / 3);
      cube.position.set(-0.36 + column * 0.36, 0.3 - row * 0.36, 0);
      grid.add(cube);
      return cube;
    });

    const gridBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.6, 2.2, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#ffcf5c',
        transparent: true,
        opacity: 0.06,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    gridBeam.position.set(-1.8, 1.1, -0.8);
    scene.add(gridBeam);

    /* ------------------------------ characters --------------------------- */
    const steve = createSteveRig();
    scene.add(steve.root);
    scene.add(steve.shadow);
    const armor = attachArmor(steve);

    const allay = createAllayRig();
    scene.add(allay.root);
    scene.add(allay.shadow);
    scene.add(allay.trail);

    const steveLight = new THREE.PointLight('#ffcf8a', 2, 7, 2);
    steveLight.position.set(0, 2.2, 1.6);
    scene.add(steveLight);
    const swordLight = new THREE.PointLight('#bdf4ff', 0, 5, 2);
    scene.add(swordLight);

    /* ------------------------------- effects ----------------------------- */
    const dust = createParticles(130, '#ffd27a', 0.055, [7, 5, 5], 37);
    dust.position.set(0, 2.6, -1.2);
    scene.add(dust);

    const sparkBurst = createParticles(80, '#ffe1a6', 0.06, [1.5, 1.6, 1.5], 11);
    sparkBurst.position.set(0, 1.3, 0.3);
    scene.add(sparkBurst);

    const pieceFlash = glowSprite('#ffe9b8', 2, 0);
    pieceFlash.position.set(0, 1.2, 0.6);
    scene.add(pieceFlash);

    const swordBeamMaterial = new THREE.MeshBasicMaterial({
      color: '#d6f8ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const swordBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.5, 3.6, 20, 1, true),
      swordBeamMaterial
    );
    swordBeam.position.set(0, 3.0, 0.75);
    scene.add(swordBeam);

    const ringMaterials: THREE.MeshBasicMaterial[] = [];
    const rings = PIECE_WINDOWS.map((_, index) => {
      const material = new THREE.MeshBasicMaterial({
        color: index === 4 ? '#7fe6ff' : '#ffcf5c',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      ringMaterials.push(material);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1.0, 64), material);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.045;
      scene.add(ring);
      return ring;
    });

    const raiseBurst = glowSprite('#d6f8ff', 1.4, 0);
    raiseBurst.position.set(0, 2.1, 0.4);
    scene.add(raiseBurst);

    const heroLabel = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: labelTexture('龙裔 · 全套', 'NETHERITE+ · 64PX', '#ffcf5c'),
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    heroLabel.scale.set(1.82, 0.78, 1);
    heroLabel.position.set(0, 2.62, 0.2);
    scene.add(heroLabel);

    camera.position.set(0.15, 2.05, 7.0);
    camera.lookAt(0, 1.25, 0.4);
    camera.fov = 42;
    camera.updateProjectionMatrix();

    const look = new THREE.Vector3();

    return (inner: ThreeContext) => {
      const t = inner.time;
      armor.update(t);

      const amounts = PIECE_WINDOWS.map(([start, end]) => easeOutBack(seg(t, start, end)));
      armor.show('helmet', amounts[0]);
      armor.show('chest', amounts[1]);
      armor.show('legs', amounts[2]);
      armor.show('boots', amounts[3]);
      armor.show('sword', amounts[4]);

      const finishPulses = PIECE_WINDOWS.map(([, end]) =>
        t >= end ? Math.max(0, 1 - (t - end) / 0.38) : 0
      );
      const flashStrength = Math.max(...finishPulses) * (t < 4.9 ? 0.62 : 1);

      // ---------------- Steve ----------------
      const walking = seg(t, 7.75, 8.15) * (1 - seg(t, 9.7, 10));
      const walkPhase = (t - 7.6) * 8.6;
      const stride = Math.sin(walkPhase) * 0.72 * walking;
      const steveX = kf(t, [
        [0, 0],
        [7.4, 0],
        [9.1, 0.72],
        [9.9, 1.32],
      ]);
      const steveYaw = kf(t, [
        [0, 0.14],
        [7.2, 0.14],
        [7.85, 1.36],
        [9.9, 1.42],
      ]);
      const landBounce = Math.max(...finishPulses) * 0.025;
      const bob = Math.abs(Math.sin(walkPhase)) * 0.028 * walking + Math.sin(t * 2.1) * 0.008 + landBounce;

      const armRSwing = kf(t, [
        [0, 0.06],
        [4.45, 0.06],
        [4.68, -0.62],
        [4.98, -2.58],
        [5.3, -2.5],
        [5.62, -0.95],
        [6.08, -0.52],
        [7.0, -0.46],
        [7.35, -0.14],
        [7.9, 0.05],
        [9.9, 0.05],
      ]) + stride * 0.15;
      const armRSpread = kf(t, [
        [0, 0.06],
        [4.65, 0.06],
        [4.9, 0.32],
        [5.05, 0.16],
        [5.35, 0.18],
        [5.62, 0.34],
        [6.1, 0.3],
        [7.3, 0.26],
        [7.9, 0.08],
        [9.9, 0.08],
      ]);
      const armRBend = kf(t, [
        [0, 0.04],
        [4.8, 0.04],
        [5.05, -0.12],
        [5.35, -0.06],
        [5.7, -0.1],
        [9.9, -0.05],
      ]);

      // Keep the greatsword upright in the hero hold instead of pointing at
      // the camera when the arm is raised.
      const gripHold = seg(t, 4.6, 4.74) * (1 - seg(t, 7.3, 7.72));
      const swordGroup = armor.pieces.sword[0];
      const carryTilt = seg(t, 7.55, 8.1) * (1 - seg(t, 9.6, 10));
      swordGroup.rotation.x =
        0.06 + gripHold * -(armRSwing + armRBend) - carryTilt * 0.95;
      const raiseLean = seg(t, 4.82, 5.16) * (1 - seg(t, 5.24, 5.62)) * 0.24;
      swordGroup.rotation.z =
        -0.07 + gripHold * -0.16 - carryTilt * 0.18 + raiseLean;

      const armLSwing = kf(t, [
        [0, 0.05],
        [1.0, 0.05],
        [1.3, -0.32],
        [3.4, -0.32],
        [3.85, 0.05],
        [5.1, 0.05],
        [5.4, 0.14],
        [7.2, 0.14],
        [7.8, 0.08],
        [9.9, 0.08],
      ]) - stride * 0.6;
      const armLSpread = kf(t, [
        [0, 0.08],
        [1.25, 0.34],
        [3.3, 0.34],
        [3.85, 0.08],
        [5.25, 0.08],
        [5.6, 0.24],
        [7.2, 0.24],
        [7.75, 0.12],
        [9.9, 0.12],
      ]);
      const armLBend = kf(t, [
        [0, 0.02],
        [5.25, 0.02],
        [5.7, 0.1],
        [7.2, 0.1],
        [7.75, 0.12],
        [9.9, 0.08],
      ]);

      const headPitch = kf(t, [
        [0, -0.02],
        [1.1, 0.26],
        [3.4, 0.26],
        [3.85, 0],
        [4.4, -0.16],
        [5.1, -0.06],
        [5.4, -0.2],
        [7.1, -0.16],
        [7.6, 0],
        [9.9, 0],
      ]);
      const headYaw = kf(t, [
        [0, 0.1],
        [3.4, 0.1],
        [4.1, 0],
        [5.2, 0],
        [7.4, 0],
        [8.0, 0.28],
        [9.9, 0.28],
      ]);

      const face = t < 5.2 ? 'neutral' : 'determined';

      steve.update(
        {
          x: steveX,
          y: 0,
          z: 0.72,
          yaw: steveYaw + Math.sin(t * 0.7) * 0.025,
          face,
          lean: -0.02 - 0.05 * seg(t, 5.3, 5.8) + (landBounce > 0 ? Math.sin(t * 30) * 0.012 : 0),
          headPitch,
          headYaw,
          bob,
          squash: 1 - Math.max(...finishPulses) * 0.05,
          cape: t > 4.55,
          armR: { swing: armRSwing, spread: armRSpread, bend: armRBend },
          armL: { swing: armLSwing, spread: armLSpread, bend: armLBend },
          legL: { swing: stride, bend: Math.max(0, -stride) * 0.4 },
          legR: { swing: -stride, bend: Math.max(0, stride) * 0.4 },
        },
        t
      );

      steve.shadow.position.set(steveX, 0.012, 0.72);
      steveLight.position.set(steveX + 0.6, 2.5, 1.7);
      steveLight.intensity = 1.7 + flashStrength * 3.2 + Math.sin(t * 2.4) * 0.08;

      swordLight.position.set(steveX + 0.1, 1.6, 0.9);
      swordLight.intensity = 0.9 + flashStrength * 2.0;
      pieceFlash.position.set(steveX, 1.15, 0.7);
      (pieceFlash.material as THREE.SpriteMaterial).opacity = flashStrength * 0.38;
      pieceFlash.scale.setScalar(1.4 + (1 - flashStrength) * 1.4);

      // Sword formation beam.
      const beamIn = seg(t, 4.24, 4.4) * (1 - seg(t, 4.6, 4.95));
      swordBeamMaterial.opacity = beamIn * 0.22;
      swordBeam.position.x = steveX;
      swordBeam.scale.setScalar(0.9 + beamIn * 0.2);

      // ---------------- allay ----------------
      const hero = seg(t, 5.35, 5.85) * (1 - seg(t, 7.2, 7.6));
      const orbitAngle = t * 1.55;
      // Hover on Steve's sword-free side, a full wing away from the pauldron.
      const hoverX = steveX - 1.0 + Math.sin(t * 1.6) * 0.07;
      const hoverY = 1.5 + Math.sin(t * 2.5) * 0.1;
      const hoverZ = 0.95;
      const allayX = lerp(hoverX, steveX + Math.cos(orbitAngle) * 1.4, hero);
      const allayY = lerp(hoverY, 1.8 + Math.sin(orbitAngle * 1.8) * 0.22, hero) + flashStrength * 0.12;
      const allayZ = lerp(hoverZ, 0.72 + Math.sin(orbitAngle) * 1.4, hero);
      const lookYaw = Math.atan2(steveX - allayX, 0.72 - allayZ);
      allay.update(
        {
          x: allayX,
          y: allayY,
          z: allayZ,
          yaw: lerp(lookYaw, -orbitAngle, hero * 0.55) + Math.sin(t * 1.2) * 0.1,
          tilt: Math.sin(t * 2.4) * 0.08 - hero * 0.18,
          pitch: Math.sin(t * 1.7) * 0.04,
          wing: Math.sin(t * 18) * (0.48 + hero * 0.2) + flashStrength * 0.2,
          scale: 0.9,
          glow: 0.8 + flashStrength * 0.6,
        },
        t
      );

      // ---------------- effects ----------------
      const raise = t > 4.82 && t < 5.62 ? Math.sin(Math.PI * clamp01((t - 4.82) / 0.8)) : 0;
      (raiseBurst.material as THREE.SpriteMaterial).opacity = raise * 0.5;
      raiseBurst.scale.setScalar(1.1 + raise * 3.4);
      raiseBurst.position.set(steveX, 2.1, 0.45);

      rings.forEach((ring, index) => {
        const finish = PIECE_WINDOWS[index][1];
        const p = t >= finish ? clamp01((t - finish) / 0.9) : 0;
        ring.visible = p > 0 && p < 1;
        ring.scale.setScalar(0.6 + p * 2.6);
        ring.position.set(steveX, 0.046, 0.72);
        ringMaterials[index].opacity = p > 0 && p < 1 ? (1 - p) * 0.5 : 0;
      });

      const sparkAttribute = sparkBurst.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let index = 0; index < sparkAttribute.count; index += 1) {
        const base = index * 3;
        const orbit = t * 1.4 + index * 0.7;
        const radius = 0.4 + (index % 5) * 0.16;
        sparkAttribute.setX(index, steveX + Math.cos(orbit) * radius);
        sparkAttribute.setY(index, ((t * 0.55 + index * 0.13) % 1.7) + 0.2);
        sparkAttribute.setZ(index, 0.72 + Math.sin(orbit) * radius * 0.7);
      }
      sparkAttribute.needsUpdate = true;
      (sparkBurst.material as THREE.PointsMaterial).opacity = 0.35 + flashStrength * 0.4;

      dust.rotation.y = t * 0.05;
      dust.position.y = 2.6 + Math.sin(t * 0.6) * 0.06;

      gridCubes.forEach((cube, index) => {
        cube.rotation.x = t * 1.1 + index * 0.4;
        cube.rotation.y = t * 0.9 + index * 0.6;
        const baseY = 0.3 - Math.floor(index / 3) * 0.36;
        cube.position.y = baseY + Math.sin(t * 1.5 + index) * 0.035;
        cube.scale.setScalar(1 + flashStrength * 0.12);
      });
      grid.rotation.y = Math.sin(t * 0.5) * 0.12;
      (gridLines.material as THREE.LineBasicMaterial).opacity = 0.28 + Math.sin(t * 2.2) * 0.08;

      gyro.forEach((ring, index) => {
        ring.rotation.set(
          1.05 + index * 0.18 + Math.sin(t * 0.4 + index) * 0.16,
          t * (index % 2 === 0 ? 0.18 : -0.22),
          -0.4 + index * 0.5 + Math.cos(t * 0.35 + index) * 0.1
        );
      });

      runeRing.rotation.z = t * 0.18;
      innerRune.rotation.z = -t * 0.26;
      updateRims(amberRimMaterial, cyanRimMaterial, t);

      heroLabel.position.set(steveX, 2.62, 0.2);
      (heroLabel.material as THREE.SpriteMaterial).opacity =
        seg(t, 5.45, 5.9) * (1 - seg(t, 7.0, 7.4)) * 0.96;

      floatPanels.forEach((panel, index) => {
        panel.mesh.position.y = panel.baseY + Math.sin(t * 0.55 + index * 1.6) * 0.06;
      });

      // ---------------- camera ----------------
      const camX = kf(t, [
        [0, 0.15],
        [4.6, 0.22],
        [5.6, 0.1],
        [6.3, -0.85],
        [7.2, -0.5],
        [7.9, 0.15],
        [9.9, 1.25],
      ]);
      const camY = kf(t, [
        [0, 2.05],
        [4.75, 2.12],
        [5.4, 2.05],
        [6.2, 1.95],
        [7.4, 1.82],
        [8.4, 1.6],
        [9.9, 1.58],
      ]);
      const camZ = kf(t, [
        [0, 7.0],
        [3.2, 6.5],
        [4.75, 6.35],
        [5.25, 6.3],
        [5.6, 5.8],
        [6.3, 5.9],
        [7.4, 5.6],
        [8.4, 6.3],
        [9.9, 6.8],
      ]);
      const lookX = kf(t, [
        [0, 0],
        [6.0, 0],
        [7.4, 0.2],
        [8.4, 0.8],
        [9.9, 1.2],
      ]);
      const lookY = kf(t, [
        [0, 1.25],
        [4.75, 1.55],
        [5.4, 1.5],
        [6.2, 1.3],
        [8.4, 1.15],
        [9.9, 1.15],
      ]);
      camera.position.set(
        camX + Math.sin(t * 0.33) * 0.07,
        camY + Math.sin(t * 1.4) * 0.014,
        camZ
      );
      look.set(lookX, lookY, 0.55);
      camera.lookAt(look);
      camera.rotation.z = Math.sin(t * 0.31) * 0.01 + seg(t, 5.35, 5.85) * 0.018;
      camera.fov = 42 - seg(t, 5.4, 6.2) * 1.5 + seg(t, 6.2, 7.4) * 1.2;
      camera.updateProjectionMatrix();
    };
  }, []);

  const amounts = PIECE_WINDOWS.map(([start, end]) => clamp01(seg(time, start, end)));
  const defense = Math.round(4 + 3 * amounts[0] + 8 * amounts[1] + 6 * amounts[2] + 3 * amounts[3]);
  const progress = amounts.reduce((sum, value) => sum + value, 0) / amounts.length;
  const caption = captionAt(time);
  const flash = seg(time, 4.55, 4.64) * (1 - seg(time, 4.64, 5.0)) * 0.4;
  const exit = seg(time, 7.35, 7.85);

  return (
    <AbsoluteFill style={{ background: '#05060a' }}>
      <ThreeCanvas build={build} cameraFov={42} clearColor="#05060a" />
      <AbsoluteFill
        style={{
          background: 'radial-gradient(circle at 50% 52%, transparent 38%, rgba(0,0,0,0.5) 100%)',
          pointerEvents: 'none',
        }}
      />
      <ForgeUI
        time={time}
        amounts={amounts}
        defense={defense}
        progress={progress}
        caption={caption.text}
        captionOpacity={caption.opacity}
        flash={flash}
        exit={exit}
      />
    </AbsoluteFill>
  );
};

const updateRims = (
  amberMaterial: THREE.MeshBasicMaterial,
  cyanMaterial: THREE.MeshBasicMaterial,
  time: number
) => {
  amberMaterial.opacity = 0.32 + Math.sin(time * 1.3) * 0.07;
  cyanMaterial.opacity = 0.13 + Math.sin(time * 1.1 + 1) * 0.035;
};
