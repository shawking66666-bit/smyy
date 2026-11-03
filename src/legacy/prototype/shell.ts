/* eslint-disable */
// @ts-nocheck
/* 视图切换：home / detail / work / mine。 */
import { renderGrid, startCarousel } from './home'
import { renderMine } from './mine'
import { guardView, syncViewRoute } from './hooks'
import { $, toast } from './shared/dom'
import { state } from './shared/state'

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
  /* 2026-11-03：回首页重渲染网格 —— 详情页浏览计数会把新值写回题库，
     不重渲染的话用户看不到「N 次浏览」刚刚 +1。 */
  if(v==='home'){ renderGrid(); startCarousel(); }
  if(v==='mine') renderMine();
  syncViewRoute(v);   /* ~迁移改动：把视图同步进 URL，刷新不丢位置 */
}
