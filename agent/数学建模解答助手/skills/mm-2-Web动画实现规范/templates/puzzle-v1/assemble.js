// puzzle-v1 · assemble.js — 开箱即用的拼装器
// 已绑定全量画布与组件，直接 mountBoard(host, spec) 即可。
// 若产物只想带用到的少数组件（单文件课件、内联 HTML），
// 改用 assemble.core.js 的 createAssembler，自行传入 canvases / charts / texts。

import CATALOG, { CANVASES, CHARTS, TEXTS, SCENES, renderChart, renderText } from './catalog.js';
import { createAssembler, parseGrid } from './assemble.core.js';

const assembler = createAssembler({
  canvases: CANVASES,
  charts: { ...CHARTS, ...SCENES },
  texts: TEXTS,
  renderChart,
  renderText,
  forbiddenTerms: CATALOG.forbidden_terms,
});

export const { mountBoard, validate, lintSpec } = assembler;
export { parseGrid, createAssembler };
export { CHARTS, TEXTS, CANVASES, SCENES };
export default assembler;
