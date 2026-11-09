/* eslint-disable */
// @ts-nocheck
/* 人在环闸门：卡片渲染、取值、提交与轮询。 */
import { IC_WARN } from '../data/ui'
import { getAnalysisHooks } from '../hooks'
import { esc, toast } from '../shared/dom'
import { runtime } from '../shared/state'
import { scrollBottomIfStick } from './analysis'
import { gateHistPush, railExpand, railGateBadge, railGateDecide, railGateHost, railTabSoft } from './rail'
import { renderSteps } from './state'

/*
   闸门卡片
/** 字段初始值 → 文本 */
export function gateInitText(f){
  var v=f&&f.initialValue;
  if(v===undefined||v===null) return '';
  if(Array.isArray(v)) return '';
  return String(v);
}

/** 这个选项是不是初始选中的（多选看数组，单选看相等） */
export function gateInitChecked(f,option){
  var v=f&&f.initialValue;
  if(Array.isArray(v)) for(var i=0;i<v.length;i++) if(String(v[i])===String(option)) return true;
  return v!==undefined&&v!==null&&String(v)===String(option);
}

/**
 * 一个字段的 HTML。所有控件都带 data-key，提交时按它取值。
 * ⚠ 本函数整段位于生成器的**模板字符串**里：注释与字符串里一律不能出现反引号，
 *   否则模板串会被提前截断（写这段时踩过一次）。
 */
export function gateFieldHTML(f,gateId){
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
export function gateCardHTML(g){
  if(g.planApproval){
    return '<div class="gate-card" data-plan-approval data-gate="'+esc(g.interruptId)+'">'+
      '<div class="gate-t"><i aria-hidden="true"></i>'+esc(g.title)+'</div>'+
      '<p class="gate-m">'+esc(g.message)+'</p>'+
      '<div class="gate-acts">'+
        '<button type="button" class="abtn gh" data-act="reject">拒绝</button>'+
        '<button type="button" class="abtn pri" data-act="approve">'+esc(g.submitLabel)+'</button>'+
      '</div>'+
      '<p class="gate-note" aria-live="polite">智能体正在等你确认</p>'+
    '</div>';
  }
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
export function gateReadValues(card){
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
export function gateMissing(card){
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
export function gateSticky(card){
  return card.getAttribute('data-busy')==='1'||card.classList.contains('fail');
}

/**
 * 把一张卡从右栏**整块**摘掉（连 `.rail-gate-card` 外壳一起）。
 * 只 remove 内层 `.gate-card` 会留下一串空壳：右栏越换越多、徽标数跟着虚高。
 */
export function dropGateCard(card){
  var wrap=(card&&card.closest)?card.closest('.rail-gate-card'):null;
  if(card.hasAttribute('data-plan-approval') && card.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches){
    card.setAttribute('data-gate-leaving','');
    card.inert=true;
    var el=wrap||card;
    var remove=function(){ el.remove(); railGateBadge(); };
    el.animate([{opacity:1,transform:'translateY(0)'},{opacity:0,transform:'translateY(-4px)'}],{duration:140,easing:'ease-in',fill:'forwards'}).finished.then(remove,remove);
    return;
  }
  (wrap||card).remove();
}

/** 提交/取消已经发出去了、还没回执：按钮禁用 + 如实说明在等后端 */
export function gateBusy(card,note){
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
export function gateSettle(card,p,okNote){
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
export function gateFail(card,reason){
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
export function railGateReopen(card){
  var wrap=(card&&card.closest)?card.closest('.rail-gate-card'):null;
  if(wrap) wrap.classList.remove('decided');
  railGateBadge();
}

/** 提交/取消后把卡片定格：留在右栏当记录，不再被轮询重画 */
export function gateFreeze(card,note){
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
export function paintGateOpts(card,key){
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
export function gateGroupPick(card,key){
  var group=card.querySelectorAll('input[data-key="'+key+'"]');
  for(var i=0;i<group.length;i++){
    if(group[i].type==='radio'&&group[i].checked) return group[i].value;
  }
  return '';
}

/** other-text 的文本框跟着「其他」这一项启用 / 禁用（选中即聚焦，省一次点击） */
export function paintGateOther(card,key){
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

export function bindGateCard(card,g,H){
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
    if(g.planApproval && (act==='approve'||act==='reject')){
      if(card.getAttribute('data-busy')==='1' || card.getAttribute('data-locked')==='1') return;
      var approved=act==='approve';
      gateBusy(card,'正在提交审批');
      gateSettle(card,H.gateSubmit({approved:approved}),approved?'已批准，智能体继续处理':'已拒绝，等待智能体回应');
      return;
    }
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
 * 中断 id 的两个写法归一：SSE 卡上是「replyId:toolCallId」（复合 id），转录重建
 * 拿不到 replyId 时退化成裸 toolCallId —— 同一次挂起必须判成同一张卡。否则提交后
 * 守望层重建出来的那张 id 对不上，会把定格的旧卡顶掉、再画一张新卡
 * （用户报的「提交完又弹一次」就是这个）。
 */
export function gateInterruptKey(id){
  var s=String(id||'').trim(), i=s.indexOf(':');
  return i>0?s.slice(i+1):s;
}

/**
 * 对账式挂闸门：每 700ms 看一眼「这条气泡所属的那次 run 有没有挂起的闸门」。
 * 有就画卡（已画过同一张就跳过），没有就把还没提交过的卡片收掉。
 *
 * 2026-10-12 改道：卡片落到**右栏闸门区**（railGateHost()），对话流里不再出现。
 * 右栏不在（单跑原型 / 脚本，没有 Vue 外壳）时回退老路径 —— 挂进等待气泡。
 */
export function syncGate(host,H){
  var rail=railGateHost();
  /* 全局 tick 用 host=null 调进来（右栏才是常驻宿主）。不在工作台视图时右栏为 null，
     早先直接 (rail||host).querySelector 会抛 TypeError，把整条重绘链打断。 */
  if(!rail&&!host) return;
  var box=(rail||host).querySelector('.gate-card:not([data-gate-leaving])');
  var g=H.gate?H.gate():null;
  /* 「是不是同一张卡」不能只看 data-gate：重建路径可能拿不到中断 id（空串），
     两张空 id 的卡会被判成同一张，新闸门就再也画不出来。id 为空一律算不同。
     非空时按裸 toolCallId 比 —— 复合 id 与裸 id 指同一次挂起（见 gateInterruptKey）。 */
  var same=!!(box&&g&&g.interruptId&&gateInterruptKey(box.getAttribute('data-gate'))===gateInterruptKey(g.interruptId));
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
export var gateTick=null;

export function ensureGateTick(){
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
export function syncSteps(){
  var H=getAnalysisHooks();
  if(!H||!H.step) return;
  var n=Number(H.step())||0;
  if(n>runtime.curStep) renderSteps(n);
}
