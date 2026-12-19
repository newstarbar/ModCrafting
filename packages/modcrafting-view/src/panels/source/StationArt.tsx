import { useEffect, useRef, useState } from 'react'
import type { StationVisual } from '../../../../modcrafting-core/src/source/atlas.ts'

const VISUAL_LABELS: Record<StationVisual, string> = {
  loop: '游戏一圈一圈地醒来、推进并作画',
  tick: '世界每一小步检查时间、方块和生物',
  spark: '需要记事的方块在每一小步里更新自己',
  render: '客户端把已经算好的世界画成一张画面',
  hand: '客户端先接住右键操作，再向服务端请求',
  packet: '一条操作消息从客户端寄往服务端',
  judge: '服务端核对位置和条件后才处理请求',
  block: '被点中的方块决定怎样回应',
  name: '物品拥有一个带命名空间的名字',
  registry: '名字在游戏的总册里占一行',
  item: '物品属性决定它怎样堆叠、使用和显示',
  creative: '创造栏、模型与语言文件让物品被看见',
  hook: '模组可以把代码接到规则、交互或外观上'
}

function Cube({ x, y, size = 44, tone = 'grass', className = '' }: { x: number; y: number; size?: number; tone?: string; className?: string }) {
  const depth = Math.round(size * 0.34)
  return (
    <g transform={`translate(${x} ${y})`} className={`art-cube cube-${tone} ${className}`}>
      <rect x="0" y={depth} width={size} height={size} rx="3" className="cube-front" />
      <polygon points={`0,${depth} ${depth},0 ${size + depth},0 ${size},${depth}`} className="cube-top" />
      <polygon points={`${size},${depth} ${size + depth},0 ${size + depth},${size} ${size},${size + depth}`} className="cube-side" />
    </g>
  )
}

function LoopScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <circle cx="260" cy="120" r="72" className="art-track" />
      <circle cx="260" cy="120" r="52" className="art-track-inner" />
      <g className="src-orbit-dot"><circle cx="260" cy="48" r="8" className="art-sun" /></g>
      <g className="art-card"><rect x="190" y="17" width="140" height="34" rx="17" /><text x="260" y="39" textAnchor="middle" className="art-label-strong">世界醒来</text></g>
      <g className="art-card"><rect x="394" y="103" width="104" height="34" rx="17" /><text x="446" y="125" textAnchor="middle" className="art-label-strong">推进一点</text></g>
      <g className="art-card"><rect x="186" y="188" width="148" height="34" rx="17" /><text x="260" y="210" textAnchor="middle" className="art-label-strong">画一张新画面</text></g>
      <g className="art-card"><rect x="18" y="103" width="108" height="34" rx="17" /><text x="72" y="125" textAnchor="middle" className="art-label-strong">收下操作</text></g>
      <circle cx="260" cy="120" r="30" className="art-core" />
      <text x="260" y="116" textAnchor="middle" className="art-center-number">20</text>
      <text x="260" y="133" textAnchor="middle" className="art-center-sub">小步 / 秒</text>
    </svg>
  )
}

function TickScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <circle cx="124" cy="120" r="66" className="art-clock-face" />
      {Array.from({ length: 12 }).map((_, index) => {
        const angle = (index / 12) * Math.PI * 2
        return <line key={index} x1={124 + Math.cos(angle) * 53} y1={120 + Math.sin(angle) * 53} x2={124 + Math.cos(angle) * 59} y2={120 + Math.sin(angle) * 59} className="art-clock-tick" />
      })}
      <g className="src-clock-hand"><line x1="124" y1="120" x2="124" y2="78" className="art-hand" /></g>
      <line x1="124" y1="120" x2="154" y2="132" className="art-hand art-hand-short" />
      <circle cx="124" cy="120" r="5" className="art-sun" />
      <path d="M212 86 C244 86 222 154 252 154" className="art-flow-line" />
      {[
        { y: 44, label: '时间 · 天气' },
        { y: 102, label: '方块 · 熔炉' },
        { y: 160, label: '生物 · 掉落物' }
      ].map((row, index) => (
        <g key={row.label} className="art-step" style={{ animationDelay: `${index * 0.7}s` }}>
          <rect x="276" y={row.y} width="210" height="42" rx="12" className="art-step-bg" />
          <circle cx="302" cy={row.y + 21} r="9" className="art-check-dot" />
          <path d={`M${298} ${row.y + 21} l3 3 l5 -6`} className="art-check-line" />
          <text x="322" y={row.y + 27} className="art-label">{row.label}</text>
        </g>
      ))}
      <text x="260" y="224" textAnchor="middle" className="art-caption">世界每次醒来，只把该发生的推进一小步</text>
    </svg>
  )
}

function SparkScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <ellipse cx="260" cy="205" rx="180" ry="18" className="art-shadow" />
      <Cube x={88} y={120} size={48} tone="stone" />
      <Cube x={216} y={104} size={62} tone="chest" className="src-pulse" />
      <Cube x={366} y={126} size={44} tone="grass" />
      <g className="src-sparks">
        <path d="M248 62 l6 16 l16 6 l-16 6 l-6 16 l-6 -16 l-16 -6 l16 -6z" className="art-spark" />
        <path d="M304 76 l3 8 l8 3 l-8 3 l-3 8 l-3 -8 l-8 -3 l8 -3z" className="art-spark art-spark-small" />
      </g>
      <g className="art-bubble">
        <rect x="182" y="16" width="156" height="32" rx="16" />
        <text x="260" y="37" textAnchor="middle" className="art-label-strong">轮到我更新啦</text>
      </g>
      <text x="260" y="222" textAnchor="middle" className="art-caption">熔炉、箱子这类方块，会额外记住自己的事</text>
    </svg>
  )
}

function RenderScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <rect x="104" y="30" width="312" height="158" rx="16" className="art-screen-frame" />
      <rect x="116" y="42" width="288" height="134" rx="9" className="art-screen" />
      <circle cx="356" cy="78" r="17" className="art-sun" />
      <polygon points="116,176 188,88 250,176" className="art-hill-back" />
      <polygon points="216,176 302,102 390,176" className="art-hill-front" />
      <rect x="116" y="154" width="288" height="22" rx="5" className="art-ground" />
      <Cube x={168} y={136} size={28} tone="grass" />
      <Cube x={292} y={142} size={24} tone="stone" />
      <path d="M50 116 C74 116 82 98 104 98" className="art-flow-line" />
      <path d="M104 98 l-9 -5 l0 10z" className="art-arrow" />
      <text x="52" y="142" textAnchor="middle" className="art-label">已经算好</text>
      <rect x="204" y="198" width="112" height="16" rx="8" className="art-stand" />
      <text x="260" y="229" textAnchor="middle" className="art-caption">画面只负责让你看见，不负责决定世界</text>
    </svg>
  )
}

function HandScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <rect x="112" y="82" width="126" height="96" rx="18" className="art-device" />
      <text x="175" y="134" textAnchor="middle" className="art-label-strong art-light">客户端</text>
      <text x="175" y="153" textAnchor="middle" className="art-caption art-light-caption">先接住你的手</text>
      <Cube x={318} y={112} size={48} tone="grass" />
      <g className="src-click-group">
        <circle cx="350" cy="130" r="32" className="art-ripple" />
        <circle cx="350" cy="130" r="21" className="art-ripple art-ripple-late" />
        <path d="M344 116 l30 12 l-12 4 l7 15 l-6 3 l-7 -15 l-11 9z" className="art-pointer" />
      </g>
      <path d="M244 130 C270 130 286 130 310 130" className="art-flow-line" />
      <path d="M308 130 l-9 -5 l0 10z" className="art-arrow" />
      <text x="277" y="116" textAnchor="middle" className="art-caption">想用它</text>
      <text x="260" y="222" textAnchor="middle" className="art-caption">这只是请求；真正的改变还要等服务端点头</text>
    </svg>
  )
}

function PacketScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <g className="art-tower">
        <rect x="54" y="112" width="70" height="78" rx="10" className="art-device" />
        <rect x="68" y="84" width="42" height="34" rx="8" className="art-device-soft" />
        <circle cx="89" cy="58" r="7" className="art-sun" />
        <path d="M89 64 L89 84" className="art-line-strong" />
        <text x="89" y="211" textAnchor="middle" className="art-label">客户端</text>
      </g>
      <g className="art-tower">
        <rect x="396" y="96" width="70" height="94" rx="10" className="art-device" />
        <rect x="410" y="68" width="42" height="34" rx="8" className="art-device-soft" />
        <circle cx="431" cy="44" r="7" className="art-sun" />
        <path d="M431 50 L431 68" className="art-line-strong" />
        <text x="431" y="211" textAnchor="middle" className="art-label">服务端</text>
      </g>
      <path d="M132 148 C196 110 312 110 388 146" className="art-route" />
      <path d="M388 146 l-11 -3 l5 -8z" className="art-arrow" />
      <g className="src-packet-fly">
        <rect x="234" y="84" width="62" height="40" rx="7" className="art-envelope" />
        <path d="M236 89 L265 111 L294 89" className="art-envelope-fold" />
        <circle cx="265" cy="108" r="4" className="art-seal" />
      </g>
      <text x="265" y="43" textAnchor="middle" className="art-caption">哪只手 · 哪个方块 · 哪个位置</text>
      <text x="265" y="225" textAnchor="middle" className="art-caption">消息只是描述“想做什么”，不能直接改世界</text>
    </svg>
  )
}

function JudgeScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <g className="art-tower">
        <rect x="64" y="80" width="112" height="118" rx="16" className="art-device" />
        <text x="120" y="132" textAnchor="middle" className="art-label-strong art-light">服务端</text>
        <text x="120" y="151" textAnchor="middle" className="art-caption art-light-caption">先核对，再执行</text>
      </g>
      {[
        { y: 48, text: '离得够近吗？' },
        { y: 104, text: '方块还在吗？' },
        { y: 160, text: '现在能这样做吗？' }
      ].map((row, index) => (
        <g key={row.text} className="art-step" style={{ animationDelay: `${index * 0.65}s` }}>
          <rect x="238" y={row.y} width="226" height="42" rx="12" className="art-step-bg" />
          <circle cx="264" cy={row.y + 21} r="10" className="art-check-dot" />
          <path d={`M259 ${row.y + 21} l4 4 l6 -8`} className="art-check-line" />
          <text x="286" y={row.y + 27} className="art-label">{row.text}</text>
        </g>
      ))}
      <path d="M184 130 C208 130 220 84 238 70" className="art-flow-line" />
      <path d="M184 144 C210 144 220 156 238 170" className="art-flow-line" />
      <text x="260" y="224" textAnchor="middle" className="art-caption">别人发来的请求不能全信，核对通过才轮到方块</text>
    </svg>
  )
}

function BlockScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <ellipse cx="260" cy="209" rx="176" ry="15" className="art-shadow" />
      <Cube x={78} y={128} size={52} tone="grass" />
      <Cube x={214} y={106} size={68} tone="chest" className="src-pulse" />
      <Cube x={368} y={128} size={52} tone="stone" />
      <g className="art-bubble art-bubble-big">
        <rect x="164" y="22" width="196" height="42" rx="18" />
        <text x="262" y="49" textAnchor="middle" className="art-label-strong">“我来决定怎么回应”</text>
      </g>
      <path d="M262 64 L262 104" className="art-line-strong" />
      <text x="104" y="215" textAnchor="middle" className="art-caption">草方块</text>
      <text x="252" y="215" textAnchor="middle" className="art-caption">箱子 · 打开界面</text>
      <text x="398" y="215" textAnchor="middle" className="art-caption">按钮 · 按下去</text>
    </svg>
  )
}

function NameScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <g className="src-tag-float">
        <path d="M122 78 L332 78 L374 120 L332 162 L122 162 Z" className="art-tag" />
        <circle cx="346" cy="120" r="8" className="art-tag-hole" />
        <text x="228" y="112" textAnchor="middle" className="art-tag-ns">mymod</text>
        <text x="228" y="132" textAnchor="middle" className="art-colon">:</text>
        <text x="246" y="132" textAnchor="middle" className="art-tag-path">star_candy</text>
      </g>
      <path d="M374 120 C410 120 426 92 452 92" className="art-flow-line" />
      <circle cx="456" cy="92" r="9" className="art-sun" />
      <text x="102" y="52" className="art-caption">属于谁</text>
      <path d="M112 58 C140 65 170 83 190 80" className="art-flow-line" />
      <text x="300" y="52" className="art-caption">叫什么</text>
      <path d="M306 58 C310 70 314 80 304 86" className="art-flow-line" />
      <text x="260" y="211" textAnchor="middle" className="art-caption">冒号前后分工明确，所有模组内容都这样取名</text>
      <text x="260" y="228" textAnchor="middle" className="art-caption">ResourceLocation（Mojmap） / Identifier（Yarn）</text>
    </svg>
  )
}

function RegistryScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <rect x="80" y="42" width="360" height="164" rx="18" className="art-shelf" />
      {Array.from({ length: 3 }).map((_, row) => (
        <g key={row}>
          <line x1="102" y1={88 + row * 44} x2="418" y2={88 + row * 44} className="art-shelf-line" />
          {Array.from({ length: 4 }).map((_, col) => {
            const active = row === 1 && col === 2
            return (
              <rect key={col} x={106 + col * 76} y={50 + row * 44} width="62" height="31" rx="7" className={`art-book${active ? ' src-pulse' : ''}`} />
            )
          })}
        </g>
      ))}
      <g className="art-insert-tag">
        <rect x="306" y="22" width="116" height="28" rx="14" className="art-tag-soft" />
        <text x="364" y="41" textAnchor="middle" className="art-label-strong">mymod:star_candy</text>
      </g>
      <path d="M364 52 L364 92" className="art-flow-line art-flow-down" />
      <text x="260" y="228" textAnchor="middle" className="art-caption">总册：拿着名字，就能找到那一样东西</text>
    </svg>
  )
}

function ItemScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <rect x="56" y="48" width="128" height="128" rx="22" className="art-item-frame" />
      <polygon points="120,68 134,104 172,106 142,130 152,166 120,145 88,166 98,130 68,106 106,104" className="art-star" />
      <circle cx="108" cy="112" r="3.5" className="art-star-eye" />
      <circle cx="132" cy="112" r="3.5" className="art-star-eye" />
      <path d="M110 124 Q120 132 130 124" className="art-star-mouth" />
      {[
        { y: 48, text: '最多堆到 64 个' },
        { y: 102, text: '吃了会恢复饥饿值' },
        { y: 156, text: '稀有度：普通' }
      ].map((row) => (
        <g key={row.text}>
          <rect x="228" y={row.y} width="236" height="40" rx="14" className="art-step-bg" />
          <circle cx="252" cy={row.y + 20} r="5" className="art-sun" />
          <text x="270" y={row.y + 26} className="art-label">{row.text}</text>
        </g>
      ))}
      <text x="260" y="224" textAnchor="middle" className="art-caption">名字一样，脾气可以完全不同</text>
    </svg>
  )
}

function CreativeScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <rect x="54" y="40" width="290" height="142" rx="18" className="art-inventory" />
      {Array.from({ length: 10 }).map((_, index) => {
        const row = Math.floor(index / 5), col = index % 5
        const active = index === 7
        return (
          <g key={index}>
            <rect x={72 + col * 53} y={60 + row * 55} width="42" height="42" rx="8" className={`art-slot${active ? ' src-slot-glow' : ''}`} />
            {active && <polygon points={`93,70 97,81 109,82 100,89 103,101 93,94 83,101 86,89 77,82 89,81`} className="art-star-small" />}
            {!active && <circle cx={93 + col * 53} cy={81 + row * 55} r="4" className="art-slot-dot" />}
          </g>
        )
      })}
      <text x="200" y="211" textAnchor="middle" className="art-caption">创造栏的一页</text>
      <g className="art-float-card src-tag-float">
        <rect x="374" y="60" width="112" height="104" rx="16" className="art-float-bg" />
        <rect x="390" y="76" width="80" height="56" rx="10" className="art-slot" />
        <polygon points="430,84 436,100 453,102 440,113 444,130 430,121 416,130 420,113 407,102 424,100" className="art-star-small" />
        <text x="430" y="151" textAnchor="middle" className="art-label-strong">星星糖</text>
      </g>
      <text x="430" y="190" textAnchor="middle" className="art-caption">图案 + 名字</text>
    </svg>
  )
}

