---
description: "跑一次确定性玩法测试并给出结论。"
argument-hint: "[测试 id] [featureType]"
---

按 `fabric-game-validation` 的验收边界执行。

1. 恢复本任务 `sessionId`，确认工程已构建成功。
2. 需要看画面、GUI 或客户端状态时，`minecraft_run_client` 启动客户端，然后用 `minecraft_runtime_status({waitMs:20000,brief:true})` 让服务端等待就绪，直到 `canRunTests === true`；返回仍是 running 时再调用，不要每秒轮询；最多等 300 秒，同一种恢复动作不超过两次。只验证服务端状态时可以先不启动客户端。
3. 用 `minecraft_test_template` 取模板（`featureType` 取 `$ARGUMENTS` 第二个参数），按用户需求改断言，不要凭空编字段。
4. `minecraft_test_start` 的 `mode` 默认 `auto`：有运行中的客户端走游戏内实测，没有客户端且用例只依赖服务端证据时走无头 GameTest；强制通道时传 `live` 或 `headless`。游戏内默认等 10 秒，无头默认等 120 秒且首次可能更久；仍为 running 时用 `minecraft_test_status({waitMs:20000})` 继续等，避免连续短轮询。多个互不依赖的用例用 `minecraft_test_batch({sessionId,specs,mode})` 一次提交，读逐场景 `results`；无头批量共享一次 `runGameTest`。
5. 只改贴图、模型、语言、配方或战利品表时，调用 `minecraft_reload_assets` 后直接重测，不必重启；测试运行中、手动接管或不在测试世界时会拒绝。Java 变更仍要重新构建并重启。
6. 汇报必须写清 `verdict`、`code`、每条证据的通过情况；`INCONCLUSIVE` 一律表述为"暂时无法验证"，并说明是环境、能力还是证据不足。
7. 需要视觉确认时用 `minecraft_screenshot` 存图，并明确这是人工证据，不是自动 PASS。
