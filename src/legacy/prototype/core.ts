/* eslint-disable */
// @ts-nocheck
import { guardView, syncViewRoute, sandboxReady, gotoSandboxRun, gotoSandboxArtifacts, getAnalysisHooks, getAnimationHooks, getCodegenHooks, getWorkHooks } from './hooks'
/* 意图路由（2026-10-09）：纯粹的判据模块 —— 不碰 DOM、不认识路由与 store，
   所以直接 import，不占注册表。core 只用它三样：分流、按钮文案、无关话题的答复。 */
import { chipsFor, parseIntent, OFFTOPIC_REPLY } from '@/utils/analysis/intent'
/* ==================================================================
   原型逻辑层 · Stage 1（由 scripts/port/build-port.mjs 自动生成，勿手改）

   内容：数模演易原型v2.html 里那块 1,175,971 字符的应用脚本，**逐字搬运**。
   改动只有六类，都有据可查：
     1. 剔除 1,015,738 字符的截图 base64（占 86%），换成 public/anim-shots/*.png
        的 URL 表 —— 图片本该是文件，不该塞在 JS 里。
     2. 每个顶层声明加上 export，供桥接层还原到 window。
     3. 两处随文档自动执行的 IIFE 改成具名导出（initPrototype / installCarouselDrag）：
        它们在 <script> 里跑时 DOM 已就位，进 ESM 后会在 Vue 挂载前执行并抛异常。
     4. go() 里加两行：登录闸门 + 路由同步（标了「~迁移改动」）。
     5. core 3 处 + bridge 3 处的 `$('stream-in')` 改成 `workHost()`：对话区按任务
        分桶（见桥接层的「工作台任务仓」），前台任务的容器挂在 #stream-in 里，
        换台只搬容器本身。桥接层内部那几处（workHost / workHostShow / workHostEl）
        保留 `$('stream-in')` —— 那读的正是「槽位」，不是「当前任务的容器」。
     6. header 多一行 import：把 utils/analysis/intent.ts（意图路由，纯函数）引进来 ——
        对话区据此把「流程指令 / 题目相关问答 / 无关话题」分开；指令卡按钮也用它。
     其余 161 个函数、全部数据，逐字未改。

   为什么加 @ts-nocheck：这是未类型化的原生 JS（162 个函数全部隐式 any），
   强类型化要么改写全部代码、要么引入 2000 处 any 注解，两者都会让
   「行为与原型逐字一致」这件事失去保障。所以本文件先豁免类型检查，
   由 scripts/port/probe-*.mjs 做真机断言，随后逐函数 Vue 化。

   ⚠ 标了「~待 Vue 化」的函数直接操作 DOM，是后续拆成 Vue 组件的目标；
     在那之前，它们与 Vue 模板共用同一套 id / class 契约（见 PrototypeShell.vue）。
   ================================================================== */


/* ================= 数据 ================= */
/* 题库：全部为 2026 年真题（2026 高教社杯国赛 A–E + 2026 MCM/ICM A–F） */
export let PROBLEMS = [
  {id:'p1',title:'中药材热风烘干过程的热湿耦合建模',tag:'2026国赛A题',cat:'国赛本科',year:'2026',level:'本科',type:'机理建模',
   desc:'对圆柱形药材建立预热平衡与恒温干燥两阶段的热质传递模型，求解内部温度与水分浓度演化，并据此确定满足含水率要求的烘干时长。',
   tags:['偏微分方程','数值计算','动边界','Robin 边界'],views:5318,diff:'较难',team:'3 人',cover:'chart',coverImage:'/hero-assets/herb-drying-cover-v1.png'},
  {id:'p2',title:'无线电干扰源的快速自动定位与清除',tag:'2026国赛B题',cat:'国赛本科',year:'2026',level:'本科',type:'搜索仿真',
   desc:'机器狗搭载测向机在半径 1800 m 区域内找出 10–16 个干扰源，需给出发现—定位—清除的完整策略，并接受模拟器三次正式测试。',
   tags:['交会定位','覆盖构型','路径规划','策略仿真'],views:4702,diff:'较难',team:'3 人',cover:'map',coverImage:'/hero-assets/radio-interference-localization-cover-v1.png'},
  {id:'p3',title:'微网与外部电网的电力调控策略',tag:'2026国赛C题',cat:'国赛本科',year:'2026',level:'本科',type:'优化决策',
   desc:'小区微网含 12000 kWh 储能与光伏，每日 0:00 制定 144 个时段的购电计划；在信息确定、负载未知、四次预报、电价波动四种情形下分别求解。',
   tags:['混合整数规划','滚动优化','负荷预测','储能调度'],views:6945,diff:'中等',team:'3 人',cover:'bar',demo:true,coverImage:'/hero-assets/microgrid-power-dispatch-cover-v1.png'},
  {id:'p4',title:'用频装备的时频冲突检测与消解',tag:'2026国赛D题',cat:'国赛专科',year:'2026',level:'高职',type:'组合优化',
   desc:'依据附件用频计划精确检测全部 297 对时频冲突，在消解规则相互矛盾的条件下给出整数规划层面的全局方案，并最大化新增 C 类装备数量。',
   tags:['冲突图','整数规划','资源装填','周期性'],views:2860,diff:'中等',team:'3 人',cover:'net',coverImage:'/hero-assets/frequency-conflict-resolution-cover-v1.png'},
  {id:'p5',title:'SEM 广告投放策略优化',tag:'2026国赛E题',cat:'国赛专科',year:'2026',level:'高职',type:'数据分析',
   desc:'基于某公司 2025 年 SEM 投放数据构造关键词效益指标，把词划分为黄金 / 重点 / 潜力 / 问题四类，在预算约束下给出选词、出价与投放节奏最优策略。',
   tags:['指标体系','关键词分类','预算分配','CVaR'],views:3124,diff:'入门',team:'3 人',cover:'scatter',demo:true,coverImage:'/hero-assets/sem-ad-optimization-cover-v1.png'},
  {id:'p6',title:'智能手机电池耗电建模',tag:'2026美赛A题',cat:'美赛MCM',year:'2026',level:'本科',type:'机理建模',
   desc:'建立锂电池 SOC 的连续时间模型，刻画屏幕亮度、处理器负载、网络活动与温度对耗电的影响，预测不同场景下的剩余可用时间并给出续航建议。',
   tags:['连续时间模型','参数辨识','敏感性分析'],views:3981,diff:'中等',team:'3 人',cover:'line',coverImage:'/hero-assets/smartphone-battery-cover-v1.png'},
  {id:'p7',title:'太空电梯系统建立月球殖民地',tag:'2026美赛B题',cat:'美赛MCM',year:'2026',level:'本科',type:'优化决策',
   desc:'比较太空电梯三银河港、传统火箭与两者组合三种方案，计算运送 1 亿公吨物资到月球的时间表与成本，并分析系统失效、水需求与环境影响。',
   tags:['物流规划','可靠性','多目标权衡'],views:2574,diff:'较难',team:'3 人',cover:'net',coverImage:'/hero-assets/space-elevator-moon-cover-v1.png'},
  {id:'p8',title:'舞动明星的数据洞察',tag:'2026美赛C题',cat:'美赛MCM',year:'2026',level:'本科',type:'数据分析',
   desc:'依据各赛季评委分与淘汰结果反演每位选手的粉丝投票，比较排名法与百分比法对淘汰的影响，并设计一个更公平的投票机制。',
   tags:['反演估计','投票机制','回归分析'],views:3346,diff:'中等',team:'3 人',cover:'scatter',coverImage:'/hero-assets/dancing-stars-insight-cover-v1.png'},
  {id:'p9',title:'成功的体育管理',tag:'2026美赛D题',cat:'美赛ICM',year:'2026',level:'本科',type:'优化决策',
   desc:'为球队老板设计动态决策模型，随战绩与财务变化调整阵容招募与运营策略，量化门票定价、场馆投资等商业决策对球队利润与价值的影响。',
   tags:['动态规划','收益建模','策略仿真'],views:2195,diff:'中等',team:'3 人',cover:'chart',coverImage:'/hero-assets/sports-management-cover-v1.png'},
  {id:'p10',title:'被动式太阳能遮阳设计',tag:'2026美赛E题',cat:'美赛ICM',year:'2026',level:'本科',type:'机理建模',
   desc:'为 Sungrove 与 Borealis 两所大学设计被动太阳能遮阳方案，在建筑朝向、窗墙比与热惰性约束下预测太阳得热并优化供暖制冷能耗。',
   tags:['建筑热工','能耗模拟','气候情景'],views:1832,diff:'中等',team:'3 人',cover:'line',coverImage:'/hero-assets/passive-solar-shading-cover-v1.png'},
  {id:'p11',title:'生成式 AI 的取舍',tag:'2026美赛F题',cat:'美赛ICM',year:'2026',level:'本科',type:'评价预测',
   desc:'选取 STEM、技工与艺术三类职业，建立数据驱动模型量化生成式 AI 的岗位替代与增强效应，并据此为不同类型高校给出课程调整建议。',
   tags:['数据驱动','政策分析','情景预测'],views:2076,diff:'中等',team:'3 人',cover:'bar',coverImage:'/hero-assets/generative-ai-tradeoffs-cover-v1.png'}
];

export let CATS = ['全部','国赛本科','国赛专科','美赛MCM','美赛ICM'];
export let TYPES = ['全部','机理建模','优化决策','数据分析','组合优化','搜索仿真','评价预测'];
export let YEARS = ['全部','2026'];

/* 我的成果 */
export let WORKS = [
  {id:'w1',title:'2026 国赛 C 题 · 微网电力调控（我的解答）',tag:'2026国赛C题',
   time:'2026-09-13 19:42',status:'已完成',share:false,steps:6,
   models:['混合整数线性规划 MILP','随机森林负荷预测','多阶段滚动 LP'],
   paper:'微网与外部电网电力调控策略研究 · 初稿 v4',
   metrics:[['问题一','35126.95 元'],['问题二','1369.18 万元'],['问题三','1535.07 万元']]},
  {id:'w2',title:'2026 国赛 B 题 · 干扰源定位与清除（我的解答）',tag:'2026国赛B题',
   time:'2026-09-11 20:08',status:'已完成',share:true,steps:6,
   models:['交会定位几何模型','正六边形发现点阵','贪心 + 回溯路径'],
   paper:'无线电干扰源快速定位清除策略 · 初稿 v2',
   metrics:[['清除率','100%'],['平均用时','412 s'],['正式测试','3 / 3']]},
  {id:'w3',title:'2026 国赛 D 题 · 时频冲突消解（我的解答）',tag:'2026国赛D题',
   time:'2026-09-09 15:26',status:'进行中',share:false,steps:3,
   models:['冲突图模型','0-1 整数规划'],
   paper:'— 尚未生成 —',
   metrics:[['检测冲突','297 对'],['新增 C 类','+18'],['撤销计划','7 条']]},
  {id:'w4',title:'2026 国赛 E 题 · SEM 投放策略（我的解答）',tag:'2026国赛E题',
   time:'2026-09-05 11:03',status:'已完成',share:false,steps:6,
   models:['关键词效益指标','K-means 二次校正','CVaR 鲁棒优化'],
   paper:'SEM 广告投放策略优化研究 · 初稿 v1',
   metrics:[['黄金词','38 个'],['无效词','890 个'],['预期 ROI','+14.6%']]}
];

/* ================= 工具 ================= */
export function $(id){return document.getElementById(id)}
export function esc(s){
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}
export function hl(code){
  return esc(code)
    .replace(/(#[^\n]*)/g,'<span class="c-com">$1</span>')
    .replace(/\b(def|return|import|from|for|in|if|else|elif|while|with|as|class|try|except|lambda|print|and|or|not|None|True|False|np|pd|plt)\b/g,'<span class="c-kw">$1</span>')
    .replace(/('[^']*'|"[^"]*")/g,'<span class="c-str">$1</span>')
    .replace(/\b(\d+\.?\d*)\b/g,'<span class="c-num">$1</span>');
}
export let toastTimer =null;
export function toast(msg,icon){
  var t=$('toast');
  t.innerHTML=(icon||'')+'<span>'+esc(msg)+'</span>';
  t.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){t.classList.remove('on')},2200);
}
export function fmt(n){return String(n).replace(/\B(?=(\d{3})+(?!\d))/g,',')}

/* 封面插画 */
export let COVER_ICON = {
  chart:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M3 20h18"/><path d="M6 20v-7M11 20V7M16 20v-11M21 20V4"/></svg>',
  net:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="12" cy="5" r="2"/><circle cx="5" cy="18" r="2"/><circle cx="19" cy="18" r="2"/><path d="M12 7v6M12 13l-6 3M12 13l6 3" stroke="#fff" stroke-width="1.8"/></svg>',
  bar:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="12" width="4" height="8"/><rect x="9" y="7" width="4" height="13"/><rect x="15" y="4" width="4" height="16"/></svg>',
  line:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M3 17c4 0 5-9 9-9s5 5 9 3"/></svg>',
  map:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round"><path d="M9 4L3 7v13l6-3 6 3 6-3V4l-6 3-6-3z"/><path d="M9 4v13M15 7v13"/></svg>',
  scatter:'<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.8"><circle cx="6" cy="15" r="1.6"/><circle cx="10" cy="9" r="1.6"/><circle cx="14" cy="12" r="1.6"/><circle cx="18" cy="6" r="1.6"/><path d="M4 19c4-1 6-8 14-12" stroke="#fff" stroke-width="1.6"/></svg>'
};
/* ================= 视图切换 ================= */
export let state = {view:'home',cat:'全部',type:'全部',year:'全部',detailId:null,detailTab:'guide',
             workTitle:'',workId:'',drawerOpen:false,drawerType:'',openWork:null,envReady:false};
export let VIEWS = ['home','detail','work','mine'];
export function go(v){
  if(v==='work'&&!state.workTitle){ toast('先在首页输入题目'); return; }
  if(!guardView(v)) return;   /* ~迁移改动：受保护视图先过登录闸门 */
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

/* ================= 首页：轮播 ================= */
export function pcardHTML(p){
  var cover = p.coverImage
    ? '<img class="cover-image" src="'+esc(p.coverImage)+'" alt="'+esc(p.title)+' 预览图" loading="lazy">'
    : (COVER_ICON[p.cover]||COVER_ICON.chart);
  return '<button class="pcard" onclick="openDetail(\''+p.id+'\')">'+
    '<div class="cover">'+cover+'</div>'+
    '<span class="ptag">'+
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M20 6L9 17l-5-5"/></svg>'+
      esc(p.tag)+'</span>'+
    (p.demo?'<span class="ptag" style="margin-left:6px;background:#FFF6DC;color:#B25E00">可进入演示</span>':'')+
    '<h3>'+esc(p.title)+'</h3>'+
    '<p>'+esc(p.desc)+'</p>'+
    '<div class="pfoot">'+
      '<span>'+fmt(p.views)+' 次浏览</span>'+
      '<span class="go">查看<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></span>'+
    '</div>'+
  '</button>';
}
/* ---------- 首页 Hero 轮播：自动播放 + 按钮 / 圆点 / 鼠标拖拽 ---------- */
export let CAR =[];
export let carIdx =0, carPer=3, carMax=0, carStep=312, carTimer=null;
export function renderCarousel(){
  var demos=PROBLEMS.filter(function(p){return p.demo});
  CAR=demos.concat(PROBLEMS.filter(function(p){return !p.demo}));
  $('car-track').innerHTML=CAR.map(pcardHTML).join('');
  carMeasure();
  carRender();
}
export function carMeasure(){
  var v=$('car-view'); if(!v) return;
  var w=v.clientWidth;
  if(!w||w<200) w=1176;                       /* 视图未渲染时给一个默认宽度 */
  carPer=Math.max(1,Math.min(CAR.length,Math.floor((w+16)/carStep)));
  carMax=Math.max(0,CAR.length-carPer);
  if(carIdx>carMax) carIdx=carMax;
}
export function carRender(){
  var tr=$('car-track'); if(!tr) return;
  tr.style.transform='translateX('+(-carIdx*carStep)+'px)';
  var d=$('car-dots'), h='';
  for(var i=0;i<=carMax;i++) h+='<i class="'+(i===carIdx?'on':'')+'" onclick="carGo('+i+')"></i>';
  if(d) d.innerHTML=h;
  var pv=$('car-prev'), nx=$('car-next');
  if(pv) pv.disabled=false;
  if(nx) nx.disabled=false;
}
export function carGo(i){ carIdx=Math.max(0,Math.min(carMax,i)); carRender(); startCarousel(); }
export function carMove(d){
  carIdx+=d;
  if(carIdx>carMax) carIdx=0;
  if(carIdx<0) carIdx=carMax;
  carRender(); startCarousel();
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
  var dragDx=0;
  var rubber=0.28;
  var wrapIndex=function(i){
    if(carMax<=0) return 0;
    return ((i%(carMax+1))+(carMax+1))%(carMax+1);
  };
  var renderDrag=function(dx){
    var raw=carIdx*carStep-dx;
    var min=0, max=carMax*carStep;
    if(raw<min) raw=raw+(min-raw)*rubber;
    if(raw>max) raw=raw-(raw-max)*rubber;
    tr.style.transform='translateX('+(-raw)+'px)';
  };
  var finishDrag=function(){
    var distance=dragDx;
    var target=Math.round((carIdx*carStep-distance)/carStep);
    var fling=Math.abs(velocity)>0.45;
    if(fling && Math.abs(distance)<carStep*0.5) target=carIdx+(velocity<0?1:-1);
    carIdx=wrapIndex(target);
    tr.classList.remove('grabbing');
    carRender();
    if(state.view==='home') startCarousel();
  };
  v.addEventListener('mouseenter',stopCarousel);
  v.addEventListener('mouseleave',function(){ if(!down&&state.view==='home') startCarousel(); });
  v.addEventListener('pointerdown',function(e){
    if(e.pointerType==='mouse'&&e.button!==0) return;
    down=true; moved=false; sx=lastX=e.clientX; lastTime=Date.now(); velocity=0; dragDx=0;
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
        '<span class="tag-c '+cls[p.cat]+'">'+esc(p.tag)+'</span>'+
        '<span class="mtag">'+esc(p.level)+'</span>'+
      '</div>'+
      '<h4>'+esc(p.title)+'</h4>'+
      '<p>'+esc(p.desc)+'</p>'+
      '<div class="mtags">'+p.tags.map(function(t){return '<span class="mtag">'+esc(t)+'</span>'}).join('')+'</div>'+
    '</button>';
  }).join('');
}

/* ================= 首页：输入 ================= */
export let SAMPLES = [
  '2026 国赛 A 题：中药材热风烘干。圆柱形药材长 25 cm、半径 2 cm，初温 28°C，初始干基含水率 2.55 kg/kg。请建立预热平衡阶段药材内部热传导与水分扩散的数学模型，给出数值计算方法。',
  '2026 国赛 B 题：在半径 1800 m 的圆形区域内有 10–16 个无线电干扰源，机器狗搭载测向机（示向度误差 ±1°，有效接收半径 1000–1500 m）。请给出发现—定位—清除的一般策略，并用模拟器做三次正式测试。',
  '2026 MCM-A 题：建立智能手机锂电池 SOC 的连续时间模型，考虑屏幕亮度、处理器负载、网络活动与环境温度等因素，预测不同使用场景下的耗尽时间并给出续航建议。'
];
export function useSample(i){ $('home-input').value=SAMPLES[i]; $('home-input').focus(); }
export function demoProblem(){
  var p=PROBLEMS.filter(function(x){return x.demo})[0];
  if(!p) return;
  state.detailId=p.id;
  setAnimSet(p.id);   /* 按题切换演示集，避免与其它题的演示登记串扰 */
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
  startWork(v||paper);
}
/* ================= 题目详情页 ================= */
export let ICON = {
  guide:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  anim:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>',
  code:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>',
  result:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg>',
  paper:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'
};
export function openDetail(id){
  state.detailId=id;
  ANIM_FULL=true;   /* 详情页看的是平台已完赛案例：5 张演示全部可回看 */
  setAnimSet(id);   /* 按题切换演示集：C 题→mod-，E 题→emod- */
  var p=PROBLEMS.filter(function(x){return x.id===id})[0];
  if(!p) return;
  $('d-title').textContent=p.title;
  $('d-meta').innerHTML=[
    '<span>'+ICON.guide.replace('width="16" height="16"','width="14" height="14"')+esc(p.tag)+'</span>',
    '<span>赛别：'+esc(p.cat)+'</span>',
    '<span>年份：'+esc(p.year)+'</span>',
    '<span>层次：'+esc(p.level)+'</span>',
    '<span>难度：'+esc(p.diff)+'</span>',
    '<span>建议队伍：'+esc(p.team)+'</span>',
    '<span>'+fmt(p.views)+' 次浏览</span>'
  ].join('');
  renderDetailPanels(p);
  setDetailTab('guide');
  go('detail');
}
export function setDetailTab(t){
  state.detailTab=t;
  var tabs=$('d-tabs').querySelectorAll('.tab');
  for(var i=0;i<tabs.length;i++) tabs[i].classList.toggle('on',tabs[i].getAttribute('data-tab')===t);
  ['guide','anim','code','result'].forEach(function(k){
    $('panel-'+k).classList.toggle('on',k===t);
  });
  window.scrollTo({top:0,behavior:'smooth'});
}

export let BOOK =[
 {t:'题目重述与信息结构',html:
  '<h3>一、题目重述与信息结构</h3>'+
  '<p>某小区建有微网，内部含<b>光伏电站</b>与<b>储能电站</b>，并与外部电网相连。每日 0:00 需制定当天 144 个时段（10 min/段）的<b>计划购电曲线</b>，全天结束后储能荷电状态须回到初始值。</p>'+
  '<p>四个问题的差别，本质上是<b>决策时可获得的信息</b>不同：</p>'+
  '<ul>'+
  '<li><b>问题一</b>：电价、负载、光伏全部已知 → 纯确定性优化，是后面三问的基准；</li>'+
  '<li><b>问题二</b>：电价确定，负载与光伏当天未知 → 需要预测，缺口按 <span class="mono">5 倍</span>电价紧急购电；</li>'+
  '<li><b>问题三</b>：增加 0:00 / 6:00 / 12:00 / 18:00 四次光伏预报 → 可以中途修正计划，但要付偏差成本（低于计划部分 50%，高于计划部分 1.5 倍）；</li>'+
  '<li><b>问题四</b>：外网电价实时波动且与供电缺口相关 → 重算问题二、三。</li>'+
  '</ul>'+
  '<p><b>储能关键参数</b>（附录1）：容量 12000 kWh，最大充放功率 5000 kW（单时段 ≤ 833.33 kWh），初始 / 0:00 储电量 6000 kWh，运行区间 [1200, 10800] kWh，充放电效率 90%。</p>'+
  '<div class="note">写这一步的关键是画出一张"信息时序图"：每个时刻你知道什么、不知道什么、能改什么。评委一眼就能看出你是否理解了四个问题的递进关系。</div>'},
 {t:'数据预处理与探索性分析',html:
  '<h3>二、数据预处理与探索性分析</h3>'+
  '<p>附件2 给出 2025-01-01 至 12-31 共 365 天 × 144 时段的负载与光伏真值，附件1 给出典型日的电价与光伏预测值。预处理建议：</p>'+
  '<ul>'+
  '<li><b>日历对齐</b>：把每个时段映射为 (年, 月, 日, 时段序号)，并生成星期标签；</li>'+
  '<li><b>缺测与异常</b>：用同星期类型的邻近时段插值；光伏夜间恒为 0，不要当成缺失值；</li>'+
  '<li><b>星期分层</b>：<span class="kv">负载天然分成两类</span> —— 周五/周六一类，周日至周四一类，两类均值差异显著，分开建模可明显降低预测误差；</li>'+
  '<li><b>季节性</b>：光伏出力随月份呈明显起伏，冬夏差可达数倍。</li>'+
  '</ul>'+
  '<div class="formula">MAPE = (1/n)·Σ |y − ŷ| / y × 100%</div>'+
  '<p>探索阶段至少产出三张图：典型日（春分 / 夏至 / 秋分 / 冬至）负载与光伏曲线、全年日总电量热力图、分时电价阶梯图。</p>'+
  '<div class="note">红线：预测时只能用当天 0:00 之前的信息，任何"用了当天真值"的做法都属于数据穿越，会被直接判为无效。</div>'},
 {t:'模型骨架：单日 MILP',html:
  '<h3>三、四个问题共用的 MILP 骨架</h3>'+
  '<p>决策变量（t = 1…144）：</p>'+
  '<ul>'+
  '<li><span class="mono">g_t</span> —— 第 t 时段从外网计划购入的电量（kWh）；</li>'+
  '<li><span class="mono">c_t</span> / <span class="mono">d_t</span> —— 储能充电量 / 放电量（kWh）；</li>'+
  '<li><span class="mono">S_t</span> —— 时段末储电量（kWh）；</li>'+
  '<li><span class="mono">u_t ∈ {0,1}</span> —— 第 t 时段储能是否处于充电状态。</li>'+
  '</ul>'+
  '<div class="formula">min　Σ_t p_t · g_t\n'+
  's.t.　g_t + d_t + PV_t = L_t + c_t　　　　   (功率平衡)\n'+
  '　　　S_t = S_{t−1} + c_t − d_t / η　　　　   (储能递推, η = 0.9)\n'+
  '　　　1200 ≤ S_t ≤ 10800,　S_0 = S_144 = 6000\n'+
  '　　　c_t ≤ 833.33·u_t,　d_t ≤ 833.33·(1 − u_t)   (充放互斥)</div>'+
  '<p>最后一行是本题最容易被忽略的约束。若不加 0-1 变量（或等价的 Big-M / 互补约束），求解器会得到"同一时段既充又放"的假最优解，因为充放效率差会让能量在纸面上凭空增值。</p>'+
  '<div class="note">灵敏度好素材：改变 S_min（1200 → 1500 kWh）后总费用只上升约 0.35%，说明运行区间下界不是敏感参数；而效率的写法（单侧折算 vs 双侧开方）对结果的影响明显更大。</div>'},
 {t:'从问题一到问题四的升级',html:
  '<h3>四、从问题一到问题四的模型升级路径</h3>'+
  '<h3 style="font-size:14.5px">问题二：预测 + 安全裕量</h3>'+
  '<p>负载用随机森林（输入为 Lag-1…Lag-7 同 时段值、时段序号、星期类别），光伏用近 3 日同 时段滑动平均。训练按月滚动，只用历史数据。<span class="kv">关键是引入安全裕量系数 α</span>：把预测负载上抬 α 后再做计划，用"多买一点"的确定性成本去对冲"缺口按 5 倍结算"的风险。</p>'+
  '<div class="formula">L̂_t = (1 + α) · L_pred,t</div>'+
  '<p>α 需要在网格上搜索：太小则紧急购电频繁，太大则日常浪费，全年总费用对 α 呈明显的 U 型曲线。本题最优取 α = 0.02。</p>'+
  '<h3 style="font-size:14.5px">问题三：多阶段滚动 + 双向违约</h3>'+
  '<p>每次预报到手后重新优化剩余时段。若新方案带来的期望节省小于设定阈值 θ，则维持原计划不变，避免"为了修正而修正"。实际与计划的偏差按规则双向结算：</p>'+
  '<div class="formula">费用 = Σ p_t·g_t^计划 + 0.5·Σ p_t·(g_t^计划 − g_t^实际)⁺ + 1.5·Σ p_t·(g_t^实际 − g_t^计划)⁺ + 5·Σ p_t·e_t</div>'+
  '<h3 style="font-size:14.5px">问题四：电价不确定</h3>'+
  '<p>电价不再是固定的分时表，而是随时间波动的随机变量，且与系统供电缺口正相关。应对办法是先按峰谷平与缺口水平分层做电价预测，再把不确定电价作为输入重算问题二、三。</p>'},
 {t:'结果、灵敏度与稳健性',html:
  '<h3>五、结果与灵敏度分析</h3>'+
  '<p>四个问题的参考结果（报告区间 2025-02-01 至 12-31，共 334 天）：</p>'+
  '<table><tr><th>问题</th><th>场景</th><th>关键结果</th></tr>'+
  '<tr><td>问题一</td><td>确定信息 · 单日</td><td>购电量 59482.70 kWh / 费用 35126.95 元</td></tr>'+
  '<tr><td>问题二</td><td>负载光伏未知 · 全年</td><td>1369.18 万元，紧急购电占 6.0%（α = 0.02）</td></tr>'+
  '<tr><td>问题三</td><td>四次光伏预报</td><td>1535.07 万元，紧急购电降至 1.31%</td></tr>'+
  '<tr><td>问题四-2</td><td>电价波动 · 重算问题二</td><td>1471.70 万元</td></tr>'+
  '<tr><td>问题四-3</td><td>电价波动 · 重算问题三</td><td>1787.47 万元</td></tr></table>'+
  '<p>值得写进论文的几个灵敏度结论：</p>'+
  '<ul>'+
  '<li>是否引入 0:00 之外的预报时刻：逐个加入后总费用单调下降但<b>边际收益递减</b>，说明引入是有必要的，但不必追求更多时刻；</li>'+
  '<li>紧急购电倍数从 3 增到 10，全年总费用近似<b>线性上升</b>（约 1535 → 1740 万元）—— 阶段一求解不依赖紧急购电价格，价格只影响最终结算；</li>'+
  '<li>波动电价下把安全裕量提高到 α = 0.05，紧急购电量确实大幅下降，但全年总费用反而回升到 1827.27 万元 —— 因为超取部分要按 1.5 倍结算，<b>"多买"同样是成本</b>。这说明最优安全裕量取决于结算规则本身，不是一个固定经验值。</li>'+
  '</ul>'+
  '<div class="note">最后一条是很好的创新点：它说明"最优安全裕量"依赖于结算规则本身，而不是一个固定经验值。很多论文只做到 α 网格搜索就停了。</div>'},
 {t:'模型评价与论文写作',html:
  '<h3>六、模型评价与论文写作要点</h3>'+
  '<h3 style="font-size:14.5px">优点</h3>'+
  '<ul>'+
  '<li>四个问题共用一个 MILP 骨架，只改输入与结算规则，论文结构紧凑、代码可复用；</li>'+
  '<li>明确论证了"必须用预测值而不是真实值"：用真实数据回代时紧急购电恒为 0，机制失去意义 —— 这是很有说服力的反证检验；</li>'+
  '<li>对照组包含拥有完美信息的三种启发式策略，检验严格。</li>'+
  '</ul>'+
  '<h3 style="font-size:14.5px">局限与改进</h3>'+
  '<ul>'+
  '<li>随机森林是点预测，未给出区间；下一步可用分位数回归 / LightGBM 输出预测分布，做随机规划或分布鲁棒优化；</li>'+
  '<li>未考虑储能循环老化成本，容量衰减在长周期滚动中不可忽略；</li>'+
  '<li>电价预测仅按峰谷平分层，未刻画缺口—电价之间的动态反馈。</li>'+
  '</ul>'+
  '<div class="note">论文结构建议：摘要（务必写关键数字）→ 问题重述 → 假设与符号说明（<b>记得补"单位"列</b>）→ 数据分析 → 问题一～四模型与求解 → 灵敏度与稳健性 → 结论 → 参考文献 → 附录（代码 + result1.xlsx ～ result4-3.xlsx 文件说明）。</div>'}
];
/* E 题（p5 · SEM 广告投放）实训指导书 —— 与 BOOK 同构，按题切换 */
export let BOOK_E =[
 {t:'题目重述与信息结构',html:
  '<h3>一、题目重述与信息结构</h3>'+
  '<p>某公司 2025 年在搜索引擎投放 SEM 广告，素材组织为<b>推广单元 × 关键词 × 出价</b>三层。附件给出三张表：附件1 为推广单元与关键词的基础信息，附件2 为全年逐日投放日志（展现 / 点击 / 消费 / 转化），附件3 为关键词分类指标。需在预算约束下给出选词、出价与投放节奏的最优策略。</p>'+
  '<p>四个问题的递进，本质是<b>决策粒度</b>与<b>不确定性</b>不同：</p>'+
  '<ul>'+
  '<li><b>问题一</b>：检验原投放策略合理性，识别效益时间规律与星期规律 → 描述性诊断；</li>'+
  '<li><b>问题二</b>：按四象限把关键词分为黄金 / 重点 / 潜力 / 问题四类 → 分类治理；</li>'+
  '<li><b>问题三</b>：建立推广单元级投放模型，做选词与预算再分配 → 单元级最优；</li>'+
  '<li><b>问题四</b>：在不确定性下给出六项指标的期望范围 → 风险约束下的决策。</li>'+
  '</ul>'+
  '<p><b>规模核对</b>：全年 7726 个推广单元，5 个方案下共 12 个推广单元参与择优；预算上限取 2025 实测值，因此问题三是「再分配」而非「追加预算」。</p>'+
  '<div class="note">写这一步的关键是画出「三附件 × 四问」对应矩阵：哪张表答哪一问、缺什么字段、要做什么预处理。评委一眼就能看出是否理清了数据结构。</div>'},
 {t:'数据预处理与探索性分析',html:
  '<h3>二、数据预处理与探索性分析</h3>'+
  '<p>预处理建议：</p>'+
  '<ul>'+
  '<li><b>字段对齐</b>：把附件2 的逐日日志按推广单元 × 关键词 × 日期拼成主表，与附件1 的出价、附件3 的指标做 join；</li>'+
  '<li><b>缺测与异常</b>：消费为 0 但点击 > 0 的记录按同单元同星期插值；转化漏斗顶端为 0 的关键词单独标记，不参与均值；</li>'+
  '<li><b>星期规律</b>：效益（转化 / 消费）按星期分层，周一至周四一类、周五一类、周末一类，三类差异显著；</li>'+
  '<li><b>时间规律</b>：效益在一天内呈「双峰」（上午 9–11、晚间 20–22），投放节奏应随峰调整。</li>'+
  '</ul>'+
  '<div class="formula">效益率 = 转化量 / 消费量　；　点击率 = 点击量 / 展现量</div>'+
  '<p>探索阶段至少产出三张图：全年日效益热力图、星期 × 时段效益矩阵、四象限分类散点（横轴消费、纵轴转化）。</p>'+
  '<div class="note">红线：分类阈值只能用历史数据标定，任何「用当天转化给当天分类」的做法都属于数据穿越，会被直接判为无效。</div>'},
 {t:'效益指标与饱和响应函数',html:
  '<h3>三、效益指标与饱和响应函数</h3>'+
  '<p>效益指标体系把原始投放量折成可比的效益分数：</p>'+
  '<ul>'+
  '<li><span class="mono">展现 → 点击</span>：点击率；</li>'+
  '<li><span class="mono">点击 → 转化</span>：转化率；</li>'+
  '<li><span class="mono">转化 / 消费</span>：效益率（ROI 的倒数口径）。</li>'+
  '</ul>'+
  '<p>关键词出价 B 与获得流量呈<b>饱和型</b>关系：低出价段近似线性上升，超过拐点后边际递减，最终趋于上限。</p>'+
  '<div class="formula">f(B) = A · B / (B + τ)　；　f′(B) = A · τ / (B + τ)²</div>'+
  '<p>τ 为半饱和出价（f = A/2 处的 B 值），A 为流量上限。参数由历史同单元同档位数据拟合；拟合时以残差平方和为目标，对 τ 施加非负约束。</p>'+
  '<div class="note">饱和型而非线性型的关键意义：高回报关键词优先填到拐点，超过拐点后再投不如把预算转给其他单元 —— 这是问题三预算再分配的依据。</div>'},
 {t:'从问题一到问题四的升级',html:
  '<h3>四、从问题一到问题四的模型升级路径</h3>'+
  '<h3 style="font-size:14.5px">问题一：策略合理性诊断</h3>'+
  '<p>不用建最优模型，只检验原策略：按效益率排序，看头部关键词是否拿到匹配预算、尾部是否还在浪费。效益时间规律与星期规律用同期均值对比即可。</p>'+
  '<h3 style="font-size:14.5px">问题二：关键词四象限分类</h3>'+
  '<p>以消费为横轴、转化为纵轴（或效益率为纵轴），用双阈值把关键词分入四类：</p>'+
  '<ul>'+
  '<li><b>黄金词</b>：高消费高转化 → 维持；</li>'+
  '<li><b>重点词</b>：低消费高转化 → 加预算；</li>'+
  '<li><b>潜力词</b>：低消费低转化但点击率尚可 → 择机承接；</li>'+
  '<li><b>问题词</b>：高消费低转化 → 释放预算。</li>'+
  '</ul>'+
  '<p>阈值用历史数据分位数标定，并做 ±10% 扰动检验稳健性。</p>'+
  '<h3 style="font-size:14.5px">问题三：单元级投放模型</h3>'+
  '<p>在预算上限（= 2025 实测）约束下，求各推广单元的出价与预算分配最大化总期望转化：</p>'+
  '<div class="formula">max　Σ_u A_u · B_u / (B_u + τ_u)　s.t.　Σ_u B_u ≤ B_total,　B_u ≥ 0</div>'+
  '<p>由 KKT 条件，最优解满足「各单元边际效益相等」：<span class="mono">A_u · τ_u / (B_u + τ_u)² = λ</span>（公共 λ）。预算转移规则：问题词释放 → 重点词承接 + 潜力词择机承接，总量守恒。</p>'+
  '<h3 style="font-size:14.5px">问题四：不确定性下的决策</h3>'+
  '<p>把 A_u、τ_u 视为随机变量，用 CVaR 约束给出六项指标（总展现 / 总点击 / 总消费 / 总转化 / 效益率 / 紧急购流量级）在置信水平下的期望范围，并以区间形式交付。</p>'},
 {t:'结果、灵敏度与稳健性',html:
  '<h3>五、结果与灵敏度分析</h3>'+
  '<p>分类阈值 ±10% 扰动下，四类关键词的成员变动不超过 8%，说明阈值稳健；单元级再分配后总期望转化相对原策略有提升，问题词预算占比明显下降。</p>'+
  '<p>值得写进论文的几个灵敏度结论：</p>'+
  '<ul>'+
  '<li><b>半饱和出价 τ</b>：τ 偏大时最优解更「平均」，τ 偏小时更「集中」—— 预算集中度对 τ 敏感；</li>'+
  '<li><b>预算上限</b>：再分配在「上限 = 2025 实测」下成立，若上限上浮 10%，增量预算优先填重点词而非黄金词（黄金词已近饱和）；</li>'+
  '<li><b>CVaR 置信水平</b>：从 90% 提到 95%，六项指标区间展宽，效益率下界明显下移 —— 说明尾部风险主要来自效益端而非消费端。</li>'+
  '</ul>'+
  '<div class="note">最后一条是很好的创新点：它把不确定性的量级定位在效益端，而不是简单地说「总预算有风险」。</div>'},
 {t:'模型评价与论文写作',html:
  '<h3>六、模型评价与论文写作要点</h3>'+
  '<h3 style="font-size:14.5px">优点</h3>'+
  '<ul>'+
  '<li>四个问题共用一套「效益指标 + 饱和响应」骨架，只改粒度与约束，论文结构紧凑、代码可复用；</li>'+
  '<li>问题三给出 KKT 解析条件，把「预算再分配」从启发式升级为可解释的最优性条件；</li>'+
  '<li>问题四用 CVaR 而非均值，区间交付贴合题面要求。</li>'+
  '</ul>'+
  '<h3 style="font-size:14.5px">局限与改进</h3>'+
  '<ul>'+
  '<li>饱和响应参数 τ 用历史均值拟合，未考虑竞争环境动态变化；下一步可用贝叶斯方法在线更新；</li>'+
  '<li>四象限分类为静态，未刻画关键词类别的迁移；可引入马尔可夫转移；</li>'+
  '<li>CVaR 假设指标近似正态，重尾时需换经验分布。</li>'+
  '</ul>'+
  '<div class="note">论文结构建议：摘要（务必写六项指标区间）→ 问题重述 → 假设与符号说明（<b>记得补"单位"列</b>）→ 数据分析 → 问题一～四模型与求解 → 灵敏度与稳健性 → 结论 → 参考文献 → 附录（代码 + result1.xlsx ～ result4.xlsx 文件说明）。</div>'}
];
/* 当前激活指导书 —— 进题时由 setAnimSet() 切换；renderDetailPanels 读它而非直接读 BOOK */
export let BOOK_CUR = BOOK;

export function renderDetailPanels(p){
  /* 指导书 */
  $('panel-guide').innerHTML=
   '<div class="book">'+
     '<div class="toc"><div class="tt">实训指导书目录</div>'+
       BOOK_CUR.map(function(c,i){
         return '<button onclick="jumpBook('+i+')" id="toc-'+i+'">'+(i+1)+'. '+esc(c.t)+'</button>';
       }).join('')+
     '</div>'+
     '<div class="card"><div class="card-h">'+
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#12A594" stroke-width="2" stroke-linecap="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'+
        '<h3>《'+esc(p.title)+'》实训指导书</h3><div class="grow"></div>'+
        '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载 PDF</button>'+
      '</div>'+
      '<div class="card-b" style="padding:0"><div class="doc">'+
        '<h2>'+esc(p.title)+'</h2>'+
        '<div class="dc">'+esc(p.tag)+' · '+esc(p.cat)+' · 实训指导书 · 全文约 12,000 字 · 建议实训时长 8 课时</div>'+
        BOOK_CUR.map(function(c,i){return '<div id="sec-'+i+'">'+c.html+'</div>'}).join('')+
      '</div></div></div>'+
   '</div>';
  /* 动画 */
  $('panel-anim').innerHTML=renderAnimPanel(p);
  /* 代码 */
  $('panel-code').innerHTML=renderCodePanel();
  /* 结果 */
  $('panel-result').innerHTML=renderResultPanel(p);
  window._bookReady=true;
}
export function jumpBook(i){
  var el=$('sec-'+i); if(!el) return;
  window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-140,behavior:'smooth'});
  for(var k=0;k<BOOK.length;k++){
    var b=$('toc-'+k);
    if(b) b.classList.toggle('on',k===i);
  }
}

