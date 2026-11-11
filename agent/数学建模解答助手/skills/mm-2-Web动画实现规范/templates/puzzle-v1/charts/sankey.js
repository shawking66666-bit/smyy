// puzzle-v1 · charts/sankey.js
// 分层节点与流量带，宽窄表示量级
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, color, fmt, readout, hoverRow, pickable } from './_kit.js';

export const meta = {
    id: "chart.sankey",
    label: "桑基",
    family: "flow",
    summary: "流量在层级间的分流与汇聚",
    req: ["nodes", "links"],
    opt: {
      "nodes[].id": "唯一键",
      "nodes[].label": "显示名",
      "nodes[].layer": "层级序号，0 起",
      "links[].from / to": "node id",
      "links[].value": "流量，决定带宽",
      layers: "总层数，默认 3"
    },
    limits: {
      nodes: [2, 40],
      links: [1, 80]
    },
    sizes: { sm: "节点标签省略", md: "标签在节点外侧", lg: "同 md", xl: "同 md" },
    interact: ["hover-path", "hover-readout", "pick-node"],
    pitfalls: ["from/to 必须是已声明的 node id", "中间层标签会压在流带上，已加白描边"],
    example: {
      type: "chart.sankey",
      caption: "桑基",
      layers: 3,
      nodes: [
        { id: "a", label: "来源", layer: 0 },
        { id: "b", label: "去向一", layer: 1 },
        { id: "c", label: "去向二", layer: 1 },
        { id: "d", label: "去向三", layer: 1 },
        { id: "e", label: "汇总一", layer: 2 },
        { id: "f", label: "汇总二", layer: 2 }
      ],
      links: [
        { from: "a", to: "b", value: 12 },
        { from: "a", to: "c", value: 8 },
        { from: "a", to: "d", value: 5 },
        { from: "b", to: "e", value: 9 },
        { from: "c", to: "e", value: 5 },
        { from: "c", to: "f", value: 3 },
        { from: "d", to: "f", value: 5 }
      ]
    }
  };

function drawSankey(g, o) {
  const s = o.spec;
  const nodes = s.nodes || [], links = s.links || [];
  const layers = s.layers || Math.max(...nodes.map(n => n.layer ?? 0)) + 1;
  const nw = 13;
  const pl = 12, pr = 12, pt = 12, pb = 12;
  const iw = Math.max(10, o.w - pl - pr - nw);
  const ih = Math.max(10, o.h - pt - pb);
  const cols = Array.from({ length: layers }, () => []);
  nodes.forEach(n => cols[Math.min(layers - 1, n.layer ?? 0)].push(n));

  // 节点高度按 max(入总和, 出总和)：把入出相加会让中间节点虚高一倍
  const val = new Map(nodes.map(n => [n.id, 0]));
  const inV = new Map(), outV = new Map();
  links.forEach(l => {
    outV.set(l.from, (outV.get(l.from) || 0) + l.value);
    inV.set(l.to, (inV.get(l.to) || 0) + l.value);
  });
  nodes.forEach(n => val.set(n.id, Math.max(inV.get(n.id) || 0, outV.get(n.id) || 0)));
  const maxSum = Math.max(...cols.map(c => c.reduce((a, n) => a + (val.get(n.id) || 1), 0)), 1);
  // 统一比例尺：最拥挤的那一列刚好填满可用高度，流量与节点同尺，流带才不会压住节点
  const gap = 10;
  const maxCount = Math.max(...cols.map(c => c.length), 1);
  const scaleH = ih - gap * Math.max(0, maxCount - 1);
  const pos = new Map();
  cols.forEach((cs, li) => {
    const totalH = cs.reduce((a, n) => a + Math.max(6, (scaleH * (val.get(n.id) || 1)) / maxSum), 0)
      + gap * Math.max(0, cs.length - 1);
    let y = pt + Math.max(0, (ih - totalH) / 2);
    cs.forEach(n => {
      const hh = Math.max(6, (scaleH * (val.get(n.id) || 1)) / maxSum);
      const x = pl + (iw * li) / Math.max(1, layers - 1);
      pos.set(n.id, { x, y, h: hh });
      y += hh + gap;
    });
  });

  // 入流与出流各排各的：同一节点共用一份游标，会让中间节点的出流从入流累计之后开始、冲出节点底边
  const outCur = new Map(), inCur = new Map();
  const ro = readout(o.host);
  links.forEach((l, li) => {
    const a = pos.get(l.from), b = pos.get(l.to);
    if (!a || !b) return;
    const th = Math.max(1.6, (l.value / maxSum) * scaleH);
    const y0 = a.y + (outCur.get(l.from) || 0) + th / 2;
    outCur.set(l.from, (outCur.get(l.from) || 0) + th);
    const y1 = b.y + (inCur.get(l.to) || 0) + th / 2;
    inCur.set(l.to, (inCur.get(l.to) || 0) + th);
    const mx = (a.x + b.x) / 2;
    const d = `M${a.x + nw},${y0}C${mx},${y0} ${mx},${y1} ${b.x},${y1}`;
    const c = color(nodes.findIndex(n => n.id === l.from));
    g.append(el('path', {
      class: 'pz-link', d, stroke: c, 'stroke-width': th, opacity: .32,
      style: `animation:pz-fade-in .6s both ${li * 28}ms`,
    }));
    // 细流带不好命中，叠一条透明粗线专门接指针
    const hit = el('path', { d, stroke: 'transparent', 'stroke-width': Math.max(12, th), fill: 'none' });
    hit.addEventListener('pointerenter', ev => {
      const rc = o.svg.getBoundingClientRect();
      const from = nodes.find(n => n.id === l.from), to = nodes.find(n => n.id === l.to);
      ro.show(hoverRow(`${from?.label ?? l.from} → ${to?.label ?? l.to}`,
        [[c, fmt(l.value) + (s.unit || '')]]), ev.clientX - rc.left, ev.clientY - rc.top);
    });
    hit.addEventListener('pointerleave', () => ro.hide());
    g.append(hit);
  });

  pos.forEach(({ x, y, h: hh }, id) => {
    const n = nodes.find(nd => nd.id === id);
    const c = color(n?.tone ?? [...pos.keys()].indexOf(id));
    const rect = el('rect', { x, y, width: nw, height: hh, rx: 3, fill: c });
    rect.addEventListener('pointerenter', ev => {
      const rc = o.svg.getBoundingClientRect();
      ro.show(hoverRow(n?.label ?? id, [
        [c, `入 ${fmt(inV.get(id) || 0)}`],
        [c, `出 ${fmt(outV.get(id) || 0)}`],
      ]), ev.clientX - rc.left, ev.clientY - rc.top);
    });
    rect.addEventListener('pointerleave', () => ro.hide());
    g.append(pickable(rect, o, { kind: 'node', index: [...pos.keys()].indexOf(id), label: n?.label ?? id, value: id }));
    if (o.size !== 'xs') {
      const left = x < o.w / 2;
      g.append(el('text', {
        class: 'pz-tick', x: left ? x + nw + 5 : x - 5, y: y + hh / 2 + 3.5,
        'text-anchor': left ? 'start' : 'end', text: n?.label ?? id,
        // 白色描边保证标签压在流带上仍可读
        style: 'paint-order:stroke;stroke:#fff;stroke-width:3px;stroke-linejoin:round',
      }));
    }
  });
}

// ── 网络关系 ───────────────────────────────────────────

export default drawSankey;
