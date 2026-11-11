// puzzle-v1 · canvases/single-act-rail.js — 单幕讲解（侧栏跟随）
// 结构与 single-act 不同：主图左边占主区，右栏在滚动时留在视野里，
// 读结论不用来回翻；证据区在下，按需增删卡片。
//
// 行结构
//   ① open   通栏      1–2  text.heading / text.lead / text.pills
//   ② main   左 2.1 : 右 1，行高 360
//        figure  1 chart.*            ← 主图，占主区
//        rail    1–4 任意文本         ← 侧栏，sticky，随时读得到
//   ③ evidence 两列    0–3 + 0–3   text.table / text.note / text.formula / text.list
//   ④ foot   通栏      0–2  text.source / text.note
//
// 与 single-act 的分工：结论要给得急、篇幅不长时用这块；
// 一段话读不完（需要有序的证据链）时改用 single-act 的通栏顺序。

export const canvas = {
  id: 'single-act-rail',
  label: '单幕·侧栏',
  intent: '主图占主区，结论贴在侧栏一路跟着，证据与口径放在下面',
  best_for: ['结构讲解', '关系与路径', '结论先行再加证据'],
  layout: 'flow',
  frame: 'bare',
  grid: 'open / main / evidence / foot',
  flow: {
    rows: [
      { id: 'open', slots: ['open'] },
      { id: 'main', slots: ['figure', 'rail'], h: 360, cols: 'minmax(0, 2.1fr) minmax(0, 1fr)' },
      { id: 'evidence', slots: ['evA', 'evB'] },
      { id: 'foot', slots: ['foot'] },
    ],
  },
  slots: [
    { id: 'open', role: 'text', accepts: ['text.heading', 'text.lead', 'text.pills', 'text.badge'], size: 'lg', min: 1, max: 2 },
    { id: 'figure', role: 'figure', accepts: ['chart.*', 'scene.*'], size: 'xl', min: 1, max: 1 },
    { id: 'rail', role: 'text', accepts: ['text.*'], size: 'sm', min: 1, max: 4, sticky: true },
    { id: 'evA', role: 'any', accepts: ['text.table', 'text.note', 'text.para', 'text.list', 'text.steps', 'text.formula', 'text.definition'], size: 'sm', min: 0, max: 3 },
    { id: 'evB', role: 'any', accepts: ['text.table', 'text.note', 'text.para', 'text.list', 'text.steps', 'text.formula', 'text.definition'], size: 'sm', min: 0, max: 3 },
    { id: 'foot', role: 'text', accepts: ['text.source', 'text.note'], size: 'xs', min: 0, max: 2 },
  ],
  motion: '主图先落位，侧栏三块错峰 80ms 依次淡入；拖动时只有选中层与侧栏读数在变',
  avoid: '侧栏超过四块会盖住主图下缘；结论一长就改用 single-act 的通栏顺序',
  height: 0,
};

// 选中节点 → 侧栏读数与判断；图本身不换数据，只换「讲谁」
export const example = {
  canvas: 'single-act-rail',
  link: {
    id: 'node',
    label: '选节点',
    missing: '该节点暂无对应结论',
    options: [
      { value: '枢纽', label: '枢纽', result: { degree: 5, share: '71%', note: '枢纽连着五条边，去掉它网络会断成两片' } },
      { value: '边缘甲', label: '边缘甲', result: { degree: 2, share: '24%', note: '边缘甲只挂在枢纽上，通路依赖单点' } },
      { value: '边缘乙', label: '边缘乙', result: { degree: 1, share: '11%', note: '边缘乙是最末梢，断一头即失联' } },
    ],
  },
  slots: {
    open: [{
      type: 'text.heading',
      kicker: 'STRUCTURE',
      title: '先看谁连着谁，再决定从哪下手',
      sub: '点图上任意节点，右侧读数与判断跟着换；结论不用翻页去对',
    }],
    figure: [{
      type: 'chart.network',
      caption: '节点与通路',
      sub: '点节点即选中',
      nodes: [
        { id: 'h', label: '枢纽', x: 0.42, y: 0.5, group: 0 },
        { id: 'a', label: '边缘甲', x: 0.08, y: 0.16, group: 1 },
        { id: 'b', label: '边缘乙', x: 0.08, y: 0.84, group: 1 },
        { id: 'c', label: '支点丙', x: 0.78, y: 0.24, group: 2 },
        { id: 'd', label: '支点丁', x: 0.78, y: 0.76, group: 2 },
      ],
      links: [
        { from: 'a', to: 'h', weight: 2 },
        { from: 'b', to: 'h', weight: 1 },
        { from: 'h', to: 'c', weight: 2 },
        { from: 'h', to: 'd', weight: 1 },
        { from: 'a', to: 'b', weight: 1 },
      ],
    }],
    rail: [
      { type: 'text.note', kind: 'judgment', label: '当前判断', size: 'sm', text: '{{result.note}}' },
      { type: 'text.kpi', variant: 'compact', label: '连接数', value: '{{result.degree}}', unit: '条', foot: '按当前选中的节点统计' },
      { type: 'text.kpi', variant: 'compact', label: '通路占比', value: '{{result.share}}', tone: 'blue', foot: '该节点承载的通路权重份额' },
    ],
    evA: {
      card: { variant: 'evidence', title: '边与权重', sub: '按权重降序' },
      items: [{
        type: 'text.table',
        head: ['起', '止', '权重'],
        density: 'compact',
        align: 'auto',
        rows: [['边缘甲', '枢纽', '2'], ['枢纽', '支点丙', '2'], ['边缘乙', '枢纽', '1'], ['枢纽', '支点丁', '1'], ['边缘甲', '边缘乙', '1']],
      }],
    },
    evB: {
      card: { variant: 'constraint', title: '读图口径' },
      items: [
        { type: 'text.list', items: ['权重按通路承载量折算为整数档', '只统计双向可达的边', '孤立节点不进图'] },
      ],
    },
    foot: [{ type: 'text.source', text: '示例数据 · 仅用于版式预览' }],
  },
};

export default canvas;
