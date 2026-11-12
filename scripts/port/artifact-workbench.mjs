import fs from 'node:fs'
import path from 'node:path'

function addDrawerPdfDownload(source) {
  if (source.includes('ART_VIEW_PDF_PATH')) return source
  return source
    .replace("import { ART, IC_WARN }", "import { canExportWord } from '@/utils/analysis/docExport'\nimport { ART, IC_WARN }")
    .replace('var ART_VIEW_DISPOSE=null;', "var ART_VIEW_DISPOSE=null;\nvar ART_VIEW_PDF_PATH='';")
    .replace(/function artifactDownloadLabel\(\)\{[^\n]+/, `function artifactDownloadLabel(){
  if(/\\.pdf$/i.test(ART_VIEW_PATH)) return '下载 PDF';
  return /\\.docx?$/i.test(ART_VIEW_PATH)||canExportWord(ART_VIEW_PATH)?'下载 Word':'下载文件';
}`)
    .replace('artDlBtn(create){', 'artDlBtn(create, format){')
    .replace("var b:any=dh.querySelector('.art-dl');", "var cls=format==='pdf'?'art-dl-pdf':'art-dl';\n  var b:any=dh.querySelector('.'+cls);")
    .replace("b.className='btn-ghost art-dl';", "b.className='btn-ghost '+cls;")
    .replace('function(){ downloadArtifactView(); }', 'function(){ downloadArtifactView(format); }')
    .replace('async function downloadArtifactView(){', 'async function downloadArtifactView(format){')
    .replace('var b=artDlBtn(false);', 'var b=artDlBtn(false,format);')
    .replace('artifactDownload(p,null,caseId,name)', 'artifactDownload(p,null,caseId,name,format)')
    .replace('b.textContent=artifactDownloadLabel();', "b.textContent=format==='pdf'?'下载 PDF':artifactDownloadLabel();")
    .replace("dl.style.display=ART_VIEW_PATH?'':'none'; }", `dl.style.display=ART_VIEW_PATH?'':'none'; }
  var pdf=artDlBtn(true,'pdf');
  if(pdf){ pdf.disabled=false; pdf.textContent='下载 PDF'; pdf.title='下载同版本 PDF'; pdf.removeAttribute('aria-busy'); pdf.style.display=ART_VIEW_PDF_PATH?'':'none'; }`)
    .replace(/(var (dl0?)\:any=artDlBtn\(false\); if\(\2\) \2\.style\.display='none';)/g,
      "$1\n  var pdf=artDlBtn(false,'pdf'); if(pdf) pdf.style.display='none';")
    .replace('var p=ART_VIEW_PATH, caseId=ART_VIEW_CASE, name=ART_VIEW_NAME;',
      "var openedPath=ART_VIEW_PATH, caseId=ART_VIEW_CASE, name=ART_VIEW_NAME;\n  var p=format==='pdf'?ART_VIEW_PDF_PATH:openedPath;")
    .replace('ART_VIEW_PATH===p&&ART_VIEW_CASE===caseId', 'ART_VIEW_PATH===openedPath&&ART_VIEW_CASE===caseId')
    .replace('openArtifactView(title,sub,html,path,name,caseId,dispose)', 'openArtifactView(title,sub,html,path,name,caseId,dispose,pdfPath)')
    .replace("ART_VIEW_CASE=caseId||'';", "ART_VIEW_CASE=caseId||''; ART_VIEW_PDF_PATH=pdfPath||'';")
    .replaceAll("ART_VIEW_NAME=''; ART_VIEW_CASE='';", "ART_VIEW_NAME=''; ART_VIEW_CASE=''; ART_VIEW_PDF_PATH='';")
}

function addReportPdfDownload(source) {
  source = source.replace(/(openArtifactView\([^\n]+,r\.dispose)\)/g, '$1,r.pdfPath)')
  if (source.includes("if(act==='pdf')")) return source
  return source
    .replace('import { QUIZ }', 'import { IC_WARN, QUIZ }')
    .replace('import { $, esc }', 'import { $, esc, toast }')
    .replace("    if(act==='preview'){", `    if(act==='pdf'){
      if(t.disabled) return;
      t.disabled=true;
      t.setAttribute('aria-busy','true');
      t.textContent='下载中…';
      H.reportDownload(box,caseId,'pdf').catch(function(error){
        toast('PDF 下载失败：'+(error.message||String(error)),IC_WARN);
      }).finally(function(){
        t.disabled=false;
        t.removeAttribute('aria-busy');
        t.textContent='下载 PDF';
      });
      return;
    }
    if(act==='preview'){`)
}

export function updateArtifactDrawer(source) {
  source = source.replace('报告卡那种没有文件路径的预览不显示。', '报告卡与产物列表均使用真实文件路径。')
  source = source.replace('抽屉里正在预览的那个文件 → 走 /download 取字节下载（文本 / xlsx / 图片同一套）', '下载当前预览文件，保留所属题目；文本按统一流程导出 Word')
  source = source.replace('只有带真实文件路径的预览才给下载（报告卡预览的是拼出来的 Markdown，不给）', '只有带真实文件路径的预览才提供下载')
  if (source.includes('ART_VIEW_CASE')) return addDrawerPdfDownload(source)
  source = source.replace("export var ART_VIEW_NAME='';", `export var ART_VIEW_NAME='';
export var ART_VIEW_CASE='';
var ART_VIEW_DISPOSE=null;
function artifactDownloadLabel(){ return /\\.(md|txt|rst|docx?)$/i.test(ART_VIEW_PATH)?'下载 Word':'下载文件'; }`)
  const start = source.indexOf('export function downloadArtifactView(){')
  const end = source.indexOf('export function openArtifactView(', start)
  if (start < 0 || end < 0) throw new Error('产物下载生成锚点缺失')
  source = source.slice(0, start) + `export async function downloadArtifactView(){
  var p=ART_VIEW_PATH, caseId=ART_VIEW_CASE, name=ART_VIEW_NAME;
  if(!p){ toast('这个预览没有对应的文件，不能下载',IC_WARN); return; }
  var H=getAnalysisHooks();
  if(!H||!H.artifactDownload){ toast('当前没有可下载的产物通道',IC_WARN); return; }
  var b=artDlBtn(false);
  if(b&&b.disabled) return;
  if(b){ b.disabled=true; b.textContent='准备下载…'; b.setAttribute('aria-busy','true'); }
  try {
    var error=await H.artifactDownload(p,null,caseId,name);
    if(error) toast('下载失败：'+error,IC_WARN);
    else toast('已开始下载');
  } catch(error){ toast('下载失败：'+(error.message||String(error)),IC_WARN); }
  finally {
    if(b&&ART_VIEW_PATH===p&&ART_VIEW_CASE===caseId){
      b.disabled=false; b.textContent=artifactDownloadLabel(); b.removeAttribute('aria-busy');
    }
  }
}

` + source.slice(end)
  source = source.replace('openArtifactView(title,sub,html,path,name)', 'openArtifactView(title,sub,html,path,name,caseId,dispose)')
  source = source.replace("  state.drawerOpen=true; state.drawerType='artifact';", "  if(ART_VIEW_DISPOSE) ART_VIEW_DISPOSE();\n  ART_VIEW_DISPOSE=dispose||null;\n  state.drawerOpen=true; state.drawerType='artifact';")
  source = source.replace("  ART_VIEW_PATH=path||''; ART_VIEW_NAME=name||'';", "  ART_VIEW_PATH=path||''; ART_VIEW_NAME=name||''; ART_VIEW_CASE=caseId||'';")
  source = source.replace("if(dl){ dl.disabled=false; dl.textContent='下载'; dl.style.display=ART_VIEW_PATH?'':'none'; }", "if(dl){ dl.disabled=false; dl.textContent=artifactDownloadLabel(); dl.removeAttribute('aria-busy'); dl.style.display=ART_VIEW_PATH?'':'none'; }")
  source = source.replaceAll("ART_VIEW_PATH=''; ART_VIEW_NAME='';", "ART_VIEW_PATH=''; ART_VIEW_NAME=''; ART_VIEW_CASE='';\n  if(ART_VIEW_DISPOSE) ART_VIEW_DISPOSE(); ART_VIEW_DISPOSE=null;")
  source = source.replace("if(t) t.innerHTML=esc(title||'产物')+'<span class=\"sub\">'+esc(sub||'')+'</span>';", `if(t){
    var mode=/\\.(md|txt|rst)$/i.test(path||'')?'原稿预览 · 可下载 Word':/\\.docx?$/i.test(path||'')?'Word 文件 · 下载后查看':'文件预览';
    t.innerHTML=esc(title||'产物')+'<span class="sub">'+esc(mode)+'</span>'; t.title=sub||'';
  }`)
  return addDrawerPdfDownload(source)
}

export function updateArtifactBindings(source) {
  source = source
    .replace('做题意分析与建模路线设计，一次跑完四个问题；跑完我会把真实分析接到下面的流程里。', '先做整题分析与路线设计；随后由你逐问选择模型、确认分析，再进入动画、代码自检与运行回传，最后生成论文框架和标准化论文。')
    .replace('四问的思路、假设与模型路线都写好了，文件在右侧', '整题分析与建模路线已生成，逐问选模和完整分析由你在对话中继续推进。文件在右侧')
    .replace("if(act==='analysis'||act==='paper'){", "if(act==='analysis'||act==='paper'||act==='paper-outline'){")
  if (source.includes('r.dispose')) return addReportPdfDownload(source)
  const before = `    H.artifactPreview(p,box,activeCaseId).then(function(r){
      if(r) openArtifactView(lb||r.title,r.sub,r.html,r.path||p,dn||lb);
    }).catch(function(){});`
  const after = `    var previewCaseId=activeCaseId;
    t.disabled=true;
    H.artifactPreview(p,box,previewCaseId).then(function(r){
      if(r) openArtifactView(lb||r.title,r.sub,r.html,r.path||p,dn||lb,r.caseId||previewCaseId,r.dispose);
    }).catch(function(error){ toast('预览失败：'+(error.message||String(error))); })
      .finally(function(){ t.disabled=false; });`
  if (!source.includes(before)) throw new Error('产物预览生成锚点缺失')
  return addReportPdfDownload(source.replace(before, after)
    .replace('if(r) openArtifactView(r.title,r.sub,r.html);', 'if(r) openArtifactView(r.title,r.sub,r.html,r.path,r.title,r.caseId||caseId,r.dispose);'))
}

export function generateArtifactWorkbench(root) {
  for (const [file, update] of [['drawer.ts', updateArtifactDrawer], ['analysis.ts', updateArtifactBindings]]) {
    const target = path.join(root, 'src/legacy/prototype/workbench', file)
    const source = fs.readFileSync(target, 'utf8')
    const updated = update(source.replace(/\r\n/g, '\n'))
    if (updated !== source.replace(/\r\n/g, '\n')) fs.writeFileSync(target, updated)
  }
}
