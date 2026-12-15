# -*- coding: utf-8 -*-
"""ModCrafting 宣传片 v12（46.000s @ 120.000 BPM）电影级音画母带管线：
1. 精确锁相剪辑 Split_Second_Torque.mp3（120.000 BPM，每小节精确 2.000s，偏移 0.090s）：
   - Block 1 (0.0–4.0s / 2 小节): 原曲 2.09s → 6.09s（科技拨弦前奏 + 跃升起拍）
   - Block 2 (4.0–36.0s / 16 小节，32s 完整不间断): 原曲 16.09s → 48.09s（弦乐蓄力 → Drop #1 → 旋律 Drop #2）
   - Block 3 (36.0–46.0s / 5 小节，10s 完整不间断): 原曲 54.09s → 64.09s（终极爆发 + 原曲自带鼓掌定版尾奏）
   仅 2 处 22ms 等功率余弦交叉淡化，零咔哒声、零掉拍！
2. 全套贴脸电影级 Foley 音效（严格锁定 F 小调五声 F-Ab-Bb-C-Eb，100% 和谐融入原曲）：
   - S0 (0–4s): 温润客制化机械键敲击 + 厚实回车 + 暗幕撕裂低频气浪
   - S1 (4–12s): 风弹重锤破风呼啸 + 两记 50Hz 超重低频砸地 + 方块森林生长“笃笃”立体声落位
   - S2 (12–24s): 像素立起晶音 / 熔炉火焰 + 铁砧重锤锻造 / 木石双层工坊高速落块 / 龙裔盔甲 5 连金属扣合
   - S3 (24–30s): 10 座版本天空拱门气感掠过 + 3 加载器和谐跃升
   - S4 (30–38s): 龙剑劈碎玻璃爆裂 + 末影龙深沉咆哮与双翼拍风 + 剑龙对撞冲击波 + 5 颗验证绿灯升调晶音 + PASS 和弦
   - S5 (38–46s): 26 宿主星环依次共振 + 42.0s 风弹重锤终章一击定版 + 星辉尾韵汇入原曲鼓掌收尾
3. 共享声场混响 + 柔和侧链呼吸 + 总线胶水压缩 + -14 LUFS / -1.0 dBTP 广播级母带。
"""

import math
import os
import shutil
import subprocess
import wave
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'out')
os.makedirs(OUT, exist_ok=True)

SR = 48000
BPM = 120.0
BP = 60.0 / BPM  # 0.500 s
TOTAL_BEATS = 88
DUR = TOTAL_BEATS * BP  # 44.000 s
N = int(round(DUR * SR))
rng = np.random.default_rng(20261214)

# F 小调五声音阶（经频谱实测与 Split_Second_Torque.mp3 主调 100% 同调）
FM_PENT = [349.23, 415.30, 466.16, 523.25, 622.25, 698.46, 830.61, 932.33, 1046.50]


def find_ffmpeg():
    if os.environ.get('FFMPEG'):
        return os.environ['FFMPEG']
    hit = shutil.which('ffmpeg')
    if hit:
        return hit
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def find_bgm():
    cands = [
        os.environ.get('MODCRAFTING_BGM'),
        os.path.join(OUT, 'Split_Second_Torque.mp3'),
        r'D:\下载\Split_Second_Torque.mp3',
    ]
    for c in cands:
        if c and os.path.exists(c):
            return c
    raise FileNotFoundError(f'找不到 BGM 文件，请设置 MODCRAFTING_BGM 或放到 {cands[1]}')


FFMPEG = find_ffmpeg()
SRC_BGM = find_bgm()


def b(beat):
    return float(beat * BP)


def accel_range(b0, b1, n, p=1.85, m=0.30):
    if n <= 1:
        return [b0]
    out = []
    for i in range(n):
        u = i / (n - 1)
        w = m * u + (1.0 - m) * (1.0 - (1.0 - u) ** p)
        out.append(b0 + (b1 - b0) * w)
    return out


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
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((x * 32767.0).astype('<i2').tobytes())


def fft_bp(sig, f_lo, f_hi):
    X = np.fft.rfft(sig)
    f = np.fft.rfftfreq(len(sig), 1.0 / SR)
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


