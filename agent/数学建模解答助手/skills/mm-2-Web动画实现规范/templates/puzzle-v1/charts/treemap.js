// puzzle-v1 · charts/treemap.js
// 面积占比矩形切分，适合层级构成
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, color, alpha, fmt, readout, hoverRow } from './_kit.js';

export const meta = {
    id: "chart.treemap",
    label: "矩形树",
    family: "hierarchy",
    summary: "构成占比，面积即份额",
    req: ["children"],
    opt: { "children[].label": "显示名", "children[].value": "决定面积" },
    limits: {
      items: [2, 60]
    },
    sizes: { sm: "只显示名称", md: "名称+数值", lg: "同 md", xl: "同 md" },
    interact: ["hover-readout"],
    pitfalls: ["值必须正数，0 或负值无法切分", "过小的块放不下标签，会自动省略"],
    example: {
      type: "chart.treemap",
      caption: "矩形树",
      children: [
        { label: "项一", value: 26 },
        { label: "项二", value: 21 },
        { label: "项三", value: 17 },
        { label: "项四", value: 12 },
        { label: "项五", value: 8 },
        { label: "项六", value: 4 }
      ]
    }
  };

function drawTreemap(g, o) {
  const s = o.spec;
  const kids = (s.children || []).slice().sort((a, b) => b.value - a.value);
  const total = kids.reduce((a, b) => a + b.value, 0) || 1;
  const W = o.w, H = o.h;

  const place = (items, x, y, w, h, sum) => {
    if (!items.length) return [];
    if (items.length === 1) return [{ ...items[0], x, y, w, h }];
    let acc = 0, i = 0;
    while (i < items.length - 1 && acc + items[i].value / sum < 0.6) { acc += items[i].value / sum; i++; }
    const k = Math.max(1, i);
    const a = items.slice(0, k), b = items.slice(k);
    const as = a.reduce((t, q) => t + q.value, 0);
    const fr = as / sum;
    return w >= h
      ? [...place(a, x, y, w * fr, h, as), ...place(b, x + w * fr, y, w * (1 - fr), h, sum - as)]
      : [...place(a, x, y, w, h * fr, as), ...place(b, x, y + h * fr, w, h * (1 - fr), sum - as)];
  };

  const cells = place(kids, 0, 0, W, H, total);
  const ro = readout(o.host);
  cells.forEach((c, i) => {
    const cc = color(c.tone ?? i);
    const grp = el('g', { style: `animation:pz-pop .5s var(--ease) both ${i * 50}ms` });
    const rect = el('rect', {
      x: c.x + 1.5, y: c.y + 1.5, width: Math.max(0, c.w - 3), height: Math.max(0, c.h - 3),
      rx: 5, fill: alpha(cc, .28 + (c.value / total) * .5), stroke: 'rgba(255,255,255,.6)', 'stroke-width': 1.5,
    });
    rect.addEventListener('pointerenter', ev => {
      const rc = o.svg.getBoundingClientRect();
      ro.show(hoverRow(c.label, [[cc, `${fmt(c.value)}　${((c.value / total) * 100).toFixed(1)}%`]]), ev.clientX - rc.left, ev.clientY - rc.top);
    });
    rect.addEventListener('pointerleave', () => ro.hide());
    grp.append(rect);
    if (c.w > 54 && c.h > 26) {
      grp.append(el('text', { x: c.x + 8, y: c.y + 18, class: 'pz-tick pz-tick--strong', text: c.label }));
      if (c.h > 44) grp.append(el('text', { x: c.x + 8, y: c.y + 32, class: 'pz-tick', text: fmt(c.value) }));
    }
    g.append(grp);
  });
}

// ── 漏斗 ───────────────────────────────────────────────

export default drawTreemap;
