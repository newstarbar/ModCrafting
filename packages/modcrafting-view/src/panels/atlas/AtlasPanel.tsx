import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { action } from '../../client.ts'
import { PanelEmptyState, PanelErrorState } from '../../shell/PanelState.tsx'
import { AtlasLeaf } from './AtlasLeaf.tsx'
import { AtlasSide, type AtlasInspected } from './AtlasSide.tsx'
import { AtlasStage, type AtlasView, type FilmMotionState } from './AtlasStage.tsx'
import { ParallelSourceStage } from './ParallelSourceStage.tsx'
import { useAtlas } from './useAtlas.ts'
import {
  buildFrameInspected,
  buildFrameLive,
  filmFrameAt,
  laneFrameAt,
  nodeViewForFocus,
  parallelClockAt
} from './filmJourneyView.ts'
import {
  CHANGE_FLAG,
  changeTone,
  humanError,
  insideLine,
  lookIsFresh,
  type AtlasHit,
  type AtlasJourneyResponse,
  type AtlasLive,
  type AtlasMarker,
  type AtlasNodeDetail,
  type AtlasPanelProps,
  type AtlasTone
} from './types.ts'

/** When two reports touch one card, the one that changes it wins over the one that only reads it. */
const TONE_RANK: Record<AtlasTone, number> = { inspect: 0, edit: 1, verify: 2, blocked: 3 }

interface Marked { markers: Map<string, AtlasMarker>; focusId?: string }

/**
 * Which cards on the current level the Agent is behind, and what it is doing there.
 *
 * A report names a card somewhere in the tree. The card on this level that
 * contains it (or is it) gets the mark, so the Agent stays visible from any
 * depth without the page jumping.
 */
function buildMarkers(live: AtlasLive, now: number, detail: AtlasNodeDetail): Marked {
  const markers = new Map<string, AtlasMarker>()
  const onLevel = new Set(detail.children.map((child) => child.id))
  const put = (trail: ReadonlyArray<{ id: string }>, nodeId: string | undefined, tone: AtlasTone, label: string, weakLabel: string): boolean => {
    if (!nodeId) return false
    for (let i = trail.length - 1; i >= 0; i -= 1) {
      const id = trail[i].id
      if (id === detail.node.id) return false
      if (!onLevel.has(id)) continue
      const strong = id === nodeId
      const previous = markers.get(id)
      const wins = !previous || TONE_RANK[tone] > TONE_RANK[previous.tone] || (tone === previous.tone && strong && !previous.strong)
      if (wins) markers.set(id, { tone, label: strong ? label : weakLabel, strong })
      return strong
    }
    return false
  }

  const look = live.looks.at(-1)
  const fresh = look ? lookIsFresh(look.at, now) : false
  const focused = look ? put(look.trail, look.nodeId, 'inspect', fresh ? '正在看' : '上次在这', '它在里面') : false

  for (const change of [...live.changes].slice(-3)) {
    const tone = changeTone(change.status)
    const label = CHANGE_FLAG[change.status]
    put(change.trail, change.nodeId, tone, label, `里面${label}`)
    for (const modId of change.modNodeIds) put([{ id: 'root' }, { id: modId }], modId, tone, label, `里面${label}`)
  }
  return { markers, ...(focused && look?.nodeId ? { focusId: look.nodeId } : {}) }
}

/** Where following the Agent should stand: one level above the card it reported. */
function followSpot(live: AtlasLive): { key: string; id: string } | undefined {
  const look = live.looks.at(-1)
  const change = live.changes.at(-1)
  const lookAt = look ? Date.parse(look.at) || 0 : 0
  const changeAt = change ? Date.parse(change.updatedAt) || 0 : 0
  const pick = change && change.nodeId && changeAt > lookAt ? { id: change.id, status: change.status, nodeId: change.nodeId, trail: change.trail } : look
  if (!pick?.nodeId || pick.trail.length < 2) return undefined
  return { key: `${pick.id}:${'status' in pick ? pick.status : ''}`, id: pick.trail[pick.trail.length - 2].id }
}

