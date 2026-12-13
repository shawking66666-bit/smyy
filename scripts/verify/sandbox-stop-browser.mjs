import { browserExecutable } from '../browser-paths.mjs'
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
let releaseConfig,releaseStop,releaseReset,mode='busy',runs=0,pauseStop=false,resetFails=true;
const codeRequests=[];window.sandboxConsoleProbe={codeRequests};
localStorage.setItem('access_token','fixture.'+btoa(JSON.stringify({sub:'fixture',exp:Math.floor(Date.now()/1000)+3600}))+'.fixture');localStorage.setItem('user_id','fixture');
const config=new Promise(r=>releaseConfig=r);
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
window.fetch=async(input,options={})=>{
 const url=typeof input==='string'?input:input.url||String(input);
 if(url.includes('/sandbox/config')){await config;return json({engine:'jupyter',kernelSpec:'python3',jupyterReachable:true})}
 if(url.endsWith('/interrupt')){if(pauseStop)await new Promise(r=>releaseStop=r);return json({status:'interrupted'})}
 if(url.endsWith('/reset')){
  if(resetFails)return json({message:'重置请求失败'},503);
  await new Promise(r=>releaseReset=r);return json({status:'reset'});
 }
 if(url.endsWith('/run')){runs++;codeRequests.push(JSON.parse(options.body).code);if(mode==='busy')return json({code:'SANDBOX_BUSY',message:'沙箱正在执行，请等待当前任务结束或先停止'},409);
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
sandbox.contentLoading=true;await tick();await until(()=>!!document.querySelector('.file-loading [role="progressbar"]'),'file loading progress missing');sandbox.contentLoading=false;await tick();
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
mode='stream';pauseStop=true;await click('运行文件');await until(()=>runs===2,'stream not started');assert(document.querySelector('.toolbar-actions button[aria-label="重置内核"]')?.disabled,'toolbar reset enabled during execution');await click('停止');await until(()=>!!releaseStop,'interrupt not sent');assert(button('正在停止…')?.disabled,'stop acknowledgement is not awaited');releaseStop();await until(()=>!!button('运行文件'),'stop acknowledgement did not restore run');
pauseStop=false;mode='success';await click('运行文件');await until(()=>document.querySelector('.terminal-content')?.textContent.includes('退出码 0'),'run after stop did not finish');assert(runs===3,'unexpected duplicate submissions');
const toolbarReset=()=>document.querySelector('.toolbar-actions button[aria-label="重置内核"]');
assert(toolbarReset(),'toolbar reset missing beside interpreter');
await click('收起输出');toolbarReset().click();await tick();
await until(()=>document.querySelector('.terminal-content')?.textContent.includes('内核重置失败'),'reset failure missing');
assert(document.querySelector('#output-tab').getAttribute('aria-selected')==='true','toolbar reset switched terminal tab');
assert(getComputedStyle(outputPanel()).display!=='none','toolbar reset feedback hidden');
await click('Python 控制台');
resetFails=false;document.querySelector('.console-input button[type="button"]').click();await tick();await until(()=>!!releaseReset,'reset request missing');
assert(button('正在重置…')?.disabled&&button('运行文件')?.disabled&&document.querySelector('#python-command').disabled,'execution enabled before reset acknowledgement');
assert(document.querySelector('.toolbar-actions button[aria-label="正在重置内核"]')?.disabled,'toolbar reset enabled while resetting');
releaseReset();await until(()=>document.querySelector('.terminal-content')?.textContent.includes('内核已重置'),'reset acknowledgement missing');
assert(!button('运行文件').disabled&&!document.querySelector('#python-command').disabled,'execution did not recover after reset');
sandbox.selectedPath=helper;sandbox.content={path:helper,content:sandbox.drafts[helper]};await tick();assert(!!button('运行模块'),'helper presented as a solution entry');assert(document.body.textContent.includes('当前为辅助模块'),'module warning missing');
assert(document.documentElement.scrollWidth<=innerWidth,'horizontal overflow');document.documentElement.dataset.verified='true';
}catch(e){document.documentElement.dataset.error=String(e?.stack||e);document.documentElement.dataset.verified='false';console.error(e)}
</script>`)

const server = await createServer({ define: { 'import.meta.env.VITE_SANDBOX_MODE': JSON.stringify('real') }, server: { host: '127.0.0.1', port: 5199, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/sandbox-stop/profile-*/**'] } } })
await server.listen()
try {
  for (const [name, size, extra] of [['desktop', '1920,1080', []], ['laptop', '1366,768', []], ['mobile', '420,900', []]]) {
    const browser = spawn(browserExecutable(), [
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
      // Real browser input and keyboard defaults: a textarea must preserve newlines
      // and indentation, and Shift+Enter must insert a newline rather than submit.
      const code = "import time\nprint('t0', flush=True)\ntime.sleep(3)\nprint('t3', flush=True)\nfor value in range(2):\n    print(value)"
      const runCount = await evaluate('window.sandboxConsoleProbe.codeRequests.length')
      if (!await evaluate("document.querySelector('#python-command') instanceof HTMLTextAreaElement")) throw Error('Python console must use a textarea')
      await evaluate("document.querySelector('#python-command').focus()")
      await call('Input.insertText', { text: code })
      if (await evaluate("document.querySelector('#python-command').value") !== code) throw Error('Pasted code lost newlines or indentation')
      await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8, text: '\r', unmodifiedText: '\r' })
      await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 8 })
      if (await evaluate("document.querySelector('#python-command').value") !== code + '\n') throw Error('Shift+Enter did not insert a newline')
      await evaluate("for (const extra of [{isComposing:true},{keyCode:229}]) document.querySelector('#python-command').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...extra}))")
      if (await evaluate('window.sandboxConsoleProbe.codeRequests.length') !== runCount) throw Error('Shift+Enter or IME Enter submitted code')
      await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' })
      await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
      for (let i = 0; i < 100; i++) {
        if (await evaluate('window.sandboxConsoleProbe.codeRequests.length') > runCount) break
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      if (await evaluate('window.sandboxConsoleProbe.codeRequests.length') !== runCount + 1) throw Error('Enter did not submit exactly once')
      if (await evaluate('window.sandboxConsoleProbe.codeRequests.at(-1)') !== code) throw Error('Submitted Python block differs from pasted code')
      for (let i = 0; i < 100; i++) {
        if (!await evaluate("document.querySelector('#python-command').disabled")) break
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      await evaluate("document.querySelector('#python-command').focus()")
      await call('Input.insertText', { text: code })
      await evaluate("document.querySelector('[aria-label=\"执行 Python 指令\"]').click()")
      for (let i = 0; i < 100; i++) {
        if (await evaluate('window.sandboxConsoleProbe.codeRequests.length') > runCount + 1) break
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      if (await evaluate('window.sandboxConsoleProbe.codeRequests.length') !== runCount + 2 || await evaluate('window.sandboxConsoleProbe.codeRequests.at(-1)') !== code) throw Error('Console execute button failed to send multiline code')
      if (await evaluate('document.documentElement.scrollWidth > innerWidth')) throw Error('Multiline console caused horizontal overflow')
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
