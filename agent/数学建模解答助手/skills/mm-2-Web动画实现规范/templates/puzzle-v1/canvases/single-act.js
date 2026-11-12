// puzzle-v1 · canvases/single-act.js — 单幕讲解（标准流）
// 一屏装不下就滚动：开场 → 主图 → 操作与反馈 → 证据与方法 → 出处。
// 与 grid 画布的区别是高度跟随内容，主图行单独给高度，阅读顺序即 DOM 顺序。
//
// 行结构（自上而下，通栏）
//   ① open     role=text    size=lg  数量 1–2  text.heading / text.lead / text.pills
//   ② figure   role=figure  size=xl  数量 1–1  chart.*      行高 340，卡片变体 figure
//   ③ op       role=any     size=md  数量 1–6  text.slider / text.kpiRow / text.note
//   ④ evA evB  role=any     size=sm  数量 0–3  text.table / text.note / text.para / text.list
//   ⑤ evC evD  可选的第二排证据卡
//   ⑥ foot     role=text    size=xs  数量 0–2  text.source / text.note
//
// 卡片（槽位级）：给槽位值写成 { card: {variant,title,sub}, items: [...] } 即可。
// 变体：figure / op / evidence / formula / constraint / conclusion / hint。

import operationWidgets from './single-act-op.json' with { type: 'json' };

export const canvas = {
  id: 'single-act',
  label: '单幕讲解',
  intent: '一屏读不完的一问：主图在上，操作与读数居中，证据与方法在下',
  best_for: ['单问完整讲解', '时段读数', '结论与依据同幕'],
  layout: 'flow',
  frame: 'bare',
  grid: 'open / figure / op / evidence / foot',
  flow: {
    rows: [
      { id: 'open', slots: ['open'] },
      { id: 'main', slots: ['figure'], h: 340 },
      { id: 'op', slots: ['op'] },
      { id: 'evidence', slots: ['evA', 'evB'] },
      { id: 'evidence-more', slots: ['evC', 'evD'] },
      { id: 'foot', slots: ['foot'] },
    ],
  },
  slots: [
    { id: 'open', role: 'text', accepts: ['text.heading', 'text.lead', 'text.pills', 'text.badge'], size: 'lg', min: 1, max: 2 },
    { id: 'figure', role: 'figure', accepts: ['chart.*', 'scene.*'], size: 'xl', min: 1, max: 1 },
    { id: 'op', role: 'any', accepts: operationWidgets, size: 'md', min: 1, max: 6 },
    { id: 'evA', role: 'any', accepts: ['text.table', 'text.note', 'text.para', 'text.list', 'text.steps', 'text.definition', 'text.formula'], size: 'sm', min: 0, max: 3 },
    { id: 'evB', role: 'any', accepts: ['text.table', 'text.note', 'text.para', 'text.list', 'text.steps', 'text.definition', 'text.formula'], size: 'sm', min: 0, max: 3 },
    { id: 'evC', role: 'any', accepts: ['text.table', 'text.note', 'text.para', 'text.list', 'text.steps', 'text.definition', 'text.formula'], size: 'sm', min: 0, max: 3 },
    { id: 'evD', role: 'any', accepts: ['text.table', 'text.note', 'text.para', 'text.list', 'text.steps', 'text.definition', 'text.formula'], size: 'sm', min: 0, max: 3 },
    { id: 'foot', role: 'text', accepts: ['text.source', 'text.note'], size: 'xs', min: 0, max: 2 },
  ],
  motion: '主图先落位，滑杆与读数错峰 60ms；拖动时只有选中层位移，数据层不重绘',
  avoid: '主图放两张会分不清哪张是主角；仅需要一排证据时省略 evC / evD',
  height: 0,
};

// 主图：四个序次的观测值与基准值。各档位的 series 完全相同，
// 只有 mark（游标）不同——这样切换档位时数据层不重画，游标滑过去即可。
const fig = at => ({
  card: { variant: 'figure', title: '各序次观测值', sub: '同一基准下比较' },
  items: [{
    type: 'chart.line',
    x_label: '序次',
    y_label: '读数',
    mark: { x: at, style: 'dashed', label: `第 ${at} 档`, baseline: { y: 14, label: '基准' } },
    series: [
      { label: '观测值', points: [{ x: 1, y: 12 }, { x: 2, y: 18 }, { x: 3, y: 15 }, { x: 4, y: 24 }] },
      { label: '基准值', color_index: 1, points: [{ x: 1, y: 14 }, { x: 2, y: 14 }, { x: 3, y: 14 }, { x: 4, y: 14 }] },
    ],
  }],
});

export const example = {
  canvas: 'single-act',
  link: {
    id: 'slot',
    label: '比较档位',
    ui: false,
    missing: '该档位暂无对应结论',
    options: [
      { value: 1, label: '第 1 档', result: { reading: 12, diff: '−14%', rank: 3, note: '第 1 档低于基准，偏差在允许范围内' },
        patch: { slots: { figure: fig(1) } } },
      { value: 2, label: '第 2 档', result: { reading: 18, diff: '+29%', rank: 1, note: '第 2 档是四档里的高点，主要由一次性因素推高' },
        patch: { slots: { figure: fig(2) } } },
      { value: 3, label: '第 3 档', result: { reading: 15, diff: '+7%', rank: 2, note: '第 3 档略高于基准，与第 2 档的差距在收窄' },
        patch: { slots: { figure: fig(3) } } },
    ],
  },
  slots: {
    open: [
      {
        type: 'text.heading',
        kicker: 'SINGLE ACT',
        title: '先看整体走向，再逐档读出差异',
        sub: '四个序次上的观测值可以横向比较，选中档位后下方读数与判断同步更新',
      },
    ],
    figure: fig(2),
    op: {
      card: { variant: 'op', title: '逐档读图', sub: '拖动即切换' },
      items: [
        { type: 'text.slider', label: '比较档位', items: [{ value: 1, label: '1' }, { value: 2, label: '2' }, { value: 3, label: '3' }] },
        {
          type: 'text.kpiRow',
          variant: 'compact',
          items: [
            { label: '本档读数', value: '{{result.reading}}', unit: '点' },
            { label: '相对基准', value: '{{result.diff}}' },
            { label: '档内排名', value: '{{result.rank}}', unit: '/ 4' },
            { label: '样本量', value: 12, unit: '次' },
          ],
        },
        { type: 'text.note', kind: 'judgment', label: '当前判断', size: 'sm', text: '{{result.note}}' },
      ],
    },
    evA: {
      card: { variant: 'evidence', title: '逐档汇总', sub: '当前档位高亮' },
      items: [
        {
          type: 'text.table',
          head: ['档位', '读数', '相对基准'],
          density: 'compact',
          highlight_col: 2,
          active_from: 'cond',
          rows: [['1', '12', '−14%'], ['2', '18', '+29%'], ['3', '15', '+7%']],
        },
      ],
    },
    evB: {
      card: { variant: 'constraint', title: '口径与假设' },
      items: [
        { type: 'text.list', items: ['读数按同一口径折算后再比较', '样本不足的档位只作参考', '基准值取各档均值'] },
      ],
    },
    foot: [{ type: 'text.source', text: '示例数据 · 仅用于版式预览' }],
  },
};

export default canvas;
