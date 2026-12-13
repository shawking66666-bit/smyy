import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url), JSZip = require('jszip')
const root = path.resolve(import.meta.dirname, '../..')
const out = path.join(root, '.artifacts/verify/workbench-delivery'), downloads = path.join(out, 'downloads')
fs.mkdirSync(downloads, { recursive: true })
const base = process.argv[2] || 'http://127.0.0.1:18731', port = 18732
const imagePath = path.join(root, '.artifacts/verify/word-export/samples/format-test.png')
const image = fs.existsSync(imagePath) ? fs.readFileSync(imagePath).toString('base64') : 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ1sAAAAASUVORK5CYII='
const paper = '# 关键词分层模型\n\n## 摘要\n\n交互验证测试稿\n\n## 一、模型说明\n\n$$\\frac{a+b}{c}\\tag{1}$$\n\n| 指标 | 含义 |\n| --- | --- |\n| $x_i$ | 测试变量 |\n\n![格式测试图](figures/a.png)\n\n<script>window.INJECTED=true</script>'
const setup = String.raw`
const actualFetch=window.fetch.bind(window), requests=[];
const token='header.'+btoa(JSON.stringify({userId:'fixture-document-user',exp:4000000000}))+'.signature';
localStorage.setItem('access_token',token); localStorage.setItem('agent_access_token',token);
const source='sub-child/artifacts/case/paper/paper_v1.0_SELFTEST.md',native='sub-child/artifacts/case/paper/paper_v2.0.docx',picture='sub-child/artifacts/case/paper/figures/a.png';
let mode='normal',nativeBytes;
window.fetch=async(input,init)=>{
 const url=new URL(typeof input==='string'?input:input.url,location.href);
 if(!url.pathname.startsWith('/api/'))return actualFetch(input,init);
 requests.push({url:url.href,path:url.searchParams.get('path')});
 if(url.pathname.endsWith('/artifacts'))return Response.json([
  {name:'analysis_v1.0.md',path:'artifacts/case/analysis/analysis_v1.0.md',type:'file',size:200,updatedAt:100},
  {name:mode==='native'?'paper_v2.0.docx':'paper_v1.0_SELFTEST.md',path:mode==='native'?native:source,type:'file',size:500,updatedAt:200},
  {name:'paper_outline_v9.0.md',path:'artifacts/case/paper/paper_outline_v9.0.md',type:'file',size:200,updatedAt:300},
  {name:'quality_contract.json',path:'artifacts/case/code/quality_contract.json',type:'file',size:100,updatedAt:300},
  {name:'main.py',path:'artifacts/case/code/selftest/main.py',type:'file',size:100,updatedAt:300}
 ]);
 if(url.pathname.endsWith('/content')){const p=url.searchParams.get('path');return Response.json({content:p===native?null:p.includes('paper_outline')?'# 论文初稿框架\n\n## 最低完成标准\n\n按题面覆盖全部问题':p===source?PAPER.replace('figures/a.png',mode==='broken'?'figures/missing.png':'figures/a.png'):'# 全局分析\n\n独立分析来源',reason:'已有 Word 文件，请下载后查看'});}
 if(url.pathname.endsWith('/download')){
  await new Promise(r=>setTimeout(r,180));const p=url.searchParams.get('path');
  if(p===native)return new Response(nativeBytes);
  if(p===picture)return new Response(Uint8Array.from(atob(IMAGE),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/png'}});
  return new Response('missing',{status:404});
 }
 if(url.pathname.includes('/notify'))return new Response(new ReadableStream(),{headers:{'Content-Type':'text/event-stream'}});
 throw new Error('Unexpected API request '+url.pathname);
};
const [A,R,B,D,H,T,S,W]=await Promise.all([
 import('/src/utils/analysis/artifact/index.ts'),import('/src/utils/analysis/report.ts'),import('/src/legacy/prototype/workbench/analysis.ts'),
 import('/src/legacy/prototype/workbench/drawer.ts'),import('/src/legacy/prototype/hooks.ts'),import('/src/stores/tasks.ts'),
 import('/src/stores/taskScope.ts'),import('/src/utils/analysis/docxWriter.ts')]);
S.refreshTaskScope();
const a=T.beginTask({title:'测试 A',protoId:'',fromDetail:false});T.setTaskCase(a.id,'case-a');T.setTaskThread(a.id,'session-a');
const b=T.beginTask({title:'测试 B',protoId:'',fromDetail:false});T.setTaskCase(b.id,'case-b');T.setTaskThread(b.id,'session-b');
const hooks={...A,...R};H.setPrototypeAnalysisHooks(hooks);
const card=document.querySelector('#files'),report=document.querySelector('#report');
B.bindArtifactCard(card,hooks,'case-a');B.bindReportCard(report,hooks,'case-a');
A.artifactMount(card,'case-a');await A.artifactRefresh(card,'case-a');
R.reportMount(report,'case-a');await R.reportRefresh(report,'case-a','paper');
nativeBytes=new Uint8Array(await(await W.markdownToDocx('# 已有 Word 来源')).arrayBuffer());
window.probe={requests,source,native,D,A,R,card,report,setMode:v=>{mode=v;},switchCase:()=>A.artifactMount(card,'case-b'),refreshReport:()=>R.reportRefresh(report,'case-a','paper'),refreshFiles:async()=>{A.artifactMount(card,'case-a');await A.artifactRefresh(card,'case-a');}};
document.querySelector('#close').onclick=()=>D.closeDrawer();
window.PROBE_READY=true;
`
const html = '<!doctype html><meta charset="utf-8"><title>工作台文档交互验证</title><style>body{font:14px Arial;background:#f5f7fb;margin:24px;color:#111827}.layout{display:grid;grid-template-columns:380px 1fr;gap:20px;max-width:1150px;margin:auto}#drawer{background:white;border:1px solid #dbe3ee;border-radius:12px;opacity:0;transition:opacity .18s;pointer-events:none}#drawer.on{opacity:1;pointer-events:auto}.dh{display:flex;align-items:center;gap:10px;border-bottom:1px solid #e2e8f0;padding:14px}#d-title2{flex:1;font-size:15px}.sub{display:block;color:#64748b;font-size:12px;margin-top:5px}button{cursor:pointer}#drawer-body{max-height:75vh;overflow:auto}#toast{position:fixed;bottom:20px;left:40%;padding:12px;background:#15283e;color:white;border-radius:8px;opacity:0}#toast.on{opacity:1}.btn-ghost{background:white;border:1px solid #cbd5e1;padding:4px 10px;border-radius:8px}</style><h2>工作台文档交互验证</h2><div class="layout"><div><div id="files"></div><div id="report"></div></div><div id="drawer"><div class="dh"><div id="d-title2"></div><button id="close">关闭</button></div><div id="drawer-body"></div></div></div><button id="btn-drawer-close" hidden></button><div id="toast" role="status"></div>'
fs.writeFileSync(path.join(out,'probe.html'),html+'<script type="module">const PAPER='+JSON.stringify(paper).replace(/</g, '\\u003c')+';const IMAGE='+JSON.stringify(image)+';'+setup+'</script>')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
async function until(check,message){const end=Date.now()+25000;while(Date.now()<end){if(await check())return;await sleep(150)}throw new Error(message)}
class Cdp{
 constructor(socket){this.socket=socket;this.id=0;this.pending=new Map();this.events=[];socket.addEventListener('message',e=>{const m=JSON.parse(String(e.data));const p=this.pending.get(m.id);if(p){clearTimeout(p.timer);this.pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result)}else this.events.push(m)})}
 send(method,params={}){const id=++this.id;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('CDP timeout '+method))},25000);this.pending.set(id,{resolve,reject,timer});this.socket.send(JSON.stringify({id,method,params}))})}
 async evaluate(expression){const r=await this.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result?.value}
}
const chrome=spawn(browserExecutable(),['--headless=new','--disable-gpu','--no-proxy-server','--no-first-run','--no-default-browser-check','--remote-debugging-address=127.0.0.1',`--remote-debugging-port=${port}`,`--user-data-dir=${path.join(out,'profile')}`,'about:blank'],{stdio:'ignore',windowsHide:true})
let socket,c
const checks=[]
try{
 await until(async()=>{try{return(await fetch(`http://127.0.0.1:${port}/json/version`)).ok}catch{return false}},'Chrome CDP 未就绪')
 const t=await(await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})).json();socket=new WebSocket(t.webSocketDebuggerUrl)
 await new Promise((r,j)=>{socket.addEventListener('open',r);socket.addEventListener('error',j)});c=new Cdp(socket)
 await c.send('Runtime.enable');await c.send('Page.enable');await c.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads,eventsEnabled:true})
 await c.send('Emulation.setDeviceMetricsOverride',{width:1280,height:1000,deviceScaleFactor:1,mobile:false})
 await c.send('Page.navigate',{url:base+'/.artifacts/verify/workbench-delivery/probe.html'})
 await until(()=>c.evaluate('window.PROBE_READY===true'),'测试页未完成加载')
 assert.equal(await c.evaluate('document.querySelectorAll("#files [data-path*=selftest]").length'),0)
 assert.equal(await c.evaluate('document.querySelector("#files").textContent.includes("代码质量台账")'),true)
 await c.evaluate('document.querySelector("#report [data-report=paper-outline]").click()')
 await until(()=>c.evaluate('document.querySelector("#report .rep-file")?.textContent.includes("paper_outline_v9.0")'),'框架按钮未选中独立来源')
 await c.evaluate('document.querySelector("#report [data-report=preview]").click()')
 await until(()=>c.evaluate('document.querySelector("#drawer-body").textContent.includes("最低完成标准")'),'框架原稿未预览')
 checks.push('框架单独选稿预览、代码质量台账、自检产物隔离')
 await c.evaluate('document.querySelector("#close").click();document.querySelector("#report [data-report=paper]").click()')
 await until(()=>c.evaluate('document.querySelector("#report .rep-file")?.textContent.includes("paper_v1.0")'),'正文选择混入框架')
 await c.evaluate(`document.querySelector('#files [data-path="'+probe.source+'"]').click()`)
 await until(()=>c.evaluate('!!document.querySelector("#drawer-body table")'),'预览无表格')
 const preview=await c.evaluate('({math:!!document.querySelector("#drawer-body math"),image:!!document.querySelector("#drawer-body img"),label:document.querySelector(".art-dl").textContent,caseId:probe.D.ART_VIEW_CASE,injected:!!window.INJECTED,url:document.querySelector("#drawer-body img").src})')
 assert.ok(preview.math&&preview.image&&!preview.injected);assert.equal(preview.label,'下载 Word');assert.equal(preview.caseId,'case-a');checks.push('排版/数学/图片预览与原文转义')
 await sleep(250);const shot=await c.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,'preview.png'),Buffer.from(shot.data,'base64'))
 const existing=new Set(fs.readdirSync(downloads))
 await c.evaluate('probe.switchCase();document.querySelector(".art-dl").click()');assert.equal(await c.evaluate('document.querySelector(".art-dl").disabled'),true)
 await until(()=>fs.readdirSync(downloads).some(f=>f.endsWith('.docx')&&!existing.has(f)),'没有实际下载 Word')
 const file=fs.readdirSync(downloads).find(f=>f.endsWith('.docx')&&!existing.has(f));const zip=await JSZip.loadAsync(fs.readFileSync(path.join(downloads,file)))
 assert.match(await zip.file('word/document.xml').async('string'),/<m:f>/);assert.ok(zip.file('word/media/image1.png'))
 assert.equal(await c.evaluate('probe.requests.filter(r=>r.path===probe.source).at(-1).url.includes("session-a")'),true);checks.push('切题后原会话真实下载，DOCX 含公式及图片')
 await until(()=>c.evaluate('!document.querySelector(".art-dl").disabled'),'按钮未恢复')
 await c.evaluate('document.querySelector("#close").click()');assert.equal(await c.evaluate('probe.D.ART_VIEW_PATH'),'')
 assert.equal(await c.evaluate(`fetch(${JSON.stringify(preview.url)}).then(()=>false,()=>true)`),true);checks.push('关闭清空目标及释放图片')
 await c.evaluate('document.querySelector("#report [data-report=preview]").click()');await until(()=>c.evaluate('probe.D.ART_VIEW_PATH===probe.source'),'报告预览缺下载路径');checks.push('报告预览保留下载')
 await c.evaluate('probe.setMode("native");probe.refreshReport()');assert.equal(await c.evaluate('document.querySelector("#report").textContent.includes("已有的 Word")'),true);checks.push('原生 Word 直接使用')
 await c.evaluate('probe.setMode("broken");probe.refreshFiles()');await c.evaluate(`document.querySelector('#files [data-path="'+probe.source+'"]').click()`)
 await until(()=>c.evaluate('document.querySelector("#drawer-body").textContent.includes("图片无法读取")'),'缺图无提示')
 await c.evaluate('document.querySelector(".art-dl").click()');await until(()=>c.evaluate('document.querySelector("#toast").textContent.includes("下载失败")'),'下载失败无反馈')
 assert.equal(await c.evaluate('document.querySelector(".art-dl").disabled'),false);checks.push('缺图/下载失败提示及恢复')
 const errors=c.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.equal(errors.length,0,JSON.stringify(errors))
 fs.writeFileSync(path.join(out,'browser.json'),JSON.stringify({checks,download:file,exceptions:errors},null,2));console.log(JSON.stringify({passed:checks.length,checks,download:file},null,2))
}catch(error){if(c)fs.writeFileSync(path.join(out,'failure-events.json'),JSON.stringify(c.events,null,2));throw error}
finally{socket?.close();chrome.kill()}
