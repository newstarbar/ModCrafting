# ModCrafting Fabric for Qwen Code

当用户要求制作、复刻、还原、修改、构建或验证 Minecraft 模组、整合包或建筑结构时：

- 目标矩阵覆盖 10 个 Minecraft 里程碑 × Fabric / NeoForge / Forge（1.20.1–26.3）；默认发布与验证目标是 `fabric@1.21.4`（Mojmap 默认，可选 `mappings: "yarn"` 或 NeoForge）。
- **先建会话并开工作台**：先调用 `mod_session` 创建或恢复会话，再调用 `mod_workbench` 打开/聚焦浏览器实时可视化工作台（空目录、模组、整合包均支持，通过 SSE 实时同步）。
- **按复杂度自适应路由**：简单模组改动（1–3 个物品/方块/配方/贴图或单个自定义机制）直接进入 `fabric-mod-development`；复杂多系统模组、客户端渲染/视觉演出、复刻还原或整合包先读 `modcrafting-plan`（不要先走通用 brainstorming），确认双文件方案后再大范围动工。
- **Code-First + 查真签名**：在标准 Java 工程直接编写真实玩法与 Mixin；写代码前先用 `mod_api_lookup`（`search_symbols` / `inspect_class`）核实工程本地真实 classpath 签名，查看原版/Fabric 源码优先用 `mod_source` 并在工作台透明展示。
- **原生资产与双向反馈**：用 `mod_texture`、`mod_model`、`mod_data` 读写原生 MC 贴图/3D 模型/配方/语言；若工具结果附带 `_workbench.pendingUserActions`，优先处理用户在工作台中的修改与批注并调 `mod_session`（`ack_feedback`）。
- **整合包与建筑扩展（`--toolsets=all`）**：整合包检索与装配走 `modpack_workspace`（`mode: "discover"` 用英文能力短语且 `targetId` 放顶层，0 候选换词重试）、`modpack_quest`、`modpack_transform` 与 `mod_enhance`；建筑结构离线用 `mc_build_workspace` 编译再用 `mc_build_studio` 导入（空白工位 `size: { x, y, z }`，不用 setblock/fill 硬搭）。
- **严格三态验收**：先 `mod_validate` 再 `mod_build`；实机自动测试仅 `fabric@1.21.4` 具备内置 Observer V2（`mc_client` / `mc_observe` / `mc_test`，等待 `canRunTests === true`），其他目标构建后需人工验收。绝不把截图、桥接连通或构建成功当作玩法通过，如实区分通过、失败与暂时无法验证。
- 详细技能：`modcrafting-start`、`modcrafting-plan`、`fabric-mod-development`、`fabric-game-validation`。
