// puzzle-v1 · texts/slider.js
// 拖动取值：一个滑杆就代表当前条件，图表、指标、说明、表格都从它取值
// 契约见本文件 meta。同时被滑杆和图元驱动的是拼装器的 select()，
// 本组件只做两件事：把当前值画在轨道上、把拖动写回去。

import { h, fill } from './_kit.js';

export const meta = {
  id: 'text.slider',
  label: '滑杆',
  family: 'text',
  summary: '拖动选一个条件值，图上游标与各处读数跟着走',
  req: [],
  opt: {
    'min / max / step': '连续取值区间，不给 items 时使用',
    'items[]': '离散档位：[{value,label}] 或纯值数组，档位多时比连续值更稳',
    label: '轨道上方的说明，如「比较月份」',
    format: '值文本模板，如 "{{v}} 月"；不给则用档位 label',
    unit: '值的单位，显示在数字后',
    track: "'plain' | 'ticks' | 'ends'，刻度密度",
    tick_every: '刻度间隔，只对连续取值有效',
    baseline: '基准位置，轨道上钉一根金线',
    baseline_label: '基准线的说明文字',
    bubble: '拖动时是否显示跟手的浮签，默认 true',
    from: '取哪个条件的值，默认当前 link 的 id',
  },
  sizes: { xs: '只留轨道', sm: '轨道 + 值', md: '轨道 + 值 + 刻度', lg: '全套', xl: '全套，字号上调' },
  interact: ['drag', 'keyboard', 'emit-condition'],
  pitfalls: [
    '画布的 link 必须就位才能拖动；没有联动时滑杆显示为只读',
    '档位数量超过 14 个时建议改连续取值，刻度会挤在一起',
    '拖动会连续触发条件更新，组件内部已把连点压成「一次在跑 + 最新一次待发」',
  ],
  example: {
    type: 'text.slider',
    label: '序次',
    min: 1,
    max: 8,
    step: 1,
    format: '{{v}}',
    baseline: 4,
    baseline_label: '基准',
  },
};

const pctOf = (v, lo, hi) => (hi === lo ? 0 : ((v - lo) / (hi - lo)) * 100);

export default (s, ctx) => {
  const items = Array.isArray(s.items)
    ? s.items.map(o => (o && typeof o === 'object' ? o : { value: o, label: String(o) }))
    : null;
  const min = items ? 0 : Number(s.min ?? 0);
  const max = items ? items.length - 1 : Number(s.max ?? 10);
  const step = items ? 1 : Number(s.step ?? 1);
  const track = s.track || 'ticks';
  const linkId = s.from || ctx.vars?.cond?.id;

  // 归一化：连续取值用数值，离散档位用下标，内部只认 pos
  const posOf = () => {
    const raw = linkId ? ctx.vars?.[linkId] : ctx.vars?.cond?.value;
    const src = raw != null ? raw : ctx.vars?.cond?.value;
    if (items) {
      const k = items.findIndex(o => String(o.value) === String(src));
      return k < 0 ? 0 : k;
    }
    const n = Number(src);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
  };
  const valueAt = pos => (items ? items[pos]?.value : pos);
  const textAt = pos => {
    const label = items ? (items[pos]?.label ?? String(items[pos]?.value ?? '')) : String(pos);
    if (items && !s.format) return label;
    return fill(String(s.format ?? '{{v}}'), { ...(ctx.vars || {}), v: label, value: label });
  };

  const valueBox = h('span', { class: 'pz-slider__value' });
  const num = h('b');
  const unit = h('u', { text: s.unit || '' });
  valueBox.append(num, unit);

  const rail = h('div', { class: 'pz-slider__rail' });
  const input = h('input', {
    type: 'range', min, max, step,
    'aria-label': s.label || '条件取值',
  });
  const bubble = h('output', { class: 'pz-slider__bubble' });
  rail.append(input, bubble);

  if (s.baseline != null) {
    const mark = h('i', { class: 'pz-slider__base' });
    mark.dataset.label = s.baseline_label || '';
    mark.style.left = `${pctOf(Number(s.baseline), min, max)}%`;
    rail.append(mark);
  }

  if (track !== 'plain') {
    rail.dataset.ticks = 'true';
    const ticks = h('div', { class: 'pz-slider__ticks' });
    const total = items ? items.length : Math.floor((max - min) / step) + 1;
    const every = Number(s.tick_every) || (track === 'ends' ? Math.max(1, total - 1) : Math.ceil(total / 12));
    for (let k = 0; k < total; k += every) {
      const p = items ? k : min + k * step;
      ticks.append(h('span', {
        class: 'pz-slider__tick',
        style: `left:${pctOf(p, min, max)}%`,
        text: items ? (items[k]?.label ?? String(p)) : String(p),
        'data-pos': String(p),
      }));
    }
    rail.append(ticks);
  }

  const root = h('div', { class: 'pz-slider' },
    h('div', { class: 'pz-slider__top' },
      h('span', { class: 'pz-slider__label', text: s.label || '' }),
      valueBox,
    ),
    rail,
  );

  const apply = pos => {
    input.value = String(pos);
    const p = pctOf(pos, min, max);
    input.style.setProperty('--fill', `${p}%`);
    root.style.setProperty('--at', `${p}%`);
    root.style.setProperty('--bubble-shift', `-${p}%`);
    const text = textAt(pos);
    num.textContent = text;
    unit.remove();
    if (s.unit) valueBox.append(unit);
    input.setAttribute('aria-valuetext', `${text}${s.unit || ''}`);
    bubble.textContent = text;
    rail.querySelectorAll('.pz-slider__tick').forEach(t => {
      t.dataset.on = String(Number(t.dataset.pos) === Number(pos));
    });
  };

  // 拖动会连发 input 事件：一次在跑 + 最新一次待发，避免把条件队列刷成长龙
  let inflight = false;
  let pending = null;
  const push = pos => {
    if (!ctx.select) return;
    if (inflight) { pending = pos; return; }
    inflight = true;
    Promise.resolve(ctx.select(valueAt(pos))).finally(() => {
      inflight = false;
      if (pending != null && pending !== pos) {
        const next = pending;
        pending = null;
        push(next);
      } else pending = null;
    });
  };

  if (ctx.select) {
    input.addEventListener('input', () => {
      const pos = Number(input.value);
      apply(pos);
      push(pos);
    });
    input.addEventListener('pointerdown', () => { root.dataset.drag = 'true'; });
    const stop = () => { delete root.dataset.drag; };
    input.addEventListener('pointerup', stop);
    input.addEventListener('pointercancel', stop);
    input.addEventListener('blur', stop);
  } else {
    // 没有联动目标时保持可读但不可拖，避免「拖了却没反应」的错觉
    root.dataset.static = 'true';
    input.disabled = true;
    input.title = '这块画布没有声明 link，滑杆只显示当前值';
  }

  apply(posOf());

  // 图表点选、自动讲解都会反向推进来，这里只挪游标与数字，不重建 DOM
  root.__pzUpdate = (next, nextCtx) => {
    if (nextCtx) ctx = nextCtx;
    if (next && next.label != null) root.querySelector('.pz-slider__label').textContent = next.label;
    apply(posOf());
  };

  return root;
};
