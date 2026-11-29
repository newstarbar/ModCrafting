# Agent 适配分层全覆盖设计

- 日期：2026-11-23
- 状态：已确认，待实施
- 范围：`release` 分支的宿主适配层、安装器、Agent 原生包、发布资产与文档
- 决策来源：用户选择「分层全覆盖」「CLI + IDE 两组」「分层验收」「统一 Agent-Packs」「规则 + 命令，钩子限定」

## 1. 背景与问题

当前 `release` 线的安装器已经支持 15 个宿主，但适配深度和发布形态不一致：

- `packages/modcrafting-cli/lib/hosts.mjs` 只描述 MCP 配置和技能目录，没有 rules、commands、hooks 与原生包字段。
- 原生包分散在 Codex、Claude Code、Qoder、WorkBuddy/CodeBuddy 专用脚本中，新增宿主要复制一套流程。
- Release 的 `ModCrafting-Fabric-Multi-Host-<tag>.zip` 实际只含 Codex、Claude Code、Qoder；其余宿主只能靠安装器写 MCP，缺少可分发的规则、命令和说明。
- README、`docs/install.md` 与代码各维护一份宿主表，容易出现漂移。

因此“更完善全面”的瓶颈不是再写几条配置路径，而是缺少统一的能力模型、可复用的写入器和统一的发布/文档生成链路。

## 2. 目标与非目标

### 目标

1. 建立单一宿主目录，描述每个宿主的 MCP、Skills、Rules、Commands、Hooks 与原生包能力。
2. 用通用能力写入器完成安装、幂等更新、精确卸载和 `doctor` 体检。
3. 第一批新增 11 个宿主：CLI 组 Gemini CLI、Qwen Code、Amazon Q Developer CLI、Goose、Crush；IDE 组 Cline、Roo Code、Kiro、Junie、Zed、Warp。
4. 产出统一 `ModCrafting-Agent-Packs-<tag>.zip`，并扩展 Multi-Host ZIP 到所有插件型宿主。
5. README、`docs/install.md`、`docs/hosts.md` 与宿主目录保持同源，CI 拦截漂移。
6. 保持 CLI 零运行时依赖、无构建产物、现有 15 个宿主行为不变。

### 非目标

- 不新增 MCP 工具，不改 Core、游戏准备、构建或测试逻辑。
- 不复活 Electron/Desktop，不实现宿主账号自动登录或模型聊天自动化。
- 不向 Cursor Marketplace、Kiro Power 市场等第三方市场发布，只产出本地可校验的包与安装说明。
- 不引入新的运行时依赖，不新增需要人工维护的版本文件。
- 不把“配置写入成功”说成“宿主真实对话已验证”。

## 3. 状态定义

| 状态 | 含义 | 写入行为 |
|---|---|---|
| `verified` | 官方文档与真实配置布局都核对过 | 允许按目录/文件创建父目录 |
| `documented` | 只按官方文档核对，尚未在真实宿主布局确认 | 父目录不存在就不写，不创建猜测的深层路径 |
| `delegated` | 宿主只接受官方命令安装 | 转交宿主 CLI，不直写配置文件 |

`manual` 是能力级标记，不是宿主状态：宿主没有稳定文件路径时，安装器只输出片段与步骤，并明确报告未写入。

现有 `partial`（Trae、Kimi）迁移为 `documented`，保留“父目录存在才写”的原有行为；`verified: 'yes'` 迁移为 `verified`；`config.kind === 'cli'` 的 DeepSeek Harness 迁移为 `delegated`。

## 4. 架构

### 4.1 单一宿主目录

升级 `packages/modcrafting-cli/lib/hosts.mjs`，每条记录保留现有字段，并新增 `status` 与 `capabilities`：

