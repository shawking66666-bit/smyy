/* eslint-disable */
// @ts-nocheck
import { CASE_SUPPORT_GROUPS, supportGroupOf } from '@/utils/caseSupportGroups'
/* 详情页「成果」面板与下载。 */
import { $, esc, toast } from '../shared/dom'
import { runtime, state } from '../shared/state'
import { PROBLEMS } from '../data/problems'
import { ART, ICON } from '../data/ui'
import { caseDetail, ensureCaseDetail, ensureCaseSection } from '@/stores/outsourcedCases'
import { caseInputFiles } from '@/data/caseInputs'
import { saveAs } from 'file-saver'
import html2pdf from 'html2pdf.js'
import JSZip from 'jszip'
import { supportArchive } from '@/utils/sandbox/supportArchive'
import { caseEquation } from './documentMath'
import { caseDocumentFrameHtml, caseResultFrameSandbox, renderCaseDocument } from './caseDocument'

export function resetDlvTab(){ dlvTab='paper'; }

/* 支撑材料只来自案例管理里上传的文件；没有就留空态。 */
export function supportEmptyHTML(){
  return '<div class="support-empty"><h3>支撑材料</h3><div class="support-placeholder">'+
    CASE_SUPPORT_GROUPS.map(function(group){return '<div>'+group.label+'</div>';}).join('')+
    '<div>可在「案例管理」上传</div></div></div>';
}

export function paperDeliverHTML(){
  if(state.detailId==='p1') return P1_paperDeliverHTML();
  if(state.detailId==='p5') return '<div class="card"><div class="card-h">'+ART.paper.icon.replace('#fff','#12A594')+'<h3>论文初稿 · v1</h3><div class="grow"></div></div>'+
    '<div class="card-b"><div class="doc" style="padding:0">'+
    '<h2>SEM 广告投放策略优化研究</h2>'+
    '<div class="dc">22 页 · 图 15 张 · 表 8 张 · 参考文献 12 篇</div>'+
    '<h3>摘要</h3>'+
    '<p>针对搜索引擎营销（SEM）广告投放的选词与预算决策问题，本文以某公司 2025 年全年投放日志为基础，构建"效益指标 — 饱和响应 — 单元级再分配"的统一建模框架。问题一通过效益率排序诊断原策略，发现头部 20 词消费占比 41.3%、尾部 20 词占比 6.8%，头部集中度偏低、尾部仍在浪费。问题二以消费为横轴、转化为纵轴，用双阈值把关键词分为黄金 / 重点 / 潜力 / 问题四类，并在 ±10% 扰动下成员变动不超过 8%。问题三在各单元饱和响应函数 f(B)=A·B/(B+τ) 的基础上，由 KKT 条件导出"边际效益相等"的最优性条件，做预算再分配，总期望转化相对原策略提升。问题四把 A_u、τ_u 视为随机变量，用 CVaR 约束给出总展现 / 总点击 / 总消费 / 总转化 / 效益率 / 紧急购流量级六项指标在 90% 与 95% 置信水平下的期望区间，并发现尾部风险主要来自效益端。</p>'+
    '<h3>目录</h3>'+
    '<ul><li>一、问题重述与信息结构分析</li><li>二、数据预处理与探索性分析</li><li>三、问题一：投放策略合理性诊断</li><li>四、问题二：关键词四象限分类</li><li>五、问题三：单元级投放与预算再分配</li><li>六、问题四：不确定性下的 CVaR 决策</li><li>七、灵敏度分析与稳健性检验</li><li>八、结论与改进方向</li><li>附录：代码与结果文件说明</li></ul>'+
    '<h3>第三章（节选）</h3>'+
  caseEquation(String.raw`\begin{gathered}f(B)=\frac{AB}{B+\tau},\qquad f'(B)=\frac{A\tau}{(B+\tau)^2}\\\text{KKT:}\quad \frac{A_u\tau_u}{(B_u+\tau_u)^2}=\lambda\end{gathered}`)+
    '<p>考虑到线性响应会高估高出价段流量，本文采用饱和型函数刻画"边际递减"，并配合半饱和出价 τ_u 拟合各单元曲线；在预算上限约束下，由 KKT 条件可解析地给出各单元边际效益相等的再分配方案，避免启发式……</p>'+
    '<div class="note">论文可继续在平台上与 AI 交互修改：改摘要、补灵敏度、调排版、加图表说明都可以。</div>'+
    '</div></div></div>'+
    '<div class="card"><div class="card-b"><div class="dl-row" style="margin-top:0">'+
      '<button class="dl" onclick="toast(\'论文分享链接已复制\')">复制分享链接</button>'+
    '</div></div></div>';
  return '<div class="card"><div class="card-h">'+ART.paper.icon.replace('#fff','#12A594')+'<h3>论文初稿 · v1</h3><div class="grow"></div></div>'+
    '<div class="card-b"><div class="doc" style="padding:0">'+
    '<h2>微网与外部电网电力调控策略研究</h2>'+
    '<div class="dc">22 页 · 图 15 张 · 表 8 张 · 参考文献 12 篇</div>'+
    '<h3>摘要</h3>'+
    '<p>针对小区微网在外部电网实时电价下的购电决策问题，本文以 2025 年逐日用能数据为基础，构建"预测 — 计划 — 滚动修正"的统一建模框架。首先建立含充放电互斥约束的混合整数线性规划模型，得到确定信息下的全天最优购电策略：总购电量 59482.70 kWh、总购电费 35126.95 元。进而引入随机森林负荷预测与三日滑动光伏预测，设计带安全裕量系数 α 的两阶段滚动线性规划，全年（334 天报告区间）总购电费降至 1369.18 万元，紧急购电占比 6.0%。进一步考虑每日四次光伏预报，建立带调整触发阈值 θ 的多阶段滚动修正模型，并刻画双向违约结算规则，全年总费用 1535.07 万元，紧急购电占比进一步降至 1.31%。最后在外网电价实时波动情形下重算，得到 1471.70 万元与 1787.47 万元两组结果，并发现安全裕量的最优取值随结算规则变化而发生反转。</p>'+
    '<h3>目录</h3>'+
    '<ul><li>一、问题重述与信息结构分析</li><li>二、数据预处理与探索性分析</li><li>三、问题一：确定信息下的单日 MILP 模型</li><li>四、问题二：预测驱动的两阶段滚动线性规划</li><li>五、问题三：四次预报下的多阶段滚动修正模型</li><li>六、问题四：电价不确定情形下的模型改造</li><li>七、灵敏度分析与稳健性检验</li><li>八、结论与改进方向</li><li>附录：代码与结果文件说明</li></ul>'+
    '<h3>第三章（节选）</h3>'+
  caseEquation(String.raw`\begin{aligned}\min\quad&\sum_{t=1}^{144}p_tg_t\\\text{s.t.}\quad&g_t+PV_t+d_t=L_t+c_t,\\&S_{t+1}=S_t+c_t-\frac{d_t}{\eta},\quad1200\le S_t\le10800,\quad S_0=S_{144}=6000\end{aligned}`)+
    '<p>考虑到若不加充放电互斥约束，求解器会得到同一时段既充又放的假最优解（能量在 η ≠ 1 时被凭空放大），本文引入 0-1 变量 u_t，并配合单时段上限 833.33 kWh 建立紧的上界，保证所得解为全局最优……</p>'+
    '<div class="note">论文可继续在平台上与 AI 交互修改：改摘要、补灵敏度、调排版、加图表说明都可以。</div>'+
    '</div></div></div>'+
    '<div class="card"><div class="card-b"><div class="dl-row" style="margin-top:0">'+
      '<button class="dl" onclick="toast(\'论文分享链接已复制\')">复制分享链接</button>'+
    '</div></div></div>';
}

