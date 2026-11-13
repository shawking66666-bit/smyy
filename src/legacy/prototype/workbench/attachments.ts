/* eslint-disable */
// @ts-nocheck
/* 附件与题目文件：选择、暂存、上传与移除。 */
import { IC_OK, IC_WARN } from '../data/ui'
import { getAnalysisHooks } from '../hooks'
import { $, esc, toast } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { analysisBoot } from './analysis'
import { pushMsg } from './chat'
import { mkey, scrollBottom } from './state'
import { fetchAttachmentMaxBytes } from '@/api/attachment'
import { currentId } from '@/stores/tasks'
import { taskScope } from '@/stores/taskScope'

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

/** 附件条的挂载点：composer 内部、textarea 之后、工具条之前 */
export function attachStripEl(scope,create){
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
export function attachBindKeys(scope){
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
export function attachStripSig(list,bad){
  var s='';
  for(var i=0;i<list.length;i++){
    var st=list[i].uploaded?'1':(list[i].uploading?'u':'0');
    s+=list[i].key+'|'+st+';';
  }
  for(var k=0;k<(bad||[]).length;k++) s+='!'+bad[k].key+';';
  return s;
}

/** 点一下 chip 选中（蓝框），再按退格/删除就删它；点第二条时取消前一条 */
export function attachChipTap(chip,ev){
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
export function attachStripRender(scope){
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
export var attachSeen={};

/** 对账：真的传上去了才吭声，一次只吭一声 */
export function attachNoteSync(scope,list){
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
export function attachStripSync(scope){
  var H=getAnalysisHooks();
  var list=(H&&H.heldList)?(H.heldList(scope)||[]):[];
  var bad=(H&&H.rejectedList)?(H.rejectedList(scope)||[]):[];
  var el=attachStripEl(scope,false);
  if(!el){ if(list.length||bad.length) attachStripRender(scope); }
  else if(el.getAttribute('data-sig')!==attachStripSig(list,bad)) attachStripRender(scope);
  attachNoteSync(scope,list);
}

/** 按 key 移除一个附件：按钮点、键盘删都走这条 */
export function attachRemoveKey(scope,key){
  var H=getAnalysisHooks();
  if(!H||!H.removeHeld||!key) return;
  attachSeen[scope]=null;   /* 主动撤掉的不该触发「已上传」提示 */
  var after=function(){ attachStripRender(scope); };
  var p=H.removeHeld(scope,key);
  if(p&&p.then) p.then(after,after); else after();
}

/** 附件条上的「移除」：没通过的只撤提醒；待上传的直接丢，已上传的连会话里的文件一起删 */
export function attachStripRemove(btn){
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
export function attachBeginProblem(){
  var H=getAnalysisHooks();
  if(H&&H.beginProblem) H.beginProblem();
  attachSeen.home=null;
  attachSeen.work=null;
  attachStripRender('home');
  attachStripRender('work');
}

/** 题目文件的显示名（去掉扩展名）—— 只传了题目文件时，用它当工作台标题 */
export function attachProblemTitle(scope){
  var H=getAnalysisHooks();
  if(!H||!H.problemTitle) return '';
  return H.problemTitle(scope)||'';
}

/** 这个入口有没有题目文件（决定「开始演易」放不放行、题面从哪来）*/
export function attachHasProblem(scope){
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
export async function attachPick(scope,files,names,kind){
  var H=getAnalysisHooks();
  if(!H||!H.holdFiles){ toast('当前环境没有接入附件通道，文件不会被上传'); return; }
  const selectedFiles = Array.from(files);
  const view = state.view;
  const taskId = currentId.value;
  const account = taskScope.value?.key;
  const maxBytes = await fetchAttachmentMaxBytes();
  if (state.view !== view || currentId.value !== taskId || taskScope.value?.key !== account) return;
  kind=kind||'data';
  var r=H.holdFiles(scope,selectedFiles,kind,maxBytes)||{accepted:0,rejected:[]};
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
export function attachLateList(){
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
export function attachLateNotice(){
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
export function attachRerun(btn){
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
