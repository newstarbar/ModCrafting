import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { rectToCuboid, meshVoxel, type CuboidFace } from '../../modcrafting-core/src/voxel-mesh.ts'
import { renderPreviewTile, resolvePalette, type TileVariant } from '../../modcrafting-core/src/voxel-atlas.ts'
import type { VoxelDsl } from '../../modcrafting-core/src/voxel-dsl.ts'
import { cellAt, expandSymmetry } from './voxel-editor.ts'
import { exportPixelRatio } from './capture/exportScale.ts'

export interface VoxelEdit { x: number; y: number; z: number; value: number }
interface VoxelCanvasProps {
  size: [number, number, number]
  grid: Uint8Array
  dsl: VoxelDsl
  symbols: string[]
  tool: 'place' | 'erase' | 'paint'
  symbol: number
  symmetry: string
  layerLock: boolean
  activeLayer: number
  readOnly?: boolean
  /** showcase zooms the camera closer for the process reel stage. */
  presentation?: 'editor' | 'showcase'
  onEdit: (edits: VoxelEdit[]) => void
}

const faceCorners: Record<CuboidFace, Array<[number, number, number, number, number]>> = {
  up: [[0, 1, 0, 0, 0], [0, 1, 1, 0, 1], [1, 1, 1, 1, 1], [1, 1, 0, 1, 0]],
  down: [[0, 0, 0, 0, 0], [1, 0, 0, 1, 0], [1, 0, 1, 1, 1], [0, 0, 1, 0, 1]],
  east: [[1, 0, 1, 0, 0], [1, 0, 0, 1, 0], [1, 1, 0, 1, 1], [1, 1, 1, 0, 1]],
  west: [[0, 0, 0, 0, 0], [0, 0, 1, 1, 0], [0, 1, 1, 1, 1], [0, 1, 0, 0, 1]],
  south: [[0, 0, 1, 0, 0], [1, 0, 1, 1, 0], [1, 1, 1, 1, 1], [0, 1, 1, 0, 1]],
  north: [[1, 0, 0, 0, 0], [0, 0, 0, 1, 0], [0, 1, 0, 1, 1], [1, 1, 0, 0, 1]]
}
const faceNormal: Record<CuboidFace, [number, number, number]> = {
  up: [0, 1, 0], down: [0, -1, 0], east: [1, 0, 0], west: [-1, 0, 0], south: [0, 0, 1], north: [0, 0, -1]
}

type VoxelGeometryGroup = {
  symbol: string
  variant: TileVariant
  positions: number[]
  normals: number[]
  uvs: number[]
  indices: number[]
}

