import { z } from 'zod'
import { buildLimits, type BuildOp } from './build-spec.ts'
import { GENERATOR_HINTS } from './build-guide.ts'

/**
 * Parametric building generators.
 *
 * A lint pass raises the floor of a bad spec; a generator raises the *ceiling* of
 * an average one. The generators here follow the architecture method documented
 * in `build-guide.ts`: massing first, then the four roof bands (ridge / eave /
 * gable / soffit), then one-block relief on walls, aligned openings, a stone
 * plinth two courses high, a contrasting trim course, and lived-in details.
 *
 * Everything returns plain `BuildOp`s — the same language an agent writes by
 * hand — so the result stays inspectable, editable and composable. Every
 * generator is a pure deterministic function of its parameters.
 */

export const BUILD_STYLES = ['medieval', 'rustic', 'classic', 'modern', 'nordic', 'eastern', 'desert'] as const
export type BuildStyle = typeof BUILD_STYLES[number]

type StyleSpec = {
  plinth: string; wall: string; frame: string; roof: string; roofCap: string; ridge: string; eave: string; gable: string
  floor: string; window: string; door: string; accent: string; chimney: string; trim: string; shutter: string; awning: string
}

const STYLES: Record<BuildStyle, StyleSpec> = {
  medieval: {
    plinth: 'cobblestone', wall: 'oak_planks', frame: 'oak_log[axis=y]', roof: 'dark_oak_stairs', roofCap: 'dark_oak_planks',
    ridge: 'spruce_planks', eave: 'spruce_stairs', gable: 'spruce_planks', floor: 'spruce_planks', window: 'glass_pane',
    door: 'oak_door[facing=south,half=lower,hinge=left]', accent: 'stone_bricks', chimney: 'stone_bricks', trim: 'spruce_planks',
    shutter: 'stripped_spruce_log[axis=y]', awning: 'oak_stairs[facing=south,half=top]'
  },
  rustic: {
    plinth: 'cobblestone', wall: 'spruce_planks', frame: 'spruce_log[axis=y]', roof: 'spruce_stairs', roofCap: 'spruce_planks',
    ridge: 'dark_oak_planks', eave: 'dark_oak_stairs', gable: 'oak_planks', floor: 'oak_planks', window: 'glass_pane',
    door: 'spruce_door[facing=south,half=lower,hinge=left]', accent: 'mossy_cobblestone', chimney: 'cobblestone', trim: 'oak_planks',
    shutter: 'stripped_oak_log[axis=y]', awning: 'spruce_stairs[facing=south,half=top]'
  },
  classic: {
    plinth: 'stone_bricks', wall: 'smooth_quartz', frame: 'polished_andesite', roof: 'brick_stairs', roofCap: 'bricks',
    ridge: 'quartz_block', eave: 'stone_brick_stairs', gable: 'smooth_quartz', floor: 'oak_planks', window: 'glass_pane',
    door: 'dark_oak_door[facing=south,half=lower,hinge=left]', accent: 'chiseled_stone_bricks', chimney: 'bricks', trim: 'polished_andesite',
    shutter: 'dark_oak_planks', awning: 'brick_stairs[facing=south,half=top]'
  },
  modern: {
    plinth: 'smooth_stone', wall: 'white_concrete', frame: 'light_gray_concrete', roof: 'smooth_stone_slab', roofCap: 'smooth_stone',
    ridge: 'polished_andesite', eave: 'smooth_stone_slab', gable: 'light_gray_concrete', floor: 'birch_planks', window: 'glass_pane',
    door: 'oak_door[facing=south,half=lower,hinge=left]', accent: 'gray_concrete', chimney: 'gray_concrete', trim: 'smooth_stone',
    shutter: 'white_concrete', awning: 'oak_stairs[facing=south,half=top]'
  },
  nordic: {
    plinth: 'stone_bricks', wall: 'spruce_planks', frame: 'stripped_spruce_log[axis=y]', roof: 'deepslate_tile_stairs', roofCap: 'deepslate_tiles',
    ridge: 'spruce_planks', eave: 'spruce_stairs', gable: 'spruce_planks', floor: 'spruce_planks', window: 'glass_pane',
    door: 'spruce_door[facing=south,half=lower,hinge=left]', accent: 'mossy_stone_bricks', chimney: 'stone_bricks', trim: 'stone_bricks',
    shutter: 'dark_oak_planks', awning: 'spruce_stairs[facing=south,half=top]'
  },
  eastern: {
    plinth: 'stone_bricks', wall: 'white_terracotta', frame: 'dark_oak_log[axis=y]', roof: 'deepslate_tile_stairs', roofCap: 'deepslate_tiles',
    ridge: 'dark_oak_planks', eave: 'dark_oak_stairs', gable: 'white_terracotta', floor: 'dark_oak_planks', window: 'glass_pane',
    door: 'dark_oak_door[facing=south,half=lower,hinge=left]', accent: 'polished_andesite', chimney: 'stone_bricks', trim: 'dark_oak_planks',
    shutter: 'dark_oak_planks', awning: 'dark_oak_stairs[facing=south,half=top]'
  },
  desert: {
    plinth: 'sandstone', wall: 'smooth_sandstone', frame: 'stripped_oak_log[axis=y]', roof: 'red_sandstone_stairs', roofCap: 'red_sandstone',
    ridge: 'sandstone', eave: 'sandstone_stairs', gable: 'sandstone', floor: 'sandstone', window: 'glass_pane',
    door: 'acacia_door[facing=south,half=lower,hinge=left]', accent: 'terracotta', chimney: 'terracotta', trim: 'cut_sandstone',
    shutter: 'acacia_planks', awning: 'acacia_stairs[facing=south,half=top]'
  }
}

/** The palette symbols every generator uses, so a generated spec stays readable. */
export const PALETTE_LEGEND: Record<string, string> = {
  a: '台基/石作', b: '墙体', c: '框架柱/梁', d: '屋面台阶', e: '屋脊/檐口/平屋面', f: '地板',
  g: '窗', h: '门（下半）', i: '点缀/压顶', j: '烟囱', k: '桌腿（栅栏）', l: '桌面（压力板）',
  m: '床（脚端）', n: '箱子', o: '书架', p: '工作台', q: '熔炉', r: '地毯', s: '盆栽',
  t: '椅子（朝东楼梯）', u: '椅子（朝西楼梯）', v: '门前台阶', w: '吊灯', x: '落地灯', y: '原木', z: '树叶',
  ridge: '屋脊压顶', eave: '檐口饰带', gable: '山墙三角', trim: '墙裙/腰线', shutter: '窗侧板', awning: '门头雨棚', path: '小径', water: '水面'
}

