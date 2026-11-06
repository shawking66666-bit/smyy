/* eslint-disable */
// @ts-nocheck
/* 首页：轮播 / 筛选 / 全部赛题 / 题库接管。 */
import { state } from './shared/state'
import { $, esc, fmt } from './shared/dom'
import { PROBLEMS, BASE_PROBLEMS, SAMPLES } from './data/problems'
import { COVER_ICON } from './data/ui'
import { hasPublishedCase } from '@/stores/outsourcedCases'
/* 案例编号漂移的别名表与案例管理页共用一份（权威定义在 utils/caseCover.ts）：
   两处各写一份时，一边加了别名另一边不知道，就会出现「首页有图、管理页无图」。 */
import { CASE_COVER_ALIAS, staticCaseCover } from '@/utils/caseCover'

export let CATS = ['全部','国赛本科','国赛专科','美赛MCM','美赛ICM'];

export let TYPES = ['全部','机理建模','优化决策','数据分析','组合优化','搜索仿真','评价预测'];

export let YEARS = ['全部','2026'];

function caseLevelOf(category){
  if(category==='国赛专科') return '高职';
  if(category==='美赛MCM'||category==='美赛ICM') return '本科';
  return '本科';
}

/** 标签不再是手填项：由 年份 + 赛别 + 题号 自动拼（与存量 '2026国赛C题' 同形）。 */
function caseTagOf(c){
  if(c.tag) return c.tag;
  var prefix=c.category ? (c.category.indexOf('美赛')===0 ? '美赛' : (c.category.indexOf('国赛')===0 ? '国赛' : c.category)) : '';
  return (c.year||'')+prefix+(c.problemCode? c.problemCode+'题' : '');
}

function rebuildTaxonomy(){
  var cats=['全部'], types=['全部'], years=['全部'];
  PROBLEMS.forEach(function(p){
    if(p.cat && cats.indexOf(p.cat)<0) cats.push(p.cat);
    if(p.type && types.indexOf(p.type)<0) types.push(p.type);
    if(p.year && years.indexOf(p.year)<0) years.push(p.year);
  });
  years=['全部'].concat(years.slice(1).sort(function(a,b){ return String(b).localeCompare(String(a)); }));
  CATS=cats; TYPES=types; YEARS=years;
  if(state.cat!=='全部' && cats.indexOf(state.cat)<0) state.cat='全部';
  if(state.type!=='全部' && types.indexOf(state.type)<0) state.type='全部';
  if(state.year!=='全部' && years.indexOf(state.year)<0) state.year='全部';
}

/**
 * 题库别名：**编号漂移时仍能拿到内置静态资产**（封面图 / 难度 / 浏览量 / 标签 / 演示标记）。
 *
 * 内置题库按 `id` 绑定这些字段，一旦库里的 protoId 对不上，整条资产的引用就落空，
 * 卡片只剩一个内联 SVG 占位图标 —— 2026-10-26 的「与星共舞（DWTS）没有预览图」就是这么来的：
 * 它是 2026 美赛 C 题，题库里对应 p8「舞动明星的数据洞察」，但提交时被分配成 p12、p8 空着。
 *
 * 键可以是 protoId，也可以是库里的 slug。**只影响资产回填，不改变案例编号**：
 * `Object.assign` 之后 `id` 仍会被 `c.protoId` 覆盖，链接和详情页口径不变。
 * 编号归位（p12→p8）之后这些别名会自然闲置，无需删。
 */
export const CASE_ALIAS = CASE_COVER_ALIAS;

/** 按「编号 → slug → 标题」三级查找内置题库条目，兜住编号漂移。 */
function resolveBaseProblem(c, builtin){
  var hit = builtin[c.protoId];
  if(hit) return hit;
  var aliasId = CASE_ALIAS[c.protoId] || CASE_ALIAS[c.slug] || '';
  if(aliasId && builtin[aliasId]) return builtin[aliasId];
  /* 标题完全一致也算命中：管理员改了编号但没改题目名时，资产照样能对上 */
  for(var i=0;i<BASE_PROBLEMS.length;i++){
    if(BASE_PROBLEMS[i].title === c.title) return BASE_PROBLEMS[i];
  }
  return {};
}

/**
 * 用后端案例列表重写首页题库。
 * @param {Array} items 后端 /api/tjdc/cases 的 items
 * @returns {boolean} 是否接管成功（列表为空时保持内置题库，后端挂了仍能演示）
 */
