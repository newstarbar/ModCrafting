# -*- coding: utf-8 -*-
"""抖音版电影级音画融合母带管线（v8）：
1. 分段毫秒级锁相：将 126 BPM Lyria 配乐精确对齐 128.000 BPM（误差 < 16ms）。
2. 全曲 C 小调五声音阶（C-Eb-F-G-Bb）调性匹配：所有 UI 弹卡、提示音、成就和弦 100% 和谐融入配乐，绝不刺耳突兀。
3. 补全电影级细节 Foley 与 UI 质感音效：
   - S0 开头温润机械键盘打字 + 回车 + 5 张规划卡片轻盈弹出 + 汇聚吸气
   - S1 四连铁砧锻锤 + 512 块我的世界方块密集铺地“笃笃”立体声落位
   - S2 能力大卡片气感弹出 + 黑曜石堆叠 + 地狱门穿越潜入
   - S3 IDE 柔和打字 + 工作台同步 + 30 目标矩阵温润木石点亮波扫
   - S4 10 代版本穿越：彻底移除刺耳正弦蜂鸣，改为丝滑气感空间掠过 + 柔和低中频星辉微震
   - S5 史蒂夫圆石脚步声 + 3 次质感镐尖敲石 + 矿石碎裂 + 柔和 MC 拾取“啵”声 + C小调成就和弦
   - S6 四角标注卡片左右声道轻盈弹出 + 底部能力汇总条气感上滑
   - S7 终端敲击 + 6 宿主温和亮绿锁定 + 对话气泡弹出 + 星辉长剑锻造闪耀
   - S8 终章 Logo 深沉铁砧重击 + 底部胶囊条丝滑收束
4. 统一声场混响（Shared Stereo Glue Reverb）+ 温润 EQ 柔化 + 总线胶水压缩 + 抖音 -14 LUFS 母带。
"""
import math
import os
import subprocess
import wave
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'out')
SRC_BGM = os.environ.get('MODCRAFTING_BGM') or os.path.join(OUT, 'apex_drive.mp4')
SR = 48000
BPM = 128.0
BP = 60.0 / BPM
DUR = 128 * BP  # 60.000 s
N = int(round(DUR * SR))
rng = np.random.default_rng(20261215)

def b(beat):
    return float(beat * BP)

def read_wav(path):
    with wave.open(path, 'rb') as w:
        ch, sr, n = w.getnchannels(), w.getframerate(), w.getnframes()
        raw = w.readframes(n)
    x = np.frombuffer(raw, dtype='<i2').astype(np.float64) / 32768.0
    x = x.reshape(-1, 2) if ch == 2 else np.stack([x, x], axis=1)
    assert sr == SR
    return x

def write_wav(path, x):
    x = np.clip(x, -1.0, 1.0)
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767.0).astype('<i2').tobytes())

def fft_bp(sig, f_lo, f_hi):
    X = np.fft.rfft(sig)
    f = np.fft.rfftfreq(len(sig), 1 / SR)
    # 平滑滚降带通，避免振铃
    h_lo = 1.0 / np.sqrt(1.0 + (f_lo / np.maximum(f, 1e-3)) ** 4)
    h_hi = 1.0 / np.sqrt(1.0 + (f / f_hi) ** 4)
    return np.fft.irfft(X * h_lo * h_hi, len(sig))

def add_stereo(buf, t_sec, sig, gain=1.0, pan=0.0):
    i0 = int(round(t_sec * SR))
    if i0 >= N or i0 + len(sig) <= 0:
        return
    if sig.ndim == 1:
        lg = math.cos((pan + 1.0) * math.pi / 4.0) * gain
        rg = math.sin((pan + 1.0) * math.pi / 4.0) * gain
        arr = np.stack([sig * lg, sig * rg], axis=1)
    else:
        arr = sig * gain
    start_s = max(0, -i0)
    i0_c = max(0, i0)
    i1_c = min(N, i0 + len(arr))
    if i1_c > i0_c:
        buf[i0_c:i1_c] += arr[start_s:start_s + (i1_c - i0_c)]

