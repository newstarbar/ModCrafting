import { gzipSync, gunzipSync } from 'node:zlib'
import { formatBlockState, parseBlockState, type BlockState, type BlockTable, type EvaluatedBuild } from './build-spec.ts'

/**
 * Vanilla structure NBT (`StructureTemplate`) read/write.
 *
 * This is the missing link between an Agent-authored BuildSpec and the in-game
 * studio: `minecraft_build_studio`'s `open` takes an absolute `structurePath`, and
 * until now nothing in Core could produce one. The format is what the game's own
 * `StructureTemplate.saveFromWorld` writes:
 *
 *   { DataVersion: Int, size: List<Int>[3], palette: List<Compound>, blocks: List<Compound>, entities: List<Compound> }
 *
 *   palette entry: { Name: String, Properties?: Compound<String> }
 *   blocks entry:  { pos: List<Int>[3], state: Int (palette index), nbt?: Compound }
 *
 * Layout is written in palette-index order (blocks sorted by state, then position),
 * so the same build always produces byte-identical output — the same guarantee
 * `voxel-png.ts` gives for textures.
 */

/** DataVersion for Minecraft 1.21.4, from the client's own `version.json`. */
export const STRUCTURE_DATA_VERSION = 4189

const TAG_END = 0, TAG_BYTE = 1, TAG_SHORT = 2, TAG_INT = 3, TAG_LONG = 4, TAG_FLOAT = 5, TAG_DOUBLE = 6
const TAG_BYTE_ARRAY = 7, TAG_STRING = 8, TAG_LIST = 9, TAG_COMPOUND = 10, TAG_INT_ARRAY = 11, TAG_LONG_ARRAY = 12

type NbtValue =
  | { t: 'byte' | 'short' | 'int' | 'long' | 'float' | 'double'; v: number }
  | { t: 'string'; v: string }
  | { t: 'list'; of: number; v: NbtValue[] }
  | { t: 'compound'; v: Record<string, NbtValue> }
  | { t: 'intArray'; v: number[] }

class Writer {
  private readonly chunks: Buffer[] = []
  private buffer = Buffer.alloc(1 << 16)
  private offset = 0

  private reserve(size: number) {
    if (this.offset + size <= this.buffer.length) return
    this.chunks.push(this.buffer.subarray(0, this.offset))
    let capacity = this.buffer.length * 2
    while (capacity < size) capacity *= 2
    this.buffer = Buffer.alloc(capacity)
    this.offset = 0
  }
  byte(value: number) { this.reserve(1); this.buffer.writeInt8(value, this.offset); this.offset += 1 }
  short(value: number) { this.reserve(2); this.buffer.writeInt16BE(value, this.offset); this.offset += 2 }
  int(value: number) { this.reserve(4); this.buffer.writeInt32BE(value, this.offset); this.offset += 4 }
  long(value: number) { this.reserve(8); this.buffer.writeBigInt64BE(BigInt(value), this.offset); this.offset += 8 }
  float(value: number) { this.reserve(4); this.buffer.writeFloatBE(value, this.offset); this.offset += 4 }
  double(value: number) { this.reserve(8); this.buffer.writeDoubleBE(value, this.offset); this.offset += 8 }
  /** Java's modified UTF-8 is plain UTF-8 for the ASCII block ids we write. */
  string(value: string) {
    const bytes = Buffer.from(value, 'utf8')
    this.short(bytes.length); this.reserve(bytes.length); bytes.copy(this.buffer, this.offset); this.offset += bytes.length
  }
  finish(): Buffer { return Buffer.concat([...this.chunks, this.buffer.subarray(0, this.offset)]) }
}

function writePayload(writer: Writer, value: NbtValue) {
  switch (value.t) {
    case 'byte': writer.byte(value.v); return
    case 'short': writer.short(value.v); return
    case 'int': writer.int(value.v); return
    case 'long': writer.long(value.v); return
    case 'float': writer.float(value.v); return
    case 'double': writer.double(value.v); return
    case 'string': writer.string(value.v); return
    case 'intArray': writer.int(value.v.length); for (const item of value.v) writer.int(item); return
    case 'list': {
      writer.byte(value.of)
      writer.int(value.v.length)
      for (const item of value.v) writePayload(writer, item)
      return
    }
    case 'compound': {
      for (const [key, child] of Object.entries(value.v)) {
        writer.byte(tagOf(child))
        writer.string(key)
        writePayload(writer, child)
      }
      writer.byte(TAG_END)
      return
    }
  }
}

