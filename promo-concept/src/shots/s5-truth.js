// S5 TRUTH（第 17–20 小节，64–80 拍，30.0–37.5s）：
// 彻底修复图一/图二硬伤 + 极简大字重构：
//   1. 接入同分支高精度多关节 SteveRig（真实走路迈腿摆臂 + 真实全身挥臂挖矿 + 原生右手正握星辉镐，绝不拿反！）
//   2. 移除所有小字 F3 框、5行小字断言面板与快捷栏小字，改为右上角 5 颗大号视觉进度灯 + 巨字 PASS！

import * as THREE from 'three';
import { B, BP } from '../timeline.js';
import { sat, lerp, eout, ein, expoOut, backOut, decay, TAU, PAL, FONT, shake, hash1 } from '../gfx.js';
import { hud, text, glowText, rr, pixelArt } from '../ui.js';
import { makeStars, makeBackdrop, makeLights, makeVoxelClouds, VoxelSparks, Dust } from '../world.js';
import { PICKAXE, PICK_PAL, GEM, GEM_PAL, APPLE, APPLE_PAL, STICK, STICK_PAL, SWORD, SWORD_PAL, spriteMesh } from '../vox.js';
import { mcBlockMaterial } from '../textures.js';
import { createSteveRig } from '../assets3d/steve.ts';

const CHECK_BEATS = [65.5, 67.8, 70.0, 72.6, 75.0];

const SHARDS = Array.from({ length: 14 }, (_, i) => ({
  dx: (hash1(i * 3.1 + 1) - 0.5) * 460,
  dy: (hash1(i * 5.7 + 2) - 0.45) * 280,
  rot: (hash1(i * 7.3 + 3) - 0.5) * 4.2,
  w: 28 + hash1(i * 2.9 + 4) * 48,
  h: 20 + hash1(i * 4.1 + 5) * 34,
  ox: (hash1(i * 6.3 + 6) - 0.5) * 380,
  oy: (hash1(i * 8.9 + 7) - 0.5) * 120,
}));

function drawHeart(ctx, x, y, r) {
  ctx.save();
  ctx.fillStyle = '#0c0c10';
  ctx.fillRect(x - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2);
  ctx.fillStyle = '#e53935';
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.85);
  ctx.lineTo(x - r * 0.9, y - r * 0.15);
  ctx.lineTo(x - r * 0.45, y - r * 0.85);
  ctx.lineTo(x, y - r * 0.35);
  ctx.lineTo(x + r * 0.45, y - r * 0.85);
  ctx.lineTo(x + r * 0.9, y - r * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ff8a80';
  ctx.fillRect(x - r * 0.55, y - r * 0.45, r * 0.35, r * 0.35);
  ctx.restore();
}

function drawHunger(ctx, x, y, r) {
  ctx.save();
  ctx.fillStyle = '#0c0c10';
  ctx.fillRect(x - r - 1, y - r - 1, r * 2 + 2, r * 2 + 2);
  ctx.fillStyle = '#c97a3a';
  ctx.fillRect(x - r * 0.75, y - r * 0.65, r * 1.15, r * 1.15);
  ctx.fillStyle = '#f2d3b1';
  ctx.fillRect(x + r * 0.25, y + r * 0.25, r * 0.55, r * 0.55);
  ctx.restore();
}