# ── 1. 加载或重建精确 128.000 BPM 锁相 BGM（含 15ms 滤镜延迟补偿） ──
BLOCKS = [
    (0.314,  15.552, 15.000),
    (15.552, 30.790, 15.000),
    (30.790, 46.028, 15.000),
    (46.749, 61.982, 15.000),
]
bgm = np.zeros((N, 2), dtype=np.float64)
xfade_n = int(0.012 * SR)
for idx, (t_start, t_end, target_dur) in enumerate(BLOCKS):
    seg_wav = os.path.join(OUT, f'bgm_block_{idx}.wav')
    if not os.path.exists(seg_wav):
        src_dur = t_end - t_start
        subprocess.run([
            'ffmpeg', '-y', '-hide_banner', '-loglevel', 'error',
            '-ss', f'{t_start:.6f}', '-t', f'{src_dur + 0.04:.6f}', '-i', SRC_BGM,
            '-af', f'atempo={src_dur / target_dur:.6f}', '-t', f'{target_dur + 0.025:.6f}',
            '-ar', str(SR), '-ac', '2', '-c:a', 'pcm_s16le', seg_wav
        ], check=True)
    seg = read_wav(seg_wav)[int(0.015 * SR):]
    seg_n = int(round(target_dur * SR))
    if len(seg) < seg_n:
        seg = np.pad(seg, ((0, seg_n - len(seg)), (0, 0)))
    i0 = idx * seg_n
    if idx == 0:
        bgm[i0:i0 + seg_n] = seg[:seg_n]
    else:
        fi = np.linspace(0, 1, xfade_n)[:, None]
        bgm[i0:i0 + xfade_n] = bgm[i0 - xfade_n:i0] * (1.0 - fi) + seg[:xfade_n] * fi
        bgm[i0 + xfade_n:i0 + seg_n] = seg[xfade_n:seg_n]

# ── 2. 高质感 Foley & UI 音效生成器（全员调性锁定 C 小调五声：C Eb F G Bb） ──
CM_PENT = [261.63, 311.13, 349.23, 392.00, 466.16, 523.25, 622.25, 698.46, 783.99, 932.33, 1046.50]

def mk_thock_key(pitch=1.0):
    """温润客制化机械键盘麻将音（低频木质底壳声 + 柔和键帽触底，不刺耳）"""
    n = int(0.045 * SR)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * (240 * pitch * np.exp(-t * 45) + 115) * t) * np.exp(-t * 95) * 0.72
    click = fft_bp(rng.standard_normal(n) * np.exp(-t * 210), 1100 * pitch, 3400 * pitch) * 0.65
    return (body + click) * np.minimum(1.0, t / 0.0015)

def mk_enter_key():
    """厚实回车键确认声"""
    n = int(0.09 * SR)
    t = np.arange(n) / SR
    thud = np.sin(2 * np.pi * (190 * np.exp(-t * 32) + 82) * t) * np.exp(-t * 48) * 0.85
    clack = fft_bp(rng.standard_normal(n) * np.exp(-t * 140), 750, 2600) * 0.55
    return thud + clack

def mk_card_pop(freq=523.25):
    """苹果风卡片弹出声：极短气感轻拂 + 温润木质玻璃“嗒”声"""
    n = int(0.14 * SR)
    t = np.arange(n) / SR
    air = fft_bp(rng.standard_normal(n), 900, 3800) * np.sin(np.pi * np.clip(t / 0.065, 0, 1)) * np.exp(-t * 26) * 0.35
    pop_f = freq * (0.78 + 0.22 * (1 - np.exp(-t * 90)))
    ph = 2 * np.pi * np.cumsum(pop_f) / SR
    wood_glass = np.sin(ph) * np.exp(-t * 38) * 0.58 * np.minimum(1.0, t / 0.003)
    return air + wood_glass

def mk_mc_block_place(kind='grass', pitch=1.0):
    """真实感 Minecraft 方块铺地“笃/咔”声（草地泥土偏闷软，石头偏脆实）"""
    n = int(0.085 * SR)
    t = np.arange(n) / SR
    if kind == 'grass':
        thump = np.sin(2 * np.pi * (155 * pitch * np.exp(-t * 40) + 68) * t) * np.exp(-t * 58) * 0.78
        grit = fft_bp(rng.standard_normal(n) * np.exp(-t * 85), 420 * pitch, 1900 * pitch) * 0.55
    else:
        thump = np.sin(2 * np.pi * (240 * pitch * np.exp(-t * 48) + 95) * t) * np.exp(-t * 62) * 0.65
        grit = fft_bp(rng.standard_normal(n) * np.exp(-t * 105), 850 * pitch, 3200 * pitch) * 0.70
    return (thump + grit) * np.minimum(1.0, t / 0.002)

