// puzzle-v1 · charts/areaStack.js
// 整体规模与各分项构成同时要看
// 渲染实现由 _family.js 的 lineLike 产出；本文件只声明契约。

import { lineLike } from './_family.js';

export const meta = {
    id: "chart.areaStack",
    label: "堆叠面积",
    family: "series",
    summary: "整体规模与各分项构成同时要看",
    req: ["series"],
    opt: { "x_label / y_label": "轴名", "series[].points": "points: [{x, y, lo?, hi?}]，x 单调递增", series: "≥2 条，顺序即堆叠顺序" },
    limits: {
      series: [2, 5],
      points: [2, 80]
    },
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout", "legend-toggle", "pick-point"],
    pitfalls: ["纵轴按序次累计，不是单条最大值", "分项超过 5 条后底部几条几乎看不清"],
    example: {
      type: "chart.areaStack",
      caption: "堆叠面积",
      x_label: "序次",
      y_label: "累计",
      series: [
        {
          label: "来源甲",
          points: [{ x: 1, y: 6 }, { x: 2, y: 9 }, { x: 3, y: 12 }, { x: 4, y: 14 }]
        },
        {
          label: "来源乙",
          points: [{ x: 1, y: 3 }, { x: 2, y: 5 }, { x: 3, y: 6 }, { x: 4, y: 9 }]
        }
      ]
    }
  };

export default lineLike('stack');
