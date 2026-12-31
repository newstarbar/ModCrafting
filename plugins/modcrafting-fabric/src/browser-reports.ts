import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { isWithinDir, sameDir } from './http-utils.ts'

export interface MediaShotItem {
  id: string
  label: string
  path: string
  source: string
  mtimeMs: number
  sizeBytes: number
  isSequence?: boolean
  frames?: string[]
  captureMode?: string
  /** Observer witness camera used for this frames sequence (absent on ticks/live captures). */
  view?: 'main' | 'follow' | 'topdown'
  keyFrames?: string[]
  metricsPath?: string
  framesJsonPath?: string
  captureMeta?: { durationMs?: number; frameCount?: number; avgFps?: number; droppedFrames?: number; format?: string; scale?: number }
}

export interface SessionArtifactScope {
  sessionId: string
  projectPath?: string
  workspacePath?: string
  instances: ReadonlyArray<{ instanceId: string; gameDirectory?: string }>
  jobs: ReadonlyArray<{ result?: unknown }>
}

function readSequenceCapture(full: string): Record<string, unknown> | undefined {
  try { return JSON.parse(readFileSync(path.join(full, 'capture.json'), 'utf8')) as Record<string, unknown> } catch { return undefined }
}

export function collectMediaShots(dir: string, source: 'docs' | 'runtime', out: MediaShotItem[], max = 80): void {
  if (!existsSync(dir) || out.length >= max) return
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= max) return
      const full = path.join(dir, entry.name)
      if (entry.isDirectory() && entry.name.startsWith('seq-')) {
        const sheet = path.join(full, 'contact-sheet.png')
        const frames = readdirSync(full).filter((f) => /^frame-\d+\.(png|jpe?g)$/i.test(f)).sort().map((f) => path.join(full, f))
        const capture = readSequenceCapture(full)
        const captureMode = typeof capture?.mode === 'string' ? capture.mode : undefined
        const keyFrames = Array.isArray(capture?.keyFrames)
          ? (capture.keyFrames as Array<Record<string, unknown>>)
              .map((row) => (typeof row?.file === 'string' ? path.join(full, row.file) : path.join(full, path.basename(String(row?.relativePath ?? '')))))
              .filter((file) => existsSync(file))
          : []
        const metricsPath = existsSync(path.join(full, 'metrics.json')) ? path.join(full, 'metrics.json') : undefined
        const framesJsonPath = existsSync(path.join(full, 'frames.json')) ? path.join(full, 'frames.json') : undefined
        const captureObj = capture?.capture && typeof capture.capture === 'object' ? capture.capture as Record<string, unknown> : undefined
        const rawView = typeof capture?.view === 'string' ? capture.view : typeof captureObj?.view === 'string' ? captureObj.view : undefined
        const view = rawView === 'main' || rawView === 'follow' || rawView === 'topdown' ? rawView : undefined
        const captureMeta = capture ? {
          ...(typeof capture.durationMs === 'number' ? { durationMs: capture.durationMs } : {}),
          ...(typeof capture.frameCount === 'number' ? { frameCount: capture.frameCount } : {}),
          ...(typeof captureObj?.avgFps === 'number' ? { avgFps: captureObj.avgFps } : {}),
          ...(typeof captureObj?.droppedFrames === 'number' ? { droppedFrames: captureObj.droppedFrames } : {}),
          ...(typeof captureObj?.format === 'string' ? { format: captureObj.format } : {}),
          ...(typeof captureObj?.scale === 'number' ? { scale: captureObj.scale } : {})
        } : undefined
        const cover = existsSync(sheet) ? sheet : frames[0]
        if (cover) {
          const st = statSync(cover)
          const modeLabel = captureMode === 'ticks' ? '按 tick' : captureMode === 'frames' ? '全帧' : captureMode === 'live' ? '间隔' : ''
          out.push({
            id: `${source}:${entry.name}`,
            label: `帧序列 ${entry.name} (${frames.length} 帧${modeLabel ? ` · ${modeLabel}` : ''})`,
            path: cover, source, mtimeMs: st.mtimeMs, sizeBytes: st.size, isSequence: true, frames,
            ...(captureMode ? { captureMode } : {}),
            ...(view ? { view } : {}),
            ...(keyFrames.length > 0 ? { keyFrames } : {}),
            ...(metricsPath ? { metricsPath } : {}),
            ...(framesJsonPath ? { framesJsonPath } : {}),
            ...(captureMeta ? { captureMeta } : {})
          })
        }
      } else if (entry.isFile() && /\.(png|jpg|jpeg|webp)$/i.test(entry.name)) {
        const st = statSync(full)
        out.push({ id: `${source}:${entry.name}`, label: entry.name, path: full, source, mtimeMs: st.mtimeMs, sizeBytes: st.size })
      }
    }
  } catch { /* ignore unreadable dirs */ }
}

