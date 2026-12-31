/**
 * Browser-safe reveal timing/order helpers shared by the workbench editors and
 * the process reel (no Node imports so the browser bundle can include them).
 */

export type FilmTextureItem = { textureId: string; image: string; revision?: string | null; width: number; height: number; history: string[] }

/** Accept both the new batched texture payload and older single-texture scenes. */
export function normalizeTextureItems(data: Record<string, unknown>): FilmTextureItem[] {
  if (Array.isArray(data.items)) return (data.items as FilmTextureItem[]).filter((item) => item && typeof item.image === 'string')
  if (typeof data.image === 'string') {
    return [{
      textureId: String(data.textureId ?? 'texture'),
      image: data.image,
      ...(typeof data.revision === 'string' ? { revision: data.revision } : {}),
      width: Number(data.width) || 16,
      height: Number(data.height) || 16,
      history: Array.isArray(data.history) ? data.history.map(String) : []
    }]
  }
  return []
}

/**
 * Building reveal duration scaled to structure size: tiny builds take 3 s,
 * huge builds take 6 s. Never drags a demo out with a fixed slow speed.
 */
export function buildRevealDurationMs(blockCount: number, size?: readonly [number, number, number]): number {
  const blocks = Math.max(1, Number.isFinite(blockCount) ? blockCount : 1)
  const volume = size ? Math.max(1, size[0] * size[1] * size[2]) : blocks
  // Log scale from ~50 blocks / 2k volume (3 s) up to ~25k blocks / 200k volume (6 s).
  const blockScore = Math.min(1, Math.max(0, (Math.log10(blocks) - 1.7) / (4.4 - 1.7)))
  const volumeScore = Math.min(1, Math.max(0, (Math.log10(volume) - 3.3) / (5.3 - 3.3)))
  const score = Math.max(blockScore, volumeScore * 0.85)
  return Math.round(3000 + score * 3000)
}

/**
 * Deterministic reveal order for voxel models: bottom layer first, then layer
 * by layer, each layer front-to-back so a model visibly grows upward.
 */
export function voxelRevealOrder(grid: Uint8Array, size: readonly [number, number, number]): number[] {
  const [sx, sy, sz] = size
  const order: number[] = []
  for (let y = 0; y < sy; y += 1) {
    for (let z = 0; z < sz; z += 1) {
      for (let x = 0; x < sx; x += 1) {
        const index = (y * sz + z) * sx + x
        if (grid[index]) order.push(index)
      }
    }
  }
  return order
}