function tagOf(value: NbtValue): number {
  switch (value.t) {
    case 'byte': return TAG_BYTE
    case 'short': return TAG_SHORT
    case 'int': return TAG_INT
    case 'long': return TAG_LONG
    case 'float': return TAG_FLOAT
    case 'double': return TAG_DOUBLE
    case 'string': return TAG_STRING
    case 'list': return TAG_LIST
    case 'compound': return TAG_COMPOUND
    case 'intArray': return TAG_INT_ARRAY
  }
}

const int = (value: number): NbtValue => ({ t: 'int', v: value })
const intList = (values: number[]): NbtValue => ({ t: 'list', of: TAG_INT, v: values.map(int) })

export type StructureWriteResult = {
  bytes: Buffer
  /** gzip-compressed structure NBT, ready for the studio inbox. */
  compressed: Buffer
  sha256: string
  paletteSize: number
  blockCount: number
}

/** Sorted so equal states are adjacent and the palette order is stable. */
function canonicalStates(build: EvaluatedBuild): { states: BlockState[]; indexOf: Map<string, number> } {
  const seen = new Map<string, BlockState>()
  for (let position = 0; position < build.cells.length; position += 1) {
    const value = build.cells[position]
    if (!value) continue
    const state = build.overrides.get(position) ?? build.states[value - 1]
    const key = formatBlockState(state)
    if (!seen.has(key)) seen.set(key, state)
  }
  const keys = [...seen.keys()].sort()
  return { states: keys.map(key => seen.get(key)!), indexOf: new Map(keys.map((key, position) => [key, position])) }
}

export function buildToStructureNbt(build: EvaluatedBuild, options: { dataVersion?: number; keepAir?: boolean } = {}): StructureWriteResult {
  const [sx, sy, sz] = build.size
  const { states, indexOf } = canonicalStates(build)
  const entries: Array<{ pos: number[]; state: number; order: number }> = []
  let blockCount = 0
  for (let y = 0; y < sy; y += 1) for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) {
    const position = (y * sz + z) * sx + x
    const value = build.cells[position]
    if (!value) continue
    const state = build.overrides.get(position) ?? build.states[value - 1]
    entries.push({ pos: [x, y, z], state: indexOf.get(formatBlockState(state))!, order: position })
    blockCount += 1
  }
  // Sorted by palette index then position: the palette reads as a material list and
  // the byte output is reproducible.
  entries.sort((left, right) => left.state - right.state || left.order - right.order)

  const palette: NbtValue[] = states.map(state => ({
    t: 'compound',
    v: {
      Name: { t: 'string', v: state.id },
      ...(Object.keys(state.properties).length ? { Properties: { t: 'compound', v: Object.fromEntries(Object.entries(state.properties).sort(([left], [right]) => left.localeCompare(right)).map(([key, value]) => [key, { t: 'string', v: value }])) } } : {})
    }
  }))
  const blocks: NbtValue[] = entries.map(entry => ({ t: 'compound', v: { pos: intList(entry.pos), state: int(entry.state) } }))
  const root: NbtValue = {
    t: 'compound',
    v: {
      DataVersion: int(options.dataVersion ?? STRUCTURE_DATA_VERSION),
      size: intList([sx, sy, sz]),
      palette: { t: 'list', of: TAG_COMPOUND, v: palette },
      blocks: { t: 'list', of: TAG_COMPOUND, v: blocks },
      entities: { t: 'list', of: TAG_COMPOUND, v: [] }
    }
  }
  const writer = new Writer()
  writer.byte(TAG_COMPOUND)
  writer.string('')
  writePayload(writer, root)
  const bytes = writer.finish()
  const compressed = gzipSync(bytes, { level: 9 })
  return { bytes, compressed, sha256: '', paletteSize: states.length, blockCount }
}

// ---------------------------------------------------------------------------
// Reader (used by the preview path, so a structure that came back from the game
// can be rendered with the same code)
// ---------------------------------------------------------------------------