export function applyCaseLibrary(items){
  if(!Array.isArray(items) || !items.length) return false;
  var builtin={};
  BASE_PROBLEMS.forEach(function(p){ builtin[p.id]=p; });
  var list=items.map(function(c){
    var base=resolveBaseProblem(c, builtin);
    var tags=(base.tags && base.tags.length) ? base.tags : [c.category,c.problemType].filter(Boolean);
    /* 封面候选顺序（2026-10-26 定）：
       1) 库里的 coverImage —— 管理员在案例管理里上传或生成的，落盘在 <protoId>/cover/；
       2) 案例目录里的静态封面 /cases/<protoId>/cover/cover.jpg —— 图跟着案例走，随前端一起发布，
          不需要后端参与，也不会像老接口那样 404。
       内置题库里原来那条 `/covers/<slug>-cover.png` 已删除：那个接口从来没实现过，全是死链。 */
    var libCover=c.coverImage||'';
    /* 静态封面统一交给 utils/caseCover 算：它按「编号 → slug → 别名」定位，还负责按
       部署路径（BASE_URL）拼出可用 URL。案例管理页用的是同一个函数，两边不会再错位。 */
    var staticCover=staticCaseCover(c.protoId, c.slug)||base.coverFallback||'';
    return Object.assign({}, base, {
      id:c.protoId,
      title:c.title||base.title||c.protoId,
      tag:caseTagOf(c),
      cat:c.category||base.cat||'',
      year:c.year||base.year||'',
      type:c.problemType||base.type||'',
      level:base.level||caseLevelOf(c.category),
      /* 简介以库为准：这是管理员在「提交案例」里填的那句，首页每张卡片都显示。
         之前库里 summary 全是 NULL（表单没这个字段），所以只能靠 base.desc 兜底。 */
      desc:c.summary||base.desc||'',
      tags:tags,
      /* 浏览次数只认真实访问（后端 view_count）：2026-11-03 之前这里用内置题库的静态值，
         新库上线后那些 5000+ 的数字既是假的、也永远不会变。为 0 时卡片显示「新收录案例」。 */
      views:Number(c.viewCount||0),
      diff:base.diff||'',
      team:base.team||'3 人',
      pinned:!!c.pinned,
      cover:base.cover||'chart',
      /* 库封面优先；没有就落到案例目录里的静态图。两者的差别只在「谁覆盖谁」，
         `pcardHTML` 会先试 coverImage、失败再换 coverFallback，所以两个字段都填上同一张也无妨。 */
      coverImage:libCover||staticCover,
      coverFallback:staticCover||libCover,
      demo:base.demo
    });
  });
  PROBLEMS.length=0;
  for(var i=0;i<list.length;i++) PROBLEMS.push(list[i]);
  rebuildTaxonomy();
  renderFilters(); renderCarousel(); renderGrid(); startCarousel();
  return true;
}

/**
 * 浏览次数回写首页题库（2026-11-03）。
 *
 * <p>详情页计数成功（或失败退化为本地 +1）后调这里，把新值写回 {@code PROBLEMS}，
 * 回到首页重渲染时卡片上的「N 次浏览」就是刚更新过的数字，不用整页刷新。</p>
 *
 * @param {string} id 题库 id（即 protoId）
 * @param {number|string} views 新的浏览次数
 */
export function setProblemViews(id, views){
  var n=Number(views)||0;
  for(var i=0;i<PROBLEMS.length;i++){
    if(PROBLEMS[i].id===id){ PROBLEMS[i].views=n; return; }
  }
}

/* ================= 首页：轮播 ================= */
/**
 * 卡片封面。
 *
 * 候选顺序由 `applyCaseLibrary` 算好：
 *   1) 库里的 `coverImage`（管理员上传 / 生图模型生成，落 `<protoId>/cover/`）；
 *   2) 案例目录里的静态封面 `/cases/<protoId>/cover/cover.jpg`（图随案例走，11 张都在）。
 * 两者都没有才落到内联 SVG 图标 —— 不这么兜的话，任何一张缺失就是碎图。
 *
 * ⚠ 历史的 `/covers/<slug>-cover.png` 从未实现（`ProblemCoverController` 不存在，实测全 404），
 * 已从内置题库里彻底移除，不再作为候选项。
 */
