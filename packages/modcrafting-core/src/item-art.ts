import type { RGBAImage } from './texture-core.ts'

/**
 * Deterministic 16×16 item icon synthesis.
 *
 * Why this exists: a text-to-image model draws a "sword" as a screenshot of a
 * sword, which then gets pixelised into an unreadable smear. Minecraft's own
 * hand-held icons are a much narrower visual language: a diagonal silhouette
 * from bottom-left to top-right, a clear grip / guard / head split, 3–5 value
 * steps per material, and a dark outline with 1 px transparent margin. The
 * archetype grids below encode that language directly so the agent has a
 * usable fallback even without an image model, and so a generated raster has a
 * reference it can be compared against.
 *
 * Pure module (no Node APIs): shared by Node tools and the browser editor.
 * Every pixel is original geometry; no third-party art is bundled.
 */

export const ITEM_ARCHETYPES = ['sword', 'dagger', 'spear', 'pickaxe', 'axe', 'shovel', 'hoe', 'hammer', 'staff', 'bow', 'shield', 'potion', 'food', 'gem'] as const
export type ItemArchetype = typeof ITEM_ARCHETYPES[number]

export type Rgb = [number, number, number]
export type ItemRole = 'o' | 'd' | 'm' | 'l' | 'h' | 'v' | 'w' | 'W' | 's' | 'a' | 'A' | 'g' | 'G' | 'k' | 'c'

type Ramp = { d: string; m: string; l: string; h: string }
type MaterialSpec = { name: string; primary: Ramp; accent: Ramp; handle: Ramp }

const GOLD: Ramp = { d: '#7f4e00', m: '#b57b00', l: '#e5b825', h: '#fff3a8' }
const OAK: Ramp = { d: '#3f2614', m: '#6b4423', l: '#936238', h: '#c79862' }
const DARK_OAK: Ramp = { d: '#24190f', m: '#3e2a18', l: '#593d24', h: '#7f5c3b' }
const BONE: Ramp = { d: '#8d8777', m: '#bdb5a1', l: '#ddd6c4', h: '#f7f3e8' }
const SILVER: Ramp = { d: '#4b5158', m: '#7c858d', l: '#b4bcc2', h: '#eef3f6' }

const MATERIALS: Record<string, MaterialSpec> = {
  wood: { name: 'wood', primary: OAK, accent: GOLD, handle: OAK },
  stone: { name: 'stone', primary: { d: '#3a3d40', m: '#62676b', l: '#8e9498', h: '#c0c5c8' }, accent: GOLD, handle: OAK },
  iron: { name: 'iron', primary: SILVER, accent: GOLD, handle: OAK },
  gold: { name: 'gold', primary: GOLD, accent: SILVER, handle: DARK_OAK },
  diamond: { name: 'diamond', primary: { d: '#0a5558', m: '#1c9898', l: '#5bd6d6', h: '#d4ffff' }, accent: GOLD, handle: OAK },
  netherite: { name: 'netherite', primary: { d: '#1a1415', m: '#3a2c2b', l: '#5c4741', h: '#8d7062' }, accent: GOLD, handle: DARK_OAK },
  amethyst: { name: 'amethyst', primary: { d: '#3a1654', m: '#682d94', l: '#9d63cd', h: '#e3c5ff' }, accent: GOLD, handle: DARK_OAK },
  emerald: { name: 'emerald', primary: { d: '#0b4f32', m: '#1b8f58', l: '#4fd488', h: '#c9ffe0' }, accent: GOLD, handle: DARK_OAK },
  ruby: { name: 'ruby', primary: { d: '#5c0d18', m: '#a51c2d', l: '#e04352', h: '#ffc4c9' }, accent: GOLD, handle: DARK_OAK },
  copper: { name: 'copper', primary: { d: '#5e2b1b', m: '#a35332', l: '#d98055', h: '#ffd1ae' }, accent: GOLD, handle: OAK },
  obsidian: { name: 'obsidian', primary: { d: '#120b1e', m: '#27193f', l: '#46306b', h: '#7d5ab0' }, accent: { d: '#4a1654', m: '#8a2d9c', l: '#c35ed8', h: '#f0b6ff' }, handle: DARK_OAK },
  frost: { name: 'frost', primary: { d: '#25506e', m: '#4a88ad', l: '#8ccbe5', h: '#effbff' }, accent: SILVER, handle: BONE },
  ember: { name: 'ember', primary: { d: '#5e1b08', m: '#b33a12', l: '#ef6d25', h: '#ffd27a' }, accent: GOLD, handle: DARK_OAK },
  jade: { name: 'jade', primary: { d: '#145048', m: '#2b8c7d', l: '#62c9b6', h: '#d3fff7' }, accent: GOLD, handle: OAK },
  royal: { name: 'royal', primary: { d: '#172456', m: '#2c4aa8', l: '#5f85e6', h: '#cfe0ff' }, accent: GOLD, handle: DARK_OAK },
  crimson: { name: 'crimson', primary: { d: '#54101f', m: '#9b1f3a', l: '#db4563', h: '#ffc0ce' }, accent: GOLD, handle: DARK_OAK }
}

