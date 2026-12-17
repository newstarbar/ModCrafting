# 浏览器工作台

可选浏览器工作台与 MCP 共用一个本地 Core 后端。启用 MCP 配置中的 `--web` 后，`modcrafting_open_workbench` 返回本地链接；工具会尝试打开浏览器，打开失败时仍返回可复制链接。单独执行 `pnpm start` 会以 `--web-only` 启动浏览器服务。

链接包含本机 Token 和后端标识，不应公开分享。页面关闭不会停止任务。工作台只查询当前后端与选定 session 的状态；切换 session 时取消旧请求、停止旧轮询并丢弃迟到响应。

## 宿主退出后的离线回看

浏览器工作台与宿主拉起的 MCP 进程共用后端。宿主结束任务或退出时会关闭该进程；已保存的运行产物仍在磁盘上：会话记录里的作业与实例（含 `reportPath` 和 `gameDirectory`）、`reports/` 中的测试报告（含 `snapshots` 证据）、会话游戏目录 `modcrafting-shots/` 里的截图与 `seq-*/contact-sheet.png` 帧序列。

工作台启动时会在后台准备一个脱离宿主进程树的只读回看进程（standby）。宿主 MCP 退出后，它在约 30 秒内接管原来的本机端口和 Token，同一链接自动重连为「离线回看（只读）」：可以查看测试报告、截图、动态帧接触表、协作记录和已持久化的计划，不再能保存、构建、启动游戏、运行测试或发送反馈（写操作返回 `VIEWER_READONLY`）。回看进程不抢会话锁、不创建或恢复 session、不启动游戏；没有任何浏览器连接和请求约 10 分钟后自动退出。若新启动的宿主后端占用了原端口，回看进程直接退出，旧标签页会自动重连新后端。

回看进程仅在 `MODCRAFTING_WORKBENCH_STANDBY=0` 时禁用。若宿主把回看进程也一并结束，可在项目数据根下手动启动只读回看作为兜底：

```powershell
$env:MODCRAFTING_DATA='<数据根绝对路径>'; node plugins/modcrafting-fabric/dist/mcp-server.js --web-viewer
```

它会打印 `ModCrafting viewer: http://127.0.0.1:<port>/#token=...`，打开后可选择会话回看历史产物。

## 布局和导航

顶部显示任务、工程、session 和运行状态。左侧侧栏按工作区、创作、整合包、实例等分组提供概览、内容、配方、界面、构建、搭建回放、游戏、测试、报告和协作面板；主区一次只挂载一个模块，窄窗口折叠导航。日志位于可收起诊断区。

Agent 可通过 `modcrafting_session` 更新当前阶段和推荐模块。启用“跟随 Agent”时工作台按推荐模块导航；用户手动切页后暂停自动导航，重新启用跟随后恢复。用户始终可以自行选择模块。

会话绑定到包含 `pack.json` 的目录时，工作台会自动把 `workspaceKind` 识别为 `modpack`，显示整合包、发现、底座、桥接、改造和任务书面板。整合包成员工程里的构建、启动和配置操作不会把会话降级为单模组；匹配到已声明成员时还会同步 `activeMemberId`。创建会话或绑定新工作区时显式传入的 `workspaceKind` 仍然优先；已绑定整合包的会话打开包内成员路径时保留整合包。

## 游戏控制与手动接管

游戏和测试模块顶部有控制卡：显示 `ai`（AI 控制中）、`manual`（手动接管中）或 `off`（未启用）、最近一次 AI 操作及时间、暂停中的测试与已暂停秒数。卡片说明测试窗口在后台出现、不抢焦点，AI 模式下不捕获系统鼠标；游戏内按 F9，或在卡片上点“手动接管”/“交还 AI 控制”即可切换。

按钮通过 `/api/action` 的 `{ operation: 'takeover', action: 'take' | 'release' }` 调用；status 只读，不产生协作事件。成功的 take/release 立即更新当前 `game.control`，并记录 `takeover.take` / `takeover.release` 事件。手动接管期间，浏览器和 Agent 启动测试会被 `MANUAL_TAKEOVER_ACTIVE` 拒绝；已运行的测试在下一个动作或快照前暂停，交还后继续。

## 成员工程切换

整合包会话在上下文中显示成员选择器，选项来自 `/api/state` 的 `workspaceMembers`（成员 ID、绝对路径、角色，以及可用的 `modId`/`targetId`）。选择成员会调用浏览器的 `select_member` 动作：`projectPath` 移到该成员目录，`activeMemberId` 同步更新，工作区仍是原来那个整合包，整合包面板不会消失。已结束或只读会话的选择器不可用；单个模组工作区没有成员列表。

Agent 走同一条行为：对 `modcrafting_session` 执行 `update` 并传入 `activeMemberId`，即可切换创作工具的目标成员；`read`/`resume`/`update` 的返回同时带有 `members`，两端看到的是同一份成员清单。

## 外部变更与面板刷新

`/api/state` 随状态返回四个修订指纹：`project`、`pack`、`quest`、`workspace`。指纹由相关目录内文件的相对路径、大小和修改时间汇总而成，不读取文件内容，单个指纹最多统计 4000 个文件。工作台轮询到某个指纹变化时，只刷新依赖该指纹的面板：内容、配方、界面、模型和贴图编辑器会先比较当前文档 revision，未保存草稿或正在操作时不会覆盖；整合包、任务书、底座和改造面板各自重新读取磁盘。这样 Agent 在聊天里改完文件后，浏览器不需要手动刷新。

## 协作事件

工作台和 Agent 共用一个按会话隔离的事件流（内存保存最近 100 条，来源标记为 `agent`、`browser` 或 `system`）。只有成功的写操作会进入事件流：浏览器侧包括保存、构建、启动、停止、测试、控制权切换、整合包动作、改造和成员切换；Agent 侧由 MCP 工具包装层记录（`minecraft_control` 的 take/release 记为控制权切换，status 不记录），路径型创作工具通过工作区路径映射回所属会话。读取、导航和失败调用不产生事件。

事件显示在“协作”面板，也随 `modcrafting_session` 的 `read`/`resume`/`update` 返回给 Agent。事件只是协作提示，不替代各面板的 revision 校验。

## 草稿和保存

内容、配方和界面草稿按 session 与工程分别保留，不因切换模块自动保存。恢复前 Core 会重新核对工程版本；保存操作继续使用 `expectedRevision` 和预览 revision，冲突时保留草稿并要求重新读取。

游戏配置位于游戏模块。配置默认只作用于当前 session；只有用户显式选择保存为工程默认才写入工程。游戏运行期间修改标记为“下次启动生效”，不覆盖正在运行的设置。

## 安全边界

浏览器只向当前本机后端发送工作台操作。静态文件与 API 共用随机 Token；报告和截图只能读取当前 session 拥有的产物路径。前端不读取任意本地路径，也不直接连接 Observer。

更完整的会话、任务和权限契约见 [Core 接口](core-contracts.md)。