export function pcardHTML(p){
  var cover;
  var src = p.coverImage || p.coverFallback;
  if(src){
    var spare = src === p.coverImage ? p.coverFallback : p.coverImage;
    /* 库封面还没传时（绝大多数案例如此），`coverImage` 和 `coverFallback` 指向同一张静态图，
       此时不该再挂一次同名请求：`this.onerror=null` 只挡递归，挡不住浏览器对同一个 URL 白重试一次。 */
    if(spare === src) spare = '';
    var onerr = spare
      ? ' onerror="this.onerror=null;this.src=\''+esc(spare)+'\'"'
      : ' onerror="this.style.display=\'none\'"';
    cover = '<img class="cover-image" src="'+esc(src)+'" alt="'+esc(p.title)
      +' 预览图" loading="lazy"'+onerr+'>';
  } else {
    cover = COVER_ICON[p.cover]||COVER_ICON.chart;
  }
  return '<button class="pcard" onclick="openDetail(\''+p.id+'\')">'+
    '<div class="cover">'+cover+'</div>'+
    '<span class="ptag">'+
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M20 6L9 17l-5-5"/></svg>'+
      esc(p.tag)+'</span>'+
    (hasPublishedCase(p.id)?'<span class="ptag" style="margin-left:6px;background:#FFF6DC;color:#B25E00">可进入演示</span>':'')+
    '<h3>'+esc(p.title)+'</h3>'+
    '<p>'+esc(p.desc)+'</p>'+
    '<div class="pfoot">'+
      '<span>'+(p.views?fmt(p.views)+' 次浏览':'新收录案例')+'</span>'+
      '<span class="go">查看<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></span>'+
    '</div>'+
  '</button>';
}

/* ---------- 首页 Hero 轮播：自动播放 + 按钮 / 圆点 / 鼠标拖拽 ---------- */
export let CAR =[];

export let carIdx =0, carPer=3, carMax=0, carStep=312, carTimer=null;

var carOffset=0, carDotIdx=0;

/**
 * 轮播只放**置顶**案例（2026-10-22 用户定版），与案例管理同源：
 * 管理员在案例管理里「置顶到轮播」了哪些，首页就放哪些 —— 不再自作主张
 * 拿前 5 条内置题库顶上（2026-11-06 用户定版「不要写死，与案例管理保持一致」）。
 * 一条都没置顶（或后端列表还没接管，内置题库没有 pinned 字段）时整块收起：
 * 案例管理里没有「精选」这个概念，首页也不该凭空编一个。
 */
export function renderCarousel(){
  var list=PROBLEMS.filter(function(p){return p.pinned});
  var box=document.querySelector('.hero-reco');
  if(box) box.style.display=list.length?'':'none';
  CAR=list;
  carMeasure();
  var tr=$('car-track');
  if(!tr) return;
  carOffset=CAR.length>carPer?carPer:0;
  carDotIdx=0;
  tr.innerHTML=carTrackCards().map(pcardHTML).join('');
  /* 窄屏补一次测量：第一次 carMeasure 时轨道还是空的，量不到卡宽。
     手机断点卡宽是 88vw（≈343），沿用桌面步长 312 会让 translateX 与真实
     卡距错位 31px/张 —— 越翻越偏、卡片右侧被视口切掉。
     ⚠ 只在窄屏做：网页端卡宽恒定 296（步长 312），多这一次测量与可能的
     轨道重排纯属多余，属于「改手机端动到了网页端」。 */
  if(isNarrowCarousel()){
    var per=(CAR.length>carPer)?carPer:0;
    carMeasure();
    var per2=(CAR.length>carPer)?carPer:0;
    if(per2!==per){
      carOffset=per2;
      tr.innerHTML=carTrackCards().map(pcardHTML).join('');
    }
  }
  carRender();
}

/**
 * 轨道卡片序列：只有「条数 > 每屏张数」才做无缝循环的首尾克隆。
 *
 * 之前 `CAR.slice(-carOffset)` 在 carOffset=0（置顶条数不满一屏）时等价于
 * `slice(0)`，会把整条列表再复制两遍 —— 置顶 1 条案例就被画成 3 张同样的卡
 * （2026-11-06 用户报「重复显示了3条」）。不满一屏直接原样渲染，不克隆；
 * 此时 carMax=0，箭头与自动播放本来就不会动，克隆毫无意义。
 */
function carTrackCards(){
  if(CAR.length<=carPer) return CAR.slice();
  return CAR.slice(-carOffset).concat(CAR, CAR.slice(0,carPer));
}

/** 与 mobile.scss 的主力断点一致：只有窄屏才需要按实测卡宽算步长 */
function isNarrowCarousel(){
  return !!(window.matchMedia && window.matchMedia('(max-width: 820px)').matches);
}