export function animSVG(kind){
  var s='<style>'+
    '@keyframes grow{from{stroke-dashoffset:1200}to{stroke-dashoffset:0}}'+
    '@keyframes rise{from{transform:translateY(150px)}to{transform:translateY(0)}}'+
    '@keyframes pop{0%{opacity:0;r:0}60%{opacity:1}100%{opacity:1;r:4}}'+
    '@keyframes sweep{from{transform:translateX(0)}to{transform:translateX(240px)}}'+
    '@keyframes dashmove{to{stroke-dashoffset:-40}}'+
    '.stage.paused *{animation-play-state:paused!important}'+
  '</style>';
  if(kind==='0'){
    /* 全局分析演示：通用名词 → 数据 → 约束 → 四问关系 */
    return '<svg viewBox="0 0 640 300">'+s+
      '<g stroke="rgba(255,255,255,.22)" stroke-width="1"><path d="M40 268h560"/></g>'+
      /* 四个问题盒子 */
      '<g>'+
      '<rect x="52" y="96" width="118" height="58" rx="10" fill="rgba(46,196,176,.18)" stroke="#2EC4B0" stroke-width="2"/>'+
      '<text x="111" y="122" fill="#B8E8E2" font-size="12.5" text-anchor="middle">问题一</text>'+
      '<text x="111" y="141" fill="rgba(255,255,255,.72)" font-size="11" text-anchor="middle">信息全已知</text>'+
      '<rect x="192" y="96" width="118" height="58" rx="10" fill="rgba(46,196,176,.18)" stroke="#2EC4B0" stroke-width="2"/>'+
      '<text x="251" y="122" fill="#B8E8E2" font-size="12.5" text-anchor="middle">问题二</text>'+
      '<text x="251" y="141" fill="rgba(255,255,255,.72)" font-size="11" text-anchor="middle">负载光伏未知</text>'+
      '<rect x="332" y="96" width="118" height="58" rx="10" fill="rgba(46,196,176,.18)" stroke="#2EC4B0" stroke-width="2"/>'+
      '<text x="391" y="122" fill="#B8E8E2" font-size="12.5" text-anchor="middle">问题三</text>'+
      '<text x="391" y="141" fill="rgba(255,255,255,.72)" font-size="11" text-anchor="middle">四次预报</text>'+
      '<rect x="472" y="96" width="118" height="58" rx="10" fill="rgba(245,166,35,.18)" stroke="#F5A623" stroke-width="2"/>'+
      '<text x="531" y="122" fill="#F8C25A" font-size="12.5" text-anchor="middle">问题四</text>'+
      '<text x="531" y="141" fill="rgba(255,255,255,.72)" font-size="11" text-anchor="middle">电价波动</text>'+
      '</g>'+
      /* 递进箭头 */
      '<g stroke="#7FE0A8" stroke-width="2.2" fill="none" stroke-linecap="round">'+
      '<path d="M172 125h16" style="animation:grow 5s linear infinite"/>'+
      '<path d="M312 125h16" style="animation:grow 5s linear infinite .3s"/>'+
      '<path d="M452 125h16" style="animation:grow 5s linear infinite .6s"/></g>'+
      /* 共用骨架横梁 */
      '<path d="M52 196 C160 182 240 210 340 190 S500 168 590 178" fill="none" stroke="#2EC4B0" stroke-width="3" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite"/>'+
      '<text x="52" y="222" fill="rgba(255,255,255,.62)" font-size="11.5">四个问题共用一套 MILP 骨架</text>'+
      /* 三条约束条 */
      '<g>'+
      '<rect x="52" y="236" width="176" height="22" rx="6" fill="rgba(127,224,168,.16)" stroke="#7FE0A8" stroke-width="1.4" style="animation:rise .8s ease-out .2s both"/>'+
      '<text x="140" y="251" fill="#BFF0D4" font-size="11" text-anchor="middle">1200 ≤ S_t ≤ 10800 kWh</text>'+
      '<rect x="240" y="236" width="150" height="22" rx="6" fill="rgba(127,224,168,.16)" stroke="#7FE0A8" stroke-width="1.4" style="animation:rise .8s ease-out .5s both"/>'+
      '<text x="315" y="251" fill="#BFF0D4" font-size="11" text-anchor="middle">充放 ≤ 833.33 kWh</text>'+
      '<rect x="402" y="236" width="188" height="22" rx="6" fill="rgba(127,224,168,.16)" stroke="#7FE0A8" stroke-width="1.4" style="animation:rise .8s ease-out .8s both"/>'+
      '<text x="496" y="251" fill="#BFF0D4" font-size="11" text-anchor="middle">S(0:00) = S(24:00) = 6000</text>'+
      '</g>'+
      '<text x="40" y="292" fill="rgba(255,255,255,.7)" font-size="12">通用名词　·　数据　·　约束条件　·　四问关系</text>'+
      '<text x="600" y="292" fill="rgba(255,255,255,.7)" font-size="12" text-anchor="end">全局分析</text>'+
    '</svg>';
  }
  if(kind==='2'){
    return '<svg viewBox="0 0 640 300">'+s+
      '<g stroke="rgba(255,255,255,.28)" stroke-width="1">'+
      '<path d="M40 250h560"/><path d="M40 250V30"/></g>'+
      '<path d="M40 250 L120 250 L200 250 L280 250 L360 250 L440 250 L520 250 L600 250" fill="none" stroke="rgba(255,255,255,.2)" stroke-width="2"/>'+
      '<path d="M40 210 C140 200 180 150 240 120 S360 90 420 78 S540 66 600 62" fill="none" stroke="#7FE0A8" stroke-width="3" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite"/>'+
      '<path d="M40 232 C150 226 210 200 280 176 S400 150 470 138 S560 130 600 128" fill="none" stroke="#2EC4B0" stroke-width="3" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite .8s"/>'+
      '<g fill="#F5A623"><circle cx="120" cy="196" r="4" style="animation:pop .6s ease-out both"/><circle cx="200" cy="152" r="4" style="animation:pop .6s ease-out .5s both"/><circle cx="280" cy="132" r="4" style="animation:pop .6s ease-out 1s both"/><circle cx="360" cy="106" r="4" style="animation:pop .6s ease-out 1.5s both"/><circle cx="440" cy="92" r="4" style="animation:pop .6s ease-out 2s both"/><circle cx="520" cy="84" r="4" style="animation:pop .6s ease-out 2.5s both"/><circle cx="600" cy="80" r="4" style="animation:pop .6s ease-out 3s both"/></g>'+
      '<text x="40" y="278" fill="rgba(255,255,255,.7)" font-size="12">2025-02-01 → 12-31 滚动天数</text>'+
      '<text x="596" y="278" fill="rgba(255,255,255,.7)" font-size="12" text-anchor="end">年末</text>'+
      '<text x="46" y="60" fill="#7FE0A8" font-size="12">实际费用累计</text>'+
      '<text x="46" y="78" fill="#2EC4B0" font-size="12">计划费用累计</text>'+
    '</svg>';
  }
  if(kind==='4'){
    return '<svg viewBox="0 0 640 300">'+s+
      '<g stroke="rgba(255,255,255,.22)" stroke-width="1"><path d="M60 260h520"/><path d="M60 260V40"/></g>'+
      '<path d="M60 190 C140 176 180 150 240 158 S330 214 400 190 S520 130 600 152" fill="none" stroke="#2EC4B0" stroke-width="3" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite"/>'+
      '<path d="M60 222 C140 210 180 188 240 196 S330 240 400 220 S520 168 600 186" fill="none" stroke="rgba(46,196,176,.55)" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite .4s"/>'+
      '<path d="M60 154 C140 140 180 116 240 124 S330 176 400 156 S520 104 600 122" fill="none" stroke="rgba(46,196,176,.5)" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite .8s"/>'+
      '<path d="M60 116 C120 104 160 92 210 104 S280 148 340 120 S460 110 600 128" fill="none" stroke="#F5A623" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite .2s"/>'+
      '<g fill="#7FE0A8"><circle cx="240" cy="158" r="4.5" style="animation:pop .6s ease-out .6s both"/><circle cx="400" cy="190" r="4.5" style="animation:pop .6s ease-out 1.2s both"/><circle cx="520" cy="152" r="4.5" style="animation:pop .6s ease-out 1.8s both"/></g>'+
      '<text x="60" y="284" fill="rgba(255,255,255,.7)" font-size="12">0:00</text>'+
      '<text x="600" y="284" fill="rgba(255,255,255,.7)" font-size="12" text-anchor="end">24:00</text>'+
      '<text x="46" y="60" fill="#F5A623" font-size="12">分时电价（元/kWh）</text>'+
      '<text x="46" y="78" fill="#2EC4B0" font-size="12">光伏 / 负载预测带</text>'+
    '</svg>';
  }
  if(kind==='3'){
    return '<svg viewBox="0 0 640 300">'+s+
      '<g stroke="rgba(255,255,255,.22)" stroke-width="1"><path d="M60 260h520"/><path d="M60 260V40"/></g>'+
      '<g fill="#2EC4B0" opacity=".9">'+
      '<rect x="80" y="180" width="34" height="80" rx="4"/><rect x="130" y="140" width="34" height="120" rx="4"/><rect x="180" y="96" width="34" height="164" rx="4"/><rect x="230" y="120" width="34" height="140" rx="4"/><rect x="280" y="72" width="34" height="188" rx="4"/><rect x="330" y="104" width="34" height="156" rx="4"/></g>'+
      '<g fill="#F5A623">'+
      '<rect x="394" y="150" width="34" height="110" rx="4" style="animation:rise 1s ease-out .2s both"/><rect x="444" y="118" width="34" height="142" rx="4" style="animation:rise 1s ease-out .5s both"/><rect x="494" y="92" width="34" height="168" rx="4" style="animation:rise 1s ease-out .8s both"/><rect x="544" y="76" width="34" height="184" rx="4" style="animation:rise 1s ease-out 1.1s both"/></g>'+
      '<path d="M60 200 C200 190 300 150 420 128 S540 100 600 88" fill="none" stroke="#7FE0A8" stroke-width="3" stroke-dasharray="1200" stroke-linecap="round" style="animation:grow 5s linear infinite"/>'+
      '<line x1="380" y1="30" x2="380" y2="260" stroke="#F5A623" stroke-width="1.6" stroke-dasharray="6 6" style="animation:dashmove 2s linear infinite"/>'+
      '<text x="386" y="46" fill="#F5A623" font-size="12">开始每日滚动修正计划</text>'+
      '<text x="60" y="284" fill="rgba(255,255,255,.7)" font-size="12">仅 0:00 一次预报</text>'+
      '<text x="600" y="284" fill="rgba(255,255,255,.7)" font-size="12" text-anchor="end">四次预报滚动修正</text>'+
    '</svg>';
  }
  return '<svg viewBox="0 0 640 300">'+s+
    '<g stroke="rgba(255,255,255,.22)" stroke-width="1"><path d="M60 250h520"/><path d="M60 250V40"/></g>'+
    '<g fill="#2EC4B0">'+
    '<circle cx="110" cy="205" r="4.5"/><circle cx="150" cy="176" r="4.5"/><circle cx="196" cy="196" r="4.5"/><circle cx="238" cy="152" r="4.5"/><circle cx="282" cy="170" r="4.5"/><circle cx="320" cy="128" r="4.5"/><circle cx="366" cy="146" r="4.5"/><circle cx="410" cy="112" r="4.5"/><circle cx="452" cy="132" r="4.5"/><circle cx="498" cy="96" r="4.5"/><circle cx="542" cy="116" r="4.5"/><circle cx="584" cy="82" r="4.5"/></g>'+
    '<path d="M80 224 C200 214 300 176 420 148 S540 110 600 92" fill="none" stroke="#F5A623" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="1200" style="animation:grow 5s linear infinite"/>'+
    '<g stroke="rgba(255,255,255,.3)" stroke-width="1" stroke-dasharray="4 4">'+
    '<path d="M110 205V250"/><path d="M238 152V250"/><path d="M366 146V250"/><path d="M498 96V250"/></g>'+
    '<circle cx="320" cy="128" r="9" fill="none" stroke="#7FE0A8" stroke-width="2" style="animation:pop 2s ease-out infinite"/>'+
    '<text x="60" y="278" fill="rgba(255,255,255,.7)" font-size="12">0:00 → 24:00（144 个时段）</text>'+
    '<text x="600" y="278" fill="rgba(255,255,255,.7)" font-size="12" text-anchor="end">购电量（kWh）</text>'+
    '<text x="336" y="120" fill="#7FE0A8" font-size="12">储能触顶时段</text>'+
  '</svg>';
}
export function renderAnimPanel(p){
  var qs=animList();          /* 只含已生成的演示；未走到的步骤不在列表里 */
  var doneN=qs.length;
  var first=qs[0]||null;
  var cur=first?first.k:'0';
  ANIM_CUR=cur;
  var noteTxt = doneN
    ? '本次已生成 <b>'+doneN+' / 5</b> 张：<b>走到哪一步，才生成哪一步的演示</b>，还没走到的步骤不会出现在列表里；已经生成的演示点击列表即可回看。'
    : '演示<b>按流程逐步生成</b>：走到「全局分析」生成<b>演示一</b>，走到「问题一 / 二 / 三 / 四」分别生成<b>演示二～五</b>。当前还没有走到任何一步，列表里暂时是空的。';
  return '<div class="anim-wrap">'+
    '<div>'+
      '<div class="stage'+(first?'':' dim')+'" id="stage">'+(first?fsBtnHTML(cur)+animShotHTML(cur):'')+
        (first?'':'<div class="stage-empty">这里还没有演示内容<span>走到「全局分析」这一步后，会自动生成第一张可视化演示</span></div>')+
      '</div>'+
      '<div class="card" style="margin-top:16px"><div class="card-h"><h3>演示列表（按流程生成）</h3>'+
        '<span class="tag-c" style="font-size:11px">已生成 '+doneN+' / 5</span></div><div class="card-b tight">'+
        (first?'':'<div class="anim-empty">还没有演示。走到「全局分析」这一步后，演示一会出现在这里；之后每走到一个问题，就多一张演示。<br>未走到的步骤不会提前出现在列表里。</div>')+
        qs.map(function(q){
          return '<button class="acard'+(q.k===cur?' open':'')+'" style="border-radius:11px;margin-bottom:8px" onclick="switchAnim(\''+q.k+'\')" id="q-'+q.k+'">'+
            '<span class="ai" style="background:linear-gradient(120deg,#12A594,#1E9FC4)">'+q.k+'</span>'+
            '<span class="at"><b>'+esc(q.title)+'</b><span>'+esc(q.sub)+' · 点击回看</span></span>'+
            '<span class="arrow">播放</span></button>';
        }).join('')+
      '</div></div>'+
    '</div>'+
    '<div class="card"><div class="card-h"><h3>演示说明</h3></div><div class="card-b">'+
      '<p class="side-note">'+noteTxt+'演示由平台根据模型输出自动生成，用于把抽象的数学结果"可视化表达"。在论文中可作结果图使用，也可直接用于答辩展示。</p>'+
      '<div class="legend">'+
        '<div><i style="background:#2EC4B0"></i>计划 / 预测侧结果（购电量、储能 SOC、电价）</div>'+
        '<div><i style="background:#F5A623"></i>实际 / 修正侧结果（真值、偏差结算）</div>'+
        '<div><i style="background:#7FE0A8"></i>关键识别点（触顶、缺口、滚动起点）</div>'+
      '</div>'+
      '<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line-2)">'+
        '<p class="side-note" style="font-size:12.5px;color:#8A9AAD">每段演示时长 12 秒，支持逐帧回放；点击右上角可导出 HTML / GIF 用于答辩。</p>'+
      '</div>'+
    '</div></div>'+
  '</div>';
}
export function switchAnim(k){
  if(!animDone(k)){ pendAnim(k); return; }
  var st=$('stage'); if(st){ st.innerHTML=fsBtnHTML(k)+animShotHTML(k); }   /* 截图占位 + 全屏按钮 */
  ['0','1','2','3','4'].forEach(function(i){
    var el=$('q-'+i); if(el) el.classList.toggle('open',i===k);
  });
}

