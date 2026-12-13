/* eslint-disable */
// @ts-nocheck
/* 工作台产物抽屉与预览。 */
import { animDone, animList, animRealFrameHTML, animRealURL, animSVG, animShotHTML, fsBtnHTML, hookAnimFrame, pendAnim } from '../animation'
import { canExportWord } from '@/utils/analysis/docExport'
import { documentRoleOf } from '@/utils/analysis/artifact/document'
import { renderInlineMathText } from '@/utils/mathRender'
import { caseEquation } from '../detail/documentMath'
import { ART, IC_WARN } from '../data/ui'
import { getAnalysisHooks } from '../hooks'
import { $, esc, hl, toast } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { analysisLiveBody } from './analysis'
import { animRealDrawerHTML, codeRealBody, wireAnimTabs, wireRealCodeActions } from './channels'
import { railArtView } from './rail'
import { qi } from './state'

/* 产物抽屉的「下载」按钮（2026-10-23）：预览任何一个真实文件都能落地到本地。
   懒建 —— 抽屉头部来自原型 HTML，不往里加节点；报告卡与产物列表均使用真实文件路径。 */
export var ART_VIEW_PATH='';

/* 落盘文件名：产物短名（问题一分析.md）。
   为什么不用原文件名：全局稿与逐问稿都叫 analysis_v1.0.md，光看文件名分不出哪份是哪份 ——
   下载下来两份同名文件，用户回看时必然张冠李戴。 */
export var ART_VIEW_NAME='';
export var ART_VIEW_CASE='';
var ART_VIEW_DISPOSE=null;
var ART_VIEW_PDF_PATH='';
function artifactDownloadLabel(){
  if(/\.pdf$/i.test(ART_VIEW_PATH)) return '下载 PDF';
  if(documentRoleOf({path:ART_VIEW_PATH,name:ART_VIEW_PATH.split('/').pop(),size:0,updatedAt:0})==='paper') return '下载文件';
  return /\.docx?$/i.test(ART_VIEW_PATH)||canExportWord(ART_VIEW_PATH)?'下载 Word':'下载文件';
}

export function artDlBtn(create, format){
  var dh:any=document.querySelector('#drawer .dh'); if(!dh) return null;
  var cls=format==='pdf'?'art-dl-pdf':'art-dl';
  var b:any=dh.querySelector('.'+cls);
  if(b) return b;
  if(!create) return null;
  b=document.createElement('button');
  b.type='button';
  b.className='btn-ghost '+cls;
  b.textContent='下载';
  b.title='下载这个文件到本地';
  b.style.display='none';
  /* 右栏窄，按钮比常规 btn-ghost 收一号，挤在标题与关闭之间 */
  b.style.fontSize='12.5px';
  b.style.padding='4px 10px';
  b.style.borderRadius='8px';
  b.addEventListener('click',function(){ downloadArtifactView(format); });
  var close=dh.lastElementChild;
  if(close) dh.insertBefore(b,close); else dh.appendChild(b);
  return b;
}

/** 下载当前预览文件，保留所属题目；文本按统一流程导出 Word */
export async function downloadArtifactView(format){
  var openedPath=ART_VIEW_PATH, caseId=ART_VIEW_CASE, name=ART_VIEW_NAME;
  var p=format==='pdf'?ART_VIEW_PDF_PATH:openedPath;
  if(!p){ toast('这个预览没有对应的文件，不能下载',IC_WARN); return; }
  var H=getAnalysisHooks();
  if(!H||!H.artifactDownload){ toast('当前没有可下载的产物通道',IC_WARN); return; }
  var b=artDlBtn(false,format);
  if(b&&b.disabled) return;
  if(b){ b.disabled=true; b.textContent='准备下载…'; b.setAttribute('aria-busy','true'); }
  try {
    var error=await H.artifactDownload(p,null,caseId,name,format);
    if(error) toast('下载失败：'+error,IC_WARN);
    else toast('已开始下载');
  } catch(error){ toast('下载失败：'+(error.message||String(error)),IC_WARN); }
  finally {
    if(b&&ART_VIEW_PATH===openedPath&&ART_VIEW_CASE===caseId){
      b.disabled=false; b.textContent=format==='pdf'?'下载 PDF':artifactDownloadLabel(); b.removeAttribute('aria-busy');
    }
  }
}

