// 共享 3D 资产 v16：PMREM 物理天空环境反射 (IBL)、程序化 GLSL 大气穹顶、体积光束、无缝深空反射舞台、三点电影布光、方块云海、碎块爆破与体素火花。

import * as THREE from 'three';
import { mulberry32, TAU } from './gfx.js';

/** 星空：月夜与深空场景 */
export function makeStars(count = 2200, radius = 420, seed = 7) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), size = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = rnd() * 2 - 1, th = rnd() * TAU, s = Math.sqrt(1 - u * u), r = radius * (0.78 + rnd() * 0.22);
    pos[i * 3] = Math.cos(th) * s * r; pos[i * 3 + 1] = u * r; pos[i * 3 + 2] = Math.sin(th) * s * r;
    const tint = rnd();
    const c = tint < 0.24 ? [0.68, 0.86, 1.0] : tint < 0.40 ? [1.0, 0.90, 0.72] : [0.95, 0.97, 1.0];
    const b = 0.30 + Math.pow(rnd(), 3) * 1.9;
    col[i * 3] = c[0] * b; col[i * 3 + 1] = c[1] * b; col[i * 3 + 2] = c[2] * b;
    size[i] = 0.8 + Math.pow(rnd(), 5) * 3.2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uGain: { value: 0.88 } },
    vertexShader: /* glsl */ `
      attribute float aSize; attribute vec3 color; varying vec3 vC; uniform float uTime; uniform float uScale;
      void main(){
        vC = color * (0.76 + 0.24 * sin(uTime * 1.9 + position.x * 0.31 + position.y * 0.17));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aSize * uScale;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC; uniform float uGain;
      void main(){ vec2 d = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(d)); gl_FragColor = vec4(vC * a * uGain, 1.0); }`,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, transparent: true,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

/**
 * 程序化 GLSL 电影大气穹顶（支持 day / forge / sunset / moon / studio 五种氛围）
 * 包含 Rayleigh 天顶渐变、地平线散射雾带、太阳/方形 MC 满月光晕与细腻高空大气层次。
 */
const SKY_PRESETS = {
  day: {
    zenith: '#1458c4',
    mid: '#4ea7f5',
    horizon: '#d8f1ff',
    ground: '#79adcf',
    sunDir: [0.38, 0.42, -0.82],
    sunColor: '#fff6da',
    haloColor: '#ffd996',
    sunSize: 0.052,
    haloPower: 6.5,
    haloStrength: 0.65,
    fogColor: '#b9e0fa',
    squareSun: 0.0,
  },
  forge: {
    zenith: '#183e85',
    mid: '#4a7bc0',
    horizon: '#f7c180',
    ground: '#4a3d38',
    sunDir: [-0.42, 0.28, -0.86],
    sunColor: '#ffe8b8',
    haloColor: '#ff9d47',
    sunSize: 0.058,
    haloPower: 5.0,
    haloStrength: 0.80,
    fogColor: '#cfa984',
    squareSun: 0.0,
  },
  sunset: {
    zenith: '#0f1f54',
    mid: '#394c8c',
    horizon: '#f79552',
    ground: '#26203a',
    sunDir: [0.18, 0.22, -0.95],
    sunColor: '#fff2cc',
    haloColor: '#ff8a3d',
    sunSize: 0.066,
    haloPower: 4.8,
    haloStrength: 0.94,
    fogColor: '#8d6c82',
    squareSun: 0.0,
  },
  moon: {
    zenith: '#030714',
    mid: '#091530',
    horizon: '#172e57',
    ground: '#050b18',
    sunDir: [0.06, 0.26, -0.96],
    sunColor: '#f2f8ff',
    haloColor: '#5c9bff',
    sunSize: 0.092,
    haloPower: 8.0,
    haloStrength: 0.65,
    fogColor: '#0e1d38',
    squareSun: 1.0,
  },
  studio: {
    zenith: '#02050d',
    mid: '#061129',
    horizon: '#122959',
    ground: '#030712',
    sunDir: [0.0, 0.32, -0.94],
    sunColor: '#7ec8ff',
    haloColor: '#3668cc',
    sunSize: 0.0,
    haloPower: 3.6,
    haloStrength: 0.34,
    fogColor: '#060e21',
    squareSun: 0.0,
  },
};

