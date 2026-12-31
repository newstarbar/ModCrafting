import { useEffect, useRef, useState } from 'react'
import { action } from '../client.ts'
import { IconPlay, IconSquare, IconX } from '../Icon.tsx'
import { formatUiError, isAbortError } from '../ui-utils.ts'

type TextureHistoryFrame = { image: string; at: string; source: 'backup' | 'current'; revision: string }

function noise(x: number, y: number, seed = 1): number {
  let n = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0
  n = (n ^ (n >>> 13)) * 1274126177
  n = n ^ (n >>> 16)
  return ((n >>> 0) % 10000) / 10000
}

function composeReveal(images: HTMLImageElement[], progress: number): HTMLCanvasElement | undefined {
  const current = images[images.length - 1]
  if (!current) return undefined
  const width = current.naturalWidth || 16
  const height = current.naturalHeight || 16
  const off = document.createElement('canvas')
  off.width = width; off.height = height
  const octx = off.getContext('2d')
  if (!octx) return undefined
  const layers: ImageData[] = []
  try {
    for (const img of images) {
      const temp = document.createElement('canvas')
      temp.width = width; temp.height = height
      const tctx = temp.getContext('2d')
      if (!tctx) throw Error('no 2d context')
      tctx.imageSmoothingEnabled = false
      tctx.drawImage(img, 0, 0, width, height)
      layers.push(tctx.getImageData(0, 0, width, height))
    }
  } catch {
    const index = Math.min(images.length - 1, Math.floor(Math.max(0, Math.min(1, progress)) * images.length))
    octx.imageSmoothingEnabled = false
    octx.drawImage(images[index], 0, 0, width, height)
    return off
  }
  const out = octx.createImageData(width, height)
  if (layers.length === 1) {
    const source = layers[0].data
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const pos = (y * width + x) * 4
        if (source[pos + 3] === 0) continue
        if (noise(x, y, 11) > Math.max(0, Math.min(1, progress * 1.05))) continue
        out.data[pos] = source[pos]; out.data[pos + 1] = source[pos + 1]; out.data[pos + 2] = source[pos + 2]; out.data[pos + 3] = source[pos + 3]
      }
    }
  } else {
    const floatIndex = Math.max(0, Math.min(1, progress)) * (layers.length - 1)
    const baseIndex = Math.min(layers.length - 1, Math.floor(floatIndex))
    const frac = floatIndex - baseIndex
    const base = layers[baseIndex].data
    const next = layers[Math.min(layers.length - 1, baseIndex + 1)]?.data ?? base
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const pos = (y * width + x) * 4
        const useNext = frac > 0 && noise(x, y, baseIndex + 5) < frac
        const src = useNext ? next : base
        out.data[pos] = src[pos]; out.data[pos + 1] = src[pos + 1]; out.data[pos + 2] = src[pos + 2]; out.data[pos + 3] = src[pos + 3]
      }
    }
  }
  octx.putImageData(out, 0, 0)
  return off
}

/** Real workbench texture reveal canvas: draws the checkerboard and the pixel dissolve/reveal at a controlled progress. */
export function TextureRevealCanvas({ urls, progress, className = 'reveal-canvas', ariaLabel = '贴图制作过程动画' }: {
  urls: string[]
  progress: number
  className?: string
  ariaLabel?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [images, setImages] = useState<HTMLImageElement[]>([])
  const key = urls.slice(0, 8).join('|')
  useEffect(() => {
    let active = true
    const list = urls.slice(0, 8)
    if (list.length === 0) { setImages([]); return }
    void Promise.all(list.map((url) => new Promise<HTMLImageElement | undefined>((resolve) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => resolve(undefined)
      img.src = url
    }))).then((loaded) => {
      if (active) setImages(loaded.filter((img): img is HTMLImageElement => Boolean(img)))
    })
    return () => { active = false }
  }, [key])
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const size = 480
    if (canvas.width !== size) canvas.width = size
    if (canvas.height !== size) canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const cell = 24
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        ctx.fillStyle = ((x / cell + y / cell) & 1) === 0 ? '#232c38' : '#1a222c'
        ctx.fillRect(x, y, cell, cell)
      }
    }
    const composed = composeReveal(images, progress)
    if (composed) {
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(composed, 0, 0, size, size)
      ctx.imageSmoothingEnabled = true
    }
  }, [images, progress])
  return <canvas ref={canvasRef} className={className} width={480} height={480} aria-label={ariaLabel} />
}

