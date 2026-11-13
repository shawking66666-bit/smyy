// puzzle-v1 · charts/network.js
// 节点连线关系图，节点半径按连接数
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, PALETTE, color, alpha, extent, scaleLinear, readout, hoverRow, pickable } from './_kit.js';

export const meta = {
    id: "chart.network",
    label: "网络关系",
    family: "graph",
    summary: "谁和谁相连、谁是枢纽",
    req: ["nodes", "links"],
    opt: {
      "nodes[].id / label": "唯一键与显示名",
      "nodes[].x / y": "可选坐标，缺省按序自动排布",
      "nodes[].group": "数字色板索引或文字分组",
      directed: "设为 true 时按 from → to 显示箭头",
      "links[].weight": "连线粗细，默认 1",
      "mark.nodes / mark.links": "高亮节点 ID 数组与 {from,to} 有向连线数组"
    },
    limits: {
      nodes: [2, 40],
      links: [1, 80]
    },
    sizes: { sm: "节点标签省略", md: "标签在节点下方", lg: "同 md", xl: "同 md" },
    interact: ["hover-readout", "hover-path", "pick-node"],
    pitfalls: ["缺省布局是简单网格，节点多时会重叠，建议自己给 x/y"],
    example: {
      type: "chart.network",
      caption: "网络关系",
      nodes: [
        { id: "n1", label: "节点一", x: 0.1, y: 0.5 },
        { id: "n2", label: "节点二", x: 0.4, y: 0.1 },
        { id: "n3", label: "节点三", x: 0.4, y: 0.9 },
        { id: "n4", label: "节点四", x: 0.7, y: 0.3 },
        { id: "n5", label: "节点五", x: 0.7, y: 0.7 },
        { id: "n6", label: "节点六", x: 0.95, y: 0.5 }
      ],
      links: [
        { from: "n1", to: "n2", weight: 2 },
        { from: "n1", to: "n3", weight: 2 },
        { from: "n2", to: "n4", weight: 1 },
        { from: "n2", to: "n5", weight: 1 },
        { from: "n3", to: "n4", weight: 1 },
        { from: "n3", to: "n5", weight: 1 },
        { from: "n4", to: "n6", weight: 2 },
        { from: "n5", to: "n6", weight: 2 }
      ]
    }
  };

let markerSequence = 0;

