/* eslint-disable */
// @ts-nocheck
/* p2 案例数据；其余板块为空，只有动画。 */

/* B 题（无线电干扰源定位 · p2）演示集 —— 与 public/cases/p2/anims/rid-0~4.html 一一对应 */
export let P2_ANIMS =[
  ['0','全局分析 · 干扰源定位整体框架 / 数据 / 约束 / 四问关系'],
  ['1','问题一 · 干扰源定位分析'],
  ['2','问题二 · 干扰源定位分析'],
  ['3','问题三 · 干扰源定位分析'],
  ['4','问题四 · 干扰源定位分析']
];

/* p2 目前只有动画：指导书 / 代码 / 成果 / 支撑材料均无内容。
   按「有就显示、没有就留白」的原则置空，不串用其它题（p3 微网）的内置内容。 */
export let P2_BOOK:any[] = [];

export let P2_PY_CODE = '';

export let P2_RUN_OUT = '';

export let P2_SUPPORT = { code: [], image: [], file: [] };

/* p2 无专属演示截图 → animShotHTML 走 iframe 直挂真实动画文件 */
export const ANIM_SHOT_P2: Record<string, string> = {};
