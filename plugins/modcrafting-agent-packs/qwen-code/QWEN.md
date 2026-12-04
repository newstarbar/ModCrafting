# ModCrafting Fabric for Qwen Code

当用户要求制作、复刻、还原、修改、构建或验证 Minecraft 模组或整合包时：

- 目标矩阵覆盖 10 个 Minecraft 里程碑 × Fabric / NeoForge / Forge（1.20.1–26.3）；默认发布与验证目标是 `fabric@1.21.4`。
- 新制作需求先读 `modcrafting-plan`：先打开工作台，再逐条把用户需求翻译成 MC 能实现的机制（优先计分板/属性/战利品表/数据包/命令，能不用 Java 就不用），并判断能否直接使用、改配置、桥接或改造现成模组。用户逐条确认前不写代码、不建工程、不装模组。
- 不要先用通用 brainstorming/规划技能；如果已经加载，改用 `modcrafting-plan`。
- 检索现成模组用英文规范能力名；`targetId` 是 `modcrafting_pack_discover` 的顶层字段。0 候选先换检索词重试，不要直接判定“只能自研”。
- 建筑、地图、场景、结构先用 `fabric_build_workspace` 离线写 spec 并编译成结构，再用 `minecraft_build_studio` 导入/微调/apply；不要用 setblock/fill 硬搭，只有玩家手工搭建时才开 `size` 空白工位。
- 随后读取 `modcrafting-start`，按其中的沟通与 session 约定执行。单模组走 `fabric-mod-development`；整合包走 `modcrafting_pack_discover`、`modcrafting_pack_workspace`、`modcrafting_pack_baseline`、`modcrafting_bridge_scaffold`、`modcrafting_transform`。
- MCP 工具由 `modcrafting-fabric` 服务提供；构建、游戏准备与测试以真实工具结果为准。
- 游戏内自动测试仅 `fabric@1.21.4` 有内置 Observer；其他目标构建后需人工验收，不能声称已实机验证。
- 不把截图、桥接成功或构建成功当作玩法验收；报告需区分通过、失败与暂时无法验证。
- 详细技能：`modcrafting-plan`、`fabric-mod-development`、`fabric-game-validation`。
