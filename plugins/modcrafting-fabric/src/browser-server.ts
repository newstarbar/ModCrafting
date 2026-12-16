import { createServer, type ServerResponse } from 'node:http'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import {
  FabricRuntime, CoreError, inspectFabricProject, resolveProjectPath, validateFabricProject,
  recipeWorkspace, recipeRequestSchema, contentWorkspace, contentRequestSchema,
  textureWorkspace, textureRequestSchema, guiTextureWorkspace, guiTextureRequestSchema,
  isPng, gateFabricProject, questWorkspace, questRequestSchema, readQuestBook,
  discoverPack, packDiscoverRequestSchema, packBaseline, packBaselineRequestSchema,
  packWorkspaceAction, packActionRequestSchema, bridgeScaffold, bridgeScaffoldRequestSchema,
  transformAction, transformActionRequestSchema, workspaceRevisions, buildWorkspace,
  scanModProject, listNativeTextures, readNativeTexture, saveNativeTexture,
  listNativeModels, resolveNativeModel, saveNativeModelJson, readBlockstateJson,
  readNativeLang, saveNativeLang
} from '../../../packages/modcrafting-core/src/index.ts'
import { guiWorkspace, guiRequestSchema } from '../../../packages/modcrafting-core/src/gui-workspace.ts'
import { readBuildForReplay } from '../../../packages/modcrafting-core/src/build-workspace.ts'
import { previewBlockTexture, previewColorResolver } from '../../../packages/modcrafting-core/src/build-preview.ts'
import { encodePng, pngDataUrl } from '../../../packages/modcrafting-core/src/texture-png.ts'
import { visualAssets } from '../../../packages/modcrafting-core/src/visual-assets.ts'
import { discoveryReaderFor } from './registry-reader.ts'
import { ProjectWatcher } from './project-watcher.ts'
import { gameTestTemplate, gameTestSpecSchema, testProfileSchema, type GameFeatureType } from '../../../packages/modcrafting-core/src/domain.ts'

