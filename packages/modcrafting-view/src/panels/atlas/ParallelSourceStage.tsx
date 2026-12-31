import { AtlasLeaf } from './AtlasLeaf.tsx'
import { AtlasStage, type FilmMotionState } from './AtlasStage.tsx'
import { laneFrameAt, parallelClockAt } from './filmJourneyView.ts'
import { RELATION_LABEL, type AtlasFilmScenePlan, type AtlasNodeDetail, type AtlasRelationKind } from './types.ts'

interface Props {
  plan: AtlasFilmScenePlan
  details: Record<string, AtlasNodeDetail>
  timeMs: number
  durationMs: number
  onOpen?: (id: string) => void
}

const ACCENT_HEX: Record<'read' | 'write' | 'trace', string> = { read: '#38bdf8', write: '#fb923c', trace: '#34d399' }

/** Render a small real AtlasStage for a lane or convergence card (zero code text). */
function LaneAtlas({ detail, fromDetail, focusId, fromFocusId, progress, beatProgress, stepIndex, note, accent, details }: {
  detail: AtlasNodeDetail
  fromDetail?: AtlasNodeDetail
  focusId?: string
  fromFocusId?: string
  progress: number | null
  beatProgress: number
  stepIndex?: number
  note?: string
  accent: 'read' | 'write' | 'trace'
  details: Record<string, AtlasNodeDetail>
}) {
  const isLeaf = detail.children.length === 0
  const filmMotion: FilmMotionState = {
    progress,
    steadyMap: true,
    kind: focusId !== fromFocusId ? 'focus' : stepIndex !== undefined ? 'step' : 'hold',
    ...(fromFocusId ? { fromFocusId } : {}),
    beatProgress,
    accent,
    ...(note ? { note } : {}),
    ...(stepIndex !== undefined ? { stepIndex } : {}),
    ...(focusId && details[focusId] ? { tag: details[focusId].node.name } : {})
  }
  const rels = detail.relations.filter((r) => r.kind !== 'member' && r.kind !== 'file')
  return (
    <div style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {!isLeaf && (
        <div className="film-lane-caption" style={{ color: ACCENT_HEX[accent] }}>
          <strong>{detail.node.name}</strong>
          <span>{detail.node.gloss}</span>
        </div>
      )}
      <div className="film-lane-atlas" style={{ position: 'relative', flex: 1, minHeight: 0 }}>
        <AtlasStage
          detail={detail}
          view="cards"
          {...(isLeaf ? { leaf: <AtlasLeaf detail={detail} relations={rels} onOpen={() => {}} {...(stepIndex !== undefined ? { activeStep: stepIndex } : {})} /> } : {})}
          {...(focusId && !isLeaf ? { focusId } : {})}
          markers={new Map()}
          onOpen={() => {}}
          onInspect={() => {}}
          filmMotion={filmMotion}
          {...(fromDetail && fromDetail.node.id !== detail.node.id ? { filmOutLevel: { detail: fromDetail } } : {})}
        />
      </div>
    </div>
  )
}

/**
 * Process-reel parallel source search: three real atlas stages run three
 * independent lookups simultaneously, then converge onto the resolved card.
 * Deterministic in `timeMs` (works identically in live playback and MP4 export).
 */
