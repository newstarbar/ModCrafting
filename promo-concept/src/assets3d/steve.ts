import * as THREE from 'three';
import { steveFaceTexture, steveSkinTexture, FaceExpression } from './textures';
import { STEVE_SKIN_TONE } from './steveSkinData';
import { createShadow } from './three';

type LimbPose = {
  swing?: number;
  spread?: number;
  bend?: number;
  length?: number;
};

export type StevePose = {
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  scale?: number;
  squash?: number;
  widthScale?: number;
  lean?: number;
  headPitch?: number;
  headYaw?: number;
  bob?: number;
  armL?: LimbPose;
  armR?: LimbPose;
  legL?: LimbPose;
  legR?: LimbPose;
  face?: FaceExpression;
  cape?: boolean;
  capeWave?: number;
};

export type SteveRig = {
  root: THREE.Group;
  shadow: THREE.Mesh;
  pickaxe: THREE.Group;
  update: (pose: StevePose, time?: number) => void;
  setFace: (expression: FaceExpression) => void;
  parts: {
    torso: THREE.Group;
    head: THREE.Group;
    armL: { shoulder: THREE.Group; elbow: THREE.Group; grip: THREE.Group };
    armR: { shoulder: THREE.Group; elbow: THREE.Group; grip: THREE.Group };
    legL: { hip: THREE.Group; knee: THREE.Group };
    legR: { hip: THREE.Group; knee: THREE.Group };
  };
  materials: {
    body: THREE.MeshStandardMaterial;
    sleeve: THREE.MeshStandardMaterial;
    skin: THREE.MeshStandardMaterial;
    pants: THREE.MeshStandardMaterial;
    shoe: THREE.MeshStandardMaterial;
    hair: THREE.MeshStandardMaterial;
  };
};

const BOX = { width: 0.48, height: 0.72, depth: 0.24 };
const LIMB = { width: 0.24, height: 0.36, depth: 0.24 };
const HEAD = 0.48;

type SkinRect = [number, number, number, number];

const SKIN_SIZE = 64;

/** [ +X, -X, +Y, -Y, +Z, -Z ] rects in the 64x64 skin, top-left origin. */
const HEAD_RECTS: SkinRect[] = [
  [0, 8, 8, 8],
  [16, 8, 8, 8],
  [8, 0, 8, 8],
  [16, 0, 8, 8],
  [8, 8, 8, 8],
  [24, 8, 8, 8],
];

const BODY_RECTS: SkinRect[] = [
  [16, 20, 4, 12],
  [28, 20, 4, 12],
  [20, 16, 8, 4],
  [28, 16, 8, 4],
  [20, 20, 8, 12],
  [32, 20, 8, 12],
];

const UPPER_ARM_RECTS: Record<'L' | 'R', SkinRect[]> = {
  R: [
    [40, 20, 4, 4],
    [48, 20, 4, 4],
    [44, 16, 4, 4],
    [40, 24, 4, 4],
    [44, 20, 4, 4],
    [52, 20, 4, 4],
  ],
  L: [
    [32, 52, 4, 4],
    [40, 52, 4, 4],
    [36, 48, 4, 4],
    [32, 56, 4, 4],
    [36, 52, 4, 4],
    [44, 52, 4, 4],
  ],
};

const LOWER_ARM_RECTS: Record<'L' | 'R', SkinRect[]> = {
  R: [
    [40, 24, 4, 8],
    [48, 24, 4, 8],
    [40, 24, 4, 4],
    [40, 30, 4, 2],
    [44, 24, 4, 8],
    [52, 24, 4, 8],
  ],
  L: [
    [32, 56, 4, 8],
    [40, 56, 4, 8],
    [32, 56, 4, 4],
    [32, 62, 4, 2],
    [36, 56, 4, 8],
    [44, 56, 4, 8],
  ],
};

const HAND_RECTS: Record<'L' | 'R', SkinRect[]> = {
  R: Array.from({ length: 6 }, () => [40, 30, 4, 2] as SkinRect),
  L: Array.from({ length: 6 }, () => [32, 62, 4, 2] as SkinRect),
};

const UPPER_LEG_RECTS: Record<'L' | 'R', SkinRect[]> = {
  R: [
    [0, 20, 4, 6],
    [8, 20, 4, 6],
    [4, 16, 4, 4],
    [0, 26, 4, 4],
    [4, 20, 4, 6],
    [12, 20, 4, 6],
  ],
  L: [
    [16, 52, 4, 6],
    [24, 52, 4, 6],
    [20, 48, 4, 4],
    [16, 58, 4, 4],
    [20, 52, 4, 6],
    [28, 52, 4, 6],
  ],
};

