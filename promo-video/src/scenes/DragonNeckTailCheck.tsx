import React from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThreeCanvas, addLights } from '../lib/three';
import { createDragonRig } from '../lib/dragon';

/**
 * Side-profile rig check for the neck, head and tail: the wings are hidden so
 * the travelling S-wave and tail whip can be judged without occlusion.
 */
export const DragonNeckTailCheck: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill style={{ background: '#0a0710' }}>
      <ThreeCanvas
        cameraPosition={[0.3, 8.6, 3.4]}
        cameraFov={40}
        clearColor="#0a0710"
        build={({ scene, camera }) => {
          scene.fog = new THREE.FogExp2('#0a0710', 0.018);
          addLights(scene, {
            hemisphere: ['#d8c8ff', '#0a0710', 1.1],
            ambient: ['#ffffff', 0.45],
            sun: ['#ffffff', 2.2, [4, 6, 6]],
          });
          const rim = new THREE.DirectionalLight('#b388ff', 1.8);
          rim.position.set(-5, 3, -5);
          scene.add(rim);

          const floor = new THREE.Mesh(
            new THREE.CircleGeometry(9, 48),
            new THREE.MeshStandardMaterial({ color: '#140e1c', roughness: 0.9 })
          );
          floor.rotation.x = -Math.PI / 2;
          scene.add(floor);

          camera.lookAt(0, 2.2, 0.2);

          const dragon = createDragonRig();
          dragon.parts.wingL.visible = false;
          dragon.parts.wingR.visible = false;
          scene.add(dragon.root);

          return ({ time }) => {
            dragon.update(
              {
                x: 0,
                y: 1.0,
                z: 0,
                yaw: Math.PI / 2,
                scale: 0.95,
                flap: 0.2,
                fold: 0.1,
                wingSpread: 0.1,
                neckPitch: -0.1,
                headPitch: -0.04,
                jaw: 0.2,
                tailAmp: 1.0,
                tailLift: -0.25,
                tailYaw: 0.2,
                legTuck: 0.4,
                legPaddle: 0.5,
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
          NECK / TAIL CHECK · wings hidden · t={(frame / fps).toFixed(2)}s
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
