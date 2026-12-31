import { useEffect, useMemo, useRef, useState } from 'react'
import { action, currentSession } from './client.ts'
import { useRevisionReload } from './useRevisionReload.ts'
import { contentObjectSchema, newContentObject, type ContentDocument, type ContentFile, type ContentObject } from '../../modcrafting-core/src/content-model.ts'
import type { ContentRequest } from '../../modcrafting-core/src/content-workspace.ts'
import { meshVoxel } from '../../modcrafting-core/src/voxel-mesh.ts'
import { voxelRevealOrder } from '../../modcrafting-core/src/creation-reveal.ts'
import { VoxelCanvas, type VoxelEdit } from './VoxelCanvas.tsx'
import { defaultVoxel, flattenVoxel, gridFromDsl, layersFromGrid, paletteSymbolsOf, sizeOf } from './voxel-editor.ts'
import { formatUiError, safeSessionGet, safeSessionRemove, safeSessionSet } from './ui-utils.ts'

type Request = ContentRequest extends infer T ? T extends { projectPath: string } ? Omit<T, 'projectPath'> : never : never
type Reply = { document?: ContentDocument; documents?: ContentDocument[]; files?: ContentFile[]; previewRevision?: string; image?: string }
type Tool = 'place' | 'erase' | 'paint'

const atlasPath = (draft: ContentObject) => `${draft.texture.split(':')[0]}:${draft.kind === 'block' ? 'block' : 'item'}/${draft.id.split(':')[1]}_atlas`

function remapGrid(grid: Uint8Array, previous: string[], next: string[]): Uint8Array {
  const mapping = new Map<number, number>()
  previous.forEach((symbol, index) => {
    const position = next.indexOf(symbol)
    mapping.set(index + 1, position >= 0 ? position + 1 : 0)
  })
  const output = new Uint8Array(grid.length)
  for (let index = 0; index < grid.length; index += 1) output[index] = mapping.get(grid[index]) ?? 0
  return output
}

function parseRestoredModel(raw: string): { document?: ContentDocument; draft?: ContentObject } | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { document?: ContentDocument; draft?: ContentObject } | null
    if (!parsed || typeof parsed !== 'object') return null
    if (parsed.draft && (!parsed.draft.voxel || !contentObjectSchema.safeParse(parsed.draft).success)) return null
    return parsed
  } catch {
    return null
  }
}

