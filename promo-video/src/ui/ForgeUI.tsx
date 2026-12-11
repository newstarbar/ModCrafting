import React from 'react';
import './forge.css';

export type ForgeUIProps = {
  time: number;
  amounts: number[];
  defense: number;
  progress: number;
  caption: string;
  captionOpacity: number;
  flash: number;
  exit: number;
};

type IconKind = 'helmet' | 'chest' | 'legs' | 'boots' | 'sword';

const ICONS: Record<IconKind, string[]> = {
  helmet: [
    '...xxxxxx...',
    '..xxxxxxxx..',
    '.xxxxxxxxxx.',
    '.x.xxxxxx.x.',
    '.x.x....x.x.',
    '.x.x....x.x.',
    '.xxx....xxx.',
    '..xx....xx..',
  ],
  chest: [
    '.xx......xx.',
    'xxxx....xxxx',
    'xxxxxxxxxxxx',
    'xxx.xxxx.xxx',
    '.x..xxxx..x.',
    '....xxxx....',
    '...xx..xx...',
  ],
  legs: [
    '.xxx....xxx.',
    '.xxx....xxx.',
    '.xxx....xxx.',
    '.xxx....xxx.',
    '.xxx....xxx.',
    '.xx......xx.',
  ],
  boots: [
    '.xxx....xxx.',
    '.xxx....xxx.',
    '.xxx....xxx.',
    '.xxxx..xxxx.',
    '.xxxx..xxxx.',
    'xxxxx..xxxxx',
  ],
  sword: [
    '..........xx',
    '.........xxx',
    '........xxx.',
    '.......xxx..',
    '......xxx...',
    '.....xxx....',
    '.x..xxx.....',
    'xx.xxx......',
    'xxxxx.......',
    '.xxx........',
    '..x.........',
  ],
};

const PixelIcon: React.FC<{ kind: IconKind; size?: number }> = ({ kind, size = 20 }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" shapeRendering="crispEdges" aria-hidden>
    {ICONS[kind].flatMap((row, y) =>
      row.split('').map((cell, x) =>
        cell === 'x' ? (
          <rect key={`${x}-${y}`} x={x + 0.08} y={y + 0.08} width={0.84} height={0.84} fill="currentColor" />
        ) : null
      )
    )}
  </svg>
);

const ITEMS: Array<{ kind: IconKind; name: string; sub: string }> = [
  { kind: 'helmet', name: '下界合金头盔', sub: '保护 IV · 耐久 481' },
  { kind: 'chest', name: '下界合金胸甲', sub: '保护 IV · 耐久 592' },
  { kind: 'legs', name: '下界合金护腿', sub: '保护 IV · 耐久 555' },
  { kind: 'boots', name: '下界合金靴子', sub: '保护 IV · 耐久 481' },
  { kind: 'sword', name: '铸造长剑 · 龙裔', sub: '锋利 V · 耐久 4082' },
];

const MATERIALS: Array<[string, string, string]> = [
  ['下界合金锭', '24', '#ffcf5c'],
  ['钻石', '16', '#7fe6ff'],
  ['紫水晶碎片', '8', '#c18df2'],
];

