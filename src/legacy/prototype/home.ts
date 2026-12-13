/* eslint-disable */
// @ts-nocheck
import { transitionSiteContent } from '@/utils/siteMotion'
/* 首页：轮播 / 筛选 / 全部赛题 / 题库接管。 */
import { state } from './shared/state'
import { $, esc, fmt } from './shared/dom'
import { PROBLEMS, BASE_PROBLEMS, SAMPLES } from './data/problems'
import { COVER_ICON } from './data/ui'
import { matchingBuiltinCase, staticCaseCover } from '@/utils/caseCover'
import { carouselItems, carouselSlides } from './carouselSlides.mjs'
import { casePaymentLabel } from '@/utils/memberPayment'
import { mainContestName } from '@/utils/mainContestName'
import { coverThumbnail } from '../../utils/coverThumbnail'
import { clampCasePage, computeCaseGridLayout, isCaseLayoutPreference, readCaseLayoutPreference, saveCaseLayoutPreference } from './caseGridLayout'
import { outsourcedCaseApi } from '@/api/outsourcedCases'
import { rememberPublicCaseCards } from '@/stores/outsourcedCases'
import { createPagedCarousel } from './pagedCarousel'

export let CATS = ['全部','国赛','美赛MCM','美赛ICM'];

export let TYPES = ['全部','机理建模','统计分析','预测预报','综合评价','优化决策','分类识别','反演辨识','仿真推演','数据分析','组合优化','搜索仿真','评价预测'];

export let YEARS = ['全部','2026'];

let DICT_CATS = [];
let DICT_TYPES = [];
let DICT_YEARS = [];

/** 首页筛选栏同步接入 smyy_case_dict（无案例使用的新标签也保留在筛选项中）。 */
export function applyCaseDicts(dicts){
  if(!dicts) return;
  DICT_CATS = Array.isArray(dicts.categories)
    ? dicts.categories.map(mainContestName).filter(Boolean)
    : [];
  DICT_TYPES = Array.isArray(dicts.problemTypes)
    ? dicts.problemTypes.map(function(t){ return String(t||'').trim(); }).filter(Boolean)
    : [];
  DICT_YEARS = Array.isArray(dicts.years) ? dicts.years.map(String).filter(Boolean) : [];
  rebuildTaxonomy();
  if(typeof document!=='undefined' && $('filters')) {
    renderFilters();
    if(pagedCatalogEnabled&&pagedCatalogStarted&&state.view==='home') renderGrid();
  }
}

function caseLevelOf(category){
  if(category==='国赛专科') return '高职';
  if(category==='美赛MCM'||category==='美赛ICM') return '本科';
  return '本科';
}

/** 标签不再是手填项：由 年份 + 赛别 + 题号 自动拼（与存量 '2026国赛C题' 同形）。 */
function caseTagOf(c){
  if(c.category==='未分配赛别') return '未分配赛别';
  if(c.tag) return c.tag;
  var prefix=c.category ? (c.category.indexOf('美赛')===0 ? '美赛' : (c.category.indexOf('国赛')===0 ? '国赛' : c.category)) : '';
  return (c.year||'')+prefix+(c.problemCode? c.problemCode+'题' : '');
}

function rebuildTaxonomy(){
  var cats=['全部'], types=['全部'], years=['全部'];
  DICT_CATS.forEach(function(c){ if(c && cats.indexOf(c)<0) cats.push(c); });
  DICT_TYPES.forEach(function(t){ if(t && types.indexOf(t)<0) types.push(t); });
  DICT_YEARS.forEach(function(y){ if(y && years.indexOf(y)<0) years.push(y); });
  PROBLEMS.forEach(function(p){
    const category = mainContestName(p.cat);
    if(category && cats.indexOf(category)<0) cats.push(category);
    if(p.type && types.indexOf(p.type)<0) types.push(p.type);
    if(p.year && years.indexOf(p.year)<0) years.push(p.year);
  });
  years=['全部'].concat(years.slice(1).sort(function(a,b){ return String(b).localeCompare(String(a)); }));
  CATS=cats; TYPES=types; YEARS=years;
  state.cat=mainContestName(state.cat);
  if(state.cat!=='全部' && cats.indexOf(state.cat)<0) state.cat='全部';
  if(state.type!=='全部' && types.indexOf(state.type)<0) state.type='全部';
  if(state.year!=='全部' && years.indexOf(state.year)<0) state.year='全部';
}

