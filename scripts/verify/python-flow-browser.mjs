import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {createServer} from 'vite'
const out=path.resolve('.artifacts/verify/python-flow')
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'index.html'),String.raw`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>产物路径分析验证（演示数据）</title><style>html,body{margin:0;height:100%}body{display:flex;flex-direction:column}nav{height:52px;box-sizing:border-box;padding:15px 24px;background:white;border-bottom:1px solid #cce4e4;flex:none}#app{flex:1;min-height:0}</style>
<nav>数模演易 · 产物浏览 · 路径分析验证（演示数据）</nav><div id="app"></div>
<script type="module">
import {createApp,nextTick} from 'vue';
import {createPinia,setActivePinia} from 'pinia';
import {createRouter,createMemoryHistory} from 'vue-router';
import ElementPlus from 'element-plus';
import '/src/styles/global.scss';
import ArtifactView from '/src/views/ArtifactView.vue';
import {useSandboxStore} from '/src/stores/sandbox.ts';
import {useProblemSessionStore} from '/src/stores/problemSession.ts';
const assert=(ok,message)=>{if(!ok)throw Error(message)};
const tick=async()=>{await nextTick();await new Promise(r=>requestAnimationFrame(r))};
const click=async text=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===text);assert(b,'Missing '+text);b.click();await tick()};
try{
localStorage.removeItem('smyy.artifact.list-height');localStorage.setItem('smyy.artifact.view','flow');
const pinia=createPinia();setActivePinia(pinia);const sandbox=useSandboxStore();useProblemSessionStore().enterProblem=()=> 'layout-fixture';
const root='artifacts/20261112_D_k7m2q4/';
const codes=Array.from({length:8},(_,i)=>root+'code/src/run_q0'+(i+1)+'_solve.py');
const reports=Array.from({length:100},(_,i)=>root+'results/实验结果_'+String(i+1).padStart(3,'0')+'.md');
const text=Array.from({length:100},(_,i)=>'# 第 '+(i+1)+' 行：产物预览内容').join('\n');
sandbox.tree=[...codes,...reports].map(path=>({name:path.split('/').at(-1),path,type:'file',size:2048}));
const helper=root+'code/src/support/utilities.py';
const helperText='from pathlib import Path\nLOOKUP = {"chosen": "delivered.json", "other": "unrelated.json"}\ndef folder():\n    return Path("output")\ndef acquire():\n    return (Path("data") / "observations.csv").read_text()\ndef publish(which):\n    target = folder() / LOOKUP[which]\n    target.write_text("payload")\n';
sandbox.tree.push({path:helper,name:'utilities.py',type:'file',size:helperText.length});
sandbox.drafts=Object.fromEntries(codes.map(p=>[p,'from support import utilities as toolbox\ntoolbox.acquire()\ntoolbox.publish("chosen")']));
sandbox.drafts[helper]=helperText;
sandbox.selectedPath=codes[0];sandbox.content={path:codes[0],content:text};sandbox.sessionId='layout-fixture';sandbox.problemId='layout-demo';
sandbox.attach=async()=>{};sandbox.refreshTree=async()=>{};sandbox.detach=()=>{};
sandbox.openFile=async(path)=>{sandbox.selectedPath=path;sandbox.content={path,content:text}};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/:pathMatch(.*)*',component:ArtifactView}]});await router.push('/sandbox/artifacts/layout-demo');
let app;function mount(){app=createApp(ArtifactView,{problemId:'layout-demo'});app.use(pinia);app.use(router);app.use(ElementPlus);app.mount('#app')};mount();await tick();
const first=()=>document.querySelector('.p-body');const split=()=>document.querySelector('.artifact-split');
const hidden=selector=>getComputedStyle(document.querySelector(selector)).display==='none';
assert(first().clientHeight>200,'default list too short');assert(document.documentElement.scrollWidth<=innerWidth,'horizontal overflow');
if(innerWidth>1600)assert(document.querySelector('.tree-col').clientHeight>700,'not using desktop height');
await click('文件');assert(document.querySelector('.tree').children.length>=100,'many files missing');assert(first().scrollHeight>first().clientHeight,'list not scrollable');
await click('展开列表');assert(hidden('.artifact-split>.second'),'list expansion failed');assert(first().clientHeight>split().clientHeight-2,'list does not fill panel');
await click('恢复分栏');await click('放大预览');assert(hidden('.artifact-split>.first'),'preview expansion failed');assert(document.querySelector('.preview').clientHeight>split().clientHeight-2,'preview does not fill panel');await click('恢复分栏');
const divider=document.querySelector('.artifact-split>.divider');divider.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}));divider.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));await tick();assert(localStorage.getItem('smyy.artifact.list-height')==='57','ratio not saved');
app.unmount();mount();await tick();assert(document.querySelector('.artifact-split>.divider').getAttribute('aria-valuenow')==='57','ratio not restored');
const oldWidth=document.querySelector('.tree-col').clientWidth;await click('收起环境信息');if(innerWidth>980)assert(document.querySelector('.tree-col').clientWidth>oldWidth+200,'collapse info did not widen panel');
await click('展开列表');await sandbox.openFile(root+'results/实验结果_002.md');await tick();assert(!hidden('.artifact-split>.second'),'new selection did not restore preview');
await click('关闭');assert(first().clientHeight>split().clientHeight-2,'close did not restore list');
await sandbox.openFile(codes[0]);await tick();await click('显示环境信息');await click('流程');
for(let i=0;i<80;i++){if(document.querySelectorAll('.fnode.step').length>=8)break;await new Promise(r=>setTimeout(r,100))};assert(document.querySelectorAll('.fnode.step').length>=8,'missing flow steps');
const firstStep=[...document.querySelectorAll('.fnode.step')].find(n=>n.querySelector('.step-title').textContent.includes('run_q01'));
assert(firstStep.textContent.includes('observations.csv'),'indirect input missing');
assert(firstStep.textContent.includes('delivered.json'),'indirect output missing');
assert(!firstStep.textContent.includes('unrelated.json'),'unselected dictionary branch leaked into caller');
sandbox.drafts[helper]=helperText.replaceAll('delivered.json','refreshed.json');
await click('重新读取');
for(let i=0;i<80;i++){if(document.querySelector('.flow-canvas')?.textContent.includes('refreshed.json'))break;await new Promise(r=>setTimeout(r,100))};
assert(document.querySelector('.flow-canvas').textContent.includes('refreshed.json'),'refresh did not reanalyze edited helper');
window.fixture=sandbox;document.documentElement.dataset.verified='true';
}catch(e){document.documentElement.dataset.error=String(e?.stack||e);document.documentElement.dataset.verified='false';document.body.insertAdjacentHTML('beforeend','<pre id="failure"></pre>');document.querySelector('#failure').textContent=e.stack;console.error(e)}
</script>`)

