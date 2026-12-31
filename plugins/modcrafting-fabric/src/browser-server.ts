import { createServer, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { existsSync, rmSync } from 'node:fs'
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  FabricRuntime, CoreError, inspectFabricProject, resolveProjectPath, validateFabricProject,
  recipeWorkspace, contentWorkspace, textureWorkspace, guiTextureWorkspace, bindTextureToContent,
  isPng, gateFabricProject, questWorkspace, readQuestBook,
  discoverPack, packBaseline, packWorkspaceAction, bridgeScaffold, transformAction,
  workspaceRevisions, buildWorkspace, scanModProject, listNativeTextures, readNativeTexture,
  saveNativeTexture, listNativeSounds, listNativeModels, resolveNativeModel, saveNativeModelJson,
  readBlockstateJson, readNativeLang, saveNativeLang, readPlanWorkspace, savePlanDocument, updatePlanMeta,
  SOURCE_JOURNEYS, sourceJourneySummary, sourceStatus, searchSource,
  readGuideStation, readStationSource, readVanillaSource, readModSource,
  loadSourceAtlas, atlasNodeDetail, searchAtlas, atlasLive, atlasId, MODCRAFTING_FAVICON_SVG, MODCRAFTING_LOGO_64_PNG_BASE64,
  nativeTextureHistory, resolveAtlasSpot, planAtlasFilmJourney
} from '../../../packages/modcrafting-core/src/index.ts'
import { guiWorkspace } from '../../../packages/modcrafting-core/src/gui-workspace.ts'
import { readBuildForReplay } from '../../../packages/modcrafting-core/src/build-workspace.ts'
import { previewBlockTexture, previewColorResolver } from '../../../packages/modcrafting-core/src/build-preview.ts'
import { encodePng, pngDataUrl } from '../../../packages/modcrafting-core/src/texture-png.ts'
import { visualAssets } from '../../../packages/modcrafting-core/src/visual-assets.ts'
import { discoveryReaderFor } from './registry-reader.ts'
import { ProjectWatcher } from './project-watcher.ts'
import { createPluginUpdateService, type PluginUpdateController } from './plugin-update-service.ts'
import { launchBrowser, openWorkbench } from './workbench.ts'
import { DEFAULT_TEST_PROFILE, gameTestTemplate, gameTestSpecSchema, testProfileSchema, type GameFeatureType } from '../../../packages/modcrafting-core/src/domain.ts'
import {
  MEDIA_MIME, clearWorkbenchState, isHostAllowed, isInsideRoot, isOriginAllowed, isWithinDir,
  loadOrCreateAuthToken, readRequestBody, safeParseUrl, sameDir, sendJson, sendRangeFile,
  tokenMatches, writeWorkbenchState
} from './http-utils.ts'
import {
  actionSchema, browserEvent, FEEDBACK_WORTHY, isMutatingBrowserAction,
  VIEWER_READONLY_ACTIONS, VIEWER_READONLY_ERROR, type BrowserAction
} from './browser-actions.ts'
import { buildReportsCatalog, sessionAllowedArtifactRoots } from './browser-reports.ts'
import { conditionResult } from './tools/core-tools.ts'

export type { BrowserAction }
export type BrowserAssets = { html: string; js: string; css: string }

export interface BrowserViewHandle {
  url: string
  origin: string
  port: number
  hasActiveClient: (sessionId?: string) => boolean
  notifyNavigate: (sessionId: string, view: string, projectPath?: string) => boolean
  close: () => Promise<void>
  /** Resolves after the HTTP server has been closed (including viewer idle shutdown). */
  closed: Promise<void>
  /** Test hook: resolves after any pending auto-reopen launch attempt settles. */
  autoReopenForTesting?: () => Promise<Record<string, unknown>>
}

type SseClient = { id: string; sessionId: string; response: ServerResponse }

const MAX_SSE_CLIENTS = 64

/** Gradle home lookups are slow enough to be worth remembering per runtime and project. */
const gradleHomeCache = new WeakMap<object, Map<string, { at: number; home?: string }>>()