/* p1（2026 国赛 A 题 · 中药材热风烘干）论文初稿 */
export function P1_paperDeliverHTML(){
  return '<div class="card"><div class="card-h">'+ART.paper.icon.replace('#fff','#12A594')+'<h3>论文初稿 · v1</h3><div class="grow"></div></div>'+
    '<div class="card-b"><div class="doc" style="padding:0">'+
    '<h2>中药材热风烘干过程的热湿耦合建模与烘干时长确定</h2>'+
    '<div class="dc">24 页 · 图 14 张 · 表 6 张 · 参考文献 11 篇</div>'+
    '<h3>摘要</h3>'+
    '<p>针对圆柱形中药材（长 25 cm、半径 2 cm）热风烘干的两阶段调控问题，本文建立径向一维热湿耦合偏微分方程组，以有限体积法（21 节点、显式 Euler）统一求解。问题一在附录2 常物性下模拟预热平衡段：1800 s 内药材中心温度升至 33.4188°C、表面 36.5905°C，表面水分降至 1.3120 kg/kg 而内部仍为 2.55，呈现"热快湿慢"特征。问题二换用附录3 变物性模拟全过程，3 h 时中心温度 49.81°C 趋近烘房，中心/表面水分分别为 2.19/1.01 kg/kg。问题三以"各处水分低于 0.15 kg/kg"为判据，由 Cmax(t) 阈值搜索得烘干时长 16.87 h。问题四引入 Landau 坐标将半径收缩（2→1.198 cm）映射到固定域并计入对流泵送项，得烘干时长 21.49 h——附录4 扩散系数比附录3 低约 5 倍，物性放慢主导、几何收缩次要。灵敏度分析表明扩散系数为第一敏感参数，对流换热系数仅影响预热段。</p>'+
    '<h3>目录</h3>'+
    '<ul><li>一、问题重述与信息结构</li><li>二、机理分析与控制方程</li><li>三、数值方法：有限体积离散</li><li>四、问题一：预热平衡阶段模拟</li><li>五、问题二：全过程热湿耦合模拟</li><li>六、问题三：烘干时长判定</li><li>七、问题四：动边界收缩模型</li><li>八、灵敏度分析与稳健性检验</li><li>九、结论与改进方向</li><li>附录：代码与结果文件说明</li></ul>'+
    '<h3>第二章（节选）</h3>'+
  caseEquation(String.raw`\begin{aligned}
    \frac{\partial C}{\partial t}&=\frac1r\frac{\partial}{\partial r}\left(rD(C,T)\frac{\partial C}{\partial r}\right),\quad r\in[0,R]\\
    \rho(C)c_p(C)\frac{\partial T}{\partial t}&=\frac1r\frac{\partial}{\partial r}\left(rk(C)\frac{\partial T}{\partial r}\right)\\
    \text{边界：}\quad -D\left.\frac{\partial C}{\partial r}\right|_R&=k_m(C|_R-C_a(t)),\\
    -k\left.\frac{\partial T}{\partial r}\right|_R&=h(T|_R-T_a(t)),\quad \left.\frac{\partial}{\partial r}\right|_0=0
  \end{aligned}`)+
    '<p>考虑到长径比 12.5 ≫ 1，轴向温度梯度相比径向可忽略（端面贡献约 4%），本文将三维问题简化为径向一维柱坐标模型。离散时中心胞元取四分之一圆（体积 dr²/8），表面半胞元的净通量为内部扩散补给减去表面对流传质，两类胞元的守恒形式保证全程质量/能量闭合……</p>'+
    '<div class="note">论文可继续在平台上与 AI 交互修改：改摘要、补灵敏度、调排版、加图表说明都可以。</div>'+
    '</div></div></div>'+
    '<div class="card"><div class="card-b"><div class="dl-row" style="margin-top:0">'+
      '<button class="dl" onclick="toast(\'论文分享链接已复制\')">复制分享链接</button>'+
    '</div></div></div>';
}

/* 成果导航：论文初稿 / 支撑材料 */
export function dlvNavHTML(cur,setter){
  var sup=(cur!=='paper');
  return '<div class="mini-tabs">'+
    '<button class="mini-tab'+(cur==='paper'?' on':'')+'" onclick="'+setter+'\'paper\')">论文初稿</button>'+
    '<button class="mini-tab'+(sup?' on':'')+'" onclick="'+setter+'\'code\')">支撑材料</button>'+
  '</div>';
}

export function dlvHTML(cur,setter){
  return dlvNavHTML(cur,setter)+(cur==='paper'?paperDeliverHTML():supportEmptyHTML());
}

export let dlvTab ='paper';

export function setDlvTab(t){
  dlvTab=t;
  var w=$('dlv-wrap');
  if(w) w.innerHTML=dlvHTML(t,'setDlvTab(');
}

function downloadResultBlob(blob,name){
  saveAs(blob,name);
}

function resultPaperElement(){
  var root=document.querySelector('#unified-result-content .doc, #unified-result-content .result-source');
  return root as HTMLElement|null;
}

export function downloadPaperPdf(){
  var root=resultPaperElement();
  if(!root){toast('暂无论文初稿可下载');return;}
  html2pdf().set({margin:10,filename:(state.detailId||'case')+'_论文初稿.pdf',image:{type:'jpeg',quality:.96},html2canvas:{scale:1.5,useCORS:true},jsPDF:{unit:'mm',format:'a4',orientation:'portrait'}}).from(root).save();
}

/* 最小可用的 .docx 生成器（替代 html-docx-js，2026-10-19）
   只做一件事：把论文初稿的 HTML 文本按段落塞进 WordprocessingML。
   产物是标准 docx 包（[Content_Types].xml + _rels/.rels + word/document.xml），Word/WPS 都能打开。 */
