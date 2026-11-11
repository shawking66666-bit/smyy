// puzzle-v1 · texts/steps.js
// 有序流程，可高亮当前步
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.steps",
    label: "步骤条",
    family: "text",
    summary: "有序流程，可高亮当前步",
    req: ["steps"],
    opt: { active: "当前步索引，0 起", "steps[].label": "步骤名", "steps[].hint": "步骤补充" },
    limits: {
      steps: [2, 6]
    },
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["超过 6 步横向会挤，改纵向列表"],
    example: {
      type: "text.steps",
      active: 1,
      steps: [
        { label: "第一步", hint: "确认输入" },
        { label: "第二步", hint: "核验口径" },
        { label: "第三步", hint: "汇总" },
        { label: "第四步", hint: "定论" }
      ]
    }
  };

export default (s, ctx) => {
    const active = s.active ?? -1;
    return h('ol', { class: 'pz-steps' },
      (s.steps || []).map((st, i) => h('li', { class: i === active ? 'is-on' : '' },
        h('b', { text: fill(st.label, ctx.vars) }),
        st.hint ? h('small', { text: fill(st.hint, ctx.vars) }) : null,
      )));
  };
