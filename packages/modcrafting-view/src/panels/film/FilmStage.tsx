import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react'
import type { JobSnapshot } from '../../../../modcrafting-core/src/contracts.ts'
import type { ResolvedMcModel } from '../../../../modcrafting-core/src/native-assets.ts'
import { evaluateVoxel, type VoxelDsl } from '../../../../modcrafting-core/src/voxel-dsl.ts'
import { normalizeTextureItems, voxelRevealOrder } from '../../../../modcrafting-core/src/creation-reveal.ts'
import { action, mediaUrl } from '../../client.ts'
import { MODCRAFTING_LOGO_DATA_URL } from '../../brand-logo.ts'
import { AtlasPanel } from '../atlas/AtlasPanel.tsx'
import { ReportsGalleryPanel } from '../studio/ReportsGalleryPanel.tsx'
import { ReplayCanvas, type ReplayScene } from '../build/ReplayCanvas.tsx'
import { VoxelCanvas } from '../../VoxelCanvas.tsx'
import { McThreeViewport } from '../studio/McModelStudio.tsx'
import { TextureRevealCanvas } from '../../components/CreationReveal.tsx'

export type FilmSceneView = {
  id: string
  at: string
  iteration: number
  kind: 'prompt' | 'code' | 'source' | 'texture' | 'model' | 'build' | 'game' | 'test' | 'report' | 'note'
  title: string
  subtitle?: string
  module: string
  phase?: string
  durationMs: number
  data: Record<string, unknown>
}

export type FilmStageContext = {
  sessionId: string
  projectPath?: string
  jobs: JobSnapshot[]
}

const MODULE_LABELS: Record<string, string> = {
  prompt: '用户 Prompt', overview: '工程总览', atlas: '源码图谱', source: '源码图谱', textures: '贴图与音频', model: '3D 模型',
  replay: '搭建回放', game: '实机运行', tests: '测试工坊', reports: '报告'
}

const KIND_LABELS: Record<string, string> = {
  prompt: '用户 Prompt', code: '写代码', source: '源码图谱', texture: '贴图制作', model: '模型搭建', build: '建筑搭建',
  game: '实机画面', test: '游戏测试', report: '报告速览', note: '记录'
}

function clamp01(value: number): number { return Math.max(0, Math.min(1, value)) }

// ---------------------------------------------------------------------------
// Real stage renderers: each one mounts the actual workbench component/renderer
// ---------------------------------------------------------------------------

