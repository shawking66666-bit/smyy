// puzzle-v1 · charts/boxplot.js
// 分组箱线，须自行传入五数概括
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, color, alpha, extent, frame, legend, readout, hoverRow, pickable } from './_kit.js';

export const meta = {
    id: "chart.boxplot",
    label: "箱线",
    family: "distribution",
    summary: "分组分布的中心、离散与离群点",
    req: ["series"],
    opt: { "series[].points[0]": "{min, q1, med, q3, max, outliers?} 五数概括，只读第一个", "series[].label": "分组名" },
    limits: {
      groups: [1, 12]
    },
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout", "pick-category"],
    pitfalls: ["须自行算好五数，组件不做统计", "outliers 是数值数组"],
    example: {
      type: "chart.boxplot",
      caption: "箱线",
      series: [
        {
          label: "组甲",
          points: [
            {
              min: 2,
              q1: 5,
              med: 8,
              q3: 12,
              max: 17,
              outliers: [21]
            }
          ]
        },
        {
          label: "组乙",
          points: [
            {
              min: 1,
              q1: 4,
              med: 6,
              q3: 9,
              max: 13,
              outliers: []
            }
          ]
        },
        {
          label: "组丙",
          points: [
            {
              min: 5,
              q1: 9,
              med: 13,
              q3: 16,
              max: 19,
              outliers: [2]
            }
          ]
        }
      ]
    }
  };

function drawBox(g, o) {
  const s = o.spec;
  const allGroups = s.series || [];
  let pairs = allGroups.map((gr, i) => [gr, i]).filter(([gr]) => gr.visible !== false);
  if (!pairs.length) pairs = allGroups.map((gr, i) => [gr, i]);
  const groups = pairs.map(([gr]) => gr);
  const all = groups.flatMap(gr => (gr.points || []).flatMap(p => [p.min, p.q1, p.med, p.q3, p.max, ...(p.outliers || [])]));
  const yD = extent(all, 0.08);
  const { plot, ys, iw } = frame(g, {
    w: o.w, h: o.h, size: o.size, xDomain: [0, groups.length], yDomain: yD,
    labels: groups.map((gr, i) => gr.label || `组${i + 1}`), bandMode: true, yLabel: s.y_label,
  });
  const band = iw / Math.max(1, groups.length);
  const bw = Math.min(42, band * 0.46);
  const ro = readout(o.host);
  pairs.forEach(([gr, gi], k) => {
    const p = (gr.points || [])[0] || {};
    const cx = band * (k + 0.5);
    const c = color(gr.color_index ?? gi);
    const grp = el('g', { style: `animation:pz-fade-in .5s both ${gi * 70}ms` });
    grp.append(el('line', { x1: cx, x2: cx, y1: ys(p.max), y2: ys(p.min), stroke: c, 'stroke-width': 1.4, opacity: .65 }));
    [-1, 1].forEach(side => {
      const y = side < 0 ? ys(p.max) : ys(p.min);
      grp.append(el('line', { x1: cx - bw / 3, x2: cx + bw / 3, y1: y, y2: y, stroke: c, 'stroke-width': 1.6 }));
    });
    const box = el('rect', {
      x: cx - bw / 2, y: ys(p.q3), width: bw, height: Math.max(2, ys(p.q1) - ys(p.q3)),
      rx: 3, fill: alpha(c, .2), stroke: c, 'stroke-width': 1.8,
    });
    grp.append(box);
    grp.append(el('line', { x1: cx - bw / 2, x2: cx + bw / 2, y1: ys(p.med), y2: ys(p.med), stroke: c, 'stroke-width': 2.6 }));
    (p.outliers || []).forEach(v => grp.append(el('circle', { cx, cy: ys(v), r: 2.6, fill: 'none', stroke: c, 'stroke-width': 1.3 })));
    box.addEventListener('pointerenter', ev => {
      const rc = o.svg.getBoundingClientRect();
      ro.show(hoverRow(gr.label || `组${gi + 1}`, [
        [c, `中位 ${p.med}`],
        [c, `四分位 ${p.q1} – ${p.q3}`],
        [c, `极值 ${p.min} – ${p.max}`],
        p.outliers?.length ? [c, `离群 ${p.outliers.join(' / ')}`] : null,
      ]), ev.clientX - rc.left, ev.clientY - rc.top);
    });
    box.addEventListener('pointerleave', () => ro.hide());
    plot.append(pickable(grp, o, { kind: 'category', index: gi, label: gr.label || `组${gi + 1}` }));
  });
  if (!o.opts?.noLegend) legend(o.host, allGroups, o.onToggleSeries);
}

export default drawBox;
