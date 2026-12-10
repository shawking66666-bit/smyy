/* eslint-disable */
// @ts-nocheck
/* 真实动画与代码通道：生成进展、登记、右栏演示面板。 */
import { animRealActive, animRealFrameHTML, animRealItems, animRealRevoke, fsBtnHTML, hookAnimFrame } from '../animation'
import { ART, QUIZ, STEPS } from '../data/ui'
import { getAnalysisHooks, getAnimationHooks, getCodegenHooks } from '../hooks'
import { $, esc, hl, toast } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { analysisCnAt, analysisCodeNote, analysisRef, paintText } from './analysis'
import { pushMsg } from './chat'
import { artBody, drawerAnim } from './drawer'
import { openSandboxRun, sandboxRunBtn } from './sandbox'
import { workHost } from './session'
import { mkey, qi, scrollBottom } from './state'

export function genAnim(k,title,sub){
  for(var i=0;i<runtime.animBank.length;i++){
    if(runtime.animBank[i].k===k){ runtime.animCur=k; return; }
  }
  runtime.animBank.push({k:k,title:title,sub:sub});
  runtime.animCur=k;
  refreshAnimDrawer();          /* 新生成一张：抽屉开着就立刻把这张演示加进列表 */
}

/* 抽屉正在看演示时，跟着流程进度刷新列表 */
export function refreshAnimDrawer(){
  if(!state.drawerOpen||state.drawerType!=='animation') return;
  var b=$('drawer-body'); if(!b) return;
  b.innerHTML=artBody('animation');
  drawerAnim(runtime.animCur);          /* 重渲染后回到当前这张演示（列表保持展开态） */
}

export function regAnims(m){
  /* ~接入改动：真实动画接管期间不登记内置演示（免得真实与内置混在一张列表里）*/
  if(animRealActive()){ animRealRegister(); return; }
  if(!m||!m.arts) return;
  for(var i=0;i<m.arts.length;i++){
    var a=m.arts[i];
    if(a.type==='animation') genAnim(a.k||'0',a.title,a.sub);
  }
}

/** 把真实档位登记进 runtime.animBank（regAnims 在接管期间改走这里） */
export function animRealRegister(){
  var list=animRealItems();
  for(var i=0;i<list.length;i++){
    var it=list[i], hit=null;
    for(var j=0;j<runtime.animBank.length;j++) if(String(runtime.animBank[j].k)===String(it.k)) hit=runtime.animBank[j];
    if(hit){ hit.title=it.title; hit.sub=it.sub; }
    else runtime.animBank.push({k:String(it.k),title:it.title,sub:it.sub});
  }
  refreshAnimDrawer();     /* 抽屉开着就立刻换成真实内容 */
}

/** 真实列表里那排标签的事件：渲染后才有，用 data-wired 防重复绑定 */
export function wireAnimTabs(){
  var box=$('drawer-body');
  if(!box) return;
  var all=box.querySelectorAll('[data-dq]');
  for(var i=0;i<all.length;i++){
    var b=all[i];
    if(b.getAttribute('data-wired')) continue;
    b.setAttribute('data-wired','1');
    b.addEventListener('click',(function(k){
      return function(){ drawerAnim(k); };
    })(b.getAttribute('data-dq')));
  }
}

/**
 * 动画抽屉的正文。
 *
 * 返回空串表示「真实通道没试过」→ 调用方（artBody）走内置那份列表。
 * 试过就一律由这里作答：生成中 / 没生成出来 / 已就绪三种口径分明，
 * 绝不拿内置演示冒充真实结果。
 */
function animationStatusLabel(status, count){
  var labels={ running:'生成中', preview:'可预览', review:'待复核', done:'验收通过', failed:'失败' };
  return (labels[status]||'待启动')+(count?' · '+count+' 档':'');
}

