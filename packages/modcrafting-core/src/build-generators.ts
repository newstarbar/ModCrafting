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
  f: '地板', g: '窗', h: '门（下半）', i: '点缀/压顶', j: '烟囱',
  k: '桌腿（栅栏）', l: '桌面（压力板）', m: '床（脚端）', n: '箱子', o: '书架',
  p: '工作台', q: '熔炉', r: '地毯', s: '盆栽', t: '椅子（朝东楼梯）',
  u: '椅子（朝西楼梯）', v: '门前台阶', w: '吊灯', x: '落地灯', y: '原木',
  z: '树叶'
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
    generator: z.literal('manor'),
    style: z.enum(['medieval', 'rustic', 'classic', 'modern']).default('medieval')
  }).strict(),
  z.object({
    generator: z.literal('terrain'),
    /** Plot width/length; the border tapers to one block so it meets flat ground. */
    width: z.number().int().min(33).max(65).default(49),
    depth: z.number().int().min(33).max(65).default(49),
    seed: z.number().int().min(0).max(999).default(7)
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
    f: set.floor, g: set.window, h: set.door, i: set.accent, j: set.chimney,
    // Furniture: one symbol per piece so an Agent can move or delete a single item.
    k: 'oak_fence', l: 'oak_pressure_plate', m: 'red_bed[facing=south,part=foot]',
    n: 'chest[facing=south]', o: 'bookshelf', p: 'crafting_table', q: 'furnace[facing=south]',
    r: 'red_carpet', s: 'potted_poppy', t: 'oak_stairs[facing=east,half=bottom]',
    u: 'oak_stairs[facing=west,half=bottom]', v: 'stone_brick_stairs[facing=north,half=bottom]',
    w: 'lantern[hanging=true]', x: 'lantern[hanging=false]', y: 'oak_log[axis=y]',
    z: 'oak_leaves[persistent=true]'
  } as Record<string, string>
}

/** Terrain uses its own single-character palette; `layers` only accepts a-z. */
const TERRAIN_PALETTE: Record<string, string> = {
  g: 'grass_block', d: 'dirt', s: 'stone', n: 'sand', w: 'water[level=0]',
  p: 'dirt_path', o: 'oak_log[axis=y]', l: 'oak_leaves[persistent=true]',
  r: 'poppy', y: 'dandelion'
}

const paletteForRequest = (request: GeneratorRequest): Record<string, string> =>
  request.generator === 'terrain' ? TERRAIN_PALETTE : paletteFor(request.style)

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

/**
 * Windows: 1 wide, 2 high, in aligned groups. The guide's rule is "window width
 * 1, height 2, aligned in groups" — a 2-wide band of glass reads as a shop front,
 * not a cottage. Positions avoid the door column and keep one block of wall
 * between neighbours, which is what makes the facade read as bays.
 */
function windows(width: number, depth: number, y: number, doorX: number): BuildOp[] {
  const ops: BuildOp[] = []
  const zS = depth, zN = 1
  const x1 = width
  const xs: number[] = []
  for (let x = 2; x <= x1 - 1; x += 3) if (Math.abs(x - doorX) > 1) xs.push(x)
  for (const x of xs) {
    ops.push(box([x, y, zS], [x, y + 1, zS], 'g', { mask: 'solid' }))
    ops.push(box([x, y, zN], [x, y + 1, zN], 'g', { mask: 'solid' }))
  }
  const zs: number[] = []
  for (let z = 3; z <= depth - 2; z += 3) zs.push(z)
  for (const z of zs) {
    ops.push(box([1, y, z], [1, y + 1, z], 'g', { mask: 'solid' }))
    ops.push(box([width, y, z], [width, y + 1, z], 'g', { mask: 'solid' }))
  }
  return ops
}

