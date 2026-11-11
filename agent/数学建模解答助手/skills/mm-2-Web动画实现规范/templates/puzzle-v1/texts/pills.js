// puzzle-v1 · texts/pills.js
// 一行短标签，做分类型元信息
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.pills",
    label: "标签",
    family: "text",
    summary: "一行短标签，做分类型元信息",
    req: ["items"],
    opt: { "items[]": "字符串或 {text}" },
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["单个标签超过 10 字会换行"],
    example: {
      type: "text.pills",
      items: ["标签一", "标签二", "标签三", "标签四"]
    }
  };

export default (s, ctx) => h('div', { class: 'pz-pills' },
    (s.items || []).map(t => h('span', { text: fill(typeof t === 'string' ? t : t.text, ctx.vars) })));
