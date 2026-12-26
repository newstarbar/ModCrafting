import { z } from 'zod'

export const ENTITY_APPEARANCE_VERSION = 1
export const ENTITY_BASE_TEXTURES = { pig: [64, 32], zombie: [64, 64] } as const
export type EntityBase = keyof typeof ENTITY_BASE_TEXTURES
export type EntityTextureSize = [number, number]
export type EntityVector = [number, number, number]
export const entityMotions = ['none', 'walk_left', 'walk_right', 'knee_left', 'knee_right', 'arm_left', 'arm_right'] as const
export const entityAnimationTriggers = ['idle', 'walk', 'attack', 'use', 'hurt', 'manual'] as const
export type EntityAnimationTrigger = typeof entityAnimationTriggers[number]
export type EntityAnimationEasing = 'linear' | 'smooth'
export type EntityKeyframe = { time: number; value: EntityVector; easing?: EntityAnimationEasing }
export type EntityAnimationTrack = { bone: string; type: 'rotation' | 'translation' | 'scale'; keys: EntityKeyframe[] }
export type EntityAnimationClip = {
  name: string
  /** Seconds; keyframes run from 0 to duration. */
  duration: number
  loop: boolean
  trigger: EntityAnimationTrigger
  tracks: EntityAnimationTrack[]
}
export type EntityBox = {
  id: string
  name: string
  origin: EntityVector
  size: EntityVector
  pivot: EntityVector
  rotation: EntityVector
  parent?: string
  motion?: typeof entityMotions[number]
  deathRotation?: EntityVector
  mirror?: boolean
  /** Preview-only pose offsets produced by sampleEntityAnimationPose; never persisted. */
  translation?: EntityVector
  scale?: EntityVector
}
export type EntityAppearance = {
  version: 1
  mode: 'base' | 'custom'
  textureSize: EntityTextureSize
  boxes: EntityBox[]
  animations?: EntityAnimationClip[]
}
export type EntityUvRegion = {
  boxId: string
  name: string
  x: number
  y: number
  width: number
  height: number
  u: number
  v: number
}
export type EntitySkinPartId = string
export type EntitySkinPart = {
  id: EntitySkinPartId
  name: string
  x: number
  y: number
  width: number
  height: number
}
const coordinate = z.number().finite().min(-128).max(128)
const triplet = z.tuple([coordinate, coordinate, coordinate])
const positive = z.number().finite().min(1).max(64)
const dimensions = z.tuple([positive, positive, positive])
const rotation = z.tuple([z.number().finite().min(-180).max(180), z.number().finite().min(-180).max(180), z.number().finite().min(-180).max(180)])
const textureSize = z.tuple([z.number().int().min(16).max(512), z.number().int().min(16).max(512)])
const animationValue = z.tuple([z.number().finite().min(-360).max(360), z.number().finite().min(-360).max(360), z.number().finite().min(-360).max(360)])
const animationKeyframeSchema = z.object({
  time: z.number().finite().min(0).max(10),
  value: animationValue,
  easing: z.enum(['linear', 'smooth']).optional()
}).strict()
export const entityAnimationTrackSchema = z.object({
  bone: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
  type: z.enum(['rotation', 'translation', 'scale']),
  keys: z.array(animationKeyframeSchema).min(2).max(32)
}).strict()
export const entityAnimationClipSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,23}$/),
  duration: z.number().finite().min(0.1).max(10),
  loop: z.boolean(),
  trigger: z.enum(entityAnimationTriggers),
  tracks: z.array(entityAnimationTrackSchema).min(1).max(48)
}).strict()
export const entityBoxSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
  name: z.string().trim().min(1).max(40),
  origin: triplet,
  size: dimensions,
  pivot: triplet,
  rotation,
  parent: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/).optional(),
  motion: z.enum(entityMotions).optional(),
  deathRotation: rotation.optional(),
  mirror: z.boolean().optional()
}).strict()
export const entityAppearanceSchema = z.object({
  version: z.literal(1),
  mode: z.enum(['base', 'custom']),
  textureSize,
  boxes: z.array(entityBoxSchema).max(32),
  animations: z.array(entityAnimationClipSchema).max(16).optional()
}).strict().superRefine((value, context) => {
  if (value.mode === 'base' && value.boxes.length) context.addIssue({ code: 'custom', path: ['boxes'], message: '基础外观不使用自定义方块部件' })
  if (value.mode === 'custom' && !value.boxes.length) context.addIssue({ code: 'custom', path: ['boxes'], message: '自定义外观至少需要一个方块部件' })
  if (value.mode === 'base' && value.animations?.length) context.addIssue({ code: 'custom', path: ['animations'], message: '动作需要自定义方块模型；基础皮肤沿用原版骨骼' })
  const ids = new Set<string>()
  for (const box of value.boxes) {
    if (ids.has(box.id)) context.addIssue({ code: 'custom', path: ['boxes'], message: `部件 ID 重复：${box.id}` })
    ids.add(box.id)
  }
  if (value.mode === 'custom') {
    try {
      orderedEntityBoxes(value.boxes as EntityBox[])
      layoutEntityBoxes(value.boxes as EntityBox[], value.textureSize as EntityTextureSize)
    } catch (cause) {
      context.addIssue({ code: 'custom', path: ['boxes'], message: (cause as Error).message })
    }
  }
  const clipNames = new Set<string>()
  value.animations?.forEach((clip, index) => {
    const path = ['animations', index]
    if (clipNames.has(clip.name)) context.addIssue({ code: 'custom', path: [...path, 'name'], message: `动作名称重复：${clip.name}` })
    clipNames.add(clip.name)
    clip.tracks.forEach((track, trackIndex) => {
      const at = [...path, 'tracks', trackIndex]
      if (!ids.has(track.bone)) context.addIssue({ code: 'custom', path: [...at, 'bone'], message: `动作 ${clip.name} 引用了不存在的部件：${track.bone}` })
      const keys = track.keys
      if (Math.abs(keys[0].time) > 1e-6) context.addIssue({ code: 'custom', path: [...at, 'keys', 0, 'time'], message: '关键帧必须从 time=0 开始' })
      if (Math.abs(keys[keys.length - 1].time - clip.duration) > 1e-6) context.addIssue({ code: 'custom', path: [...at, 'keys', keys.length - 1, 'time'], message: '最后一个关键帧的 time 必须等于动作 duration' })
      for (let keyIndex = 1; keyIndex < keys.length; keyIndex += 1) {
        if (keys[keyIndex].time <= keys[keyIndex - 1].time) context.addIssue({ code: 'custom', path: [...at, 'keys', keyIndex, 'time'], message: '关键帧时间必须严格递增' })
      }
      if (track.type === 'scale' && keys.some(key => key.value.some(component => Number(component) < 0.05 || Number(component) > 4))) {
        context.addIssue({ code: 'custom', path: [...at, 'keys'], message: 'scale 关键帧范围应在 0.05–4 之间（1 为原始大小）' })
      }
    })
  })
})

