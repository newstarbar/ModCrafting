import { z } from 'zod'

/**
 * BuildSpec: the compact, deterministic language an Agent writes to describe a
 * Minecraft structure.
 *
 * Why this exists: before it, the only way to put blocks into the studio plot was
 * `setblock`/`fill` through the Observer, which is both slow and explicitly
 * forbidden by the agent packs. The studio could open a blank plot but nothing
 * could fill it, so every AI-authored build was a handful of boxes.
 *
 * Design rules, same as `voxel-dsl.ts`:
 *  - Pure module. No Node APIs, so the Node compiler and the browser share it.
 *  - Zod-strict: unknown keys are errors, not silently ignored.
 *  - Deterministic: the same spec always evaluates to the same blocks.
 *
 * Coordinates: `y = 0` is the bottom layer. The front of a build faces south (+Z),
 * which matches the vanilla structure convention and how the studio applies plots.
 */

export const buildLimits = {
  /** Per-axis limit of the in-game studio plot. */
  maxAxis: 192,
  /** Volume limit of the studio plot (4,000,000 blocks). */
  maxVolume: 4_000_000,
  maxPalette: 64,
  maxOps: 256,
  maxLayers: 192,
  maxBytes: 2_000_000,
  /** Blocks written per structure; the studio rejects more than its volume anyway. */
  maxBlocks: 4_000_000
} as const

export type BuildIssue = { path: string; message: string; expected?: string }

// ---------------------------------------------------------------------------
// Block states
// ---------------------------------------------------------------------------

export type BlockState = { readonly id: string; readonly properties: Readonly<Record<string, string>> }

const BLOCK_ID = /^[a-z0-9_.-]+:[a-z0-9_/.-]+$/
const BLOCK_STATE = /^([a-z0-9_.-]+:[a-z0-9_/.-]+)(?:\[([a-z0-9_]+=[a-z0-9_]+(?:,[a-z0-9_]+=[a-z0-9_]+)*)\])?$/

/** `oak_stairs[facing=north,half=top]` and `minecraft:oak_stairs` are both accepted. */
export function parseBlockState(text: string, namespace = 'minecraft'): BlockState | null {
  const trimmed = text.trim()
  const qualified = trimmed.includes(':') ? trimmed : `${namespace}:${trimmed}`
  const match = BLOCK_STATE.exec(qualified)
  if (!match) return null
  const properties: Record<string, string> = {}
  if (match[2]) {
    for (const pair of match[2].split(',')) {
      const [key, value] = pair.split('=')
      if (properties[key] !== undefined) return null
      properties[key] = value
    }
  }
  return { id: match[1], properties }
}

/** Canonical text: namespace always present, properties sorted, so equal states compare equal. */
export function formatBlockState(state: BlockState): string {
  const keys = Object.keys(state.properties).sort()
  if (!keys.length) return state.id
  return `${state.id}[${keys.map(key => `${key}=${state.properties[key]}`).join(',')}]`
}

export function blockIdOf(state: BlockState): string {
  return state.id.includes(':') ? state.id : `minecraft:${state.id}`
}

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const symbol = z.string().regex(/^[a-z][a-z0-9_]{0,7}$/, '调色板符号必须是小写字母开头、最多 8 位小写字母/数字/下划线')
const singleSymbol = z.string().regex(/^[a-z]$/, 'layers 只能使用单字符调色板符号')
const blockRef = z.string().min(1).max(200)
const point = z.array(z.number().int().min(0).max(buildLimits.maxAxis - 1)).length(3)
const pointAny = z.array(z.number().int().min(-64).max(buildLimits.maxAxis + 63)).length(3)
const mask = z.union([z.enum(['air', 'solid']), z.array(symbol).min(1)])

const common = {
  /** Restricts where the op may write: only into air, only over solid blocks, or only over these symbols. */
  mask: mask.optional()
}

export const buildOpSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('box'),
    ...common,
    from: point,
    to: point,
    block: symbol,
    /** Only the six-sided shell. */
    hollow: z.boolean().optional(),
    /** Only the four vertical sides (no floor/ceiling). */
    walls: z.boolean().optional(),
    /** With hollow/walls, also fill the inside with this (e.g. `air` to carve out). */
    inner: symbol.optional()
  }).strict(),
  z.object({
    op: z.literal('line'),
    ...common,
    from: point.optional(),
    to: point.optional(),
    points: z.array(point).min(2).max(64).optional(),
    block: symbol,
    /** Brush radius in blocks; 0 = single-block line. */
    radius: z.number().nonnegative().max(8).optional()
  }).strict(),
  z.object({
    op: z.literal('cylinder'),
    ...common,
    /** Horizontal centre and vertical extent. */
    center: z.array(z.number().int().min(0).max(buildLimits.maxAxis - 1)).length(2),
    y0: z.number().int().min(0).max(buildLimits.maxAxis - 1),
    y1: z.number().int().min(0).max(buildLimits.maxAxis - 1),
    radius: z.number().positive().max(96),
    block: symbol,
    hollow: z.boolean().optional()
  }).strict(),
  z.object({
    op: z.literal('sphere'),
    ...common,
    center: point,
    radius: z.number().positive().max(96),
    block: symbol,
    hollow: z.boolean().optional()
  }).strict(),
  z.object({
    op: z.literal('dome'),
    ...common,
    center: point,
    radius: z.number().positive().max(96),
    block: symbol,
    hollow: z.boolean().optional()
  }).strict(),
  z.object({
    op: z.literal('roof'),
    ...common,
    from: point,
    to: point,
    /** gable = two slopes, hip = four slopes, flat = one layer plus optional parapet. */
    style: z.enum(['gable', 'hip', 'flat']).default('gable'),
    ridge: z.enum(['x', 'z', 'auto']).default('auto'),
    /** Roof surface block; when it is a stair block the slopes get correct `facing`. */
    block: symbol,
    /** Ridge/eave cap block. Defaults to `block`. */
    ridgeBlock: symbol.optional(),
    /**
     * Gable/hip roofs only: eave course block. A contrasting first course (usually a
     * stair or slab) is the cheapest way to make a roof read as a designed roof band
     * rather than a single-material triangle. Defaults to `block`.
     */
    eaveBlock: symbol.optional(),
    /** Eaves extending past the footprint on every side. */
    overhang: z.number().int().min(0).max(4).default(1),
    /** Flat roofs only: parapet height, 0 = none. */
    parapet: z.number().int().min(0).max(8).default(0),
    /**
     * Gable roofs only. `closed` fills the triangular end walls, which is what a
     * real gable looks like; `open` leaves the roof a bare shell and the interior
     * is visible from above. Default `closed`.
     */
    ends: z.enum(['closed', 'open']).default('closed'),
    /** Gable end-wall block; defaults to the roof block. */
    endBlock: symbol.optional()
  }).strict(),
  z.object({
    op: z.literal('carve'),
    ...common,
    from: point,
    to: point
  }).strict(),
  z.object({
    op: z.literal('blocks'),
    ...common,
    /** Explicit block list; wins over everything written before it at those cells. */
    blocks: z.array(z.object({ pos: point, block: symbol }).strict()).max(buildLimits.maxBlocks).optional()
  }).strict(),
  z.object({
    op: z.literal('layers'),
    ...common,
    /** One string per Y layer, x-major. `.` leaves the cell untouched. */
    layers: z.array(z.string().max(buildLimits.maxAxis * buildLimits.maxAxis * 9)).max(buildLimits.maxLayers),
    /** Y of the first layer; defaults to 0. */
    y: z.number().int().min(0).max(buildLimits.maxAxis - 1).default(0)
  }).strict(),
  z.object({
    op: z.literal('replace'),
    ...common,
    from: point,
    to: point,
    /** Which existing symbols are replaced; omitted = any non-empty cell. */
    match: z.array(symbol).min(1).optional(),
    block: symbol,
    /** 0..1; deterministic given the same spec. */
    chance: z.number().min(0).max(1).default(1),
    seed: z.number().int().optional()
  }).strict(),
  z.object({
    op: z.literal('mirror'),
    ...common,
    axis: z.enum(['x', 'z']),
    /** Region to mirror; omitted = the whole build. */
    region: z.object({ from: point, to: point }).strict().optional()
  }).strict()
])

