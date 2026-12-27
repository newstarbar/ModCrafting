import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { PanelEmptyState, PanelErrorState } from '../../shell/PanelState.tsx'
import { AtlasLeaf } from './AtlasLeaf.tsx'
import { AtlasSide, type AtlasInspected } from './AtlasSide.tsx'
import { AtlasStage, type AtlasView } from './AtlasStage.tsx'
import { useAtlas } from './useAtlas.ts'
import {
  CHANGE_FLAG,
  changeTone,
  humanError,
  insideLine,
  lookIsFresh,
  type AtlasHit,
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
export function AtlasPanel({ sessionId, projectPath, liveJourney, jobs = [], agentSuggestion, onGoToSuggestion, onDismissSuggestion }: AtlasPanelProps) {
  const atlas = useAtlas(sessionId, projectPath, liveJourney?.revision)
  const { cached, node, loadMore, relations, search, reload, live, status, loading, error, version } = atlas
  const [detail, setDetail] = useState<AtlasNodeDetail>()
  const [view, setView] = useState<AtlasView>('cards')
  const [following, setFollowing] = useState(true)
  const [inspected, setInspected] = useState<AtlasInspected>()
  const [opening, setOpening] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [openError, setOpenError] = useState('')
  const [now, setNow] = useState(() => Date.now())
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
    if (loading) return
    const hit = cached(currentRef.current)
    if (hit) { setDetail(hit); setOpenError('') }
    else if (!detailRef.current) go(currentRef.current, { keepFollowing: true })
  }, [version, loading, cached, go])

  const follow = useMemo(() => followSpot(live), [live])
  useEffect(() => {
    if (!follow || !following || !detailRef.current) return
    if (followed.current === follow.key) return
    followed.current = follow.key
    if (follow.id !== currentRef.current) go(follow.id, { keepFollowing: true })
  }, [follow, following, detail, go])

  const { markers, focusId } = useMemo(() => (detail ? buildMarkers(live, now, detail) : { markers: new Map<string, AtlasMarker>() }), [live, now, detail])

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

  const isLeaf = Boolean(detail && detail.childTotal === 0)
  const depth = detail ? detail.trail.length - 1 : 0
  const modNote = status && status.modFileCount > 0
    ? `你的模组有 ${status.modFileCount} 个源文件；有了游戏包之后，它们会出现在「你的模组」里，并连到它们改写的原版类。`
    : '图谱只读取本机已有的游戏包，不会联网下载，也不会改动工程。'

  let main: ReactNode
  if (loading && !detail) {
    main = (
      <div className="atlas-waiting" role="status">
        <span className="atlas-waiting-mark" aria-hidden="true" />
        <p>正在读取本机的 Minecraft 游戏包…</p>
      </div>
    )
  } else if (detail && status && !status.ready) {
    main = <PanelEmptyState title="还没有游戏包" description={status.message} hint={modNote} />
  } else if (detail && openError) {
    main = <PanelErrorState title="这张卡片打不开" message={openError} retry={() => go('root')} retryLabel="回到顶层" />
  } else if (detail) {
    main = (
      <>
        {!isLeaf && (
          <p className="atlas-level">
            <strong>{detail.node.name}</strong>
            <span>{detail.node.gloss}</span>
            <small>{insideLine(detail.node)}</small>
          </p>
        )}
        <AtlasStage
          detail={detail}
          view={view}
          leaf={isLeaf ? <AtlasLeaf detail={detail} relations={detail.relations} onOpen={go} /> : undefined}
          focusId={focusId}
          markers={markers}
          onOpen={go}
          onInspect={inspect}
          {...(detail.childTotal > detail.children.length ? { onLoadMore: () => { void more() } } : {})}
          loadingMore={loadingMore}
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
    <section className="atlas-workspace" aria-label="源码图谱" onKeyDown={onKeyDown}>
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
              {detail?.trail.map((step, index) => (
                <span key={step.id} className="atlas-crumb-wrap">
                  {index > 0 && <span className="atlas-crumb-sep" aria-hidden="true">›</span>}
                  {index === detail.trail.length - 1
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
          live={live}
          now={now}
          following={following}
          onFollow={() => { if (follow) go(follow.id, { keepFollowing: true }); setFollowing(true) }}
          onGoTo={go}
          inspected={inspected}
          jobs={jobs}
          hideRelations={isLeaf}
        />
      </div>
    </section>
  )
}
