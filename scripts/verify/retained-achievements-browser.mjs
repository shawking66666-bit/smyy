import { browserExecutable } from '../browser-paths.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'
const out=path.resolve('.artifacts/verify/retained-achievements-20261127')
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'index.html'),String.raw`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>独立成果库预览</title>
<div class="preview-label">本地界面预览 · 示例数据</div><div id="fixture" class="smyy-proto"></div><pre id="result" hidden></pre>
<style>body{margin:0;padding:28px;background:#f8fafc}.preview-label{max-width:1160px;margin:0 auto 16px;color:#64748b;font:12px system-ui}#fixture{max-width:1160px;margin:auto}.mine{padding:24px!important;background:#fff;border-radius:20px}.mine-head h1{margin-top:0}@media(max-width:600px){body{padding:12px}.mine{padding:16px!important}}</style>
<script type="module">
import {createApp,h,nextTick} from 'vue';
import {createPinia} from 'pinia';
import {createRouter,createMemoryHistory} from 'vue-router';
import MineLibrary from '/src/components/MineLibrary.vue';
import {refreshTaskScope} from '/src/stores/taskScope.ts';
import {mountPrototypeCss} from '/src/styles/prototypeCss.ts';
import '/src/styles/global.scss';
import JSZip from 'jszip';
const checks=[],check=(ok,label)=>{if(!ok)throw Error(label);checks.push(label)};
const previewErrors=[];
window.addEventListener('error',event=>previewErrors.push(event.message));
window.addEventListener('unhandledrejection',event=>previewErrors.push(String(event.reason)));
const originalConsoleError=console.error;
console.error=(...args)=>{previewErrors.push(args.map(String).join(' '));originalConsoleError(...args)};
async function checkFullscreen(label){
 const surface=document.querySelector('.saved-preview'),frame=surface.querySelector('iframe'),downloadsBefore=downloads;
 const trigger=surface.querySelector('[data-preview-fullscreen]');trigger.click();await new Promise(r=>setTimeout(r,80));
 const rect=surface.getBoundingClientRect();
 check(surface.matches(':modal')&&Math.abs(rect.width-innerWidth)<2&&Math.abs(rect.height-innerHeight)<2,label+' 全屏覆盖视口');
 check(!!surface.querySelector('[data-preview-exit-fullscreen]'),label+' 显示退出全屏');
 surface.querySelector('[data-preview-exit-fullscreen]').click();await new Promise(r=>setTimeout(r,80));
 check(!surface.matches(':modal')&&document.activeElement===trigger,label+' 退出恢复焦点');
 check(downloads===downloadsBefore&&(!frame||surface.querySelector('iframe')===frame),label+' 全屏往返不重复加载或重建 iframe');
}
async function waitPreview(category){
 for(let i=0;i<750;i++){
  const surface=document.querySelector('.saved-preview');
  if(surface?.querySelector('header strong')?.textContent===category&&surface.querySelector('summary')&&!document.querySelector('.achievement-content-leave-active'))return;
  await new Promise(resolve=>setTimeout(resolve,40));
 }
 throw Error('等待成果预览 '+category+' 超时 '+previewErrors.join(' | '));
}
window.prepareWorkbenchStage=async()=>{
 const [{animRailRender},{setPrototypeAnimationHooks},{state,runtime}]=await Promise.all([import('/src/legacy/prototype/workbench/channels.ts'),import('/src/legacy/prototype/hooks.ts'),import('/src/legacy/prototype/shared/state.ts')]);
 const host=document.createElement('section');host.id='wrail';host.style.cssText='position:relative;inset:auto;width:100%;display:block';host.innerHTML='<div id="rail-pane-anim" class="on"><div class="rail-anim-body"></div></div>';document.body.append(host);
 state.view='work';runtime.animRealOn=true;
 setPrototypeAnimationHooks({status:()=> 'done',knownAnims:()=>[{k:'0',path:'sample.html',updatedAt:1,title:'全屏舞台验证',html:'<!doctype html><html><body><h1>工作台舞台</h1></body></html>'}],progressText:()=>'',failureText:()=>''});
 animRailRender();window.stageFrame=document.querySelector('#rail-anim-stage iframe');
};
const jwt=id=>'header.'+btoa(JSON.stringify({sub:id,exp:4000000000}))+'.signature';
localStorage.setItem('access_token',jwt('biz-preview'));localStorage.setItem('agent_access_token',jwt('preview'));refreshTaskScope();
const now='2026-11-27T03:00:00Z',categories=['analysis','code','animation','paper'];
const names={analysis:'analysis_v2.0.md',code:'main.py',animation:'demo.html',paper:'paper_v2.0.md'};
let downloads=0;
let animationProbe;
window.addEventListener('message',event=>{if(event.data?.kind==='saved-animation-ready')animationProbe=event.data});
function samplePdf(){
 const stream='BT /F1 18 Tf 40 750 Td (Saved paper preview) Tj ET';
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 let pdf='%PDF-1.4\n',offsets=[0];for(const [i,object]of objects.entries()){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+object+'\nendobj\n'}
 const start=pdf.length;pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF';return pdf;
}
async function sampleArchive(row){
 const zip=new JSZip();
 if(row.category==='animation'){
  zip.file(row.mainEntry,'<!doctype html><html><head><link rel="stylesheet" href="assets/style.css"></head><body><h1>已保存动画</h1><div id="result"></div><script type="module" src="assets/main.js"><\/script></body></html>');
  zip.file('animation/assets/style.css','body{color:rgb(1,2,3);background-image:url(image.svg)}');
  zip.file('animation/assets/image.svg','<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="white"/></svg>');
  zip.file('animation/assets/constants.js','export const initial=2;');
  zip.file('animation/data.json',JSON.stringify({quantity:40}));
  zip.file('animation/assets/main.js',"import {initial} from './constants.js';const path='data'+'.json';const data=await(await fetch(path)).json();document.querySelector('#result').textContent='已求解 '+(data.quantity+initial);parent.postMessage({kind:'saved-animation-ready',value:document.querySelector('#result').textContent,color:getComputedStyle(document.body).color},'*');");
 }else if(row.category==='paper'){
  zip.file(row.mainEntry,'# 论文阅读验证\n\n公式 $x^2+y^2=1$\n\n|方案|成本|\n|---|---|\n|A|12|\n\n![图示](figure.svg)');
  zip.file('paper/figure.svg','<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><text x="4" y="24">Paper figure</text></svg>');
  zip.file('paper/paper_v2.0.pdf',samplePdf());
  const word=new JSZip();word.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Word正文验证</w:t></w:r></w:p></w:body></w:document>');zip.file('paper/paper_v2.0.docx',await word.generateAsync({type:'uint8array'}));
 }else zip.file(row.mainEntry,row.category==='code'?'import numpy as np\n\n# 最新求解入口\ndef solve(demand, capacity):\n    allocation = np.minimum(demand, capacity)\n    return allocation\n\nprint(solve(np.array([12, 18, 9]), 15))':'# 最新分析成果\n\n独立保存的成果正文');
 return new Response(await zip.generateAsync({type:'uint8array'}));
}
let rows=['main-active','main-gone'].flatMap((sid,i)=>categories.map(category=>({id:sid+'-'+category,agentId:'preview',sessionId:sid,category,title:i?'城市交通流量预测与信号优化':'多能互补微电网的调度策略',sourcePath:category+'/'+names[category],sourceUpdatedAt:now,fileName:names[category],mainEntry:category+'/'+names[category],size:4096,savedAt:now,deletedAt:null})));
const nativeFetch=window.fetch.bind(window);
window.fetch=async(raw,options={})=>{
 if(/^(?:blob|data):/.test(String(raw)))return nativeFetch(raw,options);
 const url=new URL(raw,location.origin),p=url.pathname;
 if(p.endsWith('/saved'))return Response.json(rows.filter(row=>Boolean(row.deletedAt)===(url.searchParams.get('trash')==='true')));
 if(p.endsWith('/saved/trash')){const b=JSON.parse(options.body);rows.forEach(row=>{if(row.sessionId===b.sessionId)row.deletedAt=b.deleted?now:null});return new Response(null,{status:204})}
 if(p.endsWith('/download')){downloads++;return sampleArchive(rows.find(row=>p.includes(row.id)))}
 if(p.endsWith('/sessions'))return Response.json([{sessionId:'main-active',summary:'',title:'多能互补微电网的调度策略',updatedAt:now,archivedAt:null}]);
 if(p.endsWith('/artifacts'))return Response.json([]);
 if(p.endsWith('/extensions'))return Response.json({entries:[]});
 if(p.endsWith('/progress'))return Response.json({phase:'S5',nextAction:'DONE'});
 throw Error('Unexpected fixture request '+p);
};
try{
 mountPrototypeCss();
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}},{path:'/work',component:{render:()=>null}}]});
 await router.push('/');await router.isReady();
 createApp({render:()=>h(MineLibrary)}).use(createPinia()).use(router).mount('#fixture');
 for(let i=0;i<750&&!document.querySelector('.ach-files button');i++)await new Promise(r=>setTimeout(r,40));
 for(let i=0;i<750&&document.querySelector('.achievement-library')?.textContent.includes('正在同步成果');i++)await new Promise(r=>setTimeout(r,40));
 check(document.querySelectorAll('.ach-card').length===2,'保存记录独立于原会话列表');
 check([...document.querySelectorAll('button')].some(el=>el.textContent.includes('返回原对话')),'原对话入口保留');
 check([...document.querySelectorAll('button')].some(el=>el.textContent.includes('带入新对话')),'原对话丢失时提供成果带入入口');
 const first=document.querySelector('.ach-card');
 check(first.querySelectorAll('.ach-files button').length===4,'四类成果均可打开');
 check(downloads===0,'列表默认折叠且不请求成果包');
 [...first.querySelectorAll('.ach-files button')].find(el=>el.textContent.trim()==='代码').click();
 await waitPreview('代码');
 check(document.querySelector('.saved-preview details'),'预览组件加载 '+previewErrors.join(' | '));
 check(!document.querySelector('.saved-preview details').open&&!document.querySelector('.saved-preview pre'),'选择类别后内容仍默认折叠');
 check(downloads===0,'选择类别不提前读取成果包');
 document.querySelector('.saved-preview summary').click();
 for(let i=0;i<750&&!document.querySelector('.saved-preview pre');i++)await new Promise(r=>setTimeout(r,40));
 check(document.querySelector('.saved-preview pre')?.textContent.includes('def solve'),'通过保存包读取真实代码预览');
 check([...document.querySelectorAll('.saved-preview button')].some(button=>button.textContent.includes('下载成果包')),'成果包下载入口存在');
 check(downloads===1,'展开内容才读取对应成果包');
 document.querySelector('.saved-preview summary').click();
 await new Promise(r=>setTimeout(r,80));
 check(!document.querySelector('.saved-preview pre')&&!document.querySelector('.saved-preview iframe'),'收起后卸载正文和预览');
 [...first.querySelectorAll('.ach-files button')].find(el=>el.textContent.trim()==='动画').click();
 await waitPreview('动画');
 check(!document.querySelector('.saved-preview details').open&&downloads===1,'切换成果恢复折叠且不下载');
 document.querySelector('.saved-preview summary').click();
 for(let i=0;i<750&&!animationProbe;i++)await new Promise(r=>setTimeout(r,40));
 check(animationProbe?.value==='已求解 42','HTML 模块脚本及动态 fetch 数据实际执行');
 check(animationProbe?.color==='rgb(1, 2, 3)','HTML 外部样式与嵌套引用可读取');
 check(!document.querySelector('.saved-preview iframe').sandbox.contains('allow-same-origin'),'HTML 保持隔离');
 await checkFullscreen('动画');
 [...first.querySelectorAll('.ach-files button')].find(el=>el.textContent.trim()==='论文').click();
 await waitPreview('论文');document.querySelector('.saved-preview summary').click();
 for(let i=0;i<750&&!document.querySelector('.paper-document table');i++)await new Promise(r=>setTimeout(r,40));
 check(document.querySelector('.paper-document h1')?.textContent==='论文阅读验证','Markdown 论文按正文排版');
 check(document.querySelector('.paper-document math')&&document.querySelector('.paper-document table'),'论文公式及表格可查看');
 const paperImage=document.querySelector('.paper-document img');
 for(let i=0;i<750&&!paperImage?.complete;i++)await new Promise(r=>setTimeout(r,30));
 check(paperImage?.naturalWidth>0,'论文归档图片实际加载');
 const fileSelect=document.querySelector('.saved-preview select');
 fileSelect.value='paper/paper_v2.0.docx';fileSelect.dispatchEvent(new Event('change'));
 for(let i=0;i<750&&!document.querySelector('.paper-document')?.textContent.includes('Word正文验证');i++)await new Promise(r=>setTimeout(r,30));
 check(document.querySelector('.paper-document')?.textContent.includes('Word正文验证'),'Word 论文可查看正文');
 fileSelect.value='paper/paper_v2.0.pdf';fileSelect.dispatchEvent(new Event('change'));
 for(let i=0;i<750&&!document.querySelector('case-pdf-reader')?.shadowRoot?.querySelector('canvas');i++)await new Promise(r=>setTimeout(r,40));
 check(document.querySelector('case-pdf-reader')?.shadowRoot?.querySelector('canvas')?.width>0,'PDF 论文实际绘制页面');
 await checkFullscreen('论文');
 [...first.querySelectorAll('.ach-files button')].find(el=>el.textContent.trim()==='分析').click();
 await waitPreview('分析');document.querySelector('.saved-preview summary').click();
 for(let i=0;i<750&&!document.querySelector('.paper-document h1');i++)await new Promise(r=>setTimeout(r,30));
 await checkFullscreen('分析');
 await new Promise(r=>setTimeout(r,250));
 check(document.documentElement.scrollWidth<=innerWidth,'当前视口无横向溢出');
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)check(getComputedStyle(first.querySelector('button')).transitionDuration==='0s','减少动态效果时关闭运动');
 document.querySelector('#result').textContent=JSON.stringify({passed:true,checks},null,2);document.documentElement.dataset.verified='true';
}catch(error){document.querySelector('#result').textContent=error.stack;document.documentElement.dataset.verified='false'}
</script>`)
const server = await createServer({ server: { host: '127.0.0.1', port: 5193, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/retained-achievements-20261127/profile-*/**'] } } })
await server.listen()
let browser, socket
try {
  browser = spawn(browserExecutable(), [
    '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + fs.mkdtempSync(path.join(out, 'profile-')), '--remote-debugging-port=18743', 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' })
  let page
  for (let i = 0; i < 80; i++) {
    try { page = await (await fetch('http://127.0.0.1:18743/json/new?about:blank', { method: 'PUT' })).json(); break }
    catch { await new Promise(resolve => setTimeout(resolve, 100)) }
  }
  assert.ok(page?.webSocketDebuggerUrl, 'Browser debugging endpoint unavailable')
  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  let id = 0
  const pending = new Map()
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (!message.id) return
    const waiter = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) waiter.reject(Error(JSON.stringify(message.error)))
    else waiter.resolve(message.result)
  }
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const sequence = ++id
    pending.set(sequence, { resolve, reject })
    socket.send(JSON.stringify({ id: sequence, method, params }))
  })
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true })
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  await call('Page.enable')
  await call('Page.bringToFront')
  for (const [name, width, reduced] of [['desktop', 1440, false], ['mobile', 390, false], ['reduced', 768, true]]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 1050, deviceScaleFactor: 1, mobile: width < 600 })
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] })
    await call('Page.navigate', { url: 'http://127.0.0.1:5193/.artifacts/verify/retained-achievements-20261127/index.html?case=' + name })
    let verified
    for (let i = 0; i < 900; i++) {
      verified = await evaluate('document.documentElement.dataset.verified')
      if (verified) break
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    const result = await evaluate('document.querySelector("#result")?.textContent')
    fs.writeFileSync(path.join(out, name + '.log'), result ?? 'No result')
    fs.writeFileSync(path.join(out, name + '.html'), await evaluate('document.documentElement.outerHTML'))
    const screenshot = await call('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(screenshot.data, 'base64'))
    assert.equal(verified, 'true', result)
    await call('Runtime.evaluate', { expression: "document.querySelector('[data-preview-fullscreen]').click()", userGesture: true })
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
    await new Promise(resolve => setTimeout(resolve, 100))
    assert.equal(await evaluate("document.querySelector('.saved-preview').matches(':modal')"), false, 'Esc exits the saved preview')
    await call('Runtime.evaluate', { expression: 'window.prepareWorkbenchStage()', awaitPromise: true })
    await evaluate("(()=>{const original=Element.prototype.requestFullscreen;Element.prototype.requestFullscreen=function(...args){return original.apply(this,args).catch(error=>{window.fullscreenFailure=String(error);throw error})};document.querySelector('#rail-anim-expand').scrollIntoView({block:'center'})})()")
    const expandPoint = await evaluate("(()=>{const r=document.querySelector('#rail-anim-expand').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()")
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...expandPoint })
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...expandPoint })
    for (let i = 0; i < 50 && !(await evaluate('Boolean(document.fullscreenElement)')); i++) await new Promise(resolve => setTimeout(resolve, 40))
    assert.equal(await evaluate("document.fullscreenElement?.id"), 'rail-anim-stage', 'Workbench enters browser fullscreen: ' + await evaluate('window.fullscreenFailure'))
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.whole-animation-exit')).display !== 'none'"), true, 'Exit button is visible inside fullscreen')
    const exitVisible = await evaluate("(()=>{const r=document.querySelector('.whole-animation-exit').getBoundingClientRect();return r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()")
    assert.equal(exitVisible, true, 'Exit button stays within the viewport')
    await call('Runtime.evaluate', { expression: "document.querySelector('.whole-animation-exit').click()", userGesture: true })
    for (let i = 0; i < 50 && (await evaluate('Boolean(document.fullscreenElement)')); i++) await new Promise(resolve => setTimeout(resolve, 40))
    assert.equal(await evaluate('document.fullscreenElement === null'), true, 'Workbench exit button exits fullscreen')
    assert.equal(await evaluate("window.stageFrame === document.querySelector('#rail-anim-stage iframe')"), true, 'Workbench iframe is preserved')
    console.log(name + ': PASS (' + JSON.parse(result).checks.length + ' checks)')
  }
} finally { socket?.close(); browser?.kill(); await server.close() }
