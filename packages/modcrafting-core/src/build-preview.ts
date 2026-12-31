import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { RuntimePaths } from './contracts.ts'
import { encodePng } from './voxel-png.ts'
import { decodePng } from './texture-png.ts'
import { proceduralBlockTexture } from './block-materials.ts'
export { proceduralBlockTexture } from './block-materials.ts'
import { resolveVisualVersion } from './visual-assets.ts'
import type { BlockState, EvaluatedBuild } from './build-spec.ts'

/**
 * Structure preview renderer: `EvaluatedBuild` -> PNG.
 *
 * This is the other half of the offline loop. A structure NBT alone tells an Agent
 * nothing about whether the build looks right; it has to be able to *see* it before
 * starting the game. Rendering here is deliberately CPU-only and dependency-free
 * (the project already ships its own PNG encoder for voxel atlases) so it works in
 * the packaged plugin without a native image library.
 *
 * Textures are read from the extracted client cache when it exists. That cache is
 * produced by `prepareVisualAssets`, which copies PNGs out of the player's own
 * client jar — the art is never redistributed. Without it the renderer falls back
 * to per-block average colours, which is enough to judge massing and silhouette
 * (the thing lint and iteration care about) but not fine detail.
 */

export type PreviewView = 'iso' | 'top' | 'front' | 'side' | 'sheet'

export type PreviewOptions = {
  view?: PreviewView
  /** Pixels per block for the iso view. Clamped so a 192³ build stays bounded. */
  scale?: number
  /** Longest side of the output image, in pixels. */
  maxSize?: number
  /** Hide everything above this Y (floor plans / interiors). */
  cutawayY?: number
  background?: [number, number, number]
}

export type PreviewResult = {
  png: Buffer
  width: number
  height: number
  view: PreviewView
  /** True when real client textures were used, false when colours are approximate. */
  textured: boolean
  version: string
}

type Rgb = [number, number, number]

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------

/**
 * Keyword palette for the no-texture fallback. Ordered from most to least
 * specific; the first match wins. These are the average colours of the vanilla
 * 1.21.4 textures, hand-checked so stone/wood/terracotta read apart at a glance.
 */
const KEYWORD_COLORS: Array<[RegExp, Rgb]> = [
  [/^oak_/, [162, 130, 78]], [/^spruce_/, [114, 84, 48]], [/^birch_/, [215, 205, 158]],
  [/^jungle_/, [160, 115, 80]], [/^acacia_/, [168, 90, 50]], [/^dark_oak_/, [66, 43, 20]],
  [/^mangrove_/, [117, 54, 48]], [/^cherry_/, [226, 178, 172]], [/^bamboo_/, [193, 173, 80]],
  [/^crimson_/, [92, 25, 29]], [/^warped_/, [43, 104, 99]],
  [/cobblestone|^cobbled_/, [110, 110, 110]], [/deepslate|blackstone|basalt/, [70, 70, 75]],
  [/stone_brick|^stone$|^smooth_stone|^andesite|^diorite|^granite|^tuff|^calcite/, [125, 125, 125]],
  [/^bricks?$|brick_/, [150, 100, 90]],
  [/sandstone|^sand$|^smooth_sand/, [219, 207, 163]], [/red_sand/, [190, 102, 33]],
  [/^terracotta|_terracotta/, [152, 94, 67]],
  [/concrete_powder/, [200, 200, 200]], [/^white_/, [230, 230, 230]], [/^light_gray_/, [160, 160, 160]],
  [/^gray_/, [80, 80, 80]], [/^black_/, [30, 30, 30]], [/^red_/, [170, 40, 40]],
  [/^orange_/, [220, 120, 40]], [/^yellow_/, [230, 200, 50]], [/^lime_/, [120, 200, 50]],
  [/^green_/, [80, 120, 50]], [/^cyan_/, [50, 140, 150]], [/^blue_/, [50, 70, 170]],
  [/^purple_/, [120, 60, 170]], [/^magenta_/, [190, 80, 190]], [/^pink_/, [230, 150, 170]],
  [/^brown_/, [110, 70, 40]],
  [/^grass_block|^moss/, [95, 159, 53]], [/leaves|^azalea/, [70, 120, 45]],
  [/^dirt|^coarse_dirt|^rooted_dirt|^mud/, [134, 96, 67]], [/^gravel/, [130, 127, 126]],
  [/^clay/, [160, 166, 179]], [/^snow|^powder_snow/, [240, 250, 250]], [/^ice|^packed_ice|^blue_ice/, [160, 200, 240]],
  [/^water|^bubble/, [60, 90, 200]], [/^lava/, [220, 90, 20]],
  [/copper|^oxidized_/, [120, 160, 140]], [/^gold_/, [230, 190, 60]], [/^iron_/, [190, 190, 190]],
  [/^quartz|^smooth_quartz/, [235, 230, 220]], [/^prismarine|^sea_lantern/, [95, 160, 150]],
  [/^netherrack|^nether_brick|^nether_/, [90, 40, 40]], [/^end_stone|^purpur/, [220, 215, 160]],
  [/^glowstone|^shroomlight|^lantern|^torch/, [240, 200, 120]],
  [/glass/, [200, 220, 230]], [/^wool|^carpet/, [200, 200, 200]],
  [/log|planks|wood|fence|stairs|slab|door|trapdoor/, [150, 120, 80]]
]

