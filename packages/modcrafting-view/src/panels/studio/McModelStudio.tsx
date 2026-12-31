import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import type { ResolvedMcModel } from '../../../../modcrafting-core/src/native-assets.ts'
import { action } from '../../client.ts'
import { ModelEditor } from '../../ModelEditor.tsx'
import { IconBox, IconCheck, IconCode, IconPlus, IconRefresh, IconSparkles } from '../../Icon.tsx'
import { formatUiError, isAbortError } from '../../ui-utils.ts'
import { exportPixelRatio } from '../../capture/exportScale.ts'

interface ListedModels {
  models: Array<{ id: string; kind: 'block' | 'item'; name: string; relativePath: string; parent?: string }>
  blockstates: Array<{ id: string; name: string; relativePath: string; variants: string[] }>
}

const FACE_ORDER = ['east', 'west', 'up', 'down', 'south', 'north'] as const

function createFaceMaterial(
  dataUrl: string | undefined,
  uv: [number, number, number, number] | undefined,
  rotation: number | undefined,
  texCache: Map<string, THREE.Texture>,
  wireframe: boolean
): THREE.MeshStandardMaterial {
  if (!dataUrl) {
    return new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.78, metalness: 0.05, wireframe })
  }
  const cacheKey = `${dataUrl}|${uv?.join(',') ?? ''}|${rotation ?? 0}`
  let tex = texCache.get(cacheKey)
  if (!tex) {
    tex = new THREE.TextureLoader().load(dataUrl)
    tex.magFilter = THREE.NearestFilter
    tex.minFilter = THREE.NearestFilter
    tex.colorSpace = THREE.SRGBColorSpace
    if (uv) {
      const [u1, v1, u2, v2] = uv
      tex.repeat.set((u2 - u1) / 16 || 1, (v2 - v1) / 16 || 1)
      tex.offset.set(u1 / 16, 1 - v2 / 16)
    }
    if (rotation) {
      tex.center.set(0.5, 0.5)
      tex.rotation = THREE.MathUtils.degToRad(-rotation)
    }
    texCache.set(cacheKey, tex)
  }
  return new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    alphaTest: 0.1,
    roughness: 0.85,
    metalness: 0.02,
    side: THREE.DoubleSide,
    wireframe
  })
}

function disposeObjectTree(group: THREE.Object3D) {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose()
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) m.dispose()
    }
  })
  group.clear()
}

