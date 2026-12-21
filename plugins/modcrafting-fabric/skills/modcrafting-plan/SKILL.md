---
name: modcrafting-plan
description: Adaptive plugin-exclusive Plan Mode for complex Minecraft mods (content, client rendering/cinematics/shaders/audio, Mixin systems) and modpacks. Produces interactive dual plans synced live to the workbench Plan Studio.
---

# ModCrafting 插件专属规划模式（复杂模组 / 视觉演出 / 复刻 / 整合包）

> 当用户要求制作复杂多系统模组、**客户端视觉/演出/渲染/音频模组**、**整合包**，或**复刻**/**还原**完整玩法时，**不要先走通用 brainstorming**，改为直接进入本插件规划模式；**用户批准规划前**不建大工程、不批量写代码、不装模组。
> 对于简单单点需求（如加 1 把自定义剑或 1 个配方），直接跳过规划进入 `fabric-mod-development`。

## 1. 启动动作（先开规划台，再做调研）

1. 调用 `mod_session` 创建会话，并调用 `mod_workbench`（传 `view: "plan"`，空目录/整合包/已有模组均支持，浏览器会通过 SSE 实时同步规划文档与里程碑）。
2. 如为整合包需求（启用 `--toolsets=pack` 或含 `pack.json`），先用 `modpack_workspace`（`mode: "discover"`，英文能力短语且 `targetId` 放顶层）评估现成模组覆盖度，并规划通用**底座包**（`mode: "baseline"`）。
3. 已有工程时先做**源码复盘**（`mod_project` `action: "scan"` + 读真实源码 + `mod_api_lookup` 核实 classpath 签名）；查看原版/Fabric 源码优先用 `mod_source`（`read` 带 `sessionId` 与一句通俗 `reason`，工作台会同步显示你读到的具体位置）。确定要改哪些行为后，用 `mod_source` 的 `change` 写清当前行为与期望行为，让用户能在「源码之旅 · 现场」看懂方案准备改什么，再用**需求 × 源码证据**确认现状与缺口，绝不凭空假设。

## 2. 按模组原型选择落地方案（拒绝一刀切）

- **内容/玩法模组**（物品/方块/机制/生物）：优先标准注册与原版数据驱动，辅以真实 Java 玩法逻辑。
- **客户端渲染 / 相机 / 电影演出 / 着色器 / 音频模组**：**直接走纯 Java + Mixin + 原生着色器/高清视觉资产/OGG 音频主干路径**，绝不把核心画质、后处理、字体与运镜推迟到“阶段 3”凑合交付；测试配置必须预设真实地形（`terrain: "normal"` 或真实存档）、高分辨率（`1600×900` / `1920×1080`）、`volumePercent: 100`、`hideObserverHud: true`。

## 3. 双文件交互规划（使用 `mod_plan` 写入并实时同步）

使用 `mod_plan`（`action: "write"`）在 `.modcrafting/` 下写入并维护两份文档（拒绝空话与“待定”占位，不确定处直接给出推荐默认值并列明拍板点；用标准 Markdown `- [ ]` 复选框列明里程碑以便工作台勾选追踪）：

1. **用户版 `.modcrafting/plan.md`**（`doc: "user"`，面向玩家/作者）：
   - 玩家实际能玩到/看到的体验与目标版本/加载器（默认 Fabric 1.21.4 Mojmap，或 NeoForge 1.21.4）。
   - **垂直切片**里程碑（`- [ ]` 复选框格式，每刀可运行可验收）、本轮**内容冻结**边界、默认值拍板表与**决策日志**。
   - 整合包场景列出**模组总清单**（来源、**前置依赖**、**客户端/服务端**侧、**许可证**与冲突处置）及底座包选择。
2. **Agent 版 `.modcrafting/plan.agent.md`**（`doc: "agent"`，面向执行）：
   - 架构与代码落点（包路径、注册类、渲染/相机/着色器/音频模块、Mixin 目标类与方法描述符、资源清单）。
   - **测试矩阵**：逐项标明编译校验、无头 GameTest、Observer V2 实机断言，或视觉类 `mc_observe`（`capture_sequence` `mode:"ticks"` 按 tick 帧序列 / `mode:"frames"` 实时全帧录制 + 干净截图 + 音频试听）人工验收项。

## 4. 审阅、批注与确认闭环

- 交表前确认：无“待定”项、第一刀可直出核心体验（视觉模组首版即达标）、`plan.md` 与 `plan.agent.md` 一致。
- 提示用户在浏览器工作台「**规划**」面板（`view: "plan"`）审阅渲染后的方案、勾选/增改里程碑、对具体章节添加批注或点击「**批准规划**」。
- 用户批注会自动进入 `_workbench.pendingUserActions` 并持久化在 `.modcrafting/plan-meta.json`；处理完批注后调用 `mod_plan`（`action: "resolve_comment"`）与 `mod_session`（`action: "ack_feedback"`）闭环。
