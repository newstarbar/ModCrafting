import React from 'react';
import './dragon.css';
import { clamp01, easeOutCubic, seg } from '../lib/math';

export type DragonHUDProps = {
  time: number;
  detail: number;
  size: number;
  caption: string;
  captionOpacity: number;
  flash: number;
  forgeIn: number;
  forgeOut: number;
};

const DragonGlyph: React.FC = () => (
  <svg width="34" height="34" viewBox="0 0 32 32">
    <path
      d="M6 7l5 4 4-5 3 5 8-2-4 7 5 4-8 1-2 7-6-6-8 1 4-7-5-4 4-1z"
      fill="rgba(192,132,252,0.22)"
      stroke="#c084fc"
      strokeWidth="1.2"
    />
    <circle cx="20.5" cy="11.5" r="1.2" fill="#f0abfc" />
  </svg>
);

const Slider: React.FC<{
  label: string;
  en: string;
  pct: number;
  value: string;
  danger?: boolean;
}> = ({ label, en, pct, value, danger }) => (
  <div className={`dg-slider ${danger ? 'danger' : ''}`}>
    <div className="dg-slider-label">
      <span className="l">
        {label}
        <em>{en}</em>
      </span>
      <span className="v">{value}</span>
    </div>
    <div className="dg-track">
      <div className="dg-track-fill" style={{ width: `${clamp01(pct) * 100}%` }} />
      <div className="dg-track-knob" style={{ left: `${clamp01(pct) * 100}%` }} />
    </div>
  </div>
);

