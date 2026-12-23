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

// The standby viewer runs without an MCP host and only takes over the workbench
// port after its parent MCP process exits.
if (viewerStandbyMode) {
  const portValue = Number(process.argv.find((value) => value.startsWith('--viewer-port='))?.slice('--viewer-port='.length) ?? '')
  const parentValue = Number(process.argv.find((value) => value.startsWith('--viewer-parent='))?.slice('--viewer-parent='.length) ?? '')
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

// Toolset selection:
//  - Default: `mod` (14 clean core mod-development tools, ~70% smaller schema context)
//  - `--toolsets=pack,build` or `--toolsets=all`: opt-in modpack (3 tools) and/or building (2 tools)
//  - Auto-activates `pack` if cwd contains `pack.json`
//  - `--legacy-tools`: optionally registers the 47 legacy tool aliases for older scripts
const toolsetsArg = process.argv.find((value) => value.startsWith('--toolsets='))?.slice('--toolsets='.length)
const requestedSets = new Set(
  (toolsetsArg ? toolsetsArg.split(',') : ['mod']).map((s) => s.trim().toLowerCase()).filter(Boolean)
)
if (requestedSets.has('all')) { requestedSets.add('mod'); requestedSets.add('pack'); requestedSets.add('build') }
if (!toolsetsArg && fs.existsSync(path.join(process.cwd(), 'pack.json'))) requestedSets.add('pack')
const legacyToolsEnabled = process.argv.includes('--legacy-tools')

const preferredPorts = Array.from({ length: 20 }, (_, index) => 19420 + index)
// Manual fallback for viewing saved run artifacts without a live host MCP process.
if (webViewerMode) {
  const viewerRuntime = new FabricRuntime({ paths, version: __PLUGIN_VERSION__ })
  const viewerPort = portArgument ? Number(portArgument.split('=')[1]) : 0
  const viewer = await startBrowserView(viewerRuntime, __WEB_ASSETS__, viewerPort, {
    viewer: true, exactPort: false, preferredPorts: portArgument ? undefined : preferredPorts
  })
  process.stderr.write(`ModCrafting viewer: ${viewer.url}\n`)
  const stop = () => { void viewer.close().catch(() => {}) }
  process.once('SIGINT', stop); process.once('SIGTERM', stop)
  await viewer.closed
  viewerRuntime.close()
  process.exit(0)
}
const browser = browserEnabled
  ? await startBrowserView(
      runtime,
      __WEB_ASSETS__,
      portArgument ? Number(portArgument.split('=')[1]) : 0,
      { embed: process.argv.includes('--web-embed'), bootstrapSession: webOnlyMode, cwd: process.cwd(), preferredPorts: portArgument ? undefined : preferredPorts, workbenchMode: defaultWorkbenchMode }
    )
  : undefined
if (browser) {
  process.stderr.write(`ModCrafting browser: ${browser.url}\n`)
  // Keep the same local URL usable as a read-only artifact viewer after the host MCP process exits.
  spawnWorkbenchViewerStandby({ dataRoot, port: browser.port, parentPid: process.pid, entryScript: process.argv[1] })
}

function buildServer(): McpServer {
  ensureRuntimePaths(paths)
  const server = new McpServer({ name: 'modcrafting-fabric', version: __PLUGIN_VERSION__ })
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
  const close = () => { runtime.close(); void browser?.close() }
  process.once('SIGINT', close); process.once('SIGTERM', close)
} else {
  const handle = serveStdio(() => buildServer())
  const close = () => { runtime.close(); void browser?.close(); void handle.close() }
  process.once('SIGINT', close); process.once('SIGTERM', close); process.stdin.once('end', close)
}
