/* eslint-disable */
// @ts-nocheck
/* 工作台对话流、开题与自由输入。 */
import { PROBLEMS } from '../data/problems'
import { ART, IC_FILE } from '../data/ui'
import { getAnalysisHooks } from '../hooks'
import { $, esc, toast } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { createUuid } from '@/utils/uuid'
import { saveStream } from '@/stores/tasks'
import { go } from '../shell'
import { analysisBoot, analysisRef, artifactCardBoot, liveBoxHTML, refreshArtCard, sealRunBubble, scrollBottomIfStick } from './analysis'
import { attachBeginProblem } from './attachments'
import { animationWatch, realChannelsReset, regAnims } from './channels'
import { closeDrawer, openArt } from './drawer'
import { syncGate, syncSteps } from './gates'
import { railGateReset } from './rail'
import { workHost, workSessionBegin } from './session'
import { mkey, renderSteps, resetFlow, scrollBottom, setPhase } from './state'

export function artHTML(a,key){
  var m=ART[a.type];
  return '<button class="acard" id="art-'+key+'" onclick="openArt(\''+a.type+'\',\''+key+'\')">'+
    (a.autoBadge?'<span class="auto">自动弹出</span>':'')+
    '<span class="ai" style="background:'+m.c+'">'+m.icon+'</span>'+
    '<span class="at"><b>'+esc(a.title)+'</b><span>'+esc(a.sub)+'</span></span>'+
    '<span class="arrow">查看<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></span>'+
  '</button>';
}

export function actsHTML(node,key){
  if(!node.acts||!node.acts.length) return '';
  return '<div class="acts" id="acts-'+key+'">'+node.acts.map(function(b,i){
    return '<button class="abtn '+(b.cls||'gh')+'" id="abtn-'+key+'-'+i+'" onclick="'+b.f+'">'+b.ico+esc(b.t)+'</button>';
  }).join('')+'</div>';
}

export function fileChipsHTML(names){
  return '<div class="frecv">'+names.map(function(n){
    return '<span class="fchip">'+IC_FILE+'<span><b>'+esc(n)+'</b><span> · 已接收</span></span></span>';
  }).join('')+'</div>';
}

export function msgHTML(m,key){
  var isMe=(m.who==='me');
  return '<div class="msg '+(isMe?'me':'ai')+'">'+
    '<div class="bubble"><div class="txt">'+m.html+'</div>'+
    actsHTML(m,key)+
    (m.arts?'<div class="arts">'+m.arts.map(function(a,i){
        if(a.type===m.auto) a.autoBadge=true;
        return artHTML(a,key+'-'+i);
      }).join('')+'</div>':'')+
    '</div></div>';
}

export function pushMsg(m,key){
  key=key||mkey();
  regAnims(m);                 /* 走到这一步，才把这一步的演示登记进演示列表 */
  var div=document.createElement('div');
  div.innerHTML=msgHTML(m,key);
  var host=workHost(), message=div.firstChild;
  if(m.transcriptId) message.dataset.transcriptId=m.transcriptId;
  host.appendChild(message);
  if(m.who==='me'&&runtime.workHostId) saveStream(runtime.workHostId,host.innerHTML);
  scrollBottom();
  return key;
}

export function openArtOfType(m,key,type){
  if(!m||!m.arts) return;
  for(var i=0;i<m.arts.length;i++){
    if(m.arts[i].type===type){ openArt(type,key+'-'+i); return; }
  }
}

export function autoOpenArt(m,key){
  if(!m||!m.auto||!m.arts) return;
  for(var i=0;i<m.arts.length;i++){
    if(m.arts[i].type===m.auto){
      (function(idx){ setTimeout(function(){ openArt(m.auto,key+'-'+idx); },700); })(i);
      return;
    }
  }
}

export function thinking(cb){
  var el=document.createElement('div');
  el.className='msg ai';
  el.innerHTML='<div class="bubble"><span class="thinking"><i></i><i></i><i></i>AI 正在思考</span></div>';
  workHost().appendChild(el);
  scrollBottom();
  setTimeout(function(){ el.remove(); cb(); scrollBottom(); },820);
}

