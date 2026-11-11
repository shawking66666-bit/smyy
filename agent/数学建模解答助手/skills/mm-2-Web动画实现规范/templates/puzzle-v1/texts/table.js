// puzzle-v1 · texts/table.js
// 行列对照，行数少时最清晰
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。
//
// 随条件定位：active_from 取当前条件值，active_map 把它翻成行键或行下标，
// 命中的行加 aria-current —— 表格自己不做判断，映射规则由本次动画配置给。

import { h, fill, richText } from './_kit.js';

export const meta = {
  id: 'text.table',
  label: '表格',
  family: 'text',
  summary: '行列对照，可随当前条件高亮对应行',
  req: ['head', 'rows'],
  opt: {
    'head[]': '表头文本',
    'rows[][]': '二维字符串数组；也可写 {cells, key, tone}，key 供高亮匹配',
    'active_from': "'cond' 表示取当前条件值，不给则不联动",
    'active': '直接指定高亮的行键或下标，优先级高于 active_from',
    'active_map': '{条件值: 行键或行下标}，条件值与行文本不一致时用它翻译',
    'highlight_col': '基准列下标，给淡金底',
    density: "'normal' | 'compact'",
    align: "'auto' 数字列右对齐 | 'left' 全左对齐",
    note: '表格下方脚注，写口径或数据来源',
    caption: '表格自带说明，显示在表格底部',
    max_height: '超出后限高滚动，默认按行数推断',
  },
  limits: { rows: [1, 14], cols: [2, 7] },
  sizes: { xs: '脚注档', sm: '卡片内嵌', md: '正文档', lg: '主视觉档', xl: '整幕表格' },
  interact: ['row-follows-condition'],
  pitfalls: [
    '行超过 8 行会限高滚动',
    '列数超过 6 时字号被压到不易读',
    'active_from 与 active_map 要成对给，否则当前行永远对不上',
  ],
  example: {
    type: 'text.table',
    head: ['区间', '天数', '总量', '日均'],
    density: 'compact',
    highlight_col: 3,
    active_from: 'cond',
    active_map: { 1: '一', 2: '二' },
    rows: [
      { cells: ['一', '59', '15,534', '263.29'], key: '一' },
      { cells: ['二', '61', '17,526', '287.31'], key: '二' },
      { cells: ['三', '61', '10,476', '171.74'], key: '三' },
    ],
    note: '日均 = 区间总量 ÷ 区间天数',
  },
};

// 行对象与数组两种写法统一成 {cells, key}
const rowOf = (row, i) => (Array.isArray(row)
  ? { cells: row, key: String(row[0] ?? i) }
  : { cells: row.cells || [], key: String(row.key ?? row.cells?.[0] ?? i) });

export default (s, ctx) => {
  let live = { spec: s, vars: ctx.vars || {} };

  const thead = h('thead');
  const tbody = h('tbody');
  const table = h('table', { class: 'pz-table' }, thead, tbody);
  const wrap = h('div', { class: 'pz-tablewrap' }, table);
  const noteEl = h('p', { class: 'pz-table__note' });
  const root = h('div', { class: 'pz-tablebox' }, wrap, noteEl);
  const cellText = new WeakMap();

  const activeKey = (spec, vars) => {
    if (spec.active != null) return String(spec.active);
    if (spec.active_from !== 'cond') return null;
    const v = vars?.cond?.value;
    if (v == null) return null;
    const mapped = spec.active_map?.[String(v)];
    return mapped == null ? String(v) : String(mapped);
  };

  const paint = (spec, vars) => {
    const rows = spec.rows || [];
    table.classList.toggle('pz-table--compact', spec.density === 'compact');
    wrap.style.setProperty('--tmax', spec.max_height || (rows.length > 8 ? '300px' : 'none'));

    const header = thead.rows[0] || thead.insertRow();
    const updateCells = (tr, cells, tag) => {
      while (tr.cells.length > cells.length) tr.deleteCell(-1);
      cells.forEach((cell, i) => {
        let node = tr.cells[i];
        if (!node) {
          node = h(tag, tag === 'th' ? { scope: 'col' } : {});
          tr.append(node);
        }
        node.classList.toggle('is-base', Number(spec.highlight_col) === i);
        const text = fill(cell == null ? '' : String(cell), vars);
        if (cellText.get(node) !== text) {
          node.replaceChildren(richText(text));
          cellText.set(node, text);
        }
      });
    };
    updateCells(header, spec.head || [], 'th');

    const key = activeKey(spec, vars);
    while (tbody.rows.length > rows.length) tbody.deleteRow(-1);
    rows.forEach((row, i) => {
      const { cells, key: rk } = rowOf(row, i);
      const on = key != null && (rk === key || String(i) === key);
      const tr = tbody.rows[i] || tbody.insertRow();
      tr.style.setProperty('--i', i);
      if (on) tr.setAttribute('aria-current', 'true');
      else tr.removeAttribute('aria-current');
      if (row.tone) tr.dataset.tone = row.tone;
      else delete tr.dataset.tone;
      updateCells(tr, cells, 'td');
    });

    const cap = spec.caption || spec.note;
    noteEl.hidden = !cap;
    if (cap) noteEl.replaceChildren(richText(fill(cap, vars)));
  };

  paint(s, ctx.vars || {});

  // 高亮只切 aria-current 与文字，表格结构不动，行高与列宽都不跳
  root.__pzUpdate = (next, nextCtx) => {
    live = { spec: next, vars: nextCtx?.vars || live.vars };
    paint(live.spec, live.vars);
  };

  return root;
};