const styleSchema = z.enum(BUILD_STYLES)

export const generatorSchema = z.discriminatedUnion('generator', [
  z.object({
    generator: z.literal('cottage'),
    /** Exterior footprint, excluding the plinth lip and roof overhang. */
    width: z.number().int().min(5).max(48).default(9),
    depth: z.number().int().min(5).max(48).default(7),
    /** Kept for compatibility; the cottage preset is one furnished storey. */
    storeys: z.number().int().min(1).max(4).default(1),
    style: styleSchema.default('medieval'),
    roof: z.enum(['gable', 'hip', 'flat']).default('gable'),
    door: z.boolean().default(true),
    chimney: z.boolean().default(true)
  }).strict(),
  z.object({
    generator: z.literal('lodge'),
    width: z.number().int().min(9).max(28).default(13),
    depth: z.number().int().min(7).max(20).default(9),
    style: styleSchema.default('rustic'),
    chimney: z.boolean().default(true)
  }).strict(),
  z.object({
    generator: z.literal('pagoda'),
    /** Wall footprint width; tiers shrink by 4 cells each so this bounds the tier count. */
    width: z.number().int().min(9).max(33).default(13),
    tiers: z.number().int().min(2).max(5).default(3),
    style: styleSchema.default('eastern')
  }).strict(),
  z.object({
    generator: z.literal('bridge'),
    length: z.number().int().min(7).max(64).default(21),
    width: z.number().int().min(4).max(14).default(7),
    style: styleSchema.default('medieval'),
    lamps: z.boolean().default(true)
  }).strict(),
  z.object({
    generator: z.literal('manor'),
    style: styleSchema.default('medieval')
  }).strict(),
  z.object({
    generator: z.literal('terrain'),
    width: z.number().int().min(33).max(65).default(49),
    depth: z.number().int().min(33).max(65).default(49),
    seed: z.number().int().min(0).max(999).default(7)
  }).strict(),
  z.object({
    generator: z.literal('tower'),
    width: z.number().int().min(5).max(24).default(7),
    storeys: z.number().int().min(2).max(8).default(4),
    style: styleSchema.default('medieval')
  }).strict(),
  z.object({
    generator: z.literal('cone'),
    width: z.number().int().min(5).max(24).default(9),
    storeys: z.number().int().min(2).max(8).default(4),
    style: styleSchema.default('medieval')
  }).strict(),
  z.object({
    generator: z.literal('wall'),
    length: z.number().int().min(5).max(96).default(21),
    height: z.number().int().min(3).max(16).default(6),
    style: styleSchema.default('medieval'),
    gate: z.boolean().default(true)
  }).strict(),
  z.object({
    generator: z.literal('arch'),
    length: z.number().int().min(3).max(24).default(7),
    height: z.number().int().min(3).max(16).default(7),
    style: styleSchema.default('classic')
  }).strict(),
  z.object({
    generator: z.literal('roof'),
    width: z.number().int().min(3).max(48).default(9),
    depth: z.number().int().min(3).max(48).default(7),
    style: styleSchema.default('medieval'),
    roof: z.enum(['gable', 'hip', 'flat']).default('gable'),
    baseY: z.number().int().min(0).max(160).default(4)
  }).strict()
])

export type GeneratorRequest = z.infer<typeof generatorSchema>

const paletteFor = (style: BuildStyle): Record<string, string> => {
  const set = STYLES[style]
  return {
    a: set.plinth, b: set.wall, c: set.frame, d: set.roof, e: set.roofCap,
    f: set.floor, g: set.window, h: set.door, i: set.accent, j: set.chimney,
    k: 'oak_fence', l: 'oak_pressure_plate', m: 'red_bed[facing=south,part=foot]',
    n: 'chest[facing=south]', o: 'bookshelf', p: 'crafting_table', q: 'furnace[facing=south]',
    r: 'red_carpet', s: 'potted_poppy', t: 'oak_stairs[facing=east,half=bottom]',
    u: 'oak_stairs[facing=west,half=bottom]', v: 'stone_brick_stairs[facing=north,half=bottom]',
    w: 'lantern[hanging=true]', x: 'lantern[hanging=false]', y: 'oak_log[axis=y]',
    z: 'oak_leaves[persistent=true]',
    ridge: set.ridge, eave: set.eave, gable: set.gable, trim: set.trim, shutter: set.shutter, awning: set.awning, path: 'gravel', water: 'water[level=0]'
  }
}

const TERRAIN_PALETTE: Record<string, string> = {
  g: 'grass_block', d: 'dirt', s: 'stone', n: 'sand', w: 'water[level=0]',
  p: 'dirt_path', o: 'oak_log[axis=y]', l: 'oak_leaves[persistent=true]',
  r: 'poppy', y: 'dandelion'
}

const paletteForRequest = (request: GeneratorRequest): Record<string, string> =>
  request.generator === 'terrain' ? TERRAIN_PALETTE : paletteFor(request.style)

const box = (from: number[], to: number[], block: string, extra: Record<string, unknown> = {}): BuildOp =>
  ({ op: 'box', from, to, block, ...extra }) as BuildOp

const roofOp = (from: number[], to: number[], style: 'gable' | 'hip' | 'flat', extra: Record<string, unknown> = {}): BuildOp =>
  ({ op: 'roof', from, to, style, ridge: 'auto', block: 'd', ridgeBlock: 'ridge', eaveBlock: 'eave', endBlock: 'gable', overhang: 1, ...extra }) as BuildOp

/** A corner post: the vertical frame that breaks the plane at each corner. */
function cornerPosts(width: number, depth: number, y0: number, y1: number, inset: number): BuildOp[] {
  const x1 = width - 1 - inset, z1 = depth - 1 - inset
  return [
    box([inset, y0, inset], [inset, y1, inset], 'c'),
    box([x1, y0, inset], [x1, y1, inset], 'c'),
    box([inset, y0, z1], [inset, y1, z1], 'c'),
    box([x1, y0, z1], [x1, y1, z1], 'c')
  ]
}

type WindowOptions = { shutters?: boolean; skipFrontNearDoor?: number; mask?: string[]; trimBase?: boolean }
/**
 * Aligned 1×2 windows with a darker shutter column on each side. All openings on
 * one storey share the same bottom Y; positions step by 3 so wall bays have one
 * clear block between openings. Placed after walls but before frames/doors.
 */