/**
 * Texture creation playback (制作过程): replays saved revision backups and the
 * current PNG with a pixel dissolve, or reveals a single texture pixel by pixel.
 */
export function TextureRevealModal({ projectPath, texturePath, fallbackImage, onClose }: {
  projectPath: string
  texturePath: string
  fallbackImage?: string
  onClose: () => void
}) {
  const [frames, setFrames] = useState<TextureHistoryFrame[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [playing, setPlaying] = useState(true)
  const [progress, setProgress] = useState(0)
  const progressRef = useRef(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    void action<{ frames?: TextureHistoryFrame[] }>({ operation: 'native_texture_history', projectPath, texturePath })
      .then((result) => {
        if (!active) return
        let list = Array.isArray(result.frames) ? result.frames : []
        if (list.length === 0 && fallbackImage) list = [{ image: fallbackImage, at: new Date().toISOString(), source: 'current', revision: '' }]
        setFrames(list)
        setLoading(false)
        progressRef.current = 0
        setProgress(0)
        setPlaying(true)
      })
      .catch((cause) => {
        if (!active) return
        if (!isAbortError(cause) && !fallbackImage) setError(formatUiError(cause))
        setFrames(fallbackImage ? [{ image: fallbackImage, at: new Date().toISOString(), source: 'current', revision: '' }] : [])
        setLoading(false)
      })
    return () => { active = false }
  }, [projectPath, texturePath, fallbackImage])

  useEffect(() => {
    if (!playing || frames.length === 0) return
    let raf = 0
    let last = performance.now()
    const tick = (now: number) => {
      const delta = Math.min(120, now - last)
      last = now
      progressRef.current = Math.min(1, progressRef.current + delta / 2000)
      setProgress(progressRef.current)
      if (progressRef.current >= 1) { setPlaying(false); return }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, frames.length])

  function replay() {
    progressRef.current = 0
    setProgress(0)
    setPlaying(true)
  }

  const versionLabel = frames.length > 1 ? `第 ${Math.min(frames.length, Math.floor(progress * (frames.length - 1)) + 1)} / ${frames.length} 版` : '像素逐点显形'
  return (
    <div className="reveal-modal-backdrop" role="dialog" aria-modal="true" aria-label={`贴图制作过程 ${texturePath}`} onClick={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <div className="reveal-modal">
        <div className="reveal-modal-head">
          <strong>制作过程 · {texturePath}</strong>
          <button type="button" className="icon-btn" aria-label="关闭制作过程" onClick={onClose}><IconX size="sm" /></button>
        </div>
        {error && <div className="callout bad" role="alert">{error}</div>}
        <div className="reveal-canvas-wrap">
          <TextureRevealCanvas urls={frames.map((frame) => frame.image)} progress={progress} />
        </div>
        <div className="reveal-controls">
          <button type="button" className="primary" disabled={frames.length === 0} onClick={() => { if (progress >= 1) replay(); else setPlaying((value) => !value) }}>
            {playing ? <><IconSquare size="sm" />暂停</> : progress >= 1 ? <><IconPlay size="sm" />重播</> : <><IconPlay size="sm" />播放</>}
          </button>
          <label className="reveal-progress">
            <input type="range" min={0} max={1000} step={1} value={Math.round(progress * 1000)} aria-label="制作过程进度" onChange={(event) => { progressRef.current = Number(event.target.value) / 1000; setProgress(progressRef.current); setPlaying(false) }} />
          </label>
          <span className="pill">{versionLabel}</span>
        </div>
        <p className="reveal-caption">{frames.length > 1 ? '按保存历史逐版溶解，展示贴图如何一步步变成现在的样子。' : '没有历史备份时，按像素逐点显形展示最终贴图。每次保存都会自动保留旧版本。'}</p>
        {loading && <p className="reveal-caption">正在读取贴图历史…</p>}
      </div>
    </div>
  )
}
