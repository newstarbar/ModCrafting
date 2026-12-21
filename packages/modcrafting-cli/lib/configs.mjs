/**
 * Host config writers. One merge path for JSON hosts, one surgical patcher for
 * Codex TOML. Every write is idempotent, backed up and atomic; nothing else in
 * the file is touched.
 */
import path from 'node:path'
import { CliError, EXIT } from './args.mjs'
import { SERVER_NAME } from './hosts.mjs'
import { capabilitiesOf, statusOf } from './host-capabilities.mjs'
import { gooseHasExtension, removeGooseExtension, renderGooseExtension, upsertGooseExtension } from './goose-yaml.mjs'
import {
  assertWritablePath, atomicWrite, backupFile, deepEqual, detectIndent, ensureDir,
  exists, readJson, readText, serializeJson, stripBom
} from './fsx.mjs'
import { readServerBlock, removeServerBlock, renderServerBlock, upsertServerBlock } from './toml.mjs'
import { appData, backupsDir, configHome, dataDir as defaultDataDir, userHome } from './paths.mjs'

const configOf = (host) => capabilitiesOf(host).mcp

/** GUI hosts are launched without a login shell, so `node` alone often is not on PATH. */
const ABSOLUTE_NODE = new Set(['cursor', 'trae', 'devin-desktop', 'workbuddy', 'codebuddy', 'qoder', 'claude-desktop', 'pi', 'zed', 'warp', 'cline', 'roo', 'kiro', 'junie', 'antigravity'])
const EXTRA_FLAGS = new Map([
  ['workbuddy', ['--web', '--workbench=builtin', '--text=digest']],
  ['codebuddy', ['--web', '--text=digest']]
])

export function buildContext(host, { bundle, options }) {
  const nodeOverride = options.values?.get('node')
  const absolute = Boolean(nodeOverride) || ABSOLUTE_NODE.has(host.id)
  const node = nodeOverride ? path.resolve(nodeOverride) : absolute ? process.execPath : 'node'
  const dataOverride = options.values?.get('data-root')
  return {
    platform: process.platform,
    env: process.env,
    home: userHome(),
    appData: appData(),
    configHome: configHome(),
    node,
    nodeIsAbsolute: absolute,
    script: path.join(bundle.directory, bundle.manifest.entry),
    flags: EXTRA_FLAGS.get(host.id) ?? ['--web'],
    bundleDir: bundle.directory,
    dataDir: dataOverride ? path.resolve(dataOverride) : defaultDataDir(host.id)
  }
}

export function configCandidates(host, ctx, options) {
  if (host.id === 'generic') {
    const override = options.values?.get('config-path')
    if (!override) throw new CliError('generic 宿主必须提供 --config-path <文件>', { code: 'USAGE' })
    return [path.resolve(override)]
  }
  const config = configOf(host)
  if (!config || config.kind === 'none' || typeof config.paths !== 'function') {
    throw new CliError(`${host.label} 不支持直接写 MCP 配置`, { code: 'UNSUPPORTED_HOST', exitCode: EXIT.UNSUPPORTED })
  }
  const candidates = config.paths(ctx)
  if (!candidates.length) {
    throw new CliError(`${host.label} 不支持直接写 MCP 配置`, { code: 'UNSUPPORTED_HOST', exitCode: EXIT.UNSUPPORTED })
  }
  return candidates
}

export function pickConfigFile(candidates) {
  return candidates.find((file) => exists(file)) ?? candidates[0]
}

function guardParent(file, host, { allowCreate, dryRun }) {
  const parent = path.dirname(file)
  if (exists(parent)) return
  if (!allowCreate) {
    throw new CliError(
      `目录不存在：${parent}\n${host.label} 可能没有安装，或安装路径不同。请确认后重试，或用 --config-path 指定文件。`,
      { code: 'UNSUPPORTED_HOST', exitCode: EXIT.UNSUPPORTED }
    )
  }
  if (!dryRun) ensureDir(parent)
}