/** Loopback visual workbench server sharing the MCP FabricRuntime owner. */
export async function startBrowserView(
  runtime: FabricRuntime,
  assets: BrowserAssets,
  port = 0,
  options: { embed?: boolean; bootstrapSession?: boolean; cwd?: string; preferredPorts?: number[]; viewer?: boolean; exactPort?: boolean; viewerIdleMs?: number; updates?: PluginUpdateController; workbenchMode?: 'system' | 'builtin' | 'link'; autoReopenGraceMs?: number; autoReopenCooldownMs?: number; openBrowser?: (url: string) => Promise<void> } = {}
): Promise<BrowserViewHandle> {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('INVALID_BROWSER_PORT')
  const viewer = options.viewer === true
  const exactPort = options.exactPort ?? viewer
  const viewerIdleMs = viewer ? Math.max(1000, options.viewerIdleMs ?? 10 * 60_000) : 0
  const token = loadOrCreateAuthToken(runtime.paths.dataRoot)
  // Embedding only changes who may frame the static page. Host/Origin checks and the
  // 32-byte token still decide who may read or mutate API data.
  const frameAncestors = options.embed ? "frame-ancestors *" : "frame-ancestors 'none'"
  let origin = ''
  const discovery = () => discoveryReaderFor(runtime.paths.dataRoot)
  const sseClients = new Set<SseClient>()
  const touchedUploadSessions = new Set<string>()
  let sseSeq = 0
  let isClosing = false

  /**
   * Auto-reopen the browser when the user closes the workbench tab.
   * Disabled by MODCRAFTING_WORKBENCH_AUTO_REOPEN=0 or non-`system` hosts.
   */
  const autoReopenEnabled = !viewer && process.env.MODCRAFTING_WORKBENCH_AUTO_REOPEN !== '0'
  const autoReopenAllowed = (options.workbenchMode ?? 'system') === 'system'
  const autoReopenGraceMs = Math.max(0, options.autoReopenGraceMs ?? 90_000)
  const autoReopenCooldownMs = Math.max(0, options.autoReopenCooldownMs ?? 120_000)
  const autoReopenOpen = options.openBrowser ?? launchBrowser
  let autoReopenTimer: ReturnType<typeof setTimeout> | undefined
  let lastAutoReopenAt = 0
  const cancelAutoReopen = () => {
    if (autoReopenTimer) { clearTimeout(autoReopenTimer); autoReopenTimer = undefined }
  }

  let lastAutoReopen: Promise<Record<string, unknown>> | undefined
  const scheduleAutoReopen = (sessionId: string) => {
    if (isClosing || !autoReopenEnabled || !autoReopenAllowed) return
    cancelAutoReopen()
    autoReopenTimer = setTimeout(() => {
      autoReopenTimer = undefined
      if (isClosing || sseClients.size > 0) return
      try {
        const session = runtime.readSession(sessionId)
        if (!session || session.status === 'ended') return
        if (Date.now() - lastAutoReopenAt < autoReopenCooldownMs) return
        lastAutoReopenAt = Date.now()
        lastAutoReopen = openWorkbench(`${origin}/#token=${token}`, {
          sessionId,
          backendId: runtime.backendId,
          forceOpen: true,
          ...(session.currentModule ? { view: session.currentModule } : {})
        }, autoReopenOpen) as Promise<Record<string, unknown>>
        lastAutoReopen.catch(() => { /* best-effort: the agent can still re-open via mod_workbench */ })
      } catch { /* session vanished; nothing to reopen */ }
    }, autoReopenGraceMs)
    autoReopenTimer.unref?.()
  }

  const sendSse = (client: SseClient, eventType: string, data: unknown) => {
    if (client.response.writableEnded || client.response.destroyed) {
      sseClients.delete(client)
      return
    }
    try {
      sseSeq += 1
      client.response.write(`id: ${sseSeq}\nevent: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`)
    } catch {
      sseClients.delete(client)
    }
  }

  const broadcastSession = (sessionId: string | undefined, eventType: string, data: unknown): boolean => {
    let delivered = false
    for (const client of [...sseClients]) {
      if (sessionId && client.sessionId !== sessionId) continue
      sendSse(client, eventType, data)
      delivered = true
    }
    return delivered
  }

  const updates: PluginUpdateController = options.updates ?? createPluginUpdateService({
    currentVersion: runtime.version,
    dataRoot: runtime.paths.dataRoot,
    entryScript: process.argv[1],
    env: process.env,
    readOnly: viewer,
    onChange: (status) => { broadcastSession(undefined, 'plugin_update', status) }
  })

  const allowLocalhost = process.env.MODCRAFTING_WORKBENCH_ALLOW_LOCALHOST === '1' || process.argv.includes('--allow-localhost')
  const lastWatchEventAt = new Map<string, number>()

  const watcher = new ProjectWatcher((change) => {
    const sessions = runtime.listSessions()
    if (!viewer) {
      for (const session of sessions) {
        if (session.status === 'ended') continue
        if (!sameDir(session.projectPath, change.root) && !sameDir(session.workspacePath, change.root)) continue
        try { runtime.recordSourceFileEvidence(session.sessionId, change.paths) } catch { /* evidence is best-effort */ }
        try { runtime.recordFilmFileChanges(session.sessionId, change.paths) } catch { /* process reel is best-effort */ }
      }
    }
    const revisionCache = new Map<string, ReturnType<typeof workspaceRevisions>>()
    const getRevisions = (workspacePath?: string, projectPath?: string) => {
      const key = `${workspacePath ?? ''}\0${projectPath ?? ''}`
      let cached = revisionCache.get(key)
      if (!cached) {
        cached = workspaceRevisions({ workspacePath, projectPath })
        revisionCache.set(key, cached)
      }
      return cached
    }
    for (const client of [...sseClients]) {
      const session = sessions.find((row) => row.sessionId === client.sessionId)
      if (!session) continue
      if (sameDir(session.projectPath, change.root) || sameDir(session.workspacePath, change.root)) {
        sendSse(client, 'fs_changed', {
          scope: change.scope,
          paths: change.paths,
          timestamp: change.timestamp,
          revisions: getRevisions(session.workspacePath, session.projectPath)
        })
        if (!viewer && session.status !== 'ended' && change.paths.length > 0) {
          const prevAt = lastWatchEventAt.get(session.sessionId) ?? 0
          if (Date.now() - prevAt > 4000) {
            lastWatchEventAt.set(session.sessionId, Date.now())
            const preview = change.paths.slice(0, 2).join('、') + (change.paths.length > 2 ? ` 等 ${change.paths.length} 个文件` : '')
            try {
              runtime.recordEvent(session.sessionId, {
                source: 'system',
                kind: `fs.${change.scope}`,
                operation: 'file_changed',
                summary: `检测到文件变动（${change.scope}）· ${preview}`
              })
            } catch { /* ignore */ }
          }
        }
      }
    }
  })

  const ensureWatchingSession = (sessionId: string) => {
    try {
      const session = runtime.readSession(sessionId)
      if (session.projectPath) watcher.watch(session.projectPath)
      if (session.workspacePath && session.workspacePath !== session.projectPath) watcher.watch(session.workspacePath)
    } catch { /* session might not exist yet */ }
  }

  const assertMutableSession = (sessionId: string) => runtime.assertSessionOwned(sessionId)

  const unsubscribeRuntime = runtime.subscribe((event) => {
    if (event.type === 'session_updated') {
      if (event.session.projectPath) watcher.watch(event.session.projectPath)
      if (event.session.workspacePath) watcher.watch(event.session.workspacePath)
    }
    broadcastSession(event.sessionId, event.type, event)
  })

  const keepalive = setInterval(() => {
    for (const client of [...sseClients]) {
      if (client.response.writableEnded || client.response.destroyed) {
        sseClients.delete(client)
        continue
      }
      try { client.response.write(': ping\n\n') } catch { sseClients.delete(client) }
    }
  }, 15_000)
  keepalive.unref()

  let lastActivity = Date.now()
  const server = createServer(async (request, response) => {
    try {
      lastActivity = Date.now()
      const json = (status: number, value: unknown) => sendJson(response, status, value)
      response.setHeader('cache-control', 'no-store')
      response.setHeader('x-content-type-options', 'nosniff')
      response.setHeader('referrer-policy', 'no-referrer')
      response.setHeader('content-security-policy', `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self'; ${frameAncestors}; base-uri 'none'; form-action 'self'`)
      const url = safeParseUrl(request.url, origin)
      if (!url) { json(400, { ok: false, code: 'INVALID_URL', error: 'Malformed request URL' }); return }
      const faviconSvg = MODCRAFTING_FAVICON_SVG
      const logoPng = Buffer.from(MODCRAFTING_LOGO_64_PNG_BASE64, 'base64')
      const publicAssets: Record<string, [string, string | Buffer]> = {
        '/': ['text/html; charset=utf-8', assets.html],
        '/view.js': ['text/javascript; charset=utf-8', assets.js],
        '/view.css': ['text/css; charset=utf-8', assets.css],
        '/logo.png': ['image/png', logoPng],
        '/favicon.ico': ['image/svg+xml; charset=utf-8', faviconSvg]
      }
      const isPublicStatic = request.method === 'GET' && Boolean(publicAssets[url.pathname])
      // Host blocks DNS rebinding; Origin and Fetch Metadata block cross-site actions.
      // When `--web-embed` is active, embedded webviews load `/` with `Sec-Fetch-Site: cross-site`;
      // allow that ONLY on the unauthenticated static shell while keeping `/api/*` strictly locked.
      const crossSiteBlocked = request.headers['sec-fetch-site'] === 'cross-site' && !(options.embed && isPublicStatic)
      if (!isHostAllowed(request.headers.host, origin, allowLocalhost) || !isOriginAllowed(request.headers.origin, origin, allowLocalhost) || crossSiteBlocked) {
        json(403, { ok: false, code: 'ORIGIN_FORBIDDEN', error: 'Use the local browser URL' }); return
      }
      if (isPublicStatic) {
        const [type, contents] = publicAssets[url.pathname]
        response.writeHead(200, { 'content-type': type })
        response.end(contents)
        return
      }

      // SSE and media endpoints accept token via Authorization header or query param
      // (native EventSource, <img>, and <audio> tags cannot send custom headers).
      const isSse = request.method === 'GET' && url.pathname === '/api/events'
      const isMedia = request.method === 'GET' && url.pathname === '/api/media'
      const rawToken = (request.headers.authorization || '').replace(/^Bearer /, '') || ((isSse || isMedia) ? (url.searchParams.get('token') || '') : '')
      if (!tokenMatches(rawToken, token)) {
        json(401, { ok: false, code: 'VIEW_AUTH_REQUIRED', error: 'Open the complete URL printed by the server' }); return
      }

      // Seamless reconnect handshake across MCP server restarts: authenticated by persisted token,
      // does NOT require matching the old backendId.
      if (request.method === 'GET' && url.pathname === '/api/bootstrap') {
        try {
          const preferred = url.searchParams.get('sessionId') || ''
          if (viewer) {
            const sessions = runtime.listSessions()
            let recommendedSessionId = ''
            if (preferred && /^[0-9a-f-]{36}$/i.test(preferred) && sessions.some((row) => row.sessionId === preferred)) {
              recommendedSessionId = preferred
            }
            if (!recommendedSessionId) recommendedSessionId = (sessions.find((row) => row.status !== 'ended') ?? sessions[0])?.sessionId || ''
            if (!recommendedSessionId) {
              json(200, { ok: false, code: 'VIEWER_NO_SESSION', error: '没有可以回看的任务记录。' })
              return
            }
            json(200, { ok: true, backendId: runtime.backendId, sessionId: recommendedSessionId, sessions, viewer: true })
            return
          }
          let sessions = runtime.listSessions()
          let recommendedSessionId = ''
          if (preferred && /^[0-9a-f-]{36}$/i.test(preferred)) {
            const match = sessions.find((row) => row.sessionId === preferred)
            if (match) {
              if (match.status === 'ended') {
                recommendedSessionId = match.sessionId
              } else {
                try {
                  runtime.resumeSession(match.sessionId)
                  recommendedSessionId = match.sessionId
                } catch { /* another live backend owns this session */ }
              }
            }
          }
          if (!recommendedSessionId) {
            for (const candidate of sessions) {
              if (candidate.status === 'ended') continue
              try {
                runtime.resumeSession(candidate.sessionId)
                recommendedSessionId = candidate.sessionId
                break
              } catch { /* try next active session */ }
            }
            if (!recommendedSessionId) {
              recommendedSessionId = runtime.createSession({ name: '本地工作台' }).sessionId
            }
          }
          sessions = runtime.state(recommendedSessionId).sessions ?? []
          json(200, { ok: true, backendId: runtime.backendId, sessionId: recommendedSessionId, sessions })
        } catch (cause) {
          json(200, { ok: false, code: cause instanceof CoreError ? cause.code : 'BOOTSTRAP_FAILED', error: String(cause) })
        }
        return
      }

      try {
        const suppliedBackend = String(request.headers['x-modcrafting-backend'] || ((isSse || isMedia) ? url.searchParams.get('backendId') || '' : ''))
        if (suppliedBackend !== runtime.backendId) throw new CoreError('BACKEND_MISMATCH', '这个浏览器链接连接的不是原来的任务后端，请从当前任务重新打开工作台。')
        const sessionId = String(request.headers['x-modcrafting-session'] || ((isSse || isMedia) ? url.searchParams.get('sessionId') || '' : ''))
        if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new CoreError('SESSION_REQUIRED', '工作台没有选择任务会话，请从当前任务链接重新打开。')

        if (isMedia) {
          const session = runtime.readSession(sessionId)
          const rawTarget = url.searchParams.get('path') || ''
          if (!rawTarget) { json(400, { ok: false, code: 'INVALID_ARGUMENT', error: '缺少 path 参数' }); return }
          const baseProject = session.projectPath || session.workspacePath || ''
          const resolvedCandidate = path.isAbsolute(rawTarget) ? path.resolve(rawTarget) : (baseProject ? path.resolve(baseProject, rawTarget) : '')
          if (!resolvedCandidate || !existsSync(resolvedCandidate)) { json(404, { ok: false, code: 'NOT_FOUND', error: '媒体文件不存在' }); return }
          const ext = path.extname(resolvedCandidate).toLowerCase()
          const mime = MEDIA_MIME[ext]
          if (!mime) { json(403, { ok: false, code: 'MEDIA_TYPE_FORBIDDEN', error: '不支持的媒体类型' }); return }
          const realFile = await realpath(resolvedCandidate)
          const allowedRoots = sessionAllowedArtifactRoots(runtime.paths.reportsRoot, session, { includeProjectRoots: true })
          let allowed = false
          for (const root of allowedRoots) {
            if (!existsSync(root)) continue
            try {
              const realRoot = await realpath(root)
              if (isInsideRoot(realRoot, realFile)) { allowed = true; break }
            } catch { /* ignore */ }
          }
          if (!allowed) { json(403, { ok: false, code: 'MEDIA_FORBIDDEN', error: '媒体路径不在当前会话允许的目录范围内' }); return }
          const fileStat = await stat(realFile)
          if (!fileStat.isFile() || fileStat.size > 32 * 1024 * 1024) { json(413, { ok: false, code: 'MEDIA_TOO_LARGE' }); return }
          const bytes = await readFile(realFile)
          sendRangeFile(request, response, bytes, mime)
          return
        }

        if (isSse) {
          runtime.readSession(sessionId)
          for (const existing of [...sseClients]) {
            if (existing.response.writableEnded || existing.response.destroyed) sseClients.delete(existing)
          }
          if (sseClients.size >= MAX_SSE_CLIENTS) {
            json(429, { ok: false, code: 'TOO_MANY_CLIENTS', error: '实时连接数已达上限，请关闭多余的工作台标签页。' })
            return
          }
          ensureWatchingSession(sessionId)
          response.writeHead(200, {
            'content-type': 'text/event-stream; charset=utf-8',
            'cache-control': 'no-cache, no-store',
            connection: 'keep-alive',
            'x-accel-buffering': 'no'
          })
          const client: SseClient = { id: randomUUID(), sessionId, response }
          sseClients.add(client)
          cancelAutoReopen()
          sendSse(client, 'connected', { ok: true, backendId: runtime.backendId, sessionId, at: new Date().toISOString(), ...(viewer ? { viewer: true } : {}) })
          const dropClient = () => {
            if (!sseClients.delete(client)) return
            if (!viewer && !isClosing && sseClients.size === 0) scheduleAutoReopen(sessionId)
          }
          request.on('close', dropClient)
          response.on('error', dropClient)
          return
        }

        if (request.method === 'GET' && url.pathname === '/api/plugin-update') {
          json(200, { ...updates.status() })
          return
        }
        if (request.method === 'GET' && url.pathname === '/api/state') {
          const value = viewer ? runtime.readState(sessionId) : runtime.state(sessionId)
          const current = value.sessions?.find((row) => row.sessionId === value.sessionId)
          if (current?.projectPath) watcher.watch(current.projectPath)
          if (current?.workspacePath) watcher.watch(current.workspacePath)
          json(200, { ...value, revisions: workspaceRevisions({ workspacePath: current?.workspacePath, projectPath: current?.projectPath }), ...(viewer ? { viewer: true } : {}) }); return
        }
        if (request.method === 'GET' && url.pathname === '/api/sessions') {
          json(200, { sessions: viewer ? runtime.listSessions() : runtime.state(sessionId).sessions || [], ...(viewer ? { viewer: true } : {}) })
          return
        }
        if (request.method === 'GET' && url.pathname === '/api/quest-book') {
          const session = runtime.readSession(sessionId)
          const requested = url.searchParams.get('workspace') || session.workspacePath || session.projectPath
          if (!requested) throw new CoreError('WORKSPACE_REQUIRED', '工作台还没有绑定工作区；先在任务书面板顶部选择整合包目录。')
          if (session.workspacePath && !sameDir(session.workspacePath, requested)) {
            throw new CoreError('WORKSPACE_MISMATCH', '只能读取当前任务会话绑定的任务书；换一个整合包请新建任务会话。')
          }
          json(200, readQuestBook(requested, url.searchParams.get('member') || undefined, url.searchParams.get('locale') || undefined)); return
        }
        if (request.method === 'GET' && url.pathname.startsWith('/api/report/')) {
          const jobId = decodeURIComponent(url.pathname.slice('/api/report/'.length))
          const job = viewer ? runtime.readSession(sessionId).jobs.find((row) => row.id === jobId) : runtime.jobStatus(jobId, sessionId)
          if (!job || !('result' in job) || typeof job.result?.reportPath !== 'string') throw new CoreError('REPORT_UNAVAILABLE', 'This job has no report')
          const root = await realpath(runtime.paths.reportsRoot), file = await realpath(job.result.reportPath)
          if (!isInsideRoot(root, file) || !(await stat(file)).isFile()) throw new CoreError('REPORT_UNAVAILABLE', 'Report is outside the runtime report directory')
          json(200, JSON.parse(await readFile(file, 'utf8'))); return
        }
        if (request.method === 'POST' && url.pathname === '/api/texture-source') {
          if (viewer) { json(403, { ok: false, code: 'VIEWER_READONLY', error: VIEWER_READONLY_ERROR }); return }
          assertMutableSession(sessionId)
          const type = String(request.headers['content-type'] || '')
          if (!type.startsWith('image/png') && !type.startsWith('application/octet-stream')) { json(415, { ok: false, code: 'PNG_REQUIRED', error: '只接受 PNG 源图' }); return }
          const body = await readRequestBody(request, 8 * 1024 * 1024)
          if (!body.ok) { json(413, { ok: false, code: 'SOURCE_TOO_LARGE', error: '源图超过 8MB' }); return }
          if (!isPng(body.buffer)) { json(400, { ok: false, code: 'SOURCE_INVALID', error: '文件不是有效的 PNG' }); return }
          const uploadRoot = path.join(runtime.paths.dataRoot, 'texture-uploads', sessionId)
          await mkdir(uploadRoot, { recursive: true })
          touchedUploadSessions.add(sessionId)
          const sourceToken = randomUUID() + '.png'
          await writeFile(path.join(uploadRoot, sourceToken), body.buffer, { flag: 'wx' })
          json(200, { ok: true, sourceToken, size: body.buffer.length }); return
        }
        if (request.method !== 'POST' || url.pathname !== '/api/action') { json(404, { ok: false, code: 'NOT_FOUND' }); return }
        if (!request.headers['content-type']?.startsWith('application/json')) { json(415, { ok: false, code: 'JSON_REQUIRED' }); return }
        const body = await readRequestBody(request, 4 * 1024 * 1024)
        if (!body.ok) { json(413, { ok: false, code: 'REQUEST_TOO_LARGE' }); return }
        const parsed = actionSchema.safeParse(JSON.parse(body.buffer.toString('utf8')))
        if (!parsed.success) { json(400, { ok: false, code: 'INVALID_ARGUMENT', error: parsed.error.message }); return }
        const action = parsed.data
        if (viewer && !VIEWER_READONLY_ACTIONS.has(action.operation)) {
          throw new CoreError('VIEWER_READONLY', VIEWER_READONLY_ERROR)
        }
        if (!viewer && isMutatingBrowserAction(action)) {
          assertMutableSession(sessionId)
        }

        const sourceProject = (requested?: string): string => {
          const session = runtime.readSession(sessionId)
          const roots = [session.projectPath, session.workspacePath].filter((value): value is string => Boolean(value))
          if (requested) {
            const resolved = resolveProjectPath(requested)
            if (!roots.some((root) => isWithinDir(root, resolved))) {
              throw new CoreError('SOURCE_PROJECT_FORBIDDEN', '源码之旅只能读取当前会话绑定的工程或它的成员工程。')
            }
            return resolved
          }
          const base = session.projectPath || session.workspacePath
          if (!base) throw new CoreError('SOURCE_PROJECT_REQUIRED', '这个会话还没有绑定工程；导览仍可阅读，源码位置需要打开一个工程后显示。')
          return resolveProjectPath(base)
        }
        const sourceOptionalProject = (requested?: string): string | undefined => {
          if (requested) return sourceProject(requested)
          const session = runtime.readSession(sessionId)
          const base = session.projectPath || session.workspacePath
          return base ? resolveProjectPath(base) : undefined
        }
        const sourceCacheRoot = async (root: string): Promise<string | undefined> => {
          const cache = gradleHomeCache.get(runtime) || new Map<string, { at: number; home?: string }>()
          gradleHomeCache.set(runtime, cache)
          const hit = cache.get(root)
          if (hit && Date.now() - hit.at < 60_000) return hit.home
          let home: string | undefined
          try { home = (await runtime.environmentStatus(root)).storage?.gradleUserHome } catch { home = undefined }
          cache.set(root, { at: Date.now(), home })
          return home
        }
        const compactSourceJob = (job: Record<string, unknown>) => ({
          id: job.id,
          status: job.status,
          startedAt: job.startedAt,
          ...(job.finishedAt ? { finishedAt: job.finishedAt } : {}),
          ...(job.error ? { error: job.error } : {}),
          ...(job.code ? { code: job.code } : {}),
          ...(job.result ? { result: job.result } : {}),
          output: Array.isArray(job.output) ? job.output.slice(-12) : []
        })

        let value: unknown
        switch (action.operation) {
          case 'gui': {
            const project = inspectFabricProject(resolveProjectPath(action.request.projectPath))
            const targetGate = gateFabricProject(project)
            if (!targetGate.ok) throw new CoreError('PROJECT_UNAVAILABLE', targetGate.message)
            runtime.updateSession(sessionId, { projectPath: project.path })
            value = guiWorkspace(runtime.paths, action.request); break
          }
          case 'visuals': {
            const project = inspectFabricProject(resolveProjectPath(action.projectPath))
            const targetGate = gateFabricProject(project)
            if (!targetGate.ok) throw new CoreError('PROJECT_UNAVAILABLE', targetGate.message)
            runtime.updateSession(sessionId, { projectPath: project.path })
            value = await visualAssets(runtime.paths, project.path, action.itemIds, action.textureIds, project.minecraftVersion); break
          }
          case 'content': {
            const project = inspectFabricProject(resolveProjectPath(action.request.projectPath))
            const targetGate = gateFabricProject(project)
            if (!targetGate.ok) throw new CoreError('PROJECT_UNAVAILABLE', targetGate.message)
            runtime.updateSession(sessionId, { projectPath: project.path })
            value = contentWorkspace(runtime.paths, action.request); break
          }
          case 'texture': {
            const project = inspectFabricProject(resolveProjectPath(action.request.projectPath))
            const targetGate = gateFabricProject(project)
            if (!targetGate.ok) throw new CoreError('PROJECT_UNAVAILABLE', targetGate.message)
            runtime.updateSession(sessionId, { projectPath: project.path })
            value = action.request.action === 'bind'
              ? bindTextureToContent(runtime.paths, action.request)
              : textureWorkspace(runtime.paths, action.request, { uploadRoot: path.join(runtime.paths.dataRoot, 'texture-uploads', sessionId) }); break
          }
          case 'recipe': {
            const project = inspectFabricProject(resolveProjectPath(action.request.projectPath))
            const targetGate = gateFabricProject(project)
            if (!targetGate.ok) throw new CoreError('PROJECT_UNAVAILABLE', targetGate.message)
            runtime.updateSession(sessionId, { projectPath: project.path })
            value = recipeWorkspace(runtime.paths, action.request); break
          }
          case 'resume_session': value = { ok: true, session: runtime.resumeSession(action.sessionId) }; break
          case 'select_session': {
            const session = runtime.readSession(action.sessionId)
            value = viewer
              ? { ok: true, session, readOnly: true }
              : { ok: true, session: session.status === 'ended' ? session : runtime.resumeSession(action.sessionId), readOnly: session.status === 'ended' }
            break
          }
          case 'select_member': value = { ok: true, session: runtime.selectMember(sessionId, action.memberId) }; break
          case 'profile_read': {
            if (viewer) {
              const parsedProfile = testProfileSchema.safeParse(runtime.readSession(sessionId).profile)
              value = { ok: true, sessionId, profile: parsedProfile.success ? parsedProfile.data : structuredClone(DEFAULT_TEST_PROFILE) }
            } else value = { ok: true, sessionId, profile: runtime.getTestProfile(sessionId, action.projectPath) }
            break
          }
          case 'profile_write': value = runtime.setTestProfile(sessionId, action.profile, { projectPath: action.projectPath, saveAsProjectDefault: action.saveAsProjectDefault }); break
          case 'template': value = { ok: true, spec: gameTestTemplate(action.featureType as GameFeatureType), schema: gameTestSpecSchema.toJSONSchema() }; break
          case 'project': {
            const root = resolveProjectPath(action.projectPath)
            const isPack = existsSync(path.join(root, 'pack.json')) || existsSync(path.join(root, '.modcrafting', 'workspace.json'))
            const project = inspectFabricProject(root)
            watcher.watch(root)
            if (!viewer) {
              if (isPack) {
                try { runtime.updateSession(sessionId, { workspacePath: root, workspaceKind: 'modpack', ...(project.valid ? { projectPath: project.path } : {}) }) } catch { /* ignore conflict */ }
              } else if (project.valid) {
                try { runtime.updateSession(sessionId, { projectPath: project.path, workspacePath: project.path, workspaceKind: 'mod' }) } catch { /* ignore conflict */ }
              } else if (existsSync(root)) {
                try {
                  const cur = runtime.readSession(sessionId)
                  if (!cur.projectPath && !cur.workspacePath) runtime.updateSession(sessionId, { projectPath: root, workspacePath: root })
                } catch { /* ignore */ }
              }
            }
            value = { ok: true, project, workspaceKind: isPack ? 'modpack' : project.valid ? 'mod' : 'empty' }; break
          }
          case 'scan': {
            const root = resolveProjectPath(action.projectPath)
            watcher.watch(root)
            value = { ok: true, index: scanModProject(root) }; break
          }
          case 'native_textures': value = listNativeTextures(resolveProjectPath(action.projectPath)); break
          case 'native_texture_read': value = readNativeTexture(resolveProjectPath(action.projectPath), action.texturePath); break
          case 'native_texture_save': value = saveNativeTexture({ projectPath: resolveProjectPath(action.projectPath), texturePath: action.texturePath, width: action.width, height: action.height, pixelsBase64: action.pixelsBase64, pngBase64: action.pngBase64, expectedRevision: action.expectedRevision, paths: runtime.paths }); break
          case 'native_texture_history': {
            const project = inspectFabricProject(resolveProjectPath(action.projectPath))
            if (!project.valid) throw new CoreError('PROJECT_UNAVAILABLE', '查看贴图制作历史需要一个有效的模组工程。')
            let currentImage: string | undefined
            try {
              const current = readNativeTexture(project.path, action.texturePath)
              if (current.exists) currentImage = current.image
            } catch { /* history still works without the current file */ }
            value = nativeTextureHistory(runtime.paths, project.path, action.texturePath, currentImage)
            break
          }
          case 'user_prompt': {
            const session = runtime.readSession(sessionId)
            if (session.status === 'ended') throw new CoreError('SESSION_ENDED', '该任务会话已结束，不能记录新的用户 Prompt。')
            const scene = runtime.recordUserPrompt(sessionId, action.prompt, { source: 'hook' })
            value = { ok: true, scene, film: runtime.filmSummary(sessionId) }
            break
          }
          case 'film_read': {
            const session = runtime.readSession(sessionId)
            const film = runtime.readFilm(sessionId)
            // The source stage plays on the real atlas cards; source text is never embedded in the reel.
            // Source clips are capped to <=5s (4.2-4.8s) so viewers never get dizzy from slow, repetitive atlas switching.
            let deltaMs = 0
            const scenes = film.scenes.map((scene) => {
              if (scene.kind !== 'source') return scene
              const { code: _code, span: _span, sourceLabel: _sourceLabel, unavailable: _unavailable, ...data } = scene.data
              const durationMs = Math.min(4800, Math.max(4000, scene.durationMs || 4500))
              deltaMs += durationMs - (scene.durationMs || 0)
              return { ...scene, durationMs, data }
            })
            const summary = deltaMs ? { ...film.summary, durationMs: film.summary.durationMs + deltaMs } : film.summary
            value = { ok: true, film: film.document, summary, scenes, viewer }
            break
          }
          case 'atlas_tour': {
            const root = sourceOptionalProject(action.projectPath)
            const cacheRoot = root ? await sourceCacheRoot(root) : undefined
            const index = await loadSourceAtlas(root, { cacheRoot })
            if (action.journeyScenes && action.journeyScenes.length > 0) {
              // Whole-film continuous Agent journey: every source scene is planned together from real atlas cards.
              const journey = planAtlasFilmJourney(
                index,
                action.journeyScenes.map((row) => ({ id: row.id, ...(row.title ? { title: row.title } : {}), ...(row.durationMs ? { durationMs: row.durationMs } : {}), ...(row.data ? { data: row.data } : {}) })),
                { ...(root ? { projectRoot: root } : {}) }
              )
              value = { ok: true, mode: 'journey', revision: journey.revision, scenes: journey.scenes, details: journey.details, live: atlasLive(index, runtime.readSourceJourney(sessionId)) }
              break
            }
            const now = new Date().toISOString()
            const stamp = `${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`
            const target = action.target as { kind: 'vanilla' | 'mod' | 'concept'; path?: string; label?: string; className?: string; member?: string } | undefined
            const changeModFiles = action.change?.modFiles ?? action.modFiles ?? []
            let selectedPath = target?.kind === 'mod' && target.path && index.nodes[atlasId('mf', target.path)] ? target.path : undefined
            let nodeId = target ? resolveAtlasSpot(index, target) : undefined
            if (!nodeId) {
              for (const file of changeModFiles) {
                const id = atlasId('mf', file)
                if (index.nodes[id]) { nodeId = id; selectedPath = file; break }
              }
            }
            if (!nodeId) {
              // No precise target: tour the project's own mod cards when it has any.
              const modDomain = atlasNodeDetail(index, 'd:mod')
              const firstFile = modDomain?.children[0]
              if (firstFile) {
                nodeId = firstFile.id
                selectedPath = typeof (index.nodes[firstFile.id] as { path?: unknown }).path === 'string'
                  ? String((index.nodes[firstFile.id] as { path: string }).path)
                  : selectedPath
              } else {
                nodeId = 'root'
              }
            }
            let detail = atlasNodeDetail(index, nodeId)
            if (!detail) { nodeId = 'root'; detail = atlasNodeDetail(index, 'root') }
            if (!detail) { value = { ok: false, code: 'ATLAS_UNAVAILABLE', error: '源码图谱暂时不可用。' }; break }
            // Descend one real card level when possible so the tour has an open → deeper → back rhythm.
            if (detail.children.length > 0) {
              const child = atlasNodeDetail(index, detail.children[0].id)
              if (child) detail = child
            }
            // Mod cards carry `owner` links instead of trail entries; rebuild the real root → 你的模组 → file → class chain.
            const chainOf = (id: string): string[] => {
              const ownTrail = atlasNodeDetail(index, id)?.trail.map((step) => step.id) ?? []
              if (ownTrail.length > 1) return ownTrail
              const chain: string[] = []
              let cursor: string | undefined = id
              const seen = new Set<string>()
              while (cursor && index.nodes[cursor] && !seen.has(cursor)) {
                seen.add(cursor)
                chain.unshift(cursor)
                const owner = (index.nodes[cursor] as { owner?: unknown }).owner
                cursor = typeof owner === 'string' ? owner : undefined
              }
              if (index.nodes['d:mod'] && !chain.includes('d:mod') && index.nodes[id]?.domain === 'mod') chain.unshift('d:mod')
              if (index.nodes['root'] && !chain.includes('root')) chain.unshift('root')
              return chain
            }
            const pathIds = chainOf(detail.node.id)
            if (pathIds.length < 2) {
              const firstDomain = atlasNodeDetail(index, 'root')?.children[0]
              if (firstDomain) pathIds.push(firstDomain.id)
            }
            const stops = pathIds
              .map((id) => {
                const node = atlasNodeDetail(index, id)
                return node ? { id, name: node.node.name, detail: node } : undefined
              })
              .filter((row): row is { id: string; name: string; detail: NonNullable<typeof detail> } => Boolean(row))
            const lookTarget = target && target.kind !== 'concept'
              ? target
              : selectedPath
                ? { kind: 'mod' as const, path: selectedPath, label: detail.node.name }
                : undefined
            const journey = {
              version: 1 as const,
              revision: 0,
              updatedAt: now,
              looks: lookTarget ? [{ id: `stage_look_${stamp}`, at: now, via: 'tool' as const, target: lookTarget, ...(action.reason || action.change?.title ? { reason: action.reason || action.change?.title || '' } : {}) }] : [],
              changes: action.change ? [{
                id: `stage_change_${stamp}`, createdAt: now, updatedAt: now,
                title: action.change.title, current: action.change.current, desired: action.change.desired,
                ...(lookTarget ? { target: lookTarget } : {}),
                modFiles: [...changeModFiles],
                status: action.change.status ?? 'editing',
                observedFiles: []
              }] : []
            }
            const live = atlasLive(index, journey as never)
            value = { ok: true, revision: index.revision, live, stops, focusId: detail.node.id }
            break
          }
          case 'native_sounds': value = listNativeSounds(resolveProjectPath(action.projectPath)); break
          case 'native_models': value = listNativeModels(resolveProjectPath(action.projectPath)); break
          case 'native_model_read': value = resolveNativeModel(resolveProjectPath(action.projectPath), action.modelId, runtime.paths); break
          case 'native_model_save': value = saveNativeModelJson({ projectPath: resolveProjectPath(action.projectPath), modelId: action.modelId, json: action.json, expectedRevision: action.expectedRevision }); break
          case 'native_blockstate_read': value = readBlockstateJson(resolveProjectPath(action.projectPath), action.name); break
          case 'native_lang_read': value = readNativeLang(resolveProjectPath(action.projectPath)); break
          case 'native_lang_save': value = saveNativeLang({ projectPath: resolveProjectPath(action.projectPath), zh_cn: action.zh_cn, en_us: action.en_us, expectedRevisions: action.expectedRevisions }); break
          case 'reload_assets': value = await runtime.reloadAssets(action.instanceId, sessionId); break
          case 'hotswap': value = await runtime.hotswapClient(action.instanceId, sessionId); break
          case 'command': value = conditionResult(action.command, await runtime.command(action.command, action.instanceId, sessionId)); break
          case 'validate': value = validateFabricProject(resolveProjectPath(action.projectPath)); break
          case 'plan_read': {
            const root = resolveProjectPath(action.projectPath)
            watcher.watch(root)
            value = readPlanWorkspace(root); break
          }
          case 'plan_save': {
            const root = resolveProjectPath(action.projectPath)
            value = savePlanDocument({ rootPath: root, doc: action.doc, content: action.content, expectedRevision: action.expectedRevision, summary: action.summary })
            break
          }
          case 'plan_meta': {
            const root = resolveProjectPath(action.projectPath)
            const { state: planState, createdComment } = updatePlanMeta({
              rootPath: root,
              status: action.status,
              approve: action.approve,
              requestChanges: action.requestChanges,
              toggleMilestoneId: action.toggleMilestoneId,
              addMilestone: action.addMilestone,
              removeMilestoneId: action.removeMilestoneId,
              addComment: action.addComment ? { ...action.addComment, author: 'user' } : undefined,
              resolveCommentId: action.resolveCommentId,
              reopenCommentId: action.reopenCommentId,
              deleteCommentId: action.deleteCommentId
            })
            if (action.approve) {
              try { runtime.addUserFeedback(sessionId, { kind: 'plan_approved', panel: 'plan', targetPath: '.modcrafting/plan.md', summary: '用户已在规划工作台批准当前方案，可以开始按里程碑落地实施。' }) } catch { /* ignore */ }
            } else if (createdComment) {
              const loc = createdComment.sectionTitle ? `【${createdComment.sectionTitle}】` : ''
              try { runtime.addUserFeedback(sessionId, { kind: 'plan_comment', panel: 'plan', targetPath: createdComment.doc === 'agent' ? '.modcrafting/plan.agent.md' : '.modcrafting/plan.md', summary: `规划批注${loc}：${createdComment.body.slice(0, 120)}`, detail: createdComment.body }) } catch { /* ignore */ }
            }
            value = { ...planState, ...(createdComment ? { createdComment } : {}) }
            break
          }
          case 'feedback_list': {
            value = { ok: true, items: runtime.allUserFeedback(sessionId), pendingCount: runtime.pendingUserActions(sessionId).length }
            break
          }
          case 'feedback_add': {
            const item = runtime.addUserFeedback(sessionId, { kind: action.kind, panel: action.panel, targetPath: action.targetPath, summary: action.summary, detail: action.detail })
            value = { ok: true, item, pendingCount: runtime.pendingUserActions(sessionId).length }; break
          }
          case 'feedback_ack': {
            const acked = runtime.acknowledgeUserFeedback(sessionId, action.ids)
            value = { ok: true, acknowledged: acked, pendingCount: runtime.pendingUserActions(sessionId).length }; break
          }
          case 'feedback_delete': {
            const removed = runtime.deleteUserFeedback(sessionId, action.ids)
            value = { ok: true, removed, pendingCount: runtime.pendingUserActions(sessionId).length }; break
          }
          case 'reports_catalog': {
            const session = runtime.readSession(sessionId)
            const allowedProjectRoots = [session.projectPath, session.workspacePath].filter((v): v is string => Boolean(v))
            let projectRoot: string | undefined
            if (action.projectPath) {
              const resolved = resolveProjectPath(action.projectPath)
              if (allowedProjectRoots.length > 0 && !allowedProjectRoots.some((root) => isWithinDir(root, resolved))) {
                throw new CoreError('REPORT_UNAVAILABLE', '报告目录不在当前会话绑定的工程范围内。')
              }
              projectRoot = resolved
            } else {
              projectRoot = session.projectPath || session.workspacePath
            }
            value = buildReportsCatalog(runtime.paths.reportsRoot, session, projectRoot)
            break
          }
          case 'report_file': {
            const session = runtime.readSession(sessionId)
            const target = path.resolve(action.filePath)
            if (!existsSync(target)) throw new CoreError('REPORT_UNAVAILABLE', '指定的报告文件不存在。')
            const realTarget = await realpath(target)
            const allowedRoots = sessionAllowedArtifactRoots(runtime.paths.reportsRoot, session)
            let permitted = false
            for (const root of allowedRoots) {
              if (!existsSync(root)) continue
              try { if (isInsideRoot(await realpath(root), realTarget)) { permitted = true; break } } catch { /* ignore */ }
            }
            if (!permitted) throw new CoreError('REPORT_UNAVAILABLE', '报告路径不在允许的会话目录范围内。')
            const rawText = await readFile(realTarget, 'utf8')
            if (realTarget.endsWith('.json')) {
              value = { ok: true, kind: 'json', data: JSON.parse(rawText), path: realTarget }
            } else {
              value = { ok: true, kind: 'text', text: rawText.slice(0, 120_000), path: realTarget }
            }
            break
          }
          case 'environment': value = await runtime.environmentStatus(action.projectPath); break
          case 'prepare': value = await runtime.prepareAssets(undefined, action.projectPath); break
          case 'build': value = runtime.startBuild(action.projectPath, action.task, sessionId); break
          case 'run': value = runtime.runClient(action.projectPath, undefined, sessionId); break
          case 'stop': value = runtime.stopJob(action.jobId, sessionId); break
          case 'runtime': value = await runtime.runtimeStatus(action.instanceId, sessionId); break
          case 'gui-texture': value = guiTextureWorkspace(action.request); break
          case 'quest': {
            runtime.updateSession(sessionId, { workspacePath: action.request.workspacePath })
            value = questWorkspace(action.request.workspacePath, action.request); break
          }
          case 'pack_discover': value = await discoverPack(discovery(), action.request); break
          case 'pack_baseline': value = await packBaseline(discovery(), action.request); break
          case 'pack_workspace': value = await packWorkspaceAction(discovery(), action.request); break
          case 'bridge_scaffold': value = await bridgeScaffold(action.request); break
          case 'transform': value = await transformAction(action.request); break
          case 'builds': {
            const project = inspectFabricProject(resolveProjectPath(action.projectPath))
            if (!project.valid) throw new CoreError('PROJECT_UNAVAILABLE', '回放需要一个有效的 Fabric 工程。')
            if (!viewer) runtime.updateSession(sessionId, { projectPath: project.path })
            const listed = buildWorkspace(runtime.paths, { action: 'list', projectPath: project.path }) as { builds?: Array<{ buildId: string; name?: string; revision?: string; blockCount?: number; size?: [number, number, number] }> }
            const builds = (listed.builds ?? []).filter((build) => build.blockCount !== undefined)
            value = { ok: true, builds: builds.map((build) => ({ buildId: build.buildId, name: build.name, revision: build.revision, blockCount: build.blockCount, size: build.size })) }
            break
          }
          case 'build_replay': {
            const project = inspectFabricProject(resolveProjectPath(action.projectPath))
            if (!project.valid) throw new CoreError('PROJECT_UNAVAILABLE', '回放需要一个有效的 Fabric 工程。')
            if (!viewer) runtime.updateSession(sessionId, { projectPath: project.path })
            const replay = readBuildForReplay(project.path, action.buildId)
            const color = previewColorResolver(runtime.paths, project.minecraftVersion)
            const textures: Record<number, string> = {}
            replay.palette.forEach((state, index) => {
              if (state.id === 'minecraft:air') return
              const tile = previewBlockTexture(runtime.paths, state, project.minecraftVersion)
              if (tile) {
                try { textures[index] = pngDataUrl(encodePng({ width: tile.width, height: tile.height, data: tile.data })) } catch { /* fall through to colour */ }
              }
            })
            const colors = replay.palette.map((state) => color(state))
            value = { ok: true, ...replay, textures, colors, textured: Object.keys(textures).length > 0 }
            break
          }
          case 'snapshot': value = await runtime.snapshot(action.instanceId, undefined, sessionId); break
          case 'test': {
            const mode = action.mode ?? 'live'
            const headlessLane = mode === 'headless' || (mode === 'auto' && !runtime.hasLiveInstance(action.instanceId, sessionId))
            if (!headlessLane) await runtime.assertNoManualTakeover(action.instanceId, sessionId)
            value = runtime.startTest(action.spec, action.instanceId, sessionId, { mode, projectPath: action.projectPath })
            break
          }
          case 'takeover': value = await runtime.control(action.action, action.instanceId, sessionId); break
          case 'screenshot': {
            const result = await runtime.screenshot(action.instanceId, sessionId, { hideObserverHud: action.hideObserverHud })
            const base64 = result.data.base64
            value = typeof base64 === 'string' && base64.length <= 16 * 1024 * 1024 && /^[A-Za-z0-9+/=\r\n]+$/.test(base64)
              ? { ok: result.ok, image: `data:image/png;base64,${base64}`, path: result.data.path }
              : { ok: false, code: 'SCREENSHOT_UNAVAILABLE', error: result.error || 'Observer did not return image data' }
            break
          }
          case 'capture_sequence': {
            const seq = await runtime.captureSequence({
              mode: action.mode,
              frames: action.frames,
              intervalMs: action.intervalMs,
              preRoll: action.preRoll,
              triggerCommands: action.triggerCommands,
              tickRate: action.tickRate,
              durationMs: action.durationMs,
              maxFrames: action.maxFrames,
              scale: action.scale,
              format: action.format,
              readback: action.readback,
              view: action.view,
              hideObserverHud: action.hideObserverHud,
              label: action.label
            }, action.instanceId, sessionId)
            const b64 = seq.data.contactSheetBase64
            value = {
              ...seq.data,
              ok: seq.ok,
              ...(typeof b64 === 'string' ? { contactSheetImage: `data:image/png;base64,${b64}` } : {}),
              ...(seq.error ? { error: seq.error } : {})
            }
            break
          }
          case 'source_overview': {
            const root = sourceOptionalProject(action.projectPath)
            const cacheRoot = root ? await sourceCacheRoot(root) : undefined
            value = {
              ok: true,
              journey: runtime.readSourceJourney(sessionId),
              source: sourceStatus(root, { cacheRoot }),
              journeys: SOURCE_JOURNEYS.map((journey) => ({ ...journey, ...sourceJourneySummary(journey) })),
              viewer
            }
            break
          }
          case 'source_station': {
            const guide = readGuideStation(action.journeyId, action.stationId)
            if (!guide) throw new CoreError('STATION_NOT_FOUND', '没有找到这一站导览，请刷新后重试。')
            const base = { journey: guide.journey, station: guide.station, stationIndex: guide.stationIndex }
            const root = sourceOptionalProject(action.projectPath)
            if (!root) {
              value = { ok: true, guide: base, sourceUnavailable: '这个会话还没有绑定工程；故事可以阅读，源码位置暂时无法定位。', sourceUnavailableCode: 'SOURCE_PROJECT_REQUIRED' }
              break
            }
            const cacheRoot = await sourceCacheRoot(root)
            const read = readStationSource(root, action.journeyId, action.stationId, { cacheRoot })
            value = read.ok
              ? { ok: true, guide: base, source: read.value }
              : { ok: true, guide: base, sourceUnavailable: read.message, sourceUnavailableCode: read.code }
            break
          }
          case 'source_read': {
            const root = sourceProject(action.projectPath)
            const cacheRoot = await sourceCacheRoot(root)
            if (action.kind === 'vanilla') {
              if (!action.className) throw new CoreError('INVALID_ARGUMENT', '阅读原版源码需要类名。')
              const read = readVanillaSource(root, {
                className: action.className,
                ...(action.member ? { member: action.member } : {}),
                ...(action.memberKind ? { memberKind: action.memberKind } : {}),
                ...(action.occurrence ? { occurrence: action.occurrence } : {})
              }, { cacheRoot })
              if (!read.ok) throw new CoreError(read.code, read.message)
              value = { ok: true, source: read.value }
            } else {
              if (!action.path) throw new CoreError('INVALID_ARGUMENT', '阅读模组源码需要工程内 Java 文件路径。')
              const read = readModSource(root, action.path, {
                mapping: sourceStatus(root, { cacheRoot }).mapping,
                ...(action.lineStart ? { lineStart: action.lineStart } : {}),
                ...(action.lineEnd ? { lineEnd: action.lineEnd } : {})
              })
              if (!read.ok) throw new CoreError(read.code, read.message)
              value = { ok: true, source: read.value }
            }
            break
          }
          case 'source_search': {
            const root = sourceOptionalProject(action.projectPath)
            const cacheRoot = root ? await sourceCacheRoot(root) : undefined
            value = { ok: true, ...searchSource(root, action.query, { cacheRoot }) }
            break
          }
          case 'source_prepare': {
            const root = sourceProject(action.projectPath)
            value = await runtime.startSourcePrepare(root, sessionId)
            break
          }
          case 'atlas_overview': {
            const root = sourceOptionalProject(action.projectPath)
            const cacheRoot = root ? await sourceCacheRoot(root) : undefined
            const index = await loadSourceAtlas(root, { cacheRoot })
            value = {
              ok: true,
              revision: index.revision,
              status: index.status,
              root: atlasNodeDetail(index, 'root'),
              live: atlasLive(index, runtime.readSourceJourney(sessionId)),
              viewer
            }
            break
          }
          case 'atlas_node': {
            const root = sourceOptionalProject(action.projectPath)
            const cacheRoot = root ? await sourceCacheRoot(root) : undefined
            const index = await loadSourceAtlas(root, { cacheRoot })
            const node = atlasNodeDetail(index, action.nodeId, { ...(action.offset !== undefined ? { offset: action.offset } : {}), ...(action.limit !== undefined ? { limit: action.limit } : {}) })
            if (!node) throw new CoreError('ATLAS_NODE_NOT_FOUND', '图谱里没有这张卡片；它可能属于另一个工程，或索引刚刚更新，请回到顶层重新进入。')
            value = { ok: true, revision: index.revision, node }
            break
          }
          case 'atlas_search': {
            const root = sourceOptionalProject(action.projectPath)
            const cacheRoot = root ? await sourceCacheRoot(root) : undefined
            const index = await loadSourceAtlas(root, { cacheRoot })
            value = { ok: true, revision: index.revision, hits: searchAtlas(index, action.query) }
            break
          }
          case 'atlas_relations': {
            const root = sourceOptionalProject(action.projectPath)
            const cacheRoot = root ? await sourceCacheRoot(root) : undefined
            const index = await loadSourceAtlas(root, { cacheRoot })
            const node = atlasNodeDetail(index, action.nodeId, { limit: 1 })
            if (!node) throw new CoreError('ATLAS_NODE_NOT_FOUND', '图谱里没有这张卡片；它可能属于另一个工程，或索引刚刚更新，请回到顶层重新进入。')
            value = { ok: true, revision: index.revision, node: node.node, relations: node.relations }
            break
          }
          case 'atlas_live': {
            const root = sourceOptionalProject(action.projectPath)
            const cacheRoot = root ? await sourceCacheRoot(root) : undefined
            const index = await loadSourceAtlas(root, { cacheRoot })
            value = { ok: true, revision: index.revision, live: atlasLive(index, runtime.readSourceJourney(sessionId)) }
            break
          }
          case 'atlas_focus': {
            const root = sourceOptionalProject(action.projectPath)
            const cacheRoot = root ? await sourceCacheRoot(root) : undefined
            const index = await loadSourceAtlas(root, { cacheRoot })
            const now = new Date().toISOString()
            const target = action.target as never
            const stamp = `${Date.now().toString(36)}_${randomUUID().slice(0, 6)}`
            const journey = {
              version: 1 as const,
              revision: 0,
              updatedAt: now,
              looks: action.target ? [{ id: `stage_look_${stamp}`, at: now, via: 'tool' as const, target, ...(action.reason ? { reason: action.reason } : {}) }] : [],
              changes: action.change ? [{
                id: `stage_change_${stamp}`, createdAt: now, updatedAt: now,
                title: action.change.title, current: action.change.current, desired: action.change.desired,
                ...(action.target ? { target } : {}),
                modFiles: action.change.modFiles ?? [],
                status: action.change.status ?? 'editing',
                observedFiles: []
              }] : []
            }
            const live = atlasLive(index, journey as never)
            if (action.target?.kind === 'mod' && action.target.path) {
              const fileId = atlasId('mf', action.target.path)
              if (index.nodes[fileId]) {
                const fileName = path.basename(action.target.path)
                const trail = [{ id: 'root', name: '全部' }, { id: 'd:mod', name: '你的模组' }, { id: fileId, name: fileName }]
                for (const look of live.looks) { look.nodeId = fileId; look.trail = trail }
                for (const change of live.changes) { change.nodeId = fileId; change.trail = trail; change.modNodeIds = [fileId] }
              }
            }
            value = { ok: true, revision: index.revision, live }
            break
          }
          case 'source_job': {
            if (viewer) {
              const saved = runtime.readSession(sessionId).jobs.find((job) => job.id === action.jobId)
              value = { ok: true, job: saved ? compactSourceJob(saved as unknown as Record<string, unknown>) : null }
              break
            }
            const job = runtime.jobStatus(action.jobId, sessionId)
            if (!('status' in job)) throw new CoreError('JOB_NOT_FOUND', '找不到这个源码准备作业，可能属于其他会话。')
            value = { ok: true, job: compactSourceJob(job as unknown as Record<string, unknown>) }
            break
          }
          case 'plugin_update_check': value = await updates.check({ manual: true }); break
          case 'plugin_update_install': value = await updates.install(action.version, action.confirm); break
          case 'plugin_update_preferences': value = await updates.setAutoCheck(action.autoCheck); break
        }
        const event = browserEvent(action)
        if (!viewer) recordFilmFromBrowserAction(runtime, sessionId, action, value)
        if (event && !viewer) {
          try {
            runtime.recordEvent(sessionId, { kind: event.kind, operation: event.operation, summary: event.summary, source: 'browser' })
          } catch { /* feed write must never turn a succeeded user action into a failure */ }
          if (FEEDBACK_WORTHY.has(event.feedbackKey)) {
            try {
              runtime.addUserFeedback(sessionId, {
                kind: event.kind === 'profile_write' ? 'config_changed' : event.kind === 'plan_save' ? 'plan_comment' : 'asset_edited',
                panel: event.kind === 'plan_save' ? 'plan' : event.kind,
                ...(event.targetPath ? { targetPath: event.targetPath } : {}),
                summary: event.summary
              }, { recordFeed: false })
            } catch { /* session might be read-only */ }
          }
        }
        json(200, value)
      } catch (cause) {
        const code = cause instanceof CoreError
          ? cause.code
          : cause instanceof SyntaxError
            ? 'INVALID_JSON'
            : typeof (cause as { code?: unknown } | null | undefined)?.code === 'string'
              ? String((cause as { code: string }).code)
              : 'OPERATION_FAILED'
        json(cause instanceof SyntaxError ? 400 : 200, { ok: false, code, error: cause instanceof Error ? cause.message : String(cause) })
      }
    } catch (cause) {
      sendJson(response, 500, { ok: false, code: 'INTERNAL_ERROR', error: String(cause) })
    }
  })
  server.requestTimeout = 180_000
  server.headersTimeout = 15_000

  const listen = (value: number) => new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => reject(err)
    server.once('error', onError)
    server.listen(value, '127.0.0.1', () => {
      server.removeListener('error', onError)
      const addr = server.address()
      if (addr && typeof addr !== 'string') origin = `http://127.0.0.1:${addr.port}`
      resolve()
    })
  })
  const candidates: number[] = exactPort
    ? (port > 0 ? [port] : [0])
    : port > 0
      ? [port, ...(options.preferredPorts ?? []), 0]
      : options.preferredPorts && options.preferredPorts.length > 0
        ? [...options.preferredPorts, 0]
        : [0]

  const cleanupResources = () => {
    clearInterval(keepalive)
    cancelAutoReopen()
    updates.dispose()
    unsubscribeRuntime()
    watcher.close()
  }

  let bound = false
  let lastError: unknown
  for (const candidate of candidates) {
    try {
      await listen(candidate)
      bound = true
      if (port > 0 && candidate !== port) {
        process.stderr.write(`ModCrafting: port ${port} is busy, the workbench switched to port ${(server.address() as { port: number }).port}\n`)
      }
      break
    } catch (cause) {
      lastError = cause
      if ((cause as { code?: string })?.code !== 'EADDRINUSE') {
        cleanupResources()
        throw cause
      }
    }
  }
  if (!bound) {
    cleanupResources()
    throw lastError ?? Error('WORKBENCH_LISTEN_FAILED')
  }

  const actualPort = (server.address() as { port: number }).port
  origin = `http://127.0.0.1:${actualPort}`
  if (!viewer) writeWorkbenchState(runtime.paths.dataRoot, { origin, port: actualPort, backendId: runtime.backendId, pid: process.pid, startedAt: new Date().toISOString() })
  updates.startAutoCheck()

  let bootstrap = ''
  if (options.bootstrapSession) {
    let bootSessionId = ''
    let bootProject: string | undefined
    const cwd = options.cwd ? path.resolve(options.cwd) : undefined
    if (cwd && existsSync(cwd)) {
      const existingId = runtime.sessionIdForPath(cwd)
      if (existingId) {
        try {
          const resumed = runtime.resumeSession(existingId)
          bootSessionId = resumed.sessionId
          bootProject = resumed.projectPath || resumed.workspacePath || cwd
        } catch { /* another backend owns it */ }
      }
      if (!bootSessionId) {
        const isPack = existsSync(path.join(cwd, 'pack.json')) || existsSync(path.join(cwd, '.modcrafting', 'workspace.json'))
        const inspected = inspectFabricProject(cwd)
        const hasPlan = existsSync(path.join(cwd, '.modcrafting', 'plan.md'))
        if (isPack || inspected.valid || hasPlan) {
          const label = inspected.modId || path.basename(cwd) || '本地工作台'
          const created = runtime.createSession({ name: label, projectPath: cwd, workspacePath: cwd, workspaceKind: isPack ? 'modpack' : 'mod' })
          bootSessionId = created.sessionId
          bootProject = cwd
        }
      }
    }
    if (!bootSessionId) {
      bootSessionId = runtime.createSession({ name: '本地工作台' }).sessionId
    }
    bootstrap = `&sessionId=${bootSessionId}&backendId=${runtime.backendId}${bootProject ? `&project=${encodeURIComponent(bootProject)}` : ''}`
  }

  let closing: Promise<void> | undefined
  let markClosed!: () => void
  const closed = new Promise<void>((resolve) => { markClosed = resolve })
  const close = () => closing ??= new Promise<void>((resolve, reject) => {
    isClosing = true
    if (idleTimer) clearInterval(idleTimer)
    cleanupResources()
    for (const client of [...sseClients]) {
      try { client.response.end() } catch { /* ignore */ }
    }
    sseClients.clear()
    if (!viewer) {
      clearWorkbenchState(runtime.paths.dataRoot, runtime.backendId)
      for (const sid of touchedUploadSessions) {
        try { rmSync(path.join(runtime.paths.dataRoot, 'texture-uploads', sid), { recursive: true, force: true }) } catch { /* ignore */ }
      }
      touchedUploadSessions.clear()
    }
    server.close((error) => { markClosed(); error ? reject(error) : resolve() })
    server.closeIdleConnections()
    server.closeAllConnections?.()
  })
  // The offline viewer is an on-demand process; exit once nobody has watched for a while.
  let idleTimer: ReturnType<typeof setInterval> | undefined
  if (viewer) {
    idleTimer = setInterval(() => {
      if (sseClients.size === 0 && Date.now() - lastActivity >= viewerIdleMs) void close()
    }, Math.min(30_000, Math.max(250, Math.floor(viewerIdleMs / 2))))
    idleTimer.unref()
  }
  return {
    url: `${origin}/#token=${token}${bootstrap}`,
    origin,
    port: actualPort,
    hasActiveClient: (sessionId?: string) => {
      if (!sessionId) return sseClients.size > 0
      for (const client of sseClients) if (client.sessionId === sessionId) return true
      return false
    },
    notifyNavigate: (sessionId: string, view: string, targetProjectPath?: string) => {
      if (targetProjectPath) watcher.watch(targetProjectPath)
      return broadcastSession(sessionId, 'navigate', { view, ...(targetProjectPath ? { projectPath: targetProjectPath } : {}), at: new Date().toISOString() })
    },
    close,
    closed,
    autoReopenForTesting: async () => {
      while (autoReopenTimer) await new Promise<void>((resolve) => setTimeout(resolve, 10))
      await (lastAutoReopen ?? Promise.resolve())
      return lastAutoReopen ?? {}
    }
  }
}

