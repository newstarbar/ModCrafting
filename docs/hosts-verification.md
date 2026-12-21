# 宿主验证记录

本文件记录新增宿主的核对来源、日期与证据类型。`documented` 只表示按官方文档核对过路径与字段，不等于真实宿主会话已验证；真实安装、登录和工具调用仍需在对应宿主中单独验收。

| 宿主 | 来源 | 核对日期 | 证据类型 | 备注 |
|---|---|---|---|---|
| Claude Desktop | https://modelcontextprotocol.io/quickstart/user | 2026-12-21 | 官方文档 + 本机配置结构核对 | Windows 写 `%APPDATA%\Claude\claude_desktop_config.json`（macOS 为 `~/Library/Application Support/Claude/`，Linux 为 `~/.config/Claude/`）；只写 `mcpServers` 条目并写 node 绝对路径，不改动其他服务器与设置；未重启真实 Claude Desktop 做会话验收 |
| Gemini CLI | https://github.com/google-gemini/gemini-cli | 2026-11-29 | 官方仓库文档 | `gemini-extension.json` 扩展包结构已校验；未登录真实会话 |
| Qwen Code | https://github.com/QwenLM/qwen-code | 2026-11-29 | 官方仓库文档 | `qwen-extension.json` 扩展包结构已校验；未登录真实会话 |
| Amazon Q Developer CLI | https://docs.aws.amazon.com/amazonq/latest/qdeveloper-ug/command-line.html | 2026-11-29 | AWS 官方文档 | 只写已存在的 `~/.aws/amazonq` 目录；全局规则无官方机制，项目级写入 `.amazonq/rules/` |
| Goose | https://block.github.io/goose/docs/getting-started/using-extensions | 2026-11-29 | 官方文档 | `config.yaml` 使用定位式补丁；flow 写法/锚点拒绝写入；未运行 goose |
| Crush | https://github.com/charmbracelet/crush | 2026-11-29 | 官方仓库文档 | `mcp` 键下的 JSON 结构已校验；旧 JSON 格式已弃用 |
| Cline | https://docs.cline.bot/mcp/configuring-mcp-servers | 2026-11-29 | 官方文档 | `~/.cline/data/settings/cline_mcp_settings.json`；`CLINE_DIR`/`CLINE_DATA_DIR`/`CLINE_MCP_SETTINGS_PATH` 覆盖优先，旧 globalStorage 仅在文件存在时回退 |
| Roo Code | https://docs.roocode.com/features/mcp/using-mcp-in-roo | 2026-11-29 | 官方文档 | 写入三个 VS Code 渠道（Code / Insiders / VSCodium）的 globalStorage；项目级使用 `.roo/mcp.json` |
| Kiro | https://kiro.dev/docs | 2026-11-29 | 官方文档 | Power 与 hooks 模板待真实宿主确认；只写 `KIRO_HOME` 下已存在的 settings/skills/steering 目录 |
| Junie | https://www.jetbrains.com/help/junie/get-started-junie.html | 2026-11-29 | JetBrains 官方文档 | `~/.junie/mcp/mcp.json` + `AGENTS.md`；`guidelines.md` 已弃用 |
| Zed | https://zed.dev/docs/ai/mcp | 2026-11-29 | 官方文档 | 扁平 `context_servers`；Windows `%APPDATA%\Zed`，macOS/Linux `~/.config/zed`；JSONC 含注释或尾逗号时拒绝写入 |
| Warp | https://docs.warp.dev/knowledge-and-collaboration/mcp | 2026-11-29 | 官方文档 | `~/.warp/.mcp.json` + 项目 `WARP.md`；全局规则在 Warp Drive，无文件路径 |
