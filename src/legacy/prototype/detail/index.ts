/* eslint-disable */
// @ts-nocheck
import { transitionSiteContent } from '@/utils/siteMotion'
import { preserveStickyNavScroll } from '@/utils/tabScroll'
/* 详情页：四个面板的调度、Tab 切换、案例复现。 */
import { renderCaseVideo, wireCaseVideo } from './video'
import { $, esc, hl, toast } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { performCaseCodeCopy } from './copyCode'
import { PROBLEMS } from '../data/problems'
import { ICON } from '../data/ui'
import { caseDetail, outsourcedCaseError } from '@/stores/outsourcedCases'
import { groupCaseCodeFiles } from '@/utils/caseCodeGroups'
import { caseInputFiles } from '@/data/caseInputs'
import { bindReplaySandbox } from '@/utils/replaySandbox'
import { gotoSandboxCode } from '../hooks'
import { matchingBuiltinCase } from '@/utils/caseCover'
import { injectEmbedMobileCss, watchEmbedFrame, withMobileCss } from '@/styles/embedCss'
import { hookAnimFrame, renderAnimPanel } from '../animation'
import { readCaseAnimationSegments, renderCaseAnimationViewer, wireCaseAnimationViewer } from './animationViewer'
import { renderCodePanel } from './code'
import { renderGuideBook, wireGuideBook } from './guide'
import { renderOriginalPanel, wireOriginalPanel } from './original'
import { renderCaseDataCard, renderResultPanel, renderUnifiedResultPanel, wireResultFiles, resetDlvTab } from './result'

export * from './guide'
export * from './original'
export * from './code'
export * from './result'

export function setDetailTab(t){
  if(state.detailTab===t && $('panel-'+t).classList.contains('on')) return;
  return transitionSiteContent(document.querySelector('#view-detail.on .dbody'), function(){ applyDetailTab(t); });
}

function applyDetailTab(t){
  state.detailTab=t;
  if(t!=='video') document.querySelector('#panel-video video')?.pause();
  if(t==='result'){
    resetDlvTab();
    var resultPanel=$('panel-result');
    var resultDetail=caseDetail(state.detailId);
    var resultProblem=PROBLEMS.filter(function(x){return x.id===state.detailId})[0]||(resultDetail?{
      id:resultDetail.protoId||state.detailId,
      title:resultDetail.title||'',
      tag:resultDetail.tag||'',
      cat:resultDetail.category||'',
    }:null);
    if(resultPanel&&resultProblem) resultPanel.innerHTML=renderUnifiedResultPanel(resultProblem,resultDetail);
  }
  var tabs=$('d-tabs').querySelectorAll('.tab');
  for(var i=0;i<tabs.length;i++) tabs[i].classList.toggle('on',tabs[i].getAttribute('data-tab')===t);
  ['original','video','guide','anim','code','result'].forEach(function(k){
    $('panel-'+k).classList.toggle('on',k===t);
  });
  preserveStickyNavScroll(
    document.querySelector('#view-detail .tabs'),
    document.querySelector('#view-detail .dtop'),
  );
}

export function toggleCaseCode(head){
  var card=head&&head.closest?head.closest('.case-code-card'):null;
  if(!card) return;
  var body=card.querySelector('.case-code-body');
  var open=!card.classList.contains('is-open');
  card.classList.toggle('is-open',open);
  if(head.setAttribute) head.setAttribute('aria-expanded',open?'true':'false');
  if(body) body.hidden=!open;
}

/* 详情页「代码」面板这一次渲染出来的文件（{name,text}）。
   为什么留一份：文件正文里全是引号和换行，塞不进 inline onclick ——
   按钮只带下标，取正文走这张表（见 openCaseCodeSandbox）。 */
export let CASE_CODE_FILES = [];

export function copyCaseCode(btn){
  return performCaseCodeCopy(btn, CASE_CODE_FILES, runtime.pyCodeCur || '', toast);
}

/** 代码卡片副行：真实文件名 + 一句话说明 + 沙箱适配性 */
function codeStepMeta(file){
  var bits=[];
  if(file&&file.name) bits.push('<code>'+esc(file.name)+'</code>');
  var note=file&&typeof file.note==='string'?file.note.trim():'';
  if(note) bits.push('<span>'+esc(note)+'</span>');
  /* 沙箱（浏览器 Pyodide）已能装 sklearn / lightgbm（public/python 里备了 emscripten wheel），
     真正装不上的是**多进程**与原生求解器二进制。needsEnv 现在只标这一类。
     （2026-10-28 更正：原来这里写的是「装不上 sklearn / lightgbm」，已经不成立了） */
  if(file&&file.needsEnv) bits.push('<span class="code-needs-env">需完整 Python 环境</span>');
  return bits.join('');
}

