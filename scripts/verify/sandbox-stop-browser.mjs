import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {createServer} from 'vite'
const out=path.resolve('.artifacts/verify/sandbox-stop')
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'index.html'),String.raw`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>沙箱停止验证（模拟后端）</title>
<style>html,body{margin:0;height:100%}body{display:flex;flex-direction:column}nav{height:48px;padding:12px;box-sizing:border-box;flex:none}#app{flex:1;min-height:0}</style>
<nav>沙箱停止与辅助模块提示 · 模拟后端验证</nav><div id="app"></div><script type="module">
import {createApp,nextTick} from 'vue';import {createPinia,setActivePinia} from 'pinia';import {createRouter,createMemoryHistory} from 'vue-router';import ElementPlus from 'element-plus';
import '/src/styles/global.scss';import FileEditorView from '/src/views/FileEditorView.vue';import {useSandboxStore} from '/src/stores/sandbox.ts';import {useProblemSessionStore} from '/src/stores/problemSession.ts';
const assert=(v,m)=>{if(!v)throw Error(m)};
const tick=async()=>{await nextTick();await new Promise(r=>requestAnimationFrame(r))};
const until=async(fn,m)=>{for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,20))}throw Error(m)};
const button=t=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===t);
const click=async t=>{assert(button(t),'missing '+t);button(t).click();await tick()};
try{
let releaseConfig,releaseStop,mode='busy',runs=0,pauseStop=false;
localStorage.setItem('access_token','fixture.'+btoa(JSON.stringify({sub:'fixture',exp:Math.floor(Date.now()/1000)+3600}))+'.fixture');localStorage.setItem('user_id','fixture');
const config=new Promise(r=>releaseConfig=r);
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
window.fetch=async(input,options={})=>{
 const url=typeof input==='string'?input:input.url||String(input);
 if(url.includes('/sandbox/config')){await config;return json({engine:'jupyter',kernelSpec:'python3',jupyterReachable:true})}
 if(url.endsWith('/interrupt')){if(pauseStop)await new Promise(r=>releaseStop=r);return json({status:'interrupted'})}
 if(url.endsWith('/run')){runs++;if(mode==='busy')return json({code:'SANDBOX_BUSY',message:'沙箱正在执行，请等待当前任务结束或先停止'},409);
  return mode==='success'?new Response('data: {"type":"done","status":"ok"}\n',{headers:{'Content-Type':'text/event-stream'}}):new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('data: {"type":"status","text":"正在启动内核…"}\n'))}}),{headers:{'Content-Type':'text/event-stream'}})}
 if(url.includes('/workspace'))return json({files:[],count:0,totalBytes:0,protoId:'stop-test'});
 return json([]);
};
const pinia=createPinia();setActivePinia(pinia);const sandbox=useSandboxStore();useProblemSessionStore().enterProblem=()=> 'stop-fixture';
const entry='artifacts/run/code/src/run_q01.py',helper='artifacts/run/code/src/common/tools.py';
sandbox.tree=[entry,helper].map(p=>({name:p.split('/').at(-1),path:p,type:'file',size:20}));sandbox.drafts={[entry]:'print(1)',[helper]:'from .checks import VALUE'};
sandbox.sessionId='stop-fixture';sandbox.problemId='stop-test';sandbox.selectedPath=entry;sandbox.content={path:entry,content:'print(1)'};
sandbox.attach=async()=>{};sandbox.refreshTree=async()=>{};sandbox.detach=()=>{};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:FileEditorView}]});await router.push('/sandbox/editor/stop-test');
createApp(FileEditorView,{problemId:'stop-test'}).use(pinia).use(router).use(ElementPlus).mount('#app');await tick();
sandbox.editContent('print(2)');await tick();assert(document.querySelector('.edit-state')?.textContent.includes('未保存'),'dirty state missing');
sandbox.saving=true;await tick();assert(document.querySelector('.edit-state')?.textContent.includes('保存中'),'saving state missing');sandbox.saving=false;
await click('还原');assert(!document.querySelector('.edit-state'),'reverted file still marked dirty');
sandbox.contentLoading=true;await tick();await until(()=>!!document.querySelector('.file-loading progress:not([value])'),'file loading progress missing');sandbox.contentLoading=false;await tick();
const outputPanel=()=>document.querySelector('#editor-output').parentElement;
const outputDivider=()=>document.querySelector('#editor-output').closest('.ide-split').querySelector(':scope > .divider');
const ratio=outputDivider().getAttribute('aria-valuenow');
await click('Python 控制台');await click('收起输出');assert(getComputedStyle(outputPanel()).display==='none','output did not collapse');
assert(button('显示输出').getAttribute('aria-expanded')==='false','collapsed trigger state incorrect');
await click('显示输出');assert(getComputedStyle(outputPanel()).display!=='none','output did not restore');
assert(document.querySelector('#console-tab').getAttribute('aria-selected')==='true','restoring output changed terminal tab');
assert(outputDivider().getAttribute('aria-valuenow')===ratio,'restoring output changed split ratio');
await click('运行输出');await click('收起输出');
await click('运行文件');await tick();assert(getComputedStyle(outputPanel()).display!=='none','running did not reveal output');await click('停止');releaseConfig();await new Promise(r=>setTimeout(r,100));assert(runs===0,'cancelled preparation submitted a run');
await click('运行文件');await until(()=>!!button('停止后台任务'),'busy failure has no recovery control');assert(runs===1,'busy request missing');await click('停止后台任务');await until(()=>!!button('运行文件'),'busy recovery did not finish');
mode='stream';pauseStop=true;await click('运行文件');await until(()=>runs===2,'stream not started');await click('停止');await until(()=>!!releaseStop,'interrupt not sent');assert(button('正在停止…')?.disabled,'stop acknowledgement is not awaited');releaseStop();await until(()=>!!button('运行文件'),'stop acknowledgement did not restore run');
pauseStop=false;mode='success';await click('运行文件');await until(()=>document.querySelector('.terminal-content')?.textContent.includes('退出码 0'),'run after stop did not finish');assert(runs===3,'unexpected duplicate submissions');
sandbox.selectedPath=helper;sandbox.content={path:helper,content:sandbox.drafts[helper]};await tick();assert(!!button('运行模块'),'helper presented as a solution entry');assert(document.body.textContent.includes('当前为辅助模块'),'module warning missing');
assert(document.documentElement.scrollWidth<=innerWidth,'horizontal overflow');document.documentElement.dataset.verified='true';
}catch(e){document.documentElement.dataset.error=String(e?.stack||e);document.documentElement.dataset.verified='false';console.error(e)}
</script>`)

