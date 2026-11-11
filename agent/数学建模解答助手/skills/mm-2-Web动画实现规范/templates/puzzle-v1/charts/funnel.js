// puzzle-v1 · charts/funnel.js
// 逐级收窄的转化阶梯
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, color, alpha, fmt, readout, hoverRow } from './_kit.js';

export const meta = {
    id: "chart.funnel",
    label: "漏斗",
    family: "stage",
    summary: "逐级收窄的转化与流失",
    req: ["steps"],
    opt: { "steps[].label": "阶段名", "steps[].value": "该阶段量，须递减" },
    limits: {
      steps: [2, 8]
    },
    sizes: { sm: "标签字号下调", md: "完整", lg: "同 md", xl: "同 md" },
    interact: ["hover-readout"],
    pitfalls: ["value 不递减时漏斗形状会外扩", "超过 8 段改用横向条形"],
    example: {
      type: "chart.funnel",
      caption: "漏斗",
      steps: [
        { label: "起点", value: 100 },
        { label: "通过一", value: 72 },
        { label: "通过二", value: 48 },
        { label: "通过三", value: 26 }
      ]
    }
  };

function drawFunnel(g, o) {
  const s = o.spec;
  const steps = (s.steps || []).filter(st => Number.isFinite(st.value));
  const top = Math.max(...steps.map(st => st.value), 1);
  const cx = o.w / 2;
  const rowH = Math.min(60, (o.h - 10) / Math.max(1, steps.length));
  const fullW = o.w * 0.72;
  // 步骤不足一屏时整块居中，避免顶部堆积、底部大片空白
  const offsetY = Math.max(6, (o.h - rowH * steps.length) / 2);
  const ro = readout(o.host);

  steps.forEach((st, i) => {
    const wTop = (fullW * st.value) / top;
    const nxt = steps[i + 1];
    const wBot = nxt ? (fullW * nxt.value) / top : wTop * 0.88;
    const y0 = offsetY + i * rowH;
    const c = color(st.tone ?? i);
    const poly = el('polygon', {
      points: [
        [cx - wTop / 2, y0], [cx + wTop / 2, y0],
        [cx + wBot / 2, y0 + rowH - 4], [cx - wBot / 2, y0 + rowH - 4],
      ].map(p => p.join(',')).join(' '),
      fill: alpha(c, .66), class: 'pz-mark',
      style: `animation:pz-pop .55s var(--ease) both ${i * 65}ms`,
    });
    poly.addEventListener('pointerenter', ev => {
      const rc = o.svg.getBoundingClientRect();
      ro.show(hoverRow(st.label, [
        [c, `${fmt(st.value)}　${((st.value / top) * 100).toFixed(1)}%`],
        nxt ? [c, `流失 ${((1 - nxt.value / st.value) * 100).toFixed(1)}%`] : null,
      ]), ev.clientX - rc.left, ev.clientY - rc.top);
    });
    poly.addEventListener('pointerleave', () => ro.hide());
    g.append(poly);
    g.append(el('text', {
      x: cx, y: y0 + rowH / 2 - 1, 'text-anchor': 'middle', fill: '#fff',
      'font-size': 11.5, 'font-weight': 620, text: `${st.label}　${fmt(st.value)}`,
    }));
  });
}

// ── 仪表 ───────────────────────────────────────────────

export default drawFunnel;
