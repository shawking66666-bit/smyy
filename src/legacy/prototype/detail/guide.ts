/* eslint-disable */
// @ts-nocheck
/* 详情页「实训教程」。 */
import { $, esc } from '../shared/dom'
import { runtime } from '../shared/state'
import { copyPromptCard, renderCaseDocument } from './caseDocument'

export function jumpBook(i){
  var el=$('sec-'+i); if(!el) return;
  window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-140,behavior:'smooth'});
  for(var k=0;k<runtime.bookCur.length;k++){
    var b=$('toc-'+k);
    if(b) b.classList.toggle('on',k===i);
  }
}

/* ── 外包案例「实训教程」：与内置样例（.book/.toc/.doc）同构的排版 ──
   原 managed 路径把实训教程整体塞进 iframe（无大纲 / 无下载 / 尺寸不对），
   这里改为解析正文章节生成左侧目录 + 点击定位 + 下载按钮，与《微网…》样例一致。 */
var _guideSpy=null;

function parseManagedFiles(json,fallbackName,fallbackText){
  try{var parsed=JSON.parse(json||'[]');if(Array.isArray(parsed)&&parsed.length)return parsed;}
  catch(e){}
  return fallbackText?[{name:fallbackName||'guide.html',text:fallbackText}]:[];
}

export function renderGuideBook(p,managed,sectionCard){
  if(!sectionCard) sectionCard=function(){return '';};
  var files=parseManagedFiles(managed.guideFilesJson,managed.guideFileName,managed.guideHtml);
  if(!files.length) return sectionCard('实训教程','', 'html');
  var doc=new DOMParser().parseFromString('', 'text/html');
  files.forEach(function(f){
    var body=renderCaseDocument(f.text||'',f.name||'',true);
    if(files.length>1 && f.name){
      var heading=doc.createElement('h2');
      heading.className='guide-file-h';
      heading.textContent=f.name;
      doc.body.append(heading);
    }
    doc.body.append(...body.childNodes);
  });
  var heads=[].slice.call(doc.querySelectorAll('h2,h3,h4,h5,h6'));
  if(!heads.length) heads=[].slice.call(doc.querySelectorAll('h1'));
  var toc='';var order=0;
  heads.forEach(function(h){
    var text=(h.textContent||'').replace(/\s+/g,' ').trim();
    if(!text) return;
    var id='gsec-'+(order++);
    h.setAttribute('id',id);
    var lvl=Number(h.tagName.charAt(1))||2;
    var numMatch=text.match(/^(\d+(?:\.\d+)*)\s+(.+)$/);
    var labelHtml=numMatch
      ? '<span class="toc-no">'+esc(numMatch[1])+'</span><span class="toc-tx">'+esc(numMatch[2])+'</span>'
      : '<span class="toc-tx">'+esc(text)+'</span>';
    toc+='<button type="button" class="toc-item lvl'+lvl+'" data-gsec="'+id+'" title="'+esc(text)+'">'+labelHtml+'</button>';
  });
  var inner=doc.body?doc.body.innerHTML:doc.documentElement.innerHTML;
  if(!toc) toc='<div class="toc-empty">本文档未包含章节标题</div>';
  return '<div class="book guide-book">'+
    '<nav class="toc" aria-label="实训教程目录"><div class="tt">实训教程目录</div>'+toc+'</nav>'+
    '<div class="card"><div class="card-h">'+
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#12A594" stroke-width="2" stroke-linecap="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>'+
      '<h3>《'+esc(p.title)+'》实训教程</h3><div class="grow"></div>'+
    '</div>'+
    '<div class="card-b" style="padding:0"><div class="doc guide-doc case-document" id="guide-doc">'+inner+'</div></div>'+
  '</div>';
}

function wireGuidePrompts(panel){
  var cards=[].slice.call(panel.querySelectorAll('.dx-prompt'));
  cards.forEach(function(card){
    var copyBtn=card.querySelector('.dx-prompt-copy');
    if(copyBtn){
      copyBtn.addEventListener('click',function(ev){
        ev.preventDefault();
        ev.stopPropagation();
        copyPromptCard(card,copyBtn);
      });
    }
  });
}

/* 渲染完成后补绑：大纲点击定位 + 滚动高亮 + Prompt 折叠与复制 */
export function wireGuideBook(_managed){
  var panel=$('panel-guide');if(!panel) return;
  wireGuidePrompts(panel);
  var items=[].slice.call(panel.querySelectorAll('.toc-item'));
  if(!items.length) return;
  items.forEach(function(btn){
    btn.addEventListener('click',function(){ jumpGuide(btn.getAttribute('data-gsec')); });
  });
  if(_guideSpy) window.removeEventListener('scroll',_guideSpy);
  var tocEl=panel.querySelector('.toc');
  var spy=function(){
    var cur=null;
    items.forEach(function(btn){
      var el=document.getElementById(btn.getAttribute('data-gsec'));
      if(el && el.getBoundingClientRect().top<=160) cur=btn;
    });
    items.forEach(function(btn){ btn.classList.toggle('on',btn===cur); });
    if(cur && tocEl && tocEl.scrollHeight>tocEl.clientHeight){
      var curTop=cur.offsetTop;
      var curBottom=curTop+cur.offsetHeight;
      if(curTop<tocEl.scrollTop+8) tocEl.scrollTop=Math.max(0,curTop-8);
      else if(curBottom>tocEl.scrollTop+tocEl.clientHeight-8) tocEl.scrollTop=curBottom-tocEl.clientHeight+8;
    }
  };
  _guideSpy=spy;
  window.addEventListener('scroll',spy,{passive:true});
  spy();
}

/* 点击大纲 → 平滑滚动定位到对应章节，并高亮当前项 */
export function jumpGuide(id){
  var el=document.getElementById(id);if(!el) return;
  window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-140,behavior:'smooth'});
  var panel=$('panel-guide');
  if(panel) [].slice.call(panel.querySelectorAll('.toc-item')).forEach(function(b){
    b.classList.toggle('on',b.getAttribute('data-gsec')===id);
  });
}