```js
{
  id: 'gemini',
  aliases: ['gemini-cli'],
  label: 'Gemini CLI',
  docsUrl: 'https://github.com/google-gemini/gemini-cli',
  status: 'documented',
  restartHint: '重启 Gemini CLI 会话',
  detect: { env: ['GEMINI_CLI', 'GEMINI_HOME'], paths: (ctx) => [path.join(ctx.home, '.gemini')] },
  quirks: ['父目录不存在时不写配置；扩展包走 Agent-Packs'],
  capabilities: {
    mcp: {
      kind: 'json',
      entryShape: 'mcpServers',
      paths: (ctx) => [path.join(ctx.home, '.gemini', 'settings.json')],
      rootKey: ['mcpServers'],
      createParents: false,
      entry: (ctx) => stdioEntry(ctx)
    },
    skills: { global: (ctx) => [path.join(ctx.home, '.gemini', 'skills')], project: () => '.gemini/skills' },
    rules: {
      global: [{ file: (ctx) => path.join(ctx.home, '.gemini', 'GEMINI.md'), block: false }],
      project: [{ file: () => 'GEMINI.md', block: false }]
    },
    commands: {
      global: (ctx) => path.join(ctx.home, '.gemini', 'commands'),
      project: () => '.gemini/commands',
      format: 'toml'
    },
    hooks: null,
    native: {
      kind: 'gemini-extension',
      template: 'plugins/modcrafting-agent-packs/gemini-cli'
    }
  }
}
```

约束：

- 所有路径都是函数，接受重定向后的 `home`、`appData`、`configHome`，测试可在临时 HOME 下运行。
- `capabilities` 中未声明的能力视为不支持；不允许在写入器里再写宿主判断分支。
- `mcp.entryShape` 描述宿主条目形状（`mcpServers`、`opencode.mcp`、`zed.context_servers`、`goose.extensions`、`crush.mcp` 等），写入器按 shape 分派，不按 host id 写分支。
- `plugin` 字段保留为宿主插件安装提示（错误信息用）；`native` 只描述可生成的原生包，两者不重复维护。
- `native.template` 指向手写模板目录；生成器只复制和替换版本/指纹，不重新手写全部内容。
- 别名、id 唯一；`generic` 保持兜底宿主，不参与自动检测。

### 4.2 能力写入器

| 模块 | 职责 | 说明 |
|---|---|---|
| `lib/configs.mjs` | MCP 配置写入 | 从 `capabilities.mcp` 读取描述；按 `kind` / `entryShape` 分派，保留 JSON 合并、Codex TOML 定点补丁和官方命令委派 |
| `lib/skills.mjs` | Skills 安装/卸载 | 支持目录式与扁平式布局；未验证目录不创建 |
| `lib/rules.mjs`（新） | 上下文/规则写入 | 专用文件整文件托管；共享文件用托管块；写前备份、幂等、可回滚 |
| `lib/host-commands.mjs`（新） | 命令文件写入 | 管理命令目录下的 Markdown/TOML 文件，按 SHA-256 记账 |
| `lib/goose.mjs`（新） | Goose YAML 合并 | `kind: 'yaml'` 的格式适配器；只做定位式补丁，拒绝锚点、流式写法与重复键 |
| `lib/hooks.mjs`（新） | 可选钩子 | 仅对声明了 hooks 能力的宿主启用，第一批只给 Kiro |

格式差异全部由描述符里的 `kind` / `entryShape` 表达；写入器只按格式分派，不按宿主 id 写分支。命名注意：现有 `lib/commands.mjs` 是 CLI 命令编排，新增的命令文件写入器命名为 `lib/host-commands.mjs`，避免混淆。

写入规则：

- 顺序：`mcp → skills → rules → commands → hooks`。
- 每写一个文件前 `assertWritablePath`，内容不变则不写、不备份；写前生成 `.bak`，最多保留 5 份。
- rules 共享文件使用 `<!-- modcrafting:begin -->` / `<!-- modcrafting:end -->`；块外内容不动；块内被用户修改则保留并在报告中标记 `kept`。
- commands 与 skills 记录 SHA-256；卸载时只删内容未变的文件，用户改过的保留并告警。
- 任何单文件失败只中止当前宿主，已完成的能力保留在 state 中，其他宿主继续；不伪造跨宿主事务。
- `--dry-run` 不写任何文件；`--print-snippet` 输出 MCP、rules、commands 的片段/路径，manual 能力只输出步骤。