const server = await createServer({ define: { 'import.meta.env.VITE_SANDBOX_MODE': JSON.stringify('real') }, server: { host: '127.0.0.1', port: 5199, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/sandbox-stop/profile-*/**'] } } })
await server.listen()
try {
  for (const [name, size, extra] of [['desktop', '1920,1080', []], ['laptop', '1366,768', []], ['mobile', '420,900', []]]) {
    const browser = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
      '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
      '--user-data-dir=' + path.join(out, 'profile-' + name), '--window-size=' + size,
      '--remote-debugging-port=18731', ...extra, 'about:blank',
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    browser.stderr.on('data', data => { stderr += data })
    const timer = setTimeout(() => browser.kill(), 35000)
    let socket
    try {
      let page
      for (let i = 0; i < 80; i++) {
        try { page = await (await fetch('http://127.0.0.1:18731/json/new?about:blank', { method: 'PUT' })).json(); break }
        catch { await new Promise(resolve => setTimeout(resolve, 100)) }
      }
      if (!page?.webSocketDebuggerUrl) throw Error('Browser debugging endpoint unavailable')
      socket = new WebSocket(page.webSocketDebuggerUrl)
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
      let id = 0
      const pending = new Map()
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data)
        if (!message.id) { if (message.method === 'Runtime.exceptionThrown' || (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error')) console.error(JSON.stringify(message.params)); return }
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
      const evaluate = async expression => (await call('Runtime.evaluate', { expression, returnByValue: true })).result.value
      await call('Runtime.enable')
      await call('Page.enable')
      const [width, height] = size.split(',').map(Number)
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: name === 'mobile' })
      if (name === 'reduced') await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
      await call('Page.navigate', { url: 'http://127.0.0.1:5199/.artifacts/verify/sandbox-stop/index.html' })
      let verified
      for (let i = 0; i < 200; i++) {
        verified = await evaluate('document.documentElement.dataset.verified')
        if (verified) break
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      if (verified !== 'true') throw Error('Fixture failed: ' + await evaluate("document.querySelector('#failure')?.textContent || document.documentElement.dataset.error || document.body.innerText"))
      const dom = await evaluate('document.documentElement.outerHTML')
      fs.writeFileSync(path.join(out, name + '.html'), dom)
      const screenshot = await call('Page.captureScreenshot', { format: 'png' })
      fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(screenshot.data, 'base64'))
      fs.writeFileSync(path.join(out, name + '.log'), stderr)
      if (verified !== 'true') throw Error('Browser verification failed: ' + name)
      if (await evaluate('innerWidth') !== width) throw Error('Incorrect browser viewport: ' + name)
      console.log(name + ': PASS (' + width + 'px)')
      await call('Browser.close')
    } finally { socket?.close(); browser.kill(); clearTimeout(timer) }
  }
} finally { await server.close() }
