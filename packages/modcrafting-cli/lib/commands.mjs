/** Command orchestration: every command returns plain data; bin/ prints it. */
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { CliError, EXIT, cliVersion } from './args.mjs'
import { HOSTS, resolveHost } from './hosts.mjs'
import { capabilitiesOf, legacyVerifiedOf, statusOf } from './host-capabilities.mjs'
import { detectHosts, selectHosts } from './detect.mjs'
import { applyMcp, buildContext, configStatus, removeMcp, snippet } from './configs.mjs'
import { installSkills, removeSkills, skillsStatus } from './skills.mjs'
import { installRules, removeRules, rulesStatus } from './rules.mjs'
import { installCommands, removeCommands, commandsStatus } from './host-commands.mjs'
import { installHooks, removeHooks, hooksStatus } from './hooks.mjs'
import { installClaudePromptHook, removeClaudePromptHook } from './claude-hooks.mjs'
import { cachedVersions, compareVersions, resolveBundle, verifyBundle } from './bundle.mjs'
import { fetchLatestRelease } from './releases.mjs'
import { readState, writeState, recordHost, forgetHost, installedHosts } from './state.mjs'
import { appData, configHome, rootDir, stateFile, userHome } from './paths.mjs'
import { exists } from './fsx.mjs'

export function baseContext() {
  return { platform: process.platform, env: process.env, home: userHome(), appData: appData(), configHome: configHome() }
}

/** Only files this install actually wrote are ours to remove later. */
function writtenRecords(items) {
  return items.filter((item) => item.action === 'created' || item.action === 'updated')
}

function selection(options) {
  const selectionResult = selectHosts(options, baseContext())
  if (selectionResult.hosts.some((host) => host.id === 'generic') && !options.values?.get('config-path')) {
    throw new CliError('generic 宿主必须提供 --config-path <文件>', { code: 'USAGE' })
  }
  return selectionResult
}

function delegateCommand(host, ctx, options) {
  const executable = host.id
  const args = []
  if (host.id === 'claude') args.push('mcp', 'add', '-s', 'user', '-e', `MODCRAFTING_DATA=${ctx.dataDir}`, 'modcrafting-fabric', '--', ctx.node, ctx.script, ...ctx.flags)
  else if (host.id === 'codex') args.push('mcp', 'add', 'modcrafting-fabric', '--env', `MODCRAFTING_DATA=${ctx.dataDir}`, '--', ctx.node, ctx.script, ...ctx.flags)
  else if (host.id === 'copilot') args.push('mcp', 'add', 'modcrafting-fabric', '--', ctx.node, ctx.script, ...ctx.flags)
  else if (host.id === 'kimi') args.push('mcp', 'add', '--transport', 'stdio', 'modcrafting-fabric', '--', ctx.node, ctx.script, ...ctx.flags)
  else if (host.id === 'dsh') {
    const profile = options.values?.get('profile')
    if (profile) args.push('--profile', profile)
    args.push('mcp', 'add', 'modcrafting-fabric', '--', ctx.node, ctx.script, ...ctx.flags)
  } else return undefined
  return { executable, args }
}

/**
 * Host CLIs on Windows are usually `.cmd` shims, which need cmd.exe rather than
 * `shell: true`. Passing an args array together with `shell` also triggers
 * Node's DEP0190 warning on stderr, which corrupts the `--json` error output.
 */