function keywordColor(id: string): Rgb {
  const name = id.split(':')[1] ?? id
  for (const [pattern, color] of KEYWORD_COLORS) if (pattern.test(name)) return color
  return [140, 140, 140]
}

/** Average colour of a texture, alpha-weighted so cut-out panes do not read as grey. */
function averageColor(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number): Rgb {
  let r = 0, g = 0, b = 0, weight = 0
  const count = Math.min(width * height, 1024)
  for (let index = 0; index < count; index += 1) {
    const offset = index * 4
    const alpha = pixels[offset + 3] / 255
    if (alpha < 0.15) continue
    r += pixels[offset] * alpha; g += pixels[offset + 1] * alpha; b += pixels[offset + 2] * alpha
    weight += alpha
  }
  if (!weight) return [140, 140, 140]
  return [Math.round(r / weight), Math.round(g / weight), Math.round(b / weight)]
}

type TextureCache = {
  version: string
  root: string | undefined
  colors: Map<string, Rgb>
}

function textureRootFor(paths: RuntimePaths, version: string): string | undefined {
  const root = path.join(paths.assetsRoot, 'minecraft-textures', version, 'assets', 'minecraft', 'textures', 'block')
  return existsSync(root) ? root : undefined
}

/**
 * Public colour resolver for other renderers (the 3D replay in the workbench).
 * Same source as the PNG preview: the player's own client texture cache when it
 * exists, the hand-checked keyword palette otherwise. The textures are read from
 * the local cache at runtime and never copied into the repository or the plugin.
 */
export function previewColorResolver(paths: RuntimePaths | undefined, version?: string): (state: BlockState) => Rgb {
  const resolvedVersion = version ?? (paths ? resolveVisualVersion(paths).version : '1.21.4')
  const cache: TextureCache = { version: resolvedVersion, root: paths ? textureRootFor(paths, resolvedVersion) : undefined, colors: new Map() }
  return (state) => blockColor(cache, state)
}

/**
 * A 16×16 RGBA tile for one block state, read from the same client cache. This is
 * what gives the replay its real Minecraft look instead of flat colour. Returns
 * undefined when the cache has no texture for the block (a stair falls back to its
 * base material's planks), and the caller then uses `previewColorResolver`.
 */
