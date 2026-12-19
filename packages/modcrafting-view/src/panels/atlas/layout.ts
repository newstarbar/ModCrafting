/**
 * Squarified treemap: the SpaceSniffer layout.
 *
 * Every card gets an area proportional to its weight, and the layout keeps
 * cards as close to square as it can so that a label fits inside each one.
 * The function is pure; the stage measures itself and passes its size in.
 */

import type { AtlasNodeView, Rect } from './types.ts'

export interface Weighted { weight: number }

const MIN_WEIGHT = 0.0001

function worstRatio(areas: readonly number[], side: number): number {
  if (areas.length === 0 || side <= 0) return Number.POSITIVE_INFINITY
  let area = 0
  let max = 0
  let min = Number.POSITIVE_INFINITY
  for (const value of areas) {
    area += value
    if (value > max) max = value
    if (value < min) min = value
  }
  if (area <= 0 || min <= 0) return Number.POSITIVE_INFINITY
  const squared = side * side
  return Math.max((squared * max) / (area * area), (area * area) / (squared * min))
}

/**
 * Lay `items` out inside `bounds`. Items are consumed in the order given, so
 * callers sort first. Returns one rectangle per item, in the same order.
 */
export function squarify<T extends Weighted>(items: readonly T[], bounds: Rect): Array<T & { rect: Rect }> {
  const result: Array<T & { rect: Rect }> = []
  const queue = [...items]
  let { x, y, w, h } = bounds
  if (queue.length === 0 || w <= 0 || h <= 0) return result

  const total = queue.reduce((sum, item) => sum + Math.max(MIN_WEIGHT, item.weight), 0)
  // Scale weights so that areas are in square pixels; the layout is then exact.
  const scale = (w * h) / total
  const pending = queue.map((item) => ({ item, area: Math.max(MIN_WEIGHT, item.weight) * scale }))

  let row: Array<{ item: T; area: number }> = []
  let rowArea = 0
  const flush = (): void => {
    if (row.length === 0) return
    if (w >= h) {
      // A vertical strip on the left, stacked top to bottom.
      const stripWidth = rowArea / h
      let cursor = y
      for (const cell of row) {
        const cellHeight = cell.area / stripWidth
        result.push({ ...cell.item, rect: { x, y: cursor, w: stripWidth, h: cellHeight } })
        cursor += cellHeight
      }
      x += stripWidth
      w -= stripWidth
    } else {
      // A horizontal strip on top, laid left to right.
      const stripHeight = rowArea / w
      let cursor = x
      for (const cell of row) {
        const cellWidth = cell.area / stripHeight
        result.push({ ...cell.item, rect: { x: cursor, y, w: cellWidth, h: stripHeight } })
        cursor += cellWidth
      }
      y += stripHeight
      h -= stripHeight
    }
    row = []
    rowArea = 0
  }

  for (const cell of pending) {
    const side = Math.min(w, h)
    if (row.length === 0) {
      row.push(cell)
      rowArea += cell.area
      continue
    }
    if (worstRatio(row.map((cell) => cell.area), side) >= worstRatio([...row, cell].map((entry) => entry.area), side)) {
      row.push(cell)
      rowArea += cell.area
      continue
    }
    flush()
    row.push(cell)
    rowArea += cell.area
  }
  flush()
  return result
}

/**
 * Inset a rectangle by `gap` on every side, never below zero size.
 * The gap is the surface showing between cards.
 */
export function inset(rect: Rect, gap: number): Rect {
  const g = Math.min(gap, rect.w / 2, rect.h / 2)
  return { x: rect.x + g, y: rect.y + g, w: Math.max(0, rect.w - g * 2), h: Math.max(0, rect.h - g * 2) }
}

export function rectContains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x - 0.5 && inner.y >= outer.y - 0.5
    && inner.x + inner.w <= outer.x + outer.w + 0.5
    && inner.y + inner.h <= outer.y + outer.h + 0.5
}

/**
 * The largest rectangle of the given aspect ratio that fits inside `bounds`,
 * centred. Used to fly the camera into one card.
 */
export function fitAspect(bounds: Rect, aspect: number): Rect {
  const safeAspect = aspect > 0 ? aspect : 1
  let w = bounds.w
  let h = w / safeAspect
  if (h > bounds.h) {
    h = bounds.h
    w = h * safeAspect
  }
  return { x: bounds.x + (bounds.w - w) / 2, y: bounds.y + (bounds.h - h) / 2, w, h }
}

/** How much card area follows code size. Below 1 the map is compressed so small cards stay readable. */
export const AREA_EXPONENT = 0.62

export function areaWeight(weight: number): number {
  return Math.pow(Math.max(1, weight), AREA_EXPONENT)
}

export type TileSize = 'large' | 'medium' | 'small' | 'tiny'

