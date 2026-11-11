// puzzle-v1 · scenes/index.js — 场景组件的聚合入口
// 每块场景在 scenes/<id>.js 里自带 meta 与渲染函数；新增场景在此补两行。

import * as s_grid from './grid.js';

const MODS = [s_grid];

export const SCENES = {};
export const META = {};

MODS.forEach(m => {
  m.default.meta = m.meta;
  SCENES[m.meta.id] = m.default;
  META[m.meta.id] = m.meta;
});

export const SCENE_IDS = Object.keys(SCENES);

export default SCENES;
