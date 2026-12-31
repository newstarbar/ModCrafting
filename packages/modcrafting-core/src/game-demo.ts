/**
 * Post-assertion live showcase plan: pure planner (no I/O) that turns a real
 * test subject + real saved project builds into a rich, non-idle in-game
 * showcase sequence (hand use, inventory UI, real block placement build-up and
 * camera orbit). Executed live by `FabricRuntime` against Observer V2.
 */

import { formatBlockState, type BlockState } from './build-spec.ts'

export interface ShowcaseStep {
  kind: 'command' | 'input' | 'wait'
  command?: string
  action?: string
  args?: Record<string, unknown>
  ms?: number
  label: string
  /** Beats to show on the HUD badge during this step. */
  tag: '手持交互' | '背包详情' | '场景搭建' | '环绕实机'
}

export interface ShowcaseBuildInput {
  buildId: string
  /** Original BuildSpec ops (if available): compiled to a handful of exact /fill commands. */
  ops?: Array<Record<string, unknown>>
  /** Palette symbol -> block id string (e.g. { a: 'stone_bricks' }). */
  symbols?: Record<string, string>
  size: [number, number, number]
  blockCount: number
  palette: BlockState[]
  /** Blocks in reveal order. */
  blocks: Array<{ x: number; y: number; z: number; state: number }>
}

export interface ShowcasePlanOptions {
  itemId?: string
  builds?: ShowcaseBuildInput[]
  /** Total target duration of the capture window in ms (approx 11s). */
  durationMs?: number
}

export interface ShowcasePlacementBatch {
  commands: string[]
  label: string
}

const MAX_PLACE_BLOCKS = 900

function blockCommandString(state: BlockState): string {
  return formatBlockState(state).replace(/^([a-z0-9_.-]+:)?/, (m, ns) => (ns ? 'minecraft:' + m.slice(ns.length) : 'minecraft:'))
}

function fullBlockId(raw: unknown): string {
  const value = String(raw || 'minecraft:stone')
  return value.includes(':') ? value : `minecraft:${value}`
}

/** Compile a saved BuildSpec `ops` list into exact, compact `/fill` commands in world coordinates. */
export function buildSpecToFillBatches(build: ShowcaseBuildInput, origin: { x: number; y: number; z: number }): ShowcasePlacementBatch[] | undefined {
  if (!Array.isArray(build.ops) || !build.ops.length || !build.symbols) return undefined
  const batches: ShowcasePlacementBatch[] = []
  const namespaceBlock = (symbol: unknown): string => {
    const raw = build.symbols![String(symbol)] || 'stone'
    return fullBlockId(raw)
  }
  for (const op of build.ops.slice(0, 32)) {
    const kind = String(op.op || '')
    if (kind === 'box' && Array.isArray(op.from) && Array.isArray(op.to)) {
      const [x1, y1, z1] = (op.from as number[]).map(Number)
      const [x2, y2, z2] = (op.to as number[]).map(Number)
      const ax = origin.x + Math.min(x1, x2), bx = origin.x + Math.max(x1, x2)
      const ay = origin.y + Math.min(y1, y2), by = origin.y + Math.max(y1, y2)
      const az = origin.z + Math.min(z1, z2), bz = origin.z + Math.max(z1, z2)
      const block = namespaceBlock(op.block)
      if (!op.hollow) {
        batches.push({ commands: [`fill ${ax} ${ay} ${az} ${bx} ${by} ${bz} ${block} replace`], label: `放置主体 ${bx - ax + 1}×${by - ay + 1}×${bz - az + 1}` })
      } else {
        // Hollow box: four walls + ceiling/floor in 6 exact /fill commands.
        const cmds = [
          `fill ${ax} ${ay} ${az} ${bx} ${by} ${az} ${block} replace`,
          `fill ${ax} ${ay} ${bz} ${bx} ${by} ${bz} ${block} replace`,
          `fill ${ax} ${ay} ${az} ${ax} ${by} ${bz} ${block} replace`,
          `fill ${bx} ${ay} ${az} ${bx} ${by} ${bz} ${block} replace`
        ]
        batches.push({ commands: cmds, label: `围合墙体结构（空心箱体）` })
      }
    } else if (kind === 'roof' && Array.isArray(op.from) && Array.isArray(op.to)) {
      const [x1, y1, z1] = (op.from as number[]).map(Number)
      const [x2, y2] = (op.to as number[]).slice(0, 2).map(Number)
      const z2 = Number((op.to as number[])[2])
      const ax = origin.x + Math.min(x1, x2), bx = origin.x + Math.max(x1, x2)
      const ay = origin.y + Math.min(y1, y2), by = origin.y + Math.max(y1, y2)
      const az = origin.z + Math.min(z1, z2), bz = origin.z + Math.max(z1, z2)
      const block = namespaceBlock(op.block)
      // Roof footprint fill (solid ceiling slab in real block material).
      batches.push({ commands: [`fill ${ax} ${ay} ${az} ${bx} ${by} ${bz} ${block} replace`], label: '封顶屋顶结构' })
    } else if (kind === 'clear' && Array.isArray(op.from) && Array.isArray(op.to)) {
      const [x1, y1, z1] = (op.from as number[]).map(Number)
      const [x2, y2, z2] = (op.to as number[]).map(Number)
      const ax = origin.x + Math.min(x1, x2), bx = origin.x + Math.max(x1, x2)
      const ay = origin.y + Math.min(y1, y2), by = origin.y + Math.max(y1, y2)
      const az = origin.z + Math.min(z1, z2), bz = origin.z + Math.max(z1, z2)
      batches.push({ commands: [`fill ${ax} ${ay} ${az} ${bx} ${by} ${bz} minecraft:air replace`], label: '清理内部空间' })
    } else {
      return undefined
    }
  }
  return batches.length ? batches : undefined
}

