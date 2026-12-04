import { z } from 'zod'
import { buildLimits, type BuildOp } from './build-spec.ts'
import { GENERATOR_HINTS } from './build-guide.ts'

/**
 * Parametric building generators.
 *
 * A lint pass raises the floor of a bad spec; a generator raises the *ceiling* of
 * an average one. An LLM asked to invent a medieval cottage from nothing produces a
 * box with a door; asked to fill in `{ generator: 'cottage', style: 'medieval' }` and
 * then adjust, it starts from a correctly proportioned mass with a roof, a plinth,
 * corner posts and aligned windows.
 *
 * Everything here returns plain `BuildOp`s — the same language an Agent writes by
 * hand. Generators are therefore inspectable (`template` returns the ops), editable
 * (change a box, delete a chimney), and compose (a generator can be followed by
 * hand-written ops). No hidden compilation step, no second geometry engine.
 *
 * Determinism: a generator is a pure function of its parameters. `replace` weathering
 * seeds are derived from the spec, so the same call always produces the same blocks.
 */

/** Material sets per style. Symbol meanings are documented in `PALETTE_LEGEND`. */
const STYLES = {
  medieval: {
    plinth: 'cobblestone', wall: 'oak_planks', frame: 'oak_log[axis=y]', roof: 'dark_oak_stairs',
    roofCap: 'dark_oak_planks', floor: 'spruce_planks', window: 'glass_pane', door: 'oak_door[facing=south,half=lower,hinge=left]',
    accent: 'stone_bricks', chimney: 'stone_bricks'
  },
  rustic: {
    plinth: 'cobblestone', wall: 'spruce_planks', frame: 'spruce_log[axis=y]', roof: 'spruce_stairs',
    roofCap: 'spruce_planks', floor: 'oak_planks', window: 'glass_pane', door: 'spruce_door[facing=south,half=lower,hinge=left]',
    accent: 'mossy_cobblestone', chimney: 'cobblestone'
  },
  classic: {
    plinth: 'stone_bricks', wall: 'smooth_quartz', frame: 'polished_andesite', roof: 'brick_stairs',
    roofCap: 'bricks', floor: 'oak_planks', window: 'glass_pane', door: 'dark_oak_door[facing=south,half=lower,hinge=left]',
    accent: 'chiseled_stone_bricks', chimney: 'bricks'
  },
  modern: {
    plinth: 'smooth_stone', wall: 'white_concrete', frame: 'light_gray_concrete', roof: 'smooth_stone_slab',
    roofCap: 'smooth_stone', floor: 'birch_planks', window: 'glass_pane', door: 'oak_door[facing=south,half=lower,hinge=left]',
    accent: 'gray_concrete', chimney: 'gray_concrete'
  }
} as const

export type BuildStyle = keyof typeof STYLES

/** The palette symbols every generator uses, so a generated spec stays readable. */
export const PALETTE_LEGEND: Record<string, string> = {
  a: '台基/石作', b: '墙体', c: '框架柱/梁', d: '屋面台阶', e: '屋脊/檐口',
  f: '地板', g: '窗', h: '门（下半）', i: '点缀/压顶', j: '烟囱'
}