function windows(width: number, depth: number, y: number, options: WindowOptions = {}): BuildOp[] {
  const ops: BuildOp[] = []
  const mask = options.mask ?? ['b']
  const add = (x: number, z: number, axis: 'x' | 'z') => {
    ops.push(box([x, y, z], [x, y + 1, z], 'g', { mask }))
    if (options.shutters) {
      if (axis === 'x') {
        ops.push(box([x - 1, y, z], [x - 1, y + 1, z], 'shutter', { mask }))
        ops.push(box([x + 1, y, z], [x + 1, y + 1, z], 'shutter', { mask }))
      } else {
        ops.push(box([x, y, z - 1], [x, y + 1, z - 1], 'shutter', { mask }))
        ops.push(box([x, y, z + 1], [x, y + 1, z + 1], 'shutter', { mask }))
      }
    }
  }
  const xs: number[] = []
  for (let x = 2; x <= width - 1; x += 3) {
    if (options.skipFrontNearDoor !== undefined && Math.abs(x - options.skipFrontNearDoor) <= 1) continue
    xs.push(x)
  }
  for (const x of xs) {
    add(x, depth, 'x')
    add(x, 1, 'x')
  }
  for (let z = 3; z <= depth - 2; z += 3) {
    add(width, z, 'z')
    add(1, z, 'z')
  }
  return ops
}

/**
 * Breaks the triangular gable end into timber-framed bands. Besides looking
 * deliberate, a horizontal member every 3 rows prevents a wide gable from
 * becoming one flat triangle of a single block (and the matching lint warning).
 */
function frameGableEnds(ops: BuildOp[], x0: number, x1: number, z0: number, z1: number, yStart: number, yTop: number, rise: number): void {
  for (let y = yStart; y <= yStart + rise; y += 3) {
    ops.push(box([x0, y, z0], [x0, y, z1], 'c', { mask: ['gable'] }))
    ops.push(box([x1, y, z0], [x1, y, z1], 'c', { mask: ['gable'] }))
  }
  const midZ = Math.floor((z0 + z1) / 2)
  ops.push(box([x0, yStart, midZ], [x0, yStart + rise, midZ], 'c', { mask: ['gable'] }))
  ops.push(box([x1, yStart, midZ], [x1, yStart + rise, midZ], 'c', { mask: ['gable'] }))
}

const weatherChance = (area: number) => area > 500 ? 0.03 : 0.1

function interiorFurnishing(ops: BuildOp[], width: number, depth: number, doorX: number, floorY = 2): void {
  const ix = (x: number) => Math.min(Math.max(x, 2), width - 1)
  const iz = (z: number) => Math.min(Math.max(z, 2), depth - 1)
  ops.push(box([2, floorY, iz(2)], [2, floorY, iz(2)], 'm'))
  ops.push(box([2, floorY, iz(depth - 1)], [2, floorY, iz(depth - 1)], 'n'))
  if (width >= 7) ops.push(box([ix(3), floorY, iz(depth - 1)], [ix(3), floorY, iz(depth - 1)], 'p'))
  if (width >= 8) ops.push(box([ix(4), floorY, iz(depth - 1)], [ix(4), floorY, iz(depth - 1)], 'q'))
  ops.push(box([width - 1, floorY, iz(2)], [width - 1, floorY, iz(2)], 'o'))
  const tx = Math.min(Math.max(doorX, 3), width - 2), tz = Math.min(depth - 1, Math.max(3, Math.floor(depth / 2)))
  ops.push(box([tx, floorY, tz], [tx, floorY, tz], 'k'))
  ops.push(box([tx, floorY + 1, tz], [tx, floorY + 1, tz], 'l'))
  ops.push(box([tx - 1, floorY, tz], [tx - 1, floorY, tz], 't'))
  ops.push(box([tx + 1, floorY, tz], [tx + 1, floorY, tz], 'u'))
  ops.push(box([tx, floorY + 2, Math.max(2, tz - 1)], [tx, floorY + 2, Math.max(2, tz - 1)], 'w'))
  // Doormat belongs on the threshold row, never on top of the table leg.
  ops.push(box([doorX, floorY, depth - 1], [doorX, floorY, depth - 1], 'r'))
  if (width >= 6) ops.push(box([Math.min(3, width - 2), floorY, 2], [Math.min(3, width - 2), floorY, 2], 's'))
}

function cottage(request: Extract<GeneratorRequest, { generator: 'cottage' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, depth, roof, door, chimney } = request
  const roofRise = roof === 'flat' ? 3 : Math.ceil((roof === 'hip' ? Math.min(width + 2, depth + 2) : depth + 2) / 2)
  const size: [number, number, number] = [width + 2, Math.max(16, 6 + roofRise + 2, chimney ? 12 : 0), depth + 3]
  const ops: BuildOp[] = []
  const doorX = Math.floor((width + 1) / 2)
  // Two-course stone plinth: full ground course plus a one-cell lip; the wooden
  // floor sits inside the lip, so the walls never press directly onto grass.
  ops.push(box([0, 0, 0], [width + 1, 0, depth + 1], 'a'))
  ops.push(box([0, 1, 0], [width + 1, 1, depth + 1], 'a', { walls: true }))
  ops.push(box([1, 1, 1], [width, 1, depth], 'f'))
  // Walls: one contrasting base course + two plank courses, leaving three clear
  // blocks between floor and ceiling. That avoids an unframed 4×3 flat panel.
  ops.push(box([1, 2, 1], [width, 4, depth], 'b', { walls: true }))
  ops.push(box([1, 2, 1], [width, 2, depth], 'trim', { walls: true }))
  ops.push(...cornerPosts(width + 2, depth + 2, 2, 4, 1))
  ops.push(...windows(width, depth, 3, { shutters: true, skipFrontNearDoor: door ? doorX : undefined }))
  if (door) {
    ops.push(box([doorX, 2, depth], [doorX, 2, depth], 'h'))
    // Timber posts frame the door and break the wall plane at the entrance.
    ops.push(box([doorX - 1, 2, depth], [doorX - 1, 4, depth], 'c'))
    ops.push(box([doorX + 1, 2, depth], [doorX + 1, 4, depth], 'c'))
    // A three-wide top stair projects one block as a small rain canopy.
    ops.push(box([doorX - 1, 4, depth + 1], [doorX + 1, 4, depth + 1], 'awning'))
    // Two stairs carry the body from ground level up onto the floor plate.
    ops.push(box([doorX, 1, depth + 1], [doorX, 1, depth + 1], 'v'))
    ops.push(box([doorX, 0, depth + 2], [doorX, 0, depth + 2], 'v'))
    // Free-standing lanterns sit on the plinth lip on both sides of the entrance.
    for (const lx of [doorX - 2, doorX + 2]) if (lx >= 0 && lx <= width + 1) ops.push(box([lx, 2, depth + 1], [lx, 2, depth + 1], 'x'))
  }
  // Eave plate: contrasting fascia ring + timber ceiling, a solid bed for the roof.
  ops.push(box([0, 5, 0], [width + 1, 5, depth + 1], 'e'))
  ops.push(box([1, 5, 1], [width, 5, depth], 'f'))
  ops.push(roofOp([0, 5, 0], [width + 1, 5, depth + 1], roof, { parapet: roof === 'flat' ? 2 : 0 }))
  if (roof === 'gable') frameGableEnds(ops, 0, width + 1, 0, depth + 1, 6, 5 + roofRise, roofRise)
  if (chimney) {
    const cx = Math.min(2, width - 1), cz = Math.min(2, depth - 1)
    ops.push(box([cx, 6, cz], [cx, 10, cz], 'j'))
    ops.push(box([cx - 1, 10, cz - 1], [cx + 1, 10, cz + 1], 'i'))
  }
  interiorFurnishing(ops, width, depth, doorX)
  // Weathering stays on the ground course; walls and roof keep deliberate contrast.
  ops.push({ op: 'replace', from: [0, 0, 0], to: [width + 1, 0, depth + 1], match: ['a'], block: 'i', chance: weatherChance(width * depth) } as BuildOp)
  return { size, ops }
}

