import { useEffect, useState } from 'react'
import { action } from '../../client.ts'
import type { JobSnapshot, SourceChange, SourceJourneyState, SourceLook, SourceSpotRef } from '../../../../modcrafting-core/src/contracts.ts'
import type { SourceStatus } from '../../../../modcrafting-core/src/source/read.ts'
import { SourceReader } from './SourceReader.tsx'
import {
  CHANGE_STATUS_LABEL,
  changeNeedsAttention,
  clockTime,
  describeSpot,
  humanError,
  jobSummaryText,
  lookIsFresh,
  relativeTime,
  spotSignature,
  type SourceGuideBase,
  type SourceJourney,
  type SourceReadResponse,
  type SourceStationResponse
} from './types.ts'

interface FocusData {
  key: string
  loading: boolean
  guide?: SourceGuideBase
  source?: Awaited<SourceReadResponse['source']>
  unavailable?: string
  unavailableCode?: string
}

export interface SourceLiveProps {
  journey: SourceJourneyState
  journeys: SourceJourney[]
  status: SourceStatus
  projectPath?: string
  readOnly: boolean
  preparing: boolean
  refreshKey: number
  jobs: JobSnapshot[]
  onPrepare: () => void
}

function StatusDot({ mode }: { mode: 'live' | 'paused' | 'stale' }) {
  return <span className={`live-dot live-dot-${mode}`} aria-hidden="true" />
}

function EvidenceForChange({ change, jobs, now }: { change: SourceChange; jobs: JobSnapshot[]; now: number }) {
  const job = change.verificationJobId ? jobs.find((row) => row.id === change.verificationJobId) : undefined
  const hasFiles = change.modFiles.length > 0
  return (
    <div className="change-evidence">
      <div className="change-evidence-head">
        <span>工作台实际看到的旁证</span>
        <small>和 Agent 的说明分开记录</small>
      </div>
      {hasFiles && (
        <ul className="change-file-evidence">
          {change.modFiles.map((file) => {
            const observed = change.observedFiles.find((row) => row.path === file)
            return (
              <li key={file} className={observed ? 'is-observed' : ''}>
                <span aria-hidden="true">{observed ? '●' : '○'}</span>
                <code>{file}</code>
                <small>{observed ? `文件已改动 · ${clockTime(observed.at)}` : '还没观察到改动'}</small>
              </li>
            )
          })}
        </ul>
      )}
      <div className={`change-job-evidence${job ? ` job-${job.status}` : ''}`}>
        <span aria-hidden="true">{job?.status === 'completed' ? '✓' : job?.status === 'failed' ? '!' : '·'}</span>
        {change.verificationJobId ? (
          job
            ? <div><strong>关联验证：{jobSummaryText(job)}</strong><small>{job.kind} · {job.id}</small>{job.error && <small className="error">{humanError(job.error)}</small>}</div>
            : <div><strong>尚未找到关联的验证结果</strong><small>{change.verificationJobId}</small></div>
        ) : (
          <div><strong>没有关联验证任务</strong><small>Agent 还没有把构建或测试作业挂到这张卡上。</small></div>
        )}
      </div>
      {!hasFiles && !change.verificationJobId && <p className="change-evidence-empty">还没有可核对的工程文件或验证结果。变更说明是 Agent 主动上报的意图，不代表已经完成或验证通过。</p>}
      {job?.status === 'running' && <small className="change-evidence-time">验证作业开始于 {relativeTime(job.startedAt, now)}</small>}
    </div>
  )
}