# ── 1. 解码并无缝剪辑 46.000s BGM（仅 2 处 22ms 等功率余弦交叉淡化） ──
full_wav = os.path.join(OUT, '_torque_decoded.wav')
subprocess.run([
    FFMPEG, '-y', '-hide_banner', '-loglevel', 'error',
    '-i', SRC_BGM, '-ar', str(SR), '-ac', '2', '-c:a', 'pcm_s16le', full_wav
], check=True)
src = read_wav(full_wav)

# 精确小节起止点（单位秒，偏移 t0 = 0.090s，1 小节 = 2.000s，总长 44.000s）
BLOCKS = [
    (4.090,  6.090),   # Block 1: 2.000s (0–2s, 黄金2秒极速开场 + 起拍!)
    (16.090, 48.090),  # Block 2: 32.000s (2–34s, 全程不断!)
    (54.090, 64.090),  # Block 3: 10.000s (34–44s, 终极爆发 + 自带鼓掌定版尾奏!)
]
xfade = int(0.022 * SR)  # 22ms 等功率余弦交叉淡化
bgm = np.zeros((N, 2), dtype=np.float64)
cursor = 0
for bi, (t0, t1) in enumerate(BLOCKS):
    dur_n = int(round((t1 - t0) * SR))
    s0 = int(round(t0 * SR))
    if bi == 0:
        seg = src[s0:s0 + dur_n]
        bgm[0:len(seg)] = seg
        cursor = len(seg)
    else:
        # 向前多取 xfade 样本做平滑交叉淡化，锁死小节拍点不漂移
        pre = src[max(0, s0 - xfade):s0 + dur_n]
        if len(pre) < dur_n + xfade:
            pre = np.pad(pre, ((0, dur_n + xfade - len(pre)), (0, 0)))
        phi = np.linspace(0, math.pi * 0.5, xfade)[:, None]
        fo, fi = np.cos(phi), np.sin(phi)
        bgm[cursor - xfade:cursor] = bgm[cursor - xfade:cursor] * fo + pre[:xfade] * fi
        end_pos = min(N, cursor + dur_n)
        take = end_pos - cursor
        bgm[cursor:end_pos] = pre[xfade:xfade + take]
        cursor = end_pos

# 首尾柔顺包络（0..20ms 淡入，43.45..44.0s 干净自然收尾）
fi_n = int(0.020 * SR)
bgm[:fi_n] *= np.linspace(0, 1, fi_n)[:, None]
fo_start = int(43.45 * SR)
bgm[fo_start:] *= np.linspace(1, 0, N - fo_start)[:, None] ** 1.6


# ── 2. 电影级 Foley 音效合成器 ──
def mk_thock_key(pitch=1.0):
    n = int(0.045 * SR)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * (240 * pitch * np.exp(-t * 48) + 115) * t) * np.exp(-t * 95) * 0.7
    click = fft_bp(rng.standard_normal(n) * np.exp(-t * 210), 1100 * pitch, 3400 * pitch) * 0.65
    return (body + click) * np.minimum(1.0, t / 0.0015)


def mk_enter():
    n = int(0.11 * SR)
    t = np.arange(n) / SR
    sub = np.sin(2 * np.pi * (160 * np.exp(-t * 32) + 64) * t) * np.exp(-t * 32) * 0.85
    air = fft_bp(rng.standard_normal(n) * np.exp(-t * 40), 700, 3200) * 0.55
    return (sub + air) * np.minimum(1.0, t / 0.002)


def mk_whoosh(dur=0.55, f0=180, f1=2200, peak_pos=0.65):
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    env = np.where(u < peak_pos, (u / peak_pos) ** 1.8, ((1 - u) / (1 - peak_pos)) ** 1.6)
    noise = rng.standard_normal(n)
    sig = fft_bp(noise * env, f0, f1) * 0.85
    # 加一点低频空气推力
    sub = np.sin(2 * np.pi * (55 + 65 * u) * t) * env * 0.25
    return sig + sub