const LOWER_LEG_RECTS: Record<'L' | 'R', SkinRect[]> = {
  R: [
    [0, 26, 4, 4],
    [8, 26, 4, 4],
    [0, 26, 4, 4],
    [0, 30, 4, 2],
    [4, 26, 4, 4],
    [12, 26, 4, 4],
  ],
  L: [
    [16, 58, 4, 4],
    [24, 58, 4, 4],
    [16, 58, 4, 4],
    [16, 62, 4, 2],
    [20, 58, 4, 4],
    [28, 58, 4, 4],
  ],
};

const SHOE_RECTS: Record<'L' | 'R', SkinRect[]> = {
  R: Array.from({ length: 6 }, () => [0, 30, 4, 2] as SkinRect),
  L: Array.from({ length: 6 }, () => [16, 62, 4, 2] as SkinRect),
};

function applySkinUVs(
  geometry: THREE.BoxGeometry,
  rects: SkinRect[],
  screenFace = false
) {
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  for (let face = 0; face < 6; face += 1) {
    const base = face * 4;
    let u0: number;
    let u1: number;
    let v0: number;
    let v1: number;
    if (screenFace && face === 4) {
      u0 = 0;
      u1 = 1;
      v0 = 0;
      v1 = 1;
    } else {
      const [x, y, w, h] = rects[face];
      u0 = x / SKIN_SIZE;
      u1 = (x + w) / SKIN_SIZE;
      v1 = 1 - y / SKIN_SIZE;
      v0 = 1 - (y + h) / SKIN_SIZE;
    }
    uv.setXY(base + 0, u0, v1);
    uv.setXY(base + 1, u1, v1);
    uv.setXY(base + 2, u0, v0);
    uv.setXY(base + 3, u1, v0);
  }
  uv.needsUpdate = true;
}

const standard = (options: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02, ...options });

