# Minecraft 实测提速：服务端等待与 Gradle 配置缓存

## 背景

用外部 Agent 做 Minecraft 实测时，真正跑游戏测试的时间很短，大部分时间花在两处：

- 每次查看构建/准备/测试状态都发一次 MCP 调用，等待期间模型只能反复短轮询。2026-12-01 的一次首用验收里，3 分钟产生 596 次状态调用（168 次 `minecraft_runtime_status`、393 次 `fabric_job_status`），结果约 1.03 MB，既拖慢回合也挤占上下文。
- 每轮“改 Java → 进游戏验证”都执行完整 `build`，并重复 Gradle 配置阶段。

同一次验收的耗时构成：构建 111.6 秒，客户端启动与测试世界准备 63.8 秒，五个测试用例合计 8.8 秒。优化的目标不是降低游戏内测试本身，而是减少模型回合和重复构建开销。

## 关键决策

- **等待放在服务端**：`fabric_job_status`、`minecraft_runtime_status`、`minecraft_test_status`、`fabric_build_start` 增加 `waitMs`，在同一 MCP 请求内阻塞到终态/就绪或到期，返回当前快照；上限 120 秒，宿主仍可提前取消。这样一次调用替代大量轮询回合。
- **等待只返回小状态**：`minecraft_runtime_status` 增加 `brief=true`，只返回阶段、阻塞原因、当前界面、控制模式和 job 简况，不带 widgets、容器槽位和 job 输出。
- **测试启动默认等一会儿**：`minecraft_test_start` 默认 `waitMs=10000`；正常确定性用例通常在同一次调用内直接返回 verdict，只有仍为 running 时才需要继续等。需要异步启动时显式传 `waitMs:0`。
- **进游戏迭代用 `classes`**：`fabric_build_start` 的默认任务仍是 `build`；技能和宿主模板改为在“改代码 → 进游戏测试”循环里用 `task:"classes"`，需要分发 jar（发布/导出/交付）时才用 `build`。
- **开启 Gradle 配置缓存但保留 `--no-daemon`**：Gradle 8+ 工程追加 `--configuration-cache --configuration-cache-problems=warn`。不使用 daemon，因为 `runClient` 的停止依赖 `taskkill /t` 结束整个进程树；daemon 会让游戏进程脱离该树的归属。`problems=warn` 让不兼容缓存的第三方插件仍可构建。
- **文档与模板同步**：Fabric 技能、WorkBuddy 命令/代理、Qoder 构建命令、CLI 宿主命令和验收脚本都改为“传 `waitMs` 等待、running 时再等一次”，不再写“轮询”。

## 实现

- **Core**：`runtime.ts` 增加终态集合、`MAX_WAIT_MS`（120 秒）、`waitForJob()` 与 `waitForRuntime()`；前者在超时后返回当前快照，后者等到 `canRunTests`、准备失败或游戏退出。
- **工具链**：`node.ts` 的 `supportsConfigurationCache()` 读取工程 wrapper 属性，Gradle 主版本 ≥ 8 时给 Gradle 参数追加配置缓存；不改变 Windows `cmd.exe` 启动方式与进程树归属。
- **MCP**：`fabric_build_start`、`fabric_job_status`、`minecraft_runtime_status`、`minecraft_test_start`、`minecraft_test_status` 增加 `waitMs`，`minecraft_runtime_status` 增加 `brief`；`briefStatus()` 生成小体积状态。工具总数保持 44。
- **验收脚本**：`run-first-use` 的 job 等待改用 `waitMs:15000`，就绪轮询改用 `waitMs:15000, brief:true`；冷启动用例显式 `waitMs:0`，仍先启动测试再等世界就绪。

## 验证

- `pnpm run typecheck` 通过。
- `pnpm test` 510/510 通过；新增用例覆盖：等待超时返回 running、终态返回、`waitForRuntime` 在等待开始后才出现 Observer 时仍能就绪、Gradle 9.5 带配置缓存参数、Gradle 7.6 不带。
- `pnpm run plugin:smoke` 通过（44 工具、协议与隔离检查）；`hosts:check`、`versions:check`、`claude:check` 通过。
- 本轮未重跑真实游戏 `acceptance:first-use`；验收脚本已更新为使用新的等待参数，下一次真实运行会同时验证等待链路。

## 边界

- Gradle 7 及更早的 wrapper 不追加配置缓存；无法解析 wrapper 版本时按不支持处理。
- 配置缓存第一次运行可能比关闭时更慢，收益从第二次同参数构建开始；工程自身或第三方插件不兼容时通过 `problems=warn` 降级，不阻塞构建。
- `waitMs` 会让单个 MCP 请求最长保持 120 秒；宿主调用超时更短时应在宿主侧设置更大的工具超时，或传更小的 `waitMs`。
- `waitForRuntime` 以 `canRunTests`、准备失败或客户端退出为结束条件，不代替测试本身的世界就绪断言。
- 这些改动减少的是等待与重复构建的回合数，不改变测试判定、清理语义或截图仅作人工证据的边界。

触发：主流程与构建链调整自动归档。
