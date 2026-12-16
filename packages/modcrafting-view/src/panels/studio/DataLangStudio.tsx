import { useEffect, useState } from 'react'
import { action } from '../../client.ts'
import { RecipeEditor } from '../../RecipeEditor.tsx'
import { IconCheck, IconGrid, IconLanguages, IconRefresh } from '../../Icon.tsx'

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
  projectRevision
}: {
  projectPath: string
  modId: string
  disabled: boolean
  projectRevision?: string
}) {
  const [tab, setTab] = useState<'recipe' | 'lang'>('recipe')
  const [rows, setRows] = useState<LangRow[]>([])
  const [revisions, setRevisions] = useState<{ zh_cn: string | null; en_us: string | null }>({ zh_cn: null, en_us: null })
  const [newKey, setNewKey] = useState('')
  const [filter, setFilter] = useState('')
  const [dirty, setDirty] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  async function loadLang() {
    setError(''); setStatus('')
    try {
      const res = await action<{ keys: LangRow[]; revisions: { zh_cn: string | null; en_us: string | null } }>({
        operation: 'native_lang_read',
        projectPath
      })
      setRows(res.keys)
      setRevisions(res.revisions)
      setDirty(false)
    } catch (e) { setError(String(e)) }
  }

  useEffect(() => {
    if (tab === 'lang') void loadLang()
  }, [tab, projectPath, projectRevision])

  function updateCell(key: string, field: 'zh_cn' | 'en_us', value: string) {
    setRows((prev) => prev.map((r) => r.key === key ? { ...r, [field]: value, ...(field === 'zh_cn' ? { missingZhCn: !value.trim() } : { missingEnUs: !value.trim() }) } : r))
    setDirty(true)
  }

  function addKey() {
    const clean = newKey.trim()
    if (!clean || rows.some((r) => r.key === clean)) return
    setRows((prev) => [{ key: clean, zh_cn: '', en_us: '', missingZhCn: true, missingEnUs: true }, ...prev])
    setNewKey('')
    setDirty(true)
  }

  async function saveLang() {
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
    } catch (e) { setError(String(e)); setStatus('') }
  }

  const missingCount = rows.filter((r) => r.missingZhCn || r.missingEnUs).length
  const visible = filter.trim()
    ? rows.filter((r) => `${r.key} ${r.zh_cn} ${r.en_us}`.toLowerCase().includes(filter.trim().toLowerCase()))
    : rows

  return (
    <div className="studio-stack">
      <div className="studio-tabs">
        <button className={tab === 'recipe' ? 'active' : ''} onClick={() => setTab('recipe')}><IconGrid size="sm" />合成与烧炼配方工坊</button>
        <button className={tab === 'lang' ? 'active' : ''} onClick={() => setTab('lang')}><IconLanguages size="sm" />中英语言对照表 {missingCount > 0 ? `(缺 ${missingCount})` : ''}</button>
      </div>

      {tab === 'recipe' ? (
        <RecipeEditor projectPath={projectPath} modId={modId} revision={projectRevision} />
      ) : (
        <section className="studio-card">
          <div className="studio-card-head">
            <div>
              <h3>中英双语翻译矩阵（zh_cn.json / en_us.json）</h3>
              <p className="muted">自动对比 Java 源码注册项，标红缺失的物品/方块/创造标签翻译键。</p>
            </div>
            <div className="row">
              <button onClick={() => void loadLang()}><IconRefresh size="sm" />刷新</button>
              <button className="primary" disabled={disabled || !dirty} onClick={() => void saveLang()}><IconCheck size="sm" />{dirty ? '保存双语文件' : '已同步'}</button>
            </div>
          </div>

          <div className="row wrap">
            <input className="grow" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="筛选翻译键或译文…" />
            <input value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="新增键（如 item.mod.sword）" />
            <button disabled={!newKey.trim()} onClick={addKey}>添加键</button>
          </div>

          {error && <div className="callout bad">{error}</div>}
          {status && <div className="callout ok">{status}</div>}

          <div className="lang-table-wrap">
            <table className="studio-table">
              <thead>
                <tr><th>翻译键 (Key)</th><th>简体中文 (zh_cn)</th><th>English (en_us)</th></tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.key} className={row.missingZhCn || row.missingEnUs ? 'row-warn' : ''}>
                    <td><code>{row.key}</code></td>
                    <td><input value={row.zh_cn} placeholder={row.missingZhCn ? '⚠ 缺少中文译名' : ''} onChange={(e) => updateCell(row.key, 'zh_cn', e.target.value)} /></td>
                    <td><input value={row.en_us} placeholder={row.missingEnUs ? '⚠ Missing English' : ''} onChange={(e) => updateCell(row.key, 'en_us', e.target.value)} /></td>
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr><td colSpan={3} className="muted">暂无翻译条目，可在上方新增或让 AI 注册物品后自动同步。</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