export const DragonHUD: React.FC<DragonHUDProps> = ({
  time,
  detail,
  size,
  caption,
  captionOpacity,
  flash,
  forgeIn,
  forgeOut,
}) => {
  const intro = (start: number) => easeOutCubic(seg(time, start, start + 0.55));
  const uiOut = 1 - seg(time, 7.45, 8.1);
  const topIn = intro(0.3);
  const leftIn = intro(0.5);
  const rightIn = intro(0.6);
  const bottomIn = intro(0.75);
  const warning = seg(time, 6.2, 6.65) * uiOut;
  const error = time > 7.35;
  const alertIn = seg(time, 7.9, 8.35) * (1 - seg(time, 15.2, 15.9));
  const reportIn = seg(time, 15.9, 16.5) * (1 - seg(time, 21.8, 22.6));
  const forge = forgeIn * (1 - forgeOut);
  const sizeDanger = size > 8;

  const detailPct = (detail - 16) / 48;
  const sizePct = (size - 1) / 19;

  return (
    <div className="dg-root">
      <div className="dg-hud" style={{ opacity: 1 }}>
        <div
          className="dg-top"
          style={{ opacity: topIn * uiOut, transform: `translateY(${(1 - topIn) * -18}px)` }}
        >
          <div className="dg-logo">M</div>
          <div className="dg-brand">
            <b>生物 · ender_dragon</b>
            <span>ENTITY LAB · PREVIEW POD 03</span>
          </div>
          <div className="dg-crumbs">
            <span>工作台</span>
            <i>/</i>
            <span>生物</span>
            <i>/</i>
            <span className="hot">末影龙</span>
          </div>
          <div className="dg-top-right">
            <div className="dg-live">
              <i />
              实时预览
            </div>
            <span className={`dg-chip ${detail >= 60 ? 'hot' : ''}`}>DETAIL {detail}</span>
            <span className={`dg-chip ${sizeDanger ? 'danger' : ''}`}>SIZE {size.toFixed(1)}</span>
            <span className={`dg-chip ${error ? 'danger' : ''}`}>AI 控制</span>
          </div>
        </div>

        <div
          className="dg-species"
          style={{ opacity: leftIn * uiOut, transform: `translateX(${(1 - leftIn) * -36}px)` }}
        >
          <div className="dg-card-head">
            <b>生物</b>
            <span>SPECIES · 04</span>
          </div>
          <div className="dg-spec active">
            <div className="dg-spec-icon">
              <DragonGlyph />
            </div>
            <div className="dg-spec-name">
              <b>末影龙 · 宝宝</b>
              <span>ENDER_DRAGON · STAGE 0</span>
            </div>
            <em>预览中</em>
          </div>
          {[
            ['末影龙 · 青年', 'STAGE 1'],
            ['末影龙 · 成年', 'STAGE 2'],
            ['自定义 · 空白', 'EMPTY'],
          ].map(([name, stage]) => (
            <div className="dg-spec" key={name}>
              <div className="dg-spec-icon dim">
                <DragonGlyph />
              </div>
              <div className="dg-spec-name">
                <b>{name}</b>
                <span>{stage}</span>
              </div>
            </div>
          ))}
          <div className="dg-spec-foot">
            <span>骨骼 128</span>
            <b>部件 24</b>
          </div>
        </div>

        <div
          className="dg-params"
          style={{ opacity: rightIn * uiOut, transform: `translateX(${(1 - rightIn) * 36}px)` }}
        >
          <div className="dg-card-head">
            <b>生成参数</b>
            <span>SPAWN.PATCH</span>
          </div>
          <Slider label="细节" en="DETAIL" pct={detailPct} value={`${detail} px`} />
          <Slider
            label="体型"
            en="SIZE"
            pct={sizePct}
            value={size.toFixed(1)}
            danger={sizeDanger}
          />
          <div className="dg-stats">
            <div>
              <span>攻击</span>
              <b>12</b>
            </div>
            <div>
              <span>生命</span>
              <b>200</b>
            </div>
            <div>
              <span>飞行</span>
              <b>TRUE</b>
            </div>
            <div>
              <span>阶段</span>
              <b>0</b>
            </div>
          </div>
          <div className={`dg-spawn ${error ? 'danger' : ''}`}>
            {error ? '⚠ 正在生成 · 容器过载' : '生成到预览'}
          </div>
          <div className="dg-warn-line" style={{ opacity: warning }}>
            ⚠ SIZE {size.toFixed(1)} 超出安全体积 8.0
          </div>
        </div>

        <div
          className="dg-pod-frame"
          style={{
            opacity: topIn * uiOut,
            borderColor: warning > 0.3 ? 'rgba(255, 93, 108, 0.6)' : 'rgba(127, 230, 255, 0.24)',
          }}
        >
          <span className="corner tl" />
          <span className="corner tr" />
          <span className="corner bl" />
          <span className="corner br" />
          <div className="dg-pod-label">
            <span>PREVIEW POD · 03</span>
            <b style={{ color: warning > 0.3 ? '#ff8b96' : '#9fe8ff' }}>
              {warning > 0.3 ? '过载 · OVERLOAD' : '安全体积 8.0'}
            </b>
          </div>
          <div className="dg-pod-read">
            <span>SCALE {size.toFixed(1)}</span>
            <span>DETAIL {detail}</span>
            <span style={{ color: warning > 0.3 ? '#ff8b96' : '#6ee06e' }}>
              {warning > 0.3 ? 'UNSTABLE' : 'STABLE'}
            </span>
          </div>
        </div>

        <div
          className="dg-code"
          style={{ opacity: bottomIn * uiOut, transform: `translateY(${(1 - bottomIn) * 18}px)` }}
        >
          <span className={`tag ${error ? 'danger' : ''}`}>{error ? 'MCP · ERROR' : 'MCP · ENTITY'}</span>
          <span className={`line ${error ? 'danger' : ''}`}>
            {error
              ? 'PREVIEW_POD_OVERFLOW · entity.scale = 20.0'
              : `entity.spawn("ender_dragon", { detail: ${detail}, size: ${size.toFixed(1)} })`}
          </span>
        </div>

        <div className="dg-caption" style={{ opacity: captionOpacity }}>
          {caption}
        </div>

        <div className="dg-modes" style={{ opacity: bottomIn * uiOut }}>
          <span className="hot">生物预览</span>
          <span>细节 16 / 64</span>
          <span>骨骼绑定</span>
          <span>AI 控制</span>
        </div>

        <div className="dg-corners">
          <span className="tl" />
          <span className="tr" />
          <span className="bl" />
          <span className="br" />
        </div>
      </div>

      <div className="dg-cracks" style={{ opacity: warning }}>
        {[-62, -34, -12, 8, 26, 48, 71, 96].map((angle, i) => (
          <i
            key={angle}
            style={{
              transform: `rotate(${angle}deg) translateX(${i % 3 === 0 ? 12 : 0}px)`,
              width: `${120 + (i % 4) * 60}px`,
            }}
          />
        ))}
      </div>

      <div className="dg-warning-veil" style={{ opacity: warning * 0.5 }} />

      <div className="dg-alerts" style={{ opacity: alertIn, transform: `translateX(${(1 - alertIn) * 30}px)` }}>
        <div className="dg-alert">
          <i>!</i>
          <div>
            <b>预览容器已破裂</b>
            <span>PREVIEW_POD · FAILED</span>
          </div>
        </div>
        <div className="dg-alert">
          <i>!</i>
          <div>
            <b>体型超出安全值</b>
            <span>SIZE 20.0 / SAFE 8.0</span>
          </div>
        </div>
        <div className="dg-alert calm">
          <i>●</i>
          <div>
            <b>实体已脱离控制</b>
            <span>ENTITY UNBOUND</span>
          </div>
        </div>
      </div>

      <div
        className="dg-report"
        style={{ opacity: reportIn, transform: `translateY(${(1 - reportIn) * 24}px)` }}
      >
        <div className="dg-report-head">
          <b>事故报告</b>
          <span>INCIDENT REPORT · 03</span>
        </div>
        <div className="dg-report-main">
          <div className="big">23%</div>
          <div className="meta">
            <b>结构完整度</b>
            <span>末影龙 · 已离开预览</span>
            <span>状态 · 失控</span>
          </div>
        </div>
        <div className="dg-report-foot">
          <span>损坏区域 4</span>
          <span>重新锻造 · 建议</span>
        </div>
      </div>

      <div
        className="dg-forge"
        style={{ opacity: forge, transform: `translateY(${(1 - forge) * 28}px) scale(${0.96 + forge * 0.04})` }}
      >
        <span className="kicker">NEXT · 下一件事</span>
        <b>锻造更强的装备</b>
        <p>更精细的盔甲与武器，追上它。</p>
        <div className="dg-forge-btn">
          打开锻造台
          <i>→</i>
        </div>
        <div className="dg-forge-meta">
          <span>材料 · 下界合金</span>
          <span>附魔 · 保护 IV</span>
        </div>
      </div>

      <div className="dg-flash" style={{ opacity: flash }} />
    </div>
  );
};
