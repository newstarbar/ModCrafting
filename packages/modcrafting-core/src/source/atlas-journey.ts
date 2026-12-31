/**
 * Source-atlas film planner: turns the reel's real `source` scenes into ONE
 * continuous, stateful Agent navigation journey across the real atlas graph.
 *
 * - Every beat is a level (`levelId`) plus optional focus / link / step overlays.
 *   `levelId` and `focusId` index into `AtlasFilmJourney.details` (real
 *   `AtlasNodeDetail` prefetched from the atlas index). Source code text is
 *   never part of the plan or the API payload.
 * - Scene N starts from where scene N-1 ended (`startFrame`) and moves away
 *   immediately on its first beat — it never resets to the top and never holds
 *   on the previous end frame.
 * - Beats walk forward through real cards, real relationship edges (`use`,
 *   `override`, `file`, `call`, …) and real method call-trace steps. Two
 *   consecutive beats never highlight the same thing, and there are no A→B→A
 *   bounces inside a scene.
 */

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
import type { AtlasIndex, AtlasLive, AtlasNodeDetail, AtlasNodeView, AtlasRelationKind, AtlasRelationView } from './atlas-index.ts'
import { atlasId, atlasLive, atlasNodeDetail, resolveAtlasSpot } from './atlas-index.ts'
import { outlineJava } from './java-outline.ts'

export const SOURCE_RELATION_LABEL: Record<string, { out: string; in: string }> = {
  call: { out: '调用', in: '被调用' },
  read: { out: '读取', in: '被读取' },
  write: { out: '写入', in: '被写入' },
  create: { out: '创建', in: '被创建' },
  use: { out: '用到', in: '被用到' },
  inherit: { out: '继承', in: '被子类继承' },
  implement: { out: '实现', in: '被实现' },
  member: { out: '包含', in: '属于' },
  file: { out: '涉及', in: '被模组涉及' },
  override: { out: '覆写', in: '被模组覆写' },
  mixin: { out: '混入', in: '被模组混入' }
}

export type AtlasFilmBeatKind = 'locate' | 'inspect' | 'jump' | 'trace' | 'patch'

export interface AtlasFilmFrame {
  /** Key of a detail in `AtlasFilmJourney.details` — the level on the card map. */
  levelId: string
  /** Card (or nested block) on `levelId` the Agent focuses. */
  focusId?: string
  /** Related card drawn as a connector from the focused card. */
  linkId?: string
  linkName?: string
  linkNature?: string
  /** Verb shown on the connector ("调用", "涉及", "覆写", …). */
  linkLabel?: string
  /** Highlighted call-trace step index on a method leaf page. */
  stepIndex?: number
  /** One-line Agent explanation in the floating readout. */
  note?: string
}

export interface AtlasFilmSegment {
  from: number
  to: number
  /** Frame the transition starts from (equals `to` when `motion === 'hold'`). */
  fromFrame: AtlasFilmFrame
  /** Frame the transition arrives at. */
  frame: AtlasFilmFrame
  kind: AtlasFilmBeatKind
  motion: 'hold' | 'open' | 'back' | 'fade' | 'focus' | 'step' | 'link'
  label: string
}

export interface AtlasFilmBeat {
  id: string
  kind: AtlasFilmBeatKind
  label: string
  from: number
  to: number
}

export interface AtlasFilmParallelLane {
  id: string
  title: string
  subtitle: string
  accent: 'read' | 'write' | 'trace'
  frames: AtlasFilmFrame[]
}

export interface AtlasFilmScenePlan {
  sceneId: string
  durationMs: number
  mode: 'single' | 'parallel'
  startFrame: AtlasFilmFrame
  segments: AtlasFilmSegment[]
  beats: AtlasFilmBeat[]
  /** Present when `mode === 'parallel'`: three independent simultaneous lookup lanes. */
  parallel?: {
    lanes: AtlasFilmParallelLane[]
    /** Converged result frame shown in the full-width banner at the end of parallel search. */
    summaryFrame: AtlasFilmFrame
    convergeFrom: number
  }
  detailIds: string[]
  /** Base live state for this scene (change cards); stage layers the current frame's look on top. */
  live: AtlasLive
  caption: string
}

export interface AtlasFilmJourney {
  version: 1
  revision: string
  scenes: Record<string, AtlasFilmScenePlan>
  details: Record<string, AtlasNodeDetail>
}

export interface SourceSceneInput {
  id: string
  title?: string
  durationMs?: number
  data?: Record<string, unknown>
}

export interface PlanOptions {
  /** Project root for mapping lineStart/lineEnd ranges onto method member cards. */
  projectRoot?: string
  /** Override used by tests; defaults to reading from disk. */
  readText?: (absoluteFile: string) => string | undefined
}

const RELATION_PRIORITY: Record<string, number> = {
  override: 14, mixin: 13, inherit: 10, implement: 10, file: 9, call: 8, create: 7, write: 6, read: 5, use: 4, member: 0
}
const DRAWN_LINK_KINDS = new Set(['override', 'mixin', 'inherit', 'implement', 'file', 'call', 'create', 'write', 'read', 'use'])

interface JourneyContext {
  index: AtlasIndex
  details: Record<string, AtlasNodeDetail>
  trails: Map<string, string[]>
}

function detailOf(ctx: JourneyContext, id: string | undefined): AtlasNodeDetail | undefined {
  if (!id) return undefined
  if (!ctx.details[id]) {
    const detail = atlasNodeDetail(ctx.index, id)
    if (!detail) return undefined
    ctx.details[id] = detail
  }
  if (!ctx.trails.has(id)) chainFor(ctx, id)
  return ctx.details[id]
}

function chainFor(ctx: JourneyContext, id: string): string[] {
  const cached = ctx.trails.get(id)
  if (cached) return cached
  if (!ctx.details[id]) {
    const detail = atlasNodeDetail(ctx.index, id)
    if (detail) ctx.details[id] = detail
  }
  const detail = ctx.details[id]
  if (!detail) { ctx.trails.set(id, [id]); return [id] }
  const ownTrail = detail.trail.map((step) => step.id)
  let chain = ownTrail
  if (ownTrail.length <= 1 && id !== 'root') {
    const built: string[] = []
    let cursor: string | undefined = id
    const seen = new Set<string>()
    while (cursor && ctx.index.nodes[cursor] && !seen.has(cursor)) {
      seen.add(cursor)
      built.unshift(cursor)
      const owner = ctx.index.nodes[cursor].owner
      cursor = typeof owner === 'string' && ctx.index.nodes[owner] ? owner : undefined
    }
    if (ctx.index.nodes['d:mod'] && !built.includes('d:mod') && ctx.index.nodes[id]?.domain === 'mod') built.unshift('d:mod')
    if (ctx.index.nodes['root'] && !built.includes('root')) built.unshift('root')
    chain = built
  }
  ctx.trails.set(id, chain)
  return chain
}

function isAncestorOf(ctx: JourneyContext, ancestorId: string, descendantId: string): boolean {
  if (ancestorId === descendantId) return false
  return chainFor(ctx, descendantId).includes(ancestorId)
}

/** Card (or containing tile for a nested block) drawn on `detail`'s level for `targetId`. */
export function atlasCardOnLevel(detail: AtlasNodeDetail | undefined, targetId: string | undefined): string | undefined {
  if (!detail || !targetId) return undefined
  for (const child of detail.children) if (child.id === targetId) return targetId
  for (const child of detail.children) if (child.preview.some((entry) => entry.id === targetId)) return targetId
  return undefined
}

function motionBetween(ctx: JourneyContext, previous: AtlasFilmFrame, next: AtlasFilmFrame): AtlasFilmSegment['motion'] {
  if (previous.levelId === next.levelId) {
    if (previous.stepIndex !== undefined || next.stepIndex !== undefined) {
      return previous.stepIndex !== next.stepIndex ? 'step' : 'hold'
    }
    if (previous.focusId !== next.focusId) return 'focus'
    if (previous.linkId !== next.linkId) return 'link'
    return 'hold'
  }
  if (isAncestorOf(ctx, next.levelId, previous.levelId)) return 'back'
  if (isAncestorOf(ctx, previous.levelId, next.levelId)) return 'open'
  return 'fade'
}

