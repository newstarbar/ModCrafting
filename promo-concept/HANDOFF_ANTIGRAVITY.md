# ModCrafting 宣传片（promo-concept）v12 电影标杆版开发文档

## 当前版本状态（v12 · 46.000s 16:9 电影标杆版）
- **基线分支**：`feat/promo-video`
- **渲染规格**：`1920×1080`（16:9）、`120.000 BPM × 23 小节 = 92 拍 = 46.000s`（逻辑 `2760` 帧 @60fps，渲染 `--step 2` 输出 `1380` 帧 @30fps）
- **配乐锁相**：基于 `Split_Second_Torque.mp3`（精确 `120.000 BPM` / `2.000s` 每小节），仅 2 处小节等功率交叉淡化（`4.0s`、`36.0s`），保留完整 32 秒不间断双 Drop 及原曲自带鼓掌尾奏，叠加 F 小调同调电影级 Foley 音效，`-14 LUFS` 母带。
- **核心 v12 升级清单**：
  1. **大气天空与昼夜情绪弧线（`src/world.js`, `src/engine.js`, `src/textures.js`）**：淘汰单调黑蓝星空与塑料自发光；引入程序化 GLSL 天空穹顶（`day` / `forge` / `sunset` / `moon` / `studio`）、三点影棚/自然柔阴影光照、方块微 AO 倒角质感与冷暖分离 ACES 调色。
  2. **极简少字大片排版（`src/gfx.js`, `src/ui.js`）**：淘汰瘦圆黄油体，全面换装厚重锐利 **思源黑体 900 + Unbounded 900**；取消底部冗余胶囊字幕、细碎 UI 与糊屏大光晕。
  3. **6 幕零重复英雄旅程（`src/shots/s0`–`s5`）**：提示词升级为「帮我造星辉重锤、龙裔工坊和末影龙！」—— S0 暗室破晴空 → S1 晴空重锤砸出丰茂大地 → S2 四连零重复演化（画贴图变龙剑 / 配配方锻重锤 / 建双层龙裔工坊 / 锻 64px 龙甲）→ S3 黄昏 3 加载器×10 版本天空圣殿 → S4 满月 64×64×48 `moonwood` 真实烘焙森林 × 末影龙决战 × `实机 PASS` → S5 26 座黑曜石宿主星环 × 一锤定版官方 3D Logo。

## 本地渲染与混音命令
```powershell
cd promo-concept
npm install

# 1. 生成 120 BPM 锁相混音母带（默认读取 MODCRAFTING_BGM 或 out/Split_Second_Torque.mp3）
python scripts/mix_torque_audio.py

# 2. 全片 24 帧关键帧拼图质检（输出至 out/stills/*.jpg）
node scripts/stills.mjs v12_qa_a 90,175,260,310,480,680,790,970,1150,1320,1410,1540 4 640
node scripts/stills.mjs v12_qa_b 1640,1760,1840,1960,2080,2175,2260,2350,2470,2540,2610,2710 4 640

# 3. 1080p @ 30fps 并行渲染 + 自动封装母带音轨
node scripts/render.mjs --from 0 --to 2760 --step 2 --workers 4 --max-mb 2 --fmt jpeg --crf 15 --preset fast --out out/ModCrafting-v12-46s-master.mp4 --audio out/audio_v12_torque.wav
```

## 真实产品边界口径
- `47` 个 MCP 工具、`30` 个版本目标（10 里程碑 `1.20.1–26.3` × `Fabric / NeoForge / Forge`，不含 `neoforge@1.20.1`，Fabric 前 8 里程碑为真实编译 `build-only`）、`fabric@1.21.4` 内置 Observer V2 实机断言、`26+` AI 宿主。
