import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import * as THREE from 'three';
import { ThreeCanvas, addLights } from '../lib/three';
import { createAllayRig } from '../lib/allay';

/**
 * Close-up test bench for the Blockbench allay model: slow turntable, neutral
 * lighting, no effects, so geometry, UVs and the wing cutouts are easy to judge.
 */
export const AllayPreview: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill style={{ background: 'radial-gradient(ellipse at 50% 42%, #1d3d4a 0%, #0a1419 62%, #05090c 100%)' }}>
      <ThreeCanvas
        cameraPosition={[0.85, 1.25, 1.85]}
        cameraFov={32}
        clearColor="#0a1419"
        build={({ scene, camera }) => {
          addLights(scene, {
            hemisphere: ['#c8efff', '#0e2027', 1.15],
            ambient: ['#ffffff', 0.4],
            sun: ['#fff0cf', 1.5, [2.4, 5.2, 3.4]],
          });
          const rim = new THREE.DirectionalLight('#63c8ff', 2.2);
          rim.position.set(-2.5, 2.6, -3.4);
          scene.add(rim);

          const floor = new THREE.Mesh(
            new THREE.CircleGeometry(6, 64),
            new THREE.MeshStandardMaterial({ color: '#0c2028', roughness: 1, metalness: 0 })
          );
          floor.rotation.x = -Math.PI / 2;
          scene.add(floor);

          const ring = new THREE.Mesh(
            new THREE.RingGeometry(1.35, 1.42, 64),
            new THREE.MeshBasicMaterial({ color: '#2c7f97', transparent: true, opacity: 0.35 })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 0.002;
          scene.add(ring);

          const allay = createAllayRig();
          allay.root.position.y = 0.55;
          scene.add(allay.root);
          scene.add(allay.shadow);
          scene.add(allay.trail);

          camera.lookAt(0, 0.82, 0);

          return ({ time }) => {
            allay.update(
              {
                y: 0.55 + Math.sin(time * 1.9) * 0.035,
                yaw: 0.2 + time * 0.65,
                wing: Math.sin(time * 7.5) * 0.42,
              },
              time
            );
            allay.shadow.scale.setScalar(0.55);
            allay.shadow.position.set(0, 0.011, 0);
          };
        }}
      />
      <AbsoluteFill
        style={{
          padding: '44px 56px',
          justifyContent: 'space-between',
          color: '#dff6ff',
          fontFamily: 'Cascadia Code, Consolas, monospace',
        }}
      >
        <div>
          <div style={{ fontSize: 26, letterSpacing: 3, opacity: 0.9 }}>ALLAY / MODEL CHECK</div>
          <div style={{ fontSize: 16, opacity: 0.55, marginTop: 6 }}>better-allay.bbmodel · 32×32 atlas</div>
        </div>
        <div style={{ fontSize: 16, opacity: 0.55 }}>
          frame {String(frame).padStart(3, '0')} · t {(frame / fps).toFixed(2)}s
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