export function animRealDrawerHTML(){
  if(!runtime.animRealTried) return '';
  var A=getAnimationHooks();
  var head='<div class="card-h">'+ART.animation.icon.replace('#fff','#17A2C4')+'<h3>可视化演示</h3>';
  var list=animRealItems();
  var st=A?A.status():'idle';
  var badge='<span class="tag-c" style="font-size:11px">'+animationStatusLabel(st,list.length)+'</span>';
  if(!list.length){
    var running=st==='running';
    var tip=running?'正在生成分析动画…':'这一档还没有真实动画';
    var why=(!running&&A&&A.failureText)?(A.failureText()||''):'';
    return '<div class="card">'+head+badge+'</div>'+
      '<div class="card-b">'+
        '<div class="stage dim"><div class="stage-empty">'+esc(tip)+'<span>四问分析完成并确认后，智能体开始生成动画；完成一档就出现在这里</span></div></div>'+
        '<p class="src-note">这里的动画由分析动画智能体按本题题面生成，不是平台内置演示。'+(why?('这次没拿到：'+esc(why)+'。'):'')+'</p>'+
      '</div></div>';
  }
  var cur=String(runtime.animCur), has=false;
  for(var i=0;i<list.length;i++) if(String(list[i].k)===cur) has=true;
  if(!has) cur=String(list[0].k);
  runtime.animCur=cur;
  var cards=list.map(function(it){
    var k=String(it.k);
    return '<button class="acard'+(k===cur?' open':'')+'" id="dq-'+esc(k)+'" data-dq="'+esc(k)+'" style="margin-bottom:8px">'+
      '<span class="ai" style="background:linear-gradient(120deg,#12A594,#1E9FC4)">'+esc(k)+'</span>'+
      '<span class="at"><b>'+esc(it.title)+'</b><span>'+esc(it.sub)+'</span></span></button>';
  }).join('');
  return '<div class="card">'+head+badge+'</div>'+
    '<div class="card-b">'+
      '<div class="stage" id="d-stage">'+fsBtnHTML(cur)+animRealFrameHTML(cur)+'</div>'+
      '<p class="src-note">'+animRailNoteHTML(st,true,A)+'</p>'+
      '<div style="margin-top:14px">'+cards+'</div>'+
    '</div></div>';
}

/** 动画状态轮询（原 animFloatWatch，已去掉一切浮窗 UI） */
export function animStatusWatch(){
  var A=getAnimationHooks();
  if(!A) return;
  if(runtime.animPollTimer) clearInterval(runtime.animPollTimer);
  runtime.animPollTimer=setInterval(function(){
    var st=A.status();
    if(st==='done'||st==='preview'||st==='review'){
      clearInterval(runtime.animPollTimer); runtime.animPollTimer=null;
      runtime.animRealOn=true;
      animRealRegister();
    }else if(st==='failed'){
      clearInterval(runtime.animPollTimer); runtime.animPollTimer=null;
      runtime.animRealOn=true;
      refreshAnimDrawer();
    }
  },900);
}

export var ANIM_RAIL_TIMER=null;

export var ANIM_RAIL_SIG='';

export var ANIM_RAIL_CUR=null;

export var ANIM_RAIL_UN=null;

/** 右栏演示面板的容器；不在工作台视图 / 右栏不在时返回 null。
 *  画进 pane 里的 .rail-anim-body（shell 里预留的骨架），不整个替换 pane。 */
export function animRailHost(){
  if(typeof state==='undefined'||!state||state.view!=='work') return null;
  var pane=$('rail-pane-anim'); if(!pane) return null;
  return pane.querySelector('.rail-anim-body')||pane;
}

export function animRailBadge(n){
  var b=$('rail-anim-badge');
  if(b){ b.textContent=n?String(n):''; b.style.display=n?'':'none'; }
}

