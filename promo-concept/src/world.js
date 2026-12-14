// 共享 3D 资产：星空、4 套电影级背景系统（暗室聚光展台 / MC 方块云海 / 低对比蓝图空间 / 柔和星轨）、3D 体素火花、灯光与文字贴图。

import * as THREE from 'three';
import { mulberry32, TAU } from './gfx.js';

/** 星空：远处一层点，缓慢旋转 */
export function makeStars(count = 3500, radius = 420, seed = 7) {
  const rnd = mulberry32(seed);
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), size = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = rnd() * 2 - 1, th = rnd() * TAU, s = Math.sqrt(1 - u * u), r = radius * (0.75 + rnd() * 0.25);
    pos[i * 3] = Math.cos(th) * s * r; pos[i * 3 + 1] = u * r; pos[i * 3 + 2] = Math.sin(th) * s * r;
    const tint = rnd();
    const c = tint < 0.2 ? [0.62, 0.78, 1.0] : tint < 0.35 ? [1.0, 0.9, 0.7] : [0.92, 0.95, 1.0];
    const b = 0.28 + Math.pow(rnd(), 3) * 1.9;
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

/** 低对比工程蓝图网格（克制透明，不刺眼、不切穿主体） */
export function makeGrid(size = 600, divisions = 120, color = '#243c78', opacity = 0.14) {
  const g = new THREE.GridHelper(size, divisions, new THREE.Color(color), new THREE.Color(color));
  g.material.transparent = true; g.material.opacity = opacity; g.material.depthWrite = false;
  g.material.blending = THREE.AdditiveBlending;
  g.material.toneMapped = false;
  return g;
}

