import type { RGBAImage } from './texture-core.ts'
import { layoutEntityBoxes, type EntityAppearance, type EntityBox, type EntityTextureSize, type EntityUvRegion } from './entity-appearance.ts'

/**
 * Deterministic creature skin painter for custom box rigs.
 *
 * Hand-drawn box UVs are the hardest part of making a mob look deliberate: a
 * plain fill reads as a stack of cardboard boxes, while random noise destroys
 * the silhouette. This module paints each face with a small material system —
 * lit top, shaded underside, darker seam, belly panel, paw bands, feather/scale
 * patterns and face features on the head's front face. It is deliberately
 * stylised pixel art, not a texture-model hallucination, and it always writes
 * exactly into the same UV regions the renderer samples.
 *
 * Pure module (no Node APIs) so the Node workspace and browser share it.
 */

export const ENTITY_COLOR_THEME_IDS = ['forest', 'frost', 'ember', 'abyss', 'royal', 'stone', 'jade', 'gold', 'sakura', 'shadow'] as const
export type EntityColorThemeId = typeof ENTITY_COLOR_THEME_IDS[number]
export type EntityColorTheme = {
  id: EntityColorThemeId
  name: string
  fur: string
  belly: string
  dark: string
  accent: string
  eye: string
  pupil: string
  paw: string
  horn: string
  pattern: 'plain' | 'spots' | 'stripes' | 'scales'
}

export const ENTITY_COLOR_THEMES: readonly EntityColorTheme[] = [
  { id: 'forest', name: '林地棕', fur: '#8b5a34', belly: '#e6cfa4', dark: '#3f2819', accent: '#4f9b69', eye: '#ffe27a', pupil: '#17120e', paw: '#352218', horn: '#d9c7a0', pattern: 'plain' },
  { id: 'frost', name: '霜原蓝', fur: '#8fb6cf', belly: '#eef7fb', dark: '#3f607b', accent: '#5ed0e8', eye: '#d8fbff', pupil: '#0e1c28', paw: '#2f4b63', horn: '#f3fbff', pattern: 'spots' },
  { id: 'ember', name: '余烬红', fur: '#b4462e', belly: '#f0b46b', dark: '#4d1b18', accent: '#ff9d2e', eye: '#ffe066', pupil: '#1c0d0a', paw: '#34100e', horn: '#ffd38a', pattern: 'stripes' },
  { id: 'abyss', name: '深渊紫', fur: '#4d3a7a', belly: '#bca9e8', dark: '#1e1638', accent: '#53d8d0', eye: '#9bfff5', pupil: '#0c0818', paw: '#19122e', horn: '#d9d2f2', pattern: 'spots' },
  { id: 'royal', name: '王庭蓝', fur: '#2f4f9e', belly: '#d6e2ff', dark: '#17234d', accent: '#e8bd4a', eye: '#ffe68a', pupil: '#10142a', paw: '#151d3a', horn: '#f1d27a', pattern: 'scales' },
  { id: 'stone', name: '苔石绿', fur: '#7b8382', belly: '#b8c0b8', dark: '#3f4644', accent: '#6c9a56', eye: '#d7ff8c', pupil: '#121713', paw: '#343a38', horn: '#d4d8d0', pattern: 'scales' },
  { id: 'jade', name: '翠玉青', fur: '#3b947d', belly: '#ddf3dc', dark: '#1b4a41', accent: '#f0d36a', eye: '#fff3a6', pupil: '#0d1f1a', paw: '#173b33', horn: '#e9e1b7', pattern: 'stripes' },
  { id: 'gold', name: '赤金砂', fur: '#c69a3a', belly: '#f8e6ae', dark: '#5b3c14', accent: '#f4f0d8', eye: '#fff8cf', pupil: '#20160a', paw: '#49300f', horn: '#fff2bd', pattern: 'spots' },
  { id: 'sakura', name: '樱粉白', fur: '#e9a7b8', belly: '#fdf1f2', dark: '#8c4e67', accent: '#c45e86', eye: '#6a3659', pupil: '#22101c', paw: '#7a4058', horn: '#fff4e3', pattern: 'plain' },
  { id: 'shadow', name: '暗影黑', fur: '#3a3446', belly: '#8d82a6', dark: '#15121d', accent: '#b35ce0', eye: '#e6a8ff', pupil: '#09060e', paw: '#0f0c14', horn: '#c7b8d9', pattern: 'stripes' }
]

