import React, { useCallback } from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThreeCanvas, addLights, glowSprite, type ThreeContext } from '../lib/three';
import { createAllayRig } from '../lib/allay';
import { clamp01, easeOutCubic, kf, seg } from '../lib/math';
import { repeatTexture, stageFloorTexture } from '../lib/stage';
import { glowTexture } from '../lib/textures';
import '../ui/post.css';

export const PostScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const build = useCallback((ctx: ThreeContext) => {
    const { scene, camera } = ctx;
    scene.background = new THREE.Color('#020409');
    scene.fog = new THREE.FogExp2('#020409', 0.05);

    addLights(scene, {
      hemisphere: ['#7fa8d8', '#03050a', 0.35],
      ambient: ['#cfe6ff', 0.16],
    });
    const key = new THREE.DirectionalLight('#ffe0b0', 1.15);
    key.position.set(2, 4, 3);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#6fd8ff', 1.1);
    rim.position.set(-3, 2, -3);
    scene.add(rim);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(20, 20),
      new THREE.MeshBasicMaterial({
        map: repeatTexture(stageFloorTexture(), 1, 1),
        transparent: true,
        opacity: 0.28,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const pedestalMaterial = new THREE.MeshStandardMaterial({
      color: '#0a141e',
      metalness: 0.7,
      roughness: 0.38,
      emissive: '#04101a',
      emissiveIntensity: 0.35,
    });
    const trimMaterial = new THREE.MeshBasicMaterial({
      color: '#7fe6ff',
      transparent: true,
      opacity: 0.65,
    });
    const box = (
      w: number,
      h: number,
      d: number,
      material: THREE.Material,
      x = 0,
      y = 0,
      z = 0
    ) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      return mesh;
    };

    scene.add(box(0.98, 0.5, 0.98, pedestalMaterial, 0, 0.25, 0));
    scene.add(box(1.04, 0.035, 1.04, trimMaterial, 0, 0.51, 0));
    const topGlow = glowSprite('#7fe6ff', 1.4, 0.2);
    topGlow.position.set(0, 0.62, 0);
    scene.add(topGlow);

    const cubeMaterial = new THREE.MeshStandardMaterial({
      color: '#9be9ff',
      metalness: 0.35,
      roughness: 0.22,
      emissive: '#3fb9d9',
      emissiveIntensity: 1.9,
    });
    const cube = box(0.24, 0.24, 0.24, cubeMaterial);
    cube.position.set(0, 2.05, 0.1);
    scene.add(cube);
    const cubeGlow = glowSprite('#8fe4ff', 0.8, 0.5);
    cube.add(cubeGlow);

    const landMaterial = new THREE.MeshBasicMaterial({
      color: '#bdf4ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const landRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.23, 64), landMaterial);
    landRing.rotation.x = -Math.PI / 2;
    landRing.position.set(0, 0.53, 0);
    scene.add(landRing);
    const landGlow = glowSprite('#d6f8ff', 0.8, 0);
    landGlow.position.set(0, 0.66, 0);
    scene.add(landGlow);

    const allay = createAllayRig();
    scene.add(allay.root);
    scene.add(allay.shadow);
    scene.add(allay.trail);

    const stars = (() => {
      const count = 90;
      const positions = new Float32Array(count * 3);
      let seed = 7;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let index = 0; index < count; index += 1) {
        positions[index * 3] = (rand() - 0.5) * 32;
        positions[index * 3 + 1] = 1.6 + rand() * 7;
        positions[index * 3 + 2] = -4 - rand() * 12;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const material = new THREE.PointsMaterial({
        map: glowTexture('#cfe6ff'),
        color: '#cfe6ff',
        size: 0.07,
        transparent: true,
        opacity: 0.7,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
        fog: false,
      });
      const points = new THREE.Points(geometry, material);
      points.frustumCulled = false;
      scene.add(points);
      return points;
    })();

    // Something is still out there.
    const eyeMaterial = new THREE.SpriteMaterial({
      map: glowTexture('#e879ff'),
      color: '#ffffff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const eyeL = new THREE.Sprite(eyeMaterial.clone());
    const eyeR = new THREE.Sprite(eyeMaterial.clone());
    eyeL.position.set(-0.45, 2.35, -6.5);
    eyeR.position.set(0.45, 2.35, -6.5);
    eyeL.scale.set(0.34, 0.18, 1);
    eyeR.scale.set(0.34, 0.18, 1);
    scene.add(eyeL);
    scene.add(eyeR);

    camera.position.set(0, 1.35, 4.7);
    camera.lookAt(0, 0.9, 0);
    camera.fov = 32;
    camera.updateProjectionMatrix();

    return (inner: ThreeContext) => {
      const t = inner.time;
      stars.rotation.y = t * 0.01;

      const drop = clamp01((t - 0.72) / 0.3);
      const fallY = 2.05 - easeOutCubic(drop) * 1.4;
      const float = t > 1.05 ? Math.sin(t * 2.6) * 0.012 : 0;
      cube.position.y = t < 0.72 ? 2.05 + Math.sin(t * 2.2) * 0.03 : fallY + float;
      cube.rotation.x = t * 0.8;
      cube.rotation.y = t * 1.1;

      const landP = seg(t, 1.0, 1.55);
      landRing.scale.setScalar(1 + landP * 3.6);
      landMaterial.opacity = (1 - landP) * 0.55;
      (landGlow.material as THREE.SpriteMaterial).opacity = Math.sin(clamp01(landP) * Math.PI) * 0.8;
      landGlow.scale.setScalar(0.8 + landP * 1.6);

      const arrive = seg(t, 0.12, 0.66);
      const settle = seg(t, 1.0, 1.5);
      const allayX = kf(t, [
        [0, 3.4],
        [0.25, 3.1],
        [0.62, 0.85],
        [0.95, 0.62],
        [1.45, 1.18],
        [2.6, 1.05],
        [3, 1.2],
      ]);
      const allayY = kf(t, [
        [0, 1.75],
        [0.5, 1.35],
        [0.8, 1.18],
        [1.35, 1.42],
        [2.4, 1.35],
        [3, 1.5],
      ]);
      const allayZ = kf(t, [
        [0, 0.2],
        [0.6, 0.45],
        [1.2, 0.55],
        [3, 0.6],
      ]);
      allay.update(
        {
          x: allayX,
          y: allayY + Math.sin(t * 2.2) * 0.05,
          z: allayZ,
          yaw: Math.sin(t * 1.4) * 0.4 + 0.15,
          tilt: Math.sin(t * 1.9) * 0.09,
          wing: Math.sin(t * 18) * 0.5 + arrive * 0.1,
          scale: 0.82,
          glow: 1.05 + Math.sin(t * 3) * 0.15,
        },
        t
      );
      allay.trail.visible = t < 1.4;

      const blink = seg(t, 2.1, 2.3) * (1 - seg(t, 2.5, 2.72));
      const blinkPulse = blink * (0.8 + Math.sin(t * 16) * 0.2);
      (eyeL.material as THREE.SpriteMaterial).opacity = blinkPulse;
      (eyeR.material as THREE.SpriteMaterial).opacity = blinkPulse;

      (topGlow.material as THREE.SpriteMaterial).opacity = 0.14 + settle * 0.1 + Math.sin(t * 2.4) * 0.02;

      // A slow, almost imperceptible push-in so the last shot still breathes.
      const push = clamp01(t / 3);
      camera.position.set(
        Math.sin(t * 0.3) * 0.16,
        1.35 - push * 0.04 + Math.sin(t * 0.5) * 0.01,
        4.7 - push * 0.35
      );
      camera.lookAt(Math.sin(t * 0.22) * 0.03, 0.9, 0);
      camera.rotation.z = Math.sin(t * 0.4) * 0.006;
      camera.updateProjectionMatrix();
    };
  }, []);

  const title = seg(time, 1.25, 1.85);
  const english = seg(time, 1.5, 2.05);
  const lower = seg(time, 1.75, 2.3);
  const fadeOut = seg(time, 2.78, 2.98);

  return (
    <AbsoluteFill style={{ background: '#020409' }}>
      <ThreeCanvas build={build} cameraFov={32} clearColor="#020409" />
      <AbsoluteFill className="pc-vignette" />
      <div className="pc-root">
        <div className="pc-text">
          <div className="pc-title" style={{ opacity: title, transform: `translateY(${(1 - title) * 12}px)` }}>
            未完待续
          </div>
          <div className="pc-english" style={{ opacity: english }}>
            TO BE CONTINUED
          </div>
          <div className="pc-next" style={{ opacity: lower }}>
            <span>下一章 · 生成中</span>
            <i>
              <b style={{ width: `${46 + seg(time, 1.9, 3) * 36}%` }} />
            </i>
          </div>
        </div>
        <div className="pc-foot" style={{ opacity: seg(time, 2.0, 2.5) }}>
          MODCRAFTING · v0.4.1
        </div>
        <div className="pc-fade" style={{ opacity: fadeOut }} />
      </div>
    </AbsoluteFill>
  );
};
