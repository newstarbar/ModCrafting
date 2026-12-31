import { useEffect, useMemo, useRef, useState } from 'react'
import type { JobSnapshot } from '../../../../modcrafting-core/src/contracts.ts'
import type { BuildDiagnostic } from '../../../../modcrafting-core/src/api-intel/diagnostics-parser.ts'
import { action, mediaUrl, request } from '../../client.ts'
import { witnessViewLabel, witnessViewTag } from './captureView.ts'
import { IconAlert, IconCamera, IconCheck, IconCode, IconDownload, IconFileText, IconFilm, IconPlay, IconRefresh, IconSend, IconSquare, IconWrench } from '../../Icon.tsx'
import { formatUiError, isAbortError } from '../../ui-utils.ts'

interface ShotItem {
  id: string
  label: string
  path: string
  source: 'docs' | 'runtime'
  mtimeMs: number
  sizeBytes: number
  isSequence?: boolean
  frames?: string[]
  captureMode?: string
  view?: string
  keyFrames?: string[]
  metricsPath?: string
  framesJsonPath?: string
  captureMeta?: { durationMs?: number; frameCount?: number; avgFps?: number; droppedFrames?: number; format?: string; scale?: number }
}

interface CrashItem {
  id: string
  name: string
  path: string
  mtimeMs: number
  sizeBytes: number
}

interface PlanReportItem {
  planId: string
  name: string
  verdict: string
  createdAt: string
  path: string
  stepsCount: number
}

interface ReportsCatalog {
  screenshots: ShotItem[]
  crashReports: CrashItem[]
  planReports: PlanReportItem[]
}

type SelectedItem =
  | { kind: 'shot'; item: ShotItem }
  | { kind: 'test'; job: JobSnapshot }
  | { kind: 'plan_report'; item: PlanReportItem }
  | { kind: 'build'; job: JobSnapshot }
  | { kind: 'crash'; item: CrashItem }

function classifyAssertion(item: Record<string, unknown>): 'PASS' | 'FAIL' | 'INCONCLUSIVE' {
  if (item.passed === true) return 'PASS'
  const code = String(item.code ?? '')
  if (item.unavailable === true || code === 'CAPABILITY_UNAVAILABLE' || code === 'EVIDENCE_MISSING' || code === 'INCONCLUSIVE' || code === 'MANUAL_ACCEPTANCE_REQUIRED') {
    return 'INCONCLUSIVE'
  }
  return 'FAIL'
}

function assertionLabel(item: Record<string, unknown>): string {
  const nested = item.assertion && typeof item.assertion === 'object' ? (item.assertion as Record<string, unknown>) : undefined
  return String(nested?.type ?? item.assertionType ?? item.type ?? 'assertion')
}

function scenarioIdOf(row: Record<string, unknown>, idx: number): string {
  const spec = row.spec && typeof row.spec === 'object' ? (row.spec as Record<string, unknown>) : undefined
  return String(row.scenarioId ?? spec?.id ?? row.id ?? `scenario_${idx + 1}`)
}

