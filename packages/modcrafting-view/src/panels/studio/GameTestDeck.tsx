import { useMemo, useState } from 'react'
import type { BridgeResult, GameRuntimeStatus } from '../../../../modcrafting-core/src/contracts.ts'
import { gameTestTemplate, type GameFeatureType, type GameTestSpec } from '../../../../modcrafting-core/src/domain.ts'
import { action } from '../../client.ts'
import { IconAlert, IconCheck, IconCode, IconFlask, IconPlay, IconRefresh, IconSend, IconSparkles } from '../../Icon.tsx'

const PRESETS: ReadonlyArray<{ type: GameFeatureType; title: string; desc: string }> = [
  { type: 'new_item', title: '新物品验证', desc: '发放物品并断言背包与手持状态' },
  { type: 'new_block', title: '新方块验证', desc: '放置方块并断言方块 ID 与状态属性' },
  { type: 'new_recipe', title: '合成配方验证', desc: '验证配方加载与产物可得性' },
  { type: 'entity_behavior', title: '生物实体行为', desc: '生成实体并检查血量、位置与标签' },
  { type: 'player_interaction', title: '玩家交互动作', desc: '模拟按键/右键/使用并核对状态变化' },
  { type: 'hud_gui', title: '界面与 HUD', desc: '检查屏幕控件与 HUD 文本渲染' }
]

