import { useEffect, useRef, useState } from 'react'
import { action } from '../../client.ts'
import { SourceExplore } from './SourceExplore.tsx'
import { SourceLive } from './SourceLive.tsx'
import {
  humanError,
  type SourceJobResponse,
  type SourceJobSummary,
  type SourceOverviewResponse,
  type SourcePanelProps,
  type SourcePrepareResponse,
  type SourceViewMode
} from './types.ts'

const TERMINAL_JOB_STATUSES = new Set(['completed', 'failed', 'stopped'])

/**
 * Container for the source journey. It loads one authenticated overview for the
 * selected session, merges SSE updates, and owns the explicit local-source
 * preparation job. Everything else is local to the explore or live view.
 */
export function SourcePanel({ sessionId, projectPath, readOnly, viewer, liveJourney, jobs, agentSuggestion, onGoToSuggestion, onDismissSuggestion }: SourcePanelProps) {
  const [overview, setOverview] = useState<SourceOverviewResponse>()
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState<SourceViewMode>('explore')
  const [refreshKey, setRefreshKey] = useState(0)
  const [prepareJobId, setPrepareJobId] = useState<string | null>(null)
  const [prepareJob, setPrepareJob] = useState<SourceJobSummary>()
  const [preparing, setPreparing] = useState(false)
  const [prepareError, setPrepareError] = useState('')
  const [prepareMessage, setPrepareMessage] = useState('')
  const loadSeq = useRef(0)
  const initialModeChosen = useRef(false)

  async function loadOverview(silent = false): Promise<SourceOverviewResponse | undefined> {
    const seq = ++loadSeq.current
    if (!silent) setLoading(true)
    try {
      const result = await action<SourceOverviewResponse>({ operation: 'source_overview', ...(projectPath ? { projectPath } : {}) })
      if (seq !== loadSeq.current) return undefined
      setOverview(result)
      setLoadError('')
      if (!initialModeChosen.current) {
        initialModeChosen.current = true
        if (result.journey.looks.length > 0) setMode('live')
      }
      return result
    } catch (cause) {
      if (seq === loadSeq.current) setLoadError(humanError(cause))
      return undefined
    } finally {
      if (seq === loadSeq.current) setLoading(false)
    }
  }

  useEffect(() => {
    initialModeChosen.current = false
    setOverview(undefined)
    setLoading(true)
    setLoadError('')
    setMode('explore')
    setPrepareJobId(null)
    setPrepareJob(undefined)
    setPreparing(false)
    setPrepareError('')
    setPrepareMessage('')
    void loadOverview()
    const timer = window.setInterval(() => { if (!document.hidden) void loadOverview(true) }, 20_000)
    return () => { loadSeq.current += 1; window.clearInterval(timer) }
  }, [sessionId, projectPath])

  useEffect(() => {
    if (!liveJourney) return
    setOverview((previous) => {
      if (!previous) return previous
      if (liveJourney.revision < previous.journey.revision) return previous
      return { ...previous, journey: liveJourney }
    })
  }, [liveJourney])

  useEffect(() => {
    if (!prepareJobId) return
    let active = true
    let timer = 0
    const poll = async () => {
      try {
        const response = await action<SourceJobResponse>({ operation: 'source_job', jobId: prepareJobId })
        if (!active) return
        const job = response.job
        if (job) {
          setPrepareJob(job)
          if (TERMINAL_JOB_STATUSES.has(job.status)) {
            setPreparing(false)
            if (job.status === 'completed') {
              setPrepareError('')
              setPrepareMessage('源码已准备好，只保存在本机缓存；现在可以展开真实源码了。')
              await loadOverview(true)
              if (!active) return
              setRefreshKey((value) => value + 1)
              setPrepareJobId(null)
            } else {
              setPrepareJobId(null)
              if (job.status === 'stopped') setPrepareError('源码准备被停止了。需要时可以再点一次重试。')
              else setPrepareError(job.error ? humanError(job.error) : '源码准备没有完成，请查看 Gradle 最后几行后重试。')
            }
            return
          }
        }
      } catch (cause) {
        if (!active) return
        setPrepareJobId(null)
        setPreparing(false)
        setPrepareError(humanError(cause))
        return
      }
      if (active) timer = window.setTimeout(poll, 1500)
    }
    void poll()
    return () => { active = false; window.clearTimeout(timer) }
  }, [prepareJobId])

  async function startPrepare() {
    if (preparing || !overview) return
    setPrepareError('')
    setPrepareMessage('')
    setPreparing(true)
    try {
      const result = await action<SourcePrepareResponse>({ operation: 'source_prepare', ...(projectPath ? { projectPath } : {}) })
      setPrepareMessage(result.message)
      if (result.alreadyReady) {
        setPreparing(false)
        await loadOverview(true)
        setRefreshKey((value) => value + 1)
        return
      }
      if (result.jobId) {
        setPrepareJob({ id: result.jobId, status: 'running', startedAt: new Date().toISOString(), output: [] })
        setPrepareJobId(result.jobId)
        return
      }
      setPreparing(false)
    } catch (cause) {
      setPreparing(false)
      setPrepareError(humanError(cause))
    }
  }

  function chooseMode(next: SourceViewMode) {
    initialModeChosen.current = true
    if (next !== mode) setPrepareMessage('')
    setMode(next)
  }

  const liveCount = overview?.journey.looks.length || 0
  const changeCount = overview?.journey.changes.length || 0
  const source = overview?.source

  return (
    <section className="panel source-workspace" aria-label="源码之旅">
      <header className="source-hero">
        <div className="source-hero-copy">
          <span className="source-hero-kicker">MINECRAFT · MADE READABLE</span>
          <h1>源码之旅</h1>
          <p>把 Minecraft 拆成看得懂的几页；也看看 Agent 正在研究哪里、想把什么改成什么样。</p>
        </div>
        <div className="source-mode-tabs" role="tablist" aria-label="源码之旅视角">
          <button type="button" role="tab" aria-selected={mode === 'explore'} className={mode === 'explore' ? 'selected' : ''} onClick={() => chooseMode('explore')}>
            <span className="source-tab-glyph" aria-hidden="true">✦</span>
            <span><strong>探索</strong><small>先看懂，再看源码</small></span>
          </button>
          <button type="button" role="tab" aria-selected={mode === 'live'} className={mode === 'live' ? 'selected' : ''} onClick={() => chooseMode('live')}>
            <span className="source-tab-glyph source-tab-live" aria-hidden="true">◎</span>
            <span><strong>现场</strong><small>{liveCount > 0 ? `${liveCount} 个足迹 · ${changeCount} 张改动卡` : '跟随 Agent 的源码位置'}</small></span>
            {liveCount > 0 && <i className="source-tab-pulse" aria-hidden="true" />}
          </button>
        </div>
        <div className="source-hero-orbit" aria-hidden="true"><span /><span /><span /></div>
      </header>

      {agentSuggestion && (
        <div className="source-agent-suggestion" role="status">
          <div>
            <span className="source-mini-eyebrow">Agent 的新动向</span>
            <strong>它正在把工作推向「{agentSuggestion.label}」</strong>
            <p>不想被打断可以继续留在这里，自己决定什么时候过去。</p>
          </div>
          <div className="source-suggestion-actions">
            <button type="button" className="primary" onClick={onGoToSuggestion}>去看看</button>
            <button type="button" onClick={onDismissSuggestion}>留在这里</button>
          </div>
        </div>
      )}

      {loading && !overview && (
        <div className="source-loading" role="status"><span className="source-spinner" /><div><strong>正在打开源码之旅…</strong><p>读取当前会话的足迹和源码就绪状态。</p></div></div>
      )}

      {!loading && !overview && loadError && (
        <div className="source-load-error" role="alert">
          <strong>源码之旅暂时没能打开</strong>
          <p>{loadError}</p>
          <button type="button" onClick={() => void loadOverview()}>再试一次</button>
        </div>
      )}

      {overview && source && (
        <div className="source-view" role="tabpanel" aria-label={mode === 'explore' ? '探索' : '现场'}>
          {loadError && <div className="source-inline-error" role="alert">刷新遇到问题：{loadError}<button type="button" onClick={() => void loadOverview(true)}>重试</button></div>}
          {preparing && (
            <div className="source-prepare-strip" role="status">
              <span className="source-spinner" aria-hidden="true" />
              <div>
                <strong>正在本机准备 Minecraft 源码…</strong>
                <p>首次需要下载并反编译，可能要几分钟。生成物只留在本机缓存，不会写进工程或会话记录。</p>
                {prepareJob?.output && prepareJob.output.length > 0 && (
                  <details><summary>看看 Gradle 最后几行</summary><pre>{prepareJob.output.slice(-5).join('\n').slice(-1600)}</pre></details>
                )}
              </div>
            </div>
          )}
          {prepareError && <div className="source-prepare-strip is-error" role="alert"><strong>源码还没有准备好</strong><p>{prepareError}</p>{prepareJob?.output && prepareJob.output.length > 0 && <details><summary>看看 Gradle 最后几行</summary><pre>{prepareJob.output.slice(-5).join('\n').slice(-1600)}</pre></details>}</div>}
          {!preparing && !prepareError && prepareMessage && <div className="source-prepare-strip is-done" role="status"><strong>{prepareMessage}</strong><button type="button" onClick={() => setPrepareMessage('')}>收起</button></div>}
          {mode === 'explore' ? (
            <SourceExplore
              journeys={overview.journeys}
              status={source}
              projectPath={projectPath}
              readOnly={readOnly}
              viewer={viewer}
              preparing={preparing}
              refreshKey={refreshKey}
              onPrepare={() => void startPrepare()}
            />
          ) : (
            <SourceLive
              journey={overview.journey}
              journeys={overview.journeys}
              status={source}
              projectPath={projectPath}
              readOnly={readOnly}
              preparing={preparing}
              refreshKey={refreshKey}
              jobs={jobs}
              onPrepare={() => void startPrepare()}
            />
          )}
        </div>
      )}
      {overview && !source && !loading && (
        <div className="source-load-error" role="alert"><strong>缺少源码状态</strong><p>工作台刚刚返回了不完整的数据，请刷新后重试。</p></div>
      )}
    </section>
  )
}
