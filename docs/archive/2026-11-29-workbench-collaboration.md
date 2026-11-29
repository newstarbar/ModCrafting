# 工作台协作闭环：修订感知刷新、双向事件与成员选择

**归档日期**：2026-11-29
**触发方式**：大功能自动归档
**涉及文件数**：24（Core 6、插件 4、视图 11、测试 5、文档 2，按三个提交统计）
**功能范围**：浏览器工作台与 Agent 的持续协作

## 背景

在此之前，浏览器工作台与 Agent 虽然共用同一个 Core 会话，但协作是单向且滞后的：

1. 面板只在挂载或用户操作时读盘。Agent 在聊天里改完文件，浏览器要手动切换面板或刷新页面才能看到。
2. 浏览器里的保存、构建、成员切换对 Agent 不可见；Agent 也不知道用户刚在页面上做了什么。
3. 整合包会话虽然能通过成员路径打开成员工程，但没有成员切换器，成员级浏览只能依赖 Agent 设置 `activeMemberId`。

本次按顺序补齐三块能力：面板修订感知刷新 → 双向协作事件 → 整合包成员选择器。

## 关键决策

### 修订指纹只做刷新提示

- `/api/state` 附带 `project`/`pack`/`quest`/`workspace` 四个指纹，由相对路径、文件大小和 mtime 汇总，不读内容、不跟随符号链接。
- 指纹只回答“面板依赖的文件是否变了”，不替代编辑器与整合包写入使用的数据库式 revision；保存冲突仍以 `expectedRevision`/`previewRevision` 为准。
- 指纹变化时面板先比较自己当前文档 revision，再决定是否重读；草稿、批量操作或保存中不刷新，避免覆盖用户输入。
- 单个指纹最多统计 4000 个文件；超大工作区可能漏掉上限之外的刷新提示，但不会影响保存正确性。

### 一个事件流，两个写入方

- 事件按会话隔离，内存保存最近 100 条，来源标记为 `agent`、`browser` 或 `system`。
- 只有成功的写操作进入事件流：读取、导航和失败调用不记录，避免把日志变成噪音。
- 浏览器侧用动作白名单记录；Agent 侧在 MCP 工具注册包装层统一记录，路径型创作工具通过 `sessionIdForPath` 映射回所属会话。
- Agent 通过 `modcrafting_session` 的 `read`/`resume`/`update` 拿到事件；浏览器通过 `/api/state` 和“协作”面板读取。事件是协作提示，不是权限或一致性凭证。

### 成员切换是工作区内的投影移动

- `workspaceMembers` 暴露成员 ID、绝对路径、角色以及可用的 `modId`/`targetId`；单模组会话返回空列表。
- 浏览器 `select_member` 与 Agent `modcrafting_session update activeMemberId` 走同一套运行时逻辑：`bindWorkspace` 校验成员存在，`projectPath` 移到成员目录，`activeMemberId` 更新，工作区仍是原整合包。
- 成员切换不会重建会话，也不改变 `workspacePath`/`workspaceKind`；整合包面板保持可见。
- 未知成员抛出 `MEMBER_NOT_FOUND`；非整合包会话抛出 `WORKSPACE_NOT_MODPACK`。

## 改动清单

| 阶段 | 区域 | 文件 | 说明 |
| --- | --- | --- | --- |
| 修订刷新 | Core | `revisions.ts`、`index.ts` | 新增 `workspaceRevisions`，导出四个指纹 |
| 修订刷新 | 插件 | `browser-server.ts` | `/api/state` 附带指纹 |
| 修订刷新 | 视图 | `client.ts`、`useRevisionReload.ts`、`App.tsx` | `BrowserState.revisions`；面板仅在 revision 变化且空闲时重读 |
| 修订刷新 | 视图 | `PackPanel`、`QuestPanel`、`ContentEditor`、`RecipeEditor`、`GuiEditor`、`ModelEditor`、`TextureStudio`、`TextureWorkspace`、`TransformPanel`、`BaselinePanel` | 各自实现不覆盖草稿的重读逻辑 |
| 双向事件 | Core | `contracts.ts`、`runtime.ts`、`panels.ts` | `SessionEvent`、`events`/`recordEvent`/`sessionIdForPath`；新增 `activity` 面板 ID |
| 双向事件 | 插件 | `browser-server.ts`、`session-events.ts`、`mcp-server.ts` | 浏览器写白名单与事件；Agent 工具包装层；会话响应携带事件 |
| 双向事件 | 视图 | `ActivityPanel.tsx`、`registry.ts`、`view.css`、`App.tsx` | “协作”面板与来源样式 |
| 成员选择 | Core | `contracts.ts`、`sessions.ts`、`runtime.ts` | `WorkspaceMemberState`；`bindWorkspace` 接受 `activeMemberId`；`selectMember`/`workspaceMembers`；`updateSession` 切换成员 |
| 成员选择 | 插件 | `browser-server.ts`、`mcp-server.ts`、`session-events.ts` | `select_member` 动作与事件；会话响应携带 `members` |
| 成员选择 | 视图 | `WorkbenchShell.tsx`、`App.tsx`、`view.css` | 上下文栏成员选择器；`switchMember` 重新打开成员工程 |

## 验证方式

- 分阶段定向回归：修订刷新 9/9、双向事件 47/47、成员选择 57/57。
- 全量回归：`pnpm test` **414/414 通过**。
- `pnpm run typecheck`：plugin、widget、view 三段通过。
- `pnpm run plugin:smoke`：43 个工具、43 条 annotations、3 张 UI 卡片，`plan: PASS`，`realGame: not run`。
- 未执行：真实宿主内的浏览器点击验收（成员下拉、协作面板、Agent 修改后的自动刷新）；真实整合包的多成员切换构建与实机启动。

## 边界与后续

- 刷新仍基于 1.8 秒轮询，没有引入 SSE/WebSocket；事件流也是进程内存，后端重启后清空。
- 指纹使用 mtime + size，`touch` 文件或仅改时间戳也会触发一次面板重读；这不是内容哈希。
- 成员选择器每次从磁盘读取 `workspace.json`，工作区清单在会话外被并发修改时没有 revision 比较；切换失败会显示错误，不会写入半状态。
- 协作面板只展示事件，不提供回放、筛选或持久化；这些是后续可独立评估的能力。
