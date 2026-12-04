# 逐步搭建：按编译顺序回放建筑

## 背景

前两个阶段把 AI 建筑从“赌 setblock”推进到“离线写 spec → 校验 → 预览 → 编译成结构”，产物已经可以稳定交付（[2026-12-03](./2026-12-03-offline-build-workspace.md)、[2026-12-04](./2026-12-04-design-guide-and-generators.md)）。但建筑进入游戏的方式仍然是一次性 `apply`：方块瞬间出现，玩家看不到它怎么长起来，也没法在工作台里先看一遍。

“可视化地看 AI 一步步搭”不能做成装饰性的淡入：如果顺序只是按坐标自下而上，那它和建筑本身的构造过程无关，看到的是渐显动画而不是搭建。真正有意义的是**按 Agent 写 spec 时的操作顺序**放方块——先台基，再墙体，再屋顶，最后门窗。

## 关键决策

- **顺序在编译期盖章，不在渲染时猜**。`evaluateBuild` 给每个格子记下第一次被写入的序号（`EvaluatedBuild.order`，1 起始），并按 op 汇总出 `steps`。`replace` 只改材质、不改变它何时出现；`mirror` 视为新写入；`carve` 把格子连同序号一起清掉。这样“回放顺序”就是编译的副产物，和 spec 一一对应。
- **顺序随结构文件走，但可以失效**。`save` 把 `{version, size, order, steps}` 写成 `reveal.json` 放在 `structure.nbt` 旁边。builder mod 看不到 spec，只能看到 NBT；它只在 `reveal.json` **恰好列出结构的全部坐标且无重复**时才采信，否则退回 y→z→x 自下而上。这让一份过期或残缺的 sidecar 变成无害的降级，而不是把方块放到不存在的坐标上。
- **回放可被打断、也可撤销**。回放任务跑在服务端 tick 上，每 tick 放 `blocksPerTick` 块；`revealMs` 只是换算成每 tick 预算的便捷参数。`open`/`undo`/`clear`/再次 `apply`/关服都会取消进行中的回放，撤销快照在回放开始前已拍好，所以中途撤销能完整还原。
- **工作台回放不引入新依赖**。`three` 的 `InstancedMesh` 每个调色板条目一个实例网格，用 `mesh.count` 表示“已显形前缀”，因此回放只是改一个整数，不是每帧重建几何。没有引入 deepslate 之类的方块渲染库。
- **纹理只从本地缓存读，且只内联在这一个响应里**。`build_replay` 用和 PNG 预览同一套候选文件名规则从玩家自己的客户端 jar 缓存取 16px 贴图，缺失时退回平均色；贴图不写进工程、插件或仓库。
- **不新增 MCP 工具**。工具数保持 47：游戏内能力挂在 `minecraft_build_studio` 的 `apply` 参数上，工作台能力是浏览器服务的两个只读操作。

## 实现

