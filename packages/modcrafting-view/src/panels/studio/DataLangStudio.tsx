import { useEffect, useRef, useState } from 'react'
import { action } from '../../client.ts'
import { RecipeEditor } from '../../RecipeEditor.tsx'
import { IconCheck, IconGrid, IconLanguages, IconRefresh, IconTrash } from '../../Icon.tsx'
import { formatUiError, isAbortError } from '../../ui-utils.ts'

interface LangRow {
  key: string
  zh_cn: string
  en_us: string
  missingZhCn: boolean
  missingEnUs: boolean
}

export function DataLangStudio({
  projectPath,
  modId,
  disabled,
  projectRevision,
  initialSubTab,
  onDirtyChange
}: {
  projectPath: string
  modId: string
  disabled: boolean
  projectRevision?: string
  initialSubTab?: string
  onDirtyChange?: (dirty: boolean) => void
}) {
  const [tab, setTab] = useState<'recipe' | 'lang'>(() => initialSubTab === 'lang' ? 'lang' : 'recipe')
  const [autoPicked, setAutoPicked] = useState(Boolean(initialSubTab))
  const [rows, setRows] = useState<LangRow[]>([])
  const [revisions, setRevisions] = useState<{ zh_cn: string | null; en_us: string | null }>({ zh_cn: null, en_us: null })
  const [newKey, setNewKey] = useState('')
  const [filter, setFilter] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const loadSeqRef = useRef(0)
  const saveRef = useRef<() => void>(() => {})

  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => { onDirtyChange?.(false) }
  }, [dirty, onDirtyChange])

  useEffect(() => {
    if (initialSubTab === 'lang' || initialSubTab === 'recipe') {
      setTab(initialSubTab)
      setAutoPicked(true)
    }
  }, [initialSubTab])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  useEffect(() => {
    if (tab !== 'lang') return
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        saveRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tab])

  async function loadLang(force = false) {
    if (!force && dirty) return
    const seq = ++loadSeqRef.current
    setError(''); setStatus('')
    try {
      const res = await action<{ keys: LangRow[]; revisions: { zh_cn: string | null; en_us: string | null } }>({
        operation: 'native_lang_read',
        projectPath
      })
      if (seq !== loadSeqRef.current) return
      setRows(res.keys)
      setRevisions(res.revisions)
      setDirty(false)
      if (!autoPicked && res.keys.length > 0) {
        try {
          const recipeList = await action<{ recipes?: unknown[] }>({ operation: 'recipe', request: { action: 'list', projectPath } })
          if (seq === loadSeqRef.current && !recipeList.recipes?.length) setTab('lang')
        } catch { /* keep current */ }
        if (seq === loadSeqRef.current) setAutoPicked(true)
      }
    } catch (e) {
      if (seq === loadSeqRef.current && !isAbortError(e)) setError(formatUiError(e))
    }
  }

  useEffect(() => { void loadLang(false) }, [projectPath, projectRevision])

  function updateCell(key: string, field: 'zh_cn' | 'en_us', value: string) {
    setRows((prev) => prev.map((r) => r.key === key ? { ...r, [field]: value, ...(field === 'zh_cn' ? { missingZhCn: !value.trim() } : { missingEnUs: !value.trim() }) } : r))
    setDirty(true)
  }

  function addKey() {
    if (disabled) return
    const clean = newKey.trim()
    if (!clean || rows.some((r) => r.key === clean)) return
    setRows((prev) => [{ key: clean, zh_cn: '', en_us: '', missingZhCn: true, missingEnUs: true }, ...prev])
    setNewKey('')
    setDirty(true)
  }

  function removeKey(key: string) {
    if (disabled) return
    setRows((prev) => prev.filter((r) => r.key !== key))
    setDirty(true)
  }

  async function saveLang() {
    if (disabled || !dirty) return
    setError(''); setStatus('保存中…')
    try {
      const zh_cn: Record<string, string> = {}
      const en_us: Record<string, string> = {}
      for (const r of rows) {
        if (r.zh_cn.trim()) zh_cn[r.key] = r.zh_cn
        if (r.en_us.trim()) en_us[r.key] = r.en_us
      }
      const res = await action<{ revisions: { zh_cn: string | null; en_us: string | null } }>({
        operation: 'native_lang_save',
        projectPath,
        zh_cn,
        en_us,
        expectedRevisions: revisions
      })
      setRevisions(res.revisions)
      setDirty(false)
      setStatus('已保存 zh_cn.json 与 en_us.json（已自动同步到 AI 协作队列）')
    } catch (e) {
      if (!isAbortError(e)) setError(formatUiError(e))
      setStatus('')
    }
  }
  saveRef.current = () => { void saveLang() }

  const missingCount = rows.filter((r) => r.missingZhCn || r.missingEnUs).length
  const visible = rows.filter((r) => {
    if (onlyMissing && !r.missingZhCn && !r.missingEnUs) return false
    if (filter.trim() && !`${r.key} ${r.zh_cn} ${r.en_us}`.toLowerCase().includes(filter.trim().toLowerCase())) return false
    return true
  })

  return (
    <div className="studio-stack">
      <div className="studio-tabs">
        <button type="button" className={tab === 'lang' ? 'active' : ''} onClick={() => setTab('lang')}>
          <IconLanguages size="sm" />中英语言对照表 ({rows.length}){missingCount > 0 ? ` · 缺 ${missingCount}` : ''}{dirty ? ' •' : ''}
        </button>
        <button type="button" className={tab === 'recipe' ? 'active' : ''} onClick={() => setTab('recipe')}>
          <IconGrid size="sm" />合成与烧炼配方工坊
        </button>
      </div>

      {tab === 'recipe' ? (
        <RecipeEditor projectPath={projectPath} modId={modId} revision={projectRevision} readOnly={disabled} />
      ) : (
        <section className="studio-card">
          <div className="studio-card-head">
            <div>
              <h3>中英双语翻译矩阵（zh_cn.json / en_us.json）</h3>
              <p className="muted">自动对比 Java 注册项与快捷键/字幕键，标黄缺失条目，支持快速筛选与安全修订保存。</p>
            </div>
            <div className="row wrap">
              <button type="button" className={onlyMissing ? 'primary' : ''} onClick={() => setOnlyMissing((v) => !v)}>仅看缺失 ({missingCount})</button>
              <button type="button" onClick={() => { if (!dirty || window.confirm('放弃未保存翻译并重新读取？')) void loadLang(true) }}><IconRefresh size="sm" />刷新</button>
              <button type="button" className="primary" disabled={disabled || !dirty} onClick={() => void saveLang()}><IconCheck size="sm" />{dirty ? '保存双语文件 (Ctrl/⌘+S)' : '已同步'}</button>
            </div>
          </div>

          <div className="row wrap">
            <input className="grow" aria-label="筛选翻译键或译文" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="筛选翻译键或译文…" />
            <input aria-label="新增翻译键" value={newKey} disabled={disabled} onChange={(e) => setNewKey(e.target.value)} placeholder="新增键（如 key.mod.action）" style={{ maxWidth: 260 }} onKeyDown={(e) => { if (e.key === 'Enter') addKey() }} />
            <button type="button" disabled={disabled || !newKey.trim()} onClick={addKey}>添加键</button>
          </div>

          {error && <div className="callout bad" role="alert">{error}</div>}
          {status && <div className="callout ok" role="status">{status}</div>}

          <div className="lang-table-wrap">
            <table className="studio-table">
              <thead>
                <tr><th>翻译键 (Key)</th><th>简体中文 (zh_cn)</th><th>English (en_us)</th><th style={{ width: 48 }}>操作</th></tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.key} className={row.missingZhCn || row.missingEnUs ? 'row-warn' : ''}>
                    <td><code>{row.key}</code></td>
                    <td><input aria-label={`${row.key} 简体中文`} value={row.zh_cn} disabled={disabled} placeholder={row.missingZhCn ? '⚠ 缺少中文译名' : ''} onChange={(e) => updateCell(row.key, 'zh_cn', e.target.value)} /></td>
                    <td><input aria-label={`${row.key} English`} value={row.en_us} disabled={disabled} placeholder={row.missingEnUs ? '⚠ Missing English' : ''} onChange={(e) => updateCell(row.key, 'en_us', e.target.value)} /></td>
                    <td>
                      {!disabled && (
                        <button type="button" className="icon-btn-tiny" aria-label={`移除翻译键 ${row.key}`} title="移除此翻译键" onClick={() => removeKey(row.key)}><IconTrash size="xs" /></button>
                      )}
                    </td>
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr><td colSpan={4} className="muted">暂无匹配的翻译条目。</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