export const ForgeUI: React.FC<ForgeUIProps> = ({
  time,
  amounts,
  defense,
  progress,
  caption,
  captionOpacity,
  flash,
  exit,
}) => {
  const clamped = amounts.map((value) => Math.min(1, Math.max(0, value)));
  const doneCount = clamped.filter((value) => value > 0.97).length;
  const complete = doneCount >= ITEMS.length;

  return (
    <div className="fg-root">
      <header className="fg-top">
        <div className="fg-logo">M</div>
        <div className="fg-brand">
          <b>ModCrafting</b>
          <span>FORGE WORKBENCH</span>
        </div>
        <div className="fg-crumbs">
          <span>工作台</span>
          <i>/</i>
          <span>角色装备</span>
          <i>/</i>
          <span className="hot">锻造</span>
        </div>
        <div className="fg-top-right">
          <span className="fg-live">
            <i />
            实时预览
          </span>
          <span className="fg-chip hot">DETAIL 64</span>
          <span className="fg-chip">NETHERITE+</span>
          <span className="fg-chip gold">AI 控制</span>
        </div>
      </header>

      <aside className="fg-recipe">
        <div className="fg-card-head">
          <b>配方 · 龙裔套装</b>
          <span>RECIPE · ARMOR_SET_PLUS</span>
        </div>
        <div className="fg-recipe-progress">
          <span style={{ width: `${Math.min(100, progress * 100)}%` }} />
        </div>
        <div className="fg-recipe-meta">
          <span>已锻造 {doneCount} / {ITEMS.length}</span>
          <b>{complete ? '可生成' : '锻造中…'}</b>
        </div>

        <div className="fg-items">
          {ITEMS.map((item, index) => {
            const amount = clamped[index];
            const active = amount > 0.02 && amount < 0.97;
            const done = amount >= 0.97;
            return (
              <div className={`fg-item ${done ? 'done' : active ? 'active' : ''}`} key={item.kind}>
                <span className="fg-item-icon">
                  <PixelIcon kind={item.kind} />
                </span>
                <div className="fg-item-text">
                  <b>{item.name}</b>
                  <span>{item.sub}</span>
                </div>
                <span className="fg-item-state">{done ? '完成' : active ? '锻造中' : '待生成'}</span>
                <div className="fg-item-bar">
                  <span style={{ width: `${Math.min(100, amount * 100)}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        <div className="fg-materials">
          <div className="fg-materials-head">
            <span>材料</span>
            <small>CONSUMED</small>
          </div>
          {MATERIALS.map(([name, value, color]) => (
            <div className="fg-material" key={name}>
              <i style={{ background: color, boxShadow: `0 0 10px ${color}` }} />
              <span>{name}</span>
              <b>{value} / {value}</b>
            </div>
          ))}
        </div>
      </aside>

      <aside className="fg-stats">
        <div className="fg-card-head">
          <b>输出 · 角色属性</b>
          <span>OUTPUT · ENTITY</span>
        </div>
        <div className="fg-defense">
          <div>
            <span className="fg-defense-num">{String(defense).padStart(2, '0')}</span>
            <span className="fg-defense-label">护甲值 · ARMOR</span>
          </div>
          <div className="fg-defense-bars">
            {Array.from({ length: 10 }).map((_, index) => (
              <i key={index} className={index < Math.round((defense / 24) * 10) ? 'on' : ''} />
            ))}
          </div>
        </div>

        <div className="fg-stat-grid">
          <div>
            <span>韧性</span>
            <b>12</b>
          </div>
          <div>
            <span>击退抗性</span>
            <b>0.4</b>
          </div>
          <div>
            <span>套装</span>
            <b className={complete ? 'good' : ''}>{complete ? '龙裔' : '—'}</b>
          </div>
        </div>

        <div className="fg-enchants">
          <div className="fg-enchant">
            <i />
            <span>保护 IV</span>
            <b>+4</b>
          </div>
          <div className="fg-enchant">
            <i />
            <span>锋利 V</span>
            <b>+5</b>
          </div>
          <div className="fg-enchant">
            <i />
            <span>耐久 III</span>
            <b>+3</b>
          </div>
        </div>

        <div className="fg-slots">
          {ITEMS.map((item, index) => (
            <span className={`fg-slot ${clamped[index] >= 0.97 ? 'filled' : ''}`} key={item.kind}>
              <PixelIcon kind={item.kind} size={18} />
            </span>
          ))}
        </div>

        <div className={`fg-apply ${complete ? 'ready' : ''}`}>
          {complete ? '✓ 已生成到角色' : '正在生成…'}
          <span>{complete ? 'READY' : `${Math.round(progress * 100)}%`}</span>
        </div>
        <div className="fg-apply-meta">
          <span>细节 64 px · 无拉伸</span>
          <span>会话 #f3a9</span>
        </div>
      </aside>

      <div className="fg-exit" style={{ opacity: exit, transform: `translateY(${(1 - exit) * 18}px)` }}>
        <div className="fg-exit-kicker">NEXT · 下一步</div>
        <b>从右侧离开</b>
        <p>主世界 · 夜晚<br />末影龙仍在游荡。</p>
        <div className="fg-exit-btn">
          返回游戏
          <i>→</i>
        </div>
        <div className="fg-exit-meta">
          <span>EXIT · RIGHT EDGE</span>
          <span>SAVE 1.0</span>
        </div>
      </div>

      <div className="fg-caption" style={{ opacity: captionOpacity }}>
        {caption}
      </div>

      <div className="fg-code">
        <span className="tag">FORGE</span>
        <span className="line">forge.apply armor_set_plus · accuracy 64px</span>
      </div>

      <div className="fg-modes">
        <span className="hot">实体预览</span>
        <span>背包 9 / 4</span>
        <span>AI 控制</span>
        <span>自动保存</span>
      </div>

      <div className="fg-scan" style={{ opacity: 0.35 + Math.sin(time * 2.4) * 0.1 }} />
      {flash > 0.001 ? <div className="fg-flash" style={{ opacity: flash }} /> : null}
    </div>
  );
};
