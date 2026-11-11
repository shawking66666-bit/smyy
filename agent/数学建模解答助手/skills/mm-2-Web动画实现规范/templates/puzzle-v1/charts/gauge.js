// puzzle-v1 · charts/gauge.js
// 半圆仪表，指针落在阈值两侧变色
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, PALETTE, fmt } from './_kit.js';
import { arc } from './_family.js';

export const meta = {
    id: "chart.gauge",
    label: "仪表",
    family: "scalar",
    summary: "单一指标相对目标区间的完成度",
    req: ["value"],
    opt: {
      "min / max": "量程，默认 0–100",
      threshold: "0–1 的比例阈值，超过变色",
      threshold_value: "阈值对应的绝对量（可选，优先显示的说明用）",
      unit: "单位后缀"
    },
    limits: {
      value: [1, 1]
    },
    sizes: { sm: "弧带变薄", md: "完整", lg: "同 md", xl: "同 md" },
    interact: [],
    pitfalls: ["value 必须落在 min–max 内，超界会被夹紧", "只有一个指标，不要塞多值", "threshold 是字段不是交互：阈值靠传参，图上不可拖"],
    example: {
      type: "chart.gauge",
      caption: "仪表",
      value: 72,
      min: 0,
      max: 100,
      unit: "完成度",
      threshold: 0.7,
      threshold_value: 70
    }
  };

function drawGauge(g, o) {
  const s = o.spec;
  const lo = s.min ?? 0, hi = s.max ?? 100, v = s.value ?? 0;
  const cx = o.w / 2, cy = o.h * 0.74;
  const R = Math.min(o.w * 0.4, o.h * 0.62);
  const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)));
  const thr = s.threshold ?? 0.7;
  const c = t >= thr ? PALETTE[0] : PALETTE[1];

  g.append(el('path', { d: arc(cx, cy, R - 15, R, Math.PI, Math.PI * 2), fill: '#eaf4f4' }));
  g.append(el('path', {
    d: arc(cx, cy, R - 15, R, Math.PI, Math.PI + Math.PI * t),
    fill: c, style: 'animation:pz-fade-in .8s both .1s',
  }));
  if (s.threshold_value != null) {
    const a = Math.PI + Math.PI * thr;
    g.append(el('line', {
      x1: cx + Math.cos(a) * (R - 20), y1: cy + Math.sin(a) * (R - 20),
      x2: cx + Math.cos(a) * (R + 4), y2: cy + Math.sin(a) * (R + 4),
      stroke: PALETTE[4], 'stroke-width': 2,
    }));
    g.append(el('text', {
      class: 'pz-tick', x: cx + Math.cos(a) * (R + 12), y: cy + Math.sin(a) * (R + 12),
      'text-anchor': 'middle', text: fmt(s.threshold_value),
    }));
  }
  g.append(el('text', {
    x: cx, y: cy - 8, 'text-anchor': 'middle', fill: 'var(--ink)',
    'font-size': Math.min(30, R * 0.42), 'font-weight': 660, style: 'font-variant-numeric:tabular-nums',
    text: fmt(v),
  }));
  g.append(el('text', {
    x: cx, y: cy + 10, 'text-anchor': 'middle', class: 'pz-tick',
    text: s.unit ? s.unit : `${fmt(lo)} – ${fmt(hi)}`,
  }));
}

export default drawGauge;
