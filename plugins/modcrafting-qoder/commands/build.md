---
description: 打包当前模组并说明结果。
argument-hint: 工程路径（可省略）
---

按 `modcrafting-start` 与 `fabric-mod-development` 的沟通约定执行。优先使用 $ARGUMENTS 路径，否则使用当前工作目录。先用 `mod_session` 获取 `sessionId`，检查 `mod_environment` 与 `mod_validate`，再执行 `mod_build`（`action: "start"`, `task: "build"`, `waitMs: 30000`），返回 running 时调用 `mod_build`（`action: "status"`, `waitMs: 30000`）等待真实结束（不要连续短轮询）；任务编号不等于成功。首次下载前说明网络和实际缓存位置，遵循用户授权与宿主策略。成功后用普通中文给出模组产物位置；失败时按 `diagnostics` 解释根因与下一步，详细日志用 `action: "log"` 按需提供。不自动修改代码、启动游戏或发布。
