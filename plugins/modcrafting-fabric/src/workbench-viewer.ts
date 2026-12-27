import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, openSync, closeSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { FabricRuntime } from '../../../packages/modcrafting-core/src/runtime.ts'
import type { BrowserViewHandle } from './browser-server.ts'
import { launchBrowser } from './workbench.ts'

/**
 * Offline workbench viewer standby.
 *
 * The browser workbench normally shares the host-launched MCP process. When the
 * host ends that process the workbench port closes and saved run artifacts
 * (reports, screenshots, contact sheets) can no longer be viewed. This module
 * spawns a detached standby process that waits for its parent MCP process to
 * exit, then takes over the same loopback port as a read-only artifact viewer.
 */

const VIEWER_IDLE_MS_DEFAULT = 10 * 60_000
const BIND_RETRY_MS_DEFAULT = 30_000

export function processAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try { process.kill(pid, 0); return true } catch (cause) { return (cause as NodeJS.ErrnoException).code === 'EPERM' }
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve(); return }
    const timer = setTimeout(done, ms)
    function done() { signal?.removeEventListener('abort', done); clearTimeout(timer); resolve() }
    signal?.addEventListener('abort', done, { once: true })
  })
}

/** Wait until the live MCP parent pid is gone. Returns false when aborted or given an invalid pid. */
export async function waitForParentExit(
  parentPid: number,
  isAlive: (pid: number) => boolean = processAlive,
  pollMs = 500,
  signal?: AbortSignal
): Promise<boolean> {
  if (!Number.isInteger(parentPid) || parentPid <= 0 || parentPid === process.pid) return false
  for (;;) {
    if (signal?.aborted) return false
    if (!isAlive(parentPid)) return true
    await delay(pollMs, signal)
  }
}

export function viewerLockPath(dataRoot: string, port: number): string {
  return path.join(dataRoot, `workbench-viewer-${port}.lock`)
}

/** One viewer per port; returns a release callback, or undefined when another live viewer owns it. */
export function acquireViewerLock(
  dataRoot: string,
  port: number,
  pid: number,
  isAlive: (pid: number) => boolean = processAlive
): (() => void) | undefined {
  mkdirSync(dataRoot, { recursive: true })
  const lock = viewerLockPath(dataRoot, port)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const descriptor = openSync(lock, 'wx', 0o600)
      try { writeFileSync(descriptor, JSON.stringify({ pid, port, startedAt: new Date().toISOString() }), 'utf8') }
      finally { closeSync(descriptor) }
      return () => {
        try {
          const owner = JSON.parse(readFileSync(lock, 'utf8')) as { pid?: number }
          if (owner.pid === pid) unlinkSync(lock)
        } catch { /* lock already removed or replaced */ }
      }
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'EEXIST') return undefined
      let owner: { pid?: number } | undefined
      let rawText = ''
      try {
        rawText = readFileSync(lock, 'utf8')
        owner = JSON.parse(rawText) as { pid?: number }
      } catch { /* stale, corrupted, or mid-write */ }
      if (owner?.pid && isAlive(owner.pid)) return undefined
      if (!owner && !rawText.trim()) {
        // Guard against unlinking a brand-new 0-byte lock another process just opened via O_EXCL.
        try {
          if (Date.now() - statSync(lock).mtimeMs < 2000) return undefined
        } catch { /* vanished */ }
      }
      try { unlinkSync(lock) } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') return undefined
      }
    }
  }
  return undefined
}