export function previewBlockTexture(paths: RuntimePaths | undefined, state: BlockState, version?: string): { width: number; height: number; data: Uint8ClampedArray } | undefined {
  if (state.id === 'minecraft:air' || state.id === 'minecraft:cave_air' || state.id === 'minecraft:void_air') return undefined
  const resolvedVersion = version ?? (paths ? resolveVisualVersion(paths).version : '1.21.4')
  const root = paths ? textureRootFor(paths, resolvedVersion) : undefined
  const key = state.id.split(':')[1] ?? state.id
  const normalizeName = (name: string) => name.replace(/_(stairs|slab|door|trapdoor|fence|fence_gate|wall|button|pressure_plate|sign)$/, '')
  const candidates = [
    `${key}.png`,
    `${normalizeName(key)}_planks.png`,
    `${normalizeName(key)}.png`,
    `${key.replace(/_stairs$/, '_block.png')}`,
    `${key.replace(/^stripped_/, '')}.png`,
    `${key.replace(/_block$/, '')}.png`
  ]
  if (root) {
    for (const candidate of candidates) {
      const file = path.join(root, candidate)
      if (!existsSync(file)) continue
      try {
        const image = decodePng(readFileSync(file))
        if (image.width > 64 || image.height > 64) continue
        return { width: image.width, height: image.height, data: image.data }
      } catch { /* unreadable texture: try the next candidate */ }
    }
  }
  return proceduralBlockTexture(key)
}

function blockColor(cache: TextureCache, state: BlockState): Rgb {
  const key = state.id
  const cached = cache.colors.get(key)
  if (cached) return cached
  let color: Rgb | undefined
  if (cache.root) {
    // Stairs/slabs/doors are modelled from their base material's texture.
    const name = key.split(':')[1] ?? key
    const candidates = [
      `${name}.png`,
      `${name.replace(/_(stairs|slab|door|trapdoor|fence|fence_gate|wall|button|pressure_plate|sign)$/, '')}_planks.png`,
      `${name.replace(/_(stairs|slab|door|trapdoor|fence|fence_gate|wall)$/, '')}.png`,
      `${name.replace(/_stairs$/, '_block.png')}`,
      `${name.replace(/^stripped_/, '')}.png`,
      `${name.replace(/_block$/, '')}.png`
    ]
    for (const candidate of candidates) {
      const file = path.join(cache.root, candidate)
      if (!existsSync(file)) continue
      try {
        const image = decodePng(readFileSync(file))
        color = averageColor(image.data, image.width, image.height)
        break
      } catch { /* unreadable texture: fall through to the keyword colour */ }
    }
  }
  const resolved = color ?? keywordColor(key)
  cache.colors.set(key, resolved)
  return resolved
}

// ---------------------------------------------------------------------------
// Raster
// ---------------------------------------------------------------------------

class Canvas {
  readonly width: number
  readonly height: number
  readonly pixels: Uint8ClampedArray
  private readonly background: Rgb

  constructor(width: number, height: number, background: Rgb) {
    this.width = width; this.height = height; this.background = background
    this.pixels = new Uint8ClampedArray(width * height * 4)
    for (let index = 0; index < width * height; index += 1) {
      this.pixels[index * 4] = background[0]
      this.pixels[index * 4 + 1] = background[1]
      this.pixels[index * 4 + 2] = background[2]
      this.pixels[index * 4 + 3] = 255
    }
  }
  reset() {
    for (let index = 0; index < this.width * this.height; index += 1) {
      this.pixels[index * 4] = this.background[0]
      this.pixels[index * 4 + 1] = this.background[1]
      this.pixels[index * 4 + 2] = this.background[2]
      this.pixels[index * 4 + 3] = 255
    }
  }
  blend(x: number, y: number, color: Rgb, alpha = 1) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height || alpha <= 0) return
    const offset = (y * this.width + x) * 4
    if (alpha >= 1) {
      this.pixels[offset] = color[0]; this.pixels[offset + 1] = color[1]; this.pixels[offset + 2] = color[2]; this.pixels[offset + 3] = 255
      return
    }
    this.pixels[offset] = Math.round(this.pixels[offset] * (1 - alpha) + color[0] * alpha)
    this.pixels[offset + 1] = Math.round(this.pixels[offset + 1] * (1 - alpha) + color[1] * alpha)
    this.pixels[offset + 2] = Math.round(this.pixels[offset + 2] * (1 - alpha) + color[2] * alpha)
  }
}

