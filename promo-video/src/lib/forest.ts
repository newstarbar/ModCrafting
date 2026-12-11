import * as THREE from 'three';
import { seeded } from './math';
import {
  autumnLeafTexture,
  barkTexture,
  birchBarkTexture,
  dirtTexture,
  glowTexture,
  grassGroundTexture,
  leafTexture,
} from './textures';

export type ForestOptions = {
  night?: boolean;
  seed?: number;
  treeCount?: number;
  framingTrees?: boolean;
  grass?: boolean;
  rays?: boolean;
};

export type ForestRig = {
  fireflies: THREE.Points;
  update: (time: number) => void;
  moon?: THREE.Sprite;
};

const treeMaterial = (night: boolean) =>
  new THREE.MeshStandardMaterial({
    map: leafTexture(),
    color: night ? '#5b7487' : '#ffffff',
    roughness: 0.95,
  });

const autumnMaterial = (night: boolean) =>
  new THREE.MeshStandardMaterial({
    map: autumnLeafTexture(),
    color: night ? '#6f7188' : '#ffffff',
    roughness: 0.95,
  });

const trunkMaterial = (birch: boolean, night: boolean) =>
  new THREE.MeshStandardMaterial({
    map: birch ? birchBarkTexture() : barkTexture(),
    color: night ? '#56657a' : '#ffffff',
    roughness: 1,
  });

