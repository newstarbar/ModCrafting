/** Optional host hooks. Only install when the user explicitly passes --hooks. */
import fs from 'node:fs'
import path from 'node:path'
import { capabilitiesOf } from './host-capabilities.mjs'
import { assertWritablePath, atomicWrite, backupFile, ensureDir, exists, readText, removeIfEmpty, sha256, statSafe } from './fsx.mjs'
import { backupsDir } from './paths.mjs'

function entries(host, options) {
  const capability = capabilitiesOf(host).hooks
  if (!capability) return []
  const scope = options.flags.has('project') ? 'project' : 'global'
  return (capability[scope] ?? []).map((entry) => ({ ...entry, scope }))
}

/** Records must carry the absolute identity used later from another cwd. */
function resolveFile(entry, ctx) {
  const value = typeof entry.file === 'function' ? entry.file(ctx) : entry.file
  return path.resolve(value)
}

function contentOf(entry) {
  return typeof entry.content === 'function' ? entry.content() : entry.content
}

export function installHooks(host, ctx, options) {
  if (!options.flags.has('hooks')) return []
  const dryRun = options.flags.has('dry-run')
  const records = []
  // Pass 1: validate and render every hook before touching disk. A refused
  // target (symlink, hard link, directory) must not leave a partial install.
  const planned = []
  for (const entry of entries(host, options)) {
    const file = resolveFile(entry, ctx)
    const parent = path.dirname(file)
    if (!exists(parent) && entry.createParents !== true && entry.scope === 'global') {
      records.push({ file, scope: entry.scope, action: 'skipped', reason: `目录不存在：${parent}` })
      continue
    }
    assertWritablePath(file)
    const text = contentOf(entry)
    const existing = readText(file)
    const action = !existing.exists ? 'created' : existing.text === text ? 'unchanged' : 'updated'
    planned.push({ file, text, existing, action, record: { file, scope: entry.scope, sha256: sha256(Buffer.from(text)), action } })
  }
  // Pass 2: write.
  for (const item of planned) {
    if (dryRun) {
      records.push({ ...item.record, preview: item.text })
      continue
    }
    if (item.action === 'unchanged') {
      // Nothing to write: never rotate backups or touch mtime for a no-op install.
      records.push(item.record)
      continue
    }
    ensureDir(path.dirname(item.file))
    if (item.existing.exists) backupFile(item.file, path.join(backupsDir(), host.id))
    atomicWrite(item.file, item.text)
    records.push(item.record)
  }
  return records
}

export function removeHooks(records, { dryRun = false } = {}) {
  const removed = []
  const kept = []
  for (const record of records ?? []) {
    if (!record?.file) continue
    const file = path.resolve(record.file)
    // A skipped install record points at the target file; only regular files are ours.
    const stat = statSafe(file)
    if (!stat?.isFile()) continue
    const actual = sha256(fs.readFileSync(file))
    if (!record.sha256 || actual !== record.sha256) {
      kept.push({ ...record, reason: record.sha256 ? '文件已被修改，保留不删' : '缺少校验值，保留不删' })
      continue
    }
    if (!dryRun) {
      fs.rmSync(file, { force: true })
      removeIfEmpty(path.dirname(file))
    }
    removed.push(record)
  }
  return { removed, kept }
}

export function hooksStatus(host, ctx, options) {
  const capability = capabilitiesOf(host).hooks
  if (!capability) return []
  const scope = options.flags.has('project') ? 'project' : 'global'
  return (capability[scope] ?? []).map((entry) => {
    const file = resolveFile(entry, ctx)
    const stat = statSafe(file)
    const installed = Boolean(stat?.isFile())
    return { file, scope, installed, current: installed && sha256(fs.readFileSync(file)) === sha256(Buffer.from(contentOf(entry))) }
  })
}
