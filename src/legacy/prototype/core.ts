/* eslint-disable */
// @ts-nocheck
import { getAnalysisHooks } from './hooks'
/* 外包案例库：详情页 / 沙箱入口都要读。 */
import { outsourcedCase } from '@/stores/outsourcedCases'

/* 静态数据在 ./data/*。 */
import { PROBLEMS } from './data/problems'
import { ICON } from './data/ui'
export { PROBLEMS, BASE_PROBLEMS, WORKS, SAMPLES } from './data/problems'
export {
  COVER_ICON, ICON, SUP_GROUPS, SUP_COLOR, SUP_ICON,
  STEPS, ART, PHASE_LABEL, QUIZ,
  IC_FS, IC_LAB, IC_UP, IC_OK, IC_WARN, IC_SWAP, IC_FILE, IC_EDIT,
} from './data/ui'
export { BOOK, PY_CODE, RUN_OUT, SUPPORT, ALL_ANIMS, ANIM_SHOT } from './data/cases/p3'
export { BOOK_E, PY_CODE_E, RUN_OUT_E, SUPPORT_E, ALL_ANIMS_E, ANIM_SHOT_E } from './data/cases/p5'
export { P1_BOOK, P1_PY_CODE, P1_RUN_OUT, P1_SUPPORT, P1_ANIMS } from './data/cases/p1'
/* DOM 工具与共享状态。 */
import { $, esc, hl, fmt, toast, autoGrow } from './shared/dom'
import { state, runtime } from './shared/state'

export { $, esc, hl, fmt, toast, toastTimer, autoGrow } from './shared/dom'
export { state, runtime }
/* 首页 / 动画 / 详情页 / 工作台已外置；core 只保留门面与初始化。 */
import { carGo, carMeasure, carMove, carRender, filtered, frowHTML, pcardHTML, renderCarousel, renderFilters, renderGrid, setCat, setType, setYear, startCarousel, stopCarousel, useSample } from './home'
import { AR, animDone, animList, animMeta, animSVG, animShotHTML, closeAnimFs, fsBtnHTML, mountAnim, openAnimFs, pendAnim, renderAfsTabs, renderAnimPanel, runAnimScript, setAnimSet, switchAfsTab, switchAnim, unmountAnim } from './animation'
import { closeMicrogridReplay, dlvHTML, dlvNavHTML, downloadCaseDataZip, downloadPaperPdf, downloadPaperWord, downloadSupportZip, jumpBook, openMicrogridReplay, paperDeliverHTML, renderCodePanel, renderDetailPanels, renderResultPanel, runCode, setDetailTab, setDlvTab, setUnifiedResultTab, supRow, supportHTML } from './detail'

export { CAR, CATS, TYPES, YEARS, applyCaseLibrary, carGo, carIdx, carMax, carMeasure, carMove, carPer, carRender, carStep, carTimer, filtered, frowHTML, installCarouselDrag, pcardHTML, renderCarousel, renderFilters, renderGrid, setCat, setType, setYear, startCarousel, stopCarousel, useSample } from './home'
export { AFS_K, AR, animDone, animList, animMeta, animSVG, animShotHTML, askLandscape, closeAnimFs, fsBtnHTML, mountAnim, mountAnimLegacy, openAnimFs, pendAnim, renderAfsTabs, renderAnimPanel, runAnimScript, setAnimSet, switchAfsTab, switchAnim, unmountAnim } from './animation'
export { CASE_CODE_FILES, CASE_DATA_FILES, P1_paperDeliverHTML, closeMicrogridReplay, dlvHTML, dlvNavHTML, dlvTab, jumpBook, jumpGuide, openMicrogridReplay, paperDeliverHTML, renderCodePanel, renderDetailPanels, renderResultPanel, runCode, setDetailTab, setDlvTab, setUnifiedResultTab, supRow, supportHTML, wireResultFiles } from './detail'
export { ANIM_SHOT_P2, P2_ANIMS, P2_BOOK, P2_PY_CODE, P2_RUN_OUT, P2_SUPPORT } from './data/cases/p2'
/* 工作台模块 */
import { miniHTML, renderMine, setMiniTab, toggleShare, toggleWork } from './mine'
import { go } from './shell'
import { attachHasProblem, attachProblemTitle, attachRerun, attachStripRemove, pickData, pickFile, pickProblem } from './workbench/attachments'
import { genAnim, refreshAnimDrawer, regAnims } from './workbench/channels'
import { actsHTML, artHTML, autoOpenArt, fileChipsHTML, msgHTML, openArtOfType, pushMsg, sendInWork, startWork, thinking, userTurn } from './workbench/chat'
import { artBody, closeDrawer, drawerAnim, openArt, openDrawer } from './workbench/drawer'
import { ensureGateTick } from './workbench/gates'
import { openCaseCodeSandbox, openSandboxArtifacts, openSandboxRun, sandboxRunBtn } from './workbench/sandbox'
import { mkey, renderSteps, scrollBottom, setPhase } from './workbench/state'

