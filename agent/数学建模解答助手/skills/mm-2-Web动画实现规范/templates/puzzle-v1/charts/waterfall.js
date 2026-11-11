// puzzle-v1 · charts/waterfall.js
// 增减拆解，首尾为绝对量、中间为增量
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, alpha, fmt, extent, frame, readout, growBar, hoverRow } from './_kit.js';

export const meta = {
    id: "chart.waterfall",
    label: "瀑布",
    family: "bridge",
    summary: "从起点到终点的增减拆解",
    req: ["items"],
    opt: {
      "items[].label": "步骤名，建议 ≤5 字",
      "items[].value": "数值；type=start/end 时是绝对量，其余是增量",
      "items[].type": "'start' | 'delta' | 'end'",
      y_label: "纵轴名"
    },
    limits: {
      items: [3, 14]
    },
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout"],
    pitfalls: ["首项建议 type=start，末项 type=end", "中间项缺 type 按增量处理"],
    example: {
      type: "chart.waterfall",
      caption: "瀑布",
      y_label: "累计量",
      items: [
        { label: "起点", value: 40, type: "start" },
        { label: "增一", value: 12 },
        { label: "增二", value: -8 },
        { label: "增三", value: 6 },
        { label: "终点", value: 50, type: "end" }
      ]
    }
  };

function drawWaterfall(g, o) {
  const s = o.spec;
  const items = s.items || [];
  let acc = 0;
  const pts = items.map(it => {
    if (it.type === 'start' || it.type === 'end') { acc = it.value; return { ...it, from: 0, to: it.value }; }
    const from = acc; acc += it.value;
    return { ...it, from, to: acc };
  });
  const yD = extent(pts.flatMap(p => [p.from, p.to, 0]), 0.08);
  const { plot, ys, iw, ih } = frame(g, {
    w: o.w, h: o.h, size: o.size, xDomain: [0, pts.length], yDomain: yD,
    labels: pts.map(p => p.label), bandMode: true, yLabel: s.y_label,
  });
  const band = iw / Math.max(1, pts.length);
  const bw = Math.min(40, band * 0.6);
  const ro = readout(o.host);
  pts.forEach((p, i) => {
    const cx = band * (i + 0.5);
    const isDelta = p.type !== 'start' && p.type !== 'end';
    const c = isDelta ? (p.value >= 0 ? '#12a594' : '#b8543a') : '#146c87';
    const top = Math.min(ys(p.from), ys(p.to));
    const hh = Math.max(1.5, Math.abs(ys(p.to) - ys(p.from)));
    const rect = el('rect', {
      class: 'pz-bar', x: cx - bw / 2, y: top, width: bw, height: hh, rx: 2.5,
      fill: alpha(c, .85),
    });
    growBar(rect, i * 55);
    rect.addEventListener('pointerenter', ev => {
      const rc = o.svg.getBoundingClientRect();
      ro.show(hoverRow(p.label, [[c, isDelta ? `${p.value >= 0 ? '+' : ''}${fmt(p.value)}` : fmt(p.value)]]), ev.clientX - rc.left, ev.clientY - rc.top);
    });
    rect.addEventListener('pointerleave', () => ro.hide());
    plot.append(rect);
    if (i < pts.length - 1) plot.append(el('line', { x1: cx + bw / 2, x2: cx + band, y1: ys(p.to), y2: ys(p.to), stroke: '#b9cfcf', 'stroke-dasharray': '3 3' }));
    if (band > 32) plot.append(el('text', { class: 'pz-tick', x: cx, y: ih + 17, 'text-anchor': 'middle', text: p.label?.slice(0, 5) }));
  });
}

export default drawWaterfall;
