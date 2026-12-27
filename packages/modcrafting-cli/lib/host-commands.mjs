/** Managed command files for hosts with a slash-command mechanism. */
import fs from 'node:fs'
import path from 'node:path'
import { capabilitiesOf, statusOf } from './host-capabilities.mjs'
import { assertWritablePath, atomicWrite, backupFile, ensureDir, exists, readText, removeIfEmpty, sha256, statSafe } from './fsx.mjs'
import { backupsDir } from './paths.mjs'

/** Canonical placeholder used by every template; rendered per host format. */
const ARGUMENTS_TOKEN = '$ARGUMENTS'

export const COMMAND_TEMPLATES = [
  {
    name: 'mc-inspect',
    description: '检查模组工程并打开可视化工作台。',
    argumentHint: '工程路径（可省略，使用当前工作目录）',
    prompt: '按 modcrafting-plan 与 modcrafting-start 的沟通约定执行。如果用户提出的是新制作、复刻、还原或整合包需求，先说明会按 modcrafting-plan 确认需求与方案。使用 $ARGUMENTS；省略时使用当前工作目录，只有无法确定时才问。调用 mod_session、mod_environment（action="status"）与 mod_project（action="inspect"）检查环境和工程，调用 mod_workbench 打开同一后端的工作台；空目录先打开不带 projectPath 的概览页，说明可以新建模组。用普通中文简短说明当前能否开始、需要处理的实际问题和下一步，附可点击链接。此命令不编辑工程、不下载资料、不构建、不启动游戏、不执行 Git 操作。'
  },
  {
    name: 'mc-build',
    description: '打包当前模组并说明结果。',
    argumentHint: '工程路径（可省略）',
    prompt: '按 modcrafting-start 与 fabric-mod-development 的沟通约定执行。优先使用 $ARGUMENTS，否则使用当前工作目录。先用 mod_session 获取 sessionId，检查 mod_environment 和 mod_validate，再执行 mod_build(action="start", task="build", waitMs=30000)，返回 running 时用 mod_build(action="status", waitMs=30000) 在服务端等待真实结束；任务编号不等于成功。首次下载前说明网络和实际缓存位置，遵循用户授权与宿主策略。成功后用普通中文给出模组产物位置；失败时按 diagnostics 解释根因与下一步，详细日志按需用 action="log" 提供。不自动修改代码、启动游戏或发布。'
  },
  {
    name: 'mc-test',
    description: '在游戏中检查模组效果。',
    argumentHint: '想检查的功能，可附工程路径',
    prompt: '使用 fabric-game-validation 和 modcrafting-start，结合 $ARGUMENTS、当前工程和上文需求检查游戏效果；已有信息不要重复询问。先确认 mod_build 成功，再使用 mc_client 启动独立测试客户端并等待 canRunTests===true（纯服务端验证可用 mc_test mode="auto"）。配套组件由插件自动应用；版本不匹配时给出更新完整包并重启的处理方式。自动测试仅允许 ModCrafting Test World，并包含准备、操作、结果检查和清理。通过 mc_test 等待结束，以「已通过 / 未通过 / 暂时无法验证」说明功能结果及具体原因。截图（mc_observe）或发送命令（mc_control）成功不等于功能通过。'
  }
]

/** Markdown hosts read `$ARGUMENTS`; TOML hosts (Gemini/Qwen-style) read `{{args}}`. */
function defaultArgsPlaceholder(format) {
  return format === 'toml' ? '{{args}}' : ARGUMENTS_TOKEN
}

/**
 * Escape a value for a TOML basic string. Backslashes are doubled first so the
 * escapes inserted afterwards are never escaped twice; every quote is escaped,
 * which also neutralises `"""` inside a multiline prompt. Carriage returns
 * become the `\n` escape (never a raw CR), and remaining C0 controls become
 * `\uXXXX`. Single-line mode additionally escapes literal newlines and tabs.
 */
function escapeTomlString(value, { multiline = false } = {}) {
  let text = String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r\n/g, '\\n')
    .replace(/\r/g, '\\n')
  if (!multiline) text = text.replace(/\n/g, '\\n').replace(/\t/g, '\\t')
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

function extensionFor(format) {
  return format === 'toml' ? 'toml' : 'md'
}

/** YAML double-quoted scalar; JSON string syntax is a safe subset for these values. */
function yamlString(value) {
  return JSON.stringify(value ?? '')
}

