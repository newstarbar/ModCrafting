import { existsSync, mkdirSync, readdirSync, writeFileSync, readFileSync, statSync, lstatSync, copyFileSync, openSync, closeSync, unlinkSync, renameSync, rmSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { DEFAULT_TEST_PROFILE, FABRIC_TARGET, GAME_TEST_WORLD, testProfileSchema, validateGameTestSpec, type GameAction, type GameTestSpec, type TestProfile } from './domain.ts'
import { matrix, parseTargetId, resolveTarget } from './version/targets.ts'
import { capabilitiesFor } from './version/capabilities.ts'
import type { LoaderId } from './version/schema.ts'
import { executeGameTest, SUPPORTED_GAME_ASSERTIONS } from './game-test.ts'
import { ensureHeadlessHarness, evaluateHeadlessBatchReport, evaluateHeadlessReport, HeadlessError, headlessIneligibility, headlessReportPath, writeHeadlessBatchPlan, writeHeadlessPlan } from './headless.ts'
import { JobManager, SystemToolchainProvider, bridgeRequest, createRuntimePaths, discoveryPath, inspectFabricProject, portIsListening, readBridgeDiscovery, prepareAssets, requiredJavaMajor, resolveKnowledgeIndex, writeGameTestReport, type BridgeDiscovery, type DownloadableAsset } from './node.ts'
import { adoptStudioStructure, assertBuildId, prepareStudioInbox, readStudioDiscovery, readStudioOutbox, resolveStudioApplySource, studioRequest, StudioError, validateStudioSize, type StudioDiscovery, type StudioOutbox, type StudioProjectSync, type StudioResult } from './building-studio.ts'
import type { FilmSummary, RuntimePaths, CoreEnvironmentStatus, CoreCapabilities, LocalAssetStatus, GameInstance, GameControlMode, GameControlState, GameRuntimeStatus, JobSnapshot, CoreFailure, BridgeResult, CoreRuntimeState, JavaCandidate, JavaStatus, RealtimeEvent, SessionEvent, SessionEventSource, SourceChange, SourceChangeStatus, SourceJourneyState, SourceLook, SourceSpotRef, UserFeedbackItem, UserFeedbackKind, WorkspaceMemberState, TaskSession } from './contracts.ts'
import { parseBuildDiagnostics } from './api-intel/diagnostics-parser.ts'
import { detectProjectMapping } from './project-index.ts'
import { collectCompiledClasses, hotswapViaJdwp, pickLoopbackPort, writeJdwpInitScript } from './hotswap.ts'
import { SessionRegistry } from './sessions.ts'
import { PACK_MANIFEST_FILE } from './pack-model.ts'
import { sourceStatus } from './source/read.ts'
import { readFilmBuildReplay, listFilmBuildIds, resolveFilmNativeModel } from './film-build-data.ts'
import { buildShowcaseSteps, estimateShowcaseMs, type ShowcaseBuildInput, type ShowcaseStep } from './game-demo.ts'
import { proceduralBlockTexture } from './block-materials.ts'
import { encodePng } from './voxel-png.ts'
import {
  addFilmSkipped, appendFilmScene, appendFilmTextureItem, buildBuildSceneArtifact, buildCodeSceneData, buildNativeModelSceneData,
  buildReportSceneData, buildSourceSceneData, buildTestSceneData, buildTextureSceneData, buildVoxelSceneData,
  finalizeFilmDocument, filmSummary, filmSummaryOf, nativeTextureHistory, readFilmDocument, readGameCaptureSceneData,
  resolveFilmScenes, type FilmScene, type FilmSceneInput, type FilmTextureItem
} from './process-film.ts'
import { loadWorkspace, memberAbsPath, pathKey, samePath } from './workspace.ts'
import { PRIMARY_MEMBER_ID, type Workspace, type WorkspaceKind } from './workspace-model.ts'

export class CoreError extends Error {
  readonly code: string
  constructor(code: string, message: string) { super(message); this.name = 'CoreError'; this.code = code }
}
const TERMINAL_JOB_STATUSES = new Set(['completed', 'failed', 'stopped', 'interrupted'])
/** Upper bound shared by the MCP wait helpers; hosts can always stop waiting earlier. */
const MAX_WAIT_MS = 120_000
/** Keep one batch call bounded; larger suites should be split by feature area. */
export const MAX_BATCH_TESTS = 20

/**
 * The batch job result is a compact table, not a copy of every acceptance
 * report. Full evidence stays in the combined report file.
 */
function compactBatchRow(result: Record<string, unknown>) {
  const verdict = result.verdict === 'PASS' || result.verdict === 'FAIL' ? result.verdict : 'INCONCLUSIVE'
  return {
    scenarioId: typeof result.scenarioId === 'string' ? result.scenarioId : null,
    verdict,
    code: typeof result.code === 'string' ? result.code : 'ENVIRONMENT_UNAVAILABLE',
    reason: typeof result.reason === 'string' ? result.reason.slice(0, 600) : ''
  }
}
function summarizeBatch(results: Array<Record<string, unknown>>, skipped: string[] = []) {
  const rows = results.map(compactBatchRow)
  const passed = rows.filter((row) => row.verdict === 'PASS').length
  const failed = rows.filter((row) => row.verdict === 'FAIL').length
  const inconclusive = rows.length - passed - failed
  const verdict = failed > 0 ? 'FAIL' : inconclusive > 0 || skipped.length > 0 ? 'INCONCLUSIVE' : 'PASS'
  const code = verdict === 'PASS' ? 'OK' : verdict === 'FAIL' ? 'ASSERTION_FAILED' : rows.find((row) => row.verdict === 'INCONCLUSIVE')?.code ?? 'ENVIRONMENT_UNAVAILABLE'
  return { verdict, code, count: results.length + skipped.length, completed: results.length, passed, failed, inconclusive, skipped, results: rows }
}
export const CORE_CAPABILITIES: CoreCapabilities = {
  contractVersion: 1, supportedAssertions: SUPPORTED_GAME_ASSERTIONS,
  unsupportedAssertions: [],
  entityQuery: { radius: 32, limit: 64, tagFilters: true },
  toolchain: { source: 'system', automaticDownload: false, scaffoldIncludesWrapper: false }
}

function filesUnder(directory: string): string[] {
  if (!existsSync(directory) || !statSync(directory).isDirectory()) return []
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name)
    return entry.isDirectory() ? filesUnder(file) : entry.isFile() ? [file] : []
  })
}
export type SnapshotOptions = {
  radius?: number
  includeRecipes?: boolean
  includeTraces?: boolean
  traceLimit?: number
  includeBlocks?: boolean
  entityLimit?: number
  recipeLimit?: number
  full?: boolean
}
function stripItemFingerprints(value: unknown): void {
  if (Array.isArray(value)) { for (const item of value) stripItemFingerprints(item); return }
  if (!value || typeof value !== 'object') return
  const record = value as Record<string, unknown>
  delete record.componentFingerprint
  for (const item of Object.values(record)) stripItemFingerprints(item)
}
export function compactSnapshot(result: BridgeResult, options: SnapshotOptions): BridgeResult {
  if (!result.ok || options.full || !result.data || typeof result.data !== 'object') return result
  const data = { ...result.data }
  const omitted: Record<string, number> = {}
  const trim = (key: string, limit: number, fromEnd = false) => {
    const value = data[key]
    if (!Array.isArray(value)) return
    if (limit <= 0) { if (value.length) omitted[key] = value.length; data[key] = []; return }
    if (value.length <= limit) return
    omitted[key] = value.length - limit
    data[key] = fromEnd ? value.slice(value.length - limit) : value.slice(0, limit)
  }
  trim('entities', options.entityLimit ?? 16)
  trim('recipes', options.includeRecipes ? options.recipeLimit ?? 100 : 0)
  for (const key of ['hudTrace', 'renderTrace', 'combatTrace']) trim(key, options.includeTraces ? options.traceLimit ?? 20 : 0, true)
  if (!options.includeBlocks) { if (Array.isArray(data.blocks) && data.blocks.length) omitted.blocks = data.blocks.length; delete data.blocks }
  for (const key of ['player', 'serverPlayer', 'inventory', 'containerSlots', 'cursorStack', 'screen']) if (data[key]) stripItemFingerprints(data[key])
  data.compact = true
  data.omitted = omitted
  return { ...result, data }
}
function pidIsAlive(pid?: number): boolean {
  if (!Number.isInteger(pid) || !pid || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch (cause) { return (cause as NodeJS.ErrnoException).code === 'EPERM' }
}
const LEASE_STALE_GRACE_MS = 5_000
function tryRecoverStaleLeaseFile(lockFile: string): boolean {
  try {
    const raw = readFileSync(lockFile, 'utf8')
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as { pid?: number }
      if (pidIsAlive(parsed.pid)) return false
    } else if (Date.now() - statSync(lockFile).mtimeMs < LEASE_STALE_GRACE_MS) {
      return false
    }
    unlinkSync(lockFile)
    return true
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException)?.code === 'ENOENT') return true
    try {
      if (Date.now() - statSync(lockFile).mtimeMs >= LEASE_STALE_GRACE_MS) { unlinkSync(lockFile); return true }
    } catch { /* ignore */ }
    return false
  }
}
function acquireFileLease(file: string, metadata: Record<string, unknown>, busyCode: string, busyMessage: string): () => void {
  mkdirSync(path.dirname(file), { recursive: true })
  const token = randomUUID(), recovery = `${file}.recovery`
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = openSync(file, 'wx', 0o600)
      try { writeFileSync(fd, JSON.stringify({ ...metadata, token, pid: process.pid }), 'utf8') } finally { closeSync(fd) }
      return () => {
        try {
          const current = JSON.parse(readFileSync(file, 'utf8')) as { token?: string }
          if (current.token === token) unlinkSync(file)
        } catch { /* lock was already removed or recovered */ }
      }
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') throw cause
      let fd: number | undefined
      try { fd = openSync(recovery, 'wx', 0o600) }
      catch (recCause) {
        if ((recCause as NodeJS.ErrnoException).code === 'EEXIST' && tryRecoverStaleLeaseFile(recovery)) {
          try { fd = openSync(recovery, 'wx', 0o600) } catch { /* raced */ }
        }
        if (fd === undefined) throw new CoreError(busyCode, busyMessage)
      }
      let stale = false
      try {
        try { writeFileSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }), 'utf8') } catch { /* ignore */ }
        let owner: { pid?: number } | undefined
        let raw = ''
        try {
          raw = readFileSync(file, 'utf8')
          if (raw.trim()) owner = JSON.parse(raw) as { pid?: number }
        } catch { /* fail closed unless stale below */ }
        if (!owner) {
          let ageMs = 0
          try { ageMs = Date.now() - statSync(file).mtimeMs } catch { /* ignore */ }
          if (raw.trim() || ageMs < LEASE_STALE_GRACE_MS) throw new CoreError(busyCode, busyMessage)
        } else if (pidIsAlive(owner.pid)) {
          throw new CoreError(busyCode, busyMessage)
        }
        stale = true
        try { unlinkSync(file) } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
      } finally {
        closeSync(fd)
        try { unlinkSync(recovery) } catch { /* recovery lock cleanup */ }
      }
      if (!stale) throw new CoreError(busyCode, busyMessage)
    }
  }
  throw new CoreError(busyCode, busyMessage)
}
export type BundledObserver = { jarBase64: string; sha256: string; version: string; protocol: 2 }
export type BundledBuilder = { jarBase64: string; sha256: string; version: string; protocol: 1 }
export type ToolchainProvider = Pick<SystemToolchainProvider, 'status' | 'startGradle'> & {
  preflight?: (projectPath?: string) => JavaStatus
  scanJavas?: (requiredMajor?: number) => Promise<JavaCandidate[]>
  configureJava?: (javaHome: string, requiredMajor?: number) => Promise<{ configPath: string; javaHome: string; version?: string }>
  clearJava?: () => { configPath?: string; removed: boolean }
  readJavaConfig?: () => { path?: string; javaHome?: string; error?: string }
  storageReport?: (projectPath?: string) => ReturnType<SystemToolchainProvider['storageReport']>
  storageWrite?: (cacheRoot: string, projectPath?: string) => ReturnType<SystemToolchainProvider['storageWrite']>
  storageMigrate?: (targetRoot: string, projectPath?: string) => ReturnType<SystemToolchainProvider['storageMigrate']>
  storageClean?: (targetRoot?: string, projectPath?: string) => ReturnType<SystemToolchainProvider['storageClean']>
}
/** Companion artifact receipt produced by product:stage, also used by the standalone Bench. */
export function loadBundledObserver(directory: string): BundledObserver {
  const receipt = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8'))
  const observer = { ...receipt, jarBase64: readFileSync(path.join(directory, 'modcrafting-observer.jar')).toString('base64') } as BundledObserver
  observerBytes(observer)
  return observer
}
export function loadBundledBuilder(directory: string): BundledBuilder {
  const receipt = JSON.parse(readFileSync(path.join(directory, 'manifest.json'), 'utf8'))
  const builder = { ...receipt, jarBase64: readFileSync(path.join(directory, 'modcrafting-builder.jar')).toString('base64') } as BundledBuilder
  builderBytes(builder)
  return builder
}
function observerBytes(observer?: BundledObserver): Buffer {
  if (!observer) throw new CoreError('OBSERVER_UPDATE_REQUIRED', '插件缺少配套的游戏测试组件，请更新完整插件包；重新下载旧资源无法修复。')
  const bytes = Buffer.from(observer.jarBase64, 'base64')
  if (observer.protocol !== 2 || createHash('sha256').update(bytes).digest('hex') !== observer.sha256) throw new CoreError('OBSERVER_UPDATE_REQUIRED', '游戏测试组件校验失败，请重新安装完整插件包。')
  return bytes
}
function builderBytes(builder?: BundledBuilder): Buffer {
  if (!builder) throw new CoreError('BUILDER_UPDATE_REQUIRED', '插件缺少建筑工作室组件，请更新完整插件包。')
  const bytes = Buffer.from(builder.jarBase64, 'base64')
  if (builder.protocol !== 1 || createHash('sha256').update(bytes).digest('hex') !== builder.sha256) throw new CoreError('BUILDER_UPDATE_REQUIRED', '建筑工作室组件校验失败，请重新安装完整插件包。')
  return bytes
}
export function localAssetStatus(paths: RuntimePaths, observer?: BundledObserver, minecraft?: string): LocalAssetStatus[] {
  const knowledge = resolveKnowledgeIndex(paths.knowledgeRoot, minecraft)
  const docs = path.join(paths.knowledgeRoot, 'agent-knowledge', 'fabric')
  const checks = [
    { name: 'minecraft-data', path: knowledge?.file ?? path.join(paths.knowledgeRoot, 'minecraft-data', minecraft ?? FABRIC_TARGET.minecraft, 'index.json'), kind: 'object' },
    { name: 'mc-wiki-zh', path: path.join(paths.knowledgeRoot, 'mc-wiki-zh'), kind: 'directory' },
    { name: 'mc-wiki-zh-index', path: path.join(paths.knowledgeRoot, 'mc-wiki-zh-index', 'chunks.json'), kind: 'array' },
    { name: 'fabric-docs', path: existsSync(docs) ? docs : path.join(paths.assetsRoot, 'agent-knowledge', 'fabric'), kind: 'markdown' },
    { name: 'base-mods', path: path.join(paths.assetsRoot, 'base-mods'), kind: 'observer' }
  ]
  return checks.map((check) => {
    const withRemediation = (row: LocalAssetStatus): LocalAssetStatus => {
      if (row.status === 'present') return row
      const assetName = check.name === 'fabric-docs' ? 'agent-knowledge' : check.name
      return {
        ...row,
        remediation: check.name === 'base-mods'
          ? '游戏测试组件随完整插件包提供；请重新安装当前版本的完整插件，不能通过资源下载修复。'
          : `调用 modcrafting_prepare_assets({ names: ["${assetName}"] }) 下载或修复这项知识资源。`
      }
    }
    if (check.kind === 'observer') {
      try { observerBytes(observer); return { name: check.name, path: `bundled:observer/${observer!.version}`, status: 'present' as const } }
      catch (cause) { return withRemediation({ name: check.name, path: check.path, status: existsSync(check.path) ? 'invalid' as const : 'missing' as const, error: String(cause) }) }
    }
    if (!existsSync(check.path)) return withRemediation({ name: check.name, path: check.path, status: 'missing' })
    try {
      if (check.kind === 'object' || check.kind === 'array') {
        const value = JSON.parse(readFileSync(check.path, 'utf8'))
        if (check.kind === 'array' ? !Array.isArray(value) : !value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid JSON shape')
      } else {
        const files = filesUnder(check.path).filter((file) => statSync(file).size > 0)
        if (!files.some((file) => check.kind === 'observer' ? /modcrafting-observer.*\.jar$/i.test(path.basename(file)) : check.kind === 'markdown' ? file.endsWith('.md') : true)) throw Error('Required resource files are missing')
      }
      return { name: check.name, path: check.path, status: 'present' }
    } catch { return withRemediation({ name: check.name, path: check.path, status: 'invalid', error: 'Local resource layout is invalid; prepare assets explicitly' }) }
  })
}

export function resolveProjectPath(value: string): string {
  const root = path.resolve(value)
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new CoreError('PROJECT_UNAVAILABLE', 'projectPath does not exist or is not a directory')
  return root
}

/** True when `candidate` is `root` or a descendant of it, using the same path identity as the workspace layer. */
function isInside(root: string, candidate: string): boolean {
  const base = pathKey(root)
  const value = pathKey(candidate)
  return value === base || value.startsWith(base.endsWith('/') ? base : `${base}/`)
}

/**
 * The workspace kind a directory advertises.
 *
 * An explicit `.modcrafting/workspace.json` wins, then a valid single-mod
 * project, then a `pack.json` by name. The pack manifest is not parsed here on
 * purpose: a malformed pack should still open the Pack panel, where its error is
 * visible and actionable, instead of hiding every modpack panel.
 */
function detectWorkspaceKind(root: string): WorkspaceKind | undefined {
  try { return loadWorkspace(root).kind } catch { /* not an initialised workspace or project */ }
  if (existsSync(path.join(root, PACK_MANIFEST_FILE))) return 'modpack'
  return undefined
}

/** Knowledge assets follow the workspace (.modcrafting inside it) when a project is known; the backend data root otherwise. */
export function projectRuntimePaths(paths: RuntimePaths, projectPath?: string): RuntimePaths {
  if (!projectPath) return paths
  return createRuntimePaths(path.join(path.resolve(projectPath), '.modcrafting'))
}
const waitForChild = (child: ChildProcess) => new Promise<number>((resolve, reject) => { child.once('error', reject); child.once('close', (value) => resolve(value ?? -1)) })

/** One owner of build/game/test jobs, reusable by MCP, Bench and optional views. */
export class FabricRuntime {
  private jobs = new JobManager()
  private instances = new Map<string, GameInstance>()
  private sequence = 0
  private compatibilitySessionId?: string
  private preparations = new Map<string, ReturnType<typeof prepareAssets>>()
  private preparationState = new Map<string, { phase: string; blockedReason?: string; screen?: Record<string, unknown> }>()
  // The authoritative control mode lives in the Observer input guard; these
  // mirror the last read for fast failures and for status when the bridge dies.
  private controlStates = new Map<string, { mode: GameControlMode; since?: number; lastAction?: { label: string; at: number } }>()
  private pausedTests = new Map<string, { jobId: string; pauses: number; since: number }>()
  private manualTakeoverLimitMs: number
  // Collaboration feed: in-memory and capped. It describes what happened during
  // this backend's lifetime; files and session metadata remain the durable truth.
  private sessionEvents = new Map<string, SessionEvent[]>()
  private listeners = new Set<(event: RealtimeEvent) => void>()
  private buildQueues = new Map<string, Promise<void>>()
  private sourcePrepareJobs = new Map<string, string>()
  // Headless GameTest runs share fixed plan/report files per project, so only
  // one may run there at a time.
  private headlessProjects = new Set<string>()
  private toolchainProvider: ToolchainProvider
  private sessions: SessionRegistry
  private observer?: BundledObserver
  private builder?: BundledBuilder
  private closed = false
  private scaffoldIncludesWrapper: boolean
  readonly paths: RuntimePaths
  readonly version: string
  get backendId(): string { return this.sessions.backendId }
  constructor(options: { paths: RuntimePaths; version: string; observer?: BundledObserver; builder?: BundledBuilder; scaffoldIncludesWrapper?: boolean; toolchain?: ToolchainProvider; manualTakeoverLimitMs?: number }) {
    this.paths = options.paths; this.version = options.version; this.observer = options.observer; this.builder = options.builder; this.scaffoldIncludesWrapper = Boolean(options.scaffoldIncludesWrapper); this.toolchainProvider = options.toolchain ?? new SystemToolchainProvider(options.paths.dataRoot)
    this.sessions = new SessionRegistry(options.paths.dataRoot)
    this.manualTakeoverLimitMs = options.manualTakeoverLimitMs ?? 15 * 60_000
  }
  subscribe(listener: (event: RealtimeEvent) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  private emit(event: RealtimeEvent): void {
    for (const listener of this.listeners) {
      try { listener(event) } catch { /* listener failure must never break runtime state */ }
    }
  }
  studioInfo() {
    return this.builder ? { bundled: true, version: this.builder.version, protocol: this.builder.protocol } : { bundled: false }
  }
  /**
   * Bind a project path without losing a modpack workspace.
   *
   * A pack owns member projects: building or profiling `<pack>/bridge` must keep
   * the session on the pack (otherwise every modpack panel disappears) and make
   * the matching member the active authoring target. A path outside the bound
   * pack still goes through the normal one-workspace conflict.
   */
  private bindProjectPath(sessionId: string, root: string): void {
    const current = this.sessions.assertOwned(sessionId)
    const boundKind = current.workspacePath ? (current.workspaceKind === 'modpack' ? 'modpack' : detectWorkspaceKind(current.workspacePath)) : undefined
    if (boundKind === 'modpack' && current.workspacePath && isInside(current.workspacePath, root)) {
      let workspace: Workspace | undefined
      try { workspace = loadWorkspace(current.workspacePath) } catch { workspace = undefined }
      let memberId: string | undefined
      let memberIds: readonly string[] | undefined
      if (workspace) {
        const loaded = workspace
        const member = loaded.members.find((entry) => samePath(memberAbsPath(loaded, entry), root))
        memberId = member?.memberId
        if (member) memberIds = loaded.members.map((entry) => entry.memberId)
      }
      this.sessions.bindWorkspace(sessionId, {
        workspacePath: current.workspacePath,
        kind: 'modpack',
        primaryPath: root,
        ...(memberIds ? { memberIds } : {})
      })
      if (memberId && current.activeMemberId !== memberId) this.sessions.update(sessionId, { activeMemberId: memberId })
      return
    }
    if (detectWorkspaceKind(root) === 'modpack') {
      this.sessions.bindWorkspace(sessionId, { workspacePath: root, kind: 'modpack' })
      return
    }
    this.sessions.bindProject(sessionId, root)
  }
  createSession(input: { name?: string; projectPath?: string; workspacePath?: string; workspaceKind?: WorkspaceKind; activeMemberId?: string } = {}) {
    const projectPath = input.projectPath ? resolveProjectPath(input.projectPath) : undefined
    const workspacePath = input.workspacePath ? resolveProjectPath(input.workspacePath) : undefined
    const root = workspacePath ?? projectPath
    const workspaceKind = input.workspaceKind ?? (root ? detectWorkspaceKind(root) : undefined)
    const session = this.sessions.create({
      ...input,
      projectPath,
      workspacePath,
      ...(workspaceKind ? { workspaceKind } : {})
    })
    this.emit({ type: 'session_updated', sessionId: session.sessionId, session })
    this.flushPromptInbox(session.sessionId)
    return session
  }
  readSession(sessionId: string) { return this.sessions.read(sessionId) }
  assertSessionOwned(sessionId: string) { return this.sessions.assertOwned(sessionId) }
  resumeSession(sessionId: string) {
    const session = this.sessions.resume(sessionId)
    for (const instance of session.instances) this.instances.set(instance.instanceId, instance)
    this.emit({ type: 'session_updated', sessionId: session.sessionId, session })
    this.flushPromptInbox(session.sessionId)
    return session
  }
  updateSession(sessionId: string, changes: { name?: string; projectPath?: string; workspacePath?: string; workspaceKind?: WorkspaceKind; activeMemberId?: string; phase?: string; currentModule?: string; recommendedModules?: string[] }) {
    const { projectPath, workspacePath, workspaceKind, activeMemberId, ...metadata } = changes
    const projectRoot = projectPath ? resolveProjectPath(projectPath) : undefined
    const workspaceRoot = workspacePath ? resolveProjectPath(workspacePath) : undefined
    const current = this.sessions.assertOwned(sessionId)

    // A pathless metadata update still re-checks the bound workspace: a folder
    // that became a pack after the session was created must flip to `modpack`
    // so the workbench's next state poll reveals the pack panels.
    const candidate = workspaceRoot ?? projectRoot ?? current.workspacePath
    let loaded: Workspace | undefined
    if (candidate) {
      try { loaded = loadWorkspace(candidate) } catch { loaded = undefined }
    }
    const detected = loaded?.kind ?? (candidate ? detectWorkspaceKind(candidate) : undefined)
    const kind = workspaceKind ?? detected
    const didBind = Boolean(workspaceRoot || projectRoot)
    const insideBoundPack = Boolean(projectRoot && current.workspaceKind === 'modpack' && current.workspacePath && isInside(current.workspacePath, projectRoot))

    if (workspaceRoot) {
      const memberIds = loaded?.members.map((member) => member.memberId)
      this.sessions.bindWorkspace(sessionId, {
        workspacePath: workspaceRoot,
        kind: kind ?? 'mod',
        ...(projectRoot ? { primaryPath: projectRoot } : {}),
        ...(memberIds ? { memberIds } : {})
      })
    } else if (projectRoot) {
      if (!insideBoundPack && workspaceKind === 'modpack') this.sessions.bindWorkspace(sessionId, { workspacePath: projectRoot, kind: 'modpack' })
      else if (!insideBoundPack && workspaceKind === 'mod') this.sessions.bindProject(sessionId, projectRoot)
      else this.bindProjectPath(sessionId, projectRoot)
    }

    // Validate `activeMemberId` against the workspace the session is actually
    // bound to now; loading the candidate project alone would validate against
    // the wrong member list when a pack member path was just opened.
    const bound = this.sessions.assertOwned(sessionId)
    let memberIds: readonly string[] | undefined
    if (bound.workspacePath) {
      try { memberIds = loadWorkspace(bound.workspacePath).members.map((member) => member.memberId) } catch {
        if (bound.workspaceKind === 'mod') memberIds = [PRIMARY_MEMBER_ID]
      }
    }

    // Selecting a member is a workspace operation, not a project rebind: the pack
    // stays the workspace and `projectPath` moves to the member the authoring
    // tools should act on. An unknown member is left for sessions.update to
    // reject with MEMBER_NOT_FOUND.
    let switchedMember = false
    if (activeMemberId && bound.workspacePath) {
      try {
        const workspace = loadWorkspace(bound.workspacePath)
        const member = workspace.members.find((entry) => entry.memberId === activeMemberId)
        if (member) {
          this.sessions.bindWorkspace(sessionId, {
            workspacePath: bound.workspacePath,
            kind: bound.workspaceKind ?? workspace.kind,
            primaryPath: memberAbsPath(workspace, member),
            memberIds,
            activeMemberId
          })
          switchedMember = true
        }
      } catch { /* reported by sessions.update below */ }
    }

    const updated = this.sessions.update(sessionId, {
      ...metadata,
      ...(!switchedMember && activeMemberId ? { activeMemberId } : {}),
      ...(!didBind && !switchedMember && kind ? { workspaceKind: kind } : {})
    }, { memberIds })
    this.emit({ type: 'session_updated', sessionId, session: updated })
    this.flushPromptInbox(sessionId)
    return updated
  }

  /** Switch the member the authoring tools act on, keeping the pack workspace. */
  selectMember(sessionId: string, memberId: string): TaskSession {
    const session = this.sessions.assertOwned(sessionId)
    if (!session.workspacePath || session.workspaceKind !== 'modpack') {
      throw new CoreError('WORKSPACE_NOT_MODPACK', '当前任务会话不是整合包工作区，不能切换成员工程。')
    }
    let workspace: Workspace
    try { workspace = loadWorkspace(session.workspacePath) } catch (cause) {
      throw new CoreError('WORKSPACE_NOT_INITIALISED', `整合包缺少可读取的成员清单：${String(cause)}`)
    }
    const member = workspace.members.find((entry) => entry.memberId === memberId)
    if (!member) {
      throw new CoreError('MEMBER_NOT_FOUND', `整合包里没有成员「${memberId}」；现有成员：${workspace.members.map((entry) => entry.memberId).join(', ') || '（空）'}`)
    }
    const updated = this.sessions.bindWorkspace(sessionId, {
      workspacePath: session.workspacePath,
      kind: 'modpack',
      primaryPath: memberAbsPath(workspace, member),
      memberIds: workspace.members.map((entry) => entry.memberId),
      activeMemberId: memberId
    })
    this.emit({ type: 'session_updated', sessionId, session: updated })
    return updated
  }

  /** Members of the session's pack, with absolute paths; empty for a single mod. */
  workspaceMembers(sessionId: string): WorkspaceMemberState[] {
    const session = this.sessions.read(sessionId)
    if (!session.workspacePath || session.workspaceKind !== 'modpack') return []
    try {
      const workspace = loadWorkspace(session.workspacePath)
      return workspace.members.map((member) => ({
        memberId: member.memberId,
        path: memberAbsPath(workspace, member),
        role: member.role,
        ...(member.modId ? { modId: member.modId } : {}),
        ...(member.targetId ? { targetId: member.targetId } : {})
      }))
    } catch { return [] }
  }
  endSession(sessionId: string) {
    const session = this.sessions.assertOwned(sessionId)
    for (const job of this.jobs.list(sessionId) as JobSnapshot[]) this.jobs.stop(job.id, sessionId)
    this.syncSession(sessionId)
    let film: FilmSummary | undefined
    try { film = finalizeFilmDocument(this.paths, sessionId) } catch { /* film finalization is best-effort */ }
    const ended = this.sessions.end(sessionId, film)
    this.emit({ type: 'session_updated', sessionId, session: ended })
    if (film) {
      try { this.emit({ type: 'film_updated', sessionId, summary: film }) } catch { /* ignore */ }
    }
    return ended
  }

  // ------------------------------------------------------------------ process film

  private filmSessionActive(sessionId: string) {
    try {
      const session = this.sessions.read(sessionId)
      return session.status === 'ended' ? undefined : session
    } catch { return undefined }
  }

  /** Append one scene to the session's process reel. Never throws into real operations. */
  recordFilmScene(sessionId: string, input: FilmSceneInput): FilmScene | undefined {
    try {
      const session = this.filmSessionActive(sessionId)
      if (!session) return undefined
      const phase = input.phase ?? (typeof session.phase === 'string' && session.phase.trim() ? session.phase.trim() : undefined)
      const result = appendFilmScene(this.paths, sessionId, { ...input, ...(phase ? { phase } : {}) })
      if (result.added) {
        try { this.emit({ type: 'film_updated', sessionId, summary: filmSummaryOf(result.document) }) } catch { /* ignore */ }
        return result.scene
      }
    } catch { /* film recording is best-effort */ }
    return undefined
  }

  /** Read the process reel; `resolve` embeds heavy artifacts for the browser player. */
  readFilm(sessionId: string, options: { resolve?: boolean } = {}) {
    this.sessions.read(sessionId)
    const document = readFilmDocument(this.paths, sessionId)
    const resolved = options.resolve === false ? document.scenes : resolveFilmScenes(this.paths, sessionId, document)
    // Legacy code-editor scenes and Agent-state interlude cards are dropped from the reel.
    return {
      document,
      summary: filmSummaryOf(document),
      scenes: resolved.filter((scene) => scene.kind !== 'code' && scene.kind !== 'note')
    }
  }

  filmSummary(sessionId: string): FilmSummary | undefined {
    return filmSummary(this.paths, sessionId)
  }

  /**
   * Record a real user prompt as its own reel scene. Every real prompt starts a
   * new round; duplicate delivery (host hook + Agent forwarding the same message
   * within 15 s) is ignored so the round count stays equal to real user turns.
   */
  recordUserPrompt(sessionId: string, rawPrompt: string, options: { source?: 'hook' | 'agent' | 'api'; at?: string } = {}): FilmScene | undefined {
    try {
      const session = this.filmSessionActive(sessionId)
      if (!session) return undefined
      const prompt = String(rawPrompt ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim().slice(0, 8000)
      if (!prompt) return undefined
      const signature = createHash('sha256').update(prompt).digest('hex')
      const document = readFilmDocument(this.paths, sessionId)
      const recent = [...document.scenes].reverse().find((scene) => scene.kind === 'prompt')
      if (recent && recent.signature === signature && Math.abs(Date.now() - Date.parse(recent.at)) < 15_000) return recent
      const round = document.scenes.filter((scene) => scene.kind === 'prompt').length + 1
      const subtitle = prompt.replace(/\s+/g, ' ').slice(0, 90)
      const durationMs = Math.min(2800, 2200 + Math.min(600, Math.ceil(prompt.length / 50) * 150))
      return this.recordFilmScene(sessionId, {
        kind: 'prompt',
        title: `用户 Prompt · 第 ${round} 轮`,
        subtitle,
        module: 'prompt',
        data: { prompt, round, source: options.source ?? 'hook' },
        signature,
        durationMs,
        ...(options.at ? { at: options.at } : {})
      })
    } catch { return undefined }
  }

  /**
   * Host hooks that fire before the MCP server is up drop prompts into
   * `<dataRoot>/prompt-inbox`; claim the ones matching this session's workspace.
   */
  flushPromptInbox(sessionId: string): number {
    try {
      const session = this.filmSessionActive(sessionId)
      const root = session?.projectPath || session?.workspacePath
      if (!session || !root) return 0
      const directory = path.join(this.paths.dataRoot, 'prompt-inbox')
      if (!existsSync(directory)) return 0
      let claimed = 0
      const files = readdirSync(directory).filter((name) => name.endsWith('.json')).sort()
      for (const name of files) {
        const file = path.join(directory, name)
        let item: { prompt?: unknown; cwd?: unknown; at?: unknown } | undefined
        try { item = JSON.parse(readFileSync(file, 'utf8')) } catch { continue }
        const prompt = typeof item?.prompt === 'string' ? item.prompt.trim() : ''
        if (!prompt) { try { unlinkSync(file) } catch { /* ignore */ } continue }
        const cwd = typeof item?.cwd === 'string' && item.cwd.trim() ? item.cwd.trim() : undefined
        const matches = !cwd || samePath(cwd, root) || isInside(cwd, root) || isInside(root, cwd)
        if (!matches) continue
        try { unlinkSync(file) } catch { /* another process claimed it */ }
        if (this.recordUserPrompt(sessionId, prompt, { source: 'hook', ...(typeof item?.at === 'string' ? { at: item.at } : {}) })) claimed += 1
      }
      return claimed
    } catch { return 0 }
  }

  /** Record code edits as source-atlas scenes (writing and reading both live on the atlas, never a code editor). */
  recordFilmFileChanges(sessionId: string, changedPaths: readonly string[]): void {
    try {
      const session = this.filmSessionActive(sessionId)
      if (!session?.projectPath) return
      const root = session.projectPath
      const files = changedPaths
        .map((value) => value.replaceAll('\\', '/').replace(/^\.\//, ''))
        .filter((value) => !value.startsWith('.modcrafting/') && /\.(java|kt)$/i.test(value))
        .slice(0, 4)
      for (const relative of files) {
        const data = buildCodeSceneData(root, relative)
        const first = data && Array.isArray(data.files) ? data.files[0] as Record<string, unknown> | undefined : undefined
        const revision = String(first?.revision ?? '')
        if (!revision) continue
        const fileName = relative.split('/').pop() ?? relative
        const target: SourceSpotRef = { kind: 'mod', path: relative, label: fileName }
        this.recordFilmScene(sessionId, {
          kind: 'source',
          title: `源码图谱 · 编写 ${fileName}`,
          subtitle: `${relative} · 正在写入工程`,
          module: 'atlas',
          data: { target, reason: '编写代码', writing: true },
          dedupeKey: `source-write:${relative}`,
          signature: revision,
          durationMs: 4600
        })
      }
    } catch { /* best-effort */ }
  }

  recordFilmTexture(sessionId: string, projectPath: string | undefined, input: { textureId: string; image?: string; revision?: string | null; texturePath?: string }): FilmScene | undefined {
    const session = this.filmSessionActive(sessionId)
    if (!session || typeof input.image !== 'string' || !input.image.startsWith('data:image/png')) return undefined
    const root = projectPath || session.projectPath
    const cleaned = input.texturePath
      ? input.texturePath.replaceAll('\\', '/').replace(/^.*textures\//, '').replace(/\.png$/i, '')
      : input.textureId.includes(':') ? input.textureId.split(':').slice(1).join(':') : input.textureId
    let history: string[] = []
    if (root && existsSync(root)) {
      try {
        const hist = nativeTextureHistory(this.paths, root, cleaned, input.image)
        history = hist.frames.filter((frame) => frame.source === 'backup').map((frame) => frame.image).slice(-6)
      } catch { /* history optional */ }
    }
    const data = buildTextureSceneData({ textureId: input.textureId, image: input.image, revision: input.revision ?? undefined, history })
    const item: FilmTextureItem = {
      textureId: input.textureId,
      image: input.image,
      revision: input.revision ?? null,
      width: Number(data.width) || 16,
      height: Number(data.height) || 16,
      history
    }
    try {
      const result = appendFilmTextureItem(this.paths, sessionId, item, { ...(typeof session.phase === 'string' && session.phase.trim() ? { phase: session.phase.trim() } : {}) })
      if (result.added && result.scene) {
        try { this.emit({ type: 'film_updated', sessionId, summary: filmSummaryOf(result.document) }) } catch { /* ignore */ }
        return result.scene
      }
    } catch { /* best-effort */ }
    return undefined
  }

  recordFilmNativeModel(sessionId: string, projectPath: string | undefined, modelId: string, revision?: string): FilmScene | undefined {
    const session = this.filmSessionActive(sessionId)
    const root = projectPath || session?.projectPath
    if (!session || !root) return undefined
    let resolved
    try { resolved = resolveFilmNativeModel(root, modelId) } catch { return undefined }
    const data = buildNativeModelSceneData(resolved)
    return this.recordFilmScene(sessionId, {
      kind: 'model',
      title: `制作模型 · ${resolved.id}`,
      subtitle: `${resolved.elements.length} 个几何体 · 快速搭建`,
      module: 'model',
      data,
      dedupeKey: `model:native:${resolved.id}`,
      signature: revision || resolved.revision,
      durationMs: Number(data.durationMs) || 1500
    })
  }

  recordFilmVoxel(sessionId: string, projectPath: string | undefined, id: string, voxel: unknown, revision?: string): FilmScene | undefined {
    const session = this.filmSessionActive(sessionId)
    if (!session || !voxel || typeof voxel !== 'object') return undefined
    let data: Record<string, unknown>
    try { data = buildVoxelSceneData(voxel as Parameters<typeof buildVoxelSceneData>[0], id) } catch { return undefined }
    return this.recordFilmScene(sessionId, {
      kind: 'model',
      title: `制作体素模型 · ${id}`,
      subtitle: `${String(data.totalVoxels)} 个体素 · 快速生成`,
      module: 'model',
      data,
      dedupeKey: `model:voxel:${id}`,
      signature: revision || createHash('sha256').update(JSON.stringify(voxel)).digest('hex'),
      durationMs: Number(data.durationMs) || 1500
    })
  }

  recordFilmBuild(sessionId: string, projectPath: string | undefined, buildId: string, revision?: string): FilmScene | undefined {
    const session = this.filmSessionActive(sessionId)
    const root = projectPath || session?.projectPath
    if (!session || !root) return undefined
    let replay: ReturnType<typeof readFilmBuildReplay>
    try { replay = readFilmBuildReplay(root, buildId) } catch { return undefined }
    let minecraftVersion: string | undefined
    try { minecraftVersion = inspectFabricProject(root).minecraftVersion } catch { /* default */ }
    const colors = replay.palette.map((state) => {
      const tile = proceduralBlockTexture(state.id)
      let r = 0, g = 0, b = 0, n = 0
      for (let i = 0; i < tile.data.length; i += 4) { if (tile.data[i + 3] < 32) continue; r += tile.data[i]; g += tile.data[i + 1]; b += tile.data[i + 2]; n += 1 }
      return (n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : [140, 140, 140]) as [number, number, number]
    })
    const textures: Record<number, string> = {}
    replay.palette.forEach((state, index) => {
      if (index >= 48 || state.id === 'minecraft:air') return
      try {
        const tile = proceduralBlockTexture(state.id)
        textures[index] = `data:image/png;base64,${Buffer.from(encodePng(tile.width, tile.height, tile.data)).toString('base64')}`
      } catch { /* colour fallback */ }
    })
    const built = buildBuildSceneArtifact({
      buildId, size: replay.size, blocks: replay.blocks, steps: replay.steps,
      palette: replay.palette.map((state) => ({ id: state.id, properties: state.properties })), colors, textures, note: replay.note
    })
    return this.recordFilmScene(sessionId, {
      kind: 'build',
      title: `搭建建筑 · ${buildId}`,
      subtitle: `${replay.size[0]}×${replay.size[1]}×${replay.size[2]} · ${built.blockCount} 块 · ${(built.durationMs / 1000).toFixed(1)} 秒搭建`,
      module: 'replay',
      data: { buildId, size: replay.size, blockCount: built.blockCount, paletteColors: colors, durationMs: built.durationMs },
      artifact: { name: 'build', value: built.artifact },
      dedupeKey: `build:${buildId}`,
      signature: revision || createHash('sha256').update(JSON.stringify({ size: replay.size, blocks: replay.blockCount, first: replay.blocks[0], last: replay.blocks.at(-1) })).digest('hex'),
      durationMs: built.durationMs
    })
  }

  recordFilmSource(sessionId: string, input: { target: SourceSpotRef; reason?: string; change?: { id: string; title: string; current: string; desired: string; status?: string; modFiles?: string[] }; writing?: boolean }): FilmScene | undefined {
    const session = this.filmSessionActive(sessionId)
    if (!session) return undefined
    const target = input.target
    const label = input.change?.title || target.label || target.className || target.path || target.stationId || '源码片段'
    const targetKey = [target.kind, target.className, target.path, target.member, target.journeyId, target.stationId].filter(Boolean).join(':')
    const writing = (input as { writing?: boolean }).writing === true
    return this.recordFilmScene(sessionId, {
      kind: 'source',
      title: writing ? `源码图谱 · 编写 ${label}` : input.change ? `源码图谱 · 改动 ${label}` : `源码图谱 · 阅读 ${label}`,
      subtitle: writing ? `${target.path ?? label} · 正在写入` : input.change ? `${input.change.current.slice(0, 32)} → ${input.change.desired.slice(0, 32)}` : (input.reason || target.path || target.className || '源码图谱'),
      module: 'atlas',
      data: buildSourceSceneData(input),
      ...(input.change?.status === 'verifying' || input.change?.status === 'done' ? { verification: true } : {}),
      dedupeKey: `source:${targetKey}${input.change ? `:${input.change.id}` : ''}`,
      signature: createHash('sha256').update(JSON.stringify({ target, reason: input.reason, status: input.change?.status, title: input.change?.title, writing })).digest('hex'),
      durationMs: 4600
    })
  }

  /** Record a game capture clip; startup/static frames are filtered before it enters the reel. */
  recordFilmGameCapture(sessionId: string, directory: string, options?: { maxDurationMs?: number; maxFrames?: number; title?: string; subtitle?: string; checks?: string[] }): FilmScene | undefined {
    const session = this.filmSessionActive(sessionId)
    if (!session || !directory) return undefined
    const allowed = session.instances.some((instance) => instance.gameDirectory && isInside(path.join(instance.gameDirectory, 'modcrafting-shots'), directory))
    if (!allowed) return undefined
    const data = readGameCaptureSceneData(directory, { maxDurationMs: options?.maxDurationMs ?? 12_000, maxFrames: options?.maxFrames ?? 240 })
    if (!data) return undefined
    const skipped = data.skipped as { static?: number; startup?: number; idleMs?: number } | undefined
    if (skipped && (skipped.static || skipped.startup || skipped.idleMs)) {
      addFilmSkipped(this.paths, sessionId, { staticFrames: skipped.static, startupFrames: skipped.startup, idleMs: skipped.idleMs })
    }
    const frames = Array.isArray(data.frames) ? data.frames as Array<{ path: string; atMs: number }> : []
    if (frames.length === 0) return undefined
    const capMs = options?.maxDurationMs ?? 12_000
    const durationMs = Math.max(1400, Math.min(capMs, Number(data.durationMs) || 2400))
    const modeLabel = data.captureMode === 'ticks' ? '按 tick' : data.captureMode === 'frames' ? '全帧实机' : '间隔实机'
    return this.recordFilmScene(sessionId, {
      kind: 'game',
      title: options?.title || `Minecraft 实机 · ${modeLabel}`,
      subtitle: options?.subtitle || String(data.note || '已过滤静止画面'),
      module: 'game',
      data: { ...data, durationMs, ...(options?.checks?.length ? { checks: [...options.checks] } : {}) },
      dedupeKey: `game:${directory}`,
      signature: createHash('sha256').update(JSON.stringify(frames.map((frame) => `${frame.path}@${frame.atMs}`))).digest('hex'),
      durationMs
    })
  }

  /** Record test + quick report-skim scenes from a written report file. */
  recordFilmTestReport(sessionId: string, reportPath: string | undefined, reportInput?: Record<string, unknown>, captureDirectory?: string): FilmScene | undefined {
    try {
      if (!reportPath) return undefined
      let report = reportInput
      if (!report) {
        if (!existsSync(reportPath)) return undefined
        report = JSON.parse(readFileSync(reportPath, 'utf8')) as Record<string, unknown>
      }
      if (!report || typeof report.verdict !== 'string') return undefined
      const testData = buildTestSceneData(report, reportPath)
      // Real game frames captured while the live test ran ride along with the test scene.
      let sceneDuration = 2300
      if (captureDirectory) {
        const capture = readGameCaptureSceneData(captureDirectory, { maxDurationMs: 8500, maxFrames: 160 })
        if (capture) {
          const skipped = capture.skipped as { static?: number; startup?: number; idleMs?: number } | undefined
          if (skipped && (skipped.static || skipped.startup || skipped.idleMs)) {
            addFilmSkipped(this.paths, sessionId, { staticFrames: skipped.static, startupFrames: skipped.startup, idleMs: skipped.idleMs })
          }
          const frames = Array.isArray(capture.frames) ? capture.frames : []
          if (frames.length > 0) {
            testData.frames = frames
            testData.durationMs = Math.max(1400, Math.min(8000, Number(capture.durationMs) || 2400))
            testData.note = capture.note
            testData.skipped = capture.skipped
            testData.captureMode = capture.captureMode
            if (typeof capture.view === 'string') testData.view = capture.view
            sceneDuration = Math.max(1500, Math.min(8000, Number(testData.durationMs)))
          }
        }
      }
      const signature = createHash('sha256').update(JSON.stringify({
        verdict: report.verdict, results: report.results ?? null, evidence: report.evidence ?? null, reason: report.reason ?? null,
        frames: Array.isArray(testData.frames) ? (testData.frames as Array<{ path?: string }>).map((frame) => frame.path) : null
      })).digest('hex')
      const scenario = typeof testData.scenarioId === 'string' ? testData.scenarioId : testData.batch ? `批量 ${Array.isArray(testData.results) ? testData.results.length : 0} 项` : '测试'
      return this.recordFilmScene(sessionId, {
        kind: 'test',
        title: `运行游戏测试 · ${scenario}`,
        subtitle: `${String(testData.verdict)}${testData.mode === 'headless' ? ' · 无头' : ' · 实机'}`,
        module: 'tests',
        data: testData,
        dedupeKey: `test:${reportPath}`,
        signature,
        durationMs: sceneDuration
      })
    } catch { /* best-effort */ }
    return undefined
  }

  /** Record the report-skim scene only when the Agent (or browser) actually reads the report. */
  recordFilmReportFromPath(sessionId: string, reportPath: string | undefined): FilmScene | undefined {
    try {
      if (!reportPath || !existsSync(reportPath)) return undefined
      const report = JSON.parse(readFileSync(reportPath, 'utf8')) as Record<string, unknown>
      return this.recordFilmReportOnly(sessionId, reportPath, report)
    } catch { return undefined }
  }

  /** Report-skim scene: the AI reading the report, deliberately not replaying game frames. */
  recordFilmReportOnly(sessionId: string, reportPath: string | undefined, report: Record<string, unknown>): FilmScene | undefined {
    if (!report || typeof report.verdict !== 'string') return undefined
    if (!Array.isArray(report.evidence) && !Array.isArray(report.results) && typeof report.scenarioId !== 'string') return undefined
    const signature = createHash('sha256').update(JSON.stringify({ verdict: report.verdict, results: report.results ?? null, evidence: report.evidence ?? null })).digest('hex')
    return this.recordFilmScene(sessionId, {
      kind: 'report',
      title: '查看测试报告 · 速览',
      subtitle: `${String(report.verdict)} · 不再重放实机画面`,
      module: 'reports',
      data: buildReportSceneData(report, reportPath),
      dedupeKey: `report:${reportPath ?? 'inline'}`,
      signature,
      durationMs: 1500
    })
  }

  /** Agent tool-call half of the process reel (texture/model/build saves). */
  recordFilmToolCall(sessionId: string, name: string, action: string | undefined, request: Record<string, unknown>, structured: Record<string, unknown> | undefined): void {
    try {
      const session = this.filmSessionActive(sessionId)
      if (!session || !structured) return
      const projectPath = typeof request.projectPath === 'string' ? request.projectPath : session.projectPath
      if ((name === 'mc_test' || name === 'minecraft_test_start' || name === 'minecraft_test_status' || name === 'minecraft_test_batch')) {
        const settled = action === 'status'
          ? (structured.result && typeof structured.result === 'object' ? structured.result as Record<string, unknown> : undefined)
          : structured
        if (typeof settled?.reportPath === 'string') this.recordFilmReportFromPath(sessionId, settled.reportPath)
        return
      }
      if ((name === 'mod_texture' || name === 'fabric_texture_workspace') && action === 'save') {
        if (typeof structured.textureId === 'string' && typeof structured.image === 'string') {
          this.recordFilmTexture(sessionId, projectPath, {
            textureId: structured.textureId,
            image: structured.image,
            revision: typeof structured.revision === 'string' ? structured.revision : null,
            texturePath: typeof request.texturePath === 'string' ? request.texturePath : typeof request.textureId === 'string' ? request.textureId : undefined
          })
        }
        return
      }
      if (name === 'mod_model' && action === 'save_model') {
        const modelId = typeof structured.id === 'string' ? structured.id : typeof request.modelId === 'string' ? request.modelId : undefined
        if (modelId) this.recordFilmNativeModel(sessionId, projectPath, modelId, typeof structured.revision === 'string' ? structured.revision : undefined)
        return
      }
      if (name === 'fabric_voxel_workspace' && action === 'save') {
        const document = structured.document as { id?: string; revision?: string; value?: { voxel?: unknown } } | undefined
        if (document?.value?.voxel && typeof document.id === 'string') this.recordFilmVoxel(sessionId, projectPath, document.id, document.value.voxel, document.revision)
        return
      }
      if ((name === 'mc_build_workspace' || name === 'fabric_build_workspace') && action === 'save') {
        if (typeof structured.buildId === 'string') this.recordFilmBuild(sessionId, projectPath, structured.buildId, typeof structured.revision === 'string' ? structured.revision : undefined)
      }
    } catch { /* film recording must never fail a tool call */ }
  }
  getTestProfile(sessionId: string, projectPath?: string): TestProfile {
    const session = this.session(sessionId)
    if (projectPath) this.bindProjectPath(sessionId, resolveProjectPath(projectPath))
    if (session.profile) return testProfileSchema.parse(session.profile)
    const root = projectPath ? resolveProjectPath(projectPath) : session.projectPath
    if (root) {
      const file = path.join(root, '.modcrafting', 'test-profile.json')
      if (existsSync(file)) {
        try { return testProfileSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) }
        catch (cause) { throw new CoreError('TEST_PROFILE_INVALID', `工程默认测试配置无法读取：${String(cause)}`) }
      }
    }
    return structuredClone(DEFAULT_TEST_PROFILE)
  }
  setTestProfile(sessionId: string, raw: unknown, options: { projectPath?: string; saveAsProjectDefault?: boolean } = {}) {
    const session = this.session(sessionId)
    if (options.projectPath) this.bindProjectPath(sessionId, resolveProjectPath(options.projectPath))
    const profile = testProfileSchema.parse(raw)
    const root = options.projectPath ? resolveProjectPath(options.projectPath) : session.projectPath
    if (options.saveAsProjectDefault && !root) throw new CoreError('PROJECT_REQUIRED', '先在会话中打开工程，才能保存为此工程默认配置。')
    if (options.saveAsProjectDefault) {
      const directory = path.join(root, '.modcrafting')
      mkdirSync(directory, { recursive: true })
      writeFileSync(path.join(directory, 'test-profile.json'), JSON.stringify(profile, null, 2), 'utf8')
    }
    this.sessions.update(sessionId, { profile: profile as unknown as Record<string, unknown> })
    return { ok: true, sessionId, profile, savedAsProjectDefault: Boolean(options.saveAsProjectDefault) }
  }
  async environmentStatus(projectPath?: string): Promise<CoreEnvironmentStatus> {
    const scoped = projectRuntimePaths(this.paths, projectPath)
    const status = await this.toolchainProvider.status(projectPath)
    const assets = localAssetStatus(scoped, this.observer, projectPath ? inspectFabricProject(projectPath).minecraftVersion : undefined)
    const missingAssets = assets.filter((asset) => asset.status !== 'present' && asset.name !== 'base-mods')
    return {
      ...status,
      remediation: [...status.remediation, ...missingAssets.map((asset) => asset.remediation).filter((value): value is string => Boolean(value))],
      contractVersion: 1, paths: scoped, assets,
      targets: matrix().map((entry) => ({ id: entry.id, loader: entry.loader, minecraft: entry.minecraft, status: entry.status, javaTarget: entry.javaTarget, runtimeObserver: entry.runtimeObserver, ...(entry.reason ? { reason: entry.reason } : {}) })),
      capabilities: { ...CORE_CAPABILITIES, toolchain: { ...CORE_CAPABILITIES.toolchain, scaffoldIncludesWrapper: this.scaffoldIncludesWrapper } }
    }
  }
  async toolchain(request: { action: 'read' | 'scan' | 'write' | 'clear' | 'storage' | 'storage-write' | 'migrate' | 'clean'; javaHome?: string; cacheRoot?: string; confirm?: boolean; projectPath?: string }) {
    const provider = this.toolchainProvider
    const projectPath = request.projectPath ? resolveProjectPath(request.projectPath) : undefined
    const required = projectPath ? requiredJavaMajor(inspectFabricProject(projectPath)) : undefined
    if (request.action === 'storage') {
      if (!provider.storageReport) throw new CoreError('ENVIRONMENT_UNAVAILABLE', '当前测试后端不支持缓存报告。')
      return { ok: true, action: 'storage', ...await provider.storageReport(projectPath) }
    }
    if (request.action === 'storage-write') {
      if (!request.cacheRoot) throw new CoreError('INVALID_ARGUMENT', '写入缓存配置时需要 cacheRoot 绝对路径。')
      if (!provider.storageWrite) throw new CoreError('ENVIRONMENT_UNAVAILABLE', '当前测试后端不支持缓存配置。')
      return { ok: true, action: 'storage-write', ...await provider.storageWrite(request.cacheRoot, projectPath) }
    }
    if (request.action === 'migrate') {
      if (request.confirm !== true) throw new CoreError('CONFIRM_REQUIRED', '迁移缓存前需要 confirm=true；旧缓存会保留，确认新缓存可用后再清理。')
      if (!request.cacheRoot) throw new CoreError('INVALID_ARGUMENT', '迁移缓存时需要 cacheRoot 目标绝对路径。')
      if (!provider.storageMigrate) throw new CoreError('ENVIRONMENT_UNAVAILABLE', '当前测试后端不支持缓存迁移。')
      return { ok: true, action: 'migrate', ...await provider.storageMigrate(request.cacheRoot, projectPath) }
    }
    if (request.action === 'clean') {
      if (request.confirm !== true) throw new CoreError('CONFIRM_REQUIRED', '清理缓存前需要 confirm=true，并确认迁移后的构建已经成功。')
      if (!provider.storageClean) throw new CoreError('ENVIRONMENT_UNAVAILABLE', '当前测试后端不支持缓存清理。')
      return { ok: true, action: 'clean', ...await provider.storageClean(request.cacheRoot, projectPath) }
    }
    if (request.action === 'scan') {
      if (!provider.scanJavas) throw new CoreError('ENVIRONMENT_UNAVAILABLE', '当前测试后端不支持 JDK 扫描。')
      return { ok: true, action: 'scan', config: provider.readJavaConfig?.(), candidates: await provider.scanJavas(required) }
    }
    if (request.action === 'write') {
      if (!request.javaHome) throw new CoreError('INVALID_ARGUMENT', '写入工具链配置时需要 javaHome 绝对路径。')
      if (!provider.configureJava) throw new CoreError('ENVIRONMENT_UNAVAILABLE', '当前测试后端不支持工具链配置。')
      const configured = await provider.configureJava(request.javaHome, required)
      const status = await provider.status(projectPath)
      return { ok: status.java.ok, action: 'write', ...configured, java: status.java }
    }
    if (request.action === 'clear') {
      if (!provider.clearJava) throw new CoreError('ENVIRONMENT_UNAVAILABLE', '当前测试后端不支持工具链配置。')
      const cleared = provider.clearJava()
      const status = await provider.status(projectPath)
      return { ok: status.java.ok, action: 'clear', ...cleared, java: status.java }
    }
    const status = await provider.status(projectPath)
    return { ok: status.java.ok, action: 'read', config: provider.readJavaConfig?.(), java: status.java, candidates: status.java.candidates, storage: status.storage }
  }
  async prepareAssets(names: DownloadableAsset[] = ['minecraft-data', 'mc-wiki-zh', 'mc-wiki-zh-index', 'agent-knowledge'], projectPath?: string, minecraft?: string) {
    if (projectPath) resolveProjectPath(projectPath)
    const scoped = projectRuntimePaths(this.paths, projectPath)
    const version = minecraft?.trim() || (projectPath ? inspectFabricProject(projectPath).minecraftVersion : undefined)
    // Serialize overlapping selections because extraction uses PID-based staging directories.
    const key = `${scoped.dataRoot}|${version ?? ''}|${[...new Set(names)].sort().join(',')}`
    const present = localAssetStatus(scoped, this.observer, version)
    const needed = [...new Set(names)].filter(name => present.find(row => row.name === (name === 'agent-knowledge' ? 'fabric-docs' : name))?.status !== 'present')
    let work = this.preparations.get(key)
    if (!work) {
      const previous = Promise.allSettled([...this.preparations.values()])
      work = previous.then(() => prepareAssets(scoped, needed, version ? { minecraft: version } : {}))
      this.preparations.set(key, work)
    }
    try {
      const assets = await work
      const localAssets = localAssetStatus(scoped, this.observer, version)
      const ready = names.every(name => localAssets.find(row => row.name === (name === 'agent-knowledge' ? 'fabric-docs' : name))?.status === 'present')
      return { ok: ready && assets.every(asset => asset.ok), assets, dataRoot: scoped.dataRoot, localAssets }
    } finally { if (this.preparations.get(key) === work) this.preparations.delete(key) }
  }
  /**
   * Prepare decompiled Minecraft sources locally through Loom's own genSources
   * task. This is always explicit (button or tool action): it may download and
   * decompile for several minutes and never runs as a side effect of opening a
   * page. Only Fabric projects have an automatic task; other loaders reuse
   * sources already present in their caches.
   */
  async startSourcePrepare(projectPath: string, requestedSessionId?: string): Promise<{ ok: true; jobId?: string; alreadyReady?: boolean; alreadyRunning?: boolean; message: string }> {
    const root = resolveProjectPath(projectPath)
    const sessionId = this.sessionId(requestedSessionId)
    this.bindProjectPath(sessionId, root)
    const project = inspectFabricProject(root)
    if (!project.valid) throw new CoreError('PROJECT_UNAVAILABLE', '当前目录不是可识别的模组工程，无法准备源码。')
    if (project.loader !== 'fabric') throw new CoreError('SOURCE_PREPARE_UNSUPPORTED', '首版只支持为 Fabric 工程自动准备源码；其他加载器会直接使用本机缓存里已有的源码包。')
    if (!project.wrapperPath) throw new CoreError('ENVIRONMENT_UNAVAILABLE', '工程缺少 Gradle Wrapper，无法运行 genSources。')
    const cacheRoot = (await this.environmentStatus(root)).storage?.gradleUserHome
    const before = sourceStatus(root, { cacheRoot })
    if (before.ready) return { ok: true, alreadyReady: true, message: '本机已经有这个工程的源码包，不需要重新准备。' }
    const previous = this.sourcePrepareJobs.get(sessionId)
    if (previous) {
      try {
        const live = this.jobs.status(previous, sessionId)
        if ('status' in live && live.status === 'running') return { ok: true, jobId: previous, alreadyRunning: true, message: '源码已经在这个会话里准备中，请继续等待同一个作业。' }
      } catch { /* start a fresh job */ }
    }
    this.toolchainProvider.preflight?.(root)
    const key = process.platform === 'win32' ? root.toLowerCase() : root
    const jobId = this.jobs.start('source_prepare', async (job) => {
      const previousQueue = this.buildQueues.get(key) || Promise.resolve()
      let release!: () => void
      const held = new Promise<void>((resolve) => { release = resolve })
      const queued = previousQueue.catch(() => {}).then(() => held)
      this.buildQueues.set(key, queued)
      await previousQueue.catch(() => {})
      let releaseProject: (() => void) | undefined
      try {
        if (job.cancelled()) return { ok: false, code: 'CANCELLED' }
        const leaseFile = path.join(this.paths.dataRoot, 'project-leases', `${createHash('sha256').update(key).digest('hex')}.build.lock`)
        while (!releaseProject && !job.cancelled()) {
          try { releaseProject = acquireFileLease(leaseFile, { projectPath: root, sessionId, operation: 'source_prepare' }, 'PROJECT_BUSY', '另一个 ModCrafting 后端正在使用这个工程，源码准备已排队。') }
          catch (cause) { if (!(cause instanceof CoreError) || cause.code !== 'PROJECT_BUSY') throw cause; await delay(500) }
        }
        if (job.cancelled()) return { ok: false, code: 'CANCELLED' }
        const child = await this.toolchainProvider.startGradle(root, 'genSources', {
          onLog: (_, line) => {
            job.output.push(line)
            this.emit({ type: 'job_log', sessionId, jobId: job.id, stream: 'gradle', chunk: line })
          }
        })
        job.setChild(child)
        const code = await waitForChild(child)
        const after = sourceStatus(root, { cacheRoot: (await this.environmentStatus(root)).storage?.gradleUserHome ?? cacheRoot })
        if (job.cancelled()) return { ok: false, exitCode: code, code: 'CANCELLED', sourceReady: after.ready }
        if (code !== 0) {
          const tail = job.output.slice(-12).join('\n')
          const friendly = /UnknownHost|Could not resolve|timed out|ConnectException/i.test(tail)
            ? '下载或解析源码所需文件时网络没有连通。检查网络或代理后重试，不需要删除工程。'
            : /Unsupported class file|OutOfMemory|Could not find Java|JAVA_HOME/i.test(tail)
              ? '源码反编译没有完成，通常是 JDK 版本或内存不足。确认工程使用 JDK 21 后重试。'
              : `源码准备没有完成（genSources 退出码 ${code}）。可以查看日志后重试，导览故事仍然可以正常阅读。`
          throw Object.assign(new CoreError('SOURCE_PREPARE_FAILED', friendly), { result: { ok: false, exitCode: code, sourceReady: after.ready, code: 'SOURCE_PREPARE_FAILED' } })
        }
        if (!after.ready) throw Object.assign(new CoreError('SOURCE_PREPARE_EMPTY', 'genSources 已结束，但本机缓存里仍没找到源码包。可以稍后重试或检查 Gradle 缓存位置。'), { result: { ok: false, exitCode: code, sourceReady: false, code: 'SOURCE_PREPARE_EMPTY' } })
        return { ok: true, exitCode: code, sourceReady: true, sources: after.sourceJars.map((row) => row.label) }
      } finally {
        releaseProject?.(); release(); if (this.buildQueues.get(key) === queued) this.buildQueues.delete(key)
        if (this.sourcePrepareJobs.get(sessionId) === job.id) this.sourcePrepareJobs.delete(sessionId)
        this.syncSession(sessionId)
        setTimeout(() => {
          try {
            this.syncSession(sessionId)
            const snap = this.jobs.status(job.id, sessionId)
            if ('status' in snap) this.emit({ type: 'job_status', sessionId, job: snap as JobSnapshot })
          } catch { /* session ended */ }
        }, 0).unref()
      }
    }, sessionId)
    this.sourcePrepareJobs.set(sessionId, jobId)
    try {
      const snap = this.jobs.status(jobId, sessionId)
      if ('status' in snap) this.emit({ type: 'job_status', sessionId, job: snap as JobSnapshot })
    } catch { /* ignore */ }
    return { ok: true, jobId, message: '已开始准备源码。首次可能需要几分钟；完成后页面会自动可用，生成物只留在本机缓存。' }
  }

  startBuild(projectPath: string, task = 'build', requestedSessionId?: string) {
    if (!/^[A-Za-z][A-Za-z0-9:.-]*$/.test(task)) throw new CoreError('INVALID_ARGUMENT', 'Invalid Gradle task')
    const root = resolveProjectPath(projectPath)
    this.toolchainProvider.preflight?.(root)
    const sessionId = this.sessionId(requestedSessionId)
    this.bindProjectPath(sessionId, root)
    this.sessions.update(sessionId, { phase: '正在构建', currentModule: 'build', recommendedModules: ['build'] })
    const key = process.platform === 'win32' ? root.toLowerCase() : root
    const jobId = this.jobs.start('build', async (job) => {
      const previous = this.buildQueues.get(key) || Promise.resolve()
      let release!: () => void
      const held = new Promise<void>((resolve) => { release = resolve })
      const queued = previous.catch(() => {}).then(() => held)
      this.buildQueues.set(key, queued)
      await previous.catch(() => {})
      let releaseProject: (() => void) | undefined
      try {
        if (job.cancelled()) return { ok: false, task, code: 'CANCELLED' }
        const leaseFile = path.join(this.paths.dataRoot, 'project-leases', `${createHash('sha256').update(key).digest('hex')}.build.lock`)
        while (!releaseProject && !job.cancelled()) {
          try { releaseProject = acquireFileLease(leaseFile, { projectPath: root, sessionId, operation: 'build' }, 'PROJECT_BUSY', '另一个 ModCrafting 后端正在构建这个工程，当前任务已排队。') }
          catch (cause) { if (!(cause instanceof CoreError) || cause.code !== 'PROJECT_BUSY') throw cause; await delay(500) }
        }
        if (job.cancelled()) return { ok: false, task, code: 'CANCELLED' }
        const child = await this.toolchainProvider.startGradle(root, task, {
          onLog: (_, line) => {
            job.output.push(line)
            this.emit({ type: 'job_log', sessionId, jobId: job.id, stream: 'gradle', chunk: line })
          }
        })
        job.setChild(child); const code = await waitForChild(child)
        const inspected = inspectFabricProject(root)
        const parsed = parseBuildDiagnostics(job.output, { mapping: detectProjectMapping(root, inspected.loader), projectRoot: root })
        if (job.cancelled()) return { ok: false, task, exitCode: code, code: 'CANCELLED', diagnostics: parsed.diagnostics, diagnosticSummary: parsed.summary }
        if (code !== 0) {
          throw Object.assign(new CoreError('BUILD_FAILED', parsed.errorCount > 0 ? parsed.summary : `Gradle ${task} exited ${code}`), {
            result: { ok: false, task, exitCode: code, code: 'BUILD_FAILED', diagnostics: parsed.diagnostics, errorCount: parsed.errorCount, warningCount: parsed.warningCount, diagnosticSummary: parsed.summary }
          })
        }
        return { ok: true, task, exitCode: code, diagnostics: parsed.diagnostics, errorCount: parsed.errorCount, warningCount: parsed.warningCount, diagnosticSummary: parsed.summary }
      } finally {
        releaseProject?.(); release(); if (this.buildQueues.get(key) === queued) this.buildQueues.delete(key)
        this.notifyJobSettled(job.id, sessionId)
      }
    }, sessionId)
    this.syncSession(sessionId)
    try {
      const startedSnap = this.jobs.status(jobId, sessionId)
      if ('status' in startedSnap) this.emit({ type: 'job_status', sessionId, job: startedSnap as JobSnapshot })
      this.emit({ type: 'session_updated', sessionId, session: this.sessions.read(sessionId) })
    } catch { /* ignore */ }
    return { ok: true, jobId }
  }
  /**
   * The catalog target a project declares.
   *
   * There is no "legacy launch" for an undeclared project: launching the bundled
   * Observer against a project whose version is unknown would silently report
   * 1.21.4 evidence for a different game. Refuse instead, with the exact file to
   * edit.
   */
  private projectTarget(root: string): { id: string; loader: LoaderId; minecraft: string } {
    const project = inspectFabricProject(root)
    if (!project.loader) {
      throw new CoreError('PROJECT_UNAVAILABLE', `工程不是有效的 mod 工程：${project.errors.join('; ') || '缺少平台元数据'}`)
    }
    if (!project.minecraftVersion) {
      throw new CoreError('CAPABILITY_UNAVAILABLE', `无法确定工程目标：请在 gradle.properties 写入 minecraft_version=<目标版本>（例如 1.21.4）；游戏内自动测试目前只支持 fabric@1.21.4。`)
    }
    try {
      const target = resolveTarget(project.loader, project.minecraftVersion)
      return { id: target.cell.key, loader: target.loader, minecraft: target.minecraft }
    } catch (cause) {
      // Keep TARGET_UNSUPPORTED and its remediation: the versions matrix is the
      // actionable answer, not "capability unavailable".
      const error = cause as { code?: string; message?: string; remediation?: string }
      if (error.code === 'TARGET_UNSUPPORTED') throw cause
      throw new CoreError('CAPABILITY_UNAVAILABLE', [error.message, error.remediation].filter(Boolean).join('；') || `无法识别工程目标 ${project.minecraftVersion}`)
    }
  }
  /** Lenient variant for status reads, which must not throw while a game is running. */
  private inspectProjectTarget(root: string): { id: string; loader: LoaderId; minecraft: string } | undefined {
    try { return this.projectTarget(root) } catch { return undefined }
  }
  private assertRuntimeSupported(target: { loader: LoaderId; minecraft: string }): void {
    const capability = capabilitiesFor(resolveTarget(target.loader, target.minecraft)).runtimeTest
    if (capability.state === 'blocked') {
      throw new CoreError('TARGET_RUNTIME_UNAVAILABLE', [capability.reason, capability.requirement].filter(Boolean).join('；') || `${target.minecraft} 没有 Observer 运行时`)
    }
  }
  private instanceTarget(id: string | undefined): { id: string; loader: LoaderId; minecraft: string } | undefined {
    if (!id) return undefined
    try {
      const parsed = parseTargetId(id), target = resolveTarget(parsed.loader, parsed.minecraft)
      return { id: target.cell.key, loader: target.loader, minecraft: target.minecraft }
    } catch { return undefined }
  }
  runClient(projectPath: string, gameDirectory?: string, requestedSessionId?: string, requestedProfile?: unknown) {
    const sessionId = this.sessionId(requestedSessionId), root = resolveProjectPath(projectPath)
    const target = this.projectTarget(root)
    this.assertRuntimeSupported(target)
    this.bindProjectPath(sessionId, root)
    const profile = requestedProfile ? testProfileSchema.parse(requestedProfile) : this.getTestProfile(sessionId, root)
    if (requestedProfile) this.sessions.update(sessionId, { profile: profile as unknown as Record<string, unknown> })
    const gameDir = path.resolve(gameDirectory || path.join(root, 'run', 'modcrafting-fabric', 'sessions', sessionId))
    const sessionGameRoot = path.resolve(root, 'run', 'modcrafting-fabric', 'sessions', sessionId)
    const relativeGameDir = path.relative(sessionGameRoot, gameDir)
    if (requestedSessionId && (relativeGameDir === '..' || relativeGameDir.startsWith(`..${path.sep}`) || path.isAbsolute(relativeGameDir))) {
      throw new CoreError('GAME_DIRECTORY_OUTSIDE_SESSION', '游戏目录必须位于当前会话专用目录内，避免实例和存档串到其他会话。')
    }
    const key = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value
    if ([...this.instances.values()].some((current) => {
      const job = this.jobs.status(current.jobId, current.sessionId)
      const active = 'status' in job && (job.status === 'running' || job.status === 'stopped' && !job.result && !job.error)
      if (!active) return false
      if (current.sessionId === sessionId) throw new CoreError('SESSION_GAME_BUSY', '当前会话已有游戏正在运行或关闭，请等待它结束后再启动。')
      if (key(current.projectPath) === key(root)) throw new CoreError('PROJECT_BUSY', '这个工程正被另一个任务会话的游戏占用。请先在原会话结束游戏，避免互相影响。')
      return key(current.gameDirectory) === key(gameDir)
    })) throw new CoreError('INSTANCE_CONFLICT', '这个会话的测试游戏仍在运行或正在关闭。')
    const existingDiscovery = readBridgeDiscovery(gameDir)
    if (existingDiscovery) {
      if (portIsListening(existingDiscovery.port)) throw new CoreError('INSTANCE_CONFLICT', `这个测试目录中仍有可响应的 Minecraft 实例（端口 ${existingDiscovery.port}）。请在原会话停止它后再启动。`)
      const stalePath = `${discoveryPath(gameDir)}.stale-${Date.now()}`
      try { renameSync(discoveryPath(gameDir), stalePath) }
      catch (cause) { throw new CoreError('BRIDGE_STALE_CLEANUP_FAILED', `Minecraft 实例已退出，但残留桥接标记无法隔离：${String(cause)}。请检查测试目录权限，不要直接删除整个会话目录。`) }
    }
    // Fail on a missing/incompatible bundled bridge before claiming the project lease.
    const bytes = observerBytes(this.observer)
    const builder = this.builder ? builderBytes(this.builder) : undefined
    const conflicts = filesUnder(path.join(gameDir, 'mods')).filter((file) => /modcrafting-observer.*\.jar$/i.test(path.basename(file)) && path.basename(file) !== 'modcrafting-observer.jar')
    if (conflicts.length) throw new CoreError('OBSERVER_CONFLICT', '游戏目录里有另一份测试组件。请选择新的测试目录，保留原目录供检查。')
    const builderConflicts = builder ? filesUnder(path.join(gameDir, 'mods')).filter((file) => /modcrafting-builder.*\.jar$/i.test(path.basename(file)) && path.basename(file) !== 'modcrafting-builder.jar') : []
    if (builderConflicts.length) throw new CoreError('BUILDER_CONFLICT', '游戏目录里有另一份建筑工作室组件。请选择新的测试目录，保留原目录供检查。')
    this.toolchainProvider.preflight?.(root)
    const gameLeasePath = path.join(this.paths.dataRoot, 'project-leases', `${createHash('sha256').update(key(root)).digest('hex')}.game.lock`)
    const releaseGameLease = acquireFileLease(gameLeasePath, { projectPath: root, sessionId, operation: 'game' }, 'PROJECT_BUSY', '这个工程已在另一个任务会话中运行游戏。请先结束原会话的 Minecraft。')
    try {
    mkdirSync(gameDir, { recursive: true })
    this.prepareWorldCopy(gameDir, sessionId, profile)
    this.writeGameOptions(gameDir, profile)
    // Use the component built with this plugin. A historical release cache is not a compatibility contract.
    mkdirSync(path.join(gameDir, 'mods'), { recursive: true })
    writeFileSync(path.join(gameDir, 'mods', 'modcrafting-observer.jar'), bytes)
    if (builder) writeFileSync(path.join(gameDir, 'mods', 'modcrafting-builder.jar'), builder)
    // A session-owned world already prepared by an earlier launch goes straight
    // into the game: title/select-world clicks only add startup latency. The
    // first launch keeps the Observer creation flow because the world is absent.
    const quickPlay = existsSync(path.join(gameDir, 'saves', GAME_TEST_WORLD, 'level.dat'))
    const quickPlayArg = quickPlay ? ` --quickPlaySingleplayer \"${GAME_TEST_WORLD}\"` : ''
    const gameArgs = `--args=--gameDir \"${gameDir.replace(/\\/g, '/')}\" --width=${profile.window.width} --height=${profile.window.height}${quickPlayArg}`
    const instanceId = `instance_${Date.now().toString(36)}_${++this.sequence}`
    const instance: GameInstance = { instanceId, sessionId, projectPath: root, gameDirectory: gameDir, jobId: '', profile: profile as unknown as Record<string, unknown>, targetId: target.id, ...(quickPlay ? { quickPlay: true } : {}) }
    const jobId = this.jobs.start('minecraft', async (job) => {
      try {
        const extraGradleArgs = [gameArgs]
        if ((existsSync(path.join(root, 'build.gradle')) || existsSync(path.join(root, 'build.gradle.kts'))) && process.env.MODCRAFTING_DISABLE_JDWP !== '1') {
          try {
            const jdwpPort = await pickLoopbackPort()
            const initScript = writeJdwpInitScript(gameDir, jdwpPort)
            instance.jdwpPort = jdwpPort
            extraGradleArgs.unshift('-I', initScript.replaceAll('\\', '/'))
            job.output.push(`[modcrafting] JDWP HotSwap 监听 127.0.0.1:${jdwpPort}`)
          } catch { /* non-fatal: runClient continues without JDWP */ }
        }
        const child = await this.toolchainProvider.startGradle(root, 'runClient', {
          onLog: (_, line) => {
            job.output.push(line)
            this.emit({ type: 'job_log', sessionId, jobId: job.id, stream: 'minecraft', chunk: line })
          }
        }, extraGradleArgs)
        job.setChild(child); const code = await waitForChild(child)
        if (job.cancelled()) return { exitCode: code, code: 'CANCELLED' }
        if (code !== 0) throw new CoreError('CLIENT_FAILED', `Minecraft runClient exited ${code}`)
        return { exitCode: code }
      } finally {
        releaseGameLease()
        this.notifyJobSettled(job.id, sessionId)
      }
    }, sessionId)
    instance.jobId = jobId
    this.instances.set(instanceId, instance)
    this.preparationState.set(instanceId, { phase: 'starting_client' })
    this.sessions.update(sessionId, { phase: '正在准备测试游戏', currentModule: 'game', recommendedModules: ['game', 'tests'] })
    const preparationJobId = this.jobs.start('minecraft_prepare', async (job) => {
      try { return await this.prepareInstance(instance, profile, job) }
      finally { this.notifyJobSettled(job.id, sessionId) }
    }, sessionId)
    instance.preparationJobId = preparationJobId
    this.syncSession(sessionId)
    try {
      const gameSnap = this.jobs.status(jobId, sessionId)
      if ('status' in gameSnap) this.emit({ type: 'job_status', sessionId, job: gameSnap as JobSnapshot })
      const prepSnap = this.jobs.status(preparationJobId, sessionId)
      if ('status' in prepSnap) this.emit({ type: 'job_status', sessionId, job: prepSnap as JobSnapshot })
      this.emit({ type: 'session_updated', sessionId, session: this.sessions.read(sessionId) })
    } catch { /* ignore */ }
    return { ok: true, instanceId, jobId, preparationJobId, gameDirectory: gameDir, sessionId, profile, ...(quickPlay ? { quickPlay: true } : {}) }
    } catch (cause) { releaseGameLease(); throw cause }
  }
  private studioDiscovery(current: GameInstance): StudioDiscovery {
    const job = this.jobStatus(current.jobId, current.sessionId)
    if (!('status' in job) || job.status !== 'running') throw new CoreError('BUILDER_UNAVAILABLE', 'Minecraft instance is not running')
    const discovery = readStudioDiscovery(current.gameDirectory)
    if (!discovery) throw new CoreError('BUILDER_UNAVAILABLE', '建筑工作室组件尚未就绪；等待游戏进入测试世界，或使用包含 builder 组件的完整插件包。')
    if (discovery.protocol !== 1) throw new CoreError('BUILDER_UPDATE_REQUIRED', '建筑工作室组件版本不匹配，请停止并用新版插件重启游戏。')
    return discovery
  }
  private async withStudio<T>(work: () => Promise<T>): Promise<T> {
    try { return await work() } catch (cause) { if (cause instanceof StudioError) throw new CoreError(cause.code, cause.message); throw cause }
  }
  private async requireGameReady(current: GameInstance, sessionId: string): Promise<void> {
    const status = await this.runtimeStatus(current.instanceId, sessionId)
    if (!status.canRunTests) throw new CoreError('GAME_NOT_READY', status.message || '游戏尚未进入测试世界。')
  }
  async studioStatus(id?: string, requestedSessionId?: string): Promise<StudioResult> {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId)
    return studioRequest(this.studioDiscovery(current), 'GET', '/v1/studio/status', undefined, 15_000)
  }
  async studioOpen(input: { buildId: string; structurePath?: string; size?: { x: number; y: number; z: number }; force?: boolean }, id?: string, requestedSessionId?: string): Promise<StudioResult> {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId)
    await this.ensureAiControl(current)
    await this.requireGameReady(current, sessionId)
    return this.withStudio(async () => {
      assertBuildId(input.buildId)
      const discovery = this.studioDiscovery(current)
      // A blank plot is opened from a size; an existing structure is imported into the inbox first.
      // Exactly one of them is required, so a call that supplies neither fails loudly instead of
      // opening whatever stale inbox file happens to be there.
      if (input.size) {
        const { x, y, z } = validateStudioSize(input.size)
        return studioRequest(discovery, 'POST', '/v1/studio/open', { buildId: input.buildId, force: Boolean(input.force), blank: true, x, y, z })
      }
      if (!input.structurePath) throw new CoreError('INVALID_ARGUMENT', 'open 需要 structurePath（导入现有结构）或 size（新建空白工位）。')
      prepareStudioInbox(current.gameDirectory, input.buildId, input.structurePath)
      return studioRequest(discovery, 'POST', '/v1/studio/open', { buildId: input.buildId, force: Boolean(input.force), source: 'inbox' })
    })
  }
  async studioCommit(buildId: string, id?: string, requestedSessionId?: string): Promise<StudioResult & { outbox?: StudioOutbox | null; projectSync?: StudioProjectSync | null; projectSyncError?: string }> {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId)
    await this.ensureAiControl(current)
    return this.withStudio(async () => {
      assertBuildId(buildId)
      const discovery = this.studioDiscovery(current)
      const result = await studioRequest(discovery, 'POST', '/v1/studio/commit', { buildId })
      if (!result.ok) return result
      const outbox = readStudioOutbox(current.gameDirectory, buildId)
      // The void studio is where the building is adjusted; the project build must
      // see those edits, not only the game outbox. A sync failure is reported next
      // to the successful commit instead of hiding either outcome.
      let projectSync: StudioProjectSync | null = null
      let projectSyncError: string | undefined
      if (outbox) {
        try { projectSync = adoptStudioStructure(current.projectPath, buildId, outbox.structurePath) }
        catch (cause) { projectSyncError = cause instanceof Error ? cause.message : String(cause) }
      }
      return { ...result, outbox, projectSync, ...(projectSyncError ? { projectSyncError } : {}) }
    })
  }
  async studioApply(input: { buildId: string; structurePath?: string; x: number; y: number; z: number; force?: boolean; teleport?: boolean; reveal?: { revealMs?: number; blocksPerTick?: number } }, id?: string, requestedSessionId?: string): Promise<StudioResult & { fromCommit?: boolean }> {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId)
    await this.ensureAiControl(current)
    await this.requireGameReady(current, sessionId)
    return this.withStudio(async () => {
      assertBuildId(input.buildId)
      const discovery = this.studioDiscovery(current)
      // An explicit structure always wins. Otherwise the latest in-game commit is
      // copied into inbox first, so older builders that only read inbox still work.
      const resolved = resolveStudioApplySource(current.gameDirectory, input.buildId, input.structurePath)
      if (resolved.structurePath) prepareStudioInbox(current.gameDirectory, input.buildId, resolved.structurePath)
      const reveal = input.reveal
        ? { reveal: true, ...(input.reveal.revealMs !== undefined ? { revealMs: input.reveal.revealMs } : {}), ...(input.reveal.blocksPerTick !== undefined ? { blocksPerTick: input.reveal.blocksPerTick } : {}) }
        : {}
      const result = await studioRequest(discovery, 'POST', '/v1/studio/apply', { buildId: input.buildId, x: input.x, y: input.y, z: input.z, force: Boolean(input.force), teleport: input.teleport !== false, source: resolved.source, ...reveal })
      return result.ok ? { ...result, fromCommit: resolved.fromCommit } : result
    })
  }
  async studioUndo(token?: string, id?: string, requestedSessionId?: string): Promise<StudioResult> {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId)
    await this.ensureAiControl(current)
    return this.withStudio(async () => studioRequest(this.studioDiscovery(current), 'POST', '/v1/studio/undo', token ? { token } : {}))
  }
  async studioExit(id?: string, requestedSessionId?: string): Promise<StudioResult> {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId)
    await this.ensureAiControl(current)
    return this.withStudio(async () => studioRequest(this.studioDiscovery(current), 'POST', '/v1/studio/exit', {}))
  }
  async studioClear(buildId?: string, force = false, id?: string, requestedSessionId?: string): Promise<StudioResult> {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId)
    await this.ensureAiControl(current)
    return this.withStudio(async () => {
      if (buildId) assertBuildId(buildId)
      return studioRequest(this.studioDiscovery(current), 'POST', '/v1/studio/clear', { buildId, force })
    })
  }
  private instance(id: string | undefined, sessionId: string): GameInstance {
    const sessionInstances = [...this.instances.values()].filter((value) => value.sessionId === sessionId)
    const value = id ? this.instances.get(id) : sessionInstances.at(-1)
    if (!value || value.sessionId !== sessionId) throw new CoreError('INSTANCE_UNAVAILABLE', '当前任务会话没有可用的 Minecraft 实例。')
    return value
  }
  private discovery(current: GameInstance): BridgeDiscovery {
    const job = this.jobStatus(current.jobId, current.sessionId)
    if (!('status' in job) || job.status !== 'running') throw new CoreError('OBSERVER_UNAVAILABLE', 'Minecraft instance is not running')
    const discovery = readBridgeDiscovery(current.gameDirectory)
    if (!discovery) throw new CoreError('OBSERVER_UNAVAILABLE', 'Observer bridge is not ready; wait for minecraft_runtime_status')
    if (discovery.apiVersions && !discovery.apiVersions.includes(2)) throw new CoreError('OBSERVER_UPDATE_REQUIRED', '当前游戏仍在使用旧测试组件，请停止并用新版插件重新启动游戏。不要尝试旧接口。')
    return discovery
  }
  private async readyDiscovery(current: GameInstance): Promise<BridgeDiscovery> {
    const discovery = this.discovery(current)
    const capabilities = await bridgeRequest(discovery, 'GET', '/v2/capabilities')
    if (!capabilities.ok || capabilities.data.protocolVersion !== 2) throw new CoreError(capabilities.status === 404 ? 'OBSERVER_UPDATE_REQUIRED' : 'OBSERVER_UNAVAILABLE', capabilities.status === 404 ? '游戏测试组件版本不匹配，请停止并用新版插件重新启动。不要探测旧接口。' : '游戏测试连接尚未就绪，请先查看启动状态。')
    return discovery
  }
  /** Normalize a guard response and cache it; the returned state is the public contract. */
  private recordControl(current: GameInstance, data: Record<string, unknown> | undefined): GameControlState {
    const cached = this.controlStates.get(current.instanceId)
    const raw = data?.mode
    const mode: GameControlMode = raw === 'ai' || raw === 'manual' || raw === 'off' ? raw : cached?.mode ?? 'off'
    const since = typeof data?.since === 'number' ? data.since : undefined
    const action = data?.lastAction && typeof data.lastAction === 'object' ? data.lastAction as Record<string, unknown> : undefined
    const lastAction = action && typeof action.label === 'string' && typeof action.at === 'number' ? { label: action.label, at: action.at } : undefined
    this.controlStates.set(current.instanceId, { mode, ...(since !== undefined ? { since } : {}), ...(lastAction ? { lastAction } : {}) })
    const paused = this.pausedTests.get(current.instanceId)
    return { mode, reachable: true, ...(since !== undefined ? { since } : {}), ...(lastAction ? { lastAction } : {}), ...(paused ? { pausedTest: { ...paused } } : {}) }
  }
  /** Read-only control status. A dead bridge falls back to the cached mode. */
  private async readControl(current: GameInstance, discovery?: BridgeDiscovery): Promise<GameControlState> {
    try {
      const response = await bridgeRequest(discovery ?? this.discovery(current), 'GET', '/v1/input-guard')
      if (response.ok && response.data && typeof response.data === 'object') return this.recordControl(current, response.data)
    } catch { /* bridge went away; fall through to the cached state */ }
    const cached = this.controlStates.get(current.instanceId)
    const paused = this.pausedTests.get(current.instanceId)
    return { mode: cached?.mode ?? 'off', reachable: false, ...(cached?.since !== undefined ? { since: cached.since } : {}), ...(cached?.lastAction ? { lastAction: cached.lastAction } : {}), ...(paused ? { pausedTest: { ...paused } } : {}), hint: '无法读取游戏控制状态；游戏可能已退出。' }
  }
  private cachedControl(current: GameInstance): GameControlState {
    const cached = this.controlStates.get(current.instanceId)
    const paused = this.pausedTests.get(current.instanceId)
    return { mode: cached?.mode ?? 'off', reachable: false, ...(cached?.since !== undefined ? { since: cached.since } : {}), ...(cached?.lastAction ? { lastAction: cached.lastAction } : {}), ...(paused ? { pausedTest: { ...paused } } : {}) }
  }
  /**
   * Guarantee AI control before an AI write reaches the game.
   *
   * Manual takeover refuses the write. A guard left `off` (startup race, a
   * failed activation, or an explicit off) is switched back to `ai` first:
   * writing with the guard off is exactly the state where the AI drives the
   * game with no banner and with the player's keyboard/mouse still active.
   * Failure is a hard error, never a silent unprotected write.
   */
  private async ensureAiControl(current: GameInstance, discovery?: BridgeDiscovery): Promise<void> {
    const state = await this.readControl(current, discovery)
    if (state.mode === 'manual') throw new CoreError('MANUAL_TAKEOVER_ACTIVE', '用户已手动接管游戏，请先交还 AI 控制。')
    if (state.mode === 'ai') return
    if (await this.activateAiControl(current, discovery)) return
    // Manual takeover may have raced the activation; report it as such.
    if ((await this.readControl(current, discovery)).mode === 'manual') throw new CoreError('MANUAL_TAKEOVER_ACTIVE', '用户已手动接管游戏，请先交还 AI 控制。')
    throw new CoreError('AI_CONTROL_UNAVAILABLE', '无法启用 AI 控制模式，已拒绝在无提示、不屏蔽玩家操作的状态下执行 AI 操作；请重启游戏或更新测试组件。')
  }
  /** Switch an off guard to AI control; false when the bridge refuses or is unreachable. */
  private async activateAiControl(current: GameInstance, discovery?: BridgeDiscovery): Promise<boolean> {
    try {
      const response = await bridgeRequest(discovery ?? this.discovery(current), 'POST', '/v1/input-guard', { mode: 'ai' })
      if (!response.ok) return false
      return this.recordControl(current, response.data).mode === 'ai'
    } catch { return false }
  }
  private translateControlRefusal(current: GameInstance, response: BridgeResult): BridgeResult {
    if (!response.ok && response.data?.code === 'MANUAL_TAKEOVER_ACTIVE') {
      this.controlStates.set(current.instanceId, { mode: 'manual', since: Date.now() })
      throw new CoreError('MANUAL_TAKEOVER_ACTIVE', '用户已手动接管游戏，请先交还 AI 控制。')
    }
    return response
  }
  /** Read or change the game control mode. Takeover works whenever the bridge is up, not only at test_ready. */
  async control(action: 'status' | 'take' | 'release', id?: string, requestedSessionId?: string): Promise<Record<string, unknown>> {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId)
    if (action === 'status') return { ok: true, control: await this.readControl(current) }
    const response = await bridgeRequest(this.discovery(current), 'POST', '/v1/input-guard', { mode: action === 'take' ? 'manual' : 'ai' })
    if (!response.ok) return { ok: false, code: String(response.data?.code || 'CONTROL_UNAVAILABLE'), error: response.error || String(response.data?.error || '无法切换游戏控制模式。') }
    return { ok: true, control: this.recordControl(current, response.data) }
  }
  /** Pre-flight check for callers that start long jobs (browser/MCP test start): manual refuses, an off guard is switched to ai. */
  async assertNoManualTakeover(id?: string, requestedSessionId?: string): Promise<void> {
    const sessionId = this.sessionId(requestedSessionId)
    await this.ensureAiControl(this.instance(id, sessionId))
  }
  async runtimeStatus(id?: string, requestedSessionId?: string): Promise<GameRuntimeStatus> {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId), job = this.jobStatus(current.jobId, sessionId)
    const jobRunning = 'status' in job && job.status === 'running'
    const discovery = jobRunning ? readBridgeDiscovery(current.gameDirectory) : null
    const capabilities = discovery ? await bridgeRequest(discovery, 'GET', '/v2/capabilities') : undefined
    const bridgeReady = Boolean(capabilities?.ok && capabilities.data.protocolVersion === 2)
    const incompatible = capabilities?.status === 404 || discovery?.apiVersions && !discovery.apiVersions.includes(2)
    const preparationJob = current.preparationJobId ? this.jobStatus(current.preparationJobId, sessionId) : undefined
    let prep = this.preparationState.get(current.instanceId)
    if (!prep) {
      if (!jobRunning) {
        if (preparationJob && 'status' in preparationJob && preparationJob.status === 'failed') {
          prep = { phase: 'failed', blockedReason: preparationJob.error || '上次准备测试世界失败' }
        } else {
          const jobStatus = 'status' in job ? job.status : 'stopped'
          prep = { phase: jobStatus === 'failed' ? 'failed' : 'stopped', blockedReason: jobStatus === 'failed' && 'error' in job && job.error ? job.error : 'Minecraft 实例当前未运行' }
        }
      } else {
        prep = { phase: bridgeReady ? 'checking_world' : 'waiting_bridge' }
      }
    }
    if (bridgeReady && discovery) {
      const status = await bridgeRequest(discovery, 'GET', '/v2/test-preparation')
      if (status.ok && typeof status.data.phase === 'string') {
        prep = { phase: status.data.phase, blockedReason: typeof status.data.blockedReason === 'string' ? status.data.blockedReason : undefined, screen: status.data.screen && typeof status.data.screen === 'object' ? status.data.screen as Record<string, unknown> : undefined }
        this.preparationState.set(current.instanceId, prep)
      }
    }
    // canRunTests is a contract, not a UI hint: an instance on a target without
    // an Observer runtime must report false even if the bridge happens to be ready.
    const resolved = this.instanceTarget(current.targetId) ?? this.inspectProjectTarget(current.projectPath)
    const runtimeTest = resolved ? capabilitiesFor(resolveTarget(resolved.loader, resolved.minecraft)).runtimeTest : undefined
    const targetProblem = !resolved
      ? '实例未记录目标且工程未声明 minecraft_version；请重新启动游戏并声明目标。'
      : runtimeTest?.state === 'blocked'
        ? [runtimeTest.reason, runtimeTest.requirement].filter(Boolean).join('；')
        : undefined
    const canRunTests = Boolean(resolved) && !targetProblem && bridgeReady && prep.phase === 'test_ready'
    const control = bridgeReady && discovery ? await this.readControl(current) : this.cachedControl(current)
    const notReadyCode = targetProblem ? 'TARGET_RUNTIME_UNAVAILABLE' : incompatible ? 'OBSERVER_UPDATE_REQUIRED' : !jobRunning ? 'INSTANCE_NOT_RUNNING' : prep.phase === 'failed' ? 'GAME_PREPARATION_FAILED' : 'GAME_NOT_READY'
    const notReadyMessage = targetProblem ?? (incompatible ? '游戏测试组件版本不匹配，请停止并用新版插件重启游戏。' : !jobRunning ? (prep.blockedReason || 'Minecraft 客户端当前未运行；点击“启动测试世界”重新拉起实例。') : prep.blockedReason || '游戏仍在准备中；进入专用测试世界后才会运行测试。')
    return { ok: true, ...current, job, bridgeReady, canRunTests, control, ...(resolved && runtimeTest ? { target: { id: resolved.id, runtimeTest } } : {}), preparation: { ...prep, ...(preparationJob ? { job: preparationJob } : {}) }, capabilities: capabilities?.data, ...(!canRunTests ? { code: notReadyCode, message: notReadyMessage } : {}) }
  }
  stopClient(id?: string, requestedSessionId?: string) {
    const sessionId = this.sessionId(requestedSessionId)
    const current = this.instance(id, sessionId)
    if (current.preparationJobId) {
      try { this.stopJob(current.preparationJobId, sessionId) } catch { /* preparation already finished */ }
    }
    return this.stopJob(current.jobId, sessionId)
  }
  async snapshot(id?: string, spec?: GameTestSpec, requestedSessionId?: string, options?: SnapshotOptions): Promise<BridgeResult> {
    const sessionId = this.sessionId(requestedSessionId)
    const value = await this.snapshotFor(this.instance(id, sessionId), spec, options)
    return options ? compactSnapshot(value, options) : value
  }
  async entityQuery(query: { type?: string; name?: string; tag?: string; team?: string; radius?: number; limit?: number }, id?: string, requestedSessionId?: string): Promise<BridgeResult> {
    const radius = Math.min(64, Math.max(1, query.radius ?? 32)), limit = Math.min(64, Math.max(1, query.limit ?? 32))
    const snapshot = await this.snapshot(id, undefined, requestedSessionId, { radius, includeRecipes: false, includeTraces: false, includeBlocks: false, entityLimit: 64 })
    if (!snapshot.ok) return snapshot
    const rows = Array.isArray(snapshot.data.entities) ? snapshot.data.entities as Record<string, unknown>[] : []
    const wantedType = query.type ? (query.type.includes(':') ? query.type : `minecraft:${query.type}`) : undefined
    const name = query.name?.toLowerCase()
    const filtered = rows.filter((row) => (!wantedType || row.type === wantedType) && (!name || String(row.name || '').toLowerCase().includes(name)) && (!query.tag || (Array.isArray(row.tags) && row.tags.includes(query.tag))) && (!query.team || row.team === query.team))
    return { ok: true, status: snapshot.status, data: { ok: true, radius, total: rows.length, entities: filtered.slice(0, limit) } }
  }
  async widgets(id?: string, requestedSessionId?: string): Promise<BridgeResult> {
    const snapshot = await this.snapshot(id, undefined, requestedSessionId, { radius: 1, includeRecipes: false, includeTraces: false, includeBlocks: false, entityLimit: 1 })
    if (!snapshot.ok) return snapshot
    const data = snapshot.data
    return { ok: true, status: snapshot.status, data: { ok: true, screen: data.screen, widgets: data.widgets, containerSlots: data.containerSlots, containerHandlerType: data.containerHandlerType, cursorStack: data.cursorStack } }
  }
  async entityNbt(selector: string, path: string, id?: string, requestedSessionId?: string): Promise<BridgeResult> {
    if (!/^@[a-z](?:\[[^\]\n]+\])?$/.test(selector)) throw new CoreError('INVALID_ARGUMENT', 'selector 必须是一个 Minecraft 实体选择器，例如 @e[tag=test,limit=1]。')
    if (!/^[A-Za-z0-9_.:\[\]"'-]+$/.test(path)) throw new CoreError('INVALID_ARGUMENT', 'path 必须是单个 NBT 路径，不能包含空格或命令分隔符。')
    return this.command(`data get entity ${selector} ${path}`, id, requestedSessionId)
  }
  private async snapshotFor(current: GameInstance, spec?: GameTestSpec, options?: SnapshotOptions): Promise<BridgeResult> {
    const full = !options || options.full === true
    const blocks = full || options?.includeBlocks ? (spec?.assertions.filter((value) => value.type === 'block_equals').map(({ x, y, z }) => ({ x, y, z })) || [{ x: 0, y: 100, z: 4 }]) : []
    return bridgeRequest(await this.readyDiscovery(current), 'POST', '/v2/snapshot', {
      blocks,
      entityRadius: full ? 32 : options?.radius ?? 16,
      includeRecipes: full || options?.includeRecipes === true,
      includeTraces: full || options?.includeTraces === true,
      traceLimit: full ? 0 : options?.traceLimit ?? 20
    })
  }
  async command(command: string, id?: string, requestedSessionId?: string) {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId)
    // Resolve and handshake the V2 bridge before the guard probe: an old
    // Observer must be reported as incompatible, never sent a new endpoint.
    const discovery = await this.readyDiscovery(current)
    await this.ensureAiControl(current, discovery)
    return this.translateControlRefusal(current, await bridgeRequest(discovery, 'POST', '/v2/command', { command }))
  }
  async input(action: string, args?: Record<string, unknown>, id?: string, requestedSessionId?: string) {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId)
    const discovery = await this.readyDiscovery(current)
    await this.ensureAiControl(current, discovery)
    return this.translateControlRefusal(current, await bridgeRequest(discovery, 'POST', '/v1/input', { ...(args || {}), action }))
  }
  /**
   * Reload resource/data packs without restarting the client. Safe only while
   * the session-owned test world is ready, no test is running and the user has
   * not taken control: a reload repopulates recipes/models and mid-test state
   * would make evidence ambiguous.
   */
  async reloadAssets(id?: string, requestedSessionId?: string): Promise<BridgeResult> {
    const sessionId = this.sessionId(requestedSessionId), current = this.instance(id, sessionId)
    const running = (this.jobs.list(sessionId) as unknown as JobSnapshot[]).find((job) => job.kind === 'game_test' && job.status === 'running')
    if (running) throw new CoreError('TEST_IN_PROGRESS', '有游戏测试正在运行；请等它结束后再重载资源，避免测试中途状态变化。')
    await this.requireGameReady(current, sessionId)
    const discovery = await this.readyDiscovery(current)
    await this.ensureAiControl(current, discovery)
    const startedAt = Date.now()
    const result = await this.translateControlRefusal(current, await bridgeRequest(discovery, 'POST', '/v2/reload', {}))
    if (result.status === 404) throw new CoreError('OBSERVER_UPDATE_REQUIRED', '当前游戏里的测试组件不支持安全重载，请停止并用新版插件重新启动游戏。')
    if (!result.ok) return result
    return { ...result, data: { ...result.data, elapsedMs: Date.now() - startedAt } }
  }

  /**
   * Incrementally compile modified Java classes and push them into the running
   * Minecraft JVM over loopback JDWP without restarting the game. Falls back
   * cleanly with `HOTSWAP_SCHEMA_CHANGED` (`restartRequired: true`) when class
   * structure/fields/Mixins changed.
   */
  async hotswapClient(id?: string, requestedSessionId?: string): Promise<Record<string, unknown>> {
    const sessionId = this.sessionId(requestedSessionId)
    const current = this.instance(id, sessionId)
    const runningTest = (this.jobs.list(sessionId) as unknown as JobSnapshot[]).find((job) => job.kind === 'game_test' && job.status === 'running')
    if (runningTest) {
      throw new CoreError('TEST_IN_PROGRESS', '有游戏测试正在运行；请等测试结束后再执行 JDWP 热替换。')
    }
    if (this.controlStates.get(current.instanceId)?.mode === 'manual') {
      throw new CoreError('MANUAL_TAKEOVER_ACTIVE', '用户已手动接管游戏，请先交还 AI 控制后再执行热替换。')
    }
    const gameJob = this.jobs.status(current.jobId, sessionId)
    if (!('status' in gameJob) || gameJob.status !== 'running') {
      throw new CoreError('INSTANCE_UNAVAILABLE', 'Minecraft 实例未在运行，无法执行 JDWP 热替换。')
    }
    if (!current.jdwpPort) {
      return {
        ok: false,
        code: 'HOTSWAP_UNAVAILABLE',
        restartRequired: true,
        error: '当前运行实例未启用 JDWP 端口；请停止并重新启动 Minecraft 客户端后即可使用热替换。'
      }
    }
    const env = await this.toolchainProvider.status(current.projectPath)
    if (!env.java.ok || !env.java.path) {
      throw new CoreError('ENVIRONMENT_UNAVAILABLE', env.java.error || '未找到系统 JDK，无法执行 JDWP 热替换。')
    }
    const root = resolveProjectPath(current.projectPath)
    const key = pathKey(root)
    const previous = this.buildQueues.get(key) || Promise.resolve()
    let releaseQueue = () => {}
    const queued = new Promise<void>((resolve) => { releaseQueue = resolve })
    this.buildQueues.set(key, queued)
    await previous.catch(() => {})
    let releaseProject: (() => void) | undefined
    const compileStarted = Date.now() - 1000
    const compileOutput: string[] = []
    let exitCode = -1
    try {
      const leaseFile = path.join(this.paths.dataRoot, 'project-leases', `${createHash('sha256').update(key).digest('hex')}.build.lock`)
      while (!releaseProject && !this.closed) {
        try { releaseProject = acquireFileLease(leaseFile, { projectPath: root, sessionId, operation: 'hotswap' }, 'PROJECT_BUSY', '另一个 ModCrafting 后端正在构建这个工程，热替换编译已排队。') }
        catch (cause) { if (!(cause instanceof CoreError) || cause.code !== 'PROJECT_BUSY') throw cause; await delay(500) }
      }
      if (this.closed) throw new CoreError('CANCELLED', '后端已关闭，已取消热替换编译。')
      const child = await this.toolchainProvider.startGradle(root, 'classes', { onLog: (_, line) => compileOutput.push(line) })
      exitCode = await waitForChild(child)
    } finally {
      releaseProject?.()
      releaseQueue()
      if (this.buildQueues.get(key) === queued) this.buildQueues.delete(key)
    }
    if (exitCode !== 0) {
      const mapping = detectProjectMapping(root)
      const parsed = parseBuildDiagnostics(compileOutput, { mapping, projectRoot: root })
      return {
        ok: false,
        code: 'BUILD_FAILED',
        restartRequired: false,
        diagnostics: parsed.diagnostics,
        errorCount: parsed.errorCount,
        warningCount: parsed.warningCount,
        diagnosticSummary: parsed.summary,
        outputTail: compileOutput.slice(-40),
        error: `热替换前的增量编译失败（exit ${exitCode}），请先根据 diagnostics 修复编译错误。`
      }
    }
    const classes = collectCompiledClasses(root, compileStarted)
    const swapped = await hotswapViaJdwp({
      javaHome: env.java.path,
      jdwpPort: current.jdwpPort,
      classes,
      cacheDir: path.join(this.paths.dataRoot, 'hotswap')
    })
    let assetsReloaded = false
    if (swapped.ok) {
      try {
        const reloadRes = await this.reloadAssets(current.instanceId, sessionId)
        assetsReloaded = reloadRes.ok
      } catch { /* world may not be test_ready yet; Java HotSwap itself still succeeded */ }
    }
    return {
      ...swapped,
      instanceId: current.instanceId,
      jdwpPort: current.jdwpPort,
      assetsReloaded
    }
  }
  async screenshot(id?: string, requestedSessionId?: string, options?: { hideObserverHud?: boolean }) {
    const sessionId = this.sessionId(requestedSessionId)
    const query = options?.hideObserverHud ? '?clean=1' : ''
    const response = await bridgeRequest(await this.readyDiscovery(this.instance(id, sessionId)), 'GET', `/v1/screenshot${query}`)
    this.recordFilmScreenshot(sessionId, response)
    return response
  }

  private recordFilmScreenshot(sessionId: string, response: BridgeResult): void {
    try {
      const base64 = typeof response?.data?.base64 === 'string' ? response.data.base64 : ''
      if (!response.ok || !base64 || !base64.startsWith('iVBORw0KGgo') || base64.length > 3_000_000) return
      const image = `data:image/png;base64,${base64}`
      this.recordFilmScene(sessionId, {
        kind: 'game',
        title: 'Minecraft 实机 · 截图',
        subtitle: '实机画面（相同画面自动去重）',
        module: 'game',
        data: {
          frames: [{ file: 'screenshot.png', path: image, sourceIndex: 0, tMs: 0, atMs: 0 }],
          durationMs: 2000, totalFrames: 1, captureMode: 'screenshot',
          skipped: { static: 0, startup: 0, idleMs: 0 }, note: '实机截图'
        },
        dedupeKey: 'game:screenshot',
        signature: createHash('sha256').update(base64).digest('hex'),
        durationMs: 2000
      })
    } catch { /* film recording is best-effort */ }
  }
  async captureSequence(options: { mode?: 'live' | 'ticks' | 'frames'; frames?: number; intervalMs?: number; preRoll?: number; triggerCommands?: string[]; tickRate?: number; durationMs?: number; maxFrames?: number; scale?: number; format?: 'jpg' | 'png'; readback?: 'auto' | 'screenshot' | 'pbo'; view?: 'main' | 'follow' | 'topdown'; hideObserverHud?: boolean; label?: string } = {}, id?: string, requestedSessionId?: string) {
    const sessionId = this.sessionId(requestedSessionId)
    const current = this.instance(id, sessionId)
    const mode = options.mode === 'ticks' || options.mode === 'frames' ? options.mode : 'live'
    if (mode !== 'live') {
      const running = (this.jobs.list(sessionId) as unknown as JobSnapshot[]).find((job) => job.kind === 'game_test' && job.status === 'running')
      if (running) {
        throw new CoreError('TEST_IN_PROGRESS', mode === 'ticks'
          ? '有游戏测试正在运行；请等它结束后再按 tick 抓帧，避免测试中途状态变化。'
          : '有游戏测试正在运行；请等它结束后再进行全帧录制，避免测试中途状态变化。')
      }
      const triggerCommands = Array.isArray(options.triggerCommands)
        ? options.triggerCommands.map((value) => String(value).trim()).filter((value) => value.length > 0).slice(0, 8)
        : []
      await this.requireGameReady(current, sessionId)
      const discovery = await this.readyDiscovery(current)
      await this.ensureAiControl(current, discovery)
      if (mode === 'ticks') {
        const frames = Math.max(2, Math.min(120, Math.floor(options.frames ?? 20)))
        const preRoll = Math.max(0, Math.min(3, Math.floor(options.preRoll ?? 1)))
        const tickRate = typeof options.tickRate === 'number' && Number.isFinite(options.tickRate)
          ? Math.max(1, Math.min(20, options.tickRate))
          : undefined
        const timeoutMs = Math.max(30_000, (frames + preRoll + 1) * 2_000 + 15_000)
        const response = this.translateControlRefusal(current, await bridgeRequest(
          discovery,
          'POST',
          '/v1/capture-sequence',
          {
            mode: 'ticks',
            frames,
            preRoll,
            hideObserverHud: options.hideObserverHud !== false,
            ...(triggerCommands.length > 0 ? { triggerCommands } : {}),
            ...(tickRate !== undefined ? { tickRate } : {}),
            ...(options.label ? { label: options.label } : {})
          },
          timeoutMs
        ))
        this.recordFilmCaptureFromResponse(sessionId, response)
        return response
      }
      const durationMs = Math.max(200, Math.min(15000, Math.floor(options.durationMs ?? 3000)))
      const maxFrames = Math.max(60, Math.min(1800, Math.floor(options.maxFrames ?? 900)))
      const scale = typeof options.scale === 'number' && Number.isFinite(options.scale) ? Math.max(0.25, Math.min(1, options.scale)) : 0.5
      const format = options.format === 'png' ? 'png' : 'jpg'
      const readback = options.readback === 'screenshot' || options.readback === 'pbo' ? options.readback : 'auto'
      const view = options.view === 'follow' || options.view === 'topdown' ? options.view : 'main'
      const response = this.translateControlRefusal(current, await bridgeRequest(
        discovery,
        'POST',
        '/v1/capture-sequence',
        {
          mode: 'frames',
          durationMs,
          maxFrames,
          scale,
          format,
          readback,
          view,
          hideObserverHud: options.hideObserverHud !== false,
          ...(triggerCommands.length > 0 ? { triggerCommands } : {}),
          ...(options.label ? { label: options.label } : {})
        },
        durationMs + 30_000
      ))
      this.recordFilmCaptureFromResponse(sessionId, response)
      return response
    }
    const frames = Math.max(2, Math.min(24, Math.floor(options.frames ?? 8)))
    const intervalMs = Math.max(150, Math.min(3000, Math.floor(options.intervalMs ?? 500)))
    const timeoutMs = Math.max(20_000, frames * intervalMs + 15_000)
    const response = await bridgeRequest(
      await this.readyDiscovery(current),
      'POST',
      '/v1/capture-sequence',
      { mode: 'live', frames, intervalMs, hideObserverHud: options.hideObserverHud !== false, ...(options.label ? { label: options.label } : {}) },
      timeoutMs
    )
    this.recordFilmCaptureFromResponse(sessionId, response)
    return response
  }

  private recordFilmCaptureFromResponse(sessionId: string, response: BridgeResult): void {
    try {
      const directory = response?.data && typeof response.data.directory === 'string' ? response.data.directory : ''
      if (response?.ok && directory) this.recordFilmGameCapture(sessionId, directory)
    } catch { /* film recording is best-effort */ }
  }

  /** Estimated length of a live test plus a short settle margin, used to size its capture window. */
  private estimateTestCaptureMs(spec: GameTestSpec): number {
    let ms = 700
    for (const action of spec.actions ?? []) {
      const record = action as { type?: string; ms?: number }
      if (record.type === 'wait') ms += Math.max(0, Math.min(30_000, Number(record.ms) || 0))
      else ms += 180
    }
    ms += ((spec.setup?.length ?? 0) + (spec.cleanup?.length ?? 0)) * 150 + (spec.assertions?.length ?? 0) * 80
    return Math.max(1200, Math.min(12_000, Math.round(ms + 600)))
  }

  /** Fire an Observer frames-mode capture window without blocking the test; resolves with its response. */
  private startTestCaptureWindow(current: GameInstance, sessionId: string, spec: GameTestSpec, options?: { scale?: number; label?: string; minDurationMs?: number }): Promise<BridgeResult | undefined> {
    const durationMs = Math.max(options?.minDurationMs ?? 1200, this.estimateTestCaptureMs(spec))
    return (async () => {
      try {
        const discovery = await this.readyDiscovery(current)
        await this.ensureAiControl(current, discovery)
        return await bridgeRequest(discovery, 'POST', '/v1/capture-sequence', {
          mode: 'frames',
          durationMs,
          maxFrames: Math.max(120, Math.min(1800, Math.ceil((durationMs / 1000) * 30))),
          scale: options?.scale ?? 1,
          format: 'jpg',
          readback: 'auto',
          view: 'main',
          hideObserverHud: true,
          label: options?.label || 'test'
        }, durationMs + 30_000)
      } catch { return undefined }
    })()
  }

  /**
   * Extended, real in-game verification demo recorded right after a live test's
   * assertions finish: puts the tested item in hand, performs use/attack and
   * camera sweep, opens the real inventory UI, places a real saved project build
   * block-by-block in front of the camera and orbits it — all captured by Observer.
   * Never fakes frames; never changes the verdict of the assertion report.
   */
  private async runFilmShowcaseDemo(
    current: GameInstance,
    sessionId: string,
    spec: GameTestSpec,
    job: { cancelled: () => boolean }
  ): Promise<{ directory?: string; steps: number; checks: string[]; subtitle?: string }> {
    let subtitle: string | undefined
    const out: { directory?: string; steps: number; checks: string[] } = { steps: 0, checks: [] }
    try {
      if (job.cancelled() || this.controlStates.get(current.instanceId)?.mode === 'manual') return out
      const itemId = typeof spec.subject?.id === 'string' && spec.subject.id.includes(':') ? spec.subject.id : undefined
      // Read real saved builds for this project (if any).
      const builds: ShowcaseBuildInput[] = []
      const projectPath = current.projectPath
      if (projectPath) {
        try {
          for (const buildId of listFilmBuildIds(projectPath).slice(0, 2)) {
            try {
              const replay = readFilmBuildReplay(projectPath, buildId)
              builds.push({
                buildId: replay.buildId,
                size: replay.size,
                blockCount: replay.blockCount,
                palette: replay.palette as unknown as ShowcaseBuildInput['palette'],
                blocks: replay.blocks,
                ...(replay.ops ? { ops: replay.ops } : {}),
                ...(replay.symbols ? { symbols: replay.symbols } : {})
              })
            } catch { /* skip unreadable build */ }
          }
        } catch { /* project has no builds */ }
      }

      // Snapshot player position via real Observer endpoint.
      const discovery = await this.readyDiscovery(current)
      await this.ensureAiControl(current, discovery)
      const snap = await bridgeRequest(discovery, 'POST', '/v2/snapshot', { blocks: [], entityRadius: 8, includeRecipes: false, includeTraces: false, traceLimit: 0 })
      const player = snap.data?.player as { x?: number; y?: number; z?: number } | undefined
      const pos = { x: Number(player?.x) || 0, y: Number(player?.y) || 100, z: Number(player?.z) || 0 }

      const steps = buildShowcaseSteps({ itemId, builds, durationMs: 14_000 }, pos)
      const durationMs = estimateShowcaseMs(steps)
      out.steps = steps.length
      const capturePromise = (async (): Promise<BridgeResult | undefined> => {
        try {
          return await bridgeRequest(discovery, 'POST', '/v1/capture-sequence', {
            mode: 'frames',
            durationMs: Math.min(22_000, durationMs + 1500),
            maxFrames: Math.max(240, Math.min(1200, Math.ceil(durationMs / 1000 * 25))),
            scale: 1,
            format: 'jpg',
            readback: 'auto',
            view: 'main',
            hideObserverHud: true,
            label: 'film-showcase'
          }, Math.min(22_000, durationMs + 1500) + 30_000)
        } catch { return undefined }
      })()

      for (const step of steps) {
        if (job.cancelled()) break
        if (step.kind === 'command' && step.command) {
          await bridgeRequest(discovery, 'POST', '/v2/command', { command: step.command }).catch(() => undefined)
        } else if (step.kind === 'input' && step.action) {
          await bridgeRequest(discovery, 'POST', '/v1/input', { action: step.action, ...(step.args || {}) }).catch(() => undefined)
        } else if (step.kind === 'wait') {
          await new Promise((resolve) => setTimeout(resolve, Math.max(0, step.ms || 0)))
        }
      }

      // Real verification after the showcase: item is present in inventory (if not opened/dropped) or blocks exist.
      try {
        const verifySnapshot = await bridgeRequest(discovery, 'POST', '/v2/snapshot', { blocks: [], entityRadius: 8, includeRecipes: false, includeTraces: false, traceLimit: 0 })
        const playerAfter = verifySnapshot.data?.player as { inventory?: Array<{ id?: string; count?: number }> } | undefined
        if (itemId && Array.isArray(playerAfter?.inventory) && playerAfter.inventory.some((entry) => entry?.id === itemId)) {
          out.checks.push(`实机背包核验通过：包含 ${itemId}`)
        }
      } catch { /* best-effort extra check */ }

      const capture = await Promise.race([
        capturePromise,
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), Math.min(22_000, durationMs + 1500) + 15_000))
      ])
      if (capture?.ok && typeof capture.data?.directory === 'string') {
        out.directory = capture.data.directory
        const tagSummary = [...new Set(steps.map((s) => s.tag))].join(' · ')
        subtitle = tagSummary
      }

      // Close any leftover screen so subsequent user/automated flows start clean.
      try {
        await bridgeRequest(discovery, 'POST', '/v1/input', { action: 'key_press', key: 'escape', durationMs: 80 })
      } catch { /* ignore */ }
    } catch {
      // Showcase recording must never break a passing test.
    }
    return { ...out, ...(subtitle ? { subtitle } : {}) }
  }

  async compareCaptures(options: { baselineDirectory: string; candidateDirectory: string; tolerance?: number }, id?: string, requestedSessionId?: string) {
    const sessionId = this.sessionId(requestedSessionId)
    const current = this.instance(id, sessionId)
    const baselineDirectory = typeof options?.baselineDirectory === 'string' ? options.baselineDirectory.trim() : ''
    const candidateDirectory = typeof options?.candidateDirectory === 'string' ? options.candidateDirectory.trim() : ''
    if (!baselineDirectory || !candidateDirectory) {
      throw new CoreError('INVALID_ARGUMENT', 'compareCaptures 需要 baselineDirectory 和 candidateDirectory（均为 modcrafting-shots 下的 seq-* 目录）。')
    }
    const tolerance = typeof options.tolerance === 'number' && Number.isFinite(options.tolerance) ? Math.max(0, Math.min(64, options.tolerance)) : undefined
    return bridgeRequest(await this.readyDiscovery(current), 'POST', '/v1/capture-compare', {
      baselineDirectory,
      candidateDirectory,
      ...(tolerance !== undefined ? { tolerance } : {})
    }, 15_000)
  }
  private async action(current: GameInstance, action: GameAction) {
    if (action.type === 'wait') { await new Promise((resolve) => setTimeout(resolve, action.ms)); return { ok: true, data: {} } }
    const discovery = await this.readyDiscovery(current)
    if (action.type === 'input') return bridgeRequest(discovery, 'POST', '/v1/input', { ...(action.args || {}), action: action.action })
    const call = await bridgeRequest(discovery, 'POST', '/v2/command', { command: action.command })
    return { ok: call.ok && call.data.executed === true, data: call.data }
  }
  startTest(raw: unknown, id?: string, requestedSessionId?: string, options?: { mode?: 'auto' | 'live' | 'headless'; projectPath?: string }) {
    const parsed = validateGameTestSpec(raw)
    if ('error' in parsed) throw new CoreError(parsed.code, parsed.error)
    const sessionId = this.sessionId(requestedSessionId)
    const mode = options?.mode ?? 'live'
    const liveInstance = this.liveInstance(id, sessionId)
    if (mode === 'headless' || (mode === 'auto' && !liveInstance)) {
      const projectPath = options?.projectPath ? resolveProjectPath(options.projectPath) : this.headlessProjectPath(sessionId)
      if (projectPath) return this.startHeadlessTest(parsed.spec, sessionId, projectPath)
      if (mode === 'headless') throw new CoreError('INSTANCE_UNAVAILABLE', '无头测试需要显式 projectPath，或先为当前会话绑定工程。')
    }
    const current = this.instance(id, sessionId)
    // A resumed pre-targetId instance still knows its project; resolve from the
    // project rather than falling back to the bundled 1.21.4 target.
    const target = this.instanceTarget(current.targetId) ?? this.projectTarget(current.projectPath)
    this.assertRuntimeSupported(target)
    const minecraftVersion = target.minecraft
    // Fast failure for callers that start a test while the user holds control;
    // the in-job gate below still catches the race where takeover happens later.
    if (this.controlStates.get(current.instanceId)?.mode === 'manual') throw new CoreError('MANUAL_TAKEOVER_ACTIVE', '用户已手动接管游戏，请先交还 AI 控制。')
    const runningLiveTest = (this.jobs.list(sessionId) as unknown as JobSnapshot[]).find((job) => job.kind === 'game_test' && job.status === 'running')
    if (runningLiveTest) throw new CoreError('TEST_IN_PROGRESS', '当前会话已有一个游戏测试在运行；请等待它结束或停止后再启动新测试。')
    const jobId = this.jobs.start('game_test', async (job) => {
      try {
        return await this.runLiveGameTest(parsed.spec, current, job, minecraftVersion, sessionId, { showcase: Boolean(requestedSessionId) })
      } finally {
        this.notifyJobSettled(job.id, sessionId)
      }
    }, sessionId)
    this.sessions.update(sessionId, { phase: '正在验证游戏效果', currentModule: 'tests', recommendedModules: ['tests'] })
    this.syncSession(sessionId)
    try {
      const snap = this.jobs.status(jobId, sessionId)
      if ('status' in snap) this.emit({ type: 'job_status', sessionId, job: snap as JobSnapshot })
      this.emit({ type: 'session_updated', sessionId, session: this.sessions.read(sessionId) })
    } catch { /* ignore */ }
    return { ok: true, jobId, scenarioId: parsed.spec.id, mode: 'live' as const }
  }

  /**
   * Execute one live spec inside an existing job. Single and batch tests share
   * the manual-takeover gate, cleanup semantics and report persistence.
   */
  private async runLiveGameTest(spec: GameTestSpec, current: GameInstance, job: { id: string; output: string[]; cancelled: () => boolean }, minecraftVersion: string, sessionId: string, options?: { showcase?: boolean }): Promise<Record<string, unknown>> {
    const blocked = await this.waitForTestReady(current, job.cancelled)
    if (blocked) {
      const result = this.blockedTestResult(spec, blocked, job.cancelled(), minecraftVersion)
      const reportPath = await writeGameTestReport(this.paths, `${Date.now().toString(36)}-${spec.id}`, { ...result, spec, sessionId, instanceId: current.instanceId, gameDirectory: current.gameDirectory, createdAt: new Date().toISOString() }, sessionId)
      this.recordFilmTestReport(sessionId, reportPath)
      return { ...result, reportPath }
    }
    const stats: { pauses: number; pausedMs: number; since?: number; timedOut: boolean; abortedReason?: string } = { pauses: 0, pausedMs: 0, timedOut: false }
    const settlePause = () => {
      if (stats.since !== undefined) { stats.pausedMs += Date.now() - stats.since; stats.since = undefined }
      this.pausedTests.delete(current.instanceId)
    }
    /**
     * Pause before the next action/snapshot while the user holds manual
     * control. The pause is bounded: after the limit the test ends without
     * cleanup so the AI never fights the user for input.
     */
    const gate = async (): Promise<void> => {
      let unavailableSince: number | undefined
      for (;;) {
        if (job.cancelled()) {
          if (stats.since !== undefined) {
            stats.abortedReason = 'Skipped: test cancelled during manual takeover'
            throw Object.assign(new Error('测试在手动接管期间被取消。'), { testCode: 'ENVIRONMENT_UNAVAILABLE' as const })
          }
          // Plain cancellation keeps the established semantics: existing
          // snapshots and finally cleanup still run (so the world and the
          // report settle), while actions() refuses every new test action.
          return
        }
        const gameJob = this.jobs.status(current.jobId, current.sessionId)
        if (!('status' in gameJob) || gameJob.status !== 'running') {
          if (stats.since !== undefined) stats.abortedReason = 'Skipped: Minecraft exited during manual takeover'
          throw Object.assign(new Error('Minecraft 客户端已退出。'), { testCode: 'ENVIRONMENT_UNAVAILABLE' as const })
        }
        let mode: GameControlMode | undefined
        try {
          const response = await bridgeRequest(this.discovery(current), 'GET', '/v1/input-guard')
          if (response.ok && response.data && typeof response.data === 'object') {
            mode = this.recordControl(current, response.data).mode
            unavailableSince = undefined
          }
        } catch { /* bridge temporarily unavailable; retried below */ }
        if (mode === undefined) {
          unavailableSince ??= Date.now()
          if (Date.now() - unavailableSince > 10_000) {
            stats.abortedReason = 'Skipped: control state unavailable'
            throw Object.assign(new Error('无法读取游戏控制状态，测试已停止。'), { testCode: 'ENVIRONMENT_UNAVAILABLE' as const })
          }
          await delay(500)
          continue
        }
        if (mode === 'off') {
          // An AI test must never run with the guard off: in that state the
          // player's input still reaches the game and no banner is shown, even
          // though every test action is AI input. Re-activate, bounded like the
          // unreadable-state path above.
          if (await this.activateAiControl(current)) {
            mode = 'ai'
            job.output.push('游戏控制：检测到 AI 控制被关闭，已重新启用')
          } else {
            unavailableSince ??= Date.now()
            if (Date.now() - unavailableSince > 10_000) {
              stats.abortedReason = 'Skipped: AI control could not be activated'
              throw Object.assign(new Error('无法启用 AI 控制模式，测试已停止（不会在无提示、不屏蔽玩家操作的状态下继续）。'), { testCode: 'ENVIRONMENT_UNAVAILABLE' as const })
            }
            await delay(500)
            continue
          }
        }
        if (mode !== 'manual') {
          if (stats.since !== undefined) {
            stats.pausedMs += Date.now() - stats.since
            stats.since = undefined
            this.pausedTests.delete(current.instanceId)
            job.output.push(`手动接管结束，测试继续（累计暂停 ${Math.round(stats.pausedMs / 1000)} 秒）`)
          }
          return
        }
        if (stats.since === undefined) {
          stats.since = Date.now()
          stats.pauses++
          this.pausedTests.set(current.instanceId, { jobId: job.id, pauses: stats.pauses, since: stats.since })
          job.output.push('用户手动接管，测试已在下一个动作前暂停')
        }
        if (stats.pausedMs + (Date.now() - stats.since) > this.manualTakeoverLimitMs) {
          stats.timedOut = true
          stats.abortedReason = 'Skipped: manual takeover exceeded the pause limit'
          settlePause()
          throw Object.assign(new Error(`手动接管超过暂停上限（${Math.round(this.manualTakeoverLimitMs / 1000)} 秒），测试已结束且未执行清理。`), { testCode: 'MANUAL_TAKEOVER_TIMEOUT' as const })
        }
        await delay(500)
      }
    }
    const runControlled = async <T extends { ok: boolean; data: Record<string, unknown> }>(work: () => Promise<T>): Promise<T> => {
      for (let attempt = 0; attempt < 3; attempt++) {
        await gate()
        const response = await work()
        if (!response.ok && response.data.code === 'MANUAL_TAKEOVER_ACTIVE') {
          // The user took over between the gate and the write; cache it and wait.
          this.controlStates.set(current.instanceId, { mode: 'manual', since: Date.now() })
          continue
        }
        return response
      }
      await gate()
      throw new CoreError('MANUAL_TAKEOVER_ACTIVE', '用户已手动接管游戏，请先交还 AI 控制。')
    }
    // Start a real Observer frame-capture window alongside the test so the process reel
    // shows genuine in-game footage of what the test did (no fabricated frames).
    const captureWindow = job.cancelled() ? undefined : this.startTestCaptureWindow(current, sessionId, spec)
    try {
      const report = await executeGameTest(spec, {
        snapshot: (snapshotSpec) => runControlled(() => this.snapshotFor(current, snapshotSpec)),
        action: (action) => runControlled(() => this.action(current, action)),
        cancelled: job.cancelled,
        aborted: () => stats.abortedReason
      }, this.version, 'live', minecraftVersion)
      settlePause()
      const annotated = stats.pauses > 0 || stats.timedOut
        ? { ...report, manualTakeover: { pauses: stats.pauses, pausedMs: Math.round(stats.pausedMs), timedOut: stats.timedOut, limitMs: this.manualTakeoverLimitMs } }
        : report
      let captureDirectory: string | undefined
      if (captureWindow) {
        const waitMs = this.estimateTestCaptureMs(spec) + 8000
        const capture = await Promise.race([captureWindow, delay(waitMs).then(() => undefined as BridgeResult | undefined)])
        if (capture?.ok && typeof capture.data?.directory === 'string') captureDirectory = capture.data.directory
      }
      const reportPath = await writeGameTestReport(this.paths, `${Date.now().toString(36)}-${spec.id}`, { ...annotated, spec, sessionId, instanceId: current.instanceId, gameDirectory: current.gameDirectory, createdAt: new Date().toISOString() }, sessionId)
      this.recordFilmTestReport(sessionId, reportPath, undefined, captureDirectory)
      // Extended real in-game showcase after assertion success: produces a `game` scene right after `test` and before `report`.
      if (annotated.verdict === 'PASS' && options?.showcase === true && !job.cancelled() && this.filmSessionActive(sessionId)) {
        const prevPhase = this.sessions.read(sessionId).phase
        try {
          this.sessions.update(sessionId, { phase: '扩展实机验证与场景展示', currentModule: 'game', recommendedModules: ['game', 'tests'] })
          this.emit({ type: 'session_updated', sessionId, session: this.sessions.read(sessionId) })
          const showcase = await this.runFilmShowcaseDemo(current, sessionId, spec, job)
          if (showcase.directory) {
            const gameScene = this.recordFilmGameCapture(sessionId, showcase.directory, {
              maxDurationMs: 15_000,
              maxFrames: 260,
              title: `实机验证展示 · ${spec.id}`,
              subtitle: showcase.subtitle || '手持交互 · 背包详情 · 场景搭建',
              checks: showcase.checks
            })

          }
        } finally {
          try {
            this.sessions.update(sessionId, { phase: prevPhase || '正在验证游戏效果' })
            this.emit({ type: 'session_updated', sessionId, session: this.sessions.read(sessionId) })
          } catch { /* best-effort */ }
        }
      }
      return { ...annotated, reportPath }
    } finally {
      settlePause()
    }
  }

  /**
   * Run several specs in one job and return one compact table. The live lane
   * runs them back-to-back in the same test world; the headless lane gives all
   * specs to one harness JVM, so only the first run pays the Gradle setup cost.
   */
  startTestBatch(rawSpecs: unknown[], id?: string, requestedSessionId?: string, options?: { mode?: 'auto' | 'live' | 'headless'; projectPath?: string }) {
    if (!Array.isArray(rawSpecs) || rawSpecs.length === 0) throw new CoreError('INVALID_SPEC', '批量测试至少需要 1 个场景。')
    if (rawSpecs.length > MAX_BATCH_TESTS) throw new CoreError('INVALID_SPEC', `一次最多运行 ${MAX_BATCH_TESTS} 个场景；请按功能拆分。`)
    const specs = rawSpecs.map((raw, index) => {
      const parsed = validateGameTestSpec(raw)
      if ('error' in parsed) throw new CoreError(parsed.code, `第 ${index + 1} 个场景：${parsed.error}`)
      return parsed.spec
    })
    const sessionId = this.sessionId(requestedSessionId)
    const mode = options?.mode ?? 'auto'
    const liveInstance = this.liveInstance(id, sessionId)
    if (mode === 'headless' || (mode === 'auto' && !liveInstance)) {
      const projectPath = options?.projectPath ? resolveProjectPath(options.projectPath) : this.headlessProjectPath(sessionId)
      if (projectPath) return this.startHeadlessBatch(specs, sessionId, projectPath)
      if (mode === 'headless') throw new CoreError('INSTANCE_UNAVAILABLE', '无头测试需要显式 projectPath，或先为当前会话绑定工程。')
    }
    const current = this.instance(id, sessionId)
    const target = this.instanceTarget(current.targetId) ?? this.projectTarget(current.projectPath)
    this.assertRuntimeSupported(target)
    const minecraftVersion = target.minecraft
    if (this.controlStates.get(current.instanceId)?.mode === 'manual') throw new CoreError('MANUAL_TAKEOVER_ACTIVE', '用户已手动接管游戏，请先交还 AI 控制。')
    const runningLiveTest = (this.jobs.list(sessionId) as unknown as JobSnapshot[]).find((job) => job.kind === 'game_test' && job.status === 'running')
    if (runningLiveTest) throw new CoreError('TEST_IN_PROGRESS', '当前会话已有一个游戏测试在运行；请等待它结束或停止后再启动新测试。')
    const jobId = this.jobs.start('game_test', async (job) => {
      try {
        const full: Array<Record<string, unknown>> = []
        const skipped: string[] = []
        let index = 0
        while (index < specs.length) {
          if (job.cancelled()) break
          const result = await this.runLiveGameTest(specs[index], current, job, minecraftVersion, sessionId, { showcase: false })
          full.push(result)
          index++
          // A blocked test world cannot become ready for the next spec in the
          // same batch; stop instead of repeating the same environment failure.
          if ('preparation' in result) break
        }
        while (index < specs.length) skipped.push(specs[index++].id)
        const summary = summarizeBatch(full, skipped)
        const reportPath = await writeGameTestReport(this.paths, `${Date.now().toString(36)}-batch`, {
          mode: 'live', ...summary, results: full.map((result, position) => ({ ...result, spec: specs[position] })), skipped, sessionId,
          instanceId: current.instanceId, gameDirectory: current.gameDirectory, createdAt: new Date().toISOString()
        }, sessionId)
        return { ...summary, mode: 'live' as const, reportPath, instanceId: current.instanceId }
      } finally {
        this.notifyJobSettled(job.id, sessionId)
      }
    }, sessionId)
    this.sessions.update(sessionId, { phase: '正在验证批量游戏测试', currentModule: 'tests', recommendedModules: ['tests'] })
    this.syncSession(sessionId)
    try {
      const snap = this.jobs.status(jobId, sessionId)
      if ('status' in snap) this.emit({ type: 'job_status', sessionId, job: snap as JobSnapshot })
      this.emit({ type: 'session_updated', sessionId, session: this.sessions.read(sessionId) })
    } catch { /* ignore */ }
    return { ok: true, jobId, mode: 'live' as const, count: specs.length, scenarioIds: specs.map((spec) => spec.id) }
  }

  private startHeadlessBatch(specs: GameTestSpec[], sessionId: string, projectPath: string) {
    const root = resolveProjectPath(projectPath)
    const target = this.projectTarget(root)
    if ((target.loader !== 'fabric' && target.loader !== 'neoforge') || target.minecraft !== FABRIC_TARGET.minecraft) {
      throw new CoreError('CAPABILITY_UNAVAILABLE', `无头测试目前支持 fabric@${FABRIC_TARGET.minecraft} 与 neoforge@${FABRIC_TARGET.minecraft}；当前目标是 ${target.id}。`)
    }
    const ineligible = specs.flatMap((spec) => headlessIneligibility(spec).map((reason) => `${spec.id}: ${reason}`))
    if (ineligible.length) {
      throw new CoreError('CAPABILITY_UNAVAILABLE', `这个批量测试包含需要实时游戏画面或客户端输入的用例，不能用无头测试：${ineligible.join('；')}。请先启动 Minecraft，再用 mode="live" 运行。`)
    }
    this.bindProjectPath(sessionId, root)
    let harnessTask = 'runGameTest'
    try { harnessTask = ensureHeadlessHarness(root).task }
    catch (cause) {
      if (cause instanceof HeadlessError) throw new CoreError(cause.code, cause.message)
      throw cause
    }
    const key = process.platform === 'win32' ? root.toLowerCase() : root
    if (this.headlessProjects.has(key)) throw new CoreError('TEST_IN_PROGRESS', '这个工程已有一个无头测试在运行；请等它结束后再启动下一个。')
    this.headlessProjects.add(key)
    try { writeHeadlessBatchPlan(root, specs) }
    catch (cause) { this.headlessProjects.delete(key); throw cause }
    const reportPath = headlessReportPath(root), minecraftVersion = target.minecraft
    const jobId = this.jobs.start('game_test', async (job) => {
      try {
        const child = await this.toolchainProvider.startGradle(root, harnessTask, {
          onLog: (_, line) => {
            job.output.push(line)
            this.emit({ type: 'job_log', sessionId, jobId: job.id, stream: 'test', chunk: line })
          }
        })
        job.setChild(child)
        const exitCode = await waitForChild(child)
        if (job.cancelled()) return { ok: false, code: 'CANCELLED', mode: 'headless', exitCode }
        const raw = existsSync(reportPath) ? readFileSync(reportPath, 'utf8') : undefined
        const evaluated = evaluateHeadlessBatchReport(specs, raw, { version: this.version, minecraftVersion })
        const summary = summarizeBatch(evaluated.results)
        const written = await writeGameTestReport(this.paths, `${Date.now().toString(36)}-batch`, {
          mode: 'headless', ...summary, results: evaluated.results.map((result, index) => ({ ...result, spec: specs[index] })),
          sessionId, targetId: target.id, projectPath: root, buildExitCode: exitCode, createdAt: new Date().toISOString()
        }, sessionId)
        this.recordFilmTestReport(sessionId, written)
        return { ...summary, mode: 'headless' as const, reportPath: written, projectPath: root, buildExitCode: exitCode }
      } catch (cause) {
        const evaluated = evaluateHeadlessBatchReport(specs, undefined, { version: this.version, minecraftVersion })
        const summary = summarizeBatch(evaluated.results)
        const written = await writeGameTestReport(this.paths, `${Date.now().toString(36)}-batch`, {
          mode: 'headless', ...summary, results: evaluated.results.map((result, index) => ({ ...result, spec: specs[index] })),
          sessionId, targetId: target.id, projectPath: root, harnessError: String(cause), createdAt: new Date().toISOString()
        }, sessionId)
        this.recordFilmTestReport(sessionId, written)
        return { ...summary, mode: 'headless' as const, reportPath: written, projectPath: root, harnessError: String(cause) }
      } finally {
        this.headlessProjects.delete(key)
        this.notifyJobSettled(job.id, sessionId)
      }
    }, sessionId)
    this.sessions.update(sessionId, { phase: '正在运行批量无头游戏测试', currentModule: 'tests', recommendedModules: ['tests'] })
    this.syncSession(sessionId)
    try {
      const snap = this.jobs.status(jobId, sessionId)
      if ('status' in snap) this.emit({ type: 'job_status', sessionId, job: snap as JobSnapshot })
      this.emit({ type: 'session_updated', sessionId, session: this.sessions.read(sessionId) })
    } catch { /* ignore */ }
    return { ok: true, jobId, mode: 'headless' as const, projectPath: root, targetId: target.id, count: specs.length, scenarioIds: specs.map((spec) => spec.id) }
  }

  /** A client whose launch job is still running; a stopped instance must not win auto mode. */
  private liveInstance(id: string | undefined, sessionId: string): GameInstance | undefined {
    return [...this.instances.values()].find((value) => {
      if (value.sessionId !== sessionId || (id && value.instanceId !== id)) return false
      const job = this.jobs.status(value.jobId, sessionId)
      return 'status' in job && job.status === 'running'
    })
  }
  /** Whether a running live client exists for the session; auto mode uses this to pick a lane. */
  hasLiveInstance(id?: string, requestedSessionId?: string): boolean {
    const sessionId = this.sessionId(requestedSessionId)
    return Boolean(this.liveInstance(id, sessionId))
  }
  private headlessProjectPath(sessionId: string): string | undefined {
    try {
      const session = this.sessions.assertOwned(sessionId)
      if (session.projectPath) return session.projectPath
    } catch { /* compatibility session without a bound project */ }
    return [...this.instances.values()].filter((value) => value.sessionId === sessionId).at(-1)?.projectPath
  }
  /**
   * Run a server-verifiable spec on a disposable dedicated server. No client,
   * no window and no rendering: the generated GameTest resets the canonical
   * region, executes the spec and records fresh before/after server snapshots.
   */
  private startHeadlessTest(spec: GameTestSpec, sessionId: string, projectPath: string) {
    const root = resolveProjectPath(projectPath)
    const target = this.projectTarget(root)
    if ((target.loader !== 'fabric' && target.loader !== 'neoforge') || target.minecraft !== FABRIC_TARGET.minecraft) {
      throw new CoreError('CAPABILITY_UNAVAILABLE', `无头测试目前支持 fabric@${FABRIC_TARGET.minecraft} 与 neoforge@${FABRIC_TARGET.minecraft}；当前目标是 ${target.id}。`)
    }
    const ineligible = headlessIneligibility(spec)
    if (ineligible.length) {
      throw new CoreError('CAPABILITY_UNAVAILABLE', `这个测试需要实时游戏画面或客户端输入，不能用无头测试：${ineligible.join('；')}。请先启动 Minecraft，再用 mode="live" 运行。`)
    }
    this.bindProjectPath(sessionId, root)
    let harnessTask = 'runGameTest'
    try { harnessTask = ensureHeadlessHarness(root).task }
    catch (cause) {
      if (cause instanceof HeadlessError) throw new CoreError(cause.code, cause.message)
      throw cause
    }
    const key = process.platform === 'win32' ? root.toLowerCase() : root
    if (this.headlessProjects.has(key)) throw new CoreError('TEST_IN_PROGRESS', '这个工程已有一个无头测试在运行；请等它结束后再启动下一个。')
    this.headlessProjects.add(key)
    try { writeHeadlessPlan(root, spec) }
    catch (cause) { this.headlessProjects.delete(key); throw cause }
    const reportPath = headlessReportPath(root), minecraftVersion = target.minecraft
    const jobId = this.jobs.start('game_test', async (job) => {
      try {
        const child = await this.toolchainProvider.startGradle(root, harnessTask, {
          onLog: (_, line) => {
            job.output.push(line)
            this.emit({ type: 'job_log', sessionId, jobId: job.id, stream: 'test', chunk: line })
          }
        })
        job.setChild(child)
        const exitCode = await waitForChild(child)
        if (job.cancelled()) return { ok: false, code: 'CANCELLED', mode: 'headless', exitCode }
        const raw = existsSync(reportPath) ? readFileSync(reportPath, 'utf8') : undefined
        const result = evaluateHeadlessReport(spec, raw, { version: this.version, minecraftVersion })
        const written = await writeGameTestReport(this.paths, `${Date.now().toString(36)}-${spec.id}`, { ...result, spec, sessionId, targetId: target.id, mode: 'headless', projectPath: root, buildExitCode: exitCode, createdAt: new Date().toISOString() }, sessionId)
        this.recordFilmTestReport(sessionId, written)
        return { ...result, reportPath: written, mode: 'headless', projectPath: root, buildExitCode: exitCode }
      } catch (cause) {
        const result = evaluateHeadlessReport(spec, undefined, { version: this.version, minecraftVersion })
        const written = await writeGameTestReport(this.paths, `${Date.now().toString(36)}-${spec.id}`, { ...result, spec, sessionId, targetId: target.id, mode: 'headless', projectPath: root, harnessError: String(cause), createdAt: new Date().toISOString() }, sessionId)
        this.recordFilmTestReport(sessionId, written)
        return { ...result, reportPath: written, mode: 'headless', projectPath: root, harnessError: String(cause) }
      } finally {
        this.headlessProjects.delete(key)
        this.notifyJobSettled(job.id, sessionId)
      }
    }, sessionId)
    this.sessions.update(sessionId, { phase: '正在运行无头游戏测试', currentModule: 'tests', recommendedModules: ['tests'] })
    this.syncSession(sessionId)
    try {
      const snap = this.jobs.status(jobId, sessionId)
      if ('status' in snap) this.emit({ type: 'job_status', sessionId, job: snap as JobSnapshot })
      this.emit({ type: 'session_updated', sessionId, session: this.sessions.read(sessionId) })
    } catch { /* ignore */ }
    return { ok: true, jobId, mode: 'headless' as const, projectPath: root, targetId: target.id, scenarioId: spec.id }
  }
  jobStatus(id: string, requestedSessionId?: string): JobSnapshot | CoreFailure {
    if (this.closed) {
      const value = this.jobs.status(id, requestedSessionId)
      if ('status' in value) return value as JobSnapshot
      if (requestedSessionId) {
        try {
          const saved = this.sessions.read(requestedSessionId).jobs.find((row) => row.id === id)
          if (saved) return saved
        } catch { /* ignore */ }
      }
      return value as CoreFailure
    }
    if (requestedSessionId) {
      const storedSession = this.sessions.read(requestedSessionId)
      if (storedSession.status === 'ended') return storedSession.jobs.find((row) => row.id === id) || { ok: false, code: 'JOB_NOT_FOUND', error: '这个已结束任务中没有该作业。' }
    }
    const sessionId = this.sessionId(requestedSessionId)
    const value = this.jobs.status(id, sessionId)
    if ('status' in value) { this.syncSession(sessionId); return value as JobSnapshot }
    if (value.code === 'JOB_NOT_OWNED') return { ok: false, code: 'JOB_NOT_OWNED', error: '这个任务属于其他会话。' }
    const saved = this.sessions.read(sessionId).jobs.find((row) => row.id === id)
    return saved || value as CoreFailure
  }
  /**
   * Block server-side until a job settles or the caller's deadline passes.
   *
   * Model hosts otherwise poll this through many separate tool turns; each poll
   * is an inference round trip and repeatedly copies the same status into context.
   * The loop reads the live manager directly, so a wait does not persist a session
   * file every few hundred milliseconds.
   */
  async waitForJob(id: string, requestedSessionId?: string, timeoutMs = 0): Promise<JobSnapshot | CoreFailure> {
    const sessionId = this.sessionId(requestedSessionId)
    const initial = this.jobStatus(id, sessionId)
    if (!('status' in initial) || TERMINAL_JOB_STATUSES.has(initial.status)) return initial
    const deadline = Date.now() + Math.max(0, Math.min(timeoutMs, MAX_WAIT_MS))
    while (Date.now() < deadline) {
      await delay(Math.min(250, Math.max(25, deadline - Date.now())))
      const live = this.jobs.status(id, sessionId)
      if (!('status' in live)) return this.jobStatus(id, sessionId)
      if (TERMINAL_JOB_STATUSES.has(String(live.status))) return this.jobStatus(id, sessionId)
    }
    return this.jobStatus(id, sessionId)
  }
  /**
   * Block until the instance can run tests, fails preparation, or the game job
   * exits. Returns the same status shape as runtimeStatus, including the full
   * preparation detail when the caller wants a diagnosis.
   */
  async waitForRuntime(id?: string, requestedSessionId?: string, timeoutMs = 0): Promise<GameRuntimeStatus> {
    const sessionId = this.sessionId(requestedSessionId)
    const current = this.instance(id, sessionId)
    const deadline = Date.now() + Math.max(0, Math.min(timeoutMs, MAX_WAIT_MS))
    let status = await this.runtimeStatus(current.instanceId, sessionId)
    const stopped = (value: GameRuntimeStatus) => value.canRunTests || value.preparation.phase === 'failed' || !('status' in value.job) || value.job.status !== 'running'
    while (!stopped(status) && Date.now() < deadline) {
      await delay(Math.min(250, Math.max(25, deadline - Date.now())))
      status = await this.runtimeStatus(current.instanceId, sessionId)
    }
    return status
  }
  state(requestedSessionId?: string): CoreRuntimeState {
    const stored = requestedSessionId ? this.sessions.read(requestedSessionId) : undefined
    const sessionId = stored?.status === 'ended' ? stored.sessionId : this.sessionId(requestedSessionId)
    if (stored?.status !== 'ended') this.syncSession(sessionId)
    const session = this.sessions.read(sessionId)
    const live = session.status === 'ended' ? [] : this.jobs.list(sessionId) as JobSnapshot[]
    const byId = new Map(session.jobs.map((job) => [job.id, job]))
    for (const job of live) byId.set(job.id, job)
    const instances = new Map(session.instances.map((instance) => [instance.instanceId, instance]))
    for (const instance of this.instances.values()) if (instance.sessionId === sessionId) instances.set(instance.instanceId, { ...instance })
    return { contractVersion: 1, backendId: this.sessions.backendId, sessionId, sessions: this.sessions.list(), events: this.events(sessionId), workspaceMembers: this.workspaceMembers(sessionId), jobs: [...byId.values()], instances: [...instances.values()], ...(filmSummary(this.paths, sessionId) ? { film: filmSummary(this.paths, sessionId) } : {}) }
  }
  /** Ownership-free session list for the offline workbench viewer; never creates a compatibility session. */
  listSessions(): TaskSession[] {
    return this.sessions.list()
  }
  /**
   * Ownership-free, read-only snapshot of a persisted session for the offline
   * workbench viewer after the live MCP backend exits. Reads the session record
   * directly instead of syncing in-memory jobs, so it never writes session files
   * or acquires the session lease.
   */
  readState(sessionId: string): CoreRuntimeState {
    const session = this.sessions.read(sessionId)
    return {
      contractVersion: 1,
      backendId: this.sessions.backendId,
      sessionId: session.sessionId,
      sessions: this.sessions.list(),
      events: this.events(sessionId),
      workspaceMembers: this.workspaceMembers(sessionId),
      jobs: session.jobs,
      instances: session.instances,
      ...(filmSummary(this.paths, sessionId) ? { film: filmSummary(this.paths, sessionId) } : {})
    }
  }

  /**
   * Read the source-lens state. The browser calls this for the selected session
   * and the offline viewer calls it without taking a lease.
   */
  readSourceJourney(sessionId: string): SourceJourneyState {
    this.sessions.read(sessionId)
    return this.sessions.readSourceJourney(sessionId)
  }

  /**
   * Record an exact (`tool`) or coarse (`api`) look. Repeated identical looks
   * refresh the newest entry instead of filling the trail with duplicates.
   */
  recordSourceLook(sessionId: string, input: { via: 'tool' | 'api'; target: SourceSpotRef; reason?: string }): SourceJourneyState {
    const id = this.sessionId(sessionId)
    const state = this.sessions.readSourceJourney(id)
    const target = cleanSourceSpot(input.target)
    const reason = cleanSourceText(input.reason, 400)
    const look: SourceLook = { id: randomUUID(), at: new Date().toISOString(), via: input.via, target, ...(reason ? { reason } : {}) }
    const last = state.looks.at(-1)
    if (last && last.via === look.via && sourceSpotKey(last.target) === sourceSpotKey(look.target) && last.reason === look.reason) {
      state.looks[state.looks.length - 1] = look
    } else {
      state.looks.push(look)
      if (state.looks.length > 160) state.looks = state.looks.slice(-160)
    }
    const committed = this.commitSourceJourney(id, state)
    if (input.via === 'tool') this.recordFilmSource(id, { target, ...(reason ? { reason } : {}) })
    return committed
  }

  createSourceChange(sessionId: string, input: {
    title: string
    current: string
    desired: string
    target?: SourceSpotRef
    modFiles?: string[]
    status?: SourceChangeStatus
    verificationJobId?: string
  }): { journey: SourceJourneyState; change: SourceChange } {
    const id = this.sessionId(sessionId)
    const state = this.sessions.readSourceJourney(id)
    const now = new Date().toISOString()
    const change: SourceChange = {
      id: `chg_${randomUUID()}`,
      createdAt: now,
      updatedAt: now,
      title: requiredSourceText(input.title, 160, '标题'),
      current: requiredSourceText(input.current, 600, '现状'),
      desired: requiredSourceText(input.desired, 600, '目标'),
      ...(input.target ? { target: cleanSourceSpot(input.target) } : {}),
      modFiles: cleanModFiles(input.modFiles),
      status: cleanChangeStatus(input.status, 'planned'),
      ...(input.verificationJobId ? { verificationJobId: cleanSourceText(input.verificationJobId, 120) } : {}),
      observedFiles: []
    }
    state.changes.push(change)
    if (state.changes.length > 40) state.changes = state.changes.slice(-40)
    const journey = this.commitSourceJourney(id, state)
    this.recordFilmSource(id, {
      target: change.target ?? { kind: 'concept', label: change.title },
      change: { id: change.id, title: change.title, current: change.current, desired: change.desired, status: change.status, modFiles: change.modFiles }
    })
    return { journey, change: structuredClone(change) }
  }

  updateSourceChange(sessionId: string, changeId: string, patch: {
    title?: string
    current?: string
    desired?: string
    target?: SourceSpotRef
    modFiles?: string[]
    status?: SourceChangeStatus
    verificationJobId?: string | null
  }): { journey: SourceJourneyState; change: SourceChange } {
    const id = this.sessionId(sessionId)
    const state = this.sessions.readSourceJourney(id)
    const change = state.changes.find((row) => row.id === changeId)
    if (!change) throw new CoreError('SOURCE_CHANGE_NOT_FOUND', '找不到这张改动卡；请先用 action="change" 创建，再更新它。')
    if (patch.title !== undefined) change.title = requiredSourceText(patch.title, 160, '标题')
    if (patch.current !== undefined) change.current = requiredSourceText(patch.current, 600, '现状')
    if (patch.desired !== undefined) change.desired = requiredSourceText(patch.desired, 600, '目标')
    if (patch.target !== undefined) change.target = cleanSourceSpot(patch.target)
    if (patch.modFiles !== undefined) {
      change.modFiles = cleanModFiles(patch.modFiles)
      change.observedFiles = change.observedFiles.filter((file) => change.modFiles.includes(file.path))
    }
    if (patch.status !== undefined) change.status = cleanChangeStatus(patch.status, change.status)
    if (patch.verificationJobId !== undefined) {
      if (patch.verificationJobId === null || patch.verificationJobId === '') delete change.verificationJobId
      else change.verificationJobId = requiredSourceText(patch.verificationJobId, 120, '验证作业')
    }
    change.updatedAt = new Date().toISOString()
    const journey = this.commitSourceJourney(id, state)
    if (patch.status === 'verifying' || patch.status === 'done') {
      this.recordFilmSource(id, {
        target: change.target ?? { kind: 'concept', label: change.title },
        change: { id: change.id, title: change.title, current: change.current, desired: change.desired, status: change.status, modFiles: change.modFiles }
      })
    }
    return { journey, change: structuredClone(change) }
  }

  /**
   * The project watcher calls this after files change. Matching a listed mod
   * file is an observed fact and is kept separate from the Agent's own status.
   */
  recordSourceFileEvidence(sessionId: string, paths: readonly string[]): SourceJourneyState | undefined {
    try { this.sessions.assertOwned(sessionId) } catch { return undefined }
    const session = this.sessions.read(sessionId)
    if (session.status === 'ended') return undefined
    const state = this.sessions.readSourceJourney(sessionId)
    const normalPaths = paths.map((value) => value.replaceAll('\\', '/').replace(/^\.\//, '')).filter((value) => value && !value.split('/').includes('..') && value.toLowerCase().endsWith('.java'))
    if (normalPaths.length === 0 || state.changes.length === 0) return undefined
    const now = new Date().toISOString()
    let changed = false
    for (const change of state.changes) {
      for (const file of change.modFiles) {
        if (!normalPaths.includes(file)) continue
        const observed = change.observedFiles.find((row) => row.path === file)
        if (observed) observed.at = now
        else change.observedFiles.push({ path: file, at: now })
        changed = true
      }
    }
    return changed ? this.commitSourceJourney(sessionId, state) : undefined
  }

  private commitSourceJourney(sessionId: string, state: SourceJourneyState): SourceJourneyState {
    state.revision += 1
    state.updatedAt = new Date().toISOString()
    this.sessions.writeSourceJourney(sessionId, state)
    const snapshot = structuredClone(state)
    this.emit({ type: 'source_updated', sessionId, journey: snapshot })
    return snapshot
  }

  /** Append one event to a session's collaboration feed. Persisted on disk (newest 200 kept). */
  recordEvent(sessionId: string, input: { source: SessionEventSource; kind: string; summary: string; operation?: string }): SessionEvent {
    this.sessions.read(sessionId)
    const event: SessionEvent = { eventId: randomUUID(), at: new Date().toISOString(), ...input }
    const persisted = this.sessions.appendEvent(sessionId, event)
    this.sessionEvents.set(sessionId, persisted)
    this.emit({ type: 'activity', sessionId, entry: structuredClone(event) })
    return structuredClone(event)
  }

  addUserFeedback(sessionId: string, input: { kind: UserFeedbackKind; panel: string; targetPath?: string; summary: string; detail?: string }, options: { recordFeed?: boolean } = {}): UserFeedbackItem {
    const item = this.sessions.addUserFeedback(sessionId, input)
    this.emit({ type: 'feedback_added', sessionId, item: structuredClone(item) })
    if (options.recordFeed !== false) {
      this.recordEvent(sessionId, { source: 'browser', kind: `feedback.${input.kind}`, operation: input.kind, summary: `用户反馈（${input.panel}）· ${item.summary}` })
    }
    return item
  }

  acknowledgeUserFeedback(sessionId: string, ids?: readonly string[]): string[] {
    const acked = this.sessions.acknowledgeUserFeedback(sessionId, ids)
    if (acked.length > 0) this.emit({ type: 'feedback_acknowledged', sessionId, ids: acked })
    return acked
  }

  deleteUserFeedback(sessionId: string, ids: readonly string[]): string[] {
    const removed = this.sessions.deleteUserFeedback(sessionId, ids)
    if (removed.length > 0) this.emit({ type: 'feedback_acknowledged', sessionId, ids: removed })
    return removed
  }

  pendingUserActions(sessionId: string): UserFeedbackItem[] {
    return this.sessions.pendingUserActions(sessionId)
  }

  allUserFeedback(sessionId: string): UserFeedbackItem[] {
    return this.sessions.allUserFeedback(sessionId)
  }

  events(sessionId: string): SessionEvent[] {
    const cached = this.sessionEvents.get(sessionId)
    if (cached) return structuredClone(cached)
    const loaded = this.sessions.readEvents(sessionId)
    if (loaded.length > 0) this.sessionEvents.set(sessionId, loaded)
    return structuredClone(loaded)
  }

  /**
   * Find the active session that owns a path. Authoring tools receive a project
   * or workspace path rather than a sessionId, so this is what lets an Agent's
   * save show up in the workbench of the task that owns that folder.
   */
  sessionIdForPath(target?: string): string | undefined {
    if (!target) return undefined
    for (const session of this.sessions.list()) {
      if (session.status === 'ended') continue
      if (session.projectPath && samePath(session.projectPath, target)) return session.sessionId
      if (session.workspacePath && samePath(session.workspacePath, target)) return session.sessionId
      if (session.workspacePath && isInside(session.workspacePath, target)) return session.sessionId
    }
    return undefined
  }
  stopJob(id: string, requestedSessionId?: string) {
    const sessionId = this.sessionId(requestedSessionId), value = this.jobs.stop(id, sessionId)
    if (value.code === 'JOB_NOT_OWNED') throw new CoreError('JOB_NOT_OWNED', '不能停止其他任务会话的作业。')
    this.syncSession(sessionId)
    try {
      const snap = this.jobs.status(id, sessionId)
      if ('status' in snap) this.emit({ type: 'job_status', sessionId, job: snap as JobSnapshot })
    } catch { /* ignore */ }
    return value
  }
  close(): void {
    this.closed = true
    this.jobs.stopAll()
    for (const session of this.sessions.list()) {
      try { this.sessions.assertOwned(session.sessionId); this.syncSession(session.sessionId) } catch { /* another backend owns this session */ }
    }
    this.sessions.close()
  }

  private session(requestedSessionId?: string) {
    const sessionId = this.sessionId(requestedSessionId)
    return this.sessions.assertOwned(sessionId)
  }
  private sessionId(requestedSessionId?: string): string {
    if (requestedSessionId) {
      try { this.sessions.assertOwned(requestedSessionId); return requestedSessionId }
      catch (cause) { throw new CoreError((cause as { code?: string }).code || 'SESSION_NOT_OWNED', String(cause)) }
    }
    if (!this.compatibilitySessionId) this.compatibilitySessionId = this.sessions.create({ name: '兼容任务' }).sessionId
    return this.compatibilitySessionId
  }
  private notifyJobSettled(jobId: string, sessionId: string): void {
    setTimeout(() => {
      try {
        this.syncSession(sessionId)
        const snap = this.jobs.status(jobId, sessionId)
        if ('status' in snap) this.emit({ type: 'job_status', sessionId, job: snap as JobSnapshot })
        this.emit({ type: 'session_updated', sessionId, session: this.sessions.read(sessionId) })
      } catch { /* session ended */ }
    }, 0).unref()
  }
  private syncSession(sessionId: string): void {
    try {
      const jobs = this.jobs.list(sessionId) as JobSnapshot[]
      const instances = [...this.instances.values()].filter((value) => value.sessionId === sessionId)
      this.sessions.sync(sessionId, jobs, instances)
    } catch { /* session may have ended while a job was settling */ }
  }
  private prepareWorldCopy(gameDir: string, sessionId: string, profile: TestProfile): void {
    const saves = path.join(gameDir, 'saves'), target = path.join(saves, GAME_TEST_WORLD), markerPath = path.join(target, '.modcrafting-owner.json')
    mkdirSync(saves, { recursive: true })
    if (existsSync(target)) {
      if (lstatSync(target).isSymbolicLink()) throw new CoreError('WORLD_PATH_UNSAFE', '测试地图目录是链接，已停止以保护其他存档。')
      if (!existsSync(path.join(target, 'level.dat'))) throw new CoreError('WORLD_INVALID', '测试地图目录存在，但缺少 level.dat。')
      let marker: Record<string, unknown> = {}
      try { marker = JSON.parse(readFileSync(markerPath, 'utf8')) } catch { /* checked below */ }
      if (marker.sessionId !== sessionId) throw new CoreError('WORLD_OWNERSHIP_MISMATCH', '此目录不是当前会话创建的测试地图。请使用新的测试目录，不会覆盖现有地图。')
      return
    }
    if (profile.map.source === 'save_copy') {
      const source = profile.map.sourcePath!
      if (!path.isAbsolute(source)) throw new CoreError('SAVE_SOURCE_INVALID', '复制存档时必须提供绝对路径。')
      if (!existsSync(source)) throw new CoreError('SAVE_SOURCE_INVALID', `存档来源目录不存在：${source}`)
      const info = lstatSync(source)
      if (!info.isDirectory() || info.isSymbolicLink() || !existsSync(path.join(source, 'level.dat'))) throw new CoreError('SAVE_SOURCE_INVALID', '存档来源必须是包含 level.dat 的普通目录。')
      const staging = path.join(saves, `.${GAME_TEST_WORLD}.staging-${process.pid}-${randomUUID().slice(0, 8)}`)
      try {
        copyDirectoryNoLinks(source, staging)
        writeFileSync(path.join(staging, '.modcrafting-owner.json'), JSON.stringify({ sessionId, worldName: GAME_TEST_WORLD, copiedFrom: source, createdAt: new Date().toISOString() }, null, 2), 'utf8')
        renameSync(staging, target)
      } catch (cause) {
        try { rmSync(staging, { recursive: true, force: true }) } catch { /* ignore */ }
        throw cause
      }
    }
  }
  private writeGameOptions(gameDir: string, profile: TestProfile): void {
    const file = path.join(gameDir, 'options.txt')
    const values: Record<string, string> = {
      lang: profile.language, onboardAccessibility: 'false', narrator: '0', fullscreen: 'false',
      overrideWidth: String(profile.window.width), overrideHeight: String(profile.window.height),
      renderDistance: String(profile.renderDistance), maxFps: String(profile.maxFps),
      soundCategory_master: String(profile.volumePercent / 100), pauseOnLostFocus: 'false',
      // 1.21.2+ drops to 30 FPS after 60 s without input when Reduce FPS when=AFK (the default),
      // which throttles unattended full-frame recordings; only reduce FPS when minimized instead.
      inactivityFpsLimit: 'minimized',
      // The test world is driven by the AI; vanilla's movement tutorial toast
      // ("use W A S D to move") never completes without human input and only
      // covers the corner of every screen and capture.
      tutorialStep: 'none'
    }
    let lines: string[] = []
    try { lines = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean) } catch { /* first launch */ }
    const written = new Set<string>(), next: string[] = []
    for (const line of lines) {
      const key = line.slice(0, line.indexOf(':'))
      if (Object.hasOwn(values, key)) { if (!written.has(key)) next.push(`${key}:${values[key]}`); written.add(key) }
      else next.push(line)
    }
    for (const [key, value] of Object.entries(values)) if (!written.has(key)) next.push(`${key}:${value}`)
    writeFileSync(file, `${next.join('\n')}\n`, 'utf8')
  }
  private async prepareInstance(instance: GameInstance, profile: TestProfile, job: { output: string[]; cancelled: () => boolean }) {
    const sessionId = instance.sessionId!, deadline = Date.now() + 300_000
    if (instance.quickPlay) job.output.push('游戏准备：已有测试世界，使用 Quick Play 直接进入')
    let requested = false, lastPhase = '', transientBridgeFailures = 0
    const MAX_TRANSIENT_BRIDGE_FAILURES = 5
    const fail = (phase: string, reason: string, screen?: Record<string, unknown>, recoveryAction?: string): never => {
      const detail = { phase, blockedReason: reason, screen, recoveryAction }
      this.preparationState.set(instance.instanceId, { phase: 'failed', blockedReason: reason, screen })
      this.sessions.update(sessionId, { phase: '游戏准备未完成：' + reason, currentModule: 'game' })
      throw Object.assign(new CoreError('GAME_PREPARATION_FAILED', `${phase}: ${reason}${screen ? `（当前界面：${screen.simpleName || screen.className || screen.kind || '未知'}）` : ''}${recoveryAction ? `；建议：${recoveryAction}` : ''}`), { preparation: detail })
    }
    while (Date.now() < deadline) {
      if (job.cancelled()) return { ok: false, code: 'CANCELLED', phase: this.preparationState.get(instance.instanceId)?.phase || 'cancelled' }
      const gameJob = this.jobs.status(instance.jobId, sessionId)
      if (!('status' in gameJob) || gameJob.status !== 'running') fail('start_client', 'Minecraft 客户端已退出，尚未进入测试世界。', undefined, '查看启动日志后再决定是否重新启动。')
      const discovery = readBridgeDiscovery(instance.gameDirectory)
      if (!discovery) { this.setPreparationPhase(instance, 'waiting_bridge', job.output); await delay(1000); continue }
      const capabilities = await bridgeRequest(discovery, 'GET', '/v2/capabilities')
      if (!capabilities.ok) {
        if (capabilities.status === 0 && ++transientBridgeFailures <= MAX_TRANSIENT_BRIDGE_FAILURES) {
          await delay(1200); continue
        }
        fail('waiting_bridge', '游戏测试组件没有通过 V2 握手。', undefined, '更新完整插件包后重新启动这个会话。')
      }
      if (capabilities.data.protocolVersion !== 2) fail('waiting_bridge', '游戏测试组件没有通过 V2 握手。', undefined, '更新完整插件包后重新启动这个会话。')
      transientBridgeFailures = 0
      if (!requested) {
        // Activate the in-game guard before the world is prepared: the window
        // must never accept human input or capture the cursor while tests run.
        // A manual takeover that happened while discovery was still loading wins:
        // the late preparation job must not silently flip the guard back to AI.
        if (this.controlStates.get(instance.instanceId)?.mode !== 'manual') {
          const activated = await bridgeRequest(discovery, 'POST', '/v1/input-guard', { mode: 'ai' })
          if (!activated.ok) fail('activate_control', activated.error || String(activated.data?.error || '无法启用 AI 控制模式。'), undefined, '更新测试组件后重新启动这个会话。')
          // A manual takeover may have landed while activation was in flight; restore it
          // instead of silently overwriting the player's control choice.
          if (this.controlStates.get(instance.instanceId)?.mode === 'manual') {
            await bridgeRequest(discovery, 'POST', '/v1/input-guard', { mode: 'manual' })
            this.controlStates.set(instance.instanceId, { mode: 'manual', since: Date.now() })
            job.output.push('游戏控制：准备期间已手动接管，保持手动模式')
          } else {
            this.controlStates.set(instance.instanceId, { mode: 'ai', since: Date.now() })
            job.output.push('游戏控制：AI 模式已启用（F9 可手动接管）')
          }
        }
        const started = await bridgeRequest(discovery, 'POST', '/v2/test-preparation', { sessionId, profile, worldName: GAME_TEST_WORLD })
        if (!started.ok) fail('prepare_world', started.error || String(started.data.error || 'Observer 拒绝准备测试世界。'), undefined, '检查游戏启动日志和测试目录权限。')
        requested = true
      }
      const response = await bridgeRequest(discovery, 'GET', '/v2/test-preparation')
      if (!response.ok) {
        // World creation / integrated server bootstrap can briefly stall the client thread past 8s.
        if (response.status === 0 && ++transientBridgeFailures <= MAX_TRANSIENT_BRIDGE_FAILURES) {
          job.output.push(`游戏准备：等待主线程响应（第 ${transientBridgeFailures}/${MAX_TRANSIENT_BRIDGE_FAILURES} 次重试）`)
          await delay(1500); continue
        }
        fail('prepare_world', response.error || '无法读取游戏准备状态。', undefined, '检查 Observer V2 连接。')
      }
      transientBridgeFailures = 0
      const phase = String(response.data.phase || 'unknown_screen')
      const screen = response.data.screen && typeof response.data.screen === 'object' ? response.data.screen as Record<string, unknown> : undefined
      const reason = typeof response.data.blockedReason === 'string' ? response.data.blockedReason : undefined
      this.preparationState.set(instance.instanceId, { phase, blockedReason: reason, screen })
      if (phase !== lastPhase) {
        job.output.push(`游戏准备：${phase}${reason ? ` · ${reason}` : ''}`)
        this.sessions.update(sessionId, { phase: phase === 'test_ready' ? '测试世界已就绪' : `正在准备测试游戏：${phase}`, currentModule: phase === 'test_ready' ? 'tests' : 'game', recommendedModules: phase === 'test_ready' ? ['tests'] : ['game'] })
        lastPhase = phase
      }
      if (response.data.ready === true && phase === 'test_ready') return { ok: true, phase, sessionId, profileSnapshot: profile }
      if (response.data.failed === true || phase === 'failed' || phase === 'unknown_screen') fail(phase, reason || '游戏停在无法识别的界面。', screen, typeof response.data.recoveryAction === 'string' ? response.data.recoveryAction : '保留当前游戏画面和日志，检查后在同一会话中继续。')
      await delay(1000)
    }
    fail(this.preparationState.get(instance.instanceId)?.phase || 'timeout', '准备测试世界超过 300 秒。', this.preparationState.get(instance.instanceId)?.screen, '检查游戏日志和当前界面；不要重复启动客户端。')
  }
  private setPreparationPhase(instance: GameInstance, phase: string, output: string[]): void {
    if (this.preparationState.get(instance.instanceId)?.phase === phase) return
    this.preparationState.set(instance.instanceId, { phase })
    output.push(`游戏准备：${phase}`)
  }
  private async waitForTestReady(instance: GameInstance, cancelled: () => boolean): Promise<{ phase: string; reason: string; screen?: Record<string, unknown>; recoveryAction?: string } | undefined> {
    const deadline = Date.now() + 300_000
    while (Date.now() < deadline) {
      if (cancelled()) return { phase: 'cancelled', reason: '测试请求已取消。', recoveryAction: '确认是否需要在同一会话重新发起测试。' }
      const job = this.jobs.status(instance.jobId, instance.sessionId)
      if (!('status' in job) || job.status !== 'running') return { phase: 'start_client', reason: 'Minecraft 客户端已退出。', recoveryAction: '查看启动任务日志；不要自动重复启动。' }
      const status = await this.runtimeStatus(instance.instanceId, instance.sessionId)
      if (status.canRunTests) return undefined
      if (status.preparation.phase === 'failed') return { phase: status.preparation.phase, reason: status.preparation.blockedReason || status.message || '游戏准备失败。', screen: status.preparation.screen, recoveryAction: '按准备状态中的建议排查后，在当前会话继续。' }
      await delay(1000)
    }
    const current = this.preparationState.get(instance.instanceId)
    return { phase: current?.phase || 'timeout', reason: '等待游戏进入测试世界超过 300 秒。', screen: current?.screen, recoveryAction: '检查游戏画面和启动日志；不要通过反复重启解决。' }
  }
  private blockedTestResult(spec: GameTestSpec, blocked: { phase: string; reason: string; screen?: Record<string, unknown>; recoveryAction?: string }, cancelled: boolean, minecraftVersion: string) {
    const code = cancelled ? 'ENVIRONMENT_UNAVAILABLE' : 'ENVIRONMENT_UNAVAILABLE'
    const reason = `${blocked.phase}: ${blocked.reason}${blocked.recoveryAction ? ` 建议：${blocked.recoveryAction}` : ''}`
    const cleanup = { attempted: false, completed: 0, failed: false, reason: 'Skipped: test world was not ready; no game actions were run' }
    const report = { verdict: 'INCONCLUSIVE' as const, code, reason, scenarioId: spec.id, version: this.version, evidenceSource: 'Observer V2 /v2/snapshot', supportedAssertions: SUPPORTED_GAME_ASSERTIONS, evidence: [], snapshots: [], cleanup, preparation: blocked }
    return { ...report, acceptance: { reportVersion: 1, producer: 'core', execution: 'live', scenarioId: spec.id, engineVersion: this.version, minecraftVersion, evidenceSource: report.evidenceSource, verdict: report.verdict, legacyVerdict: report.verdict, code, reason, evidence: [], snapshots: [], cleanup: { status: 'skipped', completed: 0 } } }
  }
}

