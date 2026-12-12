// 共享 3D 资产：星空、地面网格、灯光、发光体素材。
// 只建一次，所有镜头复用；每个镜头在自己的 frame() 里复位自己用到的对象。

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
    const b = 0.35 + Math.pow(rnd(), 3) * 2.4;
    col[i * 3] = c[0] * b; col[i * 3 + 1] = c[1] * b; col[i * 3 + 2] = c[2] * b;
    size[i] = 0.8 + Math.pow(rnd(), 5) * 3.2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uGain: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aSize; attribute vec3 color; varying vec3 vC; uniform float uTime; uniform float uScale;
      void main(){
        vC = color * (0.75 + 0.25 * sin(uTime * 2.3 + position.x * 0.31 + position.y * 0.17));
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

/** 无限感地面网格（发光线条） */
export function makeGrid(size = 600, divisions = 120, color = '#3b6cff', opacity = 0.5) {
  const g = new THREE.GridHelper(size, divisions, new THREE.Color(color), new THREE.Color(color));
  g.material.transparent = true; g.material.opacity = opacity; g.material.depthWrite = false;
  g.material.blending = THREE.AdditiveBlending;
  g.material.toneMapped = false;
  return g;
}

/** 通用灯光组：半球光 + 主平行光（投影）+ 冷色轮廓光 */
export function makeLights({ key = '#ffffff', keyI = 2.6, fill = '#3b6cff', fillI = 0.9, amb = '#8fa8ff', ambI = 0.55, shadow = true } = {}) {
  const g = new THREE.Group();
  const hemi = new THREE.HemisphereLight(amb, '#0a0d18', ambI);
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

/** 发光尘埃：点大小随距离衰减并限制上限，避免近处糊成大光斑 */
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
          gl_FragColor = vec4(vC * (a * 0.55 + core), 1.0);
        }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    const rnd = mulberry32(seed);
    this.seed = new Float32Array(count * 4);
    for (let i = 0; i < count * 4; i++) this.seed[i] = rnd();
  }
  /** fn(i, s0..s3, col) → [x, y, z, r, g, b, size] */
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

/** 光速线条：每颗星一条线段，长度可调（用于曲速） */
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
  /** fn(i, s0..s3) → [x, y, z, tailLen, r, g, b]（沿 -z 方向拖尾） */
  update(fn) {
    for (let i = 0; i < this.count; i++) {
      const o = fn(i, this.seed[i * 4], this.seed[i * 4 + 1], this.seed[i * 4 + 2], this.seed[i * 4 + 3]);
      const k = i * 6;
      this.pos[k] = o[0]; this.pos[k + 1] = o[1]; this.pos[k + 2] = o[2];
      this.pos[k + 3] = o[0]; this.pos[k + 4] = o[1]; this.pos[k + 5] = o[2] + o[3];
      this.col[k] = o[4]; this.col[k + 1] = o[5]; this.col[k + 2] = o[6];
      this.col[k + 3] = o[4] * 0.0; this.col[k + 4] = o[5] * 0.0; this.col[k + 5] = o[6] * 0.0;
    }
    this.lines.geometry.attributes.position.needsUpdate = true;
    this.lines.geometry.attributes.color.needsUpdate = true;
  }
}

/** 3D 空间里的文字贴图（把 2D 画布当纹理贴在平面上） */
export function textPlane(w, h, draw, { pxPerUnit = 128 } = {}) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * pxPerUnit); c.height = Math.round(h * pxPerUnit);
  const ctx = c.getContext('2d');
  draw(ctx, c.width, c.height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: false, depthWrite: true, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.userData = { canvas: c, ctx, tex, redraw: (fn) => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, c.width, c.height); fn(ctx, c.width, c.height); tex.needsUpdate = true; } };
  return mesh;
}

/** 指数雾色的背景穹顶：上深下亮的径向渐变，避免“死黑” */
export function makeBackdrop({ top = '#03050b', bottom = '#0b1638', glow = '#16336e' } = {}) {
  const c = document.createElement('canvas'); c.width = 16; c.height = 512;
  const x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, top); g.addColorStop(0.47, bottom); g.addColorStop(0.5, glow); g.addColorStop(0.54, bottom); g.addColorStop(1, top);
  x.fillStyle = g; x.fillRect(0, 0, 16, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 24), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, depthWrite: false, toneMapped: false, fog: false }));
  mesh.renderOrder = -10;
  return mesh;
}

/** 世界坐标 → 屏幕像素（给 2D 叠加层贴标签用） */
const _pv = new THREE.Vector3();
export function project(cam, x, y, z) {
  cam.updateMatrixWorld(); // 相机矩阵在渲染时才更新，这里先刷新，保证标签贴准
  _pv.set(x, y, z).project(cam);
  return [(_pv.x * 0.5 + 0.5) * 1920, (1 - (_pv.y * 0.5 + 0.5)) * 1080];
}
