/**
 * Host registry: one record per supported Agent, all facts in one place.
 *
 * Every path is a function so a redirected HOME/APPDATA (tests, CI) is honoured.
 * `verified` means "checked against the host's current documentation and a real
 * config file layout"; `partial` hosts only get writes when their parent
 * directory already exists, and the installer never guesses a deep path.
 */
import path from 'node:path'
import { inside } from './paths.mjs'

export const SERVER_NAME = 'modcrafting-fabric'
export const SKILL_NAMES = ['modcrafting-plan', 'modcrafting-start', 'fabric-mod-development', 'fabric-game-validation']

const posix = (ctx) => ctx.platform !== 'win32'

function firstExisting(candidates, fsExists) {
  for (const candidate of candidates) if (fsExists(candidate)) return candidate
  return candidates[0]
}

/** Standard stdio entry used by most hosts. */
function stdioEntry(ctx, extra = {}) {
  return { command: ctx.node, args: [ctx.script, ...ctx.flags], env: { MODCRAFTING_DATA: ctx.dataDir }, ...extra }
}

/** Kiro ignores relative paths, filesystem roots, the home directory and its ancestors. */
const kiroHome = (ctx) => {
  const fallback = path.join(ctx.home, '.kiro')
  const configured = ctx.env?.KIRO_HOME
  if (!configured || !path.isAbsolute(configured)) return fallback
  const resolved = path.resolve(configured)
  if (path.parse(resolved).root === resolved) return fallback
  if (inside(resolved, ctx.home)) return fallback
  return resolved
}

/**
 * Goose uses the OS app-config strategy on Windows
 * (`%APPDATA%\Block\goose\config`) and the XDG strategy on macOS and Linux
 * (`$XDG_CONFIG_HOME/goose` or `~/.config/goose`).
 * An absolute `GOOSE_PATH_ROOT` replaces that root.
 */
export function gooseConfigDir(ctx) {
  const configured = ctx.env?.GOOSE_PATH_ROOT
  if (configured && path.isAbsolute(configured)) return path.join(path.resolve(configured), 'config')
  if (ctx.platform === 'win32') return path.join(ctx.appData, 'Block', 'goose', 'config')
  const xdg = ctx.env?.XDG_CONFIG_HOME
  const configHome = xdg && path.isAbsolute(xdg) ? path.resolve(xdg) : path.join(ctx.home, '.config')
  return path.join(configHome, 'goose')
}

/** Crush reads `$XDG_CONFIG_HOME/crush`; an absolute `CRUSH_GLOBAL_CONFIG` points at that directory. */
export function crushConfigDir(ctx) {
  const configured = ctx.env?.CRUSH_GLOBAL_CONFIG
  if (configured && path.isAbsolute(configured)) return path.resolve(configured)
  return path.join(ctx.env?.XDG_CONFIG_HOME || path.join(ctx.home, '.config'), 'crush')
}

/** Cline moved its state root to `~/.cline`; an absolute `CLINE_DIR` replaces it. */
export function clineRoot(ctx) {
  const configured = ctx.env?.CLINE_DIR
  if (configured && path.isAbsolute(configured)) return path.resolve(configured)
  return path.join(ctx.home, '.cline')
}

/** Cline stores MCP under `<root>/data`; an absolute `CLINE_DATA_DIR` replaces that data root. */
export function clineDataRoot(ctx) {
  const configured = ctx.env?.CLINE_DATA_DIR
  if (configured && path.isAbsolute(configured)) return path.resolve(configured)
  return path.join(clineRoot(ctx), 'data')
}

/** An absolute `CLINE_MCP_SETTINGS_PATH` replaces the MCP settings file itself. */
export function clineMcpSettingsPath(ctx) {
  const configured = ctx.env?.CLINE_MCP_SETTINGS_PATH
  if (configured && path.isAbsolute(configured)) return path.resolve(configured)
  return path.join(clineDataRoot(ctx), 'settings', 'cline_mcp_settings.json')
}

/** Any absolute Cline override is authoritative; legacy globalStorage must not win. */
export function clineHasExplicitOverride(ctx) {
  return ['CLINE_MCP_SETTINGS_PATH', 'CLINE_DIR', 'CLINE_DATA_DIR'].some((name) => {
    const value = ctx.env?.[name]
    return typeof value === 'string' && path.isAbsolute(value)
  })
}

/** Cline and Roo Code are VS Code extensions; older installs keep MCP in globalStorage. */
function vscodeGlobalStorageDirs(ctx, extension) {
  return ['Code', 'Code - Insiders', 'VSCodium'].map((flavor) =>
    path.join(ctx.appData, flavor, 'User', 'globalStorage', extension))
}

