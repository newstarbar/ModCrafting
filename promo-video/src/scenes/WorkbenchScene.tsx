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
import { createSteveRig } from '../lib/steve';
import { createAllayRig } from '../lib/allay';
import { dirtTexture, hologramGridTexture, panelTexture } from '../lib/textures';
import { clamp01, lerp, seg } from '../lib/math';
import { labelTexture, repeatTexture, stageFloorTexture } from '../lib/stage';
import { WorkbenchUI, type LogLine, type WorkbenchPanel } from '../ui/WorkbenchUI';

const TAU = Math.PI * 2;

const standard = (options: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.06, ...options });

const CURSOR_POINTS = {
  start: { x: 980, y: 720 },
  content: { x: 126, y: 244 },
  model: { x: 126, y: 386 },
  inspect: { x: 1012, y: 330 },
};

export const WorkbenchScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const build = useCallback((ctx: ThreeContext) => {
    const { scene, camera } = ctx;
    scene.background = new THREE.Color('#05080d');
    scene.fog = new THREE.FogExp2('#05080d', 0.038);

    addLights(scene, {
      hemisphere: ['#a6d8ff', '#0c1018', 0.72],
      ambient: ['#dceeff', 0.32],
    });

    const keyLight = new THREE.DirectionalLight('#d9ecff', 2.1);
    keyLight.position.set(3.5, 7, 7);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight('#4d9fff', 1.5);
    rimLight.position.set(-2, 4, -7);
    scene.add(rimLight);
    const warmRim = new THREE.DirectionalLight('#ffbd78', 0.75);
    warmRim.position.set(6, 3, -4);
    scene.add(warmRim);

    // --- stage floor ----------------------------------------------------
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(11.4, 11.4),
      new THREE.MeshBasicMaterial({
        map: stageFloorTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.95,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.004;
    scene.add(floor);

    const rimMaterial = new THREE.MeshBasicMaterial({
      color: '#4d9fff',
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const rim = new THREE.Mesh(new THREE.RingGeometry(4.38, 4.46, 128), rimMaterial);
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 0.018;
    scene.add(rim);

    const innerRimMaterial = new THREE.MeshBasicMaterial({
      color: '#7fe6ff',
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const innerRim = new THREE.Mesh(new THREE.RingGeometry(2.94, 3.0, 96), innerRimMaterial);
    innerRim.rotation.x = -Math.PI / 2;
    innerRim.position.y = 0.02;
    scene.add(innerRim);

    // --- backdrop -------------------------------------------------------
    const gridBackdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 18),
      new THREE.MeshBasicMaterial({
        map: repeatTexture(hologramGridTexture(), 14, 7),
        transparent: true,
        opacity: 0.075,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    gridBackdrop.position.set(0, 4.2, -6.2);
    scene.add(gridBackdrop);

    const backdropGlow = glowSprite('#2c6fa8', 12, 0.16);
    backdropGlow.position.set(0.6, 2.6, -5.4);
    scene.add(backdropGlow);

    const beamSpecs: Array<[number, number, number, number]> = [
      [-2.6, 3.4, -4.6, 0.34],
      [0.3, 3.6, -5.0, 0.42],
      [2.9, 3.4, -4.4, 0.3],
    ];
    const beams = beamSpecs.map(([x, y, z, width]) => {
      const beam = glowSprite('#4d9fff', 1, 0.16);
      beam.position.set(x, y, z);
      beam.scale.set(width, 6.2, 1);
      scene.add(beam);
      return beam;
    });

    const floatPanelSpecs: Array<[string, string, string, number, number, number, number]> = [
      ['texture', '贴图', '#7fe6ff', -4.7, 2.4, -3.4, 0.24],
      ['model', '模型', '#8fe4ff', 4.65, 2.9, -3.8, -0.22],
      ['build', '构建', '#ffcf5c', 3.9, 4.1, -5.0, -0.16],
    ];
    const floatPanels = floatPanelSpecs.map(([key, title, accent, x, y, z, rotation]) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.4, 2.1),
        new THREE.MeshBasicMaterial({
          map: panelTexture(key, title, accent),
          transparent: true,
          opacity: 0.18,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      mesh.position.set(x, y, z);
      mesh.rotation.y = rotation;
      scene.add(mesh);
      return { mesh, baseY: y };
    });

    const dust = createParticles(120, '#8fe4ff', 0.05, [11, 5.4, 6], 7);
    dust.position.set(0, 2.7, -1);
    scene.add(dust);

    // --- the hole Steve digs out of --------------------------------------
    const portal = new THREE.Group();
    portal.position.set(-3.45, 0, -0.72);
    scene.add(portal);

    const dirtMaterial = standard({ map: dirtTexture(), color: '#9b856b' });
    const frameBlock = new THREE.BoxGeometry(0.36, 0.36, 0.36);
    const addFrameBlock = (x: number, y: number, z = 0) => {
      const block = new THREE.Mesh(frameBlock, dirtMaterial);
      block.position.set(x, y, z);
      block.rotation.y = x * 0.35 + y * 0.2;
      portal.add(block);
    };
    for (let row = 0; row < 7; row += 1) {
      addFrameBlock(-1.1, 0.18 + row * 0.36);
      addFrameBlock(1.1, 0.18 + row * 0.36);
    }
    for (let column = -3; column <= 3; column += 1) {
      addFrameBlock(column * 0.36, 2.68);
    }
    addFrameBlock(-1.28, 0.18, 0.08);
    addFrameBlock(1.28, 0.18, 0.08);

    const portalSurfaceMaterial = new THREE.MeshBasicMaterial({
      map: repeatTexture(hologramGridTexture(), 2, 2.6),
      color: '#bdf4ff',
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const portalSurface = new THREE.Mesh(new THREE.PlaneGeometry(1.84, 2.5), portalSurfaceMaterial);
    portalSurface.position.set(0, 1.26, 0.02);
    portal.add(portalSurface);

    const portalGlow = glowSprite('#7fe6ff', 3.8, 0.62);
    portalGlow.position.set(0, 1.3, 0.12);
    portal.add(portalGlow);

    const portalCore = glowSprite('#e8fdff', 1.6, 0.4);
    portalCore.position.set(0, 1.25, 0.16);
    portal.add(portalCore);

    const portalRings: THREE.Mesh[] = [];
    [1, 1.18].forEach((scale, index) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.92, 0.014, 8, 96),
        new THREE.MeshBasicMaterial({
          color: index === 0 ? '#bdf4ff' : '#4d9fff',
          transparent: true,
          opacity: index === 0 ? 0.72 : 0.4,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      ring.position.set(0, 1.3, 0.06 + index * 0.03);
      ring.scale.set(scale, scale * 1.28, 1);
      portal.add(ring);
      portalRings.push(ring);
    });

    const portalSparks = createParticles(46, '#bdf4ff', 0.06, [1.9, 2.5, 0.9], 21);
    portalSparks.position.set(0, 1.35, 0.28);
    portal.add(portalSparks);

    const portalLight = new THREE.PointLight('#7fe6ff', 3.4, 8, 2);
    portalLight.position.set(0, 1.5, 0.9);
    portal.add(portalLight);

    // --- characters -----------------------------------------------------
    const steve = createSteveRig();
    scene.add(steve.root);
    scene.add(steve.shadow);

    const allay = createAllayRig();
    scene.add(allay.root);
    scene.add(allay.trail);

    const steveLight = new THREE.PointLight('#ffe3bf', 1.35, 6, 2);
    scene.add(steveLight);

    // --- rig overlay (joint boxes + ruler) -------------------------------
    const wireMaterial = new THREE.LineBasicMaterial({
      color: '#8fe8ff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const jointMaterial = new THREE.MeshBasicMaterial({
      color: '#d6f8ff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const wireObjects: THREE.Object3D[] = [];
    const addWireBox = (
      parent: THREE.Object3D,
      width: number,
      height: number,
      depth: number,
      x: number,
      y: number,
      z: number
    ) => {
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(width, height, depth)),
        wireMaterial
      );
      edges.position.set(x, y, z);
      edges.visible = false;
      parent.add(edges);
      wireObjects.push(edges);
      return edges;
    };
    const addJoint = (parent: THREE.Object3D, x: number, y: number, z: number) => {
      const joint = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), jointMaterial);
      joint.position.set(x, y, z);
      joint.visible = false;
      parent.add(joint);
      wireObjects.push(joint);
    };

    addWireBox(steve.parts.head, 0.54, 0.54, 0.54, 0, 0.24, 0);
    addWireBox(steve.parts.torso, 0.54, 0.78, 0.3, 0, 0.36, 0);
    addWireBox(steve.parts.armR.shoulder, 0.29, 0.39, 0.29, 0, -0.18, 0);
    addWireBox(steve.parts.armR.elbow, 0.29, 0.39, 0.29, 0, -0.18, 0);
    addWireBox(steve.parts.armL.shoulder, 0.29, 0.39, 0.29, 0, -0.18, 0);
    addWireBox(steve.parts.armL.elbow, 0.29, 0.39, 0.29, 0, -0.18, 0);
    addWireBox(steve.parts.legR.hip, 0.29, 0.39, 0.29, 0, -0.18, 0);
    addWireBox(steve.parts.legR.knee, 0.29, 0.39, 0.29, 0, -0.18, 0);
    addWireBox(steve.parts.legL.hip, 0.29, 0.39, 0.29, 0, -0.18, 0);
    addWireBox(steve.parts.legL.knee, 0.29, 0.39, 0.29, 0, -0.18, 0);
    addJoint(steve.parts.torso, -0.36, 0.64, 0);
    addJoint(steve.parts.torso, 0.36, 0.64, 0);
    addJoint(steve.parts.torso, 0, 0, 0);
    addJoint(steve.parts.armR.elbow, 0, 0, 0);
    addJoint(steve.parts.armR.elbow, 0, -0.36, 0);
    addJoint(steve.parts.armL.elbow, 0, 0, 0);
    addJoint(steve.parts.armL.elbow, 0, -0.36, 0);
    addJoint(steve.parts.legR.knee, 0, 0, 0);
    addJoint(steve.parts.legL.knee, 0, 0, 0);

    const rulerMaterial = new THREE.LineBasicMaterial({
      color: '#ffd27a',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const ruler = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0.17, 0, 0),
        new THREE.Vector3(0.17, -0.76, 0),
        new THREE.Vector3(0.11, 0, 0),
        new THREE.Vector3(0.23, 0, 0),
        new THREE.Vector3(0.11, -0.36, 0),
        new THREE.Vector3(0.23, -0.36, 0),
        new THREE.Vector3(0.11, -0.76, 0),
        new THREE.Vector3(0.23, -0.76, 0),
      ]),
      rulerMaterial
    );
    steve.parts.armR.shoulder.add(ruler);

    const measureLabel = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: labelTexture('×2.4', 'ARM_R · LENGTH', '#ffd27a'),
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    measureLabel.scale.set(1.18, 0.51, 1);
    scene.add(measureLabel);

    // A scanning ring for the model beat.
    const scanMaterial = new THREE.MeshBasicMaterial({
      color: '#7fe6ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const scanRing = new THREE.Mesh(new THREE.RingGeometry(0.54, 0.585, 64), scanMaterial);
    scanRing.rotation.x = -Math.PI / 2;
    scanRing.visible = false;
    scene.add(scanRing);

    // --- crystal: 森林之心 -----------------------------------------------
    const pedestalRoot = new THREE.Group();
    pedestalRoot.position.set(1.85, 0, -0.45);
    scene.add(pedestalRoot);

    const pedestalMaterial = standard({ color: '#202b38', roughness: 0.4, metalness: 0.55 });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.62, 0.22, 28), pedestalMaterial);
    pedestal.position.y = 0.11;
    pedestalRoot.add(pedestal);
    const pedestalRim = new THREE.Mesh(
      new THREE.TorusGeometry(0.5, 0.018, 8, 64),
      new THREE.MeshBasicMaterial({
        color: '#7fe6ff',
        transparent: true,
        opacity: 0.8,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    pedestalRim.rotation.x = Math.PI / 2;
    pedestalRim.position.y = 0.23;
    pedestalRoot.add(pedestalRim);
    const pedestalGlow = glowSprite('#7fe6ff', 1.7, 0.16);
    pedestalGlow.position.y = 0.35;
    pedestalRoot.add(pedestalGlow);
    const pedestalBeamMaterial = new THREE.MeshBasicMaterial({
      color: '#7fe6ff',
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pedestalBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.38, 0.66, 24, 1, true),
      pedestalBeamMaterial
    );
    pedestalBeam.position.y = 0.56;
    pedestalRoot.add(pedestalBeam);

    const crystalRoot = new THREE.Group();
    crystalRoot.position.set(1.85, 0, -0.45);
    crystalRoot.visible = false;
    scene.add(crystalRoot);

    const crystalCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.5, 0),
      standard({
        color: '#7fe6ff',
        emissive: '#2b8fbe',
        emissiveIntensity: 1.5,
        roughness: 0.18,
        metalness: 0.25,
        transparent: true,
        opacity: 0.92,
        flatShading: true,
      })
    );
    crystalCore.position.y = 1.38;
    crystalCore.scale.set(0.8, 1.34, 0.8);
    crystalRoot.add(crystalCore);

    const crystalWire = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.58, 0),
      new THREE.MeshBasicMaterial({
        color: '#d6f8ff',
        wireframe: true,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      })
    );
    crystalWire.position.y = 1.38;
    crystalWire.scale.set(0.8, 1.34, 0.8);
    crystalRoot.add(crystalWire);

    const crystalGlow = glowSprite('#7fe6ff', 2.6, 0.4);
    crystalGlow.position.y = 1.38;
    crystalRoot.add(crystalGlow);

    const crystalRings: THREE.Mesh[] = [];
    [0.86, 1.04].forEach((radius, index) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.01, 8, 96),
        new THREE.MeshBasicMaterial({
          color: index === 0 ? '#bdf4ff' : '#4d9fff',
          transparent: true,
          opacity: index === 0 ? 0.7 : 0.35,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      ring.position.y = 1.38;
      ring.rotation.x = Math.PI / 2 + (index === 0 ? 0.24 : -0.4);
      crystalRoot.add(ring);
      crystalRings.push(ring);
    });

    const crystalLight = new THREE.PointLight('#7fe6ff', 2.8, 7, 2);
    crystalLight.position.set(0, 1.5, 0.4);
    crystalRoot.add(crystalLight);

    const itemGroup = new THREE.Group();
    itemGroup.position.y = 1.38;
    crystalRoot.add(itemGroup);
    const itemColors = ['#7fe6ff', '#ffd27a', '#6ee06e', '#c18df2'];
    const itemCubes = itemColors.map((color, index) => {
      const cube = new THREE.Mesh(
        new THREE.BoxGeometry(0.13, 0.13, 0.13),
        standard({ color, emissive: color, emissiveIntensity: 1.2, roughness: 0.3 })
      );
      cube.position.set(Math.cos((index / itemColors.length) * TAU) * 0.9, 0, Math.sin((index / itemColors.length) * TAU) * 0.9);
      itemGroup.add(cube);
      return cube;
    });

    const crystalLabel = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: labelTexture('森林之心', 'ITEM · FOREST HEART', '#7fe6ff'),
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    crystalLabel.scale.set(2.1, 0.9, 1);
    crystalLabel.position.y = 2.62;
    crystalRoot.add(crystalLabel);

    camera.position.set(0.15, 2.75, 9.5);
    camera.lookAt(0, 1.3, -0.3);
    camera.fov = 43;
    camera.updateProjectionMatrix();

    const look = new THREE.Vector3();
    const handWorld = new THREE.Vector3();

    return (inner: ThreeContext) => {
      const t = inner.time;

      // ---------------- beats -------------------------------------------
      const emerge = seg(t, 0.5, 1.72);
      const walking = 1 - seg(t, 1.5, 1.76);
      const gesture = seg(t, 2.0, 2.42) * (1 - seg(t, 5.15, 5.46));
      const stretch = seg(t, 5.72, 6.5) * (1 - seg(t, 8.02, 8.5));
      const leftStretch = seg(t, 7.0, 7.62) * (1 - seg(t, 7.98, 8.42));
      const modelMode = seg(t, 5.42, 6.2);
      const crystalAlive = seg(t, 2.18, 2.58);

      const steveX = lerp(-3.25, -1.45, emerge);
      const steveZ = lerp(-0.32, 0.3, emerge);
      const steveYaw = lerp(0.95, 0.12, seg(t, 0.75, 1.8));
      const stride = Math.sin(t * 9.2) * 0.72 * walking;

      const armLength = 1 + 1.08 * stretch + Math.sin(t * 9) * 0.03 * stretch;
      const armRSwing = lerp(
        lerp(stride * 0.8 + 0.1, -1.12 + Math.sin(t * 1.7) * 0.1, gesture),
        -2.24,
        modelMode
      );
      const armRSpread = lerp(lerp(0.06, 0.2, gesture), 0.6, modelMode);
      const leftSwing = lerp(-stride * 0.8, -0.38, modelMode);
      const leftSpread = lerp(0.05, 1.18, leftStretch);
      const leftLength = 1 + 0.75 * leftStretch + Math.sin(t * 8.3) * 0.025 * leftStretch;
      const headTurn = lerp(lerp(0, 0.42, gesture), -0.32, leftStretch > 0.2 ? leftStretch : 0);
      const headLookUp = -0.06 - 0.42 * stretch;

      const steveFace =
        stretch > 0.42 || leftStretch > 0.42
          ? 'shocked'
          : t > 8.42
            ? 'determined'
            : 'neutral';

      steve.update(
        {
          x: steveX,
          y: 0,
          z: steveZ,
          yaw: steveYaw + Math.sin(t * 0.7) * 0.03,
          face: steveFace,
          lean: -0.04 - 0.1 * stretch + Math.sin(t * 1.4) * 0.01,
          headPitch: headLookUp,
          headYaw: headTurn + Math.sin(t * 0.9) * 0.05,
          bob: Math.sin(t * 2.3) * 0.012,
          squash: 1 + 0.03 * stretch,
          widthScale: 1 - 0.04 * stretch,
          armR: {
            swing: armRSwing,
            spread: armRSpread,
            bend: lerp(0.1, -0.32, modelMode),
            length: armLength,
          },
          armL: {
            swing: leftSwing,
            spread: leftSpread,
            bend: 0.08,
            length: leftLength,
          },
          legL: {
            swing: stride + 0.04,
            spread: 0.03,
            bend: Math.max(0, -stride) * 0.35,
          },
          legR: {
            swing: -stride + 0.04,
            spread: 0.03,
            bend: Math.max(0, stride) * 0.35,
          },
        },
        t
      );

      steve.root.updateMatrixWorld(true);
      steveLight.position.set(steveX + 0.4, 2.9, steveZ + 2.0);
      steveLight.intensity = 1.2 + Math.sin(t * 3.1) * 0.08;

      // ---------------- overlay -----------------------------------------
      const overlay = clamp01(stretch * 1.6 + leftStretch);
      const overlayOpacity = overlay * (0.8 + Math.sin(t * 5.4) * 0.12);
      wireMaterial.opacity = overlayOpacity;
      jointMaterial.opacity = overlayOpacity;
      wireObjects.forEach((object) => {
        object.visible = overlay > 0.03;
      });

      rulerMaterial.opacity = stretch * 0.9;
      steve.parts.armR.grip.getWorldPosition(handWorld);
      measureLabel.position.set(handWorld.x + 0.86, handWorld.y - 0.34, handWorld.z + 0.1);
      (measureLabel.material as THREE.SpriteMaterial).opacity = stretch * 0.95;

      scanRing.visible = modelMode > 0.02;
      scanRing.position.set(steveX, 0.12 + ((t * 0.42) % 1) * 2.05, steveZ);
      scanMaterial.opacity = modelMode * 0.5;

      // ---------------- allay -------------------------------------------
      const orbit = seg(t, 2.24, 2.62) * (1 - seg(t, 5.18, 5.5));
      const nearHand = seg(t, 5.7, 6.2);
      const orbitAngle = t * 1.5;
      const baseX = steveX + 0.95 + Math.sin(t * 1.7) * 0.1;
      const baseY = 1.55 + Math.sin(t * 2.4) * 0.14;
      const baseZ = steveZ + 0.5;
      let allayX = lerp(baseX, 1.85 + Math.cos(orbitAngle) * 0.98, orbit);
      let allayY = lerp(baseY, 1.75 + Math.sin(orbitAngle * 1.7) * 0.36, orbit);
      let allayZ = lerp(baseZ, -0.45 + Math.sin(orbitAngle) * 0.98, orbit);
      allayX = lerp(allayX, handWorld.x + 0.5, nearHand * 0.85);
      allayY = lerp(allayY, Math.max(2.3, handWorld.y + 0.55), nearHand * 0.85);
      allayZ = lerp(allayZ, handWorld.z + 0.45, nearHand * 0.85);

      const orbitYaw = -orbitAngle;
      const handYaw = Math.atan2(handWorld.x - allayX, handWorld.z - allayZ);
      const caretakerYaw = Math.atan2(steveX - allayX, steveZ - allayZ);

      allay.update(
        {
          x: allayX,
          y: allayY,
          z: allayZ,
          yaw: lerp(lerp(caretakerYaw, orbitYaw, orbit), handYaw, nearHand * 0.9) + Math.sin(t * 1.1) * 0.12,
          tilt: Math.sin(t * 2.6) * 0.1 - orbit * 0.18,
          pitch: Math.sin(t * 1.8 + 0.4) * 0.05,
          wing: Math.sin(t * 19) * (0.5 + nearHand * 0.25),
          scale: 0.92,
        },
        t
      );

      // ---------------- portal ------------------------------------------
      portalSurfaceMaterial.opacity = 0.66 + Math.sin(t * 2.4) * 0.08;
      portalGlow.scale.setScalar(3.7 + Math.sin(t * 2.0) * 0.25);
      (portalGlow.material as THREE.SpriteMaterial).opacity = 0.6 - emerge * 0.16;
      portalCore.scale.setScalar(1.5 + Math.sin(t * 3.2) * 0.12);
      (portalCore.material as THREE.SpriteMaterial).opacity = 0.34 - emerge * 0.1;
      portalRings.forEach((ring, index) => {
        ring.rotation.z = t * (0.45 + index * 0.22) * (index === 0 ? 1 : -1);
        const material = ring.material as THREE.MeshBasicMaterial;
        material.opacity = (index === 0 ? 0.7 : 0.35) * (1 - emerge * 0.35);
      });
      portalSparks.rotation.z = t * 0.4;
      portalLight.intensity = 3.2 - emerge * 1.0 + Math.sin(t * 2.8) * 0.25;

      // ---------------- crystal -----------------------------------------
      crystalRoot.visible = crystalAlive > 0.01;
      if (crystalRoot.visible) {
        const pop = crystalAlive * (1 + Math.sin(clamp01(crystalAlive) * Math.PI) * 0.16);
        crystalRoot.scale.setScalar(pop);
        crystalCore.rotation.y = t * 0.85;
        crystalCore.position.y = 1.38 + Math.sin(t * 1.6) * 0.05;
        crystalWire.rotation.y = -t * 0.6;
        crystalWire.position.y = crystalCore.position.y;
        crystalWire.rotation.x = Math.sin(t * 0.7) * 0.15;
        crystalGlow.scale.setScalar(2.5 + Math.sin(t * 2.4) * 0.2);
        (crystalGlow.material as THREE.SpriteMaterial).opacity = 0.36 * crystalAlive * (1 - modelMode * 0.35);
        crystalRings.forEach((ring, index) => {
          ring.rotation.z = t * (index === 0 ? 0.5 : -0.36);
          ring.scale.setScalar(1 + Math.sin(t * 1.4 + index) * 0.03);
        });
        itemGroup.rotation.y = t * 0.9;
        itemCubes.forEach((cube, index) => {
          cube.position.y = Math.sin(t * 1.8 + index * 1.7) * 0.14;
          cube.rotation.x = t * 0.9 + index;
          cube.rotation.y = t * 1.2 + index * 0.6;
        });
        crystalLabel.position.y = 2.62 + Math.sin(t * 1.4) * 0.04;
        (crystalLabel.material as THREE.SpriteMaterial).opacity =
          crystalAlive * Math.max(0, 1 - modelMode * 1.05) * 0.95;
        crystalLight.intensity = 2.4 + Math.sin(t * 2.6) * 0.25;
      }

      // ---------------- backdrop idle ------------------------------------
      dust.rotation.y = t * 0.03;
      dust.position.y = 2.7 + Math.sin(t * 0.5) * 0.08;
      beams.forEach((beam, index) => {
        (beam.material as THREE.SpriteMaterial).opacity = 0.12 + Math.sin(t * 0.8 + index * 1.3) * 0.035;
      });
      floatPanels.forEach((panel, index) => {
        panel.mesh.position.y = panel.baseY + Math.sin(t * 0.6 + index * 1.7) * 0.06;
        panel.mesh.rotation.z = Math.sin(t * 0.4 + index) * 0.01;
      });
      rimMaterial.opacity = 0.34 + Math.sin(t * 1.2) * 0.08;
      innerRimMaterial.opacity = 0.15 + Math.sin(t * 0.9 + 1) * 0.04;
      (pedestalGlow.material as THREE.SpriteMaterial).opacity =
        0.12 + crystalAlive * 0.12 + Math.sin(t * 2.2) * 0.025;
      pedestalBeamMaterial.opacity = 0.06 + crystalAlive * 0.14;

      // ---------------- camera -------------------------------------------
      const contentPush = seg(t, 1.9, 3.4);
      const closePush = seg(t, 5.24, 6.5);
      const camZ = lerp(lerp(7.55, 8.9, contentPush), 7.18, closePush) + Math.sin(t * 0.32) * 0.06;
      const camX = lerp(0.15, -0.62, closePush) + Math.sin(t * 0.36) * 0.1;
      const camY = lerp(2.78, 2.52, closePush) + Math.sin(t * 0.42) * 0.035;
      camera.position.set(camX, camY, camZ);
      look.set(lerp(0.12, -0.98, closePush), lerp(1.3, 1.48, closePush), -0.26);
      camera.lookAt(look);
      camera.rotation.z = Math.sin(t * 0.3) * 0.009;
      camera.fov = 43 - closePush * 1.4;
      camera.updateProjectionMatrix();
    };
  }, []);

  const panel: WorkbenchPanel = time < 2.28 ? 'overview' : time < 5.46 ? 'content' : 'model';

  const logs: LogLine[] =
    panel === 'overview'
      ? [
          { tag: 'MCP', text: '工作区已连接 · forest_cabin' },
          { tag: '会话', text: 'sandbox #f3a9 已隔离' },
          { tag: '内容', text: '12 个资源已载入' },
          { tag: '观察者', text: '等待任务', tone: 'observer' },
        ]
      : panel === 'content'
        ? [
            { tag: 'MCP', text: 'content.create_item forest_heart' },
            { tag: '贴图', text: 'texture.generate 32×32 · 6 变体' },
            { tag: '模型', text: 'entity.joints 6 · 全部闭合' },
            { tag: '观察者', text: '资源注册 PASS', tone: 'observer' },
          ]
        : [
            { tag: '模型', text: 'joint.arm_r.length ×2.4' },
            { tag: '贴图', text: 'uv.remap 32×32 · 无拉伸' },
            { tag: '构建', text: 'preview.sync 60fps', tone: 'build' },
            { tag: '观察者', text: 'AI 控制已启用', tone: 'observer' },
          ];

  const stretchValue = 1 + 1.1 * seg(time, 5.72, 6.5) * (1 - seg(time, 8.02, 8.5));

  const caption =
    time < 2.3
      ? '从游戏里，挖进工作台'
      : time < 5.5
        ? '所有内容，实时预览'
        : '关节、纹理、尺寸，想改就改';
  const captionOpacity =
    time < 2.3
      ? Math.min(seg(time, 0.72, 1.0), 1 - seg(time, 2.0, 2.28))
      : time < 5.5
        ? Math.min(seg(time, 2.5, 2.85), 1 - seg(time, 5.15, 5.42))
        : Math.min(seg(time, 5.75, 6.1), 1 - seg(time, 8.2, 8.55));

  // Deterministic cursor path: click 内容, then 模型, then admire the arm.
  let cursor: { x: number; y: number; clickAge: number } | null = null;
  if (time >= 1.5) {
    let x = CURSOR_POINTS.content.x;
    let y = CURSOR_POINTS.content.y;
    if (time < 2.1) {
      const move = seg(time, 1.5, 2.1);
      x = lerp(CURSOR_POINTS.start.x, CURSOR_POINTS.content.x, move);
      y = lerp(CURSOR_POINTS.start.y, CURSOR_POINTS.content.y, move) - Math.sin(Math.PI * move) * 42;
    } else if (time < 4.92) {
      x = CURSOR_POINTS.content.x + Math.sin(time * 1.8) * 3;
      y = CURSOR_POINTS.content.y + Math.cos(time * 1.5) * 2;
    } else if (time < 5.36) {
      const move = seg(time, 4.92, 5.36);
      x = lerp(CURSOR_POINTS.content.x, CURSOR_POINTS.model.x, move);
      y = lerp(CURSOR_POINTS.content.y, CURSOR_POINTS.model.y, move) - Math.sin(Math.PI * move) * 30;
    } else if (time < 6.18) {
      x = CURSOR_POINTS.model.x + Math.sin(time * 1.6) * 3;
      y = CURSOR_POINTS.model.y + Math.cos(time * 1.3) * 2;
    } else if (time < 6.94) {
      const move = seg(time, 6.18, 6.94);
      x = lerp(CURSOR_POINTS.model.x, CURSOR_POINTS.inspect.x, move);
      y = lerp(CURSOR_POINTS.model.y, CURSOR_POINTS.inspect.y, move) - Math.sin(Math.PI * move) * 60;
    } else {
      x = CURSOR_POINTS.inspect.x + Math.sin(time * 1.4) * 4;
      y = CURSOR_POINTS.inspect.y + Math.cos(time * 1.1) * 5;
    }
    const clickAge1 = time >= 2.28 ? (time - 2.28) / 0.44 : 99;
    const clickAge2 = time >= 5.46 ? (time - 5.46) / 0.44 : 99;
    cursor = { x, y, clickAge: Math.min(clickAge1, clickAge2) };
  }

  const flash = Math.max(0, 1 - seg(time, 0, 0.7));
  const clickFlash = (start: number) => (time < start ? 0 : 1 - clamp01((time - start) / 0.45));
  const accentFlash = Math.max(clickFlash(2.28), clickFlash(5.46));

  const agentText =
    panel === 'overview' ? '悦灵正在观察' : panel === 'content' ? '悦灵：物品已生成' : '悦灵：关节已选中';

  return (
    <AbsoluteFill style={{ background: '#05080d' }}>
      <WorkbenchUI
        time={time}
        panel={panel}
        stage={<ThreeCanvas build={build} cameraFov={43} clearColor="#05080d" />}
        caption={caption}
        captionOpacity={captionOpacity}
        logs={logs}
        buildProgress={0.16 + 0.1 * seg(time, 2.3, 2.8) + 0.12 * seg(time, 5.5, 6.0)}
        cursor={cursor}
        stretch={stretchValue}
        flash={flash}
        accentFlash={accentFlash}
        agentText={agentText}
      />
    </AbsoluteFill>
  );
};
