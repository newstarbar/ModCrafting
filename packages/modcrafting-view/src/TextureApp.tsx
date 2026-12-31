import { MODCRAFTING_LOGO_DATA_URL } from './brand-logo.ts'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { FabricProject } from '../../modcrafting-core/src/contracts.ts'
import { action, initialProject } from './client.ts'
import { IconMoon, IconSun } from './Icon.tsx'
import { NativeTextureStudio } from './panels/studio/NativeTextureStudio.tsx'
import { PanelBoundary } from './shell/PanelHost.tsx'
import { formatUiError, isAbortError, safeLocalGet, safeLocalSet } from './ui-utils.ts'

/** Standalone texture-only workbench. It talks only to the texture entry's project and texture actions. */
export function TextureApp() {
  const remembered = safeLocalGet('modcrafting-texture-project')
  const [pathInput, setPathInput] = useState(initialProject || remembered)
  const [project, setProject] = useState<FabricProject>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [theme, setTheme] = useState<'dark' | 'light'>(() => safeLocalGet('modcrafting-theme') === 'light' ? 'light' : 'dark')
  const openSeqRef = useRef(0)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    safeLocalSet('modcrafting-theme', theme)
  }, [theme])

  async function openProject(target = pathInput) {
    const cleaned = target.trim()
    if (!cleaned) return
    const seq = ++openSeqRef.current
    setBusy(true); setError(''); setNotice('')
    try {
      const value = await action<{ project: FabricProject }>({ operation: 'project', projectPath: cleaned })
      if (seq !== openSeqRef.current) return
      setProject(value.project)
      if (value.project.valid) {
        setPathInput(value.project.path)
        safeLocalSet('modcrafting-texture-project', value.project.path)
        setNotice(`已打开 ${value.project.modId || value.project.path}，只会写入该工程的贴图目录。`)
      } else {
        setNotice('这个目录还不是可编辑的 Fabric 工程；请选择包含 fabric.mod.json 的模组工程。')
      }
    } catch (cause) {
      if (seq !== openSeqRef.current || isAbortError(cause)) return
      setProject(undefined)
      setError(formatUiError(cause))
    } finally {
      if (seq === openSeqRef.current) setBusy(false)
    }
  }

  useEffect(() => { if (pathInput) void openProject(pathInput) }, [])

  const submit = (event: FormEvent) => { event.preventDefault(); void openProject() }

  return (
    <div className="texture-only-shell">
      <header className="texture-only-header workbench-topbar">
        <div className="brand"><span className="brand-mark brand-logo" aria-hidden="true"><img src={MODCRAFTING_LOGO_DATA_URL} alt="" /></span><div><strong>ModCrafting · 贴图工作台</strong><span>只编辑工程贴图，不修改代码、配方、模型和物品定义</span></div></div>
        <div className="row wrap">
          <form className="texture-only-form" onSubmit={submit}>
            <input aria-label="Fabric 工程目录" value={pathInput} disabled={busy} placeholder="Fabric 模组工程目录" onChange={(event) => setPathInput(event.target.value)} />
            <button type="submit" disabled={busy || !pathInput.trim()}>{busy ? '打开中…' : '打开工程'}</button>
          </form>
          <button
            type="button"
            className="icon-btn"
            aria-label={theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
            title={theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
            onClick={() => setTheme((prev) => prev === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? <IconSun size="sm" /> : <IconMoon size="sm" />}
          </button>
        </div>
      </header>
      {error && <div className="callout bad texture-only-message" role="alert"><span>{error}</span><button type="button" onClick={() => setError('')}>收起</button></div>}
      {notice && <div className="callout ok texture-only-message" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice('')}>收起</button></div>}
      <main className="texture-only-main">
        {project?.valid
          ? <PanelBoundary key={project.path} title="贴图工作台">
              <NativeTextureStudio
                key={project.path}
                projectPath={project.path}
                modId={project.modId!}
                disabled={false}
                audio={false}
                contentBinding={false}
              />
            </PanelBoundary>
          : <section className="studio-card texture-only-empty">
              <h2>选择一个 Fabric 模组工程</h2>
              <p className="muted">在上方输入工程目录并点击「打开工程」，或从 Agent 返回的贴图工作台链接进入。</p>
              <p className="muted">这里只提供贴图编辑和 AI 图生像素；保存会检查 revision，并且只写入 <code>assets/&lt;modid&gt;/textures/</code>。</p>
            </section>}
      </main>
    </div>
  )
}
