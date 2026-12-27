import { useEffect, useMemo, useRef, useState } from 'react'
import type { PlanStatus, PlanWorkspaceState } from '../../../../modcrafting-core/src/plan-workspace.ts'
import { action } from '../../client.ts'
import { MarkdownView } from '../../components/MarkdownView.tsx'
import { IconAlert, IconCheck, IconClipboard, IconCode, IconCopy, IconEdit, IconFileText, IconMessage, IconPlus, IconRefresh, IconSend, IconSparkles, IconTrash } from '../../Icon.tsx'
import { formatUiError, isAbortError } from '../../ui-utils.ts'

const STATUS_STEPS: ReadonlyArray<{ id: PlanStatus; label: string }> = [
  { id: 'draft', label: '草稿' },
  { id: 'reviewing', label: '待审阅' },
  { id: 'approved', label: '已批准' },
  { id: 'executing', label: '实施中' },
  { id: 'completed', label: '已完成' }
]

const STARTER_TEMPLATES: Record<'content' | 'visual' | 'modpack', { label: string; user: string; agent: string }> = {
  visual: {
    label: '客户端视觉 / 渲染 / 演出模组',
    user: `# 模组名称：电影级视觉体验规划（用户版）

- 目标版本：Minecraft 1.21.4 · Fabric（纯客户端）
- 核心标准：首版直接达到成片视觉质感（拒绝占位叠层与像素凑合）

## 1. 玩家实际看到的体验
- **核心场景 1**：说明触发时机、镜头运镜曲线、画面质感与音频反馈。
- **核心场景 2**：说明交互打断/跳过机制与多人联机安全性。

## 2. 里程碑（垂直切片）
- [ ] M1：完整后处理 / 画面质感、自定义字体与平滑运镜首版落地
- [ ] M2：原创/分层音效实测校准与多场景打磨
- [ ] M3：真实地形 1080p 连续帧序列验收与发布打包

## 3. 默认值拍板点
| 事项 | 采用值 | 备注 |
|---|---|---|
| 测试环境 | 普通地形 · 1920×1080 · 100% 音量 | 关闭 Observer 横幅取证 |
| 联机策略 | 纯客户端生效、受伤自动中止 | 无需服务端安装 |
`,
    agent: `# 技术实施规划（Agent 版）

## 1. 架构与 Mixin 清单
- 入口：\`ClientModInitializer\`
- 渲染与运镜：通过 \`mod_api_lookup\` 核对 1.21.4 精确方法描述符后编写 Mixin
- 资产：高分辨率纹理、自定义字体与 OGG 音频

## 2. 验收矩阵
- 编译校验：\`mod_validate\` + \`mod_build (compileJava / build)\`
- 动态视觉验收：\`mc_observe (capture_sequence, mode:"ticks", hideObserverHud=true)\` 按 tick 单步输出帧序列与接触表并交工作台画廊审阅
`
  },
  content: {
    label: 'Code-First 内容玩法模组',
    user: `# 模组规划（用户版）

- 目标版本：Minecraft 1.21.4 · Fabric（Mojmap）

## 1. 核心玩法循环
- 玩家获取途径、物品/方块交互逻辑与反馈表现。

## 2. 里程碑（垂直切片）
- [ ] M1：核心物品/方块注册、原生 3D 模型、贴图与中英译名
- [ ] M2：自定义 Java 交互机制与配方/战利品表闭环
- [ ] M3：无头 + 实机 GameTest 确定性断言全部 PASS

## 3. 默认值拍板点
| 事项 | 采用值 | 备注 |
|---|---|---|
| 映射体系 | Mojmap (officialMojangMappings) | 与官方 Fabric Docs / NeoForge 统一 |
| 验证方式 | Headless GameTest + Observer V2 | 严格三态判定 |
`,
    agent: `# 技术实施规划（Agent 版）

## 1. 代码落点
- \`ModItems\` / \`ModBlocks\` / \`ModCreativeTabs\` + 客户端渲染注册
- 1.21.4 必须配套 \`assets/<modid>/items/*.json\`

## 2. 确定性测试矩阵
- 通过 \`mc_test\` 覆盖物品发放、方块放置与核心交互断言
`
  },
  modpack: {
    label: '整合包规划',
    user: `# 整合包规划（用户版）

- 目标版本：Minecraft 1.21.4 · Fabric

## 1. 体验主题与核心循环
- 玩法定位、进度线与 FTB Quests 任务引导。

## 2. 里程碑
- [ ] M1：完成 Modrinth / CurseForge 覆盖度评估与性能/QoL 底座包选型
- [ ] M2：依赖求解、锁文件冻结与冲突排查
- [ ] M3：FTB 任务书编排、桥接模组与可分发包导出

## 3. 默认值拍板点
| 事项 | 采用值 | 备注 |
|---|---|---|
| 分发格式 | .mrpack / Prism 实例 | 遵循许可证再分发边界 |
`,
    agent: `# 整合包技术实施规划（Agent 版）

- 先调用 \`modpack_workspace (discover / baseline / solve)\`
- 记录每款模组的前置依赖、双端要求与许可证状态
`
  }
}

