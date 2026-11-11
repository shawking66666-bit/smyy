// puzzle-v1 · texts/lead.js
// 紧跟标题后的一句话立论
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.lead",
    label: "导语",
    family: "text",
    summary: "紧跟标题后的一句话立论",
    req: ["text"],
    opt: {},
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["建议 ≤40 字；需要多点说明改用列表"],
    example: { type: "text.lead", text: "导语：先给结论　再展开依据" }
  };

export default (s, ctx) => h('p', { class: 'pz-lead', text: fill(s.text, ctx.vars) });
