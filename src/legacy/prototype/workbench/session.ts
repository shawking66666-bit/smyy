/* eslint-disable */
// @ts-nocheck
/* 工作台任务仓桥：对话区按任务分桶、恢复与切台。 */
import { animRealRevoke, setAnimSet } from '../animation'
import { getAnalysisHooks, getAnimationHooks, getCodegenHooks, getWorkHooks } from '../hooks'
import { $ } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { go } from '../shell'
import { cleanAssistantSnapshot } from '@/utils/analysis/live/display'
import { analysisBootStop, analysisRef, artifactCardBoot } from './analysis'
import { animRailRender, animRailReset, animRailStart, animRealRegister } from './channels'
import { railGateLoad, railSync, workChromeSkeleton } from './rail'
import { scrollBottom } from './state'
import { clearChatGateCards } from './gates'

export function workKey(){
  var W=getWorkHooks();
  return (W&&W.currentId)?(W.currentId()||''):'';
}

/** 把某条任务的容器切到前台（换台） */
export function workHostShow(key){
  var slot=$('stream-in'); if(!slot||!key) return null;
  var el=runtime.workHosts[key];
  if(!el){
    el=document.createElement('div');
    el.className='stream-in';              /* 宽度约束沿用原型那条 .stream-in */
    el.setAttribute('data-work-task',key);
    runtime.workHosts[key]=el;
  }
  if(el.parentNode!==slot){
    /* 清 slot 只是把「上一条任务」的容器摘下来，节点与它的子树都还在 runtime.workHosts 里，
       被摘下的那条任务继续往自己的 DOM 写也写得到，切回来原样可见 */
    slot.innerHTML='';
    slot.appendChild(el);
  }
  runtime.workHostId=key;
  return el;
}

/**
 * 当前任务的对话区容器；任务仓还没起来时退回 #stream-in（单容器老行为，
 * 单独跑原型逻辑 / 脚本不受影响）。所有「往对话区追加」的调用点都走这里。
 */
export function workHost(){
  var slot=$('stream-in');
  if(!slot) return null;
  var key=workKey();
  if(!key) return slot;
  var el=runtime.workHosts[key];
  if(el&&el.parentNode===slot) return el;
  return workHostShow(key);
}

/** 给页面外壳用：当前任务的对话区容器（沙箱快照 / 离开前快照要读写的那个） */
export function workHostEl(){ var el=workHost(); return el||$('stream-in'); }

/**
 * 当前**真正挂在链路上**的那条任务（不是任务仓里选中的那条）。
 *
 * 外壳的「要不要换台」必须按它判断：用题面比较的话，同一道题开两次（题面完全相同）
 * 点左栏就只会换高亮、不换对话区。
 */
export function workMountedId(){ return runtime.workHostId||''; }

/** 任务被移除时把它的容器也丢掉，别把 DOM 攒在内存里 */
export function workSessionStop(key){
  analysisBootStop(key);
  if(runtime.workHostId!==key) return;
  var H=getAnalysisHooks(); if(H&&H.resetRuns) H.resetRuns();
  var A=getAnimationHooks(); if(A&&A.reset) A.reset();
  var C=getCodegenHooks(); if(C&&C.reset) C.reset();
}

export function workSessionDrop(key){
  workSessionStop(key);
  if(!key) return;
  var el=runtime.workHosts[key];
  if(el&&el.parentNode) el.parentNode.removeChild(el);
  delete runtime.workHosts[key];
  if(runtime.workHostId===key) runtime.workHostId='';
}

/** 切换账号时撤下旧账号所有对话节点与题目上下文。 */
export function workSessionClear(){
  Object.keys(runtime.workHosts).forEach(workSessionDrop);
  runtime.workHostId='';
  runtime.analysisPaperNames=[];
  state.workTitle=''; state.workId=''; state.openWork=null;
  var slot=$('stream-in'); if(slot) slot.innerHTML='';
  var input=$('work-input'); if(input) input.value='';
  railGateLoad('','');
}

/** Shell 在登录页/沙箱往返时会卸载；身份标记必须比组件活得更久。 */
export function workSessionUseScope(key){
  if(runtime.workScopeKey===key) return;
  workSessionClear();
  runtime.workScopeKey=key;
}

