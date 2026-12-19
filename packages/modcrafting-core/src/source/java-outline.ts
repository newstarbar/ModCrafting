/**
 * Small, dependency-free Java structure reader for decompiled sources.
 *
 * It is deliberately not a compiler: it tokenizes strings and comments first,
 * then walks balanced braces so a method named `open` inside a string or a
 * commented-out class cannot become a source target. Decompiled Minecraft
 * sources use ordinary Java, which keeps this scanner useful without shipping
 * a parser or evaluating project code.
 */

export interface JavaMethodOutline {
  kind: 'method' | 'constructor'
  name: string
  owner: string
  occurrence: number
  startLine: number
  endLine: number
  startOffset: number
  endOffset: number
  signature: string
}

export interface JavaTypeOutline {
  kind: 'class' | 'interface' | 'enum' | 'record' | 'annotation'
  name: string
  qualifiedName: string
  nested: boolean
  startLine: number
  endLine: number
  startOffset: number
  endOffset: number
  methods: JavaMethodOutline[]
}

export interface JavaOutline {
  packageName: string
  types: JavaTypeOutline[]
  lineCount: number
}

export interface JavaTarget {
  type: JavaTypeOutline
  method?: JavaMethodOutline
  startLine: number
  endLine: number
  startOffset: number
  endOffset: number
}

interface Token {
  value: string
  kind: 'ident' | 'symbol' | 'literal'
  start: number
  end: number
}

const CONTROL_WORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'synchronized', 'try', 'do', 'else', 'return', 'throw', 'new', 'assert', 'case', 'default'])
const TYPE_WORDS = new Set(['class', 'interface', 'enum', 'record'])

function isIdentStart(char: string): boolean {
  const code = char.charCodeAt(0)
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95 || code === 36 || code > 127
}

function isIdentPart(char: string): boolean {
  const code = char.charCodeAt(0)
  return isIdentStart(char) || (code >= 48 && code <= 57)
}

