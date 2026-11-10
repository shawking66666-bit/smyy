/* eslint-disable */
// @ts-nocheck
/* DOM 工具与 toast。 */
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

export function autoGrow(el){
  el.style.height='auto';
  /* 上限交给 CSS 的 max-height 说了算（工作区输入框 = 3 行，首页大框 = 200px） */
  var cap=parseInt(getComputedStyle(el).maxHeight,10);
  if(!(cap>0)) cap=200;
  el.style.height=Math.min(el.scrollHeight,cap)+'px';
}