def mk_air_whoosh(dur=0.38, f0=320, f1=2400, peak_pos=0.55):
    """丝滑气感转场掠过声（用于传送门穿越、弹窗展开、卡片滑入）"""
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    env = np.where(u < peak_pos, (u / peak_pos) ** 1.7, ((1 - u) / (1 - peak_pos)) ** 2.2)
    noise = rng.standard_normal(n)
    # 两层不同频段噪声交错淡化模拟平滑扫频
    lo = fft_bp(noise, f0, f0 * 3.0) * (1.0 - u)
    hi = fft_bp(noise, f1 * 0.45, f1) * u
    return (lo + hi) * env * 0.68

def mk_portal_pass(idx):
    """S4 专用：丝滑空间穿越气感 + 极轻微 C 小调星辉空气共鸣（绝不突兀刺耳！）"""
    dur = 0.34
    n = int(dur * SR)
    t = np.arange(n) / SR
    whoosh = mk_air_whoosh(dur, 260, 1800 + idx * 90, peak_pos=0.45) * 0.62
    # 柔和低通脉冲共鸣，藏在音乐缝隙里
    note = CM_PENT[3 + (idx % 5)]
    shimmer = np.sin(2 * np.pi * note * t) * np.exp(-t * 18) * np.minimum(1.0, t / 0.015) * 0.14
    return whoosh + shimmer

def mk_forge_anvil(power=1.0):
    """电影级铁砧落锤：温厚次低频 + 柔化金属泛音"""
    n = int(0.85 * SR)
    t = np.arange(n) / SR
    sub = np.sin(2 * np.pi * (105 * np.exp(-t * 9) + 42) * t) * np.exp(-t * 6.5) * 0.85
    # 调至 C 小调和谐泛音（G5 / C6 / Eb6）
    metal = (
        np.sin(2 * np.pi * 783.99 * t) * 0.24 +
        np.sin(2 * np.pi * 1046.50 * t) * 0.18 +
        np.sin(2 * np.pi * 1244.51 * t) * 0.12
    ) * np.exp(-t * 9.5)
    transient = fft_bp(rng.standard_normal(n) * np.exp(-t * 95), 900, 4200) * 0.45
    return (sub + metal + transient) * power

def mk_pick_mine():
    """MC 镐尖敲击矿石：清脆石块颗粒 + 轻盈晶体回响"""
    n = int(0.18 * SR)
    t = np.arange(n) / SR
    stone = fft_bp(rng.standard_normal(n) * np.exp(-t * 52), 700, 3400) * 0.85
    thump = np.sin(2 * np.pi * (175 * np.exp(-t * 22) + 65) * t) * np.exp(-t * 32) * 0.55
    crystal = np.sin(2 * np.pi * 1567.98 * t) * np.exp(-t * 34) * 0.22
    return stone + thump + crystal

def mk_ore_break():
    """MC 星辉矿石碎裂 + 星尘飞溅"""
    n = int(0.42 * SR)
    t = np.arange(n) / SR
    crunch = fft_bp(rng.standard_normal(n) * np.exp(-t * 17), 450, 4000) * 0.72
    sub = np.sin(2 * np.pi * (110 * np.exp(-t * 14) + 44) * t) * np.exp(-t * 13) * 0.65
    # C 小调星辉晶簇泛音
    sparkle = sum(
        np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t * (12 + i * 2.5)) * 0.11
        for i, f in enumerate([1046.50, 1244.51, 1567.98, 2093.00])
    )
    return crunch + sub + sparkle

def mk_mc_pickup():
    """经典 MC 拾取物品温润“啵”声（上滑柔和正弦，无毛刺）"""
    n = int(0.11 * SR)
    t = np.arange(n) / SR
    f = 698.46 * (1.0 + 0.50 * (t / 0.11) ** 0.75)  # F5 -> C6
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t * 26) * np.minimum(1.0, t / 0.005) * 0.55

