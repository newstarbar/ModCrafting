import React, { useCallback } from 'react';
import * as THREE from 'three';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import { ThreeCanvas, addLights, glowSprite, type ThreeContext } from '../lib/three';
import { createSteveRig } from '../lib/steve';
import { createAllayRig } from '../lib/allay';
import { hologramGridTexture, panelTexture } from '../lib/textures';
import { clamp01, easeOutBack, easeOutCubic, lerp, seg } from '../lib/math';
import { labelTexture, repeatTexture, stageFloorTexture } from '../lib/stage';
import { ModelHUD } from '../ui/ModelHUD';

const TAU = Math.PI * 2;

const standard = (options: THREE.MeshStandardMaterialParameters) =>
  new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.04, ...options });

const legLengthAt = (t: number) => {
  const down = easeOutCubic(seg(t, 5.8, 6.15));
  let value = lerp(1, 0.2, down);
  const up = seg(t, 8.12, 8.5);
  if (up > 0) value = lerp(value, 1, easeOutBack(up));
  return value;
};

const armLengthAt = (t: number) => 1 + 3 * seg(t, 2.55, 3.15) * (1 - seg(t, 4.35, 4.75));

const cookieTexture = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);
  const gradient = ctx.createRadialGradient(108, 100, 12, 128, 128, 100);
  gradient.addColorStop(0, '#e2b06f');
  gradient.addColorStop(1, '#b97a3e');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(128, 128, 92, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#8a5426';
  ctx.lineWidth = 7;
  ctx.stroke();
  const chips: Array<[number, number, number]> = [
    [92, 96, 13],
    [150, 84, 11],
    [170, 138, 14],
    [112, 156, 12],
    [138, 116, 9],
    [84, 138, 8],
  ];
  chips.forEach(([x, y, r]) => {
    ctx.fillStyle = '#4a2c14';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 225, 180, 0.18)';
    ctx.beginPath();
    ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.4, 0, TAU);
    ctx.fill();
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

const consoleTexture = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#0b1118';
  ctx.fillRect(0, 0, 768, 512);
  ctx.strokeStyle = '#2a3a4d';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, 756, 500);
  ctx.fillStyle = 'rgba(127, 230, 255, 0.12)';
  ctx.fillRect(6, 6, 756, 58);
  ctx.fillStyle = '#e6f4ff';
  ctx.font = '600 34px "Cascadia Code", Consolas, monospace';
  ctx.fillText('MODEL.PATCH', 34, 48);
  ctx.fillStyle = 'rgba(110, 224, 110, 0.85)';
  ctx.beginPath();
  ctx.arc(690, 36, 6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(150, 200, 170, 0.8)';
  ctx.font = '500 16px "Cascadia Code", Consolas, monospace';
  ctx.fillText('LIVE', 702, 42);

  const rows: Array<[string, number, string, string, string]> = [
    ['ARM_R · LENGTH', 142, '#ffd27a', '1.0', '4.0'],
    ['LEG · LENGTH', 322, '#7fe6ff', '0.2', '1.0'],
  ];
  rows.forEach(([label, y, accent, min, max]) => {
    ctx.fillStyle = accent;
    ctx.font = '600 38px "Cascadia Code", Consolas, monospace';
    ctx.fillText(label, 36, y);

    ctx.fillStyle = '#16202c';
    ctx.fillRect(96, y + 42, 576, 16);
    ctx.strokeStyle = '#2f4a63';
    ctx.lineWidth = 2;
    ctx.strokeRect(96, y + 42, 576, 16);
    for (let index = 0; index <= 4; index += 1) {
      const x = 96 + (576 / 4) * index;
      ctx.fillStyle = index === 0 || index === 4 ? accent : 'rgba(140, 160, 184, 0.45)';
      ctx.fillRect(x - 1, y + 66, 2, index === 0 || index === 4 ? 12 : 6);
    }
    ctx.fillStyle = 'rgba(170, 190, 210, 0.75)';
    ctx.font = '500 18px "Cascadia Code", Consolas, monospace';
    ctx.fillText(min, 96, y + 100);
    ctx.fillText(max, 636, y + 100);
  });

  ctx.fillStyle = 'rgba(140, 160, 184, 0.6)';
  ctx.font = '500 15px "Cascadia Code", Consolas, monospace';
  ctx.fillText('JOINTS 24 · TEXTURE 64 · WALK 80%', 36, 478);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

const foodCardTexture = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(10, 14, 20, 0.94)';
  ctx.fillRect(0, 0, 512, 640);
  ctx.strokeStyle = 'rgba(255, 207, 92, 0.5)';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 624);
  ctx.fillStyle = 'rgba(255, 207, 92, 0.16)';
  ctx.fillRect(8, 8, 496, 78);
  ctx.fillStyle = '#ffd27a';
  ctx.font = '600 40px "Microsoft YaHei", sans-serif';
  ctx.fillText('食物', 40, 62);
  ctx.fillStyle = 'rgba(255, 210, 122, 0.55)';
  ctx.font = '500 22px "Cascadia Code", Consolas, monospace';
  ctx.fillText('ITEM · COOKIE', 250, 58);

  ctx.strokeStyle = 'rgba(255, 210, 122, 0.28)';
  ctx.beginPath();
  ctx.arc(256, 300, 118, 0, TAU);
  ctx.stroke();

  const gradient = ctx.createRadialGradient(230, 275, 10, 256, 300, 104);
  gradient.addColorStop(0, '#e2b06f');
  gradient.addColorStop(1, '#b97a3e');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(256, 300, 96, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#8a5426';
  ctx.lineWidth = 7;
  ctx.stroke();
  const chips: Array<[number, number, number]> = [
    [220, 270, 14],
    [284, 258, 12],
    [302, 320, 15],
    [238, 340, 13],
    [264, 288, 9],
  ];
  chips.forEach(([x, y, r]) => {
    ctx.fillStyle = '#4a2c14';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  });

  ctx.fillStyle = '#dce9f7';
  ctx.font = '500 26px "Microsoft YaHei", sans-serif';
  ctx.fillText('饥饿值 +2 · 饱和度 +1.2', 96, 470);
  ctx.fillStyle = 'rgba(255, 210, 122, 0.6)';
  ctx.font = '500 18px "Cascadia Code", Consolas, monospace';
  ctx.fillText('eaten: 1 · restores: 2.0', 96, 512);
  ctx.fillStyle = 'rgba(255, 210, 122, 0.3)';
  ctx.fillRect(96, 540, 320, 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.fillRect(24, 576, 464, 32);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

const makeCookie = (texture: THREE.Texture) => {
  const group = new THREE.Group();
  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.17, 0.055, 24),
    standard({ map: texture, roughness: 0.92 })
  );
  disc.rotation.x = Math.PI / 2;
  group.add(disc);
  const chipGeometry = new THREE.BoxGeometry(0.026, 0.026, 0.02);
  const chipMaterial = standard({ color: '#3b2210', roughness: 0.95 });
  const chips: Array<[number, number, number]> = [
    [-0.06, 0.05, 0.03],
    [0.07, 0.04, 0.03],
    [0.02, -0.07, 0.03],
    [-0.07, -0.04, 0.03],
    [0.09, -0.02, 0.03],
  ];
  chips.forEach(([x, y, z]) => {
    const chip = new THREE.Mesh(chipGeometry, chipMaterial);
    chip.position.set(x, y, z);
    group.add(chip);
  });
  return group;
};

