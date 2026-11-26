/** Minimal Goose config.yaml patcher. Refuses anything it cannot safely locate. */
import { CliError, EXIT } from './args.mjs'
import { detectEol, stripBom } from './fsx.mjs'

const SERVER_NAME = 'modcrafting-fabric'
const HEADER = `  ${SERVER_NAME}:`
const BOM = String.fromCharCode(0xfeff)
/** A top-level `extensions:` key is only safe when it has no inline value. */
const EXTENSIONS_LINE = /^extensions:[ \t]*(#[^\n]*)?$/
/** Our managed key sits at two spaces; only its trailing comment is kept. */
const HEADER_LINE = /^ {2}modcrafting-fabric:[ \t]*(#[^\n]*)?$/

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
  return [
    `${HEADER}${comment ? ` ${comment}` : ''}`,
    '    type: stdio',
    `    cmd: ${yamlString(values.node)}`,
    '    args:',
    `      - ${yamlString(values.script)}`,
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
 * key. Anything ambiguous (flow style, anchors, duplicate keys) is a conflict.
 */
function locate(body) {
  const lines = body.split('\n')
  const extensionLines = []
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].startsWith('extensions:')) continue
    if (!EXTENSIONS_LINE.test(lines[index])) {
      throw conflict('Goose config.yaml 的 extensions 行使用了 flow 写法或锚点，安装器无法安全定位。')
    }
    extensionLines.push(index)
  }
  if (extensionLines.length > 1) throw conflict('Goose config.yaml 里有多个顶层 extensions 键，安装器无法安全定位。')
  if (!extensionLines.length) return { lines, section: undefined, header: undefined }

  const start = extensionLines[0] + 1
  let end = lines.length
  for (let index = start; index < lines.length; index += 1) {
    if (/^\S/.test(lines[index])) {
      end = index
      break
    }
  }
  const headers = []
  for (let index = start; index < end; index += 1) {
    if (!lines[index].startsWith(`  ${SERVER_NAME}:`)) continue
    if (!HEADER_LINE.test(lines[index])) {
      throw conflict('Goose config.yaml 里的 modcrafting-fabric 条目使用了 flow 写法或锚点，安装器无法安全定位。')
    }
    headers.push(index)
  }
  if (headers.length > 1) throw conflict('Goose config.yaml 里重复出现 modcrafting-fabric 条目，安装器无法安全定位。')
  if (!headers.length) return { lines, section: { start, end }, header: undefined }
  const header = headers[0]
  let blockEnd = header + 1
  // Child lines are indented four spaces; a blank line or a sibling ends the block.
  while (blockEnd < end && /^ {4}/.test(lines[blockEnd])) blockEnd += 1
  return { lines, section: { start, end }, header, blockEnd, comment: HEADER_LINE.exec(lines[header])[1] ?? '' }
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
