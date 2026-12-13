import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'
const out = path.resolve(import.meta.dirname, '../../.artifacts/verify/mine-library')
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'index.html'), String.raw`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>#result{white-space:pre-wrap;overflow-wrap:anywhere}</style><div id="app" class="smyy-proto"></div><pre id="result"></pre><script type="module">
import {createApp,nextTick} from 'vue';
import {createRouter,createMemoryHistory} from 'vue-router';
import MineLibrary from '/src/components/MineLibrary.vue';
import '/src/styles/global.scss';import '/src/styles/prototype.scss';
import {refreshTaskScope} from '/src/stores/taskScope.ts';
const token='header.'+btoa(JSON.stringify({sub:'mine-browser',exp:4000000000}))+'.signature';
localStorage.setItem('access_token',token);localStorage.setItem('agent_access_token',token);refreshTaskScope();
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};const wait=ms=>new Promise(r=>setTimeout(r,ms));
const file=(p,t=100)=>({type:'file',name:p.split('/').pop(),path:'custom/case/'+p,size:2048,updatedAt:t});
const files=['analysis/analysis_v2.0.md','animation/demo.html','code/q01/main.py','results/q01/result.xlsx','paper/paper_v2.0.md','truth/state.json','qa/selftest.json','analysis/analysis_v1.0.md'];
let share=false,fail=false;let downloaded='';
HTMLAnchorElement.prototype.click=function(){};
window.fetch=async(raw,options={})=>{const u=new URL(raw,location.origin);if(!u.pathname.startsWith('/api/'))return fetch(raw,options);
if(u.pathname.endsWith('/achievements/deleted'))return Response.json([]);
if(u.pathname.endsWith('/sessions'))return Response.json([{sessionId:'main-browser',title:'（站点自动消息）我接下来要给你一道数学建模题',updatedAt:'2026-11-05T09:52:06'}]);
if(u.pathname.endsWith('/progress'))return Response.json({phase:'S3',nextAction:'CONTINUE'});
if(u.pathname.endsWith('/extensions')){if(options.method==='PUT'){await wait(150);if(fail)return Response.json({message:'保存失败'},{status:503});share=JSON.parse(options.body).entries[0].value==='true';}return Response.json({entries:[{key:'smyy.workbench',value:JSON.stringify({v:1,updatedAt:100,title:'原始题面',displayTitle:'城市交通流预测与信号优化研究',protoId:'',fromDetail:false})},{key:'isPublic',value:String(share)}]});}
if(u.pathname.endsWith('/artifacts'))return Response.json(files.map(p=>file(p)));
if(u.pathname.endsWith('/content'))return Response.json({content:'# 全局分析\n用于验证真实组件预览',path:u.searchParams.get('path')});
if(u.pathname.endsWith('/download')){downloaded=u.searchParams.get('path');return new Response('test file');}
throw Error('unexpected '+u.pathname);};
try{
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{template:'<div/>'}},{path:'/work',component:{template:'<div/>'}}]});await router.push('/');await router.isReady();createApp(MineLibrary).use(router).mount('#app');
for(let i=0;i<80&&!document.querySelector('.achievement-row');i++)await wait(100);
assert(document.querySelector('.achievement-task-title').textContent==='城市交通流预测与信号优化研究','同步显示题名');
document.querySelector('.achievement-row').click();await wait(450);
assert(document.querySelectorAll('.achievement-file').length===5,'主要产物过滤和去重');
const sw=()=>document.querySelector('[role=switch]');assert(sw().getAttribute('aria-checked')==='false','初始私有');sw().click();await wait(10);assert(sw().getAttribute('aria-disabled')==='true','保存中禁用');await wait(400);assert(sw().getAttribute('aria-checked')==='true','分享开启');
fail=true;sw().click();await wait(400);assert(sw().getAttribute('aria-checked')==='true','失败保留状态');fail=false;sw().click();await wait(400);assert(sw().getAttribute('aria-checked')==='false','关闭分享');
const codeTab=[...document.querySelectorAll('.mini-tab')].find(e=>e.textContent.startsWith('代码'));codeTab.click();await wait(450);assert(document.querySelectorAll('.achievement-file').length===1,'代码分类');assert(document.querySelector('.achievement-file-name').textContent.includes('问题一代码'),'中文短名');
document.querySelector('.achievement-download').click();await wait(150);assert(downloaded==='custom/case/code/q01/main.py','下载保留真实路径');
document.querySelector('.mini-tab').click();await wait(450);
const cards=[...document.querySelectorAll('.achievement-file')];assert(new Set(cards.map(e=>Math.round(e.getBoundingClientRect().width))).size===1,'等宽卡片');
assert(document.documentElement.scrollWidth<=innerWidth,'页面不横向溢出');assert(getComputedStyle(sw(),'::before').content==='none','开关隔离旧样式');
document.documentElement.dataset.verified='true';document.querySelector('#result').textContent='通过 标题同步 过滤 分类 分享开关失败与恢复 下载真实路径 等宽卡片 无横向溢出';
}catch(e){document.documentElement.dataset.verified='false';document.querySelector('#result').textContent=e.stack;console.error(e)}
</script>`);
const server = await createServer({ server: { host: '127.0.0.1', port: 5187, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/mine-library/profile-*/**'] } } })
await server.listen()
try {
  for (const [name, size, extra] of [['desktop', '1000,900', []], ['mobile', '420,1000', []],
    ['reduced', '1000,900', ['--force-prefers-reduced-motion']]]) {
    const debugPort = name === 'desktop' ? 18737 : name === 'mobile' ? 18738 : 18739
    const browser = spawn(browserExecutable(), [
      '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
      '--user-data-dir=' + path.join(out, 'profile-' + name), '--window-size=' + size,
      '--remote-debugging-port=' + debugPort, ...extra, 'about:blank',
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    browser.stderr.on('data', data => { stderr += data })
    const timer = setTimeout(() => browser.kill(), 35000)
    let socket
    try {
      let page
      for (let i = 0; i < 80; i++) {
        try { page = await (await fetch('http://127.0.0.1:' + debugPort + '/json/new?about:blank', { method: 'PUT' })).json(); break }
        catch { await new Promise(resolve => setTimeout(resolve, 100)) }
      }
      if (!page?.webSocketDebuggerUrl) throw Error('Browser debugging endpoint unavailable')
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
      const evaluate = async expression => (await call('Runtime.evaluate', { expression, returnByValue: true })).result.value
      await call('Page.enable')
      const [width, height] = size.split(',').map(Number)
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: name === 'mobile' })
      if (name === 'reduced') await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
      await call('Page.navigate', { url: 'http://127.0.0.1:5187/.artifacts/verify/mine-library/index.html' })
      let verified
      for (let i = 0; i < 200; i++) {
        verified = await evaluate('document.documentElement.dataset.verified')
        if (verified) break
        await new Promise(resolve => setTimeout(resolve, 100))
      }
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