export function openArtifactView(title,sub,html,path,name,caseId,dispose,pdfPath){
  if(ART_VIEW_DISPOSE) ART_VIEW_DISPOSE();
  ART_VIEW_DISPOSE=dispose||null;
  state.drawerOpen=true; state.drawerType='artifact';
  railArtView(true);   /* ~接入改动：右栏切到产物预览态 */
  var d=$('drawer'); if(!d) return;
  d.classList.add('on'); d.classList.remove('wide');
  var t=$('d-title2'); if(t){
    var isPaper=documentRoleOf({path:path||'',name:(path||'').split('/').pop(),size:0,updatedAt:0})==='paper';
    var mode=/\.pdf$/i.test(path||'')?'PDF 论文预览':isPaper?'论文原稿预览':/\.(md|txt|rst)$/i.test(path||'')?'原稿预览 · 可下载 Word':/\.docx?$/i.test(path||'')?'Word 文件 · 下载后查看':'文件预览';
    t.innerHTML=esc(title||'产物')+'<span class="sub">'+esc(mode)+'</span>'; t.title=sub||'';
  }
  var b=$('drawer-body'); if(b) b.innerHTML=html||'';
  var c=$('btn-drawer-close'); if(c) c.style.display='';
  /* 只有带真实文件路径的预览才提供下载 */
  ART_VIEW_PATH=path||''; ART_VIEW_NAME=name||''; ART_VIEW_CASE=caseId||''; ART_VIEW_PDF_PATH=pdfPath||'';
  var dl:any=artDlBtn(true);
  if(dl){ dl.disabled=false; dl.textContent=artifactDownloadLabel(); dl.removeAttribute('aria-busy'); dl.style.display=ART_VIEW_PATH?'':'none'; }
  var pdf=artDlBtn(true,'pdf');
  if(pdf){ pdf.disabled=false; pdf.textContent='下载 PDF'; pdf.title='下载同版本 PDF'; pdf.removeAttribute('aria-busy'); pdf.style.display=ART_VIEW_PDF_PATH?'':'none'; }
}

export function openArt(type,key){
  var m=ART[type];
  openDrawer(type,m.t,'点击左侧卡片查看 / 可手动收起');
  var cards=document.querySelectorAll('.acard');
  for(var i=0;i<cards.length;i++) cards[i].classList.remove('open');
  var el=$('art-'+key);
  if(el) el.classList.add('open');
  /* 对话区点产物卡 → 右栏联动：openDrawer→railArtView 已软切到「产物」Tab，
     这里把清单里对应那行滚进视野并闪一下，让用户看到「它在这儿」 */
  flashRailArtRow('art-'+key);
}

/** 右栏产物清单定位：找到 data-card=cardId 的行，滚进视野 + 加 1.6s 高亮闪烁 */
export function flashRailArtRow(cardId){
  var row:any=document.querySelector('.ra-row[data-card="'+cardId+'"]');
  if(!row) return;
  row.scrollIntoView({behavior:'smooth',block:'nearest'});
  row.classList.remove('flash');
  void row.offsetWidth;   /* 强制回流，动画才能重复触发 */
  row.classList.add('flash');
  setTimeout(function(){ row.classList.remove('flash'); },1700);
}

export function openDrawer(type,title,sub){
  railArtView(true);   /* ~接入改动（2026-10-12）：右栏切到产物预览态 */
  state.drawerOpen=true; state.drawerType=type;
  /* 内置档位抽屉（代码 / 论文 / 演示）没有单一文件可下载 —— 别让上一份产物的按钮留着 */
  ART_VIEW_PATH=''; ART_VIEW_NAME=''; ART_VIEW_CASE=''; ART_VIEW_PDF_PATH='';
  if(ART_VIEW_DISPOSE) ART_VIEW_DISPOSE(); ART_VIEW_DISPOSE=null;
  var dl0:any=artDlBtn(false); if(dl0) dl0.style.display='none';
  var pdf=artDlBtn(false,'pdf'); if(pdf) pdf.style.display='none';
  var d=$('drawer');
  d.classList.add('on');
  if(type==='code'||type==='paper') d.classList.add('wide'); else d.classList.remove('wide');
  $('d-title2').innerHTML=esc(title)+'<span class="sub">'+esc(sub||'')+'</span>';
  $('drawer-body').innerHTML=artBody(type);
  if(type==='code') wireRealCodeActions();   /* ~接入改动：真实代码的复制/下载在这里接上 */
  $('btn-drawer-close').style.display='';
  if(type==='animation'){ drawerAnim(runtime.animCur); }
}