const MATERIAL_ALIASES: Array<[RegExp, string]> = [
  [/紫水晶|amethyst/i, 'amethyst'], [/下界合金|netherite/i, 'netherite'], [/钻石|金刚|diamond/i, 'diamond'],
  [/绿宝石|emerald/i, 'emerald'], [/红宝石|ruby/i, 'ruby'], [/黑曜石|obsidian|void/i, 'obsidian'],
  [/铜|copper/i, 'copper'], [/冰|霜|雪|frost|ice/i, 'frost'], [/焰|炎|火|ember|flame/i, 'ember'],
  [/翡翠|玉|jade/i, 'jade'], [/皇家|王权|royal|sapphire|蓝宝石/i, 'royal'], [/猩红|血|crimson|blood/i, 'crimson'],
  [/金|gold/i, 'gold'], [/银|silver/i, 'silver'], [/铁|iron|steel|钢/i, 'iron'], [/木|oak|spruce|wood|birch|木质/i, 'wood'],
  [/石|stone|rock/i, 'stone']
]

const ARCHETYPE_ALIASES: Array<[ItemArchetype, RegExp]> = [
  ['dagger', /匕首|短剑|dagger|knife/],
  ['spear', /长矛|长枪|枪|矛|spear|lance|halberd/],
  ['pickaxe', /镐|pickaxe|pick/],
  ['axe', /战斧|斧|axe/],
  ['shovel', /铲|锹|shovel|spade/],
  ['hoe', /锄|hoe/],
  ['hammer', /战锤|锤|hammer|maul/],
  ['staff', /法杖|魔杖|权杖|杖|staff|wand|scepter/],
  ['bow', /弓|bow/],
  ['shield', /盾|shield/],
  ['sword', /长剑|剑|sword|blade/],
  ['potion', /药水|药剂|瓶|potion|bottle|elixir/],
  ['food', /苹果|面包|食物|肉|food|apple|bread|meat|berry/],
  ['gem', /宝石|水晶|结晶|晶石|gem|crystal|shard|宝石/i]
]

const DEFAULT_MATERIAL: Record<ItemArchetype, string> = {
  sword: 'iron', dagger: 'iron', spear: 'iron', pickaxe: 'iron', axe: 'iron', shovel: 'iron', hoe: 'iron', hammer: 'iron',
  staff: 'amethyst', bow: 'wood', shield: 'wood', potion: 'ruby', food: 'ruby', gem: 'diamond'
}

function normaliseMaterial(raw?: string): string | null {
  if (!raw) return null
  const direct = raw.trim().toLowerCase()
  if (MATERIALS[direct]) return direct
  if (direct === 'silver') return 'iron'
  for (const [pattern, material] of MATERIAL_ALIASES) if (pattern.test(raw)) return material
  return null
}

export function inferItemArchetype(text: string, fallback?: ItemArchetype): ItemArchetype {
  const lower = text.toLowerCase()
  for (const [archetype, pattern] of ARCHETYPE_ALIASES) if (pattern.test(lower)) return archetype
  return fallback ?? 'sword'
}

