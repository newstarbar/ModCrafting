// S5 HOSTS & CLEAN FINALE（76–92 拍，38.0–46.0s，Final Surge + 原曲自带鼓掌定版尾奏）：
//   76–84 拍（38–42s）：26 座黑曜石金边建筑石碑双层弧形星环阵列（彻底告别乱飘彩纸方块！），光束汇聚中央锻造核心，
//                        4 枚旗舰 AI 宿主大字（Claude Code / Cursor / Codex / Gemini CLI）在左右空域干净踩拍轮显
//   84–92 拍（42–46s）：第 84 拍（42.0s）3D 风弹重锤凌空一击砸出官方 3D Logo，踩原曲自带鼓掌切分拍瞬间锁定
//                        MODCRAFTING + 一句话，造一个世界 + github.com/newstarbar/ModCrafting，稳帧收尾！

import * as THREE from 'three';
import { BP, EV, FLAGSHIP_HOSTS, TAGLINE, REPO_URL } from '../timeline.js';
import { sat, lerp, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { cinemaTitle, bigBadge, text, rr } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeStars, makeSpotlightStage, VoxelSparks, Dust, glowTexture } from '../world.js';
import { buildWindMace, buildLogo } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';

const W = 1920, H = 1080;
const BADGE_POS = [
  { x: 310,  y: 360, col: PAL.gold },
  { x: 1610, y: 360, col: '#7dd3fc' },
  { x: 310,  y: 660, col: PAL.green },
  { x: 1610, y: 660, col: '#d8b4fe' },
];