/** 自动跟随该看哪一档（见上方注释）；列表为空返回 null */
export function animRailFollow(list){
  if(!list.length) return null;
  var cur=Number(runtime.curStep)||0, floor=null, min=null;
  for(var i=0;i<list.length;i++){
    var k=Number(list[i].k);
    if(k===cur) return list[i];
    if(k<cur&&(!floor||k>Number(floor.k))) floor=list[i];
    if(!min||k<Number(min.k)) min=list[i];
  }
  return floor||min;
}

/** 当前该看哪一档：手动选中的还在列表里就尊重手动，否则自动跟随 */
export function animRailPick(list){
  if(ANIM_RAIL_CUR!==null){
    for(var i=0;i<list.length;i++) if(String(list[i].k)===String(ANIM_RAIL_CUR)) return list[i];
  }
  return animRailFollow(list);
}

/** 面板结构签名：档位集合 / 选中项 / 解答步骤 / 状态（失败时连原因一起）。
 *  ⚠️ 故意不含 progressText —— 里面有「已用时 N 秒」，每秒都变，进签名会让
 *  stage 里的 iframe 每 1.2 秒重建一次（动画反复重播）。进度只更新说明行。 */
export function animRailSig(){
  var A=getAnimationHooks();
  var bits=[A?A.status():'idle', animRealItems().map(function(x){return x.path+':'+x.updatedAt;}).join(','),
    ANIM_RAIL_CUR===null?'':String(ANIM_RAIL_CUR), String(runtime.curStep||0)];
  if(A&&A.failureText) bits.push(A.failureText());
  return bits.join('|');
}

/** 说明行文案（running 的进度文案由调用方带 noteSig 增量刷新） */
export function animRailNoteHTML(st,hasIt,A){
  if(st==='failed'){
    return esc(A?.failureText()||'动画通道没有返回结果');
  }
  if(st==='preview'||st==='review'){
    return esc(A?.failureText()||'等待本批动画验收');
  }
  if(st==='running'){
    return '智能体正在按本题题面生成分析动画'+((A&&A.progressText)?'：'+esc(A.progressText()):'…');
  }
  if(hasIt) return '在同一场景中查看整题推演 可播放讲解并操作参数 建议展开舞台查看';
  return '';
}

/** 档位 chips：STEPS 顺序；已出的可点切换，没出的置灰「待出」（与全屏 tab 同口径） */
export function animRailChipsHTML(list){
  if(list.length === 1) return '';
  var picked=animRailPick(list);
  var cur=picked?String(picked.k):null;
  var have={};
  for(var i=0;i<list.length;i++) have[String(list[i].k)]=list[i];
  var maxK=-1;
  for(var key in have){ var n=Number(key); if(n>maxK) maxK=n; }
  var total=Math.max(STEPS.length-1,maxK);
  var out=[];
  for(var s=0;s<=total;s++){
    var it=have[String(s)];
    var label=STEPS[s]||('第 '+(s+1)+' 档');
    if(it){
      out.push('<button type="button" class="rchip'+(cur===String(s)?' on':'')+'" data-animk="'+s+'" title="'+esc(it.title||label)+'">'+esc(label)+'</button>');
    }else{
      out.push('<button type="button" class="rchip lock" title="这一档还没生成出来">'+esc(label)+'<span class="lk"> · 待出</span></button>');
    }
  }
  return '<div class="rchips">'+out.join('')+'</div>';
}