function HookScene() {
  return (
    <svg viewBox="0 0 520 240" className="station-svg" aria-hidden="true">
      <rect x="6" y="6" width="508" height="228" rx="22" className="art-bg" />
      <rect x="36" y="86" width="112" height="66" rx="18" className="art-mod-chip" />
      <text x="92" y="113" textAnchor="middle" className="art-label-strong art-light">你的模组</text>
      <text x="92" y="132" textAnchor="middle" className="art-caption art-light-caption">从这里接进去</text>
      <path d="M148 119 C214 119 220 56 306 56" className="art-route" />
      <path d="M148 119 C214 119 220 119 306 119" className="art-route" />
      <path d="M148 119 C214 119 220 184 306 184" className="art-route" />
      {[
        { y: 56, title: '规则 · 世界推进', example: 'tick / 方块更新' },
        { y: 119, title: '交互 · 右键使用', example: '方块回应 / 事件' },
        { y: 184, title: '外观 · 画面与资源', example: '渲染 / 模型贴图' }
      ].map((node, index) => (
        <g key={node.title} className="art-step" style={{ animationDelay: `${index * 0.5}s` }}>
          <circle cx="310" cy={node.y} r="9" className="art-node-dot" />
          <rect x="328" y={node.y - 25} width="168" height="50" rx="14" className="art-step-bg" />
          <text x="346" y={node.y - 3} className="art-label-strong">{node.title}</text>
          <text x="346" y={node.y + 15} className="art-caption">{node.example}</text>
        </g>
      ))}
    </svg>
  )
}

/** Original vector illustration for one curated station. */
export function StationArt({ visual, accent, compact = false }: { visual: StationVisual; accent?: 'sun' | 'ember' | 'leaf'; compact?: boolean }) {
  let scene
  switch (visual) {
    case 'loop': scene = <LoopScene />; break
    case 'tick': scene = <TickScene />; break
    case 'spark': scene = <SparkScene />; break
    case 'render': scene = <RenderScene />; break
    case 'hand': scene = <HandScene />; break
    case 'packet': scene = <PacketScene />; break
    case 'judge': scene = <JudgeScene />; break
    case 'block': scene = <BlockScene />; break
    case 'name': scene = <NameScene />; break
    case 'registry': scene = <RegistryScene />; break
    case 'item': scene = <ItemScene />; break
    case 'creative': scene = <CreativeScene />; break
    default: scene = <HookScene />
  }
  return (
    <div className={`station-art accent-${accent || 'sun'}${compact ? ' is-compact' : ''}`} role="img" aria-label={VISUAL_LABELS[visual]}>
      {scene}
    </div>
  )
}

const FRAME_STAGES = [
  { title: '收下操作', detail: '看看你按了什么' },
  { title: '推进时间', detail: '天气、作物、方块各走一步' },
  { title: '大家行动', detail: '轮到需要记事的方块和生物' },
  { title: '画下这一页', detail: '把算好的世界画到屏幕上' }
]

/** A tiny playable game-loop timeline; paused until the user chooses to play. */
export function FrameLab() {
  const [stage, setStage] = useState(0)
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => setStage((value) => (value + 1) % FRAME_STAGES.length), 1150)
    return () => window.clearInterval(timer)
  }, [playing])
  const current = FRAME_STAGES[stage]
  return (
    <div className="source-lab">
      <div className="source-lab-head">
        <span className="source-lab-kicker">动手小实验 · 翻一页游戏</span>
        <div className="source-lab-controls">
          <button type="button" onClick={() => setStage((value) => (value + FRAME_STAGES.length - 1) % FRAME_STAGES.length)} aria-label="上一小步">←</button>
          <button type="button" className="primary" aria-pressed={playing} onClick={() => setPlaying((value) => !value)}>{playing ? '暂停' : '播放'}</button>
          <button type="button" onClick={() => { setPlaying(false); setStage(0) }}>从头</button>
        </div>
      </div>
      <ol className="frame-lab-track" aria-label="一帧里的四件小事">
        {FRAME_STAGES.map((item, index) => (
          <li key={item.title}>
            <button type="button" className={index === stage ? 'active' : index < stage ? 'done' : ''} aria-current={index === stage ? 'step' : undefined} onClick={() => { setPlaying(false); setStage(index) }}>
              <span>{index + 1}</span>
              <strong>{item.title}</strong>
            </button>
          </li>
        ))}
      </ol>
      <p className="frame-lab-caption" aria-live="polite"><strong>{current.title}</strong>：{current.detail}。做完这一口，马上翻到下一页。</p>
    </div>
  )
}

