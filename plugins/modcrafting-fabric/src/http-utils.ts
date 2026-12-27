import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export const MEDIA_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav'
}

export function tokenMatches(suppliedRaw: string, expectedToken: string): boolean {
  const supplied = Buffer.from(suppliedRaw)
  const expected = Buffer.from(expectedToken)
  return supplied.length === expected.length && timingSafeEqual(supplied, expected)
}

/**
 * Atomically load or create a stable per-dataRoot 32-byte hex key using O_EXCL (`wx`)
 * so concurrent server startups never overwrite each other's auth token.
 */
export function loadOrCreateAuthToken(dataRoot: string, keyFileName = 'workbench-auth.key'): string {
  try {
    mkdirSync(dataRoot, { recursive: true })
    const keyFile = path.join(dataRoot, keyFileName)
    const readValid = (): string | undefined => {
      try {
        const existing = readFileSync(keyFile, 'utf8').trim()
        return /^[0-9a-f]{64}$/i.test(existing) ? existing : undefined
      } catch {
        return undefined
      }
    }
    const existing = readValid()
    if (existing) return existing

    const generated = randomBytes(32).toString('hex')
    try {
      const fd = openSync(keyFile, 'wx', 0o600)
      try {
        writeFileSync(fd, `${generated}\n`, 'utf8')
      } finally {
        closeSync(fd)
      }
      return generated
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException)?.code === 'EEXIST') {
        const raced = readValid()
        if (raced) return raced
        // File exists but is corrupted or empty — replace atomically via unique temp file.
        const tmp = `${keyFile}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
        try {
          writeFileSync(tmp, `${generated}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
          renameSync(tmp, keyFile)
          return generated
        } catch {
          try { unlinkSync(tmp) } catch { /* ignore */ }
        }
      }
      return readValid() ?? generated
    }
  } catch {
    return randomBytes(32).toString('hex')
  }
}

export function sameDir(left?: string, right?: string): boolean {
  if (!left || !right) return false
  const a = path.resolve(left).replaceAll('\\', '/')
  const b = path.resolve(right).replaceAll('\\', '/')
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

export function isInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target))
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel)
}

export function isWithinDir(root: string, candidate: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(candidate))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * Validate the HTTP `Host` header against this server's bound loopback origin.
 * When `allowLocalhost` is enabled, only `localhost:<port>` on the exact bound port is permitted.
 */
export function isHostAllowed(host: string | undefined, origin: string, allowLocalhost: boolean): boolean {
  if (!host || !origin) return false
  const own = origin.slice('http://'.length)
  if (host === own) return true
  if (!allowLocalhost) return false
  const port = own.split(':')[1]
  return Boolean(port) && host === `localhost:${port}`
}

/**
 * Validate the HTTP `Origin` header (absent for same-origin/non-CORS GETs).
 * When `allowLocalhost` is enabled, only `http://localhost:<port>` on the exact bound port is permitted.
 */
export function isOriginAllowed(value: string | undefined, origin: string, allowLocalhost: boolean): boolean {
  if (!value) return true
  if (!origin) return false
  if (value === origin) return true
  if (!allowLocalhost) return false
  const port = origin.slice('http://'.length).split(':')[1]
  return Boolean(port) && value === `http://localhost:${port}`
}

export function safeParseUrl(rawUrl: string | undefined, origin: string): URL | undefined {
  try {
    return new URL(rawUrl || '/', origin || 'http://127.0.0.1')
  } catch {
    return undefined
  }
}

export function sendJson(response: ServerResponse, status: number, value: unknown): void {
  if (response.writableEnded || response.destroyed) return
  if (!response.headersSent) {
    response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  }
  response.end(JSON.stringify(value))
}

export type ReadBodyResult =
  | { ok: true; buffer: Buffer }
  | { ok: false; tooLarge: true }

export async function readRequestBody(request: IncomingMessage, maxBytes: number): Promise<ReadBodyResult> {
  const parts: Buffer[] = []
  let length = 0
  for await (const part of request) {
    const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part)
    length += chunk.length
    if (length > maxBytes) {
      request.resume()
      return { ok: false, tooLarge: true }
    }
    parts.push(chunk)
  }
  return { ok: true, buffer: Buffer.concat(parts) }
}

export function sendRangeFile(request: IncomingMessage, response: ServerResponse, bytes: Buffer, mime: string): void {
  const total = bytes.length
  const rangeHeader = request.headers.range
  if (rangeHeader) {
    if (total === 0) {
      response.writeHead(416, { 'content-range': 'bytes */0' })
      response.end()
      return
    }
    const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim())
    if (!match) {
      response.writeHead(416, { 'content-range': `bytes */${total}` })
      response.end()
      return
    }
    const start = Number(match[1])
    const requestedEnd = match[2] ? Number(match[2]) : total - 1
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(requestedEnd) || start >= total || start > requestedEnd) {
      response.writeHead(416, { 'content-range': `bytes */${total}` })
      response.end()
      return
    }
    const end = Math.min(total - 1, requestedEnd)
    const chunk = bytes.subarray(start, end + 1)
    response.writeHead(206, {
      'content-type': mime,
      'accept-ranges': 'bytes',
      'content-range': `bytes ${start}-${end}/${total}`,
      'content-length': String(chunk.length)
    })
    response.end(chunk)
    return
  }
  response.writeHead(200, {
    'content-type': mime,
    'accept-ranges': 'bytes',
    'content-length': String(total)
  })
  response.end(bytes)
}

export function writeWorkbenchState(
  dataRoot: string,
  payload: { origin: string; port: number; backendId: string; pid: number; startedAt: string }
): void {
  try {
    mkdirSync(dataRoot, { recursive: true })
    const file = path.join(dataRoot, 'workbench-state.json')
    const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
  } catch { /* non-fatal metadata file */ }
}

export function clearWorkbenchState(dataRoot: string, backendId: string): void {
  try {
    const file = path.join(dataRoot, 'workbench-state.json')
    if (!existsSync(file)) return
    const current = JSON.parse(readFileSync(file, 'utf8')) as { backendId?: string }
    if (current.backendId === backendId) unlinkSync(file)
  } catch { /* ignore cleanup races */ }
}