export function entityColorTheme(id: EntityColorThemeId | string | undefined): EntityColorTheme {
  return ENTITY_COLOR_THEMES.find(theme => theme.id === id) ?? ENTITY_COLOR_THEMES[0]
}

type Rgb = [number, number, number]
function parseHex(hex: string): Rgb { return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] }
function clamp(value: number): number { return Math.max(0, Math.min(255, Math.round(value))) }
function mix(a: Rgb, b: Rgb, amount: number): Rgb { return [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount] }
function scale(color: Rgb, factor: number): Rgb { return [clamp(color[0] * factor), clamp(color[1] * factor), clamp(color[2] * factor)] }
function hash(x: number, y: number, salt: number): number {
  let value = Math.imul(x + 1, 0x9e3779b1) ^ Math.imul(y + 5, 0x85ebca6b) ^ Math.imul(salt + 11, 0xc2b2ae35)
  value ^= value >>> 16; value = Math.imul(value, 0x7feb352d); value ^= value >>> 15; value = Math.imul(value, 0x846ca68b); value ^= value >>> 16
  return (value >>> 0) / 4294967296
}

type PartRole = 'head' | 'snout' | 'ear' | 'wing' | 'tail' | 'body' | 'limb' | 'horn' | 'belly' | 'default'
function partRole(box: EntityBox): PartRole {
  const text = `${box.id} ${box.name}`.toLowerCase()
  if (/beak|snout|muzzle|口鼻|喙/.test(text)) return 'snout'
  if (/ear|耳/.test(text)) return 'ear'
  if (/wing|翼/.test(text)) return 'wing'
  if (/tail|尾/.test(text)) return 'tail'
  if (/horn|crest|角|冠|鬃/.test(text)) return 'horn'
  if (/head|skull|neck|头|颈/.test(text)) return 'head'
  if (/belly|chest|胸腹|肚/.test(text)) return 'belly'
  if (/body|torso|trunk|pelvis|躯干|骨盆/.test(text)) return 'body'
  if (/arm|leg|paw|claw|foot|foot|hand|腿|臂|爪|脚|拳/.test(text)) return 'limb'
  return 'default'
}

type Rect = { x: number; y: number; w: number; h: number }
type BoxFaces = { top: Rect; bottom: Rect; sideA: Rect; front: Rect; sideB: Rect; back: Rect }
function boxFaces(box: EntityBox, region: EntityUvRegion): BoxFaces {
  // Paint in whole texture pixels. Box sizes may be halves; rounding face
  // rectangles independently would spill into a neighbouring island.
  const w = Math.max(1, Math.floor(box.size[0])), h = Math.max(1, Math.floor(box.size[1])), d = Math.max(1, Math.floor(box.size[2]))
  const u = region.x, v = region.y
  return {
    top: { x: u + d, y: v, w, h: d },
    bottom: { x: u + d + w, y: v, w, h: d },
    sideA: { x: u, y: v + d, w: d, h },
    front: { x: u + d, y: v + d, w, h },
    sideB: { x: u + d + w, y: v + d, w: d, h },
    back: { x: u + 2 * d + w, y: v + d, w, h }
  }
}