const server = await createServer({ define: { 'import.meta.env.VITE_SANDBOX_MODE': JSON.stringify('mock') }, server: { host: '127.0.0.1', port: 5198, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/python-flow/profile-*/**'] } } })
await server.listen()
try {
  for (const [name, size, extra] of [['desktop', '1920,1080', []], ['laptop', '1366,768', []], ['mobile', '420,900', []]]) {
    const browser = spawn(browserExecutable(), [
      '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
      '--user-data-dir=' + path.join(out, 'profile-' + name), '--window-size=' + size,
      '--remote-debugging-port=18730', ...extra, 'about:blank',
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    browser.stderr.on('data', data => { stderr += data })
    const timer = setTimeout(() => browser.kill(), 35000)
    let socket
    try {
      let page
      for (let i = 0; i < 80; i++) {
        try { page = await (await fetch('http://127.0.0.1:18730/json/new?about:blank', { method: 'PUT' })).json(); break }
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
      await call('Page.navigate', { url: 'http://127.0.0.1:5198/.artifacts/verify/python-flow/index.html' })
      let verified
      for (let i = 0; i < 200; i++) {
        verified = await evaluate('document.documentElement.dataset.verified')
        if (verified) break
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      if (verified !== 'true') throw Error('Fixture failed: ' + await evaluate("document.querySelector('#failure')?.textContent || document.documentElement.dataset.error || document.body.innerText"))
      const point = await evaluate("(()=>{const r=document.querySelector('.artifact-split>.divider').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()")
      const before = await evaluate("document.querySelector('.p-body').clientHeight")
      await call('Input.dispatchMouseEvent', { type:'mousePressed', ...point, button:'left', clickCount:1 })
      await call('Input.dispatchMouseEvent', { type:'mouseMoved', x:point.x, y:point.y+60, button:'left', buttons:1 })
      await call('Input.dispatchMouseEvent', { type:'mouseReleased', x:point.x, y:point.y+60, button:'left', clickCount:1 })
      await new Promise(resolve=>setTimeout(resolve,100))
      const after = await evaluate("document.querySelector('.p-body').clientHeight")
      if (after < before + 35) throw Error('Pointer resize failed: '+before+' -> '+after)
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