export const s5 = {
  id: 's5', from: 64, to: 80,
  init(env) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog('#0c1b36', 22, 68);
    const cam = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 1200);
    scene.add(makeBackdrop({ top: '#071228', bottom: '#11254a', glow: '#1d3c70' }));
    const stars = makeStars(750, 380, 61);
    stars.material.uniforms.uScale.value = 0.55;
    stars.material.uniforms.uGain.value = 0.5;
    scene.add(stars);
    const clouds = makeVoxelClouds({ count: 20, y: 28, spread: 220, zMin: -200, zMax: -60, color: '#9bc0f2', opacity: 0.22, seed: 55 });
    scene.add(clouds);
    scene.add(makeLights({ keyI: 2.5, fillI: 1.25, ambI: 0.85 }));

    const worldG = new THREE.Group();
    const blkGeo = new THREE.BoxGeometry(2, 2, 2);
    const matGrass = mcBlockMaterial('grass', { roughness: 0.86 });
    const matStone = mcBlockMaterial('stone_brick', { roughness: 0.82 });
    const matCobble = mcBlockMaterial('cobble', { roughness: 0.85 });
    const matLog = mcBlockMaterial('oak_log', { roughness: 0.84 });
    const matLeaves = mcBlockMaterial('leaves', { roughness: 0.88 });
    const matCraft = mcBlockMaterial('crafting', { roughness: 0.78 });
    const matFurn = mcBlockMaterial('furnace', { roughness: 0.78 });
    const matOre = mcBlockMaterial('starlight_ore', { emissiveIntensity: 0.36, roughness: 0.45 });
    const matCrack1 = mcBlockMaterial('starlight_ore_crack1', { emissiveIntensity: 0.32, roughness: 0.48 });
    const matCrack2 = mcBlockMaterial('starlight_ore_crack2', { emissiveIntensity: 0.28, roughness: 0.52 });
    const matLamp = mcBlockMaterial('redstone_lamp_on', { emissiveIntensity: 0.42, roughness: 0.4 });

    for (let x = -9; x <= 9; x++) {
      for (let z = -9; z <= 9; z++) {
        const isPath = Math.abs(x) <= 1 && z >= -1 && z <= 4;
        const b = new THREE.Mesh(blkGeo, isPath ? matCobble : matGrass);
        b.position.set(x * 2, -1, z * 2);
        b.receiveShadow = true;
        worldG.add(b);
      }
    }

    const craftB = new THREE.Mesh(blkGeo, matCraft); craftB.position.set(-4.2, 1, -2.5); craftB.castShadow = true; worldG.add(craftB);
    const furnB = new THREE.Mesh(blkGeo, matFurn); furnB.position.set(-6.2, 1, -2.5); furnB.castShadow = true; worldG.add(furnB);
    const postB = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3.2, 0.7), matLog); postB.position.set(-8.2, 1.6, -4.2); worldG.add(postB);
    const lampB = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5), matLamp); lampB.position.set(-8.2, 3.8, -4.2); worldG.add(lampB);

    const addTree = (tx, tz) => {
      for (let y = 0; y < 3; y++) {
        const tr = new THREE.Mesh(blkGeo, matLog); tr.position.set(tx, 1 + y * 2, tz); tr.castShadow = true; worldG.add(tr);
      }
      for (let lx = -2; lx <= 2; lx += 2) {
        for (let lz = -2; lz <= 2; lz += 2) {
          const lf = new THREE.Mesh(blkGeo, matLeaves); lf.position.set(tx + lx, 7, tz + lz); worldG.add(lf);
        }
      }
      const lfTop = new THREE.Mesh(blkGeo, matLeaves); lfTop.position.set(tx, 9, tz); worldG.add(lfTop);
    };
    addTree(7.5, -7.5);
    addTree(-10.0, -9.5);

    const bgOre1 = new THREE.Mesh(blkGeo, matOre); bgOre1.position.set(3.4, 1, -2.4); worldG.add(bgOre1);
    const bgOre2 = new THREE.Mesh(blkGeo, matStone); bgOre2.position.set(3.4, 1, -0.4); worldG.add(bgOre2);

    const targetOre = new THREE.Mesh(blkGeo, matOre);
    targetOre.position.set(1.0, 1, 0);
    targetOre.castShadow = true; targetOre.receiveShadow = true;
    worldG.add(targetOre);

    const dropGem = spriteMesh(GEM, GEM_PAL, { em: 0.45, emHot: 1.0, hot: 'hwy' });
    dropGem.scale.setScalar(0.16);
    dropGem.position.set(1.0, 1.4, 0);
    dropGem.visible = false;
    worldG.add(dropGem);

    // 接入同分支多关节 SteveRig（原生右手握持正向 3D 钻/星辉镐，真正带动肩/肘/腿部关节动画！）
    const steveRig = createSteveRig();
    steveRig.pickaxe.visible = true;
    steveRig.pickaxe.scale.setScalar(1.25);
    steveRig.pickaxe.rotation.set(-1.25, Math.PI / 2, 0);
    steveRig.pickaxe.position.set(0, -0.02, 0.04);
    steveRig.shadow.visible = false;
    worldG.add(steveRig.root);

    const oreLight = new THREE.PointLight('#ffd36b', 14, 22, 1.5);
    oreLight.position.set(1.0, 2.5, 1.4);
    worldG.add(oreLight);

    scene.add(worldG);

    const sparks = new VoxelSparks(56, { seed: 65, size: 0.30 });
    scene.add(sparks.mesh);
    const dust = new Dust(80, { px: 180, max: 5 });
    scene.add(dust.points);

    scene.userData = { cam, stars, clouds, dust, steveRig, targetOre, matOre, matCrack1, matCrack2, dropGem, oreLight, sparks };
    env.s5 = scene;
  },

  frame(t, u, env) {
    const { cam, stars, clouds, dust, steveRig, targetOre, matOre, matCrack1, matCrack2, dropGem, oreLight, sparks } = env.s5.userData;
    env.scene = env.s5; env.camera = cam;
    const bt = u / BP + 64;

    // 64.0–67.6: 真实迈步走向星辉矿石（带双腿摆动、屈膝、双臂自然前后摆动与身体起伏）
    const walkP = sat((bt - 64.1) / 3.4);
    const isWalking = walkP > 0 && walkP < 0.99;
    const walkStride = isWalking ? Math.sin(walkP * Math.PI * 5.0) * (1 - sat((walkP - 0.85) / 0.15)) : 0;
    const sx = lerp(-4.2, -1.15, eout(walkP, 1.6));
    const sz = lerp(2.6, 0.35, eout(walkP, 1.6));
    const syaw = lerp(0.95, 1.48, eout(walkP, 1.8));

    // 68.5 / 70.5 / 72.5: 三次真实全身挥臂挖矿（右手高举蓄力 → 猛劈向下砸中矿石 + 身体前倾 + 左臂平衡）
    const swingHits = [68.5, 70.5, 72.5];
    let armRSwing = -walkStride * 0.65 - 0.15;
    let armRBend = 0.25;
    let armLSwing = walkStride * 0.65;
    let bodyLean = isWalking ? 0.12 : 0.04;
    let headPitch = 0.08;
    let curHitP = 0;

    for (const h of swingHits) {
      const d = bt - h;
      if (d >= -0.6 && d < 0.7) {
        if (d < 0) {
          // 蓄力高举过头顶
          const pUp = eout(sat((d + 0.6) / 0.6), 2);
          armRSwing = lerp(-0.35, -2.55, pUp);
          armRBend = lerp(0.22, 0.48, pUp);
          armLSwing = lerp(0.1, 0.45, pUp);
          bodyLean = lerp(0.04, -0.12, pUp);
          headPitch = lerp(0.05, -0.14, pUp);
        } else {
          // 猛力劈下砸中矿石再回弹
          const pDown = eout(sat(d / 0.14), 3);
          const pRec = sat((d - 0.20) / 0.48);
          armRSwing = lerp(lerp(-2.55, -0.68, pDown), -0.35, eout(pRec, 2));
          armRBend = lerp(0.45, 0.18, pDown);
          armLSwing = lerp(0.45, -0.35, pDown) * (1 - pRec);
          bodyLean = lerp(-0.10, 0.26, pDown) * (1 - pRec * 0.85);
          headPitch = lerp(-0.14, 0.22, pDown) * (1 - pRec * 0.7);
        }
      }
      if (d >= 0 && d < 1.2) curHitP = Math.max(curHitP, decay(d * BP, 8));
    }

    const broken = bt >= 72.5;
    steveRig.update({
      x: sx,
      y: 0.02,
      z: sz,
      yaw: syaw,
      scale: 1.95,
      lean: bodyLean,
      bob: isWalking ? Math.abs(walkStride) * 0.09 : Math.sin(t * 2.4) * 0.02,
      headPitch,
      face: broken ? 'excited' : 'focused',
      cape: true,
      capeWave: isWalking ? 0.8 : 0.35 + curHitP * 0.6,
      legL: { swing: -walkStride * 0.85, bend: Math.max(0, walkStride) * 0.58 },
      legR: { swing: walkStride * 0.85, bend: Math.max(0, -walkStride) * 0.58 },
      armL: { swing: armLSwing, bend: 0.28, spread: 0.12 },
      armR: { swing: armRSwing, bend: armRBend, spread: 0.14 },
    }, t);

    targetOre.visible = !broken;
    if (!broken) {
      targetOre.material = bt >= 70.5 ? matCrack2 : bt >= 68.5 ? matCrack1 : matOre;
      targetOre.scale.setScalar(1 - curHitP * 0.09);
    }

    if (broken) {
      const dropAge = bt - 72.5;
      const fly = sat((bt - 73.6) / 0.7);
      dropGem.visible = fly < 0.96;
      const gx0 = 1.0, gy0 = 1.15 + Math.abs(Math.sin(dropAge * 4.5)) * 0.55 * (1 - fly), gz0 = 0;
      const ex = sx + 0.35, ey = 2.35, ez = sz;
      const mx = (gx0 + ex) * 0.5, my = Math.max(gy0, ey) + 1.35, mz = (gz0 + ez) * 0.5;
      const u1 = 1 - fly;
      dropGem.position.set(
        u1 * u1 * gx0 + 2 * u1 * fly * mx + fly * fly * ex,
        u1 * u1 * gy0 + 2 * u1 * fly * my + fly * fly * ey,
        u1 * u1 * gz0 + 2 * u1 * fly * mz + fly * fly * ez
      );
      dropGem.rotation.y = Math.sin(t * 4.2) * 0.6;
      dropGem.scale.setScalar(0.16 * (1 - fly * 0.65));
    } else {
      dropGem.visible = false;
    }

    const lastHit = swingHits.filter((h) => bt >= h).pop();
    if (lastHit !== undefined) {
      sparks.update((bt - lastHit) * BP, [0.85, 1.45, 0.15], { dur: lastHit === 72.5 ? 1.1 : 0.6, colA: '#ffd36b', colB: '#66f2ff', gravity: 22 });
    } else {
      sparks.update(99, [0, -99, 0], { dur: 0.5 });
    }
    oreLight.intensity = broken ? 10 + decay((bt - 72.5) * BP, 5) * 18 : 14 + curHitP * 14;

    const shatterShake = decay((bt - 65.2) * BP, 10) * 0.22;
    const orb = (bt - 64) * 0.028;
    const amp = curHitP * 0.14 + shatterShake;
    cam.position.set(
      lerp(-2.2, 1.8, sat((bt - 64) / 16)) + Math.sin(orb) * 2.0 + shake(t, 3) * amp,
      4.9 + Math.sin(t * 0.5) * 0.22 + shake(t, 4) * amp,
      11.8 - sat((bt - 68) / 8) * 0.9
    );
    cam.fov = 42 - curHitP * 1.1 - shatterShake * 3.0;
    cam.lookAt(0.4, 1.85, -0.2);
    cam.updateProjectionMatrix();

    stars.rotation.y = t * 0.008; stars.material.uniforms.uTime.value = t;
    clouds.userData.update(t);
    dust.update((i, a, b, c, d, col) => {
      const ang = a * TAU + t * 0.04, r = 10 + c * 32;
      col.set(a > 0.7 ? '#ffd36b' : '#86b9fe');
      const tw = 0.25 + 0.55 * hash1(i + Math.floor(t * 5));
      return [Math.cos(ang) * r, 0.5 + d * 12, Math.sin(ang) * r * 0.7, col.r * tw, col.g * tw, col.b * tw, 0.35 + b * 0.6];
    });
  },

  fx(t, u) {
    const bt = u / BP + 64;
    const breakHit = decay((bt - 72.5) * BP, 9);
    const shatter = decay((bt - 65.2) * BP, 11);
    return { mb: 2, ca: 0.22 + breakHit * 0.25 + shatter * 0.45, zoom: 0, flash: breakHit * 0.04 + shatter * 0.05, vig: 0.32, exposure: 1.04, bloom: 0.34 };
  },

  draw(ctx, t, u) {
    const bt = u / BP + 64;
    const pickedUp = bt >= 74.2;

    // ── 1. 开场 64.1–66.8 拍：巨字“截图不算验证”玻璃碎裂 → “真编译 · 真运行”（全部 >= 56px！） ──
    if (bt >= 64.1 && bt <= 67.2) {
      const cx = 960, cy = 220;
      const shatterP = sat((bt - 65.2) / 0.85);
      if (bt < 65.2) {
        const enter = expoOut(sat((bt - 64.1) / 0.35));
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(lerp(0.85, 1, enter), lerp(0.85, 1, enter));
        rr(ctx, -300, -64, 600, 128, 22);
        ctx.fillStyle = 'rgba(26, 10, 18, 0.92)'; ctx.fill();
        ctx.strokeStyle = '#ff6b6b'; ctx.lineWidth = 3; ctx.stroke();
        glowText(ctx, '截图不算验证！', 0, 4, { size: 62, font: FONT.sans, weight: 900, color: '#ffffff', glow: '#ff4d4f', align: 'center', base: 'middle', blur: 12 });
        ctx.restore();
      } else {
        const aShard = 1 - shatterP;
        if (aShard > 0.02) {
          ctx.save();
          SHARDS.forEach((s) => {
            const x = cx + s.ox + s.dx * eout(shatterP, 2);
            const y = cy + s.oy + s.dy * eout(shatterP, 2) + shatterP * shatterP * 140;
            ctx.save();
            ctx.globalAlpha = aShard * 0.88;
            ctx.translate(x, y);
            ctx.rotate(s.rot * shatterP);
            ctx.fillStyle = 'rgba(255, 107, 107, 0.32)';
            ctx.strokeStyle = 'rgba(255, 200, 200, 0.78)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(-s.w * 0.5, -s.h * 0.4);
            ctx.lineTo(s.w * 0.5, -s.h * 0.2);
            ctx.lineTo(s.w * 0.3, s.h * 0.5);
            ctx.lineTo(-s.w * 0.4, s.h * 0.3);
            ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.restore();
          });
          ctx.restore();
        }
        const badgeP = backOut(sat((bt - 65.25) / 0.35), 1.6);
        const fadeOut = 1 - sat((bt - 66.5) / 0.65);
        if (fadeOut > 0.02) {
          ctx.save();
          ctx.globalAlpha = fadeOut;
          ctx.translate(cx, cy - sat((bt - 65.25) / 1.4) * 20);
          ctx.scale(badgeP, badgeP);
          rr(ctx, -310, -56, 620, 112, 22);
          ctx.fillStyle = 'rgba(8, 22, 16, 0.92)'; ctx.fill();
          ctx.strokeStyle = PAL.green; ctx.lineWidth = 3; ctx.stroke();
          glowText(ctx, '真编译 · 真运行', 0, 4, { size: 58, font: FONT.sans, weight: 900, color: PAL.green, glow: PAL.green, align: 'center', base: 'middle', blur: 12 });
          ctx.restore();
        }
      }
    }

    // ── 2. 右上角纯视觉 5 颗实机断言进度灯（零密密麻麻小字！）+ 巨字 PASS ──
    const ox0 = 1480, oy0 = 112;
    CHECK_BEATS.forEach((cb, i) => {
      const done = bt >= cb;
      const cx = ox0 + i * 74;
      const pop = done ? backOut(sat((bt - cb) / 0.3), 1.7) : 1;
      ctx.save();
      ctx.translate(cx, oy0); ctx.scale(pop, pop);
      ctx.beginPath(); ctx.arc(0, 0, 24, 0, TAU);
      ctx.fillStyle = done ? 'rgba(126,224,138,0.28)' : 'rgba(6,10,22,0.78)'; ctx.fill();
      ctx.strokeStyle = done ? PAL.green : 'rgba(200,218,248,0.35)'; ctx.lineWidth = 3; ctx.stroke();
      if (done) {
        ctx.strokeStyle = PAL.green; ctx.lineWidth = 4.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(-9, 1); ctx.lineTo(-2, 8); ctx.lineTo(10, -7); ctx.stroke();
      }
      ctx.restore();
    });

    const passP = sat((bt - 75.4) / 0.38);
    if (passP > 0) {
      const pe = backOut(passP, 1.6);
      ctx.save();
      ctx.translate(1628, 240); ctx.scale(pe, pe);
      rr(ctx, -188, -56, 376, 112, 20);
      ctx.fillStyle = 'rgba(8, 24, 16, 0.92)'; ctx.fill();
      ctx.strokeStyle = PAL.green; ctx.lineWidth = 3.5; ctx.stroke();
      glowText(ctx, '实机 PASS', 0, 4, { size: 58, font: FONT.sans, weight: 900, color: PAL.green, glow: PAL.green, align: 'center', base: 'middle', blur: 12 });
      ctx.restore();
    }

    // ── 3. 底部居中纯图标 MC 物品快捷栏 + 红心/饥饿条（零小字） ──
    const slots = 7, slotSz = 64, gap = 6;
    const barW = slots * slotSz + (slots - 1) * gap + 16;
    const barX = 960 - barW / 2;
    const barY = 928;

    for (let h = 0; h < 10; h++) {
      drawHeart(ctx, barX + 16 + h * 21, barY - 30, 7.5);
      drawHunger(ctx, barX + barW - 16 - h * 21, barY - 30, 7.5);
    }

    rr(ctx, barX + 8, barY - 14, barW - 16, 8, 4);
    ctx.fillStyle = 'rgba(0,0,0,0.78)'; ctx.fill();
    rr(ctx, barX + 8, barY - 14, (barW - 16) * (pickedUp ? 0.92 : 0.58), 8, 4);
    ctx.fillStyle = '#7ee08a'; ctx.fill();

    rr(ctx, barX, barY, barW, slotSz + 16, 8);
    ctx.fillStyle = 'rgba(12,16,24,0.90)'; ctx.fill();
    ctx.strokeStyle = 'rgba(200,218,248,0.38)'; ctx.lineWidth = 2; ctx.stroke();

    for (let s = 0; s < slots; s++) {
      const sx2 = barX + 8 + s * (slotSz + gap), sy2 = barY + 8;
      ctx.fillStyle = s === 0 ? 'rgba(255,211,107,0.22)' : 'rgba(255,255,255,0.06)';
      ctx.fillRect(sx2, sy2, slotSz, slotSz);
      ctx.strokeStyle = s === 0 ? PAL.gold : 'rgba(255,255,255,0.16)';
      ctx.lineWidth = s === 0 ? 3 : 1;
      ctx.strokeRect(sx2, sy2, slotSz, slotSz);

      if (s === 0) pixelArt(ctx, PICKAXE, PICK_PAL, sx2 + 7, sy2 + 7, 3.1);
      if (s === 1) pixelArt(ctx, SWORD, SWORD_PAL, sx2 + 7, sy2 + 7, 3.1);
      if (s === 2 && pickedUp) pixelArt(ctx, GEM, GEM_PAL, sx2 + 7, sy2 + 7, 3.1);
      if (s === 3) pixelArt(ctx, APPLE, APPLE_PAL, sx2 + 7, sy2 + 7, 3.1);
      if (s === 4) pixelArt(ctx, STICK, STICK_PAL, sx2 + 7, sy2 + 7, 3.1);
    }

    hud(ctx, t, { alpha: 0.72 });
  },
};
