import React from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  ThreeCanvas,
  ThreeBuild,
  addLights,
  createParticles,
  glowSprite,
  shakeCamera,
} from '../lib/three';
import { createDragonRig } from '../lib/dragon';
import { easeOutCubic, lerp, seg, seeded } from '../lib/math';
import { sparkTexture } from '../lib/textures';

const FLOOR_Y = 0;

const CAPTIONS: { start: number; end: number; text: string }[] = [
  { start: 0.5, end: 2.1, text: '它醒着。' },
  { start: 2.5, end: 3.55, text: '别抬头。' },
  { start: 4.7, end: 6.5, text: '翅膀遮住了月光。' },
  { start: 7.1, end: 8.5, text: '它在看你。' },
  { start: 9.1, end: 10.3, text: '跑。' },
];

const captionAt = (time: number) => {
  let text = '';
  let opacity = 0;
  for (const caption of CAPTIONS) {
    if (time < caption.start - 0.3 || time > caption.end + 0.3) continue;
    const p = Math.min(
      seg(time, caption.start, caption.start + 0.24),
      1 - seg(time, caption.end - 0.2, caption.end + 0.06)
    );
    if (p > opacity) {
      opacity = p;
      text = caption.text;
    }
  }
  return { text, opacity };
};

const build: ThreeBuild = ({ scene, camera }) => {
  scene.background = new THREE.Color('#05030a');
  scene.fog = new THREE.FogExp2('#05030a', 0.02);

  addLights(scene, {
    hemisphere: ['#8b6bb5', '#05030a', 1.0],
    ambient: ['#c4b5fd', 0.3],
  });
  const key = new THREE.DirectionalLight('#f0e2ff', 2.2);
  key.position.set(6, 9, 7);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#8b5cf6', 2.4);
  rim.position.set(-7, 5, -8);
  scene.add(rim);
  const warm = new THREE.DirectionalLight('#c9a3ff', 1.0);
  warm.position.set(7, 3, -4);
  scene.add(warm);
  const fill = new THREE.DirectionalLight('#c4b5fd', 1.0);
  fill.position.set(2, 4, 10);
  scene.add(fill);
  const front = new THREE.PointLight('#e9d5ff', 2.4, 16, 2);
  front.position.set(3, 3.5, 6.5);
  scene.add(front);
  const under = new THREE.PointLight('#a855f7', 1.2, 16, 2);
  under.position.set(0, 0.5, 2.5);
  scene.add(under);
  const backRim = new THREE.PointLight('#ff36e0', 3.0, 24, 2);
  backRim.position.set(0, 6.5, -7);
  scene.add(backRim);

  /* ------------------------------ stage ------------------------------ */
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(7.2, 64),
    new THREE.MeshStandardMaterial({
      color: '#030207',
      roughness: 0.55,
      metalness: 0.3,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  scene.add(floor);

  [1.8, 2.8, 3.8, 4.8, 5.8].forEach((radius, index) => {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius, 0.012 + (index === 0 ? 0.006 : 0), 6, 120),
      new THREE.MeshBasicMaterial({
        color: index % 2 === 0 ? '#c084fc' : '#7c3aed',
        transparent: true,
        opacity: 0.3 - index * 0.035,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = FLOOR_Y + 0.012 + index * 0.002;
    scene.add(ring);
  });

  const runeMaterial = new THREE.MeshBasicMaterial({
    color: '#e9d5ff',
    transparent: true,
    opacity: 0.75,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (let index = 0; index < 24; index += 1) {
    const angle = (index / 24) * Math.PI * 2;
    const radius = index % 2 === 0 ? 3.8 : 5.8;
    const rune = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), runeMaterial);
    rune.position.set(Math.cos(angle) * radius, FLOOR_Y + 0.03, Math.sin(angle) * radius);
    rune.scale.set(0.5, 1.6, 0.5);
    rune.rotation.y = angle;
    scene.add(rune);
  }

  const floorGlow = glowSprite('#7c3aed', 10, 0.08);
  floorGlow.position.set(0, FLOOR_Y + 0.1, 0);
  scene.add(floorGlow);

  /* ------------------------------ stars ------------------------------ */
  const random = seeded(707);
  const starPositions = new Float32Array(220 * 3);
  for (let index = 0; index < 220; index += 1) {
    const angle = random() * Math.PI * 2;
    const radius = 18 + random() * 30;
    starPositions[index * 3] = Math.cos(angle) * radius;
    starPositions[index * 3 + 1] = 4 + random() * 28;
    starPositions[index * 3 + 2] = Math.sin(angle) * radius - 8;
  }
  const stars = new THREE.Points(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.BufferAttribute(starPositions, 3)
    ),
    new THREE.PointsMaterial({
      map: sparkTexture(),
      color: '#d7e6ff',
      size: 0.32,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
      fog: false,
    })
  );
  stars.frustumCulled = false;
  scene.add(stars);

  const embers = createParticles(120, '#c084fc', 0.06, [14, 8, 14], 33);
  embers.position.set(0, 4, 0);
  scene.add(embers);

  /* ---------------------------- light shafts ---------------------------- */
  const shaftMaterial = new THREE.MeshBasicMaterial({
    color: '#a855f7',
    transparent: true,
    opacity: 0.025,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const shafts: THREE.Mesh[] = [];
  [-6, 0, 6].forEach((x) => {
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.8, 2.4, 14, 24, 1, true),
      shaftMaterial.clone()
    );
    shaft.position.set(x, 8, -4);
    shaft.rotation.z = x === 0 ? 0 : x > 0 ? -0.18 : 0.18;
    scene.add(shaft);
    shafts.push(shaft);
  });

  /* ------------------------------ dragon ------------------------------ */
  const dragon = createDragonRig();
  scene.add(dragon.root);

  const camBase = new THREE.Vector3();
  const camLook = new THREE.Vector3();

  const update = ({ time }: { time: number }) => {
    const t = time;

    /* ----- performance ----- */
    const hover = 2.25 + Math.sin(t * 1.1) * 0.12;
    let x = 0;
    let y = hover;
    let z = 0;
    let yaw = -0.55 + Math.sin(t * 0.45) * 0.12;
    let scale = 1.25;
    let flap = 0.32 + Math.sin(t * 1.8) * 0.08;
    let fold = 0.06;
    let wingSpread = 0.12;
    let neckPitch = -0.12 + Math.sin(t * 0.8) * 0.03;
    let neckYaw = 0;
    let headPitch = -0.05;
    let headYaw = Math.sin(t * 0.6) * 0.12;
    let jaw = 0.1 + Math.max(0, Math.sin(t * 1.2)) * 0.06;
    let tailAmp = 0.9;
    let tailLift = -0.2;
    let tailYaw = 0.2;
    let bodyPitch = -0.04;
    let bodyRoll = 0;
    let legTuckFront = 0.65;
    let legTuckHind = 0.5;
    let legPaddle = 0.35;
    let legReach = 0;
    let legSpread = 0.15;
    let glow = 0.8;

    const roar = seg(t, 2.45, 2.85) * (1 - seg(t, 3.15, 3.6));
    if (t >= 2.45 && t < 3.6) {
      neckPitch = -0.12 - roar * 0.35;
      neckYaw = roar * 0.12;
      headPitch = -0.05 - roar * 0.2;
      headYaw = 0;
      jaw = 0.1 + roar * 0.85;
      flap = 0.32 + roar * 0.55;
      fold = 0.06 - roar * 0.06;
      bodyPitch = -0.04 - roar * 0.16;
      tailAmp = 0.9 + roar * 0.6;
      tailLift = -0.2 - roar * 0.25;
      legTuckFront = 0.65 - roar * 0.42;
      legTuckHind = 0.5 + roar * 0.1;
      legPaddle = 0.35 - roar * 0.2;
      legReach = roar * 0.32;
      legSpread = 0.15 + roar * 0.35;
      glow = 0.8 + roar * 0.5;
    }

    const launch = easeOutCubic(seg(t, 3.6, 4.7));
    if (t >= 3.6 && t < 4.8) {
      y = lerp(hover, 5.4, launch);
      z = lerp(0, -1.4, launch);
      flap = lerp(0.8, 0.5, launch) + Math.sin(t * 8) * 0.08;
      fold = 0.02;
      wingSpread = 0.18;
      neckPitch = -0.35;
      headPitch = -0.15;
      jaw = 0.55;
      tailAmp = 1.2;
      tailLift = -0.6;
      bodyPitch = -0.25;
      legReach = (1 - launch) * 0.85;
      legTuckFront = 0.2 + launch * 0.4;
      legTuckHind = 0.15 + launch * 0.3;
      legPaddle = 0.2 + launch * 0.2;
      legSpread = 0.2;
      glow = 1.05;
    }

    const orbitStart = 4.8;
    if (t >= orbitStart && t < 8.6) {
      const orbit = t - orbitStart;
      const angle = orbit * 0.9 + 0.4;
      const radius = 3.1;
      x = Math.cos(angle) * radius;
      z = Math.sin(angle) * radius - 0.8;
      y = 5.0 + Math.sin(orbit * 1.4) * 0.25;
      yaw = angle + Math.PI / 2;
      scale = 1.26;
      flap = 0.45 + Math.sin(t * 5.2) * 0.2;
      fold = 0.04;
      wingSpread = 0.14;
      neckPitch = -0.22;
      headPitch = -0.08;
      headYaw = Math.sin(t * 1.2) * 0.15;
      jaw = 0.35 + Math.max(0, Math.sin(t * 2.1)) * 0.3;
      tailAmp = 1.25;
      tailLift = -0.35;
      tailYaw = Math.sin(t * 0.9) * 0.25;
      bodyPitch = -0.08;
      bodyRoll = Math.sin(orbit * 0.9) * 0.22;
      legTuckFront = 0.6;
      legTuckHind = 0.48;
      legPaddle = 0.45;
      legReach = 0;
      legSpread = 0.18;
      glow = 0.95;
    }

    const dive = seg(t, 8.6, 9.4);
    const pullUp = seg(t, 9.45, 10.2);
    if (t >= 8.6 && t < 10.25) {
      const angle = 8.6 * 0.9 + 0.4 + (t - 8.6) * 0.9;
      x = lerp(Math.cos(angle) * 3.1, 0.2, dive);
      z = lerp(Math.sin(angle) * 3.1 - 0.8, 4.2, dive) - pullUp * 2.0;
      y = lerp(5.0, 1.9, dive) + pullUp * 1.4;
      yaw = lerp(angle + Math.PI / 2, -0.15, dive);
      scale = lerp(1.18, 1.3, dive);
      flap = 0.55 - dive * 0.25 + pullUp * 0.35;
      fold = 0.02 + dive * 0.12;
      neckPitch = -0.2 + dive * 0.15;
      headPitch = -0.05 + dive * 0.25;
      jaw = 0.5 + dive * 0.4;
      tailAmp = 1.35;
      tailLift = -0.5;
      bodyPitch = -0.1 + dive * 0.2;
      bodyRoll = 0;
      legTuckFront = 0.78;
      legTuckHind = 0.62;
      legPaddle = 0.25;
      legReach = 0.12;
      legSpread = 0.12;
      glow = 1.1;
    }

    if (t >= 10.25) {
      const settle = easeOutCubic(seg(t, 10.25, 10.9));
      x = lerp(0.2, 0, settle);
      y = lerp(2.4, 1.9, settle) + Math.sin(t * 1.4) * 0.04;
      z = lerp(2.2, 0.4, settle);
      yaw = lerp(-0.15, -0.45, settle);
      scale = lerp(1.3, 1.33, settle);
      flap = 0.26 + Math.sin(t * 2.2) * 0.03;
      fold = 0.0;
      wingSpread = 0.32;
      neckPitch = -0.18;
      headPitch = -0.06;
      headYaw = 0;
      jaw = 0.1 + seg(t, 10.9, 11.2) * 0.8;
      tailAmp = 1.2;
      tailLift = -0.4;
      tailYaw = 0.15;
      bodyPitch = -0.08;
      bodyRoll = 0;
      legTuckFront = 0.72;
      legTuckHind = 0.6;
      legPaddle = 0.55;
      legReach = 0;
      legSpread = 0.2;
      glow = 1.1 + seg(t, 10.9, 11.3) * 0.4;
    }

    dragon.update(
      {
        x,
        y,
        z,
        yaw,
        scale,
        flap,
        fold,
        wingSpread,
        neckPitch,
        neckYaw,
        headPitch,
        headYaw,
        jaw,
        tailAmp,
        tailLift,
        tailYaw,
        bodyPitch,
        bodyRoll,
        legTuckFront,
        legTuckHind,
        legPaddle,
        legReach,
        legSpread,
        glow,
      },
      t
    );

    /* ----- stage animation ----- */
    shafts.forEach((shaft, index) => {
      (shaft.material as THREE.MeshBasicMaterial).opacity =
        0.015 + Math.sin(t * 1.3 + index) * 0.008;
    });
    (embers.material as THREE.PointsMaterial).opacity = 0.35 + Math.sin(t * 0.9) * 0.1;
    embers.rotation.y = t * 0.04;

    /* ----- camera ----- */
    let camX = 4.6;
    let camY = 4.0;
    let camZ = 11.6;
    let lookX = 0;
    let lookY = 3.5;
    let lookZ = 0.6;
    let fov = 38;
    let shake = 0;

    if (t < 2.4) {
      const p = seg(t, 0, 2.4);
      camX = lerp(4.6, 4.0, p);
      camY = lerp(4.0, 3.8, p);
      camZ = lerp(11.6, 12.0, p);
      lookX = 0;
      lookY = lerp(3.5, 3.5, p);
      lookZ = lerp(0.6, 0.2, p);
      fov = 38;
    } else if (t < 3.6) {
      const p = seg(t, 2.4, 3.6);
      camX = lerp(4.0, 5.5, p);
      camY = lerp(3.8, 3.2, p);
      camZ = lerp(12.0, 13.0, p);
      lookX = 0;
      lookY = lerp(3.5, 3.8, p);
      lookZ = 0;
      fov = 40;
      shake = seg(t, 2.45, 2.55) * (1 - seg(t, 2.55, 3.4)) * 0.12;
    } else if (t < 4.8) {
      const p = seg(t, 3.6, 4.8);
      camX = lerp(5.5, 6.0, p);
      camY = lerp(3.4, 3.8, p);
      camZ = lerp(13.5, 15.0, p);
      lookX = 0;
      lookY = lerp(3.8, 5.2, p);
      lookZ = lerp(0, -1.0, p);
      fov = 43;
      shake = seg(t, 3.6, 3.7) * (1 - seg(t, 3.7, 4.3)) * 0.08;
    } else if (t < 8.6) {
      const orbit = t - 4.8;
      const angle = orbit * 0.45 + 0.9;
      const radius = 15.5;
      camX = Math.cos(angle) * radius;
      camY = 6.8 + Math.sin(orbit * 0.7) * 0.4;
      camZ = Math.sin(angle) * radius;
      lookX = x;
      lookY = y + 1.8;
      lookZ = z;
      fov = 42;
    } else if (t < 10.25) {
      const p = seg(t, 8.6, 10.25);
      camX = lerp(0.5, -0.5, p);
      camY = lerp(3.8, 3.4, p);
      camZ = lerp(14.0, 13.0, p);
      lookX = 0.1;
      lookY = lerp(3.4, 3.4, p);
      lookZ = lerp(1.5, 2.0, p);
      fov = 42;
      shake = seg(t, 8.6, 8.7) * (1 - seg(t, 8.7, 9.5)) * 0.09;
    } else {
      const p = seg(t, 10.25, 12);
      camX = lerp(-0.5, 0.3, p);
      camY = lerp(3.2, 3.0, p);
      camZ = lerp(14.0, 15.0, p);
      lookX = 0;
      lookY = lerp(4.0, 4.2, p);
      lookZ = lerp(2.0, 0.5, p);
      fov = lerp(42, 36, p);
    }

    camera.fov = fov;
    camera.updateProjectionMatrix();
    camBase.set(camX, camY, camZ);
    camLook.set(lookX, lookY, lookZ);
    shakeCamera(camera, camBase, camLook, t, shake);
  };

  return update;
};

export const DragonShowcase: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;
  const caption = captionAt(time);
  const intro = 1 - seg(time, 0, 0.55);
  const title = seg(time, 10.5, 11.1);
  const outro = seg(time, 11.8, 12);

  return (
    <AbsoluteFill style={{ background: '#05030a' }}>
      <ThreeCanvas build={build} cameraFov={40} clearColor="#05030a" />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(ellipse at 50% 48%, transparent 38%, rgba(2,1,5,0.55) 100%)',
          pointerEvents: 'none',
        }}
      />
      <AbsoluteFill
        style={{
          padding: '46px 58px',
          color: '#efe6ff',
          fontFamily: 'Cascadia Code, Consolas, "Microsoft YaHei", monospace',
          pointerEvents: 'none',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div style={{ opacity: 0.9 }}>
            <div style={{ fontSize: 13, letterSpacing: 5, opacity: 0.55 }}>
              MODCRAFTING · ENTITY LAB
            </div>
            <div style={{ fontSize: 30, letterSpacing: 8, marginTop: 12 }}>
              ENDER DRAGON
            </div>
            <div style={{ fontSize: 13, letterSpacing: 3, marginTop: 8, opacity: 0.5 }}>
              末影龙 · 高细节重制
            </div>
          </div>
          <div
            style={{
              textAlign: 'right',
              fontSize: 12,
              lineHeight: 1.9,
              letterSpacing: 1.6,
              opacity: 0.48,
            }}
          >
            <div>DETAIL 64 / 64</div>
            <div>WING SPAN 7.0</div>
            <div>RIG 128 · EMISSIVE</div>
          </div>
        </div>

        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 78,
            textAlign: 'center',
            fontSize: 30,
            letterSpacing: 8,
            opacity: caption.opacity * (1 - title),
            textShadow: '0 0 28px rgba(168,85,247,0.65)',
          }}
        >
          {caption.text}
        </div>

        <div
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 108,
            textAlign: 'center',
            opacity: title,
            transform: `translateY(${(1 - title) * 18}px)`,
          }}
        >
          <div style={{ fontSize: 13, letterSpacing: 7, opacity: 0.55 }}>THE ENDER DRAGON</div>
          <div
            style={{
              fontSize: 64,
              letterSpacing: 16,
              marginTop: 10,
              textShadow: '0 0 48px rgba(168,85,247,0.75)',
            }}
          >
            末影龙
          </div>
          <div style={{ width: 160, height: 1, background: 'rgba(216,180,254,0.55)', margin: '16px auto' }} />
          <div style={{ fontSize: 15, letterSpacing: 4, opacity: 0.62 }}>
            细节，决定压迫感。
          </div>
        </div>

        <div
          style={{
            position: 'absolute',
            left: 58,
            right: 58,
            bottom: 34,
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 12,
            letterSpacing: 2,
            opacity: 0.38,
          }}
        >
          <span>PROCEDURAL · NO GAME FOOTAGE</span>
          <span>
            frame {String(frame).padStart(3, '0')} · t {time.toFixed(2)}s
          </span>
        </div>
      </AbsoluteFill>
      <AbsoluteFill
        style={{ background: '#05030a', opacity: intro, pointerEvents: 'none' }}
      />
      <AbsoluteFill
        style={{ background: '#05030a', opacity: outro, pointerEvents: 'none' }}
      />
    </AbsoluteFill>
  );
};