export function inferItemMaterial(text: string, archetype: ItemArchetype = 'sword', fallback?: string): string {
  const explicit = normaliseMaterial(fallback)
  if (explicit) return explicit
  for (const [pattern, material] of MATERIAL_ALIASES) if (pattern.test(text)) return material
  return DEFAULT_MATERIAL[archetype] ?? 'iron'
}

export type ItemRoles = {
  archetype: ItemArchetype
  material: string
  /** 16 rows × 16 columns of semantic role characters; `.` is transparent. */
  rows: string[]
  palette: string[]
}

class PixelGrid {
  readonly cells = new Array<string>(256).fill('.')
  at(x: number, y: number): string { return x >= 0 && y >= 0 && x < 16 && y < 16 ? this.cells[y * 16 + x] : '.' }
  set(x: number, y: number, role: string): void { if (x >= 0 && y >= 0 && x < 16 && y < 16) this.cells[y * 16 + x] = role }
  /** Draws a tapered capsule from a to b. `role` receives signed perpendicular offset and 0..1 progress. */
  capsule(ax: number, ay: number, bx: number, by: number, halfWidth: number, role: (offset: number, progress: number) => string, taper = 0): void {
    const dx = bx - ax, dy = by - ay, length = Math.hypot(dx, dy) || 1
    const nx = dx / length, ny = dy / length, px = -ny, py = nx
    const minX = Math.max(0, Math.floor(Math.min(ax, bx) - halfWidth - 1)), maxX = Math.min(15, Math.ceil(Math.max(ax, bx) + halfWidth + 1))
    const minY = Math.max(0, Math.floor(Math.min(ay, by) - halfWidth - 1)), maxY = Math.min(15, Math.ceil(Math.max(ay, by) + halfWidth + 1))
    for (let y = minY; y <= maxY; y += 1) for (let x = minX; x <= maxX; x += 1) {
      const cx = x + 0.5, cy = y + 0.5
      const along = ((cx - ax) * nx + (cy - ay) * ny) / length
      if (along < -0.08 || along > 1.08) continue
      const offset = (cx - ax) * px + (cy - ay) * py
      const t = Math.max(0, Math.min(1, along))
      const limit = halfWidth * (1 - taper * Math.max(0, (t - 0.55) / 0.45))
      if (Math.abs(offset) <= limit) this.set(x, y, role(offset, t))
    }
  }
  polygon(points: Array<[number, number]>, role: (x: number, y: number) => string): void {
    const xs = points.map(point => point[0]), ys = points.map(point => point[1])
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(15, Math.ceil(Math.max(...ys))); y += 1)
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(15, Math.ceil(Math.max(...xs))); x += 1) {
        if (insidePolygon(x + 0.5, y + 0.5, points)) this.set(x, y, role(x, y))
      }
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, role: (x: number, y: number, offset: number) => string): void {
    for (let y = Math.max(0, Math.floor(cy - ry - 1)); y <= Math.min(15, Math.ceil(cy + ry + 1)); y += 1)
      for (let x = Math.max(0, Math.floor(cx - rx - 1)); x <= Math.min(15, Math.ceil(cx + rx + 1)); x += 1) {
        const normalized = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2
        if (normalized <= 1) this.set(x, y, role(x, y, x + 0.5 - cx + (y + 0.5 - cy) * 0.4))
      }
  }
  /** Adds a 1 px dark rim inside the 1 px transparent safety margin. */
  outline(): void {
    const add: number[] = []
    for (let y = 1; y < 15; y += 1) for (let x = 1; x < 15; x += 1) {
      if (this.at(x, y) !== '.') continue
      if (this.at(x - 1, y) !== '.' || this.at(x + 1, y) !== '.' || this.at(x, y - 1) !== '.' || this.at(x, y + 1) !== '.') add.push(y * 16 + x)
    }
    for (const position of add) this.cells[position] = 'o'
  }
  rows(): string[] { return Array.from({ length: 16 }, (_, y) => this.cells.slice(y * 16, y * 16 + 16).join('')) }
}

