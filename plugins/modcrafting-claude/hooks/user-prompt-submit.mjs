#!/usr/bin/env node
/**
 * Claude Code UserPromptSubmit hook: record the real user prompt verbatim in
 * the session's ModCrafting process reel. Always exits 0 and never blocks the host.
 *
 * If the MCP server / workbench is not up yet (first prompt of a fresh host),
 * the prompt is dropped into `<dataRoot>/prompt-inbox` and claimed by the MCP
 * server as soon as mod_session binds the project.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import os from 'node:os'
import path from 'node:path'

function defaultDataRoot() {
  if (process.platform === 'win32') return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ModCrafting', 'fabric-plugin')
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'ModCrafting', 'fabric-plugin')
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'modcrafting', 'fabric-plugin')
}

function explicitDataRoots() {
  const argv = process.argv.slice(2)
  const flagIdx = argv.indexOf('--modcrafting-data-root')
  if (flagIdx >= 0 && typeof argv[flagIdx + 1] === 'string' && path.isAbsolute(argv[flagIdx + 1])) {
    return [path.resolve(argv[flagIdx + 1])]
  }
  return [...new Set([process.env.MODCRAFTING_DATA, process.env.CLAUDE_PLUGIN_DATA, process.env.PLUGIN_DATA]
    .filter((value) => typeof value === 'string' && value.trim() && path.isAbsolute(value))
    .map((value) => path.resolve(value)))]
}

function candidates() {
  // CLI-installed Claude MCP servers default MODCRAFTING_DATA to ~/.modcrafting/data/claude; plugin installs use defaultDataRoot().
  const list = [
    ...explicitDataRoots(),
    path.join(os.homedir(), '.modcrafting', 'data', 'claude'),
    defaultDataRoot()
  ].filter((value) => typeof value === 'string' && value.trim() && path.isAbsolute(value))
  return [...new Set(list.map((value) => path.resolve(value)))]
}

function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch (cause) { return cause?.code === 'EPERM' }
}

function samePath(left, right) {
  const norm = (value) => {
    const resolved = path.resolve(value).replaceAll('\\', '/').replace(/\/+$/, '')
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved
  }
  return norm(left) === norm(right)
}

function inside(root, candidate) {
  const rel = path.relative(path.resolve(root), path.resolve(candidate))
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel)
}

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return undefined }
}

function readStdin(timeoutMs = 900) {
  return new Promise((resolve) => {
    let raw = '', settled = false
    const done = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { process.stdin.pause() } catch { /* already closed */ }
      try { resolve(JSON.parse(raw || '{}')) } catch { resolve({}) }
    }
    const timer = setTimeout(done, timeoutMs)
    if (process.stdin.isTTY) { done(); return }
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk) => { raw += chunk; if (raw.length > 2 * 1024 * 1024) done() })
    process.stdin.on('end', done)
    process.stdin.resume()
  })
}

function chooseDataRoot(cwd) {
  // 1) Explicit env data root always wins.
  const explicit = explicitDataRoots()
  if (explicit.length > 0) {
    const root = explicit[0]
    return { root, state: readJson(path.join(root, 'workbench-state.json')) }
  }
  const list = candidates()
  // 2) Prefer a root that has an active session matching this project's cwd (covers CLI + plugin installs simultaneously).
  if (cwd) {
    for (const root of list) {
      const session = chooseSession(root, cwd)
      if (session && (samePath(session.projectPath || session.workspacePath || '', cwd) || inside(session.projectPath || session.workspacePath || root, cwd))) {
        const state = readJson(path.join(root, 'workbench-state.json'))
        return { root, state: state && alive(state.pid) ? state : undefined }
      }
    }
  }
  // 3) Live workbench server, then any root with sessions.
  for (const root of list) {
    const state = readJson(path.join(root, 'workbench-state.json'))
    if (state && alive(state.pid)) return { root, state }
  }
  for (const root of list) {
    if (existsSync(path.join(root, 'sessions'))) return { root, state: undefined }
  }
  return { root: list[0] || defaultDataRoot(), state: undefined }
}

function chooseSession(root, cwd) {
  const directory = path.join(root, 'sessions')
  if (!existsSync(directory)) return undefined
  let names = []
  try { names = readdirSync(directory).filter((name) => /^[0-9a-f-]{36}\.json$/i.test(name)) } catch { return undefined }
  const sessions = names.map((name) => readJson(path.join(directory, name))).filter((row) => row && row.status === 'active')
  sessions.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
  if (!cwd) return sessions[0]
  return sessions.find((row) => {
    const base = row.projectPath || row.workspacePath
    if (!base) return false
    return samePath(base, cwd) || inside(cwd, base) || inside(base, cwd)
  }) || sessions[0]
}

function writeInbox(root, payload) {
  try {
    const directory = path.join(root, 'prompt-inbox')
    mkdirSync(directory, { recursive: true })
    const file = path.join(directory, `${Date.now()}-${randomUUID().slice(0, 8)}.json`)
    const tmp = `${file}.tmp`
    writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8')
    renameSync(tmp, file)
  } catch { /* best-effort */ }
}

async function main() {
  const payload = await readStdin()
  const prompt = typeof payload.prompt === 'string' ? payload.prompt.trim() : ''
  if (!prompt) return
  const cwd = typeof payload.cwd === 'string' && payload.cwd.trim() ? payload.cwd.trim() : process.cwd()
  const { root, state } = chooseDataRoot(cwd)
  const inboxItem = { prompt: prompt.slice(0, 8000), cwd, hostSessionId: typeof payload.session_id === 'string' ? payload.session_id : undefined, at: new Date().toISOString() }
  const session = chooseSession(root, cwd)
  const tokenFile = path.join(root, 'workbench-auth.key')
  let token = ''
  try { token = readFileSync(tokenFile, 'utf8').trim() } catch { /* no token */ }
  if (state?.origin && state?.backendId && session?.sessionId && /^[0-9a-f]{64}$/i.test(token)) {
    try {
      const response = await fetch(`${state.origin}/api/action`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          'x-modcrafting-backend': String(state.backendId),
          'x-modcrafting-session': String(session.sessionId)
        },
        body: JSON.stringify({ operation: 'user_prompt', prompt: inboxItem.prompt }),
        signal: AbortSignal.timeout(2500)
      })
      if (response.ok) {
        const value = await response.json().catch(() => undefined)
        if (value?.ok) return
      }
    } catch { /* server not ready: fall through to inbox */ }
  }
  writeInbox(root, inboxItem)
}

let settled = false
const finish = () => {
  if (settled) return
  settled = true
  try { process.stdin.pause(); process.stdin.destroy() } catch { /* ignore */ }
  process.exitCode = 0
}
process.on('uncaughtException', finish)
process.on('unhandledRejection', finish)
const hardStop = setTimeout(finish, 4500)
hardStop.unref()
Promise.resolve().then(main).then(() => { clearTimeout(hardStop); finish() }, () => { clearTimeout(hardStop); finish() })
