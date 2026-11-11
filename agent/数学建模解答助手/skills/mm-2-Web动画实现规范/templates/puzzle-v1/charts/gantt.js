// puzzle-v1 · charts/gantt.js
// 多轨道时间条，可选游标线
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, PALETTE, color, alpha, fmt, niceTicks, scaleLinear, readout, hoverRow, pickable } from './_kit.js';

export const meta = {
    id: "chart.gantt",
    label: "甘特轨道",
    family: "interval",
    summary: "任务在时间轴上的占用与并行关系",
    req: ["lanes", "bars"],
    opt: {
      "lanes[].id / label": "轨道标识与显示名",
      "bars[].lane": "所属轨道 id",
      "bars[].start / end": "起止数值",
      "bars[].label": "条内标签，宽度足够才显示",
      "bars[].tone": "颜色序号",
      "x_min / x_max": "强制时间范围",
      cursor: "游标位置，画一条竖虚线"
    },
    limits: {
      lanes: [1, 6],
      bars: [1, 20]
    },
    sizes: { sm: "轨道名宽度收窄", md: "完整", lg: "同 md", xl: "同 md" },
    interact: ["hover-readout", "pick-category"],
    pitfalls: ["bars.lane 必须匹配某个 lane.id", "条内标签仅在宽度 >44px 时出现"],
    example: {
      type: "chart.gantt",
      caption: "甘特轨道",
      lanes: [{ id: 0, label: "阶段甲" }, { id: 1, label: "阶段乙" }, { id: 2, label: "阶段丙" }],
      bars: [
        { lane: 0, start: 0, end: 4, label: "准备" },
        { lane: 1, start: 3, end: 9, label: "推进" },
        { lane: 2, start: 8, end: 12, label: "收束" }
      ],
      x_min: 0,
      x_max: 12,
      cursor: 9
    }
  };

function drawGantt(g, o) {
  const s = o.spec;
  const lanes = s.lanes || [];
  const bars = s.bars || [];
  const lo = s.x_min ?? Math.min(...bars.map(b => b.start));
  const hi = s.x_max ?? Math.max(...bars.map(b => b.end));
  const pl = o.size === 'sm' ? 56 : 84;
  const pt = 22, pb = 22;
  const iw = Math.max(20, o.w - pl - 12);
  const ih = Math.max(20, o.h - pt - pb);
  const X = scaleLinear(lo, hi, 0, iw);
  const plot = el('g', { transform: `translate(${pl},${pt})` });
  g.append(plot);
  niceTicks(lo, hi, o.size === 'sm' ? 3 : 5).forEach(v => {
    plot.append(el('line', { class: 'pz-grid', x1: X(v), x2: X(v), y1: -6, y2: ih }));
    plot.append(el('text', { class: 'pz-tick', x: X(v), y: -10, 'text-anchor': 'middle', text: fmt(v) }));
  });
  const rowH = ih / Math.max(1, lanes.length);
  const ro = readout(o.host);
  lanes.forEach((ln, li) => {
    plot.append(el('text', { class: 'pz-tick', x: -8, y: li * rowH + rowH / 2 + 3.5, 'text-anchor': 'end', text: ln.label }));
    plot.append(el('line', { class: 'pz-grid', x1: 0, x2: iw, y1: (li + 1) * rowH, y2: (li + 1) * rowH }));
    bars.filter(b => (b.lane ?? 0) === (ln.id ?? li)).forEach((b, bi) => {
      const y = li * rowH + rowH * 0.24;
      const w = Math.max(2, X(b.end) - X(b.start));
      const c = color(b.tone ?? li);
      const rect = el('rect', {
        x: X(b.start), y, width: w, height: Math.max(5, rowH * 0.5), rx: 4,
        fill: alpha(c, .82),
        style: `animation:pz-fade-in .5s both ${li * 60 + bi * 50}ms`,
      });
      rect.addEventListener('pointerenter', ev => {
        const rc = o.svg.getBoundingClientRect();
        ro.show(hoverRow(b.label || ln.label, [[c, `${fmt(b.start)} – ${fmt(b.end)}　跨度 ${fmt(b.end - b.start)}`]]),
          ev.clientX - rc.left, ev.clientY - rc.top);
        rect.setAttribute('fill', alpha(c, 1));
      });
      rect.addEventListener('pointerleave', () => { ro.hide(); rect.setAttribute('fill', alpha(c, .82)); });
      plot.append(pickable(rect, o, { kind: 'category', index: li, label: b.label || ln.label }));
      if (w > 44) {
        plot.append(el('text', {
          x: X(b.start) + 6, y: y + Math.max(5, rowH * 0.5) * 0.68, fill: '#fff', 'font-size': 10.5, 'font-weight': 600,
          text: b.label || '',
        }));
      }
    });
  });
  if (s.cursor != null) {
    plot.append(el('line', { x1: X(s.cursor), x2: X(s.cursor), y1: -6, y2: ih, stroke: PALETTE[2], 'stroke-width': 1.6, 'stroke-dasharray': '4 3' }));
    plot.append(el('circle', { cx: X(s.cursor), cy: -8, r: 3.5, fill: PALETTE[2] }));
  }
}

export default drawGantt;
