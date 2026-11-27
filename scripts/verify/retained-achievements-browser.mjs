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
const jwt=id=>'header.'+btoa(JSON.stringify({sub:id,exp:4000000000}))+'.signature';
localStorage.setItem('access_token',jwt('biz-preview'));localStorage.setItem('agent_access_token',jwt('preview'));refreshTaskScope();
const now='2026-11-27T03:00:00Z',categories=['analysis','code','animation','paper'];
const names={analysis:'analysis_v2.0.md',code:'main.py',animation:'demo.html',paper:'paper_v2.0.md'};
let rows=['main-active','main-gone'].flatMap((sid,i)=>categories.map(category=>({id:sid+'-'+category,agentId:'preview',sessionId:sid,category,title:i?'城市交通流量预测与信号优化':'多能互补微电网的调度策略',sourcePath:category+'/'+names[category],sourceUpdatedAt:now,fileName:names[category],mainEntry:category+'/'+names[category],size:4096,savedAt:now,deletedAt:null})));
window.fetch=async(raw,options={})=>{
 const url=new URL(raw,location.origin),p=url.pathname;
 if(p.endsWith('/saved'))return Response.json(rows.filter(row=>Boolean(row.deletedAt)===(url.searchParams.get('trash')==='true')));
 if(p.endsWith('/saved/trash')){const b=JSON.parse(options.body);rows.forEach(row=>{if(row.sessionId===b.sessionId)row.deletedAt=b.deleted?now:null});return new Response(null,{status:204})}
 if(p.endsWith('/download')){const row=rows.find(row=>p.includes(row.id)),zip=new JSZip();zip.file(row.mainEntry,row.category==='code'?'import numpy as np\n\n# 最新求解入口\ndef solve(demand, capacity):\n    allocation = np.minimum(demand, capacity)\n    return allocation\n\nprint(solve(np.array([12, 18, 9]), 15))':row.category==='animation'?'<html><body style="font:24px system-ui;padding:32px"><h1>调度结果演示</h1><p>已保存动画预览</p></body></html>':'# 最新分析成果\n\n这是独立保存的成果正文。\n\n原对话清理后仍可查看和下载。');return new Response(await zip.generateAsync({type:'uint8array'}))}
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
 for(let i=0;i<100&&!document.querySelector('.ach-files button');i++)await new Promise(r=>setTimeout(r,40));
 for(let i=0;i<100&&document.querySelector('.achievement-library')?.textContent.includes('正在同步成果');i++)await new Promise(r=>setTimeout(r,40));
 check(document.querySelectorAll('.ach-card').length===2,'保存记录独立于原会话列表');
 check([...document.querySelectorAll('button')].some(el=>el.textContent.includes('返回原对话')),'原对话入口保留');
 check([...document.querySelectorAll('button')].some(el=>el.textContent.includes('带入新对话')),'原对话丢失时提供成果带入入口');
 const first=document.querySelector('.ach-card');
 check(first.querySelectorAll('.ach-files button').length===4,'四类成果均可打开');
 [...first.querySelectorAll('.ach-files button')].find(el=>el.textContent.trim()==='代码').click();
 for(let i=0;i<100&&!document.querySelector('.saved-preview pre');i++)await new Promise(r=>setTimeout(r,40));
 check(document.querySelector('.saved-preview pre')?.textContent.includes('def solve'),'通过保存包读取真实代码预览');
 check(document.querySelector('.saved-preview button')?.textContent.includes('下载成果包'),'成果包下载入口存在');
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
  browser = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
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
  for (const [name, width, reduced] of [['desktop', 1440, false], ['mobile', 390, false], ['reduced', 768, true]]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 1050, deviceScaleFactor: 1, mobile: width < 600 })
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] })
    await call('Page.navigate', { url: 'http://127.0.0.1:5193/.artifacts/verify/retained-achievements-20261127/index.html?case=' + name })
    let verified
    for (let i = 0; i < 200; i++) {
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
    console.log(name + ': PASS (' + JSON.parse(result).checks.length + ' checks)')
  }
} finally { socket?.close(); browser?.kill(); await server.close() }