/** Shared in-memory cache so adjacent/interleaved source scenes reuse the same prefetched journey without re-loading. */
const journeyCache = new Map<string, Promise<AtlasJourneyResponse>>()
const journeyResolved = new Map<string, AtlasJourneyResponse>()

function mappingLabel(mapping: string): string {
  return mapping === 'yarn' ? 'Yarn 映射' : mapping === 'mojmap' ? 'Mojmap 映射' : ''
}

/**
 * The source atlas: a map of nested cards over the real Minecraft game jar and
 * the project's own Java files, plus what the Agent reported doing to them.
 *
 * The page has two halves. The stage is the map; the side column says what the
 * Agent is doing and what the hovered card is connected to. Nothing else is on
 * screen, so the map stays the thing you look at.
 */
export function AtlasPanel({ sessionId, projectPath, liveJourney, jobs = [], agentSuggestion, onGoToSuggestion, onDismissSuggestion, stageFocus, stageTour }: AtlasPanelProps) {
  const atlas = useAtlas(sessionId, projectPath, liveJourney?.revision, stageFocus)
  const { cached, node, loadMore, relations, search, reload, live, status, loading, error, version } = atlas
  const [detail, setDetail] = useState<AtlasNodeDetail>()
  const [view, setView] = useState<AtlasView>('cards')
  const [following, setFollowing] = useState(true)
  const [inspected, setInspected] = useState<AtlasInspected>()
  const [opening, setOpening] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [openError, setOpenError] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const [tour, setTour] = useState<AtlasJourneyResponse & { key: string } | undefined>(undefined)
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<AtlasHit[]>([])
  const [searching, setSearching] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const currentRef = useRef('root')
  const detailRef = useRef<AtlasNodeDetail | undefined>(undefined)
  detailRef.current = detail
  const navSeq = useRef(0)
  const inspectSeq = useRef(0)
  const inspectTimer = useRef(0)
  const searchSeq = useRef(0)
  const followed = useRef('')

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 10_000)
    return () => window.clearInterval(timer)
  }, [])

  // Process-reel source scenes: fetch ONE continuous journey plan for the whole film and reuse it across scenes.
  const tourKey = stageTour?.key
  const journeyScenesJson = stageTour ? JSON.stringify(stageTour.journeyScenes) : ''
  const journeyCacheKey = `${sessionId}|${projectPath || ''}|${journeyScenesJson}`
  // Synchronous cache hit keeps `tour` populated across interleaved non-source scenes (zero loading flash).
  const cachedResolved = journeyResolved.get(journeyCacheKey)
  const resolvedTour = tour && tour.key === journeyCacheKey ? tour : cachedResolved ? { ...cachedResolved, key: journeyCacheKey } : undefined
  useEffect(() => {
    if (!stageTour || resolvedTour) return
    let active = true
    const parsedScenes = (() => { try { return JSON.parse(journeyScenesJson) as typeof stageTour.journeyScenes } catch { return [] } })()
    if (!parsedScenes.length) return
    let promise = journeyCache.get(journeyCacheKey)
    if (!promise) {
      promise = action<AtlasJourneyResponse>({
        operation: 'atlas_tour',
        ...(projectPath ? { projectPath } : {}),
        journeyScenes: parsedScenes
      } as never).catch((error) => {
        journeyCache.delete(journeyCacheKey)
        throw error
      })
      journeyCache.set(journeyCacheKey, promise)
    }
    void promise
      .then((response) => {
        if (!response?.ok || response.mode !== 'journey') return
        journeyResolved.set(journeyCacheKey, response)
        if (active) setTour({ ...response, key: journeyCacheKey })
      })
      .catch(() => { /* real atlas stays visible if the planner fails */ })
    return () => { active = false }
  }, [stageTour, journeyCacheKey, journeyScenesJson, projectPath, resolvedTour])

  // A new project or session starts at the top, following again.
  useEffect(() => {
    currentRef.current = 'root'
    navSeq.current += 1
    followed.current = ''
    setDetail(undefined)
    setInspected(undefined)
    setOpenError('')
    setFollowing(true)
  }, [sessionId, projectPath])

  /** Go to a card. The user travelling stops following; the Agent's own moves do not. */
  const go = useCallback((id: string, options: { keepFollowing?: boolean } = {}): void => {
    if (!options.keepFollowing) setFollowing(false)
    setInspected(undefined)
    setOpenError('')
    currentRef.current = id
    const hit = cached(id)
    if (hit) { setDetail(hit); return }
    const seq = ++navSeq.current
    setOpening(true)
    void node(id).then((next) => {
      if (seq !== navSeq.current) return
      setOpening(false)
      if (next) setDetail(next)
      else setOpenError('这张卡片现在打不开，索引可能刚刚更新了。回到顶层再进来一次。')
    }).catch((cause) => {
      if (seq !== navSeq.current) return
      setOpening(false)
      setOpenError(humanError(cause))
    })
  }, [cached, node])

  // The cache changed under us (first load, a mod file edited, more cards loaded).
  useEffect(() => {
    if (loading || stageTour) return
    const hit = cached(currentRef.current)
    if (hit) { setDetail(hit); setOpenError('') }
    else if (!detailRef.current) go(currentRef.current, { keepFollowing: true })
  }, [version, loading, cached, go, stageTour])

  const follow = useMemo(() => followSpot(live), [live])
  useEffect(() => {
    if (stageTour || !follow || !following || !detailRef.current) return
    if (followed.current === follow.key) return
    followed.current = follow.key
    if (follow.id !== currentRef.current) go(follow.id, { keepFollowing: true })
  }, [stageTour, follow, following, detail, go])

  const tourReady = Boolean(stageTour && resolvedTour && resolvedTour.scenes[stageTour.activeSceneId])
  const activePlan = tourReady && stageTour && resolvedTour ? resolvedTour.scenes[stageTour.activeSceneId] : undefined
  const sceneDuration = Math.max(600, stageTour?.durationMs || activePlan?.durationMs || 5200)
  const clock = stageTour
    ? filmFrameAt(activePlan, Math.min(sceneDuration, Math.max(0, stageTour.timeMs)), sceneDuration)
    : undefined
  const currentFrame = clock?.frame
  const fromFrame = clock?.fromFrame
  const filmOutLevel = useMemo(() => {
    if (!clock || clock.progress === null || !currentFrame || !fromFrame || !resolvedTour) return undefined
    if (fromFrame.levelId === currentFrame.levelId) return undefined
    const outDetail = resolvedTour.details[fromFrame.levelId]
    return outDetail ? { detail: outDetail } : undefined
  }, [clock, currentFrame, fromFrame, resolvedTour])
  const levelDetail = currentFrame && resolvedTour ? resolvedTour.details[currentFrame.levelId] : undefined
  const fromLevelDetail = fromFrame && resolvedTour ? resolvedTour.details[fromFrame.levelId] : undefined
  // Only focus a card that actually lives on this level (nested blocks live inside their parent tile).
  const focusOnThisLevel = useMemo(() => {
    if (!levelDetail || !currentFrame) return undefined
    const fid = currentFrame.focusId
    if (!fid) return undefined
    if (levelDetail.children.some((c) => c.id === fid)) return fid
    for (const child of levelDetail.children) {
      if (child.preview.some((p) => p.id === fid)) return fid
      // Also block id inside nested preview list of the tile may be matched by AtlasStage findRect.
    }
    return undefined
  }, [levelDetail, currentFrame])
  const focusNode = currentFrame ? nodeViewForFocus(currentFrame.focusId, levelDetail, resolvedTour?.details || {}) : undefined
  const displayDetail = levelDetail ?? detail
  const accent: 'read' | 'write' | 'trace' = !currentFrame
    ? 'read'
    : clock?.kind === 'patch' ? 'write' : clock?.kind === 'trace' || clock?.kind === 'jump' ? 'trace' : 'read'
  // Writing scenes keep the amber accent for card tinting via the wrapper class, while motion uses palette colour.
  const motionAccent: 'read' | 'write' | 'trace' = clock?.kind === 'patch' ? 'write' : clock?.kind === 'trace' || clock?.kind === 'jump' ? 'trace' : 'read'
  void accent

  const beatProgress = useMemo(() => {
    if (!clock || !activePlan || !clock.frame) return (stageTour?.timeMs || 0) / Math.max(1, sceneDuration)
    const beat = activePlan.beats.find((b) => (stageTour?.timeMs || 0) >= b.from && (stageTour?.timeMs || 0) <= b.to)
      || activePlan.beats[Math.min(activePlan.beats.length - 1, clock.segmentIndex)]
    if (!beat || beat.to <= beat.from) return 0.5
    return Math.max(0, Math.min(1, ((stageTour?.timeMs || 0) - beat.from) / (beat.to - beat.from)))
  }, [clock, activePlan, stageTour?.timeMs, sceneDuration])

  const filmMotion: FilmMotionState | undefined = stageTour
    ? (tourReady && currentFrame
      ? {
          progress: clock?.progress ?? null,
          kind: (clock?.motion || 'hold') as FilmMotionState['kind'],
          ...(fromFrame?.focusId ? { fromFocusId: fromFrame.focusId } : {}),
          beatProgress,
          accent: motionAccent,
          ...(currentFrame.linkId ? {
            link: {
              targetId: currentFrame.linkId,
              label: currentFrame.linkLabel || '关联',
              name: currentFrame.linkName || currentFrame.linkId,
              nature: currentFrame.linkNature || '卡片',
              progress: clock?.progress ?? null
            }
          } : {}),
          ...(currentFrame.note ? { note: currentFrame.note } : {}),
          ...(currentFrame.stepIndex !== undefined ? { stepIndex: currentFrame.stepIndex } : {}),
          ...(focusNode ? { tag: `${focusNode.nature} · ${focusNode.name}` } : {})
        }
      : undefined)
    : undefined

  const isParallelPlan = Boolean(stageTour && activePlan?.mode === 'parallel' && activePlan?.parallel && resolvedTour)
  const parallelClock = useMemo(() => (isParallelPlan && activePlan && stageTour ? parallelClockAt(activePlan, stageTour.timeMs, sceneDuration) : undefined), [isParallelPlan, activePlan, stageTour, sceneDuration])
  const parallelPrimaryFrame: typeof currentFrame = useMemo(() => {
    if (!activePlan?.parallel || !parallelClock || !isParallelPlan) return undefined
    if (parallelClock.inConverge) return activePlan.parallel.summaryFrame
    const firstLane = activePlan.parallel.lanes[0]
    return firstLane ? laneFrameAt(firstLane.frames, parallelClock.lanesClock, parallelClock.lanesWindowEnd).frame : activePlan.parallel.summaryFrame
  }, [activePlan, parallelClock, isParallelPlan])

  const effectiveLive: AtlasLive = useMemo(() => {
    if (!stageTour || !resolvedTour || !activePlan) return live
    if (isParallelPlan && activePlan.parallel && parallelClock) {
      const base = activePlan.live
      if (parallelClock.inConverge) {
        const sf = activePlan.parallel.summaryFrame
        return buildFrameLive(base, sf, resolvedTour.details[sf.levelId], resolvedTour.details, new Date(0).toISOString())
      }
      const looks: AtlasLive['looks'] = activePlan.parallel.lanes.map((lane, i) => {
        const f = laneFrameAt(lane.frames, parallelClock.lanesClock, parallelClock.lanesWindowEnd).frame
        const lvl = resolvedTour.details[f.levelId]
        const baseLive = buildFrameLive({ looks: [], changes: [] }, f, lvl, resolvedTour.details, new Date(0).toISOString())
        const look = baseLive.looks[0]
        return { ...look, id: `parallel_${lane.id}_${i}_${f.levelId}_${f.stepIndex ?? 0}`, reason: `【${lane.title}】${f.note || lane.subtitle}` }
      })
      return { looks, changes: base.changes }
    }
    if (!currentFrame) return activePlan.live
    return buildFrameLive(activePlan.live, currentFrame, levelDetail, resolvedTour.details, new Date(0).toISOString())
  }, [stageTour, resolvedTour, activePlan, currentFrame, levelDetail, live, isParallelPlan, parallelClock])

  const filmInspected = useMemo(() => {
    if (!stageTour || !resolvedTour) return undefined
    if (isParallelPlan && parallelPrimaryFrame) return buildFrameInspected(parallelPrimaryFrame, resolvedTour.details[parallelPrimaryFrame.levelId], resolvedTour.details)
    if (!currentFrame) return undefined
    return buildFrameInspected(currentFrame, levelDetail, resolvedTour.details)
  }, [stageTour, currentFrame, levelDetail, resolvedTour, isParallelPlan, parallelPrimaryFrame])

  const { markers, focusId } = useMemo(() => {
    if (!displayDetail) return { markers: new Map<string, AtlasMarker>() as Map<string, AtlasMarker>, focusId: undefined }
    if (stageTour) return { markers: new Map<string, AtlasMarker>(), focusId: focusOnThisLevel }
    return buildMarkers(effectiveLive, now, displayDetail)
  }, [effectiveLive, now, displayDetail, stageTour, focusOnThisLevel])

  // Keep prefetch details warm in `useAtlas` cache too when navigation is used outside tour.
  void detailRef
  void fromLevelDetail
  const caption = activePlan?.caption || ''
  const stageLabel = isParallelPlan ? (parallelClock?.inConverge ? '汇总定位' : '三路并行检索') : clock?.kind === 'patch' ? '正在处理' : clock?.kind === 'trace' ? '追踪机制' : clock?.kind === 'jump' ? '跳转关联' : '正在查看'

  /** Hovering a card asks what it is connected to; resting briefly avoids a request per pixel crossed. */
  const inspect = useCallback((id?: string): void => {
    window.clearTimeout(inspectTimer.current)
    const seq = ++inspectSeq.current
    if (!id) { setInspected(undefined); return }
    const card = detailRef.current?.children.find((child) => child.id === id)
    if (!card) { setInspected(undefined); return }
    setInspected({ node: card, relations: [], loading: true })
    inspectTimer.current = window.setTimeout(() => {
      void relations(id).then((rows) => {
        if (seq === inspectSeq.current) setInspected({ node: card, relations: rows || [], loading: false })
      }).catch(() => {
        if (seq === inspectSeq.current) setInspected({ node: card, relations: [], loading: false })
      })
    }, 160)
  }, [relations])

  useEffect(() => () => window.clearTimeout(inspectTimer.current), [])

  const more = useCallback(async (): Promise<void> => {
    setLoadingMore(true)
    try {
      await loadMore(currentRef.current)
    } catch (cause) {
      setOpenError(humanError(cause))
    } finally {
      setLoadingMore(false)
    }
  }, [loadMore])

  useEffect(() => {
    const text = query.trim()
    const seq = ++searchSeq.current
    if (!text) { setHits([]); setSearching(false); return }
    setSearching(true)
    const timer = window.setTimeout(() => {
      void search(text).then((rows) => {
        if (seq !== searchSeq.current) return
        setHits(rows); setSearching(false)
      }).catch(() => {
        if (seq !== searchSeq.current) return
        setHits([]); setSearching(false)
      })
    }, 220)
    return () => window.clearTimeout(timer)
  }, [query, search])

  const openHit = (hit: AtlasHit): void => {
    setSearchOpen(false)
    setQuery('')
    setHits([])
    go(hit.id)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    if (searchOpen) { setSearchOpen(false); return }
    const trail = detailRef.current?.trail
    if (trail && trail.length > 1) { event.preventDefault(); go(trail[trail.length - 2].id) }
  }

  const back = (): void => {
    const trail = detailRef.current?.trail
    if (trail && trail.length > 1) go(trail[trail.length - 2].id)
  }

  const isLeaf = Boolean(displayDetail && displayDetail.childTotal === 0)
  const depth = displayDetail ? displayDetail.trail.length - 1 : 0
  const modNote = status && status.modFileCount > 0
    ? `你的模组有 ${status.modFileCount} 个源文件；有了游戏包之后，它们会出现在「你的模组」里，并连到它们改写的原版类。`
    : '图谱只读取本机已有的游戏包，不会联网下载，也不会改动工程。'

  const parallelStageActive = Boolean(stageTour && tourReady && isParallelPlan && activePlan && resolvedTour)
  let main: ReactNode
  if (parallelStageActive && activePlan && resolvedTour && stageTour) {
    main = <ParallelSourceStage plan={activePlan} details={resolvedTour.details} timeMs={stageTour.timeMs} durationMs={sceneDuration} />
  } else if (loading && !displayDetail) {
    main = (
      <div className="atlas-waiting" role="status">
        <span className="atlas-waiting-mark" aria-hidden="true" />
        <p>正在读取本机的 Minecraft 游戏包…</p>
      </div>
    )
  } else if (displayDetail && status && !status.ready) {
    main = <PanelEmptyState title="还没有游戏包" description={status.message} hint={modNote} />
  } else if (displayDetail && openError) {
    main = <PanelErrorState title="这张卡片打不开" message={openError} retry={() => go('root')} retryLabel="回到顶层" />
  } else if (displayDetail) {
    main = (
      <>
        {!isLeaf && (
          <p className="atlas-level">
            <strong>{displayDetail.node.name}</strong>
            <span>{displayDetail.node.gloss}</span>
            <small>{insideLine(displayDetail.node)}</small>
          </p>
        )}
        <AtlasStage
          detail={displayDetail}
          view={view}
          leaf={isLeaf ? <AtlasLeaf detail={displayDetail} relations={displayDetail.relations} onOpen={go} {...(currentFrame?.stepIndex !== undefined ? { activeStep: currentFrame.stepIndex } : {})} /> : undefined}
          {...(focusId ? { focusId } : {})}
          markers={markers}
          onOpen={go}
          onInspect={inspect}
          {...(displayDetail.childTotal > displayDetail.children.length && !stageTour ? { onLoadMore: () => { void more() } } : {})}
          loadingMore={loadingMore}
          {...(filmMotion ? { filmMotion } : {})}
          {...(filmOutLevel ? { filmOutLevel } : {})}
        />
      </>
    )
  } else if (error) {
    main = <PanelErrorState title="源码图谱" message={error} hint="确认工作台仍在本机运行后重试。" retry={reload} />
  } else {
    main = <div className="atlas-waiting" role="status"><p>正在打开图谱…</p></div>
  }

  const showHits = searchOpen && query.trim().length > 0

  return (
    <section className={`atlas-workspace${isParallelPlan ? ' film-source-parallel' : ''}`} aria-label="源码图谱" onKeyDown={onKeyDown} data-tour={stageTour ? (tourReady ? 'ready' : 'loading') : undefined}>
      {agentSuggestion && (
        <div className="atlas-suggest" role="status">
          <span>Agent 正在把工作推向「{agentSuggestion.label}」。</span>
          <div>
            <button type="button" onClick={onGoToSuggestion}>去看看</button>
            <button type="button" onClick={onDismissSuggestion}>留在这里</button>
          </div>
        </div>
      )}

      <div className="atlas-body">
        <div className="atlas-main">
          <header className="atlas-bar">
            <nav className="atlas-crumbs" aria-label="所在位置">
              {depth > 0 && <button type="button" className="atlas-back" onClick={back} aria-label="返回上一级" title="返回上一级（Esc）">‹</button>}
              {isParallelPlan ? ['Minecraft', '源码图谱', '并行查找'].map((label, index, arr) => (
                <span key={label} className="atlas-crumb-wrap">{index > 0 && <span className="atlas-crumb-sep" aria-hidden="true">›</span>}{index === arr.length - 1 ? <span className="atlas-crumb is-current">{label}</span> : <span className="atlas-crumb">{label}</span>}</span>
              )) : displayDetail?.trail.map((step, index) => (
                <span key={step.id} className="atlas-crumb-wrap">
                  {index > 0 && <span className="atlas-crumb-sep" aria-hidden="true">›</span>}
                  {index === displayDetail.trail.length - 1
                    ? <span className="atlas-crumb is-current" aria-current="location">{step.name}</span>
                    : <button type="button" className="atlas-crumb" onClick={() => go(step.id)}>{step.name}</button>}
                </span>
              ))}
              {opening && <span className="atlas-opening" role="status">正在进入…</span>}
            </nav>

            <div className="atlas-tools">
              <div className="atlas-search">
                <input
                  type="search"
                  value={query}
                  aria-label="搜索图谱"
                  placeholder="搜名称或白话：右键方块、Camera…"
                  autoComplete="off"
                  onFocus={() => setSearchOpen(true)}
                  onChange={(event) => { setQuery(event.target.value); setSearchOpen(true) }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && showHits && hits[0]) { event.preventDefault(); openHit(hits[0]) }
                  }}
                />
                {showHits && (
                  <ul className="atlas-hits" aria-label="搜索结果">
                    {searching && <li className="atlas-hit is-quiet">正在找…</li>}
                    {!searching && hits.length === 0 && <li className="atlas-hit is-quiet">没有找到「{query.trim()}」。换个说法试试，比如「登记物品」。</li>}
                    {hits.map((hit) => (
                      <li key={hit.id}>
                        <button type="button" onClick={() => openHit(hit)}>
                          <span className="atlas-hit-name">{hit.name}</span>
                          <span className="atlas-hit-nature">{hit.nature}</span>
                          <span className="atlas-hit-gloss">{hit.gloss}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="atlas-switch" role="group" aria-label="显示方式">
                <button type="button" aria-pressed={view === 'cards'} onClick={() => setView('cards')}>卡片</button>
                <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>列表</button>
              </div>
            </div>
          </header>

          {main}

          {status && status.ready && (
            <footer className="atlas-foot">
              <span>
                {[`Minecraft ${status.minecraftVersion}`.trim(), mappingLabel(status.mapping), `${status.classCount.toLocaleString('zh-CN')} 个类`, `${status.packageCount.toLocaleString('zh-CN')} 个包`, `你的模组 ${status.modFileCount} 个文件`].filter(Boolean).join(' · ')}
              </span>
              <span className="atlas-foot-hint">点卡片进入，按 Esc 返回上一级</span>
            </footer>
          )}
        </div>

        <AtlasSide
          live={effectiveLive}
          now={now}
          following={following}
          onFollow={() => { if (follow) go(follow.id, { keepFollowing: true }); setFollowing(true) }}
          onGoTo={go}
          inspected={stageTour ? filmInspected : inspected}
          jobs={jobs}
          hideRelations={isParallelPlan ? false : isLeaf}
          {...(stageTour ? {
            film: {
              caption,
              stageLabel,
              ...(isParallelPlan && activePlan?.parallel && parallelClock && !parallelClock.inConverge ? {
                parallelItems: activePlan.parallel.lanes.map((lane) => {
                  const f = laneFrameAt(lane.frames, parallelClock.lanesClock, parallelClock.lanesWindowEnd).frame
                  return { title: lane.title, text: f.note || lane.subtitle, accent: lane.accent as 'read' | 'write' | 'trace' }
                })
              } : {}),
              ...(currentFrame?.linkId ? { linkTargetId: currentFrame.linkId } : {}),
              ...(currentFrame?.note ? { focusNote: currentFrame.note } : {}),
              rhythm: (stageTour.timeMs % 1000) / 1000 + Math.floor(stageTour.timeMs / 1000) * 0.35
            }
          } : {})}
        />
      </div>
    </section>
  )
}