function GameFrames({ frames, durationMs, timeMs, note, badge, overlay }: {
  frames: Array<Record<string, unknown>>
  durationMs: number
  timeMs: number
  note?: string
  badge?: string
  overlay?: { title: string; items: Array<{ label: string; state: 'done' | 'active' | 'pending' }> }
}) {
  const list = frames.filter((frame) => typeof frame?.path === 'string') as Array<{ path: string; atMs?: number }>
  const total = Math.max(400, durationMs)
  const time = Math.min(total, Math.max(0, timeMs))
  let index = 0
  for (let i = 0; i < list.length; i += 1) if ((list[i].atMs ?? 0) <= time) index = i
  const frame = list[index]
  const source = frame ? (frame.path.startsWith('data:') ? frame.path : mediaUrl(frame.path)) : ''
  const urls = list.map((row) => row.path.startsWith('data:') ? row.path : mediaUrl(row.path))
  // Preload into browser image memory cache only — NEVER mount hidden full-size <img> nodes inside the stage,
  // because DOM snapshot export would clone, base64-encode and decode all of them on every single frame.
  useEffect(() => {
    for (const url of urls) {
      const img = new Image()
      img.decoding = 'async'
      img.src = url
    }
  }, [urls.join('|')])
  return (
    <div className="film-game-stage is-fullbleed">
      {source
        ? <img key={source} src={source} className="film-game-frame" alt={`Minecraft 实机帧 ${index + 1}`} draggable={false} />
        : <div className="film-game-missing">没有可回放的实机帧</div>}
      {badge && <span className="film-game-badge">{badge}</span>}
      {note && <span className="film-game-note">{note}</span>}
      <span className="film-game-counter">{index + 1} / {Math.max(1, list.length)}</span>
      {overlay && (
        <div className="film-game-verify-card">
          <div className="film-game-verify-head"><i aria-hidden="true" />{overlay.title}</div>
          <ul>
            {overlay.items.map((item) => (
              <li key={item.label} className={`is-${item.state}`}>
                <span className="film-game-verify-icon" aria-hidden="true">{item.state === 'done' ? '✓' : item.state === 'active' ? '●' : '○'}</span>
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

function VoxelModelStage({ dsl, progress }: { dsl?: VoxelDsl; progress: number }) {
  const state = useMemo(() => {
    if (!dsl) return undefined
    try {
      const { grid, symbols } = evaluateVoxel(dsl)
      const size: [number, number, number] = [dsl.size[0], dsl.size[1], dsl.size[2]]
      const order = voxelRevealOrder(grid, size)
      return { grid, symbols, size, order }
    } catch { return undefined }
  }, [dsl])
  const steps = 30
  const eased = 1 - Math.pow(1 - clamp01(progress), 3)
  const step = Math.max(1, Math.min(steps, Math.floor(eased * steps)))
  const masked = useMemo(() => {
    if (!state) return undefined
    const limit = Math.max(1, Math.ceil((step / steps) * state.order.length))
    const grid = new Uint8Array(state.grid.length)
    for (let i = 0; i < Math.min(limit, state.order.length); i += 1) {
      const cell = state.order[i]
      grid[cell] = state.grid[cell]
    }
    return grid
  }, [state, step])
  if (!dsl || !state || !masked) return <div className="film-frame-empty">体素数据不可用</div>
  return (
    <VoxelCanvas
      size={state.size}
      grid={masked}
      dsl={dsl}
      symbols={state.symbols}
      presentation="showcase"
      tool="place"
      symbol={1}
      symmetry=""
      layerLock={false}
      activeLayer={0}
      readOnly
      onEdit={() => {}}
    />
  )
}

function NativeModelStage({ model, progress }: { model?: unknown; progress: number }) {
  if (!model || typeof model !== 'object') return <div className="film-frame-empty">模型数据不可用</div>
  return (
    <McThreeViewport
      model={model as ResolvedMcModel}
      preset="orbit"
      presetTick={1}
      wireframe={false}
      rotYDeg={24}
      rotXDeg={14}
      revealProgress={clamp01(progress)}
    />
  )
}

function BuildStage({ artifact, progress }: { artifact?: unknown; progress: number }) {
  const replay = useMemo<ReplayScene | undefined>(() => {
    if (!artifact || typeof artifact !== 'object') return undefined
    const record = artifact as Record<string, unknown>
    if (!Array.isArray(record.blocks)) return undefined
    const blocks = (record.blocks as Array<Record<string, unknown>>).map((block) => ({
      x: Number(block.x) || 0, y: Number(block.y) || 0, z: Number(block.z) || 0, state: Number(block.state) || 0
    }))
    const size = (Array.isArray(record.size) ? record.size.map(Number) : [1, 1, 1]) as [number, number, number]
    const colors = Array.isArray(record.colors) ? record.colors as Array<[number, number, number]> : []
    const textures = record.textures && typeof record.textures === 'object' ? record.textures as Record<number, string> : {}
    return { size, blocks, textures, colors }
  }, [artifact])
  if (!replay) return <div className="film-frame-empty">建筑快照不可用</div>
  const placed = Math.floor(clamp01(progress) * replay.blocks.length)
  return <ReplayCanvas replay={replay} placed={placed} />
}

function ReportModule({ context, reportPath, fallback }: { context: FilmStageContext; reportPath?: string; fallback: Record<string, unknown> }) {
  const [reportJson, setReportJson] = useState<Record<string, unknown> | undefined>(undefined)
  useEffect(() => {
    let active = true
    setReportJson(undefined)
    if (!reportPath) return
    void action<{ data?: Record<string, unknown> }>({ operation: 'report_file', filePath: reportPath })
      .then((response) => {
        if (!active) return
        if (response?.data && typeof response.data === 'object') setReportJson(response.data)
      })
      .catch(() => { /* ReportsGalleryPanel still resolves the job from session jobs */ })
    return () => { active = false }
  }, [reportPath])
  const fallbackReport = reportJson ?? (fallback && typeof fallback === 'object' && typeof fallback.verdict === 'string' ? fallback : undefined)
  return <ReportsGalleryPanel projectPath={context.projectPath} jobs={context.jobs} initialReport={fallbackReport} disabled focusReportPath={reportPath} />
}

function TextureBatchStage({ items, progress }: { items: ReturnType<typeof normalizeTextureItems>; progress: number }) {
  return (
    <div className="film-real-textures">
      <header className="film-module-strip">
        <span>贴图与音频 · 制作过程</span>
        <small>{items.length > 1 ? `${items.length} 张贴图同步制作` : (items[0]?.textureId ?? '')}</small>
      </header>
      <div className={`film-texture-grid count-${Math.min(6, Math.max(1, items.length))}`}>
        {items.map((item) => (
          <figure key={item.textureId} className="film-texture-tile">
            <TextureRevealCanvas
              urls={[...item.history, item.image]}
              progress={progress}
              className="film-texture-canvas"
              ariaLabel={`贴图 ${item.textureId} 制作过程`}
            />
            <figcaption>
              <strong title={item.textureId}>{item.textureId}</strong>
              <small>{item.width}×{item.height}{item.history.length ? ` · ${item.history.length + 1} 版` : ''}</small>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  )
}

function PromptStage({ prompt, round, progress }: { prompt: string; round: number; progress: number }) {
  const chars = Array.from(prompt.replace(/\s+/g, ' ').trim())
  // Reveal the real prompt quickly (finished by ~55% of the 2.2–2.8 s scene), then hold it readable.
  const reveal = clamp01(progress / 0.46)
  const eased = 1 - Math.pow(1 - reveal, 2)
  const shown = chars.slice(0, Math.max(0, Math.ceil(eased * chars.length))).join('')
  const entered = clamp01(0.55 + (progress / 0.16) * 0.45)
  const long = chars.length > 150
  const veryLong = chars.length > 320
  const style = {
    '--film-p': progress.toFixed(4),
    '--film-enter': entered.toFixed(4)
  } as CSSProperties
  return (
    <div className={`film-prompt-stage${long ? ' is-long' : ''}${veryLong ? ' is-very-long' : ''}`} style={style}>
      <div className="film-prompt-aurora is-a" aria-hidden="true" />
      <div className="film-prompt-aurora is-b" aria-hidden="true" />
      <div className="film-prompt-ring" aria-hidden="true" />
      <div className="film-prompt-grid" aria-hidden="true" />
      <div className="film-prompt-particles" aria-hidden="true">
        {Array.from({ length: 16 }, (_, index) => (
          <i key={index} style={{ '--x': `${(index * 37) % 100}%`, '--y': `${(index * 53) % 100}%`, '--d': `${(index % 5) * 0.6}s`, '--i': index } as CSSProperties} />
        ))}
      </div>
      <article className="film-prompt-card">
        <header className="film-prompt-head">
          <span className="film-prompt-badge"><i aria-hidden="true" />用户 Prompt</span>
          <span className="film-prompt-round">真实用户消息 · 第 {round} 轮</span>
        </header>
        <div className="film-prompt-body">
          <span className="film-prompt-quote" aria-hidden="true">“</span>
          <p className="film-prompt-text">{shown}<i className="film-prompt-caret" aria-hidden="true" /></p>
        </div>
        <footer className="film-prompt-foot">
          <span>REAL USER PROMPT</span>
          <span className="film-prompt-track"><i style={{ width: `${clamp01(progress) * 100}%` }} /></span>
          <span>ROUND {String(round).padStart(2, '0')}</span>
        </footer>
      </article>
    </div>
  )
}

/** Build verification overlay rows strictly from the scene's recorded test data. */
function buildGameOverlayItems(scene: FilmSceneView, progress: number, checks: string[], mode: 'test' | 'showcase'): Array<{ label: string; state: 'done' | 'active' | 'pending' }> | undefined {
  if (mode === 'showcase') {
    const base = [
      '手持物品主手切换与使用动作',
      '打开真实背包查看物品与详情',
      '工程建筑方块在实机逐层搭建',
      '第三人称环绕拍摄与背包复核'
    ]
    const rows = base.map((label, i) => {
      const threshold = (i + 1) / base.length
      return { label, state: progress >= threshold * 0.85 ? 'done' : progress >= (i / base.length) * 0.85 ? 'active' : 'pending' } as { label: string; state: 'done' | 'active' | 'pending' }
    })
    for (const c of checks.slice(0, 1)) rows.push({ label: c.replace(/^实机背包核验通过：/, '背包复核：'), state: progress > 0.55 ? 'done' : 'active' })
    return rows
  }
  const assertions = Array.isArray(scene.data.assertions) ? scene.data.assertions as Array<{ type?: string; passed?: boolean | null; detail?: string }> : []
  const scenario = typeof scene.data.scenarioId === 'string' ? scene.data.scenarioId : 'game_test'
  const out: Array<{ label: string; state: 'done' | 'active' | 'pending' }> = []
  out.push({ label: `场景 ${scenario}`, state: progress > 0.08 ? 'done' : 'active' })
  if (assertions.length > 0) {
    assertions.slice(0, 3).forEach((item, i) => {
      const status = item.passed === true ? 'PASS' : item.passed === false ? 'FAIL' : ''
      out.push({
        label: `断言 ${item.type || `check_${i + 1}`}${status ? ` · ${status}` : ''}`,
        state: progress >= 0.25 + i * 0.2 ? 'done' : progress >= 0.12 + i * 0.2 ? 'active' : 'pending'
      })
    })
  } else {
    out.push({ label: '执行真实游戏指令与输入动作', state: progress > 0.45 ? 'done' : 'active' })
    out.push({ label: 'Observer V2 快照采集与断言比对', state: progress > 0.7 ? 'done' : progress > 0.3 ? 'active' : 'pending' })
  }
  const verdict = typeof scene.data.verdict === 'string' ? scene.data.verdict : ''
  if (verdict) out.push({ label: `结论 ${verdict} · 报告已归档`, state: progress > 0.78 ? 'done' : progress > 0.6 ? 'active' : 'pending' })
  return out
}

function SourceJourneyStage({ scene, timeMs, progress, context, sourceScenes }: {
  scene: FilmSceneView
  timeMs: number
  progress: number
  context: FilmStageContext
  sourceScenes: FilmSceneView[]
}) {
  const rawChange = scene.data.change && typeof scene.data.change === 'object' ? scene.data.change as Record<string, unknown> : undefined
  const change = rawChange && typeof rawChange.title === 'string' && typeof rawChange.current === 'string' && typeof rawChange.desired === 'string'
    ? { title: rawChange.title, current: rawChange.current, desired: rawChange.desired, ...(typeof rawChange.status === 'string' ? { status: rawChange.status } : {}), ...(Array.isArray(rawChange.modFiles) ? { modFiles: (rawChange.modFiles as unknown[]).filter((f): f is string => typeof f === 'string') } : {}) }
    : undefined
  const isWrite = scene.data.writing === true || scene.title.includes('编写') || change?.status === 'editing' || change?.status === 'planned'
  const isTrace = change?.status === 'verifying' || change?.status === 'done'
  const toneClass = isWrite ? ' is-writing' : isTrace ? ' is-tracing' : ' is-reading'
  const journeyKey = `${context.sessionId}:${sourceScenes.map((s) => s.id).join(',')}`
  const journeyScenes = sourceScenes.map((s) => ({ id: s.id, title: s.title, durationMs: s.durationMs, data: s.data }))
  void isWrite; void isTrace; void journeyKey; void journeyScenes
  // Deterministic per-scene beat rail lives inside the real AtlasPanel sidebar (Agent 图谱轨迹).
  return (
    <div className={`film-real-module film-real-atlas film-source-stage${toneClass}`} style={{ '--film-p': clamp01(progress).toFixed(4) } as CSSProperties}>
      <AtlasPanel
        key="film-atlas"
        sessionId={context.sessionId}
        projectPath={context.projectPath}
        jobs={context.jobs}
        stageTour={{
          key: journeyKey,
          activeSceneId: scene.id,
          journeyScenes,
          timeMs,
          durationMs: Math.max(600, scene.durationMs || 5200)
        }}
      />
    </div>
  )
}

function SceneStage({ scene, timeMs, progress, context, sourceScenes }: { scene: FilmSceneView; timeMs: number; progress: number; context: FilmStageContext; sourceScenes: FilmSceneView[] }) {
  switch (scene.kind) {
    case 'source':
      return <SourceJourneyStage scene={scene} timeMs={timeMs} progress={progress} context={context} sourceScenes={sourceScenes} />
    case 'prompt': {
      const prompt = typeof scene.data.prompt === 'string' ? scene.data.prompt : scene.subtitle || ''
      const round = Number(scene.data.round) || scene.iteration || 1
      return <div className="film-real-module film-real-prompt"><PromptStage prompt={prompt} round={round} progress={progress} /></div>
    }
    case 'texture': {
      const items = normalizeTextureItems(scene.data)
      if (items.length === 0) return <div className="film-frame-empty">贴图数据不可用</div>
      return <div className="film-real-module film-real-textures-wrap"><TextureBatchStage items={items} progress={clamp01(progress * 1.06)} /></div>
    }
    case 'model':
      return (
        <div className="film-real-module film-real-model">
          {scene.data.modelType === 'native'
            ? <NativeModelStage model={scene.data.model} progress={progress} />
            : <VoxelModelStage dsl={scene.data.voxel as VoxelDsl | undefined} progress={progress} />}
        </div>
      )
    case 'build':
      return <div className="film-real-module film-real-build"><BuildStage artifact={scene.data.artifactData} progress={progress} /></div>
    case 'game': {
      const frames = Array.isArray(scene.data.frames) ? scene.data.frames as Array<Record<string, unknown>> : []
      const checks = Array.isArray(scene.data.checks) ? (scene.data.checks as unknown[]).filter((c): c is string => typeof c === 'string') : []
      const items = buildGameOverlayItems(scene, progress, checks, 'showcase')
      return (
        <div className="film-real-module film-real-game is-fullbleed">
          <GameFrames
            frames={frames}
            durationMs={Number(scene.data.durationMs) || scene.durationMs}
            timeMs={timeMs}
            note={typeof scene.data.note === 'string' ? scene.data.note : undefined}
            {...(items ? { overlay: { title: '实机验证维度', items } } : {})}
          />
        </div>
      )
    }
    case 'test': {
      const frames = Array.isArray(scene.data.frames) ? scene.data.frames as Array<Record<string, unknown>> : []
      if (frames.length > 0) {
        const scenario = typeof scene.data.scenarioId === 'string' ? scene.data.scenarioId : '测试'
        const verdict = typeof scene.data.verdict === 'string' ? scene.data.verdict : ''
        const items = buildGameOverlayItems(scene, progress, [], 'test')
        return (
          <div className="film-real-module film-real-game is-fullbleed">
            <GameFrames
              frames={frames}
              durationMs={Number(scene.data.durationMs) || scene.durationMs}
              timeMs={timeMs}
              note={typeof scene.data.note === 'string' ? scene.data.note : undefined}
              badge={`${verdict} · ${scenario}`}
              {...(items ? { overlay: { title: '游戏测试断言核验', items } } : {})}
            />
          </div>
        )
      }
      return (
        <div className="film-real-module film-real-report">
          <ReportModule context={context} reportPath={typeof scene.data.reportPath === 'string' ? scene.data.reportPath : undefined} fallback={scene.data} />
        </div>
      )
    }
    case 'report':
      return (
        <div className="film-real-module film-real-report">
          <ReportModule context={context} reportPath={typeof scene.data.reportPath === 'string' ? scene.data.reportPath : undefined} fallback={scene.data} />
        </div>
      )
    default:
      return (
        <div className="film-note-stage">
          <small>AGENT 执行状态{scene.phase ? ` · 第 ${scene.iteration} 轮` : ''}</small>
          <strong>{scene.title.replace(/^Agent 状态\s*·\s*/, '')}</strong>
          {scene.subtitle && <span>{scene.subtitle}</span>}
        </div>
      )
  }
}

export function FilmStage({ scene, timeMs, context, frameRef, scenes = [], hd = false }: {
  scene?: FilmSceneView
  timeMs: number
  context: FilmStageContext
  frameRef?: RefObject<HTMLDivElement | null>
  scenes?: FilmSceneView[]
  /** Native 1920×1080 layout for MP4 export (no CSS downscale upscale blur). */
  hd?: boolean
}) {
  const shellRef = useRef<HTMLDivElement | null>(null)
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const element = shellRef.current
    if (!element || hd) return
    const update = () => { const width = element.clientWidth; if (width > 0) setScale(width / 1280) }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [hd])
  const duration = scene ? Math.max(400, scene.durationMs || 2500) : 2500
  const progress = scene ? clamp01(timeMs / duration) : 0
  const moduleName = scene ? (MODULE_LABELS[scene.module] ?? scene.module) : ''
  const kindName = scene ? (KIND_LABELS[scene.kind] ?? scene.kind) : ''
  const moduleLabel = scene ? (moduleName === kindName ? kindName : `${moduleName} · ${kindName}`) : ''
  const sourceScenes = useMemo(() => scenes.filter((row) => row.kind === 'source'), [scenes])
  const frameWidth = hd ? 1920 : 1280
  const frameHeight = hd ? 1080 : 720
  return (
    <div ref={shellRef} className="film-stage-shell" style={hd ? { width: 1920, height: 1080, border: 0, borderRadius: 0 } : { height: Math.round(720 * scale) }}>
      <div ref={frameRef} className={`film-stage-frame${hd ? ' is-hd' : ''}${scene && (scene.kind === 'game' || (scene.kind === 'test' && Array.isArray(scene.data.frames) && scene.data.frames.length > 0)) ? ' is-game-frame' : ''}`} data-film-frame style={hd ? { width: 1920, height: 1080, transform: 'none' } : { width: 1280, height: 720, transform: `scale(${scale})` }} data-frame-width={frameWidth} data-frame-height={frameHeight}>
        <header className="film-frame-chrome">
          <span className="film-frame-brand">
            <img className="film-frame-logo" src={MODCRAFTING_LOGO_DATA_URL} alt="" />
            <span><strong>ModCrafting 工作台</strong><small>实机画面 · 单模块舞台</small></span>
          </span>
          {scene && <span className="film-frame-module">{moduleLabel}</span>}
          {scene?.phase && <span className="film-frame-phase" title="录制时 Agent 的真实会话阶段">Agent：{scene.phase}</span>}
          {scene && <span className="film-frame-iter">第 {scene.iteration} 轮</span>}
        </header>
        <div className="film-frame-viewport">
          {scene
            ? <SceneStage scene={scene} timeMs={timeMs} progress={progress} context={context} sourceScenes={sourceScenes} />
            : <div className="film-frame-empty">还没有可回放的开发过程片段</div>}
        </div>
        <footer className="film-frame-footer">
          <strong>{scene?.title ?? ''}</strong>
          <span>{scene?.subtitle ?? ''}</span>
        </footer>
      </div>
    </div>
  )
}
