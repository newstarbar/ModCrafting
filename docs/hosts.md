# 宿主矩阵

此文件由 `pnpm run hosts:matrix` 从宿主目录生成；`pnpm run hosts:check` 在 CI 拦截漂移。

| 宿主 | `--host` | MCP | Skills | Rules | Commands | Hooks | Native | 状态 |
|---|---|---|---|---|---|---|---|---|
| Claude Code | `claude` | ✓ | ✓ | — | — | — | ✓ | 已验证 |
| OpenAI Codex CLI | `codex` | ✓ | ✓ | — | — | — | ✓ | 已验证 |
| Cursor | `cursor` | ✓ | ✓ | — | — | — | — | 已验证 |
| GitHub Copilot CLI | `copilot` | ✓ | ✓ | — | — | — | — | 已验证 |
| Qoder | `qoder` | ✓ | ✓ | — | — | — | ✓ | 已验证 |
| Gemini CLI | `gemini` | ✓ | ✓ | ✓ | ✓ | — | ✓ | 按文档核对 |
| Cline | `cline` | ✓ | — | ✓ | ✓ | — | ✓ | 按文档核对 |
| Roo Code | `roo` | ✓ | — | ✓ | ✓ | — | ✓ | 按文档核对 |
| Devin Desktop (Windsurf) | `devin-desktop` | ✓ | ✓ | — | — | — | — | 已验证 |
| Devin CLI | `devin` | ✓ | ✓ | — | — | — | — | 已验证 |
| OpenCode | `opencode` | ✓ | ✓ | — | — | — | — | 已验证 |
| Trae | `trae` | ✓ | ✓ | — | — | — | — | 按文档核对 |
| WorkBuddy | `workbuddy` | ✓ | ✓ | — | — | — | ✓ | 已验证 |
| CodeBuddy Code | `codebuddy` | ✓ | ✓ | — | — | — | ✓ | 已验证 |
| Kimi Code CLI | `kimi` | ✓ | — | — | — | — | — | 按文档核对 |
| Kiro | `kiro` | ✓ | ✓ | ✓ | — | ✓ | ✓ | 按文档核对 |
| Qwen Code | `qwen` | ✓ | ✓ | ✓ | ✓ | — | ✓ | 按文档核对 |
| Amazon Q Developer CLI | `amazon-q` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Goose | `goose` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Crush | `crush` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Junie | `junie` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Zed | `zed` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Warp | `warp` | ✓ | — | ✓ | — | — | ✓ | 按文档核对 |
| Pi | `pi` | ✓ | ✓ | — | — | — | — | 已验证 |
| ZCode | `zcode` | ✓ | ✓ | — | — | — | — | 已验证 |
| DeepSeek Harness (dsh) | `dsh` | 官方命令 | — | — | — | — | ✓ | 官方命令 |
| Antigravity | `antigravity` | ✓ | ✓ | — | — | — | — | 已验证 |
| 其它 MCP 客户端 | `generic` | 指定文件 | — | — | — | — | — | 按文档核对 |

## 安装与排错

### Claude Code (`claude`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host claude`
- 重启：重启 claude 会话；用 /mcp 确认已连接
- 官方文档：https://code.claude.com/docs
- 原生包：有（随发布包提供）
- 注意：~/.claude.json 同时保存会话状态，文件较大或刚被写入时改用 claude mcp add -s user

### OpenAI Codex CLI (`codex`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host codex`
- 重启：重启 Codex 会话（或用 /mcp 查看连接状态）
- 官方文档：https://developers.openai.com/codex/
- 原生包：有（随发布包提供）
- 注意：写入 ~/.codex/config.toml 的 [mcp_servers.modcrafting-fabric] 块，保留其它内容

### Cursor (`cursor`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host cursor`
- 重启：重启 Cursor（或 Settings → MCP 里重新加载）
- 官方文档：https://cursor.com/docs
- 原生包：无
- 注意：Cursor 要求条目显式声明 "type": "stdio"；GUI 启动，配置里写 node 绝对路径

### GitHub Copilot CLI (`copilot`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host copilot`
- 重启：重启 copilot 会话；用 /mcp 查看服务器
- 官方文档：https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli
- 原生包：无
- 注意：CLI 条目需要 "type": "local" 与 tools: ["*"]；VS Code 扩展读 .vscode/mcp.json（servers 键），不在本安装器范围