export const generatorSchema = z.discriminatedUnion('generator', [
  z.object({
    generator: z.literal('cottage'),
    /** Exterior footprint, excluding the plinth lip and roof overhang. */
    width: z.number().int().min(5).max(48).default(9),
    depth: z.number().int().min(5).max(48).default(7),
    /** Floors above the plinth. Each storey is 3 blocks of interior height. */
    storeys: z.number().int().min(1).max(4).default(1),
    style: z.enum(['medieval', 'rustic', 'classic', 'modern']).default('medieval'),
    roof: z.enum(['gable', 'hip', 'flat']).default('gable'),
    /** Adds a door and windows on the south face. */
    door: z.boolean().default(true),
    /** Adds a chimney stack on the roof; false for a clean roofline. */
    chimney: z.boolean().default(true)
  }).strict(),
  z.object({
    generator: z.literal('tower'),
    width: z.number().int().min(3).max(24).default(7),
    storeys: z.number().int().min(2).max(8).default(4),
    style: z.enum(['medieval', 'rustic', 'classic', 'modern']).default('medieval')
  }).strict(),
  z.object({
    generator: z.literal('cone'),
    /** Outer diameter of the base. */
    width: z.number().int().min(5).max(24).default(9),
    storeys: z.number().int().min(2).max(8).default(4),
    style: z.enum(['medieval', 'rustic', 'classic', 'modern']).default('medieval')
  }).strict(),
  z.object({
    generator: z.literal('wall'),
    length: z.number().int().min(5).max(96).default(21),
    height: z.number().int().min(3).max(16).default(6),
    style: z.enum(['medieval', 'rustic', 'classic', 'modern']).default('medieval'),
    gate: z.boolean().default(true)
  }).strict(),
  z.object({
    generator: z.literal('arch'),
    /** Clear span of the arch opening. */
    length: z.number().int().min(3).max(24).default(7),
    height: z.number().int().min(3).max(16).default(7),
    style: z.enum(['medieval', 'rustic', 'classic', 'modern']).default('classic')
  }).strict(),
  z.object({
    generator: z.literal('roof'),
    width: z.number().int().min(3).max(48).default(9),
    depth: z.number().int().min(3).max(48).default(7),
    style: z.enum(['medieval', 'rustic', 'classic', 'modern']).default('medieval'),
    roof: z.enum(['gable', 'hip', 'flat']).default('gable'),
    /** Y of the eave plate; the roof surface starts one above. */
    baseY: z.number().int().min(0).max(160).default(4)
  }).strict()
])

export type GeneratorRequest = z.infer<typeof generatorSchema>

const paletteFor = (style: BuildStyle) => {
  const set = STYLES[style]
  return {
    a: set.plinth, b: set.wall, c: set.frame, d: set.roof, e: set.roofCap,
    f: set.floor, g: set.window, h: set.door, i: set.accent, j: set.chimney
  } as Record<string, string>
}

const box = (from: number[], to: number[], block: string, extra: Record<string, unknown> = {}): BuildOp =>
  ({ op: 'box', from, to, block, ...extra }) as BuildOp

/**
 * A corner post: the vertical frame that breaks the plane at each corner. This is
 * the single cheapest fix for a flat facade, so every generator emits it.
 */
function cornerPosts(width: number, depth: number, y0: number, y1: number, inset: number): BuildOp[] {
  const x1 = width - 1 - inset, z1 = depth - 1 - inset
  return [
    box([inset, y0, inset], [inset, y1, inset], 'c'),
    box([x1, y0, inset], [x1, y1, inset], 'c'),
    box([inset, y0, z1], [inset, y1, z1], 'c'),
    box([x1, y0, z1], [x1, y1, z1], 'c')
  ]
}

/** A 2-wide, 2-high window with a recessed sill; aligned to an odd grid so pairs read. */
function windows(width: number, depth: number, y: number, inset: number): BuildOp[] {
  const ops: BuildOp[] = []
  const x1 = width - 1 - inset
  // South and north faces: place windows every 3 blocks, skipping the corners.
  for (let x = inset + 2; x <= x1 - 2; x += 3) {
    if (x + 1 > x1 - 1) break
    ops.push(box([x, y, depth - 1 - inset], [x + 1, y + 1, depth - 1 - inset], 'g', { mask: 'solid' }))
    ops.push(box([x, y, inset], [x + 1, y + 1, inset], 'g', { mask: 'solid' }))
  }
  const z1 = depth - 1 - inset
  for (let z = inset + 2; z <= z1 - 2; z += 3) {
    if (z + 1 > z1 - 1) break
    ops.push(box([inset, y, z], [inset, y + 1, z + 1], 'g', { mask: 'solid' }))
    ops.push(box([width - 1 - inset, y, z], [width - 1 - inset, y + 1, z + 1], 'g', { mask: 'solid' }))
  }
  return ops
}