### 4.3 原生包生成器

新增 `scripts/hosts/stage-agent-packs.mjs`：

1. 读取 `temp/plugin-artifacts/modcrafting-fabric`（或 `temp/bundle-artifacts/modcrafting-bundle`）与宿主目录的 `native.template`。
2. 复制共享 bundle、3 个 `SKILL.md`、许可证、图标；复制手写模板中的宿主专属文件。
3. 写入 `pack.json`：`{ packVersion: 1, host, hostLabel, version, status, capabilities, files, mcpSnippet }`，不含时间戳，保证同输入字节一致。
4. 按宿主格式做结构校验；无法安全生成时明确失败，不产出半成品。
5. 输出到 `temp/agent-packs/<host>/`，再由发布打包器压成一个 ZIP。

每个包都包含 `README.md`，写清：安装方式（可直接安装 / 复制 starter pack）、MCP 片段、验证步骤、卸载方式、验证状态与未验证项。

### 4.4 文档矩阵生成

新增 `scripts/hosts/generate-matrix.mjs`：

- 从宿主目录生成 `docs/hosts.md`（完整矩阵 + 每宿主安装/排错）。
- 生成 README 与 `docs/install.md` 中 `<!-- hosts:begin -->` / `<!-- hosts:end -->` 之间的表格。
- 生成每个 Agent Pack 的 README。
- 新增 npm 脚本：`hosts:matrix`（写入生成结果）与 `hosts:check`（只读比对，`generate-matrix.mjs --check`）；CI 在漂移时失败，机制与 `claude:check` 一致。

### 4.5 数据流

```
plugin:build → plugin:stage → bundle:stage
                                  │
        ┌─────────────────────────┴─────────────────────────┐
        │                                                   │
  modcrafting install --host <id>                 release:package
  mcp → skills → rules → commands → hooks          ├─ stage-hosts（Multi-Host）
        │                                          ├─ stage-agent-packs（Agent-Packs）
  state.json（每个托管文件）                        ├─ Qoder / MCP / Skills / Offline
        │                                          └─ Release-Info + SHA256SUMS
  uninstall 按记录精确回滚
```

## 5. 宿主矩阵

### 5.1 现有 15 个宿主能力盘点

| 宿主 | MCP | Skills | Rules | Commands | Hooks | Native | 迁移后状态 |
|---|---|---|---|---|---|---|---|
| Codex | ✓ | ✓ | — | — | — | Codex Plugin | verified |
| Claude Code | ✓ | ✓ | — | — | — | Claude Plugin + marketplace | verified |
| Cursor | ✓ | ✓ | — | — | — | — | verified |
| Devin CLI | ✓ | ✓ | — | — | — | — | verified |
| Devin Desktop (Windsurf) | ✓ | ✓ | — | — | — | — | verified |
| OpenCode | ✓ | ✓ | — | — | — | — | verified |
| Pi | ✓ | ✓ | — | — | — | — | verified |
| ZCode | ✓ | ✓ | — | — | — | — | verified |
| DeepSeek Harness | 官方命令 | — | — | — | — | 官方插件 | delegated |
| Qoder | ✓ | ✓ | — | — | — | Qoder Plugin ZIP | verified |
| Trae | ✓ | 未验证 | — | — | — | — | documented |
| WorkBuddy | ✓ | ✓ | 原生包内 | 原生包内 | 原生包内 | WorkBuddy Plugin + 专家包 | verified |
| CodeBuddy Code | ✓ | ✓ | 原生包内 | 原生包内 | 原生包内 | 同 WorkBuddy 包 | verified |
| GitHub Copilot CLI | ✓ | ✓ | — | — | — | — | verified |
| Kimi Code CLI | ✓ | — | — | — | — | — | documented |
| generic | 指定文件 | — | — | — | — | — | manual 兜底 |

