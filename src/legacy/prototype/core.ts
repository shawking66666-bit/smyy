/* eslint-disable */
// @ts-nocheck
import { guardView, syncViewRoute, gotoSandboxRun, gotoSandboxCode, gotoSandboxArtifacts, getAnalysisHooks, getAnimationHooks, getCodegenHooks, getWorkHooks } from './hooks'
/* 外包案例库：详情页 / 沙箱入口都要读。 */
import { outsourcedCase } from '@/stores/outsourcedCases'

/* 静态数据在 ./data/*。 */
import { PROBLEMS, WORKS } from './data/problems'
import { ICON, STEPS, ART, PHASE_LABEL, QUIZ, IC_OK, IC_WARN, IC_FILE } from './data/ui'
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
/* 首页 / 动画 / 详情页已外置；core 只保留桥接与工作台。 */
import { carGo, carMeasure, carMove, carRender, filtered, frowHTML, pcardHTML, renderCarousel, renderFilters, renderGrid, setCat, setType, setYear, startCarousel, stopCarousel, useSample } from './home'
import { AR, animDone, animList, animMeta, animSVG, animShotHTML, closeAnimFs, fsBtnHTML, hookAnimFrame, mountAnim, openAnimFs, pendAnim, renderAfsTabs, renderAnimPanel, runAnimScript, setAnimSet, switchAfsTab, switchAnim, unmountAnim, animRealActive, animRealFrameHTML, animRealItems, animRealRevoke, animRealURL } from './animation'
import { CASE_CODE_FILES, closeMicrogridReplay, dlvHTML, dlvNavHTML, downloadPaperPdf, downloadPaperWord, downloadSupportZip, jumpBook, openMicrogridReplay, paperDeliverHTML, renderCodePanel, renderDetailPanels, renderResultPanel, runCode, setDetailTab, setDlvTab, setUnifiedResultTab, supRow, supportHTML } from './detail'

export { CAR, CATS, TYPES, YEARS, applyCaseLibrary, carGo, carIdx, carMax, carMeasure, carMove, carPer, carRender, carStep, carTimer, filtered, frowHTML, installCarouselDrag, pcardHTML, renderCarousel, renderFilters, renderGrid, setCat, setType, setYear, startCarousel, stopCarousel, useSample } from './home'
export { AFS_K, AR, animDone, animList, animMeta, animSVG, animShotHTML, askLandscape, closeAnimFs, fsBtnHTML, mountAnim, mountAnimLegacy, openAnimFs, pendAnim, renderAfsTabs, renderAnimPanel, runAnimScript, setAnimSet, switchAfsTab, switchAnim, unmountAnim } from './animation'
export { CASE_CODE_FILES, P1_paperDeliverHTML, closeMicrogridReplay, dlvHTML, dlvNavHTML, dlvTab, jumpBook, jumpGuide, openMicrogridReplay, paperDeliverHTML, renderCodePanel, renderDetailPanels, renderResultPanel, runCode, setDetailTab, setDlvTab, setUnifiedResultTab, supRow, supportHTML, wireResultFiles } from './detail'
export { ANIM_SHOT_P2, P2_ANIMS, P2_BOOK, P2_PY_CODE, P2_RUN_OUT, P2_SUPPORT } from './data/cases/p2'
/* ==================================================================
   ⚠ 本文件自 2026-10-19 起为手工维护产物；scripts/port/build-port.mjs
   已无法复现它。2026-10-27 拆分后：静态数据在 ./data、工具与状态在 ./shared、
   首页在 ./home、动画在 ./animation、详情页在 ./detail；本文件保留门面、
   工作台与分析/闸门/沙箱/右栏逻辑。不要用 build-port.mjs --force 覆盖。
   ================================================================== */
/* ==================================================================
   原型逻辑层 · Stage 1（原始搬运说明；现为手工维护）

   内容：数模演易原型v2.html 里那块 1,175,971 字符的应用脚本，**逐字搬运**。
   改动只有六类，都有据可查：
     1. 剔除 1,015,738 字符的截图 base64（占 86%），换成 public/cases/p3/anim-shots/*.png
        的 URL 表 —— 图片本该是文件，不该塞在 JS 里。
     2. 每个顶层声明加上 export，供桥接层还原到 window。
     3. 两处随文档自动执行的 IIFE 改成具名导出（initPrototype / installCarouselDrag）：
        它们在 <script> 里跑时 DOM 已就位，进 ESM 后会在 Vue 挂载前执行并抛异常。
     4. go() 里加两行：登录闸门 + 路由同步（标了「~迁移改动」）。
     5. core 3 处 + bridge 3 处的 `$('stream-in')` 改成 `workHost()`：对话区按任务
        分桶（见桥接层的「工作台任务仓」），前台任务的容器挂在 #stream-in 里，
        换台只搬容器本身。桥接层内部那几处（workHost / workHostShow / workHostEl）
        保留 `$('stream-in')` —— 那读的正是「槽位」，不是「当前任务的容器」。
     6. （已撤）原 header 多一行 import 把 utils/analysis/intent.ts（意图路由，纯函数）
        引进来做「流程指令 / 题目相关问答 / 无关话题」分流。2026-10-14 起前端不再做
        意图粗筛（方向盘交给智能体，见 stores/analysis.ts 的 askAgent），该模块与 import
        一并删除。
     其余函数逐字未改；静态数据、共享工具与首页/动画/详情页已外置。

   为什么加 @ts-nocheck：这是未类型化的原生 JS（162 个函数全部隐式 any），
   强类型化要么改写全部代码、要么引入 2000 处 any 注解，两者都会让
   「行为与原型逐字一致」这件事失去保障。所以本文件先豁免类型检查，
   由 scripts/port/probe-*.mjs 做真机断言，随后逐函数 Vue 化。

   ⚠ 标了「~待 Vue 化」的函数直接操作 DOM，是后续拆成 Vue 组件的目标；
     在那之前，它们与 Vue 模板共用同一套 id / class 契约（见 PrototypeShell.vue）。
   ================================================================== */

/* ================= 视图切换 ================= */