export function closeDrawer(silent){
  state.drawerOpen=false;
  $('drawer').classList.remove('on','wide');
  railArtView(false);   /* ~接入改动：右栏回到产物清单 */
  $('btn-drawer-close').style.display='none';
  /* 关掉抽屉就把下载目标摘掉 —— 下次 openDrawer('code') 之类不该带着上一份文件的下载 */
  ART_VIEW_PATH=''; ART_VIEW_NAME=''; ART_VIEW_CASE=''; ART_VIEW_PDF_PATH='';
  if(ART_VIEW_DISPOSE) ART_VIEW_DISPOSE(); ART_VIEW_DISPOSE=null;
  var dl:any=artDlBtn(false); if(dl) dl.style.display='none';
  var pdf=artDlBtn(false,'pdf'); if(pdf) pdf.style.display='none';
  var cards=document.querySelectorAll('.acard');
  for(var i=0;i<cards.length;i++) cards[i].classList.remove('open');
}

export function drawerAnim(k){
  if(!animDone(k)){ pendAnim(k); return; }
  runtime.animCur=k;
  /* ~接入改动：真实档位用 blob URL 挂 iframe（与全屏层同一隔离口径）*/
  var stageShot=animRealURL(k)?animRealFrameHTML(k):animShotHTML(k);
  var st=$('d-stage'); if(st) st.innerHTML=fsBtnHTML(k)+stageShot;   /* 截图占位 + 全屏按钮 */
  hookAnimFrame(st);   /* 演示 iframe 是重建出来的，手机端 deck 覆盖层跟着重挂 */
  wireAnimTabs();   /* ~接入改动：真实列表是渲染后才有的节点，事件在这里补绑 */
  runtime.animCurSet.map(function(a){return a[0]}).forEach(function(i){
    var el=$('dq-'+i); if(el) el.classList.toggle('open',i===k);
  });
}