export type BuildOp = z.infer<typeof buildOpSchema>

export const buildSpecSchema = z.object({
  version: z.literal(1),
  size: z.array(z.number().int().min(1).max(buildLimits.maxAxis)).length(3),
  palette: z.record(symbol, blockRef),
  /** Free-text note kept in the saved spec so a later edit knows what this build is. */
  name: z.string().max(80).optional(),
  description: z.string().max(500).optional(),
  ops: z.array(buildOpSchema).max(buildLimits.maxOps),
  /** Block-state fixes that would otherwise need a hand edit. */
  fix: z.object({
    /** Add the missing upper half of doors, beds and tall plants. */
    completeTwoBlock: z.boolean().default(true),
    /** `persistent=true` on leaves so they do not decay. */
    leavesPersistent: z.boolean().default(true)
  }).strict().prefault({})
}).strict().superRefine((value, context) => {
  const [sx, sy, sz] = value.size
  if (sx * sy * sz > buildLimits.maxVolume) {
    context.addIssue({ code: 'custom', path: ['size'], message: `体积 ${sx}×${sy}×${sz} 超过工位上限 ${buildLimits.maxVolume}` })
  }
  const symbols = Object.keys(value.palette)
  if (!symbols.length) context.addIssue({ code: 'custom', path: ['palette'], message: '调色板至少需要 1 个符号' })
  if (symbols.length > buildLimits.maxPalette) context.addIssue({ code: 'custom', path: ['palette'], message: `调色板最多 ${buildLimits.maxPalette} 个符号` })
  for (const [key, text] of Object.entries(value.palette)) {
    if (!parseBlockState(text)) context.addIssue({ code: 'custom', path: ['palette', key], message: `无法解析方块状态「${text}」，格式如 oak_planks 或 oak_stairs[facing=north,half=top]` })
  }
  const limit = (point: number[], path: (string | number)[]) => {
    ;[sx, sy, sz].forEach((axis, index) => {
      if (point[index] > axis - 1) context.addIssue({ code: 'custom', path: [...path, index], message: `坐标 ${point[index]} 超出第 ${index} 轴上限 ${axis - 1}` })
    })
  }
  value.ops.forEach((op, index) => {
    const path = ['ops', index]
    const checkSymbol = (key: string, where: (string | number)[]) => {
      if (!value.palette[key]) context.addIssue({ code: 'custom', path: [...path, ...where], message: `符号 ${key} 不在调色板中`, expected: symbols.join(' ') })
    }
    if ('block' in op) checkSymbol(op.block, ['block'])
    if ('inner' in op && op.inner) checkSymbol(op.inner, ['inner'])
    if ('ridgeBlock' in op && op.ridgeBlock) checkSymbol(op.ridgeBlock, ['ridgeBlock'])
    if ('eaveBlock' in op && op.eaveBlock) checkSymbol(op.eaveBlock, ['eaveBlock'])
    if ('endBlock' in op && op.endBlock) checkSymbol(op.endBlock, ['endBlock'])
    if (op.mask && Array.isArray(op.mask)) op.mask.forEach((key, at) => checkSymbol(key, ['mask', at]))
    if ('from' in op && 'to' in op) {
      limit(op.from, [...path, 'from']); limit(op.to, [...path, 'to'])
      if (op.from.some((part, axis) => part > op.to[axis])) context.addIssue({ code: 'custom', path, message: 'from 必须逐轴小于等于 to', expected: 'from <= to' })
    }
    if (op.op === 'line') {
      if (!op.points && (!op.from || !op.to)) context.addIssue({ code: 'custom', path, message: 'line 需要 from/to 或 points' })
      op.points?.forEach((value, at) => limit(value, [...path, 'points', at]))
    }
    if (op.op === 'layers') {
      op.layers.forEach((layer, at) => {
        if (layer === '-') return
        if (layer.length !== sx * sz) context.addIssue({ code: 'custom', path: [...path, 'layers', at], message: `本层 ${layer.length} 格，应为 x*z = ${sx * sz} 格`, expected: `${sx * sz} characters` })
        for (const character of layer) {
          if (character === '.' || character === '-') continue
          if (!/^[a-z]$/.test(character)) { context.addIssue({ code: 'custom', path: [...path, 'layers', at], message: `layers 只能使用单字符调色板符号，遇到「${character}」` }); break }
          if (!value.palette[character]) { context.addIssue({ code: 'custom', path: [...path, 'layers', at], message: `符号 ${character} 不在调色板中` }); break }
        }
      })
      if (op.y + op.layers.length > sy) context.addIssue({ code: 'custom', path: [...path, 'layers'], message: `layers 从 y=${op.y} 起共 ${op.layers.length} 层，超出高度 ${sy}` })
    }
    // `chance: 1` is a plain replace (the default); anything below 1 is weathering,
    // and above 0.5 it stops reading as wear and starts reading as noise.
    if (op.op === 'replace' && op.chance < 1 && op.chance > 0.5) context.addIssue({ code: 'custom', path: [...path, 'chance'], message: 'chance 超过 0.5 会把主体块打成胡椒盐；做风化请用 0.05–0.25', expected: '<= 0.5' })
    if (op.op === 'cylinder' && op.y1 < op.y0) context.addIssue({ code: 'custom', path, message: 'cylinder 的 y1 必须大于等于 y0' })
  })
})

export type BuildSpec = z.infer<typeof buildSpecSchema>

// ---------------------------------------------------------------------------
// Block metadata (validation only; evaluation never needs the game data)
// ---------------------------------------------------------------------------

export type BlockStateProperty = { name: string; type: 'bool' | 'int' | 'enum'; values?: string[] }
export type BlockDefinition = { id: string; states: BlockStateProperty[] }
/** Block id -> definition. Built from the minecraft-data knowledge index. */
export type BlockTable = ReadonlyMap<string, BlockDefinition>

const TWO_BLOCK_SUFFIX: Array<[RegExp, 'door' | 'bed' | 'tall']> = [
  [/_door$/, 'door'],
  [/_bed$/, 'bed'],
  [/^(sunflower|lilac|rose_bush|peony|tall_grass|large_fern)$/, 'tall']
]

function twoBlockKind(id: string): 'door' | 'bed' | 'tall' | null {
  const name = id.split(':')[1] ?? id
  for (const [pattern, kind] of TWO_BLOCK_SUFFIX) if (pattern.test(name)) return kind
  return null
}

