// S0 SPARK（0–4 拍，0.0–2.0s）：
// v16 黄金 2 秒停刷开屏！
//   - 第 0 帧即拉满电影质感：PMREM 金属反射 + 无缝羽化深空法阵地板（彻底告别丑黑圆弧切割天空！）+ 体积聚光柱 + 28 枚环绕蓄能体素晶块！
//   - 顶部「MODCRAFTING · 开源 AI 模组工坊」+ 双色 96px 爆款大字「一句话，让 AI 造 MC 模组」（金白强对比，手机横屏 0.15s 秒懂！）
//   - 底部 Cursor/Apple 级玻璃指令框：第 0 帧已敲入「帮我造星辉重」，1.12s 敲完留 0.25s 完整阅读，1.375s 回车化作能量光束贯入重锤、冲穿风弹传送门无缝俯冲晴空！

import * as THREE from 'three';
import { B, BP, EV, PROMPT_TEXT } from '../timeline.js';
import { sat, lerp, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, rgba, shake, noise1, hash1 } from '../gfx.js';
import { glassPrompt, cinemaTitle, measure, rr, text } from '../ui.js';
import { makeCinemaSky, makeEnvMap, makeCinemaLights, makeStars, makeSpotlightStage, Dust, VoxelSparks, WarpLines } from '../world.js';
import { buildWindMace } from '../vox.js';

const W = 1920, H = 1080, CX = 960;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