export const createForest = (scene: THREE.Scene, options: ForestOptions = {}): ForestRig => {
  const night = Boolean(options.night);
  const seed = options.seed ?? 17;
  const random = seeded(seed);
  const treeCount = options.treeCount ?? 30;

  scene.background = new THREE.Color(night ? '#08111f' : '#a8c98a');
  scene.fog = new THREE.FogExp2(night ? '#08111f' : '#a8c98a', night ? 0.045 : 0.038);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(120, 120),
    new THREE.MeshStandardMaterial({
      map: grassGroundTexture(),
      color: night ? '#5e7390' : '#ffffff',
      roughness: 1,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  scene.add(ground);

  // A soft dirt path leading toward the discovery point.
  const path = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 14),
    new THREE.MeshStandardMaterial({
      map: dirtTexture(),
      color: night ? '#4b5668' : '#c2a37e',
      roughness: 1,
      transparent: true,
      opacity: 0.72,
    })
  );
  path.rotation.x = -Math.PI / 2;
  path.position.set(0, 0.008, 0.5);
  scene.add(path);

  const trunkGeometry = new THREE.BoxGeometry(0.52, 3.6, 0.52);
  const leafGeometry = new THREE.BoxGeometry(2.4, 1.5, 2.4);
  const smallLeafGeometry = new THREE.BoxGeometry(1.7, 1.2, 1.7);
  const greens = [treeMaterial(night), treeMaterial(night), autumnMaterial(night)];
  const trunks = [trunkMaterial(false, night), trunkMaterial(true, night)];

  const addTree = (x: number, z: number, variation: number, scale: number) => {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.scale.setScalar(scale);
    group.rotation.y = random() * Math.PI;

    const trunk = new THREE.Mesh(trunkGeometry, trunks[variation % trunks.length]);
    trunk.position.y = 1.8;
    group.add(trunk);

    const leafMaterial = greens[variation % greens.length];
    const clusters = 3 + Math.floor(random() * 3);
    for (let index = 0; index < clusters; index += 1) {
      const leaf = new THREE.Mesh(index === 0 ? leafGeometry : smallLeafGeometry, leafMaterial);
      leaf.position.set(
        (random() - 0.5) * 1.15,
        3.3 + index * 0.55 + random() * 0.35,
        (random() - 0.5) * 1.15
      );
      leaf.rotation.y = random() * Math.PI;
      leaf.rotation.z = (random() - 0.5) * 0.16;
      group.add(leaf);
    }
    scene.add(group);
  };

  // Ring of trees around the clearing, plus two big framing trees.
  for (let index = 0; index < treeCount; index += 1) {
    const angle = random() * Math.PI * 2;
    const radius = 5.5 + random() * 18;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius - 2;
    if (Math.abs(x) < 3.2 && z > -4 && z < 8) continue;
    addTree(x, z, index, 0.8 + random() * 0.7);
  }
  if (options.framingTrees !== false) {
    addTree(-5.6, 4.6, 1, 1.25);
    addTree(5.8, 3.8, 0, 1.35);
    addTree(-8.2, -1.5, 2, 1.05);
    addTree(8.6, -3.2, 1, 1.1);
  }

  // Grass blades.
  const dummy = new THREE.Object3D();
  if (options.grass !== false) {
    const grassGeometry = new THREE.PlaneGeometry(0.07, 0.32);
    grassGeometry.translate(0, 0.16, 0);
    const grassMaterial = new THREE.MeshStandardMaterial({
      color: night ? '#315045' : '#4e8d43',
      side: THREE.DoubleSide,
      roughness: 1,
    });
    const grassCount = 1400;
    const grass = new THREE.InstancedMesh(grassGeometry, grassMaterial, grassCount);
    for (let index = 0; index < grassCount; index += 1) {
      let x = 0;
      let z = 0;
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const angle = random() * Math.PI * 2;
        const radius = 1.5 + random() * 13;
        x = Math.cos(angle) * radius;
        z = Math.sin(angle) * radius + 0.5;
        if (!(Math.abs(x) < 1.4 && z > -6.5 && z < 7.5)) break;
      }
      dummy.position.set(x, 0, z);
      dummy.rotation.set(0, random() * Math.PI * 2, (random() - 0.5) * 0.3);
      dummy.scale.setScalar(0.7 + random() * 0.9);
      dummy.updateMatrix();
      grass.setMatrixAt(index, dummy.matrix);
    }
    grass.instanceMatrix.needsUpdate = true;
    scene.add(grass);
  }

  // Flowers.
  const flowerGeometry = new THREE.BoxGeometry(0.09, 0.09, 0.09);
  const flowerMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.8 });
  const flowerCount = 100;
  const flowers = new THREE.InstancedMesh(flowerGeometry, flowerMaterial, flowerCount);
  const flowerColors = ['#f2d45c', '#f27a7a', '#f2f2f2', '#c18df2', '#f2a54a'];
  const color = new THREE.Color();
  for (let index = 0; index < flowerCount; index += 1) {
    let x = 0;
    let z = 0;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const angle = random() * Math.PI * 2;
      const radius = 1.5 + random() * 10;
      x = Math.cos(angle) * radius;
      z = Math.sin(angle) * radius + 0.5;
      if (!(Math.abs(x) < 1.4 && z > -6.5 && z < 7.5)) break;
    }
    dummy.position.set(x, 0.14, z);
    dummy.rotation.set(0, random() * Math.PI, 0);
    dummy.scale.setScalar(0.6 + random() * 0.8);
    dummy.updateMatrix();
    flowers.setMatrixAt(index, dummy.matrix);
    color.set(night ? '#8fa6c2' : flowerColors[Math.floor(random() * flowerColors.length)]);
    flowers.setColorAt(index, color);
  }
  flowers.instanceMatrix.needsUpdate = true;
  if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
  scene.add(flowers);

  // Fireflies.
  const fireflyCount = 90;
  const positions = new Float32Array(fireflyCount * 3);
  const bases = new Float32Array(fireflyCount * 3);
  for (let index = 0; index < fireflyCount; index += 1) {
    const angle = random() * Math.PI * 2;
    const radius = 2 + random() * 12;
    const x = Math.cos(angle) * radius;
    const y = 0.5 + random() * 3.6;
    const z = Math.sin(angle) * radius;
    bases[index * 3] = x;
    bases[index * 3 + 1] = y;
    bases[index * 3 + 2] = z;
    positions[index * 3] = x;
    positions[index * 3 + 1] = y;
    positions[index * 3 + 2] = z;
  }
  const fireflyGeometry = new THREE.BufferGeometry();
  fireflyGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const fireflyMaterial = new THREE.PointsMaterial({
    map: glowTexture('#d8ff9a'),
    color: '#eaffb8',
    size: 0.16,
    transparent: true,
    opacity: night ? 1 : 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const fireflies = new THREE.Points(fireflyGeometry, fireflyMaterial);
  fireflies.frustumCulled = false;
  scene.add(fireflies);

  // Warm god rays.
  const shafts: THREE.Mesh[] = [];
  if (options.rays === false) {
    // Night scenes can opt out of the daytime shafts.
  } else {
  const shaftCanvas = document.createElement('canvas');
  shaftCanvas.width = 128;
  shaftCanvas.height = 512;
  const shaftContext = shaftCanvas.getContext('2d')!;
  const shaftGradient = shaftContext.createLinearGradient(0, 0, 0, 512);
  shaftGradient.addColorStop(0, 'rgba(255, 238, 184, 0.55)');
  shaftGradient.addColorStop(0.55, 'rgba(255, 231, 168, 0.18)');
  shaftGradient.addColorStop(1, 'rgba(255, 231, 168, 0)');
  shaftContext.fillStyle = shaftGradient;
  shaftContext.fillRect(0, 0, 128, 512);
  const shaftTexture = new THREE.CanvasTexture(shaftCanvas);
  shaftTexture.colorSpace = THREE.SRGBColorSpace;
  const shaftMaterial = new THREE.MeshBasicMaterial({
    map: shaftTexture,
    transparent: true,
    opacity: night ? 0.16 : 0.3,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  for (let index = 0; index < 7; index += 1) {
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(1.4 + random() * 2.2, 12), shaftMaterial);
    shaft.position.set(-8 + random() * 16, 5.4, -8 + random() * 12);
    shaft.rotation.z = -0.32 + random() * 0.18;
    shaft.rotation.y = random() * 0.6 - 0.3;
    shafts.push(shaft);
    scene.add(shaft);
  }
  }

  let moon: THREE.Sprite | undefined;
  if (night) {
    moon = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture('#dce8ff'),
        color: '#ffffff',
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    moon.position.set(-18, 18, -34);
    moon.scale.set(9, 9, 1);
    scene.add(moon);
  }

  const update = (time: number) => {
    const attribute = fireflyGeometry.getAttribute('position') as THREE.BufferAttribute;
    for (let index = 0; index < fireflyCount; index += 1) {
      const phase = index * 1.37;
      attribute.setX(index, bases[index * 3] + Math.sin(time * 0.35 + phase) * 0.4);
      attribute.setY(index, bases[index * 3 + 1] + Math.sin(time * 0.8 + phase * 1.7) * 0.25);
      attribute.setZ(index, bases[index * 3 + 2] + Math.cos(time * 0.28 + phase) * 0.4);
    }
    attribute.needsUpdate = true;
    shafts.forEach((shaft, index) => {
      (shaft.material as THREE.MeshBasicMaterial).opacity =
        (night ? 0.12 : 0.24) + Math.sin(time * 0.35 + index) * 0.035;
    });
  };

  return { fireflies, update, moon };
};
