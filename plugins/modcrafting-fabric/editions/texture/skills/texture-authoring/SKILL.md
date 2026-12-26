---
name: texture-authoring
description: Edit Minecraft mod textures with the standalone ModCrafting texture workbench or the mod_texture tool, without building or changing any other project files.
---

# ModCrafting 贴图工作台

这个插件只处理贴图。不要假设有构建、启动游戏、修改配方、模型或物品定义的工具。

1. **打开可视化工作台**：调用 `texture_workbench`，传入已有的 Fabric 工程目录。返回的链接打开后只有贴图页面；可以逐像素编辑，也可以使用 AI 图生像素流水线。
2. **直接读写贴图**：使用 `mod_texture`：
   - `list`：列出 `assets/<modid>/textures/` 下的 PNG；
   - `read`：读取指定贴图及 revision；
   - `save`：写入像素或 PNG，必须带上次读取的 `expectedRevision` 和预览返回的 `previewRevision`；
   - 冲突时先重新 `read`，不要覆盖别人的修改。
3. **AI 图生像素**：先用宿主自己的图像模型生成 PNG，然后 `prompt` 获取提示词规范、`import` 生成候选、`preview` 调整并查看质检，最后 `save` 写入工程。
   - **手持物品优先用 `synthesize`**：传 `textureId`（`<modid>:item/<name>`）、`archetype`（sword/dagger/spear/pickaxe/axe/shovel/hoe/hammer/staff/bow/shield/potion/food/gem）、`material`（iron/diamond/amethyst/netherite/gold/...），直接得到 16/32/64 原生像素候选（左下→右上对角线、护手/头部、描边和 3–5 阶明暗），再 `save` 该 `candidateId`。完整版还可根据返回的 `heldModel` 建议在内容对象里设置 `held: { archetype, material }` 生成三维手持体素模型。
4. **只写贴图**：不要尝试修改 Java 代码、配方、语言、模型或其他文件。`mod_texture` 只接受 `assets/<modid>/textures/` 下的贴图目标，也不能把贴图绑定到物品定义。
5. **说明边界**：保存只代表 PNG 已写入；这个插件不能构建工程或在游戏里验证效果，需要时请使用完整版 ModCrafting。
