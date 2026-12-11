import React from 'react';
import './model.css';
import { clamp01, easeOutCubic, seg } from '../lib/math';

export type ModelHUDProps = {
  time: number;
  armValue: number;
  legValue: number;
  active: 'arm' | 'leg' | null;
  caption: string;
  captionOpacity: number;
  codeExpr: string;
  codeValue: string;
  door: number;
  flash: number;
};

const ROWS = [
  { id: 'head', name: '头', en: 'HEAD', size: '8 × 8 × 8' },
  { id: 'body', name: '身体', en: 'BODY', size: '8 × 12 × 4' },
  { id: 'armL', name: '左臂', en: 'ARM_L', size: '4 × 12 × 4' },
  { id: 'armR', name: '右臂', en: 'ARM_R', size: '4 × 12 × 4' },
  { id: 'legL', name: '左腿', en: 'LEG_L', size: '4 × 12 × 4' },
  { id: 'legR', name: '右腿', en: 'LEG_R', size: '4 × 12 × 4' },
];

export const ModelHUD: React.FC<ModelHUDProps> = ({
  time,
  armValue,
  legValue,
  active,
  caption,
  captionOpacity,
  codeExpr,
  codeValue,
  door,
  flash,
}) => {
  const intro = (start: number) => easeOutCubic(seg(time, start, start + 0.5));
  const uiOut = 1 - seg(time, 9.55, 9.85);
  const panelIn = intro(1.0);
  const paramsIn = intro(1.15);
  const bottomIn = intro(1.3);
  const walkOn = time > 5.35 && time < 8.75;

  const armPct = clamp01((armValue - 1) / 3);
  const legPct = clamp01((legValue - 0.2) / 0.8);

  return (
    <div className="md-root">
      <div className="md-hud">
        <div
          className="md-top"
          style={{ opacity: intro(0.86) * uiOut, transform: `translateY(${(1 - intro(0.86)) * -18}px)` }}
        >
          <div className="md-logo">M</div>
          <div className="md-title">
            <b>模型 · steve.vox</b>
            <span>VOXEL RIG · 6 PARTS · JOINT BINDING</span>
          </div>
          <div className="md-crumbs">
            <span>工作台</span>
            <i>/</i>
            <span>模型</span>
            <i>/</i>
            <span style={{ color: '#ffd27a' }}>{active === 'leg' ? 'legs' : 'arms'}</span>
          </div>
          <div className="md-top-right">
            <div className="md-status">
              <i />
              实时预览
            </div>
            <span className={`md-chip ${active === 'arm' ? 'hot' : ''}`}>
              {active === 'arm' ? `ARM_R ×${armValue.toFixed(1)}` : '16 / 32 / 64'}
            </span>
            <span className="md-chip">JOINTS 24</span>
            <span className="md-chip">WALK 80%</span>
            <div className="md-ai">
              <i />
              AI 控制
            </div>
          </div>
        </div>

        <div
          className="md-parts"
          style={{ opacity: panelIn * uiOut, transform: `translateX(${(1 - panelIn) * -32}px)` }}
        >
          <div className="md-card-head">
            <b>部件</b>
            <span>PARTS · 6</span>
          </div>
          {ROWS.map((row) => {
            const isArm = row.id === 'armR' && active === 'arm';
            const isLeg = row.id.startsWith('leg') && active === 'leg';
            const rowActive = isArm || isLeg;
            let size = row.size;
            if (isArm) size = `4 × ${Math.round(12 * armValue)} × 4`;
            if (isLeg) size = `4 × ${Math.max(2, Math.round(12 * legValue))} × 4`;
            return (
              <div className={`md-part-row ${rowActive ? 'active' : ''}`} key={row.id}>
                <span className="dot" />
                <span className="nm">
                  {row.name}
                  <em>{row.en}</em>
                </span>
                <span className="sz">{size}</span>
              </div>
            );
          })}
          <div className="md-part-foot">
            <span>关节绑定</span>
            <b>6 / 6 OK</b>
          </div>
        </div>

        <div
          className="md-params"
          style={{ opacity: paramsIn * uiOut, transform: `translateX(${(1 - paramsIn) * 32}px)` }}
        >
          <div className="md-card-head">
            <b>部件参数</b>
            <span>MODEL.PATCH</span>
          </div>

          <div className={`md-slider-block arm ${active === 'arm' ? 'on' : ''}`}>
            <div className="md-slider-label">
              <span className="l">
                右臂长度<em>ARM_R · LENGTH</em>
              </span>
              <span className="v">×{armValue.toFixed(1)}</span>
            </div>
            <div className="md-track">
              <div className="md-track-fill" style={{ width: `${armPct * 100}%` }} />
              <div className="md-track-knob" style={{ left: `${armPct * 100}%` }} />
            </div>
            <div className="md-slider-scale">
              <span>1.0</span>
              <span>4.0</span>
            </div>
          </div>

          <div className={`md-slider-block leg ${active === 'leg' ? 'on' : ''}`}>
            <div className="md-slider-label">
              <span className="l">
                腿长<em>LEG · LENGTH</em>
              </span>
              <span className="v">×{legValue.toFixed(1)}</span>
            </div>
            <div className="md-track">
              <div className="md-track-fill" style={{ width: `${legPct * 100}%` }} />
              <div className="md-track-knob" style={{ left: `${legPct * 100}%` }} />
            </div>
            <div className="md-slider-scale">
              <span>0.2</span>
              <span>1.0</span>
            </div>
          </div>

          <div className={`md-walk ${walkOn ? 'on' : ''}`}>
            <i />
            走路预览 · 摆臂 80% · 步幅 0.4
          </div>
        </div>

        <div
          className="md-code"
          style={{ opacity: bottomIn * uiOut, transform: `translateY(${(1 - bottomIn) * 20}px)` }}
        >
          <span className="tag">MCP · MODEL</span>
          <span className="line">
            {codeExpr} <b>{codeValue}</b>
          </span>
        </div>

        <div
          className="md-caption"
          style={{ opacity: captionOpacity }}
        >
          {caption}
        </div>

        <div className="md-mode" style={{ opacity: bottomIn * uiOut }}>
          <span className={active === 'arm' ? 'hot' : ''}>部件尺寸</span>
          <span className={active === 'leg' ? 'hot' : ''}>关节动画</span>
          <span>纹理 64</span>
        </div>

        <div className="md-corner tl" style={{ opacity: 0.6 * uiOut }} />
        <div className="md-corner tr" style={{ opacity: 0.6 * uiOut }} />
        <div className="md-corner bl" style={{ opacity: 0.6 * uiOut }} />
        <div className="md-corner br" style={{ opacity: 0.6 * uiOut }} />
      </div>

      <div className="md-door" style={{ display: door >= 1 ? 'none' : 'flex' }}>
        <div
          className="md-door-half left"
          style={{ transform: `translateX(${-door * 101}%)` }}
        >
          <span
            className="md-door-word"
            style={{ opacity: 1 - seg(door, 0.12, 0.55) }}
          >
            模型
          </span>
        </div>
        <div
          className="md-door-half right"
          style={{ transform: `translateX(${door * 101}%)` }}
        >
          <span
            className="md-door-word"
            style={{ opacity: 1 - seg(door, 0.12, 0.55) }}
          >
            MODEL RIG
          </span>
        </div>
        <div className="md-door-seam" style={{ opacity: 1 - seg(door, 0.3, 0.9) }} />
      </div>

      <div className="md-flash" style={{ opacity: flash }} />
    </div>
  );
};
