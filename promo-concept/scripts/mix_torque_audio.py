# -*- coding: utf-8 -*-
"""ModCrafting 宣传片 v16（44.000s @ 120.000 BPM）电影级音画母带管线：
1. 精确锁相剪辑 Split_Second_Torque.mp3（120.000 BPM，每小节精确 2.000s，偏移 0.090s）：
   - Block 1 (0.0–2.0s / 1 小节): 适度提亮 +3.8dB 并叠加电影开屏低频轰鸣与悬念上升器 + 110ms 落拍前真空呼吸，彻底解决前 2 秒偏弱问题！
   - Block 2 (2.0–34.0s / 16 小节，32s 完整不间断): 原曲 16.09s → 48.09s（弦乐蓄力 → Drop #1 → 旋律 Drop #2）
   - Block 3 (34.0–44.0s / 5 小节，10s 完整不间断): 原曲 54.09s → 64.09s（Final Drop 爆发 + 原曲自带鼓掌定版尾奏）
2. 100% 精确对齐 v16 timeline.js 全部 88 拍事件（F 小调五声 F-Ab-Bb-C-Eb 同调 Foley 音效）。
3. 共享声场混响 + 柔和侧链呼吸 + -14 LUFS / -1.0 dBTP 抖音/B站广播级母带。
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
rng = np.random.default_rng(20261215)

# F 小调五声音阶（与 Split_Second_Torque.mp3 主调 100% 同调）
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
        os.path.join(OUT, '_torque_decoded.wav'),
    ]
    for c in cands:
        if c and os.path.exists(c):
            return c
    raise FileNotFoundError(f'找不到 BGM 文件，请设置 MODCRAFTING_BGM 或放到 {cands[1]}')


FFMPEG = find_ffmpeg()
SRC_BGM = find_bgm()


def b(beat):
    return float(beat * BP)


def accel_range(b0, b1, n, p=1.55, m=0.35):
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


# ── 1. 解码并无缝剪辑 44.000s BGM ──
full_wav = os.path.join(OUT, '_torque_decoded.wav')
if os.path.abspath(SRC_BGM) != os.path.abspath(full_wav):
    subprocess.run([
        FFMPEG, '-y', '-hide_banner', '-loglevel', 'error',
        '-i', SRC_BGM, '-ar', str(SR), '-ac', '2', '-c:a', 'pcm_s16le', full_wav
    ], check=True)
src = read_wav(full_wav)

BLOCKS = [
    (4.090,  6.090),   # Block 1: 0–2s 黄金开场
    (16.090, 48.090),  # Block 2: 2–34s 完整 32s 双 Drop
    (54.090, 64.090),  # Block 3: 34–44s 终极爆发 + 自带鼓掌定版尾奏
]
xfade = int(0.022 * SR)
bgm = np.zeros((N, 2), dtype=np.float64)
cursor = 0
for bi, (t0, t1) in enumerate(BLOCKS):
    dur_n = int(round((t1 - t0) * SR))
    s0 = int(round(t0 * SR))
    if bi == 0:
        seg = src[s0:s0 + dur_n] * 1.55  # 黄金 2 秒提亮 +3.8dB，抖音/B站首屏能量在线！
        bgm[0:len(seg)] = seg
        cursor = len(seg)
    else:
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

# 2.00s Drop 前 100ms 轻呼吸收束（1.88–1.98s），让 2.00s 穿云俯冲瞬间炸裂！
breath_a, breath_b = int(1.88 * SR), int(1.98 * SR)
bgm[breath_a:breath_b] *= np.linspace(1.0, 0.38, breath_b - breath_a)[:, None]

# 4.70–4.85s 卡通最高点悬停微顿呼吸（突出「风爆 255」悬停一拍再陨石暴扣的喜剧张力！）
hang_a, hang_b, hang_c = int(4.68 * SR), int(4.78 * SR), int(4.88 * SR)
bgm[hang_a:hang_b] *= np.linspace(1.0, 0.52, hang_b - hang_a)[:, None]
bgm[hang_b:hang_c] *= np.linspace(0.52, 1.0, hang_c - hang_b)[:, None]

# 首尾柔顺包络
fi_n = int(0.015 * SR)
bgm[:fi_n] *= np.linspace(0, 1, fi_n)[:, None]
fo_start = int(43.45 * SR)
bgm[fo_start:] *= np.linspace(1, 0, N - fo_start)[:, None] ** 1.6


# ── 2. 电影级 Foley 音效合成器 ──
def mk_intro_boom():
    """第 0 秒影院级定调低频轰鸣 + 晶莹泛音（瞬间抓耳！）"""
    n = int(0.85 * SR)
    t = np.arange(n) / SR
    sub = np.sin(2 * np.pi * (96 * np.exp(-t * 9.5) + 43.65) * t) * np.exp(-t * 4.2) * 1.05
    shimmer = (np.sin(2 * np.pi * 349.23 * t) * 0.28 + np.sin(2 * np.pi * 523.25 * t) * 0.22 + np.sin(2 * np.pi * 698.46 * t) * 0.16) * np.exp(-t * 4.8)
    air = fft_bp(rng.standard_normal(n) * np.exp(-t * 14), 300, 3200) * 0.35
    return (sub + shimmer + air) * np.minimum(1.0, t / 0.004)


def mk_tension_riser(dur=1.75):
    """F 小调电影级聚能上升器（配合 0–1.85s 重锤蓄能）"""
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    env = (u ** 1.9) * np.minimum(1.0, (1.0 - u) / 0.04)
    f_sweep = 174.61 * (2.0 ** (u * 1.5))
    ph = np.cumsum(2 * np.pi * f_sweep / SR)
    tone = (np.sin(ph) * 0.45 + np.sin(2 * ph) * 0.25) * env
    air = fft_bp(rng.standard_normal(n) * env, 400, 4800) * 0.45
    return tone + air


def mk_thock_key(pitch=1.0):
    n = int(0.045 * SR)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * (240 * pitch * np.exp(-t * 48) + 115) * t) * np.exp(-t * 95) * 0.72
    click = fft_bp(rng.standard_normal(n) * np.exp(-t * 210), 1100 * pitch, 3600 * pitch) * 0.68
    return (body + click) * np.minimum(1.0, t / 0.0015)


def mk_enter():
    n = int(0.14 * SR)
    t = np.arange(n) / SR
    sub = np.sin(2 * np.pi * (175 * np.exp(-t * 28) + 62) * t) * np.exp(-t * 26) * 0.95
    air = fft_bp(rng.standard_normal(n) * np.exp(-t * 38), 750, 3600) * 0.62
    return (sub + air) * np.minimum(1.0, t / 0.0018)


def mk_whoosh(dur=0.55, f0=180, f1=2200, peak_pos=0.65):
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    env = np.where(u < peak_pos, (u / peak_pos) ** 1.8, ((1 - u) / (1 - peak_pos)) ** 1.6)
    noise = rng.standard_normal(n)
    sig = fft_bp(noise * env, f0, f1) * 0.88
    sub = np.sin(2 * np.pi * (55 + 68 * u) * t) * env * 0.28
    return sig + sub


def mk_mace_slam(heavy=1.0):
    n = int(1.05 * SR)
    t = np.arange(n) / SR
    sub = np.sin(2 * np.pi * (130 * np.exp(-t * 14) + 41) * t) * np.exp(-t * 4.8) * 1.22 * heavy
    metal = (
        np.sin(2 * np.pi * 349.23 * t) * 0.38 +
        np.sin(2 * np.pi * 698.46 * t) * 0.24 +
        np.sin(2 * np.pi * 1175.0 * t) * 0.16
    ) * np.exp(-t * 10.5)
    crack = fft_bp(rng.standard_normal(n) * np.exp(-t * 40), 520, 5600) * 1.0
    wind = fft_bp(rng.standard_normal(n) * np.exp(-t * 6.0) * np.minimum(1, t / 0.025), 180, 1500) * 0.60
    return (sub + metal + crack + wind) * np.minimum(1.0, t / 0.0015)


def mk_block_pop(pitch=1.0):
    n = int(0.065 * SR)
    t = np.arange(n) / SR
    f = 285 * pitch * np.exp(-t * 24) + 142 * pitch
    wood = np.sin(2 * np.pi * f * t) * np.exp(-t * 55) * 0.72
    tap = fft_bp(rng.standard_normal(n) * np.exp(-t * 140), 900, 3200) * 0.36
    return (wood + tap) * np.minimum(1.0, t / 0.0012)


def mk_anvil_clang(pitch=1.0):
    n = int(0.58 * SR)
    t = np.arange(n) / SR
    f0 = 523.25 * pitch
    ring = (
        np.sin(2 * np.pi * f0 * t) * 0.56 +
        np.sin(2 * np.pi * f0 * 1.50 * t) * 0.36 +
        np.sin(2 * np.pi * f0 * 2.75 * t) * 0.22 +
        np.sin(2 * np.pi * f0 * 4.10 * t) * 0.10
    ) * np.exp(-t * 7.2)
    hit = fft_bp(rng.standard_normal(n) * np.exp(-t * 82), 1400, 7200) * 0.78
    return (ring + hit) * np.minimum(1.0, t / 0.001)


def mk_armor_clink(idx=0):
    n = int(0.24 * SR)
    t = np.arange(n) / SR
    f0 = FM_PENT[min(idx + 2, len(FM_PENT) - 1)]
    clink = (np.sin(2 * np.pi * f0 * t) * 0.46 + np.sin(2 * np.pi * f0 * 2.41 * t) * 0.30) * np.exp(-t * 17)
    latch = fft_bp(rng.standard_normal(n) * np.exp(-t * 90), 1800, 7400) * 0.68
    thump = np.sin(2 * np.pi * (140 * np.exp(-t * 30) + 58) * t) * np.exp(-t * 28) * 0.52
    return (clink + latch + thump) * np.minimum(1.0, t / 0.001)


def mk_sword_slash():
    """利刃劈空气刃声（用于 S4 劈碎红警牌 & 终极剑龙对撞）"""
    n = int(0.32 * SR)
    t = np.arange(n) / SR
    u = t / 0.32
    f = 2200 * np.exp(-u * 2.2) + 680
    ph = np.cumsum(2 * np.pi * f / SR)
    ring = np.sin(ph) * np.exp(-t * 14) * 0.45
    air = fft_bp(rng.standard_normal(n) * np.exp(-t * 18), 1400, 8200) * 0.85
    return (ring + air) * np.minimum(1.0, t / 0.003)


def mk_glass_shatter():
    n = int(0.90 * SR)
    t = np.arange(n) / SR
    burst = fft_bp(rng.standard_normal(n) * np.exp(-t * 15), 2400, 9600) * 0.90
    shards = np.zeros(n)
    for _ in range(22):
        pos = int(rng.uniform(0.01, 0.44) * SR)
        ln = int(rng.uniform(0.03, 0.12) * SR)
        ts = np.arange(ln) / SR
        f = rng.uniform(2200, 7200)
        p = np.sin(2 * np.pi * f * ts) * np.exp(-ts * 36) * rng.uniform(0.06, 0.17)
        e = min(n, pos + ln)
        shards[pos:e] += p[:e - pos]
    sub = np.sin(2 * np.pi * (115 * np.exp(-t * 22) + 46) * t) * np.exp(-t * 14) * 0.70
    return (burst + shards + sub) * np.minimum(1.0, t / 0.001)


def mk_dragon_roar(dur=1.90):
    n = int(dur * SR)
    t = np.arange(n) / SR
    env = np.minimum(1.0, t / 0.16) * np.exp(-np.maximum(0, t - 0.55) * 1.85)
    f_pitch = 94 * np.exp(-t * 0.35) + 52 + np.sin(2 * np.pi * 6.5 * t) * 4.8
    phase = np.cumsum(2 * np.pi * f_pitch / SR)
    growl = np.tanh((np.sin(phase) + 0.6 * np.sin(2 * phase) + 0.4 * np.sin(3 * phase)) * 1.85) * 0.50
    breath = fft_bp(rng.standard_normal(n), 280, 1900) * 0.88
    sub = np.sin(2 * np.pi * 46 * t) * 0.46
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


def mk_chord(freqs, dur=1.35):
    n = int(dur * SR)
    t = np.arange(n) / SR
    sig = np.zeros(n)
    for f in freqs:
        sig += (np.sin(2 * np.pi * f * t) + 0.3 * np.sin(2 * np.pi * f * 2 * t))
    sig /= max(1, len(freqs))
    return sig * np.exp(-t * 2.5) * np.minimum(1.0, t / 0.015)


def mk_enchant_swell(step=0):
    """三连滑稽附魔暴涨音效（step 0/1/2）：Q 弹卡通升调充气 BWOOP + F 小调魔法晶音，步步升级！"""
    dur = 0.34 if step < 2 else 0.52
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    # 卡通弹性上滑低音（像气球/锤头突然鼓起来！）
    f_start = [130.0, 175.0, 220.0][step]
    f_end = [310.0, 440.0, 620.0][step]
    f_curve = f_start + (f_end - f_start) * (1.0 - np.exp(-u * 6.5))
    ph = np.cumsum(2 * np.pi * f_curve / SR)
    boing = (np.sin(ph) * 0.72 + np.sin(2 * ph) * 0.24) * np.exp(-t * (6.2 if step < 2 else 3.8))
    # 附魔魔法晶莹泛音（严格锁定 F 小调五声）
    f_ch = [FM_PENT[3], FM_PENT[5], FM_PENT[8]][step]
    sparkle = (np.sin(2 * np.pi * f_ch * t) * 0.45 + np.sin(2 * np.pi * f_ch * 1.5 * t) * 0.25) * np.exp(-t * 9.0)
    air = fft_bp(rng.standard_normal(n) * np.exp(-t * 14), 800 + step * 500, 4600 + step * 1000) * 0.48
    return (boing + sparkle + air) * np.minimum(1.0, t / 0.005)


def mk_crit_crack():
    """MC 暴击 99999! 爽脆高频星花爆裂层"""
    n = int(0.38 * SR)
    t = np.arange(n) / SR
    snap = fft_bp(rng.standard_normal(n) * np.exp(-t * 36), 1800, 9200) * 0.90
    ping = (np.sin(2 * np.pi * 1046.50 * t) * 0.45 + np.sin(2 * np.pi * 1396.91 * t) * 0.35 + np.sin(2 * np.pi * 2093.0 * t) * 0.25) * np.exp(-t * 11.0)
    return (snap + ping) * np.minimum(1.0, t / 0.001)


def mk_shrink_zip():
    """落地后巨锤「咻」一下缩回帅气正常尺寸的轻巧下滑音"""
    n = int(0.24 * SR)
    t = np.arange(n) / SR
    u = t / 0.24
    f = 880.0 * np.exp(-u * 2.2) + 220.0
    ph = np.cumsum(2 * np.pi * f / SR)
    return np.sin(ph) * np.exp(-t * 10.0) * np.minimum(1.0, t / 0.004) * 0.48


def mk_title_slash(pitch=1.0):
    n = int(0.32 * SR)
    t = np.arange(n) / SR
    env = np.minimum(1.0, t / 0.012) * np.exp(-t * 11.5)
    air = fft_bp(rng.standard_normal(n), 950 * pitch, 5200 * pitch) * env * 0.48
    sub = np.sin(2 * np.pi * (120 * np.exp(-t * 24) + 52) * t) * np.exp(-t * 22) * 0.58
    f_note = FM_PENT[min(len(FM_PENT) - 1, max(0, int(round(3 * pitch))))]
    tick = (np.sin(2 * np.pi * f_note * t) * 0.28 + np.sin(2 * np.pi * f_note * 2.0 * t) * 0.12) * np.exp(-t * 16)
    return (air + sub + tick) * np.minimum(1.0, t / 0.002)


# ── 3. 按 v16 timeline.js 精确 88 拍事件铺设全片 Foley 音轨 ──
sfx_dry = np.zeros((N, 2), dtype=np.float64)
sfx_sub = np.zeros((N, 2), dtype=np.float64)

# S0 (0–4 拍，0.0–2.0s)：第 0 秒影院定调低频轰鸣 + 聚能上升器 + 极速机械键击 + 回车冲门！
add_stereo(sfx_sub, 0.0, mk_intro_boom(), gain=0.82)
add_stereo(sfx_dry, 0.14, mk_tension_riser(1.74), gain=0.52)
PROMPT_LEN = 16
for i, bt in enumerate(accel_range(0.08, 2.25, PROMPT_LEN, 1.55, 0.35)):
    if i < 5:
        continue  # 前 6 字第 0 帧已亮出，从第 6 字开始清脆连打！
    add_stereo(sfx_dry, b(bt), mk_thock_key(0.95 + (i % 5) * 0.03), gain=0.46, pan=(i / PROMPT_LEN - 0.5) * 0.45)
add_stereo(sfx_dry, b(2.75), mk_enter(), gain=0.84)
add_stereo(sfx_dry, b(2.88), mk_whoosh(0.86, 190, 3400, 0.80), gain=0.78)

# S1 (4–20 拍，2.0–10.0s)：穿云俯冲 → 6 拍首砸爆碎 → 7/8/9 拍三连滑稽附魔暴涨 → 12 拍核爆暴击成林+缩回+悦灵 → 18.2 拍俯冲切谷！
add_stereo(sfx_dry, b(4.06), mk_whoosh(0.96, 180, 3000, 0.88), gain=0.66)
add_stereo(sfx_sub, b(6.0), mk_mace_slam(1.18), gain=0.90)
add_stereo(sfx_dry, b(6.22), mk_whoosh(0.65, 220, 2600, 0.35), gain=0.58)
# 方案二核心：3.5s / 4.0s / 4.5s 三连阶梯升调附魔暴涨音效（风爆 III → X → 255！）
add_stereo(sfx_dry, b(7.0), mk_enchant_swell(0), gain=0.72, pan=0.12)
add_stereo(sfx_dry, b(8.0), mk_enchant_swell(1), gain=0.84, pan=0.18)
add_stereo(sfx_dry, b(9.0), mk_enchant_swell(2), gain=0.96, pan=0.0)
add_stereo(sfx_sub, b(9.0), mk_enter(), gain=0.65)
add_stereo(sfx_dry, b(9.75), mk_whoosh(1.08, 170, 3600, 0.88), gain=0.78)
add_stereo(sfx_sub, b(12.0), mk_mace_slam(1.42), gain=1.0)
add_stereo(sfx_dry, b(12.0), mk_crit_crack(), gain=0.78)
add_stereo(sfx_dry, b(12.50), mk_shrink_zip(), gain=0.52)
for i in range(28):
    t_pop = b(12.16 + i * 0.11)
    add_stereo(sfx_dry, t_pop, mk_block_pop(0.84 + (i % 7) * 0.08), gain=0.24, pan=rng.uniform(-0.75, 0.75))
# 悦灵精灵飞出时的星辉水晶琶音
for i in range(4):
    add_stereo(sfx_dry, b(12.7 + i * 0.32), mk_chime(FM_PENT[i + 4], 0.45), gain=0.22, pan=-0.35 + i * 0.25)
add_stereo(sfx_dry, b(14.3), mk_title_slash(1.02), gain=0.50)
add_stereo(sfx_dry, b(18.3), mk_whoosh(0.80, 240, 3400, 0.84), gain=0.68)

# S2 (20–44 拍，10.0–22.0s)：四连零延迟极速锻造 + 全部留存钩子精准拟音！
for idx, sb in enumerate([20.0, 26.0, 32.0, 38.0]):
    add_stereo(sfx_dry, b(sb), mk_title_slash(0.92 + idx * 0.14), gain=0.42)
# Seg 0：0.90..3.15 拍像素飞出磁吸成剑 + 3.85 拍悦灵点剑高光闪耀！
for i in range(7):
    add_stereo(sfx_dry, b(20.92 + i * 0.30), mk_chime(FM_PENT[i % 6], 0.32), gain=0.24, pan=-0.45 + i * 0.15)
    add_stereo(sfx_dry, b(20.98 + i * 0.30), mk_block_pop(1.15 + i * 0.05), gain=0.16, pan=-0.2 + i * 0.1)
add_stereo(sfx_dry, b(23.85), mk_chime(1046.50, 0.58), gain=0.52, pan=0.22)
add_stereo(sfx_dry, b(23.85), mk_chime(1396.91, 0.45), gain=0.34, pan=0.28)
# Seg 1：3×3 配方落格（0.35..1.55 拍）→ 螺旋旋涡吸入铁砧（2.05..3.80 拍）→ 29.8 拍经典铁砧爆锻重锤 + 传说属性卡提示音！
for i, lb in enumerate([0.35, 0.65, 0.95, 1.25, 1.55]):
    add_stereo(sfx_dry, b(26 + lb), mk_block_pop(1.05 + i * 0.08), gain=0.42, pan=-0.45 + i * 0.18)
add_stereo(sfx_dry, b(28.05), mk_whoosh(0.86, 260, 3200, 0.88), gain=0.58, pan=0.10)
add_stereo(sfx_dry, b(29.8), mk_anvil_clang(1.0), gain=0.88, pan=0.25)
add_stereo(sfx_sub, b(29.8), mk_mace_slam(0.82), gain=0.58)
add_stereo(sfx_dry, b(30.05), mk_chime(FM_PENT[6], 0.42), gain=0.30, pan=-0.35)
# Seg 2：泥土火柴盒登场 → 32.95 拍金色扫描炸碎升级 → 极速建龙裔工坊 → 36.18 拍全屋一键暖光亮灯！
add_stereo(sfx_dry, b(32.12), mk_block_pop(0.66), gain=0.45)
add_stereo(sfx_dry, b(32.92), mk_whoosh(0.36, 320, 3800, 0.62), gain=0.56)
add_stereo(sfx_dry, b(32.96), mk_block_pop(0.74), gain=0.46, pan=-0.3)
add_stereo(sfx_dry, b(33.02), mk_block_pop(0.88), gain=0.40, pan=0.3)
for i in range(26):
    add_stereo(sfx_dry, b(33.08 + i * 0.115), mk_block_pop(0.84 + (i % 8) * 0.06), gain=0.24, pan=rng.uniform(-0.7, 0.7))
add_stereo(sfx_dry, b(36.18), mk_chord([FM_PENT[0], FM_PENT[2], FM_PENT[3], FM_PENT[5]], 0.95), gain=0.50)
add_stereo(sfx_dry, b(36.18), mk_chime(FM_PENT[7], 0.55), gain=0.42)
# Seg 3：五连龙甲扣合 + 护甲条满甲泛音 + 43.28 拍青白剑气斜劈切进 S3！
for idx, hb in enumerate([39.0, 39.85, 40.70, 41.55, 42.40]):
    add_stereo(sfx_dry, b(hb), mk_armor_clink(idx), gain=0.72, pan=(-0.3 if idx % 2 == 0 else 0.3))
add_stereo(sfx_dry, b(41.55), mk_chime(FM_PENT[7], 0.55), gain=0.34, pan=0.45)
add_stereo(sfx_dry, b(42.40), mk_anvil_clang(1.25), gain=0.62)
add_stereo(sfx_dry, b(43.28), mk_sword_slash(), gain=0.78)
add_stereo(sfx_dry, b(43.34), mk_whoosh(0.45, 260, 3400, 0.78), gain=0.56)

# S3 (44–56 拍，22.0–28.0s)：三座信标依次点燃冲天 + 两座悬索桥前方动态落木搭通！
add_stereo(sfx_dry, b(44.1), mk_title_slash(1.05), gain=0.44)
for idx, rb in enumerate([44.45, 47.85, 51.15]):
    add_stereo(sfx_dry, b(rb), mk_whoosh(0.58, 200 + idx * 80, 2800 + idx * 350, 0.42), gain=0.54, pan=(idx - 1) * 0.38)
    add_stereo(sfx_sub, b(rb), mk_enter(), gain=0.56, pan=(idx - 1) * 0.38)
    add_stereo(sfx_dry, b(rb + 0.08), mk_chime(FM_PENT[idx + 3], 0.72), gain=0.42, pan=(idx - 1) * 0.38)
for i in range(12):
    add_stereo(sfx_dry, b(45.25 + i * 0.20), mk_block_pop(0.90 + (i % 5) * 0.07), gain=0.19, pan=-0.25 + i * 0.05)
for i in range(12):
    add_stereo(sfx_dry, b(48.65 + i * 0.20), mk_block_pop(0.96 + (i % 5) * 0.07), gain=0.19, pan=-0.10 + i * 0.05)
add_stereo(sfx_dry, b(53.4), mk_title_slash(1.18), gain=0.46)
add_stereo(sfx_dry, b(53.5), mk_chord([FM_PENT[0], FM_PENT[2], FM_PENT[3], FM_PENT[5]], 1.0), gain=0.48)

# S4 (56–72 拍，28.0–36.0s)：红牌警示 → 剑气劈碎 → 末影龙咆哮 → 三步实时勾选 → 68.0 拍对撞+Boss暴击扣血 + 68.6 拍 PASS！
add_stereo(sfx_dry, b(56.0), mk_title_slash(0.78), gain=0.52)
add_stereo(sfx_dry, b(57.42), mk_sword_slash(), gain=0.72)
add_stereo(sfx_dry, b(57.5), mk_glass_shatter(), gain=0.90)
add_stereo(sfx_dry, b(57.7), mk_chime(FM_PENT[5], 0.48), gain=0.36)
add_stereo(sfx_dry, b(60.2), mk_dragon_roar(1.92), gain=0.90, pan=-0.18)
for idx, cb in enumerate([61.0, 64.0, 67.0]):
    add_stereo(sfx_dry, b(cb), mk_chime(FM_PENT[idx + 3], 0.48), gain=0.42, pan=0.45)
add_stereo(sfx_dry, b(62.5), mk_whoosh(0.55, 110, 900, 0.5), gain=0.58, pan=0.25)
add_stereo(sfx_dry, b(64.7), mk_whoosh(0.52, 120, 1050, 0.5), gain=0.60, pan=-0.2)
add_stereo(sfx_dry, b(66.7), mk_whoosh(0.48, 130, 1150, 0.5), gain=0.54, pan=0.15)
add_stereo(sfx_dry, b(67.85), mk_sword_slash(), gain=0.76)
add_stereo(sfx_sub, b(68.0), mk_mace_slam(1.36), gain=0.98)
add_stereo(sfx_dry, b(68.0), mk_anvil_clang(1.35), gain=0.72)
add_stereo(sfx_dry, b(68.0), mk_crit_crack(), gain=0.64)
add_stereo(sfx_dry, b(68.6), mk_title_slash(1.22), gain=0.54)
add_stereo(sfx_dry, b(68.7), mk_chord([FM_PENT[0], FM_PENT[3], FM_PENT[5], FM_PENT[7]], 1.45), gain=0.58)

# S5 (72–88 拍，36.0–44.0s)：星夜附魔圣殿书架点亮 + 4 座旗舰符文灯塔 + 80.0 拍重锤一击定版 + 83.6 拍终端安装命令！
add_stereo(sfx_dry, b(72.1), mk_title_slash(1.08), gain=0.46)
for idx, hb in enumerate([73.6, 74.5, 75.4, 76.3]):
    add_stereo(sfx_dry, b(hb), mk_chime(FM_PENT[idx + 3], 0.54), gain=0.42, pan=(-0.52 if idx % 2 == 0 else 0.52))
add_stereo(sfx_dry, b(78.8), mk_whoosh(0.64, 220, 3400, 0.85), gain=0.68)
add_stereo(sfx_sub, b(80.0), mk_mace_slam(1.32), gain=0.98)
add_stereo(sfx_dry, b(80.0), mk_anvil_clang(1.0), gain=0.76)
add_stereo(sfx_dry, b(80.1), mk_chord([FM_PENT[0], FM_PENT[2], FM_PENT[3], FM_PENT[5]], 1.9), gain=0.54)
add_stereo(sfx_dry, b(83.6), mk_thock_key(1.12), gain=0.38)
add_stereo(sfx_dry, b(85.0), mk_chime(FM_PENT[5], 0.85), gain=0.36)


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
sfx_shaped = np.stack([fft_bp(sfx_dry[:, 0], 75, 8400), fft_bp(sfx_dry[:, 1], 75, 8400)], axis=1)
sfx_bus = sfx_shaped * 0.92 + sfx_wet * 0.36 + sfx_sub * 0.90

sfx_env_raw = np.max(np.abs(sfx_bus), axis=1)
win = int(0.08 * SR)
kern = np.exp(-np.arange(win) / (0.025 * SR))
kern /= kern.sum()
sfx_env = np.convolve(sfx_env_raw, kern, mode='same')
duck = 1.0 - 0.30 * np.clip(sfx_env * 1.6, 0.0, 1.0)

mix = bgm * duck[:, None] * 0.78 + sfx_bus * 0.76
mix = np.tanh(mix * 1.02)
pk = np.max(np.abs(mix))
if pk > 0:
    mix = mix / pk * 0.92

raw_path = os.path.join(OUT, 'audio_v16_torque_raw.wav')
final_wav = os.path.join(OUT, 'audio_v16_torque.wav')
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
bar0_rms = float(np.sqrt(np.mean(fin[:2 * SR] ** 2)))
print(f'v16 Torque Cinema Audio -> {final_wav}  dur={len(fin)/SR:.3f}s  bar0={20*math.log10(max(bar0_rms,1e-9)):.1f} dBFS  rms={20*math.log10(max(rms,1e-9)):.1f} dBFS  peak={peak_db:.2f} dBFS')