const shade = (color: Rgb, factor: number): Rgb => [Math.round(color[0] * factor), Math.round(color[1] * factor), Math.round(color[2] * factor)]

type Point = [number, number]

/** Even-odd scanline fill for a convex quad. */
function fillPolygon(canvas: Canvas, points: Point[], color: Rgb) {
  const minY = Math.max(0, Math.floor(Math.min(...points.map(point => point[1]))))
  const maxY = Math.min(canvas.height - 1, Math.ceil(Math.max(...points.map(point => point[1]))))
  for (let y = minY; y <= maxY; y += 1) {
    const crossings: number[] = []
    for (let index = 0; index < points.length; index += 1) {
      const [x1, y1] = points[index]
      const [x2, y2] = points[(index + 1) % points.length]
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) crossings.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1))
    }
    crossings.sort((left, right) => left - right)
    for (let index = 0; index + 1 < crossings.length; index += 2) {
      const from = Math.max(0, Math.ceil(crossings[index]))
      const to = Math.min(canvas.width - 1, Math.floor(crossings[index + 1]))
      for (let x = from; x <= to; x += 1) canvas.blend(x, y, color)
    }
  }
}

/**
 * Isometric projection, standard "south-east" view: the top, the south face and
 * the east face are visible. Blocks are painted far to near so nearer ones cover
 * farther ones; hidden faces are skipped to keep large builds cheap.
 */
/**
 * Projected extents of the iso view, in pixels at this scale. The canvas is sized
 * from these rather than from the plot, so a 13-wide cottage in a 192³ plot fills
 * the frame instead of being a speck, and a tall roof is never clipped.
 */
function isoExtents(build: EvaluatedBuild, scale: number, cutawayY: number | undefined): { minU: number; maxU: number; minV: number; maxV: number } | null {
  const [sx, sy, sz] = build.size
  const tile = Math.max(4, Math.round(scale * 2))
  const halfW = tile / 2
  const halfH = tile / 4
  const blockH = tile / 2
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity
  for (let y = 0; y < sy; y += 1) {
    if (cutawayY !== undefined && y > cutawayY) continue
    for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) {
      if (!build.cells[(y * sz + z) * sx + x]) continue
      // Anchor is the north-west top corner; the block occupies [-halfW, +halfW]
      // horizontally and [0, 2*halfH + blockH] vertically.
      const u = (x - z) * halfW
      const v = (x + z) * halfH - y * blockH
      if (u - halfW < minU) minU = u - halfW
      if (u + halfW > maxU) maxU = u + halfW
      if (v < minV) minV = v
      if (v + 2 * halfH + blockH > maxV) maxV = v + 2 * halfH + blockH
    }
  }
  return Number.isFinite(minU) ? { minU, maxU, minV, maxV } : null
}

