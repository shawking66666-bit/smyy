// puzzle-v1 · charts/_kit.js — 图表共用底层
// 只做三件事：造 SVG 节点、算坐标、画坐标框。不含任何一种图型。
// 所有导出都可被单文件组件直接引用；内联产物时这是必带文件之一。

export const NS = 'http://www.w3.org/2000/svg';

export const el = (tag, attrs) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v);
  }
  return n;
};

export const PALETTE = ['#12a594', '#146c87', '#e0a04a', '#1e9fc4', '#0b6e68', '#8a6313', '#57727c', '#b8543a'];
export const color = i => PALETTE[Math.abs(i) % PALETTE.length];
export const alpha = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

export const fmt = (v, d = 2) => {
  if (v == null || Number.isNaN(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (a >= 1e4) return (v / 1e3).toFixed(1).replace(/\.0$/, '') + 'k';
  if (a === 0) return '0';
  return Number(v.toFixed(a < 1 ? Math.max(d, 2) : a < 10 ? 2 : 1)).toString();
};

export function niceTicks(min, max, count = 5) {
  if (min === max) { min -= 1; max += 1; }
  const raw = (max - min) / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  // 整数域（月份、序号、天数）只取整数步长，否则会画出 2.5 月、7.5 月这种刻度
  const intOnly = Number.isInteger(min) && Number.isInteger(max) && max - min <= 24;
  const pool = [1, 2, 2.5, 5, 10].map(m => m * mag);
  // 整数域多给 3、4、6 三档：1–12 个月的刻度落在 0/3/6/9/12 比 0/5/10 更好看
  const intPool = [1, 2, 3, 4, 5, 6, 10].map(m => m * mag).filter(s => Number.isInteger(s));
  const usable = intOnly && intPool.length ? intPool : pool;
  const step = usable.find(s => s >= raw) || pool.find(s => s >= raw) || raw;
  const lo = Math.floor(min / step) * step;
  const out = [];
  for (let v = lo; v <= max + step / 2; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

function axisTicks(domain, count) {
  const ticks = niceTicks(domain[0], domain[1], count)
    .filter(v => v >= domain[0] - 1e-9 && v <= domain[1] + 1e-9);
  const labels = ticks.map(v => fmt(v));
  const unique = new Set(labels).size === ticks.length;
  return ticks.map((value, index) => ({ value, label: unique ? labels[index] : String(value) }));
}

export const extent = (vals, pad = 0.08) => {
  const clean = vals.filter(v => Number.isFinite(v));
  if (!clean.length) return [0, 1];
  let lo = Math.min(...clean), hi = Math.max(...clean);
  if (lo === hi) { lo -= 1; hi += 1; }
  const d = (hi - lo) * pad;
  return [lo - d, hi + d];
};

export const scaleLinear = (d0, d1, r0, r1) => {
  const k = (r1 - r0) / (d1 - d0 || 1);
  const f = v => r0 + (v - d0) * k;
  f.invert = p => d0 + (p - r0) / k;
  return f;
};

export function frame(g, { w, h, size, xDomain, yDomain, xLabel, yLabel, tickCount, xTicks, labels, bandMode, pad: padOverride }) {
  const pad = padOverride || (size === 'sm' ? { l: 36, r: 12, t: 14, b: 26 } : { l: 48, r: 18, t: 18, b: 34 });
  const xTickCount = xTicks || (size === 'sm' ? 3 : 5);
  const iw = Math.max(20, w - pad.l - pad.r);
  const ih = Math.max(20, h - pad.t - pad.b);
  const xs = scaleLinear(xDomain[0], xDomain[1], 0, iw);
  const ys = scaleLinear(yDomain[0], yDomain[1], ih, 0);
  const plot = el('g', { transform: `translate(${pad.l},${pad.t})` });
  g.append(plot);

  axisTicks(yDomain, tickCount || (size === 'sm' ? 3 : 5)).forEach(({ value, label }) => {
    const y = ys(value);
    plot.append(el('line', { class: 'pz-grid', x1: 0, x2: iw, y1: y, y2: y }));
    plot.append(el('text', { class: 'pz-tick', x: -9, y: y + 3.5, 'text-anchor': 'end', text: label }));
  });

  if (labels && labels.length) {
    const step = Math.max(1, Math.ceil(labels.length / (iw / 54)));
    labels.forEach((lb, i) => {
      if (i % step) return;
      const x = bandMode ? (iw * (i + 0.5)) / labels.length : xs(i);
      plot.append(el('text', { class: 'pz-tick', x, y: ih + 17, 'text-anchor': 'middle', text: lb }));
    });
  } else {
    axisTicks(xDomain, xTickCount).forEach(({ value, label }) => {
      const px = xs(value);
      // 首尾刻度改锚点，避免文字被绘图区边界裁掉
      const anchor = px < 12 ? 'start' : px > iw - 12 ? 'end' : 'middle';
      plot.append(el('text', { class: 'pz-tick', x: px, y: ih + 17, 'text-anchor': anchor, text: label }));
    });
  }

  plot.append(el('line', { class: 'pz-axis', x1: 0, x2: iw, y1: ih, y2: ih }));
  if (yDomain[0] < 0) plot.append(el('line', { class: 'pz-axis', x1: 0, x2: iw, y1: ys(0), y2: ys(0) }));
  if (yLabel) plot.append(el('text', { class: 'pz-axtitle', x: 0, y: -5, text: yLabel }));
  if (xLabel) plot.append(el('text', { class: 'pz-axtitle', x: iw, y: ih + 31, 'text-anchor': 'end', text: xLabel }));

  return { plot, xs, ys, iw, ih, pad };
}

export function readout(host) {
  let box = host.querySelector('.pz-readout');
  if (!box) { box = document.createElement('div'); box.className = 'pz-readout'; host.append(box); }
  return {
    show(html, x, y) {
      box.innerHTML = html;
      box.dataset.show = 'true';
      const hw = box.offsetWidth, hh = box.offsetHeight;
      box.style.left = Math.max(8, Math.min(x + 14, host.clientWidth - hw - 8)) + 'px';
      box.style.top = Math.max(8, Math.min(y - hh - 10, host.clientHeight - hh - 8)) + 'px';
    },
    hide() { delete box.dataset.show; },
  };
}

export const reduceMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// 柱体生长：减少动效时直接跳过，动画结束后显式清除，避免停在首帧导致不可见
export const growBar = (rect, delay = 0, horizontal = false) => {
  if (reduceMotion()) return;
  try {
    const anim = rect.animate(
      [{ transform: horizontal ? 'scaleX(0)' : 'scaleY(0)' }, { transform: 'scale(1,1)' }],
      { duration: 640, delay, easing: 'cubic-bezier(.22,.8,.3,1)' },
    );
    const clear = () => { try { anim.cancel(); } catch { /* 已结束 */ } rect.style.transform = 'none'; };
    anim.onfinish = clear;
    setTimeout(clear, 700 + delay);
  } catch { /* 不支持 WAAPI 时直接显示完整柱体 */ }
};

export const hoverRow = (label, rows) =>
  (label ? `<div style="color:var(--muted);font-size:11px;margin-bottom:2px">${label}</div>` : '') +
  rows.filter(Boolean).map(([c, t]) => `<div><i style="background:${c}"></i>${t}</div>`).join('');

// 图例即开关：可点的是「原始序列下标」，与绘制顺序无关；
// 切换后由调用方重绘，aria-pressed 跟着真实可见性走（visible:false 即关闭）。
export function legend(host, series, onToggle) {
  let box = host.querySelector('.pz-legend');
  if (!box) { box = document.createElement('div'); box.className = 'pz-legend'; host.append(box); }
  box.innerHTML = '';
  if (series.length < 2) return;
  series.forEach((s, i) => {
    const off = s.visible === false;
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-pressed', String(!off));
    b.innerHTML = `<svg width="10" height="10"><circle cx="5" cy="5" r="4" fill="${color(s.color_index ?? i)}"/></svg><span>${s.label ?? '序列' + (i + 1)}</span>`;
    // 没人接回调就别伪装成可点：按下去却什么都不变，比禁用更误导
    if (!onToggle) {
      b.disabled = true;
      b.title = '该图不支持图例切换';
    } else {
      b.addEventListener('click', () => {
        const on = b.getAttribute('aria-pressed') === 'true';
        b.setAttribute('aria-pressed', String(!on));
        onToggle(i, !on);
      });
    }
    box.append(b);
  });
}

// 图元可被选中：只有拼装器绑定了条件（o.bindPick）时才装监听，否则零开销。
export const pickable = (node, o, payload) => {
  const select = o.bindPick?.(payload);
  if (!select) return node;
  node.style.cursor = 'pointer';
  node.addEventListener('click', ev => { ev.stopPropagation(); select(); });
  return node;
};

// ----------------------------------------------------

export const measure = host => ({
  w: Math.max(160, host.clientWidth || 480),
  rawH: host.clientHeight || 280,
});

// ── 色阶 ───────────────────────────────────────────────
// 热力矩阵与等值线场共用；stops 为 [[r,g,b], ...]，t 归一化到 0–1
export const heatRamp = (t, stops) => {
  const q = Math.min(stops.length - 1.001, t * (stops.length - 1));
  const i0 = Math.floor(q), k = q - i0;
  return `rgb(${stops[i0].map((v, i) => Math.round(v + (stops[i0 + 1][i] - v) * k)).join(',')})`;
};
export const TEAL_RAMP = [[232, 246, 244], [159, 224, 216], [30, 168, 150], [11, 110, 104]];
export const FIELD_RAMP = [[240, 250, 249], [159, 224, 216], [30, 159, 196], [20, 90, 130], [224, 160, 74]];