export function McThreeViewport({
  model,
  preset,
  presetTick,
  wireframe,
  rotYDeg,
  rotXDeg,
  revealProgress
}: {
  model?: ResolvedMcModel
  preset: 'orbit' | 'gui' | 'hand'
  presetTick: number
  wireframe: boolean
  rotYDeg: number
  rotXDeg: number
  revealProgress?: number
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const orbit = useRef({ yaw: Math.PI / 4, pitch: 0.45, dist: 2.8, dragging: false, lastX: 0, lastY: 0 })
  const rootGroupRef = useRef<THREE.Group | null>(null)
  const texCacheRef = useRef<Map<string, THREE.Texture>>(new Map())
  const revealRef = useRef<number | undefined>(undefined)
  revealRef.current = revealProgress
  const elementMeshesRef = useRef<Array<{ mesh: THREE.Mesh; index: number }>>([])
  const [webglError, setWebglError] = useState('')

  useEffect(() => {
    if (preset === 'orbit') { orbit.current.yaw = Math.PI / 4; orbit.current.pitch = 0.45; orbit.current.dist = 2.8 }
    else if (preset === 'gui') { orbit.current.yaw = Math.PI / 4; orbit.current.pitch = 0.52; orbit.current.dist = 2.6 }
    else if (preset === 'hand') { orbit.current.yaw = 0.9; orbit.current.pitch = 0.25; orbit.current.dist = 2.2 }
  }, [preset, presetTick])

  // Single WebGLRenderer lifecycle + ResizeObserver + WebGL context-loss resilience.
  useEffect(() => {
    const container = hostRef.current
    if (!container) return
    setWebglError('')
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    } catch {
      setWebglError('当前浏览器环境暂不支持 WebGL 3D 渲染；你仍可查看与编辑下方的原生模型 JSON。')
      return
    }
    const width = container.clientWidth || 560
    const height = container.clientHeight || 400
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x0f151e)

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100)
    renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, exportPixelRatio()), 2))
    renderer.setSize(width, height)
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    scene.add(new THREE.AmbientLight(0xffffff, 0.85))
    const key = new THREE.DirectionalLight(0xffffff, 0.9)
    key.position.set(4, 7, 5)
    scene.add(key)
    const fill = new THREE.DirectionalLight(0x93c5fd, 0.35)
    fill.position.set(-4, 2, -5)
    scene.add(fill)
    const grid = new THREE.GridHelper(3, 12, 0x334155, 0x1e293b)
    grid.position.y = -0.5
    scene.add(grid)

    const rootGroup = new THREE.Group()
    scene.add(rootGroup)
    rootGroupRef.current = rootGroup

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect || rect.width < 10 || rect.height < 10) return
      camera.aspect = rect.width / rect.height
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, exportPixelRatio()), 2))
      renderer.setSize(rect.width, rect.height)
    })
    ro.observe(container)

    let contextLost = false
    let rafId = 0
    const renderLoop = () => {
      if (!contextLost) {
        const o = orbit.current
        camera.position.set(
          Math.cos(o.pitch) * Math.sin(o.yaw) * o.dist,
          Math.sin(o.pitch) * o.dist,
          Math.cos(o.pitch) * Math.cos(o.yaw) * o.dist
        )
        camera.lookAt(0, 0, 0)
        // Build animation: elements pop in one by one (bottom to top).
        const progress = revealRef.current
        const meshes = elementMeshesRef.current
        if (progress === undefined) {
          for (const entry of meshes) { entry.mesh.visible = true; entry.mesh.scale.setScalar(1) }
        } else {
          const revealed = progress * meshes.length
          for (const entry of meshes) {
            const local = Math.max(0, Math.min(1, revealed - entry.index))
            entry.mesh.visible = local > 0.001
            const eased = 1 - Math.pow(1 - local, 3)
            entry.mesh.scale.setScalar(0.01 + 0.99 * eased)
          }
        }
        renderer.render(scene, camera)
      }
      rafId = requestAnimationFrame(renderLoop)
    }
    renderLoop()

    const dom = renderer.domElement
    const onDown = (e: PointerEvent) => { orbit.current.dragging = true; orbit.current.lastX = e.clientX; orbit.current.lastY = e.clientY }
    const onMove = (e: PointerEvent) => {
      if (!orbit.current.dragging) return
      orbit.current.yaw -= (e.clientX - orbit.current.lastX) * 0.01
      orbit.current.pitch = Math.max(-1.4, Math.min(1.4, orbit.current.pitch + (e.clientY - orbit.current.lastY) * 0.01))
      orbit.current.lastX = e.clientX; orbit.current.lastY = e.clientY
    }
    const onUp = () => { orbit.current.dragging = false }
    const onWheel = (e: WheelEvent) => { e.preventDefault(); orbit.current.dist = Math.max(1.2, Math.min(8, orbit.current.dist + e.deltaY * 0.002)) }
    const onContextLost = (e: Event) => { e.preventDefault(); contextLost = true; setWebglError('3D 视图 WebGL 上下文已暂停，等待浏览器恢复…') }
    const onContextRestored = () => { contextLost = false; setWebglError('') }
    dom.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('blur', onUp)
    dom.addEventListener('wheel', onWheel, { passive: false })
    dom.addEventListener('webglcontextlost', onContextLost)
    dom.addEventListener('webglcontextrestored', onContextRestored)

    return () => {
      cancelAnimationFrame(rafId)
      ro.disconnect()
      dom.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('blur', onUp)
      dom.removeEventListener('wheel', onWheel)
      dom.removeEventListener('webglcontextlost', onContextLost)
      dom.removeEventListener('webglcontextrestored', onContextRestored)
      disposeObjectTree(rootGroup)
      grid.geometry.dispose()
      const gridMats = Array.isArray(grid.material) ? grid.material : [grid.material]
      for (const m of gridMats) m.dispose()
      for (const tex of texCacheRef.current.values()) tex.dispose()
      texCacheRef.current.clear()
      renderer.dispose()
      dom.remove()
      rootGroupRef.current = null
    }
  }, [])

  // Rebuild meshes only when model or wireframe changes (NOT on rotation changes).
  useEffect(() => {
    const rootGroup = rootGroupRef.current
    if (!rootGroup) return
    disposeObjectTree(rootGroup)
    for (const tex of texCacheRef.current.values()) tex.dispose()
    texCacheRef.current.clear()
    elementMeshesRef.current = []

    const elements = model?.elements?.length
      ? [...model.elements].sort((left, right) => left.from[1] - right.from[1] || left.from[0] - right.from[0] || left.from[2] - right.from[2])
      : []
    elements.forEach((el, elementIndex) => {
      const sx = Math.max(0.01, (el.to[0] - el.from[0]) / 16)
      const sy = Math.max(0.01, (el.to[1] - el.from[1]) / 16)
      const sz = Math.max(0.01, (el.to[2] - el.from[2]) / 16)
      const geom = new THREE.BoxGeometry(sx, sy, sz)
      const mats = FACE_ORDER.map((faceName) => {
        const face = el.faces?.[faceName]
        if (!face) return new THREE.MeshBasicMaterial({ visible: false })
        return createFaceMaterial(model?.textureImages?.[face.texture], face.uv, face.rotation, texCacheRef.current, wireframe)
      })
      const mesh = new THREE.Mesh(geom, mats)
      const cx = (el.from[0] + el.to[0]) / 32 - 0.5
      const cy = (el.from[1] + el.to[1]) / 32 - 0.5
      const cz = (el.from[2] + el.to[2]) / 32 - 0.5

      if (el.rotation && el.rotation.angle) {
        const pivot = new THREE.Group()
        const ox = el.rotation.origin[0] / 16 - 0.5
        const oy = el.rotation.origin[1] / 16 - 0.5
        const oz = el.rotation.origin[2] / 16 - 0.5
        pivot.position.set(ox, oy, oz)
        mesh.position.set(cx - ox, cy - oy, cz - oz)
        const rad = THREE.MathUtils.degToRad(el.rotation.angle)
        if (el.rotation.axis === 'x') pivot.rotation.x = rad
        if (el.rotation.axis === 'y') pivot.rotation.y = rad
        if (el.rotation.axis === 'z') pivot.rotation.z = rad
        pivot.add(mesh)
        rootGroup.add(pivot)
      } else {
        mesh.position.set(cx, cy, cz)
        rootGroup.add(mesh)
      }
      elementMeshesRef.current.push({ mesh, index: elementIndex })
    })
  }, [model, wireframe])

  // Apply blockstate variant rotations without tearing down meshes or textures.
  useEffect(() => {
    const rootGroup = rootGroupRef.current
    if (!rootGroup) return
    rootGroup.rotation.y = THREE.MathUtils.degToRad(-rotYDeg)
    rootGroup.rotation.x = THREE.MathUtils.degToRad(-rotXDeg)
  }, [rotYDeg, rotXDeg, model])

  return (
    <div className="mc-three-viewport-wrap">
      {webglError && <div className="callout warn" role="status">{webglError}</div>}
      <div ref={hostRef} className="mc-three-viewport" aria-label="Minecraft 3D 模型预览视口" />
    </div>
  )
}

