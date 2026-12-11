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
import { createMoonwood, moonwoodHeightAt, MOONWOOD_TREE } from '../lib/moonwood';
import { moonwoodBarkTexture, moonwoodCrackTexture } from '../lib/textures';
import { createSteveRig } from '../lib/steve';
import { createAllayRig } from '../lib/allay';
import { clamp01, kf, lerp, seg } from '../lib/math';

const makeSkyTexture = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, '#1d2b4a');
  gradient.addColorStop(0.42, '#6f7396');
  gradient.addColorStop(0.58, '#caa0a2');
  gradient.addColorStop(0.7, '#f0b585');
  gradient.addColorStop(0.84, '#a98b6b');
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
  gradient.addColorStop(0, 'rgba(180,240,255,0.5)');
  gradient.addColorStop(0.55, 'rgba(120,215,255,0.16)');
  gradient.addColorStop(1, 'rgba(90,190,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
};

// Walk route follows the glade's path (forest_glade.py PATH) in scene
// coordinates, so the walk stays on open ground and clear of the stag.
const ROUTE: Array<[number, number]> = [
  [4.2, 27.0],
  [4.5, 25.7],
  [4.5, 23.8],
  [4.6, 22.1],
  [4.2, 19.2],
  [4.0, 17.2],
  [2.6, 15.6],
  [2.35, 14.3],
  [2.35, 12.6],
  [2.2, 10.8],
  [1.6, 8.8],
  [1.35, 7.2],
  [1.15, 4.7],
];

const routeLengths: number[] = [];
let routeTotal = 0;
for (let index = 1; index < ROUTE.length; index += 1) {
  const dx = ROUTE[index][0] - ROUTE[index - 1][0];
  const dz = ROUTE[index][1] - ROUTE[index - 1][1];
  routeTotal += Math.hypot(dx, dz);
  routeLengths.push(routeTotal);
}

const sampleRoute = (distance: number): { x: number; z: number; dirX: number; dirZ: number } => {
  const d = clamp01(distance / routeTotal) * routeTotal;
  let index = 0;
  while (index < routeLengths.length - 1 && routeLengths[index] < d) index += 1;
  const start = ROUTE[index];
  const end = ROUTE[index + 1];
  const startD = index === 0 ? 0 : routeLengths[index - 1];
  const endD = routeLengths[index];
  const frac = endD === startD ? 0 : clamp01((d - startD) / (endD - startD));
  const dirX = end[0] - start[0];
  const dirZ = end[1] - start[1];
  const length = Math.hypot(dirX, dirZ) || 1;
  return {
    x: lerp(start[0], end[0], frac),
    z: lerp(start[1], end[1], frac),
    dirX: dirX / length,
    dirZ: dirZ / length,
  };
};