function cottage(request: Extract<GeneratorRequest, { generator: 'cottage' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, depth, storeys, style, roof, door, chimney } = request
  // Plinth lip of 1 and roof overhang of 1 need room on every side.
  const size: [number, number, number] = [width + 2, 6 + storeys * 4 + 6, depth + 2]
  const ops: BuildOp[] = []
  const wallHeight = storeys * 4
  const wallTop = 2 + wallHeight - 1
  // Plinth: one block wider than the walls, two layers of stone.
  ops.push(box([0, 0, 0], [width + 1, 1, depth + 1], 'a'))
  // Floor plate inside the plinth so the ground floor is not a hole.
  ops.push(box([1, 2, 1], [width, 2, depth], 'f'))
  // Walls: hollow shell, one block inside the plinth lip.
  ops.push(box([1, 2, 1], [width, wallTop, depth], 'b', { hollow: true }))
  // Storey divider: a protruding belt course, the horizontal line that breaks the wall.
  for (let storey = 1; storey < storeys; storey += 1) {
    const y = 2 + storey * 4
    ops.push(box([1, y, 1], [width, y, depth], 'c'))
  }
  ops.push(...cornerPosts(width + 2, depth + 2, 2, wallTop, 1))
  // Windows on the upper storey only: a ground floor with a door is usually lit by it.
  const windowY = storeys > 1 ? 2 + (storeys - 1) * 4 + 1 : 2 + 1
  ops.push(...windows(width + 2, depth + 2, windowY, 1))
  if (door) {
    const doorX = Math.floor((width + 2) / 2)
    ops.push(box([doorX, 2, depth], [doorX, 3, depth], 'h'))
  }
  // Eave plate: the roof needs a full solid layer under it or the lint sees the
  // upper slope as floating. This is also the "cornice" that reads as a real eave.
  ops.push(box([0, wallTop, 0], [width + 1, wallTop, depth + 1], 'e'))
  ops.push({
    op: 'roof', from: [0, wallTop, 0], to: [width + 1, wallTop, depth + 1],
    style: roof, ridge: 'auto', block: 'd', ridgeBlock: 'e', overhang: 1
  } as BuildOp)
  if (chimney) {
    // A chimney reads best offset from the ridge, not dead centre.
    const cx = Math.max(2, Math.floor(width / 4))
    const cz = Math.max(2, Math.floor(depth / 4))
    ops.push(box([cx, wallTop + 1, cz], [cx + 1, wallTop + 3 + Math.floor(Math.min(width, depth) / 4), cz + 1], 'j'))
  }
  // Weathering on the plinth only: deterministic, and it never touches the walls.
  ops.push({ op: 'replace', from: [0, 0, 0], to: [width + 1, 1, depth + 1], match: ['a'], block: 'i', chance: 0.12 } as BuildOp)
  return { size, ops }
}

function tower(request: Extract<GeneratorRequest, { generator: 'tower' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, storeys } = request
  const size: [number, number, number] = [width + 2, 4 + storeys * 4 + 3, width + 2]
  const ops: BuildOp[] = []
  const wallTop = 2 + storeys * 4 - 1
  ops.push(box([0, 0, 0], [width + 1, 1, width + 1], 'a'))
  ops.push(box([1, 2, 1], [width, wallTop, width], 'b', { hollow: true }))
  ops.push(...cornerPosts(width + 2, width + 2, 2, wallTop, 1))
  for (let storey = 1; storey < storeys; storey += 1) {
    const y = 2 + storey * 4
    ops.push(box([1, y, 1], [width, y, width], 'c'))
  }
  // A pilaster down the middle of each face: a bare 7-wide face reads as a tube of
  // paper, and the flat-wall lint is right to say so.
  const mid = Math.floor(width / 2)
  for (let storey = 0; storey < storeys; storey += 1) {
    const y0 = 2 + storey * 4, y1 = y0 + 3
    ops.push(box([mid, y0, width], [mid, y1, width], 'c'))
    ops.push(box([mid, y0, 1], [mid, y1, 1], 'c'))
    ops.push(box([width, y0, mid], [width, y1, mid], 'c'))
    ops.push(box([1, y0, mid], [1, y1, mid], 'c'))
  }
  // Arrow slits, one per face per storey, alternating sides so it is not a grid.
  // Emitted after the pilasters so a slit cuts through the pilaster cell.
  for (let storey = 0; storey < storeys; storey += 1) {
    const y = 2 + storey * 4 + 1
    ops.push(box([mid, y, width], [mid, y + 1, width], 'g', { mask: 'solid' }))
    if (storey % 2 === 0) ops.push(box([width, y, mid], [width, y + 1, mid], 'g', { mask: 'solid' }))
  }
  // Parapet roof: a tower with a pitched roof reads as a house; a crenellated top
  // reads as a tower.
  ops.push(box([0, wallTop, 0], [width + 1, wallTop, width + 1], 'e'))
  ops.push({ op: 'roof', from: [0, wallTop, 0], to: [width + 1, wallTop, width + 1], style: 'flat', block: 'd', parapet: 2, overhang: 1 } as BuildOp)
  return { size, ops }
}

