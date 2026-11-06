/* eslint-disable */
// @ts-nocheck
/* 真实分析通道：事件流、产物卡、报告卡与开题入口。 */
import { QUIZ } from '../data/ui'
import { getAnalysisHooks } from '../hooks'
import { $, esc } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { isTransportErrorText } from '@/utils/analysis/transportError'
import { openArtifactSandbox } from '@/legacy/bridge/artifactSandbox'
import { attachHasProblem, attachStripSync } from './attachments'
import { pushMsg } from './chat'
import { openArtifactView } from './drawer'
import { syncGate, syncSteps } from './gates'
import { railArtCount, railArtHost, railTabBadgeRefresh } from './rail'
import { workHost } from './session'
import { mkey, scrollBottom, setPhase } from './state'

/** 四问的中文序号，用来拼「问题一」这种说法 */
export function analysisCnAt(i){ return (QUIZ[i]&&QUIZ[i].cn)||String(i+1); }

/** 本道题在题库里的题号；只有从详情页进来时它才代表本题 */
export function analysisProtoId(){ return runtime.analysisFromDetail?(state.detailId||''):''; }

/**
 * 当前这道题该用哪份题面（内置真题用内置题面，用户自己输入的题目用用户文本）。
 *
 * ⚠️ state.detailId 只在「从详情页进入」时才是本道题的题号。它是个全局状态，
 *    看完 C 题详情页再回首页输入自己的题时，它还留着 'p3' —— 无条件传进去
 *    会让内置 C 题题面顶掉用户刚输入的题面。所以只认 fromDetail 这一种情况。
 */
export function analysisRef(title,fromDetail){
  var H=getAnalysisHooks(); if(!H) return null;
  var fd=!!fromDetail;
  /* 第 4 参 = 「题面由题目文件承担」：只有首页入口才可能走到这种情况
     （从详情页进来用的是题库里的内置题面）。flow 据此决定 caseId 与题面正文。
     第 5 参 = 刷新后的兜底：开题那一刻记下的题目文件名（暂存区已空时用它）。 */
  return H.resolveCase(fd?analysisProtoId():'', title||state.workTitle||'', fd, !fd&&attachHasProblem('home'), fd?[]:(runtime.analysisPaperNames||[]));
}

/**
 * 附件口径的实话。
 *
 * 三条：真传上去了就说「已上传、可读」；没传上去要把原因说出来（别让用户以为传了）；
 * 一个都没有就照旧写明「没有随请求提交」。含糊不得 —— 智能体那边「缺件即停」的
 * 硬约束靠的就是这个口径。
 */
export function analysisAttachNote(ref){
  var H=getAnalysisHooks();
  var held=(H&&H.heldList)?H.heldList('home'):[];
  var up=0, wait=0, probUp=0, dataUp=0;
  for(var i=0;i<held.length;i++){
    var isP=held[i].kind==='problem';
    if(held[i].uploaded){ if(isP) probUp++; else dataUp++; }
    else wait++;
  }
  up=probUp+dataUp;
  var fail=(H&&H.attachFailureText)?(H.attachFailureText()||''):'';
  var bits=[];
  if(wait) bits.push('正在把你选的 '+wait+' 个文件传到本题会话…');
  if(probUp) bits.push('题目文件'+(probUp>1?'（'+probUp+' 份）':'')+'已上传到本题会话，智能体按它来理解题目。');
  if(dataUp) bits.push('另有 '+dataUp+' 个数据附件已上传到本题会话工作区，智能体可以直接读取。');
  if(ref&&!ref.text) bits.push('这次没有在输入框写题面，题目内容以题目文件为准 —— 智能体会先读它。');
  if(fail) bits.push('有文件没能传上去：'+fail+'。');
  if(!up&&!wait&&!fail) bits.push('本次没有附件随请求提交；题面里若点名了附件，智能体会按「未读取」如实登记，不会凭文件名推测里面的数据。');
  return '<p class="src-note">'+esc(bits.join(''))+'</p>';
}