export function baseTextureSize(baseEntity: unknown): EntityTextureSize {
  return [...(ENTITY_BASE_TEXTURES[baseEntity === 'zombie' ? 'zombie' : 'pig'])] as EntityTextureSize
}

// Vanilla zombie skins reuse the right arm/leg UV islands for both sides, so the lower half of the 64×64 texture stays unused.
const ZOMBIE_SKIN_PARTS: readonly EntitySkinPart[] = [
  { id: 'head', name: '头部', x: 0, y: 0, width: 32, height: 16 },
  { id: 'body', name: '躯干', x: 16, y: 16, width: 24, height: 16 },
  { id: 'arm', name: '手臂', x: 40, y: 16, width: 16, height: 16 },
  { id: 'leg', name: '腿部', x: 0, y: 16, width: 16, height: 16 }
]

export function baseSkinParts(baseEntity: unknown): EntitySkinPart[] {
  return baseEntity === 'zombie' ? ZOMBIE_SKIN_PARTS.map(part => ({ ...part })) : []
}

export function newEntityAppearance(baseEntity: unknown): EntityAppearance {
  return { version: ENTITY_APPEARANCE_VERSION, mode: 'base', textureSize: baseTextureSize(baseEntity), boxes: [] }
}

export function defaultEntityBox(index: number): EntityBox {
  return {
    id: `part_${index}`,
    name: `部件 ${index + 1}`,
    origin: [-4, -20, -4],
    size: [8, 8, 8],
    pivot: [0, -16, 0],
    rotation: [0, 0, 0],
    mirror: false
  }
}

export function orderedEntityBoxes(boxes: EntityBox[]): EntityBox[] {
  const byId = new Map(boxes.map(box => [box.id, box]))
  if (byId.size !== boxes.length) throw new Error('部件 ID 不能重复')
  const active = new Set<string>(), done = new Set<string>(), result: EntityBox[] = []
  const visit = (box: EntityBox) => {
    if (done.has(box.id)) return
    if (active.has(box.id)) throw new Error(`父子关节不能循环连接：${box.name}`)
    active.add(box.id)
    if (box.parent) {
      const parent = byId.get(box.parent)
      if (!parent) throw new Error(`部件 ${box.name} 的父级不存在：${box.parent}`)
      visit(parent)
    }
    active.delete(box.id)
    done.add(box.id)
    result.push(box)
  }
  boxes.forEach(visit)
  return result
}

function rotateEntityVector([x, y, z]: EntityVector, degrees: EntityVector): EntityVector {
  const [rx, ry, rz] = degrees.map(value => value * Math.PI / 180)
  const y1 = y * Math.cos(rx) - z * Math.sin(rx), z1 = y * Math.sin(rx) + z * Math.cos(rx)
  const x2 = x * Math.cos(ry) + z1 * Math.sin(ry), z2 = -x * Math.sin(ry) + z1 * Math.cos(ry)
  return [x2 * Math.cos(rz) - y1 * Math.sin(rz), x2 * Math.sin(rz) + y1 * Math.cos(rz), z2]
}

// Authored pivots stay in unposed model space; ModelPart applies local X, then Y, then Z rotation.
export function transformEntityPoint(boxes: EntityBox[], boxId: string, point: EntityVector): EntityVector {
  const byId = new Map(orderedEntityBoxes(boxes).map(box => [box.id, box]))
  let box = byId.get(boxId), result: EntityVector = [...point]
  if (!box) throw new Error(`部件不存在：${boxId}`)
  while (box) {
    const scaled = result.map((value, axis) => value - box!.pivot[axis]) as EntityVector
    const withScale = box.scale ? scaled.map((value, axis) => value * box.scale![axis]) as EntityVector : scaled
    const rotated = rotateEntityVector(withScale, box.rotation)
    const withTranslation = box.translation ? rotated.map((value, axis) => value + box.translation![axis]) as EntityVector : rotated
    result = withTranslation.map((value, axis) => value + box!.pivot[axis]) as EntityVector
    box = box.parent ? byId.get(box.parent) : undefined
  }
  return result
}

export function entityBoxMotion(box: EntityBox): NonNullable<EntityBox['motion']> {
  return box.motion ?? (box.id.startsWith('leg_') && !box.parent ? (box.id.includes('right') ? 'walk_right' : 'walk_left') : 'none')
}

