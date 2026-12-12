# -*- coding: utf-8 -*-
"""ModCrafting 概念宣传片配乐：纯 numpy 合成，128 BPM，60.000 s。
节拍时间表直接从 src/timeline.js 读（Node 导出 JSON），所以和画面是同一份时间表。

用法：python scripts/audio.py            → out/audio.wav
"""
import json
import math
import os
import subprocess
import sys
import wave

import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'out')
SR = 48000
BPM = 128.0
BP = 60.0 / BPM
DUR = 128 * BP
N = int(round(DUR * SR))
rng = np.random.default_rng(20261212)


def load_timeline():
    js = r"""
import('./src/timeline.js').then(m => console.log(JSON.stringify({ B: Array.from({length: 129}, (_, i) => i * m.BP), EV: m.EV, SECTIONS: m.SECTIONS })));
"""
    r = subprocess.run(['node', '--input-type=module', '-e', js], cwd=ROOT, capture_output=True, text=True, encoding='utf-8')
    if r.returncode != 0:
        sys.exit('timeline.js 读取失败：' + r.stderr)
    return json.loads(r.stdout)


TL = load_timeline()
EV = TL['EV']
BT = np.array(TL['B'])  # 拍 → 秒


def b(beat):
    return float(beat * BP)


# ───────────────────────── 基础 DSP ─────────────────────────
def env_ad(n, a=0.002, d=0.2, curve=4.0):
    """起音-指数衰减包络"""
    t = np.arange(n) / SR
    e = np.exp(-t * curve / max(d, 1e-4))
    na = max(1, int(a * SR))
    e[:na] *= np.linspace(0, 1, na)
    return e


def onepole_lp(x, fc):
    """一阶低通（向量化近似：直接用 FFT 实现理想低通 + 平滑过渡）"""
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    H = 1 / np.sqrt(1 + (f / fc) ** 4)
    return np.fft.irfft(X * H, len(x))


def bandpass(x, lo, hi):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    H = 1 / np.sqrt(1 + (f / lo) ** 4) * 1 / np.sqrt(1 + (f / hi) ** 4)
    return np.fft.irfft(X * H, len(x))


def place(buf, sig, t, gain=1.0, pan=0.0):
    """把单声道 sig 以等功率声像放进立体声 buf 的 t 秒处"""
    i = int(round(t * SR))
    if i >= buf.shape[0] or i + len(sig) <= 0:
        return
    s0 = max(0, -i)
    i = max(0, i)
    n = min(len(sig) - s0, buf.shape[0] - i)
    if n <= 0:
        return
    l = math.cos((pan + 1) * math.pi / 4) * gain
    r = math.sin((pan + 1) * math.pi / 4) * gain
    buf[i:i + n, 0] += sig[s0:s0 + n] * l
    buf[i:i + n, 1] += sig[s0:s0 + n] * r


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


# ───────────────────────── 鼓 ─────────────────────────
def kick(punch=1.0, long=0.32):
    n = int(long * SR)
    t = np.arange(n) / SR
    f = 46 + 150 * np.exp(-t * 38) + 60 * np.exp(-t * 180) * punch
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * np.exp(-t * 9)
    click = onepole_lp(rng.standard_normal(n), 6000) * np.exp(-t * 220) * 0.5 * punch
    return np.tanh((body + click) * 1.6) * 0.9


def snare(tone=190, bright=1.0):
    n = int(0.26 * SR)
    t = np.arange(n) / SR
    body = np.sin(2 * np.pi * (tone + 60 * np.exp(-t * 60)) * t) * np.exp(-t * 26) * 0.55
    nz = bandpass(rng.standard_normal(n), 1400, 9000) * np.exp(-t * 21) * 0.8 * bright
    return np.tanh((body + nz) * 1.4) * 0.75


def clap():
    n = int(0.24 * SR)
    t = np.arange(n) / SR
    e = np.zeros(n)
    for d in (0.0, 0.011, 0.023):
        k = int(d * SR)
        e[k:] += np.exp(-(t[:n - k]) * 90)
    e += np.exp(-t * 24) * 0.7
    return bandpass(rng.standard_normal(n), 900, 7000) * e * 0.5


