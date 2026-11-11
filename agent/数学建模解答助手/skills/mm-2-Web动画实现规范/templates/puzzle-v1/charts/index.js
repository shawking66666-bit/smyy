// puzzle-v1 · charts/index.js — 25 类图组件的聚合入口
// 每个组件在 charts/<name>.js 里自带一份 meta 契约与渲染实现。
// 这里只做两件事：把 default 汇成 CHARTS（运行时用），把 meta 汇成 META（智能体查用）。
// 新增组件：在 charts/ 放一个单文件，然后在本文件补一行 import 与 MODS 一项。

import * as m_line from './line.js';
import * as m_area from './area.js';
import * as m_areaStack from './areaStack.js';
import * as m_bar from './bar.js';
import * as m_barStack from './barStack.js';
import * as m_barH from './barH.js';
import * as m_scatter from './scatter.js';
import * as m_scatterFit from './scatterFit.js';
import * as m_bubble from './bubble.js';
import * as m_radar from './radar.js';
import * as m_pie from './pie.js';
import * as m_donut from './donut.js';
import * as m_heatmap from './heatmap.js';
import * as m_contour from './contour.js';
import * as m_surface from './surface.js';
import * as m_boxplot from './boxplot.js';
import * as m_waterfall from './waterfall.js';
import * as m_pareto from './pareto.js';
import * as m_sankey from './sankey.js';
import * as m_network from './network.js';
import * as m_gantt from './gantt.js';
import * as m_parallel from './parallel.js';
import * as m_treemap from './treemap.js';
import * as m_funnel from './funnel.js';
import * as m_gauge from './gauge.js';

const MODS = [
  m_line,
  m_area,
  m_areaStack,
  m_bar,
  m_barStack,
  m_barH,
  m_scatter,
  m_scatterFit,
  m_bubble,
  m_radar,
  m_pie,
  m_donut,
  m_heatmap,
  m_contour,
  m_surface,
  m_boxplot,
  m_waterfall,
  m_pareto,
  m_sankey,
  m_network,
  m_gantt,
  m_parallel,
  m_treemap,
  m_funnel,
  m_gauge,
];

// 渲染函数挂上自己的契约：拼装器只拿到函数也能做数据校验（内联产物少传一路参数）
export const CHARTS = Object.fromEntries(MODS.map(m => {
  m.default.meta = m.meta;
  return [m.meta.id, m.default];
}));
export const META = Object.fromEntries(MODS.map(m => [m.meta.id, m.meta]));