export function poseEntityBoxes(boxes: EntityBox[], limbFrequency: number, limbAmplitude: number, deathProgress = 0): EntityBox[] {
  const t = Math.max(0, Math.min(1, deathProgress)), death = t * t * (3 - 2 * t)
  const wave = Math.cos(limbFrequency), amplitude = limbAmplitude * (1 - death)
  return boxes.map(box => {
    const motion = entityBoxMotion(box)
    const angle = motion === 'walk_left' ? wave * 0.7 : motion === 'walk_right' ? -wave * 0.7
      : motion === 'knee_left' ? Math.max(0, -wave) * 0.9 : motion === 'knee_right' ? Math.max(0, wave) * 0.9
        : motion === 'arm_left' ? -wave * 0.35 : motion === 'arm_right' ? wave * 0.35 : 0
    return { ...box, rotation: box.rotation.map((value, axis) => value + (axis === 0 ? angle * amplitude * 180 / Math.PI : 0) + (box.deathRotation?.[axis] ?? 0) * death) as EntityVector }
  })
}

export function articulatedHumanoidBoxes(): EntityBox[] {
  const box = (id: string, name: string, origin: EntityVector, size: EntityVector, pivot: EntityVector, parent?: string, motion: EntityBox['motion'] = 'none'): EntityBox => ({ id, name, origin, size, pivot, rotation: [0, 0, 0], ...(parent ? { parent } : {}), motion })
  return [
    box('pelvis', '骨盆', [-5, -20, -3], [10, 4, 6], [0, -16, 0]),
    box('torso', '躯干 / 腰关节', [-6, -32, -3], [12, 12, 6], [0, -20, 0], 'pelvis'),
    box('head', '头部 / 颈关节', [-4, -40, -4], [8, 8, 8], [0, -32, 0], 'torso'),
    box('arm_left_upper', '左大臂 / 肩关节', [-10, -32, -2], [4, 8, 4], [-6, -30, 0], 'torso', 'arm_left'),
    box('arm_left_lower', '左小臂 / 肘关节', [-10, -24, -2], [4, 8, 4], [-8, -24, 0], 'arm_left_upper'),
    box('arm_right_upper', '右大臂 / 肩关节', [6, -32, -2], [4, 8, 4], [6, -30, 0], 'torso', 'arm_right'),
    box('arm_right_lower', '右小臂 / 肘关节', [6, -24, -2], [4, 8, 4], [8, -24, 0], 'arm_right_upper'),
    box('leg_left_upper', '左大腿 / 髋关节', [-5, -16, -2], [4, 8, 4], [-3, -16, 0], 'pelvis', 'walk_left'),
    box('leg_left_lower', '左小腿 / 膝关节', [-5, -8, -2], [4, 8, 4], [-3, -8, 0], 'leg_left_upper', 'knee_left'),
    box('leg_right_upper', '右大腿 / 髋关节', [1, -16, -2], [4, 8, 4], [3, -16, 0], 'pelvis', 'walk_right'),
    box('leg_right_lower', '右小腿 / 膝关节', [1, -8, -2], [4, 8, 4], [3, -8, 0], 'leg_right_upper', 'knee_right')
  ]
}

/**
 * Minecraft box UV nets are 2*(width+depth) by (height+depth).
 * Pack them into a deterministic square atlas so both the browser and generated Java use the same coordinates.
 */
export function layoutEntityBoxes(boxes: EntityBox[], requested?: EntityTextureSize): { textureSize: EntityTextureSize; regions: EntityUvRegion[] } {
  if (!boxes.length) throw new Error('自定义外观至少需要一个方块部件')
  if (boxes.length > 32) throw new Error('自定义外观最多支持 32 个方块部件')
  const nets = boxes.map((box, index) => {
    const [width, height, depth] = box.size
    const w = Math.ceil(2 * (width + depth))
    const h = Math.ceil(height + depth)
    if (w > 512 || h > 512) throw new Error(`部件 ${box.name} 的 UV 尺寸超过 512，请缩小方块`)
    return { index, box, w, h, x: 2, y: 2 }
  })
  if (requested) {
    const size = Math.max(requested[0], requested[1])
    const packed = pack(nets, size)
    if (!packed) throw new Error(`方块部件无法放入 ${size}×${size} 纹理；请减少部件或缩小尺寸`)
    return { textureSize: [size, size], regions: packed }
  }
  for (const size of [64, 128, 256, 512]) {
    const packed = pack(nets, size)
    if (packed) return { textureSize: [size, size], regions: packed }
  }
  throw new Error('部件过多或尺寸过大，无法放入 512×512 纹理；请减少方块或缩小尺寸')
}

export function customTextureSize(): EntityTextureSize { return [256, 256] }

function pack(nets: Array<{ index: number; box: EntityBox; w: number; h: number; x: number; y: number }>, size: number): EntityUvRegion[] | undefined {
  const gap = 2
  const ordered = [...nets].sort((a, b) => b.h - a.h || a.index - b.index)
  let x = gap, y = gap, rowHeight = 0
  const placed = new Map<number, { x: number; y: number }>()
  for (const net of ordered) {
    if (net.w + gap * 2 > size || net.h + gap * 2 > size) return undefined
    if (x + net.w + gap > size) { x = gap; y += rowHeight + gap; rowHeight = 0 }
    if (y + net.h + gap > size) return undefined
    placed.set(net.index, { x, y })
    x += net.w + gap
    rowHeight = Math.max(rowHeight, net.h)
  }
  return nets.map((net) => {
    const at = placed.get(net.index)!
    return { boxId: net.box.id, name: net.box.name, x: at.x, y: at.y, width: net.w, height: net.h, u: at.x, v: at.y }
  })
}