### Qoder (`qoder`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host qoder`
- 重启：重启 Qoder 或新建会话
- 官方文档：https://docs.qoder.com/cli/mcp-reference
- 原生包：有（随发布包提供）
- 注意：MCP 直写与 Qoder 插件二选一，同时存在会重复注册工具

### Gemini CLI (`gemini`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host gemini`
- 重启：重启 Gemini CLI 会话
- 官方文档：https://github.com/google-gemini/gemini-cli
- 原生包：有（随发布包提供）
- 注意：父目录不存在时不写配置；扩展包走 Agent-Packs

### Cline (`cline`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host cline`
- 重启：重启 VS Code，或在 Cline 的 MCP 面板重新加载
- 官方文档：https://docs.cline.bot/mcp/configuring-mcp-servers
- 原生包：有（随发布包提供）
- 注意：~/.cline 是当前根目录，MCP 配置在 data/settings 下；绝对 CLINE_DIR / CLINE_DATA_DIR / CLINE_MCP_SETTINGS_PATH 覆盖优先，不再回退旧 globalStorage；VS Code / Insiders / VSCodium 的旧 globalStorage 配置仅作回退；workflows 不替换 $ARGUMENTS，命令正文用自然语言说明参数

### Roo Code (`roo`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host roo`
- 重启：重启 VS Code，或在 Roo Code 的 MCP 面板重新加载
- 官方文档：https://docs.roocode.com/features/mcp/using-mcp-in-roo
- 原生包：有（随发布包提供）
- 注意：项目级 MCP 使用 .roo/mcp.json，安装器写全局 globalStorage

### Devin Desktop (Windsurf) (`devin-desktop`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host devin-desktop`
- 重启：完全退出并重新打开 Devin Desktop
- 官方文档：https://docs.devin.ai
- 原生包：无

### Devin CLI (`devin`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host devin`
- 重启：重启 devin 会话，或用 devin mcp list 检查
- 官方文档：https://docs.devin.ai/cli
- 原生包：无
- 注意：Windows 下配置在 %APPDATA%\devin，其它平台在 ~/.config/devin

### OpenCode (`opencode`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host opencode`
- 重启：重启 opencode（新会话会自动加载 MCP）
- 官方文档：https://opencode.ai/docs/mcp-servers/
- 原生包：无
- 注意：OpenCode 的 command 是数组，环境变量键名是 environment

### Trae (`trae`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host trae`
- 重启：重启 Trae；项目级配置需在 设置 → MCP 打开「项目级 MCP」
- 官方文档：https://docs.trae.ai/ide/add-mcp-servers
- 原生包：无
- 注意：国际版与国内版（Trae CN）目录不同，只写已存在的那个

### WorkBuddy (`workbuddy`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host workbuddy`
- 重启：重启 WorkBuddy（钩子与技能在启动时加载）
- 官方文档：https://www.workbuddy.cn/docs/workbuddy/Overview
- 原生包：有（随发布包提供）
- 注意：完整能力（钩子、命令、专家卡）走插件包；直写 MCP 只提供工具与技能

### CodeBuddy Code (`codebuddy`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host codebuddy`
- 重启：重启 codebuddy 会话
- 官方文档：http://www.codebuddy.cn/docs/cli/codebuddy-dir
- 原生包：有（随发布包提供）
- 注意：官方已把全局 MCP 文件改为 ~/.codebuddy/.mcp.json，旧 mcp.json 仅作回退

### Kimi Code CLI (`kimi`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host kimi`
- 重启：重启 kimi，用 /mcp 查看连接
- 官方文档：https://moonshotai.github.io/kimi-cli/zh/customization/mcp.html
- 原生包：无
- 注意：Kimi 的 skills 目录未验证，只写 MCP 配置

### Kiro (`kiro`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host kiro`
- 重启：重启 Kiro 会话
- 官方文档：https://kiro.dev/docs
- 原生包：有（随发布包提供）
- 注意：钩子默认不装；--hooks 写入全局 SessionStart 提醒（IDE 与 CLI V3 会话启动时触发，CLI 未实测）；MCP、skills 与 steering 只写入 KIRO_HOME（默认 ~/.kiro）下已存在的 settings、skills 与 steering 目录；全新安装请先启动一次 Kiro