export function carMeasure(){
  var v=$('car-view'); if(!v) return;
  var w=v.clientWidth;
  if(!w||w<200) w=1176;                       /* 视图未渲染时给一个默认宽度 */
  /* 步长：网页端恒定 —— .pcard 296px + gap 16（prototype.scss），沿用原值 312，
     一行不动。只有窄屏才按实测卡宽算（手机断点卡宽是 88vw，写死 312 会错位）。
     ⚠ carStep 是模块级变量，从窄屏切回宽屏必须显式写回 312，否则会残留手机值。 */
  if(isNarrowCarousel()){
    var first=v.querySelector('.car-track .pcard');
    if(first){
      var cw=first.getBoundingClientRect().width;
      if(cw>40) carStep=Math.round(cw+16);
    }
  }else{
    carStep=312;
  }
  carPer=Math.max(1,Math.min(CAR.length,Math.floor((w+16)/carStep)));
  carMax=Math.max(0,CAR.length-carPer);
  if(CAR.length&&carIdx>=CAR.length) carIdx=0;
}

function carRenderPosition(position,animate){
  var tr=$('car-track'); if(!tr) return;
  if(animate===false) tr.style.transition='none';
  tr.style.transform='translateX('+(-position*carStep)+'px)';
  if(animate===false){ tr.offsetHeight; tr.style.removeProperty('transition'); }
}

function carRenderDots(){
  var d=$('car-dots'), h='', dotCount=carMax+1, active=dotCount?carDotIdx%dotCount:0;
  for(var i=0;i<dotCount;i++) h+='<i class="'+(i===active?'on':'')+'" onclick="carGo('+i+')"></i>';
  if(d) d.innerHTML=h;
}

export function carRender(animate){
  carRenderPosition(carOffset+carIdx,animate);
  carRenderDots();
  var pv=$('car-prev'), nx=$('car-next');
  if(pv) pv.disabled=false;
  if(nx) nx.disabled=false;
}

function carStepDot(steps){
  var dotCount=carMax+1;
  if(dotCount<=0||!steps) return;
  carDotIdx=(carDotIdx+steps%dotCount+dotCount)%dotCount;
  carRenderDots();
}

export function carGo(i){ carDotIdx=Math.max(0,Math.min(carMax,i)); carIdx=Math.max(0,Math.min(carMax,i)); carRender(); startCarousel(); }

export function carMove(d){
  if(CAR.length<=carPer) return;
  carStepDot(d);
  var raw=carIdx+d, tr=$('car-track');
  if(raw>=CAR.length){
    carIdx=0;
    carRenderPosition(carOffset+CAR.length);
    finishCarouselWrap(tr);
  }else if(raw<0){
    carIdx=CAR.length-1;
    carRenderPosition(carOffset-1);
    finishCarouselWrap(tr);
  }else{
    carIdx=raw;
    carRender();
  }
  startCarousel();
}

function finishCarouselWrap(tr){
  if(!tr) return;
  tr.addEventListener('transitionend',function onEnd(e){
    if(e.target!==tr||e.propertyName!=='transform') return;
    tr.removeEventListener('transitionend',onEnd);
    carRender(false);
  });
}

function normalizeCarouselTarget(position){
  if(CAR.length<=carPer) return {idx:0,visual:carOffset};
  var count=CAR.length;
  var idx=((position-carOffset)%count+count)%count;
  var min=carOffset-carPer, max=carOffset+count+carPer-1;
  var visual=carOffset+idx;
  var before=visual-count, after=visual+count;
  if(before>=min&&Math.abs(before-position)<Math.abs(visual-position)) visual=before;
  if(after<=max&&Math.abs(after-position)<Math.abs(visual-position)) visual=after;
  return {idx:idx,visual:visual};
}

export function startCarousel(){
  stopCarousel();
  if(!$('car-view')||carMax<=0) return;
  carTimer=setInterval(function(){
    if(state.view!=='home') return;
    carMove(1);
  },3800);
}

export function stopCarousel(){ if(carTimer){clearInterval(carTimer);carTimer=null;} }