function cleanSourceText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : undefined
}
function requiredSourceText(value: unknown, max: number, label: string): string {
  const cleaned = cleanSourceText(value, max)
  if (!cleaned) throw new CoreError('INVALID_ARGUMENT', `源码改动卡缺少${label}。`)
  return cleaned
}
function cleanChangeStatus(value: unknown, fallback: SourceChangeStatus): SourceChangeStatus {
  if (value === undefined) return fallback
  if (value === 'planned' || value === 'editing' || value === 'verifying' || value === 'done' || value === 'blocked') return value
  throw new CoreError('INVALID_ARGUMENT', '改动进度只能是 planned、editing、verifying、done 或 blocked。')
}
function safeModJavaPath(value: string): string | undefined {
  const normal = value.trim().replaceAll('\\', '/').replace(/^\.\//, '')
  if (!normal || normal.includes('\0') || normal.includes('\\') || normal.startsWith('/') || /^[A-Za-z]:/.test(normal)) return undefined
  if (normal.split('/').some((part) => part === '..' || part === '' || part === '.')) return undefined
  if (!/^[^*?<>|"':]+\.java$/i.test(normal)) return undefined
  return normal
}
function cleanModFiles(value: unknown): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new CoreError('INVALID_ARGUMENT', 'modFiles 必须是工程内 Java 文件的相对路径数组。')
  const files: string[] = []
  for (const item of value.slice(0, 20)) {
    if (typeof item !== 'string') throw new CoreError('INVALID_ARGUMENT', 'modFiles 里只能是相对路径字符串。')
    const normal = safeModJavaPath(item)
    if (!normal) throw new CoreError('INVALID_ARGUMENT', `modFiles 只能使用工程内 Java 文件的相对路径，收到：${item.slice(0, 120)}`)
    if (!files.includes(normal)) files.push(normal)
  }
  return files
}
function cleanSourceSpot(input: SourceSpotRef): SourceSpotRef {
  if (!input || typeof input !== 'object' || (input.kind !== 'vanilla' && input.kind !== 'mod' && input.kind !== 'concept')) {
    throw new CoreError('INVALID_ARGUMENT', '源码位置必须是 vanilla、mod 或 concept。')
  }
  const target: SourceSpotRef = { kind: input.kind }
  const journeyId = cleanSourceText(input.journeyId, 80)
  const stationId = cleanSourceText(input.stationId, 80)
  const label = cleanSourceText(input.label, 160)
  const className = cleanSourceText(input.className, 300)
  const member = cleanSourceText(input.member, 160)
  const relativePath = typeof input.path === 'string' ? safeModJavaPath(input.path) : undefined
  if (input.path !== undefined && !relativePath) throw new CoreError('INVALID_ARGUMENT', '源码位置里的模组文件必须是工程内 Java 文件的相对路径。')
  if (journeyId) target.journeyId = journeyId
  if (stationId) target.stationId = stationId
  if (label) target.label = label
  if (className) target.className = className
  if (input.mapping === 'mojmap' || input.mapping === 'yarn' || input.mapping === 'unknown') target.mapping = input.mapping
  if (member) target.member = member
  if (input.memberKind === 'method' || input.memberKind === 'constructor') target.memberKind = input.memberKind
  if (Number.isInteger(input.occurrence) && (input.occurrence as number) > 0) target.occurrence = Math.min(50, input.occurrence as number)
  if (relativePath) target.path = relativePath
  if (Number.isInteger(input.lineStart) && (input.lineStart as number) > 0) target.lineStart = input.lineStart as number
  if (Number.isInteger(input.lineEnd) && (input.lineEnd as number) > 0) target.lineEnd = Math.max(target.lineStart ?? 1, input.lineEnd as number)
  if (target.kind === 'vanilla' && !target.className) throw new CoreError('INVALID_ARGUMENT', '原版源码位置缺少 className。')
  if (target.kind === 'mod' && !target.path) throw new CoreError('INVALID_ARGUMENT', '模组源码位置缺少工程内相对路径。')
  if (target.kind === 'concept' && (!target.journeyId || !target.stationId)) throw new CoreError('INVALID_ARGUMENT', '概念位置缺少 journeyId 和 stationId。')
  return target
}
function sourceSpotKey(target: SourceSpotRef): string {
  return JSON.stringify([target.kind, target.journeyId, target.stationId, target.className, target.member, target.memberKind, target.occurrence, target.path, target.lineStart, target.lineEnd])
}

function delay(ms: number) { return new Promise((resolve) => setTimeout(resolve, ms)) }
function copyDirectoryNoLinks(source: string, destination: string): void {
  const info = lstatSync(source)
  if (info.isSymbolicLink()) throw new CoreError('SAVE_SOURCE_UNSAFE', '存档含有符号链接或目录联接，拒绝复制。')
  if (info.isDirectory()) {
    mkdirSync(destination, { recursive: true })
    for (const entry of readdirSync(source)) copyDirectoryNoLinks(path.join(source, entry), path.join(destination, entry))
  } else if (info.isFile()) copyFileSync(source, destination)
  else throw new CoreError('SAVE_SOURCE_UNSAFE', '存档中存在不支持的文件类型，拒绝复制。')
}
