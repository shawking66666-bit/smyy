// puzzle-v1 · texts/formula.js
// 独立展示一个表达式，术语可绑定高亮
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill, mathNode } from './_kit.js';

export const meta = {
    id: "text.formula",
    label: "公式块",
    family: "text",
    summary: "独立展示一个表达式，术语可绑定高亮",
    req: ["expr"],
    opt: { terms: "需高亮的符号数组，须在 expr 中出现", caption: "公式下方说明" },
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["复杂公式用 $$…$$，Unicode 表达式可继续用 terms 绑定高亮", "terms 未命中时静默不高亮"],
    example: {
      type: "text.formula",
      expr: "f(x) = a·x² + b·x + c",
      terms: ["a", "b", "c"],
      caption: "terms 可绑定高亮　无需外部公式库"
    }
  };

export default (s, ctx) => {
    const code = h('code');
    const expr = fill(s.expr, ctx.vars);
    const math = mathNode(expr.trim());
    const terms = s.terms || [];
    if (math) code.append(math);
    else if (!terms.length) code.textContent = expr;
    else {
      const re = new RegExp(`(${terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'g');
      expr.split(re).forEach(part => {
        if (!part) return;
        code.append(terms.includes(part) ? h('span', { class: 'term', 'data-term': part, text: part }) : document.createTextNode(part));
      });
    }
    return h('div', { class: 'pz-formula' }, code, s.caption ? h('small', { text: fill(s.caption, ctx.vars) }) : null);
  };
