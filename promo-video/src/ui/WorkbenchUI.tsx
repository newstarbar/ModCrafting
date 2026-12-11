import React from 'react';
import './workbench.css';

export type WorkbenchPanel =
  | 'overview'
  | 'content'
  | 'texture'
  | 'recipe'
  | 'gui'
  | 'model'
  | 'build'
  | 'replay'
  | 'game'
  | 'test'
  | 'report'
  | 'collab';

export type LogLine = {
  tag: string;
  text: string;
  tone?: 'mcp' | 'build' | 'test' | 'observer';
};

export type WorkbenchUIProps = {
  time: number;
  panel: WorkbenchPanel;
  stage?: React.ReactNode;
  caption?: string;
  captionOpacity?: number;
  logs?: LogLine[];
  buildProgress?: number;
  cursor?: { x: number; y: number; clickAge: number } | null;
  stretch?: number;
  title?: { text: string; sub: string; opacity: number } | null;
  flash?: number;
  agentText?: string;
  accentFlash?: number;
  tip?: {
    icon: string;
    name: string;
    type: string;
    stats: Array<[string, string]>;
  } | null;
};

const PANEL_META: Record<WorkbenchPanel, { glyph: string; label: string; hint: string }> = {
  overview: { glyph: '◈', label: '概览', hint: '从一句话，到可导入游戏的真实模组。' },
  content: { glyph: '▤', label: '内容', hint: '物品、食物、方块、实体、工具与盔甲。' },
  texture: { glyph: '▧', label: '贴图', hint: 'AI 贴图与像素画板，16 / 32 / 64 自由切换。' },
  recipe: { glyph: '▦', label: '配方', hint: '合成表、熔炉与工作站配方的可视化编辑。' },
  gui: { glyph: '▣', label: '界面', hint: '实时编辑游戏内 HUD 与容器界面。' },
  model: { glyph: '⬢', label: '模型', hint: '关节盒、纹理尺寸与 3D 体素预览。' },
  build: { glyph: '⚒', label: '构建', hint: '10 个里程碑，一键构建到三个加载器。' },
  replay: { glyph: '▶', label: '搭建回放', hint: '按真实操作顺序，回放整座建筑的搭建。' },
  game: { glyph: '◉', label: '游戏', hint: '连接本地游戏，改动即时可见。' },
  test: { glyph: '✓', label: '测试', hint: 'Observer 在真实客户端执行验证并生成报告。' },
  report: { glyph: '▷', label: '报告', hint: '按会话隔离的测试、审计与回滚记录。' },
  collab: { glyph: '⚇', label: '协作', hint: '多个 Agent 在同一工作区里并行创作。' },
};

const NAV_GROUPS: Array<{ label: string; items: Array<{ id: WorkbenchPanel; badge?: string }> }> = [
  {
    label: '创作',
    items: [
      { id: 'overview' },
      { id: 'content', badge: '12' },
      { id: 'texture', badge: '6' },
      { id: 'recipe', badge: '4' },
      { id: 'gui', badge: '2' },
      { id: 'model' },
    ],
  },
  {
    label: '验证',
    items: [{ id: 'build' }, { id: 'replay' }, { id: 'game' }, { id: 'test' }, { id: 'report' }],
  },
  {
    label: '协作',
    items: [{ id: 'collab' }],
  },
];

const TABS: WorkbenchPanel[] = ['overview', 'content', 'model', 'texture', 'recipe', 'gui', 'build', 'replay'];

const CURSOR_PATH = 'M2 1.5 L2 21.5 L7.4 16.6 L11.2 25.1 L15.4 23.3 L11.6 15.1 L18.8 15.1 Z';

