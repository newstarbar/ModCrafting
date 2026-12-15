# ModCrafting 宣传片（promo-concept）v13 电影标杆精修版开发文档

## 当前版本状态（v13 · 44.000s 16:9 电影标杆精修版）
- **基线分支**：`feat/promo-video`
- **渲染规格**：`1920×1080`（16:9）、`120.000 BPM × 22 小节 = 88 拍 = 44.000s`（逻辑 `2640` 帧 @60fps，渲染 `--step 2` 输出 `1320` 帧 @30fps）
- **配乐锁相**：基于 `Split_Second_Torque.mp3`（精确 `120.000 BPM` / `2.000s` 每小节），仅 2 处小节等功率交叉淡化（`2.0s`、`34.0s`），保留 2s 黄金开场、32s 不间断双 Drop 及原曲自带鼓掌尾奏，叠加 F 小调同调电影级 Foley 音效，`-14 LUFS` 母带。
- **核心 v13 精修升级**：
  1. **黄金 2 秒极速开场（`s0-prompt.js`）**：开场压缩至 `2.0s`（4 拍），1.32s 回车即撕开晴空直切第一人称俯冲。
  2. **第一人称→第三人称真重力风弹重锤（`s1-strike.js`）**：重锤直接绑定史蒂夫右手骨骼 `armR.grip` 绝不脱手；采用真实二次重力加速度自由落体与抛物线弹射，含纯正 MC 第一人称右下角持锤俯冲 Viewmodel 与丝滑拉远转第三人称过渡。
  3. **零穿模龙甲与自然肢体动画（`armor.ts`, `s2-features.js`）**：修正 `armor.ts` 剑柄握持朝向（前旋 `+79°` 沿 `+Z` 伸出，零穿模）与史蒂夫肘部/外展解剖方向，重编 5 拍连贯发力着装与拔剑动作。
  4. **真实三生态 MC 版本群岛（`s3-tools.js`）**：彻底替换抽象跑道，建造橡木溪谷村落岛（Fabric）、雪山深板岩堡垒岛（NeoForge）、下界岩浆与末地尖塔岛（Forge）三座实景天空岛与冲天信标。
  5. **零滑步史蒂夫 + 空气动力学飞行末影龙（`dragon.ts`, `s4-warp.js`）**：史蒂夫按位移弧长严格锁死步频彻底消除滑步；末影龙沿 3D 样条曲线切线自动偏航/俯仰/向心滚转，支持大振幅非对称振翅、升力起伏、颈首追盯与高飞收爪/扑击张爪。

## 本地渲染与混音命令
```powershell
cd promo-concept
npm install

# 1. 生成 44.000s 120 BPM 锁相混音母带
python scripts/mix_torque_audio.py

# 2. 1080p @ 30fps 并行渲染 + 自动封装母带音轨
node scripts/render.mjs --from 0 --to 2640 --step 2 --workers 4 --max-mb 2 --fmt jpeg --crf 15 --preset fast --out out/ModCrafting-v13-44s-master.mp4 --audio out/audio_v13_torque.wav
```

## 真实产品边界口径
- `47` 个 MCP 工具、`30` 个版本目标（10 里程碑 `1.20.1–26.3` × `Fabric / NeoForge / Forge`，不含 `neoforge@1.20.1`，Fabric 前 8 里程碑为真实编译 `build-only`）、`fabric@1.21.4` 内置 Observer V2 实机断言、`26+` AI 宿主。
