import React from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThreeCanvas, ThreeBuild, addLights, glowSprite } from '../lib/three';
import { createSteveRig } from '../lib/steve';
import { createAllayRig } from '../lib/allay';
import { createDragonRig } from '../lib/dragon';
import { DragonHUD } from '../ui/DragonHUD';
import {
  clamp01,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  kf,
  lerp,
  seg,
  seeded,
} from '../lib/math';
import { repeatTexture, stageFloorTexture } from '../lib/stage';
import {
  barkTexture,
  doorTexture,
  dirtTexture,
  grassGroundTexture,
  grassSideTexture,
  hologramGridTexture,
  leafTexture,
  panelTexture,
  plasterTexture,
  roofTexture,
  sparkTexture,
  stoneTexture,
} from '../lib/textures';

const POD = new THREE.Vector3(-1.15, 2.35, 0);
const BURST = 7.3;
const SMASH = 10.5;
const BREACH = 12.55;
const CEILING_Y = 8.4;

const standard = (options: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.04, ...options });

const box = (
  width: number,
  height: number,
  depth: number,
  material: THREE.Material | THREE.Material[],
  x = 0,
  y = 0,
  z = 0
) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  return mesh;
};

const CAPTIONS: { start: number; end: number; text: string }[] = [
  { start: 1.2, end: 5.4, text: '细节从 16 拉到 64，鳞片一片片长出来' },
  { start: 5.6, end: 7.15, text: '体型 1.0 → 20.0 …… 好像推过头了' },
  { start: 7.2, end: 8.05, text: '等等，预览容器装不下——' },
  { start: 8.15, end: 10.9, text: '它出来了。' },
  { start: 11.0, end: 12.45, text: '尾巴扫过刚建好的房子' },
  { start: 12.6, end: 16.4, text: '天花板，也没拦住它' },
  { start: 16.6, end: 20.8, text: '……我们是不是闯祸了' },
  { start: 21.0, end: 23.9, text: '结构完整度 23%' },
  { start: 24.1, end: 27.5, text: '那就再造一套更精细的装备' },
];

const captionAt = (time: number) => {
  let text = '';
  let opacity = 0;
  for (const caption of CAPTIONS) {
    if (time < caption.start - 0.3 || time > caption.end + 0.3) continue;
    const p = Math.min(
      seg(time, caption.start, caption.start + 0.28),
      1 - seg(time, caption.end - 0.22, caption.end + 0.06)
    );
    if (p > opacity) {
      opacity = p;
      text = caption.text;
    }
  }
  return { text, opacity };
};

