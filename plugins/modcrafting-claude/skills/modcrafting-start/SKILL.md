---
name: modcrafting-start
description: Entrypoint for any Minecraft mod, modpack (整合包), or structure building task with ModCrafting — initializes isolated session, opens the always-on visual workbench, runs environment preflight, and routes by complexity. Use whenever the user asks to create, edit, port, inspect, build, or test a Minecraft mod or modpack; skip for pure non-Minecraft software tasks.
---

# ModCrafting 工作流入口

接到 Minecraft 模组、整合包或结构建筑需求时，按以下路径推进：

## 1. 会话、环境与可视化工作台（第一步）

1. **显式建会话**：调用 `mod_session`（新任务 `action: "create"`，继续旧任务 `action: "resume"`）拿到 `sessionId`，后续全部构建、客户端、控制、观测、测试与工作台调用都必须传这个 `sessionId`。
   - 过程回放按真实用户 Prompt 计轮：Claude Code（官方插件或 CLI 安装）已通过 `UserPromptSubmit` 钩子自动记录；其他宿主或钩子未触发时，每次收到用户的新任务消息（含首条）都调用 `mod_session`（`action: "prompt"`）并原样传入 `prompt`，不要改写或补写不存在的用户消息。
2. **立即打开实时工作台**：调用 `mod_workbench`（传 `sessionId`、工程或空目录路径与视图）：
   - 模组开发：`view: "overview"`（规划用 `"plan"`、贴图用 `"textures"`、3D 模型用 `"model"`、配方/语言用 `"recipe"`、源码之旅用 `"source"`、运行与测试用 `"game"` / `"tests"`）。
   - 整合包：`view: "pack"`（省略 `view` 且目录含 `pack.json` 时自动选中）。
   - 建筑结构回放：`view: "replay"`（不要传 `"build"`，`"build"` 是 Gradle 编译页）。
   - 已打开的浏览器标签页会通过 SSE 自动复用与跳转，不会重复开页。
3. **环境预检**：首次构建或用户反馈环境异常时，调用 `mod_environment`（`action: "status"`）检查 JDK 21、Gradle 缓存盘与离线知识资产；缺少 JDK 时用 `toolchain_scan` + `toolchain_write` 配置，不要让用户重启宿主。

## 2. 按复杂度自适应路由

| 需求类型 | 推荐入口 | 说明 |
| --- | --- | --- |
| 单一/小型模组改动（1–3 个物品、方块、配方、贴图或单个自定义机制） | 直接进入 `fabric-mod-development` | 跳过繁重规划仪式，Code-First 实现 → 编译 → 验证 |
| 复杂多系统模组、视觉/渲染/演出/音频模组、玩法复刻/还原、整合包 | 先读 `modcrafting-plan` | 禁用通用 brainstorming，双文件方案经用户批准后再大范围动工 |
| 实机启动、热重载、JDWP 热替换、动态录屏、GameTest 验收 | 进入 `fabric-game-validation` | 等待 `canRunTests === true`，严格输出三态结论 |

## 3. 双向协作与新手友好表达

- **优先响应浏览器反馈**：若任意工具返回 `_workbench.pendingUserActions`，说明用户在工作台里改了贴图/模型/语言/配方或留了规划批注与审批，**立即优先响应**，处理完调用 `mod_session`（`action: "ack_feedback"`）确认。
- **人话优先**：面向新手先说清「发生了什么、现在能做什么、下一步怎么做」，再给 1 条具体建议；内部工具名、JSON 字段与错误码仅留在诊断详情里，不直接甩给用户。
- **扩展工具集**：默认 MCP 注册 16 个核心模组开发工具以保持上下文精简；需要整合包（`modpack_workspace` / `modpack_quest` / `modpack_transform` / `mod_enhance`）或建筑工作室（`mc_build_workspace` / `mc_build_studio`）时，用 `--toolsets=all` 开启（目录含 `pack.json` 时自动激活 `pack`）。