/** 电影级背景系统 A：Minecraft 标志性 3D 扁平方块云海（S1 / S6 / S8） */
export function makeVoxelClouds({ count = 26, y = 26, spread = 240, zMin = -220, zMax = 60, color = '#8fb4e8', opacity = 0.22, seed = 42 } = {}) {
  const rnd = mulberry32(seed);
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.28,
    roughness: 0.9,
    metalness: 0,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const boxes = [];
  for (let i = 0; i < count; i++) {
    const cx = (rnd() - 0.5) * spread * 2;
    const cy = y + (rnd() - 0.5) * 14;
    const cz = zMin + rnd() * (zMax - zMin);
    const parts = 2 + ((rnd() * 3) | 0);
    for (let k = 0; k < parts; k++) {
      boxes.push({
        x: cx + (k - (parts - 1) / 2) * (9 + rnd() * 6),
        y: cy + (rnd() - 0.5) * 1.4,
        z: cz + (rnd() - 0.5) * 8,
        sx: 12 + rnd() * 18,
        sy: 2.2 + rnd() * 1.6,
        sz: 8 + rnd() * 12,
        speed: 0.8 + rnd() * 1.1,
      });
    }
  }
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, boxes.length);
  mesh.frustumCulled = false;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const update = (t) => {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      let x = b.x + t * b.speed * 2.2;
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

/** 电影级背景系统 B：暗室聚光展台（顶部体积光束 + 微弱暗面展台，用于 S0 / S5） */
export function makeSpotlightStage({ floorY = -0.05, beamColor = '#6fa3ff', beamOpacity = 0.11, floorColor = '#0b101d' } = {}) {
  const g = new THREE.Group();
  // 极简暗室展台平面
  const floorMat = new THREE.MeshStandardMaterial({ color: floorColor, roughness: 0.42, metalness: 0.35 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(95, 64), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  g.add(floor);

  // 柔和顶部聚光体积光束（God Ray 锥形渐变）
  const c = document.createElement('canvas'); c.width = 64; c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, 'rgba(255,255,255,0.65)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.18)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad; ctx.fillRect(0, 0, 64, 256);
  const beamTex = new THREE.CanvasTexture(c);
  const beamMat = new THREE.MeshBasicMaterial({
    map: beamTex, color: beamColor, transparent: true, opacity: beamOpacity,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 22, 46, 32, 1, true), beamMat);
  cone.position.set(0, 22, 0);
  g.add(cone);

  g.userData = { floor, floorMat, cone, beamMat };
  return g;
}

/** 3D 体素火花粒子系统（用于 S1 / S5 / S8 锤击瞬间炸出带重力抛物线的发光小方块） */
export class VoxelSparks {
  constructor(count = 48, { seed = 77, size = 0.42 } = {}) {
    this.count = count;
    this.mat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(size, size, size), this.mat, count);
    this.mesh.frustumCulled = false;
    const rnd = mulberry32(seed);
    this.particles = [];
    for (let i = 0; i < count; i++) {
      const ang = rnd() * TAU;
      const spd = 7 + rnd() * 16;
      this.particles.push({
        vx: Math.cos(ang) * spd,
        vy: 6 + rnd() * 14,
        vz: Math.sin(ang) * spd,
        rx: (rnd() - 0.5) * 14,
        ry: (rnd() - 0.5) * 14,
        sc: 0.55 + rnd() * 0.9,
        hot: rnd() > 0.45,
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
  /** age: 距撞击秒数（<0 或 >dur 隐藏）；origin: [x,y,z]；colA/colB: 双色火花 */
  update(age, origin, { dur = 0.72, colA = '#ffd36b', colB = '#86b9fe', gravity = 28 } = {}) {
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
      this._c.set(pt.hot ? colA : colB).multiplyScalar(0.8 + life * 1.1);
      this.mesh.setColorAt(i, this._c);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

/** 通用灯光组：半球光 + 主平行光（投影）+ 轮廓光 */
export function makeLights({ key = '#fff8ee', keyI = 2.6, fill = '#5b8cff', fillI = 0.95, amb = '#a8c0ff', ambI = 0.65, shadow = true } = {}) {
  const g = new THREE.Group();
  const hemi = new THREE.HemisphereLight(amb, '#0d1220', ambI);
  const k = new THREE.DirectionalLight(key, keyI);
  k.position.set(14, 26, 18);
  if (shadow) {
    k.castShadow = true;
    k.shadow.mapSize.set(2048, 2048);
    const c = k.shadow.camera;
    c.left = -46; c.right = 46; c.top = 46; c.bottom = -46; c.near = 1; c.far = 120;
    k.shadow.bias = -0.0006; k.shadow.normalBias = 0.04;
  }
  const f = new THREE.DirectionalLight(fill, fillI);
  f.position.set(-18, 8, -14);
  g.add(hemi, k, f);
  g.userData = { hemi, key: k, fill: f };
  return g;
}

/** 柔光圆片贴图（粒子 / 光斑用） */
let _glowTex = null;
export function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}

/** 发光尘埃 */
export class Dust {
  constructor(count, { px = 300, max = 16, seed = 99 } = {}) {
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
          float core = smoothstep(0.2, 0.0, d);
          gl_FragColor = vec4(vC * (a * 0.45 + core * 0.8), 1.0);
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

/** 光速线条（柔和星轨） */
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

/** 3D 空间里的文字贴图 */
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

/** 柔和渐变的背景穹顶（支持平滑色温切换） */
export function makeBackdrop({ top = '#04060d', bottom = '#0a1226', glow = '#11224a' } = {}) {
  const c = document.createElement('canvas'); c.width = 16; c.height = 512;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, top); g.addColorStop(0.45, bottom); g.addColorStop(0.5, glow); g.addColorStop(0.56, bottom); g.addColorStop(1, top);
  x.fillStyle = g; x.fillRect(0, 0, 16, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 24), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, depthWrite: false, toneMapped: false, fog: false }));
  mesh.renderOrder = -10;
  return mesh;
}

/** 世界坐标 → 屏幕像素 */
const _pv = new THREE.Vector3();
export function project(cam, x, y, z) {
  cam.updateMatrixWorld();
  _pv.set(x, y, z).project(cam);
  return [(_pv.x * 0.5 + 0.5) * 1920, (1 - (_pv.y * 0.5 + 0.5)) * 1080];
}
