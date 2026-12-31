import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { findRect, placeChildren, type PlacedTile } from './layout.ts'
import { insideLine, type AtlasMarker, type AtlasNodeDetail, type AtlasNodeView, type Rect } from './types.ts'

interface Layer {
  detail: AtlasNodeDetail
  tiles: PlacedTile[]
}

export type AtlasView = 'cards' | 'list'

/** A camera move between two levels. */
interface Plan {
  kind: 'zoom' | 'fade' | 'back'
  outFrom?: Rect
  outTo?: Rect
  inFrom?: Rect
  inTo?: Rect
  direction?: 'in' | 'out' | 'across'
}

export type FilmMotionKind = 'open' | 'back' | 'fade' | 'focus' | 'step' | 'link' | 'hold'

export interface FilmMotionState {
  /** Transition progress 0..1 during arrival; null while holding on the arrived frame. */
  progress: number | null
  kind: FilmMotionKind
  /** Focus id on the current level that the bracket/cursor is flying from. */
  fromFocusId?: string
  /** Continuous 0..1 progress through the whole beat (arrival + hold). */
  beatProgress: number
  /** Palette: reading blue / writing amber / tracing emerald. */
  accent: 'read' | 'write' | 'trace'
  /** Relationship link target + label to visualize from the focused card. */
  link?: { targetId: string; label: string; name: string; nature: string; progress: number | null }
  /** Floating readout content shown beside the Agent cursor. */
  note?: string
  /** Step index on a leaf page. */
  stepIndex?: number
  /** Short chip label shown on the viewfinder corner (card nature). */
  tag?: string
  /** Disable camera pan/zoom (keep steady map; used inside small parallel lane maps). */
  steadyMap?: boolean
}

export interface AtlasStageProps {
  detail: AtlasNodeDetail
  view: AtlasView
  leaf?: ReactNode
  focusId?: string
  markers: ReadonlyMap<string, AtlasMarker>
  onOpen: (id: string) => void
  onInspect: (id?: string) => void
  onLoadMore?: () => void
  loadingMore?: boolean
  filmMotion?: FilmMotionState
  /** Explicit outgoing level for deterministic film transitions (guarantees cross-scene continuity from frame 0). */
  filmOutLevel?: { detail: AtlasNodeDetail }
}

const ZOOM_MS = 640
const FADE_MS = 280
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const STAGGER_TILES = 18

type CameraParts = { tx: number; ty: number; scale: number }

function cameraParts(from: Rect, to: Rect): CameraParts {
  const scale = Math.max(to.w / Math.max(1, from.w), to.h / Math.max(1, from.h))
  const tx = to.x + to.w / 2 - scale * (from.x + from.w / 2)
  const ty = to.y + to.h / 2 - scale * (from.y + from.h / 2)
  return { tx, ty, scale }
}

function transformOf(parts: CameraParts): string {
  return `translate(${parts.tx.toFixed(2)}px, ${parts.ty.toFixed(2)}px) scale(${parts.scale.toFixed(4)})`
}

function camera(from: Rect, to: Rect): string { return transformOf(cameraParts(from, to)) }
function easeOutCubic(value: number): number { const p = clampProgress(value); return 1 - Math.pow(1 - p, 3) }
function easeInOutCubic(value: number): number { const p = clampProgress(value); return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2 }
function clampProgress(value: number): number { return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)) }
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t }
function lerpRect(a: Rect, b: Rect, t: number): Rect { return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), w: lerp(a.w, b.w, t), h: lerp(a.h, b.h, t) } }
function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

interface FilmLayerStyles {
  ghost?: CSSProperties
  live: CSSProperties
  tileOpacities: number[] | null
}

/** Pure, render-time styles for film layers so the very first DOM commit has the exact pose (no double-layer flash). */
function mixParts(a: CameraParts, b: CameraParts, t: number): CameraParts {
  return { tx: lerp(a.tx, b.tx, t), ty: lerp(a.ty, b.ty, t), scale: lerp(a.scale, b.scale, t) }
}

function computeFilmLayerStyles(
  plan: Plan | null,
  rawProgress: number | null,
  pose: CameraParts,
  fromPose: CameraParts
): FilmLayerStyles {
  const isHold = rawProgress === null
  const p = isHold ? 1 : clampProgress(rawProgress as number)
  if (!plan) {
    const glide = isHold ? 1 : easeInOutCubic(p)
    const parts = isHold ? pose : mixParts(fromPose || { tx: 0, ty: 0, scale: 1 }, pose, glide)
    return { live: { transform: transformOf(parts), transformOrigin: '0 0' }, tileOpacities: null }
  }
  const direction = plan.direction || (plan.kind === 'back' ? 'out' : 'across')
  const isBackMove = direction === 'out'
  const startScaleIn = isBackMove ? 0.93 : 1.1
  const startScaleOut = isBackMove ? 1.08 : 0.95
  const ghostParts: CameraParts = {
    tx: lerp(0, 0, p),
    ty: lerp(0, isBackMove ? -18 : 18, easeOutCubic(p)),
    scale: lerp(1, isBackMove ? 1.12 : startScaleOut, easeInOutCubic(p))
  }
  const qIn = clampProgress((p - 0.12) / 0.88)
  const inEase = easeOutCubic(qIn)
  const liveParts: CameraParts = isHold || qIn >= 0.999
    ? pose
    : {
        tx: lerp(0, pose.tx, inEase),
        ty: lerp(isBackMove ? 22 : -20, pose.ty, inEase),
        scale: lerp(startScaleIn, pose.scale, inEase)
      }
  const tileOpacities: number[] | null = null
  return {
    ghost: {
      transform: transformOf(ghostParts),
      opacity: isHold ? 0 : Math.max(0, 1 - Math.pow(p, 0.75) * 1.5),
      transformOrigin: '50% 50%'
    },
    live: {
      transform: transformOf(liveParts),
      opacity: isHold ? 1 : clampProgress(Math.pow(qIn, 0.7) * 1.35),
      transformOrigin: '0 0'
    },
    tileOpacities
  }
}

