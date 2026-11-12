// puzzle-v1 · charts/line.js
// 连续序次上的变化、交叉与拐点
// 渲染实现由 _family.js 的 lineLike 产出；本文件只声明契约。

import limits from './line-limits.json' with { type: 'json' };
import { lineLike } from './_family.js';

export const meta = {
    id: "chart.line",
    label: "折线",
    family: "series",
    summary: "连续序次上的变化、交叉与拐点",
    req: ["series"],
    opt: {
      "series[].label": "图例名",
      "series[].points": "points: [{x, y, lo?, hi?}]，x 单调递增",
      "series[].points[].lo / hi": "上下界，成对出现即画置信带",
      "series[].color_index": "从调色板取第 n 色",
      "x_label / y_label": "轴名，建议 ≤4 字",
      y_unit: "数值后缀，如 %",
      y_domain: "[下, 上] 强制纵轴范围",
      tick_count: "纵轴刻度目标数",
      "caption / sub": "图注与右侧补充"
    },
    limits,
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout", "legend-toggle", "area-band", "pick-point"],
    pitfalls: ["x 必须单调递增，回折会被连成乱线", "各序列点数保持一致，光标按第一条序列的 x 吸附"],
    example: {
      type: "chart.line",
      caption: "折线",
      x_label: "序次",
      y_label: "读数",
      series: [
        {
          label: "序列甲",
          points: [{ x: 1, y: 12 }, { x: 2, y: 18 }, { x: 3, y: 15 }, { x: 4, y: 24 }]
        },
        {
          label: "序列乙",
          points: [{ x: 1, y: 8 }, { x: 2, y: 11 }, { x: 3, y: 17 }, { x: 4, y: 16 }]
        }
      ]
    }
  };

export default lineLike('line');
