# 安装 ModCrafting

一句话给 Agent：

```
npx -y github:newstarbar/ModCrafting#release install --auto --json
```

安装器会下载自包含 MCP bundle（SHA-256 校验）、写入宿主 MCP 配置（写前备份）、装上 4 个技能，并在 `~/.modcrafting/state.json` 记账。完整的一句话模板见 [PROMPT.md](../PROMPT.md)。

## 前置条件

- Node.js 22.15 或更新版本（`node --version`）。
- 首次安装需要能访问 GitHub Releases，且 `v<CLI 版本>` 已经发布（否则下载 404）；被墙/代理环境请用[离线包](#离线包qq-群下载)。
- 游戏构建按目标选择 JDK 17 / 21 / 25（1.20.1 / 1.20.4 用 17，1.20.6–1.21.11 用 21，26.x 用 25），这与安装无关。
- 实机自动测试目前仅 `fabric@1.21.4` 有内置 Observer（JDK 21）；其他目标构建后需人工验收。

## 命令

| 命令 | 作用 |
|---|---|
| `install --auto` | 自动检测宿主并安装 |
| `install --host <id>` | 指定宿主（可重复） |
| `install --all-detected` | 给所有检测到的宿主安装 |
| `install --dry-run` | 只打印将要写入的内容 |
| `install --print-snippet` | 只输出配置片段，不写任何文件 |
| `install --hooks` | 安装宿主可选钩子（当前仅 Kiro 全局，默认关闭） |
| `install --from-zip <zip>` | 从离线 ZIP 安装 |
| `install --bundle-version <v>` | 指定 bundle 版本；必须是已发布的 tag（如 `0.2.8` 或 `v0.2.8`） |
| `mcp --remove` | 只移除 MCP 条目 |
| `skills --remove` | 只移除技能 |
| `doctor` | 只读体检（配置、技能、缓存、Node） |
| `versions` | 列出缓存版本与已装宿主 |
| `uninstall` | 按安装记录精确回滚 |

退出码：`0` 成功｜`1` 用法错误｜`2` 宿主歧义/未检测到｜`3` 配置冲突｜`4` 下载或校验失败｜`5` 宿主不支持。

## 宿主矩阵

`已验证` = 按官方文档核对并覆盖安装器的真实写入布局；`按文档核对`（`documented`）= 只按官方文档核对路径与字段，不等于真实宿主会话已验证，安装器只在目录已存在时写入；`官方命令`（`delegated`）= 由宿主自己的 CLI 完成写入。

<!-- install-hosts:begin -->
| 宿主 | `--host` | MCP 配置 | 技能目录 | 状态 |
|---|---|---|---|---|
| Claude Code | `claude` | `~\.claude.json` | `~\.claude\skills/` | 已验证 |
| OpenAI Codex CLI | `codex` | `~\.codex\config.toml` | `~\.codex\skills/`、`~\.agents\skills/` | 已验证 |
| Cursor | `cursor` | `~\.cursor\mcp.json` | `~\.cursor\skills/` | 已验证 |
| GitHub Copilot CLI | `copilot` | `~\.copilot\mcp-config.json` | `~\.copilot\skills/`、`~\.agents\skills/` | 已验证 |
| Qoder | `qoder` | `~\.qoder\settings.json` | `~\.qoder\skills/` | 已验证 |
| Gemini CLI | `gemini` | `~\.gemini\settings.json` | `~\.gemini\skills/` | 按文档核对 |
| Cline | `cline` | `~\.cline\data\settings\cline_mcp_settings.json` 或 `%APPDATA%\Code\User\globalStorage\saoudrizwan.claude-dev\settings\cline_mcp_settings.json` 或 `%APPDATA%\Code - Insiders\User\globalStorage\saoudrizwan.claude-dev\settings\cline_mcp_settings.json` 或 `%APPDATA%\VSCodium\User\globalStorage\saoudrizwan.claude-dev\settings\cline_mcp_settings.json` | — | 按文档核对 |
| Roo Code | `roo` | `%APPDATA%\Code\User\globalStorage\rooveterinaryinc.roo-cline\settings\mcp_settings.json` 或 `%APPDATA%\Code - Insiders\User\globalStorage\rooveterinaryinc.roo-cline\settings\mcp_settings.json` 或 `%APPDATA%\VSCodium\User\globalStorage\rooveterinaryinc.roo-cline\settings\mcp_settings.json` | — | 按文档核对 |
| Devin Desktop (Windsurf) | `devin-desktop` | `~\.codeium\windsurf\mcp_config.json` | `~\.codeium\windsurf\skills/` | 已验证 |
| Devin CLI | `devin` | `%APPDATA%\devin\mcp_config.json` | `%APPDATA%\devin\skills/` | 已验证 |
| OpenCode | `opencode` | `~\.config\opencode\opencode.json` | `~\.config\opencode\skills/` | 已验证 |
| Trae | `trae` | `%APPDATA%\Trae\User\mcp.json` 或 `%APPDATA%\Trae CN\User\mcp.json` | `~\.trae\skills/` | 按文档核对 |
| WorkBuddy | `workbuddy` | `~\.workbuddy\mcp.json` | `~\.workbuddy\skills/`、`~\.agents\skills/` | 已验证 |
| CodeBuddy Code | `codebuddy` | `~\.codebuddy\.mcp.json` 或 `~\.codebuddy\mcp.json` | `~\.codebuddy\skills/` | 已验证 |
| Kimi Code CLI | `kimi` | `~\.kimi-code\mcp.json` 或 `~\.kimi\mcp.json` | — | 按文档核对 |
| Kiro | `kiro` | `~\.kiro\settings\mcp.json` | `~\.kiro\skills/` | 按文档核对 |
| Qwen Code | `qwen` | `~\.qwen\settings.json` | `~\.qwen\skills/` | 按文档核对 |
| Amazon Q Developer CLI | `amazon-q` | `~\.aws\amazonq\mcp.json` | — | 按文档核对 |
| Goose | `goose` | `%APPDATA%\Block\goose\config\config.yaml` | — | 按文档核对 |
| Crush | `crush` | `~\.config\crush\crush.json` | — | 按文档核对 |
| Junie | `junie` | `~\.junie\mcp\mcp.json` | — | 按文档核对 |
| Zed | `zed` | `%APPDATA%\Zed\settings.json` | — | 按文档核对 |
| Warp | `warp` | `~\.warp\.mcp.json` | — | 按文档核对 |
| Pi | `pi` | `~\.pi\agent\mcp.json` | `~\.pi\agent\skills/` | 已验证 |
| ZCode | `zcode` | `~\.zcode\cli\config.json` | `~\.zcode\skills/`、`~\.agents\skills/` | 已验证 |
| DeepSeek Harness (dsh) | `dsh` | 官方命令 | — | 官方命令 |
| Antigravity | `antigravity` | `~\.gemini\antigravity\mcp_config.json` | `~\.agents\skills/`、`~\.gemini\antigravity\skills/` | 已验证 |
| 其它 MCP 客户端 | `generic` | `--config-path` 指定 | — | 按文档核对 |
<!-- install-hosts:end -->

宿主别名也接受：`codex-cli`、`claude-code`、`devin-cli`、`windsurf`、`devin-desktop-app`、`open-code`、`z-code`、`zai`、`deepseek-harness`、`deepseek`、`trae-cn`、`work-buddy`、`code-buddy`、`github-copilot`、`copilot-cli`、`kimi-cli`、`kimi-code`、`gemini-cli`、`qwen-code`、`amazonq`、`q`、`roo-code`。

### GUI 宿主的 Node 路径

Cursor、Trae、Devin Desktop、WorkBuddy、CodeBuddy、Qoder、Pi 由图形界面启动，通常拿不到登录 shell 的 `PATH`，因此安装器写入的是 **node 绝对路径**。升级 Node 后重新执行一次 `install --host <id>` 即可。用 `--node <path>` 可强制指定。

### 数据目录

每个宿主使用独立的 `MODCRAFTING_DATA`：`~/.modcrafting/data/<host-id>`。这样同一个工作台不会串 session、日志或游戏实例。需要自定义时加 `--data-root <绝对路径>`。

构建缓存不必跟数据目录放在一起：Windows 下默认会避开系统盘（数据目录在非系统盘时用 `<数据目录>/cache`；工程在非系统盘时用 `<工程盘>:\ModCrafting\cache`；系统盘紧张时选剩余空间最大的固定盘）。需要固定位置时设置 `MODCRAFTING_CACHE=<绝对路径>`；已显式设置的 `GRADLE_USER_HOME` 优先。已有缓存不会被自动迁移或删除，可通过 `modcrafting_toolchain` 的 `storage` / `migrate` / `clean` 动作显式处理。

## 模组目录 API 配置

模组发现默认直连 Modrinth 与 CurseForge。以下环境变量写在宿主启动 ModCrafting 的环境里（修改后需重启宿主）：

| 变量 | 作用 |
|---|---|
| `MODCRAFTING_CURSEFORGE_API_KEY`（或 `CURSEFORGE_API_KEY`） | CurseForge 检索 key；不填时不发起 CurseForge 网络请求，有缓存时重放，无可用缓存时跳过该源并返回一条带修复步骤的 warning |
| `MODCRAFTING_MODRINTH_API` | 覆盖 Modrinth API 基址，例如镜像/代理 |
| `MODCRAFTING_CURSEFORGE_API` | 覆盖 CurseForge API 基址 |

- 基址只允许 `https`；`http` 仅接受 `localhost`、`127.0.0.1`、`[::1]`。
- 自定义 CurseForge 基址会收到你的 API key，只应配置可信镜像。
- 缓存按基址隔离；升级后首次检索会重新请求一次。
- 未配置 key 但本地已有 CurseForge 缓存时，仍会重放缓存的查询结果；缓存未命中后再停止该数据源。
- 同一进程内的检索共用一份限流与请求合并状态，多个工具调用不会各自打满配额。

## 原生插件（可选）

除了 MCP + 技能，部分宿主支持把 ModCrafting 作为原生插件安装，能额外获得命令、钩子与专家卡：

| 宿主 | 方式 |
|---|---|
| Codex | 仓库 `.agents/plugins/marketplace.json`；或 Release 里的 Multi-Host ZIP |
| Claude Code | `.claude-plugin/marketplace.json`；或 `claude --plugin-url <Release ZIP URL>` |
| Qoder | 下载 `ModCrafting-Qoder-Plugin-<tag>.zip`，在扩展面板导入 |
| WorkBuddy / CodeBuddy | `codebuddy --plugin-dir <插件目录>`（插件包由 `pnpm run workbuddy:stage` 生成） |
| DeepSeek Harness | `dsh plugin --profile web add github:newstarbar/ModCrafting` |

同时装原生插件和直写 MCP 会重复注册工具，二选一即可。

## 离线包（QQ 群下载）

`ModCrafting-Offline-<tag>.zip` 自带 CLI 与 bundle，断网可用：

```
解压到任意目录
双击 install.cmd（Windows）或运行 ./install.sh
或：node <目录>/cli/bin/modcrafting.mjs install --bundle-dir <目录>/bundle --auto
```

包内 `PROMPT.md` 是给 Agent 的原文提示，直接把它发给 Agent 即可。

## 卸载

```
npx -y github:newstarbar/ModCrafting#release uninstall --host cursor
```

只删除安装器写入的条目与内容未变的技能文件；你手动改过的文件会保留并告警。

## 排错

| 现象 | 原因与处理 |
|---|---|
| `AMBIGUOUS_HOST` | 装了多个宿主且当前进程没有宿主环境变量。加 `--host <id>` 或 `--all-detected` |
| `NO_HOST_DETECTED` | 宿主不在默认路径。用 `--host` + `--config-path` 指定 |
| `CONFIG_INVALID` | 配置文件不是合法 JSON。安装器不会覆盖，请先修好 |
| `CONFIG_CONFLICT` | Codex `config.toml` 用了点号键/内联表/重复块。按错误里的 `codex mcp add` 命令手工添加 |
| `BUNDLE_INVALID` / HTTP 404 | 代理拦截或版本不存在。换 `--from-zip`，或 `/mcp` 里确认版本 |
| 宿主里看不到工具 | 没重启宿主；或配置写在了非默认路径。运行 `doctor --json` 对照 `config.file` |
| Cursor 报 `spawn ENOENT` | Node 路径失效（重装/升级过 Node）。重新 `install --host cursor` |
