import { MODCRAFTING_LOGO_DATA_URL } from './brand-logo.ts'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { CoreEnvironmentStatus, FabricProject, GameRuntimeStatus, JobSnapshot, BridgeResult, SourceJourneyState, TaskSession } from '../../modcrafting-core/src/contracts.ts'
import type { BuildDiagnostic } from '../../modcrafting-core/src/api-intel/diagnostics-parser.ts'
import { DEFAULT_TEST_PROFILE, gameTestTemplate, type TestProfile } from '../../modcrafting-core/src/domain.ts'
import { isPanelId, PANEL_IDS, type PanelId } from '../../modcrafting-core/src/panels.ts'
import { action, request, state, initialProject, initialView, hasExplicitInitialView, currentSession, selectSession, subscribeEvents, subscribeHashChange, type BrowserState } from './client.ts'
import { IconGamepad, IconMessage, IconMoon, IconPlay, IconRefresh, IconSearch, IconSquare as IconStop, IconSun, IconTerminal, IconWrench, IconZap, PanelIcon } from './Icon.tsx'
import { ContentEditor } from './ContentEditor.tsx'
import { GuiEditor } from './GuiEditor.tsx'
import { TextureWorkspace } from './TextureWorkspace.tsx'
import { CommandPalette, type CommandPaletteItem } from './shell/CommandPalette.tsx'
import { PanelHost } from './shell/PanelHost.tsx'
import { PANEL_META, SCOPE_LABELS, panelGroups, visiblePanels } from './shell/registry.ts'
import { PanelEmptyState } from './shell/PanelState.tsx'
import { WorkbenchShell } from './shell/WorkbenchShell.tsx'
import { QuestPanel } from './panels/quest/QuestPanel.tsx'
import { DiscoverPanel } from './panels/discover/DiscoverPanel.tsx'
import { BaselinePanel } from './panels/baseline/BaselinePanel.tsx'
import { PackPanel } from './panels/pack/PackPanel.tsx'
import { BridgePanel } from './panels/bridge/BridgePanel.tsx'
import { TransformPanel } from './panels/transform/TransformPanel.tsx'
import { BuildReplayPanel } from './panels/build/BuildReplayPanel.tsx'
import { MissionOverviewPanel } from './panels/studio/MissionOverviewPanel.tsx'
import { PlanStudioPanel } from './panels/studio/PlanStudioPanel.tsx'
import { ReportsGalleryPanel } from './panels/studio/ReportsGalleryPanel.tsx'
import { ProcessFilmPanel } from './panels/film/ProcessFilmPanel.tsx'
import { CollaborationHubPanel } from './panels/studio/CollaborationHubPanel.tsx'
import { NativeTextureStudio } from './panels/studio/NativeTextureStudio.tsx'
import { McModelStudio } from './panels/studio/McModelStudio.tsx'
import { DataLangStudio } from './panels/studio/DataLangStudio.tsx'
import { VisualTestsPanel } from './panels/studio/GameTestDeck.tsx'
import { SourcePanel } from './panels/source/SourcePanel.tsx'
import { PluginUpdateBanner, PluginUpdateButton, usePluginUpdate } from './PluginUpdate.tsx'
import { AtlasPanel } from './panels/atlas/AtlasPanel.tsx'
import { formatUiError, isAbortError, safeLocalGet, safeLocalSet, safeSessionGet, safeSessionSet } from './ui-utils.ts'

const labels: Record<string, string> = {
  build: '构建', minecraft: 'Minecraft', minecraft_prepare: '准备测试世界', game_test: '游戏测试',
  running: '进行中', completed: '已完成', failed: '失败', stopped: '已停止', interrupted: '服务重启时中断',
  present: '已准备', missing: '尚未准备', invalid: '需要更新或修复',
  PASS: '通过', FAIL: '未通过', INCONCLUSIVE: '暂时无法验证'
}

const PREP_PHASE_LABELS: Record<string, string> = {
  starting_client: '正在启动客户端进程…',
  waiting_bridge: '等待 Observer V2 桥接就绪…',
  handling_first_run: '处理首次启动引导…',
  waiting_title_screen: '等待标题界面加载…',
  checking_world: '检查测试世界归属…',
  loading_world: '正在加载测试世界…',
  test_ready: '专用测试世界已就绪',
  failed: '上次准备未完成',
  stopped: '客户端未运行'
}

const empty: BrowserState = { contractVersion: 1, jobs: [], instances: [] }

type PendingLeave =
  | { kind: 'panel'; target: PanelId; opts?: { subTab?: string; assetId?: string } }
  | { kind: 'session'; sessionId: string }

function Badge({ value }: { value: string }) {
  return <span title={value} className={`badge badge-${value}`}>{labels[value] || value}</span>
}

function Job({ job, onStop, onReport }: { job: JobSnapshot; onStop: () => void; onReport?: () => void }) {
  const verdict = typeof job.result?.verdict === 'string' ? job.result.verdict : ''
  const diagnostics = (Array.isArray(job.result?.diagnostics) ? job.result.diagnostics : []) as BuildDiagnostic[]
  return (
    <article className="job">
      <div className="row">
        <strong>{labels[job.kind] || job.kind}</strong>
        <Badge value={job.status} />
        {verdict && <Badge value={verdict} />}
        <time>{new Date(job.startedAt).toLocaleTimeString()}</time>
        {job.status === 'running' && <button type="button" onClick={onStop}><IconStop size="sm" />停止</button>}
        {onReport && typeof job.result?.reportPath === 'string' && <button type="button" onClick={onReport}>查看报告</button>}
      </div>
      {(job.error || job.code) && (
        <details className="error"><summary>发生了什么？</summary><p>{job.code} · {job.error}</p></details>
      )}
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
      {!!job.output.length && (
        <details open={job.status === 'running'}>
          <summary>诊断日志 · 最近 {job.output.length} 行</summary>
          <pre className="live-log">{job.output.join('\n')}</pre>
        </details>
      )}
    </article>
  )
}