def mk_mace_slam(heavy=1.0):
    n = int(0.95 * SR)
    t = np.arange(n) / SR
    sub = np.sin(2 * np.pi * (125 * np.exp(-t * 14) + 42) * t) * np.exp(-t * 5.2) * 1.15 * heavy
    metal = (
        np.sin(2 * np.pi * 349.23 * t) * 0.35 +
        np.sin(2 * np.pi * 698.46 * t) * 0.22 +
        np.sin(2 * np.pi * 1175.0 * t) * 0.14
    ) * np.exp(-t * 11.0)
    crack = fft_bp(rng.standard_normal(n) * np.exp(-t * 42), 500, 5200) * 0.95
    wind = fft_bp(rng.standard_normal(n) * np.exp(-t * 6.5) * np.minimum(1, t / 0.03), 180, 1400) * 0.55
    return (sub + metal + crack + wind) * np.minimum(1.0, t / 0.0015)


def mk_block_pop(pitch=1.0):
    n = int(0.065 * SR)
    t = np.arange(n) / SR
    f = 280 * pitch * np.exp(-t * 24) + 140 * pitch
    wood = np.sin(2 * np.pi * f * t) * np.exp(-t * 55) * 0.72
    tap = fft_bp(rng.standard_normal(n) * np.exp(-t * 140), 900, 3200) * 0.35
    return (wood + tap) * np.minimum(1.0, t / 0.0012)


def mk_anvil_clang(pitch=1.0):
    n = int(0.55 * SR)
    t = np.arange(n) / SR
    f0 = 523.25 * pitch
    ring = (
        np.sin(2 * np.pi * f0 * t) * 0.55 +
        np.sin(2 * np.pi * f0 * 1.50 * t) * 0.35 +
        np.sin(2 * np.pi * f0 * 2.75 * t) * 0.22 +
        np.sin(2 * np.pi * f0 * 4.10 * t) * 0.10
    ) * np.exp(-t * 7.5)
    hit = fft_bp(rng.standard_normal(n) * np.exp(-t * 85), 1400, 6800) * 0.75
    return (ring + hit) * np.minimum(1.0, t / 0.001)


def mk_armor_clink(idx=0):
    n = int(0.24 * SR)
    t = np.arange(n) / SR
    f0 = FM_PENT[min(idx + 2, len(FM_PENT) - 1)]
    clink = (np.sin(2 * np.pi * f0 * t) * 0.45 + np.sin(2 * np.pi * f0 * 2.41 * t) * 0.28) * np.exp(-t * 18)
    latch = fft_bp(rng.standard_normal(n) * np.exp(-t * 90), 1800, 7200) * 0.65
    thump = np.sin(2 * np.pi * (140 * np.exp(-t * 30) + 58) * t) * np.exp(-t * 28) * 0.5
    return (clink + latch + thump) * np.minimum(1.0, t / 0.001)


def mk_glass_shatter():
    n = int(0.85 * SR)
    t = np.arange(n) / SR
    burst = fft_bp(rng.standard_normal(n) * np.exp(-t * 16), 2400, 9500) * 0.85
    shards = np.zeros(n)
    for _ in range(18):
        pos = int(rng.uniform(0.01, 0.42) * SR)
        ln = int(rng.uniform(0.03, 0.11) * SR)
        ts = np.arange(ln) / SR
        f = rng.uniform(2200, 6800)
        p = np.sin(2 * np.pi * f * ts) * np.exp(-ts * 38) * rng.uniform(0.06, 0.16)
        e = min(n, pos + ln)
        shards[pos:e] += p[:e - pos]
    sub = np.sin(2 * np.pi * (110 * np.exp(-t * 22) + 46) * t) * np.exp(-t * 14) * 0.65
    return (burst + shards + sub) * np.minimum(1.0, t / 0.001)


def mk_dragon_roar(dur=1.85):
    n = int(dur * SR)
    t = np.arange(n) / SR
    env = np.minimum(1.0, t / 0.16) * np.exp(-np.maximum(0, t - 0.55) * 1.9)
    # 锯齿低频喉音 + 滤波咆哮噪音
    f_pitch = 92 * np.exp(-t * 0.35) + 54 + np.sin(2 * np.pi * 6.5 * t) * 4.5
    phase = np.cumsum(2 * np.pi * f_pitch / SR)
    growl = np.tanh((np.sin(phase) + 0.6 * np.sin(2 * phase) + 0.4 * np.sin(3 * phase)) * 1.8) * 0.48
    breath = fft_bp(rng.standard_normal(n), 280, 1850) * 0.85
    sub = np.sin(2 * np.pi * 48 * t) * 0.42
    return (growl + breath + sub) * env


