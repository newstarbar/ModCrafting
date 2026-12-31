import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { buildRevealDurationMs } from '../../../../modcrafting-core/src/creation-reveal.ts'
import { action } from '../../client.ts'
import { PanelEmptyState } from '../../shell/PanelState.tsx'
import { formatUiError, isAbortError } from '../../ui-utils.ts'
import { ReplayCanvas } from './ReplayCanvas.tsx'

type BuildRow = { buildId: string; name?: string; revision?: string; blockCount?: number; size?: [number, number, number] }
type Step = { index: number; op: string; count: number; first: number }
type Replay = {
  buildId: string
  size: [number, number, number]
  blockCount: number
  palette: Array<{ id: string; properties: Record<string, string> }>
  blocks: Array<{ x: number; y: number; z: number; state: number }>
  steps: Step[]
  note: string
  /** Palette index -> `data:image/png` material tile (client jar cache, or procedural fallback). */
  textures: Record<number, string>
  /** Palette index -> [r,g,b], the keyword fallback when no texture exists. */
  colors: Array<[number, number, number]>
  textured: boolean
}

const OP_LABELS: Record<string, string> = {
  box: '体量 / 台基', line: '线条', cylinder: '圆柱', sphere: '球体', dome: '穹顶',
  roof: '屋顶', carve: '挖空（门窗）', blocks: '单块', layers: '逐层', replace: '替换', mirror: '镜像'
}

/**
 * Replay a saved build in the compiler's own op order.
 *
 * The order comes from reveal.json written by `fabric_build_workspace save`, not
 * from geometry: the plinth appears before the walls, the roof after them, the
 * door last. That is the difference between "watch the AI build" and a decorative
 * fade-in — the sequence is the actual sequence of ops the Agent wrote.
 */