const projectPath = z.string().min(1), instanceId = z.string().min(1)
const feedbackKindSchema = z.enum(['asset_edited', 'plan_approved', 'plan_comment', 'issue_pin', 'config_changed'])
const actionSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('resume_session'), sessionId: z.string().uuid() }).strict(),
  z.object({ operation: z.literal('select_session'), sessionId: z.string().uuid() }).strict(),
  z.object({ operation: z.literal('select_member'), memberId: z.string().min(1).max(64) }).strict(),
  z.object({ operation: z.literal('profile_read'), projectPath: projectPath.optional() }).strict(),
  z.object({ operation: z.literal('profile_write'), projectPath: projectPath.optional(), profile: testProfileSchema, saveAsProjectDefault: z.boolean().default(false) }).strict(),
  z.object({ operation: z.literal('template'), featureType: z.enum(['new_item', 'new_block', 'new_recipe', 'entity_behavior', 'player_interaction', 'hud_gui']).default('new_item') }).strict(),
  z.object({ operation: z.literal('gui'), request: guiRequestSchema }).strict(),
  z.object({ operation: z.literal('visuals'), projectPath, itemIds: z.array(z.string().min(1).max(200)).max(80), textureIds: z.array(z.string().min(1).max(200)).max(16) }).strict(),
  z.object({ operation: z.literal('content'), request: contentRequestSchema }).strict(),
  z.object({ operation: z.literal('texture'), request: textureRequestSchema }).strict(),
  z.object({ operation: z.literal('recipe'), request: recipeRequestSchema }).strict(),
  z.object({ operation: z.literal('project'), projectPath }).strict(),
  z.object({ operation: z.literal('scan'), projectPath }).strict(),
  z.object({ operation: z.literal('validate'), projectPath }).strict(),
  z.object({ operation: z.literal('plan_read'), projectPath }).strict(),
  z.object({ operation: z.literal('native_textures'), projectPath }).strict(),
  z.object({ operation: z.literal('native_texture_read'), projectPath, texturePath: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('native_texture_save'), projectPath, texturePath: z.string().min(1), width: z.number().int().min(1).max(512), height: z.number().int().min(1).max(512), pixelsBase64: z.string().optional(), pngBase64: z.string().optional(), expectedRevision: z.string().nullable().optional() }).strict(),
  z.object({ operation: z.literal('native_models'), projectPath }).strict(),
  z.object({ operation: z.literal('native_model_read'), projectPath, modelId: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('native_model_save'), projectPath, modelId: z.string().min(1), json: z.record(z.string(), z.unknown()), expectedRevision: z.string().nullable().optional() }).strict(),
  z.object({ operation: z.literal('native_blockstate_read'), projectPath, name: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('native_lang_read'), projectPath }).strict(),
  z.object({ operation: z.literal('native_lang_save'), projectPath, zh_cn: z.record(z.string(), z.string()).optional(), en_us: z.record(z.string(), z.string()).optional(), expectedRevisions: z.object({ zh_cn: z.string().nullable().optional(), en_us: z.string().nullable().optional() }).optional() }).strict(),
  z.object({ operation: z.literal('reload_assets'), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('hotswap'), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('feedback_add'), kind: feedbackKindSchema, panel: z.string().min(1).max(64), targetPath: z.string().max(400).optional(), summary: z.string().min(1).max(400), detail: z.string().max(2000).optional() }).strict(),
  z.object({ operation: z.literal('feedback_ack'), ids: z.array(z.string().uuid()).max(50).optional() }).strict(),
  z.object({ operation: z.literal('environment'), projectPath: projectPath.optional() }).strict(),
  z.object({ operation: z.literal('prepare'), projectPath: projectPath.optional() }).strict(),
  z.object({ operation: z.literal('build'), projectPath, task: z.string().regex(/^[A-Za-z][A-Za-z0-9:.-]*$/).default('build') }).strict(),
  z.object({ operation: z.literal('run'), projectPath }).strict(),
  z.object({ operation: z.literal('stop'), jobId: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('runtime'), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('snapshot'), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('screenshot'), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('test'), instanceId: instanceId.optional(), spec: gameTestSpecSchema }).strict(),
  z.object({ operation: z.literal('takeover'), action: z.enum(['status', 'take', 'release']), instanceId: instanceId.optional() }).strict(),
  z.object({ operation: z.literal('gui-texture'), request: guiTextureRequestSchema }).strict(),
  z.object({ operation: z.literal('quest'), request: questRequestSchema }).strict(),
  z.object({ operation: z.literal('pack_discover'), request: packDiscoverRequestSchema }).strict(),
  z.object({ operation: z.literal('pack_baseline'), request: packBaselineRequestSchema }).strict(),
  z.object({ operation: z.literal('pack_workspace'), request: packActionRequestSchema }).strict(),
  z.object({ operation: z.literal('bridge_scaffold'), request: bridgeScaffoldRequestSchema }).strict(),
  z.object({ operation: z.literal('transform'), request: transformActionRequestSchema }).strict(),
  /** Saved builds for the replay panel; the path is always the session project. */
  z.object({ operation: z.literal('builds'), projectPath }).strict(),
  /** One saved build's blocks in replay order, plus its op labels. */
  z.object({ operation: z.literal('build_replay'), projectPath, buildId: z.string().regex(/^[a-z0-9_]{1,64}$/) }).strict()
])
export type BrowserAction = z.input<typeof actionSchema>
export type BrowserAssets = { html: string; js: string; css: string }
export interface BrowserViewHandle {
  url: string
  origin: string
  port: number
  hasActiveClient: (sessionId?: string) => boolean
  notifyNavigate: (sessionId: string, view: string, projectPath?: string) => boolean
  close: () => Promise<void>
}

/**
 * The browser writes are the half of the collaboration feed the Agent cannot
 * infer from files alone (it may not be active when the user clicks). Only
 * successful, mutating actions are recorded; reads and navigation stay silent.
 */
