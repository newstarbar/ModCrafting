/**
 * Minimal Java class-file reader for the source atlas.
 *
 * The atlas never shows code, so it does not need a decompiler: it needs the
 * names a class declares and the names each method touches. This reader walks
 * the constant pool, the field/method tables and the `Code` attribute, and
 * returns member names, descriptors and the ordered references a method makes
 * (method calls, field reads/writes, instantiations).
 *
 * Everything is name-level. No instruction semantics are interpreted beyond
 * "which reference does this opcode use", and a method whose bytecode cannot be
 * walked cleanly simply reports no references instead of guessing.
 */

export type ClassRefKind = 'invoke' | 'get' | 'put' | 'new'

export interface ClassRef {
  kind: ClassRefKind
  /** Internal name, e.g. `net/minecraft/block/AbstractBlock`. */
  owner: string
  name: string
  /** JVM descriptor; empty for `new`. */
  descriptor: string
}

export interface ClassMethod {
  name: string
  descriptor: string
  flags: number
  /** Bytecode length, used as the "how much code lives here" weight. */
  codeSize: number
  /** Distinct references in first-use order. */
  refs: ClassRef[]
  /** Total invoke instructions, including repeats and calls outside the game. */
  callCount: number
}

export interface ClassField {
  name: string
  descriptor: string
  flags: number
}

export interface ClassFileInfo {
  name: string
  superName?: string
  interfaces: string[]
  flags: number
  fields: ClassField[]
  methods: ClassMethod[]
  /** Internal names mentioned by field and method descriptors. */
  typeRefs: string[]
  /** Methods whose bytecode could not be walked to the last byte. */
  unparsedMethods: number
}

export const ACC_PUBLIC = 0x0001
export const ACC_PRIVATE = 0x0002
export const ACC_PROTECTED = 0x0004
export const ACC_STATIC = 0x0008
export const ACC_FINAL = 0x0010
export const ACC_INTERFACE = 0x0200
export const ACC_ABSTRACT = 0x0400
export const ACC_SYNTHETIC = 0x1000
export const ACC_ANNOTATION = 0x2000
export const ACC_ENUM = 0x4000

/** Largest number of distinct references kept per method. */
const MAX_REFS_PER_METHOD = 72

/** Fixed instruction lengths; 0 means the length depends on the instruction. */
const FIXED_LENGTH = new Uint8Array(256)
function setLength(from: number, to: number, length: number): void {
  for (let op = from; op <= to; op += 1) FIXED_LENGTH[op] = length
}
setLength(0x00, 0x0f, 1) // nop, constants
setLength(0x10, 0x10, 2) // bipush
setLength(0x11, 0x11, 3) // sipush
setLength(0x12, 0x12, 2) // ldc
setLength(0x13, 0x14, 3) // ldc_w, ldc2_w
setLength(0x15, 0x19, 2) // iload..aload
setLength(0x1a, 0x35, 1) // iload_n..saload
setLength(0x36, 0x3a, 2) // istore..astore
setLength(0x3b, 0x83, 1) // istore_n..sastore, stack ops, arithmetic
setLength(0x84, 0x84, 3) // iinc
setLength(0x85, 0x98, 1) // conversions, comparisons
setLength(0x99, 0xa8, 3) // if<cond>, goto, jsr
setLength(0xa9, 0xa9, 2) // ret
setLength(0xac, 0xb1, 1) // returns
setLength(0xb2, 0xb8, 3) // field access, invokevirtual/special/static
setLength(0xb9, 0xba, 5) // invokeinterface, invokedynamic
setLength(0xbb, 0xbb, 3) // new
setLength(0xbc, 0xbc, 2) // newarray
setLength(0xbd, 0xbd, 3) // anewarray
setLength(0xbe, 0xbf, 1) // arraylength, athrow
setLength(0xc0, 0xc1, 3) // checkcast, instanceof
setLength(0xc2, 0xc3, 1) // monitorenter/exit
setLength(0xc5, 0xc5, 4) // multianewarray
setLength(0xc6, 0xc7, 3) // ifnull, ifnonnull
setLength(0xc8, 0xc9, 5) // goto_w, jsr_w
setLength(0xca, 0xff, 1) // reserved

