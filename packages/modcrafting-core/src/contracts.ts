/** Public data contracts. No Electron, MCP SDK or Node runtime imports. */
import type { StorageStatus } from './storage.ts'
import type { MemberRole, WorkspaceKind } from './workspace-model.ts'

export type RuntimePaths = { dataRoot: string; knowledgeRoot: string; assetsRoot: string; reportsRoot: string; logsRoot: string }
export type RuntimeEvents = { onLog?: (scope: string, line: string) => void; onState?: (scope: string, state: Record<string, unknown>) => void }
export type JavaSource = 'configured' | 'modcrafting-env' | 'java-home' | 'path' | 'discovered'
export type JavaCandidate = { path: string; source: JavaSource; version?: string; javac: boolean; ok: boolean; error?: string }
export type JavaStatus = { ok: boolean; version?: string; path?: string; source?: JavaSource; error?: string; javac?: boolean; requiredMajor?: number; candidates?: JavaCandidate[]; configPath?: string; configError?: string }
export type EnvironmentTarget = { id: string; loader: string; minecraft: string; status: string; javaTarget: number; runtimeObserver: boolean; reason?: string }
export type EnvironmentStatusTarget = {
  id?: string
  /** Loader id for a project target; the pinned target also carries its loader version here. */
  loader?: string
  minecraft: string
  status?: string
  javaTarget?: number
  runtimeObserver?: boolean
  fabricApi?: string
  yarn?: string
  loom?: string
  gradle?: string
}
export type EnvironmentStatus = { ok: boolean; platform: string; node: string; java: JavaStatus; gradleWrapper: boolean; target: EnvironmentStatusTarget; targets?: EnvironmentTarget[]; remediation: string[]; storage?: StorageStatus }
export type FabricProject = { path: string; valid: boolean; loader?: 'fabric' | 'neoforge' | 'forge'; modId?: string; minecraftVersion?: string; mapping?: 'mojmap' | 'yarn' | 'unknown'; wrapperPath?: string; gradleVersion?: string; errors: string[] }
export type JobStatus = 'running' | 'completed' | 'failed' | 'stopped' | 'interrupted'
export type JobSnapshot = { id: string; kind: string; sessionId?: string; status: JobStatus; startedAt: string; finishedAt?: string; output: string[]; pid?: number; result?: Record<string, unknown>; error?: string; code?: string }
export type CoreFailure = { ok: false; error: string; code: string }
export type BridgeResult = { ok: boolean; status: number; data: Record<string, unknown>; error?: string }
export type LocalAssetStatus = { name: string; path: string; status: 'missing' | 'present' | 'invalid'; error?: string; remediation?: string }
export type GameInstance = {
  instanceId: string
  sessionId?: string
  projectPath: string
  gameDirectory: string
  jobId: string
  preparationJobId?: string
  profile?: Record<string, unknown>
  /** Which launch path produced this process. Omitted means the legacy Gradle dev run. */
  launcher?: 'gradle' | 'standalone'
  /** Catalog key the instance was assembled for, e.g. `fabric@1.21.4`. */
  targetId?: string
  /** Launched with `--quickPlaySingleplayer`, so the client skips title/world select. */
  quickPlay?: boolean
  /** Loopback-only JDWP socket port attached to the running Minecraft JVM for Java HotSwap. */
  jdwpPort?: number
}
export type UserFeedbackKind = 'asset_edited' | 'plan_approved' | 'plan_comment' | 'issue_pin' | 'config_changed'
/** Compact summary of the session's chronological development reel (过程回放). */
export type FilmSummary = {
  sceneCount: number
  durationMs: number
  iterations: number
  updatedAt: string
  finalizedAt?: string
  skippedStaticFrames: number
  skippedStartupFrames: number
  skippedStaticScenes: number
  kinds?: Record<string, number>
}
export type UserFeedbackItem = {
  id: string
  createdAt: string
  kind: UserFeedbackKind
  panel: string
  targetPath?: string
  summary: string
  detail?: string
  acknowledgedAt?: string
}
export type TaskSession = {
  sessionId: string
  name: string
  /**
   * Compatibility projection of the active member's path. Every existing caller
   * (build, run, workspaces, reports) keeps reading this; it is never removed.
   */
  projectPath?: string
  /** Set whenever a workspace is bound. For a single-mod project this equals `projectPath`. */
  workspacePath?: string
  workspaceKind?: WorkspaceKind
  /** Which member the authoring tools act on. Defaults to `main`. */
  activeMemberId?: string
  status: 'active' | 'ended'
  createdAt: string
  updatedAt: string
  phase: string
  currentModule: string
  recommendedModules: string[]
  profile?: Record<string, unknown>
  pendingUserActions?: UserFeedbackItem[]
  jobs: JobSnapshot[]
  instances: GameInstance[]
  /** Set when the session ends: the finalized process reel summary. */
  film?: FilmSummary
}
export type RealtimeEvent =
  | { type: 'session_updated'; sessionId: string; session: TaskSession }
  | { type: 'activity'; sessionId: string; entry: SessionEvent }
  | { type: 'job_log'; sessionId: string; jobId: string; stream: 'gradle' | 'minecraft' | 'test'; chunk: string }
  | { type: 'job_status'; sessionId: string; job: JobSnapshot }
  | { type: 'feedback_added'; sessionId: string; item: UserFeedbackItem }
  | { type: 'feedback_acknowledged'; sessionId: string; ids: string[] }
  | { type: 'source_updated'; sessionId: string; journey: SourceJourneyState }
  | { type: 'film_updated'; sessionId: string; summary: FilmSummary }

