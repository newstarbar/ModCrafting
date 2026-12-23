---
name: fabric-game-validation
description: Deterministic Minecraft runtime verification workflow: live Observer V2, clean-HUD burst frame sequences, headless GameTest, JDWP HotSwap, AI/manual control handoff, and strict 3-state acceptance verdicts.
---

# ModCrafting 实机与无头测试验证指南

## 1. 启动、热迭代与就绪门控

- `mc_client`（`action: "run"`）启动会话专属 Minecraft 客户端（`fabric@1.21.4` 具备完整 Observer V2 运行时；自动绕过测试世界的实验性设置弹窗与 `BackupPromptScreen`；其他版本编译后需人工进游戏验证，绝不伪造实机验收）。
- 视觉/演出/渲染类模组启动前先调 `mc_client`（`action: "profile_write"`）配置 `terrain: "normal"`（或 `save_copy`）、高分辨率（`1600×900` / `1920×1080`）、`renderDistance: 12`、`volumePercent: 100`、`hideObserverHud: true`。
- 使用 `mc_client`（`action: "status"`, `waitMs: 25000`, `brief: true`）等待 `canRunTests: true`（`bridgeReady` 仅代表通信连通，不等于世界已就绪）。
- 迭代提速：
  - 仅修改贴图/模型/配方/音频/语言 → `mc_client`（`action: "reload_assets"`）。
  - 修改 Java 方法体 → `mc_client`（`action: "hotswap"`）通过 JDWP 热替换并自动刷新资源；如返回 `HOTSWAP_SCHEMA_CHANGED` 再执行 `stop` → `mod_build` → `run`。
- 用户按 **F9** 或在工作台接管进入 `manual` 模式后，AI 写操作返回 `MANUAL_TAKEOVER_ACTIVE`，等待用户交还（`mc_control` `action: "takeover_release"`）再继续。

## 2. 确定性测试通道 & 视觉动态取证

- **功能/数值/交互验证** — `mc_test`（`action: "template"` / `"start"` / `"batch"`）：
  - **Live 通道**（`mode: "live"` / `"auto"`）：需要画面、键鼠/界面交互、HUD/渲染/战斗 Trace、BlockState/BlockEntity NBT 或截图证据时使用。
  - **Headless 通道**（`mode: "headless"`）：仅依赖服务端命令、背包、方块与实体状态时优先使用（`batch` 单次 JVM 最多 20 场景）。
- **视觉/运镜/动画/着色器取证** — `mc_observe`：
  - 单帧干净画面：`action: "screenshot"`, `hideObserverHud: true`, `inline: true`。
  - **按 tick 单步的动态帧序列（推荐）**：`action: "capture_sequence"`, `mode: "ticks"`, `frames: 20..40`, `preRoll: 1`, `triggerCommands: ["..."]`, `hideObserverHud: true` — 自动 `/tick freeze` 并等待客户端时间同步后，每个 `/tick step 1t` 抓取一帧渲染画面；每帧带 `worldTick`/`tickOffset`，最多 120 帧，生成 4 列 `contact-sheet.png` 与 `capture.json`（含 `traceCursors`）。玩家驱动的效果改用 `tickRate: 5` 慢放模式。旧 `mode: "live"`（`intervalMs: 400..800`）仅用于兼容的间隔抽帧，两次采样之间的事件可能被漏掉。
  - **实时全帧录制（渲染级闪烁/插值抖动）**：`action: "capture_sequence"`, `mode: "frames"`, `durationMs: 2000..5000`, `scale: 0.5`, `format: "jpg"`, `readback: "auto"`, `hideObserverHud: true` — 录制窗口内每个渲染帧都抓取（默认双 PBO 延迟读回，失败自动回退 ScreenshotRecorder），后台异步编码写盘，返回 `capture`（renderFrames/capturedFrames/droppedFrames/gaps/renderMs/readback）、`metrics`（diffSeries/brightnessSeries/keyFrames）并落盘 `frames.json` / `metrics.json` / `capture.json`；工作台报告画廊支持播放、0.25× 慢放、逐帧与关键帧跳转。
  - **多视角 witness 机位（Observer 层）**：`mode:"frames"` 可加 `view` 参数取 `"follow"` 或 `"topdown"`（默认 `"main"`）——录制窗口内由 Observer 把主相机临时切到独立机位：`follow` 为角色斜后上方 3/4 跟拍（看主角与舞台全貌），`topdown` 为角色正上方 22 格垂直俯视（看全局站位/地形），视野与 FOV 由 Observer 固定（60°/75°），即使模组自己驱动电影镜头也会被覆盖；录制结束自动恢复原相机，主流程与 `metrics`/`analysis`/接触表完全一致，`capture.json` 与 `frames.json.request` 记录 `view`。适合与 `main` 录制分次对同一场景补拍其他视角（对可重放的导演指令/测试场景最方便）。
  - **自动视觉筛查与基线回归**：`mode:"frames"` 返回 `analysis`（`scope:"visual_screen"`，`verdict` 为 PASS/FAIL/INCONCLUSIVE；筛查 `missing_texture` 品红/黑棋盘像素、`black_frame` 黑帧、`flicker` A-B-A 单帧跳变、`flash` 单帧亮度突变；丢帧/缺口/截断或画面全程静止时返回 INCONCLUSIVE）。`mc_observe (compare_captures, baselineDirectory, candidateDirectory, tolerance)` 对两个 `modcrafting-shots/seq-*` 目录逐帧对比基线差异（PASS/FAIL/INCONCLUSIVE，候选目录写入 `compare.json`）。注意：`analysis.verdict` 与对比 verdict 仅表示视觉筛查/基线差异结果，不等同于玩法验收 PASS，仍需断言或人工确认。
  - 其他观测：`snapshot` / `entity_query` / `widgets` / `entity_nbt`；配合 `mc_control`（`command` / `input`）触发指定场景。

## 3. 验收三态铁律（禁止伪 PASS）

- **PASS**：全部有效断言命中 + 动作后新鲜观测证据 + `finally` 清理成功。
- **FAIL**：新鲜观测明确不符合预期。
- **INCONCLUSIVE**：能力不足、环境中断、证据缺失、清理失败或接管超时。
- **绝不把“构建通过”“桥接连通”或“截图已保存”当作玩法验收 PASS**；视觉与音频类效果需呈现帧序列/干净截图并在工作台请用户确认。
