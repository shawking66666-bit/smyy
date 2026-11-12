// puzzle-v1 · charts/render.js — 图表容器渲染器
// 职责：给一个 host 建 svg、测量尺寸、调对应组件、处理重绘与尺寸变化。
// 组件本身只管在 <g> 里画，不关心容器从哪来。
// 组件表由外部注入，所以内联产物只带用到的组件即可，不会被动拉入全量。
//
// 两条更新路径，用来回答「拖动滑杆会不会重画整张图」：
// - 数据变了 → 整张重画
// - 只有 mark（游标/高亮点/区间带/基准线）变了 → 只挪选中层，数据层一动不动。
//   判定用的是「忽略 mark 之后的稳定序列化」，键序不同不算变化。

import { el, NS, measure } from './_kit.js';

const stableKey = v => {
  if (Array.isArray(v)) return `[${v.map(stableKey).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stableKey(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
};

const dataKey = sp => {
  if (!sp || typeof sp !== 'object') return String(sp);
  const { mark, ...rest } = sp;
  void mark;
  return stableKey(rest);
};

export function createRenderChart(charts) {
  return function renderChart(host, spec, opts = {}) {
    host.querySelectorAll('svg, .pz-readout, .pz-legend').forEach(n => n.remove());
    const renderer = charts[spec.type];
    if (!renderer) {
      const tip = document.createElement('div');
      tip.className = 'pz-note';
      tip.dataset.tone = 'warn';
      tip.textContent = `未注册的图组件：${spec.type}`;
      host.append(tip);
      return { update() {}, destroy() {} };
    }
    const size = opts.size || 'md';
    const bindPick = opts.bindPick || (opts.onPick && (payload => () => opts.onPick(payload)));
    const svg = el('svg', { class: 'pz-chart__svg', xmlns: NS });
    host.prepend(svg);
    const g = el('g');
    svg.append(g);

    // 图例开关状态存在容器里，只影响「画哪些序列」，不写回外部 spec
    let hidden = new Set();
    const seqOf = sp => (Array.isArray(sp.series) ? sp.series : Array.isArray(sp.groups) ? sp.groups : null);
    const withVisible = (sp) => {
      const list = seqOf(sp);
      if (!list || !hidden.size) return sp;
      const out = { ...sp };
      const marked = list.map((se, i) => (hidden.has(i) ? { ...se, visible: false } : se));
      if (Array.isArray(sp.series)) out.series = marked;
      else out.groups = marked;
      return out;
    };
    const toggleSeries = (i, on) => {
      if (on) hidden.delete(i); else hidden.add(i);
      // 全关掉会剩一张空白图，保留最后一条可见更合理
      const total = seqOf(current)?.length || 0;
      if (total && hidden.size >= total) hidden.delete(i);
      paint(current);
    };

    // 组件在画完数据层后把「画选中层」的函数交回来；容器只负责在对的时候调它
    let markFn = null;
    // 上次实际画过的尺寸：ResizeObserver 用它挡掉亚像素抖动
    let lastW = 0, lastH = 0;

    const paint = (nextSpec = spec, why = 'init') => {
      const { w, rawH } = measure(host);
      // 尚未进入布局：等一帧再画，避免用回落尺寸画出被拉伸的图
      if (!host.clientWidth) {
        requestAnimationFrame(() => paint(nextSpec, why));
        return;
      }
      lastW = w;
      lastH = rawH;
      const shown = withVisible(nextSpec);
      const hasLegend = (shown.series || []).length > 1;
      host.dataset.legend = hasLegend ? 'true' : 'false';
      const h = Math.max(100, rawH - 20 - (hasLegend ? 26 : 0));
      svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
      svg.setAttribute('width', w);
      svg.setAttribute('height', h);
      // 数据层的重建次数，探针用它证明「拖滑杆没有重画」
      svg.dataset.rev = String(Number(svg.dataset.rev || 0) + 1);
      svg.dataset.why = why; // 诊断用：这次重绘是谁触发的
      g.replaceChildren();
      markFn = null;
      host.querySelectorAll('.pz-readout, .pz-legend').forEach(n => n.remove());
      renderer(g, {
        spec: shown, w, h, size, host, svg, opts,
        onToggleSeries: toggleSeries,
        // 图上点选 → 条件联动，未绑定时为 undefined，图元不装监听
        bindPick: shown.pick === false ? undefined : bindPick,
        provideMark: fn => { markFn = fn; },
      });
      markFn?.(shown.mark || null);
      let cap = host.querySelector('.pz-chart__cap');
      if (shown.caption) {
        if (!cap) { cap = document.createElement('div'); cap.className = 'pz-chart__cap'; host.append(cap); }
        cap.innerHTML = `<b>${shown.caption}</b>${shown.sub ? `<span>${shown.sub}</span>` : ''}`;
      } else cap?.remove();
    };

    let current = spec;
    paint();

    let raf = 0;
    // 亚像素抖动不重画：拖滑杆时容器尺寸会差个零点几像素，
    // 每次都重绘会让「只挪游标」退化成「整张重画」，视觉上就是一次跳。
    const ro = new ResizeObserver(entries => {
      const box = entries[0]?.contentRect;
      if (box) {
        if (Math.abs(box.width - lastW) < 1 && Math.abs(box.height - lastH) < 1) return;
        lastW = box.width;
        lastH = box.height;
      }
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => paint(current, 'resize'));
    });
    ro.observe(host);

    return {
      update(next) {
        // 序列数量变了，旧的开关下标就失去意义
        if ((seqOf(next) || []).length !== (seqOf(current) || []).length) hidden = new Set();
        const sameData = dataKey(next) === dataKey(current);
        current = next;
        // 只换选中态：保留数据层，挪游标即可。返回 false 让调用方知道「没重画」，
        // 别在每次拖动时给整块图加弹跳高亮——那看起来仍然像重画。
        if (sameData && markFn) {
          markFn(next.mark || null);
          return false;
        }
        host.classList.add('is-updating');
        paint(next, 'data');
        setTimeout(() => host.classList.remove('is-updating'), 440);
        return true;
      },
      destroy() { ro.disconnect(); cancelAnimationFrame(raf); },
    };
  };
}

export default createRenderChart;