现有 15 个宿主在本轮只做结构迁移，不改变写入路径、技能目录和退出码；`partial` 语义改为 `documented`。

### 5.2 第一批新增 11 个宿主

以下路径为候选路径，实施时逐项按官方文档核对；核对前一律 `documented`，父目录不存在不写。

| 宿主 | MCP 写入 | Skills | Rules / 上下文 | Commands | 原生包 | 初始状态 |
|---|---|---|---|---|---|---|
| Gemini CLI (`gemini`) | `~/.gemini/settings.json` → `mcpServers` | 核对后写入扩展/技能目录 | `GEMINI.md` | `~/.gemini/commands/*.toml` | Gemini 扩展包 | documented |
| Qwen Code (`qwen`) | `~/.qwen/settings.json` → `mcpServers` | 核对后写入 | `QWEN.md` | `~/.qwen/commands/*.md`（Markdown，`{{args}}`；TOML 已弃用） | Qwen 扩展包 | documented |
| Amazon Q Developer CLI (`amazon-q`) | `~/.aws/amazonq/mcp.json` | — | 项目级 `.amazonq/rules/*.md`（无官方全局规则） | — | CLI 配置 starter pack | documented |
| Goose (`goose`) | Windows `%APPDATA%\Block\goose\config\config.yaml`；macOS `$XDG_CONFIG_HOME/goose/config.yaml` 或 `~/.config/goose/config.yaml`；Linux 同 macOS；绝对 `GOOSE_PATH_ROOT` 覆盖为 `<root>/config/config.yaml` | — | 全局 `.goosehints`；项目 `AGENTS.md` | — | Goose starter pack | documented |
| Crush (`crush`) | `$XDG_CONFIG_HOME/crush/crush.json` → `mcp`（Windows 默认 `%USERPROFILE%\.config\crush`；JSON 旧格式已弃用，新格式为 crushrc） | — | `CRUSH.md`（全局配置目录 + 项目） | — | Crush starter pack | documented |
| Cline (`cline`) | `~/.cline/data/settings/cline_mcp_settings.json`（绝对 `CLINE_DIR` / `CLINE_DATA_DIR` / `CLINE_MCP_SETTINGS_PATH` 覆盖；任一显式覆盖生效时不回退旧 globalStorage）；旧 VS Code globalStorage 仅在文件已存在时回退 | — | 全局 `~/.cline/rules/modcrafting.md`；项目 `.cline/rules/modcrafting.md` | `~/.cline/workflows/*.md`、`.cline/workflows/*.md`（不替换 `$ARGUMENTS`） | Cline 规则+工作流包 | documented |
| Roo Code (`roo`) | VS Code globalStorage `.../rooveterinaryinc.roo-cline/settings/mcp_settings.json`；项目级 `.roo/mcp.json` | — | 全局 `~/.roo/rules/*.md`；项目 `.roo/rules/*.md` | 全局 `~/.roo/commands/*.md`；项目 `.roo/commands/*.md` | Roo 规则+命令包 | documented |
| Kiro (`kiro`) | `~/.kiro/settings/mcp.json`（尊重 `KIRO_HOME`） | 核对后写入 | `.kiro/steering/*.md` | — | Kiro Power（steering + MCP）与可选全局 hooks | documented |
| Junie (`junie`) | `~/.junie/mcp/mcp.json`（尊重 `JUNIE_HOME`） | — | 全局 `~/.junie/AGENTS.md`；项目 `.junie/AGENTS.md`（`guidelines.md` 已弃用） | — | Junie starter pack | documented |
| Zed (`zed`) | Windows `%APPDATA%\Zed\settings.json`；其它平台 `$XDG_CONFIG_HOME/zed/settings.json`，未设置时 `~/.config/zed/settings.json`（macOS 同样走 `~/.config`，不是 `~/Library/Application Support`） → 扁平 `context_servers`（JSONC；含注释/尾逗号时拒绝写入） | — | 全局 `<zed 配置目录>/AGENTS.md`；项目 `.rules` | — | Zed 配置包 | documented |
| Warp (`warp`) | `~/.warp/.mcp.json`（项目级也可用 `.warp/.mcp.json`）→ `mcpServers` | — | 项目 `WARP.md`；全局规则只在 Settings → AI → Rules（Warp Drive）中维护 | — | Warp starter pack | documented |

