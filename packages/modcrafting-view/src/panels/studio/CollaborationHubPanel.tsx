import { useEffect, useMemo, useRef, useState } from 'react'
import type { SessionEvent, SessionEventSource, UserFeedbackItem } from '../../../../modcrafting-core/src/contracts.ts'
import { isPanelId, type PanelId } from '../../../../modcrafting-core/src/panels.ts'
import { action } from '../../client.ts'
import { panelLabel } from '../../shell/registry.ts'
import { IconActivity, IconCheck, IconCopy, IconMessage, IconRefresh, IconSend, IconTrash } from '../../Icon.tsx'
import { formatUiError, isAbortError } from '../../ui-utils.ts'

const SOURCE_LABELS: Record<SessionEventSource, string> = {
  agent: 'Agent',
  browser: '浏览器',
  system: '文件监听'
}

const KIND_LABELS: Record<string, string> = {
  plan_approved: '规划批准',
  plan_comment: '规划批注',
  issue_pin: '问题标注',
  asset_edited: '资产修改',
  config_changed: '配置变更'
}

function fmtTime(value: string): string {
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleTimeString()
}

export function CollaborationHubPanel({
  events,
  feedbackRevision,
  readOnly,
  onNavigate,
  onFeedbackChanged
}: {
  events: SessionEvent[]
  feedbackRevision: number
  readOnly: boolean
  onNavigate: (panel: PanelId) => void
  onFeedbackChanged: () => void
}) {
  const [allFeedback, setAllFeedback] = useState<UserFeedbackItem[]>([])
  const [showAcked, setShowAcked] = useState(false)
  const [sourceFilter, setSourceFilter] = useState<'all' | SessionEventSource>('all')
  const [query, setQuery] = useState('')
  const [composePanel, setComposePanel] = useState<PanelId>('overview')
  const [composeTarget, setComposeTarget] = useState('')
  const [composeText, setComposeText] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const loadSeqRef = useRef(0)

  async function loadFeedback() {
    const seq = ++loadSeqRef.current
    try {
      const res = await action<{ items: UserFeedbackItem[] }>({ operation: 'feedback_list' })
      if (seq === loadSeqRef.current) setAllFeedback(res.items ?? [])
    } catch (e) { if (seq === loadSeqRef.current && !isAbortError(e)) setError(formatUiError(e)) }
  }

  useEffect(() => { void loadFeedback() }, [feedbackRevision])

  const unread = useMemo(() => allFeedback.filter((i) => !i.acknowledgedAt), [allFeedback])
  const visibleFeedback = useMemo(() => {
    const list = showAcked ? allFeedback : unread
    return [...list].reverse()
  }, [allFeedback, unread, showAcked])

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase()
    return [...events].reverse().filter((e) => {
      if (sourceFilter !== 'all' && e.source !== sourceFilter) return false
      if (q && !`${e.summary} ${e.kind} ${e.operation ?? ''}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [events, sourceFilter, query])

  async function submitFeedback() {
    const summary = composeText.trim()
    if (!summary) return
    setBusy(true); setError(''); setNotice('')
    try {
      await action({
        operation: 'feedback_add',
        kind: 'issue_pin',
        panel: composePanel,
        ...(composeTarget.trim() ? { targetPath: composeTarget.trim() } : {}),
        summary
      })
      setComposeText(''); setComposeTarget('')
      setNotice('已写入持久化反馈队列；AI 下次调用任意 ModCrafting MCP 工具会自动读取，也可点击右侧按钮复制唤醒。')
      await loadFeedback()
      onFeedbackChanged()
    } catch (e) { if (!isAbortError(e)) setError(formatUiError(e)) }
    finally { setBusy(false) }
  }

  async function ackItems(ids?: string[]) {
    setBusy(true); setError('')
    try {
      await action({ operation: 'feedback_ack', ...(ids ? { ids } : {}) })
      await loadFeedback()
      onFeedbackChanged()
    } catch (e) { if (!isAbortError(e)) setError(formatUiError(e)) }
    finally { setBusy(false) }
  }

  async function deleteItem(id: string) {
    setBusy(true); setError('')
    try {
      await action({ operation: 'feedback_delete', ids: [id] })
      await loadFeedback()
      onFeedbackChanged()
    } catch (e) { if (!isAbortError(e)) setError(formatUiError(e)) }
    finally { setBusy(false) }
  }

  async function copyWakeupPrompt() {
    const lines = unread.map((item, i) =>
      `${i + 1}. [${KIND_LABELS[item.kind] ?? item.kind}/${panelLabel(item.panel)}${item.targetPath ? ` · ${item.targetPath}` : ''}] ${item.summary}${item.detail && item.detail !== item.summary ? `：${item.detail}` : ''}`
    )
    const prompt = unread.length > 0
      ? `请处理我在 ModCrafting 工作台提交的 ${unread.length} 条待办反馈（处理后请调用 mod_session ack_feedback）：\n${lines.join('\n')}`
      : '请检查当前 ModCrafting 工作台状态并继续开发。'
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { /* ignore */ }
  }

  return (
    <div className="studio-stack">
      {/* Persistent Human-in-the-Loop Feedback Queue */}
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h2><IconMessage size="sm" /> 人机协作反馈队列</h2>
            <p className="muted">用户在工作台提交的规划批注、视觉标注与资产改动会持久化保存在当前会话中，AI 下轮 MCP 调用自动读取。</p>
          </div>
          <div className="row wrap">
            <span className="pill pill-accent">待 AI 读取 {unread.length}</span>
            <button type="button" onClick={() => setShowAcked((v) => !v)}>{showAcked ? '只看未读' : `查看全部历史 (${allFeedback.length})`}</button>
            <button type="button" onClick={() => void copyWakeupPrompt()}>
              {copied ? <><IconCheck size="sm" />已复制唤醒指令</> : <><IconCopy size="sm" />复制清单唤醒 AI</>}
            </button>
            {!readOnly && unread.length > 0 && (
              <button type="button" disabled={busy} onClick={() => void ackItems()}><IconCheck size="sm" />全部标为已读</button>
            )}
          </div>
        </div>

        {!readOnly && (
          <div className="collab-composer">
            <select aria-label="关联模块" value={composePanel} onChange={(e) => { if (isPanelId(e.target.value)) setComposePanel(e.target.value) }}>
              <option value="overview">总览</option>
              <option value="plan">规划</option>
              <option value="textures">贴图与音频</option>
              <option value="model">3D 模型</option>
              <option value="recipe">配方与语言</option>
              <option value="game">实机运行</option>
              <option value="tests">测试工坊</option>
              <option value="reports">报告画廊</option>
            </select>
            <input aria-label="关联文件或对象" value={composeTarget} onChange={(e) => setComposeTarget(e.target.value)} placeholder="关联文件或对象（可选，如 CinematicOverlay.java）" />
            <input className="grow" aria-label="反馈内容" value={composeText} onChange={(e) => setComposeText(e.target.value)} placeholder="输入给 AI 的具体修改意见、审美反馈或下一轮任务…" onKeyDown={(e) => { if (e.key === 'Enter') void submitFeedback() }} />
            <button type="button" className="primary" disabled={busy || !composeText.trim()} onClick={() => void submitFeedback()}><IconSend size="sm" />发送给 AI</button>
          </div>
        )}

        {error && <div className="callout bad" role="alert">{error}</div>}
        {notice && <div className="callout ok" role="status">{notice}</div>}

        {visibleFeedback.length === 0 ? (
          <p className="muted" style={{ marginTop: 12 }}>当前没有{showAcked ? '历史' : '待处理'}反馈。</p>
        ) : (
          <div className="feedback-queue-list">
            {visibleFeedback.map((item) => (
              <article key={item.id} className={`feedback-card${item.acknowledgedAt ? ' acked' : ''}`}>
                <div className="row between">
                  <div className="row wrap" style={{ gap: 6 }}>
                    <span className={`pill ${item.acknowledgedAt ? 'pill-ok' : 'pill-accent'}`}>{KIND_LABELS[item.kind] ?? item.kind}</span>
                    {isPanelId(item.panel) ? (
                      <button type="button" className="chip-link" onClick={() => onNavigate(item.panel as PanelId)}>{panelLabel(item.panel)} →</button>
                    ) : (
                      <span className="pill">{item.panel}</span>
                    )}
                    {item.targetPath && <code>{item.targetPath}</code>}
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <small className="muted">{fmtTime(item.createdAt)}</small>
                    {!readOnly && !item.acknowledgedAt && (
                      <button type="button" className="icon-btn-tiny" aria-label="标记反馈为已读" title="标记已读" onClick={() => void ackItems([item.id])}><IconCheck size="xs" /></button>
                    )}
                    {!readOnly && (
                      <button type="button" className="icon-btn-tiny" aria-label="撤回删除反馈" title="撤回删除" onClick={() => void deleteItem(item.id)}><IconTrash size="xs" /></button>
                    )}
                  </div>
                </div>
                <p style={{ margin: '6px 0 2px' }}><strong>{item.summary}</strong></p>
                {item.detail && item.detail !== item.summary && <p className="muted" style={{ margin: 0, fontSize: 12 }}>{item.detail}</p>}
                {item.acknowledgedAt && <small className="tone-ok">AI 已确认于 {fmtTime(item.acknowledgedAt)}</small>}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Persistent Activity Timeline */}
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h3><IconActivity size="sm" /> 实时协作时间线（持久化保留最近 200 条）</h3>
            <p className="muted">同时记录 Agent MCP 写入、浏览器工作台保存以及宿主 IDE 改盘事件，服务重启不丢失。</p>
          </div>
          <div className="row wrap">
            <div className="pill-filter">
              {(['all', 'agent', 'browser', 'system'] as const).map((src) => (
                <button key={src} type="button" className={sourceFilter === src ? 'active' : ''} onClick={() => setSourceFilter(src)}>
                  {src === 'all' ? `全部 (${events.length})` : `${SOURCE_LABELS[src]} (${events.filter((e) => e.source === src).length})`}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => void loadFeedback()}><IconRefresh size="sm" />刷新</button>
          </div>
        </div>

        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索协作事件（文件名、工具名、摘要）…" style={{ marginBottom: 12 }} />

        {filteredEvents.length === 0 ? (
          <p className="muted">暂无匹配的协作事件。</p>
        ) : (
          <ol className="activity-list">
            {filteredEvents.map((event) => (
              <li key={event.eventId} className={`activity-event source-${event.source}`}>
                <span className="activity-source">{SOURCE_LABELS[event.source]}</span>
                <div className="grow">
                  <strong>{event.summary}</strong>
                  <small>{event.kind}{event.operation ? ` · ${event.operation}` : ''} · {fmtTime(event.at)}</small>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  )
}
