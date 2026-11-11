// puzzle-v1 · texts/divider.js
// 分隔两块内容，承载一个关系标记
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.divider",
    label: "关系符",
    family: "text",
    summary: "分隔两块内容，承载一个关系标记",
    req: [],
    opt: { char: "中间符号，默认 →", caption: "符号下方说明" },
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["只用于画布的中栏或行间，不要单独占一屏"],
    example: { type: "text.divider", char: "对比", caption: "同尺度" }
  };

export default (s, ctx) => h('div', { class: 'pz-divider' },
    h('b', { text: s.char || '→' }),
    s.caption ? h('small', { text: fill(s.caption, ctx.vars) }) : null);
