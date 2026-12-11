import React, { useCallback } from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThreeCanvas, addLights, glowSprite, type ThreeContext } from '../lib/three';
import { createSteveRig } from '../lib/steve';
import { createAllayRig } from '../lib/allay';
import {
  barkTexture,
  dirtTexture,
  doorTexture,
  grassGroundTexture,
  grassSideTexture,
  hologramGridTexture,
  leafTexture,
  panelTexture,
  plasterTexture,
  roofTexture,
  stoneTexture,
  woodTexture,
} from '../lib/textures';
import { clamp01, easeOutBack, easeOutCubic, lerp, seg } from '../lib/math';
import { labelTexture, repeatTexture, stageFloorTexture } from '../lib/stage';
import { WorkbenchUI, type LogLine } from '../ui/WorkbenchUI';

const BLOCK = 0.8;
const TAU = Math.PI * 2;

const standard = (options: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.02, ...options });

const X_CENTERS = [-2.8, -2.0, -1.2, -0.4, 0.4, 1.2, 2.0, 2.8];
const Z_CENTERS = [-2.8, -2.0, -1.2, -0.4, 0.4, 1.2];

type BuildBlock = {
  mesh: THREE.Mesh;
  target: THREE.Vector3;
  base: THREE.Vector3;
  start: number;
  spin: number;
};

type PendingBlock = {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
  material: THREE.Material;
};

const LOG_SCRIPT: Array<{ at: number } & LogLine> = [
  { at: 0.15, tag: 'MCP', text: 'content.plan forest_cabin → 结构草案' },
  { at: 0.8, tag: '构建', text: 'blueprint 6×5×4 · 10 里程碑', tone: 'build' },
  { at: 1.5, tag: '模型', text: 'materials 橡木 / 白墙 / 陶瓦' },
  { at: 2.45, tag: 'MCP', text: 'replay.start · 按真实顺序记录' },
  { at: 3.3, tag: '构建', text: '台基 42 方块 · 完成', tone: 'build' },
  { at: 4.5, tag: '构建', text: '墙体 62 方块 · 进行中', tone: 'build' },
  { at: 6.4, tag: '构建', text: '屋顶双坡 · 陶瓦铺设中', tone: 'build' },
  { at: 8.4, tag: '构建', text: '门窗与暖光 · 就位', tone: 'build' },
  { at: 9.4, tag: '构建', text: '装饰与庭院 · 收尾', tone: 'build' },
  { at: 10.4, tag: '观察者', text: '结构验证 PASS · 可进入', tone: 'observer' },
  { at: 10.95, tag: 'MCP', text: 'build.success · 3 个加载器', tone: 'build' },
];

const buildProgressAt = (t: number) => {
  if (t < 2.4) return 0;
  if (t < 3.5) return lerp(0, 0.15, seg(t, 2.4, 3.5));
  if (t < 6.4) return lerp(0.15, 0.42, seg(t, 3.5, 6.4));
  if (t < 8.4) return lerp(0.42, 0.64, seg(t, 6.4, 8.4));
  if (t < 9.2) return lerp(0.64, 0.78, seg(t, 8.4, 9.2));
  if (t < 10.4) return lerp(0.78, 0.95, seg(t, 9.2, 10.4));
  return lerp(0.95, 1, seg(t, 10.4, 11.0));
};