function drawIso(canvas: Canvas, build: EvaluatedBuild, cache: TextureCache, scale: number, cutawayY: number | undefined) {
  const [sx, sy, sz] = build.size
  const tile = Math.max(4, Math.round(scale * 2))
  const halfW = tile / 2
  const halfH = tile / 4
  const blockH = tile / 2
  const extents = isoExtents(build, scale, cutawayY)
  if (!extents) return
  const originX = (canvas.width - (extents.maxU - extents.minU)) / 2 - extents.minU
  const originY = (canvas.height - (extents.maxV - extents.minV)) / 2 - extents.minV
  const stateOf = (position: number) => build.overrides.get(position) ?? build.states[build.cells[position] - 1]
  const solid = (x: number, y: number, z: number) => {
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) return false
    if (cutawayY !== undefined && y > cutawayY) return false
    return build.cells[(y * sz + z) * sx + x] !== 0
  }

  for (let sum = 0; sum <= (sx - 1) + (sz - 1); sum += 1) {
    for (let y = 0; y < sy; y += 1) {
      if (cutawayY !== undefined && y > cutawayY) continue
      for (let x = 0; x <= sum; x += 1) {
        const z = sum - x
        if (x >= sx || z >= sz) continue
        const position = (y * sz + z) * sx + x
        if (!build.cells[position]) continue
        const color = blockColor(cache, stateOf(position))
        // Anchor = the block's north-west top corner.
        const ax = originX + (x - z) * halfW
        const ay = originY + (x + z) * halfH - y * blockH
        const back: Point = [ax, ay]
        const east: Point = [ax + halfW, ay + halfH]
        const front: Point = [ax, ay + 2 * halfH]
        const west: Point = [ax - halfW, ay + halfH]
        if (!solid(x, y + 1, z)) fillPolygon(canvas, [back, east, front, west], color)
        if (!solid(x, y, z + 1)) fillPolygon(canvas, [west, front, [front[0], front[1] + blockH], [west[0], west[1] + blockH]], shade(color, 0.68))
        if (!solid(x + 1, y, z)) fillPolygon(canvas, [front, east, [east[0], east[1] + blockH], [front[0], front[1] + blockH]], shade(color, 0.84))
      }
    }
  }
}

/** Occupied bounds in plot coordinates, or null for an empty build. */
function occupiedBounds(build: EvaluatedBuild, cutawayY: number | undefined): { min: [number, number, number]; max: [number, number, number] } | null {
  const [sx, sy, sz] = build.size
  const min: [number, number, number] = [Infinity, Infinity, Infinity]
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity]
  const yLimit = cutawayY === undefined ? sy - 1 : Math.min(cutawayY, sy - 1)
  for (let y = 0; y <= yLimit; y += 1) for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) {
    if (!build.cells[(y * sz + z) * sx + x]) continue
    if (x < min[0]) min[0] = x; if (x > max[0]) max[0] = x
    if (y < min[1]) min[1] = y; if (y > max[1]) max[1] = y
    if (z < min[2]) min[2] = z; if (z > max[2]) max[2] = z
  }
  return Number.isFinite(min[0]) ? { min, max } : null
}

/** Largest cell size that fits `columns` × `rows` cells into the canvas. */
function fitCell(canvas: Canvas, columns: number, rows: number, limit: number): number {
  const fit = Math.floor(Math.min(canvas.width / Math.max(1, columns), canvas.height / Math.max(1, rows)))
  return Math.max(1, Math.min(limit, fit))
}

