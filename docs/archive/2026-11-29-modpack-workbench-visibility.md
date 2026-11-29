# 整合包工作台可见性修复

**归档日期**：2026-11-29
**触发方式**：主流程修复自动归档
**涉及文件数**：7（Core 1、插件 1、测试 1、文档 4）
**问题类型**：会话工作区识别缺陷

## 背景

浏览器工作台按 `workspaceKind` 过滤面板：只有 `modpack` 会话能看到整合包、发现、底座、桥接、改造和任务书面板。实际使用时，Agent 为一个已经含有 `pack.json` 的目录创建会话或打开工作台，会话仍被标成 `mod`，用户只能看到单模组面板，整合包主线在浏览器里不可见。

## 根因

1. `sessions.create` 在存在 `workspacePath` 时默认 `workspaceKind: 'mod'`，没有读取目录本身。
2. `runtime.updateSession` 先对 `projectPath` 调用 `bindProject`，把会话强制写成 `mod`；后续只在 `workspacePath` 显式传入且 `loadWorkspace` 成功时才推断类型。
3. `createPack` 只写 `pack.json`，不写 `.modcrafting/workspace.json`，所以 `loadWorkspace` 对整合包根目录会抛 `WORKSPACE_NOT_INITIALISED`，推断路径也不会触发。
4. `modcrafting_open_workbench` 只传 `projectPath`，不传 `workspaceKind`，因此成为最常见的触发入口。

## 关键决策

- **按路径识别类型**：`detectWorkspaceKind` 的优先级是显式 `.modcrafting/workspace.json` → 有效单模组工程 → 同名 `pack.json`。`pack.json` 只按文件名识别、不在这里解析，坏清单仍应打开 Pack 面板并显示可修复的错误。
- **显式优先**：创建会话或绑定新工作区时，调用方显式传入的 `workspaceKind` 覆盖推断结果；已绑定整合包的会话打开包内成员路径时仍保留整合包，不把成员路径当成新工作区。
- **成员工程不降级**：会话已绑定整合包时，对包内成员工程执行构建、启动、读取/保存测试配置，只更新 `projectPath` 和匹配的 `activeMemberId`，不把工作区改写成单模组。
- **无路径更新也复核**：会话先创建、目录后变成整合包时，下一次任意 `updateSession`（包括工作台打开时的面板/阶段更新）会重新识别并写入 `modpack`。
- **兼容旧整合包**：没有 `.modcrafting/workspace.json`、只有 `pack.json` 的包同样识别为 `modpack`；成员匹配不可用时仍保留包工作区，只是没有成员列表可校验。

## 改动清单

| 区域 | 文件 | 说明 |
| --- | --- | --- |
| Core | `packages/modcrafting-core/src/runtime.ts` | 新增 `detectWorkspaceKind` / `isInside`；`createSession` 与 `updateSession` 按路径推断；新增 `bindProjectPath`，构建/启动/测试配置不再把整合包成员降级为单模组 |
| 插件 | `plugins/modcrafting-fabric/src/mcp-server.ts` | `modcrafting_open_workbench` 说明补充整合包根目录自动识别 |
| 测试 | `scripts/test/harness-plugin-runtime.test.ts` | 覆盖整合包根会话、后建包纠正、成员工程保留包、旧包无 workspace.json 四种路径 |
| 文档 | `docs/browser-view.md` | 记录自动识别和成员工程行为 |
| 文档 | `docs/archive/README.md`、本文件 | 归档本次修复 |

## 验证方式

- 定向回归：`harness-plugin-runtime`、`harness-workspace`、`harness-browser-view`、`harness-pack-actions` 共 **37/37 通过**。
- 全量回归：`pnpm test` **402/402 通过**（此前 398，新增 4 项）。
- `pnpm run typecheck`：plugin、widget、view 三段通过。
- `pnpm run plugin:smoke`：43 个工具、43 条 annotations、3 张 UI 卡片，`plan: PASS`，`realGame: not run`。
- 未执行：真实 Qoder/宿主内的浏览器点击验收；真实整合包成员构建与实机启动。

## 边界与后续

- 浏览器仍没有成员切换器；本修复只保证会话已绑定整合包时，成员路径不会把工作台降级。成员级浏览仍依赖 Agent 设置 `activeMemberId` 或后续 UI。
- 直接打开工作台、手动输入整合包路径的路径仍要求会话已有该路径；没有路径的本地引导会话不会仅凭输入框识别整合包。
- 面板数据仍不是推送式刷新；本修复只解决“面板是否出现”，不改变“面板内容何时更新”。
- 新增 `pack.json` 识别只影响会话类型，不改变 `loadWorkspace` 对未初始化整合包的拒绝语义。

## 经验教训

- **默认值就是契约**：`workspaceKind: 'mod'` 的默认值在单模组时代合理，进入整合包主线后就变成了隐藏面板的根因。
- **类型应从绑定对象推断，而不是从调用顺序推断**：先 `bindProject` 再尝试 `loadWorkspace`，会在第一步就把正确答案覆盖掉。
- **成员工程是包的子对象**：任何“打开一个工程路径”的工具都应先判断它是否属于当前包，而不是无条件重绑会话。
