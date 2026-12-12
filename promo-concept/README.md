# ModCrafting 概念宣传片《一句话，造一个世界》

60 秒、1920×1080、60fps、128 BPM。画面每一帧由代码渲染（three.js + Canvas 2D），配乐由 numpy 合成，没有使用任何实拍或外部素材。

成片是 `out/` 下的 `ModCrafting-concept-60s.mp4`（母版，约 47 Mbps）和 `ModCrafting-concept-60s-upload.mp4`（投稿版）。`out/` 被 `.gitignore` 排除，不进仓库。

## 重新生成

```powershell
npm install
npm run audio                                        # python scripts/audio.py → out/audio.wav
node scripts/render.mjs --workers 6 --crf 15         # → out/video.mp4（无音轨）
ffmpeg -i out/video.mp4 -i out/audio.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -shortest out/ModCrafting-concept-60s.mp4
```

需要 Node 22+、Python 3 + numpy、一个 Chromium（路径见 `scripts/lib.mjs`）和 ffmpeg。预览单帧：`node scripts/stills.mjs <名字> <帧号,帧号,...>`，结果在 `out/stills/`。

## 结构

| 路径 | 作用 |
|---|---|
| `src/timeline.js` | 画面与配乐共用的唯一时间表：128 BPM、32 小节、各段的击点和事实文案 |
| `src/engine.js` | 渲染引擎：HDR 场景、泛光、子帧运动模糊、调色（色差、径向模糊、故障、颗粒） |
| `src/shots/s0…s8-*.js` | 九个镜头，每个只由帧号决定画面，所以可以分段并行渲染 |
| `src/vox.js`、`src/island.js`、`src/world.js` | 体素资产（镐、锤、Logo、浮空岛）与共享场景元素 |
| `scripts/render.mjs` | 按帧区间并行渲染并拼接 |
| `scripts/audio.py` | 配乐合成 |

## 分镜（每段两小节，3.75 秒）

| 拍 | 段落 | 内容 |
|---|---|---|
| 0–8 | PROMPT 一句话 | 敲出「帮我做一把会发光的星辉镐」→ Agent 规划 → 汇聚成一点 |
| 8–16 | STRIKE 一锤 | 每拍一锤，方块 1→8→64→512，最后一锤炸开成浮空岛 |
| 16–32 | BUILD 造 | 内容 / 配方 / 体素 / 游戏测试，各一小节 |
| 32–48 | TOOLS 工具 | 每拍穿过一个工具门，再砸成 30 格目标矩阵 |
| 48–64 | WARP 版本 | 每拍穿过一个版本门（1.20.1 → 26.3），加速进入曲速，断电 |
| 64–80 | TRUTH 真验 | 四锤：截图不算验证 → 真实编译 → 连上游戏 → 真跑一遍 |
| 80–96 | WORLD 世界 | 每拍一个世界快切，四个数字 |
| 96–112 | HOSTS 宿主 | 26 个宿主飞入，敲一行安装命令，回车 |
| 112–128 | FINALE 定版 | 字标、口号、最后一锤把 Logo 砸到位 |

## 事实口径

片中数字和结论来自仓库 `release` 分支的 README 与 `docs/core-contracts.md`，没有夸大：

- 47 个 MCP 工具（HEAD 的 `mcp-server.ts` 里 47 个 `registerTool`）、30 个目标（10 个 Minecraft 版本 × 3 个加载器）、26 个具名宿主 + generic。
- 目标矩阵按证据等级着色：只有 `fabric@1.21.4` 有内置 Observer 实机测试；8 个 Fabric 里程碑真实编译通过；其余是已声明、尚未编译。
- 片中全程标注 `CONCEPT FILM · NOT GAMEPLAY FOOTAGE`。
