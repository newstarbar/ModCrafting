/** Shared browser workbench utilities: storage safety, novice-friendly error formatting, and input guards. */

export function safeSessionGet(key: string): string {
  try {
    return window.sessionStorage.getItem(key) || ''
  } catch {
    return ''
  }
}

export function safeSessionSet(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value)
  } catch {
    /* sandboxed iframe, private mode, or storage quota exceeded */
  }
}

export function safeSessionRemove(key: string): void {
  try {
    window.sessionStorage.removeItem(key)
  } catch {
    /* sandboxed iframe or private mode */
  }
}

export function safeLocalGet(key: string): string {
  try {
    return window.localStorage.getItem(key) || ''
  } catch {
    return ''
  }
}

export function safeLocalSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    /* sandboxed iframe, private mode, or storage quota exceeded */
  }
}

export function safeReadStored(key: string): string {
  return safeSessionGet(key) || safeLocalGet(key) || ''
}

export function safeWriteStored(key: string, value: string): void {
  if (!value) return
  safeSessionSet(key, value)
  safeLocalSet(key, value)
}

export function isAbortError(cause: unknown): boolean {
  return (cause instanceof DOMException && cause.name === 'AbortError')
    || (cause instanceof Error && cause.name === 'AbortError')
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return Boolean(target.closest('[contenteditable="true"]'))
}

const ERROR_CODE_GUIDANCE: Record<string, string> = {
  BACKEND_MISMATCH: '工作台后端已重启或切换，请刷新页面或重新从 AI 宿主打开工作台链接。',
  SESSION_ENDED: '当前任务会话已结束（只读模式），无法修改。请在顶部切换到进行中的会话，或让 AI 开启新会话。',
  SESSION_REQUIRED: '当前会话尚未关联或已失效，请稍候自动重连或刷新页面。',
  SESSION_NOT_OWNED: '当前会话归属于其他运行实例，无法在此处修改。请切换回当前实例的会话。',
  VIEWER_READONLY: '当前处于离线只读回看模式，仅支持查看历史报告与记录；请重新启动工作台继续编辑。',
  MANUAL_TAKEOVER_ACTIVE: '你当前正在手动接管游戏，自动化操作已暂停；请点击「交还 AI」或在游戏中按 F9 后重试。',
  REVISION_CONFLICT: '磁盘文件已被 AI 或外部工具更新（版本冲突），请先刷新最新内容后再保存，以免覆盖改动。',
  TEXTURE_CONFLICT: '贴图文件在磁盘上已被更新（版本冲突），请先刷新贴图后再保存。',
  PLAN_CONFLICT: '规划文档已被外部更新（版本冲突），请先重新加载最新方案后再提交。',
  QUEST_CONFLICT: '任务书文件已被外部更新（版本冲突），请先刷新后再保存。',
  PROJECT_UNAVAILABLE: '当前目录不是有效的 Fabric 模组工程，请先在「总览」选择包含 fabric.mod.json 的工程目录。',
  PROJECT_INVALID: '当前工程结构不完整，请先检查 fabric.mod.json 与 Gradle 配置。',
  GAME_NOT_READY: 'Minecraft 测试世界尚未就绪，请先在「实机运行」启动客户端并等待状态变为「专用测试世界已就绪」。',
  BRIDGE_NOT_READY: '游戏内 Observer 桥接尚未连通，请等待客户端启动完成。',
  INVALID_JSON: '输入内容不是有效的 JSON 格式，请检查括号、引号和逗号后重试。',
  UNAUTHORIZED: '工作台访问令牌无效或已过期，请重新从 AI 宿主打开工作台链接。',
  PAYLOAD_TOO_LARGE: '提交的数据体积超过上限，请精简后再试。'
}

/**
 * Translate raw backend/network errors into clear, actionable Chinese guidance
 * ("what happened + what to do next") while keeping technical context brief.
 */
export function formatUiError(cause: unknown): string {
  if (isAbortError(cause)) return ''
  const raw = (cause instanceof Error ? cause.message : String(cause ?? '')).trim()
  if (!raw) return '操作未能完成，请稍后重试。'
  if (/Failed to fetch|NetworkError|Load failed|ERR_CONNECTION/i.test(raw)) {
    return '无法连接到本地工作台服务，服务可能正在重启或已退出；请等待自动重连或重新打开工作台。'
  }
  const match = raw.match(/^([A-Z][A-Z0-9_]{2,})(?::\s*([\s\S]*))?$/)
  if (match) {
    const [, code, detail = ''] = match
    const guidance = ERROR_CODE_GUIDANCE[code]
    const cleanDetail = detail.trim()
    if (guidance) {
      return cleanDetail && cleanDetail.length <= 160 && !guidance.includes(cleanDetail)
        ? `${guidance}（详情：${cleanDetail}）`
        : guidance
    }
    return cleanDetail ? `${cleanDetail}（${code}）` : `操作失败（${code}），请稍后重试。`
  }
  return raw.replace(/^Error:\s*/, '')
}