/**
 * 读题气泡的**头部**：标题 + 附件口径 + 进度 + 跳出口。
 *
 * ⚠️ **实时对话区不在这里** —— 它由旁边那个 .lv-stream div 单独承载。
 * 为什么拆成两个兄弟节点：头部每隔 700ms 整体重写一次（进度在变），如果实时区
 * 也在这个字符串里，每重写一次就把智能体刚画上去的思考/工具块冲掉一次。
 *
 * ⚠️ **进度行里不带秒数**（2026-10-13 改）：analysisHeadHTML 现在只出**模具**，
 * .an-meter 是空的，秒数由 paintText 走 textContent 补。原因：头部每 700ms
 * 重写一次，而秒数每秒都在变 —— 秒数留在字符串里，等值守卫就永远不成立，
 * 头部连同里面的「跳过等待」按钮每秒被重建一次（按钮的监听器随即失效）。
 */
export function analysisHeadHTML(ref){
  return '<h4>正在读题并生成分析</h4>'+
    '<p>智能体正在对<b>'+esc(ref.title||'这道题')+'</b>先做整题分析与路线设计；随后由你逐问选择模型、确认分析，再进入动画、代码自检与运行回传，最后生成论文框架和标准化论文。</p>'+
    analysisAttachNote(ref)+
    '<p class="an-meter"></p>'+
    '<div class="run-acts"><button class="abtn gh an-skip">跳过等待</button></div>';
}

/** 头部进度行这一刻的文字（秒数在这里、不在模具里） */
export function analysisMeterText(){
  var H=getAnalysisHooks();
  var st=H?H.status():'idle';
  if(st!=='running') return '正在准备工作区…';
  return (H&&H.progressText&&H.progressText())||'';
}

/**
 * 只改文本节点，**不重建 DOM**。
 *
 * 秒数这类「每秒都在变、但结构没变」的内容走这里：整块 innerHTML 重写会把
 * 子节点全部换掉（转圈动画重头转、按钮监听器失效），而 textContent 是原地更新。
 */
export function paintText(root,sel,text){
  if(!root) return;
  var n=root.querySelector(sel);
  if(n&&n.textContent!==text) n.textContent=text;
}

/**
 * 头部只重写模具、不重写进度：模具与时间无关 ⇒ 只有「工具调用次数 / 最近工具 /
 * 附件口径 / 状态」这些**真变了**的时候才动 DOM。
 */
export function syncHead(el,ref){
  if(!el) return;
  var head=el.querySelector('.an-head');
  if(!head) return;
  var mold=analysisHeadHTML(ref||{});
  if(head.getAttribute('data-mold')!==mold){
    head.innerHTML=mold;
    head.setAttribute('data-mold',mold);
  }
  paintText(head,'.an-meter',analysisMeterText());
}

/** 实时对话区的挂载点 —— 智能体的思考 / 工具调用 / 正文都画进这里 */
export function liveBoxHTML(){ return '<div class="lv-stream"></div>'; }

/** 产物卡的容器（内部由 analysis 模块整块重画） */
export function artifactCardBoxHTML(){ return '<div class="art-card"></div>'; }