export function tokenizeJava(source: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  const length = source.length
  while (i < length) {
    const char = source[i]
    const next = source[i + 1]
    if (char === '/' && next === '/') {
      i += 2
      while (i < length && source[i] !== '\n') i += 1
      continue
    }
    if (char === '/' && next === '*') {
      i += 2
      while (i < length && !(source[i] === '*' && source[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    if (/\s/.test(char)) { i += 1; continue }
    if (char === '"' && source.startsWith('"""', i)) {
      const start = i
      i += 3
      while (i < length && !source.startsWith('"""', i)) {
        if (source[i] === '\\') i += 1
        i += 1
      }
      i = Math.min(length, i + 3)
      tokens.push({ value: '"""…"""', kind: 'literal', start, end: i })
      continue
    }
    if (char === '"' || char === "'") {
      const quote = char
      const start = i
      i += 1
      while (i < length && source[i] !== quote) {
        if (source[i] === '\\') i += 1
        i += 1
      }
      i = Math.min(length, i + 1)
      tokens.push({ value: quote === '"' ? '"…"' : "'…'", kind: 'literal', start, end: i })
      continue
    }
    if (isIdentStart(char)) {
      const start = i
      i += 1
      while (i < length && isIdentPart(source[i])) i += 1
      tokens.push({ value: source.slice(start, i), kind: 'ident', start, end: i })
      continue
    }
    if (char === '>' && next === '>') {
      // Keep shift operators and nested generics as single tokens; the outline
      // scanner only cares about matching brackets, not generic arity.
      tokens.push({ value: '>', kind: 'symbol', start: i, end: i + 1 })
      i += 1
      continue
    }
    tokens.push({ value: char, kind: 'symbol', start: i, end: i + 1 })
    i += 1
  }
  return tokens
}

function lineStarts(source: string): number[] {
  const starts = [0]
  for (let i = 0; i < source.length; i += 1) if (source[i] === '\n') starts.push(i + 1)
  return starts
}

function lineAt(starts: number[], offset: number): number {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (starts[mid] <= offset) low = mid
    else high = mid - 1
  }
  return low + 1
}

function matching(tokens: Token[], openIndex: number, open: string, close: string, limit: number): number {
  let depth = 0
  for (let i = openIndex; i < limit; i += 1) {
    if (tokens[i].value === open) depth += 1
    else if (tokens[i].value === close) {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return -1
}

function declarationStart(tokens: Token[], from: number, to: number): number {
  let start = from
  while (start < to) {
    const token = tokens[start]
    if (token.value !== '@') break
    start += 1
    if (start < to && tokens[start].kind === 'ident') start += 1
    while (start + 1 < to && tokens[start].value === '.') start += 2
    if (start < to && tokens[start].value === '(') {
      const end = matching(tokens, start, '(', ')', to)
      if (end < 0) break
      start = end + 1
    }
  }
  return start
}

function cleanSignature(source: string): string {
  return source.replace(/\s+/g, ' ').trim().replace(/\s*([(),<>\[\]])\s*/g, '$1').slice(0, 240)
}

/**
 * Read package, type and method spans from Java source text. Offsets are UTF-16
 * indices into the original text; lines are 1-based.
 */
export function outlineJava(source: string): JavaOutline {
  const tokens = tokenizeJava(source)
  const starts = lineStarts(source)
  const types: JavaTypeOutline[] = []
  let packageName = ''

  for (let i = 0; i + 1 < tokens.length; i += 1) {
    if (tokens[i].value === 'package') {
      const parts: string[] = []
      let j = i + 1
      while (j < tokens.length && tokens[j].value !== ';') {
        if (tokens[j].kind === 'ident' || tokens[j].value === '.') parts.push(tokens[j].value)
        j += 1
      }
      packageName = parts.join('')
      break
    }
    if (tokens[i].value !== 'import' && tokens[i].value !== ';') break
  }

  const parseBody = (from: number, to: number, ownerPath: string[], ownerType?: JavaTypeOutline) => {
    let i = from
    let boundary = from
    // Enum bodies start with a comma-separated constant list; those calls can
    // look like methods until the first top-level semicolon closes the list.
    let enumConstants = ownerType?.kind === 'enum'
    while (i < to) {
      const token = tokens[i]
      const previous = i > from ? tokens[i - 1] : undefined

      // Nested or top-level type declaration.
      if (token.kind === 'ident' && TYPE_WORDS.has(token.value) && previous?.value !== '.'
        && (token.value !== 'record' || tokens[i + 1]?.kind === 'ident')
        && tokens[i + 1]?.kind === 'ident') {
        const nameToken = tokens[i + 1]
        let cursor = i + 2
        let paren = 0
        while (cursor < to && !(tokens[cursor].value === '{' && paren === 0)) {
          if (tokens[cursor].value === '(') paren += 1
          else if (tokens[cursor].value === ')') paren -= 1
          cursor += 1
        }
        if (cursor < to && tokens[cursor].value === '{') {
          const close = matching(tokens, cursor, '{', '}', to)
          if (close > cursor) {
            const startIndex = declarationStart(tokens, boundary, i)
            const kind = token.value === 'interface' && previous?.value === '@' ? 'annotation' : token.value as JavaTypeOutline['kind']
            const qualifiedName = [...ownerPath, nameToken.value].join('.')
            const type: JavaTypeOutline = {
              kind,
              name: nameToken.value,
              qualifiedName,
              nested: ownerPath.length > 0,
              startLine: lineAt(starts, tokens[startIndex].start),
              endLine: lineAt(starts, tokens[close].end),
              startOffset: tokens[startIndex].start,
              endOffset: tokens[close].end,
              methods: []
            }
            types.push(type)
            parseBody(cursor + 1, close, [...ownerPath, nameToken.value], type)
            i = close + 1
            boundary = i
            continue
          }
        }
      }

      if (token.value === '{') {
        const close = matching(tokens, i, '{', '}', to)
        i = close > i ? close + 1 : i + 1
        boundary = i
        continue
      }
      if (token.value === ';') {
        enumConstants = false
        i += 1
        boundary = i
        continue
      }

      if (ownerType && !enumConstants && token.kind === 'ident' && tokens[i + 1]?.value === '(' && previous?.value !== '@'
        && !CONTROL_WORDS.has(token.value) && previous?.value !== '.' && previous?.value !== 'new') {
        const closeParen = matching(tokens, i + 1, '(', ')', to)
        if (closeParen > i + 1) {
          let cursor = closeParen + 1
          if (tokens[cursor]?.value === 'throws') {
            cursor += 1
            while (cursor < to && tokens[cursor].value !== '{' && tokens[cursor].value !== ';') cursor += 1
          }
          const terminator = tokens[cursor]?.value
          if (terminator === '{' || terminator === ';') {
            const prefix = tokens.slice(boundary, i)
            let parenDepth = 0
            let angleDepth = 0
            let invalidPrefix = false
            for (const part of prefix) {
              if (part.value === '(') parenDepth += 1
              else if (part.value === ')') parenDepth -= 1
              else if (part.value === '<') angleDepth += 1
              else if (part.value === '>' && angleDepth > 0) angleDepth -= 1
              else if (parenDepth === 0 && angleDepth === 0 && (part.value === '=' || part.value === '->' || part.value === 'new' || part.value === ',')) { invalidPrefix = true; break }
            }
            if (!invalidPrefix) {
              const endIndex = terminator === '{' ? matching(tokens, cursor, '{', '}', to) : cursor
              if (endIndex >= cursor) {
                const sameName = ownerType.methods.filter((method) => method.name === token.value).length
                const startIndex = declarationStart(tokens, boundary, i)
                ownerType.methods.push({
                  kind: token.value === ownerType.name ? 'constructor' : 'method',
                  name: token.value,
                  owner: ownerType.qualifiedName,
                  occurrence: sameName + 1,
                  startLine: lineAt(starts, tokens[startIndex].start),
                  endLine: lineAt(starts, tokens[endIndex].end),
                  startOffset: tokens[startIndex].start,
                  endOffset: tokens[endIndex].end,
                  signature: cleanSignature(source.slice(tokens[startIndex].start, tokens[cursor].start))
                })
                i = endIndex + 1
                boundary = i
                continue
              }
            }
          }
        }
      }

      i += 1
    }
  }

  parseBody(0, tokens.length, [])
  return { packageName, types, lineCount: starts.length }
}

function normaliseTypeName(value: string): string {
  return value.trim().replaceAll('$', '.').replace(/^\.+/, '')
}

/**
 * Resolve a class (FQCN or simple name) and optional method/constructor name.
 * `occurrence` is 1-based in source order and only matters for overloads.
 */
export function locateJavaTarget(source: string, options: {
  className: string
  member?: string
  memberKind?: 'method' | 'constructor'
  occurrence?: number
}): { ok: true; outline: JavaOutline; target: JavaTarget } | {
  ok: false
  code: 'TYPE_NOT_FOUND' | 'MEMBER_NOT_FOUND' | 'AMBIGUOUS_TYPE'
  outline: JavaOutline
  message: string
} {
  const outline = outlineJava(source)
  const wanted = normaliseTypeName(options.className)
  const relative = outline.packageName && wanted.startsWith(`${outline.packageName}.`)
    ? wanted.slice(outline.packageName.length + 1)
    : wanted
  let matches = outline.types.filter((type) => normaliseTypeName(type.qualifiedName) === relative)
  if (matches.length === 0) matches = outline.types.filter((type) => type.name === relative.split('.').at(-1))
  if (matches.length > 1) {
    const exactSimple = matches.filter((type) => type.qualifiedName === relative)
    if (exactSimple.length === 1) matches = exactSimple
  }
  if (matches.length === 0) {
    return { ok: false, code: 'TYPE_NOT_FOUND', outline, message: `源码文件里找不到类型 ${options.className}。` }
  }
  if (matches.length > 1) {
    return { ok: false, code: 'AMBIGUOUS_TYPE', outline, message: `类型名 ${options.className} 在这份源码里有多个候选，请写出完整嵌套名。` }
  }
  const type = matches[0]
  if (!options.member) {
    return { ok: true, outline, target: { type, startLine: type.startLine, endLine: type.endLine, startOffset: type.startOffset, endOffset: type.endOffset } }
  }
  const sameName = type.methods.filter((method) => method.name === options.member && (!options.memberKind || method.kind === options.memberKind))
  if (sameName.length === 0) {
    return { ok: false, code: 'MEMBER_NOT_FOUND', outline, message: `类型 ${type.name} 里找不到成员 ${options.member}。` }
  }
  const occurrence = Math.max(1, Math.floor(options.occurrence ?? 1))
  if (occurrence > sameName.length) {
    return { ok: false, code: 'MEMBER_NOT_FOUND', outline, message: `${type.name}.${options.member} 只有 ${sameName.length} 个同名声明，没有第 ${occurrence} 个。` }
  }
  const method = sameName[occurrence - 1]
  return {
    ok: true,
    outline,
    target: { type, method, startLine: method.startLine, endLine: method.endLine, startOffset: method.startOffset, endOffset: method.endOffset }
  }
}
