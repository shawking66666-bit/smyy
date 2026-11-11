// puzzle-v1 · texts/para.js
// 正文，可局部高亮关键词
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill, richText } from './_kit.js';

export const meta = {
    id: "text.para",
    label: "段落",
    family: "text",
    summary: "正文，可局部高亮关键词",
    req: ["text"],
    opt: { em: "要高亮的子串，字符串或字符串数组" },
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["em 是子串匹配，短词会误伤其他词"],
    example: {
      type: "text.para",
      text: "段落支持 {{alias}} 插值　关键字可用 em 高亮",
      em: ["em 高亮"]
    }
  };

export default (s, ctx) => h('p', { class: 'pz-para' }, richText(fill(s.text, ctx.vars), s.em));