const BROWSER_WRITES: Record<string, readonly string[] | true> = {
  select_member: true,
  profile_write: true,
  prepare: true,
  build: true,
  run: true,
  stop: true,
  test: true,
  takeover: ['take', 'release'],
  bridge_scaffold: true,
  gui: ['save'],
  content: ['save', 'migrate'],
  texture: ['import', 'save', 'bind'],
  recipe: ['save', 'migrate'],
  'gui-texture': ['save'],
  native_texture_save: true,
  native_model_save: true,
  native_lang_save: true,
  reload_assets: true,
  hotswap: true,
  quest: ['save'],
  pack_baseline: ['write'],
  pack_workspace: ['create', 'save', 'add_entries', 'add_candidate', 'remove_entries', 'set_enabled', 'write_lock', 'solve', 'export'],
  transform: ['apply', 'rollback']
}
const BROWSER_LABELS: Record<string, string> = {
  select_member: '浏览器切换了成员工程',
  profile_write: '浏览器保存了本会话游戏设置',
  prepare: '浏览器准备了离线资料',
  build: '浏览器启动了构建',
  run: '浏览器启动了 Minecraft',
  stop: '浏览器停止了任务',
  test: '浏览器启动了游戏测试',
  'takeover.take': '浏览器手动接管了游戏控制',
  'takeover.release': '浏览器交还了 AI 控制',
  bridge_scaffold: '浏览器生成了桥接工程',
  'gui.save': '浏览器应用了界面变更',
  'content.save': '浏览器保存了内容',
  'content.migrate': '浏览器迁移了内容资源',
  'texture.import': '浏览器导入了贴图',
  'texture.save': '浏览器保存了贴图',
  'texture.bind': '浏览器绑定了贴图',
  'recipe.save': '浏览器保存了配方',
  'recipe.migrate': '浏览器迁移了配方',
  'gui-texture.save': '浏览器保存了 GUI 纹理',
  native_texture_save: '浏览器保存了原生贴图',
  native_model_save: '浏览器保存了原生 3D 模型',
  native_lang_save: '浏览器保存了中英语言表',
  reload_assets: '浏览器热重载了游戏资源',
  hotswap: '浏览器执行了 JDWP 代码热替换',
  'quest.save': '浏览器保存了任务书修改',
  'pack_baseline.write': '浏览器替换了通用底座',
  'pack_workspace.create': '浏览器创建了整合包',
  'pack_workspace.save': '浏览器保存了整合包清单',
  'pack_workspace.add_entries': '浏览器向整合包加入了条目',
  'pack_workspace.add_candidate': '浏览器向整合包加入了候选',
  'pack_workspace.remove_entries': '浏览器从整合包移除了条目',
  'pack_workspace.set_enabled': '浏览器切换了整合包条目',
  'pack_workspace.write_lock': '浏览器写入了整合包锁文件',
  'pack_workspace.solve': '浏览器求解了整合包',
  'pack_workspace.export': '浏览器导出了整合包',
  'transform.apply': '浏览器应用了改造',
  'transform.rollback': '浏览器回滚了改造'
}

/** Actions in the browser that represent human asset/config edits the AI should know about. */
const FEEDBACK_WORTHY: ReadonlySet<string> = new Set([
  'gui.save', 'content.save', 'texture.save', 'texture.bind', 'recipe.save', 'gui-texture.save',
  'native_texture_save', 'native_model_save', 'native_lang_save', 'quest.save', 'profile_write'
])

function nestedAction(action: BrowserAction): string | undefined {
  const request = (action as unknown as { request?: unknown }).request
  if (!request || typeof request !== 'object') return undefined
  const value = (request as { action?: unknown }).action
  return typeof value === 'string' ? value : undefined
}

/** Some actions (takeover) carry their sub-action at the top level, not under request. */
function topLevelAction(action: BrowserAction): string | undefined {
  const value = (action as unknown as { action?: unknown }).action
  return typeof value === 'string' ? value : undefined
}

function browserEvent(action: BrowserAction): { kind: string; summary: string; operation: string; feedbackKey: string } | undefined {
  const operation = nestedAction(action) ?? topLevelAction(action) ?? action.operation
  const allowed = BROWSER_WRITES[action.operation]
  if (allowed !== true && (!allowed || !allowed.includes(operation))) return undefined
  const feedbackKey = BROWSER_LABELS[`${action.operation}.${operation}`] ? `${action.operation}.${operation}` : action.operation
  const label = BROWSER_LABELS[action.operation] ?? BROWSER_LABELS[`${action.operation}.${operation}`]
  if (!label) return undefined
  const leaf = ((action as unknown as { request?: Record<string, unknown> }).request ?? action) as Record<string, unknown>
  const detail = ['level', 'entryId', 'textureId', 'recipeId', 'contentId', 'memberId'].map((key) => leaf[key]).find((value) => typeof value === 'string' && value)
  return { kind: action.operation, operation, feedbackKey, summary: detail ? `${label} · ${String(detail)}` : label }
}