function setPath(data, keys, value) {
  let cursor = data
  for (const key of keys.slice(0, -1)) {
    if (cursor[key] === undefined) cursor[key] = {}
    if (typeof cursor[key] !== 'object' || cursor[key] === null || Array.isArray(cursor[key])) {
      throw new CliError(`配置里的 ${keys.join('.')} 不是对象，无法安全合并`, { code: 'CONFIG_CONFLICT', exitCode: EXIT.CONFIG })
    }
    cursor = cursor[key]
  }
  cursor[keys.at(-1)] = value
}

function deletePath(data, keys) {
  const chain = []
  let cursor = data
  for (const key of keys.slice(0, -1)) {
    if (typeof cursor?.[key] !== 'object' || cursor[key] === null) return false
    chain.push([cursor, key])
    cursor = cursor[key]
  }
  const leaf = keys.at(-1)
  if (!(leaf in cursor)) return false
  delete cursor[leaf]
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const [parent, key] = chain[index]
    if (Object.keys(parent[key]).length === 0) delete parent[key]
  }
  return true
}

function entryAt(host, data) {
  let node = data
  for (const key of configOf(host).rootKey) {
    node = node?.[key]
    if (node === undefined) return undefined
  }
  return node?.[SERVER_NAME]
}

export function readEntry(host, ctx, options) {
  const file = pickConfigFile(configCandidates(host, ctx, options))
  if (!exists(file)) return { file, entry: undefined }
  if (configOf(host).kind === 'toml') return { file, block: readServerBlock(stripBom(readText(file).text), SERVER_NAME) }
  if (configOf(host).kind === 'yaml') return { file, block: readText(file).text }
  return { file, entry: entryAt(host, readJson(file).data) }
}

export function snippet(host, ctx) {
  const config = configOf(host)
  const entry = config.entry(ctx)
  if (config.kind === 'toml') return renderServerBlock(SERVER_NAME, entry)
  if (config.kind === 'yaml') return renderGooseExtension({ node: ctx.node, script: ctx.script, args: [ctx.script, ...ctx.flags], dataDir: ctx.dataDir })
  const build = (keys, value) => (keys.length === 1 ? { [keys[0]]: value } : { [keys[0]]: build(keys.slice(1), value) })
  return JSON.stringify(build([...config.rootKey], { [SERVER_NAME]: entry }), null, 2)
}

export function applyMcp(host, ctx, options, state) {
  const config = configOf(host)
  if (config.kind === 'cli') {
    throw new CliError(
      `${host.label} 必须通过官方命令安装：\n  ${capabilitiesOf(host).native?.install ?? ''}\n然后重启宿主。`,
      { code: 'UNSUPPORTED_HOST', exitCode: EXIT.UNSUPPORTED }
    )
  }
  const file = pickConfigFile(configCandidates(host, ctx, options))
  const entry = config.entry(ctx)
  const dryRun = options.flags.has('dry-run')
  const explicitPath = host.id === 'generic' && Boolean(options.values?.get('config-path'))
  guardParent(file, host, { allowCreate: explicitPath || (config.createParents === true && statusOf(host) === 'verified'), dryRun })
  assertWritablePath(file)

  if (config.kind === 'toml') {
    const document = exists(file) ? readText(file) : { exists: false, text: '' }
    const result = upsertServerBlock(stripBom(document.text), SERVER_NAME, entry)
    if (!result.changed) return { host: host.id, file, action: 'unchanged', entry }
    if (dryRun) return { host: host.id, file, action: document.exists ? 'update' : 'create', entry, preview: result.text }
    const backup = backupFile(file, path.join(backupsDir(), host.id))
    atomicWrite(file, result.text)
    return { host: host.id, file, action: document.exists ? 'updated' : 'created', backup, entry }
  }

  if (config.kind === 'yaml') {
    const document = exists(file) ? readText(file) : { exists: false, text: '' }
    const next = upsertGooseExtension(document.text, { node: ctx.node, script: ctx.script, args: [ctx.script, ...ctx.flags], dataDir: ctx.dataDir })
    if (document.exists && next === document.text) return { host: host.id, file, action: 'unchanged', entry }
    if (dryRun) return { host: host.id, file, action: document.exists ? 'update' : 'create', entry, preview: next }
    const backup = document.exists ? backupFile(file, path.join(backupsDir(), host.id)) : undefined
    atomicWrite(file, next)
    return { host: host.id, file, action: document.exists ? 'updated' : 'created', backup, entry }
  }

  const document = readJson(file)
  const existing = entryAt(host, document.data)
  if (existing !== undefined && deepEqual(existing, entry)) return { host: host.id, file, action: 'unchanged', entry }
  const next = structuredClone(document.data)
  setPath(next, [...config.rootKey, SERVER_NAME], entry)
  const text = serializeJson(next, { eol: document.eol, indent: detectIndent(document.text) })
  if (document.exists && readText(file).text === text) return { host: host.id, file, action: 'unchanged', entry }
  const action = existing === undefined ? 'created' : 'updated'
  if (dryRun) return { host: host.id, file, action: document.exists ? action : 'created', entry, preview: text }
  const backup = document.exists ? backupFile(file, path.join(backupsDir(), host.id)) : undefined
  atomicWrite(file, text)
  return { host: host.id, file, action: document.exists ? action : 'created', backup, entry }
}

