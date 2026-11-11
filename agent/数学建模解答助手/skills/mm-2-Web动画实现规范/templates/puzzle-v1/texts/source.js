// puzzle-v1 · texts/source.js
// 数据来源与口径声明
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.source",
    label: "来源",
    family: "text",
    summary: "数据来源与口径声明",
    req: ["text"],
    opt: {},
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["放在画布 foot 槽位，字号已最小"],
    example: { type: "text.source", text: "来源：合成示例　仅用于渲染验证" }
  };

export default (s, ctx) => h('div', { class: 'pz-source', text: fill(s.text, ctx.vars) });
