import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { findRect, placeChildren, type PlacedTile } from './layout.ts'
import { insideLine, type AtlasMarker, type AtlasNodeDetail, type AtlasNodeView, type Rect } from './types.ts'

interface Layer {
  detail: AtlasNodeDetail
  tiles: PlacedTile[]
}

export type AtlasView = 'cards' | 'list'

/** A camera move between two levels. */
interface Plan {
  kind: 'zoom' | 'fade'
  /** The level leaving: this rectangle travels to `outTo`. */
  outFrom: Rect
  outTo: Rect
  /** The level arriving: this rectangle travels to `inTo`. */
  inFrom: Rect
  inTo: Rect
}

export interface AtlasStageProps {
  /** The node whose children fill the stage. */
  detail: AtlasNodeDetail
  view: AtlasView
  /** Rendered instead of cards when the node has nothing inside it. */
  leaf?: ReactNode
  /** Card the Agent is on. */
  focusId?: string
  markers: ReadonlyMap<string, AtlasMarker>
  onOpen: (id: string) => void
  onInspect: (id?: string) => void
  onLoadMore?: () => void
  loadingMore?: boolean
}

const ZOOM_MS = 640
const FADE_MS = 280
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'
const STAGGER_TILES = 18

/** The transform that carries `from` (in level space) onto `to` (on the stage), scaled evenly and centred. */
function camera(from: Rect, to: Rect): string {
  const scale = Math.max(to.w / Math.max(1, from.w), to.h / Math.max(1, from.h))
  const tx = to.x + to.w / 2 - scale * (from.x + from.w / 2)
  const ty = to.y + to.h / 2 - scale * (from.y + from.h / 2)
  return `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${scale.toFixed(4)})`
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** The card of `level` that lies on the path to `nodeId`, if it is drawn there. */
function cardTowards(tiles: readonly PlacedTile[], trail: readonly { id: string }[], nodeId: string): Rect | undefined {
  const at = trail.findIndex((step) => step.id === nodeId)
  if (at < 0) return undefined
  for (let i = at + 1; i < trail.length; i += 1) {
    const rect = findRect(tiles, trail[i].id)
    if (rect) return rect
  }
  return undefined
}

interface LevelProps {
  layer: Layer
  view: AtlasView
  markers: ReadonlyMap<string, AtlasMarker>
  focusId?: string
  interactive: boolean
  onOpen: (id: string) => void
  onInspect: (id?: string) => void
  onHover: (id: string | undefined, x?: number, y?: number) => void
}

function Level({ layer, view, markers, focusId, interactive, onOpen, onInspect, onHover }: LevelProps) {
  const byId = useMemo(() => new Map(layer.detail.children.map((node) => [node.id, node])), [layer.detail])
  const leave = (): void => { onHover(undefined); onInspect(undefined) }

  if (view === 'list') {
    return (
      <ul className="atlas-list">
        {layer.detail.children.map((node) => {
          const marker = markers.get(node.id)
          return (
            <li key={node.id} className={marker ? `tone-${marker.tone}` : ''}>
              <button
                type="button"
                className={`atlas-row${marker?.strong ? ' is-strong' : ''}`}
                onClick={() => onOpen(node.id)}
                onPointerEnter={() => onInspect(node.id)}
                onPointerLeave={() => onInspect(undefined)}
                onFocus={() => onInspect(node.id)}
                onBlur={() => onInspect(undefined)}
              >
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
      {layer.tiles.map((tile) => {
        const node = byId.get(tile.id)
        if (!node) return null
        const marker = markers.get(tile.id)
        const { rect, size } = tile
        return (
          <div
            key={tile.id}
            className={`atlas-tile size-${size}${marker ? ` tone-${marker.tone}` : ''}${marker?.strong ? ' is-strong' : ''}${focusId === tile.id ? ' is-focused' : ''}`}
            style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
            onPointerLeave={leave}
          >
            <button
              type="button"
              className="atlas-tile-open"
              onClick={() => onOpen(node.id)}
              onPointerEnter={(event) => { onHover(node.id, event.clientX, event.clientY); onInspect(node.id) }}
              onPointerMove={(event) => onHover(node.id, event.clientX, event.clientY)}
              onFocus={() => onInspect(node.id)}
              onBlur={() => onInspect(undefined)}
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
              const style = { left: block.rect.x, top: block.rect.y, width: block.rect.w, height: block.rect.h }
              const tone = blockMarker ? ` tone-${blockMarker.tone}${blockMarker.strong ? ' is-strong' : ''}` : ''
              if (!block.interactive) return <span
                key={block.id}
                className={`atlas-block is-quiet${block.labelled ? '' : ' is-blank'}${tone}`}
                style={style}
                onPointerEnter={(event) => onHover(block.id, event.clientX, event.clientY)}
                onPointerMove={(event) => onHover(block.id, event.clientX, event.clientY)}
                title={block.name}
                aria-hidden="true"
              />
              return (
                <button
                  key={block.id}
                  type="button"
                  className={`atlas-block${tone}`}
                  style={style}
                  onClick={() => onOpen(block.id)}
                  onPointerEnter={(event) => { onHover(block.id, event.clientX, event.clientY); onInspect(block.id) }}
                  onPointerMove={(event) => onHover(block.id, event.clientX, event.clientY)}
                  onFocus={() => onInspect(block.id)}
                  onBlur={() => onInspect(undefined)}
                  aria-label={`${block.name}，${preview?.gloss || ''}`}
                >
                  {block.labelled && <span>{block.label}</span>}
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

/**
 * The map stage.
 *
 * Opening a card flies the camera into it: the old level grows until that card
 * fills the stage while the new level rises from inside it. Going back runs the
 * same move in reverse. A jump that is not one level up or down cross-fades
 * instead, so the page never shows a blank frame.
 */
export function AtlasStage({ detail, view, leaf, focusId, markers, onOpen, onInspect, onLoadMore, loadingMore }: AtlasStageProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const liveRef = useRef<HTMLDivElement>(null)
  const ghostRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [ghost, setGhost] = useState<Layer | null>(null)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null)
  const last = useRef<Layer | null>(null)
  const clicked = useRef<{ id: string; rect: Rect } | null>(null)
  const running = useRef<Animation[]>([])
  const token = useRef(0)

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

  const tiles = useMemo(() => (view === 'cards' && !leaf ? placeChildren(detail.children, size.w, size.h) : []), [detail, size.w, size.h, view, leaf])
  const nodes = useMemo(() => new Map(detail.children.map((node) => [node.id, node])), [detail])

  const open = (id: string): void => {
    const rect = view === 'cards' ? findRect(tiles, id) : undefined
    clicked.current = rect ? { id, rect } : null
    onOpen(id)
  }

  // Decide the camera move whenever the level on stage changes.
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
      // Drilled in: the card that was opened grows to fill the stage.
      const target = picked && picked.id === detail.node.id ? picked.rect : cardTowards(previous.tiles, detail.trail, oldId)
      if (target) next = { kind: 'zoom', outFrom: target, outTo: stage, inFrom: stage, inTo: target }
    } else if (previous.detail.trail.some((step) => step.id === detail.node.id)) {
      // Went back: the level we left shrinks into its card in the level above.
      const target = cardTowards(tiles, previous.detail.trail, detail.node.id)
      if (target) next = { kind: 'zoom', outFrom: stage, outTo: target, inFrom: target, inTo: stage }
    } else {
      next = { kind: 'fade', outFrom: stage, outTo: stage, inFrom: stage, inTo: stage }
    }
    if (prefersReducedMotion()) {
      setGhost(null)
      setPlan(null)
      return
    }
    setGhost(previous)
    setPlan(next)
  }, [detail, tiles, size.w, size.h, view, leaf])

  // Run the move once both levels are on screen.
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
  }, [plan, ghost])

  useEffect(() => () => { for (const animation of running.current) animation.cancel() }, [])

  const hoverNode = hover ? nodes.get(hover.id) : undefined
  const hoverPreview = hover && !hoverNode ? detail.node.preview.find((entry) => entry.id === hover.id) : undefined
  const hoverBlock = hover && !hoverNode && !hoverPreview
    ? tiles.flatMap((tile) => tile.nested).find((block) => block.id === hover.id)
    : undefined
  const remaining = detail.childTotal - detail.children.length
  const readoutLeft = hover ? Math.max(8, Math.min(hover.x + 16, size.w - 292)) : 0
  const readoutTop = hover ? Math.max(8, Math.min(hover.y + 18, size.h - 132)) : 0

  return (
    <div
      className={`atlas-stage${ghost ? ' is-moving' : ''}${leaf ? ' is-leaf' : ''} view-${view}`}
      ref={hostRef}
      onPointerLeave={() => setHover(null)}
      data-node={detail.node.id}
      data-depth={Math.max(0, detail.trail.length - 1)}
    >
      {ghost && (
        <div className="atlas-layer is-ghost" ref={ghostRef} aria-hidden="true">
          <Level layer={ghost} view={view} markers={markers} interactive={false} onOpen={() => {}} onInspect={() => {}} onHover={() => {}} />
        </div>
      )}
      <div className="atlas-layer is-live" ref={liveRef}>
        {leaf || (
          <Level
            layer={{ detail, tiles }}
            view={view}
            markers={markers}
            focusId={focusId}
            interactive
            onOpen={open}
            onInspect={onInspect}
            onHover={(id, x, y) => {
              const box = liveRef.current?.getBoundingClientRect()
              setHover(id && x !== undefined && y !== undefined && box ? { id, x: x - box.left, y: y - box.top } : null)
            }}
          />
        )}
      </div>

      {hover && (hoverNode || hoverPreview || hoverBlock) && (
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

      {remaining > 0 && onLoadMore && (
        <button type="button" className="atlas-more" onClick={onLoadMore} disabled={loadingMore}>
          {loadingMore ? '正在展开…' : `还有 ${remaining} 项，展开`}
        </button>
      )}
    </div>
  )
}

export type { AtlasNodeView }
