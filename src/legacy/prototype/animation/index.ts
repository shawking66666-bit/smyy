/* eslint-disable */
// @ts-nocheck
/* 内置可视化演示：选档、面板、全屏层与挂载。 */
import { $, esc, toast } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { IC_FS } from '../data/ui'
import { P1_ANIMS, P1_BOOK, P1_PY_CODE, P1_RUN_OUT, P1_SUPPORT } from '../data/cases/p1'
import { P2_ANIMS, P2_BOOK, P2_PY_CODE, P2_RUN_OUT, P2_SUPPORT, ANIM_SHOT_P2 } from '../data/cases/p2'
import { BOOK, PY_CODE, RUN_OUT, SUPPORT, ALL_ANIMS, ANIM_SHOT } from '../data/cases/p3'
import { BOOK_E, PY_CODE_E, RUN_OUT_E, SUPPORT_E, ALL_ANIMS_E, ANIM_SHOT_E } from '../data/cases/p5'
import { P12_ANIMS } from '../data/cases/p12'
import { animRealTitle, animRealURL } from './real'
import { injectDeckCss, watchDeckFrame } from '@/styles/embedCss'

export * from './real'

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
  runtime.animCur=cur;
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
        (state.detailId==='p1'
          ? '<div><i style="background:#2EC4B0"></i>温度场结果（中心/表面升温、趋近烘房）</div>'+
            '<div><i style="background:#F5A623"></i>水分场结果（径向分布、Cmax 下降、阈值判定）</div>'+
            '<div><i style="background:#7FE0A8"></i>关键识别点（表面边界层、0.15 阈值线、半径收缩）</div>'
          : '<div><i style="background:#2EC4B0"></i>计划 / 预测侧结果（购电量、储能 SOC、电价）</div>'+
            '<div><i style="background:#F5A623"></i>实际 / 修正侧结果（真值、偏差结算）</div>'+
            '<div><i style="background:#7FE0A8"></i>关键识别点（触顶、缺口、滚动起点）</div>')+
      '</div>'+
      '<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line-2)">'+
        '<p class="side-note" style="font-size:12.5px;color:#8A9AAD">每段演示时长 12 秒，支持逐帧回放；点击右上角可导出 HTML / GIF 用于答辩。</p>'+
      '</div>'+
    '</div></div>'+
  '</div>';
}

/** 给容器里的演示 iframe 补上手机端 deck 覆盖层。
 *  mountAnim()（全屏层 $afs-stage）那条注入路径够不着这里：
 *  舞台 / 右栏抽屉里的 iframe 是 innerHTML 拼出来的，DOM 一换监听就没了，
 *  每次重建后都得重新挂一次。src 是同源静态页才补得上；跨域 / 沙箱由
 *  embedCss.ts 内部 catch 掉，不会影响演示本身。 */
export function hookAnimFrame(root){
  if(!root||!root.querySelector) return;
  try{
    var f=root.querySelector('iframe.anim-frame');
    if(f){ watchDeckFrame(f); injectDeckCss(f); }
  }catch(e){ /* 拿不到就算了，演示照跑 */ }
}

export function switchAnim(k){
  if(!animDone(k)){ pendAnim(k); return; }
  var st=$('stage'); if(st){ st.innerHTML=fsBtnHTML(k)+animShotHTML(k); hookAnimFrame(st); }   /* 截图占位 + 全屏按钮 */
  ['0','1','2','3','4'].forEach(function(i){
    var el=$('q-'+i); if(el) el.classList.toggle('open',i===k);
  });
}

export function AR(type,title,sub,k){ return {type:type,title:title,sub:sub,k:k}; }