const USE_STOPS = [
  { title: '按下右键', detail: '客户端先知道：玩家想用一下手里的东西。' },
  { title: '寄出请求', detail: '“哪只手、哪个方块、哪个位置”被打包送给服务端。' },
  { title: '服务端核对', detail: '够得着吗？方块还在吗？条件满足才继续。' },
  { title: '方块决定回应', detail: '轮到你点中的方块自己回答接下来发生什么。' }
]

/** Clickable relay showing that the clicked block, not the client, decides the response. */
export function UseBlockLab() {
  const [choice, setChoice] = useState<'chest' | 'grass'>('chest')
  const [stage, setStage] = useState(-1)
  const [running, setRunning] = useState(false)
  const timers = useRef<number[]>([])

  useEffect(() => () => { for (const timer of timers.current) window.clearTimeout(timer) }, [])

  function clearTimers() {
    for (const timer of timers.current) window.clearTimeout(timer)
    timers.current = []
  }

  function start() {
    clearTimers()
    setStage(-1)
    setRunning(true)
    USE_STOPS.forEach((_, index) => {
      timers.current.push(window.setTimeout(() => {
        setStage(index)
        if (index === USE_STOPS.length - 1) setRunning(false)
      }, 220 + index * 720))
    })
  }

  const answer = choice === 'chest' ? '箱子：我接受这次使用，打开界面。' : '草方块：我接受这次使用，变成耕地。'

  return (
    <div className="source-lab use-lab">
      <div className="source-lab-head">
        <span className="source-lab-kicker">动手小实验 · 走一次右键</span>
        <div className="use-lab-choices" role="group" aria-label="选择要点的方块">
          <button type="button" aria-pressed={choice === 'chest'} className={choice === 'chest' ? 'selected' : ''} onClick={() => { setChoice('chest'); setStage(-1); clearTimers(); setRunning(false) }}>右键箱子</button>
          <button type="button" aria-pressed={choice === 'grass'} className={choice === 'grass' ? 'selected' : ''} onClick={() => { setChoice('grass'); setStage(-1); clearTimers(); setRunning(false) }}>用锄头点草方块</button>
        </div>
        <button type="button" className="primary" disabled={running} onClick={start}>{running ? '信号在路上…' : stage === USE_STOPS.length - 1 ? '再走一次' : '发出这一次操作'}</button>
      </div>
      <ol className="use-lab-stops" aria-label="右键经过的四站">
        {USE_STOPS.map((item, index) => (
          <li key={item.title} className={index === stage ? 'active' : index < stage ? 'done' : ''} aria-current={index === stage ? 'step' : undefined}>
            <span className="use-lab-dot">{index + 1}</span>
            <div><strong>{item.title}</strong><small>{item.detail}</small></div>
          </li>
        ))}
      </ol>
      <p className={stage === USE_STOPS.length - 1 ? 'use-lab-answer ready' : 'use-lab-answer'} aria-live="polite">
        {stage === USE_STOPS.length - 1 ? answer : stage < 0 ? '选一个方块，然后发出操作。客户端只提出请求，最终由方块回应。' : '信号正在传递……看看最后是谁做决定。'}
      </p>
    </div>
  )
}

export function MiniLab({ kind }: { kind: 'frame' | 'use-block' }) {
  return kind === 'frame' ? <FrameLab /> : <UseBlockLab />
}