export function validateEntityTexture(bytes: Buffer, expected: EntityTextureSize): string | undefined {
  if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return '纹理必须是 PNG'
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
  if (width !== expected[0] || height !== expected[1]) return `纹理尺寸必须为 ${expected[0]}×${expected[1]}，当前为 ${width}×${height}`
  return undefined
}

export function validatePixelTexture(bytes: Buffer, min = 16, max = 512): string | undefined {
  if (bytes.length < 24 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return '纹理必须是 PNG'
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20)
  if (width < min || height < min || width > max || height > max) return `纹理尺寸必须在 ${min}×${min} 到 ${max}×${max} 之间，当前为 ${width}×${height}`
  return undefined
}

// ---------------------------------------------------------------------------
// Rig presets and keyframe animation sampling
// ---------------------------------------------------------------------------

export type EntityRigPresetName = 'humanoid' | 'quadruped' | 'bird' | 'golem'
export type EntityRigPreset = { id: EntityRigPresetName; name: string; description: string; boxes: EntityBox[] }

function rigBox(id: string, name: string, origin: EntityVector, size: EntityVector, pivot: EntityVector, parent?: string, motion: EntityBox['motion'] = 'none', mirror = false, rotation: EntityVector = [0, 0, 0]): EntityBox {
  return { id, name, origin, size, pivot, rotation, ...(parent ? { parent } : {}), motion, ...(mirror ? { mirror: true } : {}) }
}

export function quadrupedBoxes(): EntityBox[] {
  return [
    rigBox('body', '躯干', [-5, -17, -8], [10, 8, 14], [0, -13, 0]),
    rigBox('head', '头部 / 颈关节', [-4, -19, -14], [8, 7, 7], [0, -13, -8], 'body'),
    rigBox('snout', '口鼻', [-2.5, -15, -17], [5, 3.5, 3], [0, -13, -9], 'head'),
    rigBox('ear_left', '左耳', [-4, -23, -12], [2.5, 4.5, 2], [-3, -19, -8], 'head', 'none', true),
    rigBox('ear_right', '右耳', [1.5, -23, -12], [2.5, 4.5, 2], [3, -19, -8], 'head'),
    rigBox('tail', '尾巴 / 尾根关节', [-1.5, -16, 6], [3, 3, 7], [0, -14, 6], 'body', 'none', false, [18, 0, 0]),
    rigBox('leg_front_left', '左前腿 / 肩关节', [-4.5, -9, -7], [3, 9, 3], [-3, -9, -5], 'body', 'walk_left'),
    rigBox('leg_front_right', '右前腿 / 肩关节', [1.5, -9, -7], [3, 9, 3], [3, -9, -5], 'body', 'walk_right'),
    rigBox('leg_back_left', '左后腿 / 髋关节', [-4.5, -9, 2], [3, 9, 3], [-3, -9, 4.5], 'body', 'walk_right'),
    rigBox('leg_back_right', '右后腿 / 髋关节', [1.5, -9, 2], [3, 9, 3], [3, -9, 4.5], 'body', 'walk_left')
  ]
}

export function birdBoxes(): EntityBox[] {
  return [
    rigBox('body', '躯干', [-4, -15, -5], [8, 8, 10], [0, -11, 0]),
    rigBox('head', '头部 / 颈关节', [-3.5, -19, -8], [7, 6, 6], [0, -15, -4], 'body'),
    rigBox('beak', '喙', [-1.5, -16, -11], [3, 2, 3], [0, -15, -8], 'head'),
    rigBox('wing_left', '左翼 / 肩关节', [-7.5, -14, -3], [3.5, 7, 7], [-4, -13, -1], 'body', 'none', true),
    rigBox('wing_right', '右翼 / 肩关节', [4, -14, -3], [3.5, 7, 7], [4, -13, -1], 'body'),
    rigBox('tail', '尾羽', [-2, -12, 5], [4, 2, 7], [0, -11, 5], 'body', 'none', false, [12, 0, 0]),
    rigBox('leg_left', '左爪', [-3, -7, -2], [2, 7, 2], [-2, -7, 0], 'body'),
    rigBox('leg_right', '右爪', [1, -7, -2], [2, 7, 2], [2, -7, 0], 'body')
  ]
}

export function golemBoxes(): EntityBox[] {
  return [
    rigBox('pelvis', '骨盆', [-6, -20, -3], [12, 5, 6], [0, -16, 0]),
    rigBox('torso', '躯干 / 腰关节', [-8, -33, -4], [16, 13, 8], [0, -20, 0], 'pelvis'),
    rigBox('head', '头部 / 颈关节', [-4, -41, -3.5], [8, 8, 7.5], [0, -33, 0], 'torso'),
    rigBox('arm_left_upper', '左大臂 / 肩关节', [-14, -33, -3], [6, 9, 6], [-8, -31, 0], 'torso', 'arm_left', true),
    rigBox('arm_left_lower', '左巨拳 / 肘关节', [-15, -24, -3], [7, 13, 7], [-11, -24, 0], 'arm_left_upper'),
    rigBox('arm_right_upper', '右大臂 / 肩关节', [8, -33, -3], [6, 9, 6], [8, -31, 0], 'torso', 'arm_right'),
    rigBox('arm_right_lower', '右巨拳 / 肘关节', [8, -24, -3], [7, 13, 7], [11, -24, 0], 'arm_right_upper'),
    rigBox('leg_left_upper', '左大腿 / 髋关节', [-7, -16, -3], [6, 8, 6], [-4, -16, 0], 'pelvis', 'walk_left'),
    rigBox('leg_left_lower', '左小腿 / 膝关节', [-7, -8, -3], [6, 8, 6], [-4, -8, 0], 'leg_left_upper', 'knee_left'),
    rigBox('leg_right_upper', '右大腿 / 髋关节', [1, -16, -3], [6, 8, 6], [4, -16, 0], 'pelvis', 'walk_right'),
    rigBox('leg_right_lower', '右小腿 / 膝关节', [1, -8, -3], [6, 8, 6], [4, -8, 0], 'leg_right_upper', 'knee_right')
  ]
}

