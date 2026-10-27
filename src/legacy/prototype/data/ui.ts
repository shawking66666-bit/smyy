/* eslint-disable */
// @ts-nocheck
/* 静态数据外置（2026-10-27）：以下数据逐字迁自 src/legacy/prototype/core.ts。
   本文件只放数据，不放逻辑；对外仍由 core.ts import + re-export，
   现有引用方（PrototypeShell.vue / outsourcedCaseSeeds.ts）不用改。
   图标、支撑材料配色、步骤与阶段文案、四问骨架。 */

/* 封面插画 */
export let COVER_ICON = {
  chart:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M3 20h18"/><path d="M6 20v-7M11 20V7M16 20v-11M21 20V4"/></svg>',
  net:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="5" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M12 7v6M12 13l-6 3M12 13l6 3" stroke="#fff" stroke-width="1.8"/></svg>',
  bar:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="12" width="4" height="8"/><rect x="9" y="7" width="4" height="13"/><rect x="15" y="4" width="4" height="16"/></svg>',
  line:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M3 17c4 0 5-9 9-9s5 5 9 3"/></svg>',
  map:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M9 4L3 7v13l6-3 6 3 6-3V4l-6 3-6-3z"/><path d="M9 4v13M15 7v13"/></svg>',
  scatter:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="6" cy="15" r="1.6"/><circle cx="10" cy="9" r="1.6"/><circle cx="14" cy="12" r="1.6"/><circle cx="18" cy="6" r="1.6"/><path d="M4 19c4-1 6-8 14-12" stroke="#fff" stroke-width="1.6"/></svg>'
};

/* ================= 题目详情页 ================= */
export let ICON = {
  guide:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  anim:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>',
  code:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>',
  result:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg>',
  paper:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'
};

export let SUP_GROUPS =[
  ['code','源代码','全部代码文件，与论文中的模型一一对应，可直接复现四个问题的结果'],
  ['image','图片','论文与答辩用到的可视化图表，均为 300 dpi，可直接插入论文'],
  ['file','文件','数据预处理后的输入文件，以及各问运行得到的结果文件']
];

export let SUP_COLOR ={code:'linear-gradient(120deg,#0B2E36,#1E6FA8)',image:'linear-gradient(120deg,#17A2C4,#2EC4B0)',file:'linear-gradient(120deg,#2BA471,#12A594)'};

export let SUP_ICON ={
  code:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>',
  image:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.6"/><path d="M21 15l-5-5L5 21"/></svg>',
  file:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'
};

/* ================= 工作台 ================= */
export let STEPS =['全局分析','问题一','问题二','问题三','问题四','代码','论文'];

export let ART ={
  analysis:{c:'linear-gradient(120deg,#12A594,#17A2C4)',t:'问题分析',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>'},
  animation:{c:'linear-gradient(120deg,#17A2C4,#2EC4B0)',t:'可视化演示',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v17a1 1 0 0 0 1 1h17"/><rect x="7" y="12" width="3" height="6"/><rect x="12.5" y="8" width="3" height="10"/><rect x="18" y="4.5" width="3" height="13.5"/></svg>'},
  model:{c:'linear-gradient(120deg,#F5A623,#FF7E00)',t:'模型方案',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 22V12M3 7l9 5 9-5"/></svg>'},
  code:{c:'linear-gradient(120deg,#0B2E36,#1E6FA8)',t:'可运行代码',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>'},
  result:{c:'linear-gradient(120deg,#2BA471,#12A594)',t:'运行结果',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M3 17l5-6 4 3 5-7 4 4"/><path d="M3 21h18"/></svg>'},
  paper:{c:'linear-gradient(120deg,#0B6E68,#2EC4B0)',t:'论文初稿',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'},
  env:{c:'linear-gradient(120deg,#0B6E68,#2BA471)',t:'运行环境',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M2 9h20M6 14h2M11 14h2"/></svg>'}
};

/* ---------- 演示播放器 · 全屏遮罩层 ----------
   舞台里是静态截图占位；点击右上角全屏图标 → 弹出全屏遮罩层，
   把内联在本文件的动画 <template> 通过 Shadow DOM 挂载进来（全程无 iframe、无外部文件）；
   顶部 tab 可直接切换演示，不退出全屏。ESC 或「退出全屏」按钮关闭，回到原型页面。 */
export let IC_FS ='<svg class="ico-fs" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3H3v6"/><path d="M15 3h6v6"/><path d="M15 21h6v-6"/><path d="M9 21H3v-6"/></svg>';

export let QUIZ =[
/* ~接入改动（2026-10-08）：内置演示剧本已删除，这里只保留流程骨架字段。
   分析 / 候选模型 / 结果 / 排查建议一律由智能体实时生成。 */
{n:1,cn:'一',step:1,key:'q1',file:'result1.xlsx',codeName:'main.py'},
{n:2,cn:'二',step:2,key:'q2',file:'result2.xlsx',codeName:'model_q2.py'},
{n:3,cn:'三',step:3,key:'q3',file:'result3.xlsx',codeName:'model_q3.py'},
{n:4,cn:'四',step:4,key:'q4',file:'result4-2.xlsx、result4-3.xlsx',codeName:'model_q4.py'}
] as any[];

export let IC_LAB ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>';

export let IC_UP ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>';

export let IC_OK ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';

export let IC_WARN ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';

export let IC_SWAP ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/></svg>';

export let IC_FILE ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';

export let IC_EDIT ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4z"/></svg>';

export let PHASE_LABEL ={
  intro:'等待你的指令',
  interaction:'等待：点一个选项，或跳过',
  needUnderstanding:'等待：确认题意理解',
  understandingSupplement:'等待：补充题目理解',
  needCompare:'等待：决定是否对比模型',
  needParameter:'等待：选择参数设定方式',
  needResultAngle:'等待：选择结果解读角度',
  needSatisfaction:'等待：评价当前结果',
  needPaperStyle:'等待：选择论文风格',
  needFigureSelection:'等待：勾选论文图片',
  needAnalysis:'等待：展开这一步的分析',
  needPicks:'等待：索要候选模型',
  picking:'等待：你在候选卡片上点「选它」',
  lab:'等待：在当前页面运行代码',
  adjust:'等待：你描述遇到的问题',
  needPaper:'等待：生成论文初稿',
  done:'全部完成'
};
