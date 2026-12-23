import * as fs from 'node:fs'
import * as path from 'node:path'
import { z } from 'zod'
import {
  FabricRuntime, CoreError, resolveProjectPath, FABRIC_TARGET,
  inspectFabricProject, lookupMinecraftData, materializeProject, scaffoldCodeFirstMod,
  scanModProject, searchFabricDocs, searchWiki, projectRuntimePaths, validateFabricProject,
  recipeWorkspace, recipeRequestSchema, gameTestSpecSchema, gameTestTemplate,
  unsupportedGameTestEvidence, MAX_BATCH_TESTS,
  testProfileSchema,
  type GameFeatureType, type ProjectWrapper, type RuntimePaths,
  voxelWorkspace, voxelRequestSchema, resolveTarget, targetSummary, matrix, getRegistry,
  summarize, capabilitiesFor, panelIdSchema, workspaceKinds,
  listNativeSounds,
  listNativeModels, resolveNativeModel, saveNativeModelJson, readBlockstateJson,
  readNativeLang, saveNativeLang, searchClasspathSymbols, inspectClasspathClass,
  readPlanWorkspace, savePlanDocument, updatePlanMeta
} from '../../../../packages/modcrafting-core/src/index.ts'
import { registerSourceTools } from './source-tools.ts'
import type { BrowserViewHandle } from '../browser-server.ts'
import { openWorkbench } from '../workbench.ts'
import { error, imageResult, metaFor, result } from '../output.ts'
import { executeTextureTool, textureToolDescription, textureToolInputSchema } from '../texture-tool.ts'
import type { BundledObserver } from '../../../../packages/modcrafting-core/src/runtime.ts'

export type ToolRegistrar = (name: string, meta: unknown, handler: (request: any, extra: any) => Promise<any>) => void

export interface ToolContext {
  registerTool: ToolRegistrar
  runtime: FabricRuntime
  paths: RuntimePaths
  version: string
  browser?: BrowserViewHandle
  defaultWorkbenchMode: 'system' | 'builtin' | 'link'
  wrapper: ProjectWrapper
  observer?: BundledObserver
}

const INPUT_ACTIONS = ['key_down', 'key_up', 'key_press', 'press_key', 'mouse_click', 'mouse_move', 'scroll', 'click_at', 'click_widget', 'click_slot', 'set_text', 'forward', 'back', 'left', 'right', 'jump', 'sneak', 'sprint', 'use', 'attack', 'inventory', 'drop', 'swap_hands'] as const

export function compactJob(job: unknown, tail = 40) {
  if (!job || typeof job !== 'object') return job
  const record = job as Record<string, unknown>
  if (!Array.isArray(record.output)) return job
  const output = record.output as unknown[]
  return { ...record, output: output.slice(-tail), outputLines: output.length, outputTruncated: Math.max(0, output.length - tail) }
}

/** Compact session jobs so mod_session responses never blow host token limits after 40+ runs. */
export function compactSession(session: unknown) {
  if (!session || typeof session !== 'object') return session
  const record = session as Record<string, unknown>
  if (!Array.isArray(record.jobs)) return session
  const jobs = record.jobs as Array<Record<string, unknown>>
  const recentJobs = jobs.slice(-25).map((j) => compactJob(j, 12))
  return {
    ...record,
    jobs: recentJobs,
    totalJobs: jobs.length,
    jobsOmitted: Math.max(0, jobs.length - recentJobs.length)
  }
}

export function compactStatus(value: Record<string, unknown>) {
  const next = { ...value }
  if (next.job) next.job = compactJob(next.job)
  if (next.preparation && typeof next.preparation === 'object') {
    const preparation = { ...(next.preparation as Record<string, unknown>) }
    if (preparation.job) preparation.job = compactJob(preparation.job)
    next.preparation = preparation
  }
  return next
}

export function briefStatus(value: Record<string, unknown>) {
  const preparation = value.preparation && typeof value.preparation === 'object' ? value.preparation as Record<string, unknown> : undefined
  const screen = preparation?.screen && typeof preparation.screen === 'object' ? preparation.screen as Record<string, unknown> : undefined
  const job = value.job && typeof value.job === 'object' ? value.job as Record<string, unknown> : undefined
  const control = value.control && typeof value.control === 'object' ? value.control as Record<string, unknown> : undefined
  return {
    ok: value.ok !== false,
    sessionId: value.sessionId,
    instanceId: value.instanceId,
    jobId: value.jobId,
    bridgeReady: value.bridgeReady === true,
    canRunTests: value.canRunTests === true,
    preparation: {
      phase: preparation?.phase ?? 'unknown',
      ...(typeof preparation?.blockedReason === 'string' ? { blockedReason: preparation.blockedReason } : {}),
      ...(screen ? {
        screen: {
          ...(typeof screen.simpleName === 'string' ? { simpleName: screen.simpleName } : {}),
          ...(typeof screen.className === 'string' ? { className: screen.className } : {}),
          ...(typeof screen.kind === 'string' ? { kind: screen.kind } : {}),
          ...(typeof screen.title === 'string' ? { title: screen.title } : {}),
          ...(typeof screen.inWorld === 'boolean' ? { inWorld: screen.inWorld } : {})
        }
      } : {})
    },
    control: {
      mode: control?.mode ?? 'off',
      reachable: control?.reachable === true,
      ...(control?.pausedTest && typeof control.pausedTest === 'object' ? { pausedTest: control.pausedTest } : {})
    },
    job: {
      status: job?.status ?? 'unknown',
      ...(typeof job?.error === 'string' ? { error: job.error } : {}),
      ...(typeof job?.code === 'string' ? { code: job.code } : {})
    },
    ...(typeof value.code === 'string' ? { code: value.code } : {}),
    ...(typeof value.message === 'string' ? { message: value.message } : {})
  }
}

export function conditionResult(command: string, value: Record<string, unknown>) {
  const data = value.data && typeof value.data === 'object' ? value.data as Record<string, unknown> : {}
  if (/^\s*execute\s+if\s/i.test(command) && value.ok === false && data.accepted === true && data.executed === false && data.error === '测试失败') {
    return { ...value, ok: true, status: 200, data: { ...data, ok: true, condition: false, matched: false, note: '条件不成立；命令语法和执行本身没有失败。' } }
  }
  return value
}

