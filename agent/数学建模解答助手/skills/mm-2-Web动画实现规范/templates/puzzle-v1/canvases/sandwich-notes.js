// puzzle-v1 · canvases/sandwich-notes.js — 图文夹注
// 主图居中占据大部分宽度，两侧各一条窄注夹住
// 适用：图需要边读边注、口径声明、关键点旁注
// 注意：两侧写长句会把主图压成细条，夹注只放短语与标记
//
// 槽位（grid: lead / figure / side）
//   lead        role=text    size=sm  数量 1–2  可放 text.heading, text.lead, text.para
//   figure      role=figure  size=xl  数量 1–1  可放 chart.*
//   side        role=text    size=xs  数量 1–3  可放 text.note, text.definition, text.badge, text.list

export const canvas = {
  id: "sandwich-notes",
  label: "图文夹注",
  intent: "主图居中占主势，左右窄注贴边说明",
  best_for: ["边读边注", "口径声明", "关键点旁注"],
  grid: "lead / figure / side",
  grid_css: "\"lead figure side\" 1fr / .58fr 2.04fr .58fr",
  slots: [
    {
      id: "lead",
      role: "text",
      accepts: ["text.heading", "text.lead", "text.para"],
      size: "sm",
      min: 1,
      max: 2
    },
    {
      id: "figure",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "xl",
      min: 1,
      max: 1
    },
    {
      id: "side",
      role: "text",
      accepts: ["text.note", "text.definition", "text.badge", "text.list"],
      size: "xs",
      min: 1,
      max: 3
    }
  ],
  motion: "主图先行居中展开，两侧夹注由外向内 60ms 收拢落位",
  avoid: "两侧写长句会把主图压成细条，夹注只放短语与标记",
  frame: 'paper',
  height: 600
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "sandwich-notes",
  slots: {
    lead: [
      {
        type: "text.heading",
        kicker: "Composition",
        title: "三段来源的累计构成",
        sub: "按段序逐段相加"
      },
      { type: "text.lead", text: "主图承担趋势　两侧只放读数与口径" }
    ],
    figure: [
      {
        type: "chart.areaStack",
        caption: "各来源的累计贡献",
        x_label: "段序",
        y_label: "累计量",
        series: [
          {
            label: "来源甲",
            points: [{ x: 1, y: 6 }, { x: 2, y: 10 }, { x: 3, y: 13 }, { x: 4, y: 17 }]
          },
          {
            label: "来源乙",
            points: [{ x: 1, y: 3 }, { x: 2, y: 5 }, { x: 3, y: 7 }, { x: 4, y: 9 }]
          }
        ]
      }
    ],
    side: [
      { type: "text.note", tone: "info", text: "夹注只放短语　长句会压缩主图" },
      { type: "text.definition", term: "累计口径", body: "按段序逐段相加　不回溯修正" },
      { type: "text.badge", text: "已复核", tone: "" }
    ]
  }
};

export default canvas;
