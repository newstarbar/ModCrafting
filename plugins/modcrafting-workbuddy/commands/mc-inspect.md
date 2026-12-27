---
description: "检查工程与环境，给出能不能开始开发的结论。"
argument-hint: "[工程绝对路径]"
---

按 `modcrafting-plan` 与 `modcrafting-start` 的沟通约定执行，不写任何文件。如果用户提出的是新制作、复刻、还原或整合包需求，先说明会按 `modcrafting-plan` 确认需求与方案；本命令只做检查，不替用户做方案。

1. 调用 `mod_environment`（`action: "status"`），`projectPath` 取 `$ARGUMENTS`（为空则不传）。
2. 如果工程存在，再调用 `mod_project`（`action: "inspect"`）；如果 `mod_validate` 有明显错误，一并列出。
3. 输出三段：**现在能做什么** / **缺什么（JDK 21、Gradle Wrapper、资源、版本）** / **下一步一条具体建议**。
4. 只读：不要建工程、不要下载资源、不要启动游戏。