function instructionLength(code: Buffer, at: number): number {
  const op = code[at]
  const fixed = FIXED_LENGTH[op]
  if (fixed > 0) return fixed
  if (op === 0xc4) return code[at + 1] === 0x84 ? 6 : 4 // wide
  let cursor = at + 1
  cursor += (4 - (cursor % 4)) % 4 // switch padding aligns to the code array
  if (op === 0xaa) { // tableswitch
    const low = code.readInt32BE(cursor + 4)
    const high = code.readInt32BE(cursor + 8)
    return cursor + 12 + (high - low + 1) * 4 - at
  }
  if (op === 0xab) { // lookupswitch
    const pairs = code.readInt32BE(cursor + 4)
    return cursor + 8 + pairs * 8 - at
  }
  return 1
}

/** Types named inside a JVM descriptor, as internal names. */
export function descriptorTypes(descriptor: string): string[] {
  const found: string[] = []
  const pattern = /L([^;<]+);/g
  let match = pattern.exec(descriptor)
  while (match) {
    found.push(match[1])
    match = pattern.exec(descriptor)
  }
  return found
}

/** Parameter types and return type of a method descriptor. */
export function splitMethodDescriptor(descriptor: string): { parameters: string[]; returns: string } {
  const open = descriptor.indexOf('(')
  const close = descriptor.lastIndexOf(')')
  if (open !== 0 || close < open) return { parameters: [], returns: '' }
  const parameters: string[] = []
  let i = open + 1
  while (i < close) {
    const start = i
    while (descriptor[i] === '[') i += 1
    if (descriptor[i] === 'L') {
      const end = descriptor.indexOf(';', i)
      if (end < 0) break
      i = end + 1
    } else i += 1
    parameters.push(descriptor.slice(start, i))
  }
  return { parameters, returns: descriptor.slice(close + 1) }
}

/**
 * Parse one `.class` file. Returns `undefined` for anything that is not a
 * complete class file; callers skip those entries instead of failing the index.
 */
