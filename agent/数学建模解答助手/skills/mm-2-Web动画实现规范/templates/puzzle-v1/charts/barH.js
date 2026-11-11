// puzzle-v1 · charts/barH.js
// 水平条形，按值降序或保持原序，右端带数值标签
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, color, alpha, fmt, readout, growBar, hoverRow } from './_kit.js';

export const meta = {
    id: "chart.barH",
    label: "条形排行",
    family: "category",
    summary: "名称较长的排行，横向读更省空间",
    req: ["categories", "series"],
    opt: { "series[0].values": "只读第一条序列，其余忽略", sort: "false 可保持传入顺序，默认按值降序", y_unit: "数值后缀" },
    limits: {
      series: [1, 1],
      categories: [2, 14]
    },
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout"],
    pitfalls: ["只用第一条 series", "类别超过 14 项会压到行高下限，标签开始拥挤"],
    example: {
      type: "chart.barH",
      caption: "条形排行",
      categories: ["项甲", "项乙", "项丙", "项丁", "项戊", "项己"],
      series: [
        {
          label: "读数",
          values: [26, 21, 17, 12, 8, 4]
        }
      ]
    }
  };

function drawBarH(g, o) {
  const s = o.spec;
  const se = (s.series || [])[0] || { values: [] };
  let items = (s.categories || []).map((c, i) => ({ label: c, v: se.values[i] || 0 }));
  if (s.sort !== false) items = items.slice().sort((a, b) => b.v - a.v);
  const maxV = Math.max(...items.map(i => Math.abs(i.v)), 1);
  const lw = Math.min(o.w * 0.3, Math.max(46, o.size === 'sm' ? 54 : 82));
  const rowH = Math.min(34, (o.h - 12) / Math.max(1, items.length));
  // 条目不足一屏时整块垂直居中，避免顶部堆叠、底部大片空白
  const offsetY = Math.max(6, (o.h - rowH * items.length) / 2);
  const plot = el('g', { transform: `translate(0,${offsetY})` });
  g.append(plot);
  const ro = readout(o.host);
  const barMax = o.w - lw - 46;

  items.forEach((it, i) => {
    const y = i * rowH;
    const c = color(se.color_index ?? 0);
    plot.append(el('text', { class: 'pz-tick', x: lw - 8, y: y + rowH / 2 + 3.5, 'text-anchor': 'end', text: it.label }));
    const bw = Math.max(2, (barMax * Math.abs(it.v)) / maxV);
    const rect = el('rect', {
      class: 'pz-bar--h', x: lw, y: y + rowH * 0.24, width: bw, height: Math.max(4, rowH * 0.5),
      rx: 3, fill: alpha(c, .85),
    });
    growBar(rect, i * 55, true);
    rect.addEventListener('pointerenter', ev => {
      const rc = o.svg.getBoundingClientRect();
      ro.show(hoverRow(it.label, [[c, `${fmt(it.v)}${s.y_unit || ''}`]]), ev.clientX - rc.left, ev.clientY - rc.top);
      rect.style.fill = c;
    });
    rect.addEventListener('pointerleave', () => { ro.hide(); rect.style.fill = alpha(c, .85); });
    plot.append(rect);
    plot.append(el('text', { class: 'pz-tick pz-tick--strong', x: lw + bw + 6, y: y + rowH / 2 + 3.5, text: fmt(it.v) }));
  });
}

export default drawBarH;