export {
  CUR_ACTS, FLOW_GATE, FLOW_HISTORY, FLOW_PAUSED, FLOW_PAUSE_PHASE, FLOW_PREFS, INTRO_NODE, PAPER_CHIPS, SELECTED_PICK, SEQ, mkey, pendingPick, phase, pickRound, pickedMap, qi, renderSteps, scrollBottom, setPhase,
} from './workbench/state'
export {
  actsHTML, artHTML, autoOpenArt, fileChipsHTML, intentAsk, msgHTML, openArtOfType, pushMsg, sendInWork, startWork, thinking, userTurn,
} from './workbench/chat'
export { artBody, closeDrawer, downloadArtifactView, drawerAnim, openArt, openArtifactView, openDrawer } from './workbench/drawer'
export { analysisBoot, analysisCodeNote, analysisLiveBody } from './workbench/analysis'
export { pickData, pickFile, pickProblem } from './workbench/attachments'
export {
  animationBoot, codeBoot, genAnim, realChannelsReset, refreshAnimDrawer, regAnims, wireRealCodeActions,
} from './workbench/channels'
export { workHostEl, workMountedId, workSessionDrop, workSessionResume } from './workbench/session'
export { railSync, sendQuick, workChromeSync } from './workbench/rail'
export { openCaseCodeSandbox, openSandboxArtifacts, openSandboxRun, pushSandboxResult, sandboxRunBtn } from './workbench/sandbox'
export { miniHTML, miniTab, renderMine, setMiniTab, toggleShare, toggleWork } from './mine'
export { VIEWS, go } from './shell'

/* ==================================================================
   ⚠ 本文件自 2026-10-19 起为手工维护产物；scripts/port/build-port.mjs
   已无法复现它。2026-10-27 拆分后：静态数据在 ./data、工具与状态在 ./shared、
   首页 / 动画 / 详情页 / 工作台在 ./home、./animation、./detail、./workbench；
   本文件只保留视图入口、初始化与 window 全局注册。
   不要用 build-port.mjs --force 覆盖。
   ================================================================== */
/* ==================================================================
   原型逻辑层（原数模演易原型v2.html 内联脚本，逐字搬运后逐步外置）

   搬运时的六类改动（保留备查）：
     1. 剔除 1,015,738 字符截图 base64，改引用 public/cases/p3/anim-shots/*.png
     2. 顶层声明加 export，供桥接层还原到 window
     3. 两处自动执行 IIFE 改为 initPrototype / installCarouselDrag
        （在 <script> 里跑时 DOM 已就位，进 ESM 后会在 Vue 挂载前执行并抛异常）
     4. go() 内加登录闸门 + 路由同步（标「~迁移改动」）
     5. 会话流容器由 $('stream-in') 改为 workHost()：对话区按任务分桶，
        换台只搬容器本身；桥接层内部仍读 #stream-in 槽位
     6. 意图粗筛已撤（2026-10-14 起方向盘交给智能体，见 stores/analysis.ts）

   保留 @ts-nocheck 的原因：未类型化原生 JS 全是隐式 any，强类型化要么改写全部
   代码、要么引 2000 处 any 注解，都会破坏「与原型逐字一致」的保证；
   由 scripts/port/probe-*.mjs 做真机断言，随后逐函数 Vue 化。
   ⚠ 标「~待 Vue 化」的函数直接操作 DOM，与 PrototypeShell.vue 共用 id/class 契约。
   ================================================================== */

export function demoProblem(){
  var p=PROBLEMS.filter(function(x){return x.demo})[0];
  if(!p) return;
  state.detailId=p.id;
  setAnimSet(p.id);   /* 按题切换演示集，避免与其它题的演示登记串扰 */
  if(p.id==='p3'){
    var m=outsourcedCase('p3');
    openMicrogridReplay(m&&m.replayHtml?m.replayHtml:undefined);
    return;
  }
  state.workTitle=p.tag+'：'+p.title;
  startWork(state.workTitle,true);
}

