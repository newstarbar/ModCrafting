import { useMemo, useState } from 'react'
import type { BridgeResult, GameRuntimeStatus } from '../../../../modcrafting-core/src/contracts.ts'
import { gameTestTemplate, type GameAction, type GameAssertion, type GameFeatureType, type GameTestSpec } from '../../../../modcrafting-core/src/domain.ts'
import { action } from '../../client.ts'
import { IconAlert, IconCamera, IconCheck, IconCode, IconFilm, IconFlask, IconPlay, IconPlus, IconRefresh, IconSend, IconTrash } from '../../Icon.tsx'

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
  frameCount?: number
  intervalMs?: number
  durationMs?: number
  cleanHud?: boolean
  fps?: { avg: number; min: number; max: number }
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
  const [seqFrames, setSeqFrames] = useState(8)
  const [seqInterval, setSeqInterval] = useState(500)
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
    try { return { ok: true as const, value: JSON.parse(specText) as GameTestSpec } }
    catch (e) { return { ok: false as const, error: String(e) } }
  }, [specText])

  function applyPreset(type: GameFeatureType) {
    setSelectedPreset(type)
    setSpecText(JSON.stringify(gameTestTemplate(type), null, 2))
  }

  function updateSpecField(mutator: (spec: GameTestSpec) => GameTestSpec) {
    if (!parsed.ok) return
    setSpecText(JSON.stringify(mutator(structuredClone(parsed.value)), null, 2))
  }

  function addCommandAction() {
    const cmd = newCmd.trim().replace(/^\//, '')
    if (!cmd) return
    updateSpecField((s) => ({ ...s, actions: [...s.actions, { type: 'command', command: cmd, label: `命令 /${cmd}` }] }))
    setNewCmd('')
  }

  function addWaitAction() {
    const ms = Math.max(50, Math.min(10000, Number(newWaitMs) || 300))
    updateSpecField((s) => ({ ...s, actions: [...s.actions, { type: 'wait', ms, label: `等待 ${ms}ms` }] }))
  }

  function removeAction(idx: number) {
    updateSpecField((s) => ({ ...s, actions: s.actions.filter((_, i) => i !== idx) }))
  }

  function addAssertion() {
    const val = newAssertValue.trim()
    if (!val) return
    let next: GameAssertion
    if (newAssertKind === 'inventory_contains') next = { type: 'inventory_contains', itemId: val.includes(':') ? val : `minecraft:${val}`, countAtLeast: 1 }
    else if (newAssertKind === 'entity_exists') next = { type: 'entity_exists', entityType: val.includes(':') ? val : `minecraft:${val}`, exists: true }
    else if (newAssertKind === 'hud_text') next = { type: 'hud_text', text: val, match: 'contains' }
    else next = { type: 'command_result', command: val.replace(/^\//, ''), minResult: 1 }
    updateSpecField((s) => ({ ...s, assertions: [...s.assertions, next] }))
    setNewAssertValue('')
  }

  function removeAssertion(idx: number) {
    updateSpecField((s) => ({ ...s, assertions: s.assertions.filter((_, i) => i !== idx) }))
  }

  async function runSequenceCapture() {
    setSeqBusy(true); setPinStatus('')
    try {
      const res = await action<SequenceCaptureResult>({
        operation: 'capture_sequence',
        frames: seqFrames,
        intervalMs: seqInterval,
        hideObserverHud: cleanHud,
        label: parsed.ok ? parsed.value.id.slice(0, 20) : 'capture'
      })
      setSeqResult(res)
    } catch (e) {
      setSeqResult({ ok: false, error: String(e) })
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
    } catch (e) { setPinStatus(String(e)) }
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
            <button key={preset.type} type="button" className={selectedPreset === preset.type ? 'preset-card active' : 'preset-card'} onClick={() => applyPreset(preset.type)}>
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
                <input value={parsed.value.id} onChange={(e) => updateSpecField((s) => ({ ...s, id: e.target.value }))} />
              </label>
              <label>
                <span>执行通道</span>
                <select value={lane} onChange={(e) => setLane(e.target.value as 'auto' | 'live' | 'headless')}>
                  <option value="auto">自动选择（有客户端走 Live，否则无头）</option>
                  <option value="live">Live · 实机 Observer V2</option>
                  <option value="headless">Headless · 无头服务端 GameTest</option>
                </select>
              </label>
              <label className="check" style={{ marginTop: 6 }}>
                <input type="checkbox" checked={Boolean(parsed.value.visualOnly)} onChange={(e) => updateSpecField((s) => ({ ...s, visualOnly: e.target.checked }))} />
                <span>纯视觉人工确认 (visualOnly)</span>
              </label>
            </div>

            <div className="spec-box">
              <strong>动作序列 ({parsed.value.actions?.length ?? 0})</strong>
              <ul className="editable-spec-list">
                {(parsed.value.actions ?? []).map((act: GameAction, i: number) => (
                  <li key={i}>
                    <span><code>{act.type}</code> {'command' in act ? `/${act.command}` : 'ms' in act ? `${act.ms}ms` : act.action}</span>
                    {parsed.value.actions.length > 1 && (
                      <button type="button" className="icon-btn-tiny" onClick={() => removeAction(i)} title="删除动作"><IconTrash size="xs" /></button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="row" style={{ gap: 4, marginTop: 8 }}>
                <input value={newCmd} onChange={(e) => setNewCmd(e.target.value)} placeholder="命令（如 epicintro play first_join）" style={{ margin: 0, padding: '5px 7px', fontSize: 12 }} onKeyDown={(e) => { if (e.key === 'Enter') addCommandAction() }} />
                <button type="button" className="icon-btn-tiny" disabled={!newCmd.trim()} onClick={addCommandAction} title="添加命令"><IconPlus size="xs" /></button>
              </div>
              <div className="row" style={{ gap: 4, marginTop: 6 }}>
                <input type="number" min={50} max={10000} value={newWaitMs} onChange={(e) => setNewWaitMs(Number(e.target.value))} style={{ width: 90, margin: 0, padding: '5px 7px', fontSize: 12 }} />
                <button type="button" onClick={addWaitAction} style={{ padding: '4px 8px', fontSize: 12 }}>+ 等待 ms</button>
              </div>
            </div>

            <div className="spec-box">
              <strong>确定性断言 ({parsed.value.assertions?.length ?? 0})</strong>
              <ul className="editable-spec-list">
                {(parsed.value.assertions ?? []).map((asrt: GameAssertion, i: number) => (
                  <li key={i}>
                    <span><code>{asrt.type}</code> {'itemId' in asrt ? asrt.itemId : 'blockId' in asrt ? asrt.blockId : 'text' in asrt ? `"${asrt.text}"` : 'command' in asrt ? `/${asrt.command}` : 'pointer' in asrt ? asrt.pointer : 'entityType' in asrt ? (asrt.entityType || asrt.tag || '') : ''}</span>
                    {parsed.value.assertions.length > 1 && (
                      <button type="button" className="icon-btn-tiny" onClick={() => removeAssertion(i)} title="删除断言"><IconTrash size="xs" /></button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="row" style={{ gap: 4, marginTop: 8 }}>
                <select value={newAssertKind} onChange={(e) => setNewAssertKind(e.target.value as typeof newAssertKind)} style={{ width: 112, margin: 0, padding: '5px 6px', fontSize: 11 }}>
                  <option value="hud_text">HUD 文本</option>
                  <option value="inventory_contains">背包物品</option>
                  <option value="entity_exists">实体存在</option>
                  <option value="command_result">命令返回</option>
                </select>
                <input className="grow" value={newAssertValue} onChange={(e) => setNewAssertValue(e.target.value)} placeholder="目标 ID / 文本" style={{ margin: 0, padding: '5px 7px', fontSize: 12, minWidth: 0 }} onKeyDown={(e) => { if (e.key === 'Enter') addAssertion() }} />
                <button type="button" className="icon-btn-tiny" disabled={!newAssertValue.trim()} onClick={addAssertion} title="添加断言"><IconPlus size="xs" /></button>
              </div>
            </div>
          </div>
        ) : (
          <div className="callout bad"><IconAlert size="sm" /><span>JSON 语法错误：{parsed.error}</span></div>
        )}

        {showRawJson && (
          <textarea className="code-editor" rows={13} value={specText} onChange={(e) => setSpecText(e.target.value)} />
        )}

        <div className="row wrap" style={{ marginTop: 10 }}>
          <button type="button" className="primary" disabled={disabled || !canRunNow || !parsed.ok} onClick={() => onRunTest(lane)}>
            <IconPlay size="sm" />执行测试（{lane === 'headless' ? '无头' : lane === 'live' ? 'Live' : '自动'}）
          </button>
          <button type="button" disabled={disabled || !game?.canRunTests} onClick={onSnapshot}><IconRefresh size="sm" />采集世界快照</button>
          <button type="button" disabled={disabled || !game?.canRunTests} onClick={() => onScreenshot(cleanHud)}><IconCamera size="sm" />截取干净画面</button>
          <label className="check" style={{ margin: '0 0 0 6px' }}>
            <input type="checkbox" checked={cleanHud} onChange={(e) => setCleanHud(e.target.checked)} />
            <span>截图隐藏 Observer AI 横幅</span>
          </label>
        </div>
      </section>

      {/* Dynamic Filmstrip / Contact-Sheet Sequence Capture for Cinematic & Visual Mods */}
      <section className="studio-card">
        <div className="studio-card-head">
          <div>
            <h3><IconFilm size="sm" /> 动态帧序列 & 接触表录制（渲染 / 动画 / 运镜专用）</h3>
            <p className="muted">按时间轴连续抓取 2–24 帧纯净实机画面、统计真实 FPS 并自动拼出 4 列电影分镜接触表，同步归档到「报告」画廊。</p>
          </div>
          <div className="row wrap">
            <label className="inline-select"><span>帧数</span><input type="number" min={2} max={24} value={seqFrames} onChange={(e) => setSeqFrames(Number(e.target.value) || 8)} style={{ width: 64, margin: 0, padding: '5px 7px' }} /></label>
            <label className="inline-select"><span>间隔 ms</span><input type="number" min={150} max={3000} step={50} value={seqInterval} onChange={(e) => setSeqInterval(Number(e.target.value) || 500)} style={{ width: 78, margin: 0, padding: '5px 7px' }} /></label>
            <button type="button" className="primary" disabled={disabled || !game?.bridgeReady || seqBusy} onClick={() => void runSequenceCapture()}>
              <IconFilm size="sm" />{seqBusy ? '正在连续抓帧…' : '抓取动态帧序列'}
            </button>
          </div>
        </div>
        {seqResult && !seqResult.ok && <div className="callout bad"><IconAlert size="sm" /><span>{seqResult.error || '抓帧失败'}</span></div>}
        {seqResult?.ok && (
          <div className="studio-stack">
            <div className="row wrap">
              <span className="pill pill-ok">已抓取 {seqResult.frameCount} 帧 · {seqResult.durationMs}ms</span>
              {seqResult.fps && <span className="pill">FPS 均值 {seqResult.fps.avg}（{seqResult.fps.min}–{seqResult.fps.max}）</span>}
              {seqResult.cleanHud && <span className="pill pill-accent">纯净无 Observer HUD</span>}
            </div>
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

      {snapshot && (
        <section className="studio-card">
          <h3>最新 Observer V2 快照</h3>
          <div className="kpi-grid">
            <div className="kpi-tile"><span>世界</span><strong>{String(snapshot.data.worldName || '—')}</strong></div>
            <div className="kpi-tile"><span>玩家生命</span><strong>{String((snapshot.data.player as Record<string, unknown> | undefined)?.health ?? '—')}</strong></div>
            <div className="kpi-tile"><span>附近实体</span><strong>{Array.isArray(snapshot.data.entities) ? snapshot.data.entities.length : 0}</strong></div>
            <div className="kpi-tile"><span>状态</span><strong>{snapshot.ok ? '已采集' : '失败'}</strong></div>
          </div>
          <details style={{ marginTop: 8 }}>
            <summary>查看完整快照 JSON</summary>
            <pre className="live-log">{JSON.stringify(snapshot, null, 2)}</pre>
          </details>
        </section>
      )}
    </div>
  )
}
