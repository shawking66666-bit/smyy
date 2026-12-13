/* eslint-disable */
// @ts-nocheck
/* 工作台右栏：闸门 / 产物 / 演示 tab、尺寸与闸门记录。 */
import { IC_WARN, STEPS } from '../data/ui'
import { $, esc, toast } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { attachStripRender } from './attachments'
import { animRailBadge } from './channels'
import { sendInWork } from './chat'
import { gateInterruptKey, gateReadValues } from './gates'
import { workHostEl, workKey } from './session'
import { renderSteps } from './state'

/* ── 工作台右栏：闸门 + 产物（2026-10-12 新增，用户定版）────────────────────
   版式：**左对话 / 右（闸门 + 产物）**。两条人工决策链路都改道到这里 ——
   原型流程闸门（pushFlowGate → railGateOpen）与平台 HITL 闸门（syncGate →
   railGateHost）。对话流里从此不再出现闸门卡片；用户选择/跳过后仍会留一条
   用户消息，所以对话的叙事没有断。

   四个必须守住的点：
     · 右栏不在时等待右栏挂载，闸门不回退到对话区；
     · 闸门区**按任务**：DOM 是真相，只在换任务时用任务仓里的快照铺回来
       （RAIL_GATE_TASK 记住当前贴的是哪条，避免同一条任务被旧快照覆盖）；
     · 产物清单靠**对账**重画（签名变了才动 innerHTML）—— 每 1.5 秒重写
       会把用户的点击打断；
     · 一律不写内联 onclick：本块是模板字符串，引号会在生成期被解义。 */
export var RAIL_GATE_TASK='';

export var RAIL_ART_SIG=null;

export var RAIL_PIN=0;

/** 当前任务的右栏闸门容器；不在工作台视图 / 右栏不在时返回 null */
export function railGateHost(){
  if(typeof state==='undefined'||!state||state.view!=='work') return null;
  return $('rail-gate-list')||null;
}

