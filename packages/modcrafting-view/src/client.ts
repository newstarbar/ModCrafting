import type { BrowserAction } from '../../../plugins/modcrafting-fabric/src/browser-server.ts'
import type { CoreRuntimeState, JobSnapshot, SessionEvent, SourceJourneyState, TaskSession, UserFeedbackItem } from '../../modcrafting-core/src/contracts.ts'
import type { PluginUpdateStatus } from '../../modcrafting-core/src/plugin-update.ts'
import type { WorkspaceRevisions } from '../../modcrafting-core/src/revisions.ts'
import type { QuestRequest } from '../../modcrafting-core/src/quest-workspace.ts'
import type { QuestBookResponse } from './panels/quest/types.ts'

const parameters = new URLSearchParams(location.hash.slice(1))
export const initialProject = parameters.get('project') || ''
export const initialView = parameters.get('view') || ''
const hasExplicitInitialView = Boolean(initialView)
export { hasExplicitInitialView }

function readStored(key: string): string {
  return sessionStorage.getItem(key) || localStorage.getItem(key) || ''
}
function writeStored(key: string, value: string): void {
  if (!value) return
  sessionStorage.setItem(key, value)
  try { localStorage.setItem(key, value) } catch { /* private mode */ }
}

let activeBackendId = parameters.get('backendId') || readStored('modcrafting-view-backend')
const fragmentToken = parameters.get('token')
if (fragmentToken) {
  writeStored('modcrafting-view-token', fragmentToken)
  history.replaceState(null, '', location.pathname)
}
if (activeBackendId) writeStored('modcrafting-view-backend', activeBackendId)
let activeSessionId = parameters.get('sessionId') || readStored('modcrafting-view-session')
if (activeSessionId) writeStored('modcrafting-view-session', activeSessionId)
let activeToken = readStored('modcrafting-view-token')

let generation = 0
const inFlight = new Set<AbortController>()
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
    if (tok) { activeToken = tok; writeStored('modcrafting-view-token', tok) }
    if (bid) { activeBackendId = bid; writeStored('modcrafting-view-backend', bid) }
    if (sid) { activeSessionId = sid; writeStored('modcrafting-view-session', sid) }
    if (tok) history.replaceState(null, '', location.pathname)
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

/** Re-handshake with a restarted MCP backend using the persisted local token. */
export async function bootstrapReconnect(): Promise<BootstrapResult | undefined> {
  if (!activeToken) return undefined
  const query = activeSessionId ? `?sessionId=${encodeURIComponent(activeSessionId)}` : ''
  const response = await fetch(`/api/bootstrap${query}`, {
    headers: { authorization: `Bearer ${activeToken}` }
  })
  if (!response.ok) return undefined
  const value = await response.json() as BootstrapResult
  if (!value.ok || !value.backendId || !value.sessionId) return undefined
  activeBackendId = value.backendId
  activeSessionId = value.sessionId
  writeStored('modcrafting-view-backend', activeBackendId)
  writeStored('modcrafting-view-session', activeSessionId)
  return value
}

export async function request<T>(route: string, action?: BrowserAction, allowReconnect = true): Promise<T> {
  const requestGeneration = generation, controller = new AbortController(); inFlight.add(controller)
  const response = await fetch(route, {
    method: action ? 'POST' : 'GET',
    signal: controller.signal,
    headers: {
      authorization: `Bearer ${activeToken}`,
      'x-modcrafting-backend': activeBackendId,
      'x-modcrafting-session': activeSessionId,
      ...(action ? { 'content-type': 'application/json' } : {})
    },
    body: action ? JSON.stringify(action) : undefined
  }).finally(() => inFlight.delete(controller))
  const value = await response.json()
  if (requestGeneration !== generation) throw new DOMException('已切换任务会话，忽略旧请求结果。', 'AbortError')
  if ((!response.ok || value.ok === false) && allowReconnect && (value.code === 'BACKEND_MISMATCH' || value.code === 'SESSION_REQUIRED' || value.code === 'SESSION_NOT_OWNED')) {
    const recovered = await bootstrapReconnect()
    if (recovered) return request<T>(route, action, false)
  }
  if (!response.ok || value.ok === false) {
    const detail = value.error || value.message || value.data?.error || value.data?.message || JSON.stringify(value)
    throw Error(`${value.code || value.data?.code || 'OPERATION_FAILED'}: ${detail}`)
  }
  return value
}

export const action = <T,>(value: BrowserAction) => request<T>('/api/action', value)

export async function uploadTextureSource(file: File): Promise<{ sourceToken: string; size: number }> {
  const response = await fetch('/api/texture-source', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${activeToken}`,
      'x-modcrafting-backend': activeBackendId,
      'x-modcrafting-session': activeSessionId,
      'content-type': 'image/png'
    },
    body: file
  })
  const value = await response.json()
  if (!response.ok || value.ok === false) throw Error(`${value.code || 'OPERATION_FAILED'}: ${value.error || JSON.stringify(value)}`)
  return value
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
  writeStored('modcrafting-view-session', sessionId)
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

  const connect = async () => {
    if (closed) return
    if (!activeToken) {
      handlers.onDisconnected?.('缺少工作台令牌')
      return
    }
    if (!activeBackendId || !sessionId) {
      const boot = await bootstrapReconnect().catch(() => undefined)
      if (boot && boot.sessionId !== sessionId) {
        handlers.onReconnectedSession?.(boot.sessionId)
        return
      }
    }
    if (closed || !activeBackendId || !activeSessionId) return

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
    listen<PluginUpdateStatus>('plugin_update', (data) => handlers.onPluginUpdate?.(data))

    es.onerror = () => {
      if (closed) return
      cleanupSource()
      attempt += 1
      handlers.onDisconnected?.('正在尝试自动重连…')
      const waitMs = Math.min(8000, 600 * attempt)
      retryTimer = setTimeout(async () => {
        if (closed) return
        const boot = await bootstrapReconnect().catch(() => undefined)
        if (boot && boot.sessionId !== activeSessionId) {
          handlers.onReconnectedSession?.(boot.sessionId)
          return
        }
        void connect()
      }, waitMs)
    }
  }

  void connect()
  return () => {
    closed = true
    if (retryTimer) clearTimeout(retryTimer)
    cleanupSource()
  }
}
