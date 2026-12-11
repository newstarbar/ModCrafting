import * as THREE from 'three';
import {
  MOONWOOD_COVER,
  MOONWOOD_FULL,
  MOONWOOD_HEIGHTS,
  MOONWOOD_MOUTH,
  MOONWOOD_ORIGIN,
  MOONWOOD_QUANT,
  MOONWOOD_SIZE,
  type MoonwoodGroup,
} from './moonwoodData';
import {
  moonwoodBarkTexture,
  moonwoodGrainTexture,
  moonwoodLeafTexture,
  moonwoodPlantTexture,
  moonwoodWaterTexture,
} from './textures';

/** The spirit tree sits on the scene origin; its mouth faces +Z. */
export const MOONWOOD_TREE = {
  x: 0,
  z: 0,
  mouth: { x: 0, y: 2.4, faceZ: 2.5 },
  crownY: 29,
} as const;

const W = MOONWOOD_SIZE[0];
const D = MOONWOOD_SIZE[2];

const decode = (base64: string): ArrayBuffer => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
};

// sRGB byte -> linear float, for vertex colours.
const SRGB_TO_LINEAR = (() => {
  const table = new Float32Array(256);
  for (let index = 0; index < 256; index += 1) {
    const value = index / 255;
    table[index] = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }
  return table;
})();

const heights = new Int8Array(decode(MOONWOOD_HEIGHTS));

/** Terrain surface height relative to the tree mouth floor, bilinear. */
export const moonwoodHeightAt = (x: number, z: number): number => {
  // Block index coordinates: block 32's centre is scene x = 0.
  const fx = THREE.MathUtils.clamp(x + MOONWOOD_ORIGIN[0] - 0.5, 0, W - 1.001);
  const fz = THREE.MathUtils.clamp(z + MOONWOOD_ORIGIN[2] - 0.5, 0, D - 1.001);
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const tx = fx - x0;
  const tz = fz - z0;
  const x1 = Math.min(x0 + 1, W - 1);
  const z1 = Math.min(z0 + 1, D - 1);
  const h00 = heights[x0 * D + z0];
  const h10 = heights[x1 * D + z0];
  const h01 = heights[x0 * D + z1];
  const h11 = heights[x1 * D + z1];
  return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
};

const buildGroupGeometry = (group: MoonwoodGroup): THREE.BufferGeometry | null => {
  if (!group.count) return null;
  const positions = new Int16Array(decode(group.positions));
  const normals = new Int8Array(decode(group.normals));
  const colors = new Uint8Array(decode(group.colors));
  const uvs = new Uint8Array(decode(group.uvs));
  const indices = new Uint32Array(decode(group.indices));

  const vertexCount = positions.length / 3;
  const positionArray = new Float32Array(positions.length);
  const normalArray = new Float32Array(normals.length);
  const colorArray = new Float32Array(colors.length);
  const quant = MOONWOOD_QUANT;
  for (let index = 0; index < positions.length; index += 1) {
    positionArray[index] = positions[index] / quant;
  }
  for (let index = 0; index < normals.length; index += 1) {
    normalArray[index] = normals[index] / 127;
  }
  for (let index = 0; index < colors.length; index += 1) {
    colorArray[index] = SRGB_TO_LINEAR[colors[index]];
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positionArray, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normalArray, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colorArray, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Uint8Array(uvs), 2, true));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
};

const makeMaterials = () => ({
  solid: new THREE.MeshLambertMaterial({
    map: moonwoodGrainTexture(),
    vertexColors: true,
  }),
  log: new THREE.MeshLambertMaterial({
    map: moonwoodBarkTexture(),
    vertexColors: true,
  }),
  leaf: new THREE.MeshLambertMaterial({
    map: moonwoodLeafTexture(),
    vertexColors: true,
  }),
  plant: new THREE.MeshLambertMaterial({
    map: moonwoodPlantTexture(),
    vertexColors: true,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
  }),
  carpet: new THREE.MeshLambertMaterial({
    map: moonwoodGrainTexture(),
    vertexColors: true,
    side: THREE.DoubleSide,
  }),
  glow: new THREE.MeshBasicMaterial({
    vertexColors: true,
    toneMapped: false,
  }),
  glass: new THREE.MeshLambertMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  }),
  water: new THREE.MeshLambertMaterial({
    map: moonwoodWaterTexture(),
    vertexColors: true,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
    side: THREE.DoubleSide,
    emissive: new THREE.Color('#0d2438'),
    emissiveIntensity: 0.5,
  }),
});

export type MoonwoodOptions = {
  /** Use the close-up chunk around the spirit tree instead of the full glade. */
  mouth?: boolean;
  /** Skip building the breakable bark plug. */
  noCover?: boolean;
};

export type MoonwoodRig = {
  root: THREE.Group;
  cover: THREE.Group;
  coverBlocks: Array<{ mesh: THREE.Mesh; base: THREE.Vector3; seed: number }>;
  heightAt: (x: number, z: number) => number;
  setCoverVisible: (visible: boolean) => void;
};

/** Build the Moonwood voxel map at the spirit tree origin. */
export const createMoonwood = (
  scene: THREE.Scene,
  options: MoonwoodOptions = {}
): MoonwoodRig => {
  const root = new THREE.Group();
  root.name = 'moonwood';
  const materials = makeMaterials();
  const data = options.mouth ? MOONWOOD_MOUTH : MOONWOOD_FULL;

  (Object.keys(data) as Array<keyof typeof materials>).forEach((key) => {
    const geometry = buildGroupGeometry(data[key]);
    if (!geometry) return;
    const mesh = new THREE.Mesh(geometry, materials[key]);
    mesh.name = `moonwood-${String(key)}`;
    root.add(mesh);
  });
  scene.add(root);

  const cover = new THREE.Group();
  cover.name = 'moonwood-cover';
  const coverMaterial = new THREE.MeshLambertMaterial({
    map: moonwoodBarkTexture(),
    color: '#634a33',
  });
  const coverGeometry = new THREE.BoxGeometry(1, 1, 1);
  const coverBlocks: MoonwoodRig['coverBlocks'] = [];
  if (!options.noCover) {
    MOONWOOD_COVER.forEach((cell, index) => {
      const mesh = new THREE.Mesh(coverGeometry, coverMaterial);
      const base = new THREE.Vector3(cell.x + 0.5, cell.y + 0.5, cell.z + 0.5);
      mesh.position.copy(base);
      mesh.rotation.set(0, 0, 0);
      cover.add(mesh);
      coverBlocks.push({ mesh, base, seed: index });
    });
    scene.add(cover);
  }

  return {
    root,
    cover,
    coverBlocks,
    heightAt: moonwoodHeightAt,
    setCoverVisible: (visible: boolean) => {
      cover.visible = visible;
    },
  };
};