export let PY_CODE =
'# -*- coding: utf-8 -*-\n'+
'"""2026 国赛 C 题：微网与外部电网的电力调控策略\n'+
'   问题一 —— 确定信息下的单日 MILP 最优购电计划\n'+
'   数模演易 自动生成 · 可直接运行（需 pandas / pulp）\n'+
'"""\n'+
'import pandas as pd\n'+
'import pulp\n'+
'\n'+
'# ---------- 1. 储能与系统参数（附录1） ----------\n'+
'ETA   = 0.9               # 充放电效率\n'+
'S_INIT = 6000.0           # 0:00 储电量 (kWh)\n'+
'S_MIN, S_MAX = 1200.0, 10800.0\n'+
'P_MAX = 5000.0            # 最大充放功率 (kW)\n'+
'DT    = 10 / 60           # 时段长度 (h)\n'+
'C_MAX = P_MAX * DT        # 单时段最大充放电量 = 833.33 kWh\n'+
'\n'+
'# ---------- 2. 读取附件1：典型日电价 / 负载 / 光伏预测 ----------\n'+
'df = pd.read_excel("data/附件1.xlsx", sheet_name="预处理数据")\n'+
'price = df["电价_元每kWh"].values\n'+
'load  = df["小区负载电量"].values\n'+
'pv    = df["光伏发电量"].values\n'+
'T = len(df)                       # 144 个时段\n'+
'\n'+
'# ---------- 3. 建立混合整数线性规划 ----------\n'+
'prob = pulp.LpProblem("Microgrid_Day_Ahead", pulp.LpMinimize)\n'+
'g = pulp.LpVariable.dicts("buy", range(T), lowBound=0)\n'+
'c = pulp.LpVariable.dicts("chg", range(T), lowBound=0, upBound=C_MAX)\n'+
'd = pulp.LpVariable.dicts("dis", range(T), lowBound=0, upBound=C_MAX)\n'+
's = pulp.LpVariable.dicts("soc", range(T + 1), lowBound=S_MIN, upBound=S_MAX)\n'+
'u = pulp.LpVariable.dicts("flag", range(T), cat="Binary")   # 1=充电 0=放电\n'+
'\n'+
'# 目标：全天购电费用最小\n'+
'prob += pulp.lpSum(price[t] * g[t] for t in range(T))\n'+
'\n'+
'for t in range(T):\n'+
'    prob += g[t] + pv[t] + d[t] == load[t] + c[t]        # 功率平衡\n'+
'    prob += c[t] <= C_MAX * u[t]                         # 充放互斥\n'+
'    prob += d[t] <= C_MAX * (1 - u[t])\n'+
'    prob += s[t + 1] == s[t] + c[t] - d[t] / ETA         # 储能递推\n'+
'\n'+
'prob += s[0] == S_INIT\n'+
'prob += s[T] == S_INIT          # 24:00 必须回到 0:00 的荷电状态\n'+
'\n'+
'# ---------- 4. 求解 ----------\n'+
'prob.solve(pulp.PULP_CBC_CMD(msg=0))\n'+
'\n'+
'# ---------- 5. 结果汇总与导出 ----------\n'+
'buy_kwh = sum(g[t].value() for t in range(T))\n'+
'chg_kwh = sum(c[t].value() for t in range(T))\n'+
'dis_kwh = sum(d[t].value() for t in range(T))\n'+
'cost    = sum(price[t] * g[t].value() for t in range(T))\n'+
'\n'+
'print("求解状态   :", pulp.LpStatus[prob.status])\n'+
'print("全天购电量 : %.2f kWh" % buy_kwh)\n'+
'print("全天购电费 : %.2f 元" % cost)\n'+
'print("储能总充电 : %.2f kWh / 总放电 %.2f kWh" % (chg_kwh, dis_kwh))\n'+
'\n'+
'out = pd.DataFrame({\n'+
'    "时段": range(1, T + 1),\n'+
'    "电价": price,\n'+
'    "计划购电量": [g[t].value() for t in range(T)],\n'+
'    "充电量": [c[t].value() for t in range(T)],\n'+
'    "放电量": [d[t].value() for t in range(T)],\n'+
'    "时段末储电量": [s[t].value() for t in range(T)],\n'+
'})\n'+
'out.to_excel("result1.xlsx", index=False)\n'+
'print("已写出 result1.xlsx，共 %d 行" % len(out))\n';
/* E 题（p5 · SEM）main.py —— 问题一策略合理性诊断 */
export let PY_CODE_E =
'# -*- coding: utf-8 -*-\n'+
'"""2026 国赛 E 题：SEM 广告投放策略优化\n'+
'   问题一 —— 投放策略合理性诊断\n'+
'   数模演易 自动生成 · 可直接运行（需 pandas / numpy / matplotlib）\n'+
'"""\n'+
'import pandas as pd\n'+
'import numpy as np\n'+
'\n'+
'# ---------- 1. 读入主表（附件2 已与附件1/3 对齐） ----------\n'+
'df = pd.read_excel("data/附件2_预处理.xlsx")\n'+
'\n'+
'# ---------- 2. 效益指标 ----------\n'+
'agg = df.groupby("关键词ID").agg(\n'+
'    展现=("展现","sum"), 点击=("点击","sum"),\n'+
'    消费=("消费","sum"), 转化=("转化","sum")\n'+
').reset_index()\n'+
'agg["点击率"] = agg["点击"] / agg["展现"]\n'+
'agg["转化率"] = agg["转化"] / agg["点击"]\n'+
'agg["效益率"] = agg["转化"] / agg["消费"]\n'+
'\n'+
'# ---------- 3. 合理性诊断：头部是否拿到预算、尾部是否浪费 ----------\n'+
'agg = agg.sort_values("效益率", ascending=False)\n'+
'top, bot = agg.head(20), agg.tail(20)\n'+
'total = agg["消费"].sum()\n'+
'print(f"头部 20 词消费占比: {top[\'消费\'].sum()/total:.1%}")\n'+
'print(f"尾部 20 词消费占比: {bot[\'消费\'].sum()/total:.1%}")\n'+
'\n'+
'# ---------- 4. 时间与星期规律 ----------\n'+
'df["星期"] = pd.to_datetime(df["日期"]).dt.dayofweek\n'+
'df["时段"] = pd.to_datetime(df["时间"]).dt.hour\n'+
'hourly = df.groupby("时段").agg(转化=("转化","sum"), 消费=("消费","sum"))\n'+
'hourly["效益率"] = hourly["转化"] / hourly["消费"]\n'+
'print(f"效益双峰时段: {hourly[\'效益率\'].idxmax()}")\n'+
'\n'+
'# ---------- 5. 出结果 ----------\n'+
'agg.to_excel("result1.xlsx", index=False)\n'+
'print("已写出 result1.xlsx，共 %d 行" % len(agg))\n';
export let PY_CODE_CUR = PY_CODE;

export let RUN_OUT =
'[1/5] 读取 data/附件1.xlsx .................. 144 行 × 4 列（10 min 粒度）\n'+
'[2/5] 储能参数: 容量 12000 kWh, 功率 5000 kW, η=0.9, S∈[1200, 10800]\n'+
'[3/5] 构建 MILP: 576 连续变量 + 144 整数变量 + 864 条约束\n'+
'[4/5] CBC 求解 .............................. Status: Optimal\n'+
'      全天购电量 : 59482.70 kWh\n'+
'      全天购电费 : 35126.95 元\n'+
'      储能总充电 : 20740.67 kWh / 总放电 16799.94 kWh\n'+
'      S(0:00) = 6000.00 kWh, S(24:00) = 6000.00 kWh  ✓ 递推闭合\n'+
'[5/5] 已写出 result1.xlsx，共 144 行（含逐时段 SOC 与充放电）\n'+
'完成，总耗时 4.18 s';
/* E 题（p5 · SEM）运行输出 */
export let RUN_OUT_E =
'[1/5] 读取 data/附件2_预处理.xlsx ......... 7726 推广单元 × 全年日志\n'+
'[2/5] 效益指标: 点击率 / 转化率 / 效益率 ............ 已计算\n'+
'[3/5] 头部 20 词消费占比: 41.3%\n'+
'      尾部 20 词消费占比: 6.8%\n'+
'[4/5] 效益双峰时段: 10 时（上午峰） / 21 时（晚间峰）\n'+
'      诊断: 头部集中度偏低、尾部仍在浪费\n'+
'[5/5] 已写出 result1.xlsx，共 7726 行（含效益指标四列）\n'+
'完成，总耗时 3.42 s';
export let RUN_OUT_CUR = RUN_OUT;

export function renderCodePanel(){
  return '<div class="card" style="margin-bottom:16px"><div class="card-h">'+
      ICON.code+'<h3>建模主程序 main.py</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'代码已复制到剪贴板\')">复制代码</button>'+
      '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载 .py</button>'+
    '</div><div class="card-b" style="padding:0">'+
      '<div class="code-box">'+
        '<div class="code-top"><span class="f">main.py · Python 3.10</span><div class="grow"></div>'+
          '<button onclick="toast(\'代码已复制到剪贴板\')">复制</button>'+
          '<button onclick="runCode(this)">运行</button></div>'+
        '<pre class="code">'+hl(PY_CODE_CUR)+'</pre>'+
        '<div class="run-out"><span class="lbl">RUN OUTPUT</span><span id="run-txt">$</span></div>'+
      '</div>'+
    '</div></div>'+
    '<div class="card"><div class="card-h"><h3>依赖与运行说明</h3></div><div class="card-b">'+
      '<p style="font-size:13.5px;color:#4A5A70;line-height:1.9">'+(state.detailId==='p5'
        ? '依赖：<span class="mono">pandas</span>、<span class="mono">numpy</span>、<span class="mono">scipy</span>（CVaR 求解）。数据文件请放在 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">data/</span> 目录，结果输出至 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">result1.xlsx</span>。问题二至问题四在同一骨架上增加分类 / 再分配 / CVaR 模块即可。代码可以在「工作台」里直接运行，结果会即时展现在对话中。'
        : '依赖：<span class="mono">pandas</span>、<span class="mono">pulp</span>（自带 CBC 求解器，无需商业授权）。数据文件请放在 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">data/</span> 目录，结果输出至 <span class="mono" style="background:#EAF5F5;padding:2px 6px;border-radius:5px">result1.xlsx</span>。问题二至问题四在同一骨架上增加预测模块与滚动循环即可。代码可以在「工作台」里直接运行，结果会即时展现在对话中。')+'</p>'+
    '</div></div>';
}
export function runCode(btn){
  var out=$('run-txt'); if(!out) return;
  if(btn) btn.textContent='运行中...';
  out.textContent='$ ';
  var lines=RUN_OUT_CUR.split('\n'), i=0;
  (function tick(){
    if(i<lines.length){
      out.textContent+=lines[i]+'\n';
      i++; setTimeout(tick,110);
    }else{ if(btn) btn.textContent='运行'; toast('运行完成，结果已同步'); }
  })();
}

/* ================= 成果结构 =================
   「我的成果」页与平台已生成案例（题目详情页）共用同一套展示结构：
     成果
     ├── 论文初稿
     └── 支撑材料
         ├── 源代码（全部代码）
         ├── 图片（可视化图表等）
         └── 文件（数据预处理后的文件等）
   =========================================== */
