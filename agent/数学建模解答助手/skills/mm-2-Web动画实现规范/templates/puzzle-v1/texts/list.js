// puzzle-v1 · texts/list.js
// 并列要点，可编号或自定义符号
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.list",
    label: "列表",
    family: "text",
    summary: "并列要点，可编号或自定义符号",
    req: ["items"],
    opt: { ordered: "true 用序号，默认用圆点", "items[].mark": "自定义前导符号" },
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["条目文字超过两行建议拆成多个短项"],
    example: {
      type: "text.list",
      ordered: true,
      items: ["第一条要点", "第二条要点", "第三条要点"]
    }
  };

export default (s, ctx) => {
    const items = s.items || [];
    return h('ul', { class: 'pz-list' },
      items.map((it, i) => {
        const text = typeof it === 'string' ? it : it.text;
        const mark = typeof it === 'object' && it.mark ? it.mark : s.ordered ? String(i + 1) : '·';
        return h('li', { style: `--i:${i}`, 'data-mark': mark, text: fill(text, ctx.vars) });
      }));
  };