/** 开题气泡的正文：题面 + 这次交了什么文件（~接入改动 2026-10-12） */
export function submitBriefHTML(title){
  var h='<span class="ub-title">'+esc(title||'（未命名题目）')+'</span>';
  var H=getAnalysisHooks();
  var list=(H&&H.heldList)?(H.heldList('home')||[]):[];
  var prob=[],data=[];
  for(var i=0;i<list.length;i++){
    if(list[i].kind==='problem') prob.push(list[i].name); else data.push(list[i].name);
  }
  if(prob.length||data.length){
    h+='<div class="ub-files">'+submitChipsHTML('题目',prob)+submitChipsHTML('附件',data)+'</div>';
  }else{
    h+='<div class="ub-none">未提交文件</div>';
  }
  return h;
}

export function submitChipsHTML(kind,names){
  var h='';
  for(var i=0;i<names.length;i++){
    h+='<span class="fchip">'+IC_FILE+'<span><b>'+esc(names[i])+'</b><span> · '+kind+'</span></span></span>';
  }
  return h;
}

export function startWork(title,fromDetail){
  state.workTitle=title||'新题目';
  workSessionBegin(!!fromDetail);   /* ~接入改动：登记一条工作台任务（任务仓） */
  railGateReset();   /* ~接入改动（2026-10-12）：开新题时右栏不能留着上一条任务的闸门 */
  $('w-title').textContent=state.workTitle.length>46?state.workTitle.slice(0,46)+'…':state.workTitle;
  workHost().innerHTML='';
  closeDrawer(true);
  resetFlow();
  runtime.animBank=[]; runtime.animCur='0'; runtime.animFull=false;  /* 重新开始：演示列表清空，按流程逐步追加 */
  renderSteps(0);
  setPhase('intro');
  go('work');
  /* ~接入改动：fromDetail 为假时 detailId 是上一道题的残留，不能拿它判「是不是演示题」*/
  var p=fromDetail?PROBLEMS.filter(function(x){return x.id===state.detailId})[0]:null;
  var isDemo=!!(p&&p.demo);
  var up=isDemo
    ? '（已上传题目及附件）<br><b>2026 国赛 C 题</b>：微网与外部电网的电力调控策略。<br>附件1.xlsx（144 个时段的电价 / 小区负载 / 光伏预测）、附件2.xlsx（2025 全年逐日实际负载与光伏）、附件3.xlsx（0:00 / 6:00 / 12:00 / 18:00 四时刻预报）、附件4.xlsx（全年分时电价）。'
    : '（题目已上传）<br>'+esc(state.workTitle);
  /* ~接入改动：这条用户消息记的是「用户干了什么」+「交了什么文件」，不是一条系统回执 */
  if(!isDemo) up=submitBriefHTML(state.workTitle);
  up=(fromDetail?'在平台复现一遍':'开始演易')+'<br>'+up;
  pushMsg({who:'me',html:up},mkey());
  /* ~接入改动（2026-10-08）：开场白只认智能体的全局分析产出，内置剧本已删 */
  /* ~接入改动：换了一道题，先摘掉上一题已上传的附件。
     只摘「已上传」，不动还没上传的 —— 首页是「先选文件、再点开始演易」，
     这个动作发生在开题那一刻，把待上传的清掉就白选了 */
  attachBeginProblem();
  /* ~接入改动：新起一道题，把三条真实通道的上一题结果清掉（动画/代码是本题专属）*/
  realChannelsReset();
  /* ~接入改动：有真实通道的题目先读题再走流程；其余题目行为不变。
     动画在后台生成（不阻塞对话），进度在右下角小浮窗里 */
  /* ~接入改动（2026-10-12）：进工作台只发**一条** run（智能体全权驱动）。
     过去这里 cb 里还要接着走（全局分析 / 题意确认 / 逐问分析）那套脚本，
     现在没有了：分析、四问、论文全部由智能体自己推进，前端只画事件流与产物卡。 */
  /* ~接入改动（2026-10-27）：动画不再与解答并行。S2 由智能体在 S1b 通过后派发，
     站点只被动跟随产物；手动入口见 channels.animationBoot。 */
  runtime.analysisFromDetail=!!fromDetail;
  animationWatch();
  var initRef=analysisRef(state.workTitle,!!fromDetail);
  if(initRef) artifactCardBoot(initRef.caseId,{deferRefresh:true});
  analysisBoot(state.workTitle,!!fromDetail,function(){});
}

