---
name: modcrafting-start
description: Start any Minecraft mod, modpack, or structure workflow with ModCrafting: open the always-on visual workbench, route by complexity, and maintain session isolation.
---

# ModCrafting 工作流入口

接到 Minecraft 模组、整合包或结构建筑需求时，按以下精简路径推进：

1. **会话与可视化工作台（第一步）**
   - 调用 `mod_session`（`action: "create"` 或 `"resume"`）获取 `sessionId`，并在后续全部构建、游戏、测试与工作台调用中传递。
   - 立即调用 `mod_workbench`（传入 `sessionId`、目录路径与合适视图）打开实时可视化工作室：
     - 模组开发：`view: "overview"`（切贴图用 `"textures"`、3D 模型用 `"model"`、配方/语言用 `"recipe"`、实机测试用 `"game"` / `"tests"`）。
     - 整合包：`view: "pack"`（目录含 `pack.json` 自动识别）。
     - 离线建筑回放：`view: "replay"`（不要传 `"build"`，`"build"` 是 Gradle 编译页）。
   - 工作台已开启时会自动复用原标签页并通过 SSE 实时同步，无需重复开页。

2. **按需求复杂度自适应路由**
   - **单一/小型模组改动**（如新增 1–3 个物品、方块、配方、贴图或单个自定义机制）：无需繁重规划仪式，直接转入 `fabric-mod-development`（Code-First 实现 → 编译 → 验证）。
   - **复杂多系统模组或整合包**（含多维度、多机制联动、复刻/还原完整玩法、整合包选型与改造）：先读 `modcrafting-plan` 产出清晰方案并获用户确认后再动工。
   - **实机验证与热重载**：转入 `fabric-game-validation`。

3. **双向协作感知**
   - 如果工具结果包含 `_workbench.pendingUserActions`，说明用户在浏览器工作室里修改了贴图/配方/语言或提交了批注与审批，**务必优先响应用户反馈**，处理完后调用 `mod_session`（`action: "ack_feedback"`）确认。

4. **扩展工具集说明**
   - 默认 MCP 仅加载 14 个核心模组开发工具以保持上下文极简；需要整合包或建筑工作室工具时，启动参数开启 `--toolsets=all`（整合包目录含 `pack.json` 时自动激活 `pack` 工具集）。