/** Junie keeps MCP under `<home>/mcp`; an absolute `JUNIE_HOME` replaces the root. */
export function junieHome(ctx) {
  const configured = ctx.env?.JUNIE_HOME
  if (configured && path.isAbsolute(configured)) return path.resolve(configured)
  return path.join(ctx.home, '.junie')
}

/**
 * Zed uses `%APPDATA%\Zed` on Windows. macOS and Linux both follow
 * `$XDG_CONFIG_HOME/zed`, defaulting to `~/.config/zed` even on macOS.
 */
export function zedConfigDir(ctx) {
  if (ctx.platform === 'win32') return path.join(ctx.appData, 'Zed')
  const configured = ctx.env?.XDG_CONFIG_HOME
  const configHome = configured && path.isAbsolute(configured) ? path.resolve(configured) : path.join(ctx.home, '.config')
  return path.join(configHome, 'zed')
}

export const HOSTS = [
  {
    id: 'claude',
    aliases: ['claude-code'],
    label: 'Claude Code',
    docsUrl: 'https://code.claude.com/docs',
    verified: 'yes',
    restartHint: '重启 claude 会话；用 /mcp 确认已连接',
    config: {
      kind: 'json',
      paths: (ctx) => [path.join(ctx.home, '.claude.json')],
      rootKey: ['mcpServers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx)
    },
    skills: { global: (ctx) => [path.join(ctx.home, '.claude', 'skills')], project: () => '.claude/skills' },
    plugin: { dir: '.claude-plugin', install: 'claude plugin marketplace add newstarbar/ModCrafting' },
    detect: { env: ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_PROJECT_DIR'], paths: (ctx) => [path.join(ctx.home, '.claude'), path.join(ctx.home, '.claude.json')] },
    quirks: ['~/.claude.json 同时保存会话状态，文件较大或刚被写入时改用 claude mcp add -s user']
  },
  {
    id: 'claude-desktop',
    aliases: ['claude-app', 'claude-desktop-app'],
    label: 'Claude Desktop',
    docsUrl: 'https://modelcontextprotocol.io/quickstart/user',
    verified: 'yes',
    restartHint: '完全退出并重新打开 Claude Desktop',
    config: {
      kind: 'json',
      // Windows %APPDATA%\Claude; macOS ~/Library/Application Support/Claude;
      // Linux ~/.config/Claude — appData() resolves all three roots.
      paths: (ctx) => [path.join(ctx.appData, 'Claude', 'claude_desktop_config.json')],
      rootKey: ['mcpServers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx)
    },
    skills: { global: () => [], project: () => null },
    plugin: null,
    detect: { env: [], paths: (ctx) => [path.join(ctx.appData, 'Claude')] },
    quirks: ['桌面 GUI 启动，配置里写 node 绝对路径', '只写 MCP 配置；不读取本安装器的 Skills 目录', '与 Claude Code（claude）是两个不同宿主']
  },
  {
    id: 'codex',
    aliases: ['codex-cli'],
    label: 'OpenAI Codex CLI',
    docsUrl: 'https://developers.openai.com/codex/',
    verified: 'yes',
    restartHint: '重启 Codex 会话（或用 /mcp 查看连接状态）',
    config: {
      kind: 'toml',
      paths: (ctx) => [path.join(ctx.home, '.codex', 'config.toml')],
      createParents: true,
      entry: (ctx) => ({ command: ctx.node, args: [ctx.script, ...ctx.flags], cwd: ctx.bundleDir, env: { MODCRAFTING_DATA: ctx.dataDir } })
    },
    skills: {
      global: (ctx) => [path.join(ctx.home, '.codex', 'skills'), path.join(ctx.home, '.agents', 'skills')],
      project: () => '.codex/skills'
    },
    plugin: { dir: '.codex-plugin', install: 'codex plugin marketplace add newstarbar/ModCrafting' },
    detect: { env: ['CODEX_HOME', 'CODEX_CI', 'CODEX_SANDBOX'], paths: (ctx) => [path.join(ctx.home, '.codex')] },
    quirks: ['写入 ~/.codex/config.toml 的 [mcp_servers.modcrafting-fabric] 块，保留其它内容']
  },
  {
    id: 'cursor',
    aliases: [],
    label: 'Cursor',
    docsUrl: 'https://cursor.com/docs',
    verified: 'yes',
    restartHint: '重启 Cursor（或 Settings → MCP 里重新加载）',
    config: {
      kind: 'json',
      paths: (ctx) => [path.join(ctx.home, '.cursor', 'mcp.json')],
      rootKey: ['mcpServers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx, { type: 'stdio' })
    },
    skills: { global: (ctx) => [path.join(ctx.home, '.cursor', 'skills')], project: () => '.cursor/skills' },
    plugin: null,
    detect: { env: ['CURSOR_TRACE_ID', 'CURSOR_AGENT'], paths: (ctx) => [path.join(ctx.home, '.cursor')] },
    quirks: ['Cursor 要求条目显式声明 "type": "stdio"', 'GUI 启动，配置里写 node 绝对路径']
  },
  {
    id: 'copilot',
    aliases: ['github-copilot', 'copilot-cli'],
    label: 'GitHub Copilot CLI',
    docsUrl: 'https://docs.github.com/en/copilot/how-tos/use-copilot-agents/use-copilot-cli',
    verified: 'yes',
    restartHint: '重启 copilot 会话；用 /mcp 查看服务器',
    config: {
      kind: 'json',
      paths: (ctx) => [path.join(ctx.home, '.copilot', 'mcp-config.json')],
      rootKey: ['mcpServers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx, { type: 'local', tools: ['*'] })
    },
    skills: { global: (ctx) => [path.join(ctx.home, '.copilot', 'skills'), path.join(ctx.home, '.agents', 'skills')], project: () => '.github/skills' },
    plugin: null,
    detect: { env: ['COPILOT_AGENT', 'GITHUB_COPILOT_CLI'], paths: (ctx) => [path.join(ctx.home, '.copilot')] },
    quirks: ['CLI 条目需要 "type": "local" 与 tools: ["*"]', 'VS Code 扩展读 .vscode/mcp.json（servers 键），不在本安装器范围']
  },
  {
    id: 'qoder',
    aliases: [],
    label: 'Qoder',
    docsUrl: 'https://docs.qoder.com/cli/mcp-reference',
    verified: 'yes',
    restartHint: '重启 Qoder 或新建会话',
    config: {
      kind: 'json',
      paths: (ctx) => [path.join(ctx.home, '.qoder', 'settings.json')],
      rootKey: ['mcpServers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx)
    },
    skills: { global: (ctx) => [path.join(ctx.home, '.qoder', 'skills')], project: () => '.qoder/skills' },
    plugin: { dir: '.qoder-plugin', install: '下载 Qoder Plugin ZIP 后通过扩展面板导入' },
    detect: { env: ['QODER_PLUGIN_ROOT', 'QODER_PLUGIN_DATA', 'QODER_HOME'], paths: (ctx) => [path.join(ctx.home, '.qoder')] },
    quirks: ['MCP 直写与 Qoder 插件二选一，同时存在会重复注册工具']
  },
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
        format: 'toml',
        createParents: false
      },
      hooks: null,
      native: { kind: 'gemini-extension', template: 'plugins/modcrafting-agent-packs/gemini-cli' }
    }
  },
  {
    id: 'cline',
    aliases: [],
    label: 'Cline',
    docsUrl: 'https://docs.cline.bot/mcp/configuring-mcp-servers',
    status: 'documented',
    restartHint: '重启 VS Code，或在 Cline 的 MCP 面板重新加载',
    detect: {
      env: ['CLINE_DIR', 'CLINE_DATA_DIR', 'CLINE_MCP_SETTINGS_PATH'],
      paths: (ctx) => {
        const candidates = [clineRoot(ctx), ...vscodeGlobalStorageDirs(ctx, 'saoudrizwan.claude-dev')]
        const configured = ctx.env?.CLINE_MCP_SETTINGS_PATH
        if (configured && path.isAbsolute(configured)) candidates.push(path.dirname(path.resolve(configured)))
        return candidates
      }
    },
    quirks: [
      '~/.cline 是当前根目录，MCP 配置在 data/settings 下',
      '绝对 CLINE_DIR / CLINE_DATA_DIR / CLINE_MCP_SETTINGS_PATH 覆盖优先，不再回退旧 globalStorage',
      'VS Code / Insiders / VSCodium 的旧 globalStorage 配置仅作回退',
      'workflows 不替换 $ARGUMENTS，命令正文用自然语言说明参数'
    ],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => {
          const primary = clineMcpSettingsPath(ctx)
          if (clineHasExplicitOverride(ctx)) return [primary]
          return [
            primary,
            ...vscodeGlobalStorageDirs(ctx, 'saoudrizwan.claude-dev').map((directory) => path.join(directory, 'settings', 'cline_mcp_settings.json'))
          ]
        },
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx)
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(clineRoot(ctx), 'rules', 'modcrafting.md'), block: false }],
        project: [{ file: () => '.cline/rules/modcrafting.md', block: false }]
      },
      commands: {
        global: (ctx) => path.join(clineRoot(ctx), 'workflows'),
        project: () => '.cline/workflows',
        format: 'markdown',
        argsPlaceholder: '本次消息中说明的工程路径或需求',
        argumentHint: false,
        createParents: true
      },
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'roo',
    aliases: ['roo-code'],
    label: 'Roo Code',
    docsUrl: 'https://docs.roocode.com/features/mcp/using-mcp-in-roo',
    status: 'documented',
    restartHint: '重启 VS Code，或在 Roo Code 的 MCP 面板重新加载',
    detect: { env: [], paths: (ctx) => vscodeGlobalStorageDirs(ctx, 'rooveterinaryinc.roo-cline') },
    quirks: ['项目级 MCP 使用 .roo/mcp.json，安装器写全局 globalStorage'],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => vscodeGlobalStorageDirs(ctx, 'rooveterinaryinc.roo-cline').map((directory) => path.join(directory, 'settings', 'mcp_settings.json')),
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx)
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.home, '.roo', 'rules', 'modcrafting.md'), block: false }],
        project: [{ file: () => '.roo/rules/modcrafting.md', block: false }]
      },
      commands: {
        global: (ctx) => path.join(ctx.home, '.roo', 'commands'),
        project: () => '.roo/commands',
        format: 'markdown',
        createParents: true
      },
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'devin-desktop',
    aliases: ['windsurf', 'devin-desktop-app'],
    label: 'Devin Desktop (Windsurf)',
    docsUrl: 'https://docs.devin.ai',
    verified: 'yes',
    restartHint: '完全退出并重新打开 Devin Desktop',
    config: {
      kind: 'json',
      paths: (ctx) => [path.join(ctx.home, '.codeium', 'windsurf', 'mcp_config.json')],
      rootKey: ['mcpServers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx, { type: 'stdio' })
    },
    skills: { global: (ctx) => [path.join(ctx.home, '.codeium', 'windsurf', 'skills')], project: () => '.windsurf/skills' },
    plugin: null,
    detect: { env: ['WINDSURF_SESSION', 'CODEIUM_AGENT'], paths: (ctx) => [path.join(ctx.home, '.codeium', 'windsurf')] },
    quirks: []
  },
  {
    id: 'devin',
    aliases: ['devin-cli'],
    label: 'Devin CLI',
    docsUrl: 'https://docs.devin.ai/cli',
    verified: 'yes',
    restartHint: '重启 devin 会话，或用 devin mcp list 检查',
    config: {
      kind: 'json',
      paths: (ctx) => [posix(ctx) ? path.join(ctx.configHome, 'devin', 'mcp_config.json') : path.join(ctx.appData, 'devin', 'mcp_config.json')],
      rootKey: ['mcpServers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx, { type: 'stdio' })
    },
    skills: {
      global: (ctx) => [posix(ctx) ? path.join(ctx.configHome, 'devin', 'skills') : path.join(ctx.appData, 'devin', 'skills')],
      project: () => '.devin/skills'
    },
    plugin: null,
    detect: { env: ['DEVIN_API_KEY', 'DEVIN_SESSION_ID'], paths: (ctx) => [posix(ctx) ? path.join(ctx.configHome, 'devin') : path.join(ctx.appData, 'devin')] },
    quirks: ['Windows 下配置在 %APPDATA%\\devin，其它平台在 ~/.config/devin']
  },
  {
    id: 'opencode',
    aliases: ['open-code'],
    label: 'OpenCode',
    docsUrl: 'https://opencode.ai/docs/mcp-servers/',
    verified: 'yes',
    restartHint: '重启 opencode（新会话会自动加载 MCP）',
    config: {
      kind: 'json',
      paths: (ctx) => [path.join(ctx.configHome, 'opencode', 'opencode.json')],
      rootKey: ['mcp'],
      createParents: true,
      entry: (ctx) => ({ type: 'local', command: [ctx.node, ctx.script, ...ctx.flags], enabled: true, environment: { MODCRAFTING_DATA: ctx.dataDir } })
    },
    skills: { global: (ctx) => [path.join(ctx.configHome, 'opencode', 'skills')], project: () => '.opencode/skills' },
    plugin: null,
    detect: { env: ['OPENCODE_CONFIG', 'OPENCODE_BIN'], paths: (ctx) => [path.join(ctx.configHome, 'opencode')] },
    quirks: ['OpenCode 的 command 是数组，环境变量键名是 environment']
  },
  {
    id: 'trae',
    aliases: ['trae-cn'],
    label: 'Trae',
    docsUrl: 'https://docs.trae.ai/ide/add-mcp-servers',
    verified: 'partial',
    restartHint: '重启 Trae；项目级配置需在 设置 → MCP 打开「项目级 MCP」',
    config: {
      kind: 'json',
      paths: (ctx) => (posix(ctx)
        ? [path.join(ctx.home, '.trae', 'mcp.json'), path.join(ctx.home, '.trae-cn', 'mcp.json')]
        : [path.join(ctx.appData, 'Trae', 'User', 'mcp.json'), path.join(ctx.appData, 'Trae CN', 'User', 'mcp.json')]),
      rootKey: ['mcpServers'],
      createParents: false,
      entry: (ctx) => stdioEntry(ctx)
    },
    skills: {
      global: (ctx) => (posix(ctx) ? [path.join(ctx.home, '.trae', 'skills'), path.join(ctx.home, '.trae-cn', 'skills')] : [path.join(ctx.home, '.trae', 'skills')]),
      project: () => '.trae/skills'
    },
    plugin: null,
    detect: { env: ['TRAE_HOME', 'TRAE_SESSION'], paths: (ctx) => (posix(ctx) ? [path.join(ctx.home, '.trae'), path.join(ctx.home, '.trae-cn')] : [path.join(ctx.appData, 'Trae'), path.join(ctx.appData, 'Trae CN')]) },
    quirks: ['国际版与国内版（Trae CN）目录不同，只写已存在的那个']
  },
  {
    id: 'workbuddy',
    aliases: ['work-buddy'],
    label: 'WorkBuddy',
    docsUrl: 'https://www.workbuddy.cn/docs/workbuddy/Overview',
    verified: 'yes',
    restartHint: '重启 WorkBuddy（钩子与技能在启动时加载）',
    config: {
      kind: 'json',
      paths: (ctx) => [path.join(ctx.home, '.workbuddy', 'mcp.json')],
      rootKey: ['mcpServers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx, { type: 'stdio' })
    },
    skills: { global: (ctx) => [path.join(ctx.home, '.workbuddy', 'skills'), path.join(ctx.home, '.agents', 'skills')], project: () => '.agents/skills' },
    plugin: { dir: '.codebuddy-plugin', install: 'codebuddy --plugin-dir <插件目录>' },
    detect: { env: ['WORKBUDDY_HOME', 'CODEBUDDY_PLUGIN_ROOT'], paths: (ctx) => [path.join(ctx.home, '.workbuddy')] },
    quirks: ['完整能力（钩子、命令、专家卡）走插件包；直写 MCP 只提供工具与技能']
  },
  {
    id: 'codebuddy',
    aliases: ['code-buddy'],
    label: 'CodeBuddy Code',
    docsUrl: 'http://www.codebuddy.cn/docs/cli/codebuddy-dir',
    verified: 'yes',
    restartHint: '重启 codebuddy 会话',
    config: {
      kind: 'json',
      paths: (ctx) => [path.join(ctx.home, '.codebuddy', '.mcp.json'), path.join(ctx.home, '.codebuddy', 'mcp.json')],
      rootKey: ['mcpServers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx, { type: 'stdio' })
    },
    skills: { global: (ctx) => [path.join(ctx.home, '.codebuddy', 'skills')], project: () => '.codebuddy/skills' },
    plugin: { dir: '.codebuddy-plugin', install: 'codebuddy --plugin-dir <插件目录>' },
    detect: { env: ['CODEBUDDY_HOME', 'CODEBUDDY_CONFIG_DIR', 'CODEBUDDY_PLUGIN_ROOT'], paths: (ctx) => [path.join(ctx.home, '.codebuddy')] },
    quirks: ['官方已把全局 MCP 文件改为 ~/.codebuddy/.mcp.json，旧 mcp.json 仅作回退']
  },
  {
    id: 'kimi',
    aliases: ['kimi-cli', 'kimi-code'],
    label: 'Kimi Code CLI',
    docsUrl: 'https://moonshotai.github.io/kimi-cli/zh/customization/mcp.html',
    verified: 'partial',
    restartHint: '重启 kimi，用 /mcp 查看连接',
    config: {
      kind: 'json',
      paths: (ctx) => {
        const root = ctx.env.KIMI_CODE_HOME
        const candidates = []
        if (root) candidates.push(path.join(root, 'mcp.json'))
        candidates.push(path.join(ctx.home, '.kimi-code', 'mcp.json'), path.join(ctx.home, '.kimi', 'mcp.json'))
        return candidates
      },
      rootKey: ['mcpServers'],
      createParents: false,
      entry: (ctx) => stdioEntry(ctx)
    },
    skills: { global: () => [], project: () => null },
    plugin: null,
    detect: { env: ['KIMI_CODE_HOME', 'KIMI_SESSION_ID'], paths: (ctx) => [path.join(ctx.home, '.kimi-code'), path.join(ctx.home, '.kimi')] },
    quirks: ['Kimi 的 skills 目录未验证，只写 MCP 配置']
  },
  {
    id: 'kiro',
    aliases: [],
    label: 'Kiro',
    docsUrl: 'https://kiro.dev/docs',
    status: 'documented',
    restartHint: '重启 Kiro 会话',
    detect: { env: ['KIRO_HOME', 'KIRO_SESSION'], paths: (ctx) => [kiroHome(ctx)] },
    quirks: [
      '钩子默认不装；--hooks 写入全局 SessionStart 提醒（IDE 与 CLI V3 会话启动时触发，CLI 未实测）',
      'MCP、skills 与 steering 只写入 KIRO_HOME（默认 ~/.kiro）下已存在的 settings、skills 与 steering 目录；全新安装请先启动一次 Kiro'
    ],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => [path.join(kiroHome(ctx), 'settings', 'mcp.json')],
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx)
      },
      skills: { global: (ctx) => [path.join(kiroHome(ctx), 'skills')], project: () => '.kiro/skills' },
      rules: {
        global: [{ file: (ctx) => path.join(kiroHome(ctx), 'steering', 'modcrafting.md'), block: false }],
        project: [{ file: () => '.kiro/steering/modcrafting.md', block: false }]
      },
      commands: null,
      hooks: {
        global: [{
          file: (ctx) => path.join(kiroHome(ctx), 'hooks', 'modcrafting-session.json'),
          createParents: true,
          content: `${JSON.stringify({
            version: 'v1',
            hooks: [{
              name: 'modcrafting-session',
              trigger: 'SessionStart',
              action: {
                type: 'agent',
                prompt: '在调用 ModCrafting 工具前，先创建或恢复 modcrafting_session，并确认 sessionId。'
              },
              enabled: true,
              description: 'Remind the agent to create or resume a ModCrafting session.'
            }]
          }, null, 2)}\n`
        }],
        project: []
      },
      native: { kind: 'kiro-power', template: 'plugins/modcrafting-agent-packs/kiro' }
    }
  },
  {
    id: 'qwen',
    aliases: ['qwen-code'],
    label: 'Qwen Code',
    docsUrl: 'https://github.com/QwenLM/qwen-code',
    status: 'documented',
    restartHint: '重启 Qwen Code 会话',
    detect: { env: ['QWEN_HOME', 'QWEN_CODE'], paths: (ctx) => [path.join(ctx.home, '.qwen')] },
    quirks: ['扩展包走 Agent-Packs；父目录不存在时不写配置'],
    capabilities: {
      mcp: { kind: 'json', entryShape: 'mcpServers', paths: (ctx) => [path.join(ctx.home, '.qwen', 'settings.json')], rootKey: ['mcpServers'], createParents: false, entry: (ctx) => stdioEntry(ctx) },
      skills: { global: (ctx) => [path.join(ctx.home, '.qwen', 'skills')], project: () => '.qwen/skills' },
      rules: {
        global: [{ file: (ctx) => path.join(ctx.home, '.qwen', 'QWEN.md'), block: false }],
        project: [{ file: () => 'QWEN.md', block: false }]
      },
      commands: { global: (ctx) => path.join(ctx.home, '.qwen', 'commands'), project: () => '.qwen/commands', format: 'markdown', argsPlaceholder: '{{args}}', argumentHint: false, createParents: false },
      hooks: null,
      native: { kind: 'qwen-extension', template: 'plugins/modcrafting-agent-packs/qwen-code' }
    }
  },
  {
    id: 'amazon-q',
    aliases: ['amazonq', 'q'],
    label: 'Amazon Q Developer CLI',
    docsUrl: 'https://docs.aws.amazon.com/amazonq/latest/qdeveloper-ug/command-line.html',
    status: 'documented',
    restartHint: '重启 q 会话',
    detect: { env: ['AMAZONQ_HOME'], paths: (ctx) => [path.join(ctx.home, '.aws', 'amazonq')] },
    quirks: ['只写已存在的 ~/.aws/amazonq 目录', '全局规则无官方机制；--project 写入 .amazonq/rules/modcrafting.md'],
    capabilities: {
      mcp: { kind: 'json', entryShape: 'mcpServers', paths: (ctx) => [path.join(ctx.home, '.aws', 'amazonq', 'mcp.json')], rootKey: ['mcpServers'], createParents: false, entry: (ctx) => stdioEntry(ctx) },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [],
        project: [{ file: () => '.amazonq/rules/modcrafting.md', block: false }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'goose',
    aliases: [],
    label: 'Goose',
    docsUrl: 'https://block.github.io/goose/docs/getting-started/using-extensions',
    status: 'documented',
    restartHint: '重启 goose 会话',
    detect: { env: ['GOOSE_PROVIDER'], paths: (ctx) => [gooseConfigDir(ctx)] },
    quirks: ['config.yaml 使用定位式补丁；flow 写法/锚点会拒绝写入', '全局规则在 .goosehints；Windows 配置位于 %APPDATA%\\Block\\goose\\config'],
    capabilities: {
      mcp: { kind: 'yaml', entryShape: 'goose.extensions', paths: (ctx) => [path.join(gooseConfigDir(ctx), 'config.yaml')], rootKey: ['extensions'], createParents: false, entry: (ctx) => stdioEntry(ctx) },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(gooseConfigDir(ctx), '.goosehints'), block: false }],
        project: [{ file: () => 'AGENTS.md', block: true }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'crush',
    aliases: [],
    label: 'Crush',
    docsUrl: 'https://github.com/charmbracelet/crush',
    status: 'documented',
    restartHint: '重启 crush 会话',
    detect: { env: ['CRUSH_GLOBAL_CONFIG'], paths: (ctx) => [crushConfigDir(ctx)] },
    quirks: ['MCP 条目写在 mcp 键下', 'JSON 旧格式仍支持但已弃用；新格式为 crushrc'],
    capabilities: {
      mcp: { kind: 'json', entryShape: 'crush.mcp', paths: (ctx) => [path.join(crushConfigDir(ctx), 'crush.json')], rootKey: ['mcp'], createParents: false, entry: (ctx) => stdioEntry(ctx, { type: 'stdio' }) },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(crushConfigDir(ctx), 'CRUSH.md'), block: false }],
        project: [{ file: () => 'CRUSH.md', block: true }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'junie',
    aliases: [],
    label: 'Junie',
    docsUrl: 'https://www.jetbrains.com/help/junie/get-started-junie.html',
    status: 'documented',
    restartHint: '重启 Junie 会话',
    detect: { env: ['JUNIE_HOME'], paths: (ctx) => [junieHome(ctx), path.join(junieHome(ctx), 'mcp')] },
    quirks: ['guidelines.md 已弃用，改用 AGENTS.md', 'MCP 的 mcp 父目录不存在时不写'],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => [path.join(junieHome(ctx), 'mcp', 'mcp.json')],
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx)
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(junieHome(ctx), 'AGENTS.md'), block: false }],
        project: [{ file: () => '.junie/AGENTS.md', block: false }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'zed',
    aliases: [],
    label: 'Zed',
    docsUrl: 'https://zed.dev/docs/ai/mcp',
    status: 'documented',
    restartHint: '重启 Zed',
    detect: { env: [], paths: (ctx) => [zedConfigDir(ctx)] },
    quirks: [
      'settings.json 是 JSONC；含注释或尾逗号时安装器拒绝写入（CONFIG_INVALID），请手动合并或用 --print-snippet',
      'context_servers 条目必须是扁平的 source/command/args/env，不是 command 对象'
    ],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'zed.context_servers',
        paths: (ctx) => [path.join(zedConfigDir(ctx), 'settings.json')],
        rootKey: ['context_servers'],
        createParents: false,
        entry: (ctx) => ({ source: 'custom', command: ctx.node, args: [ctx.script, ...ctx.flags], env: { MODCRAFTING_DATA: ctx.dataDir } })
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: [{ file: (ctx) => path.join(zedConfigDir(ctx), 'AGENTS.md'), block: false }],
        project: [{ file: () => '.rules', block: false }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'warp',
    aliases: [],
    label: 'Warp',
    docsUrl: 'https://docs.warp.dev/knowledge-and-collaboration/mcp',
    status: 'documented',
    restartHint: '重启 Warp，或在 MCP 设置里重新加载',
    detect: { env: [], paths: (ctx) => [path.join(ctx.home, '.warp')] },
    quirks: [
      '全局 MCP 写 ~/.warp/.mcp.json，项目级也可用 .warp/.mcp.json',
      '全局规则在 Settings → AI → Rules（Warp Drive）中维护，没有文件路径'
    ],
    capabilities: {
      mcp: {
        kind: 'json',
        entryShape: 'mcpServers',
        paths: (ctx) => [path.join(ctx.home, '.warp', '.mcp.json')],
        rootKey: ['mcpServers'],
        createParents: false,
        entry: (ctx) => stdioEntry(ctx)
      },
      skills: { global: () => [], project: () => null },
      rules: {
        global: null,
        project: [{ file: () => 'WARP.md', block: false }]
      },
      commands: null,
      hooks: null,
      native: { kind: 'starter', template: null }
    }
  },
  {
    id: 'pi',
    aliases: [],
    label: 'Pi',
    docsUrl: 'https://pi.dev/docs/latest/configuration',
    verified: 'yes',
    restartHint: '重启 pi（/reload 也可重载配置）',
    config: {
      kind: 'json',
      paths: (ctx) => [path.join(ctx.home, '.pi', 'agent', 'mcp.json')],
      rootKey: ['mcpServers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx)
    },
    skills: { global: (ctx) => [path.join(ctx.home, '.pi', 'agent', 'skills')], project: () => '.pi/skills' },
    plugin: null,
    detect: { env: ['PI_CODING_AGENT_DIR', 'PI_SESSION_ID'], paths: (ctx) => [path.join(ctx.home, '.pi')] },
    quirks: ['Pi 的核心不带 MCP，需要先安装适配器：pi install npm:pi-mcp-adapter']
  },
  {
    id: 'zcode',
    aliases: ['z-code', 'zai'],
    label: 'ZCode',
    docsUrl: 'https://zcode.z.ai/docs/mcp-services',
    verified: 'yes',
    restartHint: '重启 ZCode 会话',
    config: {
      kind: 'json',
      paths: (ctx) => [path.join(ctx.home, '.zcode', 'cli', 'config.json')],
      rootKey: ['mcp', 'servers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx, { type: 'stdio' })
    },
    skills: { global: (ctx) => [path.join(ctx.home, '.zcode', 'skills'), path.join(ctx.home, '.agents', 'skills')], project: () => '.zcode/skills' },
    plugin: null,
    detect: { env: ['ZCODE_HOME', 'ZCODE_SESSION'], paths: (ctx) => [path.join(ctx.home, '.zcode')] },
    quirks: ['.zcode 里已有 MCP 配置时不会再读 ~/.agents/mcp.json']
  },
  {
    id: 'dsh',
    aliases: ['deepseek-harness', 'deepseek'],
    label: 'DeepSeek Harness (dsh)',
    docsUrl: 'https://github.com/deepseek-ai/deepseek-harness',
    verified: 'partial',
    restartHint: '必须完整重启 dsh web（插件与 MCP 只在启动时加载）',
    config: { kind: 'cli', binary: 'dsh', createParents: false },
    skills: { global: () => [], project: () => null },
    plugin: { dir: null, install: 'dsh plugin --profile web add github:newstarbar/ModCrafting' },
    detect: { env: ['DSH_HOME', 'DSH_PROFILE'], paths: (ctx) => [path.join(ctx.home, '.dsh')] },
    quirks: ['dsh 的扩展全部是插件，安装通过 dsh plugin / dsh mcp add 命令完成，不直写 profile 文件']
  },
  {
    id: 'antigravity',
    aliases: ['agy', 'google-antigravity'],
    label: 'Antigravity',
    docsUrl: 'https://antigravity.google/docs',
    verified: 'yes',
    restartHint: '在 Antigravity MCP 设置中刷新服务或重启应用',
    config: {
      kind: 'json',
      paths: (ctx) => [path.join(ctx.home, '.gemini', 'antigravity', 'mcp_config.json')],
      rootKey: ['mcpServers'],
      createParents: true,
      entry: (ctx) => stdioEntry(ctx)
    },
    skills: {
      global: (ctx) => [path.join(ctx.home, '.agents', 'skills'), path.join(ctx.home, '.gemini', 'antigravity', 'skills')],
      project: () => '.agents/skills'
    },
    plugin: null,
    detect: { env: ['ANTIGRAVITY_HOME', 'AGY_HOME'], paths: (ctx) => [path.join(ctx.home, '.gemini', 'antigravity')] },
    quirks: ['支持原生浏览器工作台自动拉起与 ~/.agents/skills 技能发现']
  },
  {
    id: 'generic',
    aliases: [],
    label: '其它 MCP 客户端',
    docsUrl: 'https://modelcontextprotocol.io',
    verified: 'partial',
    restartHint: '重启你的客户端',
    config: { kind: 'json', paths: () => [], rootKey: ['mcpServers'], createParents: false, entry: (ctx) => stdioEntry(ctx) },
    skills: { global: () => [], project: () => null },
    plugin: null,
    detect: { env: [], paths: () => [] },
    quirks: ['必须用 --config-path 指定 JSON 配置文件']
  }
,]

export const HOST_IDS = HOSTS.map((host) => host.id)

const INDEX = new Map()
for (const host of HOSTS) {
  INDEX.set(host.id, host)
  for (const alias of host.aliases) INDEX.set(alias, host)
}

export function resolveHost(value) {
  const host = INDEX.get(String(value ?? '').toLowerCase())
  if (!host) {
    throw Object.assign(new Error(`未知宿主：${value}。可用：${HOST_IDS.join('、')}`), { code: 'UNKNOWN_HOST' })
  }
  return host
}

/** First host whose config file or root directory exists. */
export function hostPaths(host, ctx) {
  return host.detect.paths(ctx)
}

export { firstExisting }
