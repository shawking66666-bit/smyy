// puzzle-v1 · charts/parallel.js
// 多维指标折线，每轴独立归一化
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, color, fmt, extent, legend } from './_kit.js';

export const meta = {
    id: "chart.parallel",
    label: "平行坐标",
    family: "series",
    summary: "多维样本的形态差异与异常线",
    req: ["axes", "series"],
    opt: { axes: "[string]，2–14 个维度", "series[].values": "长度等于 axes，各轴独立归一化", "series[].label": "图例名" },
    limits: {
      series: [1, 8],
      axes: [2, 14]
    },
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["legend-toggle"],
    pitfalls: ["各轴独立归一化，跨轴比高度没有意义", "线超过 8 条开始糊"],
    example: {
      type: "chart.parallel",
      caption: "平行坐标",
      axes: ["维度一", "维度二", "维度三", "维度四"],
      series: [
        {
          label: "样本甲",
          values: [8, 5, 9, 4]
        },
        {
          label: "样本乙",
          values: [4, 8, 5, 8]
        },
        {
          label: "样本丙",
          values: [6, 6, 7, 6]
        }
      ]
    }
  };

function drawParallel(g, o) {
  const s = o.spec;
  const axes = s.axes || [];
  const allSeries = s.series || [];
  let pairs = allSeries.map((se, i) => [se, i]).filter(([se]) => se.visible !== false);
  if (!pairs.length) pairs = allSeries.map((se, i) => [se, i]);
  const series = pairs.map(([se]) => se);
  const pl = 18, pr = 18, pt = 26, pb = 24;
  const iw = Math.max(20, o.w - pl - pr);
  const ih = Math.max(20, o.h - pt - pb);
  const plot = el('g', { transform: `translate(${pl},${pt})` });
  g.append(plot);
  const X = i => (iw * i) / Math.max(1, axes.length - 1);
  const ranges = axes.map((_, i) => extent(series.map(se => se.values[i]), 0.1));
  axes.forEach((ax, i) => {
    plot.append(el('line', { x1: X(i), x2: X(i), y1: 0, y2: ih, class: 'pz-axis' }));
    plot.append(el('text', { class: 'pz-tick pz-tick--strong', x: X(i), y: -10, 'text-anchor': 'middle', text: ax }));
    plot.append(el('text', { class: 'pz-tick', x: X(i), y: 8, 'text-anchor': 'middle', text: fmt(ranges[i][1], 0) }));
    plot.append(el('text', { class: 'pz-tick', x: X(i), y: ih + 16, 'text-anchor': 'middle', text: fmt(ranges[i][0], 0) }));
  });
  pairs.forEach(([se, si]) => {
    const pts = se.values.map((v, i) => {
      const [lo, hi] = ranges[i];
      const t = (v - lo) / (hi - lo || 1);
      return `${X(i)},${ih - t * ih}`;
    });
    plot.append(el('path', {
      d: `M${pts.join('L')}`, fill: 'none', stroke: color(se.color_index ?? si), 'stroke-width': 1.8, opacity: .7,
      style: `animation:pz-fade-in .6s both ${si * 80}ms`,
    }));
  });
  if (!o.opts?.noLegend) legend(o.host, allSeries, o.onToggleSeries);
}

export default drawParallel;