function quoteWindowsArg(value: string): string {
  if (value && !/[\s"]/.test(value)) return value
  return `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`
}

function windowsCommandLine(execPath: string, args: readonly string[]): string {
  return [execPath, ...args].map(quoteWindowsArg).join(' ')
}

/**
 * PowerShell that creates a detached process with no visible console window.
 *
 * Win32_Process.Create runs in the WMI service, outside the MCP server's own
 * (hidden or absent) console. A console program such as node.exe started that
 * way gets a brand-new visible console window — the black window users see —
 * unless Win32_ProcessStartup asks for SW_HIDE (ShowWindow = 0).
 */
export function windowsProcessCreateScript(commandLine: string, directory: string): string {
  // PowerShell treats ASCII ' and Unicode smart single quotes as single-quoted string delimiters.
  const escape = (value: string) => value.replace(/['\u2018\u2019\u201a\u201b]/g, (quote) => `${quote}${quote}`)
  return `$ErrorActionPreference = 'Stop'; $startup = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; $created = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '${escape(commandLine)}'; CurrentDirectory = '${escape(directory)}'; ProcessStartupInformation = $startup }; if ($created.ReturnValue -ne 0) { throw "Win32_Process.Create returned $($created.ReturnValue)" }`
}

export interface SpawnViewerStandbyOptions {
  dataRoot: string
  port: number
  parentPid?: number
  /** Defaults to process.argv[1], the bundled mcp-server entry. */
  entryScript?: string
  execPath?: string
  env?: NodeJS.ProcessEnv
  /** Test hooks; production uses Win32_Process.Create on Windows and detached spawn elsewhere. */
  runWmi?: (commandLine: string, cwd: string, done: (error?: Error) => void) => void
  spawnDetached?: (execPath: string, args: string[], options: { detached: boolean; stdio: 'ignore'; env?: NodeJS.ProcessEnv; windowsHide?: boolean }) => { unref: () => void; on?: (event: string, listener: (...args: unknown[]) => void) => unknown }
}

/**
 * Launch a detached viewer standby process for this workbench origin.
 * Returns false when disabled (MODCRAFTING_WORKBENCH_STANDBY=0) or the bundle entry is unavailable.
 */
export function spawnWorkbenchViewerStandby(options: SpawnViewerStandbyOptions): boolean {
  const effectiveEnv = options.env ?? process.env
  if (effectiveEnv.MODCRAFTING_WORKBENCH_STANDBY === '0' || process.env.MODCRAFTING_WORKBENCH_STANDBY === '0') return false
  if (!Number.isInteger(options.port) || options.port <= 0) return false
  const entry = path.resolve(options.entryScript ?? process.argv[1] ?? '')
  if (!entry || !existsSync(entry)) return false
  const execPath = options.execPath ?? process.execPath
  const parentPid = options.parentPid ?? process.pid
  const args = [
    entry, '--workbench-viewer',
    `--viewer-port=${options.port}`,
    `--viewer-parent=${parentPid}`,
    `--viewer-data-root=${path.resolve(options.dataRoot)}`,
    ...(effectiveEnv.MODCRAFTING_WORKBENCH_AUTO_REOPEN === '0' ? ['--no-auto-reopen'] : []),
    ...(effectiveEnv.MODCRAFTING_WORKBENCH_ALLOW_LOCALHOST === '1' ? ['--allow-localhost'] : [])
  ]
  const spawnDetached = options.spawnDetached ?? ((command: string, commandArgs: string[], spawnOptions) => spawn(command, commandArgs, { ...spawnOptions, windowsHide: true }))
  const fallback = () => {
    try {
      const child = spawnDetached(execPath, args, { detached: true, stdio: 'ignore', env: effectiveEnv, windowsHide: true })
      child.on?.('error', () => { /* standby is best-effort */ })
      child.unref()
    } catch { /* standby is best-effort */ }
  }
  if (process.platform === 'win32') {
    const commandLine = windowsCommandLine(execPath, args)
    const cwd = path.resolve(options.dataRoot)
    const runWmi = options.runWmi ?? ((line: string, directory: string, done: (error?: Error) => void) => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', windowsProcessCreateScript(line, directory)], { windowsHide: true, timeout: 8000 }, (error) => done(error ?? undefined))
    })
    try {
      runWmi(commandLine, cwd, (error) => { if (error) fallback() })
      return true
    } catch {
      fallback()
      return true
    }
  }
  fallback()
  return true
}

export interface RunViewerStandbyOptions {
  dataRoot: string
  port: number
  parentPid: number
  runtimeFactory: () => FabricRuntime
  startViewer: (runtime: FabricRuntime, port: number, options: { viewerIdleMs?: number }) => Promise<BrowserViewHandle>
  isAlive?: (pid: number) => boolean
  pollMs?: number
  bindRetryMs?: number
  bindRetryIntervalMs?: number
  viewerIdleMs?: number
  signal?: AbortSignal
  /** Test hook; production reads MODCRAFTING_WORKBENCH_AUTO_REOPEN. */
  autoReopenEnv?: string | undefined
  /** Test hook; defaults to the system opener. */
  openBrowser?: (url: string) => Promise<void>
  /** Test hook; overrides the reconnect wait before auto-opening. */
  autoReopenWaitMs?: number
}

export type ViewerStandbyOutcome = 'closed' | 'aborted' | 'already-running' | 'port-taken' | 'failed'

/**
 * Wait for the live MCP parent to exit, then become the read-only artifact
 * viewer on the same port. Runtime creation is deferred until the parent is
 * confirmed dead so the session registry marks orphaned running jobs as
 * interrupted exactly once on takeover.
 */
export async function runWorkbenchViewerStandby(options: RunViewerStandbyOptions): Promise<ViewerStandbyOutcome> {
  if (!Number.isInteger(options.port) || options.port <= 0 || options.port > 65535) return 'failed'
  const isAlive = options.isAlive ?? processAlive
  const waited = await waitForParentExit(options.parentPid, isAlive, options.pollMs ?? 500, options.signal)
  if (!waited) return 'aborted'
  const release = acquireViewerLock(options.dataRoot, options.port, process.pid, isAlive)
  if (!release) return 'already-running'
  let runtime: FabricRuntime | undefined
  try {
    runtime = options.runtimeFactory()
    const deadline = Date.now() + (options.bindRetryMs ?? BIND_RETRY_MS_DEFAULT)
    for (;;) {
      try {
        const handle = await options.startViewer(runtime, options.port, { viewerIdleMs: options.viewerIdleMs ?? VIEWER_IDLE_MS_DEFAULT })
        const autoReopenWaitMs = options.autoReopenWaitMs ?? 8_000
        const autoReopen = !process.argv.includes('--no-auto-reopen') && (options.autoReopenEnv ?? process.env.MODCRAFTING_WORKBENCH_AUTO_REOPEN) !== '0'
        const viewerUrl = handle.url
        let openTimer: ReturnType<typeof setTimeout> | undefined
        if (autoReopen) {
          openTimer = setTimeout(() => {
            openTimer = undefined
            if (handle.hasActiveClient()) return
            void (options.openBrowser ?? launchBrowser)(viewerUrl).catch(() => {})
          }, autoReopenWaitMs)
          openTimer.unref?.()
        }
        const stop = () => {
          if (openTimer) { clearTimeout(openTimer); openTimer = undefined }
          void handle.close().catch(() => {})
        }
        process.once('SIGINT', stop)
        process.once('SIGTERM', stop)
        options.signal?.addEventListener('abort', stop, { once: true })
        if (options.signal?.aborted) stop()
        try { await handle.closed } finally {
          if (openTimer) clearTimeout(openTimer)
          process.removeListener('SIGINT', stop)
          process.removeListener('SIGTERM', stop)
          options.signal?.removeEventListener('abort', stop)
        }
        return options.signal?.aborted ? 'aborted' : 'closed'
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== 'EADDRINUSE') return 'failed'
        if (Date.now() >= deadline) return 'port-taken'
        await delay(options.bindRetryIntervalMs ?? 500, options.signal)
        if (options.signal?.aborted) return 'aborted'
      }
    }
  } catch {
    return 'failed'
  } finally {
    release()
    try { runtime?.close() } catch { /* ignore */ }
  }
}