/** Per-state validation against the game's own block definitions. */
export function validateBlockStates(spec: BuildSpec, table: BlockTable): BuildIssue[] {
  const issues: BuildIssue[] = []
  for (const [key, text] of Object.entries(spec.palette)) {
    const state = parseBlockState(text)
    if (!state) continue // schema already reported it
    const definition = table.get(state.id)
    if (!definition) {
      issues.push({ path: `palette.${key}`, message: `Minecraft 1.21.4 没有方块 ${state.id}`, expected: '用 minecraft_data_lookup 查可用方块名' })
      continue
    }
    for (const [property, value] of Object.entries(state.properties)) {
      const allowed = definition.states.find(candidate => candidate.name === property)
      if (!allowed) {
        issues.push({ path: `palette.${key}`, message: `${state.id} 没有属性 ${property}`, expected: definition.states.map(item => item.name).join(' ') || '该方块没有属性' })
        continue
      }
      if (allowed.type === 'bool' && value !== 'true' && value !== 'false') issues.push({ path: `palette.${key}`, message: `${property} 只能是 true 或 false` })
      if (allowed.type === 'enum' && allowed.values && !allowed.values.includes(value)) issues.push({ path: `palette.${key}`, message: `${property}=${value} 无效`, expected: allowed.values.join(' ') })
      if (allowed.type === 'int' && !/^\d+$/.test(value)) issues.push({ path: `palette.${key}`, message: `${property} 必须是整数` })
    }
  }
  return issues
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

export type BuildStep = {
  /** 0-based index of the op in `spec.ops`. */
  index: number
  op: BuildOp['op']
  /** Blocks this op added to the final build (a later op overwriting them does not subtract). */
  count: number
  /** First reveal sequence number this op produced, or 0 when it placed nothing. */
  first: number
}

export type EvaluatedBuild = {
  size: [number, number, number]
  /** 0 = empty, 1..N = index into `palette` (1-based, palette sorted by symbol). */
  cells: Int32Array
  symbols: string[]
  /** Canonical block state per symbol. */
  states: BlockState[]
  /**
   * Per-cell state overrides. One palette symbol can produce several block states
   * (stairs facing four ways), so the structure writer reads this first and falls
   * back to `states[cell - 1]`. Keeping it out of `cells` leaves that grid an
   * Int32Array even at 4M blocks.
   */
  overrides: Map<number, BlockState>
  blockCount: number
  /**
   * Per-cell reveal sequence: 0 = empty, otherwise the 1-based position in which
   * the cell was *first* built. `carve` clears it, so a cell that is cut away and
   * rebuilt later reappears at the rebuild step. This is what makes the in-game
   * and browser replays show the compiler's real order — plinth, walls, roof —
   * instead of a geometric fade-in that pretends the build was a wave.
   */
  order: Int32Array
  /** Sequence range per op, so a block can be labelled with the op that produced it. */
  steps: BuildStep[]
}

const index = (size: readonly number[], x: number, y: number, z: number) => (y * size[2] + z) * size[0] + x

function inBounds(size: readonly number[], x: number, y: number, z: number): boolean {
  return x >= 0 && y >= 0 && z >= 0 && x < size[0] && y < size[1] && z < size[2]
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function hashText(text: string): number {
  let hash = 0x811c9dc5
  for (let position = 0; position < text.length; position += 1) hash = Math.imul(hash ^ text.charCodeAt(position), 0x01000193)
  return hash >>> 0
}

export function evaluateBuild(spec: BuildSpec): EvaluatedBuild {
  const size: [number, number, number] = [spec.size[0], spec.size[1], spec.size[2]]
  const symbols = Object.keys(spec.palette).sort()
  const indexOf = new Map(symbols.map((key, position) => [key, position + 1]))
  const states = symbols.map(key => parseBlockState(spec.palette[key])!)
  const cells = new Int32Array(size[0] * size[1] * size[2])
  const order = new Int32Array(cells.length)
  const cellOverrides = new Map<number, BlockState>()
  const at = (x: number, y: number, z: number) => inBounds(size, x, y, z) ? cells[index(size, x, y, z)] : 0
  let sequence = 0
  let currentOp = 0
  /** Sequence number (1-based) -> index of the op that first built that cell. */
  const sequenceOwner: number[] = []

  /**
   * Stamp the reveal sequence on a cell that is being written. Only a first build
   * gets a new number: re-running an op over its own output (a `replace` over a
   * wall, a `mirror` copying what is already there) must not move blocks to the
   * end of the replay, or the effect would look like a second pass over the whole
   * building.
   */
  const stamp = (position: number) => {
    if (order[position] === 0) {
      order[position] = ++sequence
      sequenceOwner.push(currentOp)
    }
  }

  const allowed = (op: BuildOp, x: number, y: number, z: number): boolean => {
    if (!op.mask) return true
    const current = at(x, y, z)
    if (op.mask === 'air') return current === 0
    if (op.mask === 'solid') return current !== 0
    return current !== 0 && op.mask.some(key => indexOf.get(key) === current)
  }
  const put = (op: BuildOp, x: number, y: number, z: number, value: number) => {
    if (!inBounds(size, x, y, z) || !allowed(op, x, y, z)) return
    const position = index(size, x, y, z)
    cells[position] = value
    stamp(position)
  }
  const putSymbol = (op: BuildOp, x: number, y: number, z: number, key: string) => put(op, x, y, z, indexOf.get(key)!)
  const stateOf = (key: string) => states[indexOf.get(key)! - 1]

  /** Writes one cell with the per-block state corrections the game would need anyway. */
  const putCorrected = (op: BuildOp, x: number, y: number, z: number, key: string, state: BlockState) => {
    if (!inBounds(size, x, y, z) || !allowed(op, x, y, z)) return
    const position = index(size, x, y, z)
    put(op, x, y, z, indexOf.get(key)!)
    if (!spec.fix.completeTwoBlock) return
    const kind = twoBlockKind(state.id)
    if (!kind) return
    // The companion half is written from the *same* palette entry with the half
    // property flipped, so both halves share one symbol. If the palette does not
    // declare that variant, the state override table supplies it instead — the
    // Agent should not have to know that a door needs two palette entries.
    const property = kind === 'bed' ? 'part' : 'half'
    const current = state.properties[property]
    if (!current) return
    const opposite = current === 'lower' ? 'upper' : current === 'upper' ? 'lower' : current === 'foot' ? 'head' : 'foot'
    const companionSymbol = symbols.find(candidate => {
      const other = states[symbols.indexOf(candidate)]
      if (other.id !== state.id) return false
      if (other.properties[property] !== opposite) return false
      return Object.entries(state.properties).every(([name, value]) => name === property || other.properties[name] === value)
    })
    const dy = kind === 'bed' ? 0 : 1
    const dx = kind === 'bed' ? (state.properties.facing === 'east' ? 1 : state.properties.facing === 'west' ? -1 : 0) : 0
    const dz = kind === 'bed' ? (state.properties.facing === 'south' ? 1 : state.properties.facing === 'north' ? -1 : 0) : 0
    const cx = x + dx, cy = y + dy, cz = z + dz
    if (!inBounds(size, cx, cy, cz) || !allowed(op, cx, cy, cz)) return
    const target = index(size, cx, cy, cz)
    if (companionSymbol) { put(op, cx, cy, cz, indexOf.get(companionSymbol)!); return }
    cells[target] = indexOf.get(key)!
    stamp(target)
    cellOverrides.set(target, { ...state, properties: { ...state.properties, [property]: opposite } })
  }

  const fillBox = (op: BuildOp, from: number[], to: number[], key: string, mode: { hollow?: boolean; walls?: boolean; inner?: string }) => {
    const innerSymbol = mode.inner ? indexOf.get(mode.inner)! : 0
    for (let x = from[0]; x <= to[0]; x += 1)
      for (let y = from[1]; y <= to[1]; y += 1)
        for (let z = from[2]; z <= to[2]; z += 1) {
          const onX = x === from[0] || x === to[0]
          const onY = y === from[1] || y === to[1]
          const onZ = z === from[2] || z === to[2]
          const shell = mode.hollow ? (onX || onY || onZ) : true
          const wallOnly = mode.walls ? (onX || onZ) : true
          const isSurface = shell && wallOnly
          // A box is the main way an Agent places a door, so it goes through the
          // same correction pass as `blocks`/`layers`; otherwise half the doors in
          // an AI build would be one block tall.
          if (isSurface) putCorrected(op, x, y, z, key, stateOf(key))
          else if (innerSymbol) put(op, x, y, z, innerSymbol)
        }
  }

  const line = (op: BuildOp, from: number[], to: number[], key: string, radius = 0) => {
    const steps = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]), Math.abs(to[2] - from[2]))
    for (let step = 0; step <= steps; step += 1) {
      const t = steps === 0 ? 0 : step / steps
      const x = Math.round(from[0] + (to[0] - from[0]) * t)
      const y = Math.round(from[1] + (to[1] - from[1]) * t)
      const z = Math.round(from[2] + (to[2] - from[2]) * t)
      if (radius <= 0) { putSymbol(op, x, y, z, key); continue }
      const limit = Math.floor(radius)
      for (let dx = -limit; dx <= limit; dx += 1)
        for (let dy = -limit; dy <= limit; dy += 1)
          for (let dz = -limit; dz <= limit; dz += 1)
            if (dx * dx + dy * dy + dz * dz <= radius * radius) putSymbol(op, x + dx, y + dy, z + dz, key)
    }
  }

  const sphere = (op: BuildOp, center: number[], radius: number, key: string, hollow?: boolean, dome = false) => {
    const limit = Math.ceil(radius)
    const inner = (radius - 1) * (radius - 1)
    for (let dx = -limit; dx <= limit; dx += 1)
      for (let dy = dome ? 0 : -limit; dy <= limit; dy += 1)
        for (let dz = -limit; dz <= limit; dz += 1) {
          const distance = dx * dx + dy * dy + dz * dz
          if (distance > radius * radius) continue
          if (hollow && distance < inner) continue
          putSymbol(op, center[0] + dx, center[1] + dy, center[2] + dz, key)
        }
  }

  const cylinder = (op: BuildOp, center: number[], y0: number, y1: number, radius: number, key: string, hollow?: boolean) => {
    const limit = Math.ceil(radius)
    const inner = (radius - 1) * (radius - 1)
    for (let y = y0; y <= y1; y += 1)
      for (let dx = -limit; dx <= limit; dx += 1)
        for (let dz = -limit; dz <= limit; dz += 1) {
          const distance = dx * dx + dz * dz
          if (distance > radius * radius) continue
          if (hollow && distance < inner) continue
          putSymbol(op, center[0] + dx, y, center[1] + dz, key)
        }
  }

  /**
   * Roof generator. This is the single highest-value op: a flat or thin roof is the
   * most common amateur tell, and hand-writing slopes in boxes is where agents fail.
   * Slopes get correct `facing` when the palette block is a stair block.
   */
  const roof = (op: Extract<BuildOp, { op: 'roof' }>, from: number[], to: number[]) => {
    const [x0, , z0] = from
    const [x1, , z1] = to
    const baseY = Math.max(from[1], to[1])
    const clamp = (value: number, limit: number) => Math.max(0, Math.min(limit - 1, value))
    // The overhang is clamped into the plot rather than silently dropped: a dropped
    // eave row leaves the next slope floating one block above nothing.
    const ex0 = clamp(x0 - op.overhang, size[0]), ex1 = clamp(x1 + op.overhang, size[0])
    const ez0 = clamp(z0 - op.overhang, size[2]), ez1 = clamp(z1 + op.overhang, size[2])
    const ew = ex1 - ex0 + 1, ed = ez1 - ez0 + 1
    const ridgeKey = op.ridgeBlock ?? op.block
    const ridgeAxis = op.ridge === 'auto' ? (ew >= ed ? 'x' : 'z') : op.ridge

    const place = (x: number, y: number, z: number, key: string, facing?: string) => {
      if (!inBounds(size, x, y, z)) return
      const state = states[indexOf.get(key)! - 1]
      const properties = { ...state.properties }
      // `facing` = the side the tall half sits on, i.e. the direction the stair rises
      // toward. Verified against the vanilla model (`facing=east` puts the tall half
      // on +X): a stair on the north eave of a gable rises south, so it faces south.
      // Only stairs (and other directional blocks) have that property; writing it
      // onto a full block would emit a state the game rejects. A bare `oak_stairs` in
      // the palette has no `facing` key yet, so the block id decides, not the key.
      if (facing && ('facing' in properties || /_stairs$/.test(state.id))) properties.facing = facing
      const resolved = { ...state, properties }
      if (properties.facing !== state.properties.facing) cellOverrides.set(index(size, x, y, z), resolved)
      put(op, x, y, z, indexOf.get(key)!)
    }
    /** Perimeter of a rectangle; degenerates to a row or a single cell as it shrinks. */
    const ring = (ax0: number, ax1: number, az0: number, az1: number, y: number, key: string) => {
      if (ax0 > ax1 || az0 > az1) return
      const single = ax0 === ax1 && az0 === az1
      if (single) { place(ax0, y, az0, key); return }
      for (let x = ax0; x <= ax1; x += 1) {
        place(x, y, az0, key, az0 === az1 ? undefined : 'south')
        if (az1 !== az0) place(x, y, az1, key, 'north')
      }
      for (let z = az0 + 1; z <= az1 - 1; z += 1) {
        place(ax0, y, z, key, 'east')
        if (ax1 !== ax0) place(ax1, y, z, key, 'west')
      }
    }

    if (op.style === 'flat') {
      for (let x = ex0; x <= ex1; x += 1) for (let z = ez0; z <= ez1; z += 1) place(x, baseY + 1, z, op.block)
      for (let level = 1; level <= op.parapet; level += 1) ring(ex0, ex1, ez0, ez1, baseY + 1 + level, op.block)
      return
    }

    // A gable is two full-width rows per level (the two slopes); a hip shrinks on
    // all four sides, so its level is a ring and the ends become triangles. Using a
    // ring for a gable would leave a hollow trench along the ridge.
    const hip = op.style === 'hip'
    const maxLevel = hip ? Math.floor(Math.min(ew, ed) / 2) : Math.floor((ridgeAxis === 'x' ? ed : ew) / 2)
    for (let level = 0; level <= maxLevel; level += 1) {
      const y = baseY + 1 + level
      const slopeKey = level === 0 && op.eaveBlock ? op.eaveBlock : op.block
      if (ridgeAxis === 'x') {
        const z0l = ez0 + level, z1l = ez1 - level
        if (z0l > z1l) break
        const x0l = hip ? ex0 + level : ex0, x1l = hip ? ex1 - level : ex1
        if (x0l > x1l) break
        if (z0l === z1l) { for (let x = x0l; x <= x1l; x += 1) place(x, y, z0l, ridgeKey); break }
        if (hip) { ring(x0l, x1l, z0l, z1l, y, slopeKey); continue }
        // Gable: one row per slope. Each level steps inward by one, which is the
        // shape every hand-built stair roof has. Consecutive levels touch only
        // along an edge, so the lint only accepts the roof if something solid sits
        // directly under the eave rows (a plate at the wall top); an `overhang`
        // that reaches past that plate is genuinely floating.
        for (let x = x0l; x <= x1l; x += 1) {
          place(x, y, z0l, slopeKey, 'south')
          place(x, y, z1l, slopeKey, 'north')
        }
        // Close the triangular ends, otherwise the roof reads as a bare shell.
        if (op.ends === 'closed') {
          const endKey = op.endBlock ?? op.block
          for (let z = z0l + 1; z < z1l; z += 1) {
            place(x0l, y, z, endKey)
            place(x1l, y, z, endKey)
          }
        }
      } else {
        const x0l = ex0 + level, x1l = ex1 - level
        if (x0l > x1l) break
        const z0l = hip ? ez0 + level : ez0, z1l = hip ? ez1 - level : ez1
        if (z0l > z1l) break
        if (x0l === x1l) { for (let z = z0l; z <= z1l; z += 1) place(x0l, y, z, ridgeKey); break }
        if (hip) { ring(x0l, x1l, z0l, z1l, y, slopeKey); continue }
        for (let z = z0l; z <= z1l; z += 1) {
          place(x0l, y, z, slopeKey, 'east')
          place(x1l, y, z, slopeKey, 'west')
        }
        if (op.ends === 'closed') {
          const endKey = op.endBlock ?? op.block
          for (let x = x0l + 1; x < x1l; x += 1) {
            place(x, y, z0l, endKey)
            place(x, y, z1l, endKey)
          }
        }
      }
    }
  }

  for (let opIndex = 0; opIndex < spec.ops.length; opIndex += 1) {
    const op = spec.ops[opIndex]
    currentOp = opIndex
    switch (op.op) {
      case 'box':
        fillBox(op, op.from, op.to, op.block, { hollow: op.hollow, walls: op.walls, inner: op.inner })
        break
      case 'line':
        if (op.points) for (let position = 0; position < op.points.length - 1; position += 1) line(op, op.points[position], op.points[position + 1], op.block, op.radius ?? 0)
        else if (op.from && op.to) line(op, op.from, op.to, op.block, op.radius ?? 0)
        break
      case 'cylinder':
        cylinder(op, op.center, op.y0, op.y1, op.radius, op.block, op.hollow)
        break
      case 'sphere':
        sphere(op, op.center, op.radius, op.block, op.hollow)
        break
      case 'dome':
        sphere(op, op.center, op.radius, op.block, op.hollow, true)
        break
      case 'roof':
        roof(op, op.from, op.to)
        break
      case 'carve':
        for (let x = op.from[0]; x <= op.to[0]; x += 1)
          for (let y = op.from[1]; y <= op.to[1]; y += 1)
            for (let z = op.from[2]; z <= op.to[2]; z += 1) {
              if (!inBounds(size, x, y, z)) continue
              const position = index(size, x, y, z)
              const current = cells[position]
              if (op.mask === 'solid' && !current) continue
              if (Array.isArray(op.mask) && !(current && op.mask.some(key => indexOf.get(key) === current))) continue
              cells[position] = 0
              order[position] = 0
              cellOverrides.delete(position)
            }
        break
      case 'blocks':
        for (const entry of op.blocks ?? []) {
          const state = states[indexOf.get(entry.block)! - 1]
          putCorrected(op, entry.pos[0], entry.pos[1], entry.pos[2], entry.block, state)
        }
        break
      case 'layers': {
        for (let level = 0; level < op.layers.length; level += 1) {
          const layer = op.layers[level]
          if (layer === '-' || layer === undefined) continue
          const y = op.y + level
          for (let cursor = 0; cursor < layer.length; cursor += 1) {
            const character = layer[cursor]
            if (character === '.' || character === '-') continue
            const x = cursor % size[0], z = Math.floor(cursor / size[0])
            const key = character
            const state = states[indexOf.get(key)! - 1]
            putCorrected(op, x, y, z, key, state)
          }
        }
        break
      }
      case 'replace': {
        const random = mulberry32(op.seed ?? hashText(`${spec.name ?? ''}:${op.from.join(',')}:${op.to.join(',')}:${op.block}`))
        const target = indexOf.get(op.block)!
        for (let x = op.from[0]; x <= op.to[0]; x += 1)
          for (let y = op.from[1]; y <= op.to[1]; y += 1)
            for (let z = op.from[2]; z <= op.to[2]; z += 1) {
              if (!inBounds(size, x, y, z)) continue
              const position = index(size, x, y, z)
              const current = cells[position]
              if (!current) continue
              if (op.match && !op.match.some(key => indexOf.get(key) === current)) continue
              if (op.chance < 1 && random() >= op.chance) continue
              if (!allowed(op, x, y, z)) continue
              cells[position] = target
              stamp(position)
              cellOverrides.delete(position)
            }
        break
      }
      case 'mirror': {
        const from = op.region?.from ?? [0, 0, 0]
        const to = op.region?.to ?? [size[0] - 1, size[1] - 1, size[2] - 1]
        const axisIndex = op.axis === 'x' ? 0 : 2
        const center = (from[axisIndex] + to[axisIndex]) / 2
        const snapshot: Array<{ x: number; y: number; z: number; value: number; override?: BlockState }> = []
        for (let x = from[0]; x <= to[0]; x += 1)
          for (let y = from[1]; y <= to[1]; y += 1)
            for (let z = from[2]; z <= to[2]; z += 1) {
              if (!inBounds(size, x, y, z)) continue
              const position = index(size, x, y, z)
              if (!cells[position]) continue
              snapshot.push({ x, y, z, value: cells[position], override: cellOverrides.get(position) })
            }
        for (const entry of snapshot) {
          const point = [entry.x, entry.y, entry.z]
          point[axisIndex] = Math.round(center * 2 - point[axisIndex])
          if (!inBounds(size, point[0], point[1], point[2])) continue
          if (!allowed(op, point[0], point[1], point[2])) continue
          const position = index(size, point[0], point[1], point[2])
          cells[position] = entry.value
          stamp(position)
          if (entry.override) cellOverrides.set(position, entry.override)
          else cellOverrides.delete(position)
        }
        break
      }
    }
  }

  let blockCount = 0
  for (let position = 0; position < cells.length; position += 1) if (cells[position]) blockCount += 1

  // A step counts the cells whose *first* build came from that op and which still
  // exist at the end: an op that was later carved away contributed nothing to the
  // finished building, and claiming it would make the progress bar overshoot.
  const steps: BuildStep[] = spec.ops.map((op, index) => ({ index, op: op.op, count: 0, first: 0 }))
  for (let position = 0; position < cells.length; position += 1) {
    const stampValue = order[position]
    if (!stampValue || !cells[position]) continue
    const owner = sequenceOwner[stampValue - 1]
    const step = steps[owner]
    step.count += 1
    if (!step.first || stampValue < step.first) step.first = stampValue
  }
  return { size, cells, symbols, states, overrides: cellOverrides, blockCount, order, steps }
}

