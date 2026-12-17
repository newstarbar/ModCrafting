import { createServer, type ServerResponse } from 'node:http'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import {
  CoreError, inspectFabricProject, isPng, listNativeTextures, readNativeTexture,
  resolveProjectPath, saveNativeTexture, textureEditRequestSchema, textureWorkspace,
  type RuntimePaths
} from '../../../packages/modcrafting-core/src/index.ts'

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

function tokenMatches(supplied: string, expected: string): boolean {
  const left = Buffer.from(supplied)
  const right = Buffer.from(expected)
  return left.length === right.length && timingSafeEqual(left, right)
}

/** Reuse a stable per-dataRoot key so reloads and workbench restarts keep the browser authenticated. */
function loadOrCreateAuthToken(dataRoot: string): string {
  try {
    mkdirSync(dataRoot, { recursive: true })
    const keyFile = path.join(dataRoot, 'texture-workbench-auth.key')
    if (existsSync(keyFile)) {
      const existing = readFileSync(keyFile, 'utf8').trim()
      if (/^[0-9a-f]{64}$/i.test(existing)) return existing
    }
    const generated = randomBytes(32).toString('hex')
    const temporary = `${keyFile}.${process.pid}.tmp`
    writeFileSync(temporary, `${generated}\n`, { encoding: 'utf8', mode: 0o600 })
    renameSync(temporary, keyFile)
    return generated
  } catch {
    return randomBytes(32).toString('hex')
  }
}

async function readBody(request: import('node:http').IncomingMessage, limit: number): Promise<Buffer | undefined> {
  const parts: Buffer[] = []
  let length = 0
  for await (const part of request) {
    length += part.length
    if (length > limit) return undefined
    parts.push(part)
  }
  return Buffer.concat(parts)
}

/**
 * Standalone texture-only workbench: no sessions, runtime, build or content
 * APIs exist here. It serves the texture editor and only the five texture REST
 * operations the editor needs, with writes confined to texture functions.
 */
export async function startTextureWorkbench(options: TextureWorkbenchOptions): Promise<TextureWorkbenchHandle> {
  const { paths, assets } = options
  const token = loadOrCreateAuthToken(paths.dataRoot)
  const backendId = randomUUID()
  const sessionId = randomUUID()
  let origin = ''
  let port = 0

  const server = createServer(async (request, response) => {
    const json = (status: number, value: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify(value))
    }
    response.setHeader('cache-control', 'no-store')
    response.setHeader('x-content-type-options', 'nosniff')
    response.setHeader('referrer-policy', 'no-referrer')
    response.setHeader('content-security-policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")

    const url = new URL(request.url || '/', origin || 'http://127.0.0.1')
    const allowedOrigins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`]
    const allowedHosts = new Set(allowedOrigins.map((value) => value.replace(/^http:\/\//, '')))
    if (!allowedHosts.has(request.headers.host || '') || (request.headers.origin && !allowedOrigins.includes(request.headers.origin)) || request.headers['sec-fetch-site'] === 'cross-site') {
      json(403, { ok: false, code: 'ORIGIN_FORBIDDEN', error: '请通过本地贴图工作台链接访问。' }); return
    }
    const staticAssets: Record<string, [string, string]> = {
      '/': ['text/html; charset=utf-8', assets.html],
      '/view.js': ['text/javascript; charset=utf-8', assets.js],
      '/view.css': ['text/css; charset=utf-8', assets.css]
    }
    if (request.method === 'GET' && staticAssets[url.pathname]) {
      const [type, contents] = staticAssets[url.pathname]
      response.writeHead(200, { 'content-type': type }); response.end(contents); return
    }
    const rawToken = (request.headers.authorization || '').replace(/^Bearer /, '')
    if (!tokenMatches(rawToken, token)) { json(401, { ok: false, code: 'VIEW_AUTH_REQUIRED', error: '请使用插件返回的完整贴图工作台链接。' }); return }

    try {
      if (request.method === 'POST' && url.pathname === '/api/texture-source') {
        const type = String(request.headers['content-type'] || '')
        if (!type.startsWith('image/png') && !type.startsWith('application/octet-stream')) { json(415, { ok: false, code: 'PNG_REQUIRED', error: '只接受 PNG 源图' }); return }
        const bytes = await readBody(request, 8 * 1024 * 1024)
        if (!bytes) { json(413, { ok: false, code: 'SOURCE_TOO_LARGE', error: '源图超过 8MB' }); return }
        if (!isPng(bytes)) { json(400, { ok: false, code: 'SOURCE_INVALID', error: '文件不是有效的 PNG' }); return }
        const uploadRoot = path.join(paths.dataRoot, 'texture-workbench', 'uploads')
        await mkdir(uploadRoot, { recursive: true })
        const sourceToken = randomUUID() + '.png'
        await writeFile(path.join(uploadRoot, sourceToken), bytes, { flag: 'wx' })
        json(200, { ok: true, sourceToken, size: bytes.length }); return
      }
      if (request.method !== 'POST' || url.pathname !== '/api/action') { json(404, { ok: false, code: 'NOT_FOUND' }); return }
      if (!request.headers['content-type']?.startsWith('application/json')) { json(415, { ok: false, code: 'JSON_REQUIRED' }); return }
      const body = await readBody(request, 4 * 1024 * 1024)
      if (!body) { json(413, { ok: false, code: 'REQUEST_TOO_LARGE' }); return }
      const rawAction = JSON.parse(body.toString('utf8'))
      if (rawAction?.operation === 'texture' && rawAction?.request?.action === 'bind') {
        json(400, { ok: false, code: 'TEXTURE_BIND_UNAVAILABLE', error: '贴图专用工作台不提供「绑定到物品」；绑定会修改物品定义，请使用完整版。' }); return
      }
      const parsed = textureWorkbenchActionSchema.safeParse(rawAction)
      if (!parsed.success) { json(400, { ok: false, code: 'INVALID_ARGUMENT', error: parsed.error.message }); return }
      const action = parsed.data
      let value: unknown
      switch (action.operation) {
        case 'project':
          value = { ok: true, project: inspectFabricProject(resolveProjectPath(action.projectPath)) }; break
        case 'native_textures':
          value = listNativeTextures(resolveProjectPath(action.projectPath)); break
        case 'native_texture_read':
          value = readNativeTexture(resolveProjectPath(action.projectPath), action.texturePath); break
        case 'native_texture_save':
          value = saveNativeTexture({
            projectPath: resolveProjectPath(action.projectPath), texturePath: action.texturePath,
            width: action.width, height: action.height, pixelsBase64: action.pixelsBase64,
            pngBase64: action.pngBase64, expectedRevision: action.expectedRevision
          }); break
        case 'texture':
          value = textureWorkspace(paths, action.request, { uploadRoot: path.join(paths.dataRoot, 'texture-workbench', 'uploads') }); break
      }
      json(200, value)
    } catch (cause) {
      json(cause instanceof SyntaxError ? 400 : 200, {
        ok: false,
        code: cause instanceof CoreError ? cause.code : cause instanceof SyntaxError ? 'INVALID_JSON' : 'OPERATION_FAILED',
        error: String(cause)
      })
    }
  })
  server.requestTimeout = 180_000
  server.headersTimeout = 15_000

  const listen = (value: number) => new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error)
    server.once('error', onError)
    server.listen(value, '127.0.0.1', () => { server.removeListener('error', onError); resolve() })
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
      const hash = new URLSearchParams({ token, project: path.resolve(projectPath), backendId, sessionId })
      return `${origin}/#${hash.toString()}`
    },
    async close() {
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
    closed
  }
}