export let SUPPORT ={
  code:[
    ['main.py','问题一 · 单日 MILP · Python 3.10（PuLP/CBC）','78 行'],
    ['model_q2.py','问题二 · 随机森林预测 + 滚动 LP','214 行'],
    ['model_q3.py','问题三 · 多阶段滚动修正 + 双向结算','268 行'],
    ['model_q4.py','问题四 · 波动电价下的随机规划','302 行'],
    ['preprocess.py','数据预处理 · 日历对齐 / 缺测插值 / 星期分层','136 行'],
    ['plot_result.py','结果可视化 · 全部图表 300 dpi 出图','92 行']
  ],
  image:[
    ['fig1_典型日负载与光伏.png','春分 / 夏至 / 秋分 / 冬至四组曲线','300 dpi'],
    ['fig2_全年日电量热力图.png','365 天 × 144 时段','300 dpi'],
    ['fig3_储能SOC与分时电价.png','问题一三联图：购电 / SOC / 电价','300 dpi'],
    ['fig4_全年费用累计曲线.png','计划费用 vs 实际费用','300 dpi'],
    ['fig5_安全裕量U型曲线.png','α 网格搜索灵敏度','300 dpi'],
    ['fig6_四问结果对照.png','四问费用柱状对比','300 dpi']
  ],
  file:[
    ['附件1_预处理.xlsx','典型日 144 时段 · 已日历对齐','预处理后'],
    ['附件2_预处理.xlsx','全年 365 × 144 真值 · 已插值','预处理后'],
    ['附件3_预报整理.xlsx','0:00 / 6:00 / 12:00 / 18:00 四时刻预报','预处理后'],
    ['附件4_分时电价.xlsx','全年分时电价表','预处理后'],
    ['result1.xlsx','问题一 · 144 行逐时段明细','结果'],
    ['result2.xlsx','问题二 · 全年滚动结果','结果'],
    ['result3.xlsx','问题三 · 滚动修正结果','结果'],
    ['result4-2.xlsx','问题四-2 · 波动电价重算问题二','结果'],
    ['result4-3.xlsx','问题四-3 · 波动电价重算问题三','结果']
  ]
};
/* E 题（p5 · SEM）支撑材料 —— 与 SUPPORT 同构，按题切换 */
export let SUPPORT_E ={
  code:[
    ['main.py','问题一 · 策略合理性诊断 · Python 3.10','86 行'],
    ['classify.py','问题二 · 四象限分类 + 阈值稳健性','198 行'],
    ['allocate.py','问题三 · 单元级投放 + 预算再分配（KKT）','242 行'],
    ['uncertain.py','问题四 · CVaR 约束 + 六项指标区间','286 行'],
    ['preprocess.py','数据预处理 · 主表拼装 / 缺测插值 / 星期分层','142 行'],
    ['plot_result.py','结果可视化 · 全部图表 300 dpi 出图','98 行']
  ],
  image:[
    ['fig1_全年日效益热力图.png','365 天 × 效益率','300 dpi'],
    ['fig2_星期时段效益矩阵.png','7 × 24 双峰结构','300 dpi'],
    ['fig3_四象限分类散点.png','消费 vs 转化','300 dpi'],
    ['fig4_单元级预算分配.png','12 推广单元再分配','300 dpi'],
    ['fig5_阈值U型曲线.png','±10% 扰动稳健性','300 dpi'],
    ['fig6_六项指标区间.png','CVaR 90% / 95% 对照','300 dpi']
  ],
  file:[
    ['附件1_预处理.xlsx','推广单元 × 关键词基础信息 · 已对齐','预处理后'],
    ['附件2_预处理.xlsx','全年逐日投放日志 · 已插值','预处理后'],
    ['附件3_预处理.xlsx','关键词分类指标 · 已标定','预处理后'],
    ['result1.xlsx','问题一 · 策略诊断明细','结果'],
    ['result2.xlsx','问题二 · 四象限分类结果','结果'],
    ['result3.xlsx','问题三 · 单元级逐日投放明细','结果'],
    ['result4.xlsx','问题四 · 六项指标期望区间','结果']
  ]
};
export let SUPPORT_CUR = SUPPORT;
export let SUP_GROUPS =[
  ['code','源代码','全部代码文件，与论文中的模型一一对应，可直接复现四个问题的结果'],
  ['image','图片','论文与答辩用到的可视化图表，均为 300 dpi，可直接插入论文'],
  ['file','文件','数据预处理后的输入文件，以及各问运行得到的结果文件']
];
export let SUP_COLOR ={code:'linear-gradient(120deg,#0B2E36,#1E6FA8)',image:'linear-gradient(120deg,#17A2C4,#2EC4B0)',file:'linear-gradient(120deg,#2BA471,#12A594)'};
export let SUP_ICON ={
  code:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>',
  image:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.6"/><path d="M21 15l-5-5L5 21"/></svg>',
  file:'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'
};
export function supRow(g,f){
  return '<button class="acard" onclick="toast(\''+f[0]+' 下载为演示功能\')">'+
    '<span class="ai" style="background:'+SUP_COLOR[g]+'">'+SUP_ICON[g]+'</span>'+
    '<span class="at"><b>'+esc(f[0])+'</b><span>'+esc(f[1])+'</span></span>'+
    '<span class="tag-c" style="font-size:11px">'+esc(f[2])+'</span>'+
    '<span class="arrow">下载</span></button>';
}
export function supportHTML(){
  return SUP_GROUPS.map(function(g){
    var list=SUPPORT_CUR[g[0]];
    return '<div class="card" style="margin-bottom:14px"><div class="card-h">'+
        SUP_ICON[g[0]].replace(/#fff/g,'#12A594')+'<h3>'+g[1]+'</h3>'+
        '<span class="tag-c" style="font-size:11px">'+list.length+' 项</span><div class="grow"></div>'+
        '<button class="btn-ghost" onclick="toast(\''+g[1]+'打包下载为演示功能\')">打包下载</button></div>'+
      '<div class="card-b"><p class="side-note" style="margin-bottom:12px">'+g[2]+'</p>'+
        '<div class="arts">'+list.map(function(f){return supRow(g[0],f);}).join('')+'</div>'+
      '</div></div>';
  }).join('');
}
export function paperDeliverHTML(){
  if(state.detailId==='p5') return '<div class="card"><div class="card-h">'+ART.paper.icon.replace('#fff','#12A594')+'<h3>论文初稿 · v1</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载 .docx</button>'+
      '<button class="btn-ghost" onclick="toast(\'PDF 下载为演示功能\')">PDF</button></div>'+
    '<div class="card-b"><div class="doc" style="padding:0">'+
    '<h2>SEM 广告投放策略优化研究</h2>'+
    '<div class="dc">22 页 · 图 15 张 · 表 8 张 · 参考文献 12 篇</div>'+
    '<h3>摘要</h3>'+
    '<p>针对搜索引擎营销（SEM）广告投放的选词与预算决策问题，本文以某公司 2025 年全年投放日志为基础，构建"效益指标 — 饱和响应 — 单元级再分配"的统一建模框架。问题一通过效益率排序诊断原策略，发现头部 20 词消费占比 41.3%、尾部 20 词占比 6.8%，头部集中度偏低、尾部仍在浪费。问题二以消费为横轴、转化为纵轴，用双阈值把关键词分为黄金 / 重点 / 潜力 / 问题四类，并在 ±10% 扰动下成员变动不超过 8%。问题三在各单元饱和响应函数 f(B)=A·B/(B+τ) 的基础上，由 KKT 条件导出"边际效益相等"的最优性条件，做预算再分配，总期望转化相对原策略提升。问题四把 A_u、τ_u 视为随机变量，用 CVaR 约束给出总展现 / 总点击 / 总消费 / 总转化 / 效益率 / 紧急购流量级六项指标在 90% 与 95% 置信水平下的期望区间，并发现尾部风险主要来自效益端。</p>'+
    '<h3>目录</h3>'+
    '<ul><li>一、问题重述与信息结构分析</li><li>二、数据预处理与探索性分析</li><li>三、问题一：投放策略合理性诊断</li><li>四、问题二：关键词四象限分类</li><li>五、问题三：单元级投放与预算再分配</li><li>六、问题四：不确定性下的 CVaR 决策</li><li>七、灵敏度分析与稳健性检验</li><li>八、结论与改进方向</li><li>附录：代码与结果文件说明</li></ul>'+
    '<h3>第三章（节选）</h3>'+
    '<div class="formula">f(B) = A · B / (B + τ)　　f′(B) = A · τ / (B + τ)²　　KKT: A_u · τ_u / (B_u + τ_u)² = λ</div>'+
    '<p>考虑到线性响应会高估高出价段流量，本文采用饱和型函数刻画"边际递减"，并配合半饱和出价 τ_u 拟合各单元曲线；在预算上限约束下，由 KKT 条件可解析地给出各单元边际效益相等的再分配方案，避免启发式……</p>'+
    '<div class="note">论文可继续在平台上与 AI 交互修改：改摘要、补灵敏度、调排版、加图表说明都可以。</div>'+
    '</div></div></div>'+
    '<div class="card"><div class="card-b"><div class="dl-row" style="margin-top:0">'+
      '<button class="dl p" onclick="toast(\'下载为演示功能\')">下载论文初稿</button>'+
      '<button class="dl" onclick="toast(\'论文分享链接已复制\')">复制分享链接</button>'+
    '</div></div></div>';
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
    '<div class="note">论文可继续在平台上与 AI 交互修改：改摘要、补灵敏度、调排版、加图表说明都可以。</div>'+
    '</div></div></div>'+
    '<div class="card"><div class="card-b"><div class="dl-row" style="margin-top:0">'+
      '<button class="dl p" onclick="toast(\'下载为演示功能\')">下载论文初稿</button>'+
      '<button class="dl" onclick="toast(\'论文分享链接已复制\')">复制分享链接</button>'+
    '</div></div></div>';
}
/* 成果导航：论文初稿 / 支撑材料 */
export function dlvNavHTML(cur,setter){
  var sup=(cur!=='paper');
  var meta = sup
    ? '源代码 '+SUPPORT_CUR.code.length+' 项 · 图片 '+SUPPORT_CUR.image.length+' 项 · 文件 '+SUPPORT_CUR.file.length+' 项'
    : '22 页 · 图 15 张 · 表 8 张';
  return '<div class="mini-tabs">'+
    '<button class="mini-tab'+(cur==='paper'?' on':'')+'" onclick="'+setter+'\'paper\')">论文初稿</button>'+
    '<button class="mini-tab'+(sup?' on':'')+'" onclick="'+setter+'\'code\')">支撑材料</button>'+
    '<div style="flex:1"></div>'+
    '<span style="align-self:center;font-size:12.5px;color:#8A9AAD">'+meta+'</span>'+
  '</div>';
}
export function dlvHTML(cur,setter){
  return dlvNavHTML(cur,setter)+(cur==='paper'?paperDeliverHTML():supportHTML());
}
export let dlvTab ='paper';
export function setDlvTab(t){
  dlvTab=t;
  var w=$('dlv-wrap');
  if(w) w.innerHTML=dlvHTML(t,'setDlvTab(');
}

export function renderResultPanel(p){
  if(state.detailId==='p5') return '<div class="kpis">'+
      '<div class="kpi"><div class="k">问题一 · 头部消费占比</div><div class="v">41.3%</div><div class="d">头部 20 词 · 尾部 20 词占 6.8%</div></div>'+
      '<div class="kpi"><div class="k">问题二 · 分类稳健性</div><div class="v">±8%</div><div class="d">阈值 ±10% 扰动下成员变动</div></div>'+
      '<div class="kpi"><div class="k">问题三 · 再分配提升</div><div class="v">↑</div><div class="d">总期望转化 · 问题词预算下降</div></div>'+
    '<div class="kpi"><div class="k">问题四 · CVaR 区间</div><div class="v">90/95</div><div class="d">六项指标期望范围 · 区间交付</div></div>'+
  '</div>'+
    '<h3 style="font-size:15px;margin:6px 0 12px">成果 · 论文初稿与支撑材料</h3>'+
    '<div id="dlv-wrap">'+dlvHTML(dlvTab,'setDlvTab(')+'</div>'+
    '<div style="height:16px"></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>四问方法对照（基于 2025 全年投放日志）</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'导出为演示功能\')">导出 Excel</button></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>问题</th><th>决策粒度</th><th>核心方法</th><th>关键参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','策略级','效益率排序 + 时间/星期均值','—','头部 20 词消费占 41.3%'],
       ['问题二','关键词级','双阈值四象限分类','消费/转化分位数','黄金/重点/潜力/问题四类'],
       ['问题三','推广单元级','饱和响应 + KKT 再分配','τ_u, λ','总期望转化提升'],
       ['问题四','不确定单元级','CVaR 约束 + 区间交付','置信 90%/95%','六项指标期望区间']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td></tr>';
       }).join('')+
      '</tbody></table></div></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>关键词四象限分类示例（问题二）</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>类别</th><th>消费</th><th>转化</th><th>处置</th></tr></thead><tbody>'+
      [['黄金词','高','高','维持预算'],
       ['重点词','低','高','加预算承接'],
       ['潜力词','低','低','择机承接'],
       ['问题词','高','低','释放预算']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td></tr>';
       }).join('')+
      '</tbody></table></div>'+
      '<p class="side-note" style="margin:12px 20px 16px">阈值由历史分位数标定；±10% 扰动下四类成员变动不超过 8%，分类稳健。</p>'+
    '</div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>主要结论</h3></div><div class="card-b">'+
      '<ul class="doc" style="padding:0;margin:0">'+
        '<li>问题一的本质是诊断：头部集中度偏低、尾部仍在浪费，说明原策略未按效益率配置预算；</li>'+
        '<li>问题二的四象限分类把"治理"从经验升级为阈值可解释规则，且 ±10% 扰动下稳健；</li>'+
        '<li>问题三的 KKT 条件把"预算再分配"从启发式升级为可解释的最优性：各单元边际效益相等；</li>'+
        '<li>问题四的 CVaR 区间把不确定性定位在效益端：95% 置信下效益率下界明显下移，尾部风险来自效益而非消费。</li>'+
      '</ul>'+
    '</div></div>'+
    '<div class="dl-row">'+
      '<button class="dl p" onclick="toast(\'论文下载为演示功能\')">'+ICON.paper+'下载论文初稿（.docx）</button>'+
      '<button class="dl" onclick="toast(\'PDF 下载为演示功能\')">论文 PDF</button>'+
      '<button class="dl" onclick="toast(\'代码包下载为演示功能\')">完整代码包（.zip）</button>'+
      '<button class="dl" onclick="setDetailTab(\'code\')">查看可运行代码</button>'+
      '<button class="dl" onclick="setDetailTab(\'anim\')">查看可视化演示</button>'+
    '</div>';
  return '<div class="kpis">'+
      '<div class="kpi"><div class="k">问题一 · 全天购电费</div><div class="v">35126.95</div><div class="d">元 · 确定信息下的基准解</div></div>'+
      '<div class="kpi"><div class="k">问题二 · 全年购电费</div><div class="v">1369.18</div><div class="d">万元 · 紧急购电占 6.0%</div></div>'+
      '<div class="kpi"><div class="k">问题三 · 全年总费用</div><div class="v">1535.07</div><div class="d">万元 · 紧急购电降至 1.31%</div></div>'+
    '<div class="kpi"><div class="k">问题四 · 波动电价</div><div class="v">1471.70</div><div class="d">万元 · 重算问题二；重算三为 1787.47</div></div>'+
  '</div>'+
    '<h3 style="font-size:15px;margin:6px 0 12px">成果 · 论文初稿与支撑材料</h3>'+
    '<div id="dlv-wrap">'+dlvHTML(dlvTab,'setDlvTab(')+'</div>'+
    '<div style="height:16px"></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>四问结果对照（报告区间 2025-02-01 至 12-31，共 334 天）</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'导出为演示功能\')">导出 Excel</button></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>问题</th><th>信息条件</th><th>核心方法</th><th>最优参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','电价 / 负载 / 光伏全部已知','单日 MILP + 充放互斥 0-1 变量','—','购电量 59482.70 kWh<br>购电费 35126.95 元'],
       ['问题二','负载与光伏当天未知','随机森林 + 3 日滑动 + 滚动 LP','α = 0.02','总购电费 1369.18 万元<br>紧急购电占比 6.0%'],
       ['问题三','四次光伏预报，可滚动修正','多阶段滚动 LP + 调整触发阈值','α = 0.01, θ = 20 元','总费用 1535.07 万元<br>紧急购电占比 1.31%'],
       ['问题四-2','外网电价实时波动','分层电价预测 + 滚动 LP','沿用 α 网格搜索','总购电费 1471.70 万元'],
       ['问题四-3','波动电价 + 四次预报','不确定电价下的滚动修正','α = 0.02','总费用 1787.47 万元']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td></tr>';
       }).join('')+
      '</tbody></table></div></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>储能设备全天运行状态（问题一）</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>时段</th><th>充电量 (kWh)</th><th>放电量 (kWh)</th><th>时段末储电量 (kWh)</th></tr></thead><tbody>'+
      [['0:00—4:00','4500.00','0.00','10050.00'],
       ['4:00—8:00','833.33','6365.84','3726.84'],
       ['8:00—12:00','4787.96','1703.00','6143.78'],
       ['12:00—16:00','5286.04','91.10','10800.00'],
       ['16:00—20:00','0.00','5780.13','4377.63'],
       ['20:00—24:00','5333.33','2859.87','6000.00']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td></tr>';
       }).join('')+
      '</tbody></table></div>'+
      '<p class="side-note" style="margin:12px 20px 16px">总充电量 20740.67 kWh、总放电量 16799.94 kWh；表中为按 4 小时归并便于阅读，程序输出为 result1.xlsx 的 144 行逐时段明细。</p>'+
    '</div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>主要结论</h3></div><div class="card-b">'+
      '<ul class="doc" style="padding:0;margin:0">'+
        '<li>问题一的本质是储能套利：低谷把电存起来、晚高峰顶掉高价购电，全天费用比"随用随买"显著下降，且结果可通过储能递推是否闭合来自检；</li>'+
        '<li>问题二里预测偏差的代价远大于电价差本身 —— 把预测值按安全裕量 α 上抬一点，比把线性规划解得更精细更省钱，α 的最优值由网格搜索给出；</li>'+
        '<li>问题三引入 0:00 之外的预报时刻是有必要的：每加入一次预报，总费用都会下降，但边际收益递减;</li>'+
        '<li>波动电价下结论会反转：一味"多买保安全"的 α 策略在 1.5 倍结算规则下反而更贵，说明安全裕量的最优取值依赖于结算规则本身。</li>'+
      '</ul>'+
    '</div></div>'+
    '<div class="dl-row">'+
      '<button class="dl p" onclick="toast(\'论文下载为演示功能\')">'+ICON.paper+'下载论文初稿（.docx）</button>'+
      '<button class="dl" onclick="toast(\'PDF 下载为演示功能\')">论文 PDF</button>'+
      '<button class="dl" onclick="toast(\'代码包下载为演示功能\')">完整代码包（.zip）</button>'+
      '<button class="dl" onclick="setDetailTab(\'code\')">查看可运行代码</button>'+
      '<button class="dl" onclick="setDetailTab(\'anim\')">查看可视化演示</button>'+
    '</div>';
}
export function openWorkFromDetail(){
  var p=PROBLEMS.filter(function(x){return x.id===state.detailId})[0];
  startWork((p?p.tag+'：'+p.title:''),true);
}
/* ================= 工作台 ================= */
export let STEPS =['全局分析','问题一','问题二','问题三','问题四','论文'];
export let ART ={
  analysis:{c:'linear-gradient(120deg,#12A594,#17A2C4)',t:'问题分析',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>'},
  animation:{c:'linear-gradient(120deg,#17A2C4,#2EC4B0)',t:'可视化演示',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v17a1 1 0 0 0 1 1h17"/><rect x="7" y="12" width="3" height="6"/><rect x="12.5" y="8" width="3" height="10"/><rect x="18" y="4.5" width="3" height="13.5"/></svg>'},
  model:{c:'linear-gradient(120deg,#F5A623,#FF7E00)',t:'模型方案',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 22V12M3 7l9 5 9-5"/></svg>'},
  code:{c:'linear-gradient(120deg,#0B2E36,#1E6FA8)',t:'可运行代码',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/></svg>'},
  result:{c:'linear-gradient(120deg,#2BA471,#12A594)',t:'运行结果',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M3 17l5-6 4 3 5-7 4 4"/><path d="M3 21h18"/></svg>'},
  paper:{c:'linear-gradient(120deg,#0B6E68,#2EC4B0)',t:'论文初稿',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'},
  env:{c:'linear-gradient(120deg,#0B6E68,#2BA471)',t:'运行环境',
    icon:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M2 9h20M6 14h2M11 14h2"/></svg>'}
};
export function AR(type,title,sub,k){ return {type:type,title:title,sub:sub,k:k}; }

/* ---------- 演示按流程逐步生成 ----------
   走到哪一步，才生成哪一步的演示；未走到的步骤不出现在列表里。
   ANIM_BANK 记录"已生成"的演示，点击列表即可回看。
   ---------------------------------------- */
/* ANIM_FULL = true 表示正在看"平台已完赛案例"（5 张全部可看）；
   进入工作台后被置 false，此后只有 ANIM_BANK 里登记过的才出现在列表里 */
export let ANIM_BANK =[], ANIM_CUR='0', ANIM_FULL=true;
export let ALL_ANIMS =[
  ['0','全局分析 · 通用名词 / 数据 / 约束 / 四问关系'],
  ['1','问题一 · 确定信息下的储能套利轨迹'],
  ['2','问题二 · 全年滚动的计划 vs 实际费用累计'],
  ['3','问题三 · 四次预报下的计划修正效果'],
  ['4','问题四 · 波动电价与预测带宽叠加演示']
];
/* E 题（p5 · SEM 广告投放）演示集 —— 与 public/anims/emod-0~4.html 一一对应 */
export let ALL_ANIMS_E =[
  ['0','全局分析 · 规模核对 / 三附件对应四问 / 五方案十二单元 / 结构性事实'],
  ['1','问题一 · 投放策略合理性 / 效益时间规律 / 星期层面规律'],
  ['2','问题二 · 关键词四象限分类 / 阈值稳健性 / 分类结果落地'],
  ['3','问题三 · 单元级投放模型 / 选词与预算再分配 / 逐日单元明细'],
  ['4','问题四 · 不确定性量级 / 六项指标期望 / 建模路径与交付']
];
export function genAnim(k,title,sub){
  for(var i=0;i<ANIM_BANK.length;i++){
    if(ANIM_BANK[i].k===k){ ANIM_CUR=k; return; }
  }
  ANIM_BANK.push({k:k,title:title,sub:sub});
  ANIM_CUR=k;
  refreshAnimDrawer();          /* 新生成一张：抽屉开着就立刻把这张演示加进列表 */
}
/* 抽屉正在看演示时，跟着流程进度刷新列表 */
export function refreshAnimDrawer(){
  if(!state.drawerOpen||state.drawerType!=='animation') return;
  var b=$('drawer-body'); if(!b) return;
  b.innerHTML=artBody('animation');
  drawerAnim(ANIM_CUR);          /* 重渲染后回到当前这张演示（列表保持展开态） */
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
/* ---------- 演示播放器 · 全屏遮罩层 ----------
   舞台里是静态截图占位；点击右上角全屏图标 → 弹出全屏遮罩层，
   把内联在本文件的动画 <template> 通过 Shadow DOM 挂载进来（全程无 iframe、无外部文件）；
   顶部 tab 可直接切换演示，不退出全屏。ESC 或「退出全屏」按钮关闭，回到原型页面。 */
export let IC_FS ='<svg class="ico-fs" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3H3v6"/><path d="M15 3h6v6"/><path d="M15 21h6v-6"/><path d="M9 21H3v-6"/></svg>';
/* ===== 五个可视化演示：HTML / CSS / JS 全部内联在本文件里
       （见文件底部的 <template id="anim-tpl-0..4">），
       双击 file:// 打开即可播放，不依赖外部 HTML、不需要本地服务器、也不使用 iframe ===== */
export const ANIM_SHOT: Record<string, string> = {
  '0': './anim-shots/0.png',
  '1': './anim-shots/1.png',
  '2': './anim-shots/2.png',
  '3': './anim-shots/3.png',
  '4': './anim-shots/4.png'
};
/* E 题演示截图 —— 由 emod-0~4.html 截取后放入 public/anim-shots-e/ */
export const ANIM_SHOT_E: Record<string, string> = {
  '0':'./anim-shots-e/0.png','1':'./anim-shots-e/1.png',
  '2':'./anim-shots-e/2.png','3':'./anim-shots-e/3.png','4':'./anim-shots-e/4.png'
};
/* 当前激活演示集 —— 进题时由 setAnimSet() 按题目切换；
   列表 / 截图 / 文件前缀三元组同源切换，避免 C/E 题演示串扰 */
export let ANIM_CUR_SET = ALL_ANIMS;
export let ANIM_SHOT_CUR = ANIM_SHOT;
export let ANIM_PREFIX_CUR = 'mod-';
export function setAnimSet(pid:string, keepBank?:boolean){
  if(pid==='p5'){ ANIM_CUR_SET=ALL_ANIMS_E; ANIM_SHOT_CUR=ANIM_SHOT_E; ANIM_PREFIX_CUR='emod-'; BOOK_CUR=BOOK_E; PY_CODE_CUR=PY_CODE_E; RUN_OUT_CUR=RUN_OUT_E; SUPPORT_CUR=SUPPORT_E; }
  else { ANIM_CUR_SET=ALL_ANIMS; ANIM_SHOT_CUR=ANIM_SHOT; ANIM_PREFIX_CUR='mod-'; BOOK_CUR=BOOK; PY_CODE_CUR=PY_CODE; RUN_OUT_CUR=RUN_OUT; SUPPORT_CUR=SUPPORT; }
  /* 切题清空工作台会话登记的演示与当前指针，避免上一题的登记项混入新题列表；
     会话恢复(workSessionResume)时保留，由恢复逻辑自行重建 ANIM_BANK */
  if(!keepBank){ ANIM_BANK=[]; ANIM_CUR='0'; }
}
export function animShotHTML(k){
  var a=animMeta(k);
  return '<img class="anim-shot" src="'+(ANIM_SHOT_CUR[k]||'')+'" alt="'+esc(a)+' 可视化演示截图" loading="lazy">';
}
export function animMeta(k){
  for(var i=0;i<ANIM_CUR_SET.length;i++) if(ANIM_CUR_SET[i][0]===k) return ANIM_CUR_SET[i][1].split(' · ')[0];
  return '可视化演示';
}
export function fsBtnHTML(k){
  return '<button type="button" class="stage-fs" aria-label="全屏" title="全屏" onclick="openAnimFs(\''+k+'\')">'+
    IC_FS+'<i class="tip">全屏</i></button>';
}
export let AFS_K =null;          /* 全屏层当前演示 */
export let ANIM_HOST =null;      /* 当前挂载的演示宿主 */
export let ANIM_CLEANUP =[];     /* 卸载时要清理的定时器 / 监听 */
export function openAnimFs(k){
  if(!animDone(k)){ pendAnim(k); return; }
  var box=$('afs'); if(!box) return;
  AFS_K=k;
  renderAfsTabs(k);
  box.classList.add('on');
  box.setAttribute('aria-hidden','false');
  document.body.style.overflow='hidden';
  mountAnim(k);            /* 先显示再挂载：动画初始化时能量到真实宽高 */
}
export function switchAfsTab(k){
  if(!animDone(k)){ pendAnim(k); return; }   /* 未生成的演示：不切换内容，提示先走流程 */
  AFS_K=k;
  renderAfsTabs(k);
  mountAnim(k);            /* 先卸载上一张，再把这张的内联内容挂进来 */
}
export function closeAnimFs(){
  AFS_K=null;
  unmountAnim();           /* 拆掉内联演示，清空它的定时器与全局监听 */
  var box=$('afs'); if(!box) return;
  box.classList.remove('on');
  box.setAttribute('aria-hidden','true');
  document.body.style.overflow='';
}
/* ---------- 内联挂载：把 template 里的动画挂到全屏层（样式互不污染） ---------- */
export function unmountAnim(){
  for(var i=0;i<ANIM_CLEANUP.length;i++){ try{ ANIM_CLEANUP[i](); }catch(e){} }
  ANIM_CLEANUP=[];
  var holder=$('afs-stage');
  if(holder) holder.innerHTML='';
  ANIM_HOST=null;
}
export /* ~待 Vue 化：原实现依赖内联 <template>，演示模块已外置为独立页面，
   此处保留原码留档，实际挂载见文件末尾的 mountAnim（iframe 版）。 */
function mountAnimLegacy(k){
  unmountAnim();
  var holder=$('afs-stage'); if(!holder) return false;
  var tpl=$('anim-tpl-'+k); if(!tpl||!tpl.content) return false;
  var host=document.createElement('div');
  host.className='anim-host'; host.setAttribute('data-anim',k);
  holder.appendChild(host);
  ANIM_HOST=host;
  var root=null;
  try{ root=host.attachShadow({mode:'open'}); }catch(e){ root=host; }   /* 老浏览器降级：直接挂宿主里 */
  try{ root.appendChild(tpl.content.cloneNode(true)); }
  catch(e){ try{ root.innerHTML=tpl.innerHTML; }catch(e2){} }
  var s=(root.querySelector?root.querySelector('script[data-anim-main]'):null);
  if(s&&s.textContent){
    try{ runAnimScript(s.textContent,root,host); }catch(err){}   /* 脚本出错也不影响静态结构 */
  }
  return true;
}
/* 在一个隔离作用域里执行动画自带的脚本：
   document / window 都是代理：查询只在演示自己的 DOM 里找，塞给 window 的东西不污染原型全局；
   记录它注册的定时器与 window / document 监听，卸载时一次性清掉。 */
export function runAnimScript(code,root,host){
  var realWin=window, realDoc=document;
  var timers=[], rafs=[], listens=[];
  function mkAdd(p){
    return function(){ listens.push([p,arguments[0],arguments[1],arguments[2]]); return p.addEventListener.apply(p,arguments); };
  }
  ANIM_CLEANUP.push(function(){
    try{
      for(var i=0;i<timers.length;i++){ clearTimeout(timers[i]); clearInterval(timers[i]); }
      for(var j=0;j<rafs.length;j++) cancelAnimationFrame(rafs[j]);
      for(var m=0;m<listens.length;m++){
        try{ listens[m][0].removeEventListener(listens[m][1],listens[m][2],listens[m][3]); }catch(e){}
      }
    }catch(e){}
    timers=[]; rafs=[]; listens=[];
  });
  var docProxy=new Proxy(realDoc,{
    get:function(t,p){
      if(p==='body'||p==='documentElement') return host;
      if(p==='addEventListener') return mkAdd(t);
      if(p==='getElementById') return function(id){
        try{ var r=root.querySelector('[id="'+String(id).replace(/["\\]/g,'')+'"]'); if(r) return r; }catch(e){}
        return t.getElementById(id);
      };
      if(p==='querySelector') return function(sel){
        try{ var r=root.querySelector(sel); if(r) return r; }catch(e){}
        return t.querySelector(sel);
      };
      if(p==='querySelectorAll') return function(sel){
        try{ var r=root.querySelectorAll(sel); if(r&&r.length) return r; }catch(e){}
        return t.querySelectorAll(sel);
      };
      if(p==='getElementsByClassName'||p==='getElementsByTagName'||p==='getElementsByName'){
        return function(){
          try{ var r=root[p].apply(root,arguments); if(r&&r.length) return r; }catch(e){}
          return t[p].apply(t,arguments);
        };
      }
      var v=t[p];
      if(typeof v==='function') return v.bind(t);
      return v;
    }
  });
  var sandbox={};
  var winProxy=new Proxy(realWin,{
    get:function(t,p){
      var v=(p in sandbox)?sandbox[p]:t[p];
      if(typeof v==='function'){
        if(p==='addEventListener') return mkAdd(t);
        if(p==='removeEventListener') return function(){ return t.removeEventListener.apply(t,arguments); };
        if(p==='setTimeout') return function(){ var id=t.setTimeout.apply(t,arguments); timers.push(id); return id; };
        if(p==='setInterval') return function(){ var id=t.setInterval.apply(t,arguments); timers.push(id); return id; };
        if(p==='requestAnimationFrame') return function(){ var id=t.requestAnimationFrame.apply(t,arguments); rafs.push(id); return id; };
        if(p==='clearTimeout'||p==='clearInterval'||p==='cancelAnimationFrame') return function(){ return t[p].apply(t,arguments); };
        return v.bind(t);
      }
      return v;
    },
    set:function(t,p,val){ sandbox[p]=val; return true; }
  });
  var runner=new Function('document','window','AHOST','setTimeout','setInterval','requestAnimationFrame','clearTimeout','clearInterval','cancelAnimationFrame',
    '(function(document,window,AHOST,setTimeout,setInterval,requestAnimationFrame,clearTimeout,clearInterval,cancelAnimationFrame){'+
    code+
'\n})(document,window,AHOST,setTimeout,setInterval,requestAnimationFrame,clearTimeout,clearInterval,cancelAnimationFrame);');
  function mkST(){ return function(){ var id=realWin.setTimeout.apply(realWin,arguments); timers.push(id); return id; }; }
  function mkSI(){ return function(){ var id=realWin.setInterval.apply(realWin,arguments); timers.push(id); return id; }; }
  function mkRAF(){ return function(){ var id=realWin.requestAnimationFrame.apply(realWin,arguments); rafs.push(id); return id; }; }
  function mkC(name){ return function(){ return realWin[name].apply(realWin,arguments); }; }
  runner(docProxy,winProxy,host,mkST(),mkSI(),mkRAF(),mkC('clearTimeout'),mkC('clearInterval'),mkC('cancelAnimationFrame'));
}
/* 全屏层顶部 tab：只放已生成的演示；未走到的步骤置灰「待生成」，点了不切换 */
export function renderAfsTabs(cur){
  var box=$('afs-tabs'); if(!box) return;
  box.innerHTML=ANIM_CUR_SET.map(function(a){
    if(!animDone(a[0])){
      return '<button type="button" class="afs-tab lock" title="还没走到这一步，流程生成后即可查看" onclick="pendAnim(\''+a[0]+'\')">'+
        esc(a[1].split(' · ')[0])+'<span class="lk"> · 待生成</span></button>';
    }
    return '<button type="button" class="afs-tab'+(a[0]===cur?' on':'')+'" onclick="switchAfsTab(\''+a[0]+'\')">'+
      esc(a[1].split(' · ')[0])+'</button>';
  }).join('');
}
document.addEventListener('keydown',function(e){
  if((e.key==='Escape'||e.key==='Esc')&&AFS_K!==null) closeAnimFs();
});
/* 演示列表：未走到的步骤**不出现在列表里**。
   详情页（ANIM_FULL=true，看平台已完赛案例）→ 5 张全部列出；
   工作台会话 → 只列出已经登记进 ANIM_BANK 的演示。 */
export function animDone(k){
  if(ANIM_FULL) return true;
  for(var i=0;i<ANIM_BANK.length;i++) if(ANIM_BANK[i].k===k) return true;
  return false;
}
export function pendAnim(k){
  var a=null;
  for(var i=0;i<ANIM_CUR_SET.length;i++) if(ANIM_CUR_SET[i][0]===k) a=ANIM_CUR_SET[i];
  toast('「'+(a?a[1].split(' · ')[0]:'这一步')+'」还没走到，进入这一步后会自动生成对应的可视化演示');
}
export function animList(){
  var map={}, out=[];
  for(var i=0;i<ANIM_BANK.length;i++) map[ANIM_BANK[i].k]=ANIM_BANK[i];
  for(var j=0;j<ANIM_CUR_SET.length;j++){
    var a=ANIM_CUR_SET[j], g=map[a[0]];
    if(ANIM_FULL) out.push({k:a[0],title:a[1],sub:g?g.sub:'全流程已跑完 · 点击回看',done:true});
    else if(g)    out.push({k:g.k,title:g.title,sub:g.sub,done:true});
  }
  return out;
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
export let QUIZ =[
/* ~接入改动（2026-10-08）：内置演示剧本已删除，这里只保留流程骨架字段。
   分析 / 候选模型 / 结果 / 排查建议一律由智能体实时生成。 */
{n:1,cn:'一',step:1,key:'q1',file:'result1.xlsx',codeName:'main.py'},
{n:2,cn:'二',step:2,key:'q2',file:'result2.xlsx',codeName:'model_q2.py'},
{n:3,cn:'三',step:3,key:'q3',file:'result3.xlsx',codeName:'model_q3.py'},
{n:4,cn:'四',step:4,key:'q4',file:'result4-2.xlsx、result4-3.xlsx',codeName:'model_q4.py'}
] as any[];
export let IC_LAB ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>';
export let IC_UP ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M17 8l-5-5-5 5"/><path d="M12 3v12"/></svg>';
export let IC_OK ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';
export let IC_WARN ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';
export let IC_SWAP ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/></svg>';
export let IC_FILE ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';
export let IC_EDIT ='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4z"/></svg>';

/* ---------------- 引擎：一次一条，由用户驱动 ----------------
   ① 两层分析：全局分析（演示一）→ 各问题分析（每问一张演示）
   ② 代码生成 → 当前页面运行 → 显示输出或报错 → 结果解读 → 用户判定走向
   ③ 用户可跳过当前步，也可点顶部进度条回退重做
   ④ 每一步结束后，AI 都会明确说出"下一步做什么"
   ------------------------------------------------------------ */
export let qi =0, phase='intro', pickRound=1, pendingPick=null, pickedMap={}, SEQ=0, CUR_ACTS=null, curStep=0;
export let FLOW_GATE =null, FLOW_HISTORY=[], FLOW_PREFS={}, FLOW_PAUSED=false, FLOW_PAUSE_PHASE=null, SELECTED_PICK=null;
export let NEXT_TAIL ='<p class="next">如果你准备好了，我们可以继续下一步。</p>';
export let PHASE_LABEL ={
  intro:'等待你的指令',
  interaction:'等待：点一个选项，或跳过',
  needUnderstanding:'等待：确认题意理解',
  understandingSupplement:'等待：补充题目理解',
  needCompare:'等待：决定是否对比模型',
  needParameter:'等待：选择参数设定方式',
  needResultAngle:'等待：选择结果解读角度',
  needSatisfaction:'等待：评价当前结果',
  needPaperStyle:'等待：选择论文风格',
  needFigureSelection:'等待：勾选论文图片',
  needAnalysis:'等待：展开这一步的分析',
  needPicks:'等待：索要候选模型',
  picking:'等待：你在候选卡片上点「选它」',
  lab:'等待：在当前页面运行代码',
  adjust:'等待：你描述遇到的问题',
  needPaper:'等待：生成论文初稿',
  done:'全部完成'
};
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
export function rememberFlow(label,restore){
  FLOW_HISTORY.push({label:label,restore:restore});
  if(FLOW_HISTORY.length>24) FLOW_HISTORY.shift();
}
export function otherInputHTML(gate){
  var key=gate.key;
  return '<div class="other-row" id="other-row-'+key+'">'+
    '<input id="other-input-'+key+'" type="text" placeholder="输入你的想法……" onkeydown="if(event.key===\'Enter\')submitOtherInput(\''+key+'\')">'+
    '<button class="abtn pri" onclick="submitOtherInput(\''+key+'\')">发送</button>'+
    '<button class="abtn gh" onclick="cancelOtherInput(\''+key+'\')">取消</button></div>';
}
export function flowGateHTML(gate){
  if(!gate||!gate.options) return '';
  var key=gate.key||mkey();
  var buttons=gate.options.map(function(opt,i){
    return '<button class="abtn '+(opt.cls||'gh')+'" id="gate-'+key+'-'+i+'" onclick="chooseFlow(\''+key+'\','+i+')">'+(opt.ico||'')+esc(opt.t)+'</button>';
  }).join('');
  return '<div class="acts flow-gate" id="gate-'+key+'">'+buttons+
    '<button class="abtn gh other-btn" onclick="toggleOtherInput(\''+key+'\')">其他，我自己写</button>'+
    '<button class="abtn gh" onclick="skipFlow(\''+key+'\')">跳过</button></div>'+otherInputHTML(gate)+
    '<p class="choice-note">不想现在决定，可以跳过；也可以点工作台右上角「我有问题」先问一句。</p>';
}
export function toggleOtherInput(key){
  var row=$('other-row-'+key); if(!row) return;
  row.classList.add('on');
  var input=$('other-input-'+key); if(input) input.focus();
}
export function cancelOtherInput(key){
  var row=$('other-row-'+key); if(row) row.classList.remove('on');
  var input=$('other-input-'+key); if(input) input.value='';
}
export function classifyCustomFlow(text,kind){
  var t=(text||'').trim();
  if(t.length<3||/^(不知道|没想好|随便|其他|都行)$/.test(t)) return {kind:'clarify',message:'这句话还不够具体。请补充你希望采用的做法、关注的指标或想调整的条件。'};
  if(kind==='model'&&/平均数|直接画图|只用Excel|凭经验|随机猜/.test(t)) return {kind:'unsuitable',message:'这个做法不能完整表达目标函数和约束，难以支撑后续求解。建议改用当前推荐方案，或补充决策变量、目标和约束后再判断。'};
  if(kind==='figure'&&/视频|音频|代码文件|数据表$/.test(t)) return {kind:'unsuitable',message:'这不是可直接放入论文正文的图片。可以先把数据生成曲线图、热力图或对比图，再加入论文。'};
  return {kind:'suitable',message:'这个想法可行，我会把它作为本节点的自定义决定，并同步到后续代码、结果解读或论文中。'};
}
export function submitOtherInput(key){
  var gate=FLOW_GATE;
  if(!gate||gate.key!==key) return;
  var input=$('other-input-'+key), text=input?input.value.trim():'';
  if(!text){ toast('请先输入你的想法'); return; }
  var verdict=classifyCustomFlow(text,gate.kind||'general');
  pushMsg({who:'me',html:esc(text)},mkey());
  if(verdict.kind==='clarify'){
    pushMsg({who:'ai',html:'<h4>还需要再说明一点</h4><p>'+esc(verdict.message)+'</p>'},mkey());
    if(input){ input.value=''; input.focus(); }
    return;
  }
  if(verdict.kind==='unsuitable'){
    pushMsg({who:'ai',html:'<h4>这个选择暂时不合适</h4><p>'+esc(verdict.message)+'</p>'},mkey());
    if(input){ input.value=''; input.focus(); }
    return;
  }
  var box=$('gate-'+key); if(box){ var bs=box.querySelectorAll('.abtn'); for(var i=0;i<bs.length;i++) bs[i].classList.add('used'); }
  FLOW_PREFS[gate.pref||gate.key]=text;
  FLOW_GATE=null;
  pushMsg({who:'ai',html:'<h4>自定义内容已采用</h4><p>'+esc(verdict.message)+'</p>'},mkey());
  thinking(function(){ (gate.onCustom||continueAfterFlow)(text); });
}
export function pushFlowGate(gate){
  gate=gate||{}; gate.key=gate.key||('g'+SEQ+'_'+(FLOW_HISTORY.length+1));
  FLOW_GATE=gate; FLOW_PAUSED=false;
  if(gate.phase) setPhase(gate.phase); else setPhase('interaction');
  var qstep=QUIZ[qi]&&QUIZ[qi].step;
  var node={who:'ai',step:gate.step===undefined?(qstep===undefined?0:qstep):gate.step,key:gate.key,
    html:gate.html+(gate.compare||'')+(gate.note||''),acts:[]};
  node.html+=flowGateHTML(gate);
  var key=pushMsg(node,gate.key);
  gate.messageKey=key;
  if(!gate._historyRecorded){
    gate._historyRecorded=true;
    rememberFlow(gate.label||gate.key,function(){ pushFlowGate(gate); });
  }
  applyChips([],gate.hint||'点一个选项即可继续，也可以跳过');
  return key;
}
export function restoreFlowGate(){
  if(!FLOW_GATE){ toast('当前没有可调整的人工决策'); return; }
  /* 重新渲染一张可操作的卡片，避免回退后仍停留在已用状态的旧按钮上 */
  pushFlowGate(FLOW_GATE);
}
export function chooseFlow(key,index){
  var gate=FLOW_GATE;
  if(!gate||gate.key!==key) return;
  var opt=gate.options[index]; if(!opt) return;
  var box=$('gate-'+key); if(box){ var bs=box.querySelectorAll('.abtn'); for(var i=0;i<bs.length;i++) bs[i].classList.add('used'); }
  FLOW_PREFS[gate.pref||gate.key]=opt.value||opt.t;
  pushMsg({who:'me',html:esc(opt.t)},mkey());
  FLOW_GATE=null;
  thinking(function(){ (opt.run||function(){continueAfterFlow();})(); });
}
export function skipFlow(key){
  var gate=FLOW_GATE;
  if(!gate||gate.key!==key) return;
  var box=$('gate-'+key); if(box){ var bs=box.querySelectorAll('.abtn'); for(var i=0;i<bs.length;i++) bs[i].classList.add('used'); }
  FLOW_PREFS[gate.pref||gate.key]='skipped';
  pushMsg({who:'me',html:'跳过这一步'},mkey());
  FLOW_GATE=null;
  thinking(function(){ (gate.onSkip||continueAfterFlow)(); });
}
export function continueAfterFlow(){
  if(phase==='needUnderstanding') return doAnalysis();
  if(phase==='needCompare') return askParameter();
  if(phase==='needParameter') return pushLab();
  if(phase==='needResultAngle') return askSatisfaction();
  if(phase==='needSatisfaction') return finishResultDecision('满意');
  if(phase==='needPaperStyle') return askFigureSelection();
  if(phase==='needFigureSelection') return doPaper();
  setPhase(phase);
}
export function openQuestionPause(){
  if(!state.workTitle){ toast('进入工作台后可以随时提问'); return; }
  if(FLOW_PAUSED){ toast('流程已经暂停，可以直接输入问题'); return; }
  FLOW_PAUSE_PHASE=phase; FLOW_PAUSED=true;
  pushMsg({who:'ai',html:'<h4>流程已暂停</h4><p>你可以直接在下方输入一个问题，我会先回答，不会推进当前步骤。回答完后，点「继续当前流程」或点击原来的选项即可。</p>',acts:[{t:'继续当前流程',f:'resumeQuestionPause()',cls:'pri',ico:IC_OK}]},mkey());
  applyChips(['这一步为什么这样做','请解释当前模型','继续当前流程'],'当前只回答问题，不推进流程');
  setPhase('interaction');
}
export function resumeQuestionPause(){
  FLOW_PAUSED=false;
  pushMsg({who:'me',html:'继续当前流程'},mkey());
  if(FLOW_GATE) restoreFlowGate();
  else { setPhase(FLOW_PAUSE_PHASE||'intro'); applyChips([],'可以继续输入或点击上一步'); }
  FLOW_PAUSE_PHASE=null;
}
export function backToPreviousDecision(){
  if(FLOW_HISTORY.length<2){ toast('还没有上一个可回退的人工决策'); return; }
  FLOW_HISTORY.pop();
  var prev=FLOW_HISTORY[FLOW_HISTORY.length-1];
  if(!prev||!prev.restore){ toast('当前节点暂时不能回退'); return; }
  pushMsg({who:'me',html:'回到「'+esc(prev.label)+'」重新调整'},mkey());
  thinking(prev.restore);
}
/* 顶部进度条：当前步高亮；已走过的步可点击回退重做 */
export function renderSteps(cur){
  curStep=cur;
  var el=$('w-steps'); if(!el) return;
  el.innerHTML=STEPS.map(function(s,i){
    var cls = i<cur?'done':(i===cur?'now':'');
    var can = i<=cur;
    return (i?'<span class="step-line"></span>':'')+
      '<span class="step '+cls+(can?' clickable':'')+'"'+
      (can?' onclick="jumpStep('+i+')" title="点击回到这一步重新调整"':'')+
      '><span class="n">'+(i<cur?'✓':(i+1))+'</span>'+s+'</span>';
  }).join('');
}
/* 回退：重新走某一步（只允许回到已经走过的步） */
export function jumpStep(i){
  if(i===5){
    if(phase!=='needPaper'&&phase!=='done'){ toast('四个问题都完成后才能生成论文'); return; }
    pushMsg({who:'me',html:'回到「论文」这一步'},mkey());
    thinking(doPaper); return;
  }
  if(i===0){
    pushMsg({who:'me',html:'回到「全局分析」，我想再看一遍'},mkey());
    qi=0; pickRound=1; pendingPick=null; pickedMap={};
    thinking(doGlobal); return;
  }
  var target=i-1;
  if(target>qi){ toast('这一步还没走到，先按顺序往下推进'); return; }
  if(target===qi && phase!=='done'){ toast('已经在问题'+QUIZ[qi].cn+'了'); return; }
  qi=target; pickRound=1; pendingPick=null; pickedMap={};
  pushMsg({who:'me',html:'回到「问题'+QUIZ[qi].cn+'」重新做一遍'},mkey());
  thinking(doAnalysis);
}
/* 跳过：用户主动跳过当前这一步 */
export function skipStep(v){
  v=v||'';
  /* 明确点名"跳过问题X" → 直接进入下一问 */
  if(/跳过/.test(v) && /问题[一二三四1-4]/.test(v)){
    thinking(function(){ advanceQuestion(true); });
    return;
  }
  if(phase==='needAnalysis'){
    pushMsg({who:'me',html:'跳过问题'+QUIZ[qi].cn+'，直接进入下一问'},mkey());
    thinking(function(){ advanceQuestion(true); }); return;
  }
  if(phase==='needPicks'){
    pushMsg({who:'me',html:'跳过模型推荐，直接用最推荐的方案'},mkey());
    thinking(function(){
      doPicks();
      setTimeout(function(){ if(pendingPick) choosePick(pendingPick.key,0); },1300);
    }); return;
  }
  if(phase==='picking'){
    var node=pendingPick; if(!node) return;
    pushMsg({who:'me',html:'跳过选择，直接用方案 A（最推荐）'},mkey());
    thinking(function(){ choosePick(node.key,0); }); return;
  }
  if(phase==='needCompare'){
    pushMsg({who:'me',html:'不用对比，直接回到模型选择'},mkey());
    thinking(function(){ askPickAgain(false); }); return;
  }
  if(phase==='lab'){
    pushMsg({who:'me',html:'跳过这一步'},mkey());
    /* ~接入改动（2026-10-08）：内置剧本的运行结果已删，跳过就没结果可推 —— 如实说明 */
    pushMsg({who:'ai',html:analysisMissingHTML('问题'+QUIZ[qi].cn+'的运行结果')},mkey()); return;
  }
  if(phase==='needResultAngle'||phase==='needSatisfaction'){
    pushMsg({who:'me',html:'跳过评价，按满意继续'},mkey());
    thinking(function(){ finishResultDecision('满意'); }); return;
  }
  if(phase==='needPaperStyle'){ pushMsg({who:'me',html:'跳过风格选择，用默认学术风格'},mkey()); thinking(askFigureSelection); return; }
  if(phase==='needFigureSelection'){ pushMsg({who:'me',html:'跳过图片选择，用默认配图'},mkey()); thinking(doPaper); return; }
  toast('这一步没有可跳过的内容');
}
export function artHTML(a,key){
  var m=ART[a.type];
  return '<button class="acard" id="art-'+key+'" onclick="openArt(\''+a.type+'\',\''+key+'\')">'+
    (a.autoBadge?'<span class="auto">自动弹出</span>':'')+
    '<span class="ai" style="background:'+m.c+'">'+m.icon+'</span>'+
    '<span class="at"><b>'+esc(a.title)+'</b><span>'+esc(a.sub)+'</span></span>'+
    '<span class="arrow">查看<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg></span>'+
  '</button>';
}
export function picksHTML(node){
  return '<div class="picks" id="picks-'+node.key+'">'+node.picks.map(function(o,i){
    return '<button class="pick" id="pick-'+node.key+'-'+i+'" onclick="choosePick(\''+node.key+'\','+i+')">'+
      '<span class="pk">'+String.fromCharCode(65+i)+'</span>'+
      '<span class="pb"><b>'+esc(o.name)+'</b><s>'+esc(o.desc)+'</s><em>'+esc(o.note)+'</em></span>'+
      '<span class="pgo">选它</span>'+
    '</button>';
  }).join('')+'</div>'+
  '<div class="pick-extra">'+
  '<div class="other-row on" style="display:flex"><input id="custom-model-input-'+node.key+'" type="text" placeholder="输入你想要的模型……">'+
  '<button class="abtn pri" onclick="submitCustomModel(\''+node.key+'\')">使用它</button></div></div>';
}
export function submitCustomModel(key){
  var node=pendingPick;
  if(!node||node.key!==key) return;
  var input=$('custom-model-input-'+key), text=input?input.value.trim():'';
  if(!text){toast('请先输入你想要的模型');return;}
  var verdict=classifyCustomFlow(text,'model');
  pushMsg({who:'me',html:'我想用：<span class="kv">'+esc(text)+'</span>'},mkey());
  if(verdict.kind==='clarify'||verdict.kind==='unsuitable'){
    pushMsg({who:'ai',html:'<h4>'+(verdict.kind==='clarify'?'请再补充一点':'这个模型暂时不合适')+'</h4><p>'+esc(verdict.message)+'</p>'},mkey());
    if(input){input.value='';input.focus();}
    return;
  }
  pendingPick=null; pickedMap[key]='custom'; SELECTED_PICK={key:key,index:-1,name:text};
  FLOW_GATE=null;   /* 关闭可能还开着的「模型对比」询问 */
  pushMsg({who:'ai',html:'<h4>已采用自定义模型：'+esc(text)+'</h4><p>'+esc(verdict.message)+'</p><p class="next">下一步：设定参数并在当前页面运行代码。</p>'},mkey());
  thinking(function(){askParameter();});
}
/* 消息下方的操作按钮（用户点了才发生事，AI 不替用户做决定） */
export function actsHTML(node,key){
  if(!node.acts||!node.acts.length) return '';
  return '<div class="acts" id="acts-'+key+'">'+node.acts.map(function(b,i){
    return '<button class="abtn '+(b.cls||'gh')+'" id="abtn-'+key+'-'+i+'" onclick="'+b.f+'">'+b.ico+esc(b.t)+'</button>';
  }).join('')+'</div>';
}
export function usedActs(key){
  var box=$('acts-'+key); if(!box) return;
  var bs=box.querySelectorAll('.abtn');
  for(var i=0;i<bs.length;i++) bs[i].classList.add('used');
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
    (m.picks?picksHTML(m):'')+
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
export function applyChips(list,hint){
  var box=$('work-chips'); if(!box) return;
  var arr=(list||[]).slice();
  /* ~接入改动（2026-10-09）：调用方没给按钮时，按当前阶段补一组「规范指令」按钮。
     点按钮 = 发一句规范指令文本，与用户手打关键字走同一条判据（见 userTurn）。 */
  if(!arr.length) arr=intentChips(phase,qi);
  /* 每一步都给一个"跳过"入口 */
  var sk=null;
  if(phase==='needAnalysis')      sk='跳过问题'+QUIZ[qi].cn+'，直接进入下一问';
  else if(phase==='needPicks'||phase==='picking') sk='跳过模型推荐，直接用最推荐的方案';
  else if(phase==='lab')          sk='跳过这一步，直接用预设结果继续';
  else if(phase==='needResultAngle'||phase==='needSatisfaction') sk='跳过评价，按满意继续';
  else if(phase==='needPaperStyle')   sk='跳过风格选择，用默认学术风格';
  else if(phase==='needFigureSelection') sk='跳过图片选择，用默认配图';
  if(sk && arr.indexOf(sk)<0) arr.push(sk);
  var h='<span class="whint"><i></i>'+esc(hint||'可以让 AI 做')+'</span>';
  arr.forEach(function(t){
    h+='<button class="chip" onclick="quickSay(\''+t.replace(/\\/g,'\\\').replace(/'/g,'')+'\')">'+esc(t)+'</button>';
  });
  box.innerHTML=h;
}
export function thinking(cb){
  var el=document.createElement('div');
  el.className='msg ai';
  el.innerHTML='<div class="bubble"><span class="thinking"><i></i><i></i><i></i>AI 正在思考</span></div>';
  workHost().appendChild(el);
  scrollBottom();
  setTimeout(function(){ el.remove(); cb(); scrollBottom(); },820);
}
export function startWork(title,fromDetail){
  state.workTitle=title||'新题目';
  workSessionBegin(!!fromDetail);   /* ~接入改动：登记一条工作台任务（任务仓） */
  $('w-title').textContent=state.workTitle.length>46?state.workTitle.slice(0,46)+'…':state.workTitle;
  $('w-tag').textContent=fromDetail?'2026 真题复现':'新题目';
  workHost().innerHTML='';
  closeDrawer(true);
  qi=0; phase='intro'; pickRound=1; pendingPick=null; pickedMap={}; SEQ=0; CUR_ACTS=null;
  FLOW_GATE=null; FLOW_HISTORY=[]; FLOW_PREFS={}; FLOW_PAUSED=false; FLOW_PAUSE_PHASE=null; SELECTED_PICK=null;
  ANIM_BANK=[]; ANIM_CUR='0'; ANIM_FULL=false;  /* 重新开始：演示列表清空，按流程逐步追加 */
  renderSteps(0);
  setPhase('intro');
  go('work');
  /* ~接入改动：fromDetail 为假时 detailId 是上一道题的残留，不能拿它判「是不是演示题」*/
  var p=fromDetail?PROBLEMS.filter(function(x){return x.id===state.detailId})[0]:null;
  var isDemo=!!(p&&p.demo);
  var up=isDemo
    ? '（已上传题目及附件）<br><b>2026 国赛 C 题</b>：微网与外部电网的电力调控策略。<br>附件1.xlsx（144 个时段的电价 / 小区负载 / 光伏预测）、附件2.xlsx（2025 全年逐日实际负载与光伏）、附件3.xlsx（0:00 / 6:00 / 12:00 / 18:00 四时刻预报）、附件4.xlsx（全年分时电价）。'
    : '（题目已上传）<br>'+esc(state.workTitle);
  /* ~接入改动：这条用户消息记的是「用户干了什么」，不是一条系统回执 */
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
     动画与对话并行跑（不阻塞对话），进度在右下角小浮窗里 */
  analysisBoot(state.workTitle,!!fromDetail,function(){ thinking(doGlobal); animationBoot(); });
}
/* 第一层：全局分析（演示一） */
export function doGlobal(){
  var p=PROBLEMS.filter(function(x){return x.id===state.detailId})[0];
  var isDemo=!!(p&&p.demo);
  /* ~接入改动（2026-10-08）：开场白只认智能体的全局分析产出，内置剧本已删 */
  renderSteps(0);
  /* ~接入改动（2026-10-08）：全局分析只认智能体的实时产出 —— 内置剧本已删，
     拿不到就如实说明，不拿写死内容冒充 */
  var m0Real=analysisSlice('global',0);
  if(!m0Real){
    pushMsg({who:'ai',html:analysisMissingHTML('全局分析')},mkey());
    setTimeout(askUnderstanding,500);
    return;
  }
  var k=pushMsg(m0Real,mkey());
  autoOpenArt(m0Real,k);
  setTimeout(askUnderstanding,500);
}
/* 用户按下发送：AI 才往前走一步 */
export function sendInWork(){
  var ta=$('work-input');
  var v=ta.value.trim();
  if(!v){ toast('和 AI 说一句话，它才会继续下一步'); return; }
  ta.value=''; ta.style.height='auto';
  pushMsg({who:'me',html:esc(v).replace(/\n/g,'<br>')},mkey());
  thinking(function(){ userTurn(v); });
}
export function quickSay(t){ $('work-input').value=t; sendInWork(); }
export function pushFlowAnswer(html,label){
  pushMsg({who:'ai',html:html+NEXT_TAIL},mkey());
  if(label) rememberFlow(label,function(){ restoreFlowGate(); });
}
export function nudge(html){ pushMsg({who:'ai',html:html},mkey()); }

/* ---------- 判断：这是"随口问一句"还是要推进流程 ---------- */
export function isQuestion(v){
  return /[?？]|什么|为什么|怎么|怎样|如何|解释|讲一下|讲讲|介绍|意思|定义|吗|呢|能不能|是不是|举例|区别|关系|相关|多少|哪些|请问|能否/.test(v);
}
export function wantsAdvance(v){
  return /继续|下一步|开始|进入|往下|接着|可以了|来吧|走吧|就这样|没问题|跑完|已上传|上传|推荐|候选|模型|分析|^ok$|^OK$/.test(v);
}
/* 无关问题：答完补一句"如果你准备好了，我们可以继续下一步" */
export function offTopicAnswer(v){
  if(/演示|动画|可视化/.test(v))
    return '<h4>关于可视化演示</h4><p>这套流程一共 5 张演示：全局分析一张，四个问题各一张。演示<b>按流程逐步生成</b> —— 走到哪一步才生成哪一步，没走到的步骤不会出现在列表里；生成的演示讲清楚这一步在算什么、关键量怎么变化，可以直接用于答辩。</p>';
  if(/论文|摘要|结构|排版/.test(v))
    return '<h4>关于论文</h4><p>四个问题都完成后生成，结构是：摘要 → 问题重述 → 假设与符号说明（含单位列）→ 数据分析 → 四问模型与求解 → 灵敏度与稳健性 → 结论 → 参考文献 → 附录。</p>';
  if(/α|θ|裕量|参数|超参|取多少/.test(v))
    return '<h4>关于参数</h4><p><b>安全裕量 α</b>：把预测负载上抬 α 后再做计划，用来对冲 5 倍紧急购电的风险，网格搜索的最优值在问题二为 0.02、问题三为 0.01、波动电价下回到 0.02。<b>调整触发阈值 θ</b>：预计节省超过 θ 才真正提交修正，最优取 20 元。这类参数建议都做一遍网格搜索，把 U 型曲线放进论文。</p>';
  if(/数据|附件|文件|表格|相关|相关性/.test(v))
    return '<h4>关于数据</h4><p>附件1 是典型日 144 个时段的电价 / 负载 / 光伏预测；附件2 是 2025 全年逐日真值；附件3 是四个时刻的光伏预报；附件4 是全年分时电价。所有数据已按 2025 年日历对齐，无缺测。电价与供电缺口呈正相关：缺口越大电价通常越高，这也是问题四要显式建模的地方。</p>';
  if(/约束|条件|限制/.test(v))
    return '<h4>关于约束</h4><p>四类约束贯穿四问：功率平衡、储能递推（含 0.9 效率）、安全区间 [1200, 10800] kWh、单时段充放 ≤ 833.33 kWh，以及 0:00 与 24:00 储电量相等。</p>';
  if(/名词|术语|概念|意思|定义|是什么|叫什么/.test(v))
    return '<h4>名词解释</h4><ul>'+
      '<li><b>微网</b>：含光伏、储能与负荷的小型配电系统，可与外部电网交换功率；</li>'+
      '<li><b>SOC</b>：储能荷电状态，本题即储电量，单位 kWh；</li>'+
      '<li><b>紧急购电</b>：计划之外的供电缺口，按 5 倍电价结算；</li>'+
      '<li><b>滚动修正</b>：拿到新预报后重排剩余时段，偏差按双向规则结算；</li>'+
      '<li><b>安全裕量 α</b>：把预测负载上抬 α 后再做计划，用来对冲缺口风险。</li></ul>';
  if(/模型|算法|方法|求解|预报|滚动|修正|跳过/.test(v))
    return '<h4>关于模型</h4><p>四个问题共用一套混合整数线性规划骨架，差别只在"决策时能拿到什么信息"与"偏差怎么结算"。引入额外预报时刻会让总费用下降，但边际收益递减。具体候选方案我会在模型推荐环节列出来，由你选。</p>';
  if(/环境|包|依赖|安装|import|版本|pip|conda|在线|离线|jupyter|notebook|调试|打断|环境变量/.test(v))
    return '<h4>关于运行环境</h4><p>平台为这道赛题自动开了一个<b>独立的沙箱</b>（Python '+esc(ENV_PY_VERSION)+'），预装了 <b>'+ENV_BASE_PKGS.length+'</b> 个常用包（numpy / pandas / scipy / matplotlib / scikit-learn / openpyxl / xlrd / tabulate / pulp），所有子问题共用。<br>后续代码 import 别的包（比如 lightgbm）平台会<b>自动补装</b>，你不用手动 pip install。要看当前装了哪些包、运行历史，点对话上方的「环境已就绪」徽章或在运行结果下方点「查看环境信息」。</p>';
  return '<h4>这个问题我记下了</h4><p>你问的是：'+esc(v)+'。我把它归到这一步的补充说明里，等这一步的产物生成后，会一并写进论文的相关章节。</p>';
}

/* ---------------- 轻量人工交互节点 ---------------- */
export function askUnderstanding(){
  pushFlowGate({
    key:'understanding-'+SEQ,
    label:'题意理解确认', pref:'understanding', phase:'needUnderstanding', step:0,
    html:'<h4>我已理解这道题的核心</h4><p>题目围绕微网、光伏、储能与外部电网之间的调度关系展开：先明确已知数据和约束，再逐问选择模型、运行代码并整理结果。<br>如果理解有偏差，你可以补充。</p>',
    options:[
      {t:'理解正确，继续',cls:'pri',ico:IC_OK,run:function(){ doAnalysis(); }},
      {t:'补充说明',cls:'gh',ico:IC_EDIT,run:function(){
        pushMsg({who:'ai',html:'<h4>请补充你的理解</h4><p>你可以直接说一句你认为题目最重要的目标、限制条件或数据特点；也可以点下方「跳过补充说明」。</p>'+NEXT_TAIL},mkey());
        setPhase('understandingSupplement');
        applyChips(['跳过补充说明'],'补充说明不是必填项');
      }}
    ],
    onSkip:function(){ doAnalysis(); }
  });
}
/* ~接入改动：「关注点」闸门（askFocus）按用户要求整段删除，入口直接进分析 */
export function modelCompareHTML(q){
  var rows=(q.picks||[]).map(function(o,i){
    var scene=o.scene||('适合'+(i===0?'追求稳定复现和全局最优':i===1?'追求更快求解、规模较小的场景':'需要离散状态或随机扩展的场景'));
    var cost=o.cost||o.note||'需要在精度、速度或解释性之间做取舍';
    return '<tr><td><b>方案 '+String.fromCharCode(65+i)+'</b><br>'+esc(o.name)+'</td><td>'+esc(scene)+'</td><td>'+esc(o.desc)+'</td><td>'+esc(cost)+'</td></tr>';
  }).join('');
  return '<table class="model-compare"><thead><tr><th>方案</th><th>适用场景</th><th>优点</th><th>代价</th></tr></thead><tbody>'+rows+'</tbody></table>';
}
export function showModelCompare(){
  var q=QUIZ[qi];
  pushMsg({who:'ai',step:q.step,html:'<h4>模型对比</h4><p>我把这几个候选方案放在一起，便于你比较适用场景、优点和代价：</p>'+modelCompareHTML(q)+NEXT_TAIL},mkey());
  /* 对比只是辅助判断，看完仍要回到候选模型，由用户自己点选 */
  setTimeout(function(){ askPickAgain(true); },450);
}
export function askModelCompare(){
  var q=QUIZ[qi];
  pushFlowGate({
    key:'compare-'+q.key+'-'+pickRound+'-'+SEQ,
    label:'模型对比', pref:'compare', phase:'needCompare', step:q.step,
    html:'<h4>要不要我帮你对比这几个模型？</h4><p>对比会把每个方案的适用场景、优点和代价放在一张表里。</p>',
    options:[
      {t:'好',value:'yes',cls:'pri',ico:IC_OK,run:showModelCompare},
      {t:'不用',value:'no',run:function(){ askPickAgain(false); }}
    ],
    onSkip:function(){ askPickAgain(false); }
  });
}
/* 对比结束后回到「模型选择」：仍由用户点选，绝不代替选择直接出代码 */
export function askPickAgain(afterCompare){
  var q=QUIZ[qi];
  var live=pendingPick&&!pickedMap[pendingPick.key];
  /* 点「不用」且候选卡片还在原处：只做引导，不重复堆一份卡片 */
  if(!afterCompare&&live){
    pushMsg({who:'ai',step:q.step,html:'<h4>好的，模型由你来定</h4>'+
      '<p>上面的候选卡片还在 —— 点一张卡片右侧的「选它」，我就按它生成代码；也可以直接在下方的输入框里写你想要的模型。</p>'+NEXT_TAIL},mkey());
    phase='picking'; setPhase('picking');
    applyChips([],'点一张卡片右侧的「选它」，AI 不替你选');
    return;
  }
  /* 看完对比：重新展示候选卡片（含自定义输入框），旧卡片置灰 */
  if(live){
    var old=$('picks-'+pendingPick.key);
    if(old){ var ps=old.querySelectorAll('.pick'); for(var n=0;n<ps.length;n++) ps[n].classList.add('dis'); }
  }
  pickedMap={}; pickRound++;
  var node={step:q.step,key:q.key+'_r'+pickRound,
    html:'<h4>看完对比，你想选哪个模型？</h4>'+
      '<p>对比帮你判断，具体用哪个仍由你来定。点一张卡片右侧的「选它」，我就按它生成代码；也可以直接在下方的输入框里写你想要的模型。</p>',
    picks:q.picks||[]};
  pushMsg(node,mkey());
  pendingPick=node;
  phase='picking'; setPhase('picking');
  applyChips([],'点一张卡片右侧的「选它」，AI 不替你选');
}
export function questionHasParams(q){
  return !!(q && q.step>1);
}
export function askParameter(){
  var q=QUIZ[qi];
  if(!questionHasParams(q)){
    FLOW_PREFS.parameter='not_applicable';
    pushLab();
    return;
  }
  pushFlowGate({
    key:'parameter-'+q.key+'-'+pickRound+'-'+SEQ,
    label:'参数设定', pref:'parameter', phase:'needParameter', step:q.step,
    html:'<h4>这些参数你想调整吗？</h4><p>'+ (q.step===2?'这一问主要调整安全裕量 α。':q.step===3?'这一问同时关注安全裕量 α 和调整触发阈值 θ。':'这一问需要关注波动电价下的安全裕量 α。') +'你可以直接采用演示里的推荐值。</p>',
    options:[
      {t:'用默认值',value:'default',cls:'pri',ico:IC_OK,run:function(){ pushLab(); }},
      {t:'我自己调',value:'self',run:function(){
        pushMsg({who:'ai',html:'<p>好的，我会保留参数入口，你可以在代码中的参数区修改；当前先按这版代码生成并运行。</p>'+NEXT_TAIL},mkey());
        pushLab();
      }},
      {t:'你帮我调',value:'ai',run:function(){
        FLOW_PREFS.parameterValue=q.step===3?'α=0.01，θ=20':'α=0.02';
        pushMsg({who:'ai',html:'<p>我先采用当前问题的推荐参数：<b>'+esc(FLOW_PREFS.parameterValue)+'</b>，并把参数搜索范围保留在代码注释中，便于后续复核。</p>'+NEXT_TAIL},mkey());
        pushLab();
      }}
    ],
    onSkip:function(){ pushLab(); }
  });
}
export function askResultAngle(){
  var q=QUIZ[qi];
  pushFlowGate({
    key:'result-angle-'+q.key+'-'+SEQ,
    label:'结果解读角度', pref:'resultAngle', phase:'needResultAngle', step:q.step,
    html:'<h4>你想让我从哪个角度解读？</h4><p>我会先按你关心的角度整理结果，再请你决定是否进入下一问。</p>',
    options:[
      {t:'数值合理性',value:'numeric',run:function(){ showResultReading('numeric'); }},
      {t:'和已有结果对比',value:'compare',run:function(){ showResultReading('compare'); }},
      {t:'实际意义',value:'meaning',run:function(){ showResultReading('meaning'); }}
    ],
    onSkip:function(){ showResultReading('numeric'); }
  });
}
export function askSatisfaction(){
  var q=QUIZ[qi];
  pushFlowGate({
    key:'satisfaction-'+q.key+'-'+SEQ,
    label:'结果满意度', pref:'satisfaction', phase:'needSatisfaction', step:q.step,
    html:'<h4>这个结果你满意吗？</h4><p>如果只是想保留意见，可以选“一般”继续；如果结果确实需要重做，再回到调整或换模型。</p>',
    options:[
      {t:'满意',value:'satisfied',cls:'pri',ico:IC_OK,run:function(){ finishResultDecision('满意'); }},
      {t:'一般',value:'acceptable',run:function(){ finishResultDecision('一般'); }},
      {t:'不满意，重做',value:'redo',cls:'gh',ico:IC_WARN,run:function(){ finishResultDecision('不满意，重做'); }}
    ],
    onSkip:function(){ finishResultDecision('满意'); }
  });
}
export function finishResultDecision(choice){
  FLOW_PREFS.satisfaction=choice;
  if(choice==='不满意，重做') return actAdjust();
  if(choice==='一般'){
    pushMsg({who:'ai',html:'<p>我先记录你的保留意见，继续保留当前结果，并在论文中标注需要进一步复核的地方。</p>'+NEXT_TAIL},mkey());
  }
  actNext();
}
/* ---------- 论文风格选择（结构按建模规范固定，不再让用户选） ---------- */
export function askPaperStyle(){
  pushFlowGate({
    key:'paper-style-'+SEQ,
    label:'论文风格', pref:'paperStyle', phase:'needPaperStyle', step:5,
    html:'<h4>论文初稿用哪种风格来写？</h4>'+
      '<p>论文结构按数学建模规范固定：摘要 → 问题重述 → 假设与符号说明 → 数据分析 → 四问的模型与求解 → 灵敏度与稳健性 → 结论 → 参考文献 → 附录。你要选的是<b>行文风格</b>：</p>'+
      '<div class="style-list">'+
        '<div class="style-item"><b>学术严谨型</b><span>适合正式论文、期刊投稿</span>'+
        '<p>示例：本文以微网日运行成本最小化为目标，构建含储能充放电与购电决策的混合整数线性规划模型，经分支定界法求解，得全年最优购电成本 35126.95 元。</p></div>'+
        '<div class="style-item"><b>简洁清晰型</b><span>适合快速阅读、汇报展示</span>'+
        '<p>示例：模型算下来，全年购电成本 35126.95 元，比不做储能调度低约 8% —— 主要来自"低谷充电、高峰放电"的价差套利。</p></div>'+
        '<div class="style-item"><b>竞赛实战型</b><span>适合数学建模竞赛、答辩</span>'+
        '<p>示例：针对问题一，我们抓住"分时电价 + 储能约束"两个关键，建立 MILP 模型并求解，全年购电成本 35126.95 元；灵敏度分析表明结论对参数扰动稳健。</p></div>'+
      '</div>',
    options:[
      {t:'学术严谨型',value:'academic',cls:'pri',run:function(){ askFigureSelection(); }},
      {t:'简洁清晰型',value:'concise',run:function(){ askFigureSelection(); }},
      {t:'竞赛实战型',value:'contest',run:function(){ askFigureSelection(); }}
    ],
    onSkip:function(){ askFigureSelection(); },
    onCustom:function(){ askFigureSelection(); }
  });
}
/* ---------- 论文图片：AI 列图，用户勾选 ---------- */
export let FIGURE_CAND =[
  {id:'f1',name:'电价—购电量—光伏—负载时序图',src:'来自问题一的数据分析：一天内电价、购电、光伏出力与负载的联动关系'},
  {id:'f2',name:'储能 SOC 全天轨迹',src:'来自问题一的求解结果：荷电状态在上下限之间的充放过程'},
  {id:'f3',name:'计划购电与实际购电对比',src:'来自问题二的滚动修正：预测偏差如何被逐时段纠正'},
  {id:'f4',name:'全年日购电费用热力图',src:'来自问题二的求解结果：365 天费用的季节与时段分布'},
  {id:'f5',name:'计划 / 修正 / 实际三条曲线',src:'来自问题三的双向结算：三条口径的电量与费用差异'},
  {id:'f6',name:'分时电价与预测带宽',src:'来自问题四的电价预测：预测区间随时间的收窄与放宽'},
  {id:'f7',name:'安全裕量 α 的 U 型曲线',src:'来自灵敏度分析：成本随 α 先降后升，最优区间在谷底'},
  {id:'f8',name:'紧急购电倍数 3 → 10 对比',src:'来自灵敏度分析：倍数提高后策略与总费用的变化'}
];
export function figurePickHTML(key){
  var rows=FIGURE_CAND.map(function(f,i){
    return '<label class="paper-figure">'+
      '<input type="checkbox" id="fig-'+key+'-'+f.id+'" checked>'+
      '<span><b>图'+(i+1)+'：'+esc(f.name)+'</b><br><span style="font-size:12px;color:var(--ink-3)">'+esc(f.src)+'</span></span>'+
    '</label>';
  }).join('');
  return '<div class="paper-figures">'+rows+'</div>';
}
export function toggleAllFigures(key,checked){
  FIGURE_CAND.forEach(function(f){
    var el=$('fig-'+key+'-'+f.id);
    if(el) el.checked=checked;
  });
}
export function askFigureSelection(e){
  var key='figure-'+SEQ;
  var gate={key:key, kind:'figure', label:'论文图片选择', pref:'figures',
    phase:'needFigureSelection', step:5,
    html:'<h4>哪些图要放进论文正文？</h4>'+
      '<p>下面是这道题已经生成的全部图片，每张配了一句说明。勾选的放进正文，取消的仍保留在附录与支撑材料里。</p>'+
      figurePickHTML(key),
    onSkip:function(){ FLOW_PREFS.figures=[]; doPaper(); },
    onCustom:function(){ doPaper(); }};
  FLOW_GATE=gate;
  var node={who:'ai',step:5,key:key,
    html:gate.html+
      '<div class="acts flow-gate" id="gate-'+key+'">'+
        '<button class="abtn pri" onclick="confirmFigureSelection(\''+key+'\')">'+IC_OK+'就用这些图，生成论文</button>'+
        '<button class="abtn gh" onclick="toggleAllFigures(\''+key+'\',true)">全选</button>'+
        '<button class="abtn gh" onclick="toggleAllFigures(\''+key+'\',false)">全不选</button>'+
        '<button class="abtn gh other-btn" onclick="toggleOtherInput(\''+key+'\')">其他，我自己写</button>'+
        '<button class="abtn gh" onclick="skipFlow(\''+key+'\')">跳过</button>'+
      '</div>'+
      otherInputHTML({key:key})+
      '<p class="choice-note">默认全部勾选；也可以用「其他，我自己写」描述你想要的配图。</p>'};
  var mk=pushMsg(node,key); gate.messageKey=mk;
  rememberFlow('论文图片选择',function(){ askFigureSelection(); });
  applyChips([],'勾选你想要的图，然后点「就用这些图，生成论文」');
  setPhase('needFigureSelection');
  return mk;
}
/* 读取勾选结果；若页面上找不到勾选框（例如无 DOM 环境）则退回全选 */
export function readFigurePicks(key){
  var picked=[], found=0;
  FIGURE_CAND.forEach(function(f){
    var el=$('fig-'+key+'-'+f.id);
    if(el){ found++; if(el.checked) picked.push(f.name); }
  });
  if(!found) return FIGURE_CAND.map(function(f){ return f.name; });
  return picked;
}
export function confirmFigureSelection(key){
  if(!FLOW_GATE||FLOW_GATE.key!==key) return;
  var box=$('gate-'+key); if(box){ var bs=box.querySelectorAll('.abtn'); for(var i=0;i<bs.length;i++) bs[i].classList.add('used'); }
  var picked=readFigurePicks(key);
  FLOW_PREFS.figures=picked;
  pushMsg({who:'me',html:esc(picked.length?('我选了 '+picked.length+' 张图：'+picked.join('、')):'先不放图')},mkey());
  FLOW_GATE=null;
  thinking(function(){ doPaper(picked); });
}
/* 依据用户在论文风格 / 图片勾选上的选择动态拼装论文节点 */
export function buildPaperNode(picked){
  picked=picked||FLOW_PREFS.figures||[];
  var names=picked.length?picked:FIGURE_CAND.slice(0,5).map(function(f){ return f.name; });
  var pages=18+Math.round(names.length*1.5);
  var styleMap={academic:'学术严谨型',concise:'简洁清晰型',contest:'竞赛实战型'};
  var ps=FLOW_PREFS.paperStyle;
  var psWord=styleMap[ps]||((ps&&String(ps).length>2)?('自定义（'+ps+'）'):'学术严谨型');
  var tabWord=(names.length>=6?'8':'6')+' 张';
  var html='<h4>四个问题全部完成，论文初稿已生成</h4>'+
    '<p>共约 '+pages+' 页，含 <b>图 '+names.length+' 张</b>、表 '+tabWord+'，全文按<b>'+esc(psWord)+'</b>风格撰写。结构遵循数学建模论文规范：摘要 → 问题重述 → 假设与符号说明 → 数据分析 → 四问的模型与求解 → 灵敏度与稳健性 → 结论 → 参考文献 → 附录。</p>'+
    '<p>正文图片：'+names.map(function(x){ return '<span class="kv">'+esc(x)+'</span>'; }).join(' / ')+'。</p>'+
    '<p>摘要里已经写入关键数字：<span class="kv">59482.70 kWh</span> / <span class="kv">35126.95 元</span> / <span class="kv">1369.18 万元</span> / <span class="kv">1535.07 万元</span> / <span class="kv">1471.70 万元</span> / <span class="kv">1787.47 万元</span>。</p>'+
    '<p>这些结果都来自你在本页运行得到的输出；我只负责整理、成图与成文，不会替你改动原始数据。你可以下载后修改，也可以继续让我改。</p>';
  return {step:5,html:html,
    arts:[AR('paper','论文初稿 v1 · 约 '+pages+' 页','含图 '+names.length+' 张 / 表 '+tabWord),
          AR('code','完整代码包','main.py + model_q2~q4.py + 数据预处理')],
    auto:'paper',
    chips:PAPER_CHIPS};
}

/* ==================== 主流程：按当前阶段推进 ==================== */
export function userTurn(v){
  if(FLOW_PAUSED){
    if(/继续当前流程|继续流程|继续$/.test(v)){ resumeQuestionPause(); return; }
    replySide(offTopicAnswer(v)+NEXT_TAIL,null);
    return;
  }
  if(phase==='understandingSupplement'){
    FLOW_PREFS.understandingNote=v;
    pushMsg({who:'ai',html:'<h4>补充说明已记下</h4><p>我会按你的补充修正题意理解，并在后续分析、模型假设和论文问题重述中保持一致。</p>'+NEXT_TAIL},mkey());
    /* 补充说明后仍需先产出全局分析，再询问关注点 */
    setTimeout(doGlobal,650); return;
  }
  /* ① 意图路由（~接入改动 2026-10-09）：把这句话分成三类 ——
        · 无关话题 → 一句话拒答并拉回题目（不烧模型调用）
        · 题目相关问答 → 交给智能体答（限题目相关，细筛在它那边）
        · 流程指令 → 落到下面既有的按阶段分流里
     判据是纯函数（utils/analysis/intent.ts）；指令卡按钮发的是同一套规范
     指令文本，所以点按钮与手打关键字走的是同一条路。 */
  var it=parseIntent(v);
  if(phase!=='adjust' && it.kind==='offtopic'){
    replySide(OFFTOPIC_REPLY+NEXT_TAIL,null);
    return;
  }
  /* 原型那句「要推进流程」的老口径（wantsAdvance）只对**不像问句**的话生效：
     带问号 / 疑问词的，即使命中「模型 / 分析 / 推荐 / 数据」这类流程词，也先当
     题目相关问答 —— 否则「这道题该用什么模型？」会被当成「开始分析」推进。 */
  if(phase!=='adjust' && it.kind==='question' && !(wantsAdvance(v)&&!isQuestion(v))){
    intentAsk(v);
    return;
  }
  /* ② 旁路请求：不改变主流程，回答完停在原地 */
  if(/可视化|图表|出图|画图|画一张/.test(v)){
    replySide('<h4>已补充可视化输出</h4><p>新增三张图：典型日负载与光伏曲线（春分 / 夏至 / 秋分 / 冬至）、全年日电量热力图、储能 SOC 与分时电价三联图，均为 300 dpi 可直接放进论文。</p>'+NEXT_TAIL,
      [AR('animation','新增可视化','3 张结果图 · 300 dpi','2')]);
    return;
  }
  if(/导出|下载/.test(v)){
    replySide('<h4>已导出</h4><p>交付包包含：论文初稿 .docx、main.py 与 model_q2~q4.py、result1 / result2 / result3 / result4-2 / result4-3.xlsx、全部结果图（300 dpi）。</p>'+NEXT_TAIL,null);
    toast('交付包已准备（演示）');
    return;
  }
  if(/MATLAB|Julia|转一下|转成/.test(v)){
    replySide('<h4>已转译</h4><p>代码已转译为 MATLAB 版本，储能递推与充放互斥部分改用 <span class="mono">intlinprog</span> 实现，变量与约束数量保持一致，数值差异在 1e-6 量级以内。改完在当前页面重新跑一遍即可。</p>'+NEXT_TAIL,
      [AR('code','main.m · MATLAB 版本','含注释对照')]);
    return;
  }
  if(/求解器|Gurobi|CPLEX/.test(v)){
    replySide('<h4>求解器已切换</h4><p>改用 Gurobi 后同一模型求解耗时从 4.18 s 降到 0.71 s。你可以在当前页面跑一遍，把两份结果放在一起对比目标函数是否一致。</p>'+NEXT_TAIL,
      [AR('code','main_gurobi.py · 切换求解器','版本号与安装方式已写在注释')]);
    return;
  }
  if(/灵敏度|稳健|稳健性/.test(v)){
    replySide('<h4>灵敏度方案已给出</h4><p>建议扫三个方向：① 储能下限 1200 → 1500 kWh；② 紧急购电倍数 3 → 10；③ 安全裕量 α 的 U 型曲线。跑完把结果传回来，我帮你整理成论文里的一节。</p>'+NEXT_TAIL,null);
    return;
  }
  /* ③ 跳过当前步 */
  if(/跳过|略过|不用了|先不做/.test(v) && !/不跳过/.test(v)){ return skipStep(v); }

  /* ④ 按阶段分流 */
  if(phase==='needAnalysis'||phase==='intro') return doAnalysis();
  if(phase==='needPicks')    return doPicks();
  if(phase==='picking'){
    return nudge('<h4>这一步需要你拍板</h4><p>上面几条候选方案都能走通，差别在严谨程度、求解速度与可扩展性。请点其中一张卡片右侧的「选它」，我就按它生成代码 —— <b>模型由你选，AI 不替你决定</b>。</p>'+NEXT_TAIL);
  }
  if(phase==='needCompare'){
    if(/不用|不需要|不必|不对比|自己选/.test(v)) return askPickAgain(false);
    return nudge('<h4>要不要我帮你对比这几个模型？</h4><p>点上一条消息里的「好」，我就把三个候选方案放进一张表对比；点「不用」就直接回到候选模型，由你来选。</p>'+NEXT_TAIL);
  }
  if(phase==='lab'){
    /* ~接入改动：真实代码只生成不运行，页内没有运行按钮可指 */
    if(codeRealOf(qi)) return nudge('<h4>这段代码只生成不运行</h4><p>这一问的源码由解题代码智能体按题面生成，页内不给模拟运行。要跑就交给沙箱，或在本地环境里执行 —— 结果出来后贴回来，我接着帮你解读。</p>'+NEXT_TAIL);
    if(/跑完|运行完|出来了|做完了|好了|完成/.test(v)){
      return nudge('<h4>运行按钮在上一条消息里</h4><p>直接把上面那条消息里的「▶ 运行代码」点一下就行，结果会直接出现在这个对话框里，我接着帮你解读。</p>'+NEXT_TAIL);
    }
    return nudge('<h4>还在等你的运行结果</h4><p>代码已经准备好了。点上面那条消息里的「▶ 运行代码」，就能<b>在当前页面</b>跑起来，结果会出现在对话框里，我接着帮你解读 —— 不需要跳转到别的地方。</p>'+NEXT_TAIL);
  }
  if(phase==='needResultAngle'){ return askSatisfaction(); }
  if(phase==='needSatisfaction'){
    if(/满意|没问题|可以了|进入下一|下一问|OK|ok/.test(v)) return finishResultDecision('满意');
    if(/一般|还行|凑合|保留意见/.test(v)) return finishResultDecision('一般');
    if(/不满意|重做|调整|有问题|不对|报错|偏大|偏小/.test(v)) return finishResultDecision('不满意，重做');
    return nudge('<h4>请给一个评价</h4><p>上面那条消息里有三个选项：满意、一般、不满意需要重做。你选哪一个，我就按哪个方向继续。</p>'+NEXT_TAIL);
  }
  if(phase==='adjust') return doFix(v);
  if(phase==='needPaper'||phase==='needPaperStyle'){ return askPaperStyle(); }
  if(phase==='needFigureSelection'){ return askFigureSelection(); }
  /* ⑤ 论文之后：自由修改 */
  if(/摘要|论文|排版/.test(v)){
    replySide('<h4>论文已更新</h4><p>摘要改写的重点是结论前置：第一句交代背景与方法，第二句直接给出四个问题的关键数字，第三句写创新点。已经是 v2 版本。</p>',
      [AR('paper','论文初稿 v2','摘要已改写')],'paper');
  }else{
    replySide('<h4>四个问题都已跑完</h4><p>论文初稿在右侧，也可以在「我的成果」里继续修改。还想调整什么，直接告诉我。</p>',
      [AR('paper','论文初稿','当前最新版本')],'paper');
  }
}
export function replySide(html,arts,auto){
  var k=pushMsg({who:'ai',html:html,arts:arts,auto:auto},mkey());
  autoOpenArt({auto:auto,arts:arts},k);
}

/* ---------------- ① 问题分析 ---------------- */
export function doAnalysis(){
  /* ~接入改动：全局那次没真正分析过这一问时，先为它单独跑一次深挖（可跳过） */
  return analysisBootQuestion(qi,doAnalysisReal);
}
function doAnalysisReal(){
  var q=QUIZ[qi];
  thinking(function(){
    renderSteps(q.step);
    /* ~接入改动（2026-10-08）：这一问的分析只认智能体的实时产出 —— 内置剧本已删 */
    var node=analysisSlice('question',qi);
    if(!node){
      pushMsg({who:'ai',html:analysisMissingHTML('问题'+q.cn+'的分析')},mkey());
      phase='needPicks'; setPhase('needPicks');
      applyChips([]);
      return;
    }
    var k=pushMsg(node,mkey());
    autoOpenArt(node,k);
    phase='needPicks'; setPhase('needPicks');
    applyChips(node.chips||[]);
  });
}

/* ---------------- ② 候选模型：必须用户点选 ---------------- */
export function doPicks(){
  var q=QUIZ[qi];
  thinking(function(){
    /* ~接入改动（2026-10-08）：候选模型只认智能体给的 solution_map —— 内置剧本已删 */
    var node=analysisPicksNode(q);
    if(!node){
      pushMsg({who:'ai',html:analysisMissingHTML('问题'+q.cn+'的候选模型')},mkey());
      phase='needPicks'; setPhase('needPicks');
      return;
    }
    pushMsg(node,mkey());
    pendingPick=node;
    phase='picking'; setPhase('picking');
    applyChips([],'需要你在上方候选模型里点「选它」，AI 不替你选');
    /* 推荐完候选模型，紧接着问一句要不要对比；对比只是辅助，不代替用户选择 */
    setTimeout(askModelCompare,700);
  });
}
/* 用户在候选卡片上点「选它」 */
export function choosePick(key,i){
  var node=pendingPick;
  if(!node||node.key!==key) return;
  if(pickedMap[key]!==undefined) return;
  pickedMap[key]=i;
  pendingPick=null;
  FLOW_GATE=null;   /* 关闭可能还开着的「模型对比」询问，选完直接往下走 */
  for(var n=0;n<node.picks.length;n++){
    var el=$('pick-'+key+'-'+n);
    if(!el) continue;
    if(n===i){ el.classList.add('sel'); el.querySelector('.pgo').textContent='已选用'; }
    else el.classList.add('dis');
  }
  var o=node.picks[i];
  pushMsg({who:'me',html:'我用 <span class="kv">方案 '+String.fromCharCode(65+i)+' · '+esc(o.name)+'</span>'},mkey());
  thinking(function(){
    renderSteps(node.step);
    SELECTED_PICK={key:key,index:i,name:o.name};
    /* ~接入改动：真实代码通道 —— 选完模型先让智能体按这个方案写这一问的源码包；
       拿到真实代码就不再播那段内置剧本的回复（诚实性：不把内置说成生成）*/
    var k;
    if(codegenReady()){
      k=pushMsg({who:'ai',html:codegenReplyNode(o,qi),arts:[AR('code',(o.name||'')+' · 生成的源码','智能体按题面生成')]},mkey());
      applyChips([],codegenRunHint());
      codeBoot(qi,{name:o.name,desc:o.desc},function(){
        codeApplyToQuiz(qi);
        setTimeout(function(){ openArtOfType({arts:[AR('code',(o.name||'')+' · 生成的源码','智能体按题面生成')]},k,'code'); },350);
        setTimeout(askParameter,1000);
      });
    }else{
      k=pushMsg({who:'ai',html:o.reply.html,arts:o.reply.arts},mkey());
      applyChips([],'下一步：设定参数并在当前页面运行代码');
      setTimeout(function(){ openArtOfType({arts:o.reply.arts},k,'code'); },350);
      setTimeout(askParameter,1000);
    }
  });
}

/* ---------------- ③ 代码交付：在当前页面运行 ---------------- */
export function pushLab(){
  var q=QUIZ[qi];
  /* ~接入改动：这一问拿到过智能体生成的源码就换上它（依赖检测、抽屉正文都跟着走真实值）*/
  codeApplyToQuiz(qi);
  var env=ensureEnvForCurrentQ();
  // 检测代码里 import 了什么，按需自动补装
  if(env && q._codeText){
    var imps=detectImports(q._codeText);
    if(imps.length) ensurePackages(env, imps);
  }
  var envHint=env?('运行环境 <b>'+esc(env.id)+'</b> · Python '+esc(env.python)+' · '+env.packages.length+' 个常用包'):'';
  // 先弹一张「环境已就绪」卡
  if(env && !env._readyPushed){
    env._readyPushed=true;
    pushMsg({who:'ai', html:renderEnvReadyCard(env)}, mkey());
  }
  var node={step:q.step,
    html:'<h4>问题'+q.cn+'的代码已生成 · 环境已就绪</h4>'+codeLabNote()+
      '<p><b>'+esc(q.codeName||('main.py'))+'</b> 已生成。'+envHint+' 你可以<b>直接在这里运行和调试</b>，结果会出现在对话框里。后续运行若需要新依赖，平台会自动补装。</p>'+
      '<p class="next">下一步：点下方「▶ 运行代码」就能在当前页面看到结果，跑完我会直接帮你解读。</p>'+
      renderRunActs(qi),
    acts:[],
    auto:null};
  CUR_ACTS=pushMsg(node,mkey());
  phase='lab'; setPhase('lab');
  /* ~接入改动：真实代码在用时页内不跑，快捷语改成「交给沙箱 / 本地环境」的口径 */
  if(codeRealOf(qi)) applyChips([],'要跑这段代码就交给沙箱或本地环境；也可以直接问我关于这份源码的问题');
  else applyChips(['跑完了，看结果'],'也可以直接回一句「跑完了」');
}
/* =========================================================
   运行环境（每赛题一个独立沙箱，所有子问题共用）
   =========================================================
   一道赛题上传后，平台自动为它创建 env-xxx 环境，自动安装
   数学建模常用包；后续若代码需要新依赖，平台自动补装。
   用户不需要手动配置任何东西。
   ========================================================= */
export let ENV_BASE_PKGS =[
  {name:'numpy',      version:'1.26.4'},
  {name:'pandas',     version:'2.2.2'},
  {name:'scipy',      version:'1.13.0'},
  {name:'matplotlib', version:'3.8.4'},
  {name:'scikit-learn',version:'1.4.2'},
  {name:'openpyxl',   version:'3.1.2'},
  {name:'xlrd',       version:'2.0.1'},
  {name:'tabulate',   version:'0.9.0'},
  {name:'pulp',       version:'2.7.0'}
];
export let ENV_OPT_PKGS =[
  {name:'lightgbm',   version:'4.3.0',  trigger:['lightgbm']},
  {name:'xgboost',    version:'2.0.3',  trigger:['xgboost']},
  {name:'joblib',     version:'1.3.2',  trigger:['joblib']},
  {name:'seaborn',    version:'0.13.2', trigger:['seaborn']},
  {name:'cvxpy',      version:'1.5.1',  trigger:['cvxpy']},
  {name:'matplotlib_inline', version:'0.1.7', trigger:['%matplotlib inline']}
];
export let ENV_PY_VERSION ='3.10.12';
export let ENV_POOL ={};
export let CUR_ENV_ID =null;
export let ENV_RUN_TYPING =null;
export let SIM_RUN_OUT ={} as any;
export function simOutForQ(qn){
  var arr=(SIM_RUN_OUT[qn]||[]).slice();
  if(qn===2 && arr.length>6) arr.splice(5,0,'>>> day 042  alpha=0.0150  total= 3 891.20');
  return arr;
}

/* ---------- 创建 / 取出一个环境（一道赛题 = 一个环境） ---------- */
export function getOrCreateEnv(qid,qtitle){
  if(ENV_POOL[qid]) return ENV_POOL[qid];
  var id='env-'+(Math.random().toString(36).slice(2,8));
  var now=new Date();
  var pkgs=ENV_BASE_PKGS.map(function(p){
    return {name:p.name,version:p.version,status:'installed',kind:'preinstalled',at:now.toISOString()};
  });
  pkgs.unshift({name:'python',version:ENV_PY_VERSION,status:'installed',kind:'runtime',at:now.toISOString()});
  ENV_POOL[qid]={
    id:id,
    qid:qid,
    title:qtitle||'未命名赛题',
    status:'ready',
    created:now.toLocaleString('zh-CN',{hour12:false}),
    python:ENV_PY_VERSION,
    packages:pkgs,
    runs:[]
  };
  return ENV_POOL[qid];
}

/* ---------- 检测代码里 import 了什么，需要时自动补装 ---------- */
export function detectImports(code){
  var imps=[];
  var lines=(code||'').split('\n');
  for(var i=0;i<lines.length;i++){
    var l=lines[i].trim();
    var m=l.match(/^(?:import|from)\s+([\w.]+)/);
    if(m) imps.push(m[1].split('.')[0]);
  }
  return imps;
}
export function ensurePackages(env,imports){
  if(!imports||!imports.length) return [];
  var installed=[];
  for(var i=0;i<ENV_OPT_PKGS.length;i++){
    var spec=ENV_OPT_PKGS[i];
    var hit=spec.trigger.some(function(t){return imports.indexOf(t)>=0;});
    if(!hit) continue;
    var exists=false;
    for(var j=0;j<env.packages.length;j++) if(env.packages[j].name===spec.name){exists=true;break;}
    if(exists) continue;
    var pkg={name:spec.name,version:spec.version,status:'installing',kind:'auto-installed',at:new Date().toISOString()};
    env.packages.push(pkg);
    installed.push(spec.name);
    setTimeout(function(name,env){
      for(var k=0;k<env.packages.length;k++){
        if(env.packages[k].name===name){env.packages[k].status='installed';break;}
      }
      refreshEnvDrawer();
    }.bind(null,spec.name,env), 900 + Math.random()*700);
  }
  return installed;
}

/* ---------- 模拟本地沙箱跑代码（用打字机逐行输出） ---------- */
export function runLocalCode(qn,codeName){
  var env=getCurrentEnv();
  if(!env){ toast('环境尚未就绪'); return; }
  var q=QUIZ[qn]||{};
  var lines=simOutForQ(qn);
  var willFail=false;
  var pendingRun=function(){
    pushMsg({who:'me',html:'（运行 '+esc(q.codeName||('main.py'))+'）'},mkey());
    var startTs=Date.now();
    var stdout=lines.join('\\n');
    var i=0;
    var linesArr=lines.slice();
    ENV_RUN_TYPING=null;
    pushMsg({who:'ai',step:(q.step||(qn+1)),
      html:'<h4>代码运行 · '+esc(q.codeName||('main.py'))+'</h4>'+
        '<p>运行环境 <b>'+esc(env.id)+'</b> · Python '+esc(env.python)+' · '+env.packages.length+' 个包。</p>'+
        '<div class="run-out" id="run-out-'+qn+'"><span class="lbl">RUN OUTPUT</span><span id="run-out-body-'+qn+'">$</span></div>'
    },mkey());
    var body=$('run-out-body-'+qn);
    ENV_RUN_TYPING=setInterval(function(){
      if(!body||i>=linesArr.length){ clearInterval(ENV_RUN_TYPING); ENV_RUN_TYPING=null; finishRun(); return; }
      body.textContent+=(i?'\\n':'')+linesArr[i];
      i++;
      var el=$('run-out-'+qn); if(el) el.scrollTop=el.scrollHeight;
    }, 110);
    function finishRun(){
      var elapsed=((Date.now()-startTs)/1000).toFixed(2)+' s';
      var status=willFail?'err':'ok';
      env.runs.unshift({qn:qn,
        code:q.codeName||('main.py'),
        status:status,
        elapsed:elapsed,
        stdout:stdout,
        stderr:willFail?'KeyError: "时段末储电量"\\n  File "main.py", line 138, in <module>\\n    pivot[S_T] = X[144]':null,
        at:new Date().toLocaleTimeString('zh-CN',{hour12:false})
      });
      setTimeout(function(){
        if(willFail){ pushAfterRunFail(qn,q); }
        else { pushAfterRunOK(qn,q); }
        refreshEnvDrawer();
        renderEnvBadge();
      },300);
    }
  };
  var imports=detectImports((QUIZ[qn] && QUIZ[qn]._codeText) || '');
  var installed=ensurePackages(env,imports);
  if(installed.length){
    pushMsg({who:'ai',html:
      '<p>检测到代码 import 了 <b>'+esc(installed.join(' / '))+'</b>，平台正在自动为你安装……</p>'+
      '<div class="tip-line" style="margin:8px 0 0">环境 <b>'+esc(env.id)+'</b> · 你不需要手动 pip install，平台会自动补装。</div>'
    },mkey());
    setTimeout(pendingRun, 1100);
  }else{
    pendingRun();
  }
}

export function pushAfterRunOK(qn,q){
  var env=getCurrentEnv();
  var run=(env&&env.runs&&env.runs[0])||{elapsed:'2.35 s'};
  var html=
    '<h4>问题'+q.cn+' · 代码运行完成 ✓</h4>'+
    '<div class="run-summary ok">'+
    '  <div>运行环境 <b>'+esc(env?env.id:'env')+'</b> · Python '+esc(env?env.python:'3.10')+' · 用时 <b>'+esc(run.elapsed)+'</b>。</div>'+
    '  <div style="margin-top:6px">结果文件已写入 <span class="rs-kv">'+esc(q.file)+'</span>。我已读了关键输出，数值在合理范围内。</div>'+
    '</div>'+
    '<p>你可以选：</p>'+
    '<p class="next">下一步：先选一个解读角度，我给出结果解读，再请你评价这个结果。</p>';
  pushMsg({who:'ai',step:(q.step||(qn+1)),
    html:html,
    arts:[AR('result','问题'+q.cn+' · 运行结果 · '+esc(q.file),esc(run.elapsed))]
  },mkey());
  CUR_ACTS=null;
  setTimeout(askResultAngle,200);
}

export function pushAfterRunFail(qn,q){
  var env=getCurrentEnv();
  var html=
    '<h4>问题'+q.cn+' · 代码运行报错 ⚠</h4>'+
    '<div class="run-summary err">'+
    '  <div>运行环境 <b>'+esc(env.id)+'</b> 在执行 <b>'+esc(q.codeName)+'</b> 时抛出异常：</div>'+
    '  <pre>'+esc('KeyError: "时段末储电量"\\n  File "main.py", line 138, in <module>\\n    pivot[S_T] = X[144]')+'</pre>'+
    '</div>'+
    '<p><b>代码运行报错。</b>你可以直接在这里修改，或让我帮你定位问题。</p>'+
    '<p class="next">下一步：把你看到的报错信息告诉我，或点「让 AI 帮我定位」我会按当前代码逻辑给出最可能的修复方案。</p>';
  pushMsg({who:'ai',step:(q.step||(qn+1)),
    html:html,
    arts:[AR('code',q.codeName+' · 错误定位版','针对当前报错的最小修改建议')]
  },mkey());
  phase='adjust'; setPhase('adjust');
  applyChips(['让 AI 帮我定位','我手动改好了，再跑一遍','换模型试一下'],'直接告诉我报错内容也行');
}

/* ---------- 按钮：运行代码 / 查看环境信息 ---------- */
export function renderRunActs(qn){
  /* ~接入改动：智能体生成的代码只生成不运行 —— 页内那个「▶ 运行代码」打的是内置剧本的输出，
     挂在真实源码下面等于把示意值说成实算结果，所以换成沙箱 / 本地环境的通路 */
  if(codeRealOf(qn)) return codeLabActs(qn);
  /* ~接入改动（2026-10-08）：页内「运行代码」打的是内置剧本的假输出，已随剧本删除；
     要真跑就交给沙箱或本地环境（有真实代码时，上面那行 codeLabActs 已经接管） */
  return '<div class="run-acts">'+
    '<button class="abtn gh" onclick="openEnvDrawer()">查看环境信息</button>'+
    sandboxRunBtn(qn)+
    '<p class="hint" style="margin:6px 0 0;width:100%;font-size:12px;color:var(--ink-3)">环境已就绪 · 直接在页面里运行和调试，结果会出现在对话框里。</p>'+
  '</div>';
}

/* ---------- 抽屉：env 类型渲染 ---------- */
export function renderEnvBody(env){
  env=env||getCurrentEnv();
  if(!env){
    return '<div class="card"><div class="card-b"><p class="side-note">还没有创建任何环境。开始一场工作后会自动为当前赛题创建。</p></div></div>';
  }
  var installed=env.packages.filter(function(p){return p.status==='installed';});
  var installing=env.packages.filter(function(p){return p.status==='installing';});
  var pkgCount=installed.length;
  var runCount=env.runs.length;
  var okRuns=env.runs.filter(function(r){return r.status==='ok';}).length;
  var totalMs=0; for(var i=0;i<env.runs.length;i++){var s=parseFloat(env.runs[i].elapsed); if(!isNaN(s)) totalMs+=s*1000;}
  var totalSec=(totalMs/1000).toFixed(1);
  var autoInstalled=pkgCount-ENV_BASE_PKGS.length-1;
  return '<div class="env-card">'+
    '<div class="env-head">'+
      '  <div class="eh-icon">∎</div>'+
      '  <div class="eh-info"><strong>'+esc(env.id)+'</strong><span>'+esc(env.title)+' · 创建于 '+esc(env.created)+'</span></div>'+
      '  <div class="eh-meta">'+
      '    <span class="eh-chip">就绪</span>'+
      '    <span class="eh-chip">'+env.packages.length+' 个包</span>'+
      '    <span class="eh-chip">'+runCount+' 次运行 · '+okRuns+' 成功</span>'+
      '  </div>'+
    '</div>'+
    '<div class="env-stats">'+
      '  <div class="env-stat"><div class="es-k">Python</div><div class="es-v">'+esc(env.python)+'</div></div>'+
      '  <div class="env-stat"><div class="es-k">预装包</div><div class="es-v">'+ENV_BASE_PKGS.length+' 个</div></div>'+
      '  <div class="env-stat"><div class="es-k">自动补装</div><div class="es-v">'+autoInstalled+' 个</div></div>'+
      '  <div class="env-stat"><div class="es-k">运行总耗时</div><div class="es-v">'+totalSec+' s</div></div>'+
    '</div>'+
    '<div class="env-section-title">已装包</div>'+
    '<div class="env-pkgs">'+installed.map(function(p){
      return '<span class="env-pkg installed"><span class="ep-name">'+esc(p.name)+'</span><span class="ep-ver">'+esc(p.version)+'</span></span>';
    }).join('')+'</div>'+
    (installing.length?('<div class="env-section-title">正在补装</div>'+
      '<div class="env-pkgs">'+installing.map(function(p){
        return '<span class="env-pkg installing"><span class="ep-name">'+esc(p.name)+'</span><span class="ep-ver">'+esc(p.version)+'</span></span>';
      }).join('')+'</div>'):'')+
    '<div class="env-cmd">'+
      '  <span class="ec-tag">conda / pip</span>'+
      '  <code>pip freeze | grep -E "'+esc(env.packages.slice(0,5).map(function(p){return p.name;}).join('|'))+'…"</code>'+
      '  <span class="ec-copy" onclick="copyEnvFreeze(this)">复制</span>'+
    '</div>'+
    '<div class="env-section-title">运行历史（'+env.runs.length+' 次）</div>'+
    (env.runs.length?'<div class="env-runs">'+env.runs.map(function(r){
      var ico=r.status==='ok'?'✓':'!';
      var meta=r.status==='ok'? r.elapsed : (r.stderr||'运行失败').split('\\n')[0];
      return '<div class="env-run '+r.status+'">'+
        '  <div class="er-ico">'+ico+'</div>'+
        '  <div class="er-meta"><strong>问题 '+r.qn+' · '+esc(r.code)+'</strong>'+
        '    <span>'+(r.status==='ok'?'运行成功':'运行报错')+' · '+esc(r.at)+'</span>'+
        (r.status==='ok'? '<em>'+esc((r.stdout||'').split('\\n').slice(-1)[0])+'</em>' :
                          '<em>'+esc(meta)+'</em>')+
        '  </div>'+
        '  <div class="er-time"><b>'+esc(r.elapsed)+'</b>用时</div>'+
        '</div>';
    }).join('')+'</div>'
    :'<div class="side-note">还没有运行过代码。每运行一次都会记录在这里，可以点运行历史回看当时的输出。</div>')+
    '<div class="dl-row" style="margin-top:14px">'+
      '  <button class="dl" onclick="copyEnvCmd()">复制环境安装命令</button>'+
      '  <button class="dl" onclick="toast(\'已导出环境配置为 environment.yml（演示）\')">导出 environment.yml</button>'+
      '  <button class="dl p" onclick="getCurrentEnv()&&(getCurrentEnv().runs=[],refreshEnvDrawer(),renderEnvBadge(),toast(\'运行历史已清空\'))">重置运行历史</button>'+
    '</div>'+
  '</div>';
}

export function openEnvDrawer(){
  openDrawer('env','运行环境','独立沙箱 · 自动安装常用包 · 按需补装');
}
export function refreshEnvDrawer(){
  if(!state.drawerOpen||state.drawerType!=='env') return;
  var b=$('drawer-body'); if(b) b.innerHTML=renderEnvBody();
}
export function getCurrentEnv(){
  if(!CUR_ENV_ID) return null;
  return ENV_POOL[CUR_ENV_ID]||null;
}
export function copyEnvFreeze(btn){
  var env=getCurrentEnv(); if(!env) return;
  var txt=env.packages.map(function(p){return p.name+'=='+p.version;}).join('\\n');
  if(navigator.clipboard) navigator.clipboard.writeText(txt);
  btn.textContent='已复制'; setTimeout(function(){btn.textContent='复制';},1500);
}
export function copyEnvCmd(){
  var env=getCurrentEnv(); if(!env) return;
  var lines=env.packages.map(function(p){return 'pip install '+p.name+'=='+p.version;}).join('\\n');
  if(navigator.clipboard) navigator.clipboard.writeText(lines);
  toast('已复制 '+env.packages.length+' 条 pip install 命令');
}

/* ---------- 顶部 progress 旁的环境徽章 ---------- */
export function renderEnvBadge(){
  var el=$('w-env-badge'); if(!el) return;
  var env=getCurrentEnv();
  if(!env){ el.className='env-badge inactive'; el.innerHTML='<span>未创建环境</span>'; el.onclick=null; return; }
  el.className='env-badge';
  el.innerHTML='<span>环境已就绪 · '+esc(env.id)+' · '+env.packages.length+' 包</span>';
  el.onclick=openEnvDrawer;
}
export function ensureEnvForCurrentQ(){
  var qid=state.workId||('q-'+(state.detailId||'custom')+'-'+Date.now().toString(36));
  state.workId=qid;
  var env=getOrCreateEnv(qid, state.workTitle||'新赛题');
  CUR_ENV_ID=qid;
  env.status='ready';
  renderEnvBadge();
  return env;
}

/* ---------- AI 提示卡：环境已就绪 ---------- */
export function renderEnvReadyCard(env){
  var installed=env.packages.filter(function(p){return p.status==='installed';}).length;
  return '<div class="env-msg-card">'+
    '  <div class="emc-ico">∎</div>'+
    '  <div class="emc-text">'+
    '    <h5>运行环境 '+esc(env.id)+' · 已就绪</h5>'+
    '    <p>平台为你这道赛题创建了一个独立的沙箱（<b>Python '+esc(env.python)+'</b>），自动安装好了数学建模常用的 <b>'+installed+'</b> 个包。后续若代码需要额外依赖，平台会按需补装，你不需要手动 pip install。</p>'+
    '    <div class="emc-chips">'+
    '      <span>Python '+esc(env.python)+'</span>'+
    '      <span>numpy · pandas · scipy · matplotlib · scikit-learn</span>'+
    '      <span>openpyxl · pulp</span>'+
    '      <span>独立环境 · 跨题隔离</span>'+
    '    </div>'+
    '  </div>'+
    '</div>';
}

/* ---------- 给 QUIZ 各题绑定伪代码文本，便于检测 import 自动补装 ---------- */
export function bindQuizCodeText(){
  for(var i=0;i<QUIZ.length;i++){
    var q=QUIZ[i];
    q._codeText = [
      'import numpy as np',
      'import pandas as pd',
      'import matplotlib.pyplot as plt',
      'from scipy.optimize import linprog, differential_evolution',
      q.step>=2?'from sklearn.ensemble import RandomForestRegressor':'',
      q.step>=4?'import lightgbm as lgb':''
    ].filter(Boolean).join('\n');
  }
}
bindQuizCodeText();

/* ---------------- ④ 运行与结果解读：全部在本页面内完成 ---------------- */
/* 旧的外部实训平台跳转、结果文件上传流程已移除（页面内闭环） */

/* ---------------- ⑤ 结果解读：按用户选的角度给出解读，再问满意度 ---------------- */
export function showResultReading(angle){
  var q=QUIZ[qi];
  var R=q.result||{};
  var head={numeric:'数值合理性',compare:'和已有结果对比',meaning:'实际意义'};
  var body;
  if(angle==='numeric'){
    body='<p>先看数值。'+esc(R.audit||'关键输出都落在题目给定的物理范围内，没有出现负的购电量或超限的储电量。')+'</p>';
  }else if(angle==='compare'){
    body='<p>和题目给出的基准口径对照：本问的目标值比不做储能调度时更低，差额正好来自"低价时段存、高价时段放"的价差；四个问题的口径一致，可以直接横向比较。</p>';
  }else{
    body='<p>放回实际场景看：这条策略把储能当成了"时间搬运工"，在电价低谷充电、高峰放电，同时消纳了中午的富余光伏。对微网运行方来说，它给出的是可执行、可复核的调度建议。</p>';
  }
  pushMsg({who:'ai',step:q.step,
    html:'<h4>结果解读 · 问题'+q.cn+' · '+esc(head[angle]||'综合')+'</h4>'+body+
      '<p>以上解读全部基于本页运行输出的结果文件 <span class="mono">'+esc(q.file)+'</span>，原始数据没有被改动。</p>'+
      '<p class="next">下一步：告诉我你对这个结果是否满意 —— 满意就进入下一问，不满意我们回到调整或换模型。</p>',
    acts:[],auto:null},mkey());
  setTimeout(askSatisfaction,300);
}
export function actNext(){
  usedActs(CUR_ACTS);
  var q=QUIZ[qi];
  pushMsg({who:'me',html:'结果没问题，进入下一问'},mkey());
  thinking(function(){
    renderSteps(q.step);
    var nx=(qi<QUIZ.length-1)
      ? '进入<b>问题'+QUIZ[qi+1].cn+'</b>，我会先把这一问讲清楚并给出一张分析演示，再列出候选模型由你选。'
      : '生成<b>论文初稿</b>，把四问的模型、结果和你上传的运行数据汇成一篇完整初稿。';
    /* 结果只在对话里分析：不再往右侧弹结果卡片 */
    /* ~接入改动（2026-10-08）：结果正文只认智能体产物，内置剧本已删 */
    var resHtml=(q.result&&q.result.html)?q.result.html:analysisMissingHTML('问题'+q.cn+'的运行结果');
    pushMsg({who:'ai',html:resHtml+'<p class="next">下一步：'+nx+'</p>'},mkey());
    setTimeout(function(){ advanceQuestion(false); },900);
  });
}
/* 推进到下一问 / 论文；skipped=true 表示这一步是被用户跳过的，不输出结果 */
export function advanceQuestion(skipped){
  if(qi<QUIZ.length-1){
    qi++; pickRound=1; pendingPick=null;
    renderSteps(QUIZ[qi].step);
    phase='needAnalysis'; setPhase('needAnalysis');
    doAnalysis();
  }else{
    renderSteps(5);
    setTimeout(askPaperStyle,400);
  }
}
export function actAdjust(){
  usedActs(CUR_ACTS);
  var q=QUIZ[qi];
  pushMsg({who:'me',html:'结果有问题，我需要调整'},mkey());
  thinking(function(){
    pushMsg({who:'ai',html:'<h4>说说你遇到的问题</h4>'+
      '<p>请描述你遇到的问题，比如报错信息、结果异常的地方，或者上传相关文件。</p>'+
      '<p class="next">下一步：把你遇到的情况说清楚，我改完一版代码后，就在当前页面重新跑一遍。</p>'},mkey());
    phase='adjust'; setPhase('adjust');
    applyChips(['运行时报错了','结果数值明显偏大','跑一半卡住了，没出结果']);
  });
}
export function actRepick(){
  usedActs(CUR_ACTS);
  var q=QUIZ[qi];
  pushMsg({who:'me',html:'我想换个模型试试'},mkey());
  pickedMap={}; pickRound++;
  thinking(function(){
    pushMsg({who:'ai',html:'<h4>回到模型推荐环节</h4>'+
      '<p>好的，我们回到<b>候选模型</b>这一步。下面 '+((q.picks||[]).length)+' 个方案的取舍我再列一遍，每条都配了适用说明 —— 你点哪张卡片，我就按哪张重新生成代码，然后我们重新跑一遍。</p>'+
      '<p class="next">下一步：在候选卡片里点「选它」，我就按选中的方案重新生成代码。</p>'},mkey());
    setTimeout(function(){ doPicks(); },700);
  });
}

/* ---------------- ⑥ 调整：改完在当前页面重跑 ---------------- */
export function doFix(v){
  var q=QUIZ[qi];
  var kind=2;
  if(/报错|Traceback|KeyError|Error|崩溃|跑不通|运行不了|不运行|Exception/.test(v)) kind=0;
  else if(/偏大|偏小|不合理|不对|负数|发散|不收敛|异常|奇怪|离谱/.test(v)) kind=1;
  var head=['看起来是运行层面的问题','结果是数值异常，通常是建模假设或单位出错','我按你描述的方向改了一版'];
  var title=['报错排查建议','数值异常排查建议','针对性修改'];
  var fixArts=[AR('code',q.codeName+' · 修订版 v'+(2+fixRound(q)),'Python 3.10 · 改动处已加 # FIX 注释')];
  thinking(function(){
    var k=pushMsg({who:'ai',
      html:'<h4>'+title[kind]+'</h4>'+
        '<p>'+head[kind]+'。下面是基于你的描述，给出的最可能原因与改法：</p>'+
        '<ul>'+(((q.fixHints||[])[kind]||[]).map(function(h){ return '<li>'+esc(h)+'</li>'; }).join(''))+'</ul>'+
        '<p>以上改动已经写进新版代码（改动处都用 <span class="mono"># FIX</span> 注释标好了）。</p>'+
        '<p class="next">下一步：带着新版代码在当前页面重新跑一遍；如果还有问题，把新的报错贴回来，我们继续改。</p>',
      arts:fixArts},mkey());
    openArtOfType({arts:fixArts},k,'code');
    setTimeout(pushLab,900);
  });
}
export function fixRound(q){
  q._round=(q._round||0)+1;
  return q._round;
}

/* ---------------- ⑦ 论文 ---------------- */
export function doPaper(picked){
  thinking(function(){
    renderSteps(5);
    var node=buildPaperNode(picked);
    var k=pushMsg(node,mkey());
    autoOpenArt(node,k);
    phase='done'; setPhase('done');
    applyChips(node.chips);
  });
}

/* ---------- 右侧产物抽屉 ---------- */
/* ~接入改动（2026-10-09）：通用文本抽屉 —— 产物卡点开走这里。
   不复用 openDrawer(type)：那个按内置键去算 artBody，产物是任意文件名。 */
export function openArtifactView(title,sub,html){
  state.drawerOpen=true; state.drawerType='artifact';
  var d=$('drawer'); if(!d) return;
  d.classList.add('on'); d.classList.remove('wide');
  var t=$('d-title2'); if(t) t.innerHTML=esc(title||'产物')+'<span class="sub">'+esc(sub||'')+'</span>';
  var b=$('drawer-body'); if(b) b.innerHTML=html||'';
  var c=$('btn-drawer-close'); if(c) c.style.display='';
}
export function openArt(type,key){
  var m=ART[type];
  openDrawer(type,m.t,'点击左侧卡片查看 / 可手动收起');
  var cards=document.querySelectorAll('.acard');
  for(var i=0;i<cards.length;i++) cards[i].classList.remove('open');
  var el=$('art-'+key);
  if(el) el.classList.add('open');
}
export function openDrawer(type,title,sub){
  state.drawerOpen=true; state.drawerType=type;
  var d=$('drawer');
  d.classList.add('on');
  if(type==='code'||type==='paper') d.classList.add('wide'); else d.classList.remove('wide');
  $('d-title2').innerHTML=esc(title)+'<span class="sub">'+esc(sub||'')+'</span>';
  $('drawer-body').innerHTML=artBody(type);
  if(type==='code') wireRealCodeActions();   /* ~接入改动：真实代码的复制/下载在这里接上 */
  $('btn-drawer-close').style.display='';
  if(type==='animation'){ drawerAnim(ANIM_CUR); }
}
export function closeDrawer(silent){
  state.drawerOpen=false;
  $('drawer').classList.remove('on','wide');
  $('btn-drawer-close').style.display='none';
  var cards=document.querySelectorAll('.acard');
  for(var i=0;i<cards.length;i++) cards[i].classList.remove('open');
}
export function drawerAnim(k){
  if(!animDone(k)){ pendAnim(k); return; }
  ANIM_CUR=k;
  /* ~接入改动：真实档位用 blob URL 挂 iframe（与全屏层同一隔离口径）*/
  var stageShot=animRealURL(k)?animRealFrameHTML(k):animShotHTML(k);
  var st=$('d-stage'); if(st) st.innerHTML=fsBtnHTML(k)+stageShot;   /* 截图占位 + 全屏按钮 */
  wireAnimTabs();   /* ~接入改动：真实列表是渲染后才有的节点，事件在这里补绑 */
  ANIM_CUR_SET.map(function(a){return a[0]}).forEach(function(i){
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
    ANIM_CUR=cur;
    return '<div class="card"><div class="card-h">'+ART.animation.icon.replace('#fff','#17A2C4')+'<h3>可视化演示</h3>'+
        '<span class="tag-c" style="font-size:11px">已生成 '+doneN+' / '+ANIM_CUR_SET.length+'</span><div class="grow"></div>'+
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
        '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载</button></div>'+
      '<div class="card-b" style="padding:0"><div class="code-box">'+
        '<div class="code-top"><span class="f">main.py · Python 3.10 · 78 行</span><div class="grow"></div>'+
        '<button onclick="toast(\'代码已复制\')">复制</button><button onclick="runCode(this)">运行</button></div>'+
        '<pre class="code">'+hl(PY_CODE_CUR)+'</pre>'+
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
        '<button class="dl p" onclick="quickSay(\'结果没问题，进入下一问\')">确认，进入下一问</button>'+
        '<button class="dl" onclick="quickSay(\'换个模型再试\')">换个模型再试</button>'+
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
        '<button class="dl" onclick="quickSay(\'把摘要改得更学术一点\')">让 AI 改摘要</button>'+
        '<button class="dl" onclick="quickSay(\'补充灵敏度分析章节\')">补灵敏度分析</button>'+
      '</div></div></div>';
  }
  return '<div class="card"><div class="card-b">暂无内容</div></div>';
}
/* ================= 我的成果 ================= */
export let openWorkId =null, miniTab={};

export function renderMine(){
  if(!WORKS.length){
    $('mine-list').innerHTML='<div class="card"><div class="empty">'+
      '<svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'+
      '<h3>还没有生成任何成果</h3><p>去首页输入一道题目，10 分钟后你就会拥有第一篇论文初稿。</p></div></div>';
    return;
  }
  $('mine-list').innerHTML=WORKS.map(function(w){
    var on=!!w.share;
    return '<div class="wcard'+(openWorkId===w.id?' open':'')+'" id="wc-'+w.id+'">'+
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
            '<span>'+(openWorkId===w.id?'收起内容':'展开查看全部内容')+'</span>'+
          '</div>'+
        '</div>'+
        '<div class="switch-box" onclick="event.stopPropagation()">'+
          '<div class="st"><b>'+(on?'公开中':'仅自己可见')+'</b>'+(on?'其他同学可查看':'关闭分享后他人立刻看不到')+'</div>'+
          '<div class="sw'+(on?' on':'')+'" onclick="toggleShare(\''+w.id+'\',this)"></div>'+
        '</div>'+
      '</div>'+
      '<div class="wmore" id="wm-'+w.id+'" style="display:'+(openWorkId===w.id?'block':'none')+'">'+
        (openWorkId===w.id?miniHTML(w):'')+
      '</div>'+
    '</div>';
  }).join('');
}
export function toggleWork(id){
  if(openWorkId===id){ openWorkId=null; renderMine(); return; }
  openWorkId=id; renderMine();
  var el=$('wc-'+id);
  if(el) setTimeout(function(){ el.scrollIntoView({behavior:'smooth',block:'nearest'}); },60);
}
export function toggleShare(id,el){
  var w=WORKS.filter(function(x){return x.id===id})[0];
  if(!w) return;
  w.share=!w.share;
  el.classList.toggle('on',w.share);
  var box=el.parentNode.querySelector('.st');
  if(box) box.innerHTML='<b>'+(w.share?'公开中':'仅自己可见')+'</b>'+(w.share?'其他同学可查看':'关闭分享后他人立刻看不到');
  toast(w.share?'已开启分享：其他用户可查看该成果':'已关闭分享：他人立刻无法查看');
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
export function autoGrow(el){
  el.style.height='auto';
  el.style.height=Math.min(el.scrollHeight,200)+'px';
}
export function initPrototype(){
  var tabs=$('d-tabs').querySelectorAll('.tab');
  for(var i=0;i<tabs.length;i++){
    tabs[i].onclick=function(){ setDetailTab(this.getAttribute('data-tab')); };
  }
  var hi=$('home-input');
  hi.addEventListener('input',function(){ autoGrow(this); });
  hi.addEventListener('keydown',function(e){
    if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); sendFromHome(); }
  });
  var wi=$('work-input');
  wi.addEventListener('input',function(){ autoGrow(this); });
  wi.addEventListener('keydown',function(e){
    if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); sendInWork(); }
  });
  renderCarousel();
  renderFilters();
  renderGrid();
  startCarousel();
}

/* ⚠️ 这个 bridge 是模板字符串（反引号是它的结束符）：
 *    - 代码里要写反引号必须转义成 \`，注释里干脆别写 —— 顺手写一个就会把
 *      模板截断，报的是「Unexpected identifier」这种对不上号的语法错
 *    - 内联处理器里不要写 \' ，会被提前解义成 ' 而生成坏代码；参数走 data-*
 * ==================================================================
   迁移桥接层（非原型原码，本次新增）
   ================================================================== */

/** 演示模块已外置成 public/anims/mod-N.html → 改用 iframe 挂载，
 *  CSS 与全局变量天然隔离（原型当年是靠 Shadow DOM + 代理 document 达到同样效果）。
 *  为什么不用原来的 Shadow DOM 方案：外置成独立页面后浏览器本身就提供了隔离，
 *  再套一层 Shadow DOM 只会让「按 F12 排查」变难。 */
export function mountAnim(k) {
  unmountAnim()
  const holder = $('afs-stage')
  if (!holder) return false
  const ifr = document.createElement('iframe')
  ifr.className = 'anim-frame'
  ifr.setAttribute('data-anim', String(k))
  /* ~接入改动：真实档位（智能体生成的动画）用 blob URL，内置档位照旧走 public/anims/ */
  ifr.setAttribute('title', (animRealTitle(k) || animMeta(k)) + ' 可视化演示')
  ifr.setAttribute('src', animRealURL(k) || './anims/' + ANIM_PREFIX_CUR + k + '.html')
  holder.appendChild(ifr)
  ANIM_HOST = ifr
  return true
}

/* ── 沙箱衔接（非原型原码，本次新增）─────────────────────────────────────

   对话里代码生成好之后，用户可以选择把它丢进真沙箱去跑；跑完的产物再回到
   这条对话里。这两件事原型都没有，所以放在桥接层，规则与上面一致：
     - 按钮跟原型其它按钮一样走 inline onclick → 必须挂到 window（见下）
     - 跳转不在这里做 —— core 不认识路由，通过 hooks 交给接入方
     - 去程/回程的凭据格式见 data/runHandoff.ts
   注意：下面刻意不写内联处理器里的引号（让按钮从 data-* 读参数），
   因为这个 bridge 本身是模板字符串，写 \' 会被提前解成 ' 而生成出坏代码。 */

/** 「进入沙箱运行」按钮 —— 这道题在沙箱里没有环境时返回空串，按钮不出现 */
export function sandboxRunBtn(qn) {
  if (!sandboxReady()) return ''
  var q = QUIZ[qn] || {}
  return '<button class="abtn pri" onclick="openSandboxRun(' + qn + ')">进入沙箱运行（' + esc(q.codeName || 'main.py') + '）</button>'
}

/** inline onclick 的两个入口 —— 原型那套 HTML 只在 window 上找名字 */
export function openSandboxRun(qn) { gotoSandboxRun(qn) }
export function openSandboxArtifacts(sandboxId) { gotoSandboxArtifacts(sandboxId) }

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
     - 只在这一层动手：core 段里的原型逻辑仍逐字未改（除几处标了「~接入改动」的开口）

   与沙箱那套的区别：沙箱解决「怎么跑代码」，这里解决「分析和候选从哪来」。 */

/** 四问的中文序号，用来拼「问题一」这种说法 */
function analysisCnAt(i){ return (QUIZ[i]&&QUIZ[i].cn)||String(i+1); }

/**
 * 这一步挂哪几张产物卡。
 *
 * 内置剧本每一步给两张：一张分析卡（点开右侧文档）+ 一张可视化演示卡，
 * 并靠 auto:'animation' 自动弹出演示抽屉。真实通道顶掉的是**分析正文**，
 * 不是这两件事：
 *   - 分析卡必须留着 —— 它是打开真实产物文档的唯一入口，正文由
 *     artBody('analysis') 换成智能体的文档（见 analysisLiveBody）
 *   - 演示卡原样保留 —— 演示是平台能力，不算被替换
 *   - 自动弹出照旧 —— 那是既有流程行为
 */
function analysisArts(scope,qi,base){
  var kept=(base&&base.length)
    ? base.filter(function(a){ return a.type==='animation'; })
    : [];
  var title=scope==='global'?'全局分析 · 智能体生成':('问题'+analysisCnAt(qi)+' · 问题分析');
  var sub=scope==='global'
    ? '题意 · 数据 · 约束 · 四问关系（按题面生成）'
    : '目标 · 约束 · 易错点（按题面生成）';
  return [AR('analysis',title,sub)].concat(kept);
}

/**
 * 这次工作台是「从详情页进来的」还是「从首页输入题目进来的」。
 *
 * 进工作台时由 analysisBoot 记下来，后面每一步（尤其单问深挖那几次 run）
 * 都要用它 —— 它决定题面取内置的还是取用户刚输入的那段。
 */
let analysisFromDetail=false;

/** 本道题在题库里的题号；只有从详情页进来时它才代表本题 */
function analysisProtoId(){ return analysisFromDetail?(state.detailId||''):''; }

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
     （从详情页进来用的是题库里的内置题面）。flow 据此决定 caseId 与题面正文 */
  return H.resolveCase(fd?analysisProtoId():'', title||state.workTitle||'', fd, !fd&&attachHasProblem('home'));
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
 */
function analysisHeadHTML(ref){
  var H=getAnalysisHooks();
  var st=H?H.status():'idle';
  var line=st==='running'?'':'正在准备工作区…';
  if(st==='running'&&H&&H.progressText) line=H.progressText()||line;
  return '<h4>正在读题并生成分析</h4>'+
    '<p>智能体正在对<b>'+esc(ref.title||'这道题')+'</b>做题意分析与建模路线设计，一次跑完四个问题；跑完我会把真实分析接到下面的流程里。</p>'+
    analysisAttachNote(ref)+
    '<p class="an-meter">'+esc(line)+'</p>'+
    '<div class="run-acts"><button class="abtn gh an-skip">跳过等待</button></div>';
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
    H.artifactPreview(p,box,caseId).then(function(r){
      if(r) openArtifactView(r.title,r.sub,r.html);
    }).catch(function(){});
  });
}

/**
 * 往对话区追一张产物卡。
 *
 * 刷新时机 = **跑完这一下 + 用户手动点刷新**（2026-10-09 用户拍板）。
 * 刻意不轮询：智能体写产物实测要二三十分钟，逐秒打接口只是白烧请求；
 * 现在还没写完的，卡片上会如实写「可能还在写，过会儿点刷新再看」。
 */
function artifactCardBoot(caseId){
  var H=getAnalysisHooks();
  if(!H||!H.artifactMount) return;
  var el=document.createElement('div');
  el.className='msg ai';
  el.innerHTML='<div class="bubble"><div class="txt">'+artifactCardBoxHTML()+'</div></div>';
  workHost().appendChild(el);
  var box=el.querySelector('.art-card');
  if(!box) return;
  bindArtifactCard(box,H,caseId);
  H.artifactMount(box,caseId);
  H.artifactRefresh(box,caseId);
  scrollBottomIfStick();
}

/* ==================================================================
   分析报告卡（P2，2026-10-09）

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
 *
 * 为什么不再 el.remove()：这条通道以前把等待气泡当纯进度条，跑完就删；
 * 但需求要的是「把平台那边的对话内容留在站点对话里」—— 一删，智能体刚说的话、
 * 刚跑的工具就全没了。现在只在「真的收到过事件」时定格，其余情形（刷新后直接
 * 接回产物、压根没跑 run）仍按原来的方式删掉，不给对话区留空壳。
 *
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
   智能滚动（2026-10-09）

   读题气泡每 700ms 重画一次进度，早先那里是无条件 scrollBottom() —— 于是
   智能体一边输出、用户一边被拽回底部，前面的内容根本看不了。现在改成
   「粘底才跟随」：本来就贴着底部才跟着走；往上翻过就停手，用户自己滑回
   底部后自动恢复跟随。

   判据只看一件事：scrollTop 有没有**变小**（用户往上滚）。不用
   「距底部多少像素」判，是因为内容变高同样会触发 scroll 事件，那种情况
   不是用户操作，把它算进去会让跟随莫名其妙地关掉。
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

/* ==================================================================
   闸门卡片（HITL，2026-10-09）

   平台的 ui_form_advanced / ui_gate 是 external 工具：模型一调，run 就挂起等人
   填表。表单形状由 analysis 模块解析成 GateSpec（平铺字段描述），这里只负责
   画成卡片、把用户填的值送回挂起的那条 run —— 填完按同一 (threadId, runId) 续跑，
   所以对话区里仍是同一条气泡、同一段实时输出。

   两个纪律：
     · **不写内联 onclick**（bridge 是模板字符串，内联处理器里的引号会被提前解义），
       一律用 data-* + addEventListener；
     · 提交/取消后卡片**留在对话里**当记录（加 .done），不再被 700ms 轮询重画掉。
   ================================================================== */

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

/** 一个字段的 HTML。所有控件都带 data-key，提交时按它取值 */
function gateFieldHTML(f){
  var head='<span>'+esc(f.label||f.key)+(f.required?'<em>*</em>':'')+'</span>';
  var attrs=' data-key="'+esc(f.key)+'"'+(f.required?' data-req="1"':'');
  var i,o;
  if(f.kind==='radio-group'||f.kind==='checkbox-group'){
    var type=f.kind==='checkbox-group'?'checkbox':'radio';
    var opts='';
    for(i=0;i<f.options.length;i++){
      o=f.options[i];
      opts+='<label class="gate-opt'+(gateInitChecked(f,o)?' on':'')+'"><input type="'+type+'"'+attrs+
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
  for(var i=0;i<g.fields.length;i++) fields+=gateFieldHTML(g.fields[i]);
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

/** 从卡片上读出用户填的值（多选是数组，数字转 Number） */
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
  return out;
}

/** 必填项为空就拦下来 —— 提交一份缺字段的答复，智能体只能再来问一次 */
function gateMissing(card){
  var nodes=card.querySelectorAll('[data-req="1"]');
  for(var i=0;i<nodes.length;i++){
    var el=nodes[i], k=el.getAttribute('data-key');
    if(el.type==='checkbox'){
      var picked=card.querySelectorAll('input[type=checkbox][data-key="'+k+'"]:checked');
      if(!picked.length) return k;
    }else if(el.type==='radio'){
      if(!card.querySelector('input[type=radio][data-key="'+k+'"]:checked')) return k;
    }else if(!String(el.value||'').trim()){
      return k;
    }
  }
  return '';
}

/** 提交/取消后把卡片定格：留在对话里当记录，不再被轮询重画 */
function gateFreeze(card,note){
  card.className='gate-card done';
  card.setAttribute('data-locked','1');
  var old=card.querySelector('.gate-note');
  if(old) old.textContent=note;
}

function bindGateCard(card,g,scope,qi,H){
  /* 选中态描边（不用 :has()，老一点的浏览器也能对上） */
  card.addEventListener('change',function(ev){
    var t=ev.target;
    if(!t||!t.getAttribute) return;
    var key=t.getAttribute('data-key');
    if(!key) return;
    var group=card.querySelectorAll('input[data-key="'+key+'"]');
    for(var i=0;i<group.length;i++){
      var lab=group[i].closest('.gate-opt');
      if(lab) lab.className='gate-opt'+(group[i].checked?' on':'');
    }
  });
  card.addEventListener('click',function(ev){
    var t=ev.target;
    if(!t||t.tagName!=='BUTTON') return;
    var act=t.getAttribute('data-act');
    if(!act) return;
    if(act==='cancel'){
      gateFreeze(card,'已取消这次确认。可以重新发一次题，或在工作台里继续追问。');
      if(scope==='global') H.gateCancel(); else H.gateCancelQuestion(qi);
      return;
    }
    if(act!=='submit') return;
    var missing=gateMissing(card);
    if(missing){ toast('有必填项还没填：'+missing,IC_WARN); return; }
    var values=gateReadValues(card);
    gateFreeze(card,'已提交，智能体继续处理…');
    if(scope==='global') H.gateSubmit(values); else H.gateSubmitQuestion(qi,values);
  });
}

/**
 * 对账式挂闸门：每 700ms 看一眼「这条气泡所属的那次 run 有没有挂起的闸门」。
 * 有就画卡（已画过同一张就跳过），没有就把还没提交过的卡片收掉。
 */
function syncGate(host,scope,qi,H){
  var box=host.querySelector('.gate-card');
  if(box&&box.getAttribute('data-locked')==='1') return;   /* 已提交/已取消，留在对话里当记录 */
  var g=null;
  if(scope==='global'){ if(H.gateGlobal) g=H.gateGlobal(); }
  else if(H.gateQuestion) g=H.gateQuestion(qi);
  if(!g){ if(box) box.remove(); return; }
  if(box){
    if(box.getAttribute('data-gate')===g.interruptId) return;
    box.remove();
  }
  /* 挂进气泡的**内容流**（.txt），不能挂在 .msg 上 —— 那个是 flex 行（头像 + 气泡），
     挂上去卡片会跑到气泡**右边**去，看着像突然多出一列侧栏 */
  var mount=host.querySelector('.txt')||host;
  var wrap=document.createElement('div');
  wrap.innerHTML=gateCardHTML(g);
  var card=wrap.firstChild;
  mount.appendChild(card);
  bindGateCard(card,g,scope,qi,H);
  scrollBottomIfStick();
}

/**
 * 进工作台时的读题闸门。
 *
 * 一次 run 覆盖四个问题，所以只在入口等一次；后面每一步读的都是同一份缓存，
 * 不会再等第二次。失败 / 超时 / 用户点跳过，都直接放行走内置剧本。
 */
export function analysisBoot(title,fromDetail,cb){
  analysisFromDetail=!!fromDetail;   /* 后面每一步都要用它决定题面来源 */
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
  var skipBtn=el.querySelector('.an-skip');
  if(skipBtn) skipBtn.addEventListener('click',function(){ H.skip(); });

  /* 刷新后产物可能已经在会话里 —— 先试读；读到就不烧模型调用 */
  H.reuse(ref).then(function(ok){
    if(done) return;
    if(ok) finish(); else H.start(ref);
  }).catch(function(){ if(!done) H.start(ref); });

  timer=setInterval(function(){
    var st=H.status();
    /* 只重写头部，实时区原样累加 */
    var head=el.querySelector('.an-head');
    if(head&&!done) head.innerHTML=analysisHeadHTML(ref);
    if(H.liveRender) H.liveRender(liveBox);
    syncGate(el,'global',0,H);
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
      }
      finish();
    }
  },700);
}

/* ── 单问深挖（本轮新增）──────────────────────────────────────────────────

   全局那次 run 是「一次覆盖四问」，每一问只分到一节。走到某一问时再让智能体
   **只盯这一问**做一次：真机实测同一道题、同一个问题，单独做的篇幅是全局里
   那一节的 20 倍以上（30 行 → 730 行）。

   什么时候**不**跑：全局那次已经真的分析过这一问（不是占位），或者这一问
   之前已经深挖过 —— 有内容就别重复烧模型调用。 */

/** 单问深挖气泡的**头部**（实时区同样由旁边的 .lv-stream 承载） */
function analysisQHeadHTML(qi){
  var H=getAnalysisHooks();
  var st=H?H.questionStatus(qi):'idle';
  var cn=analysisCnAt(qi);
  var line=st==='running'&&H&&H.questionProgressText?H.questionProgressText(qi):'正在准备工作区…';
  return '<h4>正在深挖问题'+esc(cn)+'</h4>'+
    '<p>这次只让智能体做<b>问题'+esc(cn)+'</b>这一问，所以它写得比全局那次细得多 —— 同一道题单独做一问，篇幅通常是全局里那一节的二十倍以上。</p>'+
    '<p class="src-note">这一问会久一些（真机实测约 20 分钟）。你可以先跳过，流程照走，回头再来看。</p>'+
    '<p class="an-meter">'+esc(line)+'</p>'+
    '<div class="run-acts"><button class="abtn gh an-qskip">跳过等待</button></div>';
}

/**
 * 进某一问前的深挖闸门。
 *
 * 与 analysisBoot 同构（等待可跳过、失败如实说原因、超时回落、结束时定格），
 * 差别只有一处：它是**按问**的，而且会先判断「这一问到底值不值得再跑一次」。
 */
export function analysisBootQuestion(qi,cb){
  var H=getAnalysisHooks();
  if(!H){ cb(); return; }
  /* 全局那次就没跑通（未登录 / 后端不可用 / 用户点了跳过）→ 这一问别再重试一遍，
     否则四问会各失败一次，白等四轮 */
  if(H.status()==='failed'){ cb(); return; }
  /* 全局那次已经真分析过这一问 → 直接用，不重复烧调用 */
  if(H.globalHasQuestion(qi)){ cb(); return; }
  /* 这一问之前深挖过（刷新后重走流程会走到这里）→ 也直接用 */
  if(H.hasQuestionRun(qi)){ cb(); return; }
  var ref=analysisRef(state.workTitle,analysisFromDetail);
  if(!ref){ cb(); return; }

  var el=document.createElement('div');
  el.className='msg ai';
  el.innerHTML='<div class="bubble"><div class="txt">'+
    '<div class="an-head">'+analysisQHeadHTML(qi)+'</div>'+
    liveBoxHTML()+
    '</div></div>';
  workHost().appendChild(el);
  scrollBottom();

  var liveBox=el.querySelector('.lv-stream');
  if(H.liveMount) H.liveMount(liveBox);

  var done=false, timer=null;
  function finish(){
    if(done) return; done=true;
    if(timer) clearInterval(timer);
    sealRunBubble(el,liveBox,H);
    cb();
  }
  var skipBtn=el.querySelector('.an-qskip');
  if(skipBtn) skipBtn.addEventListener('click',function(){ H.skipQuestion(qi); });

  /* 刷新后产物可能已经在会话里 —— 先试读，读到就不烧模型 */
  H.reuseQuestion(ref,qi).then(function(ok){
    if(done) return;
    if(ok) finish(); else H.startQuestion(ref,qi);
  }).catch(function(){ if(!done) H.startQuestion(ref,qi); });

  timer=setInterval(function(){
    var st=H.questionStatus(qi);
    var head=el.querySelector('.an-head');
    if(head&&!done) head.innerHTML=analysisQHeadHTML(qi);
    if(H.liveRender) H.liveRender(liveBox);
    syncGate(el,'question',qi,H);
    /* 粘底才滚 —— 这一问要跑 20 分钟，用户更难忍受被反复拽到底部 */
    scrollBottomIfStick();
    if(st==='done'||st==='failed'){
      if(st==='failed'){
        /* 内置剧本已删（2026-10-08）：如实说这一问没拿到，不拿写死内容顶 */
        var why=H.questionFailureText(qi)||'';
        pushMsg({who:'ai',html:'<h4>问题'+esc(analysisCnAt(qi))+'这次没等到分析结果</h4>'+
          '<p class="src-note">这一问的内容同样由智能体实时生成，本次没拿到；其余问题不受影响。</p>'+
          (why?'<p class="src-note">原因：'+esc(why)+'</p>':'')},mkey());
      }
      finish();
    }
  },700);
}

/**
 * 「这一步没拿到智能体内容」的如实说明。
 *
 * 内置演示剧本已整体删除（2026-10-08），所以拿不到真产物时**不能装作有** ——
 * 说清楚这一步归谁负责、用户可以怎么办，比塞一段写死内容诚实得多。
 */
function analysisMissingHTML(what){
  return '<h4>还没有拿到'+esc(what)+'</h4>'+
    '<p class="src-note">这一步的内容由智能体实时生成，本次没有返回可用的结果。'+
    '你可以在下方输入框里追问，或者重新发一次题（重开会话会重新生成一遍）。</p>';
}

/** 取某一步的真实分析；未就绪返回 null（调用方据此如实提示，不再回落内置剧本） */
export function analysisSlice(scope,qi){
  var H=getAnalysisHooks();
  if(!H||H.status()!=='done') return null;
  var opts={step:0,cnAt:analysisCnAt}, base=[];
  /* ~接入改动（2026-10-08）：内置剧本里的演示卡已删，base 恒为空 ——
     演示卡由产物自己带（analysisArts 会给真产物前插一张分析卡） */
  if(scope!=='global'){
    var q=QUIZ[qi]; if(!q) return null;
    opts.step=q.step;
  }
  var t=H.takeContent(scope,qi,opts);
  if(!t||!t.html) return null;
  var arts=analysisArts(scope,qi,base);
  var node={who:'ai',step:opts.step,html:t.html,arts:arts,chips:t.chips};
  /* 演示自动弹出是既有流程行为，真实通道下照旧 */
  var hasAnim=arts.some(function(a){ return a.type==='animation'; });
  if(hasAnim) node.auto='animation';
  return node;
}

/** 候选模型：候选取自 solution_map，形状与内置 picks 一致（所以下游不用改） */
export function analysisPicksNode(q){
  var H=getAnalysisHooks();
  if(!H||H.status()!=='done') return null;
  var picks=H.takePicks(qi,{step:q.step,cnAt:analysisCnAt});
  if(!picks||!picks.length) return null;
  return {step:q.step,key:q.key+'_r'+pickRound,
    html:'<h4>'+esc(q.picksTitle)+'</h4>'+H.picksNote()+
      '<p>下面这些方案都能走通，差别在严谨程度与可扩展性。我不替你拍板，点一张卡片右侧的「选它」：</p>'+
      '<p class="next">下一步：可以先看看要不要对比；确定后就点一张卡片右侧的「选它」。</p>',
    picks:picks};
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
  attachStripSync('work');   /* 先亮出「上传中」—— 不然这一段是看不见的 */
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
  analysisBoot(state.workTitle,!!analysisFromDetail,function(){ thinking(doGlobal); animationBoot(); });
}

/* ── S2 真实动画通道（非原型原码，本轮新增）───────────────────────────────

   把「分析 → 可视化演示」从**内置演示**换成分析动画智能体实时生成：
   与对话并行跑（不阻塞当前步骤），右下角小浮窗报进度；生成完的每一档
   登记进 ANIM_BANK，内容用 blob URL 挂 iframe（与全屏层同一隔离口径）。

   诚实性三条：
     - 接管期间**不登记内置演示**（regAnims 改走 animRealRegister），
       免得真实与内置混在一张列表里分不清；
     - 失败不说成成功：抽屉里如实写「这一档没有真实产物」；
     - 换题 / 重试把上一题留下的 blob URL 全部 revoke。 */

var ANIM_REAL_ON=false;         /* 真实动画是否接管（接管期间内置演示让位） */
var ANIM_REAL_TRIED=false;      /* 这道题是否试过真实通道（区分「没试过」与「试过但失败」） */
var ANIM_REAL_URLS={};          /* k → blob URL */
var ANIM_FLOAT_EL=null, ANIM_FLOAT_TIMER=null, ANIM_FLOAT_MUTED=false;

/** 真实动画是否已接管 */
function animRealActive(){ return ANIM_REAL_ON; }

/** 已就绪的真实档位；未就绪返回空数组 */
function animRealItems(){
  var A=getAnimationHooks();
  if(!A||A.status()!=='done') return [];
  return A.takeAnims()||[];
}

/** 按站点键找一档 */
function animRealItem(k){
  var list=animRealItems();
  for(var i=0;i<list.length;i++) if(String(list[i].k)===String(k)) return list[i];
  return null;
}

function animRealTitle(k){ var it=animRealItem(k); return it?it.title:''; }

/** 这一档的 blob URL（懒创建；没有这一档返回空串） */
function animRealURL(k){
  var it=animRealItem(k);
  if(!it||!it.html) return '';
  if(!ANIM_REAL_URLS[k]){
    try{ ANIM_REAL_URLS[k]=URL.createObjectURL(new Blob([it.html],{type:'text/html'})); }
    catch(e){ return ''; }
  }
  return ANIM_REAL_URLS[k];
}

/** 撤掉所有 blob URL（换题 / 重试 / 重新开始） */
function animRealRevoke(){
  for(var k in ANIM_REAL_URLS){
    if(!Object.prototype.hasOwnProperty.call(ANIM_REAL_URLS,k)) continue;
    try{ URL.revokeObjectURL(ANIM_REAL_URLS[k]); }catch(e){}
  }
  ANIM_REAL_URLS={};
}

/** 把真实档位登记进 ANIM_BANK（regAnims 在接管期间改走这里） */
function animRealRegister(){
  var list=animRealItems();
  for(var i=0;i<list.length;i++){
    var it=list[i], hit=null;
    for(var j=0;j<ANIM_BANK.length;j++) if(String(ANIM_BANK[j].k)===String(it.k)) hit=ANIM_BANK[j];
    if(hit){ hit.title=it.title; hit.sub=it.sub; }
    else ANIM_BANK.push({k:String(it.k),title:it.title,sub:it.sub});
  }
  refreshAnimDrawer();     /* 抽屉开着就立刻换成真实内容 */
}

/** 舞台里的真实动画：iframe 挂 blob URL（与全屏层同一隔离口径） */
function animRealFrameHTML(k){
  var url=animRealURL(k);
  if(!url) return '';
  return '<iframe class="anim-frame" data-anim="'+esc(String(k))+'" title="'+esc(animRealTitle(k)||'分析动画')+'" src="'+esc(url)+'"></iframe>';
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
  if(!ANIM_REAL_TRIED) return '';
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
        '<div class="stage dim"><div class="stage-empty">'+esc(tip)+'<span>动画与对话并行生成，生成完会自动出现在这里</span></div></div>'+
        '<p class="src-note">这里的动画由分析动画智能体按本题题面生成，不是平台内置演示。'+(why?('这次没拿到：'+esc(why)+'。'):'')+'</p>'+
      '</div></div>';
  }
  var cur=String(ANIM_CUR), has=false;
  for(var i=0;i<list.length;i++) if(String(list[i].k)===cur) has=true;
  if(!has) cur=String(list[0].k);
  ANIM_CUR=cur;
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

/* 进度浮窗：动画在后台跑，进度不能占对话区，也不该打断当前步骤 */

function animFloatEnsure(){
  if(ANIM_FLOAT_EL&&document.body.contains(ANIM_FLOAT_EL)) return ANIM_FLOAT_EL;
  var el=document.createElement('div');
  el.className='an-float';
  document.body.appendChild(el);
  ANIM_FLOAT_EL=el;
  return el;
}

function animFloatHide(){
  if(ANIM_FLOAT_EL&&ANIM_FLOAT_EL.parentNode) ANIM_FLOAT_EL.parentNode.removeChild(ANIM_FLOAT_EL);
  ANIM_FLOAT_EL=null;
}

function animFloatRender(){
  var A=getAnimationHooks();
  if(!A){ animFloatHide(); return; }
  var st=A.status();
  if(st==='running'&&ANIM_FLOAT_MUTED){ animFloatHide(); return; }
  var line=A.progressText?A.progressText():'';
  var body='';
  if(st==='running'){
    body='<div class="anf-h">正在生成分析动画</div>'+
      '<p class="anf-l">'+esc(line||'正在准备工作区…')+'</p>'+
      '<p class="anf-n">动画与对话并行跑，不影响你继续操作；生成完会出现在右侧「可视化演示」里。</p>'+
      '<div class="run-acts"><button class="abtn gh anf-hide">先收起</button></div>';
  }else if(st==='failed'){
    body='<div class="anf-h">分析动画这次没有生成出来</div>'+
      '<p class="anf-n">'+esc(A.failureText()||'没拿到可用的动画产物')+'</p>'+
      '<p class="anf-n">对话流程不受影响；「可视化演示」里会如实写明这一档没有真实产物。</p>'+
      '<div class="run-acts"><button class="abtn gh anf-hide">知道了</button></div>';
  }
  if(!body){ animFloatHide(); return; }
  var el=animFloatEnsure();
  if(el.getAttribute('data-st')===st&&el.getAttribute('data-line')===line) return;
  el.setAttribute('data-st',st);
  el.setAttribute('data-line',line);
  el.innerHTML=body;
  var b=el.querySelector('.anf-hide');
  if(b) b.addEventListener('click',function(){ ANIM_FLOAT_MUTED=true; animFloatHide(); });
}

function animFloatWatch(){
  var A=getAnimationHooks();
  if(!A) return;
  if(ANIM_FLOAT_TIMER) clearInterval(ANIM_FLOAT_TIMER);
  ANIM_FLOAT_TIMER=setInterval(function(){
    var st=A.status();
    animFloatRender();
    if(st==='done'){
      clearInterval(ANIM_FLOAT_TIMER); ANIM_FLOAT_TIMER=null;
      ANIM_REAL_ON=true;
      animRealRegister();
      if(!ANIM_FLOAT_MUTED) animFloatHide();
    }else if(st==='failed'){
      clearInterval(ANIM_FLOAT_TIMER); ANIM_FLOAT_TIMER=null;
      ANIM_REAL_ON=false;
      animFloatRender();
      if(!ANIM_FLOAT_MUTED) setTimeout(animFloatHide,6000);
      refreshAnimDrawer();
    }
  },900);
}

/**
 * 进工作台后由 analysisBoot 的回调**并行**发起（对话不等它）。
 *
 * 前置条件是 S1 真的跑通了：上游没有分析产物，动画无从谈起 —— 这时直接返回，
 * 内置演示照旧（不是失败，是设计）。
 */
export function animationBoot(){
  var A=getAnimationHooks();
  var S=getAnalysisHooks();
  if(!A||!S||S.status()!=='done') return;
  var ref=analysisRef(state.workTitle,analysisFromDetail);
  if(!ref) return;
  ANIM_REAL_TRIED=true;
  ANIM_FLOAT_MUTED=false;
  ANIM_REAL_ON=true;          /* 接管期间内置演示不登记 */
  animRealRevoke();           /* 上一题留下的 blob URL 全部撤掉 */
  animFloatRender();
  A.reuse(ref).then(function(ok){
    if(ok){ ANIM_REAL_ON=true; animRealRegister(); animFloatHide(); }
    else A.start(ref);
  }).catch(function(){ A.start(ref); });
  animFloatWatch();
}

/* ── S3 真实代码通道（非原型原码，本轮新增）───────────────────────────────

   把「选定模型 → 代码」从**内置剧本代码**换成解题代码智能体实时生成：
   选定后弹等待气泡（可跳过），完成后真实源码包交给抽屉展示。

   与 S2 的关键差别：智能体的契约是**只生成不运行**（executed_problem_code:false）。
   所以页内那个「▶ 运行代码」不给 —— 它打的是内置剧本的输出，挂在真实源码下面
   等于把示意值说成实算结果。只留「复制 / 下载 / 交给沙箱」。 */

/** 这道题该用哪份题面（与 S2 同一口径） */
function codegenRef(){ return analysisRef(state.workTitle,analysisFromDetail); }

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

/** 代码生成的等待气泡：进度 + 跳出口 + 「只生成不运行」的实话 */
function codeWaitHTML(qi){
  var C=getCodegenHooks();
  var st=C?C.questionStatus(qi):'idle';
  var cn=analysisCnAt(qi);
  var line=st==='running'&&C?C.questionProgressText(qi):'正在准备工作区…';
  return '<h4>正在为问题'+esc(cn)+'生成代码</h4>'+
    '<p>解题代码智能体按你刚选的模型在写这一问的完整源码包（主程序 + 运行说明 + 依赖清单），所以会久一些。</p>'+
    '<p class="src-note">这条通道只生成代码、不在页面里运行 —— 拿到之后可以复制、下载，或交给沙箱去跑。</p>'+
    '<p class="an-meter">'+esc(line)+'</p>'+
    '<div class="run-acts"><button class="abtn gh code-skip">不等了，先跳过</button></div>';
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
  el.innerHTML='<div class="bubble"><div class="txt">'+codeWaitHTML(qi)+'</div></div>';
  workHost().appendChild(el);
  scrollBottom();

  var done=false,timer=null;
  function finish(){
    if(done) return; done=true;
    if(timer) clearInterval(timer);
    el.remove();
    cb();
  }
  var skipBtn=el.querySelector('.code-skip');
  if(skipBtn) skipBtn.addEventListener('click',function(){ C.skipQuestion(qi); });

  /* 刷新后产物可能已经在会话里 —— 先试读；读到就不烧模型调用 */
  C.reuseQuestion(ref,qi,model).then(function(ok){
    if(done) return;
    if(!ok) C.startQuestion(ref,qi,model);
  }).catch(function(){ if(!done) C.startQuestion(ref,qi,model); });

  timer=setInterval(function(){
    var st=C.questionStatus(qi);
    var t=el.querySelector('.txt');
    if(t) t.innerHTML=codeWaitHTML(qi);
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
          '<p class="next">下一步：把源码交给沙箱或本地环境去跑。</p>'},mkey());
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

/** 真实代码在用时页内不给运行：只留通往沙箱 / 本地环境的通路 */
function codeLabActs(qn){
  var q=QUIZ[qn]||{};
  return '<div class="run-acts">'+sandboxRunBtn(qn)+
    '<p class="hint" style="margin:6px 0 0;width:100%;font-size:12px;color:var(--ink-3)">这段代码由解题代码智能体按本题题面生成（'+esc(q.codeName||'main.py')+'），只生成不运行 —— 页内不给模拟运行，要跑请交给沙箱或本地环境。</p>'+
  '</div>';
}

/** 跳过「运行」这一步时的实话：往下走的是内置演示结果，是示意值 */
function codeSampleNotice(){
  return '<h4>说明一下这批结果</h4><p>往下走用的是<b>平台内置的演示结果</b>，是<b>示意值</b>，不是这道题的实算结果 —— 真实数值要等你把智能体生成的源码交给沙箱或本地环境跑出来。</p>';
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
      '<button class="btn-ghost" data-act="download">下载</button></div>'+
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
  ANIM_REAL_ON=false;
  ANIM_REAL_TRIED=false;
  ANIM_FLOAT_MUTED=false;
  if(ANIM_FLOAT_TIMER){ clearInterval(ANIM_FLOAT_TIMER); ANIM_FLOAT_TIMER=null; }
  animFloatHide();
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
var WORK_HOSTS={};      /* taskId -> 该任务的对话区容器 */
var WORK_HOST_ID='';    /* 当前挂在 #stream-in 里的那条任务的 id */

function workKey(){
  var W=getWorkHooks();
  return (W&&W.currentId)?(W.currentId()||''):'';
}

/** 把某条任务的容器切到前台（换台） */
function workHostShow(key){
  var slot=$('stream-in'); if(!slot||!key) return null;
  var el=WORK_HOSTS[key];
  if(!el){
    el=document.createElement('div');
    el.className='stream-in';              /* 宽度约束沿用原型那条 .stream-in */
    el.setAttribute('data-work-task',key);
    WORK_HOSTS[key]=el;
  }
  if(el.parentNode!==slot){
    /* 清 slot 只是把「上一条任务」的容器摘下来，节点与它的子树都还在 WORK_HOSTS 里，
       被摘下的那条任务继续往自己的 DOM 写也写得到，切回来原样可见 */
    slot.innerHTML='';
    slot.appendChild(el);
  }
  WORK_HOST_ID=key;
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
  var el=WORK_HOSTS[key];
  if(el&&el.parentNode===slot) return el;
  return workHostShow(key);
}

/** 给页面外壳用：当前任务的对话区容器（沙箱快照 / 离开前快照要读写的那个） */
function workHostEl(){ var el=workHost(); return el||$('stream-in'); }

/** 任务被移除时把它的容器也丢掉，别把 DOM 攒在内存里 */
function workSessionDrop(key){
  if(!key) return;
  var el=WORK_HOSTS[key];
  if(el&&el.parentNode) el.parentNode.removeChild(el);
  delete WORK_HOSTS[key];
  if(WORK_HOST_ID===key) WORK_HOST_ID='';
}

/** 开题：登记一条任务（由 startWork 调用） */
function workSessionBegin(fromDetail){
  var W=getWorkHooks(); if(!W) return;
  W.begin({
    title: state.workTitle||'',
    protoId: fromDetail?(state.detailId||''):'',
    fromDetail: !!fromDetail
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
  analysisFromDetail=!!t.fromDetail;   /* 后面每一步取题面都要用它，别留 false */
  var wt=$('w-title');
  if(wt) wt.textContent=state.workTitle.length>46?state.workTitle.slice(0,46)+'…':state.workTitle;
  var tag=$('w-tag');
  if(tag) tag.textContent=t.fromDetail?'2026 真题复现':'新题目';
  var host=workHostShow(t.id);
  if(host&&!host.childNodes.length&&t.stream) host.innerHTML=t.stream;

  /* 分析通道是模块级单例：换到这一条之前先把上一条的全局结果与四问深挖摘掉，
     否则渲染层会把**上一条任务**的分析贴进这一条的对话里。摘完再试接回本条的
     既有产物（reuse 命中就不再烧模型调用；没命中就维持空态，等用户推进流程）。 */
  var H=getAnalysisHooks();
  if(H){
    if(H.resetRuns) H.resetRuns();
    var ref=analysisRef(state.workTitle,!!t.fromDetail);
    if(ref&&H.reuse) H.reuse(ref);
  }

  go('work');
  scrollBottom();
  return true;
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
    "renderResultPanel": renderResultPanel,
    "openWorkFromDetail": openWorkFromDetail,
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
    "rememberFlow": rememberFlow,
    "otherInputHTML": otherInputHTML,
    "flowGateHTML": flowGateHTML,
    "toggleOtherInput": toggleOtherInput,
    "cancelOtherInput": cancelOtherInput,
    "classifyCustomFlow": classifyCustomFlow,
    "submitOtherInput": submitOtherInput,
    "pushFlowGate": pushFlowGate,
    "restoreFlowGate": restoreFlowGate,
    "chooseFlow": chooseFlow,
    "skipFlow": skipFlow,
    "continueAfterFlow": continueAfterFlow,
    "openQuestionPause": openQuestionPause,
    "resumeQuestionPause": resumeQuestionPause,
    "backToPreviousDecision": backToPreviousDecision,
    "renderSteps": renderSteps,
    "jumpStep": jumpStep,
    "skipStep": skipStep,
    "artHTML": artHTML,
    "picksHTML": picksHTML,
    "submitCustomModel": submitCustomModel,
    "actsHTML": actsHTML,
    "usedActs": usedActs,
    "fileChipsHTML": fileChipsHTML,
    "msgHTML": msgHTML,
    "pushMsg": pushMsg,
    "openArtOfType": openArtOfType,
    "autoOpenArt": autoOpenArt,
    "applyChips": applyChips,
    "thinking": thinking,
    "startWork": startWork,
    "doGlobal": doGlobal,
    "sendInWork": sendInWork,
    "quickSay": quickSay,
    "pushFlowAnswer": pushFlowAnswer,
    "nudge": nudge,
    "isQuestion": isQuestion,
    "wantsAdvance": wantsAdvance,
    "offTopicAnswer": offTopicAnswer,
    "askUnderstanding": askUnderstanding,
    "modelCompareHTML": modelCompareHTML,
    "showModelCompare": showModelCompare,
    "askModelCompare": askModelCompare,
    "askPickAgain": askPickAgain,
    "questionHasParams": questionHasParams,
    "askParameter": askParameter,
    "askResultAngle": askResultAngle,
    "askSatisfaction": askSatisfaction,
    "finishResultDecision": finishResultDecision,
    "askPaperStyle": askPaperStyle,
    "figurePickHTML": figurePickHTML,
    "toggleAllFigures": toggleAllFigures,
    "askFigureSelection": askFigureSelection,
    "readFigurePicks": readFigurePicks,
    "confirmFigureSelection": confirmFigureSelection,
    "buildPaperNode": buildPaperNode,
    "userTurn": userTurn,
    "replySide": replySide,
    "doAnalysis": doAnalysis,
    "doPicks": doPicks,
    "choosePick": choosePick,
    "pushLab": pushLab,
    "simOutForQ": simOutForQ,
    "getOrCreateEnv": getOrCreateEnv,
    "detectImports": detectImports,
    "ensurePackages": ensurePackages,
    "runLocalCode": runLocalCode,
    "pushAfterRunOK": pushAfterRunOK,
    "pushAfterRunFail": pushAfterRunFail,
    "renderRunActs": renderRunActs,
    "renderEnvBody": renderEnvBody,
    "openEnvDrawer": openEnvDrawer,
    "refreshEnvDrawer": refreshEnvDrawer,
    "getCurrentEnv": getCurrentEnv,
    "copyEnvFreeze": copyEnvFreeze,
    "copyEnvCmd": copyEnvCmd,
    "renderEnvBadge": renderEnvBadge,
    "ensureEnvForCurrentQ": ensureEnvForCurrentQ,
    "renderEnvReadyCard": renderEnvReadyCard,
    "bindQuizCodeText": bindQuizCodeText,
    "showResultReading": showResultReading,
    "actNext": actNext,
    "advanceQuestion": advanceQuestion,
    "actAdjust": actAdjust,
    "actRepick": actRepick,
    "doFix": doFix,
    "fixRound": fixRound,
    "doPaper": doPaper,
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
    'openSandboxArtifacts': openSandboxArtifacts,
    'attachStripRemove': attachStripRemove,
    'attachRerun': attachRerun,
    'pickProblem': pickProblem,
    'pickData': pickData,
  }
  Object.assign(w, fns)
  w.__smyyPrototype = { installed: true, count: 161 }
}

export const PROTOTYPE_FN_COUNT = 161

/* ── 意图路由（非原型原码，2026-10-09 新增）────────────────────────────────

   对话区三件事：把用户的话判成「流程指令 / 题目相关问答 / 无关话题」，在合适的
   阶段给出规范指令按钮，以及把随手一问交给智能体。

   判据本身在 utils/analysis/intent.ts（纯函数，core 通过 header 那行 import 用）；
   这里只放「接进原型那套 DOM」的两小段。 */

/** 当前阶段该给哪几个规范指令按钮 —— core 的 applyChips 在调用方没给按钮时调它 */
export function intentChips(p,q){ return chipsFor(p,q||0); }

/**
 * 把用户随口问的一句交给智能体，答案实时画进对话区。
 *
 * 与读题 / 深挖气泡同构（留一个 .lv-stream、定时重画），差别是它**不推进流程**：
 * 没有跳过后回落、没有超时、不登记产物。拿不到答案就如实说原因，不拿写死内容顶。
 */
export function intentAsk(v){
  var H=getAnalysisHooks();
  var ref=analysisRef(state.workTitle,analysisFromDetail);
  if(!H||!H.ask||!ref){
    replySide('<h4>现在问不了智能体</h4><p class="src-note">这条通路要连上智能体才能回答：检查一下登录状态，或后端是不是在跑。这一句没有发出去。</p>'+NEXT_TAIL,null);
    return;
  }
  var el=document.createElement('div');
  el.className='msg ai';
  el.innerHTML='<div class="bubble"><div class="txt">'+
    '<div class="an-head"><h4>我来回答</h4>'+
    '<p class="src-note">这是随手一问，不会推进流程；答案由智能体按本题上下文给出。</p></div>'+
    liveBoxHTML()+
    '</div></div>';
  workHost().appendChild(el);
  scrollBottom();

  var liveBox=el.querySelector('.lv-stream');
  if(H.liveMount) H.liveMount(liveBox);
  var timer=setInterval(function(){
    if(H.liveRender) H.liveRender(liveBox);
    scrollBottomIfStick();
  },700);
  function stop(){ if(timer){ clearInterval(timer); timer=null; } }
  function say(html){ stop(); pushMsg({who:'ai',html:html},mkey()); }

  H.ask(ref,v).then(function(res){
    stop();
    if(H.liveRender) H.liveRender(liveBox);
    /* 有正文就已经画在气泡里了；只有真的一个字都没有才把整条气泡收掉 */
    if(res&&res.ok) return;
    var note=(res&&res.note)||'原因未明';
    if(res&&res.text){ say('<p class="src-note">上面那半段没能收完 —— '+esc(note)+'</p>'+NEXT_TAIL); return; }
    el.remove();
    say('<h4>这句话没能问出去</h4><p class="src-note">'+esc(note)+'</p>'+NEXT_TAIL);
  }).catch(function(e){
    stop();
    el.remove();
    say('<h4>这句话没能问出去</h4><p class="src-note">'+esc((e&&e.message)||'调用失败')+'</p>'+NEXT_TAIL);
  });
}

/* bridge 里手写的函数默认「既不挂 window 也不 export」—— 它们只服务 core 内部。
   下面这三个是给 Vue 外壳用的：外壳要贴回一条任务、要拿当前对话区容器去存取快照，
   不该再手写一套 DOM 恢复逻辑（那会和这里的容器分桶规则打架）。 */
export { workSessionResume, workHostEl, workSessionDrop }
