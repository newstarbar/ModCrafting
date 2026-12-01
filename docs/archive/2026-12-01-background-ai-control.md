# AI 实测窗口后台运行与手动接管

## 背景

用 ModCrafting 启动 Minecraft 实测时，游戏窗口会抢走焦点并把系统光标锁进窗口。根因不是 Node/Core 注入系统输入（AI 输入一直走游戏内 Observer 桥），而是 GLFW 默认聚焦窗口，加上 Minecraft 原生 `Mouse.lockCursor()` 在聚焦、点击和关闭界面时捕获鼠标；`bridge-mod` 里已有的 `InputGuard` 与 HUD/mixin 从未被 Core 激活，是死代码。

目标：测试窗口在后台出现、不抢焦点、不捕获鼠标；AI 在窗口切到后台时仍能完成测试；窗口内与窗口标题有醒目的 AI 操控提示；用户可通过游戏内 F9、浏览器工作台、MCP 工具手动接管与交还；接管期间测试暂停，交还后继续，报告注明暂停。

## 关键决策

- `/v1/input-guard` 是唯一权威控制状态，三档 `ai` / `manual` / `off`；F9、工作台按钮、MCP `minecraft_control` 最终都写这一状态，Core 实时读取并缓存一份用于快速失败。
- Core 在 V2 握手成功后、首次 `/v2/test-preparation` 之前 POST `{mode:'ai'}`；失败即准备失败（`activate_control`），不允许无保护运行测试。接管只要求桥接在运行，不要求 `test_ready`，准备失败时用户也不会被锁死。
- AI 模式屏蔽人类键鼠、滚动、字符输入，并取消 `lockCursor`；ESC 也屏蔽（它会暂停集成服务器），F9 是唯一出口。manual 模式恢复正常键鼠与光标。
- manual 下 Core 先拒绝 `input`、`command`、聊天/命令与 studio 变更方法（`MANUAL_TAKEOVER_ACTIVE`），Observer 兜底返回 HTTP 409；快照、截图、查询与 studio status 仍可用。
- 测试暂停放在 `startTest` 的 adapter gate：下一个动作或快照前等待，交还后继续；默认上限 15 分钟（`manualTakeoverLimitMs`）。超时以 `MANUAL_TAKEOVER_TIMEOUT` 结束并跳过 cleanup，避免与用户争抢操作；有暂停或超时的报告顶层附加 `manualTakeover: { pauses, pausedMs, timedOut, limitMs }`。
- 普通 `stopJob` 取消保持既有语义：已有快照与 finally cleanup 继续执行，`actions()` 不再发起新动作；只有“手动接管期间取消”才标记 cleanup 跳过。

## 实现

- **Observer**：新增 `WindowMixin`（`glfwCreateWindow` 前关闭 `GLFW_FOCUSED` / `GLFW_FOCUS_ON_SHOW`）、`MinecraftClientMixin`（窗口标题追加模式后缀）、`AiActivity`（最近 AI 操作标签）；重写 `InputGuard` 三档模式机与 `InputGuardHud` 横幅；`MouseMixin` 取消 `updateMouse` / `onMouseButton` / `onMouseScroll` / `onCursorPos` / `lockCursor`，`KeyboardMixin` 原始拦截 F9 并取消 `onChar`；`GamePreparation` 在 manual 时暂停；`InputActions`、`GameQueries`、`GameTestApi` 兜底拒绝并记录最近操作；`BridgeHttpServer` 映射 409；中英文 lang。
- **Core**：允许路径加入 `input-guard`；`contracts.ts` 增加 `GameControlMode` / `GameControlState` 与 `GameRuntimeStatus.control`；`runtime.ts` 增加 `control()`、`assertNoManualTakeover()`、准备期激活、状态读取/缓存、暂停 gate、报告注记；`game-test.ts` 增加 `aborted` 跳过 cleanup 与 `MANUAL_TAKEOVER_TIMEOUT`。
- **插件 / 工作台**：浏览器 `/api/action` 新增 `{operation:'takeover', action:'status'|'take'|'release'}` 与协作事件；MCP 新增 `minecraft_control`（工具数 43→44），`minecraft_test_start` 启动前预检；游戏与测试模块新增控制卡（模式徽标、最近操作、暂停提示、接管/交还按钮）。
- **测试 / 验收**：Core、浏览器、协作事件与 live Bench 回归覆盖激活顺序、拒绝写入、暂停/恢复、超时跳过 cleanup；`run-first-use` 增加 status/take/release 与 manual 拒绝断言。

## 验证

- Observer `gradlew build`（JDK 21）通过，Mixin 映射在构建期校验。
- `pnpm run typecheck` 通过；`pnpm test` 509/509 通过。
- `plugin:build` / `plugin:stage` / `plugin:smoke`（44 工具）通过；`candidate:build`、`plugin:qoder`、`versions:check`、`hosts:check`、`claude:check` 通过。
- 真实游戏 `acceptance:first-use` 通过：示例模组构建、专用测试世界准备、四个用例（PASS / FAIL / FAIL / PASS 与预期一致）、AI 控制状态、take→manual 后拒绝输入/命令/测试、release→ai，输入文件未变。
- 未执行人工视觉/交互清单：窗口后台出现、点击不锁鼠标、Alt+Tab 后测试继续、F9 两种模式、工作台与 MCP 按钮接管、暂停/恢复与报告注记。

## 边界

- Mixin 目标绑定 Yarn 1.21.4+build.1；升级 Minecraft 需重新验证 `Window` 构造器 INVOKE、`getWindowTitle` 与 Mouse/Keyboard 描述符。
- `GLFW_FOCUSED=false` 是主要手段；个别 Windows 配置仍可能改变 z-order，需实机确认。
- AI 模式下 ESC 被屏蔽，F9 为固定键、暂不可改键。
- 暂停超时会跳过 cleanup，测试世界可能残留方块；桥接断开时 F9 仍本地可用，Node 崩溃时客户端保持 AI 模式直到 F9 或关闭。
- 直接调用 `startTest` 的调用方可绕过异步预检；缓存检查通常能拦住，否则 job 在首个 gate 暂停到上限。

触发：大功能自动归档。