export function removeMcp(host, ctx, options) {
  const config = configOf(host)
  if (config.kind === 'cli') return { host: host.id, action: 'manual' }
  const file = pickConfigFile(configCandidates(host, ctx, options))
  if (!exists(file)) return { host: host.id, file, action: 'absent' }
  assertWritablePath(file)
  const dryRun = options.flags.has('dry-run')

  if (config.kind === 'toml') {
    const result = removeServerBlock(stripBom(readText(file).text), SERVER_NAME)
    if (!result.changed) return { host: host.id, file, action: 'absent' }
    if (dryRun) return { host: host.id, file, action: 'remove' }
    const backup = backupFile(file, path.join(backupsDir(), host.id))
    atomicWrite(file, result.text)
    return { host: host.id, file, action: 'removed', backup }
  }

  if (config.kind === 'yaml') {
    const text = readText(file).text
    if (!gooseHasExtension(text)) return { host: host.id, file, action: 'absent' }
    if (dryRun) return { host: host.id, file, action: 'remove' }
    const backup = backupFile(file, path.join(backupsDir(), host.id))
    atomicWrite(file, removeGooseExtension(text))
    return { host: host.id, file, action: 'removed', backup }
  }

  const document = readJson(file)
  const next = structuredClone(document.data)
  if (!deletePath(next, [...config.rootKey, SERVER_NAME])) return { host: host.id, file, action: 'absent' }
  if (dryRun) return { host: host.id, file, action: 'remove' }
  const backup = backupFile(file, path.join(backupsDir(), host.id))
  atomicWrite(file, serializeJson(next, { eol: document.eol, indent: detectIndent(document.text) }))
  return { host: host.id, file, action: 'removed', backup }
}

export function configStatus(host, ctx, options) {
  const config = configOf(host)
  const candidates = configCandidates(host, ctx, options)
  const file = pickConfigFile(candidates)
  if (!exists(file)) return { file, exists: false, readable: true }
  try {
    if (config.kind === 'toml') return { file, exists: true, readable: true, hasEntry: Boolean(readServerBlock(stripBom(readText(file).text), SERVER_NAME)) }
    if (config.kind === 'yaml') return { file, exists: true, readable: true, hasEntry: gooseHasExtension(stripBom(readText(file).text)) }
    return { file, exists: true, readable: true, hasEntry: entryAt(host, readJson(file).data) !== undefined }
  } catch (error) {
    return { file, exists: true, readable: false, error: error.message }
  }
}
