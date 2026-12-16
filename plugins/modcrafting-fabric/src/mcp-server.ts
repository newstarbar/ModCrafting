#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import { z } from 'zod'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import {
  FabricRuntime, CoreError, guiWorkspace, guiRequestSchema, createRuntimePaths, ensureRuntimePaths, resolveProjectPath,
  FABRIC_TARGET, inspectFabricProject, lookupMinecraftData, materializeProject, searchFabricDocs, contentWorkspace, contentRequestSchema,
  searchWiki, projectRuntimePaths, validateFabricProject, recipeWorkspace, recipeRequestSchema, gameTestSpecSchema, gameTestTemplate, unsupportedGameTestEvidence,
  MAX_BATCH_TESTS,
  textureWorkspace, textureRequestSchema, guiTextureWorkspace, guiTextureRequestSchema,
  testProfileSchema, type GameFeatureType, type ProjectWrapper, voxelWorkspace, voxelRequestSchema,
  resolveTarget, targetSummary, matrix, getRegistry, summarize, capabilitiesFor,
  panelIdSchema, workspaceKinds, questWorkspace, questRequestSchema,
  discoverPack, packDiscoverRequestSchema, packBaseline, packBaselineRequestSchema,
  packWorkspaceAction, packActionRequestSchema, bridgeScaffold, bridgeScaffoldRequestSchema,
  transformAction, transformActionRequestSchema,
  buildWorkspace, buildRequestSchema, formatBuildFailure
} from '../../../packages/modcrafting-core/src/index.ts'
import { startBrowserView, type BrowserAssets } from './browser-server.ts'
import { openWorkbench, type WorkbenchMode } from './workbench.ts'
import { discoveryReaderFor } from './registry-reader.ts'
import { recordAgentEvent } from './session-events.ts'
import { error, imageResult, metaFor, result } from './output.ts'
import { UI_MIME, uriOf, widgetHtml, type UiPreset } from './mcp-app/ui-resources.ts'
import { runPlan } from './plan.ts'
import type { BundledBuilder, BundledObserver } from '../../../packages/modcrafting-core/src/runtime.ts'

declare const __PLUGIN_VERSION__: string
declare const __WEB_ASSETS__: BrowserAssets
declare const __WIDGET_JS__: string
declare const __PROJECT_WRAPPER__: ProjectWrapper
declare const __OBSERVER__: BundledObserver | undefined
declare const __BUILDER__: BundledBuilder | undefined
const configuredData = process.env.MODCRAFTING_DATA ?? process.env.QODER_PLUGIN_DATA ?? process.env.PLUGIN_DATA ?? process.env.CODEX_PLUGIN_DATA
if (configuredData !== undefined && (!configuredData.trim() || !path.isAbsolute(configuredData))) {
  throw new Error('INVALID_DATA_DIRECTORY: use an absolute writable MODCRAFTING_DATA / PLUGIN_DATA / CODEX_PLUGIN_DATA directory')
}
function defaultDataRoot(): string {
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ModCrafting', 'fabric-plugin')
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'ModCrafting', 'fabric-plugin')
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'modcrafting', 'fabric-plugin')
}
const dataRoot = configuredData ?? defaultDataRoot()
const paths = createRuntimePaths(dataRoot)
try {
  ensureRuntimePaths(paths)
  const probe = path.join(paths.dataRoot, `.write-check-${process.pid}`)
  fs.writeFileSync(probe, '', { flag: 'wx' }); fs.unlinkSync(probe)
} catch { throw new Error('INVALID_DATA_DIRECTORY: plugin data directory is not writable') }
const runtime = new FabricRuntime({ paths, version: __PLUGIN_VERSION__, observer: __OBSERVER__, builder: __BUILDER__, scaffoldIncludesWrapper: true })
const selfTestMode = process.argv.includes('--self-test')
const webOnlyMode = process.argv.includes('--web-only')
const planArgument = process.argv.find((value) => value.startsWith('--plan='))
const browserEnabled = webOnlyMode || (!process.argv.includes('--no-web') && !planArgument && !selfTestMode)
const portArgument = process.argv.find((value) => value.startsWith('--web-port='))
if (portArgument && !browserEnabled) throw Error('Cannot use --web-port when --no-web is active')
const workbenchArgument = process.argv.find((value) => value.startsWith('--workbench='))?.split('=')[1]
if (workbenchArgument && !['system', 'builtin', 'link'].includes(workbenchArgument)) throw Error('Use --workbench=system|builtin|link')
const defaultWorkbenchMode = (workbenchArgument ?? 'system') as 'system' | 'builtin' | 'link'
const preferredPorts = Array.from({ length: 20 }, (_, index) => 19420 + index)
const browser = browserEnabled
  ? await startBrowserView(
      runtime,
      __WEB_ASSETS__,
      portArgument ? Number(portArgument.split('=')[1]) : 0,
      { embed: process.argv.includes('--web-embed'), bootstrapSession: webOnlyMode, preferredPorts: portArgument ? undefined : preferredPorts }
    )
  : undefined
if (browser) process.stderr.write(`ModCrafting browser: ${browser.url}\n`)

