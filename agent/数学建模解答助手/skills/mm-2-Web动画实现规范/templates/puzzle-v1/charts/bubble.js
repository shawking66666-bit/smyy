// puzzle-v1 · charts/bubble.js
// 三个变量同时表达：位置两维、大小一维
// 渲染实现由 _family.js 的 scatterLike 产出；本文件只声明契约。

import { scatterLike } from './_family.js';

export const meta = {
    id: "chart.bubble",
    label: "气泡",
    family: "series",
    summary: "三个变量同时表达：位置两维、大小一维",
    req: ["series"],
    opt: { "series[].points": "[{x, y, r}]，r 必填且 >0", "x_label / y_label": "轴名" },
    limits: {
      series: [1, 3],
      points: [3, 120]
    },
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout", "pick-point"],
    pitfalls: ["r 缺失时所有气泡一样大，退化成散点", "r 过小（<1）时差异看不出来"],
    example: {
      type: "chart.bubble",
      caption: "气泡",
      x_label: "维度一",
      y_label: "维度二",
      series: [
        {
          label: "对象",
          points: [
            { x: 2, y: 8, r: 12, label: "对象一" },
            { x: 4, y: 6, r: 22, label: "对象二" },
            { x: 6, y: 11, r: 8, label: "对象三" },
            { x: 8, y: 9, r: 30, label: "对象四" },
            { x: 5, y: 14, r: 16, label: "对象五" }
          ]
        }
      ]
    }
  };

export default scatterLike(true);
