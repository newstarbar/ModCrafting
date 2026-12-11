import React, { useCallback } from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  ThreeCanvas,
  createParticles,
  glowSprite,
  type ThreeContext,
} from '../lib/three';
import { createMoonwood, MOONWOOD_TREE } from '../lib/moonwood';
import { createSteveRig } from '../lib/steve';
import { createAllayRig } from '../lib/allay';
import {
  browserPortalTexture,
  hologramGridTexture,
  moonwoodBarkTexture,
  moonwoodCrackTexture,
  moonwoodGrainTexture,
} from '../lib/textures';
import { clamp01, kf, lerp, seg } from '../lib/math';

const repeatTexture = (texture: THREE.Texture, x: number, y: number) => {
  const clone = texture.clone();
  clone.wrapS = THREE.RepeatWrapping;
  clone.wrapT = THREE.RepeatWrapping;
  clone.repeat.set(x, y);
  clone.needsUpdate = true;
  return clone;
};

const standard = (options: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0.01, ...options });

// Pickaxe blows on the sealed mouth (local seconds).
const HITS = [0.6, 1.4, 2.2, 3.0];

const hash = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

export const TunnelScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const build = useCallback((ctx: ThreeContext) => {
    const { scene, camera } = ctx;
    scene.background = new THREE.Color('#04060a');
    scene.fog = new THREE.FogExp2('#04060a', 0.075);

    const hemi = new THREE.HemisphereLight('#8fb4d8', '#1a120c', 0.5);
    scene.add(hemi);
    const ambient = new THREE.AmbientLight('#cfe0f2', 0.3);
    scene.add(ambient);
    const duskLight = new THREE.DirectionalLight('#ffc48a', 1.7);
    duskLight.position.set(-4, 7, 12);
    scene.add(duskLight);
    const rimLight = new THREE.DirectionalLight('#6fa8d8', 0.6);
    rimLight.position.set(5, 3, 8);
    scene.add(rimLight);

    // The glade's late sun spills into the hollow. It dies once we are inside.
    const mouthLight = new THREE.PointLight('#ffca92', 2.1, 13, 2);
    mouthLight.position.set(1.4, 3.4, 6.4);
    scene.add(mouthLight);
    const innerGlowLight = new THREE.PointLight('#9fe8ff', 0, 7, 2);
    innerGlowLight.position.set(0, 2.2, 1.5);
    scene.add(innerGlowLight);
    const armLight = new THREE.PointLight('#ffe0bd', 1.1, 3.2, 2);
    scene.add(armLight);

    // --- the spirit tree mouth, straight from the Moonwood export ----------
    const moonwood = createMoonwood(scene, { mouth: true });
    const mapRoot = moonwood.root;
    const coverGroup = moonwood.cover;

    // Damage cracks spread across the bark plug.
    const crackMaterial = new THREE.MeshBasicMaterial({
      map: moonwoodCrackTexture(),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const crack = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 4.8), crackMaterial);
    crack.position.set(0, 2.45, 2.56);
    scene.add(crack);

    const holeGlow = glowSprite('#a8ecff', 2.8, 0);
    holeGlow.position.set(0, 2.3, 2.3);
    scene.add(holeGlow);

    // --- hollow corridor behind the mouth ---------------------------------
    const corridor = new THREE.Group();
    corridor.visible = false;
    scene.add(corridor);

    const barkWall = standard({
      map: repeatTexture(moonwoodBarkTexture(), 3.9, 2.4),
      color: '#4c3724',
    });
    const barkCeiling = standard({
      map: repeatTexture(moonwoodBarkTexture(), 3.2, 8.5),
      color: '#3a2a1c',
    });
    const barkFloor = standard({
      map: repeatTexture(moonwoodGrainTexture(), 2.4, 7.3),
      color: '#473326',
    });

    // The hollow starts right behind the bark plug, so the swap from the map
    // chunk to the corridor happens fully inside the mouth.
    const wallGeometry = new THREE.PlaneGeometry(13.4, 4.7);
    [-1.52, 1.52].forEach((x, index) => {
      const wall = new THREE.Mesh(wallGeometry, barkWall);
      wall.position.set(x, 2.35, -3.85);
      wall.rotation.y = index === 0 ? Math.PI / 2 : -Math.PI / 2;
      corridor.add(wall);
    });
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(3.08, 13.4), barkCeiling);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, 4.62, -3.85);
    corridor.add(ceiling);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(3.08, 13.4), barkFloor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0.02, -3.85);
    corridor.add(floor);
    const backWall = new THREE.Mesh(
      new THREE.PlaneGeometry(3.08, 4.7),
      standard({ map: repeatTexture(moonwoodBarkTexture(), 2.4, 2.4), color: '#2e2116' })
    );
    backWall.position.set(0, 2.35, -10.55);
    corridor.add(backWall);

    // Roots crossing the hollow overhead and creeping down the walls. They sit
    // near the ceiling so the browser seam at the end stays fully legible.
    const rootMaterial = standard({ color: '#3f2c1d' });
    for (let index = 0; index < 5; index += 1) {
      const beam = new THREE.Mesh(
        new THREE.BoxGeometry(3.1, 0.16 + (index % 2) * 0.06, 0.22),
        rootMaterial
      );
      beam.position.set(0, 4.18 + (index % 2) * 0.18, -0.9 - index * 2.0);
      beam.rotation.z = Math.sin(index * 2.1) * 0.08;
      corridor.add(beam);
    }
    for (let index = 0; index < 8; index += 1) {
      const side = index % 2 === 0 ? 1 : -1;
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 1.4 + hash(index) * 1.6, 0.1),
        rootMaterial
      );
      strip.position.set(
        side * (1.44 + hash(index + 4) * 0.04),
        3.1 - hash(index + 2) * 1.2,
        -1.2 - index * 1.1
      );
      strip.rotation.z = side * 0.16;
      corridor.add(strip);
    }

    // A few dying lights left in the hollow.
    const emberMaterial = new THREE.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false });
    const emberPositions: Array<[number, number, number]> = [
      [1.1, 0.32, -1.9],
      [-1.15, 0.28, -4.4],
      [0.95, 0.34, -6.6],
    ];
    emberPositions.forEach(([x, y, z]) => {
      const ember = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.26, 0.12), emberMaterial);
      ember.position.set(x, y, z);
      corridor.add(ember);
      const light = new THREE.PointLight('#ffb45e', 0.55, 3.2, 2);
      light.position.set(x, y + 0.3, z);
      corridor.add(light);
    });

    // --- the browser void seeping in at the end of the hollow --------------
    const portal = new THREE.Group();
    portal.position.set(0, 2.15, -9.6);
    corridor.add(portal);

    const portalGridMaterial = new THREE.MeshBasicMaterial({
      map: browserPortalTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const portalGrid = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 3.9), portalGridMaterial);
    portal.add(portalGrid);
    const portalCore = glowSprite('#8fe4ff', 4.4, 0);
    portalCore.position.z = 0.12;
    portal.add(portalCore);
    const portalAura = glowSprite('#4d9fff', 6.4, 0);
    portalAura.position.z = -0.08;
    portal.add(portalAura);
    const portalLight = new THREE.PointLight('#7fe6ff', 0, 11, 2);
    portalLight.position.set(0, 0.1, 0.9);
    portal.add(portalLight);
    const portalSparks = createParticles(48, '#bdf4ff', 0.055, [2.6, 3.4, 0.8], 9);
    portal.add(portalSparks);

    // Holographic panel slivers drift in the last stretch.
    const sliverSpecs: Array<[number, number, number, number]> = [
      [-1.8, 2.6, -7.4, 0.5],
      [1.9, 3.1, -8.1, -0.42],
      [-2.2, 3.8, -8.9, 0.3],
      [2.3, 2.0, -9.0, -0.25],
    ];
    const sliverMaterials = sliverSpecs.map(([x, y, z, rotation]) => {
      const material = new THREE.MeshBasicMaterial({
        map: repeatTexture(hologramGridTexture(), 2, 3),
        color: '#8fe4ff',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.4), material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = rotation;
      corridor.add(mesh);
      return material;
    });

    // --- first-person arm (Steve's rig, only the left arm kept) ------------
    // The arm lives in camera space so the pickaxe swings with the view.
    const steve = createSteveRig();
    const handRig = new THREE.Group();
    handRig.name = 'first-person-hand';
    camera.add(handRig);
    scene.add(camera);
    handRig.add(steve.parts.armL.shoulder);
    steve.parts.armL.shoulder.position.set(0.26, -0.34, -0.38);
    steve.parts.armL.shoulder.scale.set(0.85, 0.9, 0.85);
    steve.parts.armL.grip.add(steve.pickaxe);
    steve.pickaxe.visible = true;
    steve.pickaxe.scale.setScalar(0.7);
    steve.pickaxe.rotation.set(0, 0, 0.3);

    const allay = createAllayRig();
    allay.shadow.visible = false;
    scene.add(allay.root);
    scene.add(allay.trail);
    const allayLight = new THREE.PointLight('#9fe8ff', 1.6, 6.5, 2);
    scene.add(allayLight);

    const motes = createParticles(90, '#ffd9a0', 0.045, [3, 4.2, 8], 23);
    motes.position.set(0, 2.2, -2.2);
    scene.add(motes);

    // Break order: the middle of the plug gives way first.
    const breakKeys = moonwood.coverBlocks.map(({ base, seed }) => {
      return Math.abs(base.x) * 0.9 + Math.abs(base.y - 2.6) * 1.15 + hash(seed) * 0.5;
    });
    const breakAt = new Array(breakKeys.length).fill(0);
    breakKeys
      .map((key, index) => ({ key, index }))
      .sort((a, b) => a.key - b.key)
      .forEach(({ index }, rank) => {
        breakAt[index] = 0.64 + rank * 0.19 + (hash(index + 7) - 0.5) * 0.1;
      });

    const chipGeometry = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const chipMaterial = standard({ map: moonwoodBarkTexture(), color: '#8a6a48' });
    const chips: Array<{
      mesh: THREE.Mesh;
      hit: number;
      vx: number;
      vy: number;
      vz: number;
      spin: number;
    }> = [];
    for (let index = 0; index < 42; index += 1) {
      const mesh = new THREE.Mesh(chipGeometry, chipMaterial);
      mesh.visible = false;
      scene.add(mesh);
      chips.push({
        mesh,
        hit: index % HITS.length,
        vx: (hash(index * 3.1) - 0.5) * 2.6,
        vy: 1.6 + hash(index * 7.3) * 2.4,
        vz: 1.2 + hash(index * 5.7) * 1.8,
        spin: 3 + hash(index * 11.3) * 7,
      });
    }

    camera.position.set(0.25, 1.56, 4.9);
    camera.lookAt(0.02, 2.05, MOONWOOD_TREE.mouth.faceZ);
    camera.fov = 68;
    camera.updateProjectionMatrix();

    const look = new THREE.Vector3();

    const allayAt = (t: number) => {
      const key = kf(t, [
        [0, 0],
        [4.2, 1],
        [4.8, 2],
        [5.3, 3],
        [5.85, 4],
      ]);
      const points: Array<[number, number, number]> = [
        [1.5, 2.3, 3.0],
        [0.95, 2.35, 0.7],
        [0.65, 2.1, -1.8],
        [0.44, 2.2, -4.9],
        [0.28, 2.35, -7.9],
      ];
      const index = Math.min(points.length - 2, Math.floor(key));
      const frac = clamp01(key - index);
      const from = points[index];
      const to = points[index + 1];
      return {
        x: lerp(from[0], to[0], frac) + Math.sin(t * 1.4) * 0.06,
        y: lerp(from[1], to[1], frac) + Math.sin(t * 2.3) * 0.07,
        z: lerp(from[2], to[2], frac),
      };
    };

    return (inner: ThreeContext) => {
      const t = inner.time;

      // ---------------- dig ------------------------------------------------
      const digIn = 1 - seg(t, 3.45, 3.95);
      const inside = seg(t, 4.3, 5.0);
      const damage = seg(t, 0.6, 3.0);

      // Camera: a held breath at the mouth, a press through the gap, then a
      // walk down the hollow toward the blue seam.
      const camZ =
        lerp(4.9, 4.55, seg(t, 0, 3.3)) -
        seg(t, 3.45, 4.1) * 1.0 -
        seg(t, 4.1, 4.7) * 1.35 -
        seg(t, 4.7, 5.2) * 2.5 -
        seg(t, 5.2, 5.6) * 3.1 -
        seg(t, 5.6, 5.98) * 2.4;
      const walkPhase = t * 9.4;
      const walk = seg(t, 3.9, 4.4) * (1 - seg(t, 5.9, 6));
      const sway = Math.sin(walkPhase) * 0.022 * walk;
      const bob = Math.abs(Math.sin(walkPhase)) * 0.045 * walk;
      let shake = 0;
      HITS.forEach((hit) => {
        if (t > hit) shake += Math.exp(-(t - hit) * 10) * 0.055;
      });
      camera.position.set(
        0.22 + sway + Math.sin(t * 0.7) * 0.012 + shake * Math.sin(t * 57),
        1.56 + bob + shake * Math.cos(t * 71),
        camZ
      );

      const lookZ = lerp(2.5, -9.6, seg(t, 4.05, 5.2));
      const lookY = lerp(2.05, 2.2, inside) + Math.sin(t * 1.1) * 0.015;
      look.set(0.02 + Math.sin(t * 0.5) * 0.04, lookY + shake * 0.4, lookZ);
      camera.lookAt(look);
      camera.rotation.z = Math.sin(t * 0.55) * 0.008 + shake * Math.sin(t * 43) * 0.02;
      camera.fov = 68 - inside * 4;
      camera.updateProjectionMatrix();

      // ---------------- sealed mouth ----------------------------------------
      crackMaterial.opacity =
        (0.1 + damage * 0.72) * digIn * (0.85 + Math.sin(t * 30) * 0.15 * (1 - digIn));
      const holeOpen = seg(t, 3.15, 3.9);
      (holeGlow.material as THREE.SpriteMaterial).opacity = holeOpen * 0.34 * digIn;
      holeGlow.scale.setScalar(2.6 + holeOpen * 1.0);
      innerGlowLight.intensity = holeOpen * 1.4 * digIn;
      mouthLight.intensity = 2.1 * (1 - inside * 0.8);
      hemi.intensity = 0.5 * (1 - inside * 0.7);
      ambient.intensity = 0.3 * (1 - inside * 0.6);
      duskLight.intensity = 1.7 * (1 - inside * 0.9);
      rimLight.intensity = 0.6 * (1 - inside * 0.8);

      moonwood.coverBlocks.forEach(({ mesh, base, seed }) => {
        const breakTime = breakAt[seed];
        if (t < breakTime) {
          mesh.visible = true;
          const recent = HITS.reduce(
            (sum, hit) => sum + (t >= hit ? Math.exp(-(t - hit) * 16) : 0),
            0
          );
          mesh.position.set(
            base.x + Math.sin(t * 61 + seed) * 0.012 * recent,
            base.y + Math.cos(t * 53 + seed * 2) * 0.01 * recent,
            base.z
          );
          mesh.rotation.set(0, 0, 0);
          mesh.scale.setScalar(0.992);
        } else {
          const age = t - breakTime;
          if (age > 0.95) {
            mesh.visible = false;
            return;
          }
          mesh.visible = true;
          const vx =
            Math.sign(base.x || 0.2) * (1.1 + hash(seed * 2.7) * 0.7);
          const vy = 1.7 + hash(seed * 4.1) * 1.4;
          const vz = -0.35 - hash(seed * 6.3) * 0.6;
          mesh.position.set(
            base.x + vx * age,
            base.y + vy * age - 4.9 * age * age,
            base.z + vz * age
          );
          mesh.rotation.set(age * 5.5 * (0.5 + hash(seed)), age * 4.2, age * 6.3);
          mesh.scale.setScalar(Math.max(0.001, 1 - age * 1.05));
        }
      });
      coverGroup.visible = t < 4.6;
      mapRoot.visible = t < 4.6;
      corridor.visible = t >= 4.6;

      chips.forEach((chip) => {
        const hitTime = HITS[chip.hit] + 0.03;
        const age = t - hitTime;
        if (age < 0 || age > 0.9) {
          chip.mesh.visible = false;
          return;
        }
        chip.mesh.visible = true;
        const strikeX = Math.sin(chip.hit * 2.1) * 0.5;
        const strikeY = 2.5 + Math.sin(chip.hit * 1.7 + 1) * 0.55;
        chip.mesh.position.set(
          strikeX + chip.vx * age,
          strikeY + chip.vy * age - 5.4 * age * age,
          2.5 + chip.vz * age
        );
        chip.mesh.rotation.set(age * chip.spin, age * chip.spin * 0.7, age * chip.spin * 0.4);
        chip.mesh.scale.setScalar(Math.max(0.2, 1 - age));
      });

      // ---------------- first-person arm ------------------------------------
      // Hold at the ready, wind up over the head, and drive the pickaxe into
      // the seal. The hand rig is parented to the camera, so the whole swing is
      // authored in view space.
      const digArm = 1 - seg(t, 4.15, 4.75);
      const swingFor = (tt: number) => {
        let value = lerp(1.12, 1.5, digArm);
        HITS.forEach((hit) => {
          const u = tt - (hit - 0.36);
          if (u <= 0 || u >= 0.55) return;
          let angle: number;
          if (u < 0.32) {
            angle = lerp(1.5, 2.42, seg(u / 0.32, 0, 1));
          } else if (u < 0.4) {
            angle = lerp(2.42, 1.4, (u - 0.32) / 0.08);
          } else {
            angle = lerp(1.4, 1.5, (u - 0.4) / 0.15);
          }
          value = angle;
        });
        return value;
      };
      const armSwing = swingFor(t) + 0.03 * Math.sin(t * 2.1) * digArm;
      const armSpread =
        0.22 +
        0.12 * clamp01((armSwing - 1.5) / 0.9) -
        0.08 * clamp01((1.5 - armSwing) / 0.3);
      const armBend = 0.08 + 0.18 * clamp01((armSwing - 1.6) / 0.8);

      steve.update(
        {
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          face: 'determined',
          headPitch: 0,
          headYaw: 0,
          armL: { swing: armSwing, spread: armSpread, bend: armBend, length: 0.9 },
          armR: { swing: 0, spread: 0, bend: 0 },
        },
        t
      );
      handRig.position.set(sway * 0.6, bob * 0.5, 0);
      armLight.position.set(
        camera.position.x + 0.2,
        camera.position.y - 0.15,
        camera.position.z - 0.7
      );
      armLight.intensity = 0.9 * digArm;

      // ---------------- allay -----------------------------------------------
      const allayNow = allayAt(t);
      const allayNext = allayAt(t + 0.05);
      const vx = allayNext.x - allayNow.x;
      const vz = allayNext.z - allayNow.z;
      const heading = Math.hypot(vx, vz) > 0.001 ? Math.atan2(vx, vz) : Math.PI;
      allay.update(
        {
          x: allayNow.x,
          y: allayNow.y,
          z: allayNow.z,
          yaw: lerp(heading, Math.PI, 0.35) + Math.sin(t * 1.6) * 0.1,
          tilt: -0.06 + Math.sin(t * 2.2) * 0.06,
          pitch: -0.04 + Math.sin(t * 1.7) * 0.04,
          wing: Math.sin(t * 17) * 0.5,
          scale: 0.9,
        },
        t
      );
      allayLight.position.set(allayNow.x, allayNow.y + 0.1, allayNow.z);
      allayLight.intensity = 1.4 + Math.sin(t * 3.1) * 0.15;

      // ---------------- the browser seam ------------------------------------
      const seam = seg(t, 4.45, 5.7);
      portalGridMaterial.opacity = seam * (0.94 + Math.sin(t * 2.2) * 0.04);
      (portalAura.material as THREE.SpriteMaterial).opacity = seam * 0.4;
      portalAura.scale.setScalar(6.2 + Math.sin(t * 1.8) * 0.4);
      (portalCore.material as THREE.SpriteMaterial).opacity = seam * 0.3;
      portalCore.scale.setScalar(4.2 + Math.sin(t * 1.8) * 0.35 + seam * 1.2);
      portalLight.intensity = seam * 4.2;
      portalSparks.rotation.z = t * 0.3;
      sliverMaterials.forEach((material, index) => {
        material.opacity = seam * 0.22;
        void index;
      });
      motes.rotation.y = t * 0.05;
    };
  }, []);

  const flashIn = Math.max(0, 1 - seg(time, 0, 0.5));
  const flashOut = seg(time, 5.5, 5.96);

  return (
    <AbsoluteFill style={{ background: '#04060a' }}>
      <ThreeCanvas build={build} cameraFov={68} clearColor="#04060a" />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(circle at 50% 46%, transparent 30%, rgba(2,4,8,0.82) 100%)',
          pointerEvents: 'none',
        }}
      />
      <AbsoluteFill
        style={{
          background:
            'linear-gradient(180deg, rgba(8,14,22,0.32), transparent 24%, transparent 80%, rgba(2,4,8,0.55))',
          pointerEvents: 'none',
        }}
      />
      <AbsoluteFill style={{ background: '#eafcff', opacity: flashIn * 0.9, pointerEvents: 'none' }} />
      <AbsoluteFill style={{ background: '#dff9ff', opacity: flashOut, pointerEvents: 'none' }} />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(circle at 50% 50%, rgba(143,228,255,0.9), rgba(77,159,255,0.55) 55%, transparent 80%)',
          opacity: seg(time, 5.62, 5.98) * 0.4,
          mixBlendMode: 'screen',
          pointerEvents: 'none',
        }}
      />
    </AbsoluteFill>
  );
};
