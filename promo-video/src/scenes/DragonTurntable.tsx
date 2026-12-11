import React from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThreeCanvas, addLights, glowSprite } from '../lib/three';
import { createDragonRig } from '../lib/dragon';

/**
 * Neutral turntable for the high-detail dragon rig. No scene effects, no HUD
 * clutter: geometry, silhouette, wings and emissive work are easy to judge.
 */
export const DragonTurntable: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  return (
    <AbsoluteFill
      style={{
        background:
          'radial-gradient(ellipse at 50% 42%, #1a1029 0%, #08050e 62%, #030207 100%)',
      }}
    >
      <ThreeCanvas
        cameraPosition={[0, 3.6, 9.2]}
        cameraFov={38}
        clearColor="#08050e"
        build={({ scene, camera }) => {
          scene.fog = new THREE.FogExp2('#08050e', 0.026);
          addLights(scene, {
            hemisphere: ['#cbb8f5', '#0a0710', 1.0],
            ambient: ['#e2d4ff', 0.3],
            sun: ['#f0e2ff', 1.6, [4, 7, 5]],
          });
          const rim = new THREE.DirectionalLight('#8b5cf6', 2.6);
          rim.position.set(-5, 4, -6);
          scene.add(rim);
          const fill = new THREE.DirectionalLight('#c4b5fd', 1.0);
          fill.position.set(3, 2, 6);
          scene.add(fill);
          const key = new THREE.PointLight('#f0e2ff', 2.6, 14, 2);
          key.position.set(2.6, 3.4, 5.6);
          scene.add(key);
          const backRim = new THREE.DirectionalLight('#7dd3fc', 0.9);
          backRim.position.set(-2, 4, -7);
          scene.add(backRim);
          const warmRim = new THREE.DirectionalLight('#ffb86b', 1.2);
          warmRim.position.set(5, 2.5, -4);
          scene.add(warmRim);
          const under = new THREE.PointLight('#a855f7', 1.2, 12, 2);
          under.position.set(0, 0.3, 1.6);
          scene.add(under);

          const floor = new THREE.Mesh(
            new THREE.CircleGeometry(6.2, 64),
            new THREE.MeshStandardMaterial({
              color: '#05030a',
              roughness: 0.55,
              metalness: 0.35,
            })
          );
          floor.rotation.x = -Math.PI / 2;
          scene.add(floor);

          [1.55, 2.35, 3.15, 3.95].forEach((radius, index) => {
            const ring = new THREE.Mesh(
              new THREE.TorusGeometry(radius, 0.011, 6, 96),
              new THREE.MeshBasicMaterial({
                color: index % 2 === 0 ? '#a855f7' : '#7c3aed',
                transparent: true,
                opacity: 0.32 - index * 0.05,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
              })
            );
            ring.rotation.x = Math.PI / 2;
            ring.position.y = 0.012 + index * 0.002;
            scene.add(ring);
          });

          const floorGlow = glowSprite('#7c3aed', 8, 0.12);
          floorGlow.position.set(0, 0.08, 0);
          scene.add(floorGlow);
          const hoverGlow = glowSprite('#a855f7', 4.6, 0.22);
          hoverGlow.position.set(0, 0.35, 0);
          scene.add(hoverGlow);

          const dragon = createDragonRig();
          scene.add(dragon.root);
          camera.lookAt(0, 2.2, 0);

          return ({ time }) => {
            const yaw = 0.45 + time * 0.62;
            dragon.update(
              {
                x: 0,
                y: 0.9 + Math.sin(time * 1.3) * 0.04,
                z: 0,
                yaw,
                scale: 1.05,
                flap: 0.35 + Math.sin(time * 1.5) * 0.06,
                fold: 0.02,
                wingSpread: 0.15,
                neckPitch: -0.1 + Math.sin(time * 0.8) * 0.03,
                headPitch: -0.04,
                headYaw: Math.sin(time * 0.7) * 0.06,
                jaw: 0.1 + Math.max(0, Math.sin(time * 1.1)) * 0.05,
                tailAmp: 1.1,
                tailLift: -0.3,
                tailYaw: 0.3,
                legTuck: 0.8,
                bodyPitch: -0.06,
                glow: 0.8,
              },
              time
            );
          };
        }}
      />
      <AbsoluteFill
        style={{
          padding: '44px 56px',
          justifyContent: 'space-between',
          color: '#e8dcff',
          fontFamily: 'Cascadia Code, Consolas, monospace',
          pointerEvents: 'none',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 24, letterSpacing: 4, opacity: 0.92 }}>
              ENDER DRAGON / MODEL CHECK
            </div>
            <div style={{ fontSize: 14, opacity: 0.5, marginTop: 8, letterSpacing: 1.6 }}>
              PROCEDURAL RIG · 4K SCALES · ARTICULATED WINGS
            </div>
          </div>
          <div
            style={{
              fontSize: 13,
              lineHeight: 1.7,
              textAlign: 'right',
              opacity: 0.55,
              letterSpacing: 1.2,
            }}
          >
            <div>DETAIL 64 / 64</div>
            <div>WING SPAN 7.0</div>
            <div>EMISSIVE · ENDER</div>
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, opacity: 0.45 }}>
          <span>MODCRAFTING · ENTITY LAB</span>
          <span>
            frame {String(frame).padStart(3, '0')} · t {(frame / fps).toFixed(2)}s
          </span>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