const DEFAULT_TIPS: Record<WorkbenchPanel, WorkbenchUIProps['tip']> = {
  overview: {
    icon: '◈',
    name: '森林小屋',
    type: 'MOD · FABRIC 1.21.4',
    stats: [
      ['内容', '12'],
      ['里程碑', '10 / 10'],
    ],
  },
  content: {
    icon: '✦',
    name: '森林之心',
    type: '物品 · 史诗',
    stats: [
      ['攻击', '+7'],
      ['耐久', '∞'],
    ],
  },
  model: {
    icon: '⬢',
    name: '森林之心',
    type: '模型 · 32px',
    stats: [
      ['关节', '6'],
      ['面数', '144'],
    ],
  },
  texture: {
    icon: '▧',
    name: 'heart_crystal',
    type: '贴图 · 32 × 32',
    stats: [
      ['变体', '6'],
      ['状态', '已同步'],
    ],
  },
  recipe: {
    icon: '▦',
    name: '森林之心',
    type: '工作台配方',
    stats: [
      ['材料', '4'],
      ['产出', '1'],
    ],
  },
  gui: {
    icon: '▣',
    name: '旅行者背包',
    type: '界面 · 9 × 3',
    stats: [
      ['控件', '18'],
      ['绑定', '完成'],
    ],
  },
  build: {
    icon: '⚒',
    name: '森林小屋',
    type: '构建 · 3 加载器',
    stats: [
      ['里程碑', '10 / 10'],
      ['警告', '0'],
    ],
  },
  replay: {
    icon: '▶',
    name: '森林小屋',
    type: '搭建回放 · 38s',
    stats: [
      ['步骤', '6'],
      ['方块', '128'],
    ],
  },
  game: {
    icon: '◉',
    name: '本地客户端',
    type: 'FABRIC 1.21.4',
    stats: [
      ['延迟', '3ms'],
      ['控制', 'AI'],
    ],
  },
  test: {
    icon: '✓',
    name: 'Observer 报告',
    type: '实机验证',
    stats: [
      ['通过', '12'],
      ['失败', '0'],
    ],
  },
  report: {
    icon: '▷',
    name: '会话报告',
    type: 'modcrafting · #f3a9',
    stats: [
      ['通过', '12'],
      ['回滚', '0'],
    ],
  },
  collab: {
    icon: '⚇',
    name: '协作房间',
    type: '3 个 Agent',
    stats: [
      ['同步', '实时'],
      ['冲突', '0'],
    ],
  },
};

const MiniWorld: React.FC = () => (
  <div className="wb-mini-world">
    <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden>
      <defs>
        <linearGradient id="wb-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d3a50" />
          <stop offset="1" stopColor="#0d1820" />
        </linearGradient>
      </defs>
      <rect width="46" height="46" fill="url(#wb-sky)" />
      <rect y="31" width="46" height="15" fill="#1c2a1f" />
      <rect y="31" width="46" height="2" fill="#2e4a30" />
      <path d="M9 31 L14 17 L19 31 Z" fill="#2f6b3a" />
      <path d="M6 31 L14 12 L22 31 Z" fill="#3b8347" opacity="0.75" />
      <rect x="13" y="30" width="2" height="6" fill="#5b4027" />
      <path d="M29 31 L35 21 L41 31 Z" fill="#345f78" />
      <rect x="28" y="29" width="14" height="9" fill="#3b4e5c" />
      <rect x="31" y="32" width="4" height="4" fill="#7fe6ff" opacity="0.8" />
      <rect x="37" y="32" width="3" height="3" fill="#ffcf5c" opacity="0.65" />
    </svg>
  </div>
);