function kindForFrame(frame: AtlasFilmFrame, defaultKind: AtlasFilmBeatKind): AtlasFilmBeatKind {
  if (frame.stepIndex !== undefined) return 'trace'
  if (frame.linkId && frame.linkId !== frame.focusId) return 'jump'
  return defaultKind
}

function buildTimeline(
  ctx: JourneyContext,
  beatsFrames: readonly AtlasFilmFrame[],
  startFrame: AtlasFilmFrame,
  durationMs: number,
  defaultKind: AtlasFilmBeatKind
): { segments: AtlasFilmSegment[]; beats: AtlasFilmBeat[] } {
  // Deduplicate consecutive identical frames (against startFrame for the first beat too).
  let unique: AtlasFilmFrame[] = []
  for (const frame of beatsFrames) {
    const prev = unique.at(-1) || startFrame
    const same = prev.levelId === frame.levelId && prev.focusId === frame.focusId
      && prev.linkId === frame.linkId && prev.stepIndex === frame.stepIndex
    if (same) {
      if (unique.at(-1) && frame.note) unique.at(-1)!.note = frame.note
      continue
    }
    unique.push({ ...frame })
  }
  const total = Math.max(1200, durationMs)
  // Cap to a readable cadence (~430ms per beat) by sampling across the WHOLE journey,
  // keeping its first and last destinations so the arc (locate → members → vanilla branches) stays intact.
  const maxBeats = Math.max(4, Math.min(12, Math.floor(total / 430)))
  if (unique.length > maxBeats) {
    const sampled: AtlasFilmFrame[] = []
    for (let i = 0; i < maxBeats; i += 1) {
      const idx = Math.round((i * (unique.length - 1)) / (maxBeats - 1))
      const frame = unique[idx]
      const prev = sampled.at(-1)
      if (prev && prev.levelId === frame.levelId && prev.focusId === frame.focusId && prev.linkId === frame.linkId && prev.stepIndex === frame.stepIndex) continue
      sampled.push(frame)
    }
    unique = sampled
  }
  if (unique.length < 3) {
    // Never let a scene freeze on the previous scene's end frame: synthesize deterministic forward beats on
    // unvisited child cards or real relation targets on/around the current level.
    const seed: AtlasFilmFrame = unique[0] || startFrame
    const seedLevel = detailOf(ctx, seed.levelId) || detailOf(ctx, chainFor(ctx, seed.levelId).at(-2) || 'd:mod') || detailOf(ctx, 'root')
    const extra: AtlasFilmFrame[] = []
    if (seedLevel) {
      const chain = chainFor(ctx, seedLevel.node.id)
      const parentDetail = detailOf(ctx, chain.length >= 2 ? chain[chain.length - 2] : undefined)
      const pools: Array<{ level: AtlasNodeDetail; children: AtlasNodeView[] }> = []
      if (seedLevel.children.length) pools.push({ level: seedLevel, children: seedLevel.children })
      if (parentDetail) pools.push({ level: parentDetail, children: parentDetail.children })
      for (const pool of pools) {
        for (const child of pool.children) {
          const cand: AtlasFilmFrame = { levelId: pool.level.node.id, focusId: child.id, note: `浏览 ${child.nature} · ${child.name}（${shortNote(child.gloss) || pool.level.node.name}）` }
          extra.push(cand)
          if (extra.length >= 8) break
        }
        if (extra.length >= 8) break
      }
      if (extra.length === 0) {
        for (const rel of relationLinks(seedLevel, new Set(), 8)) {
          extra.push({ levelId: seedLevel.node.id, ...linkFrameExtras(rel), note: `${seedLevel.node.name} ${verbOf(rel)} ${rel.target.name}` })
          if (extra.length >= 4) break
        }
      }
    }
    // Build a non-repeating sequence interleaving unique and extra frames, never equal to startFrame on the first beat
    // and never forming an A -> B -> A level bounce.
    const pool = [...unique]
    let ei = 0
    const out: AtlasFilmFrame[] = []
    const canPlace = (cand: AtlasFilmFrame): boolean => {
      const prev = out.at(-1) || startFrame
      const prevKey = `${prev.levelId}|${prev.focusId || ''}|${prev.stepIndex ?? ''}`
      const candKey = `${cand.levelId}|${cand.focusId || ''}|${cand.stepIndex ?? ''}`
      if (prevKey === candKey && (out.length > 0 || prev.levelId === cand.levelId)) return false
      const beforePrev = out.length > 1 ? out[out.length - 2] : undefined
      if (beforePrev && cand.levelId === beforePrev.levelId && cand.levelId !== prev.levelId) return false
      return true
    }
    while (out.length < 6 && (pool.length > 0 || ei < extra.length)) {
      const tryUnique = pool.length > 0 && (out.length % 2 === 0 || ei >= extra.length)
      if (tryUnique) {
        const cand = pool.shift()!
        if (canPlace(cand)) out.push(cand)
      } else if (ei < extra.length) {
        const cand = extra[ei++]
        if (canPlace(cand)) out.push(cand)
      } else {
        const cand = pool.shift()!
        if (canPlace(cand)) out.push(cand)
      }
    }
    unique = out.length > 0 ? out : [seed]
  }
  const n = unique.length
  const stepMs = total / n
  const segments: AtlasFilmSegment[] = []
  const beats: AtlasFilmBeat[] = []
  for (let i = 0; i < n; i += 1) {
    const from = Math.round(i * stepMs)
    const to = i === n - 1 ? Math.round(total) : Math.round((i + 1) * stepMs)
    const previousFrame = i === 0 ? startFrame : unique[i - 1]
    const motion = motionBetween(ctx, previousFrame, unique[i])
    // Camera/focus move takes most of the beat; the hold window still animates cursor, highlight and readout.
    const arrivalTo = motion === 'hold' ? from : Math.min(to, from + Math.max(180, Math.round((to - from) * 0.68)))
    const kind = kindForFrame(unique[i], defaultKind)
    const label = unique[i].note || ''
    beats.push({ id: `beat_${i}`, kind, label, from, to })
    if (arrivalTo > from) {
      segments.push({ from, to: arrivalTo, fromFrame: previousFrame, frame: unique[i], kind, motion, label })
    }
    if (to > arrivalTo) {
      segments.push({ from: arrivalTo, to, fromFrame: unique[i], frame: unique[i], kind, motion: 'hold', label })
    }
  }
  return { segments, beats }
}

/**
 * Calm, non-dizzying timeline: keeps at most `maxBeats` distinct beats, each with a
 * smooth ~560ms arrival and >=1s steady hold. Total duration is ALWAYS clamped
 * to `durationMs` (<= 5000 ms for source scenes).
 */
export function buildCalmTimeline(
  ctxInput: { details: Record<string, AtlasNodeDetail>; trails: Map<string, string[]>; index: AtlasIndex },
  frames: readonly AtlasFilmFrame[],
  startFrame: AtlasFilmFrame,
  durationMs: number,
  defaultKind: AtlasFilmBeatKind,
  maxBeats = 3
): { segments: AtlasFilmSegment[]; beats: AtlasFilmBeat[] } {
  const ctx = ctxInput as unknown as JourneyContext
  const total = Math.max(1200, Math.min(5000, Math.round(durationMs)))
  let unique: AtlasFilmFrame[] = []
  for (const frame of frames) {
    const prev = unique.at(-1) || startFrame
    const same = prev.levelId === frame.levelId && prev.focusId === frame.focusId
      && prev.linkId === frame.linkId && prev.stepIndex === frame.stepIndex
    if (same) {
      if (unique.at(-1) && frame.note) unique.at(-1)!.note = frame.note
      continue
    }
    // Avoid A -> B -> A level bounce.
    const beforePrev = unique.length > 1 ? unique[unique.length - 2] : (unique.length === 1 ? startFrame : undefined)
    if (beforePrev && frame.levelId === beforePrev.levelId && frame.levelId !== prev.levelId) continue
    unique.push({ ...frame })
  }
  if (unique.length > maxBeats) {
    // Evenly sample across the journey so the final destination is always preserved.
    const sampled: AtlasFilmFrame[] = []
    for (let i = 0; i < maxBeats; i += 1) {
      const idx = Math.round((i * (unique.length - 1)) / (maxBeats - 1))
      const f = unique[idx]
      const p = sampled.at(-1)
      if (p && p.levelId === f.levelId && p.focusId === f.focusId && p.stepIndex === f.stepIndex && p.linkId === f.linkId) continue
      sampled.push(f)
    }
    unique = sampled.length ? sampled : unique.slice(0, 1)
  }
  if (unique.length === 0) unique = [{ ...startFrame }]
  const n = unique.length
  const stepMs = total / n
  const segments: AtlasFilmSegment[] = []
  const beats: AtlasFilmBeat[] = []
  for (let i = 0; i < n; i += 1) {
    const from = Math.round(i * stepMs)
    const to = i === n - 1 ? total : Math.round((i + 1) * stepMs)
    const previousFrame = i === 0 ? startFrame : unique[i - 1]
    const motion = motionBetween(ctx, previousFrame, unique[i])
    // Long, gentle transition (up to 62% of the slot, min 650ms); never an abrupt cut.
    const arrivalTo = motion === 'hold' ? from : Math.min(to - 150, from + Math.max(650, Math.round((to - from) * 0.62)))
    const kind = kindForFrame(unique[i], defaultKind)
    const label = unique[i].note || ''
    beats.push({ id: `beat_${i}`, kind, label, from, to })
    if (arrivalTo > from) segments.push({ from, to: arrivalTo, fromFrame: previousFrame, frame: unique[i], kind, motion, label })
    if (to > arrivalTo) segments.push({ from: arrivalTo, to, fromFrame: unique[i], frame: unique[i], kind, motion: 'hold', label })
  }
  return { segments, beats }
}