/** How much text a card has room for. */
export function tileSize(rect: Rect): TileSize {
  if (rect.w >= 210 && rect.h >= 120) return 'large'
  if (rect.w >= 120 && rect.h >= 60) return 'medium'
  if (rect.w >= 64 && rect.h >= 26) return 'small'
  return 'tiny'
}

/** Space the card's own heading takes; the nested blocks start below it. */
const HEAD_HEIGHT: Record<TileSize, number> = { large: 68, medium: 46, small: 0, tiny: 0 }
const TILE_PADDING = 10

export interface NestedBlock { id: string; name: string; rect: Rect; interactive: boolean; /** True when the block is wide enough to show its name. */
  labelled: boolean; /** The short form drawn inside the block: `passive` for `entity.passive`. */
  label: string }

export interface PlacedTile {
  id: string
  rect: Rect
  size: TileSize
  /** The blocks drawn inside the card, positioned relative to the card. */
  nested: NestedBlock[]
}

/**
 * Place one level of cards. Tiles fill the stage; the larger ones also show
 * the cards they contain, laid out the same way inside the space under their
 * heading.
 *
 * The nested blocks are the card's real children, not a fixed-size preview:
 * a big card is mostly empty space otherwise, and the space is the point of
 * a map. How many fit is decided by the space, so a card holding hundreds of
 * members shows as many as can be read.
 */
export function placeChildren(
  children: readonly AtlasNodeView[],
  width: number,
  height: number,
  /** The real children of each card, so a big card can show what it holds. */
  inside?: ReadonlyMap<string, readonly AtlasNodeView[]>
): PlacedTile[] {
  const placed = squarify(children.map((node) => ({ id: node.id, weight: areaWeight(node.weight), node })), { x: 0, y: 0, w: width, h: height })
  return placed.map(({ node, rect }) => {
    const size = tileSize(rect)
    const nested: NestedBlock[] = []
    if (size === 'large' || size === 'medium') {
      const area: Rect = {
        x: TILE_PADDING,
        y: HEAD_HEIGHT[size],
        w: rect.w - TILE_PADDING * 2,
        h: rect.h - HEAD_HEIGHT[size] - TILE_PADDING
      }
      const real = inside?.get(node.id)
      const source = real && real.length > 0 ? real : node.preview
      if (area.w >= 40 && area.h >= 24 && source.length > 0) {
        // One block per readable slot; sizes stay close to each other so a card
        // reads as a shelf of parts rather than one big name and empty space.
        const slots = Math.max(1, Math.min(source.length, Math.floor((area.w * area.h) / (26 * 16))))
        const shown = source.slice(0, slots)
        const weights = shown.map((entry) => areaWeight(entry.weight))
        const biggest = Math.max(...weights)
        const total = weights.reduce((sum, value) => sum + value, 0)
        for (const block of squarify(shown.map((entry, index) => ({
          id: entry.id,
          name: entry.name,
          // Pull every weight towards the largest one, so small members stay visible.
          weight: (weights[index] / total) * 0.35 + (weights[index] / biggest) * 0.65
        })), area)) {
          const box = inset(block.rect, 1.5)
          if (box.w < 1 || box.h < 1) continue
          // A block too narrow for its name shows as a plain shape; a clipped
          // half-word reads worse than no word at all.
          const label = block.name.includes('.') ? block.name.slice(block.name.lastIndexOf('.') + 1) : block.name
          const labelled = box.w >= Math.min(52, 16 + label.length * 6.4) && box.h >= 16
          nested.push({ id: block.id, name: block.name, rect: box, interactive: box.w >= 30 && box.h >= 14, labelled, label })
        }
        // Two packages can end in the same word; the second keeps its full name
        // so the map never shows two identical labels side by side.
        const seenLabels = new Map<string, number>()
        for (const block of nested) seenLabels.set(block.label, (seenLabels.get(block.label) || 0) + 1)
        const used = new Set<string>()
        for (const block of nested) {
          if (seenLabels.get(block.label) === 1) { used.add(block.label); continue }
          if (used.has(block.label)) {
            block.label = block.name
            block.labelled = block.rect.w >= Math.min(52, 16 + block.label.length * 6.4) && block.rect.h >= 16
          }
          used.add(block.label)
        }
      }
    }
    return { id: node.id, rect, size, nested }
  })
}

/** Where a card or one of its blocks sits on the stage, if it is visible at all. */
export function findRect(tiles: readonly PlacedTile[], id: string): Rect | undefined {
  for (const tile of tiles) {
    if (tile.id === id) return tile.rect
    for (const block of tile.nested) {
      if (block.id !== id) continue
      return { x: tile.rect.x + block.rect.x, y: tile.rect.y + block.rect.y, w: block.rect.w, h: block.rect.h }
    }
  }
  return undefined
}