/**
 * Location references used by the source-journey page. They carry names and
 * line ranges only — never source text. `vanilla` points at a discovered
 * sources jar, `mod` at a project-relative Java file, and `concept` at a
 * curated atlas station.
 */
export interface SourceSpotRef {
  kind: 'vanilla' | 'mod' | 'concept'
  journeyId?: string
  stationId?: string
  label?: string
  className?: string
  mapping?: 'mojmap' | 'yarn' | 'unknown'
  member?: string
  memberKind?: 'method' | 'constructor'
  occurrence?: number
  /** Project-relative Java path; never absolute. */
  path?: string
  lineStart?: number
  lineEnd?: number
}

export interface SourceLook {
  id: string
  at: string
  /** `tool` is an exact read through mod_source; `api` is a coarser API lookup. */
  via: 'tool' | 'api'
  target: SourceSpotRef
  reason?: string
}

export type SourceChangeStatus = 'planned' | 'editing' | 'verifying' | 'done' | 'blocked'

/** A change the Agent described in plain language before or while editing. */
export interface SourceChange {
  id: string
  createdAt: string
  updatedAt: string
  title: string
  current: string
  desired: string
  target?: SourceSpotRef
  modFiles: string[]
  status: SourceChangeStatus
  verificationJobId?: string
  /** Filled by the project watcher when a listed file actually changes. */
  observedFiles: Array<{ path: string; at: string }>
}

/** Per-session source lens state. Kept apart from write-only collaboration events. */
export interface SourceJourneyState {
  version: 1
  revision: number
  updatedAt?: string
  looks: SourceLook[]
  changes: SourceChange[]
}
/** One collaboration event shown to both the Agent and the browser workbench. */
export type SessionEventSource = 'agent' | 'browser' | 'system'
export type SessionEvent = {
  eventId: string
  at: string
  source: SessionEventSource
  /** Tool name or operation family, e.g. `fabric_content_workspace` or `build`. */
  kind: string
  summary: string
  /** Raw action for filtering, e.g. `save` or `apply`. */
  operation?: string
}
/** Browser/Agent view of one member of a modpack workspace. */
export type WorkspaceMemberState = {
  memberId: string
  /** Absolute directory, already resolved against the workspace root. */
  path: string
  role: MemberRole
  modId?: string
  targetId?: string
}
export type CoreRuntimeState = {
  contractVersion: 1
  backendId?: string
  sessionId?: string
  sessions?: TaskSession[]
  events?: SessionEvent[]
  /** Populated for a modpack session; empty for a single-mod workspace. */
  workspaceMembers?: WorkspaceMemberState[]
  jobs: JobSnapshot[]
  instances: GameInstance[]
  /** Summary of the current session's process reel, when one exists. */
  film?: FilmSummary
}
/** Authoritative game control mode reported by the Observer input guard. */
export type GameControlMode = 'ai' | 'manual' | 'off'
export type GameControlState = {
  mode: GameControlMode
  /** False when the bridge could not be reached; the rest is the cached value. */
  reachable: boolean
  since?: number
  lastAction?: { label: string; at: number }
  /** Present while a running game test is paused by manual takeover. */
  pausedTest?: { jobId: string; pauses: number; since: number }
  hint?: string
}
export type GameRuntimeStatus = GameInstance & {
  ok: true
  job: JobSnapshot | CoreFailure
  bridgeReady: boolean
  canRunTests: boolean
  /** AI/manual/off ownership of game input, with the last AI action while AI controls. */
  control: GameControlState
  /** The resolved catalog target and whether it can run the bundled Observer at all. */
  target?: { id: string; runtimeTest: { state: 'available' | 'blocked'; reason?: string; requirement?: string } }
  preparation: { phase: string; blockedReason?: string; screen?: Record<string, unknown>; job?: JobSnapshot | CoreFailure }
  capabilities?: Record<string, unknown>
  code?: string
  message?: string
}
export type CoreCapabilities = {
  contractVersion: 1; supportedAssertions: readonly string[]; unsupportedAssertions: readonly string[]
  entityQuery: { radius: 32; limit: 64; tagFilters: boolean }
  toolchain: { source: 'system'; automaticDownload: false; scaffoldIncludesWrapper: boolean }
}
export type CoreEnvironmentStatus = EnvironmentStatus & { contractVersion: 1; paths: RuntimePaths; assets: LocalAssetStatus[]; capabilities: CoreCapabilities }
