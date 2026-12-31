/**
 * Pure, DOM-side helpers for the process-reel source-atlas journey.
 * Everything here is a deterministic function of `timeMs` + prefetched plan data:
 * no CSS @keyframes, no Web Animations, no network calls per frame. That keeps
 * live playback and DOM-snapshot MP4 export pixel-identical frame for frame.
 */

import type { AtlasFilmFrame, AtlasFilmScenePlan, AtlasLive, AtlasNodeDetail, AtlasNodeView, AtlasRelationView, AtlasMarker } from './types.ts'
import type { AtlasInspected } from './AtlasSide.tsx'

export function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0
}

export function easeOutCubic(value: number): number {
  const p = clamp01(value)
  return 1 - Math.pow(1 - p, 3)
}

export function easeInOutCubic(value: number): number {
  const p = clamp01(value)
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
}

export function lerp(a: number, b: number, t: number): number { return a + (b - a) * t }

export function frameKey(frame: AtlasFilmFrame): string {
  return `${frame.levelId}|${frame.focusId || ''}|${frame.linkId || ''}|${frame.stepIndex ?? ''}`
}

export function framesEqual(a: AtlasFilmFrame | undefined, b: AtlasFilmFrame | undefined): boolean {
  if (!a || !b) return a === b
  return frameKey(a) === frameKey(b)
}

/** Mirrors core's `atlasFilmFrameAt` without importing `node:fs` into the browser bundle. */
export function filmFrameAt(
  plan: Pick<AtlasFilmScenePlan, 'startFrame' | 'segments' | 'durationMs'> | undefined,
  timeMs: number,
  durationMs: number
): { frame: AtlasFilmFrame; fromFrame: AtlasFilmFrame; progress: number | null; segmentIndex: number; motion: AtlasFilmScenePlan['segments'][number]['motion']; kind: AtlasFilmScenePlan['segments'][number]['kind'] } | undefined {
  if (!plan || !plan.segments.length) return undefined
  const segments = plan.segments
  const total = Math.max(1, durationMs || plan.durationMs || 1)
  const time = Math.max(0, Math.min(total, timeMs))
  let index = segments.findIndex((seg, i) => time < seg.to || i === segments.length - 1)
  if (index < 0) index = segments.length - 1
  const segment = segments[index]
  if (segment.motion === 'hold' || segment.to <= segment.from) {
    return { frame: segment.frame, fromFrame: segment.fromFrame, progress: null, segmentIndex: index, motion: 'hold', kind: segment.kind }
  }
  const progress = clamp01((time - segment.from) / (segment.to - segment.from))
  return { frame: segment.frame, fromFrame: segment.fromFrame, progress, segmentIndex: index, motion: segment.motion, kind: segment.kind }
}

/** Trail of breadcrumb steps for a node id using prefetched detail trail when available. */
export function trailForNode(
  nodeId: string | undefined,
  levelDetail: AtlasNodeDetail | undefined,
  details: Record<string, AtlasNodeDetail>
): Array<{ id: string; name: string }> {
  if (!nodeId) return levelDetail ? levelDetail.trail.map((step) => ({ id: step.id, name: step.name })) : []
  const direct = details[nodeId]
  if (direct) return direct.trail.map((step) => ({ id: step.id, name: step.name }))
  if (levelDetail && levelDetail.node.id === nodeId) return levelDetail.trail.map((step) => ({ id: step.id, name: step.name }))
  return levelDetail ? [...levelDetail.trail.map((step) => ({ id: step.id, name: step.name })), ...(levelDetail.children.find((c) => c.id === nodeId) ? [{ id: nodeId, name: levelDetail.children.find((c) => c.id === nodeId)!.name }] : [])] : [{ id: nodeId, name: nodeId }]
}

export function nodeViewForFocus(
  focusId: string | undefined,
  levelDetail: AtlasNodeDetail | undefined,
  details: Record<string, AtlasNodeDetail>
): AtlasNodeView | undefined {
  if (!focusId || !levelDetail) return undefined
  if (levelDetail.node.id === focusId) return levelDetail.node
  const directChild = levelDetail.children.find((child) => child.id === focusId)
  if (directChild) return directChild
  for (const child of levelDetail.children) {
    const preview = child.preview.find((entry) => entry.id === focusId)
    if (preview) {
      return {
        id: preview.id,
        kind: preview.nature === '方法' ? 'modmember' : 'field',
        nature: preview.nature,
        name: preview.name,
        gloss: preview.gloss,
        curated: false,
        weight: preview.weight,
        count: 0,
        domain: child.domain,
        owner: child.id,
        parentName: child.name,
        childCount: 0,
        preview: []
      } as AtlasNodeView
    }
  }
  return details[focusId]?.node || levelDetail.node
}