const COVER_NOTICE = /^(?:封面(?:生图服务调用|生成|上传)失败|生图服务(?:拒绝请求参数|鉴权失败|限制请求|响应超时|未返回(?: Base64)?图片|返回 HTTP \d{3}|返回的图片无法解析)|生图 API 地址配置无效|请在后端配置预览图生图|生成的封面超过 5 MB)(?:$|[，。:：（(\s])/;

function normalIntro(value){
  var text=typeof value==='string' ? value.trim() : '';
  return COVER_NOTICE.test(text) ? '' : text;
}

/**
 * 列表内容没变、只有浏览次数更新时，只改文字不重建卡片。
 * 卡片一旦重建，封面 <img> 就会重新走「加载 → 淡入」，看起来像闪了一下。
 */
function syncCaseViews(list){
  var byId={};
  for(var i=0;i<list.length;i++) byId[list[i].id]=list[i];
  for(var j=0;j<PROBLEMS.length;j++){
    var next=byId[PROBLEMS[j].id];
    if(next) PROBLEMS[j].views=next.views;
  }
  var cards=document.querySelectorAll('#car-track .pcard[data-pay-case]');
  for(var k=0;k<cards.length;k++){
    var p=byId[cards[k].dataset.payCase];
    var slot=cards[k].querySelector('.pfoot > span');
    if(p&&slot) slot.textContent=p.views?fmt(p.views)+' 次浏览':'新收录案例';
  }
}

function caseCardToProblem(c){
    var builtin=matchingBuiltinCase(c);
    var base=builtin||{};
    return {
      id:c.protoId, hasVideo:!!c.hasVideo, title:c.title||c.protoId, tag:caseTagOf(c),
      cat:c.category||base.cat||'', year:String(c.year||base.year||''),
      type:c.problemType||base.type||'', level:base.level||caseLevelOf(c.category),
      desc:normalIntro(c.summary)||base.desc||'', tags:[c.problemType||base.type].filter(Boolean),
      views:Number(c.viewCount||0), diff:base.diff||'', team:base.team||'3 人',
      pinned:!!c.pinned, cover:base.cover||'chart', coverImage:c.coverImage?.trim()||'',
      coverFallback:staticCaseCover(builtin), demo:base.demo
    };
}

/** null 使用内置题库，空数组表示公共案例库为空。 */
export function applyCaseLibrary(items){
  /* 内置题库里的 views 是旧静态值（几千次），只用于没接口时的演示数据。
     公共案例接口尚未返回时不能拿它冒充真实浏览量，先清零让卡片显示「新收录案例」；
     接口回来后下面的 views:Number(c.viewCount||0) 会覆盖成数据库真实值。 */
  var list=items===null ? BASE_PROBLEMS.map(p => ({...p, views: 0})) : items.map(caseCardToProblem);
  /* 案例列表可能被重复应用（首屏预取回来、浏览数更新）。内容没变就不重画，
     否则封面 <img> 会整块重建，预置封面/空白帧又会闪一次。 */
  var signature=JSON.stringify(list.map(function(p){
    return [p.id,p.title,p.tag,p.cat,p.year,p.type,p.desc,p.cover,p.coverImage,p.coverFallback,p.hasVideo,p.pinned];
  }));
  var grid=typeof document!=='undefined' ? document.getElementById('grid') : null;
  if(grid && grid.dataset && signature===grid.dataset.caseSignature && grid.childElementCount){
    syncCaseViews(list);
    return;
  }
  if(grid && grid.dataset) grid.dataset.caseSignature=signature;
  PROBLEMS.length=0;
  for(var i=0;i<list.length;i++) PROBLEMS.push(list[i]);
  rebuildTaxonomy();
  renderFilters(); renderCarousel(); renderGrid(); startCarousel();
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
export function pcardHTML(p, deferred=false){
  var cover;
  var coverClass='cover';
  var src = p.coverImage || p.coverFallback;
  if(src){
    var spare = p.coverFallback !== src ? p.coverFallback : '';
    var thumbnail = coverThumbnail(src);
    var prefix = deferred ? 'data-' : '';
    var sources = prefix+'src="'+esc(thumbnail.src)+'"'
      +(thumbnail.srcset ? ' '+prefix+'srcset="'+esc(thumbnail.srcset)+'"' : '');
    var onerr = ' onerror="if(this.hasAttribute(\'srcset\')){this.removeAttribute(\'srcset\');this.src=this.dataset.original}'
      +'else if(this.dataset.fallback){this.src=this.dataset.fallback;delete this.dataset.fallback}'
      +'else{this.onerror=null;this.style.display=\'none\';'
      +'if(this.parentNode)this.parentNode.classList.remove(\'has-image\',\'is-ready\')}"';
    cover = '<img class="cover-image" draggable="false" '+sources+' data-original="'+esc(src)+'"'
      +' data-fallback="'+esc(spare||'')+'" alt="'+esc(p.title)+' 预览图" decoding="async"'
      +' onload="var m=this;var r=function(){m.classList.add(\'is-loaded\');'
      +'if(m.parentNode)m.parentNode.classList.add(\'is-ready\')};'
      +'if(m.decode){m.decode().then(r,r)}else{r()}"'+onerr+'>';
    /* 有实拍封面时封面底色改成中性骨架：品牌渐变是「没有封面」的视觉，
       不能拿它当加载占位，否则图片一到就会像换了张封面。 */
    coverClass+=' has-image';
  } else {
    cover = COVER_ICON[p.cover]||COVER_ICON.chart;
  }
  return '<button class="pcard" data-pay-case="'+esc(p.id)+'" onclick="openDetail(\''+p.id+'\')">'+
    '<div class="'+coverClass+'">'+cover+'</div>'+
    '<div class="case-badges">'+
      (p.hasVideo?'<span class="case-video-badge">讲解视频</span>':'')+
      '<span class="tag-c" style="'+caseTagStyle(p)+'">'+esc(p.tag||'')+'</span></div>'+
    '<h3 title="'+esc(p.title)+'">'+esc(p.title)+'</h3>'+
    (p.desc?'<p>'+esc(p.desc)+'</p>':'')+
    '<div class="pfoot">'+
      '<span>'+(p.views?fmt(p.views)+' 次浏览':'新收录案例')+'</span>'+
      '<span class="go"><span data-payment-label="'+esc(p.id)+'">'+esc(casePaymentLabel(p.id))+'</span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></span>'+
    '</div>'+
  '</button>';
}

/* ---------- 首页 Hero 轮播：自动播放 + 按钮 / 圆点 / 鼠标拖拽 ---------- */
export let CAR =[];

export let carIdx =0, carPer=3, carMax=0, carStep=312, carTimer=null;
let pagedCatalogEnabled=false;
let pagedCarousel=null;

var carOffset=0, carWrapping=false;

export function renderCarousel(){
  if(pagedCatalogEnabled){ pagedCarousel?.render(); return; }
  var tr=$('car-track');
  if(!tr) return;
  var current=CAR[carIdx]?.id;
  CAR=carouselItems(PROBLEMS);
  var box=document.querySelector('.hero-reco');
  if(box) box.style.display=CAR.length?'':'none';
  if(!CAR.length){
    stopCarousel();
    carIdx=0;
    carMax=0;
    tr.innerHTML='';
    carRenderDots();
    return;
  }
  carIdx=Math.max(0,CAR.findIndex(p => p.id===current));
  tr.innerHTML=CAR.map(p => pcardHTML(p,true)).join('');
  carMeasure();
  renderCarouselTrack(tr);
}

export function carMeasure(){
  if(pagedCatalogEnabled){ pagedCarousel?.measure(); return; }
  var v=$('car-view'), tr=$('car-track');
  var first=tr?.firstElementChild;
  if(v?.clientWidth && first){
    var style=getComputedStyle(v);
    var width=v.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
    var gap=parseFloat(getComputedStyle(tr).columnGap);
    carStep=first.getBoundingClientRect().width+gap;
    carPer=Math.max(1,Math.floor((width+gap)/carStep));
  }
  carMax=CAR.length>carPer ? CAR.length-1 : 0;
}

function renderCarouselTrack(tr){
  carWrapping=false;
  // 一并补齐视口边缘可能露出的半张卡片。
  carOffset=carMax ? Math.min(CAR.length,carPer+1) : 0;
  if(tr.children.length!==CAR.length+2*carOffset){
    tr.innerHTML=carouselSlides(CAR,carPer,carOffset).map(p => pcardHTML(p,true)).join('');
  }
  if(!carMax) carIdx=0;
  carRender(false);
}

export function refreshCarouselSize(){
  if(pagedCatalogEnabled){ pagedCarousel?.measure(); pagedCarousel?.render(); return; }
  var tr=$('car-track');
  if(!tr) return;
  var step=carStep, per=carPer;
  carMeasure();
  if(step!==carStep||per!==carPer) renderCarouselTrack(tr);
}

function carRenderPosition(position,animate){
  var tr=$('car-track'); if(!tr) return;
  if(animate===false) tr.classList.add('no-motion');
  carUpdateCardMotion(position);
  loadCarouselCovers(tr,position);
  if(animate===false) tr.style.transition='none';
  tr.style.transform='translateX('+(-position*carStep)+'px)';
  if(animate===false){ tr.offsetHeight; tr.classList.remove('no-motion'); tr.style.removeProperty('transition'); }
}

function carUpdateCardMotion(position){
  var tr=$('car-track'); if(!tr) return;
  if(!carMax){
    for(var j=0;j<tr.children.length;j++) tr.children[j].style.removeProperty('--carousel-depth',''),tr.children[j].style.removeProperty('--carousel-shift');
    return;
  }
  for(var i=0;i<tr.children.length;i++){
    var depth=i-position;
    var card=tr.children[i];
    card.style.setProperty('--carousel-depth',Math.max(0,Math.min(1,Math.abs(depth))));
    card.style.setProperty('--carousel-shift',Math.max(-1,Math.min(1,depth)));
  }
}

export function loadCarouselCovers(track,position){
  var first=Math.floor(position), end=Math.ceil(position)+carPer;
  for(var i=Math.max(0,first-1);i<Math.min(track.children.length,end+1);i++){
    var image=track.children[i].querySelector('img[data-src]');
    if(!image) continue;
    var visible=i>=first&&i<end;
    image.loading='eager';
    if(i===first) image.setAttribute('fetchpriority','high');
    else if(!visible) image.setAttribute('fetchpriority','low');
    if(image.dataset.srcset) image.setAttribute('srcset',image.dataset.srcset);
    image.src=image.dataset.src;
    image.removeAttribute('data-src');
    image.removeAttribute('data-srcset');
  }
}

function carRenderDots(){
  var d=$('car-dots'), h='';
  for(var i=0;i<=carMax&&CAR.length;i++) h+='<i class="'+(i===carIdx?'on':'')+'" onclick="carGo('+i+')"></i>';
  if(d) d.innerHTML=h;
  var pv=$('car-prev'), nx=$('car-next');
  if(pv) pv.disabled=!carMax;
  if(nx) nx.disabled=!carMax;
}

export function carRender(animate){
  if(pagedCatalogEnabled){ pagedCarousel?.render(); return; }
  carRenderPosition(carOffset+carIdx,animate);
  carRenderDots();
}

function carSnap(index){
  var count=CAR.length;
  carIdx=(index+count)%count;
  carWrapping=index!==carIdx;
  carRenderPosition(carOffset+index);
  carRenderDots();
  if(carWrapping && !$('car-track').getAnimations().some(a => a.transitionProperty==='transform')){
    carWrapping=false;
    carRender(false);
  }
}

export function carGo(i){
  if(pagedCatalogEnabled){ void pagedCarousel?.go(i); return; }
  if(!carMax||carWrapping||$('car-track').classList.contains('grabbing')) return;
  carSnap(i);
  startCarousel();
}

export function carMove(d){
  if(pagedCatalogEnabled){ void pagedCarousel?.move(d); return; }
  carGo(carIdx+d);
}

export function startCarousel(){
  if(pagedCatalogEnabled){ pagedCarousel?.start(); return; }
  stopCarousel();
  var view=$('car-view');
  if(!view||!carMax||state.view!=='home') return;
  var hoverRegion=document.querySelector('.hero-reco')||view;
  if(hoverRegion.matches(':hover')||document.querySelector('.member-payment-confirm')) return;
  carTimer=setInterval(function(){ carMove(1); },3800);
}

export function stopCarousel(){
  if(pagedCatalogEnabled) pagedCarousel?.stop();
  if(carTimer){clearInterval(carTimer);carTimer=null;}
}

export function installCarouselDrag(){
  if(pagedCatalogEnabled){ pagedCarousel?.install(); return; }
  var v=document.getElementById('car-view');
  var tr=document.getElementById('car-track');
  if(!v||!tr) return;
  var down=false, sx=0, lastX=0, lastTime=0, velocity=0, moved=false;
  var dragDx=0, dragStart=0;
  tr.addEventListener('transitionend',function(e){
    if(!carWrapping||e.target!==tr||e.propertyName!=='transform') return;
    carWrapping=false;
    carRender(false);
  });
  var hoverRegion=document.querySelector('.hero-reco')||v;
  hoverRegion.addEventListener('mouseenter',stopCarousel);
  hoverRegion.addEventListener('mouseleave',function(){ if(!down) startCarousel(); });
  v.addEventListener('pointerdown',function(e){
    if(!carMax||carWrapping||!e.isPrimary||(e.pointerType==='mouse'&&e.button!==0)) return;
    down=true; moved=false; sx=lastX=e.clientX; lastTime=Date.now(); velocity=0; dragDx=0;
    stopCarousel();
  });
  v.addEventListener('pointermove',function(e){
    if(!down||!e.isPrimary) return;
    var now=Date.now(), dx=e.clientX-sx, dt=now-lastTime;
    if(!moved){
      if(Math.abs(dx)<=4) return;
      dragStart=-new DOMMatrixReadOnly(getComputedStyle(tr).transform).m41;
      tr.classList.add('grabbing');
      v.setPointerCapture(e.pointerId);
      moved=true;
    }
    if(dt>0) velocity=(e.clientX-lastX)/dt;
    lastX=e.clientX; lastTime=now;
    dragDx=Math.max(-carStep,Math.min(carStep,dx));
    carUpdateCardMotion(dragStart-dragDx/carStep);
    tr.style.transform='translateX('+(-dragStart+dragDx)+'px)';
    e.preventDefault();
  });
  var release=function(e){
    if(!down||!e.isPrimary) return;
    down=false;
    if(moved){
      var target=Math.round((dragStart-dragDx)/carStep)-carOffset;
      if(e.type==='pointerup'&&Math.abs(velocity)>0.45&&Math.abs(dragDx)<carStep*0.5){
        target=Math.round(dragStart/carStep)-carOffset+(velocity<0?1:-1);
      }
      tr.classList.remove('grabbing');
      carSnap(Math.max(-1,Math.min(CAR.length,target)));
    }
    startCarousel();
  };
  v.addEventListener('pointerup',release);
  v.addEventListener('pointercancel',release);
  v.addEventListener('pointerleave',function(e){ if(!moved) release(e); });
  tr.addEventListener('click',function(e){
    if(moved&&e.detail){ e.preventDefault(); e.stopPropagation(); moved=false; }
  },true);
  window.addEventListener('resize',function(){ refreshCarouselSize(); startCarousel(); });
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

export function setCat(c){ return transitionSiteContent($('grid').closest('.section'), function(){ state.cat=mainContestName(c); casePage=1; renderFilters(); renderGrid(); }); }

export function setYear(y){ return transitionSiteContent($('grid').closest('.section'), function(){ state.year=y; casePage=1; renderFilters(); renderGrid(); }); }

export function setType(t){ return transitionSiteContent($('grid').closest('.section'), function(){ state.type=t; casePage=1; renderFilters(); renderGrid(); }); }

export function filtered(){
  return PROBLEMS.filter(function(p){
    return (state.cat==='全部'||mainContestName(p.cat)===state.cat)
        && (state.year==='全部'||p.year===state.year)
        && (state.type==='全部'||p.type===state.type);
  });
}

const CASE_TAG_COLORS = [
  ['#EAF2FF', '#2456A6'],
  ['#E6F6F7', '#0B7285'],
  ['#FFF3E0', '#945000'],
  ['#E9F7EF', '#1E7049'],
  ['#F0ECFF', '#6545A0'],
  ['#FCEEF5', '#9C3565'],
  ['#EDF0FF', '#484AA0'],
  ['#E5F5F0', '#126C59'],
  ['#FFF0E8', '#A04720'],
  ['#F4F5E5', '#626B22'],
  ['#F7ECFA', '#823B91'],
  ['#EAF3F8', '#3C617C'],
];

function caseTagStyle(problem){
  const key = mainContestName(problem.cat).replace(/^美赛.*$/, '美赛');
  if(!key || key==='未分配赛别') return 'background-color:transparent;color:inherit';
  let hash = 0;
  for (const char of key) hash = (Math.imul(hash, 31) + char.codePointAt(0)) >>> 0;
  const index = ({'国赛':0, '美赛':1, '华中杯':2})[key] ?? 3 + hash % (CASE_TAG_COLORS.length - 3);
  const [background, color] = CASE_TAG_COLORS[index];
  return 'background-color:'+background+';color:'+color;
}

let casePage=1;
let casePageSize=20;
let gridItems=[];
let gridTotal=0;
let gridLoaded=false;
let gridError='';
let gridKey='';
let gridRequestNumber=0;
let gridAbort=null;
let pagedCatalogStarted=false;
const loadedProblems=new Map();
let caseLayoutPreference=readCaseLayoutPreference();
let observedCaseGrid=null;
let caseGridObserver=null;

function rememberCatalogCards(items){
  rememberPublicCaseCards(items);
  for(const card of items){
    const problem=caseCardToProblem(card);
    loadedProblems.delete(problem.id);
    loadedProblems.set(problem.id,problem);
  }
  while(loadedProblems.size>100) loadedProblems.delete(loadedProblems.keys().next().value);
  PROBLEMS.length=0;
  loadedProblems.forEach(problem=>PROBLEMS.push(problem));
}

export function enablePagedCaseCatalog(){
  stopPagedCaseCatalog();
  pagedCatalogEnabled=true;
  pagedCatalogStarted=false;
  gridItems=[]; gridTotal=0; gridLoaded=false; gridError=''; gridKey='';
  gridAbort?.abort(); loadedProblems.clear(); PROBLEMS.length=0;
  pagedCarousel=createPagedCarousel({
    toProblem:caseCardToProblem,
    cardHTML:pcardHTML,
    loadCovers:function(track,position,count){ carPer=count; loadCarouselCovers(track,position); },
    isHome:function(){ return state.view==='home'; },
    onState:function(index,max,count,step){ carIdx=index; carMax=max; carPer=count; carStep=step; },
    onCards:rememberCatalogCards
  });
}

export function stopPagedCaseCatalog(){
  gridAbort?.abort();
  gridRequestNumber++;
  pagedCarousel?.destroy();
  pagedCarousel=null;
  caseGridObserver?.disconnect();
  observedCaseGrid=null;
  pagedCatalogStarted=false;
}

export function startPagedCaseCatalog(){
  if(!pagedCatalogEnabled) return;
  if(pagedCatalogStarted){
    void pagedCarousel?.retryIfFailed?.();
    return;
  }
  pagedCatalogStarted=true;
  renderGrid();
  void pagedCarousel.init();
}

function requestGridPage(layout){
  const query={
    page:casePage, size:layout.pageSize,
    category:state.cat==='全部'?'':state.cat,
    problemType:state.type==='全部'?'':state.type,
    year:state.year==='全部'?'':state.year
  };
  const key=JSON.stringify(query);
  if(key===gridKey) return;
  gridKey=key;
  gridAbort?.abort();
  const controller=new AbortController();
  gridAbort=controller;
  const number=++gridRequestNumber;
  gridItems=[]; gridLoaded=false; gridError='';
  void outsourcedCaseApi.publicPage(query,controller.signal).then(response=>{
    if(number!==gridRequestNumber) return;
    gridTotal=Number(response.total)||0;
    const clamped=clampCasePage(casePage,gridTotal,layout.pageSize);
    if(clamped!==casePage){ casePage=clamped; gridKey=''; renderGrid(); return; }
    gridItems=response.items.map(caseCardToProblem);
    rememberCatalogCards(response.items);
    gridLoaded=true;
    renderGrid();
  }).catch(error=>{
    if(number!==gridRequestNumber||controller.signal.aborted) return;
    gridError=error instanceof Error ? error.message : '案例加载失败';
    gridLoaded=true;
    renderGrid();
  });
}

function ensureCaseLayoutControl(grid){
  if(!grid.parentElement) return null;
  let toolbar=grid.parentElement.querySelector('.case-layout-toolbar');
  if(toolbar) return toolbar;
  toolbar=document.createElement('div');
  toolbar.className='case-layout-toolbar';
  toolbar.innerHTML='<label for="case-layout-select">网格布局</label>'+
    '<select id="case-layout-select" aria-label="案例网格布局">'+
      '<option value="auto">自动</option><option value="3x4">3 × 4</option>'+
      '<option value="4x4">4 × 4</option><option value="5x4">5 × 4</option></select>';
  grid.parentElement.insertBefore(toolbar,grid);
  toolbar.querySelector('select').addEventListener('change',function(event){
    const next=event.target.value;
    if(!isCaseLayoutPreference(next)) return;
    caseLayoutPreference=next;
    saveCaseLayoutPreference(next);
    renderGrid();
  });
  return toolbar;
}

function updateCaseLayoutControl(toolbar,layout){
  if(!toolbar) return;
  const select=toolbar.querySelector('select');
  select.value=caseLayoutPreference;
  select.options[0].textContent='自动（'+layout.columns+' × 4）';
}

function updateCaseGridWidth(grid,layout){
  if(caseLayoutPreference==='auto') return;
  const viewport=grid.querySelector('.case-grid-viewport');
  const cards=grid.querySelector('.case-grid-cards');
  if(!viewport||!cards) return;
  const oldOverflow=Math.max(0,viewport.scrollWidth-viewport.clientWidth);
  const progress=oldOverflow ? viewport.scrollLeft/oldOverflow : 0;
  cards.style.width=layout.gridWidth+'px';
  viewport.scrollLeft=progress*Math.max(0,viewport.scrollWidth-viewport.clientWidth);
}

function updateCaseGridScrollbar(grid){
  const viewport=grid.querySelector('.case-grid-viewport');
  const control=grid.querySelector('.case-grid-scroll-control');
  if(!viewport||!control) return;
  const overflow=Math.max(0,viewport.scrollWidth-viewport.clientWidth);
  control.hidden=caseLayoutPreference==='auto'||overflow<2;
  if(control.hidden) return;
  const slider=control.querySelector('input');
  slider.style.setProperty('--case-thumb-width',Math.round(viewport.clientWidth*viewport.clientWidth/viewport.scrollWidth)+'px');
  slider.value=String(Math.round(viewport.scrollLeft/overflow*1000));
}

function observeCaseGrid(grid){
  if(!grid||grid.isConnected===false||typeof ResizeObserver==='undefined'||observedCaseGrid===grid) return;
  caseGridObserver?.disconnect();
  observedCaseGrid=grid;
  caseGridObserver=new ResizeObserver(function(){
    if(pagedCatalogEnabled && state.view!=='home') return;
    const layout=computeCaseGridLayout(grid.clientWidth||0,caseLayoutPreference);
    if(layout.pageSize!==casePageSize) renderGrid();
    else { updateCaseGridWidth(grid,layout); updateCaseGridScrollbar(grid); }
  });
  caseGridObserver.observe(grid);
}

function pageButton(page,label,current,disabled=false){
  return '<button type="button" data-case-page="'+page+'"'+
    (current?' aria-current="page"':'')+(disabled?' disabled':'')+'>'+label+'</button>';
}

function paginationHTML(total,pages){
  const shown=[1,casePage-1,casePage,casePage+1,pages]
    .filter(p=>p>=1&&p<=pages).filter((p,i,a)=>a.indexOf(p)===i).sort((a,b)=>a-b);
  let numbers='',previous=0;
  for(const p of shown){
    if(p>previous+1) numbers+='<span class="case-page-ellipsis" aria-hidden="true">…</span>';
    numbers+=pageButton(p,String(p),p===casePage);
    previous=p;
  }
  return '<nav class="case-pagination" aria-label="案例分页">'+
    '<span class="case-page-total">共 '+total+' 个案例</span>'+
    pageButton(casePage-1,'上一页',false,casePage===1)+numbers+
    pageButton(casePage+1,'下一页',false,casePage===pages)+
    '<span class="case-page-total">第 '+casePage+' / '+pages+' 页</span></nav>';
}

export function renderGrid(){
  var grid=$('grid');
  if(!grid||grid.isConnected===false) return;
  if(pagedCatalogEnabled&&(!pagedCatalogStarted||state.view!=='home')) return;
  observeCaseGrid(grid);
  var layout=computeCaseGridLayout(grid.clientWidth||0,caseLayoutPreference);
  var toolbar=ensureCaseLayoutControl(grid);
  updateCaseLayoutControl(toolbar,layout);
  var nextPageSize=layout.pageSize;
  casePageSize=nextPageSize;
  if(pagedCatalogEnabled && gridLoaded && gridTotal) casePage=clampCasePage(casePage,gridTotal,casePageSize);
  if(pagedCatalogEnabled) requestGridPage(layout);
  var list=pagedCatalogEnabled ? gridItems : filtered();
  var total=pagedCatalogEnabled ? gridTotal : list.length;
  if(pagedCatalogEnabled&&!gridLoaded){ grid.innerHTML='<div class="case-grid-message">案例加载中…</div>'; return; }
  if(pagedCatalogEnabled&&gridError){ grid.innerHTML='<div class="case-grid-message">案例加载失败：'+esc(gridError)+' <button type="button" data-case-retry>重试</button></div>'; grid.onclick=function(e){ if(e.target.closest('[data-case-retry]')){ gridKey=''; renderGrid(); void pagedCarousel?.retryIfFailed?.(); } }; return; }
  if(!list.length){ if(!pagedCatalogEnabled) casePage=1; grid.innerHTML='<div class="case-grid-message">该筛选条件下暂无赛题</div>'; return; }
  var pages=Math.ceil(total/casePageSize);
  if(!pagedCatalogEnabled) casePage=clampCasePage(casePage,total,casePageSize);
  var start=(casePage-1)*casePageSize;
  const gridWidth=caseLayoutPreference==='auto' ? '' : 'width:'+layout.gridWidth+'px;';
  grid.innerHTML='<div class="case-grid-viewport" tabindex="0" role="region" aria-label="案例列表，左右滚动查看更多">'+
      '<div class="case-grid-cards" style="grid-template-columns:repeat('+layout.columns+',minmax(0,1fr));'+gridWidth+'">'+(pagedCatalogEnabled?list:list.slice(start,start+casePageSize)).map(function(p){
    return '<button class="gcard" data-pay-case="'+esc(p.id)+'" onclick="openDetail(\''+p.id+'\')">'+
      '<div class="top">'+
        (p.hasVideo?'<span class="case-video-badge">讲解视频</span>':'')+
        '<span class="tag-c" style="'+caseTagStyle(p)+'">'+esc(p.tag||'')+'</span>'+
      '</div>'+
      '<h4 title="'+esc(p.title)+'">'+esc(p.title)+'</h4>'+
      (p.desc?'<p>'+esc(p.desc)+'</p>':'')+
      '<div class="mtags">'+(p.type?'<span class="mtag">'+esc(p.type)+'</span>':'')+'</div>'+
      '<div class="case-payment-label" data-payment-label="'+esc(p.id)+'">'+esc(casePaymentLabel(p.id))+'</div>'+
    '</button>';
  }).join('')+'</div></div>'+
    '<div class="case-grid-scroll-control" hidden><input type="range" min="0" max="1000" value="0" aria-label="横向浏览案例"></div>'+
    paginationHTML(total,pages);
  if(typeof grid.querySelector!=='function') return;
  const viewport=grid.querySelector('.case-grid-viewport');
  const slider=grid.querySelector('.case-grid-scroll-control input');
  slider.addEventListener('input',function(){
    viewport.scrollLeft=(viewport.scrollWidth-viewport.clientWidth)*Number(slider.value)/1000;
  });
  viewport.addEventListener('scroll',function(){ updateCaseGridScrollbar(grid); },{passive:true});
  updateCaseGridScrollbar(grid);
  grid.onclick=function(event){
    var button=event.target.closest('[data-case-page]');
    if(!button||button.disabled) return;
    var next=Number(button.dataset.casePage);
    if(next<1||next>pages||next===casePage) return;
    casePage=next;
    renderGrid();
    grid.closest('.section')?.scrollIntoView({block:'start'});
  };
}

export function useSample(i){ $('home-input').value=SAMPLES[i]; $('home-input').focus(); }
