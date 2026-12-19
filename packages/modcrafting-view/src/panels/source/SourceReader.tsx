import type { ReactNode } from 'react'
import type { SourceReadResult } from '../../../../modcrafting-core/src/source/read.ts'

const KEYWORDS = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const',
  'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float',
  'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'native',
  'new', 'package', 'private', 'protected', 'public', 'record', 'return', 'short', 'static',
  'strictfp', 'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try',
  'var', 'void', 'volatile', 'while', 'sealed', 'permits', 'yield', 'true', 'false', 'null'
])

type TokenTone = 'plain' | 'keyword' | 'string' | 'comment' | 'annotation' | 'number' | 'type'
interface JavaToken { text: string; tone: TokenTone }

/** A deliberately small, non-executing highlighter. React renders every token as text. */
function highlightJavaLine(line: string, inBlockComment: boolean): { tokens: JavaToken[]; blockComment: boolean } {
  const tokens: JavaToken[] = []
  let block = inBlockComment
  let i = 0
  const push = (text: string, tone: TokenTone) => { if (text) tokens.push({ text, tone }) }
  while (i < line.length) {
    if (block) {
      const end = line.indexOf('*/', i)
      if (end < 0) { push(line.slice(i), 'comment'); i = line.length; break }
      push(line.slice(i, end + 2), 'comment')
      i = end + 2
      block = false
      continue
    }
    if (line.startsWith('//', i)) { push(line.slice(i), 'comment'); break }
    if (line.startsWith('/*', i)) {
      const end = line.indexOf('*/', i + 2)
      if (end < 0) { push(line.slice(i), 'comment'); block = true; i = line.length }
      else { push(line.slice(i, end + 2), 'comment'); i = end + 2 }
      continue
    }
    const char = line[i]
    if (char === '"' || char === "'") {
      let j = i + 1
      while (j < line.length) {
        if (line[j] === '\\') { j += 2; continue }
        if (line[j] === char) { j += 1; break }
        j += 1
      }
      push(line.slice(i, j), 'string')
      i = j
      continue
    }
    if (char === '@' && /[A-Za-z_$]/.test(line[i + 1] || '')) {
      let j = i + 2
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) j += 1
      push(line.slice(i, j), 'annotation')
      i = j
      continue
    }
    if (/[A-Za-z_$]/.test(char)) {
      let j = i + 1
      while (j < line.length && /[A-Za-z0-9_$]/.test(line[j])) j += 1
      const word = line.slice(i, j)
      const tone: TokenTone = KEYWORDS.has(word) ? 'keyword' : /^[A-Z]/.test(word) ? 'type' : 'plain'
      push(word, tone)
      i = j
      continue
    }
    if (/[0-9]/.test(char)) {
      let j = i + 1
      while (j < line.length && /[0-9A-Fa-fxX._]/.test(line[j])) j += 1
      push(line.slice(i, j), 'number')
      i = j
      continue
    }
    let j = i + 1
    while (j < line.length) {
      const next = line[j]
      if (/[A-Za-z0-9_$@'"0-9]/.test(next)) break
      if (line.startsWith('//', j) || line.startsWith('/*', j)) break
      j += 1
    }
    push(line.slice(i, j), 'plain')
    i = j
  }
  return { tokens, blockComment: block }
}

function renderTokens(tokens: JavaToken[]): ReactNode[] {
  return tokens.map((token, index) => (
    token.tone === 'plain'
      ? token.text
      : <span key={index} className={`java-${token.tone}`}>{token.text}</span>
  ))
}

interface SourceReaderProps {
  source: SourceReadResult
  /** When set, members become jump buttons (used by direct class browsing). */
  onMember?: (member: NonNullable<SourceReadResult['members']>[number]) => void
  hideMembers?: boolean
}

/**
 * A spotlight rather than a full IDE: the resolved span is bright, a few
 * lines of surrounding source stay visible but dimmed, and long ranges are
 * clipped by the server with an explicit note.
 */
export function SourceReader({ source, onMember, hideMembers }: SourceReaderProps) {
  const lines = source.code.split('\n')
  let blockComment = false
  const renderedLines = lines.map((line, index) => {
    const number = source.visible.startLine + index
    const highlighted = number >= source.span.startLine && number <= source.span.endLine
    const parsed = highlightJavaLine(line, blockComment)
    blockComment = parsed.blockComment
    return (
      <div
        key={number}
        className={`source-line ${highlighted ? 'is-focused' : 'is-context'}${number === source.span.startLine ? ' is-focus-start' : ''}`}
        data-line={number}
      >
        <span className="source-ln" aria-hidden="true">{number}</span>
        <code className="source-code-line">{renderTokens(parsed.tokens)}{line.length === 0 ? ' ' : null}</code>
      </div>
    )
  })

  const memberCount = source.members?.length ?? 0

  return (
    <figure className={`source-reader${source.kind === 'mod' ? ' is-mod' : ''}`}>
      <figcaption className="source-reader-head">
        <div className="source-reader-ident">
          <span className={`source-kind-pill kind-${source.kind}`}>{source.kind === 'vanilla' ? '原版源码' : '模组源码'}</span>
          <strong>{source.sourceLabel}</strong>
        </div>
        <div className="source-reader-meta">
          {source.member && <code className="source-symbol-pill">{source.member}{source.occurrence && source.occurrence > 1 ? ` #${source.occurrence}` : ''}</code>}
          <span>第 {source.span.startLine}–{source.span.endLine} 行</span>
          {source.truncated && <span className="source-truncated-pill" title={`文件共有 ${source.fileLineCount} 行`}>这里只展示了片段</span>}
        </div>
      </figcaption>

      {!hideMembers && onMember && memberCount > 0 && (
        <details className="source-member-jump">
          <summary>跳到这个类里的其他成员（{memberCount}）</summary>
          <div className="source-member-list">
            {source.members?.slice(0, 36).map((member, index) => (
              <button
                key={`${member.name}-${member.occurrence}-${index}`}
                type="button"
                title={member.signature}
                onClick={() => onMember(member)}
              >
                <span>{member.kind === 'constructor' ? '构造' : '方法'}</span>
                <strong>{member.name}{member.occurrence > 1 ? ` #${member.occurrence}` : ''}</strong>
                <small>L{member.startLine}–{member.endLine}</small>
              </button>
            ))}
          </div>
        </details>
      )}

      <div className="source-code" role="region" aria-label={`${source.sourceLabel} 第 ${source.span.startLine} 到 ${source.span.endLine} 行`} tabIndex={0}>
        {renderedLines}
      </div>
      {source.truncated && (
        <div className="source-reader-foot">
          当前显示第 {source.visible.startLine}–{source.visible.endLine} 行，完整文件共 {source.fileLineCount} 行。
        </div>
      )}
    </figure>
  )
}