export function App() {
  const [sessionId, setSessionId] = useState(currentSession())
  const [path, setPath] = useState(initialProject || '')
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
  const [cmdInput, setCmdInput] = useState('')
  const [cmdOutput, setCmdOutput] = useState('')
  const [error, setError] = useState('')
  const [connection, setConnection] = useState('连接中')
  const [pending, setPending] = useState('')
  const [notice, setNotice] = useState('')
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [feedbackRevision, setFeedbackRevision] = useState(0)
  const [filmTick, setFilmTick] = useState(0)
  const [openPlanComments, setOpenPlanComments] = useState(0)
  const [workspaceModeOverride, setWorkspaceModeOverride] = useState<'mod' | 'modpack' | undefined>()
  const [deepLink, setDeepLink] = useState<{ subTab?: string; assetId?: string }>({})
  const [theme, setTheme] = useState<'dark' | 'light'>(() => safeLocalGet('modcrafting-theme') === 'light' ? 'light' : 'dark')
  const [followAgent, setFollowAgent] = useState(() => safeSessionGet(`modcrafting-follow:${currentSession()}`) !== 'false')
  const followAgentRef = useRef(followAgent)
  followAgentRef.current = followAgent
  const [activeModule, setActiveModule] = useState<PanelId>(() => (isPanelId(initialView) ? initialView : 'overview'))
  const activeModuleRef = useRef(activeModule)
  activeModuleRef.current = activeModule
  const [pendingSourceNav, setPendingSourceNav] = useState<PanelId>()
  const [pendingLeave, setPendingLeave] = useState<PendingLeave>()
  const [dirtyPanels, setDirtyPanels] = useState<Set<PanelId>>(() => new Set())
  const dirtyPanelsRef = useRef(dirtyPanels)
  dirtyPanelsRef.current = dirtyPanels
  const [sourceJourney, setSourceJourney] = useState<SourceJourneyState>()
  const lastOpenedPath = useRef('')
  const prevSessionId = useRef(sessionId)
  const endedFilmShown = useRef('')
  const openSeqRef = useRef(0)
  const connectedRef = useRef(false)
  const pluginUpdate = usePluginUpdate()

  const currentTask = runtime.sessions?.find((value) => value.sessionId === sessionId)
  const currentTaskRef = useRef(currentTask)
  currentTaskRef.current = currentTask
  const projectRef = useRef(project)
  projectRef.current = project
  const viewer = Boolean(runtime.viewer)
  const viewerRef = useRef(viewer)
  viewerRef.current = viewer
  const wasViewer = useRef(false)

  const setPanelDirty = useCallback((panel: PanelId, isDirty: boolean) => {
    setDirtyPanels((prev) => {
      if (prev.has(panel) === isDirty) return prev
      const next = new Set(prev)
      if (isDirty) next.add(panel)
      else next.delete(panel)
      return next
    })
  }, [])

  const dirtyCallbacks = useMemo(() => {
    const map = {} as Record<PanelId, (dirty: boolean) => void>
    for (const id of PANEL_IDS) {
      map[id] = (dirty: boolean) => setPanelDirty(id, dirty)
    }
    return map
  }, [setPanelDirty])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    safeLocalSet('modcrafting-theme', theme)
  }, [theme])

  // Auto-dismiss transient success notices after 6.5s so banners never pile up.
  useEffect(() => {
    if (!notice || pending) return
    const timer = window.setTimeout(() => setNotice(''), 6500)
    return () => window.clearTimeout(timer)
  }, [notice, pending])

  // Global workbench shortcuts: Cmd/Ctrl+K for Command Palette; Escape closes drawer.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((openState) => !openState)
        return
      }
      if (event.key === 'Escape' && !event.defaultPrevented && drawerOpen && !paletteOpen) {
        setDrawerOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawerOpen, paletteOpen])

  // Support live SPA hash changes without forcing full page reload
  useEffect(() => subscribeHashChange(({ view, project: nextProj, sessionId: nextSid }) => {
    if (nextSid && nextSid !== sessionId) void switchSession(nextSid, true)
    if (view && isPanelId(view)) {
      setPendingLeave(undefined)
      setActiveModule(view)
    }
    if (nextProj) {
      setPath(nextProj)
      void open(nextProj).catch(() => {})
    }
  }), [sessionId])

  const sessionJobs = runtime.jobs.filter((value) => value.sessionId === sessionId || !value.sessionId)
  const selected = runtime.instances.find((value) => value.instanceId === instanceId && value.sessionId === sessionId)
  const runningGame = Boolean(selected && sessionJobs.some((value) => value.id === selected.jobId && value.status === 'running'))
  const connected = connection === '工作台已连接'
  connectedRef.current = connected
  const readOnly = currentTask?.status === 'ended' || viewer
  const disabled = Boolean(pending) || !connected || readOnly
  const workspaceKind = workspaceModeOverride ?? currentTask?.workspaceKind ?? 'mod'
  const revisions = runtime.revisions
  const targetId = project?.loader && project.minecraftVersion ? `${project.loader}@${project.minecraftVersion}` : 'fabric@1.21.4'
  const runningJobs = sessionJobs.filter((job) => job.status === 'running').length
  const failedJobs = sessionJobs.filter((job) => job.status === 'failed').length
  const unreadFeedbackCount = (currentTask?.pendingUserActions ?? []).filter((item) => !item.acknowledgedAt).length
  const effectiveWorkspacePath = currentTask?.workspacePath || currentTask?.projectPath || path.trim()

  function pickSessionInstance(instances: BrowserState['instances'], sid: string) {
    const owned = instances.filter((row) => row.sessionId === sid)
    setInstanceId((current) => current && owned.some((row) => row.instanceId === current) ? current : owned.at(-1)?.instanceId || '')
  }

  /**
   * Auto-navigation must not pull someone out of the source journey mid-read,
   * while following the live lens, or while editing unsaved drafts. Record the
   * recommendation in-place so the page offers a non-disruptive "go see" action.
   */
  function autoNavigate(target: PanelId) {
    const current = activeModuleRef.current
    const protectedView = current === 'source' || current === 'atlas' || dirtyPanelsRef.current.has(current)
    if (protectedView && target !== current) {
      setPendingSourceNav(target)
      return
    }
    setPendingSourceNav(undefined)
    setActiveModule(target)
  }

  async function refresh() {
    const value = await state(); setRuntime(value); setConnection('工作台已连接')
    pickSessionInstance(value.instances, sessionId)
    const session = value.sessions?.find((row) => row.sessionId === sessionId)
    if (session?.status === 'ended') showEndedFilm(sessionId)
    else if (!viewerRef.current && followAgentRef.current && session?.recommendedModules[0] && isPanelId(session.recommendedModules[0])) {
      autoNavigate(session.recommendedModules[0])
    }
  }

  /** When a task session ends, surface its archived process reel once without trapping navigation. */
  function showEndedFilm(id: string) {
    if (viewerRef.current || endedFilmShown.current === id) return
    endedFilmShown.current = id
    if (activeModuleRef.current !== 'film' && !dirtyPanelsRef.current.has(activeModuleRef.current)) {
      setActiveModule('film')
      setNotice('任务已结束，已生成开发过程回放。')
    }
  }

  // Primary real-time transport: SSE event stream with visibility-aware 15s fallback sync.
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
        setFeedbackRevision((n) => n + 1)
        const session = value.sessions?.find((row) => row.sessionId === sessionId)
        if (session?.status === 'ended') showEndedFilm(sessionId)
        else if (!viewerRef.current && followAgentRef.current && session?.recommendedModules[0] && isPanelId(session.recommendedModules[0])) {
          autoNavigate(session.recommendedModules[0])
        }
        pickSessionInstance(value.instances, sessionId)
      } catch (cause) {
        if (active && !isAbortError(cause)) setConnection(`连接中断：${formatUiError(cause)}`)
      } finally { busy = false }
    }
    void syncState()
    // Auto-check JDK/environment immediately on landing so Overview never shows "未检查".
    void action<CoreEnvironmentStatus>({ operation: 'environment' }).then((env) => { if (active) setEnvironment(env) }).catch(() => {})

    const unsubscribe = subscribeEvents(sessionId, {
      onConnected: () => { if (active) { setConnection('工作台已连接'); void syncState(); void pluginUpdate.refresh() } },
      onDisconnected: (reason) => { if (active) setConnection(reason) },
      onReconnectedSession: (nextId) => { if (active) setSessionId(nextId) },
      onSessionUpdated: (updated) => {
        if (!active) return
        setRuntime((prev) => {
          const list = prev.sessions ?? []
          const exists = list.some((row) => row.sessionId === updated.sessionId)
          return { ...prev, sessions: exists ? list.map((row) => row.sessionId === updated.sessionId ? updated : row) : [updated, ...list] }
        })
        if (updated.sessionId === sessionId && updated.status === 'ended') {
          showEndedFilm(sessionId)
        } else if (!viewerRef.current && updated.sessionId === sessionId && followAgentRef.current && updated.recommendedModules[0] && isPanelId(updated.recommendedModules[0])) {
          autoNavigate(updated.recommendedModules[0])
        }
      },
      onActivity: (entry) => {
        if (!active) return
        setRuntime((prev) => ({ ...prev, events: [...(prev.events ?? []).slice(-199), entry] }))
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
      onFsChanged: ({ revisions: nextRevisions }) => {
        if (!active) return
        if (nextRevisions) setRuntime((prev) => ({ ...prev, revisions: nextRevisions }))
        const liveTask = currentTaskRef.current
        const liveProject = projectRef.current
        if (liveTask?.projectPath && (!liveProject || !liveProject.valid)) {
          void open(liveTask.projectPath).catch(() => {})
        }
      },
      onNavigate: ({ view, projectPath: nextPath }) => {
        if (!active) return
        if (followAgentRef.current && isPanelId(view)) autoNavigate(view)
        if (nextPath) {
          setPath(nextPath)
          void open(nextPath).catch(() => {})
        }
      },
      onFeedbackAdded: () => { setFeedbackRevision((n) => n + 1); void syncState() },
      onFeedbackAcknowledged: () => { setFeedbackRevision((n) => n + 1); void syncState() },
      onSourceUpdated: (journey) => { if (active) setSourceJourney(journey) },
      onFilmUpdated: (payload) => {
        if (!active) return
        setFilmTick((n) => n + 1)
        if (payload.summary) setRuntime((prev) => ({ ...prev, film: payload.summary }))
      },
      onPluginUpdate: (status) => { if (active) pluginUpdate.applyStatus(status) }
    })
    const onVisibility = () => {
      if (active && !document.hidden) void syncState()
    }
    document.addEventListener('visibilitychange', onVisibility)
    const fallbackTimer = setInterval(() => {
      if (document.hidden && connectedRef.current) return
      void syncState()
    }, 15_000)
    return () => {
      active = false
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisibility)
      clearInterval(fallbackTimer)
    }
  }, [sessionId])

  // Clear stale project path cleanly when switching sessions (prevents cross-session project hijack!).
  useEffect(() => {
    const switched = prevSessionId.current !== sessionId
    prevSessionId.current = sessionId
    if (!switched) return
    lastOpenedPath.current = ''
    openSeqRef.current += 1
    setProject(undefined); setGame(undefined); setSnapshot(undefined); setImage(''); setReport(undefined); setInstanceId(''); setWorkspaceModeOverride(undefined)
    setSourceJourney(undefined); setPendingSourceNav(undefined); setPendingLeave(undefined); setDirtyPanels(new Set())
    const session = runtime.sessions?.find((value) => value.sessionId === sessionId)
    setPath(session?.projectPath || session?.workspacePath || '')
    const recommended = session?.recommendedModules[0]
    setActiveModule(session?.status === 'ended' ? 'film' : (recommended && isPanelId(recommended) ? recommended : (hasExplicitInitialView && isPanelId(initialView) ? initialView : 'overview')))
    setFollowAgent(safeSessionGet(`modcrafting-follow:${sessionId}`) !== 'false')
    if (session?.projectPath && session.status !== 'ended' && !viewerRef.current) {
      void loadProfile(session.projectPath).catch(() => {})
    }
  }, [sessionId])

  // Auto-open ONLY the session's own bound project (or initialProject on initial boot).
  useEffect(() => {
    const bound = currentTask?.projectPath || currentTask?.workspacePath
    const target = bound || (lastOpenedPath.current === '' && initialProject ? initialProject : '')
    if (!target || !currentTask || currentTask.status === 'ended') return
    if (bound && bound !== path) setPath(bound)
    const sameOpened = lastOpenedPath.current.toLowerCase() === target.toLowerCase() && project !== undefined
    if (!sameOpened) {
      lastOpenedPath.current = target
      void open(target).catch(() => {})
    }
  }, [currentTask?.sessionId, currentTask?.projectPath, currentTask?.workspacePath, currentTask?.status])

  useEffect(() => {
    setGame(undefined); setSnapshot(undefined); setImage('')
    if (!instanceId || currentTask?.status === 'ended' || viewer) return
    let active = true, busy = false
    const poll = async () => {
      if (busy || document.hidden) return
      busy = true
      try {
        const value = await action<GameRuntimeStatus>({ operation: 'runtime', ...(instanceId ? { instanceId } : {}) })
        if (active) setGame(value)
      } catch { if (active) setGame(undefined) }
      finally { busy = false }
    }
    void poll(); const timer = setInterval(poll, 2500)
    return () => { active = false; clearInterval(timer) }
  }, [instanceId, sessionId, currentTask?.status, viewer])

  // Offline viewer: land on the process reel the first time takeover happens from a write-oriented panel.
  useEffect(() => {
    if (!viewer) { wasViewer.current = false; return }
    if (wasViewer.current) return
    wasViewer.current = true
    if (!['film', 'reports', 'tests', 'activity', 'plan', 'overview', 'source', 'atlas'].includes(activeModule)) setActiveModule('film')
  }, [viewer, activeModule])

  async function run(name: string, work: () => Promise<void>) {
    setPending(name); setError(''); setNotice('')
    try { await work(); await refresh() }
    catch (cause) { if (!isAbortError(cause)) setError(formatUiError(cause)) }
    finally { setPending('') }
  }

  async function open(target = path) {
    const cleaned = target.trim()
    if (!cleaned) return
    const seq = ++openSeqRef.current
    const value = await action<{ project: FabricProject; workspaceKind?: 'mod' | 'modpack' | 'empty' }>({ operation: 'project', projectPath: cleaned })
    if (seq !== openSeqRef.current) return
    setProject(value.project)
    if (value.workspaceKind === 'modpack') setWorkspaceModeOverride('modpack')
    const env = await action<CoreEnvironmentStatus>({ operation: 'environment', projectPath: value.project.path })
    if (seq !== openSeqRef.current) return
    setEnvironment(env)
    if (value.project.valid) await loadProfile(value.project.path)
  }

  async function loadProfile(projectPath?: string) {
    const value = await action<{ profile: TestProfile }>({ operation: 'profile_read', ...(projectPath ? { projectPath } : {}) })
    setProfile(value.profile)
  }

  async function switchSession(next: string, force = false) {
    if (!next || next === sessionId) return
    if (!force && dirtyPanelsRef.current.has(activeModuleRef.current)) {
      setPendingLeave({ kind: 'session', sessionId: next })
      return
    }
    setPendingLeave(undefined)
    setPending('切换会话')
    try {
      const nextReadOnly = await selectSession(next)
      setSessionId(next); setError('')
      setNotice(nextReadOnly ? '已切换到已结束任务（只读历史报告）。' : '已切换到所选任务会话。')
    } catch (cause) { setError(formatUiError(cause)) }
    finally { setPending('') }
  }

  async function switchMember(next: string) {
    if (!next || next === currentTask?.activeMemberId) return
    await run('切换成员', async () => {
      const value = await action<{ session: TaskSession }>({ operation: 'select_member', memberId: next })
      const target = value.session.projectPath
      if (!target) return
      setPath(target)
      await open(target)
      setNotice(`已切换到成员 ${next}。`)
    })
  }

  async function submitQuickFeedback(summary: string, panel: PanelId) {
    await action({ operation: 'feedback_add', kind: 'issue_pin', panel, summary })
    setFeedbackRevision((n) => n + 1)
    await refresh().catch(() => {})
  }

  async function deleteFeedbackItem(id: string) {
    try {
      await action({ operation: 'feedback_delete', ids: [id] })
      setFeedbackRevision((n) => n + 1)
      await refresh()
    } catch (cause) {
      setError(formatUiError(cause))
    }
  }

  async function ackFeedbackItems(ids?: string[]) {
    try {
      await action({ operation: 'feedback_ack', ...(ids ? { ids } : {}) })
      setFeedbackRevision((n) => n + 1)
      await refresh()
    } catch (cause) {
      setError(formatUiError(cause))
    }
  }

  async function openReportJob(jobId: string) {
    await run('读取报告', async () => {
      const value = await request(`/api/report/${encodeURIComponent(jobId)}`)
      setReport(value)
      setPendingLeave(undefined)
      setActiveModule('reports')
    })
  }

  function navigate(module: PanelId, opts?: { subTab?: string; assetId?: string; force?: boolean }) {
    if (!opts?.force && module !== activeModuleRef.current && dirtyPanelsRef.current.has(activeModuleRef.current)) {
      setPendingLeave({ kind: 'panel', target: module, opts: { subTab: opts?.subTab, assetId: opts?.assetId } })
      return
    }
    setPendingLeave(undefined)
    setDeepLink({ subTab: opts?.subTab, assetId: opts?.assetId })
    setPendingSourceNav(undefined)
    setActiveModule(module)
    setFollowAgent(false)
    safeSessionSet(`modcrafting-follow:${sessionId}`, 'false')
  }

  function confirmPendingLeave() {
    const actionPending = pendingLeave
    setPendingLeave(undefined)
    if (!actionPending) return
    if (actionPending.kind === 'panel') {
      navigate(actionPending.target, { ...actionPending.opts, force: true })
    } else {
      void switchSession(actionPending.sessionId, true)
    }
  }

  function follow() {
    setFollowAgent(true); setPendingSourceNav(undefined); safeSessionSet(`modcrafting-follow:${sessionId}`, 'true')
    const recommendation = currentTask?.recommendedModules[0]
    const target: PanelId = recommendation && isPanelId(recommendation) ? recommendation : 'overview'
    if (target !== activeModuleRef.current && dirtyPanelsRef.current.has(activeModuleRef.current)) {
      setPendingSourceNav(target)
      return
    }
    setActiveModule(target)
  }

  useEffect(() => {
    if (!panelGroups(workspaceKind, { includeLegacy: true }).some((group) => group.entries.some((entry) => entry.id === activeModule))) {
      setActiveModule('overview')
    }
  }, [workspaceKind, activeModule])

  const paletteItems = useMemo<CommandPaletteItem[]>(() => {
    const entries: CommandPaletteItem[] = []
    for (const { id, meta } of visiblePanels(workspaceKind)) {
      const needsProject = Boolean(meta.requiresProject && !project?.valid)
      const isCurrent = id === activeModule
      const isDirty = dirtyPanels.has(id)
      entries.push({
        id: `panel:${id}`,
        group: `面板 · ${SCOPE_LABELS[meta.scope]}`,
        label: meta.label,
        description: meta.hint,
        keywords: `${id} ${meta.scope} ${SCOPE_LABELS[meta.scope]}`,
        badge: isDirty ? '未保存' : isCurrent ? '当前' : needsProject ? '需工程' : undefined,
        icon: <PanelIcon id={id} size="sm" />,
        onSelect: () => navigate(id)
      })
    }
    entries.push(
      {
        id: 'action:refresh',
        group: '常用操作',
        label: '刷新工作台与会话状态',
        description: '从本地服务同步最新作业、会话与修订号',
        keywords: 'refresh reload sync',
        icon: <IconRefresh size="sm" />,
        disabled: Boolean(pending),
        onSelect: () => { void run('刷新状态', async () => { await refresh() }) }
      },
      {
        id: 'action:compile',
        group: '常用操作',
        label: '快速编译 Java (compileJava)',
        description: '快速检查语法、API 映射与 Mixin 声明',
        keywords: 'build compile gradle java',
        icon: <IconWrench size="sm" />,
        disabled: disabled || !project?.valid,
        onSelect: () => {
          void run('快速编译', async () => {
            if (!project?.valid) return
            await action({ operation: 'build', projectPath: project.path, task: 'compileJava' })
            setNotice('已启动 compileJava，正在实时推流编译日志…')
          })
        }
      },
      {
        id: 'action:build-jar',
        group: '常用操作',
        label: '完整打包构建 (build JAR)',
        description: '执行 Gradle build 生成可运行的模组 JAR',
        keywords: 'build jar package gradle',
        icon: <IconPlay size="sm" />,
        disabled: disabled || !project?.valid,
        onSelect: () => {
          void run('完整打包', async () => {
            if (!project?.valid) return
            await action({ operation: 'build', projectPath: project.path, task: 'build' })
            setNotice('已启动 Gradle build，完成后可在构建页查看产物。')
          })
        }
      },
      {
        id: 'action:reload-assets',
        group: '常用操作',
        label: '游戏内热重载资源与数据包',
        description: '客户端就绪时立即触发 /reload，无需重启游戏',
        keywords: 'reload assets texture recipe hot',
        icon: <IconZap size="sm" />,
        disabled: disabled || !game?.canRunTests,
        onSelect: () => {
          void run('热重载资源', async () => {
            await action({ operation: 'reload_assets', ...(instanceId ? { instanceId } : {}) })
            setNotice('已触发游戏内资源与数据包热重载！')
          })
        }
      },
      {
        id: 'action:drawer',
        group: '界面视图',
        label: drawerOpen ? '收起 AI 协作与上下文抽屉' : '打开 AI 协作与上下文抽屉',
        description: '查看待处理反馈、快速留言或复制交接提示词',
        keywords: 'ai drawer collab feedback',
        icon: <IconMessage size="sm" />,
        onSelect: () => setDrawerOpen((v) => !v)
      },
      {
        id: 'action:theme',
        group: '界面视图',
        label: theme === 'dark' ? '切换到浅色主题' : '切换到深色主题',
        description: '在深色与浅色外观之间切换',
        keywords: 'theme dark light color',
        icon: theme === 'dark' ? <IconSun size="sm" /> : <IconMoon size="sm" />,
        onSelect: () => setTheme((prev) => prev === 'dark' ? 'light' : 'dark')
      },
      {
        id: 'action:mode',
        group: '界面视图',
        label: workspaceKind === 'modpack' ? '切换到单模组创作视图' : '切换到整合包管理视图',
        description: '在单模组与整合包导航分组之间切换',
        keywords: 'modpack mode workspace switch',
        icon: <PanelIcon id={workspaceKind === 'modpack' ? 'overview' : 'pack'} size="sm" />,
        onSelect: () => {
          const nextKind = workspaceKind === 'modpack' ? 'mod' : 'modpack'
          setWorkspaceModeOverride(nextKind)
          if (nextKind === 'modpack' && activeModuleRef.current === 'overview') navigate('pack')
        }
      }
    )
    for (const session of runtime.sessions ?? []) {
      if (session.sessionId === sessionId) continue
      entries.push({
        id: `session:${session.sessionId}`,
        group: '切换任务会话',
        label: `${session.name}${session.status === 'ended' ? '（已结束）' : ''}`,
        description: `${session.sessionId.slice(0, 8)} · ${session.phase || session.status}`,
        keywords: `session ${session.sessionId} ${session.name}`,
        badge: session.status === 'ended' ? '只读' : '进行中',
        icon: <IconGamepad size="sm" />,
        onSelect: () => { void switchSession(session.sessionId) }
      })
    }
    return entries
  }, [workspaceKind, project, activeModule, dirtyPanels, pending, disabled, game?.canRunTests, instanceId, drawerOpen, theme, runtime.sessions, sessionId])

  function overview() {
    return <MissionOverviewPanel
      path={path}
      setPath={setPath}
      project={project}
      environment={environment}
      disabled={disabled}
      jobs={sessionJobs}
      projectRevision={revisions?.project}
      planRevision={revisions?.plan}
      onOpen={() => void run('打开目录', () => open(path))}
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
    />
  }

  function buildView() {
    const buildJobs = sessionJobs.filter((job) => job.kind === 'build').toReversed()
    return <div className="studio-stack">
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h2><IconWrench size="sm" />构建与编译诊断</h2>
            <p className="muted">使用工程自带 Gradle Wrapper 与受控 Daemon；失败时自动解析 javac / Mixin / 映射表冲突并给出修复建议。</p>
          </div>
          <div className="row wrap">
            <button type="button" disabled={disabled || !project?.valid} onClick={() => void run('快速编译', async () => { setTask('compileJava'); await action({ operation: 'build', projectPath: project!.path, task: 'compileJava' }) })}>compileJava</button>
            <button type="button" disabled={disabled || !project?.valid} onClick={() => void run('编译资源与类', async () => { setTask('classes'); await action({ operation: 'build', projectPath: project!.path, task: 'classes' }) })}>classes</button>
            <button type="button" className="primary" disabled={disabled || !project?.valid} onClick={() => void run('完整打包', async () => { setTask('build'); await action({ operation: 'build', projectPath: project!.path, task: 'build' }) })}>build (JAR)</button>
          </div>
        </div>
        <div className="row wrap">
          <label className="grow" style={{ margin: 0 }}>自定义 Gradle 任务<input disabled={disabled || !project?.valid} value={task} onChange={(event) => setTask(event.target.value)} /></label>
          <button type="button" className="primary" disabled={disabled || !project?.valid || !task.trim()} onClick={() => void run('启动构建', async () => { await action({ operation: 'build', projectPath: project!.path, task }) })}><IconPlay size="sm" />开始构建</button>
        </div>
      </section>
      <section className="studio-card">
        <h3>本会话构建记录 ({buildJobs.length})</h3>
        {buildJobs.length === 0
          ? <p className="muted">暂无构建任务。点击上方「compileJava」即可极速检查 Java 语法与 API 映射。</p>
          : buildJobs.map((job) => <Job key={job.id} job={job} onStop={() => void run('停止任务', async () => { await action({ operation: 'stop', jobId: job.id }) })} />)}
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
    return <section className="studio-card control-panel">
      <div className="studio-card-head" style={{ marginBottom: 8 }}>
        <div>
          <h3>游戏控制接管</h3>
          <p className="muted">窗口在后台静默运行，不抢焦点；游戏内按 F9 也可随时接管或交还。</p>
        </div>
        <div className="row">
          <span className={`control-mode control-${mode}`}>{modeLabel}</span>
          <button type="button" disabled={disabled || !game?.bridgeReady || mode === 'manual'} onClick={() => void run('手动接管', async () => takeover('take'))}>手动接管</button>
          <button type="button" disabled={disabled || !game?.bridgeReady || mode !== 'manual'} onClick={() => void run('交还 AI 控制', async () => takeover('release'))}>交还 AI</button>
        </div>
      </div>
      {mode === 'ai' && last && <small className="muted">最近操作：{last.label} · {seconds} 秒前</small>}
      {control?.pausedTest && <p className="error">测试已暂停，等待交还 AI 控制（已暂停 {control.pausedTest.pauses} 次）。</p>}
    </section>
  }

  function gameView() {
    const activeClientJob = selected ? sessionJobs.find((j) => j.id === selected.jobId) : undefined
    const phaseKey = game?.preparation.phase || (runningGame ? 'starting_client' : 'stopped')
    const phaseLabel = PREP_PHASE_LABELS[phaseKey] || phaseKey
    const statusBadge = game?.canRunTests ? 'PASS' : phaseKey === 'failed' ? 'FAIL' : !runningGame ? 'stopped' : 'running'
    const sessionInstances = runtime.instances.filter((i) => i.sessionId === sessionId)

    async function runConsoleCommand() {
      const raw = cmdInput.trim()
      if (!raw || disabled) return
      const cmd = raw.startsWith('/') ? raw : `/${raw}`
      setCmdOutput('执行中…')
      try {
        const res = await action<Record<string, unknown>>({ operation: 'command', command: cmd, ...(instanceId ? { instanceId } : {}) })
        setCmdOutput(JSON.stringify(res, null, 2))
        setCmdInput('')
      } catch (e) { setCmdOutput(formatUiError(e)) }
    }

    return <div className="studio-stack">
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h2><IconGamepad size="sm" />Minecraft 实时运行台</h2>
            <p className="muted">独立隔离测试存档，自动绕过实验性世界与 BackupPromptScreen 弹窗；支持资源热重载与 JDWP 代码热替换。</p>
          </div>
          <div className="row wrap">
            <button type="button" className="primary" disabled={disabled || !project?.valid || runningGame} onClick={() => void run('启动测试游戏', async () => { const value = await action<{ instanceId: string; preparationJobId: string }>({ operation: 'run', projectPath: project!.path }); setInstanceId(value.instanceId); setNotice(`已启动客户端与准备作业 ${value.preparationJobId}`) })}><IconPlay size="sm" />启动测试世界</button>
            <button type="button" disabled={disabled || !game?.canRunTests} onClick={() => void run('热重载资源', async () => { await action({ operation: 'reload_assets', ...(instanceId ? { instanceId } : {}) }); setNotice('已触发游戏内资源与数据包热重载！') })}><IconRefresh size="sm" />热重载资源</button>
            <button type="button" disabled={disabled || !runningGame} onClick={() => void run('Java 热替换', async () => { const res = await action<{ ok?: boolean; message?: string; error?: string }>({ operation: 'hotswap', ...(instanceId ? { instanceId } : {}) }); setNotice(res.message || res.error || '热替换请求已执行。') })}><IconZap size="sm" />JDWP 热替换</button>
            <button type="button" disabled={disabled || !selected || !runningGame} onClick={() => void run('停止游戏', async () => { await action({ operation: 'stop', jobId: selected!.jobId }) })}><IconStop size="sm" />停止游戏</button>
          </div>
        </div>

        <div className={`preparation-card prep-${statusBadge}`}>
          <div className="row between wrap">
            <div className="row">
              <strong>实例状态</strong>
              <Badge value={statusBadge} />
              <span>{phaseLabel}</span>
            </div>
            {sessionInstances.length > 1 && (
              <select aria-label="选择运行实例" value={instanceId} onChange={(e) => setInstanceId(e.target.value)} style={{ width: 'auto', margin: 0, maxWidth: 260 }}>
                {sessionInstances.toReversed().map((inst, idx) => (
                  <option key={inst.instanceId} value={inst.instanceId}>
                    实例 #{sessionInstances.length - idx} · {inst.instanceId.slice(-8)}
                  </option>
                ))}
              </select>
            )}
          </div>
          {game?.preparation.blockedReason && <p className="error" style={{ margin: '8px 0 0' }}>{game.preparation.blockedReason}</p>}
          {game?.preparation.screen && runningGame && <small className="muted">当前界面：{String(game.preparation.screen.simpleName || game.preparation.screen.kind || '读取中')}</small>}
          {game?.message && !game.canRunTests && game.message !== game.preparation.blockedReason && <p className="muted" style={{ margin: '6px 0 0' }}>{game.message}</p>}
        </div>

        {game?.bridgeReady && (
          <div className="studio-stack" style={{ marginTop: 14 }}>
            <div className="row wrap">
              <IconTerminal size="sm" />
              <input className="grow" aria-label="游戏控制台命令" disabled={disabled} value={cmdInput} onChange={(e) => setCmdInput(e.target.value)} placeholder="快速发送游戏命令（例如 /epicintro play first_join 或 /time set day）…" onKeyDown={(e) => { if (e.key === 'Enter') void runConsoleCommand() }} />
              <button type="button" className="primary" disabled={disabled || !cmdInput.trim()} onClick={() => void runConsoleCommand()}>执行命令</button>
            </div>
            {cmdOutput && <pre className="live-log">{cmdOutput}</pre>}
          </div>
        )}
      </section>

      {game?.bridgeReady && ControlPanel()}

      {activeClientJob && activeClientJob.output.length > 0 && (
        <section className="studio-card">
          <details open={runningGame}>
            <summary><strong>Minecraft 客户端实时日志（最近 {activeClientJob.output.length} 行）</strong></summary>
            <pre className="live-log" style={{ marginTop: 10 }}>{activeClientJob.output.slice(-80).join('\n')}</pre>
          </details>
        </section>
      )}

      <section className="studio-card profile-panel">
        <div className="studio-card-head">
          <div>
            <h3>本会话的游戏测试环境配置</h3>
            <p className="muted">修改后下次启动生效；开发渲染/电影演出类模组推荐一键切换「电影/视觉模式」。</p>
          </div>
          <div className="row wrap">
            <button type="button" disabled={disabled} onClick={() => setProfile(structuredClone(DEFAULT_TEST_PROFILE))}>标准测试 (720p 平地)</button>
            <button type="button" className="primary" disabled={disabled} onClick={() => setProfile({
              ...profile,
              window: { width: 1600, height: 900 },
              renderDistance: 12,
              maxFps: 120,
              volumePercent: 100,
              map: { source: 'generated', terrain: 'normal', seed: profile.map.seed || '20261216' },
              hideObserverHud: true
            })}>电影 / 视觉预设 (900p 普通地形 · 纯净视角)</button>
          </div>
        </div>
        <div className="profile-grid">
          <label>游戏语言<select disabled={disabled} value={profile.language} onChange={(event) => setProfile((old) => ({ ...old, language: event.target.value as TestProfile['language'] }))}><option value="zh_cn">简体中文</option><option value="en_us">English</option></select></label>
          <label>窗口分辨率<select disabled={disabled} value={`${profile.window.width}x${profile.window.height}`} onChange={(event) => { const [width, height] = event.target.value.split('x').map(Number); setProfile((old) => ({ ...old, window: { width, height } })) }}>{['1280x720', '1600x900', '1920x1080'].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label>视距（区块）<input disabled={disabled} type="number" min={2} max={32} value={profile.renderDistance} onChange={(event) => setProfile((old) => ({ ...old, renderDistance: Number(event.target.value) }))} /></label>
          <label>最高帧率<input disabled={disabled} type="number" min={30} max={240} value={profile.maxFps} onChange={(event) => setProfile((old) => ({ ...old, maxFps: Number(event.target.value) }))} /></label>
          <label>主音量（%）<input disabled={disabled} type="number" min={0} max={100} value={profile.volumePercent} onChange={(event) => setProfile((old) => ({ ...old, volumePercent: Number(event.target.value) }))} /></label>
          <label>地图来源<select disabled={disabled} value={profile.map.source} onChange={(event) => setProfile((old) => ({ ...old, map: { ...old.map, source: event.target.value as TestProfile['map']['source'] } }))}><option value="generated">新建测试地图</option><option value="save_copy">复制现有存档（原存档只读）</option></select></label>
          <label>地图地形<select disabled={disabled || profile.map.source === 'save_copy'} value={profile.map.terrain} onChange={(event) => setProfile((old) => ({ ...old, map: { ...old.map, terrain: event.target.value as TestProfile['map']['terrain'] } }))}><option value="flat">平地</option><option value="normal">普通地形</option></select></label>
          <label>地图种子<input disabled={disabled || profile.map.source === 'save_copy'} value={profile.map.seed} onChange={(event) => setProfile((old) => ({ ...old, map: { ...old.map, seed: event.target.value } }))} /></label>
          {profile.map.source === 'save_copy' && <label className="wide">要复制的存档目录<input disabled={disabled} value={profile.map.sourcePath || ''} onChange={(event) => setProfile((old) => ({ ...old, map: { ...old.map, sourcePath: event.target.value } }))} placeholder="包含 level.dat 的存档目录" /></label>}
          <label>游戏模式<select disabled={disabled} value={profile.gameMode} onChange={(event) => setProfile((old) => ({ ...old, gameMode: event.target.value as TestProfile['gameMode'] }))}><option value="creative">创造</option><option value="survival">生存</option><option value="adventure">冒险</option></select></label>
          <label>难度<select disabled={disabled} value={profile.difficulty} onChange={(event) => setProfile((old) => ({ ...old, difficulty: event.target.value as TestProfile['difficulty'] }))}>{[['peaceful', '和平'], ['easy', '简单'], ['normal', '普通'], ['hard', '困难']].map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
        </div>
        <div className="row wrap" style={{ gap: 18 }}>
          <label className="check"><input disabled={disabled} type="checkbox" checked={profile.allowCommands} onChange={(event) => setProfile((old) => ({ ...old, allowCommands: event.target.checked }))} />允许测试命令</label>
          <label className="check"><input disabled={disabled} type="checkbox" checked={Boolean(profile.hideObserverHud)} onChange={(event) => setProfile((old) => ({ ...old, hideObserverHud: event.target.checked }))} />隐藏 Observer 游戏内 AI 横幅（纯净画面）</label>
          <label className="check"><input disabled={disabled} type="checkbox" checked={saveProjectDefault} onChange={(event) => setSaveProjectDefault(event.target.checked)} />保存为此工程默认配置</label>
        </div>
        <div className="row" style={{ marginTop: 10 }}>
          <button type="button" className="primary" disabled={disabled} onClick={() => void run('保存测试设置', async () => { const value = await action<{ savedAsProjectDefault: boolean }>({ operation: 'profile_write', projectPath: project?.path, profile, saveAsProjectDefault: saveProjectDefault }); setNotice(value.savedAsProjectDefault ? '已保存本会话设置，并更新工程默认配置。' : '已保存本会话设置；下次启动时生效。') })}>保存设置</button>
        </div>
        {selected && <details><summary>实例目录与元数据</summary><p>{selected.projectPath}</p><code>{selected.gameDirectory}</code><p>实例 ID：{selected.instanceId}</p></details>}
      </section>
    </div>
  }

  function testsView() {
    const testOnlyJobs = sessionJobs.filter((job) => job.kind === 'game_test').toReversed()
    const prepJobs = sessionJobs.filter((job) => job.kind === 'minecraft_prepare')
    const prepFailed = prepJobs.filter((j) => j.status === 'failed').length
    const prepOk = prepJobs.filter((j) => j.status === 'completed').length

    return <div className="studio-stack">
      <VisualTestsPanel
        specText={spec}
        setSpecText={setSpec}
        game={game}
        snapshot={snapshot}
        image={image}
        disabled={disabled}
        projectPath={project?.path}
        onRunTest={(mode) => void run('运行游戏测试', async () => { await action({ operation: 'test', ...(instanceId ? { instanceId } : {}), mode, ...(project?.path ? { projectPath: project.path } : {}), spec: JSON.parse(spec) }) })}
        onSnapshot={() => void run('获取游戏快照', async () => { setSnapshot(await action({ operation: 'snapshot', ...(instanceId ? { instanceId } : {}) })) })}
        onScreenshot={(cleanHud) => void run('获取游戏截图', async () => { const value = await action<{ image: string }>({ operation: 'screenshot', ...(instanceId ? { instanceId } : {}), hideObserverHud: cleanHud }); setImage(value.image) })}
      />
      {game?.bridgeReady && ControlPanel()}
      <section className="studio-card">
        <div className="studio-card-head" style={{ marginBottom: 8 }}>
          <h3>本会话测试执行记录 ({testOnlyJobs.length})</h3>
          {prepJobs.length > 0 && <span className="pill">历史世界准备：成功 {prepOk} / 失败 {prepFailed}</span>}
        </div>
        {testOnlyJobs.length === 0
          ? <p className="muted">还没有 GameTest 运行记录；选择上方预设点击「执行测试」或使用帧序列录制，结果会自动归档至「报告」。</p>
          : testOnlyJobs.map((job) => <Job key={job.id} job={job} onStop={() => void run('停止任务', async () => { await action({ operation: 'stop', jobId: job.id }) })} onReport={() => void openReportJob(job.id)} />)}
      </section>
    </div>
  }

  const renderers: Record<PanelId, () => ReactNode> = {
    overview,
    source: () => <SourcePanel
      sessionId={sessionId}
      projectPath={project?.path || currentTask?.projectPath || (path.trim() || undefined)}
      readOnly={Boolean(readOnly)}
      viewer={Boolean(viewer)}
      liveJourney={sourceJourney}
      jobs={sessionJobs}
      agentSuggestion={pendingSourceNav ? { id: pendingSourceNav, label: PANEL_META[pendingSourceNav].label } : undefined}
      onGoToSuggestion={() => { const next = pendingSourceNav; setPendingSourceNav(undefined); if (next) navigate(next) }}
      onDismissSuggestion={() => { setPendingSourceNav(undefined); setFollowAgent(false); safeSessionSet(`modcrafting-follow:${sessionId}`, 'false') }}
    />,
    atlas: () => <AtlasPanel
      sessionId={sessionId}
      projectPath={project?.path || currentTask?.projectPath || (path.trim() || undefined)}
      liveJourney={sourceJourney}
      jobs={sessionJobs}
      agentSuggestion={pendingSourceNav ? { id: pendingSourceNav, label: PANEL_META[pendingSourceNav].label } : undefined}
      onGoToSuggestion={() => { const next = pendingSourceNav; setPendingSourceNav(undefined); if (next) navigate(next) }}
      onDismissSuggestion={() => { setPendingSourceNav(undefined); setFollowAgent(false); safeSessionSet(`modcrafting-follow:${sessionId}`, 'false') }}
    />,
    plan: () => <PlanStudioPanel workspacePath={effectiveWorkspacePath} disabled={disabled} planRevision={revisions?.plan} onPlanSummaryChange={setOpenPlanComments} onDirtyChange={dirtyCallbacks.plan} />,
    content: () => <ContentEditor key={`${sessionId}:content:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} readOnly={Boolean(readOnly)} onDirtyChange={dirtyCallbacks.content} />,
    textures: () => <NativeTextureStudio key={`${sessionId}:textures:${project!.path}`} projectPath={project!.path} modId={project!.modId!} disabled={disabled} projectRevision={revisions?.project} initialSubTab={deepLink.subTab} initialAssetId={deepLink.assetId} onDirtyChange={dirtyCallbacks.textures} />,
    paint: () => <TextureWorkspace key={`${sessionId}:paint:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} readOnly={Boolean(readOnly)} onDirtyChange={dirtyCallbacks.paint} />,
    recipe: () => <DataLangStudio key={`${sessionId}:recipe:${project!.path}`} projectPath={project!.path} modId={project!.modId!} disabled={disabled} projectRevision={revisions?.project} initialSubTab={deepLink.subTab} onDirtyChange={dirtyCallbacks.recipe} />,
    gui: () => <GuiEditor key={`${sessionId}:gui:${project!.path}`} projectPath={project!.path} modId={project!.modId!} revision={revisions?.project} readOnly={Boolean(readOnly)} onDirtyChange={dirtyCallbacks.gui} />,
    model: () => <McModelStudio key={`${sessionId}:model:${project!.path}`} projectPath={project!.path} modId={project!.modId!} disabled={disabled} projectRevision={revisions?.project} initialAssetId={deepLink.assetId} onDirtyChange={dirtyCallbacks.model} />,
    quest: () => <QuestPanel key={`${sessionId}:quest:${effectiveWorkspacePath}:${currentTask?.activeMemberId || ''}`} workspacePath={effectiveWorkspacePath} memberId={currentTask?.activeMemberId} readOnly={readOnly} revision={revisions?.quest} onDirtyChange={dirtyCallbacks.quest} />,
    pack: () => <PackPanel key={`${sessionId}:pack:${effectiveWorkspacePath}`} workspacePath={effectiveWorkspacePath} initialTargetId={targetId} readOnly={readOnly} revision={revisions?.pack} />,
    discover: () => <DiscoverPanel key={`${sessionId}:discover:${targetId}`} workspacePath={effectiveWorkspacePath} initialTargetId={targetId} readOnly={readOnly} />,
    baseline: () => <BaselinePanel key={`${sessionId}:baseline:${targetId}`} workspacePath={effectiveWorkspacePath} initialTargetId={targetId} readOnly={readOnly} revision={revisions?.workspace} />,
    bridge: () => <BridgePanel key={`${sessionId}:bridge:${effectiveWorkspacePath}`} workspacePath={effectiveWorkspacePath} readOnly={readOnly} />,
    transform: () => <TransformPanel key={`${sessionId}:transform:${effectiveWorkspacePath}`} workspacePath={effectiveWorkspacePath} readOnly={readOnly} revision={revisions?.workspace} />,
    build: buildView,
    replay: () => <BuildReplayPanel key={`${sessionId}:replay:${project!.path}`} projectPath={project!.path} readOnly={readOnly} revision={revisions?.workspace} />,
    game: gameView,
    tests: testsView,
    reports: () => <ReportsGalleryPanel projectPath={effectiveWorkspacePath || undefined} jobs={sessionJobs} initialReport={report} disabled={disabled} revision={revisions?.project} />,
    film: () => <ProcessFilmPanel sessionId={sessionId} projectPath={project?.path || currentTask?.projectPath || undefined} jobs={sessionJobs} readOnly={Boolean(readOnly)} revision={filmTick} summary={runtime.film} />,
    activity: () => <CollaborationHubPanel events={runtime.events || []} feedbackRevision={feedbackRevision} readOnly={Boolean(readOnly)} onNavigate={navigate} onFeedbackChanged={() => { setFeedbackRevision((n) => n + 1); void refresh().catch(() => {}) }} />
  }

  const moduleContent = (() => {
    const meta = PANEL_META[activeModule]
    if (meta.requiresProject && !project?.valid) {
      return <PanelEmptyState title={meta.label} description={meta.hint ?? '请先关联一个有效模组工程。'} hint="可在「总览」打开目录，或在「规划」先完成方案设计；AI 创建脚手架后工作台会通过 SSE 自动解锁全部面板。" />
    }
    return renderers[activeModule]()
  })()

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [activeModule, sessionId])

  const showTopAgentSuggestion = Boolean(pendingSourceNav && !new Set<PanelId>(['source', 'atlas']).has(activeModule))
  const sseShortLabel = readOnly ? '只读' : connected ? 'SSE 已连接' : connection === '连接中' ? '连接中…' : '连接中断'

  const header = (
    <header className="workbench-header workbench-topbar">
      <div className="brand">
        <span className="brand-mark brand-logo" aria-hidden="true"><img src={MODCRAFTING_LOGO_DATA_URL} alt="" /></span>
        <div><strong>ModCrafting</strong><span>Live Mod Studio</span></div>
      </div>
      <div className="task-bar">
        <select aria-label="任务会话" className="session-select" value={sessionId} onChange={(event) => void switchSession(event.target.value)}>
          {(runtime.sessions || []).map((value: TaskSession) => (
            <option key={value.sessionId} value={value.sessionId}>
              {value.name}{value.status === 'ended' ? '（已结束）' : ''} · {value.sessionId.slice(0, 6)}
            </option>
          ))}
        </select>
        <div className="header-mod-pill" title={effectiveWorkspacePath}>
          <strong>{project?.modId || currentTask?.name || '未加载工程'}</strong>
          <small>{project?.valid ? `${(project.loader ?? 'fabric').toUpperCase()} ${project.minecraftVersion}${project.mapping ? ` · ${project.mapping}` : ''}` : (currentTask?.phase?.slice(0, 28) || '就绪')}</small>
        </div>
      </div>
      <div className="header-state">
        <button type="button" className="header-quick" title="快速跳转与命令面板 (Ctrl/⌘+K)" onClick={() => setPaletteOpen(true)}>
          <IconSearch size="xs" />快速跳转
        </button>
        {project?.valid && (
          <button type="button" className="header-quick" disabled={disabled} onClick={() => void run('快速编译', async () => { await action({ operation: 'build', projectPath: project.path, task: 'compileJava' }); setNotice('已启动 compileJava') })}>
            <IconWrench size="xs" />编译
          </button>
        )}
        {game?.canRunTests && (
          <button type="button" className="header-quick" disabled={disabled} onClick={() => void run('热重载资源', async () => { await action({ operation: 'reload_assets', ...(instanceId ? { instanceId } : {}) }); setNotice('资源热重载已触发') })}>
            <IconRefresh size="xs" />热重载
          </button>
        )}
        <button type="button" className={`header-quick${drawerOpen ? ' primary' : ''}`} onClick={() => setDrawerOpen((v) => !v)}>
          <IconMessage size="xs" />AI 协作{unreadFeedbackCount > 0 ? ` (${unreadFeedbackCount})` : ''}
        </button>
        <span className={`sse-pill ${connected ? 'connected' : 'error'}`} role="status" title={connection}><i className="sse-dot" />{sseShortLabel}</span>
        <button type="button" className="header-quick" disabled={readOnly} aria-pressed={followAgent} onClick={followAgent ? () => { setFollowAgent(false); safeSessionSet(`modcrafting-follow:${sessionId}`, 'false') } : follow}>
          {followAgent ? '跟随 AI：开' : '跟随 AI：关'}
        </button>
        <PluginUpdateButton update={pluginUpdate} runningJobs={runningJobs} readOnly={Boolean(readOnly)} />
        <button type="button" className="icon-btn" aria-label={theme === 'dark' ? '切换浅色主题' : '切换深色主题'} title={theme === 'dark' ? '切换浅色主题' : '切换深色主题'} onClick={() => setTheme((prev) => prev === 'dark' ? 'light' : 'dark')}>
          {theme === 'dark' ? <IconSun size="sm" /> : <IconMoon size="sm" />}
        </button>
      </div>
    </header>
  )

  const banners = <>
    <PluginUpdateBanner update={pluginUpdate} readOnly={Boolean(readOnly)} />
    {viewer && <div role="status" className="message top-message viewer-banner">实时工作台已结束 · 离线回看（只读）：可查看本次运行的测试报告、截图、动态帧接触表与协作记录；重新打开任务会话即可继续创作。</div>}
    {!connected && connection !== '连接中' && (
      <div role="alert" className="message error top-message">
        <span>{connection}</span>
        <button type="button" onClick={() => void run('重新连接', async () => { await refresh() })}>重试连接</button>
      </div>
    )}
    {pendingLeave && (
      <div role="alert" className="message top-message viewer-banner">
        <span>当前「{PANEL_META[activeModule].label}」有未保存草稿，{pendingLeave.kind === 'panel' ? `切换到「${PANEL_META[pendingLeave.target].label}」` : '切换任务会话'}会放弃未写入磁盘的编辑。</span>
        <span className="banner-actions">
          <button type="button" className="primary" onClick={confirmPendingLeave}>放弃草稿并继续</button>
          <button type="button" onClick={() => setPendingLeave(undefined)}>留在当前面板</button>
        </span>
      </div>
    )}
    {showTopAgentSuggestion && pendingSourceNav && (
      <div role="status" className="message top-message">
        <span>AI 建议前往「{PANEL_META[pendingSourceNav].label}」（检测到当前面板有未保存草稿，已暂缓自动跳转）。</span>
        <span className="banner-actions">
          <button type="button" className="primary" onClick={() => { const next = pendingSourceNav; setPendingSourceNav(undefined); navigate(next) }}>前往查看</button>
          <button type="button" onClick={() => { setPendingSourceNav(undefined); setFollowAgent(false); safeSessionSet(`modcrafting-follow:${sessionId}`, 'false') }}>留在这里</button>
        </span>
      </div>
    )}
    {error && <div role="alert" className="message error top-message"><span>{error}</span><button type="button" onClick={() => setError('')}>收起</button></div>}
    {(pending || notice) && (
      <div role="status" className="message top-message">
        <span>{pending ? `${pending}…` : notice}</span>
        {!pending && notice && <button type="button" onClick={() => setNotice('')}>关闭</button>}
      </div>
    )}
  </>

  return (
    <>
      <WorkbenchShell
        active={activeModule}
        drawerOpen={drawerOpen}
        onCloseDrawer={() => setDrawerOpen(false)}
        context={{
          kind: workspaceKind,
          targetId,
          workspacePath: effectiveWorkspacePath,
          phase: currentTask?.phase || '',
          jobCount: sessionJobs.length,
          runningJobs,
          failedJobs,
          readOnly: Boolean(readOnly),
          recommended: currentTask?.recommendedModules ?? [],
          dirtyPanels,
          members: runtime.workspaceMembers ?? [],
          activeMemberId: currentTask?.activeMemberId,
          pendingFeedback: currentTask?.pendingUserActions ?? [],
          openPlanComments,
          onSwitchWorkspaceMode: (nextKind) => {
            setWorkspaceModeOverride(nextKind)
            if (nextKind === 'modpack' && activeModuleRef.current === 'overview') navigate('pack')
          },
          ...(disabled ? {} : {
            onSelectMember: (next: string) => void switchMember(next),
            onQuickFeedback: submitQuickFeedback,
            onDeleteFeedback: deleteFeedbackItem,
            onAckFeedback: ackFeedbackItems
          })
        }}
        header={header}
        banners={banners}
        onNavigate={(id) => navigate(id)}
      >
        <PanelHost panelKey={`${sessionId}:${activeModule}`} title={PANEL_META[activeModule].label}>{moduleContent}</PanelHost>
      </WorkbenchShell>
      <CommandPalette open={paletteOpen} items={paletteItems} onClose={() => setPaletteOpen(false)} />
    </>
  )
}
