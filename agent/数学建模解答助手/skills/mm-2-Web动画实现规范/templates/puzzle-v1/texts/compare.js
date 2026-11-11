// puzzle-v1 · texts/compare.js
// 两种方案或两个口径的并置
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.compare",
    label: "左右对照",
    family: "text",
    summary: "两种方案或两个口径的并置",
    req: ["left", "right"],
    opt: { mark: "中间符号，默认「对比」", highlight: "'left' | 'right'，高亮一侧" },
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["两侧字数差距过大会显得失衡"],
    example: { type: "text.compare", left: "左侧词条", right: "右侧词条", highlight: "right" }
  };

export default (s, ctx) => h('div', { class: 'pz-cmp' },
    h('div', { class: s.highlight === 'left' ? 'is-hl' : '', text: fill(s.left, ctx.vars) }),
    h('i', { text: s.mark || '对比' }),
    h('div', { class: s.highlight === 'right' ? 'is-hl' : '', text: fill(s.right, ctx.vars) }));
