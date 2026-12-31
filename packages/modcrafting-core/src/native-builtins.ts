/**
 * Vanilla builtin parent model geometry shared by native-assets and process-film
 * (pure data, zero PNG dependency).
 */
export interface BuiltinElement {
  from: number[]
  to: number[]
  faces: Record<string, { uv?: number[]; texture: string } & Record<string, unknown>>
  rotation?: Record<string, unknown>
}

type McModelElement = BuiltinElement

export const BUILTIN_CUBE_ELEMENTS: McModelElement[] = [{
  from: [0, 0, 0],
  to: [16, 16, 16],
  faces: {
    down: { uv: [0, 0, 16, 16], texture: '#down' },
    up: { uv: [0, 0, 16, 16], texture: '#up' },
    north: { uv: [0, 0, 16, 16], texture: '#north' },
    south: { uv: [0, 0, 16, 16], texture: '#south' },
    west: { uv: [0, 0, 16, 16], texture: '#west' },
    east: { uv: [0, 0, 16, 16], texture: '#east' }
  }
}]

export function builtinParent(parentId: string): { parent?: string; textures?: Record<string, string>; elements?: McModelElement[] } | undefined {
  const clean = parentId.replace(/^minecraft:/, '')
  if (clean === 'block/cube') return { elements: BUILTIN_CUBE_ELEMENTS }
  if (clean === 'block/cube_all') {
    return { parent: 'minecraft:block/cube', textures: { down: '#all', up: '#all', north: '#all', south: '#all', west: '#all', east: '#all' } }
  }
  if (clean === 'block/cube_column' || clean === 'block/cube_column_horizontal') {
    return { parent: 'minecraft:block/cube', textures: { down: '#end', up: '#end', north: '#side', south: '#side', west: '#side', east: '#side' } }
  }
  if (clean === 'block/cube_bottom_top') {
    return { parent: 'minecraft:block/cube', textures: { down: '#bottom', up: '#top', north: '#side', south: '#side', west: '#side', east: '#side' } }
  }
  if (clean === 'block/cube_top') {
    return { parent: 'minecraft:block/cube', textures: { down: '#side', up: '#top', north: '#side', south: '#side', west: '#side', east: '#side' } }
  }
  if (clean === 'block/orientable') {
    return { parent: 'minecraft:block/cube', textures: { down: '#top', up: '#top', north: '#front', south: '#side', west: '#side', east: '#side' } }
  }
  if (clean === 'block/slab') {
    return {
      textures: { down: '#bottom', up: '#top', north: '#side', south: '#side', west: '#side', east: '#side' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [0, 0, 0], to: [16, 8, 16] }]
    }
  }
  if (clean === 'block/slab_top') {
    return {
      textures: { down: '#bottom', up: '#top', north: '#side', south: '#side', west: '#side', east: '#side' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [0, 8, 0], to: [16, 16, 16] }]
    }
  }
  if (clean === 'block/carpet') {
    return {
      textures: { down: '#wool', up: '#wool', north: '#wool', south: '#wool', west: '#wool', east: '#wool' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [0, 0, 0], to: [16, 1, 16] }]
    }
  }
  if (clean === 'block/stairs') {
    return {
      textures: { down: '#bottom', up: '#top', north: '#side', south: '#side', west: '#side', east: '#side' },
      elements: [
        { ...BUILTIN_CUBE_ELEMENTS[0], from: [0, 0, 0], to: [16, 8, 16] },
        { ...BUILTIN_CUBE_ELEMENTS[0], from: [8, 8, 0], to: [16, 16, 16] }
      ]
    }
  }
  if (clean === 'block/fence_post') {
    return {
      textures: { down: '#texture', up: '#texture', north: '#texture', south: '#texture', west: '#texture', east: '#texture' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [6, 0, 6], to: [10, 16, 10] }]
    }
  }
  if (clean === 'block/wall_post') {
    return {
      textures: { down: '#wall', up: '#wall', north: '#wall', south: '#wall', west: '#wall', east: '#wall' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [4, 0, 4], to: [12, 16, 12] }]
    }
  }
  if (clean === 'block/button') {
    return {
      textures: { down: '#texture', up: '#texture', north: '#texture', south: '#texture', west: '#texture', east: '#texture' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [5, 0, 6], to: [11, 2, 10] }]
    }
  }
  if (clean === 'block/pressure_plate_up') {
    return {
      textures: { down: '#texture', up: '#texture', north: '#texture', south: '#texture', west: '#texture', east: '#texture' },
      elements: [{ ...BUILTIN_CUBE_ELEMENTS[0], from: [1, 0, 1], to: [15, 1, 15] }]
    }
  }
  if (clean === 'block/cross' || clean === 'block/tinted_cross') {
    return {
      elements: [
        { from: [0.8, 0, 8], to: [15.2, 16, 8], rotation: { origin: [8, 8, 8], axis: 'y', angle: 45, rescale: true }, faces: { north: { uv: [0, 0, 16, 16], texture: '#cross' }, south: { uv: [0, 0, 16, 16], texture: '#cross' } } },
        { from: [8, 0, 0.8], to: [8, 16, 15.2], rotation: { origin: [8, 8, 8], axis: 'y', angle: 45, rescale: true }, faces: { west: { uv: [0, 0, 16, 16], texture: '#cross' }, east: { uv: [0, 0, 16, 16], texture: '#cross' } } }
      ]
    }
  }
  if (clean === 'item/generated' || clean === 'item/handheld') {
    return {
      elements: [{
        from: [0, 0, 7.5],
        to: [16, 16, 8.5],
        faces: {
          north: { uv: [0, 0, 16, 16], texture: '#layer0' },
          south: { uv: [0, 0, 16, 16], texture: '#layer0' }
        }
      }]
    }
  }
  return undefined
}

