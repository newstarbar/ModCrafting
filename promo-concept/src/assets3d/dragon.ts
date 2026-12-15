import * as THREE from 'three';
import { seeded } from './math';
import {
  dragonAtlasEmissiveTexture,
  dragonAtlasTexture,
  dragonWingSailEmissiveTexture,
  dragonWingSailTexture,
  sparkTexture,
} from './textures';
import { glowSprite } from './three';

export type DragonPose = {
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  scale?: number;
  flap?: number;
  fold?: number;
  neckPitch?: number;
  neckYaw?: number;
  headPitch?: number;
  headYaw?: number;
  headRoll?: number;
  jaw?: number;
  /** 0..1 extra curl through the neck: lower segments less, upper segments more. */
  neckArc?: number;
  tailAmp?: number;
  tailLift?: number;
  tailYaw?: number;
  /** 0..1 progressive upward curl towards the tail tip (launch coil, roar arch). */
  tailCurl?: number;
  bodyPitch?: number;
  bodyRoll?: number;
  legTuck?: number;
  /** Optional separate tuck for the front / hind pairs (falls back to legTuck). */
  legTuckFront?: number;
  legTuckHind?: number;
  /** 0..1 slow air-paddling cycle, staggered per limb. */
  legPaddle?: number;
  /** 0..1 extend the legs down/forward (takeoff push, landing, roar). */
  legReach?: number;
  /** 0..1 splay the legs outward. */
  legSpread?: number;
  glow?: number;
  hover?: number;
  wingSpread?: number;
  /** Optional explicit wingbeat phase (radians) for full-amplitude muscular flapping. */
  wingPhase?: number;
  /** Optional explicit wingbeat amplitude (0..1.4, default 0 uses legacy gentle flutter). */
  wingAmp?: number;
};

export type DragonLeg = {
  upper: THREE.Group;
  lower: THREE.Group;
  foot: THREE.Group;
  side: number;
  front: boolean;
};

export type DragonRig = {
  root: THREE.Group;
  update: (pose: DragonPose, time?: number) => void;
  parts: {
    body: THREE.Group;
    head: THREE.Group;
    jaw: THREE.Group;
    neck: THREE.Group[];
    tail: THREE.Group[];
    wingL: THREE.Group;
    wingR: THREE.Group;
    legs: DragonLeg[];
    wingGlows: THREE.Sprite[];
  };
  glow: THREE.Sprite;
  light: THREE.PointLight;
  aura: THREE.Points;
};

/**
 * Vanilla Ender Dragon geometry, ported from the 1.21.4 client model
 * (`DragonEntityModel.createTexturedModelData()`), in Minecraft model pixels
 * and the usual y-down / -z-forward model space. One model pixel is 1/32 world
 * unit here, i.e. the dragon is rendered at half its in-game block size so it
 * fits the promo stage (wing span 224 px * 1/32 = 7.0).
 */
const U = 1 / 32;
const ATLAS = 256;

const standard = (options: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ roughness: 0.68, metalness: 0.2, ...options });

/** Minecraft box unwrap: assign the six face rectangles from a (u, v) origin. */
const applyBoxUv = (
  geometry: THREE.BoxGeometry,
  width: number,
  height: number,
  depth: number,
  u: number,
  v: number,
  mirror = false
) => {
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const rects: [number, number, number, number][] = [
    [u, v + depth, u + depth, v + depth + height], // +x
    [u + depth + width, v + depth, u + depth + width + depth, v + depth + height], // -x
    [u + depth, v, u + depth + width, v + depth], // +y
    [u + depth + width, v, u + depth + width + width, v + depth], // -y
    [u + depth + width + depth, v + depth, u + depth + width + depth + width, v + depth + height], // +z
    [u + depth, v + depth, u + depth + width, v + depth + height], // -z
  ];
  const corners: [number, number][] = [
    [0, 1],
    [1, 1],
    [0, 0],
    [1, 0],
  ];
  rects.forEach(([u1, v1, u2, v2], face) => {
    for (let corner = 0; corner < 4; corner += 1) {
      const [localU, localV] = corners[corner];
      const finalU = mirror ? 1 - localU : localU;
      uv.setXY(
        face * 4 + corner,
        (u1 + (u2 - u1) * finalU) / ATLAS,
        (v1 + (v2 - v1) * (1 - localV)) / ATLAS
      );
    }
  });
  uv.needsUpdate = true;
};

