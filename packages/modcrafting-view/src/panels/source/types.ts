import type { JobSnapshot, SourceChange, SourceChangeStatus, SourceJourneyState, SourceLook, SourceSpotRef } from '../../../../modcrafting-core/src/contracts.ts'
import type { SourceJourney, SourceStation as Station } from '../../../../modcrafting-core/src/source/atlas.ts'
import type { SourceClassHit, SourceReadResult, SourceStatus } from '../../../../modcrafting-core/src/source/read.ts'

export interface SourceGuideBase {
  journey: Omit<SourceJourney, 'stations'> & { stationCount: number }
  station: Station
  stationIndex: number
}

export interface SourceOverviewResponse {
  ok: true
  journey: SourceJourneyState
  source: SourceStatus
  journeys: SourceJourney[]
  viewer?: boolean
}

export interface SourceStationResponse {
  ok: true
  guide: SourceGuideBase
  source?: SourceReadResult
  sourceUnavailable?: string
  sourceUnavailableCode?: string
}

export interface SourceReadResponse { ok: true; source: SourceReadResult }

export interface SourceSearchResponse {
  ok: true
  query: string
  guides: Array<{ journeyId: string; stationId: string; journeyTitle: string; stationTitle: string; summary: string; score: number }>
  classes: SourceClassHit[]
  sourceReady: boolean
  atlasTargeted: boolean
}

export interface SourcePrepareResponse {
  ok: true
  jobId?: string
  alreadyReady?: boolean
  alreadyRunning?: boolean
  message: string
}

export interface SourceJobSummary {
  id: string
  status: 'running' | 'completed' | 'failed' | 'stopped' | string
  startedAt?: string
  finishedAt?: string
  error?: string
  code?: string
  result?: Record<string, unknown>
  output?: string[]
}

export interface SourceJobResponse { ok: true; job: SourceJobSummary | null }

export interface SourcePanelProps {
  sessionId: string
  projectPath?: string
  readOnly: boolean
  viewer: boolean
  liveJourney?: SourceJourneyState
  jobs: JobSnapshot[]
  agentSuggestion?: { id: string; label: string }
  onGoToSuggestion?: () => void
  onDismissSuggestion?: () => void
}

export type SourceViewMode = 'explore' | 'live'

export const CHANGE_STATUS_LABEL: Record<SourceChangeStatus, string> = {
  planned: '打算这样改',
  editing: '正在改代码',
  verifying: '正在验证',
  done: 'Agent 说做完了',
  blocked: '卡住了'
}

export function humanError(cause: unknown): string {
  if (cause instanceof SyntaxError && /JSON|Unexpected token/i.test(cause.message)) {
    return '与工作台后端的连接可能刚刚中断，稍后会自动重试。'
  }
  const raw = cause instanceof Error ? cause.message : String(cause)
  return raw
    .replace(/^(?:CoreError|Error):\s*/i, '')
    .replace(/^[A-Z][A-Z0-9_]+:\s*/, '')
}

export function describeSpot(target: SourceSpotRef | undefined, journeys?: SourceJourney[]): string {
  if (!target) return '还没有指定位置'
  if (target.journeyId && target.stationId) {
    const station = journeys?.find((journey) => journey.id === target.journeyId)?.stations.find((row) => row.id === target.stationId)
    if (station) return station.title
  }
  if (target.kind === 'mod') return target.path || target.label || '模组文件'
  if (target.kind === 'vanilla') {
    if (!target.className) return target.label || '原版源码'
    const simple = target.className.split('.').at(-1) || target.className
    return target.member ? `${simple}.${target.member}` : simple
  }
  return target.label || '导览站点'
}

export function spotSignature(target: SourceSpotRef | undefined): string {
  if (!target) return 'none'
  return JSON.stringify([target.kind, target.className, target.member, target.memberKind, target.occurrence, target.path, target.lineStart, target.lineEnd, target.journeyId, target.stationId])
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
  return `${hours} 小时前`
}

export function clockTime(at?: string): string {
  if (!at) return ''
  const date = new Date(at)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function lookIsFresh(look: Pick<SourceLook, 'at'> | undefined, now = Date.now(), windowMs = 60_000): boolean {
  if (!look) return false
  const at = Date.parse(look.at)
  return Number.isFinite(at) && now - at < windowMs && now >= at - 5000
}

export function latestLook(journey: SourceJourneyState | undefined): SourceLook | undefined {
  return journey?.looks.at(-1)
}

export function changeNeedsAttention(change: SourceChange): boolean {
  return change.status === 'blocked' || change.status === 'verifying'
}

export function jobSummaryText(job: JobSnapshot): string {
  const verdict = typeof job.result?.verdict === 'string' ? job.result.verdict : ''
  const state = job.status === 'completed' ? '已完成' : job.status === 'failed' ? '失败' : job.status === 'stopped' ? '已停止' : '进行中'
  return `${state}${verdict ? ` · ${verdict}` : ''}`
}

export type { SourceJourney, Station as SourceStation, SourceChange, SourceJourneyState, SourceLook, SourceSpotRef }