export function animRailRender(){
  var host=animRailHost(); if(!host) return;
  var A=getAnimationHooks();
  var st=A?A.status():'idle';
  var list=animRealItems();
  var sig=animRailSig();
  var noteSig=(A&&A.progressText)?A.progressText():'';
  var pane=$('rail-pane-anim');
  var on=!!(pane&&pane.classList.contains('on'));
  /* 徽标：演示 tab 不在前台时亮出已到的档数；在前台就清掉 */
  animRailBadge(on?0:list.length);
  if(sig===ANIM_RAIL_SIG&&host.getAttribute('data-built')==='1'){
    /* 结构没变、只有进度文案变了（已用时 / 工具次数在跳）：只换说明行 ——
       stage 里的 iframe 一重建就重播，不能为了刷新一行字把它拆了 */
    var noteEl=host.querySelector('#rail-anim-note');
    if(noteEl&&noteEl.getAttribute('data-note')!==noteSig){
      noteEl.setAttribute('data-note',noteSig);
      noteEl.innerHTML=animRailNoteHTML(st,!!animRailPick(list),A);
    }
    return;
  }
  ANIM_RAIL_SIG=sig;
  host.setAttribute('data-built','1');
  /* 有真变化才登记 —— 登记会重画动画抽屉（iframe 重载），别让 1.2s 轮询白折腾 */
  if(list.length) animRealRegister();    /* 全屏 / 抽屉与右栏共用同一份登记 */

  var it=animRailPick(list);
  var stage;
  if(it){
    stage='<div class="stage whole-animation-stage" id="rail-anim-stage"><button type="button" class="whole-animation-exit" aria-label="退出可视化全屏">退出全屏</button>'+animRealFrameHTML(String(it.k))+'</div>';
  }else{
    var tip=st==='running'?'正在构建整题可视化':(st==='failed'?'这一题没有拿到可视化演示':'等待整题可视化');
    stage='<div class="stage dim"><div class="stage-empty">'+esc(tip)+
      '<span>分析确认后 在同一场景中串联条件 机制与各问结论</span></div></div>';
  }
  var retry=st==='failed'
    ?'<div class="run-acts"><button class="abtn gh" id="rail-anim-retry">重试生成演示</button></div>'
    :'';
  /* 四问完成、智能体尚未进入 S2 时的手动入口 */
  var startBtn=(st==='idle'&&!list.length&&(Number(runtime.curStep)||0)>=4)
    ?'<div class="run-acts"><button class="abtn gh" id="rail-anim-start">生成演示</button></div>'
    :'';
  /* 同一档就保住旧的 iframe 节点：innerHTML 重建会让 iframe 重新加载文档，
     动画从 0 重播 —— 用户看到的就是「切回来 / 换个 tab 动画又从头开始」（2026-10-23） */
  var keepFrame=host.querySelector('#rail-anim-stage iframe.anim-frame');
  var keepKey=keepFrame?String(keepFrame.getAttribute('data-anim')||''):'';
  host.innerHTML='<div class="card whole-animation-card">'+
    '<div class="card-h">'+ART.animation.icon.replace('#fff','#17A2C4')+'<h3>整题可视化</h3>'+
      (st!=='idle'||list.length>0?'<span class="tag-c" style="font-size:11px">'+animationStatusLabel(st,list.length)+'</span>':'')+
      (it?'<button type="button" class="btn-ghost" id="rail-anim-expand">展开舞台</button>':'')+
    '</div>'+
    '<div class="card-b">'+stage+
      '<p class="src-note" id="rail-anim-note" data-note="'+esc(noteSig)+'">'+animRailNoteHTML(st,!!it,A)+'</p>'+
      (list.length?animRailChipsHTML(list):'')+retry+startBtn+
    '</div></div>';
  /* 抽屉舞台里的演示 iframe 是同源静态页，但 mountAnim() 只管全屏层 —— 这里补一次 */
  hookAnimFrame(host);
  host.querySelector('#rail-anim-expand')?.addEventListener('click',function(){
    host.querySelector('#rail-anim-stage')?.requestFullscreen().catch(function(){ toast('请使用浏览器全屏查看演示'); });
  });
  host.querySelector('.whole-animation-exit')?.addEventListener('click',function(){
    if(document.fullscreenElement===host.querySelector('#rail-anim-stage')){
      document.exitFullscreen().then(function(){ host.querySelector('#rail-anim-expand')?.focus({preventScroll:true}); });
    }
  });

  /* 把旧 iframe 原样搬回新结构（同档同 URL 才有意义）—— 搬节点不重载文档，
     动画接着刚才的进度播，而不是从 0 开始 */
  if(keepFrame&&it&&keepKey===String(it.k)){
    var ns=host.querySelector('#rail-anim-stage');
    var nf=ns?ns.querySelector('iframe.anim-frame'):null;
    if(nf&&nf.src===keepFrame.src&&nf.parentNode) nf.parentNode.replaceChild(keepFrame,nf);
  }

  /* 档位 chips 与重试按钮：渲染后才有，用监听补（原型 inline onclick 只认 window 上的名字） */
  var chips=host.querySelectorAll('[data-animk]');
  for(var i=0;i<chips.length;i++){
    (function(b){
      b.addEventListener('click',function(){
        ANIM_RAIL_CUR=b.getAttribute('data-animk');
        animRailRender();
      });
    })(chips[i]);
  }
  var r=host.querySelector('#rail-anim-retry');
  if(r) r.addEventListener('click',function(){ ANIM_RAIL_CUR=null; animationBoot(true); });
  var s=host.querySelector('#rail-anim-start');
  if(s) s.addEventListener('click',function(){ ANIM_RAIL_CUR=null; animationBoot(); });
}