能力边界：

- **MCP**：JSON/TOML 走通用写入器；Goose 增加零依赖 YAML 定位式补丁；Cline/Roo 的 VS Code globalStorage 只写已存在的文件，不猜测创建深层目录；Warp 写 `~/.warp/.mcp.json`。父目录不存在时保持 `documented` 的“不创建”语义。
- **Skills**：只对官方确认有技能目录的宿主直接安装；未确认的宿主把 3 个 `SKILL.md` 放进原生包，由 rules 文件指向包内路径，不创建猜测目录。
- **Rules**：优先写宿主专用文件；必须写共享 `AGENTS.md` 时用托管块。默认只装全局，`--project` 才写当前工程。Cline 用 `~/.cline/rules/` 与 `.cline/rules/`，Roo 用 `~/.roo/rules/` 与 `.roo/rules/`，Junie 用 `AGENTS.md`，Zed 用配置目录 `AGENTS.md` 与项目 `.rules`；Warp 只有项目级 `WARP.md`，全局规则在 Warp Drive UI 中维护。
- **Commands**：只给有明确命令机制的 4 个宿主（Gemini、Qwen、Cline workflows、Roo commands），内容复用 Qoder 的 `build` / `inspect` / `test` 三命令，不另写一套。Gemini 用 TOML + `{{args}}`，Qwen 用 Markdown + `{{args}}`（省略 `argument-hint`），Roo 用 Markdown + `$ARGUMENTS`，Cline workflows 不替换参数，正文使用自然语言说明占位短语且不带 `argument-hint`。
- **Hooks**：第一批为 Kiro 提供一个可选的 standalone 全局 `v1` 钩子（`SessionStart`，IDE 与 CLI V3 会话启动时触发；CLI 未实测，提示创建/恢复 session），默认不启用；其他宿主不装钩子。
- **原生包**：真正可安装的只有 Gemini 扩展、Qwen 扩展、Kiro Power；其余是“规则 + 命令 + MCP 片段 + README”的 starter pack，文档必须区分，不把复制目录说成安装。
- **别名**：新增宿主至少提供 `gemini-cli`、`qwen-code`、`q` / `amazonq`、`roo-code`；别名与 id 一样参与 `--host` 解析和文档矩阵。

### 5.3 Agent-Packs 目录

```
agent-packs/
  README.md
  gemini-cli/   gemini-extension.json, GEMINI.md, commands/, skills/, pack.json, README.md
  qwen-code/    qwen-extension.json, QWEN.md, commands/*.md（Markdown）, skills/, pack.json, README.md
  kiro/         POWER.md, mcp.json, steering/, hooks/（可选）, pack.json, README.md
  cline/        .cline/rules/modcrafting.md, .cline/workflows/*.md, mcp-snippet.json, skills/, pack.json, README.md
  roo-code/     .roo/rules/modcrafting.md, .roo/commands/*.md, mcp-snippet.json, skills/, pack.json, README.md
  amazon-q/     mcp-snippet.json, .amazonq/rules/modcrafting.md, pack.json, README.md
  goose/        config-snippet.yaml, AGENTS.md（项目规则）, pack.json, README.md（全局 .goosehints 见 README）
  crush/        config-snippet.json, CRUSH.md, pack.json, README.md
  junie/        .junie/AGENTS.md, mcp-snippet.json, pack.json, README.md
  zed/          settings-snippet.json, .rules, pack.json, README.md
  warp/         WARP.md, mcp-snippet.json, pack.json, README.md
```