export const ENTITY_RIG_PRESETS: readonly EntityRigPreset[] = [
  { id: 'humanoid', name: '关节人形', description: '带腰、颈、肩、肘、髋、膝的 11 部件人形，适合冒险者、骑士与施法者。', boxes: articulatedHumanoidBoxes() },
  { id: 'quadruped', name: '四足兽形', description: '躯干 + 头/口鼻/双耳 + 尾巴 + 四条步态腿，适合狼、狐、坐骑与守护兽。', boxes: quadrupedBoxes() },
  { id: 'bird', name: '羽翼鸟形', description: '躯干 + 头/喙 + 双翼 + 尾羽 + 双爪，适合猫头鹰、渡鸦与飞行宠物。', boxes: birdBoxes() },
  { id: 'golem', name: '重装魔像', description: '宽肩厚臂的 11 部件魔像，适合岩石守卫、机械构造体与首领。', boxes: golemBoxes() }
]

export function entityRigPresets(): EntityRigPreset[] {
  return ENTITY_RIG_PRESETS.map(preset => ({ ...preset, boxes: preset.boxes.map(box => ({ ...box, origin: [...box.origin] as EntityVector, size: [...box.size] as EntityVector, pivot: [...box.pivot] as EntityVector, rotation: [...box.rotation] as EntityVector })) }))
}

export function entityRigPreset(id: EntityRigPresetName): EntityBox[] {
  const found = entityRigPresets().find(preset => preset.id === id)
  if (!found) throw new Error(`未知生物骨架预设：${id}`)
  return found.boxes
}

const kf = (time: number, value: EntityVector, easing: EntityAnimationEasing = 'smooth'): EntityKeyframe => ({ time, value, easing })
const animTrack = (bone: string, type: EntityAnimationTrack['type'], keys: EntityKeyframe[]): EntityAnimationTrack => ({ bone, type, keys })
const rot = (bone: string, keys: Array<[number, EntityVector]>): EntityAnimationTrack => animTrack(bone, 'rotation', keys.map(([time, value]) => kf(time, value)))
const move = (bone: string, keys: Array<[number, EntityVector]>): EntityAnimationTrack => animTrack(bone, 'translation', keys.map(([time, value]) => kf(time, value)))
const grow = (bone: string, keys: Array<[number, EntityVector]>): EntityAnimationTrack => animTrack(bone, 'scale', keys.map(([time, value]) => kf(time, value)))

function humanoidPresets(): EntityAnimationClip[] {
  return [
    { name: 'idle', duration: 2.4, loop: true, trigger: 'idle', tracks: [
      rot('torso', [[0, [0, 0, 0]], [1.2, [-2, 0, 0]], [2.4, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.8, [0, -5, 2]], [1.7, [1, 4, -2]], [2.4, [0, 0, 0]]]),
      rot('arm_left_upper', [[0, [0, 0, 0]], [1.2, [0, 0, 3]], [2.4, [0, 0, 0]]]),
      rot('arm_right_upper', [[0, [0, 0, 0]], [1.2, [0, 0, -3]], [2.4, [0, 0, 0]]])
    ] },
    { name: 'walk', duration: 0.9, loop: true, trigger: 'walk', tracks: [
      rot('leg_left_upper', [[0, [28, 0, 0]], [0.225, [0, 0, 0]], [0.45, [-28, 0, 0]], [0.675, [0, 0, 0]], [0.9, [28, 0, 0]]]),
      rot('leg_right_upper', [[0, [-28, 0, 0]], [0.225, [0, 0, 0]], [0.45, [28, 0, 0]], [0.675, [0, 0, 0]], [0.9, [-28, 0, 0]]]),
      rot('leg_left_lower', [[0, [0, 0, 0]], [0.225, [10, 0, 0]], [0.45, [38, 0, 0]], [0.675, [8, 0, 0]], [0.9, [0, 0, 0]]]),
      rot('leg_right_lower', [[0, [38, 0, 0]], [0.225, [8, 0, 0]], [0.45, [0, 0, 0]], [0.675, [10, 0, 0]], [0.9, [38, 0, 0]]]),
      rot('arm_left_upper', [[0, [20, 0, 0]], [0.45, [-20, 0, 0]], [0.9, [20, 0, 0]]]),
      rot('arm_right_upper', [[0, [-20, 0, 0]], [0.45, [20, 0, 0]], [0.9, [-20, 0, 0]]]),
      rot('torso', [[0, [0, -5, 0]], [0.45, [0, 5, 0]], [0.9, [0, -5, 0]]])
    ] },
    { name: 'attack', duration: 0.5, loop: false, trigger: 'attack', tracks: [
      rot('arm_right_upper', [[0, [0, 0, 0]], [0.16, [35, 0, -18]], [0.34, [-112, 0, -6]], [0.5, [0, 0, 0]]]),
      rot('arm_right_lower', [[0, [0, 0, 0]], [0.16, [-55, 0, 0]], [0.34, [-12, 0, 0]], [0.5, [0, 0, 0]]]),
      rot('torso', [[0, [0, 0, 0]], [0.16, [0, 18, 0]], [0.34, [0, -22, 0]], [0.5, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.16, [4, -12, 0]], [0.34, [-6, 12, 0]], [0.5, [0, 0, 0]]])
    ] },
    { name: 'hurt', duration: 0.35, loop: false, trigger: 'hurt', tracks: [
      rot('torso', [[0, [0, 0, 0]], [0.1, [13, 0, 4]], [0.35, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.1, [18, 0, -6]], [0.35, [0, 0, 0]]]),
      rot('arm_left_upper', [[0, [0, 0, 0]], [0.1, [-18, 0, 24]], [0.35, [0, 0, 0]]]),
      rot('arm_right_upper', [[0, [0, 0, 0]], [0.1, [-18, 0, -24]], [0.35, [0, 0, 0]]])
    ] },
    { name: 'use', duration: 0.8, loop: false, trigger: 'use', tracks: [
      rot('arm_left_upper', [[0, [0, 0, 0]], [0.22, [-78, 10, 8]], [0.62, [-78, 10, 8]], [0.8, [0, 0, 0]]]),
      rot('arm_right_upper', [[0, [0, 0, 0]], [0.22, [-78, -10, -8]], [0.62, [-78, -10, -8]], [0.8, [0, 0, 0]]]),
      rot('arm_left_lower', [[0, [0, 0, 0]], [0.22, [-28, 0, 0]], [0.62, [-28, 0, 0]], [0.8, [0, 0, 0]]]),
      rot('arm_right_lower', [[0, [0, 0, 0]], [0.22, [-28, 0, 0]], [0.62, [-28, 0, 0]], [0.8, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.22, [-8, 0, 0]], [0.8, [0, 0, 0]]])
    ] },
    { name: 'wave', duration: 1.2, loop: false, trigger: 'manual', tracks: [
      rot('arm_right_upper', [[0, [0, 0, 0]], [0.25, [-8, 0, -142]], [0.5, [-8, -8, -158]], [0.75, [-8, 8, -132]], [0.95, [-8, -6, -154]], [1.2, [0, 0, 0]]]),
      rot('arm_right_lower', [[0, [0, 0, 0]], [0.25, [0, 0, -24]], [0.5, [0, 0, -4]], [0.75, [0, 0, -28]], [1.2, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.3, [0, -10, 5]], [0.9, [0, -8, 4]], [1.2, [0, 0, 0]]])
    ] }
  ]
}

