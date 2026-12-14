/* eslint-disable */
// @ts-nocheck
import { transitionCaseDetail } from '@/utils/siteMotion'
import { currentNavigationKey, getAnalysisHooks, guardDetail, guardWork } from './hooks'
/* 外包案例库：详情页 / 沙箱入口都要读。 */
import { caseDetail, ensureCaseDetail, ensureCaseReplay, outsourcedCase, recordCaseView } from '@/stores/outsourcedCases'

/* 静态数据在 ./data/*。 */
import { PROBLEMS } from './data/problems'
import { mainContestName } from '@/utils/mainContestName'
import { ICON } from './data/ui'
export { PROBLEMS, BASE_PROBLEMS, WORKS, SAMPLES } from './data/problems'
export {
  COVER_ICON, ICON, SUP_GROUPS, SUP_COLOR, SUP_ICON,
  STEPS, ART, PHASE_LABEL, QUIZ,
  IC_FS, IC_LAB, IC_UP, IC_OK, IC_WARN, IC_SWAP, IC_FILE, IC_EDIT,
} from './data/ui'
/* DOM 工具与共享状态。 */
import { $, esc, hl, fmt, toast, autoGrow } from './shared/dom'
import { state, runtime } from './shared/state'

export { $, esc, hl, fmt, toast, toastTimer, autoGrow } from './shared/dom'
export { state, runtime }
/* 首页 / 动画 / 详情页 / 工作台已外置；core 只保留门面与初始化。 */
import { carGo, carMeasure, carMove, carRender, filtered, frowHTML, pcardHTML, renderCarousel, renderFilters, renderGrid, setCat, setProblemViews, setType, setYear, startCarousel, stopCarousel, useSample } from './home'
import { AR, animDone, animList, animMeta, animSVG, animShotHTML, closeAnimFs, fsBtnHTML, mountAnim, openAnimFs, pendAnim, renderAfsTabs, renderAnimPanel, runAnimScript, setAnimSet, switchAfsTab, switchAnim, unmountAnim } from './animation'
import { closeMicrogridReplay, copyCaseCode, dlvHTML, dlvNavHTML, downloadCaseDataZip, downloadPaperPdf, downloadPaperWord, downloadSupportZip, jumpBook, openMicrogridReplay, paperDeliverHTML, renderCodePanel, renderDetailPanels, renderResultPanel, runCode, setDetailTab, setDlvTab, setUnifiedResultTab, supportEmptyHTML, toggleCaseCode, toggleCaseData } from './detail'

export { CAR, CATS, TYPES, YEARS, applyCaseDicts, applyCaseLibrary, enablePagedCaseCatalog, startPagedCaseCatalog, carGo, carIdx, carMax, carMeasure, carMove, carPer, carRender, carStep, carTimer, filtered, frowHTML, installCarouselDrag, pcardHTML, renderCarousel, renderFilters, renderGrid, setCat, setType, setYear, startCarousel, stopCarousel, useSample } from './home'
export { AFS_K, AR, animDone, animList, animMeta, animSVG, animShotHTML, askLandscape, closeAnimFs, fsBtnHTML, mountAnim, mountAnimLegacy, openAnimFs, pendAnim, renderAfsTabs, renderAnimPanel, runAnimScript, setAnimSet, switchAfsTab, switchAnim, unmountAnim } from './animation'
export { CASE_CODE_FILES, CASE_DATA_FILES, P1_paperDeliverHTML, closeMicrogridReplay, copyCaseCode, dlvHTML, dlvNavHTML, dlvTab, jumpBook, jumpGuide, openMicrogridReplay, paperDeliverHTML, renderCodePanel, renderDetailPanels, renderResultPanel, runCode, setDetailTab, setDlvTab, setUnifiedResultTab, supportEmptyHTML, toggleCaseCode, wireResultFiles } from './detail'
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
export { workHostEl, workMountedId, workSessionStop, workSessionDrop, workSessionResume, workSessionClear, workSessionUseScope } from './workbench/session'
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