function fillImage(image: RGBAImage, x: number, y: number, color: Rgb, alpha = 255): void {
  // Fractional feature coordinates (e.g. a face width of 2.5) must snap to a
  // pixel; writing at a fractional RGBA byte offset corrupts neighbouring pixels.
  const px = Math.floor(x), py = Math.floor(y)
  if (px < 0 || py < 0 || px >= image.width || py >= image.height) return
  const index = (py * image.width + px) * 4
  image.data[index] = clamp(color[0]); image.data[index + 1] = clamp(color[1]); image.data[index + 2] = clamp(color[2]); image.data[index + 3] = alpha
}
function pixel(image: RGBAImage, x: number, y: number): Rgb | null {
  if (x < 0 || y < 0 || x >= image.width || y >= image.height) return null
  const index = (y * image.width + x) * 4
  return image.data[index + 3] ? [image.data[index], image.data[index + 1], image.data[index + 2]] : null
}

function patternColor(theme: EntityColorTheme, pattern: EntityColorTheme['pattern'], x: number, y: number, salt: number): Rgb | null {
  if (pattern === 'stripes') return (y % 3 === 0) ? mix(parseHex(theme.fur), parseHex(theme.dark), 0.45) : null
  if (pattern === 'spots') return hash(Math.floor(x / 2), Math.floor(y / 2), salt) > 0.78 ? mix(parseHex(theme.fur), parseHex(theme.accent), 0.55) : null
  if (pattern === 'scales') return ((x + y) % 2 === 0) ? mix(parseHex(theme.fur), parseHex(theme.accent), 0.14) : null
  return null
}

export type PaintedEntitySkin = {
  image: RGBAImage
  theme: EntityColorTheme
  regions: EntityUvRegion[]
}

/**
 * Paints a complete custom-rig skin. `themeId` accepts an id or a Chinese/English
 * keyword; any unknown value falls back to the forest theme.
 */
