import { useEffect, useState, type FormEvent } from 'react'
import type { FabricProject } from '../../modcrafting-core/src/contracts.ts'
import { action, initialProject } from './client.ts'
import { NativeTextureStudio } from './panels/studio/NativeTextureStudio.tsx'

/** Standalone texture-only workbench. It talks only to the texture entry's project and texture actions. */
export function TextureApp() {
  const remembered = (() => { try { return localStorage.getItem('modcrafting-texture-project') || '' } catch { return '' } })()
  const [pathInput, setPathInput] = useState(initialProject || remembered)
  const [project, setProject] = useState<FabricProject>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function openProject(target = pathInput) {
    const cleaned = target.trim()
    if (!cleaned) return
    setBusy(true); setError(''); setNotice('')
    try {
      const value = await action<{ project: FabricProject }>({ operation: 'project', projectPath: cleaned })
      setProject(value.project)
      if (value.project.valid) {
        setPathInput(value.project.path)
        try { localStorage.setItem('modcrafting-texture-project', value.project.path) } catch { /* storage may be unavailable */ }
        setNotice(`已打开 ${value.project.modId || value.project.path}，只会写入该工程的贴图目录。`)
      } else {
        setNotice('这个目录还不是可编辑的 Fabric 工程；请选择包含 fabric.mod.json 的模组工程。')
      }
    } catch (cause) {
      setProject(undefined)
      setError(String(cause))
    } finally { setBusy(false) }
  }

  useEffect(() => { if (pathInput) void openProject(pathInput) }, [])

  const submit = (event: FormEvent) => { event.preventDefault(); void openProject() }

  return (
    <div className="texture-only-shell">
      <header className="texture-only-header">
        <div className="brand"><span className="brand-mark">M</span><div><strong>ModCrafting · 贴图工作台</strong><span>只编辑工程贴图，不修改代码、配方、模型和物品定义</span></div></div>
        <form className="texture-only-form" onSubmit={submit}>
          <input aria-label="Fabric 工程目录" value={pathInput} disabled={busy} placeholder="Fabric 模组工程目录" onChange={(event) => setPathInput(event.target.value)} />
          <button type="submit" disabled={busy || !pathInput.trim()}>{busy ? '打开中…' : '打开工程'}</button>
        </form>
      </header>
      {error && <div className="callout bad texture-only-message" role="alert">{error}<button type="button" onClick={() => setError('')}>收起</button></div>}
      {notice && <div className="callout ok texture-only-message" role="status">{notice}</div>}
      <main className="texture-only-main">
        {project?.valid
          ? <NativeTextureStudio
              key={project.path}
              projectPath={project.path}
              modId={project.modId!}
              disabled={false}
              audio={false}
              contentBinding={false}
            />
          : <section className="studio-card texture-only-empty">
              <h2>选择一个 Fabric 模组工程</h2>
              <p className="muted">在上方输入工程目录并点击「打开工程」，或从 Agent 返回的贴图工作台链接进入。</p>
              <p className="muted">这里只提供贴图编辑和 AI 图生像素；保存会检查 revision，并且只写入 <code>assets/&lt;modid&gt;/textures/</code>。</p>
            </section>}
      </main>
    </div>
  )
}