export function ModelEditor({
  projectPath,
  modId,
  revision,
  readOnly = false,
  onDirtyChange
}: {
  projectPath: string
  modId: string
  revision?: string
  readOnly?: boolean
  onDirtyChange?: (dirty: boolean) => void
}) {
  const storageKey = `modcrafting-draft:${currentSession()}:voxel:${projectPath}`
  const [restored] = useState(() => parseRestoredModel(safeSessionGet(storageKey)))
  const [documents, setDocuments] = useState<ContentDocument[]>([])
  const [document, setDocument] = useState<ContentDocument | undefined>(restored?.document)
  const [draft, setDraft] = useState<ContentObject | undefined>(restored?.draft)
  const [dirty, setDirty] = useState(Boolean(restored?.draft))
  const [preview, setPreview] = useState<Reply>()
  const [tool, setTool] = useState<Tool>('place')
  const [symbolName, setSymbolName] = useState('a')
  const [symmetry, setSymmetry] = useState('')
  const [layerLock, setLayerLock] = useState(false)
  const [activeLayer, setActiveLayer] = useState(0)
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('')
  const [revealCount, setRevealCount] = useState<number | null>(null)
  const revealRaf = useRef(0), revealTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const undoRef = useRef<Uint8Array[]>([]), redoRef = useRef<Uint8Array[]>([])
  const [, setHistoryVersion] = useState(0)

  const effectiveReadOnly = readOnly || (Boolean(document) && !document?.editable)
  const controlsDisabled = busy || effectiveReadOnly

  useEffect(() => { onDirtyChange?.(dirty && !readOnly) }, [dirty, readOnly, onDirtyChange])
  useEffect(() => () => { onDirtyChange?.(false) }, [onDirtyChange])
  useEffect(() => () => {
    cancelAnimationFrame(revealRaf.current)
    if (revealTimer.current) clearTimeout(revealTimer.current)
  }, [])

  const request = (value: Request) => action<Reply>({ operation: 'content', request: { ...value, projectPath } as ContentRequest })
  const run = async (work: () => Promise<void>) => { setBusy(true); setError(''); try { await work() } catch (cause) { setError(formatUiError(cause)) } finally { setBusy(false) } }
  const symbols = useMemo(() => draft?.voxel ? paletteSymbolsOf(draft.voxel) : [], [draft])
  const flattenPending = Boolean(draft?.voxel?.ops?.length)
  const gridState = useMemo(() => draft?.voxel ? gridFromDsl(draft.voxel) : undefined, [draft])
  const grid = gridState?.grid
  const stats = useMemo(() => {
    if (!grid || !draft?.voxel) return undefined
    const { rects, exposedFaces } = meshVoxel(grid, sizeOf(draft.voxel), draft.voxel.optimize.merge)
    return { cuboids: rects.length, exposedFaces, solid: grid.reduce((sum, value) => sum + (value ? 1 : 0), 0) }
  }, [grid, draft])
  const validation = draft ? contentObjectSchema.safeParse(voxelForSave()) : undefined
  const revealOrder = useMemo(() => grid && draft?.voxel ? voxelRevealOrder(grid, sizeOf(draft.voxel)) : [], [grid, draft?.voxel])
  const revealGrid = useMemo(() => {
    if (revealCount === null || !grid || !draft?.voxel) return grid
    const masked = new Uint8Array(grid.length)
    const limit = Math.min(revealOrder.length, Math.max(0, revealCount))
    for (let index = 0; index < limit; index += 1) {
      const cell = revealOrder[index]
      masked[cell] = grid[cell]
    }
    return masked
  }, [grid, revealCount, revealOrder, draft?.voxel])
  function playReveal() {
    if (!grid || revealOrder.length === 0) return
    cancelAnimationFrame(revealRaf.current)
    if (revealTimer.current) { clearTimeout(revealTimer.current); revealTimer.current = undefined }
    const total = revealOrder.length
    const duration = 1500 + Math.min(300, Math.log2(Math.max(2, total)) * 30)
    const started = performance.now()
    setRevealCount(1)
    setMessage('')
    const step = (now: number) => {
      const ratio = Math.min(1, (now - started) / duration)
      const eased = 1 - Math.pow(1 - ratio, 3)
      setRevealCount(Math.max(1, Math.floor(eased * total)))
      if (ratio < 1) {
        revealRaf.current = requestAnimationFrame(step)
      } else {
        revealTimer.current = setTimeout(() => setRevealCount(null), 650)
      }
    }
    revealRaf.current = requestAnimationFrame(step)
  }

  function voxelForSave(): ContentObject {
    if (!draft?.voxel || !grid) return draft!
    const flattened = flattenVoxel(draft.voxel, grid, gridState!.symbols)
    return { ...draft, voxel: flattened }
  }
  function persist(next: { document?: ContentDocument; draft?: ContentObject; dirty: boolean }) {
    if (next.dirty && next.draft) safeSessionSet(storageKey, JSON.stringify({ document: next.document, draft: next.draft }))
    else safeSessionRemove(storageKey)
  }
  function change(next: ContentObject) {
    if (effectiveReadOnly) return
    setDraft(next); setDirty(true); setPreview(undefined); setMessage(''); persist({ document, draft: next, dirty: true })
  }

  const refresh = async () => setDocuments(((await request({ action: 'list' })).documents || []).filter(doc => doc.value?.voxel))
  useEffect(() => {
    let active = true
    void run(async () => {
      const rows = ((await request({ action: 'list' })).documents || []).filter(doc => doc.value?.voxel)
      if (!active) return
      setDocuments(rows)
      if (restored?.draft) {
        const latest = rows.find(row => row.id === restored.draft!.id)
        if (!latest || latest.revision !== restored.document?.revision) {
          setDocument(undefined); setDraft(undefined); setDirty(false); safeSessionRemove(storageKey)
          setError('草稿没有恢复：工程文件已在其他位置改变。请重新读取后再编辑。')
        }
      }
    })
    return () => { active = false }
  }, [projectPath])
  useEffect(() => { if (grid && layerLock && draft?.voxel && activeLayer >= sizeOf(draft.voxel)[1]) setActiveLayer(sizeOf(draft.voxel)[1] - 1) }, [layerLock, activeLayer, grid, draft])

  function stopReveal() {
    cancelAnimationFrame(revealRaf.current)
    if (revealTimer.current) { clearTimeout(revealTimer.current); revealTimer.current = undefined }
    setRevealCount(null)
  }
  function fresh(kind: 'block' | 'item') {
    if (readOnly) return
    if (dirty && !window.confirm('放弃尚未保存的模型草稿？')) return
    stopReveal()
    const value = newContentObject(kind, modId)
    value.voxel = defaultVoxel()
    value.texture = `${modId}:${kind}/${value.id.split(':')[1]}_atlas`
    setDocument(undefined); setDraft(value); setDirty(false); setPreview(undefined); setError(''); setMessage('')
    undoRef.current = []; redoRef.current = []; setHistoryVersion(version => version + 1)
    setSymbolName('a'); setActiveLayer(0); setLayerLock(false)
    persist({ draft: value, dirty: false })
  }
  async function load(selected: ContentDocument) {
    if (dirty && !window.confirm('放弃当前草稿，重新读取工程模型？')) return
    stopReveal()
    const value = selected.value ? (await request({ action: 'read', id: selected.id })).document! : selected
    setDocument(value); setDraft(value.value); setDirty(false); setPreview(undefined); setMessage('')
    undoRef.current = []; redoRef.current = []; setHistoryVersion(version => version + 1)
    setSymbolName(value.value?.voxel ? paletteSymbolsOf(value.value.voxel)[0] ?? 'a' : 'a')
    persist({ document: value, draft: value.value, dirty: false })
  }
  async function reloadFromDisk() {
    const rows = ((await request({ action: 'list' })).documents || []).filter(doc => doc.value?.voxel)
    setDocuments(rows)
    if (!document) return
    const latest = rows.find(row => row.id === document.id)
    if (!latest) {
      setDocument(undefined); setDraft(undefined); setDirty(false); setPreview(undefined)
      persist({ draft: undefined, dirty: false }); setMessage('这个模型已在工程中删除。'); return
    }
    if (latest.revision === document.revision) return
    const value = latest.value ? (await request({ action: 'read', id: latest.id })).document! : latest
    setDocument(value); setDraft(value.value); setDirty(false); setPreview(undefined)
    undoRef.current = []; redoRef.current = []; setHistoryVersion(version => version + 1)
    setSymbolName(value.value?.voxel ? paletteSymbolsOf(value.value.voxel)[0] ?? 'a' : 'a')
    persist({ document: value, draft: value.value, dirty: false })
    setMessage('检测到工程在其他位置更新，已重新读取。')
  }
  useRevisionReload(revision, !dirty && !busy, reloadFromDisk)
  function applyEdits(edits: VoxelEdit[]) {
    if (effectiveReadOnly || !grid || !draft?.voxel || flattenPending) return
    const [sx, , sz] = sizeOf(draft.voxel)
    const next = new Uint8Array(grid)
    for (const edit of edits) next[(edit.y * sz + edit.z) * sx + edit.x] = edit.value
    undoRef.current = [...undoRef.current.slice(-49), new Uint8Array(grid)]
    redoRef.current = []
    setHistoryVersion(version => version + 1)
    commitGrid(draft, next)
  }
  function commitGrid(base: ContentObject, cells: Uint8Array) {
    const voxel = base.voxel ? { ...base.voxel, layers: layersFromGrid(cells, sizeOf(base.voxel), paletteSymbolsOf(base.voxel)), ops: [] } : base.voxel
    const next = { ...base, voxel }
    setDraft(next); setDirty(true); setPreview(undefined); setMessage(''); persist({ document, draft: next, dirty: true })
  }
  function undo() {
    if (effectiveReadOnly) return
    const previous = undoRef.current.pop()
    if (!previous || !grid || !draft) return
    redoRef.current = [...redoRef.current, new Uint8Array(grid)]
    setHistoryVersion(version => version + 1)
    commitGrid(draft, previous)
  }
  function redo() {
    if (effectiveReadOnly) return
    const next = redoRef.current.pop()
    if (!next || !grid || !draft) return
    undoRef.current = [...undoRef.current, new Uint8Array(grid)]
    setHistoryVersion(version => version + 1)
    commitGrid(draft, next)
  }
  function flatten() {
    if (effectiveReadOnly || !draft?.voxel || !grid) return
    commitGrid(draft, grid)
    setMessage('已把 box 原语压平为可编辑图层。')
  }
  function updatePalette(symbol: string, patch: Record<string, unknown>) {
    if (effectiveReadOnly || !draft?.voxel) return
    const raw = draft.voxel.palette[symbol]
    const base = typeof raw === 'string' ? { color: raw, pattern: 'flat' as const } : raw
    change({ ...draft, voxel: { ...draft.voxel, palette: { ...draft.voxel.palette, [symbol]: { ...base, ...patch } } } })
  }
  function addSymbol() {
    if (effectiveReadOnly || !draft?.voxel) return
    const existing = paletteSymbolsOf(draft.voxel)
    const nextLetter = 'abcdefghijklmnopqrstuvwxyz'.split('').find(letter => !existing.includes(letter))
    if (!nextLetter) { setError('调色板最多 26 个符号。'); return }
    change({ ...draft, voxel: { ...draft.voxel, palette: { ...draft.voxel.palette, [nextLetter]: '#88aa66' } } })
  }
  function removeSymbol(symbol: string) {
    if (effectiveReadOnly || !draft?.voxel || !grid) return
    const previous = paletteSymbolsOf(draft.voxel)
    const used = grid.some(value => previous[value - 1] === symbol)
    if (used) { setError(`符号 ${symbol} 仍在模型中使用，先擦除或改色后再删除。`); return }
    const palette = { ...draft.voxel.palette }; delete palette[symbol]
    const nextSymbols = paletteSymbolsOf({ ...draft.voxel, palette })
    const next = { ...draft, voxel: { ...draft.voxel, palette } }
    undoRef.current = [...undoRef.current.slice(-49), new Uint8Array(grid)]
    setHistoryVersion(version => version + 1)
    setDraft(next)
    commitGrid(next, remapGrid(grid, previous, nextSymbols))
  }
  function resize(nextSize: [number, number, number]) {
    if (effectiveReadOnly || !draft?.voxel || document) return
    if (stats && stats.solid > 0 && !window.confirm('调整尺寸会清空当前体素，继续？')) return
    const voxel = { ...draft.voxel, size: nextSize, layers: Array.from({ length: nextSize[1] }, () => '-'), ops: [] }
    change({ ...draft, voxel })
  }

  const voxel = draft?.voxel
  const size = voxel ? sizeOf(voxel) : undefined
  const symbolIndex = voxel ? Math.max(1, symbols.indexOf(symbolName) + 1) : 1
  const swatch = (symbol: string) => { const raw = voxel?.palette[symbol]; return typeof raw === 'string' ? raw : raw?.color ?? '#888' }

  return <section className="panel model-workspace" aria-label="3D 体素模型工作区">
    <div className="row"><div className="grow"><p className="eyebrow">MODEL / VOXEL · FABRIC</p><h2>3D 模型工坊</h2><p className="muted">Agent 用体素 DSL 生成模型，你在这里旋转、增删体素、调色并保存；保存走统一 revision 冲突检查。</p></div><span className={`badge badge-${dirty ? 'INCONCLUSIVE' : 'PASS'}`}>{readOnly ? '只读' : dirty ? '未应用草稿' : document ? '已读回工程' : '新模型'}</span></div>
    <div className="model-layout">
      <aside className="model-list">
        <div className="row"><strong>模型 · {documents.length}</strong><button type="button" disabled={busy} onClick={() => void run(refresh)}>刷新</button></div>
        {documents.map(doc => <button type="button" key={doc.id} className={document?.id === doc.id ? 'selected' : ''} disabled={busy} onClick={() => void run(() => load(doc))}><strong>{doc.value?.displayName || doc.id}</strong><small>{doc.id}</small><small>{doc.value?.voxel ? `${doc.value.voxel.size[0]}×${doc.value.voxel.size[1]}×${doc.value.voxel.size[2]}` : ''} · {doc.editable ? '可编辑' : '只读'}</small></button>)}
        {!documents.length && <p className="muted">还没有体素模型；用下面按钮新建，或让 AI 协助生成体素模型。</p>}
        <div className="row model-new"><button type="button" disabled={busy || readOnly} onClick={() => fresh('block')}>新建方块模型</button><button type="button" disabled={busy || readOnly} onClick={() => fresh('item')}>新建物品模型</button></div>
      </aside>
      {!draft || !voxel || !size || !grid ? <div className="model-body"><p className="muted">从左侧选择一个模型，或新建方块/物品模型开始。</p></div> : <>
        <div className="model-body">
          {document && !document.editable ? <div className="message"><h3>{document.id}</h3><p>{document.reason}</p><p>没有加载默认参数或覆盖源码。请让 Agent 检查以下文件：</p><pre>{document.files.join('\n')}</pre></div> : <>
            <div className="content-heading"><div className="content-appearance">{preview?.image ? <img src={preview.image} alt="图集预览" /> : <span aria-hidden>⬢</span>}</div><div className="grow"><h3>{draft.displayName || '新模型'}</h3><code>{draft.id}</code><p className="muted">{readOnly ? '只读预览：拖动旋转 · 滚轮缩放 · 右键平移。' : flattenPending ? '此模型包含 box 原语；先压平为图层才能编辑。' : '拖动旋转 · 滚轮缩放 · 右键平移 · 单击编辑。'}</p></div></div>
            <div className="voxel-stage">{(flattenPending || readOnly) ? <p className="muted voxel-readonly-note">{readOnly ? '只读模式：当前会话不支持修改体素。' : '只读预览：该模型由 Agent 以原语方式提交。'}</p> : undefined}{revealCount !== null && <p className="muted voxel-readonly-note">搭建动画 · {Math.min(revealCount, revealOrder.length)} / {revealOrder.length} 体素</p>}<VoxelCanvas size={size} grid={revealGrid ?? grid} dsl={voxel} symbols={symbols} tool={tool} symbol={symbolIndex} symmetry={symmetry} layerLock={layerLock} activeLayer={activeLayer} readOnly={effectiveReadOnly || flattenPending || revealCount !== null} onEdit={applyEdits} /></div>
            <div className="voxel-toolbar" role="toolbar" aria-label="编辑工具">
              {([['place', '增设'], ['paint', '涂色'], ['erase', '擦除']] as const).map(([value, label]) => <button type="button" key={value} disabled={controlsDisabled} aria-pressed={tool === value} onClick={() => setTool(value)}>{label}</button>)}
              <span className="toolbar-separator" />
              {([['', '自由'], ['x', '镜像X'], ['z', '镜像Z'], ['xz', '镜像XZ']] as const).map(([value, label]) => <button type="button" key={value || 'free'} disabled={controlsDisabled} aria-pressed={symmetry === value} onClick={() => setSymmetry(value)}>{label}</button>)}
              <span className="toolbar-separator" />
              <button type="button" disabled={controlsDisabled || !undoRef.current.length} onClick={undo}>撤销</button><button type="button" disabled={controlsDisabled || !redoRef.current.length} onClick={redo}>重做</button>
              <button type="button" disabled={controlsDisabled || !grid || !revealOrder.length} onClick={playReveal} title="按体素层逐块显形，动态展示模型如何搭起来">搭建动画</button>
              <span className="toolbar-separator" />
              <label className="inline-check"><input type="checkbox" disabled={controlsDisabled} checked={layerLock} onChange={event => setLayerLock(event.target.checked)} />锁定层</label>
              <label className="inline-check">层 Y<input type="number" min={0} max={size[1] - 1} value={activeLayer} disabled={controlsDisabled || !layerLock} onChange={event => setActiveLayer(Math.max(0, Math.min(size[1] - 1, Number(event.target.value))))} /></label>
              {flattenPending && <button type="button" className="primary" disabled={controlsDisabled} onClick={flatten}>转为可编辑层</button>}
            </div>
            <div className="model-panels">
              <div className="model-panel">
                <h3>调色板 · {symbols.length}/26</h3>
                <div className="palette-grid">{symbols.map(symbol => <div key={symbol} className={`palette-row${symbolName === symbol ? ' selected' : ''}`}>
                  <button type="button" className="palette-swatch" style={{ background: swatch(symbol) }} aria-pressed={symbolName === symbol} aria-label={`选择符号 ${symbol}`} title={`选择 ${symbol}`} onClick={() => setSymbolName(symbol)} />
                  <code>{symbol}</code>
                  <input type="color" disabled={controlsDisabled} value={swatch(symbol)} aria-label={`${symbol} 颜色`} onChange={event => updatePalette(symbol, { color: event.target.value })} />
                  <select disabled={controlsDisabled} aria-label={`${symbol} 纹理图案`} value={typeof voxel.palette[symbol] === 'string' ? 'flat' : (voxel.palette[symbol] as { pattern?: string }).pattern ?? 'flat'} onChange={event => updatePalette(symbol, { pattern: event.target.value })}><option value="flat">纯色</option><option value="noise">噪点</option><option value="checker">棋盘</option></select>
                  <button type="button" className="palette-remove" aria-label={`删除符号 ${symbol}`} title={`删除 ${symbol}`} disabled={controlsDisabled} onClick={() => removeSymbol(symbol)}>×</button>
                </div>)}</div>
                <button type="button" disabled={controlsDisabled || symbols.length >= 26} onClick={addSymbol}>添加符号</button>
              </div>
              <div className="model-panel">
                <h3>基本设置</h3>
                <label>显示名称<input disabled={controlsDisabled} value={draft.displayName} onChange={event => change({ ...draft, displayName: event.target.value })} /></label>
                <label>内容 ID<input disabled={controlsDisabled || !!document} value={draft.id} onChange={event => change({ ...draft, id: event.target.value, texture: `${draft.texture.split(':')[0]}:${draft.kind === 'block' ? 'block' : 'item'}/${event.target.value.split(':')[1]}_atlas` })} /></label>
                <div className="row">
                  <label>X<input type="number" min={1} max={32} disabled={controlsDisabled || !!document} value={size[0]} onChange={event => resize([Math.max(1, Math.min(32, Number(event.target.value) || 1)), size[1], size[2]])} /></label>
                  <label>Y<input type="number" min={1} max={32} disabled={controlsDisabled || !!document} value={size[1]} onChange={event => resize([size[0], Math.max(1, Math.min(32, Number(event.target.value) || 1)), size[2]])} /></label>
                  <label>Z<input type="number" min={1} max={32} disabled={controlsDisabled || !!document} value={size[2]} onChange={event => resize([size[0], size[1], Math.max(1, Math.min(32, Number(event.target.value) || 1))])} /></label>
                </div>
                <label>纹理模式<select disabled={controlsDisabled} value={voxel.texture.mode} onChange={event => change({ ...draft, voxel: { ...voxel, texture: { ...voxel.texture, mode: event.target.value as 'shaded' | 'material' } } })}><option value="shaded">受光（顶/侧/底）</option><option value="material">单材质</option></select></label>
                <p className="muted">纹理图集由插件生成：{atlasPath(draft)}</p>
              </div>
              <div className="model-panel">
                <h3>二次优化</h3>
                <label className="inline-check"><input type="checkbox" disabled={controlsDisabled} checked={voxel.optimize.merge} onChange={event => change({ ...draft, voxel: { ...voxel, optimize: { ...voxel.optimize, merge: event.target.checked } } })} />贪心合并 cuboid（贴图会被拉伸）</label>
                <label>调色板量化到 N 色<input type="number" min={0} max={8} disabled={controlsDisabled} value={voxel.optimize.quantize} onChange={event => change({ ...draft, voxel: { ...voxel, optimize: { ...voxel.optimize, quantize: Math.max(0, Math.min(8, Number(event.target.value) || 0)) } } })} /></label>
                <label>降采样<select disabled={controlsDisabled} value={voxel.optimize.downscale} onChange={event => change({ ...draft, voxel: { ...voxel, optimize: { ...voxel.optimize, downscale: Number(event.target.value) as 1 | 2 } } })}><option value={1}>不降采样</option><option value={2}>2×2×2</option></select></label>
                <label className="inline-check"><input type="checkbox" disabled={controlsDisabled} checked={voxel.optimize.removeFloating} onChange={event => change({ ...draft, voxel: { ...voxel, optimize: { ...voxel.optimize, removeFloating: event.target.checked } } })} />移除悬浮体素</label>
                <label>cuboid 上限<input type="number" min={1} max={4000} disabled={controlsDisabled} value={voxel.optimize.maxCuboids} onChange={event => change({ ...draft, voxel: { ...voxel, optimize: { ...voxel.optimize, maxCuboids: Math.max(1, Math.min(4000, Number(event.target.value) || 1500)) } } })} /></label>
                {stats && <p className="muted">体素 {stats.solid} · 外露面 {stats.exposedFaces} · 预计 cuboid {stats.cuboids}</p>}
              </div>
            </div>
            {validation && !validation.success && <p className="error" role="alert">{validation.error.issues.map(issue => issue.message).join('；')}</p>}
            <div className="row content-save">
              <button type="button" disabled={controlsDisabled || !validation?.success} onClick={() => void run(async () => { setPreview(await request({ action: 'preview', value: voxelForSave(), expectedRevision: document?.revision ?? null })); setMessage('已生成待应用变更，确认文件后应用。') })}>预览变更</button>
              <button type="button" className="primary" disabled={controlsDisabled || !preview || !validation?.success} onClick={() => void run(async () => {
                const saved = (await request({ action: 'save', value: voxelForSave(), expectedRevision: document?.revision ?? null, previewRevision: preview!.previewRevision! })).document!
                setDocument(saved); setDraft(saved.value); setDirty(false); setPreview(undefined); undoRef.current = []; redoRef.current = []; setHistoryVersion(version => version + 1); await refresh(); persist({ document: saved, draft: saved.value, dirty: false }); setMessage('模型已写入并读回。重新构建并启动游戏后即可看到外观。')
              })}>应用到工程</button>
              {document && <button type="button" disabled={busy} onClick={() => void run(() => load(document))}>重新加载</button>}
            </div>
            {preview && <div className="content-diff"><h3>将应用到 {draft.id}</h3>{preview.files?.filter(file => file.before !== file.after).map(file => <details key={file.path}><summary>{file.before === null ? '新建' : '更新'} · {file.path}</summary>{file.binary ? <div className="binary-diff"><img src={`data:image/png;base64,${file.after}`} alt={`${file.path} 预览`} /><p className="muted">二进制 PNG · {file.size} 字节</p></div> : <div className="columns"><div><h4>当前文件</h4><pre>{file.before ?? '尚不存在，不覆盖其他文件'}</pre></div><div><h4>待应用内容</h4><pre>{file.after}</pre></div></div>}</details>)}</div>}
          </>}
        </div>
      </>}
      {error && <p role="alert" className="message error">{error}</p>}{message && <p role="status" className="connected">{message}</p>}
    </div>
  </section>
}