function quadrupedPresets(): EntityAnimationClip[] {
  return [
    { name: 'idle', duration: 2.2, loop: true, trigger: 'idle', tracks: [
      rot('head', [[0, [0, 0, 0]], [0.7, [-3, 10, 0]], [1.5, [2, -8, 0]], [2.2, [0, 0, 0]]]),
      rot('tail', [[0, [18, 0, 0]], [0.55, [24, 14, 8]], [1.1, [18, -14, -8]], [1.65, [24, 12, 8]], [2.2, [18, 0, 0]]]),
      rot('ear_left', [[0, [0, 0, 0]], [1.1, [0, 0, -10]], [2.2, [0, 0, 0]]]),
      rot('ear_right', [[0, [0, 0, 0]], [1.1, [0, 0, 10]], [2.2, [0, 0, 0]]])
    ] },
    { name: 'walk', duration: 0.75, loop: true, trigger: 'walk', tracks: [
      rot('leg_front_left', [[0, [30, 0, 0]], [0.1875, [0, 0, 0]], [0.375, [-30, 0, 0]], [0.5625, [0, 0, 0]], [0.75, [30, 0, 0]]]),
      rot('leg_back_right', [[0, [-30, 0, 0]], [0.1875, [0, 0, 0]], [0.375, [30, 0, 0]], [0.5625, [0, 0, 0]], [0.75, [-30, 0, 0]]]),
      rot('leg_front_right', [[0, [-30, 0, 0]], [0.1875, [0, 0, 0]], [0.375, [30, 0, 0]], [0.5625, [0, 0, 0]], [0.75, [-30, 0, 0]]]),
      rot('leg_back_left', [[0, [30, 0, 0]], [0.1875, [0, 0, 0]], [0.375, [-30, 0, 0]], [0.5625, [0, 0, 0]], [0.75, [30, 0, 0]]]),
      move('body', [[0, [0, 0, 0]], [0.1875, [0, -1, 0]], [0.375, [0, 0, 0]], [0.5625, [0, -1, 0]], [0.75, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 3]], [0.375, [0, 0, -3]], [0.75, [0, 0, 3]]])
    ] },
    { name: 'attack', duration: 0.45, loop: false, trigger: 'attack', tracks: [
      rot('head', [[0, [0, 0, 0]], [0.14, [18, 0, 0]], [0.26, [-28, 0, 0]], [0.45, [0, 0, 0]]]),
      rot('snout', [[0, [0, 0, 0]], [0.14, [8, 0, 0]], [0.26, [-6, 0, 0]], [0.45, [0, 0, 0]]]),
      rot('body', [[0, [0, 0, 0]], [0.14, [6, 0, 0]], [0.26, [-9, 0, 0]], [0.45, [0, 0, 0]]]),
      rot('tail', [[0, [18, 0, 0]], [0.26, [2, 0, 0]], [0.45, [18, 0, 0]]])
    ] },
    { name: 'hurt', duration: 0.35, loop: false, trigger: 'hurt', tracks: [
      rot('body', [[0, [0, 0, 0]], [0.1, [0, 7, 5]], [0.35, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.1, [14, 12, -8]], [0.35, [0, 0, 0]]]),
      rot('tail', [[0, [18, 0, 0]], [0.1, [40, 0, 0]], [0.35, [18, 0, 0]]])
    ] }
  ]
}

