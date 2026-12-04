import { createServer } from 'node:http'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { FabricRuntime, CoreError, inspectFabricProject, resolveProjectPath, recipeWorkspace, recipeRequestSchema, contentWorkspace, contentRequestSchema, textureWorkspace, textureRequestSchema, guiTextureWorkspace, guiTextureRequestSchema, isPng, gateFabricProject, questWorkspace, questRequestSchema, readQuestBook, discoverPack, packDiscoverRequestSchema, packBaseline, packBaselineRequestSchema, packWorkspaceAction, packActionRequestSchema, bridgeScaffold, bridgeScaffoldRequestSchema, transformAction, transformActionRequestSchema, workspaceRevisions, buildWorkspace } from '../../../packages/modcrafting-core/src/index.ts'
import { guiWorkspace, guiRequestSchema } from '../../../packages/modcrafting-core/src/gui-workspace.ts'
import { readBuildForReplay } from '../../../packages/modcrafting-core/src/build-workspace.ts'
import { previewBlockTexture, previewColorResolver } from '../../../packages/modcrafting-core/src/build-preview.ts'
import { encodePng, pngDataUrl } from '../../../packages/modcrafting-core/src/texture-png.ts'
import { visualAssets } from '../../../packages/modcrafting-core/src/visual-assets.ts'
import { discoveryReaderFor } from './registry-reader.ts'
import { gameTestTemplate, gameTestSpecSchema, testProfileSchema, type GameFeatureType } from '../../../packages/modcrafting-core/src/domain.ts'

const projectPath = z.string().min(1), instanceId = z.string().min(1)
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

function browserEvent(action: BrowserAction): { kind: string; summary: string; operation: string } | undefined {
  const operation = nestedAction(action) ?? topLevelAction(action) ?? action.operation
  const allowed = BROWSER_WRITES[action.operation]
  if (allowed !== true && (!allowed || !allowed.includes(operation))) return undefined
  const label = BROWSER_LABELS[action.operation] ?? BROWSER_LABELS[`${action.operation}.${operation}`]
  if (!label) return undefined
  const leaf = ((action as unknown as { request?: Record<string, unknown> }).request ?? action) as Record<string, unknown>
  const detail = ['level', 'entryId', 'textureId', 'recipeId', 'contentId', 'memberId'].map((key) => leaf[key]).find((value) => typeof value === 'string' && value)
  return { kind: action.operation, operation, summary: detail ? `${label} · ${String(detail)}` : label }
}