function quoteWinCmdArg(arg) {
  const text = String(arg)
  if (/[\r\n\0]/.test(text)) throw new CliError('参数包含非法换行或 NUL 字符', { code: 'USAGE' })
  if (!/[\s"&|<>^()%!]/.test(text)) return text
  return `"${text.replace(/"/g, '""')}"`
}

function spawnHost(executable, args) {
  if (process.platform !== 'win32') return spawnSync(executable, args, { encoding: 'utf8', windowsHide: true })
  const cmdline = [executable, ...args].map(quoteWinCmdArg).join(' ')
  return spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/v:off', '/s', '/c', `"${cmdline}"`], { encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true })
}

function tryDelegate(host, ctx, options) {
  const command = delegateCommand(host, ctx, options)
  if (!command) return undefined
  const probe = spawnHost(command.executable, ['--version'])
  if (probe.error || probe.status !== 0) return undefined
  const result = spawnHost(command.executable, command.args)
  return {
    delegated: true,
    command: [command.executable, ...command.args].join(' '),
    ok: result.status === 0,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim()
  }
}

export async function install(options) {
  const bundle = await resolveBundle(options, { defaultVersion: cliVersion() })
  const selected = selection(options)
  const state = readState()
  const dryRun = options.flags.has('dry-run')
  const reports = []

  for (const host of selected.hosts) {
    const ctx = buildContext(host, { bundle, options })
    if (options.flags.has('print-snippet')) {
      reports.push({ host: host.id, label: host.label, snippet: snippet(host, ctx) })
      continue
    }
    const status = statusOf(host)
    const entry = { host: host.id, label: host.label, restartHint: host.restartHint, verified: legacyVerifiedOf(status), status }
    if (capabilitiesOf(host).mcp.kind === 'cli' || options.flags.has('delegate')) {
      if (dryRun && capabilitiesOf(host).mcp.kind === 'cli') {
        const command = delegateCommand(host, ctx, options)
        entry.config = { action: 'dry-run', file: command ? [command.executable, ...command.args].join(' ') : host.id }
      } else {
        const delegated = dryRun ? undefined : tryDelegate(host, ctx, options)
        if (delegated) {
          entry.delegate = delegated
          if (!delegated.ok) throw new CliError(`${host.label} 的官方命令执行失败：${delegated.output}`, { code: 'DELEGATE_FAILED', exitCode: EXIT.CONFIG })
          entry.config = { action: 'delegated', file: delegated.command }
        } else if (capabilitiesOf(host).mcp.kind === 'cli') {
          throw new CliError(
            `没有找到 ${host.id} 命令。请先安装并登录 ${host.label}，然后重试：\n  ${capabilitiesOf(host).native?.install ?? ''}`,
            { code: 'UNSUPPORTED_HOST', exitCode: EXIT.UNSUPPORTED }
          )
        }
      }
    }
    if (!entry.config) entry.config = applyMcp(host, ctx, options, state)
    entry.skills = installSkills(bundle, host, ctx, options)
    const rules = installRules(host, ctx, options)
    const commands = installCommands(host, ctx, options)
    const hooks = installHooks(host, ctx, options)
    const claudePromptHook = host.id === 'claude' ? installClaudePromptHook(host, ctx, options) : undefined
    entry.rules = rules
    entry.commands = commands
    entry.hooks = hooks
    if (claudePromptHook) entry.claudePromptHook = { file: claudePromptHook.file, hookFile: claudePromptHook.hookFile, action: claudePromptHook.action }
    if (!dryRun) {
      recordHost(state, host.id, {
        bundleVersion: bundle.manifest.version,
        configFile: entry.config.file,
        entry: entry.config.entry,
        skills: writtenRecords(entry.skills),
        rules: writtenRecords(rules),
        commands: writtenRecords(commands),
        hooks: writtenRecords(hooks),
        ...(claudePromptHook ? { claudePromptHook } : {})
      })
      // Persist after every host: a later host's failure must not lose earlier installs.
      writeState(state)
    }
    reports.push(entry)
  }

  if (!dryRun && !options.flags.has('print-snippet')) writeState(state)
  return {
    ok: true,
    command: 'install',
    dryRun,
    bundle: { version: bundle.manifest.version, directory: bundle.directory, source: bundle.source },
    hosts: reports,
    stateFile: stateFile()
  }
}

function hasRemainingArtifacts(record) {
  if (!record) return false
  return Boolean(
    record.configFile
    || record.skills?.length
    || record.rules?.length
    || record.commands?.length
    || record.hooks?.length
  )
}

export async function mcp(options) {
  const selected = selection(options)
  const state = readState()
  const dryRun = options.flags.has('dry-run')
  if (options.flags.has('remove')) {
    const results = []
    for (const host of selected.hosts) {
      const ctx = { platform: process.platform, env: process.env, home: userHome(), appData: appData(), configHome: configHome(), node: 'node', script: '', flags: [], bundleDir: '', dataDir: '' }
      const savedConfig = state.installs[host.id]?.configFile
      const effectiveOptions = (!options.values?.get('config-path') && savedConfig && host.id === 'generic')
        ? { ...options, values: new Map([...options.values, ['config-path', savedConfig]]) }
        : options
      results.push(removeMcp(host, ctx, effectiveOptions))
      if (!dryRun && state.installs[host.id]) {
        const next = { ...state.installs[host.id] }
        delete next.configFile
        delete next.entry
        if (hasRemainingArtifacts(next)) recordHost(state, host.id, next)
        else forgetHost(state, host.id)
      }
    }
    if (!dryRun) writeState(state)
    return { ok: true, command: 'mcp', remove: true, dryRun, hosts: results }
  }
  const bundle = await resolveBundle(options, { defaultVersion: cliVersion() })
  const results = []
  for (const host of selected.hosts) {
    const ctx = buildContext(host, { bundle, options })
    const outcome = applyMcp(host, ctx, options, state)
    results.push(outcome)
    if (!dryRun) {
      recordHost(state, host.id, {
        ...(state.installs[host.id] ?? {}),
        bundleVersion: bundle.manifest.version,
        configFile: outcome.file,
        entry: outcome.entry
      })
    }
  }
  if (!dryRun) writeState(state)
  return { ok: true, command: 'mcp', dryRun, bundle: { version: bundle.manifest.version, directory: bundle.directory }, hosts: results }
}

export async function skills(options) {
  const selected = selection(options)
  const state = readState()
  const dryRun = options.flags.has('dry-run')
  if (options.flags.has('remove')) {
    const results = []
    for (const host of selected.hosts) {
      const outcome = removeSkills(state.installs[host.id]?.skills, { dryRun })
      if (!dryRun && state.installs[host.id]) {
        const next = { ...state.installs[host.id], skills: [] }
        if (hasRemainingArtifacts(next)) recordHost(state, host.id, next)
        else forgetHost(state, host.id)
      }
      results.push({ host: host.id, ...outcome })
    }
    if (!dryRun) writeState(state)
    return { ok: true, command: 'skills', remove: true, dryRun, hosts: results }
  }
  const bundle = await resolveBundle(options, { defaultVersion: cliVersion() })
  const results = []
  for (const host of selected.hosts) {
    const ctx = buildContext(host, { bundle, options })
    const installed = installSkills(bundle, host, ctx, options)
    results.push({ host: host.id, label: host.label, skills: installed })
    if (!dryRun) recordHost(state, host.id, { ...(state.installs[host.id] ?? {}), bundleVersion: bundle.manifest.version, skills: installed.filter((item) => item.action !== 'unchanged') })
  }
  if (!dryRun) writeState(state)
  return { ok: true, command: 'skills', dryRun, bundle: { version: bundle.manifest.version }, hosts: results }
}

export async function doctor(options) {
  const detected = detectHosts(baseContext())
  const state = readState()
  const targets = options.hosts.length
    ? options.hosts.map((value) => resolveHost(value))
    : HOSTS.filter((host) => host.id === 'generic' ? false : detected.some((item) => item.id === host.id) || state.installs[host.id])

  const report = []
  for (const host of targets) {
    const ctx = { platform: process.platform, env: process.env, home: userHome(), appData: appData(), configHome: configHome(), node: 'node', script: '', flags: [], bundleDir: '', dataDir: '' }
    let config
    try {
      config = configStatus(host, ctx, options)
    } catch (error) {
      config = { file: options.values?.get('config-path') ?? '', exists: false, readable: false, error: error.message }
    }
    const installation = state.installs[host.id]
    const bundleDir = installation ? cachedVersions().find((item) => item.version === installation.bundleVersion)?.directory : undefined
    let skills = []
    try {
      skills = bundleDir ? skillsStatus(host, ctx, options, bundleDir) : skillsStatus(host, ctx, options)
    } catch { skills = [] }
    let rules = []
    let commands = []
    let hooks = []
    let rulesError
    let commandsError
    let hooksError
    try { rules = rulesStatus(host, ctx, options) } catch (error) { rulesError = error.message }
    try { commands = commandsStatus(host, ctx, options) } catch (error) { commandsError = error.message }
    try { hooks = hooksStatus(host, ctx, options) } catch (error) { hooksError = error.message }
    const status = statusOf(host)
    report.push({
      host: host.id,
      label: host.label,
      verified: legacyVerifiedOf(status),
      status,
      detected: detected.find((item) => item.id === host.id) ?? null,
      config,
      skills: skills.map(({ name, installed, current, file }) => ({ name, installed, current, file })),
      rules: rules.map(({ file, installed, current }) => ({ file, installed, current })),
      commands: commands.map(({ file, name, installed, current }) => ({ file, name, installed, current })),
      hooks: hooks.map(({ file, installed, current }) => ({ file, installed, current })),
      capabilities: {
        mcp: { supported: capabilitiesOf(host).mcp.kind !== 'none', installed: Boolean(config.hasEntry), file: config.file },
        // capabilitiesOf() always normalises skills, so support is inferred from the actual paths.
        skills: { supported: skills.length > 0, installed: skills.filter((item) => item.installed).length, total: skills.length },
        rules: {
          supported: Boolean(capabilitiesOf(host).rules),
          installed: rules.filter((item) => item.installed).length,
          total: rules.length,
          current: rules.length ? rules.every((item) => item.current) : null,
          ...(rulesError ? { error: rulesError } : {})
        },
        commands: {
          supported: Boolean(capabilitiesOf(host).commands),
          installed: commands.filter((item) => item.installed).length,
          total: commands.length,
          current: commands.length ? commands.every((item) => item.current) : null,
          ...(commandsError ? { error: commandsError } : {})
        },
        hooks: {
          supported: Boolean(capabilitiesOf(host).hooks),
          installed: hooks.filter((item) => item.installed).length,
          total: hooks.length,
          current: hooks.length ? hooks.every((item) => item.current) : null,
          ...(hooksError ? { error: hooksError } : {})
        },
        native: { available: Boolean(capabilitiesOf(host).native), installHint: capabilitiesOf(host).native?.install ?? null }
      },
      installedVersion: installation?.bundleVersion,
      restartHint: host.restartHint,
      docsUrl: host.docsUrl,
      quirks: host.quirks
    })
  }

  const versions = cachedVersions().map(({ version, directory, manifest }) => ({ version, directory, valid: Boolean(manifest) }))
  const problems = []
  for (const item of report) {
    if (item.config.exists && !item.config.readable) problems.push(`${item.host} 配置无法解析：${item.config.error}`)
    if (item.installedVersion && !item.config.error && !item.config.hasEntry) problems.push(`${item.host} 已安装但配置里找不到条目`)
    if (item.capabilities.rules.error) problems.push(`${item.host} 规则状态无法读取：${item.capabilities.rules.error}`)
    if (item.capabilities.commands.error) problems.push(`${item.host} 命令状态无法读取：${item.capabilities.commands.error}`)
    if (item.capabilities.hooks.error) problems.push(`${item.host} 钩子状态无法读取：${item.capabilities.hooks.error}`)
    if (item.rules.some((rule) => rule.installed && !rule.current)) problems.push(`${item.host} 规则文件不是最新版本`)
    if (item.commands.some((command) => command.installed && !command.current)) problems.push(`${item.host} 命令文件不是最新版本`)
    if (item.hooks.some((hook) => hook.installed && !hook.current)) problems.push(`${item.host} 钩子文件不是最新版本（运行 install --host ${item.host} --hooks 更新）`)
  }
  return {
    ok: problems.length === 0,
    command: 'doctor',
    node: { executable: process.execPath, version: process.version },
    root: rootDir(),
    stateFile: stateFile(),
    versions,
    hosts: report,
    problems
  }
}

export async function update(options) {
  const current = cliVersion()
  const explicit = options.bundleVersion
  const check = options.flags.has('check')
  const noNetwork = options.flags.has('no-network') || options.values?.get('network') === false || Boolean(process.env.MODCRAFTING_NO_NETWORK)
  const timeout = Number(options.values?.get('timeout') ?? 15000)

  // Only ask GitHub when the caller did not pin an exact version.
  let release
  if (!explicit) {
    if (noNetwork) {
      throw new CliError(
        '离线模式不会查询最新版本；请用 --bundle-version <v> 指定已缓存版本，或联网后重试。',
        { code: 'NETWORK', exitCode: EXIT.BUNDLE }
      )
    }
    release = await fetchLatestRelease({ timeout: Number.isFinite(timeout) && timeout > 0 ? timeout : 15000 })
  }
  const target = explicit ?? release.version
  const checkedAt = new Date().toISOString()

  if (check) {
    return {
      ok: true,
      command: 'update',
      check: true,
      current,
      latest: target,
      updateAvailable: compareVersions(target, current) > 0,
      ...(release ? { release } : {}),
      checkedAt
    }
  }

  const state = readState()
  const installed = installedHosts(state)
  if (!installed.length) throw new CliError('还没有安装过任何宿主，请先运行 modcrafting install', { code: 'USAGE' })
  const requested = options.hosts.length ? options.hosts : installed
  const hosts = []
  for (const value of requested) {
    const id = resolveHost(value).id
    if (!hosts.includes(id)) hosts.push(id)
  }

  const alreadyAtTarget = hosts.every((id) => state.installs[id]?.bundleVersion === target)
  if (alreadyAtTarget) {
    return {
      ok: true,
      command: 'update',
      upToDate: true,
      current,
      latest: target,
      targetVersion: target,
      hosts: hosts.map((id) => ({ host: id, label: resolveHost(id).label, version: target })),
      ...(release ? { release } : {}),
      checkedAt
    }
  }

  const previous = Object.fromEntries(hosts.map((id) => [id, state.installs[id]?.bundleVersion]))
  const values = new Map(options.values)
  values.set('bundle-version', target)
  const result = await install({ ...options, values, hosts, bundleVersion: target })
  return {
    ...result,
    command: 'update',
    upToDate: false,
    current,
    previous,
    latest: target,
    ...(release ? { release } : {}),
    updatedAt: checkedAt
  }
}

export function uninstall(options) {
  const state = readState()
  const selected = options.hosts.length
    ? { hosts: options.hosts.map((value) => resolveHost(value)) }
    : { hosts: HOSTS.filter((host) => state.installs[host.id]) }
  if (!selected.hosts.length) throw new CliError('没有可卸载的宿主记录；可显式指定 --host', { code: 'USAGE' })
  const dryRun = options.flags.has('dry-run')
  const results = []
  for (const host of selected.hosts) {
    const ctx = { platform: process.platform, env: process.env, home: userHome(), appData: appData(), configHome: configHome(), node: 'node', script: '', flags: [], bundleDir: '', dataDir: '' }
    try {
      const hooks = removeHooks(state.installs[host.id]?.hooks, { dryRun })
      const claudePromptHook = state.installs[host.id]?.claudePromptHook
        ? removeClaudePromptHook(state.installs[host.id].claudePromptHook, { dryRun, home: ctx.home })
        : undefined
      const commands = removeCommands(state.installs[host.id]?.commands, { dryRun })
      const rules = removeRules(state.installs[host.id]?.rules, { dryRun })
      const skills = removeSkills(state.installs[host.id]?.skills, { dryRun })
      const savedConfig = state.installs[host.id]?.configFile
      const effectiveOptions = (!options.values?.get('config-path') && savedConfig && host.id === 'generic')
        ? { ...options, values: new Map([...options.values, ['config-path', savedConfig]]) }
        : options
      const config = removeMcp(host, ctx, effectiveOptions)
      if (!dryRun) forgetHost(state, host.id)
      results.push({ host: host.id, label: host.label, config, skills, rules, commands, hooks, ...(claudePromptHook ? { claudePromptHook } : {}) })
    } catch (error) {
      // One host's conflict must not abort the others or lose its state record.
      results.push({ host: host.id, label: host.label, error: error.message, code: error.code ?? 'ERROR' })
    }
  }
  if (!dryRun) writeState(state)
  return { ok: !results.some((item) => item.error), command: 'uninstall', dryRun, hosts: results }
}

export function versions() {
  const state = readState()
  return {
    ok: true,
    command: 'versions',
    cli: cliVersion(),
    root: rootDir(),
    cached: cachedVersions().map(({ version, directory, manifest }) => ({ version, directory, valid: Boolean(manifest), files: manifest ? Object.keys(manifest.files).length : 0 })),
    installed: Object.entries(state.installs).map(([id, value]) => ({ host: id, version: value.bundleVersion, installedAt: value.installedAt, configFile: value.configFile }))
  }
}

export function verify(options) {
  const dir = path.resolve(options.positionals?.[0] ?? options.values?.get('bundle-dir') ?? '.')
  const manifest = verifyBundle(dir)
  return { ok: true, command: 'verify', directory: dir, version: manifest.version, files: Object.keys(manifest.files).length }
}

export { exists }
