#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import * as fs from 'node:fs'
import * as path from 'node:path'
import * as os from 'node:os'
import { z } from 'zod'
import { inspectFabricProject } from '../../../packages/modcrafting-core/src/node.ts'
import { gateFabricProject } from '../../../packages/modcrafting-core/src/version/project-gate.ts'
import type { RuntimePaths } from '../../../packages/modcrafting-core/src/contracts.ts'
import { executeTextureTool, textureToolDescription, textureToolInputSchema } from './texture-tool.ts'
import { startTextureWorkbench, type TextureWorkbenchAssets, type TextureWorkbenchHandle } from './texture-workbench-server.ts'
import { launchBrowser } from './workbench.ts'

declare const __TEXTURE_VERSION__: string
declare const __TEXTURE_ASSETS__: TextureWorkbenchAssets

function defaultDataRoot(): string {
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ModCrafting', 'texture-plugin')
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'ModCrafting', 'texture-plugin')
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'modcrafting', 'texture-plugin')
}

const configuredData = process.env.MODCRAFTING_TEXTURE_DATA ?? process.env.MODCRAFTING_DATA ?? process.env.QODER_PLUGIN_DATA ?? process.env.PLUGIN_DATA ?? process.env.CODEX_PLUGIN_DATA
if (configuredData !== undefined && (!configuredData.trim() || !path.isAbsolute(configuredData))) {
  throw new Error('INVALID_DATA_DIRECTORY: use an absolute writable MODCRAFTING_TEXTURE_DATA / PLUGIN_DATA directory')
}
function resolveProjectPath(value: string): string {
  const root = path.resolve(value)
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw Object.assign(new Error('projectPath 不存在或不是目录。'), { code: 'PROJECT_UNAVAILABLE' })
  return root
}

const dataRoot = configuredData ?? defaultDataRoot()
fs.mkdirSync(dataRoot, { recursive: true })
const paths: RuntimePaths = {
  dataRoot, knowledgeRoot: path.join(dataRoot, 'knowledge'), assetsRoot: path.join(dataRoot, 'assets'),
  reportsRoot: path.join(dataRoot, 'reports'), logsRoot: path.join(dataRoot, 'logs')
}

function result(value: Record<string, unknown>) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }], structuredContent: value }
}

function imageResult(value: Record<string, unknown>, image?: string) {
  const content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }> = [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }]
  if (typeof image === 'string') {
    const match = /^data:(image\/png);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(image)
    if (match) content.push({ type: 'image' as const, data: match[2], mimeType: match[1] })
  }
  return { content, structuredContent: value }
}

function failure(cause: unknown) {
  const code = typeof (cause as { code?: unknown } | null | undefined)?.code === 'string' ? String((cause as { code: string }).code) : 'OPERATION_FAILED'
  const message = cause instanceof Error ? cause.message : String(cause)
  return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: false, code, error: message }, null, 2) }], isError: true }
}

let workbench: Promise<TextureWorkbenchHandle> | undefined
function ensureWorkbench(): Promise<TextureWorkbenchHandle> {
  if (!workbench) {
    workbench = startTextureWorkbench({
      paths,
      version: __TEXTURE_VERSION__,
      assets: __TEXTURE_ASSETS__,
      preferredPorts: Array.from({ length: 10 }, (_, index) => 19520 + index)
    }).catch((cause) => {
      workbench = undefined
      throw cause
    })
  }
  return workbench
}

async function closeWorkbench(): Promise<void> {
  const pending = workbench
  workbench = undefined
  if (!pending) return
  try { await (await pending).close() } catch { /* already closed */ }
}

const TEXTURE_SERVER_INSTRUCTIONS =
  'ModCrafting Texture Edition MCP Server: reads and writes ONLY PNG textures under assets/<modid>/textures/ via `mod_texture` and `texture_workbench`. ' +
  'Always pass `expectedRevision` from `read` on `save` (or `null` for new files), and pass `candidateId` + `previewRevision` when committing a `synthesize`/`import`/`preview` candidate.'

function buildServer(): McpServer {
  const server = new McpServer({ name: 'modcrafting-texture', version: __TEXTURE_VERSION__ }, { instructions: TEXTURE_SERVER_INSTRUCTIONS })
  const register = server.registerTool.bind(server) as unknown as (name: string, meta: unknown, handler: (request: any) => Promise<any>) => unknown

  register('mod_texture', {
    title: 'Native texture studio',
    description: `${textureToolDescription} 这是贴图专用入口：只读写工程贴图，不提供构建、游戏运行或物品绑定。`,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    inputSchema: textureToolInputSchema
  }, async (request) => {
    try {
      const outcome = executeTextureTool(paths, request)
      return outcome.image ? imageResult(outcome.value, outcome.image) : result(outcome.value)
    } catch (cause) { return failure(cause) }
  })

  register('texture_workbench', {
    title: 'Texture workbench',
    description: '打开贴图专用浏览器工作台：逐像素编辑工程内的原生 PNG 贴图，或用 AI 图生像素流水线生成物品贴图。工作台只有贴图页面，不会修改其他工程文件。',
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    inputSchema: z.object({
      projectPath: z.string().min(1).describe('已有的 Fabric 模组工程目录'),
      open: z.boolean().default(true).describe('是否在系统默认浏览器中打开；设为 false 时只返回链接')
    })
  }, async (request) => {
    try {
      const root = resolveProjectPath(request.projectPath)
      const project = inspectFabricProject(root)
      const gate = gateFabricProject(project)
      if (!gate.ok) return failure(Object.assign(new Error(gate.message), { code: 'PROJECT_UNAVAILABLE' }))
      const handle = await ensureWorkbench()
      const url = handle.urlFor(project.path)
      let opened = false
      if (request.open !== false) {
        try { await launchBrowser(url); opened = true } catch { /* return the link for manual opening */ }
      }
      return result({
        ok: true, browserUrl: url, opened, project: { path: project.path, modId: project.modId },
        message: opened ? '已请求系统浏览器打开贴图工作台。' : '贴图工作台链接已准备好，请点击或复制到浏览器打开。'
      })
    } catch (cause) { return failure(cause) }
  })

  return server
}

const handle = serveStdio(() => buildServer())
let closed = false
const close = () => { if (closed) return; closed = true; void closeWorkbench(); void handle.close() }
process.once('SIGINT', close)
process.once('SIGTERM', close)
process.stdin.once('end', close)
