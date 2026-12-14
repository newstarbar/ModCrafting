# ModCrafting 宣传片（promo-concept）v11 Antigravity 接力开发文档

## 当前已完成状态（v11 横屏 60s 16:9 已定稿）
- **基线分支**：`feat/promo-video`（基于 commit `bad7451` 增量重构）
- **渲染规格**：`1920×1080`（16:9）、`128.000 BPM × 32 小节 = 60.000s`（逻辑 3600 帧 @60fps，渲染 `--step 2` 输出 1800 帧 @30fps）
- **核心 v11 改动清单**：
  1. **全片大字号底线（`>= 50px`）**：清除 `src/ui.js` 角落小字 HUD 与各镜头密集小字，统一以首镜 `50px` 为最小字号。
  2. **S5 实机测试（`src/shots/s5-truth.js`）**：换装同分支多关节 `createSteveRig()`（`src/assets3d/steve.ts`），补齐迈步走路与高举挥臂挖矿动作，修正右手握镐朝向（`rotation.set(-1.25, Math.PI / 2, 0)`），移除 F3/5 行小字列表，改为右上角 5 颗视觉绿灯 + 巨字 `实机 PASS` + 开场玻璃碎裂转场。
  3. **S6 模组生态（`src/shots/s6-world.js`）**：改为 5 段式电影级弧线特写巡航（`evalCamTour`：`星辉长剑 → 烟花苦力怕 → 龙裔工坊 → 末影龙生态 → 完整模组世界`全景），接入 `ArmorRig`、`DragonRig` 与自定义烟花苦力怕。
  4. **S3 工具锻造 & S7 AI 宿主（`src/shots/s3-tools.js`, `src/shots/s7-hosts.js`）**：彻底去除代码编辑器与终端文字墙，改为纯 3D 星辉锻造流水线 + 30 块发光方块矩阵（S3）、26 颗双环 AI 星环阵列 + 激光汇入中央星辉长剑祭坛 + 4 枚 50px 宿主徽章（S7）。
  5. **S8 结尾（`src/shots/s8-finale.js`）**：一锤定版官方 Logo + `50px` 仓库地址 + 结尾 0.8s 黑屏 Herobrine 发光白眼彩蛋。

## 本地渲染与混音命令
```bash
cd promo-concept
npm install

# 1. 快速单帧 / 拼图质检（输出至 out/stills/<name>.jpg）
node scripts/stills.mjs qa_check 1850,1920,1936,2375,2460,2640,2910,3500

# 2. 分段渲染（建议按镜头分段，S6 拆两半避免单次过久）
node scripts/render.mjs --from 0 --to 450 --out out/chunks_v11/s0_s1.mp4 --workers 4 --step 2 --max-mb 1 --fmt jpeg --crf 16 --preset fast
# ... 其余分段：450..900, 900..1350, 1350..1800, 1800..2250, 2250..2476, 2476..2700, 2700..3150, 3150..3600

# 3. 音频母带（如已附带 out/audio_douyin_v10.wav 可直接用于 ffmpeg 混音；如需重混，将配乐置于 out/apex_drive.mp4 或设置 MODCRAFTING_BGM）
python3 scripts/mix_douyin_audio.py
```

## 下一步接力建议（45s 原生 9:16 抖音竖屏版）
- 在 `src/engine.js` 与 `src/ui.js` 中引入 `ASPECT_MODE = '16:9' | '9:16'`（竖屏分辨率 `1080×1920`），主字幕 `68px`（每行 <= 11 字）、印章巨字 `96px`，右侧避让 22% 互动区、底部避让 16% 文案区。
- 45s 精剪版严格对齐 128 BPM 4/4 整小节：**96 拍（24 小节 = 45.000s）**。
- 严守 ModCrafting v0.4.1 真实数据口径：`47` 个 MCP 工具、`30` 个版本目标、`26+` AI 宿主。
