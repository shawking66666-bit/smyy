// puzzle-v1 · canvases/index.js — 画布底座的聚合入口
// 每块画布在 canvases/<id>.js 里自带槽位声明与一份填充示例。
// 新增画布：在 canvases/ 放一个单文件，然后在本文件补一行 import 与 MODS 一项。

import * as c_full_figure from './full-figure.js';
import * as c_hero_split from './hero-split.js';
import * as c_split_reverse from './split-reverse.js';
import * as c_compare_duo from './compare-duo.js';
import * as c_tri_panel from './tri-panel.js';
import * as c_dashboard_quad from './dashboard-quad.js';
import * as c_stage_narrative from './stage-narrative.js';
import * as c_stack_flow from './stack-flow.js';
import * as c_timeline_band from './timeline-band.js';
import * as c_pyramid_arg from './pyramid-arg.js';

// ── 第二批：版式另起一路，槽位结构与前 10 块不重合 ──
import * as c_rail_figure from './rail-figure.js';
import * as c_sandwich_notes from './sandwich-notes.js';
import * as c_figure_over_trio from './figure-over-trio.js';
import * as c_duo_over_caption from './duo-over-caption.js';
import * as c_bento_cross from './bento-cross.js';
import * as c_axis_symmetric from './axis-symmetric.js';
import * as c_column_pair from './column-pair.js';
import * as c_split_tall from './split-tall.js';
import * as c_deck_trio from './deck-trio.js';
import * as c_quote_anchor from './quote-anchor.js';

// ── 第三批：流式画布，高度跟随内容，给可滚动的单幕讲解用 ──
import * as c_single_act from './single-act.js';
import * as c_single_act_rail from './single-act-rail.js';
import * as c_single_act_duo from './single-act-duo.js';
import * as c_result_ledger from './result-ledger.js';

const MODS = [
  c_full_figure,
  c_hero_split,
  c_split_reverse,
  c_compare_duo,
  c_tri_panel,
  c_dashboard_quad,
  c_stage_narrative,
  c_stack_flow,
  c_timeline_band,
  c_pyramid_arg,
  c_rail_figure,
  c_sandwich_notes,
  c_figure_over_trio,
  c_duo_over_caption,
  c_bento_cross,
  c_axis_symmetric,
  c_column_pair,
  c_split_tall,
  c_deck_trio,
  c_quote_anchor,
  c_single_act,
  c_single_act_rail,
  c_single_act_duo,
  c_result_ledger,
];

export const CANVASES = MODS.map(m => m.canvas);
export const EXAMPLES = Object.fromEntries(MODS.map(m => [m.canvas.id, m.example]));
export const BY_ID = Object.fromEntries(CANVASES.map(c => [c.id, c]));
