---
name: fabric-game-validation
description: Deterministic Minecraft runtime verification workflow: live Observer V2, headless GameTest, JDWP HotSwap, AI/manual control handoff, and strict 3-state acceptance verdicts.
---

# ModCrafting 实机与无头测试验证指南

## 1. 启动、热迭代与就绪门控

- `mc_client`（`action: "run"`）启动会话专属 Minecraft 客户端（`fabric@1.21.4` 具备完整 Observer V2 运行时；其他版本编译后需人工进游戏验证，绝不伪造实机验收）。
- 使用 `mc_client`（`action: "status"`, `waitMs: 25000`, `brief: true`）等待 `canRunTests: true`（`bridgeReady` 仅代表通信连通，不等于世界已就绪）。
- 迭代提速：
  - 仅修改贴图/模型/配方/战利品表/语言 → `mc_client`（`action: "reload_assets"`）。
  - 修改 Java 方法体 → `mc_client`（`action: "hotswap"`）通过 JDWP 热替换并自动刷新资源；如返回 `HOTSWAP_SCHEMA_CHANGED`（新增类/字段/Mixin）再执行 `stop` → `mod_build` → `run`。
- 用户在游戏内按 **F9** 或在工作台接管后进入 `manual` 模式，此时 AI 写操作会被拒绝（`MANUAL_TAKEOVER_ACTIVE`），等用户交还控制权（`mc_control` `action: "takeover_release"`）再继续。

## 2. 确定性测试通道选择

- `mc_test`（`action: "template"` 获取合法 `GameTestSpec v2` 模板，再调用 `action: "start"` 或 `action: "batch"`）：
  - **Live 通道**（`mode: "live"` / `"auto"`）：需要画面、键鼠/界面交互、HUD/渲染/战斗 Trace、BlockState/BlockEntity NBT 或截图证据时使用。
  - **Headless 通道**（`mode: "headless"`）：仅依赖服务端命令、背包、方块与实体状态时优先使用（`batch` 可单次 JVM 批量跑完最多 20 个场景）。
- 随时可用 `mc_observe`（`snapshot` / `screenshot` / `entity_query` / `widgets` / `entity_nbt`）和 `mc_control`（`command` / `input`）排查异常状态。

## 3. 验收三态铁律（禁止伪 PASS）

- **PASS**：全部有效断言命中 + 动作后新鲜观测证据 + `finally` 清理成功。
- **FAIL**：新鲜观测明确不符合预期。
- **INCONCLUSIVE**：能力不足、环境中断、证据缺失、清理失败或接管超时。
- **绝不把“构建通过”“桥接连通”或“截图已保存”当作玩法验收 PASS**；视觉类场景需把截图呈现在浏览器工作台报告画廊并请用户确认。