export let VIEWS = ['home','detail','work','mine'];
export function go(v){
  if(v==='work'&&!state.workTitle){ toast('先在首页输入题目'); return; }
  if(!guardView(v)) return;   /* ~迁移改动：受保护视图先过登录闸门 */
  /* 全屏演示层（#afs）/ 案例复现层（#microgrid-replay）打开时会把 body 锁成
     overflow:hidden。异常路径（中途跳走、层被别处关掉）下这把锁会残留，
     表现是「回到首页却整页滑不动」。这里只清「没有任何全屏层却还锁着」的残留态，
     正常开着层的流程不会走到，不改变原有行为。 */
  var fsOn=($('afs')&&$('afs').classList.contains('on'))
        || ($('microgrid-replay')&&$('microgrid-replay').classList.contains('on'));
  if(!fsOn && document.body.style.overflow) document.body.style.overflow='';
  state.view=v;
  VIEWS.forEach(function(x){
    var el=$('view-'+x);
    if(el) el.classList.toggle('on',x===v);
  });
  $('nv-home').classList.toggle('on',v==='home');
  $('nv-mine').classList.toggle('on',v==='mine');
  $('nv-work').style.display=(v==='work')?'block':'none';
  $('nv-work').classList.toggle('on',v==='work');
  window.scrollTo(0,0);
  if(v==='home') startCarousel();
  if(v==='mine') renderMine();
  syncViewRoute(v);   /* ~迁移改动：把视图同步进 URL，刷新不丢位置 */
}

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
export function pickFile(scope,kind){
  var fi=$('file-input');
  fi.value='';
  fi.onchange=function(){
    var fs=fi.files;
    if(fs&&fs.length){
      var names=[]; for(var i=0;i<fs.length;i++) names.push(fs[i].name);
      /* ~接入改动：真的把文件交出去（校验 + 暂存，开题或在工作台里选完即上传）。
         原型这里是把文件名写进输入框冒充「已上传」，文件读完就丢 —— 这次换掉 */
      attachPick(scope,fs,names,kind||'data');
    }
  };
  fi.click();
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

/* ==================================================================
   剧本数据：两层分析
     第一层 · 全局分析（演示一）
     第二层 · 四个问题各自分析（每问一张演示，共演示二～五）
   每一问的标准闭环：
     分析 → 候选模型（用户点选）→ 生成代码 → 在本页面运行代码
            → 展示并解读结果 → 用户评价（满意进入下一问 / 不满意调整 / 换模型）
   四问完成后：选论文结构 → 选图表数量 → 勾选论文图片 → 生成论文初稿
   用户可随时跳过当前步，也可点顶部进度条回退重做
   ================================================================== */
export let INTRO_NODE ={step:0} as any;
export let PAPER_CHIPS =[] as any[];

/* ---------------- 引擎：一次一条，由用户驱动 ----------------
   ① 两层分析：全局分析（演示一）→ 各问题分析（每问一张演示）
   ② 代码生成 → 当前页面运行 → 显示输出或报错 → 结果解读 → 用户判定走向
   ③ 用户可跳过当前步，也可点顶部进度条回退重做
   ④ 每一步结束后，AI 都会明确说出"下一步做什么"
   ------------------------------------------------------------ */
export let qi =0, phase='intro', pickRound=1, pendingPick=null, pickedMap={}, SEQ=0, CUR_ACTS=null;
export let FLOW_GATE =null, FLOW_HISTORY=[], FLOW_PREFS={}, FLOW_PAUSED=false, FLOW_PAUSE_PHASE=null, SELECTED_PICK=null;

export function setPhase(p){
  phase=p;
  var el=$('w-stage');
  if(!el) return;
  var done=(p==='done');
  el.className='stag'+(done?' done':'');
  el.innerHTML='<i></i>'+esc(PHASE_LABEL[p]||'等待你的指令');
}
export function mkey(){ SEQ++; return 'm'+SEQ; }
export function scrollBottom(){ var st=$('stream'); if(st) st.scrollTop=st.scrollHeight; }
export function renderSteps(cur){
  runtime.curStep=cur;
  var el=$('w-steps'); if(!el) return;
  /* 后端步骤序号仍是旧六步（0..5，5=论文）；显示层在论文前插了「代码」，
     后端走到论文步时映射到 index+1，「代码」随之落成 done —— 一次 run 覆盖全流程 */
  var dc = cur>=5 ? cur+1 : cur;
  el.innerHTML=STEPS.map(function(s,i){
    var cls = i<dc?'done':(i===dc?'now':'');
    var can = i<=dc;
    return (i?'<span class="step-line'+(i<=dc?' done':'')+'"></span>':'')+
      '<span class="step '+cls+(can?' clickable':'')+'">'+
      '<span class="n">'+(i<dc?'✓':(i+1))+'</span>'+s+'</span>';
  }).join('');
}
/* 回退：重新走某一步（只允许回到已经走过的步） */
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
  workHost().appendChild(div.firstChild);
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
function submitBriefHTML(title){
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
function submitChipsHTML(kind,names){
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
  $('w-tag').textContent=fromDetail?'2026 真题复现':'新题目';
  workHost().innerHTML='';
  closeDrawer(true);
  qi=0; phase='intro'; pickRound=1; pendingPick=null; pickedMap={}; SEQ=0; CUR_ACTS=null;
  FLOW_GATE=null; FLOW_HISTORY=[]; FLOW_PREFS={}; FLOW_PAUSED=false; FLOW_PAUSE_PHASE=null; SELECTED_PICK=null;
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
  /* ~接入改动（2026-10-13）：动画通道与解答**一起**叫起来 —— 原来挂在
     analysisBoot 的 cb 里，那是「分析跑完才接动画」，与用户定版的「解答开跑
     就在后台跑动画」相反。runtime.analysisFromDetail 要先记下：animationBoot 取题面
     用的是这个模块变量，analysisBoot 自己也会再设一遍（同一个值，无害）。 */
  runtime.analysisFromDetail=!!fromDetail;
  animationBoot();
  analysisBoot(state.workTitle,!!fromDetail,function(){});
}
/* 第一层：全局分析（演示一） */
export function sendInWork(){
  var ta=$('work-input');
  var v=ta.value.trim();
  if(!v){ toast('和 AI 说一句话，它才会继续下一步'); return; }
  ta.value=''; ta.style.height='auto';
  pushMsg({who:'me',html:esc(v).replace(/\n/g,'<br>')},mkey());
  /* ~接入改动（2026-10-12）：不再插一条 820ms 的假思考气泡 —— 后端事件流
     自己会画思考折叠条与转圈，多插一条只会显得卡顿 */
  userTurn(v);
}
/* ~接入改动（2026-10-12）：对话区不再有写死的分支树。
   你说一句，就原样交给智能体：它自己决定是回答、是接着做，还是反过来问你。
   它问你时走平台的真闸门（ui_form_advanced / ui_gate）—— 前端画的写死选择卡已删。 */
export function userTurn(v){
  intentAsk(v);
}
/* 产物抽屉的「下载」按钮（2026-10-23）：预览任何一个真实文件都能落地到本地。
   懒建 —— 抽屉头部来自原型 HTML，不往里加节点；报告卡那种没有文件路径的预览不显示。 */
var ART_VIEW_PATH='';
/* 落盘文件名：产物短名（问题一分析.md）。
   为什么不用原文件名：全局稿与逐问稿都叫 analysis_v1.0.md，光看文件名分不出哪份是哪份 ——
   下载下来两份同名文件，用户回看时必然张冠李戴。 */
var ART_VIEW_NAME='';

function artDlBtn(create){
  var dh:any=document.querySelector('#drawer .dh'); if(!dh) return null;
  var b:any=dh.querySelector('.art-dl');
  if(b) return b;
  if(!create) return null;
  b=document.createElement('button');
  b.type='button';
  b.className='btn-ghost art-dl';
  b.textContent='下载';
  b.title='下载这个文件到本地';
  b.style.display='none';
  /* 右栏窄，按钮比常规 btn-ghost 收一号，挤在标题与关闭之间 */
  b.style.fontSize='12.5px';
  b.style.padding='4px 10px';
  b.style.borderRadius='8px';
  b.addEventListener('click',function(){ downloadArtifactView(); });
  var close=dh.lastElementChild;
  if(close) dh.insertBefore(b,close); else dh.appendChild(b);
  return b;
}

/** 抽屉里正在预览的那个文件 → 走 /download 取字节下载（文本 / xlsx / 图片同一套） */
export function downloadArtifactView(){
  var p=ART_VIEW_PATH;
  if(!p){ toast('这个预览没有对应的文件，不能下载',IC_WARN); return; }
  var H=getAnalysisHooks();
  if(!H||!H.artifactDownload){ toast('当前没有可下载的产物通道',IC_WARN); return; }
  var b:any=artDlBtn(false);
  if(b){ b.disabled=true; b.textContent='下载中'; }
  H.artifactDownload(p,null,'',ART_VIEW_NAME).then(function(err){
    if(b){ b.disabled=false; b.textContent='下载'; }
    if(err) toast('下载失败：'+err,IC_WARN);
  }).catch(function(e){
    if(b){ b.disabled=false; b.textContent='下载'; }
    toast('下载失败：'+((e&&e.message)?e.message:e),IC_WARN);
  });
}

export function openArtifactView(title,sub,html,path,name){
  state.drawerOpen=true; state.drawerType='artifact';
  railArtView(true);   /* ~接入改动：右栏切到产物预览态 */
  var d=$('drawer'); if(!d) return;
  d.classList.add('on'); d.classList.remove('wide');
  var t=$('d-title2'); if(t) t.innerHTML=esc(title||'产物')+'<span class="sub">'+esc(sub||'')+'</span>';
  var b=$('drawer-body'); if(b) b.innerHTML=html||'';
  var c=$('btn-drawer-close'); if(c) c.style.display='';
  /* 只有带真实文件路径的预览才给下载（报告卡预览的是拼出来的 Markdown，不给） */
  ART_VIEW_PATH=path||''; ART_VIEW_NAME=name||'';
  var dl:any=artDlBtn(true);
  if(dl){ dl.disabled=false; dl.textContent='下载'; dl.style.display=ART_VIEW_PATH?'':'none'; }
}
export function openArt(type,key){
  var m=ART[type];
  openDrawer(type,m.t,'点击左侧卡片查看 / 可手动收起');
  var cards=document.querySelectorAll('.acard');
  for(var i=0;i<cards.length;i++) cards[i].classList.remove('open');
  var el=$('art-'+key);
  if(el) el.classList.add('open');
  /* 对话区点产物卡 → 右栏联动：openDrawer→railArtView 已软切到「产物」Tab，
     这里把清单里对应那行滚进视野并闪一下，让用户看到「它在这儿」 */
  flashRailArtRow('art-'+key);
}
/** 右栏产物清单定位：找到 data-card=cardId 的行，滚进视野 + 加 1.6s 高亮闪烁 */
function flashRailArtRow(cardId){
  var row:any=document.querySelector('.ra-row[data-card="'+cardId+'"]');
  if(!row) return;
  row.scrollIntoView({behavior:'smooth',block:'nearest'});
  row.classList.remove('flash');
  void row.offsetWidth;   /* 强制回流，动画才能重复触发 */
  row.classList.add('flash');
  setTimeout(function(){ row.classList.remove('flash'); },1700);
}
export function openDrawer(type,title,sub){
  railArtView(true);   /* ~接入改动（2026-10-12）：右栏切到产物预览态 */
  state.drawerOpen=true; state.drawerType=type;
  /* 内置档位抽屉（代码 / 论文 / 演示）没有单一文件可下载 —— 别让上一份产物的按钮留着 */
  ART_VIEW_PATH=''; ART_VIEW_NAME='';
  var dl0:any=artDlBtn(false); if(dl0) dl0.style.display='none';
  var d=$('drawer');
  d.classList.add('on');
  if(type==='code'||type==='paper') d.classList.add('wide'); else d.classList.remove('wide');
  $('d-title2').innerHTML=esc(title)+'<span class="sub">'+esc(sub||'')+'</span>';
  $('drawer-body').innerHTML=artBody(type);
  if(type==='code') wireRealCodeActions();   /* ~接入改动：真实代码的复制/下载在这里接上 */
  $('btn-drawer-close').style.display='';
  if(type==='animation'){ drawerAnim(runtime.animCur); }
}
export function closeDrawer(silent){
  state.drawerOpen=false;
  $('drawer').classList.remove('on','wide');
  railArtView(false);   /* ~接入改动：右栏回到产物清单 */
  $('btn-drawer-close').style.display='none';
  /* 关掉抽屉就把下载目标摘掉 —— 下次 openDrawer('code') 之类不该带着上一份文件的下载 */
  ART_VIEW_PATH=''; ART_VIEW_NAME='';
  var dl:any=artDlBtn(false); if(dl) dl.style.display='none';
  var cards=document.querySelectorAll('.acard');
  for(var i=0;i<cards.length;i++) cards[i].classList.remove('open');
}
export function drawerAnim(k){
  if(!animDone(k)){ pendAnim(k); return; }
  runtime.animCur=k;
  /* ~接入改动：真实档位用 blob URL 挂 iframe（与全屏层同一隔离口径）*/
  var stageShot=animRealURL(k)?animRealFrameHTML(k):animShotHTML(k);
  var st=$('d-stage'); if(st) st.innerHTML=fsBtnHTML(k)+stageShot;   /* 截图占位 + 全屏按钮 */
  hookAnimFrame(st);   /* 演示 iframe 是重建出来的，手机端 deck 覆盖层跟着重挂 */
  wireAnimTabs();   /* ~接入改动：真实列表是渲染后才有的节点，事件在这里补绑 */
  runtime.animCurSet.map(function(a){return a[0]}).forEach(function(i){
    var el=$('dq-'+i); if(el) el.classList.toggle('open',i===k);
  });
}

export function artBody(type){
  /* ~接入改动：有智能体产出的分析时优先展示（没有则走下面的内置文档） */
  var live=analysisLiveBody(type);
  if(live) return live;
  if(type==='analysis'){
    return '<div class="card"><div class="card-h">'+ART.analysis.icon.replace('#fff','#12A594')+'<h3>问题分析</h3></div><div class="card-b">'+
      '<div class="doc" style="padding:0">'+
      '<h3>1. 问题目标</h3><p>在已知 / 部分已知的电价、负载与光伏条件下，制定每日 0:00 起 144 个时段的购电计划，使全天（或全年）费用最小。</p>'+
      '<h3>2. 已知条件</h3><ul>'+
      '<li>储能：容量 12000 kWh，最大充放功率 5000 kW，效率 90%；</li>'+
      '<li>安全区间 [1200, 10800] kWh，0:00 与 24:00 均为 6000 kWh；</li>'+
      '<li>附件1 电价 / 负载 / 光伏预测；附件2 全年实际值；附件3 四时刻预报；附件4 分时电价。</li></ul>'+
      '<h3>3. 关键假设</h3><ul>'+
      '<li>储能自放电忽略，充放电效率恒为 90%；</li>'+
      '<li>光伏可全额消纳，允许弃电但不允许倒送；</li>'+
      '<li>紧急购电单价为计划电价的 5 倍。</li></ul>'+
      '<h3>4. 求解思路</h3><p>先建立单日 MILP 得到基准最优；再逐步放松"信息已知"的假设，依次叠加预测、滚动修正与电价不确定性，四个问题共用同一骨架。</p>'+
      '<div class="formula">min Σ p_t · g_t　　s.t.　g_t + PV_t + d_t = L_t + c_t,\nS_{t+1} = S_t + c_t − d_t / η,　1200 ≤ S_t ≤ 10800,　S_0 = S_144 = 6000</div>'+
      '<h3>5. 预期输出</h3><ul>'+
      '<li>逐时段购电量 / 充放电量 / 储电量（result1.xlsx）；</li>'+
      '<li>全年滚动结果（result2 / result3 / result4-2 / result4-3.xlsx）；</li>'+
      '<li>敏感性曲线与策略对比图。</li></ul>'+
      '</div></div></div>';
  }
  if(type==='animation'){
    /* ~接入改动：真实通道试过就交给它（含「生成中 / 没生成出来」的实话）*/
    var realAnim=animRealDrawerHTML();
    if(realAnim) return realAnim;
    var qs=animList();        /* 只含已生成的演示；未走到的步骤不显示 */
    var doneN=qs.length;
    var first=qs[0]||null;
    var cur=first?first.k:'0';
    runtime.animCur=cur;
    return '<div class="card"><div class="card-h">'+ART.animation.icon.replace('#fff','#17A2C4')+'<h3>可视化演示</h3>'+
        '<span class="tag-c" style="font-size:11px">已生成 '+doneN+' / '+runtime.animCurSet.length+'</span><div class="grow"></div>'+
        '<button class="btn-ghost" onclick="toast(\'导出 HTML 为演示功能\')">导出 HTML</button></div>'+
      '<div class="card-b">'+
        '<div class="stage'+(first?'':' dim')+'" id="d-stage">'+(first?fsBtnHTML(cur)+animShotHTML(cur):'')+
          (first?'':'<div class="stage-empty">这里还没有演示内容<span>走到「全局分析」这一步后，会自动生成第一张可视化演示</span></div>')+'</div>'+
        '<div style="margin-top:14px">'+
          (first?'':'<div class="anim-empty">还没有演示。走到「全局分析」这一步后，演示一会出现在这里；之后每走到一个问题，就多一张演示。<br>未走到的步骤不会提前出现在列表里。</div>')+
          qs.map(function(q){
            return '<button class="acard'+(q.k===cur?' open':'')+'" id="dq-'+q.k+'" style="margin-bottom:8px" onclick="drawerAnim(\''+q.k+'\')">'+
              '<span class="ai" style="background:linear-gradient(120deg,#12A594,#1E9FC4)">'+q.k+'</span>'+
              '<span class="at"><b>'+esc(q.title)+'</b><span>'+esc(q.sub)+' · 点击回看</span></span></button>';
          }).join('')+
        '</div>'+
      '</div></div>';
  }
  if(type==='model'){
    return '<div class="card"><div class="card-h">'+ART.model.icon.replace('#fff','#F5A623')+'<h3>候选模型对比</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr><th>方案</th><th>适用条件</th><th>严谨性</th><th>可扩展性</th><th>状态</th></tr></thead><tbody>'+
      '<tr style="background:#EFFAF8"><td><b>A. 混合整数线性规划</b></td><td>要求全局最优</td><td>★★★★★</td><td>★★★★★</td><td style="color:#12A594;font-weight:700" id="mdl-a">候选</td></tr>'+
      '<tr><td>B. 连续松弛 / Big-M</td><td>追求求解速度</td><td>★★★</td><td>★★★</td><td id="mdl-b">候选</td></tr>'+
      '<tr><td>C. 动态规划 / 随机规划</td><td>需要刻画不确定性</td><td>★★★★</td><td>★★★★</td><td id="mdl-c">候选</td></tr>'+
      '</tbody></table></div></div>'+
      '<div class="card"><div class="card-h"><h3>这一步由你决定</h3></div><div class="card-b">'+
      '<ul class="doc" style="padding:0;margin:0">'+
        '<li>左侧对话里的候选卡片都可以点，点「选它」之后我才生成对应版本的代码；</li>'+
        '<li>选定之后仍然可以反悔：直接说"换个模型再试"，我会按另一个方案重跑；</li>'+
        '<li>三个方案的结果会同步汇总到这里，方便你和论文里的对照。</li>'+
      '</ul>'+
      '<div class="note" style="margin-top:14px">平台不会替你自动选定模型 —— 数学建模里"为什么选这个模型"本身就是得分点。</div>'+
      '</div></div>';
  }
  if(type==='code'){
    /* ~接入改动：这一问拿到过真实源码包就展示它 */
    var realCode=codeRealBody(qi);
    if(realCode) return realCode;
    return '<div class="card"><div class="card-h">'+ART.code.icon.replace('#fff','#1E9FC4')+'<h3>main.py</h3><div class="grow"></div>'+
        '<button class="btn-ghost" onclick="toast(\'代码已复制\')">复制</button>'+
        '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载</button>'+
        '<button class="btn-ghost" data-qn="'+qi+'" onclick="openSandboxRun(this)">去实训平台运行</button></div>'+
      '<div class="card-b" style="padding:0"><div class="code-box">'+
        '<div class="code-top"><span class="f">main.py · Python 3.10 · 78 行</span><div class="grow"></div>'+
        '<button onclick="toast(\'代码已复制\')">复制</button><button onclick="runCode(this)">运行</button></div>'+
        '<pre class="code">'+hl(runtime.pyCodeCur)+'</pre>'+
        '<div class="run-out"><span class="lbl">RUN OUTPUT</span><span id="run-txt">$</span></div>'+
      '</div></div></div>';
  }
  if(type==='result'){
    if(state.detailId==='p5') return '<div class="kpis">'+
      '<div class="kpi"><div class="k">头部消费占比</div><div class="v">41.3%</div><div class="d">问题一 · 尾部 20 词占 6.8%</div></div>'+
      '<div class="kpi"><div class="k">分类稳健性</div><div class="v">±8%</div><div class="d">问题二 · 阈值 ±10% 扰动</div></div>'+
      '<div class="kpi"><div class="k">再分配提升</div><div class="v">↑</div><div class="d">问题三 · 总期望转化</div></div>'+
      '<div class="kpi"><div class="k">CVaR 区间</div><div class="v">90/95</div><div class="d">问题四 · 六项指标</div></div>'+
    '</div>'+
    '<div class="card"><div class="card-h"><h3>结果图</h3></div><div class="card-b">'+
      '<div class="stage">'+animShotHTML('2')+'</div>'+
      '<p class="side-note" style="margin-top:12px">图：关键词四象限分类散点（消费 vs 转化），四类用颜色区分。</p>'+
    '</div></div>'+
    '<div class="card"><div class="card-h"><h3>四问结果</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr><th>问题</th><th>核心方法</th><th>关键参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','效益率排序 + 时间均值','—','头部 20 词占 41.3%'],
       ['问题二','双阈值四象限分类','消费/转化分位数','四类成员变动 ±8%'],
       ['问题三','饱和响应 + KKT 再分配','τ_u, λ','总期望转化提升'],
       ['问题四','CVaR 约束 + 区间交付','置信 90%/95%','六项指标区间']].map(function(r){
        return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td></tr>';
      }).join('')+'</tbody></table></div></div>';
    return '<div class="kpis">'+
      '<div class="kpi"><div class="k">购电量</div><div class="v">59482.70</div><div class="d">kWh · 问题一</div></div>'+
      '<div class="kpi"><div class="k">购电费</div><div class="v">35126.95</div><div class="d">元 · 问题一</div></div>'+
      '<div class="kpi"><div class="k">储能充电</div><div class="v">20740.67</div><div class="d">kWh · 总放电 16799.94</div></div>'+
      '<div class="kpi"><div class="k">全年费用</div><div class="v">1369.18</div><div class="d">万元 · 问题二</div></div>'+
    '</div>'+
    '<div class="card"><div class="card-h"><h3>结果图</h3></div><div class="card-b">'+
      '<div class="stage">'+animSVG('2')+'</div>'+
      '<p class="side-note" style="margin-top:12px">图：全年滚动下计划费用与实际费用的累计曲线，两者的差距主要来自紧急购电。</p>'+
    '</div></div>'+
    '<div class="card"><div class="card-h"><h3>四问结果</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr><th>问题</th><th>核心方法</th><th>最优参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','单日 MILP','—','35126.95 元'],
       ['问题二','RF 预测 + 滚动 LP','α = 0.02','1369.18 万元'],
       ['问题三','多阶段滚动 + θ 触发','α = 0.01, θ = 20','1535.07 万元'],
       ['问题四-2','波动电价 + 滚动 LP','α 网格搜索','1471.70 万元'],
       ['问题四-3','波动电价 + 滚动修正','α = 0.02','1787.47 万元']].map(function(r){
        return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td></tr>';
      }).join('')+'</tbody></table></div></div>'+
    '<div class="card"><div class="card-b">'+
      '<p style="font-size:13.4px;color:#4A5A70">确认结果可接受后，就可以在对话里让 AI 进入下一问。</p>'+
      '<div class="dl-row">'+
        '<button class="dl" onclick="toast(\'结果已导出\')">导出结果</button>'+
      '</div></div></div>';
  }
  if(type==='paper'){
    return '<div class="card"><div class="card-h">'+ART.paper.icon.replace('#fff','#12A594')+'<h3>论文初稿 · v1</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载 .docx</button>'+
      '<button class="btn-ghost" onclick="toast(\'PDF 下载为演示功能\')">PDF</button></div>'+
      '<div class="card-b"><div class="doc" style="padding:0">'+
      '<h2>微网与外部电网电力调控策略研究</h2>'+
      '<div class="dc">22 页 · 图 15 张 · 表 8 张 · 参考文献 12 篇</div>'+
      '<h3>摘要</h3>'+
      '<p>针对小区微网在外部电网实时电价下的购电决策问题，本文以 2025 年逐日用能数据为基础，构建"预测 — 计划 — 滚动修正"的统一建模框架。首先建立含充放电互斥约束的混合整数线性规划模型，得到确定信息下的全天最优购电策略：总购电量 59482.70 kWh、总购电费 35126.95 元。进而引入随机森林负荷预测与三日滑动光伏预测，设计带安全裕量系数 α 的两阶段滚动线性规划，全年（334 天报告区间）总购电费降至 1369.18 万元，紧急购电占比 6.0%。进一步考虑每日四次光伏预报，建立带调整触发阈值 θ 的多阶段滚动修正模型，并刻画双向违约结算规则，全年总费用 1535.07 万元，紧急购电占比进一步降至 1.31%。最后在外网电价实时波动情形下重算，得到 1471.70 万元与 1787.47 万元两组结果，并发现安全裕量的最优取值随结算规则变化而发生反转。</p>'+
      '<h3>目录</h3>'+
      '<ul><li>一、问题重述与信息结构分析</li><li>二、数据预处理与探索性分析</li><li>三、问题一：确定信息下的单日 MILP 模型</li><li>四、问题二：预测驱动的两阶段滚动线性规划</li><li>五、问题三：四次预报下的多阶段滚动修正模型</li><li>六、问题四：电价不确定情形下的模型改造</li><li>七、灵敏度分析与稳健性检验</li><li>八、结论与改进方向</li><li>附录：代码与结果文件说明</li></ul>'+
      '<h3>第三章（节选）</h3>'+
      '<div class="formula">min　Σ_{t=1}^{144} p_t · g_t　　s.t.　g_t + PV_t + d_t = L_t + c_t,\nS_{t+1} = S_t + c_t − d_t / η,　1200 ≤ S_t ≤ 10800,　S_0 = S_144 = 6000</div>'+
      '<p>考虑到若不加充放电互斥约束，求解器会得到同一时段既充又放的假最优解（能量在 η ≠ 1 时被凭空放大），本文引入 0-1 变量 u_t，并配合单时段上限 833.33 kWh 建立紧的上界，保证所得解为全局最优……</p>'+
      '<div class="note">论文可以在平台上继续和 AI 交互修改：改摘要、补灵敏度、调排版、加图表说明都可以。</div>'+
      '</div></div></div>'+
      '<div class="card"><div class="card-b"><div class="dl-row" style="margin-top:0">'+
        '<button class="dl p" onclick="toast(\'下载为演示功能\')">下载论文初稿</button>'+
      '</div></div></div>';
  }
  return '<div class="card"><div class="card-b">暂无内容</div></div>';
}
/* ================= 我的成果 ================= */
export let miniTab={};

