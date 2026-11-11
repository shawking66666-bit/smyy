// puzzle-v1 · texts/kpiRow.js
// 2–5 个指标并排，四联读数就用它
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h } from './_kit.js';
import kpi from './kpi.js';

export const meta = {
  id: 'text.kpiRow',
  label: '指标行',
  family: 'text',
  summary: '2–5 个指标并排，条件切换时各自从旧值过渡',
  req: ['items'],
  opt: {
    'items[]': '与 text.kpi 同构：{value, unit, label, delta, baseline, status}',
    variant: "整行统一变体，'compact' 是四联读数的默认档",
    cols: '强制列数 2–5，不给则按项数均分',
  },
  limits: { items: [2, 5] },
  sizes: { xs: '脚注档', sm: '窄栏并排', md: '正文并排', lg: '主读数并排', xl: '大屏并排' },
  interact: [],
  pitfalls: [
    '超过 5 项会换行挤压，改拆两行或换表格',
    '四联卡要并排不换行，用 variant="compact"，默认档的内边距偏大',
  ],
  example: {
    type: 'text.kpiRow',
    variant: 'compact',
    items: [
      { label: '指标一', value: 24, unit: '件' },
      { label: '指标二', value: 0.87, unit: '' },
      { label: '指标三', value: '-3.2', unit: '%' },
      { label: '指标四', value: 12, unit: '次' },
    ],
  },
};

export default (s, ctx) => {
  // 不给 cols 时按项数均分：auto 列宽会按内容各自伸缩，四联卡会一张宽一张窄
  const n = Math.max(2, Math.min(5, Number(s.cols) || (s.items || []).length || 2));
  const root = h('div', {
    class: 'pz-kpirow',
    style: `grid-template-columns:repeat(${n},minmax(0,1fr))`,
  }, (s.items || []).map(item => kpi(s.variant ? { variant: s.variant, ...item } : item, ctx)));

  // 项数不变时就地刷新每一项，四联卡的宽度不会因为一次更新而重排
  root.__pzUpdate = (next, nextCtx) => {
    const kids = [...root.children];
    const items = next.items || [];
    if (kids.length !== items.length) return false;
    items.forEach((item, i) => {
      kids[i].__pzUpdate?.(next.variant ? { variant: next.variant, ...item } : item, nextCtx);
    });
    return true;
  };

  return root;
};