export function ParallelSourceStage({ plan, details, timeMs, durationMs }: Props) {
  const parallel = plan.parallel
  if (!parallel) return null
  const { inConverge, convergeP, expandP, lanesWindowEnd, lanesClock } = parallelClockAt(plan, timeMs, durationMs)
  const convergeEase = convergeP < 0.5 ? 4 * convergeP * convergeP * convergeP : 1 - Math.pow(-2 * convergeP + 2, 3) / 2
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

  const summaryDetail = details[parallel.summaryFrame.levelId]
  const summaryIsLeaf = summaryDetail ? summaryDetail.children.length === 0 : false
  const summaryRels = summaryDetail ? summaryDetail.relations.filter((r) => r.kind !== 'member') : []
  const lanesFade = inConverge ? Math.max(0, 1 - convergeP * 2.4) : 1
  const summaryOpacity = inConverge ? clamp01((convergeP - 0.2) / 0.75) : 0

  // Status text updates smoothly from real lane progress (no per-frame random flicker).
  const laneStatuses = parallel.lanes.map((lane, index) => {
    const clock = laneFrameAt(lane.frames, lanesClock, lanesWindowEnd)
    const position = Math.min(lane.frames.length, Math.floor((lanesClock / lanesWindowEnd) * lane.frames.length) + 1)
    return { lane, index, position, current: clock.frame }
  })

  return (
    <div className="film-parallel-stage">
      <div className="film-parallel-header">
        <span className="film-parallel-badge"><i aria-hidden="true" />三路并行查找</span>
        <div className="film-parallel-lanes-head">
          {laneStatuses.map(({ lane, index, position, current }) => (
            <div key={lane.id} className="film-parallel-lane-head" style={{ borderTopColor: ACCENT_HEX[lane.accent], opacity: expandP }}>
              <div className="film-parallel-lane-title-row">
                <span className="film-parallel-num" style={{ background: ACCENT_HEX[lane.accent] }}>{index + 1}</span>
                <strong>{lane.title}</strong>
                <span className="film-parallel-progress-text">{inConverge ? '已完成' : `节点 ${position}/${lane.frames.length}`}</span>
              </div>
              <small>{current.note || lane.subtitle}</small>
              <span className="film-parallel-bar"><i style={{ width: `${Math.round(clamp01(lanesClock / lanesWindowEnd) * 100)}%`, background: ACCENT_HEX[lane.accent] }} /></span>
            </div>
          ))}
        </div>
        <span className="film-parallel-status">{inConverge ? '汇总结果 · 已定位目标' : 'Agent 同时检索三条路径'}</span>
      </div>

      <div className="film-parallel-body" style={{ position: 'relative' }}>
        <div
          className="film-parallel-grid"
          style={{
            opacity: lanesFade,
            transform: `scale(${(0.975 + 0.025 * expandP - convergeEase * 0.035).toFixed(4)}) translateY(${((1 - expandP) * 22 + convergeEase * 16).toFixed(1)}px)`
          }}
        >
          {parallel.lanes.map((lane) => {
            const clock = laneFrameAt(lane.frames, lanesClock, lanesWindowEnd)
            const detail = details[clock.frame.levelId]
            const fromDetail = details[clock.fromFrame.levelId]
            if (!detail) return <div key={lane.id} className="film-parallel-cell is-empty" />
            return (
              <div key={lane.id} className="film-parallel-cell" style={{ borderColor: `color-mix(in srgb, ${ACCENT_HEX[lane.accent]} 28%, rgba(148,163,184,.12))` }}>
                <LaneAtlas
                  detail={detail}
                  {...(fromDetail ? { fromDetail } : {})}
                  {...(clock.frame.focusId ? { focusId: clock.frame.focusId } : {})}
                  {...(clock.fromFrame.focusId ? { fromFocusId: clock.fromFrame.focusId } : {})}
                  progress={clock.progress}
                  beatProgress={clock.beatProgress}
                  {...(clock.frame.stepIndex !== undefined ? { stepIndex: clock.frame.stepIndex } : {})}
                  accent={lane.accent}
                  details={details}
                />
              </div>
            )
          })}
        </div>

        {summaryDetail && summaryOpacity > 0.01 && (
          <div
            className="film-parallel-converge"
            style={{ opacity: summaryOpacity, transform: `translateY(${((1 - summaryOpacity) * 18).toFixed(1)}px) scale(${(0.97 + 0.03 * summaryOpacity).toFixed(4)})` }}
          >
            <div className="film-parallel-converge-head">
              <span className="film-parallel-converge-check" aria-hidden="true">✓</span>
              <div>
                <strong>{parallel.summaryFrame.note || `定位到 ${summaryDetail.node.name}`}</strong>
                <small>已综合三条检索路径的结果，锁定目标卡片</small>
              </div>
            </div>
            <div className="film-parallel-converge-atlas">
              <LaneAtlas
                detail={summaryDetail}
                focusId={summaryIsLeaf ? undefined : parallel.summaryFrame.focusId}
                progress={null}
                beatProgress={clamp01(convergeP * 2)}
                {...(summaryIsLeaf ? { stepIndex: 0 } : {})}
                accent="read"
                note=""
                details={details}
              />
              {summaryRels.length > 0 && (
                <div className="film-parallel-converge-rels">
                  {summaryRels.slice(0, 4).map((r) => (
                    <span key={r.id}>{RELATION_LABEL[r.kind as AtlasRelationKind]?.out || r.kind} · <b>{r.target.name}</b></span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