/** Build three independent, simultaneous lookup lanes from real graph data; `cursor` rotates members across scenes. */
export function buildParallelLanes(
  index: AtlasIndex,
  anchorDetail: AtlasNodeDetail,
  modFileId: string | undefined,
  anchorId: string,
  detailLookup: (id: string | undefined) => AtlasNodeDetail | undefined,
  cursor = 0
): { lanes: AtlasFilmParallelLane[]; summary: AtlasFilmFrame } {
  const uniqPush = (arr: AtlasFilmFrame[], f: AtlasFilmFrame): void => {
    const prev = arr.at(-1)
    if (prev && prev.levelId === f.levelId && prev.focusId === f.focusId && prev.stepIndex === f.stepIndex && prev.linkId === f.linkId) return
    arr.push(f)
  }

  // LANE A — 模组实现: rotate through class members per scene (cursor offset), each with its real relationship if any.
  const modFileDetail = modFileId ? detailLookup(modFileId) : detailLookup(anchorDetail.node.id)
  const laneAFrames: AtlasFilmFrame[] = []
  const classDetail = modFileDetail
    ? detailLookup((modFileDetail.children.find((c) => c.kind === 'modclass') || modFileDetail.children[0])?.id)
    : undefined
  if (classDetail) {
    const pool = classDetail.children.filter((m) => m.kind === 'modmember' || m.kind === 'method' || m.kind === 'field')
    const orderedPool = pool.length ? pool : classDetail.children
    if (orderedPool.length) {
      for (let i = 0; i < orderedPool.length; i += 1) {
        const m = orderedPool[(i + cursor * 2) % orderedPool.length]
        const md = detailLookup(m.id)
        const rel = md ? relationLinks(md, new Set([classDetail.node.id]), 1)[0] : undefined
        uniqPush(laneAFrames, {
          levelId: classDetail.node.id,
          focusId: m.id,
          ...(rel ? linkFrameExtras(rel) : {}),
          note: `${m.name}${rel ? ` · ${verbOf(rel)} ${rel.target.name}` : ` · ${shortNote(m.gloss || md?.node.gloss) || m.nature}`}`
        })
        if (laneAFrames.length >= 3) break
      }
    }
  }
  if (laneAFrames.length === 0 && modFileDetail) {
    uniqPush(laneAFrames, { levelId: modFileDetail.node.id, note: `模组目标 ${modFileDetail.node.name}` })
  }

  // LANE B — 关联模块: rotate among related mod files (excluding anchor), then fallback to vanilla package members.
  const relatedFiles = anchorDetail.relations
    .filter((r) => r.kind === 'file')
    .map((r) => detailLookup(r.target.id))
    .filter((d): d is AtlasNodeDetail => Boolean(d && d.node.kind === 'modfile' && d.node.id !== modFileId))
  const modDomain = detailLookup('d:mod')
  const siblingFiles = (modDomain?.children || [])
    .filter((c) => c.kind === 'modfile' && c.id !== modFileId && !relatedFiles.some((r) => r.node.id === c.id))
    .map((c) => detailLookup(c.id))
    .filter((d): d is AtlasNodeDetail => Boolean(d))
  const laneBPool = [...relatedFiles, ...siblingFiles]
  const laneBFrames: AtlasFilmFrame[] = []
  if (laneBPool.length) {
    for (let pick = 0; pick < Math.min(2, laneBPool.length); pick += 1) {
      const target = laneBPool[(cursor + pick) % laneBPool.length]
      const cd = detailLookup(target.children.find((c) => c.kind === 'modclass')?.id || target.children[0]?.id)
      if (cd) {
        const members = cd.children.filter((m) => m.kind === 'modmember' || m.kind === 'method')
        const m = members[(cursor + pick) % Math.max(1, members.length)]
        uniqPush(laneBFrames, { levelId: cd.node.id, ...(m ? { focusId: m.id } : {}), note: `${cd.node.name}${m ? ` · ${m.name}` : ''}` })
      } else {
        uniqPush(laneBFrames, { levelId: target.node.id, note: `关联文件 ${target.node.name}` })
      }
      if (laneBFrames.length >= 3) break
    }
  }

  // LANE C — 原版机制: pick the (cursor)-th distinct vanilla target so repeated scenes explore different vanilla classes/methods!
  const richEnough = (nodeId: string, kind: string): boolean => {
    if (kind === 'method') return traceStepsOf(detailLookup(nodeId) || ({} as AtlasNodeDetail)).length >= 1 || Boolean(detailLookup(nodeId)?.relations.length)
    if (kind === 'class') {
      const cd = detailLookup(nodeId)
      return Boolean(cd && cd.children.some((m) => m.kind === 'method' && !m.name.endsWith('()')))
    }
    return false
  }
  const vanillaRels = anchorDetail.relations
    .filter((r) => r.kind !== 'member' && !(r.kind === 'file' && r.dir === 'in') && (r.target.kind === 'class' || r.target.kind === 'method') && richEnough(r.target.id, r.target.kind))
    .filter((rel, idx, arr) => arr.findIndex((x) => x.target.id === rel.target.id) === idx)
    .sort((a, b) => (RELATION_PRIORITY[b.kind] || 0) - (RELATION_PRIORITY[a.kind] || 0))
  const laneCFrames: AtlasFilmFrame[] = []
  const chooseRel = vanillaRels[cursor % Math.max(1, vanillaRels.length)] || vanillaRels[0]
  if (chooseRel) {
    const vd = detailLookup(chooseRel.target.id)
    if (vd && chooseRel.target.kind === 'class') {
      const members = vd.children.filter((c) => c.kind === 'method' || c.kind === 'field')
      const nonCtor = members.filter((x) => x.kind === 'method' && !x.name.endsWith('()'))
      const m = (nonCtor.length ? nonCtor[(cursor * 2) % nonCtor.length] : undefined) || bestMethodInClass(vd, new Set()) || members[0]
      uniqPush(laneCFrames, { levelId: vd.node.id, ...(m ? { focusId: m.id } : {}), note: `原版 ${vd.node.name}${m ? ` · ${m.name}` : ''}` })
      if (m) {
        const md = detailLookup(m.id)
        const steps = md ? traceStepsOf(md) : []
        if (steps.length) {
          // Method leaf trace steps 0 & 1 give 2 real distinct frames on the mechanism page.
          laneCFrames.length = 0
          uniqPush(laneCFrames, { levelId: vd.node.id, focusId: m.id, note: `原版 ${vd.node.name} · 打开 ${m.name}` })
          uniqPush(laneCFrames, { levelId: m.id, stepIndex: 0, note: `${m.name} · ${steps[0].label}` })
          if (steps[1]) uniqPush(laneCFrames, { levelId: m.id, stepIndex: 1, note: `${m.name} · ${steps[1].label}` })
        } else if (md) {
          for (const rel of relationLinks(md, new Set([vd.node.id]), 2).slice(0, 2)) {
            uniqPush(laneCFrames, { levelId: vd.node.id, focusId: m.id, ...linkFrameExtras(rel), note: `${m.name} ${verbOf(rel)} ${rel.target.name}` })
          }
        }
      }
    } else if (vd) {
      const steps = traceStepsOf(vd)
      uniqPush(laneCFrames, { levelId: vd.node.id, ...(steps[0] ? { stepIndex: 0 } : {}), note: `${vd.node.name} · ${shortNote(vd.node.gloss) || '原版机制'}` })
      if (steps[1]) uniqPush(laneCFrames, { levelId: vd.node.id, stepIndex: 1, note: `${vd.node.name} · ${steps[1].label}` })
    }
  }

  const finalize = (frames: AtlasFilmFrame[], fallbackDetail: AtlasNodeDetail | undefined, label: string): AtlasFilmFrame[] => {
    const out = frames.slice(0, 3)
    // Never leave fewer than 2 distinct frames when fallbackDetail has children: walk unused children.
    if (out.length < 2 && fallbackDetail) {
      const usedIds = new Set(out.map((f) => f.focusId || f.levelId))
      for (const child of fallbackDetail.children) {
        if (usedIds.has(child.id)) continue
        usedIds.add(child.id)
        uniqPush(out, { levelId: fallbackDetail.node.id, focusId: child.id, note: `${label} · ${child.name}` })
        if (out.length >= 3) break
      }
      if (!out.length) uniqPush(out, { levelId: fallbackDetail.node.id, note: label })
    }
    return out.filter((f, i) => i === 0 || f.levelId !== out[i - 1].levelId || f.focusId !== out[i - 1].focusId || f.stepIndex !== out[i - 1].stepIndex || f.linkId !== out[i - 1].linkId)
  }

  const lanes: AtlasFilmParallelLane[] = [
    { id: 'lane-mod', title: '模组实现', subtitle: classDetail?.node.name || anchorDetail.node.name, accent: 'write', frames: finalize(laneAFrames, modFileDetail, '模组实现') },
    { id: 'lane-refs', title: '关联模块', subtitle: (laneBPool[cursor % Math.max(1, laneBPool.length)]?.node.name) || '模组其他文件', accent: 'read', frames: finalize(laneBFrames, modDomain, '关联模组') },
    { id: 'lane-vanilla', title: '原版机制', subtitle: chooseRel?.target.name || '原版行为', accent: 'trace', frames: finalize(laneCFrames, detailLookup('d:items'), '原版机制') }
  ]
  void index
  // Convergence result: prefer the main class/anchor level with a fresh focus so finale is clear and related to task.
  const mainClassId = laneAFrames[0]?.levelId
  const summary: AtlasFilmFrame = mainClassId
    ? { levelId: mainClassId, ...(laneAFrames.at(-1)?.focusId ? { focusId: laneAFrames.at(-1)!.focusId } : {}), note: `已锁定修改落点：${classDetail?.node.name || anchorDetail.node.name}` }
    : { levelId: anchorDetail.node.id, note: anchorDetail.node.name }
  return { lanes, summary }
}