function clearFilmLive(liveEl: HTMLElement | null): void {
  if (!liveEl) return
  liveEl.style.transform = ''
  liveEl.style.opacity = ''
  const tiles = liveEl.querySelectorAll<HTMLElement>('.atlas-tile')
  for (let index = 0; index < tiles.length; index += 1) tiles[index].style.opacity = ''
}

function cardTowards(tiles: readonly PlacedTile[], trail: readonly { id: string }[], nodeId: string): Rect | undefined {
  const at = trail.findIndex((step) => step.id === nodeId)
  if (at < 0) return undefined
  for (let i = at + 1; i < trail.length; i += 1) {
    const rect = findRect(tiles, trail[i].id)
    if (rect) return rect
  }
  return undefined
}

/** Gentle camera pose that pulls a focused card slightly toward centre without blurring text. */
function focusPose(rect: Rect | undefined, stageW: number, stageH: number, drift: number): CameraParts {
  if (!rect || stageW <= 0 || stageH <= 0) return { tx: 0, ty: 0, scale: 1 }
  const areaRatio = (stageW * stageH) / Math.max(1, rect.w * rect.h)
  const maxScale = areaRatio > 9 ? 1.1 : areaRatio > 4 ? 1.065 : 1.04
  const scale = maxScale + drift * 0.012
  const cx = rect.x + rect.w / 2
  const cy = rect.y + rect.h / 2
  const pullX = (stageW / 2 - cx) * 0.3
  const pullY = (stageH / 2 - cy) * 0.3
  const rawTx = pullX + (stageW / 2 - cx) * (scale - 1)
  const rawTy = pullY + (stageH / 2 - cy) * (scale - 1)
  const minTx = stageW - scale * stageW
  const minTy = stageH - scale * stageH
  const tx = Math.max(minTx, Math.min(0, rawTx * 0.6 + pullX * 0.6))
  const ty = Math.max(minTy, Math.min(0, rawTy * 0.6 + pullY * 0.6))
  return { tx, ty, scale }
}

interface LevelProps {
  layer: Layer
  view: AtlasView
  markers: ReadonlyMap<string, AtlasMarker>
  focusId?: string
  accentColor?: string
  tileOpacities?: number[] | null
  interactive: boolean
  onOpen: (id: string) => void
  onInspect: (id?: string) => void
  onHover: (id: string | undefined, x?: number, y?: number) => void
}