def hat(open_=False, vel=1.0):
    dur = 0.22 if open_ else 0.05
    n = int(dur * SR)
    t = np.arange(n) / SR
    nz = bandpass(rng.standard_normal(n), 7000, 15000)
    return nz * np.exp(-t * (16 if open_ else 85)) * 0.32 * vel


def tom(freq, dur=0.3):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = freq * (1 + 0.6 * np.exp(-t * 30))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 12) * 0.8


def impact(size=1.0):
    """铁砧 / 锤击：金属泛音 + 低频冲击 + 噪声尾"""
    n = int(1.3 * SR)
    t = np.arange(n) / SR
    low = np.sin(2 * np.pi * np.cumsum(38 + 90 * np.exp(-t * 26)) / SR) * np.exp(-t * 5.5) * 1.0
    metal = np.zeros(n)
    for f0, a, d in ((523, 0.5, 9), (1244, 0.32, 12), (1873, 0.22, 15), (2793, 0.16, 19), (4153, 0.1, 24), (5587, 0.06, 30)):
        metal += a * np.sin(2 * np.pi * f0 * (1 + 0.002 * rng.standard_normal()) * t + rng.uniform(0, 6.28)) * np.exp(-t * d)
    nz = bandpass(rng.standard_normal(n), 300, 6000) * np.exp(-t * 9) * 0.35
    return np.tanh((low * 1.2 + metal * 0.55 + nz) * size) * 0.85


def riser(dur, f0=180, f1=5200, power=2.2):
    n = int(dur * SR)
    t = np.arange(n) / SR
    k = (t / dur) ** power
    nz = rng.standard_normal(n)
    # 扫频带通：分段滤波再叠加
    out = np.zeros(n)
    seg = 2048
    win = np.hanning(seg * 2)
    for i in range(0, n - seg * 2, seg):
        j = i + seg
        fc = f0 * (f1 / f0) ** (j / n)
        chunk = bandpass(nz[i:i + seg * 2], fc * 0.7, fc * 1.4)
        out[i:i + seg * 2] += chunk * win
    return out * k * 0.6


def whoosh(dur=0.5, lo=300, hi=5000, up=True):
    n = int(dur * SR)
    t = np.arange(n) / SR
    nz = bandpass(rng.standard_normal(n), lo, hi)
    e = np.sin(np.pi * (t / dur)) ** 2 if up else (1 - t / dur) ** 1.5
    return nz * e * 0.5


def sub_drop(dur=1.2, f0=110, f1=30):
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = f0 * (f1 / f0) ** (t / dur)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.4) * 0.9


# ───────────────────────── 合成器 ─────────────────────────
def saw(freq, n, detune=0.0, phase=0.0):
    t = np.arange(n) / SR
    ph = (freq * (1 + detune) * t + phase) % 1.0
    return 2 * ph - 1


def supersaw(freq, dur, voices=7, spread=0.012):
    n = int(dur * SR)
    out = np.zeros(n)
    for i in range(voices):
        d = (i / (voices - 1) - 0.5) * 2 * spread
        out += saw(freq, n, d, rng.uniform(0, 1))
    return out / voices


def pluck(freq, dur=0.32, bright=3200):
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = saw(freq, n, 0.004) * 0.6 + np.sin(2 * np.pi * freq * t) * 0.6 + saw(freq, n, -0.005, 0.3) * 0.4
    cut = onepole_lp(s, bright)
    return cut * env_ad(n, 0.003, dur * 0.6, 5.0) * 0.5


def pad_chord(notes, dur, fc=1400):
    n = int(dur * SR)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for m in notes:
        f = midi(m)
        out += supersaw(f, dur, 5, 0.008) * 0.5 + np.sin(2 * np.pi * f * 0.5 * t) * 0.25
    out = onepole_lp(out, fc)
    a = min(0.5, dur * 0.25)
    e = np.minimum(1, t / a) * np.minimum(1, (dur - t) / (a * 1.5))
    return out * e / max(1, len(notes)) * 0.9


