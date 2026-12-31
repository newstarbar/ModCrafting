/** Installer state: what we wrote, so uninstall can be surgical. */
import path from 'node:path'
import { atomicWrite, exists, ensureDir, readJson } from './fsx.mjs'
import { stateFile } from './paths.mjs'

const EMPTY = { stateVersion: 1, installs: {} }

/** A usable install entry is a plain object; anything else is malformed input. */
function isInstallRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function normalizeInstall(value) {
  const base = isInstallRecord(value) ? value : {}
  return {
    ...base,
    skills: Array.isArray(base.skills) ? base.skills : [],
    rules: Array.isArray(base.rules) ? base.rules : [],
    commands: Array.isArray(base.commands) ? base.commands : [],
    hooks: Array.isArray(base.hooks) ? base.hooks : []
  }
}

export function readState() {
  const file = stateFile()
  if (!exists(file)) return structuredClone(EMPTY)
  try {
    const { data } = readJson(file)
    const raw = isInstallRecord(data.installs) ? data.installs : {}
    // Drop only malformed entries: one bad host must not erase the rest.
    const installs = Object.fromEntries(
      Object.entries(raw)
        .filter(([, value]) => isInstallRecord(value))
        .map(([id, value]) => [id, normalizeInstall(value)])
    )
    return { stateVersion: 1, installs }
  } catch {
    return structuredClone(EMPTY)
  }
}

export function writeState(state, { dryRun = false } = {}) {
  if (dryRun) return stateFile()
  const file = stateFile()
  ensureDir(path.dirname(file))
  atomicWrite(file, `${JSON.stringify(state, null, 2)}\n`)
  return file
}

/**
 * Capability records (skills/rules/commands/hooks) are file-keyed: `file` is
 * the stable identity used when uninstalling. Records without a `file` are
 * unmanageable and therefore ignored. A later record replaces the earlier one
 * for the same file (last wins). The merge never prunes files recorded by an
 * earlier install; uninstall re-checks each file's hash, so user-modified
 * files stay in place instead of being deleted.
 */
function mergeRecords(previous, next) {
  if (!Array.isArray(next)) return Array.isArray(previous) ? previous : []
  const byFile = new Map()
  for (const record of previous ?? []) if (record?.file) byFile.set(record.file, record)
  for (const record of next) if (record?.file) byFile.set(record.file, record)
  return [...byFile.values()]
}

export function recordHost(state, hostId, payload = {}) {
  if (!state.installs) state.installs = {}
  const existing = state.installs[hostId]
  const previous = isInstallRecord(existing) ? existing : {}
  // Scalar pointers are append-only for the life of a host record: an explicit
  // null cannot clear them. `forgetHost` is the supported reset path.
  state.installs[hostId] = normalizeInstall({
    ...previous,
    bundleVersion: payload.bundleVersion ?? previous.bundleVersion,
    configFile: payload.configFile ?? previous.configFile,
    entry: payload.entry ?? previous.entry,
    skills: mergeRecords(previous.skills, payload.skills),
    rules: mergeRecords(previous.rules, payload.rules),
    commands: mergeRecords(previous.commands, payload.commands),
    hooks: mergeRecords(previous.hooks, payload.hooks),
    claudePromptHook: payload.claudePromptHook ?? previous.claudePromptHook,
    installedAt: new Date().toISOString()
  })
}

export function forgetHost(state, hostId) {
  delete state.installs[hostId]
}

export function installedHosts(state) {
  return Object.keys(state.installs)
}
