// S1 STRIKE（第 3–4 小节，8–16 拍，3.75–7.50s）：
// 极简大字版：MC 1.21+ 风弹重锤 6 连加速连击 + 顿帧 + 风爆冲击波环 + 纯巨字计数（最小字号 >= 52px）。

import * as THREE from 'three';
import { B, BP, EV } from '../timeline.js';
import { clamp, sat, lerp, eout, ein, backOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { hud, text, glowText, charReveal, caption } from '../ui.js';
import { makeStars, makeBackdrop, makeLights, makeVoxelClouds, VoxelSparks, Dust } from '../world.js';
import { buildWindMace } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';
import { Island } from '../island.js';

const N = [1, 2, 3, 4, 8];
const COUNTS = [1, 8, 27, 64, 512];
const ALTITUDES = [12, 24, 36, 64, 95];
const HITS = [...EV.strikes1, EV.burst];
const SWING = [0.45, 0.42, 0.32, 0.25, 0.18, 0.72];
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

export function swingOf(bt, hits, swings, amp = 1.32) {
  for (let i = 0; i < hits.length; i++) {
    const b = hits[i], w = swings[i];
    if (bt >= b - w && bt < b) return amp * (1 - Math.pow((bt - (b - w)) / w, 2.8));
    const next = i + 1 < hits.length ? hits[i + 1] - swings[i + 1] : b + 0.7;
    if (bt >= b && bt < next) {
      const hs = 0.04;
      if (bt - b < hs) return 0;
      return amp * backOut(sat((bt - b - hs) / Math.max(0.06, next - b - hs)), 1.6);
    }
  }
  return amp;
}
const swing = (bt) => swingOf(bt, HITS, SWING);

export const s1 = {
  id: 's1', from: 8, to: 16,
  init(env) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2('#081226', 0.0042);
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#040917', bottom: '#0c1b38', glow: '#1a3663' }));
    const stars = makeStars(1400, 420, 21);
    stars.material.uniforms.uScale.value = 0.75;
    scene.add(stars);
    const clouds = makeVoxelClouds({ count: 22, y: 28, spread: 230, zMin: -220, zMax: -60, color: '#9cc0f0', opacity: 0.20, seed: 21 });
    scene.add(clouds);
    const lights = makeLights({ key: '#fff6e6', keyI: 2.8, fill: '#6ca0ff', fillI: 1.2, amb: '#b8d0ff', ambI: 0.75 });
    scene.add(lights);
    const flash = new THREE.PointLight('#66f2ff', 0, 140, 1.35);
    flash.position.set(0, 10, 8);
    scene.add(flash);

    const stackMat = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.28, roughness: 0.60, metalness: 0.20 });
    const stack = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), stackMat, 512);
    stack.castShadow = true; stack.receiveShadow = true; stack.frustumCulled = false;
    scene.add(stack);

    const hammer = buildWindMace();
    scene.add(hammer);

    const ringMatA = new THREE.MeshBasicMaterial({ color: '#66f2ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(1, 0.08, 10, 48), ringMatA);
    ringA.rotation.x = Math.PI / 2;
    ringA.position.set(0, 8.1, 0);
    scene.add(ringA);

    const ringMatB = new THREE.MeshBasicMaterial({ color: '#ffd36b', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const ringB = new THREE.Mesh(new THREE.TorusGeometry(1, 0.05, 8, 48), ringMatB);
    ringB.rotation.x = Math.PI / 2;
    ringB.position.set(0, 8.2, 0);
    scene.add(ringB);

    const sparks = new VoxelSparks(64, { seed: 31, size: 0.44 });
    scene.add(sparks.mesh);
    const island = new Island({ size: 26, seed: 3 });
    island.group.visible = false;
    scene.add(island.group);
    const dust = new Dust(200, { px: 240, max: 8 });
    scene.add(dust.points);
    scene.userData = { cam, stars, clouds, lights, flash, stack, stackMat, hammer, ringA, ringMatA, ringB, ringMatB, sparks, island, dust };
    env.s1 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, clouds, flash, stack, stackMat, hammer, ringA, ringMatA, ringB, ringMatB, sparks, island, dust, lights } = env.s1.userData;
    env.scene = env.s1; env.camera = cam;
    const bt = u / BP + 8;
    const burst = sat((bt - EV.burst) / 2.6);
    const lastHit = HITS.filter((b) => bt >= b).pop() ?? 8;
    const hitAge = (bt - lastHit) * BP;
    const hitP = decay(hitAge, 9.5);
    const isBurst = lastHit === EV.burst;

    let k = 0;
    for (let i = 0; i < EV.strikes1.length; i++) if (bt >= EV.strikes1[i]) k = i;
    if (bt < EV.burst) {
      stack.visible = true; island.group.visible = false;
      const n = N[k], sz = 8 / n;
      const prevN = k > 0 ? N[k - 1] : 1, prevSz = 8 / prevN;
      const sp = k > 0 ? sat((bt - EV.strikes1[k]) / 0.36) : 1;
      const squash = 1 - hitP * 0.18;
      const total = n * n * n, prevTotal = prevN * prevN * prevN;
      for (let j = 0; j < 512; j++) {
        const tx = ((j % n) - (n - 1) / 2) * sz, ty = (Math.floor(j / n) % n + 0.5) * sz, tz = (Math.floor(j / (n * n)) - (n - 1) / 2) * sz;
        let x = tx, y = ty, z = tz, sc = sz;
        if (j >= total) {
          sc = 0.0001;
        } else if (j >= prevTotal) {
          const pj = Math.floor(hash1(j * 1.37) * prevTotal);
          const ox = ((pj % prevN) - (prevN - 1) / 2) * prevSz, oy = (Math.floor(pj / prevN) % prevN + 0.5) * prevSz, oz = (Math.floor(pj / (prevN * prevN)) - (prevN - 1) / 2) * prevSz;
          const e = eout(sp, 2.2);
          x = lerp(ox, tx, e); y = lerp(oy, ty, e) + Math.sin(Math.PI * sp) * (1.2 + hash1(j * 2.3) * 2.6); z = lerp(oz, tz, e);
          sc = sz * Math.min(1, sp * 3.5);
        } else if (sp < 1) {
          const ox = ((j % prevN) - (prevN - 1) / 2) * prevSz, oy = (Math.floor(j / prevN) % prevN + 0.5) * prevSz, oz = (Math.floor(j / (prevN * prevN)) - (prevN - 1) / 2) * prevSz;
          const e = eout(sp, 2.2);
          x = lerp(ox, tx, e); y = lerp(oy, ty, e); z = lerp(oz, tz, e);
          sc = lerp(prevSz, sz, e);
        }
        _p.set(x, y * squash, z); _s.set(sc * 0.99, sc * 0.99 * squash, sc * 0.99);
        _m.compose(_p, _q.identity(), _s);
        stack.setMatrixAt(j, _m);
      }
      stack.instanceMatrix.needsUpdate = true;
      stackMat.emissiveIntensity = 0.28 + hitP * 0.72;
    } else {
      stack.visible = false; island.group.visible = true;
      island.update(burst);
      island.setProps({ water: sat((bt - 13.1) / 1.2), trees: sat((bt - 13.5) / 1.6), crystals: sat((bt - 13.9) / 1.4), pick: sat((bt - 14.9) / 0.9) }, t);
    }

    const rp = sat(hitAge / (isBurst ? 0.55 : 0.32));
    ringA.visible = rp > 0.001 && rp < 0.99;
    ringB.visible = rp > 0.001 && rp < 0.99;
    ringA.scale.setScalar(lerp(2.2, isBurst ? 26 : 15, eout(rp, 2.4)));
    ringMatA.opacity = (1 - rp) * (isBurst ? 0.95 : 0.78);
    ringB.scale.setScalar(lerp(1.4, isBurst ? 20 : 11, eout(rp, 2.0)));
    ringMatB.opacity = (1 - rp) * (isBurst ? 0.85 : 0.65);

    sparks.update(hitAge, [0, 8.2, 0], { dur: isBurst ? 0.95 : 0.42, colA: '#66f2ff', colB: '#ffd36b' });

    const phi = swing(bt);
    const gone = sat((bt - EV.burst) / 0.55);
    hammer.visible = gone < 1;
    const HS = 0.64;
    hammer.scale.setScalar(HS);
    hammer.rotation.z = Math.PI / 2 - phi + gone * 1.85;
    hammer.position.set(19.5 * HS - ein(gone, 2) * 30, 8 + 6.6 * HS - hitP * 0.28 + ein(gone, 2) * 30, 0);
    hammer.userData.cap.emissiveIntensity = 1.6 + hitP * 3.8;

    flash.color.set(isBurst ? '#ffd98a' : '#66f2ff');
    flash.intensity = hitP * (isBurst ? 380 : 170);
    lights.userData.key.intensity = 2.8 + hitP * 0.9;

    const pull = eout(sat((bt - EV.burst) / 3.4), 3);
    const orbit = (bt - 8) * 0.055 + pull * 0.72;
    const amp = hitP * (isBurst ? 0.95 : 0.42);
    const dist = lerp(50, 52, pull) - hitP * 1.6;
    cam.position.set(Math.sin(orbit) * dist + shake(t, 3) * amp, lerp(15, 21, pull) + shake(t, 4) * amp, Math.cos(orbit) * dist);
    cam.fov = lerp(40, 44, pull) - hitP * (isBurst ? 4.2 : 2.6);
    cam.lookAt(shake(t, 5) * amp * 0.4, lerp(8.6, 6.5, pull) + shake(t, 6) * amp * 0.4, 0);
    cam.updateProjectionMatrix();

    stars.rotation.y = t * 0.01; stars.material.uniforms.uTime.value = t;
    clouds.userData.update(t);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.06, r = 18 + c * 60;
      col.set(a > 0.75 ? '#ffd36b' : '#66f2ff');
      const tw = 0.3 + 0.7 * hash1(i + Math.floor(t * 8));
      const push = hitP * (isBurst ? 14 : 5) * (b - 0.3);
      return [Math.cos(ang) * (r + push), (d - 0.2) * 36, Math.sin(ang) * (r + push) * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.5 + b];
    });
  },

  fx(t, u) {
    const bt = u / BP + 8;
    const lastHit = HITS.filter((b) => bt >= b).pop() ?? 8;
    const hitP = decay((bt - lastHit) * BP, 9.5);
    const isBurst = lastHit === EV.burst;
    const fast = HITS.some((b, idx) => bt > b - SWING[idx] - 0.04 && bt < b + 0.16);
    return {
      mb: fast ? 16 : 5,
      ca: 0.35 + hitP * (isBurst ? 1.6 : 0.85),
      zoom: hitP * (isBurst ? 0.30 : 0.14),
      flash: hitP * (isBurst ? 0.14 : 0.045),
      vig: 0.38,
      exposure: 1.06 + hitP * 0.08,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 8;
    const lastHit = HITS.filter((b) => bt >= b).pop() ?? 8;
    const hitP = decay((bt - lastHit) * BP, 8.5);
    const burst = sat((bt - EV.burst) / 0.5);

    const ca = 1 - sat(burst * 2);
    if (ca > 0.01) {
      ctx.save();
      ctx.globalAlpha = ca;
      const sc = 1 + hitP * 0.06;
      ctx.translate(260, 560); ctx.scale(sc, sc); ctx.translate(-260, -560);
      charReveal(ctx, '锤', 260, 720, u, { size: 440, color: PAL.ink, glow: '#66f2ff', blur: 24, stagger: 0.0, dur: 0.18, rise: 26 });
      ctx.restore();

      const k = clamp(EV.strikes1.filter((b) => bt >= b).length - 1, 0, COUNTS.length - 1);
      const cnt = COUNTS[k];
      const alt = ALTITUDES[k];

      ctx.save();
      ctx.globalAlpha = ca;
      ctx.save();
      ctx.translate(1610, 580); ctx.scale(1 + hitP * 0.11, 1 + hitP * 0.11); ctx.translate(-1610, -580);
      glowText(ctx, String(cnt).padStart(4, '0'), 1610, 620, { size: 152, font: FONT.wide, weight: 900, color: PAL.ink, glow: k >= 3 ? PAL.gold : '#66f2ff', blur: 18 + hitP * 16, align: 'center' });
      ctx.restore();
      glowText(ctx, `${alt}m`, 1610, 718, { size: 58, font: FONT.wide, weight: 900, color: '#66f2ff', glow: '#66f2ff', align: 'center', blur: 10 });
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = i <= k ? (i === 4 ? PAL.gold : '#66f2ff') : 'rgba(238,243,255,0.16)';
        ctx.fillRect(1610 - 150 + i * 62, 756, 52, 8);
      }
      ctx.restore();
    }
    if (bt < EV.burst + 0.4) caption(ctx, t, 8, '风弹重锤 6 连击', { dur: 1.9 });
    caption(ctx, t, 12.6, '512 块炸出浮空岛', { dur: 1.6 });

    hud(ctx, t, { alpha: 0.85 });
  },
};
