import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal, flushSync } from 'react-dom'
import type { FilmSummary, JobSnapshot } from '../../../../modcrafting-core/src/contracts.ts'
import { action, mediaUrl } from '../../client.ts'
import { rasterizeElement, yieldImmediate, setRasterPhase } from '../../capture/dom-raster.ts'
import { exportPixelRatio } from '../../capture/exportScale.ts'
import { muxMp4, type Mp4EncodedFrame } from '../../capture/mp4-mux.ts'
import { PanelEmptyState } from '../../shell/PanelState.tsx'
import { IconDownload, IconFilm, IconPlay, IconRefresh, IconSquare } from '../../Icon.tsx'
import { formatUiError, isAbortError } from '../../ui-utils.ts'
import { FilmStage, type FilmSceneView } from './FilmStage.tsx'

type FilmReadResponse = {
  ok: true
  film: {
    version: 1
    sessionId: string
    finalizedAt?: string
    scenes: FilmSceneView[]
    skipped: { staticScenes: number; staticFrames: number; startupFrames: number; idleMs: number }
  }
  summary: FilmSummary
  scenes: FilmSceneView[]
  viewer?: boolean
}

const KIND_LABELS: Record<string, string> = {
  prompt: '用户 Prompt', code: '写代码', source: '源码图谱', texture: '贴图', model: '模型', build: '建筑', game: '实机', test: '测试', report: '报告', note: '记录'
}

const KIND_COLORS: Record<string, string> = {
  prompt: '#c084fc', code: '#60a5fa', source: '#38bdf8', texture: '#f472b6', model: '#a78bfa', build: '#f59e0b',
  game: '#4ade80', test: '#34d399', report: '#fbbf24', note: '#94a3b8'
}

/** Catches render errors on the hidden HD export stage and fails the export fast instead of hanging. */
class FilmExportErrorBoundary extends Component<{ onError: (error: Error) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true } }
  componentDidCatch(error: Error): void { this.props.onError(error) }
  render(): ReactNode { return this.state.failed ? null : this.props.children }
}

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function formatDuration(ms: number): string {
  return ms >= 60_000 ? `${(ms / 60_000).toFixed(1)} 分钟` : `${(ms / 1000).toFixed(1)} 秒`
}

function activeSceneForExport(scenes: FilmSceneView[], timeMs: number): FilmSceneView | undefined {
  let cursor = 0
  let current: FilmSceneView | undefined
  for (const scene of scenes) {
    current = scene
    cursor += Math.max(400, scene.durationMs || 0)
    if (timeMs < cursor) return scene
  }
  return current
}

function exportLocalTime(scenes: FilmSceneView[], timeMs: number): number {
  let cursor = 0
  for (const scene of scenes) {
    const duration = Math.max(400, scene.durationMs || 0)
    if (timeMs < cursor + duration) return Math.max(0, timeMs - cursor)
    cursor += duration
  }
  return 0
}

function preloadSceneImages(scenes: FilmSceneView[]): Promise<void> {
  const urls = new Set<string>()
  for (const scene of scenes) {
    if (scene.kind === 'texture') {
      if (Array.isArray(scene.data.history)) for (const url of scene.data.history) if (typeof url === 'string') urls.add(url)
      if (typeof scene.data.image === 'string') urls.add(scene.data.image)
    }
    if (scene.kind === 'game' && Array.isArray(scene.data.frames)) {
      for (const frame of scene.data.frames as Array<{ path?: string }>) {
        if (!frame?.path) continue
        urls.add(frame.path.startsWith('data:') ? frame.path : mediaUrl(frame.path))
      }
    }
  }
  const list = [...urls].slice(0, 160)
  return Promise.all(list.map((url) => new Promise<void>((resolve) => {
    const img = new Image()
    const done = () => resolve()
    img.onload = done
    img.onerror = done
    img.src = url
    setTimeout(done, 2500)
  }))).then(() => undefined)
}

