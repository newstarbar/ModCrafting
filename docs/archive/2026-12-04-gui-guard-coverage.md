# 界面操作纳入 AI 控制守卫

**交付版本**：ModCrafting Fabric 插件 `0.4.1`，Observer `2.0.0` / protocol 2

## 背景

MC 实测反馈：有时测试窗口正确表现为“不捕捉键鼠、带 AI 控制提示”的测试窗口；有时 AI 仍在操控 Minecraft，却没有 AI 控制提示，也不屏蔽玩家输入。用户怀疑与背包、工作台等容器界面、ESC/设置界面等 GUI 操作有关，要求把这类操作也纳入保护。

## 根因

- 人类输入屏蔽本身与界面无关。`KeyboardMixin` / `MouseMixin` 在方法 HEAD 取消所有界面下的键鼠、滚轮与光标捕获；`InputGuardHud` 通过 `ScreenEvents.afterRender` 在任意界面上绘制横幅。因此“打开界面导致 mixin 失效”不是原因。
- 真正的缺口是**守卫模式**。`/v1/input-guard` 的三档里，所有 AI 写入口只拒绝 `manual`，不拒绝 `off`：`/v1/input`（包含 `click_at`、`click_widget`、`click_slot`、`set_text`、`scroll`、`inventory`、`escape` 等全部 GUI 与预置动作）、`/v1/chat`、`/v1/command`、`/v2/command`、`/v2/player-state`、`/v2/reload` 与 studio 写入都照常执行。`off` 下 HUD 不画横幅，mixin 也不取消人类输入——正是“AI 在操控但无提示、不屏蔽”的状态。
- Core 只在 `prepareInstance` 的 V2 握手后激活一次。Quick Play 让测试世界立即可玩，启动竞态、激活静默失败后的旧实例，或被显式置回 `off`，都会留下“AI 仍在开背包/容器，但守卫已 off”的状态，解释了问题的偶发性。

## 修复

- **Observer 统一闸门**：新增 `InputGuard.ensureAiControl()`——`manual` 返回 false；`off` 切回 `ai`；其余返回 true。`InputActions.handle`、`GameQueries.sendChat`、`GameTestApi.command`、`GameTestApi.playerState`、`ReloadApi.reload` 全部改用它。进入 `ai` 时若停在暂停菜单（`GameMenuScreen`）则关闭，集成服务器继续运行；`ReloadApi` 在 HTTP 线程通过 `ClientTasks` 把切换交给客户端线程。
- **Core 主动确保**：`assertAiControl` 改为 `ensureAiControl`：每次 AI 写入前实时读取 `/v1/input-guard`；`off` 时先 POST `{mode:'ai'}` 并缓存，激活失败抛 `AI_CONTROL_UNAVAILABLE`，绝不无保护写入。`assertNoManualTakeover`（MCP / 浏览器测试预检）与 studio 写入同样生效；live 测试 gate 读到 `off` 先激活，10 秒内无法恢复则以 `ENVIRONMENT_UNAVAILABLE` 停止测试。
- **提示与光标**：AI 模式下打开任意界面时，横幅多一行“当前界面：<标题> · 玩家键鼠已屏蔽”；光标释放不再只在 `currentScreen == null` 时执行；预置动作的最近操作标签改为可读中文（打开背包/容器界面、丢弃物品、交换副手等）。
- **测试夹具**：live Bench 的假 Observer 补上 `/v1/input-guard` 模式响应，与真实端点契约一致。

## 验证

- Observer `gradlew build --offline --no-daemon`（JDK 21）BUILD SUCCESSFUL。
- `pnpm run typecheck` 通过；`pnpm test` 558/558 通过（v0.4.0 为 556，本轮新增 2 项）。
- 新增运行时回归：
  - 守卫 `off` 时，`inventory`、`click_widget`、`key_press escape`、`click_slot` 四个 GUI 动作与 `/v2/command` 都先发 `/v1/input-guard {mode:'ai'}` 再写入，控制状态回到 `ai`；
  - `assertNoManualTakeover` 会把 `off` 切回 `ai`；
  - 激活被拒时 Core 抛 `AI_CONTROL_UNAVAILABLE`，`/v1/input` 一次也没有到达游戏；
  - live 测试在 `off` 守卫下先恢复 `ai`，随后正常 PASS。
- 完整候选：`candidate:build --offline` 通过（Observer V2 `2.0.0` + Builder `0.1.0`，同次源码构建）；`plugin:validate`、`plugin:smoke`（47 工具，`plan: PASS`）、`versions:check`、`hosts:check`、`claude:stage` / `claude:check` 通过。
- 未执行：在反馈者的真实环境里复现“打开背包/工作台/ESC 时无提示”，以及工作台按钮与游戏内视觉检查；本轮以代码路径、定向回归和候选构建验收。

## 边界

- 若 Observer 桥本身不可用，Core 无法确认控制状态，写入会失败（`AI_CONTROL_UNAVAILABLE` 或连接错误），而不是无保护执行。
- 旧版 / 不完整的 Observer 没有 `/v1/input-guard` 时仍按不兼容或激活失败处理，不静默降级。
- `off` 自动切回 `ai` 只发生在 AI 写入口；只读查询（快照、截图、查询）不改变守卫状态。

触发：主流程修复自动归档。
