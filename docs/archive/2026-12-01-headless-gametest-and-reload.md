# Minecraft 实测提速 P2/P3：Quick Play、安全重载与无头 GameTest

## 背景

P0/P1 已经减少了状态轮询和重复 Gradle 配置阶段，但每轮“改代码 → 进游戏验证”仍有两段固定开销：

- 客户端每次从标题界面开始，等待世界列表并加载 `ModCrafting Test World`。
- 只改贴图、模型、语言、配方或战利品表时，也要重启整个客户端。
- 纯服务端逻辑（配方产出、方块状态、背包、实体属性）仍要占用图形客户端和完整启动时间。

P2/P3 分别处理这三段：已有测试世界时用 Quick Play 直接进入；测试世界内提供安全的服务端+客户端资源重载；把只依赖服务端证据的用例移到 `gradlew runGameTest` 的无头 GameTest 通道。

## 关键决策

- **Quick Play 只用于已存在的会话测试世界**：`minecraft_run_client` 检测游戏目录 `saves/ModCrafting Test World/level.dat`，存在时追加 `--quickPlaySingleplayer "ModCrafting Test World"`。首次启动保持原来的创建世界流程；实例和状态中记录 `quickPlay`，准备日志明确显示走了快捷入口。
- **重载必须限制在安全时机**：新增 `minecraft_reload_assets` / `POST /v2/reload`，同时调用服务端 `reloadResources(enabled data packs)` 与客户端 `reloadResources()`。只允许会话测试世界、AI 控制、且没有运行中的游戏测试；手动接管、测试中途或普通存档一律拒绝，避免把状态变化混进测试证据。
- **路由放在客户端任务队列之外**：客户端重载必须在客户端线程执行并异步等待 future；如果沿用 `ClientTasks.supply` 的同步队列等待，会与重载回调互相阻塞。`BridgeHttpServer` 对 `/v2/reload` 单独调度，其他 `/v2/*` 保持原队列。
- **无头通道只接受服务端可验证用例**：命令/wait 动作，以及 `player`、`serverPlayer`、`inventory`、`entities` 快照来源；`blocks` 快照覆盖 `block_equals` 指定的坐标。`input`、`hud_text`、trace、截图、`visualOnly` 和客户端界面状态仍走 live。无头报告标记 `execution:"headless"`，不伪造客户端证据。
- **复用同一套断言判定**：无头报告由 Core 用与 live 相同的 `evaluateGameAssertion` 评估，`PASS` 同样要求有效断言、新鲜前后快照和完整清理。缺少报告是 `ENVIRONMENT_UNAVAILABLE`，动作失败是 `EVIDENCE_MISSING`，清理失败是 `CLEANUP_FAILED`。
- **固定 plan/report 路径**：`build/modcrafting/headless/plan.json` 与 `report.json` 不改 Gradle 任务参数，配置缓存可以跨用例复用；每次运行前删除旧报告，避免把上次结果当成本次证据。
- **生成式 harness 可重复安装**：Core 在工程的 `gametest` 源集生成 `ModCraftingGameTest.java` 和独立 `fabric.mod.json`，并在 `build.gradle` 写入带标记的 `configureTests` 块。重复安装只刷新生成内容；已有非 ModCrafting 的 `configureTests` 或测试类时拒绝覆盖。
- **每次重置固定区域**：harness 先关闭时间/天气/刷怪、清实体、清区域、清背包、恢复创造模式并把 mock 玩家放到 (0.5,101,0.5)，再执行 setup。这样上一次失败的残留不会污染下一次运行。
- **`mode` 由 MCP 暴露**：`minecraft_test_start` 增加 `mode:"auto"|"live"|"headless"` 和可选 `projectPath`。`auto` 只有在本会话存在**运行中**客户端时才走 live，否则尝试无头；已停止的实例不会抢走 auto。live 默认等 10 秒，无头默认等 120 秒。

## 实现

