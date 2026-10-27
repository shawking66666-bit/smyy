/* eslint-disable */
// @ts-nocheck
/* 详情页：四个面板的调度、Tab 切换、案例复现。 */
import { $, esc, hl } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { PROBLEMS } from '../data/problems'
import { ICON } from '../data/ui'
import { outsourcedCase, outsourcedCaseError } from '@/stores/outsourcedCases'
import { injectEmbedMobileCss, watchEmbedFrame, withDeckCss, withMobileCss } from '@/styles/embedCss'
import { hookAnimFrame, renderAnimPanel } from '../animation'
import { renderCodePanel } from './code'
import { renderGuideBook, wireGuideBook } from './guide'
import { renderCaseDataCard, renderResultPanel, renderUnifiedResultPanel, wireResultFiles, resetDlvTab } from './result'

export * from './guide'
export * from './code'
export * from './result'

export function setDetailTab(t){
  state.detailTab=t;
  if(t==='result'){
    resetDlvTab();
    var resultPanel=$('panel-result');
    var resultProblem=PROBLEMS.filter(function(x){return x.id===state.detailId})[0];
    if(resultPanel&&resultProblem) resultPanel.innerHTML=renderUnifiedResultPanel(resultProblem,outsourcedCase(state.detailId));
  }
  var tabs=$('d-tabs').querySelectorAll('.tab');
  for(var i=0;i<tabs.length;i++) tabs[i].classList.toggle('on',tabs[i].getAttribute('data-tab')===t);
  ['guide','anim','code','result'].forEach(function(k){
    $('panel-'+k).classList.toggle('on',k===t);
  });
  window.scrollTo({top:0,behavior:'smooth'});
}

/* 详情页「代码」面板这一次渲染出来的文件（{name,text}）。
   为什么留一份：文件正文里全是引号和换行，塞不进 inline onclick ——
   按钮只带下标，取正文走这张表（见 openCaseCodeSandbox）。 */
export let CASE_CODE_FILES = [];

/** 代码步骤标题：「第 3 步 · 数据预处理」；没填标题就只显示步号（2026-10-23） */
function codeStepTitle(file,index){
  var title=file&&typeof file.title==='string'?file.title.trim():'';
  return '第 '+(index+1)+' 步'+(title?' · '+title:'');
}

/** 代码卡片副行：真实文件名 + 一句话说明 + 沙箱适配性 */
function codeStepMeta(file){
  var bits=[];
  if(file&&file.name) bits.push('<code>'+esc(file.name)+'</code>');
  var note=file&&typeof file.note==='string'?file.note.trim():'';
  if(note) bits.push('<span>'+esc(note)+'</span>');
  /* 沙箱（浏览器 Pyodide）装不上 sklearn / lightgbm / 多进程 —— 先标出来，别让读者白试 */
  if(file&&file.needsEnv) bits.push('<span class="code-needs-env">需完整 Python 环境</span>');
  return bits.join('');
}

