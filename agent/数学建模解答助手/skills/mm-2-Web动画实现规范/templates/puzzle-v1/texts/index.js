// puzzle-v1 · texts/index.js — 19 类文本组件的聚合入口
// 每个组件在 texts/<name>.js 里自带一份 meta 契约与渲染实现。
// 新增组件：在 texts/ 放一个单文件，然后在本文件补一行 import 与 MODS 一项。

import * as t_heading from './heading.js';
import * as t_lead from './lead.js';
import * as t_para from './para.js';
import * as t_formula from './formula.js';
import * as t_kpi from './kpi.js';
import * as t_kpiRow from './kpiRow.js';
import * as t_table from './table.js';
import * as t_list from './list.js';
import * as t_steps from './steps.js';
import * as t_pills from './pills.js';
import * as t_quote from './quote.js';
import * as t_note from './note.js';
import * as t_badge from './badge.js';
import * as t_slider from './slider.js';
import * as t_definition from './definition.js';
import * as t_compare from './compare.js';
import * as t_timelineText from './timelineText.js';
import * as t_divider from './divider.js';
import * as t_source from './source.js';

const MODS = [
  t_heading,
  t_lead,
  t_para,
  t_formula,
  t_kpi,
  t_kpiRow,
  t_table,
  t_list,
  t_steps,
  t_pills,
  t_quote,
  t_note,
  t_badge,
  t_slider,
  t_definition,
  t_compare,
  t_timelineText,
  t_divider,
  t_source,
];

// 渲染函数挂上自己的契约：拼装器只拿到函数也能做数据校验
export const TEXTS = Object.fromEntries(MODS.map(m => {
  m.default.meta = m.meta;
  return [m.meta.id, m.default];
}));
export const META = Object.fromEntries(MODS.map(m => [m.meta.id, m.meta]));

export function renderText(spec, ctx) {
  const fn = TEXTS[spec.type];
  if (!fn) {
    const d = document.createElement('div');
    d.className = 'pz-note';
    d.dataset.tone = 'warn';
    d.textContent = `未注册的文本组件：${spec.type}`;
    return d;
  }
  return fn(spec, ctx);
}
