# 离线建筑工作区：BuildSpec → 结构 NBT → 游戏内工位

## 背景

`minecraft_build_studio` 已经能开空白工位、commit 和 apply，但 `open` 只接受绝对 `structurePath` 或 `size`，Core 里也没有任何写结构 NBT 的代码。Agent 想造一栋房子，唯一能做的是逐条 `setblock`/`fill`——慢、容易写错坐标，而且 agent pack 本来就禁止这种硬搭方式。结果是“有工位，没内容”：要么玩家自己搭，要么 Agent 违规拼方块。

本轮补上工位之前的离线一环：Agent 写紧凑的 BuildSpec，Core 在不开游戏的情况下校验、编译成原版结构 NBT、渲染预览图并保存，再把 `structurePath` 交给建筑工作室。

## 关键决策

- **BuildSpec 是声明式、可确定性编译的**：调色板符号 + 11 种操作（`box`/`line`/`cylinder`/`sphere`/`dome`/`roof`/`carve`/`layers`/`blocks`/`replace`/`mirror`）。同一 spec 总是编译出字节一致的 NBT，`sha256` 才能当作 revision，冲突检查才有意义。
- **不开游戏也能走完设计循环**：`template`/`validate`/`compile`/`preview` 不需要 `projectPath`，Agent 在写代码或启动游戏之前就能把体量、屋顶和配色定下来。只有 `list`/`read`/`save` 需要工程，用于解析 `minecraft-data` 并写入 `.modcrafting/builds/`。
- **校验分三层，错误不抛异常**：schema（严格模式）→ 方块状态是否存在于目标版本的 `minecraft-data` → 设计检查。没有工程时跳过状态检查并明确返回 `blockStatesChecked: false`，不假装查过。
- **设计检查针对“业余感”而不是几何合法性**：`NO_ROOF`、`FLAT_WALL`、`PALETTE_NOISE`、`FLOATING`、`GRAVITY_UNSUPPORTED`、`UNSUPPORTED` 都带中文 `fix`，直接告诉 Agent 下一步改什么。它们是警告，不阻塞保存。
- **屋顶由生成器负责，不靠 Agent 手算台阶**：`roof` 支持 gable/hip/flat、`ridge`、`overhang`、`parapet`、`ends`。`facing` 的语义按原版台阶模型核对——它表示楼梯抬高的一侧，也就是上升方向；只写到有 `facing` 属性的方块上，避免给整块方块写出游戏拒绝的状态。
- **两格高方块自动补齐**：门、床、高植物只放一半时，由同一调色板符号补出另一半。`box` 也走同一条修正路径，因为 Agent 大多用 box 开门洞。
- **预览是本地 CPU 渲染**：iso/top/front/side/sheet 五种视图，纹理从本地客户端缓存读取；缺失时按方块名推断颜色并标记 `textured: false`。不联网、不调用图像模型，PNG 编码器复用 `voxel-png.ts`。
- **保存是事务性的**：`spec.json` 先写、`structure.nbt` 后写，各自原子替换；中途崩溃时 `read` 会报哈希不一致，而不是悄悄给出旧几何。

## 实现

- **Core**：新增 `build-spec.ts`（schema、方块状态解析/格式化、求值器、设计检查、ASCII 视图）、`structure-nbt.ts`（原版结构 NBT 读写，`DataVersion=4189`，按调色板序输出）、`build-preview.ts`（确定性 PNG 渲染与纹理缓存）、`build-workspace.ts`（八个动作、revision 检查、路径安全）。
- **MCP**：新增 `fabric_build_workspace`（47 个工具），描述里写明 template → validate → preview → save → `minecraft_build_studio open` 的完整链路。
- **技能与 agent pack**：`modcrafting-plan` §3.5、`fabric-mod-development`、`modcrafting-start`、Gemini/Qwen/Kiro 入口都改为“先用 `fabric_build_workspace` 离线编译结构，再进工作室”，空白工位只留给玩家手工搭建。
- **文档**：`docs/core-contracts.md` 补工具数与工作区契约，`docs/architecture.md` 补离线建筑一节，`docs/qoder-user-guide.md` 工具数 46 → 47。

## 验证

- `pnpm run plugin:typecheck` 通过。
- 新增 `scripts/test/harness-build-workspace.test.ts` 16 项，覆盖 schema 严格性与错误路径、方块状态规范化、gable/hip 几何与楼梯 `facing`、门自动补上半、`mirror`/`replace` 确定性、设计检查、NBT 往返与字节一致、模板无工程可用、validate/compile/preview 几何一致、非法 spec 返回 issues、保存 revision 冲突、路径逃逸、已有结构文件预览。
- 全量 `pnpm test` 544/544 通过。
- `pnpm run plugin:stage` + `pnpm run plugin:smoke` 通过（47 工具、协议、隔离、`plan: PASS`）。
- 随包 `EXAMPLE`（13×12×13 石基木墙小屋）编译 1029 个方块，设计检查只剩一条 `FLAT_WALL`（11×3）提示——刻意保留，作为 Agent 需要继续改进的真实示例。

## 边界

- 只写原版结构 NBT；带方块实体的内容（箱子内容、告示牌文字）没有 `nbt` 入口，暂不支持。
- 纹理预览依赖本地客户端缓存；未准备 minecraft-data 时方块状态只做格式校验，不校验 id/属性是否存在。
- 保存后仍需真实游戏内 `open` → `commit` → `apply` 才能看到效果；本轮的验证全部是离线编译与单测，没有跑真实 Minecraft。
- 浏览器工作台仍没有建筑面板，空间预览只在 Minecraft 里发生。

触发：大功能自动归档。