export function makeCinemaSky(preset = 'day', overrides = {}) {
  const cfg = { ...(SKY_PRESETS[preset] || SKY_PRESETS.day), ...overrides };
  const sunDir = new THREE.Vector3(...cfg.sunDir).normalize();
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uZenith: { value: new THREE.Color(cfg.zenith) },
      uMid: { value: new THREE.Color(cfg.mid) },
      uHorizon: { value: new THREE.Color(cfg.horizon) },
      uGround: { value: new THREE.Color(cfg.ground) },
      uSunDir: { value: sunDir },
      uSunColor: { value: new THREE.Color(cfg.sunColor) },
      uHaloColor: { value: new THREE.Color(cfg.haloColor) },
      uSunSize: { value: cfg.sunSize },
      uHaloPower: { value: cfg.haloPower },
      uHaloStrength: { value: cfg.haloStrength },
      uSquareSun: { value: cfg.squareSun || 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uZenith, uMid, uHorizon, uGround, uSunDir, uSunColor, uHaloColor;
      uniform float uSunSize, uHaloPower, uHaloStrength, uSquareSun;
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 col;
        if (y >= 0.0) {
          vec3 lo = mix(uHorizon, uMid, pow(clamp(y * 2.2, 0.0, 1.0), 0.72));
          col = mix(lo, uZenith, pow(clamp((y - 0.14) / 0.86, 0.0, 1.0), 0.85));
        } else {
          col = mix(uHorizon, uGround, pow(clamp(-y * 3.0, 0.0, 1.0), 0.72));
        }
        // 地平线柔和发光薄雾带
        float hBand = exp(-abs(y) * 9.5);
        col += uHorizon * hBand * 0.10;

        vec3 sDir = normalize(uSunDir);
        float sd = max(0.0, dot(d, sDir));
        col += uHaloColor * pow(sd, uHaloPower) * uHaloStrength;
        if (uSunSize > 0.001) {
          float disc;
          if (uSquareSun > 0.5) {
            // Minecraft 经典方月（带极柔和像素圆润边缘）
            vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), sDir));
            vec3 up = cross(sDir, right);
            vec2 off = vec2(dot(d - sDir, right), dot(d - sDir, up));
            float cheb = max(abs(off.x), abs(off.y));
            disc = smoothstep(uSunSize * 0.88, uSunSize * 0.76, cheb);
          } else {
            float ang = acos(clamp(sd, -1.0, 1.0));
            disc = smoothstep(uSunSize, uSunSize * 0.70, ang);
          }
          col = mix(col, uSunColor * 1.55, disc);
        }
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(920, 40, 28), mat);
  mesh.renderOrder = -10;
  mesh.userData = { mat, fogColor: cfg.fogColor, sunDir };
  return mesh;
}

/**
 * 真实 HDR PMREM 天空反射环境贴图（IBL）：
 * 从各幕电影天空穹顶 + 高能日光/冷青补光球实时烘焙环境光立方体，
 * 让金属重锤、龙甲、金块、巨剑、黑曜石石碑和水面瞬间获得电影级真实高光反射！
 */