export const s0 = {
  id: 's0', from: 0, to: 4,
  init(env) {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(46, 16 / 9, 0.1, 1500);
    const skyOpts = {
      zenith: '#020714', mid: '#071535', horizon: '#163570', ground: '#030816',
      haloColor: '#4fa8ff', haloStrength: 0.42, sunDir: [0, 0.22, -1],
    };
    const sky = makeCinemaSky('studio', skyOpts);
    scene.add(sky);
    scene.environment = makeEnvMap(env.renderer, 'studio', skyOpts);
    scene.fog = new THREE.FogExp2('#050d22', 0.0062);

    const stars = makeStars(1300, 420, 11);
    stars.material.uniforms.uScale.value = 0.85;
    stars.material.uniforms.uGain.value = 0.95;
    scene.add(stars);

    const lights = makeCinemaLights('studio', { shadow: false });
    lights.userData.key.intensity = 3.1;
    lights.userData.key.position.set(12, 18, 22);
    lights.userData.rim.intensity = 1.8;
    scene.add(lights);

    // 无缝渐隐能量网格舞台（边缘平滑羽化，绝无黑弧切天！）
    const stage = makeSpotlightStage({
      floorY: -7.8, beamColor: '#66c2ff', beamOpacity: 0.13,
      floorColor: '#071229', ringColor: '#5ce6ff', accentColor: '#ffd25a',
    });
    scene.add(stage);

    // ── 核心 3D 视觉钩子：英雄比例星辉风弹重锤 ──
    const maceAnchor = new THREE.Group();
    const mace = buildWindMace();
    mace.scale.setScalar(0.35);
    mace.position.set(0, -3.7, 0);
    maceAnchor.add(mace);
    maceAnchor.position.set(0, -0.15, 0);
    scene.add(maceAnchor);

    // 三层嵌套 3D 风弹传送门光环
    const portalMatA = new THREE.MeshBasicMaterial({ color: '#60e6ff', transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const portalRingA = new THREE.Mesh(new THREE.TorusGeometry(4.0, 0.10, 12, 64), portalMatA);
    portalRingA.position.set(0, -0.15, -0.5);
    scene.add(portalRingA);

    const portalMatB = new THREE.MeshBasicMaterial({ color: '#ffd25a', transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const portalRingB = new THREE.Mesh(new THREE.TorusGeometry(5.3, 0.08, 10, 64), portalMatB);
    portalRingB.position.set(0, -0.15, -1.2);
    scene.add(portalRingB);

    const portalMatC = new THREE.MeshBasicMaterial({ color: '#a78bfa', transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const portalRingC = new THREE.Mesh(new THREE.TorusGeometry(6.6, 0.055, 8, 64), portalMatC);
    portalRingC.position.set(0, -0.15, -1.9);
    scene.add(portalRingC);

    // 28 枚环绕锻造体素微块（象征「文字正在实时凝聚成 3D 模组方块」！）
    const shardCount = 28;
    const shardGeo = new THREE.BoxGeometry(0.46, 0.46, 0.46);
    const shardMat = new THREE.MeshStandardMaterial({
      color: '#ffffff', roughness: 0.25, metalness: 0.65,
      emissive: '#38bdf8', emissiveIntensity: 0.65,
    });
    const shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, shardCount);
    const shardSeeds = Array.from({ length: shardCount }, (_, i) => ({
      ang: (i / shardCount) * TAU + hash1(i * 3.1) * 0.4,
      r: 5.5 + hash1(i * 7.3) * 5.2,
      y: (hash1(i * 11.7) - 0.5) * 6.5,
      spd: (0.65 + hash1(i * 5.9) * 0.85) * (i % 2 ? 1 : -1),
      sc: 0.55 + hash1(i * 13.1) * 0.9,
      col: i % 3 === 0 ? '#ffd25a' : i % 3 === 1 ? '#60e6ff' : '#c084fc',
    }));
    const cTmp = new THREE.Color();
    shardSeeds.forEach((sd, i) => { cTmp.set(sd.col); shardMesh.setColorAt(i, cTmp); });
    shardMesh.instanceColor.needsUpdate = true;
    scene.add(shardMesh);

    const maceLight = new THREE.PointLight('#66dcff', 68, 70, 1.3);
    maceLight.position.set(0, 2.5, 6.8);
    scene.add(maceLight);
    const goldLight = new THREE.PointLight('#ffd25a', 52, 60, 1.35);
    goldLight.position.set(-5.5, -1.2, 8.5);
    scene.add(goldLight);

    const warp = new WarpLines(210, 17);
    scene.add(warp.lines);

    const sparks = new VoxelSparks(80, { seed: 23, size: 0.36 });
    scene.add(sparks.mesh);

    const dust = new Dust(280, { px: 260, max: 7.5, seed: 19 });
    scene.add(dust.points);

    scene.userData = {
      cam, stars, stage, maceAnchor, mace,
      portalRingA, portalMatA, portalRingB, portalMatB, portalRingC, portalMatC,
      shardMesh, shardSeeds,
      maceLight, goldLight, warp, sparks, dust,
    };
    env.s0 = scene;
  },

  frame(t, u, env) {
    const S = env.s0.userData;
    const {
      cam, stars, stage, maceAnchor, mace,
      portalRingA, portalMatA, portalRingB, portalMatB, portalRingC, portalMatC,
      shardMesh, shardSeeds,
      maceLight, goldLight, warp, sparks, dust,
    } = S;
    env.scene = env.s0; env.camera = cam;
    const bt = u / BP; // 0..4 拍

    const charge = sat(bt / EV.send);
    const sendAge = (bt - EV.send) * BP;
    const sendP = decay(sendAge, 8.2);
    const portalP = sat((bt - EV.portal) / 1.05);
    const portalE = ein(portalP, 2.2);

    const lastKey = EV.type.filter((b) => bt >= b).pop();
    const keyPulse = lastKey !== undefined ? decay((bt - lastKey) * BP, 18) : 0;

    // 地板能量脉动同步充能
    stage.userData.floorMat.uniforms.uTime.value = t;
    stage.userData.floorMat.uniforms.uPulse.value = charge * 0.65 + sendP * 1.4 + portalE * 1.2;

    // 3D 重锤：第 0 帧即为满尺寸英雄姿态（不再从 0 弹出显得空洞！），随击键蓄能前倾，回车后向右侧甩开冲门！
    const settle = lerp(1.06, 1.0, expoOut(sat(bt / 0.4)));
    maceAnchor.scale.setScalar(settle * (1.0 + keyPulse * 0.032 + sendP * 0.16 + portalE * 0.72));
    maceAnchor.position.set(
      lerp(0, 4.2, portalE),
      -0.15 + Math.sin(t * 3.4) * 0.22 - portalE * 1.3,
      lerp(0, 6.8, portalE),
    );
    maceAnchor.rotation.set(
      lerp(0.16, -0.82, portalE),
      0.38 + t * (1.05 + charge * 1.15) + portalE * 2.0,
      lerp(-0.54, -0.18, portalE) + Math.sin(t * 2.5) * 0.05,
    );
    mace.userData.vortexA.rotation.z = t * (6.2 + charge * 9.0 + portalP * 16.0);
    mace.userData.vortexB.rotation.z = -t * (8.0 + charge * 11.0 + portalP * 18.0);
    mace.userData.cap.emissiveIntensity = 2.4 + charge * 2.2 + keyPulse * 1.6 + sendP * 5.2 + portalP * 3.5;

    // 环绕重锤向内坍缩聚能的 28 枚体素块（回车后向外加速飞掠镜头！）
    shardSeeds.forEach((sd, i) => {
      const ang = sd.ang + t * sd.spd * (1.0 + charge * 1.4);
      const r = lerp(sd.r, sd.r * 0.52, charge * 0.85) + portalE * 14.0;
      const y = sd.y * (1 - charge * 0.32) + Math.sin(t * 2.6 + i) * 0.35;
      const z = Math.sin(ang) * r * 0.65 + portalE * 28.0;
      _p.set(Math.cos(ang) * r, y, z);
      _e.set(t * 1.8 + i, t * 2.3 + i, 0);
      _q.setFromEuler(_e);
      const sc = sd.sc * (1 + keyPulse * 0.18 + sendP * 0.35);
      _s.set(sc, sc, sc);
      _m.compose(_p, _q, _s);
      shardMesh.setMatrixAt(i, _m);
    });
    shardMesh.instanceMatrix.needsUpdate = true;

    // 三层传送门光环
    portalRingA.rotation.set(0.36 + Math.sin(t * 2.1) * 0.12, t * 0.95, t * 1.7);
    portalRingA.scale.setScalar(lerp(0.96, 1.22, charge) + keyPulse * 0.045 + portalE * 5.2);
    portalMatA.opacity = (0.55 + charge * 0.34 + sendP * 0.28) * (1 - sat((portalP - 0.82) / 0.18));

    portalRingB.rotation.set(-0.44 + Math.cos(t * 1.9) * 0.1, -t * 0.82, -t * 1.3);
    portalRingB.scale.setScalar(lerp(0.94, 1.26, charge) + portalE * 6.8);
    portalMatB.opacity = (0.42 + charge * 0.30 + sendP * 0.36) * (1 - sat((portalP - 0.82) / 0.18));

    portalRingC.rotation.set(0.62, t * 0.55, -t * 0.9);
    portalRingC.scale.setScalar(lerp(0.92, 1.18, charge) + portalE * 8.2);
    portalMatC.opacity = (0.26 + charge * 0.24 + sendP * 0.32) * (1 - sat((portalP - 0.80) / 0.20));

    maceLight.intensity = 65 + charge * 55 + keyPulse * 30 + sendP * 190 + portalE * 210;
    goldLight.intensity = 48 + charge * 38 + sendP * 140;

    if (sendAge >= 0) {
      sparks.update(sendAge, [0, 0.8, 1.0], { dur: 0.78, colA: '#ffd25a', colB: '#60e6ff', gravity: 8 });
    } else {
      sparks.update(-1, [0, 0, 0]);
    }

    // 穿门加速 3D 光速线
    const warpGain = sat((bt - EV.send + 0.22) / 0.52);
    warp.lines.visible = warpGain > 0.02;
    if (warp.lines.visible) {
      const len = 4.0 + portalE * 22.0;
      warp.update((i, a, b, c) => {
        const ang = a * TAU;
        const rad = 2.4 + b * 12.5;
        const z = 18 - ((c * 60 + t * (36 + portalE * 88)) % 60);
        const col = a > 0.45 ? [0.45, 0.92, 1.0] : [1.0, 0.86, 0.40];
        return [Math.cos(ang) * rad, 0.6 + Math.sin(ang) * rad, z, len, col[0] * warpGain, col[1] * warpGain, col[2] * warpGain];
      });
    }

    // 摄像机：开场带呼吸推镜张力 → 回车冲击震荡 → 1.48–2.0s 全速穿越传送门冲进 S1 晴空！
    const push = eout(sat(bt / 2.75), 1.4) * 4.4;
    const amp = 0.03 + sendP * 0.42 + portalP * 0.36;
    cam.position.set(
      Math.sin(t * 0.8) * 0.5 + shake(t, 1) * amp,
      0.85 + shake(t, 2) * amp,
      23.2 - push - portalE * 23.0,
    );
    cam.fov = 46 + portalE * 42;
    cam.lookAt(0, 0.55, -12);
    cam.updateProjectionMatrix();

    stage.userData.beamMat.opacity = 0.13 + charge * 0.10 + sendP * 0.16;
    stars.rotation.y = t * 0.028;
    stars.material.uniforms.uTime.value = t;

    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * (0.30 + b * 0.48 + charge * 0.55);
      const r0 = lerp(15 + c * 32, 3.8 + c * 13, charge * 0.68);
      let x = Math.cos(ang) * r0;
      let y = 0.6 + (d - 0.5) * 24 * (1 - charge * 0.35);
      let z = -4 + Math.sin(ang) * r0 * 0.55;
      if (portalP > 0) z += portalE * 42;
      col.set(a > 0.50 ? '#ffd25a' : '#66e0ff');
      const tw = (0.48 + 0.52 * noise1(t * 6 + a * 40)) * (0.80 + charge * 0.85 + sendP * 1.6);
      return [x, y, z, col.r * tw, col.g * tw, col.b * tw, 0.65 + b * 1.1];
    });
  },

  fx(t, u) {
    const bt = u / BP;
    const send = decay(u - B(EV.send), 10);
    const portal = sat((bt - EV.portal) / 1.05);
    return {
      mb: portal > 0.18 ? 6 : 3,
      ca: 0.22 + send * 1.05 + portal * 1.55,
      zoom: send * 0.14 + ein(portal, 2.0) * 0.46,
      flash: ein(sat((bt - 3.62) / 0.38), 2.1) * 0.94,
      flashCol: new THREE.Color('#e8f7ff'),
      vig: 0.24 * (1 - portal),
      exposure: 1.12 + portal * 0.36,
      sat: 1.14,
      warmth: 0.22,
      bloom: 0.36,
      streak: 0.16 + send * 0.35 + portal * 0.32,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP;
    const sendA = sat((bt - EV.send) / 0.16);
    const fadeUI = 1 - ein(sendA, 1.8);

    // 1. 顶部 0.15s 秒懂大字（第 0 帧即高清晰满透明度，零慢吞吞淡入耽误黄金首屏！）
    const intro = expoOut(sat((u + 0.06) / 0.18));
    const liftOut = ein(sendA, 2.0) * -52;
    const titleA = fadeUI;
    if (titleA > 0.01) {
      // 极简眉标胶囊：点明「开源」硬核价值
      const kStr = 'MODCRAFTING  ·  开源 AI 模组工坊';
      const kw = measure(ctx, kStr, { size: 34, font: FONT.sans, weight: 800, ls: 3.5 }) + 64;
      const ky = 84 + (1 - intro) * 10 + liftOut;
      ctx.save();
      ctx.globalAlpha = titleA;
      ctx.translate(CX, ky);
      rr(ctx, -kw / 2, -26, kw, 52, 26);
      ctx.fillStyle = 'rgba(7, 14, 30, 0.72)'; ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = rgba(PAL.gold, 0.65); ctx.stroke();
      // 左侧绿光开源脉冲点
      ctx.fillStyle = PAL.green;
      ctx.shadowColor = PAL.green; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(-kw / 2 + 24, 0, 5.5, 0, TAU); ctx.fill();
      ctx.shadowBlur = 0;
      text(ctx, kStr, 10, 2, { size: 34, font: FONT.sans, weight: 800, color: '#f4e3b2', align: 'center', base: 'middle', ls: 3.5 });
      ctx.restore();

      // 主标题：双色强焦点「一句话，让」纯白 + 「AI 造 MC 模组」鎏金高光！
      const hy = 180 + (1 - intro) * 14 + liftOut;
      const partA = '一句话，让 ';
      const partB = 'AI 造 MC 模组';
      const sz = 96;
      const wA = measure(ctx, partA, { size: sz, font: FONT.display, weight: 900, ls: 4 });
      const wB = measure(ctx, partB, { size: sz, font: FONT.display, weight: 900, ls: 4 });
      const xStart = CX - (wA + wB) / 2;
      cinemaTitle(ctx, partA, xStart, hy, {
        size: sz, color: '#ffffff', align: 'left', base: 'middle', alpha: titleA, ls: 4, strokeWidth: 4.5,
      });
      cinemaTitle(ctx, partB, xStart + wA, hy, {
        size: sz, gradient: ['#fff3c4', '#ffbe3d'], accent: '#ffd25a',
        align: 'left', base: 'middle', alpha: titleA, ls: 4, strokeWidth: 4.5,
      });
    }

    // 2. 下方极速磨砂指令框：第 0 帧即已打入前 6 字「帮我造星辉重」，1.12s 敲完留足阅读，1.375s 化作光束注入重锤！
    const bw = 1440, bh = 126, bx = (W - bw) / 2, by = 834;
    const typedN = Math.max(6, EV.type.filter((b) => bt >= b).length);
    const typed = [...PROMPT_TEXT].slice(0, typedN).join('');
    const boxFade = 1 - ein(sat((bt - EV.send) / 0.34), 2.0);
    const boxA = boxFade;
    if (boxA > 0.01) {
      const pullToMace = ein(sat((bt - EV.send) / 0.34), 2.2);
      const cyNow = lerp(by + bh / 2 + (1 - intro) * 12, 515, pullToMace);
      const scX = lerp(0.98, 1, intro) * lerp(1.0, 0.20, pullToMace);
      const scY = lerp(0.98, 1, intro) * lerp(1.0, 0.42, pullToMace);

      ctx.save();
      ctx.globalAlpha = boxA;
      ctx.translate(CX, cyNow);
      ctx.scale(scX, scY);
      ctx.translate(-CX, -(by + bh / 2));

      const last = EV.type.filter((b) => bt >= b).pop();
      if (last !== undefined && bt < EV.send) {
        const kp = (bt - last) / 0.30;
        if (kp < 1) {
          const cw = measure(ctx, typed, { size: 50, font: FONT.sans, weight: 800 });
          ctx.save();
          ctx.strokeStyle = PAL.gold;
          ctx.globalAlpha = (1 - kp) * 0.55 * boxA;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(bx + 148 + cw, by + bh / 2, 10 + kp * 72, 0, TAU);
          ctx.stroke();
          ctx.restore();
        }
      }
      glassPrompt(ctx, bx, by, bw, bh, typed, {
        t: u, pulse: decay(u - B(EV.send), 6), caret: bt < EV.send, btnLabel: '生成',
      });
      ctx.restore();
    }

    // 3. 回车瞬间：金青光束从指令框直冲中央 3D 风弹重锤
    if (bt >= EV.send && bt < 3.85) {
      const sp = sat((bt - EV.send) / 0.42);
      const beamA = Math.sin(sp * Math.PI);
      if (beamA > 0.02) {
        ctx.save();
        ctx.globalAlpha = beamA * 0.95;
        const g = ctx.createLinearGradient(CX, 860, CX, 495);
        g.addColorStop(0, rgba(PAL.gold, 0));
        g.addColorStop(0.45, PAL.gold);
        g.addColorStop(1, '#ffffff');
        ctx.shadowColor = PAL.gold;
        ctx.shadowBlur = 36;
        ctx.fillStyle = g;
        const bwBeam = lerp(30, 8, sp);
        ctx.fillRect(CX - bwBeam / 2, 495, bwBeam, 365 * (1 - sp * 0.5));
        ctx.restore();
      }
    }
  },
};
