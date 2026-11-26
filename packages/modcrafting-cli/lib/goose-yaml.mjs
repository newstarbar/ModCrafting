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
/** Any line whose YAML key normalises to `extensions`, however it is spelled. */
const EXTENSIONS_KEY = /^(?:"extensions"|'extensions'|extensions)[ \t]*:/
/** Any line whose YAML key normalises to our server name. */
const MANAGED_KEY = /^(?:"modcrafting-fabric"|'modcrafting-fabric'|modcrafting-fabric)[ \t]*:/
/** A single leading YAML document start marker. */
const DOCUMENT_START = /^---(?:[ \t]+#.*)?[ \t]*$/
/** Column-0 forms that cannot begin a block-mapping document. */
const INVALID_ROOT_START = /^[\[\]{&*!?%>|@`,:-]/
/** A column-0 block-mapping key, quoted or plain. */
const BLOCK_MAPPING_KEY = /^(?:"[^"]*"|'[^']*'|[^:\s][^:]*?):(?:[ \t]|$)/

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

/**
 * Refuse documents whose root is not a plain block mapping. Appending an
 * extensions block to a sequence, flow node or multi-document file would
 * create invalid YAML, so those shapes are conflicts even before locating keys.
 */
function assertBlockMappingRoot(lines) {
  let documentStart = false
  let contentSeen = false
  let mappingSeen = false
  for (const line of lines) {
    if (!line.trim() || line.trimStart().startsWith('#')) continue
    if (/^\.\.\.(?:[ \t]|$)/.test(line)) throw conflict('Goose config.yaml 包含文档结束标记，安装器无法安全定位。')
    if (DOCUMENT_START.test(line)) {
      if (documentStart || contentSeen) throw conflict('Goose config.yaml 包含多个文档或位于内容之后的 --- 标记，安装器无法安全定位。')
      documentStart = true
      continue
    }
    if (/^[ \t]/.test(line)) {
      if (!contentSeen) throw conflict('Goose config.yaml 的顶层不是块状映射，安装器无法安全定位。')
      contentSeen = true
      continue
    }
    contentSeen = true
    if (INVALID_ROOT_START.test(line)) throw conflict('Goose config.yaml 的顶层使用了序列、流式或显式节点写法，安装器无法安全定位。')
    if (!BLOCK_MAPPING_KEY.test(line)) throw conflict('Goose config.yaml 的顶层不是块状映射，安装器无法安全定位。')
    mappingSeen = true
  }
  if (contentSeen && !mappingSeen) throw conflict('Goose config.yaml 的顶层不是块状映射，安装器无法安全定位。')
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
 * key. Every non-canonical but legal YAML spelling is a conflict rather than a
 * guess, so a patch can never duplicate a key or orphan children.
 */
function locate(body) {
  const lines = body.split('\n')
  assertBlockMappingRoot(lines)
  const extensionLines = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const trimmed = line.trimStart()
    if (!trimmed || trimmed.startsWith('#')) continue
    if (!EXTENSIONS_KEY.test(trimmed)) continue
    if (/^ */.exec(line)[0].length !== 0 || !CANONICAL_EXTENSIONS.test(line)) {
      throw conflict('Goose config.yaml 的 extensions 键使用了 flow 写法、锚点或非标准键名，安装器无法安全定位。')
    }
    extensionLines.push(index)
  }
  if (extensionLines.length > 1) throw conflict('Goose config.yaml 里有多个顶层 extensions 键，安装器无法安全定位。')
  if (!extensionLines.length) return { lines, section: undefined, header: undefined }

  const start = extensionLines[0] + 1
  let end = lines.length
  for (let index = start; index < lines.length; index += 1) {
    // Column-0 comments belong to the section, so a second key after them is still seen.
    if (/^\S/.test(lines[index]) && !lines[index].startsWith('#')) {
      end = index
      break
    }
  }
  const firstContent = lines.slice(start, end).find((line) => line.trim() && !line.trimStart().startsWith('#'))
  if (firstContent) {
    const content = firstContent.trim()
    if (/^[\[{&*]/.test(content)) {
      throw conflict('Goose config.yaml 的 extensions 使用了 flow 写法或锚点，安装器无法安全定位。')
    }
    if (content.startsWith('-') || content.startsWith('?')) {
      throw conflict('Goose config.yaml 的 extensions 使用了序列或复杂键，安装器无法安全定位。')
    }
    // A sibling must sit at exactly two spaces; other indents make our insertion invalid YAML.
    if (/^ */.exec(firstContent)[0].length !== 2) {
      throw conflict('Goose config.yaml 的 extensions 子项缩进不是 2 空格，安装器无法安全插入条目。')
    }
  }

  const headers = []
  for (let index = start; index < end; index += 1) {
    const line = lines[index]
    const trimmed = line.trimStart()
    if (!trimmed || trimmed.startsWith('#')) continue
    const indent = /^ */.exec(line)[0].length
    // Nested values mentioning the server name cannot collide with our sibling key.
    if (indent > 2) continue
    if (!managedLookalike(line)) continue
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
      lines.splice(located.section.end, 0, ...rendered)
    } else {
      lines.splice(
        located.header,
        located.blockEnd - located.header,
        ...block(values, located.comment).split('\n')
      )
    }
    next = lines.join('\n')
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
