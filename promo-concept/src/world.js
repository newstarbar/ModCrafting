// 共享 3D 资产 v12：程序化 GLSL 大气天空穹顶（晴空/暖金/黄昏/满月/深空）、三点电影布光、日光体积方块云海、体素火花、星尘与光速线。

import * as THREE from 'three';
import { mulberry32, TAU } from './gfx.js';

/** 星空：仅用于月夜与深空场景 */
export function makeStars(count = 2200, radius = 420, seed = 7) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), size = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = rnd() * 2 - 1, th = rnd() * TAU, s = Math.sqrt(1 - u * u), r = radius * (0.78 + rnd() * 0.22);
    pos[i * 3] = Math.cos(th) * s * r; pos[i * 3 + 1] = u * r; pos[i * 3 + 2] = Math.sin(th) * s * r;
    const tint = rnd();
    const c = tint < 0.22 ? [0.68, 0.84, 1.0] : tint < 0.38 ? [1.0, 0.92, 0.74] : [0.95, 0.97, 1.0];
    const b = 0.30 + Math.pow(rnd(), 3) * 1.8;
    col[i * 3] = c[0] * b; col[i * 3 + 1] = c[1] * b; col[i * 3 + 2] = c[2] * b;
    size[i] = 0.8 + Math.pow(rnd(), 5) * 3.0;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uGain: { value: 0.85 } },
    vertexShader: /* glsl */ `
      attribute float aSize; attribute vec3 color; varying vec3 vC; uniform float uTime; uniform float uScale;
      void main(){
        vC = color * (0.78 + 0.22 * sin(uTime * 1.8 + position.x * 0.31 + position.y * 0.17));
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
 * 包含 Rayleigh 天顶渐变、地平线暖/冷大气散射雾带、太阳/满月圆盘与 Mie 光晕。
 */
const SKY_PRESETS = {
  day: {
    zenith: '#1e6bd6',
    mid: '#5fb4fa',
    horizon: '#d8f0ff',
    ground: '#8ab8d8',
    sunDir: [0.42, 0.44, -0.78],
    sunColor: '#fff5d4',
    haloColor: '#ffd996',
    sunSize: 0.048,
    haloPower: 7.0,
    haloStrength: 0.55,
    fogColor: '#bfe3ff',
  },
  forge: {
    zenith: '#1d468c',
    mid: '#5280bd',
    horizon: '#f7c586',
    ground: '#5e4c44',
    sunDir: [-0.45, 0.28, -0.84],
    sunColor: '#ffe7b3',
    haloColor: '#ff9d47',
    sunSize: 0.056,
    haloPower: 5.5,
    haloStrength: 0.72,
    fogColor: '#d9b58f',
  },
  sunset: {
    zenith: '#122459',
    mid: '#3b4f8c',
    horizon: '#f7954f',
    ground: '#2b243d',
    sunDir: [0.0, 0.16, -0.98],
    sunColor: '#fff0c4',
    haloColor: '#ff8a3d',
    sunSize: 0.068,
    haloPower: 5.0,
    haloStrength: 0.92,
    fogColor: '#80576b',
  },
  moon: {
    zenith: '#050a1a',
    mid: '#0e1d3d',
    horizon: '#1e3a66',
    ground: '#081226',
    sunDir: [0.06, 0.34, -0.93],
    sunColor: '#eef6ff',
    haloColor: '#6fa4ff',
    sunSize: 0.072,
    haloPower: 9.0,
    haloStrength: 0.58,
    fogColor: '#132645',
  },
  studio: {
    zenith: '#04060d',
    mid: '#091021',
    horizon: '#142342',
    ground: '#04060c',
    sunDir: [0.0, 0.65, -0.75],
    sunColor: '#86b9fe',
    haloColor: '#3658a6',
    sunSize: 0.0,
    haloPower: 4.0,
    haloStrength: 0.26,
    fogColor: '#091124',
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
      uniform float uSunSize, uHaloPower, uHaloStrength;
      void main() {
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 col;
        if (y >= 0.0) {
          vec3 lo = mix(uHorizon, uMid, pow(clamp(y * 2.2, 0.0, 1.0), 0.72));
          col = mix(lo, uZenith, pow(clamp((y - 0.14) / 0.86, 0.0, 1.0), 0.85));
        } else {
          col = mix(uHorizon, uGround, pow(clamp(-y * 3.2, 0.0, 1.0), 0.75));
        }
        float sd = max(0.0, dot(d, normalize(uSunDir)));
        col += uHaloColor * pow(sd, uHaloPower) * uHaloStrength;
        if (uSunSize > 0.001) {
          float ang = acos(clamp(sd, -1.0, 1.0));
          float disc = smoothstep(uSunSize, uSunSize * 0.74, ang);
          col = mix(col, uSunColor * 1.45, disc);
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

/** 兼容旧调用 */
export function makeBackdrop({ top = '#04060d', bottom = '#0a1226', glow = '#11224a' } = {}) {
  return makeCinemaSky('studio', { zenith: top, mid: bottom, horizon: glow, ground: top });
}

/**
 * 三点电影光照（紧贴场景软阴影视锥 + 物理半球天光 + 独立 Rim 轮廓光）
 */
const LIGHT_PRESETS = {
  day: {
    hemiSky: '#a8dcff', hemiGround: '#4e6340', hemiI: 1.05,
    keyCol: '#fff4dc', keyI: 2.85, keyPos: [26, 38, 22],
    rimCol: '#a6d8ff', rimI: 0.75, rimPos: [-22, 16, -26],
  },
  forge: {
    hemiSky: '#98c2f5', hemiGround: '#523420', hemiI: 0.85,
    keyCol: '#ffe2b0', keyI: 2.75, keyPos: [-18, 28, 22],
    rimCol: '#ff9e44', rimI: 1.05, rimPos: [20, 14, -20],
  },
  sunset: {
    hemiSky: '#7d9ae6', hemiGround: '#4a2b20', hemiI: 0.82,
    keyCol: '#ffbe78', keyI: 2.9, keyPos: [10, 18, -32],
    rimCol: '#74a8ff', rimI: 1.0, rimPos: [-18, 22, 24],
  },
  moon: {
    hemiSky: '#6b94d9', hemiGround: '#101c2b', hemiI: 0.78,
    keyCol: '#cfe4ff', keyI: 2.35, keyPos: [12, 34, -28],
    rimCol: '#b774ff', rimI: 1.25, rimPos: [-20, 16, 20],
  },
  studio: {
    hemiSky: '#8cb4f5', hemiGround: '#101420', hemiI: 0.65,
    keyCol: '#fff5e6', keyI: 2.45, keyPos: [16, 26, 20],
    rimCol: '#66b8ff', rimI: 1.15, rimPos: [-18, 12, -16],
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
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.035;
    key.shadow.radius = 2.5;
  }
  const rim = new THREE.DirectionalLight(c.rimCol, c.rimI);
  rim.position.set(...c.rimPos);
  g.add(hemi, key, rim);
  g.userData = { hemi, key, rim, fill: rim };
  return g;
}

/** 兼容旧调用 */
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

/** Minecraft 经典 3D 方块云海（日光纯白蓬松 / 黄昏金边 / 月夜银蓝） */
export function makeVoxelClouds({ count = 24, y = 32, spread = 240, zMin = -240, zMax = 40, color = '#ffffff', emissive = '#d8ebff', emissiveIntensity = 0.25, opacity = 0.88, seed = 42 } = {}) {
  const rnd = mulberry32(seed);
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    roughness: 0.95,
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

/** 暗室聚光展台（用于 S0 / S5） */
export function makeSpotlightStage({ floorY = -0.05, beamColor = '#6fa3ff', beamOpacity = 0.08, floorColor = '#0b101d' } = {}) {
  const g = new THREE.Group();
  const floorMat = new THREE.MeshStandardMaterial({ color: floorColor, roughness: 0.36, metalness: 0.42 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(95, 64), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  g.add(floor);

  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.14)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 64, 256);
  const beamTex = new THREE.CanvasTexture(c);
  const beamMat = new THREE.MeshBasicMaterial({
    map: beamTex, color: beamColor, transparent: true, opacity: beamOpacity,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(5.0, 24, 48, 32, 1, true), beamMat);
  cone.position.set(0, 22, 0);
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
      this._c.set(pt.hot ? colA : colB).multiplyScalar(0.85 + life * 1.1);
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
