// S1 STRIKE（第 3–4 小节，8–16 拍）：一锤翻八倍（1→8→64→512），最后一锤炸开成浮空岛。

import * as THREE from 'three';
import { B, BP, EV } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { hud, text, glowText, charReveal, caption } from '../ui.js';
import { makeStars, makeGrid, makeBackdrop, makeLights, Dust } from '../world.js';
import { buildHammer, addEdgeGlow } from '../vox.js';
import { Island } from '../island.js';

const N = [1, 2, 4, 8];
const COUNTS = [1, 8, 64, 512];
const HITS = [...EV.strikes1, EV.burst];
const SWING = [0.3, 0.3, 0.3, 0.3, 0.9]; // 每一锤的蓄力时长（拍）
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();
const _e = new THREE.Euler();
const HOT = new THREE.Color('#bfe0ff').multiplyScalar(1.15);
const COOL = new THREE.Color('#4f7df3').multiplyScalar(1.1);

/** 蓄力 → 砸下 → 回弹，返回锤头抬起角度 φ（弧度）。hits: 敲击拍点；swings: 每次蓄力时长（拍） */
export function swingOf(bt, hits, swings, amp = 1.3) {
  for (let i = 0; i < hits.length; i++) {
    const b = hits[i], w = swings[i];
    if (bt >= b - w && bt < b) return amp * (1 - Math.pow((bt - (b - w)) / w, 2.8));
    const next = i + 1 < hits.length ? hits[i + 1] - swings[i + 1] : b + 0.7;
    if (bt >= b && bt < next) return amp * backOut(sat((bt - b) / (next - b)), 1.5);
  }
  return amp;
}
const swing = (bt) => swingOf(bt, HITS, SWING);

