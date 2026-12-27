import { useState, type ReactNode } from 'react'
import type { UserFeedbackItem, WorkspaceMemberState } from '../../../modcrafting-core/src/contracts.ts'
import { isPanelId, type PanelId } from '../../../modcrafting-core/src/panels.ts'
import { IconCheck, IconCopy, IconSend, IconTrash, IconX, PanelIcon } from '../Icon.tsx'
import { formatUiError } from '../ui-utils.ts'
import { legacyPanels, PANEL_META, panelGroups, panelLabel } from './registry.ts'

export interface WorkbenchContext {
  kind: 'mod' | 'modpack' | undefined
  targetId: string
  workspacePath: string
  phase: string
  jobCount: number
  runningJobs: number
  failedJobs: number
  readOnly: boolean
  recommended: readonly string[]
  dirtyPanels?: ReadonlySet<string>
  members?: readonly WorkspaceMemberState[]
  activeMemberId?: string
  onSelectMember?: (memberId: string) => void
  onSwitchWorkspaceMode?: (kind: 'mod' | 'modpack') => void
  pendingFeedback?: readonly UserFeedbackItem[]
  onQuickFeedback?: (summary: string, panel: PanelId) => Promise<void>
  onDeleteFeedback?: (id: string) => Promise<void>
  onAckFeedback?: (ids?: string[]) => Promise<void>
  openPlanComments?: number
}

const MEMBER_ROLE_LABELS: Record<WorkspaceMemberState['role'], string> = {
  owned: '自有工程',
  baseline: '通用底座',
  dependency: '依赖',
  bridge: '桥接工程'
}

const FEEDBACK_KIND_LABELS: Record<string, string> = {
  plan_approved: '规划批准',
  plan_comment: '规划批注',
  issue_pin: '问题标注',
  asset_edited: '资产修改',
  config_changed: '配置变更'
}

/**
 * Clean 2-column Studio Shell (Slim Nav + Full-Width Fluid Main) + toggleable
 * Right-Side AI Collaboration Drawer. Eliminates the cramped permanent middle rail
 * and keeps every studio spacious on 1280px–1920px+ viewports.
 */
