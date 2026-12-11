import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useCurrentFrame, useVideoConfig } from 'remotion';
import { glowTexture, shadowTexture, sparkTexture } from './textures';

export type ThreeContext = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  width: number;
  height: number;
  frame: number;
  fps: number;
  time: number;
};

export type ThreeBuild = (context: ThreeContext) => (context: ThreeContext) => void;

type ThreeCanvasProps = {
  build: ThreeBuild;
  style?: React.CSSProperties;
  className?: string;
  alpha?: boolean;
  clearColor?: string;
  cameraPosition?: [number, number, number];
  cameraFov?: number;
  cameraNear?: number;
  cameraFar?: number;
};

/**
 * A deterministic Three.js canvas driven by Remotion's frame clock.
 * The build function runs once; the returned update runs before every frame.
 */
export const ThreeCanvas: React.FC<ThreeCanvasProps> = ({
  build,
  style,
  className,
  alpha = false,
  clearColor = '#0c0c0c',
  cameraPosition = [0, 2, 7],
  cameraFov = 45,
  cameraNear = 0.1,
  cameraFar = 240,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const contextRef = useRef<ThreeContext | null>(null);
  const updateRef = useRef<(context: ThreeContext) => void>(() => {});
  const buildRef = useRef(build);
  buildRef.current = build;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setClearColor(new THREE.Color(clearColor), alpha ? 0 : 1);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(cameraFov, width / height, cameraNear, cameraFar);
    camera.position.set(...cameraPosition);
    camera.lookAt(0, 1, 0);

    const context: ThreeContext = {
      scene,
      camera,
      renderer,
      width,
      height,
      frame: 0,
      fps,
      time: 0,
    };
    contextRef.current = context;
    updateRef.current = buildRef.current(context);
    updateRef.current(context);
    renderer.render(scene, camera);

    return () => {
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const material = (mesh as THREE.Mesh).material;
        if (Array.isArray(material)) {
          material.forEach((entry) => entry.dispose());
        } else if (material) {
          material.dispose();
        }
      });
      renderer.dispose();
      contextRef.current = null;
    };
    // Composition dimensions are fixed for this video.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const context = contextRef.current;
    if (!context) return;
    context.frame = frame;
    context.time = frame / fps;
    updateRef.current(context);
    context.renderer.render(context.scene, context.camera);
  }, [frame, fps]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        display: 'block',
        ...style,
      }}
    />
  );
};

/* ------------------------------------------------------------------ */
/* Scene helpers                                                       */
/* ------------------------------------------------------------------ */

export const addLights = (
  scene: THREE.Scene,
  options: {
    hemisphere?: [string, string, number];
    ambient?: [string, number];
    sun?: [string, number, [number, number, number]];
  } = {}
) => {
  const [sky, ground, hemiIntensity] = options.hemisphere ?? ['#b8d9ff', '#3b2f27', 0.7];
  scene.add(new THREE.HemisphereLight(sky, ground, hemiIntensity));
  scene.add(new THREE.AmbientLight(options.ambient?.[0] ?? '#ffffff', options.ambient?.[1] ?? 0.25));
  if (options.sun) {
    const [color, intensity, position] = options.sun;
    const sun = new THREE.DirectionalLight(color, intensity);
    sun.position.set(...position);
    scene.add(sun);
  }
};

export const makeBox = (
  width: number,
  height: number,
  depth: number,
  material: THREE.Material | THREE.Material[],
  position: [number, number, number] = [0, 0, 0]
) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
  mesh.position.set(...position);
  return mesh;
};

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

export const createParticles = (
  count: number,
  color: string,
  size: number,
  spread: [number, number, number],
  seed = 1
) => {
  const positions = new Float32Array(count * 3);
  let state = seed >>> 0;
  const random = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let index = 0; index < count; index += 1) {
    positions[index * 3] = (random() - 0.5) * spread[0];
    positions[index * 3 + 1] = (random() - 0.5) * spread[1];
    positions[index * 3 + 2] = (random() - 0.5) * spread[2];
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    map: sparkTexture(),
    color,
    size,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
};

export const disposeObject = (object: THREE.Object3D) => {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
    else if (material) material.dispose();
  });
};

export const shakeCamera = (
  camera: THREE.PerspectiveCamera,
  base: THREE.Vector3,
  lookAt: THREE.Vector3,
  time: number,
  amount: number
) => {
  camera.position.copy(base);
  camera.position.x += Math.sin(time * 39.2) * amount + Math.sin(time * 63.7 + 1.4) * amount * 0.45;
  camera.position.y += Math.sin(time * 47.1 + 0.8) * amount * 0.8 + Math.cos(time * 71.3) * amount * 0.3;
  camera.position.z += Math.cos(time * 41.9 + 2.1) * amount * 0.35;
  camera.lookAt(lookAt);
};