export const ForestScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const build = useCallback((ctx: ThreeContext) => {
    const { scene, camera } = ctx;
    scene.background = new THREE.Color('#b98f6b');
    scene.fog = new THREE.FogExp2('#d3a486', 0.0105);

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

    const sun = glowSprite('#ffd0a0', 36, 0.5);
    sun.position.set(-34, 20, -150);
    scene.add(sun);
    const sunCore = glowSprite('#fff3dc', 13, 0.9);
    sunCore.position.set(-34, 20, -151);
    scene.add(sunCore);

    addLights(scene, {
      hemisphere: ['#ffd9b8', '#6a7458', 1.02],
      ambient: ['#ffe8d0', 0.52],
      sun: ['#ffb070', 2.0, [-32, 26, -40]],
    });
    const fill = new THREE.DirectionalLight('#b7c8e2', 1.05);
    fill.position.set(16, 12, 28);
    scene.add(fill);
    const bounce = new THREE.PointLight('#ffcf9a', 1.7, 26, 2);
    bounce.position.set(2, 2.4, 12);
    scene.add(bounce);

    createMoonwood(scene);

    // Beacon beam above the crown.
    const beamMaterial = new THREE.MeshBasicMaterial({
      map: makeBeamTexture(),
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.46, 60, 18, 1, true),
      beamMaterial
    );
    beam.position.set(MOONWOOD_TREE.x, MOONWOOD_TREE.crownY + 26, MOONWOOD_TREE.z);
    scene.add(beam);
    const crownGlow = glowSprite('#9fe8ff', 9, 0.42);
    crownGlow.position.set(MOONWOOD_TREE.x, MOONWOOD_TREE.crownY - 1, MOONWOOD_TREE.z);
    scene.add(crownGlow);

    // A fallen log bridges the ford on the last stretch to the tree.
    const bridge = new THREE.Group();
    const bridgeMaterial = new THREE.MeshStandardMaterial({
      map: moonwoodBarkTexture(),
      color: '#5e452f',
      roughness: 1,
    });
    const trunkLog = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.48, 5.8, 8, 1),
      bridgeMaterial
    );
    trunkLog.rotation.x = Math.PI / 2;
    trunkLog.position.set(1.25, -0.9, 6.3);
    bridge.add(trunkLog);
    const sideLog = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.26, 4.2, 7, 1),
      bridgeMaterial
    );
    sideLog.rotation.x = Math.PI / 2;
    sideLog.rotation.z = 0.12;
    sideLog.position.set(2.05, -1.05, 6.7);
    bridge.add(sideLog);
    scene.add(bridge);

    // Crack decal and inner glow on the sealed tree mouth.
    const crackMaterial = new THREE.MeshBasicMaterial({
      map: moonwoodCrackTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const crack = new THREE.Mesh(new THREE.PlaneGeometry(2.95, 4.9), crackMaterial);
    crack.position.set(0, 2.5, 2.53);
    scene.add(crack);
    const insideGlow = glowSprite('#9fe8ff', 2.6, 0);
    insideGlow.position.set(0, 2.2, 2.65);
    scene.add(insideGlow);
    const insideLight = new THREE.PointLight('#a8ecff', 0, 7, 2);
    insideLight.position.set(0, 2.2, 1.9);
    scene.add(insideLight);

    // Living dust and fireflies around the glade.
    const motes = createParticles(150, '#ffe6b0', 0.06, [16, 5.5, 16], 31);
    motes.position.set(2, 0.4, 10);
    scene.add(motes);
    const treeMotes = createParticles(70, '#bff2ff', 0.05, [6, 4, 6], 57);
    treeMotes.position.set(0, 1.2, 1.5);
    scene.add(treeMotes);

    // Characters.
    const steve = createSteveRig();
    scene.add(steve.root);
    scene.add(steve.shadow);

    const allay = createAllayRig();
    scene.add(allay.root);
    scene.add(allay.shadow);
    scene.add(allay.trail);

    camera.position.set(11.5, 7.6, 35.5);
    camera.lookAt(4.2, 1.6, 29);
    camera.fov = 46;
    camera.updateProjectionMatrix();

    const look = new THREE.Vector3();
    const camA = new THREE.Vector3();
    const camB = new THREE.Vector3();
    const camC = new THREE.Vector3();
    const camTarget = new THREE.Vector3();

    const travelAt = (tt: number) =>
      kf(tt, [
        [0, 0.4],
        [3.5, 7.87],
        [5.2, 7.87],
        [8.8, 23.05],
        [10, 23.05],
      ]);

    // Allay position is a pure function of time, so frames stay deterministic.
    const allayAt = (tt: number) => {
      const tr = travelAt(tt);
      const rt = sampleRoute(tr);
      const sy = lerp(
        moonwoodHeightAt(rt.x, rt.z),
        -0.5,
        seg(rt.z, 3.7, 4.4) * (1 - seg(rt.z, 8.4, 9.0))
      );
      const waitX = 4.9 + Math.cos(tt * 0.9) * 0.32;
      const waitY = 2.95 + Math.sin(tt * 1.7) * 0.14;
      const waitZ = 17.2 + Math.sin(tt * 0.9) * 0.28;
      const meetX = rt.x - 0.6;
      const meetY = sy + 1.35 + Math.sin(tt * 2.2) * 0.06;
      const meetZ = rt.z - 1.2;
      const leadX = rt.x - 1.5 + Math.sin(tt * 1.6) * 0.26;
      const leadY = sy + 1.55 + Math.sin(tt * 2.4) * 0.09;
      const leadZ = Math.max(rt.z - 2.2, 3.5) + Math.cos(tt * 1.15) * 0.24;
      const perchaX = 1.55;
      const perchaY = 2.35 + Math.sin(tt * 2.0) * 0.05;
      const perchaZ = 3.05;
      const approach = seg(tt, 3.35, 4.45);
      const following = seg(tt, 5.2, 5.85);
      const atMouth = seg(tt, 8.55, 9.3);
      let x = lerp(waitX, meetX, approach);
      let y = lerp(waitY, meetY, approach);
      let z = lerp(waitZ, meetZ, approach);
      x = lerp(x, leadX, following);
      y = lerp(y, leadY, following);
      z = lerp(z, leadZ, following);
      x = lerp(x, perchaX, atMouth);
      y = lerp(y, perchaY, atMouth);
      z = lerp(z, perchaZ, atMouth);
      return { x, y, z };
    };

    return (inner: ThreeContext) => {
      const t = inner.time;

      // Travel: slow approach, stop at the ring to meet the allay, follow it to
      // the tree, then stop and draw the pickaxe.
      const travel = travelAt(t);
      const route = sampleRoute(travel);
      const walking =
        seg(t, 0.15, 0.6) * (1 - seg(t, 3.3, 3.65)) +
        seg(t, 5.1, 5.55) * (1 - seg(t, 8.6, 8.95));
      const phase = travel * 3.6;
      const step = Math.sin(phase);
      const bob = Math.abs(Math.sin(phase)) * 0.03 * walking;

      const baseY = moonwoodHeightAt(route.x, route.z);
      const bridgeBlend = seg(route.z, 3.7, 4.4) * (1 - seg(route.z, 8.4, 9.0));
      const steveY = lerp(baseY, -0.5, bridgeBlend) + bob;

      const meeting = seg(t, 3.3, 4.4) * (1 - seg(t, 5.2, 5.9));
      const headToAllay = seg(t, 3.9, 4.6) * (1 - seg(t, 5.1, 5.7)) * 0.16;
      const arrival = seg(t, 8.5, 9.35);
      const walkYaw = Math.atan2(route.dirX, route.dirZ) + Math.sin(phase * 0.5) * 0.02 * walking;
      const faceYaw = Math.atan2(-0.6, -1.2);
      const yaw =
        lerp(walkYaw, faceYaw, clamp01(meeting * 0.92)) +
        Math.sin(t * 0.8) * 0.015;
      const face = arrival > 0.4 ? 'determined' : 'neutral';

      // Walking limbs with elbow give; at the tree the right arm raises the pickaxe.
      let armRSwing = -step * 0.55 * walking;
      let armRSpread = 0.06;
      let armRBend = 0.1 + Math.max(0, -armRSwing) * 0.45;
      let armLSwing = step * 0.55 * walking;
      let armLSpread = 0.08;
      let armLBend = 0.1 + Math.max(0, armLSwing) * 0.45;
      const pickWindup = seg(t, 9.05, 9.72);
      const pickSwing = seg(t, 9.72, 10.0);
      armRSwing = lerp(armRSwing, -2.5, pickWindup * 0.75);
      armRSwing = lerp(armRSwing, -0.55, pickSwing);
      armRSpread = lerp(armRSpread, 0.16, pickWindup);
      armRBend = lerp(armRBend, 0.2, pickWindup);

      // The meet: a small hand raise, allay-side head turn.
      const wave = seg(t, 4.0, 4.55) * (1 - seg(t, 4.9, 5.3));
      armLSwing = lerp(armLSwing, -2.3, wave);
      armLSpread = lerp(armLSpread, -0.62, wave);
      armLBend = lerp(armLBend, -0.05, wave);

      const hipSway = Math.sin(phase) * 0.03 * walking;

      steve.update(
        {
          x: route.x,
          y: steveY,
          z: route.z,
          yaw,
          face,
          lean: 0.05 * walking + arrival * 0.04 - meeting * 0.03,
          headPitch:
            arrival * 0.32 +
            wave * -0.1 +
            Math.sin(phase * 2) * 0.02 * walking,
          headYaw: headToAllay + Math.sin(t * 0.7) * 0.04,
          bob: bob * 0.55,
          squash: 1 + Math.sin(phase * 2) * 0.02 * walking,
          armL: { swing: armLSwing, spread: armLSpread, bend: armLBend },
          armR: { swing: armRSwing, spread: armRSpread, bend: armRBend },
          legL: { swing: step * 0.58 * walking, spread: 0.02 + hipSway, bend: -Math.max(0, -step) * 0.42 * walking },
          legR: { swing: -step * 0.58 * walking, spread: 0.02 - hipSway, bend: -Math.max(0, step) * 0.42 * walking },
        },
        t
      );

      steve.pickaxe.visible = t >= 9.0;
      steve.pickaxe.scale.setScalar(0.68 * clamp01(seg(t, 9.0, 9.35)));

      // Allay: waits by the moon ring, meets Steve, leads him to the tree.
      const allayNow = allayAt(t);
      const allayNext = allayAt(t + 0.03);
      const ax = allayNow.x;
      const ay = allayNow.y;
      const az = allayNow.z;
      const vx = allayNext.x - ax;
      const vz = allayNext.z - az;
      const speed = Math.hypot(vx, vz);
      const following = seg(t, 5.2, 5.85);
      const atMouth = seg(t, 8.55, 9.3);
      let allayYaw = speed > 0.0015 ? Math.atan2(vx, vz) : Math.PI;
      const faceSteveYaw = Math.atan2(route.x - ax, route.z + 0.6 - az);
      allayYaw = lerp(allayYaw, faceSteveYaw, clamp01(meeting * 0.9 + atMouth * 0.9));

      allay.update(
        {
          x: ax,
          y: ay,
          z: az,
          yaw: allayYaw + Math.sin(t * 1.2) * 0.12,
          tilt: Math.sin(t * 2.4) * 0.06 - 0.1 + atMouth * 0.14,
          pitch: -0.04 - following * 0.08 + atMouth * 0.18 + Math.sin(t * 1.8) * 0.03,
          wing: 0.16 + Math.sin(t * 16) * 0.5,
          scale: 0.92,
        },
        t
      );

      // The seal on the mouth wakes up as he raises the pickaxe.
      const crackOpen = seg(t, 8.95, 9.9);
      crackMaterial.opacity = crackOpen * 0.85;
      (insideGlow.material as THREE.SpriteMaterial).opacity = crackOpen * 0.5;
      insideGlow.scale.setScalar(2.4 + crackOpen * 1.3);
      insideLight.intensity = crackOpen * 1.1;

      // Camera: high diagonal dolly, drop to the meeting, trail the pair, then
      // crane up to the mouth and the giant tree.
      // The dolly starts just east of Steve's centre line — far enough for a
      // diagonal read, close enough that the path lantern at (6.5, 28.5)
      // sweeps past his flank instead of across his back — then slides round
      // behind him as he passes the ruined stone post at (6.5, 22.5), which
      // becomes a foreground wipe off to the right instead of covering him.
      const lateral = kf(t, [
        [0, 2.2],
        [1.0, 2.05],
        [2.0, 0.25],
        [2.7, 0.35],
        [3.85, 0.8],
      ]);
      const highPos = camA.set(
        route.x + lateral + Math.sin(t * 0.5) * 0.06,
        steveY + lerp(4.6, 3.6, seg(t, 0, 3.8)) + Math.sin(t * 0.42) * 0.05,
        route.z + lerp(6.4, 5.2, seg(t, 0, 3.8))
      );
      const highLook = camTarget.set(
        route.x - 0.4,
        steveY + 1.3,
        route.z - 1.6
      );

      const meetPos = camB.set(
        lerp(3.25, 3.55, seg(t, 4.0, 5.9)),
        lerp(2.45, 2.4, seg(t, 4.0, 5.9)) + Math.sin(t * 0.9) * 0.035,
        lerp(14.9, 15.4, seg(t, 4.0, 5.9))
      );
      const meetLook = camTarget
        .clone()
        .set(route.x - 0.15, steveY + 1.3, route.z - 0.25);

      // A high three-quarter chase shot from the pond side: close enough to
      // read the pair, and always over open water or meadow so no trunk, stag
      // or lantern can cut through the lens.
      const followPos = camC.set(
        route.x - 3.4 + Math.sin(t * 0.42) * 0.12,
        steveY + 4.4 + Math.sin(t * 0.6) * 0.06,
        route.z + 4.2 + Math.cos(t * 0.38) * 0.12
      );
      const followLook = new THREE.Vector3(
        route.x - 0.2,
        steveY + 1.2,
        route.z - 2.4
      );

      const mouthPos = new THREE.Vector3(
        lerp(4.6, 4.2, seg(t, 8.7, 10)),
        lerp(2.4, 2.35, seg(t, 8.7, 10)) + Math.sin(t * 1.1) * 0.03,
        lerp(11.8, 11.2, seg(t, 8.7, 10))
      );
      const mouthLook = new THREE.Vector3(
        lerp(0.15, 0.1, seg(t, 8.7, 10)),
        lerp(2.55, 2.7, seg(t, 8.7, 10)),
        MOONWOOD_TREE.mouth.faceZ
      );

      // Camera beats: a high diagonal dolly settles into the meet shot, a cut
      // lands behind the pair as the allay takes the lead, then a crane to the
      // mouth. The cut keeps the allay from brushing past the lens.
      const followShot = t >= 5.5;
      let pos: THREE.Vector3;
      let target: THREE.Vector3;
      if (followShot) {
        pos = followPos;
        target = followLook;
      } else {
        const toMeet = seg(t, 3.85, 4.7);
        pos = highPos.clone().lerp(meetPos, toMeet);
        target = highLook.clone().lerp(meetLook, toMeet);
      }
      const toMouth = seg(t, 7.9, 9.05);
      if (toMouth > 0) {
        pos = pos.clone().lerp(mouthPos, toMouth);
        target = target.clone().lerp(mouthLook, toMouth);
      }

      camera.position.copy(pos);
      look.copy(target);
      camera.up.set(0, 1, 0);
      camera.lookAt(look);
      camera.rotateZ(
        Math.sin(t * 0.42) * 0.012 + toMouth * Math.sin(t * 0.8) * 0.008
      );
      camera.fov = (followShot ? 44.5 : 46) + toMouth * 2.5 + crackOpen * 1.5;
      camera.updateProjectionMatrix();

      // Gentle breathing of the beam and motes.
      beamMaterial.opacity = 0.46 + Math.sin(t * 1.3) * 0.05;
      crownGlow.scale.setScalar(8.6 + Math.sin(t * 1.1) * 0.5);
      motes.rotation.y = t * 0.015;
      treeMotes.rotation.y = -t * 0.02;
    };
  }, []);

  const vignette = 0.32 + seg(time, 8.8, 10) * 0.1;
  const flash = seg(time, 9.8, 10) * 0.35;

  return (
    <AbsoluteFill style={{ background: '#b98f6b' }}>
      <ThreeCanvas build={build} cameraFov={46} clearColor="#b98f6b" />
      <AbsoluteFill
        style={{
          background: `radial-gradient(circle at 50% 52%, transparent 42%, rgba(18,12,8,${vignette}) 100%)`,
          pointerEvents: 'none',
        }}
      />
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(255,228,190,0.10), transparent 32%, transparent 74%, rgba(20,16,10,0.28))',
          pointerEvents: 'none',
        }}
      />
      <AbsoluteFill style={{ background: '#c8f7ff', opacity: flash, pointerEvents: 'none' }} />
    </AbsoluteFill>
  );
};