export function BuildReplayPanel({ projectPath, revision }: { projectPath: string; readOnly: boolean; revision?: string }) {
  const [builds, setBuilds] = useState<BuildRow[]>([])
  const [selected, setSelected] = useState('')
  const [replay, setReplay] = useState<Replay>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState('')
  const [cursor, setCursor] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speedMode, setSpeedMode] = useState<'auto' | '8' | '40' | '160' | '600'>('auto')
  const [stepMode, setStepMode] = useState(false)
  const last = useRef(0)
  const loadSeqRef = useRef(0)

  const load = useCallback(async (buildId: string) => {
    const seq = ++loadSeqRef.current
    setLoading('读取建筑')
    setError('')
    try {
      const value = await action<Replay & { ok: true }>({ operation: 'build_replay', projectPath, buildId })
      if (seq !== loadSeqRef.current) return
      setReplay(value)
      setSelected(buildId)
      setCursor(0)
      setPlaying(false)
    } catch (cause) { if (seq === loadSeqRef.current && !isAbortError(cause)) setError(formatUiError(cause)) }
    finally { if (seq === loadSeqRef.current) setLoading('') }
  }, [projectPath])

  useEffect(() => {
    let active = true
    setLoading('列出建筑')
    action<{ builds: BuildRow[] }>({ operation: 'builds', projectPath })
      .then((value) => {
        if (!active) return
        setBuilds(value.builds)
        const next = value.builds.find(build => build.buildId === selected)?.buildId ?? value.builds.at(-1)?.buildId
        if (next && next !== selected) void load(next)
        else if (!next) setReplay(undefined)
      })
      .catch((cause) => { if (active && !isAbortError(cause)) setError(formatUiError(cause)) })
      .finally(() => { if (active) setLoading('') })
    return () => { active = false }
    // The revision is the project fingerprint the shell polls; a new saved build
    // changes it, so the list refreshes without the Agent telling the browser.
  }, [projectPath, revision]) // eslint-disable-line react-hooks/exhaustive-deps

  const total = replay?.blocks.length ?? 0
  // Auto mode scales the reveal to 3–6 s from the structure's size instead of dragging on.
  const autoDurationMs = useMemo(() => replay ? buildRevealDurationMs(replay.blockCount, replay.size) : 4000, [replay])
  const speed = speedMode === 'auto' ? (total > 0 ? total / Math.max(0.5, autoDurationMs / 1000) : 40) : Number(speedMode)

  useEffect(() => {
    if (!playing || !replay) return
    let raf = 0
    last.current = performance.now()
    const tick = (now: number) => {
      const elapsed = now - last.current
      last.current = now
      setCursor(current => {
        const next = current + (elapsed / 1000) * speed
        if (next >= total) { setPlaying(false); return total }
        // Step mode pauses at the end of each op, so "next step" becomes a way to
        // read the build op by op instead of watching it blur past.
        if (stepMode) {
          const boundary = replay.steps.find(step => step.first + step.count - 1 > current)
          if (boundary) {
            const stop = boundary.first + boundary.count - 1
            if (next >= stop) { setPlaying(false); return stop }
          }
        }
        return next
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, replay, speed, total, stepMode])

  const stepAt = useMemo(() => {
    if (!replay?.steps.length) return undefined
    const placed = Math.floor(cursor)
    return [...replay.steps].reverse().find(step => step.first <= placed) ?? replay.steps[0]
  }, [replay, cursor])

  function play() {
    if (cursor >= total) setCursor(0)
    setPlaying(true)
  }
  function nextStep() {
    if (!replay?.steps.length) return
    const placed = Math.floor(cursor)
    const upcoming = replay.steps.find(step => step.first > placed)
    // Advance to the *end* of the next op, not to its start: the button reveals
    // one op, and `first` is 1-based so its last block is `first + count - 2`.
    setCursor(upcoming ? Math.min(total, upcoming.first - 1 + upcoming.count) : total)
    setPlaying(false)
  }

  if (error && !replay) return <section className="panel"><p className="error">{error}</p><p className="muted">回放只读 .modcrafting/builds 里保存过的建筑。</p></section>
  if (!builds.length && !loading) {
    return <PanelEmptyState
      title="还没有可回放的建筑"
      description="启用 --toolsets=build 后让 AI 用 mc_build_workspace 保存建筑方案，或在这里打开已保存的建筑工程。"
      hint="保存后的建筑会写入 .modcrafting/builds/<buildId>/，回放读取其中的 structure.nbt 与 reveal.json。"
    />
  }

  return <section className="panel replay-workspace" aria-label="搭建回放">
    <div className="row replay-toolbar">
      <label className="grow">建筑
        <select value={selected} disabled={Boolean(loading)} onChange={(event) => void load(event.target.value)}>
          {builds.map(build => <option key={build.buildId} value={build.buildId}>{build.name ? `${build.name} · ${build.buildId}` : build.buildId}{build.blockCount !== undefined ? ` · ${build.blockCount} 块` : ''}</option>)}
        </select>
      </label>
      <button type="button" disabled={Boolean(loading)} onClick={() => selected && void load(selected)}>重新读取</button>
    </div>
    {replay && <>
      <div className="replay-stage">
        <ReplayCanvas replay={replay} placed={Math.floor(cursor)} />
      </div>
      <div className="row replay-controls">
        <button type="button" className="primary" onClick={() => playing ? setPlaying(false) : play()}>{playing ? '暂停' : cursor >= total ? '重播' : '播放'}</button>
        <button type="button" disabled={!replay.steps.length || cursor >= total} onClick={nextStep}>下一步</button>
        <button type="button" onClick={() => { setCursor(0); setPlaying(false) }}>回到开始</button>
        <label className="replay-range">进度
          <input type="range" min={0} max={total} step={1} value={Math.floor(cursor)} onChange={(event) => { setPlaying(false); setCursor(Number(event.target.value)) }} />
        </label>
        <label className="replay-speed">速度
          <select value={speedMode} onChange={(event) => setSpeedMode(event.target.value as typeof speedMode)}>
            <option value="auto">自动（{(autoDurationMs / 1000).toFixed(1)} 秒）</option>
            <option value="8">慢</option><option value="40">正常</option><option value="160">快</option><option value="600">极快</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={stepMode} onChange={(event) => { setStepMode(event.target.checked); if (event.target.checked) setPlaying(false) }} />按操作停</label>
      </div>
      <div className="replay-progress">
        <div className="replay-bar"><span style={{ width: `${total ? Math.min(100, (cursor / total) * 100) : 0}%` }} /></div>
        <div className="row replay-stats">
          <span><strong>{Math.min(Math.floor(cursor), total)}</strong> / {total} 块</span>
          <span>{stepAt ? `当前：${OP_LABELS[stepAt.op] ?? stepAt.op}` : replay.note}</span>
          <span className="muted">{replay.size[0]}×{replay.size[1]}×{replay.size[2]}{replay.textured ? ' · 客户端纹理' : ' · 近似配色'} · 完整搭建约 {(autoDurationMs / 1000).toFixed(1)} 秒</span>
        </div>
      </div>
      <ol className="replay-steps" aria-label="操作顺序">
        {replay.steps.map(step => {
          const done = step.first + step.count - 1 <= Math.floor(cursor)
          const current = stepAt?.index === step.index
          return <li key={step.index} className={`replay-step${done ? ' done' : ''}${current ? ' current' : ''}`}>
            <button type="button" onClick={() => { setPlaying(false); setCursor(Math.min(total, step.first + step.count - 1)) }} title={`跳到第 ${step.index + 1} 个操作之后`}>
              <strong>{OP_LABELS[step.op] ?? step.op}</strong><small>{step.count} 块</small>
            </button>
          </li>
        })}
      </ol>
    </>}
  </section>
}