export function sendInWork(){
  $('work-input')?.dispatchEvent(new Event('smyy:chat-submit'));
}

/* ~接入改动（2026-10-12）：对话区不再有写死的分支树。
   你说一句，就原样交给智能体：它自己决定是回答、是接着做，还是反过来问你。
   它问你时走平台的真闸门（ui_form_advanced / ui_gate）—— 前端画的写死选择卡已删。 */
export function userTurn(v){
  intentAsk(v);
}

/* ── 对话区自由输入（非原型原码）─────────────────────────────────────────

   工作台对话区只有这一个发送口：把用户的一句话原样交给智能体，答案实时画进对话区。
   前端**不做意图粗筛** —— 原来的「流程指令 / 题目相关问答 / 无关话题」分流、
   规范指令按钮与无关话题答复，已随 utils/analysis/intent.ts 一并删除；
   是不是指令、要不要推进流程，由智能体按它自己的 AGENTS.md 判定。 */
/**
 * 把用户的一句话交给智能体 —— 工作台对话区**唯一**的发送口（2026-10-12 重写）。
 *
 * 与读题气泡同构：留一个 .lv-stream 装事件流、700ms 重画一次；平台真闸门
 * （ui_form_advanced / ui_gate）由 syncGate 统一展示在右栏。
 *
 * 它**不推进任何前端流程** —— 前端已经没有流程可推了。用户说「继续」，智能体
 * 自己知道该继续什么；用户只是问一句，它就只答一句。
 */
