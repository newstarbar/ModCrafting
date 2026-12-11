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
import { createMoonwood, MOONWOOD_TREE } from '../lib/moonwood';
import { clamp01, kf, lerp, seg } from '../lib/math';

const makeSkyTexture = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, '#1d2b4a');
  gradient.addColorStop(0.45, '#6f7396');
  gradient.addColorStop(0.62, '#caa0a2');
  gradient.addColorStop(0.72, '#f0b585');
  gradient.addColorStop(0.82, '#b98f6b');
  gradient.addColorStop(1, '#4f5b45');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 4, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
};

const makeBeamTexture = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 256, 0, 0);
  gradient.addColorStop(0, 'rgba(180,240,255,0.55)');
  gradient.addColorStop(0.5, 'rgba(120,215,255,0.2)');
  gradient.addColorStop(1, 'rgba(90,190,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
};

export const MoonwoodProbe: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const build = useCallback((ctx: ThreeContext) => {
    const { scene, camera } = ctx;
    scene.background = new THREE.Color('#b98f6b');
    scene.fog = new THREE.FogExp2('#d3a486', 0.011);

    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(190, 32, 20),
      new THREE.MeshBasicMaterial({
        map: makeSkyTexture(),
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      })
    );
    scene.add(sky);

    const sun = glowSprite('#ffd0a0', 34, 0.55);
    sun.position.set(-30, 20, -150);
    scene.add(sun);
    const sunCore = glowSprite('#fff3dc', 12, 0.9);
    sunCore.position.set(-30, 20, -151);
    scene.add(sunCore);

    addLights(scene, {
      hemisphere: ['#ffd9b8', '#6a7458', 1.02],
      ambient: ['#ffe8d0', 0.52],
      sun: ['#ffb070', 2.0, [-32, 26, -40]],
    });
    const fill = new THREE.DirectionalLight('#b7c8e2', 1.1);
    fill.position.set(16, 12, 28);
    scene.add(fill);
    const bounce = new THREE.PointLight('#ffcf9a', 1.8, 26, 2);
    bounce.position.set(2, 2.4, 12);
    scene.add(bounce);

    const map = createMoonwood(scene);
    void map;

    const beamMaterial = new THREE.MeshBasicMaterial({
      map: makeBeamTexture(),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 62, 18, 1, true), beamMaterial);
    beam.position.set(MOONWOOD_TREE.x, MOONWOOD_TREE.crownY + 30, MOONWOOD_TREE.z);
    scene.add(beam);
    const crownGlow = glowSprite('#9fe8ff', 8, 0.5);
    crownGlow.position.set(MOONWOOD_TREE.x, MOONWOOD_TREE.crownY, MOONWOOD_TREE.z);
    scene.add(crownGlow);

    const motes = createParticles(150, '#ffe6b0', 0.06, [16, 5, 16], 31);
    motes.position.set(2, 0.4, 10);
    scene.add(motes);

    const look = new THREE.Vector3();

    return (inner: ThreeContext) => {
      const t = inner.time;
      const key = kf(t, [
        [0, 0],
        [2, 1],
        [4, 2],
        [5.5, 3],
        [7, 4],
      ]);
      const positions: Array<[THREE.Vector3, THREE.Vector3]> = [
        [new THREE.Vector3(11, 7.2, 31), new THREE.Vector3(4, 2.2, 24)],
        [new THREE.Vector3(6.5, 2.6, 20), new THREE.Vector3(3, 1.4, 16)],
        [new THREE.Vector3(4.5, 3.2, 12), new THREE.Vector3(0, 8, 1)],
        [new THREE.Vector3(2.2, 2.2, 9.5), new THREE.Vector3(0, 12, 0)],
        [new THREE.Vector3(0.8, 2, 9.5), new THREE.Vector3(0, 2.5, 2.5)],
      ];
      const index = Math.min(3, Math.floor(key));
      const frac = clamp01(key - index);
      const from = positions[index];
      const to = positions[Math.min(positions.length - 1, index + 1)];
      camera.position.lerpVectors(from[0], to[0], frac);
      look.lerpVectors(from[1], to[1], frac);
      camera.lookAt(look);
      camera.rotation.z = Math.sin(t * 0.3) * 0.01;
      camera.fov = 52 - seg(t, 4, 6) * 8;
      camera.updateProjectionMatrix();
      motes.rotation.y = t * 0.02;
    };
  }, []);

  return (
    <AbsoluteFill style={{ background: '#b98f6b' }}>
      <ThreeCanvas build={build} cameraFov={52} clearColor="#b98f6b" />
    </AbsoluteFill>
  );
};
