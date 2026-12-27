import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { action } from '../../client.ts'
import type { SourceReadResult, SourceStatus } from '../../../../modcrafting-core/src/source/read.ts'
import { safeLocalGet, safeLocalSet } from '../../ui-utils.ts'
import { SourceReader } from './SourceReader.tsx'
import { MiniLab, StationArt } from './StationArt.tsx'
import {
  humanError,
  type SourceGuideBase,
  type SourceJourney,
  type SourceReadResponse,
  type SourceSearchResponse,
  type SourceStation,
  type SourceStationResponse
} from './types.ts'

const VISITED_KEY = 'modcrafting-source-visited:v1'
const CATEGORY_LABEL: Record<string, string> = {
  minecraft: 'Minecraft',
  'fabric-api': 'Fabric API',
  neoforge: 'NeoForge',
  forge: 'Forge'
}

function readVisited(): Set<string> {
  try {
    const parsed = JSON.parse(safeLocalGet(VISITED_KEY) || '[]') as unknown
    return new Set(Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string').slice(0, 200) : [])
  } catch { return new Set() }
}

function saveVisited(visited: Set<string>) {
  safeLocalSet(VISITED_KEY, JSON.stringify([...visited].slice(-200)))
}

interface StationLoad {
  loading: boolean
  data?: SourceStationResponse
  error?: string
}

interface ClassLoad {
  className: string
  loading: boolean
  source?: SourceReadResult
  error?: string
}

export interface SourceExploreProps {
  journeys: SourceJourney[]
  status: SourceStatus
  projectPath?: string
  readOnly: boolean
  viewer: boolean
  preparing: boolean
  refreshKey: number
  onPrepare: () => void
}

function PrepareButton({ status, readOnly, preparing, onPrepare, compact = false }: { status: SourceStatus; readOnly: boolean; preparing: boolean; onPrepare: () => void; compact?: boolean }) {
  if (!status.canPrepare || status.ready) return null
  return (
    <div className={`source-prepare-action${compact ? ' is-compact' : ''}`}>
      <button type="button" className="primary" disabled={readOnly || preparing || status.ready} onClick={onPrepare}>
        {status.ready ? '源码已就绪' : preparing ? '正在准备源码…' : '在本机准备源码'}
      </button>
      {readOnly && !status.ready && <small>离线回看不能准备源码；重新打开实时会话后再试。</small>}
    </div>
  )
}

function JourneyShelf({ journeys, status, projectPath, readOnly, preparing, onPrepare, visited, onOpen, children }: {
  journeys: SourceJourney[]
  status: SourceStatus
  projectPath?: string
  readOnly: boolean
  preparing: boolean
  onPrepare: () => void
  visited: Set<string>
  onOpen: (journeyId: string, stationId: string) => void
  children?: ReactNode
}) {
  return (
    <div className="source-shelf">
      <div className="source-shelf-intro">
        <div>
          <span className="source-mini-eyebrow">先看懂，再掀开源码</span>
          <h2>从三件小事，看懂 Minecraft 里面怎么运转</h2>
          <p>不用先会 Java。每条故事先用白话和图走一遍，想看真实代码时，再往下多走一层。</p>
        </div>
        <div className="source-shelf-ornament" aria-hidden="true"><span>1</span><i /><span>2</span><i /><span>3</span></div>
      </div>

      <div className={`source-ready-card${status.ready ? ' is-ready' : ''}`}>
        <div className="source-ready-copy">
          <span className="source-ready-dot" aria-hidden="true" />
          <div>
            <strong>{status.ready ? '真实源码已就绪' : status.projectReady ? '现在可以先读故事' : '还没有绑定工程'}</strong>
            <p>{status.message}</p>
            {status.projectReady && (
              <small>
                {status.minecraftVersion || '版本未知'} · {status.mapping === 'unknown' ? '映射未识别' : status.mapping}
                {status.sourceJars.length > 0 ? ` · ${status.sourceJars.map((row) => row.label).join('、')}` : ''}
                {!status.atlasTargeted && status.minecraftVersion ? ' · 导览源码位置针对 1.21.4 编写，其他版本暂不跳转' : ''}
              </small>
            )}
          </div>
        </div>
        <PrepareButton status={status} readOnly={readOnly} preparing={preparing} onPrepare={onPrepare} />
      </div>

      {children}

      <div className="source-story-grid">
        {journeys.map((journey, index) => {
          const firstStation = journey.stations[0]
          if (!firstStation) return null
          const total = journey.stations.length
          const seen = journey.stations.filter((station) => visited.has(`${journey.id}:${station.id}`)).length
          const percent = total ? Math.round((seen / total) * 100) : 0
          return (
            <button
              key={journey.id}
              type="button"
              className={`source-story-card accent-${journey.accent}`}
              onClick={() => onOpen(journey.id, firstStation.id)}
            >
              <div className="source-story-art"><StationArt visual={firstStation.visual} accent={journey.accent} compact /></div>
              <div className="source-story-copy">
                <span className="source-story-number">故事 {String(index + 1).padStart(2, '0')} · 约 {journey.minutes} 分钟</span>
                <h3>{journey.title}</h3>
                <p className="source-story-subtitle">{journey.subtitle}</p>
                <p className="source-story-blurb">{journey.blurb}</p>
                <div className="source-story-progress">
                  <div><span style={{ width: `${percent}%` }} /></div>
                  <small>{seen > 0 ? `走过 ${seen} / ${total} 站` : `${total} 站 · 还没开始`}</small>
                </div>
              </div>
            </button>
          )
        })}
      </div>
      {!projectPath && <p className="source-unbound-note">故事不需要工程也能读；想跳到真实 Minecraft 源码，需要先绑定一个模组工程。</p>}
    </div>
  )
}

export function SourceExplore(props: SourceExploreProps) {
  const { journeys, status, projectPath, readOnly, viewer, preparing, refreshKey, onPrepare } = props
  const [journeyId, setJourneyId] = useState('')
  const [stationId, setStationId] = useState('')
  const [stationLoad, setStationLoad] = useState<StationLoad>({ loading: false })
  const [classLoad, setClassLoad] = useState<ClassLoad | null>(null)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<SourceSearchResponse | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [visited, setVisited] = useState<Set<string>>(readVisited)
  const stationRequest = useRef(0)
  const classRequest = useRef(0)
  const trimmedQuery = query.trim()

  const currentJourney = useMemo(() => journeys.find((journey) => journey.id === journeyId), [journeys, journeyId])
  const currentStation = currentJourney?.stations.find((station) => station.id === stationId)

  useEffect(() => {
    const target = query.trim()
    if (!target) {
      setSearch(null); setSearching(false); setSearchError('')
      return
    }
    let cancelled = false
    setSearching(true)
    const timer = window.setTimeout(async () => {
      try {
        const result = await action<SourceSearchResponse>({ operation: 'source_search', query: target, ...(projectPath ? { projectPath } : {}) })
        if (cancelled) return
        setSearch(result); setSearchError('')
      } catch (cause) {
        if (!cancelled) { setSearch(null); setSearchError(humanError(cause)) }
      } finally {
        if (!cancelled) setSearching(false)
      }
    }, 280)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [query, projectPath, status.ready, refreshKey])

  useEffect(() => {
    if (!journeyId || !stationId) {
      setStationLoad({ loading: false })
      return
    }
    const seq = ++stationRequest.current
    let cancelled = false
    setStationLoad({ loading: true })
    action<SourceStationResponse>({ operation: 'source_station', journeyId, stationId, ...(projectPath ? { projectPath } : {}) })
      .then((data) => { if (!cancelled && seq === stationRequest.current) setStationLoad({ loading: false, data }) })
      .catch((cause) => { if (!cancelled && seq === stationRequest.current) setStationLoad({ loading: false, error: humanError(cause) }) })
    return () => { cancelled = true }
  }, [journeyId, stationId, projectPath, status.ready, refreshKey])

  function remember(journey: string, station: string) {
    const key = `${journey}:${station}`
    setVisited((previous) => {
      if (previous.has(key)) return previous
      const next = new Set(previous)
      next.add(key)
      saveVisited(next)
      return next
    })
  }

  function openStation(nextJourneyId: string, nextStationId: string) {
    setClassLoad(null)
    setQuery('')
    setJourneyId(nextJourneyId)
    setStationId(nextStationId)
    remember(nextJourneyId, nextStationId)
  }

  function backToShelf() {
    setJourneyId(''); setStationId(''); setClassLoad(null)
  }

  async function loadClass(className: string, member?: { name: string; kind: 'method' | 'constructor'; occurrence: number }) {
    const seq = ++classRequest.current
    setJourneyId(''); setStationId('')
    setQuery('')
    setClassLoad((previous) => ({ className, loading: true, ...(previous?.className === className && previous.source ? { source: previous.source } : {}) }))
    try {
      const result = await action<SourceReadResponse>({
        operation: 'source_read',
        kind: 'vanilla',
        className,
        ...(projectPath ? { projectPath } : {}),
        ...(member ? { member: member.name, memberKind: member.kind, occurrence: member.occurrence } : {})
      })
      if (seq !== classRequest.current) return
      setClassLoad({ className, loading: false, source: result.source })
    } catch (cause) {
      if (seq !== classRequest.current) return
      setClassLoad((previous) => ({ className: previous?.className || className, loading: false, ...(previous?.className === className && previous.source ? { source: previous.source } : {}), error: humanError(cause) }))
    }
  }

  // Direct source browsing for a class without a curated guide.
  if (classLoad) {
    return (
      <div className="source-explore">
        <div className="source-class-view">
          <div className="source-class-head">
            <button type="button" onClick={backToShelf}>← 回到故事</button>
            <div>
              <span className="source-mini-eyebrow">真实源码 · 直接查看</span>
              <h2>{classLoad.className.split('.').at(-1)}</h2>
              <p className="source-class-fqn">{classLoad.className}</p>
            </div>
          </div>
          <p className="source-no-guide-note">这一类还没有专门的白话导览卡。下面是本机源码里的真实内容，你可以从类的开头读起，或者跳到感兴趣的方法。这里不会自动编造解释。</p>
          {classLoad.loading && <p className="source-inline-loading" role="status">正在本机源码里定位…</p>}
          {classLoad.error && <div className="source-unavailable" role="alert"><strong>暂时看不到这段源码</strong><p>{classLoad.error}</p></div>}
          {classLoad.source && (
            <div className={classLoad.loading ? 'source-reading is-refreshing' : 'source-reading'}>
              <SourceReader
                source={classLoad.source}
                onMember={(member) => void loadClass(classLoad.className, { name: member.name, kind: member.kind, occurrence: member.occurrence })}
              />
            </div>
          )}
        </div>
      </div>
    )
  }

  if (!journeyId) {
    const showSearch = trimmedQuery.length > 0
    return (
      <div className="source-explore">
        <form className="source-search" role="search" onSubmit={(event) => event.preventDefault()}>
          <span className="source-search-icon" aria-hidden="true">⌕</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="想找什么？试试“右键方块”“登记物品”或 “Block”"
            aria-label="搜索白话导览或源码类"
          />
          {query && <button type="button" className="source-search-clear" onClick={() => setQuery('')}>清空</button>}
        </form>

        {showSearch ? (
          <div className="source-search-results" aria-live="polite">
            <div className="source-search-head">
              <div><span className="source-mini-eyebrow">查找</span><h2>“{trimmedQuery}”的结果</h2></div>
              {searching && <span className="source-inline-loading">正在翻导览和本机源码目录…</span>}
            </div>
            {searchError && <div className="source-unavailable" role="alert"><strong>查找没有完成</strong><p>{searchError}</p></div>}
            {!searching && search && search.guides.length > 0 && (
              <section className="source-search-group">
                <h3>白话导览 <small>{search.guides.length}</small></h3>
                <div className="source-search-guide-list">
                  {search.guides.map((hit) => (
                    <button key={`${hit.journeyId}:${hit.stationId}`} type="button" onClick={() => openStation(hit.journeyId, hit.stationId)}>
                      <span>{hit.journeyTitle}</span>
                      <strong>{hit.stationTitle}</strong>
                      <p>{hit.summary}</p>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {!searching && search && search.classes.length > 0 && (
              <section className="source-search-group">
                <h3>工程真实源码里的类 <small>{search.classes.length}</small></h3>
                <div className="source-search-class-list">
                  {search.classes.map((hit) => (
                    <button key={hit.className} type="button" onClick={() => void loadClass(hit.className)}>
                      <span className={`source-cat-pill cat-${hit.category}`}>{CATEGORY_LABEL[hit.category] || hit.category}</span>
                      <strong>{hit.simpleName}</strong>
                      <code>{hit.packageName || '（默认包）'}</code>
                      <i aria-hidden="true">看源码 →</i>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {!searching && !searchError && search && search.guides.length === 0 && search.classes.length === 0 && (
              <div className="source-search-empty">
                <strong>没有找到“{trimmedQuery}”</strong>
                <p>{search.sourceReady ? '换一个更日常的说法，或用类名的一部分试试。例如：' : '本机源码还没准备，但白话导览仍可搜索。试试：'}</p>
                <div className="row wrap">
                  {['右键方块', '登记物品', '渲染', 'Minecraft'].map((sample) => <button key={sample} type="button" onClick={() => setQuery(sample)}>{sample}</button>)}
                </div>
              </div>
            )}
            {!searching && search && search.sourceReady && !search.atlasTargeted && <p className="source-small-note">当前工程的版本不是 1.21.4；白话导览仍可使用，源码位置针对 1.21.4 编写。</p>}
          </div>
        ) : (
          <JourneyShelf
            journeys={journeys}
            status={status}
            projectPath={projectPath}
            readOnly={readOnly}
            preparing={preparing}
            onPrepare={onPrepare}
            visited={visited}
            onOpen={openStation}
          >
            <div className="source-search-tip"><span>⌕</span><p>也可以直接找真实源码：点开上方的查找框，搜类名或日常说法。</p></div>
          </JourneyShelf>
        )}
      </div>
    )
  }

  // A curated journey and one selected station.
  const guide: SourceGuideBase | undefined = stationLoad.data?.guide
  const station: SourceStation | undefined = guide?.station || currentStation
  const journey = currentJourney
  if (!journey || !station) {
    return (
      <div className="source-explore">
        <button type="button" onClick={backToShelf}>← 回到故事</button>
        <div className="source-unavailable"><strong>没有找到这一站</strong><p>导览内容可能更新了，回到故事列表重新选择即可。</p></div>
      </div>
    )
  }
  const stationIndex = guide?.stationIndex ?? journey.stations.findIndex((row) => row.id === station.id)
  const stationKey = `${journey.id}:${station.id}`
  const stationTitleId = `station-title-${stationKey.replace(/[^a-zA-Z0-9_-]/g, '-')}`
  const sourceData = stationLoad.data
  const isLoading = stationLoad.loading && !sourceData
  const sourceUnavailable = stationLoad.error || sourceData?.sourceUnavailable
  const sourceCode = sourceData?.sourceUnavailableCode
  const previousStation = stationIndex > 0 ? journey.stations[stationIndex - 1] : undefined
  const nextStation = stationIndex < journey.stations.length - 1 ? journey.stations[stationIndex + 1] : undefined

  return (
    <div className={`source-explore source-journey accent-${journey.accent}`}>
      <div className="source-journey-head">
        <button type="button" className="source-back" onClick={backToShelf}>← 全部故事</button>
        <div>
          <span className="source-mini-eyebrow">故事 · 约 {journey.minutes} 分钟</span>
          <h2>{journey.title}</h2>
          <p>{journey.subtitle}</p>
        </div>
        <span className="source-journey-progress">第 {stationIndex + 1} / {journey.stations.length} 站</span>
      </div>

      <ol className="story-map" aria-label={`${journey.title} 的路径地图`}>
        {journey.stations.map((item, index) => (
          <li key={item.id} className={index < stationIndex ? 'is-done' : index === stationIndex ? 'is-current' : ''}>
            <button
              type="button"
              aria-current={index === stationIndex ? 'step' : undefined}
              onClick={() => openStation(journey.id, item.id)}
            >
              <span className="story-map-node">{visited.has(`${journey.id}:${item.id}`) && index !== stationIndex ? '✓' : index + 1}</span>
              <strong>{item.title}</strong>
            </button>
          </li>
        ))}
      </ol>

      <article className="station-card" aria-labelledby={stationTitleId}>
        <div className="station-top">
          <div className="station-copy">
            <span className="source-mini-eyebrow">第 {stationIndex + 1} 站 · 先用白话</span>
            <h3 id={stationTitleId}>{station.title}</h3>
            <p className="station-summary">{station.summary}</p>
            <p className="station-detail">{station.detail}</p>
            {station.terms.length > 0 && (
              <details className="source-terms">
                <summary>游戏里叫什么？<span>{station.terms.length} 个名字，玩游戏时再记也不迟</span></summary>
                <dl>
                  {station.terms.map((term) => (
                    <div key={term.name}><dt>{term.name}</dt><dd>{term.meaning}</dd></div>
                  ))}
                </dl>
              </details>
            )}
            {station.modHook && (
              <div className="source-mod-hook">
                <span className="source-hook-icon" aria-hidden="true">↳</span>
                <div><strong>模组可以从这里加入</strong><p>{station.modHook}</p></div>
              </div>
            )}
          </div>
          <StationArt visual={station.visual} accent={journey.accent} />
        </div>

        {station.lab && <MiniLab kind={station.lab} />}

        <section className="station-source" aria-label="这一站的真实源码">
          <div className="station-source-head">
            <div>
              <span className="source-mini-eyebrow">再掀开源码看看</span>
              <h3>{station.source ? '只照亮负责这一小步的那几行' : station.noSourceReason ? '这一站不在一块单独的原版方法里' : '这段行为在源码里的位置'}</h3>
            </div>
            {station.source && <span className="source-audit-pill">导览位置针对 1.21.4 编写</span>}
          </div>

          {isLoading && <div className="source-reading-placeholder" role="status"><span className="source-spinner" />正在本机源码里定位这一段…</div>}

          {!isLoading && sourceData?.source && (
            <div className="source-reading">
              <SourceReader source={sourceData.source} />
              <p className="source-small-note">代码取自你本机由 Gradle/Loom 准备的源码。页面只渲染定位到的片段和周围几行，不保存源码正文。</p>
            </div>
          )}

          {!isLoading && !sourceData?.source && stationLoad.error && (
            <div className="source-unavailable" role="alert"><strong>这一站没有加载出来</strong><p>{stationLoad.error}</p><p className="source-small-note">故事和下一站仍可继续阅读；可以稍后重试。</p></div>
          )}

          {!isLoading && !sourceData?.source && !stationLoad.error && sourceUnavailable && (
            <div className={`source-unavailable${sourceCode === 'NO_SOURCE' ? ' is-concept' : ''}`}>
              {sourceCode === 'NO_SOURCE'
                ? <><strong>这一站没有对应的原版方法</strong><p>{station.noSourceReason || sourceUnavailable}</p></>
                : <><strong>这一站的真实源码还没展开</strong><p>{sourceUnavailable}</p>{sourceCode === 'SOURCE_NOT_READY' && <PrepareButton status={status} readOnly={readOnly} preparing={preparing} onPrepare={onPrepare} compact />}</>}
              {station.source && sourceCode !== 'SOURCE_NOT_READY' && <p className="source-small-note">阅读故事不受影响；源码位置会在可用后再出现。</p>}
            </div>
          )}
        </section>

        <div className="station-foot">
          {previousStation
            ? <button type="button" onClick={() => openStation(journey.id, previousStation.id)}>← {previousStation.title}</button>
            : <span />}
          {nextStation
            ? <button type="button" className="primary" onClick={() => openStation(journey.id, nextStation.id)}>下一站：{nextStation.title} →</button>
            : <button type="button" className="primary" onClick={backToShelf}>走完这条故事 · 回到全部故事</button>}
        </div>
      </article>
      {viewer && <p className="source-small-note source-readonly-note">离线回看中：导览和本机已有源码可以阅读，但不能准备新的源码包。</p>}
    </div>
  )
}