class Reader {
  offset = 0
  private readonly data: Buffer
  constructor(data: Buffer) { this.data = data }
  byte() { const value = this.data.readInt8(this.offset); this.offset += 1; return value }
  short() { const value = this.data.readInt16BE(this.offset); this.offset += 2; return value }
  int() { const value = this.data.readInt32BE(this.offset); this.offset += 4; return value }
  long() { const value = Number(this.data.readBigInt64BE(this.offset)); this.offset += 8; return value }
  float() { const value = this.data.readFloatBE(this.offset); this.offset += 4; return value }
  double() { const value = this.data.readDoubleBE(this.offset); this.offset += 8; return value }
  string() {
    const length = this.data.readUInt16BE(this.offset)
    this.offset += 2
    if (this.offset + length > this.data.length) throw Object.assign(new Error('结构 NBT 字符串越界'), { code: 'STRUCTURE_NBT_INVALID' })
    const value = this.data.subarray(this.offset, this.offset + length).toString('utf8')
    this.offset += length
    return value
  }
  remaining() { return this.data.length - this.offset }
}

const MAX_NBT_BYTES = 64 * 1024 * 1024

function readPayload(reader: Reader, type: number, depth = 0): unknown {
  if (depth > 64) throw Object.assign(new Error('结构 NBT 嵌套层数超限'), { code: 'STRUCTURE_NBT_INVALID' })
  switch (type) {
    case TAG_BYTE: return reader.byte()
    case TAG_SHORT: return reader.short()
    case TAG_INT: return reader.int()
    case TAG_LONG: return reader.long()
    case TAG_FLOAT: return reader.float()
    case TAG_DOUBLE: return reader.double()
    case TAG_STRING: return reader.string()
    case TAG_BYTE_ARRAY: { const length = reader.int(); if (length < 0 || length > reader.remaining()) throw Object.assign(new Error('NBT 字节数组长度非法'), { code: 'STRUCTURE_NBT_INVALID' }); const values: number[] = []; for (let index = 0; index < length; index += 1) values.push(reader.byte()); return values }
    case TAG_INT_ARRAY: { const length = reader.int(); if (length < 0 || length * 4 > reader.remaining()) throw Object.assign(new Error('NBT 整型数组长度非法'), { code: 'STRUCTURE_NBT_INVALID' }); const values: number[] = []; for (let index = 0; index < length; index += 1) values.push(reader.int()); return values }
    case TAG_LONG_ARRAY: { const length = reader.int(); if (length < 0 || length * 8 > reader.remaining()) throw Object.assign(new Error('NBT 长整型数组长度非法'), { code: 'STRUCTURE_NBT_INVALID' }); const values: number[] = []; for (let index = 0; index < length; index += 1) values.push(reader.long()); return values }
    case TAG_LIST: {
      const element = reader.byte()
      const length = reader.int()
      if (length < 0 || length > 1_000_000) throw Object.assign(new Error('NBT 列表长度非法'), { code: 'STRUCTURE_NBT_INVALID' })
      const values: unknown[] = []
      for (let index = 0; index < length; index += 1) values.push(readPayload(reader, element, depth + 1))
      return values
    }
    case TAG_COMPOUND: {
      const value: Record<string, unknown> = {}
      while (true) {
        const tag = reader.byte()
        if (tag === TAG_END) return value
        const key = reader.string()
        value[key] = readPayload(reader, tag, depth + 1)
      }
    }
    default: throw Object.assign(new Error(`未知 NBT 标签类型 ${type}`), { code: 'STRUCTURE_NBT_INVALID' })
  }
}

export type ReadStructure = {
  size: [number, number, number]
  dataVersion: number
  palette: BlockState[]
  /** One entry per non-air cell, in file order. */
  blocks: Array<{ pos: [number, number, number]; state: number }>
}

export function readStructureNbt(input: Buffer): ReadStructure {
  // Vanilla writes structure NBT gzipped; accept both so a hand-made file still works.
  let data: Buffer
  try {
    data = input.subarray(0, 2).toString('hex') === '1f8b' ? gunzipSync(input, { maxOutputLength: MAX_NBT_BYTES }) : input
  } catch (cause) {
    throw Object.assign(new Error(`结构 NBT 解压失败或超过 64MB 限制：${String(cause)}`), { code: 'STRUCTURE_NBT_INVALID' })
  }
  if (data.length > MAX_NBT_BYTES) throw Object.assign(new Error('结构 NBT 体积超过 64MB 限制'), { code: 'STRUCTURE_NBT_INVALID' })
  const reader = new Reader(data)
  const rootType = reader.byte()
  if (rootType !== TAG_COMPOUND) throw Object.assign(new Error('结构 NBT 顶层必须是复合标签'), { code: 'STRUCTURE_NBT_INVALID' })
  reader.string()
  const root = readPayload(reader, TAG_COMPOUND) as Record<string, unknown>
  const size = root.size as number[] | undefined
  if (!Array.isArray(size) || size.length !== 3) throw Object.assign(new Error('结构 NBT 缺少 size'), { code: 'STRUCTURE_NBT_INVALID' })
  const rawPalette = (root.palette as Array<Record<string, unknown>> | undefined) ?? []
  const palette = rawPalette.map(entry => {
    const name = String(entry.Name ?? '')
    const properties = (entry.Properties as Record<string, string> | undefined) ?? {}
    return parseBlockState(`${name}[${Object.entries(properties).map(([key, value]) => `${key}=${value}`).join(',')}]`) ?? { id: name, properties: {} }
  })
  const rawBlocks = (root.blocks as Array<Record<string, unknown>> | undefined) ?? []
  const blocks = rawBlocks.map(entry => {
    const pos = (entry.pos as number[] | undefined) ?? [0, 0, 0]
    return { pos: [pos[0], pos[1], pos[2]] as [number, number, number], state: Number(entry.state ?? 0) }
  })
  return { size: [size[0], size[1], size[2]], dataVersion: Number(root.DataVersion ?? 0), palette, blocks }
}

