// puzzle-v1 · canvases/timeline-band.js — 时间带
// 横向时间轴承载事件与决策，图作为背景证据
// 适用：时序演化、阶段决策、关键节点
// 注意：事件与图上时刻不对应，等于画了条装饰线
//
// 槽位（grid: head / figure / events）
//   head        role=text    size=sm  数量 1–2  可放 text.heading, text.badge
//   figure      role=figure  size=lg  数量 1–1  可放 chart.gantt, chart.line, chart.area, chart.bar
//   events      role=text    size=sm  数量 1–2  可放 text.timelineText, text.list, text.note

export const canvas = {
  id: "timeline-band",
  label: "时间带",
  intent: "横向时间轴承载事件与决策，图作为背景证据",
  best_for: ["时序演化", "阶段决策", "关键节点"],
  grid: "head / figure / events",
  grid_css: "\"head\" auto \"figure\" 1fr \"events\" auto / 1fr",
  slots: [
    {
      id: "head",
      role: "text",
      accepts: ["text.heading", "text.badge"],
      size: "sm",
      min: 1,
      max: 2
    },
    {
      id: "figure",
      role: "figure",
      accepts: ["chart.gantt", "chart.line", "chart.area", "chart.bar"],
      size: "lg",
      min: 1,
      max: 1
    },
    {
      id: "events",
      role: "text",
      accepts: ["text.timelineText", "text.list", "text.note"],
      size: "sm",
      min: 1,
      max: 2
    }
  ],
  motion: "时间游标自左向右推进，事件卡在游标到达时升起",
  avoid: "事件与图上时刻不对应，等于画了条装饰线",
  frame: 'paper',
  height: 620
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "timeline-band",
  slots: {
    head: [
      { type: "text.heading", kicker: "Timeline", title: "关键节点与对应区间" },
      { type: "text.badge", text: "三阶段", tone: "mute" }
    ],
    figure: [
      {
        type: "chart.gantt",
        lanes: [{ id: 0, label: "阶段甲" }, { id: 1, label: "阶段乙" }, { id: 2, label: "阶段丙" }],
        bars: [
          { lane: 0, start: 0, end: 4, label: "准备" },
          { lane: 1, start: 3, end: 9, label: "推进" },
          { lane: 2, start: 8, end: 12, label: "收束" }
        ],
        x_min: 0,
        x_max: 12,
        cursor: 9
      }
    ],
    events: [
      {
        type: "text.timelineText",
        events: [
          { time: "t0", label: "输入固定", status: "past" },
          { time: "t4", label: "阶段甲完成", status: "past" },
          { time: "t9", label: "当前节点", status: "now" },
          { time: "t12", label: "结果封存", status: "future" }
        ]
      }
    ]
  }
};

export default canvas;
