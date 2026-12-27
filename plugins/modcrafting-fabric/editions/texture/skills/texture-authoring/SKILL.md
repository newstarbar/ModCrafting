---
name: texture-authoring
description: Standalone Minecraft mod texture authoring workflow using `texture_workbench` and `mod_texture` (`list`, `read`, `synthesize`, `prompt`, `import`, `preview`, `save`) strictly scoped to `assets/<modid>/textures/`. Use when creating or editing pixel-art item/block/GUI/entity textures without building or modifying code; for full mod coding or gameplay testing use the full ModCrafting plugin.
---

# ModCrafting 贴图工作台

这个插件只处理贴图，不会修改 Java 代码、配方、模型、语言或构建配置。

## 1. 打开可视化贴图工作台

调用 `texture_workbench`（传已有 Fabric 工程目录 `projectPath`），返回只含贴图页面的本地工作台链接，支持逐像素绘制与 AI 图生像素流水线。

## 2. 读写与冲突安全（`mod_texture`）

- `list`：列出 `assets/<modid>/textures/` 下的全部 PNG。
- `read`：读取指定 `texturePath`（如 `item/ruby_sword`）及 `revision`。
- `save`：写入 PNG/RGBA 像素，或提交候选图（带 `candidateId` + `previewRevision`），必须传上次读取的 `expectedRevision`（新建传 `null`）。
- 遇到 `TEXTURE_CONFLICT` 时先重新 `read` 获取最新 revision，再决定合并或重绘，绝不盲覆盖。

## 3. 两种生成路径

- **无图像模型 / 手持工具图标（推荐 `synthesize`）**：调用 `mod_texture`（`action: "synthesize"`, `textureId: "<modid>:item/<name>"`, `archetype`, `material`, 可选 `size: 16|32|64`），直接生成带描边与 3–5 阶明暗的候选图，再用返回的 `candidateId` + `previewRevision` + `expectedRevision` 调 `save` 写盘。
- **外部 AI 图生像素**：先 `prompt` 取提示词规范 → 宿主图像模型出图 → `import` 入候选 → `preview` 调参与查看质检 → `save` 写入工程。

## 4. 边界说明

保存仅表示 PNG 已写入贴图目录；本独立版不构建工程、不绑定物品定义、也不在游戏里实测，需要完整开发闭环时请使用完整版 ModCrafting。
