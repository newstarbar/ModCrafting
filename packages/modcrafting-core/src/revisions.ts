import { createHash } from 'node:crypto'
import { lstatSync, readdirSync } from 'node:fs'
import path from 'node:path'

/**
 * Cheap workspace fingerprints for the browser's revision-aware refresh.
 *
 * These are not content hashes: the workbench polls `/api/state` every 1.8 s and
 * only needs to know "did any file this panel reads change". Path + size + mtime
 * is enough for that, keeps large resource trees affordable, and never runs on a
 * path the session does not already own. The database-style revisions used by
 * editors and pack writes remain the authority for conflict checks.
 */
export type WorkspaceRevisions = {
  /** Something a mod editor reads: Java sources and resources of the bound project. */
  project: string
  /** pack.json / pack.lock.json. */
  pack: string
  /** config/ftbquests/quests tree. */
  quest: string
  /** Workspace metadata, baseline, transform audit and outputs. */
  workspace: string
  /** Plugin-exclusive Plan Mode files: .modcrafting/plan.md, plan.agent.md, plan-meta.json. */
  plan: string
}

/** Files beyond this cap do not affect the fingerprint; documented in browser-view.md. */
const MAX_FILES = 4000

function digest(rows: readonly string[]): string {
  return createHash('sha256').update(rows.join('\n')).digest('hex')
}

function walk(directory: string, key: string, rows: string[]): void {
  if (rows.length >= MAX_FILES) return
  let names: string[]
  try { names = readdirSync(directory).sort() } catch { return }
  for (const name of names) {
    if (rows.length >= MAX_FILES) return
    const absolute = path.join(directory, name), childKey = `${key}/${name}`
    let stats
    try { stats = lstatSync(absolute) } catch { continue }
    // Symlinks are not followed: a linked directory could recurse outside the
    // workspace, and editors never write through one.
    if (stats.isSymbolicLink()) continue
    if (stats.isDirectory()) walk(absolute, childKey, rows)
    else if (stats.isFile()) rows.push(`${childKey}:${stats.size}:${stats.mtimeMs}`)
  }
}

function treeRows(root: string, relative: string, rows: string[]): void {
  const absolute = path.join(root, ...relative.split('/'))
  let stats
  try { stats = lstatSync(absolute) } catch { return }
  if (stats.isDirectory()) walk(absolute, relative, rows)
  else if (stats.isFile()) rows.push(`${relative}:${stats.size}:${stats.mtimeMs}`)
}

function fileRows(root: string, relative: string, rows: string[]): void {
  const absolute = path.join(root, ...relative.split('/'))
  let stats
  try { stats = lstatSync(absolute) } catch { return }
  if (stats.isFile()) rows.push(`${relative}:${stats.size}:${stats.mtimeMs}`)
}

function projectRows(root: string): string[] {
  const rows: string[] = []
  // Content and GUI editors generate Java as well as resources; missing folders
  // simply contribute nothing, so a fresh project is still cheap.
  for (const folder of ['src/main/resources', 'src/main/java', 'src/client/java']) treeRows(root, folder, rows)
  return rows
}

function packRows(root: string): string[] {
  const rows: string[] = []
  for (const file of ['pack.json', 'pack.lock.json']) fileRows(root, file, rows)
  return rows
}

function questRows(root: string): string[] {
  const rows: string[] = []
  treeRows(root, 'config/ftbquests/quests', rows)
  return rows
}

function workspaceRows(root: string): string[] {
  const rows: string[] = []
  for (const file of ['.modcrafting/workspace.json', '.modcrafting/baseline.json', '.modcrafting/transform-audit.jsonl']) fileRows(root, file, rows)
  treeRows(root, 'transforms', rows)
  // Saved builds feed the replay panel; without this a fresh `save` would not
  // reach the browser until the next unrelated workspace change.
  treeRows(root, '.modcrafting/builds', rows)
  return rows
}

function planRows(root: string): string[] {
  const rows: string[] = []
  for (const file of ['.modcrafting/plan.md', '.modcrafting/plan.agent.md', '.modcrafting/plan-meta.json']) fileRows(root, file, rows)
  return rows
}

/**
 * Always returns all keys when the corresponding root is known, so a panel
 * can compare `undefined` (not bound) with an empty fingerprint (bound but empty)
 * without an extra state field. Unknown roots still get a stable empty hash.
 */
export function workspaceRevisions(input: { workspacePath?: string; projectPath?: string }): WorkspaceRevisions {
  const planRoot = input.projectPath ?? input.workspacePath
  return {
    project: digest(input.projectPath ? projectRows(input.projectPath) : []),
    pack: digest(input.workspacePath ? packRows(input.workspacePath) : []),
    quest: digest(input.workspacePath ? questRows(input.workspacePath) : []),
    workspace: digest(input.workspacePath ? workspaceRows(input.workspacePath) : []),
    plan: digest(planRoot ? planRows(planRoot) : [])
  }
}
