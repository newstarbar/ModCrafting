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
import { clamp01, easeOutBack, lerp, seeded, seg } from '../lib/math';
import { repeatTexture, stageFloorTexture } from '../lib/stage';
import { hologramGridTexture } from '../lib/textures';
import '../ui/end.css';

const M_ROWS = ['#.....#', '##...##', '#.#.#.#', '#..#..#', '#.....#', '#.....#', '#.....#'];

const FEATURES = ['实体建模', '配方生成', '结构构建', '实时预览', 'MCP 接入'];

export const EndScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const build = useCallback((ctx: ThreeContext) => {
    const { scene, camera } = ctx;
    scene.background = new THREE.Color('#05080f');
    scene.fog = new THREE.FogExp2('#05080f', 0.028);

    addLights(scene, {
      hemisphere: ['#9fd8ff', '#050810', 0.5],
      ambient: ['#e6f3ff', 0.26],
    });
    const key = new THREE.DirectionalLight('#f2f8ff', 1.5);
    key.position.set(4, 7, 6);
    scene.add(key);
    const rim = new THREE.DirectionalLight('#6fd8ff', 1.5);
    rim.position.set(-6, 4, -5);
    scene.add(rim);
    const warm = new THREE.DirectionalLight('#ffcf5c', 0.6);
    warm.position.set(6, 2, -4);
    scene.add(warm);
    const frontGlow = new THREE.PointLight('#7fd4ff', 1.8, 12, 2);
    frontGlow.position.set(0, 3.2, 2.4);
    scene.add(frontGlow);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshBasicMaterial({ map: repeatTexture(stageFloorTexture(), 1, 1), transparent: true, opacity: 0.42 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const grid = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 26),
      new THREE.MeshBasicMaterial({
        map: repeatTexture(hologramGridTexture(), 9, 9),
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    grid.rotation.x = -Math.PI / 2;
    grid.position.y = 0.01;
    scene.add(grid);

    const random = seeded(73);
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: '#1b2c41',
      metalness: 0.68,
      roughness: 0.28,
      emissive: '#0e3a52',
      emissiveIntensity: 0.72,
    });
    const cyanMaterial = new THREE.MeshStandardMaterial({
      color: '#9be9ff',
      metalness: 0.4,
      roughness: 0.25,
      emissive: '#3fb9d9',
      emissiveIntensity: 1.5,
    });
    const amberMaterial = new THREE.MeshStandardMaterial({
      color: '#ffcf5c',
      metalness: 0.45,
      roughness: 0.28,
      emissive: '#d99a2b',
      emissiveIntensity: 1.2,
    });

    const logo = new THREE.Group();
    logo.position.y = 2.75;
    scene.add(logo);

    const spacing = 0.5;
    const blocks: Array<{
      mesh: THREE.Mesh;
      home: THREE.Vector3;
      from: THREE.Vector3;
      spin: THREE.Euler;
      delay: number;
    }> = [];
    let blockIndex = 0;
    M_ROWS.forEach((row, rowIndex) => {
      row.split('').forEach((cell, colIndex) => {
        if (cell !== '#') return;
        const isCyan = blockIndex % 11 === 3;
        const isAmber = blockIndex % 13 === 6;
        const material = isCyan ? cyanMaterial : isAmber ? amberMaterial : bodyMaterial;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.44, 0.44), material);
        const home = new THREE.Vector3(
          (colIndex - 3) * spacing,
          (3 - rowIndex) * spacing,
          0
        );
        const from = new THREE.Vector3(
          (random() - 0.5) * 11,
          (random() - 0.5) * 8 + 2,
          -2 - random() * 7
        );
        const spin = new THREE.Euler(random() * 3, random() * 3, random() * 3);
        mesh.position.copy(from);
        mesh.rotation.copy(spin);
        mesh.scale.setScalar(0.2);
        logo.add(mesh);
        blocks.push({ mesh, home, from, spin, delay: 0.32 + blockIndex * 0.022 });
        blockIndex += 1;
      });
    });

    const glow = glowSprite('#5ea8ff', 5.5, 0.16);
    glow.position.set(0, 2.75, -0.8);
    scene.add(glow);

    const ringMaterial = new THREE.MeshBasicMaterial({
      color: '#7fe6ff',
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.62, 1.66, 96), ringMaterial);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.06, 0);
    scene.add(ring);
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(2.1, 2.12, 96), ringMaterial.clone());
    ring2.rotation.x = -Math.PI / 2;
    ring2.position.set(0, 0.05, 0);
    scene.add(ring2);

    const sweepMaterial = new THREE.MeshBasicMaterial({
      color: '#bdf4ff',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const sweep = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.05), sweepMaterial);
    sweep.position.set(0, 1.2, 0.5);
    scene.add(sweep);

    const dust = createParticles(90, '#8fe4ff', 0.05, [9, 4.5, 7], 31);
    dust.position.set(0, 2.4, -0.5);
    scene.add(dust);

    const floaters: THREE.Mesh[] = [];
    const floaterMaterial = new THREE.MeshStandardMaterial({
      color: '#16283a',
      metalness: 0.6,
      roughness: 0.4,
      emissive: '#0c3448',
      emissiveIntensity: 0.6,
    });
    for (let index = 0; index < 22; index += 1) {
      const size = 0.08 + random() * 0.16;
      const cube = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), floaterMaterial);
      cube.position.set((random() - 0.5) * 12, 0.4 + random() * 6, -2 - random() * 6);
      cube.rotation.set(random() * 3, random() * 3, random() * 3);
      scene.add(cube);
      floaters.push(cube);
    }

    camera.position.set(0, 1.9, 10.5);
    camera.lookAt(0, 1.35, 0);
    camera.fov = 34;
    camera.updateProjectionMatrix();

    return (inner: ThreeContext) => {
      const t = inner.time;
      const assemble = clamp01((t - 0.25) / 1.7);
      blocks.forEach(({ mesh, home, from, spin, delay }) => {
        const p = easeOutBack(clamp01((t - delay) / 0.62));
        mesh.position.lerpVectors(from, home, p);
        mesh.rotation.set(spin.x * (1 - p), spin.y * (1 - p), spin.z * (1 - p));
        mesh.scale.setScalar(0.2 + p * 0.8);
      });
      logo.rotation.y = Math.sin(t * 0.55) * 0.1 + (1 - assemble) * 0.35;
      logo.position.y = 2.75 + Math.sin(t * 0.85) * 0.035;
      logo.scale.setScalar(0.7 + assemble * 0.04);

      const pulse = 0.5 + Math.sin(t * 2.1) * 0.5;
      (glow.material as THREE.SpriteMaterial).opacity = 0.1 + assemble * 0.08 + pulse * 0.03;
      ring.rotation.z = t * 0.25;
      ring2.rotation.z = -t * 0.18;
      ringMaterial.opacity = 0.18 + assemble * 0.18;
      (ring2.material as THREE.MeshBasicMaterial).opacity = 0.1 + assemble * 0.12;

      const sweepPhase = seg(t, 1.5, 3.2);
      sweep.position.y = 4.1 - sweepPhase * 3.4;
      sweepMaterial.opacity = (sweepPhase > 0.001 ? Math.sin(sweepPhase * Math.PI) * 0.45 : 0);

      dust.rotation.y = t * 0.05;
      floaters.forEach((cube, index) => {
        cube.rotation.x += 0.004;
        cube.rotation.y += 0.006;
        cube.position.y += Math.sin(t * 0.8 + index) * 0.0015;
      });

      camera.position.x = Math.sin(t * 0.22) * 0.5;
      camera.position.z = lerp(10.5, 9.3, clamp01(t / 6));
      camera.position.y = 1.9 + Math.sin(t * 0.3) * 0.05;
      camera.lookAt(Math.sin(t * 0.18) * 0.06, 1.35, 0);
      camera.rotation.z = Math.sin(t * 0.26) * 0.008;
      camera.fov = 34;
      camera.updateProjectionMatrix();
    };
  }, []);

  const wordmark = seg(time, 1.1, 1.75);
  const tagline = seg(time, 1.55, 2.25);
  const sub = seg(time, 1.85, 2.5);
  const chips = seg(time, 2.15, 3.1);
  const footer = seg(time, 2.7, 3.4);
  const shine = seg(time, 3.4, 4.35);
  const fadeOut = seg(time, 5.55, 5.95);

  return (
    <AbsoluteFill style={{ background: '#05080f' }}>
      <ThreeCanvas build={build} cameraFov={34} clearColor="#05080f" />
      <AbsoluteFill className="ec-vignette" />
      <div className="ec-root">
        <header className="ec-top" style={{ opacity: seg(time, 0.3, 0.9) }}>
          <div className="ec-mini">
            <span>M</span>
          </div>
          <b>MODCRAFTING</b>
          <span className="ec-code">FABRIC CORE / MCP</span>
        </header>

        <div className="ec-logo-line" style={{ opacity: seg(time, 0.4, 1.1), width: 80 + seg(time, 0.4, 1.4) * 520 }} />

        <div className="ec-main">
          <div
            className="ec-wordmark"
            style={{
              opacity: wordmark,
              transform: `translateY(${(1 - wordmark) * 26}px)`,
            }}
          >
            Mod<span>Crafting</span>
          </div>
          <div
            className="ec-shine"
            style={{ opacity: Math.sin(shine * Math.PI) * 0.9, transform: `translateX(${-520 + shine * 1040}px) skewX(-18deg)` }}
          />
          <div
            className="ec-tagline"
            style={{ opacity: tagline, transform: `translateY(${(1 - tagline) * 18}px)` }}
          >
            把想象，锻造成方块。
          </div>
          <div className="ec-sub" style={{ opacity: sub }}>
            AI 驱动的 Minecraft 模组创作工作台
          </div>
          <div className="ec-chips" style={{ opacity: chips }}>
            {FEATURES.map((feature, index) => {
              const at = 2.2 + index * 0.09;
              const p = seg(time, at, at + 0.36);
              return (
                <span
                  key={feature}
                  style={{
                    opacity: p,
                    transform: `translateY(${(1 - p) * 10}px)`,
                  }}
                >
                  {feature}
                </span>
              );
            })}
          </div>
        </div>

        <footer className="ec-foot" style={{ opacity: footer }}>
          <span>Fabric 1.21.x</span>
          <i />
          <span>浏览器工作台</span>
          <i />
          <span>实时生成</span>
          <span className="ec-spacer" />
          <b>BUILD v0.4.1</b>
        </footer>

        <div className="ec-fade" style={{ opacity: fadeOut }} />
      </div>
    </AbsoluteFill>
  );
};
