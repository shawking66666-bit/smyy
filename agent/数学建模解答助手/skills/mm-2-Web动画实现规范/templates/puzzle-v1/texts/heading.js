// puzzle-v1 · texts/heading.js
// 一屏的主标题，可带眉标与副标题
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.heading",
    label: "标题组",
    family: "text",
    summary: "一屏的主标题，可带眉标与副标题",
    req: ["title"],
    opt: { kicker: "眉标，全大写短标签", title: "主标题，建议 ≤22 字", sub: "副标题，一句话补充" },
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["title 超过 22 字会挤占正文空间", "kicker 与 sub 同时给时视觉重心偏上，二者取一更好"],
    example: { type: "text.heading", kicker: "Section", title: "标题组：一句可核对的主张", sub: "副标题补充适用条件与范围" }
  };

export default (s, ctx) => h('div', { class: 'pz-head' },
    s.kicker ? h('div', { class: 'pz-kicker', text: fill(s.kicker, ctx.vars) }) : null,
    h('h2', { class: 'pz-title', text: fill(s.title, ctx.vars) }),
    s.sub ? h('div', { class: 'pz-sub', text: fill(s.sub, ctx.vars) }) : null,
  );