export function animRailStart(){
  var A=getAnimationHooks();
  if(!A) return;
  ANIM_RAIL_CUR=null;
  ANIM_RAIL_SIG='';
  var host=animRailHost();
  if(host) host.removeAttribute('data-built');
  if(ANIM_RAIL_UN){ try{ ANIM_RAIL_UN(); }catch(e){} ANIM_RAIL_UN=null; }
  if(A.onUpdate) ANIM_RAIL_UN=A.onUpdate(function(){ animRailRender(); });
  if(!ANIM_RAIL_TIMER){
    ANIM_RAIL_TIMER=setInterval(function(){
      /* 只在跑着的时候需要这个节拍：它的作用是把「已用时 / 工具调用」那行字刷新出来。
         done / failed / idle 之后状态不会自己变，档位一到就由 onUpdate 重画了 ——
         以前这条定时器从启动起就永远每 1.2 秒空转一次（2026-10-23 收窄）。 */
      var A0=getAnimationHooks();
      if(!A0||A0.status()!=='running') return;
      animRailRender();
    },1200);
  }
  animRailRender();
}

/** 新题 / 重试：面板回到空态（轮询与订阅保留 —— 下一轮 animationBoot 会重新接上） */
export function animRailReset(){
  ANIM_RAIL_CUR=null;
  ANIM_RAIL_SIG='';
  var pane=$('rail-pane-anim');
  if(pane){
    var body=pane.querySelector('.rail-anim-body')||pane;
    body.removeAttribute('data-built');
    body.innerHTML='';
  }
  animRailBadge(0);
}

/** 进工作台只被动跟随动画产物：S2 由智能体在 S1b 通过后派发，站点不再抢跑。 */
export function animationWatch(){
  var A=getAnimationHooks();
  if(!A) return;
  var ref=analysisRef(state.workTitle,runtime.analysisFromDetail);
  if(!ref) return;
  runtime.animRealTried=true;
  runtime.animRealOn=true;          /* 接管期间内置演示不登记 */
  animRealRevoke();           /* 上一题留下的 blob URL 全部撤掉 */
  animRailStart();
  if(A.watch) A.watch(ref,{ isPaused: function(){ return state.view!=='work'; } });
}

