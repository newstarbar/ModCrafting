/**
 * Extract the classes a Mixin class says it touches.
 *
 * The shared class-file reader walks members and bytecode; it does not keep
 * annotations, and Mixin targets live only in `@Mixin(...)` on the class. This
 * reader walks the constant pool and class attributes just far enough to read
 * that annotation. Anything it cannot decode returns undefined so the caller
 * can report "未检查" instead of guessing a target.
 */

const MIXIN_DESCRIPTOR = 'Lorg/spongepowered/asm/mixin/Mixin;'

type ConstantValue =
  | { kind: 'string'; value: string }
  | { kind: 'class'; descriptor: string }
  | { kind: 'other'; tag: string }

interface Annotation {
  type: string
  values: Map<string, unknown>
}

export interface MixinTargetRead {
  mixin: boolean
  targets: string[]
}

export function readMixinTargets(input: Uint8Array): MixinTargetRead | undefined {
  const bytes = Buffer.isBuffer(input) ? input : Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  if (bytes.length < 16 || bytes.readUInt32BE(0) !== 0xcafebabe) return undefined

  try {
    const count = bytes.readUInt16BE(8)
    const tags = new Uint8Array(count)
    const first = new Int32Array(count)
    const second = new Int32Array(count)
    let at = 10
    for (let i = 1; i < count; i += 1) {
      const tag = bytes[at]
      tags[i] = tag
      at += 1
      switch (tag) {
        case 1:
          first[i] = bytes.readUInt16BE(at)
          second[i] = at + 2
          at += 2 + first[i]
          break
        case 3: case 4: case 9: case 10: case 11: case 12: case 17: case 18:
          at += 4
          break
        case 5: case 6:
          at += 8
          i += 1
          break
        case 7: case 8: case 16: case 19: case 20:
          first[i] = bytes.readUInt16BE(at)
          at += 2
          break
        case 15:
          at += 3
          break
        default:
          return undefined
      }
      if (at > bytes.length) return undefined
    }

    const utf8 = (index: number): string | undefined => {
      if (index <= 0 || index >= count || tags[index] !== 1) return undefined
      const length = first[index]
      const offset = second[index]
      if (offset + length > bytes.length) return undefined
      return bytes.toString('utf8', offset, offset + length)
    }
    const className = (index: number): string | undefined => {
      if (index <= 0 || index >= count || tags[index] !== 7) return undefined
      return utf8(first[index])
    }

    at += 6 // access, this, super
    const interfaceCount = bytes.readUInt16BE(at)
    at += 2 + interfaceCount * 2

    const skipMembers = (): void => {
      const memberCount = bytes.readUInt16BE(at)
      at += 2
      for (let i = 0; i < memberCount; i += 1) {
        at += 6
        const attributes = bytes.readUInt16BE(at)
        at += 2
        for (let a = 0; a < attributes; a += 1) {
          at += 2
          at += 4 + bytes.readUInt32BE(at)
        }
      }
    }
    skipMembers()
    skipMembers()

    const readElementValue = (cursor: { at: number }, depth: number): unknown => {
      if (depth > 8) throw new Error('annotation too deep')
      const tag = String.fromCharCode(bytes[cursor.at])
      cursor.at += 1
      switch (tag) {
        case 'B': case 'C': case 'D': case 'F': case 'I': case 'J': case 'S': case 'Z':
          cursor.at += 2
          return undefined
        case 's': {
          const value = utf8(bytes.readUInt16BE(cursor.at)) ?? ''
          cursor.at += 2
          return { kind: 'string', value } satisfies ConstantValue
        }
        case 'e':
          cursor.at += 4
          return undefined
        case 'c': {
          const descriptor = utf8(bytes.readUInt16BE(cursor.at))
          cursor.at += 2
          return { kind: 'class', descriptor: descriptor ?? '' } satisfies ConstantValue
        }
        case '@': {
          const nested = readAnnotation(cursor, depth + 1)
          return nested
        }
        case '[': {
          const values = bytes.readUInt16BE(cursor.at)
          cursor.at += 2
          const list: unknown[] = []
          for (let i = 0; i < values; i += 1) list.push(readElementValue(cursor, depth + 1))
          return list
        }
        default:
          throw new Error('unknown element tag')
      }
    }

    const readAnnotation = (cursor: { at: number }, depth: number): Annotation => {
      const type = utf8(bytes.readUInt16BE(cursor.at)) ?? ''
      cursor.at += 2
      const pairs = bytes.readUInt16BE(cursor.at)
      cursor.at += 2
      const values = new Map<string, unknown>()
      for (let i = 0; i < pairs; i += 1) {
        const name = utf8(bytes.readUInt16BE(cursor.at)) ?? ''
        cursor.at += 2
        values.set(name, readElementValue(cursor, depth))
      }
      return { type, values }
    }

    const mixinAnnotations: Annotation[] = []
    const attributeCount = bytes.readUInt16BE(at)
    at += 2
    for (let i = 0; i < attributeCount; i += 1) {
      const name = utf8(bytes.readUInt16BE(at))
      const length = bytes.readUInt32BE(at + 2)
      const dataStart = at + 6
      if ((name === 'RuntimeVisibleAnnotations' || name === 'RuntimeInvisibleAnnotations') && length >= 2) {
        const cursor = { at: dataStart }
        const total = bytes.readUInt16BE(cursor.at)
        cursor.at += 2
        const end = dataStart + length
        for (let a = 0; a < total; a += 1) {
          const annotation = readAnnotation(cursor, 0)
          if (annotation.type === MIXIN_DESCRIPTOR) mixinAnnotations.push(annotation)
          if (cursor.at > end) throw new Error('annotation overran attribute')
        }
      }
      at = dataStart + length
      if (at > bytes.length) return undefined
    }

    if (mixinAnnotations.length === 0) return { mixin: false, targets: [] }
    const targets = new Set<string>()
    const collect = (value: unknown): void => {
      if (Array.isArray(value)) {
        for (const item of value) collect(item)
        return
      }
      if (!value || typeof value !== 'object') return
      if ((value as ConstantValue).kind === 'class') {
        const descriptor = (value as { descriptor: string }).descriptor
        const match = /^L([^;]+);$/.exec(descriptor)
        if (match) targets.add(match[1])
      } else if ((value as ConstantValue).kind === 'string') {
        const text = (value as { value: string }).value.trim()
        // `@Mixin(targets = "a.b.Outer$Inner")` uses source-style names.
        if (text) targets.add(text.replace(/\./g, '/'))
      }
    }
    for (const annotation of mixinAnnotations) {
      collect(annotation.values.get('value'))
      collect(annotation.values.get('targets'))
    }
    return { mixin: true, targets: [...targets].sort() }
  } catch {
    return undefined
  }
}