function buildGeometryGroups(grid: Uint8Array, size: [number, number, number], dsl: VoxelDsl): VoxelGeometryGroup[] {
  const { rects } = meshVoxel(grid, size, dsl.optimize.merge)
  const unit = 16 / Math.max(...size)
  const symbols = Object.keys(dsl.palette).sort()
  const groups = new Map<string, VoxelGeometryGroup>()
  for (const rect of rects) {
    const cuboid = rectToCuboid(rect, unit)
    const symbol = symbols[cuboid.value - 1]
    if (!symbol) continue
    const variant: TileVariant = dsl.texture.mode === 'material' ? 'all' : cuboid.face === 'up' ? 'top' : cuboid.face === 'down' ? 'bottom' : 'side'
    const key = `${symbol}:${variant}`
    let group = groups.get(key)
    if (!group) {
      group = { symbol, variant, positions: [], normals: [], uvs: [], indices: [] }
      groups.set(key, group)
    }
    const [x0, y0, z0] = cuboid.from, [x1, y1, z1] = cuboid.to
    const dx = Math.max(1, Math.round((x1 - x0) / unit))
    const dy = Math.max(1, Math.round((y1 - y0) / unit))
    const dz = Math.max(1, Math.round((z1 - z0) / unit))
    // Repeat the 16×16 material tile once per block face so merged cuboids keep real pixel texture.
    const repeatU = cuboid.face === 'east' || cuboid.face === 'west' ? dz : cuboid.face === 'up' || cuboid.face === 'down' ? dx : dx
    const repeatV = cuboid.face === 'up' || cuboid.face === 'down' ? dz : dy
    const coordinate = (axis: 0 | 1 | 2, fraction: number) => [x0, y0, z0][axis] + fraction * ([x1, y1, z1][axis] - [x0, y0, z0][axis])
    const base = group.positions.length / 3
    const normal = faceNormal[cuboid.face]
    for (const [fx, fy, fz, fu, fv] of faceCorners[cuboid.face]) {
      group.positions.push(coordinate(0, fx), coordinate(1, fy), coordinate(2, fz))
      group.normals.push(...normal)
      group.uvs.push(fu * repeatU, (1 - fv) * repeatV)
    }
    group.indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  return [...groups.values()]
}

function geometryOf(group: VoxelGeometryGroup): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(group.positions, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(group.normals, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(group.uvs, 2))
  geometry.setIndex(group.indices)
  return geometry
}

export function VoxelCanvas(props: VoxelCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [webglError, setWebglError] = useState('')
  const sceneRef = useRef<{
    renderer: THREE.WebGLRenderer
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    controls: OrbitControls
    modelGroup: THREE.Group
    meshes: THREE.Mesh[]
    textures: THREE.DataTexture[]
    geometries: THREE.BufferGeometry[]
    materials: THREE.Material[]
    highlight: THREE.LineSegments
    floor: THREE.Mesh
    raycaster: THREE.Raycaster
  } | undefined>(undefined)
  const propsRef = useRef(props)
  propsRef.current = props

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    setWebglError('')
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    } catch {
      setWebglError('当前浏览器环境暂不支持 WebGL 3D 渲染；你仍可直接编辑体素 DSL。')
      return
    }
    renderer.setPixelRatio(Math.min(Math.max(window.devicePixelRatio || 1, exportPixelRatio()), 2))
    renderer.setSize(container.clientWidth || 640, container.clientHeight || 420)
    container.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x10151a)
    const camera = new THREE.PerspectiveCamera(50, (container.clientWidth || 640) / (container.clientHeight || 420), 0.1, 500)
    camera.position.set(26, 22, 26)
    const controls = new OrbitControls(camera, renderer.domElement)
    if (propsRef.current.presentation === 'showcase') camera.position.set(19, 15.5, 19)
    controls.enableDamping = true
    scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4a58, 1.15))
    const sun = new THREE.DirectionalLight(0xffffff, 1.1); sun.position.set(1.4, 2, 1.1); scene.add(sun)

    const outerBox = new THREE.BoxGeometry(16, 16, 16)
    const frameGeo = new THREE.EdgesGeometry(outerBox)
    outerBox.dispose()
    const frameMat = new THREE.LineBasicMaterial({ color: 0x5a7a94 })
    const frame = new THREE.LineSegments(frameGeo, frameMat)
    frame.position.set(0, 0, 0); scene.add(frame)

    const unitBox = new THREE.BoxGeometry(1, 1, 1)
    const hiGeo = new THREE.EdgesGeometry(unitBox)
    unitBox.dispose()
    const hiMat = new THREE.LineBasicMaterial({ color: 0xffe08a })
    const highlight = new THREE.LineSegments(hiGeo, hiMat)
    highlight.visible = false; scene.add(highlight)

    const floorGeo = new THREE.PlaneGeometry(16, 16)
    const floorMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide })
    const floor = new THREE.Mesh(floorGeo, floorMat)
    floor.rotation.x = -Math.PI / 2; floor.position.y = -8; scene.add(floor)

    const raycaster = new THREE.Raycaster()
    const modelGroup = new THREE.Group()
    scene.add(modelGroup)
    sceneRef.current = { renderer, scene, camera, controls, modelGroup, meshes: [], textures: [], geometries: [], materials: [], highlight, floor, raycaster }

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
    const onLost = (e: Event) => { e.preventDefault(); contextLost = true; setWebglError('体素 3D 画布 WebGL 上下文已暂停，等待恢复…') }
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
        for (const mesh of state.meshes) state.modelGroup.remove(mesh)
        for (const geometry of state.geometries) geometry.dispose()
        for (const material of state.materials) material.dispose()
        for (const texture of state.textures) texture.dispose()
      }
      frameGeo.dispose(); frameMat.dispose()
      hiGeo.dispose(); hiMat.dispose()
      floorGeo.dispose(); floorMat.dispose()
      renderer.dispose()
      dom.remove()
      sceneRef.current = undefined
    }
  }, [])

  useEffect(() => {
    const state = sceneRef.current
    if (!state) return
    const { grid, size, dsl } = props
    for (const mesh of state.meshes) state.modelGroup.remove(mesh)
    for (const geometry of state.geometries) geometry.dispose()
    for (const material of state.materials) material.dispose()
    for (const texture of state.textures) texture.dispose()
    state.meshes = []; state.geometries = []; state.materials = []; state.textures = []
    const palette = new Map(resolvePalette(dsl.palette).map((entry) => [entry.symbol, entry]))
    const resolution = dsl.texture.resolution
    for (const group of buildGeometryGroups(grid, size, dsl)) {
      const entry = palette.get(group.symbol)
      if (!entry) continue
      const pixels = renderPreviewTile(entry, group.variant, resolution)
      const texture = new THREE.DataTexture(pixels, resolution, resolution, THREE.RGBAFormat)
      texture.wrapS = THREE.RepeatWrapping
      texture.wrapT = THREE.RepeatWrapping
      texture.magFilter = THREE.NearestFilter
      texture.minFilter = THREE.NearestFilter
      texture.generateMipmaps = false
      texture.colorSpace = THREE.SRGBColorSpace
      texture.needsUpdate = true
      const geometry = geometryOf(group)
      const material = new THREE.MeshLambertMaterial({ map: texture })
      const mesh = new THREE.Mesh(geometry, material)
      mesh.position.set(-8, -8, -8)
      state.modelGroup.add(mesh)
      state.meshes.push(mesh); state.geometries.push(geometry); state.materials.push(material); state.textures.push(texture)
    }
  }, [props.grid, props.size, props.dsl])

  useEffect(() => {
    const state = sceneRef.current
    if (!state) return
    const element = state.renderer.domElement
    const pointer = new THREE.Vector2()
    let downAt: { x: number; y: number } | null = null

    const pick = (event: PointerEvent) => {
      const bounds = element.getBoundingClientRect()
      pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1)
      state.raycaster.setFromCamera(pointer, state.camera)
      const targets: THREE.Object3D[] = [...state.modelGroup.children, state.floor]
      const [hit] = state.raycaster.intersectObjects(targets, true)
      return hit
    }

    const targetOf = (hit: THREE.Intersection) => {
      const { size } = propsRef.current
      const unit = 16 / Math.max(...size)
      const normal = hit.face ? hit.face.normal : new THREE.Vector3(0, 1, 0)
      const model = hit.point.clone().sub(new THREE.Vector3(-8, -8, -8))
      const center = model.clone().addScaledVector(normal, -unit / 2)
      const cell = new THREE.Vector3(Math.floor(center.x / unit), Math.floor(center.y / unit), Math.floor(center.z / unit))
      const inBounds = (v: THREE.Vector3) => v.x >= 0 && v.y >= 0 && v.z >= 0 && v.x < size[0] && v.y < size[1] && v.z < size[2]
      const place = model.clone().addScaledVector(normal, unit / 2)
      const placeCell = new THREE.Vector3(Math.floor(place.x / unit), Math.floor(place.y / unit), Math.floor(place.z / unit))
      const hitFloor = hit.object === state.floor
      return { cell, placeCell, normal, inBounds, hitFloor }
    }

    const apply = (hit: THREE.Intersection) => {
      const cur = propsRef.current
      if (cur.readOnly) return
      const { cell, placeCell, inBounds, hitFloor } = targetOf(hit)
      const tool = cur.tool
      if (tool === 'place') {
        if (!inBounds(placeCell) || cur.grid[cellAt(cur.size, placeCell.x, placeCell.y, placeCell.z)] > 0) return
        const edits: VoxelEdit[] = []
        for (const [mx, mz] of expandSymmetry(cur.size, placeCell.x, placeCell.z, cur.symmetry)) {
          if (cur.layerLock && placeCell.y !== cur.activeLayer) return
          edits.push({ x: mx, y: placeCell.y, z: mz, value: cur.symbol })
        }
        cur.onEdit(edits); return
      }
      if (!inBounds(cell) || hitFloor) return
      const current = cur.grid[cellAt(cur.size, cell.x, cell.y, cell.z)]
      if (tool === 'erase' && current > 0) {
        const edits: VoxelEdit[] = []
        for (const [mx, mz] of expandSymmetry(cur.size, cell.x, cell.z, cur.symmetry)) {
          if (cur.layerLock && cell.y !== cur.activeLayer) return
          edits.push({ x: mx, y: cell.y, z: mz, value: 0 })
        }
        cur.onEdit(edits); return
      }
      if (tool === 'paint' && current > 0 && current !== cur.symbol) {
        const edits: VoxelEdit[] = []
        for (const [mx, mz] of expandSymmetry(cur.size, cell.x, cell.z, cur.symmetry)) {
          if (cur.layerLock && cell.y !== cur.activeLayer) return
          edits.push({ x: mx, y: cell.y, z: mz, value: cur.symbol })
        }
        cur.onEdit(edits)
      }
    }

    const onDown = (event: PointerEvent) => { if (event.button === 0) downAt = { x: event.clientX, y: event.clientY } }
    const onUp = (event: PointerEvent) => {
      if (event.button !== 0 || !downAt) return
      const moved = Math.hypot(event.clientX - downAt.x, event.clientY - downAt.y)
      downAt = null
      if (moved > 6) return
      const hit = pick(event)
      if (hit) apply(hit)
    }
    const onMove = (event: PointerEvent) => {
      const hit = pick(event)
      if (!hit || propsRef.current.readOnly) { state.highlight.visible = false; return }
      const { cell, placeCell, inBounds, hitFloor } = targetOf(hit)
      const current = propsRef.current
      const unit = 16 / Math.max(...current.size)
      const show = current.tool === 'place' ? inBounds(placeCell) && current.grid[cellAt(current.size, placeCell.x, placeCell.y, placeCell.z)] === 0 : !hitFloor && inBounds(cell)
      state.highlight.visible = show
      if (show) {
        const target = current.tool === 'place' ? placeCell : cell
        state.highlight.position.set(target.x * unit - 8 + unit / 2, target.y * unit - 8 + unit / 2, target.z * unit - 8 + unit / 2)
        state.highlight.scale.set(unit, unit, unit)
      }
    }
    const onLeave = () => { state.highlight.visible = false }
    element.addEventListener('pointerdown', onDown)
    element.addEventListener('pointerup', onUp)
    element.addEventListener('pointermove', onMove)
    element.addEventListener('pointerleave', onLeave)
    return () => {
      element.removeEventListener('pointerdown', onDown)
      element.removeEventListener('pointerup', onUp)
      element.removeEventListener('pointermove', onMove)
      element.removeEventListener('pointerleave', onLeave)
    }
  }, [])

  return (
    <div className="voxel-canvas-wrap">
      {webglError && <div className="callout warn" role="status">{webglError}</div>}
      <div ref={containerRef} className="voxel-canvas" aria-label="体素模型 3D 画布" />
    </div>
  )
}
