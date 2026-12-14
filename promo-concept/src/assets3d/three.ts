// 纯 Three.js 适配层（零 React / Remotion 依赖），供 promo-concept 直接复用同分支高精度 3D 资产。
import * as THREE from 'three';
import { glowTexture, shadowTexture } from './textures';

export const glowSprite = (color: string, scale: number, opacity = 1) => {
  const material = new THREE.SpriteMaterial({
    map: glowTexture(color),
    color: 0xffffff,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(scale, scale, 1);
  return sprite;
};

export const createShadow = (opacity = 0.55) => {
  const material = new THREE.MeshBasicMaterial({
    map: shadowTexture(),
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 1;
  return mesh;
};