export const CottageScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const build = useCallback((ctx: ThreeContext) => {
    const { scene, camera } = ctx;
    scene.background = new THREE.Color('#05080d');
    scene.fog = new THREE.FogExp2('#05080d', 0.034);

    addLights(scene, {
      hemisphere: ['#b4dcff', '#0c1018', 0.74],
      ambient: ['#e8f4ff', 0.3],
    });
    const keyLight = new THREE.DirectionalLight('#fff0d8', 2.1);
    keyLight.position.set(4, 8, 8);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight('#4d9fff', 1.4);
    rimLight.position.set(-3, 4, -7);
    scene.add(rimLight);

    // ---------------- stage floor & backdrop -----------------------------
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 14),
      new THREE.MeshBasicMaterial({
        map: stageFloorTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.9,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2.7;
    scene.add(floor);

    const floorRimMaterial = new THREE.MeshBasicMaterial({
      color: '#4d9fff',
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const floorRim = new THREE.Mesh(new THREE.RingGeometry(4.5, 4.58, 128), floorRimMaterial);
    floorRim.rotation.x = -Math.PI / 2;
    floorRim.position.y = -2.68;
    scene.add(floorRim);

    const gridBackdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(38, 20),
      new THREE.MeshBasicMaterial({
        map: repeatTexture(hologramGridTexture(), 16, 8),
        transparent: true,
        opacity: 0.07,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    gridBackdrop.position.set(0, 4.5, -7.5);
    scene.add(gridBackdrop);

    const backdropGlow = glowSprite('#2f6f9f', 14, 0.14);
    backdropGlow.position.set(0, 3, -6.6);
    scene.add(backdropGlow);

    const panelSpecs: Array<[string, string, string, number, number, number, number]> = [
      ['build', '构建', '#ffcf5c', -5.6, 3.0, -4.8, 0.28],
      ['replay', '回放', '#7fe6ff', 5.4, 3.4, -4.4, -0.24],
    ];
    panelSpecs.forEach(([key, title, accent, x, y, z, rotation]) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.4, 2.1),
        new THREE.MeshBasicMaterial({
          map: panelTexture(key, title, accent),
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      mesh.position.set(x, y, z);
      mesh.rotation.y = rotation;
      scene.add(mesh);
    });

    const islandGlow = glowSprite('#3f9fd0', 9, 0.16);
    islandGlow.position.set(0, -1.8, 0);
    scene.add(islandGlow);

    // ---------------- floating island ------------------------------------
    const island = new THREE.Group();
    scene.add(island);

    const grassTop = standard({ map: grassGroundTexture() });
    const grassSide = standard({ map: grassSideTexture() });
    const dirtMaterial = standard({ map: dirtTexture(), color: '#b9a58a' });
    const stoneMaterial = standard({ map: stoneTexture() });
    const plasterMaterial = standard({ map: plasterTexture() });
    const darkWoodMaterial = standard({ map: woodTexture(), color: '#7a5a3e' });
    const doorMaterial = standard({ map: doorTexture() });
    const barkMaterial = standard({ map: barkTexture() });
    const leafMaterial = standard({ map: leafTexture() });
    const lanternMaterial = new THREE.MeshStandardMaterial({
      color: '#ffd27a',
      emissive: '#ffb046',
      emissiveIntensity: 2.1,
      roughness: 0.35,
    });
    const glassMaterial = new THREE.MeshStandardMaterial({
      color: '#ffd48a',
      emissive: '#ffb45a',
      emissiveIntensity: 0.5,
      transparent: true,
      opacity: 0.9,
      roughness: 0.2,
      metalness: 0.1,
    });
    const grassMaterials = [grassSide, grassSide, grassTop, dirtMaterial, grassSide, grassSide];

    const unitBox = new THREE.BoxGeometry(1, 1, 1);

    // Top grass layer: 10 x 10 blocks.
    for (let ix = -5; ix <= 4; ix += 1) {
      for (let iz = -5; iz <= 4; iz += 1) {
        const grass = new THREE.Mesh(unitBox, grassMaterials);
        grass.scale.setScalar(BLOCK);
        grass.position.set((ix + 0.5) * BLOCK, -BLOCK / 2, (iz + 0.5) * BLOCK);
        island.add(grass);
      }
    }

    // Dirt and stone body.
    const dirtBody = new THREE.Mesh(unitBox, dirtMaterial);
    dirtBody.scale.set(7.4, 1.05, 7.4);
    dirtBody.position.set(0, -1.25, 0);
    island.add(dirtBody);
    const stoneBody = new THREE.Mesh(unitBox, stoneMaterial);
    stoneBody.scale.set(6.2, 0.75, 6.2);
    stoneBody.position.set(0, -2.12, 0);
    island.add(stoneBody);

    const hangingSpecs: Array<[number, number, number, number, THREE.Material]> = [
      [-2.6, -2.5, 1.2, 0.7, dirtMaterial],
      [1.8, -2.7, -2.2, 0.9, dirtMaterial],
      [3.0, -2.35, 1.8, 0.55, stoneMaterial],
      [-0.8, -2.7, 2.8, 0.6, dirtMaterial],
      [0.6, -2.9, -0.8, 0.75, stoneMaterial],
    ];
    hangingSpecs.forEach(([x, y, z, size, material]) => {
      const chunk = new THREE.Mesh(unitBox, material);
      chunk.scale.set(size, size * 0.8, size);
      chunk.position.set(x, y, z);
      chunk.rotation.y = x * 0.4;
      island.add(chunk);
    });

    // Holographic rim around the island.
    const rimCorners: Array<[number, number]> = [
      [-4.02, -4.02],
      [4.02, -4.02],
      [4.02, 4.02],
      [-4.02, 4.02],
    ];
    const islandRimPoints: THREE.Vector3[] = [];
    rimCorners.forEach(([x, z], index) => {
      const [nextX, nextZ] = rimCorners[(index + 1) % rimCorners.length];
      islandRimPoints.push(new THREE.Vector3(x, -0.02, z), new THREE.Vector3(nextX, -0.02, nextZ));
      islandRimPoints.push(new THREE.Vector3(x, -0.02, z), new THREE.Vector3(x, -2.45, z));
    });
    const islandRimGeometry = new THREE.BufferGeometry().setFromPoints(islandRimPoints);
    const islandRimMaterial = new THREE.LineBasicMaterial({
      color: '#7fe6ff',
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const islandRim = new THREE.LineSegments(islandRimGeometry, islandRimMaterial);
    scene.add(islandRim);

    // Stepping stone path.
    const pathSpecs: Array<[number, number, number]> = [
      [0.04, 2.3, 0.72],
      [-0.06, 2.75, 0.78],
      [0.06, 3.2, 0.7],
      [0, 3.62, 0.64],
    ];
    pathSpecs.forEach(([x, z, width]) => {
      const stone = new THREE.Mesh(unitBox, stoneMaterial);
      stone.scale.set(width, 0.05, 0.46);
      stone.position.set(x, 0.03, z);
      island.add(stone);
    });
    const doorstep = new THREE.Mesh(unitBox, stoneMaterial);
    doorstep.scale.set(1.4, 0.4, 0.55);
    doorstep.position.set(0, 0.2, 1.88);
    island.add(doorstep);

    // A blocky garden tree at the front-left corner.
    const tree = new THREE.Group();
    tree.position.set(-3.42, 0, 3.15);
    const trunk = new THREE.Mesh(unitBox, barkMaterial);
    trunk.scale.set(0.3, 1.75, 0.3);
    trunk.position.y = 0.88;
    tree.add(trunk);
    const leafSpecs: Array<[number, number, number, number]> = [
      [0, 1.95, 0, 1.12],
      [-0.46, 1.78, 0.18, 0.68],
      [0.42, 1.86, -0.1, 0.72],
      [0.08, 2.34, 0.05, 0.78],
      [-0.2, 2.1, -0.38, 0.6],
    ];
    leafSpecs.forEach(([x, y, z, size]) => {
      const leaves = new THREE.Mesh(unitBox, leafMaterial);
      leaves.scale.set(size, size * 0.85, size);
      leaves.position.set(x, y, z);
      tree.add(leaves);
    });
    island.add(tree);

    // A small bush on the right balances the garden.
    const bush = new THREE.Group();
    bush.position.set(3.15, 0, 3.3);
    const bushSpecs: Array<[number, number, number, number]> = [
      [0, 0.34, 0, 0.62],
      [-0.42, 0.28, 0.08, 0.44],
      [0.38, 0.3, -0.05, 0.46],
    ];
    bushSpecs.forEach(([x, y, z, size]) => {
      const leaves = new THREE.Mesh(unitBox, leafMaterial);
      leaves.scale.set(size, size * 0.8, size);
      leaves.position.set(x, y, z);
      bush.add(leaves);
    });
    island.add(bush);

    // Flowers and grass tufts in the front yard.
    const flowerColors = ['#f26d6d', '#ffd166', '#f2f2f2', '#c18df2', '#ffb45a'];
    const flowerSpots: Array<[number, number]> = [
      [-1.9, 2.8],
      [2.1, 2.9],
      [-2.5, 2.4],
      [2.6, 2.2],
      [-1.5, 3.4],
      [1.7, 3.5],
      [3.1, 3.1],
      [-3.4, 1.6],
      [2.9, 1.4],
      [-2.9, 0.2],
    ];
    flowerSpots.forEach(([x, z], index) => {
      const stem = new THREE.Mesh(unitBox, standard({ color: '#4e8c3f' }));
      stem.scale.set(0.05, 0.22, 0.05);
      stem.position.set(x, 0.11, z);
      island.add(stem);
      const bloom = new THREE.Mesh(unitBox, standard({ color: flowerColors[index % flowerColors.length] }));
      bloom.scale.set(0.14, 0.14, 0.14);
      bloom.position.set(x, 0.27, z);
      island.add(bloom);
    });

    // A soft shadow under the floating island.
    const islandShadowMaterial = new THREE.MeshBasicMaterial({
      color: '#000000',
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
    });
    const islandShadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), islandShadowMaterial);
    islandShadow.rotation.x = -Math.PI / 2;
    islandShadow.position.set(0, -2.6, 0);
    islandShadow.scale.set(8.5, 8.5, 1);
    scene.add(islandShadow);

    // ---------------- house construction ---------------------------------
    const houseGroup = new THREE.Group();
    scene.add(houseGroup);
    const blocks: BuildBlock[] = [];

    const addBlock = (
      x: number,
      y: number,
      z: number,
      width: number,
      height: number,
      depth: number,
      material: THREE.Material,
      start: number
    ) => {
      const mesh = new THREE.Mesh(unitBox, material);
      mesh.position.set(x, y + 1.4, z);
      mesh.scale.set(0.001, 0.001, 0.001);
      mesh.visible = false;
      houseGroup.add(mesh);
      blocks.push({
        mesh,
        target: new THREE.Vector3(width, height, depth),
        base: new THREE.Vector3(x, y, z),
        start,
        spin: ((blocks.length % 5) - 2) * 0.07,
      });
    };

    const flush = (pending: PendingBlock[], start: number, end: number) => {
      pending.forEach((block, index) => {
        const u = pending.length <= 1 ? 0 : index / (pending.length - 1);
        const jitter = ((index * 37) % 11) / 110;
        const at = start + Math.min(0.96, u * 0.88 + jitter) * (end - start);
        addBlock(block.x, block.y, block.z, block.width, block.height, block.depth, block.material, at);
      });
    };

    const foundation: PendingBlock[] = [];
    Z_CENTERS.forEach((z) => {
      X_CENTERS.forEach((x) => {
        foundation.push({ x, y: 0.4, z, width: BLOCK, height: BLOCK, depth: BLOCK, material: stoneMaterial });
      });
    });
    flush(foundation, 2.4, 3.5);

    const walls: PendingBlock[] = [];
    const wallYs = [1.2, 2.0, 2.8];
    wallYs.forEach((y) => {
      X_CENTERS.forEach((x) => {
        Z_CENTERS.forEach((z) => {
          const onFront = z === 1.2;
          const onBack = z === -2.8;
          const onSide = x === -2.8 || x === 2.8;
          if (!onFront && !onBack && !onSide) return;

          // door opening
          if (onFront && Math.abs(x) <= 0.41 && y <= 2.01) return;
          // front windows
          if (onFront && Math.abs(Math.abs(x) - 2) < 0.01 && Math.abs(y - 2) < 0.01) return;
          // side windows
          if (onSide && Math.abs(z + 1.2) < 0.01 && Math.abs(y - 2) < 0.01) return;

          let material: THREE.Material = plasterMaterial;
          if (Math.abs(x) === 2.8 && Math.abs(z) >= 1.2) material = darkWoodMaterial;
          walls.push({ x, y, z, width: BLOCK, height: BLOCK, depth: BLOCK, material });
        });
      });
    });
    // Timber framing on the plaster front and sides.
    [-1.2, 1.2].forEach((x) => {
      walls.push({ x, y: 2.2, z: 1.64, width: 0.14, height: 2.0, depth: 0.08, material: darkWoodMaterial });
    });
    walls.push({ x: 0, y: 3.08, z: 1.64, width: 5.7, height: 0.14, depth: 0.08, material: darkWoodMaterial });
    walls.push({ x: 0, y: 1.26, z: 1.64, width: 5.7, height: 0.12, depth: 0.08, material: darkWoodMaterial });
    [-3.24, 3.24].forEach((x) => {
      walls.push({ x, y: 3.08, z: -0.8, width: 0.08, height: 0.14, depth: 4.9, material: darkWoodMaterial });
    });
    // Chimney rises through the back slope.
    [3.2, 4.0, 4.8, 5.55].forEach((y) => {
      walls.push({ x: 1.8, y, z: -1.6, width: 0.72, height: 0.8, depth: 0.72, material: stoneMaterial });
    });
    flush(walls, 3.5, 6.25);

    // A pitched roof built from two sloped tile planes.
    const roofSlope = Math.atan2(1.4, 2.7);
    const roofLength = Math.hypot(1.4, 2.7) + 0.18;
    const slopedRoofMaterial = standard({ map: repeatTexture(roofTexture(), 7, 4), color: '#e3b09a' });
    const roofFront = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.26, roofLength), slopedRoofMaterial);
    roofFront.position.set(0, 4.0, 0.55);
    roofFront.rotation.x = roofSlope;
    roofFront.visible = false;
    scene.add(roofFront);
    const roofBack = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.26, roofLength), slopedRoofMaterial);
    roofBack.position.set(0, 4.0, -2.15);
    roofBack.rotation.x = -roofSlope;
    roofBack.visible = false;
    scene.add(roofBack);

    const fasciaMaterial = standard({ map: woodTexture(), color: '#8a6647' });
    const frontFascia = new THREE.Mesh(new THREE.BoxGeometry(7.1, 0.16, 0.16), fasciaMaterial);
    frontFascia.position.set(0, 3.16, 1.9);
    frontFascia.visible = false;
    scene.add(frontFascia);
    const backFascia = new THREE.Mesh(new THREE.BoxGeometry(7.1, 0.16, 0.16), fasciaMaterial);
    backFascia.position.set(0, 3.16, -3.5);
    backFascia.visible = false;
    scene.add(backFascia);
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(7.05, 0.18, 0.26), darkWoodMaterial);
    ridge.position.set(0, 4.72, -0.8);
    ridge.visible = false;
    scene.add(ridge);

    // Plaster gable ends, tucked just under the roof.
    const gableMaterial = standard({
      map: repeatTexture(plasterTexture(), 1.25, 1.25),
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
    });
    const rightGableShape = new THREE.Shape();
    rightGableShape.moveTo(-2.05, 3.2);
    rightGableShape.lineTo(3.64, 3.2);
    rightGableShape.lineTo(0.8, 4.72);
    rightGableShape.closePath();
    const rightGable = new THREE.Mesh(new THREE.ShapeGeometry(rightGableShape), gableMaterial);
    rightGable.rotation.y = Math.PI / 2;
    rightGable.position.x = 3.21;
    rightGable.visible = false;
    scene.add(rightGable);
    const leftGableShape = new THREE.Shape();
    leftGableShape.moveTo(-3.64, 3.2);
    leftGableShape.lineTo(2.05, 3.2);
    leftGableShape.lineTo(-0.8, 4.72);
    leftGableShape.closePath();
    const leftGable = new THREE.Mesh(new THREE.ShapeGeometry(leftGableShape), gableMaterial);
    leftGable.rotation.y = -Math.PI / 2;
    leftGable.position.x = -3.21;
    leftGable.visible = false;
    scene.add(leftGable);

    // Windows and door.
    const openings: PendingBlock[] = [];
    const windowFrame = (x: number, y: number, z: number, rotated: boolean) => {
      const depth = 0.09;
      if (!rotated) {
        openings.push({ x, y, z, width: 0.72, height: 0.72, depth: 0.04, material: glassMaterial });
        openings.push({ x, y, z: z + 0.03, width: 0.05, height: 0.74, depth, material: darkWoodMaterial });
        openings.push({ x, y, z: z + 0.03, width: 0.74, height: 0.05, depth, material: darkWoodMaterial });
      } else {
        openings.push({ x, y, z, width: 0.04, height: 0.72, depth: 0.72, material: glassMaterial });
        openings.push({ x: x + 0.03, y, z, width: depth, height: 0.74, depth: 0.05, material: darkWoodMaterial });
        openings.push({ x: x + 0.03, y, z, width: depth, height: 0.05, depth: 0.74, material: darkWoodMaterial });
      }
    };
    windowFrame(-2.0, 2.0, 1.55, false);
    windowFrame(2.0, 2.0, 1.55, false);
    windowFrame(-3.13, 2.0, -1.2, true);
    windowFrame(3.13, 2.0, -1.2, true);
    openings.push({ x: 0, y: 1.6, z: 1.54, width: 1.48, height: 1.52, depth: 0.1, material: doorMaterial });
    openings.push({ x: -0.8, y: 1.6, z: 1.55, width: 0.12, height: 1.68, depth: 0.12, material: darkWoodMaterial });
    openings.push({ x: 0.8, y: 1.6, z: 1.55, width: 0.12, height: 1.68, depth: 0.12, material: darkWoodMaterial });
    openings.push({ x: 0, y: 2.4, z: 1.55, width: 1.7, height: 0.12, depth: 0.12, material: darkWoodMaterial });
    flush(openings, 8.3, 9.05);

    // Decorations: lanterns and window boxes.
    const decor: PendingBlock[] = [];
    [-1.55, 1.55].forEach((x) => {
      decor.push({ x, y: 0.58, z: 2.05, width: 0.12, height: 1.1, depth: 0.12, material: darkWoodMaterial });
      decor.push({ x, y: 1.2, z: 2.05, width: 0.28, height: 0.28, depth: 0.28, material: lanternMaterial });
    });
    [-2.0, 2.0].forEach((x) => {
      decor.push({ x, y: 1.43, z: 1.48, width: 0.9, height: 0.18, depth: 0.3, material: darkWoodMaterial });
      [-0.25, 0, 0.25].forEach((offset, index) => {
        decor.push({
          x: x + offset,
          y: 1.6,
          z: 1.55,
          width: 0.14,
          height: 0.16,
          depth: 0.14,
          material: standard({ color: index % 2 === 0 ? '#f26d6d' : '#ffd166' }),
        });
      });
    });
    flush(decor, 9.15, 10.25);

    // Warm lights and glows at the door / windows.
    const interiorLight = new THREE.PointLight('#ffb868', 0, 9, 2);
    interiorLight.position.set(0, 2.2, -0.8);
    scene.add(interiorLight);
    const lanternLights = [-1.55, 1.55].map((x) => {
      const light = new THREE.PointLight('#ffc266', 0, 5, 2);
      light.position.set(x, 1.4, 2.2);
      scene.add(light);
      return light;
    });
    const windowGlows = [
      glowSprite('#ffcf7a', 1.0, 0),
      glowSprite('#ffcf7a', 1.0, 0),
      glowSprite('#ffcf7a', 0.8, 0),
      glowSprite('#ffcf7a', 0.8, 0),
    ];
    windowGlows[0].position.set(-2.0, 2.0, 1.8);
    windowGlows[1].position.set(2.0, 2.0, 1.8);
    windowGlows[2].position.set(-3.0, 2.0, -1.2);
    windowGlows[3].position.set(3.0, 2.0, -1.2);
    windowGlows.forEach((glow) => scene.add(glow));
    const doorGlow = glowSprite('#ffcf7a', 1.1, 0);
    doorGlow.position.set(0, 1.5, 1.9);
    scene.add(doorGlow);

    // Chimney smoke.
    const smoke = Array.from({ length: 8 }, (_, index) => {
      const sprite = glowSprite('#9fb0c0', 0.6, 0);
      sprite.position.set(1.8 + Math.sin(index * 2.1) * 0.2, 5.9, -1.6 + Math.cos(index * 1.7) * 0.2);
      scene.add(sprite);
      return { sprite, phase: index / 8, drift: Math.sin(index * 2.3) * 0.25 };
    });

    // ---------------- blueprint ------------------------------------------
    const blueprintMaterial = new THREE.LineBasicMaterial({
      color: '#7fe6ff',
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const blueprintPoints: THREE.Vector3[] = [];
    const addLine = (a: [number, number, number], b: [number, number, number]) => {
      blueprintPoints.push(new THREE.Vector3(...a), new THREE.Vector3(...b));
    };
    const bx0 = -3.25;
    const bx1 = 3.25;
    const bz0 = -3.25;
    const bz1 = 1.65;
    [0.03, 0.84].forEach((y) => {
      addLine([bx0, y, bz0], [bx1, y, bz0]);
      addLine([bx1, y, bz0], [bx1, y, bz1]);
      addLine([bx1, y, bz1], [bx0, y, bz1]);
      addLine([bx0, y, bz1], [bx0, y, bz0]);
    });
    [
      [bx0, bz0],
      [bx1, bz0],
      [bx1, bz1],
      [bx0, bz1],
    ].forEach(([x, z]) => addLine([x, 0.03, z], [x, 3.3, z]));
    [3.3, 4.7].forEach((y) => {
      addLine([bx0, y, bz1], [bx0, y, bz0]);
      addLine([bx1, y, bz1], [bx1, y, bz0]);
    });
    addLine([bx0, 3.3, bz1], [bx0, 4.7, -0.8]);
    addLine([bx0, 4.7, -0.8], [bx0, 3.3, bz0]);
    addLine([bx1, 3.3, bz1], [bx1, 4.7, -0.8]);
    addLine([bx1, 4.7, -0.8], [bx1, 3.3, bz0]);
    addLine([bx0, 4.7, -0.8], [bx1, 4.7, -0.8]);
    addLine([-0.85, 0.84, 1.65], [-0.85, 2.45, 1.65]);
    addLine([0.85, 0.84, 1.65], [0.85, 2.45, 1.65]);
    addLine([-0.85, 2.45, 1.65], [0.85, 2.45, 1.65]);
    const blueprintGeometry = new THREE.BufferGeometry().setFromPoints(blueprintPoints);
    const blueprint = new THREE.LineSegments(blueprintGeometry, blueprintMaterial);
    scene.add(blueprint);

    const dimensionLabel = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: labelTexture('森林小屋', 'COTTAGE · 6 × 5 × 4 · 128 BLOCKS', '#7fe6ff'),
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      })
    );
    dimensionLabel.scale.set(2.8, 1.2, 1);
    dimensionLabel.position.set(0, 6.15, -0.8);
    scene.add(dimensionLabel);

    // Build scan sheet.
    const scanMaterial = new THREE.MeshBasicMaterial({
      color: '#7fe6ff',
      map: repeatTexture(hologramGridTexture(), 7, 6),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const scanSheet = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 5.7), scanMaterial);
    scanSheet.rotation.x = -Math.PI / 2;
    scene.add(scanSheet);

    // Build sparks.
    const sparks = Array.from({ length: 30 }, (_, index) => {
      const sprite = glowSprite(index % 4 === 0 ? '#ffd27a' : '#9fe8ff', 0.1, 0);
      scene.add(sprite);
      const angle = index * 2.399;
      const radius = 2.6 + (index % 6) * 0.28;
      return {
        sprite,
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius - 0.7,
        phase: (index * 0.137) % 1,
        speed: 0.3 + (index % 5) * 0.045,
      };
    });

    // Validation ring.
    const validationMaterial = new THREE.MeshBasicMaterial({
      color: '#aef6c8',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const validationRing = new THREE.Mesh(new THREE.RingGeometry(4.0, 4.07, 128), validationMaterial);
    validationRing.rotation.x = -Math.PI / 2;
    validationRing.position.y = 0.08;
    scene.add(validationRing);

    // ---------------- characters -----------------------------------------
    const steve = createSteveRig();
    scene.add(steve.root);
    scene.add(steve.shadow);
    steve.pickaxe.visible = false;

    const allay = createAllayRig();
    scene.add(allay.root);
    scene.add(allay.trail);
    allay.shadow.visible = false;

    const steveLight = new THREE.PointLight('#ffe6c4', 1.2, 6, 2);
    scene.add(steveLight);

    const dust = Array.from({ length: 60 }, (_, index) => {
      const sprite = glowSprite('#8fe4ff', 0.05, 0.3);
      const angle = index * 2.399;
      const radius = 3.2 + (index % 7) * 0.45;
      sprite.position.set(Math.cos(angle) * radius, 0.6 + ((index * 0.73) % 5.2), Math.sin(angle) * radius - 0.5);
      scene.add(sprite);
      return { sprite, baseY: sprite.position.y, phase: index * 0.7 };
    });

    camera.position.set(4.2, 4.7, 14.8);
    camera.lookAt(0.2, 2.4, -0.1);
    camera.fov = 43;
    camera.updateProjectionMatrix();

    const look = new THREE.Vector3();

    return (inner: ThreeContext) => {
      const t = inner.time;
      const progress = buildProgressAt(t);
      const buildActive = seg(t, 2.3, 2.7) * (1 - seg(t, 10.45, 10.85));
      const warm = seg(t, 9.5, 11.2);
      const hero = seg(t, 10.4, 12.4);
      const present = seg(t, 0.2, 0.75) * (1 - seg(t, 2.1, 2.5));
      const celebrate = seg(t, 10.6, 11.3);

      // blocks settle into place
      blocks.forEach((block) => {
        const p = clamp01((t - block.start) / 0.42);
        if (p <= 0) return;
        block.mesh.visible = true;
        if (p >= 1) {
          block.mesh.position.copy(block.base);
          block.mesh.scale.copy(block.target);
          block.mesh.rotation.y = 0;
          return;
        }
        const drop = (1 - easeOutCubic(p)) * 1.55;
        const pop = Math.min(1.08, easeOutBack(p));
        block.mesh.position.set(block.base.x, block.base.y + drop, block.base.z);
        block.mesh.scale.set(
          Math.max(0.001, block.target.x * pop),
          Math.max(0.001, block.target.y * pop),
          Math.max(0.001, block.target.z * pop)
        );
        block.mesh.rotation.y = (1 - p) * block.spin;
      });

      // the pitched roof lowers into place as two solid planes
      const roofP = seg(t, 6.25, 7.2);
      const roofDrop = (1 - easeOutCubic(roofP)) * 1.5;
      [roofFront, roofBack].forEach((slab) => {
        slab.visible = roofP > 0;
        slab.position.y = 4.0 + roofDrop;
      });
      const trimP = seg(t, 7.1, 7.55);
      [frontFascia, backFascia, ridge].forEach((piece) => {
        piece.visible = trimP > 0;
        piece.scale.setScalar(Math.max(0.001, easeOutBack(trimP)));
      });
      gableMaterial.opacity = seg(t, 7.0, 7.5);
      rightGable.visible = gableMaterial.opacity > 0.01;
      leftGable.visible = rightGable.visible;

      // blueprint and scan
      blueprintMaterial.opacity = 0.55 * (1 - seg(progress, 0.08, 0.36));
      blueprint.visible = blueprintMaterial.opacity > 0.01;
      dimensionLabel.position.y = 6.15 + Math.sin(t * 1.1) * 0.04;
      (dimensionLabel.material as THREE.SpriteMaterial).opacity = 0.95 * (1 - seg(progress, 0.12, 0.5));
      scanSheet.visible = buildActive > 0.01;
      scanSheet.position.set(0, 0.18 + progress * 4.45, -0.7);
      scanMaterial.opacity = buildActive * (0.2 + Math.sin(t * 4) * 0.03);

      // sparks rise around the build
      sparks.forEach((spark) => {
        const local = (t * spark.speed + spark.phase) % 1;
        spark.sprite.position.set(
          spark.x + Math.sin(t * 1.6 + spark.phase * 6) * 0.12,
          0.3 + local * 4.7,
          spark.z + Math.cos(t * 1.2 + spark.phase * 5) * 0.12
        );
        const material = spark.sprite.material as THREE.SpriteMaterial;
        material.opacity = buildActive * (1 - local) * 0.55;
        spark.sprite.scale.setScalar(0.06 + local * 0.1);
      });

      // lights come alive
      interiorLight.intensity = warm * 3.6;
      lanternLights.forEach((light) => {
        light.intensity = warm * 1.8;
      });
      windowGlows.forEach((glow, index) => {
        (glow.material as THREE.SpriteMaterial).opacity = warm * (index < 2 ? 0.5 : 0.35);
      });
      (doorGlow.material as THREE.SpriteMaterial).opacity = warm * 0.4;
      glassMaterial.emissiveIntensity = 0.4 + warm * 1.7;
      lanternMaterial.emissiveIntensity = 1.6 + Math.sin(t * 4.2) * 0.2 + warm * 0.8;

      smoke.forEach((puff, index) => {
        const local = (t * 0.17 + puff.phase) % 1;
        puff.sprite.position.set(
          1.8 + puff.drift * local + Math.sin(t * 0.7 + index) * 0.1,
          5.85 + local * 2.1,
          -1.6 + Math.cos(index * 1.3) * 0.15
        );
        const material = puff.sprite.material as THREE.SpriteMaterial;
        material.opacity = seg(t, 10.2, 10.8) * (1 - local) * 0.28;
        puff.sprite.scale.setScalar(0.5 + local * 0.9);
      });

      // validation pulse
      const valid = seg(t, 10.45, 10.75) * (1 - seg(t, 10.9, 11.6));
      validationMaterial.opacity = valid * 0.55;
      validationRing.scale.setScalar(0.4 + seg(t, 10.45, 11.5) * 1.4);
      validationRing.visible = valid > 0.005;

      // characters
      const steveX = lerp(2.7 + Math.sin(t * 0.55) * 0.22, 2.15, hero);
      const jump = celebrate * Math.abs(Math.sin((t - 10.6) * 4.4)) * 0.52;
      const steveFace = t < 0.95 ? 'shocked' : t < 9.4 ? 'determined' : 'neutral';
      const wave = Math.sin(t * 3.2);
      const armBase = present > 0.2 ? -2.35 : celebrate > 0.2 ? -2.6 : -1.7 + wave * 0.35;
      const armSpread = present > 0.2 ? 0.62 : 0.42 + Math.sin(t * 2.1) * 0.12;
      steve.update(
        {
          x: steveX,
          y: jump,
          z: 3.35,
          yaw: 0.06 + Math.sin(t * 0.5) * 0.03,
          face: steveFace,
          bob: Math.sin(t * 2.2) * 0.014,
          lean: -0.02,
          headPitch: -0.12 + Math.sin(t * 1.2) * 0.04,
          headYaw: Math.sin(t * 0.9) * 0.12,
          squash: 1 + (celebrate > 0.2 ? Math.sin(t * 8) * 0.02 : 0),
          armR: {
            swing: armBase + (celebrate > 0.2 ? Math.sin(t * 5) * 0.12 : 0),
            spread: armSpread,
            bend: -0.35,
          },
          armL: {
            swing: armBase + 0.12 + (celebrate > 0.2 ? Math.cos(t * 5) * 0.12 : 0),
            spread: -armSpread,
            bend: -0.3,
          },
          legL: { swing: 0.04, spread: 0.04, bend: celebrate > 0.2 ? 0.4 : 0.02 },
          legR: { swing: -0.04, spread: 0.04, bend: celebrate > 0.2 ? 0.4 : 0.02 },
        },
        t
      );
      steveLight.position.set(steveX + 0.5, 2.7 + jump, 5.1);
      steveLight.intensity = 1.15 + warm * 0.35;

      // The allay sweeps a wide arc *in front of* the build, never through the
      // walls: a figure-eight between the house and the camera.
      const orbitAngle = t * 0.85;
      let allayX = Math.sin(orbitAngle) * 3.6;
      let allayY = 2.55 + Math.sin(t * 1.7) * 0.32;
      let allayZ = 4.2 + Math.sin(orbitAngle * 2) * 1.1;
      const orbitYaw = Math.atan2(
        Math.cos(orbitAngle) * 3.6,
        Math.cos(orbitAngle * 2) * 2.2
      );
      const heroAllayX = 0.55 + Math.cos(t * 1.5) * 1.35;
      const heroAllayY = 2.75 + Math.sin(t * 2.1) * 0.18;
      const heroAllayZ = 4.35 + Math.sin(t * 1.5) * 0.5;
      const heroYaw = Math.atan2(steveX - heroAllayX, 3.35 - heroAllayZ);
      allayX = lerp(allayX, heroAllayX, hero);
      allayY = lerp(allayY, heroAllayY, hero);
      allayZ = lerp(allayZ, heroAllayZ, hero);
      allay.update(
        {
          x: allayX,
          y: allayY,
          z: allayZ,
          yaw: lerp(orbitYaw, heroYaw, hero),
          tilt: -0.24 + Math.sin(t * 2.4) * 0.07,
          pitch: Math.sin(t * 1.3) * 0.05,
          wing: Math.sin(t * 19) * (0.48 + hero * 0.18),
          scale: 0.9,
        },
        t
      );

      dust.forEach((mote, index) => {
        mote.sprite.position.y = mote.baseY + Math.sin(t * 0.7 + mote.phase) * 0.18;
        (mote.sprite.material as THREE.SpriteMaterial).opacity = 0.16 + Math.sin(t * 1.1 + index) * 0.05;
      });

      // camera: slow crane + orbit, then a closer hero angle
      const drift = seg(t, 0, 10.4);
      let camX = lerp(4.2, 0.6, drift);
      let camY = lerp(4.7, 4.4, drift);
      let camZ = lerp(14.8, 13.6, drift);
      camX = lerp(camX, 0.95, hero);
      camY = lerp(camY, 3.7, hero);
      camZ = lerp(camZ, 10.6, hero);
      const orbitAmp = 1.5 * (1 - hero * 0.7);
      const orbitPhase = t * 0.17;
      camX += Math.sin(orbitPhase) * orbitAmp;
      camZ += (Math.cos(orbitPhase) - 1) * orbitAmp * 0.6;
      camY += Math.sin(t * 0.27) * 0.16;
      camera.position.set(camX + Math.sin(t * 0.3) * 0.05, camY + Math.sin(t * 0.4) * 0.03, camZ);
      look.set(lerp(0.2, 0.15, hero), lerp(2.4, 2.15, hero), lerp(-0.1, 0.35, hero));
      camera.lookAt(look);
      camera.rotation.z = Math.sin(t * 0.24) * 0.014;
      camera.fov = 43 - hero * 1.4;
      camera.updateProjectionMatrix();

      floorRimMaterial.opacity = 0.28 + Math.sin(t * 1.2) * 0.06;
      islandRimMaterial.opacity = 0.34 + Math.sin(t * 1.4) * 0.08;
      islandShadowMaterial.opacity = 0.34 + Math.sin(t * 0.9) * 0.03;
    };
  }, []);

  const progress = buildProgressAt(time);
  const panel = time < 2.45 ? 'build' : time < 11.0 ? 'replay' : 'build';

  const logs = LOG_SCRIPT.filter((entry) => time >= entry.at).map(({ at, ...line }) => line);

  const caption =
    time < 2.45
      ? '一句话，长出一座小屋'
      : time < 6.3
        ? '台基、墙体，按真实顺序落位'
        : time < 10.1
          ? '屋顶、门窗、暖光，一次成型'
          : '从一句话，到可以走进去的家';
  const captionOpacity =
    time < 2.45
      ? Math.min(seg(time, 0.55, 0.95), 1 - seg(time, 2.1, 2.4))
      : time < 6.3
        ? Math.min(seg(time, 2.7, 3.05), 1 - seg(time, 5.95, 6.25))
        : time < 10.1
          ? Math.min(seg(time, 6.5, 6.85), 1 - seg(time, 9.75, 10.05))
          : Math.min(seg(time, 10.3, 10.65), 1 - seg(time, 13.65, 14.0));

  const clickFlash = (start: number) => (time < start ? 0 : 1 - clamp01((time - start) / 0.45));
  const accentFlash = Math.max(clickFlash(0.85), clickFlash(2.5));

  let cursor: { x: number; y: number; clickAge: number } | null = null;
  if (time >= 0.35 && time <= 3.15) {
    let x = 126;
    let y = 450;
    if (time < 0.85) {
      const move = seg(time, 0.35, 0.85);
      x = lerp(980, 126, move);
      y = lerp(650, 450, move) - Math.sin(Math.PI * move) * 40;
    } else if (time < 2.06) {
      x = 126 + Math.sin(time * 1.7) * 3;
      y = 450 + Math.cos(time * 1.4) * 2;
    } else if (time < 2.5) {
      const move = seg(time, 2.06, 2.5);
      x = lerp(126, 126, move);
      y = lerp(450, 486, move) - Math.sin(Math.PI * move) * 18;
    } else {
      x = 126 + Math.sin(time * 1.6) * 3;
      y = 486 + Math.cos(time * 1.3) * 2;
    }
    const clickAge1 = time >= 0.85 ? (time - 0.85) / 0.44 : 99;
    const clickAge2 = time >= 2.5 ? (time - 2.5) / 0.44 : 99;
    cursor = { x, y, clickAge: Math.min(clickAge1, clickAge2) };
  }

  const flash = Math.max(1 - seg(time, 0, 0.5), seg(time, 14.15, 15));
  const agentText =
    time < 2.45 ? '悦灵：结构已生成' : time < 10.4 ? '悦灵：正在搭建' : '悦灵：房子完成了';
  const tip =
    time < 10.4
      ? {
          icon: '⚒',
          name: '森林小屋',
          type: '结构 · 6 × 5 × 4',
          stats: [
            ['方块', String(Math.round(progress * 128))],
            ['里程碑', `${Math.round(progress * 10)} / 10`],
          ] as Array<[string, string]>,
        }
      : {
          icon: '⚒',
          name: '森林小屋',
          type: '建筑 · 可进入',
          stats: [
            ['方块', '128'],
            ['验证', 'PASS'],
          ] as Array<[string, string]>,
        };

  return (
    <AbsoluteFill style={{ background: '#05080d' }}>
      <WorkbenchUI
        time={time}
        panel={panel}
        stage={<ThreeCanvas build={build} cameraFov={42} clearColor="#05080d" />}
        caption={caption}
        captionOpacity={captionOpacity}
        logs={logs}
        buildProgress={progress}
        cursor={cursor}
        stretch={1}
        flash={flash}
        accentFlash={accentFlash}
        agentText={agentText}
        tip={tip}
      />
    </AbsoluteFill>
  );
};
