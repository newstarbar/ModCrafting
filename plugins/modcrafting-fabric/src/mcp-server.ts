#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import {
  FabricRuntime, createRuntimePaths, ensureRuntimePaths, type ProjectWrapper
} from '../../../packages/modcrafting-core/src/index.ts'
import { startBrowserView, type BrowserAssets } from './browser-server.ts'
import { runWorkbenchViewerStandby, spawnWorkbenchViewerStandby } from './workbench-viewer.ts'
import { recordAgentEvent } from './session-events.ts'
import { UI_MIME, uriOf, widgetHtml, type UiPreset } from './mcp-app/ui-resources.ts'
import { runPlan } from './plan.ts'
import type { BundledBuilder, BundledObserver } from '../../../packages/modcrafting-core/src/runtime.ts'
import { registerCoreTools, type ToolContext } from './tools/core-tools.ts'
import { registerBuildTools, registerPackTools } from './tools/extension-tools.ts'
import { registerLegacyTools } from './tools/legacy-tools.ts'

declare const __PLUGIN_VERSION__: string
declare const __WEB_ASSETS__: BrowserAssets
declare const __WIDGET_JS__: string
declare const __PROJECT_WRAPPER__: ProjectWrapper
declare const __OBSERVER__: BundledObserver | undefined
declare const __BUILDER__: BundledBuilder | undefined

const viewerStandbyMode = process.argv.includes('--workbench-viewer')
const webViewerMode = process.argv.includes('--web-viewer')
const viewerDataRootArgument = process.argv.find((value) => value.startsWith('--viewer-data-root='))?.slice('--viewer-data-root='.length)
const configuredData = viewerDataRootArgument ?? process.env.MODCRAFTING_DATA ?? process.env.QODER_PLUGIN_DATA ?? process.env.PLUGIN_DATA ?? process.env.CODEX_PLUGIN_DATA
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

function parseIntArg(flag: string, min: number, max: number): number | undefined {
  const raw = process.argv.find((value) => value.startsWith(`${flag}=`))?.slice(flag.length + 1)
  if (raw === undefined) return undefined
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`INVALID_ARGUMENT: ${flag} must be an integer between ${min} and ${max}`)
  }
  return parsed
}

const SERVER_INSTRUCTIONS = [
  'ModCrafting Fabric MCP Server (Code-First Minecraft modding + live visual workbench + deterministic verification).',
  '1. Session isolation: start with `mod_session` (`create` or `resume`) and pass `sessionId` to all `mod_workbench`, `mod_build`, `mc_client`, `mc_control`, `mc_observe`, and `mc_test` calls.',
  '2. Visual workbench: call `mod_workbench` early (supports empty dirs, mods, modpacks; reuses open tab via SSE). Always act on `_workbench.pendingUserActions` and call `mod_session(action="ack_feedback")` once handled.',
  '3. Code-First + exact APIs: scaffold with `mod_project(action="scaffold")` (Fabric 1.21.4 Mojmap default; `mappings:"yarn"` or NeoForge optional). Before writing Java/Mixin code, verify real local classpath signatures via `mod_api_lookup(action="search_symbols"|"inspect_class")` and inspect vanilla/mod source via `mod_source`.',
  '4. Fast iteration & strict 3-state verification: run `mod_validate` then `mod_build(task="compileJava"|"classes", waitMs=30000)`. Wait for `mc_client(action="status", waitMs=25000, brief=true)` until `canRunTests === true` (`bridgeReady` alone is not ready). Report PASS / FAIL / INCONCLUSIVE honestly — never claim PASS from compilation, bridge readiness, or screenshots alone.'
].join('\n')

// The standby viewer runs without an MCP host and only takes over the workbench
// port after its parent MCP process exits.
if (viewerStandbyMode) {
  const portValue = parseIntArg('--viewer-port', 1, 65535)
  const parentValue = parseIntArg('--viewer-parent', 1, 2_147_483_647)
  if (portValue === undefined || parentValue === undefined) {
    throw new Error('INVALID_ARGUMENT: --workbench-viewer requires valid --viewer-port and --viewer-parent')
  }
  await runWorkbenchViewerStandby({
    dataRoot,
    port: portValue,
    parentPid: parentValue,
    runtimeFactory: () => new FabricRuntime({ paths, version: __PLUGIN_VERSION__ }),
    startViewer: (viewerRuntime, viewerPort, viewerOptions) => startBrowserView(viewerRuntime, __WEB_ASSETS__, viewerPort, {
      viewer: true, exactPort: true, viewerIdleMs: viewerOptions.viewerIdleMs
    })
  })
  process.exit(0)
}

