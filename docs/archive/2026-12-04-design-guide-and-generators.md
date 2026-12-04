# 设计规范与参数化生成器：把 AI 建筑的下限和上限一起抬起来

## 背景

离线建筑工作区（[2026-12-03](./2026-12-03-offline-build-workspace.md)）已经能把 BuildSpec 编译成结构 NBT，Agent 的循环从“赌 setblock 写对”变成“写 spec → 校验 → 预览”。但两件事仍然缺：

- 设计检查只覆盖机械问题（缺屋顶、悬空、平墙、胡椒盐）。真正让建筑“看起来业余”的比例问题——没有台基、屋顶压得太扁、层高只有 2 格、窗户差一格——没有规则。
- 让 LLM 从零想建筑，结果永远是一个盒子加一扇门。它需要的不是更多自由度，而是一个正确的起点。

这一阶段补上这两块：一份可执行的设计规范，和六个参数化生成器。

## 关键决策

- **生成器输出 BuildOp，不是另一套几何引擎**。`generate` 返回的就是 Agent 手写的那套 spec（palette + ops），所以产物可读、可改、可删掉烟囱、可以在后面接自己的 ops。没有隐藏的编译步骤，也没有第二套坐标约定。
- **生成器必须自己通过 lint**。测试对每个生成器断言 `lintBuild` 返回空数组。这条约束让“生成器是正确起点”变成可验证的事实，而不是承诺；它也当场暴露了 lint 自身的三个 bug（见下）。
- **设计规范放进工具返回值，不只是一份文档**。`template` 现在同时返回 `guide`（观察顺序、六条比例规则、七条“业余错误 → 专家修法”）和 `paletteLegend`。Agent 在同一轮上下文里就能读到，不必先想起来去翻文件。
- **平墙只统计朝向外部空气的面**。这是本轮最重要的 lint 修复：原来的实现把空心墙的内表面也算作立面，导致 Agent 在外面加柱梁之后提示仍然存在——一条永远修不掉的警告比没有警告更糟。
- **FLOATING 对“片段”闭嘴**。整份 spec 都在 y>0 时，它显然是要合并进更大建筑的一块屋顶或一段立面，此时“全部悬空”不是可执行的建议。
- **NO_ROOF 只在“围合墙体 + 无屋顶操作”时触发**。几何判断“顶部是否敞开”会把拱门（墙上的洞）、城墙（露天步道）、圆锥塔都误判成缺屋顶；宁可在 `layers` 手搭的壳体上漏报，也不要在这些正确形态上误报。
- **窗户只报“差 1–2 格”**。差一层楼是刻意的，单面一支箭窗是设计选择；真正的缺陷是同一面墙上两个窗底错开一两格。判断按 2D 连通的玻璃团块做，所以 2×2 的窗是一扇窗而不是四个错误。

## 实现

- **`packages/modcrafting-core/src/build-guide.ts`**：`BUILD_GUIDE`（order / rules / amateur / workflow）与 `GENERATOR_HINTS`。
- **`packages/modcrafting-core/src/build-generators.ts`**：`generatorSchema`（六个生成器的参数与范围）、`generateBuild()`、`PALETTE_LEGEND`。四种材质风格（medieval / rustic / classic / modern）各有一套调色板。生成器尺寸超限时抛出可读错误，而不是等到 schema 报坐标越界。
- **`build-spec.ts`**：
  - 新增 `NO_PLINTH`、`ROOF_SHALLOW`、`LOW_STOREY`、`WINDOW_MISALIGNED`，只在“建筑形状”（有 roof 或有 hollow/walls 的 box）上评估。
  - `findFlatWall` 增加外部空气判定（`outsideAir` 洪泛）与方块类型匹配。
  - `NO_ROOF` 改为几何判断 `isOpenTopped`，并用“存在围合壳体”做前置条件。
  - `FLOATING` 在 `lowestOccupiedY > 0` 时不报。
  - `strayWindowCount` 改为按立面 + 2D 连通团块统计。
- **`build-workspace.ts`**：新增 `generate` 动作；`template` 返回生成器清单、调色板含义与设计指南。
- **MCP / 技能**：`fabric_build_workspace` 描述改为“先 generate，再 validate，警告清零再 save”；`fabric-mod-development` 与 `modcrafting-plan` §3.5 同步。

## 验证

- `pnpm run plugin:typecheck` 通过。
- `scripts/test/harness-build-workspace.test.ts` 20 项通过（新增 4 项）：每个生成器都“有效 + 零警告 + 确定性”、参数范围与拒绝、`template` 暴露生成器与指南、比例检查与片段豁免、柱梁让平墙提示消失。
- 全量 `pnpm test` 549 项通过。
- 六个生成器的实际产物：cottage 559 块、tower 848、cone 924、wall 372、arch 108、roof 230，全部零设计警告。

## 边界

- 生成器是固定造型的参数化模板，不是程序化生成算法：同一个参数组合永远得到同一栋房子。想要变化需要组合多个生成器或手工加 ops。
- 材质风格只换调色板，不换造型；modern 风格仍然沿用坡屋顶生成器（除非把 `roof` 设为 `flat`）。
- 比例规则是启发式：`ROOF_SHALLOW` 以“抬高不足墙高 1/3”为界，对刻意做低矮的乡土建筑会误报，此时应当忽略该警告而不是改建筑。
- 仍未在真实 Minecraft 中打开、commit、apply 验证；本轮全部是离线编译与单测。

触发：大功能自动归档。