/** Orthographic elevation: `axis` picks the direction the camera looks from. */
function drawElevation(canvas: Canvas, build: EvaluatedBuild, cache: TextureCache, scale: number, axis: 'front' | 'side', cutawayY: number | undefined) {
  const [sx, sy, sz] = build.size
  const bounds = occupiedBounds(build, cutawayY)
  if (!bounds) return
  // Front looks along -z so the visible span is x; side looks along -x so it is z.
  const u0 = axis === 'front' ? bounds.min[0] : bounds.min[2]
  const u1 = axis === 'front' ? bounds.max[0] : bounds.max[2]
  const y0 = bounds.min[1], y1 = bounds.max[1]
  const columns = u1 - u0 + 1, rows = y1 - y0 + 1
  const cellSize = fitCell(canvas, columns, rows, Math.max(1, Math.round(scale)))
  const originX = Math.floor((canvas.width - columns * cellSize) / 2)
  const originY = Math.floor((canvas.height - rows * cellSize) / 2) + rows * cellSize
  const stateOf = (position: number) => build.overrides.get(position) ?? build.states[build.cells[position] - 1]
  for (let u = u0; u <= u1; u += 1) {
    for (let y = y0; y <= y1; y += 1) {
      // Nearest visible block along the camera axis.
      let position = -1
      if (axis === 'front') {
        for (let z = sz - 1; z >= 0; z -= 1) { const candidate = (y * sz + z) * sx + u; if (build.cells[candidate]) { position = candidate; break } }
      } else {
        for (let x = sx - 1; x >= 0; x -= 1) { const candidate = (y * sz + u) * sx + x; if (build.cells[candidate]) { position = candidate; break } }
      }
      if (position < 0) continue
      const color = blockColor(cache, stateOf(position))
      const px = originX + (u - u0) * cellSize
      const py = originY - (y - y0 + 1) * cellSize
      for (let row = 0; row < cellSize; row += 1)
        for (let column = 0; column < cellSize; column += 1)
          canvas.blend(px + column, py + row, color)
    }
  }
}

/** Plan view, north up: the highest block in each column, shaded by height. */
function drawTop(canvas: Canvas, build: EvaluatedBuild, cache: TextureCache, scale: number, cutawayY: number | undefined) {
  const [sx, sy, sz] = build.size
  const bounds = occupiedBounds(build, cutawayY)
  if (!bounds) return
  const columns = bounds.max[0] - bounds.min[0] + 1
  const rows = bounds.max[2] - bounds.min[2] + 1
  const cellSize = fitCell(canvas, columns, rows, Math.max(1, Math.round(scale)))
  const originX = Math.floor((canvas.width - columns * cellSize) / 2)
  const originY = Math.floor((canvas.height - rows * cellSize) / 2)
  const stateOf = (position: number) => build.overrides.get(position) ?? build.states[build.cells[position] - 1]
  const yLimit = cutawayY === undefined ? sy - 1 : Math.min(cutawayY, sy - 1)
  for (let z = bounds.min[2]; z <= bounds.max[2]; z += 1) for (let x = bounds.min[0]; x <= bounds.max[0]; x += 1) {
    let height = -1
    for (let y = yLimit; y >= 0; y -= 1) {
      if (build.cells[(y * sz + z) * sx + x]) { height = y; break }
    }
    if (height < 0) continue
    const position = (height * sz + z) * sx + x
    const base = blockColor(cache, stateOf(position))
    // Height shading makes a roof read as a roof rather than a flat silhouette.
    const factor = 0.72 + 0.28 * (yLimit <= 0 ? 1 : height / yLimit)
    const color = shade(base, factor)
    const px = originX + (x - bounds.min[0]) * cellSize
    const py = originY + (z - bounds.min[2]) * cellSize
    for (let row = 0; row < cellSize; row += 1)
      for (let column = 0; column < cellSize; column += 1) canvas.blend(px + column, py + row, color)
  }
}

// ---------------------------------------------------------------------------
// Public entry
// ---------------------------------------------------------------------------