/** Add a Minecraft cuboid (min-corner coordinates) to a part group. */
const addBox = (
  parent: THREE.Object3D,
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
  u: number,
  v: number,
  material: THREE.Material,
  mirror = false
) => {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  applyBoxUv(geometry, width, height, depth, u, v, mirror);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x + width / 2, y + height / 2, z + depth / 2);
  parent.add(mesh);
  return mesh;
};

/**
 * A wing sail segment: a small vertex grid lying in the wing plane, so the
 * membrane can ripple and twist instead of moving as a rigid sheet. The
 * texture is one continuous 112x56 sail; the main wing samples its inner half
 * and the wing tip its outer half. `spanMin..spanMax` is the piece's share of
 * the whole wing (0..1), which keeps the deformation continuous across the
 * elbow seam.
 */
type Sail = {
  geometry: THREE.BufferGeometry;
  base: Float32Array;
  span: Float32Array;
  chord: Float32Array;
  phase: number;
};

const addSail = (
  parent: THREE.Object3D,
  nearX: number,
  farX: number,
  spanMin: number,
  spanMax: number,
  uMin: number,
  uMax: number,
  phase: number,
  material: THREE.Material
) => {
  const zMin = 2;
  const zMax = 58;
  const cols = 8;
  const rows = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const spans: number[] = [];
  const chords: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    const v = row / rows;
    const z = zMin + (zMax - zMin) * v;
    for (let col = 0; col <= cols; col += 1) {
      const u = col / cols;
      positions.push(nearX + (farX - nearX) * u, 0, z);
      uvs.push(uMin + (uMax - uMin) * u, v);
      spans.push(spanMin + (spanMax - spanMin) * u);
      chords.push(v);
    }
  }
  const indices: number[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const a = row * (cols + 1) + col;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(positions), 3)
  );
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  parent.add(mesh);
  return {
    mesh,
    sail: {
      geometry,
      base: new Float32Array(positions),
      span: new Float32Array(spans),
      chord: new Float32Array(chords),
      phase,
    },
  };
};