/* 2026-11-03：开工前的统一闸门（登录 + 计费）。在飞期间忽略重复点击，
   免得同一道题在几百毫秒内连点两下发两次扣费请求。 */
var workGateBusy=false;
function afterWorkGate(payload, next){
  if(workGateBusy) return;
  workGateBusy=true;
  guardWork(payload).then(function(ok){
    workGateBusy=false;
    if(ok) next();
  }, function(){
    workGateBusy=false;
  });
}

/**
 * 打开某案例的「案例复现」层。
 *
 * 2026-11-03：正文不在列表接口里（`replayHtml` 列表恒为空），必须按需拉详情。
 * 以前这里直接读列表里的 `replayHtml`，永远是空 → 落到写死的静态页，
 * 而静态页文件名跟着案例改版变（v6 → v21 → v26），一改名就 404，
 * 表现就是「点进入演示没反应」。现在统一走 `ensureCaseReplay`，拿不到再让
 * openMicrogridReplay 用仓库内置的兜底页。
 */
function openCaseReplay(protoId){
  toast('正在加载案例复现…');
  ensureCaseReplay(protoId).then(function(html){
    /* 正文拉不到时，只有 p3 有仓库内置的兜底静态页；别的案例硬开兜底页会显示成
       p3 的微网演示（内容对不上），不如直接告诉用户这次打不开。 */
    if(!html && protoId!=='p3'){
      toast('这套案例的复现演示暂时打不开，请稍后再试');
      return;
    }
    openMicrogridReplay(html||undefined);
  });
}

export function demoProblem(){
  var p=PROBLEMS.filter(function(x){return x.demo})[0];
  if(!p) return;
  /* 2026-11-03：「进入演示」是平台已完赛案例的公开展示 —— 只要求登录，
     不扣积分、也不看买断状态（free:true 让闸门跳过计费）。 */
  var H=getAnalysisHooks();
  var ref=(H&&H.resolveCase)?H.resolveCase(p.id, p.tag+'：'+p.title, true):null;
  afterWorkGate({ protoId: p.id, caseId: (ref&&ref.caseId)||'', title: p.title||'', free: true }, function(){
    state.detailId=p.id;
    setAnimSet(p.id);   /* 按题切换演示集，避免与其它题的演示登记串扰 */
    if(p.id==='p3'){
      openCaseReplay(p.id);
      return;
    }
    state.workTitle=p.tag+'：'+p.title;
    startWork(state.workTitle,true);
  });
}

export function sendFromHome(){
  var v=$('home-input').value.trim();
  /* ~接入改动：只传了题目文件也算「可以开始演易」*/
  var paper=attachProblemTitle('home');
  if(!v&&!paper){ toast('请先在输入框写下题目，或点「上传题目」把题目文件传上来'); return; }
  /* ~接入改动（2026-10-14）：与 analysisRef 同一判据的准入闸 —— 题面太短又没有
     题目文件就拦下，别开出一条注定跑不动的任务（对话区连一句话都发不出去）。 */
  var H=getAnalysisHooks();
  /* 首页「开始演易」一律按**新题**计费（2026-11-03 定）：哪怕输入框里的文字正好是
     某条真题的示例原文（芯片灌进去的），这里也是「用户拿这段题面开工」，
     不认回真题编号 —— 真题价只用于案例详情页/演示这类「看这道真题」的入口。 */
  var ref=(H&&H.resolveCase)?H.resolveCase('', v||paper, false, attachHasProblem('home')):null;
  if(!ref){ toast('这道题还开不了工：把题干写全一点（不少于 20 字），或传一份题目文件'); return; }
  /* 2026-11-03：开工前先过「登录 + 计费」闸门。新题按 caseId 扣费，
     而 caseId 是按题面算的稳定值 —— 同一段题面反复点「开始演易」也只扣一次。 */
  afterWorkGate({ protoId: ref.protoId||'', caseId: ref.caseId||'', title: ref.title||'' }, function(){
    startWork(v||paper);
  });
}