export function McModelStudio({
  projectPath,
  modId,
  disabled,
  projectRevision,
  initialAssetId,
  onDirtyChange
}: {
  projectPath: string
  modId: string
  disabled: boolean
  projectRevision?: string
  initialAssetId?: string
  onDirtyChange?: (dirty: boolean) => void
}) {
  const [tab, setTab] = useState<'native' | 'voxel'>('native')
  const [listed, setListed] = useState<ListedModels>({ models: [], blockstates: [] })
  const [selectedId, setSelectedId] = useState(initialAssetId || '')
  const [selectedBlockstate, setSelectedBlockstate] = useState('')
  const [resolved, setResolved] = useState<ResolvedMcModel>()
  const [jsonText, setJsonText] = useState('')
  const [dirty, setDirty] = useState(false)
  const [preset, setPreset] = useState<'orbit' | 'gui' | 'hand'>('orbit')
  const [presetTick, setPresetTick] = useState(0)
  const [wireframe, setWireframe] = useState(false)
  const [rotY, setRotY] = useState(0)
  const [rotX, setRotX] = useState(0)
  const [variants, setVariants] = useState<Record<string, { model?: string; x?: number; y?: number }>>({})
  const [activeVariant, setActiveVariant] = useState('')
  const [showJson, setShowJson] = useState(false)
  const [newKind, setNewKind] = useState<'block' | 'item'>('block')
  const [newName, setNewName] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [revealProgress, setRevealProgress] = useState<number | undefined>(undefined)
  const revealRaf = useRef(0), revealTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const listSeqRef = useRef(0)
  const loadSeqRef = useRef(0)

  useEffect(() => () => {
    cancelAnimationFrame(revealRaf.current)
    if (revealTimer.current) clearTimeout(revealTimer.current)
  }, [])

  function playReveal() {
    if (!resolved || resolved.elements.length === 0) return
    cancelAnimationFrame(revealRaf.current)
    if (revealTimer.current) { clearTimeout(revealTimer.current); revealTimer.current = undefined }
    const started = performance.now()
    const duration = 1500
    setRevealProgress(0)
    const step = (now: number) => {
      const ratio = Math.min(1, (now - started) / duration)
      setRevealProgress(ratio)
      if (ratio < 1) revealRaf.current = requestAnimationFrame(step)
      else revealTimer.current = setTimeout(() => setRevealProgress(undefined), 650)
    }
    revealRaf.current = requestAnimationFrame(step)
  }

  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => { onDirtyChange?.(false) }
  }, [dirty, onDirtyChange])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  async function refreshModels(pick?: string) {
    const seq = ++listSeqRef.current
    setError('')
    try {
      const res = await action<ListedModels>({ operation: 'native_models', projectPath })
      if (seq !== listSeqRef.current) return
      setListed(res)
      if (dirty) return
      const wanted = pick || initialAssetId || selectedId
      const next = res.models.some((m) => m.id === wanted) ? wanted : res.models[0]?.id || ''
      if (next) void loadModel(next, true, false)
    } catch (e) {
      if (seq === listSeqRef.current && !isAbortError(e)) setError(formatUiError(e))
    }
  }

  async function loadModel(modelId: string, skipConfirm = false, keepStatus = false) {
    if (!skipConfirm && dirty && !window.confirm('当前模型 JSON 有未保存修改，确定放弃并切换吗？')) return
    cancelAnimationFrame(revealRaf.current)
    if (revealTimer.current) { clearTimeout(revealTimer.current); revealTimer.current = undefined }
    setRevealProgress(undefined)
    const seq = ++loadSeqRef.current
    setError('')
    if (!keepStatus) setStatus('')
    try {
      const res = await action<ResolvedMcModel>({ operation: 'native_model_read', projectPath, modelId })
      if (seq !== loadSeqRef.current) return
      setSelectedId(modelId); setSelectedBlockstate('')
      setResolved(res)
      setJsonText(JSON.stringify(res.raw, null, 2))
      setDirty(false)
      setRotX(0); setRotY(0); setActiveVariant(''); setVariants({})
    } catch (e) {
      if (seq === loadSeqRef.current && !isAbortError(e)) setError(formatUiError(e))
    }
  }

  async function loadBlockstate(name: string) {
    if (dirty && !window.confirm('当前模型 JSON 有未保存修改，确定切换吗？')) return
    const seq = ++loadSeqRef.current
    setError(''); setStatus('')
    try {
      const res = await action<{ data: { variants?: Record<string, unknown> } }>({ operation: 'native_blockstate_read', projectPath, name })
      if (seq !== loadSeqRef.current) return
      const map: Record<string, { model?: string; x?: number; y?: number }> = {}
      for (const [k, raw] of Object.entries(res.data.variants ?? {})) {
        const entry = (Array.isArray(raw) ? raw[0] : raw) as { model?: string; x?: number; y?: number }
        if (entry?.model) map[k || 'default'] = entry
      }
      setSelectedBlockstate(name)
      setVariants(map)
      const firstKey = Object.keys(map)[0]
      if (firstKey) {
        setActiveVariant(firstKey)
        const v = map[firstKey]
        if (v.model) {
          const m = await action<ResolvedMcModel>({ operation: 'native_model_read', projectPath, modelId: v.model })
          if (seq !== loadSeqRef.current) return
          setSelectedId(m.id); setResolved(m); setJsonText(JSON.stringify(m.raw, null, 2)); setDirty(false)
          setRotX(v.x ?? 0); setRotY(v.y ?? 0)
        }
      }
    } catch (e) {
      if (seq === loadSeqRef.current && !isAbortError(e)) setError(formatUiError(e))
    }
  }

  async function selectVariant(key: string) {
    setActiveVariant(key)
    const v = variants[key]
    if (!v?.model) return
    const seq = ++loadSeqRef.current
    try {
      const m = await action<ResolvedMcModel>({ operation: 'native_model_read', projectPath, modelId: v.model })
      if (seq !== loadSeqRef.current) return
      setSelectedId(m.id); setResolved(m); setJsonText(JSON.stringify(m.raw, null, 2)); setDirty(false)
      setRotX(v.x ?? 0); setRotY(v.y ?? 0)
    } catch (e) {
      if (seq === loadSeqRef.current && !isAbortError(e)) setError(formatUiError(e))
    }
  }

  async function saveModelJson() {
    if (!resolved || disabled) return
    setError(''); setStatus('保存中…')
    try {
      const parsed = JSON.parse(jsonText) as Record<string, unknown>
      await action({ operation: 'native_model_save', projectPath, modelId: resolved.id, json: parsed, expectedRevision: resolved.revision })
      setDirty(false)
      setStatus(`已保存 ${resolved.relativePath}`)
      void loadModel(resolved.id, true, true)
    } catch (e) {
      if (!isAbortError(e)) setError(formatUiError(e))
      setStatus('')
    }
  }

  async function createStarterModel() {
    const clean = newName.trim().toLowerCase().replace(/[^a-z0-9_/-]/g, '')
    if (!clean || disabled) return
    const id = `${modId}:${newKind}/${clean}`
    const starter = newKind === 'block'
      ? { parent: 'minecraft:block/cube_all', textures: { all: `${modId}:block/${clean}` } }
      : { parent: 'minecraft:item/generated', textures: { layer0: `${modId}:item/${clean}` } }
    setError(''); setStatus('创建中…')
    try {
      await action({ operation: 'native_model_save', projectPath, modelId: id, json: starter, expectedRevision: null })
      setNewName('')
      setStatus(`已创建原生模型 ${id}`)
      setDirty(false)
      await refreshModels(id)
    } catch (e) {
      if (!isAbortError(e)) setError(formatUiError(e))
      setStatus('')
    }
  }

  useEffect(() => { void refreshModels(initialAssetId) }, [projectPath, projectRevision, initialAssetId])

  return (
    <div className="studio-stack">
      <div className="studio-tabs">
        <button type="button" className={tab === 'native' ? 'active' : ''} onClick={() => setTab('native')}><IconBox size="sm" />原生 MC 3D 模型 & Blockstate ({listed.models.length})</button>
        <button type="button" className={tab === 'voxel' ? 'active' : ''} onClick={() => setTab('voxel')}><IconSparkles size="sm" />体素 DSL 3D 创作器</button>
      </div>

      {tab === 'voxel' ? (
        <ModelEditor projectPath={projectPath} modId={modId} revision={projectRevision} readOnly={disabled} />
      ) : (
        <div className="studio-split">
          <aside className="studio-list-pane">
            <div className="row between">
              <strong>模型 ({listed.models.length})</strong>
              <button type="button" className="icon-btn" aria-label="刷新模型列表" onClick={() => void refreshModels()} title="刷新"><IconRefresh size="sm" /></button>
            </div>
            {!disabled && (
              <details className="create-drawer">
                <summary>+ 新建原生模型 JSON</summary>
                <div className="create-form-stack">
                  <div className="row" style={{ gap: 6 }}>
                    <select aria-label="模型类别" value={newKind} onChange={(e) => setNewKind(e.target.value as 'block' | 'item')} style={{ width: 88 }}>
                      <option value="block">block/</option><option value="item">item/</option>
                    </select>
                    <input className="grow" aria-label="新模型名称" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="模型名" style={{ margin: 0, minWidth: 0 }} />
                  </div>
                  <button type="button" className="primary" disabled={!newName.trim()} onClick={() => void createStarterModel()}><IconPlus size="xs" />创建模型</button>
                </div>
              </details>
            )}
            <div className="asset-list">
              {listed.models.map((m) => (
                <button key={m.id} type="button" className={selectedId === m.id && !selectedBlockstate ? 'active' : ''} onClick={() => void loadModel(m.id)}>
                  <span>{m.kind}/{m.name}</span>
                  <small>{m.parent?.replace('minecraft:', '') || 'custom'}</small>
                </button>
              ))}
              {listed.models.length === 0 && <p className="muted" style={{ fontSize: 12 }}>当前工程未定义 <code>assets/{modId}/models/</code>（纯客户端渲染/Mixin/音效模组无需方块模型属正常情况；需要时可在上方一键新建）。</p>}
            </div>
            {listed.blockstates.length > 0 && <>
              <strong style={{ marginTop: 8 }}>Blockstates ({listed.blockstates.length})</strong>
              <div className="asset-list">
                {listed.blockstates.map((b) => (
                  <button key={b.id} type="button" className={selectedBlockstate === b.name ? 'active' : ''} onClick={() => void loadBlockstate(b.name)}>
                    <span>{b.name}</span>
                    <small>{b.variants.length} 变体</small>
                  </button>
                ))}
              </div>
            </>}
          </aside>

          <section className="studio-canvas-pane">
            <div className="studio-toolbar">
              <div className="row wrap" style={{ gap: 6 }}>
                <button type="button" className={preset === 'orbit' ? 'primary' : ''} onClick={() => { setPreset('orbit'); setPresetTick((t) => t + 1) }}>自由轨道</button>
                <button type="button" className={preset === 'gui' ? 'primary' : ''} onClick={() => { setPreset('gui'); setPresetTick((t) => t + 1) }}>物品栏 GUI</button>
                <button type="button" className={preset === 'hand' ? 'primary' : ''} onClick={() => { setPreset('hand'); setPresetTick((t) => t + 1) }}>手持视角</button>
                <button type="button" className={wireframe ? 'primary' : ''} onClick={() => setWireframe((v) => !v)}>线框</button>
                <button type="button" disabled={!resolved || resolved.elements.length === 0} onClick={playReveal} title="按几何体从下到上逐个显形，动态展示模型如何搭起来">搭建动画</button>
                {revealProgress !== undefined && <span className="pill">搭建中 {Math.round(revealProgress * 100)}%</span>}
                {Object.keys(variants).length > 0 && (
                  <select aria-label="Blockstate 变体" value={activeVariant} onChange={(e) => void selectVariant(e.target.value)} style={{ width: 'auto', margin: 0 }}>
                    {Object.keys(variants).map((v) => <option key={v} value={v}>变体: {v}</option>)}
                  </select>
                )}
              </div>
              <button type="button" onClick={() => setShowJson((v) => !v)}><IconCode size="sm" />{showJson ? '隐藏 JSON' : '编辑 JSON'}{dirty ? ' •' : ''}</button>
            </div>

            {error && <div className="callout bad" role="alert">{error}</div>}
            {status && <div className="callout ok" role="status">{status}</div>}

            <McThreeViewport model={resolved} preset={preset} presetTick={presetTick} wireframe={wireframe} rotYDeg={rotY} rotXDeg={rotX} revealProgress={revealProgress} />

            {resolved ? (
              <div className="row between muted" style={{ fontSize: 12 }}>
                <span><code>{resolved.relativePath}</code> · {resolved.elements.length} 几何体 · {Object.keys(resolved.textureImages).length} 已解析贴图{resolved.elements.length === 0 && resolved.parent ? `（父模型 ${resolved.parent} 无内置几何体）` : ''}</span>
                <span>鼠标左键拖拽旋转 · 滚轮缩放</span>
              </div>
            ) : (
              <p className="muted" style={{ fontSize: 12, margin: 0 }}>选择左侧模型预览 3D 效果，或切换到「体素 DSL 3D 创作器」从零雕刻模型。</p>
            )}

            {showJson && resolved && (
              <div className="studio-stack" style={{ marginTop: 6 }}>
                <textarea
                  className="code-editor"
                  aria-label="模型 JSON 源码"
                  rows={12}
                  value={jsonText}
                  disabled={disabled}
                  onChange={(e) => { setJsonText(e.target.value); setDirty(true) }}
                  onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (dirty && !disabled) void saveModelJson() } }}
                />
                <div className="row">
                  <button type="button" className="primary" disabled={disabled || !dirty} onClick={() => void saveModelJson()}><IconCheck size="sm" />{dirty ? '保存模型 JSON (Ctrl/⌘+S)' : '已同步'}</button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