/** Pure timeline evaluation shared by the React stage and offline tests. */
export function atlasFilmFrameAt(
  plan: Pick<AtlasFilmScenePlan, 'startFrame' | 'segments' | 'durationMs'>,
  timeMs: number,
  durationMs = plan.durationMs
): { frame: AtlasFilmFrame; fromFrame: AtlasFilmFrame; progress: number | null; segmentIndex: number; motion: AtlasFilmSegment['motion']; kind: AtlasFilmBeatKind } {
  const segments = plan.segments
  if (!segments.length) return { frame: plan.startFrame, fromFrame: plan.startFrame, progress: null, segmentIndex: 0, motion: 'hold', kind: 'inspect' }
  const total = Math.max(1, durationMs)
  const time = Math.max(0, Math.min(total, timeMs))
  let index = segments.findIndex((seg, i) => time < seg.to || i === segments.length - 1)
  if (index < 0) index = segments.length - 1
  const segment = segments[index]
  if (segment.motion === 'hold' || segment.to <= segment.from) {
    return { frame: segment.frame, fromFrame: segment.fromFrame, progress: null, segmentIndex: index, motion: 'hold', kind: segment.kind }
  }
  const progress = Math.max(0, Math.min(1, (time - segment.from) / (segment.to - segment.from)))
  return { frame: segment.frame, fromFrame: segment.fromFrame, progress, segmentIndex: index, motion: segment.motion, kind: segment.kind }
}

function traceStepsOf(detail: AtlasNodeDetail): Array<{ id: string; label: string; kind: string }> {
  const seen = new Set<string>()
  const out: Array<{ id: string; label: string; kind: string }> = []
  for (const entry of detail.trace) {
    if (seen.has(entry.id)) continue
    seen.add(entry.id)
    out.push(entry)
    if (out.length >= 4) break
  }
  return out
}

interface MemberSpan { memberId: string; startLine: number; endLine: number; name: string }

function memberSpansForFile(projectRoot: string | undefined, relativePath: string, fileDetail: AtlasNodeDetail, readText?: (file: string) => string | undefined): MemberSpan[] {
  const classIds = new Set(fileDetail.children.filter((child) => child.kind === 'modclass').map((child) => child.id))
  if (!projectRoot || classIds.size === 0) return []
  try {
    const base = realpathSync(projectRoot)
    const absolute = path.resolve(base, relativePath)
    if (!absolute.startsWith(base + path.sep)) return []
    if (!existsSync(absolute) || !statSync(absolute).isFile() || statSync(absolute).size > 1024 * 1024) return []
    const text = readText ? readText(absolute) : readFileSync(absolute, 'utf8')
    const outline = outlineJava(text)
    const spans: MemberSpan[] = []
    for (const type of outline.types) {
      const qualified = outline.packageName ? `${outline.packageName}.${type.qualifiedName}` : type.qualifiedName
      if (!classIds.has(atlasId('mc', qualified))) continue
      const seen = new Map<string, number>()
      for (const method of [...type.methods].sort((a, b) => a.startLine - b.startLine)) {
        const times = (seen.get(method.name) || 0) + 1
        seen.set(method.name, times)
        spans.push({ memberId: atlasId('mm', `${qualified}#${method.name}${times > 1 ? `@${times}` : ''}`), startLine: method.startLine, endLine: method.endLine, name: method.name })
      }
    }
    return spans
  } catch { return [] }
}

function spansInRange(spans: MemberSpan[], lineStart?: number, lineEnd?: number): MemberSpan[] {
  if (!lineStart) return []
  const end = lineEnd && lineEnd >= lineStart ? lineEnd : lineStart
  return spans.filter((span) => span.startLine <= end && span.endLine >= lineStart)
}

