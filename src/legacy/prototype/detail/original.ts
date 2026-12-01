/* eslint-disable */
// @ts-nocheck
/* 详情页「原题」：PDF 原件与 HTML 版式并排对照。

   为什么不做成指导书的一部分：原题要保留赛方原始排版（PDF）和可交互的网页版
   （HTML），两者放在同一屏里对照比塞进指导书正文更接近真实备赛场景。 */
import { esc } from '../shared/dom'

/** PDF 阅读器是自定义元素，外壳插入 DOM 后再按需注册（与成果面板同一套实现）。 */
export function wireOriginalPanel(root){
  if(root&&root.querySelector&&root.querySelector('case-pdf-reader')){
    void import('./casePdfReader').then(function(reader){ reader.registerCasePdfReader(); });
  }
}

export function renderOriginalPanel(p, managed){
  var files;
  try{
    var parsed=JSON.parse(managed&&managed.originalFilesJson||'[]');
    files=Array.isArray(parsed)?parsed.filter(function(file){
      return file&&typeof file.name==='string'&&(
        typeof file.text==='string'||typeof file.url==='string'||typeof file.path==='string'
      );
    }):[];
  }catch(e){ files=[]; }
  if(!files.length) return { html:'', hasFiles:false };

  var extOf=function(name){
    var value=String(name||'').toLowerCase();
    var dot=value.lastIndexOf('.');
    return dot<0?'':value.slice(dot+1);
  };
  var isPdf=function(file){ return extOf(file.name)==='pdf'; };
  var isHtml=function(file){ return /^(html?|htm)$/.test(extOf(file.name)); };
  var sizeText=function(size){
    var value=Number(size||0);
    if(!value) return '';
    if(value<1024) return value+' B';
    if(value<1024*1024) return (value/1024).toFixed(1)+' KB';
    return (value/1024/1024).toFixed(1)+' MB';
  };
  var urlOf=function(file){
    if(typeof file.url==='string'&&file.url) return file.url;
    if(typeof file.path==='string'&&file.path) return '/case-files/'+file.path;
    return '';
  };
  var frame=function(title,src,sandbox){
    return '<div class="original-frame"><iframe title="'+esc(title)+'" loading="lazy"'+
      (sandbox?' sandbox="'+sandbox+'"':'')+' src="'+esc(src)+'"></iframe></div>';
  };
  var downloadIcon='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>';
  var pane=function(file){
    var pdf=isPdf(file);
    var html=isHtml(file);
    var format=pdf?'PDF':html?'HTML':'FILE';
    var url=urlOf(file);
    var body;
    if(pdf&&url){
      body='<div class="original-frame original-pdf"><case-pdf-reader src="'+esc(url)+
        '" file-name="'+esc(file.name)+'" label="原题"></case-pdf-reader></div>';
    }else if(html&&typeof file.text==='string'){
      body=frame(file.name+' HTML 版式','data:text/html;charset=utf-8,'+encodeURIComponent(file.text),'allow-scripts allow-forms allow-downloads');
    }else if(html&&url){
      body=frame(file.name+' HTML 版式',url,'allow-scripts allow-forms allow-downloads');
    }else{
      body='<div class="original-hint">该文件暂时没有可预览的地址</div>';
    }
    var size=sizeText(file.size);
    return '<figure class="original-pane" data-original-format="'+format.toLowerCase()+'">'+
      '<figcaption class="original-pane-h">'+
        '<span class="original-format '+format.toLowerCase()+'">'+format+'</span>'+
        '<b title="'+esc(file.name)+'">'+esc(file.name)+'</b>'+
        (size?'<em>'+esc(size)+'</em>':'')+
        '<div class="grow"></div>'+
        (url?'<a class="original-download" href="'+esc(url)+'" download="'+esc(file.name)+
          '" target="_blank" rel="noopener">'+downloadIcon+'下载</a>':'')+
      '</figcaption>'+body+
    '</figure>';
  };
  var ordered=files.slice().sort(function(a,b){
    return (isPdf(b)?1:0)-(isPdf(a)?1:0);
  });
  var formats=[];
  if(ordered.some(isPdf)) formats.push('PDF 原件');
  if(ordered.some(isHtml)) formats.push('HTML 版式');
  return {
    html:'<div class="card original-card"><div class="card-h">'+
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#12A594" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h5"/></svg>'+
      '<h3>《'+esc(p&&p.title||'原题')+'》原题</h3><div class="grow"></div>'+
      '<span class="file-state">'+(formats.join(' + ')||files.length+' 个文件')+'</span>'+
    '</div><div class="card-b"><div class="original-pair'+(ordered.length===1?' is-single':'')+'">'+
      ordered.map(pane).join('')+
    '</div></div></div>',
    hasFiles:true,
  };
}
