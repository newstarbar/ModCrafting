import { useState, type ReactNode } from 'react'
import type { UserFeedbackItem, WorkspaceMemberState } from '../../../modcrafting-core/src/contracts.ts'
import { isPanelId, type PanelId } from '../../../modcrafting-core/src/panels.ts'
import { IconSend, PanelIcon } from '../Icon.tsx'
import { PANEL_META, panelGroups, panelLabel } from './registry.ts'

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
  /** Members of the bound pack; empty or absent for a single-mod workspace. */
  members?: readonly WorkspaceMemberState[]
  activeMemberId?: string
  /** Omitted when the session is read-only or still connecting. */
  onSelectMember?: (memberId: string) => void
  /** Unacknowledged human-in-the-loop items waiting for the AI to read. */
  pendingFeedback?: readonly UserFeedbackItem[]
  /** Submit a quick note/annotation from the right-hand context rail to the AI. */
  onQuickFeedback?: (summary: string, panel: PanelId) => Promise<void>
}

const KIND_LABELS: Record<'mod' | 'modpack' | 'unknown', string> = {
  mod: '单模组工作区',
  modpack: '整合包工作区',
  unknown: '未识别工作区'
}
const MEMBER_ROLE_LABELS: Record<WorkspaceMemberState['role'], string> = {
  owned: '自有工程',
  baseline: '通用底座',
  dependency: '依赖',
  bridge: '桥接工程'
}

/**
 * The workbench's one layout owner: navigation, context and content.
 *
 * Three columns are not cosmetic. Navigation answers "where can I go", the
 * context column answers "what am I inside right now" (workspace kind, target,
 * current phase, Agent recommendations, and Human-in-the-Loop feedback queue),
 * and the main column is the active Studio panel.
 */
export function WorkbenchShell({ active, context, header, banners, onNavigate, children }: {
  active: PanelId
  context: WorkbenchContext
  header: ReactNode
  banners?: ReactNode
  onNavigate: (id: PanelId) => void
  children: ReactNode
}) {
  const navigation = panelGroups(context.kind)
  const meta = PANEL_META[active]
  const recommendations = context.recommended.filter(isPanelId)
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const [sentHint, setSentHint] = useState('')
  const unreadFeedback = (context.pendingFeedback ?? []).filter((item) => !item.acknowledgedAt)

  async function sendQuickNote() {
    const text = note.trim()
    if (!text || !context.onQuickFeedback) return
    setSending(true); setSentHint('')
    try {
      await context.onQuickFeedback(text, active)
      setNote('')
      setSentHint('已推送给 AI，下一轮工具调用会自动读取。')
    } catch (cause) {
      setSentHint(String(cause))
    } finally {
      setSending(false)
    }
  }

  return <>
    {header}
    {banners}
    <div className="workbench-shell">
      <aside className="workbench-sidebar" aria-label="工作区导航">
        {navigation.map((group) => <section className="nav-group" key={group.scope}>
          <p className="eyebrow">{group.label}</p>
          {group.entries.map(({ id, meta: entryMeta }) => <button
            key={id}
            aria-current={active === id ? 'page' : undefined}
            onClick={() => onNavigate(id)}
          >
            <span className="nav-icon" aria-hidden><PanelIcon id={id} size="sm" /></span>
            <span className="nav-label">{entryMeta.label}</span>
            {context.recommended.includes(id) && <i title="Agent 当前推荐" />}
          </button>)}
        </section>)}
        <details><summary>更多说明</summary><p className="muted">源码逻辑由 AI 在宿主 IDE 中直接编写；本工作台通过 SSE 实时同步贴图、3D 模型、双语语言、构建诊断与真机验证。</p></details>
      </aside>

      <aside className="workbench-context" aria-label="工作区上下文">
        <section className="context-card">
          <p className="eyebrow">当前工作区</p>
          <strong>{KIND_LABELS[context.kind ?? 'unknown']}</strong>
          <span className="context-target">{context.targetId || '未选择目标版本'}</span>
          <code className="context-path" title={context.workspacePath}>{context.workspacePath || '尚未关联目录'}</code>
          {context.kind === 'modpack' && context.members && context.members.length > 1 && <label className="context-member">
            <span>成员工程</span>
            <select
              aria-label="成员工程"
              value={context.activeMemberId ?? context.members[0]?.memberId ?? ''}
              disabled={context.readOnly || !context.onSelectMember}
              onChange={(event) => { const next = event.target.value; if (next) context.onSelectMember?.(next) }}
            >
              {context.members.map((member) => <option key={member.memberId} value={member.memberId}>
                {member.memberId} · {MEMBER_ROLE_LABELS[member.role] ?? member.role}{member.modId ? ` · ${member.modId}` : ''}
              </option>)}
            </select>
          </label>}
        </section>

        <section className="context-card">
          <p className="eyebrow">当前面板</p>
          <strong className="context-panel-title"><PanelIcon id={active} size="sm" /> {meta.label}</strong>
          <p className="muted">{meta.hint ?? '这个面板直接读写当前会话的工作区，改动实时推送给 AI。'}</p>
        </section>

        <section className="context-card">
          <p className="eyebrow">任务状态</p>
          <div className="context-stats">
            <div><span>阶段</span><strong>{context.phase || '等待更新'}</strong></div>
            <div><span>任务</span><strong>{context.jobCount}</strong></div>
            <div><span>运行中</span><strong>{context.runningJobs}</strong></div>
            <div><span>失败</span><strong>{context.failedJobs}</strong></div>
          </div>
          {context.readOnly && <p className="context-readonly">已结束会话 · 只读</p>}
        </section>

        {recommendations.length > 0 && <section className="context-card">
          <p className="eyebrow">Agent 推荐</p>
          <div className="context-recommended">
            {recommendations.map((id) => <button key={id} onClick={() => onNavigate(id)}>
              <span aria-hidden><PanelIcon id={id} size="xs" /></span>{panelLabel(id)}
            </button>)}
          </div>
        </section>}

        <section className="context-card context-feedback">
          <div className="row between">
            <p className="eyebrow">给 AI 发批注</p>
            {unreadFeedback.length > 0 && <span className="pill pill-accent">待 AI 读取 {unreadFeedback.length}</span>}
          </div>
          {!context.readOnly && context.onQuickFeedback && (
            <div className="context-feedback-form">
              <textarea
                rows={2}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder={`针对“${meta.label}”提出修改意见或问题…`}
              />
              <button className="primary" disabled={sending || !note.trim()} onClick={() => void sendQuickNote()}>
                <IconSend size="xs" />{sending ? '发送中…' : '推送给 AI'}
              </button>
              {sentHint && <small className="tone-ok">{sentHint}</small>}
            </div>
          )}
          {unreadFeedback.length > 0 && (
            <ul className="context-feedback-list">
              {unreadFeedback.slice(-3).reverse().map((item) => (
                <li key={item.id}>
                  <span>{item.summary}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>

      <main className="workbench-main">{children}</main>
    </div>

    <nav className="mobile-nav" aria-label="移动端工作区导航">
      <label>当前模块<select value={active} onChange={(event) => { const next = event.target.value; if (isPanelId(next)) onNavigate(next) }}>
        {navigation.map((group) => <optgroup key={group.scope} label={group.label}>
          {group.entries.map(({ id, meta: entryMeta }) => <option key={id} value={id}>{entryMeta.label}</option>)}
        </optgroup>)}
      </select></label>
    </nav>
    <footer>ModCrafting Studio · SSE 实时同步 · 关闭页面不会停止本会话作业 · 报告按会话隔离</footer>
  </>
}
