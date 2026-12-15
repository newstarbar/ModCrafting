import * as THREE from 'three';
import type { SteveRig } from './steve';
import { glowSprite } from './three';

export type ArmorPiece = 'helmet' | 'chest' | 'legs' | 'boots' | 'sword';

export type ArmorRig = {
  pieces: Record<ArmorPiece, THREE.Group[]>;
  show: (piece: ArmorPiece, amount: number) => void;
  setAll: (amount: number) => void;
  update: (time: number) => void;
  swordGlow: THREE.Sprite;
};

const standard = (options: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.16, ...options });

const box = (
  width: number,
  height: number,
  depth: number,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0
) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(x, y, z);
  return mesh;
};

const cone = (radius: number, height: number, material: THREE.Material) =>
  new THREE.Mesh(new THREE.ConeGeometry(radius, height, 5), material);

/**
 * A detailed netherite-style armor set and greatsword, built as pieces that
 * hang directly off the Steve rig's joints so they follow every pose.
 */
export const attachArmor = (steve: SteveRig): ArmorRig => {
  const shell = standard({
    color: '#2b2339',
    metalness: 0.78,
    roughness: 0.34,
    emissive: '#12081f',
    emissiveIntensity: 0.5,
  });
  const plate = standard({
    color: '#453757',
    metalness: 0.66,
    roughness: 0.4,
    emissive: '#1b0d2b',
    emissiveIntensity: 0.4,
  });
  const trim = new THREE.MeshStandardMaterial({
    color: '#9be9ff',
    emissive: new THREE.Color('#3fb9d9'),
    emissiveIntensity: 1.15,
    metalness: 0.55,
    roughness: 0.24,
  });
  const edge = new THREE.MeshStandardMaterial({
    color: '#eaf4ff',
    metalness: 0.95,
    roughness: 0.18,
  });
  const gem = new THREE.MeshStandardMaterial({
    color: '#d8b4fe',
    emissive: new THREE.Color('#a855f7'),
    emissiveIntensity: 2.2,
    metalness: 0.3,
    roughness: 0.2,
  });
  const gripMaterial = standard({ color: '#2a1c2c', roughness: 0.95, metalness: 0.05 });

  /* ------------------------------- helmet ------------------------------- */
  const helmet = new THREE.Group();
  helmet.position.y = 0.24;
  helmet.visible = false;
  steve.parts.head.add(helmet);

  helmet.add(box(0.56, 0.09, 0.56, shell, 0, 0.245, 0));
  helmet.add(box(0.52, 0.08, 0.52, plate, 0, 0.19, 0));
  helmet.add(box(0.54, 0.28, 0.07, shell, 0, -0.02, -0.245));
  [-1, 1].forEach((side) => {
    helmet.add(box(0.07, 0.24, 0.5, shell, side * 0.255, 0.02, -0.01));
    helmet.add(box(0.08, 0.2, 0.06, plate, side * 0.25, 0.0, 0.2));
    helmet.add(box(0.03, 0.17, 0.02, trim, side * 0.288, 0.01, 0.255));
    const horn = cone(0.035, 0.17, edge);
    horn.position.set(side * 0.19, 0.34, -0.2);
    horn.rotation.set(-1.05, 0, side * 0.35);
    helmet.add(horn);
    helmet.add(box(0.05, 0.16, 0.05, plate, side * 0.27, -0.1, 0.12));
  });
  helmet.add(box(0.56, 0.09, 0.06, plate, 0, 0.13, 0.255));
  helmet.add(box(0.38, 0.03, 0.02, trim, 0, 0.13, 0.285));
  helmet.add(box(0.05, 0.07, 0.32, trim, 0, 0.305, -0.03));

  /* -------------------------------- chest -------------------------------- */
  const chest = new THREE.Group();
  chest.visible = false;
  steve.parts.torso.add(chest);

  chest.add(box(0.53, 0.5, 0.29, shell, 0, 0.4, 0));
  chest.add(box(0.49, 0.13, 0.31, plate, 0, 0.64, 0));
  chest.add(box(0.44, 0.045, 0.02, trim, 0, 0.7, 0.15));
  chest.add(box(0.42, 0.18, 0.05, plate, 0, 0.52, 0.155));
  chest.add(box(0.16, 0.03, 0.02, trim, 0, 0.52, 0.185));
  [-1, 1].forEach((side) => {
    chest.add(box(0.2, 0.16, 0.035, plate, side * 0.12, 0.44, 0.16));
    chest.add(box(0.03, 0.36, 0.02, trim, side * 0.205, 0.4, 0.165));
    chest.add(box(0.035, 0.34, 0.3, plate, side * 0.255, 0.4, 0));
    chest.add(box(0.025, 0.3, 0.02, trim, side * 0.278, 0.4, 0.13));
  });
  chest.add(box(0.34, 0.1, 0.05, plate, 0, 0.22, 0.15));
  chest.add(box(0.07, 0.46, 0.05, trim, 0, 0.42, -0.16));
  chest.add(box(0.52, 0.1, 0.28, plate, 0, 0.07, 0));
  chest.add(box(0.16, 0.06, 0.03, trim, 0, 0.07, 0.15));

  // Shoulder pauldrons ride on the arm joints.
  const makePauldron = (side: -1 | 1) => {
    const shoulder = side === -1 ? steve.parts.armL.shoulder : steve.parts.armR.shoulder;
    const pad = new THREE.Group();
    pad.visible = false;
    shoulder.add(pad);
    pad.add(box(0.31, 0.1, 0.31, shell, side * 0.02, 0.08, 0));
    pad.add(box(0.33, 0.035, 0.33, plate, side * 0.02, 0.02, 0));
    pad.add(box(0.05, 0.03, 0.34, trim, side * 0.14, 0.135, 0));
    pad.add(box(0.3, 0.03, 0.05, trim, side * 0.02, 0.135, 0.145));
    const spike = cone(0.05, 0.18, plate);
    spike.position.set(side * 0.13, 0.19, 0);
    spike.rotation.z = side * -0.4;
    pad.add(spike);
    return pad;
  };
  const pauldronL = makePauldron(-1);
  const pauldronR = makePauldron(1);

  /* --------------------------------- legs -------------------------------- */
  const belt = new THREE.Group();
  belt.visible = false;
  steve.parts.torso.add(belt);
  belt.add(box(0.5, 0.1, 0.26, shell, 0, 0.03, 0));
  belt.add(box(0.18, 0.04, 0.02, trim, 0, 0.03, 0.14));

  const makeThigh = (side: -1 | 1) => {
    const hip = side === -1 ? steve.parts.legL.hip : steve.parts.legR.hip;
    const guard = new THREE.Group();
    guard.visible = false;
    hip.add(guard);
    guard.add(box(0.275, 0.26, 0.275, shell, 0, -0.16, 0));
    guard.add(box(0.29, 0.08, 0.29, plate, 0, -0.03, 0));
    guard.add(box(0.285, 0.03, 0.02, trim, 0, -0.08, 0.145));
    guard.add(box(0.05, 0.2, 0.02, trim, side * 0.145, -0.18, 0.06));
    return guard;
  };
  const thighL = makeThigh(-1);
  const thighR = makeThigh(1);

  const makeBoot = (side: -1 | 1) => {
    const knee = side === -1 ? steve.parts.legL.knee : steve.parts.legR.knee;
    const guard = new THREE.Group();
    guard.visible = false;
    knee.add(guard);
    guard.add(box(0.28, 0.1, 0.29, plate, 0, -0.03, 0.01));
    guard.add(box(0.285, 0.03, 0.02, trim, 0, -0.07, 0.155));
    guard.add(box(0.28, 0.16, 0.28, shell, 0, -0.27, 0.01));
    guard.add(box(0.29, 0.015, 0.02, trim, 0, -0.22, 0.15));
    guard.add(box(0.285, 0.1, 0.35, shell, 0, -0.38, 0.06));
    guard.add(box(0.29, 0.025, 0.36, plate, 0, -0.435, 0.06));
    guard.add(box(0.2, 0.02, 0.02, trim, 0, -0.34, 0.24));
    return guard;
  };
  const bootL = makeBoot(-1);
  const bootR = makeBoot(1);

  /* -------------------------------- sword -------------------------------- */
  const blade = new THREE.MeshStandardMaterial({
    color: '#b9c9e8',
    metalness: 0.92,
    roughness: 0.2,
    emissive: new THREE.Color('#2b3f66'),
    emissiveIntensity: 0.6,
  });

  const sword = new THREE.Group();
  sword.visible = false;
  // grip 位于下垂前臂末端 (-Y)；将 +Y 剑身绕 X 轴前旋 +80°，让剑柄严密握于拳心、剑刃沿 +Z 朝前微扬伸出，绝不穿插小臂！
  sword.position.set(0, -0.03, 0.07);
  sword.rotation.set(Math.PI * 0.44, 0, -0.04);
  steve.parts.armR.grip.add(sword);

  sword.add(box(0.055, 0.22, 0.055, gripMaterial, 0, 0.04, 0));
  sword.add(box(0.095, 0.06, 0.095, plate, 0, -0.08, 0));
  sword.add(box(0.055, 0.035, 0.03, gem, 0, -0.08, 0.052));
  sword.add(box(0.4, 0.055, 0.09, edge, 0, 0.17, 0));
  sword.add(box(0.07, 0.13, 0.1, plate, 0.2, 0.19, 0));
  sword.add(box(0.07, 0.13, 0.1, plate, -0.2, 0.19, 0));
  sword.add(box(0.135, 0.62, 0.04, blade, 0, 0.46, 0));
  sword.add(box(0.1, 0.4, 0.034, blade, 0, 0.95, 0));
  const tip = cone(0.068, 0.17, blade);
  tip.position.y = 1.23;
  sword.add(tip);
  sword.add(box(0.022, 0.56, 0.045, trim, 0, 0.47, 0));
  sword.add(box(0.022, 0.34, 0.038, trim, 0, 0.95, 0));
  sword.add(box(0.045, 0.06, 0.045, gem, 0, 0.33, 0));
  sword.add(box(0.05, 0.02, 0.05, trim, 0, 0.76, 0));

  const swordGlow = glowSprite('#bdf4ff', 0.4, 0.14);
  swordGlow.position.set(0, 1.04, 0.02);
  sword.add(swordGlow);

  const pieces: Record<ArmorPiece, THREE.Group[]> = {
    helmet: [helmet],
    chest: [chest, pauldronL, pauldronR],
    legs: [belt, thighL, thighR],
    boots: [bootL, bootR],
    sword: [sword],
  };

  const show = (piece: ArmorPiece, amount: number) => {
    const value = Math.max(0, amount);
    pieces[piece].forEach((group) => {
      group.visible = value > 0.015;
      group.scale.setScalar(Math.max(0.0001, value));
    });
  };

  const setAll = (amount: number) => {
    (Object.keys(pieces) as ArmorPiece[]).forEach((piece) => show(piece, amount));
  };

  const update = (time: number) => {
    trim.emissiveIntensity = 1.05 + Math.sin(time * 3.1) * 0.22;
    gem.emissiveIntensity = 1.9 + Math.sin(time * 2.3 + 1) * 0.45;
    blade.emissiveIntensity = 0.45 + Math.sin(time * 2.7) * 0.12;
    const glowMaterial = swordGlow.material as THREE.SpriteMaterial;
    glowMaterial.opacity = 0.055 + Math.sin(time * 4.2) * 0.02;
    swordGlow.scale.setScalar(0.42 + Math.sin(time * 3.4) * 0.04);
  };

  return { pieces, show, setAll, update, swordGlow };
};