def mk_chime(freq, dur=0.55):
    n = int(dur * SR)
    t = np.arange(n) / SR
    sig = (
        np.sin(2 * np.pi * freq * t) * 0.65 +
        np.sin(2 * np.pi * freq * 2.0 * t) * 0.25 +
        np.sin(2 * np.pi * freq * 3.0 * t) * 0.10
    ) * np.exp(-t * 6.5) * np.minimum(1.0, t / 0.004)
    return sig


def mk_chord(freqs, dur=1.25):
    n = int(dur * SR)
    t = np.arange(n) / SR
    sig = np.zeros(n)
    for f in freqs:
        sig += (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * f * 2 * t))
    sig /= max(1, len(freqs))
    return sig * np.exp(-t * 2.6) * np.minimum(1.0, t / 0.015)


def mk_title_slash(pitch=1.0):
    """电影级动效字卡切入音效：干净短促气刃掠过 + 低频轻顿 + F 小调水晶点睛（绝不吵耳，大幅增强文字出场存在感！）"""
    n = int(0.32 * SR)
    t = np.arange(n) / SR
    env = np.minimum(1.0, t / 0.012) * np.exp(-t * 11.5)
    air = fft_bp(rng.standard_normal(n), 950 * pitch, 5200 * pitch) * env * 0.52
    sub = np.sin(2 * np.pi * (120 * np.exp(-t * 24) + 52) * t) * np.exp(-t * 22) * 0.62
    f_note = FM_PENT[min(len(FM_PENT) - 1, max(0, int(round(3 * pitch))))]
    tick = (np.sin(2 * np.pi * f_note * t) * 0.30 + np.sin(2 * np.pi * f_note * 2.0 * t) * 0.14) * np.exp(-t * 16)
    return (air + sub + tick) * np.minimum(1.0, t / 0.002)


# ── 3. 按 v14 timeline.js 精确 88 拍事件铺设全片 Foley 音轨 ──
sfx_dry = np.zeros((N, 2), dtype=np.float64)
sfx_sub = np.zeros((N, 2), dtype=np.float64)

# S0 (0–4 拍): 极速连打给 3D 重锤蓄能 + 2.75 拍回车 + 2.90 拍冲穿风弹传送门直入 S1!
PROMPT_LEN = 16
for i, bt in enumerate(accel_range(0.18, 2.45, PROMPT_LEN, 1.65, 0.35)):
    add_stereo(sfx_dry, b(bt), mk_thock_key(0.95 + (i % 5) * 0.03), gain=0.40, pan=(i / PROMPT_LEN - 0.5) * 0.4)
add_stereo(sfx_dry, b(2.75), mk_enter(), gain=0.76)
add_stereo(sfx_dry, b(2.90), mk_whoosh(0.85, 190, 3200, 0.78), gain=0.72)

# S1 (4–20 拍): 零停顿 1.0s 第一人称加速俯冲 → 6 拍首砸弹射 → 12 拍第三人称暴扣成林 → 15.6 拍文拍切入！
add_stereo(sfx_dry, b(4.20), mk_whoosh(0.92, 180, 2900, 0.88), gain=0.62)
add_stereo(sfx_sub, b(6.0), mk_mace_slam(1.12), gain=0.86)
add_stereo(sfx_dry, b(6.22), mk_whoosh(0.65, 220, 2600, 0.35), gain=0.56)
add_stereo(sfx_dry, b(10.35), mk_whoosh(0.88, 180, 3100, 0.86), gain=0.68)
add_stereo(sfx_sub, b(12.0), mk_mace_slam(1.32), gain=0.96)
for i in range(26):
    t_pop = b(12.20 + i * 0.12)
    add_stereo(sfx_dry, t_pop, mk_block_pop(0.85 + (i % 7) * 0.08), gain=0.22, pan=rng.uniform(-0.75, 0.75))
add_stereo(sfx_dry, b(14.4), mk_title_slash(1.0), gain=0.52)
add_stereo(sfx_dry, b(19.0), mk_whoosh(0.55, 260, 3200, 0.80), gain=0.56)