export const s1 = {
  id: 's1', from: 8, to: 16,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 2000);
    scene.add(makeBackdrop({ top: '#02030a', bottom: '#070f2a', glow: '#0d2252' }));
    const stars = makeStars(1500, 420, 21);
    stars.material.uniforms.uScale.value = 0.8;
    scene.add(stars);
    const grid = makeGrid(700, 140, '#2448c0', 0.24);
    grid.position.y = -0.01;
    scene.add(grid);
    const lights = makeLights({ keyI: 2.6, fillI: 1.3 });
    scene.add(lights);
    const flash = new THREE.PointLight('#bcd8ff', 0, 120, 1.3);
    flash.position.set(0, 10, 8);
    scene.add(flash);

    const stack = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
      addEdgeGlow(new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.2 }), { gain: 1.5, width: 0.045 }), 512);
    stack.material.onBeforeCompile = ((prev) => (sh, r) => {
      prev(sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n\ttotalEmissiveRadiance += vColor.rgb * 0.3;\n#endif');
    })(stack.material.onBeforeCompile);
    stack.castShadow = true; stack.receiveShadow = true; stack.frustumCulled = false;
    scene.add(stack);

    const hammer = buildHammer();
    scene.add(hammer);
    const island = new Island({ size: 26, seed: 3 });
    island.group.visible = false;
    scene.add(island.group);
    const dust = new Dust(260, { px: 260, max: 9 });
    scene.add(dust.points);
    scene.userData = { cam, stars, grid, lights, flash, stack, hammer, island, dust };
    env.s1 = scene;
  },
  frame(t, u, env) {
    const { cam, stars, grid, flash, stack, hammer, island, dust, lights } = env.s1.userData;
    env.scene = env.s1; env.camera = cam;
    const bt = u / BP + 8;
    const burst = sat((bt - EV.burst) / 2.6);
    const lastHit = HITS.filter((b) => bt >= b).pop() ?? 8;
    const hitP = decay(u - B(lastHit), 9);
    const isBurst = lastHit === EV.burst;

    // ── 原料块：1 → 8 → 64 → 512 ──
    let k = 0;
    for (let i = 0; i < 4; i++) if (bt >= EV.strikes1[i]) k = i;
    if (bt < EV.burst) {
      stack.visible = true; island.group.visible = false;
      const n = N[k], sz = 8 / n;
      const prevN = k > 0 ? N[k - 1] : 1, prevSz = 8 / prevN;
      const sp = k > 0 ? sat((bt - EV.strikes1[k]) / 0.42) : 1;
      const squash = 1 - hitP * 0.18;
      const total = n * n * n, prevTotal = prevN * prevN * prevN;
      for (let j = 0; j < 512; j++) {
        const tx = ((j % n) - (n - 1) / 2) * sz, ty = (Math.floor(j / n) % n + 0.5) * sz, tz = (Math.floor(j / (n * n)) - (n - 1) / 2) * sz;
        let x = tx, y = ty, z = tz, sc = sz;
        if (j >= total) {
          // 当前数量之外的块：隐藏
          if (sp >= 1) sc = 0.0001;
          else {
            // 分裂途中：还没长出来的块也先藏在母块里
            const pj = Math.floor(hash1(j * 1.37) * prevTotal);
            const ox = ((pj % prevN) - (prevN - 1) / 2) * prevSz, oy = (Math.floor(pj / prevN) % prevN + 0.5) * prevSz, oz = (Math.floor(pj / (prevN * prevN)) - (prevN - 1) / 2) * prevSz;
            x = ox; y = oy; z = oz; sc = 0.0001;
          }
        } else if (j >= prevTotal) {
          // 新长出来的块：从某个旧块的格点冒出来，沿弧线落到新格点
          const pj = Math.floor(hash1(j * 1.37) * prevTotal);
          const ox = ((pj % prevN) - (prevN - 1) / 2) * prevSz, oy = (Math.floor(pj / prevN) % prevN + 0.5) * prevSz, oz = (Math.floor(pj / (prevN * prevN)) - (prevN - 1) / 2) * prevSz;
          const e = eout(sp, 2.2);
          x = lerp(ox, tx, e); y = lerp(oy, ty, e) + Math.sin(Math.PI * sp) * (1.2 + hash1(j * 2.3) * 2.6); z = lerp(oz, tz, e);
          sc = sz * Math.min(1, sp * 3.2);
        } else if (sp < 1) {
          // 旧立方体里真实存在的块：留在原位，只缩小并移到新格点
          const ox = ((j % prevN) - (prevN - 1) / 2) * prevSz, oy = (Math.floor(j / prevN) % prevN + 0.5) * prevSz, oz = (Math.floor(j / (prevN * prevN)) - (prevN - 1) / 2) * prevSz;
          const e = eout(sp, 2.2);
          x = lerp(ox, tx, e); y = lerp(oy, ty, e); z = lerp(oz, tz, e);
          sc = lerp(prevSz, sz, e);
        }
        const bulge = sp < 1 && j >= total ? 1 + Math.sin(Math.PI * sp) * 0.25 : 1;
        _p.set(x * bulge, y * squash, z * bulge); _s.set(sc * 0.99, sc * 0.99 * squash, sc * 0.99);
        _m.compose(_p, _q.identity(), _s);
        stack.setMatrixAt(j, _m);
        const heat = Math.max(hitP, sp < 1 ? 1 - sp : 0);
        _c.copy(COOL).lerp(HOT, heat * (0.55 + 0.45 * hash1(j * 3.1)));
        stack.setColorAt(j, _c);
      }
      stack.instanceMatrix.needsUpdate = true; stack.instanceColor.needsUpdate = true;
      stack.material.userData.edge.uEdgeGain.value = 1.5 + hitP * 2.5;
    } else {
      stack.visible = false; island.group.visible = true;
      island.update(burst);
      island.setProps({ water: sat((bt - 13.1) / 1.2), trees: sat((bt - 13.5) / 1.6), crystals: sat((bt - 13.9) / 1.4), pick: sat((bt - 14.9) / 0.9) }, t);
    }

    // ── 锤：从右上方抡下来，敲完飞走 ──
    const phi = swing(bt);
    const gone = sat((bt - EV.burst) / 0.6);
    hammer.visible = gone < 1;
    // 支点在方块右侧面外侧；锤柄沿 +y（指向方块），抬起 φ 时锤头转到右上方
    // φ=0 时锤头底面正好贴在方块顶面（y=8）；蓄力时绕握把支点向右上方扬起
    const HS = 0.62;
    hammer.scale.setScalar(HS);
    hammer.rotation.z = Math.PI / 2 - phi + gone * 1.8;
    // 支点固定在方块右上方；φ=0 时锤头底面正好落在方块顶面（y=8）
    hammer.position.set(19.5 * HS - ein(gone, 2) * 30, 8 + 6.6 * HS - hitP * 0.3 + ein(gone, 2) * 30, 0);
    hammer.userData.cap.emissiveIntensity = 1.5 + hitP * 5;

    // ── 光 ──
    flash.intensity = hitP * (isBurst ? 800 : 300);
    lights.userData.key.intensity = 2.6 + hitP * 1.4;

    // ── 镜头 ──
    const pull = eout(sat((bt - EV.burst) / 3.4), 3);
    const orbit = (bt - 8) * 0.05 + pull * 0.75;
    const amp = hitP * (isBurst ? 1.6 : 0.8) + (bt >= EV.burst ? 0.07 : 0);
    const dist = lerp(51, 52, pull);
    cam.position.set(Math.sin(orbit) * dist + shake(t, 3) * amp, lerp(15, 21, pull) + shake(t, 4) * amp, Math.cos(orbit) * dist);
    cam.fov = lerp(40, 44, pull) - hitP * 2;
    cam.lookAt(shake(t, 5) * amp * 0.5, lerp(8.6, 6.5, pull) + shake(t, 6) * amp * 0.5, 0);
    cam.updateProjectionMatrix();

    stars.rotation.y = t * 0.01; stars.material.uniforms.uTime.value = t;
    grid.position.z = (t * 4) % 5;
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.06, r = 18 + c * 60;
      col.set(a > 0.85 ? '#ffd36b' : '#86b9fe');
      const tw = 0.3 + 0.7 * hash1(i + Math.floor(t * 8));
      const push = hitP * (isBurst ? 16 : 6) * (b - 0.3);
      return [Math.cos(ang) * (r + push), (d - 0.2) * 36, Math.sin(ang) * (r + push) * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.5 + b];
    });
  },
  fx(t, u) {
    const bt = u / BP + 8;
    const lastHit = HITS.filter((b) => bt >= b).pop() ?? 8;
    const hitP = decay(u - B(lastHit), 9);
    const isBurst = lastHit === EV.burst;
    // 挥锤那一瞬运动极快，子帧加倍才不会出现阶梯状残影
    const fast = HITS.some((b) => bt > b - SWING[HITS.indexOf(b)] - 0.05 && bt < b + 0.2);
    return {
      mb: fast ? 24 : 8,
      ca: 1.2 + hitP * (isBurst ? 9 : 5),
      zoom: hitP * (isBurst ? 1.0 : 0.45),
      flash: hitP * (isBurst ? 0.7 : 0.3),
      vig: 0.42,
      exposure: 1.1 + hitP * 0.12,
    };
  },
  draw(ctx, t, u) {
    const bt = u / BP + 8;
    const W = 1920, H = 1080;
    const lastHit = HITS.filter((b) => bt >= b).pop() ?? 8;
    const hitP = decay(u - B(lastHit), 8);
    const burst = sat((bt - EV.burst) / 0.5);

    // 冲击波环
    if (hitP > 0.01) {
      const big = lastHit === EV.burst;
      const p = 1 - hitP;
      ctx.save();
      ctx.strokeStyle = PAL.ice; ctx.globalAlpha = hitP * 0.75; ctx.lineWidth = big ? 6 : 3;
      ctx.beginPath(); ctx.ellipse(W / 2, 640, 120 + p * (big ? 1300 : 640), 26 + p * (big ? 330 : 150), 0, 0, TAU); ctx.stroke();
      ctx.restore();
    }

    const ca = 1 - sat(burst * 2);
    if (ca > 0.01) {
      ctx.save();
      ctx.globalAlpha = ca;
      const sc = 1 + hitP * 0.06;
      ctx.translate(250, 560); ctx.scale(sc, sc); ctx.translate(-250, -560);
      charReveal(ctx, '锤', 250, 730, u, { size: 500, color: PAL.ink, glow: PAL.azure, blur: 46, stagger: 0.0, dur: 0.2, rise: 30 });
      ctx.restore();
      const k = EV.strikes1.filter((b) => bt >= b).length - 1;
      const cnt = COUNTS[Math.max(0, k)];
      text(ctx, 'BLOCKS', 1610, 470, { size: 22, font: FONT.mono, color: PAL.dim, align: 'center', ls: 12 });
      ctx.save();
      ctx.translate(1610, 640); ctx.scale(1 + hitP * 0.14, 1 + hitP * 0.14); ctx.translate(-1610, -640);
      glowText(ctx, String(cnt).padStart(4, '0'), 1610, 680, { size: 150, font: FONT.wide, weight: 900, color: PAL.ink, glow: k >= 3 ? PAL.gold : PAL.azure, blur: 30 + hitP * 40, align: 'center' });
      ctx.restore();
      text(ctx, '× 8', 1610, 748, { size: 32, font: FONT.wide, weight: 700, color: PAL.gold, align: 'center' });
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i <= k ? PAL.blue : 'rgba(238,243,255,0.16)';
        ctx.fillRect(1610 - 128 + i * 68, 786, 56, 6);
      }
    }
    if (bt < EV.burst + 0.4) caption(ctx, t, 8, '一锤，翻八倍', { dur: 1.8 });
    caption(ctx, t, 12.6, '一锤一锤，敲出一个世界', { dur: 1.6 });

    hud(ctx, t, { alpha: 0.9 });
  },
};