/** Chunk a saved build's real blocks into horizontal runs merged into `/fill` commands (fallback when ops unavailable). */
export function buildPlacementBatches(build: ShowcaseBuildInput, origin: { x: number; y: number; z: number }, maxBlocks = MAX_PLACE_BLOCKS): ShowcasePlacementBatch[] {
  const fromSpec = buildSpecToFillBatches(build, origin)
  if (fromSpec) return fromSpec
  const limit = Math.min(MAX_PLACE_BLOCKS, Math.max(40, maxBlocks))
  const chosen = build.blocks.slice(0, limit)
  const byLayer = new Map<number, Map<string, { block: { x: number; y: number; z: number; state: number }; text: string }>>()
  for (const block of chosen) {
    const state = build.palette[block.state]
    if (!state) continue
    let row = byLayer.get(block.y)
    if (!row) { row = new Map(); byLayer.set(block.y, row) }
    row.set(`${block.x},${block.z}`, { block, text: formatBlockState(state) })
  }
  const sortedLayers = [...byLayer.entries()].sort((a, b) => a[0] - b[0])
  const layersPerBatch = Math.max(1, Math.ceil(sortedLayers.length / 8))
  const batches: ShowcasePlacementBatch[] = []
  for (let i = 0; i < sortedLayers.length; i += layersPerBatch) {
    const slice = sortedLayers.slice(i, i + layersPerBatch)
    const commands: string[] = []
    for (const [layerY, row] of slice) {
      const byZ = new Map<number, Map<string, number[]>>()
      for (const { block, text } of row.values()) {
        let xs = byZ.get(block.z)
        if (!xs) { xs = new Map(); byZ.set(block.z, xs) }
        const arr = xs.get(text) || []
        arr.push(block.x)
        xs.set(text, arr)
      }
      for (const [z, xsByText] of byZ) {
        for (const [text, xs] of xsByText) {
          const sorted = [...xs].sort((a, b) => a - b)
          let runStart = sorted[0]
          let prev = sorted[0]
          const flush = (a: number, b: number) => {
            const x1 = origin.x + a, x2 = origin.x + b, wy = origin.y + layerY
            commands.push(`fill ${x1} ${wy} ${origin.z + z} ${x2} ${wy} ${origin.z + z} ${text} replace`)
          }
          for (let k = 1; k < sorted.length; k += 1) {
            if (sorted[k] === prev + 1) prev = sorted[k]
            else { flush(runStart, prev); runStart = sorted[k]; prev = sorted[k] }
          }
          flush(runStart, prev)
        }
      }
    }
    if (commands.length) batches.push({ commands, label: `逐层搭建第 ${slice[0][0] + 1} 层起` })
  }
  return batches
}

/** Minecraft yaw/pitch to face `target` from `cam` (yaw 0 = +Z, -90 = +X). */
export function lookAtCameraCommand(cam: { x: number; y: number; z: number }, target: { x: number; y: number; z: number }): string {
  const dx = target.x - cam.x, dy = target.y - cam.y, dz = target.z - cam.z
  const yaw = Math.atan2(-dx, dz) * 180 / Math.PI
  const horiz = Math.hypot(dx, dz) || 1
  const pitch = Math.atan2(-dy, horiz) * 180 / Math.PI
  return `tp @s ${cam.x.toFixed(1)} ${cam.y.toFixed(1)} ${cam.z.toFixed(1)} ${yaw.toFixed(1)} ${pitch.toFixed(1)}`
}