/** Resolve the block state actually written for one cell, including roof facing overrides. */
export function stateAtCell(build: EvaluatedBuild, x: number, y: number, z: number): BlockState | null {
  const position = index(build.size, x, y, z)
  const value = build.cells[position]
  if (!value) return null
  return build.overrides.get(position) ?? build.states[value - 1]
}

// ---------------------------------------------------------------------------
// Lint
// ---------------------------------------------------------------------------

export type BuildWarning = { code: string; message: string; fix: string; cells?: number }

const GRAVITY = new Set(['sand', 'red_sand', 'gravel', 'suspicious_sand', 'suspicious_gravel', 'anvil', 'chipped_anvil', 'damaged_anvil', 'dragon_egg', 'concrete_powder'])
/**
 * Blocks that pop off without a neighbour. Stairs, slabs, walls, fences, panes,
 * trapdoors and chains are deliberately absent: they are self-supporting, and
 * flagging them would make the lint cry wolf on every roof.
 */
const SUPPORTED = /^(torch|wall_torch|soul_torch|soul_wall_torch|redstone_torch|redstone_wall_torch|copper_torch|copper_wall_torch|ladder|vine|.*_button|.*_pressure_plate|.*_sign|.*_wall_sign|.*_hanging_sign|.*_banner|.*_wall_banner|.*_carpet|flower_pot|potted_.*|.*_sapling|dandelion|poppy|blue_orchid|allium|azure_bluet|oxeye_daisy|cornflower|.*_tulip|.*_bush|wheat|carrots|potatoes|beetroots|sugar_cane|.*_rail|lever|tripwire|.*_door|.*_fence_gate|sweet_berry_bush|cave_vines|kelp|seagrass|.*_fungus|brown_mushroom|red_mushroom|.*_mushroom|nether_wart|.*_stem|cocoa|.*_coral|.*_coral_fan)$/

