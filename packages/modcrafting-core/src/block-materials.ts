/**
 * Pure, zero-dependency block material colours and procedural pixel tiles.
 * Kept independent of PNG codecs so bench/offline bundles never pull `fast-png`/`fflate`.
 */

export type MaterialRgb = [number, number, number]

const KEYWORD_COLORS: Array<[RegExp, MaterialRgb]> = [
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

export function keywordColor(id: string): MaterialRgb {
  const name = id.split(':')[1] ?? id
  for (const [pattern, color] of KEYWORD_COLORS) if (pattern.test(name)) return color
  return [140, 140, 140]
}

function hashText(text: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash || 1
}

export function proceduralBlockTexture(blockName: string, resolution = 16): { width: number; height: number; data: Uint8ClampedArray } {
  const name = blockName.split(":")[0] === blockName ? blockName : (blockName.split(":")[1] || blockName)
  const cleanName = blockName.includes(":") ? (blockName.split(":")[1] || name) : name
  const normalized = cleanName.replace(/_(stairs|slab|door|trapdoor|fence|fence_gate|wall|button|pressure_plate|sign)$/, "")
  const base = keywordColor("minecraft:" + cleanName)
  const pixels = new Uint8ClampedArray(resolution * resolution * 4)
  let state = hashText(cleanName)
  const random = () => {
    state ^= state << 13; state >>>= 0
    state ^= state >> 17
    state ^= state << 5; state >>>= 0
    return state / 0xffffffff
  }
  const isBricks = /brick/.test(cleanName)
  const isPlanks = /planks/.test(cleanName) || (/oak|spruce|birch|jungle|acacia|dark_oak|mangrove|cherry|bamboo|crimson|warped/.test(normalized) && /planks|stairs|slab|fence|door|trapdoor|sign/.test(cleanName))
  const isLog = /log|wood|stem|hyphae/.test(cleanName)
  const isMetal = /gold|iron|diamond|emerald|lapis|redstone|copper|netherite|quartz|amethyst/.test(cleanName)
  const isGlass = /glass|ice/.test(cleanName)
  const isLeaves = /leaves|moss|grass_block|azalea/.test(cleanName)
  const isNatural = /stone|cobble|andesite|diorite|granite|tuff|deepslate|blackstone|basalt|netherrack|dirt|gravel|sand|clay|terracotta|wool|concrete|snow|prismarine|end_stone|purpur/.test(cleanName)
  const shade = (factor: number): MaterialRgb => [
    Math.max(0, Math.min(255, Math.round(base[0] * factor))),
    Math.max(0, Math.min(255, Math.round(base[1] * factor))),
    Math.max(0, Math.min(255, Math.round(base[2] * factor)))
  ]
  for (let y = 0; y < resolution; y += 1) {
    for (let x = 0; x < resolution; x += 1) {
      let color: MaterialRgb
      const jitter = () => 0.92 + random() * 0.16
      if (isBricks) {
        const row = Math.floor(y / 4)
        const offset = row % 2 === 0 ? 0 : 4
        const mortarY = y % 4 === 0
        const mortarX = (x + offset) % 8 === 0
        if (mortarY || mortarX) color = shade(0.60 + random() * 0.08)
        else color = shade(jitter() * (y % 4 === 1 ? 1.10 : 1))
      } else if (isPlanks) {
        const seam = y % 4 === 0
        const nail = seam && x % 8 === 3
        if (seam || nail) color = shade(0.62 + random() * 0.06)
        else {
          const grain = 0.94 + 0.12 * Math.abs(Math.sin((x + Math.floor(y / 4) * 5) * 0.7))
          color = shade((0.94 + random() * 0.10) * grain)
        }
      } else if (isLog) {
        const ring = Math.abs(Math.sin((x + y * 0.35) * 0.9))
        color = shade(0.88 + ring * 0.16 + (random() - 0.5) * 0.08)
      } else if (isMetal) {
        const edge = Math.min(x, y, resolution - 1 - x, resolution - 1 - y)
        const shine = ((x + y) % 8 < 2) ? 1.14 : 1
        const factor = edge === 0 ? 1.22 : edge === 1 ? 0.84 : 0.98 + (random() - 0.5) * 0.07
        color = shade(factor * shine)
      } else if (isGlass) {
        const edge = Math.min(x, y, resolution - 1 - x, resolution - 1 - y)
        const streak = (x + y) % 7 === 0
        color = shade(edge === 0 ? 1.25 : streak ? 1.16 : 0.94)
      } else if (isLeaves) {
        color = shade(0.78 + random() * 0.42)
      } else if (isNatural) {
        color = shade(jitter() * 0.98)
      } else {
        color = shade(jitter())
      }
      const offset = (y * resolution + x) * 4
      pixels[offset] = color[0]
      pixels[offset + 1] = color[1]
      pixels[offset + 2] = color[2]
      pixels[offset + 3] = 255
    }
  }
  return { width: resolution, height: resolution, data: pixels }
}

export function blockMaterialBaseColor(id: string): MaterialRgb {
  return keywordColor(id)
}
