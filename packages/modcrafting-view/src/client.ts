import type { BrowserAction } from '../../../plugins/modcrafting-fabric/src/browser-server.ts'
import type { CoreRuntimeState, FilmSummary, JobSnapshot, SessionEvent, SourceJourneyState, TaskSession, UserFeedbackItem } from '../../modcrafting-core/src/contracts.ts'
import type { PluginUpdateStatus } from '../../modcrafting-core/src/plugin-update.ts'
import type { WorkspaceRevisions } from '../../modcrafting-core/src/revisions.ts'
import type { QuestRequest } from '../../modcrafting-core/src/quest-workspace.ts'
import type { QuestBookResponse } from './panels/quest/types.ts'
import { safeReadStored, safeWriteStored } from './ui-utils.ts'

const parameters = new URLSearchParams(location.hash.slice(1))
export const initialProject = parameters.get('project') || ''
export const initialView = parameters.get('view') || ''
const hasExplicitInitialView = Boolean(initialView)
export { hasExplicitInitialView }

function safeReplaceUrlPath(): void {
  try {
    history.replaceState(null, '', location.pathname)
  } catch {
    /* sandboxed iframe or restricted history API */
  }
}

async function parseJsonSafe(response: Response): Promise<Record<string, unknown>> {
  const text = await response.text()
  if (!text.trim()) {
    return response.ok ? { ok: true } : { ok: false, code: `HTTP_${response.status}`, error: `服务端返回空响应（HTTP ${response.status}）` }
  }
  try {
    const parsed = JSON.parse(text)
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>
    return { ok: response.ok, value: parsed }
  } catch {
    return {
      ok: false,
      code: response.ok ? 'INVALID_RESPONSE' : `HTTP_${response.status}`,
      error: `服务端返回了非 JSON 内容（HTTP ${response.status}）`
    }
  }
}

let activeBackendId = parameters.get('backendId') || safeReadStored('modcrafting-view-backend')
const fragmentToken = parameters.get('token')
if (fragmentToken) {
  safeWriteStored('modcrafting-view-token', fragmentToken)
  safeReplaceUrlPath()
}
if (activeBackendId) safeWriteStored('modcrafting-view-backend', activeBackendId)
let activeSessionId = parameters.get('sessionId') || safeReadStored('modcrafting-view-session')
if (activeSessionId) safeWriteStored('modcrafting-view-session', activeSessionId)
let activeToken = fragmentToken || safeReadStored('modcrafting-view-token')

let generation = 0
const inFlight = new Set<AbortController>()
let bootstrapInFlight: Promise<BootstrapResult | undefined> | undefined
export const currentSession = () => activeSessionId
export const currentBackend = () => activeBackendId

/** Build an authenticated URL for /api/media (project textures, OGG sounds, screenshots). */
export function mediaUrl(filePath: string): string {
  const query = new URLSearchParams({
    path: filePath,
    token: activeToken,
    backendId: activeBackendId,
    sessionId: activeSessionId
  })
  return `/api/media?${query.toString()}`
}

/** Subscribe to SPA hash changes so same-origin #view/#project/#sessionId links work without reload. */
export function subscribeHashChange(handler: (params: { view?: string; project?: string; sessionId?: string; backendId?: string; token?: string }) => void): () => void {
  const onHash = () => {
    const p = new URLSearchParams(location.hash.slice(1))
    const tok = p.get('token')
    const bid = p.get('backendId')
    const sid = p.get('sessionId')
    if (tok) { activeToken = tok; safeWriteStored('modcrafting-view-token', tok) }
    if (bid) { activeBackendId = bid; safeWriteStored('modcrafting-view-backend', bid) }
    if (sid) { activeSessionId = sid; safeWriteStored('modcrafting-view-session', sid) }
    if (tok) safeReplaceUrlPath()
    handler({
      view: p.get('view') || undefined,
      project: p.get('project') || undefined,
      sessionId: sid || undefined,
      backendId: bid || undefined,
      token: tok || undefined
    })
  }
  window.addEventListener('hashchange', onHash)
  return () => window.removeEventListener('hashchange', onHash)
}

export interface BootstrapResult {
  ok: boolean
  backendId: string
  sessionId: string
  sessions: TaskSession[]
  /** True when the backend is the read-only offline artifact viewer. */
  viewer?: boolean
}