const CheckIcon: React.FC = () => (
  <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden>
    <path d="M2 6.4 L4.7 9 L10 3.4" fill="none" stroke="#6ee06e" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const SparkIcon: React.FC = () => (
  <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden>
    <path d="M6 0 L7.4 4.6 L12 6 L7.4 7.4 L6 12 L4.6 7.4 L0 6 L4.6 4.6 Z" fill="#7fe6ff" />
  </svg>
);

const Cursor: React.FC<{ x: number; y: number; clickAge: number }> = ({ x, y, clickAge }) => (
  <div className="wb-cursor" style={{ transform: `translate(${x}px, ${y}px)` }}>
    {clickAge > 0 && clickAge < 1 ? (
      <span
        className="wb-cursor-ring"
        style={{ transform: `scale(${0.45 + clickAge * 1.5})`, opacity: (1 - clickAge) * 0.8 }}
      />
    ) : null}
    <svg width="22" height="27" viewBox="0 0 22 27" aria-hidden>
      <path d={CURSOR_PATH} fill="#f4fbff" stroke="#071018" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M4 4 L4 18 L8.3 14.3 L11.6 21.2 L13.9 20.2 L10.6 13.4 L16.2 13.4 Z" fill="#d9f2ff" opacity="0.28" />
    </svg>
  </div>
);

const InspectorBody: React.FC<{ panel: WorkbenchPanel; stretch: number; buildProgress: number; time: number }> = ({
  panel,
  stretch,
  buildProgress,
  time,
}) => {
  switch (panel) {
    case 'model':
      return (
        <>
          <div className="wb-field">
            <span className="wb-field-label">纹理尺寸</span>
            <span className="wb-field-value wb-value-cyan">32 × 32</span>
          </div>
          <div className="wb-seg">
            <span>16</span>
            <span className="wb-seg-on">32</span>
            <span>64</span>
          </div>
          <div className="wb-slider-label">
            <span>右臂拉伸</span>
            <b>×{stretch.toFixed(2)}</b>
          </div>
          <div className="wb-slider">
            <span style={{ width: `${Math.min(100, (stretch / 2.4) * 100)}%` }} />
          </div>
          <div style={{ marginTop: 9 }}>
            {[
              ['head', '头部', '32×32'],
              ['body', '身体', '24×32'],
              ['arm_r', '右臂', `${(32 * stretch).toFixed(0)}×32`],
              ['arm_l', '左臂', '24×32'],
              ['leg_r', '右腿', '16×32'],
              ['leg_l', '左腿', '16×32'],
            ].map(([id, label, size]) => (
              <div className="wb-joint" key={id}>
                <i />
                <span>{label}</span>
                <b>{size}</b>
              </div>
            ))}
          </div>
          <div className="wb-checks">
            <div className="wb-check-row">
              <CheckIcon />
              <span>关节盒已闭合</span>
              <b>PASS</b>
            </div>
            <div className="wb-check-row">
              <CheckIcon />
              <span>预览与游戏一致</span>
              <b>SYNC</b>
            </div>
          </div>
        </>
      );
    case 'build':
    case 'replay': {
      const steps = ['台基', '墙体', '屋顶', '门窗', '装饰', '验证'];
      const thresholds = [0.12, 0.32, 0.52, 0.7, 0.86, 0.97];
      return (
        <>
          <div className="wb-field">
            <span className="wb-field-label">目标</span>
            <span className="wb-field-value">fabric · 1.21.4</span>
          </div>
          <div className="wb-field">
            <span className="wb-field-label">里程碑</span>
            <span className="wb-field-value wb-value-cyan">{Math.max(0, Math.round(buildProgress * 10))} / 10</span>
          </div>
          <div className="wb-slider">
            <span style={{ width: `${buildProgress * 100}%` }} />
          </div>
          {steps.map((step, index) => {
            const done = buildProgress >= thresholds[index];
            const current = !done && buildProgress > (thresholds[index - 1] ?? 0);
            return (
              <div className="wb-field" key={step}>
                <span className="wb-field-label">{step}</span>
                <span className={`wb-badge ${current ? 'wb-badge-blue' : done ? '' : 'wb-badge-warn'}`}>
                  {done ? '完成' : current ? '进行中' : '等待'}
                </span>
              </div>
            );
          })}
          <div className="wb-checks">
            <div className="wb-check-row">
              <CheckIcon />
              <span>结构完整性</span>
              <b>PASS</b>
            </div>
            <div className="wb-check-row">
              <CheckIcon />
              <span>光源与门朝向</span>
              <b>PASS</b>
            </div>
          </div>
        </>
      );
    }
    case 'texture':
      return (
        <>
          <div className="wb-field">
            <span className="wb-field-label">资源 ID</span>
            <span className="wb-field-value">heart_crystal</span>
          </div>
          <div className="wb-field">
            <span className="wb-field-label">尺寸</span>
            <span className="wb-field-value wb-value-cyan">32 × 32</span>
          </div>
          <div className="wb-texture-preview">PIXEL ART · 32 × 32</div>
          <div className="wb-palette">
            {['#7fe6ff', '#4d9fff', '#55ff55', '#f2d45c', '#f27a7a', '#c18df2', '#f2f2f2', '#2b2b38'].map((color) => (
              <span className="wb-swatch" key={color} style={{ background: color }} />
            ))}
          </div>
          <div className="wb-checks">
            <div className="wb-check-row">
              <CheckIcon />
              <span>无透明边缘</span>
              <b>PASS</b>
            </div>
            <div className="wb-check-row">
              <CheckIcon />
              <span>命名空间有效</span>
              <b>PASS</b>
            </div>
          </div>
        </>
      );
    case 'recipe':
      return (
        <>
          <div className="wb-field">
            <span className="wb-field-label">类型</span>
            <span className="wb-field-value">工作台 · 有序</span>
          </div>
          <div className="wb-craft">
            <div className="wb-craft-grid">
              {['✦', '', '✦', '', '◆', '', '✦', '', '✦'].map((glyph, index) => (
                <span className={`wb-slot ${glyph ? 'wb-slot-filled' : ''}`} key={index}>
                  {glyph}
                </span>
              ))}
            </div>
            <span className="wb-craft-arrow">→</span>
            <div className="wb-craft-out">✦</div>
          </div>
          <div className="wb-field" style={{ marginTop: 10 }}>
            <span className="wb-field-label">产出</span>
            <span className="wb-field-value wb-value-cyan">森林之心 ×1</span>
          </div>
          <div className="wb-checks">
            <div className="wb-check-row">
              <CheckIcon />
              <span>材料可获得</span>
              <b>PASS</b>
            </div>
            <div className="wb-check-row">
              <CheckIcon />
              <span>配方无冲突</span>
              <b>PASS</b>
            </div>
          </div>
        </>
      );
    case 'test':
    case 'report':
      return (
        <>
          <div className="wb-field">
            <span className="wb-field-label">会话</span>
            <span className="wb-field-value">#f3a9 · fabric</span>
          </div>
          <div className="wb-field">
            <span className="wb-field-label">通过的检查</span>
            <span className="wb-field-value wb-value-good">12 / 12</span>
          </div>
          {[
            ['资源加载', '120ms'],
            ['物品注册', '96ms'],
            ['合成配方', '88ms'],
            ['方块放置', '142ms'],
            ['实体纹理', '74ms'],
            ['日志无异常', '60ms'],
          ].map(([label, ms]) => (
            <div className="wb-pass" key={label}>
              <SparkIcon />
              <span>{label}</span>
              <b>PASS · {ms}</b>
            </div>
          ))}
          <div className="wb-checks">
            <div className="wb-check-row">
              <CheckIcon />
              <span>Observer 已签名</span>
              <b>OK</b>
            </div>
          </div>
        </>
      );
    case 'game':
      return (
        <>
          <div className="wb-field">
            <span className="wb-field-label">客户端</span>
            <span className="wb-field-value wb-value-good">已连接</span>
          </div>
          <div className="wb-field">
            <span className="wb-field-label">版本</span>
            <span className="wb-field-value">1.21.4 · Fabric</span>
          </div>
          <div className="wb-field">
            <span className="wb-field-label">AI 控制</span>
            <span className="wb-badge">已启用</span>
          </div>
          <div className="wb-field">
            <span className="wb-field-label">观察者</span>
            <span className="wb-field-value">运行中</span>
          </div>
          <div className="wb-checks">
            <div className="wb-check-row">
              <CheckIcon />
              <span>输入延迟</span>
              <b>3ms</b>
            </div>
            <div className="wb-check-row">
              <CheckIcon />
              <span>世界同步</span>
              <b>60 FPS</b>
            </div>
          </div>
        </>
      );
    case 'collab':
      return (
        <>
          <div className="wb-field">
            <span className="wb-field-label">房间</span>
            <span className="wb-field-value">forest_cabin</span>
          </div>
          {[
            ['悦灵', '内容与模型', '在线'],
            ['史蒂夫', '建造与测试', '在线'],
            ['构建器', '里程碑', '待命'],
          ].map(([name, role, state]) => (
            <div className="wb-field" key={name}>
              <span className="wb-field-label">
                {name} · {role}
              </span>
              <span className="wb-field-value wb-value-good">{state}</span>
            </div>
          ))}
          <div className="wb-checks">
            <div className="wb-check-row">
              <CheckIcon />
              <span>会话锁</span>
              <b>安全</b>
            </div>
          </div>
        </>
      );
    case 'gui':
      return (
        <>
          <div className="wb-field">
            <span className="wb-field-label">界面</span>
            <span className="wb-field-value">旅行者背包</span>
          </div>
          <div className="wb-field">
            <span className="wb-field-label">网格</span>
            <span className="wb-field-value">9 × 3</span>
          </div>
          <div className="wb-texture-preview" style={{ color: '#9fb6cc' }}>
            GUI · 9 × 3
          </div>
          <div className="wb-field">
            <span className="wb-field-label">绑定</span>
            <span className="wb-field-value wb-value-good">已完成</span>
          </div>
        </>
      );
    case 'content':
    case 'overview':
    default:
      return (
        <>
          <div className="wb-field">
            <span className="wb-field-label">物品 ID</span>
            <span className="wb-field-value">forest_heart</span>
          </div>
          <div className="wb-field">
            <span className="wb-field-label">类型</span>
            <span className="wb-field-value">item</span>
          </div>
          <div className="wb-field">
            <span className="wb-field-label">稀有度</span>
            <span className="wb-field-value wb-value-cyan">史诗</span>
          </div>
          <div className="wb-field">
            <span className="wb-field-label">堆叠</span>
            <span className="wb-field-value">1</span>
          </div>
          <div className="wb-slider-label">
            <span>攻击力</span>
            <b>+7</b>
          </div>
          <div className="wb-slider">
            <span style={{ width: '58%' }} />
          </div>
          <div className="wb-slider-label">
            <span>耐久</span>
            <b>{panel === 'overview' ? '∞' : '2048'}</b>
          </div>
          <div className="wb-slider">
            <span style={{ width: '82%' }} />
          </div>
          <div className="wb-checks">
            <div className="wb-check-row">
              <CheckIcon />
              <span>纹理 32×32</span>
              <b>PASS</b>
            </div>
            <div className="wb-check-row">
              <CheckIcon />
              <span>模型 6 关节</span>
              <b>PASS</b>
            </div>
            <div className="wb-check-row">
              <CheckIcon />
              <span>配方可合成</span>
              <b>PASS</b>
            </div>
          </div>
        </>
      );
  }
};

export const WorkbenchUI: React.FC<WorkbenchUIProps> = ({
  time,
  panel,
  stage,
  caption,
  captionOpacity = 0,
  logs = [],
  buildProgress = 0,
  cursor = null,
  stretch = 1,
  title = null,
  flash = 0,
  agentText = '悦灵正在观察',
  accentFlash = 0,
  tip,
}) => {
  const meta = PANEL_META[panel];
  const intro = Math.min(1, Math.max(0, time / 0.55));
  const scanOpacity = Math.max(0, 1 - time / 1.25);
  const activeTip = tip ?? DEFAULT_TIPS[panel];
  const visibleLogs = logs.slice(-4);
  const currentStepIndex = Math.min(5, Math.max(0, Math.floor(buildProgress * 6)));
  const steps = ['台基', '墙体', '屋顶', '门窗', '装饰', '验证'];

  return (
    <div className="wb-root">
      <div
        className="wb-ui"
        style={{
          opacity: intro,
          transform: `scale(${1.035 - intro * 0.035})`,
        }}
      >
        <header className="wb-topbar">
          <div className="wb-brand">
            <div className="wb-logo">M</div>
            <div>
              <span className="wb-brand-name">ModCrafting</span>
              <span className="wb-brand-sub">Fabric 创作工作台</span>
            </div>
          </div>
          <div className="wb-divider" />
          <div className="wb-project">
            <strong>森林小屋</strong>
            <span>workspace / forest_cabin</span>
          </div>
          <div className="wb-top-spacer" />
          <div className="wb-status">
            <i className="wb-dot" />
            已连接
          </div>
          <span className="wb-chip">1.21.4 · FABRIC</span>
          <span className="wb-chip wb-chip-cyan">46 TOOLS</span>
          <div className="wb-top-actions">
            <button className="wb-btn wb-btn-primary" type="button">
              ⚒ 构建
            </button>
            <button className="wb-btn" type="button">
              ✓ 测试
            </button>
            <span className="wb-ai-pill">
              <i />
              AI 控制
            </span>
            <span className="wb-avatar">MC</span>
          </div>
        </header>

        <div className="wb-shell">
          <aside className="wb-nav">
            <div className="wb-project-card">
              <MiniWorld />
              <div>
                <strong>森林小屋</strong>
                <span>10 个里程碑 · 128 方块</span>
                <span>46 个 MCP 工具</span>
              </div>
            </div>

            <div className="wb-nav-groups">
              {NAV_GROUPS.map((group) => (
                <div className="wb-nav-group" key={group.label}>
                  <div className="wb-nav-label">{group.label}</div>
                  {group.items.map((item) => {
                    const itemMeta = PANEL_META[item.id];
                    const active = panel === item.id;
                    return (
                      <div className={`wb-nav-row ${active ? 'wb-nav-active' : ''}`} key={item.id}>
                        <span className="wb-nav-icon">{itemMeta.glyph}</span>
                        {itemMeta.label}
                        {item.badge ? <span className="wb-nav-badge">{item.badge}</span> : null}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="wb-agent-card">
              <div className="wb-agent-head">
                <i />
                悦灵 Agent 在线
              </div>
              <p>{agentText}</p>
              <div className="wb-agent-bar">
                <span style={{ width: `${Math.min(100, 42 + buildProgress * 58)}%` }} />
              </div>
            </div>
          </aside>

          <main className="wb-main">
            <div className="wb-stage-head">
              <div className="wb-tabs">
                {TABS.map((tab) => (
                  <div className={`wb-tab ${panel === tab ? 'wb-tab-active' : ''}`} key={tab}>
                    {PANEL_META[tab].label}
                  </div>
                ))}
              </div>
              <div className="wb-view-tools">
                <span className="wb-tool">
                  <span className="wb-toggle wb-toggle-on" />
                  网格
                </span>
                <span className="wb-tool">
                  <span className="wb-toggle wb-toggle-on" />
                  光照
                </span>
                <span>100%</span>
                <span>⛶</span>
              </div>
            </div>

            <div className="wb-stage">
              <div className="wb-stage-canvas">{stage}</div>
              <div className="wb-hud">
                <div className="wb-hud-top">
                  <div style={{ display: 'flex', gap: 8 }}>
                    <span className="wb-hud-chip wb-hud-chip-accent">
                      <i className="wb-dot" />
                      实时预览
                    </span>
                    <span className="wb-hud-chip">
                      <b>主世界</b> · 平原
                    </span>
                  </div>
                  <div className="wb-hud-right">
                    <span className="wb-coords">X 128 · Y 64 · Z -312</span>
                    <span className="wb-hud-chip">{meta.glyph} {meta.label}</span>
                  </div>
                </div>

                <div className="wb-hud-bottom">
                  {activeTip ? (
                    <div className="wb-tooltip">
                      <div className="wb-tip-head">
                        <span className="wb-tip-icon">{activeTip.icon}</span>
                        <div>
                          <span className="wb-tip-name">{activeTip.name}</span>
                          <span className="wb-tip-type">{activeTip.type}</span>
                        </div>
                      </div>
                      <div className="wb-tip-stats">
                        {activeTip.stats.map(([label, value]) => (
                          <span className="wb-tip-stat" key={label}>
                            {label} <b>{value}</b>
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <span />
                  )}

                  {caption ? (
                    <div className="wb-caption" style={{ opacity: captionOpacity }}>
                      <span className="wb-caption-line" />
                      <span>{caption}</span>
                    </div>
                  ) : (
                    <span />
                  )}

                  <span className="wb-stage-agent">
                    <i />
                    {agentText}
                  </span>
                </div>
              </div>

              {title && title.opacity > 0.01 ? (
                <div className="wb-title" style={{ opacity: title.opacity }}>
                  <strong>{title.text}</strong>
                  <span>{title.sub}</span>
                </div>
              ) : null}
            </div>

            <div className="wb-console">
              <div className="wb-log">
                <div className="wb-panel-head">
                  <i className="wb-dot" />
                  <strong>实时日志</strong>
                  <small>MCP · 46</small>
                </div>
                <div className="wb-log-lines">
                  {visibleLogs.map((line, index) => {
                    const tone =
                      line.tone === 'build'
                        ? 'wb-log-tag-build'
                        : line.tone === 'test'
                          ? 'wb-log-tag-test'
                          : line.tone === 'observer'
                            ? 'wb-log-tag-observer'
                            : '';
                    return (
                      <div className="wb-log-line" key={`${line.text}-${index}`}>
                        <span className="wb-log-time">00:{String(12 + index).padStart(2, '0')}</span>
                        <span className={`wb-log-tag ${tone}`}>{line.tag}</span>
                        <span className="wb-log-text">{line.text}</span>
                      </div>
                    );
                  })}
                  <div className="wb-log-line">
                    <span className="wb-log-time">00:{String(12 + visibleLogs.length).padStart(2, '0')}</span>
                    <span className="wb-log-caret" />
                  </div>
                </div>
              </div>

              <div className="wb-replay">
                <div className="wb-panel-head">
                  <strong>搭建回放</strong>
                  <small>AUTO · 38s</small>
                </div>
                <div className="wb-replay-meta">
                  <b>森林小屋</b>
                  <span className="wb-spacer" />
                  <span>{currentStepIndex + 1} / 6</span>
                  <span>1.0×</span>
                </div>
                <div className="wb-progress">
                  <span style={{ width: `${Math.min(100, buildProgress * 100)}%` }} />
                </div>
                <div className="wb-steps">
                  {steps.map((step, index) => {
                    const done = index < currentStepIndex;
                    const current = index === currentStepIndex && buildProgress > 0.01;
                    return (
                      <span className={`wb-step ${done ? 'wb-step-done' : current ? 'wb-step-current' : ''}`} key={step}>
                        {step}
                      </span>
                    );
                  })}
                </div>
                <div className="wb-replay-meta" style={{ marginTop: 'auto' }}>
                  <span className="wb-badge wb-badge-blue">
                    <SparkIcon />
                    {buildProgress > 0.97 ? '回放完成' : '按真实顺序记录'}
                  </span>
                  <span className="wb-spacer" />
                  <span>{String(Math.round(buildProgress * 128)).padStart(3, '0')} / 128 方块</span>
                </div>
              </div>
            </div>
          </main>

          <aside className="wb-inspector">
            <div className="wb-inspector-title">
              <span>检查器</span>
              <span>⌘K</span>
            </div>

            <div className="wb-card">
              <div className="wb-card-title">
                <span className="wb-glyph">{meta.glyph}</span>
                当前面板
              </div>
              <div style={{ marginTop: 6, fontSize: 13, fontWeight: 700 }}>{meta.label}</div>
              <p className="wb-card-hint">{meta.hint}</p>
            </div>

            <div className="wb-card" style={{ borderColor: accentFlash > 0.01 ? '#4d9fff' : undefined }}>
              <div className="wb-card-title">
                <span className="wb-glyph">✦</span>
                {panel === 'model'
                  ? '模型属性'
                  : panel === 'build' || panel === 'replay'
                    ? '构建状态'
                    : panel === 'test' || panel === 'report'
                      ? '验证结果'
                      : '内容属性'}
              </div>
              <InspectorBody panel={panel} stretch={stretch} buildProgress={buildProgress} time={time} />
            </div>

            <div className="wb-card">
              <div className="wb-card-title">
                <span className="wb-glyph">⚇</span>
                Agent 推荐
              </div>
              <div className="wb-joint">
                <i />
                <span>为小屋增加暖色光源</span>
                <b>↗</b>
              </div>
              <div className="wb-joint">
                <i />
                <span>生成 3 张贴图变体</span>
                <b>↗</b>
              </div>
              <div className="wb-joint">
                <i />
                <span>在真实客户端验证</span>
                <b>↗</b>
              </div>
            </div>

            <div className="wb-card">
              <div className="wb-card-title">
                <span className="wb-glyph">◷</span>
                任务状态
              </div>
              <div className="wb-task-grid">
                <div className="wb-task-cell">
                  <span>阶段</span>
                  <b>{meta.label}</b>
                </div>
                <div className="wb-task-cell">
                  <span>任务</span>
                  <b>12</b>
                </div>
                <div className="wb-task-cell">
                  <span>运行中</span>
                  <b>1</b>
                </div>
                <div className="wb-task-cell">
                  <span>失败</span>
                  <b style={{ color: '#9fe0a0' }}>0</b>
                </div>
              </div>
            </div>

            <div className="wb-footer-note">ModCrafting Core · 会话隔离 · 46 MCP TOOLS</div>
          </aside>
        </div>
      </div>

      {scanOpacity > 0.01 ? (
        <div
          className="wb-scan"
          style={{
            top: `${-120 + Math.min(1, time / 1.25) * 1240}px`,
            opacity: scanOpacity * 0.9,
          }}
        />
      ) : null}

      {cursor ? <Cursor x={cursor.x} y={cursor.y} clickAge={cursor.clickAge} /> : null}

      {flash > 0.001 ? <div className="wb-flash" style={{ opacity: flash }} /> : null}
    </div>
  );
};