export function setAnimSet(pid:string, keepBank?:boolean){
  if(pid==='p5'){ runtime.animCurSet=ALL_ANIMS_E; runtime.animShotCur=ANIM_SHOT_E; runtime.animPrefixCur='emod-'; runtime.animDirCur='p5'; runtime.bookCur=BOOK_E; runtime.pyCodeCur=PY_CODE_E; runtime.runOutCur=RUN_OUT_E; runtime.supportCur=SUPPORT_E; }
  else if(pid==='p1'){ runtime.animCurSet=P1_ANIMS; runtime.animShotCur=ANIM_SHOT; runtime.animPrefixCur='mod-p1-'; runtime.animDirCur='p1'; runtime.bookCur=P1_BOOK; runtime.pyCodeCur=P1_PY_CODE; runtime.runOutCur=P1_RUN_OUT; runtime.supportCur=P1_SUPPORT; }
  else if(pid==='p2'){ runtime.animCurSet=P2_ANIMS; runtime.animShotCur=ANIM_SHOT_P2; runtime.animPrefixCur='rid-'; runtime.animDirCur='p2'; runtime.bookCur=P2_BOOK; runtime.pyCodeCur=P2_PY_CODE; runtime.runOutCur=P2_RUN_OUT; runtime.supportCur=P2_SUPPORT; }
  /* p12：没有预生成截图，animShotCur 留空 → animShotHTML 走 iframe 挂真实文件 */
  else if(pid==='p12'){ runtime.animCurSet=P12_ANIMS; runtime.animShotCur={}; runtime.animPrefixCur='p12-'; runtime.animDirCur='p12'; runtime.bookCur=[]; runtime.pyCodeCur=''; runtime.runOutCur=''; runtime.supportCur={}; }
  else { runtime.animCurSet=ALL_ANIMS; runtime.animShotCur=ANIM_SHOT; runtime.animPrefixCur='mod-'; runtime.animDirCur='p3'; runtime.bookCur=BOOK; runtime.pyCodeCur=PY_CODE; runtime.runOutCur=RUN_OUT; runtime.supportCur=SUPPORT; }
  /* 切题清空工作台会话登记的演示与当前指针，避免上一题的登记项混入新题列表；
     会话恢复(workSessionResume)时保留，由恢复逻辑自行重建演示列表 */
  if(!keepBank){ runtime.animBank=[]; runtime.animCur='0'; }
}

export function animShotHTML(k){
  var a=animMeta(k);
  /* 无专属截图资源的案例（A 题 p1 中药材 / B 题 p2 无线电）→ 直接在舞台用 iframe 挂载真实动画文件 */
  if(state.detailId==='p1' || !runtime.animShotCur[k]){
    var _src=animRealURL(k);
    if(!_src) _src='./cases/'+runtime.animDirCur+'/anims/'+runtime.animPrefixCur+k+'.html';
    return '<iframe class="anim-frame" src="'+_src+'" title="'+esc(a)+' 可视化演示" loading="lazy"></iframe>';
  }
  return '<img class="anim-shot" src="'+(runtime.animShotCur[k]||'')+'" alt="'+esc(a)+' 可视化演示截图" loading="lazy" decoding="async">';
}

export function animMeta(k){
  for(var i=0;i<runtime.animCurSet.length;i++) if(runtime.animCurSet[i][0]===k) return runtime.animCurSet[i][1].split(' · ')[0];
  return '可视化演示';
}

export function fsBtnHTML(k){
  return '<button type="button" class="stage-fs" aria-label="全屏" title="全屏" onclick="openAnimFs(\''+k+'\')">'+
    IC_FS+'<i class="tip">全屏</i></button>';
}

export let AFS_K =null;
/* ---------- 手机端：建议横屏观看（软提示，不锁方向）----------

   演示画面是按 16:9 桌面稿做的，手机竖屏下只能「变窄重排」，版式必然走样。
   浏览器不允许网页强制旋转屏幕，所以这里只做一次可读的说明：
     · 转到横屏         → 提示自动消失（resize / orientationchange）
     · 继续竖屏观看     → 关掉本次
     · 本次不再提示     → 记 sessionStorage，本标签页后续不再打扰
   只在「短边 ≤820（手机 / 小平板）且当前是竖着拿」时出现，桌面端完全不触发。 */
