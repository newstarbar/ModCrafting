import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CoreEnvironmentStatus, FabricProject, GameRuntimeStatus, JobSnapshot, BridgeResult, TaskSession } from '../../modcrafting-core/src/contracts.ts'
import type { BuildDiagnostic } from '../../modcrafting-core/src/api-intel/diagnostics-parser.ts'
import { DEFAULT_TEST_PROFILE, gameTestTemplate, type TestProfile } from '../../modcrafting-core/src/domain.ts'
import { isPanelId, type PanelId } from '../../modcrafting-core/src/panels.ts'
import { action, request, state, initialProject, initialView, hasExplicitInitialView, currentSession, selectSession, subscribeEvents, type BrowserState } from './client.ts'
import { IconGamepad, IconMoon, IconPlay, IconRefresh, IconSquare as IconStop, IconSun, IconWrench, IconZap } from './Icon.tsx'
import { ContentEditor } from './ContentEditor.tsx'
import { GuiEditor } from './GuiEditor.tsx'
import { TextureWorkspace } from './TextureWorkspace.tsx'
import { PanelHost } from './shell/PanelHost.tsx'
import { PANEL_META, panelGroups, panelLabel } from './shell/registry.ts'
import { PanelEmptyState } from './shell/PanelState.tsx'
import { WorkbenchShell } from './shell/WorkbenchShell.tsx'
import { QuestPanel } from './panels/quest/QuestPanel.tsx'
import { DiscoverPanel } from './panels/discover/DiscoverPanel.tsx'
import { BaselinePanel } from './panels/baseline/BaselinePanel.tsx'
import { PackPanel } from './panels/pack/PackPanel.tsx'
import { BridgePanel } from './panels/bridge/BridgePanel.tsx'
import { TransformPanel } from './panels/transform/TransformPanel.tsx'
import { ActivityPanel } from './panels/activity/ActivityPanel.tsx'
import { BuildReplayPanel } from './panels/build/BuildReplayPanel.tsx'
import { MissionOverviewPanel } from './panels/studio/MissionOverviewPanel.tsx'
import { NativeTextureStudio } from './panels/studio/NativeTextureStudio.tsx'
import { McModelStudio } from './panels/studio/McModelStudio.tsx'
import { DataLangStudio } from './panels/studio/DataLangStudio.tsx'
import { VisualReportsPanel, VisualTestsPanel } from './panels/studio/GameTestDeck.tsx'