const build: ThreeBuild = ({ scene, camera }) => {
  scene.background = new THREE.Color('#05060a');
  scene.fog = new THREE.FogExp2('#05060a', 0.024);

  addLights(scene, {
    hemisphere: ['#6d5a8f', '#0a0a11', 0.6],
    ambient: ['#b9a4e6', 0.18],
  });

  const key = new THREE.DirectionalLight('#d8c7ff', 0.85);
  key.position.set(6, 9, 7);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#7c3aed', 1.05);
  rim.position.set(-7, 4, -8);
  scene.add(rim);
  const warm = new THREE.DirectionalLight('#ffb86b', 0.25);
  warm.position.set(8, 3, 4);
  scene.add(warm);
  const fill = new THREE.DirectionalLight('#ddd6fe', 1.35);
  fill.position.set(2, 5, 12);
  scene.add(fill);
  const frontGlow = new THREE.PointLight('#c4b5fd', 1.3, 26, 2);
  frontGlow.position.set(0.5, 4.5, 8);
  scene.add(frontGlow);

  /* ------------------------------ stage ------------------------------ */
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 34),
    new THREE.MeshBasicMaterial({ map: stageFloorTexture(), transparent: true, opacity: 0.7 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.01;
  scene.add(floor);

  const grid = new THREE.Mesh(
    new THREE.PlaneGeometry(44, 44),
    new THREE.MeshBasicMaterial({
      map: repeatTexture(hologramGridTexture(), 14, 14),
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  grid.rotation.x = -Math.PI / 2;
  grid.position.y = 0.02;
  scene.add(grid);

  const backPanel = (
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    accent: string
  ) => {
    const texture = panelTexture(`bio-${x}-${z}`, '生物预览', accent);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    mesh.position.set(x, y, z);
    scene.add(mesh);
  };
  backPanel(-8.5, 4.2, -9.5, 7, 3.6, '#c084fc');
  backPanel(0, 5.2, -12.5, 9, 4.4, '#4d9fff');
  backPanel(8.4, 3.9, -9.5, 7, 3.6, '#c084fc');

  /* ------------------------------ pod ------------------------------ */
  const pod = new THREE.Group();
  pod.position.copy(POD);
  scene.add(pod);

  const glassMaterial = new THREE.MeshStandardMaterial({
    color: '#bdeeff',
    transparent: true,
    opacity: 0.13,
    roughness: 0.15,
    metalness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
    emissive: new THREE.Color('#3b82f6'),
    emissiveIntensity: 0.35,
  });
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.28, 2.5, 48, 1, true), glassMaterial);
  pod.add(glass);

  const baseMaterial = standard({ color: '#141a24', metalness: 0.5, roughness: 0.4 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.72, 0.22, 40), baseMaterial);
  base.position.y = -1.36;
  pod.add(base);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.34, 1.34, 0.1, 40), baseMaterial);
  cap.position.y = 1.3;
  pod.add(cap);

  const ringMaterial = new THREE.MeshStandardMaterial({
    color: '#7fe6ff',
    emissive: new THREE.Color('#38bdf8'),
    emissiveIntensity: 1.6,
    roughness: 0.3,
    metalness: 0.5,
  });
  const podRings: THREE.Mesh[] = [];
  [-1.2, -0.4, 0.4, 1.2].forEach((y) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.035, 8, 64), ringMaterial);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    pod.add(ring);
    podRings.push(ring);
  });

  const stripMat = new THREE.MeshStandardMaterial({
    color: '#a855f7',
    emissive: new THREE.Color('#a855f7'),
    emissiveIntensity: 1.2,
    transparent: true,
    opacity: 0.35,
  });
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    const strip = box(0.03, 2.2, 0.03, stripMat, Math.cos(angle) * 1.29, 0, Math.sin(angle) * 1.29);
    pod.add(strip);
  }

  const crackPositions: number[] = [];
  for (let i = 0; i < 9; i += 1) {
    let angle = (i / 9) * Math.PI * 2 + 0.2;
    let y = 1.05 - (i % 3) * 0.5;
    for (let j = 0; j < 4; j += 1) {
      const nextAngle = angle + (j % 2 === 0 ? 0.15 : -0.12);
      const nextY = y - 0.32;
      crackPositions.push(
        Math.cos(angle) * 1.3,
        y,
        Math.sin(angle) * 1.3,
        Math.cos(nextAngle) * 1.3,
        nextY,
        Math.sin(nextAngle) * 1.3
      );
      angle = nextAngle;
      y = nextY;
    }
  }
  const crackGeometry = new THREE.BufferGeometry();
  crackGeometry.setAttribute('position', new THREE.Float32BufferAttribute(crackPositions, 3));
  const crackMaterial = new THREE.LineBasicMaterial({
    color: '#e9fbff',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const cracks = new THREE.LineSegments(crackGeometry, crackMaterial);
  pod.add(cracks);

  const podGlow = glowSprite('#a855f7', 4.5, 0.24);
  pod.add(podGlow);
  const podLight = new THREE.PointLight('#a855f7', 1.4, 8, 2);
  podLight.position.set(0, 0, 0.2);
  pod.add(podLight);
  const podFlashSprite = glowSprite('#f3e8ff', 2, 0);
  podFlashSprite.position.set(0, 0.2, 0.4);
  scene.add(podFlashSprite);

  /* ------------------------------ dragon ------------------------------ */
  const dragon = createDragonRig();
  scene.add(dragon.root);
  dragon.root.visible = true;

  // A hot flare in the mouth sells the skyward roar; it lives in head space
  // (model pixels) so it tracks the jaw without any per-frame matrix math.
  const roarGlow = glowSprite('#ff5ce6', 24, 0);
  roarGlow.position.set(0, 2.5, -21);
  dragon.parts.head.add(roarGlow);

  // Three billboard shock rings pushed out down the throat axis during the
  // roar; billboards keep them readable from any camera angle.
  const roarRingTexture = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(64, 64, 34, 64, 64, 62);
    gradient.addColorStop(0, 'rgba(255,120,235,0)');
    gradient.addColorStop(0.55, 'rgba(255,120,235,0.95)');
    gradient.addColorStop(0.8, 'rgba(255,60,220,0.4)');
    gradient.addColorStop(1, 'rgba(255,60,220,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(64, 64, 64, 0, Math.PI * 2);
    ctx.fill();
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  })();
  const roarRings: THREE.Sprite[] = [];
  for (let i = 0; i < 3; i += 1) {
    const ring = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: roarRingTexture,
        color: '#ffd7fb',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    ring.position.set(0, 2, -24);
    ring.visible = false;
    dragon.parts.head.add(ring);
    roarRings.push(ring);
  }

  /* ------------------------------ heroes ------------------------------ */
  const steve = createSteveRig();
  scene.add(steve.root);
  scene.add(steve.shadow);

  const allay = createAllayRig();
  scene.add(allay.root);
  scene.add(allay.shadow);
  scene.add(allay.trail);

  /* ------------------------------ cottage diorama ------------------------------ */
  const diorama = new THREE.Group();
  diorama.position.set(3.35, 0, -1.55);
  scene.add(diorama);

  const dirt = standard({ map: dirtTexture() });
  const grassTop = standard({ map: grassGroundTexture() });
  const grassSide = standard({ map: grassSideTexture() });
  const stone = standard({ map: stoneTexture() });
  const plaster = standard({ map: plasterTexture() });
  const timber = standard({ map: barkTexture(), color: '#8a6646' });
  const roof = standard({ map: roofTexture(), color: '#d39a82' });
  const door = standard({ map: doorTexture() });
  const leaves = standard({ map: leafTexture() });
  const windowGlow = new THREE.MeshStandardMaterial({
    color: '#ffd98a',
    emissive: new THREE.Color('#ffb347'),
    emissiveIntensity: 1.6,
    roughness: 0.3,
  });

  const island = box(3.8, 0.55, 3.0, dirt, 0, 0.98, 0);
  const islandTop = box(3.82, 0.1, 3.02, grassTop, 0, 1.3, 0);
  islandTop.material = [grassSide, grassSide, grassTop, dirt, grassSide, grassSide];
  diorama.add(island, islandTop);
  for (let i = 0; i < 4; i += 1) {
    const rock = box(0.6 - i * 0.08, 0.4 + (i % 2) * 0.2, 0.55, stone, -1.1 + i * 0.7, 0.6 - (i % 2) * 0.12, -0.6 + (i % 2) * 0.9);
    diorama.add(rock);
  }

  const house = new THREE.Group();
  house.position.y = 1.35;
  diorama.add(house);

  // The diorama cottage is built from 0.2-unit Minecraft cubes, so when the
  // dragon's tail hits it the whole thing comes apart as blocks instead of as
  // sliding wall panels. Every cube keeps its own ballistic arc and settles
  // flat on the island (or on the stage floor if it is knocked clear).
  const BLOCK = 0.2;
  const blockGeometry = new THREE.BoxGeometry(BLOCK, BLOCK, BLOCK);
  const blockRandom = seeded(8271);

  type Piece = {
    mesh: THREE.Mesh;
    p0: THREE.Vector3;
    v: THREE.Vector3;
    spin: THREE.Vector3;
    restYaw: number;
    delay: number;
  };
  const pieces: Piece[] = [];

  const addBlock = (
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    launch = 1
  ) => {
    const mesh = new THREE.Mesh(blockGeometry, material);
    mesh.position.set(x, y, z);
    house.add(mesh);
    const outward = x / 1.1;
    // West-side blocks (closest to the incoming tail) leave first; the roof
    // starts a beat later and mostly drops instead of fountaining upward.
    const delay =
      clamp01((x + 1.0) / 2.0) * 0.06 + (y > 1.0 ? 0.05 : 0) + blockRandom() * 0.03;
    pieces.push({
      mesh,
      p0: new THREE.Vector3(x, y, z),
      v: new THREE.Vector3(
        (1.0 + blockRandom() * 1.45 + outward * 0.5) * launch,
        (0.85 + blockRandom() * 1.4 + (y > 1.0 ? 0.1 : 0)) * launch,
        ((blockRandom() - 0.5) * 1.15 - 0.12) * launch
      ),
      spin: new THREE.Vector3(
        (blockRandom() - 0.5) * 10,
        (blockRandom() - 0.5) * 9,
        (blockRandom() - 0.5) * 8
      ),
      restYaw: Math.floor(blockRandom() * 4) * (Math.PI / 2),
      delay,
    });
  };

  const bx = (i: number) => (i - 4.5) * BLOCK;
  const bz = (j: number) => (j - 3) * BLOCK;

  // Ten blocks wide, seven deep, five high; timber corners and top beam,
  // plaster infill, a two-block door and glowing windows on the front.
  for (const y of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    for (let i = 0; i < 10; i += 1) {
      for (let j = 0; j < 7; j += 1) {
        const frontBack = j === 0 || j === 6;
        const side = i === 0 || i === 9;
        if (!frontBack && !side) continue;
        let material = plaster;
        if (y === 0.9 || (frontBack && side)) material = timber;
        if (j === 6 && (i === 4 || i === 5) && y < 0.7) material = door;
        else if (j === 6 && (i === 1 || i === 8) && y === 0.7) material = windowGlow;
        else if (j === 6 && (i === 3 || i === 6)) material = timber;
        addBlock(material, bx(i), y, bz(j));
      }
    }
  }

  // Stepped gable roof; the ridge runs along z, so the stepped triangle faces
  // the camera like a vanilla cottage. Gable walls fill in under the steps.
  const roofHeight = [1.1, 1.3, 1.5, 1.7, 1.9, 1.9, 1.7, 1.5, 1.3, 1.1];
  for (let i = 0; i < 10; i += 1) {
    const y = roofHeight[i];
    for (let j = 0; j < 7; j += 1) {
      addBlock(roof, bx(i), y, bz(j), 1.1);
    }
    for (const j of [0, 6]) {
      for (let gy = 1.1; gy < y - 0.01; gy += BLOCK) {
        addBlock(plaster, bx(i), gy, bz(j), 1.1);
      }
    }
  }

  // Chimney on the east slope.
  for (let k = 0; k < 3; k += 1) {
    addBlock(stone, bx(7), 1.7 + k * BLOCK, bz(2), 1.2);
  }

  // Two little block trees.
  for (const side of [-1, 1]) {
    const x = side * 1.44;
    const z = 1.12;
    for (let k = 0; k < 3; k += 1) {
      addBlock(timber, x, 0.1 + k * BLOCK, z, 0.9);
    }
    addBlock(leaves, x, 0.7, z, 0.9);
    addBlock(leaves, x, 0.9, z, 0.9);
    addBlock(leaves, x - side * BLOCK, 0.9, z, 0.9);
    addBlock(leaves, x + side * BLOCK, 0.9, z, 0.9);
    addBlock(leaves, x, 0.9, z - BLOCK, 0.9);
    addBlock(leaves, x, 0.9, z + BLOCK, 0.9);
    addBlock(leaves, x - side * BLOCK, 0.9, z - BLOCK, 0.9);
    addBlock(leaves, x + side * BLOCK, 0.9, z - BLOCK, 0.9);
    addBlock(leaves, x - side * BLOCK, 0.9, z + BLOCK, 0.9);
    addBlock(leaves, x + side * BLOCK, 0.9, z + BLOCK, 0.9);
    addBlock(leaves, x, 1.1, z, 0.9);
  }

  const houseLight = new THREE.PointLight('#ffb347', 1.1, 5, 2);
  houseLight.position.set(0.4, 1.8, 1.2);
  diorama.add(houseLight);

  const smashGlow = glowSprite('#ffcf9a', 1.5, 0);
  smashGlow.position.set(0, 1.4, 0.6);
  diorama.add(smashGlow);

  const smokePuffs: THREE.Sprite[] = [];
  for (let i = 0; i < 12; i += 1) {
    const puff = glowSprite('#c9b4a8', 0.6, 0);
    puff.position.set(
      (Math.sin(i * 2.4) * 1.4),
      0.8 + Math.abs(Math.cos(i * 1.3)) * 1.6,
      Math.sin(i * 1.9) * 1.0
    );
    diorama.add(puff);
    smokePuffs.push(puff);
  }

  /* ------------------------------ ceiling ------------------------------ */
  const ceilingMaterial = standard({ color: '#0d1018', roughness: 0.92, metalness: 0.2 });
  const slab = (width: number, depth: number, x: number, z: number) => {
    scene.add(box(width, 0.26, depth, ceilingMaterial, x, CEILING_Y, z));
  };
  slab(9, 10, -7, 0);
  slab(9, 10, 7, 0);
  slab(5, 5.5, 0, 5.25);
  slab(5, 5.5, 0, -5.25);

  const addCeilingGrid = (width: number, depth: number, x: number, z: number) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, depth),
      new THREE.MeshBasicMaterial({
        map: repeatTexture(hologramGridTexture(), width / 4, depth / 4),
        transparent: true,
        opacity: 0.16,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(x, CEILING_Y - 0.14, z);
    scene.add(mesh);
  };
  addCeilingGrid(9, 10, -7, 0);
  addCeilingGrid(9, 10, 7, 0);
  addCeilingGrid(5, 5.5, 0, 5.25);
  addCeilingGrid(5, 5.5, 0, -5.25);

  const holeRimMaterial = new THREE.MeshBasicMaterial({
    color: '#c084fc',
    transparent: true,
    opacity: 0.65,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const rimPieces: THREE.Mesh[] = [];
  [
    [5.1, 0.05, 0.06, 0, 0, 2.53],
    [5.1, 0.05, 0.06, 0, 0, -2.53],
    [0.06, 0.05, 5.0, 2.53, 0, 0],
    [0.06, 0.05, 5.0, -2.53, 0, 0],
  ].forEach(([w, h, d, x, y, z]) => {
    const pieceMesh = box(w, h, d, holeRimMaterial, x, CEILING_Y - 0.16, z);
    pieceMesh.visible = false;
    scene.add(pieceMesh);
    rimPieces.push(pieceMesh);
  });

  const sealMaterial = standard({ color: '#0e1119', roughness: 0.9, metalness: 0.2 });
  const seal = box(5.0, 0.22, 5.0, sealMaterial, 0, CEILING_Y, 0);
  scene.add(seal);
  const sealGrid = new THREE.Mesh(
    new THREE.PlaneGeometry(5, 5),
    new THREE.MeshBasicMaterial({
      map: repeatTexture(hologramGridTexture(), 2, 2),
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  sealGrid.rotation.x = Math.PI / 2;
  sealGrid.position.set(0, CEILING_Y - 0.13, 0);
  scene.add(sealGrid);

  const holeBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(2.4, 3.6, 10, 32, 1, true),
    new THREE.MeshBasicMaterial({
      color: '#a855f7',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  holeBeam.position.set(0, CEILING_Y + 4.4, 0);
  scene.add(holeBeam);
  const holeGlow = glowSprite('#c084fc', 9, 0);
  holeGlow.position.set(0, CEILING_Y - 0.4, 0);
  scene.add(holeGlow);

  const chunkMaterial = standard({ color: '#11141d', roughness: 0.9, metalness: 0.2 });
  const chunks: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; p0: THREE.Vector3 }[] = [];
  for (let i = 0; i < 22; i += 1) {
    const size = 0.24 + (i % 4) * 0.12;
    const mesh = box(size, size * 0.6, size, chunkMaterial);
    mesh.visible = false;
    scene.add(mesh);
    const angle = (i / 22) * Math.PI * 2;
    const radius = 0.8 + (i % 5) * 0.55;
    chunks.push({
      mesh,
      p0: new THREE.Vector3(Math.cos(angle) * radius, CEILING_Y - 0.2, Math.sin(angle) * radius),
      v: new THREE.Vector3(Math.cos(angle) * (0.7 + (i % 3) * 0.5), -0.6 - (i % 4) * 0.4, Math.sin(angle) * 0.8),
      spin: new THREE.Vector3(Math.sin(i) * 4, Math.cos(i * 2) * 4, Math.sin(i * 3) * 3),
    });
  }

  /* ------------------------------ forge portal ------------------------------ */
  const forge = new THREE.Group();
  forge.position.set(1.55, 1.4, 1.6);
  forge.visible = false;
  scene.add(forge);
  const forgeTexture = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 768;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 768);
    ctx.strokeStyle = 'rgba(255, 214, 130, 0.5)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(22, 22, 468, 724, 18);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 226, 160, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(38, 38, 436, 692, 12);
    ctx.stroke();
    const glow = ctx.createRadialGradient(256, 360, 40, 256, 360, 360);
    glow.addColorStop(0, 'rgba(255, 233, 176, 0.5)');
    glow.addColorStop(0.45, 'rgba(255, 189, 84, 0.22)');
    glow.addColorStop(1, 'rgba(120, 60, 10, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 512, 768);

    ctx.strokeStyle = 'rgba(255, 214, 130, 0.42)';
    ctx.lineWidth = 2;
    [110, 150, 190].forEach((radius) => {
      ctx.beginPath();
      ctx.arc(256, 350, radius, 0, Math.PI * 2);
      ctx.stroke();
    });
    for (let i = 0; i < 18; i += 1) {
      const angle = (i / 18) * Math.PI * 2;
      ctx.strokeStyle = `rgba(255, 207, 92, ${i % 3 === 0 ? 0.4 : 0.18})`;
      ctx.beginPath();
      ctx.moveTo(256 + Math.cos(angle) * 120, 350 + Math.sin(angle) * 120);
      ctx.lineTo(256 + Math.cos(angle) * 215, 350 + Math.sin(angle) * 215);
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(256, 330);
    ctx.rotate(-Math.PI / 4);
    ctx.fillStyle = 'rgba(255, 241, 205, 0.9)';
    ctx.shadowColor = 'rgba(255, 190, 70, 0.9)';
    ctx.shadowBlur = 24;
    ctx.fillRect(-14, -190, 28, 280);
    ctx.beginPath();
    ctx.moveTo(0, -230);
    ctx.lineTo(24, -176);
    ctx.lineTo(-24, -176);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 207, 92, 0.95)';
    ctx.fillRect(-64, 84, 128, 20);
    ctx.fillRect(-12, 104, 24, 80);
    ctx.beginPath();
    ctx.arc(0, 196, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(255, 226, 160, 0.7)';
    ctx.font = '500 22px "Cascadia Code", "Consolas", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('F O R G E', 256, 700);

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  })();
  const forgePlaneMaterial = new THREE.MeshBasicMaterial({
    map: forgeTexture,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const forgePlane = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 2.5), forgePlaneMaterial);
  forgePlane.position.y = 1.3;
  forge.add(forgePlane);
  const forgeGlow = glowSprite('#ffcf5c', 3.4, 0.4);
  forgeGlow.position.set(0, 1.35, 0.1);
  forge.add(forgeGlow);
  const forgeLight = new THREE.PointLight('#ffcf5c', 0, 9, 2);
  forgeLight.position.set(0, 1.4, 1.2);
  forge.add(forgeLight);

  /* ------------------------------ burst shards ------------------------------ */
  const shardMaterial = new THREE.MeshStandardMaterial({
    color: '#cdf3ff',
    transparent: true,
    opacity: 0.55,
    roughness: 0.15,
    metalness: 0.2,
    emissive: new THREE.Color('#7fe6ff'),
    emissiveIntensity: 0.7,
    depthWrite: false,
  });
  const shards: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; p0: THREE.Vector3 }[] = [];
  for (let i = 0; i < 26; i += 1) {
    const mesh = new THREE.Mesh(new THREE.ConeGeometry(0.09 + (i % 3) * 0.04, 0.3, 3), shardMaterial);
    mesh.visible = false;
    scene.add(mesh);
    const angle = (i / 26) * Math.PI * 2;
    shards.push({
      mesh,
      p0: new THREE.Vector3(POD.x + Math.cos(angle) * 1.25, POD.y - 0.8 + (i % 4) * 0.5, POD.z + Math.sin(angle) * 1.25),
      v: new THREE.Vector3(Math.cos(angle) * (1.4 + (i % 4) * 0.7), 1.6 + (i % 5) * 0.8, Math.sin(angle) * (1.4 + (i % 4) * 0.6)),
      spin: new THREE.Vector3(Math.sin(i) * 8, Math.cos(i) * 8, Math.sin(i * 2) * 6),
    });
  }

  const burstGlow = glowSprite('#c084fc', 8, 0);
  burstGlow.position.copy(POD);
  scene.add(burstGlow);

  /* ------------------------------ tether ------------------------------ */
  const tetherGeometry = new THREE.BufferGeometry();
  tetherGeometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6 * 2 * 3), 3));
  const tetherMaterial = new THREE.LineBasicMaterial({
    color: '#d8b4fe',
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const tether = new THREE.LineSegments(tetherGeometry, tetherMaterial);
  scene.add(tether);

  const ambientDust = (() => {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.sin(i * 12.9898) * 43758.5453) % 16;
      positions[i * 3 + 1] = 0.4 + Math.abs(Math.sin(i * 7.23)) * 7;
      positions[i * 3 + 2] = (Math.cos(i * 4.17) * 12345.678) % 12;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: '#c4b5fd',
      size: 0.06,
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    scene.add(points);
    return points;
  })();

  // A soft contact shadow and a follow light keep the huge body readable
  // against the dark stage and anchor it over the grid.
  const shadowTexture = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    gradient.addColorStop(0, 'rgba(0,0,0,0.62)');
    gradient.addColorStop(0.55, 'rgba(0,0,0,0.3)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  })();
  const dragonShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: shadowTexture,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    })
  );
  dragonShadow.rotation.x = -Math.PI / 2;
  dragonShadow.position.y = 0.035;
  scene.add(dragonShadow);

  const dragonKey = new THREE.PointLight('#efe3ff', 2.6, 13, 2);
  scene.add(dragonKey);
  // A second, cooler light sits between the camera and the dragon once the
  // action moves above the ceiling, so the dark scales still read as a body.
  const dragonFill = new THREE.PointLight('#dbe6ff', 0, 14, 2);
  scene.add(dragonFill);

  // Beyond the broken ceiling: a cold star field and a faint violet nebula so
  // the dragon has a place to fly to instead of an empty black frame.
  const starRandom = seeded(5150);
  const starPositions = new Float32Array(240 * 3);
  for (let index = 0; index < 240; index += 1) {
    const angle = starRandom() * Math.PI * 2;
    const radius = 9 + starRandom() * 25;
    starPositions[index * 3] = Math.cos(angle) * radius;
    starPositions[index * 3 + 1] = 9.4 + starRandom() * 17;
    starPositions[index * 3 + 2] = Math.sin(angle) * radius - 1;
  }
  const stars = new THREE.Points(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.BufferAttribute(starPositions, 3)
    ),
    new THREE.PointsMaterial({
      map: sparkTexture(),
      color: '#dbe7ff',
      size: 0.17,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      fog: false,
    })
  );
  stars.frustumCulled = false;
  scene.add(stars);

  // A tight, brighter cluster right above the breach. These are the stars the
  // camera looks up at from inside the room, so the hole reads as a way out to
  // the sky instead of a flat dark cut-out.
  const holeStarRandom = seeded(9182);
  const holeStarPositions = new Float32Array(96 * 3);
  for (let index = 0; index < 96; index += 1) {
    holeStarPositions[index * 3] = (holeStarRandom() * 2 - 1) * 3.2;
    holeStarPositions[index * 3 + 1] = 9.6 + holeStarRandom() * 5.8;
    holeStarPositions[index * 3 + 2] = (holeStarRandom() * 2 - 1) * 3.2 - 0.6;
  }
  const holeStars = new THREE.Points(
    new THREE.BufferGeometry().setAttribute(
      'position',
      new THREE.BufferAttribute(holeStarPositions, 3)
    ),
    new THREE.PointsMaterial({
      map: sparkTexture(),
      color: '#f2ecff',
      size: 0.24,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
      fog: false,
    })
  );
  holeStars.frustumCulled = false;
  scene.add(holeStars);
  const voidNebula = glowSprite('#7c3aed', 26, 0.055);
  voidNebula.position.set(-10, 16, 14);
  scene.add(voidNebula);
  const voidNebulaB = glowSprite('#3b0764', 30, 0.05);
  voidNebulaB.position.set(8, 19, 12);
  scene.add(voidNebulaB);

  const camLook = new THREE.Vector3();

  const update = ({ time }: { time: number }) => {
    const t = time;
    const charge = seg(t, 2.6, 3.3) * (1 - seg(t, 7.2, 7.5));
    const burst = seg(t, BURST, BURST + 0.5);
    const burstFade = 1 - seg(t, BURST + 0.05, BURST + 0.9);

    /* ----- dragon ----- */
    const babyScale = 0.3 + 0.34 * seg(t, 4.7, 6.85) + 0.12 * seg(t, 6.85, 7.28);
    const tremble = seg(t, 6.4, 7.28);
    const pop = easeOutBack(seg(t, BURST, BURST + 0.32));
    const adultScale = 1.42;
    let scale = babyScale;
    let rootX = POD.x;
    let rootY = POD.y - 1.55 * babyScale + 0.08 + Math.sin(t * 1.8) * 0.04;
    let rootZ = POD.z;
    let yaw = -0.55 + Math.sin(t * 0.5) * 0.12;
    let flap = 0.3 + Math.sin(t * 2.2) * 0.16;
    let fold = 0.5;
    let neckPitch = -0.15;
    let neckYaw = 0;
    let headPitch = -0.08 + Math.sin(t * 0.8) * 0.04;
    let headYaw = 0;
    let jaw = 0.08 + Math.max(0, Math.sin(t * 1.6)) * 0.08;
    let tailAmp = 0.5;
    let tailLift = 0.15;
    let tailYaw = 0;
    let tailCurl = 0;
    let bodyPitch = 0;
    let bodyRoll = 0;
    let legTuck = 0;
    let legTuckFront = 0;
    let legTuckHind = 0;
    let legPaddle = 0;
    let legReach = 0;
    let legSpread = 0;
    let wingSpread = 0;
    let headRoll = 0;
    let neckArc = 0;
    let glow = 0.45;
    let hover = 0;

    if (t >= BURST && t < 12.3) {
      // The first thing it does after bursting out is rear back and roar at
      // the sky; the tail sweep only comes after it has noticed the cottage.
      const roar = kf(t, [
        [7.45, 0],
        [7.9, 1],
        [8.9, 1],
        [9.35, 0.35],
        [9.8, 0],
      ]);
      const notice = seg(t, 8.7, 9.35) * (1 - seg(t, 9.85, 10.15));
      const wind = kf(t, [
        [9.15, 0],
        [10.02, 1],
        [10.35, 0.35],
        [10.8, 0],
      ]);
      const whip = kf(t, [
        [10.08, 0],
        [10.48, 1.15],
        [10.8, 0.95],
        [11.3, 0.8],
      ]);
      const hold = seg(t, 10.55, 11.2);
      const crouch = seg(t, 11.4, 12.05);
      const hoverBob = Math.sin(t * 1.55) * 0.03 + Math.sin(t * 3.05) * 0.012;
      const shrink = seg(t, 12.1, 12.55);

      scale = lerp(babyScale, adultScale, pop) * (1 - shrink * 0.55);
      rootX =
        lerp(POD.x, -1.1, pop) -
        wind * 0.15 +
        whip * 0.28 +
        crouch * 0.12 +
        Math.sin(t * 0.8) * 0.05;
      rootZ = lerp(POD.z, 0.5, pop) + roar * 0.03 - wind * 0.1 + whip * 0.12;
      rootY =
        lerp(POD.y - 1.55 * babyScale + 0.08, 1.05, pop) +
        hoverBob +
        roar * 0.3 -
        wind * 0.14 +
        whip * 0.06 -
        crouch * 0.5;
      yaw =
        lerp(-0.55, -0.95, seg(t, BURST, BURST + 0.5)) +
        Math.sin(t * 0.55) * 0.03;
      yaw += notice * 0.1;
      yaw -= whip * 0.4;

      fold = lerp(0.5, 0.06, seg(t, BURST, BURST + 0.4)) + wind * 0.06;
      flap =
        0.3 +
        Math.sin(t * 2.1) * 0.06 +
        roar * (0.24 + (0.5 + 0.5 * Math.sin(t * 7.2)) * 0.14) +
        wind * 0.1 +
        whip * 0.22 -
        crouch * 0.35;
      wingSpread = 0.08 + roar * 0.3 + wind * 0.05 + whip * 0.16 + crouch * 0.04;
      neckPitch = -0.24 - roar * 0.95 + wind * 0.4 + hold * 0.08 + crouch * 0.18;
      neckYaw = -0.04 + notice * 0.45 - whip * 0.4;
      neckArc = 0.12 + roar * 1.2 - wind * 0.25;
      headPitch = -0.12 - roar * 0.55 + wind * 0.12 + crouch * 0.22;
      headYaw = notice * 0.75 - whip * 0.55;
      headRoll = -notice * 0.18 + whip * 0.14;
      jaw =
        0.08 +
        roar * (1.02 + Math.sin(t * 7.5) * 0.08) +
        wind * 0.1 +
        hold * 0.05;
      tailAmp = 0.9 + roar * 0.3 + wind * 1.35 + hold * 0.25;
      // The tail rides high above the roof through the roar and wind-up and
      // only drops to roof height for the sweep, so it never scythes through
      // the cottage on the way in.
      tailLift =
        0.55 +
        roar * 0.7 +
        wind * 0.45 +
        hold * 0.15 -
        whip * 0.5 * (1 - crouch) +
        crouch * 0.35;
      tailCurl = 0.18 + roar * 0.25 + wind * 0.15 - whip * 0.13 + crouch * 0.3;
      tailYaw =
        -0.3 - notice * 0.2 + wind * 0.85 - whip * 1.65 * (1 - crouch) + crouch * 0.4;
      bodyPitch = -0.08 - roar * 0.1 + wind * 0.03 + whip * 0.05 + crouch * 0.32;
      bodyRoll = -wind * 0.05 + whip * 0.1 + Math.sin(t * 0.7) * 0.014;
      legTuck = 0.6 + roar * 0.12 + crouch * 0.25;
      legTuckFront = legTuck + roar * 0.25 + wind * 0.1;
      legTuckHind = legTuck - roar * 0.05;
      legPaddle = 0.22 + Math.sin(t * 0.9) * 0.04;
      legSpread = 0.08 + roar * 0.2 + whip * 0.1;
      glow = 0.55 + charge * 0.35 + roar * 0.45;
      hover = 0;
    } else if (t >= 12.3 && t < 13.05) {
      // Gather under the hole, then punch up through the seal.
      const gather = seg(t, 12.3, 12.45);
      const launch = easeOutCubic(seg(t, 12.42, 13.0));
      const rise = launch;
      scale = adultScale * (1 - seg(t, 12.1, 12.55) * 0.55);
      rootX = lerp(-0.78, 0.02, launch) + gather * 0.04;
      rootY = lerp(0.55, 11.4, rise);
      rootZ = lerp(0.6, -0.3, launch);
      yaw = lerp(-1.26, 0.55, launch);
      fold = 0.06;
      flap = lerp(0.18, 0.88, launch);
      wingSpread = lerp(0.12, 0.25, launch);
      neckPitch = lerp(-0.06, -0.95, launch);
      neckYaw = 0;
      neckArc = lerp(0.12, 0.5, launch);
      headPitch = lerp(0.1, -0.3, launch);
      headYaw = 0;
      headRoll = 0;
      jaw = lerp(0.13, 0.65, launch);
      tailAmp = 1.2;
      tailLift = lerp(1.05, 1.1, launch);
      tailCurl = lerp(0.38, 0.55, launch);
      tailYaw = lerp(0.1, 0.25, launch);
      bodyPitch = lerp(0.3, -0.42, launch);
      bodyRoll = 0;
      legTuck = 0.9;
      legTuckFront = legTuckHind = 0.94;
      legPaddle = 0.3;
      legReach = (1 - launch) * 0.15;
      legSpread = 0.16;
      glow = lerp(0.55, 1.0, launch);
      hover = 0;
    } else if (t >= 13.05 && t < 20.8) {
      const orbit = t - 13.05;
      const phase = orbit * 0.72;
      const settle = seg(t, 13.05, 14.0);
      const rise = seg(t, 15.3, 17.8);
      const radius = 2.15 * seg(t, 13.05, 14.2);
      scale = (0.64 - settle * 0.02) * (1 - rise * 0.28);
      rootX = Math.sin(phase) * radius;
      rootY = 11.4 + Math.sin(orbit * 1.2) * 0.18 + rise * 4.6;
      rootZ = Math.cos(phase) * radius * 0.82 - 0.3;
      yaw = 0.55 + orbit * 0.62;
      // Bank into the turn and let the head and tail trail the circle.
      bodyRoll = lerp(0, Math.sin(phase + 0.8) * 0.16, settle);
      bodyPitch = lerp(-0.42, 0.02 + Math.sin(orbit * 1.2) * 0.04, settle);
      flap = lerp(0.88, 0.42 + Math.sin(orbit * 4.6) * 0.22, settle);
      fold = lerp(0.02, 0.04, settle);
      wingSpread = lerp(0.25, 0.12 + Math.sin(orbit * 0.55) * 0.05, settle);
      neckPitch = lerp(-0.95, -0.5 + Math.sin(orbit * 1.1) * 0.06, settle);
      neckYaw = lerp(0, Math.sin(orbit * 0.55) * 0.16, settle);
      neckArc = lerp(0.5, 0.22, settle);
      headPitch = lerp(-0.3, 0.18 + Math.sin(orbit * 1.4 + 0.6) * 0.06, settle);
      headYaw = lerp(0, Math.sin(orbit * 0.6) * 0.22, settle);
      headRoll = lerp(0, Math.sin(orbit * 0.8 + 1.1) * 0.1, settle);
      jaw = lerp(0.65, 0.28 + Math.max(0, Math.sin(orbit * 2.2)) * 0.35, settle);
      tailAmp = 1.2;
      tailLift = lerp(1.1, 0.55, settle);
      tailCurl = lerp(0.55, 0.3, settle);
      tailYaw = lerp(0.25, 0.25 + Math.sin(orbit * 0.5) * 0.25, settle);
      legTuck = lerp(0.9, 0.72, settle);
      legTuckFront = legTuckHind = legTuck;
      legPaddle = 0.5;
      legSpread = 0.14;
      glow = lerp(1.0, 0.8, settle);
      hover = 0;
    } else if (t >= 20.8) {
      dragon.root.visible = false;
      scale = 1;
      rootY = 12;
    }

    if (t < 20.8) dragon.root.visible = true;

    dragon.update(
      {
        x: rootX + Math.sin(t * 38) * 0.01 * tremble,
        y: rootY,
        z: rootZ,
        yaw,
        scale,
        flap,
        fold,
        neckPitch,
        neckYaw,
        neckArc,
        headPitch,
        headYaw,
        headRoll,
        jaw,
        tailAmp,
        tailLift,
        tailYaw,
        tailCurl,
        bodyPitch,
        bodyRoll,
        legTuck,
        legTuckFront,
        legTuckHind,
        legPaddle,
        legReach,
        legSpread,
        wingSpread,
        glow,
        hover,
      },
      t
    );

    /* ----- dragon contact shadow / follow light ----- */
    const shadowOn =
      seg(t, BURST, BURST + 0.4) * (1 - seg(t, 12.25, 12.7));
    dragonShadow.visible = shadowOn > 0.01;
    dragonShadow.position.set(rootX, 0.035, rootZ);
    dragonShadow.scale.setScalar(3.1 + pop * 4.4 + Math.abs(tailYaw) * 0.4);
    dragonShadow.rotation.z = yaw;
    (dragonShadow.material as THREE.MeshBasicMaterial).opacity = shadowOn * 0.34;

    dragonKey.position.set(rootX + 2.2, rootY + 2.3, rootZ + 3.1);
    dragonKey.intensity =
      (2.4 + glow * 0.9) *
      (1 + seg(t, 13.15, 13.6) * 0.8) *
      (1 - seg(t, 15.7, 16.3));

    const roarBlast =
      t >= BURST && t < 12.2
        ? kf(t, [
            [7.5, 0],
            [7.95, 1],
            [8.85, 0.9],
            [9.4, 0],
          ])
        : 0;
    (roarGlow.material as THREE.SpriteMaterial).opacity =
      roarBlast * (0.32 + Math.sin(t * 9) * 0.06);
    roarGlow.scale.setScalar(16 + roarBlast * 26);
    roarRings.forEach((ring, index) => {
      const p = clamp01((t - 7.95 - index * 0.16) / 0.9);
      ring.visible = roarBlast > 0.02 && p < 1;
      if (!ring.visible) return;
      (ring.material as THREE.SpriteMaterial).opacity = (1 - p) * 0.5 * roarBlast;
      ring.scale.setScalar(14 + p * 34);
      ring.position.z = -26 - p * 30;
    });

    /* ----- pod ----- */
    const podAlive = t < BURST + 0.02;
    pod.visible = podAlive;
    crackMaterial.opacity = seg(t, 6.45, 6.9) * 0.9;
    podRings.forEach((ring, i) => {
      const pulse = 1 + Math.sin(t * 3 + i * 0.8) * 0.015 * (1 + charge * 2);
      ring.scale.setScalar(pulse);
    });
    (stripMat as THREE.MeshStandardMaterial).opacity = 0.25 + charge * 0.65;
    podLight.intensity = 1.2 + charge * 4 + burstFade * 3;
    (podGlow.material as THREE.SpriteMaterial).opacity = 0.15 + charge * 0.25;
    podGlow.scale.setScalar(3.6 + charge * 1.2);
    (podFlashSprite.material as THREE.SpriteMaterial).opacity = burstFade * 0.9;
    podFlashSprite.scale.setScalar(2 + burst * 16);

    /* ----- shards ----- */
    const shardT = t - BURST;
    shards.forEach((shard) => {
      const visible = shardT >= 0 && shardT < 1.25;
      shard.mesh.visible = visible;
      if (!visible) return;
      const dt = shardT;
      const x = shard.p0.x + shard.v.x * dt;
      const y = Math.max(0.12, shard.p0.y + shard.v.y * dt - 5.2 * dt * dt);
      const z = shard.p0.z + shard.v.z * dt;
      shard.mesh.position.set(x, y, z);
      shard.mesh.rotation.set(shard.spin.x * dt, shard.spin.y * dt, shard.spin.z * dt);
      (shard.mesh.material as THREE.MeshStandardMaterial).opacity = 0.42 * (1 - seg(dt, 0.6, 1.25));
      if (y <= 0.13) {
        shard.mesh.position.y = 0.13;
      }
    });
    (burstGlow.material as THREE.SpriteMaterial).opacity = Math.max(0, burstFade * 0.7);

    /* ----- steve ----- */
    const walkIn = seg(t, 24.5, 27.2);
    const walkPhase = t * 8.2;
    const steveX = lerp(-2.35, 0.6, walkIn);
    const steveZ = lerp(2.7, 2.1, walkIn);
    const steveYawBase = Math.atan2(POD.x + 2.35, POD.z - 2.7);

    let face: 'neutral' | 'worried' | 'shocked' | 'determined' = 'neutral';
    let lean = 0;
    let steveHeadPitch = -0.12 + Math.sin(t * 0.9) * 0.02;
    let steveHeadYaw = 0;
    let rootYOffset = 0;
    let armL = { swing: 0.05, spread: -0.08, bend: 0.05, length: 1 };
    let armR = { swing: 0.03, spread: 0.08, bend: 0.05, length: 1 };
    let legL = { swing: 0, spread: 0, length: 1 };
    let legR = { swing: 0, spread: 0, length: 1 };
    let steveYaw = steveYawBase;

    if (t >= 6.6) {
      face = 'worried';
      lean = 0.05;
      rootYOffset = -0.04;
    }
    if (t >= BURST - 0.15 && t < 8.3) {
      face = 'shocked';
      lean = 0.1;
      steveHeadPitch = -0.28;
      armL = { swing: -1.5, spread: 0.55, bend: 0.3, length: 1 };
      armR = { swing: -1.35, spread: 0.5, bend: 0.3, length: 1 };
      rootYOffset = -0.05;
    }
    if (t >= 7.85 && t < 8.55) {
      const reach = seg(t, 7.85, 8.08);
      const pull = seg(t, 8.25, 8.55);
      const length = lerp(1, 3.4, easeOutCubic(reach)) * (1 - pull * 0.75);
      armR = { swing: -1.5 + pull * 0.7, spread: 1.35, bend: -0.2, length };
      face = 'shocked';
      lean = -0.06 + pull * 0.22;
      steveHeadPitch = 0.02;
    }
    if (t >= 8.55 && t < 12.3) {
      face = t < 10.9 ? 'shocked' : 'worried';
      lean = 0.14;
      steveHeadPitch = 0.05;
      armL = { swing: -0.95, spread: -0.3, bend: -1.2, length: 1 };
      armR = { swing: -0.95, spread: 0.3, bend: -1.2, length: 1 };
      rootYOffset = -0.16;
    }
    if (t >= 10.5 && t < 11.1) {
      rootYOffset = -0.26;
      steveHeadPitch = 0.35;
      lean = 0.26;
    }
    if (t >= 12.3 && t < 15.0) {
      face = 'shocked';
      steveHeadPitch = -0.62;
      lean = -0.05;
      rootYOffset = 0;
      armL = { swing: 0.15, spread: -0.2, bend: 0.1, length: 1 };
      armR = { swing: 0.12, spread: 0.2, bend: 0.1, length: 1 };
    }
    if (t >= 15.0 && t < 22.2) {
      face = 'worried';
      steveHeadPitch = 0.28;
      steveHeadYaw = Math.sin(t * 0.35) * 0.18;
      lean = 0.08;
      armL = { swing: 0.08, spread: -0.05, bend: 0.12, length: 1 };
      armR = { swing: 0.06, spread: 0.05, bend: 0.12, length: 1 };
      rootYOffset = -0.03;
    }
    if (t >= 22.2 && t < 24.5) {
      const fist = seg(t, 22.3, 22.9);
      face = 'determined';
      lean = -0.02;
      steveYaw = lerp(steveYawBase, 0.3, easeOutCubic(seg(t, 22.2, 23.0)));
      steveHeadPitch = -0.12;
      steveHeadYaw = 0;
      armR = {
        swing: -0.75 - fist * 0.25,
        spread: 0.22,
        bend: -1.5,
        length: 1,
      };
      armL = { swing: -0.1, spread: -0.15, bend: 0.2, length: 1 };
    }
    if (t >= 24.5) {
      const targetYaw = Math.atan2(2.35 - steveX, 1.0 - steveZ);
      steveYaw = lerp(steveYawBase + 0.35, targetYaw, seg(t, 24.5, 25.0));
      if (t < 27.2) {
        face = 'determined';
        steveHeadPitch = -0.05;
        legL = { swing: Math.sin(walkPhase) * 0.6, spread: 0, length: 1 };
        legR = { swing: -Math.sin(walkPhase) * 0.6, spread: 0, length: 1 };
        armL = { swing: -Math.sin(walkPhase) * 0.55, spread: -0.05, bend: 0.1, length: 1 };
        armR = { swing: Math.sin(walkPhase) * 0.55, spread: 0.05, bend: 0.1, length: 1 };
        rootYOffset = Math.abs(Math.sin(walkPhase)) * 0.035;
      } else {
        face = 'determined';
        steveHeadPitch = -0.16;
        armL = { swing: -0.05, spread: -0.1, bend: 0.1, length: 1 };
        armR = { swing: -0.05, spread: 0.1, bend: 0.1, length: 1 };
        rootYOffset = 0;
      }
    }

    steve.update(
      {
        x: steveX,
        y: rootYOffset,
        z: steveZ,
        yaw: steveYaw,
        face,
        lean,
        headPitch: steveHeadPitch,
        headYaw: steveHeadYaw,
        bob: Math.sin(t * 1.4) * 0.02,
        armL,
        armR,
        legL,
        legR,
      },
      t
    );

    /* ----- allay ----- */
    let allayX = lerp(0.15, 0.0, charge);
    let allayY = 3.1 + Math.sin(t * 2.1) * 0.09;
    let allayZ = 2.2;
    let allayYaw = 0.35;
    let allayGlow = 1;
    let allayTilt = 0;
    let allayWing = Math.sin(t * 16) * 0.5;

    if (t >= 6.9) {
      const flee = seg(t, 6.9, 7.25);
      allayX = lerp(allayX, -1.55, flee);
      allayY = lerp(allayY, 2.55, flee);
      allayZ = lerp(allayZ, 2.2, flee);
      allayYaw = -0.4;
      allayGlow = 1.4;
    }
    if (t >= BURST && t < 7.95) {
      const blow = seg(t, BURST, 7.9);
      allayX = lerp(-1.55, -2.15, easeOutCubic(blow));
      allayY = lerp(2.55, 2.1, blow) + Math.sin(t * 9) * 0.04;
      allayZ = lerp(2.2, 3.0, blow);
      allayTilt = 0.7 * (1 - blow * 0.4);
      allayWing = Math.sin(t * 26) * 0.9;
      allayGlow = 1.6;
    }
    if (t >= 7.95 && t < 12.3) {
      allayX = -2.48;
      allayY = 1.62;
      allayZ = 2.92;
      allayTilt = -0.12;
      allayGlow = 0.75;
      allayWing = Math.sin(t * 4) * 0.12;
      allayYaw = 0.4;
    }
    if (t >= 12.3 && t < 15) {
      allayY = 1.75;
      allayTilt = -0.35;
      allayYaw = -0.2;
      allayGlow = 0.7;
    }
    if (t >= 15 && t < 22.2) {
      allayX = -3.05;
      allayY = 0.95 + Math.sin(t * 1.7) * 0.03;
      allayZ = 3.05;
      allayTilt = 0.55;
      allayGlow = 0.28;
      allayWing = Math.sin(t * 2.5) * 0.1;
      allayYaw = 0.5;
    }
    if (t >= 22.2 && t < 24.5) {
      const perk = easeOutBack(seg(t, 22.2, 22.9));
      allayX = lerp(-3.05, -1.68, perk);
      allayY = lerp(0.95, 1.75, perk);
      allayZ = lerp(3.05, 2.9, perk);
      allayTilt = lerp(0.55, -0.1, perk);
      allayGlow = 0.3 + perk * 0.9;
      allayWing = Math.sin(t * 12) * 0.55;
      allayYaw = 0.2;
    }
    if (t >= 24.5) {
      const follow = seg(t, 24.5, 25.4);
      allayX = lerp(-2.6, steveX + 0.6, follow);
      allayY = lerp(2.0, 1.95, follow) + Math.sin(t * 2.4) * 0.06;
      allayZ = lerp(2.75, steveZ + 0.35, follow);
      allayTilt = -0.08;
      allayGlow = 1.1;
      allayYaw = steveYaw;
    }

    allay.update(
      {
        x: allayX,
        y: allayY,
        z: allayZ,
        yaw: allayYaw,
        scale: 1,
        wing: allayWing,
        glow: allayGlow,
        tilt: allayTilt,
      },
      t
    );
    allay.shadow.visible = false;

    /* ----- tether ----- */
    const showTether = charge > 0.02 && t < BURST;
    tether.visible = showTether;
    if (showTether) {
      const attr = tetherGeometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < 6; i += 1) {
        const phase = t * 2.4 + i * 1.1;
        const sx = allayX + Math.sin(phase) * 0.12;
        const sy = allayY + Math.cos(phase * 0.8) * 0.1 - 0.05;
        const sz = allayZ + Math.cos(phase) * 0.1;
        const angle = phase * 0.9;
        const ex = POD.x + Math.cos(angle) * 1.1;
        const ey = POD.y - 0.7 + ((i / 6) * 2.1 + Math.sin(phase) * 0.12);
        const ez = POD.z + Math.sin(angle) * 1.1;
        attr.setXYZ(i * 2, sx, sy, sz);
        attr.setXYZ(i * 2 + 1, ex, ey, ez);
      }
      attr.needsUpdate = true;
      tetherMaterial.opacity = charge * 0.4;
    }

    /* ----- cottage ----- */
    const smashT = t - SMASH;
    if (smashT >= 0) {
      const gravity = 5.4;
      const onIsland = (px: number, pz: number) => Math.abs(px) <= 1.86 && Math.abs(pz) <= 1.46;
      pieces.forEach((entry) => {
        const dt = smashT - entry.delay;
        if (dt <= 0) return;
        const vt = Math.min(dt, 4.2);
        let restY = onIsland(
          entry.p0.x + entry.v.x * vt,
          entry.p0.z + entry.v.z * vt
        )
          ? 0.1
          : -1.23;
        let disc = entry.v.y * entry.v.y + 2 * gravity * (entry.p0.y - restY);
        let hit = (entry.v.y + Math.sqrt(Math.max(0, disc))) / gravity;
        // If it clears the island rim on the way down, let it drop the extra
        // half metre to the stage floor instead of hanging at island height.
        if (restY === 0.1) {
          const lx = entry.p0.x + entry.v.x * hit;
          const lz = entry.p0.z + entry.v.z * hit;
          if (!onIsland(lx, lz)) {
            restY = -1.23;
            disc = entry.v.y * entry.v.y + 2 * gravity * (entry.p0.y - restY);
            hit = (entry.v.y + Math.sqrt(Math.max(0, disc))) / gravity;
          }
        }
        if (vt < hit) {
          entry.mesh.position.set(
            entry.p0.x + entry.v.x * vt,
            entry.p0.y + entry.v.y * vt - 0.5 * gravity * vt * vt,
            entry.p0.z + entry.v.z * vt
          );
          entry.mesh.rotation.set(
            entry.spin.x * vt,
            entry.spin.y * vt,
            entry.spin.z * vt
          );
        } else {
          const lx = entry.p0.x + entry.v.x * hit;
          const lz = entry.p0.z + entry.v.z * hit;
          entry.mesh.position.set(lx, onIsland(lx, lz) ? 0.1 : -1.23, lz);
          entry.mesh.rotation.set(0, entry.restYaw, 0);
        }
      });
      diorama.rotation.z = -0.02 * seg(t, SMASH, SMASH + 0.4);
      houseLight.intensity = lerp(1.1, 0.2, seg(t, SMASH, SMASH + 0.8));
    }

    const dustIn = seg(t, SMASH, SMASH + 0.18);
    const dustOut = 1 - seg(t, SMASH + 1.4, SMASH + 4.2);
    (smashGlow.material as THREE.SpriteMaterial).opacity = dustIn * dustOut * 0.28;
    smokePuffs.forEach((puff, i) => {
      const p = seg(t, SMASH + i * 0.04, SMASH + 1.1 + i * 0.06) * (1 - seg(t, SMASH + 2.2 + i * 0.1, SMASH + 5.5));
      (puff.material as THREE.SpriteMaterial).opacity = p * 0.18;
      puff.scale.setScalar(0.5 + p * 2.2);
      puff.position.y += 0.0015 * (i % 3);
    });

    /* ----- ceiling ----- */
    const breached = t >= BREACH;
    const sealCharge = seg(t, 12.05, BREACH);
    seal.visible = !breached;
    sealGrid.visible = !breached;
    seal.position.y = CEILING_Y + Math.sin(t * 42) * 0.01 * sealCharge;
    (sealGrid.material as THREE.MeshBasicMaterial).opacity =
      0.22 + sealCharge * (0.55 + Math.sin(t * 30) * 0.12 * sealCharge);
    sealMaterial.emissive.set('#c084fc');
    sealMaterial.emissiveIntensity = sealCharge * (0.85 + Math.sin(t * 30) * 0.35);
    rimPieces.forEach((rim) => {
      rim.visible = breached;
    });
    // The shaft reads from inside the room, but the camera flies through it
    // on the way out, so fade it while the shot is above the ceiling.
    const beamFade =
      (t < 13.15 ? 1 - seg(t, 12.55, 13.15) : seg(t, 15.45, 15.65) * 0.2);
    (holeBeam.material as THREE.MeshBasicMaterial).opacity =
      seg(t, BREACH, BREACH + 0.3) * 0.11 * beamFade;
    // The glow leaks through the seams before the seal gives way, dims while
    // the dragon is silhouetted against it, and comes back for the room shot.
    (holeGlow.material as THREE.SpriteMaterial).opacity =
      (seg(t, 12.05, 12.5) * 0.3 + seg(t, BREACH, BREACH + 0.4) * 0.16) *
      (1 - seg(t, 12.55, 13.0) * 0.96);
    holeGlow.scale.setScalar(8.4 + Math.sin(t * 2) * 1.2 + sealCharge * 2.4);

    const ceilingT = t - BREACH;
    chunks.forEach((chunk) => {
      const visible = ceilingT >= 0 && ceilingT < 3.4;
      chunk.mesh.visible = visible;
      if (!visible) return;
      const dt = ceilingT;
      const x = chunk.p0.x + chunk.v.x * dt;
      const y = chunk.p0.y + chunk.v.y * dt - 4.8 * dt * dt;
      const z = chunk.p0.z + chunk.v.z * dt;
      chunk.mesh.position.set(x, Math.max(0.15, y), z);
      chunk.mesh.rotation.set(chunk.spin.x * dt, chunk.spin.y * dt, chunk.spin.z * dt);
    });

    (ambientDust.material as THREE.PointsMaterial).opacity = 0.4 + Math.sin(t * 0.8) * 0.1;

    /* ----- forge ----- */
    const forgeIn = seg(t, 23.4, 24.0);
    forge.visible = forgeIn > 0.01;
    if (forge.visible) {
      const popForge = easeOutBack(forgeIn);
      forge.scale.setScalar(0.8 + popForge * 0.2);
      forgePlaneMaterial.opacity = 0.55 + forgeIn * 0.35 + Math.sin(t * 3.2) * 0.04;
      (forgeGlow.material as THREE.SpriteMaterial).opacity = 0.25 + forgeIn * 0.35;
      forgeLight.intensity = forgeIn * 2.2;
    }

    /* ----- camera ----- */
    let camX = 0.35;
    let camY = 3.0;
    let camZ = 11.6;
    let lookX = 0;
    let lookY = 2.45;
    let lookZ = 0;
    let fov = 42;
    let shake = 0;
    let roll = 0;

    if (t < 6.8) {
      const drift = seg(t, 0, 6.8);
      camX = lerp(0.5, 0.28, drift);
      camY = lerp(3.2, 2.95, drift);
      camZ = lerp(12.4, 10.9, drift);
      lookY = lerp(2.35, 2.45, drift);
    } else if (t < 12.3) {
      const p = seg(t, 6.8, 7.8);
      // Tilt up with the skyward roar, punch in on the sweep, then crouch with
      // the dragon as it gathers itself under the hole.
      const roarCam = kf(t, [
        [7.5, 0],
        [8.15, 1],
        [8.9, 1],
        [9.55, 0],
      ]);
      const smashCam = seg(t, 10.42, 10.72) * (1 - seg(t, 11.1, 11.6));
      const settleIn = easeInOutCubic(seg(t, 11.2, 12.25));

      camX = lerp(0.3, 0.35, p) + roarCam * 0.1 + smashCam * 0.2;
      camY = lerp(2.95, 3.25, p) + roarCam * 0.32 + smashCam * 0.08;
      camZ = lerp(10.9, 15.2, p) - roarCam * 0.8 - smashCam * 0.35;
      lookY = lerp(2.45, 3.2, p) + roarCam * 1.15 + smashCam * 0.18;
      lookX = lerp(0, 0.1, seg(t, 8.6, 10.0)) + roarCam * 0.05 + smashCam * 0.25;
      lookZ = lerp(0, -0.5, seg(t, 9.5, 10.4)) + smashCam * 0.05;
      fov = 46 - roarCam * 1.5 + smashCam * 1.2;

      // After the sweep, push in on the crouched dragon so the launch starts
      // from a close, coiled frame instead of the wide stage.
      camX = lerp(camX, 0.55, settleIn);
      camY = lerp(camY, 2.95, settleIn);
      camZ = lerp(camZ, 7.4, settleIn);
      lookX = lerp(lookX, -0.55, settleIn);
      lookY = lerp(lookY, 2.35, settleIn);
      lookZ = lerp(lookZ, 0.35, settleIn);
      fov = lerp(fov, 48, settleIn);

      shake = seg(t, BURST, BURST + 0.1) * (1 - seg(t, BURST + 0.1, BURST + 0.8)) * 0.09;
      shake += roarCam * 0.012 * (0.6 + 0.4 * Math.sin(t * 5.3));
      shake += seg(t, SMASH, SMASH + 0.08) * (1 - seg(t, SMASH + 0.1, SMASH + 0.7)) * 0.14;
      roll = smashCam * 0.008 + roarCam * Math.sin(t * 0.6) * 0.004;
    } else if (t < 12.65) {
      // Whip in under the hole while the dragon punches through the seal.
      const p = easeInOutCubic(seg(t, 12.3, 12.65));
      camX = lerp(0.55, 0.62, p);
      camY = lerp(2.95, 3.7, p);
      camZ = lerp(7.4, 4.4, p);
      lookX = lerp(-0.55, 0.1, p);
      lookY = lerp(2.35, 8.4, p);
      lookZ = lerp(0.35, 0.2, p);
      fov = lerp(48, 56, p);
      shake =
        seg(t, BREACH - 0.02, BREACH + 0.05) *
        (1 - seg(t, BREACH + 0.08, BREACH + 0.7)) *
        0.11;
      roll = lerp(0, -0.014, p);
    } else if (t < 13.2) {
      // Hold under the hole and watch it disappear into the dark.
      const p = easeInOutCubic(seg(t, 12.65, 13.2));
      camX = lerp(0.62, 0.72, p);
      camY = lerp(3.7, 4.6, p);
      camZ = lerp(4.4, 4.9, p);
      lookX = lerp(0.1, rootX, p);
      lookY = lerp(8.4, rootY + 0.3, p);
      lookZ = lerp(0.2, rootZ, p);
      fov = lerp(56, 50, p);
      shake = (1 - p) * 0.03;
      roll = lerp(-0.014, 0, p);
    } else if (t < 15.7) {
      // Cut outside: a wide, high orbit over the broken ceiling and the star
      // field, with the dragon banking on the far side of the hole.
      const p = easeInOutCubic(seg(t, 13.2, 15.7));
      const radius = lerp(7.2, 7.6, p);
      const angle = 2.45 + p * 0.4;
      camX = Math.sin(angle) * radius;
      camY = lerp(10.9, 11.2, p) + Math.sin(t * 0.55) * 0.04;
      camZ = Math.cos(angle) * radius - 0.3;
      lookX = rootX;
      lookY = rootY + 0.3;
      lookZ = rootZ;
      fov = lerp(44, 42, p);
      roll = Math.sin(t * 0.5) * 0.012;
      shake = 0;
    } else if (t < 18.2) {
      // Back inside: the empty hole, then down to Steve and the allay.
      const p = easeInOutCubic(seg(t, 15.7, 18.2));
      camX = lerp(0.95, 0.55, p);
      camY = lerp(2.75, 2.4, p) + Math.sin(t * 0.6) * 0.02;
      camZ = lerp(11.8, 10.9, p);
      lookX = lerp(0.1, -1.9, p);
      lookY = lerp(8.0, 1.55, p);
      lookZ = lerp(0, 2.6, p);
      fov = lerp(52, 44, p);
      roll = Math.sin(t * 0.4) * 0.008;
    } else if (t < 20.5) {
      // Steve and the allay in the wreckage.
      const p = seg(t, 18.2, 20.5);
      camX = lerp(0.55, 0.05, p);
      camY = lerp(2.4, 2.2, p);
      camZ = lerp(10.9, 10.0, p);
      lookX = lerp(-1.9, -2.35, p);
      lookY = lerp(1.55, 1.45, p);
      lookZ = lerp(2.6, 2.75, p);
      fov = 43;
    } else if (t < 24.5) {
      const p = seg(t, 20.5, 22.5);
      camX = lerp(0.05, -0.75, p);
      camY = lerp(2.2, 2.05, p);
      camZ = lerp(10.0, 9.15, p);
      lookX = lerp(-2.35, -2.2, p);
      lookY = lerp(1.45, 1.55, p);
      lookZ = lerp(2.75, 2.6, p);
      fov = 41;
    } else if (t < 27.2) {
      const p = seg(t, 24.5, 27.2);
      camX = lerp(-0.4, 0.4, p);
      camY = 2.2;
      camZ = lerp(9.4, 8.6, p);
      lookX = lerp(-1.6, 1.4, p);
      lookY = lerp(1.7, 1.9, p);
      lookZ = lerp(2.3, 1.75, p);
      fov = 42;
    } else {
      const p = seg(t, 27.2, 28.9);
      camX = lerp(0.5, 1.1, p);
      camY = 2.2;
      camZ = lerp(8.6, 6.9, p);
      lookX = lerp(1.5, 1.62, p);
      lookY = 2.0;
      lookZ = lerp(1.65, 1.55, p);
      fov = 40;
    }

    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.up.set(0, 1, 0);
    camera.position.set(
      camX + Math.sin(t * 41.7) * shake,
      camY + Math.sin(t * 36.1 + 1.1) * shake * 0.8,
      camZ + Math.cos(t * 45.3) * shake * 0.5
    );
    camLook.set(lookX, lookY, lookZ);
    camera.lookAt(camLook);
    if (roll !== 0) camera.rotateZ(roll);

    const fillOn = seg(t, 13.1, 13.5) * (1 - seg(t, 15.7, 16.3));
    dragonFill.intensity = fillOn * 4.2;
    dragonFill.position.set(
      rootX + (camX - rootX) * 0.36,
      rootY + (camY - rootY) * 0.36 + 0.2,
      rootZ + (camZ - rootZ) * 0.36
    );
  };

  return update;
};

