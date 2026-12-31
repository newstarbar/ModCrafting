/** Global supersampling factor for WebGL canvases during MP4 export (1 during normal browsing). */
export function exportPixelRatio(): number {
  const raw = (globalThis as unknown as { __MODCRAFTING_EXPORT_DPR__?: number }).__MODCRAFTING_EXPORT_DPR__
  return typeof raw === 'number' && raw > 0 && Number.isFinite(raw) ? Math.min(1.5, Math.max(1, raw)) : 1
}
