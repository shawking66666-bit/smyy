// puzzle-v1 · texts/timelineText.js
// 按时间排列的关键节点
// 文案里的 {{var}} 由 ctx.vars 插值；字段契约见本文件 meta。

import { h, fill } from './_kit.js';

export const meta = {
    id: "text.timelineText",
    label: "事件轴",
    family: "text",
    summary: "按时间排列的关键节点",
    req: ["events"],
    opt: { "events[].time": "时间标签", "events[].label": "事件名", "events[].status": "'past' | 'now' | 'future'" },
    limits: {
      events: [2, 6]
    },
    sizes: { sm: "字号小档，用于顶部眉栏", md: "正文档", lg: "标题档", xl: "主视觉档", xs: "脚注档" },
    interact: [],
    pitfalls: ["status 缺省按 future 渲染", "节点超过 6 个纵向溢出"],
    example: {
      type: "text.timelineText",
      events: [
        { time: "t0", label: "起点事件", status: "past" },
        { time: "t4", label: "中间事件", status: "past" },
        { time: "t9", label: "当前节点", status: "now" },
        { time: "t12", label: "后续事件", status: "future" }
      ]
    }
  };

export default (s, ctx) => h('div', { class: 'pz-events' },
    (s.events || []).map((e, i) => h('div', { style: `--i:${i}`, 'data-status': e.status || 'future' },
      h('time', { text: fill(e.time, ctx.vars) }),
      h('span', { text: fill(e.label, ctx.vars) }),
    )));
