/* eslint-disable */
// @ts-nocheck
/* 详情页「实训指导书」。 */
import { $, esc, toast } from '../shared/dom'
import { runtime } from '../shared/state'
import { renderCaseDocument } from './caseDocument'
import documentCss from '@/styles/caseDocument.css?inline'
import { saveAs } from 'file-saver'

export function jumpBook(i){
  var el=$('sec-'+i); if(!el) return;
  window.scrollTo({top:el.getBoundingClientRect().top+window.scrollY-140,behavior:'smooth'});
  for(var k=0;k<runtime.bookCur.length;k++){
    var b=$('toc-'+k);
    if(b) b.classList.toggle('on',k===i);
  }
}

/* ── 外包案例「实训指导书」：与内置样例（.book/.toc/.doc）同构的排版 ──
   原 managed 路径把指导书整体塞进 iframe（无大纲 / 无下载 / 尺寸不对），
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
  if(!files.length) return sectionCard('实训指导书','', 'html');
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
    toc+='<button type="button" class="toc-item lvl'+lvl+'" data-gsec="'+id+'">'+esc(text)+'</button>';
  });
  var inner=doc.body?doc.body.innerHTML:doc.documentElement.innerHTML;
  if(!toc) toc='<div class="toc-empty">本文档未包含章节标题</div>';
  return '<div class="book guide-book">'+
    '<nav class="toc" aria-label="实训指导书目录"><div class="tt">实训指导书目录</div>'+toc+'</nav>'+
    '<div class="card"><div class="card-h">'+
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#12A594" stroke-width="2" stroke-linecap="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>'+
      '<h3>《'+esc(p.title)+'》实训指导书</h3><div class="grow"></div>'+
      '<button type="button" class="btn-ghost" id="guide-download" data-title="'+esc(p.title)+'">下载排版版</button>'+
      '<button type="button" class="btn-ghost" id="guide-download-original">下载原件</button>'+
    '</div>'+
    '<div class="card-b" style="padding:0"><div class="doc guide-doc case-document" id="guide-doc">'+inner+'</div></div>'+
  '</div>';
}

/* 渲染完成后补绑：下载按钮 + 大纲点击定位 + 滚动高亮 */
export function wireGuideBook(managed){
  var panel=$('panel-guide');if(!panel) return;
  var dl=panel.querySelector('#guide-download');
  if(dl) dl.addEventListener('click',function(){
    var title=dl.getAttribute('data-title')||'实训指导书';
    var docEl=panel.querySelector('#guide-doc');
    downloadGuide(title,docEl?docEl.innerHTML:'');
  });
  var original=panel.querySelector('#guide-download-original');
  if(original) original.addEventListener('click',async function(){
    original.disabled=true;
    try{
      var files=parseManagedFiles(managed.guideFilesJson,managed.guideFileName,managed.guideHtml);
      if(files.length===1){
        saveAs(new Blob([files[0].text],{type:'application/octet-stream'}),files[0].name);
      } else {
        const { default: JSZip } = await import('jszip');
        const zip=new JSZip();
        files.forEach(function(file,index){
          const name=file.name.split(/[\\/]/).pop()||'guide.txt';
          zip.file(String(index+1)+'/'+name,file.text);
        });
        saveAs(await zip.generateAsync({type:'blob'}),'指导书原件.zip');
      }
    }catch(e){ toast('原件下载失败'); }
    finally{ original.disabled=false; }
  });
  var items=[].slice.call(panel.querySelectorAll('.toc-item'));
  if(!items.length) return;
  items.forEach(function(btn){
    btn.addEventListener('click',function(){ jumpGuide(btn.getAttribute('data-gsec')); });
  });
  if(_guideSpy) window.removeEventListener('scroll',_guideSpy);
  var spy=function(){
    var cur=null;
    items.forEach(function(btn){
      var el=document.getElementById(btn.getAttribute('data-gsec'));
      if(el && el.getBoundingClientRect().top<=160) cur=btn;
    });
    items.forEach(function(btn){ btn.classList.toggle('on',btn===cur); });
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

/* 把指导书正文导出为自带样式的 .html 文件下载（真实可用，区别于演示占位） */
function downloadGuide(title,html){
  if(!html){ toast('指导书内容为空，无法下载'); return; }
  var page='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+' · 实训指导书</title>'+
    '<style>body.case-document{font:15px/1.85 system-ui,"Microsoft YaHei",sans-serif;box-sizing:border-box;max-width:840px;margin:36px auto;padding:0 28px;color:#1f2d3d}'+
    'h1,h2{color:#0b6e68}h3{color:#22384a;margin-top:26px}.note{background:#fff8e8;border:1px solid #fbe3b8;padding:10px 14px;border-radius:8px;margin:12px 0}'+
    '.formula{background:#eef7f6;border:1px solid #cfe9e6;padding:10px 14px;border-radius:8px;margin:12px 0}'+
    'ul{padding-left:22px}li{margin:6px 0}table{border-collapse:collapse;width:100%;margin:12px 0}td,th{border:1px solid #ddd;padding:8px 12px}'+
    '@media print{body{margin:0}}'+documentCss+'</style></head><body class="guide-doc case-document">'+html+'</body></html>';
  try{
    var blob=new Blob([page],{type:'text/html;charset=utf-8'});
    var url=URL.createObjectURL(blob);
    var a=document.createElement('a');
    a.href=url;
    a.download=(title||'实训指导书').replace(/[\\/:*?"<>|]/g,'_')+'.html';
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(function(){URL.revokeObjectURL(url);},1000);
    toast('已下载《'+(title||'实训指导书')+'》指导书');
  }catch(e){ toast('下载失败'); }
}
