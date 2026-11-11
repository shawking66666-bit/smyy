// puzzle-v1 · charts/scatterFit.js
// 上主图散点+拟合线，下残差条，两图共用横轴
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, color, alpha, extent, frame, readout, hoverRow, pickable } from './_kit.js';

export const meta = {
    id: "chart.scatterFit",
    label: "散点+拟合+残差",
    family: "series",
    summary: "展示拟合质量，残差分布是否随机",
    req: ["series", "fit", "residuals"],
    opt: { "x_label / y_label": "轴名", "series[].points": "[{x, y}]", fit: "{k, b} 必填，主图虚线", residuals: "[{x, y}]，残差图与主图共用横轴" },
    limits: {
      series: [1, 2],
      points: [4, 120]
    },
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout", "pick-point"],
    pitfalls: ["缺少 residuals 时只画主图，下方留白", "残差 x 应落在主图 x 范围内，否则横轴被拉宽"],
    example: {
      type: "chart.scatterFit",
      caption: "散点+拟合+残差",
      x_label: "输入",
      y_label: "输出",
      fit: { k: 2.4, b: 1.2 },
      series: [
        {
          label: "观测",
          points: [
            { x: 1, y: 3.6 },
            { x: 2, y: 6.1 },
            { x: 3, y: 8.4 },
            { x: 4, y: 10.9 },
            { x: 5, y: 13.1 },
            { x: 6, y: 15.6 },
            { x: 7, y: 17.9 },
            { x: 8, y: 20.4 }
          ]
        }
      ],
      residuals: [
        { x: 1, y: 0 },
        { x: 2, y: 0.1 },
        { x: 3, y: -0.4 },
        { x: 4, y: 0.1 },
        { x: 5, y: -0.7 },
        { x: 6, y: 0 },
        { x: 7, y: -0.7 },
        { x: 8, y: -0.6 }
      ]
    }
  };

function drawScatterFit(g, o) {
  const s = o.spec;
  const mainH = Math.round(o.h * 0.68);
  const top = el('g');
  const bot = el('g', { transform: `translate(0,${mainH + 12})` });
  g.append(top, bot);
  drawScatterInline(top, { ...o, h: mainH }, s);
  if (!s.residuals?.length) return;
  const rs = s.residuals;
  // x 域取主图观测点范围，残差图与主图共用同一横轴
  const xD = extent((s.series || []).flatMap(se => se.points.map(p => p.x)), 0.06);
  const yD = extent(rs.map(r => r.y), 0.25);
  const f = frame(bot, {
    w: o.w, h: o.h - mainH - 12, size: 'sm', xDomain: xD, yDomain: yD, yLabel: '残差',
    // 左右留白与刻度数与主图一致，两组 x 刻度才能上下对齐
    pad: { l: o.size === 'sm' ? 36 : 48, r: o.size === 'sm' ? 12 : 18, t: 14, b: 26 },
    xTicks: o.size === 'sm' ? 3 : 5,
  });
  const zero = f.ys(0);
  f.plot.append(el('line', { class: 'pz-axis', x1: 0, x2: f.iw, y1: zero, y2: zero }));
  rs.forEach((r, i) => {
    f.plot.append(el('line', {
      x1: f.xs(r.x), x2: f.xs(r.x), y1: zero, y2: f.ys(r.y), stroke: color(1), 'stroke-width': 1, opacity: .35,
      style: `animation:pz-fade-in .3s both ${400 + i * 8}ms`,
    }));
    f.plot.append(el('circle', {
      cx: f.xs(r.x), cy: f.ys(r.y), r: 2.6, fill: color(1),
      style: `animation:pz-pop .3s both ${400 + i * 8}ms`,
    }));
  });
}

// 主图：只画散点与拟合虚线，不带图例（残差图已占下半区）；悬停读数与点选在这里接
function drawScatterInline(g, o, s) {
  const series = s.series || [];
  const all = series.flatMap(se => se.points);
  const xD = extent(all.map(p => p.x), 0.06);
  const yD = extent(all.map(p => p.y), 0.1);
  const { plot, xs, ys } = frame(g, { w: o.w, h: o.h, size: o.size, xDomain: xD, yDomain: yD, xLabel: s.x_label, yLabel: s.y_label });
  const ro = readout(o.host);
  series.forEach((se, si) => {
    const c = color(se.color_index ?? si);
    se.points.forEach((p, pi) => {
      const r = o.size === 'sm' ? 3 : 3.8;
      const dot = el('circle', {
        cx: xs(p.x), cy: ys(p.y), r,
        fill: alpha(c, .8), stroke: c, 'stroke-width': 1.2,
        style: `animation:pz-pop .45s var(--ease) both ${pi * 8}ms`,
      });
      dot.addEventListener('pointerenter', ev => {
        const rc = o.svg.getBoundingClientRect();
        // 残差 = 观测 - 拟合，按 fit 现算，避免与 residuals 数组不同步
        const res = s.fit ? p.y - (s.fit.k * p.x + s.fit.b) : null;
        ro.show(hoverRow(p.label || null, [
          [c, `${s.x_label || 'x'} ${fmt(p.x)}`],
          [c, `${s.y_label || 'y'} ${fmt(p.y)}`],
          res == null ? null : [c, `残差 ${fmt(res)}`],
        ]), ev.clientX - rc.left, ev.clientY - rc.top);
        dot.setAttribute('r', r + 2);
      });
      dot.addEventListener('pointerleave', () => { ro.hide(); dot.setAttribute('r', r); });
      plot.append(pickable(dot, o, { kind: 'point', index: pi, label: p.label, value: p.x, x: p.x, y: p.y }));
    });
  });
  if (s.fit) {
    const { k, b } = s.fit;
    plot.append(el('path', {
      d: `M${xs(xD[0])},${ys(k * xD[0] + b)}L${xs(xD[1])},${ys(k * xD[1] + b)}`,
      stroke: '#0b6e68', 'stroke-width': 2, 'stroke-dasharray': '6 5', fill: 'none',
      style: 'animation:pz-fade-in .5s both .4s',
    }));
  }
}

export default drawScatterFit;
