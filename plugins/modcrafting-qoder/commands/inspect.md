---
description: 检查模组工程并打开可视化工作台。
argument-hint: 工程路径（可省略，使用当前工作目录）
---

按 `modcrafting-plan` 与 `modcrafting-start` 的沟通约定执行。如果用户提出的是新制作、复刻、还原或整合包需求，先说明会按 `modcrafting-plan` 确认需求与方案。使用 $ARGUMENTS 中的工程路径；省略时使用当前工作目录，只有无法确定时才问。调用 `mod_session`、`mod_environment`（`action: "status"`）与 `mod_project`（`action: "inspect"`）检查环境与工程，并调用 `mod_workbench` 打开同一后端的工作台；空目录先打开不带 `projectPath` 的概览页，说明可以新建模组。用普通中文简短说明当前能否开始、需要处理的实际问题和下一步，附可点击链接。不要把工具名、版本字段、JSON 或错误堆栈当成使用教程。此命令不编辑工程、不下载资料、不构建、不启动游戏、不执行 Git 操作。
