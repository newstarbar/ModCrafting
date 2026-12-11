import * as THREE from 'three';
import {
  ALLAY_MODEL_ELEMENTS,
  ALLAY_MODEL_TREE,
  ALLAY_TEXTURES,
  type AllayModelElement,
  type AllayModelTreeNode,
} from './allayModelData';
import { createShadow, glowSprite } from './three';

export type AllayPose = {
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  scale?: number;
  wing?: number;
  glow?: number;
  tilt?: number;
  /** Nose up (+) / down (−) in radians, on top of the yaw. */
  pitch?: number;
};

export type AllayRig = {
  root: THREE.Group;
  shadow: THREE.Mesh;
  trail: THREE.Group;
  update: (pose: AllayPose, time?: number) => void;
  setGlow: (color: string) => void;
};

type GroupNode = Extract<AllayModelTreeNode, { kind: 'group' }>;

/** Blockbench pixels → scene units. The model is ~10 px tall, ≈0.5 units. */
const MODEL_SCALE = 0.05;
/** Blockbench y=14 is the model's lowest point; sit it just above y=0. */
const MODEL_LIFT = 0.08 - 14 * MODEL_SCALE;
const DEG = Math.PI / 180;

const searchGroup = (name: string, nodes: AllayModelTreeNode[]): GroupNode | undefined => {
  for (const node of nodes) {
    if (node.kind !== 'group') continue;
    if (node.name === name) return node;
    const nested = searchGroup(name, node.children);
    if (nested) return nested;
  }
  return undefined;
};

const findGroup = (name: string): GroupNode => {
  const group = searchGroup(name, ALLAY_MODEL_TREE);
  if (!group) throw new Error(`Allay model is missing the "${name}" group`);
  return group;
};

const elementIndices = (group: GroupNode) =>
  group.children.filter((child): child is { kind: 'element'; index: number } => child.kind === 'element').map(
    (child) => child.index
  );

const groupOf = (name: string) => {
  const group = findGroup(name);
  const indices = elementIndices(group);
  if (indices.length === 0) throw new Error(`Allay group "${name}" has no elements`);
  return { group, indices };
};

/* ------------------------------------------------------------------ */
/* Texture                                                             */
/* ------------------------------------------------------------------ */

let cachedTexture: THREE.DataTexture | undefined;

const allayTexture = () => {
  if (cachedTexture) return cachedTexture;
  const source = ALLAY_TEXTURES[0];
  const binary = atob(source.rgbaBase64);
  const data = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) data[index] = binary.charCodeAt(index);
  const texture = new THREE.DataTexture(data, source.width, source.height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  // Data rows arrive top-down from sharp; UVs are authored in the same space.
  texture.flipY = false;
  texture.needsUpdate = true;
  cachedTexture = texture;
  return texture;
};