export function renderMine(){
  if(!WORKS.length){
    $('mine-list').innerHTML='<div class="card"><div class="empty">'+
      '<svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'+
      '<h3>还没有生成任何成果</h3><p>去首页输入一道题目，10 分钟后你就会拥有第一篇论文初稿。</p></div></div>';
    return;
  }
  $('mine-list').innerHTML=WORKS.map(function(w){
    var on=!!w.share;
    return '<div class="wcard'+(runtime.openWorkId===w.id?' open':'')+'" id="wc-'+w.id+'">'+
      '<div class="wrow" onclick="toggleWork(\''+w.id+'\')">'+
        '<span class="wico">'+ART.paper.icon.replace('#fff','#12A594')+'</span>'+
        '<div class="wm">'+
          '<h3>'+esc(w.title)+
            '<span class="tag-c" style="font-size:11px">'+esc(w.tag)+'</span>'+
            (w.status==='已完成'
              ? '<span class="tag" style="padding:2px 8px;border-radius:6px;font-size:11px;background:#E9F7EF;color:#1E7A4F;font-weight:700">已完成</span>'
              : '<span class="tag" style="padding:2px 8px;border-radius:6px;font-size:11px;background:#FFF3E0;color:#B25E00;font-weight:700">进行中 '+w.steps+'/6</span>')+
          '</h3>'+
          '<div class="meta">'+
            '<span>'+ICON.guide.replace('width="16" height="16"','width="13" height="13"')+'更新于 '+esc(w.time)+'</span>'+
            '<span>模型：'+esc(w.models.join(' / '))+'</span>'+
            '<span>'+(runtime.openWorkId===w.id?'收起内容':'展开查看全部内容')+'</span>'+
          '</div>'+
        '</div>'+
        '<div class="switch-box" onclick="event.stopPropagation()">'+
          '<span class="st" id="share-state-'+w.id+'"><b>'+(on?'演示分享已开':'演示分享已关')+'</b>仅本次访问有效</span>'+
          '<button type="button" class="sw'+(on?' on':'')+'" role="switch" aria-checked="'+on+'" aria-label="演示分享：'+esc(w.title)+'" aria-describedby="share-state-'+w.id+'" onclick="event.stopPropagation();toggleShare(\''+w.id+'\',this)"></button>'+
        '</div>'+
      '</div>'+
      '<div class="wmore" id="wm-'+w.id+'" style="display:'+(runtime.openWorkId===w.id?'block':'none')+'">'+
        (runtime.openWorkId===w.id?miniHTML(w):'')+
      '</div>'+
    '</div>';
  }).join('');
}
export function toggleWork(id){
  if(runtime.openWorkId===id){ runtime.openWorkId=null; renderMine(); return; }
  runtime.openWorkId=id; renderMine();
  var el=$('wc-'+id);
  if(el) setTimeout(function(){ el.scrollIntoView({behavior:'smooth',block:'nearest'}); },60);
}
export function toggleShare(id,el){
  var w=WORKS.filter(function(x){return x.id===id})[0];
  if(!w || !el) return;
  w.share=!w.share;
  el.classList.toggle('on',w.share);
  el.setAttribute('aria-checked',String(w.share));
  var box=el.parentNode.querySelector('.st');
  if(box) box.innerHTML='<b>'+(w.share?'演示分享已开':'演示分享已关')+'</b>仅本次访问有效';
  toast('演示状态已'+(w.share?'开启':'关闭')+'，不会改变真实访问权限');
}
export function miniHTML(w){
  var t=miniTab[w.id]||'paper';
  var setter='setMiniTab(\''+w.id+'\',';
  return '<div class="wm-in">'+
    '<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap">'+
      '<b style="font-size:14px">成果全部内容</b>'+
      '<span style="font-size:12.5px;color:#8A9AAD">'+esc(w.paper)+'</span>'+
      '<div style="flex:1"></div>'+
      '<button class="btn-ghost" onclick="toast(\'导出为演示功能\')">导出全部</button>'+
      '<button class="btn-ghost" onclick="startWork(\''+esc(w.title).replace(/'/g,"\'")+'\',true)">在平台继续修改</button>'+
    '</div>'+
    '<div class="kpis" style="margin-bottom:16px">'+
      w.metrics.map(function(m){
        return '<div class="kpi"><div class="k">'+esc(m[0])+'</div><div class="v" style="font-size:20px">'+esc(m[1])+'</div></div>';
      }).join('')+
    '</div>'+
    '<div id="mini-dlv">'+dlvHTML(t,setter)+'</div>'+
  '</div>';
}
export function setMiniTab(wid,t){
  miniTab[wid]=t;
  var box=$('mini-dlv');
  if(box) box.innerHTML=dlvHTML(t,'setMiniTab(\''+wid+'\',');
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

/** 「去实训平台运行」按钮 —— 复现对话里代码出现后给的那条去沙箱的路。
 *
 *  为什么不在这里判沙箱环境：按需求这个入口必须稳定出现（用户看到代码就该看到它）；
 *  真的没有环境时由 openSandboxRun 的原路给一句提示，比按钮时有时无好解释。 */
export function sandboxRunBtn(qn, label) {
  var q = QUIZ[qn] || {}
  return '<button class="abtn pri" data-qn="' + qn + '" onclick="openSandboxRun(this)">' +
    esc(label || '去实训平台运行') + (label ? '' : '（' + esc(q.codeName || 'main.py') + '）') + '</button>'
}

/** inline onclick 的两个入口 —— 原型那套 HTML 只在 window 上找名字 */
/** 「去实训平台运行」：切到沙箱。点过之后按钮文案改成「在沙箱上运行」，
 *  这样从沙箱回到这条对话时，一眼看得出这份代码已经进过沙箱。 */
export function openSandboxRun(el) {
  var qn = -1
  if (el && el.getAttribute) qn = Number(el.getAttribute('data-qn'))
  else if (typeof el === 'number') qn = el
  if (!(qn >= 0)) return
  if (el && el.tagName === 'BUTTON' && el.textContent) el.textContent = '在沙箱上运行'
  gotoSandboxRun(qn, codeFilesOf(qn))
}

/**
 * 这一问的代码正文 —— 交给沙箱时一起带过去。
 *
 * 正常路径下沙箱能自己从会话产物里读到（同一个 caseId 同一个会话），
 * 但「产物还没落盘 / 进沙箱时换了会话 / 只生成了没写盘」这几档需要兜底；
 * 没有真实源码包时返回空数组，沙箱就只按 codeName 选中已有文件。
 */
function codeFilesOf(qn) {
  var pkg = codeRealOf(qn)
  if (!pkg || !pkg.mainText) return []
  var main = pkg.mainName || 'main.py'
  var out = [{ path: main, content: pkg.mainText }]
  var files = pkg.files || []
  for (var i = 0; i < files.length; i++) {
    var f = files[i]
    if (f && f.path && typeof f.content === 'string' && f.path !== main) out.push({ path: f.path, content: f.content })
  }
  return out
}
export function openSandboxArtifacts(sandboxId) { gotoSandboxArtifacts(sandboxId) }

/**
 * 案例详情页「代码」里的「在沙箱上运行」。
 *
 * 两种来源共用这一个入口：
 *   data-code-idx >= 0  管理员录入的案例代码（CASE_CODE_FILES 里那一条）
 *   data-code-idx = -1  内置样例的主程序（PY_CODE_CUR）
 *
 * 带**整批**文件过去、默认打开被点的那个：一问的代码常要 import 另一问的模块，
 * 只带一个文件进沙箱等于让它半路 ENOENT。
 */
export function openCaseCodeSandbox(btn) {
  var idx = -1
  if (btn && btn.getAttribute) idx = Number(btn.getAttribute('data-code-idx'))
  if (!(idx >= 0)) idx = -1
  var files = [], target = ''
  if (idx >= 0 && CASE_CODE_FILES[idx]) {
    for (var i = 0; i < CASE_CODE_FILES.length; i++) {
      var f = CASE_CODE_FILES[i]
      if (f && typeof f.text === 'string' && f.text) {
        files.push({ path: f.name || ('code' + (i + 1) + '.py'), content: f.text })
      }
    }
    target = CASE_CODE_FILES[idx].name || ''
  }
  if (!files.length && runtime.pyCodeCur) files = [{ path: 'main.py', content: runtime.pyCodeCur }]
  if (!files.length) { toast('这个案例还没有可运行的代码'); return }
  if (!target) target = files[0].path
  gotoSandboxCode({ files: files, codeName: target, label: '案例代码' })
}

/** 沙箱跑完的回执 → 一条对话消息：退出码 + 产物清单 + 回沙箱的入口 */
export function pushSandboxResult(rcp) {
  if (!rcp) return
  var files = rcp.files || []
  var fmt = function (n) {
    if (!n) return ''
    if (n < 1024) return n + ' B'
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB'
    return (n / 1048576).toFixed(1) + ' MB'
  }
  var list = files.length
    ? '<ul class="sb-files">' + files.map(function (f) {
        return '<li><code>' + esc(f.path) + '</code><span>' + fmt(f.size) + '</span></li>'
      }).join('') + '</ul>'
    : '<p>这一趟没有产出文件。</p>'
  var code = (rcp.exitCode === null || rcp.exitCode === undefined) ? '未知' : rcp.exitCode
  pushMsg({ who: 'ai', html:
    '<h4>沙箱运行完成 · ' + esc(rcp.command || 'main.py') + '</h4>' +
    '<p>退出码 <b>' + esc(String(code)) + '</b> · 产出 <b>' + files.length + '</b> 个文件。它们留在沙箱会话里，清单已经同步回这条对话。</p>' +
    list +
    '<div class="run-acts"><button class="abtn pri" data-sb="' + esc(rcp.sandboxId || '') + '" onclick="openSandboxArtifacts(this.dataset.sb)">在沙箱中查看产物</button></div>' +
    '<p class="next">下一步：告诉我要怎么解读这批结果，或者直接说「继续」推进流程。</p>'
  }, mkey())
}

/* ── 真实分析通道（非原型原码，本轮新增）─────────────────────────────────

   把 2026 国赛 C 题那条「分析 → 候选模型」从**写死的剧本**换成**智能体实时生成**。
   三道纪律：
     - 内置剧本一行不改：取不到真实内容时原样走它，它是永久的兜底
     - 页内标注来源：真实 / 内置要看得出来，不把生成内容说成预设内容
     - 只在这一层动手：core.ts 里的原型逻辑仍逐字未改（除几处标了「~接入改动」的开口）

   与沙箱那套的区别：沙箱解决「怎么跑代码」，这里解决「分析和候选从哪来」。 */

/** 四问的中文序号，用来拼「问题一」这种说法 */
function analysisCnAt(i){ return (QUIZ[i]&&QUIZ[i].cn)||String(i+1); }

/** 本道题在题库里的题号；只有从详情页进来时它才代表本题 */
function analysisProtoId(){ return runtime.analysisFromDetail?(state.detailId||''):''; }

/**
 * 当前这道题该用哪份题面（内置真题用内置题面，用户自己输入的题目用用户文本）。
 *
 * ⚠️ state.detailId 只在「从详情页进入」时才是本道题的题号。它是个全局状态，
 *    看完 C 题详情页再回首页输入自己的题时，它还留着 'p3' —— 无条件传进去
 *    会让内置 C 题题面顶掉用户刚输入的题面。所以只认 fromDetail 这一种情况。
 */
function analysisRef(title,fromDetail){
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
function analysisAttachNote(ref){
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
function analysisHeadHTML(ref){
  return '<h4>正在读题并生成分析</h4>'+
    '<p>智能体正在对<b>'+esc(ref.title||'这道题')+'</b>做题意分析与建模路线设计，一次跑完四个问题；跑完我会把真实分析接到下面的流程里。</p>'+
    analysisAttachNote(ref)+
    '<p class="an-meter"></p>'+
    '<div class="run-acts"><button class="abtn gh an-skip">跳过等待</button></div>';
}

/** 头部进度行这一刻的文字（秒数在这里、不在模具里） */
function analysisMeterText(){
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
function paintText(root,sel,text){
  if(!root) return;
  var n=root.querySelector(sel);
  if(n&&n.textContent!==text) n.textContent=text;
}

/**
 * 头部只重写模具、不重写进度：模具与时间无关 ⇒ 只有「工具调用次数 / 最近工具 /
 * 附件口径 / 状态」这些**真变了**的时候才动 DOM。
 */
function syncHead(el,ref){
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
function liveBoxHTML(){ return '<div class="lv-stream"></div>'; }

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

/** 产物卡的容器（内部由 analysis 模块整块重画） */
function artifactCardBoxHTML(){ return '<div class="art-card"></div>'; }

/** 产物卡的事件委托：刷新按钮 / 点卡片看内容 */
function bindArtifactCard(box,H,caseId){
  box.addEventListener('click',function(ev){
    var t=ev.target;
    /* 从点击处往上找带 data-* 的那个节点（卡片是 button，刷新按钮也在里面） */
    while(t && t!==box && !(t.getAttribute && (t.hasAttribute('data-path')||t.hasAttribute('data-art-refresh')))) t=t.parentNode;
    if(!t || t===box || !t.getAttribute) return;
    if(t.getAttribute('data-art-refresh')!==null){ H.artifactRefresh(box,caseId); return; }
    var p=t.getAttribute('data-path'); if(!p) return;
    /* 短名与落盘名都跟着卡片走：原文件名（analysis_v1.0.md）全局稿与逐问稿重名，
       抽屉标题和下载文件名只看它必然分不清是哪一份。 */
    var lb=t.getAttribute('data-label')||'';
    var dn=t.getAttribute('data-dl')||'';
    H.artifactPreview(p,box,caseId).then(function(r){
      if(r) openArtifactView(lb||r.title,r.sub,r.html,r.path||p,dn||lb);
    }).catch(function(){});
  });
}

/**
/** 产物区 */
function artifactCardBoot(caseId){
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

/* ==================================================================
   分析报告卡

   「以 docx 为主，动画以 html」：分析跑完后，把产物里的分析主稿整理成 Word
   交到对话区（挑文件 + 调后端导出 + 下载全在 analysis 模块里）。动画产物是
   HTML，本来就能在浏览器里直接跑，不进这条路径。

   与产物卡同构，刻意**各占一条气泡**：产物卡是「清单」，报告卡是「这一份成品」，
   混在一起用户分不清哪个是能直接交出去的东西。
   ================================================================== */

/** 报告卡的容器（内部由 analysis 模块整块重画） */
function reportCardBoxHTML(){ return '<div class="rep-card"></div>'; }

/** 报告卡的事件委托：重新生成 / 下载 Word / 预览原稿 / 重试 */
function bindReportCard(box,H,caseId){
  box.addEventListener('click',function(ev){
    var t=ev.target;
    while(t && t!==box && !(t.getAttribute && t.hasAttribute('data-report'))) t=t.parentNode;
    if(!t || t===box || !t.getAttribute) return;
    var act=t.getAttribute('data-report');
    if(act==='download'){ H.reportDownload(box,caseId); return; }
    if(act==='preview'){
      H.reportPreview(box,caseId).then(function(r){
        if(r) openArtifactView(r.title,r.sub,r.html);
      }).catch(function(){});
      return;
    }
    /* refresh 与 retry 同一动作：重新走一遍「找主稿 → 导出」 */
    H.reportRefresh(box,caseId);
  });
}

/** 往对话区追一张分析报告卡 */
function reportCardBoot(caseId){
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
function sealRunBubble(el,liveBox,H){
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
function stickEl(){
  var st=$('stream');
  if(!st) return null;
  if(!st.__smyyStickBound){
    st.__smyyStickBound=true;
    st.addEventListener('scroll',function(){
      var top=st.scrollTop;
      if(typeof st.__smyyTop==='number' && top<st.__smyyTop-4) st.__smyyStick=false;
      else if(st.scrollHeight-top-st.clientHeight<120) st.__smyyStick=true;
      st.__smyyTop=top;
    },{passive:true});
  }
  return st;
}
function scrollBottomIfStick(){
  var st=stickEl();
  if(!st) return;
  if(st.__smyyStick===false) return;   /* 用户正在看前面的内容，别动他的视口 */
  st.scrollTop=st.scrollHeight;
  st.__smyyStick=true;
  st.__smyyTop=st.scrollTop;
}

/*
   闸门卡片
/** 字段初始值 → 文本 */
function gateInitText(f){
  var v=f&&f.initialValue;
  if(v===undefined||v===null) return '';
  if(Array.isArray(v)) return '';
  return String(v);
}
/** 这个选项是不是初始选中的（多选看数组，单选看相等） */
function gateInitChecked(f,option){
  var v=f&&f.initialValue;
  if(Array.isArray(v)) for(var i=0;i<v.length;i++) if(String(v[i])===String(option)) return true;
  return v!==undefined&&v!==null&&String(v)===String(option);
}

/**
 * 一个字段的 HTML。所有控件都带 data-key，提交时按它取值。
 * ⚠ 本函数整段位于生成器的**模板字符串**里：注释与字符串里一律不能出现反引号，
 *   否则模板串会被提前截断（写这段时踩过一次）。
 */
function gateFieldHTML(f,gateId){
  var head='<span>'+esc(f.label||f.key)+(f.required?'<em>*</em>':'')+'</span>';
  var attrs=' data-key="'+esc(f.key)+'"'+(f.required?' data-req="1"':'');
  var i,o;
  /* other-text（平台协议的「选项 + 其他」）：选项照常画成单选，末尾固定补一项「其他」，
     再跟一个文本框装真正的输入。二者靠 data-other / data-for 关联，不共用 data-key ——
     共用会让 gateReadValues 一轮遍历里把文本框当成该字段的值把选项覆盖掉。
     选中「其他」才启用文本框（paintGateOther），否则用户会以为自己选了别的还能填字。 */
  if(f.kind==='other-text'){
    var oname=(gateId||'gate')+'-'+f.key;
    var olist='';
    for(i=0;i<f.options.length;i++){
      o=f.options[i];
      olist+='<label class="gate-opt'+(gateInitChecked(f,o)?' on':'')+'"><input type="radio" name="'+esc(oname)+'"'+attrs+
        ' value="'+esc(o)+'"'+(gateInitChecked(f,o)?' checked':'')+'><span>'+esc(o)+'</span></label>';
    }
    var onOther=gateInitText(f)==='__other__';
    olist+='<label class="gate-opt gate-opt-other'+(onOther?' on':'')+'"><input type="radio" name="'+esc(oname)+'"'+attrs+
      ' value="__other__"'+(onOther?' checked':'')+'><span>其他</span></label>';
    return '<label class="gate-field">'+head+'<div class="gate-opts">'+olist+'</div></label>'+
      '<div class="gate-other" data-other-key="'+esc(f.key)+'"'+(onOther?' data-on="1"':'')+'>'+
        '<input type="text" data-other="1" data-for="'+esc(f.key)+'"'+
        (onOther?'':' disabled')+
        ' placeholder="'+esc(f.placeholder||'请填写具体内容')+'"></div>';
  }
  if(f.kind==='radio-group'||f.kind==='checkbox-group'){
    var type=f.kind==='checkbox-group'?'checkbox':'radio';
    var nameAttr=type==='radio'?' name="'+esc((gateId||'gate')+'-'+f.key)+'"':'';
    var opts='';
    for(i=0;i<f.options.length;i++){
      o=f.options[i];
      opts+='<label class="gate-opt'+(gateInitChecked(f,o)?' on':'')+'"><input type="'+type+'"'+nameAttr+attrs+
        ' value="'+esc(o)+'"'+(gateInitChecked(f,o)?' checked':'')+'><span>'+esc(o)+'</span></label>';
    }
    return '<label class="gate-field">'+head+'<div class="gate-opts">'+opts+'</div></label>';
  }
  if(f.kind==='select'){
    var list='<option value="">请选择</option>';
    for(i=0;i<f.options.length;i++){
      o=f.options[i];
      list+='<option value="'+esc(o)+'"'+(gateInitText(f)===o?' selected':'')+'>'+esc(o)+'</option>';
    }
    return '<label class="gate-field">'+head+'<select'+attrs+'>'+list+'</select></label>';
  }
  if(f.kind==='textarea'){
    return '<label class="gate-field">'+head+'<textarea rows="3"'+attrs+
      ' placeholder="'+esc(f.placeholder||'')+'">'+esc(gateInitText(f))+'</textarea></label>';
  }
  var input='<input type="'+(f.kind==='number'?'number':'text')+'"'+attrs+
    (f.kind==='number'?' data-num="1"':'')+
    (typeof f.min==='number'?' min="'+f.min+'"':'')+
    (typeof f.max==='number'?' max="'+f.max+'"':'')+
    (typeof f.step==='number'?' step="'+f.step+'"':'')+
    ' value="'+esc(gateInitText(f))+'" placeholder="'+esc(f.placeholder||'')+'">';
  return '<label class="gate-field">'+head+input+'</label>';
}

/** 整张卡片的 HTML */
function gateCardHTML(g){
  var fields='';
  for(var i=0;i<g.fields.length;i++) fields+=gateFieldHTML(g.fields[i],g.interruptId);
  return '<div class="gate-card" data-gate="'+esc(g.interruptId)+'">'+
    '<div class="gate-t"><i></i>'+esc(g.title)+'</div>'+
    (g.message?'<p class="gate-m">'+esc(g.message)+'</p>':'')+
    '<div class="gate-f">'+fields+'</div>'+
    '<div class="gate-acts">'+
      '<button class="abtn gh" data-act="cancel">取消</button>'+
      '<button class="abtn pri" data-act="submit">'+esc(g.submitLabel)+'</button>'+
    '</div>'+
    '<p class="gate-note">填完点提交，智能体会接着往下做 —— 它是在等你这一步。</p>'+
  '</div>';
}

/** 从卡片上读出用户填的值（多选是数组，数字转 Number；schema 里有的字段一个都不能缺） */
function gateReadValues(card){
  var out={}, nodes=card.querySelectorAll('[data-key]');
  for(var i=0;i<nodes.length;i++){
    var el=nodes[i], k=el.getAttribute('data-key');
    if(!k) continue;
    if(el.type==='checkbox'){
      if(!Array.isArray(out[k])) out[k]=[];
      if(el.checked) out[k].push(el.value);
    }else if(el.type==='radio'){
      if(el.checked) out[k]=el.value;
    }else if(el.getAttribute('data-num')==='1'){
      out[k]=el.value===''?'':Number(el.value);
    }else{
      out[k]=el.value;
    }
  }
  /* other-text：只有选了「其他」才拿文本框里的字，否则这一项就是选项本身 */
  var boxes=card.querySelectorAll('.gate-other');
  for(i=0;i<boxes.length;i++){
    var ok=boxes[i].getAttribute('data-other-key');
    if(!ok||boxes[i].getAttribute('data-on')!=='1') continue;
    var ti=boxes[i].querySelector('input[type=text]');
    out[ok]=ti?String(ti.value||'').trim():'';
  }
  /* 补齐：schema 声明的字段必须都出现在回传里。文本类控件本来就给空串，
     这里补的是**压根没产生值**的那类（最典型：一个都没选的单选组）——
     留 undefined 会被 JSON.stringify 整个丢掉，智能体那边就是「这一项压根没问」。 */
  var all=card.__fields||[];
  for(i=0;i<all.length;i++){
    var fk=all[i]&&all[i].key;
    if(fk&&out[fk]===undefined) out[fk]=null;
  }
  return out;
}

/**
 * 提交前校验：必填 + 长度 + 正则。返回第一个问题的 {key,label,note}，全过返回 null。
 * ⚠ 必须给**人话** —— 调用处直接把 note 摊在 toast 上，只回一个 key 用户看不懂。
 */
function gateMissing(card){
  var fields=card.__fields||[], byKey={}, i, k, el, label;
  for(i=0;i<fields.length;i++) if(fields[i]&&fields[i].key) byKey[fields[i].key]=fields[i];

  var nodes=card.querySelectorAll('[data-req="1"]');
  for(i=0;i<nodes.length;i++){
    el=nodes[i]; k=el.getAttribute('data-key');
    if(!k) continue;
    label=(byKey[k]&&byKey[k].label)||k;
    if(el.type==='checkbox'){
      var picked=card.querySelectorAll('input[type=checkbox][data-key="'+k+'"]:checked');
      if(!picked.length) return {key:k,label:label,note:'「'+label+'」至少要选一项'};
    }else if(el.type==='radio'){
      var pick=gateGroupPick(card,k);
      if(!pick) return {key:k,label:label,note:'「'+label+'」还没选'};
      /* 选了「其他」等于还没给答案 —— 文本框空着就拦住，别把「其他」两个字交上去 */
      if(pick==='__other__'){
        var obox=card.querySelector('.gate-other[data-other-key="'+k+'"]');
        var oti=obox?obox.querySelector('input[type=text]'):null;
        if(!oti||!String(oti.value||'').trim()) return {key:k,label:label,note:'「'+label+'」选了「其他」，请把具体内容填上'};
      }
    }else if(!String(el.value||'').trim()){
      return {key:k,label:label,note:'「'+label+'」还没填'};
    }
  }

  /* 填了就要合格式（非必填同样有约束）—— 让后端拒一次再回来重填，比当场拦下差得多 */
  var all=card.querySelectorAll('[data-key]');
  for(i=0;i<all.length;i++){
    el=all[i]; k=el.getAttribute('data-key');
    if(!k||el.type==='radio'||el.type==='checkbox') continue;
    var f=byKey[k]; if(!f) continue;
    var v=String(el.value||'').trim();
    if(!v) continue;
    label=f.label||k;
    if(typeof f.minLength==='number'&&v.length<f.minLength) return {key:k,label:label,note:'「'+label+'」至少 '+f.minLength+' 个字'};
    if(typeof f.maxLength==='number'&&v.length>f.maxLength) return {key:k,label:label,note:'「'+label+'」最多 '+f.maxLength+' 个字'};
    if(f.pattern){
      var ok=true;
      try{ ok=new RegExp(f.pattern).test(v); }catch(e){ ok=true; }   /* 正则编不过就不拦 */
      if(!ok) return {key:k,label:label,note:'「'+label+'」格式不对'};
    }
  }
  return null;
}

/* ── 提交回执───────────────────────────────────────
/** 这张卡还在跟用户对话（提交中 / 刚失败）—— 轮询不许把它收掉，见 syncGate 的判据 */
function gateSticky(card){
  return card.getAttribute('data-busy')==='1'||card.classList.contains('fail');
}

/**
 * 把一张卡从右栏**整块**摘掉（连 `.rail-gate-card` 外壳一起）。
 * 只 remove 内层 `.gate-card` 会留下一串空壳：右栏越换越多、徽标数跟着虚高。
 */
function dropGateCard(card){
  var wrap=(card&&card.closest)?card.closest('.rail-gate-card'):null;
  (wrap||card).remove();
}

/** 提交/取消已经发出去了、还没回执：按钮禁用 + 如实说明在等后端 */
function gateBusy(card,note){
  card.setAttribute('data-busy','1');
  var btns=card.querySelectorAll('.gate-acts button');
  for(var i=0;i<btns.length;i++) btns[i].disabled=true;
  var el=card.querySelector('.gate-note');
  if(el) el.textContent=note;
}

/**
 * 等一次提交/取消的回执，再决定卡片是定格还是报错。
 *
 * 钩子没实现（单独跑原型、脚本里没有 Vue 外壳）时可能拿到 undefined —— 按
 * 「受理了」处理：本地 resolve 那条老路没有失败可言，不能把正常收尾打成失败。
 */
function gateSettle(card,p,okNote){
  if(!p||typeof p.then!=='function'){ gateFreeze(card,okNote); return; }
  p.then(function(r){
    if(r&&r.ok===false){ gateFail(card,r.reason||'提交没有成功'); return; }
    gateFreeze(card,okNote);
  },function(e){
    gateFail(card,(e&&e.message)?e.message:'提交失败（前端异常）');
  });
}

/**
 * 提交失败：卡片**不定格**、恢复成可交互，把原因摊在卡片上。
 *
 * 恢复可交互是关键 —— 这次失败多半是「这条会话上还挂着别的未决中断」这类可以
 * 当场重试的情形，把卡片锁死等于逼用户刷新整页。
 */
function gateFail(card,reason){
  card.removeAttribute('data-busy');
  card.classList.add('fail');
  var btns=card.querySelectorAll('.gate-acts button');
  for(var i=0;i<btns.length;i++) btns[i].disabled=false;
  var el=card.querySelector('.gate-note');
  if(el) el.textContent='没提交成功：'+reason;
  railGateReopen(card);
  toast('闸门没提交成功，请看右侧卡片上的原因',IC_WARN);
}

/** 提交失败后把右栏那张卡放回待办（railGateDecide 的反向动作） */
function railGateReopen(card){
  var wrap=(card&&card.closest)?card.closest('.rail-gate-card'):null;
  if(wrap) wrap.classList.remove('decided');
  railGateBadge();
}

/** 提交/取消后把卡片定格：留在右栏当记录，不再被轮询重画 */
function gateFreeze(card,note){
  card.className='gate-card done';
  card.setAttribute('data-locked','1');
  card.removeAttribute('data-busy');
  var old=card.querySelector('.gate-note');
  if(old) old.textContent=note;
  /* 2026-10-20：定格这一刻把「问了什么 / 选了什么」抄进闸门记录 ——
     新闸门一到这张卡会被 dropGateCard 顶掉，不抄下来用户就再也看不到它了 */
  gateHistPush(card,note);
  /* ~接入改动（2026-10-12）：右栏那张卡片跟着定格成「已确认」，并从待办数里划掉 */
  railGateDecide(null,card);
}

/** 一个字段的选项描边跟着勾选状态重画（change 与「撤选」两处共用这一份） */
function paintGateOpts(card,key){
  if(!key) return;
  var group=card.querySelectorAll('input[data-key="'+key+'"]');
  for(var i=0;i<group.length;i++){
    var lab=group[i].closest('.gate-opt');
    /* 用 classList 而不是重置 className：other-text 的「其他」项还带着
       gate-opt-other（探针与样式都靠它定位），整串覆盖会把这个标记抹掉 */
    if(lab) lab.classList.toggle('on',!!group[i].checked);
  }
}

/** 该单选字段当前选中的值（组内没有 checked 的就返回空串） */
function gateGroupPick(card,key){
  var group=card.querySelectorAll('input[data-key="'+key+'"]');
  for(var i=0;i<group.length;i++){
    if(group[i].type==='radio'&&group[i].checked) return group[i].value;
  }
  return '';
}

/** other-text 的文本框跟着「其他」这一项启用 / 禁用（选中即聚焦，省一次点击） */
function paintGateOther(card,key){
  if(!key) return;
  var box=card.querySelector('.gate-other[data-other-key="'+key+'"]');
  if(!box) return;
  var on=gateGroupPick(card,key)==='__other__';
  box.setAttribute('data-on',on?'1':'0');
  var inp=box.querySelector('input[type=text]');
  if(!inp) return;
  inp.disabled=!on;
  if(on){ try{ inp.focus(); }catch(e){} }
}

function bindGateCard(card,g,H){
  /* 校验与取值都要按「schema 声明了哪些字段」对账，挂在卡上随卡生灭 */
  card.__fields=(g&&g.fields)||[];
  /* 选中态描边（不用 :has()，老一点的浏览器也能对上） */
  card.addEventListener('change',function(ev){
    var t=ev.target;
    if(!t||!t.getAttribute) return;
    var key=t.getAttribute('data-key');
    paintGateOpts(card,key);
    paintGateOther(card,key);
    if(key) card.__pick[key]=gateGroupPick(card,key);
    card.__optGuard=null;
  });
  /* 本组当前选中的值 —— 「点第二下撤选」靠它判断，不靠浏览器在 mousedown/click
     哪个时刻改 checked（各家实现不一致，实测点圆点与点文字的反应就不一样）。
     绑定时先按初始值灌一遍，否则「初始就有选中项」的卡片点它撤不掉。 */
  card.__pick={};
  card.__optGuard=null;
  (function(){
    var all=card.querySelectorAll('input[data-key]');
    for(var i=0;i<all.length;i++){
      var k=all[i].getAttribute('data-key');
      if(k&&all[i].type==='radio') card.__pick[k]=gateGroupPick(card,k);
    }
  })();
  /* 初始值可能就落在「其他」上（initialValue=__other__）→ 文本框一开始就得可用 */
  (function(){
    var boxes=card.querySelectorAll('.gate-other');
    for(var i=0;i<boxes.length;i++) paintGateOther(card,boxes[i].getAttribute('data-other-key'));
  })();
  /* 每次真实点击都重置「本次点击已处理」标记 */
  card.addEventListener('mousedown',function(){ card.__optGuard=null; });
  card.addEventListener('click',function(ev){
    var t=ev.target;
    if(!t||!t.tagName) return;
    /* 单选组：再点一次已选中的那项 = 撤销这一选（原生 radio 给不了「都不选」这个状态，
       用户 2026-10-13 报「选项选错了退不回去」）。preventDefault 是必须的 ——
       不压住默认动作，checked 会立刻被设回 true。
       两处防抖：① 点 label 里的文字时浏览器会把这次点击再转发给 input，同一串
       点击里第二次进来直接压住（__optGuard 认的是那整个 label）；② 撤选后本组
       选中值要同步清空，否则下次想再点亮这一项会被当成「又点了已选中项」。 */
    var lab=t.closest?t.closest('.gate-opt'):null;
    if(lab){
      var inp=lab.querySelector('input');
      if(inp&&inp.type==='radio'){
        var key=inp.getAttribute('data-key')||'';
        if(card.__optGuard===lab){ ev.preventDefault(); return; }
        if(card.__pick[key]===inp.value){
          /* 撤选要**做两遍**：radio 的勾选由浏览器的默认动作完成，而「点圆点本身」时
             Chrome 在 click 之前就把 checked 设好了，preventDefault 压不住那一步 ——
             实测点圆点：handler 里明明设了 false，事件跑完它又是 true。所以除了当场
             撤销，再在下一个 tick（默认动作已完成）撤一次，两种时序都覆盖到。 */
          var undo=function(){ inp.checked=false; paintGateOpts(card,key); paintGateOther(card,key); };
          ev.preventDefault();
          undo();
          window.setTimeout(undo,0);
          card.__pick[key]='';
          card.__optGuard=lab;
          return;
        }
      }
    }
    if(t.tagName!=='BUTTON') return;
    var act=t.getAttribute('data-act');
    if(!act) return;
    if(act==='cancel'){
      gateBusy(card,'取消中…');
      gateSettle(card,H.gateCancel(),'已取消这次确认。可以重新发一次题，或在工作台里继续追问。');
      return;
    }
    if(act!=='submit') return;
    var miss=gateMissing(card);
    if(miss){ toast(miss.note||('有必填项还没填：'+(miss.label||miss.key)),IC_WARN); return; }
    var values=gateReadValues(card);
    /* ~手改产物（2026-10-16，生成器崩在 build-port.mjs 3057「live is not defined」，
       改不进规则，见 topics/smyy-原型与沙箱.md）：先报「提交中」，拿到回执再定格。
       早先是同步 gateFreeze('已提交…') —— 后端那边失败（哪怕一个请求都没发出去，
       例如重建闸门拿不到 runId 就提前 bail）卡片也照样写着「已提交」，用户零线索。 */
    gateBusy(card,'提交中…');
    gateSettle(card,H.gateSubmit(values),'已提交，智能体继续处理…');
  });
}

/**
 * 对账式挂闸门：每 700ms 看一眼「这条气泡所属的那次 run 有没有挂起的闸门」。
 * 有就画卡（已画过同一张就跳过），没有就把还没提交过的卡片收掉。
 *
 * 2026-10-12 改道：卡片落到**右栏闸门区**（railGateHost()），对话流里不再出现。
 * 右栏不在（单跑原型 / 脚本，没有 Vue 外壳）时回退老路径 —— 挂进等待气泡。
 */
function syncGate(host,H){
  var rail=railGateHost();
  /* 全局 tick 用 host=null 调进来（右栏才是常驻宿主）。不在工作台视图时右栏为 null，
     早先直接 (rail||host).querySelector 会抛 TypeError，把整条重绘链打断。 */
  if(!rail&&!host) return;
  var box=(rail||host).querySelector('.gate-card');
  var g=H.gate?H.gate():null;
  /* 「是不是同一张卡」不能只看 data-gate：重建路径可能拿不到中断 id（空串），
     两张空 id 的卡会被判成同一张，新闸门就再也画不出来。id 为空一律算不同。 */
  var same=!!(box&&g&&g.interruptId&&box.getAttribute('data-gate')===g.interruptId);
  /* ~手改产物（2026-10-16，生成器崩在 build-port.mjs「live is not defined」）：
     提交那一刻槽位就清空了（state.gate=null），照旧判据这张卡会在 700ms 内被删掉 ——
     用户点完提交、卡片凭空消失，成功失败都看不出来。故 in-flight / 失败两种卡另判。 */
  /* 提交在途（data-busy）的卡谁也别动 —— 回执还没回来，挪走等于把结果藏了 */
  if(box&&box.getAttribute('data-busy')==='1') return;
  /* 定格卡（已提交/已取消）与刚失败的卡，**只在这张就是当前闸门（或压根没闸门）时**
     才留着当记录。早先定格卡是无条件 return —— 提交过一次，右栏那张卡就锁死在那儿
     （按钮也禁用了），后面所有新闸门都画不出来：智能体说「已重渲染，等你提交」，
     用户看到的是一张点不动的旧卡（报的就是「没有反应」）。 */
  if(box&&gateSticky(box)&&(!g||same)) return;
  if(box&&box.getAttribute('data-locked')==='1'&&(!g||same)) return;
  if(!g){ if(box) dropGateCard(box); railGateBadge(); return; }
  if(same) return;
  if(box) dropGateCard(box);
  var wrap=document.createElement('div');
  wrap.innerHTML=gateCardHTML(g);
  var card=wrap.firstChild;
  if(rail){
    wrap.className='rail-gate-card';
    rail.appendChild(wrap);
    rail.scrollTop=rail.scrollHeight;
  }else if(host){
    /* 回退老路径：挂进气泡的**内容流**（.txt），不能挂在 .msg 上 —— 那个是
       flex 行（头像 + 气泡），挂上去卡片会跑到气泡**右边**去。
       两处都没有（比如还没切到工作台）就什么都不挂 —— 早先直接 appendChild 会抛
       TypeError，把 700ms 的轮询整条打断。 */
    (host.querySelector('.txt')||host).appendChild(card);
  }
  bindGateCard(card,g,H);
  if(rail){ railGateBadge(); railExpand(); railTabSoft('gate'); }
  scrollBottomIfStick();
}

/* ~手改产物（2026-10-19）：闸门重绘的第二个驱动源。
 *
 * 原先右栏闸门只由那条分析气泡的 700ms 定时器画（见 finish 里的 clearInterval）：
 * status 一变 done/failed 它就把自己清掉，之后再重建出来的闸门**没有任何东西**
 * 会把它画出来 —— 用户看到右栏还是上一张卡，读作「智能体说重渲染了闸门，我没反应」。
 * 这一条与气泡无关，进页面起一次就常驻；syncGate 自带 same 判据，两边同时调也不会重画。 */
var gateTick=null;
function ensureGateTick(){
  if(gateTick) return;
  gateTick=setInterval(function(){
    var H=getAnalysisHooks();
    if(!H||!H.gate) return;
    syncGate(null,H);
  },700);
}

/**
 * 六步进度条。
 */
function syncSteps(){
  var H=getAnalysisHooks();
  if(!H||!H.step) return;
  var n=Number(H.step())||0;
  if(n>runtime.curStep) renderSteps(n);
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
        /* 内置剧本已删（2026-10-08）：拿不到就如实说原因，不再拿写死内容顶上 */
        var why=H.failureText()||'';
        pushMsg({who:'ai',html:'<h4>智能体这次没有返回分析结果</h4>'+
          '<p class="src-note">这一步的内容由智能体实时生成，本次没拿到。你可以在下方输入框里追问，或重新发一次题。</p>'+
          (why?'<p class="src-note">原因：'+esc(why)+'</p>':'')},mkey());
      }else{
        /* 2026-10-20（用户报「子问题结束之后没有回应，我一直在等」）：全局分析跑完
           必须**明确交棒**。早先这里什么都不说，气泡一收尾页面上就再没有任何动静，
           用户不知道「已经做完了、下一步该我说一句」。 */
        pushMsg({who:'ai',html:'<h4>全局分析已完成</h4>'+
          '<p>四问的思路、假设与模型路线都写好了，文件在右侧「产物」里（<b>全局分析</b>）。</p>'+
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

/** 附件条的挂载点：composer 内部、textarea 之后、工具条之前 */
function attachStripEl(scope,create){
  var input=$(scope==='home'?'home-input':'work-input');
  if(!input) return null;
  var box=input.closest('.composer')||input.parentNode;
  var el=document.getElementById('attach-strip-'+scope);
  if(!el&&create&&box){
    el=document.createElement('div');
    el.id='attach-strip-'+scope;
    el.className='attach-strip';
    var bar=box.querySelector('.cbar');
    if(bar) box.insertBefore(el,bar); else box.appendChild(el);
  }
  return el;
}

/** 键盘删除：输入框为空时按退格删最后一个；点中高亮的那条按退格/删除删它 */
function attachBindKeys(scope){
  var input=$(scope==='home'?'home-input':'work-input');
  if(!input||input.__attachKeys) return;
  input.__attachKeys=true;
  input.addEventListener('keydown',function(e){
    if(e.key!=='Backspace'&&e.key!=='Delete') return;
    var H=getAnalysisHooks();
    if(!H||!H.heldList) return;
    var list=H.heldList(scope)||[];
    if(!list.length) return;
    var box=attachStripEl(scope,false);
    var picked=box?box.querySelector('.at-chip.sel'):null;
    if(picked){
      var pb=picked.querySelector('button');
      e.preventDefault();
      attachRemoveKey(scope,pb?pb.getAttribute('data-k'):'');
      return;
    }
    /* 只吃「输入框为空」时的退格 —— 有内容时那是正常的删字 */
    if(e.key==='Backspace'&&!input.value){
      e.preventDefault();
      attachRemoveKey(scope,list[list.length-1].key);
    }
  });
}

/** 附件条的签名：内容或状态一变就得重画，没变就别动 DOM（免得闪、免得打断点击） */
function attachStripSig(list,bad){
  var s='';
  for(var i=0;i<list.length;i++){
    var st=list[i].uploaded?'1':(list[i].uploading?'u':'0');
    s+=list[i].key+'|'+st+';';
  }
  for(var k=0;k<(bad||[]).length;k++) s+='!'+bad[k].key+';';
  return s;
}

/** 点一下 chip 选中（蓝框），再按退格/删除就删它；点第二条时取消前一条 */
function attachChipTap(chip,ev){
  if(ev&&ev.target&&ev.target.tagName==='BUTTON') return;
  if(!chip) return;
  var box=chip.parentNode;
  var on=String(chip.className||'').indexOf(' sel')>=0;
  if(box){
    var all=box.querySelectorAll('.at-chip');
    for(var i=0;i<all.length;i++){
      all[i].className=String(all[i].className).replace(' sel','');
    }
  }
  if(!on) chip.className=chip.className+' sel';
}

/** 画附件条：三种状态各有各的点色与文案，鼠标停上去还说清「什么时候传」 */
function attachStripRender(scope){
  var el=attachStripEl(scope,true);
  if(!el) return;
  attachBindKeys(scope);
  var H=getAnalysisHooks();
  var list=(H&&H.heldList)?(H.heldList(scope)||[]):[];
  var bad=(H&&H.rejectedList)?(H.rejectedList(scope)||[]):[];
  var html='';
  for(var i=0;i<list.length;i++){
    var f=list[i];
    var isProb=f.kind==='problem';
    var cls=f.uploaded?' up':(f.uploading?' ing':'');
    if(isProb) cls=cls+' prob';
    var st=f.uploaded?'已上传':(f.uploading?'上传中…':'待上传');
    var tip;
    if(isProb){
      if(f.uploaded) tip='题目文件已在本会话，智能体按它来理解题目';
      else if(f.uploading) tip='正在上传题目文件…';
      else if(scope==='home') tip='题目文件：点「开始演易」时自动上传，智能体按它来理解题目';
      else tip='题目文件：本题会话还没建立，稍后会自动上传';
    }
    else if(f.uploaded) tip='已保存到本题会话，智能体可以直接读取';
    else if(f.uploading) tip='正在上传到本题会话…';
    else if(scope==='home') tip='点「开始演易」时自动上传到本题会话';
    else tip='本题会话还没建立，稍后会自动上传';
    html+='<span class="at-chip'+cls+'" title="'+esc(tip)+'"><i></i>'+
      (isProb?'<em>题目</em>':'')+
      '<b>'+esc(f.name)+'</b>'+
      '<span class="st">'+st+'</span>'+
      '<button data-k="'+esc(f.key)+'" title="移除（也可按退格键）" onclick="attachStripRemove(this)">×</button></span>';
  }
  /* 没过校验的要留在条上 —— 只弹一句 toast 的话，用户选完看到"没反应"，
     会以为已经交出去了，接着就来问「智能体怎么读不到」 */
  for(var b=0;b<bad.length;b++){
    html+='<span class="at-chip bad" title="'+esc(bad[b].reason+'（这份文件不会被上传；点 × 去掉这条提示）')+'"><i></i>'+
      '<b>'+esc(bad[b].name)+'</b>'+
      '<span class="st">未通过校验</span>'+
      '<button data-k="'+esc(bad[b].key)+'" title="去掉这条提示" onclick="attachStripRemove(this)">×</button></span>';
  }
  el.innerHTML=html;
  el.setAttribute('data-sig',attachStripSig(list,bad));
  /* 点选绑定放在这里 —— innerHTML 每次重画都会换掉节点，事件得跟着重绑 */
  var chips=el.querySelectorAll('.at-chip');
  for(var j=0;j<chips.length;j++){
    (function(c){ c.addEventListener('click',function(ev){ attachChipTap(c,ev); }); })(chips[j]);
  }
}

/* 上传是 flow 内部完成的（start() 里先登记会话再传），core 收不到通知 ——
   用上一次的快照对账：等「待上传归零、且已上传变多」的那一刻提示一次。
   不然用户盯着「待上传」永远猜不到到底是传了还是没传。 */
var attachSeen={};

/** 对账：真的传上去了才吭声，一次只吭一声 */
function attachNoteSync(scope,list){
  var up=0,ing=0,pend=0;
  for(var i=0;i<list.length;i++){
    if(list[i].uploaded) up++;
    else if(list[i].uploading) ing++;
    else pend++;
  }
  var prev=attachSeen[scope];
  attachSeen[scope]={up:up,pend:pend};
  if(!prev) return;
  if(prev.pend>0&&pend===0&&ing===0&&up>prev.up){
    /* 题目文件与数据附件分开说 —— 前者是题面，别把两者混成一句「附件」 */
    var prob=0;
    for(var j=0;j<list.length;j++){ if(list[j].uploaded&&list[j].kind==='problem') prob++; }
    var parts=[];
    if(prob) parts.push('题目文件已上传');
    if(up-prob>0) parts.push((up-prob)+' 个附件已上传');
    toast(parts.join('、')+'，智能体可以直接读取',IC_OK);
  }
}

/**
 * 按需重画。
 *
 * 上传是在分析通道内部完成的（start() 里先登记会话再传），core 这边不会收到
 * 通知 —— 所以由读题气泡那个定时器顺带对一次账：签名变了才重画。
 */
function attachStripSync(scope){
  var H=getAnalysisHooks();
  var list=(H&&H.heldList)?(H.heldList(scope)||[]):[];
  var bad=(H&&H.rejectedList)?(H.rejectedList(scope)||[]):[];
  var el=attachStripEl(scope,false);
  if(!el){ if(list.length||bad.length) attachStripRender(scope); }
  else if(el.getAttribute('data-sig')!==attachStripSig(list,bad)) attachStripRender(scope);
  attachNoteSync(scope,list);
}

/** 按 key 移除一个附件：按钮点、键盘删都走这条 */
function attachRemoveKey(scope,key){
  var H=getAnalysisHooks();
  if(!H||!H.removeHeld||!key) return;
  attachSeen[scope]=null;   /* 主动撤掉的不该触发「已上传」提示 */
  var after=function(){ attachStripRender(scope); };
  var p=H.removeHeld(scope,key);
  if(p&&p.then) p.then(after,after); else after();
}

/** 附件条上的「移除」：没通过的只撤提醒；待上传的直接丢，已上传的连会话里的文件一起删 */
function attachStripRemove(btn){
  var chip=btn;
  while(chip&&String(chip.className||'').indexOf('at-chip')<0){ chip=chip.parentNode; }
  var box=chip&&chip.parentNode;
  var scope=(box&&box.id==='attach-strip-work')?'work':'home';
  var key=btn&&btn.getAttribute?btn.getAttribute('data-k'):'';
  /* 没通过校验的那条只是提醒，撤掉它不该碰真附件 */
  if(chip&&String(chip.className||'').indexOf('bad')>=0){
    var HB=getAnalysisHooks();
    if(HB&&HB.dropRejected&&key){ HB.dropRejected(scope,key); attachStripRender(scope); }
    return;
  }
  attachRemoveKey(scope,key);
}

/** 换了一道题：摘掉上一题已上传的附件，并把附件条重画 */
function attachBeginProblem(){
  var H=getAnalysisHooks();
  if(H&&H.beginProblem) H.beginProblem();
  attachSeen.home=null;
  attachSeen.work=null;
  attachStripRender('home');
  attachStripRender('work');
}

/* ── 题目文件（本轮新增）─────────────────────────────────────────────────

   题面有两个来源：输入框里手写的文字，和用户上传的题目文件。后者让
   「只传文件、一个字不打」也能开跑 —— 题面正文由文件承担，站点只负责
   把它送进会话，并告诉智能体「题面在这个文件里，先读它」。 */

/** 题目文件的显示名（去掉扩展名）—— 只传了题目文件时，用它当工作台标题 */
function attachProblemTitle(scope){
  var H=getAnalysisHooks();
  if(!H||!H.problemTitle) return '';
  return H.problemTitle(scope)||'';
}

/** 这个入口有没有题目文件（决定「开始演易」放不放行、题面从哪来）*/
function attachHasProblem(scope){
  var H=getAnalysisHooks();
  return !!(H&&H.hasProblemFile&&H.hasProblemFile(scope));
}

/** 「上传题目」按钮：文件进题目槽 */
export function pickProblem(scope){ pickFile(scope,'problem'); }

/** 「上传附件」按钮：文件进附件槽 */
export function pickData(scope){ pickFile(scope,'data'); }

/** 选完文件：校验 + 暂存；工作台里再当场传到本题会话。
 *  kind 决定这份文件算题面（'problem'）还是补充材料（'data'）—— 两边的
 *  提示文案与附件条样式都据此分开，用户点哪个按钮就该得到哪套反馈。 */
function attachPick(scope,files,names,kind){
  var H=getAnalysisHooks();
  if(!H||!H.holdFiles){ toast('当前环境没有接入附件通道，文件不会被上传'); return; }
  kind=kind||'data';
  var r=H.holdFiles(scope,files,kind)||{accepted:0,rejected:[]};
  var bad=r.rejected||[];
  var what=kind==='problem'?'题目文件':'附件';
  var msg='已选中 '+files.length+' 个'+what+'：'+names.join('、');
  if(bad.length) msg=msg+'；有 '+bad.length+' 个没收下（'+bad.join('；')+'）——没收下的不会被上传，已在附件条上标出。';
  if(!r.accepted) msg=msg+'没有一个能上传。';
  else if(kind==='problem'&&scope==='home') msg=msg+'。现在就可以点「开始演易」了。';
  else if(kind==='problem') msg=msg+'。开题后智能体按它理解题目。';
  else if(scope==='home') msg=msg+'。点「开始演易」时自动上传。';
  toast(msg,bad.length?IC_WARN:IC_OK);
  attachStripRender(scope);
  if(scope!=='work'||!r.accepted||!H.attachNow) return;
  attachStripSync('work');   /* 先亮出「上传中」—— 不然这块是看不见的 */
  H.attachNow('work').then(function(failed){
    attachStripSync('work');
    if(failed&&failed.length) toast(failed.join('；'),IC_WARN);
    attachLateNotice();
  },function(){ attachStripSync('work'); });
}

/** 有没有「传上去了、但这一轮读不到」的附件 */
function attachLateList(){
  var H=getAnalysisHooks();
  return (H&&H.lateAttachments)?(H.lateAttachments()||[]):[];
}

/**
 * 刚传的附件没赶上这一轮的实话 + 重跑入口。
 *
 * 这一轮 run 的提示词在进工作台时就发出去了，里面没有这份附件 —— 智能体
 * 那一轮确实读不到。只显示一个绿色的「已上传」会让用户以为它已经看到，
 * 所以这里把话说清楚，并给一个动作把它补进去。
 */
function attachLateNotice(){
  var H=getAnalysisHooks();
  var late=attachLateList();
  if(!late.length) return;
  var names=[]; for(var i=0;i<late.length;i++) names.push(late[i].name);
  var running=!!(H&&H.status&&H.status()==='running');
  pushMsg({who:'ai',html:'<h4>这份附件这一轮读不到</h4>'+
    '<p>「'+esc(names.join('、'))+'」已经传到本题会话工作区，但这一轮的题目与分析请求<b>在它上传之前就发出去了</b>，智能体手上没有它的清单。</p>'+
    '<p class="src-note">'+(running
      ? '这一轮还在跑 —— 等它结束，再点下面的按钮把它带上重跑一次。'
      : '点下面的按钮，带上它重新分析一次。')+'</p>'+
    '<div class="run-acts"><button class="abtn attach-rerun" onclick="attachRerun(this)">带上刚上传的附件重新分析</button></div>'},mkey());
  scrollBottom();
}

/** 「带上刚上传的附件重新分析」：丢结果、留附件，重新发起一次 */
function attachRerun(btn){
  var H=getAnalysisHooks();
  if(!H||!H.rerun){ toast('当前环境没有接入分析通道',IC_WARN); return; }
  try { H.rerun(); }
  catch(e){ toast(e&&e.message?e.message:'现在还不能重跑',IC_WARN); return; }
  if(btn){ btn.disabled=true; btn.textContent='已重新发起…'; }
  toast('重新分析已开始，这次会带上刚上传的附件',IC_OK);
  /* ~接入改动（2026-10-13）：动画通道不再在这里重新叫起 —— 它从开题起就在后台
     跑着，右栏「演示」面板有自己的轮询；重跑想刷新演示用面板里的「重试」。 */
  analysisBoot(state.workTitle,!!runtime.analysisFromDetail,function(){});
}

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

/** 把真实档位登记进 ANIM_BANK（regAnims 在接管期间改走这里） */
function animRealRegister(){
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
function wireAnimTabs(){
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
function animRealDrawerHTML(){
  if(!runtime.animRealTried) return '';
  var A=getAnimationHooks();
  var head='<div class="card-h">'+ART.animation.icon.replace('#fff','#17A2C4')+'<h3>可视化演示</h3>';
  var list=animRealItems();
  if(!list.length){
    var st=A?A.status():'idle';
    var running=st==='running';
    var tip=running?'正在生成分析动画…':'这一档没有拿到真实动画';
    var why=(!running&&A&&A.failureText)?(A.failureText()||''):'';
    return '<div class="card">'+head+'<span class="tag-c" style="font-size:11px">'+(running?'生成中':'未生成')+'</span></div>'+
      '<div class="card-b">'+
        '<div class="stage dim"><div class="stage-empty">'+esc(tip)+'<span>动画在后台生成，完成一档就出现在这里</span></div></div>'+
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
  return '<div class="card">'+head+'<span class="tag-c" style="font-size:11px">智能体生成 · '+list.length+' 档</span></div>'+
    '<div class="card-b">'+
      '<div class="stage" id="d-stage">'+fsBtnHTML(cur)+animRealFrameHTML(cur)+'</div>'+
      '<p class="src-note">这些动画由分析动画智能体按本题题面生成（与上面那份分析同源），不是平台内置演示。</p>'+
      '<div style="margin-top:14px">'+cards+'</div>'+
    '</div></div>';
}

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

/** 动画状态轮询（原 animFloatWatch，已去掉一切浮窗 UI） */
function animStatusWatch(){
  var A=getAnimationHooks();
  if(!A) return;
  if(runtime.animPollTimer) clearInterval(runtime.animPollTimer);
  runtime.animPollTimer=setInterval(function(){
    var st=A.status();
    if(st==='done'){
      clearInterval(runtime.animPollTimer); runtime.animPollTimer=null;
      runtime.animRealOn=true;
      animRealRegister();
    }else if(st==='failed'){
      clearInterval(runtime.animPollTimer); runtime.animPollTimer=null;
      runtime.animRealOn=false;
      refreshAnimDrawer();
    }
  },900);
}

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

var ANIM_RAIL_TIMER=null;      /* 面板轮询句柄 */
var ANIM_RAIL_SIG='';          /* 上次渲染签名 */
var ANIM_RAIL_CUR=null;        /* 用户手动选中的档位；null=自动跟随解答步骤 */
var ANIM_RAIL_UN=null;         /* onUpdate 订阅的退订函数 */

/** 右栏演示面板的容器；不在工作台视图 / 右栏不在时返回 null。
 *  画进 pane 里的 .rail-anim-body（shell 里预留的骨架），不整个替换 pane。 */
function animRailHost(){
  if(typeof state==='undefined'||!state||state.view!=='work') return null;
  var pane=$('rail-pane-anim'); if(!pane) return null;
  return pane.querySelector('.rail-anim-body')||pane;
}

function animRailBadge(n){
  var b=$('rail-anim-badge');
  if(b){ b.textContent=n?String(n):''; b.style.display=n?'':'none'; }
}

/** 自动跟随该看哪一档（见上方注释）；列表为空返回 null */
function animRailFollow(list){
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
function animRailPick(list){
  if(ANIM_RAIL_CUR!==null){
    for(var i=0;i<list.length;i++) if(String(list[i].k)===String(ANIM_RAIL_CUR)) return list[i];
  }
  return animRailFollow(list);
}

/** 面板结构签名：档位集合 / 选中项 / 解答步骤 / 状态（失败时连原因一起）。
 *  ⚠️ 故意不含 progressText —— 里面有「已用时 N 秒」，每秒都变，进签名会让
 *  stage 里的 iframe 每 1.2 秒重建一次（动画反复重播）。进度只更新说明行。 */
function animRailSig(){
  var A=getAnimationHooks();
  var bits=[A?A.status():'idle', animRealItems().map(function(x){return x.k;}).join(','),
    ANIM_RAIL_CUR===null?'':String(ANIM_RAIL_CUR), String(runtime.curStep||0)];
  if(A&&A.status()==='failed'&&A.failureText) bits.push(A.failureText());
  return bits.join('|');
}

/** 说明行文案（running 的进度文案由调用方带 noteSig 增量刷新） */
function animRailNoteHTML(st,hasIt,A){
  if(st==='failed'){
    return '这次没拿到：'+esc((A&&A.failureText)?(A.failureText()||'动画通道没有返回结果'):'')+'。不影响解答继续走。';
  }
  if(st==='running'){
    return '正在按本题题面生成分析动画'+((A&&A.progressText)?'：'+esc(A.progressText()):'…');
  }
  if(hasIt) return '由本会话的分析动画智能体按本题题面生成（全局 + 每问一档），不是平台内置演示。';
  return '走到「全局分析」后，本会话会按本题题面逐档生成演示。';
}

/** 档位 chips：STEPS 顺序；已出的可点切换，没出的置灰「待出」（与全屏 tab 同口径） */
function animRailChipsHTML(list){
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

function animRailRender(){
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
    stage='<div class="stage" id="rail-anim-stage">'+fsBtnHTML(String(it.k))+animRealFrameHTML(String(it.k))+'</div>';
  }else{
    var tip=st==='running'?'分析动画正在准备…':(st==='failed'?'这一题没有拿到可视化演示':'解答开跑后，演示会在这里逐档出现');
    stage='<div class="stage dim"><div class="stage-empty">'+esc(tip)+
      '<span>全局分析最先出，之后每问一档；解答做到哪一步，右边就出哪一步的</span></div></div>';
  }
  var retry=st==='failed'
    ?'<div class="run-acts"><button class="abtn gh" id="rail-anim-retry">重试生成演示</button></div>'
    :'';
  /* 同一档就保住旧的 iframe 节点：innerHTML 重建会让 iframe 重新加载文档，
     动画从 0 重播 —— 用户看到的就是「切回来 / 换个 tab 动画又从头开始」（2026-10-23） */
  var keepFrame=host.querySelector('#rail-anim-stage iframe.anim-frame');
  var keepKey=keepFrame?String(keepFrame.getAttribute('data-anim')||''):'';
  host.innerHTML='<div class="card">'+
    '<div class="card-h">'+ART.animation.icon.replace('#fff','#17A2C4')+'<h3>可视化演示</h3>'+
      '<span class="tag-c" style="font-size:11px">'+(st==='running'?'生成中':(st==='failed'?'未生成':(it?('已就绪 · '+list.length+' 档'):'待启动')))+'</span>'+
    '</div>'+
    '<div class="card-b">'+stage+
      '<p class="src-note" id="rail-anim-note" data-note="'+esc(noteSig)+'">'+animRailNoteHTML(st,!!it,A)+'</p>'+
      (list.length?animRailChipsHTML(list):'')+retry+
    '</div></div>';
  /* 抽屉舞台里的演示 iframe 是同源静态页，但 mountAnim() 只管全屏层 —— 这里补一次 */
  hookAnimFrame(host);

  /* 把旧 iframe 原样搬回新结构（同档同 URL 才有意义）—— 搬节点不重载文档，
     动画接着刚才的进度播，而不是从 0 开始 */
  if(keepFrame&&it&&keepKey===String(it.k)){
    var ns=host.querySelector('#rail-anim-stage');
    var nf=ns?ns.querySelector('iframe.anim-frame'):null;
    if(nf&&nf!==keepFrame&&nf.parentNode) nf.parentNode.replaceChild(keepFrame,nf);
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
  if(r) r.addEventListener('click',function(){ ANIM_RAIL_CUR=null; animationBoot(); });
}

function animRailStart(){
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
function animRailReset(){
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

/**
 * 解答开跑时由桥接层**在后台**发起（不等 S1 —— 2026-10-13 定版）。
 *
 * 对接的是本会话的分析动画智能体（能力在 skills/mm-2-*）：它自带完整动画流水线，题面直接从站点
 * 请求里拿，与解答共用同一条会话。对话不等它；它每落一档动画，右栏
 * 「演示」面板就多一张（解答做到哪一步，右边就出哪一步的）。
 *
 * reuse 先行：刷新后动画会话里已有产物就直接接回，读到了不重跑。
 */
export function animationBoot(){
  var A=getAnimationHooks();
  if(!A) return;
  var ref=analysisRef(state.workTitle,runtime.analysisFromDetail);
  if(!ref) return;
  runtime.animRealTried=true;
  runtime.animRealOn=true;          /* 接管期间内置演示不登记 */
  animRealRevoke();           /* 上一题留下的 blob URL 全部撤掉 */
  animRailStart();
  A.reuse(ref).then(function(ok){
    if(ok){ runtime.animRealOn=true; animRealRegister(); animRailRender(); }
    else A.start(ref);
  }).catch(function(){ A.start(ref); });
  animStatusWatch();
}

/* ── S3 真实代码通道（非原型原码，本轮新增）───────────────────────────────

   把「选定模型 → 代码」从**内置剧本代码**换成解题代码智能体实时生成：
   选定后弹等待气泡（可跳过），完成后真实源码包交给抽屉展示。

   与 S2 的关键差别：智能体的契约是**只生成不运行**（executed_problem_code:false）。
   所以页内那个「▶ 运行代码」不给 —— 它打的是内置剧本的输出，挂在真实源码下面
   等于把示意值说成实算结果。只留「复制 / 下载 / 交给沙箱」。 */

/** 这道题该用哪份题面（与 S2 同一口径） */
function codegenRef(){ return analysisRef(state.workTitle,runtime.analysisFromDetail); }

/** 真实代码通道这次是否可用：S1 跑通 + 有题面 + 钩子已注册 */
function codegenReady(){
  var C=getCodegenHooks(), S=getAnalysisHooks();
  if(!C||!S||S.status()!=='done') return false;
  return !!codegenRef();
}

/** 这一问的真实代码包；没有返回 null */
function codeRealOf(qn){
  var C=getCodegenHooks();
  if(!C) return null;
  try{ return C.takeQuestion(qn); }catch(e){ return null; }
}

/** 选定模型后的回复（真实模式：不照搬内置剧本那段话术） */
function codegenReplyNode(o,qi){
  return '<h4>已采用方案 · '+esc(o.name)+'</h4>'+
    '<p>我按这个方案给<b>问题'+esc(analysisCnAt(qi))+'</b>写一份完整源码包：主程序 + 运行说明 + 依赖清单。</p>'+
    '<p class="next">下一步：代码回来之后设定参数，把源码交给沙箱或本地环境去跑。</p>';
}

/** 真实模式下选完模型的快捷语提示 */
function codegenRunHint(){ return '代码生成中，稍等；也可以直接回一句「继续」'; }

/** 代码生成的等待气泡：进度 + 跳出口 + 「只生成不运行」的实话（进度行不带秒数） */
function codeWaitHTML(qi){
  var cn=analysisCnAt(qi);
  return '<h4>正在为问题'+esc(cn)+'生成代码</h4>'+
    '<p>解题代码智能体按你刚选的模型在写这一问的完整源码包（主程序 + 运行说明 + 依赖清单），所以会久一些。</p>'+
    '<p class="src-note">这条通道只生成代码、不在页面里运行 —— 拿到之后可以复制、下载，或交给沙箱去跑。</p>'+
    '<p class="an-meter"></p>'+
    '<div class="run-acts"><button class="abtn gh code-skip">不等了，先跳过</button></div>';
}

/** 代码等待气泡进度行这一刻的文字 */
function codeMeterText(qi){
  var C=getCodegenHooks();
  var st=C?C.questionStatus(qi):'idle';
  if(st!=='running') return '正在准备工作区…';
  return (C&&C.questionProgressText&&C.questionProgressText(qi))||'正在准备工作区…';
}

/** 等待气泡状态区：模具等值守卫 + 秒数走 textContent */
function syncCodeWait(el,qi){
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
function codeApplyToQuiz(qi){
  var pkg=codeRealOf(qi);
  var q=QUIZ[qi];
  if(pkg&&pkg.mainText&&q) q._codeText=pkg.mainText;
}

/** 代码那一步的来源说明：真实 / 内置分开写 */
function codeLabNote(){
  if(codeRealOf(qi)) return '<p class="src-note">这一问的源码由解题代码智能体按本题题面生成，<b>只生成不运行</b>；要跑请交给沙箱或本地环境。</p>';
  return analysisCodeNote();
}

/** 抽屉里的代码正文：真实源码 + 配套文件清单 */
function codeRealBody(qn){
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

function codeCopyText(){
  var pkg=codeRealOf(qi);
  if(!pkg) return;
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(pkg.mainText||'').then(
      function(){ toast('源码已复制'); },
      function(){ toast('复制失败，请手动选中源码'); });
  }else toast('这个浏览器不支持一键复制，请手动选中源码');
}

function codeDownloadText(){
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

function workKey(){
  var W=getWorkHooks();
  return (W&&W.currentId)?(W.currentId()||''):'';
}

/** 把某条任务的容器切到前台（换台） */
function workHostShow(key){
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
 * 单独跑原型逻辑 / 脚本不受影响）。core 里所有「往对话区追加」的调用点都走这里。
 */
function workHost(){
  var slot=$('stream-in');
  if(!slot) return null;
  var key=workKey();
  if(!key) return slot;
  var el=runtime.workHosts[key];
  if(el&&el.parentNode===slot) return el;
  return workHostShow(key);
}

/** 给页面外壳用：当前任务的对话区容器（沙箱快照 / 离开前快照要读写的那个） */
function workHostEl(){ var el=workHost(); return el||$('stream-in'); }

/**
 * 当前**真正挂在链路上**的那条任务（不是任务仓里选中的那条）。
 *
 * 外壳的「要不要换台」必须按它判断：用题面比较的话，同一道题开两次（题面完全相同）
 * 点左栏就只会换高亮、不换对话区。
 */
function workMountedId(){ return runtime.workHostId||''; }

/** 任务被移除时把它的容器也丢掉，别把 DOM 攒在内存里 */
function workSessionDrop(key){
  if(!key) return;
  var el=runtime.workHosts[key];
  if(el&&el.parentNode) el.parentNode.removeChild(el);
  delete runtime.workHosts[key];
  if(runtime.workHostId===key) runtime.workHostId='';
}

/** 开题：登记一条任务（由 startWork 调用） */
function workSessionBegin(fromDetail){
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
function workSessionResume(t){
  if(!t||!t.title) return false;
  state.workTitle=t.title;
  state.detailId=t.protoId||null;
  setAnimSet(t.protoId, true);   /* 恢复会话只切演示集，不清 ANIM_BANK（由恢复逻辑重建）*/
  runtime.analysisFromDetail=!!t.fromDetail;   /* 后面每一步取题面都要用它，别留 false */
  /* 还原开题那一刻的题目文件名 —— 暂存区刷新即丢，题面由文件承担的任务靠它接回原会话 */
  runtime.analysisPaperNames=Array.isArray(t.paperNames)?t.paperNames:[];
  var wt=$('w-title');
  if(wt) wt.textContent=state.workTitle.length>46?state.workTitle.slice(0,46)+'…':state.workTitle;
  var tag=$('w-tag');
  if(tag) tag.textContent=t.fromDetail?'2026 真题复现':'新题目';
  var host=workHostShow(t.id);
  if(host&&!host.childNodes.length&&t.stream) host.innerHTML=t.stream;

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
function resumeAssetsSoon(t){
  var run=function(){
    if(runtime.workHostId!==t.id) return;
    railSync();

    /* 分析通道是模块级单例：换到这一条之前先把上一条的全局结果摘掉，
       否则渲染层会把**上一条任务**的分析贴进这一条的对话里。摘完再试接回本条的
       既有产物（reuse 命中就不再烧模型调用；没命中就维持空态，等用户推进流程）。 */
    var H=getAnalysisHooks();
    if(H){
      if(H.resetRuns) H.resetRuns();
      var ref=analysisRef(state.workTitle,!!t.fromDetail);
      /* 2026-10-23：右栏产物面板得自己长回来。artifactCardBoot 原来只在分析 run
         收尾时被调过，走恢复这条路没人建卡 —— 盘上明明有产物，右栏却一直空着
         （刷新后用户以为产物丢了）。这里补一次挂载 + 拉树，幂等。 */
      if(ref) artifactCardBoot(ref.caseId);
      if(ref&&H.reuse) H.reuse(ref);
    }

    /* ~接入改动（2026-10-13）：动画通道同为模块级单例，同一个道理 —— 通道里挂着的
       若是**另一道题**的会话，摘掉并接回这一条的既有产物（右栏「演示」面板跟着换）；
       就是本题（含后台还在跑）则不动，面板原样续着画。 */
    var A2=getAnimationHooks();
    if(A2&&A2.reuse){
      var aref=analysisRef(state.workTitle,!!t.fromDetail);
      var acur=A2.currentCase?A2.currentCase():null;
      if(aref&&(!acur||acur.caseId!==aref.caseId)){
        if(A2.reset) A2.reset();
        animRealRevoke();
        runtime.animRealOn=false;
        animRailReset();
        A2.reuse(aref).then(function(ok){
          if(ok){ runtime.animRealOn=true; runtime.animRealTried=true; animRealRegister(); animRailRender(); }
        });
      }else{
        if(A2.status&&A2.status()!=='idle') runtime.animRealOn=true;
        animRailRender();
      }
    }
  };
  if(typeof requestAnimationFrame==='function'){
    requestAnimationFrame(function(){ requestAnimationFrame(run); });
  }else{
    setTimeout(run,16);
  }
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
  w.__smyyPrototype = { installed: true, count: 87 }
}

export const PROTOTYPE_FN_COUNT = 87

/* ── 对话区自由输入（非原型原码）─────────────────────────────────────────

   工作台对话区只有这一个发送口：把用户的一句话原样交给智能体，答案实时画进对话区。
   前端**不做意图粗筛** —— 原来的「流程指令 / 题目相关问答 / 无关话题」分流、
   规范指令按钮与无关话题答复，已随 utils/analysis/intent.ts 一并删除；
   是不是指令、要不要推进流程，由智能体按它自己的 AGENTS.md 判定。 */
/**
 * 把用户的一句话交给智能体 —— 工作台对话区**唯一**的发送口（2026-10-12 重写）。
 *
 * 与读题气泡同构：留一个 .lv-stream 装事件流、700ms 重画一次；平台真闸门
 * （ui_form_advanced / ui_gate）由 syncGate 挂进这条气泡。
 *
 * 它**不推进任何前端流程** —— 前端已经没有流程可推了。用户说「继续」，智能体
 * 自己知道该继续什么；用户只是问一句，它就只答一句。
 */
export function intentAsk(v){
  var H=getAnalysisHooks();
  /* 两态拆开（2026-10-14 用户现场：后端活得好好的，卡的其实是题面）——
     「连不上」只留给通路真的断了（没注册钩子）；题面解不出来要说清是题面的事，
     别再拿「检查登录、后端在不在跑」把人支去查网络。 */
  if(!H||!H.ask){
    pushMsg({who:'ai',html:'<h4>现在连不上智能体</h4>'+
      '<p class="src-note">这条通路要连上智能体才能回答：检查一下登录状态、后端是不是在跑。这一句没有发出去。</p>'},mkey());
    return;
  }
  var ref=analysisRef(state.workTitle,runtime.analysisFromDetail);
  if(!ref){
    var t=(state.workTitle||'').slice(0,40);
    pushMsg({who:'ai',html:'<h4>这道题还没有可用的题面</h4>'+
      '<p class="src-note">当前题面「'+esc(t)+'」太短，也拿不到题目文件 —— 这道题的题面原本由题目文件承担，文件在页面刷新后就丢了。回首页把题干写全，或把那份题目文件重新传一次（推荐，能接回原会话）；内置真题请走题库详情页进入。这一句没有发出去。</p>'},mkey());
    return;
  }
  var el=document.createElement('div');
  el.className='msg ai';
  el.innerHTML='<div class="bubble"><div class="txt">'+
    '<div class="an-head"><h4>智能体正在处理</h4>'+
    '<p class="src-note">这一句已经发给它了 —— 它可能直接回答，也可能反过来问你。</p>'+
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
  function say(html){ stop(); pushMsg({who:'ai',html:html},mkey()); }

  H.ask(ref,v).then(function(res){
    if(done) return;
    stop();
    if(H.liveRender) H.liveRender(liveBox);
    /* 有正文就已经画在气泡里了；只有真的一个字都没有才把整条气泡收掉 */
    if(res&&res.ok) return;
    var note=(res&&res.note)||'原因未明';
    if(res&&res.text){ say('<p class="src-note">上面那半段没能收完 —— '+esc(note)+'</p>'); return; }
    el.remove();
    say('<h4>这句话没能发出去</h4><p class="src-note">'+esc(note)+'</p>');
  }).catch(function(e){
    if(done) return;
    stop();
    el.remove();
    say('<h4>这句话没能发出去</h4><p class="src-note">'+esc((e&&e.message)||'调用失败')+'</p>');
  }).then(function(){
    /* ~接入改动（2026-10-14）：这一轮结束后把产物卡重拉一次。
       智能体在这一轮里可能刚写了新版本（逐问分析、重做、继续往下做），
       卡片不重拉就永远停在开题那一刻的清单，用户会误以为「重做没生效」。 */
    refreshArtCard();
  });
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
var LAST_ART_STAMP=-1;
function refreshArtCard(){
  var H=getAnalysisHooks();
  if(!H||!H.artifactRefresh) return;
  var stamp=H.artifactStamp?Number(H.artifactStamp())||0:0;
  if(stamp===LAST_ART_STAMP) return;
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

/* ── 工作台右栏：闸门 + 产物（2026-10-12 新增，用户定版）────────────────────
   版式：**左对话 / 右（闸门 + 产物）**。两条人工决策链路都改道到这里 ——
   原型流程闸门（pushFlowGate → railGateOpen）与平台 HITL 闸门（syncGate →
   railGateHost）。对话流里从此不再出现闸门卡片；用户选择/跳过后仍会留一条
   用户消息，所以对话的叙事没有断。

   四个必须守住的点：
     · 右栏不在（单跑原型 / 脚本 / 不在工作台视图）时一律回退老路径 ——
       不能因为新增一块 UI 就让原型逻辑跑不动；
     · 闸门区**按任务**：DOM 是真相，只在换任务时用任务仓里的快照铺回来
       （RAIL_GATE_TASK 记住当前贴的是哪条，避免同一条任务被旧快照覆盖）；
     · 产物清单靠**对账**重画（签名变了才动 innerHTML）—— 每 1.5 秒重写
       会把用户的点击打断；
     · 一律不写内联 onclick：本块是模板字符串，引号会在生成期被解义。 */
var RAIL_GATE_TASK='';    /* 右栏闸门区当前贴的是哪条任务 */
var RAIL_ART_SIG='';      /* 产物清单上次渲染的签名 */
var RAIL_PIN=0;           /* 用户手动切过 tab 的保护期（时间戳） */

/** 当前任务的右栏闸门容器；不在工作台视图 / 右栏不在时返回 null（调用方回退老路径） */
function railGateHost(){
  if(typeof state==='undefined'||!state||state.view!=='work') return null;
  return $('rail-gate-list')||null;
}

/** 闸门待办数：没定格的卡片才计数（同一张画两次也只算一张） */
function railGateBadge(){
  var list=$('rail-gate-list'), n=0;
  if(list){
    var all=list.querySelectorAll('.rail-gate-card');
    for(var i=0;i<all.length;i++){ if(!all[i].classList.contains('decided')) n++; }
  }
  var b=$('rail-gate-badge');
  if(b){ b.textContent=n?String(n):''; b.style.display=n?'':'none'; }
  var t=$('rail-tab-gate');
  if(t) t.classList.toggle('hot',n>0);
}

/** 把一个闸门节点画进右栏；右栏不在时回退原型那条「塞进对话区」的老路 */
function railGateOpen(node,gate){
  var list=railGateHost();
  if(!list) return pushMsg(node,gate.key);
  var el=document.createElement('div');
  el.className='rail-gate-card';
  /* 复用对话气泡那套 .bubble .txt 的观感 —— 内容本来就是同一份 HTML */
  el.innerHTML='<div class="bubble"><div class="txt">'+(node.html||'')+'</div></div>';
  list.appendChild(el);
  list.scrollTop=list.scrollHeight;
  railGateBadge();
  railExpand();
  railTabSoft('gate');
  return node.key;
}

/** 闸门定了（选了 / 跳了 / 交了）：把它那张卡定格成「已确认」 */
function railGateDecide(key,card){
  var el=card||(key?$('gate-'+key):null);
  if(!el||!el.closest) return;
  var wrap=el.closest('.rail-gate-card');
  if(wrap) wrap.classList.add('decided');
  railGateBadge();
}

/** 开新题：右栏的旧闸门不能留着（那是上一条任务的） */
function railGateReset(){
  RAIL_GATE_TASK='';
  var list=$('rail-gate-list');
  if(list) list.innerHTML='';
  railGateBadge();
  /* 记录按任务分键，换了任务就换一份 —— 这里重画一次，旧题那几条自然不出现 */
  gateHistRender();
}

/** 切任务时把这条任务的闸门区贴回来；同一条任务不动 DOM（它才是真相） */
function railGateLoad(taskId,html){
  var list=$('rail-gate-list');
  if(!list) return;
  var id=taskId||'';
  if(RAIL_GATE_TASK===id) return;
  RAIL_GATE_TASK=id;
  list.innerHTML=html||'';
  railGateBadge();
  /* 卡片是从快照贴回来的，闸门记录得按当前任务重读一次 */
  gateHistRender();
}

/* ── 右栏 tab ──────────────────────────────────────────────────────────── */
function railTabSet(name){
  var w=$('wrail'); if(!w) return;
  var tabs=w.querySelectorAll('.rail-tab');
  for(var i=0;i<tabs.length;i++){
    tabs[i].classList.toggle('on',tabs[i].getAttribute('data-rail')===name);
  }
  var g=$('rail-pane-gate'), a=$('rail-pane-art'), n=$('rail-pane-anim');
  if(g) g.classList.toggle('on',name==='gate');
  if(a) a.classList.toggle('on',name==='art');
  /* ~接入改动（2026-10-13）：第三个 tab「演示」—— 切过去顺手把「已到 N 档」徽标清掉 */
  if(n) n.classList.toggle('on',name==='anim');
  if(name==='anim') animRailBadge(0);
  /* 演示面板需要更宽的舞台：切到「演示」时右栏加宽（SCSS .anim-wide），切走自动恢复 */
  w.classList.toggle('anim-wide',name==='anim');
}
/** 用户手动切的 tab：给 8 秒保护期，别被自动切换立刻抢走 */
function railTab(name){ RAIL_PIN=Date.now()+8000; railTabSet(name); }
/** 系统自动切（来了闸门 / 打开了产物）：保护期内不动用户的视角 */
function railTabSoft(name){ if(Date.now()<RAIL_PIN) return; railTabSet(name); }
/** 闸门来了就把右栏展开 —— 收着的时候卡片等于没画，用户根本看不到 */
function railExpand(){
  var w=$('wrail');
  if(!w||!w.classList.contains('min')) return;
  w.classList.remove('min');
  var b=$('rail-min');
  if(b) b.textContent='›';
}
function railToggle(){
  var w=$('wrail'); if(!w) return;
  w.classList.toggle('min');
  var b=$('rail-min');
  if(b) b.textContent=w.classList.contains('min')?'‹':'›';
}
function railBind(){
  var w=$('wrail');
  if(!w||w.getAttribute('data-bound')==='1') return;
  w.setAttribute('data-bound','1');
  var tabs=w.querySelectorAll('.rail-tab');
  for(var i=0;i<tabs.length;i++){
    (function(b){ b.addEventListener('click',function(){ railTab(b.getAttribute('data-rail')); }); })(tabs[i]);
  }
  var m=w.querySelector('.rail-min');
  if(m) m.addEventListener('click',railToggle);
  railResizeBind();
}

/* ── 右栏左缘拖拽调宽（2026-10-23）：拖=inline flex-basis（320~820px，localStorage 记住），双击手柄复位 ── */
function railResizeBind(){
  var w=$('wrail'); if(!w) return;
  if($('rail-resizer')) return;
  var bar=document.createElement('div');
  bar.id='rail-resizer'; bar.title='拖动调整右栏宽度 · 双击复位';
  w.appendChild(bar);
  /* 恢复上次拖的宽度；注意 inline flex-basis 优先级高于 #wrail.anim-wide 的 flex 简写，
     拖过之后「演示」Tab 不再自动加宽 —— 手动优先，双击复位后恢复自动 */
  try{
    var saved=localStorage.getItem('smyy.rail.w');
    if(saved){ var sv=parseInt(saved,10); if(sv>=320&&sv<=820) w.style.flexBasis=sv+'px'; }
  }catch(e){}
  bar.addEventListener('dblclick',function(){
    w.style.flexBasis='';
    try{ localStorage.removeItem('smyy.rail.w'); }catch(e){}
  });
  bar.addEventListener('mousedown',function(ev){
    ev.preventDefault();
    var startX=ev.clientX, startW=w.getBoundingClientRect().width;
    document.body.classList.add('rail-resizing');   /* 关过渡 + 禁选字 + iframe 指针穿透（SCSS） */
    function mv(e2){
      var v=Math.round(startW+(startX-e2.clientX));   /* 往左拖 = 变宽 */
      if(v<320)v=320; if(v>820)v=820;
      w.style.flexBasis=v+'px';
    }
    function up(){
      document.removeEventListener('mousemove',mv);
      document.removeEventListener('mouseup',up);
      document.body.classList.remove('rail-resizing');
      try{ localStorage.setItem('smyy.rail.w',String(Math.round(w.getBoundingClientRect().width))); }catch(e){}
    }
    document.addEventListener('mousemove',mv);
    document.addEventListener('mouseup',up);
  });
}

/* ── 右栏产物浏览 ──────────────────────────────────────────────────────── */
/** 产物预览盖住清单 —— 原型那三个抽屉函数在 core 里被加了钩子调这里 */
function railArtView(on){
  var p=$('rail-pane-art'); if(!p) return;
  p.classList.toggle('preview',!!on);
  if(on) railTabSoft('art');
}
function railArtBadge(n){
  var b=$('rail-art-badge');
  if(b){ b.textContent=n?String(n):''; b.style.display=n?'':'none'; }
}
function bindRailArtRows(){
  var box=$('rail-art-list'); if(!box) return;
  var rows=box.querySelectorAll('.ra-row');
  for(var i=0;i<rows.length;i++){
    (function(r){
      r.addEventListener('click',function(){
        var card=document.getElementById(r.getAttribute('data-card')||'');
        /* 点右栏这一行 = 点对话区那张产物卡（onclick 里就是 openArt），不另写一套打开逻辑 */
        if(card) card.click();
        else toast('这张产物已经不在当前对话里了',IC_WARN);
      });
    })(rows[i]);
  }
}
/**
 * 产物清单：把当前任务对话区里的 .arts .acard 抄一份到右栏。
 * 只扫 .arts 里的卡 —— 左侧那些步骤卡也是 .acard，混进来就全错了。
 */
function railArtSync(){
  railBind();
  var box=$('rail-art-list'); if(!box) return;
  var host=workHostEl();
  var cards=host?host.querySelectorAll('.arts .acard'):[];
  var sig='', items=[];
  for(var i=0;i<cards.length;i++){
    var c=cards[i];
    var nameEl=c.querySelector('.at b'), subEl=c.querySelector('.at span'), icEl=c.querySelector('.ai');
    var it={
      id:c.id||'',
      name:nameEl?(nameEl.textContent||''):'',
      sub:subEl?(subEl.textContent||''):'',
      icon:icEl?(icEl.textContent||''):'',
      bg:icEl?(icEl.style.background||''):'',
      on:c.classList.contains('open')
    };
    sig+=it.id+'|'+it.name+'|'+it.sub+'|'+(it.on?'1':'0')+';';
    items.push(it);
  }
  if(sig!==RAIL_ART_SIG){
    RAIL_ART_SIG=sig;
    var h='';
    if(!items.length){
      h='<p class="ra-empty">还没有产物。分析 / 动画 / 代码跑完后，产物会列在这里，点一下就打开。</p>';
    }else{
      for(var j=0;j<items.length;j++){
        var x=items[j];
        h+='<button type="button" class="ra-row'+(x.on?' on':'')+'" data-card="'+esc(x.id)+'">'
          +'<i class="ra-ic" style="background:'+esc(x.bg||'#12a594')+'">'+esc(x.icon||'')+'</i>'
          +'<span class="ra-t"><b>'+esc(x.name||'产物')+'</b><s>'+esc(x.sub||'')+'</s></span>'
          +'<span class="ra-go">查看</span></button>';
      }
    }
    box.innerHTML=h;
    bindRailArtRows();
  }else{
    /* 只有「当前打开的是哪一张」会变 —— 轻量刷高亮，不重画整块 */
    var rows=box.querySelectorAll('.ra-row');
    for(var k=0;k<rows.length&&k<items.length;k++) rows[k].classList.toggle('on',items[k].on);
  }
  /* 徽标以**主要产物**那份数为准（对话区那批 .acard 是内置剧本时代的卡，真跑时是空的） */
  var mainHost=railArtHost(false);
  var mainCount=mainHost?mainHost.querySelectorAll('.art-item').length:0;
  railArtBadge(mainCount||items.length);
}

/* ══════════════════════════════════════════════════════════════════════════
   右栏三件事（2026-10-20）：闸门可追溯 / 产物搬进右栏 / 「下一步」快捷按钮

   用户原话：
     ①「闸门选项可以追溯查看，可以查看本轮任务出现了哪几个闸门，分别选择了什么」
     ②「产物产出位置从对话内改到对话右侧的产物栏；对话中不显示」
     ③「子问题结束之后没有回应，我不知道已经分析完成在等我说开始下一题」
   三件事的落点：
     · 闸门记录：每次定格（提交 / 取消）抄一条进 localStorage（按任务分键），
       画在闸门区下方，`<details>` 点开看字段明细 —— 新闸门顶掉旧卡片也不丢。
     · 产物：`.art-card` 的宿主从对话气泡换成 `#rail-pane-art` 里的
       `.art-rail-host`；对话区里的旧产物卡用 CSS 收起来。
     · 快捷按钮：`sendQuick` 把一句话塞进输入框走同一条发送口，不另开一条通路。
   ══════════════════════════════════════════════════════════════════════════ */

var RAIL_EXTRA_CSS = [
  '#rail-gate-hist{flex:0 0 auto;max-height:46%;overflow-y:auto;padding:0 12px 12px;background:var(--bg,#f3fafa)}',
  '#rail-gate-hist[data-empty="1"]{display:none}',
  '.gh-head{display:flex;align-items:center;gap:6px;padding:6px 2px 8px;color:#57727c;font-size:12px;font-weight:600}',
  '.gh-head b{padding:0 6px;border-radius:999px;background:#eef6f5;color:#0b6e68;font-size:11px;font-weight:600;line-height:16px}',
  '.gh-item{border:1px solid #e2eeee;border-radius:9px;background:#fff;margin-bottom:6px;overflow:hidden}',
  '.gh-item>summary{display:flex;align-items:center;gap:7px;padding:7px 9px;cursor:pointer;list-style:none;font-size:12.5px;color:#123039}',
  '.gh-item>summary::-webkit-details-marker{display:none}',
  '.gh-dot{flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:#12a594}',
  '.gh-dot.off{background:#c9d6d8}',
  '.gh-t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.gh-at{flex:0 0 auto;color:#8fa5a9;font-size:11px}',
  '.gh-body{padding:0 9px 8px;border-top:1px dashed #eaf3f2}',
  '.gh-body p{margin:6px 0 0;font-size:12px;line-height:1.7;color:#3d6570}',
  '.gh-body p b{display:inline-block;min-width:60px;color:#0b6e68;font-weight:600}',
  '.gh-body p.gh-note{color:#8fa5a9}',
  '.art-rail-host{flex:1 1 auto;min-height:0;overflow-y:auto;padding:12px 12px 4px}',
  '.art-rail-host .art-card{margin:0;padding:0;border:0;background:transparent}',
  '#rail-pane-art.preview .art-rail-host{display:none}',
  '#stream .arts{display:none!important}',
  '.quick-row{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0}',
  '.quick-row .abtn{font-size:12.5px;padding:5px 11px;border-radius:999px}'
].join('\n');

function ensureRailExtraStyle(){
  if(typeof document==='undefined') return;
  if(document.getElementById('smyy-rail-extra')) return;
  var el=document.createElement('style');
  el.id='smyy-rail-extra';
  el.textContent=RAIL_EXTRA_CSS;
  document.head.appendChild(el);
}

/* ── 产物：右栏宿主 ───────────────────────────────────────────────────── */

/** 右栏「产物」面板里装产物卡的宿主（懒建，插在旧清单前面） */
function railArtHost(create){
  ensureRailExtraStyle();
  var pane=$('rail-pane-art'); if(!pane) return null;
  var el=pane.querySelector('.art-rail-host');
  if(el) return el;
  if(!create) return null;
  el=document.createElement('div');
  el.className='art-rail-host';
  pane.insertBefore(el, pane.firstChild);
  return el;
}

/** 产物 tab 上的数字：以**主要产物**为准（右栏没开就不动） */
function railArtCount(box){
  var host=box||railArtHost(false);
  if(!host) return;
  railArtBadge(host.querySelectorAll('.art-item').length);
}
function railTabBadgeRefresh(){ railArtCount(null); }

/* ── 闸门记录（可追溯） ───────────────────────────────────────────────── */

var GATE_HIST_MAX=40;
function gateHistKey(){
  var k=workKey();
  return k?('smyy.gate_hist.'+k):'';
}
function gateHistLoad(){
  var key=gateHistKey();
  if(!key||typeof localStorage==='undefined') return [];
  try{
    var raw=localStorage.getItem(key);
    if(!raw) return [];
    var list=JSON.parse(raw);
    return Array.isArray(list)?list:[];
  }catch(e){ return []; }
}
function gateHistSave(list){
  var key=gateHistKey();
  if(!key||typeof localStorage==='undefined') return;
  try{ localStorage.setItem(key,JSON.stringify(list||[])); }catch(e){ /* 隐私模式：只活本次会话 */ }
}
function gateHistHost(create){
  ensureRailExtraStyle();
  var pane=$('rail-pane-gate'); if(!pane) return null;
  var el=$('rail-gate-hist');
  if(el) return el;
  if(!create) return null;
  el=document.createElement('div');
  el.id='rail-gate-hist';
  el.setAttribute('data-empty','1');
  pane.appendChild(el);
  return el;
}
function gateHistTime(ts){
  var d=new Date(ts||Date.now());
  function p(n){ return (n<10?'0':'')+n; }
  return p(d.getHours())+':'+p(d.getMinutes());
}
/** 从定格的卡片上把「问了什么 + 选了什么」抄下来 */
function gateCardRecord(card,note){
  var title='人工确认';
  var t=card.querySelector('.gate-t');
  if(t) title=(t.textContent||'').replace(/^\s+|\s+$/g,'')||title;
  var vals={};
  try{ vals=gateReadValues(card)||{}; }catch(e){ vals={}; }
  var items=[], fields=card.querySelectorAll('.gate-field');
  for(var i=0;i<fields.length;i++){
    var f=fields[i];
    var labEl=f.querySelector('span');
    var label=labEl?(labEl.textContent||'').replace(/\*/g,'').replace(/^\s+|\s+$/g,''):'';
    var nodes=f.querySelectorAll('[data-key]');
    var key=nodes.length?nodes[0].getAttribute('data-key'):'';
    if(!label) label=key||('字段'+(i+1));
    var v=key?vals[key]:undefined;
    var text='';
    if(Array.isArray(v)) text=v.join('、');
    else if(v===undefined||v===null) text='';
    else text=String(v);
    if(text==='') text='（未填）';
    items.push({label:label,value:text});
  }
  return {title:title,items:items,note:note||''};
}
function gateHistPush(card,note){
  if(!card) return;
  var rec=gateCardRecord(card,note);
  rec.at=Date.now();
  rec.status=(note&&note.indexOf('已取消')===0)?'cancelled':'submitted';
  var list=gateHistLoad();
  list.unshift(rec);
  if(list.length>GATE_HIST_MAX) list.length=GATE_HIST_MAX;
  gateHistSave(list);
  gateHistRender();
}
function gateHistRender(){
  var host=gateHistHost(true);
  if(!host) return;
  var list=gateHistLoad();
  if(!list.length){
    host.setAttribute('data-empty','1');
    host.innerHTML='';
    return;
  }
  host.removeAttribute('data-empty');
  /* 重建前记住哪些记录是展开的：railSync 每次都会重画这里，不恢复的话用户点开就被冲掉 */
  var openKeys={};
  var oldOpen=host.querySelectorAll('details.gh-item[open]');
  for(var k=0;k<oldOpen.length;k++){
    var ot=oldOpen[k].querySelector('.gh-t'), oa=oldOpen[k].querySelector('.gh-at');
    openKeys[(ot?ot.textContent:'')+'|'+(oa?oa.textContent:'')]=1;
  }
  var h='<div class="gh-head">本轮闸门记录<b>'+list.length+'</b></div>';
  for(var i=0;i<list.length;i++){
    var r=list[i]||{};
    h+='<details class="gh-item"><summary>'+
      '<i class="gh-dot '+(r.status==='cancelled'?'off':'on')+'"></i>'+
      '<span class="gh-t">'+esc(r.title||'人工确认')+'</span>'+
      '<span class="gh-at">'+esc(gateHistTime(r.at))+'</span></summary>'+
      '<div class="gh-body">';
    var items=r.items||[];
    if(!items.length) h+='<p>这一张没有可记录的字段。</p>';
    for(var j=0;j<items.length;j++){
      h+='<p><b>'+esc(items[j].label||'')+'</b>'+esc(items[j].value||'（未填）')+'</p>';
    }
    if(r.note) h+='<p class="gh-note">'+esc(r.note)+'</p>';
    h+='</div></details>';
  }
  host.innerHTML=h;
  /* 恢复展开状态 */
  var items2=host.querySelectorAll('details.gh-item');
  for(var k2=0;k2<items2.length;k2++){
    var nt=items2[k2].querySelector('.gh-t'), na=items2[k2].querySelector('.gh-at');
    if(openKeys[(nt?nt.textContent:'')+'|'+(na?na.textContent:'')]) items2[k2].setAttribute('open','');
  }
}

/** 「下一步」按钮：把一句话塞进输入框，走与手打完全同一条发送口 */
export function sendQuick(text){
  var v=String(text||'').replace(/^\s+|\s+$/g,'');
  if(!v) return;
  var ta=$('work-input');
  if(!ta) return;
  ta.value=v;
  ta.style.height='auto';
  sendInWork();
}

/** 给 Vue 外壳用的：右栏对账一次（绑定 + 产物清单 + 闸门记录） */
function railSync(){ ensureRailExtraStyle(); railBind(); railArtSync(); gateHistRender(); }

/**
 * 补齐工作台的「视图级骨架」：顶部六步进度条 + 输入框上方那条附件条（2026-10-12）。
 *
 * 为什么会缺：#view-work 的模板里，进度条 #w-steps 是个**空 div**，附件条
 * #attach-strip-work **根本不在模板里** —— 两块都只有 startWork() 现场画得出来
 * （renderSteps / attachBeginProblem）。而刷新、从别的视图点回工作台、从沙箱返回后
 * 组件重建，走的都是 workSessionResume()，它只贴对话快照就 go('work')，于是这两块
 * 永远缺席：顶上一片空、布局豁一块，用户会当成「样式丢了」。
 * （2026-10-12 实测：那份 67K 原型 CSS 刷新前后逐字节一致 —— 丢的自始至终是这两块
 *  DOM，不是样式表。）
 *
 * 所以把「进工作台要补的骨架」收成这一个幂等函数，由 workSessionResume 每次调用：
 *   · 进度条按当前 curStep 重画（调用方已把它同步成这条任务记下的第几步）——
 *     换任务时它跟着换，不再是上一条任务的残留；
 *   · 附件条按当前暂存清单重画：没有待上传的文件时它就是空节点，与 startWork 同口径
 *     （刷新后暂存区本来就是空的 —— 那些文件早已在会话里，不是被删了）。
 */
/** 只补骨架（进度条 + 附件条）—— 换台首帧用，不做右栏对账（2026-10-23） */
function workChromeSkeleton(){
  renderSteps(Math.max(0,Math.min(STEPS.length-1,runtime.curStep)));
  attachStripRender('work');
}

function workChromeSync(){
  workChromeSkeleton();
  railSync();
}

/* bridge 里手写的函数默认「既不挂 window 也不 export」—— 它们只服务 core 内部。
   下面这几个是给 Vue 外壳用的：外壳要贴回一条任务、要拿当前对话区容器去存取快照，
   不该再手写一套 DOM 恢复逻辑（那会和这里的容器分桶规则打架）。 */
export { workSessionResume, workHostEl, workMountedId, workSessionDrop, workChromeSync, railSync }