/* 2026-11-03：案例详情是付费内容 —— 先过「已登录 + 这道真题已解锁」闸门再渲染。
   闸门是异步的（可能要调计费接口），所以入口与渲染拆成两个函数；
   同一张卡片连点只跑一次闸门，避免重复发扣费请求。 */
var detailGateId='';
var detailGateHost=null, detailGateNavigation='';

/* 详情请求超时与取消：切案例、路由离开时立刻 abort，不让慢请求占着连接。 */
var detailRequestState={abort:null,timer:null,navigation:''};
var detailAbortWatcherInstalled=false;
function abortPendingDetail(){
  if(detailRequestState.abort) detailRequestState.abort.abort();
  if(detailRequestState.timer!==null){ clearTimeout(detailRequestState.timer); detailRequestState.timer=null; }
  detailRequestState.abort=null;
}
function watchDetailNavigation(){
  if(detailAbortWatcherInstalled || typeof window==='undefined') return;
  detailAbortWatcherInstalled=true;
  window.addEventListener('hashchange',function(){
    if(detailRequestState.abort && currentNavigationKey()!==detailRequestState.navigation) abortPendingDetail();
  });
  window.addEventListener('popstate',function(){
    if(detailRequestState.abort && currentNavigationKey()!==detailRequestState.navigation) abortPendingDetail();
  });
}

export function openDetail(id){
  var pid=String(id||'');
  var navigation=currentNavigationKey(), host=$('view-detail');
  if(!pid || (detailGateId===pid && detailGateHost===host && detailGateNavigation===navigation)) return;
  /* 上一次请求（可能是另一道题）不再需要：立刻取消，缓存里的在飞请求也会让位给新请求。 */
  abortPendingDetail();
  detailGateId=pid;
  detailGateHost=host;
  detailGateNavigation=navigation;
  watchDetailNavigation();
  // 请求完成时用户可能已经离开详情，不能再写旧页面或跳回旧题。
  var isCurrent=function(){
    return detailGateId===pid && currentNavigationKey()===navigation && $('view-detail')===host;
  };
  var controller=new AbortController();
  detailRequestState.abort=controller;
  detailRequestState.navigation=navigation;
  detailRequestState.timer=setTimeout(function(){ abortPendingDetail(); },18000);
  return guardDetail(pid).then(async function(ok){
    if(!ok || !isCurrent()){ if(!isCurrent()) abortPendingDetail(); return; }
    /* 浏览计数走独立写接口，成功后再记；不 await，不能让它拖住正文渲染。 */
    recordCaseView(pid).then(function(views){
      if(views>0 && isCurrent()) setProblemViews(pid, views);
    });
    await ensureCaseDetail(pid,controller.signal);
    if(!isCurrent()) return;
    await transitionCaseDetail(pid,function(){ if(isCurrent()) renderDetail(pid); });
  }).catch(function(error){
    if(isCurrent()) toast('案例内容读取失败：'+(error instanceof Error ? error.message : '请稍后重试'));
  }).finally(function(){
    if(detailRequestState.abort===controller) abortPendingDetail();
    if(isCurrent()) detailGateId='';
  });
}

function renderDetail(id){
  state.detailId=id;
  runtime.animFull=true;   /* 详情页看的是平台已完赛案例：5 张演示全部可回看 */
  setAnimSet(id);   /* 按题切换演示集：C 题→mod-，E 题→emod- */
  var detail=caseDetail(id);
  var p=PROBLEMS.filter(function(x){return x.id===id})[0]||(detail?{
    id:detail.protoId||id,
    title:detail.title||id,
    tag:detail.tag||'',
    cat:detail.category||'',
    year:detail.year||'',
    views:Number(detail.viewCount||0),
  }:null);
  if(!p) return;
  $('d-title').textContent=p.title;
  var dmeta=[
    '<span>'+ICON.guide.replace('width="16" height="16"','width="14" height="14"')+esc(p.tag||'案例')+'</span>'
  ];
  if(p.cat) dmeta.push('<span>赛别：'+esc(mainContestName(p.cat))+'</span>');
  if(p.year) dmeta.push('<span>年份：'+esc(p.year)+'</span>');
  if(p.views) dmeta.push('<span>'+fmt(p.views)+' 次浏览</span>');
  $('d-meta').innerHTML=dmeta.join('');
  renderDetailPanels(p);
  setDetailTab(state.detailTab);
  go('detail');
}