const allayMaterial = (options: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({
    map: allayTexture(),
    alphaTest: 0.5,
    roughness: 0.82,
    metalness: 0.02,
    emissive: new THREE.Color('#2b7f9c'),
    emissiveIntensity: 0.06,
    ...options,
  });

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

// BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z.
const FACE_ORDER = ['east', 'west', 'up', 'down', 'south', 'north'] as const;

const facesOf = (element: AllayModelElement) => {
  const inflate = element.inflate ?? 0;
  const from = element.from.map((value) => value - inflate);
  const to = element.to.map((value) => value + inflate);
  return { from, to };
};

/**
 * Writes Blockbench face UVs into a geometry whose four vertices per face are
 * ordered top-left, top-right, bottom-left, bottom-right.
 * Blockbench stores the uv rect as [x1,y1,x2,y2]; reversed pairs are intentional
 * and mirror the face texture.
 */
const writeFaceUVs = (
  geometry: THREE.BufferGeometry,
  element: AllayModelElement,
  faceOrder: readonly (typeof FACE_ORDER)[number][] = FACE_ORDER
) => {
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const width = ALLAY_TEXTURES[0].width;
  const height = ALLAY_TEXTURES[0].height;
  faceOrder.forEach((key, faceIndex) => {
    const face = element.faces[key];
    const [x1, y1, x2, y2] = face.uv;
    const base = faceIndex * 4;
    uv.setXY(base, x1 / width, y1 / height);
    uv.setXY(base + 1, x2 / width, y1 / height);
    uv.setXY(base + 2, x1 / width, y2 / height);
    uv.setXY(base + 3, x2 / width, y2 / height);
  });
  uv.needsUpdate = true;
};

const centerOf = (element: AllayModelElement) => {
  const { from, to } = facesOf(element);
  return new THREE.Vector3(
    (from[0] + to[0]) / 2,
    (from[1] + to[1]) / 2,
    (from[2] + to[2]) / 2
  );
};

const buildBox = (element: AllayModelElement, material: THREE.Material) => {
  const { from, to } = facesOf(element);
  const size = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const geometry = new THREE.BoxGeometry(
    Math.max(size[0], 0.002),
    Math.max(size[1], 0.002),
    Math.max(size[2], 0.002)
  );
  writeFaceUVs(geometry, element);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(centerOf(element));
  return mesh;
};

/**
 * Zero-thickness wing elements become a pair of cutout planes: one sampling the
 * east face, one sampling the west face, so both wing paintings are visible.
 */
const buildPlanes = (element: AllayModelElement, material: THREE.Material) => {
  const { from, to } = facesOf(element);
  const width = to[2] - from[2];
  const height = to[1] - from[1];
  const center = centerOf(element);
  const group = new THREE.Group();
  group.position.copy(center);

  const east = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  east.geometry.rotateY(Math.PI / 2);
  writeFaceUVs(east.geometry, element, ['east']);
  east.position.x = 0.0006;
  group.add(east);

  const west = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
  west.geometry.rotateY(-Math.PI / 2);
  writeFaceUVs(west.geometry, element, ['west']);
  west.position.x = -0.0006;
  group.add(west);

  return group;
};

const buildElement = (element: AllayModelElement, material: THREE.Material) => {
  const { from, to } = facesOf(element);
  const size = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const flat = size[0] < 0.01 || size[1] < 0.01 || size[2] < 0.01;
  return flat ? buildPlanes(element, material) : buildBox(element, material);
};

const attach = (
  parent: THREE.Object3D,
  pivot: THREE.Vector3,
  object: THREE.Object3D
) => {
  object.position.sub(pivot);
  parent.add(object);
};

/* ------------------------------------------------------------------ */
/* Rig                                                                 */
/* ------------------------------------------------------------------ */

export const createAllayRig = (): AllayRig => {
  const root = new THREE.Group();
  root.name = 'allay';
  // Yaw first, then pitch/bank in the allay's own frame — keeps fast turns
  // readable instead of tumbling through the wrong axis.
  root.rotation.order = 'YXZ';

  const model = new THREE.Group();
  model.rotation.y = Math.PI;
  model.scale.setScalar(MODEL_SCALE);
  model.position.y = MODEL_LIFT;
  root.add(model);

  const bodyMaterial = allayMaterial();
  const wingMaterial = allayMaterial();

  /* --- body ------------------------------------------------------ */
  const body = groupOf('body');
  for (const index of body.indices) {
    model.add(buildElement(ALLAY_MODEL_ELEMENTS[index], bodyMaterial));
  }

  /* --- head ------------------------------------------------------ */
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 19, 0);
  model.add(headPivot);
  const head = groupOf('head');
  for (const index of head.indices) {
    attach(headPivot, headPivot.position, buildElement(ALLAY_MODEL_ELEMENTS[index], bodyMaterial));
  }

  /* --- arms ------------------------------------------------------ */
  const makeArm = (name: 'right_arm' | 'left_arm', shoulder: THREE.Vector3) => {
    const { group, indices } = groupOf(name);
    const pivot = new THREE.Group();
    pivot.position.copy(shoulder);
    model.add(pivot);

    // Recreate Blockbench's baked group pose inside a shoulder-space pivot.
    const poseGroup = new THREE.Group();
    poseGroup.position.copy(new THREE.Vector3(...group.origin).sub(shoulder));
    poseGroup.rotation.set(
      group.rotation[0] * DEG,
      group.rotation[1] * DEG,
      group.rotation[2] * DEG
    );
    pivot.add(poseGroup);

    const origin = new THREE.Vector3(...group.origin);
    for (const index of indices) {
      const mesh = buildElement(ALLAY_MODEL_ELEMENTS[index], bodyMaterial);
      mesh.position.sub(origin);
      poseGroup.add(mesh);
    }
    return pivot;
  };
  const armR = makeArm('right_arm', new THREE.Vector3(3.8, 19, 0));
  const armL = makeArm('left_arm', new THREE.Vector3(-3.1, 19.1, 0.8));

  /* --- wings ----------------------------------------------------- */
  const wingGroup = groupOf('right_wing');
  const makeWing = (index: number, pivotX: number, pivotY: number) => {
    const element = ALLAY_MODEL_ELEMENTS[index];
    const pivot = new THREE.Group();
    pivot.position.set(pivotX, pivotY, 1);
    model.add(pivot);
    const wing = buildElement(element, wingMaterial);
    attach(pivot, pivot.position, wing);
    return pivot;
  };
  const wings = wingGroup.indices.map((index) => {
    const element = ALLAY_MODEL_ELEMENTS[index];
    const { from, to } = facesOf(element);
    return makeWing(index, from[0], (from[1] + to[1]) / 2);
  });

  /* --- glow, shadow, trail -------------------------------------- */
  const glow = glowSprite('#8fe4ff', 0.9, 0.45);
  glow.position.y = 0.28;
  root.add(glow);

  const shadow = createShadow(0.28);

  const trail = new THREE.Group();
  const trailSprites: THREE.Sprite[] = [];
  const history: THREE.Vector3[] = [];
  const TRAIL_COUNT = 20;
  for (let index = 0; index < TRAIL_COUNT; index += 1) {
    const sprite = glowSprite(
      '#7fd8ff',
      0.18 * (1 - index / TRAIL_COUNT),
      0.35 * (1 - index / TRAIL_COUNT)
    );
    sprite.material.depthWrite = false;
    trail.add(sprite);
    trailSprites.push(sprite);
    history.push(new THREE.Vector3());
  }

  const update = (pose: AllayPose, time = 0) => {
    root.position.set(pose.x ?? 0, pose.y ?? 0, pose.z ?? 0);
    root.rotation.y = pose.yaw ?? 0;
    root.rotation.x = pose.pitch ?? 0;
    root.rotation.z = pose.tilt ?? 0;
    const scale = pose.scale ?? 1;
    root.scale.setScalar(scale);

    const flap = pose.wing ?? Math.sin(time * 16) * 0.55;
    wings.forEach((wing, index) => {
      const phase = index * 0.45;
      const raise = index === 0 ? -0.62 : -0.46;
      // Three layers: the main beat, a slower figure-eight drift, and a
      // high-frequency feather shiver that keeps the shape from looking stamped.
      wing.rotation.x =
        raise +
        flap * (index === 0 ? 0.4 : 0.32) +
        Math.sin(time * 2.6 + phase) * 0.035;
      wing.rotation.y =
        (index === 0 ? 0.34 : -0.34) +
        Math.sin(time * 1.7 + phase) * 0.06 +
        flap * 0.04;
      wing.rotation.z =
        Math.sin(time * 5.2 + phase) * 0.035 + Math.cos(time * 3.4 + phase) * 0.02;
    });

    // The head leads the body: it looks into banks and counter-pitches the dive.
    headPivot.rotation.x = Math.sin(time * 2.0 + 0.4) * 0.04 - (pose.pitch ?? 0) * 0.55;
    headPivot.rotation.y =
      Math.sin(time * 0.9 + 0.35) * 0.16 +
      Math.sin(time * 2.3 + 1.7) * 0.03 +
      (pose.tilt ?? 0) * 0.12;

    // Arms trail the wingbeat a fraction of a beat late.
    armR.rotation.x = Math.sin(time * 2.2 + 0.4) * 0.1 - flap * 0.07;
    armL.rotation.x = Math.sin(time * 2.2 + 1.1) * 0.1 + flap * 0.06;
    armR.rotation.z = Math.sin(time * 1.8 + 0.9) * 0.05;
    armL.rotation.z = -Math.sin(time * 1.8 + 0.5) * 0.05;

    glow.scale.setScalar((0.9 + Math.sin(time * 5) * 0.08) * (pose.glow ?? 1) * scale);
    (glow.material as THREE.SpriteMaterial).opacity = 0.4 + Math.sin(time * 6) * 0.05;

    // A few millimetres of hover, so a held position never looks pinned.
    model.position.y = MODEL_LIFT + Math.sin(time * 2.2) * 0.008;

    root.updateWorldMatrix(true, false);
    const world = new THREE.Vector3();
    root.getWorldPosition(world);
    history.pop();
    history.unshift(world.clone());
    trailSprites.forEach((sprite, index) => {
      const point = history[Math.min(index, history.length - 1)];
      sprite.position.copy(point);
      sprite.position.y += Math.sin(time * 3 + index * 0.5) * 0.03;
    });

    shadow.position.set(pose.x ?? 0, 0.011, pose.z ?? 0);
    shadow.scale.setScalar(Math.max(0.2, 0.55 * scale));
  };

  const setGlow = (color: string) => {
    const material = glow.material as THREE.SpriteMaterial;
    material.map = glowSprite(color, 1, 1).material.map;
    material.needsUpdate = true;
  };

  return { root, shadow, trail, update, setGlow };
};