def mk_cm_advancement():
    """C 小调 9 和弦温润成就提示（C5 -> Eb5 -> G5 -> Bb5 -> D6，与配乐 100% 和谐！）"""
    out = np.zeros(int(1.25 * SR))
    notes = [(0.00, 523.25), (0.08, 622.25), (0.16, 783.99), (0.24, 932.33), (0.33, 1174.66)]
    for dt, f in notes:
        n = int(0.75 * SR)
        t = np.arange(n) / SR
        bell = (np.sin(2 * np.pi * f * t) + 0.22 * np.sin(4 * np.pi * f * t)) * np.exp(-t * 5.8) * np.minimum(1.0, t / 0.008)
        i0 = int(dt * SR)
        out[i0:i0 + n] += bell * 0.24
    return out

def mk_riser(dur=2.4):
    """丝滑白噪气感推升（用于加载跃迁与终章收束）"""
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    noise = rng.standard_normal(n)
    lo = fft_bp(noise, 300, 1200) * (1 - u) * 0.3
    hi = fft_bp(noise, 1000, 4200) * (u ** 1.8) * 0.65
    return (lo + hi) * (u ** 1.5)


def accel_range(b0, b1, n, p=2.0, m=0.25):
    if n <= 1:
        return [b0]
    w = [((1 - i / (n - 1)) ** p) * (1 - m) + m for i in range(n - 1)]
    tot = sum(w)
    out = [b0]
    acc = 0.0
    for wi in w:
        acc += wi
        out.append(b0 + (b1 - b0) * (acc / tot))
    return out

def mk_wind_burst(power=1.0):
    """MC 1.21+ 风弹重锤风爆冲击波（高频气爆 + 次低频弹射）"""
    n = int(0.32 * SR)
    t = np.arange(n) / SR
    burst = fft_bp(rng.standard_normal(n) * np.exp(-t * 18), 1200, 6200) * 0.78
    whoosh = mk_air_whoosh(0.30, 400, 3200, peak_pos=0.25)
    pad = np.zeros(n)
    pad[:len(whoosh)] += whoosh * 0.55
    return (burst + pad) * power

def mk_glass_shatter():
    """S5 开场砸碎假截图滤镜的清脆玻璃碎裂声"""
    n = int(0.36 * SR)
    t = np.arange(n) / SR
    shards = fft_bp(rng.standard_normal(n) * np.exp(-t * 16), 2200, 7400) * 0.85
    pings = sum(
        np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t * (18 + i * 3)) * 0.14
        for i, f in enumerate([1567.98, 2093.00, 2489.02, 3135.96])
    )
    snap = np.sin(2 * np.pi * (280 * np.exp(-t * 35) + 90) * t) * np.exp(-t * 45) * 0.65
    return shards + pings + snap

def mk_herobrine_sting():
    """S8 结尾 0.8s 黑屏 Herobrine 白眼低沉悬疑共鸣（C2 + G4 极微弱空灵尾音）"""
    n = int(0.75 * SR)
    t = np.arange(n) / SR
    env = np.minimum(1.0, t / 0.06) * np.exp(-t * 3.8)
    sub = np.sin(2 * np.pi * 65.41 * t) * 0.55
    eerie = (np.sin(2 * np.pi * 392.00 * t) * 0.18 + np.sin(2 * np.pi * 622.25 * t) * 0.12)
    air = fft_bp(rng.standard_normal(n), 300, 1400) * 0.12
    return (sub + eerie + air) * env

# ── 3. 全片 60 秒逐事件编排（干声层 + 独立低频冲击层） ──
sfx_dry = np.zeros((N, 2), dtype=np.float64)
sfx_sub = np.zeros((N, 2), dtype=np.float64)  # 低频重击不进混响，保持紧实

# [S0: 0–3.75s] 14字混合幂函数加速打字 + 回车(4.5) + 5张规划卡片加速弹出 + 垂直能量柱吸气(7.35)
for i, bt in enumerate(accel_range(0.50, 4.25, 14, 2.1, 0.24)):
    add_stereo(sfx_dry, b(bt), mk_thock_key(0.90 + (i % 5) * 0.045), gain=0.82, pan=-0.24 + (i % 4) * 0.15)
add_stereo(sfx_dry, b(4.5), mk_enter_key(), gain=0.94, pan=0.0)
add_stereo(sfx_dry, b(4.55), mk_air_whoosh(0.26, 350, 2400), gain=0.38, pan=0.0)
for i, bt in enumerate(accel_range(4.75, 7.25, 5, 2.0, 0.25)):
    add_stereo(sfx_dry, b(bt), mk_card_pop(CM_PENT[5 + i]), gain=0.80, pan=-0.5 + i * 0.25)