export function renderDetailPanels(p){
  /* 列表瘦身后正文只在详情缓存里（进详情时 core.ts 已 ensureCaseDetail 加载）。 */
  var managed=caseDetail(p.id);
  var originalView=renderOriginalPanel(p,managed);
  var originalPanel=$('panel-original');
  if(originalPanel){
    originalPanel.innerHTML=originalView.html;
    wireOriginalPanel(originalPanel);
  }
  var originalTab=$('d-tabs')?.querySelector('[data-tab="original"]');
  if(originalTab) originalTab.hidden=!originalView.hasFiles;
  var videoFile=managed?.videoFile;
  var videoTab=$('d-tabs')?.querySelector('[data-tab="video"]');
  if(videoTab) videoTab.hidden=!videoFile;
  var videoPanel=$('panel-video');
  if(videoPanel){
    videoPanel.querySelector('video')?.pause();
    videoPanel.innerHTML=renderCaseVideo(videoFile);
    if(videoFile) wireCaseVideo(videoPanel,videoFile);
  }
  var defaultTab=originalView.hasFiles?'original':(videoFile?'video':'guide');
  var tabBar=$('d-tabs');
  if(tabBar&&tabBar.querySelectorAll){
    var tabButtons=tabBar.querySelectorAll('.tab');
    for(var ti=0;ti<tabButtons.length;ti++){
      if(!tabButtons[ti].hidden){
        var tabName=tabButtons[ti].getAttribute&&tabButtons[ti].getAttribute('data-tab');
        if(tabName){ defaultTab=tabName; break; }
      }
    }
  }
  state.detailTab=defaultTab;
  /* 空态卡片。⛔ 必须用浅色 .case-empty —— 原来用的 .stage-empty 是深色动画台的
     样式（color:#fff + position:absolute;inset:0），放进白色 .card 里会「白字白底」
     且整块脱离文档流，卡片塌成一条 40px 白条：用户看到的就是「案例内容一片空白」。
     2026-10-16 实测（占位矩形落在 0,0,1418,802＝整个视口）后改掉。 */
  var missingCard=function(title,hint){
    return '<div class="card"><div class="card-b"><div class="case-empty"><b>'+esc(title)+'</b><span>'+esc(hint)+'</span></div></div></div>';
  };
  /* 详情正文没取到时把真实原因写进空态 —— 否则 401 / 404 / 超时在前端
     长得一模一样，全是「什么都没有」。正文走 /cases/{protoId}，列表错误
     （outsourcedCaseError）只是参考：卡片在、详情空，通常是详情接口失败。 */
  var loadErr=outsourcedCaseError();
  if(!managed){
    var empty=loadErr
      ? missingCard('案例正文暂时取不到','案例库接口返回：'+loadErr+'。若为详情接口失败，请确认后端已启动、案例已录入且当前账号已登录。')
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
  /* 内置演示内容已下线：拿到案例就按后端数据渲染，缺板块由 missingCard 顶替。 */
  if(managed){
    var sectionCard=function(title,content,kind,codeIdx,meta){
      if(!content) return missingCard(title+'尚未录入','请在「案例管理」中替换该板块。');
      if(kind==='code') return '<div class="card case-code-card">'+
        '<div class="card-h cc-head" role="button" tabindex="0" aria-expanded="false" title="点一下展开/收起代码"'+
        ' onclick="toggleCaseCode(this)"'+
        ' onkeydown="if(event.target===this&&(event.key===\'Enter\'||event.key===\' \')){event.preventDefault();toggleCaseCode(this)}">'+
        '<span class="cc-chevron" aria-hidden="true"></span>'+
        ICON.code+'<h3>'+esc(title)+'</h3><div class="grow"></div>'+
        '<span class="cc-toggle" aria-hidden="true"><span class="when-closed">展开</span><span class="when-open">收起</span></span>'+
        '<button type="button" class="btn-ghost" data-code-idx="'+(typeof codeIdx==='number'?codeIdx:-1)+'" onclick="event.stopPropagation();copyCaseCode(this)">复制</button>'+
        '<button type="button" class="btn-ghost" data-code-idx="'+(typeof codeIdx==='number'?codeIdx:-1)+'" onclick="event.stopPropagation();openCaseCodeSandbox(this)">在沙箱上运行</button></div>'+
        '<div class="case-code-body" hidden>'+
        (meta?'<div class="code-meta">'+meta+'</div>':'')+
        '<div class="card-b" style="padding:0"><div class="code-box"><div class="code-top"><span class="f">'+esc(title)+' · Python / 源代码</span><div class="grow"></div><button type="button" data-code-idx="'+(typeof codeIdx==='number'?codeIdx:-1)+'" onclick="copyCaseCode(this)">复制</button></div><pre class="code">'+hl(content)+'</pre><div class="run-out"><span class="lbl">SOURCE FILE</span><span>'+esc(title)+'</span></div></div></div></div></div>';
      var previewFrame=function(html){return '<iframe title="'+esc(title)+'" style="display:block;width:100%;height:760px;border:1px solid #d9e8e7;border-radius:10px;background:#fff" sandbox="allow-scripts" srcdoc="'+esc(html)+'"></iframe>';};
      var isHtml=/<!doctype\s+html|<\s*[a-z][^>]*>/i.test(content);
      var body=isHtml ? previewFrame(content) : '<pre class="doc-plain">'+esc(content)+'</pre>';
      var stateText=title.indexOf('成果')>=0?'已上传 · 成果预览':'已上传 · 文档预览';
      return '<div class="card"><div class="card-h"><h3>'+title+'</h3><div class="grow"></div><span class="file-state">'+stateText+'</span></div><div class="card-b">'+body+'</div></div>';
    };
    var animationSegments=readCaseAnimationSegments(managed.animationSegmentsJson);
    var parseFiles=function(json,fallbackName, fallbackText){
      try{var parsed=JSON.parse(json||'[]');if(Array.isArray(parsed)&&parsed.length)return parsed;}
      catch(e){}
      return fallbackText?[{name:fallbackName||'case-file',text:fallbackText}]:[];
    };
    var codeCards=function(){
      var files=parseFiles(managed.codeFilesJson,managed.codeFileName,managed.codeText);
      CASE_CODE_FILES=[];
      if(!files.length)return sectionCard('代码','','code');
      return '<div class="card"><div class="card-b">'+
        groupCaseCodeFiles(files).map(function(group){
          return '<section class="case-code-group"><h4>'+esc(group.label)+'</h4>'+group.files.map(function(file){
            var index=CASE_CODE_FILES.push(file)-1;
            return sectionCard(file.title?.trim()||file.name,file.text||'','code',index,codeStepMeta(file));
          }).join('')+'</section>';
        }).join('')+'</div></div>';
    };
    $('panel-guide').innerHTML=renderGuideBook(p,managed,sectionCard);
    wireGuideBook(managed);
    var animationPanel=$('panel-anim');
    animationPanel.innerHTML=renderCaseAnimationViewer(animationSegments,managed.animationHtml)||
      missingCard('可视化演示尚未录入','请在「案例管理」中上传演示。');
    wireCaseAnimationViewer(animationPanel,animationSegments);
    /* 数据卡片在最上面：读者先拿到赛题数据，再往下看代码（2026-10-23） */
    $('panel-code').innerHTML=renderCaseDataCard(managed)+codeCards();
    $('panel-result').innerHTML=renderUnifiedResultPanel(p,managed);
    wireResultFiles();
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

let unbindReplaySandbox: (() => void) | undefined;

export function openMicrogridReplay(replayHtml){
  var box=$('microgrid-replay');
  var frame=$('microgrid-replay-frame') as HTMLIFrameElement | null;
  if(!box||!frame) return;
  unbindReplaySandbox?.();
  unbindReplaySandbox=bindReplaySandbox(frame,function(request){
    gotoSandboxCode({
      files:request.files,
      codeName:request.codeName,
      label:'案例复现代码',
      dataFiles:caseInputFiles(caseDetail(state.detailId))
    });
  });
  if(replayHtml && replayHtml.trim()){
    /* 复现页来自后端案例库（可被管理员上传），按不可信内容处理：
       加 sandbox 隔离同源访问，手机端覆盖样式在拼 srcdoc 时写进去。 */
    frame.setAttribute('sandbox','allow-scripts allow-forms allow-downloads');
    frame.removeAttribute('src');
    frame.srcdoc = withMobileCss(replayHtml,'embed');
  } else {
    /* 内置静态页是仓库自带内容，保留同源注入（含 shadow DOM 里的演示样式） */
    frame.removeAttribute('sandbox');
    /* 无自带复现：回落到仓库内置的 p3「案例复现」静态页（最后的兜底）。
       ⚠ 2026-10-22：原先写的是 './cases/p3/microgrid-replay.html'，public 下没有这个文件，
       Vite dev 的 SPA fallback 会静默回 index.html，iframe 一片空白 —— 这就是
       「首页 → 2026 国赛 C 题 · 进入演示」点了没反应的第一次原因。
       ⚠ 2026-11-03：这里又写死了 'p3_case_replay_01_v6.html'，而仓库里的文件其实是
       'p3_microgrid-power-dispatch_replay_v21.html'（案例改版会重命名），于是又 404 了一次。
       现在正常情况下正文走 store 的 ensureCaseReplay（按需拉详情接口，永远是最新文件），
       这个静态页只在天关接口失败时才用，文件名要与 public/cases/p3/replay/ 保持一致。
       另：用 getAttribute('src') 比对而不是 frame.src==='about:blank' —— 后者在
       第二次打开时已被真实 URL 顶掉，会导致「开过一次之后再也刷不出来」。 */
    if(frame.getAttribute('srcdoc')) frame.removeAttribute('srcdoc');
    var fallback='./cases/p3/replay/p3_microgrid-power-dispatch_replay_v21.html';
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
  unbindReplaySandbox?.();
  unbindReplaySandbox=undefined;
  var box=$('microgrid-replay');
  if(!box) return;
  box.classList.remove('on');
  box.setAttribute('aria-hidden','true');
  document.body.style.overflow='';
}
