// puzzle-v1 · texts/definition.js
// 术语与释义成对出现
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.definition",
    label: "定义卡",
    family: "text",
    summary: "术语与释义成对出现",
    req: ["term", "body"],
    opt: {},
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["body 建议 ≤60 字，过长改成段落"],
    example: { type: "text.definition", term: "术语名", body: "术语的中性解释　不含具体题目信息" }
  };

export default (s, ctx) => h('dl', { class: 'pz-def' },
    h('dt', { text: fill(s.term, ctx.vars) }),
    h('dd', { text: fill(s.body, ctx.vars) }));
