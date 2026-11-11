// puzzle-v1 · charts/radar.js
// 多轴闭合多边形，适合能力/维度对比
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, color, alpha, extent, legend, readout, hoverRow } from './_kit.js';

export const meta = {
    id: "chart.radar",
    label: "雷达",
    family: "series",
    summary: "多维度能力的形状对比",
    req: ["axes", "series"],
    opt: { axes: "[string]，3–10 个维度", "series[].values": "数值数组，长度必须等于 axes" },
    limits: {
      series: [1, 4],
      axes: [3, 10]
    },
    sizes: { sm: "轴标签超 5 字截断", md: "完整", lg: "同 md", xl: "同 md" },
    interact: ["hover-readout", "legend-toggle"],
    pitfalls: ["values 长度必须等于 axes", "维度多于 8 时轴标签开始拥挤"],
    example: {
      type: "chart.radar",
      caption: "雷达",
      axes: ["维度一", "维度二", "维度三", "维度四", "维度五"],
      series: [
        {
          label: "方案甲",
          values: [8, 6, 9, 5, 7]
        },
        {
          label: "方案乙",
          values: [5, 8, 6, 8, 4]
        }
      ]
    }
  };

function drawRadar(g, o) {
  const s = o.spec;
  const axes = s.axes || [];
  const allSeries = s.series || [];
  let pairs = allSeries.map((se, i) => [se, i]).filter(([se]) => se.visible !== false);
  if (!pairs.length) pairs = allSeries.map((se, i) => [se, i]);
  const series = pairs.map(([se]) => se);
  const cx = o.w / 2, cy = o.h / 2 + 2;
  const R = Math.min(o.w, o.h) * 0.35;
  const yD = extent(series.flatMap(se => se.values), 0.05);
  const ang = i => (Math.PI * 2 * i) / Math.max(1, axes.length) - Math.PI / 2;
  const rings = o.size === 'sm' ? 3 : 4;

  for (let r = 1; r <= rings; r++) {
    g.append(el('polygon', {
      points: axes.map((_, i) => `${cx + Math.cos(ang(i)) * R * (r / rings)},${cy + Math.sin(ang(i)) * R * (r / rings)}`).join(' '),
      fill: 'none', class: 'pz-grid',
    }));
  }
  axes.forEach((ax, i) => {
    g.append(el('line', { x1: cx, y1: cy, x2: cx + Math.cos(ang(i)) * R, y2: cy + Math.sin(ang(i)) * R, class: 'pz-axis' }));
    const lx = cx + Math.cos(ang(i)) * (R + 15), ly = cy + Math.sin(ang(i)) * (R + 15);
    g.append(el('text', {
      class: 'pz-tick', x: lx, y: ly + 3.5,
      'text-anchor': Math.abs(lx - cx) < 6 ? 'middle' : lx > cx ? 'start' : 'end',
      text: ax.length > 6 && o.size === 'sm' ? ax.slice(0, 5) + '…' : ax,
    }));
  });
  const ro = readout(o.host);
  pairs.forEach(([se, si]) => {
    const t = v => Math.max(.04, (v - yD[0]) / (yD[1] - yD[0] || 1));
    const c = color(se.color_index ?? si);
    g.append(el('polygon', {
      points: se.values.map((v, i) => `${cx + Math.cos(ang(i)) * R * t(v)},${cy + Math.sin(ang(i)) * R * t(v)}`).join(' '),
      fill: alpha(c, .18), stroke: c, 'stroke-width': 2,
      style: `animation:pz-fade-in .7s var(--ease) both ${si * 110}ms`,
    }));
    se.values.forEach((v, i) => {
      const dot = el('circle', {
        cx: cx + Math.cos(ang(i)) * R * t(v), cy: cy + Math.sin(ang(i)) * R * t(v),
        r: 3, fill: '#fff', stroke: c, 'stroke-width': 2,
      });
      dot.addEventListener('pointerenter', ev => {
        const rc = o.svg.getBoundingClientRect();
        ro.show(hoverRow(axes[i] || `维度${i + 1}`,
          [[c, `${se.label ?? '序列' + (si + 1)}　${v}`]]), ev.clientX - rc.left, ev.clientY - rc.top);
        dot.setAttribute('r', 4.6);
      });
      dot.addEventListener('pointerleave', () => { ro.hide(); dot.setAttribute('r', 3); });
      g.append(dot);
    });
  });
  if (!o.opts?.noLegend) legend(o.host, allSeries, o.onToggleSeries);
}

// ── 热力矩阵 ───────────────────────────────────────────

export default drawRadar;