export const DragonScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const detail = Math.round(16 + 48 * seg(time, 3.25, 4.55));
  const size = 1 + 19 * seg(time, 5.15, 6.75);
  const { text: caption, opacity: captionOpacity } = captionAt(time);

  const burstFlash =
    seg(time, 7.27, 7.33) * (1 - seg(time, 7.33, 7.56)) * 0.88;
  const forgeIn = easeOutBack(seg(time, 23.6, 24.2));
  const forgeOut = seg(time, 28.2, 28.85);
  const amber = seg(time, 28.1, 28.85);

  return (
    <AbsoluteFill style={{ background: '#05060a' }}>
      <ThreeCanvas
        build={build}
        cameraPosition={[0.4, 3.1, 12]}
        cameraFov={42}
        clearColor="#05060a"
      />
      <DragonHUD
        time={time}
        detail={detail}
        size={size}
        caption={caption}
        captionOpacity={captionOpacity}
        flash={burstFlash}
        forgeIn={forgeIn}
        forgeOut={forgeOut}
      />
      <AbsoluteFill
        style={{
          background:
            'radial-gradient(60% 60% at 74% 56%, rgba(255, 196, 92, 0.55), rgba(255, 170, 60, 0.12) 55%, transparent 78%)',
          opacity: amber,
          pointerEvents: 'none',
          mixBlendMode: 'screen',
        }}
      />
    </AbsoluteFill>
  );
};
