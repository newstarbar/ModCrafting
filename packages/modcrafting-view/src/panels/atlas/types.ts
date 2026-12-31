import type {
  AtlasHit,
  AtlasIndex,
  AtlasLive,
  AtlasNodeDetail,
  AtlasNodeView,
  AtlasRelationKind,
  AtlasRelationView,
  AtlasStatus
} from '../../../../modcrafting-core/src/source/atlas-index.ts'
import type { JobSnapshot, SourceChangeStatus, SourceJourneyState } from '../../../../modcrafting-core/src/contracts.ts'

export type {
  AtlasHit,
  AtlasIndex,
  AtlasLive,
  AtlasNodeDetail,
  AtlasNodeView,
  AtlasRelationKind,
  AtlasRelationView,
  AtlasStatus,
  SourceChangeStatus,
  SourceJourneyState,
  JobSnapshot
}

/** What the browser server answers for `atlas_overview`. */
export interface AtlasOverviewResponse {
  ok: true
  revision: string
  status: AtlasStatus
  root: AtlasNodeDetail
  live: AtlasLive
  viewer?: boolean
}

export interface AtlasNodeResponse { ok: true; revision: string; node: AtlasNodeDetail }

export interface AtlasSearchResponse { ok: true; revision: string; hits: AtlasHit[] }

export interface AtlasLiveResponse { ok: true; revision: string; live: AtlasLive }

export interface AtlasTourStop { id: string; name: string; detail: AtlasNodeDetail }
export interface AtlasTourResponse { ok: true; revision: string; live: AtlasLive; stops: AtlasTourStop[]; focusId?: string }

import type { AtlasFilmFrame, AtlasFilmScenePlan, AtlasFilmBeatKind } from '../../../../modcrafting-core/src/source/atlas-journey.ts'
import type { AtlasFilmParallelLane } from '../../../../modcrafting-core/src/source/atlas-journey.ts'
export type { AtlasFilmFrame, AtlasFilmScenePlan, AtlasFilmBeatKind, AtlasFilmParallelLane }

export interface AtlasJourneyResponse {
  ok: true
  mode: 'journey'
  revision: string
  scenes: Record<string, AtlasFilmScenePlan>
  details: Record<string, AtlasNodeDetail>
  live: AtlasLive
}

export interface StageTourFrameMotion {
  motion: AtlasFilmSegmentMotion
  progress: number | null
  fromFrame: AtlasFilmFrame
  frame: AtlasFilmFrame
  timeMs: number
  kind: AtlasFilmBeatKind
}

export type AtlasFilmSegmentMotion = AtlasFilmScenePlan['segments'][number]['motion']

export interface AtlasRelationsResponse { ok: true; revision: string; node: AtlasNodeView; relations: AtlasRelationView[] }

/** What the Agent is doing to a card, and how strongly it shows. */
export type AtlasTone = 'inspect' | 'edit' | 'verify' | 'blocked'

export interface AtlasMarker {
  tone: AtlasTone
  label: string
  /** True for the exact card the Agent is on; false for a card that contains it. */
  strong: boolean
}

export interface AtlasPanelProps {
  sessionId: string
  projectPath?: string
  /** The Agent's journey for this session, pushed over SSE. */
  liveJourney?: SourceJourneyState
  /** Jobs of this session, used to read the state of a change's verification job. */
  jobs?: JobSnapshot[]
  /** True while the Agent recommends another panel; the atlas offers, never switches. */
  agentSuggestion?: { id: string; label: string }
  onGoToSuggestion?: () => void
  onDismissSuggestion?: () => void
  /** Legacy focus marker (kept for callers that only need a highlighted card). */
  stageFocus?: { target?: Record<string, unknown>; reason?: string; change?: Record<string, unknown> }
  /** Process-reel stage: continuous Agent journey over real cards, driven deterministically by the film clock. */
  stageTour?: {
    /** Stable key for the whole source journey so consecutive source scenes share one fetch and one mounted AtlasPanel. */
    key: string
    activeSceneId: string
    journeyScenes: Array<{ id: string; title?: string; durationMs?: number; data?: Record<string, unknown> }>
    target?: Record<string, unknown>
    change?: Record<string, unknown>
    modFiles?: string[]
    timeMs: number
    durationMs: number
  }
}