const labels: Record<string, string> = { build: '构建', minecraft: 'Minecraft', minecraft_prepare: '准备测试世界', game_test: '游戏测试', running: '进行中', completed: '已完成', failed: '失败', stopped: '已停止', interrupted: '服务重启时中断', present: '已准备', missing: '尚未准备', invalid: '需要更新或修复', PASS: '通过', FAIL: '未通过', INCONCLUSIVE: '暂时无法验证' }
const empty: BrowserState = { contractVersion: 1, jobs: [], instances: [] }
function Badge({ value }: { value: string }) { return <span title={value} className={`badge badge-${value}`}>{labels[value] || value}</span> }
function download(value: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a'); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function Job({ job, onStop, onReport }: { job: JobSnapshot; onStop: () => void; onReport: () => void }) {
  const verdict = typeof job.result?.verdict === 'string' ? job.result.verdict : ''
  const diagnostics = (Array.isArray(job.result?.diagnostics) ? job.result.diagnostics : []) as BuildDiagnostic[]
  return <article className="job"><div className="row"><strong>{labels[job.kind] || job.kind}</strong><Badge value={job.status} />{verdict && <Badge value={verdict} />}<time>{new Date(job.startedAt).toLocaleTimeString()}</time>
    {job.status === 'running' && <button onClick={onStop}><IconStop size="sm" />停止</button>}{typeof job.result?.reportPath === 'string' && <button onClick={onReport}>查看报告</button>}</div>
    {(job.error || job.code) && <details className="error"><summary>发生了什么？</summary><p>{job.code} · {job.error}</p></details>}
    {diagnostics.length > 0 && (
      <div className="diag-list" style={{ marginTop: 10 }}>
        {diagnostics.slice(0, 10).map((d, idx) => (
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
    )}
    {job.result?.preparation && <p className="muted">准备阶段：{String((job.result.preparation as Record<string, unknown>).phase || '详情见结果')}</p>}
    {!!job.output.length && <details open={job.status === 'running'}><summary>实时诊断日志 · 最近 {job.output.length} 行</summary><pre className="live-log">{job.output.join('\n')}</pre></details>}
    {!!job.result && <details><summary>执行结果 JSON</summary><pre>{JSON.stringify(job.result, null, 2)}</pre></details>}
  </article>
}

export function App() {
  const [sessionId, setSessionId] = useState(currentSession())
  const [path, setPath] = useState(initialProject || sessionStorage.getItem('modcrafting-view-project') || '')
  const [project, setProject] = useState<FabricProject>()
  const [environment, setEnvironment] = useState<CoreEnvironmentStatus>()
  const [runtime, setRuntime] = useState(empty)
  const [instanceId, setInstanceId] = useState('')
  const [game, setGame] = useState<GameRuntimeStatus>()
  const [task, setTask] = useState('compileJava')
  const [profile, setProfile] = useState<TestProfile>(structuredClone(DEFAULT_TEST_PROFILE))
  const [saveProjectDefault, setSaveProjectDefault] = useState(false)
  const [spec, setSpec] = useState(() => JSON.stringify(gameTestTemplate('player_interaction'), null, 2))
  const [snapshot, setSnapshot] = useState<BridgeResult>()
  const [image, setImage] = useState('')
  const [report, setReport] = useState<unknown>()
  const [error, setError] = useState('')
  const [connection, setConnection] = useState('连接中')
  const [pending, setPending] = useState('')
  const [notice, setNotice] = useState('')
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try { return localStorage.getItem('modcrafting-theme') === 'light' ? 'light' : 'dark' } catch { return 'dark' }
  })
  const [followAgent, setFollowAgent] = useState(() => sessionStorage.getItem(`modcrafting-follow:${currentSession()}`) !== 'false')
  const followAgentRef = useRef(followAgent)
  followAgentRef.current = followAgent
  const [activeModule, setActiveModule] = useState<PanelId>(() => (isPanelId(initialView) ? initialView : 'overview'))
  const lastOpenedPath = useRef('')
  const prevSessionId = useRef(sessionId)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('modcrafting-theme', theme) } catch { /* ignore */ }
  }, [theme])

  const currentTask = runtime.sessions?.find(value => value.sessionId === sessionId)
  const sessionJobs = runtime.jobs.filter(value => value.sessionId === sessionId || !value.sessionId)
  const selected = runtime.instances.find(value => value.instanceId === instanceId && value.sessionId === sessionId)
  const runningGame = selected && sessionJobs.some(value => value.id === selected.jobId && value.status === 'running')

  async function refresh() {
    const value = await state(); setRuntime(value); setConnection('工作台已连接')
    setInstanceId(current => current && value.instances.some(row => row.instanceId === current) ? current : value.instances.at(-1)?.instanceId || '')
    const session = value.sessions?.find(row => row.sessionId === sessionId)
    if (followAgent && session?.recommendedModules[0] && isPanelId(session.recommendedModules[0])) setActiveModule(session.recommendedModules[0])
  }

  // Primary real-time transport: SSE event stream with graceful 15s fallback sync.
  useEffect(() => {
    let active = true, busy = false
    const syncState = async () => {
      if (busy) return
      busy = true
      try {
        const value = await state()
        if (!active) return
        setRuntime(value)
        setConnection('工作台已连接')
        const session = value.sessions?.find(row => row.sessionId === sessionId)
        if (followAgentRef.current && session?.recommendedModules[0] && isPanelId(session.recommendedModules[0])) setActiveModule(session.recommendedModules[0])
        setInstanceId(current => current && value.instances.some(row => row.instanceId === current) ? current : value.instances.at(-1)?.instanceId || '')
      } catch (cause) {
        if (active) setConnection(`连接中断：${String(cause)}`)
      } finally { busy = false }
    }
    void syncState()
    const unsubscribe = subscribeEvents(sessionId, {
      onConnected: () => { if (active) { setConnection('工作台已连接'); void syncState() } },
      onDisconnected: (reason) => { if (active) setConnection(reason) },
      onReconnectedSession: (nextId) => { if (active) setSessionId(nextId) },
      onSessionUpdated: (updated) => {
        if (!active) return
        setRuntime((prev) => {
          const list = prev.sessions ?? []
          const exists = list.some((row) => row.sessionId === updated.sessionId)
          return { ...prev, sessions: exists ? list.map((row) => row.sessionId === updated.sessionId ? updated : row) : [updated, ...list] }
        })
        if (updated.sessionId === sessionId && followAgentRef.current && updated.recommendedModules[0] && isPanelId(updated.recommendedModules[0])) {
          setActiveModule(updated.recommendedModules[0])
        }
      },
      onActivity: (entry) => {
        if (!active) return
        setRuntime((prev) => ({ ...prev, events: [...(prev.events ?? []).slice(-99), entry] }))
      },
      onJobLog: ({ jobId, chunk }) => {
        if (!active) return
        setRuntime((prev) => ({
          ...prev,
          jobs: prev.jobs.map((job) => job.id === jobId ? { ...job, output: [...job.output.slice(-299), chunk] } : job)
        }))
      },
      onJobStatus: (job) => {
        if (!active) return
        setRuntime((prev) => ({
          ...prev,
          jobs: prev.jobs.some((row) => row.id === job.id)
            ? prev.jobs.map((row) => row.id === job.id ? job : row)
            : [...prev.jobs, job]
        }))
      },
      onFsChanged: ({ revisions }) => {
        if (!active) return
        if (revisions) setRuntime((prev) => ({ ...prev, revisions }))
        if (currentTask?.projectPath && (!project || !project.valid)) {
          void open(currentTask.projectPath).catch(() => {})
        }
      },
      onNavigate: ({ view, projectPath: nextPath }) => {
        if (!active) return
        if (isPanelId(view)) setActiveModule(view)
        if (nextPath) {
          setPath(nextPath)
          sessionStorage.setItem('modcrafting-view-project', nextPath)
          void open(nextPath).catch(() => {})
        }
      },
      onFeedbackAdded: () => { void syncState() },
      onFeedbackAcknowledged: () => { void syncState() }
    })
    const fallbackTimer = setInterval(() => { void syncState() }, 15_000)
    return () => { active = false; unsubscribe(); clearInterval(fallbackTimer) }
  }, [sessionId])

  // Only reset UI state when switching to a DIFFERENT session; preserve #view deep-link on initial mount.
  useEffect(() => {
    const switched = prevSessionId.current !== sessionId
    prevSessionId.current = sessionId
    if (!switched) return
    lastOpenedPath.current = ''
    setProject(undefined); setEnvironment(undefined); setGame(undefined); setSnapshot(undefined); setImage(''); setReport(undefined); setInstanceId('')
    const session = runtime.sessions?.find(value => value.sessionId === sessionId)
    if (session?.projectPath) { setPath(session.projectPath); sessionStorage.setItem('modcrafting-view-project', session.projectPath) }
    const recommended = session?.recommendedModules[0]
    setActiveModule(session?.status === 'ended' ? 'reports' : (recommended && isPanelId(recommended) ? recommended : (hasExplicitInitialView && isPanelId(initialView) ? initialView : 'overview')))
    setFollowAgent(sessionStorage.getItem(`modcrafting-follow:${sessionId}`) !== 'false')
    if (session?.projectPath && session.status !== 'ended') void loadProfile(session.projectPath)
  }, [sessionId])

  // Auto-bind and auto-open whenever the AI assigns or scaffolds a project on the active session.
  useEffect(() => {
    const target = currentTask?.projectPath || path.trim()
    if (!target || !currentTask || currentTask.status === 'ended') return
    if (currentTask.projectPath && currentTask.projectPath !== path) {
      setPath(currentTask.projectPath)
      sessionStorage.setItem('modcrafting-view-project', currentTask.projectPath)
    }
    const sameOpened = lastOpenedPath.current.toLowerCase() === target.toLowerCase() && project?.valid
    if (!sameOpened) {
      lastOpenedPath.current = target
      void run('打开工程', () => open(target))
    }
  }, [currentTask?.sessionId, currentTask?.projectPath, currentTask?.status])

  useEffect(() => {
    setGame(undefined); setSnapshot(undefined); setImage('')
    if (!instanceId || currentTask?.status === 'ended') return
    let active = true, busy = false
    const poll = async () => { if (busy) return; busy = true; try { const value = await action<GameRuntimeStatus>({ operation: 'runtime', ...(instanceId ? { instanceId } : {}) }); if (active) setGame(value) } catch { if (active) setGame(undefined) } finally { busy = false } }
    void poll(); const timer = setInterval(poll, 2500)
    return () => { active = false; clearInterval(timer) }
  }, [instanceId, sessionId, currentTask?.status])

  async function run(name: string, work: () => Promise<void>) {
    setPending(name); setError(''); setNotice('')
    try { await work(); await refresh() } catch (cause) { if (!(cause instanceof DOMException && cause.name === 'AbortError')) setError(String(cause)) } finally { setPending('') }
  }
  async function open(target = path) {
    const value = await action<{ project: FabricProject }>({ operation: 'project', projectPath: target.trim() })
    setProject(value.project); sessionStorage.setItem('modcrafting-view-project', value.project.path)
    setEnvironment(await action({ operation: 'environment', projectPath: value.project.path }))
    if (value.project.valid) await loadProfile(value.project.path)
  }
  async function loadProfile(projectPath?: string) {
    const value = await action<{ profile: TestProfile }>({ operation: 'profile_read', ...(projectPath ? { projectPath } : {}) })
    setProfile(value.profile)
  }

  async function switchSession(next: string) {
    if (!next || next === sessionId) return
    setPending('切换会话')
    try { const readOnly = await selectSession(next); setSessionId(next); setError(''); setNotice(readOnly ? '已切换到已结束任务，只能查看历史报告。' : '已切换到所选任务会话。') }
    catch (cause) { setError(String(cause)) }
    finally { setPending('') }
  }
  async function switchMember(next: string) {
    if (!next || next === currentTask?.activeMemberId) return
    await run('切换成员', async () => {
      const value = await action<{ session: TaskSession }>({ operation: 'select_member', memberId: next })
      const target = value.session.projectPath
      if (!target) return
      setPath(target); sessionStorage.setItem('modcrafting-view-project', target)
      await open(target)
      setNotice(`已切换到成员 ${next}。`)
    })
  }
  async function submitQuickFeedback(summary: string, panel: PanelId) {
    await action({ operation: 'feedback_add', kind: 'issue_pin', panel, summary })
    await refresh()
  }
  async function openReportJob(jobId: string) {
    await run('读取报告', async () => {
      const value = await request(`/api/report/${encodeURIComponent(jobId)}`)
      setReport(value)
      setActiveModule('reports')
    })
  }
  function navigate(module: PanelId) { setActiveModule(module); setFollowAgent(false); sessionStorage.setItem(`modcrafting-follow:${sessionId}`, 'false') }
  function follow() {
    setFollowAgent(true); sessionStorage.setItem(`modcrafting-follow:${sessionId}`, 'true')
    const recommendation = currentTask?.recommendedModules[0]
    setActiveModule(recommendation && isPanelId(recommendation) ? recommendation : 'overview')
  }

  const connected = connection === '工作台已连接', readOnly = currentTask?.status === 'ended', disabled = Boolean(pending) || !connected || readOnly
  const workspaceKind = currentTask?.workspaceKind ?? 'mod'
  const revisions = runtime.revisions
  const targetId = project?.loader && project.minecraftVersion ? `${project.loader}@${project.minecraftVersion}` : 'fabric@1.21.4'
  const runningJobs = sessionJobs.filter((job) => job.status === 'running').length
  const failedJobs = sessionJobs.filter((job) => job.status === 'failed').length

  // A panel that is not part of this workspace kind must never stay selected.
  useEffect(() => {
    if (!panelGroups(workspaceKind).some((group) => group.entries.some((entry) => entry.id === activeModule))) setActiveModule('overview')
  }, [workspaceKind, activeModule])

  function overview() {
    return <MissionOverviewPanel
      path={path}
      setPath={setPath}
      project={project}
      environment={environment}
      disabled={disabled}
      jobs={sessionJobs}
      projectRevision={revisions?.project}
      onOpen={() => void run('打开工程', () => open(path))}
      onPrepare={() => void run('准备离线资料', async () => {
        const value = await action<{ ok: boolean }>({ operation: 'prepare', projectPath: project?.path })
        setNotice(value.ok ? '离线知识资料已就绪。' : '部分资料未准备好，请检查网络或环境状态。')
        setEnvironment(await action({ operation: 'environment', projectPath: project?.path }))
      })}
      onQuickBuild={(nextTask) => void run(`执行 ${nextTask}`, async () => {
        if (!project?.valid) return
        setTask(nextTask)
        await action({ operation: 'build', projectPath: project.path, task: nextTask })
        setNotice(`已启动 Gradle ${nextTask}，正在实时推流编译日志…`)
      })}
      onNavigate={navigate}
      onFeedbackSent={(msg) => setNotice(`已发送给 AI：${msg}`)}
    />
  }

  function buildView() {
    const buildJobs = sessionJobs.filter(job => job.kind === 'build').toReversed()
    return <div className="studio-stack">
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h2><IconWrench size="sm" />构建与编译诊断</h2>
            <p className="muted">使用工程自带 Gradle Wrapper 与受控 Daemon；失败时自动解析 javac / Mixin / 映射表冲突并给出修复建议。</p>
          </div>
          <div className="row wrap">
            <button disabled={disabled || !project?.valid} onClick={() => void run('快速编译', async () => { setTask('compileJava'); await action({ operation: 'build', projectPath: project!.path, task: 'compileJava' }) })}>compileJava</button>
            <button disabled={disabled || !project?.valid} onClick={() => void run('完整构建', async () => { setTask('build'); await action({ operation: 'build', projectPath: project!.path, task: 'build' }) })}>build</button>
            <button disabled={disabled || !project?.valid} onClick={() => void run('生成客户端', async () => { setTask('classes'); await action({ operation: 'build', projectPath: project!.path, task: 'classes' }) })}>classes</button>
          </div>
        </div>
        <div className="row wrap">
          <label className="grow">自定义 Gradle 任务<input value={task} onChange={event => setTask(event.target.value)} /></label>
          <button className="primary" disabled={disabled || !project?.valid} onClick={() => void run('启动构建', async () => { await action({ operation: 'build', projectPath: project!.path, task }) })}><IconPlay size="sm" />开始构建</button>
        </div>
      </section>
      <section className="studio-card">
        <h3>本会话构建记录 ({buildJobs.length})</h3>
        {buildJobs.length === 0 ? <p className="muted">暂无构建任务。点击上方「compileJava」即可极速检查 Java 语法与 API 映射。</p> : buildJobs.map(job => <Job key={job.id} job={job} onStop={() => void run('停止任务', async () => { await action({ operation: 'stop', jobId: job.id }) })} onReport={() => {}} />)}
      </section>
    </div>
  }

  function gameView() {
    return <div className="studio-stack">
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h2><IconGamepad size="sm" />Minecraft 实时运行台</h2>
            <p className="muted">独立隔离测试存档，自动跳过首次引导与实验性世界提示；运行中支持热重载贴图/模型与 JDWP 代码热替换。</p>
          </div>
          <div className="row wrap">
            <button className="primary" disabled={disabled || !project?.valid || Boolean(runningGame)} onClick={() => void run('准备测试游戏', async () => { const value = await action<{ instanceId: string; preparationJobId: string }>({ operation: 'run', projectPath: project!.path }); setInstanceId(value.instanceId); setNotice(`已启动准备作业 ${value.preparationJobId}`) })}><IconPlay size="sm" />启动测试世界</button>
            <button disabled={disabled || !game?.canRunTests} onClick={() => void run('热重载资源', async () => { await action({ operation: 'reload_assets', ...(instanceId ? { instanceId } : {}) }); setNotice('已触发游戏内资源与数据包热重载！') })}><IconRefresh size="sm" />热重载资源</button>
            <button disabled={disabled || !runningGame} onClick={() => void run('Java 热替换', async () => { const res = await action<{ ok?: boolean; message?: string; error?: string }>({ operation: 'hotswap', ...(instanceId ? { instanceId } : {}) }); setNotice(res.message || res.error || '热替换请求已执行。') })}><IconZap size="sm" />JDWP 热替换</button>
            <button disabled={disabled || !selected || !runningGame} onClick={() => void run('停止游戏', async () => { await action({ operation: 'stop', jobId: selected!.jobId }) })}><IconStop size="sm" />停止游戏</button>
          </div>
        </div>
        {game && <div className="preparation-card"><div className="row"><strong>准备进度</strong><Badge value={game.canRunTests ? 'PASS' : game.preparation.phase === 'failed' ? 'FAIL' : 'running'} /><span>{game.preparation.phase}</span></div>{game.preparation.blockedReason && <p className="error">{game.preparation.blockedReason}</p>}{game.preparation.screen && <p className="muted">当前界面：{String(game.preparation.screen.simpleName || game.preparation.screen.kind || '读取中')}</p>}{game.message && !game.canRunTests && <p className="muted">{game.message}</p>}<p>{game.canRunTests ? '专用测试世界已就绪，可以进入“测试”运行场景或直接热重载。' : '准备过程中不需要重复启动客户端。'}</p></div>}
      </section>
      {game?.bridgeReady && ControlPanel()}
      <section className="studio-card profile-panel"><h2>本会话的游戏设置</h2><p className="muted">修改后下次启动生效，不会改动正在运行的游戏。测试地图和复制存档都保存在当前会话目录。</p>
        <div className="profile-grid"><label>游戏语言<select value={profile.language} onChange={event => setProfile(old => ({ ...old, language: event.target.value as TestProfile['language'] }))}><option value="zh_cn">简体中文</option><option value="en_us">English</option></select></label>
          <label>窗口分辨率<select value={`${profile.window.width}x${profile.window.height}`} onChange={event => { const [width, height] = event.target.value.split('x').map(Number); setProfile(old => ({ ...old, window: { width, height } })) }}>{['1280x720', '1600x900', '1920x1080'].map(value => <option key={value}>{value}</option>)}</select></label>
          <label>视距（区块）<input type="number" min={2} max={32} value={profile.renderDistance} onChange={event => setProfile(old => ({ ...old, renderDistance: Number(event.target.value) }))} /></label><label>最高帧率<input type="number" min={30} max={240} value={profile.maxFps} onChange={event => setProfile(old => ({ ...old, maxFps: Number(event.target.value) }))} /></label>
          <label>主音量（%）<input type="number" min={0} max={100} value={profile.volumePercent} onChange={event => setProfile(old => ({ ...old, volumePercent: Number(event.target.value) }))} /></label>
          <label>地图来源<select value={profile.map.source} onChange={event => setProfile(old => ({ ...old, map: { ...old.map, source: event.target.value as TestProfile['map']['source'] } }))}><option value="generated">新建测试地图</option><option value="save_copy">复制现有存档（原存档只读）</option></select></label>
          <label>地图地形<select disabled={profile.map.source === 'save_copy'} value={profile.map.terrain} onChange={event => setProfile(old => ({ ...old, map: { ...old.map, terrain: event.target.value as TestProfile['map']['terrain'] } }))}><option value="flat">平地</option><option value="normal">普通地形</option></select></label>
          <label>地图种子<input disabled={profile.map.source === 'save_copy'} value={profile.map.seed} onChange={event => setProfile(old => ({ ...old, map: { ...old.map, seed: event.target.value } }))} /></label>
          {profile.map.source === 'save_copy' && <label className="wide">要复制的存档目录<input value={profile.map.sourcePath || ''} onChange={event => setProfile(old => ({ ...old, map: { ...old.map, sourcePath: event.target.value } }))} placeholder="包含 level.dat 的存档目录" /></label>}
          <label>游戏模式<select value={profile.gameMode} onChange={event => setProfile(old => ({ ...old, gameMode: event.target.value as TestProfile['gameMode'] }))}><option value="creative">创造</option><option value="survival">生存</option><option value="adventure">冒险</option></select></label>
          <label>难度<select value={profile.difficulty} onChange={event => setProfile(old => ({ ...old, difficulty: event.target.value as TestProfile['difficulty'] }))}>{[['peaceful', '和平'], ['easy', '简单'], ['normal', '普通'], ['hard', '困难']].map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
        </div>
        <label className="check"><input type="checkbox" checked={profile.allowCommands} onChange={event => setProfile(old => ({ ...old, allowCommands: event.target.checked }))} />允许测试命令</label>
        <label className="check"><input type="checkbox" checked={saveProjectDefault} onChange={event => setSaveProjectDefault(event.target.checked)} />保存为此工程默认配置</label>
        <button disabled={disabled} onClick={() => void run('保存测试设置', async () => { const value = await action<{ savedAsProjectDefault: boolean }>({ operation: 'profile_write', projectPath: project?.path, profile, saveAsProjectDefault: saveProjectDefault }); setNotice(value.savedAsProjectDefault ? '已保存本会话设置，并更新工程默认配置。' : '已保存本会话设置；下次启动时生效。') })}>保存设置</button>
        {selected && <details><summary>实例信息</summary><p>{selected.projectPath}</p><code>{selected.gameDirectory}</code><p>实例 ID：{selected.instanceId}</p></details>}
      </section>
    </div>
  }

  function ControlPanel() {
    const control = game?.control
    const mode = control?.mode ?? 'off'
    const modeLabel = mode === 'ai' ? 'AI 控制中' : mode === 'manual' ? '手动接管中' : '未启用'
    const last = control?.lastAction
    const seconds = last ? Math.max(0, Math.round((Date.now() - last.at) / 1000)) : 0
    async function takeover(next: 'take' | 'release') {
      const value = await action<{ control: GameRuntimeStatus['control'] }>({ operation: 'takeover', action: next, ...(instanceId ? { instanceId } : {}) })
      if (game) setGame({ ...game, control: value.control })
      setNotice(next === 'take' ? '已手动接管游戏；AI 操作已暂停。' : '已交还 AI 控制，测试将继续。')
    }
    return <section className="studio-card control-panel"><h2>游戏控制接管</h2>
      <div className="row"><span className={`control-mode control-${mode}`}>{modeLabel}</span>{control && !control.reachable && <small className="muted">暂时读不到实时状态，显示最近一次结果</small>}</div>
      <p className="muted">窗口在后台静默运行，不抢焦点也不捕获鼠标。游戏内也可随时按 F9 接管或交还。</p>
      {mode === 'ai' && last && <p className="muted">最近操作：{last.label} · {seconds} 秒前</p>}
      {control?.pausedTest && <p className="error">测试已暂停，等待交还 AI 控制（已暂停 {control.pausedTest.pauses} 次）。</p>}
      {control?.hint && <p className="muted">{control.hint}</p>}
      <div className="row">
        <button disabled={disabled || !game?.bridgeReady || mode === 'manual'} onClick={() => void run('手动接管', async () => takeover('take'))}>手动接管</button>
        <button disabled={disabled || !game?.bridgeReady || mode !== 'manual'} onClick={() => void run('交还 AI 控制', async () => takeover('release'))}>交还 AI 控制</button>
      </div>
    </section>
  }

  function testsView() {
    return <div className="studio-stack">
      <VisualTestsPanel
        specText={spec}
        setSpecText={setSpec}
        game={game}
        snapshot={snapshot}
        image={image}
        disabled={disabled}
        onRunTest={() => void run('运行游戏测试', async () => { await action({ operation: 'test', ...(instanceId ? { instanceId } : {}), spec: JSON.parse(spec) }) })}
        onSnapshot={() => void run('获取游戏快照', async () => { setSnapshot(await action({ operation: 'snapshot', ...(instanceId ? { instanceId } : {}) })) })}
        onScreenshot={() => void run('获取游戏截图', async () => { const value = await action<{ image: string }>({ operation: 'screenshot', ...(instanceId ? { instanceId } : {}) }); setImage(value.image) })}
      />
      {game?.bridgeReady && ControlPanel()}
      <section className="studio-card">
        <h3>本会话测试任务</h3>
        {sessionJobs.filter(job => job.kind === 'minecraft_prepare' || job.kind === 'game_test').toReversed().map(job => (
          <Job key={job.id} job={job} onStop={() => void run('停止任务', async () => { await action({ operation: 'stop', jobId: job.id }) })} onReport={() => void openReportJob(job.id)} />
        ))}
      </section>
    </div>
  }

  function reportsView() {
    const testJobs = sessionJobs.filter(job => job.kind === 'game_test').toReversed()
    return <div className="studio-stack">
      <VisualReportsPanel report={report} onDownload={() => download(report, 'modcrafting-game-test.json')} />
      <section className="studio-card">
        <h3>本会话历史测试报告 ({testJobs.length})</h3>
        {testJobs.length === 0 ? <p className="muted">这个会话还没有测试报告。在「测试」面板执行真机测试后会自动归档于此。</p> : testJobs.map(job => (
          <Job key={job.id} job={job} onStop={() => void run('停止任务', async () => { await action({ operation: 'stop', jobId: job.id }) })} onReport={() => void openReportJob(job.id)} />
        ))}
      </section>
    </div>
  }

  // Adding a panel is a registry entry plus one renderer here; the Record makes a
  // missing renderer a compile error instead of a blank tab at runtime.
  const renderers: Record<PanelId, () => ReactNode> = {
    overview,
    content: () => <ContentEditor key={`${sessionId}:content:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} />,
    textures: () => <NativeTextureStudio key={`${sessionId}:textures:${project!.path}`} projectPath={project!.path} modId={project!.modId!} disabled={disabled} projectRevision={revisions?.project} />,
    paint: () => <TextureWorkspace key={`${sessionId}:paint:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} />,
    recipe: () => <DataLangStudio key={`${sessionId}:recipe:${project!.path}`} projectPath={project!.path} modId={project!.modId!} disabled={disabled} projectRevision={revisions?.project} />,
    gui: () => <GuiEditor key={`${sessionId}:gui:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} />,
    model: () => <McModelStudio key={`${sessionId}:model:${project!.path}`} projectPath={project!.path} modId={project!.modId!} disabled={disabled} projectRevision={revisions?.project} />,
    quest: () => <QuestPanel key={`${sessionId}:quest:${currentTask?.workspacePath || path}:${currentTask?.activeMemberId || ''}`} workspacePath={currentTask?.workspacePath || path} memberId={currentTask?.activeMemberId} readOnly={readOnly} revision={revisions?.quest} />,
    pack: () => <PackPanel key={`${sessionId}:pack:${currentTask?.workspacePath || path}`} workspacePath={currentTask?.workspacePath || path} initialTargetId={targetId} readOnly={readOnly} revision={revisions?.pack} />,
    discover: () => <DiscoverPanel key={`${sessionId}:discover:${targetId}`} workspacePath={currentTask?.workspacePath || path} initialTargetId={targetId} readOnly={readOnly} />,
    baseline: () => <BaselinePanel key={`${sessionId}:baseline:${targetId}`} workspacePath={currentTask?.workspacePath || path} initialTargetId={targetId} readOnly={readOnly} revision={revisions?.workspace} />,
    bridge: () => <BridgePanel key={`${sessionId}:bridge:${currentTask?.workspacePath || path}`} workspacePath={currentTask?.workspacePath || path} readOnly={readOnly} />,
    transform: () => <TransformPanel key={`${sessionId}:transform:${currentTask?.workspacePath || path}`} workspacePath={currentTask?.workspacePath || path} readOnly={readOnly} revision={revisions?.workspace} />,
    build: buildView,
    replay: () => <BuildReplayPanel key={`${sessionId}:replay:${project!.path}`} projectPath={project!.path} readOnly={readOnly} revision={revisions?.workspace} />,
    game: gameView,
    tests: testsView,
    reports: reportsView,
    activity: () => <ActivityPanel events={runtime.events || []} />
  }
  const moduleContent = (() => {
    const meta = PANEL_META[activeModule]
    if (meta.requiresProject && !project?.valid) {
      return <PanelEmptyState title={meta.label} description={meta.hint ?? '请先关联一个有效工程。'} hint="工程路径可以在“概览”里打开；当 AI 创建或关联脚手架后，工作台会通过 SSE 自动解锁全部面板。" />
    }
    return renderers[activeModule]()
  })()

  const header = <header className="workbench-header">
    <div className="brand">
      <span className="brand-mark">M</span>
      <div><strong>ModCrafting</strong><span>Live Mod Studio</span></div>
    </div>
    <div className="task-bar">
      <label>任务会话
        <select aria-label="任务会话" value={sessionId} onChange={event => void switchSession(event.target.value)}>
          {(runtime.sessions || []).map((value: TaskSession) => <option key={value.sessionId} value={value.sessionId}>{value.name}{value.status === 'ended' ? ' · 已结束' : ''} · {value.phase}</option>)}
        </select>
      </label>
      <div>
        <strong>{currentTask?.name || '当前任务'}</strong>
        <small>{project?.modId || currentTask?.projectPath || '等待关联工程'} · {sessionId.slice(0, 8)}</small>
      </div>
    </div>
    <div className="header-state">
      {project?.valid && <button className="header-quick" disabled={disabled} onClick={() => void run('快速编译', async () => { await action({ operation: 'build', projectPath: project.path, task: 'compileJava' }); setNotice('已启动 compileJava') })}><IconWrench size="xs" />编译</button>}
      {runningGame && <button className="header-quick" disabled={disabled} onClick={() => void run('热重载资源', async () => { await action({ operation: 'reload_assets', ...(instanceId ? { instanceId } : {}) }); setNotice('资源热重载已触发') })}><IconRefresh size="xs" />热重载</button>}
      <span className={`sse-pill ${connected ? 'connected' : 'error'}`} role="status"><i className="sse-dot" />{readOnly ? '已结束 · 只读' : connection}</span>
      <button disabled={readOnly} aria-pressed={followAgent} onClick={followAgent ? () => { setFollowAgent(false); sessionStorage.setItem(`modcrafting-follow:${sessionId}`, 'false') } : follow}>{followAgent ? '跟随 AI：开' : '跟随 AI：关'}</button>
      <button className="icon-btn" title={theme === 'dark' ? '切换浅色主题' : '切换深色主题'} onClick={() => setTheme((prev) => prev === 'dark' ? 'light' : 'dark')}>
        {theme === 'dark' ? <IconSun size="sm" /> : <IconMoon size="sm" />}
      </button>
    </div>
  </header>

  const banners = <>
    {error && <div role="alert" className="message error top-message">{error}<button onClick={() => setError('')}>收起</button></div>}
    {(pending || notice) && <div role="status" className="message top-message">{pending ? `${pending}…` : notice}</div>}
  </>

  return <WorkbenchShell
    active={activeModule}
    context={{
      kind: workspaceKind,
      targetId,
      workspacePath: currentTask?.workspacePath || path,
      phase: currentTask?.phase || '',
      jobCount: sessionJobs.length,
      runningJobs,
      failedJobs,
      readOnly,
      recommended: currentTask?.recommendedModules ?? [],
      members: runtime.workspaceMembers ?? [],
      activeMemberId: currentTask?.activeMemberId,
      pendingFeedback: currentTask?.pendingUserActions ?? [],
      ...(disabled ? {} : { onSelectMember: (next: string) => void switchMember(next), onQuickFeedback: submitQuickFeedback })
    }}
    header={header}
    banners={banners}
    onNavigate={navigate}
  >
    <div className="module-heading">
      <div>
        <p className="eyebrow">{project?.minecraftVersion ? `${(project.loader ?? 'fabric').toUpperCase()} ${project.minecraftVersion}${project.mapping ? ` · ${project.mapping.toUpperCase()}` : ''}` : 'MODCRAFTING STUDIO'}</p>
        <h1>{PANEL_META[activeModule].label}</h1>
      </div>
      <div>
        <strong>{currentTask?.phase || '等待任务阶段'}</strong>
        <small>Agent 推荐：{currentTask?.recommendedModules.map(id => panelLabel(id)).join('、') || '概览'}</small>
      </div>
    </div>
    <PanelHost panelKey={`${sessionId}:${activeModule}`} title={PANEL_META[activeModule].label}>{moduleContent}</PanelHost>
    <details className="panel diagnostics"><summary>诊断与日志 · {sessionJobs.length} 个会话任务</summary>{sessionJobs.toReversed().map(job => <Job key={job.id} job={job} onStop={() => void run('停止任务', async () => { await action({ operation: 'stop', jobId: job.id }) })} onReport={() => void openReportJob(job.id)} />)}</details>
  </WorkbenchShell>
}
