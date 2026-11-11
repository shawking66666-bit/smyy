// puzzle-v1 · canvases/axis-symmetric.js — 中轴对称
// 标题、指标带、脚注全部沿中轴居中，左右两区对开
// 适用：正式结论页、对称对照、指标先行
// 注意：左右两区高度不等会让中轴对称感垮掉
//
// 槽位（grid: head / band / left / right / foot）
//   head        role=text    size=md  数量 1–1  可放 text.heading
//   band        role=text    size=sm  数量 1–1  可放 text.kpiRow
//   left        role=figure  size=md  数量 1–1  可放 chart.*
//   right       role=text    size=md  数量 1–3  可放 text.list, text.para, text.definition
//   foot        role=text    size=xs  数量 1–1  可放 text.source, text.note

export const canvas = {
  id: "axis-symmetric",
  label: "中轴对称",
  intent: "标题与指标带居中压轴，正文左右对开",
  best_for: ["正式结论页", "对称对照", "指标先行"],
  grid: "head / band / left / right / foot",
  grid_css: "\"head head\" auto \"band band\" auto \"left right\" 1fr \"foot foot\" auto / 1fr 1fr",
  slots: [
    {
      id: "head",
      role: "text",
      accepts: ["text.heading"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "band",
      role: "text",
      accepts: ["text.kpiRow"],
      size: "sm",
      min: 1,
      max: 1
    },
    {
      id: "left",
      role: "figure",
      accepts: ["chart.*", "scene.*"],
      size: "md",
      min: 1,
      max: 1
    },
    {
      id: "right",
      role: "text",
      accepts: ["text.list", "text.para", "text.definition"],
      size: "md",
      min: 1,
      max: 3
    },
    {
      id: "foot",
      role: "text",
      accepts: ["text.source", "text.note"],
      size: "xs",
      min: 1,
      max: 1
    }
  ],
  motion: "标题与指标带沿中轴落位，左右两区向两侧对开",
  avoid: "左右两区高度不等会让中轴对称感垮掉",
  frame: 'paper',
  height: 600
};

// 一份可直接跑的填充示例，数据为中性占位，替换成真实数据即可
export const example = {
  canvas: "axis-symmetric",
  slots: {
    head: [{ type: "text.heading", kicker: "Summary", sub: "四项指标　一处结论", title: "四个分项的读数排序" }],
    band: [
      {
        type: "text.kpiRow",
        items: [
          { label: "分项数", value: 4, unit: "项" },
          { label: "首位", value: 24, unit: "" },
          { label: "末位", value: 9, unit: "" },
          { label: "极差", value: 15, unit: "" }
        ]
      }
    ],
    left: [
      {
        type: "chart.bar",
        caption: "各分项读数",
        y_domain: [0, 26],
        categories: ["项甲", "项乙", "项丙", "项丁"],
        series: [{ label: "读数", values: [24, 18, 14, 9] }]
      }
    ],
    right: [
      {
        type: "text.list",
        ordered: true,
        items: ["首位约为末位的两倍半", "相邻两项的降幅逐渐收窄", "排序与序次一致　无交叉"]
      },
      { type: "text.definition", term: "排序口径", body: "按读数降序　同值按名称排列" }
    ],
    foot: [{ type: "text.source", text: "来源：合成示例　刻度下界固定为零" }]
  }
};

export default canvas;
