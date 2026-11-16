// puzzle-v1 · charts/scatter.js
// 两变量关系、聚集与离群
// 渲染实现由 _family.js 的 scatterLike 产出；本文件只声明契约。

import { scatterLike } from './_family.js';
import limits from './scatter-limits.json' with { type: 'json' };

export const meta = {
    id: "chart.scatter",
    label: "散点",
    family: "series",
    summary: "两变量关系、聚集与离群",
    req: ["series"],
    opt: {
      "series[].points": "[{x, y, label?, id?}]，要移动的点使用全图唯一 ID",
      "mark.positions": "[{id,x,y}]，使用固定轴域原位移动指定点，未列出的点保持基准坐标",
      "x_label / y_label": "轴名",
      fit: "{k, b} 画一条虚线趋势线",
      "x_domain / y_domain": "强制范围"
    },
    limits,
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout", "pick-point"],
    pitfalls: ["点重叠严重时改为气泡或热力矩阵", "fit 只画线不拟合，斜率截距须自己算好"],
    example: {
      type: "chart.scatter",
      caption: "散点",
      x_label: "输入",
      y_label: "输出",
      series: [
        {
          label: "观测",
          points: [
            { x: 1, y: 3 },
            { x: 2, y: 5 },
            { x: 3, y: 8 },
            { x: 4, y: 9 },
            { x: 5, y: 13 },
            { x: 6, y: 15 },
            { x: 7, y: 18 },
            { x: 8, y: 21 }
          ]
        }
      ]
    }
  };

export default scatterLike(false);
