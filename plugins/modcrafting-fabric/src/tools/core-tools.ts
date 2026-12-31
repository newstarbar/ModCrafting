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
  const message = cause instanceof Error ? cause.message : String(cause)
  return error(message, { code })
}

export function buildWorkbenchUrl(browser: BrowserViewHandle | undefined, runtime: FabricRuntime, options: { sessionId?: string; projectPath?: string; view?: string } = {}): string | undefined {
  if (!browser) return undefined
  const sid = options.sessionId
    || runtime.sessionIdForPath(options.projectPath)
    || runtime.listSessions().find((row) => row.status !== 'ended')?.sessionId
    || runtime.createSession({ name: '可视化任务' }).sessionId
  const url = new URL(browser.url)
  const fragment = new URLSearchParams(url.hash.slice(1))
  fragment.set('sessionId', sid)
  fragment.set('backendId', runtime.backendId)
  if (options.projectPath) fragment.set('project', path.resolve(options.projectPath))
  if (options.view) fragment.set('view', options.view)
  url.hash = fragment.toString()
  return url.href
}

/** Register the 16 high-cohesion core mod development MCP tools. */
export function registerCoreTools(ctx: ToolContext): void {
  const { registerTool, runtime, paths, version, browser, defaultWorkbenchMode, wrapper, observer } = ctx
  registerSourceTools(ctx)

  // 1. mod_session
  registerTool('mod_session', {
    ...metaFor('mod_session'),
    description:
      'Manage isolated ModCrafting task sessions (`create`, `read`, `resume`, `update`, `prompt`, `end`, `ack_feedback`). ' +
      'Prerequisite: call `create` (new task) or `resume` (existing task) first and pass the returned `sessionId` to all `mod_workbench`, `mod_build`, `mc_client`, `mc_control`, `mc_observe`, and `mc_test` calls. ' +
      'Every session automatically records a chronological process reel (real user prompts, source atlas reads/writes, texture/model/build creation, game clips, test report skim); rounds equal real user prompts. When a user sends a new task message in a host without the UserPromptSubmit hook, call `action="prompt"` with the user’s exact text. `end` finalizes the reel and returns `film` summary plus a `workbenchUrl` with `view=film`. ' +
      'When tool outputs include `_workbench.pendingUserActions`, handle them and call `ack_feedback`.',
    inputSchema: z.object({
      action: z.enum(['create', 'read', 'resume', 'update', 'prompt', 'end', 'ack_feedback']).describe('Session lifecycle action'),
      sessionId: z.string().optional().describe('Task session UUID (required for all actions except `create`)'),
      name: z.string().optional().describe('[create/update] Human-readable task name shown in the workbench'),
      projectPath: z.string().optional().describe('[create/update] Absolute path to the bound mod project root'),
      workspacePath: z.string().optional().describe('[create/update] Absolute path to the workspace or modpack root'),
      workspaceKind: z.enum(workspaceKinds).optional().describe('[create/update] Workspace kind (`mod` or `modpack`)'),
      activeMemberId: z.string().optional().describe('[create/update] Active member project ID in a modpack workspace'),
      prompt: z.string().max(8000).optional().describe('[create/prompt] The real user prompt text, verbatim. Each unique prompt starts the next reel round.'),
      phase: z.string().optional().describe('[update] Short plain-language phase label shown in the workbench header'),
      currentModule: panelIdSchema.optional().describe('[update] Active workbench panel ID'),
      recommendedModules: z.array(panelIdSchema).optional().describe('[update] Ordered list of recommended workbench panel IDs'),
      feedbackIds: z.array(z.string().uuid()).optional().describe('[ack_feedback] Specific user feedback UUIDs to acknowledge (omit to acknowledge all pending items)')
    })
  }, async (request) => {
    try {
      if (request.action === 'create') {
        const session = runtime.createSession({ name: request.name, projectPath: request.projectPath, workspacePath: request.workspacePath, workspaceKind: request.workspaceKind, activeMemberId: request.activeMemberId })
        if (typeof request.prompt === 'string' && request.prompt.trim()) runtime.recordUserPrompt(session.sessionId, request.prompt, { source: 'agent' })
        return result({ ok: true, session: compactSession(session), ...(runtime.filmSummary(session.sessionId) ? { film: runtime.filmSummary(session.sessionId) } : {}), members: runtime.workspaceMembers(session.sessionId), events: runtime.events(session.sessionId).slice(-30), pendingUserActions: runtime.pendingUserActions(session.sessionId) })
      }
      if (!request.sessionId) throw new CoreError('SESSION_REQUIRED', '除 create 外都需要 sessionId。')
      if (request.action === 'prompt') {
        if (typeof request.prompt !== 'string' || !request.prompt.trim()) throw new CoreError('PROMPT_REQUIRED', 'prompt 动作需要用户原始消息文本 prompt。')
        const session = runtime.readSession(request.sessionId)
        if (session.status === 'ended') throw new CoreError('SESSION_ENDED', '该任务会话已结束，不能记录新的用户 Prompt。')
        const scene = runtime.recordUserPrompt(request.sessionId, request.prompt, { source: 'agent' })
        return result({ ok: true, sessionId: request.sessionId, scene, film: runtime.filmSummary(request.sessionId) })
      }
      if (request.action === 'read') return result({ ok: true, session: compactSession(runtime.readSession(request.sessionId)), ...(runtime.filmSummary(request.sessionId) ? { film: runtime.filmSummary(request.sessionId) } : {}), members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId).slice(-30), pendingUserActions: runtime.pendingUserActions(request.sessionId) })
      if (request.action === 'resume') return result({ ok: true, session: compactSession(runtime.resumeSession(request.sessionId)), ...(runtime.filmSummary(request.sessionId) ? { film: runtime.filmSummary(request.sessionId) } : {}), members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId).slice(-30), pendingUserActions: runtime.pendingUserActions(request.sessionId) })
      if (request.action === 'ack_feedback') {
        const acknowledged = runtime.acknowledgeUserFeedback(request.sessionId, request.feedbackIds)
        return result({ ok: true, sessionId: request.sessionId, acknowledged, pendingUserActions: runtime.pendingUserActions(request.sessionId) })
      }
      if (request.action === 'end') {
        const session = runtime.endSession(request.sessionId)
        return result({
          ok: true, session: compactSession(session), film: session.film ?? runtime.filmSummary(request.sessionId),
          workbenchUrl: buildWorkbenchUrl(browser, runtime, { sessionId: request.sessionId, ...(session.projectPath ? { projectPath: session.projectPath } : {}), view: 'film' }),
          members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId).slice(-30)
        })
      }
      const { action: _action, sessionId, feedbackIds: _feedbackIds, ...changes } = request
      const session = runtime.updateSession(sessionId, changes)
      return result({ ok: true, session: compactSession(session), ...(runtime.filmSummary(sessionId) ? { film: runtime.filmSummary(sessionId) } : {}), members: runtime.workspaceMembers(sessionId), events: runtime.events(sessionId).slice(-30), pendingUserActions: runtime.pendingUserActions(sessionId) })
    } catch (cause) { return failure(cause) }
  })

  // 2. mod_workbench
  registerTool('mod_workbench', {
    ...metaFor('mod_workbench'),
    description:
      'Open or focus the live visual Mod Studio workbench in the browser. Works on empty directories, new projects, existing mods, and modpack roots (auto-selects `view: "pack"` when `projectPath` has `pack.json` and `view` is omitted). ' +
      'Automatically reuses an already-open tab via SSE instead of spawning duplicate tabs. In `builtin` mode, hand the returned `browserUrl` to the host browser tool (`present_files`).',
    inputSchema: z.object({
      sessionId: z.string().optional().describe('Task session UUID (creates a new session if omitted)'),
      projectPath: z.string().optional().describe('Absolute path to a mod project, modpack root, or empty directory'),
      view: panelIdSchema.optional().describe('Target panel ID (`overview`, `plan`, `textures`, `model`, `recipe`, `game`, `tests`, `reports`, `film`, `source`, `atlas`, `pack`, `replay`, etc.); omit to auto-detect (`pack` for modpacks, `overview` otherwise)'),
      open: z.boolean().default(true).describe('When false, return `browserUrl` and notify open tabs without launching a browser window'),
      forceOpen: z.boolean().default(false).describe('Force opening a new browser tab even when an SSE client is already connected'),
      mode: z.enum(['auto', 'system', 'builtin', 'link']).default('auto').describe('Delivery mode: `auto` (server default), `system` (OS browser), `builtin` (host embedded browser handoff), or `link` (URL only)')
    })
  }, async (request) => {
    try {
      const resolvedPath = request.projectPath ? path.resolve(request.projectPath) : undefined
      const existingDir = resolvedPath && fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isDirectory() ? resolvedPath : undefined
      const isPack = Boolean(existingDir && (fs.existsSync(path.join(existingDir, 'pack.json')) || fs.existsSync(path.join(existingDir, '.modcrafting', 'workspace.json'))))
      const resolvedView = request.view ?? (isPack ? 'pack' : 'overview')
      const sessionId = request.sessionId || runtime.createSession({ name: '可视化任务', ...(existingDir ? { projectPath: existingDir } : {}) }).sessionId
      if (request.sessionId) runtime.resumeSession(sessionId)
      const currentSession = runtime.readSession(sessionId)
      const nextRecommended = [resolvedView, ...(currentSession.recommendedModules || []).filter((m) => m !== resolvedView)].slice(0, 3)
      runtime.updateSession(sessionId, { ...(existingDir ? { projectPath: existingDir } : {}), currentModule: resolvedView, recommendedModules: nextRecommended })
      return result(await openWorkbench(browser?.url, {
        ...request,
        view: request.view,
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
    description:
      'Manage the interactive Plan Mode workspace (`.modcrafting/plan.md`, `plan.agent.md`, `plan-meta.json`) synced live to the workbench Plan Studio. ' +
      'Use for complex multi-system mods, client rendering/cinematic/shader/audio mods, full recreations, or modpacks (skip for simple 1–3 item edits). ' +
      'Actions: `read`, `write` (user or agent markdown; pass `expectedRevision` from `read`), `set_status`, `toggle_milestone`, `add_milestone`, `add_comment`, `resolve_comment`.',
    inputSchema: z.object({
      action: z.enum(['read', 'write', 'set_status', 'toggle_milestone', 'add_milestone', 'add_comment', 'resolve_comment']).describe('Plan Studio action'),
      projectPath: z.string().min(1).describe('Absolute path to the target project, modpack, or planning directory'),
      sessionId: z.string().uuid().optional().describe('Optional task session UUID to update workbench phase and active module'),
      doc: z.enum(['user', 'agent']).default('user').describe('[write/add_comment] Document target: `user` (.modcrafting/plan.md) or `agent` (.modcrafting/plan.agent.md)'),
      content: z.string().optional().describe('[write] Full Markdown document content (use `- [ ]` checkboxes for milestones)'),
      expectedRevision: z.string().nullable().optional().describe('[write] Last read revision SHA-256 for conflict detection, or null for initial creation'),
      summary: z.string().optional().describe('[write] Short summary of this plan revision'),
      status: z.enum(['draft', 'reviewing', 'approved', 'executing', 'completed']).optional().describe('[set_status] New lifecycle status'),
      milestoneId: z.string().optional().describe('[toggle_milestone] Milestone ID from `read`'),
      title: z.string().optional().describe('[add_milestone] New milestone title'),
      phase: z.string().optional().describe('[add_milestone] Optional milestone phase label'),
      sectionId: z.string().optional().describe('[add_comment] Target section ID from `read`'),
      sectionTitle: z.string().optional().describe('[add_comment] Target section heading title'),
      body: z.string().optional().describe('[add_comment] Comment reply text'),
      commentId: z.string().optional().describe('[resolve_comment] Review comment ID to mark resolved')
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
    description:
      'Check JDK 21, Gradle cache storage, Observer/Builder bundles, and offline knowledge assets (`status`), scan/configure JDK (`toolchain_*`), manage/migrate Gradle cache root (`storage*`), or download offline knowledge assets (`prepare_assets`). ' +
      'Run `status` before the first build when JDK readiness is uncertain; if JDK 21 is missing, run `toolchain_scan` + `toolchain_write` without asking the user to restart their host.',
    inputSchema: z.object({
      action: z.enum(['status', 'toolchain_read', 'toolchain_scan', 'toolchain_write', 'toolchain_clear', 'storage', 'storage_write', 'storage_migrate', 'storage_clean', 'prepare_assets']).default('status').describe('Environment/toolchain action'),
      projectPath: z.string().optional().describe('Optional absolute path to evaluate project-specific JDK/storage readiness'),
      sessionId: z.string().uuid().optional().describe('[status] Optional task session UUID included in the returned `browserUrl`'),
      javaHome: z.string().optional().describe('[toolchain_write] Absolute path to a local JDK 21 directory'),
      cacheRoot: z.string().optional().describe('[storage_write/storage_migrate] Absolute directory path for managed Gradle caches (not a drive root)'),
      confirm: z.boolean().optional().describe('[storage_migrate/storage_clean] Must be true to execute cache migration or deletion'),
      names: z.array(z.enum(['minecraft-data', 'mc-wiki-zh', 'mc-wiki-zh-index', 'agent-knowledge'])).min(1).optional().describe('[prepare_assets] Subset of offline knowledge assets to download (omit for all)'),
      minecraft: z.string().min(1).optional().describe('[prepare_assets] Target Minecraft version for minecraft-data (e.g. "1.21.4")')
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
    description:
      'Inspect an existing mod project (`inspect`), create a Code-First mod project (`scaffold` — defaults to Fabric 1.21.4 Mojmap with ModItems/ModBlocks/ModCreativeTabs/Client/Mixin skeleton; also supports NeoForge or optional Yarn), ' +
      'scan all handwritten Java registrations, assets, and missing lang keys (`scan`), or query the Minecraft/Loader compatibility matrix (`targets`).',
    inputSchema: z.object({
      action: z.enum(['inspect', 'scaffold', 'scan', 'targets']).describe('Project management action'),
      projectPath: z.string().optional().describe('[inspect/scaffold/scan] Absolute path to the mod project root directory'),
      sessionId: z.string().uuid().optional().describe('[scaffold] Task session UUID to bind the newly created project to'),
      modId: z.string().min(2).optional().describe('[scaffold] Lowercase mod identifier (e.g. "ruby_craft")'),
      modName: z.string().min(1).optional().describe('[scaffold] Human-readable mod display name'),
      packageName: z.string().optional().describe('[scaffold] Optional Java root package (defaults to com.example.<modId>)'),
      loader: z.enum(['fabric', 'neoforge', 'forge']).optional().describe('[scaffold/targets] Mod loader (default: "fabric")'),
      minecraft: z.string().min(1).optional().describe('[scaffold/targets] Minecraft version (default: "1.21.4")'),
      mappings: z.enum(['mojmap', 'yarn']).optional().describe('[scaffold] Mapping flavour for Fabric (`mojmap` default, or `yarn`)'),
      minimal: z.boolean().optional().describe('[scaffold] Generate minimal Gradle skeleton without Code-First registry helpers')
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
      const bindSessionId = request.sessionId || runtime.listSessions().find((row) => row.status !== 'ended' && !row.projectPath)?.sessionId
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
    description:
      'Authoritative Minecraft/Fabric/NeoForge API intelligence — call BEFORE writing uncertain Java or Mixin code so you never guess class names or method descriptors. ' +
      'Prefer `search_symbols` and `inspect_class` (reads the project\'s real remapped classpath JARs via `javap -p -s` and `-sources.jar` in its exact Mojmap/Yarn mapping). ' +
      'Also provides mapping-aware `docs`, `vanilla_data` (block/item/entity/enchantment/recipe IDs & stats), and `wiki`.',
    inputSchema: z.object({
      action: z.enum(['search_symbols', 'inspect_class', 'docs', 'vanilla_data', 'wiki']).describe('API lookup action'),
      query: z.string().min(1).optional().describe('[search_symbols/docs/vanilla_data/wiki] Search query or symbol substring'),
      className: z.string().min(1).optional().describe('[inspect_class] Simple or fully-qualified class name (e.g. "net.minecraft.world.item.Item" or "LivingEntity")'),
      projectPath: z.string().optional().describe('[search_symbols/inspect_class/vanilla_data] Absolute path to the mod project root (optional on `docs`/`wiki` for mapping/version detection)'),
      sessionId: z.string().uuid().optional().describe('[inspect_class] Optional task session UUID to record source-look side evidence'),
      scope: z.enum(['all', 'minecraft', 'fabric-api', 'neoforge', 'forge']).default('all').describe('[search_symbols] Filter JAR scope'),
      kind: z.enum(['block', 'item', 'entity', 'enchantment', 'recipe']).optional().describe('[vanilla_data] Vanilla registry category'),
      memberFilter: z.string().optional().describe('[inspect_class] Optional substring filter on method/field names'),
      includeDescriptors: z.boolean().default(false).describe('[inspect_class] Include JVM bytecode descriptors (`javap -s`) — set true before writing `@Inject`/`@Redirect` Mixins'),
      includeSource: z.boolean().default(true).describe('[inspect_class] Include decompiled source snippet when `-sources.jar` is available'),
      limit: z.number().int().min(1).max(40).default(12).describe('[search_symbols/docs/wiki] Max results to return (1–40)')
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
    description:
      'Run fast offline static validation on a mod project BEFORE compiling: checks platform metadata (fabric.mod.json / neoforge.mods.toml / mods.toml), ' +
      'Java entrypoint & Mixin class existence, Gradle wrapper, 1.21.4 `items/<name>.json` model definitions, models, textures, blockstates, lang JSON, and recipes.',
    inputSchema: z.object({
      projectPath: z.string().min(1).describe('Absolute path to the mod project root directory')
    })
  }, async ({ projectPath }) => {
    try { return result(validateFabricProject(resolveProjectPath(projectPath))) }
    catch (cause) { return failure(cause) }
  })

  // 7. mod_build
  registerTool('mod_build', {
    ...metaFor('mod_build'),
    description:
      'Start Gradle compilation/packaging (`start`: prefer `compileJava` or `classes` for fast iteration, `build` for final deliverable JAR), ' +
      'poll status + structured `diagnostics[]` (`status`, use `waitMs: 30000` instead of short polling), page raw logs (`log`), or cancel (`stop`). ' +
      'A returned `jobId` means started, NOT succeeded — wait until status is `completed`.',
    inputSchema: z.object({
      action: z.enum(['start', 'status', 'log', 'stop']).describe('Build job action'),
      sessionId: z.string().uuid().describe('Active task session UUID'),
      projectPath: z.string().optional().describe('[start] Absolute path to the mod project root'),
      jobId: z.string().optional().describe('[status/log/stop] Job ID returned by `start`'),
      task: z.string().regex(/^[A-Za-z][A-Za-z0-9:.-]*$/).default('classes').describe('[start] Gradle task name (`compileJava` / `classes` for fast iteration, `build` for final JAR)'),
      waitMs: z.number().int().min(0).max(120_000).optional().describe('[start/status] Server-side wait budget in ms before returning (recommended: 20000–30000)'),
      offset: z.number().int().min(0).optional().describe('[log] 0-based log chunk start index'),
      limit: z.number().int().min(1).max(500).optional().describe('[log] Max log chunks to return (default 200)')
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
    description:
      'List, resolve (with parent chain & textures for 3D preview), and atomically save native Minecraft block/item JSON models and blockstates (`list`, `read_model`, `save_model`, `read_blockstate`), ' +
      'plus compact 3D voxel DSL helpers (`voxel_template`, `voxel_validate`). On Minecraft 1.21.4+, every item also needs `assets/<modid>/items/<name>.json`.',
    inputSchema: z.object({
      action: z.enum(['list', 'read_model', 'save_model', 'read_blockstate', 'voxel_template', 'voxel_validate']).describe('Model studio action'),
      projectPath: z.string().min(1).describe('Absolute path to the mod project root'),
      modelId: z.string().optional().describe('[read_model/save_model] Model ID relative to models/ (e.g. "block/runestone" or "item/ruby_sword")'),
      blockstate: z.string().optional().describe('[read_blockstate] Blockstate file stem (e.g. "runestone")'),
      json: z.record(z.string(), z.unknown()).optional().describe('[save_model] Complete Minecraft model JSON object'),
      expectedRevision: z.string().nullable().optional().describe('[save_model] Last read SHA-256 revision for conflict safety, or null for new model'),
      voxel: z.unknown().optional().describe('[voxel_validate] Voxel model spec object to validate'),
      kind: z.enum(['block', 'item']).optional().describe('[voxel_template] Template target kind (`block` or `item`)')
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
    description:
      'Manage native Minecraft recipes (`recipe_list`, `recipe_read`, `recipe_catalog`, `recipe_save`, `recipe_migrate`) and bilingual language tables (`lang_read`, `lang_save` with automatic missing-key detection). ' +
      'Always pass `expectedRevision` / `expectedRevisions` from read to avoid overwriting user edits.',
    inputSchema: z.object({
      action: z.enum(['recipe_list', 'recipe_read', 'recipe_catalog', 'recipe_save', 'recipe_migrate', 'lang_read', 'lang_save']).describe('Data/localization action'),
      projectPath: z.string().min(1).describe('Absolute path to the mod project root'),
      recipeId: z.string().optional().describe('[recipe_read/recipe_save] Recipe ID (e.g. "<modid>:ruby_sword")'),
      content: z.string().optional().describe('[recipe_save] Raw JSON text for the recipe file'),
      expectedRevision: z.string().nullable().optional().describe('[recipe_save] Last read SHA-256 revision, or null for new recipe'),
      confirm: z.boolean().optional().describe('[recipe_migrate] Must be true to execute legacy recipe migration'),
      zh_cn: z.record(z.string(), z.string()).optional().describe('[lang_save] Full Simplified Chinese (`zh_cn.json`) key-value map'),
      en_us: z.record(z.string(), z.string()).optional().describe('[lang_save] Full English (`en_us.json`) key-value map'),
      expectedRevisions: z.object({
        zh_cn: z.string().nullable().optional().describe('Expected SHA-256 revision for zh_cn.json (or null for new)'),
        en_us: z.string().nullable().optional().describe('Expected SHA-256 revision for en_us.json (or null for new)')
      }).optional().describe('[lang_save] Per-locale conflict-check revisions from `lang_read`')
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
    description:
      'Launch (`run`), wait/monitor (`status` with `waitMs: 25000, brief: true` until `canRunTests === true`), stop (`stop`) the session-owned Minecraft client, ' +
      'manage session test profiles (`profile_read`/`profile_write` — saveAsProjectDefault only when user asks), hot-reload assets/datapacks (`reload_assets`), or JDWP HotSwap Java method bodies (`hotswap`; on `HOTSWAP_SCHEMA_CHANGED`, stop → build → run).',
    inputSchema: z.object({
      action: z.enum(['run', 'status', 'stop', 'profile_read', 'profile_write', 'reload_assets', 'hotswap']).describe('Minecraft client lifecycle action'),
      sessionId: z.string().uuid().describe('Active task session UUID'),
      projectPath: z.string().optional().describe('[run/profile_*] Absolute path to the mod project root'),
      instanceId: z.string().optional().describe('[status/stop/reload_assets/hotswap] Specific client instance ID (defaults to session active instance)'),
      gameDirectory: z.string().optional().describe('[run] Optional custom isolated game directory override'),
      profile: testProfileSchema.optional().describe('[run/profile_write] Test world, resolution, audio, terrain, and HUD configuration'),
      saveAsProjectDefault: z.boolean().default(false).describe('[profile_write] Persist profile as project default (only set true when explicitly requested by user)'),
      waitMs: z.number().int().min(0).max(120_000).optional().describe('[status] Server-side wait budget in ms until `canRunTests` or state change (recommended: 20000–25000)'),
      brief: z.boolean().optional().describe('[status] Return compact readiness summary (`canRunTests`, `bridgeReady`, `preparation.phase`, `control.mode`)')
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
    description:
      'Control the running session Minecraft client: inspect/switch AI vs manual takeover (`takeover_status`, `takeover_take`, `takeover_release`), ' +
      'execute a Minecraft command (`command`), or inject keyboard/mouse/GUI input (`input`). ' +
      'Accepted `args.key`: `w/a/s/d/e/q/f`, `space`, `shift`, `ctrl`, `escape`/`esc`, `enter`/`return`, `tab`, `f1`..`f12`, `key.keyboard.*`, or GLFW integer keycodes (e.g. `257`). ' +
      'Recovery: on `MANUAL_TAKEOVER_ACTIVE`, pause and wait for the user to return control.',
    inputSchema: z.object({
      action: z.enum(['takeover_status', 'takeover_take', 'takeover_release', 'command', 'input']).describe('Client control action'),
      sessionId: z.string().uuid().describe('Active task session UUID'),
      instanceId: z.string().optional().describe('Target Minecraft instance ID (defaults to session active instance)'),
      command: z.string().min(1).optional().describe('[command] Minecraft slash command to execute (e.g. "/give @p diamond 1")'),
      inputAction: z.enum(INPUT_ACTIONS).optional().describe('[input] Structured input primitive (`key_press`, `mouse_click`, `click_slot`, `click_widget`, `use`, `attack`, etc.)'),
      args: z.record(z.string(), z.unknown()).optional().describe('[input] Input primitive arguments (e.g. `{ key: "e" }`, `{ slot: 0, button: 0, shift: false }`, `{ durationMs: 120 }`)')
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
    description:
      'Observe the running session Minecraft client via Observer V2 (`snapshot`, `screenshot`, `capture_sequence`, `compare_captures`, `entity_query`, `widgets`, `entity_nbt`). ' +
      'For dynamic visuals/animations/shaders: prefer `capture_sequence` with `mode: "ticks"` (deterministic `/tick freeze` + `/tick step 1t`, up to 120 frames, optional `preRoll`, `triggerCommands`, `tickRate`) ' +
      'or `mode: "frames"` (every-render-frame real-time recording with `durationMs`, `scale`, `format`, `readback`, optional witness camera `view: "main"|"follow"|"topdown"`, returning `metrics`, `analysis` visual-screening verdict, and `keyFrames`). ' +
      'Use `compare_captures` for frame-by-frame baseline regression between two `seq-*` directories. Note: `analysis.verdict` and screenshots are visual-screening evidence only, NEVER gameplay PASS.',
    inputSchema: z.object({
      action: z.enum(['snapshot', 'screenshot', 'capture_sequence', 'compare_captures', 'entity_query', 'widgets', 'entity_nbt']).describe('Observation action'),
      sessionId: z.string().uuid().describe('Active task session UUID'),
      instanceId: z.string().optional().describe('Target Minecraft instance ID (defaults to session active instance)'),
      inline: z.boolean().optional().describe('[screenshot/capture_sequence] Return base64 image data inline (default false to keep context compact)'),
      hideObserverHud: z.boolean().optional().describe('[screenshot/capture_sequence] Temporarily hide Observer overlay banner for clean captures'),
      mode: z.enum(['live', 'ticks', 'frames']).optional().describe('[capture_sequence] Capture strategy: `ticks` (deterministic tick-step), `frames` (every render frame), or `live` (legacy interval polling)'),
      frames: z.number().int().min(2).max(120).optional().describe('[capture_sequence, mode=ticks|live] Number of frames to capture (2–120)'),
      intervalMs: z.number().int().min(120).max(3000).optional().describe('[capture_sequence, mode=live] Milliseconds between sampled frames (120–3000)'),
      preRoll: z.number().int().min(0).max(3).optional().describe('[capture_sequence, mode=ticks] Pre-roll frames captured before running `triggerCommands` (0–3)'),
      triggerCommands: z.array(z.string().min(1).max(500)).max(8).optional().describe('[capture_sequence, mode=ticks|frames] Commands fired right as recording begins'),
      tickRate: z.number().min(1).max(20).optional().describe('[capture_sequence, mode=ticks] Slow-motion tick rate (1–20 TPS) for player-driven effects'),
      durationMs: z.number().int().min(200).max(15000).optional().describe('[capture_sequence, mode=frames] Real-time recording window in ms (200–15000)'),
      maxFrames: z.number().int().min(60).max(1800).optional().describe('[capture_sequence, mode=frames] Maximum recorded frames cap (60–1800)'),
      scale: z.number().min(0.25).max(1).optional().describe('[capture_sequence, mode=frames] Resolution downscale factor (0.25–1.0)'),
      format: z.enum(['jpg', 'png']).optional().describe('[capture_sequence, mode=frames] Frame image encoding (`jpg` faster/smaller, `png` lossless)'),
      readback: z.enum(['auto', 'screenshot', 'pbo']).optional().describe('[capture_sequence, mode=frames] OpenGL framebuffer readback backend'),
      view: z.enum(['main', 'follow', 'topdown']).optional().describe('[capture_sequence, mode=frames] Observer witness camera angle (`main`, 3/4 `follow`, or overhead `topdown`)'),
      baselineDirectory: z.string().min(1).max(400).optional().describe('[compare_captures] Relative or absolute path to baseline `seq-*` directory under modcrafting-shots'),
      candidateDirectory: z.string().min(1).max(400).optional().describe('[compare_captures] Relative or absolute path to candidate `seq-*` directory under modcrafting-shots'),
      tolerance: z.number().min(0).max(64).optional().describe('[compare_captures] Per-pixel diff tolerance threshold (0–64)'),
      label: z.string().max(32).optional().describe('[capture_sequence] Short alphanumeric tag appended to the `seq-*` directory name'),
      radius: z.number().int().min(1).max(64).optional().describe('[snapshot/entity_query] Search radius in blocks around player (1–64)'),
      includeRecipes: z.boolean().optional().describe('[snapshot] Include loaded recipe IDs in snapshot'),
      includeTraces: z.boolean().optional().describe('[snapshot] Include HUD/render/combat observation traces'),
      traceLimit: z.number().int().min(0).max(256).optional().describe('[snapshot] Max trace entries per trace stream (0–256)'),
      includeBlocks: z.boolean().optional().describe('[snapshot] Include sampled block state & block entity data'),
      entityLimit: z.number().int().min(1).max(64).optional().describe('[snapshot] Max nearby entities returned (1–64)'),
      recipeLimit: z.number().int().min(0).max(500).optional().describe('[snapshot] Max recipe IDs returned (0–500)'),
      full: z.boolean().optional().describe('[snapshot] Return full untruncated snapshot payload'),
      type: z.string().optional().describe('[entity_query] Filter by entity type ID (e.g. "minecraft:zombie")'),
      name: z.string().optional().describe('[entity_query] Filter by entity custom/display name'),
      tag: z.string().optional().describe('[entity_query] Filter by integrated-server command tag'),
      team: z.string().optional().describe('[entity_query] Filter by scoreboard team name'),
      limit: z.number().int().min(1).max(64).optional().describe('[entity_query] Max matching entities returned (1–64)'),
      selector: z.string().optional().describe('[entity_nbt] Minecraft entity selector (e.g. "@e[type=zombie,limit=1]")'),
      path: z.string().optional().describe('[entity_nbt] SNBT path to inspect (e.g. "Health" or "ArmorItems")')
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
    description:
      'Run deterministic GameTestSpec v2 verification (`template`, `start`, `batch`, `status`) on live Observer V2 or headless GameTest server, returning strict `PASS` / `FAIL` / `INCONCLUSIVE` verdicts and report paths. ' +
      'Prerequisite for `live`: wait until `mc_client(action="status")` reports `canRunTests === true`. ' +
      '`mode: "auto"` uses a running session client when present, otherwise falls back to headless GameTest for server-verifiable specs. Never report `INCONCLUSIVE` as passed.',
    inputSchema: z.object({
      action: z.enum(['template', 'start', 'batch', 'status']).describe('GameTest workflow action'),
      sessionId: z.string().uuid().optional().describe('Active task session UUID (required for `start`, `batch`, and `status`)'),
      instanceId: z.string().optional().describe('[start/batch] Target live Minecraft instance ID'),
      jobId: z.string().optional().describe('[status] Test job ID returned by `start` or `batch`'),
      featureType: z.enum(['new_item', 'new_block', 'new_recipe', 'entity_behavior', 'player_interaction', 'hud_gui']).default('new_item').describe('[template] Feature archetype used to generate a valid starter GameTestSpec'),
      spec: gameTestSpecSchema.optional().describe('[start] Single GameTestSpec v2 definition (actions, assertions, finally cleanup)'),
      specs: z.array(gameTestSpecSchema).min(1).max(MAX_BATCH_TESTS).optional().describe('[batch] Up to 20 independent GameTestSpec v2 scenarios executed in one run'),
      mode: z.enum(['auto', 'live', 'headless']).default('auto').describe('[start/batch] Execution lane: `auto` (live if running else headless), `live` (Observer V2 client), or `headless` (Gradle GameTest server)'),
      projectPath: z.string().optional().describe('[start/batch] Project root path (needed for headless lane when session has no bound project)'),
      waitMs: z.number().int().min(0).max(120_000).optional().describe('[start/batch/status] Server-side wait budget in ms before returning')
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
        const unsupported = unsupportedGameTestEvidence(request.spec, { allowServerTags: true })
        if (unsupported.length) return error(`测试包含当前通道无法自动证明的断言：${unsupported.join('；')}`, { code: 'CAPABILITY_UNAVAILABLE', verdict: 'INCONCLUSIVE' })
        if (request.spec.visualOnly) return error('visualOnly 场景需要人工截图验收，不会自动标 PASS。', { code: 'MANUAL_ACCEPTANCE_REQUIRED', verdict: 'INCONCLUSIVE' })
        if (!headlessLane) await runtime.assertNoManualTakeover(request.instanceId, request.sessionId)
        const started = runtime.startTest(request.spec, request.instanceId, request.sessionId, { mode: request.mode, projectPath: request.projectPath })
        const budget = request.waitMs ?? (started.mode === 'headless' ? 120_000 : 10_000)
        if (!budget) return result(started)
        const job = await runtime.waitForJob(started.jobId, request.sessionId, budget)
        const settled = 'result' in job && job.result && typeof job.result === 'object' ? job.result as Record<string, unknown> : undefined
        return result({ ...started, job: compactJob(job), ...(settled ? { verdict: settled.verdict, code: settled.code, reportPath: settled.reportPath, mode: settled.mode ?? started.mode, acceptance: settled.acceptance } : {}) })
      }
      if (!request.specs?.length) throw new CoreError('INVALID_ARGUMENT', 'batch 需要 specs 数组。')
      for (const [index, spec] of request.specs.entries()) {
        const unsupported = unsupportedGameTestEvidence(spec, { allowServerTags: true })
        if (unsupported.length) return error(`第 ${index + 1} 个场景（${spec.id}）包含无法自动证明的断言：${unsupported.join('；')}`, { code: 'CAPABILITY_UNAVAILABLE', verdict: 'INCONCLUSIVE' })
        if (spec.visualOnly) return error(`第 ${index + 1} 个场景（${spec.id}）为 visualOnly，请单独人工验收。`, { code: 'MANUAL_ACCEPTANCE_REQUIRED', verdict: 'INCONCLUSIVE' })
      }
      if (!headlessLane) await runtime.assertNoManualTakeover(request.instanceId, request.sessionId)
      const started = runtime.startTestBatch(request.specs, request.instanceId, request.sessionId, { mode: request.mode, projectPath: request.projectPath })
      const budget = request.waitMs ?? (started.mode === 'headless' ? 120_000 : 60_000)
      if (!budget) return result(started)
      const job = await runtime.waitForJob(String(started.jobId), request.sessionId, budget)
      const settled = 'result' in job && job.result && typeof job.result === 'object' ? job.result as Record<string, unknown> : undefined
      return result({ ...started, job: compactJob(job), ...(settled ? { verdict: settled.verdict, code: settled.code, passed: settled.passed, failed: settled.failed, inconclusive: settled.inconclusive, skipped: settled.skipped, results: settled.results, reportPath: settled.reportPath, mode: settled.mode ?? started.mode } : {}) })
    } catch (cause) {
      if (cause instanceof CoreError) {
        if (['MANUAL_TAKEOVER_ACTIVE', 'TARGET_RUNTIME_UNAVAILABLE', 'INVALID_SPEC', 'CAPABILITY_UNAVAILABLE', 'MANUAL_ACCEPTANCE_REQUIRED'].includes(cause.code)) {
          return error(cause.message, { code: cause.code, verdict: 'INCONCLUSIVE' })
        }
        return error(cause.message, { code: 'ENVIRONMENT_UNAVAILABLE', causeCode: cause.code, verdict: 'INCONCLUSIVE' })
      }
      return failure(cause)
    }
  })
}