export function WorkbenchShell({
  active,
  context,
  header,
  banners,
  drawerOpen,
  onCloseDrawer,
  onNavigate,
  children
}: {
  active: PanelId
  context: WorkbenchContext
  header: ReactNode
  banners?: ReactNode
  drawerOpen: boolean
  onCloseDrawer: () => void
  onNavigate: (id: PanelId) => void
  children: ReactNode
}) {
  const primaryGroups = panelGroups(context.kind, { includeLegacy: false })
  const auxPanels = legacyPanels(context.kind)
  const meta = PANEL_META[active]
  const recommendations = context.recommended.filter(isPanelId)
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const [sentHint, setSentHint] = useState('')
  const [sentError, setSentError] = useState('')
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const unreadFeedback = (context.pendingFeedback ?? []).filter((item) => !item.acknowledgedAt)
  const isAuxActive = auxPanels.some((p) => p.id === active)

  async function sendQuickNote() {
    const text = note.trim()
    if (!text || !context.onQuickFeedback) return
    setSending(true); setSentHint(''); setSentError('')
    try {
      await context.onQuickFeedback(text, active)
      setNote('')
      setSentHint('已加入待处理队列，AI 下一轮 MCP 调用会自动读取。')
    } catch (cause) {
      setSentError(formatUiError(cause))
    } finally {
      setSending(false)
    }
  }

  async function copyWakeupPrompt() {
    const lines = unreadFeedback.map((item, idx) =>
      `${idx + 1}. [${FEEDBACK_KIND_LABELS[item.kind] ?? item.kind}/${panelLabel(item.panel)}${item.targetPath ? ` · ${item.targetPath}` : ''}] ${item.summary}${item.detail && item.detail !== item.summary ? `（${item.detail}）` : ''}`
    )
    const prompt = unreadFeedback.length > 0
      ? `请先读取并处理我在 ModCrafting 浏览器工作台提交的 ${unreadFeedback.length} 条反馈：\n${lines.join('\n')}`
      : `请读取 ModCrafting 工作台当前状态（${context.workspacePath || '当前目录'}）并继续下一步。`
    try {
      await navigator.clipboard.writeText(prompt)
      setCopiedPrompt(true)
      setTimeout(() => setCopiedPrompt(false), 2000)
    } catch { /* ignore */ }
  }

  return <>
    {header}
    {banners}
    <div className={`workbench-shell${drawerOpen ? ' with-drawer' : ''}`}>
      <aside className="workbench-sidebar" aria-label="工作区导航">
        {context.kind === 'modpack' && context.members && context.members.length > 1 && (
          <div className="sidebar-member-box">
            <label>
              <span>成员工程</span>
              <select
                aria-label="成员工程"
                value={context.activeMemberId ?? context.members[0]?.memberId ?? ''}
                disabled={context.readOnly || !context.onSelectMember}
                onChange={(event) => { const next = event.target.value; if (next) context.onSelectMember?.(next) }}
              >
                {context.members.map((member) => <option key={member.memberId} value={member.memberId}>
                  {member.memberId} · {MEMBER_ROLE_LABELS[member.role] ?? member.role}
                </option>)}
              </select>
            </label>
          </div>
        )}

        {primaryGroups.map((group) => <section className="nav-group" key={group.scope}>
          <p className="eyebrow">{group.label}</p>
          {group.entries.map(({ id, meta: entryMeta }) => {
            const badgeCount = id === 'activity'
              ? unreadFeedback.length
              : id === 'plan'
                ? (context.openPlanComments ?? 0)
                : id === 'build' && context.runningJobs > 0
                  ? context.runningJobs
                  : 0
            const isDirty = Boolean(context.dirtyPanels?.has(id))
            return (
              <button
                key={id}
                type="button"
                title={entryMeta.hint}
                aria-current={active === id ? 'page' : undefined}
                onClick={() => onNavigate(id)}
              >
                <span className="nav-icon" aria-hidden><PanelIcon id={id} size="sm" /></span>
                <span className="nav-label">{entryMeta.label}</span>
                {isDirty && <span className="nav-dirty-dot" title="有未保存草稿" aria-label="有未保存草稿" />}
                {badgeCount > 0 && <span className="nav-count">{badgeCount}</span>}
                {badgeCount === 0 && !isDirty && context.recommended.includes(id) && <i title="Agent 当前推荐" />}
              </button>
            )
          })}
        </section>)}

        {auxPanels.length > 0 && (
          <details className="nav-aux" open={isAuxActive}>
            <summary>扩展与模板工具</summary>
            <div className="nav-group">
              {auxPanels.map(({ id, meta: entryMeta }) => {
                const isDirty = Boolean(context.dirtyPanels?.has(id))
                return (
                  <button
                    key={id}
                    type="button"
                    title={entryMeta.hint}
                    aria-current={active === id ? 'page' : undefined}
                    onClick={() => onNavigate(id)}
                  >
                    <span className="nav-icon" aria-hidden><PanelIcon id={id} size="sm" /></span>
                    <span className="nav-label">{entryMeta.label}</span>
                    {isDirty && <span className="nav-dirty-dot" title="有未保存草稿" aria-label="有未保存草稿" />}
                  </button>
                )
              })}
            </div>
          </details>
        )}

        {context.onSwitchWorkspaceMode && !context.readOnly && (
          <div className="sidebar-mode-toggle" role="group" aria-label="工作区模式">
            <button
              type="button"
              className={context.kind !== 'modpack' ? 'active' : ''}
              onClick={() => context.onSwitchWorkspaceMode?.('mod')}
            >单模组</button>
            <button
              type="button"
              className={context.kind === 'modpack' ? 'active' : ''}
              onClick={() => context.onSwitchWorkspaceMode?.('modpack')}
            >整合包</button>
          </div>
        )}
      </aside>

      <main className="workbench-main">{children}</main>

      {drawerOpen && (
        <aside className="workbench-drawer" aria-label="AI 协作与上下文抽屉">
          <div className="drawer-head">
            <div>
              <p className="eyebrow">AI COLLABORATION</p>
              <strong>协作与反馈队列</strong>
            </div>
            <button type="button" className="icon-btn" aria-label="关闭抽屉" title="关闭抽屉 (Esc)" onClick={onCloseDrawer}><IconX size="sm" /></button>
          </div>

          <section className="context-card">
            <div className="row between">
              <p className="eyebrow">当前工作区</p>
              <span className="pill">{context.targetId || 'fabric@1.21.4'}</span>
            </div>
            <code className="context-path" title={context.workspacePath}>{context.workspacePath || '尚未关联目录'}</code>
            <div className="context-stats">
              <div><span>阶段</span><strong title={context.phase}>{context.phase || '准备就绪'}</strong></div>
              <div><span>会话任务</span><strong>{context.jobCount}</strong></div>
              <div><span>运行中</span><strong>{context.runningJobs}</strong></div>
              <div><span>失败</span><strong className={context.failedJobs > 0 ? 'tone-bad' : ''}>{context.failedJobs}</strong></div>
            </div>
            {context.readOnly && <p className="context-readonly">已结束会话 · 只读模式</p>}
          </section>

          {recommendations.length > 0 && (
            <section className="context-card">
              <p className="eyebrow">Agent 推荐跳转</p>
              <div className="context-recommended">
                {recommendations.map((id) => <button key={id} type="button" onClick={() => onNavigate(id)}>
                  <span aria-hidden><PanelIcon id={id} size="xs" /></span>{panelLabel(id)}
                </button>)}
              </div>
            </section>
          )}

          <section className="context-card context-feedback">
            <div className="row between">
              <p className="eyebrow">给 AI 发批注 · {meta.label}</p>
              {unreadFeedback.length > 0 && <span className="pill pill-accent">待读 {unreadFeedback.length}</span>}
            </div>
            {!context.readOnly && context.onQuickFeedback && (
              <div className="context-feedback-form">
                <textarea
                  rows={3}
                  value={note}
                  aria-label="给 AI 发送协作批注"
                  onChange={(event) => setNote(event.target.value)}
                  placeholder={`针对“${meta.label}”提出修改意见、视觉瑕疵或下一步要求…`}
                />
                <div className="row">
                  <button type="button" className="primary grow" disabled={sending || !note.trim()} onClick={() => void sendQuickNote()}>
                    <IconSend size="xs" />{sending ? '发送中…' : '加入 AI 队列'}
                  </button>
                </div>
                {sentHint && <small className="tone-ok">{sentHint}</small>}
                {sentError && <small className="tone-bad" role="alert">{sentError}</small>}
              </div>
            )}

            <div className="row between" style={{ marginTop: 10 }}>
              <small className="muted">若 AI 当前空闲未调用工具，可一键复制唤醒：</small>
            </div>
            <button type="button" className="drawer-copy-btn" onClick={() => void copyWakeupPrompt()}>
              {copiedPrompt ? <><IconCheck size="xs" />已复制，可直接粘贴到对话</> : <><IconCopy size="xs" />复制反馈清单唤醒 AI</>}
            </button>

            {unreadFeedback.length > 0 ? (
              <ul className="context-feedback-list">
                {unreadFeedback.slice().reverse().map((item) => (
                  <li key={item.id}>
                    <div className="row between">
                      <span className="pill">{FEEDBACK_KIND_LABELS[item.kind] ?? item.kind} · {panelLabel(item.panel)}</span>
                      {!context.readOnly && context.onDeleteFeedback && (
                        <button type="button" className="icon-btn-tiny" aria-label="撤回此条反馈" title="撤回此条反馈" onClick={() => void context.onDeleteFeedback?.(item.id)}>
                          <IconTrash size="xs" />
                        </button>
                      )}
                    </div>
                    <p>{item.summary}</p>
                    {item.targetPath && <small className="muted"><code>{item.targetPath}</code></small>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>当前没有未读反馈；你在规划、贴图、模型、报告中的标注都会汇聚于此。</p>
            )}

            <button type="button" className="drawer-link-btn" onClick={() => { onNavigate('activity'); onCloseDrawer() }}>
              打开完整协作中心 →
            </button>
          </section>
        </aside>
      )}
    </div>

    <nav className="mobile-nav" aria-label="移动端工作区导航">
      <label>当前模块<select value={active} onChange={(event) => { const next = event.target.value; if (isPanelId(next)) onNavigate(next) }}>
        {panelGroups(context.kind, { includeLegacy: true }).map((group) => <optgroup key={group.scope} label={group.label}>
          {group.entries.map(({ id, meta: entryMeta }) => <option key={id} value={id}>{entryMeta.label}</option>)}
        </optgroup>)}
      </select></label>
    </nav>
    <footer className="workbench-footer">ModCrafting Studio · SSE 实时同步 · 规划/资产/报告按会话隔离 · Ctrl/⌘+K 快速跳转</footer>
  </>
}