export function failure(cause: unknown) {
  const code = cause instanceof CoreError ? cause.code : typeof (cause as { code?: unknown } | null | undefined)?.code === 'string' ? String((cause as { code: string }).code) : 'OPERATION_FAILED'
  return error(String(cause), { code })
}

export function buildWorkbenchUrl(browser: BrowserViewHandle | undefined, runtime: FabricRuntime, options: { sessionId?: string; projectPath?: string } = {}): string | undefined {
  if (!browser) return undefined
  const sid = options.sessionId
    || runtime.sessionIdForPath(options.projectPath)
    || runtime.state().sessions?.find((row) => row.status !== 'ended')?.sessionId
    || runtime.createSession({ name: '可视化任务' }).sessionId
  const url = new URL(browser.url)
  const fragment = new URLSearchParams(url.hash.slice(1))
  fragment.set('sessionId', sid)
  fragment.set('backendId', runtime.backendId)
  if (options.projectPath) fragment.set('project', path.resolve(options.projectPath))
  url.hash = fragment.toString()
  return url.href
}

/** Register the 14 high-cohesion core mod development MCP tools. */
export function registerCoreTools(ctx: ToolContext): void {
  const { registerTool, runtime, paths, version, browser, defaultWorkbenchMode, wrapper, observer } = ctx
  registerSourceTools(ctx)

  // 1. mod_session
  registerTool('mod_session', {
    ...metaFor('mod_session'),
    description: 'Create, read, resume, update, or end an isolated ModCrafting task session, or acknowledge browser user feedback (`ack_feedback`). Always pass the returned sessionId to build, client, test, and workbench calls.',
    inputSchema: z.object({
      action: z.enum(['create', 'read', 'resume', 'update', 'end', 'ack_feedback']),
      sessionId: z.string().optional(),
      name: z.string().optional(),
      projectPath: z.string().optional(),
      workspacePath: z.string().optional(),
      workspaceKind: z.enum(workspaceKinds).optional(),
      activeMemberId: z.string().optional(),
      phase: z.string().optional(),
      currentModule: panelIdSchema.optional(),
      recommendedModules: z.array(panelIdSchema).optional(),
      feedbackIds: z.array(z.string().uuid()).optional()
    })
  }, async (request) => {
    try {
      if (request.action === 'create') {
        const session = runtime.createSession({ name: request.name, projectPath: request.projectPath, workspacePath: request.workspacePath, workspaceKind: request.workspaceKind, activeMemberId: request.activeMemberId })
        return result({ ok: true, session: compactSession(session), members: runtime.workspaceMembers(session.sessionId), events: runtime.events(session.sessionId).slice(-30), pendingUserActions: runtime.pendingUserActions(session.sessionId) })
      }
      if (!request.sessionId) throw new CoreError('SESSION_REQUIRED', '除 create 外都需要 sessionId。')
      if (request.action === 'read') return result({ ok: true, session: compactSession(runtime.readSession(request.sessionId)), members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId).slice(-30), pendingUserActions: runtime.pendingUserActions(request.sessionId) })
      if (request.action === 'resume') return result({ ok: true, session: compactSession(runtime.resumeSession(request.sessionId)), members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId).slice(-30), pendingUserActions: runtime.pendingUserActions(request.sessionId) })
      if (request.action === 'ack_feedback') {
        const acknowledged = runtime.acknowledgeUserFeedback(request.sessionId, request.feedbackIds)
        return result({ ok: true, sessionId: request.sessionId, acknowledged, pendingUserActions: runtime.pendingUserActions(request.sessionId) })
      }
      if (request.action === 'end') {
        const session = runtime.endSession(request.sessionId)
        return result({ ok: true, session: compactSession(session), members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId).slice(-30) })
      }
      const { action: _action, sessionId, feedbackIds: _feedbackIds, ...changes } = request
      const session = runtime.updateSession(sessionId, changes)
      return result({ ok: true, session: compactSession(session), members: runtime.workspaceMembers(sessionId), events: runtime.events(sessionId).slice(-30), pendingUserActions: runtime.pendingUserActions(sessionId) })
    } catch (cause) { return failure(cause) }
  })

  // 2. mod_workbench
  registerTool('mod_workbench', {
    ...metaFor('mod_workbench'),
    description: 'Open or focus the live visual Mod Studio workbench in the browser. Works on empty directories, new projects, existing mods, and modpack roots. Automatically reuses an already-open tab via SSE instead of opening duplicate tabs.',
    inputSchema: z.object({
      sessionId: z.string().optional(),
      projectPath: z.string().optional(),
      view: panelIdSchema.default('overview'),
      open: z.boolean().default(true),
      forceOpen: z.boolean().default(false),
      mode: z.enum(['auto', 'system', 'builtin', 'link']).default('auto')
    })
  }, async (request) => {
    try {
      const resolvedPath = request.projectPath ? path.resolve(request.projectPath) : undefined
      const existingDir = resolvedPath && fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isDirectory() ? resolvedPath : undefined
      const sessionId = request.sessionId || runtime.createSession({ name: '可视化任务', ...(existingDir ? { projectPath: existingDir } : {}) }).sessionId
      if (request.sessionId) runtime.resumeSession(sessionId)
      const currentSession = runtime.readSession(sessionId)
      const nextRecommended = [request.view, ...(currentSession.recommendedModules || []).filter((m) => m !== request.view)].slice(0, 3)
      runtime.updateSession(sessionId, { ...(existingDir ? { projectPath: existingDir } : {}), currentModule: request.view, recommendedModules: nextRecommended })
      return result(await openWorkbench(browser?.url, {
        ...request,
        projectPath: resolvedPath,
        sessionId,
        backendId: runtime.backendId,
        defaultMode: defaultWorkbenchMode,
        hasActiveClient: (id) => Boolean(browser?.hasActiveClient(id)),
        notifyNavigate: (id, view, target) => Boolean(browser?.notifyNavigate(id, view, target))
      }))
    } catch (cause) { return failure(cause) }
  })

  // 2b. mod_plan (Plugin-Exclusive Interactive Plan Mode)
  registerTool('mod_plan', {
    ...metaFor('mod_plan'),
    description: 'Manage the plugin-exclusive interactive Plan Mode workspace (.modcrafting/plan.md, plan.agent.md, plan-meta.json). Works on empty directories, modpacks, and existing mods. Supports reading structured sections/milestones/comments (`read`), writing user or agent plan docs (`write`), updating lifecycle status (`set_status`), toggling/adding milestones (`toggle_milestone`, `add_milestone`), and replying to/resolving user review comments (`add_comment`, `resolve_comment`).',
    inputSchema: z.object({
      action: z.enum(['read', 'write', 'set_status', 'toggle_milestone', 'add_milestone', 'add_comment', 'resolve_comment']),
      projectPath: z.string().min(1),
      sessionId: z.string().uuid().optional(),
      doc: z.enum(['user', 'agent']).default('user'),
      content: z.string().optional(),
      expectedRevision: z.string().nullable().optional(),
      summary: z.string().optional(),
      status: z.enum(['draft', 'reviewing', 'approved', 'executing', 'completed']).optional(),
      milestoneId: z.string().optional(),
      title: z.string().optional(),
      phase: z.string().optional(),
      sectionId: z.string().optional(),
      sectionTitle: z.string().optional(),
      body: z.string().optional(),
      commentId: z.string().optional()
    })
  }, async (request) => {
    try {
      const root = resolveProjectPath(request.projectPath)
      if (request.action === 'read') return result(readPlanWorkspace(root) as unknown as Record<string, unknown>)
      if (request.action === 'write') {
        if (typeof request.content !== 'string') throw new CoreError('INVALID_ARGUMENT', 'write 需要 content 字符串。')
        const state = savePlanDocument({ rootPath: root, doc: request.doc, content: request.content, expectedRevision: request.expectedRevision, summary: request.summary })
        if (request.sessionId) {
          try { runtime.updateSession(request.sessionId, { currentModule: 'plan', phase: state.meta.status === 'reviewing' ? '规划待审阅' : '规划已更新' }) } catch { /* ignore */ }
        }
        return result(state as unknown as Record<string, unknown>)
      }
      if (request.action === 'set_status') {
        if (!request.status) throw new CoreError('INVALID_ARGUMENT', 'set_status 需要 status。')
        const { state } = updatePlanMeta({ rootPath: root, status: request.status })
        return result(state as unknown as Record<string, unknown>)
      }
      if (request.action === 'toggle_milestone') {
        if (!request.milestoneId) throw new CoreError('INVALID_ARGUMENT', 'toggle_milestone 需要 milestoneId。')
        const { state } = updatePlanMeta({ rootPath: root, toggleMilestoneId: request.milestoneId })
        return result(state as unknown as Record<string, unknown>)
      }
      if (request.action === 'add_milestone') {
        if (!request.title) throw new CoreError('INVALID_ARGUMENT', 'add_milestone 需要 title。')
        const { state } = updatePlanMeta({ rootPath: root, addMilestone: { title: request.title, phase: request.phase } })
        return result(state as unknown as Record<string, unknown>)
      }
      if (request.action === 'add_comment') {
        if (!request.body) throw new CoreError('INVALID_ARGUMENT', 'add_comment 需要 body。')
        const { state, createdComment } = updatePlanMeta({ rootPath: root, addComment: { doc: request.doc, author: 'agent', body: request.body, sectionId: request.sectionId, sectionTitle: request.sectionTitle } })
        return result({ ...state, createdComment } as unknown as Record<string, unknown>)
      }
      if (!request.commentId) throw new CoreError('INVALID_ARGUMENT', 'resolve_comment 需要 commentId。')
      const { state } = updatePlanMeta({ rootPath: root, resolveCommentId: request.commentId })
      return result(state as unknown as Record<string, unknown>)
    } catch (cause) { return failure(cause) }
  })

  // 3. mod_environment
  registerTool('mod_environment', {
    ...metaFor('mod_environment'),
    description: 'Check JDK/Gradle/storage/asset readiness (`status`), manage JDK and Gradle cache location (`toolchain_*`, `storage*`), or download offline knowledge assets (`prepare_assets`).',
    inputSchema: z.object({
      action: z.enum(['status', 'toolchain_read', 'toolchain_scan', 'toolchain_write', 'toolchain_clear', 'storage', 'storage_write', 'storage_migrate', 'storage_clean', 'prepare_assets']).default('status'),
      projectPath: z.string().optional(),
      sessionId: z.string().uuid().optional(),
      javaHome: z.string().optional(),
      cacheRoot: z.string().optional(),
      confirm: z.boolean().optional(),
      names: z.array(z.enum(['minecraft-data', 'mc-wiki-zh', 'mc-wiki-zh-index', 'agent-knowledge'])).min(1).optional(),
      minecraft: z.string().min(1).optional()
    })
  }, async (request) => {
    try {
      if (request.action === 'status') {
        const env = await runtime.environmentStatus(request.projectPath)
        const browserUrl = buildWorkbenchUrl(browser, runtime, { sessionId: request.sessionId, projectPath: request.projectPath })
        return result({
          ...env,
          version,
          projectState: request.projectPath ? inspectFabricProject(request.projectPath).valid ? 'existing_project' : 'needs_project' : 'no_project_selected',
          observer: { bundled: Boolean(observer), version: observer?.version, protocol: observer?.protocol },
          builder: runtime.studioInfo(),
          ...(browserUrl ? { browserUrl, browser: { available: true, opened: browser?.hasActiveClient() ?? false } } : {})
        })
      }
      if (request.action === 'prepare_assets') {
        return result(await runtime.prepareAssets(request.names, request.projectPath, request.minecraft))
      }
      const map: Record<string, 'read' | 'scan' | 'write' | 'clear' | 'storage' | 'storage-write' | 'migrate' | 'clean'> = {
        toolchain_read: 'read',
        toolchain_scan: 'scan',
        toolchain_write: 'write',
        toolchain_clear: 'clear',
        storage: 'storage',
        storage_write: 'storage-write',
        storage_migrate: 'migrate',
        storage_clean: 'clean'
      }
      return result(await runtime.toolchain({ action: map[request.action], javaHome: request.javaHome, cacheRoot: request.cacheRoot, confirm: request.confirm, projectPath: request.projectPath }))
    } catch (cause) { return failure(cause) }
  })

  // 4. mod_project
  registerTool('mod_project', {
    ...metaFor('mod_project'),
    description: 'Inspect a mod project (`inspect`), create a Code-First mod project (`scaffold`, defaulting to Fabric 1.21.4 Mojmap with shared ModItems/ModBlocks/CreativeTabs/Client/Mixin skeleton; also supports NeoForge or optional Yarn), scan all handwritten Java registrations & assets (`scan`), or query supported Minecraft/Loader targets (`targets`).',
    inputSchema: z.object({
      action: z.enum(['inspect', 'scaffold', 'scan', 'targets']),
      projectPath: z.string().optional(),
      sessionId: z.string().uuid().optional(),
      modId: z.string().min(2).optional(),
      modName: z.string().min(1).optional(),
      packageName: z.string().optional(),
      loader: z.enum(['fabric', 'neoforge', 'forge']).optional(),
      minecraft: z.string().min(1).optional(),
      mappings: z.enum(['mojmap', 'yarn']).optional(),
      minimal: z.boolean().optional()
    })
  }, async (request) => {
    try {
      if (request.action === 'targets') {
        if (request.loader && request.minecraft) {
          const resolved = resolveTarget(request.loader, request.minecraft)
          return result({
            ok: true,
            target: targetSummary(resolved.cell),
            capabilities: capabilitiesFor(resolved),
            layout: { recipeDir: resolved.layout.recipeDir, lootTableDir: resolved.layout.lootTableDir, tagsDir: resolved.layout.tagsDir, itemModelDefinition: resolved.layout.itemModelDefinition, blockstate: resolved.layout.blockstate, recipeIngredient: resolved.layout.recipeIngredient, recipeResult: resolved.layout.recipeResult },
            api: { languageLevel: resolved.api.languageLevel, mapping: resolved.api.mapping, identifier: resolved.api.identifier, food: resolved.api.food, registration: resolved.api.registration, packages: resolved.api.packages }
          })
        }
        const registry = getRegistry()
        return result({ ok: true, targets: matrix(), milestones: registry.milestones(), summary: summarize(registry.cells()), latestRelease: registry.order[0], generatedAt: registry.catalog.generatedAt })
      }
      if (!request.projectPath) throw new CoreError('INVALID_ARGUMENT', `${request.action} 需要提供 projectPath。`)
      if (request.action === 'inspect') {
        return result({ ok: true, project: inspectFabricProject(resolveProjectPath(request.projectPath)) })
      }
      if (request.action === 'scan') {
        return result({ ok: true, index: scanModProject(resolveProjectPath(request.projectPath)) })
      }
      if (!request.modId || !request.modName) throw new CoreError('INVALID_ARGUMENT', 'scaffold 需要提供 modId 和 modName。')
      const loader = request.loader ?? 'fabric'
      let project
      let extra: Record<string, unknown> = {}
      if (request.minimal || loader === 'forge') {
        project = await materializeProject({ projectPath: request.projectPath, modId: request.modId, modName: request.modName, target: resolveTarget(loader, request.minecraft?.trim() || FABRIC_TARGET.minecraft), wrapper })
      } else {
        const created = await scaffoldCodeFirstMod({
          projectPath: request.projectPath,
          modId: request.modId,
          modName: request.modName,
          packageName: request.packageName,
          loader,
          minecraft: request.minecraft,
          mappings: request.mappings,
          wrapper
        })
        project = created.project
        extra = { mapping: created.mapping, packageName: created.packageName, filesWritten: created.filesWritten }
      }
      const bindSessionId = request.sessionId || runtime.state().sessions?.find((row) => row.status !== 'ended' && !row.projectPath)?.sessionId
      if (bindSessionId) {
        try {
          runtime.resumeSession(bindSessionId)
          runtime.updateSession(bindSessionId, { projectPath: project.path, phase: '工程已创建' })
        } catch { /* non-fatal */ }
      }
      return result({ ok: true, project, ...extra })
    } catch (cause) { return failure(cause) }
  })

  // 5. mod_api_lookup
  registerTool('mod_api_lookup', {
    ...metaFor('mod_api_lookup'),
    description: 'Authoritative API & Minecraft intelligence. Prefer `search_symbols` and `inspect_class` BEFORE writing Java code: they inspect the project\'s ACTUAL remapped Minecraft/Fabric/NeoForge JARs via `javap -p -s` and `-sources.jar` matching the project\'s exact mapping (Mojmap or Yarn). Also provides mapping-aware `docs`, `vanilla_data`, and `wiki`.',
    inputSchema: z.object({
      action: z.enum(['search_symbols', 'inspect_class', 'docs', 'vanilla_data', 'wiki']),
      query: z.string().min(1).optional(),
      className: z.string().min(1).optional(),
      projectPath: z.string().optional(),
      sessionId: z.string().uuid().optional(),
      scope: z.enum(['all', 'minecraft', 'fabric-api', 'neoforge', 'forge']).default('all'),
      kind: z.enum(['block', 'item', 'entity', 'enchantment', 'recipe']).optional(),
      memberFilter: z.string().optional(),
      includeDescriptors: z.boolean().default(false),
      includeSource: z.boolean().default(true),
      limit: z.number().int().min(1).max(40).default(12)
    })
  }, async (request) => {
    try {
      if (request.action === 'search_symbols') {
        if (!request.projectPath || !request.query) throw new CoreError('INVALID_ARGUMENT', 'search_symbols 需要 projectPath 和 query。')
        const env = await runtime.environmentStatus(request.projectPath)
        return result(searchClasspathSymbols({ projectPath: resolveProjectPath(request.projectPath), query: request.query, cacheRoot: env.storage?.gradleUserHome, scope: request.scope, limit: request.limit }))
      }
      if (request.action === 'inspect_class') {
        if (!request.projectPath || !request.className) throw new CoreError('INVALID_ARGUMENT', 'inspect_class 需要 projectPath 和 className。')
        const env = await runtime.environmentStatus(request.projectPath)
        const root = resolveProjectPath(request.projectPath)
        const inspected = inspectClasspathClass({
          projectPath: root,
          className: request.className,
          cacheRoot: env.storage?.gradleUserHome,
          javaHome: env.java.ok ? env.java.path : undefined,
          includeDescriptors: request.includeDescriptors,
          includeSource: request.includeSource,
          memberFilter: request.memberFilter
        })
        if (inspected.ok) {
          // Coarse side evidence only: an API lookup says "this class was
          // queried", not that any particular line was read. Never guess when
          // several active sessions share the project.
          let sid = request.sessionId
          if (!sid) {
            const key = path.resolve(root).toLowerCase()
            const matches = runtime.listSessions().filter((session) => session.status === 'active' && session.projectPath && path.resolve(session.projectPath).toLowerCase() === key)
            if (matches.length === 1) sid = matches[0].sessionId
          }
          if (sid) {
            try {
              const session = runtime.readSession(sid)
              const sessionKey = session.projectPath ? path.resolve(session.projectPath).toLowerCase() : ''
              if (sessionKey !== path.resolve(root).toLowerCase()) sid = undefined
            } catch { sid = undefined }
          }
          if (sid) {
            try {
              runtime.recordSourceLook(sid, {
                via: 'api',
                target: { kind: 'vanilla', className: inspected.className, mapping: inspected.mapping, label: '查过类签名' }
              })
            } catch { /* a lookup must not fail because the workbench feed is unavailable */ }
          }
        }
        return result(inspected as unknown as Record<string, unknown>)
      }
      if (request.action === 'docs') {
        if (!request.query) throw new CoreError('INVALID_ARGUMENT', 'docs 需要 query。')
        const mapping = request.projectPath ? inspectFabricProject(resolveProjectPath(request.projectPath)).mapping : undefined
        return result(searchFabricDocs(projectRuntimePaths(paths, request.projectPath), request.query, request.limit, { mapping }))
      }
      if (request.action === 'wiki') {
        if (!request.query) throw new CoreError('INVALID_ARGUMENT', 'wiki 需要 query。')
        return result(searchWiki(projectRuntimePaths(paths, request.projectPath), request.query, request.limit))
      }
      if (!request.projectPath || !request.query || !request.kind) throw new CoreError('INVALID_ARGUMENT', 'vanilla_data 需要 projectPath、kind 和 query。')
      const project = inspectFabricProject(resolveProjectPath(request.projectPath))
      return result(lookupMinecraftData(projectRuntimePaths(paths, request.projectPath), request.kind, request.query, { minecraft: project.minecraftVersion, allowFallback: false }))
    } catch (cause) { return failure(cause) }
  })

  // 6. mod_validate
  registerTool('mod_validate', {
    ...metaFor('mod_validate'),
    description: 'Run deep static validation on a mod project: platform metadata (fabric.mod.json / neoforge.mods.toml / mods.toml), Java entrypoint & Mixin class existence, Gradle wrapper, 1.21.4 item model definitions, models, textures, blockstates, lang JSON, and recipes.',
    inputSchema: z.object({ projectPath: z.string().min(1) })
  }, async ({ projectPath }) => {
    try { return result(validateFabricProject(resolveProjectPath(projectPath))) }
    catch (cause) { return failure(cause) }
  })

  // 7. mod_build
  registerTool('mod_build', {
    ...metaFor('mod_build'),
    description: 'Start Gradle compilation/build (`start`: prefer `compileJava` or `classes` for fast iteration, `build` for final JAR), read job status + structured `BuildDiagnostic[]` (`status`), page raw logs (`log`), or cancel (`stop`).',
    inputSchema: z.object({
      action: z.enum(['start', 'status', 'log', 'stop']),
      sessionId: z.string().uuid(),
      projectPath: z.string().optional(),
      jobId: z.string().optional(),
      task: z.string().regex(/^[A-Za-z][A-Za-z0-9:.-]*$/).default('classes'),
      waitMs: z.number().int().min(0).max(120_000).optional(),
      offset: z.number().int().min(0).optional(),
      limit: z.number().int().min(1).max(500).optional()
    })
  }, async (request) => {
    try {
      if (request.action === 'start') {
        if (!request.projectPath) throw new CoreError('INVALID_ARGUMENT', 'start 需要 projectPath。')
        const started = runtime.startBuild(request.projectPath, request.task, request.sessionId)
        if (!request.waitMs) return result(started)
        const job = await runtime.waitForJob(started.jobId, request.sessionId, request.waitMs)
        return result({ ...started, job: compactJob(job) })
      }
      if (!request.jobId) throw new CoreError('INVALID_ARGUMENT', `${request.action} 需要 jobId。`)
      if (request.action === 'stop') return result(runtime.stopJob(request.jobId, request.sessionId))
      if (request.action === 'log') {
        const value = runtime.jobStatus(request.jobId, request.sessionId) as Record<string, unknown>
        const output = Array.isArray(value.output) ? value.output as unknown[] : []
        const start = Math.min(request.offset ?? 0, output.length), count = request.limit ?? 200
        return result({ ...value, output: output.slice(start, start + count), offset: start, total: output.length, hasMore: start + count < output.length })
      }
      const job = request.waitMs ? await runtime.waitForJob(request.jobId, request.sessionId, request.waitMs) : runtime.jobStatus(request.jobId, request.sessionId)
      return result(compactJob(job) as Record<string, unknown>)
    } catch (cause) { return failure(cause) }
  })

  // 8. mod_texture
  registerTool('mod_texture', {
    ...metaFor('mod_texture'),
    description: textureToolDescription,
    inputSchema: textureToolInputSchema
  }, async (request) => {
    try {
      const outcome = executeTextureTool(runtime.paths, request)
      return outcome.image ? imageResult(outcome.value, outcome.image) : result(outcome.value)
    } catch (cause) { return failure(cause) }
  })

  // 9. mod_model
  registerTool('mod_model', {
    ...metaFor('mod_model'),
    description: 'Read, resolve (for Three.js 3D preview), and save native Minecraft block/item JSON models and blockstates (`list`, `read_model`, `save_model`, `read_blockstate`), plus compact 3D voxel DSL helpers (`voxel_template`, `voxel_validate`).',
    inputSchema: z.object({
      action: z.enum(['list', 'read_model', 'save_model', 'read_blockstate', 'voxel_template', 'voxel_validate']),
      projectPath: z.string().min(1),
      modelId: z.string().optional(),
      blockstate: z.string().optional(),
      json: z.record(z.string(), z.unknown()).optional(),
      expectedRevision: z.string().nullable().optional(),
      voxel: z.unknown().optional(),
      kind: z.enum(['block', 'item']).optional()
    })
  }, async (request) => {
    try {
      const root = resolveProjectPath(request.projectPath)
      if (request.action === 'list') return result(listNativeModels(root))
      if (request.action === 'read_model') {
        if (!request.modelId) throw new CoreError('INVALID_ARGUMENT', 'read_model 需要 modelId（例如 block/runestone 或 item/wand）。')
        return result(resolveNativeModel(root, request.modelId, runtime.paths) as unknown as Record<string, unknown>)
      }
      if (request.action === 'save_model') {
        if (!request.modelId || !request.json) throw new CoreError('INVALID_ARGUMENT', 'save_model 需要 modelId 和 json。')
        return result(saveNativeModelJson({ projectPath: root, modelId: request.modelId, json: request.json, expectedRevision: request.expectedRevision }))
      }
      if (request.action === 'read_blockstate') {
        if (!request.blockstate) throw new CoreError('INVALID_ARGUMENT', 'read_blockstate 需要 blockstate 方块名。')
        return result(readBlockstateJson(root, request.blockstate))
      }
      const parsed = voxelRequestSchema.parse({
        action: request.action === 'voxel_template' ? 'template' : 'validate',
        projectPath: root,
        ...(request.kind ? { kind: request.kind } : {}),
        ...(request.voxel !== undefined ? { voxel: request.voxel } : {})
      })
      return result(voxelWorkspace(runtime.paths, parsed))
    } catch (cause) { return failure(cause) }
  })

  // 10. mod_data
  registerTool('mod_data', {
    ...metaFor('mod_data'),
    description: 'Manage native Minecraft recipes (`recipe_list`, `recipe_read`, `recipe_catalog`, `recipe_save`, `recipe_migrate`) and bilingual language tables (`lang_read`, `lang_save` with automatic missing-key detection).',
    inputSchema: z.object({
      action: z.enum(['recipe_list', 'recipe_read', 'recipe_catalog', 'recipe_save', 'recipe_migrate', 'lang_read', 'lang_save']),
      projectPath: z.string().min(1),
      recipeId: z.string().optional(),
      content: z.string().optional(),
      expectedRevision: z.string().nullable().optional(),
      confirm: z.boolean().optional(),
      zh_cn: z.record(z.string(), z.string()).optional(),
      en_us: z.record(z.string(), z.string()).optional(),
      expectedRevisions: z.object({ zh_cn: z.string().nullable().optional(), en_us: z.string().nullable().optional() }).optional()
    })
  }, async (request) => {
    try {
      const root = resolveProjectPath(request.projectPath)
      if (request.action === 'lang_read') return result(readNativeLang(root))
      if (request.action === 'lang_save') return result(saveNativeLang({ projectPath: root, zh_cn: request.zh_cn, en_us: request.en_us, expectedRevisions: request.expectedRevisions }))
      const mappedAction = request.action.replace(/^recipe_/, '') as 'list' | 'read' | 'catalog' | 'save' | 'migrate'
      const parsed = recipeRequestSchema.parse({
        action: mappedAction,
        projectPath: root,
        ...(request.recipeId ? { recipeId: request.recipeId } : {}),
        ...(request.content !== undefined ? { content: request.content } : {}),
        ...(request.expectedRevision !== undefined ? { expectedRevision: request.expectedRevision } : {}),
        ...(request.confirm !== undefined ? { confirm: request.confirm } : {})
      })
      return result(recipeWorkspace(paths, parsed))
    } catch (cause) { return failure(cause) }
  })

  // 11. mc_client
  registerTool('mc_client', {
    ...metaFor('mc_client'),
    description: 'Launch (`run`), monitor (`status`), stop (`stop`) Minecraft in this session, manage session test profiles (`profile_read`/`profile_write`), hot-reload resources/datapacks (`reload_assets`), or perform JDWP Java HotSwap (`hotswap`).',
    inputSchema: z.object({
      action: z.enum(['run', 'status', 'stop', 'profile_read', 'profile_write', 'reload_assets', 'hotswap']),
      sessionId: z.string().uuid(),
      projectPath: z.string().optional(),
      instanceId: z.string().optional(),
      gameDirectory: z.string().optional(),
      profile: testProfileSchema.optional(),
      saveAsProjectDefault: z.boolean().default(false),
      waitMs: z.number().int().min(0).max(120_000).optional(),
      brief: z.boolean().optional()
    })
  }, async (request) => {
    try {
      switch (request.action) {
        case 'run':
          if (!request.projectPath) throw new CoreError('INVALID_ARGUMENT', 'run 需要 projectPath。')
          return result(runtime.runClient(request.projectPath, request.gameDirectory, request.sessionId, request.profile))
        case 'status': {
          const value = request.waitMs ? await runtime.waitForRuntime(request.instanceId, request.sessionId, request.waitMs) : await runtime.runtimeStatus(request.instanceId, request.sessionId)
          const shaped = compactStatus(value as unknown as Record<string, unknown>)
          return result(request.brief ? briefStatus(shaped) : shaped)
        }
        case 'stop':
          return result(runtime.stopClient(request.instanceId, request.sessionId))
        case 'profile_read':
          return result({ ok: true, sessionId: request.sessionId, profile: runtime.getTestProfile(request.sessionId, request.projectPath) })
        case 'profile_write':
          if (!request.profile) throw new CoreError('PROFILE_REQUIRED', '写入配置时需要完整 profile。')
          return result(runtime.setTestProfile(request.sessionId, request.profile, { projectPath: request.projectPath, saveAsProjectDefault: request.saveAsProjectDefault }))
        case 'reload_assets':
          return result(await runtime.reloadAssets(request.instanceId, request.sessionId))
        case 'hotswap':
          return result(await runtime.hotswapClient(request.instanceId, request.sessionId))
      }
    } catch (cause) { return failure(cause) }
  })

  // 12. mc_control
  registerTool('mc_control', {
    ...metaFor('mc_control'),
    description: 'Control the running session Minecraft client: switch AI/manual takeover (`takeover_status`, `takeover_take`, `takeover_release`), run a command (`command`), or send controlled keyboard/mouse/GUI input (`input`). Accepted `args.key` values: `w/a/s/d/e/q/f`, `space`, `shift`, `ctrl`, `escape`/`esc`, `enter`/`return`, `tab`, `f1`..`f12`, `key.keyboard.*`, or GLFW integer keycodes (e.g. `257`).',
    inputSchema: z.object({
      action: z.enum(['takeover_status', 'takeover_take', 'takeover_release', 'command', 'input']),
      sessionId: z.string().uuid(),
      instanceId: z.string().optional(),
      command: z.string().min(1).optional(),
      inputAction: z.enum(INPUT_ACTIONS).optional(),
      args: z.record(z.string(), z.unknown()).optional()
    })
  }, async (request) => {
    try {
      if (request.action === 'takeover_status') return result(await runtime.control('status', request.instanceId, request.sessionId))
      if (request.action === 'takeover_take') return result(await runtime.control('take', request.instanceId, request.sessionId))
      if (request.action === 'takeover_release') return result(await runtime.control('release', request.instanceId, request.sessionId))
      if (request.action === 'command') {
        if (!request.command) throw new CoreError('INVALID_ARGUMENT', 'command 需要 command 参数。')
        return result(conditionResult(request.command, await runtime.command(request.command, request.instanceId, request.sessionId)))
      }
      if (!request.inputAction) throw new CoreError('INVALID_ARGUMENT', 'input 需要 inputAction 参数。')
      return result(await runtime.input(request.inputAction, request.args, request.instanceId, request.sessionId))
    } catch (cause) { return failure(cause) }
  })

  // 13. mc_observe
  registerTool('mc_observe', {
    ...metaFor('mc_observe'),
    description: 'Observe the running session Minecraft client via Observer V2: structured world/player/block/trace `snapshot`, clean `screenshot` (optional `hideObserverHud` & `inline`), multi-frame sequence `capture_sequence`, `entity_query`, GUI `widgets`, or `entity_nbt`. `capture_sequence` supports `mode: "ticks"` (`/tick freeze` + one `/tick step 1t` per frame, frames tagged by `worldTick`/`tickOffset`; `frames` up to 120; optional `preRoll`, `triggerCommands`, `tickRate` 1–20 slow mode), `mode: "frames"` (real-time every-render-frame recording for `durationMs` 200–15000 with `maxFrames` 60–1800, `scale` 0.25–1, `format` jpg/png, `readback` auto/screenshot/pbo; returns capture stats, `metrics`, `analysis` visual-screening verdict, `keyFrames` and writes frames.json/metrics.json/capture.json), `view` `main`/`follow`/`topdown` on `mode: "frames"` records the same frames through an Observer witness camera (3/4 follow rig behind the player or a straight-down overview; the normal/cinematic camera is restored when the capture ends), `compare_captures` (baseline regression compare between two seq-* directories under modcrafting-shots, optional `tolerance`), and legacy `mode: "live"` (N frames spaced by `intervalMs`). `analysis.verdict` is a visual-screening result only, not gameplay acceptance.',
    inputSchema: z.object({
      action: z.enum(['snapshot', 'screenshot', 'capture_sequence', 'compare_captures', 'entity_query', 'widgets', 'entity_nbt']),
      sessionId: z.string().uuid(),
      instanceId: z.string().optional(),
      inline: z.boolean().optional(),
      hideObserverHud: z.boolean().optional(),
      mode: z.enum(['live', 'ticks', 'frames']).optional(),
      frames: z.number().int().min(2).max(120).optional(),
      intervalMs: z.number().int().min(120).max(3000).optional(),
      preRoll: z.number().int().min(0).max(3).optional(),
      triggerCommands: z.array(z.string().min(1).max(500)).max(8).optional(),
      tickRate: z.number().min(1).max(20).optional(),
      durationMs: z.number().int().min(200).max(15000).optional(),
      maxFrames: z.number().int().min(60).max(1800).optional(),
      scale: z.number().min(0.25).max(1).optional(),
      format: z.enum(['jpg', 'png']).optional(),
      readback: z.enum(['auto', 'screenshot', 'pbo']).optional(),
      view: z.enum(['main', 'follow', 'topdown']).optional(),
      baselineDirectory: z.string().min(1).max(400).optional(),
      candidateDirectory: z.string().min(1).max(400).optional(),
      tolerance: z.number().min(0).max(64).optional(),
      label: z.string().max(32).optional(),
      radius: z.number().int().min(1).max(64).optional(),
      includeRecipes: z.boolean().optional(),
      includeTraces: z.boolean().optional(),
      traceLimit: z.number().int().min(0).max(256).optional(),
      includeBlocks: z.boolean().optional(),
      entityLimit: z.number().int().min(1).max(64).optional(),
      recipeLimit: z.number().int().min(0).max(500).optional(),
      full: z.boolean().optional(),
      type: z.string().optional(),
      name: z.string().optional(),
      tag: z.string().optional(),
      team: z.string().optional(),
      limit: z.number().int().min(1).max(64).optional(),
      selector: z.string().optional(),
      path: z.string().optional()
    })
  }, async (request) => {
    try {
      if (request.action === 'snapshot') {
        return result(await runtime.snapshot(request.instanceId, undefined, request.sessionId, {
          radius: request.radius,
          includeRecipes: request.includeRecipes === true,
          includeTraces: request.includeTraces === true,
          traceLimit: request.traceLimit,
          includeBlocks: request.includeBlocks === true,
          entityLimit: request.entityLimit,
          recipeLimit: request.recipeLimit,
          full: request.full === true
        }))
      }
      if (request.action === 'screenshot') {
        const value = await runtime.screenshot(request.instanceId, request.sessionId, { hideObserverHud: request.hideObserverHud })
        if (request.inline === true) return result(value)
        const data = { ...(value.data || {}) }
        const omitted = typeof data.base64 === 'string'
        delete data.base64
        return result({ ...value, data: { ...data, inline: false, base64Omitted: omitted } })
      }
      if (request.action === 'capture_sequence') {
        const value = await runtime.captureSequence({
          mode: request.mode,
          frames: request.frames,
          intervalMs: request.intervalMs,
          preRoll: request.preRoll,
          triggerCommands: request.triggerCommands,
          tickRate: request.tickRate,
          durationMs: request.durationMs,
          maxFrames: request.maxFrames,
          scale: request.scale,
          format: request.format,
          readback: request.readback,
          view: request.view,
          hideObserverHud: request.hideObserverHud,
          label: request.label
        }, request.instanceId, request.sessionId)
        if (request.inline === true) return result(value)
        const data = { ...(value.data || {}) }
        const omitted = typeof data.contactSheetBase64 === 'string'
        delete data.contactSheetBase64
        return result({ ...value, data: { ...data, inline: false, base64Omitted: omitted } })
      }
      if (request.action === 'compare_captures') {
        if (!request.baselineDirectory || !request.candidateDirectory) {
          throw new CoreError('INVALID_ARGUMENT', 'compare_captures 需要 baselineDirectory 和 candidateDirectory（modcrafting-shots 下的 seq-* 目录）。')
        }
        return result(await runtime.compareCaptures({
          baselineDirectory: request.baselineDirectory,
          candidateDirectory: request.candidateDirectory,
          tolerance: request.tolerance
        }, request.instanceId, request.sessionId))
      }
      if (request.action === 'entity_query') {
        return result(await runtime.entityQuery({ type: request.type, name: request.name, tag: request.tag, team: request.team, radius: request.radius, limit: request.limit }, request.instanceId, request.sessionId))
      }
      if (request.action === 'widgets') {
        return result(await runtime.widgets(request.instanceId, request.sessionId))
      }
      if (!request.selector || !request.path) throw new CoreError('INVALID_ARGUMENT', 'entity_nbt 需要 selector 和 path。')
      return result(await runtime.entityNbt(request.selector, request.path, request.instanceId, request.sessionId))
    } catch (cause) { return failure(cause) }
  })

  // 14. mc_test
  registerTool('mc_test', {
    ...metaFor('mc_test'),
    description: 'Run deterministic GameTestSpec v2 verification (`template`, `start`, `batch`, `status`) on live Observer V2 or headless GameTest server, returning strict PASS/FAIL/INCONCLUSIVE verdicts and report paths.',
    inputSchema: z.object({
      action: z.enum(['template', 'start', 'batch', 'status']),
      sessionId: z.string().uuid().optional(),
      instanceId: z.string().optional(),
      jobId: z.string().optional(),
      featureType: z.enum(['new_item', 'new_block', 'new_recipe', 'entity_behavior', 'player_interaction', 'hud_gui']).default('new_item'),
      spec: gameTestSpecSchema.optional(),
      specs: z.array(gameTestSpecSchema).min(1).max(MAX_BATCH_TESTS).optional(),
      mode: z.enum(['auto', 'live', 'headless']).default('auto'),
      projectPath: z.string().optional(),
      waitMs: z.number().int().min(0).max(120_000).optional()
    })
  }, async (request) => {
    try {
      if (request.action === 'template') {
        return result({ ok: true, spec: gameTestTemplate(request.featureType as GameFeatureType), schema: gameTestSpecSchema.toJSONSchema() })
      }
      if (!request.sessionId) throw new CoreError('SESSION_REQUIRED', `${request.action} 需要 sessionId。`)
      if (request.action === 'status') {
        if (!request.jobId) throw new CoreError('INVALID_ARGUMENT', 'status 需要 jobId。')
        const job = request.waitMs ? await runtime.waitForJob(request.jobId, request.sessionId, request.waitMs) : runtime.jobStatus(request.jobId, request.sessionId)
        return result(compactJob(job) as Record<string, unknown>)
      }
      const headlessLane = request.mode === 'headless' || (request.mode === 'auto' && !runtime.hasLiveInstance(request.instanceId, request.sessionId))
      if (request.action === 'start') {
        if (!request.spec) throw new CoreError('INVALID_ARGUMENT', 'start 需要 spec。')
        const unsupported = unsupportedGameTestEvidence(request.spec, { allowServerTags: headlessLane })
        if (unsupported.length) return error(`测试包含当前通道无法自动证明的断言：${unsupported.join('；')}`, { code: 'CAPABILITY_UNAVAILABLE', verdict: 'INCONCLUSIVE' })
        if (request.spec.visualOnly) return error('visualOnly 场景需要人工截图验收，不会自动标 PASS。', { code: 'MANUAL_ACCEPTANCE_REQUIRED', verdict: 'INCONCLUSIVE' })
        if (request.mode !== 'headless') await runtime.assertNoManualTakeover(request.instanceId, request.sessionId)
        const started = runtime.startTest(request.spec, request.instanceId, request.sessionId, { mode: request.mode, projectPath: request.projectPath })
        const budget = request.waitMs ?? (started.mode === 'headless' ? 120_000 : 10_000)
        if (!budget) return result(started)
        const job = await runtime.waitForJob(started.jobId, request.sessionId, budget)
        const settled = 'result' in job && job.result && typeof job.result === 'object' ? job.result as Record<string, unknown> : undefined
        return result({ ...started, job: compactJob(job), ...(settled ? { verdict: settled.verdict, code: settled.code, reportPath: settled.reportPath, mode: settled.mode ?? started.mode, acceptance: settled.acceptance } : {}) })
      }
      if (!request.specs?.length) throw new CoreError('INVALID_ARGUMENT', 'batch 需要 specs 数组。')
      for (const [index, spec] of request.specs.entries()) {
        const unsupported = unsupportedGameTestEvidence(spec, { allowServerTags: headlessLane })
        if (unsupported.length) return error(`第 ${index + 1} 个场景（${spec.id}）包含无法自动证明的断言：${unsupported.join('；')}`, { code: 'CAPABILITY_UNAVAILABLE', verdict: 'INCONCLUSIVE' })
        if (spec.visualOnly) return error(`第 ${index + 1} 个场景（${spec.id}）为 visualOnly，请单独人工验收。`, { code: 'MANUAL_ACCEPTANCE_REQUIRED', verdict: 'INCONCLUSIVE' })
      }
      if (request.mode !== 'headless') await runtime.assertNoManualTakeover(request.instanceId, request.sessionId)
      const started = runtime.startTestBatch(request.specs, request.instanceId, request.sessionId, { mode: request.mode, projectPath: request.projectPath })
      const budget = request.waitMs ?? (started.mode === 'headless' ? 120_000 : 60_000)
      if (!budget) return result(started)
      const job = await runtime.waitForJob(String(started.jobId), request.sessionId, budget)
      const settled = 'result' in job && job.result && typeof job.result === 'object' ? job.result as Record<string, unknown> : undefined
      return result({ ...started, job: compactJob(job), ...(settled ? { verdict: settled.verdict, code: settled.code, passed: settled.passed, failed: settled.failed, inconclusive: settled.inconclusive, skipped: settled.skipped, results: settled.results, reportPath: settled.reportPath, mode: settled.mode ?? started.mode } : {}) })
    } catch (cause) {
      if (cause instanceof CoreError) {
        if (['MANUAL_TAKEOVER_ACTIVE', 'TARGET_RUNTIME_UNAVAILABLE', 'INVALID_SPEC', 'CAPABILITY_UNAVAILABLE', 'MANUAL_ACCEPTANCE_REQUIRED'].includes(cause.code)) {
          return error(String(cause), { code: cause.code, verdict: 'INCONCLUSIVE' })
        }
        return error(String(cause), { code: 'ENVIRONMENT_UNAVAILABLE', causeCode: cause.code, verdict: 'INCONCLUSIVE' })
      }
      return failure(cause)
    }
  })
}