/** Re-handshake with a restarted MCP backend using the persisted local token (single-flight). */
export async function bootstrapReconnect(): Promise<BootstrapResult | undefined> {
  if (!activeToken) return undefined
  if (bootstrapInFlight) return bootstrapInFlight
  bootstrapInFlight = (async () => {
    try {
      const query = activeSessionId ? `?sessionId=${encodeURIComponent(activeSessionId)}` : ''
      const response = await fetch(`/api/bootstrap${query}`, {
        headers: { authorization: `Bearer ${activeToken}` }
      })
      if (!response.ok) return undefined
      const value = await parseJsonSafe(response) as unknown as BootstrapResult
      if (!value.ok || !value.backendId || !value.sessionId) return undefined
      activeBackendId = value.backendId
      activeSessionId = value.sessionId
      safeWriteStored('modcrafting-view-backend', activeBackendId)
      safeWriteStored('modcrafting-view-session', activeSessionId)
      return value
    } catch {
      return undefined
    } finally {
      bootstrapInFlight = undefined
    }
  })()
  return bootstrapInFlight
}

export async function request<T>(route: string, actionPayload?: BrowserAction, allowReconnect = true): Promise<T> {
  const requestGeneration = generation, controller = new AbortController(); inFlight.add(controller)
  const response = await fetch(route, {
    method: actionPayload ? 'POST' : 'GET',
    signal: controller.signal,
    headers: {
      authorization: `Bearer ${activeToken}`,
      'x-modcrafting-backend': activeBackendId,
      'x-modcrafting-session': activeSessionId,
      ...(actionPayload ? { 'content-type': 'application/json' } : {})
    },
    body: actionPayload ? JSON.stringify(actionPayload) : undefined
  }).finally(() => inFlight.delete(controller))
  const value = await parseJsonSafe(response)
  if (requestGeneration !== generation) throw new DOMException('已切换任务会话，忽略旧请求结果。', 'AbortError')
  if ((!response.ok || value.ok === false) && allowReconnect && (value.code === 'BACKEND_MISMATCH' || value.code === 'SESSION_REQUIRED' || value.code === 'SESSION_NOT_OWNED')) {
    const recovered = await bootstrapReconnect()
    if (recovered) return request<T>(route, actionPayload, false)
  }
  if (!response.ok || value.ok === false) {
    const nested = (value.data && typeof value.data === 'object') ? value.data as Record<string, unknown> : undefined
    const detail = value.error || value.message || nested?.error || nested?.message || JSON.stringify(value)
    throw Error(`${String(value.code || nested?.code || 'OPERATION_FAILED')}: ${String(detail)}`)
  }
  return value as T
}

export const action = <T,>(value: BrowserAction) => request<T>('/api/action', value)