var FS_TIP_KEY='smyy.afsLandscapeTipOff';

function fsTipRemove(){
  if(window.__smyyFsTipOff){
    window.removeEventListener('resize', window.__smyyFsTipOff);
    window.removeEventListener('orientationchange', window.__smyyFsTipOff);
    window.__smyyFsTipOff=null;
  }
  var t=$('afs-land-tip'); if(t&&t.parentNode) t.parentNode.removeChild(t);
}

export function askLandscape(){
  fsTipRemove();                                   /* 每次重开都从干净状态起 */
  try{ if(sessionStorage.getItem(FS_TIP_KEY)==='1') return; }catch(e){}
  var w=window.innerWidth||document.documentElement.clientWidth||0;
  var h=window.innerHeight||document.documentElement.clientHeight||0;
  if(!w||!h) return;
  if(Math.min(w,h)>820) return;                    /* 桌面 / 大平板：不打扰 */
  if(w>=h) return;                                 /* 已经横屏了 */
  var box=$('afs'); if(!box||!box.classList.contains('on')) return;
  var tip=document.createElement('div');
  tip.className='afs-land-tip'; tip.id='afs-land-tip';
  tip.innerHTML=
    '<div class="lt-card">'+
      '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" '+
           'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
        '<rect x="14" y="8" width="20" height="32" rx="3" transform="rotate(90 24 24)"/>'+
        '<path d="M21 18h6"/>'+
      '</svg>'+
      '<h4>建议横屏观看</h4>'+
      '<p>演示画面按 16:9 制作，横屏能拿到完整版式。<br>把手机转过来，这条提示会自动消失。</p>'+
      '<div class="lt-acts">'+
        '<button type="button" class="lt-main">继续竖屏观看</button>'+
        '<button type="button" class="lt-sub">本次不再提示</button>'+
      '</div>'+
    '</div>';
  box.appendChild(tip);
  tip.querySelector('.lt-main').addEventListener('click', fsTipRemove);
  tip.querySelector('.lt-sub').addEventListener('click', function(){
    try{ sessionStorage.setItem(FS_TIP_KEY,'1'); }catch(e){}
    fsTipRemove();
  });
  window.__smyyFsTipOff=function(){
    var w2=window.innerWidth||0, h2=window.innerHeight||0;
    if(w2>h2) fsTipRemove();                       /* 一转成横屏就自己撤掉 */
  };
  window.addEventListener('resize', window.__smyyFsTipOff);
  window.addEventListener('orientationchange', window.__smyyFsTipOff);
}

export function openAnimFs(k){
  if(!animDone(k)){ pendAnim(k); return; }
  var box=$('afs'); if(!box) return;
  AFS_K=k;
  renderAfsTabs(k);
  box.classList.add('on');
  box.setAttribute('aria-hidden','false');
  document.body.style.overflow='hidden';
  mountAnim(k);            /* 先显示再挂载：动画初始化时能量到真实宽高 */
  askLandscape();          /* ~手机端：竖屏时给一次「建议横屏」的软提示 */
}

export function switchAfsTab(k){
  if(!animDone(k)){ pendAnim(k); return; }   /* 未生成的演示：不切换内容，提示先走流程 */
  AFS_K=k;
  renderAfsTabs(k);
  mountAnim(k);            /* 先卸载上一张，再把这张的内联内容挂进来 */
}

export function closeAnimFs(){
  AFS_K=null;
  fsTipRemove();           /* 顺手收掉横屏提示与它的 resize 监听 */
  unmountAnim();           /* 拆掉内联演示，清空它的定时器与全局监听 */
  var box=$('afs'); if(!box) return;
  box.classList.remove('on');
  box.setAttribute('aria-hidden','true');
  document.body.style.overflow='';
}