export function renderDetailPanels(p){
  var managed=outsourcedCase(p.id);
  /* 空态卡片。⛔ 必须用浅色 .case-empty —— 原来用的 .stage-empty 是深色动画台的
     样式（color:#fff + position:absolute;inset:0），放进白色 .card 里会「白字白底」
     且整块脱离文档流，卡片塌成一条 40px 白条：用户看到的就是「案例内容一片空白」。
     2026-10-16 实测（占位矩形落在 0,0,1418,802＝整个视口）后改掉。 */
  var missingCard=function(title,hint){
    return '<div class="card"><div class="card-b"><div class="case-empty"><b>'+esc(title)+'</b><span>'+esc(hint)+'</span></div></div></div>';
  };
  /* 案例库没取到东西时，把真实原因写进空态 —— 否则 401 / 404 / 超时在前端
     长得一模一样，全是「什么都没有」（stores/outsourcedCases.ts 的 error 此前无人读）。 */
  var loadErr=outsourcedCaseError();
  if(!managed){
    var empty=loadErr
      ? missingCard('案例库暂时取不到数据','接口 /api/smyy/cases 返回：'+loadErr+'。请确认后端已启动并已加载案例接口，或当前账号已登录。')
      : missingCard('该题案例内容尚未收录','请管理员进入「案例管理」提交实训指导书、可视化演示、代码和成果。');
    $('panel-guide').innerHTML=empty;
    $('panel-anim').innerHTML=empty;
    $('panel-code').innerHTML=empty;
    $('panel-result').innerHTML=renderUnifiedResultPanel(p,null);
    wireResultFiles();
    window._bookReady=true;
    return;
  }
  /* 案例成果统一由双 Tab 面板渲染，避免后端单文件成果破坏页面结构。 */
  if(managed.status==='BLANK'){
    var blankCard=missingCard('该案例为空白占位','请在「案例管理」中提交实训指导书、可视化演示、代码和成果。');
    $('panel-guide').innerHTML=blankCard;
    $('panel-anim').innerHTML=blankCard;
    $('panel-code').innerHTML=blankCard;
    $('panel-result').innerHTML=renderUnifiedResultPanel(p,managed);
    wireResultFiles();
    window._bookReady=true;
    return;
  }
  if(managed.guideHtml || managed.animationHtml || managed.animationSegmentsJson || managed.guideFilesJson || managed.codeText || managed.codeFilesJson || managed.resultHtml || managed.resultFilesJson){
    var sectionCard=function(title,content,kind,codeIdx,meta){
      if(!content) return missingCard(title+'尚未录入','请在「案例管理」中替换该板块。');
      if(kind==='code') return '<div class="card"><div class="card-h">'+ICON.code+'<h3>'+esc(title)+'</h3><div class="grow"></div>'+
        '<button class="btn-ghost" onclick="toast(\'代码已复制\')">复制</button>'+
        '<button class="btn-ghost" data-code-idx="'+(typeof codeIdx==='number'?codeIdx:-1)+'" onclick="openCaseCodeSandbox(this)">在沙箱上运行</button></div>'+
        (meta?'<div class="code-meta">'+meta+'</div>':'')+
        '<div class="card-b" style="padding:0"><div class="code-box"><div class="code-top"><span class="f">'+esc(title)+' · Python / 源代码</span><div class="grow"></div><button onclick="toast(\'代码已复制到剪贴板\')">复制</button></div><pre class="code">'+hl(content)+'</pre><div class="run-out"><span class="lbl">SOURCE FILE</span><span>'+esc(title)+'</span></div></div></div></div>';
      var previewFrame=function(html){return '<iframe title="'+esc(title)+'" style="display:block;width:100%;height:760px;border:1px solid #d9e8e7;border-radius:10px;background:#fff" sandbox="allow-scripts" src="data:text/html;charset=utf-8,'+encodeURIComponent(html)+'"></iframe>';};
      if(kind==='animation' && /^\s*<div class="case-animation-viewer"/.test(content)) return '<div class="card case-animation-card"><div class="card-h">'+ICON.anim+'<h3>'+title+'</h3><div class="grow"></div><span class="file-state">分段演示</span></div><div class="card-b" style="padding:16px;background:#f6fbfb">'+content+'</div></div>';
      if(kind==='animation') return '<div class="card"><div class="card-h">'+ICON.anim+'<h3>'+title+'</h3></div><div class="card-b">'+previewFrame(content)+'</div></div>';
      var isHtml=/<!doctype\s+html|<\s*[a-z][^>]*>/i.test(content);
      var body=isHtml ? previewFrame(content) : '<pre class="doc-plain">'+esc(content)+'</pre>';
      var stateText=title.indexOf('成果')>=0?'已上传 · 成果预览':'已上传 · 文档预览';
      return '<div class="card"><div class="card-h"><h3>'+title+'</h3><div class="grow"></div><span class="file-state">'+stateText+'</span></div><div class="card-b">'+body+'</div></div>';
    };
    var animationContent=managed.animationHtml;
    var animationSegments=[];
    if(managed.animationSegmentsJson){
      try{
        var parsedSegments=JSON.parse(managed.animationSegmentsJson)||[];
        if(Array.isArray(parsedSegments)&&parsedSegments.length){
          animationSegments=parsedSegments;
          animationContent='<div class="case-animation-viewer" style="width:100%;max-width:1480px;margin:0 auto"><div class="case-animation-tabs" role="tablist" aria-label="可视化章节" style="display:flex;flex-wrap:wrap;gap:10px;padding:8px 2px 18px">'+animationSegments.map(function(seg,i){return '<button type="button" role="tab" aria-selected="'+(i===0?'true':'false')+'" class="case-anim-tab'+(i===0?' is-active':'')+'" data-case-anim="'+i+'" style="appearance:none;border:1px solid '+(i===0?'#087e75':'#d1e0e0')+';background:'+(i===0?'#087e75':'#fff')+';color:'+(i===0?'#fff':'#35545a')+';min-height:44px;padding:0 22px;border-radius:10px;font-size:14px;font-weight:700;box-shadow:'+(i===0?'0 5px 14px rgba(8,126,117,.2)':'0 2px 6px rgba(20,50,55,.05)')+';cursor:pointer;transition:background .16s ease,color .16s ease,border-color .16s ease,transform .16s ease">'+esc(seg.label||('问题'+(i||'')))+'</button>';}).join('')+'</div><iframe class="case-animation-frame" title="可视化演示" sandbox="allow-scripts allow-forms allow-downloads" referrerpolicy="no-referrer" style="display:block;width:100%;height:clamp(760px, calc(100vh - 210px), 1040px);min-height:760px;border:1px solid #d8e5e5;border-radius:12px;background:#fff;box-shadow:0 8px 26px rgba(20,50,55,.08)"></iframe></div>';
        }
      }catch(e){ animationSegments=[]; }
    }
    var parseFiles=function(json,fallbackName, fallbackText){
      try{var parsed=JSON.parse(json||'[]');if(Array.isArray(parsed)&&parsed.length)return parsed;}
      catch(e){}
      return fallbackText?[{name:fallbackName||'case-file',text:fallbackText}]:[];
    };
    /** 代码步骤标题：「第 3 步 · 数据预处理」；没填标题就只显示步号（2026-10-23） */
    var codeStepTitle=function(file,index){
      var title=file&&typeof file.title==='string'?file.title.trim():'';
      return '第 '+(index+1)+' 步'+(title?' · '+title:'');
    };
    /** 代码卡片副行：真实文件名 + 一句话说明 + 沙箱适配性 */
    var codeStepMeta=function(file){
      var bits=[];
      if(file&&file.name) bits.push('<code>'+esc(file.name)+'</code>');
      var note=file&&typeof file.note==='string'?file.note.trim():'';
      if(note) bits.push('<span>'+esc(note)+'</span>');
      /* 沙箱（浏览器 Pyodide）装不上 sklearn / lightgbm / 多进程 —— 先标出来，别让读者白试 */
      if(file&&file.needsEnv) bits.push('<span class="code-needs-env">需完整 Python 环境</span>');
      return bits.join('');
    };
    var multiCard=function(title,json,fallbackName,fallbackText,kind){
      var files=parseFiles(json,fallbackName,fallbackText);
      /* 代码按 order 排序：管理员在「案例管理」里排的顺序就是这里的展示顺序。
         老数据没有 order（全为 0），稳定排序会保留原数组次序，不会打乱。 */
      if(kind==='code') files=files.slice().sort(function(a,b){
        return (Number(a&&a.order)||0)-(Number(b&&b.order)||0);
      });
      if(!files.length)return sectionCard(title,'',kind);
      /* 代码面板这一批文件留一份给「在沙箱上运行」按钮按序号取正文 */
      if(kind==='code') CASE_CODE_FILES=files;
      return '<div class="card"><div class="card-h"><h3>'+title+'</h3><div class="grow"></div><span class="file-state">'+files.length+' 个文件</span></div><div class="card-b">'+
        files.map(function(file,i){
          if(kind!=='code') return sectionCard(file.name||title,file.text||'',kind,i);
          /* 代码：标题写成「第 N 步 · 说明」，副行标出真实文件名与一句话说明 ——
             读者不用猜先跑哪个（2026-10-23）。 */
          return sectionCard(codeStepTitle(file,i),file.text||'',kind,i,codeStepMeta(file));
        }).join('')+'</div></div>';
    };
    $('panel-guide').innerHTML=renderGuideBook(p,managed,sectionCard);
    wireGuideBook();
    $('panel-anim').innerHTML=sectionCard('可视化演示',animationContent,'animation');
    $('panel-code').innerHTML=multiCard('代码',managed.codeFilesJson,managed.codeFileName,managed.codeText,'code');
    $('panel-result').innerHTML=renderUnifiedResultPanel(p,managed);
    wireResultFiles();
    if(animationSegments.length){
      var animationPanel=$('panel-anim');
      var animationFrame=animationPanel.querySelector('.case-animation-frame');
      var showAnimation=function(index){
        var segment=animationSegments[index];
        if(!segment) return;
        if(animationFrame){
          /* ⚠ 必须经 withDeckCss 包一层：
             这个 iframe 是 sandbox（无 allow-same-origin）+ data: URL → 不透明源，
             watchDeckFrame/injectDeckCss 拿不到 contentDocument，什么都不做；
             不包这层的话，手机上的演示页就是「照桌面 1180px 画布排的版」——
             顶栏挤爆、正文横向溢出且划不动（原稿 .scene 是 overflow-x:hidden）。 */
          animationFrame.src='data:text/html;charset=utf-8,'+encodeURIComponent(withDeckCss(segment.html||''));
        }
        animationPanel.querySelectorAll('.case-anim-tab').forEach(function(button,n){
          var active=n===index;
          button.classList.toggle('is-active',active);
          button.setAttribute('aria-selected',active?'true':'false');
          button.style.background=active?'#087e75':'#fff';
          button.style.color=active?'#fff':'#35545a';
          button.style.borderColor=active?'#087e75':'#d1e0e0';
          button.style.boxShadow=active?'0 5px 14px rgba(8,126,117,.2)':'0 2px 6px rgba(20,50,55,.05)';
          button.style.transform=active?'translateY(-1px)':'none';
        });
      };
      animationPanel.onclick=function(event){
        var button=event.target&&event.target.closest?event.target.closest('.case-anim-tab'):null;
        if(button&&animationPanel.contains(button)) showAnimation(Number(button.getAttribute('data-case-anim')||0));
      };
      showAnimation(0);
    }
    window._bookReady=true;
    return;
  }
  /* 指导书 */
  $('panel-guide').innerHTML=
   '<div class="book">'+
     '<div class="toc"><div class="tt">实训指导书目录</div>'+
       runtime.bookCur.map(function(c,i){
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
        runtime.bookCur.map(function(c,i){return '<div id="sec-'+i+'">'+c.html+'</div>'}).join('')+
      '</div></div></div>'+
   '</div>';
  /* 动画 */
  $('panel-anim').innerHTML=renderAnimPanel(p);
  /* 舞台里的演示 iframe 是 innerHTML 拼出来的，mountAnim() 够不着这里，补一次手机端注入 */
  hookAnimFrame($('panel-anim'));
  /* 代码 */
  $('panel-code').innerHTML=renderCodePanel();
  /* 结果 */
  $('panel-result').innerHTML=renderResultPanel(p);
  window._bookReady=true;
}

export function openMicrogridReplay(replayHtml){
  var box=$('microgrid-replay');
  var frame=$('microgrid-replay-frame') as HTMLIFrameElement | null;
  if(!box||!frame) return;
  if(replayHtml && replayHtml.trim()){
    /* 复现页来自后端案例库（可被管理员上传），按不可信内容处理：
       加 sandbox 隔离同源访问，手机端覆盖样式在拼 srcdoc 时写进去。 */
    frame.setAttribute('sandbox','allow-scripts allow-forms allow-downloads');
    frame.removeAttribute('src');
    frame.srcdoc = withMobileCss(replayHtml,'embed');
  } else {
    /* 内置静态页是仓库自带内容，保留同源注入（含 shadow DOM 里的演示样式） */
    frame.removeAttribute('sandbox');
    /* 无自带复现：回落到 p3 内置的「案例复现」静态页（兜底）。
       ⚠ 2026-10-22 修：原先写的是 './cases/p3/microgrid-replay.html'，public 下
       根本没有这个文件 —— Vite dev 的 SPA fallback 会静默回 index.html，
       iframe 表现为一片空白，于是「首页 → 2026 国赛 C 题 · 进入演示」点了没反应。
       真实文件在 public/cases/p3/replay/ 下（1.9MB，与库里 replay_file_name 一致）。
       另：用 getAttribute('src') 比对而不是 frame.src==='about:blank' —— 后者在
       第二次打开时已被真实 URL 顶掉，会导致「开过一次之后再也刷不出来」。 */
    if(frame.getAttribute('srcdoc')) frame.removeAttribute('srcdoc');
    var fallback='./cases/p3/replay/p3_case_replay_01_v6.html';
    if(frame.getAttribute('src')!==fallback) frame.setAttribute('src',fallback);
  }
  /* 手机端覆盖层：srcdoc 与静态文件两条路都要补。
     监听只管「之后每次 load」（换 src / 首次加载都靠它）；
     再立刻调一次，兜住「src 没变、不会重新 load」的第二次打开。 */
  watchEmbedFrame(frame);
  injectEmbedMobileCss(frame);
  box.classList.add('on');
  box.setAttribute('aria-hidden','false');
  document.body.style.overflow='hidden';
}

export function closeMicrogridReplay(){
  var box=$('microgrid-replay');
  if(!box) return;
  box.classList.remove('on');
  box.setAttribute('aria-hidden','true');
  document.body.style.overflow='';
}