function lodge(request: Extract<GeneratorRequest, { generator: 'lodge' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, depth, chimney } = request
  const doorX = Math.floor((width + 1) / 2)
  const half = Math.max(2, Math.min(4, Math.floor(width / 8)))
  const x0 = doorX - half - 1, x1 = doorX + half + 1
  const roofRise = Math.ceil((depth + 2) / 2), crossRise = Math.ceil((x1 - x0 + 3) / 2)
  const size: [number, number, number] = [width + 2, Math.max(16, 6 + Math.max(roofRise, crossRise + 1) + 2, chimney ? 14 : 0), depth + 6]
  const ops: BuildOp[] = []
  ops.push(box([0, 0, 0], [width + 1, 0, depth + 1], 'a'))
  ops.push(box([0, 1, 0], [width + 1, 1, depth + 1], 'a', { walls: true }))
  ops.push(box([1, 1, 1], [width, 1, depth], 'f'))
  ops.push(box([1, 2, 1], [width, 4, depth], 'b', { walls: true }))
  ops.push(box([1, 2, 1], [width, 2, depth], 'trim', { walls: true }))
  ops.push(...cornerPosts(width + 2, depth + 2, 2, 4, 1))
  ops.push(...windows(width, depth, 3, { shutters: true, skipFrontNearDoor: doorX }))
  ops.push(box([doorX, 2, depth], [doorX, 2, depth], 'h'))
  ops.push(box([doorX - 1, 2, depth], [doorX - 1, 4, depth], 'c'))
  ops.push(box([doorX + 1, 2, depth], [doorX + 1, 4, depth], 'c'))
  // Full-width main roof, ridge along X.
  ops.push(box([0, 5, 0], [width + 1, 5, depth + 1], 'e'))
  ops.push(box([1, 5, 1], [width, 5, depth], 'f'))
  ops.push(roofOp([0, 5, 0], [width + 1, 5, depth + 1], 'gable', { ridge: 'x' }))
  frameGableEnds(ops, 0, width + 1, 0, depth + 1, 6, 5 + roofRise, roofRise)
  // Cross gable over the entrance: a second, lower ridge along Z breaks the long
  // roofline and gives the front a readable silhouette from the approach path.
  const crossZ0 = Math.max(0, depth - 3)
  ops.push(roofOp([x0, 5, crossZ0], [x1, 5, depth + 3], 'gable', { ridge: 'z' }))
  ops.push(box([x0, 5, crossZ0], [x1, 5, depth + 3], 'e'))
  // Porch deck sits on its own stone apron, supported by two heavy timber posts.
  ops.push(box([x0, 0, depth + 1], [x1, 0, depth + 3], 'a'))
  ops.push(box([x0, 1, depth + 1], [x1, 1, depth + 3], 'f'))
  for (const px of [x0, x1]) ops.push(box([px, 2, depth + 3], [px, 4, depth + 3], 'c'))
  ops.push(box([x0, 4, depth + 3], [x1, 4, depth + 3], 'trim'))
  // Two stone steps carry the deck down to the plot floor.
  ops.push(box([doorX, 1, depth + 3], [doorX, 1, depth + 3], 'v'))
  ops.push(box([doorX, 0, depth + 4], [doorX, 0, depth + 4], 'v'))
  // Porch lanterns beside the doorway + benches along the front rail.
  for (const lx of [x0 + 1, x1 - 1]) ops.push(box([lx, 2, depth + 1], [lx, 2, depth + 1], 'x'))
  ops.push(box([x0 + 1, 2, depth + 2], [x0 + 2, 2, depth + 2], 'shutter'))
  ops.push(box([x1 - 2, 2, depth + 2], [x1 - 1, 2, depth + 2], 'shutter'))
  if (chimney) {
    const cx = Math.min(2, width - 1), cz = Math.min(2, depth - 1)
    ops.push(box([cx, 6, cz], [cx, 11, cz], 'j'))
    ops.push(box([cx - 1, 11, cz - 1], [cx + 1, 11, cz + 1], 'i'))
  }
  // Interior: shared furnishing helper, plus a long table for the lodge hall.
  interiorFurnishing(ops, width, depth, doorX)
  ops.push({ op: 'replace', from: [0, 0, 0], to: [width + 1, 0, depth + 3], match: ['a'], block: 'i', chance: weatherChance(width * depth) } as BuildOp)
  return { size, ops }
}