export const ModelScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const build = useCallback((ctx: ThreeContext) => {
    const { scene, camera } = ctx;
    scene.background = new THREE.Color('#05080d');
    scene.fog = new THREE.FogExp2('#05080d', 0.032);

    addLights(scene, {
      hemisphere: ['#b8e0ff', '#0c1018', 0.78],
      ambient: ['#e8f4ff', 0.34],
    });
    const keyLight = new THREE.DirectionalLight('#fff1dc', 2.2);
    keyLight.position.set(3.6, 7.4, 7.2);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight('#4d9fff', 1.6);
    rimLight.position.set(-3.2, 4.2, -6.4);
    scene.add(rimLight);
    const warmRim = new THREE.DirectionalLight('#ffbe80', 0.8);
    warmRim.position.set(6, 3, -3.5);
    scene.add(warmRim);

    // ---------------- stage ----------------------------------------------
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(11.6, 11.6),
      new THREE.MeshBasicMaterial({
        map: stageFloorTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.96,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.004;
    scene.add(floor);

    const gridFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(13, 13),
      new THREE.MeshBasicMaterial({
        map: repeatTexture(hologramGridTexture(), 16, 16),
        transparent: true,
        opacity: 0.09,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    gridFloor.rotation.x = -Math.PI / 2;
    gridFloor.position.y = 0.012;
    scene.add(gridFloor);

    const ringMaterial = new THREE.MeshBasicMaterial({
      color: '#4d9fff',
      transparent: true,
      opacity: 0.4,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const stageRing = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.36, 128), ringMaterial);
    stageRing.rotation.x = -Math.PI / 2;
    stageRing.position.y = 0.02;
    scene.add(stageRing);

    const outerRingMaterial = new THREE.MeshBasicMaterial({
      color: '#7fe6ff',
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const outerRing = new THREE.Mesh(new THREE.RingGeometry(3.6, 3.64, 128), outerRingMaterial);
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.02;
    scene.add(outerRing);

    const arc = new THREE.Mesh(new THREE.RingGeometry(3.05, 3.12, 96, 1, 0.2, 1.15), ringMaterial);
    arc.rotation.x = -Math.PI / 2;
    arc.position.y = 0.022;
    scene.add(arc);
    const arc2 = new THREE.Mesh(new THREE.RingGeometry(3.05, 3.12, 96, 1, 2.4, 0.8), ringMaterial);
    arc2.rotation.x = -Math.PI / 2;
    arc2.position.y = 0.022;
    scene.add(arc2);

    const gridBackdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 19),
      new THREE.MeshBasicMaterial({
        map: repeatTexture(hologramGridTexture(), 15, 8),
        transparent: true,
        opacity: 0.075,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    gridBackdrop.position.set(0, 4.4, -6.4);
    scene.add(gridBackdrop);
    const backdropGlow = glowSprite('#2c6fa8', 13, 0.16);
    backdropGlow.position.set(0.4, 2.7, -5.6);
    scene.add(backdropGlow);

    const floatPanelSpecs: Array<[string, string, string, number, number, number, number]> = [
      ['texture', '贴图', '#7fe6ff', -4.9, 2.4, -3.6, 0.26],
      ['model', '模型', '#8fe4ff', 4.95, 3.2, -4.0, -0.24],
      ['recipe', '配方', '#ffcf5c', 4.3, 1.3, -4.6, -0.18],
    ];
    const floatPanels = floatPanelSpecs.map(([key, title, accent, x, y, z, rotation]) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1.35, 2.02),
        new THREE.MeshBasicMaterial({
          map: panelTexture(key, title, accent),
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      mesh.position.set(x, y, z);
      mesh.rotation.y = rotation;
      scene.add(mesh);
      return { mesh, baseY: y };
    });

    const beams = [
      [-3.1, 3.6, -5.2, 0.4],
      [0.4, 3.8, -5.5, 0.45],
      [3.3, 3.5, -5.0, 0.32],
    ].map(([x, y, z, width]) => {
      const beam = glowSprite('#4d9fff', 1, 0.13);
      beam.position.set(x, y, z);
      beam.scale.set(width, 6.6, 1);
      scene.add(beam);
      return beam;
    });

    // ---------------- measurement props ----------------------------------
    const tickMaterial = new THREE.LineBasicMaterial({
      color: '#4d9fff',
      transparent: true,
      opacity: 0.5,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const tickPoints: THREE.Vector3[] = [];
    for (let index = -14; index <= 16; index += 1) {
      const x = index * 0.25;
      const long = index % 4 === 0;
      tickPoints.push(new THREE.Vector3(x, 0.03, 1.5));
      tickPoints.push(new THREE.Vector3(x, 0.03, 1.5 + (long ? 0.18 : 0.09)));
    }
    for (let index = 0; index <= 12; index += 1) {
      const y = index * 0.25;
      const long = index % 4 === 0;
      tickPoints.push(new THREE.Vector3(-2.55, y, 0.6));
      tickPoints.push(new THREE.Vector3(-2.55 - (long ? 0.18 : 0.09), y, 0.6));
    }
    const ticks = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(tickPoints), tickMaterial);
    scene.add(ticks);

    // ---------------- model bounds & skeleton ----------------------------
    const boundsMaterial = new THREE.LineBasicMaterial({
      color: '#7fe6ff',
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const bounds = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(2.4, 2.6, 1.5)),
      boundsMaterial
    );
    bounds.position.y = 1.3;
    scene.add(bounds);

    const boneMaterial = new THREE.LineBasicMaterial({
      color: '#8fe4ff',
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    const bonePairs: Array<[string, string]> = [
      ['neck', 'shoulderL'],
      ['neck', 'shoulderR'],
      ['neck', 'spine'],
      ['spine', 'hipL'],
      ['spine', 'hipR'],
      ['shoulderL', 'elbowL'],
      ['elbowL', 'gripL'],
      ['shoulderR', 'elbowR'],
      ['elbowR', 'gripR'],
      ['hipL', 'kneeL'],
      ['hipR', 'kneeR'],
    ];
    const bonePositions = new Float32Array(bonePairs.length * 6);
    const boneGeometry = new THREE.BufferGeometry();
    boneGeometry.setAttribute('position', new THREE.BufferAttribute(bonePositions, 3));
    const bones = new THREE.LineSegments(boneGeometry, boneMaterial);
    bones.frustumCulled = false;
    bones.renderOrder = 8;
    scene.add(bones);

    const jointMaterial = new THREE.MeshBasicMaterial({
      color: '#d6f8ff',
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    const joints = new Map<string, THREE.Mesh>();
    const jointKeys = [
      'neck',
      'spine',
      'shoulderL',
      'shoulderR',
      'elbowL',
      'elbowR',
      'gripL',
      'gripR',
      'hipL',
      'hipR',
      'kneeL',
      'kneeR',
    ];
    jointKeys.forEach((key) => {
      const marker = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), jointMaterial);
      marker.renderOrder = 9;
      scene.add(marker);
      joints.set(key, marker);
    });

    // Ambers highlight boxes on the active parts.
    const highlightMaterial = new THREE.LineBasicMaterial({
      color: '#ffd27a',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });

    // ---------------- food card ------------------------------------------
    const foodGroup = new THREE.Group();
    // Kept behind and to the right of the stretched arm so the hand never
    // punches through the card.
    foodGroup.position.set(5.3, 1.48, -1.7);
    foodGroup.rotation.y = -0.32;
    scene.add(foodGroup);
    const foodCardMaterial = new THREE.MeshBasicMaterial({
      map: foodCardTexture(),
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const foodCard = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 1.48), foodCardMaterial);
    foodGroup.add(foodCard);
    const foodGlow = glowSprite('#ffd27a', 1.9, 0.22);
    foodGlow.position.set(0, 0, -0.04);
    foodGroup.add(foodGlow);

    const cookieTextureMap = cookieTexture();
    const floatCookie = makeCookie(cookieTextureMap);
    floatCookie.position.set(3.6, 1.9, -0.35);
    scene.add(floatCookie);
    const cookieHalo = glowSprite('#ffd27a', 1.0, 0.4);
    cookieHalo.position.copy(floatCookie.position);
    scene.add(cookieHalo);

    const carryCookie = makeCookie(cookieTextureMap);
    carryCookie.visible = false;
    const carryGlow = glowSprite('#ffd27a', 0.62, 0.32);
    carryGlow.position.set(0, 0, -0.05);
    carryCookie.add(carryGlow);
    scene.add(carryCookie);

    // ---------------- in-world parameter console -------------------------
    const consoleGroup = new THREE.Group();
    consoleGroup.position.set(-2.7, 1.05, 1.05);
    consoleGroup.rotation.y = 0.45;
    scene.add(consoleGroup);
    const consoleBack = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 1.42, 0.07),
      standard({ color: '#0a0f16', roughness: 0.5, metalness: 0.3 })
    );
    consoleGroup.add(consoleBack);
    const consoleFace = new THREE.Mesh(
      new THREE.PlaneGeometry(2.0, 1.33),
      new THREE.MeshBasicMaterial({ map: consoleTexture(), transparent: true, opacity: 0.97 })
    );
    consoleFace.position.z = 0.04;
    consoleGroup.add(consoleFace);
    const consoleEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(2.1, 1.42, 0.07)),
      new THREE.LineBasicMaterial({
        color: '#3b5b78',
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    consoleGroup.add(consoleEdge);
    const consoleGlow = glowSprite('#4d9fff', 2.6, 0.14);
    consoleGlow.position.set(0, 0, -0.12);
    consoleGroup.add(consoleGlow);

    const makeKnob = (color: string, y: number) => {
      const knob = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.095, 0.07),
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 1.5,
          roughness: 0.3,
          metalness: 0.2,
        })
      );
      knob.position.set(0, y, 0.085);
      consoleGroup.add(knob);
      const halo = glowSprite(color, 0.42, 0.55);
      halo.position.set(0, y, 0.11);
      consoleGroup.add(halo);
      return { knob, halo };
    };
    const armKnob = makeKnob('#ffd27a', 0.172);
    const legKnob = makeKnob('#7fe6ff', -0.296);

    const crumbMaterial = standard({ color: '#c8925c', roughness: 0.95 });
    const crumbs = Array.from({ length: 12 }, (_, index) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.035), crumbMaterial);
      mesh.visible = false;
      scene.add(mesh);
      const angle = index * 2.3;
      return {
        mesh,
        start: 4.98 + (index % 3) * 0.2,
        vx: Math.cos(angle) * (0.25 + (index % 4) * 0.06),
        vy: 0.6 + (index % 5) * 0.08,
        vz: 0.3 + Math.sin(angle) * 0.16,
      };
    });

    // ---------------- characters -----------------------------------------
    const steve = createSteveRig();
    scene.add(steve.root);
    scene.add(steve.shadow);
    steve.pickaxe.visible = false;
    const allay = createAllayRig();
    scene.add(allay.root);
    scene.add(allay.trail);
    allay.shadow.visible = false;

    const steveLight = new THREE.PointLight('#ffe6c4', 1.3, 6, 2);
    scene.add(steveLight);

    const jointHighlightArm = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(0.32, 0.78, 0.32)),
      highlightMaterial
    );
    jointHighlightArm.position.y = -0.38;
    steve.parts.armR.shoulder.add(jointHighlightArm);

    const legHighlights = [steve.parts.legL.hip, steve.parts.legR.hip].map((hip) => {
      const box = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(0.3, 0.8, 0.3)),
        highlightMaterial
      );
      box.position.y = -0.39;
      hip.add(box);
      return box;
    });

    // labels
    const armLabel = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: labelTexture('×4.0', 'ARM_R · LENGTH', '#ffd27a'),
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    armLabel.scale.set(1.22, 0.52, 1);
    scene.add(armLabel);

    const legLabel = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: labelTexture('×0.2', 'LEG · LENGTH', '#7fe6ff'),
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    legLabel.scale.set(1.35, 0.58, 1);
    scene.add(legLabel);

    const tetherGeometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const tetherMaterial = new THREE.LineBasicMaterial({
      color: '#a8ecff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    });
    const tether = new THREE.Line(tetherGeometry, tetherMaterial);
    tether.frustumCulled = false;
    tether.renderOrder = 7;
    scene.add(tether);
    const knobWorld = new THREE.Vector3();

    const look = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const jointWorld = new Map<string, THREE.Vector3>();

    camera.position.set(0.9, 2.75, 10.4);
    camera.lookAt(0.1, 1.5, 0);
    camera.fov = 43;
    camera.updateProjectionMatrix();

    // parented joint anchors
    const neckAnchor = new THREE.Object3D();
    neckAnchor.position.set(0, 0.74, 0);
    steve.parts.torso.add(neckAnchor);
    const spineAnchor = new THREE.Object3D();
    spineAnchor.position.set(0, 0.36, 0);
    steve.parts.torso.add(spineAnchor);

    return (inner: ThreeContext) => {
      const t = inner.time;

      // ---------------- beats -------------------------------------------
      const walkIn = seg(t, 0.55, 1.9);
      const walking = 1 - seg(t, 1.55, 1.92);
      const notice = seg(t, 2.2, 2.5);
      const stretchOut = easeOutBack(clamp01((t - 3.12) / 0.42));
      const stretchBack = easeOutBack(clamp01((t - 4.55) / 0.42));
      const armStretch = (t < 3.12 ? 0 : stretchOut) * (1 - (t < 4.55 ? 0 : stretchBack));
      const armLen = 1 + 3.1 * armStretch;
      const legLen = legLengthAt(t);
      const legActive = 1 - seg(legLen, 0.999, 1);
      const waddle = seg(t, 6.1, 6.45) * (1 - seg(t, 7.9, 8.15));
      const hero = seg(t, 8.55, 9.0);
      const chew = seg(t, 4.35, 4.55) * (1 - seg(t, 5.55, 5.75));
      const shocked = seg(t, 3.05, 3.25) * (1 - seg(t, 4.4, 4.7));
      const worried = seg(t, 5.75, 6.0) * (1 - seg(t, 8.0, 8.3));

      const stride = Math.sin(t * 9.4) * 0.7 * walking;
      const steveX = lerp(-2.9, 0, walkIn) + Math.sin((t - 6.1) * 5.4) * 0.5 * waddle;
      const steveYaw = lerp(-0.32, 0, walkIn) + Math.sin(t * 5.4) * 0.28 * waddle;
      const hop = Math.abs(Math.sin((t - 6.1) * 7.2)) * 0.05 * waddle;
      const heroHop = Math.sin(Math.PI * seg(t, 8.55, 9.35)) * 0.1;
      const legRootY = 0.8 * (legLen - 1) + hop + heroHop;

      const headTurn = notice * 0.42 - seg(t, 3.0, 3.2) * 0.1;
      const headPitch =
        -0.08 +
        shocked * -0.3 +
        Math.sin(t * 18) * 0.09 * (t > 5.0 && t < 5.6 ? 1 : 0) +
        waddle * 0.12 -
        hero * 0.16;
      const face = shocked > 0.4
        ? 'shocked'
        : worried > 0.4
          ? 'worried'
          : chew > 0.3 || hero > 0.3
            ? 'neutral'
            : walkIn < 0.98
              ? 'determined'
              : 'neutral';

      const armBaseSwing = -0.12 + stride * 0.5;
      const armStretchApproach = seg(t, 3.05, 3.2) * (1 - seg(t, 4.62, 4.9));
      const armRSwing = lerp(lerp(armBaseSwing, 0.08, armStretchApproach), -2.5, hero);
      const armRSpread = lerp(lerp(0.08 + Math.sin(t * 2.4) * 0.04, 1.7, armStretchApproach), 0.18, hero);
      const armR = {
        swing: armRSwing,
        spread: armRSpread,
        bend: lerp(0.08, -0.12, hero) + armStretch * 0.35,
        length: armLen,
      };
      const allayNear = seg(t, 6.0, 6.4);
      const flail = Math.sin(t * 11) * 0.5 * waddle;
      const armL = {
        swing: lerp(lerp(-0.1 - stride * 0.5, -0.55, hero), flail, allayNear),
        spread: lerp(lerp(-0.08, -0.55, hero), -0.9, allayNear),
        bend: lerp(-0.05, -1.15, hero),
        length: 1,
      };

      const legSwing = Math.sin(t * 10.5) * 0.55 * waddle + stride * 0.7 * walking;
      steve.update(
        {
          x: steveX,
          y: legRootY,
          z: 0,
          yaw: steveYaw,
          face,
          squash: 1 - legActive * 0.04 + (waddle > 0.2 ? Math.sin(t * 10) * 0.015 : 0),
          widthScale: 1 + legActive * 0.06,
          bob: Math.sin(t * 2.1) * 0.012 + (chew > 0.3 ? Math.sin(t * 15) * 0.008 : 0),
          lean: 0.02 + waddle * 0.14,
          headPitch,
          headYaw: headTurn - waddle * 0.15 + armStretch * -0.16,
          armL,
          armR,
          legL: { swing: legSwing, spread: 0.05 + waddle * 0.18, bend: waddle * 0.3, length: legLen },
          legR: { swing: -legSwing, spread: -0.05 - waddle * 0.18, bend: waddle * 0.3, length: legLen },
        },
        t
      );
      steveLight.position.set(steveX + 0.6, 2.6 + legRootY, 4.6);
      steveLight.intensity = 1.2 + Math.sin(t * 2.2) * 0.1;

      // ---------------- allay --------------------------------------------
      const armPctNow = clamp01((armLengthAt(t) - 1) / 3);
      const legPctNow = clamp01((legLen - 0.2) / 0.8);
      const consoleAngle = 0.45;
      const armKnobLocal = lerp(-0.75, 0.75, armPctNow);
      const legKnobLocal = lerp(-0.75, 0.75, legPctNow);
      armKnob.knob.position.x = armKnobLocal;
      armKnob.halo.position.x = armKnobLocal;
      legKnob.knob.position.x = legKnobLocal;
      legKnob.halo.position.x = legKnobLocal;
      (armKnob.halo.material as THREE.SpriteMaterial).opacity = 0.4 + Math.sin(t * 5) * 0.08;
      (legKnob.halo.material as THREE.SpriteMaterial).opacity = 0.4 + Math.sin(t * 5 + 1.4) * 0.08;

      const consoleOut = 1 - seg(t, 8.12, 8.55);
      consoleGroup.scale.setScalar(Math.max(0.001, easeOutBack(consoleOut)));

      let allayX = lerp(-2.55, -2.15, seg(t, 0.6, 2.0));
      let allayY = lerp(1.25, 1.85, seg(t, 0.6, 2.0));
      let allayZ = lerp(0.5, 1.55, seg(t, 0.6, 2.0));
      const pushArm = seg(t, 2.3, 2.6) * (1 - seg(t, 3.2, 3.55));
      const armAllayX = -3.92 + armPctNow * 0.16;
      const armAllayZ = 1.55;
      allayX = lerp(allayX, armAllayX, pushArm);
      allayY = lerp(allayY, 1.24, pushArm);
      allayZ = lerp(allayZ, armAllayZ, pushArm);
      const retreat = seg(t, 3.2, 3.68) * (1 - seg(t, 4.1, 4.5));
      allayX = lerp(allayX, 1.15, retreat);
      allayY = lerp(allayY, 2.05, retreat);
      allayZ = lerp(allayZ, 0.9, retreat);
      const laugh = seg(t, 4.3, 4.6) * (1 - seg(t, 5.35, 5.65));
      allayX = lerp(allayX, 0.95, laugh);
      allayY = lerp(allayY, 1.8, laugh);
      allayZ = lerp(allayZ, 0.95, laugh);
      const pushLeg = seg(t, 5.42, 5.7) * (1 - seg(t, 6.25, 6.6));
      const legAllayX = -1.46 - (1 - legPctNow) * 0.16;
      const legAllayZ = 1.55;
      allayX = lerp(allayX, legAllayX, pushLeg);
      allayY = lerp(allayY, 0.78, pushLeg);
      allayZ = lerp(allayZ, legAllayZ, pushLeg);
      if (waddle > 0.02) {
        const orbit = t * 2.35;
        allayX = lerp(allayX, 0.25 + Math.cos(orbit) * 1.25, waddle);
        allayY = lerp(allayY, 1.15 + Math.sin(t * 4.5) * 0.25, waddle);
        allayZ = lerp(allayZ, 0.2 + Math.sin(orbit) * 1.05, waddle);
      }
      const finale = seg(t, 8.3, 8.75);
      allayX = lerp(allayX, 0.95, finale);
      allayY = lerp(allayY, 1.95 + Math.sin(t * 3) * 0.08, finale);
      allayZ = lerp(allayZ, 0.55, finale);

      const activeKnob = pushArm >= pushLeg ? armKnob.knob : legKnob.knob;
      const pushingNow = Math.max(pushArm, pushLeg);
      if (pushingNow > 0.02) {
        activeKnob.getWorldPosition(knobWorld);
        const tetherPositions = tetherGeometry.attributes.position;
        tetherPositions.setXYZ(0, allayX + 0.2, allayY + 0.26, allayZ - 0.02);
        tetherPositions.setXYZ(1, knobWorld.x, knobWorld.y, knobWorld.z + 0.08);
        tetherPositions.needsUpdate = true;
        tetherMaterial.opacity = 0.5 * pushingNow;
      } else {
        tetherMaterial.opacity = 0;
      }

      const pushing = Math.max(pushArm, pushLeg);
      const allayMoving =
        Math.abs(allayX - steveX) > 0.4 || waddle > 0.3 || pushing > 0.3;
      allay.update(
        {
          x: allayX,
          y: allayY,
          z: allayZ,
          yaw: pushArm > 0.3 ? 1.35 : pushLeg > 0.3 ? -1.35 : Math.sin(t * 1.3) * 0.5,
          tilt: Math.sin(t * 2.6) * 0.12 + (laugh > 0.3 ? 0.25 : 0) + pushing * 0.18,
          pitch: Math.sin(t * 1.6 + 0.8) * 0.05,
          wing: Math.sin(t * (allayMoving ? 24 : 14)) * 0.55,
          scale: pushing > 0.3 ? 1.05 : 0.95,
        },
        t
      );

      // ---------------- skeleton & bounds --------------------------------
      const setJoint = (key: string, object: THREE.Object3D) => {
        object.getWorldPosition(tmp);
        let store = jointWorld.get(key);
        if (!store) {
          store = new THREE.Vector3();
          jointWorld.set(key, store);
        }
        store.copy(tmp);
        joints.get(key)?.position.copy(tmp);
      };
      setJoint('neck', neckAnchor);
      setJoint('spine', spineAnchor);
      setJoint('shoulderL', steve.parts.armL.shoulder);
      setJoint('shoulderR', steve.parts.armR.shoulder);
      setJoint('elbowL', steve.parts.armL.elbow);
      setJoint('elbowR', steve.parts.armR.elbow);
      setJoint('gripL', steve.parts.armL.grip);
      setJoint('gripR', steve.parts.armR.grip);
      setJoint('hipL', steve.parts.legL.hip);
      setJoint('hipR', steve.parts.legR.hip);
      setJoint('kneeL', steve.parts.legL.knee);
      setJoint('kneeR', steve.parts.legR.knee);

      bonePairs.forEach(([a, b], index) => {
        const pa = jointWorld.get(a)!;
        const pb = jointWorld.get(b)!;
        const offset = index * 6;
        bonePositions[offset] = pa.x;
        bonePositions[offset + 1] = pa.y;
        bonePositions[offset + 2] = pa.z;
        bonePositions[offset + 3] = pb.x;
        bonePositions[offset + 4] = pb.y;
        bonePositions[offset + 5] = pb.z;
      });
      boneGeometry.attributes.position.needsUpdate = true;

      const rigFade = 1 - seg(t, 8.35, 8.75);
      boneMaterial.opacity = (0.35 + 0.3 * (seg(t, 1.1, 1.7) * (1 - seg(t, 9.5, 9.8)))) * rigFade;
      jointMaterial.opacity = (0.8 + 0.1 * Math.sin(t * 3.1)) * rigFade;

      const boundsExtra = armStretch * 2.6;
      const boundsHeight = 2.6 - 0.9 * legActive;
      bounds.scale.set((2.4 + boundsExtra) / 2.4, boundsHeight / 2.6, 1);
      bounds.position.set(boundsExtra * 0.48, boundsHeight / 2, 0);
      boundsMaterial.opacity = 0.22 + 0.12 * Math.sin(t * 2.2) + 0.25 * seg(t, 3.1, 3.5) * (1 - seg(t, 4.6, 5.1));

      highlightMaterial.opacity =
        0.55 * (seg(t, 2.6, 2.9) * (1 - seg(t, 4.75, 5.05))) +
        0.55 * (seg(t, 5.75, 6.0) * (1 - seg(t, 8.2, 8.5)));
      jointHighlightArm.visible = highlightMaterial.opacity > 0.01;
      legHighlights.forEach((box) => {
        box.visible = highlightMaterial.opacity > 0.01;
      });

      const gripPos = jointWorld.get('gripR')!;
      armLabel.position.set(gripPos.x - 0.15, gripPos.y - 0.62, gripPos.z + 0.1);
      (armLabel.material as THREE.SpriteMaterial).opacity = 0.95 * (seg(t, 3.0, 3.25) * (1 - seg(t, 4.55, 4.85)));
      armLabel.visible = t > 2.9 && t < 4.9;

      const kneePos = jointWorld.get('kneeL')!;
      legLabel.position.set(kneePos.x, 2.0, 0.05);
      (legLabel.material as THREE.SpriteMaterial).opacity = 0.95 * (seg(t, 5.75, 6.0) * (1 - seg(t, 8.1, 8.4)));
      legLabel.visible = t > 5.7 && t < 8.5;

      // ---------------- food & cookie ------------------------------------
      foodGroup.visible = t < 5.4;
      foodCardMaterial.opacity = 0.96 * (1 - seg(t, 4.9, 5.3));
      (foodGlow.material as THREE.SpriteMaterial).opacity = 0.22 * (1 - seg(t, 4.9, 5.3));

      floatCookie.visible = t < 3.86;
      floatCookie.rotation.z = t * 0.6;
      floatCookie.position.y = 1.81 + Math.sin(t * 2.4) * 0.035;
      (cookieHalo.material as THREE.SpriteMaterial).opacity = 0.4 * (1 - seg(t, 3.55, 3.85));
      cookieHalo.visible = t < 3.9;

      const handPos = jointWorld.get('gripR')!;
      const carrying = t >= 3.84 && t < 4.62;
      const flying = t >= 4.62 && t < 4.95;
      const eating = t >= 4.95 && t < 5.62;
      carryCookie.visible = carrying || flying || eating;
      if (carrying) {
        carryCookie.position.set(handPos.x, handPos.y, handPos.z + 0.12);
        carryCookie.rotation.set(0, 0, t * 2);
      } else if (flying) {
        const p = clamp01((t - 4.62) / 0.33);
        carryCookie.position.set(
          lerp(handPos.x, 0.1, easeOutCubic(p)),
          lerp(handPos.y, 1.7, easeOutCubic(p)) + Math.sin(Math.PI * p) * 0.35,
          lerp(handPos.z + 0.12, 0.4, easeOutCubic(p))
        );
        carryCookie.rotation.z = t * 4;
      } else if (eating) {
        const bite = t >= 5.0 ? 1 + (t >= 5.2 ? 1 : 0) + (t >= 5.4 ? 1 : 0) : 0;
        const pop = seg(t, 4.95, 5.03);
        const scale = Math.max(0.3, 1 - bite * 0.22) * easeOutBack(pop);
        carryCookie.scale.setScalar(scale);
        carryCookie.position.set(0.1, 1.66, 0.42);
        carryCookie.rotation.z = Math.sin(t * 14) * 0.2;
        if (t >= 5.58) carryCookie.visible = false;
      }

      crumbs.forEach((crumb) => {
        const p = (t - crumb.start) / 0.5;
        if (p < 0 || p > 1) {
          crumb.mesh.visible = false;
          return;
        }
        crumb.mesh.visible = true;
        crumb.mesh.position.set(
          0.12 + crumb.vx * p,
          1.63 + crumb.vy * p - 2.4 * p * p,
          0.42 + crumb.vz * p
        );
        crumb.mesh.rotation.set(p * 6, p * 4, 0);
      });

      // ---------------- environment motion --------------------------------
      floatPanels.forEach(({ mesh, baseY }, index) => {
        mesh.position.y = baseY + Math.sin(t * 0.8 + index * 1.7) * 0.08;
      });
      beams.forEach((beam, index) => {
        (beam.material as THREE.SpriteMaterial).opacity = 0.1 + Math.sin(t * 1.2 + index) * 0.03;
      });
      tickMaterial.opacity = 0.4 + Math.sin(t * 1.7) * 0.08;
      ringMaterial.opacity = 0.32 + Math.sin(t * 1.5) * 0.06 + hero * 0.2;
      outerRingMaterial.opacity = 0.14 + Math.sin(t * 1.1) * 0.04 + hero * 0.18;

      // ---------------- camera ---------------------------------------------
      const settle = seg(t, 0, 2.4);
      let camX = lerp(0.9, 0.45, settle);
      let camY = lerp(2.75, 2.45, settle);
      let camZ = lerp(10.4, 9.0, settle);
      let lookX = 0.1;
      let lookY = lerp(1.5, 1.45, settle);
      const wide = seg(t, 3.05, 3.5) * (1 - seg(t, 4.7, 5.15));
      camX = lerp(camX, 1.4, wide);
      camZ = lerp(camZ, 9.9, wide);
      lookX = lerp(lookX, 1.1, wide);
      lookY = lerp(lookY, 1.5, wide);
      const low = seg(t, 5.7, 6.25) * (1 - seg(t, 8.0, 8.45));
      camX = lerp(camX, 0.6, low);
      camY = lerp(camY, 1.95, low);
      camZ = lerp(camZ, 7.4, low);
      lookY = lerp(lookY, 1.0, low);
      lookX = lerp(lookX, 0.1, low);
      camX = lerp(camX, 0.35, hero);
      camY = lerp(camY, 1.7, hero);
      camZ = lerp(camZ, 6.7, hero);
      lookX = lerp(lookX, 0.02, hero);
      lookY = lerp(lookY, 1.2, hero);

      const shake = seg(t, 3.12, 3.35) * (1 - seg(t, 3.6, 4.0));
      camera.position.set(
        camX + Math.sin(t * 0.4) * 0.05 + Math.sin(t * 62) * 0.04 * shake,
        camY + Math.sin(t * 0.5) * 0.035 + Math.cos(t * 55) * 0.03 * shake,
        camZ
      );
      look.set(lookX, lookY, 0);
      camera.lookAt(look);
      camera.rotation.z = Math.sin(t * 0.33) * 0.009 + hero * 0.012;
      camera.fov = lerp(43, 45, hero);
      camera.updateProjectionMatrix();
    };
  }, []);

  const armValue = armLengthAt(time);
  const legValue = legLengthAt(time);
  const active: 'arm' | 'leg' | null =
    time > 2.2 && time < 5.0 ? 'arm' : time >= 5.45 && time < 8.4 ? 'leg' : null;
  const door = seg(time, 0.1, 0.82);
  const flash = Math.max(1 - seg(time, 0, 0.5), seg(time, 9.78, 10));

  let caption = '推开模型页：部件、关节、纹理，都能现场改';
  let captionOpacity = Math.min(seg(time, 0.95, 1.25), 1 - seg(time, 2.1, 2.35));
  if (time >= 2.35) {
    caption = '悦灵把右臂长度，直接推到 4.0';
    captionOpacity = Math.min(seg(time, 2.45, 2.75), 1 - seg(time, 4.6, 4.85));
  }
  if (time >= 4.85) {
    caption = '够到了食物面板——顺便拿块饼干';
    captionOpacity = Math.min(seg(time, 4.9, 5.15), 1 - seg(time, 5.55, 5.8));
  }
  if (time >= 5.8) {
    caption = '腿长 0.2：走路预览，直接变企鹅';
    captionOpacity = Math.min(seg(time, 5.9, 6.2), 1 - seg(time, 8.0, 8.25));
  }
  if (time >= 8.25) {
    caption = '改完，模型即刻同步进游戏';
    captionOpacity = Math.min(seg(time, 8.35, 8.65), 1 - seg(time, 9.45, 9.75));
  }

  let codeExpr = "model.open('steve.vox')";
  let codeValue = '→ 6 parts';
  if (active === 'arm') {
    codeExpr = 'model.parts.armR.length =';
    codeValue = armValue.toFixed(2);
  } else if (active === 'leg') {
    codeExpr = 'model.parts.legL.length =';
    codeValue = legValue.toFixed(2);
  } else if (time >= 8.5) {
    codeExpr = 'model.validate()';
    codeValue = '→ PASS';
  }

  return (
    <AbsoluteFill style={{ background: '#05080d' }}>
      <ThreeCanvas build={build} />
      <ModelHUD
        time={time}
        armValue={armValue}
        legValue={legValue}
        active={active}
        caption={caption}
        captionOpacity={captionOpacity}
        codeExpr={codeExpr}
        codeValue={codeValue}
        door={door}
        flash={flash}
      />
    </AbsoluteFill>
  );
};
