import { useEffect, useMemo, useRef, useState } from 'react'
import { action, mediaUrl } from '../../client.ts'
import { TextureRevealModal } from '../../components/CreationReveal.tsx'
import { TextureStudio } from '../../TextureStudio.tsx'
import type { NativeSoundEntry, NativeTextureEntry } from '../../../../modcrafting-core/src/native-assets.ts'
import { IconCheck, IconDownload, IconPalette, IconRefresh, IconSend, IconSparkles, IconVolume } from '../../Icon.tsx'
import { formatUiError, isAbortError, isEditableTarget } from '../../ui-utils.ts'

type Tool = 'pencil' | 'eraser' | 'eyedropper' | 'fill' | 'line' | 'rect'

const MC_PALETTE = [
  '#1b1f23', '#495057', '#868e96', '#dee2e6', '#ffffff', '#6f4e37',
  '#a0522d', '#d97706', '#f59e0b', '#facc15', '#84cc16', '#22c55e',
  '#10b981', '#06b6d4', '#38bdf8', '#3b82f6', '#6366f1', '#8b5cf6',
  '#a855f7', '#ec4899', '#f43f5e', '#ef4444', '#dc2626', '#7f1d1d'
]

function hexToRgba(hex: string, alpha = 255): [number, number, number, number] {
  const clean = hex.replace('#', '')
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
    Math.max(0, Math.min(255, Math.round(alpha)))
  ]
}

function rgbaToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
}

function decodeBase64Pixels(b64: string, width: number, height: number): Uint8ClampedArray {
  const expected = Math.max(1, width) * Math.max(1, height) * 4
  const out = new Uint8ClampedArray(expected)
  try {
    const bin = atob(b64)
    const len = Math.min(bin.length, expected)
    for (let i = 0; i < len; i += 1) out[i] = bin.charCodeAt(i)
  } catch {
    /* corrupt base64 falls back to blank canvas rather than crashing the panel */
  }
  return out
}

function normalizedPixels(pixels: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const expected = Math.max(1, width) * Math.max(1, height) * 4
  const copy = new Uint8ClampedArray(expected)
  copy.set(pixels.subarray(0, expected))
  return copy
}

function computeFitZoom(w: number, h: number): number {
  const maxDim = Math.max(w, h, 1)
  if (maxDim <= 16) return 22
  if (maxDim <= 32) return 12
  if (maxDim <= 64) return 6
  if (maxDim <= 128) return 3
  if (maxDim <= 256) return 2
  return 1
}

function pixelsToPngDataUrl(pixels: Uint8ClampedArray, width: number, height: number): string {
  const off = document.createElement('canvas')
  off.width = width; off.height = height
  const ctx = off.getContext('2d')
  if (!ctx) return ''
  ctx.putImageData(new ImageData(normalizedPixels(pixels, width, height), width, height), 0, 0)
  return off.toDataURL('image/png')
}

