import { useMemo, useState } from 'react'
import type { BridgeResult, GameRuntimeStatus } from '../../../../modcrafting-core/src/contracts.ts'
import { gameTestTemplate, type GameAction, type GameAssertion, type GameFeatureType, type GameTestSpec } from '../../../../modcrafting-core/src/domain.ts'
import { action } from '../../client.ts'
import { witnessViewLabel, type WitnessCaptureView } from './captureView.ts'
import { IconAlert, IconCamera, IconCheck, IconCode, IconFilm, IconFlask, IconPlay, IconPlus, IconRefresh, IconSend, IconTrash } from '../../Icon.tsx'
import { formatUiError, isAbortError } from '../../ui-utils.ts'

const PRESETS: ReadonlyArray<{ type: GameFeatureType; title: string; desc: string }> = [
  { type: 'new_item', title: '新物品验证', desc: '发放物品并断言背包数量' },
  { type: 'new_block', title: '新方块验证', desc: '放置方块并断言坐标方块 ID' },
  { type: 'new_recipe', title: '合成配方验证', desc: '解锁配方并核对材料准备' },
  { type: 'entity_behavior', title: '生物实体行为', desc: '召唤带标签实体并断言存活' },
  { type: 'player_interaction', title: '玩家交互动作', desc: '模拟输入并校验世界状态' },
  { type: 'hud_gui', title: '界面与 HUD', desc: '验证客户端 HUD 与视觉渲染' }
]

interface SequenceCaptureResult {
  ok: boolean
  mode?: 'live' | 'ticks' | 'frames'
  frameCount?: number
  intervalMs?: number
  durationMs?: number
  cleanHud?: boolean
  view?: WitnessCaptureView | string
  fps?: { avg: number; min: number; max: number }
  ticks?: {
    frozen?: boolean
    slowMode?: boolean
    tickRate?: number
    startWorldTick?: number
    triggerWorldTick?: number
    endWorldTick?: number
    stepped?: number
    preRoll?: number
    settleMs?: number
    restored?: boolean
    restoreError?: string
  }
  warnings?: string[]
  capture?: {
    requestedDurationMs?: number
    elapsedMs?: number
    renderFrames?: number
    capturedFrames?: number
    droppedFrames?: number
    gaps?: Array<{ afterIndex?: number; missed?: number }>
    avgFps?: number
    renderMs?: { avg?: number; p95?: number; max?: number }
    bytes?: number
    scale?: number
    format?: string
    readback?: string
    pboFrames?: number
    screenshotFrames?: number
    truncated?: boolean
    stopReason?: string
  }
  metrics?: {
    frameCount?: number
    duplicateFrames?: number
    maxDiffFrame?: number
    maxDiffValue?: number
    keyFrames?: number[]
  }
  analysis?: {
    scope?: string
    verdict?: 'PASS' | 'FAIL' | 'INCONCLUSIVE'
    reason?: string
    note?: string
    anomalies?: Array<{ type?: string; frames?: number[]; detail?: string }>
  }
  contactSheetPath?: string
  contactSheetImage?: string
  error?: string
}