export function renderBuildPreview(paths: RuntimePaths | undefined, build: EvaluatedBuild, options: PreviewOptions = {}): PreviewResult {
  const view = options.view ?? 'iso'
  const background = options.background ?? [246, 247, 250]
  const [sx, sy, sz] = build.size
  const version = paths ? resolveVisualVersion(paths).version : '1.21.4'
  const cache: TextureCache = {
    version,
    root: paths ? textureRootFor(paths, version) : undefined,
    colors: new Map()
  }
  const textured = Boolean(cache.root)
  const span = Math.max(sx, sy, sz)
  const requested = options.scale ?? Math.max(2, Math.round(420 / Math.max(1, span)))
  const scale = Math.max(1, Math.min(16, requested))

  if (view === 'sheet') {
    // Four panels in one image: iso, top, front and side. An Agent reading one
    // image can judge silhouette, plan, facade and section at once. Each panel is
    // sized from the occupied bounds so a small build is not a speck in a big
    // empty plot.
    const bounds = occupiedBounds(build, options.cutawayY)
    const spanX = bounds ? bounds.max[0] - bounds.min[0] + 1 : 1
    const spanZ = bounds ? bounds.max[2] - bounds.min[2] + 1 : 1
    const spanY = bounds ? bounds.max[1] - bounds.min[1] + 1 : 1
    const iso = isoExtents(build, Math.max(1, Math.floor(scale * 0.8)), options.cutawayY)
    const panelWidth = Math.max(96, Math.min(640, Math.max((spanX + spanZ) * scale, iso ? iso.maxU - iso.minU : 0) + 24))
    const panelHeight = Math.max(96, Math.min(480, Math.max(((spanX + spanZ) / 2 + spanY) * scale, iso ? iso.maxV - iso.minV : 0) + 24))
    const canvas = new Canvas(panelWidth * 2, panelHeight * 2, background)
    const panels: Array<[PreviewView, number, number]> = [['iso', 0, 0], ['top', panelWidth, 0], ['front', 0, panelHeight], ['side', panelWidth, panelHeight]]
    const subScale = Math.max(1, Math.floor(scale * 0.8))
    for (const [name, offsetX, offsetY] of panels) {
      const sub = new Canvas(panelWidth, panelHeight, background)
      if (name === 'iso') drawIso(sub, build, cache, subScale, options.cutawayY)
      if (name === 'top') drawTop(sub, build, cache, subScale, options.cutawayY)
      if (name === 'front') drawElevation(sub, build, cache, subScale, 'front', options.cutawayY)
      if (name === 'side') drawElevation(sub, build, cache, subScale, 'side', options.cutawayY)
      for (let y = 0; y < panelHeight; y += 1)
        for (let x = 0; x < panelWidth; x += 1) {
          const offset = (y * panelWidth + x) * 4
          canvas.blend(offsetX + x, offsetY + y, [sub.pixels[offset], sub.pixels[offset + 1], sub.pixels[offset + 2]])
        }
      // Divider lines keep the panels legible without a font dependency.
      for (let x = 0; x < panelWidth; x += 1) canvas.blend(offsetX + x, offsetY + panelHeight - 1, [205, 210, 220])
      for (let y = 0; y < panelHeight; y += 1) canvas.blend(offsetX + panelWidth - 1, offsetY + y, [205, 210, 220])
    }
    return { png: encodePng(canvas.width, canvas.height, canvas.pixels), width: canvas.width, height: canvas.height, view, textured, version }
  }

  let width = 0, height = 0
  if (view === 'iso') {
    const extents = isoExtents(build, scale, options.cutawayY)
    width = (extents ? extents.maxU - extents.minU : 64) + 24
    height = (extents ? extents.maxV - extents.minV : 64) + 24
  } else {
    // Elevations and the plan are fitted to the occupied bounds inside the canvas,
    // so the canvas only has to be large enough for a comfortable grid.
    width = Math.max(160, Math.min(options.maxSize ?? 720, Math.max(sx, sz) * scale + 40))
    height = Math.max(160, Math.min(options.maxSize ?? 720, sy * scale + 40))
  }
  width = Math.max(64, Math.min(options.maxSize ?? 720, width))
  height = Math.max(64, Math.min(options.maxSize ?? 720, height))
  const canvas = new Canvas(width, height, background)
  if (view === 'iso') drawIso(canvas, build, cache, scale, options.cutawayY)
  else if (view === 'top') drawTop(canvas, build, cache, scale, options.cutawayY)
  else drawElevation(canvas, build, cache, scale, view, options.cutawayY)
  return { png: encodePng(canvas.width, canvas.height, canvas.pixels), width: canvas.width, height: canvas.height, view, textured, version }
}
