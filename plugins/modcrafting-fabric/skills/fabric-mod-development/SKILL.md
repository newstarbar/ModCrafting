---
name: fabric-mod-development
description: Code-First Minecraft mod engineering workflow (Fabric 1.21.4 Mojmap default + Yarn + NeoForge 1.21.4) covering project scaffolding, real classpath API lookup, source journey transparency, native textures/models/recipes/lang, and fast compile diagnostics. Use when implementing or modifying Java mod code and assets; skip for read-only questions or pure runtime testing (use fabric-game-validation).
---

# ModCrafting Code-First 模组开发指南

## 1. Code-First 骨架与自由编码

- 用 `mod_project`（`action: "scaffold"`）生成工业级骨架：Fabric 1.21.4 默认采用 **Mojmap**（`loom.officialMojangMappings()`，与官方 Fabric Docs 及 NeoForge 符号统一；如需 Yarn 传 `mappings: "yarn"`），自带 `ModItems`、`ModBlocks`、`ModCreativeTabs`、客户端入口与 `mixins.json`。
- 直接在标准 Java 包编写完整真实玩法：自定义 `Item#use`、`Block#useWithoutItem`、`BlockEntity`、`AbstractContainerMenu`/`ScreenHandler`、C2S/S2C `CustomPacketPayload`、生物 AI、事件监听与 Mixin；工作台通过 `mod_project`（`action: "scan"`）自动索引所有手写注册项与缺失翻译键，绝不锁死任何文件。

## 2. 写代码前先查真实 Classpath（绝不盲猜 API）

- 写任何不确定的 MC / Fabric / NeoForge 类、构造器或 Mixin 前，先调 `mod_api_lookup`：
  - `action: "search_symbols"`：检索工程真实映射 JAR 中的类名。
  - `action: "inspect_class"`：本地 `javap -p` 与 `-sources.jar` 返回精确签名（写 `@Inject`/`@Redirect` Mixin 时务必加 `includeDescriptors: true` 获取 JVM 描述符）。
  - `action: "docs"` / `"vanilla_data"` / `"wiki"`：作概念与原版数据补充，符号一律以本地 classpath 签名为准。
- **源码之旅透明协作（`mod_source`）**：读原版或 Fabric 源码时用 `mod_source`（不要手动解压/grep `-sources.jar`）：
  - `action: "read"`（带 `sessionId` + 通俗 `reason`）：按 `journeyId + stationId`、`className`（+ `member`）或模组内 `path` 阅读，工作台实时照亮行范围。
  - 改行为前先用 `action: "change"` 建改动卡（`title`、`current`、`desired`、目标位置、`modFiles`），随进度用同一 `changeId` 更新 `status`（`planned` → `editing` → `verifying` → `done`/`blocked`）并挂上真实 `verificationJobId`。
  - 源码未准备时如实说明，仅在用户接受首次耗时（或明确要求）后再调用 `action: "prepare"`。

## 3. 原生资源与资产工作流

- **贴图（`mod_texture`）**：统一读写 `assets/<modid>/textures/{item,block,entity,gui,particle}/*.png`。
  - **手绘/像素物品图标（无图像模型时优先）**：先 `action: "synthesize"`（传 `textureId: "<modid>:item/<name>"`、`archetype`、`material`、可选 `size: 16|32|64`）生成对角线清晰、带描边和明暗的候选图，再用返回的 `candidateId` + `previewRevision` + `expectedRevision: null`（新建）调 `action: "save"` 写入。
  - **外部 AI 图生像素**：`prompt` 取规范 → 宿主生成图 → `import` 入候选 → `preview` 调参与质检 → `save`（带 `candidateId`、`previewRevision`、`expectedRevision`）写盘。
- **3D 模型与 Blockstate（`mod_model`）**：读写原生 `models/block/*.json`、`models/item/*.json` 与 `blockstates/*.json`；**Minecraft 1.21.4+ 每个物品必须配套 `assets/<modid>/items/<name>.json`**，否则游戏内显示紫黑丢失贴图。
- **配方与语言（`mod_data`）**：读写 `data/<modid>/recipe/*.json` 与 `assets/<modid>/lang/{zh_cn,en_us}.json`，每次保存必带上次读取的 `expectedRevision` / `expectedRevisions`。
- **离线建筑结构（启用 `--toolsets=build` 时）**：用 `mc_build_workspace` 的 `template` 读设计规范 → `generate` 建筑预设（`cottage`/`lodge`/`pagoda`/`bridge`/`manor` 等）→ `validate` 检查平墙/屋檐/错位 → `preview` 确认多视图 → `save`，再由 `mc_build_studio` 导入（空白工位 `size` 必须是对象 `size: { x, y, z }`，绝非数组）。

## 4. 快迭代闭环与常见错误恢复

1. 改动后先跑 `mod_validate` 修复元数据、Entrypoint/Mixin 断链、1.21.4 `items/<name>.json` 与贴图/模型缺失。
2. 调用 `mod_build`（`action: "start"`, `task: "compileJava"` 或 `"classes"`, `waitMs: 30000`）按结构化 `diagnostics` 定位根因；交付 JAR 时跑 `task: "build"`。返回 `running` 时再用 `action: "status"`（`waitMs: 30000`）等待，不要高频短轮询。
3. **常见恢复**：
   - `TEXTURE_CONFLICT` / `REVISION_CONFLICT` → 先 `read` 获取最新 revision 合并后再保存，禁止盲覆盖。
   - `HOTSWAP_SCHEMA_CHANGED` → 修改了类结构/字段/Mixin，执行 `mc_client(stop)` → `mod_build(classes)` → `mc_client(run)`。
   - 仅改资源/配方/语言且客户端运行中 → `mc_client(action: "reload_assets")`；仅改 Java 方法体 → `mc_client(action: "hotswap")`。