export function VisualTestsPanel({
  specText,
  setSpecText,
  game,
  snapshot,
  image,
  disabled,
  projectPath,
  onRunTest,
  onSnapshot,
  onScreenshot
}: {
  specText: string
  setSpecText: (v: string) => void
  game?: GameRuntimeStatus
  snapshot?: BridgeResult
  image: string
  disabled: boolean
  projectPath?: string
  onRunTest: (mode: 'auto' | 'live' | 'headless') => void
  onSnapshot: () => void
  onScreenshot: (cleanHud: boolean) => void
}) {
  const [selectedPreset, setSelectedPreset] = useState<GameFeatureType>('player_interaction')
  const [lane, setLane] = useState<'auto' | 'live' | 'headless'>('auto')
  const [cleanHud, setCleanHud] = useState(true)
  const [seqMode, setSeqMode] = useState<'ticks' | 'frames' | 'live'>('ticks')
  const [seqFrames, setSeqFrames] = useState(20)
  const [seqInterval, setSeqInterval] = useState(500)
  const [seqPreRoll, setSeqPreRoll] = useState(1)
  const [seqTrigger, setSeqTrigger] = useState('')
  const [seqTickRate, setSeqTickRate] = useState('')
  const [seqDuration, setSeqDuration] = useState(3000)
  const [seqMaxFrames, setSeqMaxFrames] = useState(900)
  const [seqScale, setSeqScale] = useState(0.5)
  const [seqFormat, setSeqFormat] = useState<'jpg' | 'png'>('jpg')
  const [seqReadback, setSeqReadback] = useState<'auto' | 'screenshot' | 'pbo'>('auto')
  const [seqView, setSeqView] = useState<WitnessCaptureView>('main')
  const [seqBusy, setSeqBusy] = useState(false)
  const [seqResult, setSeqResult] = useState<SequenceCaptureResult>()
  const [showRawJson, setShowRawJson] = useState(false)
  const [newCmd, setNewCmd] = useState('')
  const [newWaitMs, setNewWaitMs] = useState(500)
  const [newAssertKind, setNewAssertKind] = useState<'inventory_contains' | 'entity_exists' | 'hud_text' | 'command_result'>('hud_text')
  const [newAssertValue, setNewAssertValue] = useState('')
  const [pinNote, setPinNote] = useState('')
  const [pinStatus, setPinStatus] = useState('')

  const parsed = useMemo(() => {
    try {
      const value = JSON.parse(specText)
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return { ok: false as const, error: '测试规格必须是 JSON 对象' }
      }
      return { ok: true as const, value: value as GameTestSpec }
    } catch (e) {
      return { ok: false as const, error: String(e) }
    }
  }, [specText])

  const specActions = parsed.ok && Array.isArray(parsed.value.actions) ? parsed.value.actions : []
  const specAssertions = parsed.ok && Array.isArray(parsed.value.assertions) ? parsed.value.assertions : []

  function applyPreset(type: GameFeatureType) {
    if (disabled) return
    setSelectedPreset(type)
    setSpecText(JSON.stringify(gameTestTemplate(type), null, 2))
  }

  function updateSpecField(mutator: (spec: GameTestSpec) => GameTestSpec) {
    if (!parsed.ok || disabled) return
    setSpecText(JSON.stringify(mutator(structuredClone(parsed.value)), null, 2))
  }

  function addCommandAction() {
    const cmd = newCmd.trim().replace(/^\//, '')
    if (!cmd) return
    updateSpecField((s) => ({ ...s, actions: [...(Array.isArray(s.actions) ? s.actions : []), { type: 'command', command: cmd, label: `命令 /${cmd}` }] }))
    setNewCmd('')
  }

  function addWaitAction() {
    const ms = Math.max(50, Math.min(10000, Number(newWaitMs) || 300))
    updateSpecField((s) => ({ ...s, actions: [...(Array.isArray(s.actions) ? s.actions : []), { type: 'wait', ms, label: `等待 ${ms}ms` }] }))
  }

  function removeAction(idx: number) {
    updateSpecField((s) => ({ ...s, actions: (Array.isArray(s.actions) ? s.actions : []).filter((_, i) => i !== idx) }))
  }

  function addAssertion() {
    const val = newAssertValue.trim()
    if (!val) return
    let next: GameAssertion
    if (newAssertKind === 'inventory_contains') next = { type: 'inventory_contains', itemId: val.includes(':') ? val : `minecraft:${val}`, countAtLeast: 1 }
    else if (newAssertKind === 'entity_exists') next = { type: 'entity_exists', entityType: val.includes(':') ? val : `minecraft:${val}`, exists: true }
    else if (newAssertKind === 'hud_text') next = { type: 'hud_text', text: val, match: 'contains' }
    else next = { type: 'command_result', command: val.replace(/^\//, ''), minResult: 1 }
    updateSpecField((s) => ({ ...s, assertions: [...(Array.isArray(s.assertions) ? s.assertions : []), next] }))
    setNewAssertValue('')
  }

  function removeAssertion(idx: number) {
    updateSpecField((s) => ({ ...s, assertions: (Array.isArray(s.assertions) ? s.assertions : []).filter((_, i) => i !== idx) }))
  }

  async function runSequenceCapture() {
    setSeqBusy(true); setPinStatus('')
    try {
      const triggerCommands = seqMode !== 'live'
        ? seqTrigger.split(/\r?\n/).map((value) => value.trim().replace(/^\//, '')).filter(Boolean)
        : []
      const tickRateValue = seqMode === 'ticks' && seqTickRate.trim() !== '' ? Number(seqTickRate) : undefined
      const res = await action<SequenceCaptureResult>({
        operation: 'capture_sequence',
        mode: seqMode,
        ...(seqMode === 'ticks' ? { frames: seqFrames } : {}),
        ...(seqMode === 'live'
          ? { frames: seqFrames, intervalMs: seqInterval }
          : seqMode === 'ticks'
            ? {
                preRoll: seqPreRoll,
                ...(triggerCommands.length > 0 ? { triggerCommands } : {}),
                ...(tickRateValue !== undefined && Number.isFinite(tickRateValue) ? { tickRate: tickRateValue } : {})
              }
            : {
                durationMs: seqDuration,
                maxFrames: seqMaxFrames,
                scale: seqScale,
                format: seqFormat,
                readback: seqReadback,
                view: seqView,
                ...(triggerCommands.length > 0 ? { triggerCommands } : {})
              }),
        hideObserverHud: cleanHud,
        label: parsed.ok && typeof parsed.value.id === 'string' ? parsed.value.id.slice(0, 20) : 'capture'
      })
      setSeqResult(res)
    } catch (e) {
      if (!isAbortError(e)) setSeqResult({ ok: false, error: formatUiError(e) })
    } finally {
      setSeqBusy(false)
    }
  }

  async function pinVisualIssue(targetPath?: string) {
    const summary = pinNote.trim()
    if (!summary) return
    setPinStatus('发送中…')
    try {
      await action({ operation: 'feedback_add', kind: 'issue_pin', panel: 'tests', ...(targetPath ? { targetPath } : {}), summary, detail: '用户在测试工坊实机画面/帧序列中标记了视觉或玩法问题。' })
      setPinNote('')
      setPinStatus('已将视觉批注发送给 AI！')
    } catch (e) { if (!isAbortError(e)) setPinStatus(formatUiError(e)) }
  }

  const canRunNow = lane === 'headless' ? Boolean(projectPath) : lane === 'auto' ? Boolean(game?.canRunTests || projectPath) : Boolean(game?.canRunTests)

  return (
    <div className="studio-stack">
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h2><IconFlask size="sm" /> 可视化测试与动态取证工坊</h2>
            <p className="muted">选择场景预设并可视化增删动作/断言，支持 Live 实机与 Headless 无头双通道，以及电影/渲染模组专用的干净帧序列抓取。</p>
          </div>
          <div className="row wrap">
            <span className={`pill ${game?.canRunTests ? 'pill-ok' : 'pill-warn'}`}>{game?.canRunTests ? 'Observer V2 就绪' : '实时客户端未就绪'}</span>
            <button type="button" onClick={() => setShowRawJson((v) => !v)}><IconCode size="sm" />{showRawJson ? '收起 JSON' : '高级 JSON'}</button>
          </div>
        </div>

        <div className="preset-grid">
          {PRESETS.map((preset) => (
            <button key={preset.type} type="button" disabled={disabled} className={selectedPreset === preset.type ? 'preset-card active' : 'preset-card'} onClick={() => applyPreset(preset.type)}>
              <strong>{preset.title}</strong>
              <small>{preset.desc}</small>
            </button>
          ))}
        </div>

        {parsed.ok ? (
          <div className="spec-summary-grid">
            <div className="spec-box">
              <label>
                <span>场景 ID</span>
                <input value={parsed.value.id ?? ''} disabled={disabled} onChange={(e) => updateSpecField((s) => ({ ...s, id: e.target.value }))} />
              </label>
              <label>
                <span>执行通道</span>
                <select value={lane} disabled={disabled} onChange={(e) => setLane(e.target.value as 'auto' | 'live' | 'headless')}>
                  <option value="auto">自动选择（有客户端走 Live，否则无头）</option>
                  <option value="live">Live · 实机 Observer V2</option>
                  <option value="headless">Headless · 无头服务端 GameTest</option>
                </select>
              </label>
              <label className="check" style={{ marginTop: 6 }}>
                <input type="checkbox" checked={Boolean(parsed.value.visualOnly)} disabled={disabled} onChange={(e) => updateSpecField((s) => ({ ...s, visualOnly: e.target.checked }))} />
                <span>纯视觉人工确认 (visualOnly)</span>
              </label>
            </div>

            <div className="spec-box">
              <strong>动作序列 ({specActions.length})</strong>
              <ul className="editable-spec-list">
                {specActions.map((act: GameAction, i: number) => (
                  <li key={i}>
                    <span><code>{act.type}</code> {'command' in act ? `/${act.command}` : 'ms' in act ? `${act.ms}ms` : act.action}</span>
                    {!disabled && specActions.length > 1 && (
                      <button type="button" className="icon-btn-tiny" aria-label="删除动作" onClick={() => removeAction(i)} title="删除动作"><IconTrash size="xs" /></button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="row" style={{ gap: 4, marginTop: 8 }}>
                <input aria-label="新增测试命令" value={newCmd} disabled={disabled} onChange={(e) => setNewCmd(e.target.value)} placeholder="命令（如 epicintro play first_join）" style={{ margin: 0, padding: '5px 7px', fontSize: 12 }} onKeyDown={(e) => { if (e.key === 'Enter') addCommandAction() }} />
                <button type="button" className="icon-btn-tiny" aria-label="添加命令动作" disabled={disabled || !newCmd.trim()} onClick={addCommandAction} title="添加命令"><IconPlus size="xs" /></button>
              </div>
              <div className="row" style={{ gap: 4, marginTop: 6 }}>
                <input type="number" aria-label="等待毫秒数" min={50} max={10000} value={newWaitMs} disabled={disabled} onChange={(e) => setNewWaitMs(Number(e.target.value))} style={{ width: 90, margin: 0, padding: '5px 7px', fontSize: 12 }} />
                <button type="button" disabled={disabled} onClick={addWaitAction} style={{ padding: '4px 8px', fontSize: 12 }}>+ 等待 ms</button>
              </div>
            </div>

            <div className="spec-box">
              <strong>确定性断言 ({specAssertions.length})</strong>
              <ul className="editable-spec-list">
                {specAssertions.map((asrt: GameAssertion, i: number) => (
                  <li key={i}>
                    <span><code>{asrt.type}</code> {'itemId' in asrt ? asrt.itemId : 'blockId' in asrt ? asrt.blockId : 'text' in asrt ? `"${asrt.text}"` : 'command' in asrt ? `/${asrt.command}` : 'pointer' in asrt ? asrt.pointer : 'entityType' in asrt ? (asrt.entityType || asrt.tag || '') : ''}</span>
                    {!disabled && specAssertions.length > 1 && (
                      <button type="button" className="icon-btn-tiny" aria-label="删除断言" onClick={() => removeAssertion(i)} title="删除断言"><IconTrash size="xs" /></button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="row" style={{ gap: 4, marginTop: 8 }}>
                <select aria-label="断言类型" value={newAssertKind} disabled={disabled} onChange={(e) => setNewAssertKind(e.target.value as typeof newAssertKind)} style={{ width: 112, margin: 0, padding: '5px 6px', fontSize: 11 }}>
                  <option value="hud_text">HUD 文本</option>
                  <option value="inventory_contains">背包物品</option>
                  <option value="entity_exists">实体存在</option>
                  <option value="command_result">命令返回</option>
                </select>
                <input className="grow" aria-label="断言目标值" value={newAssertValue} disabled={disabled} onChange={(e) => setNewAssertValue(e.target.value)} placeholder="目标 ID / 文本" style={{ margin: 0, padding: '5px 7px', fontSize: 12, minWidth: 0 }} onKeyDown={(e) => { if (e.key === 'Enter') addAssertion() }} />
                <button type="button" className="icon-btn-tiny" aria-label="添加断言" disabled={disabled || !newAssertValue.trim()} onClick={addAssertion} title="添加断言"><IconPlus size="xs" /></button>
              </div>
            </div>
          </div>
        ) : (
          <div className="callout bad" role="alert"><IconAlert size="sm" /><span>JSON 语法错误：{parsed.error}</span></div>
        )}

        {showRawJson && (
          <textarea className="code-editor" aria-label="GameTest 规格 JSON" rows={13} value={specText} disabled={disabled} onChange={(e) => setSpecText(e.target.value)} />
        )}

        <div className="row wrap" style={{ marginTop: 10 }}>
          <button type="button" className="primary" disabled={disabled || !canRunNow || !parsed.ok} onClick={() => onRunTest(lane)}>
            <IconPlay size="sm" />执行测试（{lane === 'headless' ? '无头' : lane === 'live' ? 'Live' : '自动'}）
          </button>
          <button type="button" disabled={disabled || !game?.canRunTests} onClick={onSnapshot}><IconRefresh size="sm" />采集世界快照</button>
          <button type="button" disabled={disabled || !game?.canRunTests} onClick={() => onScreenshot(cleanHud)}><IconCamera size="sm" />截取干净画面</button>
          <label className="check" style={{ margin: '0 0 0 6px' }}>
            <input type="checkbox" checked={cleanHud} disabled={disabled} onChange={(e) => setCleanHud(e.target.checked)} />
            <span>截图隐藏 Observer AI 横幅</span>
          </label>
        </div>
      </section>

      {/* Dynamic Filmstrip / Contact-Sheet Sequence Capture for Cinematic & Visual Mods */}
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h3><IconFilm size="sm" /> 动态帧序列 & 接触表录制（渲染 / 动画 / 运镜专用）</h3>
            <p className="muted">{seqMode === 'ticks'
              ? '按 tick 单步抓帧：冻结世界后每个 tick 推进一帧并记录 worldTick/tickOffset（可选触发命令与慢放，最多 120 帧），同步生成 4 列接触表与 capture.json。'
              : seqMode === 'frames'
                ? '实时全帧录制：录制窗口内每个渲染帧都抓取（默认 PBO 延迟读回，失败自动回退截图读回），后台异步编码并产出 frames.json / metrics.json / 关键帧 / 接触表。机位可选默认视角或 Observer 层多机位（斜后上方跟拍 / 正上方俯视），录制结束自动恢复模组相机。'
                : '旧版按真实时间间隔抽帧（2–24 帧）：两次采样之间的事件可能被漏掉，仅用于兼容旧流程。'}</p>
          </div>
          <div className="row wrap">
            <label className="inline-select"><span>模式</span>
              <select value={seqMode} onChange={(e) => setSeqMode(e.target.value === 'live' ? 'live' : e.target.value === 'frames' ? 'frames' : 'ticks')} style={{ width: 132, margin: 0, padding: '5px 7px' }}>
                <option value="ticks">按 tick 单步</option>
                <option value="frames">实时全帧录制</option>
                <option value="live">间隔抽帧（旧）</option>
              </select>
            </label>
            {seqMode !== 'frames' && (
              <label className="inline-select"><span>帧数</span><input type="number" min={2} max={seqMode === 'ticks' ? 120 : 24} value={seqFrames} onChange={(e) => setSeqFrames(Number(e.target.value) || (seqMode === 'ticks' ? 20 : 8))} style={{ width: 64, margin: 0, padding: '5px 7px' }} /></label>
            )}
            {seqMode === 'ticks' && (
              <>
                <label className="inline-select"><span>触发前帧</span><input type="number" min={0} max={3} value={seqPreRoll} onChange={(e) => setSeqPreRoll(Math.max(0, Math.min(3, Number(e.target.value) || 0)))} style={{ width: 58, margin: 0, padding: '5px 7px' }} /></label>
                <label className="inline-select"><span>慢放 TPS</span><input type="text" inputMode="decimal" value={seqTickRate} onChange={(e) => setSeqTickRate(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="留空=冻结" style={{ width: 84, margin: 0, padding: '5px 7px' }} /></label>
              </>
            )}
            {seqMode === 'frames' && (
              <>
                <label className="inline-select"><span>时长 ms</span><input type="number" min={200} max={15000} step={100} value={seqDuration} onChange={(e) => setSeqDuration(Math.max(200, Math.min(15000, Number(e.target.value) || 3000)))} style={{ width: 78, margin: 0, padding: '5px 7px' }} /></label>
                <label className="inline-select"><span>帧上限</span><input type="number" min={60} max={1800} step={30} value={seqMaxFrames} onChange={(e) => setSeqMaxFrames(Math.max(60, Math.min(1800, Number(e.target.value) || 900)))} style={{ width: 70, margin: 0, padding: '5px 7px' }} /></label>
                <label className="inline-select"><span>缩放</span>
                  <select value={seqScale} onChange={(e) => setSeqScale(Number(e.target.value) || 0.5)} style={{ width: 76, margin: 0, padding: '5px 7px' }}>
                    <option value={1}>1.0</option>
                    <option value={0.5}>0.5</option>
                    <option value={0.25}>0.25</option>
                  </select>
                </label>
                <label className="inline-select"><span>格式</span>
                  <select value={seqFormat} onChange={(e) => setSeqFormat(e.target.value === 'png' ? 'png' : 'jpg')} style={{ width: 72, margin: 0, padding: '5px 7px' }}>
                    <option value="jpg">jpg</option>
                    <option value="png">png</option>
                  </select>
                </label>
                <label className="inline-select"><span>读回</span>
                  <select value={seqReadback} onChange={(e) => setSeqReadback(e.target.value === 'pbo' ? 'pbo' : e.target.value === 'screenshot' ? 'screenshot' : 'auto')} style={{ width: 112, margin: 0, padding: '5px 7px' }}>
                    <option value="auto">auto（PBO优先）</option>
                    <option value="pbo">pbo</option>
                    <option value="screenshot">screenshot</option>
                  </select>
                </label>
                <label className="inline-select" title="Observer 层多机位：录制窗口内临时接管主相机，可越过模组自己的电影镜头，结束后恢复">
                  <span>机位</span>
                  <select value={seqView} onChange={(e) => setSeqView(e.target.value === 'follow' ? 'follow' : e.target.value === 'topdown' ? 'topdown' : 'main')} style={{ width: 132, margin: 0, padding: '5px 7px' }}>
                    <option value="main">默认视角</option>
                    <option value="follow">斜后上方跟拍</option>
                    <option value="topdown">正上方俯视</option>
                  </select>
                </label>
              </>
            )}
            {seqMode === 'live' && (
              <label className="inline-select"><span>间隔 ms</span><input type="number" min={150} max={3000} step={50} value={seqInterval} onChange={(e) => setSeqInterval(Number(e.target.value) || 500)} style={{ width: 78, margin: 0, padding: '5px 7px' }} /></label>
            )}
            <button type="button" className="primary" disabled={disabled || !game?.bridgeReady || seqBusy} onClick={() => void runSequenceCapture()}>
              <IconFilm size="sm" />{seqBusy ? '正在连续抓帧…' : '抓取动态帧序列'}
            </button>
          </div>
        </div>
        {seqMode !== 'live' && (
          <textarea
            className="code-editor"
            rows={2}
            value={seqTrigger}
            onChange={(e) => setSeqTrigger(e.target.value)}
            placeholder={seqMode === 'frames'
              ? '触发命令（可选，每行一条，录制窗口开始时执行；例如 summon minecraft:lightning_bolt ~ ~ ~2）'
              : '触发命令（可选，每行一条，在冻结/慢放状态下执行；例如 summon minecraft:lightning_bolt ~ ~ ~2）'}
            style={{ marginTop: 8 }}
          />
        )}
        {seqResult && !seqResult.ok && <div className="callout bad"><IconAlert size="sm" /><span>{seqResult.error || '抓帧失败'}</span></div>}
        {seqResult?.ok && (
          <div className="studio-stack">
            <div className="row wrap">
              <span className="pill pill-ok">已抓取 {seqResult.frameCount} 帧 · {seqResult.durationMs}ms</span>
              {seqResult.mode && <span className="pill">{seqResult.mode === 'ticks' ? '按 tick 单步' : seqResult.mode === 'frames' ? '实时全帧' : '间隔抽帧'}</span>}
              {witnessViewLabel(seqResult.view) && <span className="pill pill-accent">机位 {witnessViewLabel(seqResult.view)}</span>}
              {seqResult.ticks && (
                <>
                  <span className="pill">{seqResult.ticks.slowMode ? `慢放 ${seqResult.ticks.tickRate} TPS` : '冻结单步'}</span>
                  <span className="pill">worldTick {seqResult.ticks.startWorldTick} → {seqResult.ticks.endWorldTick}（step {seqResult.ticks.stepped}）</span>
                  <span className={`pill ${seqResult.ticks.restored === false ? 'pill-bad' : 'pill-ok'}`}>{seqResult.ticks.restored === false ? 'tick 状态未恢复' : 'tick 状态已恢复'}</span>
                </>
              )}
              {seqResult.capture && (
                <>
                  <span className="pill">渲染 {seqResult.capture.renderFrames} → 写入 {seqResult.capture.capturedFrames} · 丢弃 {seqResult.capture.droppedFrames}</span>
                  {typeof seqResult.capture.avgFps === 'number' && <span className="pill">录制 {seqResult.capture.avgFps} FPS</span>}
                  {seqResult.capture.readback && <span className="pill">读回 {seqResult.capture.readback}</span>}
                  {typeof seqResult.capture.renderMs?.avg === 'number' && <span className="pill">帧尾开销 {seqResult.capture.renderMs.avg}ms（p95 {seqResult.capture.renderMs.p95}ms）</span>}
                  {seqResult.capture.truncated && <span className="pill pill-bad">提前截断{seqResult.capture.stopReason ? `：${seqResult.capture.stopReason}` : ''}</span>}
                </>
              )}
              {seqResult.metrics && (
                <span className="pill">重复帧 {seqResult.metrics.duplicateFrames} · 最大变化帧 #{seqResult.metrics.maxDiffFrame}（{seqResult.metrics.maxDiffValue}）</span>
              )}
              {seqResult.analysis?.verdict && (
                <span className={`pill ${seqResult.analysis.verdict === 'PASS' ? 'pill-ok' : seqResult.analysis.verdict === 'FAIL' ? 'pill-bad' : 'pill-warn'}`} title={seqResult.analysis.note}>视觉筛查 {seqResult.analysis.verdict}</span>
              )}
              {seqResult.fps && <span className="pill">FPS 均值 {seqResult.fps.avg}（{seqResult.fps.min}–{seqResult.fps.max}）</span>}
              {seqResult.cleanHud && <span className="pill pill-accent">纯净无 Observer HUD</span>}
            </div>
            {Array.isArray(seqResult.warnings) && seqResult.warnings.length > 0 && (
              <div className="callout bad"><IconAlert size="sm" /><span>{seqResult.warnings.join('；')}</span></div>
            )}
            {seqResult.analysis && (
              <div className={`callout ${seqResult.analysis.verdict === 'FAIL' ? 'bad' : ''}`}>
                <IconAlert size="sm" />
                <span>
                  视觉筛查 {seqResult.analysis.verdict}：{seqResult.analysis.reason}
                  {Array.isArray(seqResult.analysis.anomalies) && seqResult.analysis.anomalies.length > 0
                    ? `（${seqResult.analysis.anomalies.map((item) => `${item.type ?? 'anomaly'} @ ${(item.frames ?? []).slice(0, 6).join(',')}`).join('；')}）`
                    : ''}
                  {seqResult.analysis.note ? ` · ${seqResult.analysis.note}` : ''}
                </span>
              </div>
            )}
            {seqResult.contactSheetImage && (
              <figure className="screenshot-frame">
                <img src={seqResult.contactSheetImage} alt="动态帧序列接触表" />
              </figure>
            )}
            <div className="row wrap">
              <input className="grow" value={pinNote} onChange={(e) => setPinNote(e.target.value)} placeholder="这段运镜/特效节奏哪里需要优化？直接标给 AI…" />
              <button type="button" className="primary" disabled={disabled || !pinNote.trim()} onClick={() => void pinVisualIssue(seqResult.contactSheetPath)}><IconSend size="sm" />标注问题发给 AI</button>
            </div>
          </div>
        )}
      </section>

      {image && (
        <section className="studio-card">
          <div className="studio-card-head">
            <h3>实机游戏截图预览</h3>
            <span className="pill">{cleanHud ? '纯净成片视角' : '含 Observer HUD'}</span>
          </div>
          <figure className="screenshot-frame">
            <img src={image} alt="Minecraft 实机截图" />
          </figure>
          <div className="row wrap" style={{ marginTop: 10 }}>
            <input className="grow" value={pinNote} onChange={(e) => setPinNote(e.target.value)} placeholder="画面里模型/贴图/字体/光影有瑕疵？输入描述直接标记给 AI 修复…" />
            <button type="button" className="primary" disabled={disabled || !pinNote.trim()} onClick={() => void pinVisualIssue()}><IconSend size="sm" />标记问题发给 AI</button>
          </div>
          {pinStatus && <p className="tone-ok"><IconCheck size="sm" />{pinStatus}</p>}
        </section>
      )}

      {snapshot && (() => {
        const snapData = snapshot.data && typeof snapshot.data === 'object' ? snapshot.data as Record<string, unknown> : {}
        const player = snapData.player && typeof snapData.player === 'object' ? snapData.player as Record<string, unknown> : undefined
        return (
          <section className="studio-card">
            <h3>最新 Observer V2 快照</h3>
            <div className="kpi-grid">
              <div className="kpi-tile"><span>世界</span><strong>{String(snapData.worldName || '—')}</strong></div>
              <div className="kpi-tile"><span>玩家生命</span><strong>{String(player?.health ?? '—')}</strong></div>
              <div className="kpi-tile"><span>附近实体</span><strong>{Array.isArray(snapData.entities) ? snapData.entities.length : 0}</strong></div>
              <div className="kpi-tile"><span>状态</span><strong>{snapshot.ok ? '已采集' : '失败'}</strong></div>
            </div>
            <details style={{ marginTop: 8 }}>
              <summary>查看完整快照 JSON</summary>
              <pre className="live-log">{JSON.stringify(snapshot, null, 2)}</pre>
            </details>
          </section>
        )
      })()}
    </div>
  )
}