/** 产物卡的事件委托：刷新按钮 / 点卡片看内容 */
export function bindArtifactCard(box,H,caseId){
  box.addEventListener('artifacts-refreshed',function(){ railArtCount(box); });
  box.addEventListener('click',function(ev){
    var t=ev.target;
    /* 从点击处往上找带 data-* 的那个节点（卡片是 button，刷新按钮也在里面） */
    while(t && t!==box && !(t.getAttribute && (t.hasAttribute('data-path')||t.hasAttribute('data-art-refresh')))) t=t.parentNode;
    if(!t || t===box || !t.getAttribute) return;
    var activeCaseId=box.getAttribute('data-case-id')||caseId;
    if(t.getAttribute('data-art-refresh')!==null){
      var p=H.artifactRefresh(box,activeCaseId);
      if(p&&p.then) p.then(function(){ railArtCount(box); });
      return;
    }
    var p=t.getAttribute('data-path'); if(!p) return;
    /* 短名与落盘名都跟着卡片走：原文件名（analysis_v1.0.md）全局稿与逐问稿重名，
       抽屉标题和下载文件名只看它必然分不清是哪一份。 */
    var lb=t.getAttribute('data-label')||'';
    var dn=t.getAttribute('data-dl')||'';
    if(t.hasAttribute('data-art-sandbox')){
      t.disabled=true;
      var exit=t.animate([{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(.98)'}],
        {duration:window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:120,fill:'forwards'});
      exit.finished.then(function(){ return openArtifactSandbox(p,lb,activeCaseId); })
        .catch(function(error){ toast(error.message); })
        .finally(function(){ exit.cancel(); t.disabled=false; });
      return;
    }
    var previewCaseId=activeCaseId;
    t.disabled=true;
    H.artifactPreview(p,box,previewCaseId).then(function(r){
      if(r) openArtifactView(lb||r.title,r.sub,r.html,r.path||p,dn||lb,r.caseId||previewCaseId,r.dispose);
    }).catch(function(error){ toast('预览失败：'+(error.message||String(error))); })
      .finally(function(){ t.disabled=false; });
  });
}

/**
/** 产物区 */
export function artifactCardBoot(caseId){
  var H=getAnalysisHooks();
  if(!H||!H.artifactMount) return;
  var host=railArtHost(true);
  if(!host) return;                      /* 不在工作台视图 / 右栏不在：不画，也不回退到对话区 */
  var box=host.querySelector('.art-card');
  if(!box){
    box=document.createElement('div');
    box.className='art-card';
    host.appendChild(box);
  }
  if(box.getAttribute('data-bound')!=='1'){
    box.setAttribute('data-bound','1');
    bindArtifactCard(box,H,caseId);
  }
  H.artifactMount(box,caseId);
  var p=H.artifactRefresh(box,caseId);
  if(p&&p.then) p.then(function(){ railArtCount(box); });
  railTabBadgeRefresh();
}

/** 报告卡的容器（内部由 analysis 模块整块重画） */
export function reportCardBoxHTML(){ return '<div class="rep-card"></div>'; }

/** 报告卡的事件委托：重新生成 / 下载 Word / 预览原稿 / 重试 */
export function bindReportCard(box,H,caseId){
  box.addEventListener('click',function(ev){
    var t=ev.target;
    while(t && t!==box && !(t.getAttribute && t.hasAttribute('data-report'))) t=t.parentNode;
    if(!t || t===box || !t.getAttribute) return;
    var act=t.getAttribute('data-report');
    if(act==='analysis'||act==='paper'||act==='paper-outline'){ H.reportRefresh(box,caseId,act); return; }
    if(act==='download'){ H.reportDownload(box,caseId); return; }
    if(act==='preview'){
      H.reportPreview(box,caseId).then(function(r){
        if(r) openArtifactView(r.title,r.sub,r.html,r.path,r.title,r.caseId||caseId,r.dispose);
      }).catch(function(){});
      return;
    }
    /* refresh 与 retry 同一动作：重新走一遍「找主稿 → 导出」 */
    H.reportRefresh(box,caseId);
  });
}

/** 往对话区追一张分析报告卡 */
export function reportCardBoot(caseId){
  var H=getAnalysisHooks();
  if(!H||!H.reportMount) return;
  var el=document.createElement('div');
  el.className='msg ai';
  el.innerHTML='<div class="bubble"><div class="txt">'+reportCardBoxHTML()+'</div></div>';
  workHost().appendChild(el);
  var box=el.querySelector('.rep-card');
  if(!box) return;
  bindReportCard(box,H,caseId);
  H.reportMount(box,caseId);
  H.reportRefresh(box,caseId);
  scrollBottomIfStick();
}

/**
 * 运行结束后把气泡**定格**成一条运行记录。
 * @returns true = 已定格；false = 已删除
 */
export function sealRunBubble(el,liveBox,H){
  /* 认这个气泡自己的实时容器 —— 任务仓把对话分区之后，「当前容器」可能已经是
     别条任务的了，问全局状态会答错 */
  var keep=H.liveActive?H.liveActive(liveBox):false;
  /* 气泡里挂着闸门卡就不能删：智能体只发了思考/工具、还没写正文时 liveActive 为假，
     这时把气泡删掉等于把用户唯一能填表的入口删掉 —— 那条 run 会永远挂着 */
  if(!keep && el.querySelector('.gate-card')) keep=true;
  if(!keep){ el.remove(); return false; }
  if(H.liveRender) H.liveRender(liveBox);
  var head=el.querySelector('.an-head');
  /* ~接入改动（2026-10-08）：分析过程不再上屏（思考 / 工具调用只留一个转圈），
     所以定格后这条气泡里只剩智能体说的话 —— 头部那几行读题进度收尾后没有意义，
     直接清掉，免得一条「正文」气泡还顶着「正在读题并生成分析」的标题 */
  if(head) head.innerHTML='';
  return true;
}

/* ==================================================================
   智能滚动
   ================================================================== */
export function stickEl(){
  var st=$('stream');
  if(!st) return null;
  if(!st.__tjdcStickBound){
    st.__tjdcStickBound=true;
    st.addEventListener('scroll',function(){
      var top=st.scrollTop;
      if(typeof st.__tjdcTop==='number' && top<st.__tjdcTop-4) st.__tjdcStick=false;
      else if(st.scrollHeight-top-st.clientHeight<120) st.__tjdcStick=true;
      st.__tjdcTop=top;
    },{passive:true});
  }
  return st;
}

export function scrollBottomIfStick(){
  var st=stickEl();
  if(!st) return;
  if(st.__tjdcStick===false) return;   /* 用户正在看前面的内容，别动他的视口 */
  st.scrollTop=st.scrollHeight;
  st.__tjdcStick=true;
  st.__tjdcTop=st.scrollTop;
}

/**
 * 进工作台时的读题闸门。
 *
 * 一次 run 覆盖四个问题，所以只在入口等一次；后面每一步读的都是同一份缓存，
 * 不会再等第二次。失败 / 超时 / 用户点跳过，都直接放行走内置剧本。
 */
export function analysisBoot(title,fromDetail,cb){
  runtime.analysisFromDetail=!!fromDetail;   /* 后面每一步都要用它决定题面来源 */
  var H=getAnalysisHooks();
  if(!H){ cb(); return; }
  var ref=analysisRef(title,fromDetail);
  if(!ref){ cb(); return; }

  var el=document.createElement('div');
  el.className='msg ai';
  el.innerHTML='<div class="bubble"><div class="txt">'+
    '<div class="an-head">'+analysisHeadHTML(ref)+'</div>'+
    liveBoxHTML()+
    '</div></div>';
  workHost().appendChild(el);
  scrollBottom();
  syncHead(el,ref);   /* 进度行首帧：秒数走 textContent，不进模具 */

  var liveBox=el.querySelector('.lv-stream');
  if(H.liveMount) H.liveMount(liveBox);

  var done=false, timer=null;
  function finish(){
    if(done) return; done=true;
    if(timer) clearInterval(timer);
    sealRunBubble(el,liveBox,H);
    cb();
    /* ~接入改动（2026-10-09，P2；2026-10-10 调序）：先追「分析报告」卡（成品，能直接
       下载 Word）再追「智能体产物」卡（清单）。理由与站点一贯的口径一致：成品先行、
       明细在后 —— 产物清单可能很长，成品压在它下面要滚半天才看得见。 */
    reportCardBoot(ref.caseId);
    /* ~接入改动（2026-10-09）：分析跑完（或接回已有产物）后追一张产物清单卡。
       放在 cb() 之后 —— cb 里还会往对话区推分析/候选模型那几条，这些卡排在它们后面。
       会话坐标在挂载那一刻冻结（ref.caseId），切到别的任务后点刷新也不会读错会话。 */
    artifactCardBoot(ref.caseId);
  }
  /* 事件委托，**不绑在按钮节点上**（2026-10-13）：头部现在有了等值守卫、不再
     每秒重建，但状态一变还是可能重写 —— 绑节点上的监听器会随之一并消失。
     挂在外层容器上就与重写无关了。 */
  el.addEventListener('click',function(ev){
    var t=ev.target;
    if(t&&t.closest&&t.closest('.an-skip')) H.skip();
  });

  /* 刷新后产物可能已经在会话里 —— 先试读；读到就不烧模型调用 */
  H.reuse(ref).then(function(ok){
    if(done) return;
    if(ok) finish(); else H.start(ref);
  }).catch(function(){ if(!done) H.start(ref); });

  timer=setInterval(function(){
    var st=H.status();
    /* 头部：只重写模具（与时间无关），秒数走 paintText；实时区原样累加 */
    if(!done) syncHead(el,ref);
    if(H.liveRender) H.liveRender(liveBox);
    syncGate(el,H);
    syncSteps();
    /* 跟随期间新落盘的产物要跟手出现在清单里（内部按签名去重，没变就不打接口） */
    refreshArtCard();
    attachStripSync('home');
    attachStripSync('work');
    /* 粘底才滚 —— 用户往上翻看前面的内容时不许把他拽回来 */
    scrollBottomIfStick();
    if(st==='done'||st==='failed'){
      if(st==='failed'){
        /* 内置剧本已删（2026-10-08）：拿不到就如实说原因，不再拿写死内容顶上。
           2026-10-28：模型流中断不再写「智能体没有返回」—— 这时后台往往还在
           run-failure-retry，写「没返回」会误导用户以为任务已经死了。 */
        var why=H.failureText()||'';
        var transport=isTransportErrorText(why);
        pushMsg({who:'ai',html:'<h4>'+(transport?'模型流中断，暂时没接到结果':'智能体这次没有返回分析结果')+'</h4>'+
          '<p class="src-note">'+(transport
            ? '后台可能仍在自动重试；已落盘的产物会在刷新后自动接回。'
            : '这一步的内容由智能体实时生成，本次没拿到。你可以在下方输入框里追问，或重新发一次题。')+'</p>'+
          (why?'<p class="src-note">原因：'+esc(why)+'</p>':'')},mkey());
      }else{
        /* 2026-10-20（用户报「子问题结束之后没有回应，我一直在等」）：全局分析跑完
           必须**明确交棒**。早先这里什么都不说，气泡一收尾页面上就再没有任何动静，
           用户不知道「已经做完了、下一步该我说一句」。 */
        pushMsg({who:'ai',html:'<h4>全局分析已完成</h4>'+
          '<p>整题分析与建模路线已生成，逐问选模和完整分析由你在对话中继续推进。文件在右侧「产物」里（<b>全局分析</b>）。</p>'+
          '<p class="next">我停在这里等你发话 —— 前端不会自己往下跑：</p>'+
          '<div class="quick-row">'+
          '</div>'},mkey());
        setPhase('needNext');
      }
      finish();
    }
  },700);
}

/** 代码那一步的来源说明：分析由智能体生成，代码这一步仍走内置通道 */
export function analysisCodeNote(){
  var H=getAnalysisHooks(); if(!H) return '';
  return H.codeNote()||'';
}

/** 产物抽屉里的真实文档；没有真实产物返回空串，抽屉回落到原有内容 */
export function analysisLiveBody(type){
  var H=getAnalysisHooks(); if(!H) return '';
  return H.liveDoc(type)||'';
}

/**
 * 把对话区那张产物卡重拉一次 —— **按签名去重**。
 *
 * 为什么要去重（2026-10-14）：跟随会话期间这条函数会被 700ms 的进度轮询叫到，
 * 每次真拉一遍产物树就是白打接口。签名（`artifactStamp`）只在产物清单真的变了
 * 时才抬 —— 于是「有新东西落盘」立刻上屏，其余时刻一次网络请求都不发。
 *
 * 为什么需要：产物卡只在「开题那次 run 跑完」挂载并刷过一次（`artifactCardBoot`），
 * 之后的推进全靠对话驱动 —— 没有这一步，智能体重做/续做写下的新版本在清单里看不见。
 * 卡里的树本来就是「本会话 + 全部子会话」的合并，重拉一次就够，不做轮询
 * （2026-10-09 用户拍板：跑完自动刷一次 + 手动刷新）。
 *
 * 只认当前任务那张卡：没有卡（还没走到分析那一步）就什么都不做。
 */
export var LAST_ART_STAMP=-1;

export function refreshArtCard(force=false){
  var H=getAnalysisHooks();
  if(!H||!H.artifactRefresh) return;
  var stamp=H.artifactStamp?Number(H.artifactStamp())||0:0;
  if(!force&&stamp===LAST_ART_STAMP) return;
  /* 2026-10-20：产物卡搬到右栏了，这里也要跟着改口径 —— 否则「跟随期间新落盘的
     产物跟手出现」这条会静默失效（对话区已经没有 .art-card 了） */
  var host=railArtHost(false);
  if(!host) return;
  var box=host.querySelector<HTMLElement>('.art-card');
  if(!box) return;
  var ref=analysisRef(state.workTitle,runtime.analysisFromDetail);
  if(!ref) return;
  LAST_ART_STAMP=stamp;
  var p=H.artifactRefresh(box,ref.caseId);
  if(p&&p.then) p.then(function(){ railArtCount(box); });
}
