// puzzle-v1 · canvases/rail-figure.js — 侧栏图证
// 一条窄侧栏放标题与读数，右侧整块宽度留给主图
// 适用：单指标展开、图与读数同源、总览页
// 注意：侧栏超过四项会与主图抢高度，宁可减项不缩字号
//
// 槽位（grid: rail / figure）
//   rail        role=text    size=sm  数量 1–4  可放 text.heading, text.kpi, text.pills, text.list
//   figure      role=figure  size=xl  数量 1–1  可放 chart.*

export const canvas = {
  id: "rail-figure",
  label: "侧栏图证",
  intent: "窄侧栏竖排读数，右侧大图承担全部视觉重量",
  best_for: ["单指标展开", "图与读数同源", "总览页"],
  grid: "rail / figure",
  grid_css: "\"rail figure\" 1fr / .58fr 1.92fr",
  slots: [
    {
      id: "rail",
      role: "text",
      accepts: ["text.heading", "text.kpi", "text.pills", "text.list"],
      size: "sm",
      min: 1,
      max: 4
    },
    {
      id: "figure",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "xl",
      min: 1,
      max: 1
    }
  ],
  motion: "侧栏自上而下逐条落位（stagger 80ms），主图随后描边生长",
  avoid: "侧栏超过四项会与主图抢高度，宁可减项不缩字号",
  frame: 'split',
  height: 580
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "rail-figure",
  slots: {
    rail: [
      {
        type: "text.heading",
        kicker: "Series",
        title: "四段序次上的读数走向",
        sub: "同一口径下的两组观测"
      },
      { type: "text.kpi", label: "观测总量", value: 240, unit: "次" },
      { type: "text.kpi", label: "末段占比", value: "26.4", unit: "%", delta: "+3.1" },
      { type: "text.pills", items: ["同一口径", "等距序次"] }
    ],
    figure: [
      {
        type: "chart.line",
        caption: "两组序列的逐段读数",
        sub: "横轴为序次　纵轴为观测值",
        x_label: "序次",
        y_label: "观测值",
        series: [
          {
            label: "序列甲",
            points: [{ x: 1, y: 12 }, { x: 2, y: 19 }, { x: 3, y: 17 }, { x: 4, y: 26 }]
          },
          {
            label: "序列乙",
            points: [{ x: 1, y: 8 }, { x: 2, y: 13 }, { x: 3, y: 20 }, { x: 4, y: 22 }]
          }
        ]
      }
    ]
  }
};

export default canvas;
