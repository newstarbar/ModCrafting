/**
 * Plugin update service for the workbench.
 *
 * - Checks GitHub Releases (cached with TTL + ETag) without blocking startup.
 * - Applies updates only to installer-managed copies by spawning the bundled
 *   zero-dependency CLI (`cli/bin/modcrafting.mjs update --bundle-version X`),
 *   so hash verification, backups, host config rewrites and state bookkeeping
 *   stay in one implementation.
 * - Never hot-swaps the running process or restarts the host: success becomes
 *   "awaiting restart" and the UI tells the user what to restart.
 */
import { spawn } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { CoreError } from '../../../packages/modcrafting-core/src/runtime.ts'
import {
  PLUGIN_MANUAL_UPDATE_COMMAND,
  PLUGIN_RELEASE_API,
  PLUGIN_RELEASE_REPOSITORY,
  PLUGIN_UPDATE_ERRORS,
  isNewerPluginVersion,
  parsePluginReleasePayload,
  pluginReleaseApiBase,
  pluginVersionFromTag,
  trimPluginReleaseNotes,
  type PluginExternalKind,
  type PluginInstallMode,
  type PluginPendingRestart,
  type PluginReleaseInfo,
  type PluginUpdateInstallState,
  type PluginUpdateStatus
} from '../../../packages/modcrafting-core/src/plugin-update.ts'

export interface PluginUpdateController {
  status(): PluginUpdateStatus
  check(options?: { manual?: boolean }): Promise<PluginUpdateStatus>
  install(version: string, confirm: boolean): Promise<PluginUpdateStatus>
  setAutoCheck(enabled: boolean): Promise<PluginUpdateStatus>
  startAutoCheck(): void
  dispose(): void
}

export type PluginUpdateServiceOptions = {
  currentVersion: string
  dataRoot: string
  entryScript?: string
  env?: NodeJS.ProcessEnv
  installerHome?: string
  readOnly?: boolean
  now?: () => number
  fetchImpl?: typeof fetch
  onChange?: (status: PluginUpdateStatus) => void
  nodeExecutable?: string
  ttlMs?: number
  checkTimeoutMs?: number
  installTimeoutMs?: number
  autoCheckDelayMs?: number
}

type CacheFile = { checkedAt?: string; etag?: string; release?: PluginReleaseInfo }
type PrefsFile = { autoCheck?: boolean }

const OUTPUT_LIMIT = 1024 * 1024
const DEFAULT_TTL_MS = 6 * 60 * 60 * 1000
const LOCK_STALE_MS = 15 * 60 * 1000

function isTruthyEnv(value: string | undefined): boolean {
  return Boolean(value) && !['0', 'false', 'off', 'no'].includes(String(value).toLowerCase())
}

function isEnabledEnv(value: string | undefined): boolean | undefined {
  if (value === undefined || value === '') return undefined
  return !['0', 'false', 'off', 'no'].includes(String(value).toLowerCase())
}

function userHome(env: NodeJS.ProcessEnv): string {
  if (process.platform === 'win32' && env.USERPROFILE) return env.USERPROFILE
  if (env.HOME) return env.HOME
  return os.homedir()
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return undefined
  }
}

