import React from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThreeCanvas, addLights } from '../lib/three';
import { createDragonRig } from '../lib/dragon';

/**
 * Close-up rig check for the dragon's limbs: a side view of the hover pose
 * with the legs paddling, so the hip/knee/ankle articulation is easy to judge.
 */
export const DragonLegCheck: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill style={{ background: '#0a0710' }}>
      <ThreeCanvas
        cameraPosition={[6.0, 2.3, 3.0]}
        cameraFov={42}
        clearColor="#0a0710"
        build={({ scene, camera }) => {
          scene.fog = new THREE.FogExp2('#0a0710', 0.02);
          addLights(scene, {
            hemisphere: ['#d8c8ff', '#0a0710', 1.1],
            ambient: ['#ffffff', 0.45],
            sun: ['#ffffff', 2.2, [4, 6, 6]],
          });
          const rim = new THREE.DirectionalLight('#b388ff', 1.8);
          rim.position.set(-5, 3, -5);
          scene.add(rim);

          const floor = new THREE.Mesh(
            new THREE.CircleGeometry(8, 48),
            new THREE.MeshStandardMaterial({ color: '#140e1c', roughness: 0.9 })
          );
          floor.rotation.x = -Math.PI / 2;
          scene.add(floor);

          camera.lookAt(0, 2.6, 0);

          const dragon = createDragonRig();
          scene.add(dragon.root);

          return ({ time }) => {
            dragon.update(
              {
                x: 0,
                y: 1.0,
                z: 0,
                yaw: Math.PI / 2,
                scale: 1.15,
                flap: 0.18,
                fold: 0.12,
                wingSpread: 0.08,
                neckPitch: -0.1,
                headPitch: -0.05,
                jaw: 0.2,
                tailAmp: 0.8,
                tailLift: -0.2,
                tailYaw: 0.1,
                legTuck: 0.35,
                legPaddle: 0.6,
                legSpread: 0.3,
                glow: 0.7,
              },
              time
            );
          };
        }}
      />
      <AbsoluteFill
        style={{
          padding: 24,
          color: '#ddd',
          fontFamily: 'Cascadia Code, Consolas, monospace',
          fontSize: 16,
          pointerEvents: 'none',
        }}
      >
        <div>
          LEG CHECK · tuck 0.35 · paddle 0.6 · t={(frame / fps).toFixed(2)}s
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
