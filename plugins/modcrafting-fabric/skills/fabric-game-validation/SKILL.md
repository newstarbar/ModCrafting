---
name: fabric-game-validation
description: Deterministic Minecraft runtime verification workflow covering live Observer V2 client launch, clean-HUD dynamic frame capture, witness cameras, headless GameTest, JDWP HotSwap, AI/manual control handoff, and strict 3-state acceptance verdicts (PASS/FAIL/INCONCLUSIVE). Use when launching, reloading, observing, or testing a mod; skip for static edits before build.
---

# ModCrafting 实机与无头测试验证指南

## 1. 启动、就绪门控与热迭代

- **启动客户端**：调用 `mc_client`（`action: "run"`, `sessionId`, `projectPath`）。`fabric@1.21.4` 具备完整内置 Observer V2（自动处理实验性弹窗与 `BackupPromptScreen`）；其他版本构建后需人工进游戏验证，绝不伪造实机验收。
- **视觉/演出/音频预设**：启动前先调 `mc_client`（`action: "profile_write"`）设 `terrain: "normal"`（或 `save_copy`）、`1600×900` / `1920×1080`、`renderDistance: 12`、`volumePercent: 100`、`hideObserverHud: true`（仅用户明确要求时传 `saveAsProjectDefault: true`）。
- **就绪门控（铁律）**：用 `mc_client`（`action: "status"`, `waitMs: 25000`, `brief: true`）等待 **`canRunTests === true`**。`bridgeReady` 仅代表 HTTP 连通，不等于世界已就绪。
- **等待与重试上限**：准备阶段总等待不超过 300 秒；返回 `running` 时以 `waitMs: 20000..30000` 等待，禁止每秒短轮询；同一种恢复动作最多尝试 2 次，禁止循环重启客户端。
- **迭代提速**：仅改资源/配方/语言 → `mc_client(reload_assets)`；仅改 Java 方法体 → `mc_client(hotswap)`（遇 `HOTSWAP_SCHEMA_CHANGED` 再 `stop` → `mod_build` → `run`）。
- **人工接管（F9）**：用户接管后写操作返回 `MANUAL_TAKEOVER_ACTIVE`，立即暂停并等待用户交还（`mc_control(action: "takeover_release")`），不要强行抢回控制。

## 2. 确定性测试与视觉动态取证

- **功能/数值/交互验收（`mc_test`）**：先 `template` 取合法结构，再用 `start` 或 `batch`（最多 20 场景）：
  - `mode: "auto"`（默认）：本会话已有运行中客户端走 Live Observer V2，否则服务端可证场景自动走 Headless GameTest（无头批量共享一次 JVM）。
  - 需要键鼠/GUI/HUD/渲染/战斗 Trace 或截图证据时显式用 `mode: "live"`；纯服务端逻辑优先 `mode: "headless"`。
- **视觉/运镜/动画/着色器取证（`mc_observe`）**：

| 场景 | 推荐调用 | 关键参数与输出 |
| --- | --- | --- |
| 单帧干净画面 | `action: "screenshot"` | `hideObserverHud: true`, `inline: true`（需要模型看图时） |
| 确定性逐 tick 动态序列 | `action: "capture_sequence"`, `mode: "ticks"` | `frames: 20..40`, `preRoll: 1`, `triggerCommands`, 可选 `tickRate: 5` 慢放；产出 4 列 `contact-sheet.png` 与带 `worldTick` 的 `capture.json` |
| 实机全帧闪烁/抖动排查 | `action: "capture_sequence"`, `mode: "frames"` | `durationMs: 2000..5000`, `scale: 0.5`, `format: "jpg"`, `readback: "auto"`, 可选 witness 机位 `view`（`"follow"` / `"topdown"`）；产出 `metrics`、`keyFrames` 与视觉筛查 `analysis` |
| 前后版本视觉基线对比 | `action: "compare_captures"` | 对比两个 `modcrafting-shots/seq-*` 目录（`baselineDirectory`, `candidateDirectory`, 可选 `tolerance`），写 `compare.json` |

- 其他观测：`snapshot` / `entity_query` / `widgets` / `entity_nbt`；配合 `mc_control`（`command` / `input`）触发场景。`analysis.verdict` 与 `compare_captures` 仅代表视觉筛查/基线差异，**不等同于玩法验收 PASS**。

## 3. 验收三态铁律（禁止伪 PASS）

- **PASS**：全部有效断言命中 + 动作后新鲜观测证据 + `finally` 清理成功。
- **FAIL**：新鲜观测明确不符合预期（附上具体断言、期望值与实际值）。
- **INCONCLUSIVE（向用户表述为“暂时无法验证”）**：能力不足、环境中断、证据缺失、清理失败或接管超时，并写明属于环境/能力/证据哪一类问题。
- **绝不把“构建成功”“桥接连通”“单条命令成功”或“截图已保存”当作玩法验收 PASS**；视觉与音频效果请引导用户在工作台「报告画廊」中确认。
