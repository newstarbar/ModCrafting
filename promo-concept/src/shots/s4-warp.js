// S4 TRUTH & DRAGON CLIMAX（60–76 拍，30.0–38.0s，Drop #2 高潮 → 36.0s Final Drop）：
// 彻底解决树干遮挡！打造 100% 无遮挡开阔月夜森林高坡（四周轮廓橡树环绕 + 发光月夜河谷 + 巨型满月 + 萤火虫）：
//   60–64 拍：龙甲史蒂夫沿星石林径疾冲，一剑劈碎红框玻璃巨字「截图不算验证」→「真编译 · 真运行」
//   64–72 拍：镜头低仰角将龙甲史蒂夫 + 悦灵 + 巨型满月 + 全尺寸展翼俯冲末影龙 100% 清晰无遮挡史诗同框！
//   72–76 拍（36.0s 终极 Drop）：剑气与龙息对撞 0.22s 电影顿帧冲击波 → 5 颗视觉绿灯齐亮 + 巨字「实机 PASS」落印！

import * as THREE from 'three';
import { BP, EV } from '../timeline.js';
import { sat, lerp, smooth, eout, ein, expoOut, backOut, decay, TAU, PAL, shake, hash1 } from '../gfx.js';
import { cinemaTitle, bigBadge, rr } from '../ui.js';
import { makeCinemaSky, makeCinemaLights, makeStars, makeVoxelClouds, VoxelSparks, Dust, glowTexture } from '../world.js';
import { mcBlockMaterial } from '../textures.js';
import { createSteveRig } from '../assets3d/steve.ts';
import { attachArmor } from '../assets3d/armor.ts';
import { createAllayRig } from '../assets3d/allay.ts';
import { createDragonRig } from '../assets3d/dragon.ts';

const SHARDS = Array.from({ length: 18 }, (_, i) => ({
  dx: (hash1(i * 3.1 + 1) - 0.5) * 620,
  dy: (hash1(i * 5.7 + 2) - 0.45) * 340,
  rot: (hash1(i * 7.3 + 3) - 0.5) * 5.2,
  w: 32 + hash1(i * 2.9 + 4) * 54,
  h: 22 + hash1(i * 4.1 + 5) * 38,
  ox: (hash1(i * 6.3 + 6) - 0.5) * 480,
  oy: (hash1(i * 8.9 + 7) - 0.5) * 120,
}));

const _m = new THREE.Matrix4();