export function sendFromHome(){
  var v=$('home-input').value.trim();
  /* ~接入改动：只传了题目文件也算「可以开始演易」*/
  var paper=attachProblemTitle('home');
  if(!v&&!paper){ toast('请先在输入框写下题目，或点「上传题目」把题目文件传上来'); return; }
  /* ~接入改动（2026-10-14）：与 analysisRef 同一判据的准入闸 —— 题面太短又没有
     题目文件就拦下，别开出一条注定跑不动的任务（对话区连一句话都发不出去）。 */
  var H=getAnalysisHooks();
  var ref=(H&&H.resolveCase)?H.resolveCase('', v||paper, false, attachHasProblem('home')):null;
  if(!ref){ toast('这道题还开不了工：把题干写全一点（不少于 20 字），或传一份题目文件'); return; }
  startWork(v||paper);
}

export function openDetail(id){
  state.detailId=id;
  runtime.animFull=true;   /* 详情页看的是平台已完赛案例：5 张演示全部可回看 */
  setAnimSet(id);   /* 按题切换演示集：C 题→mod-，E 题→emod- */
  var p=PROBLEMS.filter(function(x){return x.id===id})[0];
  if(!p) return;
  $('d-title').textContent=p.title;
  /* 元数据按「有才显示」拼：新收录的案例没有难度 / 建议队伍 / 浏览量，
     照旧全量拼会渲染出「难度：undefined」这种脏数据。 */
  var dmeta=[
    '<span>'+ICON.guide.replace('width="16" height="16"','width="14" height="14"')+esc(p.tag||'案例')+'</span>'
  ];
  if(p.cat) dmeta.push('<span>赛别：'+esc(p.cat)+'</span>');
  if(p.year) dmeta.push('<span>年份：'+esc(p.year)+'</span>');
  if(p.level) dmeta.push('<span>层次：'+esc(p.level)+'</span>');
  if(p.diff) dmeta.push('<span>难度：'+esc(p.diff)+'</span>');
  if(p.team) dmeta.push('<span>建议队伍：'+esc(p.team)+'</span>');
  if(p.views) dmeta.push('<span>'+fmt(p.views)+' 次浏览</span>');
  $('d-meta').innerHTML=dmeta.join('');
  renderDetailPanels(p);
  setDetailTab('guide');
  go('detail');
}

export function openWorkFromDetail(){
  var p=PROBLEMS.filter(function(x){return x.id===state.detailId})[0];
  var m=outsourcedCase(state.detailId);
  if(m&&m.replayHtml){
    openMicrogridReplay(m.replayHtml);
    return;
  }
  if(p&&p.id==='p3'){
    openMicrogridReplay();
    return;
  }
  startWork((p?p.tag+'：'+p.title:''),true);
}

/* ================= 初始化 ================= */

export function initPrototype(){
  var tabs=$('d-tabs').querySelectorAll('.tab');
  for(var i=0;i<tabs.length;i++){
    tabs[i].onclick=function(){ setDetailTab(this.getAttribute('data-tab')); };
  }
  var hi=$('home-input');
  hi.addEventListener('input',function(){ autoGrow(this); });
  hi.addEventListener('keydown',function(e){
    /* 中文输入法选词时按 Enter 也会走到这里（isComposing / keyCode 229），
       那不是「发送」的意图 —— 放行给输入法，别把半句话发出去。 */
    if(e.isComposing||e.keyCode===229) return;
    if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); sendFromHome(); }
  });
  var wi=$('work-input');
  wi.addEventListener('input',function(){ autoGrow(this); });
  wi.addEventListener('keydown',function(e){
    if(e.isComposing||e.keyCode===229) return;
    if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); sendInWork(); }
  });
  renderCarousel();
  renderFilters();
  renderGrid();
  startCarousel();
  /* 闸门看护常驻（见 ensureGateTick）：气泡定时器会随状态收尾而停，闸门不能跟着停 */
  ensureGateTick();
}

/** 把原型那一整套全局函数还原到 window。
 *
 *  为什么必须这么做：原型的 HTML 里写的是 inline onclick="go('home')" 这类
 *  内联处理器，浏览器只在 window 上找这些名字。Vue 模板沿用同一套 HTML
 *  （这样行为逐字不变），所以函数得回到 window 上。
 *  这也是原型原本的运行时形态（它的函数本来就是全局的）。 */
