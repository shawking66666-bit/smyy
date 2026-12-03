/* eslint-disable */
// @ts-nocheck
/* 共享状态。runtime 用对象属性承载多处分头赋值的变量（导入的 let 不能重新赋值）。 */
export const state = {view:'home',cat:'全部',type:'全部',year:'全部',detailId:null,detailTab:'guide',
             workTitle:'',workId:'',drawerOpen:false,drawerType:'',openWork:null,envReady:false};

export const runtime = {
  /* 动画演示 */
  animBank: [] as any[],
  animCur: '0',
  animFull: true,
  animCurSet: [] as any[],
  animShotCur: {} as Record<string, string>,
  animPrefixCur: 'mod-',
  animDirCur: 'p3',
  animHost: null as any,
  animCleanup: [] as Array<() => void>,

  /* 详情页当前题的实训教程 / 代码 / 运行输出 */
  bookCur: [] as any[],
  pyCodeCur: '' as string,
  runOutCur: '' as string,

  /* 工作台流程 */
  curStep: 0,
  analysisFromDetail: false,
  analysisPaperNames: [] as string[],
  openWorkId: null as string | null,

  /* S2 真实动画通道 */
  animRealOn: false,
  animRealTried: false,
  animRealUrls: {} as Record<string, string>,
  animPollTimer: null as any,

  /* 对话区按任务分桶：taskId -> 容器，以及当前挂在 #stream-in 里的任务 id */
  workHosts: {} as Record<string, HTMLElement>,
  workHostId: '',
  workScopeKey: '',
}
