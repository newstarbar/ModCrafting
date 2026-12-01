# 批量游戏测试：一次调用多个用例与单 JVM 无头执行

## 背景

P0/P1 减少了状态轮询和 Gradle 配置阶段，P2/P3 增加了 Quick Play、安全重载和无头 GameTest。但 Agent 验证一组功能时仍要为每个用例单独发起一次 MCP 调用：每次都要等待、读取 verdict、再组织下一轮上下文。无头通道更明显——每个用例都会重新启动一次 `runGameTest` JVM，即使配置缓存已热，固定启动成本仍要重复支付。

P4 把“多个独立用例”收敛为一次调用：live 在同一测试世界顺序执行，无头把全部场景写进同一份 plan，由一次 `runGameTest` 逐个重置、执行并采集证据。

## 关键决策

- **批量是一个作业，不是多个作业的轮询包装**：`startTestBatch` 只创建一个 `game_test` 作业，避免 UI 出现一组重复作业，也让 `minecraft_test_status` 一次等待即可拿到整批结果。
- **单测与批量共用执行路径**：live 的单测逻辑提取为 `runLiveGameTest`，批量顺序调用它。手动接管门、取消语义、finally 清理、报告落盘和单测完全一致。
- **无头批量只启动一个 harness JVM**：plan 仍写到固定路径 `build/modcrafting/headless/plan.json`，但内容变为 `{schemaVersion:2,tests:[...]}`。Java harness 逐个执行场景，每个场景前都执行同一套 reset，分别产出 before/after、actions、cleanup 和结果；配置缓存继续复用。
- **逐场景判定，不降级证据标准**：每个场景仍由 `evaluateHeadlessReport` 评估，PASS 同样要求有效断言、新鲜前后快照和完整清理。缺失场景报告保持 `INCONCLUSIVE`，不会被批量汇总“平均”成 PASS。
- **汇总只做表格，完整证据写文件**：作业结果返回 `verdict/passed/failed/inconclusive/results` 紧凑表；每个场景的完整 acceptance、快照和 spec 写入组合报告 `reportPath`。
- **同通道批量**：一次批量只选择一个通道。`auto` 在本会话存在运行中客户端时走 live；否则走无头，并要求所有场景都通过无头资格检查。混合观看画面与纯服务端用例应拆成两次调用。
- **上限 20 个场景、默认等待 60/120 秒**：live 默认等 60 秒，无头默认等 120 秒；仍为 running 时用 `minecraft_test_status({waitMs})` 继续等，不重复启动。一次超过 20 个用例应先按功能拆分，避免单次调用失去可操作性。

## 实现

- **Core**：`startTestBatch`、`runLiveGameTest` 提取、`startHeadlessBatch`、`MAX_BATCH_TESTS`、批量汇总；`JobManager.start` 的 work 参数新增 `id`，执行逻辑无需在闭包初始化前读取外部 jobId。
- **无头模块**：`headlessBatchPlan`、`writeHeadlessBatchPlan`、`evaluateHeadlessBatchReport`；生成的 Java harness 改为场景循环，每个场景独立写入 `tests` 数组，并在每个场景结束后增量落盘，进程提前结束也能保留已完成结果。tickLimit 从 2400 提高到 24000，避免多场景批量被原单测上限截断。
- **MCP**：新增 `minecraft_test_batch`，参数为 `specs`（1–20）、`mode`、`instanceId`、`projectPath`、`waitMs`。启动前逐场景执行与单测相同的断言预检；visualOnly 和客户端专属证据在错误中指明第几个场景。
- **宿主模板**：Fabric 验证技能、Claude 生成技能和 WorkBuddy 命令/代理说明批量入口；WorkBuddy hooks 把批量加入需要 session 和高危确认的列表。工具数 45 → 46。

## 验证

- `pnpm run typecheck` 通过。
- 全量 `pnpm test` 529/529 通过；新增覆盖批量 plan、逐场景评估、失败/缺失不吞结果、无头批量只调用一次 `runGameTest`、live 批量顺序执行与组合报告、空批量/超过 20 个/无头不合格场景的预检拒绝。
- `pnpm run plugin:smoke` 通过（46 工具、协议、隔离、`plan: PASS`）；`pnpm run workbuddy:stage` + `workbuddy:smoke` 通过（46 工具、hooks 执行）；`hosts:check`、`hosts:test`（39 项）、`agent-packs:test`（34 项）、`versions:check`、`claude:check` 通过。
- 真实 Gradle 探针：在现有 `iron_ticket` 探针工程生成新 harness，写入两个场景（钻石块 `block_equals`、3 个石头 `inventory_contains`）。一次 `runGameTest --no-daemon --configuration-cache` 中两个场景均 PASS，单个场景约 263ms/93ms，测试批次约 2.7 秒；任务总耗时约 1 分 9 秒，其中大部分是 Gradle/JVM 与测试服务器启动。报告 `complete:true`，两个场景的 cleanup 均完成，Core 批量评估为 PASS/OK。
- 本轮未重跑真实图形客户端的 live 批量端到端；live 批量由 fixture Observer 覆盖，真实客户端只需验证同一 `runLiveGameTest` 路径即可。

## 边界

- 无头批量仍是 Fabric 1.21.4；首次运行仍会编译/remap `gametest` 源集，批量只消除后续每个用例的重复启动，不消除第一次固定成本。
- 同一批场景共享一个测试世界和重置区域；场景之间通过 reset 隔离，但自定义计分板、队伍等未在 reset 中清理的状态仍应由各场景 cleanup 自行恢复。
- 批量汇总的 `FAIL` 优先于 `INCONCLUSIVE`；只要有一个场景失败，整批就是 FAIL，其余场景仍会继续执行并保留各自结果。
- 未实现直接 JVM 启动或 HotSwap/DCEVM 方法体热替换；按原 P4 计划，这类高风险路径暂不进入产品。

触发：主流程与测试链路调整自动归档。