export function PlanStudioPanel({
  workspacePath,
  disabled,
  planRevision,
  onPlanSummaryChange,
  onDirtyChange
}: {
  workspacePath: string
  disabled: boolean
  planRevision?: string
  onPlanSummaryChange?: (openComments: number) => void
  onDirtyChange?: (dirty: boolean) => void
}) {
  const [data, setData] = useState<PlanWorkspaceState>()
  const [subTab, setSubTab] = useState<'user' | 'agent' | 'milestones' | 'editor'>('user')
  const [editDoc, setEditDoc] = useState<'user' | 'agent'>('user')
  const [draftText, setDraftText] = useState('')
  const [dirty, setDirty] = useState(false)
  const [commentTarget, setCommentTarget] = useState<{ id?: string; title?: string; doc: 'user' | 'agent' }>({ doc: 'user' })
  const [commentBody, setCommentBody] = useState('')
  const [newMilestoneTitle, setNewMilestoneTitle] = useState('')
  const [newMilestonePhase, setNewMilestonePhase] = useState('')
  const [milestoneFilter, setMilestoneFilter] = useState<'all' | 'open' | 'done'>('all')
  const [busy, setBusy] = useState('')
  const [statusMsg, setStatusMsg] = useState('')
  const [error, setError] = useState('')
  const [copiedWakeup, setCopiedWakeup] = useState(false)
  const refreshSeqRef = useRef(0)

  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => { onDirtyChange?.(false) }
  }, [dirty, onDirtyChange])

  async function refresh(keepEditorIfDirty = true) {
    if (!workspacePath.trim()) { setData(undefined); return }
    const seq = ++refreshSeqRef.current
    setError('')
    try {
      const res = await action<PlanWorkspaceState>({ operation: 'plan_read', projectPath: workspacePath })
      if (seq !== refreshSeqRef.current) return
      setData(res)
      onPlanSummaryChange?.(res.stats.openComments)
      if (!keepEditorIfDirty || !dirty) {
        setDraftText(editDoc === 'user' ? res.userPlan : res.agentPlan)
        setDirty(false)
      }
    } catch (e) {
      if (seq === refreshSeqRef.current && !isAbortError(e)) setError(formatUiError(e))
    }
  }

  useEffect(() => {
    void refresh(true)
  }, [workspacePath, planRevision])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function switchEditorDoc(doc: 'user' | 'agent') {
    if (doc === editDoc) return
    if (dirty && !window.confirm('放弃当前未保存的规划文档修改？')) return
    setEditDoc(doc)
    setDraftText(doc === 'user' ? (data?.userPlan ?? '') : (data?.agentPlan ?? ''))
    setDirty(false)
  }

  async function mutateMeta(payload: Record<string, unknown>, successText: string) {
    if (!workspacePath.trim()) return
    setBusy('更新中…'); setError(''); setStatusMsg('')
    try {
      const res = await action<PlanWorkspaceState>({ operation: 'plan_meta', projectPath: workspacePath, ...payload } as never)
      setData(res)
      onPlanSummaryChange?.(res.stats.openComments)
      if (!dirty) setDraftText(editDoc === 'user' ? res.userPlan : res.agentPlan)
      setStatusMsg(successText)
    } catch (e) { if (!isAbortError(e)) setError(formatUiError(e)) }
    finally { setBusy('') }
  }

  async function saveEditor() {
    if (!workspacePath.trim()) return
    setBusy('保存规划…'); setError(''); setStatusMsg('')
    try {
      const expectedRevision = editDoc === 'user' ? data?.userRevision : data?.agentRevision
      const res = await action<PlanWorkspaceState>({
        operation: 'plan_save',
        projectPath: workspacePath,
        doc: editDoc,
        content: draftText,
        expectedRevision,
        summary: editDoc === 'user' ? '浏览器更新用户规划' : '浏览器更新技术规划'
      })
      setData(res)
      setDirty(false)
      onPlanSummaryChange?.(res.stats.openComments)
      setStatusMsg(`已保存 ${editDoc === 'user' ? '.modcrafting/plan.md' : '.modcrafting/plan.agent.md'} 并同步给 AI。`)
    } catch (e) { if (!isAbortError(e)) setError(formatUiError(e)) }
    finally { setBusy('') }
  }

  async function initTemplate(kind: 'content' | 'visual' | 'modpack') {
    if (!workspacePath.trim()) return
    const tpl = STARTER_TEMPLATES[kind]
    setBusy('初始化规划…'); setError(''); setStatusMsg('')
    try {
      await action({ operation: 'plan_save', projectPath: workspacePath, doc: 'user', content: tpl.user, summary: `初始化${tpl.label}规划` })
      const res = await action<PlanWorkspaceState>({ operation: 'plan_save', projectPath: workspacePath, doc: 'agent', content: tpl.agent, summary: `初始化${tpl.label}技术规划` })
      setData(res)
      setDraftText(res.userPlan)
      setDirty(false)
      setSubTab('user')
      setStatusMsg(`已创建 ${tpl.label} 双文件规划模板（.modcrafting/plan.md & plan.agent.md）。`)
    } catch (e) { if (!isAbortError(e)) setError(formatUiError(e)) }
    finally { setBusy('') }
  }

  async function submitComment() {
    const body = commentBody.trim()
    if (!body) return
    await mutateMeta({
      addComment: {
        doc: commentTarget.doc,
        ...(commentTarget.id ? { sectionId: commentTarget.id } : {}),
        ...(commentTarget.title ? { sectionTitle: commentTarget.title } : {}),
        body
      }
    }, commentTarget.title ? `已向“${commentTarget.title}”添加批注并推送到 AI 队列。` : '已添加规划批注并推送到 AI 队列。')
    setCommentBody('')
  }

  async function addCustomMilestone() {
    const title = newMilestoneTitle.trim()
    if (!title) return
    await mutateMeta({ addMilestone: { title, ...(newMilestonePhase.trim() ? { phase: newMilestonePhase.trim() } : {}) } }, '已添加里程碑条目。')
    setNewMilestoneTitle('')
    setNewMilestonePhase('')
  }

  async function copyPlanReviewPrompt() {
    const openComments = (data?.meta.comments ?? []).filter((c) => !c.resolvedAt)
    const prompt = data?.meta.status === 'approved' && openComments.length === 0
      ? `我已在 ModCrafting 规划工作台批准了 ${workspacePath} 的开发规划（.modcrafting/plan.md），请按里程碑开始落地实现。`
      : openComments.length > 0
        ? `我在 ModCrafting 规划工作台留下了 ${openComments.length} 条批注，请调用 mod_plan read 查看并修订规划：\n${openComments.map((c, i) => `${i + 1}. ${c.sectionTitle ? `[${c.sectionTitle}] ` : ''}${c.body}`).join('\n')}`
        : `请按 modcrafting-plan 技能，用 mod_plan 在 ${workspacePath} 生成并更新双文件开发规划（plan.md 与 plan.agent.md）。`
    try {
      await navigator.clipboard.writeText(prompt)
      setCopiedWakeup(true)
      setTimeout(() => setCopiedWakeup(false), 2000)
    } catch { /* ignore */ }
  }

  const commentCounts = useMemo(() => {
    const map: Record<string, number> = {}
    for (const c of data?.meta.comments ?? []) {
      if (!c.resolvedAt && c.sectionId) map[c.sectionId] = (map[c.sectionId] ?? 0) + 1
    }
    return map
  }, [data?.meta.comments])

  if (!workspacePath.trim()) {
    return (
      <section className="studio-card">
        <h2><IconClipboard size="sm" /> 插件专属规划模式</h2>
        <p className="muted">请先在「总览」输入一个空目录、整合包目录或现有模组目录路径（无需提前创建脚手架），即可进入交互式规划台。</p>
      </section>
    )
  }

  const milestones = data?.milestones ?? []
  const visibleMilestones = milestoneFilter === 'all'
    ? milestones
    : milestoneFilter === 'done'
      ? milestones.filter((m) => m.done)
      : milestones.filter((m) => !m.done)
  const progressPct = data && data.stats.totalMilestones > 0
    ? Math.round((data.stats.completedMilestones / data.stats.totalMilestones) * 100)
    : 0
  const hasAnyPlan = Boolean(data?.hasUserPlan || data?.hasAgentPlan)
  const currentSections = subTab === 'agent' ? (data?.sections.agent ?? []) : (data?.sections.user ?? [])
  const currentMarkdown = subTab === 'agent' ? (data?.agentPlan ?? '') : (data?.userPlan ?? '')
  const openComments = (data?.meta.comments ?? []).filter((c) => !c.resolvedAt)

  function scrollToSection(sectionId: string) {
    const el = document.getElementById(`plan-sec-${sectionId}`)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="studio-stack">
      {/* Plan Lifecycle & Approval Header */}
      <section className="studio-card plan-hero-card">
        <div className="studio-card-head">
          <div>
            <h2><IconClipboard size="sm" /> 交互式开发规划台</h2>
            <p className="muted">实时双向同步 <code>.modcrafting/plan.md</code> 与 <code>plan.agent.md</code>，支持分节批注、里程碑勾选、版本历史与持久批准状态。</p>
          </div>
          <div className="row wrap">
            <button type="button" onClick={() => void refresh(false)} disabled={Boolean(busy)}><IconRefresh size="sm" />刷新</button>
            <button type="button" onClick={() => void copyPlanReviewPrompt()}>
              {copiedWakeup ? <><IconCheck size="sm" />已复制给 AI</> : <><IconCopy size="sm" />复制唤醒指令</>}
            </button>
            {hasAnyPlan && (
              <>
                <button
                  type="button"
                  disabled={disabled || Boolean(busy)}
                  onClick={() => void mutateMeta({ requestChanges: true }, '已标记为“待审阅/需修订”。')}
                >要求修订</button>
                <button
                  type="button"
                  className="primary"
                  disabled={disabled || Boolean(busy)}
                  onClick={() => void mutateMeta({ approve: true }, '已批准规划！状态已持久化并通知 AI。')}
                >
                  <IconCheck size="sm" />{data?.stats.approvedCurrent ? '已批准当前版本' : '批准规划'}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="plan-lifecycle-bar">
          <div className="plan-stepper" role="group" aria-label="规划生命周期">
            {STATUS_STEPS.map((step, idx) => {
              const currentIdx = STATUS_STEPS.findIndex((s) => s.id === (data?.meta.status ?? 'draft'))
              const cls = step.id === data?.meta.status ? 'step active' : idx < currentIdx ? 'step done' : 'step'
              return (
                <button
                  key={step.id}
                  type="button"
                  className={cls}
                  disabled={disabled || Boolean(busy)}
                  onClick={() => void mutateMeta({ status: step.id }, `规划状态已切换为：${step.label}`)}
                >
                  <span>{idx + 1}</span>{step.label}
                </button>
              )
            })}
          </div>
          <div className="plan-progress-box">
            <div className="row between">
              <small>里程碑进度</small>
              <strong>{data?.stats.completedMilestones ?? 0} / {data?.stats.totalMilestones ?? 0} ({progressPct}%)</strong>
            </div>
            <div className="progress-track"><div className="progress-fill" style={{ width: `${progressPct}%` }} /></div>
          </div>
        </div>

        {data?.meta.approvedAt && (
          <div className="callout ok">
            <IconCheck size="sm" />
            <span>上次批准时间：{new Date(data.meta.approvedAt).toLocaleString()} {data.stats.approvedCurrent ? '（与当前 plan.md 一致）' : '（plan.md 在批准后有新变动，建议复核）'}</span>
          </div>
        )}
        {error && <div className="callout bad" role="alert"><IconAlert size="sm" /><span>{error}</span></div>}
        {statusMsg && <div className="callout ok" role="status"><IconCheck size="sm" /><span>{statusMsg}</span></div>}
      </section>

      {!hasAnyPlan ? (
        <section className="studio-card">
          <h3><IconSparkles size="sm" /> 当前目录尚未生成规划文档</h3>
          <p className="muted">你可以直接让 AI 按 <code>modcrafting-plan</code> 技能调研并写入双文件规划，或点击下方模板一键创建起步规划：</p>
          <div className="preset-grid">
            {(['visual', 'content', 'modpack'] as const).map((kind) => (
              <button key={kind} type="button" className="preset-card" disabled={disabled || Boolean(busy)} onClick={() => void initTemplate(kind)}>
                <strong>{STARTER_TEMPLATES[kind].label}</strong>
                <small>立即生成 .modcrafting/plan.md 与 plan.agent.md</small>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <>
          <div className="studio-tabs">
            <button type="button" className={subTab === 'user' ? 'active' : ''} onClick={() => setSubTab('user')}>
              <IconFileText size="sm" />玩家方案 (plan.md)
            </button>
            <button type="button" className={subTab === 'agent' ? 'active' : ''} onClick={() => setSubTab('agent')}>
              <IconCode size="sm" />技术实施 (plan.agent.md)
            </button>
            <button type="button" className={subTab === 'milestones' ? 'active' : ''} onClick={() => setSubTab('milestones')}>
              <IconCheck size="sm" />里程碑看板 ({data?.stats.completedMilestones}/{data?.stats.totalMilestones})
            </button>
            <button type="button" className={subTab === 'editor' ? 'active' : ''} onClick={() => {
              setSubTab('editor')
              if (!dirty) setDraftText(editDoc === 'user' ? (data?.userPlan ?? '') : (data?.agentPlan ?? ''))
            }}>
              <IconEdit size="sm" />源码编辑与历史 {dirty ? '•' : ''}
            </button>
          </div>

          {(subTab === 'user' || subTab === 'agent') && (
            <div className="plan-read-grid">
              {/* Left TOC */}
              <aside className="studio-card plan-toc">
                <p className="eyebrow">章节导航 ({currentSections.length})</p>
                {currentSections.length === 0 ? (
                  <p className="muted" style={{ fontSize: 12 }}>未检测到标题章节。</p>
                ) : (
                  <nav className="plan-toc-list" aria-label="规划章节目录">
                    {currentSections.map((sec) => (
                      <button
                        key={sec.id}
                        type="button"
                        className={`toc-link toc-l${sec.level}`}
                        onClick={() => scrollToSection(sec.id)}
                      >
                        <span>{sec.title}</span>
                        {(commentCounts[sec.id] ?? 0) > 0 && <span className="nav-count">{commentCounts[sec.id]}</span>}
                      </button>
                    ))}
                  </nav>
                )}

                {(data?.decisions.length ?? 0) > 0 && (
                  <div className="plan-decisions">
                    <p className="eyebrow" style={{ marginTop: 16 }}>核心拍板默认值</p>
                    {data!.decisions.slice(0, 8).map((d, idx) => (
                      <div key={idx} className="decision-chip">
                        <small>{d.topic}</small>
                        <strong>{d.value}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </aside>

              {/* Center Rendered Markdown */}
              <article className="studio-card plan-doc-card">
                {currentMarkdown.trim() ? (
                  <MarkdownView
                    markdown={currentMarkdown}
                    commentCounts={commentCounts}
                    onCommentSection={(sec) => setCommentTarget({ id: sec.id, title: sec.title, doc: subTab })}
                    onToggleCheckbox={subTab === 'user' && !disabled ? (lineNo) => void mutateMeta({ toggleMilestoneId: `md-check-${lineNo}` }, '已更新复选框进度。') : undefined}
                  />
                ) : (
                  <p className="muted">该规划文件为空，可切换到「源码编辑」撰写或让 AI 补全。</p>
                )}
              </article>

              {/* Right Section-Anchored Comments */}
              <aside className="studio-card plan-comments-rail">
                <div className="row between">
                  <h3><IconMessage size="sm" /> 章节批注</h3>
                  <span className="pill pill-accent">待处理 {openComments.length}</span>
                </div>
                {!disabled && (
                  <div className="plan-comment-composer">
                    <div className="row between">
                      <small className="muted">
                        目标：{commentTarget.title ? `「${commentTarget.title}」` : '整份规划（点击正文标题旁“批注”可精确锚定）'}
                      </small>
                      {commentTarget.title && (
                        <button type="button" className="icon-btn-tiny" onClick={() => setCommentTarget({ doc: subTab })}>清除锚点</button>
                      )}
                    </div>
                    <textarea
                      rows={3}
                      value={commentBody}
                      aria-label="输入规划章节批注"
                      onChange={(e) => setCommentBody(e.target.value)}
                      placeholder="写下你的修改意见、视觉标准或新增需求…"
                    />
                    <button type="button" className="primary" disabled={Boolean(busy) || !commentBody.trim()} onClick={() => void submitComment()}>
                      <IconSend size="xs" />发送批注给 AI
                    </button>
                  </div>
                )}

                <div className="plan-comment-list">
                  {(data?.meta.comments ?? []).length === 0 ? (
                    <p className="muted" style={{ fontSize: 12 }}>还没有规划批注。悬停正文任意章节点击「批注」即可精准反馈。</p>
                  ) : (
                    [...(data?.meta.comments ?? [])].reverse().map((c) => (
                      <div key={c.id} className={`plan-comment-item${c.resolvedAt ? ' resolved' : ''}`}>
                        <div className="row between">
                          <span className={`pill ${c.resolvedAt ? 'pill-ok' : 'pill-warn'}`}>
                            {c.author === 'agent' ? 'AI 回复' : '用户批注'} · {c.resolvedAt ? '已解决' : '待处理'}
                          </span>
                          <div className="row" style={{ gap: 4 }}>
                            {!disabled && (
                              <button
                                type="button"
                                className="icon-btn-tiny"
                                aria-label={c.resolvedAt ? '重新打开批注' : '标记批注已解决'}
                                title={c.resolvedAt ? '重新打开' : '标记已解决'}
                                onClick={() => void mutateMeta(c.resolvedAt ? { reopenCommentId: c.id } : { resolveCommentId: c.id }, c.resolvedAt ? '已重新打开批注。' : '已标记批注为已解决。')}
                              >
                                <IconCheck size="xs" />
                              </button>
                            )}
                            {!disabled && (
                              <button type="button" className="icon-btn-tiny" aria-label="删除批注" title="删除" onClick={() => void mutateMeta({ deleteCommentId: c.id }, '已删除批注。')}>
                                <IconTrash size="xs" />
                              </button>
                            )}
                          </div>
                        </div>
                        {c.sectionTitle && <small className="tone-accent">章节：{c.sectionTitle}</small>}
                        <p>{c.body}</p>
                        <small className="muted">{new Date(c.createdAt).toLocaleString()}</small>
                      </div>
                    ))
                  )}
                </div>
              </aside>
            </div>
          )}

          {subTab === 'milestones' && (
            <section className="studio-card">
              <div className="studio-card-head">
                <div>
                  <h3>交互式里程碑与验收清单</h3>
                  <p className="muted">自动抽取规划文档内的 <code>- [ ]</code> 复选框与阶段条目，同时支持追加自定义检查项。</p>
                </div>
                <div className="pill-filter">
                  {(['all', 'open', 'done'] as const).map((f) => (
                    <button key={f} type="button" className={milestoneFilter === f ? 'active' : ''} onClick={() => setMilestoneFilter(f)}>
                      {f === 'all' ? `全部 (${milestones.length})` : f === 'open' ? `待完成 (${milestones.filter((m) => !m.done).length})` : `已完成 (${milestones.filter((m) => m.done).length})`}
                    </button>
                  ))}
                </div>
              </div>

              {!disabled && (
                <div className="row wrap" style={{ marginBottom: 14 }}>
                  <input value={newMilestonePhase} onChange={(e) => setNewMilestonePhase(e.target.value)} placeholder="阶段标签（如 M2 · 画质）" style={{ maxWidth: 200 }} />
                  <input className="grow" value={newMilestoneTitle} onChange={(e) => setNewMilestoneTitle(e.target.value)} placeholder="输入新的里程碑或验收条件…" onKeyDown={(e) => { if (e.key === 'Enter') void addCustomMilestone() }} />
                  <button type="button" className="primary" disabled={Boolean(busy) || !newMilestoneTitle.trim()} onClick={() => void addCustomMilestone()}><IconPlus size="sm" />添加里程碑</button>
                </div>
              )}

              {visibleMilestones.length === 0 ? (
                <p className="muted">当前筛选下暂无里程碑条目。</p>
              ) : (
                <div className="milestone-list">
                  {visibleMilestones.map((m) => (
                    <div key={m.id} className={`milestone-row${m.done ? ' done' : ''}`}>
                      <label className="md-check-label grow">
                        <input
                          type="checkbox"
                          checked={m.done}
                          disabled={disabled || Boolean(busy)}
                          onChange={() => void mutateMeta({ toggleMilestoneId: m.id }, `已更新里程碑：${m.title}`)}
                        />
                        <span className={m.done ? 'md-checked-text' : ''}>{m.title}</span>
                      </label>
                      {m.phase && <span className="pill">{m.phase}</span>}
                      {m.source === 'custom' && !disabled && (
                        <button type="button" className="icon-btn-tiny" aria-label="删除自定义里程碑" title="删除自定义条目" onClick={() => void mutateMeta({ removeMilestoneId: m.id }, '已移除自定义里程碑。')}>
                          <IconTrash size="xs" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {subTab === 'editor' && (
            <div className="studio-stack">
              <section className="studio-card">
                <div className="studio-card-head">
                  <div className="row">
                    <button type="button" className={editDoc === 'user' ? 'primary' : ''} onClick={() => switchEditorDoc('user')}>.modcrafting/plan.md</button>
                    <button type="button" className={editDoc === 'agent' ? 'primary' : ''} onClick={() => switchEditorDoc('agent')}>.modcrafting/plan.agent.md</button>
                  </div>
                  <button type="button" className="primary" disabled={disabled || !dirty || Boolean(busy)} onClick={() => void saveEditor()}>
                    <IconCheck size="sm" />{dirty ? '保存规划文档 (Ctrl/⌘+S)' : '已同步'}
                  </button>
                </div>
                <textarea
                  className="code-editor"
                  rows={22}
                  value={draftText}
                  disabled={disabled}
                  onChange={(e) => { setDraftText(e.target.value); setDirty(true) }}
                  onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (dirty && !disabled) void saveEditor() } }}
                />
              </section>

              {(data?.meta.history.length ?? 0) > 0 && (
                <section className="studio-card">
                  <h3>修订历史 ({data!.meta.history.length})</h3>
                  <table className="studio-table">
                    <thead><tr><th>时间</th><th>文档</th><th>说明</th><th>大小</th><th>Revision</th></tr></thead>
                    <tbody>
                      {[...data!.meta.history].reverse().map((h, idx) => (
                        <tr key={idx}>
                          <td>{new Date(h.at).toLocaleString()}</td>
                          <td><span className="pill">{h.doc === 'user' ? 'plan.md' : 'plan.agent.md'}</span></td>
                          <td>{h.summary}</td>
                          <td>{(h.bytes / 1024).toFixed(1)} KB</td>
                          <td><code>{h.revision.slice(0, 10)}</code></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