function insidePolygon(x: number, y: number, points: Array<[number, number]>): boolean {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i], [xj, yj] = points[j]
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const metalEdge = (offset: number): string => offset < -0.2 ? 'h' : offset > 0.35 ? 'd' : 'm'
const metalFace = (offset: number): string => offset < -0.25 ? 'l' : offset > 0.35 ? 'd' : 'm'
const woodEdge = (offset: number): string => offset < -0.12 ? 'W' : offset > 0.2 ? 'v' : 'w'
const accentEdge = (offset: number): string => offset < -0.1 ? 'A' : offset > 0.25 ? 's' : 'a'

function drawSword(g: PixelGrid, short = false): void {
  const bladeStart = short ? [6.2, 9.0] : [5.6, 9.8], bladeEnd = short ? [12.1, 3.0] : [12.6, 2.8]
  g.capsule(bladeStart[0], bladeStart[1], bladeEnd[0], bladeEnd[1], short ? 0.95 : 1.05, metalEdge, 0.42)
  // Bright tip and fuller: two details that survive the 16 px grid.
  if (!short) g.set(11, 3, 'h')
  // Crossguard is perpendicular to the blade, not a second parallel line.
  const gx = short ? 5.3 : 4.7, gy = short ? 10.0 : 10.7
  g.capsule(gx - 1.7, gy - 1.7, gx + 1.7, gy + 1.7, 0.62, accentEdge)
  g.capsule(gx + 0.2, gy + 0.2, short ? 3.5 : 3.0, short ? 12.3 : 12.6, 0.62, woodEdge)
  g.ellipse(short ? 2.9 : 2.4, short ? 12.8 : 13.1, 1.05, 1.05, (_x, _y, offset) => offset < 0 ? 'A' : 'a')
  g.set(short ? 3 : 2, short ? 12 : 12, 'A')
}

function drawPickaxe(g: PixelGrid): void {
  g.capsule(3.0, 13.2, 10.0, 6.1, 0.58, woodEdge)
  // Crescent head: outer arc minus an inner cut-out produces two pointed pick ends.
  g.polygon([[3.1, 7.3], [4.0, 4.9], [6.1, 3.1], [8.7, 2.6], [11.3, 3.5], [13.3, 5.6], [12.4, 5.9], [10.5, 4.6], [8.2, 4.1], [6.2, 4.8], [4.8, 6.2], [4.1, 8.0]], (x, y) => y < 4.6 ? 'h' : x + y > 14 ? 'd' : 'm')
  g.set(6, 3, 'l'); g.set(7, 3, 'h'); g.set(12, 5, 'l')
  g.capsule(9.0, 5.5, 9.8, 6.3, 0.62, accentEdge)
}

function drawAxe(g: PixelGrid): void {
  g.capsule(3.0, 13.2, 10.7, 4.0, 0.58, woodEdge)
  g.polygon([[8.0, 5.2], [9.2, 2.9], [11.7, 2.1], [13.6, 3.5], [13.8, 6.2], [12.2, 8.8], [10.0, 8.9], [9.0, 7.7], [10.7, 6.4], [9.6, 5.4]], (x, y) => y <= 3 ? 'h' : x >= 12 && y >= 5 ? 'd' : y + x > 18 ? 'd' : 'm')
  g.set(10, 3, 'h'); g.set(11, 3, 'l'); g.set(12, 4, 'l'); g.set(13, 5, 'd')
  g.capsule(9.7, 4.8, 10.3, 5.7, 0.62, accentEdge)
}

function drawShovel(g: PixelGrid): void {
  g.capsule(3.0, 13.2, 9.3, 6.8, 0.58, woodEdge)
  g.capsule(9.7, 6.3, 12.1, 3.6, 1.65, metalEdge, 0.28)
  g.capsule(9.9, 6.1, 12.0, 3.8, 0.75, (_offset, t) => t > 0.72 ? 'h' : 'l')
  g.capsule(8.9, 7.2, 9.7, 6.3, 0.62, accentEdge)
}