function shortNote(text: string | undefined, max = 86): string | undefined {
  if (!text) return undefined
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return undefined
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

function verbOf(relation: Pick<AtlasRelationView, 'kind' | 'dir'>): string {
  const labels = SOURCE_RELATION_LABEL[relation.kind] || { out: relation.kind, in: relation.kind }
  return relation.dir === 'out' ? labels.out : labels.in
}

function linkFrameExtras(rel: AtlasRelationView): Pick<AtlasFilmFrame, 'linkId' | 'linkName' | 'linkNature' | 'linkLabel'> {
  return { linkId: rel.target.id, linkName: rel.target.name, linkNature: rel.target.nature, linkLabel: verbOf(rel) }
}

function relationLinks(detail: AtlasNodeDetail, excludeIds: Set<string>, limit = 8): AtlasRelationView[] {
  const best = new Map<string, { relation: AtlasRelationView; score: number }>()
  for (const relation of detail.relations) {
    if (!DRAWN_LINK_KINDS.has(relation.kind)) continue
    // Incoming `file` edges just point to whichever mod file happened to mention this symbol — not a forward lead.
    if (relation.kind === 'file' && relation.dir === 'in') continue
    if (excludeIds.has(relation.target.id)) continue
    const score = (RELATION_PRIORITY[relation.kind] ?? 1) + (relation.dir === 'out' ? 0.6 : 0)
    const existing = best.get(relation.target.id)
    if (!existing || score > existing.score) best.set(relation.target.id, { relation, score })
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit).map((row) => row.relation)
}

function isRichMethodNode(node: AtlasNodeView | undefined): boolean {
  if (!node) return false
  if (node.kind !== 'method') return false
  return !/\(\)$/.test(node.name)
}

function memberOrder(detail: AtlasNodeDetail, localUsed: Set<string>, rotation: number): AtlasNodeView[] {
  const pool = detail.children.filter((m) => m.kind === 'modmember' || m.kind === 'method' || m.kind === 'field')
  const decorated = pool.map((m) => ({
    node: m,
    ctorPenalty: m.name.endsWith('()') && m.kind !== 'method' ? -40 : /\(\)$/.test(m.name) ? -12 : 0,
    weight: Math.log2(Math.max(2, m.weight))
  }))
  const sortedFresh = [...decorated].sort((a, b) => (localUsed.has(a.node.id) ? 1 : 0) - (localUsed.has(b.node.id) ? 1 : 0) || (b.ctorPenalty + b.weight) - (a.ctorPenalty + a.weight))
  if (sortedFresh.length > 1 && rotation > 0) {
    const cut = Math.max(1, sortedFresh.length - 1)
    const start = rotation % cut
    const head = sortedFresh.slice(0, cut)
    const tail = sortedFresh.slice(cut)
    const rotated = [...head.slice(start), ...head.slice(0, start), ...tail]
    const priority = (item: { node: AtlasNodeView }) => (localUsed.has(item.node.id) ? 1 : 0)
    rotated.sort((a, b) => priority(a) - priority(b))
    return rotated.map((d) => d.node)
  }
  return sortedFresh.map((d) => d.node)
}

function bestMethodInClass(detail: AtlasNodeDetail, localUsed: Set<string>): AtlasNodeView | undefined {
  const pool = detail.children.filter((c) => isRichMethodNode(c) && !localUsed.has(c.id))
  const all = pool.length ? pool : detail.children.filter((c) => c.kind === 'method' || c.kind === 'field')
  return [...all].sort((a, b) => b.weight - a.weight)[0]
}

/** Build one continuous journey for all source scenes of a film. */
export function planAtlasFilmJourney(index: AtlasIndex, scenes: readonly SourceSceneInput[], options: PlanOptions = {}): AtlasFilmJourney {
  const ctx: JourneyContext = { index, details: {}, trails: new Map() }
  const outScenes: Record<string, AtlasFilmScenePlan> = {}
  let prevEndFrame: AtlasFilmFrame | undefined
  const globalUsed = new Set<string>()
  const classRotation = new Map<string, number>()
  let parallelCursor = 0
  /** Persistent change cards across scenes: once a change is declared, its card stays visible with evolving status. */
  const openChanges = new Map<string, { id: string; title: string; current: string; desired: string; status: string; modFiles: string[]; target?: Record<string, unknown> }>()

  const spanCache = new Map<string, MemberSpan[]>()
  const spansForFileId = (fileId: string): MemberSpan[] => {
    if (spanCache.has(fileId)) return spanCache.get(fileId)!
    const fd = detailOf(ctx, fileId)
    const relPath = fd ? String((fd.node as { modPath?: string }).modPath || '') : ''
    const spans = fd && relPath ? memberSpansForFile(options.projectRoot, relPath, fd, options.readText) : []
    spanCache.set(fileId, spans)
    return spans
  }

  const traceLeafFrames = (targetDetail: AtlasNodeDetail, used: Set<string>): AtlasFilmFrame[] => {
    const steps = traceStepsOf(targetDetail)
    const out: AtlasFilmFrame[] = []
    if (steps.length >= 2) {
      const count = Math.min(3, steps.length)
      for (let i = 0; i < count; i += 1) {
        out.push({
          levelId: targetDetail.node.id,
          stepIndex: i,
          note: `${targetDetail.node.name} · ${SOURCE_RELATION_LABEL[steps[i].kind]?.out || '调用'} ${steps[i].label}`
        })
      }
      const rel = relationLinks(targetDetail, new Set([targetDetail.node.id]), 2).find((r) => !used.has(r.target.id))
      if (rel) out.push({ levelId: targetDetail.node.id, ...linkFrameExtras(rel), note: `${targetDetail.node.name} ${verbOf(rel)} ${rel.target.name}` })
    } else if (steps.length === 1) {
      out.push({ levelId: targetDetail.node.id, stepIndex: 0, note: `${targetDetail.node.name} · ${SOURCE_RELATION_LABEL[steps[0].kind]?.out || '调用'} ${steps[0].label}` })
    }
    return out
  }

  /** Visit a vanilla class/method/field/modfile target along its real cards. */
  const visitTarget = (targetDetail: AtlasNodeDetail, opts: { compact?: boolean; viaVerb?: string; viaName?: string } = {}): AtlasFilmFrame[] => {
    const out: AtlasFilmFrame[] = []
    const pushT = (frame: AtlasFilmFrame) => {
      const prev = out.at(-1)
      if (prev && prev.levelId === frame.levelId && prev.focusId === frame.focusId && prev.linkId === frame.linkId && prev.stepIndex === frame.stepIndex) return
      out.push(frame)
      if (frame.focusId) globalUsed.add(frame.focusId)
      globalUsed.add(targetDetail.node.id)
    }

    // Field or method with no rich trace: show it on its parent class map instead of a sparse leaf page.
    if (targetDetail.node.kind === 'field' || targetDetail.node.kind === 'modmember' || (targetDetail.node.kind === 'method' && traceStepsOf(targetDetail).length === 0)) {
      const chain = chainFor(ctx, targetDetail.node.id)
      const ownerClassId = chain.length >= 2 ? chain[chain.length - 2] : undefined
      const ownerClass = detailOf(ctx, ownerClassId)
      const cardId = atlasCardOnLevel(ownerClass, targetDetail.node.id)
      if (ownerClass && cardId) {
        pushT({ levelId: ownerClass.node.id, focusId: cardId, note: `${opts.viaVerb ? opts.viaVerb + ' ' : ''}${targetDetail.node.name} · ${shortNote(targetDetail.node.gloss) || ownerClass.node.name}` })
        const rels = relationLinks(targetDetail, new Set([ownerClass.node.id]), 3)
        for (const rel of rels.slice(0, opts.compact ? 1 : 2)) {
          pushT({ levelId: ownerClass.node.id, focusId: cardId, ...linkFrameExtras(rel), note: `${targetDetail.node.name} ${verbOf(rel)} ${rel.target.name}` })
        }
        return out
      }
    }

    if (targetDetail.node.kind === 'method' || traceStepsOf(targetDetail).length >= 2) {
      // Open its method mechanism leaf via parent class map if there is room and it's not a compact hop.
      if (!opts.compact) {
        const chain = chainFor(ctx, targetDetail.node.id)
        const ownerClassId = chain.length >= 2 ? chain[chain.length - 2] : undefined
        const ownerClass = detailOf(ctx, ownerClassId)
        const cardId = atlasCardOnLevel(ownerClass, targetDetail.node.id)
        if (ownerClass && cardId && prevEndFrame?.levelId !== ownerClass.node.id) {
          pushT({ levelId: ownerClass.node.id, focusId: cardId, note: `查看 ${ownerClass.node.name} 的 ${targetDetail.node.name}` })
        }
      }
      for (const frame of traceLeafFrames(targetDetail, localUsedSet())) pushT(frame)
      return out
    }

    if (targetDetail.node.kind === 'modfile') {
      const cls = targetDetail.children.find((c) => c.kind === 'modclass') || targetDetail.children[0]
      const cd = detailOf(ctx, cls?.id)
      if (cd) {
        const ordered = memberOrder(cd, localUsedSet(), classRotation.get(cd.node.id) || 0)
        for (const m of ordered.slice(0, opts.compact ? 1 : 2)) {
          pushT({ levelId: cd.node.id, focusId: m.id, note: `${cd.node.name} · ${m.name}` })
        }
        classRotation.set(cd.node.id, (classRotation.get(cd.node.id) || 0) + 1)
      } else {
        pushT({ levelId: targetDetail.node.id, note: `对照模组文件 ${targetDetail.node.name}` })
      }
      return out
    }

    // Class / package: enter via its parent package (when it is a class and not already on that package), then class members.
    const chain = chainFor(ctx, targetDetail.node.id)
    const parentId = chain.length >= 2 ? chain[chain.length - 2] : undefined
    const parent = detailOf(ctx, parentId)
    if (!opts.compact && targetDetail.node.kind === 'class' && parent && parent.node.id !== targetDetail.node.id) {
      pushT({ levelId: parent.node.id, focusId: targetDetail.node.id, note: `${opts.viaVerb ? opts.viaVerb + ' · ' : ''}${targetDetail.node.name} 位于「${parent.node.name}」` })
    }
    const method = bestMethodInClass(targetDetail, localUsedSet())
    pushT({ levelId: targetDetail.node.id, ...(method ? { focusId: method.id } : {}), note: `${targetDetail.node.name} · ${shortNote(targetDetail.node.gloss) || `${targetDetail.childTotal} 项`}` })
    if (method) {
      localUsedSet().add(method.id)
      globalUsed.add(method.id)
      if (!opts.compact) {
        const md = detailOf(ctx, method.id)
        if (md) {
          for (const frame of traceLeafFrames(md, localUsedSet()).slice(0, 2)) pushT(frame)
        }
      }
    }
    return out
  }

  const perSceneUsed = new Set<string>()
  function localUsedSet(): Set<string> { return perSceneUsed }

  for (let s = 0; s < scenes.length; s += 1) {
    perSceneUsed.clear()
    for (const id of globalUsed) perSceneUsed.add(id)

    const scene = scenes[s]
    const data = scene.data || {}
    const target = data.target && typeof data.target === 'object' ? data.target as { kind?: string; path?: string; className?: string; member?: string; lineStart?: number; lineEnd?: number } : undefined
    const reason = typeof data.reason === 'string' ? data.reason : undefined
    const change = data.change && typeof data.change === 'object' ? data.change as { id?: string; title?: string; current?: string; desired?: string; status?: string; modFiles?: unknown } : undefined
    const writing = data.writing === true || /编写/.test(scene.title || '')
    const changeStatus = change?.status
    const sceneMode: AtlasFilmBeatKind = writing || changeStatus === 'editing' || changeStatus === 'planned'
      ? 'patch'
      : changeStatus === 'verifying' || changeStatus === 'done' || change
        ? 'trace'
        : 'inspect'

    const modFiles: string[] = []
    const addModFile = (value: unknown): void => {
      if (typeof value === 'string' && value.toLowerCase().endsWith('.java') && !modFiles.includes(value)) modFiles.push(value)
    }
    if (target?.kind === 'mod') addModFile(target.path)
    if (Array.isArray(change?.modFiles)) for (const file of change.modFiles) addModFile(file)
    if (Array.isArray(data.modFiles)) for (const file of data.modFiles) addModFile(file)
    const modFileIds = modFiles.map((file) => atlasId('mf', file)).filter((id) => Boolean(index.nodes[id]))

    let anchorId = target && target.kind !== 'concept' ? resolveAtlasSpot(index, target as never) : undefined
    if (!anchorId && modFileIds.length > 0) anchorId = modFileIds[0]
    if (!anchorId) anchorId = prevEndFrame?.levelId || detailOf(ctx, 'd:mod')?.children[0]?.id || 'd:mod'
    const anchorDetail = detailOf(ctx, anchorId) || detailOf(ctx, 'd:mod') || detailOf(ctx, 'root')!
    anchorId = anchorDetail.node.id
    const anchorChain = chainFor(ctx, anchorId)
    const modFileId = anchorDetail.node.kind === 'modfile'
      ? anchorDetail.node.id
      : modFileIds[0] || anchorChain.find((id) => id.startsWith('mf:'))

    const durationMs = Math.max(1800, Math.round(scene.durationMs || 5200))
    // Desired beat count from duration: one beat every ~480ms (min 5, max 11).
    const desiredBeats = Math.max(5, Math.min(11, Math.round(durationMs / 480)))
    const candidates: AtlasFilmFrame[] = []
    const push = (frame: AtlasFilmFrame): void => {
      const prev = candidates.at(-1)
      if (prev && prev.levelId === frame.levelId && prev.focusId === frame.focusId && prev.linkId === frame.linkId && prev.stepIndex === frame.stepIndex) return
      candidates.push(frame)
      if (frame.focusId) { perSceneUsed.add(frame.focusId); globalUsed.add(frame.focusId) }
      if (frame.linkId) globalUsed.add(frame.linkId)
    }

    const anchorIsFile = anchorDetail.node.kind === 'modfile'
    const anchorIsLeaf = !anchorIsFile && (anchorDetail.node.kind === 'method' || anchorDetail.node.kind === 'modmember' || anchorDetail.node.kind === 'field' || anchorDetail.children.length === 0)

    if (anchorIsFile) {
      const fileId = anchorDetail.node.id
      const classes = anchorDetail.children.filter((c) => c.kind === 'modclass')
      const mainClass = classes[0]
      const mainClassDetail = detailOf(ctx, mainClass?.id)
      const spans = spansForFileId(fileId)
      const lineHits = spansInRange(spans, target?.lineStart, target?.lineEnd)
      const narrow = target?.lineStart !== undefined && (target.lineEnd ?? target.lineStart) - target.lineStart <= 12
      const actionWord = changeStatus === 'done' ? '已落地' : changeStatus === 'verifying' ? '核对' : (writing || changeStatus === 'editing' || changeStatus === 'planned') ? '编写' : '查看'

      const pickedMembers: AtlasNodeView[] = []
      if (mainClassDetail) {
        const rotation = classRotation.get(mainClassDetail.node.id) || 0
        const ordered = memberOrder(mainClassDetail, perSceneUsed, rotation)
        classRotation.set(mainClassDetail.node.id, rotation + 1)

        // Pick fresh distinct members (or line-mapped when narrow).
        const pool = mainClassDetail.children.filter((m) => m.kind === 'modmember' || m.kind === 'method' || m.kind === 'field')
        const lineMembers: AtlasNodeView[] = []
        for (const hit of lineHits) {
          const m = pool.find((item) => item.id === hit.memberId)
          if (m && !lineMembers.some((x) => x.id === m.id)) lineMembers.push(m)
        }
        const initialPicked: AtlasNodeView[] = narrow && lineMembers.length ? lineMembers.slice(0, 2) : []
        for (const m of initialPicked) pickedMembers.push(m)
        for (const m of [...ordered.filter((x) => !perSceneUsed.has(x.id)), ...ordered, ...lineMembers]) {
          if (pickedMembers.length >= 3) break
          if (!pickedMembers.some((x) => x.id === m.id)) pickedMembers.push(m)
        }

        const prev = prevEndFrame
        const domainLevel = detailOf(ctx, 'd:mod')
        // Opening establishing shot (first source scene only, or when coming from a non-adjacent context once in a while):
        if (s === 0 && domainLevel && (!prev || prev.levelId !== domainLevel.node.id)) {
          push({ levelId: domainLevel.node.id, focusId: fileId, note: `在源码图谱中定位「${anchorDetail.node.name}」` })
        }
        // Enter the class map directly (skips 1-card file screen).
        if (!prev || prev.levelId !== mainClassDetail.node.id || !prev.focusId) {
          push({ levelId: mainClassDetail.node.id, ...(pickedMembers[0] ? { focusId: pickedMembers[0].id } : {}), note: `${mainClassDetail.node.name} · ${mainClassDetail.childTotal} 个成员` })
        }

        // Focus up to 2–3 members with relationship lines where they exist (skip member already focused by entry beat).
        let focusShown = prev && prev.levelId === mainClassDetail.node.id ? prev.focusId : (candidates.at(-1)?.levelId === mainClassDetail.node.id ? candidates.at(-1)?.focusId : undefined)
        for (const member of pickedMembers) {
          if (focusShown === member.id && pickedMembers.length > 1) continue
          if (focusShown !== undefined && memberBeatsCount(candidates, mainClassDetail.node.id) >= 3) break
          const md = detailOf(ctx, member.id)
          const rel = md ? relationLinks(md, new Set([mainClassDetail.node.id]), 1)[0] : undefined
          push({
            levelId: mainClassDetail.node.id,
            focusId: member.id,
            ...(rel ? linkFrameExtras(rel) : {}),
            note: shortNote(rel
              ? `${actionWord} ${member.name} · ${verbOf(rel)} ${rel.target.name}`
              : `${actionWord} ${member.name} · ${md?.node.gloss || member.gloss || member.nature}`)
          })
          focusShown = member.id
          globalUsed.add(member.id)
        }
      }

      // Follow 1–2 real vanilla relationships outward (prefer targets we have not visited yet in this film).
      const fileRelPool = relationLinks(anchorDetail, new Set([fileId, mainClass?.id || '']), 12)
      const nonFieldPool = fileRelPool.filter((r) => r.target.kind !== 'field')
      const orderedRels = [...(nonFieldPool.length ? nonFieldPool : fileRelPool)].sort((a, b) =>
        (globalUsed.has(a.target.id) ? 1 : 0) - (globalUsed.has(b.target.id) ? 1 : 0)
      )
      const firstRel = orderedRels[0]
      if (firstRel) {
        const relDetail = detailOf(ctx, firstRel.target.id)
        const last = candidates.at(-1)
        const keepLevel = last && last.levelId !== firstRel.target.id ? last : undefined
        push({
          levelId: keepLevel ? keepLevel.levelId : anchorDetail.node.id,
          ...(keepLevel?.focusId ? { focusId: keepLevel.focusId } : {}),
          ...linkFrameExtras(firstRel),
          note: `${anchorDetail.node.name} ${verbOf(firstRel)}原版「${firstRel.target.name}」`
        })
        globalUsed.add(firstRel.target.id)
        if (relDetail) {
          for (const f of visitTarget(relDetail, { viaVerb: verbOf(firstRel), viaName: anchorDetail.node.name })) push(f)
        }
      }
      // Extra relations (up to 3 distinct vanilla branches per source scene) — never padded with repeated sibling screens.
      const extraRels = orderedRels.filter((r) => r.target.id !== firstRel?.target.id)
      for (const rel of extraRels) {
        if (candidates.length >= desiredBeats || globalUsed.has(rel.target.id)) continue
        const d2 = detailOf(ctx, rel.target.id)
        if (!d2) continue
        // Show the relationship from the file's class level (focus a real member on it) so the connector starts from a real card.
        const anchorLevel = mainClassDetail ? mainClassDetail.node.id : fileId
        const anchorFocus = mainClassDetail ? (pickedMembers.at(-1)?.id || mainClassDetail.children[0]?.id) : undefined
        push({
          levelId: anchorLevel,
          ...(anchorFocus ? { focusId: anchorFocus } : {}),
          ...linkFrameExtras(rel),
          note: `${anchorDetail.node.name} 还${verbOf(rel)} ${rel.target.name}`
        })
        globalUsed.add(rel.target.id)
        for (const f of visitTarget(d2, { compact: true, viaVerb: verbOf(rel) })) push(f)
      }

      // Sibling mod files only as a rare fallback when a file truly has almost no relations.
      if (candidates.length < 5) {
        const modDomain = detailOf(ctx, 'd:mod')
        const siblings = (modDomain?.children || []).filter((c) => c.id !== fileId && !perSceneUsed.has(c.id))
        for (const sibling of siblings) {
          if (candidates.length >= 5) break
          const sd = detailOf(ctx, sibling.id)
          if (!sd) continue
          const cls = sd.children.find((ch) => ch.kind === 'modclass')
          const cd = detailOf(ctx, cls?.id)
          if (cd) {
            const ordered = memberOrder(cd, perSceneUsed, classRotation.get(cd.node.id) || 0)
            classRotation.set(cd.node.id, (classRotation.get(cd.node.id) || 0) + 1)
            for (const m of ordered.slice(0, 2)) push({ levelId: cd.node.id, focusId: m.id, note: `对照模组 ${cd.node.name} · ${m.name}` })
          }
        }
      }
    } else if (anchorIsLeaf) {
      // Leaf target: approach from its parent class map if not already there, then trace steps + links.
      const chain = anchorChain
      const parentId = chain.length >= 2 ? chain[chain.length - 2] : undefined
      const parent = detailOf(ctx, parentId)
      const cardId = atlasCardOnLevel(parent, anchorId)
      if (parent && cardId && (!prevEndFrame || prevEndFrame.levelId !== parent.node.id || prevEndFrame.focusId !== cardId)) {
        push({ levelId: parent.node.id, focusId: cardId, note: `定位到 ${anchorDetail.node.name}` })
      }
      const leafFrames = anchorDetail.node.kind === 'field' || anchorDetail.node.kind === 'modmember'
        ? []
        : traceLeafFrames(anchorDetail, perSceneUsed)
      if (leafFrames.length) {
        for (const f of leafFrames) push(f)
      } else {
        const linkRels = relationLinks(anchorDetail, new Set(), 4)
        push({ levelId: anchorDetail.node.id, note: shortNote(anchorDetail.node.gloss) || anchorDetail.node.name })
        for (const rel of linkRels) push({ levelId: anchorDetail.node.id, ...linkFrameExtras(rel), note: `${anchorDetail.node.name} ${verbOf(rel)} ${rel.target.name}` })
        // Open a related method/class target so the camera keeps moving instead of hovering one leaf.
        const targetRel = linkRels.find((r) => r.target.kind === 'class' || r.target.kind === 'method')
        const td = detailOf(ctx, targetRel?.target.id)
        if (td) for (const f of visitTarget(td, { viaVerb: targetRel ? verbOf(targetRel) : undefined })) push(f)
      }
    } else {
      // Vanilla package / class / domain: focus cards on the level, open member trace, then neighbouring relation.
      const onLevelFocus = anchorDetail.children.find((c) => !perSceneUsed.has(c.id))?.id || anchorDetail.children[0]?.id
      if (!prevEndFrame || prevEndFrame.levelId !== anchorId || !prevEndFrame.focusId) {
        push({ levelId: anchorId, ...(onLevelFocus ? { focusId: onLevelFocus } : {}), note: shortNote(reason) || `${anchorDetail.node.name} · ${anchorDetail.node.gloss}` })
      }
      const childClasses = anchorDetail.children.filter((c) => ['class', 'modclass', 'method', 'package'].includes(c.kind))
      const sorted = [...childClasses].sort((a, b) => (perSceneUsed.has(a.id) ? 1 : 0) - (perSceneUsed.has(b.id) ? 1 : 0) || b.weight - a.weight)
      for (const child of sorted.slice(0, 3)) {
        if (candidates.length >= desiredBeats) break
        const cd = detailOf(ctx, child.id)
        if (!cd) continue
        if (child.kind === 'method') {
          for (const f of traceLeafFrames(cd, perSceneUsed)) push(f)
        } else {
          for (const f of visitTarget(cd, {})) push(f)
        }
      }
      const crossRel = relationLinks(anchorDetail, new Set(), 4).find((r) => !perSceneUsed.has(r.target.id))
      if (crossRel) {
        const cd = detailOf(ctx, crossRel.target.id)
        push({ levelId: anchorId, ...linkFrameExtras(crossRel), note: `${anchorDetail.node.name} ${verbOf(crossRel)} ${crossRel.target.name}` })
        if (cd) for (const f of visitTarget(cd, { compact: true })) push(f)
      }
    }

    // Enrich forward along real graph edges (never bounce back to root/domain directories to pad beats).
    if (candidates.length < Math.min(desiredBeats, 7)) {
      // 1) Remaining unvisited relationship targets from the anchor itself.
      const moreRels = relationLinks(anchorDetail, new Set(), 16).filter((r) => !perSceneUsed.has(r.target.id))
      for (const rel of moreRels) {
        if (candidates.length >= desiredBeats || perSceneUsed.has(rel.target.id)) break
        const rd = detailOf(ctx, rel.target.id)
        if (!rd) continue
        perSceneUsed.add(rel.target.id)
        const baseLevel = candidates.at(-1)?.levelId || anchorId
        const baseFocus = candidates.at(-1)?.focusId
        push({
          levelId: baseLevel,
          ...(baseFocus ? { focusId: baseFocus } : {}),
          ...linkFrameExtras(rel),
          note: `${anchorDetail.node.name} ${verbOf(rel)} ${rel.target.name}`
        })
        for (const f of visitTarget(rd, { compact: true })) push(f)
      }
    }
    if (candidates.length < 6) {
      // 2) Explore unvisited members of the anchor class (or the class in context) with real trace/relation info.
      const anchorClass = anchorDetail.node.kind === 'class' || anchorDetail.node.kind === 'modclass'
        ? anchorDetail
        : anchorDetail.node.kind === 'modfile'
          ? detailOf(ctx, anchorDetail.children[0]?.id)
          : anchorChain.length >= 2
            ? detailOf(ctx, anchorChain[anchorChain.length - 2])
            : undefined
      if (anchorClass) {
        const ordered = memberOrder(anchorClass, perSceneUsed, classRotation.get(anchorClass.node.id) || 0)
        for (const m of ordered) {
          if (candidates.length >= Math.min(desiredBeats, 8)) break
          if (perSceneUsed.has(m.id)) continue
          const md = detailOf(ctx, m.id)
          const rel = md ? relationLinks(md, new Set([anchorClass.node.id]), 1)[0] : undefined
          push({
            levelId: anchorClass.node.id,
            focusId: m.id,
            ...(rel ? linkFrameExtras(rel) : {}),
            note: shortNote(rel ? `${verbOf(rel)} · ${rel.target.name}` : (md?.node.gloss || m.gloss || m.name))
          })
        }
      }
    }

    // Scene 0 opens on the readable 你的模组 file map and opens into the target; later scenes start from the previous end frame.
    const rootDetail = detailOf(ctx, 'root')
    const modDomain = detailOf(ctx, 'd:mod')
    const calmTotalDuration = Math.max(3600, Math.min(4800, Math.round(scene.durationMs || 4500)))
    const effectiveDuration = calmTotalDuration
    const openLevel = modDomain || rootDetail
    const startFrame: AtlasFilmFrame = candidates[0] || (openLevel ? { levelId: openLevel.node.id, note: `在${openLevel.node.name}中定位目标文件` } : { levelId: anchorId })

    const calmTotal = effectiveDuration
    const useParallel = (Boolean(change) || writing || modFiles.length > 1 || changeStatus === 'verifying' || changeStatus === 'done') && s > 0 || (writing && s >= 0)
    let parallel: AtlasFilmScenePlan['parallel'] | undefined
    let mode: AtlasFilmScenePlan['mode'] = 'single'
    let timelineFrames: AtlasFilmFrame[]
    let sceneStartFrame: AtlasFilmFrame = startFrame
    if (useParallel) {
      mode = 'parallel'
      const lanePlan = buildParallelLanes(index, anchorDetail, modFileId, anchorId, (id) => detailOf(ctx, id), parallelCursor)
      parallelCursor += 1
      // Prepend startFrame context into lane starts so lanes never jump from blank: each lane's first beat starts from its own first frame.
      const convFrom = Math.round(calmTotal * 0.8)
      parallel = {
        lanes: lanePlan.lanes,
        summaryFrame: { ...lanePlan.summary, note: `${anchorDetail.node.name} · 三路查找完成，已锁定目标` },
        convergeFrom: convFrom
      }
      // For single-progress reporting: segments describe the convergence into summaryFrame.
      timelineFrames = [{ levelId: lanePlan.summary.levelId, ...(lanePlan.summary.focusId ? { focusId: lanePlan.summary.focusId } : {}), note: parallel.summaryFrame.note }]
    } else {
      // Keep at most 2 distinct levels in a single source clip (no 4-level camera spins); focus shifts within each level carry the motion.
      const levelsSeen: string[] = []
      for (const f of candidates) if (!levelsSeen.includes(f.levelId)) levelsSeen.push(f.levelId)
      if (levelsSeen.length > 2) {
        const keep = new Set([levelsSeen[0], levelsSeen.at(-1)!])
        timelineFrames = candidates.filter((f) => keep.has(f.levelId))
      } else {
        timelineFrames = candidates
      }
    }
    if (!useParallel) {
      sceneStartFrame = timelineFrames[0] || startFrame
    } else {
      // Parallel scenes open directly on the three lanes; startFrame is only used for convergence segments.
      sceneStartFrame = timelineFrames[0] || parallel!.summaryFrame
    }
    const { segments, beats } = useParallel
      ? buildCalmTimeline(ctx, timelineFrames, sceneStartFrame, calmTotal, 'trace', 1)
      : buildCalmTimeline(ctx, timelineFrames, sceneStartFrame, calmTotal, sceneMode, 3)
    const finalFrame = segments.at(-1)?.frame || startFrame

    // Update persistent change ledger with real change status events from the film.
    if (change && change.title && change.current && change.desired) {
      const cid = change.id || `journey_change_${scene.id}`
      openChanges.set(cid, {
        id: cid,
        title: String(change.title).slice(0, 160),
        current: String(change.current).slice(0, 600),
        desired: String(change.desired).slice(0, 600),
        status: changeStatus || openChanges.get(cid)?.status || 'editing',
        modFiles: [...modFiles].slice(0, 20),
        ...(target && target.kind !== 'concept' ? { target: target as unknown as Record<string, unknown> } : {})
      })
    } else if (writing && modFileIds.length > 0) {
      // Real file edit on the filesystem advances matching change cards to editing/observed.
      for (const entry of openChanges.values()) {
        if (entry.status === 'planned') entry.status = 'editing'
      }
    }

    const now = new Date().toISOString()
    const changeRows = [...openChanges.values()].slice(-3).map((entry) => ({
      id: entry.id,
      createdAt: now,
      updatedAt: now,
      title: entry.title,
      current: entry.current,
      desired: entry.desired,
      ...(entry.target ? { target: entry.target } : {}),
      modFiles: entry.modFiles,
      status: entry.status as never,
      observedFiles: entry.status === 'done' || entry.status === 'verifying'
        ? entry.modFiles.map((pathName) => ({ path: pathName, at: now }))
        : []
    }))
    const journey = { version: 1 as const, revision: 0, updatedAt: now, looks: [], changes: changeRows }
    const live = atlasLive(index, journey as never)
    for (const item of live.changes) {
      const entryModFile = item.modFiles.map((f) => atlasId('mf', f)).find((id) => Boolean(index.nodes[id]))
      item.nodeId = entryModFile || (index.nodes[anchorId] ? anchorId : undefined)
      item.trail = chainFor(ctx, item.nodeId || anchorId).map((id) => ({ id, name: index.nodes[id]?.name || id }))
      item.modNodeIds = item.modFiles.map((f) => atlasId('mf', f)).filter((id) => Boolean(index.nodes[id]))
    }

    // Also prefetch `details[focusId]` so the stage can read each focused card's real `relations` offline.
    for (const seg of segments) {
      detailOf(ctx, seg.frame.levelId)
      if (seg.frame.focusId) detailOf(ctx, seg.frame.focusId)
    }

    const caption = sceneMode === 'patch'
      ? (changeStatus === 'done' ? `核对已落地改动 · ${anchorDetail.node.name}` : writing ? `Agent 正在处理 ${anchorDetail.node.name}` : `围绕目标修改 · ${change?.title || anchorDetail.node.name}`)
      : sceneMode === 'trace'
        ? `追踪关联与调用机制 · ${anchorDetail.node.name}`
        : `Agent 正在查看 · ${anchorDetail.node.name}`

    const detailSet = new Set<string>([sceneStartFrame.levelId])
    for (const seg of segments) { detailSet.add(seg.frame.levelId); if (seg.frame.focusId) detailSet.add(seg.frame.focusId) }
    if (parallel) {
      detailSet.add(parallel.summaryFrame.levelId)
      for (const lane of parallel.lanes) for (const f of lane.frames) { detailSet.add(f.levelId); if (f.focusId) detailSet.add(f.focusId) }
    }
    const finalEndFrame: AtlasFilmFrame = parallel ? parallel.summaryFrame : finalFrame
    outScenes[scene.id] = {
      sceneId: scene.id,
      durationMs: effectiveDuration,
      mode,
      startFrame: sceneStartFrame,
      segments,
      beats,
      ...(parallel ? { parallel } : {}),
      detailIds: [...detailSet],
      live,
      caption
    }
    prevEndFrame = finalEndFrame
  }

  return { version: 1, revision: index.revision, scenes: outScenes, details: ctx.details }
}

function memberBeatsCount(frames: readonly AtlasFilmFrame[], levelId: string): number {
  return frames.filter((f) => f.levelId === levelId && f.focusId).length
}

function pickMember(detail: AtlasNodeDetail): AtlasNodeView | undefined {
  return bestMethodInClass(detail, new Set()) || detail.children[0]
}

function fileIdForDomain(domain: AtlasNodeDetail | undefined, targetNodeId: string): string | undefined {
  if (!domain) return undefined
  if (domain.children.some((c) => c.id === targetNodeId)) return targetNodeId
  return domain.children[0]?.id
}

export type { AtlasRelationKind }
