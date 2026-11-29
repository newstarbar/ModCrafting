import type { SessionEvent, SessionEventSource } from '../../../../modcrafting-core/src/contracts.ts'
import { PanelEmptyState } from '../../shell/PanelState.tsx'

const SOURCE_LABELS: Record<SessionEventSource, string> = {
  agent: 'Agent',
  browser: '浏览器',
  system: '系统'
}

function time(value: string): string {
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleTimeString()
}

/**
 * Shared activity feed for the Agent and the browser.
 *
 * It shows only successful writes (not reads or refreshes). The file revision is
 * still the authority for panel contents; this list answers "who changed what"
 * while both sides work on the same session.
 */
export function ActivityPanel({ events }: { events: SessionEvent[] }) {
  const rows = [...events].reverse()
  const count = (source: SessionEventSource) => events.filter((event) => event.source === source).length
  return <section className="panel activity-workspace" aria-label="协作事件">
    <div className="row">
      <div className="grow">
        <p className="eyebrow">COLLABORATION / EVENTS</p>
        <h2>协作事件</h2>
        <p className="muted">Agent 与浏览器对同一任务会话的成功写操作。面板内容以文件 revision 为准；这里用来确认对方刚刚做了什么。</p>
      </div>
      <span className="badge badge-PASS">{events.length} 条</span>
    </div>
    <div className="activity-summary">
      <span>Agent {count('agent')}</span>
      <span>浏览器 {count('browser')}</span>
      <span>仅保留本次后端最近 100 条</span>
    </div>
    {rows.length === 0
      ? <PanelEmptyState
          title="还没有协作事件"
          description="当 Agent 保存内容、求解整合包，或你在浏览器里保存面板时，事件会出现在这里。"
          hint="读取和刷新不会产生事件，只有成功的写操作会。"
        />
      : <ol className="activity-list">
          {rows.map((event) => <li key={event.eventId} className={`activity-event source-${event.source}`}>
            <span className="activity-source">{SOURCE_LABELS[event.source]}</span>
            <div>
              <strong>{event.summary}</strong>
              <small>{event.kind}{event.operation ? ` · ${event.operation}` : ''} · {time(event.at)}</small>
            </div>
          </li>)}
        </ol>}
  </section>
}