function downloadJson(value: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a'); link.href = url; link.download = name; link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ReportsGalleryPanel({
  projectPath,
  jobs,
  initialReport,
  disabled,
  revision,
  focusReportPath
}: {
  projectPath?: string
  jobs: JobSnapshot[]
  initialReport?: unknown
  disabled: boolean
  revision?: string
  /** Process-reel stage: automatically open the report at this path inside the real reports module. */
  focusReportPath?: string
}) {
  const [catalog, setCatalog] = useState<ReportsCatalog>({ screenshots: [], crashReports: [], planReports: [] })
  const [category, setCategory] = useState<'all' | 'shots' | 'tests' | 'builds' | 'crashes'>('all')
  const [selected, setSelected] = useState<SelectedItem | null>(null)
  const [loadedReport, setLoadedReport] = useState<Record<string, unknown> | undefined>(() =>
    initialReport && typeof initialReport === 'object' ? (initialReport as Record<string, unknown>) : undefined
  )
  const [loadedText, setLoadedText] = useState('')
  const [showRaw, setShowRaw] = useState(false)
  const [compareShot, setCompareShot] = useState<ShotItem | null>(null)
  const [activeFrameIdx, setActiveFrameIdx] = useState<number>(-1)
  const [playing, setPlaying] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState<'0.25' | '1'>('1')
  const [frameMetrics, setFrameMetrics] = useState<Record<string, unknown> | undefined>(undefined)
  const [expandedBatchIdx, setExpandedBatchIdx] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [sent, setSent] = useState('')
  const [error, setError] = useState('')
  const catalogSeqRef = useRef(0)
  const pickSeqRef = useRef(0)

  const testJobs = useMemo(() => jobs.filter((j) => j.kind === 'game_test').toReversed(), [jobs])
  const buildJobs = useMemo(() => jobs.filter((j) => j.kind === 'build').toReversed(), [jobs])
  const prepareJobs = useMemo(() => jobs.filter((j) => j.kind === 'minecraft_prepare').toReversed(), [jobs])

  async function refreshCatalog() {
    const seq = ++catalogSeqRef.current
    setError('')
    try {
      const res = await action<ReportsCatalog>({ operation: 'reports_catalog', ...(projectPath ? { projectPath } : {}) })
      if (seq !== catalogSeqRef.current) return
      setCatalog({
        screenshots: res.screenshots ?? [],
        crashReports: res.crashReports ?? [],
        planReports: res.planReports ?? []
      })
    } catch (e) {
      if (seq === catalogSeqRef.current && !isAbortError(e)) setError(formatUiError(e))
    }
  }

  useEffect(() => { void refreshCatalog() }, [projectPath, jobs.length, revision])

  useEffect(() => {
    if (initialReport && typeof initialReport === 'object') {
      setLoadedReport(initialReport as Record<string, unknown>)
    }
  }, [initialReport])

  const selectedShotId = selected?.kind === 'shot' ? selected.item.id : undefined
  const selectedMetricsPath = selected?.kind === 'shot' ? selected.item.metricsPath : undefined

  useEffect(() => {
    setPlaying(false)
    if (!selectedMetricsPath) { setFrameMetrics(undefined); return }
    let cancelled = false
    void action<{ data?: Record<string, unknown> }>({ operation: 'report_file', filePath: selectedMetricsPath })
      .then((res) => { if (!cancelled && res?.data && typeof res.data === 'object') setFrameMetrics(res.data as Record<string, unknown>) })
      .catch(() => { if (!cancelled) setFrameMetrics(undefined) })
    return () => { cancelled = true }
  }, [selectedShotId, selectedMetricsPath])

  useEffect(() => {
    if (!playing || selected?.kind !== 'shot' || !selected.item.frames || selected.item.frames.length <= 1) return
    const frameCount = selected.item.frames.length
    const baseFps = selected.item.captureMeta?.avgFps && selected.item.captureMeta.avgFps > 0
      ? Math.min(60, Math.max(1, selected.item.captureMeta.avgFps))
      : 10
    const intervalMs = Math.max(16, Math.round(1000 / (baseFps * Number(playbackSpeed))))
    const timer = setInterval(() => {
      setActiveFrameIdx((current) => (current < 0 ? 0 : (current + 1) % frameCount))
    }, intervalMs)
    return () => clearInterval(timer)
  }, [playing, playbackSpeed, selected])

  const focusAppliedRef = useRef('')

  // Auto-select the highest-signal artifact whenever nothing is selected yet.
  useEffect(() => {
    if (focusReportPath) return
    if (selected) return
    if (testJobs[0]) { void pickItem({ kind: 'test', job: testJobs[0] }); return }
    if (catalog.screenshots[0]) { void pickItem({ kind: 'shot', item: catalog.screenshots[0] }); return }
    if (catalog.planReports[0]) { void pickItem({ kind: 'plan_report', item: catalog.planReports[0] }); return }
    if (buildJobs[0]) { void pickItem({ kind: 'build', job: buildJobs[0] }); return }
    if (catalog.crashReports[0]) { void pickItem({ kind: 'crash', item: catalog.crashReports[0] }); return }
  }, [testJobs.length, buildJobs.length, catalog.screenshots.length, catalog.planReports.length, catalog.crashReports.length])

  async function pickItem(next: SelectedItem) {
    const seq = ++pickSeqRef.current
    setSelected(next); setError(''); setSent(''); setShowRaw(false); setActiveFrameIdx(-1); setExpandedBatchIdx(null); setLoadedText(''); setPlaying(false); setFrameMetrics(undefined)
    if (next.kind === 'test') {
      if (typeof next.job.result?.reportPath === 'string') {
        try {
          const data = await request<Record<string, unknown>>(`/api/report/${encodeURIComponent(next.job.id)}`)
          if (seq === pickSeqRef.current) setLoadedReport(data)
        } catch {
          if (seq === pickSeqRef.current) setLoadedReport(next.job.result)
        }
      } else {
        setLoadedReport(next.job.result)
      }
    } else if (next.kind === 'plan_report') {
      try {
        const res = await action<{ data?: Record<string, unknown> }>({ operation: 'report_file', filePath: next.item.path })
        if (seq === pickSeqRef.current) setLoadedReport(res.data)
      } catch (e) { if (seq === pickSeqRef.current && !isAbortError(e)) setError(formatUiError(e)) }
    } else if (next.kind === 'crash') {
      try {
        const res = await action<{ text?: string }>({ operation: 'report_file', filePath: next.item.path })
        if (seq === pickSeqRef.current) setLoadedText(res.text ?? '')
      } catch (e) { if (seq === pickSeqRef.current && !isAbortError(e)) setError(formatUiError(e)) }
    } else {
      setLoadedReport(undefined)
    }
  }

  // Stage focus: open the specific report in the real reports module (using its job when present).
  useEffect(() => {
    if (!focusReportPath || focusAppliedRef.current === focusReportPath) return
    const normalize = (value: string) => value.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase()
    const target = normalize(focusReportPath)
    const job = jobs.find((row) => row.kind === 'game_test' && typeof row.result?.reportPath === 'string' && normalize(String(row.result.reportPath)) === target)
    if (job) {
      focusAppliedRef.current = focusReportPath
      void pickItem({ kind: 'test', job })
      return
    }
    const fallback = initialReport && typeof initialReport === 'object' ? initialReport as Record<string, unknown> : undefined
    if (!fallback) return
    focusAppliedRef.current = focusReportPath
    const pseudo: JobSnapshot = {
      id: `film-report-${encodeURIComponent(focusReportPath).slice(-24)}`, kind: 'game_test', status: 'completed',
      startedAt: typeof fallback.createdAt === 'string' ? fallback.createdAt : new Date().toISOString(),
      output: [], result: { ...fallback, reportPath: focusReportPath }
    }
    setSelected({ kind: 'test', job: pseudo })
    setLoadedReport(fallback)
  }, [focusReportPath, jobs, initialReport])

  async function sendFeedback(targetPath?: string, defaultSummary?: string) {
    const summary = note.trim() || defaultSummary || '请复盘这份报告中的问题并修复'
    setError('')
    try {
      await action({ operation: 'feedback_add', kind: 'issue_pin', panel: 'reports', ...(targetPath ? { targetPath } : {}), summary })
      setNote('')
      setSent('已将报告问题与证据路径推送给 AI！')
    } catch (e) { if (!isAbortError(e)) setError(formatUiError(e)) }
  }

  // Group repeated prepare failures concisely so 14 historical BackupPromptScreen errors don't spam the list.
  const prepareSummary = useMemo(() => {
    const ok = prepareJobs.filter((j) => j.status === 'completed').length
    const failed = prepareJobs.filter((j) => j.status === 'failed').length
    const lastErr = prepareJobs.find((j) => j.status === 'failed')?.error
    return { total: prepareJobs.length, ok, failed, lastErr }
  }, [prepareJobs])

  const totalItems = catalog.screenshots.length + testJobs.length + catalog.planReports.length + buildJobs.length + catalog.crashReports.length
  const visibleCategoryCount = category === 'all'
    ? totalItems
    : category === 'shots'
      ? catalog.screenshots.length
      : category === 'tests'
        ? testJobs.length + catalog.planReports.length
        : category === 'builds'
          ? buildJobs.length
          : catalog.crashReports.length

  function renderTestReport(rec: Record<string, unknown>) {
    const verdict = typeof rec.verdict === 'string' ? rec.verdict : 'INCONCLUSIVE'
    const acceptance = rec.acceptance && typeof rec.acceptance === 'object' ? (rec.acceptance as Record<string, unknown>) : undefined
    const channel = typeof rec.mode === 'string' ? rec.mode : typeof acceptance?.execution === 'string' ? acceptance.execution : typeof rec.execution === 'string' ? rec.execution : undefined
    const evidence = (Array.isArray(rec.evidence) ? rec.evidence : Array.isArray(acceptance?.evidence) ? acceptance.evidence : []) as Array<Record<string, unknown>>
    const batchResults = (Array.isArray(rec.results) ? rec.results : []) as Array<Record<string, unknown>>
    const planSteps = (Array.isArray(rec.steps) ? rec.steps : []) as Array<Record<string, unknown>>

    return (
      <div className="studio-stack">
        <div className={`verdict-hero verdict-${verdict}`}>
          <div>
            <span className="eyebrow">严格三态判定</span>
            <h3>{verdict === 'PASS' ? 'PASS · 断言全部通过' : verdict === 'FAIL' ? 'FAIL · 实测断言不符' : 'INCONCLUSIVE · 证据不足/不可用（绝非通过）'}</h3>
            {typeof rec.code === 'string' && <small>代码：{rec.code}</small>}
          </div>
          <div className="row wrap">
            {channel && <span className="pill">通道：{channel}</span>}
            {typeof rec.targetId === 'string' && <span className="pill">{rec.targetId}</span>}
            <button type="button" onClick={() => setShowRaw((v) => !v)}><IconCode size="xs" />{showRaw ? '隐藏 JSON' : '查看 JSON'}</button>
            <button type="button" onClick={() => downloadJson(rec, 'modcrafting-report.json')}><IconDownload size="xs" />导出</button>
          </div>
        </div>

        {evidence.length > 0 && (
          <table className="studio-table">
            <thead><tr><th>断言类型</th><th>三态结论</th><th>代码</th><th>实测详情</th></tr></thead>
            <tbody>
              {evidence.map((item, idx) => {
                const state = classifyAssertion(item)
                return (
                  <tr key={idx}>
                    <td><code>{assertionLabel(item)}</code></td>
                    <td><span className={`pill ${state === 'PASS' ? 'pill-ok' : state === 'FAIL' ? 'pill-bad' : 'pill-warn'}`}>{state === 'PASS' ? 'PASS' : state === 'FAIL' ? 'FAIL' : '不可用'}</span></td>
                    <td><code>{String(item.code ?? '—')}</code></td>
                    <td>{String(item.detail || item.reason || '—')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}

        {batchResults.length > 0 && (
          <div className="studio-stack">
            <table className="studio-table">
              <thead><tr><th>场景 ID</th><th>判定</th><th>代码</th><th>展开详情</th></tr></thead>
              <tbody>
                {batchResults.map((row, idx) => {
                  const rv = String(row.verdict ?? 'INCONCLUSIVE')
                  const isOpen = expandedBatchIdx === idx
                  return (
                    <tr key={idx}>
                      <td><code>{scenarioIdOf(row, idx)}</code></td>
                      <td><span className={`pill ${rv === 'PASS' ? 'pill-ok' : rv === 'FAIL' ? 'pill-bad' : 'pill-warn'}`}>{rv}</span></td>
                      <td><code>{String(row.code ?? '—')}</code></td>
                      <td><button type="button" onClick={() => setExpandedBatchIdx(isOpen ? null : idx)}>{isOpen ? '收起' : '查看断言'}</button></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {expandedBatchIdx !== null && batchResults[expandedBatchIdx] && (
              <div className="studio-card" style={{ padding: 12 }}>
                <strong>场景明细：{scenarioIdOf(batchResults[expandedBatchIdx], expandedBatchIdx)}</strong>
                <pre className="live-log" style={{ marginTop: 8 }}>{JSON.stringify(batchResults[expandedBatchIdx], null, 2)}</pre>
              </div>
            )}
          </div>
        )}

        {planSteps.length > 0 && (
          <table className="studio-table">
            <thead><tr><th>回归步骤</th><th>结论</th><th>代码</th><th>耗时</th><th>说明</th></tr></thead>
            <tbody>
              {planSteps.map((step, idx) => {
                const sv = String(step.verdict ?? 'INCONCLUSIVE')
                return (
                  <tr key={idx}>
                    <td><code>{String(step.op ?? idx)}</code></td>
                    <td><span className={`pill ${sv === 'PASS' ? 'pill-ok' : sv === 'FAIL' ? 'pill-bad' : 'pill-warn'}`}>{sv}</span></td>
                    <td><code>{String(step.code ?? '—')}</code></td>
                    <td>{String(step.durationMs ?? 0)} ms</td>
                    <td>{String(step.detail ?? '—')}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}

        {!disabled && (
          <div className="row wrap">
            <input className="grow" value={note} onChange={(e) => setNote(e.target.value)} placeholder="对这份报告有疑问或修复指令？输入后直接交给 AI…" />
            <button type="button" className="primary" onClick={() => void sendFeedback(typeof rec.reportPath === 'string' ? rec.reportPath : undefined, `请复盘测试报告（verdict=${verdict}）`)}><IconSend size="sm" />交给 AI 处理</button>
          </div>
        )}
        {showRaw && <pre className="live-log">{JSON.stringify(rec, null, 2)}</pre>}
      </div>
    )
  }

  return (
    <div className="studio-stack">
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h2><IconFileText size="sm" /> 报告与视觉证据画廊</h2>
            <p className="muted">汇聚全部游戏测试报告、构建诊断、实机截图、动态帧序列接触表与崩溃日志，支持 A/B 对比与一键标注给 AI。</p>
          </div>
          <div className="row wrap">
            <div className="pill-filter">
              <button type="button" className={category === 'all' ? 'active' : ''} onClick={() => setCategory('all')}>全部 ({totalItems})</button>
              <button type="button" className={category === 'shots' ? 'active' : ''} onClick={() => setCategory('shots')}>视觉画廊 ({catalog.screenshots.length})</button>
              <button type="button" className={category === 'tests' ? 'active' : ''} onClick={() => setCategory('tests')}>测试报告 ({testJobs.length + catalog.planReports.length})</button>
              <button type="button" className={category === 'builds' ? 'active' : ''} onClick={() => setCategory('builds')}>构建诊断 ({buildJobs.length})</button>
              <button type="button" className={category === 'crashes' ? 'active' : ''} onClick={() => setCategory('crashes')}>崩溃/准备 ({catalog.crashReports.length + (prepareSummary.total > 0 ? 1 : 0)})</button>
            </div>
            <button type="button" onClick={() => void refreshCatalog()}><IconRefresh size="sm" />刷新</button>
          </div>
        </div>
        {prepareSummary.failed > 0 && (
          <div className="callout warn">
            <IconAlert size="sm" />
            <span>本会话历史世界准备：成功 {prepareSummary.ok} 次 / 失败 {prepareSummary.failed} 次{prepareSummary.lastErr ? `（最近：${prepareSummary.lastErr}）` : ''}</span>
          </div>
        )}
        {error && <div className="callout bad"><IconAlert size="sm" /><span>{error}</span></div>}
        {sent && <div className="callout ok"><IconCheck size="sm" /><span>{sent}</span></div>}
      </section>

      <div className="studio-split reports-split">
        <aside className="studio-list-pane">
          {(category === 'all' || category === 'shots') && catalog.screenshots.length > 0 && (
            <>
              <p className="eyebrow">视觉截图 & 帧序列 ({catalog.screenshots.length})</p>
              <div className="asset-list">
                {catalog.screenshots.map((shot) => (
                  <button
                    key={shot.id}
                    type="button"
                    className={selected?.kind === 'shot' && selected.item.id === shot.id ? 'active' : ''}
                    onClick={() => void pickItem({ kind: 'shot', item: shot })}
                  >
                    <img className="thumb-mini" src={mediaUrl(shot.path)} alt="" loading="lazy" />
                    <span title={shot.label}>{shot.isSequence ? '🎞 ' : ''}{witnessViewTag(shot.view) ? `【${witnessViewTag(shot.view)}】` : ''}{shot.label}</span>
                    <small>{shot.source === 'docs' ? '成片' : '实机'}</small>
                  </button>
                ))}
              </div>
            </>
          )}

          {(category === 'all' || category === 'tests') && (testJobs.length > 0 || catalog.planReports.length > 0) && (
            <>
              <p className="eyebrow" style={{ marginTop: 8 }}>游戏与回归测试 ({testJobs.length + catalog.planReports.length})</p>
              <div className="asset-list">
                {testJobs.map((job) => {
                  const v = typeof job.result?.verdict === 'string' ? job.result.verdict : job.status
                  return (
                    <button key={job.id} type="button" className={selected?.kind === 'test' && selected.job.id === job.id ? 'active' : ''} onClick={() => void pickItem({ kind: 'test', job })}>
                      <span>测试 · {new Date(job.startedAt).toLocaleTimeString()}</span>
                      <small>{v}</small>
                    </button>
                  )
                })}
                {catalog.planReports.map((pr) => (
                  <button key={pr.planId} type="button" className={selected?.kind === 'plan_report' && selected.item.planId === pr.planId ? 'active' : ''} onClick={() => void pickItem({ kind: 'plan_report', item: pr })}>
                    <span>回归 · {pr.name}</span>
                    <small>{pr.verdict}</small>
                  </button>
                ))}
              </div>
            </>
          )}

          {(category === 'all' || category === 'builds') && buildJobs.length > 0 && (
            <>
              <p className="eyebrow" style={{ marginTop: 8 }}>构建记录 ({buildJobs.length})</p>
              <div className="asset-list">
                {buildJobs.slice(0, 20).map((job) => (
                  <button key={job.id} type="button" className={selected?.kind === 'build' && selected.job.id === job.id ? 'active' : ''} onClick={() => void pickItem({ kind: 'build', job })}>
                    <span>构建 · {String(job.result?.task ?? 'build')} · {new Date(job.startedAt).toLocaleTimeString()}</span>
                    <small className={job.status === 'failed' ? 'tone-bad' : 'tone-ok'}>{job.status}</small>
                  </button>
                ))}
              </div>
            </>
          )}

          {(category === 'all' || category === 'crashes') && catalog.crashReports.length > 0 && (
            <>
              <p className="eyebrow" style={{ marginTop: 8 }}>崩溃报告 ({catalog.crashReports.length})</p>
              <div className="asset-list">
                {catalog.crashReports.map((cr) => (
                  <button key={cr.id} type="button" className={selected?.kind === 'crash' && selected.item.id === cr.id ? 'active' : ''} onClick={() => void pickItem({ kind: 'crash', item: cr })}>
                    <span>{cr.name}</span>
                    <small>{(cr.sizeBytes / 1024).toFixed(0)}KB</small>
                  </button>
                ))}
              </div>
            </>
          )}

          {visibleCategoryCount === 0 && (
            <p className="muted" style={{ fontSize: 12 }}>
              {totalItems === 0
                ? '当前会话暂无测试报告、构建或截图证据；运行一次构建、测试或实机截图后会自动归档于此。'
                : '当前筛选分类下暂无记录，可切换到「全部」查看其他证据。'}
            </p>
          )}
        </aside>

        <section className="studio-canvas-pane">
          {!selected ? (
            <p className="muted">选择左侧任意截图、测试报告、构建诊断或崩溃日志以查看详情。</p>
          ) : selected.kind === 'shot' ? (
            <div className="studio-stack">
              <div className="studio-card-head">
                <div>
                  <h3>{selected.item.isSequence ? <IconFilm size="sm" /> : <IconCamera size="sm" />} {selected.item.label}</h3>
                  <small className="muted"><code>{selected.item.path}</code> · {(selected.item.sizeBytes / 1024).toFixed(1)} KB</small>
                </div>
                {catalog.screenshots.length > 1 && (
                  <label className="inline-select">
                    <span>A/B 对比：</span>
                    <select value={compareShot?.id ?? ''} onChange={(e) => setCompareShot(catalog.screenshots.find((s) => s.id === e.target.value) ?? null)}>
                      <option value="">关闭对比</option>
                      {catalog.screenshots.filter((s) => s.id !== selected.item.id).map((s) => (
                        <option key={s.id} value={s.id}>{s.label}</option>
                      ))}
                    </select>
                  </label>
                )}
              </div>

              {compareShot ? (
                <div className="ab-compare-grid">
                  <figure className="screenshot-frame">
                    <img src={mediaUrl(activeFrameIdx >= 0 && selected.item.frames?.[activeFrameIdx] ? selected.item.frames[activeFrameIdx] : selected.item.path)} alt={selected.item.label} />
                    <figcaption>A · {selected.item.label}</figcaption>
                  </figure>
                  <figure className="screenshot-frame">
                    <img src={mediaUrl(compareShot.path)} alt={compareShot.label} />
                    <figcaption>B · {compareShot.label}</figcaption>
                  </figure>
                </div>
              ) : (
                <figure className="screenshot-frame">
                  <img
                    src={mediaUrl(activeFrameIdx >= 0 && selected.item.frames?.[activeFrameIdx] ? selected.item.frames[activeFrameIdx] : selected.item.path)}
                    alt={selected.item.label}
                  />
                </figure>
              )}

              {selected.item.isSequence && selected.item.frames && selected.item.frames.length > 0 && (() => {
                const frames = selected.item.frames!
                const metricsData = frameMetrics?.metrics && typeof frameMetrics.metrics === 'object' ? frameMetrics.metrics as Record<string, unknown> : undefined
                const analysisData = frameMetrics?.analysis && typeof frameMetrics.analysis === 'object' ? frameMetrics.analysis as Record<string, unknown> : undefined
                const diffSeries = Array.isArray(metricsData?.diffSeries) ? metricsData.diffSeries as number[] : undefined
                const brightnessSeries = Array.isArray(metricsData?.brightnessSeries) ? metricsData.brightnessSeries as number[] : undefined
                const modeLabel = selected.item.captureMode === 'ticks' ? '按 tick' : selected.item.captureMode === 'frames' ? '实时全帧' : selected.item.captureMode === 'live' ? '间隔抽帧' : ''
                const viewLabel = witnessViewLabel(selected.item.view)
                return (
                  <div className="studio-stack">
                    <div className="row between">
                      <strong>帧序列逐帧检视 ({frames.length} 帧{modeLabel ? ` · ${modeLabel}` : ''}{viewLabel ? ` · ${viewLabel}` : ''})</strong>
                      <div className="row wrap">
                        <button type="button" aria-label="播放帧序列" onClick={() => { setPlaying(true); setActiveFrameIdx((current) => (current < 0 ? 0 : current)) }} disabled={playing}><IconPlay size="sm" />播放</button>
                        <button type="button" aria-label="暂停帧序列" onClick={() => setPlaying(false)} disabled={!playing}><IconSquare size="sm" />暂停</button>
                        <button type="button" aria-label="查看上一帧" onClick={() => { setPlaying(false); setActiveFrameIdx((current) => (current < 0 ? 0 : Math.max(0, current - 1))) }}>上一帧</button>
                        <button type="button" aria-label="查看下一帧" onClick={() => { setPlaying(false); setActiveFrameIdx((current) => Math.min(frames.length - 1, current < 0 ? 0 : current + 1)) }}>下一帧</button>
                        <label className="inline-select"><span>速度</span>
                          <select aria-label="播放速度" value={playbackSpeed} onChange={(e) => setPlaybackSpeed(e.target.value === '0.25' ? '0.25' : '1')} style={{ width: 76, margin: 0, padding: '5px 7px' }}>
                            <option value="1">1×</option>
                            <option value="0.25">0.25×</option>
                          </select>
                        </label>
                        <button type="button" className={activeFrameIdx === -1 ? 'primary' : ''} onClick={() => { setPlaying(false); setActiveFrameIdx(-1) }}>总览接触表</button>
                      </div>
                    </div>
                    {(selected.item.captureMeta || viewLabel) && (
                      <div className="row wrap">
                        {viewLabel && <span className="pill pill-accent">机位 {viewLabel}</span>}
                        {selected.item.captureMeta && (
                          <>
                            {typeof selected.item.captureMeta.avgFps === 'number' && <span className="pill">{selected.item.captureMeta.avgFps} FPS</span>}
                            {typeof selected.item.captureMeta.droppedFrames === 'number' && <span className="pill">丢弃 {selected.item.captureMeta.droppedFrames} 帧</span>}
                            {selected.item.captureMeta.format && <span className="pill">{selected.item.captureMeta.format}{selected.item.captureMeta.scale ? ` · ${selected.item.captureMeta.scale}×` : ''}</span>}
                          </>
                        )}
                      </div>
                    )}
                    {activeFrameIdx >= 0 ? (
                      <div className="row wrap">
                        <span className="pill">帧 #{activeFrameIdx + 1} / {frames.length}</span>
                        {diffSeries && typeof diffSeries[activeFrameIdx] === 'number' && <span className="pill">帧间差 {diffSeries[activeFrameIdx]}</span>}
                        {brightnessSeries && typeof brightnessSeries[activeFrameIdx] === 'number' && <span className="pill">亮度 {brightnessSeries[activeFrameIdx]}</span>}
                      </div>
                    ) : metricsData && (
                      <div className="row wrap">
                        <span className="pill">重复帧 {String(metricsData.duplicateFrames ?? 0)}</span>
                        {typeof metricsData.maxDiffValue === 'number' && <span className="pill">最大帧间差 {String(metricsData.maxDiffValue)}（帧 #{Number(metricsData.maxDiffFrame) + 1}）</span>}
                        {typeof analysisData?.verdict === 'string' && (
                          <span className={`pill ${analysisData.verdict === 'PASS' ? 'pill-ok' : analysisData.verdict === 'FAIL' ? 'pill-bad' : 'pill-warn'}`}>视觉筛查 {analysisData.verdict}</span>
                        )}
                      </div>
                    )}
                    {analysisData && (
                      <p className="muted" style={{ margin: 0 }}>
                        视觉筛查：{String(analysisData.reason ?? '')}
                        {Array.isArray(analysisData.anomalies) && analysisData.anomalies.length > 0
                          ? ` · 异常：${(analysisData.anomalies as Array<Record<string, unknown>>).map((item) => `${String(item.type)} @ ${Array.isArray(item.frames) ? (item.frames as number[]).slice(0, 6).join(',') : ''}`).join('；')}`
                          : ''}
                        {typeof analysisData.note === 'string' ? ` · ${analysisData.note}` : ''}
                      </p>
                    )}
                    {selected.item.keyFrames && selected.item.keyFrames.length > 0 && (
                      <div className="row wrap">
                        <span className="muted">关键帧：</span>
                        {selected.item.keyFrames.map((framePath) => {
                          const idx = frames.indexOf(framePath)
                          return <button key={framePath} type="button" className={activeFrameIdx === idx ? 'pill pill-accent' : 'pill'} onClick={() => { setPlaying(false); if (idx >= 0) setActiveFrameIdx(idx) }}>#{idx + 1}</button>
                        })}
                      </div>
                    )}
                    <div className="filmstrip-row">
                      {frames.map((framePath, idx) => (
                        <button key={framePath} type="button" className={activeFrameIdx === idx ? 'filmstrip-cell active' : 'filmstrip-cell'} onClick={() => { setPlaying(false); setActiveFrameIdx(idx) }}>
                          <img src={mediaUrl(framePath)} alt={`帧 ${idx + 1}`} loading="lazy" />
                          <small>{selected.item.keyFrames?.includes(framePath) ? '★ ' : ''}#{idx + 1}</small>
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })()}

              {!disabled && (
                <div className="row wrap">
                  <input className="grow" value={note} onChange={(e) => setNote(e.target.value)} placeholder="这张实机画面哪里还不够好？（运镜/光线/字体/贴图/构图）直接发给 AI 迭代…" />
                  <button type="button" className="primary" disabled={!note.trim()} onClick={() => void sendFeedback(selected.item.path)}>
                    <IconSend size="sm" />标注视觉问题发给 AI
                  </button>
                </div>
              )}
            </div>
          ) : selected.kind === 'test' || selected.kind === 'plan_report' ? (
            loadedReport ? renderTestReport(loadedReport) : <p className="muted">正在读取报告内容…</p>
          ) : selected.kind === 'build' ? (
            <div className="studio-stack">
              <div className="studio-card-head">
                <div>
                  <h3><IconWrench size="sm" /> 构建诊断 · {String(selected.job.result?.task ?? 'build')}</h3>
                  <small className="muted">开始于 {new Date(selected.job.startedAt).toLocaleString()} · 状态：{selected.job.status}</small>
                </div>
                <span className={`pill ${selected.job.status === 'completed' ? 'pill-ok' : selected.job.status === 'failed' ? 'pill-bad' : 'pill-warn'}`}>{selected.job.status}</span>
              </div>
              {selected.job.error && <div className="callout bad"><IconAlert size="sm" /><span>{selected.job.code} · {selected.job.error}</span></div>}
              {Array.isArray(selected.job.result?.diagnostics) && (selected.job.result!.diagnostics as BuildDiagnostic[]).length > 0 && (
                <div className="diag-list">
                  {(selected.job.result!.diagnostics as BuildDiagnostic[]).map((d, idx) => (
                    <div key={idx} className={`diag-item diag-${d.severity}`}>
                      <div className="diag-top">
                        <span className={`pill pill-${d.severity === 'error' ? 'bad' : 'warn'}`}>{d.category}</span>
                        {d.file && <code>{d.file}{d.line ? `:${d.line}` : ''}</code>}
                      </div>
                      <p>{d.message}</p>
                      {d.hint && <p className="diag-hint">建议：{d.hint}</p>}
                    </div>
                  ))}
                </div>
              )}
              <pre className="live-log">{selected.job.output.join('\n') || '无日志输出'}</pre>
            </div>
          ) : (
            <div className="studio-stack">
              <div className="studio-card-head">
                <div>
                  <h3><IconAlert size="sm" /> 崩溃报告 · {selected.item.name}</h3>
                  <small className="muted"><code>{selected.item.path}</code></small>
                </div>
                {!disabled && (
                  <button type="button" className="primary" onClick={() => void sendFeedback(selected.item.path, `请分析崩溃报告 ${selected.item.name} 并修复`)}>
                    <IconSend size="xs" />交给 AI 分析崩溃
                  </button>
                )}
              </div>
              <pre className="live-log">{loadedText || '读取中…'}</pre>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