/**
 * Design lint. These are the failures that make an AI build read as amateur, and
 * each one is cheap and deterministic to detect. The messages point at the fix,
 * not just the problem — an Agent reading them can act.
 */
export function lintBuild(spec: BuildSpec, build: EvaluatedBuild): BuildWarning[] {
  const warnings: BuildWarning[] = []
  const [sx, sy, sz] = build.size
  const nameOf = (value: number) => value ? build.states[value - 1].id.split(':')[1] : ''
  const stateOfSymbol = (symbol: string) => {
    const position = build.symbols.indexOf(symbol)
    return position >= 0 ? build.states[position].id : ''
  }
  const isEmpty = (x: number, y: number, z: number) => !inBounds(build.size, x, y, z) || build.cells[index(build.size, x, y, z)] === 0

  // 1. No roof on an enclosing shell: the classic "cube with a door" failure.
  // Deliberately keyed to a hollow/walled box plus the absence of any roof-like op.
  // A geometric "is the top open" test flags arches (a hole in a wall), walls (an
  // open walkway) and cone towers, which are all correct as built — crying wolf on
  // those is worse than missing a shell built from `layers`.
  const hasRoof = spec.ops.some(op => ['roof', 'dome', 'sphere'].includes(op.op))
  const hasShell = spec.ops.some(op => op.op === 'box' && (op.hollow || op.walls))
  if (!hasRoof && hasShell && isOpenTopped(build)) {
    warnings.push({ code: 'NO_ROOF', message: '墙体围合但顶部敞开：从上面能直接看到室内，这是最明显的业余特征', fix: '加一个 roof 操作（style: gable，overhang 1–2），传统风格屋顶高度应接近墙高' })
  }

  // 2. Flat walls: a large exposed rectangle of one block with no relief.
  const flat = findFlatWall(build)
  if (flat) warnings.push({ code: 'FLAT_WALL', message: `发现 ${flat.width}×${flat.height} 的单方块平墙`, fix: '用三平面规则加纵深：结构柱/梁凸出 1 格、门窗内凹 1 格、层间加楼梯或半砖的阴影线', cells: flat.width * flat.height })

  // 3. Salt-and-pepper texture: too many distinct blocks in a small area.
  const distinct = new Set<string>()
  for (let position = 0; position < build.cells.length; position += 1) if (build.cells[position]) distinct.add(nameOf(build.cells[position]))
  if (build.blockCount > 0 && distinct.size > Math.max(24, build.blockCount / 40)) {
    warnings.push({ code: 'PALETTE_NOISE', message: `用了 ${distinct.size} 种方块，相对体积过于分散`, fix: '每个区域 3–5 种，整体 60-30-10：主体 60%、次要 30%、点缀 10%' })
  }

  // 4. Floating blocks that never connect to the ground. Skipped when the whole
  // spec sits above y=0: that is a fragment (a roof or a facade) meant to be merged
  // into a larger build, and "everything floats" is not actionable advice there.
  const floating = lowestOccupiedY(build) === 0 ? countFloating(build) : 0
  if (floating > 0) warnings.push({ code: 'FLOATING', message: `${floating} 个方块悬空，没有任何向下的支撑链`, fix: '检查 roof 的 overhang 和装饰块；阳台/挑檐下方补托架或柱', cells: floating })

  // 5. Gravity blocks without support.
  let gravity = 0
  for (let y = 0; y < sy; y += 1) for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) {
    const value = build.cells[index(build.size, x, y, z)]
    if (!value) continue
    if (GRAVITY.has(nameOf(value)) && y > 0 && isEmpty(x, y - 1, z)) gravity += 1
  }
  if (gravity) warnings.push({ code: 'GRAVITY_UNSUPPORTED', message: `${gravity} 个重力方块下方是空气，进游戏会掉落`, fix: '在下方补实心块，或改用不会掉落的方块', cells: gravity })

  // 6. Support-dependent blocks (torches, plants, signs) floating in the air.
  let unsupported = 0
  for (let y = 0; y < sy; y += 1) for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) {
    const position = index(build.size, x, y, z)
    const value = build.cells[position]
    if (!value) continue
    const name = nameOf(value)
    if (!SUPPORTED.test(name)) continue
    if (y > 0 && !isEmpty(x, y - 1, z)) continue
    const state = build.overrides.get(position) ?? build.states[value - 1]
    const facing = state.properties.facing
    const behind = facing === 'north' ? [x, y, z - 1] : facing === 'south' ? [x, y, z + 1] : facing === 'east' ? [x + 1, y, z] : facing === 'west' ? [x - 1, y, z] : null
    if (behind && !isEmpty(behind[0], behind[1], behind[2])) continue
    unsupported += 1
  }
  if (unsupported) warnings.push({ code: 'UNSUPPORTED', message: `${unsupported} 个需要依附的方块（火把/告示牌/植物/门）没有支撑`, fix: '在下方或 facing 指向的一侧补实心块', cells: unsupported })

  // 7–10 are the proportion rules from `build-guide.ts`. They only apply to
  // building-shaped specs (a roof or enclosing walls); a wall segment, a road or a
  // pixel-art board must not be told to grow a plinth.
  const roofOps = spec.ops.filter((op): op is Extract<BuildOp, { op: 'roof' }> => op.op === 'roof')
  const building = roofOps.length > 0 || spec.ops.some(op => op.op === 'box' && (op.hollow || op.walls))
  if (building) {
    const flushRoof = roofOps.find(op => op.style !== 'flat' && op.overhang < 1)
    if (flushRoof) {
      warnings.push({ code: 'ROOF_FLUSH', message: '坡屋顶与檐口齐平，没有出檐，屋檐下不会产生阴影', fix: '把 roof 的 overhang 设为 1–2，并让檐口板比墙体宽 1 格' })
    }
    const blendRoof = roofOps.find(op => op.style !== 'flat')
    if (blendRoof) {
      const roofId = stateOfSymbol(blendRoof.block)
      const wallCounts = new Map<string, number>()
      for (let y = 2; y < sy; y += 1) for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) {
        const value = build.cells[index(build.size, x, y, z)]
        if (!value) continue
        const id = build.states[value - 1].id
        if (/(stairs|slab)$/.test(id) || /(glass|door|trapdoor|lantern|leaves|sign|pane)/.test(id)) continue
        wallCounts.set(id, (wallCounts.get(id) ?? 0) + 1)
      }
      const dominantWall = [...wallCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
      if (dominantWall && dominantWall === roofId) {
        warnings.push({ code: 'ROOF_BLENDS', message: '屋顶与主体墙面使用同一种方块，远看没有明暗分界', fix: '屋面换成与墙体有明度差的材质（深色木/石瓦/红砖），并用 ridgeBlock/eaveBlock 收边' })
      }
    }
    if (distinct.size < 3) {
      warnings.push({ code: 'PALETTE_MONOCHROME', message: `建筑只用了 ${distinct.size} 种方块，缺少主材/次材/点缀的层次`, fix: '按 60-30-10 配齐：主体墙材、对比屋面和门窗/台基/檐口点缀，至少 3 种方块' })
    }
    const plinth = lowestStoneShare(build)
    if (plinth !== null && plinth < 0.5) {
      warnings.push({ code: 'NO_PLINTH', message: '底层几乎没有石质台基，建筑像是直接压在地面上', fix: '底部 1–2 层改用石质材料（cobblestone / stone_bricks / deepslate），并比墙体宽 1 格' })
    }

    const roofOp = roofOps[0]
    if (roofOp && roofOp.style !== 'flat') {
      // Rise measured from the roof base to the highest roof cell, so an overhang
      // or a parapet does not inflate it.
      const baseY = Math.max(roofOp.from[1], roofOp.to[1])
      let topY = baseY
      for (let y = sy - 1; y > baseY; y -= 1) {
        let any = false
        for (let z = 0; z < sz && !any; z += 1) for (let x = 0; x < sx; x += 1) {
          if (build.cells[index(build.size, x, y, z)]) { any = true; break }
        }
        if (any) { topY = y; break }
      }
      const rise = topY - baseY
      // A shed with 3-high walls is fine; the rule matters once the walls are tall.
      if (baseY >= 5 && rise * 3 < baseY) {
        warnings.push({ code: 'ROOF_SHALLOW', message: `屋顶只抬高 ${rise} 格，而墙高约 ${baseY} 格，比例上像一顶扁帽子`, fix: '坡屋顶抬高接近墙高（至少 1/3），并把 roof 的 overhang 设为 1–2' })
      }
      if (baseY <= 3) {
        warnings.push({ code: 'LOW_STOREY', message: `屋顶压在 y=${baseY}，室内净高不足 3 格`, fix: '墙体至少 3 格高再收顶；2 格高的房间看起来像箱子' })
      }
    }

    const strayWindows = strayWindowCount(build)
    if (strayWindows > 0) {
      warnings.push({ code: 'WINDOW_MISALIGNED', message: `${strayWindows} 扇窗和同一面墙上的其他窗差了 1–2 格高度`, fix: '同一面墙的窗共用同一个 y；差 1 格比缺 1 格更明显。换楼层时按层高整体平移', cells: strayWindows })
    }
  }

  return warnings
}