function cottage(request: Extract<GeneratorRequest, { generator: 'cottage' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, depth, roof, door, chimney } = request
  // One entered storey: floor on y1, three clear blocks of interior height, eave
  // at y5. The schema still takes `storeys`, but the cottage is drawn as a single
  // furnished home — a two-storey version without a stair would be a shell again.
  const size: [number, number, number] = [width + 2, 14, depth + 3]
  const ops: BuildOp[] = []
  const doorX = Math.floor((width + 1) / 2)
  // Stone course: its top (y1) is the plinth lip; the floor plate at y1 leaves
  // y2 as the walking surface, exactly one block above the plinth.
  ops.push(box([0, 0, 0], [width + 1, 0, depth + 1], 'a'))
  ops.push(box([1, 1, 1], [width, 1, depth], 'f'))
  // Walls only (not a hollow box): a hollow box would also cap the floor and the
  // room, turning the interior into two blocks of headroom under a plank ceiling.
  ops.push(box([1, 1, 1], [width, 4, depth], 'b', { walls: true }))
  ops.push(...cornerPosts(width + 2, depth + 2, 1, 4, 1))
  if (door) {
    // Lower half only; the evaluator completes the door. y2 is the floor surface,
    // so the opening is flush with the floor instead of buried one course down.
    ops.push(box([doorX, 2, depth], [doorX, 2, depth], 'h'))
    // Log door posts give the opening a frame and break the wall plane.
    ops.push(box([doorX - 1, 1, depth], [doorX - 1, 4, depth], 'c'))
    ops.push(box([doorX + 1, 1, depth], [doorX + 1, 4, depth], 'c'))
  }
  // Windows share one datum with each other (y3..y4) and sit clear of the door.
  ops.push(...windows(width, depth, 3, doorX))
  // Eave plate doubles as the ceiling; the roof needs a solid bed.
  ops.push(box([0, 5, 0], [width + 1, 5, depth + 1], 'e'))
  ops.push({ op: 'roof', from: [0, 5, 0], to: [width + 1, 5, depth + 1], style: roof, ridge: 'auto', block: 'd', ridgeBlock: 'e', endBlock: 'e', overhang: 1 } as BuildOp)
  if (chimney) {
    const cx = 2, cz = 2
    ops.push(box([cx, 6, cz], [cx, 9, cz], 'j'))
    ops.push(box([cx - 1, 10, cz - 1], [cx + 1, 10, cz + 1], 'i'))
  }
  if (door) {
    // Two stone stairs: ground -> plinth lip -> floor surface. Each rise is one
    // stair half, so the door is walk-in rather than a two-block jump.
    ops.push(box([doorX, 0, depth + 2], [doorX, 0, depth + 2], 'v'))
    ops.push(box([doorX, 1, depth + 1], [doorX, 1, depth + 1], 'v'))
  }
  // Interior: bed, storage, work block, shelf, table and two chairs, a lantern,
  // a carpet runner and a potted flower. Every piece sits on the y2 floor.
  const ix = (x: number) => Math.min(Math.max(x, 2), width - 1)
  const iz = (z: number) => Math.min(Math.max(z, 2), depth - 1)
  ops.push(box([2, 2, iz(2)], [2, 2, iz(2)], 'm'))
  ops.push(box([2, 2, iz(depth - 1)], [2, 2, iz(depth - 1)], 'n'))
  ops.push(box([iz(3), 2, iz(depth - 1)], [iz(3), 2, iz(depth - 1)], 'p'))
  ops.push(box([iz(4), 2, iz(depth - 1)], [iz(4), 2, iz(depth - 1)], 'q'))
  ops.push(box([width - 1, 2, iz(2)], [width - 1, 2, iz(2)], 'o'))
  const tx = doorX, tz = Math.max(3, Math.floor(depth / 2))
  ops.push(box([tx, 2, tz], [tx, 2, tz], 'k'))
  ops.push(box([tx, 3, tz], [tx, 3, tz], 'l'))
  ops.push(box([tx - 1, 2, tz], [tx - 1, 2, tz], 't'))
  ops.push(box([tx + 1, 2, tz], [tx + 1, 2, tz], 'u'))
  ops.push(box([doorX, 4, tz - 1], [doorX, 4, tz - 1], 'w'))
  ops.push(box([doorX, 2, depth - 2], [doorX, 2, depth - 2], 'r'))
  ops.push(box([3, 2, 2], [3, 2, 2], 's'))
  // Weathering on the plinth only: deterministic and never touches the walls.
  ops.push({ op: 'replace', from: [0, 0, 0], to: [width + 1, 0, depth + 1], match: ['a'], block: 'i', chance: 0.12 } as BuildOp)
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

function manorHouse(ops: BuildOp[], ox: number, oz: number, w: number, d: number, opts: { chimney?: boolean } = {}) {
  const doorX = ox + Math.floor((w + 1) / 2)
  const x0 = ox + 1, x1 = ox + w, zS = oz + d, zN = oz + 1
  ops.push(box([ox, 0, oz], [ox + w + 1, 0, oz + d + 1], 'a'))
  ops.push(box([x0, 1, oz + 1], [x1, 1, oz + d], 'f'))
  ops.push(box([x0, 1, oz + 1], [x1, 4, oz + d], 'b', { walls: true }))
  for (const [px, pz] of [[x0, zN], [x1, zN], [x0, zS], [x1, zS]]) ops.push(box([px, 1, pz], [px, 4, pz], 'c'))
  ops.push(box([doorX, 2, zS], [doorX, 2, zS], 'h'))
  ops.push(box([doorX - 1, 1, zS], [doorX - 1, 4, zS], 'c'))
  ops.push(box([doorX + 1, 1, zS], [doorX + 1, 4, zS], 'c'))
  for (let x = x0 + 1; x <= x1 - 1; x += 3) {
    if (Math.abs(x - doorX) <= 1) continue
    ops.push(box([x, 3, zS], [x, 4, zS], 'g', { mask: 'solid' }))
    ops.push(box([x, 3, zN], [x, 4, zN], 'g', { mask: 'solid' }))
  }
  for (let z = oz + 3; z <= oz + d - 2; z += 3) {
    ops.push(box([x0, 3, z], [x0, 4, z], 'g', { mask: 'solid' }))
    ops.push(box([x1, 3, z], [x1, 4, z], 'g', { mask: 'solid' }))
  }
  ops.push(box([ox, 5, oz], [ox + w + 1, 5, oz + d + 1], 'e'))
  ops.push({ op: 'roof', from: [ox, 5, oz], to: [ox + w + 1, 5, oz + d + 1], style: 'gable', ridge: 'auto', block: 'd', ridgeBlock: 'e', endBlock: 'e', overhang: 1 } as BuildOp)
  ops.push(box([doorX, 1, oz + d + 1], [doorX, 1, oz + d + 1], 'v'))
  ops.push(box([doorX, 0, oz + d + 2], [doorX, 0, oz + d + 2], 'v'))
  const iz = (z: number) => Math.min(Math.max(z, oz + 2), oz + d - 1)
  ops.push(box([x0 + 1, 2, iz(oz + 2)], [x0 + 1, 2, iz(oz + 2)], 'm'))
  ops.push(box([x0 + 1, 2, iz(oz + d - 1)], [x0 + 1, 2, iz(oz + d - 1)], 'n'))
  ops.push(box([x1 - 1, 2, iz(oz + 2)], [x1 - 1, 2, iz(oz + 2)], 'o'))
  const tz = oz + Math.max(3, Math.floor(d / 2))
  ops.push(box([doorX, 2, tz], [doorX, 2, tz], 'k'))
  ops.push(box([doorX, 3, tz], [doorX, 3, tz], 'l'))
  ops.push(box([doorX - 1, 2, tz], [doorX - 1, 2, tz], 't'))
  ops.push(box([doorX + 1, 2, tz], [doorX + 1, 2, tz], 'u'))
  ops.push(box([doorX, 4, tz - 1], [doorX, 4, tz - 1], 'w'))
  ops.push(box([doorX, 2, oz + d - 2], [doorX, 2, oz + d - 2], 'r'))
  if (opts.chimney) {
    const cx = ox + 2, cz = oz + 2
    ops.push(box([cx, 6, cz], [cx, 10, cz], 'j'))
    ops.push(box([cx - 1, 11, cz - 1], [cx + 1, 11, cz + 1], 'i'))
  }
}

function manor(): { size: [number, number, number]; ops: BuildOp[] } {
  const W = 46, D = 38
  const ops: BuildOp[] = []
  ops.push(box([0, 0, 0], [W - 1, 0, D - 1], 'i'))
  ops.push(box([22, 0, 14], [24, 0, D - 2], 'p'))
  ops.push(box([0, 0, 34], [W - 1, 0, 36], 'p'))
  manorHouse(ops, 14, 2, 15, 9, { chimney: true })
  manorHouse(ops, 2, 20, 9, 9)
  manorHouse(ops, 34, 20, 9, 9)
  ops.push(box([0, 1, D - 1], [19, 2, D - 1], 'a'))
  ops.push(box([27, 1, D - 1], [W - 1, 2, D - 1], 'a'))
  ops.push(box([20, 1, D - 1], [20, 3, D - 1], 'c'))
  ops.push(box([26, 1, D - 1], [26, 3, D - 1], 'c'))
  ops.push(box([20, 3, D - 1], [20, 3, D - 1], 'x'))
  ops.push(box([26, 3, D - 1], [26, 3, D - 1], 'x'))
  ops.push(box([22, 1, 25], [24, 1, 27], 'i'))
  ops.push({ op: 'carve', from: [23, 1, 26], to: [23, 1, 26] } as BuildOp)
  ops.push(box([23, 1, 26], [23, 1, 26], 'w'))
  for (const [px, pz] of [[22, 25], [24, 25], [22, 27], [24, 27]]) ops.push(box([px, 2, pz], [px, 2, pz], 'k'))
  ops.push(box([22, 3, 25], [24, 3, 27], 'e'))
  for (const [lx, lz] of [[18, 15], [28, 15], [18, 33], [28, 33]]) {
    ops.push(box([lx, 1, lz], [lx, 2, lz], 'k'))
    ops.push(box([lx, 3, lz], [lx, 3, lz], 'x'))
  }
  treeAt(ops, 5, 16)
  treeAt(ops, 40, 16)
  return { size: [W, 16, D], ops }
}

/** A deterministic oak: trunk, then a leaf shell that only writes into air. */
function treeAt(ops: BuildOp[], x: number, z: number) {
  const base = 1
  ops.push(box([x, base, z], [x, base + 3, z], 'y'))
  const leaves: Array<{ pos: number[], block: string }> = []
  for (let dy = -1; dy <= 2; dy += 1) for (let dz = -2; dz <= 2; dz += 1) for (let dx = -2; dx <= 2; dx += 1) {
    if (dx * dx + dy * dy + dz * dz > 6.5) continue
    leaves.push({ pos: [x + dx, base + 4 + dy, z + dz], block: 'z' })
  }
  ops.push({ op: 'blocks', mask: 'air', blocks: leaves } as BuildOp)
}

function terrain(request: Extract<GeneratorRequest, { generator: 'terrain' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, depth, seed } = request
  const H = 16
  const ops: BuildOp[] = []
  const heights = new Array<number>(width * depth).fill(1)
  const pond = new Uint8Array(width * depth)
  const shore = new Uint8Array(width * depth)
  const px = width * 0.62, pz = depth * 0.38
  const rx = Math.max(2.2, width * 0.1), rz = Math.max(2.2, depth * 0.09)
  for (let z = 0; z < depth; z += 1) for (let x = 0; x < width; x += 1) {
    const i = z * width + x
    const nx = (x / (width - 1)) * 2 - 1, nz = (z / (depth - 1)) * 2 - 1
    const edge = Math.max(Math.abs(nx), Math.abs(nz))
    const fall = Math.max(0, Math.min(1, 1 - edge * 1.05))
    const wave = Math.sin(x * 0.38 + seed) * Math.cos(z * 0.33 - seed * 0.7)
      + 0.6 * Math.sin((x + z) * 0.19 + 2.3) + 0.35 * Math.cos(x * 0.11 - z * 0.23)
    const raw = Math.max(0, Math.min(1, (wave + 1.95) / 3.9))
    heights[i] = 1 + Math.round(raw * 5 * Math.pow(fall, 1.6))
    const ellipse = ((x - px) / rx) ** 2 + ((z - pz) / rz) ** 2
    if (ellipse <= 1) { pond[i] = 1; heights[i] = 0 }
    else if (ellipse <= 1.7) { shore[i] = 1; heights[i] = Math.max(heights[i], 2) }
  }
  const path = new Uint8Array(width * depth)
  for (let z = 0; z < depth; z += 1) {
    const center = Math.round(width / 2 + Math.sin(z * 0.17 + seed) * width * 0.07)
    for (let dx = -1; dx <= 1; dx += 1) {
      const x = center + dx
      if (x < 1 || x >= width - 1) continue
      const i = z * width + x
      if (!pond[i] && !shore[i]) path[i] = 1
    }
  }
  let maxTop = 1
  for (const t of heights) maxTop = Math.max(maxTop, t)
  const layers: string[] = []
  for (let y = 0; y <= maxTop + 1; y += 1) {
    const chars = new Array<string>(width * depth).fill('.')
    for (let z = 0; z < depth; z += 1) for (let x = 0; x < width; x += 1) {
      const i = z * width + x
      const t = heights[i]
      if (pond[i]) {
        if (y === 1) chars[i] = 'w'
        else if (y === 0) chars[i] = 'n'
        continue
      }
      if (y > t) continue
      if (y === t) chars[i] = path[i] ? 'p' : shore[i] ? 'n' : 'g'
      else if (y >= t - 3) chars[i] = 'd'
      else chars[i] = 's'
    }
    layers.push(chars.join(''))
  }
  ops.push({ op: 'layers', y: 0, layers } as BuildOp)
  for (const [fx, fz] of [[0.18, 0.24], [0.8, 0.18], [0.15, 0.8], [0.84, 0.74], [0.46, 0.52]]) {
    const x = Math.max(2, Math.min(width - 3, Math.round(width * fx)))
    const z = Math.max(2, Math.min(depth - 3, Math.round(depth * fz)))
    const i = z * width + x
    if (pond[i] || shore[i] || path[i]) continue
    const base = heights[i] + 1
    if (base + 4 >= H) continue
    ops.push(box([x, base, z], [x, base + 3, z], 'o'))
    const leaves: Array<{ pos: number[], block: string }> = []
    for (let dy = -1; dy <= 2; dy += 1) for (let dz = -2; dz <= 2; dz += 1) for (let dx = -2; dx <= 2; dx += 1) {
      if (dx * dx + dy * dy + dz * dz > 6.5) continue
      leaves.push({ pos: [x + dx, base + 4 + dy, z + dz], block: 'l' })
    }
    ops.push({ op: 'blocks', mask: 'air', blocks: leaves } as BuildOp)
  }
  const flowers: Array<{ pos: number[], block: string }> = []
  for (let n = 0; n < 10; n += 1) {
    const x = Math.floor(((n * 37 + 11 + seed * 7) % (width - 4))) + 2
    const z = Math.floor(((n * 53 + 5 + seed * 11) % (depth - 4))) + 2
    const i = z * width + x
    if (pond[i] || shore[i] || path[i]) continue
    flowers.push({ pos: [x, heights[i] + 1, z], block: n % 2 ? 'r' : 'y' })
  }
  if (flowers.length) ops.push({ op: 'blocks', mask: 'air', blocks: flowers } as BuildOp)
  return { size: [width, H, depth], ops }
}

function roofOnly(request: Extract<GeneratorRequest, { generator: 'roof' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, depth, roof, baseY } = request
  const size: [number, number, number] = [width + 2, Math.min(192, baseY + Math.max(width, depth) + 3), depth + 2]
  const ops: BuildOp[] = []
  ops.push(box([0, baseY, 0], [width + 1, baseY, depth + 1], 'e'))
  ops.push({ op: 'roof', from: [0, baseY, 0], to: [width + 1, baseY, depth + 1], style: roof, ridge: 'auto', block: 'd', ridgeBlock: 'e', endBlock: 'e', overhang: 1 } as BuildOp)
  return { size, ops }
}

export type GeneratedBuild = { generator: string; size: [number, number, number]; palette: Record<string, string>; ops: BuildOp[]; note: string }

/** Expand a generator request into a complete BuildSpec body (no version field). */
export function generateBuild(raw: GeneratorRequest | unknown): GeneratedBuild {
  const request = generatorSchema.parse(raw)
  const palette = paletteForRequest(request)
  let body: { size: [number, number, number]; ops: BuildOp[] }
  switch (request.generator) {
    case 'cottage': body = cottage(request); break
    case 'manor': body = manor(); break
    case 'terrain': body = terrain(request); break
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
