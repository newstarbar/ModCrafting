import * as fs from 'node:fs'
import * as path from 'node:path'
import { z } from 'zod'
import {
  CoreError, guiWorkspace, guiRequestSchema, resolveProjectPath, FABRIC_TARGET,
  inspectFabricProject, lookupMinecraftData, materializeProject, searchFabricDocs,
  contentWorkspace, contentRequestSchema, searchWiki, projectRuntimePaths,
  validateFabricProject, recipeWorkspace, recipeRequestSchema, gameTestSpecSchema,
  gameTestTemplate, unsupportedGameTestEvidence, MAX_BATCH_TESTS,
  textureWorkspace, textureRequestSchema, guiTextureWorkspace, guiTextureRequestSchema,
  testProfileSchema, type GameFeatureType, voxelWorkspace, voxelRequestSchema,
  resolveTarget, targetSummary, matrix, getRegistry, summarize, capabilitiesFor,
  panelIdSchema, workspaceKinds, questWorkspace, questRequestSchema,
  discoverPack, packDiscoverRequestSchema, packBaseline, packBaselineRequestSchema,
  packWorkspaceAction, packActionRequestSchema, bridgeScaffold, bridgeScaffoldRequestSchema,
  transformAction, transformActionRequestSchema, buildWorkspace, buildRequestSchema,
  formatBuildFailure
} from '../../../../packages/modcrafting-core/src/index.ts'
import { openWorkbench } from '../workbench.ts'
import { discoveryReaderFor } from '../registry-reader.ts'
import { error, imageResult, metaFor, result } from '../output.ts'
import { briefStatus, buildWorkbenchUrl, compactJob, compactStatus, conditionResult, failure, type ToolContext } from './core-tools.ts'

const INPUT_ACTIONS = ['key_down', 'key_up', 'key_press', 'press_key', 'mouse_click', 'mouse_move', 'scroll', 'click_at', 'click_widget', 'click_slot', 'set_text', 'forward', 'back', 'left', 'right', 'jump', 'sneak', 'sprint', 'use', 'attack', 'inventory', 'drop', 'swap_hands'] as const

/**
 * Optional backward-compatibility aliases activated only via `--legacy-tools`.
 */