function pagoda(request: Extract<GeneratorRequest, { generator: 'pagoda' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, style } = request
  const span0 = width + 2
  const maxTiers = Math.floor((width - 3) / 4) + 1
  const tiers = Math.max(2, Math.min(request.tiers, maxTiers))
  const ops: BuildOp[] = []
  // Compute storey heights first so the plot height is exact.
  let floorY = 1, maxY = 0
  const tierInfo: Array<{ inset: number; holes: number; wallBottom: number; wallTop: number; roofBase: number; span: number; roofTop: number }> = []
  for (let tier = 0; tier < tiers; tier += 1) {
    const inset = 1 + 2 * tier, holes = inset - 1
    const wallBottom = floorY + 1, wallTop = floorY + 4, roofBase = wallTop
    const span = width + 2 - 4 * tier
    const roofTop = roofBase + Math.ceil(span / 2)
    tierInfo.push({ inset, holes, wallBottom, wallTop, roofBase, span, roofTop })
    floorY = roofTop
    maxY = roofTop
  }
  const height = maxY + 5
  // One extra front row holds the lower entrance step outside the plinth.
  const size: [number, number, number] = [width + 2, height, width + 3]
  // Base plinth + floor.
  ops.push(box([0, 0, 0], [width + 1, 0, width + 1], 'a'))
  ops.push(box([0, 1, 0], [width + 1, 1, width + 1], 'a', { walls: true }))
  ops.push(box([1, 1, 1], [width, 1, width], 'f'))
  const mid = Math.floor((width + 1) / 2)
  for (let tier = 0; tier < tiers; tier += 1) {
    const info = tierInfo[tier]
    const x0 = info.inset, x1 = width + 1 - info.inset
    if (tier > 0) {
      // Balcony slab at the top of the lower roof: the roof peak overlaps its
      // centre, so the next storey is structurally connected and visually sits on it.
      const floor = tierInfo[tier - 1].roofTop
      ops.push(box([x0 - 1, floor, x0 - 1], [x1 + 1, floor, x1 + 1], 'e'))
    }
    ops.push(box([x0, info.wallBottom, x0], [x1, info.wallTop, x1], 'b', { walls: true }))
    ops.push(box([x0, info.wallBottom, x0], [x1, info.wallBottom, x1], 'trim', { walls: true }))
    // Corner posts break each storey's four faces into framed bays.
    for (const [px, pz] of [[x0, x0], [x1, x0], [x0, x1], [x1, x1]] as const) ops.push(box([px, info.wallBottom, pz], [px, info.wallTop, pz], 'c'))
    // One aligned window pair per face, cut after frames so it sits in the bay.
    if (x1 - x0 >= 3) {
      ops.push(box([mid, info.wallBottom + 1, x1], [mid, info.wallBottom + 2, x1], 'g', { mask: ['b'] }))
      ops.push(box([mid, info.wallBottom + 1, x0], [mid, info.wallBottom + 2, x0], 'g', { mask: ['b'] }))
      ops.push(box([x1, info.wallBottom + 1, mid], [x1, info.wallBottom + 2, mid], 'g', { mask: ['b'] }))
      ops.push(box([x0, info.wallBottom + 1, mid], [x0, info.wallBottom + 2, mid], 'g', { mask: ['b'] }))
    }
    if (tier === 0) {
      ops.push(box([mid, 2, x1], [mid, 2, x1], 'h'))
      ops.push(box([mid, 1, x1 + 1], [mid, 1, x1 + 1], 'v'))
      ops.push(box([mid, 0, x1 + 2], [mid, 0, x1 + 2], 'v'))
      ops.push(box([mid - 1, 2, x1], [mid - 1, 4, x1], 'c'))
      ops.push(box([mid + 1, 2, x1], [mid + 1, 4, x1], 'c'))
      ops.push(box([mid - 1, 4, x1 + 1], [mid + 1, 4, x1 + 1], 'awning'))
      for (const lx of [mid - 2, mid + 2]) if (lx >= 0 && lx <= width + 1) ops.push(box([lx, 2, x1 + 1], [lx, 2, x1 + 1], 'x'))
    }
    // Fascia plate one block outside the walls: the roof ring rests on it and the
    // overhang casts a real shadow onto the storey below.
    ops.push(box([x0 - 1, info.wallTop, x0 - 1], [x1 + 1, info.wallTop, x1 + 1], 'e'))
    // Hip roof: eave + ridge bands, deep overhang; the first roof uses the full plinth.
    ops.push(roofOp([x0, info.roofBase, x0], [x1, info.roofBase, x1], 'hip', { overhang: 1 }))
    // Upturned eave corners: one accent block above each outer eave corner.
    const ex0 = Math.max(0, x0 - 1), ex1 = Math.min(width + 1, x1 + 1)
    for (const [px, pz] of [[ex0, ex0], [ex1, ex0], [ex0, ex1], [ex1, ex1]] as const) ops.push(box([px, info.roofBase + 2, pz], [px, info.roofBase + 2, pz], 'i'))
  }
  // Finial spire above the last roof peak (connected straight down into the roof).
  const topY = tierInfo[tiers - 1].roofTop
  ops.push(box([mid, topY + 1, mid], [mid, topY + 3, mid], 'ridge'))
  ops.push(box([mid - 1, topY + 2, mid], [mid + 1, topY + 2, mid], 'e'))
  ops.push(box([mid, topY + 2, mid - 1], [mid, topY + 2, mid + 1], 'e'))
  ops.push(box([mid, topY + 4, mid], [mid, topY + 4, mid], 'i'))
  ops.push({ op: 'replace', from: [0, 0, 0], to: [width + 1, 0, width + 1], match: ['a'], block: 'i', chance: weatherChance(width * width) } as BuildOp)
  return { size, ops }
}

