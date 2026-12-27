---
description: "跑一次确定性玩法测试并给出结论。"
argument-hint: "[测试 id] [featureType]"
---

按 `fabric-game-validation` 的验收边界执行。

1. 用 `mod_session` 恢复本任务 `sessionId`，确认工程已构建成功。
2. 需要看画面、GUI 或客户端状态时，用 `mc_client`（`action: "run"`）启动客户端，再用 `mc_client`（`action: "status"`, `waitMs: 25000`, `brief: true`）等待直到 `canRunTests === true`；仍为 running 时继续等待，不要每秒轮询；最多等 300 秒，同一种恢复动作不超过两次。纯服务端验证可不启动客户端。
3. 用 `mc_test`（`action: "template"`，`featureType` 取 `$ARGUMENTS` 第二个参数）取模板，按需求修改断言，不要凭空编字段。
4. 调用 `mc_test`（`action: "start"` 或批量 `action: "batch"`，`mode` 默认 `auto`：有运行中客户端走游戏内实测，否则服务端可证用例自动走无头 GameTest；强制通道传 `live` 或 `headless`）。仍为 running 时用 `mc_test`（`action: "status"`, `waitMs: 20000`）继续等待。
5. 只改贴图、模型、语言、配方或战利品表时，用 `mc_client`（`action: "reload_assets"`）后直接重测；只改 Java 方法体可用 `action: "hotswap"`；类结构/Mixin 变更仍需重启客户端。
6. 汇报必须写清 `verdict`、`code`、每条证据的通过情况；`INCONCLUSIVE` 一律表述为"暂时无法验证"，并说明是环境、能力还是证据不足。
7. 需要视觉确认时用 `mc_observe`（`screenshot` 或 `capture_sequence`），并明确这是人工视觉证据，不是自动 PASS。
