import type { ReactNode } from 'react'
import { IconMessage } from '../Icon.tsx'

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let rest = text
  let key = 0
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\))/
  while (rest.length > 0) {
    const match = pattern.exec(rest)
    if (!match) {
      nodes.push(rest)
      break
    }
    if (match.index > 0) nodes.push(rest.slice(0, match.index))
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(<strong key={key++}>{token.slice(2, -2)}</strong>)
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(<code key={key++}>{token.slice(1, -1)}</code>)
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(<em key={key++}>{token.slice(1, -1)}</em>)
    } else if (match[2] && match[3]) {
      nodes.push(<a key={key++} href={match[3]} target="_blank" rel="noreferrer">{match[2]}</a>)
    } else {
      nodes.push(token)
    }
    rest = rest.slice(match.index + token.length)
  }
  return nodes
}

function slugHeading(title: string, idx: number): string {
  const base = title
    .toLowerCase()
    .replace(/[`*_~[\]()]/g, '')
    .replace(/[^\p{L}\p{N}\s-]+/gu, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 48)
  return base ? `${base}-${idx}` : `section-${idx}`
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((cell) => cell.trim())
}

function isTableSeparator(line: string): boolean {
  const cells = splitTableRow(line)
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

/**
 * Lightweight, zero-dependency, XSS-safe Markdown renderer for Plan Studio
 * and documentation previews. Supports headings (with section comment hooks),
 * GFM tables, fenced code blocks, interactive task checkboxes, lists, and blockquotes.
 */
export function MarkdownView({
  markdown,
  onCommentSection,
  onToggleCheckbox,
  commentCounts
}: {
  markdown: string
  onCommentSection?: (section: { id: string; title: string }) => void
  onToggleCheckbox?: (lineNumber: number) => void
  commentCounts?: Record<string, number>
}) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  let headingCounter = 0

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i += 1; continue }

    // Fenced code block
    const fence = /^\s*```([A-Za-z0-9_-]*)/.exec(line)
    if (fence) {
      const lang = fence[1] || ''
      const buf: string[] = []
      i += 1
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        buf.push(lines[i])
        i += 1
      }
      i += 1
      blocks.push(
        <div className="md-code-wrap" key={`code-${i}`}>
          {lang && <span className="md-code-lang">{lang}</span>}
          <pre className="md-code"><code>{buf.join('\n')}</code></pre>
        </div>
      )
      continue
    }

    // Horizontal rule
    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      blocks.push(<hr className="md-hr" key={`hr-${i}`} />)
      i += 1
      continue
    }

    // Headings
    const heading = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line)
    if (heading) {
      headingCounter += 1
      const level = heading[1].length
      const title = heading[2].trim()
      const id = slugHeading(title, headingCounter)
      const count = commentCounts?.[id] ?? 0
      const Tag = (`h${level}` as 'h1' | 'h2' | 'h3' | 'h4')
      blocks.push(
        <div className={`md-heading md-h${level}`} id={`plan-sec-${id}`} key={`h-${i}`}>
          <Tag>{renderInline(title)}</Tag>
          {onCommentSection && (
            <button
              type="button"
              className={`md-sec-comment${count > 0 ? ' has-comments' : ''}`}
              title={`针对“${title}”发表批注`}
              onClick={() => onCommentSection({ id, title })}
            >
              <IconMessage size="xs" />
              {count > 0 ? `${count} 条批注` : '批注'}
            </button>
          )}
        </div>
      )
      i += 1
      continue
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''))
        i += 1
      }
      blocks.push(
        <blockquote className="md-quote" key={`q-${i}`}>
          {quoteLines.map((q, idx) => <p key={idx}>{renderInline(q)}</p>)}
        </blockquote>
      )
      continue
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]))
        i += 1
      }
      blocks.push(
        <div className="md-table-wrap" key={`tbl-${i}`}>
          <table className="studio-table md-table">
            <thead>
              <tr>{headers.map((h, idx) => <th key={idx}>{renderInline(h)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={rIdx}>
                  {headers.map((_, cIdx) => <td key={cIdx}>{renderInline(row[cIdx] ?? '')}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }

    // Unordered or checklist list
    if (/^\s*[-*]\s+/.test(line)) {
      const items: Array<{ lineNo: number; checked?: boolean; text: string }> = []
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const check = /^\s*[-*]\s+\[([ xX])\]\s+(.+)$/.exec(lines[i])
        if (check) {
          items.push({ lineNo: i + 1, checked: check[1].toLowerCase() === 'x', text: check[2] })
        } else {
          items.push({ lineNo: i + 1, text: lines[i].replace(/^\s*[-*]\s+/, '') })
        }
        i += 1
      }
      blocks.push(
        <ul className="md-list" key={`ul-${i}`}>
          {items.map((item) => (
            <li key={item.lineNo} className={item.checked !== undefined ? 'md-check-item' : undefined}>
              {item.checked !== undefined ? (
                <label className="md-check-label">
                  <input
                    type="checkbox"
                    checked={item.checked}
                    disabled={!onToggleCheckbox}
                    onChange={() => onToggleCheckbox?.(item.lineNo)}
                  />
                  <span className={item.checked ? 'md-checked-text' : undefined}>{renderInline(item.text)}</span>
                </label>
              ) : renderInline(item.text)}
            </li>
          ))}
        </ul>
      )
      continue
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''))
        i += 1
      }
      blocks.push(
        <ol className="md-list" key={`ol-${i}`}>
          {items.map((text, idx) => <li key={idx}>{renderInline(text)}</li>)}
        </ol>
      )
      continue
    }

    // Paragraph (join contiguous plain lines)
    const para: string[] = []
    while (
      i < lines.length
      && lines[i].trim()
      && !/^(#{1,4})\s+/.test(lines[i])
      && !/^\s*```/.test(lines[i])
      && !/^\s*>\s?/.test(lines[i])
      && !/^\s*[-*]\s+/.test(lines[i])
      && !/^\s*\d+\.\s+/.test(lines[i])
      && !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      para.push(lines[i].trim())
      i += 1
    }
    blocks.push(<p className="md-p" key={`p-${i}`}>{renderInline(para.join(' '))}</p>)
  }

  return <div className="md-body">{blocks}</div>
}