# S2 (20–44 拍): 四连「居中 1 行破题 → 丝滑归位左上角」
for idx, sb in enumerate([20.0, 26.0, 32.0, 38.0]):
    add_stereo(sfx_dry, b(sb), mk_title_slash(0.92 + idx * 0.14), gain=0.46)
for i in range(6):
    add_stereo(sfx_dry, b(21.45 + i * 0.34), mk_chime(FM_PENT[i % 5], 0.34), gain=0.22, pan=-0.4 + i * 0.16)
for i, lb in enumerate([1.45, 1.82, 2.18, 2.55, 2.92]):
    add_stereo(sfx_dry, b(26 + lb), mk_block_pop(1.05 + i * 0.08), gain=0.38, pan=-0.45 + i * 0.18)
add_stereo(sfx_dry, b(29.8), mk_anvil_clang(1.0), gain=0.80, pan=0.25)
add_stereo(sfx_sub, b(29.8), mk_mace_slam(0.76), gain=0.52)
for i in range(28):
    add_stereo(sfx_dry, b(33.30 + i * 0.13), mk_block_pop(0.82 + (i % 8) * 0.06), gain=0.24, pan=rng.uniform(-0.7, 0.7))
for idx, hb in enumerate([39.6, 40.35, 41.1, 41.85, 42.6]):
    add_stereo(sfx_dry, b(hb), mk_armor_clink(idx), gain=0.68, pan=(-0.3 if idx % 2 == 0 else 0.3))
add_stereo(sfx_dry, b(42.6), mk_anvil_clang(1.25), gain=0.58)

# S3 (44–56 拍): 44.0 居中破题→归位 + 三岛掠过 + 53.6 底部定标
add_stereo(sfx_dry, b(44.0), mk_title_slash(1.05), gain=0.48)
for idx, rb in enumerate([45.8, 48.6, 51.8]):
    add_stereo(sfx_dry, b(rb), mk_whoosh(0.62, 220 + idx * 80, 2400 + idx * 300, 0.55), gain=0.46, pan=(idx - 1) * 0.4)
    add_stereo(sfx_dry, b(rb + 0.12), mk_chime(FM_PENT[idx + 2], 0.62), gain=0.30, pan=(idx - 1) * 0.4)
add_stereo(sfx_dry, b(53.6), mk_title_slash(1.18), gain=0.48)
add_stereo(sfx_dry, b(53.7), mk_chord([FM_PENT[0], FM_PENT[2], FM_PENT[3], FM_PENT[5]], 0.95), gain=0.44)

# S4 (56–72 拍): 56.0 红牌 → 57.5 劈碎 → 57.6 绿字归位 → 61/64/67 三项实时点亮 → 68.0 对撞 → 68.6 PASS 印章！
add_stereo(sfx_dry, b(56.0), mk_title_slash(0.82), gain=0.46)
add_stereo(sfx_dry, b(57.5), mk_glass_shatter(), gain=0.84)
add_stereo(sfx_dry, b(57.65), mk_chime(FM_PENT[5], 0.48), gain=0.36)
add_stereo(sfx_dry, b(60.2), mk_dragon_roar(1.9), gain=0.86, pan=-0.18)
for idx, cb in enumerate([61.0, 64.0, 67.0]):
    add_stereo(sfx_dry, b(cb), mk_chime(FM_PENT[idx + 3], 0.46), gain=0.38, pan=0.45)
add_stereo(sfx_dry, b(62.6), mk_whoosh(0.55, 110, 900, 0.5), gain=0.55, pan=0.25)
add_stereo(sfx_dry, b(64.8), mk_whoosh(0.52, 120, 1050, 0.5), gain=0.58, pan=-0.2)
add_stereo(sfx_dry, b(66.8), mk_whoosh(0.48, 130, 1150, 0.5), gain=0.52, pan=0.15)
add_stereo(sfx_sub, b(68.0), mk_mace_slam(1.32), gain=0.96)
add_stereo(sfx_dry, b(68.0), mk_anvil_clang(1.35), gain=0.68)
add_stereo(sfx_dry, b(68.6), mk_title_slash(1.22), gain=0.54)
add_stereo(sfx_dry, b(68.7), mk_chord([FM_PENT[0], FM_PENT[3], FM_PENT[5], FM_PENT[7]], 1.4), gain=0.56)

