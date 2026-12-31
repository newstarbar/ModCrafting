/**
 * Claude Code UserPromptSubmit hook installer for CLI-managed installs.
 *
 * Merges exactly ONE ModCrafting-owned hook entry into `settings.json` without
 * touching any user-owned hooks, and records enough state to remove precisely
 * that entry on `uninstall` (even when `claude mcp add` delegation was used).
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { atomicWrite, backupFile, ensureDir, exists, statSafe } from './fsx.mjs'
import { backupsDir, userHome } from './paths.mjs'

const HOOK_TAG = 'modcrafting-claude-prompt-hook'

function quoteShell(value) {
  return `"${String(value).replace(/\\/g, '/').replace(/"/g, '\\"')}"`
}

export function claudeSettingsPath(ctx, options) {
  if (options.values?.get('settings-path')) return path.resolve(String(options.values.get('settings-path')))
  if (options.flags.has('project')) return path.resolve(ctx.cwd || process.cwd(), '.claude', 'settings.json')
  return path.join(ctx.home || userHome(), '.claude', 'settings.json')
}

export function resolveHookSource(ctx, bundleDir) {
  const candidates = []
  if (bundleDir) candidates.push(path.join(bundleDir, 'hooks', 'user-prompt-submit.mjs'))
  if (ctx.script) {
    // Installed from npm package `modcrafting-mcp` (script = .../dist/mcp-server.js) or local dist.
    candidates.push(path.resolve(path.dirname(ctx.script), '..', 'hooks', 'user-prompt-submit.mjs'))
    // Repository checkout layout: .../packages/modcrafting-cli/lib -> repo root
    candidates.push(path.resolve(path.dirname(ctx.script), '..', 'plugins', 'modcrafting-fabric', 'hooks', 'user-prompt-submit.mjs'))
  }
  const selfDir = path.dirname(fileURLToPath(import.meta.url))
  // Repo checkout layout: <repo>/packages/modcrafting-cli/lib/claude-hooks.mjs -> <repo>/plugins/modcrafting-fabric/hooks/...
  candidates.push(path.resolve(selfDir, '..', '..', '..', 'plugins', 'modcrafting-fabric', 'hooks', 'user-prompt-submit.mjs'))
  // Bundle layout: <bundle>/cli/lib/claude-hooks.mjs -> <bundle>/hooks/...
  candidates.push(path.resolve(selfDir, '..', '..', 'hooks', 'user-prompt-submit.mjs'))
  for (const file of candidates) {
    const stat = statSafe(file)
    if (stat?.isFile()) return file
  }
  return undefined
}

function readSettings(file) {
  if (!exists(file)) return { exists: false, data: {}, eol: '\n', indent: 2 }
  try {
    const raw = fs.readFileSync(file, 'utf8')
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('settings.json 顶层不是对象')
    const eol = raw.includes('\r\n') ? '\r\n' : '\n'
    const indentMatch = raw.match(/\n(\s+)"/)
    const indent = indentMatch ? indentMatch[1].length : 2
    return { exists: true, data: parsed, eol, indent }
  } catch (error) {
    throw Object.assign(new Error(`Claude settings.json 无法解析（未写入）：${error.message}`), { code: 'CONFIG_CONFLICT' })
  }
}

function isOurHookItem(item) {
  return Boolean(item && typeof item === 'object' && Array.isArray(item.hooks) && item.hooks.some((h) => typeof h?.command === 'string' && h.command.includes(HOOK_TAG)))
}

function buildOurHookItem(hookFile, dataDir) {
  const command = `node ${quoteShell(hookFile)} --modcrafting-data-root ${quoteShell(dataDir)} # ${HOOK_TAG}`
  return { hooks: [{ type: 'command', command, timeout: 5 }] }
}

export function installClaudePromptHook(host, ctx, options) {
  if (host.id !== 'claude') return undefined
  // Only install on explicit Claude host selection (not --auto sweep where user didn't pick claude? install already resolved selected hosts).
  const dryRun = options.flags.has('dry-run')
  const dataDir = path.resolve(ctx.dataDir || path.join(ctx.home || userHome(), '.modcrafting', 'data', 'claude'))
  const destDir = path.join(dataDir, 'hooks')
  const destHook = path.join(destDir, 'user-prompt-submit.mjs')
  const source = resolveHookSource(ctx, ctx.bundleDir)
  if (!source) return { file: destHook, action: 'skipped', reason: '找不到随包附带的 UserPromptSubmit 钩子脚本' }

  const settingsFile = claudeSettingsPath(ctx, options)
  const doc = readSettings(settingsFile)
  const next = structuredClone(doc.data)
  if (!next.hooks || typeof next.hooks !== 'object' || Array.isArray(next.hooks)) next.hooks = {}
  if (!Array.isArray(next.hooks.UserPromptSubmit)) next.hooks.UserPromptSubmit = []
  next.hooks.UserPromptSubmit = next.hooks.UserPromptSubmit.filter((item) => !isOurHookItem(item))
  next.hooks.UserPromptSubmit.push(buildOurHookItem(destHook, dataDir))

  const settingsChanged = !doc.exists || JSON.stringify(next) !== JSON.stringify(doc.data)
  const hookSourceText = fs.readFileSync(source, 'utf8')
  const hookChanged = !exists(destHook) || fs.readFileSync(destHook, 'utf8') !== hookSourceText
  const serialized = JSON.stringify(next, null, doc.indent).replace(/\n/g, doc.eol) + doc.eol

  if (dryRun) {
    return {
      kind: 'claude-prompt-hook', file: settingsFile, hookFile: destHook, dataDir,
      action: settingsChanged || hookChanged ? 'update' : 'unchanged',
      preview: serialized
    }
  }

  ensureDir(destDir)
  if (hookChanged) {
    if (exists(destHook)) backupFile(destHook, path.join(backupsDir(), host.id))
    atomicWrite(destHook, hookSourceText)
  }
  if (settingsChanged) {
    const existingFile = exists(settingsFile)
    if (existingFile) backupFile(settingsFile, path.join(backupsDir(), host.id))
    atomicWrite(settingsFile, serialized)
  }
  return {
    kind: 'claude-prompt-hook', file: settingsFile, hookFile: destHook, dataDir,
    sha256: undefined,
    action: settingsChanged || hookChanged ? (doc.exists ? 'updated' : 'created') : 'unchanged'
  }
}

export function removeClaudePromptHook(record, { dryRun = false, home = userHome() } = {}) {
  if (!record || record.kind !== 'claude-prompt-hook') return undefined
  const settingsFile = record.file || path.join(home, '.claude', 'settings.json')
  const destHook = record.hookFile
  const results = []
  if (exists(settingsFile)) {
    try {
      const doc = readSettings(settingsFile)
      const next = structuredClone(doc.data)
      if (Array.isArray(next.hooks?.UserPromptSubmit)) {
        const before = next.hooks.UserPromptSubmit.length
        next.hooks.UserPromptSubmit = next.hooks.UserPromptSubmit.filter((item) => !isOurHookItem(item))
        if (next.hooks.UserPromptSubmit.length !== before) {
          if (next.hooks.UserPromptSubmit.length === 0) delete next.hooks.UserPromptSubmit
          if (Object.keys(next.hooks).length === 0) delete next.hooks
          if (!dryRun) {
            backupFile(settingsFile, path.join(backupsDir(), 'claude'))
            const serialized = JSON.stringify(next, null, doc.indent).replace(/\n/g, doc.eol) + doc.eol
            atomicWrite(settingsFile, serialized)
          }
          results.push('settings')
        }
      }
    } catch { /* leave unreadable settings untouched */ }
  }
  if (destHook && exists(destHook) && path.basename(destHook) === 'user-prompt-submit.mjs') {
    // Only remove hook file if no other settings reference it and its content matches our hook marker.
    const content = fs.readFileSync(destHook, 'utf8')
    if (content.includes('UserPromptSubmit') && content.includes('modcrafting')) {
      if (!dryRun) fs.rmSync(destHook, { force: true })
      results.push('hook-file')
    }
  }
  return { kind: 'claude-prompt-hook', file: settingsFile, removed: results }
}