export function NativeTextureStudio({
  projectPath,
  modId,
  disabled,
  projectRevision,
  initialSubTab,
  initialAssetId,
  audio = true,
  contentBinding = true,
  onDirtyChange
}: {
  projectPath: string
  modId: string
  disabled: boolean
  projectRevision?: string
  initialSubTab?: string
  initialAssetId?: string
  /** Audio is a separate capability; focused texture editions hide this tab. */
  audio?: boolean
  /** Binding to item definitions requires the content module. */
  contentBinding?: boolean
  onDirtyChange?: (dirty: boolean) => void
}) {
  const [mode, setMode] = useState<'native' | 'audio' | 'ai'>(() =>
    initialSubTab === 'audio' && audio ? 'audio' : initialSubTab === 'ai' ? 'ai' : 'native'
  )
  const [textures, setTextures] = useState<NativeTextureEntry[]>([])
  const [sounds, setSounds] = useState<NativeSoundEntry[]>([])
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<string>(initialAssetId || '')
  const [width, setWidth] = useState(16)
  const [height, setHeight] = useState(16)
  const [pixels, setPixels] = useState<Uint8ClampedArray>(() => new Uint8ClampedArray(16 * 16 * 4))
  const [revision, setRevision] = useState<string | null>(null)
  const [history, setHistory] = useState<Uint8ClampedArray[]>([])
  const [redoStack, setRedoStack] = useState<Uint8ClampedArray[]>([])
  const [tool, setTool] = useState<Tool>('pencil')
  const [color, setColor] = useState('#38bdf8')
  const [alpha, setAlpha] = useState(255)
  const [mirrorX, setMirrorX] = useState(false)
  const [showGrid, setShowGrid] = useState(true)
  const [zoom, setZoom] = useState(16)
  const [newCategory, setNewCategory] = useState<'item' | 'block' | 'entity' | 'gui' | 'particle'>('item')
  const [newName, setNewName] = useState('')
  const [newSize, setNewSize] = useState<16 | 32 | 64 | 128>(16)
  const [dirty, setDirty] = useState(false)
  const [aiDirty, setAiDirty] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [audioNote, setAudioNote] = useState('')
  const [revealOpen, setRevealOpen] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const previewRef = useRef<HTMLCanvasElement | null>(null)
  const offscreenRef = useRef<HTMLCanvasElement | null>(null)
  const drawing = useRef(false)
  const lastPt = useRef<{ x: number; y: number } | null>(null)
  const startPt = useRef<{ x: number; y: number } | null>(null)
  const snapshotBeforeStroke = useRef<Uint8ClampedArray | null>(null)
  const listSeqRef = useRef(0)
  const loadSeqRef = useRef(0)

  const anyDirty = dirty || aiDirty

  useEffect(() => {
    onDirtyChange?.(anyDirty)
    return () => { onDirtyChange?.(false) }
  }, [anyDirty, onDirtyChange])

  useEffect(() => {
    const next = initialSubTab === 'audio' && !audio ? 'native' : initialSubTab
    if (next === 'audio' || next === 'ai' || next === 'native') setMode(next)
  }, [initialSubTab, audio])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  async function refreshList(pick?: string, forceReloadCurrent = false) {
    const seq = ++listSeqRef.current
    setError('')
    try {
      const [texRes, soundRes] = await Promise.all([
        action<{ textures: NativeTextureEntry[] }>({ operation: 'native_textures', projectPath }),
        audio
          ? action<{ sounds: NativeSoundEntry[] }>({ operation: 'native_sounds', projectPath }).catch(() => ({ sounds: [] }))
          : Promise.resolve({ sounds: [] })
      ])
      if (seq !== listSeqRef.current) return
      setTextures(texRes.textures)
      setSounds(audio ? (soundRes.sounds ?? []) : [])
      const wanted = pick || initialAssetId || selected
      const match = texRes.textures.find((t) => t.name === wanted)
      const next = match?.name || texRes.textures[0]?.name || ''
      if (next && (next !== selected || forceReloadCurrent || (match && match.revision !== revision && !dirty))) {
        void loadTexture(next, true)
      }
    } catch (e) {
      if (seq === listSeqRef.current && !isAbortError(e)) setError(formatUiError(e))
    }
  }

  async function loadTexture(name: string, skipConfirm = false) {
    if (!skipConfirm && dirty && name !== selected && !window.confirm('当前贴图有未保存改动，确定切换并放弃草稿吗？')) return
    const seq = ++loadSeqRef.current
    setError(''); setStatus('')
    try {
      const res = await action<{ exists: boolean; width?: number; height?: number; pixelsBase64?: string; revision: string | null }>({
        operation: 'native_texture_read', projectPath, texturePath: name
      })
      if (seq !== loadSeqRef.current) return
      setSelected(name)
      const w = Math.max(1, res.width ?? 16), h = Math.max(1, res.height ?? 16)
      setWidth(w); setHeight(h)
      setPixels(res.pixelsBase64 ? decodeBase64Pixels(res.pixelsBase64, w, h) : new Uint8ClampedArray(w * h * 4))
      setRevision(res.revision)
      setHistory([]); setRedoStack([]); setDirty(false)
      setZoom(computeFitZoom(w, h))
      setShowGrid(Math.max(w, h) <= 64)
    } catch (e) {
      if (seq === loadSeqRef.current && !isAbortError(e)) setError(formatUiError(e))
    }
  }

  useEffect(() => { void refreshList(initialAssetId) }, [projectPath, projectRevision, initialAssetId, audio])

  // Fast offscreen-canvas blit rendering (60fps even for 256×256 / 512×512 PNGs).
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const safeW = Math.max(1, width), safeH = Math.max(1, height)
    const cw = Math.max(1, Math.round(safeW * zoom))
    const ch = Math.max(1, Math.round(safeH * zoom))
    canvas.width = cw
    canvas.height = ch
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.imageSmoothingEnabled = false

    // Checkerboard background scaled comfortably
    const tile = Math.max(8, Math.min(16, Math.round(zoom >= 6 ? zoom : 10)))
    for (let y = 0; y < ch; y += tile) {
      for (let x = 0; x < cw; x += tile) {
        ctx.fillStyle = ((x / tile + y / tile) & 1) === 0 ? '#262d38' : '#1b212b'
        ctx.fillRect(x, y, tile, tile)
      }
    }

    let off = offscreenRef.current
    if (!off) { off = document.createElement('canvas'); offscreenRef.current = off }
    if (off.width !== safeW || off.height !== safeH) { off.width = safeW; off.height = safeH }
    const octx = off.getContext('2d')
    if (!octx) return
    try {
      octx.putImageData(new ImageData(normalizedPixels(pixels, safeW, safeH), safeW, safeH), 0, 0)
      ctx.drawImage(off, 0, 0, cw, ch)
    } catch {
      /* ignore transient dimension change */
    }

    if (showGrid && zoom >= 6 && Math.max(safeW, safeH) <= 128) {
      ctx.strokeStyle = 'rgba(255,255,255,0.1)'
      ctx.lineWidth = 1
      for (let x = 0; x <= safeW; x += 1) { ctx.beginPath(); ctx.moveTo(x * zoom + 0.5, 0); ctx.lineTo(x * zoom + 0.5, ch); ctx.stroke() }
      for (let y = 0; y <= safeH; y += 1) { ctx.beginPath(); ctx.moveTo(0, y * zoom + 0.5); ctx.lineTo(cw, y * zoom + 0.5); ctx.stroke() }
    }

    const prev = previewRef.current
    if (prev) {
      prev.width = safeW; prev.height = safeH
      const pctx = prev.getContext('2d')
      if (pctx) {
        pctx.clearRect(0, 0, safeW, safeH)
        pctx.drawImage(off, 0, 0)
      }
    }
  }, [mode, pixels, width, height, zoom, showGrid])

  // Keyboard shortcuts when editing native textures
  useEffect(() => {
    if (mode !== 'native') return
    const onKey = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (!disabled) { if (e.shiftKey) redo(); else undo() } return }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); if (!disabled) redo(); return }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (dirty && !disabled && selected) void saveTexture(); return }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 'b') setTool('pencil')
      else if (k === 'e') setTool('eraser')
      else if (k === 'g') setTool('fill')
      else if (k === 'i') setTool('eyedropper')
      else if (k === 'l') setTool('line')
      else if (k === 'r') setTool('rect')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mode, history, redoStack, pixels, dirty, disabled, selected])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return textures.filter((t) => {
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false
      if (q && !t.name.toLowerCase().includes(q)) return false
      return true
    })
  }, [textures, categoryFilter, search])

  function plotPixel(buf: Uint8ClampedArray, x: number, y: number, rgba: [number, number, number, number]) {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const idx = (y * width + x) * 4
    buf[idx] = rgba[0]; buf[idx + 1] = rgba[1]; buf[idx + 2] = rgba[2]; buf[idx + 3] = rgba[3]
    if (mirrorX) {
      const mx = width - 1 - x
      const midx = (y * width + mx) * 4
      buf[midx] = rgba[0]; buf[midx + 1] = rgba[1]; buf[midx + 2] = rgba[2]; buf[midx + 3] = rgba[3]
    }
  }

  function plotLine(buf: Uint8ClampedArray, x0: number, y0: number, x1: number, y1: number, rgba: [number, number, number, number]) {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)
    for (let i = 0; i <= steps; i += 1) {
      plotPixel(buf, Math.round(x0 + (x1 - x0) * (i / steps)), Math.round(y0 + (y1 - y0) * (i / steps)), rgba)
    }
  }

  function floodFill(buf: Uint8ClampedArray, sx: number, sy: number, replacement: [number, number, number, number]) {
    const startIdx = (sy * width + sx) * 4
    const target = [buf[startIdx], buf[startIdx + 1], buf[startIdx + 2], buf[startIdx + 3]]
    if (target.every((v, i) => v === replacement[i])) return
    const queue: Array<[number, number]> = [[sx, sy]]
    const seen = new Uint8Array(width * height)
    while (queue.length) {
      const [x, y] = queue.pop()!
      if (x < 0 || y < 0 || x >= width || y >= height) continue
      const pos = y * width + x
      if (seen[pos]) continue
      const idx = pos * 4
      if (buf[idx] !== target[0] || buf[idx + 1] !== target[1] || buf[idx + 2] !== target[2] || buf[idx + 3] !== target[3]) continue
      seen[pos] = 1
      buf[idx] = replacement[0]; buf[idx + 1] = replacement[1]; buf[idx + 2] = replacement[2]; buf[idx + 3] = replacement[3]
      queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1])
    }
  }

  function cellFromEvent(e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const rect = canvasRef.current!.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(width - 1, Math.floor((e.clientX - rect.left) / zoom))),
      y: Math.max(0, Math.min(height - 1, Math.floor((e.clientY - rect.top) / zoom)))
    }
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled || !selected) return
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* synthetic pointers */ }
    const pt = cellFromEvent(e)
    if (tool === 'eyedropper') {
      const idx = (pt.y * width + pt.x) * 4
      if (pixels[idx + 3] > 0) {
        setColor(rgbaToHex(pixels[idx], pixels[idx + 1], pixels[idx + 2]))
        setAlpha(pixels[idx + 3])
      }
      return
    }
    snapshotBeforeStroke.current = new Uint8ClampedArray(pixels)
    startPt.current = pt
    lastPt.current = pt
    drawing.current = true
    const next = new Uint8ClampedArray(pixels)
    const rgba: [number, number, number, number] = tool === 'eraser' ? [0, 0, 0, 0] : hexToRgba(color, alpha)
    if (tool === 'fill') {
      floodFill(next, pt.x, pt.y, rgba)
      setHistory((prev) => [...prev.slice(-24), snapshotBeforeStroke.current!])
      setRedoStack([]); setPixels(next); setDirty(true); drawing.current = false
      return
    }
    plotPixel(next, pt.x, pt.y, rgba)
    setPixels(next); setDirty(true)
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || !startPt.current || !snapshotBeforeStroke.current) return
    const pt = cellFromEvent(e)
    const rgba: [number, number, number, number] = tool === 'eraser' ? [0, 0, 0, 0] : hexToRgba(color, alpha)
    if (tool === 'pencil' || tool === 'eraser') {
      const from = lastPt.current ?? pt
      const next = new Uint8ClampedArray(pixels)
      plotLine(next, from.x, from.y, pt.x, pt.y, rgba)
      lastPt.current = pt
      setPixels(next)
      return
    }
    const base = new Uint8ClampedArray(snapshotBeforeStroke.current)
    const { x: x0, y: y0 } = startPt.current
    if (tool === 'line') {
      plotLine(base, x0, y0, pt.x, pt.y, rgba)
    } else if (tool === 'rect') {
      const minX = Math.min(x0, pt.x), maxX = Math.max(x0, pt.x), minY = Math.min(y0, pt.y), maxY = Math.max(y0, pt.y)
      for (let x = minX; x <= maxX; x += 1) { plotPixel(base, x, minY, rgba); plotPixel(base, x, maxY, rgba) }
      for (let y = minY; y <= maxY; y += 1) { plotPixel(base, minX, y, rgba); plotPixel(base, maxX, y, rgba) }
    }
    setPixels(base)
  }

  function onPointerUp() {
    if (!drawing.current) return
    drawing.current = false
    lastPt.current = null
    if (snapshotBeforeStroke.current) {
      setHistory((prev) => [...prev.slice(-24), snapshotBeforeStroke.current!])
      setRedoStack([])
      snapshotBeforeStroke.current = null
    }
  }

  function undo() {
    if (!history.length || disabled) return
    const prev = history[history.length - 1]
    setRedoStack((r) => [...r, new Uint8ClampedArray(pixels)])
    setHistory((h) => h.slice(0, -1))
    setPixels(prev); setDirty(true)
  }

  function redo() {
    if (!redoStack.length || disabled) return
    const next = redoStack[redoStack.length - 1]
    setHistory((h) => [...h, new Uint8ClampedArray(pixels)])
    setRedoStack((r) => r.slice(0, -1))
    setPixels(next); setDirty(true)
  }

  async function saveTexture() {
    if (!selected || disabled) return
    setError(''); setStatus('正在压缩并保存 PNG…')
    try {
      // Send compressed PNG instead of raw uncompressed RGBA so 256×256/512×512 never hit payload limits.
      const pngBase64 = pixelsToPngDataUrl(pixels, width, height)
      const res = await action<{ revision: string; relativePath: string }>({
        operation: 'native_texture_save',
        projectPath,
        texturePath: selected,
        width,
        height,
        pngBase64,
        expectedRevision: revision
      })
      setRevision(res.revision)
      setDirty(false)
      setStatus(`已保存至 ${res.relativePath}（已自动同步到 AI 协作队列）`)
      void refreshList(selected, false)
    } catch (e) {
      if (!isAbortError(e)) setError(formatUiError(e))
      setStatus('')
    }
  }

  function importPngFile(file: File | undefined) {
    if (!file || !selected || disabled) return
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(url)
      const w = Math.max(1, Math.min(512, img.naturalWidth || width))
      const h = Math.max(1, Math.min(512, img.naturalHeight || height))
      const off = document.createElement('canvas')
      off.width = w; off.height = h
      const ctx = off.getContext('2d')
      if (!ctx) return
      ctx.drawImage(img, 0, 0, w, h)
      const data = ctx.getImageData(0, 0, w, h).data
      setHistory((prev) => [...prev.slice(-24), new Uint8ClampedArray(pixels)])
      setWidth(w); setHeight(h); setPixels(new Uint8ClampedArray(data))
      setZoom(computeFitZoom(w, h)); setDirty(true)
      setStatus(`已导入 ${file.name} (${w}×${h})，点击「保存贴图」落盘。`)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      setError(`无法解码图片「${file.name}」，请确认文件为未损坏的 PNG 格式。`)
    }
    img.src = url
  }

  function downloadCurrentPng() {
    if (!selected) return
    const url = pixelsToPngDataUrl(pixels, width, height)
    if (!url) return
    const link = document.createElement('a')
    link.href = url
    link.download = `${selected.split('/').at(-1) || 'texture'}.png`
    link.click()
  }

  function createNewBlank() {
    if (disabled) return
    const clean = newName.trim().toLowerCase().replace(/[^a-z0-9_/-]/g, '')
    if (!clean) return
    const full = `${newCategory}/${clean}`
    setSelected(full)
    setWidth(newSize); setHeight(newSize)
    setPixels(new Uint8ClampedArray(newSize * newSize * 4))
    setRevision(null); setHistory([]); setRedoStack([]); setDirty(true)
    setZoom(computeFitZoom(newSize, newSize))
    setShowGrid(newSize <= 64)
    setNewName('')
    setStatus(`已新建空白 ${newSize}×${newSize} 画布：${full}（绘制后点击保存落盘）`)
  }

  async function sendAudioFeedback(sound: NativeSoundEntry) {
    const text = audioNote.trim() || `请优化音频 ${sound.id} 的音色/响度或触发时机`
    try {
      await action({ operation: 'feedback_add', kind: 'issue_pin', panel: 'textures', targetPath: sound.relativePath, summary: `音频反馈 (${sound.id})：${text}` })
      setAudioNote('')
      setStatus(`已发送音频 ${sound.id} 的反馈给 AI。`)
    } catch (e) { if (!isAbortError(e)) setError(formatUiError(e)) }
  }

  return (
    <div className="studio-stack">
      <div className="studio-tabs">
        <button type="button" className={mode === 'native' ? 'active' : ''} onClick={() => setMode('native')}>
          <IconPalette size="sm" />全域原生贴图 ({textures.length})
        </button>
        {audio && (
          <button type="button" className={mode === 'audio' ? 'active' : ''} onClick={() => setMode('audio')}>
            <IconVolume size="sm" />音频试听台 ({sounds.length})
          </button>
        )}
        <button type="button" className={mode === 'ai' ? 'active' : ''} onClick={() => setMode('ai')}>
          <IconSparkles size="sm" />AI 图生像素流水线
        </button>
      </div>

      {mode === 'ai' ? (
        <TextureStudio projectPath={projectPath} modId={modId} revision={projectRevision} allowBinding={contentBinding} disabled={disabled} onDirtyChange={setAiDirty} />
      ) : mode === 'audio' && audio ? (
        <section className="studio-card">
          <div className="studio-card-head">
            <div>
              <h3><IconVolume size="sm" /> 模组原创与自定义音频试听台（sounds.json / *.ogg）</h3>
              <p className="muted">直接在浏览器播放试听工程内 OGG 音效，核对中英字幕键与音量质感，并一键反馈给 AI 调整混音。</p>
            </div>
            <button type="button" onClick={() => void refreshList(selected, false)}><IconRefresh size="sm" />刷新音频</button>
          </div>
          {error && <div className="callout bad" role="alert">{error}</div>}
          {status && <div className="callout ok" role="status">{status}</div>}
          {sounds.length === 0 ? (
            <p className="muted">工程中暂无自定义 <code>assets/{modId}/sounds/*.ogg</code> 音频文件。</p>
          ) : (
            <>
              {!disabled && (
                <div className="row wrap" style={{ marginBottom: 14 }}>
                  <input className="grow" aria-label="音频反馈说明" value={audioNote} onChange={(e) => setAudioNote(e.target.value)} placeholder="试听后想调整哪条音效的混响/低频/响度？先填意见再点对应音频的“反馈给 AI”…" />
                </div>
              )}
              <div className="audio-grid">
                {sounds.map((s) => (
                  <article key={s.id} className="audio-card">
                    <div className="row between">
                      <strong>{s.name}.ogg</strong>
                      <span className="pill">{(s.sizeBytes / 1024).toFixed(1)} KB</span>
                    </div>
                    <small className="muted">
                      {s.eventName ? `事件: ${modId}:${s.eventName}` : s.relativePath}
                      {s.subtitleZh ? ` · 「${s.subtitleZh}」` : ''}
                    </small>
                    <audio controls preload="none" src={mediaUrl(s.relativePath)} className="audio-player" />
                    {!disabled && (
                      <button type="button" className="audio-fb-btn" onClick={() => void sendAudioFeedback(s)}>
                        <IconSend size="xs" />反馈这条音效给 AI
                      </button>
                    )}
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      ) : (
        <div className="studio-split">
          <aside className="studio-list-pane">
            <div className="row between">
              <strong>全部贴图 ({filtered.length})</strong>
              <button type="button" className="icon-btn" aria-label="刷新并重新读取贴图列表" title="刷新并重新读取" onClick={() => void refreshList(selected, true)}><IconRefresh size="sm" /></button>
            </div>
            <input aria-label="搜索贴图" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="搜索贴图名…" style={{ margin: 0, padding: '6px 9px' }} />
            <div className="pill-filter">
              {(['all', 'item', 'block', 'entity', 'gui', 'particle', 'other'] as const).map((cat) => (
                <button key={cat} type="button" className={categoryFilter === cat ? 'active' : ''} onClick={() => setCategoryFilter(cat)}>
                  {cat === 'all' ? '全部' : cat === 'other' ? '其他/图标' : cat}
                </button>
              ))}
            </div>
            {!disabled && (
              <details className="create-drawer">
                <summary>+ 新建空白 PNG 画布</summary>
                <div className="create-form-stack">
                  <div className="row" style={{ gap: 6 }}>
                    <select aria-label="新贴图分类" value={newCategory} onChange={(e) => setNewCategory(e.target.value as typeof newCategory)} style={{ flex: 1 }}>
                      <option value="item">item/</option><option value="block">block/</option><option value="entity">entity/</option><option value="gui">gui/</option><option value="particle">particle/</option>
                    </select>
                    <select aria-label="新贴图尺寸" value={newSize} onChange={(e) => setNewSize(Number(e.target.value) as 16 | 32 | 64 | 128)} style={{ width: 84 }}>
                      <option value={16}>16px</option><option value={32}>32px</option><option value={64}>64px</option><option value={128}>128px</option>
                    </select>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <input className="grow" aria-label="新贴图名称" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="新贴图名称（小写英文）" style={{ margin: 0, minWidth: 0 }} />
                    <button type="button" disabled={!newName.trim()} onClick={createNewBlank}>创建</button>
                  </div>
                </div>
              </details>
            )}
            <div className="asset-list">
              {filtered.map((item) => (
                <button key={item.name} type="button" className={selected === item.name ? 'active' : ''} onClick={() => void loadTexture(item.name)}>
                  {item.thumbnail && <img className="thumb-mini" src={item.thumbnail} alt="" loading="lazy" />}
                  <span title={item.name}>{item.name}</span>
                  <small>{item.width}×{item.height}</small>
                </button>
              ))}
              {filtered.length === 0 && <p className="muted" style={{ fontSize: 12 }}>该分类暂无 PNG，可展开上方“新建空白 PNG”或让 AI 生成。</p>}
            </div>
          </aside>

          <section className="studio-canvas-pane">
            <div className="studio-toolbar">
              <div className="row wrap" style={{ gap: 6 }}>
                {(['pencil', 'eraser', 'fill', 'line', 'rect', 'eyedropper'] as const).map((t) => (
                  <button key={t} type="button" disabled={disabled} className={tool === t ? 'primary' : ''} onClick={() => setTool(t)} title={t}>
                    {t === 'pencil' ? '画笔 (B)' : t === 'eraser' ? '橡皮 (E)' : t === 'fill' ? '填充 (G)' : t === 'line' ? '直线 (L)' : t === 'rect' ? '矩形 (R)' : '吸管 (I)'}
                  </button>
                ))}
                <button type="button" disabled={disabled} className={mirrorX ? 'primary' : ''} onClick={() => setMirrorX((v) => !v)}>镜像</button>
                <button type="button" className={showGrid ? 'primary' : ''} onClick={() => setShowGrid((v) => !v)}>网格</button>
                <button type="button" disabled={disabled || !history.length} onClick={undo} title="Ctrl+Z">撤销</button>
                <button type="button" disabled={disabled || !redoStack.length} onClick={redo} title="Ctrl+Y">重做</button>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button type="button" disabled={!selected} onClick={() => setRevealOpen(true)} title="动态回放这张贴图的制作过程（历史版本溶解 / 像素逐点显形）">制作过程</button>
                <button type="button" disabled={!selected} onClick={downloadCurrentPng} title="下载 PNG"><IconDownload size="xs" />导出</button>
                <label className={`button-like${disabled || !selected ? ' is-disabled' : ''}`} style={{ padding: '7px 10px', fontSize: 12, margin: 0 }}>
                  导入 PNG
                  <input type="file" accept="image/png" hidden disabled={disabled || !selected} onChange={(e) => { importPngFile(e.target.files?.[0]); e.target.value = '' }} />
                </label>
                <button type="button" className="primary" disabled={disabled || !selected || !dirty} onClick={() => void saveTexture()}>
                  <IconCheck size="sm" />{dirty ? '保存贴图 (Ctrl/⌘+S)' : '已同步'}
                </button>
              </div>
            </div>

            {error && <div className="callout bad" role="alert">{error}</div>}
            {status && <div className="callout ok" role="status">{status}</div>}

            <div className="pixel-stage-wrap">
              <div className="pixel-stage">
                {selected ? (
                  <canvas
                    ref={canvasRef}
                    className="pixel-canvas"
                    aria-label={`原生贴图画布 ${selected}`}
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                  />
                ) : (
                  <p className="muted">选择左侧任意原生 PNG 贴图，或新建空白画布开始绘制。</p>
                )}
              </div>

              <div className="pixel-inspector">
                <div className="swatch-preview">
                  <div className="mc-slot-preview"><canvas ref={previewRef} aria-label="1:1 物品槽预览" style={{ width: 64, height: 64, objectFit: 'contain', imageRendering: width <= 64 ? 'pixelated' : 'auto' }} /></div>
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={selected}>{selected || '未选择'}</strong>
                    <p className="muted" style={{ margin: '2px 0 6px', fontSize: 12 }}>{width}×{height} px · 缩放 {zoom}×</p>
                    <div className="row" style={{ gap: 4 }}>
                      <button type="button" className="icon-btn-tiny" onClick={() => setZoom(computeFitZoom(width, height))}>适应</button>
                      <button type="button" className="icon-btn-tiny" onClick={() => setZoom(1)}>1:1</button>
                      <button type="button" className="icon-btn-tiny" aria-label="缩小画布" onClick={() => setZoom((z) => Math.max(0.5, z >= 2 ? z - 1 : z / 2))}>-</button>
                      <button type="button" className="icon-btn-tiny" aria-label="放大画布" onClick={() => setZoom((z) => Math.min(32, z < 1 ? 1 : z + 1))}>+</button>
                    </div>
                  </div>
                </div>
                <label style={{ margin: 0 }}>
                  <span>缩放倍率 ({zoom}×)</span>
                  <input type="range" min={width >= 128 ? 0.5 : 2} max={width >= 128 ? 6 : 28} step={width >= 128 ? 0.5 : 1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
                </label>
                <div className="row between">
                  <label className="row" style={{ margin: 0, gap: 6 }}><span>颜色</span><input type="color" aria-label="画笔颜色" value={color} disabled={disabled} onChange={(e) => setColor(e.target.value)} style={{ width: 34, height: 28, padding: 2, margin: 0 }} /><code>{color}</code></label>
                </div>
                <label style={{ margin: 0 }}>
                  <span>不透明度 ({Math.round((alpha / 255) * 100)}%)</span>
                  <input type="range" min={10} max={255} value={alpha} disabled={disabled} onChange={(e) => setAlpha(Number(e.target.value))} />
                </label>
                <div className="palette-grid">
                  {MC_PALETTE.map((hex) => (
                    <button key={hex} type="button" aria-label={`选择颜色 ${hex}`} disabled={disabled} className={color.toLowerCase() === hex ? 'swatch active' : 'swatch'} style={{ background: hex }} onClick={() => { setColor(hex); if (tool === 'eraser') setTool('pencil') }} title={hex} />
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
      {revealOpen && selected && (
        <TextureRevealModal
          projectPath={projectPath}
          texturePath={selected}
          fallbackImage={pixelsToPngDataUrl(pixels, width, height)}
          onClose={() => setRevealOpen(false)}
        />
      )}
    </div>
  )
}
