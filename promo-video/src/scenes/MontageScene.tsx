import React from 'react';
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from 'remotion';
import './../ui/montage.css';
import { clamp01, easeOutBack, easeOutCubic, lerp, seg } from '../lib/math';

const CARD_SECONDS = 2;

const ARMOR_ROWS = [
  '................',
  '..aaaa....aaaa..',
  '.abbbba..abbbba.',
  '.abbccbaabccbba.',
  '.abccccccccccba.',
  '.abcccddddcccba.',
  '.abcccbbbbcccba.',
  '.abccbbbbbbccba.',
  '.abccbbbbbbccba.',
  '.abccbbbbbbccba.',
  '.abccbbbbbbccba.',
  '.abbcbbbbbbcbba.',
  '..abbccccccbba..',
  '..aabbbbbbbbaa..',
  '...aabbbbbbaa...',
  '....aaaaaaaa....',
];

const ARMOR_COLORS: Record<string, string> = {
  a: '#0a1d29',
  b: '#1c5a74',
  c: '#2f9dc0',
  d: '#94f3ff',
};

let armorCache: string | null = null;
const armorUrl = () => {
  if (armorCache) return armorCache;
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d')!;
  ARMOR_ROWS.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      const color = ARMOR_COLORS[row[x]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }
  });
  armorCache = canvas.toDataURL('image/png');
  return armorCache;
};