function Level({ layer, view, markers, focusId, accentColor, tileOpacities, interactive, onOpen, onInspect, onHover }: LevelProps) {
  const byId = useMemo(() => new Map(layer.detail.children.map((node) => [node.id, node])), [layer.detail])
  const leave = (): void => { onHover(undefined); onInspect(undefined) }

  if (view === 'list') {
    return (
      <ul className="atlas-list">
        {layer.detail.children.map((node) => {
          const marker = markers.get(node.id)
          return (
            <li key={node.id} className={marker ? `tone-${marker.tone}` : ''}>
              <button type="button" className={`atlas-row${marker?.strong ? ' is-strong' : ''}`} onClick={() => onOpen(node.id)}>
                <span className="atlas-row-name">{node.name}</span>
                <span className="atlas-row-gloss">{node.gloss}</span>
                {marker && <span className="atlas-flag"><i aria-hidden="true" />{marker.label}</span>}
              </button>
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <>
      {layer.tiles.map((tile, tileIndex) => {
        const node = byId.get(tile.id)
        if (!node) return null
        const marker = markers.get(tile.id)
        const isTileFocused = focusId === tile.id
        const { rect, size } = tile
        const tileTint = isTileFocused && accentColor
          ? {
              boxShadow: `inset 0 0 0 2px ${accentColor}, 0 0 0 5px color-mix(in srgb, ${accentColor} 18%, transparent), 0 16px 40px rgba(0,0,0,.45)`,
              background: `linear-gradient(155deg, color-mix(in srgb, ${accentColor} 15%, #141d29), #111923 72%)`,
              position: 'relative' as const,
              zIndex: 3
            }
          : undefined
        return (
          <div
            key={tile.id}
            className={`atlas-tile size-${size}${marker ? ` tone-${marker.tone}` : ''}${marker?.strong ? ' is-strong' : ''}${isTileFocused ? ' is-focused' : ''}`}
            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, ...(tileOpacities && tileIndex < tileOpacities.length ? { opacity: tileOpacities[tileIndex] } : {}) }}
            onPointerLeave={leave}
          >
            <button
              type="button"
              className="atlas-tile-open"
              style={tileTint}
              onClick={() => onOpen(node.id)}
              onPointerEnter={(event) => { onHover(node.id, event.clientX, event.clientY); onInspect(node.id) }}
              onPointerMove={(event) => onHover(node.id, event.clientX, event.clientY)}
              aria-label={`${node.name}，${node.gloss}，${insideLine(node)}${marker ? `，${marker.label}` : ''}`}
            >
              {size !== 'tiny' && (
                <span className="atlas-tile-head">
                  <span className="atlas-tile-name">{node.name}</span>
                  {marker && <span className="atlas-flag"><i aria-hidden="true" />{marker.label}</span>}
                </span>
              )}
              {size === 'large' && <span className="atlas-tile-gloss">{node.gloss}</span>}
            </button>
            {tile.nested.map((block) => {
              const preview = node.preview.find((entry) => entry.id === block.id)
              const blockMarker = markers.get(block.id)
              const isBlockFocused = focusId === block.id
              const style: Record<string, string | number> = { left: block.rect.x, top: block.rect.y, width: block.rect.w, height: block.rect.h }
              const tone = blockMarker ? ` tone-${blockMarker.tone}${blockMarker.strong ? ' is-strong' : ''}` : ''
              if (isBlockFocused && accentColor) {
                Object.assign(style, {
                  boxShadow: `inset 0 0 0 2px ${accentColor}, 0 0 0 4px color-mix(in srgb, ${accentColor} 24%, transparent), 0 8px 22px rgba(0,0,0,.38)`,
                  background: `color-mix(in srgb, ${accentColor} 26%, #141d29)`,
                  zIndex: 4,
                  opacity: 1
                })
              }
              if (!block.interactive) return <span
                key={block.id}
                className={`atlas-block is-quiet${block.labelled || isBlockFocused ? '' : ' is-blank'}${tone}${isBlockFocused ? ' is-film-focus' : ''}`}
                style={style}
                onPointerEnter={(event) => onHover(block.id, event.clientX, event.clientY)}
                onPointerMove={(event) => onHover(block.id, event.clientX, event.clientY)}
                title={block.name}
              >
                {(block.labelled || isBlockFocused) ? <span>{block.label}</span> : null}
              </span>
              return (
                <button
                  key={block.id}
                  type="button"
                  className={`atlas-block${tone}${isBlockFocused ? ' is-film-focus' : ''}`}
                  style={style}
                  onClick={() => onOpen(block.id)}
                  onPointerEnter={(event) => { onHover(block.id, event.clientX, event.clientY); onInspect(block.id) }}
                  onPointerMove={(event) => onHover(block.id, event.clientX, event.clientY)}
                  aria-label={`${block.name}，${preview?.gloss || ''}`}
                >
                  {(block.labelled || isBlockFocused) && <span>{block.label}</span>}
                </button>
              )
            })}
          </div>
        )
      })}
      {interactive && <span className="atlas-sr-only" aria-live="polite">{layer.detail.node.name}：{layer.detail.children.length} 张卡片</span>}
    </>
  )
}

const ACCENT_HEX: Record<'read' | 'write' | 'trace', string> = { read: '#38bdf8', write: '#fb923c', trace: '#34d399' }

/** Precision viewfinder frame: 4 L-shaped corner brackets + hairline border + tag chip. */
function FilmFocusBracket({ rect, accent, opacity, tag }: { rect: Rect; accent: string; opacity: number; tag?: string }) {
  const corner = Math.max(12, Math.min(26, Math.min(rect.w, rect.h) * 0.22))
  const thick = 2.5
  const bracketBase: React.CSSProperties = { position: 'absolute', width: corner, height: corner, borderColor: accent, borderStyle: 'solid', borderWidth: 0, filter: 'drop-shadow(0 2px 6px rgba(0,0,0,.45))' }
  return (
    <div
      className="film-atlas-bracket"
      style={{
        position: 'absolute',
        left: rect.x - 4,
        top: rect.y - 4,
        width: Math.max(8, rect.w + 8),
        height: Math.max(8, rect.h + 8),
        pointerEvents: 'none',
        zIndex: 11,
        opacity,
        border: `1px solid color-mix(in srgb, ${accent} 42%, transparent)`,
        borderRadius: 4,
        boxSizing: 'border-box'
      }}
    >
      <span style={{ ...bracketBase, left: -2, top: -2, borderTopWidth: thick, borderLeftWidth: thick, borderTopLeftRadius: 4 }} />
      <span style={{ ...bracketBase, right: -2, top: -2, borderTopWidth: thick, borderRightWidth: thick, borderTopRightRadius: 4 }} />
      <span style={{ ...bracketBase, left: -2, bottom: -2, borderBottomWidth: thick, borderLeftWidth: thick, borderBottomLeftRadius: 4 }} />
      <span style={{ ...bracketBase, right: -2, bottom: -2, borderBottomWidth: thick, borderRightWidth: thick, borderBottomRightRadius: 4 }} />
      {tag && (
        <span
          style={{
            position: 'absolute',
            left: 8,
            top: -24,
            padding: '2px 8px',
            borderRadius: 5,
            background: accent,
            color: '#06101b',
            font: '700 10.5px/1.45 "Segoe UI", "Microsoft YaHei", sans-serif',
            letterSpacing: '.02em',
            whiteSpace: 'nowrap',
            boxShadow: '0 4px 12px rgba(0,0,0,.35)'
          }}
        >
          {tag}
        </span>
      )}
    </div>
  )
}

function FilmLinkOverlay({ link, fromRect, tiles, stageW, stageH, accent, progress, beatProgress }: {
  link: NonNullable<FilmMotionState['link']>
  fromRect: Rect | undefined
  tiles: readonly PlacedTile[]
  stageW: number
  stageH: number
  accent: string
  progress: number | null
  beatProgress: number
}) {
  const toRect = findRect(tiles, link.targetId)
  const drawP = progress === null ? 1 : easeOutCubic(clampProgress((progress - 0.25) / 0.75))
  const chipP = progress === null ? 1 : easeOutCubic(clampProgress((progress - 0.16) / 0.84))
  if (drawP <= 0.01 || stageW <= 0) return null

  if (toRect) {
    const x1 = fromRect ? fromRect.x + fromRect.w / 2 : stageW / 2
    const y1 = fromRect ? fromRect.y + fromRect.h / 2 : stageH / 2
    const x2 = toRect.x + toRect.w / 2
    const y2 = toRect.y + toRect.h / 2
    const cx = (x1 + x2) / 2
    const cy = Math.min(y1, y2) - 34
    const d = `M ${x1} ${y1} Q ${cx} ${cy} ${lerp(x1, x2, drawP).toFixed(1)} ${lerp(y1, y2, drawP).toFixed(1)}`
    const midX = (x1 + 2 * cx + x2) / 4
    const midY = (y1 + 2 * cy + y2) / 4
    return (
      <svg className="film-atlas-links" width={stageW} height={stageH} viewBox={`0 0 ${stageW} ${stageH}`} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 10, overflow: 'visible' }}>
        <path d={d} fill="none" stroke={accent} strokeWidth={2} strokeDasharray="5 4" opacity={0.85 * drawP} />
        <circle cx={lerp(x1, x2, drawP)} cy={lerp(y1, y2, drawP)} r={4} fill={accent} />
        {drawP > 0.45 && (
          <g transform={`translate(${midX.toFixed(1)}, ${(midY - 12).toFixed(1)})`} opacity={drawP}>
            <rect x={-44} y={-11} width={88} height={22} rx={11} fill="#0b1420" stroke={accent} strokeWidth={1.2} />
            <text x={0} y={4} textAnchor="middle" fill="#e2e8f0" fontSize={11} fontWeight={600}>{link.label}</text>
          </g>
        )}
      </svg>
    )
  }

  // Cross-tree relationship: curved connector from the focused card to a floating related-card chip on the upper-right.
  const chipW = 232
  const chipH = 76
  const fromX = fromRect ? fromRect.x + fromRect.w * 0.85 : stageW * 0.42
  const fromY = fromRect ? fromRect.y + fromRect.h * 0.45 : stageH * 0.5
  const chipX = Math.max(24, stageW - chipW - 22)
  const baseChipY = fromY - chipH - 44
  const chipY = Math.max(14, Math.min(stageH - chipH - 14, baseChipY < 8 ? fromY + 26 : baseChipY))
  const endX = lerp(fromX, chipX, drawP)
  const endY = lerp(fromY, chipY + chipH / 2, drawP)
  const c1x = lerp(fromX, chipX, 0.42)
  const c2x = lerp(fromX, chipX, 0.7)
  const path = `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} C ${c1x.toFixed(1)} ${fromY.toFixed(1)}, ${c2x.toFixed(1)} ${endY.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`
  void beatProgress

  return (
    <div className="film-atlas-crosslink" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 10 }}>
      <svg width={stageW} height={stageH} viewBox={`0 0 ${stageW} ${stageH}`} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible' }}>
        <path d={path} fill="none" stroke={accent} strokeWidth={2} opacity={0.72 * drawP} />
        <circle cx={fromX} cy={fromY} r={4} fill={accent} opacity={drawP} />
        <circle cx={endX} cy={endY} r={4} fill={accent} opacity={drawP} />
      </svg>
      <div
        style={{
          position: 'absolute',
          left: chipX,
          top: chipY,
          width: chipW,
          height: chipH,
          padding: '9px 12px',
          borderRadius: 11,
          background: 'linear-gradient(155deg, rgba(20,31,46,.97), rgba(11,18,28,.98))',
          border: `1.5px solid ${accent}`,
          boxShadow: `0 12px 32px rgba(0,0,0,.45), 0 0 0 4px color-mix(in srgb, ${accent} 12%, transparent)`,
          opacity: chipP,
          transform: `translateY(${((1 - chipP) * 14).toFixed(1)}px) scale(${(0.95 + 0.05 * chipP).toFixed(4)})`,
          boxSizing: 'border-box',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: 3,
          color: '#e2e8f0',
          overflow: 'hidden'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: accent, fontWeight: 700 }}>
          <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: 6, background: accent }} />
          {link.nature || '原版'} · 关联目标
        </div>
        <div style={{ fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{link.name}</div>
        <div style={{ fontSize: 10.5, color: '#94a3b8' }}>{link.label}</div>
      </div>
    </div>
  )
}