/** Optional loopback view of an existing owner, never a second FabricRuntime. */
export async function startBrowserView(runtime: FabricRuntime, assets: BrowserAssets, port = 0, options: { embed?: boolean; bootstrapSession?: boolean } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('INVALID_BROWSER_PORT')
  const token = randomBytes(32).toString('hex')
  // Embedding only changes who may frame the page. Host/Origin/Fetch-Metadata checks and the
  // 32-byte token still decide who may read data, so `--web-embed` cannot widen data access.
  const frameAncestors = options.embed ? "frame-ancestors *" : "frame-ancestors 'none'"
  let origin = ''
  // One cache/client per process. The browser never calls a registry directly
  // (connect-src is 'self'), so the key stays in the Node process.
  const discovery = () => discoveryReaderFor(runtime.paths.dataRoot)
  const server = createServer(async (request, response) => {
    const json = (status: number, value: unknown) => { response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' }); response.end(JSON.stringify(value)) }
    response.setHeader('cache-control', 'no-store')
    response.setHeader('x-content-type-options', 'nosniff')
    response.setHeader('referrer-policy', 'no-referrer')
    response.setHeader('content-security-policy', `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; ${frameAncestors}; base-uri 'none'; form-action 'self'`)
    // Host blocks DNS rebinding; Origin and Fetch Metadata block cross-site actions.
    if (request.headers.host !== origin.slice('http://'.length) || request.headers.origin && request.headers.origin !== origin || request.headers['sec-fetch-site'] === 'cross-site') {
      json(403, { ok: false, code: 'ORIGIN_FORBIDDEN', error: 'Use the local browser URL' }); return
    }
    const url = new URL(request.url || '/', origin)
    const publicAssets: Record<string, [string, string]> = { '/': ['text/html; charset=utf-8', assets.html], '/view.js': ['text/javascript; charset=utf-8', assets.js], '/view.css': ['text/css; charset=utf-8', assets.css] }
    if (request.method === 'GET' && publicAssets[url.pathname]) {
      const [type, contents] = publicAssets[url.pathname]; response.writeHead(200, { 'content-type': type }); response.end(contents); return
    }
    const supplied = Buffer.from((request.headers.authorization || '').replace(/^Bearer /, ''))
    const expected = Buffer.from(token)
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) { json(401, { ok: false, code: 'VIEW_AUTH_REQUIRED', error: 'Open the complete URL printed by the server' }); return }
    try {
      if (request.headers['x-modcrafting-backend'] !== runtime.backendId) throw new CoreError('BACKEND_MISMATCH', '这个浏览器链接连接的不是原来的任务后端，请从当前任务重新打开工作台。')
      const sessionId = String(request.headers['x-modcrafting-session'] || '')
      if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new CoreError('SESSION_REQUIRED', '工作台没有选择任务会话，请从当前任务链接重新打开。')
      if (request.method === 'GET' && url.pathname === '/api/state') {
        const value = runtime.state(sessionId)
        // Fingerprints travel with the state the panels already poll, so a panel
        // can reload a file the Agent changed without a second round trip.
        const current = value.sessions?.find((row) => row.sessionId === value.sessionId)
        json(200, { ...value, revisions: workspaceRevisions({ workspacePath: current?.workspacePath, projectPath: current?.projectPath }) }); return
      }
      if (request.method === 'GET' && url.pathname === '/api/sessions') { json(200, { sessions: runtime.state(sessionId).sessions || [] }); return }
      if (request.method === 'GET' && url.pathname === '/api/quest-book') {
        // The query may name a workspace, but only the one this session owns:
        // a GET must not become a way to read an arbitrary directory.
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
          const project = inspectFabricProject(resolveProjectPath(action.projectPath))
          if (project.valid) runtime.updateSession(sessionId, { projectPath: project.path, currentModule: 'overview' })
          value = { ok: true, project }; break
        }
        case 'environment': value = await runtime.environmentStatus(action.projectPath); break
        case 'prepare': value = await runtime.prepareAssets(undefined, action.projectPath); break
        case 'build': value = runtime.startBuild(action.projectPath, action.task, sessionId); break
        case 'run': value = runtime.runClient(action.projectPath, undefined, sessionId); break
        case 'stop': value = runtime.stopJob(action.jobId, sessionId); break
        case 'runtime': value = await runtime.runtimeStatus(action.instanceId, sessionId); break
        case 'gui-texture': value = guiTextureWorkspace(action.request); break
        case 'quest': {
          // Opening the panel binds the session to the pack, so the read-only
          // `/api/quest-book` route can verify ownership without a second lookup.
          runtime.updateSession(sessionId, { workspacePath: action.request.workspacePath })
          value = questWorkspace(action.request.workspacePath, action.request); break
        }
        case 'pack_discover': value = await discoverPack(discovery(), action.request); break
        case 'pack_baseline': value = await packBaseline(discovery(), action.request); break
        case 'pack_workspace': value = await packWorkspaceAction(discovery(), action.request); break
        case 'bridge_scaffold': value = await bridgeScaffold(action.request); break
        case 'transform': value = await transformAction(action.request); break
        case 'builds': {
          // The replay panel reads saved builds of the project this session owns.
          // buildId is validated against the same id rule the build workspace uses,
          // so the request cannot name a directory of its own.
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
          // Textures come from the local client jar cache (extracted by
          // prepareVisualAssets) and are inlined only for this response. They are
          // never written into the project, the plugin or the repository.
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
          // Serve bridge image data only; never read an arbitrary bridge-supplied file path.
          value = typeof base64 === 'string' && base64.length <= 16 * 1024 * 1024 && /^[A-Za-z0-9+/=\r\n]+$/.test(base64)
            ? { ok: result.ok, image: `data:image/png;base64,${base64}`, path: result.data.path }
            : { ok: false, code: 'SCREENSHOT_UNAVAILABLE', error: result.error || 'Observer did not return image data' }
          break
        }
      }
      const event = browserEvent(action)
      if (event) runtime.recordEvent(sessionId, { ...event, source: 'browser' })
      json(200, value)
    } catch (cause) {
      json(cause instanceof SyntaxError ? 400 : 200, { ok: false, code: cause instanceof CoreError ? cause.code : cause instanceof SyntaxError ? 'INVALID_JSON' : 'OPERATION_FAILED', error: String(cause) })
    }
  })
  server.requestTimeout = 30000
  server.headersTimeout = 10000
  const listen = (value: number) => new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(value, '127.0.0.1', resolve) })
  try {
    await listen(port)
  } catch (cause) {
    // A busy fixed port must not kill the MCP server: fall back to an ephemeral port and say so.
    if (port === 0 || (cause as { code?: string })?.code !== 'EADDRINUSE') throw cause
    server.removeAllListeners('error')
    await listen(0)
    process.stderr.write(`ModCrafting: port ${port} is busy, the workbench switched to an ephemeral port\n`)
  }
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  // `--web-only` has no MCP caller to hand the fragment over, so bind a starter session directly.
  const bootstrap = options.bootstrapSession ? `&sessionId=${runtime.createSession({ name: '本地工作台' }).sessionId}&backendId=${runtime.backendId}` : ''
  let closing: Promise<void> | undefined
  return {
    url: `${origin}/#token=${token}${bootstrap}`,
    close: () => closing ??= new Promise<void>((resolve, reject) => { server.close((error) => error ? reject(error) : resolve()); server.closeIdleConnections() })
  }
}
