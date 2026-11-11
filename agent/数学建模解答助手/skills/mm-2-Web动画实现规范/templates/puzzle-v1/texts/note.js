// puzzle-v1 · texts/note.js
// 补充说明或注意事项，也是「当前判断」的落地样式
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill, markEm } from './_kit.js';

export const meta = {
  id: 'text.note',
  label: '提示条',
  family: 'text',
  summary: '补充说明、计算口径或当前判断，跟着条件更新',
  req: ['text'],
  opt: {
    tone: "'info' | 'success' | 'warn' | 'plain'，决定配色",
    kind: "'source' | 'method' | 'judgment' | 'scope' | 'pending'，决定语义样式",
    label: '条首小徽标，写「高于全年日均」这类结论短语',
    title: '条内小标题，写口径名或来源',
    em: '要强调的片段，字符串或数组，命中处加深色',
    size: "'sm' | 'md'，在卡片里通常用 sm",
  },
  sizes: { xs: '脚注档', sm: '卡片内说明', md: '正文说明', lg: '重点说明', xl: '整幕结论' },
  interact: ['text-follows-condition'],
  pitfalls: [
    '一屏内不要放两条同色提示条，会互相稀释',
    '缺结果时用 pending 与「待验证」措辞，不要把占位符留在正文里',
  ],
  example: {
    type: 'text.note',
    kind: 'judgment',
    label: '高于全年日均',
    tone: 'success',
    text: '当月共 31 天，日均 362.23 人，比全年日均高 55.0%',
  },
};

export default (s, ctx) => {
  let live = { spec: s, vars: ctx.vars || {} };

  const chip = h('span', { class: 'pz-note__chip' });
  const title = h('b', { class: 'pz-note__title' });
  const copy = h('span');
  const body = h('div', { class: 'pz-note__body' }, title, copy);
  const root = h('div', { class: 'pz-note' }, chip, body);
  let previousText, previousEm;

  const paint = (spec, vars) => {
    root.dataset.tone = spec.tone || 'info';
    if (spec.kind) root.dataset.kind = spec.kind;
    else delete root.dataset.kind;
    root.dataset.size = spec.size || 'md';

    const label = spec.label ? fill(spec.label, vars) : '';
    chip.hidden = !label;
    if (label) chip.textContent = label;

    const t = spec.title ? fill(spec.title, vars) : '';
    title.hidden = !t;
    if (t) title.textContent = t;

    const text = fill(spec.text || '', vars);
    if (text !== previousText || spec.em !== previousEm) {
      if (spec.em) copy.replaceChildren(markEm(text, spec.em));
      else copy.textContent = text;
      previousText = text;
      previousEm = spec.em;
    }
  };

  paint(s, ctx.vars || {});

  root.__pzUpdate = (next, nextCtx) => {
    live = { spec: next, vars: nextCtx?.vars || live.vars };
    paint(live.spec, live.vars);
  };

  return root;
};
