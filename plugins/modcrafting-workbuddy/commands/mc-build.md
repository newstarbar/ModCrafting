---
description: "打包当前模组并解释结果。"
argument-hint: "[工程绝对路径] [gradle 任务，默认 build]"
---

按 `fabric-mod-development` 的构建约定执行。

1. 创建或恢复本任务的 `sessionId`（`mod_session`）。
2. 先运行 `mod_validate`；有 error 级诊断就先修，不要带着错误构建。
3. 调用 `mod_build`（`action: "start"`，`projectPath` 取 `$ARGUMENTS` 的第一个参数，`task` 默认 `build`；只是进游戏迭代可传 `task: "classes"`，`waitMs: 30000`）。
4. 若仍为 `running`，调用 `mod_build`（`action: "status"`, `waitMs: 30000`）等待到 `completed` / `failed` / `stopped`，不要高频短轮询；优先读取结构化 `diagnostics`，按需用 `action: "log"` 分页查看原始日志，不要把整段 Gradle 输出贴给用户。
5. 汇报：产物路径、耗时、失败的首个根因与修复建议。