function ChangeCard({ change, jobs, now, active, onShowTarget }: {
  change: SourceChange
  jobs: JobSnapshot[]
  now: number
  active: boolean
  onShowTarget: (target: SourceSpotRef) => void
}) {
  return (
    <article className={`source-change-card status-${change.status}${active ? ' is-active' : ''}${changeNeedsAttention(change) ? ' needs-attention' : ''}`} aria-labelledby={`change-title-${change.id}`}>
      <header className="change-head">
        <span className={`change-status status-${change.status}`}>{CHANGE_STATUS_LABEL[change.status]}</span>
        <h4 id={`change-title-${change.id.replace(/[^a-zA-Z0-9_-]/g, '')}`}>{change.title}</h4>
        <time dateTime={change.updatedAt}>更新于 {relativeTime(change.updatedAt, now)}</time>
      </header>
      <div className="change-before-after">
        <div className="change-now">
          <span>现在会怎样</span>
          <p>{change.current}</p>
        </div>
        <span className="change-arrow" aria-hidden="true">→</span>
        <div className="change-want">
          <span>希望变成怎样</span>
          <p>{change.desired}</p>
        </div>
      </div>
      <div className="change-target-row">
        {change.target ? (
          <button type="button" className="change-target-button" onClick={() => onShowTarget(change.target as SourceSpotRef)}>
            <span aria-hidden="true">⌖</span>
            <span><small>它准备动的位置</small><strong>{describeSpot(change.target)}</strong></span>
            <i>看源码 →</i>
          </button>
        ) : <span className="change-no-target">这张卡还没有指向具体源码位置</span>}
        {change.target?.journeyId && change.target.stationId && (
          <span className="change-concept-pill">关联导览站点</span>
        )}
      </div>
      <EvidenceForChange change={change} jobs={jobs} now={now} />
    </article>
  )
}