/** 手动发起 S2 动画（右栏「重试生成演示」）；reuse 先行，有产物不重跑。 */
export function animationBoot(retry=false){
  var A=getAnimationHooks();
  if(!A) return;
  var ref=analysisRef(state.workTitle,runtime.analysisFromDetail);
  if(!ref) return;
  runtime.animRealTried=true;
  runtime.animRealOn=true;          /* 接管期间内置演示不登记 */
  animRealRevoke();           /* 上一题留下的 blob URL 全部撤掉 */
  animRailStart();
  if(retry){ A.start(ref,true); animStatusWatch(); return; }
  var animTaskId=runtime.workHostId;
  A.reuse(ref).then(function(ok){
    if(runtime.workHostId!==animTaskId) return;
    if(ok){ runtime.animRealOn=true; animRealRegister(); animRailRender(); }
    else A.start(ref);
  }).catch(function(){ if(runtime.workHostId===animTaskId) A.start(ref); });
  animStatusWatch();
}

/** 这道题该用哪份题面（与 S2 同一口径） */
export function codegenRef(){ return analysisRef(state.workTitle,runtime.analysisFromDetail); }

/** 真实代码通道这次是否可用：S1 跑通 + 有题面 + 钩子已注册 */
export function codegenReady(){
  var C=getCodegenHooks(), S=getAnalysisHooks();
  if(!C||!S||S.status()!=='done') return false;
  return !!codegenRef();
}

/** 这一问的真实代码包；没有返回 null */
export function codeRealOf(qn){
  var C=getCodegenHooks();
  if(!C) return null;
  try{ return C.takeQuestion(qn); }catch(e){ return null; }
}

/** 选定模型后的回复（真实模式：不照搬内置剧本那段话术） */
export function codegenReplyNode(o,qi){
  return '<h4>已采用方案 · '+esc(o.name)+'</h4>'+
    '<p>我按这个方案给<b>问题'+esc(analysisCnAt(qi))+'</b>写一份完整源码包：主程序 + 运行说明 + 依赖清单。</p>'+
    '<p class="next">下一步：代码回来之后设定参数，把源码交给沙箱或本地环境去跑。</p>';
}

/** 真实模式下选完模型的快捷语提示 */
export function codegenRunHint(){ return '代码生成中，稍等；也可以直接回一句「继续」'; }

/** 代码生成的等待气泡：进度 + 跳出口 + 「只生成不运行」的实话（进度行不带秒数） */
export function codeWaitHTML(qi){
  var cn=analysisCnAt(qi);
  return '<h4>正在为问题'+esc(cn)+'生成代码</h4>'+
    '<p>解题代码智能体按你刚选的模型在写这一问的完整源码包（主程序 + 运行说明 + 依赖清单），所以会久一些。</p>'+
    '<p class="src-note">这条通道只生成代码、不在页面里运行 —— 拿到之后可以复制、下载，或交给沙箱去跑。</p>'+
    '<p class="an-meter"></p>'+
    '<div class="run-acts"><button class="abtn gh code-skip">不等了，先跳过</button></div>';
}

/** 代码等待气泡进度行这一刻的文字 */
export function codeMeterText(qi){
  var C=getCodegenHooks();
  var st=C?C.questionStatus(qi):'idle';
  if(st!=='running') return '正在准备工作区…';
  return (C&&C.questionProgressText&&C.questionProgressText(qi))||'正在准备工作区…';
}

/** 等待气泡状态区：模具等值守卫 + 秒数走 textContent */
export function syncCodeWait(el,qi){
  if(!el) return;
  var box=el.querySelector('.txt');
  if(!box) return;
  var mold=codeWaitHTML(qi);
  if(box.getAttribute('data-mold')!==mold){
    box.innerHTML=mold;
    box.setAttribute('data-mold',mold);
  }
  paintText(box,'.an-meter',codeMeterText(qi));
}

/**
 * 选完模型后发起这一问的代码生成，并在对话里等到有结果（或用户跳过）。
 * 完成后回调 cb —— 由 cb 决定接下来怎么走（设定参数 / 打开抽屉）。
 */