export function registerLegacyTools(ctx: ToolContext): void {
  const { registerTool, runtime, paths, version, browser, defaultWorkbenchMode, wrapper, observer } = ctx

  registerTool('modcrafting_session', { ...metaFor('modcrafting_session'), description: '[Legacy alias for mod_session]', inputSchema: z.object({ action: z.enum(['create', 'read', 'resume', 'update', 'end', 'ack_feedback']), sessionId: z.string().optional(), name: z.string().optional(), projectPath: z.string().optional(), workspacePath: z.string().optional(), workspaceKind: z.enum(workspaceKinds).optional(), activeMemberId: z.string().optional(), phase: z.string().optional(), currentModule: panelIdSchema.optional(), recommendedModules: z.array(panelIdSchema).optional(), feedbackIds: z.array(z.string().uuid()).optional() }) }, async (request) => {
    try {
      if (request.action === 'create') {
        const session = runtime.createSession({ name: request.name, projectPath: request.projectPath, workspacePath: request.workspacePath, workspaceKind: request.workspaceKind, activeMemberId: request.activeMemberId })
        return result({ ok: true, session, members: runtime.workspaceMembers(session.sessionId), events: runtime.events(session.sessionId) })
      }
      if (!request.sessionId) throw new CoreError('SESSION_REQUIRED', '除 create 外都需要 sessionId。')
      if (request.action === 'read') return result({ ok: true, session: runtime.readSession(request.sessionId), members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId) })
      if (request.action === 'resume') return result({ ok: true, session: runtime.resumeSession(request.sessionId), members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId) })
      if (request.action === 'ack_feedback') return result({ ok: true, acknowledged: runtime.acknowledgeUserFeedback(request.sessionId, request.feedbackIds) })
      if (request.action === 'end') return result({ ok: true, session: runtime.endSession(request.sessionId), members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId) })
      const { action: _action, sessionId, feedbackIds: _f, ...changes } = request
      return result({ ok: true, session: runtime.updateSession(sessionId, changes), members: runtime.workspaceMembers(sessionId), events: runtime.events(sessionId) })
    } catch (cause) { return failure(cause) }
  })

  registerTool('modcrafting_test_profile', { ...metaFor('modcrafting_test_profile'), description: '[Legacy alias for mc_client profile_*]', inputSchema: z.object({ action: z.enum(['read', 'write']), sessionId: z.string().uuid(), projectPath: z.string().optional(), profile: testProfileSchema.optional(), saveAsProjectDefault: z.boolean().default(false) }) }, async (request) => {
    try {
      if (request.action === 'read') return result({ ok: true, sessionId: request.sessionId, profile: runtime.getTestProfile(request.sessionId, request.projectPath) })
      if (!request.profile) throw new CoreError('PROFILE_REQUIRED', '写入配置时需要完整 profile。')
      return result(runtime.setTestProfile(request.sessionId, request.profile, { projectPath: request.projectPath, saveAsProjectDefault: request.saveAsProjectDefault }))
    } catch (cause) { return failure(cause) }
  })

  registerTool('minecraft_test_template', { ...metaFor('minecraft_test_template'), description: '[Legacy alias for mc_test template]', inputSchema: z.object({ featureType: z.enum(['new_item', 'new_block', 'new_recipe', 'entity_behavior', 'player_interaction', 'hud_gui']).default('new_item') }) }, async ({ featureType }) => result({ ok: true, spec: gameTestTemplate(featureType as GameFeatureType), schema: gameTestSpecSchema.toJSONSchema() }))

  registerTool('modcrafting_open_workbench', { ...metaFor('modcrafting_open_workbench'), description: '[Legacy alias for mod_workbench]', inputSchema: z.object({ sessionId: z.string().optional(), projectPath: z.string().optional(), view: panelIdSchema.default('overview'), open: z.boolean().default(true), forceOpen: z.boolean().default(false), mode: z.enum(['auto', 'system', 'builtin', 'link']).default('auto') }) }, async (request) => {
    try {
      const resolvedPath = request.projectPath ? path.resolve(request.projectPath) : undefined
      const existingDir = resolvedPath && fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isDirectory() ? resolvedPath : undefined
      const sessionId = request.sessionId || runtime.createSession({ name: '可视化任务', ...(existingDir ? { projectPath: existingDir } : {}) }).sessionId
      if (request.sessionId) runtime.resumeSession(sessionId)
      runtime.updateSession(sessionId, { ...(existingDir ? { projectPath: existingDir } : {}), currentModule: request.view, recommendedModules: [request.view] })
      return result(await openWorkbench(browser?.url, { ...request, projectPath: resolvedPath, sessionId, backendId: runtime.backendId, defaultMode: defaultWorkbenchMode, hasActiveClient: (id) => Boolean(browser?.hasActiveClient(id)), notifyNavigate: (id, view, target) => Boolean(browser?.notifyNavigate(id, view, target)) }))
    } catch (cause) { return failure(cause) }
  })

  registerTool('fabric_gui_workspace', { ...metaFor('fabric_gui_workspace'), description: '[Legacy declarative GUI workspace]', inputSchema: guiRequestSchema }, async (req) => { try { return result(guiWorkspace(paths, req)) } catch (cause) { return failure(cause) } })
  registerTool('fabric_content_workspace', { ...metaFor('fabric_content_workspace'), description: '[Legacy declarative content workspace]', inputSchema: contentRequestSchema }, async (req) => { try { return result(contentWorkspace(runtime.paths, req)) } catch (cause) { return failure(cause) } })
  registerTool('fabric_voxel_workspace', { ...metaFor('fabric_voxel_workspace'), description: '[Legacy alias for mod_model voxel_*]', inputSchema: voxelRequestSchema }, async (req) => { try { return result(voxelWorkspace(runtime.paths, req)) } catch (cause) { return failure(cause) } })
  registerTool('fabric_texture_workspace', { ...metaFor('fabric_texture_workspace'), description: '[Legacy alias for mod_texture]', inputSchema: textureRequestSchema }, async (req) => { try { const v = textureWorkspace(runtime.paths, req); return imageResult(v, v.image) } catch (cause) { return failure(cause) } })
  registerTool('fabric_gui_texture_workspace', { ...metaFor('fabric_gui_texture_workspace'), description: '[Legacy alias for mod_texture gui]', inputSchema: guiTextureRequestSchema }, async (req) => { try { return result(guiTextureWorkspace(req)) } catch (cause) { return failure(cause) } })
  registerTool('fabric_build_workspace', { ...metaFor('fabric_build_workspace'), description: '[Legacy alias for mc_build_workspace]', inputSchema: buildRequestSchema }, async (req) => {
    try {
      const value = buildWorkspace(runtime.paths, req)
      if (value.ok === false && Array.isArray(value.errors)) return error(`建筑 spec 有问题：${formatBuildFailure(value.errors as Array<{ path: string; message: string }>)}`, { ...value, code: value.code })
      return 'image' in value && typeof value.image === 'string' ? imageResult(value, value.image) : result(value)
    } catch (cause) { return failure(cause) }
  })
  registerTool('fabric_recipe_workspace', { ...metaFor('fabric_recipe_workspace'), description: '[Legacy alias for mod_data recipe_*]', inputSchema: recipeRequestSchema }, async (req) => { try { return result(recipeWorkspace(paths, req)) } catch (cause) { return failure(cause) } })
  registerTool('modcrafting_quest_workspace', { ...metaFor('modcrafting_quest_workspace'), description: '[Legacy alias for modpack_quest]', inputSchema: questRequestSchema }, async (req) => { try { return result(questWorkspace(req.workspacePath, req)) } catch (cause) { return failure(cause) } })
  registerTool('modcrafting_pack_discover', { ...metaFor('modcrafting_pack_discover'), description: '[Legacy alias for modpack_workspace discover]', inputSchema: packDiscoverRequestSchema }, async (req) => { try { return result({ ...await discoverPack(discoveryReaderFor(paths.dataRoot), req) }) } catch (cause) { return failure(cause) } })
  registerTool('modcrafting_pack_baseline', { ...metaFor('modcrafting_pack_baseline'), description: '[Legacy alias for modpack_workspace baseline]', inputSchema: packBaselineRequestSchema }, async (req) => { try { return result({ ...await packBaseline(discoveryReaderFor(paths.dataRoot), req) }) } catch (cause) { return failure(cause) } })
  registerTool('modcrafting_pack_workspace', { ...metaFor('modcrafting_pack_workspace'), description: '[Legacy alias for modpack_workspace]', inputSchema: packActionRequestSchema }, async (req) => { try { return result({ ...await packWorkspaceAction(discoveryReaderFor(paths.dataRoot), req) }) } catch (cause) { return failure(cause) } })
  registerTool('modcrafting_bridge_scaffold', { ...metaFor('modcrafting_bridge_scaffold'), description: '[Legacy alias for modpack_transform bridge]', inputSchema: bridgeScaffoldRequestSchema }, async (req) => { try { return result({ ...await bridgeScaffold(req) }) } catch (cause) { return failure(cause) } })
  registerTool('modcrafting_transform', { ...metaFor('modcrafting_transform'), description: '[Legacy alias for modpack_transform]', inputSchema: transformActionRequestSchema }, async (req) => { try { return result({ ...await transformAction(req) }) } catch (cause) { return failure(cause) } })
  registerTool('modcrafting_environment_status', { ...metaFor('modcrafting_environment_status'), description: '[Legacy alias for mod_environment status]', inputSchema: z.object({ projectPath: z.string().optional(), sessionId: z.string().uuid().optional() }) }, async ({ projectPath, sessionId }) => {
    try {
      const env = await runtime.environmentStatus(projectPath)
      const browserUrl = buildWorkbenchUrl(browser, runtime, { sessionId, projectPath })
      return result({ ...env, version, projectState: projectPath ? inspectFabricProject(projectPath).valid ? 'existing_project' : 'needs_project' : 'no_project_selected', observer: { bundled: Boolean(observer), version: observer?.version, protocol: observer?.protocol }, builder: runtime.studioInfo(), ...(browserUrl ? { browserUrl, browser: { available: true, opened: browser?.hasActiveClient() ?? false } } : {}) })
    } catch (cause) { return failure(cause) }
  })
  registerTool('modcrafting_targets', { ...metaFor('modcrafting_targets'), description: '[Legacy alias for mod_project targets]', inputSchema: z.object({ action: z.enum(['matrix', 'target']).default('matrix'), loader: z.enum(['fabric', 'neoforge', 'forge']).optional(), minecraft: z.string().min(1).optional() }).strict() }, async ({ action, loader, minecraft }) => {
    try {
      if (action === 'target') {
        if (!loader || !minecraft) throw new CoreError('INVALID_ARGUMENT', 'action=target 需要同时提供 loader 与 minecraft')
        const resolved = resolveTarget(loader, minecraft)
        return result({ ok: true, target: targetSummary(resolved.cell), capabilities: capabilitiesFor(resolved), layout: resolved.layout, api: resolved.api })
      }
      const registry = getRegistry()
      return result({ ok: true, targets: matrix(), milestones: registry.milestones(), summary: summarize(registry.cells()), latestRelease: registry.order[0], generatedAt: registry.catalog.generatedAt })
    } catch (cause) { return failure(cause) }
  })
  registerTool('modcrafting_toolchain', { ...metaFor('modcrafting_toolchain'), description: '[Legacy alias for mod_environment toolchain_*]', inputSchema: z.object({ action: z.enum(['read', 'scan', 'write', 'clear', 'storage', 'storage-write', 'migrate', 'clean']), javaHome: z.string().optional(), cacheRoot: z.string().optional(), confirm: z.boolean().optional(), projectPath: z.string().optional() }) }, async (req) => { try { return result(await runtime.toolchain(req)) } catch (cause) { return failure(cause) } })
  registerTool('modcrafting_prepare_assets', { ...metaFor('modcrafting_prepare_assets'), description: '[Legacy alias for mod_environment prepare_assets]', inputSchema: z.object({ names: z.array(z.enum(['minecraft-data', 'mc-wiki-zh', 'mc-wiki-zh-index', 'agent-knowledge'])).min(1).optional(), projectPath: z.string().optional(), minecraft: z.string().min(1).optional() }) }, async ({ names, projectPath, minecraft }) => { try { return result(await runtime.prepareAssets(names, projectPath, minecraft)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_data_lookup', { ...metaFor('minecraft_data_lookup'), description: '[Legacy alias for mod_api_lookup vanilla_data]', inputSchema: z.object({ kind: z.enum(['block', 'item', 'entity', 'enchantment', 'recipe']), query: z.string().min(1), projectPath: z.string().min(1) }) }, async ({ kind, query, projectPath }) => { try { const p = inspectFabricProject(resolveProjectPath(projectPath)); return result(lookupMinecraftData(projectRuntimePaths(paths, projectPath), kind, query, { minecraft: p.minecraftVersion, allowFallback: false })) } catch (cause) { return failure(cause) } })
  registerTool('fabric_docs_search', { ...metaFor('fabric_docs_search'), description: '[Legacy alias for mod_api_lookup docs]', inputSchema: z.object({ query: z.string().min(1), limit: z.number().int().min(1).max(20).default(8), projectPath: z.string().optional() }) }, async ({ query, limit, projectPath }) => { try { const mapping = projectPath ? inspectFabricProject(resolveProjectPath(projectPath)).mapping : undefined; return result(searchFabricDocs(projectRuntimePaths(paths, projectPath), query, limit, { mapping })) } catch (cause) { return failure(cause) } })
  registerTool('mc_wiki_search', { ...metaFor('mc_wiki_search'), description: '[Legacy alias for mod_api_lookup wiki]', inputSchema: z.object({ query: z.string().min(1), limit: z.number().int().min(1).max(20).default(8), projectPath: z.string().optional() }) }, async ({ query, limit, projectPath }) => { try { return result(searchWiki(projectRuntimePaths(paths, projectPath), query, limit)) } catch (cause) { return failure(cause) } })
  registerTool('fabric_project_inspect', { ...metaFor('fabric_project_inspect'), description: '[Legacy alias for mod_project inspect]', inputSchema: z.object({ projectPath: z.string().min(1) }) }, async ({ projectPath }) => { try { return result({ ok: true, project: inspectFabricProject(resolveProjectPath(projectPath)) }) } catch (cause) { return failure(cause) } })
  registerTool('fabric_project_scaffold', { ...metaFor('fabric_project_scaffold'), description: '[Legacy alias for mod_project scaffold]', inputSchema: z.object({ projectPath: z.string().min(1), modId: z.string().min(2), modName: z.string().min(1), loader: z.enum(['fabric', 'neoforge', 'forge']).optional(), minecraft: z.string().min(1).optional() }) }, async ({ projectPath, modId, modName, loader, minecraft }) => { try { return result({ ok: true, project: await materializeProject({ projectPath, modId, modName, target: resolveTarget(loader ?? 'fabric', minecraft?.trim() || FABRIC_TARGET.minecraft), wrapper }) }) } catch (cause) { return failure(cause) } })
  registerTool('fabric_validate', { ...metaFor('fabric_validate'), description: '[Legacy alias for mod_validate]', inputSchema: z.object({ projectPath: z.string().min(1) }) }, async ({ projectPath }) => { try { return result(validateFabricProject(resolveProjectPath(projectPath))) } catch (cause) { return failure(cause) } })
  registerTool('fabric_build_start', { ...metaFor('fabric_build_start'), description: '[Legacy alias for mod_build start]', inputSchema: z.object({ sessionId: z.string().uuid(), projectPath: z.string().min(1), task: z.string().regex(/^[A-Za-z][A-Za-z0-9:.-]*$/).default('build'), waitMs: z.number().int().min(0).max(120_000).optional() }) }, async ({ sessionId, projectPath, task, waitMs }) => { try { const s = runtime.startBuild(projectPath, task, sessionId); if (!waitMs) return result(s); return result({ ...s, job: compactJob(await runtime.waitForJob(s.jobId, sessionId, waitMs)) }) } catch (cause) { return failure(cause) } })
  registerTool('fabric_job_status', { ...metaFor('fabric_job_status'), description: '[Legacy alias for mod_build status]', inputSchema: z.object({ sessionId: z.string().uuid(), jobId: z.string().min(1), waitMs: z.number().int().min(0).max(120_000).optional() }) }, async ({ sessionId, jobId, waitMs }) => { try { return result(compactJob(waitMs ? await runtime.waitForJob(jobId, sessionId, waitMs) : runtime.jobStatus(jobId, sessionId)) as Record<string, unknown>) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_log_read', { ...metaFor('minecraft_log_read'), description: '[Legacy alias for mod_build log]', inputSchema: z.object({ sessionId: z.string().uuid(), jobId: z.string().min(1), offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(500).optional() }).strict() }, async ({ sessionId, jobId, offset, limit }) => { try { const v = runtime.jobStatus(jobId, sessionId) as Record<string, unknown>; const out = Array.isArray(v.output) ? v.output : []; const start = Math.min(offset ?? 0, out.length), count = limit ?? 200; return result({ ...v, output: out.slice(start, start + count), offset: start, total: out.length, hasMore: start + count < out.length }) } catch (cause) { return failure(cause) } })
  registerTool('fabric_job_stop', { ...metaFor('fabric_job_stop'), description: '[Legacy alias for mod_build stop]', inputSchema: z.object({ sessionId: z.string().uuid(), jobId: z.string().min(1) }) }, async ({ sessionId, jobId }) => { try { return result(runtime.stopJob(jobId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_run_client', { ...metaFor('minecraft_run_client'), description: '[Legacy alias for mc_client run]', inputSchema: z.object({ sessionId: z.string().uuid(), projectPath: z.string().min(1), gameDirectory: z.string().optional(), profile: testProfileSchema.optional() }) }, async ({ sessionId, projectPath, gameDirectory, profile }) => { try { return result(runtime.runClient(projectPath, gameDirectory, sessionId, profile)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_runtime_status', { ...metaFor('minecraft_runtime_status'), description: '[Legacy alias for mc_client status]', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional(), waitMs: z.number().int().min(0).max(120_000).optional(), brief: z.boolean().optional() }) }, async ({ sessionId, instanceId, waitMs, brief }) => { try { const v = waitMs ? await runtime.waitForRuntime(instanceId, sessionId, waitMs) : await runtime.runtimeStatus(instanceId, sessionId); const s = compactStatus(v as unknown as Record<string, unknown>); return result(brief ? briefStatus(s) : s) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_stop_client', { ...metaFor('minecraft_stop_client'), description: '[Legacy alias for mc_client stop]', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional() }) }, async ({ sessionId, instanceId }) => { try { return result(runtime.stopClient(instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_control', { ...metaFor('minecraft_control'), description: '[Legacy alias for mc_control takeover_*]', inputSchema: z.object({ sessionId: z.string().uuid(), action: z.enum(['status', 'take', 'release']), instanceId: z.string().optional() }).strict() }, async ({ sessionId, action, instanceId }) => { try { return result(await runtime.control(action, instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_snapshot', { ...metaFor('minecraft_snapshot'), description: '[Legacy alias for mc_observe snapshot]', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional(), radius: z.number().int().min(1).max(64).optional(), includeRecipes: z.boolean().optional(), includeTraces: z.boolean().optional(), traceLimit: z.number().int().min(0).max(256).optional(), includeBlocks: z.boolean().optional(), entityLimit: z.number().int().min(1).max(64).optional(), recipeLimit: z.number().int().min(0).max(500).optional(), full: z.boolean().optional() }).strict() }, async ({ sessionId, instanceId, ...opts }) => { try { return result(await runtime.snapshot(instanceId, undefined, sessionId, { ...opts, includeRecipes: opts.includeRecipes === true, includeTraces: opts.includeTraces === true, includeBlocks: opts.includeBlocks === true, full: opts.full === true })) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_entity_query', { ...metaFor('minecraft_entity_query'), description: '[Legacy alias for mc_observe entity_query]', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional(), type: z.string().min(1).optional(), name: z.string().min(1).optional(), tag: z.string().min(1).optional(), team: z.string().min(1).optional(), radius: z.number().int().min(1).max(64).optional(), limit: z.number().int().min(1).max(64).optional() }).strict() }, async ({ sessionId, instanceId, ...q }) => { try { return result(await runtime.entityQuery(q, instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_widgets', { ...metaFor('minecraft_widgets'), description: '[Legacy alias for mc_observe widgets]', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional() }).strict() }, async ({ sessionId, instanceId }) => { try { return result(await runtime.widgets(instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_entity_nbt', { ...metaFor('minecraft_entity_nbt'), description: '[Legacy alias for mc_observe entity_nbt]', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional(), selector: z.string().min(1), path: z.string().min(1) }).strict() }, async ({ sessionId, instanceId, selector, path: nbtPath }) => { try { return result(await runtime.entityNbt(selector, nbtPath, instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_screenshot', { ...metaFor('minecraft_screenshot'), description: '[Legacy alias for mc_observe screenshot]', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional(), inline: z.boolean().optional() }).strict() }, async ({ sessionId, instanceId, inline }) => { try { const v = await runtime.screenshot(instanceId, sessionId); if (inline === true) return result(v); const d = { ...(v.data || {}) }; const omitted = typeof d.base64 === 'string'; delete d.base64; return result({ ...v, data: { ...d, inline: false, base64Omitted: omitted } }) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_command', { ...metaFor('minecraft_command'), description: '[Legacy alias for mc_control command]', inputSchema: z.object({ sessionId: z.string().uuid(), command: z.string().min(1), instanceId: z.string().optional() }) }, async ({ sessionId, command, instanceId }) => { try { return result(conditionResult(command, await runtime.command(command, instanceId, sessionId))) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_input', { ...metaFor('minecraft_input'), description: '[Legacy alias for mc_control input]', inputSchema: z.object({ sessionId: z.string().uuid(), action: z.enum(INPUT_ACTIONS), args: z.record(z.string(), z.unknown()).optional(), instanceId: z.string().optional() }).strict() }, async ({ sessionId, action, args, instanceId }) => { try { return result(await runtime.input(action, args, instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_reload_assets', { ...metaFor('minecraft_reload_assets'), description: '[Legacy alias for mc_client reload_assets]', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional() }).strict() }, async ({ sessionId, instanceId }) => { try { return result(await runtime.reloadAssets(instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_test_start', { ...metaFor('minecraft_test_start'), description: '[Legacy alias for mc_test start]', inputSchema: z.object({ sessionId: z.string().uuid(), spec: gameTestSpecSchema, instanceId: z.string().optional(), mode: z.enum(['auto', 'live', 'headless']).default('auto'), projectPath: z.string().min(1).optional(), waitMs: z.number().int().min(0).max(120_000).optional() }) }, async ({ sessionId, spec, instanceId, mode, projectPath, waitMs }) => {
    try {
      const headlessLane = mode === 'headless' || (mode === 'auto' && !runtime.hasLiveInstance(instanceId, sessionId))
      const unsupported = unsupportedGameTestEvidence(spec, { allowServerTags: true })
      if (unsupported.length) return error(`断言不可用：${unsupported.join('；')}`, { code: 'CAPABILITY_UNAVAILABLE', verdict: 'INCONCLUSIVE' })
      if (spec.visualOnly) return error('visualOnly 需人工验收。', { code: 'MANUAL_ACCEPTANCE_REQUIRED', verdict: 'INCONCLUSIVE' })
      if (!headlessLane) await runtime.assertNoManualTakeover(instanceId, sessionId)
      const started = runtime.startTest(spec, instanceId, sessionId, { mode, projectPath })
      const budget = waitMs ?? (started.mode === 'headless' ? 120_000 : 10_000)
      if (!budget) return result(started)
      const job = await runtime.waitForJob(started.jobId, sessionId, budget)
      const settled = 'result' in job && job.result && typeof job.result === 'object' ? job.result as Record<string, unknown> : undefined
      return result({ ...started, job: compactJob(job), ...(settled ? { verdict: settled.verdict, code: settled.code, reportPath: settled.reportPath, mode: settled.mode ?? started.mode, acceptance: settled.acceptance } : {}) })
    } catch (cause) { return error(cause instanceof Error ? cause.message : String(cause), { code: cause instanceof CoreError ? cause.code : 'ENVIRONMENT_UNAVAILABLE', verdict: 'INCONCLUSIVE' }) }
  })
  registerTool('minecraft_test_status', { ...metaFor('minecraft_test_status'), description: '[Legacy alias for mc_test status]', inputSchema: z.object({ sessionId: z.string().uuid(), jobId: z.string().min(1), waitMs: z.number().int().min(0).max(120_000).optional() }) }, async ({ sessionId, jobId, waitMs }) => { try { return result(compactJob(waitMs ? await runtime.waitForJob(jobId, sessionId, waitMs) : runtime.jobStatus(jobId, sessionId)) as Record<string, unknown>) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_test_batch', { ...metaFor('minecraft_test_batch'), description: '[Legacy alias for mc_test batch]', inputSchema: z.object({ sessionId: z.string().uuid(), specs: z.array(gameTestSpecSchema).min(1).max(MAX_BATCH_TESTS), instanceId: z.string().optional(), mode: z.enum(['auto', 'live', 'headless']).default('auto'), projectPath: z.string().min(1).optional(), waitMs: z.number().int().min(0).max(120_000).optional() }) }, async ({ sessionId, specs, instanceId, mode, projectPath, waitMs }) => {
    try {
      const headlessLane = mode === 'headless' || (mode === 'auto' && !runtime.hasLiveInstance(instanceId, sessionId))
      for (const [index, spec] of specs.entries()) {
        const unsupported = unsupportedGameTestEvidence(spec, { allowServerTags: true })
        if (unsupported.length) return error(`第 ${index + 1} 个场景（${spec.id}）断言不可用：${unsupported.join('；')}`, { code: 'CAPABILITY_UNAVAILABLE', verdict: 'INCONCLUSIVE' })
        if (spec.visualOnly) return error(`第 ${index + 1} 个场景（${spec.id}）为 visualOnly，请单独人工验收。`, { code: 'MANUAL_ACCEPTANCE_REQUIRED', verdict: 'INCONCLUSIVE' })
      }
      if (!headlessLane) await runtime.assertNoManualTakeover(instanceId, sessionId)
      const started = runtime.startTestBatch(specs, instanceId, sessionId, { mode, projectPath })
      const budget = waitMs ?? (started.mode === 'headless' ? 120_000 : 60_000)
      if (!budget) return result(started)
      const job = await runtime.waitForJob(String(started.jobId), sessionId, budget)
      const settled = 'result' in job && job.result && typeof job.result === 'object' ? job.result as Record<string, unknown> : undefined
      return result({ ...started, job: compactJob(job), ...(settled ? { verdict: settled.verdict, code: settled.code, passed: settled.passed, failed: settled.failed, inconclusive: settled.inconclusive, skipped: settled.skipped, results: settled.results, reportPath: settled.reportPath, mode: settled.mode ?? started.mode } : {}) })
    } catch (cause) { return error(cause instanceof Error ? cause.message : String(cause), { code: cause instanceof CoreError ? cause.code : 'ENVIRONMENT_UNAVAILABLE', verdict: 'INCONCLUSIVE' }) }
  })
  registerTool('minecraft_build_studio', { ...metaFor('minecraft_build_studio'), description: '[Legacy alias for mc_build_studio]', inputSchema: z.object({ action: z.enum(['status', 'open', 'commit', 'apply', 'undo', 'exit', 'clear']), sessionId: z.string().uuid(), instanceId: z.string().optional(), projectPath: z.string().optional(), buildId: z.string().regex(/^[a-z0-9_]{1,64}$/).optional(), structurePath: z.string().min(1).optional(), size: z.object({ x: z.number().int().min(1).max(192), y: z.number().int().min(1).max(192), z: z.number().int().min(1).max(192) }).optional(), x: z.number().int().optional(), y: z.number().int().optional(), z: z.number().int().optional(), force: z.boolean().default(false), teleport: z.boolean().default(true), reveal: z.boolean().default(false), revealMs: z.number().int().min(50).max(600_000).optional(), blocksPerTick: z.number().int().min(1).max(4096).optional(), token: z.string().min(1).optional() }) }, async (request) => {
    try {
      if (request.projectPath) runtime.updateSession(request.sessionId, { projectPath: resolveProjectPath(request.projectPath) })
      if (request.action === 'status') return result(await runtime.studioStatus(request.instanceId, request.sessionId))
      if (request.action === 'open') {
        if (!request.buildId) throw new CoreError('INVALID_ARGUMENT', 'open 需要 buildId。')
        return result(await runtime.studioOpen(request.size ? { buildId: request.buildId, size: request.size, force: request.force } : { buildId: request.buildId, structurePath: request.structurePath!, force: request.force }, request.instanceId, request.sessionId))
      }
      if (request.action === 'commit') return result(await runtime.studioCommit(request.buildId!, request.instanceId, request.sessionId))
      if (request.action === 'apply') return result(await runtime.studioApply({ buildId: request.buildId!, structurePath: request.structurePath, x: request.x!, y: request.y!, z: request.z!, force: request.force, teleport: request.teleport, ...(request.reveal ? { reveal: { revealMs: request.revealMs, blocksPerTick: request.blocksPerTick } } : {}) }, request.instanceId, request.sessionId))
      if (request.action === 'undo') return result(await runtime.studioUndo(request.token, request.instanceId, request.sessionId))
      if (request.action === 'exit') return result(await runtime.studioExit(request.instanceId, request.sessionId))
      return result(await runtime.studioClear(request.buildId, request.force, request.instanceId, request.sessionId))
    } catch (cause) { return failure(cause) }
  })
}