async function htmlToDocxBlob(html){
  var text=String(html||'')
    .replace(/^[\s\S]*?<body[^>]*>/i,'')
    .replace(/<\/body>[\s\S]*$/i,'')
    .replace(/<br\s*\/?>/gi,'\n')
    .replace(/<\/(h1|h2|h3|h4|p|div|li|tr)>/gi,'\n')
    .replace(/<[^>]+>/g,'')
    .replace(/&nbsp;/g,' ')
    .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");
  var esc=function(s){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');};
  var paras=text.split(/\n+/).map(function(t){return t.replace(/\s+$/,'');}).filter(function(t){return t.replace(/\s/g,'')!=='';});
  var xml=paras.map(function(t){
    return '<w:p><w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="Microsoft YaHei"/><w:sz w:val="21"/></w:rPr></w:pPr>'+
           '<w:r><w:t xml:space="preserve">'+esc(t)+'</w:t></w:r></w:p>';
  }).join('');
  var zip=new JSZip();
  zip.file('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
    '<Default Extension="xml" ContentType="application/xml"/>'+
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'+
    '</Types>');
  zip.folder('_rels').file('.rels','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'+
    '</Relationships>');
  zip.folder('word').file('document.xml','<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+xml+
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'+
    '</w:body></w:document>');
  return await zip.generateAsync({type:'blob'});
}

export function downloadPaperWord(){
  var root=resultPaperElement();
  if(!root){toast('暂无论文初稿可下载');return;}
  var html='<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:Arial,"Microsoft YaHei",sans-serif;line-height:1.7}h2{text-align:center}h3{margin-top:24px}.formula{font-family:monospace;white-space:pre-wrap}</style></head><body>'+root.innerHTML+'</body></html>';
  htmlToDocxBlob(html).then(function(blob){
    downloadResultBlob(blob,(state.detailId||'case')+'_论文初稿.docx');
  }).catch(function(){toast('Word 导出失败，请稍后重试');});
}

export async function downloadSupportZip(){
  /* 列表瘦身后成果清单只在详情里；缓存没有就按需拉一次（用户可能直接进入下载）。 */
  var detail=caseDetail(state.detailId)||await ensureCaseDetail(state.detailId).catch(function(){ return null; });
  if(detail&&!detail.resultFilesJson&&detail.hasResult){
    await ensureCaseSection(state.detailId,'result').catch(function(){ return null; });
    detail=caseDetail(state.detailId)||detail;
  }
  var saved=caseResultEntries(detail).filter(function(file){return (file.category!=='paper'||file.supportGroup);});
  if(!saved.length){toast('暂无支撑材料可下载');return;}
  try {
    downloadResultBlob(await supportArchive(saved),(state.detailId||'case')+'_支撑材料.zip');
  } catch(error) {
    toast(error instanceof Error?error.message:'支撑材料打包失败，请重试');
  }
}

function downloadIcon(){return '<svg class="result-download-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>';}

/* ================= 案例成果（2026-10-23 分类化） =================
   后端把成果拆成 4 类：paper / table / code / image，条目形如
   {name, category, kind:'text'|'binary', url, size, text?}。
   渲染口径：能在线看的就内嵌（PDF / 图片 / HTML / CSV），docx、xlsx 给下载。 */
var CASE_RESULT_BINARY_EXT=['pdf','docx','xlsx','xls','png','jpg','jpeg','webp','gif','svg'];

var CASE_RESULT_IMAGE_EXT=['png','jpg','jpeg','webp','gif','svg'];

var CASE_RESULT_TEXT_EXT=['md','markdown','txt','py','m','r','jl','js','ts','jsx','tsx','json','tex','bib','yaml','yml','toml','ini','cfg','log','sql','sh','bat','ps1','c','cc','cpp','h','hpp','java','go','rs','css','scss','xml','ipynb'];

function caseResultExt(name){
  var m=/\.([a-z0-9]+)\s*$/i.exec(String(name||''));
  return m?m[1].toLowerCase():'';
}

function caseResultEntries(managed){
  if(!managed||!managed.resultFilesJson) return [];
  try{
    var parsed=JSON.parse(managed.resultFilesJson);
    if(!Array.isArray(parsed)) return [];
    return parsed.filter(function(file){return file&&file.name;}).map(function(file){
      var ext=caseResultExt(file.name);
      return {
        name:String(file.name),
        category:String(file.category||'paper'),
        supportGroup:file.supportGroup,
        kind:String(file.kind||(CASE_RESULT_BINARY_EXT.indexOf(ext)>=0?'binary':'text')),
        url:String(file.url||(file.path?'/case-files/'+file.path:'')),
        text:typeof file.text==='string'?file.text:'',
        size:Number(file.size||0),
        mime:String(file.mime||''),
        ext:ext
      };
    });
  }catch(e){ return []; }
}

function caseResultSize(bytes){
  if(!bytes) return '';
  return bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':(bytes/1024).toFixed(0)+' KB';
}

function caseResultDownloadCard(file){
  /* 落盘名 ASCII 化过（中文名 → result.pdf），下载文件名用展示名兜回来 */
  var meta=[file.fromAttachment?'案例附件':''].concat(file.size?[caseResultSize(file.size)]:[]).filter(Boolean).join(' · ');
  return '<div class="result-file-row"><div class="info"><b>'+esc(file.name)+'</b>'+(meta?'<span>'+meta+'</span>':'')+'</div>'+
    '<a class="result-action" href="'+esc(file.url)+'" download="'+esc(file.name)+'" target="_blank" rel="noopener">'+downloadIcon()+'下载</a></div>';
}

function caseResultInfoRow(file){
  var meta=[file.fromAttachment?'案例附件':''].concat(file.size?[caseResultSize(file.size)]:[]).filter(Boolean).join(' · ');
  return '<div class="result-file-row"><div class="info"><b>'+esc(file.name)+'</b>'+(meta?'<span>'+meta+'</span>':'')+'</div></div>';
}

function caseResultOpenLink(file){
  return file.url?'<a class="result-action" href="'+esc(file.url)+'" target="_blank" rel="noopener">'+downloadIcon()+'新窗口打开</a>':'';
}

/* ── 赛题数据（2026-10-23）──────────────────────────────────────────────
   数据文件走成果通道的第 5 类（category='data'），落盘在 <protoId>/result/data/。
   以前案例只有论文和代码，读者拿到代码却没有任何输入文件，跑不起来；
   这里把数据单独立一张卡放在代码面板最上面 —— 先下数据，再跑代码。 */

/* 这一次渲染出来的数据文件（{name,url,size}）。和 detail/index.ts 的 CASE_CODE_FILES 同理：
   URL 不进 inline onclick，按钮只负责触发，数据从这张表取。
   「在沙箱上运行」也读它 —— 数据清单要跟着代码一起交给沙箱。 */
export let CASE_DATA_FILES = [];

/**
 * 输入清单 = 赛题数据（成果的 data 类）+ 题目附件（提交案例时上传的）。
 *
 * 2026-10-28：以前只认前者，于是后台上传的附件虽然能下载，却从来没被装进沙箱 data/，
 * 代码 `pd.read_excel("data/附件1.xlsx")` 直接 FileNotFoundError。
 * 两边的字段在库里完全不同（resultFilesJson / attachmentFilesJson），统一到 caseInputFiles 里解析。
 */
function caseDataEntries(managed){
  return caseInputFiles(managed).map(function(file){
    var ext=caseResultExt(file.name);
    return {
      name:file.name,
      category:'data',
      kind:CASE_RESULT_BINARY_EXT.indexOf(ext)>=0?'binary':'text',
      url:file.url,
      text:'',
      size:file.size,
      mime:'',
      ext:ext,
      fromAttachment:file.origin==='attachment'
    };
  });
}

export function renderCaseDataCard(managed){
  var files=caseDataEntries(managed);
  CASE_DATA_FILES=files;
  if(!files.length) return '';
  var total=files.reduce(function(sum,file){ return sum+(file.size||0); },0);
  /* 默认折叠（2026-10-28）：数据文件常有五六个，整卡摊开会把下面的代码压到屏幕外。
     标题栏常驻（文件数 + 总体积 + 全部下载），点一下展开；三角指示与过渡在 scss 里，
     展开高度由 toggleCaseData 精确设置。 */
  return '<div class="card case-data-card"><div class="card-h cd-head" role="button" tabindex="0" aria-expanded="false"'+
    ' title="点一下展开/收起赛题数据" onclick="toggleCaseData(this)"'+
    ' onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();toggleCaseData(this)}">'+
    '<h3>赛题数据</h3><div class="grow"></div>'+
    '<span class="file-state">'+files.length+' 个文件'+(total?' · '+caseResultSize(total):'')+'</span></div>'+
    '<div class="case-data-body"><div class="card-b"><p class="case-data-tip">运行下方代码时按相对路径 <code>data/</code> 读取这些输入文件（在沙箱中运行会自动加载）。</p>'+
    files.map(caseResultInfoRow).join('')+'</div></div></div>';
}

/**
 * 赛题数据卡片展开 / 收起（标题栏 onclick 走这里，函数必须登记到 core.ts 的全局白名单）。
 *
 * 为什么用 JS 写 max-height 而不是纯 CSS：文件条数是变的，固定上限（比如 2000px）
 * 在窄屏换行、或数据文件很多时会把最后几条裁掉。这里展开先设成内容实际高度，
 * 过渡结束再置 none —— 之后窗口缩放、内容变高都不会截断。
 */
export function toggleCaseData(head){
  var card=head&&head.closest?head.closest('.case-data-card'):null;
  if(!card) return;
  var body=card.querySelector('.case-data-body');
  var open=!card.classList.contains('is-open');
  card.classList.toggle('is-open',open);
  if(head.setAttribute) head.setAttribute('aria-expanded',open?'true':'false');
  if(!body) return;
  if(open){
    body.style.maxHeight=body.scrollHeight+'px';
    body.addEventListener('transitionend',function done(event){
      if(event.propertyName!=='max-height') return;
      body.removeEventListener('transitionend',done);
      /* 过渡没走完又点了收起：别把 none 盖回去，否则收不动 */
      if(card.classList.contains('is-open')) body.style.maxHeight='none';
    });
  }else{
    /* 从 none 回到具体像素才能过渡 */
    body.style.maxHeight=body.scrollHeight+'px';
    void body.offsetHeight;
    body.style.maxHeight='0px';
  }
}

/** 全部数据打成一个 zip —— 逐个点太慢，赛题附件常有五六个 */
export async function downloadCaseDataZip(btn){
  if(!CASE_DATA_FILES.length){ toast('这个案例还没有数据文件'); return; }
  var old=btn?btn.textContent:'';
  if(btn){ btn.textContent='打包中…'; btn.disabled=true; }
  try{
    var zip=new JSZip();
    for(var i=0;i<CASE_DATA_FILES.length;i++){
      var file=CASE_DATA_FILES[i];
      if(!file.url) continue;
      var res=await fetch(file.url);
      if(!res.ok) throw new Error(file.name+' 读取失败（HTTP '+res.status+'）');
      zip.file(file.name, await res.blob());
    }
    saveAs(await zip.generateAsync({type:'blob'}), '赛题数据.zip');
    toast('已打包 '+CASE_DATA_FILES.length+' 个数据文件');
  }catch(e){
    toast('打包失败：'+(e&&e.message?e.message:'未知错误'));
  }finally{
    if(btn){ btn.textContent=old; btn.disabled=false; }
  }
}

function caseResultCard(file,body,stateText){
  return '<div class="card result-file-card"><div class="card-h"><h3>'+esc(file.name)+'</h3><div class="grow"></div><span class="file-state">'+esc(stateText)+'</span></div>'+
    '<div class="card-b">'+body+'</div></div>';
}

function caseResultFileHTML(file,allowDownload=false){
  var ext=file.ext,url=file.url,text=file.text||'';
  if(!url&&!text) return '';
  if(ext==='pdf'&&url){
    return caseResultCard(file,
      '<case-pdf-reader src="'+esc(url)+'" file-name="'+esc(file.name)+'"'+(allowDownload?'':' no-download')+'></case-pdf-reader>','PDF · 在线阅读');
  }
  if(ext==='svg'&&/\.bin(?:\?|$)/i.test(url)){
    return caseResultCard(file,allowDownload?caseResultDownloadCard(file):caseResultInfoRow(file),allowDownload?'SVG · 下载原件':'SVG · 暂不支持在线预览');
  }
  if(CASE_RESULT_IMAGE_EXT.indexOf(ext)>=0&&url){
    return caseResultCard(file,
      '<div style="text-align:center"><img src="'+esc(url)+'" alt="'+esc(file.name)+'" loading="lazy" decoding="async" style="max-width:100%;height:auto;border-radius:10px;border:1px solid #e2eeed" /></div>'+
      (allowDownload?'<div style="margin-top:10px;text-align:center">'+caseResultOpenLink(file)+'</div>':''),'图片 · 直接预览');
  }
  if(ext==='csv'||ext==='tsv'){
    var delim=ext==='tsv'?'\t':',';
    if(url){
      return caseResultCard(file,'<div class="case-csv" data-case-csv="'+esc(url)+'" data-case-delim="'+(ext==='tsv'?'tab':',')+'">正在载入表格…</div>'+
        (allowDownload?caseResultDownloadCard(file):''),'表格 · 在线预览');
    }
    if(text){
      return caseResultCard(file,csvToTableHTML(text,delim)+(allowDownload?caseResultDownloadCard(file):''),'表格 · 在线预览');
    }
  }
  if(ext==='xlsx'&&url){
    return caseResultCard(file,'<div class="case-xlsx" data-case-xlsx="'+esc(url)+'">正在载入表格…</div>'+
      (allowDownload?caseResultDownloadCard(file):''),'表格 · 在线预览');
  }
  if(ext==='docx'&&url){
    return caseResultCard(file,'<div class="case-docx" data-case-docx="'+esc(url)+'">正在载入文档…</div>'+
      (allowDownload?caseResultDownloadCard(file):''),'文档 · 在线预览');
  }
  if(ext==='xls'){
    return caseResultCard(file,
      '<p class="side-note" style="margin:0 0 10px">旧版 .xls 二进制表格暂不支持在线预览，请下载后查看。</p>'+
      (allowDownload?caseResultDownloadCard(file):caseResultInfoRow(file)),
      allowDownload?'需下载后查看':'暂不支持在线预览');
  }
  if(ext==='docx'||ext==='xlsx'){
    return caseResultCard(file,allowDownload?caseResultDownloadCard(file):caseResultInfoRow(file),allowDownload?'需下载后查看':'暂不支持在线预览');
  }
  if(text){
    var sandbox=caseResultFrameSandbox(text,file.name);
    if(sandbox!==null){
      return caseResultCard(file,'<iframe title="'+esc(file.name)+'" loading="lazy" style="display:block;width:100%;height:760px;border:1px solid #d9e8e7;border-radius:10px;background:#fff" sandbox="'+sandbox+'" referrerpolicy="no-referrer" srcdoc="'+esc(caseDocumentFrameHtml(text))+'"></iframe>'+
        (allowDownload&&url&&!sandbox?'<div style="margin-top:10px">'+caseResultOpenLink(file)+'</div>':''),'HTML · 直接预览');
    }
    var body=renderCaseDocument(text,file.name);
    return caseResultCard(file,'<div class="doc case-document">'+body.innerHTML+'</div>'+
      (allowDownload&&url?'<div style="margin-top:10px">'+caseResultOpenLink(file)+'</div>':''),'文档 · 直接预览');
  }
  if(url&&(ext==='html'||ext==='htm')){
    return caseResultCard(file,'<iframe title="'+esc(file.name)+'" loading="lazy" style="display:block;width:100%;height:760px;border:1px solid #d9e8e7;border-radius:10px;background:#fff" sandbox="allow-scripts" src="'+esc(url)+'"></iframe>','HTML · 直接预览');
  }
  if(url&&CASE_RESULT_TEXT_EXT.indexOf(ext)>=0){
    return caseResultCard(file,'<div class="case-text-preview" data-case-text="'+esc(url)+'" data-case-name="'+esc(file.name)+'">正在载入内容…</div>'+
      (allowDownload?caseResultDownloadCard(file):''),'文本 · 在线预览');
  }
  if(url&&ext==='pdf'){
    return caseResultCard(file,allowDownload?caseResultDownloadCard(file):caseResultInfoRow(file),allowDownload?'需下载后查看':'暂不支持在线预览');
  }
  return caseResultCard(file,allowDownload?caseResultDownloadCard(file):caseResultInfoRow(file),allowDownload?'需下载后查看':'暂不支持在线预览');
}

var CASE_SUPPORT_FILES=[];
var supportPreviewCleanups=new Map();

function caseResultGroupHTML(files,label){
  if(!files.length) return '';
  return '<h3 class="case-support-heading">'+esc(label)+' · '+files.length+' 个文件</h3>'+files.map(function(file){
    var index=CASE_SUPPORT_FILES.push(file)-1;
    return '<details class="case-support-file" data-case-support="'+index+'"><summary>'+
      '<span class="case-support-name">'+esc(file.name)+'</span>'+
      '<span class="case-support-meta">'+esc([file.ext.toUpperCase(),caseResultSize(file.size)].filter(Boolean).join(' · '))+'</span>'+
      '<span class="case-support-toggle"><span class="when-closed">展开查看</span><span class="when-open">收起</span></span>'+
      '<svg class="case-support-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>'+
      '</summary><div class="case-support-preview"></div></details>';
  }).join('');
}

export function cleanupSupportPreviews(){
  supportPreviewCleanups.forEach(function(cleanup){
    try{ cleanup(); }catch(e){}
  });
  supportPreviewCleanups.clear();
}

function isAbortError(err){
  return Boolean(err&&err.name==='AbortError');
}

function decodeTextBytes(bytes){
  try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
  catch { return new TextDecoder('gb18030').decode(bytes); }
}

function sheetRowsToTableHTML(rows,emptyText){
  if(!rows||!rows.length) return '<div class="result-empty">'+esc(emptyText||'表格为空')+'</div>';
  var colCount=rows.reduce(function(max,r){return Math.max(max,r?r.length:0);},0);
  if(!colCount) return '<div class="result-empty">'+esc(emptyText||'表格为空')+'</div>';
  var head=rows[0]||[];
  var body=rows.slice(1);
  var headCells=[];
  for(var c=0;c<colCount;c++) headCells.push('<th>'+esc(head[c]||'')+'</th>');
  return '<div class="case-sheet-wrap"><table class="dtable"><thead><tr>'+headCells.join('')+'</tr></thead><tbody>'+
    body.map(function(r){
      var cells=[];
      for(var i=0;i<colCount;i++) cells.push('<td>'+esc((r&&r[i])||'')+'</td>');
      return '<tr>'+cells.join('')+'</tr>';
    }).join('')+
    '</tbody></table></div>';
}

/* CSV/TSV 在线预览：静态资源是同源的，直接取文本换成表格。 */
function parseCsvRows(text,delim=','){
  var rows=[],row=[],cell='',quoted=false;
  var source=String(text||'').replace(/^\uFEFF/,'');
  for(var i=0;i<source.length;i++){
    var ch=source.charAt(i);
    if(quoted){
      if(ch==='"'){
        if(source.charAt(i+1)==='"'){cell+='"';i++;}else{quoted=false;}
      }else{cell+=ch;}
      continue;
    }
    if(ch==='"'){quoted=true;continue;}
    if(ch===delim){row.push(cell);cell='';continue;}
    if(ch==='\n'){row.push(cell);rows.push(row);row=[];cell='';continue;}
    if(ch==='\r'){continue;}
    cell+=ch;
  }
  if(cell.length||row.length){row.push(cell);rows.push(row);}
  return rows.filter(function(r){return r.length&&r.some(function(c){return String(c).trim()!=='';});});
}

function csvToTableHTML(text,delim=','){
  var rows=parseCsvRows(String(text||''),delim);
  if(!rows.length) return '<div class="result-empty">表格为空</div>';
  var body=rows.slice(0,501);
  return sheetRowsToTableHTML(body,'表格为空')+
    (rows.length>501?'<p class="side-note" style="margin:10px 4px">仅展示前 500 行，完整数据请下载原文件。</p>':'');
}

function loadCsvNode(node: HTMLElement,signal?: AbortSignal){
  if(node.dataset.loaded) return;
  node.dataset.loaded='1';
  var url=node.getAttribute('data-case-csv')||'';
  var delim=node.getAttribute('data-case-delim')==='tab'?'\t':',';
  fetch(url,signal?{signal}:undefined).then(function(res){
    if(!res.ok) throw new Error('HTTP '+res.status);
    return res.arrayBuffer().then(decodeTextBytes);
  }).then(function(text){
    if((signal&&signal.aborted)||node.isConnected===false) return;
    node.innerHTML=csvToTableHTML(text,delim);
  }).catch(function(e){
    if(isAbortError(e)||(signal&&signal.aborted)||node.isConnected===false) return;
    node.innerHTML='<div class="result-empty">表格载入失败：'+esc(e&&e.message?e.message:'未知错误')+'</div>';
  });
}

function loadXlsxNode(node: HTMLElement,signal?: AbortSignal,registerCleanup?: (fn: ()=>void)=>void){
  if(node.dataset.loaded) return;
  node.dataset.loaded='1';
  var url=node.getAttribute('data-case-xlsx')||'';
  var sheetsRef=null;
  var cleanupSheet=function(){
    sheetsRef=null;
    node.innerHTML='';
  };
  if(registerCleanup) registerCleanup(cleanupSheet);
  Promise.all([
    fetch(url,signal?{signal}:undefined).then(function(res){
      if(!res.ok) throw new Error('HTTP '+res.status);
      return res.arrayBuffer();
    }),
    import('@/utils/sandbox/sheetPreview'),
  ]).then(function(res){
    if((signal&&signal.aborted)||node.isConnected===false) return;
    return res[1].readXlsxPreview(new Uint8Array(res[0]));
  }).then(function(preview){
    if(!preview||(signal&&signal.aborted)||node.isConnected===false) return;
    sheetsRef=preview.sheets;
    if(!sheetsRef.length){
      node.innerHTML='<div class="result-empty">表格为空</div>';
      return;
    }
    var tabsHtml=sheetsRef.length>1
      ? '<div class="case-sheet-tabs" role="tablist">'+sheetsRef.map(function(s,idx){
          return '<button type="button" class="case-sheet-tab'+(idx===0?' is-active':'')+'" role="tab" aria-selected="'+(idx===0?'true':'false')+'" data-sheet-idx="'+idx+'">'+esc(s.name)+'</button>';
        }).join('')+'</div>'
      : '';
    var truncNote=preview.truncated
      ? '<p class="side-note" style="margin:10px 4px 0">表格较大，仅预览前 300 行 / 40 列 / 3 个工作表，完整数据请下载原文件。</p>'
      : '';
    node.innerHTML=tabsHtml+'<div class="case-sheet-body">'+sheetRowsToTableHTML(sheetsRef[0].rows,'工作表为空')+'</div>'+truncNote;
    if(sheetsRef.length>1&&typeof node.addEventListener==='function'){
      var tabsEl=node.querySelector('.case-sheet-tabs');
      var bodyEl=node.querySelector('.case-sheet-body');
      if(tabsEl&&bodyEl){
        var onTabClick=function(event){
          var btn=event.target&&event.target.closest?event.target.closest('[data-sheet-idx]'):null;
          if(!btn||!sheetsRef) return;
          var idx=Number(btn.getAttribute('data-sheet-idx'));
          var sheet=sheetsRef[idx];
          if(!sheet) return;
          tabsEl.querySelectorAll('[data-sheet-idx]').forEach(function(item){
            var active=item===btn;
            item.classList.toggle('is-active',active);
            item.setAttribute('aria-selected',active?'true':'false');
          });
          bodyEl.innerHTML=sheetRowsToTableHTML(sheet.rows,'工作表为空');
        };
        tabsEl.addEventListener('click',onTabClick);
        if(registerCleanup) registerCleanup(function(){
          tabsEl.removeEventListener('click',onTabClick);
        });
      }
    }
  }).catch(function(e){
    if(isAbortError(e)||(signal&&signal.aborted)||node.isConnected===false) return;
    node.innerHTML='<div class="result-empty">该表格暂无法在线预览，请下载后查看。</div>';
  });
}

function loadDocxNode(node: HTMLElement,signal?: AbortSignal){
  if(node.dataset.loaded) return;
  node.dataset.loaded='1';
  var url=node.getAttribute('data-case-docx')||'';
  Promise.all([
    fetch(url,signal?{signal}:undefined).then(function(res){
      if(!res.ok) throw new Error('HTTP '+res.status);
      return res.blob();
    }),
    import('@/utils/savedArchivePreview'),
  ]).then(function(res){
    if((signal&&signal.aborted)||node.isConnected===false) return;
    return res[1].savedWordBody(res[0]);
  }).then(function(bodyHtml){
    if(typeof bodyHtml!=='string'||(signal&&signal.aborted)||node.isConnected===false) return;
    if(!bodyHtml.trim()){
      node.innerHTML='<div class="result-empty">文档正文为空</div>';
      return;
    }
    node.innerHTML='<div class="doc case-document">'+bodyHtml+'</div>'+
      '<p class="side-note" style="margin:10px 4px 0">Word 正文预览，完整版式请下载原文件。</p>';
  }).catch(function(e){
    if(isAbortError(e)||(signal&&signal.aborted)||node.isConnected===false) return;
    node.innerHTML='<div class="result-empty">文档暂无法在线预览，请下载后查看。</div>';
  });
}

function loadTextNode(node: HTMLElement,signal?: AbortSignal){
  if(node.dataset.loaded) return;
  node.dataset.loaded='1';
  var url=node.getAttribute('data-case-text')||'';
  var name=node.getAttribute('data-case-name')||'';
  fetch(url,signal?{signal}:undefined).then(function(res){
    if(!res.ok) throw new Error('HTTP '+res.status);
    return res.arrayBuffer().then(decodeTextBytes);
  }).then(function(content){
    if((signal&&signal.aborted)||node.isConnected===false) return;
    if(/\.(?:md|markdown)$/i.test(name)){
      var docBody=renderCaseDocument(content,name);
      node.innerHTML='<div class="doc case-document">'+docBody.innerHTML+'</div>';
      return;
    }
    var MAX_CHARS=200000;
    var truncated=content.length>MAX_CHARS;
    var shown=truncated?content.slice(0,MAX_CHARS):content;
    node.innerHTML='<pre class="case-text-pre">'+esc(shown)+'</pre>'+
      (truncated?'<p class="side-note" style="margin:10px 4px 0">文件内容较长，仅预览前 200,000 个字符，完整内容请下载原文件。</p>':'');
  }).catch(function(e){
    if(isAbortError(e)||(signal&&signal.aborted)||node.isConnected===false) return;
    node.innerHTML='<div class="result-empty">内容载入失败：'+esc(e&&e.message?e.message:'未知错误')+'</div>';
  });
}

export function wireResultFiles(root=document,options={}){
  if(!root||typeof root.querySelector!=='function'||typeof root.querySelectorAll!=='function') return;
  var opts=options||{};
  if(root.querySelector('case-pdf-reader')){
    void import('./casePdfReader').then(function(reader){reader.registerCasePdfReader();});
  }
  root.querySelectorAll('[data-case-support]').forEach(function(details){
    if(details.dataset.wired) return;
    details.dataset.wired='1';
    var file=CASE_SUPPORT_FILES[Number(details.dataset.caseSupport)];
    details.addEventListener('toggle',function(){
      var existingCleanup=supportPreviewCleanups.get(details);
      if(!details.open){
        if(existingCleanup){
          existingCleanup();
          supportPreviewCleanups.delete(details);
        }
        var closedPreview=details.querySelector('.case-support-preview');
        if(closedPreview) closedPreview.innerHTML='';
        if(details.dataset) delete details.dataset.previewLoaded;
        return;
      }
      if(details.dataset.previewLoaded) return;
      if(existingCleanup){
        existingCleanup();
        supportPreviewCleanups.delete(details);
      }
      var controller=typeof AbortController!=='undefined'?new AbortController():null;
      var extraCleanups=[];
      supportPreviewCleanups.set(details,function(){
        if(controller) controller.abort();
        while(extraCleanups.length){
          var fn=extraCleanups.pop();
          try{ fn(); }catch(e){}
        }
        var pv=details.querySelector('.case-support-preview');
        if(pv) pv.innerHTML='';
        if(details.dataset) delete details.dataset.previewLoaded;
      });
      // 不能预先把 iframe/img 放进折叠区，隐藏元素仍可能请求资源。
      var preview=details.querySelector('.case-support-preview');
      preview.innerHTML=caseResultFileHTML(file,true);
      details.dataset.previewLoaded='1';
      wireResultFiles(preview,{
        eager:true,
        signal:controller?controller.signal:undefined,
        registerCleanup:function(fn){ extraCleanups.push(fn); }
      });
    });
  });

  var lazyTargets=[];
  var collect=function(selector,kind){
    var list=root.querySelectorAll(selector);
    if(!list||!list.length) return;
    Array.prototype.forEach.call(list,function(node:HTMLElement){
      lazyTargets.push({node:node,kind:kind});
    });
  };
  collect('[data-case-csv]','csv');
  collect('[data-case-xlsx]','xlsx');
  collect('[data-case-docx]','docx');
  collect('[data-case-text]','text');
  if(!lazyTargets.length) return;

  var triggerLoad=function(item){
    if(opts.signal&&opts.signal.aborted) return;
    if(item.kind==='csv') loadCsvNode(item.node,opts.signal);
    else if(item.kind==='xlsx') loadXlsxNode(item.node,opts.signal,opts.registerCleanup);
    else if(item.kind==='docx') loadDocxNode(item.node,opts.signal);
    else if(item.kind==='text') loadTextNode(item.node,opts.signal);
  };

  if(!opts.eager&&typeof IntersectionObserver!=='undefined'){
    var pending=[];
    var kindByNode=new WeakMap();
    lazyTargets.forEach(function(item){
      var node=item.node;
      if(node.dataset.loaded||node.dataset.lazyObserved) return;
      node.dataset.lazyObserved='1';
      kindByNode.set(node,item);
      pending.push(node);
    });
    if(pending.length){
      var lazyObserver=new IntersectionObserver(function(entries){
        entries.forEach(function(entry){
          if(!entry.isIntersecting) return;
          lazyObserver.unobserve(entry.target);
          var item=kindByNode.get(entry.target);
          if(item) triggerLoad(item);
        });
      },{rootMargin:'400px 0px'});
      pending.forEach(function(node){ lazyObserver.observe(node); });
      if(opts.signal){
        opts.signal.addEventListener('abort',function(){
          lazyObserver.disconnect();
        },{once:true});
      }
    }
    return;
  }
  lazyTargets.forEach(triggerLoad);
}

export function renderUnifiedResultPanel(p,managed){
  cleanupSupportPreviews();
  CASE_SUPPORT_FILES=[];
  var entries=caseResultEntries(managed);
  var paperFiles=entries.filter(function(file){return (file.category==='paper'&&!file.supportGroup);});
  var supportFiles=entries.filter(function(file){return (file.category!=='paper'||file.supportGroup);});
  var legacyPaper=managed?.resultHtml ? {
    name: managed.resultFileName || '成果.html',
    text: managed.resultHtml,
    ext: caseResultExt(managed.resultFileName || '成果.html'),
  } : null;
  var builtIn=!managed&&(state.detailId==='p1'||state.detailId==='p3'||state.detailId==='p5');

  var paper=dlvTab!=='paper'?'':paperFiles.length
    ? paperFiles.map(function(file){return caseResultFileHTML(file,false);}).join('')
    : (builtIn ? paperDeliverHTML() : (legacyPaper ? caseResultFileHTML(legacyPaper,false) : '<div class="result-empty">暂无论文初稿</div>'));

  var support=dlvTab==='paper'?'':supportFiles.length
    ? CASE_SUPPORT_GROUPS.map(function(group){return caseResultGroupHTML(supportFiles.filter(function(file){return supportGroupOf(file)===group.key;}),group.label);}).join('')
    : supportEmptyHTML();

  var actions=dlvTab==='paper'
    ? (paperFiles.length
        ? '<div class="result-actions"><span class="result-hint">论文文件 '+paperFiles.length+' 个</span></div>'
        : '')
    : (supportFiles.length
        ? '<div class="result-actions"><span class="result-hint">支撑材料 '+supportFiles.length+' 个文件</span><button type="button" class="result-action result-action-primary" onclick="downloadSupportZip()">'+downloadIcon()+'打包下载支撑材料</button></div>'
        : '<div class="result-actions"><span class="result-hint">暂无支撑材料</span></div>');
  return '<div class="result-shell"><div class="result-tabs" role="tablist">'+
    '<button type="button" class="result-tab'+(dlvTab==='paper'?' is-active':'')+'" role="tab" aria-selected="'+(dlvTab==='paper'?'true':'false')+'" onclick="setUnifiedResultTab(\'paper\')">论文初稿</button>'+
    '<button type="button" class="result-tab'+(dlvTab!=='paper'?' is-active':'')+'" role="tab" aria-selected="'+(dlvTab!=='paper'?'true':'false')+'" onclick="setUnifiedResultTab(\'support\')">支撑材料</button></div>'+
    '<div class="result-content" id="unified-result-content">'+(actions?'<div class="result-content-toolbar">'+actions+'</div>':'')+(dlvTab==='paper'?paper:support)+'</div></div>';
}

export function setUnifiedResultTab(tab){
  dlvTab=tab;
  var panel=$('panel-result');
  var p=PROBLEMS.filter(function(x){return x.id===state.detailId})[0]||{id:state.detailId,title:'',tag:'',cat:''};
  panel.innerHTML=renderUnifiedResultPanel(p,caseDetail(state.detailId));
  wireResultFiles();
}

export function renderResultPanel(p){
  return renderUnifiedResultPanel(p,null);
  if(state.detailId==='p1') return '<div class="kpis">'+
      '<div class="kpi"><div class="k">问题一 · 1800 s 表面温度</div><div class="v">36.59</div><div class="d">°C · 中心 33.42，预热平衡</div></div>'+
      '<div class="kpi"><div class="k">问题二 · 3 h 表面水分</div><div class="v">1.01</div><div class="d">kg/kg · 中心 2.19，全过程</div></div>'+
      '<div class="kpi"><div class="k">问题三 · 烘干时长</div><div class="v">16.87</div><div class="d">h · 固定半径，Cmax=0.15</div></div>'+
      '<div class="kpi"><div class="k">问题四 · 烘干时长</div><div class="v">21.49</div><div class="d">h · 动边界，R 收缩至 1.21 cm</div></div>'+
    '</div>'+
    '<h3 style="font-size:15px;margin:6px 0 12px">成果 · 论文初稿与支撑材料</h3>'+
    '<div id="dlv-wrap">'+dlvHTML(dlvTab,'setDlvTab(')+'</div>'+
    '<div style="height:16px"></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>四问结果对照</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'导出为演示功能\')">导出 Excel</button></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>问题</th><th>建模要点</th><th>核心方法</th><th>关键参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','预热平衡 0-1800 s · 常物性','径向一维 FV · Robin 边界','h=25, km=8e-7, D=7e-9·e^(−0.89C)','表面温度 36.59°C · 表面水分 1.312'],
       ['问题二','全过程 2-3 天 · 变物性','FV + 附录3 经验公式','D=2.4e-3·e^(−0.45C)·e^(−3850/T)','3h 中心 2.19 / 表面 1.01 kg/kg'],
       ['问题三','各处水分 &lt;0.15 判据','Cmax(t) 阈值搜索','阈值 0.15 kg/kg','烘干时长 16.87 h'],
       ['问题四','动边界 · 半径收缩','Landau 坐标 FV + 对流项','附件2 R: 2→1.198 cm · 附录4','烘干时长 21.49 h · R 终 1.207 cm']].map(function(r){
        return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td></tr>';
      }).join('')+
      '</tbody></table></div></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>表5 · 药材烘干过程的水分浓度（问题三，固定半径）</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>时间/h</th><th>0 cm</th><th>0.5 cm</th><th>1 cm</th><th>1.5 cm</th><th>2 cm（表面）</th></tr></thead><tbody>'+
      [['6','1.1591','1.1146','0.9938','0.8252','0.6384'],
       ['12','0.3423','0.3343','0.3112','0.2756','0.2309'],
       ['16.87（结束）','0.1500','0.1475','0.1402','0.1287','0.1139']].map(function(r){
        return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td><td>'+r[5]+'</td></tr>';
      }).join('')+
      '</tbody></table></div>'+
      '<p class="side-note" style="margin:12px 20px 16px">判据为"各处"水分 &lt;0.15 kg/kg——中心永远是最后达标点，16.87 h 时中心恰好 0.1500。</p>'+
    '</div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>表6 · 动边界下的水分浓度（问题四，半径收缩）</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>时间/h</th><th>0 cm</th><th>0.5 cm</th><th>1 cm</th><th>药材表面</th><th>半径/cm</th></tr></thead><tbody>'+
      [['6','2.3091','2.0676','1.3316','0.6204','1.374'],
       ['12','0.8918','0.7591','0.4471','0.2757','1.248'],
       ['18','0.2732','0.2406','0.1589','0.1176','1.214'],
       ['21.49（结束）','0.1500','0.1356','0.0991','0.0810','1.207']].map(function(r){
        return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td><td>'+r[5]+'</td></tr>';
      }).join('')+
      '</tbody></table></div>'+
      '<p class="side-note" style="margin:12px 20px 16px">半径收缩后 1.5 cm 位置早已超出药材（6 h 时 R 已降至 1.374 cm），故表中不再有 1.5 cm 列；"药材表面"列随半径内移，其水分始终全场最低。</p>'+
    '</div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>主要结论</h3></div><div class="card-b">'+
      '<ul class="doc" style="padding:0;margin:0">'+
        '<li>预热平衡阶段"热快湿慢"：1800 s 内温度全场上升 5~8.6°C，而水分只在表面约 0.1 cm 薄层内下降（2.55→1.31），内部几乎不变——热扩散率比水分扩散系数高约 4 个数量级；</li>'+
        '<li>固定半径下烘干时长 16.87 h（问题三）；问题四虽然半径收缩 40%（2→1.207 cm）缩短了扩散路径，但附录4 扩散系数比附录3 低约 5 倍，烘干时长反而延长至 21.49 h——<b>物性差异主导、几何收缩次要</b>；</li>'+
        '<li>Landau（ξ=r/R(t)）坐标把变域 PDE 映射到固定域，收缩产生的对流项指向中心，对水分向外迁移起抑制作用；若忽略收缩（固定 R=2 cm + 附录4 物性）时长约 27 h，动边界净加快约 5.5 h；</li>'+
        '<li>工艺启示：D 对温度指数敏感（e^(−3850/T)），恒温段适度提温比单纯延长时间更有效；h 仅影响预热段，后期瓶颈在内部扩散。</li>'+
      '</ul>'+
    '</div></div>'+
    '<div class="dl-row">'+
      '<button class="dl p" onclick="toast(\'论文下载为演示功能\')">'+ICON.paper+'下载论文初稿（.docx）</button>'+
      '<button class="dl" onclick="toast(\'PDF 下载为演示功能\')">论文 PDF</button>'+
      '<button class="dl" onclick="toast(\'代码包下载为演示功能\')">完整代码包（.zip）</button>'+
      '<button class="dl" onclick="setDetailTab(\'code\')">查看可运行代码</button>'+
      '<button class="dl" onclick="setDetailTab(\'anim\')">查看可视化演示</button>'+
    '</div>';
  if(state.detailId==='p5') return '<div class="kpis">'+
      '<div class="kpi"><div class="k">问题一 · 头部消费占比</div><div class="v">41.3%</div><div class="d">头部 20 词 · 尾部 20 词占 6.8%</div></div>'+
      '<div class="kpi"><div class="k">问题二 · 分类稳健性</div><div class="v">±8%</div><div class="d">阈值 ±10% 扰动下成员变动</div></div>'+
      '<div class="kpi"><div class="k">问题三 · 再分配提升</div><div class="v">↑</div><div class="d">总期望转化 · 问题词预算下降</div></div>'+
    '<div class="kpi"><div class="k">问题四 · CVaR 区间</div><div class="v">90/95</div><div class="d">六项指标期望范围 · 区间交付</div></div>'+
  '</div>'+
    '<h3 style="font-size:15px;margin:6px 0 12px">成果 · 论文初稿与支撑材料</h3>'+
    '<div id="dlv-wrap">'+dlvHTML(dlvTab,'setDlvTab(')+'</div>'+
    '<div style="height:16px"></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>四问方法对照（基于 2025 全年投放日志）</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'导出为演示功能\')">导出 Excel</button></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>问题</th><th>决策粒度</th><th>核心方法</th><th>关键参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','策略级','效益率排序 + 时间/星期均值','—','头部 20 词消费占 41.3%'],
       ['问题二','关键词级','双阈值四象限分类','消费/转化分位数','黄金/重点/潜力/问题四类'],
       ['问题三','推广单元级','饱和响应 + KKT 再分配','τ_u, λ','总期望转化提升'],
       ['问题四','不确定单元级','CVaR 约束 + 区间交付','置信 90%/95%','六项指标期望区间']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td></tr>';
       }).join('')+
      '</tbody></table></div></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>关键词四象限分类示例（问题二）</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>类别</th><th>消费</th><th>转化</th><th>处置</th></tr></thead><tbody>'+
      [['黄金词','高','高','维持预算'],
       ['重点词','低','高','加预算承接'],
       ['潜力词','低','低','择机承接'],
       ['问题词','高','低','释放预算']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td></tr>';
       }).join('')+
      '</tbody></table></div>'+
      '<p class="side-note" style="margin:12px 20px 16px">阈值由历史分位数标定；±10% 扰动下四类成员变动不超过 8%，分类稳健。</p>'+
    '</div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>主要结论</h3></div><div class="card-b">'+
      '<ul class="doc" style="padding:0;margin:0">'+
        '<li>问题一的本质是诊断：头部集中度偏低、尾部仍在浪费，说明原策略未按效益率配置预算；</li>'+
        '<li>问题二的四象限分类把"治理"从经验升级为阈值可解释规则，且 ±10% 扰动下稳健；</li>'+
        '<li>问题三的 KKT 条件把"预算再分配"从启发式升级为可解释的最优性：各单元边际效益相等；</li>'+
        '<li>问题四的 CVaR 区间把不确定性定位在效益端：95% 置信下效益率下界明显下移，尾部风险来自效益而非消费。</li>'+
      '</ul>'+
    '</div></div>'+
    '<div class="dl-row">'+
      '<button class="dl p" onclick="toast(\'论文下载为演示功能\')">'+ICON.paper+'下载论文初稿（.docx）</button>'+
      '<button class="dl" onclick="toast(\'PDF 下载为演示功能\')">论文 PDF</button>'+
      '<button class="dl" onclick="toast(\'代码包下载为演示功能\')">完整代码包（.zip）</button>'+
      '<button class="dl" onclick="setDetailTab(\'code\')">查看可运行代码</button>'+
      '<button class="dl" onclick="setDetailTab(\'anim\')">查看可视化演示</button>'+
    '</div>';
  return '<div class="kpis">'+
      '<div class="kpi"><div class="k">问题一 · 全天购电费</div><div class="v">35126.95</div><div class="d">元 · 确定信息下的基准解</div></div>'+
      '<div class="kpi"><div class="k">问题二 · 全年购电费</div><div class="v">1369.18</div><div class="d">万元 · 紧急购电占 6.0%</div></div>'+
      '<div class="kpi"><div class="k">问题三 · 全年总费用</div><div class="v">1535.07</div><div class="d">万元 · 紧急购电降至 1.31%</div></div>'+
    '<div class="kpi"><div class="k">问题四 · 波动电价</div><div class="v">1471.70</div><div class="d">万元 · 重算问题二；重算三为 1787.47</div></div>'+
  '</div>'+
    '<h3 style="font-size:15px;margin:6px 0 12px">成果 · 论文初稿与支撑材料</h3>'+
    '<div id="dlv-wrap">'+dlvHTML(dlvTab,'setDlvTab(')+'</div>'+
    '<div style="height:16px"></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>四问结果对照（报告区间 2025-02-01 至 12-31，共 334 天）</h3><div class="grow"></div>'+
      '<button class="btn-ghost" onclick="toast(\'导出为演示功能\')">导出 Excel</button></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>问题</th><th>信息条件</th><th>核心方法</th><th>最优参数</th><th>结果</th></tr></thead><tbody>'+
      [['问题一','电价 / 负载 / 光伏全部已知','单日 MILP + 充放互斥 0-1 变量','—','购电量 59482.70 kWh<br>购电费 35126.95 元'],
       ['问题二','负载与光伏当天未知','随机森林 + 3 日滑动 + 滚动 LP','α = 0.02','总购电费 1369.18 万元<br>紧急购电占比 6.0%'],
       ['问题三','四次光伏预报，可滚动修正','多阶段滚动 LP + 调整触发阈值','α = 0.01, θ = 20 元','总费用 1535.07 万元<br>紧急购电占比 1.31%'],
       ['问题四-2','外网电价实时波动','分层电价预测 + 滚动 LP','沿用 α 网格搜索','总购电费 1471.70 万元'],
       ['问题四-3','波动电价 + 四次预报','不确定电价下的滚动修正','α = 0.02','总费用 1787.47 万元']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td><td>'+r[4]+'</td></tr>';
       }).join('')+
      '</tbody></table></div></div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>储能设备全天运行状态（问题一）</h3></div>'+
      '<div style="overflow-x:auto"><table class="dtable"><thead><tr>'+
      '<th>时段</th><th>充电量 (kWh)</th><th>放电量 (kWh)</th><th>时段末储电量 (kWh)</th></tr></thead><tbody>'+
      [['0:00—4:00','4500.00','0.00','10050.00'],
       ['4:00—8:00','833.33','6365.84','3726.84'],
       ['8:00—12:00','4787.96','1703.00','6143.78'],
       ['12:00—16:00','5286.04','91.10','10800.00'],
       ['16:00—20:00','0.00','5780.13','4377.63'],
       ['20:00—24:00','5333.33','2859.87','6000.00']].map(function(r){
         return '<tr><td><b>'+r[0]+'</b></td><td>'+r[1]+'</td><td>'+r[2]+'</td><td>'+r[3]+'</td></tr>';
       }).join('')+
      '</tbody></table></div>'+
      '<p class="side-note" style="margin:12px 20px 16px">总充电量 20740.67 kWh、总放电量 16799.94 kWh；表中为按 4 小时归并便于阅读，程序输出为 result1.xlsx 的 144 行逐时段明细。</p>'+
    '</div>'+
    '<div class="card" style="margin-bottom:16px"><div class="card-h"><h3>主要结论</h3></div><div class="card-b">'+
      '<ul class="doc" style="padding:0;margin:0">'+
        '<li>问题一的本质是储能套利：低谷把电存起来、晚高峰顶掉高价购电，全天费用比"随用随买"显著下降，且结果可通过储能递推是否闭合来自检；</li>'+
        '<li>问题二里预测偏差的代价远大于电价差本身 —— 把预测值按安全裕量 α 上抬一点，比把线性规划解得更精细更省钱，α 的最优值由网格搜索给出；</li>'+
        '<li>问题三引入 0:00 之外的预报时刻是有必要的：每加入一次预报，总费用都会下降，但边际收益递减;</li>'+
        '<li>波动电价下结论会反转：一味"多买保安全"的 α 策略在 1.5 倍结算规则下反而更贵，说明安全裕量的最优取值依赖于结算规则本身。</li>'+
      '</ul>'+
    '</div></div>'+
    '<div class="dl-row">'+
      '<button class="dl p" onclick="toast(\'论文下载为演示功能\')">'+ICON.paper+'下载论文初稿（.docx）</button>'+
      '<button class="dl" onclick="toast(\'PDF 下载为演示功能\')">论文 PDF</button>'+
      '<button class="dl" onclick="toast(\'代码包下载为演示功能\')">完整代码包（.zip）</button>'+
      '<button class="dl" onclick="setDetailTab(\'code\')">查看可运行代码</button>'+
      '<button class="dl" onclick="setDetailTab(\'anim\')">查看可视化演示</button>'+
    '</div>';
}
