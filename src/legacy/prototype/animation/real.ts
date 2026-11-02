/* eslint-disable */
// @ts-nocheck
/* 真实动画通道的纯读取 / URL 助手。 */
import { getAnimationHooks } from '../hooks'
import { esc } from '../shared/dom'
import { runtime } from '../shared/state'
import { withMobileCss } from '@/styles/embedCss'
import { withSliderAriaLabels } from '@/utils/analysis/animationSliderLabels'

/** 真实动画是否已接管 */
export function animRealActive(){ return runtime.animRealOn; }

/** 已就绪的真实档位；未就绪返回空数组。
 *  ~后台改动：running 期间也返回**已收到**的档位 —— 右栏「出到哪档看到哪档」，
 *  不用等整条流水线收工（完成判据在通道里，是验收产物落盘）。 */
export function animRealItems(){
  var A=getAnimationHooks();
  if(!A) return [];
  var st=A.status();
  if(st==='done') return A.takeAnims()||[];
  if(st==='running'&&A.knownAnims) return A.knownAnims()||[];
  return [];
}

/** 按站点键找一档 */
export function animRealItem(k){
  var list=animRealItems();
  for(var i=0;i<list.length;i++) if(String(list[i].k)===String(k)) return list[i];
  return null;
}

export function animRealTitle(k){ var it=animRealItem(k); return it?it.title:''; }

/** 这一档的 blob URL（懒创建；没有这一档返回空串） */
export function animRealURL(k){
  var it=animRealItem(k);
  if(!it||!it.html) return '';
  if(!runtime.animRealUrls[k]){
    try{ runtime.animRealUrls[k]=URL.createObjectURL(new Blob([withMobileCss(withSliderAriaLabels(it.html),'deck')],{type:'text/html'})); }
    catch(e){ return ''; }
  }
  return runtime.animRealUrls[k];
}

/** 撤掉所有 blob URL（换题 / 重试 / 重新开始） */
export function animRealRevoke(){
  for(var k in runtime.animRealUrls){
    if(!Object.prototype.hasOwnProperty.call(runtime.animRealUrls,k)) continue;
    try{ URL.revokeObjectURL(runtime.animRealUrls[k]); }catch(e){}
  }
  runtime.animRealUrls={};
}

/** 舞台里的真实动画：iframe 挂 blob URL（与全屏层同一隔离口径） */
export function animRealFrameHTML(k){
  var url=animRealURL(k);
  if(!url) return '';
  return '<iframe class="anim-frame" data-anim="'+esc(String(k))+'" title="'+esc(animRealTitle(k)||'分析动画')+'" src="'+esc(url)+'"></iframe>';
}