const selfTestMode = process.argv.includes('--self-test')
const webOnlyMode = process.argv.includes('--web-only')
const planArgument = process.argv.find((value) => value.startsWith('--plan='))
const browserEnabled = webOnlyMode || (!process.argv.includes('--no-web') && !planArgument && !selfTestMode)
const parsedWebPort = parseIntArg('--web-port', 0, 65535)
if (parsedWebPort !== undefined && !browserEnabled && !webViewerMode) throw Error('Cannot use --web-port when --no-web is active')
const workbenchArgument = process.argv.find((value) => value.startsWith('--workbench='))?.split('=')[1]
if (workbenchArgument && !['system', 'builtin', 'link'].includes(workbenchArgument)) throw Error('Use --workbench=system|builtin|link')
const defaultWorkbenchMode = (workbenchArgument ?? 'system') as 'system' | 'builtin' | 'link'

const preferredPorts = Array.from({ length: 20 }, (_, index) => 19420 + index)
// Manual fallback for viewing saved run artifacts without a live host MCP process.
if (webViewerMode) {
  const viewerRuntime = new FabricRuntime({ paths, version: __PLUGIN_VERSION__ })
  const viewer = await startBrowserView(viewerRuntime, __WEB_ASSETS__, parsedWebPort ?? 0, {
    viewer: true, exactPort: false, preferredPorts: parsedWebPort !== undefined ? undefined : preferredPorts
  })
  process.stderr.write(`ModCrafting viewer: ${viewer.url}\n`)
  let stopped = false
  const stop = () => { if (stopped) return; stopped = true; void viewer.close().catch(() => {}) }
  process.once('SIGINT', stop); process.once('SIGTERM', stop)
  await viewer.closed
  viewerRuntime.close()
  process.exit(0)
}

const runtime = new FabricRuntime({ paths, version: __PLUGIN_VERSION__, observer: __OBSERVER__, builder: __BUILDER__, scaffoldIncludesWrapper: true })

// Toolset selection:
//  - Default: `mod` (16 clean core mod-development tools, ~70% smaller schema context)
//  - `--toolsets=pack,build` or `--toolsets=all`: opt-in modpack (4 tools) and/or building (2 tools)
//  - Auto-activates `pack` if cwd contains `pack.json`
//  - `--legacy-tools`: optionally registers legacy tool aliases for older scripts
const toolsetsArg = process.argv.find((value) => value.startsWith('--toolsets='))?.slice('--toolsets='.length)
const requestedSets = new Set(
  (toolsetsArg ? toolsetsArg.split(',') : ['mod']).map((s) => s.trim().toLowerCase()).filter(Boolean)
)
if (requestedSets.has('all')) { requestedSets.add('mod'); requestedSets.add('pack'); requestedSets.add('build') }
if (!toolsetsArg && fs.existsSync(path.join(process.cwd(), 'pack.json'))) requestedSets.add('pack')
const legacyToolsEnabled = process.argv.includes('--legacy-tools')

const browser = browserEnabled
  ? await startBrowserView(
      runtime,
      __WEB_ASSETS__,
      parsedWebPort ?? 0,
      { embed: process.argv.includes('--web-embed'), bootstrapSession: webOnlyMode, cwd: process.cwd(), preferredPorts: parsedWebPort !== undefined ? undefined : preferredPorts, workbenchMode: defaultWorkbenchMode }
    )
  : undefined
if (browser) {
  process.stderr.write(`ModCrafting browser: ${browser.url}\n`)
  // Keep the same local URL usable as a read-only artifact viewer after the host MCP process exits.
  spawnWorkbenchViewerStandby({ dataRoot, port: browser.port, parentPid: process.pid, entryScript: process.argv[1] })
}