export const createDragonRig = (): DragonRig => {
  const root = new THREE.Group();
  root.name = 'ender-dragon';
  root.rotation.order = 'YXZ';

  const hideMaterial = standard({
    map: dragonAtlasTexture(),
    emissiveMap: dragonAtlasEmissiveTexture(),
    emissive: new THREE.Color('#ff2bd6'),
    emissiveIntensity: 0.6,
    roughness: 0.62,
    metalness: 0.24,
    alphaTest: 0.4,
  });
  const membraneMaterial = standard({
    map: dragonWingSailTexture(),
    emissiveMap: dragonWingSailEmissiveTexture(),
    emissive: new THREE.Color('#ff2bd6'),
    emissiveIntensity: 0.8,
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
    alphaTest: 0.45,
  });

  /* ------------------------------ hierarchy ------------------------------ */

  const body = new THREE.Group();
  body.position.y = 1.5;
  root.add(body);

  // The vanilla model is y-down with the head at -z. Rotating the model by PI
  // turns it into three.js y-up with the head at +z, matching the scenes.
  const model = new THREE.Group();
  model.rotation.x = Math.PI;
  model.scale.setScalar(U);
  model.position.set(0, 13 * U, 32 * U);
  body.add(model);

  const bodyPivot = new THREE.Group();
  bodyPivot.position.set(0, 3, 8);
  model.add(bodyPivot);

  /* -------------------------------- body -------------------------------- */

  addBox(bodyPivot, 24, 24, 64, -12, 1, -16, 0, 0, hideMaterial);
  addBox(bodyPivot, 2, 6, 12, -1, -5, -10, 220, 53, hideMaterial);
  addBox(bodyPivot, 2, 6, 12, -1, -5, 10, 220, 53, hideMaterial);
  addBox(bodyPivot, 2, 6, 12, -1, -5, 30, 220, 53, hideMaterial);

  /* -------------------------------- neck -------------------------------- */

  const neck: THREE.Group[] = [];
  let neckParent: THREE.Object3D = bodyPivot;
  for (let index = 0; index < 5; index += 1) {
    const segment = new THREE.Group();
    segment.position.set(0, index === 0 ? 17 : 0, index === 0 ? -20 : -10);
    neckParent.add(segment);
    addBox(segment, 10, 10, 10, -5, -5, -5, 192, 104, hideMaterial);
    addBox(segment, 2, 4, 6, -1, -9, -3, 48, 0, hideMaterial);
    neck.push(segment);
    neckParent = segment;
  }

  /* -------------------------------- head -------------------------------- */

  const head = new THREE.Group();
  head.position.set(0, 0, -10);
  neckParent.add(head);

  addBox(head, 12, 5, 16, -6, -1, -24, 176, 44, hideMaterial);
  addBox(head, 16, 16, 16, -8, -8, -10, 112, 30, hideMaterial);
  addBox(head, 2, 4, 6, -5, -12, -4, 0, 0, hideMaterial, true);
  addBox(head, 2, 2, 4, -5, -3, -22, 112, 0, hideMaterial);
  addBox(head, 2, 4, 6, 3, -12, -4, 0, 0, hideMaterial, true);
  addBox(head, 2, 2, 4, 3, -3, -22, 112, 0, hideMaterial);

  const jaw = new THREE.Group();
  jaw.position.set(0, 4, -8);
  head.add(jaw);
  addBox(jaw, 12, 4, 16, -6, 0, -16, 176, 65, hideMaterial);

  const eyeGlows: THREE.Sprite[] = [];
  for (const side of [-1, 1]) {
    const eyeGlow = glowSprite('#ff36e0', 6, 0.12);
    eyeGlow.position.set(side * 4.5, -3.5, -10.8);
    head.add(eyeGlow);
    eyeGlows.push(eyeGlow);
  }
  const mouthGlow = glowSprite('#ff36e0', 8, 0.05);
  mouthGlow.position.set(0, 2.5, -19);
  head.add(mouthGlow);

  /* -------------------------------- tail -------------------------------- */

  const tail: THREE.Group[] = [];
  let tailParent: THREE.Object3D = bodyPivot;
  for (let index = 0; index < 12; index += 1) {
    const segment = new THREE.Group();
    segment.position.set(0, index === 0 ? 7 : 0, index === 0 ? 52 : 10);
    tailParent.add(segment);
    addBox(segment, 10, 10, 10, -5, -5, -5, 192, 104, hideMaterial);
    addBox(segment, 2, 4, 6, -1, -9, -3, 48, 0, hideMaterial);
    tail.push(segment);
    tailParent = segment;
  }

  /* -------------------------------- wings ------------------------------- */

  const wingGlows: THREE.Sprite[] = [];
  const sails: Sail[] = [];

  const makeWing = (side: 1 | -1) => {
    const wing = new THREE.Group();
    wing.position.set(side * 12, -1, -14);
    bodyPivot.add(wing);

    const boneX = side === 1 ? 0 : -56;
    addBox(wing, 56, 8, 8, boneX, -4, -4, 112, 88, hideMaterial, side === -1);
    const mainSail = addSail(wing, 0, side * 56, 0, 0.5, 0, 0.5, side * 0.35, membraneMaterial);
    sails.push(mainSail.sail);

    const tip = new THREE.Group();
    tip.position.set(side * 56, 0, 0);
    wing.add(tip);

    addBox(tip, 56, 4, 4, side === 1 ? 0 : -56, -2, -2, 112, 136, hideMaterial, side === -1);
    const tipSail = addSail(tip, 0, side * 56, 0.5, 1, 0.5, 1, side * 0.35, membraneMaterial);
    sails.push(tipSail.sail);

    const tipGlow = glowSprite('#ff66ee', 9, 0.16);
    tipGlow.position.set(side * 52, 0, 2);
    tip.add(tipGlow);
    wingGlows.push(tipGlow);

    const rootGlow = glowSprite('#ff2bd6', 7, 0.1);
    rootGlow.position.set(0, 0, 0);
    wing.add(rootGlow);
    wingGlows.push(rootGlow);

    return { wing, tip };
  };
  const right = makeWing(1);
  const left = makeWing(-1);
  const wingR = right.wing;
  const wingL = left.wing;

  /* -------------------------------- legs -------------------------------- */

  const legs: DragonLeg[] = [];
  const legBases: { upper: number; lower: number; foot: number }[] = [];

  const addLeg = (side: number, front: boolean) => {
    const upper = new THREE.Group();
    upper.position.set(
      side * (front ? 12 : 16),
      front ? 14 : 10,
      front ? -14 : 26
    );
    upper.rotation.x = front ? 1.3 : 1.0;
    bodyPivot.add(upper);

    if (front) {
      addBox(upper, 8, 24, 8, -4, -4, -4, 112, 104, hideMaterial);
    } else {
      addBox(upper, 16, 32, 16, -8, -4, -8, 0, 0, hideMaterial);
    }

    const lower = new THREE.Group();
    lower.position.set(0, front ? 20 : 32, front ? -1 : -4);
    lower.rotation.x = front ? -0.5 : 0.5;
    upper.add(lower);

    if (front) {
      addBox(lower, 6, 24, 6, -3, -1, -3, 226, 138, hideMaterial);
    } else {
      addBox(lower, 12, 32, 12, -6, -2, 0, 196, 0, hideMaterial);
    }

    const foot = new THREE.Group();
    foot.position.set(0, front ? 23 : 31, front ? 0 : 4);
    foot.rotation.x = 0.75;
    lower.add(foot);

    if (front) {
      addBox(foot, 8, 4, 16, -4, 0, -12, 144, 104, hideMaterial);
    } else {
      addBox(foot, 18, 6, 24, -9, 0, -20, 112, 0, hideMaterial);
    }

    legs.push({ upper, lower, foot, side, front });
    legBases.push({ upper: upper.rotation.x, lower: lower.rotation.x, foot: foot.rotation.x });
  };

  addLeg(1, true);
  addLeg(-1, true);
  addLeg(1, false);
  addLeg(-1, false);

  /* -------------------------------- aura -------------------------------- */

  const auraCount = 72;
  const auraSeeds = (() => {
    const random = seeded(3301);
    return Array.from({ length: auraCount }, () => ({
      angle: random() * Math.PI * 2,
      radius: 0.7 + random() * 2.1,
      y: 0.3 + random() * 2.5,
      speed: (random() > 0.5 ? 1 : -1) * (0.15 + random() * 0.35),
      phase: random() * Math.PI * 2,
    }));
  })();
  const auraGeometry = new THREE.BufferGeometry();
  auraGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(auraCount * 3), 3)
  );
  const auraMaterial = new THREE.PointsMaterial({
    map: sparkTexture(),
    color: '#ff4de8',
    size: 0.065,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const aura = new THREE.Points(auraGeometry, auraMaterial);
  aura.frustumCulled = false;
  root.add(aura);

  /* ----------------------------- root glow ------------------------------ */

  const glow = glowSprite('#ff2bd6', 4.2, 0.28);
  glow.position.set(0, 1.6, 0);
  root.add(glow);

  const light = new THREE.PointLight('#ff36e0', 2.2, 10, 2);
  light.position.set(0, 1.9, 0.6);
  root.add(light);

  /* ------------------------------ animation ----------------------------- */

  const update = (pose: DragonPose, time = 0) => {
    root.position.set(pose.x ?? 0, pose.y ?? 0, pose.z ?? 0);
    root.rotation.set(pose.bodyPitch ?? 0, pose.yaw ?? 0, pose.bodyRoll ?? 0);
    root.scale.setScalar(pose.scale ?? 1);

    const flap = pose.flap ?? 0.3;
    const fold = pose.fold ?? 0;
    const spread = pose.wingSpread ?? 0;
    const glowStrength = Math.max(0, pose.glow ?? 0.5);
    const pulse = 0.5 + 0.5 * Math.sin(time * 2.3);

    // The torso breathes and answers the wing beat instead of holding still.
    const beat = Math.sin(time * 2.4);
    body.position.y =
      1.5 +
      Math.sin(time * 1.7) * 0.015 +
      (pose.hover ?? 0) * 0.08 +
      beat * 0.012 * (0.4 + flap);
    body.rotation.z = Math.sin(time * 0.9) * 0.006 + beat * 0.008 * flap;
    body.rotation.x = Math.sin(time * 1.15 + 0.6) * 0.007;
    body.rotation.y = Math.sin(time * 0.7 + 0.4) * 0.018 + beat * 0.012 * flap;

    const breathe = Math.sin(time * 1.7) * 0.02;

    const poseWing = (wing: THREE.Group, tip: THREE.Group, side: number) => {
      const phase = side * 0.16;
      if (pose.wingPhase !== undefined) {
        // 真实肌肉感非对称振翅：下拍迅猛有力（产生升力）、上抬稍缓并伴随外翼折叠回折（外翼延迟 0.85 rad 甩鞭！）
        const ph = pose.wingPhase + phase;
        const amp = pose.wingAmp ?? 1.0;
        const raw = Math.sin(ph);
        // 偏斜波形：下拍更快更深，上抬弧度优雅
        const stroke = raw + 0.24 * Math.sin(2 * ph - 0.55);
        const raise = 0.16 + stroke * 0.68 * amp;
        const upFold = Math.max(0, stroke);
        const sweep =
          0.12 +
          fold * 0.55 -
          spread * 0.48 +
          upFold * 0.22 * amp;
        const tipWave = Math.sin(ph - 0.85) + 0.22 * Math.sin(2 * (ph - 0.85) - 0.5);
        // 内翼抬升与前掠角
        wing.rotation.z = -side * raise;
        wing.rotation.y = -side * sweep;
        wing.rotation.x = -0.04 + Math.cos(ph) * 0.18 * amp;
        // 外翼滞后折叠甩鞭（保持 x=0 避免肘缝裂开）
        tip.rotation.z = side * (-tipWave * 0.52 * amp + 0.14);
        tip.rotation.x = 0;
        return;
      }
      const wingBeat = Math.sin(time * 2.4 + phase);
      const raise =
        0.14 + flap * 0.62 + breathe + wingBeat * (0.09 + flap * 0.22);
      const sweep =
        0.14 +
        fold * 0.62 -
        spread * 0.55 +
        Math.sin(time * 1.05 + phase * 0.5) * 0.035;
      const tipLag = Math.sin(time * 2.4 + phase - 0.8) * (0.05 + flap * 0.14);
      wing.rotation.z = -side * raise;
      wing.rotation.y = -side * sweep;
      wing.rotation.x = -0.03 + Math.sin(time * 2.4 + phase - 1.1) * flap * 0.12;
      tip.rotation.z = side * (raise * 0.08 + tipLag);
      tip.rotation.x = 0;
    };
    poseWing(wingR, right.tip, 1);
    poseWing(wingL, left.tip, -1);

    // The sail grid gets a slow travelling ripple plus a chordwise camber:
    // the membrane visibly billows through the beat instead of being a board.
    const flex = 0.55 + flap * 2.4;
    sails.forEach((sail) => {
      const attr = sail.geometry.getAttribute('position') as THREE.BufferAttribute;
      const array = attr.array as Float32Array;
      for (let index = 0; index < sail.span.length; index += 1) {
        const span = sail.span[index];
        const chord = sail.chord[index];
        const wave = Math.sin(time * 2.6 + sail.phase + span * 3.6 + chord * 1.1);
        const wave2 = Math.sin(time * 1.7 - sail.phase * 0.6 - span * 2.4 + chord * 2.3);
        const envelope = (0.25 + span * 0.9) * (0.2 + chord * 0.8);
        const camber = Math.sin(chord * Math.PI) * (0.6 + flap * 1.4);
        const offset =
          (wave * 1.5 + wave2 * 0.9) * flex * envelope + camber;
        array[index * 3 + 1] = sail.base[index * 3 + 1] + offset;
      }
      attr.needsUpdate = true;
      sail.geometry.computeVertexNormals();
    });

    const neckPitch = pose.neckPitch ?? 0;
    const neckYaw = pose.neckYaw ?? 0;
    const neckArc = pose.neckArc ?? 0;
    // A travelling S-wave runs up the neck; the head answers it a beat later
    // so the chain reads as muscle rather than a rigid pole. `neckArc` biases
    // the bend toward the upper segments, giving a C-curve on a roar.
    let neckPitchWave = 0;
    let neckYawWave = 0;
    neck.forEach((segment, index) => {
      const sway = Math.sin(time * 1.6 - index * 0.55);
      const swaySlow = Math.sin(time * 0.7 + index * 0.25);
      const pitchWave = sway * 0.042 + swaySlow * 0.012;
      const yawWave = Math.sin(time * 1.05 + index * 0.4) * 0.032;
      neckPitchWave += pitchWave;
      neckYawWave += yawWave;
      segment.rotation.x =
        neckPitch / neck.length + pitchWave + neckArc * (index - 1.5) * 0.06;
      segment.rotation.y = -neckYaw / neck.length + yawWave;
      segment.rotation.z = Math.sin(time * 0.85 + index * 0.3) * 0.014;
    });

    // The head partly counters the neck's sway to hold its gaze, then adds its
    // own slow look-around and nods — a visible rotation relative to the neck.
    head.rotation.x =
      (pose.headPitch ?? 0) -
      neckPitch * 0.45 -
      neckPitchWave * 0.3 +
      Math.sin(time * 1.3 + 0.7) * 0.04 +
      Math.sin(time * 0.42 + 2.4) * 0.026;
    head.rotation.y =
      -(pose.headYaw ?? 0) -
      neckYawWave * 0.45 +
      Math.sin(time * 0.6 + 0.8) * 0.07 +
      Math.sin(time * 1.7 + 2.1) * 0.02 +
      Math.sin(time * 0.31 + 1.2) * 0.055;
    head.rotation.z = -(pose.headRoll ?? 0) + Math.sin(time * 0.9 + 1.3) * 0.032;

    const jawOpen = pose.jaw ?? 0;
    jaw.rotation.x = jawOpen * 0.6 + Math.sin(time * 1.4) * 0.008;
    // An open jaw carries a fast, shallow shake through the skull, like the
    // growl pushing back against the neck.
    head.rotation.x += Math.sin(time * 9.7) * 0.022 * jawOpen;
    head.rotation.z += Math.sin(time * 8.3) * 0.016 * jawOpen;

    // The tail carries a faster whip plus a slower vertical curl and roll, all
    // phase-delayed down the twelve segments; `tailCurl` adds a progressive
    // upward hook so it arcs over the back instead of trailing like a rod.
    const tailAmp = pose.tailAmp ?? 0.5;
    const tailLift = pose.tailLift ?? 0;
    const tailYaw = pose.tailYaw ?? 0;
    const tailCurl = pose.tailCurl ?? 0;
    tail.forEach((segment, index) => {
      const tipPower = Math.pow((index + 1) / tail.length, 1.5);
      const whip = Math.sin(time * 2.0 - index * 0.48);
      const curl = Math.sin(time * 1.15 - index * 0.33);
      const slow = Math.sin(time * 0.55 + index * 0.18);
      segment.rotation.y =
        tailYaw / tail.length +
        whip * 0.15 * tailAmp * (0.34 + index * 0.1) +
        Math.sin(time * 0.5 + index * 0.85) * 0.016 * (0.4 + index * 0.05);
      segment.rotation.x =
        tailLift / tail.length +
        tailCurl * tipPower * 0.18 +
        curl * 0.026 * tailAmp * (0.5 + index * 0.06);
      segment.rotation.z = slow * 0.02 * tailAmp * (0.4 + index * 0.06);
    });

    // Limbs: hips fold the leg back under the body, knees stay bent and the
    // feet trail; a slow staggered paddle keeps the four legs from freezing.
    const tuckDefault = pose.legTuck ?? 0;
    const tuckFront = pose.legTuckFront ?? tuckDefault;
    const tuckHind = pose.legTuckHind ?? tuckDefault;
    const paddle = pose.legPaddle ?? 0;
    const reach = pose.legReach ?? 0;
    const legSpread = pose.legSpread ?? 0;
    legs.forEach((leg, index) => {
      const base = legBases[index];
      const tuck = leg.front ? tuckFront : tuckHind;
      // Stagger the four limbs so they never move in lockstep.
      const phase = leg.front
        ? leg.side > 0
          ? 0
          : Math.PI * 0.92
        : leg.side > 0
          ? Math.PI * 1.15
          : Math.PI * 0.25;
      const cycle = Math.sin(time * 1.9 + phase) * paddle;
      const drift = Math.sin(time * 1.1 + phase * 0.7) * 0.015;

      leg.upper.rotation.x =
        base.upper +
        tuck * (leg.front ? 0.5 : 0.36) -
        reach * (leg.front ? 0.62 : 0.5) +
        cycle * 0.3 +
        drift;
      leg.lower.rotation.x =
        base.lower -
        tuck * (leg.front ? 0.72 : 0.55) +
        reach * (leg.front ? 0.3 : 0.26) +
        cycle * 0.4;
      leg.foot.rotation.x =
        base.foot +
        tuck * (leg.front ? 0.36 : 0.3) -
        reach * (leg.front ? 0.24 : 0.2) -
        cycle * 0.24;
      leg.upper.rotation.z =
        leg.side * (legSpread * 0.2 + tuck * 0.05 + cycle * 0.06);
      leg.lower.rotation.z = leg.side * legSpread * 0.06;
    });

    const clampedGlow = Math.min(1.6, glowStrength);
    hideMaterial.emissiveIntensity = 0.42 + clampedGlow * 0.26 + pulse * 0.07;
    membraneMaterial.emissiveIntensity = 0.8 + clampedGlow * 0.4 + pulse * 0.1;

    (glow.material as THREE.SpriteMaterial).opacity = 0.05 + clampedGlow * 0.1;
    glow.scale.setScalar(3.0 + clampedGlow * 1.0 + Math.sin(time * 2.3) * 0.1);
    light.intensity = 0.45 + clampedGlow * 0.55;

    eyeGlows.forEach((eyeGlow) => {
      (eyeGlow.material as THREE.SpriteMaterial).opacity =
        0.08 + clampedGlow * 0.09 + pulse * 0.02;
      eyeGlow.scale.setScalar(5.0 + pulse * 0.8);
    });
    (mouthGlow.material as THREE.SpriteMaterial).opacity =
      (0.015 + jawOpen * 0.28) * (0.5 + clampedGlow * 0.5);
    mouthGlow.scale.setScalar(7 + jawOpen * 7);

    wingGlows.forEach((wingGlow) => {
      (wingGlow.material as THREE.SpriteMaterial).opacity = 0.05 + flap * 0.1;
    });

    const auraAttribute = aura.geometry.getAttribute('position') as THREE.BufferAttribute;
    auraSeeds.forEach((seed, index) => {
      const angle = seed.angle + time * seed.speed;
      const radius = seed.radius + Math.sin(time * 0.9 + seed.phase) * 0.1;
      const y = seed.y + Math.sin(time * 1.2 + seed.phase) * 0.16;
      auraAttribute.setXYZ(index, Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    });
    auraAttribute.needsUpdate = true;
    (aura.material as THREE.PointsMaterial).opacity = 0.12 + clampedGlow * 0.18;
  };

  return {
    root,
    update,
    glow,
    light,
    aura,
    parts: { body: bodyPivot, head, jaw, neck, tail, wingL, wingR, legs, wingGlows },
  };
};
