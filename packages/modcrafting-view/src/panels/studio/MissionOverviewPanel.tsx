import { useEffect, useState } from 'react'
import type { CoreEnvironmentStatus, FabricProject, JobSnapshot } from '../../../../modcrafting-core/src/contracts.ts'
import type { ModProjectIndex } from '../../../../modcrafting-core/src/project-index.ts'
import type { PlanWorkspaceState } from '../../../../modcrafting-core/src/plan-workspace.ts'
import type { BuildDiagnostic } from '../../../../modcrafting-core/src/api-intel/diagnostics-parser.ts'
import type { PanelId } from '../../../../modcrafting-core/src/panels.ts'
import { action, mediaUrl } from '../../client.ts'
import { IconAlert, IconBox, IconCamera, IconCheck, IconClipboard, IconCode, IconFolder, IconGrid, IconLayers, IconPalette, IconRefresh, IconShieldCheck, IconVolume, IconWrench } from '../../Icon.tsx'
import { formatUiError, isAbortError } from '../../ui-utils.ts'

interface ValidationResult {
  ok: boolean
  checks: Record<string, boolean>
  diagnostics: Array<{ level: 'error' | 'warning'; code: string; path: string; message: string }>
}

const REG_KIND_LABELS: Record<string, string> = {
  item: '物品', block: '方块', block_entity: '方块实体', entity: '生物实体',
  screen: '界面', creative_tab: '创造标签', effect: '状态效果', enchantment: '附魔'
}

const ARCHETYPE_LABELS: Record<string, { label: string; desc: string }> = {
  client_visual: { label: '客户端视觉 / 演出模组', desc: '基于纯客户端渲染、Mixin、界面叠层、贴图与原创音频驱动。' },
  mixin_system: { label: 'Mixin 系统 / 机制模组', desc: '通过 Mixin 钩子与自定义 Java 逻辑扩展游戏底层行为。' },
  content: { label: '内容玩法模组', desc: '包含自定义物品、方块、3D 模型与配方等玩法内容。' },
  hybrid: { label: '复合架构模组', desc: '同时包含自定义注册内容与 Mixin/客户端视觉系统。' },
  empty: { label: '待初始化工作区', desc: '可先进入「规划」确认方案，再由 AI 创建脚手架或整合包。' }
}