# S5 (72–88 拍): 72.0 居中破题→归位 + 4 旗舰宿主 + 80.0(40.0s) 一锤定版官方 Logo!
add_stereo(sfx_dry, b(72.0), mk_title_slash(1.08), gain=0.48)
for idx, hb in enumerate([74.2, 75.1, 76.0, 76.9]):
    add_stereo(sfx_dry, b(hb), mk_chime(FM_PENT[idx + 3], 0.45), gain=0.35, pan=(-0.55 if idx % 2 == 0 else 0.55))
add_stereo(sfx_dry, b(78.9), mk_whoosh(0.62, 220, 3200, 0.85), gain=0.62)
add_stereo(sfx_sub, b(80.0), mk_mace_slam(1.28), gain=0.96)
add_stereo(sfx_dry, b(80.0), mk_anvil_clang(1.0), gain=0.72)
add_stereo(sfx_dry, b(80.1), mk_chord([FM_PENT[0], FM_PENT[2], FM_PENT[3], FM_PENT[5]], 1.8), gain=0.52)
add_stereo(sfx_dry, b(85.0), mk_chime(FM_PENT[5], 0.85), gain=0.34)


# ── 4. 共享声场胶水混响 + 柔和侧链闪避 + -14 LUFS 母带 ──
ir_n = int(0.42 * SR)
t_ir = np.arange(ir_n) / SR
ir_l = fft_bp(rng.standard_normal(ir_n) * np.exp(-t_ir * 7.2), 260, 4800)
ir_r = fft_bp(rng.standard_normal(ir_n) * np.exp(-t_ir * 7.0), 260, 4800)
ir_l /= np.sqrt(np.sum(ir_l ** 2) + 1e-12)
ir_r /= np.sqrt(np.sum(ir_r ** 2) + 1e-12)

def conv_fft(a, b_ir):
    m = 1 << int(math.ceil(math.log2(len(a) + len(b_ir) - 1)))
    return np.fft.irfft(np.fft.rfft(a, m) * np.fft.rfft(b_ir, m), m)[:len(a)]

sfx_wet = np.stack([conv_fft(sfx_dry[:, 0], ir_l), conv_fft(sfx_dry[:, 1], ir_r)], axis=1)
sfx_shaped = np.stack([fft_bp(sfx_dry[:, 0], 75, 8200), fft_bp(sfx_dry[:, 1], 75, 8200)], axis=1)
sfx_bus = sfx_shaped * 0.92 + sfx_wet * 0.36 + sfx_sub * 0.88

# 极自然透明侧链闪避（让重锤与龙吼穿透力拉满而不破坏原曲律动）
sfx_env_raw = np.max(np.abs(sfx_bus), axis=1)
win = int(0.08 * SR)
kern = np.exp(-np.arange(win) / (0.025 * SR))
kern /= kern.sum()
sfx_env = np.convolve(sfx_env_raw, kern, mode='same')
duck = 1.0 - 0.32 * np.clip(sfx_env * 1.6, 0.0, 1.0)

mix = bgm * duck[:, None] * 0.78 + sfx_bus * 0.74
mix = np.tanh(mix * 1.02)
pk = np.max(np.abs(mix))
if pk > 0:
    mix = mix / pk * 0.92

raw_path = os.path.join(OUT, 'audio_v15_torque_raw.wav')
final_wav = os.path.join(OUT, 'audio_v15_torque.wav')
write_wav(raw_path, mix)

subprocess.run([
    FFMPEG, '-y', '-hide_banner', '-loglevel', 'error',
    '-i', raw_path,
    '-af', 'highpass=f=28,acompressor=threshold=-12dB:ratio=2.0:attack=12:release=140:makeup=1.2dB,loudnorm=I=-14:TP=-1.0:LRA=8',
    '-ar', str(SR), '-ac', '2', '-c:a', 'pcm_s16le',
    final_wav
], check=True)

fin = read_wav(final_wav)
rms = float(np.sqrt(np.mean(fin ** 2)))
peak_db = 20 * math.log10(max(float(np.max(np.abs(fin))), 1e-9))
print(f'v12 Torque Cinema Audio → {final_wav}  dur={len(fin)/SR:.3f}s  rms={20*math.log10(max(rms,1e-9)):.1f} dBFS  peak={peak_db:.2f} dBFS')