export function installPrototypeGlobals() {
  const w = window as unknown as Record<string, unknown>
  const fns: Record<string, unknown> = {
    "$": $,
    "esc": esc,
    "hl": hl,
    "toast": toast,
    "fmt": fmt,
    "go": go,
    "pcardHTML": pcardHTML,
    "renderCarousel": renderCarousel,
    "carMeasure": carMeasure,
    "carRender": carRender,
    "carGo": carGo,
    "carMove": carMove,
    "startCarousel": startCarousel,
    "stopCarousel": stopCarousel,
    "frowHTML": frowHTML,
    "renderFilters": renderFilters,
    "setCat": setCat,
    "setYear": setYear,
    "setType": setType,
    "filtered": filtered,
    "renderGrid": renderGrid,
    "useSample": useSample,
    "demoProblem": demoProblem,
    "pickFile": pickFile,
    "sendFromHome": sendFromHome,
    "openDetail": openDetail,
    "setDetailTab": setDetailTab,
    "renderDetailPanels": renderDetailPanels,
    "jumpBook": jumpBook,
    "animSVG": animSVG,
    "renderAnimPanel": renderAnimPanel,
    "switchAnim": switchAnim,
    "renderCodePanel": renderCodePanel,
    "runCode": runCode,
    "supRow": supRow,
    "supportHTML": supportHTML,
    "paperDeliverHTML": paperDeliverHTML,
    "dlvNavHTML": dlvNavHTML,
    "dlvHTML": dlvHTML,
    "setDlvTab": setDlvTab,
    "setUnifiedResultTab": setUnifiedResultTab,
    "downloadPaperPdf": downloadPaperPdf,
    "downloadPaperWord": downloadPaperWord,
    "downloadSupportZip": downloadSupportZip,
    "downloadCaseDataZip": downloadCaseDataZip,
    "renderResultPanel": renderResultPanel,
    "openWorkFromDetail": openWorkFromDetail,
    "openMicrogridReplay": openMicrogridReplay,
    "closeMicrogridReplay": closeMicrogridReplay,
    "AR": AR,
    "genAnim": genAnim,
    "refreshAnimDrawer": refreshAnimDrawer,
    "regAnims": regAnims,
    "animShotHTML": animShotHTML,
    "animMeta": animMeta,
    "fsBtnHTML": fsBtnHTML,
    "openAnimFs": openAnimFs,
    "switchAfsTab": switchAfsTab,
    "closeAnimFs": closeAnimFs,
    "unmountAnim": unmountAnim,
    "mountAnim": mountAnim,
    "runAnimScript": runAnimScript,
    "renderAfsTabs": renderAfsTabs,
    "animDone": animDone,
    "pendAnim": pendAnim,
    "animList": animList,
    "setPhase": setPhase,
    "mkey": mkey,
    "scrollBottom": scrollBottom,
    "renderSteps": renderSteps,
    "artHTML": artHTML,
    "actsHTML": actsHTML,
    "fileChipsHTML": fileChipsHTML,
    "msgHTML": msgHTML,
    "pushMsg": pushMsg,
    "openArtOfType": openArtOfType,
    "autoOpenArt": autoOpenArt,
    "thinking": thinking,
    "startWork": startWork,
    "sendInWork": sendInWork,
    "userTurn": userTurn,
    "openArt": openArt,
    "openDrawer": openDrawer,
    "closeDrawer": closeDrawer,
    "drawerAnim": drawerAnim,
    "artBody": artBody,
    "renderMine": renderMine,
    "toggleWork": toggleWork,
    "toggleShare": toggleShare,
    "miniHTML": miniHTML,
    "setMiniTab": setMiniTab,
    "autoGrow": autoGrow,
    'openSandboxRun': openSandboxRun,
    'sandboxRunBtn': sandboxRunBtn,
    'openSandboxArtifacts': openSandboxArtifacts,
    'openCaseCodeSandbox': openCaseCodeSandbox,
    'attachStripRemove': attachStripRemove,
    'attachRerun': attachRerun,
    'pickProblem': pickProblem,
    'pickData': pickData,
  }
  Object.assign(w, fns)
  w.__smyyPrototype = { installed: true, count: 88 }
}

export const PROTOTYPE_FN_COUNT = 88