/**
 * Empty cells reachable from the build's border without passing through a block.
 * Anything else that is empty is an interior, and its faces are not facades.
 */
function outsideAir(build: EvaluatedBuild): Uint8Array {
  const [sx, sy, sz] = build.size
  const out = new Uint8Array(sx * sy * sz)
  const stack: number[] = []
  const push = (x: number, y: number, z: number) => {
    if (!inBounds(build.size, x, y, z)) return
    const position = index(build.size, x, y, z)
    if (out[position] || build.cells[position]) return
    out[position] = 1; stack.push(position)
  }
  for (let y = 0; y < sy; y += 1) for (let z = 0; z < sz; z += 1) { push(0, y, z); push(sx - 1, y, z) }
  for (let y = 0; y < sy; y += 1) for (let x = 0; x < sx; x += 1) { push(x, y, 0); push(x, y, sz - 1) }
  for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) { push(x, 0, z); push(x, sy - 1, z) }
  while (stack.length) {
    const position = stack.pop()!
    const x = position % sx
    const z = Math.floor(position / sx) % sz
    const y = Math.floor(position / (sx * sz))
    push(x + 1, y, z); push(x - 1, y, z); push(x, y + 1, z); push(x, y - 1, z); push(x, y, z + 1); push(x, y, z - 1)
  }
  return out
}