export function paintEntityAppearanceSkin(appearance: Pick<EntityAppearance, 'mode' | 'boxes' | 'textureSize'> | EntityAppearance, themeId: EntityColorThemeId | string = 'forest'): PaintedEntitySkin {
  if (appearance.mode !== 'custom' || !appearance.boxes.length) throw new Error('自动皮肤只适用于自定义方块模型；基础皮肤请按原版 UV 绘制')
  const boxes = appearance.boxes as EntityBox[]
  const layout = layoutEntityBoxes(boxes, appearance.textureSize as EntityTextureSize)
  const [width, height] = layout.textureSize
  const image: RGBAImage = { width, height, data: new Uint8ClampedArray(width * height * 4) }
  const keywords = `${themeId}`.toLowerCase()
  const alias: Array<[RegExp, EntityColorThemeId]> = [[/霜|冰|blue|cold/, 'frost'], [/火|焰|red|fire/, 'ember'], [/紫|暗|void|purple/, 'abyss'], [/蓝|金|royal|knight/, 'royal'], [/石|岩|苔|stone/, 'stone'], [/玉|绿|jade|leaf/, 'jade'], [/黄|金砂|sand|desert/, 'gold'], [/樱|粉|pink|sakura/, 'sakura'], [/黑|影|shadow|night/, 'shadow'], [/林|棕|木|forest|fox/, 'forest']]
  const resolvedId = (ENTITY_COLOR_THEME_IDS as readonly string[]).includes(keywords) ? keywords as EntityColorThemeId : alias.find(([pattern]) => pattern.test(keywords))?.[1] ?? 'forest'
  const theme = entityColorTheme(resolvedId)
  const fur = parseHex(theme.fur), belly = parseHex(theme.belly), dark = parseHex(theme.dark), accent = parseHex(theme.accent), paw = parseHex(theme.paw), horn = parseHex(theme.horn)
  const eye = parseHex(theme.eye), pupil = parseHex(theme.pupil)

  boxes.forEach((box, boxIndex) => {
    const region = layout.regions.find(candidate => candidate.boxId === box.id)!
    const faces = boxFaces(box, region)
    const role = partRole(box)
    const base = role === 'snout' || role === 'belly' ? belly : role === 'horn' || role === 'ear' ? horn : role === 'wing' ? mix(fur, accent, 0.5) : role === 'limb' ? mix(fur, dark, 0.18) : fur
    const paintRect = (rect: Rect, face: keyof BoxFaces) => {
      for (let oy = 0; oy < rect.h; oy += 1) for (let ox = 0; ox < rect.w; ox += 1) {
        const x = rect.x + ox, y = rect.y + oy
        let tone = 1
        if (face === 'top') tone = 1.12
        else if (face === 'bottom') tone = 0.78
        else if (face === 'sideA') tone = 0.92
        else if (face === 'sideB') tone = 0.88
        const grain = (hash(x, y, boxIndex * 31 + 7) - 0.5) * (role === 'horn' || role === 'ear' ? 0.04 : 0.1) + 1
        let color = scale(base, tone * grain)
        if (face === 'top' || face === 'back' || face === 'sideA' || face === 'sideB') {
          const marked = patternColor(theme, theme.pattern, ox, oy, boxIndex * 17 + 3)
          if (marked) color = scale(marked, tone * grain)
        }
        // 1 px seam around every face makes adjacent boxes read as separate forms.
        if (ox === 0 || oy === 0 || ox === rect.w - 1 || oy === rect.h - 1) color = mix(color, dark, 0.42)
        fillImage(image, x, y, color)
      }
    }
    (Object.keys(faces) as Array<keyof BoxFaces>).forEach(face => paintRect(faces[face], face))

    // Belly panel on the torso front, limb cuffs, feather/tail bands.
    const front = faces.front
    if (role === 'body' || role === 'belly') {
      const bx = front.x + Math.max(1, Math.floor(front.w * 0.24)), bw = Math.max(2, Math.floor(front.w * 0.52))
      const by = front.y + Math.max(1, Math.floor(front.h * 0.2)), bh = Math.max(2, Math.floor(front.h * 0.72))
      for (let y = by; y < Math.min(front.y + front.h - 1, by + bh); y += 1) for (let x = bx; x < Math.min(front.x + front.w - 1, bx + bw); x += 1) {
        const edge = x === bx || x === bx + bw - 1 || y === by || y === by + bh - 1
        fillImage(image, x, y, scale(edge ? mix(belly, dark, 0.28) : belly, 1 + (hash(x, y, 71) - 0.5) * 0.06))
      }
      if (front.w >= 6) for (let y = by + 1; y < Math.min(front.y + front.h - 1, by + bh - 1); y += 2) fillImage(image, front.x + Math.floor(front.w / 2), y, mix(belly, accent, 0.55))
    }
    if (role === 'limb' && front.h >= 4) {
      const cuff = Math.max(1, Math.floor(front.h * 0.24))
      for (let x = front.x + 1; x < front.x + front.w - 1; x += 1) for (let y = front.y + front.h - cuff; y < front.y + front.h - 1; y += 1) fillImage(image, x, y, scale(paw, 1 + (hash(x, y, 5) - 0.5) * 0.08))
      if (front.w >= 4) for (let x = front.x + 2; x < front.x + front.w - 2; x += 2) fillImage(image, x, front.y + front.h - cuff - 1, mix(fur, accent, 0.35))
    }
    if ((role === 'wing' || role === 'tail') && front.h >= 4) {
      for (let oy = 2; oy < front.h - 1; oy += 3) for (let ox = 1; ox < front.w - 1; ox += 1) fillImage(image, front.x + ox, front.y + oy, mix(scale(base, 0.86), accent, 0.4))
      if (role === 'tail' && front.w >= 3) for (let ox = 1; ox < front.w - 1; ox += 1) fillImage(image, front.x + ox, front.y + front.h - 2, mix(accent, belly, 0.25))
    }
    if (role === 'snout' && front.h >= 3) {
      const nx = front.x + Math.floor(front.w / 2), ny = front.y + Math.max(1, Math.floor(front.h * 0.35))
      fillImage(image, nx - (front.w >= 5 ? 1 : 0), ny, scale(dark, 0.8))
      if (front.w >= 5) fillImage(image, nx, ny, scale(dark, 0.8))
      for (let ox = 1; ox < front.w - 1; ox += 1) fillImage(image, front.x + ox, front.y + front.h - 2, mix(dark, theme.fur === theme.belly ? dark : accent, 0.2))
    }
    if (role === 'ear' && front.h >= 4) {
      const ix = 1, ix2 = front.w - 2, iy = Math.max(1, Math.floor(front.h * 0.3))
      for (let oy = iy; oy < front.h - 1; oy += 1) {
        fillImage(image, front.x + ix, front.y + oy, mix(belly, accent, 0.4))
        if (ix2 !== ix) fillImage(image, front.x + ix2, front.y + oy, mix(belly, accent, 0.4))
      }
    }
    if (role === 'head' && front.w >= 4 && front.h >= 4) {
      const eyeSize = front.w >= 9 && front.h >= 7 ? 2 : 1
      const eyeY = front.y + Math.max(1, Math.floor(front.h * 0.32))
      const places = front.w >= 8 ? [front.x + Math.max(1, Math.floor(front.w * 0.2)), front.x + Math.min(front.w - 1 - eyeSize, Math.ceil(front.w * 0.8) - eyeSize)] : [front.x + 1, front.x + front.w - 1 - eyeSize]
      for (const ex of places) {
        for (let dy = 0; dy < eyeSize; dy += 1) for (let dx = 0; dx < eyeSize; dx += 1) fillImage(image, ex + dx, eyeY + dy, dy === eyeSize - 1 && dx === 0 ? eye : (eyeSize === 2 ? mix(eye, pupil, dx === 0 ? 0.0 : 0.35) : pupil))
        fillImage(image, ex + (eyeSize === 2 ? 1 : 0), eyeY + (eyeSize === 2 ? 0 : 0), pupil)
        // A bright 1 px catch-light above the iris is what makes the face alive.
        fillImage(image, ex, eyeY, scale(eye, 1.06))
      }
      const noseX = front.x + Math.floor(front.w / 2), noseY = eyeY + Math.max(2, Math.floor(front.h * 0.28))
      if (noseY < front.y + front.h - 2) {
        fillImage(image, noseX - (front.w >= 7 ? 1 : 0), noseY, dark)
        if (front.w >= 7) fillImage(image, noseX, noseY, dark)
        if (front.w >= 5) for (const dx of [-1, 0, 1]) fillImage(image, noseX + dx, noseY + 1, mix(dark, accent, 0.15))
      }
      if (front.h >= 7) {
        const browY = eyeY - 1
        for (const ex of places) for (let dx = 0; dx < eyeSize + 1; dx += 1) fillImage(image, ex + dx, browY, mix(fur, dark, 0.55))
      }
    }
  })
  return { image, theme, regions: layout.regions }
}