function cone(request: Extract<GeneratorRequest, { generator: 'cone' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, storeys } = request
  const radius = Math.max(2, Math.floor(width / 2))
  const size: [number, number, number] = [radius * 2 + 3, 4 + storeys * 4 + radius + 2, radius * 2 + 3]
  const center = [radius + 1, radius + 1]
  const ops: BuildOp[] = []
  const wallTop = 2 + storeys * 4 - 1
  ops.push({ op: 'cylinder', center, y0: 0, y1: 1, radius: radius + 0.5, block: 'a' } as BuildOp)
  ops.push({ op: 'cylinder', center, y0: 2, y1: wallTop, radius: radius + 0.5, block: 'b', hollow: true } as BuildOp)
  // A round tower needs vertical breaks or the flat-wall lint (rightly) calls the
  // silhouette a painted tube. Buttresses every quarter turn do that job.
  for (let step = 0; step < 4; step += 1) {
    const angle = (Math.PI / 2) * step
    const bx = Math.round(center[0] + Math.cos(angle) * radius)
    const bz = Math.round(center[1] + Math.sin(angle) * radius)
    ops.push(box([bx, 2, bz], [bx, wallTop, bz], 'c'))
  }
  // Arched slits between the buttresses, one band per storey.
  for (let storey = 0; storey < storeys; storey += 1) {
    const y = 2 + storey * 4 + 1
    const angle = Math.PI / 4
    const wx = Math.round(center[0] + Math.cos(angle) * (radius + 0.5))
    const wz = Math.round(center[1] + Math.sin(angle) * (radius + 0.5))
    ops.push(box([wx, y, wz], [wx, y + 1, wz], 'g', { mask: 'solid' }))
  }
  // Eave ring, wider than the wall, so the cone has something to sit on.
  ops.push({ op: 'cylinder', center, y0: wallTop + 1, y1: wallTop + 1, radius: radius + 1.5, block: 'e' } as BuildOp)
  // Cone: one shrinking ring per level, each one solid across its own layer. A
  // hollow ring would let the lint see the cone's interior as an open top.
  for (let level = 0; level <= radius; level += 1) {
    const y = wallTop + 2 + level
    const levelRadius = radius + 1 - level
    if (levelRadius < 0.5) break
    ops.push({ op: 'cylinder', center, y0: y, y1: y, radius: levelRadius, block: 'd' } as BuildOp)
  }
  return { size, ops }
}