export function openWorkFromDetail(){
  var pid=String(state.detailId||'');
  if(!pid) return;   /* 没有当前题就别走计费：否则会拿空 title 当新题去扣费 */
  var detail=caseDetail(pid);
  var p=PROBLEMS.filter(function(x){return x.id===pid})[0]||(detail?{
    id:detail.protoId||pid,
    title:detail.title||pid,
    tag:detail.tag||'',
  }:null);
  var card=outsourcedCase(pid);
  /* 2026-11-03：这里也过闸门。正常路径是「进详情时就已买断」，已购命中本地缓存
     直接放行、不会再扣一次；但旧链接/脚本直接调这个入口时同样要拦住。 */
  afterWorkGate({ protoId: pid, caseId: '', title: (p&&p.title)||'' }, function(){
    /* 有复现就放演示：列表瘦身后 `replayHtml` 已从卡片移除，用后端算好的
       `hasReplay` 标记判断是否上传过复现；正文由 openCaseReplay 按需拉详情补上。 */
    var hasReplay=(card&&card.hasReplay)||!!(detail&&(detail.replayUrl||detail.replayHtml));
    if(hasReplay){
      openCaseReplay(pid);
      return;
    }
    if(p&&p.id==='p3'){
      openCaseReplay('p3');
      return;
    }
    startWork((p?p.tag+'：'+p.title:''),true);
  });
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
  renderCarousel();
  renderFilters();
  renderGrid();
  startCarousel();
  /* 闸门看护常驻（见 ensureGateTick）：气泡定时器会随状态收尾而停，闸门不能跟着停 */
  ensureGateTick();
}

/* ⚠️ 这个 bridge 是模板字符串（反引号是它的结束符）：
 *    - 代码里要写反引号必须转义成 \`，注释里干脆别写 —— 顺手写一个就会把
 *      模板截断，报的是「Unexpected identifier」这种对不上号的语法错
 *    - 内联处理器里不要写 \' ，会被提前解义成 ' 而生成坏代码；参数走 data-*
 * ==================================================================
   迁移桥接层（非原型原码，本次新增）
   ================================================================== */

/* ── 沙箱衔接（非原型原码，本次新增）─────────────────────────────────────

   对话里代码生成好之后，用户可以选择把它丢进真沙箱去跑；跑完的产物再回到
   这条对话里。这两件事原型都没有，所以放在桥接层，规则与上面一致：
     - 按钮跟原型其它按钮一样走 inline onclick → 必须挂到 window（见下）
     - 跳转不在这里做 —— core 不认识路由，通过 hooks 交给接入方
     - 去程/回程的凭据格式见 data/runHandoff.ts
   注意：下面刻意不写内联处理器里的引号（让按钮从 data-* 读参数），
   因为这个 bridge 本身是模板字符串，写 \' 会被提前解成 ' 而生成出坏代码。 */












/* ── 真实分析通道（非原型原码，本轮新增）─────────────────────────────────

   把 2026 国赛 C 题那条「分析 → 候选模型」从**写死的剧本**换成**智能体实时生成**。
   三道纪律：
     - 内置剧本一行不改：取不到真实内容时原样走它，它是永久的兜底
     - 页内标注来源：真实 / 内置要看得出来，不把生成内容说成预设内容
     - 只在这一层动手：core.ts 里的原型逻辑仍逐字未改（除几处标了「~接入改动」的开口）

   与沙箱那套的区别：沙箱解决「怎么跑代码」，这里解决「分析和候选从哪来」。 */



