function drawHoe(g: PixelGrid): void {
  g.capsule(3.0, 13.2, 10.7, 4.6, 0.58, woodEdge)
  g.polygon([[9.2, 4.2], [11.0, 2.7], [13.7, 3.0], [14.0, 5.1], [12.6, 6.5], [11.4, 6.2], [12.3, 4.9], [11.5, 4.1], [10.5, 5.2], [9.6, 5.6]], (x, y) => (y < 4 || x > 12.5) ? 'h' : x + y > 17 ? 'd' : 'm')
  g.set(11, 3, 'h'); g.set(12, 4, 'l'); g.set(13, 4, 'd')
  g.capsule(10.0, 4.6, 10.6, 5.3, 0.62, accentEdge)
}

function drawSpear(g: PixelGrid): void {
  g.capsule(2.5, 13.5, 10.6, 5.0, 0.55, woodEdge)
  g.polygon([[9.8, 5.7], [10.4, 3.7], [12.2, 2.1], [13.1, 2.2], [13.2, 3.2], [11.6, 5.0], [11.1, 6.0]], (x, y) => x - y > 9 ? 'h' : x + y > 15 ? 'd' : 'm')
  g.set(12, 3, 'h'); g.set(11, 4, 'l'); g.set(12, 5, 'd')
  g.capsule(9.8, 5.7, 10.6, 4.9, 0.58, accentEdge)
}

function drawHammer(g: PixelGrid): void {
  g.capsule(2.8, 13.3, 8.7, 7.2, 0.6, woodEdge)
  // Rotated square head: a heavy silhouette that reads differently from an axe.
  g.polygon([[7.2, 6.4], [10.3, 3.2], [13.5, 6.4], [10.3, 9.6]], (x, y) => y < 5 || (x + y < 14) ? 'h' : x > 11.5 || y > 6.4 ? 'd' : 'm')
  g.capsule(8.4, 5.2, 12.2, 7.6, 0.35, () => 'l')
  g.polygon([[8.0, 6.4], [9.4, 5.0], [11.4, 7.0], [10.1, 8.4]], () => 'a')
  g.capsule(8.4, 7.5, 9.2, 8.3, 0.56, accentEdge)
}

function drawStaff(g: PixelGrid): void {
  g.capsule(2.7, 13.5, 9.0, 6.7, 0.55, woodEdge)
  g.ellipse(10.8, 4.6, 2.7, 2.7, (_x, _y, offset) => offset < -0.5 ? 'A' : offset < 0.4 ? 'a' : 's')
  g.ellipse(10.8, 4.6, 1.45, 1.45, (_x, _y, offset) => offset < -0.2 ? 'q' : offset > 0.45 ? 'd' : 'h')
  g.set(10, 4, 'q'); g.set(11, 4, 'h')
  g.capsule(8.6, 7.1, 9.1, 6.3, 0.58, accentEdge)
}

function drawBow(g: PixelGrid): void {
  // Curved bow limbs on the right, taut string on the left.
  g.capsule(5.7, 2.5, 11.7, 8.0, 0.58, woodEdge)
  g.capsule(11.7, 8.0, 5.7, 13.5, 0.58, woodEdge)
  g.capsule(5.8, 3.2, 5.8, 12.8, 0.52, (_offset, t) => t > 0.42 && t < 0.58 ? 'A' : 'x')
  g.capsule(10.6, 6.9, 12.2, 8.0, 0.55, accentEdge)
  g.set(5, 2, 'a'); g.set(6, 2, 'A'); g.set(5, 13, 'a'); g.set(6, 13, 'A')
}

function drawShield(g: PixelGrid): void {
  g.polygon([[3.6, 3.0], [12.4, 3.0], [12.4, 8.6], [11.5, 11.1], [8.0, 13.6], [4.5, 11.1], [3.6, 8.6]], (x, y) => y < 4.5 ? 'l' : x < 5.2 ? 'h' : x > 11 ? 'd' : y > 10.5 ? 'd' : 'm')
  g.capsule(5.0, 4.2, 11.0, 4.2, 0.45, accentEdge)
  g.capsule(8.0, 5.0, 8.0, 12.0, 0.5, accentEdge)
  g.ellipse(8.0, 7.6, 1.3, 1.5, (_x, _y, offset) => offset < 0 ? 'A' : 'a')
  g.set(8, 8, 'g')
}

