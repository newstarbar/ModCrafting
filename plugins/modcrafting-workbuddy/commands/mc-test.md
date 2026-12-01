---
description: "跑一次确定性玩法测试并给出结论。"
argument-hint: "[测试 id] [featureType]"
---

按 `fabric-game-validation` 的验收边界执行。

1. 恢复本任务 `sessionId`，确认工程已构建成功。
2. `minecraft_run_client` 启动客户端，然后用 `minecraft_runtime_status({waitMs:20000,brief:true})` 让服务端等待就绪，直到 `canRunTests === true`；返回仍是 running 时再调用，不要每秒轮询；最多等 300 秒，同一种恢复动作不超过两次。
3. 用 `minecraft_test_template` 取模板（`featureType` 取 `$ARGUMENTS` 第二个参数），按用户需求改断言，不要凭空编字段。
4. `minecraft_test_start` 默认最多等待 10 秒并在同一次调用里返回 verdict；仍为 running 时用 `minecraft_test_status({waitMs:20000})` 继续等，避免连续短轮询。
5. 汇报必须写清 `verdict`、`code`、每条证据的通过情况；`INCONCLUSIVE` 一律表述为"暂时无法验证"，并说明是环境、能力还是证据不足。
6. 需要视觉确认时用 `minecraft_screenshot` 存图，并明确这是人工证据，不是自动 PASS。
