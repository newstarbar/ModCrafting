import { useEffect, useMemo, useRef, useState } from 'react'
import { action } from '../../client.ts'
import { TextureStudio } from '../../TextureStudio.tsx'
import type { NativeTextureEntry } from '../../../../modcrafting-core/src/native-assets.ts'
import { IconCheck, IconPalette, IconRefresh, IconSparkles } from '../../Icon.tsx'

type Tool = 'pencil' | 'eraser' | 'eyedropper' | 'fill' | 'line' | 'rect'

const MC_PALETTE = [
  '#1b1f23', '#495057', '#868e96', '#dee2e6', '#ffffff', '#6f4e37',
  '#a0522d', '#d97706', '#f59e0b', '#facc15', '#84cc16', '#22c55e',
  '#10b981', '#06b6d4', '#38bdf8', '#3b82f6', '#6366f1', '#8b5cf6',
  '#a855f7', '#ec4899', '#f43f5e', '#ef4444', '#dc2626', '#7f1d1d'
]

function hexToRgba(hex: string): [number, number, number, number] {
  const clean = hex.replace('#', '')
  return [parseInt(clean.slice(0, 2), 16) || 0, parseInt(clean.slice(2, 4), 16) || 0, parseInt(clean.slice(4, 6), 16) || 0, 255]
}

function rgbaToHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
}

function decodeBase64(b64: string): Uint8ClampedArray {
  const bin = atob(b64)
  const out = new Uint8ClampedArray(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return out
}

function encodeBase64(bytes: Uint8ClampedArray): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}