export function VisualTestsPanel({
  specText,
  setSpecText,
  game,
  snapshot,
  image,
  disabled,
  onRunTest,
  onSnapshot,
  onScreenshot
}: {
  specText: string
  setSpecText: (v: string) => void
  game?: GameRuntimeStatus
  snapshot?: BridgeResult
  image: string
  disabled: boolean
  onRunTest: () => void
  onSnapshot: () => void
  onScreenshot: () => void
}) {
  const [selectedPreset, setSelectedPreset] = useState<GameFeatureType>('player_interaction')
  const [showRawJson, setShowRawJson] = useState(false)
  const [pinNote, setPinNote] = useState('')
  const [pinStatus, setPinStatus] = useState('')

  const parsed = useMemo(() => {
    try { return { ok: true as const, value: JSON.parse(specText) as GameTestSpec } }
    catch (e) { return { ok: false as const, error: String(e) } }
  }, [specText])

  function applyPreset(type: GameFeatureType) {
    setSelectedPreset(type)
    setSpecText(JSON.stringify(gameTestTemplate(type), null, 2))
  }

  function updateSpecField(mutator: (spec: GameTestSpec) => GameTestSpec) {
    if (!parsed.ok) return
    setSpecText(JSON.stringify(mutator(structuredClone(parsed.value)), null, 2))
  }

  async function pinVisualIssue() {
    const summary = pinNote.trim()
    if (!summary) return
    setPinStatus('发送中…')
    try {
      await action({ operation: 'feedback_add', kind: 'issue_pin', panel: 'tests', summary, detail: '用户在实时游戏截图中标记了视觉/玩法问题。' })
      setPinNote('')
      setPinStatus('已将截图批注发送给 AI！')
    } catch (e) { setPinStatus(String(e)) }
  }

  return (
    <div className="studio-stack">
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h2><IconFlask size="sm" /> 可视化测试工坊</h2>
            <p className="muted">选择场景预设并直接调整动作/断言，无需手写原始 JSON；需要精细定制时可展开高级 JSON。</p>
          </div>
          <div className="row">
            <span className={`pill ${game?.canRunTests ? 'pill-ok' : 'pill-warn'}`}>{game?.canRunTests ? 'Observer V2 就绪' : '客户端未就绪'}</span>
            <button onClick={() => setShowRawJson((v) => !v)}><IconCode size="sm" />{showRawJson ? '收起 JSON' : '高级 JSON'}</button>
          </div>
        </div>

        <div className="preset-grid">
          {PRESETS.map((preset) => (
            <button key={preset.type} className={selectedPreset === preset.type ? 'preset-card active' : 'preset-card'} onClick={() => applyPreset(preset.type)}>
              <strong>{preset.title}</strong>
              <small>{preset.desc}</small>
            </button>
          ))}
        </div>

        {parsed.ok ? (
          <div className="spec-summary-grid">
            <div className="spec-box">
              <label>
                <span>场景 ID</span>
                <input value={parsed.value.id} onChange={(e) => updateSpecField((s) => ({ ...s, id: e.target.value }))} />
              </label>
              <label className="check" style={{ marginTop: 8 }}>
                <input type="checkbox" checked={Boolean(parsed.value.visualOnly)} onChange={(e) => updateSpecField((s) => ({ ...s, visualOnly: e.target.checked }))} />
                <span>仅人工视觉截图确认 (visualOnly)</span>
              </label>
            </div>
            <div className="spec-box">
              <strong>动作序列 ({parsed.value.actions?.length ?? 0})</strong>
              <ul className="compact-list">
                {(parsed.value.actions ?? []).map((act, i) => (
                  <li key={i}><code>{act.type}</code> {'command' in act && act.command ? `· ${act.command}` : 'ms' in act ? `· ${act.ms}ms` : ''}</li>
                ))}
              </ul>
            </div>
            <div className="spec-box">
              <strong>确定性断言 ({parsed.value.assertions?.length ?? 0})</strong>
              <ul className="compact-list">
                {(parsed.value.assertions ?? []).map((asrt, i) => (
                  <li key={i}><code>{asrt.type}</code> {'itemId' in asrt ? `· ${asrt.itemId}` : 'blockId' in asrt ? `· ${asrt.blockId}` : 'pointer' in asrt ? `· ${asrt.pointer}` : ''}</li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <div className="callout bad"><IconAlert size="sm" /><span>JSON 语法错误：{parsed.error}</span></div>
        )}

        {showRawJson && (
          <textarea className="code-editor" rows={13} value={specText} onChange={(e) => setSpecText(e.target.value)} />
        )}

        <div className="row wrap">
          <button className="primary" disabled={disabled || !game?.canRunTests || !parsed.ok} onClick={onRunTest}><IconPlay size="sm" />执行确定性测试</button>
          <button disabled={disabled || !game?.canRunTests} onClick={onSnapshot}><IconRefresh size="sm" />采集世界快照</button>
          <button disabled={disabled || !game?.canRunTests} onClick={onScreenshot}><IconSparkles size="sm" />截取实机画面</button>
        </div>
      </section>

      {image && (
        <section className="studio-card">
          <div className="studio-card-head">
            <h3>实机游戏截图预览</h3>
            <span className="pill">人工视觉证据</span>
          </div>
          <img className="shot-lightbox" src={image} alt="Minecraft 实机截图" />
          <div className="row wrap" style={{ marginTop: 10 }}>
            <input className="grow" value={pinNote} onChange={(e) => setPinNote(e.target.value)} placeholder="画面里模型/贴图/粒子有瑕疵？输入描述直接标记给 AI 修复…" />
            <button className="primary" disabled={disabled || !pinNote.trim()} onClick={() => void pinVisualIssue()}><IconSend size="sm" />标记问题发给 AI</button>
          </div>
          {pinStatus && <p className="tone-ok">{pinStatus}</p>}
        </section>
      )}

      {snapshot && (
        <section className="studio-card">
          <h3>最新 Observer V2 快照</h3>
          <div className="kpi-grid">
            <div className="kpi-tile"><span>世界</span><strong>{String(snapshot.data.worldName || '—')}</strong></div>
            <div className="kpi-tile"><span>玩家生命</span><strong>{String((snapshot.data.player as Record<string, unknown> | undefined)?.health ?? '—')}</strong></div>
            <div className="kpi-tile"><span>附近实体</span><strong>{Array.isArray(snapshot.data.entities) ? snapshot.data.entities.length : 0}</strong></div>
            <div className="kpi-tile"><span>状态</span><strong>{snapshot.ok ? '已采集' : '失败'}</strong></div>
          </div>
          <details style={{ marginTop: 8 }}>
            <summary>查看完整快照 JSON</summary>
            <pre className="live-log">{JSON.stringify(snapshot, null, 2)}</pre>
          </details>
        </section>
      )}
    </div>
  )
}

export function VisualReportsPanel({
  report,
  onDownload
}: {
  report?: unknown
  onDownload: () => void
}) {
  const [showRaw, setShowRaw] = useState(false)
  const [note, setNote] = useState('')
  const [sent, setSent] = useState('')
  const rec = (report && typeof report === 'object' ? report : undefined) as Record<string, unknown> | undefined
  const verdict = typeof rec?.verdict === 'string' ? rec.verdict : undefined
  const evidence = (Array.isArray(rec?.evidence) ? rec.evidence : Array.isArray((rec?.acceptance as Record<string, unknown> | undefined)?.evidence) ? (rec?.acceptance as Record<string, unknown>).evidence : []) as Array<Record<string, unknown>>
  const batchResults = (Array.isArray(rec?.results) ? rec.results : []) as Array<Record<string, unknown>>

  async function sendReportToAi() {
    const summary = note.trim() || `请复盘并修复测试报告问题（verdict=${verdict || 'unknown'}）`
    await action({ operation: 'feedback_add', kind: 'issue_pin', panel: 'reports', summary })
    setNote('')
    setSent('已将验收报告问题推送给 AI。')
  }

  return (
    <section className="studio-card">
      <div className="studio-card-head">
        <div>
          <h2>验收报告画廊</h2>
          <p className="muted">清晰展示断言通过/失败明细与证据链，拒绝原始 JSON 文本堆砌。</p>
        </div>
        {rec && (
          <div className="row">
            <button onClick={() => setShowRaw((v) => !v)}><IconCode size="sm" />{showRaw ? '隐藏原始 JSON' : '查看原始 JSON'}</button>
            <button className="primary" onClick={onDownload}>下载报告 JSON</button>
          </div>
        )}
      </div>

      {!rec ? (
        <p className="muted">在测试工坊或任务列表中点击「查看报告」即可在此以可视化表格与证据卡片查看结果。</p>
      ) : (
        <div className="studio-stack">
          <div className={`verdict-hero verdict-${verdict || 'INCONCLUSIVE'}`}>
            <div>
              <span className="eyebrow">最终判定</span>
              <h3>{verdict === 'PASS' ? 'PASS · 验收通过' : verdict === 'FAIL' ? 'FAIL · 断言未通过' : 'INCONCLUSIVE · 暂时无法自动证明'}</h3>
              {typeof rec.code === 'string' && <small>代码：{rec.code}</small>}
            </div>
            <div className="row wrap">
              {typeof rec.execution === 'string' && <span className="pill">通道: {rec.execution}</span>}
              {typeof rec.instanceId === 'string' && <span className="pill">实例: {rec.instanceId}</span>}
            </div>
          </div>

          {evidence.length > 0 && (
            <table className="studio-table">
              <thead><tr><th>断言类型</th><th>状态</th><th>实测详情</th></tr></thead>
              <tbody>
                {evidence.map((item, idx) => (
                  <tr key={idx}>
                    <td><code>{String((item.assertion as Record<string, unknown> | undefined)?.type ?? item.type ?? 'assertion')}</code></td>
                    <td><span className={`pill ${item.passed ? 'pill-ok' : item.unavailable ? 'pill-warn' : 'pill-bad'}`}>{item.passed ? 'PASS' : item.unavailable ? '不可用' : 'FAIL'}</span></td>
                    <td>{String(item.detail || item.reason || '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {batchResults.length > 0 && (
            <table className="studio-table">
              <thead><tr><th>场景 ID</th><th>判定</th><th>代码</th></tr></thead>
              <tbody>
                {batchResults.map((row, idx) => (
                  <tr key={idx}>
                    <td><code>{String(row.id ?? idx)}</code></td>
                    <td><span className={`pill ${row.verdict === 'PASS' ? 'pill-ok' : row.verdict === 'FAIL' ? 'pill-bad' : 'pill-warn'}`}>{String(row.verdict ?? 'INCONCLUSIVE')}</span></td>
                    <td>{String(row.code ?? '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {verdict !== 'PASS' && (
            <div className="row wrap">
              <input className="grow" value={note} onChange={(e) => setNote(e.target.value)} placeholder="附带说明让 AI 直接根据这份报告排查修复…" />
              <button className="primary" onClick={() => void sendReportToAi()}><IconSend size="sm" />交给 AI 修复</button>
            </div>
          )}
          {sent && <p className="tone-ok"><IconCheck size="sm" />{sent}</p>}

          {showRaw && <pre className="live-log">{JSON.stringify(rec, null, 2)}</pre>}
        </div>
      )}
    </section>
  )
}