function birdPresets(): EntityAnimationClip[] {
  return [
    { name: 'idle', duration: 2.0, loop: true, trigger: 'idle', tracks: [
      rot('head', [[0, [0, 0, 0]], [0.55, [0, 22, 0]], [1.0, [4, 0, 0]], [1.45, [0, -20, 0]], [2.0, [0, 0, 0]]]),
      rot('tail', [[0, [12, 0, 0]], [0.7, [18, 8, 0]], [1.3, [14, -8, 0]], [2.0, [12, 0, 0]]]),
      rot('wing_left', [[0, [0, 0, 0]], [1.0, [0, 0, 6]], [2.0, [0, 0, 0]]]),
      rot('wing_right', [[0, [0, 0, 0]], [1.0, [0, 0, -6]], [2.0, [0, 0, 0]]])
    ] },
    { name: 'fly', duration: 0.6, loop: true, trigger: 'manual', tracks: [
      rot('wing_left', [[0, [0, 0, -62]], [0.3, [0, 10, 34]], [0.6, [0, 0, -62]]]),
      rot('wing_right', [[0, [0, 0, 62]], [0.3, [0, -10, -34]], [0.6, [0, 0, 62]]]),
      rot('body', [[0, [-8, 0, 0]], [0.3, [4, 0, 0]], [0.6, [-8, 0, 0]]]),
      rot('tail', [[0, [30, 0, 0]], [0.3, [16, 0, 0]], [0.6, [30, 0, 0]]]),
      move('body', [[0, [0, 0, 0]], [0.3, [0, -2, 0]], [0.6, [0, 0, 0]]])
    ] },
    { name: 'attack', duration: 0.4, loop: false, trigger: 'attack', tracks: [
      rot('head', [[0, [0, 0, 0]], [0.12, [24, 0, 0]], [0.24, [-34, 0, 0]], [0.4, [0, 0, 0]]]),
      rot('beak', [[0, [0, 0, 0]], [0.24, [-18, 0, 0]], [0.4, [0, 0, 0]]]),
      rot('body', [[0, [0, 0, 0]], [0.12, [8, 0, 0]], [0.24, [-12, 0, 0]], [0.4, [0, 0, 0]]])
    ] },
    { name: 'hurt', duration: 0.35, loop: false, trigger: 'hurt', tracks: [
      rot('body', [[0, [0, 0, 0]], [0.1, [10, 12, 6]], [0.35, [0, 0, 0]]]),
      rot('wing_left', [[0, [0, 0, 0]], [0.1, [0, 0, -28]], [0.35, [0, 0, 0]]]),
      rot('wing_right', [[0, [0, 0, 0]], [0.1, [0, 0, 28]], [0.35, [0, 0, 0]]])
    ] }
  ]
}

function golemPresets(): EntityAnimationClip[] {
  return [
    { name: 'idle', duration: 2.8, loop: true, trigger: 'idle', tracks: [
      rot('torso', [[0, [0, 0, 0]], [1.4, [-2, 0, 0]], [2.8, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.9, [0, 6, 0]], [1.9, [0, -6, 0]], [2.8, [0, 0, 0]]]),
      grow('torso', [[0, [1, 1, 1]], [1.4, [1.025, 1.025, 1.025]], [2.8, [1, 1, 1]]])
    ] },
    { name: 'walk', duration: 1.1, loop: true, trigger: 'walk', tracks: [
      rot('leg_left_upper', [[0, [22, 0, 0]], [0.275, [0, 0, 0]], [0.55, [-22, 0, 0]], [0.825, [0, 0, 0]], [1.1, [22, 0, 0]]]),
      rot('leg_right_upper', [[0, [-22, 0, 0]], [0.275, [0, 0, 0]], [0.55, [22, 0, 0]], [0.825, [0, 0, 0]], [1.1, [-22, 0, 0]]]),
      rot('arm_left_upper', [[0, [14, 0, 4]], [0.55, [-14, 0, 4]], [1.1, [14, 0, 4]]]),
      rot('arm_right_upper', [[0, [-14, 0, -4]], [0.55, [14, 0, -4]], [1.1, [-14, 0, -4]]]),
      rot('torso', [[0, [0, -4, 0]], [0.55, [0, 4, 0]], [1.1, [0, -4, 0]]])
    ] },
    { name: 'attack', duration: 0.7, loop: false, trigger: 'attack', tracks: [
      rot('arm_left_upper', [[0, [0, 0, 0]], [0.24, [-155, 0, 12]], [0.4, [-72, 0, 8]], [0.7, [0, 0, 0]]]),
      rot('arm_right_upper', [[0, [0, 0, 0]], [0.24, [-155, 0, -12]], [0.4, [-72, 0, -8]], [0.7, [0, 0, 0]]]),
      rot('arm_left_lower', [[0, [0, 0, 0]], [0.24, [-32, 0, 0]], [0.4, [-8, 0, 0]], [0.7, [0, 0, 0]]]),
      rot('arm_right_lower', [[0, [0, 0, 0]], [0.24, [-32, 0, 0]], [0.4, [-8, 0, 0]], [0.7, [0, 0, 0]]]),
      rot('torso', [[0, [0, 0, 0]], [0.24, [-12, 0, 0]], [0.4, [22, 0, 0]], [0.7, [0, 0, 0]]]),
      move('torso', [[0, [0, 0, 0]], [0.24, [0, 2, 0]], [0.4, [0, -2, 0]], [0.7, [0, 0, 0]]])
    ] },
    { name: 'hurt', duration: 0.4, loop: false, trigger: 'hurt', tracks: [
      rot('torso', [[0, [0, 0, 0]], [0.1, [10, 0, 3]], [0.4, [0, 0, 0]]]),
      rot('head', [[0, [0, 0, 0]], [0.1, [14, 0, -4]], [0.4, [0, 0, 0]]]),
      rot('arm_left_upper', [[0, [0, 0, 0]], [0.1, [-10, 0, 18]], [0.4, [0, 0, 0]]]),
      rot('arm_right_upper', [[0, [0, 0, 0]], [0.1, [-10, 0, -18]], [0.4, [0, 0, 0]]])
    ] }
  ]
}