add_stereo(sfx_dry, b(7.35), mk_air_whoosh(0.45, 260, 3200, peak_pos=0.88), gain=0.56, pan=0.0)

# [S1: 3.75–7.5s] 风弹重锤 6 连加速重击（8.0, 9.25, 10.125, 10.75, 11.125, 12.0）+ 风爆气浪 + 512 块方块铺地
for i, bt in enumerate([8.0, 9.25, 10.125, 10.75, 11.125, 12.0]):
    pwr = 0.55 + i * 0.12
    add_stereo(sfx_sub, b(bt), mk_forge_anvil(pwr), gain=0.72, pan=0.0)
    add_stereo(sfx_dry, b(bt), mk_wind_burst(0.58 + i * 0.09), gain=0.68, pan=0.0)
# 铺 MC 方块密集立体声“笃笃”瀑布流（越铺越密，质感拉满！）
for k in range(26):
    bt = 12.0 + (k / 26.0) * 3.55
    kind = 'grass' if k % 3 != 0 else 'stone'
    pan = math.sin(k * 1.1) * 0.65
    add_stereo(sfx_dry, b(bt), mk_mc_block_place(kind, 0.85 + (k % 6) * 0.07), gain=0.82 * (0.75 + 0.25 * (k / 26.0)), pan=pan)

# [S2: 7.5–15.0s] 能力卡片弹出（16, 20, 24, 28）+ 堆叠黑曜石铺块（28–31.2）+ 潜入地狱门气感（31.0–32.0）
for i, bt in enumerate([16.0, 20.0, 24.0, 28.0]):
    add_stereo(sfx_dry, b(bt), mk_card_pop(CM_PENT[5 + i]), gain=0.78, pan=-0.35 if i % 2 == 0 else 0.35)
    add_stereo(sfx_dry, b(bt - 0.15), mk_air_whoosh(0.32, 280, 2000), gain=0.32, pan=0.0)
for k in range(12):
    add_stereo(sfx_dry, b(28.2 + k * 0.25), mk_mc_block_place('stone', 0.82 + (k % 4) * 0.08), gain=0.72, pan=-0.5 + (k / 12.0))
add_stereo(sfx_dry, b(30.8), mk_air_whoosh(0.75, 200, 2800, peak_pos=0.78), gain=0.52, pan=0.0)

# [S3: 15.0–22.5s] IDE 柔和机械敲击 + 卡片切换 + 30 目标矩阵温润石块波扫点亮 + 3 张底卡弹出
for k in range(18):
    add_stereo(sfx_dry, b(32.5 + k * 0.25), mk_thock_key(0.95 + (k % 4) * 0.04), gain=0.62, pan=-0.35)
add_stereo(sfx_dry, b(39.85), mk_air_whoosh(0.35, 300, 2200), gain=0.38, pan=0.0)
add_stereo(sfx_dry, b(40.0), mk_card_pop(CM_PENT[5]), gain=0.40, pan=0.0)
for col in range(10):
    # 温润的 MC 方块点亮“笃”声 + 极轻 C 小调玻璃泛音，绝不刺耳！
    add_stereo(sfx_dry, b(40.5 + col * 0.5), mk_mc_block_place('stone', 0.9 + col * 0.04), gain=0.62, pan=-0.55 + col * 0.12)
    add_stereo(sfx_dry, b(40.5 + col * 0.5), mk_card_pop(CM_PENT[4 + (col % 6)]), gain=0.46, pan=-0.55 + col * 0.12)
for i in range(3):
    add_stereo(sfx_dry, b(44.5 + i * 0.5), mk_card_pop(CM_PENT[6 + i]), gain=0.30, pan=-0.45 + i * 0.45)

# [S4: 22.5–30.0s] 10 代 MC 版本穿越：丝滑气感掠过（彻底告别突兀蜂鸣！）+ 加载弹窗展开 + 丝滑气感推升
for i in range(10):
    add_stereo(sfx_dry, b(48.0 + i) - 0.12, mk_portal_pass(i), gain=0.78, pan=-0.25 if i % 2 == 0 else 0.25)
add_stereo(sfx_dry, b(58.0), mk_card_pop(CM_PENT[7]), gain=0.42, pan=0.0)
add_stereo(sfx_dry, b(58.6), mk_riser(2.35), gain=0.48, pan=0.0)