export function installCarouselDrag(){
  var v=document.getElementById('car-view');
  var tr=document.getElementById('car-track');
  if(!v||!tr) return;
  var down=false, sx=0, lastX=0, lastTime=0, velocity=0, moved=false;
  var dragDx=0, dragStart=0;
  var renderDrag=function(dx){
    tr.style.transform='translateX('+(-(dragStart*carStep-dx))+'px)';
  };
  var finishDrag=function(){
    var distance=dragDx;
    var target=Math.round(dragStart-distance/carStep);
    var fling=Math.abs(velocity)>0.45;
    if(fling && Math.abs(distance)<carStep*0.5) target=dragStart+(velocity<0?1:-1);
    var snap=normalizeCarouselTarget(target);
    carStepDot(target-dragStart);
    carIdx=snap.idx;
    tr.classList.remove('grabbing');
    if(snap.visual!==dragStart){
      tr.addEventListener('transitionend',function onEnd(e){
        if(e.target!==tr||e.propertyName!=='transform') return;
        tr.removeEventListener('transitionend',onEnd);
        carRender(false);
      });
    }
    carRenderPosition(snap.visual);
    if(state.view==='home') startCarousel();
  };
  v.addEventListener('mouseenter',stopCarousel);
  v.addEventListener('mouseleave',function(){ if(!down&&state.view==='home') startCarousel(); });
  v.addEventListener('pointerdown',function(e){
    if(e.pointerType==='mouse'&&e.button!==0) return;
    down=true; moved=false; sx=lastX=e.clientX; lastTime=Date.now(); velocity=0; dragDx=0;
    dragStart=carOffset+carIdx;
    tr.classList.add('grabbing'); stopCarousel();
    /* 不在 pointerdown 时就 setPointerCapture —— 那会让 pointerup/mouseup 重定向到
       car-view，浏览器因此不在 pcard 按钮上生成 click，inline onclick 失效。
       改为仅在真正开始拖拽（移动超 4px）时才捕获，纯点击不受影响。 */
  });
  v.addEventListener('pointermove',function(e){
    if(!down) return;
    var now=Date.now(), dx=e.clientX-sx, dt=now-lastTime;
    if(Math.abs(dx)>4){
      if(!moved){ try{ v.setPointerCapture(e.pointerId); }catch(err){} }
      moved=true;
    }
    if(dt>0) velocity=(e.clientX-lastX)/dt;
    lastX=e.clientX; lastTime=now; dragDx=dx;
    renderDrag(dx);
    if(moved) e.preventDefault();
  });
  var release=function(e){
    if(!down) return;
    if(e.pointerId!==undefined){
      try{ v.releasePointerCapture(e.pointerId); }catch(err){}
    }
    down=false;
    finishDrag();
  };
  v.addEventListener('pointerup',release);
  v.addEventListener('pointercancel',release);
  /* 拖动过程中松手会触发卡片的 click，这里拦截掉 */
  tr.addEventListener('click',function(e){
    if(moved){ e.preventDefault(); e.stopPropagation(); moved=false; }
  },true);
  window.addEventListener('resize',function(){ carMeasure(); carRender(); });
}

/* ================= 首页：全部赛题筛选 ================= */
export function frowHTML(label,list,cur,setter){
  return '<div class="frow">'+
    '<span class="lbl">'+esc(label)+'</span>'+
    '<div class="opts">'+
      list.map(function(v){
        return '<button class="chip'+(cur===v?' on':'')+'" onclick="'+setter+'(\''+v+'\')">'+esc(v)+'</button>';
      }).join('')+
    '</div>'+
  '</div>';
}

export function renderFilters(){
  $('filters').innerHTML=
    frowHTML('赛别',CATS,state.cat,'setCat')+
    frowHTML('题型',TYPES,state.type,'setType')+
    frowHTML('年份',YEARS,state.year,'setYear');
}

export function setCat(c){ state.cat=c; renderFilters(); renderGrid(); }

export function setYear(y){ state.year=y; renderFilters(); renderGrid(); }

export function setType(t){ state.type=t; renderFilters(); renderGrid(); }

export function filtered(){
  return PROBLEMS.filter(function(p){
    return (state.cat==='全部'||p.cat===state.cat)
        && (state.year==='全部'||p.year===state.year)
        && (state.type==='全部'||p.type===state.type);
  });
}

export function renderGrid(){
  var list=filtered();
  if(!list.length){ $('grid').innerHTML='<div style="grid-column:1/-1;padding:40px;text-align:center;color:#8A9AAD">该筛选条件下暂无赛题</div>'; return; }
  var cls={'国赛本科':'','国赛专科':'g','美赛MCM':'m','美赛ICM':'o'};
  $('grid').innerHTML=list.map(function(p){
    return '<button class="gcard" onclick="openDetail(\''+p.id+'\')">'+
      '<div class="top">'+
        '<span class="tag-c '+(cls[p.cat]||'')+'">'+esc(p.tag||'')+'</span>'+
        (p.level?'<span class="mtag">'+esc(p.level)+'</span>':'')+
      '</div>'+
      '<h4>'+esc(p.title)+'</h4>'+
      (p.desc?'<p>'+esc(p.desc)+'</p>':'')+
      '<div class="mtags">'+(p.tags||[]).map(function(t){return '<span class="mtag">'+esc(t)+'</span>'}).join('')+'</div>'+
    '</button>';
  }).join('');
}

export function useSample(i){ $('home-input').value=SAMPLES[i]; $('home-input').focus(); }