const _envCache = new Map();
export function makeEnvMap(renderer, preset = 'day', overrides = {}) {
  const key = preset + ':' + JSON.stringify(overrides);
  if (_envCache.has(key)) return _envCache.get(key);
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const dome = makeCinemaSky(preset, overrides);
  dome.scale.setScalar(0.05);
  envScene.add(dome);

  // 加两枚高能 HDR 柔光箱反射片，赋予金属装甲锐利电影轮廓反光
  const cfg = { ...(SKY_PRESETS[preset] || SKY_PRESETS.day), ...overrides };
  const sDir = new THREE.Vector3(...cfg.sunDir).normalize();
  const keyCard = new THREE.Mesh(
    new THREE.SphereGeometry(5, 16, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.sunColor).multiplyScalar(3.2), toneMapped: false }),
  );
  keyCard.position.copy(sDir).multiplyScalar(30);
  envScene.add(keyCard);

  const rimCard = new THREE.Mesh(
    new THREE.SphereGeometry(6, 16, 12),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(preset === 'moon' ? '#c084fc' : preset === 'studio' ? '#60e6ff' : '#ffd25a').multiplyScalar(1.8),
      toneMapped: false,
    }),
  );
  rimCard.position.set(-sDir.x * 26, 12, -sDir.z * 26);
  envScene.add(rimCard);

  const rt = pmrem.fromScene(envScene, 0.035);
  pmrem.dispose();
  _envCache.set(key, rt.texture);
  return rt.texture;
}

export function makeBackdrop({ top = '#04060d', bottom = '#0a1226', glow = '#11224a' } = {}) {
  return makeCinemaSky('studio', { zenith: top, mid: bottom, horizon: glow, ground: top });
}

/**
 * 三点电影光照（紧贴场景 PCFSoft 软阴影 + 物理半球天光 + 独立轮廓光）
 */
const LIGHT_PRESETS = {
  day: {
    hemiSky: '#b4e0ff', hemiGround: '#4a5e42', hemiI: 1.02,
    keyCol: '#fff4da', keyI: 2.95, keyPos: [26, 38, 22],
    rimCol: '#88ccff', rimI: 0.90, rimPos: [-22, 16, -26],
  },
  forge: {
    hemiSky: '#98c4f5', hemiGround: '#4c3424', hemiI: 0.86,
    keyCol: '#ffe2b0', keyI: 2.85, keyPos: [-18, 28, 22],
    rimCol: '#ff9d44', rimI: 1.15, rimPos: [20, 14, -20],
  },
  sunset: {
    hemiSky: '#7d9be6', hemiGround: '#452920', hemiI: 0.86,
    keyCol: '#ffc07a', keyI: 3.00, keyPos: [14, 22, -28],
    rimCol: '#74adff', rimI: 1.10, rimPos: [-18, 22, 24],
  },
  moon: {
    hemiSky: '#4670bd', hemiGround: '#0a1324', hemiI: 0.56,
    keyCol: '#b6d8ff', keyI: 1.95, keyPos: [-10, 32, 24],
    rimCol: '#c084fc', rimI: 1.65, rimPos: [14, 18, -24],
  },
  studio: {
    hemiSky: '#8cb4f5', hemiGround: '#0d1528', hemiI: 0.72,
    keyCol: '#fff5e6', keyI: 2.65, keyPos: [16, 26, 20],
    rimCol: '#60dcff', rimI: 1.45, rimPos: [-18, 12, -16],
  },
};

export function makeCinemaLights(preset = 'day', { shadow = true, shadowRange = 34 } = {}) {
  const c = LIGHT_PRESETS[preset] || LIGHT_PRESETS.day;
  const g = new THREE.Group();
  const hemi = new THREE.HemisphereLight(c.hemiSky, c.hemiGround, c.hemiI);
  const key = new THREE.DirectionalLight(c.keyCol, c.keyI);
  key.position.set(...c.keyPos);
  if (shadow) {
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    sc.left = -shadowRange; sc.right = shadowRange; sc.top = shadowRange; sc.bottom = -shadowRange;
    sc.near = 1; sc.far = 140;
    key.shadow.bias = -0.00035;
    key.shadow.normalBias = 0.032;
    key.shadow.radius = 3.0;
  }
  const rim = new THREE.DirectionalLight(c.rimCol, c.rimI);
  rim.position.set(...c.rimPos);
  g.add(hemi, key, rim);
  g.userData = { hemi, key, rim, fill: rim };
  return g;
}

