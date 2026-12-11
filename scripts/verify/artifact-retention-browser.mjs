import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const out = path.resolve(import.meta.dirname, '../../.artifacts/verify/artifact-retention')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>主要产物验证</title>
<style>body{margin:24px;background:#f8fafc;font-family:'Microsoft YaHei',sans-serif}main{max-width:760px;margin:auto}h1{font-size:22px;color:#0f172a}#result{white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;color:#475569}</style>
<main><h1>任务产物</h1><section id="wall" class="art-card"></section><pre id="result">正在验证</pre></main><script type="module">
import {artifactMount,artifactRefresh,artifactReset} from '/src/utils/analysis/artifact/index.ts';
import {beginTask,setTaskCase,setTaskThread,removeTask} from '/src/stores/tasks.ts';
import {refreshTaskScope} from '/src/stores/taskScope.ts';
const assert=(ok,message)=>{if(!ok)throw Error(message)};
const wait=()=>new Promise(resolve=>setTimeout(resolve,220));
const make=(p,t=100)=>({type:'file',name:p.split('/').pop(),path:p,size:18000,updatedAt:t});
let paths=['analysis/analysis_v1.0.md','animation/q01_demo_v1.0.html','code/q01/main_v1.0.py','results/q01/curve_v1.0.png','paper/paper_v1.0.docx'];
let tree=[...paths.map(p=>make('artifacts/case/'+p)),...paths.map(p=>make('sub-copy/artifacts/case/'+p,1)),
  ...Array.from({length:290},(_,i)=>make('artifacts/case/logs/probe_'+i+'.txt'))];
let fail=false;
const originalFetch=window.fetch;
window.fetch=async(input,options)=>{const url=new URL(typeof input==='string'?input:input.url,location.origin);
  if(url.pathname.endsWith('/artifacts')){if(fail)throw Error('fixture offline');return Response.json(tree)}
  if(url.pathname.endsWith('/run-status'))return Response.json({running:false,pendingWork:false});
  if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/agent-auth/'))throw Error('Unexpected fixture API '+url.pathname);
  return originalFetch(input,options)};
const token='header.'+btoa(JSON.stringify({userId:'artifact-retention-browser',exp:4000000000}))+'.signature';
localStorage.clear();sessionStorage.clear();
localStorage.setItem('access_token',token);localStorage.setItem('agent_access_token',token);refreshTaskScope();
const task=beginTask({title:'产物筛选验证',protoId:'',fromDetail:false});setTaskCase(task.id,'retention-case');assert(setTaskThread(task.id,'retention-'+crypto.randomUUID()),'测试任务必须成功绑定独立会话');
const box=document.querySelector('#wall');
try {
  artifactMount(box,'retention-case');await artifactRefresh(box,'retention-case');await wait();
  const cards=()=>[...box.querySelectorAll('.art-grid > [data-art-key]')];
  assert(cards().length===5,'300 个原始文件应收敛为 5 个主要产物');
  assert(box.querySelector('.art-count').textContent==='5 项','总数必须为去重后数量');
  const analysis=cards()[0];
  await artifactRefresh(box,'retention-case');assert(cards()[0]===analysis,'未更新卡片应保留 DOM 身份');
  box.querySelector('[data-art-filter="code"]').click();await wait();assert(cards().length===1,'代码筛选应只显示一张');
  const key=cards()[0].dataset.artKey;
  tree.push(make('sub-new/artifacts/case/code/q01/main_v2.0.py',200));
  await artifactRefresh(box,'retention-case');await wait();
  assert(box.querySelector('[data-art-filter="code"]').getAttribute('aria-pressed')==='true','刷新不应重置筛选');
  assert(cards().length===1&&cards()[0].querySelector('[data-path]').dataset.path.endsWith('main_v2.0.py'),'新版本必须替换旧入口');
  assert(cards()[0].dataset.artKey===key,'版本更新应沿用文件身份');
  box.querySelector('[data-art-filter="all"]').click();await wait();assert(cards().length===5,'切回全部仍为五项');
  assert(document.documentElement.scrollWidth<=window.innerWidth,'窄屏不能横向溢出');
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)assert(box.getAnimations({subtree:true}).length===0,'减少动态模式必须停用动画');
  fail=true;await artifactRefresh(box,'retention-case');assert(box.textContent.includes('产物清单没读到')&&box.textContent.includes('无法连接后端'),'错误必须可见');
  assert(box.querySelector('.art-count').textContent==='5 项','刷新失败仍保留最后成功数量');
  fail=false;await artifactRefresh(box,'retention-case');await wait();
  document.documentElement.dataset.verified='true';
  document.querySelector('#result').textContent=['通过 300 个原始文件过滤为 5 项','分析 动画 代码 结果 论文','筛选 刷新 版本替换 DOM 复用 错误恢复 窄屏 减少动态效果'].join(String.fromCharCode(10));
}catch(error){document.documentElement.dataset.verified='false';document.querySelector('#result').textContent=error.stack;console.error(error)}
finally{artifactMount(null);removeTask(task.id)}
</script>`)

const server = await createServer({ server: { host: '127.0.0.1', port: 5181, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/artifact-retention/profile-*/**'] } } })
await server.listen()
try {
  for (const [name, size, extra] of [['desktop', '1000,900', []], ['mobile', '420,1000', []],
    ['reduced', '1000,900', ['--force-prefers-reduced-motion']]]) {
    const browser = spawn(browserExecutable(), [
      '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
      '--user-data-dir=' + path.join(out, 'profile-' + name), '--window-size=' + size,
      '--remote-debugging-port=18723', ...extra, 'about:blank',
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    browser.stderr.on('data', data => { stderr += data })
    const timer = setTimeout(() => browser.kill(), 35000)
    let socket
    try {
      let page
      for (let i = 0; i < 80; i++) {
        try { page = await (await fetch('http://127.0.0.1:18723/json/new?about:blank', { method: 'PUT' })).json(); break }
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
      await call('Page.navigate', { url: 'http://127.0.0.1:5181/.artifacts/verify/artifact-retention/index.html' })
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
