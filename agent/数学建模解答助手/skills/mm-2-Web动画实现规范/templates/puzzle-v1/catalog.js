// puzzle-v1 · catalog.js — 运行时总目录
// 单一真相源分散在各单文件里，这里只做聚合与索引，不定义任何内容。
// 智能体若只想看清单而不加载代码，读 index.json；要拿字段契约，读 catalog.META。

import { CANVASES, BY_ID as CANVAS_BY_ID, EXAMPLES as CANVAS_EXAMPLES } from './canvases/index.js';
import { CHARTS, META as CHART_META } from './charts/index.js';
import { TEXTS, META as TEXT_META, renderText } from './texts/index.js';
import { SCENES, META as SCENE_META } from './scenes/index.js';
import { createRenderChart } from './charts/render.js';

// 场景与图组件共用同一个容器渲染器：都按 spec.type 分发，都是 SVG
const renderChart = createRenderChart({ ...CHARTS, ...SCENES });

// 白板性禁用词：只约束本库自带的示例数据，不约束运行时传入的真实数据。
// 判定入口是 scan.mjs（离线扫示例）；运行时默认不扫，见 assemble.js#mountBoard。
export const FORBIDDEN_TERMS = [
  '本题', '赛题', '题目原文', '题面原文', '原题', '附件一', '表1', '图1',
  '成本', '产量', '销量', '利润', '投资', '股票', '疫情', '碳排放',
  '某公司', '某工厂', '某地区', '甲方', '乙方',
];

export const CATALOG = {
  protocol: 'puzzle-v1',
  registry_version: 3,
  note: '画布定义槽位，组件填充槽位。每块画布与每个组件都是独立文件，各自携带契约。场景组件用于画题面背景，只画设备与关系，不带任何题目元素。',
  forbidden_terms: FORBIDDEN_TERMS,
  canvases: CANVASES,
  charts: Object.values(CHART_META),
  texts: Object.values(TEXT_META),
  scenes: Object.values(SCENE_META),
};

export { CANVASES, CANVAS_BY_ID, CANVAS_EXAMPLES, CHARTS, CHART_META, TEXTS, TEXT_META, SCENES, SCENE_META, renderChart, renderText };

export const chartMeta = id => CHART_META[id] || null;
export const textMeta = id => TEXT_META[id] || null;
export const sceneMeta = id => SCENE_META[id] || null;
export const canvasOf = id => CANVAS_BY_ID[id] || null;

// 任一组件 id → 契约
export const metaOf = id =>
  (id.startsWith('chart.') ? CHART_META[id]
    : id.startsWith('scene.') ? SCENE_META[id]
      : TEXT_META[id]) || null;

export default CATALOG;
