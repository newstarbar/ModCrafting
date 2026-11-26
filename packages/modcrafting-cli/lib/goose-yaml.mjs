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
 * Locate the single top-level extensions section and, inside it, our managed
 * key. Every non-canonical but legal YAML spelling is a conflict rather than a
 * guess, so a patch can never duplicate a key or orphan children.
 */
function locate(body) {
  const lines = body.split('\n')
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
    if (!MANAGED_KEY.test(trimmed)) continue
    if (/^ */.exec(line)[0].length !== 2 || !CANONICAL_HEADER.test(line)) {
      throw conflict('Goose config.yaml 里的 modcrafting-fabric 条目使用了 flow 写法、锚点或非标准写法，安装器无法安全定位。')
    }
    headers.push(index)
  }
  if (headers.length > 1) throw conflict('Goose config.yaml 里重复出现 modcrafting-fabric 条目，安装器无法安全定位。')
  if (!headers.length) return { lines, section: { start, end }, header: undefined }

  const header = headers[0]
  let blockEnd = header + 1
  while (blockEnd < end) {
    const line = lines[blockEnd]
    if (/^[ \t]*$/.test(line)) {
      let next = blockEnd + 1
      while (next < end && /^[ \t]*$/.test(lines[next])) next += 1
      if (next < end && /^ {4}/.test(lines[next])) {
        throw conflict('modcrafting-fabric 块内出现空白行，安装器无法安全定位。')
      }
      break
    }
    const indent = /^ */.exec(line)[0].length
    if (indent >= 4) {
      blockEnd += 1
      continue
    }
    if (indent === 2) {
      // A two-space comment could belong to the block or to the next sibling.
      if (/^ {2}#/.test(line)) throw conflict('modcrafting-fabric 块后的两空格注释归属不明，安装器无法安全定位。')
      break
    }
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
