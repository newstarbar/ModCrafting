import React, { useCallback } from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThreeCanvas, addLights } from '../lib/three';
import { createSteveRig } from '../lib/steve';
import { createAllayRig } from '../lib/allay';

export const TestScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const build = useCallback((ctx: Parameters<Parameters<typeof ThreeCanvas>[0]['build']>[0]) => {
    const { scene, camera } = ctx;
    scene.fog = new THREE.FogExp2('#101b23', 0.035);
    addLights(scene, {
      hemisphere: ['#b8dcff', '#2b2018', 1.0],
      ambient: ['#ffffff', 0.35],
      sun: ['#ffd9a0', 2.1, [4, 8, 5]],
    });

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshStandardMaterial({ color: '#26323b', roughness: 0.95 })
    );
    ground.rotation.x = -Math.PI / 2;
    scene.add(ground);

    const grid = new THREE.GridHelper(30, 30, '#3f7894', '#233b48');
    grid.position.y = 0.01;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.5;
    scene.add(grid);

    const steve = createSteveRig();
    scene.add(steve.root);
    scene.add(steve.shadow);

    const allay = createAllayRig();
    scene.add(allay.root);
    scene.add(allay.shadow);
    scene.add(allay.trail);

    camera.position.set(0, 1.55, 4.6);
    camera.lookAt(0, 1.05, 0);

    return (inner: Parameters<Parameters<typeof ThreeCanvas>[0]['build']>[0]) => {
      const time = inner.time;
      const wave = Math.sin(time * 3.2);
      steve.update(
        {
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          face: 'neutral',
          headYaw: Math.sin(time * 0.8) * 0.06,
          headPitch: -0.03 + Math.sin(time * 1.1) * 0.03,
          bob: Math.sin(time * 2.2) * 0.012,
          armR: { swing: -0.15, spread: 2.35 + wave * 0.12, bend: 0.35 },
          armL: { swing: 0.05, spread: 0.08 },
          legL: { swing: 0.04 },
          legR: { swing: -0.04 },
        },
        time
      );
      allay.update(
        {
          x: 0.95 + Math.sin(time * 0.9) * 0.18,
          y: 1.25 + Math.sin(time * 2.1) * 0.09,
          z: 0.15 + Math.cos(time * 0.9) * 0.12,
          yaw: Math.sin(time * 0.9) * 0.4,
          tilt: Math.sin(time * 2.4) * 0.08,
          wing: Math.sin(time * 14) * 0.6,
        },
        time
      );
    };
  }, []);

  return (
    <AbsoluteFill
      style={{
        background: 'radial-gradient(circle at 50% 38%, #263a46 0%, #121b22 55%, #0a0e12 100%)',
      }}
    >
      <ThreeCanvas build={build} alpha clearColor="#000000" cameraFov={42} />
      <AbsoluteFill
        style={{
          background: 'linear-gradient(180deg, rgba(0,0,0,0.18) 0%, transparent 30%, transparent 70%, rgba(0,0,0,0.35) 100%)',
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 48,
          top: 36,
          color: '#d7eaff',
          fontFamily: '"Microsoft YaHei", sans-serif',
          fontSize: 14,
          letterSpacing: 3,
          opacity: 0.7,
        }}
      >
        STEVEN RIG TEST · {Math.floor(frame / fps)}s
      </div>
    </AbsoluteFill>
  );
};