export function NativeTextureStudio({
  projectPath,
  modId,
  disabled,
  projectRevision
}: {
  projectPath: string
  modId: string
  disabled: boolean
  projectRevision?: string
}) {
  const [mode, setMode] = useState<'native' | 'ai'>('native')
  const [textures, setTextures] = useState<NativeTextureEntry[]>([])
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [selected, setSelected] = useState<string>('')
  const [width, setWidth] = useState(16)
  const [height, setHeight] = useState(16)
  const [pixels, setPixels] = useState<Uint8ClampedArray>(() => new Uint8ClampedArray(16 * 16 * 4))
  const [revision, setRevision] = useState<string | null>(null)
  const [history, setHistory] = useState<Uint8ClampedArray[]>([])
  const [redoStack, setRedoStack] = useState<Uint8ClampedArray[]>([])
  const [tool, setTool] = useState<Tool>('pencil')
  const [color, setColor] = useState('#38bdf8')
  const [mirrorX, setMirrorX] = useState(false)
  const [showGrid, setShowGrid] = useState(true)
  const [zoom, setZoom] = useState(18)
  const [newCategory, setNewCategory] = useState<'item' | 'block' | 'entity' | 'gui' | 'particle'>('item')
  const [newName, setNewName] = useState('')
  const [newSize, setNewSize] = useState<16 | 32 | 64>(16)
  const [dirty, setDirty] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const previewRef = useRef<HTMLCanvasElement | null>(null)
  const drawing = useRef(false)
  const startPt = useRef<{ x: number; y: number } | null>(null)
  const snapshotBeforeStroke = useRef<Uint8ClampedArray | null>(null)

  async function refreshList(pick?: string) {
    setError('')
    try {
      const res = await action<{ textures: NativeTextureEntry[] }>({ operation: 'native_textures', projectPath })
      setTextures(res.textures)
      const next = pick || (res.textures.some((t) => t.name === selected) ? selected : res.textures[0]?.name || '')
      if (next && next !== selected) void loadTexture(next)
    } catch (e) { setError(String(e)) }
  }

  async function loadTexture(name: string) {
    setError(''); setStatus('')
    try {
      const res = await action<{ exists: boolean; width?: number; height?: number; pixelsBase64?: string; revision: string | null }>({
        operation: 'native_texture_read', projectPath, texturePath: name
      })
      setSelected(name)
      const w = res.width ?? 16, h = res.height ?? 16
      setWidth(w); setHeight(h)
      setPixels(res.pixelsBase64 ? decodeBase64(res.pixelsBase64) : new Uint8ClampedArray(w * h * 4))
      setRevision(res.revision)
      setHistory([]); setRedoStack([]); setDirty(false)
      setZoom(w <= 16 ? 20 : w <= 32 ? 12 : 7)
    } catch (e) { setError(String(e)) }
  }

  useEffect(() => { void refreshList() }, [projectPath, projectRevision])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = width * zoom
    canvas.height = height * zoom
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        ctx.fillStyle = (x + y) % 2 === 0 ? '#232a35' : '#1b212b'
        ctx.fillRect(x * zoom, y * zoom, zoom, zoom)
        const idx = (y * width + x) * 4
        const a = pixels[idx + 3]
        if (a > 0) {
          ctx.fillStyle = `rgba(${pixels[idx]},${pixels[idx + 1]},${pixels[idx + 2]},${a / 255})`
          ctx.fillRect(x * zoom, y * zoom, zoom, zoom)
        }
      }
    }
    if (showGrid && zoom >= 6) {
      ctx.strokeStyle = 'rgba(255,255,255,0.08)'
      ctx.lineWidth = 1
      for (let x = 0; x <= width; x += 1) { ctx.beginPath(); ctx.moveTo(x * zoom + 0.5, 0); ctx.lineTo(x * zoom + 0.5, height * zoom); ctx.stroke() }
      for (let y = 0; y <= height; y += 1) { ctx.beginPath(); ctx.moveTo(0, y * zoom + 0.5); ctx.lineTo(width * zoom, y * zoom + 0.5); ctx.stroke() }
    }
    const prev = previewRef.current
    if (prev) {
      prev.width = width; prev.height = height
      const pctx = prev.getContext('2d')!
      pctx.clearRect(0, 0, width, height)
      pctx.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0)
    }
  }, [pixels, width, height, zoom, showGrid])

  const filtered = useMemo(
    () => categoryFilter === 'all' ? textures : textures.filter((t) => t.category === categoryFilter),
    [textures, categoryFilter]
  )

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
    const pt = cellFromEvent(e)
    if (tool === 'eyedropper') {
      const idx = (pt.y * width + pt.x) * 4
      if (pixels[idx + 3] > 0) setColor(rgbaToHex(pixels[idx], pixels[idx + 1], pixels[idx + 2]))
      return
    }
    snapshotBeforeStroke.current = new Uint8ClampedArray(pixels)
    startPt.current = pt
    drawing.current = true
    const next = new Uint8ClampedArray(pixels)
    const rgba: [number, number, number, number] = tool === 'eraser' ? [0, 0, 0, 0] : hexToRgba(color)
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
    const rgba: [number, number, number, number] = tool === 'eraser' ? [0, 0, 0, 0] : hexToRgba(color)
    if (tool === 'pencil' || tool === 'eraser') {
      const next = new Uint8ClampedArray(pixels)
      plotPixel(next, pt.x, pt.y, rgba)
      setPixels(next)
      return
    }
    const base = new Uint8ClampedArray(snapshotBeforeStroke.current)
    const { x: x0, y: y0 } = startPt.current
    if (tool === 'line') {
      const steps = Math.max(Math.abs(pt.x - x0), Math.abs(pt.y - y0), 1)
      for (let i = 0; i <= steps; i += 1) {
        plotPixel(base, Math.round(x0 + (pt.x - x0) * (i / steps)), Math.round(y0 + (pt.y - y0) * (i / steps)), rgba)
      }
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
    if (snapshotBeforeStroke.current) {
      setHistory((prev) => [...prev.slice(-24), snapshotBeforeStroke.current!])
      setRedoStack([])
      snapshotBeforeStroke.current = null
    }
  }

  function undo() {
    if (!history.length) return
    const prev = history[history.length - 1]
    setRedoStack((r) => [...r, new Uint8ClampedArray(pixels)])
    setHistory((h) => h.slice(0, -1))
    setPixels(prev); setDirty(true)
  }

  function redo() {
    if (!redoStack.length) return
    const next = redoStack[redoStack.length - 1]
    setHistory((h) => [...h, new Uint8ClampedArray(pixels)])
    setRedoStack((r) => r.slice(0, -1))
    setPixels(next); setDirty(true)
  }

  async function saveTexture() {
    if (!selected) return
    setError(''); setStatus('正在保存…')
    try {
      const res = await action<{ revision: string; relativePath: string }>({
        operation: 'native_texture_save',
        projectPath,
        texturePath: selected,
        width,
        height,
        pixelsBase64: encodeBase64(pixels),
        expectedRevision: revision
      })
      setRevision(res.revision)
      setDirty(false)
      setStatus(`已保存至 ${res.relativePath}（已自动通知 AI）`)
      void refreshList(selected)
    } catch (e) { setError(String(e)); setStatus('') }
  }

  function createNewBlank() {
    const clean = newName.trim().toLowerCase().replace(/[^a-z0-9_/-]/g, '')
    if (!clean) return
    const full = `${newCategory}/${clean}`
    setSelected(full)
    setWidth(newSize); setHeight(newSize)
    setPixels(new Uint8ClampedArray(newSize * newSize * 4))
    setRevision(null); setHistory([]); setRedoStack([]); setDirty(true)
    setZoom(newSize <= 16 ? 20 : newSize <= 32 ? 12 : 7)
    setNewName('')
    setStatus(`已新建空白 ${newSize}×${newSize} 画布：${full}（绘制后点击保存落盘）`)
  }

  return (
    <div className="studio-stack">
      <div className="studio-tabs">
        <button className={mode === 'native' ? 'active' : ''} onClick={() => setMode('native')}><IconPalette size="sm" />全域原生像素工作室（Item / Block / Entity / GUI）</button>
        <button className={mode === 'ai' ? 'active' : ''} onClick={() => setMode('ai')}><IconSparkles size="sm" />AI 图生像素流水线</button>
      </div>

      {mode === 'ai' ? (
        <TextureStudio projectPath={projectPath} modId={modId} revision={projectRevision} />
      ) : (
        <div className="studio-split">
          <aside className="studio-list-pane">
            <div className="row between">
              <strong>全部贴图 ({filtered.length})</strong>
              <button className="icon-btn" title="刷新" onClick={() => void refreshList()}><IconRefresh size="sm" /></button>
            </div>
            <div className="pill-filter">
              {(['all', 'item', 'block', 'entity', 'gui', 'particle'] as const).map((cat) => (
                <button key={cat} className={categoryFilter === cat ? 'active' : ''} onClick={() => setCategoryFilter(cat)}>
                  {cat === 'all' ? '全部' : cat}
                </button>
              ))}
            </div>
            <div className="create-inline">
              <select value={newCategory} onChange={(e) => setNewCategory(e.target.value as typeof newCategory)}>
                <option value="item">item/</option><option value="block">block/</option><option value="entity">entity/</option><option value="gui">gui/</option><option value="particle">particle/</option>
              </select>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="新贴图名" />
              <select value={newSize} onChange={(e) => setNewSize(Number(e.target.value) as 16 | 32 | 64)}>
                <option value={16}>16</option><option value={32}>32</option><option value={64}>64</option>
              </select>
              <button disabled={!newName.trim()} onClick={createNewBlank}>新建</button>
            </div>
            <div className="asset-list">
              {filtered.map((item) => (
                <button key={item.name} className={selected === item.name ? 'active' : ''} onClick={() => void loadTexture(item.name)}>
                  <span>{item.name}</span>
                  <small>{item.width}×{item.height}</small>
                </button>
              ))}
              {filtered.length === 0 && <p className="muted">该分类暂无 PNG，可在上方直接新建或让 AI 生成。</p>}
            </div>
          </aside>

          <section className="studio-canvas-pane">
            <div className="studio-toolbar">
              <div className="row wrap">
                {(['pencil', 'eraser', 'fill', 'line', 'rect', 'eyedropper'] as const).map((t) => (
                  <button key={t} className={tool === t ? 'primary' : ''} onClick={() => setTool(t)}>
                    {t === 'pencil' ? '画笔' : t === 'eraser' ? '橡皮' : t === 'fill' ? '填充' : t === 'line' ? '直线' : t === 'rect' ? '矩形' : '吸管'}
                  </button>
                ))}
                <button className={mirrorX ? 'primary' : ''} onClick={() => setMirrorX((v) => !v)}>左右镜像</button>
                <button className={showGrid ? 'primary' : ''} onClick={() => setShowGrid((v) => !v)}>网格</button>
                <button disabled={!history.length} onClick={undo}>撤销</button>
                <button disabled={!redoStack.length} onClick={redo}>重做</button>
              </div>
              <button className="primary" disabled={disabled || !selected || !dirty} onClick={() => void saveTexture()}>
                <IconCheck size="sm" />{dirty ? '保存贴图' : '已同步'}
              </button>
            </div>

            {error && <div className="callout bad">{error}</div>}
            {status && <div className="callout ok">{status}</div>}

            <div className="pixel-stage">
              <div className="pixel-canvas-wrap">
                {selected ? (
                  <canvas
                    ref={canvasRef}
                    className="pixel-canvas"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerLeave={onPointerUp}
                  />
                ) : (
                  <p className="muted">选择左侧任意原生 PNG 贴图，或在左侧输入名称新建画布。</p>
                )}
              </div>

              <div className="pixel-inspector">
                <div className="swatch-preview">
                  <div className="mc-slot-preview"><canvas ref={previewRef} style={{ width: 64, height: 64, imageRendering: 'pixelated' }} /></div>
                  <div>
                    <strong>{selected || '未选择'}</strong>
                    <p className="muted">{width}×{height} px · 缩放 {zoom}×</p>
                    <input type="range" min={4} max={28} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
                  </div>
                </div>
                <label className="row"><span>当前色</span><input type="color" value={color} onChange={(e) => setColor(e.target.value)} /><code>{color}</code></label>
                <div className="palette-grid">
                  {MC_PALETTE.map((hex) => (
                    <button key={hex} className={color.toLowerCase() === hex ? 'swatch active' : 'swatch'} style={{ background: hex }} onClick={() => { setColor(hex); if (tool === 'eraser') setTool('pencil') }} title={hex} />
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
