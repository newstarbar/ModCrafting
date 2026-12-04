import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

export type ReplayScene = {
  size: [number, number, number]
  blocks: Array<{ x: number; y: number; z: number; state: number }>
  textures: Record<number, string>
  colors: Array<[number, number, number]>
}

/**
 * Instanced 3D view of a replay.
 *
 * One InstancedMesh per palette entry (each with its own texture) and the reveal
 * is a prefix of `blocks`: `placed` blocks are drawn at full scale and the rest
 * are hidden. That keeps a 100k-block structure at a handful of draw calls and
 * makes the reveal itself free — no geometry is rebuilt while it plays.
 *
 * Textures arrive as data URLs already extracted from the player's own client
 * jar by the backend; the browser never reads a jar or a game file itself.
 */
export function ReplayCanvas({ replay, placed }: { replay: ReplayScene; placed: number }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; groups: THREE.Group; meshes: Map<number, THREE.InstancedMesh>; textures: THREE.Texture[] } | undefined>(undefined)

  useEffect(() => {
    const container = containerRef.current!
    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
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
    const tick = () => { if (!active) return; controls.update(); renderer.render(scene, camera); requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
    const resize = () => { const width = container.clientWidth, height = container.clientHeight; if (!width || !height) return; renderer.setSize(width, height); camera.aspect = width / height; camera.updateProjectionMatrix() }
    const observer = new ResizeObserver(resize); observer.observe(container)
    return () => {
      active = false; observer.disconnect(); controls.dispose()
      const state = sceneRef.current
      if (state) {
        for (const mesh of state.meshes.values()) { state.scene.remove(mesh); mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose() }
        for (const texture of state.textures) texture.dispose()
      }
      renderer.dispose(); container.removeChild(renderer.domElement)
      sceneRef.current = undefined
    }
  }, [])

  // Rebuild only when the build changes, not while the reveal advances.
  const buckets = useMemo(() => {
    const map = new Map<number, Array<{ x: number; y: number; z: number }>>()
    for (const block of replay.blocks) {
      const list = map.get(block.state) ?? []
      list.push(block)
      map.set(block.state, list)
    }
    return map
  }, [replay])

  useEffect(() => {
    const state = sceneRef.current
    if (!state) return
    for (const mesh of state.meshes.values()) { state.groups.remove(mesh); mesh.geometry.dispose(); (mesh.material as THREE.Material).dispose() }
    for (const texture of state.textures) texture.dispose()
    state.meshes.clear(); state.textures = []
    const [sx, sy, sz] = replay.size
    const center = new THREE.Vector3(sx / 2, sy / 2, sz / 2)
    const geometry = new THREE.BoxGeometry(1, 1, 1)
    const loader = new THREE.TextureLoader()
    for (const [paletteIndex, positions] of buckets) {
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
      const mesh = new THREE.InstancedMesh(geometry, material, positions.length)
      mesh.frustumCulled = false
      const matrix = new THREE.Matrix4()
      positions.forEach((position, index) => {
        matrix.makeTranslation(position.x + 0.5 - center.x, position.y + 0.5 - center.y, position.z + 0.5 - center.z)
        mesh.setMatrixAt(index, matrix)
      })
      mesh.instanceMatrix.needsUpdate = true
      mesh.count = 0
      state.groups.add(mesh)
      state.meshes.set(paletteIndex, mesh)
      // Remember which global replay index each instance has, so `placed` can
      // be applied per mesh without rebuilding any buffer.
      ;(mesh.userData as { indices?: number[] }).indices = replay.blocks.reduce<number[]>((list, block, index) => { if (block.state === paletteIndex) list.push(index); return list }, [])
    }
    const span = Math.max(sx, sy, sz, 1)
    state.camera.position.set(span * 0.95, span * 0.8, span * 1.1)
    state.controls.target.set(0, 0, 0)
    state.controls.update()
  }, [replay, buckets])

  useEffect(() => {
    const state = sceneRef.current
    if (!state) return
    for (const [paletteIndex, mesh] of state.meshes) {
      const indices = (mesh.userData as { indices?: number[] }).indices ?? []
      // Prefix of the *replay order*: an instance is visible when its own replay
      // index is below the cursor. A block placed earlier stays visible even if a
      // later op of another palette entry comes first.
      let visible = 0
      for (let index = 0; index < indices.length; index += 1) if (indices[index] < placed) visible += 1
      mesh.count = visible
      mesh.visible = visible > 0
    }
  }, [placed])

  return <div ref={containerRef} className="replay-canvas" aria-label="建筑搭建 3D 回放" />
}