手写模板放在 `plugins/modcrafting-agent-packs/<host>/`，与 `plugins/modcrafting-workbuddy/` 的“手写部分 + 共享产物”模式一致；生成器只复制和替换版本/指纹。

## 6. 安装、状态与卸载

### 6.1 state 结构

`~/.modcrafting/state.json` 中每个宿主记录扩展为：

```json
{
  "installs": {
    "gemini": {
      "bundleVersion": "0.2.2",
      "configFile": "C:\\Users\\me\\.gemini\\settings.json",
      "entry": { "command": "node", "args": ["C:\\Users\\me\\.modcrafting\\versions\\0.2.2\\dist\\mcp-server.js"] },
      "skills": [{ "file": "C:\\Users\\me\\.gemini\\skills\\modcrafting-start\\SKILL.md", "scope": "global", "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" }],
      "rules": [{ "file": "C:\\Users\\me\\.gemini\\GEMINI.md", "scope": "global", "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "block": false }],
      "commands": [{ "file": "C:\\Users\\me\\.gemini\\commands\\mc-build.toml", "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" }],
      "hooks": []
    }
  }
}
```

旧 state（没有 `rules` / `commands` / `hooks`）必须能正常读取和卸载；缺失字段按空数组处理。

### 6.2 安装与幂等

- `install` 逐宿主、逐能力执行；每个能力返回 `created` / `updated` / `unchanged` / `manual` / `kept`。
- 第二次安装必须全部 `unchanged`，不产生 `.bak`。
- `--dry-run` 返回将写入的内容与动作，不落盘；`--print-snippet` 只输出片段/路径。
- `--project` 写入当前工程，记录绝对路径与 scope；默认只装全局。
- 单宿主失败时保留已完成能力的 state，返回该错误的退出码；其他宿主继续。

### 6.3 卸载

- `uninstall` 反向执行 `hooks → commands → rules → skills → mcp`。
- 只删除 state 中记录且内容未变的文件/块；用户改过的保留，报告 `kept`。
- 删除后清理空目录，但不删除宿主自己的目录。
- `mcp --remove` / `skills --remove` 保持现有边界，只处理各自能力。

### 6.4 doctor

`doctor --json` 每宿主新增：

```json
{
  "capabilities": {
    "mcp": { "supported": true, "installed": true, "file": "C:\\Users\\me\\.gemini\\settings.json" },
    "skills": { "supported": true, "installed": 3, "total": 3 },
    "rules": { "supported": true, "installed": true, "file": "C:\\Users\\me\\.gemini\\GEMINI.md", "current": true },
    "commands": { "supported": true, "installed": 3, "total": 3 },
    "hooks": { "supported": true, "installed": 0, "enabled": false },
    "native": { "available": true, "installHint": "npx -y github:newstarbar/ModCrafting#release install --host gemini" }
  }
}
```

`problems` 覆盖：MCP 条目缺失或指纹不符、技能过期、rules 托管块冲突、manual 能力未配置、原生包可用但未安装。新增 `CONFIG_CONFLICT` 仍返回退出码 3（共享文件托管块损坏/嵌套）。

为兼容现有脚本，`doctor --json` 继续输出 `verified` 字段（由 `status` 映射：`verified → yes`、`documented → partial`、`delegated → no`），并新增 `status`；不删除旧字段。

## 7. 发布产物与文档

### 7.1 Release 资产

- 新增 `ModCrafting-Agent-Packs-<tag>.zip`：11 个宿主目录 + 顶层 README + 每个包的 `pack.json` 与安装说明。
- `ModCrafting-Fabric-Multi-Host-<tag>.zip` 扩展为所有插件型宿主：Codex、Claude Code、Qoder、WorkBuddy/CodeBuddy。WorkBuddy/CodeBuddy 复用 `workbuddy:stage` 的已校验目录，不在 `stage-hosts` 里重新拼装 hooks/commands；发布顺序固定为 `workbuddy:stage → stage-hosts → stage-agent-packs → release:package`。
- `scripts/release/package-release.mjs` 调用 `stageAgentPacks`，`Release-Info` 增加 `packages.agentPacks` 与包指纹；`SHA256SUMS` 自动覆盖新资产。
- 既有资产名、安装器下载 URL 契约、`bundle.json` 契约不变。
- 包校验拒绝：绝对路径、`../` 逃逸、缺失清单文件、bundle 指纹不一致、未替换占位符；沿用 WorkBuddy 校验器的路径与内容规则。

