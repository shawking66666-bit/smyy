/* eslint-disable */
// @ts-nocheck
/* 我的成果（演示页）。 */
import { WORKS } from './data/problems'
import { ART, ICON } from './data/ui'
import { dlvHTML } from './detail'
import { $, esc, toast } from './shared/dom'
import { runtime } from './shared/state'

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