/** Reuse a stable per-dataRoot 32-byte key so open browser tabs seamlessly reconnect across MCP restarts. */
function loadOrCreateAuthToken(dataRoot: string): string {
  try {
    mkdirSync(dataRoot, { recursive: true })
    const keyFile = path.join(dataRoot, 'workbench-auth.key')
    if (existsSync(keyFile)) {
      const existing = readFileSync(keyFile, 'utf8').trim()
      if (/^[0-9a-f]{64}$/i.test(existing)) return existing
    }
    const generated = randomBytes(32).toString('hex')
    const tmp = `${keyFile}.${process.pid}.tmp`
    writeFileSync(tmp, `${generated}\n`, { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, keyFile)
    return generated
  } catch {
    return randomBytes(32).toString('hex')
  }
}

function writeWorkbenchState(dataRoot: string, payload: { origin: string; port: number; backendId: string; pid: number; startedAt: string }): void {
  try {
    mkdirSync(dataRoot, { recursive: true })
    const file = path.join(dataRoot, 'workbench-state.json')
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
  } catch { /* non-fatal metadata file */ }
}

function clearWorkbenchState(dataRoot: string, backendId: string): void {
  try {
    const file = path.join(dataRoot, 'workbench-state.json')
    if (!existsSync(file)) return
    const current = JSON.parse(readFileSync(file, 'utf8')) as { backendId?: string }
    if (current.backendId === backendId) unlinkSync(file)
  } catch { /* ignore cleanup races */ }
}

function tokenMatches(suppliedRaw: string, expectedToken: string): boolean {
  const supplied = Buffer.from(suppliedRaw)
  const expected = Buffer.from(expectedToken)
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}

function sameDir(left?: string, right?: string): boolean {
  if (!left || !right) return false
  return path.resolve(left).replaceAll('\\', '/').toLowerCase() === path.resolve(right).replaceAll('\\', '/').toLowerCase()
}

type SseClient = { id: string; sessionId: string; response: ServerResponse }

/** Loopback visual workbench server sharing the MCP FabricRuntime owner. */
export async function startBrowserView(
  runtime: FabricRuntime,
  assets: BrowserAssets,
  port = 0,
  options: { embed?: boolean; bootstrapSession?: boolean; preferredPorts?: number[] } = {}
): Promise<BrowserViewHandle> {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('INVALID_BROWSER_PORT')
  const token = loadOrCreateAuthToken(runtime.paths.dataRoot)
  // Embedding only changes who may frame the static page. Host/Origin checks and the
  // 32-byte token still decide who may read or mutate API data.
  const frameAncestors = options.embed ? "frame-ancestors *" : "frame-ancestors 'none'"
  let origin = ''
  const discovery = () => discoveryReaderFor(runtime.paths.dataRoot)
  const sseClients = new Set<SseClient>()
  let sseSeq = 0

  const sendSse = (client: SseClient, eventType: string, data: unknown) => {
    try {
      sseSeq += 1
      client.response.write(`id: ${sseSeq}\nevent: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`)
    } catch {
      sseClients.delete(client)
    }
  }

  const broadcastSession = (sessionId: string | undefined, eventType: string, data: unknown): boolean => {
    let delivered = false
    for (const client of sseClients) {
      if (sessionId && client.sessionId !== sessionId) continue
      sendSse(client, eventType, data)
      delivered = true
    }
    return delivered
  }

  const watcher = new ProjectWatcher((change) => {
    const sessions = runtime.state().sessions ?? []
    for (const client of sseClients) {
      const session = sessions.find((row) => row.sessionId === client.sessionId)
      if (!session) continue
      if (sameDir(session.projectPath, change.root) || sameDir(session.workspacePath, change.root)) {
        sendSse(client, 'fs_changed', {
          scope: change.scope,
          paths: change.paths,
          timestamp: change.timestamp,
          revisions: workspaceRevisions({ workspacePath: session.workspacePath, projectPath: session.projectPath })
        })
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

  const unsubscribeRuntime = runtime.subscribe((event) => {
    if (event.type === 'session_updated') {
      if (event.session.projectPath) watcher.watch(event.session.projectPath)
      if (event.session.workspacePath) watcher.watch(event.session.workspacePath)
    }
    broadcastSession(event.sessionId, event.type, event)
  })

  const keepalive = setInterval(() => {
    for (const client of sseClients) {
      try { client.response.write(': ping\n\n') } catch { sseClients.delete(client) }
    }
  }, 15_000)
  keepalive.unref()

  const server = createServer(async (request, response) => {
    const json = (status: number, value: unknown) => { response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); response.end(JSON.stringify(value)) }
    response.setHeader('cache-control', 'no-store')
    response.setHeader('x-content-type-options', 'nosniff')
    response.setHeader('referrer-policy', 'no-referrer')
    response.setHeader('content-security-policy', `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; ${frameAncestors}; base-uri 'none'; form-action 'self'`)
    const url = new URL(request.url || '/', origin)
    const publicAssets: Record<string, [string, string]> = { '/': ['text/html; charset=utf-8', assets.html], '/view.js': ['text/javascript; charset=utf-8', assets.js], '/view.css': ['text/css; charset=utf-8', assets.css] }
    const isPublicStatic = request.method === 'GET' && Boolean(publicAssets[url.pathname])
    // Host blocks DNS rebinding; Origin and Fetch Metadata block cross-site actions.
    // When `--web-embed` is active, embedded webviews load `/` with `Sec-Fetch-Site: cross-site`;
    // allow that ONLY on the unauthenticated static shell while keeping `/api/*` strictly locked.
    const crossSiteBlocked = request.headers['sec-fetch-site'] === 'cross-site' && !(options.embed && isPublicStatic)
    if (request.headers.host !== origin.slice('http://'.length) || (request.headers.origin && request.headers.origin !== origin) || crossSiteBlocked) {
      json(403, { ok: false, code: 'ORIGIN_FORBIDDEN', error: 'Use the local browser URL' }); return
    }
    if (isPublicStatic) {
      const [type, contents] = publicAssets[url.pathname]; response.writeHead(200, { 'content-type': type }); response.end(contents); return
    }

    // SSE endpoint accepts token via Authorization header or query param (native EventSource cannot send custom headers).
    const isSse = request.method === 'GET' && url.pathname === '/api/events'
    const rawToken = (request.headers.authorization || '').replace(/^Bearer /, '') || (isSse ? (url.searchParams.get('token') || '') : '')
    if (!tokenMatches(rawToken, token)) {
      json(401, { ok: false, code: 'VIEW_AUTH_REQUIRED', error: 'Open the complete URL printed by the server' }); return
    }

    // Seamless reconnect handshake across MCP server restarts: authenticated by persisted token,
    // does NOT require matching the old backendId.
    if (request.method === 'GET' && url.pathname === '/api/bootstrap') {
      try {
        const preferred = url.searchParams.get('sessionId') || ''
        let sessions = runtime.state().sessions ?? []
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
      const suppliedBackend = String(request.headers['x-modcrafting-backend'] || (isSse ? url.searchParams.get('backendId') || '' : ''))
      if (suppliedBackend !== runtime.backendId) throw new CoreError('BACKEND_MISMATCH', '这个浏览器链接连接的不是原来的任务后端，请从当前任务重新打开工作台。')
      const sessionId = String(request.headers['x-modcrafting-session'] || (isSse ? url.searchParams.get('sessionId') || '' : ''))
      if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new CoreError('SESSION_REQUIRED', '工作台没有选择任务会话，请从当前任务链接重新打开。')

      if (isSse) {
        runtime.readSession(sessionId)
        ensureWatchingSession(sessionId)
        response.writeHead(200, {
          'content-type': 'text/event-stream; charset=utf-8',
          'cache-control': 'no-cache, no-store',
          connection: 'keep-alive',
          'x-accel-buffering': 'no'
        })
        const client: SseClient = { id: randomUUID(), sessionId, response }
        sseClients.add(client)
        sendSse(client, 'connected', { ok: true, backendId: runtime.backendId, sessionId, at: new Date().toISOString() })
        request.on('close', () => { sseClients.delete(client) })
        response.on('error', () => { sseClients.delete(client) })
        return
      }

      if (request.method === 'GET' && url.pathname === '/api/state') {
        const value = runtime.state(sessionId)
        const current = value.sessions?.find((row) => row.sessionId === value.sessionId)
        if (current?.projectPath) watcher.watch(current.projectPath)
        if (current?.workspacePath) watcher.watch(current.workspacePath)
        json(200, { ...value, revisions: workspaceRevisions({ workspacePath: current?.workspacePath, projectPath: current?.projectPath }) }); return
      }
      if (request.method === 'GET' && url.pathname === '/api/sessions') { json(200, { sessions: runtime.state(sessionId).sessions || [] }); return }
      if (request.method === 'GET' && url.pathname === '/api/quest-book') {
        const session = runtime.readSession(sessionId)
        const requested = url.searchParams.get('workspace') || session.workspacePath || session.projectPath
        if (!requested) throw new CoreError('WORKSPACE_REQUIRED', '工作台还没有绑定工作区；先在任务书面板顶部选择整合包目录。')
        if (session.workspacePath && path.resolve(session.workspacePath).toLowerCase() !== path.resolve(requested).toLowerCase()) {
          throw new CoreError('WORKSPACE_MISMATCH', '只能读取当前任务会话绑定的任务书；换一个整合包请新建任务会话。')
        }
        json(200, readQuestBook(requested, url.searchParams.get('member') || undefined, url.searchParams.get('locale') || undefined)); return
      }
      if (request.method === 'GET' && url.pathname.startsWith('/api/report/')) {
        const job = runtime.jobStatus(decodeURIComponent(url.pathname.slice('/api/report/'.length)), sessionId)
        if (!('result' in job) || typeof job.result?.reportPath !== 'string') throw new CoreError('REPORT_UNAVAILABLE', 'This job has no report')
        const root = await realpath(runtime.paths.reportsRoot), file = await realpath(job.result.reportPath)
        const relative = path.relative(root, file)
        if (relative.startsWith('..') || path.isAbsolute(relative) || !(await stat(file)).isFile()) throw new CoreError('REPORT_UNAVAILABLE', 'Report is outside the runtime report directory')
        json(200, JSON.parse(await readFile(file, 'utf8'))); return
      }
      if (request.method === 'POST' && url.pathname === '/api/texture-source') {
        const type = String(request.headers['content-type'] || '')
        if (!type.startsWith('image/png') && !type.startsWith('application/octet-stream')) { json(415, { ok: false, code: 'PNG_REQUIRED', error: '只接受 PNG 源图' }); return }
        const parts: Buffer[] = []; let length = 0
        for await (const part of request) {
          length += part.length
          if (length > 8 * 1024 * 1024) { json(413, { ok: false, code: 'SOURCE_TOO_LARGE', error: '源图超过 8MB' }); return }
          parts.push(part)
        }
        const bytes = Buffer.concat(parts)
        if (!isPng(bytes)) { json(400, { ok: false, code: 'SOURCE_INVALID', error: '文件不是有效的 PNG' }); return }
        const uploadRoot = path.join(runtime.paths.dataRoot, 'texture-uploads', sessionId)
        await mkdir(uploadRoot, { recursive: true })
        const sourceToken = randomUUID() + '.png'
        await writeFile(path.join(uploadRoot, sourceToken), bytes, { flag: 'wx' })
        json(200, { ok: true, sourceToken, size: bytes.length }); return
      }
      if (request.method !== 'POST' || url.pathname !== '/api/action') { json(404, { ok: false, code: 'NOT_FOUND' }); return }
      if (!request.headers['content-type']?.startsWith('application/json')) { json(415, { ok: false, code: 'JSON_REQUIRED' }); return }
      const parts: Buffer[] = []; let length = 0
      for await (const part of request) {
        length += part.length
        if (length > 256 * 1024) { json(413, { ok: false, code: 'REQUEST_TOO_LARGE' }); return }
        parts.push(part)
      }
      const parsed = actionSchema.safeParse(JSON.parse(Buffer.concat(parts).toString('utf8')))
      if (!parsed.success) { json(400, { ok: false, code: 'INVALID_ARGUMENT', error: parsed.error.message }); return }
      const action = parsed.data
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
          value = textureWorkspace(runtime.paths, action.request, { uploadRoot: path.join(runtime.paths.dataRoot, 'texture-uploads', sessionId) }); break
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
          value = { ok: true, session: session.status === 'ended' ? session : runtime.resumeSession(action.sessionId), readOnly: session.status === 'ended' }
          break
        }
        case 'select_member': value = { ok: true, session: runtime.selectMember(sessionId, action.memberId) }; break
        case 'profile_read': value = { ok: true, sessionId, profile: runtime.getTestProfile(sessionId, action.projectPath) }; break
        case 'profile_write': value = runtime.setTestProfile(sessionId, action.profile, { projectPath: action.projectPath, saveAsProjectDefault: action.saveAsProjectDefault }); break
        case 'template': value = { ok: true, spec: gameTestTemplate(action.featureType as GameFeatureType), schema: gameTestSpecSchema.toJSONSchema() }; break
        case 'project': {
          const root = resolveProjectPath(action.projectPath)
          const project = inspectFabricProject(root)
          watcher.watch(root)
          if (project.valid) runtime.updateSession(sessionId, { projectPath: project.path, currentModule: 'overview' })
          value = { ok: true, project }; break
        }
        case 'scan': {
          const root = resolveProjectPath(action.projectPath)
          watcher.watch(root)
          value = { ok: true, index: scanModProject(root) }; break
        }
        case 'native_textures': value = listNativeTextures(resolveProjectPath(action.projectPath)); break
        case 'native_texture_read': value = readNativeTexture(resolveProjectPath(action.projectPath), action.texturePath); break
        case 'native_texture_save': value = saveNativeTexture({ projectPath: resolveProjectPath(action.projectPath), texturePath: action.texturePath, width: action.width, height: action.height, pixelsBase64: action.pixelsBase64, pngBase64: action.pngBase64, expectedRevision: action.expectedRevision }); break
        case 'native_models': value = listNativeModels(resolveProjectPath(action.projectPath)); break
        case 'native_model_read': value = resolveNativeModel(resolveProjectPath(action.projectPath), action.modelId, runtime.paths); break
        case 'native_model_save': value = saveNativeModelJson({ projectPath: resolveProjectPath(action.projectPath), modelId: action.modelId, json: action.json, expectedRevision: action.expectedRevision }); break
        case 'native_blockstate_read': value = readBlockstateJson(resolveProjectPath(action.projectPath), action.name); break
        case 'native_lang_read': value = readNativeLang(resolveProjectPath(action.projectPath)); break
        case 'native_lang_save': value = saveNativeLang({ projectPath: resolveProjectPath(action.projectPath), zh_cn: action.zh_cn, en_us: action.en_us, expectedRevisions: action.expectedRevisions }); break
        case 'reload_assets': value = await runtime.reloadAssets(action.instanceId, sessionId); break
        case 'hotswap': {
          if (typeof (runtime as unknown as { hotswapClient?: (instanceId?: string, sessionId?: string) => Promise<Record<string, unknown>> }).hotswapClient === 'function') {
            value = await (runtime as unknown as { hotswapClient: (instanceId?: string, sessionId?: string) => Promise<Record<string, unknown>> }).hotswapClient(action.instanceId, sessionId)
          } else {
            value = { ok: false, code: 'HOTSWAP_UNAVAILABLE', error: 'JDWP 热替换引擎尚未就绪，请重启客户端加载 Java 变更。', restartRequired: true }
          }
          break
        }
        case 'validate': {
          const root = resolveProjectPath(action.projectPath)
          value = validateFabricProject(root); break
        }
        case 'plan_read': {
          const root = resolveProjectPath(action.projectPath)
          const userPlanFile = path.join(root, '.modcrafting', 'plan.md')
          const agentPlanFile = path.join(root, '.modcrafting', 'plan.agent.md')
          const readIfPresent = async (file: string) => existsSync(file) ? readFile(file, 'utf8') : undefined
          value = { ok: true, userPlan: await readIfPresent(userPlanFile), agentPlan: await readIfPresent(agentPlanFile) }; break
        }
        case 'feedback_add': {
          const item = runtime.addUserFeedback(sessionId, { kind: action.kind, panel: action.panel, targetPath: action.targetPath, summary: action.summary, detail: action.detail })
          value = { ok: true, item, pendingCount: runtime.pendingUserActions(sessionId).length }; break
        }
        case 'feedback_ack': {
          const acked = runtime.acknowledgeUserFeedback(sessionId, action.ids)
          value = { ok: true, acknowledged: acked, pendingCount: runtime.pendingUserActions(sessionId).length }; break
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
          runtime.updateSession(sessionId, { projectPath: project.path })
          const listed = buildWorkspace(runtime.paths, { action: 'list', projectPath: project.path }) as { builds?: Array<{ buildId: string; name?: string; revision?: string; blockCount?: number; size?: [number, number, number] }> }
          const builds = (listed.builds ?? []).filter(build => build.blockCount !== undefined)
          value = { ok: true, builds: builds.map(build => ({ buildId: build.buildId, name: build.name, revision: build.revision, blockCount: build.blockCount, size: build.size })) }
          break
        }
        case 'build_replay': {
          const project = inspectFabricProject(resolveProjectPath(action.projectPath))
          if (!project.valid) throw new CoreError('PROJECT_UNAVAILABLE', '回放需要一个有效的 Fabric 工程。')
          runtime.updateSession(sessionId, { projectPath: project.path })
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
          const colors = replay.palette.map(state => color(state))
          value = { ok: true, ...replay, textures, colors, textured: Object.keys(textures).length > 0 }
          break
        }
        case 'snapshot': value = await runtime.snapshot(action.instanceId, undefined, sessionId); break
        case 'test': await runtime.assertNoManualTakeover(action.instanceId, sessionId); value = runtime.startTest(action.spec, action.instanceId, sessionId); break
        case 'takeover': value = await runtime.control(action.action, action.instanceId, sessionId); break
        case 'screenshot': {
          const result = await runtime.screenshot(action.instanceId, sessionId)
          const base64 = result.data.base64
          value = typeof base64 === 'string' && base64.length <= 16 * 1024 * 1024 && /^[A-Za-z0-9+/=\r\n]+$/.test(base64)
            ? { ok: result.ok, image: `data:image/png;base64,${base64}`, path: result.data.path }
            : { ok: false, code: 'SCREENSHOT_UNAVAILABLE', error: result.error || 'Observer did not return image data' }
          break
        }
      }
      const event = browserEvent(action)
      if (event) {
        runtime.recordEvent(sessionId, { kind: event.kind, operation: event.operation, summary: event.summary, source: 'browser' })
        // Also queue human-in-the-loop asset/config edits so the AI automatically notices them on its next tool call.
        if (FEEDBACK_WORTHY.has(event.feedbackKey)) {
          try {
            runtime.addUserFeedback(sessionId, { kind: event.kind === 'profile_write' ? 'config_changed' : 'asset_edited', panel: event.kind, summary: event.summary }, { recordFeed: false })
          } catch { /* session might be read-only */ }
        }
      }
      json(200, value)
    } catch (cause) {
      json(cause instanceof SyntaxError ? 400 : 200, { ok: false, code: cause instanceof CoreError ? cause.code : cause instanceof SyntaxError ? 'INVALID_JSON' : 'OPERATION_FAILED', error: String(cause) })
    }
  })
  server.requestTimeout = 30000
  server.headersTimeout = 10000

  const listen = (value: number) => new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => reject(err)
    server.once('error', onError)
    server.listen(value, '127.0.0.1', () => { server.removeListener('error', onError); resolve() })
  })

  const candidates: number[] = port > 0
    ? [port, ...(options.preferredPorts ?? []), 0]
    : options.preferredPorts && options.preferredPorts.length > 0
      ? [...options.preferredPorts, 0]
      : [0]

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
      if ((cause as { code?: string })?.code !== 'EADDRINUSE') throw cause
    }
  }
  if (!bound) throw lastError ?? Error('WORKBENCH_LISTEN_FAILED')

  const actualPort = (server.address() as { port: number }).port
  origin = `http://127.0.0.1:${actualPort}`
  writeWorkbenchState(runtime.paths.dataRoot, { origin, port: actualPort, backendId: runtime.backendId, pid: process.pid, startedAt: new Date().toISOString() })

  const bootstrap = options.bootstrapSession ? `&sessionId=${runtime.createSession({ name: '本地工作台' }).sessionId}&backendId=${runtime.backendId}` : ''
  let closing: Promise<void> | undefined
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
    close: () => closing ??= new Promise<void>((resolve, reject) => {
      clearInterval(keepalive)
      unsubscribeRuntime()
      watcher.close()
      for (const client of sseClients) {
        try { client.response.end() } catch { /* ignore */ }
      }
      sseClients.clear()
      clearWorkbenchState(runtime.paths.dataRoot, runtime.backendId)
      server.close((error) => error ? reject(error) : resolve())
      server.closeIdleConnections()
      server.closeAllConnections?.()
    })
  }
}