export const s4 = {
  id: 's4', from: 60, to: 76,
  init(env) {
    const scene = new THREE.Scene();
    const sky = makeCinemaSky('moon', {
      zenith: '#071128', mid: '#12264d', horizon: '#2a4d82', ground: '#0b1830',
      sunDir: [0.06, 0.24, -0.97],
      sunColor: '#f5faff',
      haloColor: '#7cb5ff',
      sunSize: 0.11,
      haloPower: 8.5,
      haloStrength: 0.72,
    });
    scene.add(sky);
    scene.fog = new THREE.FogExp2('#162c52', 0.0095);

    const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 1600);
    const stars = makeStars(1500, 420, 71);
    stars.material.uniforms.uScale.value = 0.75;
    stars.material.uniforms.uGain.value = 0.85;
    scene.add(stars);

    const clouds = makeVoxelClouds({
      count: 20, y: 34, spread: 240, zMin: -240, zMax: -20,
      color: '#8eb2e6', emissive: '#385d99', emissiveIntensity: 0.35, opacity: 0.52, seed: 73,
    });
    scene.add(clouds);

    // 充沛可读的月夜电影三点布光（绝不发黑发死！）
    const lights = makeCinemaLights('moon', { shadow: true, shadowRange: 34 });
    lights.userData.hemi.intensity = 1.18;
    lights.userData.key.intensity = 2.65;
    lights.userData.key.position.set(-10, 32, 24); // 正侧银白月光，让史蒂夫龙甲与末影龙鳞片清晰反光！
    lights.userData.rim.intensity = 1.55;
    lights.userData.rim.color.set('#c084fc');
    scene.add(lights);

    // ── 100% 无遮挡开阔月夜森林高坡（中央 26 格宽视野绝对敞亮，轮廓树仅列两侧远端！） ──
    const blkGeo = new THREE.BoxGeometry(2, 2, 2);
    const grassMat = mcBlockMaterial('grass', { roughness: 0.88 });
    const stoneMat = mcBlockMaterial('deepslate_brick', { roughness: 0.8 });
    const cobbleMat = mcBlockMaterial('cobble', { roughness: 0.86 });
    const oreMat = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.55, roughness: 0.45 });
    const logMat = mcBlockMaterial('oak_log');
    const leafMat = mcBlockMaterial('leaves');
    const lampMat = mcBlockMaterial('lantern', { emissiveIntensity: 1.25 });

    // 分层地形草地与中央石砖决战高坡
    const grassList = [], pathList = [];
    for (let x = -22; x <= 22; x++) {
      for (let z = -22; z <= 14; z++) {
        const isPath = Math.abs(x) <= 2 && z >= -10 && z <= 12;
        const hill = (Math.abs(x) > 10 || z < -12) ? Math.round(Math.min(3, (Math.max(Math.abs(x) - 10, -z - 12)) * 0.25)) : 0;
        const pos = [x * 2, -1 + hill * 2, z * 2];
        if (isPath) pathList.push(pos);
        else grassList.push(pos);
      }
    }
    const grassIm = new THREE.InstancedMesh(blkGeo, grassMat, grassList.length);
    grassList.forEach(([x, y, z], i) => { _m.makeTranslation(x, y, z); grassIm.setMatrixAt(i, _m); });
    grassIm.receiveShadow = true;
    scene.add(grassIm);

    const pathIm = new THREE.InstancedMesh(blkGeo, cobbleMat, pathList.length);
    pathList.forEach(([x, y, z], i) => { _m.makeTranslation(x, y, z); pathIm.setMatrixAt(i, _m); });
    pathIm.receiveShadow = true;
    scene.add(pathIm);

    // 沿决战大道外侧设 4 盏暖金古风路灯（外移至 |x|=10.5，100% 避让相机轨道！）
    for (const [lx, lz] of [[-10.5, 8], [10.5, 8], [-10.5, -4], [10.5, -4]]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.9, 4.4, 0.9), logMat);
      post.position.set(lx, 2.2, lz); post.castShadow = true; scene.add(post);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), lampMat);
      lamp.position.set(lx, 5.0, lz); scene.add(lamp);
      const pl = new THREE.PointLight('#ffba5a', 18, 24, 1.6);
      pl.position.set(lx, 5.2, lz); scene.add(pl);
    }

    // 决战终点星辉祭坛台（z = -8，史蒂夫冲刺落脚处）
    for (let x = -2; x <= 2; x++) {
      const b = new THREE.Mesh(blkGeo, Math.abs(x) === 1 ? oreMat : stoneMat);
      b.position.set(x * 2, 0.2, -8); b.receiveShadow = true; b.castShadow = true;
      scene.add(b);
    }

    // 仅在左右远端（|x| >= 15 或 z <= -24）点缀轮廓橡树，100% 保证相机与视野绝不撞树！
    const addRimTree = (tx, tz, sc = 1) => {
      const tg = new THREE.Group();
      const tr = new THREE.Mesh(new THREE.BoxGeometry(2.0, 8.0, 2.0), logMat);
      tr.position.y = 4.0; tr.castShadow = true; tg.add(tr);
      const lf1 = new THREE.Mesh(new THREE.BoxGeometry(7.2, 4.0, 7.2), leafMat);
      lf1.position.y = 9.0; lf1.castShadow = true; tg.add(lf1);
      const lf2 = new THREE.Mesh(new THREE.BoxGeometry(4.6, 3.0, 4.6), leafMat);
      lf2.position.y = 12.2; lf2.castShadow = true; tg.add(lf2);
      tg.position.set(tx, 0, tz); tg.scale.setScalar(sc);
      scene.add(tg);
    };
    const treeSpots = [
      [-18, 4, 1.1], [18, 3, 1.15], [-20, -8, 1.25], [20, -9, 1.2],
      [-18, -22, 1.35], [18, -23, 1.3], [-26, -15, 1.4], [26, -16, 1.4],
    ];
    treeSpots.forEach(([x, z, sc]) => addRimTree(x, z, sc));

    // 史蒂夫（全套 64px 龙裔盔甲 + 发光龙裔巨剑）
    const steveRig = createSteveRig();
    steveRig.pickaxe.visible = false;
    steveRig.shadow.visible = false;
    const armorRig = attachArmor(steveRig);
    armorRig.setAll(1);
    scene.add(steveRig.root);

    // 悦灵伴飞
    const allayRig = createAllayRig();
    allayRig.shadow.visible = false;
    scene.add(allayRig.root);
    scene.add(allayRig.trail);

    // 全尺寸高精度 3D 末影龙（无任何遮挡物，展翼掠月！）
    const dragonRig = createDragonRig();
    scene.add(dragonRig.root);

    // 剑龙对撞冲击波 + 强氛围光
    const clashRingMat = new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const clashRing = new THREE.Mesh(new THREE.TorusGeometry(1, 0.16, 12, 56), clashRingMat);
    clashRing.rotation.x = Math.PI * 0.42;
    scene.add(clashRing);

    const dragonLight = new THREE.PointLight('#e879f9', 65, 75, 1.3);
    scene.add(dragonLight);
    const swordLight = new THREE.PointLight('#60e6ff', 38, 42, 1.4);
    scene.add(swordLight);

    const clashGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: '#bfeaff', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    clashGlow.scale.setScalar(15);
    scene.add(clashGlow);

    const sparks = new VoxelSparks(90, { seed: 91, size: 0.40 });
    scene.add(sparks.mesh);

    const fireflies = new Dust(200, { px: 230, max: 7, seed: 83 });
    scene.add(fireflies.points);

    scene.userData = {
      cam, stars, clouds, lights, steveRig, armorRig, allayRig, dragonRig,
      clashRing, clashRingMat, dragonLight, swordLight, clashGlow, sparks, fireflies,
    };
    env.s4 = scene;
  },

  frame(t, u, env) {
    const S = env.s4.userData;
    const { cam, stars, clouds, steveRig, armorRig, allayRig, dragonRig, clashRing, clashRingMat, dragonLight, swordLight, clashGlow, sparks, fireflies } = S;
    env.scene = env.s4; env.camera = cam;
    const bt = u / BP + 60;

    // 电影顿帧：第 72.0 拍对撞瞬间定格 0.22s，力量感炸裂！
    const clashAge = (bt - EV.clash) * BP;
    const freezeTime = bt >= EV.clash && bt < EV.clash + 0.44 ? (EV.clash - 60) * BP + 30 : t;

    // 史蒂夫沿开阔石砖大道从 z = +8.5 疾冲至 z = -4.2（面向 -Z 满月与末影龙！）
    const dashP = sat((bt - 60.0) / 11.2);
    const sx = lerp(-1.8, -2.4, eout(dashP, 1.5));
    const sz = lerp(8.5, -4.2, eout(dashP, 1.4));
    const running = bt < 70.8;
    const stride = running ? Math.sin((bt - 60) * 5.2) : 0;

    const cleaveAge = bt - EV.shatter;
    let armRSwing = -stride * 0.7 - 0.25;
    let lean = running ? 0.18 : 0.08;
    if (cleaveAge >= -0.55 && cleaveAge < 0.75) {
      armRSwing = cleaveAge < 0 ? lerp(-0.3, -2.5, sat((cleaveAge + 0.55) / 0.55)) : lerp(-2.5, 0.35, eout(sat(cleaveAge / 0.25), 2.5));
      lean = cleaveAge < 0 ? -0.1 : 0.34;
    } else if (bt >= 69.8) {
      const raiseP = sat((bt - 69.8) / 2.0);
      const slashP = sat((bt - EV.clash) / 0.35);
      armRSwing = bt < EV.clash ? lerp(-0.4, -2.65, eout(raiseP, 2)) : lerp(-2.65, -0.55, eout(slashP, 2.5));
      lean = bt < EV.clash ? lerp(0.12, -0.18, raiseP) : lerp(-0.18, 0.38, slashP);
    }

    const leap = bt >= 70.6 && bt < 73.2 ? Math.sin(sat((bt - 70.6) / 2.6) * Math.PI) * 2.4 : 0;
    steveRig.update({
      x: sx, y: 0.05 + leap, z: sz,
      yaw: Math.PI - 0.22, // 面向右前方 -Z 俯冲而来的末影龙！
      scale: 2.05,
      lean, bob: running ? Math.abs(stride) * 0.1 : 0.02,
      headPitch: bt >= 64 ? -0.28 : -0.06,
      face: bt >= 69 ? 'excited' : 'confident',
      cape: true, capeWave: 0.85 + decay(clashAge, 5) * 1.2,
      legL: { swing: running ? -stride * 0.85 : -0.35, bend: running ? Math.max(0, stride) * 0.6 : 0.25 },
      legR: { swing: running ? stride * 0.85 : 0.4, bend: running ? Math.max(0, -stride) * 0.6 : 0.2 },
      armL: { swing: running ? stride * 0.75 : 0.45, bend: 0.35, spread: 0.22 },
      armR: { swing: armRSwing, bend: 0.34, spread: 0.18 },
    }, freezeTime);
    armorRig.update(freezeTime);
    swordLight.position.set(sx + 1.2, 3.2 + leap, sz - 1.0);
    swordLight.intensity = 34 + decay(clashAge, 4) * 140;

    // 悦灵紧随史蒂夫左上方领航
    allayRig.update({
      x: sx - 2.6 + Math.sin(t * 3.4) * 0.6,
      y: 4.2 + Math.sin(t * 4.8) * 0.45 + leap * 0.5,
      z: sz - 1.2,
      yaw: Math.PI - 0.25,
      scale: 2.1, wing: 1.0, glow: 1.2, tilt: Math.sin(t * 3.4) * 0.18,
    }, freezeTime);

    // 巨型 3D 末影龙：开场即在满月前雄伟盘旋，66..72 拍低空俯冲迎战史蒂夫，72..76 拍冲击震起展翼霸屏！
    const swoop = smooth(sat((bt - 64.5) / 7.5));
    const rebound = eout(sat((bt - EV.clash - 0.4) / 3.6), 2.0);
    const dx = lerp(-8.5, 4.2, swoop) + rebound * 3.5;
    const dy = lerp(17.5, 7.6, swoop) + Math.sin(freezeTime * 2.4) * 0.65 + rebound * 4.8;
    const dz = lerp(-26.0, -12.5, swoop) - rebound * 4.5;
    dragonRig.update({
      x: dx, y: dy, z: dz,
      yaw: lerp(0.55, -0.35, swoop) - rebound * 0.25,
      scale: 2.15,
      flap: Math.sin(freezeTime * 4.6),
      wingSpread: lerp(0.92, 1.12, swoop),
      bodyPitch: lerp(0.16, 0.34, swoop) - rebound * 0.48,
      bodyRoll: lerp(-0.26, 0.12, swoop),
      neckPitch: lerp(-0.08, 0.24, swoop),
      headPitch: lerp(-0.06, 0.18, swoop),
      jaw: 0.28 + Math.max(0, Math.sin(freezeTime * 2.6)) * 0.55 + (swoop > 0.4 ? 0.35 : 0),
      tailAmp: 0.78, tailCurl: 0.35 + swoop * 0.32,
      glow: 1.35 + decay(clashAge, 5) * 1.6,
    }, freezeTime);
    dragonLight.position.set(dx - 1.5, dy + 1.0, dz + 4.5);
    dragonLight.intensity = 70 + decay(clashAge, 5) * 160;

    // 剑龙对撞冲击波（克制半径与光晕，保证末影龙与史蒂夫轮廓 100% 锐利可见！）
    const clashPoint = [(sx + dx) * 0.48, (3.6 + dy) * 0.48, (sz + dz) * 0.52];
    const rp = sat(clashAge / 0.85);
    clashRing.visible = clashAge >= 0 && rp < 0.99;
    clashRing.position.set(...clashPoint);
    clashRing.scale.setScalar(lerp(1.4, 13.5, eout(rp, 2.2)));
    clashRingMat.opacity = (1 - rp) * 0.72;

    clashGlow.position.set(...clashPoint);
    clashGlow.material.opacity = decay(clashAge, 6.5) * 0.52;

    if (clashAge >= 0) {
      sparks.update(clashAge, clashPoint, { dur: 1.25, colA: '#60e6ff', colB: '#e879f9', gravity: 14 });
    } else if (bt >= EV.shatter) {
      sparks.update((bt - EV.shatter) * BP, [sx + 0.8, 3.2, sz - 2.0], { dur: 0.75, colA: '#ff6b6b', colB: '#5ce68a', gravity: 20 });
    } else {
      sparks.update(-1, [0, 0, 0]);
    }

    // 100% 无遮挡电影运镜：始终稳居开阔大道中轴视野内（x ∈ [-4, +7]，远离开外围树墙 |x|>=16！）
    const shShake = decay((bt - EV.shatter) * BP, 10) * 0.32 + decay(clashAge, 7) * 0.78;
    let cx, cy, cz, lx, ly, lz;
    if (bt < 64.5) {
      const f = smooth(sat((bt - 60) / 4.5));
      cx = lerp(sx - 3.6, sx - 5.2, f);
      cy = lerp(4.2, 3.4, f);
      cz = lerp(sz + 8.5, sz + 9.2, f);
      lx = lerp(sx + 0.8, (sx + dx) * 0.35, f);
      ly = lerp(3.4, 6.2, f);
      lz = lerp(sz - 6.0, -14.0, f);
    } else if (bt < EV.clash) {
      const f = smooth(sat((bt - 64.5) / 7.5));
      cx = lerp(sx - 5.2, sx - 7.8, f);
      cy = lerp(3.4, 4.6, f);
      cz = lerp(sz + 9.2, sz + 11.8, f);
      lx = lerp((sx + dx) * 0.35, (sx + dx) * 0.55, f);
      ly = lerp(6.2, 6.6, f);
      lz = lerp(-14.0, (sz + dz) * 0.55, f);
    } else {
      const f = eout(sat((bt - EV.clash) / 4.0), 2.1);
      cx = lerp(sx - 7.8, -11.5, f);
      cy = lerp(4.6, 8.8, f);
      cz = lerp(sz + 11.8, 12.0, f);
      lx = lerp((sx + dx) * 0.55, 1.5, f);
      ly = lerp(6.6, 7.2, f);
      lz = lerp((sz + dz) * 0.55, -10.5, f);
    }

    cam.position.set(cx + shake(t, 13) * shShake, cy + shake(t, 14) * shShake, cz);
    cam.fov = 42 - decay(clashAge, 6) * 4.5 + sat((bt - EV.clash) / 4) * 3.5;
    cam.lookAt(lx, ly, lz);
    cam.updateProjectionMatrix();

    stars.rotation.y = t * 0.008;
    stars.material.uniforms.uTime.value = t;
    clouds.userData.update(t);
    fireflies.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.14, r = 5 + c * 28;
      col.set(a > 0.62 ? '#ffd25a' : a > 0.35 ? '#7dd3fc' : '#e879f9');
      const tw = 0.38 + 0.62 * Math.sin(t * 4.5 + i);
      return [Math.cos(ang) * r, 1.2 + d * 18 + Math.sin(t * 2 + i) * 0.6, -4 + Math.sin(ang) * r * 0.85, col.r * tw, col.g * tw, col.b * tw, 0.52 + b * 0.9];
    });
  },

  fx(t, u) {
    const bt = u / BP + 60;
    const sh = decay((bt - EV.shatter) * BP, 10);
    const cl = decay((bt - EV.clash) * BP, 7);
    return {
      mb: cl > 0.15 ? 6 : 3,
      ca: 0.22 + sh * 0.65 + cl * 1.2,
      zoom: sh * 0.10 + cl * 0.24,
      flash: sh * 0.09 + cl * 0.20,
      flashCol: new THREE.Color('#e0f4ff'),
      vig: 0.24,
      exposure: 1.18 + cl * 0.10,
      sat: 1.16,
      warmth: -0.12,
      bloom: 0.34,
      letter: 0.42,
    };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 60;

    if (bt >= 60.2 && bt <= 66.2) {
      const cx = 960, cy = 232;
      if (bt < EV.shatter) {
        const enter = expoOut(sat((bt - 60.2) / 0.35));
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(lerp(0.88, 1, enter), lerp(0.88, 1, enter));
        rr(ctx, -350, -68, 700, 136, 24);
        ctx.fillStyle = 'rgba(28, 8, 16, 0.90)'; ctx.fill();
        ctx.strokeStyle = PAL.red; ctx.lineWidth = 3.5; ctx.stroke();
        cinemaTitle(ctx, '截图不算验证', 0, 2, { size: 74, color: '#ffffff', ls: 4, shadowAlpha: 0.4 });
        ctx.restore();
      } else {
        const sp = sat((bt - EV.shatter) / 0.9);
        const aShard = 1 - sp;
        if (aShard > 0.02) {
          SHARDS.forEach((s) => {
            const x = cx + s.ox + s.dx * eout(sp, 2);
            const y = cy + s.oy + s.dy * eout(sp, 2) + sp * sp * 180;
            ctx.save();
            ctx.globalAlpha = aShard * 0.9;
            ctx.translate(x, y);
            ctx.rotate(s.rot * sp);
            ctx.fillStyle = 'rgba(255, 82, 102, 0.42)';
            ctx.strokeStyle = 'rgba(255, 220, 225, 0.88)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(-s.w * 0.5, -s.h * 0.4);
            ctx.lineTo(s.w * 0.5, -s.h * 0.2);
            ctx.lineTo(s.w * 0.3, s.h * 0.5);
            ctx.lineTo(-s.w * 0.4, s.h * 0.3);
            ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.restore();
          });
        }
        const badgeP = backOut(sat((bt - EV.shatter - 0.1) / 0.35), 1.6);
        const fade = sat((66.0 - bt) / 0.5);
        if (fade > 0.02) {
          cinemaTitle(ctx, '真编译 · 真运行', cx, cy, {
            size: 76, color: PAL.green, alpha: fade, scale: badgeP, ls: 4, strokeWidth: 4,
          });
        }
      }
    }

    if (bt >= 64.5) {
      const ox0 = 1480, oy0 = 132;
      EV.checks.forEach((cb, i) => {
        const done = bt >= cb;
        const pop = done ? backOut(sat((bt - cb) / 0.3), 1.8) : 1;
        ctx.save();
        ctx.translate(ox0 + i * 74, oy0);
        ctx.scale(pop, pop);
        ctx.beginPath(); ctx.arc(0, 0, 26, 0, TAU);
        ctx.fillStyle = done ? 'rgba(92, 230, 138, 0.34)' : 'rgba(6, 12, 26, 0.72)'; ctx.fill();
        ctx.strokeStyle = done ? PAL.green : 'rgba(210, 226, 255, 0.38)'; ctx.lineWidth = 3; ctx.stroke();
        if (done) {
          ctx.strokeStyle = PAL.green; ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.beginPath(); ctx.moveTo(-10, 1); ctx.lineTo(-2, 9); ctx.lineTo(11, -8); ctx.stroke();
        }
        ctx.restore();
      });
    }

    if (bt >= EV.clash) {
      const pe = backOut(sat((bt - EV.clash) / 0.35), 1.6);
      const out = sat((75.8 - bt) / 0.3);
      bigBadge(ctx, 1628, 252, '实机 PASS', {
        size: 62, padX: 42, h: 108, borderColor: PAL.green,
        fillColor: 'rgba(6, 22, 16, 0.90)', textColor: PAL.green,
        alpha: out, scale: pe, radius: 22,
      });
    }
  },
};