### 7.2 文档

- `docs/hosts.md`：完整 26 宿主矩阵、每宿主安装/排错、能力与状态。
- README 与 `docs/install.md` 的宿主表由同一数据源生成，使用 `<!-- hosts:begin -->` / `<!-- hosts:end -->` 标记。
- `docs/host-distribution.md` 更新 Stage 与安装器职责、Agent-Packs 说明。
- 每个包 README 写清“可直接安装”与“复制 starter pack”的区别、验证状态与未验证项。
- 新增 `docs/hosts-verification.md` 记录每个宿主的核对来源、日期与证据类型；`docs/README.md` 加入 `docs/hosts.md` 与验证记录入口。
- 手写包模板放在 `plugins/modcrafting-agent-packs/<host>/`，不进入 `modcrafting-fabric` 插件包；AGENTS.md 架构清单同步补充该目录。
- 版本 bump 仍为根 `package.json`、`plugins/modcrafting-fabric/.codex-plugin/plugin.json`、`plugins/modcrafting-fabric/compatibility.json` 三处，不新增人工版本点。

## 8. 测试与验收

### 8.1 自动化测试

| 测试 | 内容 |
|---|---|
| 宿主目录契约 | 26 个具名宿主 + generic 的 id/别名唯一、能力描述完整、状态合法、重定向 HOME/APPDATA 路径可用 |
| 写入器单测 | rules 专用文件与共享块（插入、幂等、CRLF、用户改块保留）、commands 增删改、Goose YAML 合并与拒写、Zed `context_servers`、JSONC（注释与尾逗号）拒绝写入及 macOS/XDG 路径、Cline `~/.cline`/`CLINE_DIR`/`CLINE_DATA_DIR`/`CLINE_MCP_SETTINGS_PATH` 与 globalStorage 回退及覆盖优先级、Roo 三个 VS Code 渠道与 `roo-code` 别名、Junie `JUNIE_HOME`、Warp `~/.warp/.mcp.json` 与项目 `WARP.md` |
| CLI 端到端 | 全部可直写宿主：安装 → 第二次 `unchanged` → 卸载无残留；旧 state 可读 |
| 发布包 | 每个 Agent Pack 清单存在、无绝对路径/`../`、占位符已替换、bundle 指纹一致、skills 齐全 |
| 文档漂移 | `hosts:check` 比对生成内容与仓库文件 |
| 回归 | 现有 15 个宿主行为、退出码、`plugin:smoke`、`cli:test` 不变 |

### 8.2 验收边界

- CI 验证：类型检查、CLI 测试、宿主写入器测试、Agent-Packs 结构校验、MCP 协议 Smoke、离线 Fabric-Bench。
- 不在 CI 登录任何宿主，不运行真实模型聊天。
- 真实宿主登录、新会话工具调用、游戏实机玩法列为宿主侧验收；`documented` 升 `verified` 前必须补充真实布局证据。
- `docs/hosts-verification.md` 记录每个宿主的核对来源、核对日期、证据类型（官方文档 / 真实配置 / 真实会话），不把结构校验写成真实会话通过。

## 9. 分批实施