/* ==================================================================
   产物卡（Step3，2026-10-09）

   跑完分析后往对话区追一张「智能体产物」卡：列出本会话 + 全部子会话
   artifacts/ 下的**全部**文件（先不过滤），点一张进右侧抽屉看文本。

   两个纪律：
     · **不写内联 onclick**（bridge 是模板字符串，内联处理器里的引号会在生成期
       被提前解义），参数一律走 data-* + 事件委托；
     · **事件委托挂在外层容器上**：卡片墙是整块 innerHTML 重画的（点一次「刷新」
       就重画一次），直接绑在卡片上的监听器会随节点一起消失，挂容器不会。
   ================================================================== */







/* ==================================================================
   分析报告卡

   「以 docx 为主，动画以 html」：分析跑完后，把产物里的分析主稿整理成 Word
   交到对话区（挑文件 + 调后端导出 + 下载全在 analysis 模块里）。动画产物是
   HTML，本来就能在浏览器里直接跑，不进这条路径。

   与产物卡同构，刻意**各占一条气泡**：产物卡是「清单」，报告卡是「这一份成品」，
   混在一起用户分不清哪个是能直接交出去的东西。
   ================================================================== */


























































/* ── 附件真上传（非原型原码，本轮新增）─────────────────────────────────────

   把首页与工作台那两个「上传」按钮接成真上传。分工：
     -    校验与暂存交给 flow（只有它知道 caseId 与会话）
     - 首页入口：选完先留着，点「开始演易」时随 start() 传到本题会话
     - 工作台入口：题目已经定了，选完当场传

   附件条插在 composer **内部**（textarea 与工具条之间），看起来就是输入框
   自带的一排附件 —— 不改模板结构，也就不碰原型那 162 个函数依赖的 id。
   三种状态各自可见：待上传（黄点，文件还只在浏览器里）、上传中（蓝点闪，
   正在送进会话）、已上传（绿点，智能体读得到）。传完还会 toast 一次。

   注意：这里的内联处理器一律从 data-* 取参数、不写引号（bridge 是模板字符串，
   写 \' 会被提前解义成 ' 而生成出坏代码）。 */























/* ── 题目文件（本轮新增）─────────────────────────────────────────────────

   题面有两个来源：输入框里手写的文字，和用户上传的题目文件。后者让
   「只传文件、一个字不打」也能开跑 —— 题面正文由文件承担，站点只负责
   把它送进会话，并告诉智能体「题面在这个文件里，先读它」。 */

















/* ── S2 真实动画通道（非原型原码，本轮新增）───────────────────────────────

   把「分析 → 可视化演示」从**内置演示**换成分析动画智能体实时生成：
   在后台生成（不阻塞当前步骤），右下角小浮窗报进度；生成完的每一档
   登记进 ANIM_BANK，内容用 blob URL 挂 iframe（与全屏层同一隔离口径）。

   诚实性三条：
     - 接管期间**不登记内置演示**（regAnims 改走 animRealRegister），
       免得真实与内置混在一张列表里分不清；
     - 失败不说成成功：抽屉里如实写「这一档没有真实产物」；
     - 换题 / 重试把上一题留下的 blob URL 全部 revoke。 */

         /* 真实动画是否接管（接管期间内置演示让位） */
      /* 这道题是否试过真实通道（区分「没试过」与「试过但失败」） */
          /* k → blob URL */







/* ⛔ 进度浮窗已移除（2026-10-15，按用户要求）
   ─────────────────────────────────────────────────────────────
   原来右下角有一个常驻浮窗（「正在生成分析动画 / 已用时 X 秒 · 已出 N 档 /
   动画在后台生成… / 先收起」，含一块思考·工具明细实时区）。现已整体去掉：
   右栏「可视化演示」tab 是唯一的进度出口，浮窗与之重复。

   连带影响（有意为之）：浮窗那块的 `.anf-live` 是动画链路的实时区通道宿主，
   不建浮窗 ⇒ 不再 liveAttach ⇒ 流式思考/工具明细不再上屏（本来也只画在浮窗里）。
   产物流转、右栏「出到哪档看到哪档」全部照旧。

   下面的状态轮询**必须保留**：它不是为浮窗服务的，还承担两个副作用 ——
   done 时把已收到的档位登记给右栏（animRealRegister）、failed 时刷新抽屉。 */



