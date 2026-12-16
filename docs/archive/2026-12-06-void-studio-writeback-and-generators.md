# 2026-12-06 · 虚空工位写回与建筑生成器重构

## 问题

1. 旧 `cottage` 生成器把门放在 y=2，而室外地面在 y=0、台基两层，门口没有台阶；室内被 `hollow` 盒体自身的楼板与檐口夹成 2 格净高，且没有任何内饰。生成结果能通过当时的 lint，却是一栋进不去、住不了的空壳。
2. 生成器只有单栋小屋，缺少大型建筑群和可落地地形。
3. 虚空工位的 `commit` 只写入游戏运行目录的 outbox；`apply` 会用它，但项目 `.modcrafting/builds/<buildId>` 里的 `structure.nbt` 保持旧版本。在虚空维度里做的调整，下一位打开、回放或再次 apply 的人看不到——这正是「在虚空里改，对构建模组生效」缺的一环。

## 改动

### 生成器（`packages/modcrafting-core/src/build-generators.ts`）

- `cottage` 重写：
  - y0 单层石台基；y1 地板，走面上表面为 y2；y1..y4 四道墙，净高 3 格；y5 檐口板兼天花；y5 起坡屋顶。
  - 门下半放在 y2（与地板齐平），`completeTwoBlock` 补上半；门外两级石砖台阶从地面接到门口。
  - 窗全部落在 y3..y4 同一基准线；1 格宽、2 格高，避开门口；四角原木柱、门框原木柱。
  - 室内：床、箱子、工作台、熔炉、书架、栅栏桌腿+压力板桌面、两把楼梯椅、吊灯、地毯、盆栽；烟囱、山墙木板收口。
  - 新增调色板符号 k–w，`PALETTE_LEGEND` 同步说明。
- 新增 `manor`：46×38 石板庭院、北侧大厅（带烟囱）、东西两翼、南门墙与灯柱、水井、路径、两棵橡树；三栋建筑都按同一可入内契约生成。
- 新增 `terrain`：33–65 见方，边缘收束到 1 格；分层草地/土/石、沙岸池塘、蜿蜒小径、5 棵橡树与花；`layers` 单字符调色板，其余用 `blocks`（`mask: air`）补树冠与花。
- 地形/庄园都通过同一 `generatorSchema`、同一 lint；`pnpm run plugin:test` 558 项全绿。

### 虚空工位写回（`building-studio.ts` + `runtime.ts`）

- 新增 `adoptStudioStructure(projectPath, buildId, structurePath)`：
  - 仅当项目里存在 `.modcrafting/builds/<buildId>/spec.json` 时生效；
  - 校验 NBT 后原子替换 `structure.nbt`；
  - 删除旧的 `reveal.json`（编辑后的几何不再匹配旧操作顺序，回放自动退回自下而上）；
  - 写 `studio.json` 标记 `source: studio-commit`、sha256、方块数与尺寸；`spec.json` 保留为作者意图。
- `FabricRuntime.studioCommit` 在成功后调用它，结果以 `projectSync` 返回；同步失败以 `projectSyncError` 报告，不掩盖已成功的游戏内提交。
- `minecraft_build_studio` 的 commit 描述更新为「写 outbox 并写回项目构建」。

### 虚空维度观感

- `builder-mod` 的 `dimension_type/studio.json`：`has_skylight=false`、`effects=minecraft:the_end`，保留 `ambient_light=1.0`。全虚空、末地星空，建筑悬浮可见。

### 验证

- 真实会话：生成→保存→open 虚空工位→`setblock` 加一盏落地灯→commit。写回前后 sha256 由 `55409d6f66cd…` 变为 `98cc6be1734f…`，项目结构方块数 522→523；随后 `apply` 用的是提交后的版本，游戏里门口能看到这盏灯。
- 离线：`adoptStudioStructure` 单测式脚本验证 `structure.nbt` 替换、`reveal.json` 删除、`studio.json` 生成、`spec.json` 保留。

## 相关文件

- `packages/modcrafting-core/src/build-generators.ts`
- `packages/modcrafting-core/src/build-guide.ts`
- `packages/modcrafting-core/src/building-studio.ts`
- `packages/modcrafting-core/src/runtime.ts`
- `plugins/modcrafting-fabric/src/mcp-server.ts`
- `builder-mod/src/main/resources/data/modcrafting_builder/dimension_type/studio.json`