function drawPotion(g: PixelGrid): void {
  // Bottle: round body, narrow neck, cork, liquid filling the lower two thirds.
  g.ellipse(8.0, 9.8, 3.5, 3.8, (x, y) => y < 8.2 ? 'G' : x < 6.5 ? 'q' : x > 10.5 ? 'd' : 'm')
  g.polygon([[6.8, 7.2], [9.2, 7.2], [8.8, 3.9], [7.2, 3.9]], (x, y) => x < 7.4 ? 'G' : 'k')
  g.polygon([[6.9, 3.6], [9.1, 3.6], [8.8, 2.2], [7.2, 2.2]], (x) => x < 7.9 ? 'W' : 'w')
  g.ellipse(7.3, 8.4, 0.9, 1.2, () => 'q')
  g.set(6, 9, 'h'); g.set(6, 8, 'q')
  // Bubble glints keep the liquid from reading as a flat circle.
  g.set(9, 10, 'h'); g.set(8, 11, 'q')
}

function drawFood(g: PixelGrid): void {
  g.ellipse(8.0, 9.4, 4.1, 3.8, (x, y) => x < 6.4 && y < 9.5 ? 'l' : x > 10.2 || y > 11.4 ? 'd' : 'm')
  g.capsule(8.2, 6.0, 8.8, 3.0, 0.45, () => 'w')
  g.polygon([[8.8, 3.8], [10.8, 2.4], [12.0, 3.0], [10.3, 4.5]], (x) => x < 10 ? 'g' : 'G')
  g.set(6, 8, 'h'); g.set(7, 8, 'h'); g.set(5, 10, 'l')
  g.set(9, 4, 'W')
}

function drawGem(g: PixelGrid): void {
  g.polygon([[8.0, 2.4], [12.6, 5.1], [12.0, 10.2], [8.0, 13.6], [4.0, 10.2], [3.4, 5.1]], (x, y) => x + y < 12 ? 'h' : x - y > 5 ? 'l' : y > 9.8 ? 'd' : 'm')
  g.capsule(6.0, 5.0, 10.0, 5.0, 0.4, () => 'h')
  g.capsule(5.4, 6.8, 7.2, 10.4, 0.35, () => 'q')
  g.capsule(10.4, 6.4, 8.2, 11.0, 0.4, () => 'd')
  g.set(8, 3, 'q')
}

const DRAWERS: Record<ItemArchetype, (grid: PixelGrid, material: string) => void> = {
  sword: grid => drawSword(grid, false),
  dagger: grid => drawSword(grid, true),
  spear: drawSpear,
  pickaxe: drawPickaxe,
  axe: drawAxe,
  shovel: drawShovel,
  hoe: drawHoe,
  hammer: drawHammer,
  staff: drawStaff,
  bow: drawBow,
  shield: drawShield,
  potion: drawPotion,
  food: drawFood,
  gem: drawGem
}

/** Builds the semantic 16×16 role grid; useful for tests, previews and voxel extrusion. */
export function buildItemRoles(input: { archetype?: ItemArchetype; material?: string; description?: string; itemId?: string } = {}): ItemRoles {
  const text = `${input.itemId ?? ''} ${input.description ?? ''}`
  const archetype = input.archetype ?? inferItemArchetype(text)
  const material = inferItemMaterial(text, archetype, input.material)
  const grid = new PixelGrid()
  DRAWERS[archetype](grid, material)
  grid.outline()
  return { archetype, material, rows: grid.rows(), palette: paletteFor(archetype, material) }
}

function parseHex(hex: string): Rgb { return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] }
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)) }
function toHex(color: Rgb): string { return '#' + color.map(value => clamp(Math.round(value), 0, 255).toString(16).padStart(2, '0')).join('') }
function mix(a: Rgb, b: Rgb, amount: number): Rgb { return [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount] }