function wall(request: Extract<GeneratorRequest, { generator: 'wall' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { length, height, gate } = request
  const size: [number, number, number] = [length, height + 4, 4]
  const ops: BuildOp[] = []
  ops.push(box([0, 0, 0], [length - 1, 0, 3], 'a'))
  ops.push(box([0, 1, 1], [length - 1, height, 2], 'b'))
  // Buttresses every 5 blocks: a 21-long, 6-high wall face is exactly the flat
  // rectangle the design lint flags, and real curtain walls are never bare either.
  for (let x = 2; x < length - 1; x += 5) {
    ops.push(box([x, 1, 0], [x, height - 1, 0], 'c'))
    ops.push(box([x, 1, 3], [x, height - 1, 3], 'c'))
  }
  // Walkway: a solid deck the player can actually stand on.
  ops.push(box([0, height, 1], [length - 1, height, 2], 'f'))
  // Crenellations: alternating merlons, which is what makes a wall read as a wall.
  for (let x = 0; x < length; x += 2) {
    ops.push(box([x, height + 1, 1], [x, height + 1, 2], 'i'))
    ops.push(box([x, height + 1, 0], [x, height + 1, 0], 'i'))
    ops.push(box([x, height + 1, 3], [x, height + 1, 3], 'i'))
  }
  if (gate) {
    const center = Math.floor(length / 2)
    const half = Math.min(2, Math.floor(length / 4))
    // The gate is a hole through both leaves plus an arch of accent blocks above it.
    ops.push({ op: 'carve', from: [center - half, 1, 0], to: [center + half, Math.min(height - 1, 4), 3] } as BuildOp)
    ops.push(box([center - half - 1, Math.min(height, 5), 1], [center + half + 1, Math.min(height, 5), 2], 'i'))
  }
  return { size, ops }
}

function arch(request: Extract<GeneratorRequest, { generator: 'arch' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { length, height } = request
  // One layer of masonry above the crown, so the arch is a hole in a wall rather
  // than an outline whose top block sits alone in the air.
  const size: [number, number, number] = [length + 2, height + 3, 3]
  const ops: BuildOp[] = []
  const pier = Math.max(1, Math.floor(length / 4))
  const radius = (length + 1) / 2
  const centerX = (length + 1) / 2
  const springY = Math.max(1, height - Math.ceil(radius))
  const openingTop = (x: number) => {
    const dx = x + 0.5 - centerX
    return Math.min(height, springY + Math.round(Math.sqrt(Math.max(0, radius * radius - dx * dx))))
  }
  ops.push(box([0, 0, 0], [length + 1, 0, 2], 'a'))
  for (let x = 0; x <= length + 1; x += 1) {
    const insideOpening = x >= pier && x <= length + 1 - pier
    const ceiling = insideOpening ? openingTop(x) : 0
    // Piers are wall material up to the springing, accent stone above it, so the
    // ring around the curve reads as one piece of masonry.
    for (let y = 1; y <= height + 1; y += 1) {
      if (y <= ceiling) continue
      const accent = !insideOpening || y > springY
      ops.push(box([x, y, 0], [x, y, 2], accent ? 'i' : 'b'))
    }
  }
  // A keystone at the crown: the detail that makes an arch look deliberate.
  const crownX = Math.floor(centerX)
  const keystoneY = Math.min(height + 1, openingTop(crownX) + 1)
  ops.push(box([crownX, keystoneY, 0], [crownX, keystoneY, 2], 'e'))
  return { size, ops }
}

function roofOnly(request: Extract<GeneratorRequest, { generator: 'roof' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, depth, roof, baseY } = request
  const size: [number, number, number] = [width + 2, Math.min(192, baseY + Math.max(width, depth) + 3), depth + 2]
  const ops: BuildOp[] = []
  ops.push(box([0, baseY, 0], [width + 1, baseY, depth + 1], 'e'))
  ops.push({ op: 'roof', from: [0, baseY, 0], to: [width + 1, baseY, depth + 1], style: roof, ridge: 'auto', block: 'd', ridgeBlock: 'e', overhang: 1 } as BuildOp)
  return { size, ops }
}

export type GeneratedBuild = { generator: string; size: [number, number, number]; palette: Record<string, string>; ops: BuildOp[]; note: string }

/** Expand a generator request into a complete BuildSpec body (no version field). */
export function generateBuild(raw: GeneratorRequest | unknown): GeneratedBuild {
  const request = generatorSchema.parse(raw)
  const palette = paletteFor(request.style)
  let body: { size: [number, number, number]; ops: BuildOp[] }
  switch (request.generator) {
    case 'cottage': body = cottage(request); break
    case 'tower': body = tower(request); break
    case 'cone': body = cone(request); break
    case 'wall': body = wall(request); break
    case 'arch': body = arch(request); break
    case 'roof': body = roofOnly(request); break
  }
  // Every generated spec must fit the same limits a hand-written one does; a
  // generator that silently overflows would fail validation later with a confusing
  // coordinate error instead of a clear message here.
  const [sx, sy, sz] = body.size
  if (sx > buildLimits.maxAxis || sy > buildLimits.maxAxis || sz > buildLimits.maxAxis) {
    throw new Error(`生成器尺寸 ${sx}×${sy}×${sz} 超过单轴上限 ${buildLimits.maxAxis}，请减小参数`)
  }
  if (sx * sy * sz > buildLimits.maxVolume) throw new Error(`生成器体积 ${sx}×${sy}×${sz} 超过上限 ${buildLimits.maxVolume}，请减小参数`)
  const ops = body.ops.filter(op => op !== undefined)
  return {
    generator: request.generator,
    size: body.size,
    palette,
    ops,
    note: GENERATOR_HINTS[request.generator]
  }
}

/** Generators are only useful if an Agent can see the palette meaning without reading code. */
export const GENERATOR_NAMES = Object.keys(GENERATOR_HINTS)