function drawNetwork(g, o) {
  const s = o.spec;
  const nodes = (s.nodes || []).map((n, i) => ({
    ...n,
    x: n.x ?? ((i * 137) % 300) / 300,
    y: n.y ?? ((i * 219) % 300) / 300,
  }));
  const links = s.links || [];
  const byId = new Map(nodes.map(n => [n.id, n]));
  const xD = extent(nodes.map(n => n.x), 0.16);
  const yD = extent(nodes.map(n => n.y), 0.16);
  const X = scaleLinear(xD[0], xD[1], 30, Math.max(40, o.w - 30));
  const Y = scaleLinear(yD[0], yD[1], Math.max(30, o.h - 26), 22);
  const deg = new Map();
  links.forEach(l => {
    deg.set(l.from, (deg.get(l.from) || 0) + 1);
    deg.set(l.to, (deg.get(l.to) || 0) + 1);
  });

  const maxDeg = Math.max(1, ...deg.values());
  const radius = id => 8 + Math.min(11, ((deg.get(id) || 0) / maxDeg) * 11);
  let markerId;
  if (s.directed) {
    markerId = `pz-network-arrow-${++markerSequence}`;
    const defs = el('defs');
    const marker = el('marker', { id: markerId, viewBox: '0 0 8 8', markerWidth: 8,
      markerHeight: 8, markerUnits: 'userSpaceOnUse', refX: 8, refY: 4, orient: 'auto' });
    marker.append(el('path', { d: 'M0 0 L8 4 L0 8 Z', fill: 'context-stroke' }));
    defs.append(marker);
    g.append(defs);
  }

  const ro = readout(o.host);
  const edgeElements = [];
  const nodeElements = [];
  links.forEach((l, i) => {
    const a = byId.get(l.from), b = byId.get(l.to);
    if (!a || !b) return;
    const w = 1 + Math.min(3, (l.weight || 1) * .55);
    const x1 = X(a.x), y1 = Y(a.y), x2 = X(b.x), y2 = Y(b.y);
    const distance = Math.hypot(x2 - x1, y2 - y1);
    const endOffset = markerId && distance ? Math.min(.5, (radius(b.id) + 2) / distance) : 0;
    const line = el('line', {
      class: 'pz-link', x1, y1, x2: x2 - (x2 - x1) * endOffset, y2: y2 - (y2 - y1) * endOffset,
      stroke: alpha(PALETTE[1], .42), 'stroke-width': w,
      style: `animation:pz-fade-in .5s both ${i * 26}ms`,
    });
    if (markerId) line.setAttribute('marker-end', `url(#${markerId})`);
    g.append(line);
    edgeElements.push({ link: l, line });
    // 细线不好命中，叠一条透明粗线接指针（它在最上层，所以监听都挂这里）
    const hit = el('line', {
      x1: X(a.x), y1: Y(a.y), x2: X(b.x), y2: Y(b.y),
      stroke: 'transparent', 'stroke-width': Math.max(12, w),
    });
    hit.addEventListener('pointerenter', ev => {
      const rc = o.svg.getBoundingClientRect();
      line.setAttribute('stroke', alpha(PALETTE[1], .85));
      ro.show(hoverRow(null, [[PALETTE[1], `${a.label ?? a.id} → ${b.label ?? b.id}　权重 ${l.weight ?? 1}`]]),
        ev.clientX - rc.left, ev.clientY - rc.top);
    });
    hit.addEventListener('pointerleave', () => {
      ro.hide();
      line.setAttribute('stroke', alpha(PALETTE[1], line.dataset.active === 'true' ? .95 : .42));
    });
    g.append(hit);
  });

  const groups = new Map();
  nodes.forEach((n, i) => {
    if (typeof n.group === 'string' && !groups.has(n.group)) groups.set(n.group, i);
    const c = color(groups.get(n.group) ?? (Number.isInteger(n.group) ? n.group : i));
    const r = radius(n.id);
    const grp = el('g', { class: 'pz-node', style: `animation:pz-pop .5s var(--ease) both ${160 + i * 34}ms` });
    grp.append(el('circle', { cx: X(n.x), cy: Y(n.y), r, fill: alpha(c, .85), stroke: '#fff', 'stroke-width': 2 }));
    if (o.size !== 'xs' && (nodes.length <= 12 || (deg.get(n.id) || 0) > 1)) {
      grp.append(el('text', { x: X(n.x), y: Y(n.y) + r + 11, 'text-anchor': 'middle', class: 'pz-tick', text: n.label ?? n.id }));
    }
    grp.addEventListener('pointerenter', ev => {
      const rc = o.svg.getBoundingClientRect();
      ro.show(hoverRow(n.label ?? n.id, [[c, `连接数 ${deg.get(n.id) || 0}`]]), ev.clientX - rc.left, ev.clientY - rc.top);
    });
    grp.addEventListener('pointerleave', () => ro.hide());
    g.append(pickable(grp, o, { kind: 'node', index: i, label: n.label ?? n.id, value: n.id }));
    nodeElements.push({ id: n.id, circle: grp.firstElementChild });
  });
  o.provideMark?.(mark => {
    const selected = new Set(mark?.nodes || []);
    const edges = mark?.links || [];
    for (const { id, circle } of nodeElements) {
      circle.dataset.active = String(selected.has(id));
      circle.setAttribute('stroke', selected.has(id) ? color(1) : '#fff');
    }
    for (const { link, line } of edgeElements) {
      const active = edges.some(edge => edge.from === link.from && edge.to === link.to);
      line.dataset.active = String(active);
      line.setAttribute('stroke', alpha(PALETTE[1], active ? .95 : .42));
    }
  });
}

// ── 矩形树 ─────────────────────────────────────────────

export default drawNetwork;