# [S5: 30.0–37.5s] 史蒂夫圆石脚步 + 断言轻点 + 3次质感挥镐敲矿 + 碎矿 + MC 柔和拾取 + C小调成就和弦
add_stereo(sfx_dry, b(65.2), mk_glass_shatter(), gain=0.95, pan=-0.12)
for k in range(6):
    add_stereo(sfx_dry, b(64.5 + k * 0.5), mk_mc_block_place('stone', 0.72 + (k % 2) * 0.08), gain=0.58, pan=-0.25)
for bt in (65.0, 67.0, 69.0, 75.0, 75.6):
    add_stereo(sfx_dry, b(bt), mk_card_pop(CM_PENT[7]), gain=0.58, pan=0.45)
for hit_bt in (68.5, 70.5, 72.5):
    add_stereo(sfx_dry, b(hit_bt), mk_pick_mine(), gain=1.08, pan=-0.08)
add_stereo(sfx_sub, b(72.55), mk_ore_break(), gain=1.12, pan=0.05)
add_stereo(sfx_dry, b(74.25), mk_mc_pickup(), gain=0.92, pan=-0.18)
add_stereo(sfx_dry, b(76.0), mk_cm_advancement(), gain=0.95, pan=0.25)

# [S6: 37.5–45.0s] 4 张四角标注卡片左右声道轻盈弹出 + 底部汇总条气感上滑
add_stereo(sfx_dry, b(81.5), mk_air_whoosh(0.65, 140, 950, peak_pos=0.45), gain=0.42, pan=-0.35)
add_stereo(sfx_dry, b(89.0), mk_air_whoosh(0.65, 140, 950, peak_pos=0.45), gain=0.40, pan=0.35)
for i, (bt, pan) in enumerate([(81.0, -0.6), (82.6, 0.6), (84.2, 0.6), (85.8, -0.6)]):
    add_stereo(sfx_dry, b(bt), mk_card_pop(CM_PENT[5 + i]), gain=0.78, pan=pan)
add_stereo(sfx_dry, b(87.85), mk_air_whoosh(0.42, 240, 2100), gain=0.42, pan=0.0)
add_stereo(sfx_dry, b(88.0), mk_card_pop(CM_PENT[5]), gain=0.36, pan=0.0)

# [S7: 45.0–52.5s] 终端温润敲击 + 6 宿主连接轻点 + 气泡弹出 + 星辉长剑锻造爆发 + 收束吸气
for k in range(12):
    add_stereo(sfx_dry, b(96.25 + k * 0.25), mk_thock_key(0.95 + (k % 3) * 0.05), gain=0.64, pan=-0.42)
for idx in range(6):
    add_stereo(sfx_dry, b(99.5 + idx * 0.5), mk_card_pop(CM_PENT[5 + (idx % 5)]), gain=0.62, pan=-0.38)
add_stereo(sfx_dry, b(103.2), mk_card_pop(CM_PENT[8]), gain=0.38, pan=-0.3)
add_stereo(sfx_sub, b(104.5), mk_ore_break(), gain=0.58, pan=0.35)
add_stereo(sfx_dry, b(104.5), mk_cm_advancement(), gain=0.35, pan=0.35)
add_stereo(sfx_dry, b(110.8), mk_air_whoosh(0.65, 220, 2800, peak_pos=0.85), gain=0.48, pan=0.0)

# [S8: 52.5–60.0s] 终章入场气感 + Logo 落锤重击（beat 120）+ 底部胶囊条丝滑弹出
add_stereo(sfx_dry, b(112.0), mk_air_whoosh(0.40, 280, 2400), gain=0.40, pan=0.0)
add_stereo(sfx_sub, b(120.0), mk_forge_anvil(1.1), gain=1.12, pan=0.0)
add_stereo(sfx_dry, b(121.55), mk_card_pop(CM_PENT[6]), gain=0.36, pan=0.0)
add_stereo(sfx_sub, b(126.6), mk_herobrine_sting(), gain=0.92, pan=0.0)

