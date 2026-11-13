// puzzle-v1 · charts/_family.js — 参数化图型工厂
// 一个工厂产出多个变体（折线/面积/堆叠面积 共用 lineLike 等），
// 单文件组件只负责声明契约并调用工厂，避免同一段绘制逻辑复制三份。
//
// 两个贯穿约定：
// - 序列一律用「原始下标 si」算配色与动画延迟，过滤掉隐藏序列后颜色不会跳位。
// - 图元只有拼装器绑定了条件（o.bindPick）才装点击监听；图例开关走 o.onToggleSeries。

import { el, color, alpha, fmt, extent, frame, readout, reduceMotion, growBar, hoverRow, legend, pickable } from './_kit.js';

export const arc = (cx, cy, r0, r1, a0, a1) => {
  const p = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1);
  if (!r0) return `M${cx},${cy}L${x0},${y0}A${r1},${r1} 0 ${large} 1 ${x1},${y1}Z`;
  const [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0},${y0}A${r1},${r1} 0 ${large} 1 ${x1},${y1}L${x2},${y2}A${r0},${r0} 0 ${large} 0 ${x3},${y3}Z`;
};

export const pieLike = donut => (g, o) => {
  const s = o.spec;
  const items = (s.series?.[0]?.points || s.items || [])
    .map(p => ({ label: p.label, value: p.value ?? p.y }))
    .filter(p => Number.isFinite(p.value));
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const cx = o.w / 2, cy = o.h / 2 + (donut ? 0 : 2);
  const R = Math.min(o.w, o.h) * (donut ? 0.42 : 0.4);
  const r0 = donut ? R * 0.6 : 0;
  const ro = readout(o.host);
  let a = -Math.PI / 2;

  items.forEach((it, i) => {
    if (it.value <= 0) return;
    const share = it.value / total;
    const span = share * Math.PI * 2;
    const c = color(it.color_index ?? i);
    const path = el('path', {
      d: arc(cx, cy, r0, R, a, a + Math.max(0.004, span - 0.008)),
      fill: alpha(c, .88), class: 'pz-mark',
      style: `animation:pz-pop .6s var(--ease) both ${i * 70}ms;transform-origin:${cx}px ${cy}px`,
    });
    path.addEventListener('pointerenter', ev => {
      const rc = o.svg.getBoundingClientRect();
      ro.show(hoverRow(it.label, [[c, `${fmt(it.value)}　${(share * 100).toFixed(1)}%`]]),
        ev.clientX - rc.left, ev.clientY - rc.top);
      path.style.fill = c;
    });
    path.addEventListener('pointerleave', () => { ro.hide(); path.style.fill = alpha(c, .88); });
    g.append(pickable(path, o, { kind: 'slice', index: i, label: it.label, value: it.value }));

    const showIn = donut ? span > 0.4 && R > 60 : span > 0.3 && R > 52;
    if (showIn && o.size !== 'xs') {
      const mid = a + span / 2;
      const rLab = donut ? (R + r0) / 2 : R * 0.66;
      g.append(el('text', {
        x: cx + Math.cos(mid) * rLab, y: cy + Math.sin(mid) * rLab + 4,
        'text-anchor': 'middle', fill: '#fff', 'font-size': donut ? 10.5 : 11.5, 'font-weight': 620,
        text: `${(share * 100).toFixed(0)}%`,
      }));
    }
    a += span;
  });

  if (donut) {
    g.append(el('text', {
      x: cx, y: cy - 1, 'text-anchor': 'middle', fill: 'var(--ink)', 'font-size': 18, 'font-weight': 660,
      style: 'font-variant-numeric:tabular-nums',
      text: s.center != null ? fmt(s.center) : fmt(total),
    }));
    g.append(el('text', { x: cx, y: cy + 16, 'text-anchor': 'middle', class: 'pz-tick', text: s.center_label || '合计' }));
  }
};

// 横向游标：吸附到最近的一列，点一下即选中该列作为条件
export function bindCursor(o, { xsVals, cxOf, plot, iw, ih, series, spec }) {
  const ro = readout(o.host);
  const line = el('line', { class: 'pz-cursor-line', x1: 0, x2: 0, y1: 0, y2: ih });
  plot.append(line);
  const hit = el('rect', { x: 0, y: 0, width: iw, height: ih, fill: 'transparent' });
  plot.append(hit);

  const nearest = ({ clientX, clientY }) => {
    const rect = o.svg.getBoundingClientRect();
    const { x: px } = new DOMPoint(clientX, clientY).matrixTransform(plot.getScreenCTM().inverse());
    let idx = 0, best = Infinity;
    xsVals.forEach((v, i) => { const d = Math.abs(cxOf(v, i) - px); if (d < best) { best = d; idx = i; } });
    return { idx, rect };
  };

  const selectAt = xsVals.map((value, index) =>
    o.bindPick?.({ kind: 'point', index, value, label: fmt(value) }));
  hit.addEventListener('pointermove', ev => {
    const { idx, rect } = nearest(ev);
    hit.style.cursor = selectAt[idx] ? 'pointer' : '';
    line.setAttribute('x1', cxOf(xsVals[idx], idx));
    line.setAttribute('x2', cxOf(xsVals[idx], idx));
    o.svg.classList.add('pz-hot');
    ro.show(hoverRow(`${spec.x_label || 'x'} = ${fmt(xsVals[idx])}`,
      series.map(([se, si]) => [color(se.color_index ?? si), `${se.label ?? '序列' + (si + 1)}　${fmt(se.points[idx]?.y)}${spec.y_unit || ''}`])),
      ev.clientX - rect.left, ev.clientY - rect.top);
  });
  hit.addEventListener('pointerleave', () => { o.svg.classList.remove('pz-hot'); ro.hide(); });
  if (selectAt.some(Boolean)) {
    hit.addEventListener('click', ev => selectAt[nearest(ev).idx]?.());
  }
}

export function lineLike(mode) {
  return (g, o) => {
    const s = o.spec;
    const all = s.series || [];
    // pairs: [序列, 原始下标]，隐藏序列在这里滤掉，但下标不重排
    let pairs = all.map((se, i) => [se, i]).filter(([se]) => se.visible !== false);
    if (!pairs.length) pairs = all.map((se, i) => [se, i]);
    const series = pairs.map(([se]) => se);
    const stacked = mode === 'stack';
    let allY = [];
    if (stacked) {
      // 堆叠按序次求和，纵轴必须容纳累计值而不是单条序列
      const sums = new Map();
      series.forEach(se => se.points.forEach(p => sums.set(p.x, (sums.get(p.x) || 0) + p.y)));
      allY = [...sums.values(), 0];
    } else {
      series.forEach(se => se.points.forEach(p => {
        allY.push(p.y);
        if (p.lo != null) allY.push(p.lo);
        if (p.hi != null) allY.push(p.hi);
      }));
      // 面积类从 0 起填，纵轴要含 0 否则填充会越出绘图区
      if (mode === 'area') allY.push(0);
    }
    const yD = s.y_domain || extent(allY, stacked ? 0.04 : mode === 'area' ? 0.05 : 0.1);
    const xsVals = series[0]?.points.map(p => p.x) ?? [0, 1];
    const xD = [Math.min(...xsVals), Math.max(...xsVals)];
    const { plot, xs, ys, ih, iw } = frame(g, {
      w: o.w, h: o.h, size: o.size, xDomain: xD, yDomain: yD,
      xLabel: s.x_label, yLabel: s.y_label, tickCount: s.tick_count,
    });

    let base = new Map();
    pairs.forEach(([se, si]) => {
      const c = color(se.color_index ?? si);
      if (se.points.some(p => p.hi != null)) {
        const up = se.points.map(p => `${xs(p.x)},${ys(p.hi ?? p.y)}`);
        const dn = [...se.points].reverse().map(p => `${xs(p.x)},${ys(p.lo ?? p.y)}`);
        plot.append(el('path', { class: 'pz-band', d: `M${up.join('L')}L${dn.join('L')}Z`, fill: c }));
      }
      if (stacked) {
        const pts = se.points.map(p => {
          const y0 = base.get(p.x) ?? 0;
          const y1 = y0 + p.y;
          base.set(p.x, y1);
          return { ...p, y0, y1 };
        });
        const top = pts.map(p => `${xs(p.x)},${ys(p.y1)}`).join('L');
        const bot = [...pts].reverse().map(p => `${xs(p.x)},${ys(p.y0)}`).join('L');
        plot.append(el('path', { d: `M${top}L${bot}Z`, fill: alpha(c, .55) }));
      }
      const d = se.points.map((p, i) => `${i ? 'L' : 'M'}${xs(p.x)},${ys(p.y)}`).join('');
      const closed = mode !== 'line';
      const dFill = closed && !stacked
        ? `${d}L${xs(se.points.at(-1).x)},${ys(Math.max(0, yD[0]))}L${xs(se.points[0].x)},${ys(Math.max(0, yD[0]))}Z`
        : null;
      if (dFill) plot.append(el('path', { d: dFill, fill: alpha(c, .18), stroke: 'none', style: `animation:pz-fade-in .7s both ${si * 90}ms` }));
      const path = el('path', { class: 'pz-series-line', d, stroke: c });
      plot.append(path);
      // 生长动画只做增强：减少动效时跳过；结束时显式清除，任何情况下都不会把线藏起来
      const L = path.getTotalLength?.() || 0;
      if (L && !reduceMotion()) {
        const anim = path.animate(
          [{ strokeDasharray: `${L}`, strokeDashoffset: L }, { strokeDasharray: `${L}`, strokeDashoffset: 0 }],
          { duration: 900, delay: si * 100, easing: 'cubic-bezier(.22,.8,.3,1)' },
        );
        const clear = () => {
          try { anim.cancel(); } catch { /* 已结束 */ }
          path.style.strokeDasharray = 'none';
          path.style.strokeDashoffset = '0';
        };
        anim.onfinish = clear;
        setTimeout(clear, 980 + si * 100);
      }
      if (se.points.length <= 26 || o.size === 'lg' || o.size === 'xl') {
        se.points.forEach((p, pi) => {
          const dot = el('circle', {
            class: 'pz-dot', cx: xs(p.x), cy: ys(p.y), r: 2.8,
            fill: '#fff', stroke: c, 'stroke-width': 2, opacity: 0,
            style: `animation:pz-fade-in .3s both ${650 + pi * 14}ms`,
          });
          plot.append(dot);
        });
      }
    });

    // ── 选中层：数据层之上的一层，条件切换时只挪这一层 ──
    // 位置全部用 transform 表达，位移才有过渡；直接改 x1/cx 在部分环境里是瞬间跳变。
    let layer, guides, cursor, highlight;
    const drawMark = mark => {
      if (!layer) {
        layer = el('g', { class: 'pz-mark-layer' });
        guides = el('g');
        cursor = el('g', { class: 'pz-mark-cursor' });
        cursor.append(el('line', { x1: 0, x2: 0, y1: 0, y2: ih }));
        highlight = el('g', { class: 'pz-mark-dot' });
        highlight.append(el('circle', { r: o.size === 'xs' || o.size === 'sm' ? 4 : 5.5 }));
        layer.append(guides, cursor, highlight);
        plot.append(layer);
      }
      const L = guides;
      L.replaceChildren();
      cursor.style.display = mark?.x == null ? 'none' : '';
      const point = mark?.x == null || mark.dot === false ? null
        : series[0]?.points.find(pt => String(pt.x) === String(mark.x));
      highlight.style.display = point ? '' : 'none';
      if (!mark) return;

      if (Array.isArray(mark.band)) {
        const a = xs(mark.band[0]), b = xs(mark.band[1]);
        L.append(el('rect', {
          class: 'pz-mark-band', x: Math.min(a, b), y: 0,
          width: Math.abs(b - a), height: ih,
        }));
      }
      if (mark.baseline && Number.isFinite(mark.baseline.y)) {
        const by = ys(mark.baseline.y);
        L.append(el('line', { class: 'pz-mark-base', x1: 0, x2: iw, y1: by, y2: by }));
        if (mark.baseline.label) {
          L.append(el('text', {
            class: 'pz-mark-base-label', x: iw - 2, y: by - 6, 'text-anchor': 'end',
            text: mark.baseline.label,
          }));
        }
      }
      if (mark.x != null) {
        const px = xs(mark.x);
        cursor.dataset.style = mark.style || 'dashed';
        cursor.style.transform = `translateX(${px}px)`;
        if (point) highlight.style.transform = `translate(${px}px,${ys(point.y)}px)`;
        if (mark.label) {
          L.append(el('text', {
            class: 'pz-mark-label', x: px, y: 9,
            'text-anchor': px < 26 ? 'start' : px > iw - 26 ? 'end' : 'middle',
            text: mark.label,
          }));
        }
      }
    };
    o.provideMark?.(drawMark);

    bindCursor(o, { xsVals, cxOf: v => xs(v), plot, iw, ih, series: pairs, spec: s });
    if (!o.opts?.noLegend) legend(o.host, all, o.onToggleSeries);
  };
}

export function barLike(stacked) {
  return (g, o) => {
    const s = o.spec;
    const cats = s.categories || [];
    const all = s.series || [];
    let pairs = all.map((se, i) => [se, i]).filter(([se]) => se.visible !== false);
    if (!pairs.length) pairs = all.map((se, i) => [se, i]);
    const series = pairs.map(([se]) => se);
    const totals = stacked
      ? cats.map((_, ci) => series.reduce((a, se) => a + (se.values[ci] || 0), 0))
      : series.flatMap(se => se.values);
    const yD = s.y_domain || extent([...totals, 0], 0.06);
    const { plot, ys, iw, ih } = frame(g, {
      w: o.w, h: o.h, size: o.size, xDomain: [0, cats.length], yDomain: yD,
      labels: cats, bandMode: true, yLabel: s.y_label, tickCount: s.tick_count,
    });
    const band = iw / Math.max(1, cats.length);
    const n = stacked ? 1 : Math.max(1, series.length);
    const bw = Math.max(3, Math.min(36, (band * 0.66) / n));
    const ro = readout(o.host);

    cats.forEach((cat, ci) => {
      const cx = band * (ci + 0.5);
      let acc = 0;
      pairs.forEach(([se, si], k) => {
        const v = se.values[ci] || 0;
        const c = color(se.color_index ?? si);
        const top = stacked ? ys(acc + v) : Math.min(ys(0), ys(v));
        const hgt = stacked ? Math.max(1, ys(acc) - ys(acc + v)) : Math.max(1, Math.abs(ys(v) - ys(0)));
        const x = cx - (bw * n) / 2 + k * bw;
        const rect = el('rect', {
          class: 'pz-bar', x, y: top, width: Math.max(1, bw - 2), height: hgt, rx: 2.5,
          fill: alpha(c, stacked ? .92 : .85),
        });
        growBar(rect, ci * 42 + k * 60);
        rect.addEventListener('pointerenter', ev => {
          const rc = o.svg.getBoundingClientRect();
          ro.show(hoverRow(cat, pairs.map(([ss, ssi]) => [color(ss.color_index ?? ssi), `${ss.label ?? '序列' + (ssi + 1)}　${fmt(ss.values[ci])}${s.y_unit || ''}`])),
            ev.clientX - rc.left, ev.clientY - rc.top);
          rect.style.fill = c;
        });
        rect.addEventListener('pointerleave', () => { ro.hide(); rect.style.fill = alpha(c, stacked ? .92 : .85); });
        plot.append(pickable(rect, o, { kind: 'category', index: ci, label: cat }));
        if (stacked) acc += v;
      });
      if (band > 24) plot.append(el('text', { class: 'pz-tick', x: cx, y: ih + 17, 'text-anchor': 'middle', text: cat }));
    });
    // 选中列：整列盖一层淡色，不描边不压字，柱子颜色保持不变
    const drawMark = mark => {
      let L = plot.querySelector('.pz-mark-layer');
      if (!L) { L = el('g', { class: 'pz-mark-layer' }); plot.append(L); }
      const idx = Array.isArray(mark?.band)
        ? cats.map((_, i) => i).filter(i => i >= mark.band[0] && i <= mark.band[1])
        : Number.isInteger(mark?.index) ? [mark.index] : [];
      const w = Math.min(band, bw * n + 10);
      while (L.children.length > idx.length) L.lastElementChild.remove();
      idx.forEach((ci, i) => {
        const x = band * (ci + 0.5) - w / 2;
        let col = L.children[i];
        if (!col) {
          col = el('g', { class: 'pz-mark-col-group' });
          col.append(el('rect', { class: 'pz-mark-col', x: 0, y: 0, width: w, height: ih, rx: 6 }));
          col.append(el('line', { class: 'pz-mark-col-foot', x1: 4, x2: w - 4, y1: ih, y2: ih }));
          L.append(col);
        }
        col.style.transform = `translateX(${x}px)`;
      });
    };
    o.provideMark?.(drawMark);

    if (!o.opts?.noLegend) legend(o.host, all, o.onToggleSeries);
  };
}

export function scatterLike(bubble) {
  return (g, o) => {
    const s = o.spec;
    const all = s.series || [];
    let pairs = all.map((se, i) => [se, i]).filter(([se]) => se.visible !== false);
    if (!pairs.length) pairs = all.map((se, i) => [se, i]);
    const series = pairs.map(([se]) => se);
    const pts = series.flatMap(se => se.points);
    const xD = s.x_domain || extent(pts.map(p => p.x), 0.08);
    const yD = s.y_domain || extent(pts.map(p => p.y), 0.1);
    const { plot, xs, ys } = frame(g, {
      w: o.w, h: o.h, size: o.size, xDomain: xD, yDomain: yD,
      xLabel: s.x_label, yLabel: s.y_label, tickCount: s.tick_count,
    });
    const rMax = bubble ? Math.max(...pts.map(p => p.r || 1), 1) : 1;
    const ro = readout(o.host);
    const movable = new Map();

    pairs.forEach(([se, si]) => {
      const c = color(se.color_index ?? si);
      se.points.forEach((p, pi) => {
        let position = p;
        const r = bubble ? 5 + 15 * Math.sqrt((p.r || 1) / rMax) : (o.size === 'sm' ? 3 : 4);
        const dot = el('circle', {
          class: 'pz-dot pz-mark', cx: xs(p.x), cy: ys(p.y), r,
          fill: alpha(c, bubble ? .5 : .78), stroke: c, 'stroke-width': 1.4,
          style: `animation:pz-pop .5s var(--ease) both ${pi * 9 + si * 80}ms`,
        });
        dot.addEventListener('pointerenter', ev => {
          const rc = o.svg.getBoundingClientRect();
          ro.show(hoverRow(p.label || null, [
            [c, `${s.x_label || 'x'} ${fmt(position.x)}`],
            [c, `${s.y_label || 'y'} ${fmt(position.y)}`],
            bubble ? [c, `r ${fmt(p.r)}`] : null,
          ]), ev.clientX - rc.left, ev.clientY - rc.top);
          dot.setAttribute('r', r + 2.5);
        });
        dot.addEventListener('pointerleave', () => { ro.hide(); dot.setAttribute('r', r); });
        plot.append(pickable(dot, o, { kind: 'point', index: pi, label: p.label, value: p.x, x: p.x, y: p.y }));
        if (!bubble && p.id != null) {
          dot.classList.add('pz-point-motion');
          dot.dataset.point = p.id;
          movable.set(String(p.id), next => {
            position = next || p;
            dot.setAttribute('cx', xs(position.x));
            dot.setAttribute('cy', ys(position.y));
          });
        }
      });
    });
    if (s.fit) {
      const { k, b } = s.fit;
      plot.append(el('path', {
        d: `M${xs(xD[0])},${ys(k * xD[0] + b)}L${xs(xD[1])},${ys(k * xD[1] + b)}`,
        stroke: '#0b6e68', 'stroke-width': 2, 'stroke-dasharray': '6 5', fill: 'none',
        style: 'animation:pz-fade-in .6s both .45s',
      }));
    }
    if (movable.size) o.provideMark?.(mark => {
      const positions = new Map((mark?.positions || []).map(point => [String(point.id), point]));
      for (const [id, move] of movable) move(positions.get(id));
    });
    if (!o.opts?.noLegend) legend(o.host, all, o.onToggleSeries);
  };
}
