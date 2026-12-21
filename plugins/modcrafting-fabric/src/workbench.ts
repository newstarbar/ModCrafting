import { execFile } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { inspectFabricProject } from '../../../packages/modcrafting-core/src/node.ts'

/**
 * How the workbench URL reaches the user.
 * - `system`  launch the OS default browser (Windows / macOS / Linux)
 * - `builtin` return a hand-off the host agent can pass to its own embedded browser
 *             (e.g. WorkBuddy `present_files`). No shell, no extra process.
 * - `link`    return the URL only.
 * - `auto`    resolved from the server start-up flag, defaulting to `system`.
 */
export type WorkbenchMode = 'auto' | 'system' | 'builtin' | 'link'

export async function launchBrowser(url: string): Promise<void> {
  if (process.platform === 'win32') {
    await new Promise<void>((resolve, reject) => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$ErrorActionPreference = 'Stop'; Start-Process -FilePath $env:MODCRAFTING_BROWSER_URL"], {
        windowsHide: true, timeout: 8000, env: { ...process.env, MODCRAFTING_BROWSER_URL: url }
      }, (error) => error ? reject(error) : resolve())
    })
    return
  }
  if (process.platform === 'darwin') {
    await new Promise<void>((resolve, reject) => {
      execFile('open', [url], { timeout: 8000, windowsHide: true }, (error) => error ? reject(error) : resolve())
    })
    return
  }
  if (process.platform === 'linux') {
    await new Promise<void>((resolve, reject) => {
      execFile('xdg-open', [url], { timeout: 8000, windowsHide: true }, (error) => error ? reject(error) : resolve())
    })
    return
  }
  throw Error('当前系统不支持自动打开，请点击工作台链接。')
}

export interface OpenWorkbenchOptions {
  projectPath?: string
  view?: string
  open?: boolean
  forceOpen?: boolean
  sessionId?: string
  backendId?: string
  mode?: WorkbenchMode
  defaultMode?: Exclude<WorkbenchMode, 'auto'>
  hasActiveClient?: (sessionId: string) => boolean
  notifyNavigate?: (sessionId: string, view: string, projectPath?: string) => boolean
}

/** Always targets the same backend as the calling MCP session. Never creates another owner. */
export async function openWorkbench(
  baseUrl: string | undefined,
  options: OpenWorkbenchOptions,
  open = launchBrowser
) {
  if (!baseUrl) return { ok: false, code: 'WORKBENCH_DISABLED', message: '工作台服务已通过 --no-web 关闭；移除 --no-web 重新连接即可使用。' }
  const url = new URL(baseUrl), fragment = new URLSearchParams(url.hash.slice(1))
  let resolvedProject: string | undefined
  let workspaceKind: 'mod' | 'modpack' | 'empty' | undefined
  if (options.projectPath) {
    resolvedProject = path.resolve(options.projectPath)
    if (existsSync(resolvedProject)) {
      if (!statSync(resolvedProject).isDirectory()) {
        return { ok: false, code: 'PROJECT_UNAVAILABLE', message: 'projectPath 必须是目录路径，不能是单个文件。' }
      }
      if (existsSync(path.join(resolvedProject, 'pack.json')) || existsSync(path.join(resolvedProject, '.modcrafting', 'workspace.json'))) {
        workspaceKind = 'modpack'
      } else {
        const inspected = inspectFabricProject(resolvedProject)
        workspaceKind = inspected.valid ? 'mod' : 'empty'
      }
    } else {
      workspaceKind = 'empty'
    }
    fragment.set('project', resolvedProject)
  }
  if (!options.sessionId) throw Error('打开工作台需要任务 sessionId。')
  if (!options.backendId) throw Error('当前工作台后端标识不可用，请重新连接插件。')
  const view = options.view || (workspaceKind === 'modpack' ? 'pack' : 'overview')
  fragment.set('sessionId', options.sessionId)
  fragment.set('backendId', options.backendId)
  fragment.set('view', view)
  url.hash = fragment.toString()

  const mode: Exclude<WorkbenchMode, 'auto'> = options.mode && options.mode !== 'auto' ? options.mode : options.defaultMode ?? 'system'
  if (options.open === false || mode === 'link') {
    options.notifyNavigate?.(options.sessionId, view, resolvedProject)
    return { ok: true, browserUrl: url.href, opened: false, mode: 'link', ...(workspaceKind ? { workspaceKind } : {}), message: '工作台链接已准备好。' }
  }
  if (mode === 'builtin') {
    options.notifyNavigate?.(options.sessionId, view, resolvedProject)
    return {
      ok: true, browserUrl: url.href, opened: false, mode: 'builtin', ...(workspaceKind ? { workspaceKind } : {}),
      suggestedTool: { name: 'present_files', arguments: { files: [url.href] } },
      message: '工作台地址已就绪。请调用 present_files 在宿主内置浏览器中打开；在用户确认看到页面之前，不要说“已打开”。'
    }
  }
  // Reuse an already-connected browser tab for this session instead of spawning duplicate tabs.
  if (!options.forceOpen && options.hasActiveClient?.(options.sessionId)) {
    options.notifyNavigate?.(options.sessionId, view, resolvedProject)
    return {
      ok: true, browserUrl: url.href, opened: true, reusedTab: true, mode: 'system', ...(workspaceKind ? { workspaceKind } : {}),
      message: '工作台已处于打开状态，已直接在原标签页切换到目标视图。', visibilityConfirmed: true
    }
  }
  try {
    await open(url.href)
    return { ok: true, browserUrl: url.href, opened: true, reusedTab: false, mode: 'system', ...(workspaceKind ? { workspaceKind } : {}), message: '已请求系统浏览器打开工作台；请在浏览器中查看。', visibilityConfirmed: false }
  } catch {
    return { ok: true, browserUrl: url.href, opened: false, reusedTab: false, mode: 'system', code: 'BROWSER_OPEN_FAILED', ...(workspaceKind ? { workspaceKind } : {}), message: '浏览器未能自动打开，请点击此工作台链接。' }
  }
}