/* ── 右栏「演示」面板（2026-10-13 新增）────────────────────────────────────

   动画在后台生成：解答做到哪一步，右栏就出哪一步的演示。面板沿用原型
   「可视化演示」那套样式（.card + .stage + 档位 chips），常驻右栏第三个 tab；
   点档位即切，全屏按钮照旧进 .afs 全屏层。

   「跟随解答步骤」用 curStep（renderSteps / syncSteps 写入，0=全局分析、
   1..4=问题一～四）—— 与动画档位的 k 是同一套序号（动画助手的产物文件名
   序号前缀就是步骤号）。自动跟随的取法：优先与解答当前步骤同号的档；
   动画还没跑到解答进度就退回不超过它的最大号；先行出了后面的档也不留空。

   驱动：onUpdate（档位新增）+ 1.2 秒轮询（状态 / 进度 / 解答步骤变化）。
   重画前先对签名 —— stage 里的 iframe 一重画就重播，能省则省。 */

      /* 面板轮询句柄 */
          /* 上次渲染签名 */
        /* 用户手动选中的档位；null=自动跟随解答步骤 */
         /* onUpdate 订阅的退订函数 */























/* ── S3 真实代码通道（非原型原码，本轮新增）───────────────────────────────

   把「选定模型 → 代码」从**内置剧本代码**换成解题代码智能体实时生成：
   选定后弹等待气泡（可跳过），完成后真实源码包交给抽屉展示。

   与 S2 的关键差别：智能体的契约是**只生成不运行**（executed_problem_code:false）。
   所以页内那个「▶ 运行代码」不给 —— 它打的是内置剧本的输出，挂在真实源码下面
   等于把示意值说成实算结果。只留「复制 / 下载 / 交给沙箱」。 */

































/* ==================================================================
   工作台任务仓（2026-10-08 新增）

   为什么：工作台的状态（state.workTitle / detailId / 对话区 DOM）以前只在内存里，
   一次刷新、一次 Vite 热更新重载就全没了 —— 重载后 applyRoute 会调 go('work')，
   而 go() 第一行是 if(!state.workTitle){ toast(...); return }，于是视图停在首页、
   地址栏却还挂着 #/work，看着就是「聊着聊着跳回首页」。

   这里做两件事：
     ① 开题时向任务仓登记一条（题面 / 题号 / 是否来自详情页）；
     ② 对话区**按任务分桶** —— 每个任务一个容器，前台那个挂在 #stream-in 里，
        其余任务的容器留在内存（节点不销毁）。所以切走再切回来，两边内容都在，
        也不会出现「A 的异步回调把消息写进 B 的对话」。

   数据落盘在 stores/tasks.ts（Vue 侧）；这里只通过 hooks 问两个问题：
   「现在前台是哪条任务」「开一条新任务」。core 不认识 localStorage。
   ================================================================== */
      /* taskId -> 该任务的对话区容器 */
    /* 当前挂在 #stream-in 里的那条任务的 id */



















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
    "supportEmptyHTML": supportEmptyHTML,
    "paperDeliverHTML": paperDeliverHTML,
    "dlvNavHTML": dlvNavHTML,
    "dlvHTML": dlvHTML,
    "setDlvTab": setDlvTab,
    "setUnifiedResultTab": setUnifiedResultTab,
    "downloadPaperPdf": downloadPaperPdf,
    "downloadPaperWord": downloadPaperWord,
    "downloadSupportZip": downloadSupportZip,
    "downloadCaseDataZip": downloadCaseDataZip,
    "toggleCaseCode": toggleCaseCode,
    "toggleCaseData": toggleCaseData,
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
    'copyCaseCode': copyCaseCode,
    'attachStripRemove': attachStripRemove,
    'attachRerun': attachRerun,
    'pickProblem': pickProblem,
    'pickData': pickData,
  }
  Object.assign(w, fns)
  w.__smyyPrototype = { installed: true, count: 103 }
}

export const PROTOTYPE_FN_COUNT = 103