/** 开题：登记一条任务（由 startWork 调用） */
export function workSessionBegin(fromDetail){
  analysisBootStop();
  var previous=getAnalysisHooks(); if(previous&&previous.resetRuns) previous.resetRuns();
  var W=getWorkHooks(); if(!W) return;
  /* 题目文件名只在开题这一刻收（那时暂存区一定是对的）：收进任务仓持久化，
     刷新后 workSessionResume 用它还原 —— 同一份文件算出同一个 caseId，接得回原会话。
     内置真题（从详情页进）不该有文件题面，一律不收。 */
  var names=[];
  if(!fromDetail){
    var H=getAnalysisHooks(), held=(H&&H.heldList)?H.heldList('home'):[];
    for(var i=0;i<held.length;i++) if(held[i].kind==='problem') names.push(held[i].name);
  }
  runtime.analysisPaperNames=names;
  W.begin({
    title: state.workTitle||'',
    protoId: fromDetail?(state.detailId||''):'',
    fromDetail: !!fromDetail,
    paperNames: names
  });
}

/**
 * 把一条任务贴回工作台（页面外壳在「返回工作台」或「刷新后落到 #/work」时调用）。
 *
 * 只恢复上下文与视图，**不重新发起任何 run** —— 上一轮跑没跑完由既有产物决定
 * （analysisBoot 那套 reuse 依旧管用）。容器还在内存里（同一页面内切走切回）就
 * 原样接上，不拿快照覆盖正在跑的内容；不在（刷新过）才用快照铺回来。
 */
export function workSessionResume(t){
  if(!t||!t.title) return false;
  analysisBootStop();
  var previous=getAnalysisHooks(); if(previous&&previous.resetRuns) previous.resetRuns();
  state.workTitle=t.title;
  state.detailId=t.protoId||null;
  setAnimSet(t.protoId, true);   /* 恢复会话只切演示集，不清 ANIM_BANK（由恢复逻辑重建）*/
  runtime.analysisFromDetail=!!t.fromDetail;   /* 后面每一步取题面都要用它，别留 false */
  /* 还原开题那一刻的题目文件名 —— 暂存区刷新即丢，题面由文件承担的任务靠它接回原会话 */
  runtime.analysisPaperNames=Array.isArray(t.paperNames)?t.paperNames:[];
  var wt=$('w-title');
  if(wt) wt.textContent=state.workTitle.length>46?state.workTitle.slice(0,46)+'…':state.workTitle;
  var host=workHostShow(t.id);
  if(host&&!host.childNodes.length&&t.stream){
    host.innerHTML=t.stream;
    cleanAssistantSnapshot(host);
  }
  // 旧快照可能包含右栏未挂载时回退进来的卡片；活闸门由右栏重新对账。
  clearChatGateCards(host);
  if(host) host.querySelectorAll('.msg.ai').forEach(function(message){
    var heading=message.querySelector('h4');
    if(message.querySelector('.rep-card') || (heading && heading.textContent==='全局分析已完成' && message.textContent.includes('我停在这里等你发话'))) message.remove();
    if(message.classList.contains('resume-run')&&heading?.textContent==='已收到你的选择，接着往下做'){
      heading.remove();
      var note=message.querySelector('.resume-note');
      if(/^(?:闸门已提交 ——|正在提交计划审批$|智能体正在按你的选择继续，)/.test(note?.textContent||'')) note.remove();
    }
  });

  /* ~接入改动（2026-10-12）：进度条与附件条是**视图级**的骨架，只有 startWork() 画过。
     刷新 / 换任务走的是这一条路，必须补一次 —— 否则顶上那块永远是空的（实测那 67K
     原型 CSS 一直在，丢的就是 #w-steps 与 #attach-strip-work 这两块 DOM）。
     步骤取**本条任务记下的第几步**，不能一律第 0 步 —— 明明停在问题二却高亮
     「1 全局分析」，那是说假话。 */
  if(typeof t.step==='number'&&t.step>=0) runtime.curStep=t.step;
  /* ~接入改动（2026-10-12）：右栏闸门区也按任务贴回 —— 闸门现在只活在右栏，
     它不在 t.stream 里，不单独恢复的话刷新/切任务回来右栏会空掉。 */
  railGateLoad(t.id,t.rail);

  /* ── 先出画面（2026-10-23 拆成两拍）─────────────────────────────────────
     换台真正必需的只有三件事：容器切过去、骨架补上、视图落下来。三件都便宜。
     原先把「右栏对账（railSync 三次全量 DOM 扫描）+ 两条单例通道的 reuse
     （1+4~6 次请求）」也塞进这一拍同步做，于是点一下左栏要等这一整套跑完
     才看得见画面 —— 那正是「切任务卡一下」的来源。 */
  workChromeSkeleton();
  go('work');
  scrollBottom();

  /* ── 后补资产：恢复推到下一帧 ────────────────────────────────────────── */
  resumeAssetsSoon(t);
  return true;
}