### Qwen Code (`qwen`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host qwen`
- 重启：重启 Qwen Code 会话
- 官方文档：https://github.com/QwenLM/qwen-code
- 原生包：有（随发布包提供）
- 注意：扩展包走 Agent-Packs；父目录不存在时不写配置

### Amazon Q Developer CLI (`amazon-q`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host amazon-q`
- 重启：重启 q 会话
- 官方文档：https://docs.aws.amazon.com/amazonq/latest/qdeveloper-ug/command-line.html
- 原生包：有（随发布包提供）
- 注意：只写已存在的 ~/.aws/amazonq 目录；全局规则无官方机制；--project 写入 .amazonq/rules/modcrafting.md

### Goose (`goose`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host goose`
- 重启：重启 goose 会话
- 官方文档：https://block.github.io/goose/docs/getting-started/using-extensions
- 原生包：有（随发布包提供）
- 注意：config.yaml 使用定位式补丁；flow 写法/锚点会拒绝写入；全局规则在 .goosehints；Windows 配置位于 %APPDATA%\Block\goose\config

### Crush (`crush`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host crush`
- 重启：重启 crush 会话
- 官方文档：https://github.com/charmbracelet/crush
- 原生包：有（随发布包提供）
- 注意：MCP 条目写在 mcp 键下；JSON 旧格式仍支持但已弃用；新格式为 crushrc

### Junie (`junie`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host junie`
- 重启：重启 Junie 会话
- 官方文档：https://www.jetbrains.com/help/junie/get-started-junie.html
- 原生包：有（随发布包提供）
- 注意：guidelines.md 已弃用，改用 AGENTS.md；MCP 的 mcp 父目录不存在时不写

### Zed (`zed`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host zed`
- 重启：重启 Zed
- 官方文档：https://zed.dev/docs/ai/mcp
- 原生包：有（随发布包提供）
- 注意：settings.json 是 JSONC；含注释或尾逗号时安装器拒绝写入（CONFIG_INVALID），请手动合并或用 --print-snippet；context_servers 条目必须是扁平的 source/command/args/env，不是 command 对象

### Warp (`warp`)

- 状态：按文档核对
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host warp`
- 重启：重启 Warp，或在 MCP 设置里重新加载
- 官方文档：https://docs.warp.dev/knowledge-and-collaboration/mcp
- 原生包：有（随发布包提供）
- 注意：全局 MCP 写 ~/.warp/.mcp.json，项目级也可用 .warp/.mcp.json；全局规则在 Settings → AI → Rules（Warp Drive）中维护，没有文件路径

### Pi (`pi`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host pi`
- 重启：重启 pi（/reload 也可重载配置）
- 官方文档：https://pi.dev/docs/latest/configuration
- 原生包：无
- 注意：Pi 的核心不带 MCP，需要先安装适配器：pi install npm:pi-mcp-adapter

### ZCode (`zcode`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host zcode`
- 重启：重启 ZCode 会话
- 官方文档：https://zcode.z.ai/docs/mcp-services
- 原生包：无
- 注意：.zcode 里已有 MCP 配置时不会再读 ~/.agents/mcp.json

### DeepSeek Harness (dsh) (`dsh`)

- 状态：官方命令
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host dsh`
- 重启：必须完整重启 dsh web（插件与 MCP 只在启动时加载）
- 官方文档：https://github.com/deepseek-ai/deepseek-harness
- 原生包：有（随发布包提供）
- 注意：dsh 的扩展全部是插件，安装通过 dsh plugin / dsh mcp add 命令完成，不直写 profile 文件

### Antigravity (`antigravity`)

- 状态：已验证
- 安装：`npx -y github:newstarbar/ModCrafting#release install --host antigravity`
- 重启：在 Antigravity MCP 设置中刷新服务或重启应用
- 官方文档：https://antigravity.google/docs
- 原生包：无
- 注意：支持原生浏览器工作台自动拉起与 ~/.agents/skills 技能发现

### 其它 MCP 客户端 (`generic`)

- 状态：按文档核对
- 安装：`modcrafting install --host generic --config-path <JSON 文件>`
- 重启：重启你的客户端
- 官方文档：https://modelcontextprotocol.io
- 原生包：无
- 注意：必须用 --config-path 指定 JSON 配置文件
