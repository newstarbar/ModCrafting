// 渲染引擎 v16：three.js HDR 场景 + PMREM 物理环境光 + 电影变形宽银幕水平眩光 (Anamorphic Streak) + 胶片级 ACES 调色 + 顶层锐利 2D 合成。
// 每一帧完全由帧号决定（无跨帧状态），支持任意分段并行渲染。

import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FPS, B, TOTAL_FRAMES } from './timeline.js';

export const W = 1920, H = 1080;
const SHUTTER = 0.52; // 电影 187° 快门开角
const BLOOM_LEVELS = 6;

const VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const mk = (fs, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, ...extra });

// 仅对 3D HDR 高光做泛光，彻底禁止 2D UI 文字混入泛光
const FS_PREFILTER = /* glsl */ `
uniform sampler2D tScene; uniform vec2 uTexel;
uniform float uThr; uniform float uKnee;
varying vec2 vUv;
void main(){
  vec3 c = (texture2D(tScene, vUv + uTexel * vec2(-0.5, -0.5)).rgb
          + texture2D(tScene, vUv + uTexel * vec2( 0.5, -0.5)).rgb
          + texture2D(tScene, vUv + uTexel * vec2(-0.5,  0.5)).rgb
          + texture2D(tScene, vUv + uTexel * vec2( 0.5,  0.5)).rgb) * 0.25;
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uThr + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float k = max(soft, br - uThr) / max(br, 1e-4);
  gl_FragColor = vec4(min(c * k, vec3(18.0)), 1.0);
}`;