- **`packages/modcrafting-core/src/build-spec.ts`**：`BuildStep`、`EvaluatedBuild.order` / `steps`；`evaluateBuild` 的 `put` 路径与修正路径盖章，`carve` 清零，尾部按 `sequenceOwner` 汇总每个 op 的 `count` / `first`。
- **`packages/modcrafting-core/src/structure-nbt.ts`**：`geometricOrder()`（读回结构时的兜底顺序）、`revealOrder()`（按 `order` 输出坐标表）；`structureToBuild()` 附带几何顺序。
- **`packages/modcrafting-core/src/build-workspace.ts`**：`save` 原子写 `reveal.json` 并返回 `revealPath`；`readBuildForReplay()` 按 reveal 顺序排序方块（未知坐标排最后）、上限 100,000 块；`REPLAY_MAX_BLOCKS`。
- **`packages/modcrafting-core/src/build-preview.ts`**：`previewColorResolver()` 与 `previewBlockTexture()` 公开给回放复用，后者返回 `Uint8ClampedArray`。
- **`packages/modcrafting-core/src/building-studio.ts`**：`prepareStudioInbox` 连同结构复制同目录的 `reveal.json`（普通文件、≤32MB、合法 JSON），源没有时删掉 inbox 里的旧文件。
- **`builder-mod`**：
  - 新增 `StudioReveal.java`（纯 Java、无 Minecraft 类型，可像 `StudioSize`/`StudioSource` 一样用探针测试）：`order()`、`parseOrder()`、`ticks()`。
  - `StudioFiles.readReveal()` 读结构旁的 sidecar。
  - `StudioManager`：`apply` 接受 `StudioRevealOptions`，`advanceReveal()` 在 tick 上推进，`statusLocked()` 报告 `reveal` 进度，`cancelReveal()` 被所有写操作调用；方块放置走 `setBlockState` + `BlockEntity.createFromNbt`（`readNbt` 是 protected，不能直接调）。
  - `BuilderHttpServer`：`revealOptions()` 校验 `revealMs` 50–600000、`blocksPerTick` 1–4096。
- **`packages/modcrafting-core/src/runtime.ts`**：`studioApply` 接受 `reveal` 并转成 builder 请求。
- **`plugins/modcrafting-fabric/src/mcp-server.ts`**：`minecraft_build_studio` 新增 `reveal` / `revealMs` / `blocksPerTick`，描述说明 `status` 里的 `reveal.progress`。
- **`plugins/modcrafting-fabric/src/browser-server.ts`**：`builds` 与 `build_replay` 两个操作。
- **工作台**：`panels.ts` 新增 `replay`；`registry.ts` 的 `搭建回放`；`BuildReplayPanel.tsx`（播放/暂停/下一步/进度/速度/按操作停/操作芯片）与 `ReplayCanvas.tsx`（InstancedMesh + 客户端纹理）；`view.css` 的 `.replay-*`；`revisions.ts` 把 `.modcrafting/builds` 纳入 workspace 指纹，新保存的建筑无需等其它变更就能刷新。

## 验证

- `JAVA_HOME="C:/Program Files/Java/jdk-21" ./gradlew.bat compileJava --offline --no-daemon` 成功。
- `pnpm run typecheck`（plugin / widget / view）通过。
- `harness-build-workspace.test.ts` 24 项通过（新增 4 项）：顺序按 op 而非几何、覆盖与挖空不重排、`save` 写 `reveal.json` 且 `read` 返回路径、缺 sidecar 时回退几何顺序。
- `harness-building-studio.test.ts` 10 项通过（新增 1 项）：显式顺序优先、几何兜底 `1,0,0;0,0,1;2,0,1;0,1,0`、过期/过短/重复的顺序回退。
- `harness-browser-view.test.ts` 10 项通过（新增 1 项）：`builds` 列出建筑、`build_replay` 返回顺序与客户端纹理、缺纹理退回颜色、未知 id 与穿越 id 被拒。
- `harness-panel-registry.test.ts` 20 项通过（新增 1 项）：回放面板挂载且由共享 id 列表驱动。
- 全量 `pnpm test` 556 项通过（`harness-recipe-workspace` 的 fetch 端口在并行运行时偶发冲突，单独运行 5/5 通过）。

## 边界

- 回放只覆盖已保存到 `.modcrafting/builds` 的建筑；没有 `reveal.json` 的旧建筑按自下而上回放，顺序与构造无关。
- 工作台回放上限 100,000 块，超出的建筑只能在游戏内用 `apply` + `reveal` 看，或用静态 `preview`。
- 纹理取自本地客户端缓存；玩家没有准备资源时全部走平均色，回放仍可用但只有近似配色。
- 真实 Minecraft 内的 `apply` + `reveal` 与工作台面板的点击验收都未执行；本轮验证全部是编译、类型检查与单测。

触发：大功能自动归档。
