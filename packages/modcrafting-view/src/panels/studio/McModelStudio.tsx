import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import type { ResolvedMcModel } from '../../../../modcrafting-core/src/native-assets.ts'
import { action } from '../../client.ts'
import { ModelEditor } from '../../ModelEditor.tsx'
import { IconBox, IconCheck, IconCode, IconRefresh, IconSparkles } from '../../Icon.tsx'

interface ListedModels {
  models: Array<{ id: string; kind: 'block' | 'item'; name: string; relativePath: string; parent?: string }>
  blockstates: Array<{ id: string; name: string; relativePath: string; variants: string[] }>
}

const FACE_ORDER = ['east', 'west', 'up', 'down', 'south', 'north'] as const

function makeFallbackMaterial(color = 0x5c7cfa): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.05 })
}

function createFaceMaterial(dataUrl: string | undefined, uv?: [number, number, number, number]): THREE.MeshStandardMaterial {
  if (!dataUrl) return makeFallbackMaterial(0x64748b)
  const loader = new THREE.TextureLoader()
  const tex = loader.load(dataUrl)
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.NearestFilter
  tex.colorSpace = THREE.SRGBColorSpace
  if (uv) {
    const [u1, v1, u2, v2] = uv
    const rx = (u2 - u1) / 16
    const ry = (v2 - v1) / 16
    tex.repeat.set(rx || 1, ry || 1)
    tex.offset.set(u1 / 16, 1 - v2 / 16)
  }
  return new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.1, roughness: 0.85, metalness: 0.02, side: THREE.DoubleSide })
}

