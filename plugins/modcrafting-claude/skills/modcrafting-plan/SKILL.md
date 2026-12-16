---
name: modcrafting-plan
description: Adaptive planning skill for complex Minecraft mods, gameplay remakes, and modpacks. Intercepts generic brainstorming before coding/scaffolding and produces crisp user + agent plans visible live in the workbench.
---

# ModCrafting 规划指南（复杂模组 / 复刻还原 / 整合包）

> 当用户要求制作复杂多系统模组、**整合包**，或**复刻**/**还原**其他游戏的完整玩法时，**不要先走通用 brainstorming**，改为直接按本技能收敛方案；**用户确认方案前**不建大工程、不批量写代码、不装模组。
> 对于简单单点需求（如加 1 把自定义剑或 1 个配方），直接跳过繁琐规划进入 `fabric-mod-development`。

## 1. 启动动作（先开工作台，再做调研）

1. 调用 `mod_session` 创建会话并调用 `mod_workbench`（空目录/整合包目录均可直接打开，浏览器会自动监听 `.modcrafting/plan.md` 变更）。
2. 如为整合包需求（启用 `--toolsets=pack` 或目录含 `pack.json`），先用 `modpack_workspace`（`mode: "discover"`，检索词必须用英文能力短语且 `targetId` 放顶层）评估现成模组覆盖度，并规划通用 QoL/性能**底座包**（`mode: "baseline"`）。
3. 已有工程或参考实现时，先做**源码复盘**（`mod_project` `action: "scan"` + 读真实文件），用**需求 × 源码证据**对照表确认已有能力与缺口，绝不凭空假设。

## 2. 双文件方案输出（浏览器工作台实时渲染）

在工程 `.modcrafting/` 下生成两份精炼文档（拒绝冗长模板与空话，**不写“待定”**占位，不确定处直接给出推荐默认值并标明待确认选项）：

1. **用户版 `.modcrafting/plan.md`**（面向玩家/作者，讲清楚**玩家能玩到什么**）：
   - 核心玩法循环与目标版本/加载器（默认 Fabric 1.21.4 Mojmap，或 NeoForge 1.21.4）。
   - **垂直切片**里程碑（按可玩闭环分批**迭代**，而非“**边做边想**”式无序堆砌），明确本轮**内容冻结**边界与**决策日志**。
   - 整合包场景必须列出**模组总清单**（含来源、**前置依赖**、**客户端/服务端**侧、**许可证**与冲突处置）及底座包选择。
2. **Agent 版 `.modcrafting/plan.agent.md`**（面向执行，短平快）：
   - 架构拆分：包路径、共享注册类（`ModItems`/`ModBlocks`/`ModBlockEntities`/`ModCreativeTabs`）、客户端渲染、网络包与 Mixin 清单。
   - 资源与数据清单：原生贴图、3D JSON 模型/Blockstate、1.21.4 `items/*.json`、配方与中英语言键。
   - **测试矩阵**：逐项标明离线编译校验、无头 GameTest 或 Observer V2 实机断言（及需人工截图验收的视觉项）。

## 3. 交表前自检与确认

在请用户确认前自检：
- 每条需求都有明确 MC 机制落地路径（优先原版数据/配方/战利品表/标准 Java API，避免无必要 Mixin）；
- 架构按垂直切片组织，第一刀就能编译进游戏玩到核心机制；
- 无“待定”项，整合包清单写齐依赖、双端与许可证；
- 提示用户可直接在浏览器工作台审阅 `.modcrafting/plan.md` 并点击“批准规划”或提交批注（批注会自动回传到 `_workbench.pendingUserActions`）。
