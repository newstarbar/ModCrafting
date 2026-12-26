import { buildItemRoles, inferItemArchetype, inferItemMaterial, itemRoleHex, ITEM_ARCHETYPES, type ItemArchetype } from './item-art.ts'
import { encodeRle } from './voxel-dsl.ts'
import type { VoxelDsl } from './voxel-dsl.ts'

/**
 * Hand-held 3D item model synthesis.
 *
 * The flat `item/handheld` parent is fine for a painted 16×16 card, but a mod
 * weapon or relic looks like paper from the side. These presets extrude the
 * same 16×16 pixel language into a shallow voxel slab: silhouette pixels are
 * two or three voxels deep, handles are rounder, and the icon's light/dark
 * roster is preserved in the atlas. The output is an ordinary VoxelDsl, so it
 * stays inspectable/editable in the existing voxel editor and compiler.
 *
 * Shape and palette language is original to this project. The display
 * transform numbers follow the vanilla `item/handheld` transform contract
 * (read from the local game jar at runtime, not redistributed here).
 */

export const HELD_ARCHETYPES = ITEM_ARCHETYPES
export type HeldArchetype = ItemArchetype

/** Same display numbers as vanilla `item/handheld`, with GUI/ground/fixed defaults. */
export const HELD_ITEM_DISPLAY = {
  gui: { rotation: [30, 225, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] },
  ground: { rotation: [0, 0, 0], translation: [0, 2, 0], scale: [0.5, 0.5, 0.5] },
  fixed: { rotation: [0, 180, 0], translation: [0, 0, 0], scale: [1, 1, 1] },
  thirdperson_righthand: { rotation: [0, -90, 55], translation: [0, 4, 0.5], scale: [0.85, 0.85, 0.85] },
  thirdperson_lefthand: { rotation: [0, 90, -55], translation: [0, 4, 0.5], scale: [0.85, 0.85, 0.85] },
  firstperson_righthand: { rotation: [0, -90, 25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] },
  firstperson_lefthand: { rotation: [0, 90, -25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] }
} as const

export type HeldModelInput = {
  archetype?: HeldArchetype
  material?: string
  description?: string
  itemId?: string
}

export type SynthesizedHeldModel = {
  archetype: HeldArchetype
  material: string
  voxel: VoxelDsl
  stats: { cells: number; depth: number; layers: number; symbols: number }
  note: string
}

function hexToRgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
}
function shadeHex(hex: string, factor: number): string {
  const [r, g, b] = hexToRgb(hex)
  const channel = (value: number) => Math.max(0, Math.min(255, Math.round(value * factor))).toString(16).padStart(2, '0')
  return '#' + channel(r) + channel(g) + channel(b)
}

const DEPTH = 3
function zRange(role: string): [number, number] {
  if (role === 'o' || role === 'G' || role === 'k' || role === 'x') return [1, 1]
  if (role === 'w' || role === 'W' || role === 'v') return [0, DEPTH - 1]
  if (role === 'a' || role === 'A' || role === 's' || role === 'g' || role === 'q') return [0, DEPTH - 1]
  return [1, DEPTH - 1]
}

/**
 * Build a shallow 3D hand-held model. The top-down icon grid becomes the XY
 * plane; image rows are flipped so the icon's tip is +Y in model space.
 */
export function synthesizeHeldVoxel(input: HeldModelInput = {}): SynthesizedHeldModel {
  const text = `${input.itemId ?? ''} ${input.description ?? ''}`
  const archetype = input.archetype ?? inferItemArchetype(text)
  const material = inferItemMaterial(text, archetype, input.material)
  const roles = buildItemRoles({ archetype, material })
  const usedRoles = [...new Set(roles.rows.join('').split('').filter(role => role !== '.'))].sort()
  const symbolOf = new Map(usedRoles.map((role, index) => [role, String.fromCharCode(97 + index)]))
  if (usedRoles.length > 26) throw new Error('HELD_MODEL_PALETTE: 模型色阶超过 26 个')
  const palette: VoxelDsl['palette'] = {}
  for (const role of usedRoles) {
    const color = itemRoleHex(role, material) ?? '#808080'
    const noisy = 'mlhdqWVv'.includes(role)
    palette[symbolOf.get(role)!] = role === 'o'
      ? { color, pattern: 'flat' }
      : { color, pattern: noisy ? 'noise' : 'flat', top: shadeHex(color, 1.14), side: color, bottom: shadeHex(color, 0.82) }
  }
  const layers: string[] = []
  let cells = 0
  for (let layerY = 0; layerY < 16; layerY += 1) {
    const imageY = 15 - layerY
    const row: string[] = []
    for (let x = 0; x < 16; x += 1) {
      const role = roles.rows[imageY][x]
      if (role === '.') { row.push('.', '.', '.'); continue }
      const symbol = symbolOf.get(role)!
      const [z0, z1] = zRange(role)
      cells += 1
      for (let z = 0; z < DEPTH; z += 1) row.push(z >= z0 && z <= z1 ? symbol : '.')
    }
    layers.push(encodeRle(row))
  }
  const voxel: VoxelDsl = {
    version: 1,
    size: [16, 16, DEPTH],
    palette,
    layers,
    texture: { mode: 'shaded', resolution: 16 },
    optimize: { merge: true, quantize: 0, downscale: 1, removeFloating: false, maxCuboids: 1500 }
  }
  return {
    archetype, material, voxel,
    stats: { cells, depth: DEPTH, layers: layers.length, symbols: usedRoles.length },
    note: `已按 ${archetype}/${material} 图元挤出 ${DEPTH} 格厚的手持体素模型（${cells} 个轮廓像素）；图标色阶与明暗关系保持不变。`
  }
}