export function makeLights({ key = '#fff8ee', keyI = 2.6, fill = '#5b8cff', fillI = 0.95, amb = '#a8c0ff', ambI = 0.65, shadow = true } = {}) {
  const g = new THREE.Group();
  const hemi = new THREE.HemisphereLight(amb, '#141a29', ambI);
  const k = new THREE.DirectionalLight(key, keyI);
  k.position.set(16, 28, 20);
  if (shadow) {
    k.castShadow = true;
    k.shadow.mapSize.set(2048, 2048);
    const c = k.shadow.camera;
    c.left = -40; c.right = 40; c.top = 40; c.bottom = -40; c.near = 1; c.far = 120;
    k.shadow.bias = -0.0004; k.shadow.normalBias = 0.035;
  }
  const f = new THREE.DirectionalLight(fill, fillI);
  f.position.set(-18, 10, -16);
  g.add(hemi, k, f);
  g.userData = { hemi, key: k, fill: f, rim: f };
  return g;
}

/** 电影级斜射体积光束（God Rays，用于晴空/工坊/黄昏的立体空气感！） */
export function makeSunShafts({ count = 5, color = '#ffe9b8', opacity = 0.085, spread = 42, y = 16, z = -14, tilt = -0.34, seed = 13 } = {}) {
  const rnd = mulberry32(seed);
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const ctx = c.getContext('2d');
  const gX = ctx.createLinearGradient(0, 0, 64, 0);
  gX.addColorStop(0, 'rgba(255,255,255,0)');
  gX.addColorStop(0.5, 'rgba(255,255,255,1)');
  gX.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gX;
  ctx.fillRect(0, 0, 64, 256);
  ctx.globalCompositeOperation = 'destination-in';
  const gY = ctx.createLinearGradient(0, 0, 0, 256);
  gY.addColorStop(0, 'rgba(255,255,255,0)');
  gY.addColorStop(0.28, 'rgba(255,255,255,0.9)');
  gY.addColorStop(0.75, 'rgba(255,255,255,0.45)');
  gY.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gY;
  ctx.fillRect(0, 0, 64, 256);

  const tex = new THREE.CanvasTexture(c);
  const group = new THREE.Group();
  const shafts = [];
  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshBasicMaterial({
      map: tex, color, transparent: true, opacity: opacity * (0.7 + rnd() * 0.6),
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    const w = 7 + rnd() * 11;
    const h = 42 + rnd() * 26;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    const bx = (i / Math.max(1, count - 1) - 0.5) * spread + (rnd() - 0.5) * 6;
    mesh.position.set(bx, y + (rnd() - 0.5) * 6, z + (rnd() - 0.5) * 16);
    mesh.rotation.z = tilt + (rnd() - 0.5) * 0.08;
    mesh.rotation.y = (rnd() - 0.5) * 0.35;
    group.add(mesh);
    shafts.push({ mesh, mat, baseOp: mat.opacity, phase: rnd() * TAU });
  }
  group.userData = {
    update: (t) => {
      for (const s of shafts) {
        s.mat.opacity = s.baseOp * (0.75 + 0.25 * Math.sin(t * 1.1 + s.phase));
      }
    },
  };
  return group;
}

/** Minecraft 经典 3D 方块云海 */
export function makeVoxelClouds({ count = 24, y = 32, spread = 240, zMin = -240, zMax = 40, color = '#ffffff', emissive = '#d8ebff', emissiveIntensity = 0.25, opacity = 0.88, seed = 42 } = {}) {
  const rnd = mulberry32(seed);
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness: 0.94,
    metalness: 0,
    transparent: opacity < 0.99,
    opacity,
    depthWrite: opacity >= 0.95,
  });
  const boxes = [];
  for (let i = 0; i < count; i++) {
    const cx = (rnd() - 0.5) * spread * 2;
    const cy = y + (rnd() - 0.5) * 10;
    const cz = zMin + rnd() * (zMax - zMin);
    const parts = 2 + ((rnd() * 3) | 0);
    for (let k = 0; k < parts; k++) {
      boxes.push({
        x: cx + (k - (parts - 1) / 2) * (10 + rnd() * 7),
        y: cy + (rnd() - 0.5) * 1.1,
        z: cz + (rnd() - 0.5) * 8,
        sx: 14 + rnd() * 20,
        sy: 2.6 + rnd() * 1.4,
        sz: 10 + rnd() * 12,
        speed: 0.9 + rnd() * 1.2,
      });
    }
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, boxes.length);
  mesh.frustumCulled = false;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const update = (t) => {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      let x = b.x + t * b.speed * 2.4;
      if (x > spread) x -= spread * 2;
      p.set(x, b.y, b.z);
      s.set(b.sx, b.sy, b.sz);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);
  group.add(mesh);
  group.userData = { mesh, mat, update };
  return group;
}