/** Lowest y that contains a block, or -1 for an empty build. */
function lowestOccupiedY(build: EvaluatedBuild): number {
  for (let y = 0; y < build.size[1]; y += 1) {
    for (let position = y * build.size[0] * build.size[2]; position < (y + 1) * build.size[0] * build.size[2]; position += 1) {
      if (build.cells[position]) return y
    }
  }
  return -1
}

/**
 * True when the interior of an enclosing shell is visible from above: some empty
 * cell has nothing above it. A filled solid, a closed dome or a roofed cottage all
 * fail this; a four-walled shell passes.
 */
function isOpenTopped(build: EvaluatedBuild): boolean {
  const [sx, sy, sz] = build.size
  // An "interior" cell is one enclosed on all four horizontal sides *at its own
  // height*: scan each row and column of every layer and mark cells that have a
  // block somewhere to their left and right (and front and back). This is O(cells)
  // per axis, unlike testing each cell's immediate neighbours, which mistakes a
  // two-block-thick wall for an opening.
  const leftOk = new Uint8Array(sx * sy * sz)
  const rightOk = new Uint8Array(sx * sy * sz)
  const backOk = new Uint8Array(sx * sy * sz)
  const frontOk = new Uint8Array(sx * sy * sz)
  for (let y = 0; y < sy; y += 1) {
    for (let z = 0; z < sz; z += 1) {
      let seen = false
      for (let x = 0; x < sx; x += 1) { const position = index(build.size, x, y, z); if (build.cells[position]) seen = true; else if (seen) leftOk[position] = 1 }
      seen = false
      for (let x = sx - 1; x >= 0; x -= 1) { const position = index(build.size, x, y, z); if (build.cells[position]) seen = true; else if (seen) rightOk[position] = 1 }
    }
    for (let x = 0; x < sx; x += 1) {
      let seen = false
      for (let z = 0; z < sz; z += 1) { const position = index(build.size, x, y, z); if (build.cells[position]) seen = true; else if (seen) backOk[position] = 1 }
      seen = false
      for (let z = sz - 1; z >= 0; z -= 1) { const position = index(build.size, x, y, z); if (build.cells[position]) seen = true; else if (seen) frontOk[position] = 1 }
    }
  }
  for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) {
    // Does any layer have an enclosed interior cell in this column? If not, this is
    // an open structure (a wall, an arch, a ruin) and a missing top is not a defect.
    let enclosed = false
    for (let y = 0; y < sy && !enclosed; y += 1) {
      const position = index(build.size, x, y, z)
      if (build.cells[position]) continue
      enclosed = leftOk[position] === 1 && rightOk[position] === 1 && backOk[position] === 1 && frontOk[position] === 1
    }
    if (!enclosed) continue
    for (let y = 0; y < sy; y += 1) {
      if (build.cells[index(build.size, x, y, z)]) continue
      // An empty interior cell with nothing above it is a hole in the roof.
      let covered = false
      for (let above = y + 1; above < sy && !covered; above += 1) covered = build.cells[index(build.size, x, above, z)] !== 0
      if (!covered) return true
    }
  }
  return false
}

/** Share of the bottom two layers that reads as stone. `null` when there is no ground layer. */
const PLINTH = /^(cobblestone|mossy_cobblestone|stone|smooth_stone|stone_bricks|mossy_stone_bricks|cracked_stone_bricks|chiseled_stone_bricks|deepslate|deepslate_bricks|deepslate_tiles|cobbled_deepslate|polished_deepslate|bricks|mud_bricks|andesite|polished_andesite|diorite|granite|tuff|polished_tuff|blackstone|polished_blackstone|polished_blackstone_bricks|basalt|smooth_basalt|sandstone|smooth_sandstone|red_sandstone|terracotta|calcite|quartz_block|smooth_quartz|prismarine|prismarine_bricks|nether_bricks|red_nether_bricks|end_stone_bricks)$/

function lowestStoneShare(build: EvaluatedBuild): number | null {
  const [sx, , sz] = build.size
  let total = 0, stone = 0
  for (const y of [0, 1]) {
    if (y >= build.size[1]) break
    for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) {
      const value = build.cells[index(build.size, x, y, z)]
      if (!value) continue
      total += 1
      const name = build.states[value - 1].id.split(':')[1]
      if (PLINTH.test(name)) stone += 1
    }
  }
  return total === 0 ? null : stone / total
}

/**
 * Windows that do not share a height band with at least one other window. A single
 * glass block on a facade is the most common "looks wrong but hard to name" tell, so
 * it gets its own warning rather than being folded into FLAT_WALL.
 */
function strayWindowCount(build: EvaluatedBuild): number {
  const [sx, sy, sz] = build.size
  const isGlass = (x: number, y: number, z: number) => {
    if (!inBounds(build.size, x, y, z)) return false
    const value = build.cells[index(build.size, x, y, z)]
    return value !== 0 && /^(glass|glass_pane|tinted_glass)$/.test(build.states[value - 1].id.split(':')[1])
  }
  const exposed = (x: number, y: number, z: number, dx: number, dz: number) =>
    !inBounds(build.size, x + dx, y, z + dz) || build.cells[index(build.size, x + dx, y, z + dz)] === 0
  // One "window" is a 2-D connected blob of glass on one facade, so a 2×2 window is
  // one window and a 1×2 arrow slit is one window. Counting blocks would call every
  // multi-block window a stray.
  const windows = new Map<string, Array<{ bottom: number }>>()
  const visited = new Set<string>()
  for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) for (let y = 0; y < sy; y += 1) {
    if (!isGlass(x, y, z)) continue
    const plane = exposed(x, y, z, 0, 1) || exposed(x, y, z, 0, -1) ? 'z' : exposed(x, y, z, 1, 0) || exposed(x, y, z, -1, 0) ? 'x' : null
    if (!plane) continue
    const fixed = plane === 'z' ? z : x
    // Flood the blob in the facade plane. `u` is the in-plane horizontal axis, so
    // for an x-facing wall it is z — using x here would test the wrong cell and
    // split one window into two blobs.
    const world = (u: number, v: number): [number, number, number] => plane === 'z' ? [u, v, fixed] : [fixed, v, u]
    const mark = (u: number, v: number) => `${plane}:${fixed}:${world(u, v).join(',')}`
    const seedU = plane === 'z' ? x : z
    if (visited.has(mark(seedU, y))) continue
    const stack: Array<[number, number]> = [[seedU, y]]
    let bottom = y
    while (stack.length) {
      const [u, v] = stack.pop()!
      if (visited.has(mark(u, v))) continue
      const cell = world(u, v)
      if (!isGlass(cell[0], cell[1], cell[2])) continue
      visited.add(mark(u, v))
      bottom = Math.min(bottom, v)
      stack.push([u + 1, v], [u - 1, v], [u, v + 1], [u, v - 1])
    }
    windows.set(`${plane}:${fixed}`, [...(windows.get(`${plane}:${fixed}`) ?? []), { bottom }])
  }
  // The defect is a near miss: two windows on one facade whose bottoms differ by
  // 1–2 blocks. Storeys apart is intentional; a lone arrow slit per face is a
  // design choice, so a facade with a single window is never flagged.
  let stray = 0
  for (const list of windows.values()) {
    if (list.length < 2) continue
    for (const window of list) {
      if (list.some(other => other !== window && Math.abs(other.bottom - window.bottom) > 0 && Math.abs(other.bottom - window.bottom) <= 2)) stray += 1
    }
  }
  return stray
}