function McThreeViewport({
  model,
  preset,
  wireframe,
  rotYDeg,
  rotXDeg
}: {
  model?: ResolvedMcModel
  preset: 'orbit' | 'gui' | 'hand'
  wireframe: boolean
  rotYDeg: number
  rotXDeg: number
}) {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const orbit = useRef({ yaw: Math.PI / 4, pitch: 0.45, dist: 2.8, dragging: false, lastX: 0, lastY: 0 })

  useEffect(() => {
    if (preset === 'gui') { orbit.current.yaw = Math.PI / 4; orbit.current.pitch = 0.52; orbit.current.dist = 2.6 }
    else if (preset === 'hand') { orbit.current.yaw = 0.9; orbit.current.pitch = 0.25; orbit.current.dist = 2.2 }
  }, [preset])

  useEffect(() => {
    const container = hostRef.current
    if (!container) return
    const width = container.clientWidth || 520
    const height = container.clientHeight || 400
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x0f151e)

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100)
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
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
    rootGroup.rotation.y = THREE.MathUtils.degToRad(-rotYDeg)
    rootGroup.rotation.x = THREE.MathUtils.degToRad(-rotXDeg)

    const elements = model?.elements?.length ? model.elements : []
    for (const el of elements) {
      const sx = Math.max(0.01, (el.to[0] - el.from[0]) / 16)
      const sy = Math.max(0.01, (el.to[1] - el.from[1]) / 16)
      const sz = Math.max(0.01, (el.to[2] - el.from[2]) / 16)
      const geom = new THREE.BoxGeometry(sx, sy, sz)
      const mats = FACE_ORDER.map((faceName) => {
        const face = el.faces?.[faceName]
        if (!face) return new THREE.MeshBasicMaterial({ visible: false })
        const dataUrl = model?.textureImages?.[face.texture]
        const mat = createFaceMaterial(dataUrl, face.uv)
        mat.wireframe = wireframe
        return mat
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
    }
    scene.add(rootGroup)

    let rafId = 0
    const renderLoop = () => {
      const o = orbit.current
      camera.position.set(
        Math.cos(o.pitch) * Math.sin(o.yaw) * o.dist,
        Math.sin(o.pitch) * o.dist,
        Math.cos(o.pitch) * Math.cos(o.yaw) * o.dist
      )
      camera.lookAt(0, 0, 0)
      renderer.render(scene, camera)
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
    dom.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    dom.addEventListener('wheel', onWheel, { passive: false })

    return () => {
      cancelAnimationFrame(rafId)
      dom.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      dom.removeEventListener('wheel', onWheel)
      renderer.dispose()
    }
  }, [model, wireframe, rotYDeg, rotXDeg])

  return <div ref={hostRef} className="mc-three-viewport" />
}

export function McModelStudio({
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
  const [tab, setTab] = useState<'native' | 'voxel'>('native')
  const [listed, setListed] = useState<ListedModels>({ models: [], blockstates: [] })
  const [selectedId, setSelectedId] = useState('')
  const [resolved, setResolved] = useState<ResolvedMcModel>()
  const [jsonText, setJsonText] = useState('')
  const [preset, setPreset] = useState<'orbit' | 'gui' | 'hand'>('orbit')
  const [wireframe, setWireframe] = useState(false)
  const [rotY, setRotY] = useState(0)
  const [rotX, setRotX] = useState(0)
  const [variants, setVariants] = useState<Record<string, { model?: string; x?: number; y?: number }>>({})
  const [activeVariant, setActiveVariant] = useState('')
  const [showJson, setShowJson] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  async function refreshModels(pick?: string) {
    setError('')
    try {
      const res = await action<ListedModels>({ operation: 'native_models', projectPath })
      setListed(res)
      const next = pick || (res.models.some((m) => m.id === selectedId) ? selectedId : res.models[0]?.id || '')
      if (next) void loadModel(next)
    } catch (e) { setError(String(e)) }
  }

  async function loadModel(modelId: string) {
    setError(''); setStatus('')
    try {
      const res = await action<ResolvedMcModel>({ operation: 'native_model_read', projectPath, modelId })
      setSelectedId(modelId)
      setResolved(res)
      setJsonText(JSON.stringify(res.raw, null, 2))
      setRotX(0); setRotY(0); setActiveVariant(''); setVariants({})
    } catch (e) { setError(String(e)) }
  }

  async function loadBlockstate(name: string) {
    setError(''); setStatus('')
    try {
      const res = await action<{ data: { variants?: Record<string, unknown> } }>({ operation: 'native_blockstate_read', projectPath, name })
      const map: Record<string, { model?: string; x?: number; y?: number }> = {}
      for (const [k, raw] of Object.entries(res.data.variants ?? {})) {
        const entry = (Array.isArray(raw) ? raw[0] : raw) as { model?: string; x?: number; y?: number }
        if (entry?.model) map[k || 'default'] = entry
      }
      setVariants(map)
      const firstKey = Object.keys(map)[0]
      if (firstKey) {
        setActiveVariant(firstKey)
        const v = map[firstKey]
        if (v.model) {
          const m = await action<ResolvedMcModel>({ operation: 'native_model_read', projectPath, modelId: v.model })
          setSelectedId(m.id); setResolved(m); setJsonText(JSON.stringify(m.raw, null, 2))
          setRotX(v.x ?? 0); setRotY(v.y ?? 0)
        }
      }
    } catch (e) { setError(String(e)) }
  }

  async function selectVariant(key: string) {
    setActiveVariant(key)
    const v = variants[key]
    if (!v?.model) return
    try {
      const m = await action<ResolvedMcModel>({ operation: 'native_model_read', projectPath, modelId: v.model })
      setSelectedId(m.id); setResolved(m); setJsonText(JSON.stringify(m.raw, null, 2))
      setRotX(v.x ?? 0); setRotY(v.y ?? 0)
    } catch (e) { setError(String(e)) }
  }

  async function saveModelJson() {
    if (!resolved) return
    setError(''); setStatus('保存中…')
    try {
      const parsed = JSON.parse(jsonText) as Record<string, unknown>
      await action({ operation: 'native_model_save', projectPath, modelId: resolved.id, json: parsed, expectedRevision: resolved.revision })
      setStatus(`已保存 ${resolved.relativePath}`)
      void loadModel(resolved.id)
    } catch (e) { setError(String(e)); setStatus('') }
  }

  useEffect(() => { void refreshModels() }, [projectPath, projectRevision])

  return (
    <div className="studio-stack">
      <div className="studio-tabs">
        <button className={tab === 'native' ? 'active' : ''} onClick={() => setTab('native')}><IconBox size="sm" />原生 MC 3D 模型 & Blockstate 视口</button>
        <button className={tab === 'voxel' ? 'active' : ''} onClick={() => setTab('voxel')}><IconSparkles size="sm" />体素 DSL 3D 创作器</button>
      </div>

      {tab === 'voxel' ? (
        <ModelEditor projectPath={projectPath} modId={modId} revision={projectRevision} />
      ) : (
        <div className="studio-split">
          <aside className="studio-list-pane">
            <div className="row between">
              <strong>模型 ({listed.models.length})</strong>
              <button className="icon-btn" onClick={() => void refreshModels()} title="刷新"><IconRefresh size="sm" /></button>
            </div>
            <div className="asset-list">
              {listed.models.map((m) => (
                <button key={m.id} className={selectedId === m.id ? 'active' : ''} onClick={() => void loadModel(m.id)}>
                  <span>{m.kind}/{m.name}</span>
                  <small>{m.parent?.replace('minecraft:', '') || 'custom'}</small>
                </button>
              ))}
              {listed.models.length === 0 && <p className="muted">工程暂无原生模型 JSON（<code>assets/&lt;modid&gt;/models/</code>）。</p>}
            </div>
            {listed.blockstates.length > 0 && <>
              <strong style={{ marginTop: 12 }}>Blockstates ({listed.blockstates.length})</strong>
              <div className="asset-list">
                {listed.blockstates.map((b) => (
                  <button key={b.id} onClick={() => void loadBlockstate(b.name)}>
                    <span>{b.name}</span>
                    <small>{b.variants.length} 变体</small>
                  </button>
                ))}
              </div>
            </>}
          </aside>

          <section className="studio-canvas-pane">
            <div className="studio-toolbar">
              <div className="row wrap">
                <button className={preset === 'orbit' ? 'primary' : ''} onClick={() => setPreset('orbit')}>自由轨道</button>
                <button className={preset === 'gui' ? 'primary' : ''} onClick={() => setPreset('gui')}>物品栏 GUI</button>
                <button className={preset === 'hand' ? 'primary' : ''} onClick={() => setPreset('hand')}>手持视角</button>
                <button className={wireframe ? 'primary' : ''} onClick={() => setWireframe((v) => !v)}>线框</button>
                {Object.keys(variants).length > 0 && (
                  <select value={activeVariant} onChange={(e) => void selectVariant(e.target.value)}>
                    {Object.keys(variants).map((v) => <option key={v} value={v}>变体: {v}</option>)}
                  </select>
                )}
              </div>
              <button onClick={() => setShowJson((v) => !v)}><IconCode size="sm" />{showJson ? '隐藏 JSON' : '编辑 JSON'}</button>
            </div>

            {error && <div className="callout bad">{error}</div>}
            {status && <div className="callout ok">{status}</div>}

            <McThreeViewport model={resolved} preset={preset} wireframe={wireframe} rotYDeg={rotY} rotXDeg={rotX} />

            {resolved && (
              <div className="row between muted" style={{ fontSize: 12 }}>
                <span><code>{resolved.relativePath}</code> · {resolved.elements.length} 立方体 · {Object.keys(resolved.textureImages).length} 已解析贴图</span>
                <span>鼠标左键拖拽旋转 · 滚轮缩放</span>
              </div>
            )}

            {showJson && resolved && (
              <div className="studio-stack" style={{ marginTop: 10 }}>
                <textarea className="code-editor" rows={12} value={jsonText} onChange={(e) => setJsonText(e.target.value)} />
                <div className="row">
                  <button className="primary" disabled={disabled} onClick={() => void saveModelJson()}><IconCheck size="sm" />保存模型 JSON</button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