export function renderCommand(template, format, argsPlaceholder = defaultArgsPlaceholder(format), { argumentHint = true } = {}) {
  const prompt = String(template.prompt ?? '').replaceAll(ARGUMENTS_TOKEN, argsPlaceholder)
  if (format === 'toml') {
    return `description = "${escapeTomlString(template.description)}"\nprompt = """\n${escapeTomlString(prompt, { multiline: true })}\n"""\n`
  }
  const frontmatter = [`---`, `description: ${yamlString(template.description)}`]
  if (argumentHint) frontmatter.push(`argument-hint: ${yamlString(template.argumentHint)}`)
  frontmatter.push('---')
  return `${frontmatter.join('\n')}\n\n${prompt}\n`
}

/** Host descriptors may return project-relative directories; records must be absolute. */
function resolveDirectory(raw) {
  return path.isAbsolute(raw) ? raw : path.resolve(raw)
}

function placeholderOf(capability) {
  return capability.argsPlaceholder ?? defaultArgsPlaceholder(capability.format)
}

export function installCommands(host, ctx, options) {
  const capability = capabilitiesOf(host).commands
  if (!capability) return []
  const scope = options.flags.has('project') ? 'project' : 'global'
  const raw = capability[scope]?.(ctx)
  if (!raw) return []
  const directory = resolveDirectory(raw)
  const dryRun = options.flags.has('dry-run')
  const parent = path.dirname(directory)
  if (!exists(parent) && !(capability.createParents === true && statusOf(host) === 'verified') && scope === 'global') {
    return [{ file: directory, scope, action: 'skipped', reason: `目录不存在：${parent}` }]
  }
  const argsPlaceholder = placeholderOf(capability)
  // Pass 1: validate and render every command before touching disk. A refused
  // target (symlink, hard link, directory) must not leave a partial install.
  const planned = COMMAND_TEMPLATES.map((template) => {
    const file = path.join(directory, `${template.name}.${extensionFor(capability.format)}`)
    assertWritablePath(file)
    const text = renderCommand(template, capability.format, argsPlaceholder, { argumentHint: capability.argumentHint !== false })
    const existing = readText(file)
    const action = !existing.exists ? 'created' : existing.text === text ? 'unchanged' : 'updated'
    return { record: { file, scope, sha256: sha256(Buffer.from(text)), action }, text, existing }
  })
  // Pass 2: write.
  const records = []
  for (const { record, text, existing } of planned) {
    if (dryRun) {
      records.push({ ...record, preview: text })
      continue
    }
    if (record.action === 'unchanged') {
      records.push(record)
      continue
    }
    ensureDir(directory)
    if (existing.exists) backupFile(record.file, path.join(backupsDir(), host.id))
    atomicWrite(record.file, text)
    records.push(record)
  }
  return records
}

export function removeCommands(records, { dryRun = false } = {}) {
  const removed = []
  const kept = []
  for (const record of records ?? []) {
    if (!record?.file) continue
    // A skipped install record points at the target directory, not a file; never read that.
    const stat = statSafe(record.file)
    if (!stat || !stat.isFile()) continue
    const actual = sha256(fs.readFileSync(record.file))
    if (!record.sha256 || actual !== record.sha256) {
      kept.push({ ...record, reason: record.sha256 ? '文件已被修改，保留不删' : '缺少校验值，保留不删' })
      continue
    }
    if (!dryRun) {
      fs.rmSync(record.file, { force: true })
      removeIfEmpty(path.dirname(record.file))
    }
    removed.push(record)
  }
  return { removed, kept }
}

export function commandsStatus(host, ctx, options) {
  const capability = capabilitiesOf(host).commands
  if (!capability) return []
  const scope = options.flags.has('project') ? 'project' : 'global'
  const raw = capability[scope]?.(ctx)
  if (!raw) return []
  const directory = resolveDirectory(raw)
  const argsPlaceholder = placeholderOf(capability)
  return COMMAND_TEMPLATES.map((template) => {
    const file = path.join(directory, `${template.name}.${extensionFor(capability.format)}`)
    // Only a regular file counts; never read a directory or symlink as a command.
    const installed = Boolean(statSafe(file)?.isFile())
    return {
      file,
      scope,
      name: template.name,
      installed,
      current: installed && sha256(fs.readFileSync(file)) === sha256(Buffer.from(renderCommand(template, capability.format, argsPlaceholder, { argumentHint: capability.argumentHint !== false })))
    }
  })
}