/** One rectangle of the treemap, in stage pixels. */
export interface Rect { x: number; y: number; w: number; h: number }

/** How a relation reads on a card, and which way its arrow points. */
export const RELATION_LABEL: Record<AtlasRelationKind, { out: string; in: string }> = {
  call: { out: '调用', in: '被调用' },
  read: { out: '读取', in: '被读取' },
  write: { out: '写入', in: '被写入' },
  create: { out: '创建', in: '被创建' },
  use: { out: '用到', in: '被用到' },
  inherit: { out: '继承', in: '被子类继承' },
  implement: { out: '实现', in: '被实现' },
  member: { out: '内含', in: '属于' },
  file: { out: '涉及', in: '被模组涉及' },
  override: { out: '覆写', in: '被模组覆写' },
  mixin: { out: '混入', in: '被模组混入' }
}

export const CHANGE_STATUS_LABEL: Record<SourceChangeStatus, string> = {
  planned: '打算这样改',
  editing: '正在改',
  verifying: '正在验证',
  done: 'Agent 说做完了',
  blocked: '卡住了'
}

/** Short flag text for a card; the status colour never carries meaning alone. */
export const CHANGE_FLAG: Record<SourceChangeStatus, string> = {
  planned: '打算改',
  editing: '正在改',
  verifying: '正在验证',
  done: '已做完',
  blocked: '卡住了'
}

/** The tone a change gives the cards it touches. */
export function changeTone(status: SourceChangeStatus): 'edit' | 'verify' | 'blocked' {
  if (status === 'verifying' || status === 'done') return 'verify'
  if (status === 'blocked') return 'blocked'
  return 'edit'
}

export function humanError(cause: unknown): string {
  if (cause instanceof DOMException && cause.name === 'AbortError') return '已切换任务会话，忽略旧请求。'
  const raw = cause instanceof Error ? cause.message : String(cause)
  return raw
    .replace(/^(?:CoreError|Error):\s*/i, '')
    .replace(/^[A-Z][A-Z0-9_]+:\s*/, '')
}

/** `BlockPos`, `net.minecraft.util.math.BlockPos`, … -> the part after the last dot. */
export function shortName(value: string): string {
  const cut = value.lastIndexOf('.')
  return cut < 0 ? value : value.slice(cut + 1)
}

/** A member card reads as `Owner.member` so two same-named methods stay apart. */
export function relationName(target: AtlasNodeView): string {
  return target.kind === 'method' || target.kind === 'field' || target.kind === 'modmember'
    ? `${target.parentName || ''}.${target.name}`
    : target.name
}

export function relativeTime(at: string, now = Date.now()): string {
  const time = Date.parse(at)
  if (!Number.isFinite(time)) return '刚刚'
  const seconds = Math.max(0, Math.floor((now - time) / 1000))
  if (seconds < 10) return '刚刚'
  if (seconds < 60) return `${seconds} 秒前`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  return `${Math.floor(hours / 24)} 天前`
}

/** A look is "live" only while it is fresh; older ones read as the last known position. */
export function lookIsFresh(at: string, now = Date.now(), windowMs = 60_000): boolean {
  const time = Date.parse(at)
  return Number.isFinite(time) && now - time < windowMs && now >= time - 5000
}

/** What a card says it holds, in one short line. */
export function insideLine(node: AtlasNodeView): string {
  if (node.kind === 'domain') return `${node.count} 个包`
  if (node.kind === 'package') return `${node.count} 个类型`
  if (node.kind === 'class' || node.kind === 'modclass') {
    const parts: string[] = []
    if (node.constants) parts.push(`${node.constants} 个常量`)
    if (node.childCount > 0) parts.push(`${node.childCount} 项`)
    if (node.hidden) parts.push(`另有 ${node.hidden} 项内部成员`)
    return parts.join(' · ') || '没有公开成员'
  }
  if (node.kind === 'modfile') return node.childCount > 0 ? `${node.childCount} 个类` : '没有类'
  if (node.kind === 'method') return `用到 ${node.count} 处`
  return node.signature || node.nature
}

/** One page of children is fetched at a time; packages above this need "show more". */
export const CHILD_PAGE = 600
