// puzzle-v1 · canvases/single-act-duo.js — 单幕讲解（双图对照）
// 两张图并排、共用同一把尺子，游标停在同一个月；下面一行给判断与逐项表。
//
// 行结构
//   ① open   通栏       1–2  text.heading / text.lead
//   ② pair   1fr : 1fr，行高 320
//        figA  1 chart.*   ← 左图（方案甲 / 改前）
//        figB  1 chart.*   ← 右图（方案乙 / 改后），y_domain 必须与左图一致
//   ③ op     通栏       1–5  text.slider / text.kpiRow / text.note
//   ④ judge  1.05fr : 1fr
//        verdict 1–2  text.note / text.para   ← 判断
//        table   1    text.table            ← 逐项对照
//   ⑤ foot   通栏       0–2  text.source / text.note
//
// 关键约束：两张图的 y_domain 要显式写成同一个区间。
// 自动定域会让两张图各自拉伸，看上去差不多的柱子其实是两个尺度——对照就失真了。

export const canvas = {
  id: 'single-act-duo',
  label: '单幕·对照',
  intent: '两张图同尺同游标，下面直接给判断与逐项差异',
  best_for: ['方案对照', '改前改后', '两种口径同屏'],
  layout: 'flow',
  frame: 'bare',
  grid: 'open / pair / op / judge / foot',
  flow: {
    rows: [
      { id: 'open', slots: ['open'] },
      { id: 'pair', slots: ['figA', 'figB'], h: 320, cols: 'minmax(0,1fr) minmax(0,1fr)' },
      { id: 'op', slots: ['op'] },
      { id: 'judge', slots: ['verdict', 'table'], cols: 'minmax(0,1.05fr) minmax(0,1fr)' },
      { id: 'foot', slots: ['foot'] },
    ],
  },
  slots: [
    { id: 'open', role: 'text', accepts: ['text.heading', 'text.lead', 'text.pills'], size: 'lg', min: 1, max: 2 },
    { id: 'figA', role: 'figure', accepts: ['chart.*', 'scene.*'], size: 'lg', min: 1, max: 1 },
    { id: 'figB', role: 'figure', accepts: ['chart.*', 'scene.*'], size: 'lg', min: 1, max: 1 },
    { id: 'op', role: 'any', accepts: ['text.slider', 'text.kpiRow', 'text.kpi', 'text.note', 'text.pills'], size: 'md', min: 1, max: 5 },
    { id: 'verdict', role: 'any', accepts: ['text.note', 'text.para', 'text.kpi', 'text.list'], size: 'md', min: 1, max: 2 },
    { id: 'table', role: 'any', accepts: ['text.table'], size: 'sm', min: 1, max: 1 },
    { id: 'foot', role: 'text', accepts: ['text.source', 'text.note'], size: 'xs', min: 0, max: 2 },
  ],
  motion: '两图同时落位（同尺才有可比性），滑杆与判断卡延后 90ms；切换时两张图的游标一起走',
  avoid: '两张图不写同一个 y_domain 就别并排；图注超过两行改用上下叠放',
  height: 0,
};

// 两张图共用同一纵轴区间，marks 落在同一段上
const Y_DOMAIN = [0, 34];
const ptsA = [{ x: 1, y: 18 }, { x: 2, y: 26 }, { x: 3, y: 21 }];
const ptsB = [{ x: 1, y: 24 }, { x: 2, y: 31 }, { x: 3, y: 22 }];

function pairA(at) {
  return {
    type: 'chart.line',
    caption: '方案甲',
    sub: '原口径',
    x_label: '段',
    y_label: '读数',
    y_domain: Y_DOMAIN,
    series: [{ label: '方案甲', points: ptsA }],
    mark: { x: at, style: 'dashed', label: `第 ${at} 段` },
  };
}

function pairB(at) {
  return {
    type: 'chart.line',
    caption: '方案乙',
    sub: '新口径',
    x_label: '段',
    y_label: '读数',
    y_domain: Y_DOMAIN,
    series: [{ label: '方案乙', color_index: 1, points: ptsB }],
    mark: { x: at, style: 'dashed', label: `第 ${at} 段` },
  };
}

export const example = {
  canvas: 'single-act-duo',
  link: {
    id: 'stage',
    label: '看哪一段',
    ui: false,
    missing: '该段暂无对照结论',
    options: [
      { value: 1, label: '起始段', result: { a: 18, b: 24, diff: '+33%', note: '起始段方案乙更高，差异主要来自基线设定' },
        patch: { slots: { figA: pairA(1), figB: pairB(1) } } },
      { value: 2, label: '中段', result: { a: 26, b: 31, diff: '+19%', note: '中段差距收窄，两条曲线开始贴拢' },
        patch: { slots: { figA: pairA(2), figB: pairB(2) } } },
      { value: 3, label: '末段', result: { a: 21, b: 22, diff: '+5%', note: '末段几乎重合，方案差异在尾段消失' },
        patch: { slots: { figA: pairA(3), figB: pairB(3) } } },
    ],
  },
  slots: {
    open: [{
      type: 'text.heading',
      kicker: 'COMPARE',
      title: '同一把尺子上，两套方案差在哪一段',
      sub: '两图共用纵轴区间与游标；拖动滑杆看每一段的具体差值',
    }],
    figA: pairA(1),
    figB: pairB(1),
    op: {
      card: { variant: 'op', title: '逐段对照', sub: '拖动切换' },
      items: [
        { type: 'text.slider', label: '观察段', items: [{ value: 1, label: '起始' }, { value: 2, label: '中段' }, { value: 3, label: '末段' }] },
        { type: 'text.kpiRow', variant: 'compact', items: [
          { label: '方案甲', value: '{{result.a}}', unit: '点', tone: 'blue' },
          { label: '方案乙', value: '{{result.b}}', unit: '点' },
          { label: '相对差', value: '{{result.diff}}', tone: 'gold' },
        ] },
      ],
    },
    verdict: { type: 'text.note', kind: 'judgment', label: '当前判断', text: '{{result.note}}' },
    table: {
      type: 'text.table',
      head: ['段', '方案甲', '方案乙', '差值'],
      density: 'compact',
      align: 'auto',
      active_from: 'cond',
      active_map: { 1: '起始段', 2: '中段', 3: '末段' },
      rows: [['起始段', '18', '24', '+6'], ['中段', '26', '31', '+5'], ['末段', '21', '22', '+1']],
      note: '差值为方案乙减方案甲',
    },
    foot: [{ type: 'text.source', text: '示例数据 · 仅用于版式预览' }],
  },
};

export default canvas;