export function parseClassFile(input: Uint8Array): ClassFileInfo | undefined {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  if (bytes.length < 24 || bytes.readUInt32BE(0) !== 0xcafebabe) return undefined

  const count = bytes.readUInt16BE(8)
  const tag = new Uint8Array(count)
  const first = new Int32Array(count)
  const second = new Int32Array(count)
  const utf8 = new Array<string | undefined>(count)
  let at = 10
  for (let i = 1; i < count; i += 1) {
    const kind = bytes[at]
    tag[i] = kind
    at += 1
    switch (kind) {
      case 1: { // Utf8
        const length = bytes.readUInt16BE(at)
        first[i] = at + 2
        second[i] = length
        at += 2 + length
        break
      }
      case 7: case 8: case 16: case 19: case 20: // Class, String, MethodType, Module, Package
        first[i] = bytes.readUInt16BE(at); at += 2; break
      case 15: // MethodHandle
        first[i] = bytes[at]; second[i] = bytes.readUInt16BE(at + 1); at += 3; break
      case 3: case 4: case 9: case 10: case 11: case 12: case 17: case 18:
        first[i] = bytes.readUInt16BE(at); second[i] = bytes.readUInt16BE(at + 2); at += 4; break
      case 5: case 6: // Long, Double occupy two pool slots
        at += 8; i += 1; break
      default:
        return undefined
    }
    if (at > bytes.length) return undefined
  }
  const text = (index: number): string => {
    if (index <= 0 || index >= count || tag[index] !== 1) return ''
    const cached = utf8[index]
    if (cached !== undefined) return cached
    const value = bytes.toString('utf8', first[index], first[index] + second[index])
    utf8[index] = value
    return value
  }
  const className = (index: number): string => (index > 0 && index < count && tag[index] === 7 ? text(first[index]) : '')
  const memberRef = (index: number): { owner: string; name: string; descriptor: string } | undefined => {
    if (index <= 0 || index >= count) return undefined
    const kind = tag[index]
    if (kind !== 9 && kind !== 10 && kind !== 11) return undefined
    const typeIndex = second[index]
    if (typeIndex <= 0 || typeIndex >= count || tag[typeIndex] !== 12) return undefined
    return { owner: className(first[index]), name: text(first[typeIndex]), descriptor: text(second[typeIndex]) }
  }

  const flags = bytes.readUInt16BE(at)
  const thisClass = className(bytes.readUInt16BE(at + 2))
  const superIndex = bytes.readUInt16BE(at + 4)
  const superName = superIndex ? className(superIndex) : undefined
  at += 6
  const interfaceCount = bytes.readUInt16BE(at)
  at += 2
  const interfaces: string[] = []
  for (let i = 0; i < interfaceCount; i += 1) {
    interfaces.push(className(bytes.readUInt16BE(at)))
    at += 2
  }

  const skipAttributes = (): void => {
    const attributeCount = bytes.readUInt16BE(at)
    at += 2
    for (let i = 0; i < attributeCount; i += 1) {
      at += 2
      at += bytes.readUInt32BE(at) + 4
    }
  }

  const fields: ClassField[] = []
  const fieldCount = bytes.readUInt16BE(at)
  at += 2
  for (let i = 0; i < fieldCount; i += 1) {
    const fieldFlags = bytes.readUInt16BE(at)
    fields.push({ name: text(bytes.readUInt16BE(at + 2)), descriptor: text(bytes.readUInt16BE(at + 4)), flags: fieldFlags })
    at += 6
    skipAttributes()
  }

  interface PendingMethod { name: string; descriptor: string; flags: number; codeOffset: number }
  const pending: PendingMethod[] = []
  const methodCount = bytes.readUInt16BE(at)
  at += 2
  for (let i = 0; i < methodCount; i += 1) {
    const methodFlags = bytes.readUInt16BE(at)
    const method = { name: text(bytes.readUInt16BE(at + 2)), descriptor: text(bytes.readUInt16BE(at + 4)), flags: methodFlags, codeOffset: -1 }
    at += 6
    const attributeCount = bytes.readUInt16BE(at)
    at += 2
    for (let a = 0; a < attributeCount; a += 1) {
      const attributeName = text(bytes.readUInt16BE(at))
      const length = bytes.readUInt32BE(at + 2)
      if (attributeName === 'Code' && length >= 8) method.codeOffset = at + 6
      at += 6 + length
    }
    pending.push(method)
  }

  // BootstrapMethods turns an invokedynamic into the real target of a lambda or method reference.
  let bootstrap: number[][] = []
  const classAttributeCount = bytes.readUInt16BE(at)
  at += 2
  for (let i = 0; i < classAttributeCount; i += 1) {
    const attributeName = text(bytes.readUInt16BE(at))
    const length = bytes.readUInt32BE(at + 2)
    if (attributeName === 'BootstrapMethods') {
      let cursor = at + 6
      const total = bytes.readUInt16BE(cursor)
      cursor += 2
      bootstrap = []
      for (let b = 0; b < total; b += 1) {
        const handleIndex = bytes.readUInt16BE(cursor)
        const argumentCount = bytes.readUInt16BE(cursor + 2)
        cursor += 4
        const bootstrapArguments: number[] = [handleIndex]
        for (let arg = 0; arg < argumentCount; arg += 1) {
          bootstrapArguments.push(bytes.readUInt16BE(cursor))
          cursor += 2
        }
        bootstrap.push(bootstrapArguments)
      }
    }
    at += 6 + length
  }
  if (!thisClass) return undefined

  const lambdaFactory = (handleIndex: number): boolean => {
    if (handleIndex <= 0 || handleIndex >= count || tag[handleIndex] !== 15) return false
    return className(first[second[handleIndex]]) === 'java/lang/invoke/LambdaMetafactory'
  }

  const methods: ClassMethod[] = []
  let unparsedMethods = 0
  for (const method of pending) {
    const result: ClassMethod = { name: method.name, descriptor: method.descriptor, flags: method.flags, codeSize: 0, refs: [], callCount: 0 }
    methods.push(result)
    if (method.codeOffset < 0) continue
    const codeLength = bytes.readUInt32BE(method.codeOffset + 4)
    const codeStart = method.codeOffset + 8
    const codeEnd = codeStart + codeLength
    if (codeEnd > bytes.length) { unparsedMethods += 1; continue }
    result.codeSize = codeLength
    const code = bytes.subarray(codeStart, codeEnd)
    const seen = new Set<number>()
    let cursor = 0
    let broken = false
    while (cursor < codeLength) {
      const op = code[cursor]
      let refIndex = -1
      let kind: ClassRefKind = 'invoke'
      let dynamicTarget: ReturnType<typeof memberRef>
      if (op >= 0xb2 && op <= 0xb8) {
        refIndex = code.readUInt16BE(cursor + 1)
        kind = op === 0xb2 || op === 0xb4 ? 'get' : op === 0xb3 || op === 0xb5 ? 'put' : 'invoke'
        if (kind === 'invoke') result.callCount += 1
      } else if (op === 0xb9) {
        refIndex = code.readUInt16BE(cursor + 1)
        result.callCount += 1
      } else if (op === 0xba) {
        const dynamicIndex = code.readUInt16BE(cursor + 1)
        result.callCount += 1
        if (dynamicIndex > 0 && dynamicIndex < count && tag[dynamicIndex] === 18) {
          const entry = bootstrap[first[dynamicIndex]]
          if (entry && lambdaFactory(entry[0]) && entry.length > 1) dynamicTarget = memberRef(second[entry[1]])
        }
      } else if (op === 0xbb) {
        refIndex = code.readUInt16BE(cursor + 1)
        kind = 'new'
      }
      if (refIndex >= 0) {
        const key = refIndex * 4 + (kind === 'invoke' ? 0 : kind === 'get' ? 1 : kind === 'put' ? 2 : 3)
        if (!seen.has(key) && result.refs.length < MAX_REFS_PER_METHOD) {
          seen.add(key)
          const reference = kind === 'new' ? { owner: className(refIndex), name: '', descriptor: '' } : memberRef(refIndex)
          if (reference && reference.owner) result.refs.push({ kind, ...reference })
        }
      } else if (dynamicTarget && dynamicTarget.owner && result.refs.length < MAX_REFS_PER_METHOD) {
        const key = 0x40000000 + second[bootstrap[first[code.readUInt16BE(cursor + 1)]][1]]
        if (!seen.has(key)) {
          seen.add(key)
          result.refs.push({ kind: 'invoke', ...dynamicTarget })
        }
      }
      const step = FIXED_LENGTH[op] || instructionLength(code, cursor)
      if (step <= 0) { broken = true; break }
      cursor += step
    }
    if (broken || cursor !== codeLength) {
      result.refs = []
      result.callCount = 0
      unparsedMethods += 1
    }
  }

  const typeSet = new Set<string>()
  for (const field of fields) for (const type of descriptorTypes(field.descriptor)) typeSet.add(type)
  for (const method of methods) for (const type of descriptorTypes(method.descriptor)) typeSet.add(type)

  return {
    name: thisClass,
    ...(superName ? { superName } : {}),
    interfaces: interfaces.filter(Boolean),
    flags,
    fields,
    methods,
    typeRefs: [...typeSet],
    unparsedMethods
  }
}
