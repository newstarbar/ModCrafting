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
  - **动态帧序列与缩略图总表**：`action: "capture_sequence"`, `frames: 8..12`, `intervalMs: 400..800`, `hideObserverHud: true` — 自动隐藏 Observer 横幅、按时间轴抓取连续帧并合成 4 列 `contact-sheet.png` + FPS 统计，同时在工作台「报告」视觉画廊实时呈现。
  - 其他观测：`snapshot` / `entity_query` / `widgets` / `entity_nbt`；配合 `mc_control`（`command` / `input`）触发指定场景。

## 3. 验收三态铁律（禁止伪 PASS）

- **PASS**：全部有效断言命中 + 动作后新鲜观测证据 + `finally` 清理成功。
- **FAIL**：新鲜观测明确不符合预期。
- **INCONCLUSIVE**：能力不足、环境中断、证据缺失、清理失败或接管超时。
- **绝不把“构建通过”“桥接连通”或“截图已保存”当作玩法验收 PASS**；视觉与音频类效果需呈现帧序列/干净截图并在工作台请用户确认。