export function relationsForFocus(
  focusId: string | undefined,
  levelDetail: AtlasNodeDetail | undefined,
  details: Record<string, AtlasNodeDetail>
): AtlasRelationView[] {
  const detail = focusId && details[focusId] ? details[focusId] : levelDetail
  if (!detail) return []
  const nonMember = detail.relations.filter((r) => r.kind !== 'member')
  if (nonMember.length) return nonMember.slice(0, 8)
  if (detail.relations.length && detail.node.kind !== 'method' && detail.node.kind !== 'modmember') return detail.relations.slice(0, 8)
  // Members often have no direct edge list; fall back to the owning class/file's real relationships so the sidebar stays informative.
  const levelNonMember = levelDetail ? levelDetail.relations.filter((r) => r.kind !== 'member') : []
  if (levelNonMember.length && focusId && levelDetail && focusId !== levelDetail.node.id) return levelNonMember.slice(0, 6)
  return detail.relations.slice(0, 8)
}

export function buildFrameLive(
  baseLive: AtlasLive | undefined,
  frame: AtlasFilmFrame,
  levelDetail: AtlasNodeDetail | undefined,
  details: Record<string, AtlasNodeDetail>,
  nowIso: string
): AtlasLive {
  const focusNode = nodeViewForFocus(frame.focusId, levelDetail, details)
  const nodeId = focusNode?.id || frame.levelId
  const trail = trailForNode(nodeId, levelDetail, details)
  return {
    looks: [{
      id: `film_live_${nodeId}_${frame.stepIndex ?? 0}`,
      at: nowIso,
      via: 'tool',
      label: focusNode?.name || levelDetail?.node.name || nodeId,
      nodeId,
      trail,
      ...(frame.note ? { reason: frame.note } : {})
    }],
    changes: baseLive?.changes ? [...baseLive.changes] : []
  }
}

export function buildFrameInspected(
  frame: AtlasFilmFrame,
  levelDetail: AtlasNodeDetail | undefined,
  details: Record<string, AtlasNodeDetail>
): AtlasInspected | undefined {
  const focusNode = nodeViewForFocus(frame.focusId, levelDetail, details)
  if (!focusNode) return undefined
  return { node: focusNode, relations: relationsForFocus(frame.focusId, levelDetail, details), loading: false }
}

/**
 * Deterministic clock for one parallel-search lane: walks the lane's <=3 real
 * frames with gentle ~52% glide windows and steady holds (no rapid flicker).
 */
export function laneFrameAt(
  frames: readonly AtlasFilmFrame[],
  timeMs: number,
  durationMs: number
): { frame: AtlasFilmFrame; fromFrame: AtlasFilmFrame; progress: number | null; beatProgress: number; motion: 'hold' | 'open' | 'back' | 'fade' | 'focus' | 'step' | 'link' } {
  if (!frames.length) {
    const empty: AtlasFilmFrame = { levelId: '' }
    return { frame: empty, fromFrame: empty, progress: null, beatProgress: 0, motion: 'hold' }
  }
  const total = Math.max(1, durationMs)
  const time = Math.max(0, Math.min(total, timeMs))
  const n = frames.length
  const slot = total / n
  const index = Math.min(n - 1, Math.floor(time / slot))
  const local = time - index * slot
  const fromFrame = index === 0 ? frames[0] : frames[index - 1]
  const frame = frames[index]
  const sameTarget = index > 0 && fromFrame.levelId === frame.levelId && fromFrame.focusId === frame.focusId && fromFrame.stepIndex === frame.stepIndex && fromFrame.linkId === frame.linkId
  const moveMs = slot * 0.52
  const beatProgress = clamp01(local / slot)
  if (sameTarget || local >= moveMs) {
    return { frame, fromFrame: frame, progress: null, beatProgress, motion: 'hold' }
  }
  const p = clamp01(local / moveMs)
  let motion: 'open' | 'back' | 'fade' | 'focus' | 'step' | 'link' = 'fade'
  if (frame.levelId === fromFrame.levelId) motion = frame.stepIndex !== fromFrame.stepIndex ? 'step' : frame.focusId !== fromFrame.focusId ? 'focus' : 'link'
  return { frame, fromFrame, progress: p, beatProgress, motion }
}

/** Shared clock breakdown for parallel-source scenes (used by ParallelSourceStage and the AtlasSide sidebar). */
export function parallelClockAt(plan: AtlasFilmScenePlan, timeMs: number, durationMs: number) {
  const parallel = plan.parallel
  const total = Math.max(1200, durationMs || plan.durationMs || 4500)
  const t = Math.max(0, Math.min(total, timeMs))
  const convergeFrom = parallel?.convergeFrom ?? total * 0.8
  const inConverge = t >= convergeFrom
  const convergeP = clamp01((t - convergeFrom) / Math.max(1, total - convergeFrom))
  const expandP = easeOutCubic(clamp01(t / (total * 0.13)))
  const lanesWindowEnd = Math.max(1, convergeFrom - total * 0.05)
  const lanesClock = Math.max(0, Math.min(lanesWindowEnd, t - total * 0.08))
  return { total, t, convergeFrom, inConverge, convergeP, expandP, lanesWindowEnd, lanesClock }
}