/** The live lens: what the Agent reported, what it wants to change, and the trail it left. */
export function SourceLive({ journey, journeys, status, projectPath, readOnly, preparing, refreshKey, jobs, onPrepare }: SourceLiveProps) {
  const [pinnedLookId, setPinnedLookId] = useState<string | null>(null)
  const [targetFocus, setTargetFocus] = useState<SourceSpotRef | null>(null)
  const [focusData, setFocusData] = useState<FocusData>()
  const [showCoarseCode, setShowCoarseCode] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  const latest = journey.looks.at(-1)
  const pinnedLook = pinnedLookId ? journey.looks.find((look) => look.id === pinnedLookId) : undefined
  const activeLook: SourceLook | undefined = targetFocus ? undefined : pinnedLook || latest
  const activeTarget = targetFocus || activeLook?.target
  const activeVia = targetFocus ? undefined : activeLook?.via
  const isPinned = Boolean(pinnedLookId) || Boolean(targetFocus)
  const focusKey = spotSignature(activeTarget)
  const following = !isPinned

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (pinnedLookId && !journey.looks.some((look) => look.id === pinnedLookId)) setPinnedLookId(null)
  }, [pinnedLookId, journey.looks])

  useEffect(() => {
    setShowCoarseCode(false)
  }, [focusKey, activeLook?.id, targetFocus])

  useEffect(() => {
    if (!activeTarget) {
      setFocusData(undefined)
      return
    }
    let cancelled = false
    const target = activeTarget
    const key = spotSignature(target)
    setFocusData({ key, loading: true })
    const run = async () => {
      let guide: SourceGuideBase | undefined
      let source: Awaited<SourceReadResponse['source']> | undefined
      let unavailable: string | undefined
      let unavailableCode: string | undefined
      const common = projectPath ? { projectPath } : {}
      if (target.journeyId && target.stationId) {
        try {
          const station = await action<SourceStationResponse>({ operation: 'source_station', journeyId: target.journeyId, stationId: target.stationId, ...common })
          guide = station.guide
          if (target.kind === 'concept') {
            source = station.source
            unavailable = station.sourceUnavailable
            unavailableCode = station.sourceUnavailableCode
          }
        } catch (cause) {
          if (target.kind === 'concept') { unavailable = humanError(cause); unavailableCode = 'STATION_UNAVAILABLE' }
        }
      }
      if (target.kind === 'vanilla') {
        if (target.className) {
          try {
            const result = await action<SourceReadResponse>({
              operation: 'source_read',
              kind: 'vanilla',
              className: target.className,
              ...common,
              ...(target.member ? { member: target.member } : {}),
              ...(target.memberKind ? { memberKind: target.memberKind } : {}),
              ...(target.occurrence ? { occurrence: target.occurrence } : {})
            })
            source = result.source
          } catch (cause) {
            unavailable = humanError(cause)
            unavailableCode = 'SOURCE_READ_FAILED'
          }
        } else if (!unavailable) {
          unavailable = '这条位置没有记录类名，暂时无法展开源码。'
        }
      } else if (target.kind === 'mod') {
        if (target.path) {
          try {
            const result = await action<SourceReadResponse>({
              operation: 'source_read',
              kind: 'mod',
              path: target.path,
              ...common,
              ...(target.lineStart ? { lineStart: target.lineStart } : {}),
              ...(target.lineEnd ? { lineEnd: target.lineEnd } : {})
            })
            source = result.source
          } catch (cause) {
            unavailable = humanError(cause)
            unavailableCode = 'SOURCE_READ_FAILED'
          }
        } else if (!unavailable) {
          unavailable = '这条位置没有记录工程内文件路径。'
        }
      }
      if (!cancelled) setFocusData({ key, loading: false, ...(guide ? { guide } : {}), ...(source ? { source } : {}), ...(unavailable ? { unavailable } : {}), ...(unavailableCode ? { unavailableCode } : {}) })
    }
    void run()
    return () => { cancelled = true }
  }, [focusKey, projectPath, status.ready, refreshKey])

  const currentData = focusData?.key === focusKey ? focusData : undefined
  const fresh = lookIsFresh(activeLook, now)
  const changes = [...journey.changes].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
  const targetIsChangeFocus = Boolean(targetFocus) && Boolean(activeTarget)

  let lead = 'Agent 还没有上报位置'
  let statusMode: 'live' | 'paused' | 'stale' = 'stale'
  if (targetIsChangeFocus) { lead = '你点开了改动卡指向的位置'; statusMode = 'paused' }
  else if (pinnedLook) { lead = '你正在回看 Agent 走过的位置'; statusMode = 'paused' }
  else if (activeLook?.via === 'tool') { lead = fresh ? 'Agent 正在研究' : '最后一次看到'; statusMode = fresh ? 'live' : 'stale' }
  else if (activeLook?.via === 'api') { lead = fresh ? 'Agent 刚查过这个类' : '最后一次查阅'; statusMode = fresh ? 'live' : 'stale' }

  const lookStatusText = activeLook ? `${fresh ? '刚刚' : relativeTime(activeLook.at, now)}${activeVia === 'api' ? ' · 只到类级别' : ' · 精确到行'}` : ''

  function showTarget(target: SourceSpotRef) {
    setPinnedLookId(null)
    setTargetFocus(target)
  }

  function showLook(look: SourceLook) {
    setTargetFocus(null)
    setPinnedLookId(look.id)
  }

  function returnToCurrent() {
    setTargetFocus(null)
    setPinnedLookId(null)
  }

  const hasJourneyFootprints = journey.looks.some((look) => look.target.journeyId && look.target.stationId) || (activeTarget?.journeyId && activeTarget?.stationId)
  const footprintGroups = hasJourneyFootprints ? journeys.map((story) => {
    const visited = new Set<string>()
    for (const look of journey.looks) if (look.target.journeyId === story.id && look.target.stationId) visited.add(look.target.stationId)
    if (activeTarget?.journeyId === story.id && activeTarget.stationId) visited.add(activeTarget.stationId)
    return { story, visited }
  }).filter((group) => group.visited.size > 0) : []

  const nothingYet = journey.looks.length === 0 && journey.changes.length === 0

  return (
    <div className="source-live">
      {nothingYet ? (
        <div className="source-live-empty">
          <div className="live-empty-orb" aria-hidden="true"><span>◎</span></div>
          <div>
            <span className="source-mini-eyebrow">现场 · 等 Agent 留下足迹</span>
            <h2>Agent 还没有在这里留下足迹</h2>
            <p>当 Agent 用源码工具阅读 Minecraft 或模组源码、说明想改什么时，这里会显示它正在研究的真实位置。普通文件读取不会被猜成“正在看这里”。</p>
            {!status.ready && status.canPrepare && (
              <div className="live-empty-prepare">
                <button type="button" className="primary" disabled={readOnly || preparing} onClick={onPrepare}>{preparing ? '正在准备源码…' : '先在本机准备源码'}</button>
                <small>{readOnly ? '离线回看只能查看已经有的源码，不能启动准备。' : '准备好后，Agent 的位置就能在这里展开真实代码。'}</small>
              </div>
            )}
            {!status.ready && !status.canPrepare && <p className="source-small-note">{status.message}</p>}
          </div>
        </div>
      ) : (
        <>
          <div className="live-overview-line">
            <span className={`live-overview-chip is-${statusMode}`}><StatusDot mode={statusMode} />{lead}</span>
            {activeLook && <span className="live-overview-time">{lookStatusText}</span>}
            {isPinned && (latest
              ? <button type="button" className="live-return-button" onClick={returnToCurrent}>回到 Agent 当前位置</button>
              : <button type="button" className="live-return-button" onClick={returnToCurrent}>关闭这个位置</button>)}
          </div>

          <div className="live-layout">
            <div className="live-main">
              {activeTarget && (
                <section className="live-focus-card" aria-label="此刻 Agent 看到的位置">
                  <header className="live-focus-head">
                    <div>
                      <span className={`live-kind-pill via-${activeVia || 'change'}`}>{targetIsChangeFocus ? '改动卡的位置' : activeVia === 'api' ? '旁证 · 查过类签名' : 'Agent 上报 · 精确阅读'}</span>
                      <h3>{lead}</h3>
                    </div>
                    {activeLook && <time dateTime={activeLook.at}>{relativeTime(activeLook.at, now)}</time>}
                  </header>

                  {activeLook && (
                    <div className="live-reason-row">
                      <strong>{describeSpot(activeTarget, journeys)}</strong>
                      {activeLook.reason && <p>它说在找：<span>“{activeLook.reason}”</span></p>}
                    </div>
                  )}
                  {targetIsChangeFocus && (
                    <div className="live-reason-row">
                      <strong>{describeSpot(activeTarget, journeys)}</strong>
                      <p>这是你从改动卡点开的，不会跟着新上报跳走。</p>
                    </div>
                  )}

                  {pinnedLook && <div className="live-pinned-banner">已暂停跟随。你正在看自己选中的一条足迹，新上报不会把这里换走。</div>}

                  {currentData?.guide && (
                    <div className="live-guide-card">
                      <span>{currentData.guide.journey.title} · 第 {currentData.guide.stationIndex + 1} 站</span>
                      <strong>{currentData.guide.station.title}</strong>
                      <p>{currentData.guide.station.summary}</p>
                    </div>
                  )}

                  {activeVia === 'api' && !showCoarseCode && (
                    <div className="live-coarse-note">
                      <span className="live-coarse-icon" aria-hidden="true">i</span>
                      <div>
                        <strong>这次只记录到“查过这个类”</strong>
                        <p>它来自普通 API 查询，只能说明 Agent 查过 {activeTarget.className || '这个类'} 的签名，不代表读到了具体哪一行。想看这个类现在的代码，可以展开。</p>
                        <button type="button" onClick={() => setShowCoarseCode(true)}>展开这个类看看</button>
                      </div>
                    </div>
                  )}

                  {activeVia === 'api' && showCoarseCode && (
                    <p className="source-small-note live-coarse-expanded">你主动展开了这个类；这里仍然只是旁证，不能判断 Agent 读过哪几行。</p>
                  )}

                  {(!activeVia || activeVia === 'tool' || showCoarseCode || targetIsChangeFocus) && (
                    <>
                      {currentData?.loading && <div className="source-reading-placeholder" role="status"><span className="source-spinner" />正在展开这一处真实源码…</div>}
                      {!currentData?.loading && currentData?.source && (
                        <div className="source-reading live-reading">
                          <SourceReader source={currentData.source} hideMembers />
                        </div>
                      )}
                      {!currentData?.loading && !currentData?.source && currentData?.unavailable && (
                        <div className="source-unavailable" role={currentData.unavailableCode === 'SOURCE_READ_FAILED' ? 'alert' : undefined}>
                          <strong>这里的源码暂时没有展开</strong>
                          <p>{currentData.unavailable}</p>
                          {currentData.unavailableCode === 'SOURCE_NOT_READY' && status.canPrepare && (
                            <div className="source-prepare-action is-compact">
                              <button type="button" className="primary" disabled={readOnly || preparing} onClick={onPrepare}>{preparing ? '正在准备源码…' : '在本机准备源码'}</button>
                              {readOnly && <small>离线回看不能启动准备。</small>}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}

              <section className="live-change-section" aria-label="Agent 想改什么">
                <div className="live-section-head">
                  <div>
                    <span className="source-mini-eyebrow">想让源码变成什么样</span>
                    <h3>从“现在”到“希望”</h3>
                  </div>
                  <span className="live-count-pill">{changes.length} 张改动卡</span>
                </div>
                {changes.length === 0 ? (
                  <div className="live-changes-empty">
                    <p>Agent 还没有说明改动目标。这里只展示它主动写下的“现在会怎样 → 希望变成怎样”，不会从文件变化反推它的想法。</p>
                  </div>
                ) : (
                  <div className="live-change-list">
                    {changes.map((change) => (
                      <ChangeCard
                        key={change.id}
                        change={change}
                        jobs={jobs}
                        now={now}
                        active={!targetFocus ? false : spotSignature(targetFocus) === spotSignature(change.target)}
                        onShowTarget={showTarget}
                      />
                    ))}
                  </div>
                )}
              </section>
            </div>

            <aside className="live-side">
              {footprintGroups.length > 0 && (
                <section className="live-footprints" aria-label="故事地图上的足迹">
                  <div className="live-side-head"><h3>地图上的足迹</h3><small>Agent 走到过的导览站点</small></div>
                  {footprintGroups.map(({ story, visited }) => (
                    <div key={story.id} className={`live-footprint-story accent-${story.accent}`}>
                      <strong>{story.title}</strong>
                      <div className="live-footprint-dots" aria-label={`走过 ${visited.size} / ${story.stations.length} 站`}>
                        {story.stations.map((station, index) => {
                          const current = activeTarget?.journeyId === story.id && activeTarget?.stationId === station.id
                          return (
                            <span
                              key={station.id}
                              className={`${visited.has(station.id) ? 'is-visited' : ''}${current ? ' is-current' : ''}`}
                              title={`第 ${index + 1} 站 · ${station.title}${visited.has(station.id) ? '（走过）' : ''}`}
                            >
                              {index + 1}
                            </span>
                          )
                        })}
                      </div>
                      <small>{visited.size} / {story.stations.length} 站</small>
                    </div>
                  ))}
                </section>
              )}

              <section className="live-trail" aria-label="Agent 走过的路">
                <div className="live-side-head">
                  <h3>走过的路</h3>
                  <small>{following && journey.looks.length > 0 ? '正在跟随最新一条；点足迹可暂停' : '选择一条足迹回看'}</small>
                </div>
                {journey.looks.length === 0 ? (
                  <p className="live-side-empty">还没有精确阅读足迹。Agent 用源码工具阅读后，会一条条留在这里。</p>
                ) : (
                  <ol className="live-trail-list">
                    {[...journey.looks].reverse().map((look) => {
                      const selected = targetFocus ? false : pinnedLook ? pinnedLook.id === look.id : look.id === latest?.id
                      return (
                        <li key={look.id}>
                          <button type="button" aria-pressed={selected} className={selected ? 'selected' : ''} onClick={() => showLook(look)}>
                            <div className="trail-meta">
                              <time dateTime={look.at}>{clockTime(look.at)} · {relativeTime(look.at, now)}</time>
                              <span className={`trail-via via-${look.via}`}>{look.via === 'api' ? '查类签名' : '精确阅读'}</span>
                            </div>
                            <strong>{describeSpot(look.target, journeys)}</strong>
                            {look.target.journeyId && look.target.stationId && (
                              <small className="trail-station">{journeys.find((story) => story.id === look.target.journeyId)?.title || '导览站点'}</small>
                            )}
                            {look.reason && <p>“{look.reason}”</p>}
                            {look.via === 'api' && <small className="trail-note">只到类级别，不冒充逐行阅读</small>}
                          </button>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </section>
            </aside>
          </div>
        </>
      )}
    </div>
  )
}