/** Turn a read structure back into the evaluated-build shape the preview renders. */
export function structureToBuild(structure: ReadStructure): EvaluatedBuild {
  const [sx, sy, sz] = structure.size
  const cells = new Int32Array(sx * sy * sz)
  const symbols = structure.palette.map((_, position) => String.fromCharCode(97 + (position % 26)) + (position >= 26 ? String(Math.floor(position / 26)) : ''))
  for (const block of structure.blocks) {
    const [x, y, z] = block.pos
    if (x < 0 || y < 0 || z < 0 || x >= sx || y >= sy || z >= sz) continue
    // Palette index 0 is usually air in a saved structure; skip it so the preview
    // does not paint a block at every cell.
    if (structure.palette[block.state]?.id === 'minecraft:air') continue
    cells[(y * sz + z) * sx + x] = block.state + 1
  }
  let blockCount = 0
  for (let position = 0; position < cells.length; position += 1) if (cells[position]) blockCount += 1
  // A file has no op history, so the replay falls back to a geometric order
  // (bottom-up, layer by layer). The compiler's own order lives in reveal.json.
  return { size: [sx, sy, sz], cells, symbols, states: structure.palette, overrides: new Map(), blockCount, order: geometricOrder([sx, sy, sz], cells), steps: [] }
}

/** Bottom-up, back-to-front, west-to-east: 1-based ranks over the occupied cells. */
export function geometricOrder(size: [number, number, number], cells: Int32Array): Int32Array {
  const [sx, sy, sz] = size
  const order = new Int32Array(cells.length)
  let sequence = 0
  for (let y = 0; y < sy; y += 1) for (let z = 0; z < sz; z += 1) for (let x = 0; x < sx; x += 1) {
    const position = (y * sz + z) * sx + x
    if (cells[position]) order[position] = ++sequence
  }
  return order
}

/**
 * The compiler's own reveal order, as absolute positions in sequence order.
 * This is what gets written next to a structure so the in-game reveal places the
 * plinth first and the roof last, instead of a bottom-up wave.
 */
export function revealOrder(build: EvaluatedBuild): Array<[number, number, number]> {
  const [sx, , sz] = build.size
  const positions: Array<{ position: number; sequence: number }> = []
  for (let position = 0; position < build.order.length; position += 1) {
    if (build.order[position] && build.cells[position]) positions.push({ position, sequence: build.order[position] })
  }
  positions.sort((left, right) => left.sequence - right.sequence)
  return positions.map(({ position }) => {
    const y = Math.floor(position / (sx * sz))
    const rest = position % (sx * sz)
    return [rest % sx, y, Math.floor(rest / sx)] as [number, number, number]
  })
}

/** Build a lookup table from the minecraft-data knowledge index for state validation. */
export function blockTableFromIndex(index: { blocksById?: Record<string, { states?: Array<{ name: string; type: string; values?: string[] }> }> }): BlockTable {
  const table = new Map<string, { id: string; states: Array<{ name: string; type: 'bool' | 'int' | 'enum'; values?: string[] }> }>()
  for (const [id, entry] of Object.entries(index.blocksById ?? {})) {
    table.set(id, {
      id,
      states: (entry.states ?? []).map(state => ({
        name: state.name,
        type: state.type === 'bool' || state.type === 'int' || state.type === 'enum' ? state.type : 'int',
        ...(state.values ? { values: state.values } : {})
      }))
    })
  }
  return table
}