export function MissionOverviewPanel({
  path,
  setPath,
  project,
  environment,
  disabled,
  jobs,
  projectRevision,
  planRevision,
  onOpen,
  onPrepare,
  onQuickBuild,
  onNavigate
}: {
  path: string
  setPath: (v: string) => void
  project?: FabricProject
  environment?: CoreEnvironmentStatus
  disabled: boolean
  jobs: JobSnapshot[]
  projectRevision?: string
  planRevision?: string
  onOpen: () => void
  onPrepare: () => void
  onQuickBuild: (task: string) => void
  onNavigate: (panel: PanelId, opts?: { subTab?: string; assetId?: string }) => void
}) {
  const [scan, setScan] = useState<ModProjectIndex>()
  const [planState, setPlanState] = useState<PlanWorkspaceState>()
  const [validation, setValidation] = useState<ValidationResult>()
  const [validateError, setValidateError] = useState('')
  const [busy, setBusy] = useState('')

  const activeDir = project?.path || path.trim()

  useEffect(() => {
    if (!activeDir) { setScan(undefined); setPlanState(undefined); setValidation(undefined); setValidateError(''); return }
    let active = true
    void (async () => {
      try {
        const planRes = await action<PlanWorkspaceState>({ operation: 'plan_read', projectPath: activeDir })
        if (active) setPlanState(planRes)
      } catch { if (active) setPlanState(undefined) }
      if (project?.valid) {
        try {
          const scanRes = await action<{ index: ModProjectIndex }>({ operation: 'scan', projectPath: project.path })
          if (active) setScan(scanRes.index)
        } catch { if (active) setScan(undefined) }
      } else {
        setScan(undefined)
      }
    })()
    return () => { active = false }
  }, [activeDir, project?.path, project?.valid, projectRevision, planRevision])

  async function runValidate() {
    if (!project?.path) return
    setBusy('体检中…'); setValidateError('')
    try {
      const res = await action<ValidationResult>({ operation: 'validate', projectPath: project.path })
      setValidation(res)
    } catch (cause) {
      if (!isAbortError(cause)) setValidateError(formatUiError(cause))
    } finally { setBusy('') }
  }

  const latestBuild = [...jobs].reverse().find((j) => j.kind === 'build')
  const buildDiagnostics = (Array.isArray(latestBuild?.result?.diagnostics) ? latestBuild.result.diagnostics : []) as BuildDiagnostic[]
  const requiredJdk = environment?.java.requiredMajor ?? environment?.target.javaTarget ?? 21
  const archInfo = ARCHETYPE_LABELS[scan?.archetype ?? 'empty']
  const planPct = planState && planState.stats.totalMilestones > 0
    ? Math.round((planState.stats.completedMilestones / planState.stats.totalMilestones) * 100)
    : 0

  return (
    <div className="studio-stack">
      {/* Compact Hero + Project Path Loader */}
      <section className="studio-card">
        <div className="studio-card-head">
          <div className="row" style={{ gap: 14 }}>
            {scan?.assets.icon && (
              <img className="mod-hero-icon" src={mediaUrl(scan.assets.icon)} alt={project?.modId || 'mod icon'} />
            )}
            <div>
              <div className="row wrap" style={{ gap: 8 }}>
                <h2>{project?.modId || 'ModCrafting 工程总览'}</h2>
                {scan && <span className="pill pill-accent">{archInfo.label}</span>}
                {scan?.environment && <span className="pill">{scan.environment === 'client' ? '纯客户端' : scan.environment === 'server' ? '纯服务端' : '双端'}</span>}
              </div>
              <p className="muted">{scan ? archInfo.desc : 'Code-First 源码直连：支持内容模组、客户端渲染/Mixin/音频模组、整合包与空目录规划。'}</p>
            </div>
          </div>
          {project?.valid && (
            <div className="row wrap">
              <button type="button" disabled={disabled || Boolean(busy)} onClick={() => void runValidate()}><IconShieldCheck size="sm" />{busy || '一键体检'}</button>
              <button type="button" className="primary" disabled={disabled} onClick={() => onQuickBuild('compileJava')}><IconWrench size="sm" />快速编译</button>
            </div>
          )}
        </div>

        <div className="row wrap">
          <input
            className="grow"
            aria-label="工程或规划目录路径"
            value={path}
            disabled={disabled}
            onChange={(e) => setPath(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !disabled && path.trim()) onOpen() }}
            placeholder="工程、整合包或规划目录绝对路径（例如 /workspace/my-mod）"
          />
          <button type="button" className="primary" disabled={disabled || !path.trim()} onClick={onOpen}><IconFolder size="sm" />打开目录</button>
          <button type="button" disabled={disabled} onClick={onPrepare}><IconRefresh size="sm" />离线知识库</button>
        </div>

        {validateError && <div className="callout bad" role="alert"><IconAlert size="sm" /><span>{validateError}</span></div>}

        <div className="kpi-grid">
          <div className="kpi-tile">
            <span>目标运行环境</span>
            <strong>{project?.valid ? `${(project.loader ?? 'fabric').toUpperCase()} ${project.minecraftVersion || '?'}` : '未加载工程'}</strong>
            <small>{scan?.mapping === 'mojmap' ? 'Mojmap (官方映射)' : scan?.mapping === 'yarn' ? 'Yarn 映射' : project?.mapping || '自动识别 build.gradle'}</small>
          </div>
          <div className="kpi-tile">
            <span>系统 JDK {requiredJdk}+</span>
            <strong className={environment?.java.ok ? 'tone-ok' : environment ? 'tone-bad' : ''}>{environment ? (environment.java.ok ? `就绪 · ${environment.java.version || requiredJdk}` : '需配置') : '检测中…'}</strong>
            <small>{environment?.java.error || environment?.java.path || '自动探测本机 JDK'}</small>
          </div>
          <div className="kpi-tile">
            <span>源码与 Mixin</span>
            <strong>{scan ? `${scan.javaFiles.length} Java · ${scan.mixins.length} Mixin` : '—'}</strong>
            <small>{scan ? `${scan.registrations.length} 注册对象 · ${scan.clientHooks.commands.length} 命令 · ${scan.clientHooks.keybindings.length} 热键` : '零只读锁，实时同步'}</small>
          </div>
          <div className="kpi-tile">
            <span>原生视觉与音频</span>
            <strong>{scan ? `${scan.assets.textures.length} 贴图 · ${scan.assets.sounds.length} 音频` : '—'}</strong>
            <small>{scan ? `${scan.assets.models.length} 3D模型 · ${scan.langCoverage.zhCnCount} 译名 · ${scan.docsScreenshots.length} 截图` : '支持全目录原生资产'}</small>
          </div>
        </div>

        {project && !project.valid && project.errors.length > 0 && (
          <div className="callout warn"><IconAlert size="sm" /><span>当前目录还不是已初始化的模组工程（{project.errors.join('；')}）。你可以直接进入「规划」制定方案，或切换左侧「整合包」模式。</span></div>
        )}
      </section>

      {/* Compact Plan Summary Card (replaces the old raw <pre> dump!) */}
      {planState && (planState.hasUserPlan || planState.hasAgentPlan) && (
        <section className="studio-card plan-summary-card">
          <div className="studio-card-head" style={{ marginBottom: 8 }}>
            <div className="row wrap" style={{ gap: 10 }}>
              <h3><IconClipboard size="sm" /> 开发规划状态</h3>
              <span className={`pill ${planState.meta.status === 'approved' || planState.meta.status === 'completed' ? 'pill-ok' : 'pill-accent'}`}>{planState.meta.status}</span>
              {planState.stats.openComments > 0 && <span className="pill pill-warn">{planState.stats.openComments} 条待处理批注</span>}
            </div>
            <button type="button" className="primary" onClick={() => onNavigate('plan')}>打开交互式规划台 →</button>
          </div>
          <div className="row between" style={{ gap: 16 }}>
            <div className="grow">
              <div className="row between" style={{ marginBottom: 4 }}>
                <small className="muted">里程碑完成进度</small>
                <small><strong>{planState.stats.completedMilestones} / {planState.stats.totalMilestones}</strong> ({planPct}%)</small>
              </div>
              <div className="progress-track"><div className="progress-fill" style={{ width: `${planPct}%` }} /></div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {planState.hasUserPlan && <span className="pill">plan.md ({planState.sections.user.length} 节)</span>}
              {planState.hasAgentPlan && <span className="pill">plan.agent.md ({planState.sections.agent.length} 节)</span>}
            </div>
          </div>
        </section>
      )}

      {/* Structured Build Diagnostics */}
      {latestBuild && (buildDiagnostics.length > 0 || latestBuild.status === 'failed' || latestBuild.status === 'running') && (
        <section className="studio-card">
          <div className="studio-card-head">
            <h3>最新构建 · {latestBuild.status === 'running' ? '编译中…' : latestBuild.status === 'completed' ? '编译通过' : '编译失败'}</h3>
            <button type="button" onClick={() => onNavigate('build')}>查看完整构建日志 →</button>
          </div>
          {buildDiagnostics.length > 0 ? (
            <div className="diag-list">
              {buildDiagnostics.slice(0, 8).map((d, idx) => (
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
            <pre className="live-log">{latestBuild.output.slice(-12).join('\n') || '等待 Gradle 输出…'}</pre>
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
            <p className="tone-ok"><IconCheck size="sm" /> 元数据、Java 入口/Mixin 注解、音频引用、模型/贴图与配方全部健康。</p>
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

      {/* Archetype-Aware Architecture: Mixins & Client Hooks (for cinematic/client/mixin mods like epic-intro!) */}
      {scan && (scan.mixins.length > 0 || scan.clientHooks.commands.length > 0 || scan.clientHooks.keybindings.length > 0) && (
        <section className="studio-card">
          <div className="studio-card-head">
            <div>
              <h3><IconLayers size="sm" /> Mixin 注入与客户端系统架构</h3>
              <p className="muted">自动解析 <code>*.mixins.json</code> 与 Java 源码中的目标类、注入点、客户端命令与快捷键。</p>
            </div>
            <div className="row wrap">
              {scan.clientHooks.commands.map((cmd) => <span key={cmd} className="pill pill-accent">命令 {cmd}</span>)}
              {scan.clientHooks.keybindings.map((kb) => <span key={kb} className="pill">热键 {kb}</span>)}
            </div>
          </div>

          {scan.mixins.length > 0 && (
            <div className="registry-grid">
              {scan.mixins.map((mx) => (
                <article key={mx.fqcn} className="registry-card">
                  <div className="row between">
                    <span className="pill pill-accent">{mx.side} Mixin</span>
                    <small className="muted">{mx.config}</small>
                  </div>
                  <strong>{mx.className}</strong>
                  <small className="muted">目标：{mx.targets.length ? mx.targets.join(', ') : '未检测到 @Mixin'}</small>
                  {mx.hooks.length > 0 && (
                    <div className="asset-pills">
                      {mx.hooks.slice(0, 4).map((h, i) => <code key={i} className="hook-chip">{h}</code>)}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Native Visual Assets, Audio & Screenshots Strip (great for epic-intro AND content mods!) */}
      {scan && (scan.assets.textures.length > 0 || scan.assets.sounds.length > 0 || scan.docsScreenshots.length > 0) && (
        <section className="studio-card">
          <div className="studio-card-head">
            <div>
              <h3><IconPalette size="sm" /> 原生视觉、音频与成片预览</h3>
              <p className="muted">点击任意卡片直达对应的像素画板、音频试听台或报告视觉画廊。</p>
            </div>
            <div className="row wrap">
              {scan.assets.textures.length > 0 && <button type="button" onClick={() => onNavigate('textures', { subTab: 'native' })}><IconPalette size="xs" />贴图 ({scan.assets.textures.length})</button>}
              {scan.assets.sounds.length > 0 && <button type="button" onClick={() => onNavigate('textures', { subTab: 'audio' })}><IconVolume size="xs" />音频 ({scan.assets.sounds.length})</button>}
              {scan.langCoverage.zhCnCount > 0 && <button type="button" onClick={() => onNavigate('recipe', { subTab: 'lang' })}><IconGrid size="xs" />双语表 ({scan.langCoverage.zhCnCount})</button>}
              {scan.docsScreenshots.length > 0 && <button type="button" onClick={() => onNavigate('reports')}><IconCamera size="xs" />成片截图 ({scan.docsScreenshots.length})</button>}
            </div>
          </div>

          {scan.docsScreenshots.length > 0 && (
            <div className="overview-shot-strip">
              {scan.docsScreenshots.slice(0, 4).map((rel) => (
                <button key={rel} type="button" className="overview-shot-card" onClick={() => onNavigate('reports')}>
                  <img src={mediaUrl(rel)} alt={rel} loading="lazy" />
                  <small>{rel.split('/').at(-1)}</small>
                </button>
              ))}
            </div>
          )}

          {scan.assets.textures.length > 0 && (
            <div className="overview-tex-strip" style={{ marginTop: scan.docsScreenshots.length > 0 ? 12 : 0 }}>
              {scan.assets.textures.slice(0, 8).map((t) => {
                const name = t.id.includes(':') ? t.id.split(':', 2)[1] : t.id
                return (
                  <button key={t.id} type="button" className="overview-tex-chip" onClick={() => onNavigate('textures', { subTab: 'native', assetId: name })}>
                    <img className="thumb-mini" src={mediaUrl(t.path)} alt={name} loading="lazy" />
                    <div>
                      <strong>{name}</strong>
                      <small>{t.width ?? '?'}×{t.height ?? '?'}</small>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* Registered Mod Content (shown whenever registrations exist OR archetype is content/hybrid) */}
      {scan && (scan.registrations.length > 0 || scan.archetype === 'content' || scan.archetype === 'hybrid') && (
        <section className="studio-card">
          <div className="studio-card-head">
            <div>
              <h3><IconCode size="sm" /> 模组注册对象（自动扫描 Java 源码）</h3>
              <p className="muted">点击任意卡片快捷芯片直达对应贴图、3D 模型或双语翻译表。</p>
            </div>
            {scan.langCoverage.missingZhCnKeys.length > 0 && (
              <button type="button" onClick={() => onNavigate('recipe', { subTab: 'lang' })}>
                <IconAlert size="sm" />缺 {scan.langCoverage.missingZhCnKeys.length} 条中文翻译
              </button>
            )}
          </div>
          <div className="registry-grid">
            {scan.registrations.map((reg) => {
              const texName = reg.linkedAssets.textures[0]?.replace(/^.*textures\//, '').replace(/\.png$/, '')
              const modelId = reg.linkedAssets.models[0] ? `${scan.modId}:${reg.kind === 'block' ? 'block' : 'item'}/${reg.name}` : undefined
              return (
                <article key={`${reg.kind}:${reg.id}`} className="registry-card">
                  <div className="row between">
                    <span className="pill">{REG_KIND_LABELS[reg.kind] || reg.kind}</span>
                    <code>:{reg.line}</code>
                  </div>
                  <strong>{reg.name}</strong>
                  <small className="muted" title={reg.sourceFile}>{reg.sourceFile.split('/').slice(-2).join('/')}</small>
                  <div className="asset-pills">
                    <button type="button" className={reg.linkedAssets.textures.length ? 'chip-ok' : 'chip-warn'} onClick={() => onNavigate('textures', { subTab: 'native', assetId: texName })}><IconPalette size="xs" />{reg.linkedAssets.textures.length ? '贴图' : '补贴图'}</button>
                    <button type="button" className={reg.linkedAssets.models.length ? 'chip-ok' : 'chip-warn'} onClick={() => onNavigate('model', { assetId: modelId })}><IconBox size="xs" />{reg.linkedAssets.models.length ? '3D模型' : '补模型'}</button>
                    <button type="button" className={!reg.linkedAssets.missingZhCn ? 'chip-ok' : 'chip-warn'} onClick={() => onNavigate('recipe', { subTab: 'lang' })}><IconGrid size="xs" />{reg.linkedAssets.missingZhCn ? '补译名' : '译名✓'}</button>
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