function paletteFor(archetype: ItemArchetype, materialName: string): string[] {
  const spec = MATERIALS[materialName] ?? MATERIALS[DEFAULT_MATERIAL[archetype]] ?? MATERIALS.iron
  const roles = ['d', 'm', 'l', 'h', 'v', 'w', 'W', 's', 'a', 'A', 'g', 'G', 'k', 'o']
  const colors: Record<string, string> = {
    o: '#15110f', d: spec.primary.d, m: spec.primary.m, l: spec.primary.l, h: spec.primary.h,
    v: spec.handle.d, w: spec.handle.m, W: spec.handle.l,
    s: spec.accent.d, a: spec.accent.m, A: spec.accent.h,
    g: spec.accent.l, G: '#bfe8e2', k: '#3b5552'
  }
  return roles.map(role => colors[role]).filter(Boolean)
}

function roleColor(role: string, materialName: string): Rgb | null {
  if (role === '.') return null
  const spec = MATERIALS[materialName] ?? MATERIALS.iron
  const map: Record<string, string> = {
    o: '#17120f', d: spec.primary.d, m: spec.primary.m, l: spec.primary.l, h: spec.primary.h,
    v: spec.handle.d, w: spec.handle.m, W: spec.handle.l,
    s: spec.accent.d, a: spec.accent.m, A: spec.accent.h,
    g: spec.accent.l, q: spec.primary.h, G: '#b9e4df', k: '#36504e', x: '#cfc3ad'
  }
  return map[role] ? parseHex(map[role]) : null
}

function hash3(x: number, y: number, z: number): number {
  let value = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 3, 0x85ebca6b) ^ Math.imul(z + 7, 0xc2b2ae35)
  value ^= value >>> 16; value = Math.imul(value, 0x7feb352d); value ^= value >>> 15; value = Math.imul(value, 0x846ca68b); value ^= value >>> 16
  return (value >>> 0) / 4294967296
}

/**
 * Renders one role grid to a binary-alpha RGBA image at 16, 32 or 64 px.
 * Higher tiers subdivide each base pixel and add restrained material grain so
 * the result is genuine native detail rather than a nearest-neighbour upscale.
 */
export function renderItemRoles(roles: ItemRoles, size: 16 | 32 | 64 = 16): RGBAImage {
  const data = new Uint8ClampedArray(size * size * 4)
  const scale = size / 16
  for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) {
    const gx = Math.floor(x / scale), gy = Math.floor(y / scale), role = roles.rows[gy][gx]
    const base = roleColor(role, roles.material)
    if (!base) continue
    let color = base
    if (scale > 1 && role !== 'o') {
      const localX = (x % scale + 0.5) / scale - 0.5, localY = (y % scale + 0.5) / scale - 0.5
      const grain = (hash3(Math.floor(x / scale), Math.floor(y / scale), Math.floor(x * 13 + y * 7 + size * 31)) - 0.5) * 2
      const bevel = (localX + localY) * 0.018 * scale
      const amount = 1 + bevel + grain * (scale === 2 ? 0.035 : 0.055)
      color = [base[0] * amount, base[1] * amount, base[2] * amount]
      if (role === 'h' && localY < -0.15 && localX < -0.05) color = mix(color, [255, 255, 255], 0.12)
    } else if (scale > 1 && role === 'o') {
      const grain = (hash3(gx, gy, 91) - 0.5) * 6
      color = [base[0] + grain, base[1] + grain, base[2] + grain]
    }
    const index = (y * size + x) * 4
    data[index] = clamp(Math.round(color[0]), 0, 255); data[index + 1] = clamp(Math.round(color[1]), 0, 255)
    data[index + 2] = clamp(Math.round(color[2]), 0, 255); data[index + 3] = 255
  }
  return { width: size, height: size, data }
}

export type SynthesizedItemTexture = ItemRoles & { image: RGBAImage; hexPalette: string[]; width: number; height: number; background: 'transparent' }

