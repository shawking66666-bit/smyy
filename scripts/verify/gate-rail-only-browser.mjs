import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const out = path.resolve(import.meta.dirname, '../../.artifacts/verify/gate-rail-only')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'index.html'), String.raw`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>闸门右栏验证</title>
<style>body{font-family: sans-serif;margin:24px;color:#172b4d}main{display:grid;grid-template-columns:1fr 1fr;gap:24px}.gate-card{border:1px solid #abc;padding:16px;border-radius:12px}button{margin:8px;padding:8px}pre{white-space:pre-wrap}@media(max-width:600px){main{grid-template-columns:1fr}}</style>
<main><section><h2>对话</h2><div id="chat"><div class="msg ai"><div class="txt"><p>模型与求解说明保留</p></div></div></div></section><aside id="wrail"><h2>闸门</h2><div id="rail-gate-list"></div></aside></main><pre id="result">验证中</pre>
<script type="module">
import { syncGate, clearChatGateCards } from '/src/legacy/prototype/workbench/gates.ts';
import { railGateOpen } from '/src/legacy/prototype/workbench/rail.ts';
import { state } from '/src/legacy/prototype/shared/state.ts';
const checks=[],assert=(value,label)=>{if(!value)throw Error(label);checks.push(label)};
const chat=document.querySelector('#chat'),rail=document.querySelector('#rail-gate-list');
let current={interruptId:'approval',title:'执行计划需要你的确认',message:'按已确认模型继续',planApproval:true,fields:[]},submits=0;
let release;
const H={gate:()=>current,gateSubmit:values=>{submits++;assert(values.approved===true,'审批值按原协议提交');return new Promise(resolve=>{release=resolve})}};
try{
 state.view='work';
 rail.remove();syncGate(chat,H);
 assert(!chat.querySelector('.gate-card'),'右栏未挂载时不向对话回退');
 railGateOpen({html:'<div class="gate-card">旧流程确认</div>'},{key:'old'});
 assert(!chat.querySelector('.gate-card'),'旧流程入口也不向对话回退');
 document.querySelector('#wrail').appendChild(rail);syncGate(chat,H);syncGate(chat,H);
 assert(rail.querySelectorAll('.gate-card').length===1&&!chat.querySelector('.gate-card'),'右栏恢复后仅显示一张审批卡');
 const approve=rail.querySelector('[data-act="approve"]');approve.click();approve.click();syncGate(chat,H);
 assert(submits===1,'连续点击与轮询只提交一次');release({ok:true});await Promise.resolve();
 assert(rail.querySelector('.gate-card.done'),'提交成功后右栏保留回执');
 current={interruptId:'form',title:'选择模型',message:'请选择',submitLabel:'提交选择',fields:[{key:'model',label:'模型',kind:'radio-group',required:true,options:['线性规划']}]};
 syncGate(chat,H);
 assert(rail.querySelectorAll('.gate-card:not([data-gate-leaving])').length===1&&rail.querySelector('input[data-key="model"]'),'下一张普通表单仍只在右栏显示');
 assert(rail.textContent.includes('线性规划')&&rail.querySelector('[data-act="submit"]').textContent==='提交选择','表单选项及提交文案正确');
 chat.insertAdjacentHTML('beforeend','<div class="msg ai" id="mixed"><p>已有结果说明</p><div class="gate-card">旧卡片</div></div><div class="msg ai" id="only"><div class="gate-card">旧审批</div></div><div class="msg ai" id="live"><div class="lv-stream"></div><div class="gate-card">旧卡片</div></div><div class="msg ai" id="empty-live"><div class="lv-stream"></div></div>');
 clearChatGateCards(chat);
 assert(!chat.querySelector('.gate-card')&&chat.textContent.includes('已有结果说明'),'清理旧快照只移除闸门，保留同条消息的正文');
 assert(!document.querySelector('#only')&&document.querySelector('#live')&&document.querySelector('#empty-live'),'清理卡片空壳且保留运行容器');
 assert(rail.querySelector('.gate-card'),'清理对话不影响右栏闸门');
 assert(document.documentElement.scrollWidth<=innerWidth,'无横向溢出');
 document.querySelector('#result').textContent=checks.join('\n');document.documentElement.dataset.verified='true';
}catch(error){document.querySelector('#result').textContent=error.stack;document.documentElement.dataset.verified='false'}
</script>`)

const server = await createServer({ server: { host: '127.0.0.1', port: 5181, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/gate-rail-only/profile-*/**'] } } })
await server.listen()
try {
  for (const [name, size, extra] of [['desktop', '1000,900', []], ['mobile', '420,1000', []],
    ['reduced', '1000,900', ['--force-prefers-reduced-motion']]]) {
    const debugPort = { desktop: 18745, mobile: 18746, reduced: 18747 }[name]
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
      socket.onclose = () => { for (const waiter of pending.values()) waiter.reject(Error('Browser closed')); pending.clear() }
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
      await call('Page.navigate', { url: 'http://127.0.0.1:5181/.artifacts/verify/gate-rail-only/index.html' })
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
    } finally { socket?.close(); browser.kill(); clearTimeout(timer) }
  }
} finally { await server.close() }