export function artBody(type){
  /* ~接入改动：有智能体产出的分析时优先展示（没有则走下面的内置文档） */
  var live=analysisLiveBody(type);
  if(live) return live;
  if(type==='analysis'){
    return '<div class="card"><div class="card-h">'+ART.analysis.icon.replace('#fff','#12A594')+'<h3>问题分析</h3></div><div class="card-b">'+
      '<div class="doc" style="padding:0">'+
      '<h3>1. 问题目标</h3><p>在已知 / 部分已知的电价、负载与光伏条件下，制定每日 0:00 起 144 个时段的购电计划，使全天（或全年）费用最小。</p>'+
      '<h3>2. 已知条件</h3><ul>'+
      '<li>储能：容量 12000 kWh，最大充放功率 5000 kW，效率 90%；</li>'+
      '<li>安全区间 [1200, 10800] kWh，0:00 与 24:00 均为 6000 kWh；</li>'+
      '<li>附件1 电价 / 负载 / 光伏预测；附件2 全年实际值；附件3 四时刻预报；附件4 分时电价。</li></ul>'+
      '<h3>3. 关键假设</h3><ul>'+
      '<li>储能自放电忽略，充放电效率恒为 90%；</li>'+
      '<li>光伏可全额消纳，允许弃电但不允许倒送；</li>'+
      '<li>紧急购电单价为计划电价的 5 倍。</li></ul>'+
      '<h3>4. 求解思路</h3><p>先建立单日 MILP 得到基准最优；再逐步放松"信息已知"的假设，依次叠加预测、滚动修正与电价不确定性，四个问题共用同一骨架。</p>'+
      caseEquation(String.raw`\begin{aligned}\min\quad&\sum_{t=1}^{144}p_tg_t\\\text{s.t.}\quad&g_t+PV_t+d_t=L_t+c_t,\\&S_{t+1}=S_t+c_t-\frac{d_t}{\eta},\quad1200\le S_t\le10800,\quad S_0=S_{144}=6000\end{aligned}`)+
      '<h3>5. 预期输出</h3><ul>'+
      '<li>逐时段购电量 / 充放电量 / 储电量（result1.xlsx）；</li>'+
      '<li>全年滚动结果（result2 / result3 / result4-2 / result4-3.xlsx）；</li>'+
      '<li>敏感性曲线与策略对比图。</li></ul>'+
      '</div></div></div>';
  }
  if(type==='animation'){
    /* ~接入改动：真实通道试过就交给它（含「生成中 / 没生成出来」的实话）*/
    var realAnim=animRealDrawerHTML();
    if(realAnim) return realAnim;
    var qs=animList();        /* 只含已生成的演示；未走到的步骤不显示 */
    var doneN=qs.length;
    var first=qs[0]||null;
    var cur=first?first.k:'0';
    runtime.animCur=cur;
    return '<div class="card"><div class="card-h">'+ART.animation.icon.replace('#fff','#17A2C4')+'<h3>可视化演示</h3>'+
        '<span class="tag-c" style="font-size:11px">已生成 '+doneN+' / '+runtime.animCurSet.length+'</span><div class="grow"></div>'+
        '<button class="btn-ghost" onclick="toast(\'导出 HTML 为演示功能\')">导出 HTML</button></div>'+
      '<div class="card-b">'+
        '<div class="stage'+(first?'':' dim')+'" id="d-stage">'+(first?fsBtnHTML(cur)+animShotHTML(cur):'')+
          (first?'':'<div class="stage-empty">这里还没有演示内容<span>走到「全局分析」这一步后，会自动生成第一张可视化演示</span></div>')+'</div>'+
        '<div style="margin-top:14px">'+
          (first?'':'<div class="anim-empty">还没有演示。走到「全局分析」这一步后，演示一会出现在这里；之后每走到一个问题，就多一张演示。<br>未走到的步骤不会提前出现在列表里。</div>')+
          qs.map(function(q){
            return '<button class="acard'+(q.k===cur?' open':'')+'" id="dq-'+q.k+'" style="margin-bottom:8px" onclick="drawerAnim(\''+q.k+'\')">'+
              '<span class="ai" style="background:linear-gradient(120deg,#12A594,#1E9FC4)">'+q.k+'</span>'+
              '<span class="at"><b>'+esc(q.title)+'</b><span>'+esc(q.sub)+' · 点击回看</span></span></button>';
          }).join('')+
        '</div>'+
      '</div></div>';
  }
  if(type==='model'){
    return '<div class="card"><div class="card-h">'+ART.model.icon.replace('#fff','#F5A623')+'<h3>候选模型对比</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr><th>方案</th><th>适用条件</th><th>严谨性</th><th>可扩展性</th><th>状态</th></tr></thead><tbody>'+
      '<tr style="background:#EFFAF8"><td><b>A. 混合整数线性规划</b></td><td>要求全局最优</td><td>★★★★★</td><td>★★★★★</td><td style="color:#12A594;font-weight:700" id="mdl-a">候选</td></tr>'+
      '<tr><td>B. 连续松弛 / Big-M</td><td>追求求解速度</td><td>★★★</td><td>★★★</td><td id="mdl-b">候选</td></tr>'+
      '<tr><td>C. 动态规划 / 随机规划</td><td>需要刻画不确定性</td><td>★★★★</td><td>★★★★</td><td id="mdl-c">候选</td></tr>'+
      '</tbody></table></div></div>'+
      '<div class="card"><div class="card-h"><h3>这一步由你决定</h3></div><div class="card-b">'+
      '<ul class="doc" style="padding:0;margin:0">'+
        '<li>左侧对话里的候选卡片都可以点，点「选它」之后我才生成对应版本的代码；</li>'+
        '<li>选定之后仍然可以反悔：直接说"换个模型再试"，我会按另一个方案重跑；</li>'+
        '<li>三个方案的结果会同步汇总到这里，方便你和论文里的对照。</li>'+
      '</ul>'+
      '<div class="note" style="margin-top:14px">平台不会替你自动选定模型 —— 数学建模里"为什么选这个模型"本身就是得分点。</div>'+
      '</div></div>';
  }
  if(type==='code'){
    /* ~接入改动：这一问拿到过真实源码包就展示它 */
    var realCode=codeRealBody(qi);
    if(realCode) return realCode;
    return '<div class="card"><div class="card-h">'+ART.code.icon.replace('#fff','#1E9FC4')+'<h3>main.py</h3><div class="grow"></div>'+
        '<button class="btn-ghost" data-code-idx="-1" onclick="copyCaseCode(this)">复制</button>'+
        '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载</button>'+
        '<button class="btn-ghost" data-qn="'+qi+'" onclick="openSandboxRun(this)">去实训平台运行</button></div>'+
      '<div class="card-b" style="padding:0"><div class="code-box">'+
        '<div class="code-top"><span class="f">main.py · Python 3.10 · 78 行</span><div class="grow"></div>'+
        '<button data-code-idx="-1" onclick="copyCaseCode(this)">复制</button><button onclick="runCode(this)">运行</button></div>'+
        '<pre class="code">'+hl(runtime.pyCodeCur)+'</pre>'+
        '<div class="run-out"><span class="lbl">RUN OUTPUT</span><span id="run-txt">$</span></div>'+
      '</div></div></div>';
  }
  if(type==='result'){
    if(state.detailId==='p5') return '<div class="kpis">'+
      '<div class="kpi"><div class="k">头部消费占比</div><div class="v">41.3%</div><div class="d">问题一 · 尾部 20 词占 6.8%</div></div>'+
      '<div class="kpi"><div class="k">分类稳健性</div><div class="v">±8%</div><div class="d">问题二 · 阈值 ±10% 扰动</div></div>'+
      '<div class="kpi"><div class="k">再分配提升</div><div class="v">↑</div><div class="d">问题三 · 总期望转化</div></div>'+
      '<div class="kpi"><div class="k">CVaR 区间</div><div class="v">90/95</div><div class="d">问题四 · 六项指标</div></div>'+
    '</div>'+
    '<div class="card"><div class="card-h"><h3>结果图</h3></div><div class="card-b">'+
      '<div class="stage">'+animShotHTML('2')+'</div>'+
      '<p class="side-note" style="margin-top:12px">图：关键词四象限分类散点（消费 vs 转化），四类用颜色区分。</p>'+
    '</div></div>'+
    '<div class="card"><div class="card-h"><h3>四问结果</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr><th>问题</th><th>核心方法</th><th>关键参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','效益率排序 + 时间均值','—','头部 20 词占 41.3%'],
       ['问题二','双阈值四象限分类','消费/转化分位数','四类成员变动 ±8%'],
       ['问题三','饱和响应 + KKT 再分配','τ_u, λ','总期望转化提升'],
       ['问题四','CVaR 约束 + 区间交付','置信 90%/95%','六项指标区间']].map(function(r){
        return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td></tr>';
      }).join('')+'</tbody></table></div></div>';
    return '<div class="kpis">'+
      '<div class="kpi"><div class="k">购电量</div><div class="v">59482.70</div><div class="d">kWh · 问题一</div></div>'+
      '<div class="kpi"><div class="k">购电费</div><div class="v">35126.95</div><div class="d">元 · 问题一</div></div>'+
      '<div class="kpi"><div class="k">储能充电</div><div class="v">20740.67</div><div class="d">kWh · 总放电 16799.94</div></div>'+
      '<div class="kpi"><div class="k">全年费用</div><div class="v">1369.18</div><div class="d">万元 · 问题二</div></div>'+
    '</div>'+
    '<div class="card"><div class="card-h"><h3>结果图</h3></div><div class="card-b">'+
      '<div class="stage">'+animSVG('2')+'</div>'+
      '<p class="side-note" style="margin-top:12px">图：全年滚动下计划费用与实际费用的累计曲线，两者的差距主要来自紧急购电。</p>'+
    '</div></div>'+
    '<div class="card"><div class="card-h"><h3>四问结果</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr><th>问题</th><th>核心方法</th><th>最优参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','单日 MILP','—','35126.95 元'],
       ['问题二','RF 预测 + 滚动 LP','α = 0.02','1369.18 万元'],
       ['问题三','多阶段滚动 + θ 触发','α = 0.01, θ = 20','1535.07 万元'],
       ['问题四-2','波动电价 + 滚动 LP','α 网格搜索','1471.70 万元'],
       ['问题四-3','波动电价 + 滚动修正','α = 0.02','1787.47 万元']].map(function(r){
        return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td></tr>';
      }).join('')+'</tbody></table></div></div>'+
    '<div class="card"><div class="card-b">'+
      '<p style="font-size:13.4px;color:#4A5A70">确认结果可接受后，就可以在对话里让 AI 进入下一问。</p>'+
      '<div class="dl-row">'+
        '<button class="dl" onclick="toast(\'结果已导出\')">导出结果</button>'+
      '</div></div></div>';
  }
  if(type==='paper'){
    return '<div class="card"><div class="card-h">'+ART.paper.icon.replace('#fff','#12A594')+'<h3>论文初稿 · v1</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'下载为演示功能\')">下载 .docx</button>'+
      '<button class="btn-ghost" onclick="toast(\'PDF 下载为演示功能\')">PDF</button></div>'+
      '<div class="card-b"><div class="doc" style="padding:0">'+
      '<h2>微网与外部电网电力调控策略研究</h2>'+
      '<div class="dc">22 页 · 图 15 张 · 表 8 张 · 参考文献 12 篇</div>'+
      '<h3>摘要</h3>'+
      '<p>针对小区微网在外部电网实时电价下的购电决策问题，本文以 2025 年逐日用能数据为基础，构建"预测 — 计划 — 滚动修正"的统一建模框架。首先建立含充放电互斥约束的混合整数线性规划模型，得到确定信息下的全天最优购电策略：总购电量 59482.70 kWh、总购电费 35126.95 元。进而引入随机森林负荷预测与三日滑动光伏预测，设计带安全裕量系数 α 的两阶段滚动线性规划，全年（334 天报告区间）总购电费降至 1369.18 万元，紧急购电占比 6.0%。进一步考虑每日四次光伏预报，建立带调整触发阈值 θ 的多阶段滚动修正模型，并刻画双向违约结算规则，全年总费用 1535.07 万元，紧急购电占比进一步降至 1.31%。最后在外网电价实时波动情形下重算，得到 1471.70 万元与 1787.47 万元两组结果，并发现安全裕量的最优取值随结算规则变化而发生反转。</p>'+
      '<h3>目录</h3>'+
      '<ul><li>一、问题重述与信息结构分析</li><li>二、数据预处理与探索性分析</li><li>三、问题一：确定信息下的单日 MILP 模型</li><li>四、问题二：预测驱动的两阶段滚动线性规划</li><li>五、问题三：四次预报下的多阶段滚动修正模型</li><li>六、问题四：电价不确定情形下的模型改造</li><li>七、灵敏度分析与稳健性检验</li><li>八、结论与改进方向</li><li>附录：代码与结果文件说明</li></ul>'+
      '<h3>第三章（节选）</h3>'+
      caseEquation(String.raw`\begin{aligned}\min\quad&\sum_{t=1}^{144}p_tg_t\\\text{s.t.}\quad&g_t+PV_t+d_t=L_t+c_t,\\&S_{t+1}=S_t+c_t-\frac{d_t}{\eta},\quad1200\le S_t\le10800,\quad S_0=S_{144}=6000\end{aligned}`)+
      '<p>'+renderInlineMathText('考虑到若不加充放电互斥约束，求解器会得到同一时段既充又放的假最优解（能量在 η ≠ 1 时被凭空放大），本文引入 0-1 变量 u_t，并配合单时段上限 833.33 kWh 建立紧的上界，保证所得解为全局最优……')+'</p>'+
      '<div class="note">论文可以在平台上继续和 AI 交互修改：改摘要、补灵敏度、调排版、加图表说明都可以。</div>'+
      '</div></div></div>'+
      '<div class="card"><div class="card-b"><div class="dl-row" style="margin-top:0">'+
        '<button class="dl p" onclick="toast(\'下载为演示功能\')">下载论文初稿</button>'+
      '</div></div></div>';
  }
  return '<div class="card"><div class="card-b">暂无内容</div></div>';
}
