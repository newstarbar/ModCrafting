import { MODCRAFTING_FAVICON_SVG, MODCRAFTING_LOGO_64_PNG_BASE64 } from '../../../packages/modcrafting-core/src/brand-logo.ts'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import {
  CoreError, inspectFabricProject, isPng, listNativeTextures, readNativeTexture,
  resolveProjectPath, saveNativeTexture, textureEditRequestSchema, textureWorkspace,
  type RuntimePaths
} from '../../../packages/modcrafting-core/src/index.ts'
import {
  isHostAllowed, isOriginAllowed, isWithinDir, loadOrCreateAuthToken, readRequestBody,
  safeParseUrl, sendJson, tokenMatches
} from './http-utils.ts'

export type TextureWorkbenchAssets = { html: string; js: string; css: string }

export interface TextureWorkbenchHandle {
  /** Base URL without the fragment. */
  url: string
  origin: string
  port: number
  /** Full authenticated link pinned to one project directory. */
  urlFor(projectPath: string): string
  close(): Promise<void>
  closed: Promise<void>
}

export interface TextureWorkbenchOptions {
  paths: RuntimePaths
  version: string
  assets: TextureWorkbenchAssets
  preferredPorts?: number[]
}

const textureWorkbenchActionSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('project'), projectPath: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('native_textures'), projectPath: z.string().min(1) }).strict(),
  z.object({ operation: z.literal('native_texture_read'), projectPath: z.string().min(1), texturePath: z.string().min(1) }).strict(),
  z.object({
    operation: z.literal('native_texture_save'), projectPath: z.string().min(1), texturePath: z.string().min(1),
    width: z.number().int().min(1).max(512), height: z.number().int().min(1).max(512),
    pixelsBase64: z.string().optional(), pngBase64: z.string().optional(), expectedRevision: z.string().nullable().optional()
  }).strict(),
  z.object({ operation: z.literal('texture'), request: textureEditRequestSchema }).strict()
])

/**
 * Standalone texture-only workbench: no sessions, runtime, build or content
 * APIs exist here. It serves the texture editor and only the five texture REST
 * operations the editor needs, with writes confined to texture functions and
 * pinned project directories handed out via `urlFor()`.
 */
