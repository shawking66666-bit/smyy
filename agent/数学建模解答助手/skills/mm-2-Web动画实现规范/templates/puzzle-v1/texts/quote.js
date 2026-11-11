// puzzle-v1 · texts/quote.js
// 需要强调立场或来源的一句话
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.quote",
    label: "引用",
    family: "text",
    summary: "需要强调立场或来源的一句话",
    req: ["text"],
    opt: { cite: "出处" },
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["引号由组件自动加，text 里不要再写"],
    example: { type: "text.quote", text: "引用一段已审核的结论原文", cite: "来源说明" }
  };

export default (s, ctx) => h('blockquote', { class: 'pz-quote', text: `“${fill(s.text, ctx.vars)}”` },
    s.cite ? h('cite', { text: fill(s.cite, ctx.vars) }) : null);
