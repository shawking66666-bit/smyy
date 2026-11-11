// puzzle-v1 · texts/badge.js
// 极短的状态或类别标记
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.badge",
    label: "徽标",
    family: "text",
    summary: "极短的状态或类别标记",
    req: ["text"],
    opt: { tone: "配色档位" },
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["超过 6 字会拉宽成胶囊，建议 ≤4 字"],
    example: { type: "text.badge", text: "已核对", tone: "" }
  };

export default (s, ctx) => h('span', { class: 'pz-badge', 'data-tone': s.tone || '', text: fill(s.text, ctx.vars) });