export async function uploadTextureSource(file: File, allowReconnect = true): Promise<{ sourceToken: string; size: number }> {
  const response = await fetch('/api/texture-source', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${activeToken}`,
      'x-modcrafting-backend': activeBackendId,
      'x-modcrafting-session': activeSessionId,
      'content-type': file.type || 'image/png'
    },
    body: file
  })
  const value = await parseJsonSafe(response)
  if ((!response.ok || value.ok === false) && allowReconnect && (value.code === 'BACKEND_MISMATCH' || value.code === 'SESSION_REQUIRED' || value.code === 'SESSION_NOT_OWNED')) {
    const recovered = await bootstrapReconnect()
    if (recovered) return uploadTextureSource(file, false)
  }
  if (!response.ok || value.ok === false) {
    throw Error(`${String(value.code || 'OPERATION_FAILED')}: ${String(value.error || JSON.stringify(value))}`)
  }
  return value as unknown as { sourceToken: string; size: number }
}

/** `/api/state` is still the Core snapshot; revisions are a browser-only addition. */
export type BrowserState = CoreRuntimeState & { revisions?: WorkspaceRevisions; viewer?: boolean }
export const state = () => request<BrowserState>('/api/state')
export const pluginUpdateStatus = () => request<PluginUpdateStatus>('/api/plugin-update')

export function questBook(workspace: string, member?: string, locale?: string): Promise<QuestBookResponse> {
  const query = new URLSearchParams({ workspace })
  if (member) query.set('member', member)
  if (locale) query.set('locale', locale)
  return request<QuestBookResponse>(`/api/quest-book?${query.toString()}`)
}

export const questAction = <T,>(body: QuestRequest) => action<T>({ operation: 'quest', request: body } as BrowserAction)

export async function selectSession(sessionId: string): Promise<boolean> {
  const selected = await action<{ readOnly: boolean }>({ operation: 'select_session', sessionId })
  generation++
  for (const controller of inFlight) controller.abort()
  inFlight.clear()
  activeSessionId = sessionId
  safeWriteStored('modcrafting-view-session', sessionId)
  return selected.readOnly
}

export interface WorkbenchSseHandlers {
  onConnected?: () => void
  onDisconnected?: (reason: string) => void
  onSessionUpdated?: (session: TaskSession) => void
  onActivity?: (entry: SessionEvent) => void
  onJobLog?: (payload: { jobId: string; stream: string; chunk: string }) => void
  onJobStatus?: (job: JobSnapshot) => void
  onFsChanged?: (payload: { scope: string; paths: string[]; timestamp: string; revisions?: WorkspaceRevisions }) => void
  onNavigate?: (payload: { view: string; projectPath?: string }) => void
  onFeedbackAdded?: (item: UserFeedbackItem) => void
  onFeedbackAcknowledged?: (ids: string[]) => void
  onReconnectedSession?: (sessionId: string) => void
  onSourceUpdated?: (journey: SourceJourneyState) => void
  onFilmUpdated?: (payload: { sessionId?: string; summary: FilmSummary }) => void
  onPluginUpdate?: (status: PluginUpdateStatus) => void
}

/**
 * Subscribe to the live SSE push stream with automatic reconnect and backend recovery.
 */
export function subscribeEvents(sessionId: string, handlers: WorkbenchSseHandlers): () => void {
  let closed = false
  let source: EventSource | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let attempt = 0

  const cleanupSource = () => {
    if (source) {
      source.close()
      source = undefined
    }
  }

  const scheduleRetry = () => {
    if (closed) return
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = undefined
    }
    attempt += 1
    handlers.onDisconnected?.('正在尝试自动重连…')
    const waitMs = Math.min(8000, 600 * attempt)
    retryTimer = setTimeout(async () => {
      retryTimer = undefined
      if (closed) return
      const prevSessionId = activeSessionId || sessionId
      const boot = await bootstrapReconnect().catch(() => undefined)
      if (closed) return
      if (boot && boot.sessionId !== prevSessionId) {
        handlers.onReconnectedSession?.(boot.sessionId)
        return
      }
      void connect()
    }, waitMs)
  }

  const connect = async () => {
    if (closed) return
    if (!activeToken) {
      handlers.onDisconnected?.('缺少工作台令牌')
      return
    }
    if (!activeBackendId || !activeSessionId || !sessionId) {
      const prevSessionId = activeSessionId || sessionId
      const boot = await bootstrapReconnect().catch(() => undefined)
      if (closed) return
      if (boot && boot.sessionId !== prevSessionId) {
        handlers.onReconnectedSession?.(boot.sessionId)
        return
      }
    }
    if (closed) return
    if (!activeBackendId || !activeSessionId) {
      scheduleRetry()
      return
    }

    cleanupSource()
    const query = new URLSearchParams({ token: activeToken, backendId: activeBackendId, sessionId: activeSessionId })
    const es = new EventSource(`/api/events?${query.toString()}`)
    source = es

    const listen = <T,>(event: string, fn?: (data: T) => void) => {
      if (!fn) return
      es.addEventListener(event, (raw) => {
        try { fn(JSON.parse((raw as MessageEvent).data) as T) } catch { /* ignore malformed frame */ }
      })
    }

    es.addEventListener('connected', () => {
      attempt = 0
      handlers.onConnected?.()
    })
    listen<{ session: TaskSession }>('session_updated', (data) => handlers.onSessionUpdated?.(data.session))
    listen<{ entry: SessionEvent }>('activity', (data) => handlers.onActivity?.(data.entry))
    listen<{ jobId: string; stream: string; chunk: string }>('job_log', (data) => handlers.onJobLog?.(data))
    listen<{ job: JobSnapshot }>('job_status', (data) => handlers.onJobStatus?.(data.job))
    listen<{ scope: string; paths: string[]; timestamp: string; revisions?: WorkspaceRevisions }>('fs_changed', (data) => handlers.onFsChanged?.(data))
    listen<{ view: string; projectPath?: string }>('navigate', (data) => handlers.onNavigate?.(data))
    listen<{ item: UserFeedbackItem }>('feedback_added', (data) => handlers.onFeedbackAdded?.(data.item))
    listen<{ ids: string[] }>('feedback_acknowledged', (data) => handlers.onFeedbackAcknowledged?.(data.ids))
    listen<{ journey: SourceJourneyState }>('source_updated', (data) => handlers.onSourceUpdated?.(data.journey))
    listen<{ sessionId?: string; summary: FilmSummary }>('film_updated', (data) => handlers.onFilmUpdated?.(data))
    listen<PluginUpdateStatus>('plugin_update', (data) => handlers.onPluginUpdate?.(data))

    es.onerror = () => {
      if (closed) return
      cleanupSource()
      scheduleRetry()
    }
  }

  void connect()
  return () => {
    closed = true
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = undefined
    }
    cleanupSource()
  }
}