export function ProcessFilmPanel({ sessionId, projectPath, jobs, readOnly, revision, summary }: {
  sessionId: string
  projectPath?: string
  jobs: JobSnapshot[]
  readOnly: boolean
  revision?: number
  summary?: FilmSummary
}) {
  const [data, setData] = useState<FilmReadResponse | undefined>(undefined)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState('')
  const [playing, setPlaying] = useState(false)
  const [loop, setLoop] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [exporting, setExporting] = useState('')
  const [exportFrameMs, setExportFrameMs] = useState<number | null>(null)
  const exportFrameRef = useRef<HTMLDivElement | null>(null)
  const exportRenderErrorRef = useRef<Error | null>(null)
  const loadSeqRef = useRef(0)
  const playingRef = useRef(playing)
  playingRef.current = playing
  const lastFrameRef = useRef(0)
  const stageFrameRef = useRef<HTMLDivElement | null>(null)

  const scenes = data?.scenes ?? []
  const totalMs = useMemo(() => scenes.reduce((sum, scene) => sum + Math.max(400, scene.durationMs || 0), 0), [scenes])
  const boundaries = useMemo(() => {
    const starts: number[] = []
    let cursor = 0
    for (const scene of scenes) {
      starts.push(cursor)
      cursor += Math.max(400, scene.durationMs || 0)
    }
    return starts
  }, [scenes])

  const activeIndex = useMemo(() => {
    if (scenes.length === 0) return -1
    let index = 0
    for (let i = 0; i < scenes.length; i += 1) if (boundaries[i] <= elapsed) index = i
    return index
  }, [scenes, boundaries, elapsed])
  const activeScene = activeIndex >= 0 ? scenes[activeIndex] : undefined
  const localTime = activeIndex >= 0 ? Math.max(0, elapsed - boundaries[activeIndex]) : 0

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current
    setLoading('读取过程回放')
    setError('')
    try {
      const value = await action<FilmReadResponse>({ operation: 'film_read' })
      if (seq !== loadSeqRef.current) return
      setData(value)
      setElapsed((current) => {
        const total = value.scenes.reduce((sum, scene) => sum + Math.max(400, scene.durationMs || 0), 0)
        return Math.max(0, Math.min(current, total))
      })
    } catch (cause) {
      if (seq === loadSeqRef.current && !isAbortError(cause)) setError(formatUiError(cause))
    } finally {
      if (seq === loadSeqRef.current) setLoading('')
    }
  }, [])

  useEffect(() => { void load() }, [load, sessionId, revision, summary?.updatedAt])

  // Warm the server-side atlas index while earlier scenes play, so the first source scene opens quickly.
  useEffect(() => {
    if (!data?.scenes.some((scene) => scene.kind === 'source')) return
    void action({ operation: 'atlas_overview', ...(projectPath ? { projectPath } : {}) }).catch(() => { /* prewarm is best-effort */ })
  }, [data, projectPath])

  useEffect(() => {
    setElapsed(0)
    setPlaying(false)
    setExporting('')
  }, [sessionId])

  // Playback clock: advances absolute film time across scene boundaries.
  useEffect(() => {
    if (!playing || totalMs <= 0) return
    let raf = 0
    lastFrameRef.current = performance.now()
    const tick = (now: number) => {
      const delta = Math.min(250, now - lastFrameRef.current)
      lastFrameRef.current = now
      setElapsed((current) => {
        const next = current + delta
        if (next >= totalMs) {
          if (loop) return next % totalMs
          setPlaying(false)
          return totalMs
        }
        return next
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, totalMs, loop])

  function jumpToScene(index: number) {
    if (index < 0 || index >= scenes.length) return
    setElapsed(boundaries[index])
  }

  function nextScene() {
    if (activeIndex < scenes.length - 1) jumpToScene(activeIndex + 1)
  }
  function prevScene() {
    // Restart current scene when past its first second, otherwise go to previous.
    if (localTime > 800) setElapsed(boundaries[activeIndex])
    else jumpToScene(Math.max(0, activeIndex - 1))
  }


  function downloadJson() {
    if (!data) return
    const blob = new Blob([JSON.stringify({ summary: data.summary, film: data.film, scenes: data.scenes }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `modcrafting-process-${sessionId.slice(0, 8)}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function exportMp4() {
    if (!data || scenes.length === 0 || exporting) return
    type EncodedChunkLike = {
      byteLength: number
      timestamp: number
      type: 'key' | 'delta'
      copyTo(destination: Uint8Array): void
    }
    type DecoderConfigLike = { codec?: string; description?: ArrayBuffer | ArrayBufferView }
    type VideoEncoderLike = {
      configure(config: Record<string, unknown>): void
      encode(frame: unknown, options?: { keyFrame?: boolean }): void
      flush(): Promise<void>
      close(): void
      readonly encodeQueueSize: number
    }
    type VideoEncoderCtor = {
      new (init: { output: (chunk: EncodedChunkLike, metadata?: { decoderConfig?: DecoderConfigLike }) => void; error: (error: unknown) => void }): VideoEncoderLike
      isConfigSupported(config: Record<string, unknown>): Promise<{ supported?: boolean }>
    }
    type VideoFrameCtor = new (source: CanvasImageSource, init: { timestamp: number; duration?: number }) => { close(): void }
    const EncoderCtor = (globalThis as unknown as { VideoEncoder?: VideoEncoderCtor }).VideoEncoder
    const VideoFrameCtor = (globalThis as unknown as { VideoFrame?: VideoFrameCtor }).VideoFrame
    if (!EncoderCtor || !VideoFrameCtor) {
      setError('当前浏览器不支持 WebCodecs 逐帧导出（需要新版 Chrome / Edge）；可以改用「导出清单 JSON」。')
      return
    }
    const toBytes = (value: unknown): Uint8Array | undefined => {
      if (value instanceof ArrayBuffer) return new Uint8Array(value)
      if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      return undefined
    }
    setPlaying(false)
    setLoop(false)
    const total = Math.max(1, totalMs)
    const seconds = total / 1000
    // Budget policy: user allows up to 80 MB; aim for <= 68 MiB total container size so complex game footage
    // never pushes the file over 80 MB, while short films get up to ~24 Mbps for crisp 1080p text and edges.
    const targetBytes = 68 * 1024 * 1024
    const budgetBitrate = Math.floor((targetBytes * 8) / Math.max(1, seconds))
    const bitrate = Math.min(24_000_000, Math.max(3_500_000, budgetBitrate))
    const width = 1920, height = 1080, fps = 60
    const keyframeInterval = fps * 2
    exportRenderErrorRef.current = null
    setExporting('准备 1080p · 60fps 高清 MP4 逐帧导出…')
    ;(globalThis as unknown as { __MODCRAFTING_EXPORT_DPR__: number }).__MODCRAFTING_EXPORT_DPR__ = 1.25
    void exportPixelRatio
    setExportFrameMs(0)
    try {
      // Make sure the source-atlas journey plan is prefetched before we start snapshotting.
      const sourceScenes = scenes.filter((scene) => scene.kind === 'source')
      if (sourceScenes.length > 0) {
        await action({
          operation: 'atlas_tour',
          ...(projectPath ? { projectPath } : {}),
          journeyScenes: sourceScenes.map((scene) => ({ id: scene.id, title: scene.title, durationMs: scene.durationMs, data: scene.data }))
        } as never).catch(() => undefined)
      }
      await preloadSceneImages(scenes)
      const frameCount = Math.max(1, Math.ceil((total / 1000) * fps))
      const canvas = document.createElement('canvas')
      canvas.width = width; canvas.height = height
      const context = canvas.getContext('2d')
      if (!context) throw Error('无法创建导出画布')
      context.imageSmoothingQuality = 'high'
      // H.264 High@Level 4.2 supports 1080p60 natively (avc1.64002A), Main@4.2 fallback, High@4.0 for older encoders.
      const candidates = ['avc1.64002A', 'avc1.4D402A', 'avc1.640028', 'avc1.4D4028']
      let selectedCodec = ''
      for (const codec of candidates) {
        try {
          const support = await EncoderCtor.isConfigSupported({ codec, width, height, bitrate, framerate: fps, avc: { format: 'avc' } })
          if (support?.supported) { selectedCodec = codec; break }
        } catch { /* try next codec */ }
      }
      if (!selectedCodec) throw Error('浏览器没有可用的 1080p H.264 编码器，无法导出 MP4')
      const encoded: Mp4EncodedFrame[] = []
      let encodeError: unknown
      let avcC: Uint8Array | undefined
      const encoder = new EncoderCtor({
        output: (chunk, metadata) => {
          const bytes = new Uint8Array(chunk.byteLength)
          chunk.copyTo(bytes)
          encoded.push({ data: bytes, timestampUs: chunk.timestamp, keyframe: chunk.type === 'key' })
          const description = toBytes(metadata?.decoderConfig?.description)
          if (!avcC && description && description.length > 6) avcC = new Uint8Array(description)
        },
        error: (error) => { encodeError = error }
      })
      encoder.configure({
        codec: selectedCodec, width, height, bitrate, framerate: fps,
        avc: { format: 'avc' }, latencyMode: 'quality', bitrateMode: 'variable'
      })
      // MessageChannel macrotask yield is never paused/throttled by Chrome's background-tab policies.
      const nextFrame = () => yieldImmediate()
      const yieldUntil = async (ms: number): Promise<void> => {
        const end = performance.now() + ms
        while (performance.now() < end) await yieldImmediate()
      }
      await yieldUntil(40)
      const progressState = (globalThis as unknown as { __MODCRAFTING_EXPORT_PROGRESS__?: { index: number; total: number; frameMs: number; sceneKind?: string; phase: string; rasterPhase?: string; snapshotFailures?: number } })
      const updateProgress = (index: number, timeMs: number, phase: string, sceneKind?: string): void => {
        progressState.__MODCRAFTING_EXPORT_PROGRESS__ = {
          index, total: frameCount, frameMs: timeMs, phase,
          ...(sceneKind ? { sceneKind } : {}),
          rasterPhase: (globalThis as unknown as { __MODCRAFTING_RASTER_PHASE__?: string }).__MODCRAFTING_RASTER_PHASE__ || '',
          snapshotFailures
        }
      }
      let snapshotFailures = 0
      const waitForSceneReady = async (scene: FilmSceneView, sceneIndex: number, frameIndex: number) => {
        updateProgress(frameIndex, boundaries[sceneIndex] ?? 0, 'scene-enter', scene.kind)
        flushSync(() => setExportFrameMs(Math.min(total, boundaries[sceneIndex] ?? 0)))
        const startedAt = performance.now()
        const deadline = startedAt + 2800
        await yieldUntil(180)
        while (performance.now() < deadline) {
          updateProgress(frameIndex, boundaries[sceneIndex] ?? 0, 'scene-ready-check', scene.kind)
          await yieldUntil(30)
          const root = exportFrameRef.current
          if (!root) continue
          let pending = performance.now() - startedAt < 240
          if (scene.kind === 'source') {
            const stage = root.querySelector('.atlas-stage')
            const layer = root.querySelector('.atlas-layer.is-live')
            const waiting = root.querySelector('.atlas-waiting, .atlas-opening')
            const tour = root.querySelector('[data-tour]')?.getAttribute('data-tour')
            const hasContent = layer && layer.querySelectorAll('.atlas-tile, .atlas-leaf').length > 0
            if (!stage || !layer || !hasContent || waiting || tour !== 'ready') pending = true
          } else if (scene.kind === 'report' || (scene.kind === 'test' && !(Array.isArray(scene.data.frames) && scene.data.frames.length > 0))) {
            if (!root.querySelector('.verdict-hero, .studio-card, .panel-state')) pending = true
          }
          if (!pending && (scene.kind === 'game' || scene.kind === 'test' || scene.kind === 'texture')) {
            const images = Array.from(root.querySelectorAll<HTMLImageElement>('img'))
            if (images.some((image) => !image.complete || image.naturalWidth === 0)) pending = true
          }
          if (!pending) { await yieldUntil(60); return }
        }
      }
      flushSync(() => setExportFrameMs(0))
      await yieldUntil(30)
      let lastSceneIndex = -1
      updateProgress(0, 0, 'start')
      for (let index = 0; index < frameCount; index += 1) {
        if (exportRenderErrorRef.current) throw exportRenderErrorRef.current
        if (encodeError) throw encodeError
        const rawTime = Math.min(total, (index / fps) * 1000)
        let sceneIndex = 0
        for (let i = 0; i < boundaries.length; i += 1) if (boundaries[i] <= rawTime) sceneIndex = i
        const timeMs = Math.max(rawTime, boundaries[sceneIndex] || 0)
        if (sceneIndex !== lastSceneIndex) {
          lastSceneIndex = sceneIndex
          await waitForSceneReady(scenes[sceneIndex], sceneIndex, index)
        }
        updateProgress(index, timeMs, 'flush', scenes[sceneIndex]?.kind)
        flushSync(() => setExportFrameMs(timeMs))
        const frameElement = exportFrameRef.current
        if (!frameElement) throw Error('1080p 导出舞台尚未就绪')
        updateProgress(index, timeMs, 'rasterize', scenes[sceneIndex]?.kind)
        try {
          setRasterPhase('begin')
          await rasterizeElement(frameElement, { width, height, targetCanvas: canvas, timeoutMs: 4500 })
        } catch (cause) {
          snapshotFailures += 1
          console.warn('[film-export] frame snapshot failed, keeping previous frame', index, cause)
        }
        updateProgress(index, timeMs, 'encode', scenes[sceneIndex]?.kind)
        const timestampUs = Math.round((index * 1_000_000) / fps)
        const videoFrame = new VideoFrameCtor(canvas, { timestamp: timestampUs, duration: Math.round(1_000_000 / fps) })
        encoder.encode(videoFrame, { keyFrame: index % keyframeInterval === 0 })
        videoFrame.close()
        const queueWaitStart = performance.now()
        while (encoder.encodeQueueSize > 8) {
          updateProgress(index, timeMs, `encode-queue:${encoder.encodeQueueSize}`, scenes[sceneIndex]?.kind)
          await yieldUntil(5)
          if (encodeError) throw encodeError
          if (performance.now() - queueWaitStart > 20000) throw Error('H.264 编码器队列长时间未消费（编码器停滞）')
        }
        updateProgress(index + 1, timeMs, 'done-frame', scenes[sceneIndex]?.kind)
        if (index % 20 === 0 || index === frameCount - 1) {
          setExporting(`逐帧导出 1080p MP4 · 60fps · ${Math.min(100, Math.round(((index + 1) / frameCount) * 100))}%`)
        }
      }
      updateProgress(frameCount, total, 'flushing-encoder')
      if (exportRenderErrorRef.current) throw exportRenderErrorRef.current
      await encoder.flush()
      encoder.close()
      if (encodeError) throw encodeError
      if (encoded.length === 0) throw Error('编码器没有输出任何帧')
      if (!avcC) throw Error('编码器没有返回 H.264 配置（avcC）')
      if (snapshotFailures > 0) console.warn(`[film-export] ${snapshotFailures} frame snapshots reused the previous frame`)
      const bytes = muxMp4(encoded, { width, height, fps, avcC })
      const blob = new Blob([new Uint8Array(bytes)], { type: 'video/mp4' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `modcrafting-process-${sessionId.slice(0, 8)}-1080p.mp4`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
    } catch (cause) {
      setError(`导出失败：${formatUiError(cause)}`)
    } finally {
      ;(globalThis as unknown as { __MODCRAFTING_EXPORT_DPR__: number }).__MODCRAFTING_EXPORT_DPR__ = 1
      setExportFrameMs(null)
      setExporting('')
    }
  }

  if (error && !data) {
    return <section className="panel film-workspace"><p className="error">{error}</p><p className="muted">过程回放会在你开发时自动录制，稍后刷新再试。</p></section>
  }
  if (!loading && data && scenes.length === 0) {
    return <PanelEmptyState
      title="还没有录到开发过程"
      description={readOnly ? '这个会话没有产生可回放的开发片段。' : '继续开发即可：写代码、读源码、保存贴图/模型/建筑、运行游戏测试与查看报告都会按时间顺序自动进入过程回放。'}
      hint="保存贴图/模型/建筑与运行测试时自动录制；静止画面和启动画面会被过滤，不会占用空间。"
    />
  }

  const skipped = data?.film.skipped ?? { staticScenes: 0, staticFrames: 0, startupFrames: 0, idleMs: 0 }
  const iterations = data?.summary.iterations ?? 1
  const grouped: Array<{ iteration: number; items: Array<{ scene: FilmSceneView; index: number; startMs: number }> }> = []
  scenes.forEach((scene, index) => {
    const last = grouped.at(-1)
    const entry = { scene, index, startMs: boundaries[index] }
    if (last && last.iteration === scene.iteration) last.items.push(entry)
    else grouped.push({ iteration: scene.iteration, items: [entry] })
  })

  return <section className="panel film-workspace" aria-label="开发过程回放">
    <div className="film-head">
      <div>
        <p className="eyebrow">PROCESS REEL · {(data?.film.finalizedAt || readOnly) ? '任务结束归档' : '实时录制中'}</p>
        <h2><IconFilm size="sm" /> 开发过程回放</h2>
        <p className="muted">按 Agent 真实执行状态自动录制与编排：真实用户 Prompt、源码图谱读写与聚焦动效、贴图、材质模型、建筑、实机测试与报告速览；轮次严格等于真实用户 Prompt 数，不套固定流程。</p>
      </div>
      <div className="film-head-actions">
        <button type="button" disabled={Boolean(loading)} onClick={() => void load()}><IconRefresh size="sm" />刷新</button>
        <button type="button" disabled={!scenes.length || Boolean(exporting)} onClick={downloadJson}><IconDownload size="sm" />导出清单</button>
        <button type="button" className="primary" disabled={!scenes.length || Boolean(exporting)} onClick={() => void exportMp4()}>{exporting || '导出 MP4 视频 · 1080p 60fps'}</button>
      </div>
    </div>

    <div className="film-stats">
      <span className="pill">{scenes.length} 个片段</span>
      <span className="pill">总时长 {formatDuration(totalMs)}</span>
      <span className="pill">{iterations} 轮真实用户 Prompt</span>
      <span className="pill">已过滤静止画面 {skipped.staticFrames} 帧</span>
      <span className="pill">已跳过启动画面 {skipped.startupFrames} 帧</span>
      <span className="pill">跳过无变化片段 {skipped.staticScenes} 次</span>
      {skipped.idleMs > 400 && <span className="pill">压缩挂机 {Math.round(skipped.idleMs / 1000)} 秒</span>}
      {data?.film.finalizedAt && <span className="pill pill-accent">会话已结束 · 已归档</span>}
    </div>

    {error && <div className="callout bad" role="alert">{error}</div>}

    <div className="film-layout">
      <div className="film-player">
        <FilmStage
          scene={activeScene}
          timeMs={localTime}
          context={{ sessionId, projectPath, jobs }}
          frameRef={stageFrameRef}
          scenes={scenes}
        />
        <div className="film-controls">
          <button type="button" className="primary" disabled={!scenes.length || Boolean(exporting)} onClick={() => { if (elapsed >= totalMs) setElapsed(0); setPlaying((value) => !value) }}>
            {playing ? <><IconSquare size="sm" />暂停</> : <><IconPlay size="sm" />播放</>}
          </button>
          <button type="button" disabled={!scenes.length} onClick={prevScene}>上一段</button>
          <button type="button" disabled={!scenes.length} onClick={nextScene}>下一段</button>
          <span className="film-clock">{formatClock(elapsed)} / {formatClock(totalMs)}</span>
          <label className="film-scrubber grow">
            <input
              type="range" min={0} max={Math.max(1, totalMs)} step={50} value={Math.min(elapsed, totalMs)}
              aria-label="过程回放进度"
              onChange={(event) => { setPlaying(false); setElapsed(Number(event.target.value)) }}
            />
          </label>
          <label className="check"><input type="checkbox" checked={loop} onChange={(event) => setLoop(event.target.checked)} />循环</label>
        </div>
        <div className="film-timeline" aria-label="过程回放时间线">
          {scenes.map((scene, index) => {
            const width = `${(Math.max(400, scene.durationMs || 0) / Math.max(1, totalMs)) * 100}%`
            const active = index === activeIndex
            return <button
              key={scene.id}
              type="button"
              className={`film-segment${active ? ' active' : ''}${index < activeIndex ? ' passed' : ''}`}
              style={{ width, background: KIND_COLORS[scene.kind] ?? '#94a3b8' }}
              title={`${scene.title} · ${formatDuration(scene.durationMs)}`}
              aria-label={`跳到片段 ${index + 1}：${scene.title}`}
              onClick={() => { setPlaying(false); setElapsed(boundaries[index]) }}
            />
          })}
        </div>
        {activeScene && <p className="muted film-active-note">当前片段：{KIND_LABELS[activeScene.kind] ?? activeScene.kind} · {activeScene.title}{activeScene.subtitle ? ` · ${activeScene.subtitle}` : ''}</p>}
      </div>

      <aside className="film-scene-list" aria-label="过程片段列表">
        {grouped.map((group) => <section key={group.iteration} className="film-loop">
          <h3>第 {group.iteration} 轮</h3>
          {group.items.map(({ scene, index, startMs }) => <button
            key={scene.id}
            type="button"
            className={`film-scene-item${index === activeIndex ? ' active' : ''}`}
            onClick={() => { setPlaying(false); setElapsed(startMs) }}
          >
            <span className="film-kind-dot" style={{ background: KIND_COLORS[scene.kind] ?? '#94a3b8' }} />
            <span className="film-kind-tag">{KIND_LABELS[scene.kind] ?? scene.kind}</span>
            <span className="film-scene-text">
              <strong>{scene.title}</strong>
              {scene.subtitle && <small>{scene.subtitle}</small>}
            </span>
            <span className="film-scene-time">{formatClock(startMs)} · {formatDuration(scene.durationMs)}</span>
          </button>)}
        </section>)}
      </aside>
    </div>
    {exportFrameMs !== null && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="film-export-hd-host"
            aria-hidden="true"
            style={{ position: 'fixed', left: -10000, top: 0, width: 1920, height: 1080, overflow: 'hidden', pointerEvents: 'none', contentVisibility: 'visible' }}
          >
            <FilmExportErrorBoundary onError={(err) => { exportRenderErrorRef.current = err }}>
              <FilmStage
                scene={activeSceneForExport(scenes, exportFrameMs)}
                timeMs={exportLocalTime(scenes, exportFrameMs)}
                context={{ sessionId, projectPath, jobs }}
                frameRef={exportFrameRef}
                scenes={scenes}
                hd
              />
            </FilmExportErrorBoundary>
          </div>,
          document.body
        )
      : null}
  </section>
}