function buildServer(): McpServer {
  ensureRuntimePaths(paths)
  const server = new McpServer({ name: 'modcrafting-fabric', version: __PLUGIN_VERSION__ }, { instructions: SERVER_INSTRUCTIONS })
  const register = server.registerTool.bind(server) as unknown as (name: string, meta: unknown, handler: (request: any, extra: any) => Promise<any>) => unknown

  const resolveSessionForFeedback = (request: unknown, response: { structuredContent?: unknown }): string | undefined => {
    const rec = (request && typeof request === 'object' ? request : {}) as Record<string, unknown>
    const nested = rec.request && typeof rec.request === 'object' ? rec.request as Record<string, unknown> : undefined
    if (typeof rec.sessionId === 'string') return rec.sessionId
    const sc = response.structuredContent && typeof response.structuredContent === 'object'
      ? response.structuredContent as { session?: { sessionId?: unknown }; sessionId?: unknown }
      : undefined
    if (typeof sc?.session?.sessionId === 'string') return sc.session.sessionId
    if (typeof sc?.sessionId === 'string') return sc.sessionId
    for (const candidate of [rec.projectPath, rec.workspacePath, nested?.projectPath, nested?.workspacePath]) {
      if (typeof candidate === 'string' && candidate) {
        const found = runtime.sessionIdForPath(candidate)
        if (found) return found
      }
    }
    return undefined
  }

  const registerTool = (name: string, meta: unknown, handler: (request: any, extra: any) => Promise<any>): void => {
    register(name, meta, async (request, extra) => {
      let response: any
      try {
        response = await handler(request, extra)
      } catch (cause) {
        const code = typeof (cause as { code?: unknown } | null | undefined)?.code === 'string' ? String((cause as { code: string }).code) : 'OPERATION_FAILED'
        return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: false, code, error: cause instanceof Error ? cause.message : String(cause) }, null, 2) }], isError: true }
      }
      recordAgentEvent(runtime, name, request, response)
      const isEndingSession = (name === 'mod_session' || name === 'modcrafting_session') && request?.action === 'end'
      if (!isEndingSession && !response?.isError && response?.structuredContent && typeof response.structuredContent === 'object') {
        const sid = resolveSessionForFeedback(request, response)
        if (sid) {
          try {
            const pending = runtime.pendingUserActions(sid)
            if (pending.length > 0) {
              response.structuredContent = {
                ...(response.structuredContent as Record<string, unknown>),
                _workbench: { pendingUserActionsCount: pending.length, pendingUserActions: pending }
              }
              const notice = `\n\n[工作台用户待处理反馈 (${pending.length} 条)] ${pending.map((item) => `[${item.panel}/${item.kind}] ${item.summary}${item.detail ? `：${item.detail}` : ''}`).join('；')}（处理后请调用 mod_session action=ack_feedback 确认）`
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

  const ctx: ToolContext = {
    registerTool,
    runtime,
    paths,
    version: __PLUGIN_VERSION__,
    browser,
    defaultWorkbenchMode,
    wrapper: __PROJECT_WRAPPER__,
    observer: __OBSERVER__
  }

  if (requestedSets.has('mod') || requestedSets.size === 0) registerCoreTools(ctx)
  if (requestedSets.has('pack')) registerPackTools(ctx)
  if (requestedSets.has('build')) registerBuildTools(ctx)
  if (legacyToolsEnabled) registerLegacyTools(ctx)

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

if (selfTestMode) {
  const server = buildServer()
  console.log(JSON.stringify({ ok: true, name: 'modcrafting-fabric', version: __PLUGIN_VERSION__, registrationOnly: true, server: Boolean(server) }))
  runtime.close()
  await browser?.close()
} else if (planArgument) {
  try {
    const summary = await runPlan({ runtime, paths, version: __PLUGIN_VERSION__, planPath: planArgument.slice('--plan='.length).replace(/^"|"$/g, '') })
    process.stdout.write(`${JSON.stringify(summary)}\n`)
  } catch (cause) {
    process.stdout.write(`${JSON.stringify({ ok: false, code: 'INVALID_PLAN', error: String(cause) })}\n`)
    process.exitCode = 1
  }
  runtime.close(); await browser?.close()
} else if (webOnlyMode) {
  let closed = false
  const close = () => { if (closed) return; closed = true; runtime.close(); void browser?.close() }
  process.once('SIGINT', close); process.once('SIGTERM', close)
} else {
  const handle = serveStdio(() => buildServer())
  let closed = false
  const close = () => { if (closed) return; closed = true; runtime.close(); void browser?.close(); void handle.close() }
  process.once('SIGINT', close); process.once('SIGTERM', close); process.stdin.once('end', close)
}
