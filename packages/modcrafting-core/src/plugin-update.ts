/**
 * Plugin self-update contract shared by the browser backend and workbench UI.
 * Pure data and validation only: network access, filesystem state and the
 * installer child process live in the plugin adapter.
 */

export const PLUGIN_RELEASE_REPOSITORY = 'newstarbar/ModCrafting'
export const PLUGIN_RELEASE_API = 'https://api.github.com'
export const PLUGIN_MANUAL_UPDATE_COMMAND = 'npx -y modcrafting@latest update'
const NOTES_LIMIT = 4000

export type PluginUpdatePhase =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'installing'
  | 'awaiting-restart'
  | 'error'

export type PluginInstallMode = 'installer' | 'external' | 'viewer'

/** Why an external copy cannot update itself in the browser. */
export type PluginExternalKind = 'development' | 'npx' | 'other'

export type PluginReleaseInfo = {
  version: string
  tag: string
  name: string
  publishedAt?: string
  /** Plain-text release notes, already trimmed and bounded. */
  notes: string
  url?: string
}

export type PluginUpdateError = { code: string; message: string }

export type PluginUpdatedHost = { id: string; label?: string; restartHint?: string; version?: string }

export type PluginPendingRestart = {
  version: string
  fromVersion?: string
  hosts: PluginUpdatedHost[]
  completedAt: string
}

export type PluginUpdateInstallState = { targetVersion: string; startedAt: string }

export type PluginUpdateStatus = {
  currentVersion: string
  latestVersion?: string
  phase: PluginUpdatePhase
  /** True while a check request is in flight, even when a cached result stays visible. */
  checking: boolean
  updateAvailable: boolean
  release?: PluginReleaseInfo
  checkedAt?: string
  autoCheck: boolean
  autoCheckConfigurable: boolean
  installMode: PluginInstallMode
  externalKind?: PluginExternalKind
  /** Entry script of the running backend, shown so users can tell which copy is live. */
  entryPath?: string
  autoUpdateSupported: boolean
  /** Human-readable reason when automatic updating is unavailable. */
  reason?: string
  /** Installer-managed hosts that `update` would rewrite. */
  installerHostIds: string[]
  pendingRestart?: PluginPendingRestart
  installing?: PluginUpdateInstallState
  error?: PluginUpdateError
  manualCommand?: string
}

export const PLUGIN_UPDATE_ERRORS = {
  notSupported: 'UPDATE_NOT_SUPPORTED',
  notAvailable: 'UPDATE_NOT_AVAILABLE',
  confirmRequired: 'UPDATE_CONFIRM_REQUIRED',
  inProgress: 'UPDATE_IN_PROGRESS',
  targetMismatch: 'UPDATE_TARGET_MISMATCH',
  checkFailed: 'UPDATE_CHECK_FAILED',
  failed: 'UPDATE_FAILED'
} as const

/** Parse `X.Y.Z` (optionally `v`-prefixed and with build metadata) into numeric parts. */
export function parsePluginVersion(value: string | undefined | null): [number, number, number] | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[+-][0-9A-Za-z.+-]+)?$/.exec(String(value ?? '').trim())
  if (!match) return undefined
  const parts: [number, number, number] = [Number(match[1]), Number(match[2]), Number(match[3])]
  return parts.every(Number.isSafeInteger) ? parts : undefined
}

/** Compare two version strings; unparsable values compare equal so callers fail closed. */
export function comparePluginVersions(left: string, right: string): number {
  const a = parsePluginVersion(left)
  const b = parsePluginVersion(right)
  if (!a || !b) return 0
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1
  }
  return 0
}

export function isNewerPluginVersion(current: string, candidate: string): boolean {
  return comparePluginVersions(candidate, current) > 0
}

/** Release tags are stable numeric versions only; never accept arbitrary refs. */
export function pluginVersionFromTag(tag: unknown): string | undefined {
  const match = /^v?(\d+\.\d+\.\d+)$/.exec(String(tag ?? '').trim())
  return match ? match[1] : undefined
}

export function trimPluginReleaseNotes(value: unknown): string {
  const text = String(value ?? '').replace(/\r\n/g, '\n').trim()
  if (!text) return ''
  return text.length > NOTES_LIMIT ? `${text.slice(0, NOTES_LIMIT)}…` : text
}

/** Only GitHub API endpoints (or an explicit loopback HTTP fixture) are allowed. */
export function pluginReleaseApiBase(configured?: string): string {
  if (!configured) return PLUGIN_RELEASE_API
  let url: URL
  try {
    url = new URL(configured)
  } catch {
    throw new Error('MODCRAFTING_RELEASE_API 不是合法地址')
  }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Error('MODCRAFTING_RELEASE_API 只允许 https，或本机 http 地址')
  }
  return configured.replace(/\/+$/, '')
}

export function parsePluginReleasePayload(payload: unknown): PluginReleaseInfo {
  if (!payload || typeof payload !== 'object') throw new Error('发布信息格式不正确：缺少 JSON 对象')
  const record = payload as Record<string, unknown>
  if (record.draft === true || record.prerelease === true) throw new Error('最新发布是预发布版本，已跳过')
  const version = pluginVersionFromTag(record.tag_name)
  if (!version) throw new Error(`发布 tag 不是稳定版本号：${String(record.tag_name ?? '（空）')}`)
  const candidate = typeof record.html_url === 'string' ? record.html_url : ''
  const url = candidate.startsWith(`https://github.com/${PLUGIN_RELEASE_REPOSITORY}/releases/`) ? candidate : undefined
  return {
    version,
    tag: `v${version}`,
    name: typeof record.name === 'string' && record.name.trim() ? record.name.trim() : `v${version}`,
    ...(typeof record.published_at === 'string' ? { publishedAt: record.published_at } : {}),
    notes: trimPluginReleaseNotes(record.body),
    ...(url ? { url } : {})
  }
}
