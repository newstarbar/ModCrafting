import { existsSync, statSync, watch, type FSWatcher } from 'node:fs'
import path from 'node:path'

export type WatchScope = 'java' | 'assets' | 'data' | 'plan' | 'config'

export interface ProjectFsChange {
  root: string
  scope: WatchScope
  paths: string[]
  timestamp: string
}

const IGNORED_SEGMENTS = new Set(['.git', '.gradle', 'build', 'run', 'node_modules', '.idea', '.vscode', 'out', 'bin'])

export function shouldIgnore(relativePath: string): boolean {
  const normalized = relativePath.replaceAll('\\', '/')
  if (!normalized || normalized === '.' || normalized.endsWith('.tmp') || normalized.endsWith('.lock')) return true
  // Workbench-owned runtime state (sessions, captures, reports) lives under the project for
  // project-bound sessions; watching it would echo our own writes into the collaboration feed.
  if (normalized === '.modcrafting/runtime' || normalized.startsWith('.modcrafting/runtime/')) return true
  const segments = normalized.split('/')
  return segments.some((segment) => IGNORED_SEGMENTS.has(segment))
}

function classifyScope(relativePath: string): WatchScope {
  const normalized = relativePath.replaceAll('\\', '/').toLowerCase()
  if (normalized.endsWith('.java')) return 'java'
  if (normalized.includes('/assets/') || normalized.startsWith('assets/')) return 'assets'
  if (normalized.includes('/data/') || normalized.startsWith('data/')) return 'data'
  if (normalized.startsWith('.modcrafting/plan') || normalized.endsWith('plan.md') || normalized.endsWith('plan.agent.md')) return 'plan'
  return 'config'
}

/**
 * Lightweight zero-dependency debounced project file watcher.
 * Uses recursive fs.watch where supported (Windows/macOS) and falls back to
 * key subdirectories on Linux without ever keeping the Node event loop alive.
 */
export class ProjectWatcher {
  private watchers = new Map<string, FSWatcher[]>()
  private pending = new Map<string, Set<string>>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private onChange: (change: ProjectFsChange) => void
  private debounceMs: number

  constructor(onChange: (change: ProjectFsChange) => void, debounceMs = 250) {
    this.onChange = onChange
    this.debounceMs = debounceMs
  }

  watch(rootDir: string): void {
    const root = path.resolve(rootDir)
    const key = process.platform === 'win32' ? root.toLowerCase() : root
    if (this.watchers.has(key)) return
    if (!existsSync(root)) return
    try {
      if (!statSync(root).isDirectory()) return
    } catch { return }

    const active: FSWatcher[] = []
    const attach = (target: string, recursive: boolean): boolean => {
      try {
        const watcher = watch(target, { recursive, persistent: false }, (_eventType, filename) => {
          // Without a filename the event cannot be attributed or filtered (Windows recursive
          // watch emits null for some raw directory changes); reporting "." is pure noise.
          if (!filename) return
          const rel = path.relative(root, path.join(target, String(filename)))
          if (shouldIgnore(rel)) return
          this.schedule(key, root, rel.replaceAll('\\', '/'))
        })
        watcher.on('error', () => {
          try { watcher.close() } catch { /* ignore */ }
          const list = this.watchers.get(key)
          if (!list) return
          const idx = list.indexOf(watcher)
          if (idx >= 0) list.splice(idx, 1)
          if (list.length === 0) this.watchers.delete(key)
        })
        active.push(watcher)
        return true
      } catch {
        // Recursive watch can throw ENOSPC or ERR_FEATURE_UNAVAILABLE_ON_PLATFORM on older Linux kernels.
        return false
      }
    }

    if (!attach(root, true)) {
      attach(root, false)
      for (const sub of ['src', 'src/main/java', 'src/client/java', 'src/main/resources', '.modcrafting', 'config']) {
        const candidate = path.join(root, sub)
        if (existsSync(candidate)) attach(candidate, false)
      }
    }
    if (active.length > 0) this.watchers.set(key, active)
  }

  unwatch(rootDir: string): void {
    const root = path.resolve(rootDir)
    const key = process.platform === 'win32' ? root.toLowerCase() : root
    const timer = this.timers.get(key)
    if (timer) { clearTimeout(timer); this.timers.delete(key) }
    this.pending.delete(key)
    const active = this.watchers.get(key)
    if (active) {
      for (const watcher of active) { try { watcher.close() } catch { /* ignore */ } }
      this.watchers.delete(key)
    }
  }

  close(): void {
    for (const timer of this.timers.values()) clearTimeout(timer)
    this.timers.clear()
    this.pending.clear()
    for (const active of this.watchers.values()) {
      for (const watcher of active) { try { watcher.close() } catch { /* ignore */ } }
    }
    this.watchers.clear()
  }

  private schedule(key: string, root: string, relativePath: string): void {
    let bucket = this.pending.get(key)
    if (!bucket) { bucket = new Set(); this.pending.set(key, bucket) }
    if (bucket.size < 64) bucket.add(relativePath)
    const existing = this.timers.get(key)
    if (existing) clearTimeout(existing)
    const timer = setTimeout(() => {
      this.timers.delete(key)
      const paths = [...(this.pending.get(key) ?? [])]
      this.pending.delete(key)
      if (paths.length === 0) return
      const priority: WatchScope[] = ['plan', 'java', 'assets', 'data', 'config']
      const scopes = new Set(paths.map(classifyScope))
      const scope = priority.find((candidate) => scopes.has(candidate)) ?? 'config'
      try {
        this.onChange({ root, scope, paths, timestamp: new Date().toISOString() })
      } catch { /* listener errors must not crash watcher */ }
    }, this.debounceMs)
    timer.unref()
    this.timers.set(key, timer)
  }
}
