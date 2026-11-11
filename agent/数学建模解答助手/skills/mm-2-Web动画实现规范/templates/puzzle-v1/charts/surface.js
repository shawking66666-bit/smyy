// puzzle-v1 · charts/surface.js
// 规则网格标量场的等距投影曲面
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, PALETTE, alpha, fmt } from './_kit.js';

export const meta = {
    id: "chart.surface",
    label: "等距曲面",
    family: "grid",
    summary: "标量场的立体起伏，强调高度直觉",
    req: ["nx", "ny", "values"],
    opt: { "x_label / y_label": "轴名", values: "行主序一维数组", z_label: "高度轴名" },
    limits: {
      nx: [4, 50],
      ny: [4, 50]
    },
    sizes: { sm: "网格密度下调", md: "默认", lg: "同 md", xl: "同 md" },
    interact: [],
    pitfalls: ["透视固定，不能真旋转", "nx·ny 超过 2500 时格子过密发黑", "静态投影，没有悬停读数：要读数改用等值线场"],
    example: {
      type: "chart.surface",
      caption: "等距曲面",
      nx: 6,
      ny: 6,
      z_label: "高度",
      x_label: "维度一",
      y_label: "维度二",
      values: [
        -2.5,
        1.5,
        3.5,
        3.5,
        1.5,
        -2.5,
        1.5,
        5.5,
        7.5,
        7.5,
        5.5,
        1.5,
        3.5,
        7.5,
        9.5,
        9.5,
        7.5,
        3.5,
        3.5,
        7.5,
        9.5,
        9.5,
        7.5,
        3.5,
        1.5,
        5.5,
        7.5,
        7.5,
        5.5,
        1.5,
        -2.5,
        1.5,
        3.5,
        3.5,
        1.5,
        -2.5
      ]
    }
  };

function drawSurface(g, o) {
  const s = o.spec;
  const vals = s.values || [];
  const nx = s.nx || Math.round(Math.sqrt(vals.length)) || 1;
  const ny = s.ny || Math.ceil(vals.length / nx);
  const flat = vals.filter(Number.isFinite);
  const lo = Math.min(...flat), hi = Math.max(...flat);
  const cx = o.w / 2, cy = o.h * 0.54;
  const sx = Math.min(o.w * 0.36, 240), sy = Math.min(o.h * 0.3, 130);
  const proj = (i, j, v) => {
    const u = i / (nx - 1 || 1) - 0.5, w = j / (ny - 1 || 1) - 0.5;
    const t = (v - lo) / (hi - lo || 1);
    return [cx + (u - w) * sx, cy + (u + w) * sy * 0.5 - t * sy * 1.1];
  };

  for (let j = ny - 1; j >= 0; j--) {
    for (let i = 0; i < nx - 1; i++) {
      const c = [vals[j * nx + i], vals[j * nx + i + 1], vals[(j + 1) * nx + i + 1], vals[(j + 1) * nx + i]];
      if (c.some(v => !Number.isFinite(v))) continue;
      const p = [proj(i, j, c[0]), proj(i + 1, j, c[1]), proj(i + 1, j + 1, c[2]), proj(i, j + 1, c[3])];
      const avg = c.reduce((a, b) => a + b, 0) / 4;
      const t = (avg - lo) / (hi - lo || 1);
      g.append(el('polygon', {
        points: p.map(q => q.join(',')).join(' '),
        fill: alpha(PALETTE[0], .1 + t * .62),
        stroke: '#0b2e36', 'stroke-width': .35, 'stroke-opacity': .2,
        style: `animation:pz-fade-in .5s both ${(j * 6 + i) * 10}ms`,
      }));
    }
  }
  if (s.x_label) g.append(el('text', { class: 'pz-tick', x: cx + sx * .58, y: cy + sy * 1.02, 'text-anchor': 'middle', text: s.x_label }));
  if (s.y_label) g.append(el('text', { class: 'pz-tick', x: cx - sx * .58, y: cy + sy * 1.02, 'text-anchor': 'middle', text: s.y_label }));
  g.append(el('text', {
    class: 'pz-tick', x: cx, y: 12, 'text-anchor': 'middle',
    text: `${s.z_label || 'z'}　${fmt(lo, 1)} → ${fmt(hi, 1)}`,
  }));
}

// ── 桑基 ───────────────────────────────────────────────

export default drawSurface;
