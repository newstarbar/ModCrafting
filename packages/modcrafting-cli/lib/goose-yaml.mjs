/** Minimal Goose config.yaml patcher. Refuses anything it cannot safely locate. */
import { CliError, EXIT } from './args.mjs'
import { detectEol, stripBom } from './fsx.mjs'

const SERVER_NAME = 'modcrafting-fabric'
const HEADER = `  ${SERVER_NAME}:`
const BOM = String.fromCharCode(0xfeff)
/** A top-level `extensions:` key is only safe when it has no inline value. */
const CANONICAL_EXTENSIONS = /^extensions:(?:[ \t]+#[^\n]*)?[ \t]*$/
/** Our managed key sits at two spaces; only its trailing comment is kept. */
const CANONICAL_HEADER = /^ {2}modcrafting-fabric:(?:[ \t]+(#[^\n]*))?[ \t]*$/
/** Any line whose YAML key normalises to our server name. */
const MANAGED_KEY = /^(?:"modcrafting-fabric"|'modcrafting-fabric'|modcrafting-fabric)[ \t]*:/
/** A single leading YAML document start marker. */
const DOCUMENT_START = /^---(?:[ \t]+#.*)?[ \t]*$/
/** A YAML document end marker. */
const DOCUMENT_END = /^\.\.\.(?:[ \t]|$)/
/** Column-0 forms that cannot begin a block-mapping document. */
const NON_MAPPING_ROOT_START = /^[\[\]{&*!?%>|@`,:-]/
/** Sibling-depth forms that can hide a managed key in the extensions section. */
const SECTION_SPECIAL = /^(?:\?(?:[ \t]|$)|[*&!])/
const SEQUENCE_ITEM = /^-(?:[ \t]|$)/
const HEX_ESCAPE_LENGTH = { x: 2, u: 4, U: 8 }
const DOUBLE_QUOTED_ESCAPES = new Map([
  ['0', String.fromCharCode(0x00)],
  ['a', String.fromCharCode(0x07)],
  ['b', String.fromCharCode(0x08)],
  ['t', String.fromCharCode(0x09)],
  ['n', String.fromCharCode(0x0a)],
  ['v', String.fromCharCode(0x0b)],
  ['f', String.fromCharCode(0x0c)],
  ['r', String.fromCharCode(0x0d)],
  ['e', String.fromCharCode(0x1b)],
  [' ', ' '],
  ['"', '"'],
  ['/', '/'],
  ['\\', '\\'],
  ['N', String.fromCharCode(0x85)],
  ['_', String.fromCharCode(0xa0)],
  ['L', String.fromCharCode(0x2028)],
  ['P', String.fromCharCode(0x2029)]
])

function conflict(message) {
  return new CliError(
    `${message}\n请改用块状 YAML 写法，或运行 modcrafting install --print-snippet --host goose 后手动粘贴。`,
    { code: 'CONFIG_CONFLICT', exitCode: EXIT.CONFIG }
  )
}

/** YAML double-quoted scalar; JSON string syntax is a safe subset for these values. */
function yamlString(value) {
  return JSON.stringify(String(value ?? ''))
}

function block(values, comment = '') {
  // The installer passes a single script path; starter packs pass an argv list.
  const args = Array.isArray(values.args) ? values.args : [values.script]
  return [
    `${HEADER}${comment ? ` ${comment}` : ''}`,
    '    type: stdio',
    `    cmd: ${yamlString(values.node)}`,
    '    args:',
    ...args.map((arg) => `      - ${yamlString(arg)}`),
    '    envs:',
    `      MODCRAFTING_DATA: ${yamlString(values.dataDir)}`,
    '    enabled: true'
  ].join('\n')
}

export function renderGooseExtension(values) {
  return `extensions:\n${block(values)}`
}

/** Normalise to LF, remembering the file's BOM and dominant ending. */
function normalize(text) {
  const bom = text.charCodeAt(0) === 0xfeff
  const eol = detectEol(text)
  const body = stripBom(text).replace(/\r\n/g, '\n')
  if (body.includes('\t')) throw conflict('Goose 的 config.yaml 含有制表符，安装器无法安全定位 extensions 块。')
  return { bom, eol, body }
}

function restore(body, bom, eol) {
  const text = eol === '\r\n' ? body.replace(/\n/g, '\r\n') : body
  return `${bom ? BOM : ''}${text}`
}

/** Read a double-quoted YAML scalar at the start of text, decoding YAML escapes. */
function readDoubleQuoted(text) {
  let value = ''
  for (let index = 1; index < text.length; index += 1) {
    const char = text[index]
    if (char === '"') return { value, end: index + 1 }
    if (char !== '\\') {
      value += char
      continue
    }
    const escape = text[index + 1]
    if (escape === undefined) return null
    const length = HEX_ESCAPE_LENGTH[escape]
    if (length) {
      const hex = text.slice(index + 2, index + 2 + length)
      if (hex.length !== length || !/^[0-9A-Fa-f]+$/.test(hex)) return null
      const code = Number.parseInt(hex, 16)
      if (code > 0x10ffff) return null
      value += String.fromCodePoint(code)
      index += length + 1
      continue
    }
    if (!DOUBLE_QUOTED_ESCAPES.has(escape)) return null
    value += DOUBLE_QUOTED_ESCAPES.get(escape)
    index += 1
  }
  return null
}

/** Read a single-quoted YAML scalar, folding doubled quotes. */
function readSingleQuoted(text) {
  let value = ''
  for (let index = 1; index < text.length; index += 1) {
    const char = text[index]
    if (char !== "'") {
      value += char
      continue
    }
    if (text[index + 1] === "'") {
      value += "'"
      index += 1
      continue
    }
    return { value, end: index + 1 }
  }
  return null
}

/** Parse a block-mapping key at the start of text; returns the key and colon index. */
function parseMappingKey(text) {
  if (text.startsWith('"') || text.startsWith("'")) {
    const quoted = text.startsWith('"') ? readDoubleQuoted(text) : readSingleQuoted(text)
    if (!quoted) return null
    let index = quoted.end
    while (text[index] === ' ' || text[index] === '\t') index += 1
    if (text[index] !== ':') return null
    if (index + 1 < text.length && text[index + 1] !== ' ' && text[index + 1] !== '\t') return null
    return { key: quoted.value, colon: index }
  }
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '#' && (index === 0 || text[index - 1] === ' ' || text[index - 1] === '\t')) return null
    if (char === ':' && (index + 1 === text.length || text[index + 1] === ' ' || text[index + 1] === '\t')) {
      const key = text.slice(0, index).trimEnd()
      return key ? { key, colon: index } : null
    }
  }
  return null
}

/**
 * Update flow depth, quote and token state for one line, honouring comments.
 * `token` records what the next non-space character starts: a new node
 * (`start`), an ongoing plain scalar (`plain`), a just-closed quoted scalar
 * (`quoted`), a just-closed collection (`collection`) or an alias name that
 * still expects its `:` (`alias`). Quotes only open at a token start, so
 * apostrophes and quotes inside plain scalars stay data, while `:` after a
 * quoted key, a collection or an alias still separates mapping entries.
 */
function scanFlowLine(line, start, state) {
  let { depth, quote, token = 'start' } = state
  for (let index = start; index < line.length; index += 1) {
    const char = line[index]
    if (quote === 'double') {
      if (char === '\\') index += 1
      else if (char === '"') {
        quote = null
        token = 'quoted'
      }
      continue
    }
    if (quote === 'single') {
      if (char === "'") {
        if (line[index + 1] === "'") index += 1
        else {
          quote = null
          token = 'quoted'
        }
      }
      continue
    }
    if (char === ' ' || char === '\t') continue
    if (char === '#' && (index === 0 || line[index - 1] === ' ' || line[index - 1] === '\t')) break
    if (char === '[' || char === '{') {
      depth += 1
      token = 'start'
      continue
    }
    if (char === ']' || char === '}') {
      depth -= 1
      if (depth < 0) throw conflict('Goose config.yaml 的 flow 结构括号不平衡，安装器无法安全定位。')
      token = 'collection'
      continue
    }
    if (char === ',') {
      token = 'start'
      continue
    }
    if (char === '?' && token === 'start') continue
    if (char === ':') {
      if (token !== 'plain') {
        token = 'start'
        continue
      }
      const next = line[index + 1]
      if (next === undefined || ' \t,[]{}'.includes(next)) token = 'start'
      continue
    }
    if (char === '!' && token === 'start') {
      let next = index + 1
      if (line[next] === '<') {
        const close = line.indexOf('>', next + 1)
        if (close === -1) throw conflict('Goose config.yaml 的 flow 结构标签未闭合，安装器无法安全定位。')
        index = close
        continue
      }
      // Shorthand tags may contain a colon, unlike anchors and aliases.
      while (next < line.length && line[next] !== ' ' && line[next] !== '\t' && !',[]{}'.includes(line[next])) next += 1
      index = next - 1
      continue
    }
    if ((char === '&' || char === '*') && token === 'start') {
      let next = index + 1
      while (
        next < line.length &&
        line[next] !== ' ' &&
        line[next] !== '\t' &&
        line[next] !== ':' &&
        !',[]{}'.includes(line[next])
      ) next += 1
      if (char === '*') token = 'alias'
      index = next - 1
      continue
    }
    if (token === 'start' && (char === '"' || char === "'")) {
      quote = char === '"' ? 'double' : 'single'
      continue
    }
    token = 'plain'
  }
  if (depth === 0 && quote !== null) throw conflict('Goose config.yaml 的 flow 结构引号未闭合，安装器无法安全定位。')
  return { depth, quote, token }
}

function indentOf(line) {
  return /^ */.exec(line)[0].length
}

/** Skip spaces and tabs from index. */
function skipSpaces(text, index) {
  while (text[index] === ' ' || text[index] === '\t') index += 1
  return index
}

/** Skip spaces and leading YAML anchor/tag properties. */
function skipNodeProperties(text, index) {
  let next = index
  for (;;) {
    next = skipSpaces(text, next)
    if (text[next] !== '&' && text[next] !== '!') return next
    next += 1
    while (next < text.length && text[next] !== ' ' && text[next] !== '\t') next += 1
  }
}

/**
 * Strip sequence dashes and an optional explicit-key marker from a logical line.
 * `offset` is the key column relative to the line's indentation; `dashOffset`
 * is the last sequence dash's column; `explicitKey` records a `?` marker.
 */
function stripNodePrefix(content) {
  let text = content
  let sequence = false
  let dashOffset = 0
  for (;;) {
    if (text[0] !== '-' || (text.length > 1 && text[1] !== ' ' && text[1] !== '\t')) break
    sequence = true
    dashOffset = content.length - text.length
    text = text.slice(skipSpaces(text, 1))
  }
  let explicitKey = false
  if (text[0] === '?' && (text.length === 1 || text[1] === ' ' || text[1] === '\t')) {
    explicitKey = true
    text = text.slice(skipSpaces(text, 1))
  }
  return { text, sequence, offset: content.length - text.length, dashOffset, explicitKey }
}

/** Scan inside an already-open quoted scalar; report the closing quote if present. */
function scanQuotedText(text, start, quote) {
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]
    if (quote === 'double') {
      if (char === '\\') {
        index += 1
        continue
      }
      if (char === '"') return { closed: true, end: index + 1 }
      continue
    }
    if (char !== "'") continue
    if (text[index + 1] === "'") {
      index += 1
      continue
    }
    return { closed: true, end: index + 1 }
  }
  return { closed: false }
}

/** After a multiline quoted scalar closes, only whitespace or a comment may follow. */
function assertQuotedTail(line, end) {
  const index = skipSpaces(line, end)
  if (index < line.length && line[index] !== '#') {
    throw conflict('Goose config.yaml 的多行引号标量闭合后还有内容，安装器无法安全定位。')
  }
}

/** True when a mapping value is empty (only whitespace or a comment follows). */
function isEmptyValue(valueText) {
  const index = skipNodeProperties(valueText, 0)
  return index >= valueText.length || valueText[index] === '#'
}

/** Inspect a mapping value after its colon and open a data state if needed. */
function valueState(valueText, parentIndent) {
  const index = skipNodeProperties(valueText, 0)
  if (index >= valueText.length || valueText[index] === '#') return null
  const char = valueText[index]
  if (char === '[' || char === '{') {
    const state = scanFlowLine(valueText, index, { depth: 0, quote: null })
    return state.depth > 0 ? { type: 'flow', ...state } : null
  }
  if (char === '"' || char === "'") {
    const quote = char === '"' ? 'double' : 'single'
    if (scanQuotedText(valueText, index + 1, quote).closed) return null
    return { type: 'quote', quote }
  }
  if (char === '|' || char === '>') return { type: 'block', indent: parentIndent }
  return { type: 'plain', indent: parentIndent }
}

/** Parent column for bare content: the last dash, pending parent, or line indent - 1. */
function bareParentIndent(lineIndent, sequence, dashOffset, pendingParent) {
  if (sequence) return lineIndent + dashOffset
  if (pendingParent !== undefined && lineIndent > pendingParent) return pendingParent
  return lineIndent - 1
}

/**
 * Inspect a structural line. Returns the data state to track and, when a value
 * starts on a later line, the parent column that bare content inherits.
 */
function contentState(line, pendingParent) {
  const lineIndent = indentOf(line)
  const { text, sequence, offset, dashOffset, explicitKey } = stripNodePrefix(line.slice(lineIndent))
  if (!text) {
    return { state: null, pending: !explicitKey && sequence ? lineIndent + dashOffset : undefined }
  }
  const parentIndent = lineIndent + offset
  const start = skipNodeProperties(text, 0)
  if (start >= text.length || text[start] === '#') {
    if (explicitKey) return { state: null }
    if (sequence) return { state: null, pending: lineIndent + dashOffset }
    return {
      state: null,
      pending: pendingParent !== undefined && lineIndent > pendingParent ? pendingParent : undefined
    }
  }
  const rest = text.slice(start)
  const char = rest[0]
  if (char === '[' || char === '{') {
    const state = scanFlowLine(rest, 0, { depth: 0, quote: null })
    return { state: state.depth > 0 ? { type: 'flow', ...state } : null }
  }
  if (char === '|' || char === '>') {
    return { state: { type: 'block', indent: bareParentIndent(lineIndent, sequence, dashOffset, pendingParent) } }
  }
  if (char === ':' && (rest.length === 1 || rest[1] === ' ' || rest[1] === '\t')) {
    const valueText = rest.slice(1)
    return {
      state: valueState(valueText, parentIndent),
      pending: isEmptyValue(valueText) ? parentIndent : undefined
    }
  }
  const parsed = parseMappingKey(rest)
  if (parsed) {
    const valueText = rest.slice(parsed.colon + 1)
    return {
      state: valueState(valueText, parentIndent),
      pending: isEmptyValue(valueText) ? parentIndent : undefined
    }
  }
  if (char === '"' || char === "'") {
    const quote = char === '"' ? 'double' : 'single'
    if (scanQuotedText(rest, 1, quote).closed) return { state: null }
    if (!sequence && lineIndent <= 2) {
      throw conflict('Goose config.yaml 的多行引号键或标量位于顶层或 extensions 子项，安装器无法安全定位。')
    }
    return { state: { type: 'quote', quote } }
  }
  if (explicitKey) return { state: null }
  return { state: { type: 'plain', indent: bareParentIndent(lineIndent, sequence, dashOffset, pendingParent) } }
}

/**
 * Mark continuation lines of multiline quoted scalars, flow collections, block
 * scalars and plain scalars. Structural lines stay false so callers can locate
 * keys safely.
 */
function scanDocumentStructure(lines) {
  const data = lines.map(() => false)
  let documentStart = false
  let contentSeen = false
  let pendingParent = undefined
  let state = null

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (DOCUMENT_END.test(line)) throw conflict('Goose config.yaml 包含文档结束标记，安装器无法安全定位。')
    if (DOCUMENT_START.test(line)) {
      if (documentStart || contentSeen) throw conflict('Goose config.yaml 包含多个文档或位于内容之后的 --- 标记，安装器无法安全定位。')
      documentStart = true
      continue
    }
    if (state?.type === 'plain') {
      if (!line.trim() || line.trimStart().startsWith('#')) continue
      if (indentOf(line) > state.indent) {
        data[index] = true
        continue
      }
      state = null
    } else if (state?.type === 'block') {
      if (!line.trim() || indentOf(line) > state.indent) {
        data[index] = true
        continue
      }
      state = null
    } else if (state?.type === 'flow') {
      data[index] = true
      const scan = scanFlowLine(line, 0, state)
      state = scan.depth > 0 ? { type: 'flow', ...scan } : null
      continue
    } else if (state?.type === 'quote') {
      data[index] = true
      const closing = scanQuotedText(line, 0, state.quote)
      if (closing.closed) {
        assertQuotedTail(line, closing.end)
        state = null
      }
      continue
    }
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    contentSeen = true
    const result = contentState(line, pendingParent)
    pendingParent = result.pending
    state = result.state
  }
  if (state?.type === 'flow' || state?.type === 'quote') {
    throw conflict('Goose config.yaml 的多行引号或 flow 结构未闭合，安装器无法安全定位。')
  }
  return { data }
}

/**
 * Refuse documents whose root is not a block mapping. Appending an extensions
 * block to a scalar, sequence or flow root, or to a multi-document file, would
 * create invalid YAML. Data lines are skipped so multiline values stay opaque.
 */
function assertBlockMappingRoot(lines, data) {
  const extensionLines = []
  let contentSeen = false
  let mappingSeen = false
  let pendingEmpty = false
  let sequence = false

  const applyKey = (line, index) => {
    const parsed = parseMappingKey(line)
    if (!parsed) throw conflict('Goose config.yaml 的顶层不是块状映射，安装器无法安全定位。')
    if (parsed.key === 'extensions') {
      if (!CANONICAL_EXTENSIONS.test(line)) {
        throw conflict('Goose config.yaml 的 extensions 键使用了 flow 写法、锚点或非标准键名，安装器无法安全定位。')
      }
      extensionLines.push(index)
    }
    const raw = line.slice(parsed.colon + 1)
    pendingEmpty = !raw.trim() || /^[ \t]*#/.test(raw)
    sequence = false
  }

  for (let index = 0; index < lines.length; index += 1) {
    if (data[index]) continue
    const line = lines[index]
    if (DOCUMENT_START.test(line)) continue
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    if (/^[ \t]/.test(line)) {
      if (!contentSeen) throw conflict('Goose config.yaml 的顶层不是块状映射，安装器无法安全定位。')
      pendingEmpty = false
      continue
    }
    if (!contentSeen) {
      if (NON_MAPPING_ROOT_START.test(line)) throw conflict('Goose config.yaml 的顶层使用了序列、流式或显式节点写法，安装器无法安全定位。')
      contentSeen = true
      mappingSeen = true
      applyKey(line, index)
      continue
    }
    if (sequence) {
      if (SEQUENCE_ITEM.test(line)) continue
      sequence = false
    }
    if (pendingEmpty && SEQUENCE_ITEM.test(line)) {
      pendingEmpty = false
      sequence = true
      continue
    }
    if (NON_MAPPING_ROOT_START.test(line)) throw conflict('Goose config.yaml 的顶层使用了序列、流式或显式节点写法，安装器无法安全定位。')
    mappingSeen = true
    applyKey(line, index)
  }
  if (contentSeen && !mappingSeen) throw conflict('Goose config.yaml 的顶层不是块状映射，安装器无法安全定位。')
  return extensionLines
}

/** Any sibling-depth line naming our entry, including non-canonical YAML spellings. */
function managedLookalike(line) {
  const trimmed = line.trimStart()
  if (!trimmed.includes(SERVER_NAME)) return false
  return /^[&*!?-]/.test(trimmed) || MANAGED_KEY.test(trimmed)
}

/** Indent of the next non-blank, non-comment line, or undefined at section end. */
function nextContentIndent(lines, start, end) {
  for (let index = start; index < end; index += 1) {
    const line = lines[index]
    const trimmed = line.trimStart()
    if (!trimmed || trimmed.startsWith('#')) continue
    return /^ */.exec(line)[0].length
  }
  return undefined
}

/**
 * Locate the single top-level extensions section and, inside it, our managed
 * key. Only shapes proven safe are patched: reserved keys must use their
 * canonical raw spelling at the expected indent, and ambiguous structures are
 * conflicts rather than guesses.
 */
function locate(body) {
  const lines = body.split('\n')
  const { data } = scanDocumentStructure(lines)
  const extensionLines = assertBlockMappingRoot(lines, data)
  if (extensionLines.length > 1) throw conflict('Goose config.yaml 里有多个顶层 extensions 键，安装器无法安全定位。')
  if (!extensionLines.length) return { lines, section: undefined, header: undefined }

  const start = extensionLines[0] + 1
  let end = lines.length
  for (let index = start; index < lines.length; index += 1) {
    // Column-0 comments belong to the section, so a second key after them is still seen.
    if (!data[index] && /^\S/.test(lines[index]) && !lines[index].startsWith('#')) {
      end = index
      break
    }
  }
  let firstContent
  for (let index = start; index < end; index += 1) {
    if (data[index]) continue
    const line = lines[index]
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    firstContent = line
    break
  }
  if (firstContent) {
    const content = firstContent.trim()
    if (/^[\[{&*]/.test(content)) {
      throw conflict('Goose config.yaml 的 extensions 使用了 flow 写法或锚点，安装器无法安全定位。')
    }
    if (content.startsWith('-') || content.startsWith('?')) {
      throw conflict('Goose config.yaml 的 extensions 使用了序列或复杂键，安装器无法安全定位。')
    }
    if (!parseMappingKey(content)) {
      throw conflict('Goose config.yaml 的 extensions 不是块状映射，安装器无法安全定位。')
    }
    // A sibling must sit at exactly two spaces; other indents make our insertion invalid YAML.
    if (indentOf(firstContent) !== 2) {
      throw conflict('Goose config.yaml 的 extensions 子项缩进不是 2 空格，安装器无法安全插入条目。')
    }
  }

  const headers = []
  for (let index = start; index < end; index += 1) {
    if (data[index]) continue
    const line = lines[index]
    const trimmed = line.trimStart()
    if (!trimmed || trimmed.startsWith('#')) continue
    const indent = indentOf(line)
    // Nested values mentioning the server name cannot collide with our sibling key.
    if (indent > 2) continue
    // Anchors, aliases, tags and explicit keys can hide any name at sibling depth.
    if (SECTION_SPECIAL.test(trimmed)) {
      throw conflict('Goose config.yaml 的 extensions 使用了锚点、别名、标签或显式键，安装器无法安全定位。')
    }
    const parsed = parseMappingKey(trimmed)
    if (parsed?.key !== SERVER_NAME && !managedLookalike(line)) continue
    if (indent !== 2 || !CANONICAL_HEADER.test(line)) {
      throw conflict('Goose config.yaml 里的 modcrafting-fabric 条目使用了 flow 写法、锚点、标签或非标准写法，安装器无法安全定位。')
    }
    headers.push(index)
  }
  if (headers.length > 1) throw conflict('Goose config.yaml 里重复出现 modcrafting-fabric 条目，安装器无法安全定位。')
  if (!headers.length) return { lines, section: { start, end }, header: undefined }

  const header = headers[0]
  let blockEnd = header + 1
  while (blockEnd < end) {
    if (data[blockEnd]) {
      blockEnd += 1
      continue
    }
    const line = lines[blockEnd]
    const trimmed = line.trimStart()
    if (!trimmed) {
      const nextIndent = nextContentIndent(lines, blockEnd + 1, end)
      if (nextIndent !== undefined && nextIndent !== 0 && nextIndent !== 2) {
        throw conflict('modcrafting-fabric 块内出现空白行，安装器无法安全定位。')
      }
      break
    }
    const indent = /^ */.exec(line)[0].length
    if (trimmed.startsWith('#')) {
      // The block cannot absorb a comment without risking its deletion on remove.
      if (indent !== 0) throw conflict('modcrafting-fabric 块内包含缩进注释，安装器无法安全定位。')
      const nextIndent = nextContentIndent(lines, blockEnd + 1, end)
      if (nextIndent !== undefined && nextIndent !== 0 && nextIndent !== 2) {
        throw conflict('modcrafting-fabric 块内包含缩进内容，安装器无法安全定位。')
      }
      break
    }
    if (indent >= 4) {
      blockEnd += 1
      continue
    }
    if (indent === 2) break
    if (indent === 0) break
    throw conflict(`modcrafting-fabric 块内出现 ${indent} 空格缩进，安装器无法安全定位。`)
  }
  return { lines, section: { start, end }, header, blockEnd, comment: CANONICAL_HEADER.exec(lines[header])[1] ?? '' }
}

export function gooseHasExtension(text) {
  const { body } = normalize(text)
  const located = locate(body)
  return Boolean(located.section && located.header !== undefined)
}

export function upsertGooseExtension(text, values) {
  const { bom, eol, body } = normalize(text)
  const located = locate(body)
  const rendered = block(values).split('\n')
  let next
  if (!located.section) {
    const base = body.replace(/\n+$/, '')
    next = `${base ? `${base}\n` : ''}extensions:\n${block(values)}\n`
  } else {
    const lines = [...located.lines]
    if (located.header === undefined) {
      let insertAt = located.section.end
      if (insertAt === lines.length && lines.length > 0 && lines[lines.length - 1] === '') {
        insertAt = lines.length - 1
      }
      lines.splice(insertAt, 0, ...rendered)
    } else {
      lines.splice(
        located.header,
        located.blockEnd - located.header,
        ...block(values, located.comment).split('\n')
      )
    }
    next = lines.join('\n')
    if (body.endsWith('\n') && !next.endsWith('\n')) next += '\n'
  }
  return restore(next, bom, eol)
}

export function removeGooseExtension(text) {
  const { bom, eol, body } = normalize(text)
  const located = locate(body)
  if (!located.section || located.header === undefined) return text
  const lines = [...located.lines]
  lines.splice(located.header, located.blockEnd - located.header)
  return restore(lines.join('\n'), bom, eol)
}