/** Browser half of the process reel: mirror saved textures/models/builds/reports into the session film. */
function recordFilmFromBrowserAction(runtime: FabricRuntime, sessionId: string, action: BrowserAction, value: unknown): void {
  try {
    if (!value || typeof value !== 'object' || (value as { ok?: unknown }).ok === false) return
    const record = value as Record<string, unknown>
    const request = 'request' in action && action.request && typeof action.request === 'object'
      ? action.request as Record<string, unknown>
      : undefined
    switch (action.operation) {
      case 'native_texture_save': {
        if (typeof record.textureId === 'string' && typeof record.image === 'string') {
          runtime.recordFilmTexture(sessionId, action.projectPath, {
            textureId: record.textureId,
            image: record.image,
            revision: typeof record.revision === 'string' ? record.revision : null,
            texturePath: action.texturePath
          })
        }
        break
      }
      case 'native_model_save': {
        runtime.recordFilmNativeModel(sessionId, action.projectPath, typeof record.id === 'string' ? record.id : action.modelId, typeof record.revision === 'string' ? record.revision : undefined)
        break
      }
      case 'texture': {
        if (request?.action === 'save' && typeof record.textureId === 'string' && typeof record.image === 'string') {
          runtime.recordFilmTexture(sessionId, typeof request.projectPath === 'string' ? request.projectPath : undefined, {
            textureId: record.textureId,
            image: record.image,
            revision: typeof record.revision === 'string' ? record.revision : null
          })
        }
        break
      }
      case 'content': {
        const document = record.document as { id?: string; revision?: string; value?: { voxel?: unknown } } | undefined
        if (request?.action === 'save' && document?.value?.voxel && typeof document.id === 'string') {
          runtime.recordFilmVoxel(sessionId, typeof request.projectPath === 'string' ? request.projectPath : undefined, document.id, document.value.voxel, document.revision)
        }
        break
      }
      case 'report_file': {
        if (record.kind === 'json' && record.data && typeof record.data === 'object') {
          runtime.recordFilmReportOnly(sessionId, typeof record.path === 'string' ? record.path : undefined, record.data as Record<string, unknown>)
        }
        break
      }
    }
  } catch { /* process reel recording is best-effort */ }
}
