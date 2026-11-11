// puzzle-v1 · texts/kpi.js
// 一个数字 + 说明，数字带滚动入场
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。
//
// 条件切换时就地更新：数字从上一帧的值滑到新值，卡片位置不动。
// 这条「不重排」很重要——四张卡并排时，任何一张换行都会让整行跳一下。

import { h, fill, richText, countFrom, toneOf } from './_kit.js';

export const meta = {
  id: 'text.kpi',
  label: '单指标',
  family: 'text',
  summary: '一个数字 + 说明，数字带滚动入场，条件变化时从旧值过渡',
  req: ['value'],
  opt: {
    unit: '单位，显示在数字右侧',
    label: '指标名',
    delta: '变化量，正负决定涨跌色',
    delta_label: '变化量的前置说明，如「较全年日均」',
    baseline: '{value, unit, label}：对照基准，例如全年日均',
    status: '{tone, text}：达标状态，tone 取 ok / warn / gold / info',
    foot: '卡片底部小字，写口径或适用范围',
    variant: "'default' | 'compact' | 'hero' | 'compare'",
    tone: "'teal' | 'gold' | 'blue' | 'warn'，数字主色",
    range: '{lo, hi}：区间读数，代替单值显示',
    decimals: '强制小数位，不给则按字面推断',
  },
  sizes: { xs: '脚注档', sm: '顶部眉栏', md: '正文读数', lg: '主读数', xl: '整幕主视觉' },
  interact: [],
  pitfalls: [
    'value 传字符串时按其中的数字滚，前后缀原样保留',
    'delta 传 "−5%" 这类字符串也能识别方向',
    '一张卡里不要同时用 baseline 与 range，读数会自相矛盾',
  ],
  example: {
    type: 'text.kpi',
    label: '单指标',
    value: 128,
    unit: '%',
    delta: '+6.4',
    delta_label: '较基准',
    baseline: { value: 96, unit: '%', label: '基准' },
    status: { tone: 'ok', text: '高于基准' },
    variant: 'compare',
  },
};

// 从任意写法里取出「数值 + 前缀 + 后缀 + 小数位」，字符串 '362.23' 与 362.23 走同一条路
const parseNum = (raw, forceDecimals) => {
  const text = String(raw);
  const num = typeof raw === 'number' ? raw : parseFloat(text.replace(/[^\d.eE+-]/g, ''));
  const decimals = forceDecimals != null
    ? Number(forceDecimals)
    : (text.split('.')[1] || '').replace(/[^\d].*$/, '').length;
  return {
    num: Number.isFinite(num) ? num : null,
    decimals,
    prefix: text.match(/^[^\d.+-]*/)?.[0] || '',
    suffix: text.match(/[^\d.]*$/)?.[0] || '',
  };
};

export default (s, ctx) => {
  let live = { spec: s, vars: ctx.vars || {} };

  const labelEl = h('div', { class: 'pz-kpi__label' });
  const valueEl = h('div', { class: 'pz-kpi__value' });
  const target = h('b', { style: 'font:inherit' });
  const unitEl = h('u');
  valueEl.append(target, unitEl);
  const baseEl = h('div', { class: 'pz-kpi__base' });
  const deltaEl = h('div', { class: 'pz-kpi__delta' });
  const statusEl = h('span', { class: 'pz-kpi__status' });
  const footEl = h('div', { class: 'pz-kpi__foot' });
  const rangeEl = h('div', { class: 'pz-kpi__range' });

  const box = h('div', { class: 'pz-kpi' }, labelEl, valueEl, rangeEl, deltaEl, baseEl, statusEl, footEl);

  let shown = null; // 上一帧显示到的数值，用于「从旧值滑到新值」
  let lastRaw, lastDecimals, cancelCount;

  const render = (spec, vars, first) => {
    box.dataset.variant = spec.variant || 'default';
    if (spec.tone) box.dataset.tone = spec.tone;
    else delete box.dataset.tone;

    labelEl.replaceChildren(richText(fill(spec.label || '', vars)));
    labelEl.hidden = !spec.label;

    rangeEl.replaceChildren();
    const range = spec.range;
    if (range && Number.isFinite(Number(range.lo)) && Number.isFinite(Number(range.hi))) {
      valueEl.hidden = true;
      rangeEl.hidden = false;
      rangeEl.append(
        h('b', { text: fill(String(range.lo), vars) }),
        h('i'),
        h('b', { text: fill(String(range.hi), vars) }),
      );
      if (spec.unit) rangeEl.append(h('u', { text: spec.unit }));
    } else {
      valueEl.hidden = false;
      rangeEl.hidden = true;
      const raw = fill(spec.value, vars);
      const { num, decimals, prefix, suffix } = parseNum(raw, spec.decimals);
      unitEl.hidden = !spec.unit;
      unitEl.replaceChildren(richText(fill(spec.unit, vars)));
      if (raw !== lastRaw || decimals !== lastDecimals) {
        cancelCount?.();
        lastRaw = raw;
        lastDecimals = decimals;
        if (num == null) { target.textContent = String(raw); shown = null; }
        else cancelCount = countFrom(target, first ? 0 : shown ?? num, num, {
          decimals, prefix, suffix, ms: first ? 620 : 240, onFrame: value => { shown = value; },
        });
      }
    }

    const hasDelta = spec.delta != null && spec.delta !== '';
    deltaEl.hidden = !hasDelta;
    if (hasDelta) {
      deltaEl.dataset.tone = toneOf(spec.delta);
      deltaEl.replaceChildren();
      if (spec.delta_label) deltaEl.append(h('span', { class: 'pz-kpi__delta-label', text: fill(spec.delta_label, vars) }));
      deltaEl.append(h('b', { text: fill(String(spec.delta), vars) }));
    }

    const base = spec.baseline;
    const hasBase = base && (base.value != null || base.label);
    baseEl.hidden = !hasBase;
    if (hasBase) {
      baseEl.replaceChildren();
      if (base.label) baseEl.append(h('span', { text: fill(base.label, vars) }));
      if (base.value != null) baseEl.append(h('b', { text: fill(String(base.value), vars) }));
      if (base.unit) baseEl.append(h('u', { text: base.unit }));
    }

    const status = spec.status;
    const hasStatus = status && status.text;
    statusEl.hidden = !hasStatus;
    if (hasStatus) {
      statusEl.dataset.tone = status.tone || 'info';
      statusEl.replaceChildren(richText(fill(status.text, vars)));
    }

    footEl.hidden = !spec.foot;
    if (spec.foot) footEl.replaceChildren(richText(fill(spec.foot, vars)));
  };

  render(s, ctx.vars || {}, true);

  // 就地刷新：只改文字与数字，不动 DOM 结构，卡片宽度保持不变
  box.__pzUpdate = (next, nextCtx) => {
    live = { spec: next, vars: nextCtx?.vars || live.vars };
    render(live.spec, live.vars, false);
  };

  return box;
};
