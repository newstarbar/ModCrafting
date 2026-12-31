import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { exportPixelRatio } from '../../capture/exportScale.ts'

export type ReplayScene = {
  size: [number, number, number]
  blocks: Array<{ x: number; y: number; z: number; state: number }>
  textures: Record<number, string>
  colors: Array<[number, number, number]>
}

function countBelow(sorted: number[], limit: number): number {
  let lo = 0, hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid] < limit) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Instanced 3D view of a replay.
 *
 * One InstancedMesh per palette entry (each with its own texture) and the reveal
 * is a prefix of `blocks`: `placed` blocks are drawn at full scale and the rest
 * are hidden. That keeps a 100k-block structure at a handful of draw calls and
 * makes the reveal itself free — no geometry is rebuilt while it plays.
 */
export function ReplayCanvas({ replay, placed }: { replay: ReplayScene; placed: number }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [webglError, setWebglError] = useState('')
  const sceneRef = useRef<{
    renderer: THREE.WebGLRenderer
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    controls: OrbitControls
    groups: THREE.Group
    meshes: Map<number, THREE.InstancedMesh>
    textures: THREE.Texture[]
    sharedGeometry?: THREE.BoxGeometry
  } | undefined>(undefined)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    setWebglError('')
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    } catch {
      setWebglError('当前浏览器环境暂不支持 WebGL 3D 渲染；可使用下方步骤列表查看搭建顺序。')
      return
    }
    renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, exportPixelRatio()), 2))
    renderer.setSize(container.clientWidth || 640, container.clientHeight || 460)
    container.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x0d1318)
    const camera = new THREE.PerspectiveCamera(45, (container.clientWidth || 640) / (container.clientHeight || 460), 0.1, 2000)
    camera.position.set(1, 0.9, 1.2)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.maxPolarAngle = Math.PI / 2 - 0.02
    scene.add(new THREE.HemisphereLight(0xffffff, 0x2a3a46, 1.35))
    const sun = new THREE.DirectionalLight(0xffffff, 1.05); sun.position.set(1.6, 2.4, 1.1); scene.add(sun)
    const fill = new THREE.DirectionalLight(0xbcd4ff, 0.35); fill.position.set(-1.5, 1.2, -1.4); scene.add(fill)
    const groups = new THREE.Group(); scene.add(groups)
    sceneRef.current = { renderer, scene, camera, controls, groups, meshes: new Map(), textures: [] }

    let active = true
    let contextLost = false
    let rafId = 0
    const tick = () => {
      if (!active) return
      if (!contextLost) {
        controls.update()
        renderer.render(scene, camera)
      }
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)

    const dom = renderer.domElement
    const onLost = (e: Event) => { e.preventDefault(); contextLost = true; setWebglError('3D 回放视图 WebGL 上下文已暂停，等待恢复…') }
    const onRestored = () => { contextLost = false; setWebglError('') }
    dom.addEventListener('webglcontextlost', onLost)
    dom.addEventListener('webglcontextrestored', onRestored)

    const resize = () => { const width = container.clientWidth, height = container.clientHeight; if (!width || !height) return; renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, exportPixelRatio()), 2)); renderer.setSize(width, height); camera.aspect = width / height; camera.updateProjectionMatrix() }
    const observer = new ResizeObserver(resize); observer.observe(container)
    return () => {
      active = false
      cancelAnimationFrame(rafId)
      observer.disconnect()
      dom.removeEventListener('webglcontextlost', onLost)
      dom.removeEventListener('webglcontextrestored', onRestored)
      controls.dispose()
      const state = sceneRef.current
      if (state) {
        for (const mesh of state.meshes.values()) {
          state.groups.remove(mesh)
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const m of mats) m.dispose()
        }
        state.sharedGeometry?.dispose()
        for (const texture of state.textures) texture.dispose()
      }
      renderer.dispose()
      dom.remove()
      sceneRef.current = undefined
    }
  }, [])

  // O(N) single-pass bucketing storing both block positions and sorted global replay indices.
  const buckets = useMemo(() => {
    const map = new Map<number, { positions: Array<{ x: number; y: number; z: number }>; indices: number[] }>()
    for (let index = 0; index < replay.blocks.length; index += 1) {
      const block = replay.blocks[index]
      let bucket = map.get(block.state)
      if (!bucket) {
        bucket = { positions: [], indices: [] }
        map.set(block.state, bucket)
      }
      bucket.positions.push(block)
      bucket.indices.push(index)
    }
    return map
  }, [replay])

  useEffect(() => {
    const state = sceneRef.current
    if (!state) return
    for (const mesh of state.meshes.values()) {
      state.groups.remove(mesh)
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      for (const m of mats) m.dispose()
    }
    state.sharedGeometry?.dispose()
    for (const texture of state.textures) texture.dispose()
    state.meshes.clear(); state.textures = []

    const [sx, sy, sz] = replay.size
    const center = new THREE.Vector3(sx / 2, sy / 2, sz / 2)
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    state.sharedGeometry = geometry
    const loader = new THREE.TextureLoader()
    for (const [paletteIndex, bucket] of buckets) {
      const textureUrl = replay.textures[paletteIndex]
      const rgb = replay.colors[paletteIndex] ?? [140, 140, 140]
      let material: THREE.Material
      if (textureUrl) {
        const texture = loader.load(textureUrl)
        texture.magFilter = THREE.NearestFilter
        texture.minFilter = THREE.NearestFilter
        texture.generateMipmaps = false
        texture.colorSpace = THREE.SRGBColorSpace
        state.textures.push(texture)
        material = new THREE.MeshLambertMaterial({ map: texture })
      } else {
        material = new THREE.MeshLambertMaterial({ color: new THREE.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255) })
      }
      const mesh = new THREE.InstancedMesh(geometry, material, bucket.positions.length)
      mesh.frustumCulled = false
      const matrix = new THREE.Matrix4()
      bucket.positions.forEach((position, index) => {
        matrix.makeTranslation(position.x + 0.5 - center.x, position.y + 0.5 - center.y, position.z + 0.5 - center.z)
        mesh.setMatrixAt(index, matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
      mesh.count = 0
      state.groups.add(mesh)
      state.meshes.set(paletteIndex, mesh)
      ;(mesh.userData as { indices?: number[] }).indices = bucket.indices
    }
    const span = Math.max(sx, sy, sz, 1)
    state.camera.position.set(span * 0.95, span * 0.8, span * 1.1)
    state.controls.target.set(0, 0, 0)
    state.controls.update()
  }, [replay, buckets])

  useEffect(() => {
    const state = sceneRef.current
    if (!state) return
    for (const mesh of state.meshes.values()) {
      const indices = (mesh.userData as { indices?: number[] }).indices ?? []
      const visible = countBelow(indices, placed)
      mesh.count = visible
      mesh.visible = visible > 0
    }
  }, [placed, replay])

  return (
    <div className="replay-canvas-wrap">
      {webglError && <div className="callout warn" role="status">{webglError}</div>}
      <div ref={containerRef} className="replay-canvas" aria-label="建筑搭建 3D 回放" />
    </div>
  )
}