export const s5 = {
  id: 's5', from: 76, to: 92,
  init(env) {
    const scene = new THREE.Scene();
    const sky = makeCinemaSky('studio', {
      zenith: '#02050e', mid: '#060d20', horizon: '#102048', ground: '#02050c',
      haloColor: '#3f7cff', haloStrength: 0.22, sunDir: [0, 0.2, -1],
    });
    scene.add(sky);
    scene.fog = new THREE.FogExp2('#070e1f', 0.0055);

    const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 1800);
    const stars = makeStars(1100, 420, 95);
    stars.material.uniforms.uScale.value = 0.68;
    stars.material.uniforms.uGain.value = 0.68;
    scene.add(stars);

    const lights = makeCinemaLights('studio', { shadow: true, shadowRange: 30 });
    scene.add(lights);

    const stage = makeSpotlightStage({ floorY: -4.2, beamColor: '#86b9fe', beamOpacity: 0.09, floorColor: '#090e1c' });
    scene.add(stage);

    const flash = new THREE.PointLight('#ffd25a', 0, 140, 1.35);
    flash.position.set(0, 10, 10);
    scene.add(flash);

    // ── PART A（76–84 拍）：26 座秩序感黑曜石金边石碑双层弧形阵 + 锻造核心 ──
    const hostGroup = new THREE.Group();
    const coreAnvil = new THREE.Mesh(new THREE.OctahedronGeometry(2.1, 0), new THREE.MeshStandardMaterial({
      color: '#ffd25a', emissive: '#ffaa22', emissiveIntensity: 1.25, roughness: 0.2, metalness: 0.45,
    }));
    coreAnvil.position.set(0, 1.8, 0);
    hostGroup.add(coreAnvil);

    const basePed = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.2, 4.4), mcBlockMaterial('deepslate_brick'));
    basePed.position.set(0, -3.1, 0); basePed.receiveShadow = true; basePed.castShadow = true;
    hostGroup.add(basePed);
    const baseCap = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.4, 3.4), mcBlockMaterial('gold_block', { roughness: 0.28, metalness: 0.55 }));
    baseCap.position.set(0, -1.8, 0);
    hostGroup.add(baseCap);

    // 26 座有序黑曜石石碑（内环 12 + 外环 14，面向圆心呈庄重仪式感）
    const monolithGeo = new THREE.BoxGeometry(1.05, 3.8, 0.55);
    const trimGeo = new THREE.BoxGeometry(1.12, 0.28, 0.62);
    const matDark = new THREE.MeshStandardMaterial({ color: '#1b2744', roughness: 0.36, metalness: 0.56 });
    const matTrimOff = new THREE.MeshStandardMaterial({ color: '#2b395c', roughness: 0.4, metalness: 0.4 });
    const accentCols = ['#ffd25a', '#7dd3fc', '#5ce68a', '#d8b4fe'];
    const trimLitMats = accentCols.map((c) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.8, roughness: 0.2, metalness: 0.3 }));
    const beamGeo = new THREE.CylinderGeometry(0.045, 0.045, 1, 6);

    const monoliths = [];
    const beams = [];
    for (let i = 0; i < 26; i++) {
      const outer = i >= 12;
      const idx = outer ? i - 12 : i;
      const cnt = outer ? 14 : 12;
      // 对称半圆至大弧形排布，留出中央视野绝不杂乱遮挡
      const ang = lerp(-Math.PI * 0.86, Math.PI * 0.86, idx / (cnt - 1));
      const rad = outer ? 14.2 : 9.6;
      const y = outer ? 1.8 : -0.4;
      const pos = new THREE.Vector3(Math.sin(ang) * rad, y, -Math.cos(ang) * rad * 0.62 - 2.4);

      const mg = new THREE.Group();
      const body = new THREE.Mesh(monolithGeo, matDark);
      body.castShadow = true;
      const topTrim = new THREE.Mesh(trimGeo, matTrimOff);
      topTrim.position.y = 1.65;
      const midTrim = new THREE.Mesh(trimGeo, matTrimOff);
      midTrim.position.y = -1.65;
      mg.add(body, topTrim, midTrim);
      mg.position.copy(pos);
      mg.lookAt(0, y, 0);
      mg.userData = { topTrim, midTrim, litMat: trimLitMats[i % 4], actBt: 76.25 + i * 0.19, home: pos.clone() };
      hostGroup.add(mg);
      monoliths.push(mg);

      const bMat = new THREE.MeshBasicMaterial({ color: accentCols[i % 4], transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const beam = new THREE.Mesh(beamGeo, bMat);
      const target = new THREE.Vector3(0, 1.8, 0);
      const dir = target.clone().sub(pos);
      beam.position.copy(pos.clone().add(target).multiplyScalar(0.5));
      beam.scale.set(1, dir.length(), 1);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      hostGroup.add(beam);
      beams.push(beam);
    }
    scene.add(hostGroup);

    // ── PART B（84–92 拍）：风弹重锤一击定版 + 官方 3D Logo ──
    const mace = buildWindMace();
    mace.visible = false;
    scene.add(mace);

    const logo = buildLogo();
    logo.visible = false;
    scene.add(logo);

    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#86b9fe', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    halo.scale.setScalar(46);
    halo.position.set(0, 6.4, -4);
    scene.add(halo);

    const sparks = new VoxelSparks(88, { seed: 99, size: 0.44 });
    scene.add(sparks.mesh);

    const dust = new Dust(160, { px: 230, max: 7, seed: 105 });
    scene.add(dust.points);

    scene.userData = { cam, stars, lights, stage, flash, hostGroup, coreAnvil, monoliths, beams, mace, logo, halo, sparks, dust };
    env.s5 = scene;
  },

  frame(t, u, env) {
    const S = env.s5.userData;
    const { cam, stars, lights, flash, hostGroup, coreAnvil, monoliths, beams, mace, logo, halo, sparks, dust } = S;
    env.scene = env.s5; env.camera = cam;
    const bt = u / BP + 76;

    const converge = ein(sat((bt - EV.hostConverge) / 1.5), 2.2);
    const slamAge = (bt - EV.logoSlam) * BP;
    const slamP = decay(slamAge, 6.5);
    const finalPulse = decay((bt - EV.finalHit) * BP, 8.0);
    const isFinale = bt >= EV.logoSlam;

    // ── Part A: 26 座宿主石碑秩序点亮 → 82.5–84.0 拍向核心凝聚 ──
    hostGroup.visible = !isFinale;
    if (!isFinale) {
      hostGroup.scale.setScalar(Math.max(0.001, 1 - converge * 0.85));
      hostGroup.rotation.y = (bt - 76) * 0.055 + converge * 1.4;
      coreAnvil.rotation.set(t * 1.1, t * 1.6, 0);
      coreAnvil.scale.setScalar(1 + Math.sin(t * 5) * 0.06 + converge * 0.5);

      monoliths.forEach((mg, i) => {
        const lit = bt >= mg.userData.actBt;
        const pop = lit ? backOut(sat((bt - mg.userData.actBt) / 0.35), 1.5) : 0.88;
        mg.scale.set(1, pop, 1);
        mg.userData.topTrim.material = lit ? mg.userData.litMat : mg.userData.topTrim.material;
        mg.userData.midTrim.material = lit ? mg.userData.litMat : mg.userData.midTrim.material;
        beams[i].material.opacity = lit ? (0.28 + Math.sin(t * 5 + i) * 0.06) * (1 - converge * 0.6) : 0;
      });
    }

    // ── Part B: 第 83.3–84.22 拍风弹重锤凌空一击 → 极速退场让官方 3D Logo 100% 无遮挡闪耀！ ──
    const swingIn = sat((bt - 83.3) / 0.70);
    const swingOut = sat((bt - 84.02) / 0.24);
    mace.visible = bt >= 83.3 && swingOut < 1;
    if (mace.visible) {
      const phi = bt < EV.logoSlam ? lerp(1.4, 0, ein(swingIn, 2.6)) : -ein(swingOut, 2) * 2.1;
      mace.scale.setScalar(0.50);
      mace.rotation.set(0.1, -0.2, Math.PI / 2 - phi);
      mace.position.set(
        lerp(14, 10.5, swingIn) + ein(swingOut, 2) * 32,
        lerp(22, 12.2, ein(swingIn, 2.6)) + ein(swingOut, 2) * 28,
        -0.8,
      );
      mace.userData.cap.emissiveIntensity = 2.0 + slamP * 5.0;
      mace.userData.vortexA.rotation.z = t * 7;
      mace.userData.vortexB.rotation.z = -t * 9;
    }

    logo.visible = isFinale;
    if (isFinale) {
      const pop = backOut(sat((bt - EV.logoSlam) / 0.42), 1.6);
      const sq = 1 - slamP * 0.14;
      const baseS = 1.18 * pop * (1 + finalPulse * 0.035);
      logo.scale.set(baseS * (2 - sq), baseS * sq, baseS);
      logo.position.set(0, 6.2 + Math.sin((bt - EV.logoSlam) * 1.6) * 0.18, 0);
      logo.rotation.set(0.02, Math.sin((bt - EV.logoSlam) * 0.7) * 0.07, 0);
      halo.material.opacity = sat((bt - EV.logoSlam) / 0.3) * (0.24 + slamP * 0.25 + finalPulse * 0.12);
    } else {
      halo.material.opacity = 0.08 + converge * 0.22;
    }

    sparks.update(slamAge, [0, 6.2, 0.8], { dur: 1.25, colA: '#ffd25a', colB: '#7dd3fc', gravity: 20 });
    flash.intensity = slamP * 260 + finalPulse * 85;
    lights.userData.key.intensity = 2.45 + slamP * 1.1;

    // 摄像机：前半稳重平推环绕石碑 → 84 拍重击微震锁定品牌居中正视角！
    const amp = slamP * 0.65 + finalPulse * 0.18;
    if (!isFinale) {
      const p = sat((bt - 76) / 8);
      cam.position.set(Math.sin(p * 0.7) * 2.8, lerp(5.4, 3.8, p), lerp(28.5, 24.0, p) - converge * 4.5);
      cam.fov = 40 + converge * 10;
      cam.lookAt(0, 1.2, 0);
    } else {
      const settle = eout(sat((bt - EV.logoSlam) / 4.0), 2);
      cam.position.set(shake(t, 15) * amp, lerp(4.2, 3.2, settle) + shake(t, 16) * amp, lerp(31.5, 29.0, settle));
      cam.fov = 40 - slamP * 2.4;
      cam.lookAt(shake(t, 17) * amp * 0.3, 2.2 + shake(t, 18) * amp * 0.3, 0);
    }
    cam.updateProjectionMatrix();

    stars.rotation.y = t * 0.008;
    stars.material.uniforms.uTime.value = t;
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.05, r = 14 + c * 46;
      col.set(a > 0.45 ? '#ffd25a' : '#7dd3fc');
      const tw = 0.3 + 0.65 * hash1(i + Math.floor(t * 5));
      const yRise = ((d + t * 0.055) % 1) * 34 - 6;
      return [Math.cos(ang) * r, yRise, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.48 + b * 0.8];
    });
  },

  fx(t, u) {
    const bt = u / BP + 76;
    const converge = sat((bt - EV.hostConverge) / 1.5);
    const slamP = decay((bt - EV.logoSlam) * BP, 6.5);
    const fadeOut = sat((bt - EV.fadeOut) / 0.8);
    return {
      mb: bt >= 83.2 && bt <= 84.8 ? 8 : 3,
      ca: 0.22 + converge * 0.7 + slamP * 1.1,
      zoom: ein(converge, 2) * 0.18 + slamP * 0.18,
      flash: slamP * 0.18,
      flashCol: new THREE.Color('#fff5d8'),
      vig: 0.30,
      exposure: 1.08 + slamP * 0.08,
      sat: 1.10,
      warmth: 0.35,
      bloom: 0.32,
      fade: 1 - ein(fadeOut, 1.8),
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 76;

    // ── PART A（76–84 拍）：26+ AI 宿主 + 4 枚干净旗舰徽章 ──
    if (bt < EV.logoSlam) {
      const out = 1 - ein(sat((bt - EV.hostConverge) / 1.2), 2);
      if (out > 0.02) {
        cinemaTitle(ctx, '26+ AI 宿主一键接入', 960, 128, {
          size: 82, color: PAL.ink, alpha: sat((bt - 76) / 0.35) * out, ls: 4, strokeWidth: 4,
        });
        FLAGSHIP_HOSTS.forEach((name, idx) => {
          const hb = EV.hostBadges[idx];
          const p = sat((bt - hb) / 0.35);
          if (p <= 0) return;
          const pos = BADGE_POS[idx];
          bigBadge(ctx, pos.x, pos.y, name, {
            size: 56, padX: 38, h: 96, borderColor: pos.col,
            fillColor: 'rgba(8, 13, 28, 0.88)', textColor: PAL.ink,
            alpha: sat(p * 2.5) * out, scale: backOut(p, 1.7), radius: 20,
          });
        });
      }
      return;
    }

    // ── PART B（84–92 拍）：纯粹硬核品牌定版（踩原曲鼓掌拍瞬间锁入，稳帧大气收尾！） ──
    const slamP = decay((bt - EV.logoSlam) * BP, 7);
    const finalPulse = decay((bt - EV.finalHit) * BP, 8);

    // 1. MODCRAFTING 主字标（第 85 拍瞬间锁入，告别慢吞吞逐字打字！）
    const wmP = sat((bt - EV.wordmarkLock) / 0.35);
    if (wmP > 0) {
      const e = backOut(wmP, 1.5);
      const sc = lerp(1.14, 1.0, e) * (1 + finalPulse * 0.025);
      const y = 718 + (1 - e) * 26;
      ctx.save();
      ctx.globalAlpha = sat(wmP * 2.4);
      ctx.translate(W / 2, y);
      ctx.scale(sc, sc);
      ctx.font = `900 108px ${FONT.wide}`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const wMod = ctx.measureText('MOD').width;
      const wCraft = ctx.measureText('CRAFTING').width;
      const total = wMod + wCraft;
      ctx.shadowColor = 'rgba(4, 8, 20, 0.72)'; ctx.shadowBlur = 22; ctx.shadowOffsetY = 8;
      ctx.fillStyle = PAL.gold;
      ctx.fillText('MOD', -total / 2, 0);
      ctx.fillStyle = PAL.ink;
      ctx.fillText('CRAFTING', -total / 2 + wMod, 0);
      ctx.restore();
    }

    // 2. 中文 Slogan（第 86 拍锁入）
    const tgP = sat((bt - EV.taglineLock) / 0.35);
    if (tgP > 0) {
      cinemaTitle(ctx, TAGLINE, W / 2, 818 + (1 - expoOut(tgP)) * 18, {
        size: 58, color: PAL.ink, alpha: sat(tgP * 2.2), ls: 12, shadowAlpha: 0.55,
      });
    }

    // 3. GitHub 仓库地址（第 87 拍锁入，磨砂金边胶囊）
    const rpP = sat((bt - EV.repoLock) / 0.4);
    if (rpP > 0) {
      ctx.save();
      ctx.globalAlpha = sat(rpP * 2.2);
      const pw = 1140, ph = 86;
      const px = (W - pw) / 2;
      const py = 900 + (1 - expoOut(rpP)) * 18;
      rr(ctx, px, py, pw, ph, 43);
      ctx.fillStyle = 'rgba(8, 14, 30, 0.90)'; ctx.fill();
      ctx.strokeStyle = 'rgba(255, 210, 90, 0.65)'; ctx.lineWidth = 2.5; ctx.stroke();
      text(ctx, REPO_URL, W / 2, py + ph / 2 + 2, {
        size: 46, font: FONT.mono, weight: 700, color: PAL.gold, align: 'center', base: 'middle',
      });
      ctx.restore();
    }
  },
};