function writeJsonAtomic(file: string, value: unknown): boolean {
  try {
    mkdirSync(path.dirname(file), { recursive: true })
    const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`
    writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' })
    renameSync(temp, file)
    return true
  } catch {
    return false
  }
}

function sanitizeCachedRelease(value: unknown): PluginReleaseInfo | undefined {
  if (!value || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  const version = pluginVersionFromTag(record.version)
  if (!version) return undefined
  const candidate = typeof record.url === 'string' ? record.url : ''
  const url = candidate.startsWith(`https://github.com/${PLUGIN_RELEASE_REPOSITORY}/releases/`) ? candidate : undefined
  return {
    version,
    tag: `v${version}`,
    name: typeof record.name === 'string' && record.name.trim() ? record.name.trim() : `v${version}`,
    ...(typeof record.publishedAt === 'string' ? { publishedAt: record.publishedAt } : {}),
    notes: trimPluginReleaseNotes(record.notes),
    ...(url ? { url } : {})
  }
}

function sanitizePending(value: unknown): PluginPendingRestart | undefined {
  if (!value || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  const version = pluginVersionFromTag(record.version)
  if (!version || typeof record.completedAt !== 'string') return undefined
  const hosts = Array.isArray(record.hosts)
    ? record.hosts.map((entry) => {
        const row = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {}
        return {
          id: typeof row.id === 'string' ? row.id : '',
          ...(typeof row.label === 'string' ? { label: row.label } : {}),
          ...(typeof row.restartHint === 'string' ? { restartHint: row.restartHint } : {}),
          ...(typeof row.version === 'string' ? { version: row.version } : {})
        }
      }).filter((row) => row.id)
    : []
  return {
    version,
    ...(typeof record.fromVersion === 'string' ? { fromVersion: record.fromVersion } : {}),
    hosts,
    completedAt: record.completedAt
  }
}

/**
 * Installed bundles live at `<installerHome>/versions/<version>/dist/mcp-server.js`.
 * When the host entry omits MODCRAFTING_HOME, recover the installer home from
 * that path (only if it holds installer state) so project-local installs work.
 */
function inferInstallerHome(entryPath: string): string | undefined {
  if (!entryPath) return undefined
  const normalized = path.normalize(entryPath)
  const marker = `${path.sep}versions${path.sep}`
  const index = normalized.lastIndexOf(marker)
  if (index <= 0) return undefined
  const rest = normalized.slice(index + marker.length).split(path.sep)
  if (rest.length < 2 || rest[1] !== 'dist') return undefined
  const candidate = normalized.slice(0, index)
  return existsSync(path.join(candidate, 'state.json')) ? candidate : undefined
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function clip(text: string, limit = 4000): string {
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

/** CLI `--json` is pretty-printed and may be preceded by Node warnings; find the JSON envelope. */
function parseCliJson(text: string): Record<string, unknown> | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  const asObject = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
  try { return asObject(JSON.parse(trimmed)) } catch { /* diagnostics may precede the JSON */ }
  let start = trimmed.indexOf('{')
  const last = trimmed.lastIndexOf('}')
  while (start >= 0 && last > start) {
    try { return asObject(JSON.parse(trimmed.slice(start, last + 1))) } catch { /* try the next brace */ }
    start = trimmed.indexOf('{', start + 1)
  }
  return undefined
}

export class PluginUpdateService implements PluginUpdateController {
  private readonly currentVersion: string
  private readonly env: NodeJS.ProcessEnv
  private readonly installerHome: string
  private readonly versionsDir: string
  private readonly stateFile: string
  private readonly cacheFile: string
  private readonly prefsFile: string
  private readonly pendingFile: string
  private readonly lockFile: string
  private readonly bundleRoot: string
  private readonly cliEntry: string
  private readonly entryPath: string
  private readonly readOnly: boolean
  private readonly now: () => number
  private readonly fetchImpl: typeof fetch
  private readonly onChange?: (status: PluginUpdateStatus) => void
  private readonly nodeExecutable: string
  private readonly ttlMs: number
  private readonly checkTimeoutMs: number
  private readonly installTimeoutMs: number
  private readonly autoCheckDelayMs: number

  private installMode: PluginInstallMode = 'external'
  private externalKind: PluginExternalKind | undefined
  private reason: string | undefined
  private installerHostIds: string[] = []
  private autoCheck = true
  private autoCheckConfigurable = true
  private release: PluginReleaseInfo | undefined
  private checkedAt: string | undefined
  private cacheEtag: string | undefined
  private pending: PluginPendingRestart | undefined
  private installing: PluginUpdateInstallState | undefined
  private error: PluginUpdateStatus['error']
  private checking = false
  private checkPromise: Promise<PluginUpdateStatus> | undefined
  private autoTimer: ReturnType<typeof setTimeout> | undefined
  private activeChild: ReturnType<typeof spawn> | undefined
  private lockHeld = false
  private disposed = false

  constructor(options: PluginUpdateServiceOptions) {
    this.currentVersion = options.currentVersion
    this.env = options.env ?? process.env
    this.readOnly = options.readOnly === true
    this.now = options.now ?? (() => Date.now())
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
    this.onChange = options.onChange
    this.nodeExecutable = options.nodeExecutable ?? process.execPath
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
    this.checkTimeoutMs = options.checkTimeoutMs ?? 5000
    this.installTimeoutMs = options.installTimeoutMs ?? 10 * 60 * 1000
    this.autoCheckDelayMs = options.autoCheckDelayMs ?? 2500
    const entry = options.entryScript ?? process.argv[1] ?? ''
    this.entryPath = entry ? path.resolve(entry) : ''
    this.installerHome = options.installerHome
      ? path.resolve(options.installerHome)
      : this.env.MODCRAFTING_HOME
        ? path.resolve(this.env.MODCRAFTING_HOME)
        : inferInstallerHome(this.entryPath) ?? path.join(userHome(this.env), '.modcrafting')
    this.versionsDir = path.join(this.installerHome, 'versions')
    this.stateFile = path.join(this.installerHome, 'state.json')
    this.cacheFile = path.join(this.installerHome, 'update-check.json')
    this.prefsFile = path.join(this.installerHome, 'update-prefs.json')
    this.pendingFile = path.join(this.installerHome, 'update-pending.json')
    this.lockFile = path.join(this.installerHome, 'update.lock')
    const entryDir = entry ? path.dirname(path.resolve(entry)) : ''
    // The bundle entry lives at <bundle>/dist/mcp-server.js; `cli/` sits beside `dist/`.
    this.bundleRoot = entryDir ? (path.basename(entryDir) === 'dist' ? path.dirname(entryDir) : entryDir) : ''
    this.cliEntry = this.bundleRoot ? path.join(this.bundleRoot, 'cli', 'bin', 'modcrafting.mjs') : ''
    this.initialize()
  }

  private initialize() {
    const envAuto = isEnabledEnv(this.env.MODCRAFTING_UPDATE_CHECK)
    if (envAuto === false) {
      this.autoCheckConfigurable = false
      this.autoCheck = false
    } else {
      const prefs = readJson(this.prefsFile) as PrefsFile | undefined
      this.autoCheck = prefs?.autoCheck !== false
    }

    // Prior check result stays visible while a fresh check runs (or when offline).
    const cache = readJson(this.cacheFile) as CacheFile | undefined
    if (cache && typeof cache === 'object') {
      const release = sanitizeCachedRelease(cache.release)
      if (release) {
        this.release = release
        this.checkedAt = typeof cache.checkedAt === 'string' && Number.isFinite(Date.parse(cache.checkedAt)) ? cache.checkedAt : undefined
        this.cacheEtag = typeof cache.etag === 'string' ? cache.etag : undefined
      }
    }
    this.pending = sanitizePending(readJson(this.pendingFile))

    if (this.readOnly) {
      this.installMode = 'viewer'
      this.reason = '离线回看为只读模式，不能更新插件。'
      return
    }
    this.detectInstallMode()
  }

  private readInstallerHosts(): Array<{ id: string; version?: string }> {
    const raw = readJson(this.stateFile) as { installs?: Record<string, unknown> } | undefined
    const installs = raw?.installs
    if (!installs || typeof installs !== 'object' || Array.isArray(installs)) return []
    return Object.entries(installs)
      .filter(([, value]) => value && typeof value === 'object' && !Array.isArray(value))
      .map(([id, value]) => {
        const record = value as Record<string, unknown>
        return { id, ...(typeof record.bundleVersion === 'string' ? { version: record.bundleVersion } : {}) }
      })
  }

  private detectInstallMode() {
    const hosts = this.readInstallerHosts()
    const real = (file: string) => {
      try { return realpathSync(file) } catch { return path.resolve(file) }
    }
    const entry = real(this.bundleRoot || '.')
    const versions = real(this.versionsDir)
    const relative = path.relative(versions, entry)
    const insideVersions = Boolean(relative) && !relative.startsWith('..') && !path.isAbsolute(relative)
    const versionDir = insideVersions ? relative.split(path.sep)[0] : undefined

    if (!insideVersions) {
      const repoRoot = this.bundleRoot ? path.resolve(this.bundleRoot, '..', '..') : ''
      const development = Boolean(repoRoot)
        && existsSync(path.join(repoRoot, 'packages', 'modcrafting-cli', 'bin', 'modcrafting.mjs'))
        && existsSync(path.join(repoRoot, 'packages', 'modcrafting-core', 'src', 'index.ts'))
      const normalizedEntry = entry.replace(/\\/g, '/')
      const npx = /\/_npx\//.test(normalizedEntry) || /\/node_modules\/modcrafting(?:-mcp)?\//.test(normalizedEntry)
      this.installMode = 'external'
      this.externalKind = development ? 'development' : npx ? 'npx' : 'other'
      this.reason = development
        ? '当前运行的是仓库本地构建（开发目录），不是安装器安装的副本，因此不会在浏览器里自动更新。更新源码并重新构建后重启宿主即可；要让宿主支持浏览器一键更新，请改用安装器安装。'
        : npx
          ? '当前由 npx / npm 包缓存直接运行，入口不受安装器管理，无法自动改写。请在终端更新安装器管理的宿主，或改用安装器安装到宿主。'
          : '当前运行的入口不在安装器管理的 versions 目录中（可能是宿主原生插件或手动配置的副本），无法安全地自动改写配置。'
      return
    }
    if (versionDir !== this.currentVersion) {
      this.installMode = 'external'
      this.externalKind = 'other'
      this.reason = `当前入口位于版本目录 ${versionDir ?? '未知'}，与运行版本 ${this.currentVersion} 不一致，已停用自动更新；请使用手动命令更新。`
      return
    }
    if (!this.cliEntry || !existsSync(this.cliEntry)) {
      this.installMode = 'external'
      this.externalKind = 'other'
      this.reason = '这个安装包缺少随包安装器（cli/bin/modcrafting.mjs），无法自动更新；请使用手动命令更新。'
      return
    }
    if (!hosts.length) {
      this.installMode = 'external'
      this.externalKind = 'other'
      this.reason = '安装器记录里没有可更新的宿主（state.json 缺失或为空），请使用手动命令安装或更新。'
      return
    }
    this.installMode = 'installer'
    this.externalKind = undefined
    this.reason = undefined
    this.installerHostIds = hosts.map((host) => host.id)
  }

  private hostsAtVersion(target: string): boolean {
    const hosts = this.readInstallerHosts()
    if (!hosts.length) return false
    return hosts.every((host) => {
      const parsed = pluginVersionFromTag(host.version)
      return Boolean(parsed) && !isNewerPluginVersion(parsed!, target)
    })
  }

  private currentPending(latest: string | undefined): PluginPendingRestart | undefined {
    if (!this.pending || !latest || this.pending.version !== latest) return undefined
    if (!isNewerPluginVersion(this.currentVersion, latest)) return undefined
    return this.hostsAtVersion(latest) ? this.pending : undefined
  }

  status(): PluginUpdateStatus {
    const latest = this.release?.version
    const newer = Boolean(latest && isNewerPluginVersion(this.currentVersion, latest))
    const pending = this.currentPending(latest)

    let phase: PluginUpdateStatus['phase']
    if (this.installing) phase = 'installing'
    else if (pending) phase = 'awaiting-restart'
    else if (newer) phase = 'available'
    else if (this.error) phase = 'error'
    else if (this.release) phase = 'up-to-date'
    else if (this.checking) phase = 'checking'
    else phase = 'idle'

    return {
      currentVersion: this.currentVersion,
      ...(latest ? { latestVersion: latest } : {}),
      phase,
      checking: this.checking,
      updateAvailable: newer,
      ...(this.release ? { release: this.release } : {}),
      ...(this.checkedAt ? { checkedAt: this.checkedAt } : {}),
      autoCheck: this.autoCheck,
      autoCheckConfigurable: this.autoCheckConfigurable,
      installMode: this.installMode,
      ...(this.externalKind ? { externalKind: this.externalKind } : {}),
      ...(this.entryPath ? { entryPath: this.entryPath } : {}),
      autoUpdateSupported: this.installMode === 'installer' && !this.readOnly,
      ...(this.reason ? { reason: this.reason } : {}),
      installerHostIds: this.installMode === 'installer' ? [...this.installerHostIds] : [],
      ...(pending ? { pendingRestart: pending } : {}),
      ...(this.installing ? { installing: this.installing } : {}),
      ...(this.error ? { error: this.error } : {}),
      manualCommand: PLUGIN_MANUAL_UPDATE_COMMAND
    }
  }

  private emit() {
    if (this.disposed) return
    try { this.onChange?.(this.status()) } catch { /* SSE clients are best-effort */ }
  }

  private isoNow(): string {
    return new Date(this.now()).toISOString()
  }

  private cacheFresh(): boolean {
    if (!this.release || !this.checkedAt) return false
    const checked = Date.parse(this.checkedAt)
    if (!Number.isFinite(checked)) return false
    const age = this.now() - checked
    return age >= 0 && age < this.ttlMs
  }

  private persistCache() {
    if (!this.release) return
    writeJsonAtomic(this.cacheFile, {
      checkedAt: this.checkedAt,
      ...(this.cacheEtag ? { etag: this.cacheEtag } : {}),
      release: this.release
    })
  }

  startAutoCheck() {
    if (this.disposed || this.readOnly || !this.autoCheck) return
    // Fixture/dev runtimes use non-semver version labels; only real builds poll GitHub.
    if (!pluginVersionFromTag(this.currentVersion)) return
    if (this.autoTimer) clearTimeout(this.autoTimer)
    if (this.cacheFresh()) return
    this.autoTimer = setTimeout(() => {
      this.autoTimer = undefined
      void this.check({ manual: false })
    }, this.autoCheckDelayMs)
    this.autoTimer.unref?.()
  }

  check({ manual = true } = {}): Promise<PluginUpdateStatus> {
    if (this.disposed) return Promise.resolve(this.status())
    if (this.installing) return Promise.resolve(this.status())
    if (this.checkPromise) return this.checkPromise
    if (!manual && this.cacheFresh()) return Promise.resolve(this.status())
    this.checkPromise = this.runCheck(manual).finally(() => { this.checkPromise = undefined })
    return this.checkPromise
  }

  private async runCheck(manual: boolean): Promise<PluginUpdateStatus> {
    const timeoutMessage = '查询最新版本超时，请检查网络后重试。'
    const fail = (message: string) => {
      this.checking = false
      if (manual) this.error = { code: PLUGIN_UPDATE_ERRORS.checkFailed, message }
      this.emit()
      return this.status()
    }
    if (isTruthyEnv(this.env.MODCRAFTING_NO_NETWORK)) {
      return fail('当前处于离线模式（MODCRAFTING_NO_NETWORK），无法检查更新。')
    }
    let base: string
    try {
      base = pluginReleaseApiBase(this.env.MODCRAFTING_RELEASE_API) || PLUGIN_RELEASE_API
    } catch (error) {
      return fail(errorMessage(error))
    }
    this.checking = true
    if (manual) this.error = undefined
    this.emit()

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.checkTimeoutMs)
    timer.unref?.()
    try {
      const headers: Record<string, string> = {
        accept: 'application/vnd.github+json',
        'user-agent': `modcrafting/${this.currentVersion}`
      }
      if (this.cacheEtag) headers['if-none-match'] = this.cacheEtag
      const response = await this.fetchImpl(`${base}/repos/${PLUGIN_RELEASE_REPOSITORY}/releases/latest`, {
        method: 'GET',
        headers,
        redirect: 'follow',
        signal: controller.signal
      })
      if (response.status === 304 && this.release) {
        this.checkedAt = this.isoNow()
        this.cacheEtag = (typeof response.headers?.get === 'function' ? response.headers.get('etag') : null) ?? this.cacheEtag
        this.persistCache()
      } else if (!response.ok) {
        const hint = response.status === 403 || response.status === 429 ? '（GitHub API 可能已限流，请稍后再试）' : ''
        return fail(`检查更新失败：HTTP ${response.status}${hint}`)
      } else {
        const payload = await response.json()
        const release = parsePluginReleasePayload(payload)
        this.release = release
        this.checkedAt = this.isoNow()
        this.cacheEtag = (typeof response.headers?.get === 'function' ? response.headers.get('etag') : null) ?? undefined
        this.persistCache()
      }
      this.error = undefined
      this.checking = false
      this.emit()
      return this.status()
    } catch (error) {
      const aborted = (error as { name?: string })?.name === 'AbortError'
      return fail(aborted ? timeoutMessage : `检查更新失败：${errorMessage(error)}。请检查网络或代理，稍后重试。`)
    } finally {
      clearTimeout(timer)
    }
  }

  async setAutoCheck(enabled: boolean): Promise<PluginUpdateStatus> {
    if (this.readOnly || !this.autoCheckConfigurable) return this.status()
    this.autoCheck = enabled
    writeJsonAtomic(this.prefsFile, { autoCheck: enabled })
    if (!enabled && this.autoTimer) {
      clearTimeout(this.autoTimer)
      this.autoTimer = undefined
    }
    this.emit()
    if (enabled) this.startAutoCheck()
    return this.status()
  }

  async install(version: string, confirm: boolean): Promise<PluginUpdateStatus> {
    if (confirm !== true) {
      throw new CoreError(PLUGIN_UPDATE_ERRORS.confirmRequired, '更新前需要明确确认；未写入任何文件。')
    }
    if (this.installMode !== 'installer' || this.readOnly) {
      throw new CoreError(PLUGIN_UPDATE_ERRORS.notSupported, this.reason ?? '当前安装不支持在工作台内更新。')
    }
    if (this.installing) {
      throw new CoreError(PLUGIN_UPDATE_ERRORS.inProgress, '已有更新正在进行，请等待完成。')
    }
    const latest = this.release?.version
    if (!latest || version !== latest) {
      throw new CoreError(PLUGIN_UPDATE_ERRORS.targetMismatch, '目标版本不是刚刚检查到的最新版本，请重新检查更新后再试。')
    }
    if (!isNewerPluginVersion(this.currentVersion, latest)) {
      const pending = this.currentPending(latest)
      if (pending) return this.status()
      throw new CoreError(PLUGIN_UPDATE_ERRORS.notAvailable, `当前已是 v${this.currentVersion}，没有可安装的更新。`)
    }
    if (this.currentPending(latest)) return this.status()
    if (!existsSync(this.cliEntry)) {
      throw new CoreError(PLUGIN_UPDATE_ERRORS.notSupported, '安装包缺少随包安装器，无法自动更新。')
    }
    this.acquireLock()
    this.installing = { targetVersion: version, startedAt: this.isoNow() }
    this.error = undefined
    this.emit()
    void this.runInstaller(version)
    return this.status()
  }

  private acquireLock() {
    try {
      mkdirSync(this.installerHome, { recursive: true })
    } catch (error) {
      throw new CoreError(PLUGIN_UPDATE_ERRORS.failed, `无法创建安装器目录：${errorMessage(error)}`)
    }
    const ownerAlive = (pid: unknown): boolean => {
      if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false
      try { process.kill(pid, 0); return true } catch (err) { return (err as NodeJS.ErrnoException).code === 'EPERM' }
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const fd = openSync(this.lockFile, 'wx')
        try {
          writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: this.isoNow() }))
        } finally {
          closeSync(fd)
        }
        this.lockHeld = true
        return
      } catch (error) {
        if ((error as { code?: string })?.code !== 'EEXIST') {
          throw new CoreError(PLUGIN_UPDATE_ERRORS.failed, `无法创建更新锁：${errorMessage(error)}`)
        }
        let stale = false
        try {
          const st = statSync(this.lockFile)
          const age = this.now() - st.mtimeMs
          const record = readJson(this.lockFile) as { pid?: unknown } | undefined
          if (age > LOCK_STALE_MS) stale = true
          else if (age > 60_000 && record && typeof record.pid === 'number' && !ownerAlive(record.pid)) stale = true
        } catch {
          stale = true
        }
        if (!stale) {
          throw new CoreError(PLUGIN_UPDATE_ERRORS.inProgress, '另一个宿主进程正在更新插件，请稍后再试。')
        }
        try { unlinkSync(this.lockFile) } catch { /* raced with the other holder */ }
      }
    }
    throw new CoreError(PLUGIN_UPDATE_ERRORS.inProgress, '另一个宿主进程正在更新插件，请稍后再试。')
  }

  private releaseLock() {
    if (!this.lockHeld) return
    this.lockHeld = false
    try { rmSync(this.lockFile, { force: true }) } catch { /* best effort */ }
  }

  private async runInstaller(targetVersion: string) {
    let failure: string | undefined
    let success: Record<string, unknown> | undefined
    let overflowed = false
    try {
      const childEnv: NodeJS.ProcessEnv = { ...this.env, NO_COLOR: '1', MODCRAFTING_HOME: this.installerHome }
      delete childEnv.FORCE_COLOR
      delete childEnv.CLICOLOR_FORCE
      const args = [this.cliEntry, 'update', '--bundle-version', targetVersion, '--json']
      const result = await new Promise<{ code: number | null; signal: string | null; stdout: string; stderr: string; timedOut: boolean; spawnError?: Error }>((resolve) => {
        let stdout = ''
        let stderr = ''
        let settled = false
        let timedOut = false
        const child = spawn(this.nodeExecutable, args, {
          cwd: this.bundleRoot,
          env: childEnv,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          shell: false
        })
        this.activeChild = child
        const finish = (value: { code: number | null; signal: string | null; timedOut: boolean; spawnError?: Error }) => {
          if (settled) return
          settled = true
          if (this.activeChild === child) this.activeChild = undefined
          clearTimeout(timer)
          resolve({ ...value, stdout, stderr })
        }
        const timer = setTimeout(() => {
          timedOut = true
          try { child.kill() } catch { /* already gone */ }
        }, this.installTimeoutMs)
        timer.unref?.()
        const append = (current: string, chunk: Buffer | string) => {
          const next = current + chunk.toString()
          if (next.length > OUTPUT_LIMIT) {
            overflowed = true
            if (!timedOut) {
              try { child.kill() } catch { /* already gone */ }
            }
            return next.slice(0, OUTPUT_LIMIT)
          }
          return next
        }
        child.stdout?.on('data', (chunk: Buffer | string) => { stdout = append(stdout, chunk) })
        child.stderr?.on('data', (chunk: Buffer | string) => { stderr = append(stderr, chunk) })
        child.on('error', (error) => finish({ code: null, signal: null, timedOut, spawnError: error }))
        child.on('close', (code, signal) => finish({ code, signal, timedOut }))
      })
      if (this.disposed) {
        this.installing = undefined
        this.releaseLock()
        return
      }
      if (result.spawnError) {
        failure = `无法启动安装器：${result.spawnError.message}`
      } else if (result.timedOut) {
        failure = '更新超时，安装器已中止；已安装的旧版本仍然可用。'
      } else if (overflowed) {
        failure = '安装器输出过长，已中止更新。'
      } else if (result.code !== 0) {
        const parsed = parseCliJson(result.stderr) ?? parseCliJson(result.stdout)
        const message = typeof parsed?.message === 'string' ? parsed.message : ''
        failure = message || clip(result.stderr.trim() || result.stdout.trim() || `安装器退出码 ${result.code ?? '未知'}`)
      } else {
        const parsed = parseCliJson(result.stdout)
        if (parsed?.ok === true) success = parsed
        else if (parsed) failure = typeof parsed.message === 'string' ? parsed.message : '安装器没有返回成功结果。'
        else failure = '安装器返回了无法解析的结果，更新未确认完成。'
      }
    } catch (error) {
      failure = `更新失败：${errorMessage(error)}`
    }

    this.installing = undefined
    if (this.disposed) {
      this.releaseLock()
      return
    }
    if (failure) {
      this.error = {
        code: PLUGIN_UPDATE_ERRORS.failed,
        message: `${clip(failure, 700)}${failure.includes('npx -y modcrafting') ? '' : ' 可运行 npx -y modcrafting@latest update 重试。'}`
      }
      this.releaseLock()
      this.emit()
      return
    }

    const record = success ?? {}
    const bundle = record.bundle && typeof record.bundle === 'object' ? record.bundle as Record<string, unknown> : {}
    const installedVersion = pluginVersionFromTag(bundle.version) ?? targetVersion
    const hosts = (Array.isArray(record.hosts) ? record.hosts : []).map((entry) => {
      const row = entry && typeof entry === 'object' ? entry as Record<string, unknown> : {}
      return {
        id: typeof row.host === 'string' ? row.host : typeof row.id === 'string' ? row.id : '',
        ...(typeof row.label === 'string' ? { label: row.label } : {}),
        ...(typeof row.restartHint === 'string' ? { restartHint: row.restartHint } : {}),
        version: installedVersion
      }
    }).filter((row) => row.id)
    const pending: PluginPendingRestart = {
      version: installedVersion,
      fromVersion: this.currentVersion,
      hosts,
      completedAt: this.isoNow()
    }
    this.pending = pending
    writeJsonAtomic(this.pendingFile, pending)
    this.error = undefined
    this.releaseLock()
    this.emit()
  }

  dispose() {
    this.disposed = true
    if (this.autoTimer) {
      clearTimeout(this.autoTimer)
      this.autoTimer = undefined
    }
    if (this.activeChild) {
      try { this.activeChild.kill() } catch { /* already exited */ }
      this.activeChild = undefined
    }
    this.releaseLock()
  }
}

export function createPluginUpdateService(options: PluginUpdateServiceOptions): PluginUpdateService {
  return new PluginUpdateService(options)
}