export function intentAsk(v, options = {}){
  var H=getAnalysisHooks();
  /* 两态拆开（2026-10-14 用户现场：后端活得好好的，卡的其实是题面）——
     「连不上」只留给通路真的断了（没注册钩子）；题面解不出来要说清是题面的事，
     别再拿「检查登录、后端在不在跑」把人支去查网络。 */
  if(!H||!H.ask){
    pushMsg({who:'ai',html:'<h4>现在连不上智能体</h4>'+
      '<p class="src-note">这条通路要连上智能体才能回答：检查一下登录状态、后端是不是在跑。这一句没有发出去。</p>'},mkey());
    return;
  }
  var ref=options.ref||analysisRef(state.workTitle,runtime.analysisFromDetail);
  if(!ref){
    var t=(state.workTitle||'').slice(0,40);
    pushMsg({who:'ai',html:'<h4>这道题还没有可用的题面</h4>'+
      '<p class="src-note">当前题面「'+esc(t)+'」太短，也拿不到题目文件 —— 这道题的题面原本由题目文件承担，文件在页面刷新后就丢了。回首页把题干写全，或把那份题目文件重新传一次（推荐，能接回原会话）；内置真题请走题库详情页进入。这一句没有发出去。</p>'},mkey());
    return;
  }
  var runId='ask-'+createUuid();
  pushMsg({who:'me',html:esc(v).replace(/\n/g,'<br>'),transcriptId:'u-'+runId},mkey());
  var userEl=workHost()?.lastElementChild;
  var el=document.createElement('div');
  el.className='msg ai';
  el.innerHTML='<div class="bubble"><div class="txt">'+
    '<div class="an-head"><h4>智能体正在处理</h4>'+
    '<p class="src-note">正在发送这句话，受理情况和回复会显示在这里</p>'+
    /* 排队行：后端忙时这一句会先排队（同一会话只允许一个活跃 run），
       用户必须看得见它在等什么 —— 否则「输入框吞了消息」和「发不出去」体感一样。
       文案由 analysis 模块给（`askWaitNote`），这里只负责显示/隐藏。 */
    '<p class="src-note ask-wait" style="display:none"></p></div>'+
    liveBoxHTML()+
    '</div></div>';
  workHost().appendChild(el);
  scrollBottom();

  var liveBox=el.querySelector('.lv-stream');
  if(H.liveMount) H.liveMount(liveBox);
  options.signal?.addEventListener('abort',function(){
    if(H.liveRender) H.liveRender(liveBox);
    sealRunBubble(el,liveBox,H,'本页已停止接收');
    stop();
  },{once:true});
  var done=false, waitEl=el.querySelector('.ask-wait'), timer=setInterval(function(){
    if(H.liveRender) H.liveRender(liveBox);
    syncGate(el,H);
    syncSteps();
    /* 排队说明（等后台收尾时才有）—— 等值守卫：内容不变就不碰 DOM */
    if(waitEl&&H.askWaitNote){
      var note=String(H.askWaitNote()||'');
      if(waitEl.textContent!==note){ waitEl.textContent=note; waitEl.style.display=note?'':'none'; }
    }
    /* 这一轮里智能体可能刚写/重写了产物（内部按签名去重，没变就不打接口） */
    refreshArtCard();
    scrollBottomIfStick();
  },700);
  function stop(){ done=true; if(timer){ clearInterval(timer); timer=null; } }
  function say(note){ stop(); sealRunBubble(el,liveBox,H,note); }

  return H.ask(ref,v,{...options,runId}).then(function(res){
    if(done || options.signal?.aborted) { stop(); return res; }
    stop();
    if(res?.notSent && options.fromOutbox && !H.liveActive?.(liveBox)){
      el.remove();
      userEl?.remove();
      if(runtime.workHostId && workHost()) saveStream(runtime.workHostId,workHost().innerHTML);
      return res;
    }
    if(H.liveRender) H.liveRender(liveBox);
    var hasLiveErr=!!liveBox?.querySelector?.('.lv-error');
    var heading=el.querySelector('.an-head h4'), caption=el.querySelector('.an-head > .src-note');
    if(heading) heading.textContent=res?.pending?'正在接回后台输出':res&&res.ok?'智能体回复':'本轮回复未完成';
    if(caption) caption.textContent=res&&res.ok?'本轮回复已完成':(hasLiveErr&&!res?.pending&&!res?.retryGate?'请查看下方报错说明':((res&&res.note)||'请核对会话状态'));
    if(res?.pending){
      el.dataset.receiptPending='true';
      if(H.liveRender) H.liveRender(liveBox);
      return res;
    }
    if(res?.retryGate){
      if(heading) heading.textContent='闸门未发出';
      caption?.insertAdjacentHTML('afterend','<button type="button" class="abtn gh gate-retry" data-retry-gate>重新请求闸门</button>');
      return res;
    }
    /* 有正文就已经画在气泡里了；只有真的一个字都没有才把整条气泡收掉 */
    if(res&&res.ok){ sealRunBubble(el,liveBox,H); return res; }
    var note=hasLiveErr?'本轮执行未完成，请查看下方说明':((res&&res.note)||'原因未明');
    say(note);
    return res;
  }).catch(function(e){
    if(done) return;
    stop();
    say((e&&e.message)||'这句话没能发出去');
  }).then(function(res){
    /* ~接入改动（2026-10-14）：这一轮结束后把产物卡重拉一次。
       智能体在这一轮里可能刚写了新版本（逐问分析、重做、继续往下做），
       卡片不重拉就永远停在开题那一刻的清单，用户会误以为「重做没生效」。 */
    if(!options.signal?.aborted && !res?.notSent){
      refreshArtCard(true);
      // A tool-only turn can leave the parent waiting without a text reply.
      if(res&&H.reconnect) H.reconnect(ref,workHost());
    }
    return res||{ok:false,text:'',note:'对话未完成 请核对会话'};
  });
}