const inputActions = ['key_down', 'key_up', 'key_press', 'press_key', 'mouse_click', 'mouse_move', 'scroll', 'click_at', 'click_widget', 'click_slot', 'set_text', 'forward', 'back', 'left', 'right', 'jump', 'sneak', 'sprint', 'use', 'attack', 'inventory', 'drop', 'swap_hands'] as const
function compactJob(job: unknown, tail = 40) {
  if (!job || typeof job !== 'object') return job
  const record = job as Record<string, unknown>
  if (!Array.isArray(record.output)) return job
  const output = record.output as unknown[]
  return { ...record, output: output.slice(-tail), outputLines: output.length, outputTruncated: Math.max(0, output.length - tail) }
}
function compactStatus(value: Record<string, unknown>) {
  const next = { ...value }
  if (next.job) next.job = compactJob(next.job)
  if (next.preparation && typeof next.preparation === 'object') {
    const preparation = { ...(next.preparation as Record<string, unknown>) }
    if (preparation.job) preparation.job = compactJob(preparation.job)
    next.preparation = preparation
  }
  return next
}
/** Small status for wait loops: no widgets, container slots or job output. */
function briefStatus(value: Record<string, unknown>) {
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
function conditionResult(command: string, value: Record<string, unknown>) {
  const data = value.data && typeof value.data === 'object' ? value.data as Record<string, unknown> : {}
  if (/^\s*execute\s+if\s/i.test(command) && value.ok === false && data.accepted === true && data.executed === false && data.error === '测试失败') {
    return { ...value, ok: true, status: 200, data: { ...data, ok: true, condition: false, matched: false, note: '条件不成立；命令语法和执行本身没有失败。' } }
  }
  return value
}
function failure(cause: unknown) {
  const code = cause instanceof CoreError ? cause.code : typeof (cause as { code?: unknown } | null | undefined)?.code === 'string' ? String((cause as { code: string }).code) : 'OPERATION_FAILED'
  return error(String(cause), { code })
}

function buildServer(): McpServer {
  ensureRuntimePaths(paths)
  const server = new McpServer({ name: 'modcrafting-fabric', version: __PLUGIN_VERSION__ })
  const register = server.registerTool.bind(server) as unknown as (name: string, meta: unknown, handler: (request: any, extra: any) => Promise<any>) => unknown
  const resolveSessionForFeedback = (request: unknown, response: { structuredContent?: unknown }): string | undefined => {
    const rec = (request && typeof request === 'object' ? request : {}) as Record<string, unknown>
    if (typeof rec.sessionId === 'string') return rec.sessionId
    const sc = response.structuredContent && typeof response.structuredContent === 'object' ? response.structuredContent as { session?: { sessionId?: unknown }; sessionId?: unknown } : undefined
    if (typeof sc?.session?.sessionId === 'string') return sc.session.sessionId
    if (typeof sc?.sessionId === 'string') return sc.sessionId
    if (typeof rec.projectPath === 'string') return runtime.sessionIdForPath(rec.projectPath)
    return undefined
  }
  const registerTool = (name: string, meta: unknown, handler: (request: any, extra: any) => Promise<any>): void => {
    register(name, meta, async (request, extra) => {
      const response = await handler(request, extra)
      recordAgentEvent(runtime, name, request, response)
      if (!response?.isError && response?.structuredContent && typeof response.structuredContent === 'object') {
        const sid = resolveSessionForFeedback(request, response)
        if (sid) {
          try {
            const pending = runtime.pendingUserActions(sid)
            if (pending.length > 0) {
              response.structuredContent = {
                ...(response.structuredContent as Record<string, unknown>),
                _workbench: { pendingUserActionsCount: pending.length, pendingUserActions: pending }
              }
              const notice = `\n\n[工作台用户待处理反馈 (${pending.length} 条)] ${pending.map((item) => `[${item.panel}/${item.kind}] ${item.summary}${item.detail ? `：${item.detail}` : ''}`).join('；')}（处理后可调用 modcrafting_session action=ack_feedback 确认）`
              if (Array.isArray(response.content) && response.content[0]?.type === 'text') {
                response.content[0] = { type: 'text', text: `${response.content[0].text}${notice}` }
              }
            }
          } catch { /* session ended or unavailable */ }
        }
      }
      return response
    })
  }
  registerTool('modcrafting_session', { ...metaFor('modcrafting_session'), description: 'Create or manage an isolated task session. Create once at the start of a task, then pass its returned sessionId to every build, game, test, status, stop, and workbench call. Resume before continuing an old session; ending it stops only its jobs and preserves reports. A session binds to one workspace (a single mod project, or a modpack with several member projects); activeMemberId selects which member the authoring tools act on, and update with activeMemberId switches projectPath to that member while keeping the pack workspace. read/resume/update return pack members, recent collaboration events, and unread browser pendingUserActions; use action=ack_feedback after addressing user feedback from the browser workbench.', inputSchema: z.object({ action: z.enum(['create', 'read', 'resume', 'update', 'end', 'ack_feedback']), sessionId: z.string().optional(), name: z.string().optional(), projectPath: z.string().optional(), workspacePath: z.string().optional(), workspaceKind: z.enum(workspaceKinds).optional(), activeMemberId: z.string().optional(), phase: z.string().optional(), currentModule: panelIdSchema.optional(), recommendedModules: z.array(panelIdSchema).optional(), feedbackIds: z.array(z.string().uuid()).optional() }) }, async (request) => {
    try {
      if (request.action === 'create') {
        const session = runtime.createSession({ name: request.name, projectPath: request.projectPath, workspacePath: request.workspacePath, workspaceKind: request.workspaceKind, activeMemberId: request.activeMemberId })
        return result({ ok: true, session, members: runtime.workspaceMembers(session.sessionId), events: runtime.events(session.sessionId), pendingUserActions: runtime.pendingUserActions(session.sessionId) })
      }
      if (!request.sessionId) throw new CoreError('SESSION_REQUIRED', '除 create 外都需要 sessionId。')
      if (request.action === 'read') return result({ ok: true, session: runtime.readSession(request.sessionId), members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId), pendingUserActions: runtime.pendingUserActions(request.sessionId) })
      if (request.action === 'resume') return result({ ok: true, session: runtime.resumeSession(request.sessionId), members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId), pendingUserActions: runtime.pendingUserActions(request.sessionId) })
      if (request.action === 'ack_feedback') {
        const acknowledged = runtime.acknowledgeUserFeedback(request.sessionId, request.feedbackIds)
        return result({ ok: true, sessionId: request.sessionId, acknowledged, pendingUserActions: runtime.pendingUserActions(request.sessionId) })
      }
      if (request.action === 'end') {
        const session = runtime.endSession(request.sessionId)
        return result({ ok: true, session, members: runtime.workspaceMembers(request.sessionId), events: runtime.events(request.sessionId) })
      }
      const { action: _action, sessionId, feedbackIds: _feedbackIds, ...changes } = request
      const session = runtime.updateSession(sessionId, changes)
      return result({ ok: true, session, members: runtime.workspaceMembers(sessionId), events: runtime.events(sessionId), pendingUserActions: runtime.pendingUserActions(sessionId) })
    } catch (cause) { return failure(cause) }
  })
  registerTool('modcrafting_test_profile', { ...metaFor('modcrafting_test_profile'), description: 'Read or update the game settings for one task session. Session changes take effect at the next Minecraft launch. Saving as the project default is explicit and writes .modcrafting/test-profile.json.', inputSchema: z.object({ action: z.enum(['read', 'write']), sessionId: z.string().uuid(), projectPath: z.string().optional(), profile: testProfileSchema.optional(), saveAsProjectDefault: z.boolean().default(false) }) }, async (request) => {
    try {
      if (request.action === 'read') return result({ ok: true, sessionId: request.sessionId, profile: runtime.getTestProfile(request.sessionId, request.projectPath) })
      if (!request.profile) throw new CoreError('PROFILE_REQUIRED', '写入配置时需要完整 profile。')
      return result(runtime.setTestProfile(request.sessionId, request.profile, { projectPath: request.projectPath, saveAsProjectDefault: request.saveAsProjectDefault }))
    } catch (cause) { return failure(cause) }
  })
  registerTool('minecraft_test_template', { ...metaFor('minecraft_test_template'), description: 'Return a valid GameTestSpec v2 starting template. Edit this object rather than guessing fields; unsupported assertions remain explicitly reported as inconclusive.', inputSchema: z.object({ featureType: z.enum(['new_item', 'new_block', 'new_recipe', 'entity_behavior', 'player_interaction', 'hud_gui']).default('new_item') }) }, async ({ featureType }) => result({ ok: true, spec: gameTestTemplate(featureType as GameFeatureType), schema: gameTestSpecSchema.toJSONSchema() }))
  registerTool('modcrafting_open_workbench', { ...metaFor('modcrafting_open_workbench'), description: 'Open or focus the visual workbench for this task session. Works for empty directories, new projects, existing mods, and modpack roots (pack.json detected automatically). Reuses an already-open tab for this session via live SSE navigation instead of spawning duplicate tabs (set forceOpen=true to open a new tab). mode=builtin returns a hand-off for embedded host browsers; mode=link returns the URL only.', inputSchema: z.object({ sessionId: z.string().optional(), projectPath: z.string().optional(), view: panelIdSchema.default('overview'), open: z.boolean().default(true), forceOpen: z.boolean().default(false), mode: z.enum(['auto', 'system', 'builtin', 'link']).default('auto') }) }, async (request) => {
    try {
      const resolvedPath = request.projectPath ? path.resolve(request.projectPath) : undefined
      const existingDir = resolvedPath && fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isDirectory() ? resolvedPath : undefined
      const sessionId = request.sessionId || runtime.createSession({ name: '可视化任务', ...(existingDir ? { projectPath: existingDir } : {}) }).sessionId
      if (request.sessionId) runtime.resumeSession(sessionId)
      runtime.updateSession(sessionId, { ...(existingDir ? { projectPath: existingDir } : {}), currentModule: request.view, recommendedModules: [request.view] })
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
  registerTool('fabric_gui_workspace', { ...metaFor('fabric_gui_workspace'), description: 'Get templates and list/read declarative Screen, configuration and HUD layouts; preview generated Fabric client files before save. Save requires expectedRevision and previewRevision. Unknown or externally modified Java stays read-only; display slots do not implement server containers.', inputSchema: guiRequestSchema }, async request => { try { return result(guiWorkspace(paths, request)) } catch (cause) { return failure(cause) } })
  registerTool('fabric_content_workspace', { ...metaFor('fabric_content_workspace'), description: 'List/read supported declarative item, food, block, entity, tool and armor parameters. Entity content may include a base/custom appearance; preview/save accept texturePng base64 and update the managed PNG atomically. Preview changes before save; save requires matching expectedRevision and previewRevision. Handwritten or externally modified generated sources remain read-only. When the project changes Minecraft target, saved objects report requiresMigration instead of silently turning read-only; action=migrate rewrites their resources for the new target.', inputSchema: contentRequestSchema }, async (request) => { try { return result(contentWorkspace(runtime.paths, request)) } catch (cause) { return failure(cause) } })
  registerTool('fabric_voxel_workspace', { ...metaFor('fabric_voxel_workspace'), description: 'AI-authored Minecraft-style voxel block/item models. The host agent writes the compact voxel DSL (palette + RLE layers + box ops); this tool never calls an AI service. Workflow: call template for a valid starting object and JSON schema, edit the DSL, call validate to get structured errors, ASCII previews and stats, then preview and save through the content workspace (expectedRevision + previewRevision required; conflicts stay read-only). Compile output is Fabric 1.21.4 model JSON plus a 16px PNG atlas; remind the user to rebuild and check in game. The browser model module is the visual editor for the same DSL.', inputSchema: voxelRequestSchema }, async (request) => { try { return result(voxelWorkspace(runtime.paths, request)) } catch (cause) { return failure(cause) } })
  registerTool('fabric_texture_workspace', { ...metaFor('fabric_texture_workspace'), description: 'AI item-texture workspace. Run the whole loop yourself in one turn without asking the user to do manual steps: call prompt to get a generation brief, generate a square PNG with your own image tool, then import (sourcePath/sourceBase64/sourceToken), save, and bind when a content object exists or is being created. The tool removes the background, applies Minecraft-aware pixelization/palette/outline/dither rules, returns quality warnings, and stores candidates. preview is read-only; save needs expectedRevision and previewRevision. Only PNG is accepted; remind the user to rebuild and restart Minecraft for visual validation. The browser workbench textures module is an optional pixel-level polish surface for unsatisfied users, not a required manual step.', inputSchema: textureRequestSchema }, async (request) => { try { const value = textureWorkspace(runtime.paths, request); return imageResult(value, value.image) } catch (cause) { return failure(cause) } })
  registerTool('fabric_gui_texture_workspace', { ...metaFor('fabric_gui_texture_workspace'), description: 'Create, read, list and save managed GUI textures for HUD overlays, health-bar art, buff icons and other pixel assets. Textures live under assets/<modid>/textures/gui and are 16–512 px PNG; save is revision-checked and atomic. Use the returned id in a GUI image element. The browser workbench paint module is the visual editor for the same textures.', inputSchema: guiTextureRequestSchema }, async (request) => { try { return result(guiTextureWorkspace(request)) } catch (cause) { return failure(cause) } })
  registerTool('fabric_build_workspace', { ...metaFor('fabric_build_workspace'),
    description: 'Author a Minecraft structure offline, before the game runs, instead of laying blocks with setblock/fill. Two ways in: generate expands a parametric generator (cottage with a furnished interior, manor compound, terrain plot, tower, cone, wall, arch, roof) into a complete, lint-clean BuildSpec you then adjust — always start here rather than inventing a building from nothing; template returns the hand-written example, JSON schema, limits, the generator list and a design guide (silhouette, shading, colour ratio, depth, plinth, storey height, roof pitch, window alignment). Edit the spec, then validate: schema errors, block-state errors against minecraft-data, and design warnings (NO_ROOF, FLAT_WALL, NO_PLINTH, ROOF_SHALLOW, LOW_STOREY, WINDOW_MISALIGNED, PALETTE_NOISE, FLOATING, GRAVITY_UNSUPPORTED, UNSUPPORTED) each with a concrete fix. preview renders a PNG (iso/top/front/side/sheet) you can look at before starting the game; save writes .modcrafting/builds/<buildId>/spec.json plus a vanilla structure.nbt and returns structurePath. Then call minecraft_build_studio action=open with that structurePath. Roofs generate correct stair facing; doors and beds get their second half automatically. Deterministic: the same spec always compiles to byte-identical NBT, so revisions are meaningful. preview_structure renders any existing structure file (for example one committed in game).',
    inputSchema: buildRequestSchema
  }, async (request) => {
    try {
      const value = buildWorkspace(runtime.paths, request)
      if (value.ok === false && Array.isArray(value.errors)) {
        return error(`建筑 spec 有问题：${formatBuildFailure(value.errors as Array<{ path: string; message: string }>)}`, { ...value, code: value.code })
      }
      return 'image' in value && typeof value.image === 'string' ? imageResult(value, value.image) : result(value)
    } catch (cause) { return failure(cause) }
  })
  registerTool('fabric_recipe_workspace', { ...metaFor('fabric_recipe_workspace'), description: 'List/read project recipes, search the vanilla/project item catalog, or save a validated recipe using expectedRevision from the last read (null only for new files). The recipe directory and field dialect follow the project\'s Minecraft version, and a file left in the other directory is reported instead of hidden. Shared with the visual recipe editor; refuses external-edit conflicts and unsupported formats. action=migrate rewrites one recipe for the current target and needs confirm=true.', inputSchema: recipeRequestSchema }, async (request) => { try { return result(recipeWorkspace(paths, request)) } catch (cause) { return failure(cause) } })
  registerTool('modcrafting_quest_workspace', { ...metaFor('modcrafting_quest_workspace'), description: 'Read and edit an FTB Quests book under config/ftbquests/quests. Workflow: list to see chapters plus the current revision, read to get the graph the workbench renders, then preview with operations and save using the returned previewRevision together with the expectedRevision. Text lives in lang/<locale>.snbt while positions and dependencies live in chapters/*.snbt, so one edit can span two files; save commits all touched files or none. Fields this tool does not model are preserved verbatim. If the pack has no book yet, install FTB Quests and open it once in game, then retry.', inputSchema: questRequestSchema }, async (request) => {
    try { return result(questWorkspace(request.workspacePath, request)) } catch (cause) { return failure(cause) }
  })
  registerTool('modcrafting_pack_discover', { ...metaFor('modcrafting_pack_discover'), description: 'Search Modrinth and CurseForge for mods that match a pack idea. Write intent.features/mustHave/niceToHave as English capability names (e.g. "extraction shooter", "persistent stash"); Chinese text matches almost nothing because registry descriptions are English. Put known project slugs in intent.keywords. targetId is a TOP-LEVEL field such as fabric@1.21.4, not inside intent. Returns ranked candidates with evidence, coverage and a gap report; nearMiss entries are the concrete inputs for bridge or transform work. An empty result is usually a query-language problem: retry with 2-3 English phrasing variants before concluding that no existing mod fits. CurseForge needs MODCRAFTING_CURSEFORGE_API_KEY; without it the call still returns Modrinth results (and replays cached CurseForge results) plus a warning. Set MODCRAFTING_MODRINTH_API or MODCRAFTING_CURSEFORGE_API to use a mirror. Results are cached, and offline mode replays the cache instead of failing.', inputSchema: packDiscoverRequestSchema }, async (request) => {
    try {
      const reader = discoveryReaderFor(paths.dataRoot)
      return result({ ...await discoverPack(reader, request) })
    } catch (cause) { return failure(cause) }
  })
  registerTool('modcrafting_pack_baseline', { ...metaFor('modcrafting_pack_baseline'), description: 'Read, replace or resolve the shared quality-of-life baseline for a modpack. read returns the workspace override or the shipped groups; write validates and replaces .modcrafting/baseline.json; resolve checks every selected entry against the target loader and Minecraft version, applies mutex/requires rules, substitutes a loader-specific alternative when one exists, and returns picks, required gaps, warnings and ready pack entries. resolve performs registry reads and is cached.', inputSchema: packBaselineRequestSchema }, async (request) => {
    try {
      const reader = discoveryReaderFor(paths.dataRoot)
      return result({ ...await packBaseline(reader, request) })
    } catch (cause) { return failure(cause) }
  })
  registerTool('modcrafting_pack_workspace', { ...metaFor('modcrafting_pack_workspace'), description: 'Create, read, edit, solve and export a modpack. Workflow: create writes pack.json once (load on an existing pack); add_entries or add_candidate adds resolved entries; solve closes required dependencies against Modrinth/CurseForge and writes pack.lock.json when the result is satisfied or has only a gap; export writes a .mrpack or a Prism/MultiMC instance under the pack directory. Every edit requires expectedRevision from the last read; a stale revision is refused instead of overwriting external edits. Export refuses a missing or stale lock, and never copies bytes whose license forbids redistribution. add_candidate and solve perform registry reads and are cached.', inputSchema: packActionRequestSchema }, async (request) => {
    try {
      const reader = discoveryReaderFor(paths.dataRoot)
      return result({ ...await packWorkspaceAction(reader, request) })
    } catch (cause) { return failure(cause) }
  })
  registerTool('modcrafting_bridge_scaffold', { ...metaFor('modcrafting_bridge_scaffold'), description: 'Generate a compilable Fabric bridge project between two mods that do not know about each other. The project contains an entrypoint, a BridgeAdapter seam with registry (onRegister) and event (onServerStarting) hooks, a mixin config and class, Gradle build files, and a /<modId>-status command. It starts even when one peer is missing and only activates when both are loaded. The target is read from the pack manifest, so the project must be a Fabric pack. Output must be a new or empty directory; the tool refuses mods/ and existing code, and never reads or rewrites the peers\' jars. Next step is filling the adapter TODOs, then building it like any other project.', inputSchema: bridgeScaffoldRequestSchema }, async (request) => {
    try { return result({ ...await bridgeScaffold(request) }) } catch (cause) { return failure(cause) }
  })
  registerTool('modcrafting_transform', { ...metaFor('modcrafting_transform'), description: 'Apply, roll back or audit a licence-gated transform for one pack entry. L1 builds a separate resource/data overlay zip; L2 scaffolds a Fabric companion mixin project that targets the source class by string and never puts its jar on the compile classpath. L3 writes a bytecode patch plan and L4 writes a class/resource inventory: this release ships no bytecode engine and no decompiler, so neither modifies the source jar, and both report that plainly. L3/L4 require a modification-permitting licence plus consent=true for this call. A non-redistributable source still transforms locally, but the artifact is marked exportable=false and must not be shipped. The source jar is verified against the manifest hashes and never rewritten; outputs live under transforms/<transformId>/, every apply/refusal/rollback is appended to .modcrafting/transform-audit.jsonl, and rollback removes only artifacts this tool created (a companion project only with deleteProject=true).', inputSchema: transformActionRequestSchema }, async (request) => {
    try { return result({ ...await transformAction(request) }) } catch (cause) { return failure(cause) }
  })
  registerTool('modcrafting_environment_status', { ...metaFor('modcrafting_environment_status'), description: 'Check project, Java, build-cache paths, disk space and resource compatibility without downloads. The JDK requirement follows the project target (17, 21 or 25, or newer). storage reports the cache root, why it was chosen and how much space each fixed drive has. Reports the selected JDK source and candidates; use modcrafting_toolchain to switch Java or move the cache without restarting the host. An empty folder is a new-project state, not a broken installation. Returns a ready-to-open browserUrl when the local workbench is running; use modcrafting_open_workbench to launch or navigate it.', inputSchema: z.object({ projectPath: z.string().optional(), sessionId: z.string().uuid().optional() }) }, async ({ projectPath: value, sessionId: requestedSession }) => {
    try {
      const env = await runtime.environmentStatus(value)
      let browserUrl: string | undefined
      if (browser) {
        const sid = requestedSession || runtime.sessionIdForPath(value) || runtime.state().sessions?.find((row) => row.status !== 'ended')?.sessionId || runtime.createSession({ name: '可视化任务' }).sessionId
        const url = new URL(browser.url)
        const fragment = new URLSearchParams(url.hash.slice(1))
        fragment.set('sessionId', sid)
        fragment.set('backendId', runtime.backendId)
        if (value) fragment.set('project', path.resolve(value))
        url.hash = fragment.toString()
        browserUrl = url.href
      }
      return result({ ...env, version: __PLUGIN_VERSION__, projectState: value ? inspectFabricProject(value).valid ? 'existing_project' : 'needs_project' : 'no_project_selected', observer: { bundled: Boolean(__OBSERVER__), version: __OBSERVER__?.version, protocol: __OBSERVER__?.protocol }, builder: runtime.studioInfo(), ...(browserUrl ? { browserUrl, browser: { available: true, opened: browser?.hasActiveClient() ?? false } } : {}) })
    } catch (cause) { return failure(cause) }
  })
  registerTool('modcrafting_targets', { ...metaFor('modcrafting_targets'), description: 'List which Minecraft versions and mod loaders this build can target, and how far each one has actually been verified. Check this before promising multi-version support: "declared" means the version exists upstream but the build toolchain is unproven, "build-only" means it compiles but has no game-test runtime yet, "supported" means both work. buildEvidence/buildState are the local proof: only "probed" means a real Gradle build succeeded, so a beta cell can be build-only upstream while buildState is still blocked. action=target resolves one loader+version pair into the exact mappings, Java level and resource folders that will be generated, which is what you need before writing version-specific code. Never guess a supported version list from memory.', inputSchema: z.object({ action: z.enum(['matrix', 'target']).default('matrix'), loader: z.enum(['fabric', 'neoforge', 'forge']).optional(), minecraft: z.string().min(1).optional() }).strict() }, async ({ action, loader, minecraft }) => {
    try {
      if (action === 'target') {
        if (!loader || !minecraft) throw new CoreError('INVALID_ARGUMENT', 'action=target 需要同时提供 loader 与 minecraft')
        const resolved = resolveTarget(loader, minecraft)
        return result({
          ok: true,
          target: targetSummary(resolved.cell),
          capabilities: capabilitiesFor(resolved),
          layout: { recipeDir: resolved.layout.recipeDir, lootTableDir: resolved.layout.lootTableDir, tagsDir: resolved.layout.tagsDir, itemModelDefinition: resolved.layout.itemModelDefinition, blockstate: resolved.layout.blockstate, recipeIngredient: resolved.layout.recipeIngredient, recipeResult: resolved.layout.recipeResult },
          api: { languageLevel: resolved.api.languageLevel, mapping: resolved.api.mapping, identifier: resolved.api.identifier, food: resolved.api.food, registration: resolved.api.registration, packages: resolved.api.packages }
        })
      }
      const registry = getRegistry()
      return result({ ok: true, targets: matrix(), milestones: registry.milestones(), summary: summarize(registry.cells()), latestRelease: registry.order[0], generatedAt: registry.catalog.generatedAt, sync: registry.catalog.sync, tools: registry.catalog.tools })
    } catch (cause) { return failure(cause) }
  })
  registerTool('modcrafting_toolchain', { ...metaFor('modcrafting_toolchain'), description: 'Manage the JDK and the build-cache location used by Gradle. `write` validates that javaHome contains java and javac (17 or newer; the target decides the required level) and stores toolchain.json, so a stale host JAVA_HOME can be fixed without restarting Qoder. `clear` removes the stored JDK. Cache actions: `storage` reports the active cache root, its size and any old cache; `storage-write` sets an absolute cacheRoot (for example E:\\ModCrafting\\cache) immediately; `migrate` copies the current Gradle home to cacheRoot and switches to it while keeping the old directory; `clean` deletes only a plugin-marked inactive cache or the old data/cache. migrate and clean require confirm=true. Stop builds and Minecraft first. New installs already choose a non-system fixed drive automatically when the data directory is on a full system drive.', inputSchema: z.object({ action: z.enum(['read', 'scan', 'write', 'clear', 'storage', 'storage-write', 'migrate', 'clean']), javaHome: z.string().optional(), cacheRoot: z.string().optional(), confirm: z.boolean().optional(), projectPath: z.string().optional() }) }, async (request) => { try { return result(await runtime.toolchain(request)) } catch (cause) { return failure(cause) } })
  registerTool('modcrafting_prepare_assets', { ...metaFor('modcrafting_prepare_assets'), description: 'Prepare missing knowledge resources. Knowledge data is published per Minecraft version: pass projectPath so the project version is used, or minecraft to request one explicitly. When that version was never published the call says so and lists the versions that exist instead of substituting another version. Pass projectPath to store assets inside that workspace under .modcrafting/knowledge (recommended; travels with the project). Omit to use the backend data directory. Choose only the names needed; healthy resources are reused.', inputSchema: z.object({ names: z.array(z.enum(['minecraft-data', 'mc-wiki-zh', 'mc-wiki-zh-index', 'agent-knowledge'])).min(1).optional(), projectPath: z.string().optional(), minecraft: z.string().min(1).optional() }) }, async ({ names, projectPath, minecraft }) => { try { return result(await runtime.prepareAssets(names, projectPath, minecraft)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_data_lookup', { ...metaFor('minecraft_data_lookup'), description: 'Look up standard Minecraft block, item, entity, enchantment, or recipe data before writing registration code. Knowledge data is published per Minecraft version, so projectPath is required: it selects the project\'s version and never silently answers from another version. If that version has no data yet the call reports KNOWLEDGE_VERSION_UNAVAILABLE with the versions that are available.', inputSchema: z.object({ kind: z.enum(['block', 'item', 'entity', 'enchantment', 'recipe']), query: z.string().min(1), projectPath: z.string().min(1) }) }, async ({ kind, query, projectPath }) => {
    try {
      const project = inspectFabricProject(resolveProjectPath(projectPath))
      return result(lookupMinecraftData(projectRuntimePaths(paths, projectPath), kind, query, { minecraft: project.minecraftVersion, allowFallback: false }))
    } catch (cause) { return failure(cause) }
  })
  registerTool('fabric_docs_search', { ...metaFor('fabric_docs_search'), description: 'Search downloaded Fabric documentation by keyword. Pass the projectPath used for preparation to search the project copy; otherwise the backend data directory is searched. When the docs are not downloaded it returns ASSET_NOT_READY and the exact modcrafting_prepare_assets call instead of an empty success; prepare the asset rather than guessing API signatures.', inputSchema: z.object({ query: z.string().min(1), limit: z.number().int().min(1).max(20).default(8), projectPath: z.string().optional() }) }, async ({ query, limit, projectPath }) => { try { return result(searchFabricDocs(projectRuntimePaths(paths, projectPath), query, limit)) } catch (cause) { return failure(cause) } })
  registerTool('mc_wiki_search', { ...metaFor('mc_wiki_search'), description: 'Search the downloaded Chinese Minecraft knowledge index. Pass the projectPath used for preparation to search the project copy; otherwise the backend data directory is searched.', inputSchema: z.object({ query: z.string().min(1), limit: z.number().int().min(1).max(20).default(8), projectPath: z.string().optional() }) }, async ({ query, limit, projectPath }) => { try { return result(searchWiki(projectRuntimePaths(paths, projectPath), query, limit)) } catch (cause) { return failure(cause) } })
  registerTool('fabric_project_inspect', { ...metaFor('fabric_project_inspect'), description: 'Inspect a Fabric, NeoForge or Forge project without modifying it. The loader is read from the platform metadata (fabric.mod.json, neoforge.mods.toml or mods.toml) and reported with the declared Minecraft version.', inputSchema: z.object({ projectPath: z.string().min(1) }) }, async ({ projectPath: value }) => { try { return result({ ok: true, project: inspectFabricProject(resolveProjectPath(value)) }) } catch (cause) { return failure(cause) } })
  registerTool('fabric_project_scaffold', { ...metaFor('fabric_project_scaffold'), description: 'Create a project for any supported target: pass loader (fabric default, neoforge, forge) and minecraft (e.g. 1.20.1, 1.21.4); both default to the pinned Fabric target. Pass sessionId so the open visual workbench immediately binds and unlocks all project panels via live SSE.', inputSchema: z.object({ projectPath: z.string().min(1), modId: z.string().min(2), modName: z.string().min(1), loader: z.enum(['fabric', 'neoforge', 'forge']).optional(), minecraft: z.string().min(1).optional(), sessionId: z.string().uuid().optional() }) }, async ({ projectPath: value, modId, modName, loader, minecraft, sessionId }) => {
    try {
      const project = await materializeProject({ projectPath: value, modId, modName, target: resolveTarget(loader ?? 'fabric', minecraft?.trim() || FABRIC_TARGET.minecraft), wrapper: __PROJECT_WRAPPER__ })
      const bindSessionId = sessionId || runtime.state().sessions?.find((row) => row.status !== 'ended' && !row.projectPath)?.sessionId
      if (bindSessionId) {
        try {
          runtime.resumeSession(bindSessionId)
          runtime.updateSession(bindSessionId, { projectPath: project.path, phase: '工程已创建' })
        } catch { /* another session may own this path; non-fatal */ }
      }
      return result({ ok: true, project })
    } catch (cause) { return failure(cause) }
  })
  registerTool('fabric_validate', { ...metaFor('fabric_validate'), description: 'Validate the declared platform metadata (fabric.mod.json, neoforge.mods.toml or mods.toml), the Gradle Wrapper, the project Minecraft version and its resources. Checks item model definitions in assets/<modid>/items (missing definitions render purple-black), model parents, textures, blockstates, lang JSON, recipe directory and Fabric mixin configs. Returns diagnostics with file paths and error/warning levels.', inputSchema: z.object({ projectPath: z.string().min(1) }) }, async ({ projectPath: value }) => { try { return result(validateFabricProject(resolveProjectPath(value))) } catch (cause) { return failure(cause) } })
  registerTool('fabric_build_start', { ...metaFor('fabric_build_start'), description: 'Start one project build asynchronously. Builds for the same project run in order. The JDK level the project target requires (17, 21 or 25, or newer) and gradlew.bat are checked before a job is created, so an unusable toolchain returns ENVIRONMENT_UNAVAILABLE immediately instead of a job that fails later. For the in-game iteration loop prefer task="classes" (compiles sources and resources that runClient uses); task="build" also remaps the release jar and is required before release or export. Pass waitMs (for example 20000) to wait server-side for the job to settle instead of polling in separate turns; a local BUILD SUCCESS on a declared target is not publishing evidence. Required: task sessionId.', inputSchema: z.object({ sessionId: z.string().uuid(), projectPath: z.string().min(1), task: z.string().regex(/^[A-Za-z][A-Za-z0-9:.-]*$/).default('build'), waitMs: z.number().int().min(0).max(120_000).optional() }) }, async ({ sessionId, projectPath: value, task, waitMs }) => { try { const started = runtime.startBuild(value, task, sessionId); if (!waitMs) return result(started); const job = await runtime.waitForJob(started.jobId, sessionId, waitMs); return result({ ...started, job: compactJob(job) }) } catch (cause) { return failure(cause) } })
  registerTool('fabric_job_status', { ...metaFor('fabric_job_status'), description: 'Read a job owned by this task session, or wait for it. Pass waitMs (for example 20000) to block server-side until the job settles or the deadline passes; this avoids a model turn per poll. Output is tailed; use minecraft_log_read for the full log.', inputSchema: z.object({ sessionId: z.string().uuid(), jobId: z.string().min(1), waitMs: z.number().int().min(0).max(120_000).optional() }) }, async ({ sessionId, jobId, waitMs }) => { try { return result(compactJob(waitMs ? await runtime.waitForJob(jobId, sessionId, waitMs) : runtime.jobStatus(jobId, sessionId)) as Record<string, unknown>) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_log_read', { ...metaFor('minecraft_log_read'), description: 'Read a page of a job-owned log without returning the whole crash report or Gradle output.', inputSchema: z.object({ sessionId: z.string().uuid(), jobId: z.string().min(1), offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(500).optional() }).strict() }, async ({ sessionId, jobId, offset, limit }) => {
    try {
      const value = runtime.jobStatus(jobId, sessionId) as Record<string, unknown>
      const output = Array.isArray(value.output) ? value.output as unknown[] : []
      const start = Math.min(offset ?? 0, output.length), count = limit ?? 200
      return result({ ...value, output: output.slice(start, start + count), offset: start, total: output.length, hasMore: start + count < output.length })
    } catch (cause) { return failure(cause) }
  })
  registerTool('fabric_job_stop', { ...metaFor('fabric_job_stop'), description: 'Stop only a long-running job owned by this task session.', inputSchema: z.object({ sessionId: z.string().uuid(), jobId: z.string().min(1) }) }, async ({ sessionId, jobId }) => { try { return result(runtime.stopJob(jobId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_run_client', { ...metaFor('minecraft_run_client'), description: 'Start Minecraft in this task session and return a preparation job. Wait for canRunTests=true before testing. The project target must have an Observer runtime (currently fabric@1.21.4); the target JDK, gradlew.bat and the bundled Observer are checked before launch, and an unsupported target or missing toolchain returns TARGET_RUNTIME_UNAVAILABLE, CAPABILITY_UNAVAILABLE or ENVIRONMENT_UNAVAILABLE immediately. The profile is snapshotted at launch.', inputSchema: z.object({ sessionId: z.string().uuid(), projectPath: z.string().min(1), gameDirectory: z.string().optional(), profile: testProfileSchema.optional() }) }, async ({ sessionId, projectPath: value, gameDirectory, profile }) => { try { return result(runtime.runClient(value, gameDirectory, sessionId, profile)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_runtime_status', { ...metaFor('minecraft_runtime_status'), description: 'Read this session’s Minecraft preparation stage, blockers, bridge readiness, and canRunTests flag. Pass waitMs (for example 20000) to block until canRunTests, preparation fails, or the game exits; use brief=true while waiting to return only phase, readiness, screen name and message. Job output is tailed; use minecraft_log_read for the full log.', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional(), waitMs: z.number().int().min(0).max(120_000).optional(), brief: z.boolean().optional() }) }, async ({ sessionId, instanceId, waitMs, brief }) => { try { const value = waitMs ? await runtime.waitForRuntime(instanceId, sessionId, waitMs) : await runtime.runtimeStatus(instanceId, sessionId); const shaped = compactStatus(value as unknown as Record<string, unknown>); return result(brief ? briefStatus(shaped) : shaped) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_stop_client', { ...metaFor('minecraft_stop_client'), description: 'Stop the selected client only if it belongs to this task session.', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional() }) }, async ({ sessionId, instanceId }) => { try { return result(runtime.stopClient(instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_control', { ...metaFor('minecraft_control'), description: 'Read or change who controls game input. status reports ai/manual/off with the last AI action and any paused test; take hands control to the user (AI input and commands are refused, and a running test pauses before its next action or snapshot); release returns control to the AI. Works whenever this session’s bridge is running, even if world preparation failed. The user can also press F9 in-game.', inputSchema: z.object({ sessionId: z.string().uuid(), action: z.enum(['status', 'take', 'release']), instanceId: z.string().optional() }).strict() }, async ({ sessionId, action: value, instanceId }) => { try { return result(await runtime.control(value, instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_snapshot', { ...metaFor('minecraft_snapshot'), description: 'Collect a compact Observer V2 snapshot from this session’s ready Minecraft client. By default it returns nearby entities, player/container state and no recipe list or traces. Set full=true only when the full diagnostic dump is needed; prefer minecraft_entity_query or minecraft_widgets for focused reads.', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional(), radius: z.number().int().min(1).max(64).optional(), includeRecipes: z.boolean().optional(), includeTraces: z.boolean().optional(), traceLimit: z.number().int().min(0).max(256).optional(), includeBlocks: z.boolean().optional(), entityLimit: z.number().int().min(1).max(64).optional(), recipeLimit: z.number().int().min(0).max(500).optional(), full: z.boolean().optional() }).strict() }, async ({ sessionId, instanceId, radius, includeRecipes, includeTraces, traceLimit, includeBlocks, entityLimit, recipeLimit, full }) => {
    try { return result(await runtime.snapshot(instanceId, undefined, sessionId, { radius, includeRecipes: includeRecipes === true, includeTraces: includeTraces === true, traceLimit, includeBlocks: includeBlocks === true, entityLimit, recipeLimit, full: full === true })) }
    catch (cause) { return failure(cause) }
  })
  registerTool('minecraft_entity_query', { ...metaFor('minecraft_entity_query'), description: 'Query nearby entities by type, name, command tag or scoreboard team. Returns health, maxHealth, attackDamage, position and identity without the full snapshot. At least one filter is recommended; radius is capped at 64.', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional(), type: z.string().min(1).optional(), name: z.string().min(1).optional(), tag: z.string().min(1).optional(), team: z.string().min(1).optional(), radius: z.number().int().min(1).max(64).optional(), limit: z.number().int().min(1).max(64).optional() }).strict() }, async ({ sessionId, instanceId, type, name, tag, team, radius, limit }) => { try { return result(await runtime.entityQuery({ type, name, tag, team, radius, limit }, instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_widgets', { ...metaFor('minecraft_widgets'), description: 'Read the current GUI screen: class/title, clickable widgets and container slots. Use this instead of full snapshots when clicking buttons or inspecting an open container.', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional() }).strict() }, async ({ sessionId, instanceId }) => { try { return result(await runtime.widgets(instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_entity_nbt', { ...metaFor('minecraft_entity_nbt'), description: 'Read one NBT path from one entity selected by a Minecraft selector, e.g. selector="@e[tag=test,limit=1]", path="fabric:attachments". Read-only and restricted to one selector/path; use minecraft_command for other commands.', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional(), selector: z.string().min(1), path: z.string().min(1) }).strict() }, async ({ sessionId, instanceId, selector, path }) => { try { return result(await runtime.entityNbt(selector, path, instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_screenshot', { ...metaFor('minecraft_screenshot'), description: 'Capture a screenshot from this session’s ready Minecraft client. By default the result contains the PNG path, dimensions and timestamp only; set inline=true only when a base64 image is required. The result is evidence for manual review, not an automatic PASS.', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional(), inline: z.boolean().optional() }).strict() }, async ({ sessionId, instanceId, inline }) => {
    try {
      const value = await runtime.screenshot(instanceId, sessionId)
      if (inline === true) return result(value)
      const data = { ...(value.data || {}) }
      const omitted = typeof data.base64 === 'string'
      delete data.base64
      return result({ ...value, data: { ...data, inline: false, base64Omitted: omitted } })
    } catch (cause) { return failure(cause) }
  })
  registerTool('minecraft_command', { ...metaFor('minecraft_command'), description: 'Run a Minecraft command through the Observer in this task session. A false execute-if condition is returned as ok:true with condition:false, not as a command error. AI writes are refused with MANUAL_TAKEOVER_ACTIVE while the user holds manual control.', inputSchema: z.object({ sessionId: z.string().uuid(), command: z.string().min(1), instanceId: z.string().optional() }) }, async ({ sessionId, command, instanceId }) => { try { return result(conditionResult(command, await runtime.command(command, instanceId, sessionId))) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_input', { ...metaFor('minecraft_input'), description: 'Send controlled client input. Actions: key_down/key_up/key_press (args: key), press_key (alias for key_press), mouse_click (x,y,button), mouse_move (x,y), scroll (delta), click_at (scaled GUI x,y), click_widget (index or label), click_slot (slot, button?, shift?), set_text (text), and movement presets. Read minecraft_widgets first for GUI coordinates. Input is refused with MANUAL_TAKEOVER_ACTIVE while the user holds manual control.', inputSchema: z.object({ sessionId: z.string().uuid(), action: z.enum(inputActions), args: z.record(z.string(), z.unknown()).optional(), instanceId: z.string().optional() }).strict() }, async ({ sessionId, action, args, instanceId }) => { try { return result(await runtime.input(action, args, instanceId, sessionId)) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_reload_assets', { ...metaFor('minecraft_reload_assets'), description: 'Reload textures, models, language files, recipes and loot tables in the running session test world without restarting Minecraft. Use after changing resources, recipes or data packs; Java code changes still need a restart. Refused while a deterministic test is running, while the user holds manual control, or outside the session-owned test world. Returns elapsedMs and recipeCount so a reload can be verified.', inputSchema: z.object({ sessionId: z.string().uuid(), instanceId: z.string().optional() }).strict() }, async ({ sessionId, instanceId }) => { try { return result(await runtime.reloadAssets(instanceId, sessionId)) } catch (cause) { if (cause instanceof CoreError) return error(String(cause), { code: cause.code, remediation: cause.code === 'MANUAL_TAKEOVER_ACTIVE' ? 'Call minecraft_control action=release, or press F9 in the game to return control to the AI.' : cause.code === 'TEST_IN_PROGRESS' ? 'Wait for the running test to settle, then reload.' : cause.code === 'GAME_NOT_READY' ? 'Wait for canRunTests=true before reloading assets.' : undefined }); return failure(cause) } })
  registerTool('minecraft_test_start', { ...metaFor('minecraft_test_start'), description: 'Run a typed V2 deterministic game test. mode="auto" (default) uses the session’s live client when one exists; otherwise it runs the headless Fabric GameTest lane when the spec is server-verifiable (command/wait actions and player/serverPlayer/inventory/entities snapshot sources (blocks snapshots cover block_equals coordinates)), which needs no window and is much faster for recipe, loot, block and inventory logic. mode="live" requires a ready client; mode="headless" always uses Gradle runGameTest. HUD text, command results and trace sources are unavailable in both lanes; input actions, client screens/widgets and visualOnly specs need the live lane. Java changes always need a restart, while resource/recipe changes can use minecraft_reload_assets. Default wait is 10s for live and 120s for headless (the first headless run also compiles/remaps); pass waitMs=0 to return immediately.', inputSchema: z.object({ sessionId: z.string().uuid(), spec: gameTestSpecSchema, instanceId: z.string().optional(), mode: z.enum(['auto', 'live', 'headless']).default('auto'), projectPath: z.string().min(1).optional(), waitMs: z.number().int().min(0).max(120_000).optional() }) }, async ({ sessionId, spec, instanceId, mode, projectPath, waitMs }) => {
    // The live lane cannot prove server command tags; the headless GameTest lane
    // can. HUD, command-result and trace evidence remain unavailable everywhere.
    const headlessLane = mode === 'headless' || (mode === 'auto' && !runtime.hasLiveInstance(instanceId, sessionId))
    const unsupported = unsupportedGameTestEvidence(spec, { allowServerTags: headlessLane })
    if (unsupported.length) return error(`这个测试包含插件无法自动证明的断言，未启动游戏任务：${unsupported.join('；')}。请改用受支持的断言，或用 minecraft_screenshot 截图后人工验收。`, { code: 'CAPABILITY_UNAVAILABLE', verdict: 'INCONCLUSIVE', remediation: 'Remove unsupported assertions, or use minecraft_screenshot for manual visual acceptance.' })
    if (spec.visualOnly) return error('visualOnly 场景需要人工验收，插件不会把截图观感当作 PASS。请调用 minecraft_screenshot 保存画面并请你确认；需要自动结论时，请移除 visualOnly 并改用受支持的方块/物品/背包断言。', { code: 'MANUAL_ACCEPTANCE_REQUIRED', verdict: 'INCONCLUSIVE', remediation: 'Use minecraft_screenshot and record the user-visible result; do not mark the feature as automatically passed.' })
    try {
      if (mode !== 'headless') await runtime.assertNoManualTakeover(instanceId, sessionId)
      const started = runtime.startTest(spec, instanceId, sessionId, { mode, projectPath })
      const budget = waitMs ?? (started.mode === 'headless' ? 120_000 : 10_000)
      if (!budget) return result(started)
      const job = await runtime.waitForJob(started.jobId, sessionId, budget)
      const settled = 'result' in job && job.result && typeof job.result === 'object' ? job.result as Record<string, unknown> : undefined
      return result({ ...started, job: compactJob(job), ...(settled ? { verdict: settled.verdict, code: settled.code, reportPath: settled.reportPath, mode: settled.mode ?? started.mode, acceptance: settled.acceptance } : {}) })
    }
    catch (cause) {
      if (cause instanceof CoreError) {
        if (cause.code === 'MANUAL_TAKEOVER_ACTIVE') {
          return error(String(cause), { code: cause.code, verdict: 'INCONCLUSIVE', remediation: 'Call minecraft_control action=release, or press F9 in the game to return control to the AI.' })
        }
        if (cause.code === 'TARGET_RUNTIME_UNAVAILABLE') {
          return error(String(cause), { code: cause.code, verdict: 'INCONCLUSIVE', remediation: 'Use fabric@1.21.4 (the only bundled Observer runtime), or build and verify manually; a target gate is not an assertion problem, so do not change the spec for it.' })
        }
        if (cause.code === 'INVALID_SPEC' || cause.code === 'CAPABILITY_UNAVAILABLE' || cause.code === 'MANUAL_ACCEPTANCE_REQUIRED') {
          return error(String(cause), { code: cause.code, verdict: 'INCONCLUSIVE', remediation: cause.code === 'CAPABILITY_UNAVAILABLE' ? 'Remove unsupported assertions, launch a live client and use mode="live" for client-only evidence, or use minecraft_screenshot for manual visual acceptance.' : cause.code === 'MANUAL_ACCEPTANCE_REQUIRED' ? 'Use minecraft_screenshot and record the user-visible result; do not mark the feature as automatically passed.' : undefined })
        }
        // Missing instance/bridge keeps the established MCP verdict while exposing the precise Core code.
        return error(String(cause), { code: 'ENVIRONMENT_UNAVAILABLE', causeCode: cause.code, verdict: 'INCONCLUSIVE' })
      }
      return error('Minecraft instance or Observer is unavailable', { code: 'ENVIRONMENT_UNAVAILABLE', verdict: 'INCONCLUSIVE' })
    }
  })
  registerTool('minecraft_test_status', { ...metaFor('minecraft_test_status'), description: 'Read a deterministic Minecraft test job and report owned by this session. Pass waitMs (for example 20000) to wait server-side for the verdict instead of polling from the model.', inputSchema: z.object({ sessionId: z.string().uuid(), jobId: z.string().min(1), waitMs: z.number().int().min(0).max(120_000).optional() }) }, async ({ sessionId, jobId, waitMs }) => { try { return result(compactJob(waitMs ? await runtime.waitForJob(jobId, sessionId, waitMs) : runtime.jobStatus(jobId, sessionId)) as Record<string, unknown>) } catch (cause) { return failure(cause) } })
  registerTool('minecraft_test_batch', { ...metaFor('minecraft_test_batch'), description: `Run 1-${MAX_BATCH_TESTS} independent deterministic game tests in one call and return one compact verdict table. mode="auto" (default) uses the session’s running client, or the headless GameTest lane when every spec is server-verifiable. Live tests run sequentially in the same test world; headless tests all run in one Gradle runGameTest JVM, so only the first run pays the compile/remap cost. Every spec must pass the same evidence precheck as minecraft_test_start. Default waits are 60s live and 120s headless; pass waitMs=0 to return immediately, or continue with minecraft_test_status when the job is still running. Full per-spec acceptance reports are written to reportPath.`, inputSchema: z.object({ sessionId: z.string().uuid(), specs: z.array(gameTestSpecSchema).min(1).max(MAX_BATCH_TESTS), instanceId: z.string().optional(), mode: z.enum(['auto', 'live', 'headless']).default('auto'), projectPath: z.string().min(1).optional(), waitMs: z.number().int().min(0).max(120_000).optional() }) }, async ({ sessionId, specs, instanceId, mode, projectPath, waitMs }) => {
    const headlessLane = mode === 'headless' || (mode === 'auto' && !runtime.hasLiveInstance(instanceId, sessionId))
    for (const [index, spec] of specs.entries()) {
      const unsupported = unsupportedGameTestEvidence(spec, { allowServerTags: headlessLane })
      if (unsupported.length) return error(`批量中的第 ${index + 1} 个场景（${spec.id}）包含插件无法自动证明的断言，未启动任何游戏任务：${unsupported.join('；')}。请改用受支持的断言，或单独用 minecraft_screenshot 人工验收。`, { code: 'CAPABILITY_UNAVAILABLE', verdict: 'INCONCLUSIVE', remediation: 'Remove unsupported assertions from every spec, or use minecraft_screenshot for manual visual acceptance.' })
      if (spec.visualOnly) return error(`批量中的第 ${index + 1} 个场景（${spec.id}）标记了 visualOnly；批量通道不会把截图观感当作 PASS。请移除 visualOnly 并改用受支持的断言，或单独人工验收。`, { code: 'MANUAL_ACCEPTANCE_REQUIRED', verdict: 'INCONCLUSIVE', remediation: 'Use minecraft_screenshot and record the user-visible result; do not mark the feature as automatically passed.' })
    }
    try {
      if (mode !== 'headless') await runtime.assertNoManualTakeover(instanceId, sessionId)
      const started = runtime.startTestBatch(specs, instanceId, sessionId, { mode, projectPath })
      const budget = waitMs ?? (started.mode === 'headless' ? 120_000 : 60_000)
      if (!budget) return result(started)
      const job = await runtime.waitForJob(String(started.jobId), sessionId, budget)
      const settled = 'result' in job && job.result && typeof job.result === 'object' ? job.result as Record<string, unknown> : undefined
      return result({ ...started, job: compactJob(job), ...(settled ? { verdict: settled.verdict, code: settled.code, passed: settled.passed, failed: settled.failed, inconclusive: settled.inconclusive, skipped: settled.skipped, results: settled.results, reportPath: settled.reportPath, mode: settled.mode ?? started.mode } : {}) })
    } catch (cause) {
      if (cause instanceof CoreError) {
        if (cause.code === 'MANUAL_TAKEOVER_ACTIVE') return error(String(cause), { code: cause.code, verdict: 'INCONCLUSIVE', remediation: 'Call minecraft_control action=release, or press F9 in the game to return control to the AI.' })
        if (cause.code === 'CAPABILITY_UNAVAILABLE') return error(String(cause), { code: cause.code, verdict: 'INCONCLUSIVE', remediation: 'Start Minecraft and use mode="live", or remove client-only assertions and inputs from every spec.' })
        if (cause.code === 'INVALID_SPEC') return error(String(cause), { code: cause.code, verdict: 'INCONCLUSIVE' })
        return error(String(cause), { code: 'ENVIRONMENT_UNAVAILABLE', causeCode: cause.code, verdict: 'INCONCLUSIVE' })
      }
      return error('Minecraft instance or Observer is unavailable', { code: 'ENVIRONMENT_UNAVAILABLE', verdict: 'INCONCLUSIVE' })
    }
  })
  registerTool('minecraft_build_studio', { ...metaFor('minecraft_build_studio'),
    description: 'Open a plot in the in-game void studio, read back in-game edits, and apply a build to the session test world. open takes EITHER an absolute structurePath (edit an existing structure) OR size:{x,y,z} (1-192 per axis) to start a blank plot from scratch — use size for any new building, scene, map or extraction layout instead of laying blocks with setblock/fill. commit writes the edited plot to the outbox and, when the plot was opened from a saved project build, writes the edited structure back to .modcrafting/builds/<buildId>/structure.nbt so the void-dimension edit also updates the built mod artifact; apply uses the latest in-game commit unless a newer structure was imported, or an explicit structurePath when provided. apply with reveal=true clears the target and then places the blocks over several ticks, following the compiler\'s own op order from reveal.json (plinth, walls, roof, door, windows) so the user can watch the build go up; without that file it falls back to bottom-up. It returns immediately — poll action=status for reveal.progress — and the undo token works mid-reveal. revealMs sets the total duration (default 8000); blocksPerTick overrides it. Requires the bundled builder component and a ready test world (canRunTests=true). Mutating actions are refused with MANUAL_TAKEOVER_ACTIVE while the user holds manual control.',
    inputSchema: z.object({
      action: z.enum(['status', 'open', 'commit', 'apply', 'undo', 'exit', 'clear']),
      sessionId: z.string().uuid(),
      instanceId: z.string().optional(),
      projectPath: z.string().optional(),
      buildId: z.string().regex(/^[a-z0-9_]{1,64}$/).optional(),
      structurePath: z.string().min(1).optional(),
      size: z.object({ x: z.number().int().min(1).max(192), y: z.number().int().min(1).max(192), z: z.number().int().min(1).max(192) }).optional(),
      x: z.number().int().optional(),
      y: z.number().int().optional(),
      z: z.number().int().optional(),
      force: z.boolean().default(false),
      teleport: z.boolean().default(true),
      /** apply only: place the structure a few blocks per tick so it can be watched. */
      reveal: z.boolean().default(false),
      revealMs: z.number().int().min(50).max(600_000).optional(),
      blocksPerTick: z.number().int().min(1).max(4096).optional(),
      token: z.string().min(1).optional()
    })
  }, async (request) => {
    try {
      if (request.projectPath) runtime.updateSession(request.sessionId, { projectPath: resolveProjectPath(request.projectPath) })
      switch (request.action) {
        case 'status': return result(await runtime.studioStatus(request.instanceId, request.sessionId))
        case 'open': {
          if (!request.buildId) throw new CoreError('INVALID_ARGUMENT', 'open 需要 buildId。')
          if (request.size) {
            if (request.structurePath) throw new CoreError('INVALID_ARGUMENT', 'open 的 structurePath 与 size 只能二选一：size 新建空白工位，structurePath 导入现有结构。')
            return result(await runtime.studioOpen({ buildId: request.buildId, size: request.size, force: request.force }, request.instanceId, request.sessionId))
          }
          if (!request.structurePath) throw new CoreError('INVALID_ARGUMENT', 'open 需要 structurePath（导入现有结构）或 size（新建空白工位）。')
          if (!path.isAbsolute(request.structurePath)) throw new CoreError('INVALID_ARGUMENT', 'structurePath 必须是绝对路径。')
          return result(await runtime.studioOpen({ buildId: request.buildId, structurePath: request.structurePath, force: request.force }, request.instanceId, request.sessionId))
        }
        case 'commit': {
          if (!request.buildId) throw new CoreError('INVALID_ARGUMENT', 'commit 需要 buildId。')
          return result(await runtime.studioCommit(request.buildId, request.instanceId, request.sessionId))
        }
        case 'apply': {
          if (!request.buildId || request.x === undefined || request.y === undefined || request.z === undefined) throw new CoreError('INVALID_ARGUMENT', 'apply 需要 buildId 和 x/y/z。')
          if (request.structurePath && !path.isAbsolute(request.structurePath)) throw new CoreError('INVALID_ARGUMENT', 'structurePath 必须是绝对路径。')
          return result(await runtime.studioApply({
            buildId: request.buildId, structurePath: request.structurePath, x: request.x, y: request.y, z: request.z,
            force: request.force, teleport: request.teleport,
            ...(request.reveal ? { reveal: { revealMs: request.revealMs, blocksPerTick: request.blocksPerTick } } : {})
          }, request.instanceId, request.sessionId))
        }
        case 'undo': return result(await runtime.studioUndo(request.token, request.instanceId, request.sessionId))
        case 'exit': return result(await runtime.studioExit(request.instanceId, request.sessionId))
        case 'clear': return result(await runtime.studioClear(request.buildId, request.force, request.instanceId, request.sessionId))
        default: throw new CoreError('INVALID_ARGUMENT', '未知的 studio 操作。')
      }
    } catch (cause) { return failure(cause) }
  })
  // MCP Apps cards. Read-only: the host pushes structuredContent, the widget never calls back.
  // Non-WorkBuddy hosts simply ignore resources, so this stays additive for Codex/Claude/Qoder.
  const cardTitles: Record<UiPreset, string> = { session: '任务状态', project: '工程状态', media: '素材预览', workbench: '可视化工作台' }
  for (const preset of ['session', 'project', 'media', 'workbench'] as const) {
    server.registerResource(`modcrafting-${preset}-card`, uriOf(preset), {
      title: `ModCrafting ${cardTitles[preset]}`,
      description: 'Read-only inline card for ModCrafting tool results. Rendering data is pushed by the host; the card never calls the server.',
      mimeType: UI_MIME,
      _meta: { ui: { prefersBorder: true } }
    }, async (uri) => ({
      contents: [{ uri: uri.href, mimeType: UI_MIME, text: widgetHtml(preset, __WIDGET_JS__), _meta: { ui: { csp: { connectDomains: [], resourceDomains: ['data:'] } } } }]
    }))
  }
  return server
}

if (process.argv.includes('--self-test')) {
  const server = buildServer()
  console.log(JSON.stringify({ ok: true, name: 'modcrafting-fabric', version: __PLUGIN_VERSION__, registrationOnly: true, server: Boolean(server) }))
  await browser?.close()
} else if (planArgument) {
  // Headless regression: one line of JSON on stdout, progress on stderr, exit 0 even for FAIL or
  // INCONCLUSIVE (both are valid conclusions); only an unreadable/invalid plan exits non-zero.
  try {
    const summary = await runPlan({ runtime, paths, version: __PLUGIN_VERSION__, planPath: planArgument.slice('--plan='.length).replace(/^"|"$/g, '') })
    process.stdout.write(`${JSON.stringify(summary)}\n`)
  } catch (cause) {
    process.stdout.write(`${JSON.stringify({ ok: false, code: 'INVALID_PLAN', error: String(cause) })}\n`)
    process.exitCode = 1
  }
  runtime.close(); await browser?.close()
} else if (process.argv.includes('--web-only')) {
  const close = () => { runtime.close(); void browser?.close() }
  process.once('SIGINT', close); process.once('SIGTERM', close)
} else {
  const handle = serveStdio(() => buildServer())
  const close = () => { runtime.close(); void browser?.close(); void handle.close() }
  process.once('SIGINT', close); process.once('SIGTERM', close); process.stdin.once('end', close)
}