const FS_DOWN = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
  s += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  s += texture2D(tSrc, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
  s += texture2D(tSrc, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
  s += texture2D(tSrc, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  gl_FragColor = vec4(s / 8.0, 1.0);
}`;

const FS_UP = /* glsl */ `
uniform sampler2D tSrc; uniform sampler2D tBase; uniform vec2 uTexel; uniform float uMix; varying vec2 vUv;
void main(){
  vec2 r = uTexel;
  vec3 s = texture2D(tSrc, vUv + vec2(-r.x,  r.y)).rgb + texture2D(tSrc, vUv + vec2(r.x,  r.y)).rgb
         + texture2D(tSrc, vUv + vec2(-r.x, -r.y)).rgb + texture2D(tSrc, vUv + vec2(r.x, -r.y)).rgb;
  s += 2.0 * (texture2D(tSrc, vUv + vec2(0.0, r.y)).rgb + texture2D(tSrc, vUv + vec2(0.0, -r.y)).rgb
            + texture2D(tSrc, vUv + vec2(r.x, 0.0)).rgb + texture2D(tSrc, vUv + vec2(-r.x, 0.0)).rgb);
  s += 4.0 * texture2D(tSrc, vUv).rgb;
  gl_FragColor = vec4(mix(texture2D(tBase, vUv).rgb, s / 16.0, uMix), 1.0);
}`;

const FS_ACCUM = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tStreak;
uniform float uWeight; uniform float uBloom; uniform float uStreak;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tScene, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom;
  if (uStreak > 0.001) {
    // 克制的电影级变形宽银幕水平拉丝眩光（仅在高能强光源/暴击/信标处轻拂！）
    vec3 st = vec3(0.0);
    for (int k = -4; k <= 4; k++) {
      float fk = float(k);
      float w = exp(-abs(fk) * 0.42);
      st += texture2D(tStreak, vec2(clamp(vUv.x + fk * 0.022, 0.002, 0.998), vUv.y)).rgb * w;
    }
    st /= 4.8;
    // 赋予电影冷青/金暖柔光倾向
    c += st * vec3(0.86, 0.96, 1.15) * uStreak;
  }
  gl_FragColor = vec4(c * uWeight, 1.0);
}`;

const FS_GRADE = /* glsl */ `
uniform sampler2D tSrc; uniform sampler2D tOv; uniform vec2 uRes; uniform float uTime;
uniform float uCa; uniform float uZoom; uniform float uFlash; uniform float uGlitch; uniform float uGrain;
uniform float uVig; uniform float uExposure; uniform float uSat; uniform float uContrast; uniform float uWarmth;
uniform float uFade; uniform float uLetter;
uniform vec3 uTint; uniform float uTintAmt; uniform vec3 uFlashCol;
varying vec2 vUv;

float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 S(vec2 uv){ return texture2D(tSrc, clamp(uv, 0.0005, 0.9995)).rgb; }

void main(){
  vec2 uv = vUv;
  float gsplit = 0.0;
  if (uGlitch > 0.001) {
    float tq = floor(uTime * 30.0);
    float band = floor(uv.y * 28.0);
    float n = h21(vec2(band, tq));
    if (n < uGlitch * 0.48) {
      float sh = (h21(vec2(band + 3.1, tq)) - 0.5) * 0.16 * uGlitch;
      uv.x += sh; gsplit = abs(sh) * 2.5 + uGlitch * 0.003;
    }
  }
  vec2 c = uv - 0.5;
  vec2 off = c * (uCa * 0.0011 + gsplit);
  vec3 col;
  if (uZoom > 0.001) {
    vec3 acc = vec3(0.0);
    float j = h21(gl_FragCoord.xy + uTime * 61.0);
    for (int i = 0; i < 12; i++) {
      float f = (float(i) + j) / 12.0;
      vec2 p = 0.5 + c * (1.0 - uZoom * 0.24 * f);
      acc += vec3(S(p + off).r, S(p).g, S(p - off).b);
    }
    col = acc / 12.0;
  } else {
    col = vec3(S(uv + off).r, S(uv).g, S(uv - off).b);
  }

  // 曝光 + ACES 电影色调映射
  col *= uExposure;
  col = aces(col);

  // 电影级冷暖高光/深邃冷阴影微分离（Warm creamy highlights / Deep sapphire shadows）
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  vec3 warmHi = vec3(1.0 + 0.06 * uWarmth, 1.0 + 0.015 * uWarmth, 1.0 - 0.06 * uWarmth);
  vec3 coolSh = vec3(1.0 - 0.055 * uWarmth, 1.0 - 0.01 * uWarmth, 1.0 + 0.085 * uWarmth);
  col *= mix(coolSh, warmHi, smoothstep(0.14, 0.86, lum));

  // 柔顺胶片 S-Curve 对比微调 + 饱和度控制
  float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l2), col, uSat);
  col = mix(col, vec3(l2) * uTint * 1.45, uTintAmt);
  col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);

  // 柔顺暗角（边缘自然收光）
  float v = length(c * vec2(1.0, 0.85));
  col *= 1.0 - uVig * smoothstep(0.34, 0.98, v);

  // 线性 → sRGB 显示空间
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  col = mix(col, pow(uFlashCol, vec3(1.0 / 2.2)), uFlash);
  col += (h21(gl_FragCoord.xy + fract(uTime) * 913.0) - 0.5) * uGrain;

  // 可选电影宽银幕黑边（用于高潮 BOSS 战压迫感）
  if (uLetter > 0.001) {
    float bar = uLetter * 0.068;
    float m = smoothstep(bar, bar + 0.0025, vUv.y) * smoothstep(bar, bar + 0.0025, 1.0 - vUv.y);
    col *= m;
  }

  // 2D 电影文字与图形层独立顶层合成（100% 锐利、零色散/模糊污染）
  vec4 ov = texture2D(tOv, vUv);
  col = mix(col, ov.rgb, ov.a);
  col *= uFade;
  gl_FragColor = vec4(col, 1.0);
}`;

export const FX_DEFAULT = {
  mb: 4,
  ca: 0.20, zoom: 0, flash: 0, glitch: 0, grain: 0.018, vig: 0.20,
  exposure: 1.06, sat: 1.08, contrast: 1.05, warmth: 0.32,
  fade: 1, letter: 0, tint: new THREE.Color('#86b9fe'), tintAmt: 0, flashCol: new THREE.Color('#fff9eb'),
  bloom: 0.26, thr: 1.12, streak: 0.08,
};

export class Engine {
  constructor(glCanvas, ovCanvas, shots) {
    this.glCanvas = glCanvas;
    this.ovCanvas = ovCanvas;
    this.ctx = ovCanvas.getContext('2d');
    this.shots = [...shots].sort((a, b) => a.from - b.from);
    this.renderer = new THREE.WebGLRenderer({ canvas: glCanvas, antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    const r = this.renderer;
    r.setPixelRatio(1);
    r.setSize(W, H, false);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    r.autoClear = false;
    r.setClearColor(0x000000, 1);

    const hf = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    const urlMaxMb = typeof location !== 'undefined' ? +(new URLSearchParams(location.search).get('maxMb') || 0) : 0;
    this.maxMb = urlMaxMb;
    this.rtScene = new THREE.WebGLRenderTarget(W, H, { ...hf, depthBuffer: true, samples: 4 });
    this.rtAccum = new THREE.WebGLRenderTarget(W, H, hf);
    this.down = []; this.up = [];
    let w = W / 2, h = H / 2;
    for (let i = 0; i < BLOOM_LEVELS; i++) {
      this.down.push(new THREE.WebGLRenderTarget(Math.max(2, Math.round(w)), Math.max(2, Math.round(h)), hf));
      this.up.push(new THREE.WebGLRenderTarget(Math.max(2, Math.round(w)), Math.max(2, Math.round(h)), hf));
      w /= 2; h /= 2;
    }
    this.ovTex = new THREE.CanvasTexture(ovCanvas);
    this.ovTex.premultiplyAlpha = true;
    this.ovTex.colorSpace = THREE.NoColorSpace;
    this.ovTex.minFilter = this.ovTex.magFilter = THREE.LinearFilter;
    this.ovTex.generateMipmaps = false;

    this.mPre = mk(FS_PREFILTER, { tScene: { value: this.rtScene.texture }, uTexel: { value: new THREE.Vector2(1 / W, 1 / H) }, uThr: { value: 1.12 }, uKnee: { value: 0.35 } });
    this.mDown = mk(FS_DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mUp = mk(FS_UP, { tSrc: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2() }, uMix: { value: 0.58 } });
    this.mAcc = mk(FS_ACCUM, {
      tScene: { value: this.rtScene.texture },
      tBloom: { value: this.up[0].texture },
      tStreak: { value: this.down[2].texture },
      uWeight: { value: 1 }, uBloom: { value: 0.26 }, uStreak: { value: 0.08 },
    }, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    this.mGrade = mk(FS_GRADE, {
      tSrc: { value: this.rtAccum.texture }, tOv: { value: this.ovTex }, uRes: { value: new THREE.Vector2(W, H) }, uTime: { value: 0 },
      uCa: { value: 0.20 }, uZoom: { value: 0 }, uFlash: { value: 0 }, uGlitch: { value: 0 }, uGrain: { value: 0.018 }, uVig: { value: 0.20 },
      uExposure: { value: 1.06 }, uSat: { value: 1.08 }, uContrast: { value: 1.05 }, uWarmth: { value: 0.32 },
      uFade: { value: 1 }, uLetter: { value: 0 }, uTint: { value: new THREE.Color('#86b9fe') }, uTintAmt: { value: 0 }, uFlashCol: { value: new THREE.Color('#fff9eb') },
    });
    this.quad = new FullScreenQuad(this.mPre);

    this.env = {
      THREE, renderer: r, W, H, scene: null, camera: null, t: 0, fx: FX_DEFAULT, engine: this,
      stats: { ms: 0 },
    };
  }

  async init() {
    for (const s of this.shots) if (s.init) await s.init(this.env);
  }

  shotAt(t) {
    let cur = this.shots[0];
    for (const s of this.shots) if (t >= B(s.from) - 1e-6) cur = s;
    return cur;
  }

  _pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  _bloom(fx) {
    this.mPre.uniforms.uThr.value = fx.thr;
    this._pass(this.mPre, this.down[0]);
    for (let i = 1; i < BLOOM_LEVELS; i++) {
      const src = this.down[i - 1];
      this.mDown.uniforms.tSrc.value = src.texture;
      this.mDown.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this._pass(this.mDown, this.down[i]);
    }
    let prev = this.down[BLOOM_LEVELS - 1];
    for (let i = BLOOM_LEVELS - 2; i >= 0; i--) {
      this.mUp.uniforms.tSrc.value = prev.texture;
      this.mUp.uniforms.tBase.value = this.down[i].texture;
      this.mUp.uniforms.uTexel.value.set(1 / prev.width, 1 / prev.height);
      this._pass(this.mUp, this.up[i]);
      prev = this.up[i];
    }
  }

  renderFrame(i) {
    const t0 = performance.now();
    const t = i / FPS;
    const r = this.renderer;
    const shot = this.shotAt(t);
    const u = t - B(shot.from);
    const fx = { ...FX_DEFAULT, ...(shot.fx ? shot.fx(t, u) : null) };
    const env = this.env;
    env.fx = fx; env.t = t;

    if (shot.frame) shot.frame(t, Math.max(0, u), env, fx);
    if (!env.scene || !env.camera) throw new Error(`shot ${shot.id} 没有设置 scene/camera`);

    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.filter = 'none';
    ctx.shadowBlur = 0; ctx.shadowColor = 'transparent'; ctx.letterSpacing = '0px';
    ctx.clearRect(0, 0, W, H);
    if (shot.draw) shot.draw(ctx, t, u, env, fx);
    this.ovTex.needsUpdate = true;

    r.setRenderTarget(this.rtAccum);
    r.clear(true, false, false);

    const capMb = this.maxMb > 0 ? this.maxMb : 99;
    const N = Math.max(1, Math.min(capMb, fx.mb | 0));
    for (let s = 0; s < N; s++) {
      const ts = N === 1 ? t : t + ((s + 0.5) / N - 0.5) * SHUTTER / FPS;
      env.t = ts;
      if (shot.frame) shot.frame(ts, Math.max(0, ts - B(shot.from)), env, fx);
      r.setRenderTarget(this.rtScene);
      r.clear(true, true, true);
      r.render(env.scene, env.camera);
      this._bloom(fx);
      this.mAcc.uniforms.uWeight.value = 1 / N;
      this.mAcc.uniforms.uBloom.value = fx.bloom;
      this.mAcc.uniforms.uStreak.value = fx.streak ?? 0.08;
      this._pass(this.mAcc, this.rtAccum);
    }

    const g = this.mGrade.uniforms;
    g.uTime.value = t;
    g.uCa.value = fx.ca; g.uZoom.value = fx.zoom; g.uFlash.value = fx.flash; g.uGlitch.value = fx.glitch; g.uGrain.value = fx.grain;
    g.uVig.value = fx.vig; g.uExposure.value = fx.exposure; g.uSat.value = fx.sat; g.uContrast.value = fx.contrast; g.uWarmth.value = fx.warmth;
    g.uFade.value = fx.fade; g.uLetter.value = fx.letter;
    g.uTint.value.copy(fx.tint); g.uTintAmt.value = fx.tintAmt; g.uFlashCol.value.copy(fx.flashCol);
    this._pass(this.mGrade, null);
    env.stats.ms = performance.now() - t0;
    return env.stats.ms;
  }

  capture(type = 'image/jpeg', q = 0.97) { return this.glCanvas.toDataURL(type, q); }
}

export { TOTAL_FRAMES };
