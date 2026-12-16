import { useEffect, useState } from 'react'
import type { CoreEnvironmentStatus, FabricProject, JobSnapshot } from '../../../../modcrafting-core/src/contracts.ts'
import type { ModProjectIndex } from '../../../../modcrafting-core/src/project-index.ts'
import type { BuildDiagnostic } from '../../../../modcrafting-core/src/api-intel/diagnostics-parser.ts'
import type { PanelId } from '../../../../modcrafting-core/src/panels.ts'
import { action } from '../../client.ts'
import { IconAlert, IconBox, IconCheck, IconCode, IconFileText, IconFolder, IconGrid, IconPalette, IconRefresh, IconSend, IconShieldCheck, IconWrench } from '../../Icon.tsx'

interface ValidationResult {
  ok: boolean
  checks: Record<string, boolean>
  diagnostics: Array<{ level: 'error' | 'warning'; code: string; path: string; message: string }>
}

const REG_KIND_LABELS: Record<string, string> = {
  item: '物品',
  block: '方块',
  block_entity: '方块实体',
  entity: '生物实体',
  screen: '界面',
  creative_tab: '创造标签',
  effect: '状态效果',
  enchantment: '附魔'
}

export function MissionOverviewPanel({
  path,
  setPath,
  project,
  environment,
  disabled,
  jobs,
  projectRevision,
  onOpen,
  onPrepare,
  onQuickBuild,
  onNavigate,
  onFeedbackSent
}: {
  path: string
  setPath: (v: string) => void
  project?: FabricProject
  environment?: CoreEnvironmentStatus
  disabled: boolean
  jobs: JobSnapshot[]
  projectRevision?: string
  onOpen: () => void
  onPrepare: () => void
  onQuickBuild: (task: string) => void
  onNavigate: (panel: PanelId) => void
  onFeedbackSent?: (message: string) => void
}) {
  const [scan, setScan] = useState<ModProjectIndex>()
  const [plan, setPlan] = useState<{ userPlan?: string; agentPlan?: string }>()
  const [validation, setValidation] = useState<ValidationResult>()
  const [planNote, setPlanNote] = useState('')
  const [busy, setBusy] = useState('')
  const [statusMsg, setStatusMsg] = useState('')

  useEffect(() => {
    if (!project?.path || !project.valid) {
      setScan(undefined); setPlan(undefined); setValidation(undefined)
      return
    }
    let active = true
    void (async () => {
      try {
        const [scanRes, planRes] = await Promise.all([
          action<{ index: ModProjectIndex }>({ operation: 'scan', projectPath: project.path }),
          action<{ userPlan?: string; agentPlan?: string }>({ operation: 'plan_read', projectPath: project.path })
        ])
        if (!active) return
        setScan(scanRes.index)
        setPlan({ userPlan: planRes.userPlan, agentPlan: planRes.agentPlan })
      } catch { /* non-fatal on empty dir */ }
    })()
    return () => { active = false }
  }, [project?.path, project?.valid, projectRevision])

  async function runValidate() {
    if (!project?.path) return
    setBusy('体检中…')
    try {
      const res = await action<ValidationResult>({ operation: 'validate', projectPath: project.path })
      setValidation(res)
    } finally { setBusy('') }
  }

  async function submitPlanFeedback(kind: 'plan_approved' | 'plan_comment') {
    const summary = kind === 'plan_approved'
      ? '用户已在工作台批准当前开发规划，可以开始按里程碑落地实现。'
      : planNote.trim()
    if (!summary) return
    setBusy('发送给 AI…')
    try {
      await action({ operation: 'feedback_add', kind, panel: 'overview', targetPath: '.modcrafting/plan.md', summary, ...(planNote.trim() ? { detail: planNote.trim() } : {}) })
      setPlanNote('')
      setStatusMsg(kind === 'plan_approved' ? '已批准规划并推送到 AI 待处理队列。' : '已将规划修改建议发送给 AI。')
      onFeedbackSent?.(summary)
    } finally { setBusy('') }
  }

  const latestBuild = [...jobs].reverse().find((j) => j.kind === 'build')
  const buildDiagnostics = (Array.isArray(latestBuild?.result?.diagnostics) ? latestBuild.result.diagnostics : []) as BuildDiagnostic[]
  const requiredJdk = environment?.java.requiredMajor ?? environment?.target.javaTarget ?? 21

  return (
    <div className="studio-stack">
      {/* Project loader & quick controls */}
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h2>工程与环境总览</h2>
            <p className="muted">Code-First 源码直连：AI 自由编写 Java 逻辑，工作台实时扫描全部注册项、原生资源与构建诊断。</p>
          </div>
          {project?.valid && (
            <div className="row">
              <button disabled={disabled || Boolean(busy)} onClick={() => void runValidate()}><IconShieldCheck size="sm" />一键体检</button>
              <button className="primary" disabled={disabled} onClick={() => onQuickBuild('compileJava')}><IconWrench size="sm" />快速编译</button>
            </div>
          )}
        </div>
        <div className="row wrap">
          <input className="grow" value={path} onChange={(e) => setPath(e.target.value)} placeholder="工程绝对路径（例如 D:\mods\star_forge）" />
          <button className="primary" disabled={disabled || !path.trim()} onClick={onOpen}><IconFolder size="sm" />打开工程</button>
          <button disabled={disabled} onClick={onPrepare}><IconRefresh size="sm" />准备离线资料</button>
        </div>

        <div className="kpi-grid">
          <div className="kpi-tile">
            <span>模组标识</span>
            <strong>{project?.modId || '未加载'}</strong>
            <small>{project?.valid ? `${(project.loader ?? 'fabric').toUpperCase()} · MC ${project.minecraftVersion || '?'}` : '等待 AI 建工程或手动打开'}</small>
          </div>
          <div className="kpi-tile">
            <span>映射体系</span>
            <strong>{scan?.mapping === 'mojmap' ? 'Mojmap (官方)' : scan?.mapping === 'yarn' ? 'Yarn' : project?.mapping || '—'}</strong>
            <small>{scan ? `${scan.javaFiles.length} 个 Java 源文件` : '自动识别 build.gradle'}</small>
          </div>
          <div className="kpi-tile">
            <span>系统 JDK {requiredJdk}+</span>
            <strong className={environment?.java.ok ? 'tone-ok' : 'tone-bad'}>{environment ? (environment.java.ok ? '就绪' : '需配置') : '未检查'}</strong>
            <small>{environment?.java.version || environment?.java.error || '打开工程后自动检测'}</small>
          </div>
          <div className="kpi-tile">
            <span>资产概览</span>
            <strong>{scan ? `${scan.registrations.length} 对象 · ${scan.assets.textures.length} 贴图` : '—'}</strong>
            <small>{scan ? `${scan.assets.models.length} 模型 · ${scan.data.recipes.length} 配方` : '零只读锁，实时刷新'}</small>
          </div>
        </div>
        {project && !project.valid && project.errors.length > 0 && (
          <div className="callout warn"><IconAlert size="sm" /><span>{project.errors.join('；')}（如果是全新空目录，等 AI 创建脚手架后会自动解锁全部面板）</span></div>
        )}
        {statusMsg && <div className="callout ok"><IconCheck size="sm" /><span>{statusMsg}</span></div>}
      </section>

      {/* Structured Build Diagnostics (if any) */}
      {latestBuild && (buildDiagnostics.length > 0 || latestBuild.status === 'failed' || latestBuild.status === 'running') && (
        <section className="studio-card">
          <div className="studio-card-head">
            <h3>最新构建诊断 · {latestBuild.status === 'running' ? '编译中…' : latestBuild.status === 'completed' ? '编译通过' : '编译失败'}</h3>
            <button onClick={() => onNavigate('build')}>查看完整日志流</button>
          </div>
          {buildDiagnostics.length > 0 ? (
            <div className="diag-list">
              {buildDiagnostics.slice(0, 12).map((d, idx) => (
                <div key={idx} className={`diag-item diag-${d.severity}`}>
                  <div className="diag-top">
                    <span className={`pill pill-${d.severity === 'error' ? 'bad' : 'warn'}`}>{d.category}</span>
                    {d.file && <code>{d.file}{d.line ? `:${d.line}` : ''}</code>}
                  </div>
                  <p>{d.message}</p>
                  {d.hint && <p className="diag-hint">建议：{d.hint}</p>}
                </div>
              ))}
            </div>
          ) : (
            <pre className="live-log">{latestBuild.output.slice(-14).join('\n') || '等待 Gradle 输出…'}</pre>
          )}
        </section>
      )}

      {/* Validation Checklist */}
      {validation && (
        <section className="studio-card">
          <div className="studio-card-head">
            <h3>静态体检结果</h3>
            <span className={`pill ${validation.ok ? 'pill-ok' : 'pill-bad'}`}>{validation.ok ? '全部通过' : `发现 ${validation.diagnostics.length} 项问题`}</span>
          </div>
          {validation.diagnostics.length === 0 ? (
            <p className="tone-ok">元数据、Java 入口/Mixin 类、1.21.4 物品模型定义、贴图、Blockstate 与配方全部健康。</p>
          ) : (
            <div className="diag-list">
              {validation.diagnostics.map((item, idx) => (
                <div key={idx} className={`diag-item diag-${item.level}`}>
                  <div className="diag-top">
                    <span className={`pill pill-${item.level === 'error' ? 'bad' : 'warn'}`}>{item.code}</span>
                    <code>{item.path}</code>
                  </div>
                  <p>{item.message}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Live Plan Viewer & Human Approval */}
      {plan?.userPlan && (
        <section className="studio-card">
          <div className="studio-card-head">
            <div>
              <h3><IconFileText size="sm" /> 开发规划（.modcrafting/plan.md）</h3>
              <p className="muted">审阅 AI 输出的方案后，可直接点击批准或附带修改意见回传给 AI。</p>
            </div>
            <button className="primary" disabled={disabled || Boolean(busy)} onClick={() => void submitPlanFeedback('plan_approved')}><IconCheck size="sm" />批准规划</button>
          </div>
          <pre className="plan-preview">{plan.userPlan}</pre>
          <div className="row wrap">
            <input className="grow" value={planNote} onChange={(e) => setPlanNote(e.target.value)} placeholder="对规划有修改意见？写在这里直接发给 AI…" />
            <button disabled={disabled || !planNote.trim() || Boolean(busy)} onClick={() => void submitPlanFeedback('plan_comment')}><IconSend size="sm" />发送批注</button>
          </div>
        </section>
      )}

      {/* Real Scanned Mod Content Registry Grid */}
      {scan && (
        <section className="studio-card">
          <div className="studio-card-head">
            <div>
              <h3><IconCode size="sm" /> 模组真实注册内容（自动扫描 Java 源码）</h3>
              <p className="muted">全部手写与脚手架注册的物品/方块/实体自动呈现，点击卡片直达对应原生资产编辑器。</p>
            </div>
            {scan.langCoverage.missingZhCnKeys.length > 0 && (
              <button onClick={() => onNavigate('recipe')}>
                <IconAlert size="sm" />缺 {scan.langCoverage.missingZhCnKeys.length} 条中文翻译
              </button>
            )}
          </div>
          {scan.registrations.length === 0 ? (
            <p className="muted">尚未在 Java 源码中扫描到物品或方块注册。让 AI 在 <code>ModItems.java</code> / <code>ModBlocks.java</code> 注册后会自动实时出现。</p>
          ) : (
            <div className="registry-grid">
              {scan.registrations.map((reg) => (
                <article key={`${reg.kind}:${reg.id}`} className="registry-card">
                  <div className="row between">
                    <span className="pill">{REG_KIND_LABELS[reg.kind] || reg.kind}</span>
                    <code>:{reg.line}</code>
                  </div>
                  <strong>{reg.name}</strong>
                  <small className="muted" title={reg.sourceFile}>{reg.sourceFile.split('/').slice(-2).join('/')}</small>
                  <div className="asset-pills">
                    <button className={reg.linkedAssets.textures.length ? 'chip-ok' : 'chip-warn'} onClick={() => onNavigate('textures')}><IconPalette size="xs" />{reg.linkedAssets.textures.length ? '贴图' : '补贴图'}</button>
                    <button className={reg.linkedAssets.models.length ? 'chip-ok' : 'chip-warn'} onClick={() => onNavigate('model')}><IconBox size="xs" />{reg.linkedAssets.models.length ? '3D模型' : '补模型'}</button>
                    <button className={!reg.linkedAssets.missingZhCn ? 'chip-ok' : 'chip-warn'} onClick={() => onNavigate('recipe')}><IconGrid size="xs" />{reg.linkedAssets.missingZhCn ? '补译名' : '译名✓'}</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