| 阶段 | 内容 | 完成信号 |
|---|---|---|
| P0 基础层 | 宿主目录重构、状态三档迁移、`verified === 'yes'` 判断迁移、矩阵生成器 | 现有 15 宿主行为不变，测试全绿 |
| P1 写入器 | rules/commands/state/doctor；Gemini CLI 与 Kiro 试点 | 安装→幂等→卸载闭环通过 |
| P2 CLI 组 | Amazon Q、Goose（YAML）、Crush；Gemini/Qwen 扩展包 | 5 个 CLI 宿主可安装，扩展包结构校验通过 |
| P3 IDE 组 | Cline、Roo Code、Junie、Zed、Warp；starter pack | 6 个 IDE 宿主可安装（Cline/Roo/Junie/Zed/Warp 均按文件写入），starter pack 校验通过 |
| P4 发布 | Agent-Packs ZIP、Multi-Host 扩宿主、Release-Info/校验和/说明 | 本地发布包含新资产且校验通过 |
| P5 验收 | 全量测试、包校验、宿主侧验证清单；按版本规则递增 | CI 全绿，版本与候选包就绪 |

每阶段独立提交，保持 `release` 分支可发布；P0 仅结构迁移，不改变用户可见行为。

## 10. 风险与对策

| 风险 | 对策 |
|---|---|
| 宿主配置格式随版本变化 | 新宿主一律 `documented`，父目录不存在不写；`doctor` 显示路径与官方文档链接；`--print-snippet` 永远可用 |
| YAML 无零依赖安全解析 | Goose 只做定位式文本补丁；遇锚点、流式写法、重复键退出 3 并给手工片段，不整体重写 |
| VS Code 衍生版本路径不同 | Cline/Roo 检测 Code、Insiders、VSCodium 等已存在目录；globalStorage 只在文件已存在时回退，不创建猜测路径 |
| IDE 配置格式与路径随版本变化 | Cline/Roo 按已存在目录写入；Zed 遇 JSONC 拒绝（退出码 3）并提示手动合并或 `--print-snippet`；Junie/Warp 保持 `documented`，真实布局确认后再升 `verified` |
| 技能目录未验证 | 不直接装进宿主，先放原生包并由 rules 指向；确认后再升级为直接安装 |
| 共享 `AGENTS.md` 被用户修改 | 只用托管块，块外不动；块内变更保留并告警 |
| 发布资产契约被破坏 | 既有资产名与 `bundle.json` 不变；新资产只增不改；校验和覆盖新资产 |
| 范围膨胀 | 不新增 MCP 工具、不改游戏/构建逻辑、不做宿主账号自动化、不发布第三方市场 |

## 11. 成功标准

1. 宿主目录覆盖 26 个具名宿主（现有 15 + 新增 11），外加 generic 兜底；每个都有 `--host` id、`doctor` 输出和文档行。
2. 新宿主 `install --host <id>` 能按声明写入 MCP、rules、commands；第二次安装全部 `unchanged`；`uninstall` 无残留。
3. 现有 15 个宿主的配置路径、技能目录、退出码和卸载行为不回归。
4. `ModCrafting-Agent-Packs-<tag>.zip` 可生成并通过结构校验；Multi-Host ZIP 覆盖所有插件型宿主；Release-Info 与 SHA256SUMS 包含新资产。
5. README、`docs/install.md`、`docs/hosts.md` 与宿主目录同源，`hosts:check` 在 CI 通过。
6. CLI 仍为零运行时依赖、无构建产物，`npx github:` 安装通道不变。

## 12. 参考文件

- `packages/modcrafting-cli/lib/hosts.mjs`、`configs.mjs`、`skills.mjs`、`commands.mjs`、`state.mjs`
- `packages/modcrafting-cli/test/hosts.test.mjs`
- `scripts/plugin/stage-hosts.mjs`、`stage-workbuddy.mjs`、`validate-workbuddy.mjs`
- `scripts/release/package-release.mjs`
- `scripts/hosts/`（新生成与校验脚本）、`plugins/modcrafting-agent-packs/`（新模板目录）
- `docs/install.md`、`docs/host-distribution.md`、`docs/agent-integration-boundaries.md`
- `docs/hosts.md`、`docs/hosts-verification.md`（新生成/记录）
- `README.md`、`AGENTS.md`、`RELEASE.md`