export const createSteveRig = (): SteveRig => {
  const root = new THREE.Group();
  root.name = 'steve';

  const skinTexture = steveSkinTexture();
  const bodyMaterial = standard({ map: skinTexture });
  const sleeveMaterial = standard({ map: skinTexture });
  const skinMaterial = standard({ map: skinTexture });
  const pantsMaterial = standard({ map: skinTexture });
  const shoeMaterial = standard({ map: skinTexture });
  const hairMaterial = standard({ map: skinTexture });
  const neckMaterial = standard({ color: STEVE_SKIN_TONE });

  const hips = new THREE.Group();
  hips.position.y = 0.8;
  root.add(hips);

  const torso = new THREE.Group();
  hips.add(torso);

  const bodyGeometry = new THREE.BoxGeometry(BOX.width, BOX.height, BOX.depth);
  applySkinUVs(bodyGeometry, BODY_RECTS);
  const body = new THREE.Mesh(bodyGeometry, bodyMaterial);
  body.position.y = BOX.height / 2;
  torso.add(body);

  // Neck/collar
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.2), neckMaterial);
  collar.position.y = BOX.height + 0.02;
  torso.add(collar);

  const headPivot = new THREE.Group();
  headPivot.position.y = BOX.height + 0.02;
  torso.add(headPivot);

  const faceMaterial = new THREE.MeshStandardMaterial({
    map: steveFaceTexture('neutral'),
    roughness: 0.9,
    metalness: 0,
  });
  const headMaterials: THREE.Material[] = [
    skinMaterial,
    skinMaterial,
    skinMaterial,
    skinMaterial,
    faceMaterial,
    skinMaterial,
  ];
  const headGeometry = new THREE.BoxGeometry(HEAD, HEAD, HEAD);
  applySkinUVs(headGeometry, HEAD_RECTS, true);
  const head = new THREE.Mesh(headGeometry, headMaterials);
  head.position.y = HEAD / 2;
  headPivot.add(head);

  const makeArm = (side: -1 | 1, key: 'L' | 'R') => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * (BOX.width / 2 + LIMB.width / 2), BOX.height - 0.08, 0);
    torso.add(shoulder);

    const upperGeometry = new THREE.BoxGeometry(LIMB.width, LIMB.height, LIMB.depth);
    applySkinUVs(upperGeometry, UPPER_ARM_RECTS[key]);
    const upper = new THREE.Mesh(upperGeometry, sleeveMaterial);
    upper.position.y = -LIMB.height / 2;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.y = -LIMB.height;
    shoulder.add(elbow);

    const lowerGeometry = new THREE.BoxGeometry(LIMB.width, LIMB.height, LIMB.depth);
    applySkinUVs(lowerGeometry, LOWER_ARM_RECTS[key]);
    const lower = new THREE.Mesh(lowerGeometry, skinMaterial);
    lower.position.y = -LIMB.height / 2;
    elbow.add(lower);

    const handGeometry = new THREE.BoxGeometry(LIMB.width * 0.9, 0.08, LIMB.depth * 0.9);
    applySkinUVs(handGeometry, HAND_RECTS[key]);
    const hand = new THREE.Mesh(handGeometry, skinMaterial);
    hand.position.y = -LIMB.height - 0.03;
    elbow.add(hand);

    const grip = new THREE.Group();
    grip.position.y = -LIMB.height - 0.04;
    elbow.add(grip);

    return { shoulder, elbow, grip };
  };

  const armL = makeArm(-1, 'L');
  const armR = makeArm(1, 'R');

  const createPickaxe = () => {
    const handleMaterial = standard({ color: '#7a5230', roughness: 0.95 });
    const headMaterial = standard({ color: '#b9c6d2', roughness: 0.35, metalness: 0.55 });
    const group = new THREE.Group();

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.92, 0.055), handleMaterial);
    handle.position.y = -0.43;
    group.add(handle);

    const head = new THREE.Group();
    head.position.y = -0.87;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.075, 0.075), headMaterial);
    bar.position.y = 0.02;
    head.add(bar);
    const tipLeft = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.075, 0.075), headMaterial);
    tipLeft.position.set(-0.35, 0.08, 0);
    tipLeft.rotation.z = -0.5;
    head.add(tipLeft);
    const tipRight = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.075, 0.075), headMaterial);
    tipRight.position.set(0.35, 0.08, 0);
    tipRight.rotation.z = 0.5;
    head.add(tipRight);
    const binding = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.13, 0.08), standard({ color: '#4a3a2a' }));
    binding.position.y = -0.02;
    head.add(binding);
    group.add(head);

    group.rotation.z = 0.12;
    group.position.set(0, -0.02, 0);
    group.visible = false;
    armR.grip.add(group);
    return group;
  };

  const pickaxe = createPickaxe();

  const makeLeg = (side: -1 | 1, key: 'L' | 'R') => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.12, 0, 0);
    hips.add(hip);

    const upperGeometry = new THREE.BoxGeometry(LIMB.width, LIMB.height, LIMB.depth);
    applySkinUVs(upperGeometry, UPPER_LEG_RECTS[key]);
    const upper = new THREE.Mesh(upperGeometry, pantsMaterial);
    upper.position.y = -LIMB.height / 2;
    hip.add(upper);

    const knee = new THREE.Group();
    knee.position.y = -LIMB.height;
    hip.add(knee);

    const lowerGeometry = new THREE.BoxGeometry(LIMB.width, LIMB.height, LIMB.depth);
    applySkinUVs(lowerGeometry, LOWER_LEG_RECTS[key]);
    const lower = new THREE.Mesh(lowerGeometry, pantsMaterial);
    lower.position.y = -LIMB.height / 2;
    knee.add(lower);

    const shoeGeometry = new THREE.BoxGeometry(LIMB.width * 1.02, 0.08, LIMB.depth * 1.25);
    applySkinUVs(shoeGeometry, SHOE_RECTS[key]);
    const shoe = new THREE.Mesh(shoeGeometry, shoeMaterial);
    shoe.position.set(0, -LIMB.height - 0.03, 0.03);
    knee.add(shoe);

    return { hip, knee };
  };

  const legL = makeLeg(-1, 'L');
  const legR = makeLeg(1, 'R');

  // A creator's cape pivoted at the shoulders BEHIND armor chestplate (z = -0.205, strictly outside back trim at -0.185).
  const capePivot = new THREE.Group();
  capePivot.position.set(0, BOX.height - 0.03, -0.205);
  capePivot.visible = false;
  torso.add(capePivot);

  const capeGeometry = new THREE.PlaneGeometry(0.50, 0.72, 6, 8);
  const capeTexture = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 48;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#1a2140';
    ctx.fillRect(0, 0, 32, 48);
    ctx.fillStyle = '#26335e';
    for (let y = 0; y < 48; y += 4) ctx.fillRect(0, y, 32, 1);
    ctx.fillStyle = '#4d9fff';
    ctx.fillRect(0, 0, 32, 3);
    ctx.fillRect(0, 44, 32, 2);
    ctx.fillStyle = '#8fe4ff';
    ctx.fillRect(12, 20, 8, 2);
    ctx.fillRect(15, 17, 2, 8);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    return texture;
  })();
  const capeMaterial = new THREE.MeshStandardMaterial({
    map: capeTexture,
    side: THREE.DoubleSide,
    roughness: 0.9,
    transparent: true,
  });
  const cape = new THREE.Mesh(capeGeometry, capeMaterial);
  cape.position.set(0, -0.36, 0);
  capePivot.add(cape);
  const capeBase = capeGeometry.attributes.position.array.slice() as Float32Array;

  const shadow = createShadow(0.5);

  let currentFace: FaceExpression = 'neutral';
  const setFace = (expression: FaceExpression) => {
    if (expression === currentFace) return;
    currentFace = expression;
    faceMaterial.map = steveFaceTexture(expression);
    faceMaterial.needsUpdate = true;
  };

  const update = (pose: StevePose, time = 0) => {
    root.position.set(pose.x ?? 0, pose.y ?? 0, pose.z ?? 0);
    root.rotation.y = pose.yaw ?? 0;
    const scale = pose.scale ?? 1;
    const squash = pose.squash ?? 1;
    const widthScale = pose.widthScale ?? 1;
    const lateral = widthScale / Math.sqrt(squash);
    root.scale.set(scale * lateral, scale * squash, scale * lateral);

    // Breathing rides under every authored bob, so even a held pose stays alive.
    hips.position.y = 0.8 + (pose.bob ?? 0) + Math.sin(time * 1.55) * 0.006;
    torso.rotation.x = pose.lean ?? 0;
    headPivot.rotation.x = pose.headPitch ?? 0;
    headPivot.rotation.y = pose.headYaw ?? 0;

    const applyArm = (
      arm: { shoulder: THREE.Group; elbow: THREE.Group },
      value: LimbPose | undefined
    ) => {
      arm.shoulder.rotation.x = value?.swing ?? 0;
      arm.shoulder.rotation.z = value?.spread ?? 0;
      arm.elbow.rotation.x = value?.bend ?? 0;
      arm.shoulder.scale.y = value?.length ?? 1;
    };
    applyArm(armL, pose.armL);
    applyArm(armR, pose.armR);

    const applyLeg = (
      leg: { hip: THREE.Group; knee: THREE.Group },
      value: LimbPose | undefined
    ) => {
      leg.hip.rotation.x = value?.swing ?? 0;
      leg.hip.rotation.z = value?.spread ?? 0;
      leg.knee.rotation.x = value?.bend ?? 0;
      leg.hip.scale.y = value?.length ?? 1;
    };
    applyLeg(legL, pose.legL);
    applyLeg(legR, pose.legR);

    capePivot.visible = Boolean(pose.cape);
    if (capePivot.visible) {
      const positions = capeGeometry.attributes.position.array as Float32Array;
      const wave = Math.max(0, pose.capeWave ?? 0.25);
      for (let index = 0; index < positions.length; index += 3) {
        const baseX = capeBase[index];
        const baseY = capeBase[index + 1];
        // hang = 0 at pinned shoulders (baseY = +0.36), 1 at billowing hem (baseY = -0.36)
        const hang = Math.max(0, Math.min(1, (0.36 - baseY) / 0.72));
        positions[index] = baseX + Math.sin(time * 4.2 + hang * 3.4) * 0.045 * hang;
        // Billow strictly toward -Z (backward away from armor), zero forward clipping!
        positions[index + 2] = -0.04 * hang + Math.sin(time * 3.6 + hang * 2.8) * 0.038 * hang * hang;
      }
      capeGeometry.attributes.position.needsUpdate = true;
      // Positive X rotation swings hanging -Y cape cleanly toward -Z (backward behind Steve)
      capePivot.rotation.x = Math.min(1.18, 0.14 + wave * 0.42 + Math.sin(time * 3.4) * 0.05);
    }

    shadow.position.set(pose.x ?? 0, 0.012, pose.z ?? 0);
    const heightLift = Math.max(0, pose.y ?? 0);
    const shadowScale = Math.max(0.35, 1.05 - heightLift * 0.22) * scale;
    shadow.scale.set(shadowScale * 1.25, shadowScale * 0.8, 1);
    (shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.08, 0.5 - heightLift * 0.12);
    setFace(pose.face ?? 'neutral');
  };

  return {
    root,
    shadow,
    pickaxe,
    update,
    setFace,
    parts: {
      torso,
      head: headPivot,
      armL,
      armR,
      legL,
      legR,
    },
    materials: {
      body: bodyMaterial,
      sleeve: sleeveMaterial,
      skin: skinMaterial,
      pants: pantsMaterial,
      shoe: shoeMaterial,
      hair: hairMaterial,
    },
  };
};