/**
 * 换台后的资产恢复：右栏对账 + 把两条单例通道换成**本条任务**的。
 *
 * 为什么必须放到下一帧：这一拍是纯恢复性质（对话区已经贴好了，用户看得见东西），
 * 但它很贵 —— railSync 全量扫三遍 DOM、分析 reuse 打 1 次树 + 4~6 次内容请求、
 * 动画 reuse 再打 1 次。同步做等于把首帧时间拉长到这些请求排队之后。
 * 双 rAF：第一帧把 DOM 变化提交并画出去，回调落在同一帧绘制之后。
 *
 * 守一条：跑之前再看一次「前台还是不是这条」。16~30ms 里用户又点走的话，
 * 这份恢复就是给一条已经不在前台的对话做的 —— 白白覆盖当前那条的通道状态。
 */
export function resumeAssetsSoon(t){
  var run=function(){
    if(runtime.workHostId!==t.id) return;
    railSync();

    /* 分析通道是模块级单例：换到这一条之前先把上一条的全局结果摘掉，
       否则渲染层会把**上一条任务**的分析贴进这一条的对话里。摘完再试接回本条的
       既有产物（reuse 命中就不再烧模型调用；没命中就维持空态，等用户推进流程）。 */
    var H=getAnalysisHooks();
    var fallbackRef=function(){
      var ref=analysisRef(state.workTitle,!!t.fromDetail);
      if(!ref&&t.threadId){
        ref={
          protoId:t.protoId||'',
          caseId:t.caseId||('session-'+t.threadId),
          title:(t.displayTitle||t.title||'未命名赛题').slice(0,40),
          text:t.title||'',
          source:t.fromDetail?'builtin':'user',
          attachments:[]
        };
      }
      return ref;
    };
    if(H){
      if(H.resetRuns) H.resetRuns();
      var ref=fallbackRef();
      /* 2026-10-23：右栏产物面板得自己长回来。artifactCardBoot 原来只在分析 run
         收尾时被调过，走恢复这条路没人建卡 —— 盘上明明有产物，右栏却一直空着
         （刷新后用户以为产物丢了）。这里补一次挂载 + 拉树，幂等。 */
      if(ref) artifactCardBoot(ref.caseId);
      if(ref){
        if(H.reconnect) H.reconnect(ref,workHost());
        if(H.reuse) H.reuse(ref).catch(function(){});
      }
    }

    /* ~接入改动（2026-10-13）：动画通道同为模块级单例，同一个道理 —— 通道里挂着的
       若是**另一道题**的会话，摘掉并接回这一条的既有产物（右栏「演示」面板跟着换）；
       就是本题（含后台还在跑）则不动，面板原样续着画。 */
    var A2=getAnimationHooks();
    if(A2&&A2.reuse){
      var aref=fallbackRef();
      var acur=A2.currentCase?A2.currentCase():null;
      if(aref) runtime.animRealTried=true;   /* 真实通道接管，不回落到内置演示 */
      if(aref&&(!acur||acur.caseId!==aref.caseId)){
        animRealRevoke();
        runtime.animRealOn=false;
        animRailReset();
        A2.reuse(aref).then(function(ok){
          if(runtime.workHostId!==t.id) return;
          if(ok){ runtime.animRealOn=true; runtime.animRealTried=true; animRealRegister(); animRailRender(); }
        });
        /* 被动跟随后续落盘的动画（reuse 只读一次） */
        if(A2.watch) A2.watch(aref,{ isPaused: function(){ return state.view!=='work'; } });
      }else{
        if(aref&&A2.watch&&A2.status&&A2.status()==='idle') A2.watch(aref,{ isPaused: function(){ return state.view!=='work'; } });
        if(A2.status&&A2.status()!=='idle') runtime.animRealOn=true;
      }
      /* 恢复订阅与节拍，后续档位才会重画右栏 */
      animRailStart();
    }
  };
  if(typeof requestAnimationFrame==='function'){
    requestAnimationFrame(function(){ requestAnimationFrame(run); });
  }else{
    setTimeout(run,16);
  }
}