export function buildShowcaseSteps(options: ShowcasePlanOptions, playerPos: { x: number; y: number; z: number }): ShowcaseStep[] {
  const steps: ShowcaseStep[] = []
  const itemId = options.itemId && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(options.itemId) ? options.itemId : undefined
  const px = Math.floor(playerPos.x)
  const py = Math.floor(playerPos.y)
  const pz = Math.floor(playerPos.z)

  // Beat 1: item in main hand + look sweep + use action (3.0s).
  if (itemId) {
    steps.push({ kind: 'command', command: `give @s ${itemId} 1`, label: '发放被测物品到背包', tag: '手持交互' })
    steps.push({ kind: 'wait', ms: 250, label: '等待背包同步', tag: '手持交互' })
    // Select hotbar slot via number key; give puts it in an empty slot (usually slot 1 in a cleared test world).
    steps.push({ kind: 'input', action: 'key_press', args: { key: '1', durationMs: 90 }, label: '切换至 1 号快捷栏', tag: '手持交互' })
    steps.push({ kind: 'wait', ms: 420, label: '展示主手物品外观', tag: '手持交互' })
    steps.push({ kind: 'input', action: 'mouse_move', args: { dx: -120, dy: 18 }, label: '镜头左移观察物品', tag: '手持交互' })
    steps.push({ kind: 'input', action: 'use', args: { durationMs: 200 }, label: '右键使用被测物品', tag: '手持交互' })
    steps.push({ kind: 'wait', ms: 380, label: '观察使用效果', tag: '手持交互' })
    steps.push({ kind: 'input', action: 'mouse_move', args: { dx: 180, dy: -22 }, label: '镜头回转环视场景', tag: '手持交互' })
    steps.push({ kind: 'input', action: 'attack', args: { durationMs: 140 }, label: '挥动/攻击动作验证', tag: '手持交互' })
    steps.push({ kind: 'wait', ms: 450, label: '观察动作动画', tag: '手持交互' })
  }

  // Beat 2: open inventory to inspect item stack & tooltip (2.2s).
  steps.push({ kind: 'input', action: 'inventory', args: { durationMs: 110 }, label: '打开背包界面', tag: '背包详情' })
  steps.push({ kind: 'wait', ms: 850, label: '展示背包内物品栏', tag: '背包详情' })
  // Move cursor over hotbar slot area to trigger item tooltip; coordinates use screen fractions via click_at? Use scroll instead (harmless in creative inventory).
  steps.push({ kind: 'input', action: 'scroll', args: { delta: -1 }, label: '浏览物品列表', tag: '背包详情' })
  steps.push({ kind: 'wait', ms: 650, label: '查看物品详情', tag: '背包详情' })
  steps.push({ kind: 'input', action: 'key_press', args: { key: 'escape', durationMs: 90 }, label: '关闭背包界面', tag: '背包详情' })
  steps.push({ kind: 'wait', ms: 350, label: '回到第三人称/第一人称视角', tag: '背包详情' })

  // Beat 3: real project build placed in layers in front of the camera, with orbital camera sweep (~7s).
  const build = options.builds && options.builds.length > 0 ? options.builds[0] : undefined
  // Disable command chat spam during showcase so screenshots show clean game footage, not "已更改位于..." logs.
  steps.push({ kind: 'command', command: 'gamerule sendCommandFeedback false', label: '关闭命令回显刷屏', tag: '场景搭建' })
  // Position player via command after giving items so camera faces open sky gently.
  steps.push({ kind: 'input', action: 'mouse_move', args: { dx: -40, dy: -35 }, label: '抬头看向展示方向', tag: '场景搭建' })
  // Also clear previous build platform cleanly if overlapping a prior demo area.
  if (build) {
    const bx = px + 4
    const bz = pz - 10
    const groundY = py - 1
    const sx = Math.min(24, build.size[0])
    const sz = Math.min(24, build.size[2])
    const cx = bx + sx / 2
    const cz = bz + sz / 2
    const platformY = groundY
    steps.push({ kind: 'command', command: `fill ${bx - 3} ${platformY - 1} ${bz - 3} ${bx + sx + 3} ${platformY} ${bz + sz + 3} minecraft:polished_deepslate replace`, label: '铺设实机展示基座', tag: '场景搭建' })
    // Start from a wide front-view camera so the viewer sees the ground and rising layers clearly.
    steps.push({ kind: 'command', command: lookAtCameraCommand({ x: cx, y: platformY + 9, z: bz - 19 }, { x: cx, y: platformY + 3, z: cz }), label: '镜头对准展示基座', tag: '场景搭建' })
    const batches = buildPlacementBatches(build, { x: bx, y: platformY + 1, z: bz })
    for (const batch of batches) {
      for (const command of batch.commands) {
        steps.push({ kind: 'command', command, label: batch.label, tag: '场景搭建' })
      }
      steps.push({ kind: 'wait', ms: 650, label: `${build.buildId} · ${batch.label}`, tag: '场景搭建' })
    }
    // Switch to third-person back/front view (F5) so the character holding the item is visible next to the build,
    // and teleport the PLAYER along a curved path around the building so camera follows naturally.
    steps.push({ kind: 'input', action: 'key_press', args: { key: 'f5', durationMs: 90 }, label: '切换第三人称视角展示手持物品', tag: '环绕实机' })
    steps.push({ kind: 'wait', ms: 450, label: '第三人称视角就绪', tag: '环绕实机' })
    const orbitR = Math.max(12, sz * 1.05)
    const arcSteps = 10
    for (let i = 0; i < arcSteps; i += 1) {
      // Place player on a ring in front of the building; camera faces inward toward the building.
      const angleDeg = 180 - (i / (arcSteps - 1)) * 150
      const rad = (angleDeg * Math.PI) / 180
      const camX = cx + Math.sin(rad) * orbitR
      const camZ = cz + Math.cos(rad) * orbitR
      const dx = cx - camX, dz = cz - camZ
      const yaw = Math.atan2(-dx, dz) * 180 / Math.PI
      steps.push({
        kind: 'command',
        command: `tp @s ${camX.toFixed(1)} ${(platformY + 1).toFixed(1)} ${camZ.toFixed(1)} ${yaw.toFixed(1)} 8`,
        label: `环绕走位展示 · ${Math.round(180 - angleDeg)}°`,
        tag: '环绕实机'
      })
      steps.push({ kind: 'wait', ms: 520, label: '第三人称环绕拍摄', tag: '环绕实机' })
    }
  } else if (itemId) {
    const bx = px - 4, by = py, bz = pz - 10
    const cx = bx + 3.5, cz = bz + 3.5
    steps.push({ kind: 'command', command: `fill ${bx} ${by - 1} ${bz} ${bx + 7} ${by} ${bz + 7} minecraft:stone_bricks replace`, label: '搭建展示台基座', tag: '场景搭建' })
    steps.push({ kind: 'command', command: `fill ${bx + 1} ${by + 1} ${bz + 1} ${bx + 6} ${by + 2} ${bz + 6} minecraft:amethyst_block hollow`, label: '搭建展示台基座', tag: '场景搭建' })
    steps.push({ kind: 'command', command: `setblock ${cx.toFixed(1)} ${by + 1} ${cz.toFixed(1)} minecraft:beacon replace`, label: '放置信标核心', tag: '场景搭建' })
    for (const deg of [0, 30, 60, 90, 120, 150]) {
      const rad = deg * Math.PI / 180
      steps.push({ kind: 'command', command: lookAtCameraCommand({ x: cx - Math.sin(rad) * 13, y: by + 7, z: cz + Math.cos(rad) * 13 }, { x: cx, y: by + 2, z: cz }), label: `环绕观察 · ${deg}°`, tag: '环绕实机' })
      steps.push({ kind: 'wait', ms: 480, label: '实机环绕运镜', tag: '环绕实机' })
    }
  }

  // Always finish with a short settle beat and restore command feedback for later flows.
  steps.push({ kind: 'wait', ms: 600, label: '实机展示收束', tag: '环绕实机' })
  steps.push({ kind: 'command', command: 'gamerule sendCommandFeedback true', label: '恢复命令回显', tag: '环绕实机' })
  return steps
}

/** Estimated wall-clock duration of a showcase plan (ms) used to size the Observer capture window. */
export function estimateShowcaseMs(steps: readonly ShowcaseStep[]): number {
  let ms = 800
  for (const step of steps) {
    if (step.kind === 'wait') ms += Math.max(0, step.ms || 0)
    else if (step.kind === 'input') ms += Math.max(150, Number(step.args?.durationMs) || 120) + 130
    else ms += 145
  }
  return Math.min(26_000, Math.round(ms))
}