export function synthesizeItemTexture(input: { archetype?: ItemArchetype; material?: string; description?: string; itemId?: string; size?: 16 | 32 | 64 } = {}): SynthesizedItemTexture {
  const size = input.size ?? 16
  const roles = buildItemRoles(input)
  const image = renderItemRoles(roles, size)
  const hexPalette = [...new Set(roles.rows.join('').split('').filter(role => role !== '.').sort().map(role => toHex(roleColor(role, roles.material)!)))]
  return { ...roles, image, hexPalette, width: image.width, height: image.height, background: 'transparent' }
}

/** Semantic color roles of an icon; shared with the voxel held-model extruder. */
export function itemRoleHex(role: string, materialName: string): string | null {
  const color = roleColor(role, materialName)
  return color ? toHex(color) : null
}

/** Compact human-readable checklist returned with a synthesized or prompted icon. */
export function itemArchetypeGuide(archetype: ItemArchetype): { composition: string; mustShow: string[]; avoid: string[] } {
  const common = { avoid: ['没有握柄的漂浮几何体', '满屏渐变、截图式材质、文字或外框', '把轮廓贴到画布边缘'] }
  switch (archetype) {
    case 'sword': return { ...common, composition: '剑身沿左下→右上 45° 对角线；握柄在左下，护手垂直于剑身，刃尖落在右上留白内', mustShow: ['深色外描边', '左上亮刃/右下暗刃', '独立护手与柄尾'] }
    case 'dagger': return { ...common, composition: '比剑更短更宽，刃身只占中上部 8–9 个基础像素，护手明显', mustShow: ['短刃', '横向护手', '紧手握柄'] }
    case 'spear': return { ...common, composition: '细长木杆从左下贯穿到右上，叶形矛头位于右上并带箍环', mustShow: ['长杆', '枪箍', '尖锐矛头'] }
    case 'pickaxe': return { ...common, composition: '木柄左下→右上，弧形双尖镐头横跨上部，中央与柄相接', mustShow: ['弯月形镐头', '左尖与右尖', '柄头绑箍'] }
    case 'axe': return { ...common, composition: '木柄左下→右上，单侧宽斧刃在右上向外鼓出，刃口一条亮边', mustShow: ['单侧斧刃', '刃口高光', '柄穿过斧眼'] }
    case 'shovel': return { ...common, composition: '细木柄左下→右上，右上为圆润铲头，中心略凹', mustShow: ['宽铲面', '柄颈', '圆角尖端'] }
    case 'hoe': return { ...common, composition: '木柄左下→右上，顶端短刃与柄近乎垂直并向外勾', mustShow: ['垂直钩刃', '细柄', '连接箍'] }
    case 'hammer': return { ...common, composition: '短柄左下→右上，右上为厚实的菱形/方形锤头，侧面带倒角', mustShow: ['大块锤头', '亮面与暗面', '短握柄'] }
    case 'staff': return { ...common, composition: '细长法杖左下→右上，顶端是环形/宝珠杖首，宝石居中', mustShow: ['杖首宝石', '杖首环或托', '长柄'] }
    case 'bow': return { ...common, composition: '弓身向右弯成弧，弓弦在左侧拉直，中部握把加粗', mustShow: ['弧形弓臂', '直弦', '握把'] }
    case 'shield': return { ...common, composition: '正面盾牌占满画布中部，上宽下尖，金属包边与中央徽记', mustShow: ['盾形轮廓', '包边', '中央纹章'] }
    case 'potion': return { ...common, composition: '圆肚玻璃瓶居中，细瓶颈与软木塞在上，液体占下半部', mustShow: ['瓶肚', '瓶颈与塞', '水平液面与反光'] }
    case 'food': return { ...common, composition: '圆润果实居中，顶部短梗与一片叶子，左上高光', mustShow: ['果实体块', '果梗/叶片', '高光与底部暗面'] }
    case 'gem': return { ...common, composition: '竖向六边形晶体居中，多切面明暗，左上最亮', mustShow: ['切面分区', '锐利轮廓', '亮点'] }
  }
}

export const ITEM_MATERIAL_NAMES = Object.keys(MATERIALS)