# ── 4. 统一立体声声场混响（让所有 Foley/UI 与音乐融在同一空间！） ──
ir_n = int(0.95 * SR)
t_ir = np.arange(ir_n) / SR
ir_l = fft_bp(rng.standard_normal(ir_n) * np.exp(-t_ir * 5.2), 260, 5200) * 0.016
ir_r = fft_bp(rng.standard_normal(ir_n) * np.exp(-t_ir * 5.2), 260, 5200) * 0.016
sfx_wet = np.zeros_like(sfx_dry)
sfx_wet[:, 0] = np.fft.irfft(np.fft.rfft(sfx_dry[:, 0], N) * np.fft.rfft(ir_l, N), N)
sfx_wet[:, 1] = np.fft.irfft(np.fft.rfft(sfx_dry[:, 1], N) * np.fft.rfft(ir_r, N), N)

# 温润 EQ 柔化干声（切掉 < 70Hz 泥泞与 > 7.5kHz 刺耳毛刺）
sfx_shaped = np.stack([
    fft_bp(sfx_dry[:, 0], 70, 7500),
    fft_bp(sfx_dry[:, 1], 70, 7500),
], axis=1)

sfx_bus = sfx_shaped * 1.05 + sfx_wet * 0.48 + sfx_sub * 0.95

# ── 5. 柔和透明侧链闪避（最多压 -3.2 dB，自然呼吸不抽吸）+ 气口 ──
sfx_env_raw = np.max(np.abs(sfx_bus), axis=1)
win = int(0.09 * SR)
kern = np.exp(-np.arange(win) / (0.028 * SR))
kern /= kern.sum()
sfx_env = np.convolve(sfx_env_raw, kern, mode='same')
duck = 1.0 - 0.36 * np.clip(sfx_env * 1.8, 0.0, 1.0)

tt = np.arange(N) / SR
bgm_gain = np.ones(N)
bgm_gain *= np.clip(tt / 0.03, 0, 1)
# 三个转场前温和气口（自然呼吸）
for a, bb in ((b(7.5), b(7.98)), (b(63.5), b(63.98)), (b(111.3), b(111.98))):
    i0, i1 = int(a * SR), int(bb * SR)
    f = int(0.04 * SR)
    bgm_gain[i0:i1] = 0.42
    bgm_gain[max(0, i0 - f):i0] *= np.linspace(1.0, 0.42, min(f, i0))
    bgm_gain[i1:min(N, i1 + f)] *= np.linspace(0.42, 1.0, min(f, N - i1))

fade0 = b(124.8)
bgm_gain *= np.where(tt > b(126.4), 0.0, 1.0)
bgm_gain *= np.where(tt > fade0, np.clip(1 - (tt - fade0) / (DUR - fade0 - 0.03), 0, 1) ** 1.5, 1.0)

# 黄金比例融合：音乐 0.88 为底色，质感音效 0.64 严丝合缝嵌在音乐内部
mix = bgm * (bgm_gain * duck)[:, None] * 0.62 + sfx_bus * 0.96
print(f'Mix balance: BGM_rms={20*math.log10(np.sqrt(np.mean((bgm*0.62)**2))+1e-9):.1f} dB, SFX_peak={20*math.log10(np.max(np.abs(sfx_bus*0.96))+1e-9):.1f} dB, SFX_active_rms={20*math.log10(np.sqrt(np.mean((sfx_bus[np.abs(sfx_bus)>0.01]*0.96)**2))+1e-9):.1f} dB')
mix = np.tanh(mix * 1.04)
pk = np.max(np.abs(mix))
if pk > 0:
    mix = mix / pk * 0.92

raw_path = os.path.join(OUT, 'audio_douyin_v10_raw.wav')
write_wav(raw_path, mix)

# ── 6. 总线胶水压缩（Glue Compressor）+ 抖音标准 -14 LUFS 母带 ──
final_wav = os.path.join(OUT, 'audio_douyin_v10.wav')
subprocess.run([
    'ffmpeg', '-y', '-hide_banner', '-loglevel', 'error',
    '-i', raw_path,
    '-af', 'highpass=f=28,acompressor=threshold=-12dB:ratio=2.2:attack=12:release=140:makeup=1.5dB,loudnorm=I=-14:TP=-1.0:LRA=8',
    '-ar', str(SR), '-ac', '2', '-c:a', 'pcm_s16le',
    final_wav
], check=True)

rms = float(np.sqrt(np.mean(read_wav(final_wav) ** 2)))
print(f'Studio-glued Douyin audio v8 → {final_wav}  {DUR:.3f}s  rms={20 * math.log10(max(rms, 1e-9)):.1f} dBFS')