- **Core**：`contracts.ts` 的 `GameInstance` 增加 `quickPlay`；`runtime.ts` 增加 Quick Play 参数与日志、`reloadAssets()`、`hasLiveInstance()`/`liveInstance()`、`startHeadlessTest()` 和 `mode` 选路。
- **无头模块**：新增 `packages/modcrafting-core/src/headless.ts`，负责资格判断、plan 生成、harness 安装、报告读取与评估；生成的 Java harness 用 mock 创造模式服务端玩家执行命令、采集前后快照并写 JSON。
- **MCP**：新增 `minecraft_reload_assets`；`minecraft_test_start` 增加 `mode`/`projectPath` 与无头默认等待。live 通道继续预检客户端专属断言；无头通道由 `headlessIneligibility` 给出可执行的能力不足说明。无头模式不要求手动接管预检，也不再有客户端 tag 断言限制。
- **Observer**：`capabilityRevision` 升到 6，capabilities 与 snapshot 暴露 `reload`；新增 `ReloadApi`，错误码包括 `MANUAL_TAKEOVER_ACTIVE`、`NOT_IN_INTEGRATED_WORLD`、`WORLD_UNAVAILABLE`、`RELOAD_FAILED`。旧组件返回 404 时 Core 提示 `OBSERVER_UPDATE_REQUIRED`。
- **宿主模板**：Fabric 验证技能和 WorkBuddy 命令/代理说明 `mode`、无头边界、资源重载与 Java 重启边界。

## 验证

- `pnpm run typecheck` 通过。
- 全量 `pnpm test` 525/525 通过；覆盖 Quick Play 参数、安全重载的 `TEST_IN_PROGRESS`/`MANUAL_TAKEOVER_ACTIVE` 拒绝、无头资格判断、MCP 预检的 tag/HUD 分流、plan/report 评估、harness 幂等安装与冲突检测、以及无头 runtime 集成（调用 `runGameTest`、不调用 `runClient`）。
- `pnpm run plugin:smoke` 通过（45 工具、协议、隔离与 `plan: PASS`）；`pnpm run hosts:check`、`hosts:test`（39 项）、`agent-packs:test`（34 项）、`versions:check`、`claude:check` 通过。
- 真实 Gradle 探针：用生成的生产 harness 对 `iron_ticket` 示例运行 `runGameTest --no-daemon --configuration-cache`。修复了三个只有真实运行才会暴露的问题：cleanup 回调引用非 final 变量、空实体选择器 `kill` 报 “No entity was found”、空区域 `fill` 报 “No blocks were filled”。最终 1 个 GameTest 在 2.5 秒内完成，报告为 `PASS`；`block_equals` 观察到 `minecraft:diamond_block`，`inventory_contains` 观察到 3 个 `minecraft:stone`，cleanup 两条命令完成且报告 `execution:"headless"`。热运行总耗时约 45 秒，其中测试本身约 1.5 秒。
- 本轮未重跑真实图形客户端的 Quick Play 端到端验收，也未通过完整 MCP 调用链运行一次无头测试；已验证的是 harness、plan/report 和 Core 评估链路。

## 边界

- 无头通道只支持 Fabric 1.21.4；其他目标必须走 live 或人工验收。
- 首次无头运行会创建 `gametest` 源集并编译/remap，可能明显超过默认 120 秒；后续运行复用配置缓存和已编译产物。工程已有自己的 `configureTests` 时不会自动合并，需要人工处理。
- 无头测试在一次性专用服务器的 “Test Level” 中运行，不是会话的 `ModCrafting Test World`；报告不会声称验证了客户端世界、渲染或 GUI。
- Quick Play 依赖存档 `level.dat` 已存在；首次启动、存档被删除或世界创建失败时仍走原流程。资源重载不覆盖 Java 类变更，也不替代重新构建。
- 无头 harness 的 reset 把 (0,96,0) 附近区域当作测试区；需要更大建筑或远程结构的用例仍应使用 live 或建筑工作室。

触发：主流程与测试链路调整自动归档。
