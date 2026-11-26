/** Installer state: what we wrote, so uninstall can be surgical. */
import path from 'node:path'
import { atomicWrite, exists, ensureDir, readJson } from './fsx.mjs'
import { stateFile } from './paths.mjs'

const EMPTY = { stateVersion: 1, installs: {} }

export function normalizeInstall(value) {
  return {
    ...value,
    skills: Array.isArray(value.skills) ? value.skills : [],
    rules: Array.isArray(value.rules) ? value.rules : [],
    commands: Array.isArray(value.commands) ? value.commands : [],
    hooks: Array.isArray(value.hooks) ? value.hooks : []
  }
}

export function readState() {
  const file = stateFile()
  if (!exists(file)) return structuredClone(EMPTY)
  try {
    const { data } = readJson(file)
    const installs = data.installs && typeof data.installs === 'object' ? data.installs : {}
    return { stateVersion: 1, installs: Object.fromEntries(Object.entries(installs).map(([id, value]) => [id, normalizeInstall(value)])) }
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

function mergeRecords(previous, next) {
  if (!Array.isArray(next)) return Array.isArray(previous) ? previous : []
  const byFile = new Map()
  for (const record of previous ?? []) if (record?.file) byFile.set(record.file, record)
  for (const record of next) if (record?.file) byFile.set(record.file, record)
  return [...byFile.values()]
}

export function recordHost(state, hostId, payload) {
  const previous = state.installs[hostId] ?? {}
  state.installs[hostId] = normalizeInstall({
    ...previous,
    bundleVersion: payload.bundleVersion ?? previous.bundleVersion,
    configFile: payload.configFile ?? previous.configFile,
    entry: payload.entry ?? previous.entry,
    skills: mergeRecords(previous.skills, payload.skills),
    rules: mergeRecords(previous.rules, payload.rules),
    commands: mergeRecords(previous.commands, payload.commands),
    hooks: mergeRecords(previous.hooks, payload.hooks),
    installedAt: new Date().toISOString()
  })
}

export function forgetHost(state, hostId) {
  delete state.installs[hostId]
}

export function installedHosts(state) {
  return Object.keys(state.installs)
}