export function codeBoot(qi,model,cb){
  cb=cb||function(){};
  var C=getCodegenHooks();
  var ref=codegenRef();
  if(!C||!ref){ cb(); return; }

  var el=document.createElement('div');
  el.className='msg ai';
  /* 实时区是 .txt 的**兄弟**，不是它的孩子：状态文案（codeWaitHTML）每 700ms
     整块重写一次，实时区不能跟着被换掉 —— 事件流状态挂在节点上（live 模块的
     WeakMap），节点一换这轮就只剩最后一次重画之后的明细了。 */
  el.innerHTML='<div class="bubble"><div class="txt">'+codeWaitHTML(qi)+'</div>'+
    '<div class="lv-stream code-live"></div></div>';
  workHost().appendChild(el);
  scrollBottom();
  syncCodeWait(el,qi);   /* 进度行首帧：秒数走 textContent，且**不会**碰实时区 */

  var liveBox=el.querySelector('.code-live');
  /* 先把实时区交出去再发起：startQuestion 内部会 begin 这个通道，晚交就接不到开头那批事件 */
  if(C.liveAttach) C.liveAttach(qi,liveBox);

  var done=false,timer=null;
  function finish(){
    if(done) return; done=true;
    if(timer) clearInterval(timer);
    if(C.liveAttach) C.liveAttach(qi,null);   /* 气泡摘掉，通道一并注销 */
    el.remove();
    cb();
  }
  /* 事件委托：状态区重写不影响监听器 */
  el.addEventListener('click',function(ev){
    var t=ev.target;
    if(t&&t.closest&&t.closest('.code-skip')) C.skipQuestion(qi);
  });

  /* 刷新后产物可能已经在会话里 —— 先试读；读到就不烧模型调用 */
  C.reuseQuestion(ref,qi,model).then(function(ok){
    if(done) return;
    if(!ok) C.startQuestion(ref,qi,model);
  }).catch(function(){ if(!done) C.startQuestion(ref,qi,model); });

  timer=setInterval(function(){
    var st=C.questionStatus(qi);
    if(!done) syncCodeWait(el,qi);
    /* 实时区：不参与上面的重写，只按 live 模块那套刷新。
       可见性交给 CSS 的 :empty —— 不在这里切 display，避免「有内容却被藏着」的空窗。 */
    if(liveBox&&C.liveRender) C.liveRender(liveBox);
    scrollBottom();
    if(st==='done'||st==='failed'){
      if(st==='failed'){
        /* 内置剧本已删（2026-10-08）：拿不到代码就如实说，不拿写死内容顶 */
        var why=C.questionFailureText(qi)||'';
        pushMsg({who:'ai',html:'<h4>问题'+esc(analysisCnAt(qi))+'这次没拿到代码</h4>'+
          '<p class="src-note">这一问的源码由解题代码智能体生成，本次没拿到；你可以在下方输入框里追问，或稍后重试。</p>'+
          (why?'<p class="src-note">原因：'+esc(why)+'</p>':'')},mkey());
      }else{
        pushMsg({who:'ai',html:'<h4>问题'+esc(analysisCnAt(qi))+'的代码已生成</h4>'+
          '<p>源码包来自解题代码智能体（按 <b>'+esc(model.name||'')+'</b> 生成的这一问），右侧「代码」抽屉里可以看全文、复制、下载。它<b>只生成不运行</b>。</p>'+
          '<p class="next">下一步：把源码交给沙箱或本地环境去跑。</p>'+
          '<div class="run-acts">'+sandboxRunBtn(qi)+'</div>'},mkey());
      }
      finish();
    }
  },700);
}

/** 把真实源码灌进这一问（代码检测 import 时就跟着走真实值） */
export function codeApplyToQuiz(qi){
  var pkg=codeRealOf(qi);
  var q=QUIZ[qi];
  if(pkg&&pkg.mainText&&q) q._codeText=pkg.mainText;
}

/** 代码那一步的来源说明：真实 / 内置分开写 */
export function codeLabNote(){
  if(codeRealOf(qi)) return '<p class="src-note">这一问的源码由解题代码智能体按本题题面生成，<b>只生成不运行</b>；要跑请交给沙箱或本地环境。</p>';
  return analysisCodeNote();
}