function findFlatWall(build: EvaluatedBuild): { width: number; height: number } | null {
  const [sx, sy, sz] = build.size
  let best: { width: number; height: number } | null = null
  // Only faces that look at *outside* air count. A hollow shell has an inner surface
  // too, and a pilaster on the outside cannot break it — flagging it would make the
  // warning impossible to clear without filling the building in.
  const outside = outsideAir(build)
  // Vertical planes: x-facing and z-facing.
  for (const plane of ['x', 'z'] as const) {
    const slices = plane === 'x' ? sx : sz
    const uSize = plane === 'x' ? sz : sx
    for (let slice = 0; slice < slices; slice += 1) {
      for (const dir of [-1, 1] as const) {
        const mask = new Int32Array(uSize * sy)
        for (let y = 0; y < sy; y += 1) for (let u = 0; u < uSize; u += 1) {
          const x = plane === 'x' ? slice : u
          const z = plane === 'x' ? u : slice
          const value = build.cells[index(build.size, x, y, z)]
          if (!value) continue
          const nx = plane === 'x' ? x + dir : x
          const nz = plane === 'x' ? z : z + dir
          if (!inBounds(build.size, nx, y, nz) || build.cells[index(build.size, nx, y, nz)] !== 0) continue
          if (!outside[index(build.size, nx, y, nz)]) continue
          mask[y * uSize + u] = value
        }
        // Largest all-same rectangle (greedy, row by row). The width scan must also
        // match the *block*, not just the column height: a pilaster or belt course
        // is the fix this warning asks for, so treating it as part of the same
        // rectangle would keep the warning alive no matter what the Agent does.
        const heights = new Int32Array(uSize)
        for (let y = 0; y < sy; y += 1) {
          for (let u = 0; u < uSize; u += 1) {
            const value = mask[y * uSize + u]
            const above = y > 0 ? mask[(y - 1) * uSize + u] : 0
            heights[u] = value && value === above ? heights[u] + 1 : value ? 1 : 0
          }
          for (let u = 0; u < uSize; u += 1) {
            const height = heights[u]
            if (height < 3) continue
            const value = mask[y * uSize + u]
            let width = 1
            while (u + width < uSize && heights[u + width] >= height && mask[y * uSize + u + width] === value) width += 1
            if (width >= 4 && (!best || width * height > best.width * best.height)) best = { width, height }
          }
        }
      }
    }
  }
  // A 3-high, 4-wide flat patch is normal; only report genuinely bare facades.
  return best && best.width * best.height >= 24 ? best : null
}

function countFloating(build: EvaluatedBuild): number {
  const [sx, sy, sz] = build.size
  const seen = new Uint8Array(sx * sy * sz)
  const stack: number[] = []
  const roofStep = (position: number) => {
    const value = build.cells[position]
    return value !== 0 && /_(stairs|slab)$/.test(build.states[value - 1].id.split(':')[1] ?? '')
  }
  const push = (x: number, y: number, z: number) => {
    if (!inBounds(build.size, x, y, z)) return
    const position = index(build.size, x, y, z)
    if (seen[position] || !build.cells[position]) return
    seen[position] = 1; stack.push(position)
  }
  for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) push(x, 0, z)
  while (stack.length) {
    const position = stack.pop()!
    const x = position % sx
    const z = Math.floor(position / sx) % sz
    const y = Math.floor(position / (sx * sz))
    push(x + 1, y, z); push(x - 1, y, z); push(x, y + 1, z); push(x, y - 1, z); push(x, y, z + 1); push(x, y, z - 1)
    // A stepped roof course touches the next course along an edge, not a face:
    // two stairs/slabs one cell inward and one cell up are a continuous slope.
    // Without this edge the hip/gable roof of any 5+ wide building reports as
    // floating even though a player sees a closed roof.
    if (!roofStep(position)) continue
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      for (const dy of [-1, 1]) {
        const nx = x + dx, ny = y + dy, nz = z + dz
        if (!inBounds(build.size, nx, ny, nz)) continue
        const next = index(build.size, nx, ny, nz)
        // The ridge cap/finial at a pyramid top is a full block one level above
        // the last stair ring; it is supported by the ring even though it only
        // touches it edge-to-edge.
        if (build.cells[next] && (roofStep(next) || dy > 0)) push(nx, ny, nz)
      }
    }
  }
  let floating = 0
  for (let position = 0; position < build.cells.length; position += 1) if (build.cells[position] && !seen[position]) floating += 1
  return floating
}

// ---------------------------------------------------------------------------
// Text previews
// ---------------------------------------------------------------------------

export function buildAsciiViews(build: EvaluatedBuild): { top: string[]; front: string[]; side: string[] } {
  const [sx, sy, sz] = build.size
  // Overrides keep the palette symbol; they only change the block state written to
  // NBT, so the ASCII view can read `cells` directly.
  const symbolAt = (x: number, y: number, z: number) => {
    const value = build.cells[index(build.size, x, y, z)]
    if (!value) return '.'
    const key = build.symbols[value - 1]
    return key && key.length === 1 ? key : '#'
  }
  const top: string[] = []
  for (let z = 0; z < sz; z += 1) {
    let row = ''
    for (let x = 0; x < sx; x += 1) {
      let found = '.'
      for (let y = sy - 1; y >= 0; y -= 1) { const value = symbolAt(x, y, z); if (value !== '.') { found = value; break } }
      row += found
    }
    top.push(row)
  }
  const front: string[] = []
  for (let y = sy - 1; y >= 0; y -= 1) {
    let row = ''
    for (let x = 0; x < sx; x += 1) {
      let found = '.'
      for (let z = sz - 1; z >= 0; z -= 1) { const value = symbolAt(x, y, z); if (value !== '.') { found = value; break } }
      row += found
    }
    front.push(row)
  }
  const side: string[] = []
  for (let y = sy - 1; y >= 0; y -= 1) {
    let row = ''
    for (let z = 0; z < sz; z += 1) {
      let found = '.'
      for (let x = sx - 1; x >= 0; x -= 1) { const value = symbolAt(x, y, z); if (value !== '.') { found = value; break } }
      row += found
    }
    side.push(row)
  }
  return { top, front, side }
}

export function validateBuild(raw: unknown): { ok: true; value: BuildSpec; errors?: undefined } | { ok: false; value?: undefined; errors: BuildIssue[] } {
  const parsed = buildSpecSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.map(issue => ({ path: issue.path.map(part => String(part)).join('.'), message: issue.message })) }
  }
  const bytes = JSON.stringify(raw)?.length ?? 0
  if (bytes > buildLimits.maxBytes) {
    return { ok: false, errors: [{ path: '', message: `spec 序列化 ${bytes} 字节，超过上限 ${buildLimits.maxBytes}；请简化形状或改用 layers`, expected: `<= ${buildLimits.maxBytes} bytes` }] }
  }
  return { ok: true, value: parsed.data }
}

export function formatBuildIssues(errors: BuildIssue[]): string {
  return errors.slice(0, 8).map(issue => `${issue.path || 'spec'}: ${issue.message}`).join('；') + (errors.length > 8 ? `（共 ${errors.length} 条）` : '')
}
