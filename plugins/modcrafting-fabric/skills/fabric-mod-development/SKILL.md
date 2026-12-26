---
name: fabric-mod-development
description: Code-First Minecraft mod engineering workflow (Fabric 1.21.4 Mojmap default + Yarn support + NeoForge 1.21.4) using local classpath API inspection, native assets, and structured build diagnostics.
---

# ModCrafting Code-First 模组开发指南

## 核心原则

1. **Code-First（源码优先，零只读悬崖）**
   - 用 `mod_project`（`action: "scaffold"`）创建工业级标准骨架：Fabric 1.21.4 默认采用 **Mojmap**（`loom.officialMojangMappings()`，与官方 Fabric Docs 及 NeoForge 100% 符号统一；如需 Yarn 传 `mappings: "yarn"`），自带共享 `ModItems`、`ModBlocks`、`ModCreativeTabs`、客户端入口与 `mixins.json`。
   - **自由编写完整真实 Java 玩法**：自定义 `Item#use`、`Block#useWithoutItem`、`BlockEntity`、`AbstractContainerMenu`/`ScreenHandler`、C2S/S2C `CustomPacketPayload`、自定义生物 AI、世界生成、事件监听与 Mixin 全部直接写进标准 Java 包；工作台通过 `mod_project`（`action: "scan"`）自动识别所有手写注册项，绝不锁死任何资产。

2. **写代码前先查真实 Classpath 签名（绝不盲猜 API）**
   - 写任何不确定的 MC / Fabric / NeoForge 类、构造器或 Mixin 前，先调 `mod_api_lookup`：
     - `action: "search_symbols"`：毫秒级检索当前工程真实映射 JAR 中的类名。
     - `action: "inspect_class"`：调用本地 `javap -p`（写 Mixin 时加 `includeDescriptors: true` 获取 `-s` 描述符）与 `-sources.jar` 返回精确签名和源码片段。
     - `action: "docs"` / `"vanilla_data"` / `"wiki"`：作为概念补充（注意校验返回里的 `mapping` 标注，以本地 classpath 签名为准）。

   - **让用户看见你在读哪里、想改什么（源码之旅）**：查看原版或 Fabric 源码时，优先用 `mod_source`，不要直接解压、grep 或读 `-sources.jar` 里的整包：
     - `action: "read"`（传当前 `sessionId`）：用 `journeyId + stationId` 读白话导览对应源码，或用 `className`（+ `member`、`memberKind`、`occurrence`）读任意类，或用工程内 `path` 读模组 Java。读源码时同时带上用户能看懂的一句 `reason`（例如“想确认右键方块最终由谁处理”），工作台会实时照亮具体类/方法和行范围。
     - 动手改变行为前先用 `action: "change"` 建一张改动卡，用 `title`、`current`（现在会怎样）、`desired`（希望变成怎样）说清意图，并尽量给出目标源码位置（`className`/`member`、`journeyId + stationId` 或模组 `path` + 行范围）和 `modFiles`。之后用同一 `changeId` 更新 `status`（`planned` → `editing` → `verifying` → `done`/`blocked`）；构建或测试启动后把真实的 `verificationJobId` 挂到卡上。
     - `status` / `search` 可查看源码是否就绪、导览故事和可用的类。源码缺失时诚实说明，只有用户接受首次下载/反编译耗时（或用户明确要求）才调用 `prepare`；不要把未准备的源码、旁证查询或计划中的改动说成已经读过、改完或验证通过。这些卡片只是进度说明，真实编辑仍走正常工具，验证结论以真实作业/报告为准。

3. **原生 Minecraft 资源与资产工作室**
   - **贴图**：使用 `mod_texture` 统一读写 `assets/<modid>/textures/{item,block,entity,gui,particle}/*.png`（支持 AI 生成图去背像素化/描边质检）。
   - **物品图标 / 手持武器**：先调用 `mod_texture` 的 `synthesize`（带 `textureId`、`archetype`、`material`、可选 `size` 16/32/64）直接生成对角线构图清晰、带描边和材质明暗的候选图，再 `save` 候选；`prompt` 也会返回同一构图规范与 `synthesis` 建议。手持物品不要只留在平面图标：在内容对象加 `held: { archetype, material }`，保存时会自动生成居中、带原版 `item/handheld` 第三人称/第一人称变换的三维体素模型（沿用 `voxel` 的编辑/编译/质检链路）。
   - **生物模型与动作**：`content` 的 entity 对象支持 `appearance.boxes` + `appearance.animations`。骨架可用人形/四足/鸟形/魔像预设，工作台“生物外观”里可一键套用预设、按主题自动绘制皮肤并添加 idle/walk/attack/use/hurt/manual 关键帧动作；`content` 的 `template` 返回 `rigPresets`、`animationPresets` 与 `animationGuide`。保存后生成的 `ContentEntity` 提供 `playAnimation("wave", 20)` / `stopAnimation()`，`swingHand` 会自动触发 attack，受伤/使用物品自动触发 hurt/use；模型由 `ContentAnimations` 直接驱动任意深度的父子关节。
   - **3D 模型与 Blockstate**：使用 `mod_model` 直接读写原生 `models/block/*.json`、`models/item/*.json` 与 `blockstates/*.json`；1.21.4 物品必须配套 `assets/<modid>/items/<name>.json`，否则游戏内显示紫黑块。
   - **配方与语言**：使用 `mod_data` 读写 `data/<modid>/recipe/*.json` 与 `assets/<modid>/lang/{zh_cn,en_us}.json`，并补齐 `scan` 提示的缺失翻译键。
   - **建筑结构**（启用 `--toolsets=build` 时）：离线用 `mc_build_workspace` 的 `template` 读取体量→屋顶四带→纵深→配色→细部的设计指南；`generate` 优先选 `cottage`/`lodge`/`pagoda`/`bridge` 等预设并改参数，`validate` 会检查平墙、缺台基、屋檐齐平、屋面同色、山墙/窗户错位等问题，`preview` 看多视图后再保存；最后用 `mc_build_studio` 导入（注意空白工位参数是对象 `size: { x, y, z }`，不是数组）。

4. **快迭代验证闭环**
   - 改完代码与资源后先跑 `mod_validate`（检查元数据、Entrypoint/Mixin 类存在性、模型/贴图/物品定义断链）。
   - 调用 `mod_build`（`action: "start"`, `task: "compileJava"` 或 `"classes"`，`waitMs: 30000`）：编译失败时直接读取返回的 `diagnostics`（含精确文件、行号、Mixin/映射纠偏提示）快速修复；交付 JAR 前跑 `task: "build"`。
   - 已有运行中客户端时：仅改资源走 `mc_client`（`action: "reload_assets"`）；改 Java 方法体走 `mc_client`（`action: "hotswap"`）秒级热替换，结构性变更（新增类/字段/Mixin）再重启客户端。