function projectRect(rect: Rect | undefined, transform: string | undefined): Rect | undefined {
  if (!rect) return undefined
  if (!transform || transform === 'none') return rect
  const m = new DOMMatrix(transform)
  const corners = [[rect.x, rect.y], [rect.x + rect.w, rect.y], [rect.x, rect.y + rect.h], [rect.x + rect.w, rect.y + rect.h]]
  const pts = corners.map(([x, y]) => m.transformPoint(new DOMPoint(x, y)))
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const minX = Math.min(...xs), maxX = Math.max(...xs)
  const minY = Math.min(...ys), maxY = Math.max(...ys)
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/** Measure an element's rectangle in untransformed `.atlas-layer.is-live` coordinates (for leaf step pages). */
function measureInLiveSpace(liveEl: HTMLElement | null, selector: string): Rect | undefined {
  if (!liveEl) return undefined
  const target = liveEl.querySelector<HTMLElement>(selector)
  if (!target) return undefined
  const r = target.getBoundingClientRect()
  if (r.width <= 0 || r.height <= 0) return undefined
  const host = liveEl.getBoundingClientRect()
  const scaleX = liveEl.offsetWidth > 0 ? host.width / liveEl.offsetWidth : 1
  const scaleY = liveEl.offsetHeight > 0 ? host.height / liveEl.offsetHeight : 1
  const sx = scaleX > 0.01 ? scaleX : 1
  const sy = scaleY > 0.01 ? scaleY : 1
  return { x: (r.left - host.left) / sx, y: (r.top - host.top) / sy, w: r.width / sx, h: r.height / sy }
}

export function AtlasStage({ detail, view, leaf, focusId, markers, onOpen, onInspect, onLoadMore, loadingMore, filmMotion, filmOutLevel }: AtlasStageProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const liveRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [leafRect, setLeafRect] = useState<Rect | undefined>(undefined)
  const [ghost, setGhost] = useState<Layer | null>(null)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null)
  const last = useRef<Layer | null>(null)
  const clicked = useRef<{ id: string; rect: Rect } | null>(null)
  const running = useRef<Animation[]>([])
  const token = useRef(0)
  const filmMotionRef = useRef(filmMotion)
  filmMotionRef.current = filmMotion

  useEffect(() => {
    const host = hostRef.current
    if (!host || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (box) setSize({ w: Math.floor(box.width), h: Math.floor(box.height) })
    })
    observer.observe(host)
    return () => observer.disconnect()
  }, [])

  const isLeaf = Boolean(leaf)
  const tiles = useMemo(() => (view === 'cards' && !isLeaf ? placeChildren(detail.children, size.w, size.h) : []), [detail, size.w, size.h, view, isLeaf])
  const outIsLeaf = Boolean(filmOutLevel && filmOutLevel.detail.children.length === 0)
  const outTiles = useMemo(
    () => (filmOutLevel && view === 'cards' && !outIsLeaf ? placeChildren(filmOutLevel.detail.children, size.w, size.h) : []),
    [filmOutLevel, size.w, size.h, view, outIsLeaf]
  )
  const nodes = useMemo(() => new Map(detail.children.map((node) => [node.id, node])), [detail])
  const accentColor = filmMotion ? ACCENT_HEX[filmMotion.accent] : undefined

  const tileFocusRect: Rect | undefined = useMemo(() => {
    if (leaf || !focusId) return undefined
    return findRect(tiles, focusId)
  }, [leaf, tiles, focusId])
  const fromFocusRect: Rect | undefined = useMemo(() => {
    if (!filmMotion || !filmMotion.fromFocusId || leaf) return undefined
    return findRect(tiles, filmMotion.fromFocusId)
  }, [filmMotion, leaf, tiles])

  // Measure leaf focus target (active mechanism/trace step, or leaf header) in untransformed live coordinates.
  const stepIndex = filmMotion?.stepIndex
  const hasFilmLeaf = Boolean(leaf && filmMotion)
  useLayoutEffect(() => {
    if (!hasFilmLeaf) { setLeafRect(undefined); return }
    const measured = stepIndex !== undefined
      ? (measureInLiveSpace(liveRef.current, `.atlas-steps li[data-film-step="${stepIndex}"]`) || measureInLiveSpace(liveRef.current, '.atlas-leaf-head'))
      : measureInLiveSpace(liveRef.current, '.atlas-leaf-head')
    setLeafRect(measured)
  }, [hasFilmLeaf, stepIndex, detail.node.id, size.w, size.h])

  useLayoutEffect(() => {
    const previous = last.current
    last.current = { detail, tiles }
    if (!previous || previous.detail.node.id === detail.node.id || size.w === 0) return
    const oldId = previous.detail.node.id
    const stage: Rect = { x: 0, y: 0, w: size.w, h: size.h }
    const picked = clicked.current
    clicked.current = null
    let next: Plan | null = null
    if (view === 'list' || leaf) {
      next = { kind: 'fade', outFrom: stage, outTo: stage, inFrom: stage, inTo: stage }
    } else if (detail.trail.some((step) => step.id === oldId)) {
      const target = picked && picked.id === detail.node.id ? picked.rect : cardTowards(previous.tiles, detail.trail, oldId)
      next = target ? { kind: 'zoom', outFrom: target, outTo: stage, inFrom: stage, inTo: target } : { kind: 'fade', outFrom: stage, outTo: stage, inFrom: stage, inTo: stage }
    } else if (previous.detail.trail.some((step) => step.id === detail.node.id)) {
      const target = cardTowards(tiles, previous.detail.trail, detail.node.id)
      next = target ? { kind: 'zoom', outFrom: stage, outTo: target, inFrom: target, inTo: stage } : { kind: 'fade', outFrom: stage, outTo: stage, inFrom: stage, inTo: stage }
    } else {
      next = { kind: 'fade', outFrom: stage, outTo: stage, inFrom: stage, inTo: stage }
    }
    if (filmMotionRef.current === undefined && prefersReducedMotion()) {
      setGhost(null)
      setPlan(null)
      return
    }
    setGhost(previous)
    setPlan(next)
  }, [detail, tiles, size.w, size.h, view, leaf])

  // Compute film transition plan directly from explicit from/to levels so cross-scene transitions are pure props.
  // Film transitions never read plan.outFrom; they only use direction + steady-state poses.
  const filmDirection: 'in' | 'out' | 'across' = useMemo(() => {
    if (!filmOutLevel || !detail) return 'across'
    const outIds = filmOutLevel.detail.trail.map((s) => s.id)
    if (outIds.includes(detail.node.id)) return 'out'
    const inIds = detail.trail.map((s) => s.id)
    if (inIds.includes(filmOutLevel.detail.node.id)) return 'in'
    return 'across'
  }, [filmOutLevel, detail])

  const activeFilmPlan: Plan | null = filmMotion && filmOutLevel && filmOutLevel.detail.node.id !== detail.node.id
    ? { kind: 'fade', direction: filmDirection }
    : null
  const filmPose = useMemo(() => (tileFocusRect || leafRect), [tileFocusRect, leafRect])
  const fromFocusRectStable = useMemo(() => (!activeFilmPlan && fromFocusRect) ? fromFocusRect : undefined, [activeFilmPlan, fromFocusRect])
  const filmLayerStyles: FilmLayerStyles | undefined = filmMotion
    ? computeFilmLayerStyles(
        activeFilmPlan,
        filmMotion.progress,
        filmMotion.steadyMap ? { tx: 0, ty: 0, scale: 1 } : focusPose(filmPose, size.w, size.h, filmMotion.beatProgress),
        filmMotion.steadyMap ? { tx: 0, ty: 0, scale: 1 } : (fromFocusRectStable ? focusPose(fromFocusRectStable, size.w, size.h, 1) : focusPose(filmPose, size.w, size.h, filmMotion.beatProgress))
      )
    : undefined
  const liveTransformString = typeof filmLayerStyles?.live.transform === 'string' ? filmLayerStyles.live.transform : undefined

  useEffect(() => {
    if (!plan || !ghost) return
    const ghostEl = ghostRef.current
    const liveEl = liveRef.current
    if (!ghostEl || !liveEl) { setGhost(null); setPlan(null); return }
    for (const animation of running.current) animation.cancel()
    const current = ++token.current
    const finish = (): void => {
      if (token.current !== current) return
      setGhost(null)
      setPlan(null)
    }
    if (filmMotionRef.current !== undefined) {
      running.current = []
      // In film mode layers are driven by inline styles computed during render; retire ghost once arrival finishes.
      if (filmMotionRef.current.progress === null) {
        setGhost(null)
        setPlan(null)
      }
      return
    }
    const started: Animation[] = []
    if (plan.kind === 'zoom') {
      const out = camera(plan.outFrom, plan.outTo)
      const into = camera(plan.inFrom, plan.inTo)
      started.push(ghostEl.animate([
        { transform: 'none', opacity: 1 },
        { transform: out, opacity: 1, offset: 0.55 },
        { transform: out, opacity: 0 }
      ], { duration: ZOOM_MS, easing: EASE, fill: 'forwards' }))
      started.push(liveEl.animate([
        { transform: into, opacity: 0 },
        { transform: into, opacity: 0, offset: 0.16 },
        { transform: 'none', opacity: 1 }
      ], { duration: ZOOM_MS, easing: EASE }))
      const cards = liveEl.querySelectorAll('.atlas-tile')
      for (let i = 0; i < Math.min(cards.length, STAGGER_TILES); i += 1) {
        started.push(cards[i].animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 170 + i * 16, easing: 'ease-out', fill: 'backwards' }))
      }
    } else {
      started.push(ghostEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-out', fill: 'forwards' }))
      started.push(liveEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-out' }))
    }
    running.current = started
    void started[0].finished.then(finish, finish)
  }, [plan, ghost, size.w, size.h])

  useEffect(() => {
    // Non-film mode: make sure inline transforms from a previous film run are cleared.
    if (filmMotion !== undefined || !liveRef.current) return
    clearFilmLive(liveRef.current)
    if (ghostRef.current) { ghostRef.current.style.transform = ''; ghostRef.current.style.opacity = '' }
  }, [filmMotion])

  useEffect(() => () => { for (const animation of running.current) animation.cancel() }, [])

  const hoverNode = hover ? nodes.get(hover.id) : undefined
  const hoverPreview = hover && !hoverNode ? detail.node.preview.find((entry) => entry.id === hover.id) : undefined
  const hoverBlock = hover && !hoverNode && !hoverPreview ? tiles.flatMap((tile) => tile.nested).find((block) => block.id === hover.id) : undefined
  const remaining = detail.childTotal - detail.children.length
  const readoutLeft = hover ? Math.max(8, Math.min(hover.x + 16, size.w - 292)) : 0
  const readoutTop = hover ? Math.max(8, Math.min(hover.y + 18, size.h - 132)) : 0

  const screenCurrent = useMemo(() => projectRect(leaf ? leafRect : tileFocusRect, liveTransformString), [leaf, leafRect, tileFocusRect, liveTransformString])
  const sameLevelGlide = Boolean(filmMotion && filmMotion.progress !== null && !plan && (filmMotion.kind === 'focus' || filmMotion.kind === 'step') && fromFocusRect)
  const screenFrom = useMemo(() => (sameLevelGlide ? projectRect(fromFocusRect, liveTransformString) : undefined), [sameLevelGlide, fromFocusRect, liveTransformString])
  const screenTiles = useMemo(() => tiles.map((tile) => ({ ...tile, rect: projectRect(tile.rect, liveTransformString) || tile.rect })), [tiles, liveTransformString])

  // Bracket + cursor geometry in stage screen coordinates.
  const overlay = useMemo(() => {
    if (!filmMotion || size.w <= 0) return undefined
    const p = filmMotion.progress
    const beat = filmMotion.beatProgress
    let bracket: Rect | undefined
    let bracketOpacity = 1
    if (screenCurrent) {
      if (p !== null && screenFrom && screenFrom.w > 8 && screenFrom.h > 8) {
        bracket = lerpRect(screenFrom, screenCurrent, easeInOutCubic(clampProgress((p - 0.04) / 0.86)))
        bracketOpacity = 1
      } else if (p !== null) {
        const q = easeOutCubic(clampProgress((p - 0.3) / 0.7))
        bracketOpacity = q
        bracket = {
          x: screenCurrent.x + screenCurrent.w * (1 - q) * 0.18,
          y: screenCurrent.y + screenCurrent.h * (1 - q) * 0.18,
          w: screenCurrent.w * (0.64 + 0.36 * q),
          h: screenCurrent.h * (0.64 + 0.36 * q)
        }
      } else {
        const breathe = 1 + Math.sin(beat * Math.PI * 2) * 0.004
        const dw = (screenCurrent.w * (breathe - 1)) / 2
        const dh = (screenCurrent.h * (breathe - 1)) / 2
        bracket = { x: screenCurrent.x - dw, y: screenCurrent.y - dh, w: screenCurrent.w + dw * 2, h: screenCurrent.h + dh * 2 }
      }
    }

    const anchorPt = (r: Rect | undefined) => r
      ? { x: r.x + Math.min(r.w * 0.56, 150), y: r.y + Math.min(r.h * 0.5, 34) }
      : { x: size.w * 0.44, y: size.h * 0.4 }
    let toPt = anchorPt(screenCurrent)
    let fromPt = screenFrom ? anchorPt(screenFrom) : { x: toPt.x - 100, y: toPt.y + 52 }

    let t = p === null ? 1 : easeInOutCubic(clampProgress((p - 0.06) / 0.86))
    let cursorOpacity = 1
    if (p !== null && !screenFrom) {
      fromPt = { x: Math.max(40, toPt.x - 150), y: Math.max(40, toPt.y - 62) }
      cursorOpacity = clampProgress((p - 0.24) / 0.55)
    }
    if (p === null) {
      const glide = (Math.sin((beat - 0.5) * Math.PI * 2) + 1) * 0.5
      const span = Math.min(60, Math.max(12, (screenCurrent?.w || 200) * 0.2))
      toPt = { x: toPt.x + (glide - 0.5) * span, y: toPt.y + Math.sin(beat * Math.PI * 4) * 2 }
      fromPt = toPt
      t = 1
    }
    return {
      bracket,
      bracketOpacity,
      cursor: { x: lerp(fromPt.x, toPt.x, t), y: lerp(fromPt.y, toPt.y, t), opacity: cursorOpacity }
    }
  }, [filmMotion, size.w, size.h, screenCurrent, screenFrom])

  return (
    <div
      className={`atlas-stage${ghost && filmMotion === undefined ? ' is-moving' : ''}${leaf ? ' is-leaf' : ''} view-${view}${filmMotion ? ' is-film' : ''}`}
      ref={hostRef}
      onPointerLeave={() => setHover(null)}
      data-node={detail.node.id}
      data-depth={Math.max(0, detail.trail.length - 1)}
    >
      {filmOutLevel && filmLayerStyles?.ghost && filmMotion && filmMotion.progress !== null ? (
        <div className="atlas-layer is-ghost" ref={ghostRef} style={filmLayerStyles.ghost} aria-hidden="true">
          <Level
            layer={{ detail: filmOutLevel.detail, tiles: outTiles }}
            view={view}
            markers={markers}
            {...(filmMotion.fromFocusId ? { focusId: filmMotion.fromFocusId } : {})}
            {...(accentColor ? { accentColor } : {})}
            interactive={false}
            onOpen={() => {}}
            onInspect={() => {}}
            onHover={() => {}}
          />
        </div>
      ) : !filmOutLevel && ghost && filmMotion && filmMotion.progress !== null ? (
        <div className="atlas-layer is-ghost" ref={ghostRef} style={filmLayerStyles?.ghost} aria-hidden="true">
          <Level layer={ghost} view={view} markers={markers} interactive={false} onOpen={() => {}} onInspect={() => {}} onHover={() => {}} />
        </div>
      ) : !filmMotion && ghost ? (
        <div className="atlas-layer is-ghost" ref={ghostRef} aria-hidden="true">
          <Level layer={ghost} view={view} markers={markers} interactive={false} onOpen={() => {}} onInspect={() => {}} onHover={() => {}} />
        </div>
      ) : null}
      <div className="atlas-layer is-live" ref={liveRef} style={filmLayerStyles?.live}>
        {leaf || (
          <Level
            layer={{ detail, tiles }}
            view={view}
            markers={markers}
            {...(focusId ? { focusId } : {})}
            {...(accentColor ? { accentColor } : {})}
            {...(filmLayerStyles ? { tileOpacities: filmLayerStyles.tileOpacities } : {})}
            interactive
            onOpen={openHandler}
            onInspect={onInspect}
            onHover={(id, x, y) => {
              const box = liveRef.current?.getBoundingClientRect()
              setHover(id && x !== undefined && y !== undefined && box ? { id, x: x - box.left, y: y - box.top } : null)
            }}
          />
        )}
      </div>

      {filmMotion?.link && size.w > 0 && (
        <FilmLinkOverlay
          link={filmMotion.link}
          fromRect={screenCurrent}
          tiles={screenTiles}
          stageW={size.w}
          stageH={size.h}
          accent={accentColor || '#38bdf8'}
          progress={filmMotion.link.progress}
          beatProgress={filmMotion.beatProgress}
        />
      )}

      {overlay?.bracket && overlay.bracketOpacity > 0.02 && (
        <FilmFocusBracket rect={overlay.bracket} accent={accentColor || '#38bdf8'} opacity={overlay.bracketOpacity} tag={filmMotion?.tag} />
      )}

      {overlay && (
        <div
          className="film-atlas-cursor"
          style={{ left: 0, top: 0, transform: `translate(${overlay.cursor.x.toFixed(1)}px, ${overlay.cursor.y.toFixed(1)}px)`, opacity: overlay.cursor.opacity, zIndex: 13, position: 'absolute', pointerEvents: 'none' }}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" style={{ display: 'block', marginLeft: -10, marginTop: -10, filter: 'drop-shadow(0 3px 8px rgba(0,0,0,.6))' }}>
            <circle cx="12" cy="12" r="8" fill="none" stroke={accentColor || '#38bdf8'} strokeWidth="1.8" opacity="0.85" />
            <circle cx="12" cy="12" r="3.2" fill={accentColor || '#38bdf8'} />
          </svg>
        </div>
      )}

      {filmMotion?.note && (
        <div className="film-atlas-action-bar" style={{ borderLeftColor: accentColor || '#38bdf8' }}>
          <span className="film-atlas-action-dot" style={{ background: accentColor || '#38bdf8', opacity: filmMotion.progress === null ? 1 : 0.6 }} />
          <span className="film-atlas-action-text">{filmMotion.note}</span>
        </div>
      )}

      {hover && !filmMotion && (hoverNode || hoverPreview || hoverBlock) && (
        <div className="atlas-readout" role="tooltip" style={{ left: readoutLeft, top: readoutTop }}>
          <div className="atlas-readout-head">
            <span>{hoverNode ? hoverNode.nature : hoverPreview?.nature || '内部'}</span>
            <strong>{hoverNode ? hoverNode.name : hoverPreview?.name || hoverBlock?.name}</strong>
          </div>
          {hoverNode?.path && hoverNode.kind === 'class' && <code>{hoverNode.path}</code>}
          <p>{hoverNode ? hoverNode.gloss : hoverPreview?.gloss || '点它可以进去看这一部分。'}</p>
          {hoverNode && <small>{insideLine(hoverNode)}</small>}
          {hoverNode && markers.get(hoverNode.id) && (
            <small className={`atlas-readout-flag tone-${markers.get(hoverNode.id)?.tone}`}><i aria-hidden="true" />{markers.get(hoverNode.id)?.label}</small>
          )}
        </div>
      )}

      {remaining > 0 && onLoadMore && !filmMotion && (
        <button type="button" className="atlas-more" onClick={onLoadMore} disabled={loadingMore}>
          {loadingMore ? '正在展开…' : `还有 ${remaining} 项，展开`}
        </button>
      )}
    </div>
  )

  function openHandler(id: string): void {
    const rect = view === 'cards' ? findRect(tiles, id) : undefined
    clicked.current = rect ? { id, rect } : null
    onOpen(id)
  }
}

export type { AtlasNodeView }
