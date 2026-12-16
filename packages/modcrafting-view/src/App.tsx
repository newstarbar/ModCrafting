import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { CoreEnvironmentStatus, FabricProject, GameRuntimeStatus, JobSnapshot, BridgeResult, TaskSession } from '../../modcrafting-core/src/contracts.ts'
import { DEFAULT_TEST_PROFILE, gameTestTemplate, type TestProfile } from '../../modcrafting-core/src/domain.ts'
import { isPanelId, type PanelId } from '../../modcrafting-core/src/panels.ts'
import { action, request, state, initialProject, initialView, hasExplicitInitialView, currentSession, selectSession, subscribeEvents, type BrowserState } from './client.ts'
import { IconFolder, IconWrench, IconGamepad, IconPlay, IconSquare as IconStop } from './Icon.tsx'
import { RecipeEditor } from './RecipeEditor.tsx'
import { ContentEditor } from './ContentEditor.tsx'
import { GuiEditor } from './GuiEditor.tsx'
import { TextureStudio } from './TextureStudio.tsx'
import { TextureWorkspace } from './TextureWorkspace.tsx'
import { ModelEditor } from './ModelEditor.tsx'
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

const labels: Record<string, string> = { build: '构建', minecraft: 'Minecraft', minecraft_prepare: '准备测试世界', game_test: '游戏测试', running: '进行中', completed: '已完成', failed: '失败', stopped: '已停止', interrupted: '服务重启时中断', present: '已准备', missing: '尚未准备', invalid: '需要更新或修复', PASS: '通过', FAIL: '未通过', INCONCLUSIVE: '暂时无法验证' }
const empty: BrowserState = { contractVersion: 1, jobs: [], instances: [] }
function Badge({ value }: { value: string }) { return <span title={value} className={`badge badge-${value}`}>{labels[value] || value}</span> }
function download(value: unknown, name: string) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a'); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function Job({ job, onStop, onReport }: { job: JobSnapshot; onStop: () => void; onReport: () => void }) {
  const verdict = typeof job.result?.verdict === 'string' ? job.result.verdict : ''
  return <article className="job"><div className="row"><strong>{labels[job.kind] || job.kind}</strong><Badge value={job.status} />{verdict && <Badge value={verdict} />}<time>{new Date(job.startedAt).toLocaleTimeString()}</time>
    {job.status === 'running' && <button onClick={onStop}><IconStop size="sm" />停止</button>}{typeof job.result?.reportPath === 'string' && <button onClick={onReport}>查看报告</button>}</div>
    {(job.error || job.code) && <details className="error"><summary>发生了什么？</summary><p>{job.code} · {job.error}</p></details>}
    {job.result?.preparation && <p className="muted">准备阶段：{String((job.result.preparation as Record<string, unknown>).phase || '详情见结果')}</p>}
    {!!job.output.length && <details><summary>诊断日志 · 最近 {job.output.length} 行</summary><pre>{job.output.join('\n')}</pre></details>}
    {!!job.result && <details><summary>执行结果</summary><pre>{JSON.stringify(job.result, null, 2)}</pre></details>}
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
  const [task, setTask] = useState('build')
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
  const [followAgent, setFollowAgent] = useState(() => sessionStorage.getItem(`modcrafting-follow:${currentSession()}`) !== 'false')
  const [activeModule, setActiveModule] = useState<PanelId>(() => (isPanelId(initialView) ? initialView : 'overview'))
  const lastOpenedPath = useRef('')
  const prevSessionId = useRef(sessionId)

  const currentTask = runtime.sessions?.find(value => value.sessionId === sessionId)
  const sessionJobs = runtime.jobs.filter(value => value.sessionId === sessionId || !value.sessionId)
  const selected = runtime.instances.find(value => value.instanceId === instanceId && value.sessionId === sessionId)
  const runningGame = selected && sessionJobs.some(value => value.id === selected.jobId && value.status === 'running')
  const worldName = snapshot?.data.worldName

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
        if (followAgent && session?.recommendedModules[0] && isPanelId(session.recommendedModules[0])) setActiveModule(session.recommendedModules[0])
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
        if (updated.sessionId === sessionId && followAgent && updated.recommendedModules[0] && isPanelId(updated.recommendedModules[0])) {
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
        // If a project folder was just scaffolded by the AI, re-inspect automatically so all panels unlock.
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
  }, [sessionId, followAgent])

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

  // A panel that is not part of this workspace kind must never stay selected:
  // switching from a pack to a single mod would otherwise leave a blank page.
  useEffect(() => {
    if (!panelGroups(workspaceKind).some((group) => group.entries.some((entry) => entry.id === activeModule))) setActiveModule('overview')
  }, [workspaceKind, activeModule])

  function overview() { return <>
    {!project && <section className="panel"><h2>先选择工程</h2><p className="muted">描述任务后，Agent 可以为当前会话创建或关联工程；已有工程可从下面打开。</p></section>}
    <section className="panel"><h2><IconFolder />工程与环境</h2>
      <form className="row project-form" onSubmit={event => { event.preventDefault(); void run('检查工程', open) }}><label className="grow">Fabric 工程路径<input value={path} onChange={event => setPath(event.target.value)} placeholder="输入工程文件夹绝对路径" /></label><button className="primary" disabled={disabled || !path.trim()}>打开工程</button></form>
      {project && <div className="project-info"><strong>{project.modId || '未识别 mod ID'}</strong><Badge value={project.valid ? 'PASS' : 'FAIL'} /><span>{project.minecraftVersion}</span><code>{project.path}</code>{project.errors.map(value => <p className="error" key={value}>{value}</p>)}</div>}
      <div className="row"><button disabled={disabled} onClick={() => void run('检查环境', async () => setEnvironment(await action({ operation: 'environment', projectPath: project?.path })))}>刷新环境</button><button disabled={disabled} onClick={() => void run('准备资料', async () => { const value = await action<{ ok: boolean }>({ operation: 'prepare', projectPath: project?.path }); setNotice(value.ok ? '离线知识资料已准备好。游戏测试组件随插件提供。' : '部分资料未准备好，请查看环境信息。'); setEnvironment(await action({ operation: 'environment', projectPath: project?.path })) })}>准备离线资料</button></div>
      {environment && <details className="environment-details"><summary>环境详情</summary><div className="checks"><div><span>系统 JDK 21</span><Badge value={environment.java.ok ? 'PASS' : 'FAIL'} /><small>{environment.java.version || environment.java.error}</small></div><div><span>工程 Wrapper</span><Badge value={environment.gradleWrapper ? 'PASS' : 'FAIL'} /></div><div><span>游戏测试桥</span><Badge value={game?.bridgeReady ? 'PASS' : 'INCONCLUSIVE'} /><small>{game?.bridgeReady ? '已连接；仍需等世界准备完成' : '等待 Minecraft 启动'}</small></div></div>{environment.remediation.map(value => <p className="error" key={value}>{value}</p>)}<details><summary>资源目录</summary><code>{environment.paths.dataRoot}</code>{environment.assets.map(value => <div className="row asset" key={value.name}><strong>{value.name}</strong><Badge value={value.status} /><code>{value.path}</code></div>)}</details></details>}
    </section>
    <section className="panel"><h2>当前任务</h2><p>{currentTask?.phase || '等待 Agent 更新任务状态'}</p><p className="muted">推荐工作区：{currentTask?.recommendedModules.map(id => panelLabel(id)).join('、') || '概览'}</p><div className="row"><button onClick={() => navigate('content')}>编辑内容</button><button onClick={() => navigate('game')}>准备游戏</button><button onClick={() => navigate('reports')}>查看本会话报告</button></div></section>
  </> }

  function buildView() { return <>
    <section className="panel"><h2><IconWrench />构建模组</h2><p className="muted">使用工程自带 Wrapper。相同工程的构建会排队，避免两个会话同时改写 build 目录。</p><div className="row"><label className="grow">Gradle 任务<input value={task} onChange={event => setTask(event.target.value)} /></label><button className="primary" disabled={disabled || !project?.valid} onClick={() => void run('启动构建', async () => { await action({ operation: 'build', projectPath: project!.path, task }) })}><IconPlay size="sm" />开始构建</button></div></section>
    <section className="panel"><h2>构建任务</h2>{sessionJobs.filter(job => job.kind === 'build').toReversed().map(job => <Job key={job.id} job={job} onStop={() => void run('停止任务', async () => { await action({ operation: 'stop', jobId: job.id }) })} onReport={() => {}} />)}</section>
  </> }

  function gameView() { return <>
    <section className="panel"><h2><IconGamepad />测试游戏</h2><p>启动会使用当前会话的独立游戏目录，并自动处理首次启动提示，准备专用测试世界。游戏桥接连上后，仍需等“可以开始测试”。</p>
      <div className="row"><button className="primary" disabled={disabled || !project?.valid || Boolean(runningGame)} onClick={() => void run('准备测试游戏', async () => { const value = await action<{ instanceId: string; preparationJobId: string }>({ operation: 'run', projectPath: project!.path }); setInstanceId(value.instanceId); setNotice(`已启动准备作业 ${value.preparationJobId}`) })}><IconPlay size="sm" />启动并准备测试世界</button><button disabled={disabled || !selected || !runningGame} onClick={() => void run('停止游戏', async () => { await action({ operation: 'stop', jobId: selected!.jobId }) })}><IconStop size="sm" />停止当前游戏</button></div>
      {game && <div className="preparation-card"><div className="row"><strong>准备进度</strong><Badge value={game.canRunTests ? 'PASS' : game.preparation.phase === 'failed' ? 'FAIL' : 'running'} /><span>{game.preparation.phase}</span></div>{game.preparation.blockedReason && <p className="error">{game.preparation.blockedReason}</p>}{game.preparation.screen && <p className="muted">当前界面：{String(game.preparation.screen.simpleName || game.preparation.screen.kind || '读取中')}</p>}{game.message && !game.canRunTests && <p className="muted">{game.message}</p>}<p>{game.canRunTests ? '专用测试世界已就绪，可以进入“测试”运行场景。' : '准备过程中不需要重复启动客户端。'}</p></div>}
    </section>
    {game?.bridgeReady && ControlPanel()}
    <section className="panel profile-panel"><h2>本会话的游戏设置</h2><p className="muted">修改后下次启动生效，不会改动正在运行的游戏。测试地图和复制存档都保存在当前会话目录。</p>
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
  </> }

  function ControlPanel() {
    const control = game?.control
    const mode = control?.mode ?? 'off'
    const modeLabel = mode === 'ai' ? 'AI 控制中' : mode === 'manual' ? '手动接管中' : '未启用'
    const last = control?.lastAction
    const seconds = last ? Math.max(0, Math.round((Date.now() - last.at) / 1000)) : 0
    async function takeover(next: 'take' | 'release') {
      const value = await action<{ control: GameRuntimeStatus['control'] }>({ operation: 'takeover', action: next })
      if (game) setGame({ ...game, control: value.control })
      setNotice(next === 'take' ? '已手动接管游戏；AI 操作已暂停。' : '已交还 AI 控制，测试将继续。')
    }
    return <section className="panel control-panel"><h2>游戏控制</h2>
      <div className="row"><span className={`control-mode control-${mode}`}>{modeLabel}</span>{control && !control.reachable && <small className="muted">暂时读不到实时状态，显示最近一次结果</small>}</div>
      <p className="muted">窗口可以在后台运行，不会抢焦点，也不会捕获鼠标。游戏内也可以按 F9 接管或交还。</p>
      {mode === 'ai' && last && <p className="muted">最近操作：{last.label} · {seconds} 秒前</p>}
      {control?.pausedTest && <p className="error">测试已暂停，等待交还 AI 控制（已暂停 {control.pausedTest.pauses} 次）。</p>}
      {control?.hint && <p className="muted">{control.hint}</p>}
      <div className="row">
        <button disabled={disabled || !game?.bridgeReady || mode === 'manual'} onClick={() => void run('手动接管', async () => takeover('take'))}>手动接管</button>
        <button disabled={disabled || !game?.bridgeReady || mode !== 'manual'} onClick={() => void run('交还 AI 控制', async () => takeover('release'))}>交还 AI 控制</button>
      </div>
    </section>
  }

  function testsView() { return <>
    <section className="panel"><h2>游戏内验证</h2><p>先等游戏准备状态变为“可开始测试”。如果准备失败，页面会显示停在哪一步、游戏画面和处理建议。</p><div className="row"><Badge value={game?.canRunTests ? 'PASS' : game?.preparation.phase === 'failed' ? 'FAIL' : 'INCONCLUSIVE'} /><span>{game?.canRunTests ? '可以开始测试' : game?.message || '测试环境尚未就绪'}</span><button disabled={disabled || !game?.canRunTests} onClick={() => void run('获取游戏快照', async () => { setSnapshot(await action({ operation: 'snapshot', ...(instanceId ? { instanceId } : {}) })) })}>刷新快照</button><button disabled={disabled || !game?.bridgeReady} onClick={() => void run('获取游戏截图', async () => { const value = await action<{ image: string }>({ operation: 'screenshot', ...(instanceId ? { instanceId } : {}) }); setImage(value.image) })}>截图</button></div>
      {snapshot && <details><summary>快照 · {String(worldName || '读取中')}</summary><pre>{JSON.stringify(snapshot.data, null, 2)}</pre></details>}{image && <figure><img src={image} alt="Minecraft 当前游戏画面" /><figcaption>截图用于辅助查看，不单独代表测试通过。</figcaption></figure>}
      <div className="row"><button disabled={disabled} onClick={() => void run('读取测试模板', async () => { const value = await action<{ spec: unknown }>({ operation: 'template', featureType: 'player_interaction' }); setSpec(JSON.stringify(value.spec, null, 2)) })}>恢复有效模板</button><button disabled={disabled || !game?.canRunTests} onClick={() => void run('运行游戏测试', async () => { await action({ operation: 'test', ...(instanceId ? { instanceId } : {}), spec: JSON.parse(spec) }) })}>运行测试</button></div>
      <label className="spec">测试场景<textarea value={spec} onChange={event => setSpec(event.target.value)} spellCheck={false} rows={15} /></label>
    </section>
    {game?.bridgeReady && ControlPanel()}
    <section className="panel"><h2>本会话测试任务</h2>{sessionJobs.filter(job => job.kind === 'minecraft_prepare' || job.kind === 'game_test').toReversed().map(job => <Job key={job.id} job={job} onStop={() => void run('停止任务', async () => { await action({ operation: 'stop', jobId: job.id }) })} onReport={() => void run('读取报告', async () => setReport(await request(`/api/report/${encodeURIComponent(job.id)}`))) } />)}</section>
  </> }

  function reportsView() { return <section className="panel"><h2>当前会话报告</h2><p className="muted">只显示这个任务会话的测试结果与诊断记录。</p>{sessionJobs.filter(job => job.kind === 'game_test').toReversed().map(job => <Job key={job.id} job={job} onStop={() => void run('停止任务', async () => { await action({ operation: 'stop', jobId: job.id }) })} onReport={() => void run('读取报告', async () => setReport(await request(`/api/report/${encodeURIComponent(job.id)}`))) } />)}{!sessionJobs.some(job => job.kind === 'game_test') && <p className="muted">这个会话还没有测试报告。</p>}{report !== undefined && <div className="report"><div className="row"><h3>测试报告</h3><button onClick={() => download(report, 'modcrafting-game-test.json')}>下载 JSON</button><button onClick={() => setReport(undefined)}>收起</button></div><pre>{JSON.stringify(report, null, 2)}</pre></div>}</section> }

  function jobsView() { return <section className="panel"><h2>本会话构建</h2>{sessionJobs.filter(job => job.kind === 'build').toReversed().map(job => <Job key={job.id} job={job} onStop={() => void run('停止任务', async () => { await action({ operation: 'stop', jobId: job.id }) })} onReport={() => {}} />)}</section> }
  // Adding a panel is a registry entry plus one renderer here; the Record makes a
  // missing renderer a compile error instead of a blank tab at runtime.
  const renderers: Record<PanelId, () => ReactNode> = {
    overview,
    content: () => <ContentEditor key={`${sessionId}:content:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} />,
    textures: () => <TextureStudio key={`${sessionId}:textures:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} />,
    paint: () => <TextureWorkspace key={`${sessionId}:paint:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} />,
    recipe: () => <RecipeEditor key={`${sessionId}:recipe:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} />,
    gui: () => <GuiEditor key={`${sessionId}:gui:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} />,
    model: () => <ModelEditor key={`${sessionId}:model:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} />,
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
    // One guard for every project-scoped panel, so the renderers can assume a
    // valid project instead of each repeating its own empty state.
    if (meta.requiresProject && !project?.valid) {
      return <PanelEmptyState title={meta.label} description={meta.hint ?? '请先关联一个有效工程。'} hint="工程路径可以在“概览”里打开；当前会话也可以由 Agent 创建工程后再回到这里。" />
    }
    return renderers[activeModule]()
  })()

  const header = <header className="workbench-header"><div className="brand"><span className="brand-mark">M</span><div><strong>ModCrafting</strong><span>Fabric 工作台</span></div></div>
    <div className="task-bar"><label>任务会话<select aria-label="任务会话" value={sessionId} onChange={event => void switchSession(event.target.value)}>{(runtime.sessions || []).map((value: TaskSession) => <option key={value.sessionId} value={value.sessionId}>{value.name}{value.status === 'ended' ? ' · 已结束' : ''} · {value.phase}</option>)}</select></label><div><strong>{currentTask?.name || '当前任务'}</strong><small>{project?.modId || currentTask?.projectPath || '未关联工程'} · {sessionId.slice(0, 8)}</small></div></div>
    <div className="header-state"><span className={connected ? 'connected' : 'error'} role="status">● {readOnly ? '已结束 · 只读' : connection}</span><button disabled={readOnly} aria-pressed={followAgent} onClick={followAgent ? () => { setFollowAgent(false); sessionStorage.setItem(`modcrafting-follow:${sessionId}`, 'false') } : follow}>{followAgent ? '跟随 Agent：开' : '跟随 Agent：关'}</button></div>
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
      ...(disabled ? {} : { onSelectMember: (next: string) => void switchMember(next) })
    }}
    header={header}
    banners={banners}
    onNavigate={navigate}
  >
    <div className="module-heading"><div><p className="eyebrow">{project?.minecraftVersion ? `FABRIC ${project.minecraftVersion}` : 'MODCRAFTING FABRIC'}</p><h1>{PANEL_META[activeModule].label}</h1></div><div><strong>{currentTask?.phase || '等待任务阶段'}</strong><small>Agent 推荐：{currentTask?.recommendedModules.map(id => panelLabel(id)).join('、') || '概览'}</small></div></div>
    <PanelHost panelKey={`${sessionId}:${activeModule}`} title={PANEL_META[activeModule].label}>{moduleContent}</PanelHost>
    <details className="panel diagnostics"><summary>诊断与日志 · {sessionJobs.length} 个会话任务</summary>{sessionJobs.toReversed().map(job => <Job key={job.id} job={job} onStop={() => void run('停止任务', async () => { await action({ operation: 'stop', jobId: job.id }) })} onReport={() => void run('读取报告', async () => setReport(await request(`/api/report/${encodeURIComponent(job.id)}`))) } />)}</details>
  </WorkbenchShell>
}