/** 闸门待办数：没定格的卡片才计数（同一张画两次也只算一张） */
export function railGateBadge(){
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

/** 把一个闸门节点画进右栏；右栏不在时不写入对话 */
export function railGateOpen(node,gate){
  var list=railGateHost();
  if(!list) return;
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
export function railGateDecide(key,card){
  var el=card||(key?$('gate-'+key):null);
  if(!el||!el.closest) return;
  var wrap=el.closest('.rail-gate-card');
  if(wrap) wrap.classList.add('decided');
  railGateBadge();
}

/** 开新题：右栏的旧闸门不能留着（那是上一条任务的） */
export function railGateReset(){
  RAIL_GATE_TASK='';
  var list=$('rail-gate-list');
  if(list) list.innerHTML='';
  railGateBadge();
  /* 记录按任务分键，换了任务就换一份 —— 这里重画一次，旧题那几条自然不出现 */
  gateHistRender();
}

/** 切任务时把这条任务的闸门区贴回来；同一条任务不动 DOM（它才是真相） */
export function railGateLoad(taskId,html){
  var list=$('rail-gate-list');
  if(!list) return;
  var id=taskId||'';
  if(RAIL_GATE_TASK===id) return;
  RAIL_GATE_TASK=id;
  list.innerHTML=html||'';
  // HTML 快照没有平台卡片的提交监听，活卡由 syncGate 根据当前中断重建。
  list.querySelectorAll('.gate-card[data-gate]').forEach(function(card){
    (card.closest('.rail-gate-card')||card).remove();
  });
  railGateBadge();
  /* 卡片是从快照贴回来的，闸门记录得按当前任务重读一次 */
  gateHistRender();
}

/* ── 右栏 tab ──────────────────────────────────────────────────────────── */
export function railTabSet(name){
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
export function railTab(name){ RAIL_PIN=Date.now()+8000; railTabSet(name); }

/** 系统自动切（来了闸门 / 打开了产物）：保护期内不动用户的视角 */
export function railTabSoft(name){ if(Date.now()<RAIL_PIN) return; railTabSet(name); }

/** 闸门来了就把右栏展开 —— 收着的时候卡片等于没画，用户根本看不到 */
export function railExpand(){
  var w=$('wrail');
  if(!w||!w.classList.contains('min')) return;
  w.classList.remove('min');
  var b=$('rail-min');
  if(b) b.textContent='›';
}

export function railToggle(){
  var w=$('wrail'); if(!w) return;
  w.classList.toggle('min');
  var b=$('rail-min');
  if(b) b.textContent=w.classList.contains('min')?'‹':'›';
}

export function railBind(){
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
export function railResizeBind(){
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
/** 产物预览盖住清单 —— 原型那三个抽屉函数里被加了钩子调这里 */
export function railArtView(on){
  var p=$('rail-pane-art'); if(!p) return;
  p.classList.toggle('preview',!!on);
  if(on) railTabSoft('art');
}

export function railArtBadge(n){
  var b=$('rail-art-badge');
  if(b){ b.textContent=n?String(n):''; b.style.display=n?'':'none'; }
}

export function bindRailArtRows(){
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
export function railArtSync(){
  railBind();
  var box=$('rail-art-list'); if(!box) return;
  var host=workHostEl();
  var cards=host?host.querySelectorAll('.arts .acard'):[];
  var mainHost=railArtHost(false);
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
  sig=(mainHost?'m:':'l:')+sig;
  if(sig!==RAIL_ART_SIG){
    RAIL_ART_SIG=sig;
    var h='';
    if(!items.length){
      h=mainHost?'':'<p class="ra-empty">还没有产物。分析 / 动画 / 代码跑完后，产物会列在这里，点一下就打开。</p>';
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
  var mainCount=mainHost?mainHost.querySelectorAll('.art-item').length:0;
  railArtBadge(mainCount||items.length);
}

export var RAIL_EXTRA_CSS = [
  /* 2026-11-10：记录区改为「默认折叠」——头部一行即开关，展开后限高内部滚动。
     早先整块 max-height:46%，记录一多就吃掉小半个右栏，新闸门卡片被挤得没法看。 */
  '#rail-gate-hist{flex:0 0 auto;padding:0 12px 8px;background:var(--bg,#f3fafa)}',
  '#rail-gate-hist[data-empty="1"]{display:none}',
  '.gh-head{display:flex;align-items:center;gap:6px;width:100%;padding:7px 2px;border:0;background:transparent;text-align:left;font-family:inherit;color:#57727c;font-size:12px;font-weight:600;cursor:pointer}',
  '.gh-head:hover{color:#0b6e68}',
  '.gh-head b{padding:0 6px;border-radius:999px;background:#eef6f5;color:#0b6e68;font-size:11px;font-weight:600;line-height:16px}',
  '.gh-chev{flex:0 0 auto;margin-left:auto;width:7px;height:7px;border-right:2px solid #9ab4b8;border-bottom:2px solid #9ab4b8;transform:rotate(45deg);transition:transform .18s}',
  '#rail-gate-hist:not([data-fold="1"]) .gh-chev{transform:rotate(225deg)}',
  '.gh-list{max-height:34vh;overflow-y:auto;padding-right:2px}',
  '#rail-gate-hist[data-fold="1"] .gh-list{display:none}',
  '.gh-item{border:1px solid #e2eeee;border-radius:9px;background:#fff;margin-bottom:5px;overflow:hidden}',
  '.gh-item>summary{display:flex;align-items:center;gap:7px;padding:6px 9px;cursor:pointer;list-style:none;font-size:12.5px;color:#123039}',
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

export function ensureRailExtraStyle(){
  if(typeof document==='undefined') return;
  if(document.getElementById('smyy-rail-extra')) return;
  var el=document.createElement('style');
  el.id='smyy-rail-extra';
  el.textContent=RAIL_EXTRA_CSS;
  document.head.appendChild(el);
}

/** 右栏「产物」面板里装产物卡的宿主（懒建，插在旧清单前面） */
export function railArtHost(create){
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
export function railArtCount(box){
  var host=box||railArtHost(false);
  if(!host) return;
  // 错误态隐藏卡片但保留最后成功的清单计数，徽标不能把它改成零。
  var count=host.querySelector('.art-count');
  railArtBadge(count?parseInt(count.textContent,10):host.querySelectorAll('.art-item').length);
}

export function railTabBadgeRefresh(){ railArtCount(null); }

export var GATE_HIST_MAX=40;

export function gateHistKey(){
  var k=workKey();
  return k?('smyy.gate_hist.'+k):'';
}

export function gateHistLoad(){
  var key=gateHistKey();
  if(!key||typeof localStorage==='undefined') return [];
  try{
    var raw=localStorage.getItem(key);
    if(!raw) return [];
    var list=JSON.parse(raw);
    return Array.isArray(list)?list:[];
  }catch(e){ return []; }
}

export function gateHistSave(list){
  var key=gateHistKey();
  if(!key||typeof localStorage==='undefined') return;
  try{ localStorage.setItem(key,JSON.stringify(list||[])); }catch(e){ /* 隐私模式：只活本次会话 */ }
}

export function gateHistHost(create){
  ensureRailExtraStyle();
  var pane=$('rail-pane-gate'); if(!pane) return null;
  var el=$('rail-gate-hist');
  if(el) return el;
  if(!create) return null;
  el=document.createElement('div');
  el.id='rail-gate-hist';
  el.setAttribute('data-empty','1');
  /* 默认收起：只露「本轮闸门记录 N」一行，新闸门卡片不被记录挤（2026-11-10） */
  el.setAttribute('data-fold','1');
  pane.appendChild(el);
  return el;
}

export function gateHistTime(ts){
  var d=new Date(ts||Date.now());
  function p(n){ return (n<10?'0':'')+n; }
  return p(d.getHours())+':'+p(d.getMinutes());
}

/** 从定格的卡片上把「问了什么 + 选了什么」抄下来 */
export function gateCardRecord(card,note){
  var title='人工确认';
  var t=card.querySelector('.gate-t');
  if(t) title=(t.textContent||'').replace(/^\s+|\s+$/g,'')||title;
  if(card.hasAttribute&&card.hasAttribute('data-plan-approval')){
    var msgEl=card.querySelector('.gate-m');
    var summary=msgEl?(msgEl.textContent||'').replace(/^\s+|\s+$/g,''):'';
    var rejected=note&&(note.indexOf('已拒绝')===0||note.indexOf('已取消')===0);
    var items=[];
    if(summary) items.push({label:'执行计划',value:summary});
    items.push({label:'审批结果',value:rejected?'已拒绝':'已批准'});
    var recPlan={title:title,items:items,note:note||''};
    var rawPlanGate=card.getAttribute?card.getAttribute('data-gate'):'';
    var planKey=rawPlanGate?gateInterruptKey(rawPlanGate):'';
    if(planKey) recPlan.gateKey=planKey;
    return recPlan;
  }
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
  var rec={title:title,items:items,note:note||''};
  var rawGate=card.getAttribute?card.getAttribute('data-gate'):'';
  var gateKey=rawGate?gateInterruptKey(rawGate):'';
  if(gateKey) rec.gateKey=gateKey;
  return rec;
}

export function gateHistPush(card,note){
  if(!card) return;
  var rec=gateCardRecord(card,note);
  rec.at=Date.now();
  rec.status=(note&&(note.indexOf('已取消')===0||note.indexOf('已拒绝')===0))?'cancelled':'submitted';
  var list=gateHistLoad();
  if(rec.gateKey){
    list=list.filter(function(item){ return !(item&&item.gateKey===rec.gateKey); });
  }
  list.unshift(rec);
  if(list.length>GATE_HIST_MAX) list.length=GATE_HIST_MAX;
  gateHistSave(list);
  gateHistRender();
}

export function gateHistRender(){
  var host=gateHistHost(true);
  if(!host) return;
  var list=gateHistLoad();
  if(!list.length){
    host.setAttribute('data-empty','1');
    host.removeAttribute('data-sig');
    host.innerHTML='';
    return;
  }
  host.removeAttribute('data-empty');
  /* 折叠状态记在容器上（不进 localStorage）：重画不丢，换会话自然回到默认收起 */
  var fold=host.getAttribute('data-fold')!=='0';
  var key=gateHistKey();
  var sig=JSON.stringify({key:key,fold:fold,list:list});
  if(host.getAttribute('data-sig')===sig&&host.querySelector('.gh-list')) return;
  var prevKey=host.getAttribute('data-hist-key')||'';
  var oldList=host.querySelector('.gh-list');
  var prevScrollTop=(oldList&&prevKey===key)?oldList.scrollTop:0;
  /* 重建前记住哪些记录是展开的：railSync 每次都会重画这里，不恢复的话用户点开就被冲掉 */
  var openKeys={};
  var oldOpen=host.querySelectorAll('details.gh-item[open]');
  for(var k=0;k<oldOpen.length;k++){
    var ot=oldOpen[k].querySelector('.gh-t'), oa=oldOpen[k].querySelector('.gh-at');
    openKeys[(ot?ot.textContent:'')+'|'+(oa?oa.textContent:'')]=1;
  }
  /* 头部即折叠开关（不写内联 onclick，引号会在生成期被解义）：收起时只占这一行 */
  var h='<button type="button" class="gh-head" aria-expanded="'+(fold?'false':'true')+'" title="'+(fold?'展开闸门记录':'收起闸门记录')+'">'+
    '本轮闸门记录<b>'+list.length+'</b><i class="gh-chev" aria-hidden="true"></i></button><div class="gh-list">';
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
  h+='</div>';
  host.innerHTML=h;
  host.setAttribute('data-sig',sig);
  host.setAttribute('data-hist-key',key);
  var head=host.querySelector('.gh-head');
  if(head){
    head.addEventListener('click',function(){
      host.setAttribute('data-fold',host.getAttribute('data-fold')==='0'?'1':'0');
      gateHistRender();
    });
  }
  /* 恢复展开状态 */
  var items2=host.querySelectorAll('details.gh-item');
  for(var k2=0;k2<items2.length;k2++){
    var nt=items2[k2].querySelector('.gh-t'), na=items2[k2].querySelector('.gh-at');
    if(openKeys[(nt?nt.textContent:'')+'|'+(na?na.textContent:'')]) items2[k2].setAttribute('open','');
  }
  var newList=host.querySelector('.gh-list');
  if(newList&&prevScrollTop>0) newList.scrollTop=prevScrollTop;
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
export function railSync(){ ensureRailExtraStyle(); railBind(); railArtSync(); gateHistRender(); }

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
export function workChromeSkeleton(){
  renderSteps(Math.max(0,Math.min(STEPS.length-1,runtime.curStep)));
  attachStripRender('work');
}

export function workChromeSync(){
  workChromeSkeleton();
  railSync();
}