const Heart: React.FC<{ size?: number; fill?: string }> = ({ size = 22, fill = '#ff5555' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24">
    <path
      d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
      fill={fill}
    />
  </svg>
);

const SwordIcon: React.FC<{ scale: number; opacity: number }> = ({ scale, opacity }) => (
  <svg
    width={170}
    height={170}
    viewBox="0 0 100 100"
    style={{ transform: `scale(${scale})`, opacity }}
  >
    <defs>
      <linearGradient id="mg-blade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#ecfeff" />
        <stop offset="45%" stopColor="#7fe6ff" />
        <stop offset="100%" stopColor="#2c8fb3" />
      </linearGradient>
      <linearGradient id="mg-gold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#fff2c4" />
        <stop offset="100%" stopColor="#e0a53d" />
      </linearGradient>
    </defs>
    <g transform="rotate(-45 50 50)">
      <ellipse cx="50" cy="52" rx="16" ry="44" fill="rgba(127,230,255,0.12)" />
      <polygon points="50,6 58,22 58,60 42,60 42,22" fill="url(#mg-blade)" />
      <polygon points="50,6 54,18 54,58 50,58" fill="rgba(255,255,255,0.55)" />
      <rect x="49" y="20" width="2" height="38" fill="rgba(11,35,48,0.35)" />
      <rect x="30" y="60" width="40" height="7" rx="3" fill="url(#mg-gold)" />
      <rect x="46" y="67" width="8" height="16" rx="3" fill="#4a3220" />
      <rect x="48" y="67" width="2.4" height="15" fill="#8a6640" />
      <circle cx="50" cy="86" r="5.5" fill="url(#mg-gold)" />
      <circle cx="50" cy="86" r="2" fill="#fff4cc" />
    </g>
  </svg>
);

const CRAFT_GLYPHS = ['ingot', 'ingot', 'ingot', 'gem', 'gem', 'gem', 'stick', 'stick', 'dust'];
const CRAFT_COUNTS = ['64', '64', '48', '12', '8', '12', '4', '4', '2'];

const PALETTE = [
  '#0d2230', '#164b61', '#1f7a99', '#2fb3d6', '#7fe6ff', '#c9f8ff', '#2a3f52',
  '#3d6a86', '#ffcf5c', '#ff8f5c', '#6ee06e', '#a06eff', '#e8eef8', '#5b6b7c',
];

const VERSIONS = ['1.20.1', '1.21.4', '1.21.8', '26.3'];
const LOADERS = ['FABRIC', 'NEOFORGE', 'FORGE'];

const TextureCard: React.FC<{ local: number }> = ({ local }) => {
  const paint = seg(local, 0.18, 1.35);
  const hiRes = local > 1.3;
  const badgePop = easeOutBack(seg(local, 1.3, 1.44));
  const sweep = paint * 300;
  const litCount = Math.floor(seg(local, 0.12, 1.25) * PALETTE.length);
  const url = armorUrl();

  return (
    <>
      <div className="mg-tex-stage">
        <div className="mg-tex-head">
          <span>
            ARMOR.SKIN <b>{hiRes ? '64 × 64' : '16 × 16'}</b>
          </span>
          <span>RGBA · PAINT</span>
        </div>
        <div className="mg-armor-wrap">
          <img className="mg-armor-base" src={url} alt="" />
          <img
            className="mg-armor-paint"
            src={url}
            alt=""
            style={{ clipPath: `inset(0 ${(1 - paint) * 100}% 0 0)` }}
          />
          <div
            className="mg-brush-line"
            style={{ left: `calc(${paint * 100}% - 2px)`, opacity: paint > 0 && paint < 1 ? 1 : 0 }}
          />
          <div
            className="mg-brush"
            style={{
              left: sweep - 200,
              top: 114,
              opacity: paint > 0 && paint < 1 ? 1 : 0,
            }}
          />
        </div>
        <div className="mg-palette">
          {PALETTE.map((color, i) => (
            <i
              key={color + i}
              style={{
                background: color,
                opacity: i < litCount ? 1 : 0.22,
                transform: `scale(${i < litCount ? 1 : 0.8})`,
                boxShadow: i < litCount ? `0 0 10px ${color}88` : 'none',
              }}
            />
          ))}
        </div>
        <div
          className="mg-res-badge"
          style={{ transform: `scale(${hiRes ? badgePop : 1})`, transformOrigin: '100% 100%' }}
        >
          {hiRes ? '64 × 64' : '16 × 16'}
        </div>
      </div>

      <div className="mg-text">
        <div className="mg-kicker">
          <span className="no">01</span> TEXTURE · 贴图
        </div>
        <h2 className="mg-title">
          像素级贴图
          <small>PIXEL ART · 16 → 64</small>
        </h2>
        <div className="mg-sub">
          AI 生成底图，也能一笔一笔改。
          <br />
          像素画板 / 图层 / 色板 / 实时预览。
        </div>
        <div className="mg-tags">
          <span className={`mg-tag ${litCount > 6 ? 'lit' : ''}`}>画笔 · 填充</span>
          <span className={`mg-tag ${litCount > 9 ? 'lit' : ''}`}>色板 32</span>
          <span className={`mg-tag ${hiRes ? 'lit' : ''}`}>16 → 64 高清</span>
          <span className="mg-tag">导出 PNG</span>
        </div>
        <div className="mg-note">texture.resize("armor", 64) · 一颗像素都不糊</div>
      </div>
    </>
  );
};

const RecipeCard: React.FC<{ local: number }> = ({ local }) => {
  const swordP = easeOutBack(seg(local, 1.02, 1.32));
  const pulse = 0.75 + 0.25 * Math.sin(local * 9);
  const resultGlow = seg(local, 1.05, 1.3);

  return (
    <>
      <div className="mg-craft-scene">
        <div className="mg-craft-panel">
          <div className="mg-craft-grid">
            {CRAFT_GLYPHS.map((glyph, i) => {
              const p = easeOutBack(seg(local, 0.2 + i * 0.07, 0.42 + i * 0.07));
              return (
                <div className={`mg-cell ${p > 0.02 ? 'filled' : ''}`} key={i}>
                  {p > 0.02 ? (
                    <>
                      <span
                        className={`glyph ${glyph}`}
                        style={{ transform: `scale(${p})` }}
                      />
                      <span className="mg-count">{CRAFT_COUNTS[i]}</span>
                    </>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div className="mg-craft-caption">
            <span>SHAPED · 3 × 3</span>
            <span>MODCRAFTING:DAWN_SWORD</span>
          </div>
        </div>
        <div className="mg-craft-arrow">→</div>
        <div
          className="mg-result"
          style={{ boxShadow: `0 0 ${30 + resultGlow * 30}px rgba(255,210,122,${0.12 + resultGlow * 0.16})` }}
        >
          <SwordIcon scale={0.55 + swordP * 0.45} opacity={seg(local, 1.0, 1.16)} />
        </div>
      </div>

      <div className="mg-text">
        <div className="mg-kicker">
          <span className="no">02</span> RECIPE · 配方
        </div>
        <h2 className="mg-title">
          配方即内容
          <small>SHAPED · SHAPELESS · STATION</small>
        </h2>
        <div className="mg-sub">
          拖进材料，结果实时出现。
          <br />
          合成表、熔炉、工作站，可视即可得。
        </div>
        <div className="mg-tags">
          <span className={`mg-tag ${swordP > 0.1 ? 'lit' : ''}`}>3 × 3 合成</span>
          <span className="mg-tag">熔炉 · 切石</span>
          <span className={`mg-tag ${resultGlow > 0.5 ? 'lit' : ''}`}>附魔光效</span>
          <span className="mg-tag">掉落表</span>
        </div>
        <div className="mg-note" style={{ opacity: pulse }}>
          recipe.shaped("modcrafting:dawn_sword")
        </div>
      </div>
    </>
  );
};

const GuiCard: React.FC<{ local: number }> = ({ local }) => {
  const hudIn = easeOutCubic(seg(local, 0.08, 0.42));
  const hotbarIn = easeOutBack(seg(local, 0.28, 0.6));
  const questIn = easeOutCubic(seg(local, 0.45, 0.8));
  const cursorP = easeOutCubic(seg(local, 0.55, 0.98));
  const clickP = seg(local, 1.0, 1.42);
  const questFill = lerp(62, 100, seg(local, 1.0, 1.24));
  const clicked = local > 1.22;

  const cursorX = lerp(560, 650, cursorP);
  const cursorY = lerp(520, 418, cursorP);
  const ringScale = 1 + clickP * 3.4;

  const items = ['#7fe6ff', '#c7d3dd', '#9b6a3f', '#e8574f', '#a06eff', '#d8c48f', '#ffcf5c', '#49d6e8', '#2b3949'];

  return (
    <>
      <div className="mg-gui-scene">
        <div
          className="mg-hud"
          style={{ opacity: hudIn, transform: `scale(${0.98 + hudIn * 0.02})` }}
        >
          <div className="mg-hud-grid" />
          <div className="mg-hearts">
            {Array.from({ length: 10 }).map((_, i) => {
              const p = easeOutBack(seg(local, 0.16 + i * 0.035, 0.36 + i * 0.035));
              return (
                <span key={i} style={{ display: 'inline-flex', transform: `scale(${p})` }}>
                  <Heart fill="#ff5555" />
                </span>
              );
            })}
          </div>
          <div className="mg-hunger">
            {Array.from({ length: 10 }).map((_, i) => {
              const p = seg(local, 0.2 + i * 0.03, 0.4 + i * 0.03);
              return <i key={i} style={{ opacity: 0.2 + p * 0.8, transform: `rotate(-45deg) scale(${p})` }} />;
            })}
          </div>

          <div className="mg-hotbar" style={{ opacity: hotbarIn, transform: `translateY(${(1 - hotbarIn) * 60}px)` }}>
            {items.map((color, i) => (
              <div className={`mg-slot ${i === 0 ? 'sel' : ''}`} key={i}>
                {i < 8 ? (
                  <span
                    className="item"
                    style={{
                      background: `linear-gradient(160deg, ${color}, ${color}88)`,
                      boxShadow: `0 0 12px ${color}44`,
                      borderRadius: i === 3 ? '50% 50% 45% 45%' : 4,
                      transform: i === 0 ? 'rotate(-38deg)' : undefined,
                    }}
                  />
                ) : null}
              </div>
            ))}
          </div>

          <div
            className="mg-quest"
            style={{ opacity: questIn, transform: `translateX(${(1 - questIn) * 40}px)` }}
          >
            <h4>讨伐末影龙</h4>
            <p>QUEST · 03 / 05 · +1200 XP</p>
            <div className="mg-quest-bar">
              <i style={{ width: `${questFill}%` }} />
            </div>
            <span
              className="mg-quest-btn"
              style={{
                borderColor: clicked ? 'rgba(110,224,110,0.6)' : undefined,
                color: clicked ? '#c9ffd2' : undefined,
                background: clicked ? 'rgba(110,224,110,0.14)' : undefined,
              }}
            >
              {clicked ? '✓ 已领取' : '领取奖励'}
            </span>
          </div>

          <div className="mg-crosshair">
            <i />
            <i />
          </div>
          <div className="mg-gui-label">HUD.PATCH · LIVE PREVIEW</div>
        </div>

        <div
          className="mg-cursor"
          style={{ left: cursorX, top: cursorY, opacity: seg(local, 0.5, 0.68) }}
        />
        <div
          className="mg-click-ring"
          style={{
            left: 650,
            top: 418,
            opacity: local > 1.0 ? (1 - clickP) * 0.65 : 0,
            transform: `scale(${ringScale})`,
          }}
        />
      </div>

      <div className="mg-text">
        <div className="mg-kicker">
          <span className="no">03</span> GUI · 界面
        </div>
        <h2 className="mg-title">
          界面像积木
          <small>HUD · QUEST · HOTBAR</small>
        </h2>
        <div className="mg-sub">
          血条、物品栏、任务卡、按钮。
          <br />
          拖拽拼装，所见即所得。
        </div>
        <div className="mg-tags">
          <span className={`mg-tag ${hudIn > 0.6 ? 'lit' : ''}`}>HUD 编辑器</span>
          <span className={`mg-tag ${questIn > 0.6 ? 'lit' : ''}`}>任务面板</span>
          <span className="mg-tag">点击事件</span>
          <span className={`mg-tag ${clicked ? 'lit' : ''}`}>实时预览</span>
        </div>
        <div className="mg-note">gui.bind("quest_btn", quest.complete)</div>
      </div>
    </>
  );
};

const VersionCard: React.FC<{ local: number }> = ({ local }) => {
  const pos = seg(local, 0.06, 1.2) * 3;
  const active = Math.round(pos);
  const shift = 435 - (pos * 270 + 118);
  const footIn = easeOutBack(seg(local, 1.14, 1.38));
  const matrixCount = Math.floor(seg(local, 0.16, 1.15) * 42);

  return (
    <>
      <div className="mg-version-scene">
        <div className="mg-version-head">
          <span>构建矩阵 · BUILD MATRIX</span>
          <span>TARGETS · 4 VERSIONS × 3 LOADERS</span>
        </div>
        <div className="mg-version-strip">
          <div className="mg-version-row" style={{ transform: `translate(${shift}px, -50%)` }}>
            {VERSIONS.map((v, i) => (
              <span className={`mg-version ${i === active ? 'on' : ''}`} key={v}>
                {v}
              </span>
            ))}
          </div>
        </div>
        <div className="mg-loaders">
          {LOADERS.map((loader, i) => {
            const on = seg(local, 0.56 + i * 0.18, 0.68 + i * 0.18) > 0.5;
            return (
              <div className={`mg-loader ${on ? 'on' : ''}`} key={loader}>
                <span>{loader}</span>
                <span className="dot" />
              </div>
            );
          })}
        </div>
        <div className="mg-matrix">
          {Array.from({ length: 42 }).map((_, i) => (
            <i className={i < matrixCount ? 'on' : ''} key={i} />
          ))}
        </div>
        <div
          className="mg-version-foot"
          style={{ opacity: seg(local, 1.16, 1.34), transform: `scale(${0.94 + footIn * 0.06})`, transformOrigin: '0% 50%' }}
        >
          一套内容 · 三个加载器
          <small>ONE SOURCE · THREE LOADERS</small>
        </div>
        <div className="mg-version-meta">
          <span>MC 1.20.1 — 26.3 · v0.4.1</span>
          <span>46 MCP TOOLS · 10 MILESTONES</span>
        </div>
      </div>

      <div className="mg-text">
        <div className="mg-kicker">
          <span className="no">04</span> VERSIONS · 版本
        </div>
        <h2 className="mg-title">
          多版本构建
          <small>VERSION MATRIX · 3 LOADERS</small>
        </h2>
        <div className="mg-sub">
          从 1.20.1 到 26.3。
          <br />
          Fabric / NeoForge / Forge，一键出包。
        </div>
        <div className="mg-tags">
          <span className="mg-tag">版本矩阵</span>
          <span className="mg-tag lit">Fabric</span>
          <span className="mg-tag lit">NeoForge</span>
          <span className="mg-tag lit">Forge</span>
        </div>
        <div className="mg-note">build.matrix(["fabric", "neoforge", "forge"])</div>
      </div>
    </>
  );
};

export const MontageScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;

  const locals = Array.from({ length: 4 }, (_, i) => time - i * CARD_SECONDS);
  const activeIndex = Math.min(3, Math.max(0, Math.floor(time / CARD_SECONDS)));

  const cards: React.ReactNode[] = [
    <TextureCard local={locals[0]} />,
    <RecipeCard local={locals[1]} />,
    <GuiCard local={locals[2]} />,
    <VersionCard local={locals[3]} />,
  ];

  const cutFlash = Math.max(
    0,
    ...[0, 2, 4, 6].map((b) => 1 - Math.abs(time - b) / 0.14)
  );
  const endFade = seg(time, 7.86, 7.99);
  const shakeX = cutFlash * Math.sin(time * 90) * 10;
  const shakeY = cutFlash * Math.cos(time * 77) * 6;
  const ghostIn = easeOutCubic(seg(time, 0.05, 0.4));

  const ghostWords = ['贴图', '配方', '界面', '版本'];
  const ghostEn = ['TEXTURE', 'RECIPE', 'GUI', 'VERSION'];

  return (
    <AbsoluteFill className="mg-root">
      <div className="mg-bg" />
      <div className="mg-grid" style={{ transform: `translate(${Math.sin(time * 0.8) * 12}px, ${Math.cos(time * 0.6) * 10}px)` }} />
      <div className="mg-scan" />
      <div className="mg-vignette" />

      <div className="mg-ghost" style={{ right: -60, opacity: ghostIn * 0.9 }}>
        {ghostWords[activeIndex]}
      </div>

      <div className="mg-top">
        <div className="mg-logo">M</div>
        <div className="mg-brand">
          <b>ModCrafting</b>
          <span>FEATURE REEL · 功能速览</span>
        </div>
        <div className="mg-top-right">
          <span className="mg-counter">
            0{activeIndex + 1} <i>/ 04</i>
          </span>
          <span className="mg-chip">{ghostEn[activeIndex]}</span>
          <span className="mg-chip">46 MCP TOOLS</span>
        </div>
      </div>

      <div className="mg-cards">
        {cards.map((card, i) => {
          const local = locals[i];
          const inP = easeOutCubic(seg(local, 0, 0.3));
          const outP = seg(local, 1.78, 2.0);
          const visible = local >= 0 && local <= 2;
          return (
            <div
              className="mg-card"
              key={i}
              style={{
                opacity: visible ? inP * (1 - outP) : 0,
                transform: `translateX(${(1 - inP) * 70 - outP * 90}px) scale(${0.99 + inP * 0.01 - outP * 0.02})`,
                pointerEvents: 'none',
              }}
            >
              {card}
            </div>
          );
        })}
      </div>

      <div className="mg-speedlines" style={{ opacity: cutFlash }}>
        {Array.from({ length: 9 }).map((_, i) => (
          <i
            key={i}
            style={{
              top: `${12 + i * 9.2}%`,
              left: `${(i % 3) * 18 + 4}%`,
              width: `${18 + (i % 4) * 11}%`,
              opacity: 0.25 + (i % 3) * 0.2,
              transform: `translateX(${cutFlash * (i % 2 === 0 ? 60 : -40)}px)`,
            }}
          />
        ))}
      </div>

      <div className="mg-label-bottom">
        MODCRAFTING · FEATURE REEL <b>02</b> · 内容 · 配方 · 界面 · 版本
      </div>

      <div className="mg-progress">
        {[0, 1, 2, 3].map((i) => (
          <div className="mg-progress-seg" key={i}>
            <i style={{ width: `${clamp01((time - i * CARD_SECONDS) / CARD_SECONDS) * 100}%` }} />
          </div>
        ))}
      </div>

      <div className="mg-flash" style={{ opacity: cutFlash * 0.85 }} />
      <AbsoluteFill
        style={{
          background: '#000',
          opacity: endFade,
          pointerEvents: 'none',
          transform: `translate(${shakeX}px, ${shakeY}px)`,
        }}
      />
    </AbsoluteFill>
  );
};