function planReportBelongsToSession(
  data: { sessionId?: unknown; projectPath?: unknown },
  session: SessionArtifactScope,
  projectRoot?: string
): boolean {
  if (typeof data.sessionId === 'string' && data.sessionId === session.sessionId) return true
  const reportProject = typeof data.projectPath === 'string' && data.projectPath ? data.projectPath : undefined
  if (!reportProject) return !session.projectPath && !session.workspacePath && !projectRoot
  const roots = [projectRoot, session.projectPath, session.workspacePath].filter((v): v is string => Boolean(v))
  if (roots.length === 0) return false
  return roots.some((root) => sameDir(root, reportProject) || isWithinDir(root, reportProject))
}

/**
 * Compute filesystem roots strictly belonging to the given session so neither
 * `/api/media` nor `report_file` can read another session's reports or captures.
 */
export function sessionAllowedArtifactRoots(
  reportsRoot: string,
  session: SessionArtifactScope,
  options: { includeProjectRoots?: boolean } = {}
): string[] {
  const roots = new Set<string>()
  roots.add(path.join(reportsRoot, session.sessionId))
  // Process reel artifacts (build snapshots etc.) live beside reports in the data root.
  roots.add(path.join(path.dirname(reportsRoot), 'films', session.sessionId))
  for (const job of session.jobs) {
    const rec = job.result && typeof job.result === 'object' ? job.result as Record<string, unknown> : undefined
    if (typeof rec?.reportPath === 'string' && rec.reportPath) {
      const dir = path.dirname(path.resolve(rec.reportPath))
      if (isWithinDir(reportsRoot, dir)) roots.add(dir)
    }
  }
  if (existsSync(reportsRoot)) {
    try {
      for (const entry of readdirSync(reportsRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || !entry.name.startsWith('plan-')) continue
        const planDir = path.join(reportsRoot, entry.name)
        const reportJson = path.join(planDir, 'report.json')
        if (!existsSync(reportJson)) continue
        try {
          const data = JSON.parse(readFileSync(reportJson, 'utf8')) as { sessionId?: unknown; projectPath?: unknown }
          if (planReportBelongsToSession(data, session)) roots.add(planDir)
        } catch { /* ignore malformed */ }
      }
    } catch { /* ignore */ }
  }
  if (options.includeProjectRoots) {
    if (session.projectPath) roots.add(session.projectPath)
    if (session.workspacePath) roots.add(session.workspacePath)
  }
  for (const inst of session.instances) {
    if (inst.gameDirectory) roots.add(inst.gameDirectory)
  }
  return [...roots]
}

export function buildReportsCatalog(
  reportsRoot: string,
  session: SessionArtifactScope,
  projectRoot?: string
) {
  const shots: MediaShotItem[] = []
  if (projectRoot) {
    collectMediaShots(path.join(projectRoot, 'docs', 'screenshots'), 'docs', shots)
    collectMediaShots(path.join(projectRoot, 'screenshots'), 'docs', shots)
  }
  const crashReports: Array<{ id: string; name: string; path: string; mtimeMs: number; sizeBytes: number }> = []
  const seenDirs = new Set<string>()
  for (const inst of session.instances) {
    if (!inst.gameDirectory || seenDirs.has(inst.gameDirectory)) continue
    seenDirs.add(inst.gameDirectory)
    collectMediaShots(path.join(inst.gameDirectory, 'modcrafting-shots'), 'runtime', shots)
    const crashDir = path.join(inst.gameDirectory, 'crash-reports')
    if (existsSync(crashDir)) {
      try {
        for (const entry of readdirSync(crashDir, { withFileTypes: true })) {
          if (!entry.isFile() || !entry.name.endsWith('.txt')) continue
          const full = path.join(crashDir, entry.name)
          const st = statSync(full)
          crashReports.push({ id: `${inst.instanceId}:${entry.name}`, name: entry.name, path: full, mtimeMs: st.mtimeMs, sizeBytes: st.size })
        }
      } catch { /* ignore */ }
    }
  }
  shots.sort((a, b) => b.mtimeMs - a.mtimeMs)
  crashReports.sort((a, b) => b.mtimeMs - a.mtimeMs)

  const planReports: Array<{ planId: string; name: string; verdict: string; createdAt: string; path: string; stepsCount: number }> = []
  if (existsSync(reportsRoot)) {
    try {
      for (const entry of readdirSync(reportsRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || !entry.name.startsWith('plan-')) continue
        const reportJson = path.join(reportsRoot, entry.name, 'report.json')
        if (!existsSync(reportJson)) continue
        try {
          const data = JSON.parse(readFileSync(reportJson, 'utf8')) as {
            planId?: string; name?: string; verdict?: string; createdAt?: string; steps?: unknown[]; sessionId?: unknown; projectPath?: unknown
          }
          if (!planReportBelongsToSession(data, session, projectRoot)) continue
          planReports.push({
            planId: data.planId || entry.name,
            name: data.name || entry.name,
            verdict: data.verdict || 'INCONCLUSIVE',
            createdAt: data.createdAt || '',
            path: reportJson,
            stepsCount: Array.isArray(data.steps) ? data.steps.length : 0
          })
        } catch { /* ignore malformed */ }
      }
    } catch { /* ignore */ }
  }
  planReports.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { ok: true, screenshots: shots.slice(0, 80), crashReports: crashReports.slice(0, 20), planReports: planReports.slice(0, 20) }
}