function bridge(request: Extract<GeneratorRequest, { generator: 'bridge' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { length, width, lamps } = request
  const size: [number, number, number] = [length, 10, width]
  const ops: BuildOp[] = []
  const deckY = 4
  const center = (length - 1) / 2
  const half = length / 2 - 1
  const maxOpen = Math.min(3, Math.max(1, Math.floor(width / 3)))
  // Piers + masonry above the curved barrel opening. Filling from the opening
  // curve up to the deck makes a true arch, not a flat slab on two pillars.
  for (let x = 0; x < length; x += 1) {
    const ratio = Math.max(0, Math.min(1, Math.abs(x - center) / Math.max(1, half)))
    const open = Math.round(Math.sqrt(Math.max(0, 1 - ratio * ratio)) * maxOpen)
    if (x < 2 || x > length - 3) ops.push(box([x, 0, 0], [x, 3, width - 1], 'b'))
    else if (open < maxOpen) {
      const fillTop = deckY - 1
      const fillBottom = Math.min(fillTop, deckY - open - 1)
      if (fillBottom <= fillTop) ops.push(box([x, Math.max(0, fillBottom), 0], [x, fillTop, width - 1], 'b'))
      // Arch ring accent at the opening edge, one course thick.
      if (fillBottom > 0) ops.push(box([x, fillBottom, 0], [x, fillBottom, width - 1], 'i'))
    }
  }
  // Deck spans the whole length and overlaps both abutments.
  ops.push(box([0, deckY, 0], [length - 1, deckY, width - 1], 'e'))
  ops.push(box([2, deckY, 0], [length - 3, deckY, 0], 'trim'))
  ops.push(box([2, deckY, width - 1], [length - 3, deckY, width - 1], 'trim'))
  // Parapets + posts; alternating rails keep the bridge readable from a distance.
  ops.push(box([0, deckY + 1, 0], [length - 1, deckY + 1, 0], 'trim'))
  ops.push(box([0, deckY + 1, width - 1], [length - 1, deckY + 1, width - 1], 'trim'))
  for (let x = 0; x < length; x += 4) {
    for (const z of [0, width - 1]) {
      ops.push(box([x, deckY + 2, z], [x, deckY + 3, z], 'c'))
      if (lamps && x > 0 && x < length - 1) ops.push(box([x, deckY + 4, z], [x, deckY + 4, z], 'x'))
    }
  }
  return { size, ops }
}

function tower(request: Extract<GeneratorRequest, { generator: 'tower' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, storeys } = request
  const wallTop = 1 + storeys * 4
  const size: [number, number, number] = [width + 2, wallTop + 7, width + 3]
  const ops: BuildOp[] = []
  ops.push(box([0, 0, 0], [width + 1, 0, width + 1], 'a'))
  ops.push(box([0, 1, 0], [width + 1, 1, width + 1], 'a', { walls: true }))
  ops.push(box([1, 1, 1], [width, 1, width], 'f'))
  ops.push(box([1, 2, 1], [width, wallTop, width], 'b', { walls: true }))
  ops.push(box([1, 2, 1], [width, 2, width], 'trim', { walls: true }))
  ops.push(...cornerPosts(width + 2, width + 2, 2, wallTop, 1))
  const mid = 1 + Math.floor(width / 2)
  for (let storey = 1; storey < storeys; storey += 1) {
    const y = 2 + storey * 4
    ops.push(box([1, y, 1], [width, y, width], 'trim', { walls: true }))
  }
  // Wide faces get a mid-storey string course so each bay stays below a 3-high panel.
  if (width >= 9) {
    for (let storey = 0; storey < storeys; storey += 1) {
      const y = 2 + storey * 4 + 2
      ops.push(box([1, y, 1], [width, y, width], 'trim', { walls: true }))
    }
  }
  // A pilaster down the middle of each face: a bare 7-wide face reads as a tube.
  if (width >= 5) {
    for (let storey = 0; storey < storeys; storey += 1) {
      const y0 = 2 + storey * 4 + 1, y1 = y0 + 2
      ops.push(box([mid, y0, width], [mid, y1, width], 'c'))
      ops.push(box([mid, y0, 1], [mid, y1, 1], 'c'))
      ops.push(box([width, y0, mid], [width, y1, mid], 'c'))
      ops.push(box([1, y0, mid], [1, y1, mid], 'c'))
    }
  }
  // Aligned arrow slits on either side of the central pilaster, one band per storey.
  if (width >= 5) {
    const slits = [2, width - 1]
    for (let storey = 0; storey < storeys; storey += 1) {
      const y = 2 + storey * 4 + 1
      for (const x of slits) {
        if (x === mid) continue
        ops.push(box([x, y, width], [x, y + 1, width], 'g', { mask: ['b', 'trim'] }))
        ops.push(box([x, y, 1], [x, y + 1, 1], 'g', { mask: ['b', 'trim'] }))
      }
      if (storey % 2 === 0) for (const z of slits) {
        if (z === mid) continue
        ops.push(box([width, y, z], [width, y + 1, z], 'g', { mask: ['b', 'trim'] }))
        ops.push(box([1, y, z], [1, y + 1, z], 'g', { mask: ['b', 'trim'] }))
      }
    }
  }
  // Door at the base + two-step approach.
  ops.push(box([mid, 2, width], [mid, 2, width], 'h'))
  ops.push(box([mid - 1, 2, width], [mid - 1, 4, width], 'c'))
  ops.push(box([mid + 1, 2, width], [mid + 1, 4, width], 'c'))
  ops.push(box([mid, 1, width + 1], [mid, 1, width + 1], 'v'))
  ops.push(box([mid, 0, width + 2], [mid, 0, width + 2], 'v'))
  // Roof terrace: fascia ring + roof deck, then a two-high crenellated parapet.
  ops.push(box([0, wallTop, 0], [width + 1, wallTop, width + 1], 'e'))
  ops.push(box([1, wallTop, 1], [width, wallTop, width], 'f'))
  ops.push({ op: 'roof', from: [0, wallTop, 0], to: [width + 1, wallTop, width + 1], style: 'flat', block: 'e', ridgeBlock: 'ridge', eaveBlock: 'eave', overhang: 0, parapet: 2 } as BuildOp)
  // Contrasting parapet band: keeps the open terrace from reading as one thick slab.
  ops.push(box([0, wallTop + 2, 0], [width + 1, wallTop + 3, width + 1], 'ridge', { walls: true }))
  // Merlons on every other cell of the four parapet edges.
  for (let x = 0; x <= width + 1; x += 2) {
    ops.push(box([x, wallTop + 4, 0], [x, wallTop + 4, 0], 'i'))
    ops.push(box([x, wallTop + 4, width + 1], [x, wallTop + 4, width + 1], 'i'))
  }
  for (let z = 1; z <= width; z += 2) {
    ops.push(box([0, wallTop + 4, z], [0, wallTop + 4, z], 'i'))
    ops.push(box([width + 1, wallTop + 4, z], [width + 1, wallTop + 4, z], 'i'))
  }
  ops.push({ op: 'replace', from: [0, 0, 0], to: [width + 1, 0, width + 1], match: ['a'], block: 'i', chance: weatherChance(width * width) } as BuildOp)
  return { size, ops }
}

function cone(request: Extract<GeneratorRequest, { generator: 'cone' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { width, storeys } = request
  const radius = Math.max(2, Math.floor(width / 2))
  const size: [number, number, number] = [radius * 2 + 3, 4 + storeys * 4 + radius + 3, radius * 2 + 3]
  const center = [radius + 1, radius + 1]
  const ops: BuildOp[] = []
  const wallTop = 2 + storeys * 4 - 1
  ops.push({ op: 'cylinder', center, y0: 0, y1: 1, radius: radius + 0.5, block: 'a' } as BuildOp)
  ops.push({ op: 'cylinder', center, y0: 2, y1: wallTop, radius: radius + 0.5, block: 'b', hollow: true } as BuildOp)
  // Storey belt courses give the round wall a readable horizontal rhythm.
  for (let storey = 1; storey < storeys; storey += 1) {
    ops.push({ op: 'cylinder', center, y0: 2 + storey * 4, y1: 2 + storey * 4, radius: radius + 0.6, block: 'trim', hollow: true } as BuildOp)
  }
  for (let step = 0; step < 4; step += 1) {
    const angle = (Math.PI / 2) * step
    const bx = Math.round(center[0] + Math.cos(angle) * radius)
    const bz = Math.round(center[1] + Math.sin(angle) * radius)
    ops.push(box([bx, 2, bz], [bx, wallTop, bz], 'c'))
  }
  // Diagonal slits, one band per storey; the opposite diagonal alternates.
  for (let storey = 0; storey < storeys; storey += 1) {
    const y = 2 + storey * 4 + 1
    const angles = storey % 2 === 0 ? [Math.PI / 4, 3 * Math.PI / 4, 5 * Math.PI / 4, 7 * Math.PI / 4] : [Math.PI / 4, 7 * Math.PI / 4]
    for (const angle of angles) {
      const wx = Math.round(center[0] + Math.cos(angle) * (radius + 0.2))
      const wz = Math.round(center[1] + Math.sin(angle) * (radius + 0.2))
      ops.push(box([wx, y, wz], [wx, y + 1, wz], 'g', { mask: ['b'] }))
    }
  }
  // Eave ring, then a cone with alternating tile/eave bands and a ridge tip.
  ops.push({ op: 'cylinder', center, y0: wallTop + 1, y1: wallTop + 1, radius: radius + 1.5, block: 'e' } as BuildOp)
  for (let level = 0; level <= radius; level += 1) {
    const y = wallTop + 2 + level
    const levelRadius = radius + 1 - level
    if (levelRadius < 0.5) break
    ops.push({ op: 'cylinder', center, y0: y, y1: y, radius: levelRadius, block: level === radius - 1 ? 'ridge' : 'd' } as BuildOp)
  }
  const tipY = wallTop + 2 + radius
  ops.push(box([center[0], tipY, center[1]], [center[0], tipY + 1, center[1]], 'ridge'))
  return { size, ops }
}

function wall(request: Extract<GeneratorRequest, { generator: 'wall' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { length, height, gate } = request
  const size: [number, number, number] = [length, height + 4, 4]
  const ops: BuildOp[] = []
  const bodyTop = height - 1
  ops.push(box([0, 0, 0], [length - 1, 0, 3], 'a'))
  ops.push(box([0, 1, 1], [length - 1, bodyTop, 2], 'b'))
  ops.push(box([0, 1, 1], [length - 1, 1, 2], 'trim'))
  // Buttresses every 5 blocks break the long curtain face and carry the walkway.
  for (let x = 2; x < length - 1; x += 5) {
    ops.push(box([x, 0, 0], [x, bodyTop, 0], 'c'))
    ops.push(box([x, 0, 3], [x, bodyTop, 3], 'c'))
    ops.push(box([x, 2, 0], [x, Math.min(bodyTop, 3), 0], 'trim'))
    ops.push(box([x, 2, 3], [x, Math.min(bodyTop, 3), 3], 'trim'))
  }
  // Horizontal string courses split tall walls into human-scale panels.
  for (let y = 5; y <= height - 3; y += 4) ops.push(box([0, y, 1], [length - 1, y, 2], 'trim'))
  // Aligned arrow slits in the bays between buttresses (two courses high).
  if (height >= 5) {
    for (let x = 4; x < length - 2; x += 5) {
      ops.push(box([x, height - 3, 1], [x, height - 2, 2], 'g', { mask: ['b'] }))
    }
  }
  ops.push(box([0, height, 1], [length - 1, height, 2], 'f'))
  // Crenellations alternate, with lanterns on every second merlon.
  for (let x = 0; x < length; x += 2) {
    ops.push(box([x, height + 1, 1], [x, height + 1, 2], 'i'))
    ops.push(box([x, height + 1, 0], [x, height + 1, 0], 'i'))
    ops.push(box([x, height + 1, 3], [x, height + 1, 3], 'i'))
  }
  if (gate) {
    const center = Math.floor(length / 2)
    const half = Math.min(2, Math.floor(length / 4))
    const gateTop = Math.min(height - 2, 3)
    ops.push({ op: 'carve', from: [center - half, 1, 0], to: [center + half, gateTop, 3] } as BuildOp)
    // Gate jambs + raised arch band + threshold step.
    ops.push(box([center - half - 1, 1, 0], [center - half - 1, gateTop, 3], 'c'))
    ops.push(box([center + half + 1, 1, 0], [center + half + 1, gateTop, 3], 'c'))
    ops.push(box([center - half - 1, gateTop + 1, 0], [center + half + 1, gateTop + 1, 3], 'i'))
    ops.push(box([center - half - 1, gateTop + 2, 0], [center - half - 1, gateTop + 2, 3], 'i'))
    ops.push(box([center + half + 1, gateTop + 2, 0], [center + half + 1, gateTop + 2, 3], 'i'))
    // Ensure a solid plinth under the gate lanterns even when the centre is odd.
    ops.push(box([center, height + 1, 0], [center, height + 1, 0], 'i'))
    ops.push(box([center, height + 1, 3], [center, height + 1, 3], 'i'))
    ops.push(box([center, height + 2, 0], [center, height + 2, 0], 'x'))
    ops.push(box([center, height + 2, 3], [center, height + 2, 3], 'x'))
  }
  return { size, ops }
}

function arch(request: Extract<GeneratorRequest, { generator: 'arch' }>): { size: [number, number, number]; ops: BuildOp[] } {
  const { length, height } = request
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
  ops.push(box([0, 1, 0], [length + 1, 1, 2], 'a'))
  for (let x = 0; x <= length + 1; x += 1) {
    const insideOpening = x >= pier && x <= length + 1 - pier
    const ceiling = insideOpening ? openingTop(x) : 0
    for (let y = 1; y <= height + 1; y += 1) {
      if (y <= ceiling) continue
      const accent = !insideOpening || y > springY
      ops.push(box([x, y, 0], [x, y, 2], accent ? 'i' : 'b'))
    }
  }
  // Pier plinth blocks and a contrasting keystone make the springing points legible.
  for (const px of [0, pier - 1, length + 2 - pier, length + 1]) {
    if (px < 0 || px > length + 1) continue
    ops.push(box([px, 2, 0], [px, 2, 2], 'trim'))
  }
  const crownX = Math.floor(centerX)
  const keystoneY = Math.min(height + 1, openingTop(crownX) + 1)
  ops.push(box([crownX, keystoneY, 0], [crownX, keystoneY, 2], 'e'))
  ops.push(box([crownX, keystoneY + 1, 0], [crownX, Math.min(height + 2, keystoneY + 1), 0], 'ridge'))
  ops.push(box([crownX, keystoneY + 1, 2], [crownX, Math.min(height + 2, keystoneY + 1), 2], 'ridge'))
  return { size, ops }
}

function manorHouse(ops: BuildOp[], ox: number, oz: number, w: number, d: number, opts: { chimney?: boolean } = {}) {
  const doorX = ox + Math.floor((w + 1) / 2)
  const x0 = ox + 1, x1 = ox + w, zS = oz + d, zN = oz + 1
  ops.push(box([ox, 0, oz], [ox + w + 1, 0, oz + d + 1], 'a'))
  ops.push(box([ox, 1, oz], [ox + w + 1, 1, oz + d + 1], 'a', { walls: true }))
  ops.push(box([x0, 1, oz + 1], [x1, 1, oz + d], 'f'))
  ops.push(box([x0, 2, oz + 1], [x1, 4, oz + d], 'b', { walls: true }))
  ops.push(box([x0, 2, oz + 1], [x1, 2, oz + d], 'trim', { walls: true }))
  for (const [px, pz] of [[x0, zN], [x1, zN], [x0, zS], [x1, zS]]) ops.push(box([px, 2, pz], [px, 4, pz], 'c'))
  ops.push(box([doorX, 2, zS], [doorX, 2, zS], 'h'))
  ops.push(box([doorX - 1, 2, zS], [doorX - 1, 4, zS], 'c'))
  ops.push(box([doorX + 1, 2, zS], [doorX + 1, 4, zS], 'c'))
  for (let x = x0 + 1; x <= x1 - 1; x += 3) {
    if (Math.abs(x - doorX) <= 1) continue
    ops.push(box([x, 3, zS], [x, 4, zS], 'g', { mask: ['b'] }))
    ops.push(box([x, 3, zN], [x, 4, zN], 'g', { mask: ['b'] }))
    ops.push(box([x - 1, 3, zS], [x - 1, 4, zS], 'shutter', { mask: ['b'] }))
    ops.push(box([x + 1, 3, zS], [x + 1, 4, zS], 'shutter', { mask: ['b'] }))
  }
  for (let z = oz + 3; z <= oz + d - 2; z += 3) {
    ops.push(box([x0, 3, z], [x0, 4, z], 'g', { mask: ['b'] }))
    ops.push(box([x1, 3, z], [x1, 4, z], 'g', { mask: ['b'] }))
  }
  ops.push(box([ox, 5, oz], [ox + w + 1, 5, oz + d + 1], 'e'))
  ops.push(box([ox, 5, oz + 1], [ox + w, 5, oz + d], 'f'))
  ops.push(roofOp([ox, 5, oz], [ox + w + 1, 5, oz + d + 1], 'gable'))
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
  if (doorX + 1 <= x1 - 1) ops.push(box([doorX + 1, 2, tz], [doorX + 1, 2, tz], 'u'))
  ops.push(box([doorX, 4, iz(tz - 1)], [doorX, 4, iz(tz - 1)], 'w'))
  ops.push(box([doorX, 2, oz + d - 1], [doorX, 2, oz + d - 1], 'r'))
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
  ops.push(box([22, 0, 14], [24, 0, D - 2], 'path'))
  ops.push(box([0, 0, 34], [W - 1, 0, 36], 'path'))
  // Ground ornament around the courtyard approach.
  ops.push(box([0, 1, 34], [W - 1, 1, 36], 'path'))
  manorHouse(ops, 14, 2, 15, 9, { chimney: true })
  manorHouse(ops, 2, 20, 9, 9)
  manorHouse(ops, 34, 20, 9, 9)
  // Front gate wall and lantern posts.
  ops.push(box([0, 1, D - 1], [19, 2, D - 1], 'a'))
  ops.push(box([27, 1, D - 1], [W - 1, 2, D - 1], 'a'))
  ops.push(box([20, 1, D - 1], [20, 3, D - 1], 'c'))
  ops.push(box([26, 1, D - 1], [26, 3, D - 1], 'c'))
  ops.push(box([20, 4, D - 1], [20, 4, D - 1], 'x'))
  ops.push(box([26, 4, D - 1], [26, 4, D - 1], 'x'))
  // Courtyard well: stone platform, water basin, corner posts and a small cap.
  ops.push(box([22, 1, 25], [24, 1, 27], 'a'))
  ops.push(box([23, 1, 26], [23, 1, 26], 'water'))
  ops.push(box([22, 1, 25], [24, 1, 25], 'i'))
  ops.push(box([22, 1, 27], [24, 1, 27], 'i'))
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
  const leaves: Array<{ pos: number[]; block: string }> = []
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
    const leaves: Array<{ pos: number[]; block: string }> = []
    for (let dy = -1; dy <= 2; dy += 1) for (let dz = -2; dz <= 2; dz += 1) for (let dx = -2; dx <= 2; dx += 1) {
      if (dx * dx + dy * dy + dz * dz > 6.5) continue
      leaves.push({ pos: [x + dx, base + 4 + dy, z + dz], block: 'l' })
    }
    ops.push({ op: 'blocks', mask: 'air', blocks: leaves } as BuildOp)
  }
  const flowers: Array<{ pos: number[]; block: string }> = []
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
  const size: [number, number, number] = [width + 2, Math.min(192, baseY + Math.max(width, depth) + 4), depth + 2]
  const ops: BuildOp[] = []
  ops.push(box([0, baseY, 0], [width + 1, baseY, depth + 1], 'e'))
  ops.push(roofOp([0, baseY, 0], [width + 1, baseY, depth + 1], roof, { parapet: roof === 'flat' ? 2 : 0 }))
  if (roof === 'flat') ops.push(box([0, baseY + 4, 0], [width + 1, baseY + 4, depth + 1], 'ridge', { walls: true }))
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
    case 'lodge': body = lodge(request); break
    case 'pagoda':
      body = pagoda(request)
      break
    case 'bridge': body = bridge(request); break
    case 'manor': body = manor(); break
    case 'terrain': body = terrain(request); break
    case 'tower': body = tower(request); break
    case 'cone': body = cone(request); break
    case 'wall': body = wall(request); break
    case 'arch': body = arch(request); break
    case 'roof': body = roofOnly(request); break
  }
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