/** Paints one rig preset in one call. */
export function paintRigPreset(boxes: EntityBox[], theme: EntityColorThemeId | string = 'forest', requested?: EntityTextureSize): PaintedEntitySkin {
  const layout = layoutEntityBoxes(boxes, requested)
  return paintEntityAppearanceSkin({ mode: 'custom', textureSize: layout.textureSize, boxes }, theme)
}

/** Swatches for a theme picker, in the same order as ENTITY_COLOR_THEMES. */
export function entityThemeSwatches(): Array<{ id: EntityColorThemeId; name: string; colors: string[] }> {
  return ENTITY_COLOR_THEMES.map(theme => ({ id: theme.id, name: theme.name, colors: [theme.fur, theme.belly, theme.dark, theme.accent, theme.eye] }))
}

export function entitySkinDataUrl(image: RGBAImage, canvasFactory: (width: number, height: number) => { getContext(type: '2d'): { putImageData(data: ImageData, x: number, y: number): void } | null; toDataURL(type: string): string }): string | undefined {
  const canvas = canvasFactory(image.width, image.height), context = canvas.getContext('2d')
  if (!context) return undefined
  context.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
  return canvas.toDataURL('image/png')
}

/** Exposed for tests/rendering tools that want to read a painted pixel. */
export function entitySkinPixel(image: RGBAImage, x: number, y: number): Rgb | null { return pixel(image, x, y) }