/** Starter clips per rig, ready to attach to an appearance and edit in the studio. */
export function entityAnimationPresets(rig: EntityRigPresetName = 'humanoid'): EntityAnimationClip[] {
  const clips = rig === 'quadruped' ? quadrupedPresets() : rig === 'bird' ? birdPresets() : rig === 'golem' ? golemPresets() : humanoidPresets()
  return JSON.parse(JSON.stringify(clips)) as EntityAnimationClip[]
}

export function entityAnimationPreset(rig: EntityRigPresetName, name: string): EntityAnimationClip {
  const found = entityAnimationPresets(rig).find(clip => clip.name === name)
  if (!found) throw new Error(`骨架 ${rig} 没有动作预设：${name}`)
  return found
}

export type EntityAnimationSample = { rotation: EntityVector; translation: EntityVector; scale: EntityVector }

function smoothstep(t: number): number { return t * t * (3 - 2 * t) }

/** Sample one track at `time`; linear or smooth interpolation, independent per axis. */
export function sampleEntityAnimationTrack(clip: EntityAnimationClip, track: EntityAnimationTrack, time: number): EntityVector {
  const duration = Math.max(0.001, clip.duration)
  let t = clip.loop ? ((time % duration) + duration) % duration : Math.max(0, Math.min(duration, time))
  const keys = track.keys
  if (t <= keys[0].time) return [...keys[0].value] as EntityVector
  if (t >= keys[keys.length - 1].time) return [...keys[keys.length - 1].value] as EntityVector
  for (let index = 0; index < keys.length - 1; index += 1) {
    const left = keys[index], right = keys[index + 1]
    if (t < left.time || t > right.time) continue
    let local = (t - left.time) / Math.max(1e-6, right.time - left.time)
    if (right.easing === 'smooth') local = smoothstep(local)
    return [0, 1, 2].map(axis => left.value[axis] + (right.value[axis] - left.value[axis]) * local) as EntityVector
  }
  return [...keys[keys.length - 1].value] as EntityVector
}

export type EntityAnimationPlayback = {
  /** Currently active non-idle/walk clip, if any. */
  active?: string
  /** Seconds since the active clip started. */
  activeTime?: number
  /** Continuous seconds used to phase idle/walk loops. */
  age?: number
  /** 0..2 gait strength; walk-trigger clips fade with this value. */
  gait?: number
}

/** Blend idle + walk + active clips into additive offsets per bone. */
export function sampleEntityAnimationPose(animations: EntityAnimationClip[] | undefined, playback: EntityAnimationPlayback = {}): Map<string, EntityAnimationSample> {
  const result = new Map<string, EntityAnimationSample>()
  if (!animations?.length) return result
  const ensure = (bone: string) => {
    const current = result.get(bone)
    if (current) return current
    const created: EntityAnimationSample = { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1] }
    result.set(bone, created)
    return created
  }
  for (const clip of animations) {
    let time: number | null = null, weight = 1
    if (clip.trigger === 'idle') { time = playback.age ?? 0 }
    else if (clip.trigger === 'walk') {
      weight = Math.max(0, Math.min(2, playback.gait ?? 0))
      if (weight <= 0) continue
      time = playback.age ?? 0
    } else if (playback.active === clip.name) { time = playback.activeTime ?? 0 }
    if (time === null) continue
    for (const track of clip.tracks) {
      const value = sampleEntityAnimationTrack(clip, track, time)
      const target = ensure(track.bone)
      if (track.type === 'rotation') for (let axis = 0; axis < 3; axis += 1) target.rotation[axis] += value[axis] * weight
      else if (track.type === 'translation') for (let axis = 0; axis < 3; axis += 1) target.translation[axis] += value[axis] * weight
      else for (let axis = 0; axis < 3; axis += 1) target.scale[axis] *= 1 + (value[axis] - 1) * weight
    }
  }
  return result
}

export type EntityPoseOptions = EntityAnimationPlayback & {
  limbFrequency?: number
  limbAmplitude?: number
  deathProgress?: number
}

/**
 * Preview pose: the legacy limb gait plus idle/walk/active keyframe clips.
 * Bones driven by a walk-trigger clip drop their legacy gait so the two do not
 * add into an over-rotated stride. Never mutates the authored boxes.
 */
export function poseEntityBoxesWithAnimations(boxes: EntityBox[], animations: EntityAnimationClip[] | undefined, options: EntityPoseOptions = {}): EntityBox[] {
  const frequency = options.limbFrequency ?? 0, amplitude = options.limbAmplitude ?? 0, death = options.deathProgress ?? 0
  const walkDriven = new Set<string>()
  for (const clip of animations ?? []) if (clip.trigger === 'walk' && (options.gait ?? 0) > 0) for (const track of clip.tracks) if (track.type === 'rotation') walkDriven.add(track.bone)
  const gated = walkDriven.size ? boxes.map(box => walkDriven.has(box.id) ? { ...box, motion: 'none' as const } : box) : boxes
  const base = poseEntityBoxes(gated, frequency, amplitude, death)
  const sampled = sampleEntityAnimationPose(animations, options)
  return base.map(box => {
    const pose = sampled.get(box.id)
    if (!pose) return box
    return {
      ...box,
      rotation: box.rotation.map((value, axis) => value + pose.rotation[axis]) as EntityVector,
      translation: [...pose.translation] as EntityVector,
      scale: [...pose.scale] as EntityVector
    }
  })
}
