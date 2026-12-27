import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconSearch, IconX } from '../Icon.tsx'

export interface CommandPaletteItem {
  id: string
  group: string
  label: string
  description?: string
  keywords?: string
  badge?: string
  icon?: ReactNode
  disabled?: boolean
  onSelect: () => void
}

/**
 * Accessible Cmd/Ctrl+K command palette for fast panel navigation and common
 * workbench actions, with fuzzy filtering, arrow navigation, and Tab focus trap.
 */
export function CommandPalette({
  open,
  items,
  onClose
}: {
  open: boolean
  items: readonly CommandPaletteItem[]
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const [selectedIndex, setSelectedIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    const tokens = q.split(/\s+/).filter(Boolean)
    return items.filter((item) => {
      const hay = `${item.label} ${item.group} ${item.description ?? ''} ${item.keywords ?? ''} ${item.id}`.toLowerCase()
      return tokens.every((token) => hay.includes(token))
    })
  }, [items, query])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setSelectedIndex(0)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => {
      cancelAnimationFrame(frame)
      document.body.style.overflow = prevOverflow
    }
  }, [open])

  useEffect(() => {
    setSelectedIndex((prev) => {
      if (filtered.length === 0) return 0
      return Math.min(prev, filtered.length - 1)
    })
  }, [filtered.length])

  useEffect(() => {
    if (!open) return
    const activeEl = listRef.current?.querySelector<HTMLElement>('[data-selected="true"]')
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [open, selectedIndex])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        if (filtered.length > 0) setSelectedIndex((idx) => (idx + 1) % filtered.length)
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        if (filtered.length > 0) setSelectedIndex((idx) => (idx - 1 + filtered.length) % filtered.length)
        return
      }
      if (event.key === 'Enter') {
        const picked = filtered[selectedIndex]
        if (picked && !picked.disabled) {
          event.preventDefault()
          onClose()
          picked.onSelect()
        }
        return
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
          'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ))
        if (focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, filtered, selectedIndex, onClose])

  if (!open) return null

  return createPortal(
    <div
      className="cmd-palette-overlay"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="快速命令与面板跳转"
        className="cmd-palette-dialog"
      >
        <div className="cmd-palette-search">
          <IconSearch size="sm" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            aria-label="搜索面板或命令"
            placeholder="搜索面板、功能或会话（例如：贴图、模型、编译、主题）…"
            onChange={(event) => { setQuery(event.target.value); setSelectedIndex(0) }}
          />
          <kbd className="cmd-kbd">Esc</kbd>
          <button type="button" className="icon-btn" aria-label="关闭命令面板" onClick={onClose}>
            <IconX size="sm" />
          </button>
        </div>

        <div ref={listRef} className="cmd-palette-list" role="listbox" aria-label="匹配结果">
          {filtered.length === 0 ? (
            <div className="cmd-palette-empty">未找到匹配「{query}」的面板或操作。</div>
          ) : (
            filtered.map((item, index) => {
              const isSelected = index === selectedIndex
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-selected={isSelected ? 'true' : undefined}
                  disabled={item.disabled}
                  className={`cmd-palette-item${isSelected ? ' selected' : ''}`}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onClick={() => {
                    if (item.disabled) return
                    onClose()
                    item.onSelect()
                  }}
                >
                  <span className="cmd-item-icon" aria-hidden>{item.icon}</span>
                  <span className="cmd-item-body">
                    <span className="cmd-item-title">
                      <strong>{item.label}</strong>
                      <span className="cmd-item-group">{item.group}</span>
                      {item.badge && <span className="pill">{item.badge}</span>}
                    </span>
                    {item.description && <small className="cmd-item-desc">{item.description}</small>}
                  </span>
                </button>
              )
            })
          )}
        </div>

        <div className="cmd-palette-foot">
          <span><kbd className="cmd-kbd">↑</kbd><kbd className="cmd-kbd">↓</kbd> 选择</span>
          <span><kbd className="cmd-kbd">Enter</kbd> 执行</span>
          <span><kbd className="cmd-kbd">Ctrl/⌘ K</kbd> 随时唤起</span>
        </div>
      </div>
    </div>,
    document.body
  )
}