export async function startTextureWorkbench(options: TextureWorkbenchOptions): Promise<TextureWorkbenchHandle> {
  const { paths, assets } = options
  const token = loadOrCreateAuthToken(paths.dataRoot, 'texture-workbench-auth.key')
  const backendId = randomUUID()
  const sessionId = randomUUID()
  const allowedProjects = new Set<string>()
  let origin = ''
  let port = 0

  const assertAllowedProject = (rawPath: string): string => {
    const resolved = resolveProjectPath(rawPath)
    if (allowedProjects.size > 0 && ![...allowedProjects].some((root) => isWithinDir(root, resolved))) {
      throw new CoreError('PROJECT_FORBIDDEN', '目标工程不在贴图工作台授权的目录范围内；请重新通过 texture_workbench 打开该工程。')
    }
    return resolved
  }

  const server = createServer(async (request, response) => {
    try {
      const json = (status: number, value: unknown) => sendJson(response, status, value)
      response.setHeader('cache-control', 'no-store')
      response.setHeader('x-content-type-options', 'nosniff')
      response.setHeader('referrer-policy', 'no-referrer')
      response.setHeader('content-security-policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")

      const url = safeParseUrl(request.url, origin)
      if (!url) { json(400, { ok: false, code: 'INVALID_URL', error: 'Malformed request URL' }); return }
      if (!isHostAllowed(request.headers.host, origin, true) || !isOriginAllowed(request.headers.origin, origin, true) || request.headers['sec-fetch-site'] === 'cross-site') {
        json(403, { ok: false, code: 'ORIGIN_FORBIDDEN', error: '请通过本地贴图工作台链接访问。' }); return
      }
      const faviconSvg = MODCRAFTING_FAVICON_SVG
      const logoPng = Buffer.from(MODCRAFTING_LOGO_64_PNG_BASE64, 'base64')
      const staticAssets: Record<string, [string, string | Buffer]> = {
        '/': ['text/html; charset=utf-8', assets.html],
        '/view.js': ['text/javascript; charset=utf-8', assets.js],
        '/view.css': ['text/css; charset=utf-8', assets.css],
        '/logo.png': ['image/png', logoPng],
        '/favicon.ico': ['image/svg+xml; charset=utf-8', faviconSvg]
      }
      if (request.method === 'GET' && staticAssets[url.pathname]) {
        const [type, contents] = staticAssets[url.pathname]
        response.writeHead(200, { 'content-type': type }); response.end(contents); return
      }
      const rawToken = (request.headers.authorization || '').replace(/^Bearer /, '')
      if (!tokenMatches(rawToken, token)) { json(401, { ok: false, code: 'VIEW_AUTH_REQUIRED', error: '请使用插件返回的完整贴图工作台链接。' }); return }

      const suppliedBackend = request.headers['x-modcrafting-backend']
      if (suppliedBackend !== undefined && String(suppliedBackend) !== backendId) {
        json(200, { ok: false, code: 'BACKEND_MISMATCH', error: '贴图工作台已重启，请从工具重新打开链接。' }); return
      }
      const suppliedSession = request.headers['x-modcrafting-session']
      if (suppliedSession !== undefined && String(suppliedSession) !== sessionId) {
        json(200, { ok: false, code: 'SESSION_MISMATCH', error: '贴图工作台会话不匹配，请重新打开链接。' }); return
      }

      try {
        if (request.method === 'POST' && url.pathname === '/api/texture-source') {
          const type = String(request.headers['content-type'] || '')
          if (!type.startsWith('image/png') && !type.startsWith('application/octet-stream')) { json(415, { ok: false, code: 'PNG_REQUIRED', error: '只接受 PNG 源图' }); return }
          const body = await readRequestBody(request, 8 * 1024 * 1024)
          if (!body.ok) { json(413, { ok: false, code: 'SOURCE_TOO_LARGE', error: '源图超过 8MB' }); return }
          if (!isPng(body.buffer)) { json(400, { ok: false, code: 'SOURCE_INVALID', error: '文件不是有效的 PNG' }); return }
          const uploadRoot = path.join(paths.dataRoot, 'texture-workbench', 'uploads')
          await mkdir(uploadRoot, { recursive: true })
          const sourceToken = randomUUID() + '.png'
          await writeFile(path.join(uploadRoot, sourceToken), body.buffer, { flag: 'wx' })
          json(200, { ok: true, sourceToken, size: body.buffer.length }); return
        }
        if (request.method !== 'POST' || url.pathname !== '/api/action') { json(404, { ok: false, code: 'NOT_FOUND' }); return }
        if (!request.headers['content-type']?.startsWith('application/json')) { json(415, { ok: false, code: 'JSON_REQUIRED' }); return }
        const body = await readRequestBody(request, 4 * 1024 * 1024)
        if (!body.ok) { json(413, { ok: false, code: 'REQUEST_TOO_LARGE' }); return }
        const rawAction = JSON.parse(body.buffer.toString('utf8'))
        if (rawAction?.operation === 'texture' && rawAction?.request?.action === 'bind') {
          json(400, { ok: false, code: 'TEXTURE_BIND_UNAVAILABLE', error: '贴图专用工作台不提供「绑定到物品」；绑定会修改物品定义，请使用完整版。' }); return
        }
        const parsed = textureWorkbenchActionSchema.safeParse(rawAction)
        if (!parsed.success) { json(400, { ok: false, code: 'INVALID_ARGUMENT', error: parsed.error.message }); return }
        const action = parsed.data
        let value: unknown
        switch (action.operation) {
          case 'project':
            value = { ok: true, project: inspectFabricProject(assertAllowedProject(action.projectPath)) }; break
          case 'native_textures':
            value = listNativeTextures(assertAllowedProject(action.projectPath)); break
          case 'native_texture_read':
            value = readNativeTexture(assertAllowedProject(action.projectPath), action.texturePath); break
          case 'native_texture_save':
            value = saveNativeTexture({
              projectPath: assertAllowedProject(action.projectPath), texturePath: action.texturePath,
              width: action.width, height: action.height, pixelsBase64: action.pixelsBase64,
              pngBase64: action.pngBase64, expectedRevision: action.expectedRevision
            }); break
          case 'texture': {
            const root = assertAllowedProject(action.request.projectPath)
            value = textureWorkspace(paths, { ...action.request, projectPath: root }, { uploadRoot: path.join(paths.dataRoot, 'texture-workbench', 'uploads') }); break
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
        json(cause instanceof SyntaxError ? 400 : 200, {
          ok: false,
          code,
          error: cause instanceof Error ? cause.message : String(cause)
        })
      }
    } catch (cause) {
      sendJson(response, 500, { ok: false, code: 'INTERNAL_ERROR', error: String(cause) })
    }
  })
  server.requestTimeout = 180_000
  server.headersTimeout = 15_000

  const listen = (value: number) => new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error)
    server.once('error', onError)
    server.listen(value, '127.0.0.1', () => {
      server.removeListener('error', onError)
      const addr = server.address()
      if (addr && typeof addr !== 'string') {
        port = addr.port
        origin = `http://127.0.0.1:${port}`
      }
      resolve()
    })
  })
  const candidates = [...(options.preferredPorts ?? []), 0]
  let lastError: unknown
  for (const candidate of candidates) {
    try { await listen(candidate); break } catch (cause) {
      lastError = cause
      if ((cause as { code?: string })?.code !== 'EADDRINUSE') throw cause
    }
  }
  const address = server.address()
  if (!address || typeof address === 'string') { server.close(); throw lastError ?? new Error('TEXTURE_WORKBENCH_LISTEN_FAILED') }
  port = address.port
  origin = `http://127.0.0.1:${port}`

  const closed = new Promise<void>((resolve) => server.once('close', () => resolve()))
  return {
    url: `${origin}/`,
    origin,
    port,
    urlFor(projectPath: string) {
      const resolved = path.resolve(projectPath)
      allowedProjects.add(resolved)
      const hash = new URLSearchParams({ token, project: resolved, backendId, sessionId })
      return `${origin}/#${hash.toString()}`
    },
    async close() {
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
    closed
  }
}