/* ---------- 内联挂载：把 template 里的动画挂到全屏层（样式互不污染） ---------- */
export function unmountAnim(){
  for(var i=0;i<runtime.animCleanup.length;i++){ try{ runtime.animCleanup[i](); }catch(e){} }
  runtime.animCleanup=[];
  var holder=$('afs-stage');
  if(holder) holder.innerHTML='';
  runtime.animHost=null;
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
  runtime.animHost=host;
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
  runtime.animCleanup.push(function(){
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
  box.innerHTML=runtime.animCurSet.map(function(a){
    if(!animDone(a[0])){
      return '<button type="button" class="afs-tab lock" title="还没走到这一步，流程生成后即可查看" onclick="pendAnim(\''+a[0]+'\')">'+
        esc(a[1].split(' · ')[0])+'<span class="lk"> · 待生成</span></button>';
    }
    return '<button type="button" class="afs-tab'+(a[0]===cur?' on':'')+'" onclick="switchAfsTab(\''+a[0]+'\')">'+
      esc(a[1].split(' · ')[0])+'</button>';
  }).join('');
}

/* 演示列表：未走到的步骤**不出现在列表里**。
   详情页（runtime.animFull=true，看平台已完赛案例）→ 5 张全部列出；
   工作台会话 → 只列出已经登记进 runtime.animBank 的演示。 */
export function animDone(k){
  if(runtime.animFull) return true;
  for(var i=0;i<runtime.animBank.length;i++) if(runtime.animBank[i].k===k) return true;
  return false;
}

export function pendAnim(k){
  var a=null;
  for(var i=0;i<runtime.animCurSet.length;i++) if(runtime.animCurSet[i][0]===k) a=runtime.animCurSet[i];
  toast('「'+(a?a[1].split(' · ')[0]:'这一步')+'」还没走到，进入这一步后会自动生成对应的可视化演示');
}

export function animList(){
  var map={}, out=[];
  for(var i=0;i<runtime.animBank.length;i++) map[runtime.animBank[i].k]=runtime.animBank[i];
  for(var j=0;j<runtime.animCurSet.length;j++){
    var a=runtime.animCurSet[j], g=map[a[0]];
    if(runtime.animFull) out.push({k:a[0],title:a[1],sub:g?g.sub:'全流程已跑完 · 点击回看',done:true});
    else if(g)    out.push({k:g.k,title:g.title,sub:g.sub,done:true});
  }
  return out;
}

/** 演示模块已外置成 public/cases/<protoId>/anims/mod-N.html → 改用 iframe 挂载，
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
  /* ~接入改动：真实档位（智能体生成的动画）用 blob URL，内置档位照旧走 public/cases/<protoId>/anims/ */
  ifr.setAttribute('title', (animRealTitle(k) || animMeta(k)) + ' 可视化演示')
  var realUrl = animRealURL(k)
  if (realUrl) {
    /* 智能体生成的 HTML 按不可信内容处理：sandbox 掉同源访问，
       手机端样式已在 blob 生成时写进文档（见 animRealURL）。 */
    ifr.setAttribute('sandbox', 'allow-scripts allow-forms allow-downloads')
    ifr.setAttribute('src', realUrl)
  } else {
    ifr.setAttribute('src', './cases/' + runtime.animDirCur + '/anims/' + runtime.animPrefixCur + k + '.html')
  }
  /* 演示页也是独立文档（桌面 16:9 稿），父页面样式进不去：
     同样等它 load 完再往 head 里补一层手机端覆盖（同源才注得进去，失败静默）。 */
  watchDeckFrame(ifr)
  injectDeckCss(ifr)
  holder.appendChild(ifr)
  runtime.animHost = ifr
  return true
}

/* 全屏演示的 ESC 退出 */
document.addEventListener('keydown',function(e){
  if((e.key==='Escape'||e.key==='Esc')&&AFS_K!==null) closeAnimFs();
});