/**
 * 无缝渐变深空能量锻造舞台（v16 彻底消灭硬黑圆弧切割天空！）：
 * 地板边缘采用平滑径向透明羽化融入深蓝星海，中心带有精密发光锻造法阵环与微弱方块网格！
 */
export function makeSpotlightStage({ floorY = -0.05, beamColor = '#6fa3ff', beamOpacity = 0.09, floorColor = '#081229', ringColor = '#5ce6ff', accentColor = '#ffd25a' } = {}) {
  const g = new THREE.Group();

  // 无缝羽化深空能量网格地板
  const floorMat = new THREE.ShaderMaterial({
    uniforms: {
      uBase: { value: new THREE.Color(floorColor) },
      uRing: { value: new THREE.Color(ringColor) },
      uAccent: { value: new THREE.Color(accentColor) },
      uTime: { value: 0 },
      uPulse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vPos = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vPos;
      uniform vec3 uBase, uRing, uAccent;
      uniform float uTime, uPulse;
      void main() {
        float r = length(vPos);
        // 平滑羽化边缘，绝不产生生硬圆弧黑边！
        float fade = smoothstep(52.0, 6.0, r);
        if (fade <= 0.002) discard;

        // 精细像素方块网格 + 同心能量环
        vec2 gp = abs(fract(vPos * 0.25 - 0.5) - 0.5) / 0.25;
        float line = 1.0 - smoothstep(0.0, 0.14, min(gp.x, gp.y));
        float ring1 = exp(-abs(r - 7.2) * 3.2);
        float ring2 = exp(-abs(r - 13.5) * 2.4);
        float ring3 = exp(-abs(r - 21.0) * 1.8);
        float scan = exp(-abs(r - mod(uTime * 8.0, 26.0)) * 1.4) * 0.45;
        float coreGlow = exp(-r * 0.14) * (0.42 + uPulse * 0.65);

        vec3 col = uBase * 0.75;
        col += uRing * (line * 0.14 + (ring1 * 0.55 + ring2 * 0.35 + ring3 * 0.22 + scan) * (0.55 + uPulse * 0.8));
        col += uAccent * (coreGlow * 0.55 + ring1 * 0.35);
        float alpha = clamp(fade * (0.55 + line * 0.2 + ring1 * 0.45 + coreGlow * 0.5), 0.0, 0.88);
        gl_FragColor = vec4(col, alpha);
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(116, 116), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  g.add(floor);

  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255,255,255,0.62)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 64, 256);
  const beamTex = new THREE.CanvasTexture(c);
  const beamMat = new THREE.MeshBasicMaterial({
    map: beamTex, color: beamColor, transparent: true, opacity: beamOpacity,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 22, 48, 32, 1, true), beamMat);
  cone.position.set(0, 21, 0);
  g.add(cone);

  g.userData = { floor, floorMat, cone, beamMat };
  return g;
}

/** 低对比工程蓝图网格 */
export function makeGrid(size = 600, divisions = 120, color = '#243c78', opacity = 0.10) {
  const g = new THREE.GridHelper(size, divisions, new THREE.Color(color), new THREE.Color(color));
  g.material.transparent = true; g.material.opacity = opacity; g.material.depthWrite = false;
  g.material.blending = THREE.AdditiveBlending;
  g.material.toneMapped = false;
  return g;
}

/** 3D 物理抛射方块碎屑（风弹重锤砸地瞬间炸飞的泥土/草石方块碎片，打击感爆棚！） */
export class DebrisBurst {
  constructor(count = 32, { seed = 101, size = 0.58, mat = null } = {}) {
    this.count = count;
    this.mat = mat || new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.08 });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(size, size, size), this.mat, count);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    const rnd = mulberry32(seed);
    this.items = [];
    for (let i = 0; i < count; i++) {
      const ang = rnd() * TAU;
      const spd = 4.5 + rnd() * 14.0;
      this.items.push({
        vx: Math.cos(ang) * spd,
        vy: 7.5 + rnd() * 14.5,
        vz: Math.sin(ang) * spd,
        rx: (rnd() - 0.5) * 16,
        ry: (rnd() - 0.5) * 16,
        rz: (rnd() - 0.5) * 12,
        sc: 0.55 + rnd() * 0.95,
        col: i % 3 === 0 ? '#498d3c' : i % 3 === 1 ? '#785337' : '#586274',
      });
    }
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    this.update(-1, [0, 0, 0]);
  }
  update(age, origin, { dur = 1.05, gravity = 32, floorY = -99 } = {}) {
    if (age < 0 || age > dur) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    const life = 1 - age / dur;
    for (let i = 0; i < this.count; i++) {
      const it = this.items[i];
      let y = origin[1] + it.vy * age - 0.5 * gravity * age * age;
      if (y < floorY) y = floorY;
      this._p.set(origin[0] + it.vx * age, y, origin[2] + it.vz * age);
      this._e.set(it.rx * age, it.ry * age, it.rz * age);
      this._q.setFromEuler(this._e);
      const sc = Math.max(0.0001, it.sc * Math.min(1, life * 2.2));
      this._s.set(sc, sc, sc);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
      this._c.set(it.col);
      this.mesh.setColorAt(i, this._c);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

/** 3D 体素火花粒子系统 */
export class VoxelSparks {
  constructor(count = 56, { seed = 77, size = 0.38 } = {}) {
    this.count = count;
    this.mat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(size, size, size), this.mat, count);
    this.mesh.frustumCulled = false;
    const rnd = mulberry32(seed);
    this.particles = [];
    for (let i = 0; i < count; i++) {
      const ang = rnd() * TAU;
      const spd = 6 + rnd() * 17;
      this.particles.push({
        vx: Math.cos(ang) * spd,
        vy: 5 + rnd() * 15,
        vz: Math.sin(ang) * spd,
        rx: (rnd() - 0.5) * 14,
        ry: (rnd() - 0.5) * 14,
        sc: 0.55 + rnd() * 0.9,
        hot: rnd() > 0.42,
      });
    }
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    this.update(-1, [0, 0, 0]);
  }
  update(age, origin, { dur = 0.72, colA = '#ffd25a', colB = '#7cc4ff', gravity = 26 } = {}) {
    if (age < 0 || age > dur) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    const life = 1 - age / dur;
    for (let i = 0; i < this.count; i++) {
      const pt = this.particles[i];
      this._p.set(
        origin[0] + pt.vx * age,
        origin[1] + pt.vy * age - 0.5 * gravity * age * age,
        origin[2] + pt.vz * age,
      );
      this._e.set(pt.rx * age, pt.ry * age, 0);
      this._q.setFromEuler(this._e);
      const sc = Math.max(0.0001, pt.sc * life * life);
      this._s.set(sc, sc, sc);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(i, this._m);
      this._c.set(pt.hot ? colA : colB).multiplyScalar(0.95 + life * 1.25);
      this.mesh.setColorAt(i, this._c);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

/** 柔光圆片贴图 */
let _glowTex = null;
export function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.72)');
  g.addColorStop(0.48, 'rgba(255,255,255,0.2)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

/** 氛围浮尘 / 萤火虫 / 火星 */
export class Dust {
  constructor(count, { px = 260, max = 14, seed = 99 } = {}) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.size = new Float32Array(count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uPx: { value: px }, uMax: { value: max } },
      vertexShader: /* glsl */ `
        attribute float aSize; attribute vec3 color; varying vec3 vC; uniform float uPx; uniform float uMax;
        void main(){
          vC = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uPx / max(0.001, -mv.z), 1.0, uMax);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vC;
        void main(){
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.1, d);
          float core = smoothstep(0.22, 0.0, d);
          gl_FragColor = vec4(vC * (a * 0.45 + core * 0.85), 1.0);
        }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    const rnd = mulberry32(seed);
    this.seed = new Float32Array(count * 4);
    for (let i = 0; i < count * 4; i++) this.seed[i] = rnd();
  }
  update(fn) {
    const c = new THREE.Color();
    for (let i = 0; i < this.count; i++) {
      const o = fn(i, this.seed[i * 4], this.seed[i * 4 + 1], this.seed[i * 4 + 2], this.seed[i * 4 + 3], c);
      this.pos[i * 3] = o[0]; this.pos[i * 3 + 1] = o[1]; this.pos[i * 3 + 2] = o[2];
      this.col[i * 3] = o[3]; this.col[i * 3 + 1] = o[4]; this.col[i * 3 + 2] = o[5];
      this.size[i] = o[6];
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.color.needsUpdate = true;
    this.points.geometry.attributes.aSize.needsUpdate = true;
  }
}

/** 速度星轨线 */
export class WarpLines {
  constructor(count, seed = 5) {
    this.count = count;
    this.pos = new Float32Array(count * 6);
    this.col = new Float32Array(count * 6);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false });
    this.lines = new THREE.LineSegments(geo, this.mat);
    this.lines.frustumCulled = false;
    const rnd = mulberry32(seed);
    this.seed = new Float32Array(count * 4);
    for (let i = 0; i < count * 4; i++) this.seed[i] = rnd();
  }
  update(fn) {
    for (let i = 0; i < this.count; i++) {
      const o = fn(i, this.seed[i * 4], this.seed[i * 4 + 1], this.seed[i * 4 + 2], this.seed[i * 4 + 3]);
      const k = i * 6;
      this.pos[k] = o[0]; this.pos[k + 1] = o[1]; this.pos[k + 2] = o[2];
      this.pos[k + 3] = o[0]; this.pos[k + 4] = o[1]; this.pos[k + 5] = o[2] + o[3];
      this.col[k] = o[4]; this.col[k + 1] = o[5]; this.col[k + 2] = o[6];
      this.col[k + 3] = 0; this.col[k + 4] = 0; this.col[k + 5] = 0;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }
}

/** 3D 空间文字贴图 */
export function textPlane(w, h, draw, { pxPerUnit = 128, transparent = false } = {}) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * pxPerUnit); c.height = Math.round(h * pxPerUnit);
  const ctx = c.getContext('2d');
  draw(ctx, c.width, c.height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent, depthWrite: !transparent, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.userData = { canvas: c, ctx, tex, mat, redraw: (fn) => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); fn(ctx, c.width, c.height); tex.needsUpdate = true; } };
  return mesh;
}

const _pv = new THREE.Vector3();
export function project(cam, x, y, z) {
  cam.updateMatrixWorld();
  _pv.set(x, y, z).project(cam);
  return [(_pv.x * 0.5 + 0.5) * 1920, (1 - (_pv.y * 0.5 + 0.5)) * 1080];
}