def bass(freq, dur, drive=2.2, fc=420):
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = saw(freq, n) * 0.7 + np.sin(2 * np.pi * freq * t) * 0.9 + np.sign(np.sin(2 * np.pi * freq * 0.5 * t)) * 0.25
    s = onepole_lp(s, fc)
    s = np.tanh(s * drive)
    e = env_ad(n, 0.004, dur, 3.0)
    rel = int(0.02 * SR)
    e[-rel:] *= np.linspace(1, 0, rel)
    return s * e * 0.6


# ───────────────────────── 调式与和声 ─────────────────────────
# F 小调：F G Ab Bb C Db Eb
SCALE = [0, 2, 3, 5, 7, 8, 10]
ROOT_F = 41  # F2


def deg(d, octave=0):
    return ROOT_F + SCALE[d % 7] + 12 * (d // 7) + 12 * octave


# 4 小节一个和弦循环：Fm – Db – Ab – Eb（i – VI – III – VII）
CH = [(0, 0, 2, 4), (5, 5, 7, 9), (2, 2, 4, 6), (6, 6, 8, 10)]


def chord_for_bar(bar):
    return CH[bar % 4]


# ───────────────────────── 编曲 ─────────────────────────
drums = np.zeros((N, 2))
perc = np.zeros((N, 2))
bassb = np.zeros((N, 2))
music = np.zeros((N, 2))
fx = np.zeros((N, 2))

K, S, C, H, HO = kick(), snare(), clap(), hat(), hat(True)
IMP = impact(1.0)
IMP_BIG = impact(1.5)


def four_floor(bar, vel=1.0, off=0.0, fill=False, claps=True):
    for q in range(4):
        t = b(bar * 4 + q) + off
        place(drums, K, t, 0.95 * vel)
        if claps and q in (1, 3):
            place(drums, S, t, 0.6 * vel, 0.05)
            place(drums, C, t, 0.5 * vel, -0.1)
        for s in range(4):  # 16 分音符踩镲
            tt = t + s * BP / 4
            v = 0.9 if s == 2 else 0.45 if s == 0 else 0.3
            place(drums, H if not (s == 2 and q == 3) else HO, tt, v * vel, 0.25 if s % 2 else -0.2)
    if fill:
        for s in (13, 14, 15):
            place(drums, snare(200 + 30 * (s - 13), 0.8), b(bar * 4) + s * BP / 4, 0.35 + 0.1 * (s - 13), -0.2 + 0.1 * (s - 13))


def bassline(bar, pattern, octave=0, fc=420, drive=2.2, vel=1.0):
    """pattern: [(拍位, 时值拍, 音级)]"""
    for pos, ln, d in pattern:
        place(bassb, bass(midi(deg(d, octave)), ln * BP, drive, fc), b(bar * 4 + pos), 0.8 * vel)


# ── S0 PROMPT（0–8 拍）：只有打字声、低音脉冲，3.5 拍发送，4.5–6.5 规划音，7 汇聚，7.5 吸气 ──
for i, tb in enumerate(EV['type']):
    f = 1800 + 500 * rng.random()
    n = int(0.03 * SR)
    tick = bandpass(rng.standard_normal(n), 1800, 9000) * np.exp(-np.arange(n) / SR * 180)
    place(perc, tick, b(tb), 0.5, -0.4 + 0.8 * rng.random())
    place(music, pluck(midi(deg(0, 2) + [0, 3, 7, 10, 12, 15, 19, 22, 24, 27, 31, 34][i % 12]), 0.2, 2600), b(tb), 0.28, 0.3 * math.sin(i))
place(perc, K, b(0), 0.6)
for q in range(0, 8):
    place(bassb, bass(midi(deg(0, -1)), 0.4, 1.4, 180), b(q), 0.45)
place(fx, whoosh(0.5, 400, 8000, True), b(EV['send']) - 0.25, 0.6)
place(fx, IMP, b(EV['send']), 0.5)
place(drums, K, b(EV['send']), 0.9)
for i, tb in enumerate(EV['chips']):
    place(music, pluck(midi(deg(0, 2) + [0, 3, 7, 10, 15][i]), 0.4, 4200), b(tb), 0.5, -0.5 + 0.25 * i)
    place(perc, hat(False, 0.8), b(tb), 0.5)
place(fx, riser(b(1.0), 200, 7000, 2.5), b(EV['gather']), 0.75)
place(fx, riser(b(0.5), 600, 9000, 2.0), b(EV['implode']), 0.6)
# 屏息：最后半拍全部静音（靠后面的声像收束）

# ── S1 STRIKE（8–16 拍）：四锤 + 第五锤炸开 ──
for i, tb in enumerate(EV['strikes1']):
    place(fx, IMP, b(tb), 0.85 + 0.05 * i)
    place(drums, K, b(tb), 1.0)
    place(fx, whoosh(0.28, 300, 4000, False), b(tb) - 0.26, 0.4, 0.3)
    place(bassb, bass(midi(deg(0, -1)), 0.7, 2.0, 300), b(tb), 0.7)
    place(music, pluck(midi(deg(0, 1) + [0, 7, 12, 19][i]), 0.5, 3000), b(tb), 0.5, 0.2 * (-1) ** i)
place(fx, riser(b(0.9), 150, 6000, 2.6), b(EV['burst']) - b(0.9), 0.9)
place(fx, IMP_BIG, b(EV['burst']), 1.0)
place(drums, K, b(EV['burst']), 1.0)
place(fx, sub_drop(1.6, 120, 28), b(EV['burst']), 0.9)
place(fx, whoosh(1.2, 200, 7000, False), b(EV['burst']) + 0.05, 0.5)
# 炸开后：琶音升起，和弦垫底
for q in range(8):
    t = b(13 + q * 0.5)
    place(music, pluck(midi(deg(0, 1) + [0, 3, 7, 10, 12, 15, 19, 22][q % 8]), 0.45, 5200), t, 0.42, 0.5 * math.sin(q * 1.3))
place(music, pad_chord([deg(0, 1), deg(2, 1), deg(4, 1), deg(0, 2)], b(4), 2200), b(12), 0.5)

# ── S2 FEATURES（16–32 拍）：完整律动 + 主旋律 ──
for bar in range(4, 8):
    four_floor(bar, 1.0, fill=(bar == 7))
    ch = chord_for_bar(bar)
    bassline(bar, [(0, 0.5, ch[0]), (0.75, 0.25, ch[0]), (1.5, 0.5, ch[0]), (2, 0.5, ch[0]), (2.75, 0.25, ch[2]), (3.5, 0.5, ch[0])], -1, 520, 2.4)
    place(music, pad_chord([deg(c, 1) for c in ch], b(4), 2600), b(bar * 4), 0.42)
    for q in range(8):
        d = ch[[0, 1, 2, 3, 2, 1, 2, 3][q]]
        place(music, pluck(midi(deg(d, 2)), 0.3, 4600), b(bar * 4 + q * 0.5), 0.36, 0.6 * math.sin(q * 0.9 + bar))
# 每小节第 2 拍的能力提示音
for i, tb in enumerate(EV['feature']):
    place(fx, whoosh(0.3, 600, 9000, True), b(tb) - 0.28, 0.35)
    place(perc, IMP, b(tb), 0.32)
# 第 2 小节：配方合成（22 拍）
place(fx, IMP, b(22), 0.5)
place(music, pluck(midi(deg(4, 2)), 0.8, 6000), b(22), 0.5)
# 第 4 小节：测试通过（31.4 拍）
place(fx, IMP, b(31.4), 0.45)
place(music, pad_chord([deg(0, 2), deg(2, 2), deg(4, 2), deg(7, 2)], b(1.0), 5000), b(31.4), 0.5)

# ── S3 TOOLS（32–48 拍）：32–40 每拍一个门（军鼓推着走），40 砸下，40–48 数字段 ──
for q in range(8):
    t = b(32 + q)
    place(drums, K, t, 0.95)
    place(drums, S, t + BP / 2, 0.45, 0.1)
    place(drums, H, t + BP / 4, 0.5, -0.3)
    place(drums, H, t + BP * 3 / 4, 0.35, 0.3)
    place(perc, IMP, t, 0.36 + 0.03 * q, 0.5 * (-1) ** q)
    place(bassb, bass(midi(deg(0, -1)), 0.35, 2.4, 500), t, 0.75)
    place(music, pluck(midi(deg(0, 1) + [0, 3, 7, 10, 12, 15, 19, 24][q]), 0.35, 5000), t, 0.42, 0.5 * (-1) ** q)
    place(music, pluck(midi(deg(0, 1) + [0, 3, 7, 10, 12, 15, 19, 24][q]), 0.35, 5000), t + BP / 2, 0.26, -0.5 * (-1) ** q)
place(fx, riser(b(2.0), 200, 8000, 2.4), b(38), 0.7)
place(fx, IMP_BIG, b(EV['matrixSlam']), 0.95)
place(drums, K, b(EV['matrixSlam']), 1.0)
place(fx, sub_drop(1.2, 110, 32), b(EV['matrixSlam']), 0.8)
for bar in range(10, 12):
    four_floor(bar, 0.95, fill=(bar == 11))
    ch = chord_for_bar(bar - 2)
    bassline(bar, [(0, 0.5, ch[0]), (0.75, 0.25, ch[0]), (1.5, 0.5, ch[0]), (2, 0.5, ch[0]), (2.75, 0.25, ch[2]), (3.5, 0.5, ch[0])], -1, 560, 2.5)
    place(music, pad_chord([deg(c, 1) for c in ch], b(4), 3000), b(bar * 4), 0.42)
    for q in range(16):
        d = ch[[0, 1, 2, 3, 2, 1, 2, 3][q % 8]]
        place(music, pluck(midi(deg(d, 2) + (12 if q % 8 >= 4 else 0)), 0.22, 5200), b(bar * 4 + q * 0.25), 0.22, 0.7 * math.sin(q * 0.7))
place(fx, IMP, b(44), 0.5)

# ── S4 WARP（48–64 拍）：48–58 每拍一个版本门；58–60 加速；60–63.5 曲速；63.5 断电 ──
for q in range(10):
    t = b(48 + q)
    place(drums, K, t, 1.0)
    place(drums, S, t + BP / 2, 0.5, 0.1)
    place(drums, H, t + BP / 4, 0.5, -0.3)
    place(drums, H, t + BP * 3 / 4, 0.35, 0.3)
    place(perc, IMP, t, 0.4, 0.5 * (-1) ** q)
    place(bassb, bass(midi(deg(0, -1) + (12 if q >= 8 else 0)), 0.35, 2.4, 520), t, 0.75)
    place(music, pluck(midi(deg(0, 1) + [0, 3, 7, 10, 12, 15, 19, 24, 27, 31][q]), 0.35, 5200), t, 0.42, 0.5 * (-1) ** q)
place(fx, riser(b(6.0), 120, 9000, 1.8), b(58), 0.9)
for q in range(2, 8):  # 60–63.5：军鼓滚奏加密
    for s in range(4):
        place(drums, snare(190 + 12 * q, 0.9), b(60 + q) + s * BP / 4, 0.3 + 0.06 * (q - 2) + 0.05 * s, -0.3 + 0.2 * s)
for q in range(4):
    place(drums, K, b(60 + q), 1.0)
place(fx, riser(b(3.5), 400, 12000, 3.0), b(60), 0.8)
place(fx, sub_drop(0.9, 90, 26), b(EV['warpCut']), 0.8)
# 断电：63.5–64 留白

# ── S5 TRUTH（64–80 拍）：半速重击，四锤，每小节一个 ──
for i, tb in enumerate(EV['truth']):
    place(fx, riser(b(0.9), 150, 5000, 2.6), b(tb) - b(0.9), 0.7)
    place(fx, IMP_BIG, b(tb), 0.95)
    place(drums, K, b(tb), 1.0)
    place(fx, sub_drop(1.4, 100, 28), b(tb), 0.8)
    ch = chord_for_bar(i)
    place(music, pad_chord([deg(c, 1) for c in ch] + [deg(ch[0], 2)], b(4), 1800 + 500 * i), b(tb), 0.5)
    place(bassb, bass(midi(deg(ch[0], -1)), b(3.2), 2.0, 260), b(tb), 0.7)
    for q in (2, 2.5, 3, 3.5):  # 印章
        place(drums, tom(160 - 12 * q, 0.2), b(tb + q), 0.3, 0.4)
    place(perc, clap(), b(tb + 1.5), 0.8)  # 盖章
    place(fx, IMP, b(tb + 1.5), 0.4)
    for q in range(8):
        place(music, pluck(midi(deg(ch[[0, 2, 1, 3][q % 4]], 1)), 0.3, 3000), b(tb + 2 + q * 0.25), 0.26, 0.6 * math.sin(q))

# ── S6 WORLD（80–96 拍）：80–88 每拍快切；88–96 四个数字，每两拍一击 ──
for q in range(8):
    t = b(80 + q)
    place(drums, K, t, 1.0)
    place(drums, S, t + BP / 2, 0.5, 0.1)
    place(drums, H, t + BP / 4, 0.5, -0.3)
    place(drums, H, t + BP * 3 / 4, 0.35, 0.3)
    place(perc, IMP, t, 0.4, 0.5 * (-1) ** q)
    place(bassb, bass(midi(deg(chord_for_bar(20 + q // 2)[0], -1)), 0.35, 2.4, 520), t, 0.75)
    place(music, pluck(midi(deg(chord_for_bar(20 + q // 2)[[0, 2, 1, 3][q % 4]], 2)), 0.35, 5200), t, 0.45, 0.5 * (-1) ** q)
place(fx, riser(b(2.0), 200, 9000, 2.4), b(86), 0.7)
for bar in range(22, 24):
    four_floor(bar, 1.0, fill=(bar == 23))
    ch = chord_for_bar(bar - 2)
    bassline(bar, [(0, 0.5, ch[0]), (0.75, 0.25, ch[0]), (1.5, 0.5, ch[0]), (2, 0.5, ch[0]), (2.75, 0.25, ch[2]), (3.5, 0.5, ch[0])], -1, 560, 2.5)
    place(music, pad_chord([deg(c, 1) for c in ch], b(4), 3200), b(bar * 4), 0.42)
    for q in range(16):
        d = ch[[0, 1, 2, 3, 2, 1, 2, 3][q % 8]]
        place(music, pluck(midi(deg(d, 2)), 0.22, 5400), b(bar * 4 + q * 0.25), 0.24, 0.7 * math.sin(q * 0.7))
for i, tb in enumerate(EV['stats']):
    place(fx, IMP, b(tb), 0.7)
    place(perc, clap(), b(tb), 0.6)

# ── S7 HOSTS（96–112 拍）：96–104 宿主飞入（16 分音符），104–108 敲命令，108 回车，110 完成，111 吸入 ──
for bar in range(24, 26):
    four_floor(bar, 0.95)
    ch = chord_for_bar(bar)
    bassline(bar, [(0, 0.5, ch[0]), (0.75, 0.25, ch[0]), (1.5, 0.5, ch[0]), (2, 0.5, ch[0]), (2.75, 0.25, ch[2]), (3.5, 0.5, ch[0])], -1, 520, 2.4)
    place(music, pad_chord([deg(c, 1) for c in ch], b(4), 2600), b(bar * 4), 0.4)
for i, tb in enumerate(EV['hostChips']):
    place(music, pluck(midi(deg(0, 2) + [0, 3, 7, 10, 12, 15, 19, 22, 24, 27, 31, 34, 36, 39, 43, 46][i % 16]), 0.2, 5000), b(tb), 0.3, -0.7 + 1.4 * (i % 6) / 5)
    place(perc, hat(False, 0.7), b(tb), 0.4, 0.5 * (-1) ** i)
place(fx, riser(b(2.0), 200, 8000, 2.4), b(102), 0.55)
# 104–108：鼓停，只剩打字声和低音脉冲
for q in range(4):
    place(bassb, bass(midi(deg(0, -1)), 0.4, 1.6, 240), b(104 + q), 0.6)
    place(drums, K, b(104 + q), 0.5)
    for s in (0.5, 1.5, 2.5, 3.5):
        place(drums, H, b(104 + q + s), 0.3, 0.3)
CMD = EV['cmdType']
nchar = 58
for i in range(nchar):
    tt = b(CMD[0] + (CMD[1] - CMD[0]) * i / nchar)
    n = int(0.025 * SR)
    tick = bandpass(rng.standard_normal(n), 2200, 10000) * np.exp(-np.arange(n) / SR * 200)
    place(perc, tick, tt, 0.42, -0.3 + 0.6 * rng.random())
place(fx, whoosh(0.4, 500, 9000, True), b(EV['cmdEnter']) - 0.2, 0.5)
place(fx, IMP_BIG, b(EV['cmdEnter']), 0.9)
place(drums, K, b(EV['cmdEnter']), 1.0)
place(fx, sub_drop(1.0, 110, 34), b(EV['cmdEnter']), 0.7)
place(music, pad_chord([deg(0, 2), deg(2, 2), deg(4, 2), deg(0, 3)], b(3.0), 3600), b(EV['cmdEnter']), 0.5)
place(fx, IMP, b(EV['cmdDone']), 0.5)
place(perc, clap(), b(EV['cmdDone']), 0.6)
place(fx, riser(b(1.0), 200, 9000, 2.4), b(EV['hostImplode']), 0.8)

# ── S8 FINALE（112–128 拍）：112 炸开，112.5–118 字标，118 口号，120 最后一锤，126 收束 ──
place(fx, IMP_BIG, b(EV['finaleHit']), 1.0)
place(drums, K, b(EV['finaleHit']), 1.0)
place(fx, sub_drop(1.8, 120, 26), b(EV['finaleHit']), 0.9)
for bar in range(28, 30):
    four_floor(bar, 1.0, fill=(bar == 29))
    ch = chord_for_bar(bar)
    bassline(bar, [(0, 0.5, ch[0]), (0.75, 0.25, ch[0]), (1.5, 0.5, ch[0]), (2, 0.5, ch[0]), (2.75, 0.25, ch[2]), (3.5, 0.5, ch[0])], -1, 560, 2.5)
    place(music, pad_chord([deg(c, 1) for c in ch] + [deg(ch[0], 2)], b(4), 3400), b(bar * 4), 0.48)
    for q in range(16):
        d = ch[[0, 1, 2, 3, 2, 1, 2, 3][q % 8]]
        place(music, pluck(midi(deg(d, 2) + (12 if q % 8 >= 4 else 0)), 0.22, 5600), b(bar * 4 + q * 0.25), 0.26, 0.7 * math.sin(q * 0.7))
for i, tb in enumerate(EV['wordmark']):
    place(music, pluck(midi(deg(0, 2) + [0, 7, 12, 15, 19, 24, 27, 31, 36, 39, 43][i]), 0.35, 6000), b(tb), 0.4, -0.8 + 1.6 * i / 10)
place(fx, IMP, b(EV['tagline']), 0.5)
place(music, pad_chord([deg(0, 2), deg(2, 2), deg(4, 2), deg(0, 3)], b(2), 5000), b(EV['tagline']), 0.45)
place(fx, riser(b(1.0), 150, 8000, 2.6), b(EV['logoHit']) - b(1.0), 0.9)
place(fx, IMP_BIG, b(EV['logoHit']), 1.0)
place(drums, K, b(EV['logoHit']), 1.0)
place(fx, sub_drop(2.4, 110, 24), b(EV['logoHit']), 1.0)
place(fx, whoosh(1.4, 200, 8000, False), b(EV['logoHit']) + 0.05, 0.45)
# 120–126：主和弦长音 + 稀疏琶音，126–128 淡出
place(music, pad_chord([deg(0, 1), deg(2, 1), deg(4, 1), deg(0, 2), deg(4, 2)], b(8), 3800), b(120), 0.6)
place(bassb, bass(midi(deg(0, -1)), b(7.6), 1.8, 300), b(120), 0.6)
for q in range(12):
    place(music, pluck(midi(deg(0, 2) + [0, 7, 12, 15, 19, 24, 27, 31, 36, 39, 43, 48][q]), 0.6, 6000), b(120.5 + q * 0.5), 0.34 * (1 - q / 16), 0.7 * math.sin(q * 1.1))
for q in range(4):
    place(drums, K, b(120 + q), 0.9)
    place(drums, K, b(124 + q), 0.6)
place(perc, clap(), b(121), 0.5)
place(perc, clap(), b(123), 0.5)
place(fx, IMP, b(124), 0.4)

# ───────────────────────── 混音 ─────────────────────────
def duck(buf, depth=0.35, rel=0.18):
    """侧链：每个底鼓压一下"""
    e = np.ones(buf.shape[0])
    k = int(0.012 * SR)
    hold = int(0.06 * SR)
    r = int(rel * SR)
    shape = np.concatenate([np.linspace(1, depth, k), np.full(hold, depth), np.linspace(depth, 1, r)])
    for i in np.nonzero(np.abs(drums[:, 0]) > 0.5)[0]:
        pass
    return buf


# 用底鼓包络做真正的侧链
kick_env = np.zeros(N)
for bar in range(4, 12):
    for q in range(4):
        i = int(b(bar * 4 + q) * SR)
        if i < N:
            kick_env[i] = 1.0
for q in list(range(32, 40)) + list(range(48, 58)) + list(range(80, 88)) + list(range(60, 64)) + list(range(120, 124)):
    kick_env[int(b(q) * SR)] = 1.0
k = int(0.18 * SR)
shape = np.exp(-np.arange(k) / SR * 16)
sc = np.convolve(kick_env, shape)[:N]
sc = 1 - 0.42 * np.clip(sc, 0, 1)
for ch in (0, 1):
    music[:, ch] *= sc
    bassb[:, ch] *= 0.55 + 0.45 * sc

mix = drums * 0.95 + perc * 0.8 + bassb * 0.85 + music * 0.9 + fx * 0.8

# 简单混响（多条衰减噪声脉冲响应），只给音乐和打击乐
ir_n = int(1.4 * SR)
t = np.arange(ir_n) / SR
ir = np.stack([rng.standard_normal(ir_n), rng.standard_normal(ir_n)], 1) * np.exp(-t * 4.2)[:, None]
ir = np.stack([bandpass(ir[:, 0], 250, 7000), bandpass(ir[:, 1], 250, 7000)], 1) * 0.012
wet = np.zeros_like(mix)
for ch in (0, 1):
    wet[:, ch] = np.fft.irfft(np.fft.rfft(music[:, ch] + perc[:, ch] * 0.6 + fx[:, ch] * 0.5, N) * np.fft.rfft(ir[:, ch], N), N)
mix = mix + wet

# 段落音量自动化：开头安静，结尾淡出；屏息与断电处留白
gain = np.ones(N)
tt = np.arange(N) / SR
gain *= np.clip(tt / 0.05, 0, 1)
for a, bb in ((b(EV['implode']) + 0.02, b(8) - 0.02), (b(EV['warpCut']) + 0.02, b(64) - 0.02), (b(EV['hostImplode']) + 0.02, b(112) - 0.02)):
    i0, i1 = int(a * SR), int(bb * SR)
    f = int(0.012 * SR)
    gain[i0:i1] = 0.0
    gain[i0 - f:i0] *= np.linspace(1, 0, f)
    gain[i1:i1 + f] *= np.linspace(0, 1, f)
fade0 = b(126)
gain *= np.where(tt > fade0, np.clip(1 - (tt - fade0) / (DUR - fade0 - 0.02), 0, 1) ** 1.6, 1.0)
mix *= gain[:, None]

# 软限幅 + 归一化到 -1 dBFS
mix = np.tanh(mix * 1.15)
peak = np.max(np.abs(mix))
mix = mix / peak * 10 ** (-1.0 / 20)

os.makedirs(OUT, exist_ok=True)
path = os.path.join(OUT, 'audio.wav')
with wave.open(path, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype('<i2').tobytes())
# 分轨（校验用）：底鼓 / 军鼓单独导出，方便核对落点
os.makedirs(os.path.join(OUT, 'stems'), exist_ok=True)
for name, stem in (('drums', drums), ('bass', bassb), ('music', music), ('fx', fx)):
    pk = np.max(np.abs(stem)) or 1.0
    with wave.open(os.path.join(OUT, 'stems', name + '.wav'), 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((stem / pk * 0.9 * 32767).astype('<i2').tobytes())

rms = float(np.sqrt(np.mean(mix ** 2)))
print(f'audio → {path}  {N / SR:.3f}s  peak={np.max(np.abs(mix)):.3f}  rms={20 * math.log10(rms):.1f} dBFS')