/** 抽屉里的代码正文：真实源码 + 配套文件清单 */
export function codeRealBody(qn){
  var pkg=codeRealOf(qn);
  if(!pkg||!pkg.mainText) return '';
  var files=pkg.files||[];
  var list=files.length
    ? '<ul class="sb-files">'+files.map(function(f){
        return '<li><code>'+esc(f.path)+'</code><span>'+String((f.content||'').length)+' 字</span></li>';
      }).join('')+'</ul>'
    : '<p class="side-note">这个包只有主程序一个文件。</p>';
  var lines=String(pkg.mainText).split('\n').length;
  return '<div class="card"><div class="card-h">'+ART.code.icon.replace('#fff','#1E9FC4')+'<h3>'+esc(pkg.mainName||'main.py')+'</h3><div class="grow"></div>'+
      '<button class="btn-ghost" data-act="copy">复制</button>'+
      '<button class="btn-ghost" data-act="download">下载</button>'+
      '<button class="btn-ghost" data-act="sandbox" data-qn="'+qn+'">去实训平台运行</button></div>'+
    '<p class="src-note">这份源码由解题代码智能体按本题题面生成（模型：'+esc(pkg.model||'')+'），<b>只生成不运行</b> —— 页内不给模拟运行，要跑请交给沙箱或本地环境。</p>'+
    '<div class="card-b" style="padding:0"><div class="code-box">'+
      '<div class="code-top"><span class="f">'+esc(pkg.mainName||'main.py')+' · Python · '+lines+' 行</span></div>'+
      '<pre class="code">'+hl(pkg.mainText)+'</pre>'+
    '</div></div></div>'+
    '<div class="card"><div class="card-h"><h3>配套文件</h3></div><div class="card-b">'+list+'</div></div>';
}

/** 抽屉渲染完成后补绑：复制 / 下载（这些节点渲染后才有，绑不了内联处理器） */
export function wireRealCodeActions(){
  var box=$('drawer-body');
  if(!box) return;
  var c=box.querySelector('[data-act="copy"]');
  if(c) c.addEventListener('click',function(){ codeCopyText(); });
  var d=box.querySelector('[data-act="download"]');
  if(d) d.addEventListener('click',function(){ codeDownloadText(); });
  var s=box.querySelector('[data-act="sandbox"]');
  if(s) s.addEventListener('click',function(){ openSandboxRun(s); });
}

export function codeCopyText(){
  var pkg=codeRealOf(qi);
  if(!pkg) return;
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(pkg.mainText||'').then(
      function(){ toast('源码已复制'); },
      function(){ toast('复制失败，请手动选中源码'); });
  }else toast('这个浏览器不支持一键复制，请手动选中源码');
}

export function codeDownloadText(){
  var pkg=codeRealOf(qi);
  if(!pkg) return;
  try{
    var a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([pkg.mainText||''],{type:'text/plain;charset=utf-8'}));
    a.download=pkg.mainName||'main.py';
    document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    var url=a.href;
    setTimeout(function(){ try{ URL.revokeObjectURL(url); }catch(e){} },2000);
    toast('已下载 '+(pkg.mainName||'main.py'));
  }catch(e){ toast('下载失败，请改用复制'); }
}

/** 重新开始一道题：把动画 / 代码两条通道里属于上一题的东西清掉 */
export function realChannelsReset(){
  animRealRevoke();
  runtime.animRealOn=false;
  runtime.animRealTried=false;
  if(runtime.animPollTimer){ clearInterval(runtime.animPollTimer); runtime.animPollTimer=null; }
  animRailReset();    /* ~接入改动（2026-10-13）：右栏「演示」面板跟着回到空态 */
  var C=getCodegenHooks(); if(C&&C.reset) C.reset();
  var A=getAnimationHooks(); if(A&&A.reset) A.reset();
}
