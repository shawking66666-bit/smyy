import { browserExecutable } from '../browser-paths.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const out = path.resolve('.artifacts/verify/workspace-context-20261125')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'index.html'), String.raw`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>工作台与沙箱输入体验验证</title>
<div id="fixture"></div><pre id="result">正在验证</pre>
<style>body{padding:24px}#fixture{max-width:1000px;margin:auto}.sample{position:relative;margin:24px 0}.sample .composer-bar{position:static!important;padding:0!important;margin:0!important}.sample .cw{max-width:100%!important;margin:0!important}.sample .chat{min-height:340px}h2{font-size:18px}#result{white-space:pre-wrap}@media(max-width:600px){body{padding:8px}}</style>
<script type="module">
import {createApp,h,nextTick} from 'vue';
import {createPinia} from 'pinia';
import {createRouter,createMemoryHistory} from 'vue-router';
import MainComposer from '/src/components/workbench/WorkChatComposer.vue';
import ChatPanel from '/src/components/sandbox/ChatPanel.vue';
import {useSandboxStore} from '/src/stores/sandbox.ts';
import {mountPrototypeCss} from '/src/styles/prototypeCss.ts';
import '/src/styles/global.scss';
const checks=[],check=(ok,label)=>{if(!ok)throw Error(label);checks.push(label)};
const key=(el,init)=>{const event=new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...init});el.dispatchEvent(event);return event};
try{
 mountPrototypeCss();
 const pinia=createPinia(),router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}}]});
 await router.push('/');await router.isReady();
 const app=createApp({render:()=>h('div',[
   h('section',{class:'sample smyy-proto',id:'main-sample'},[h('h2','工作台'),h(MainComposer)]),
   h('section',{class:'sample',id:'sandbox-sample'},[h('h2','沙箱'),h(ChatPanel,{prefill:'检查数据'})])])});
 app.use(pinia).use(router).mount('#fixture');await nextTick();
 const sandbox=useSandboxStore(pinia),sent=[];
 sandbox.problemId='composer-verify';sandbox.send=async text=>{sent.push(text)};
 const main=document.querySelector('#work-input'),field=document.querySelector('#sandbox-sample textarea.input');
 const shells=[main.closest('.composer'),field.closest('.sandbox-composer')];
 for(const [i,input] of [main,field].entries()){
   input.focus();await nextTick();await new Promise(resolve=>setTimeout(resolve,220));
   const outer=getComputedStyle(shells[i]),inner=getComputedStyle(input);
   check(outer.borderTopColor==='rgb(18, 165, 148)'&&outer.boxShadow!=='none','输入区 '+i+' 使用青绿外框焦点');
   check(inner.outlineStyle==='none'&&inner.borderTopWidth==='0px','输入区 '+i+' 没有内部焦点横线');
   check(key(input,{isComposing:true}).defaultPrevented,'输入区 '+i+' 在输入法确认时阻止默认换行');
   check(key(input,{keyCode:229}).defaultPrevented,'输入区 '+i+' 保留 229 输入法兼容');
   check(!key(input,{shiftKey:true}).defaultPrevented,'输入区 '+i+' 保留 Shift+Enter 换行');
 }
 await nextTick();check(sent.length===0,'输入法确认不会发送沙箱消息');
 check(!document.querySelector('#main-sample .composer-note.error'),'输入法确认不触发主站提交');
 key(main,{});await nextTick();check(!!document.querySelector('#main-sample .composer-note.error'),'主站普通 Enter 调用提交并显示空消息提示');
 key(field,{});await nextTick();check(sent.length===1&&sent[0]==='检查数据','沙箱普通 Enter 只发送一次');
 check(document.querySelector('#sandbox-sample .primary').disabled,'沙箱发送后空草稿按钮禁用');
 const buttons=[document.querySelector('#main-sample .btn-send'),document.querySelector('#sandbox-sample .primary')];
 check(buttons.every(button=>getComputedStyle(button).backgroundColor==='rgb(18, 165, 148)'),'两个发送按钮共用青绿主色');
 check(buttons.every(button=>button.getBoundingClientRect().height>=40),'两个发送按钮具有相同最小操作高度');
 sandbox.state='running';await nextTick();
 check(!!document.querySelector('#sandbox-sample .actions .btn:not(.primary) svg'),'运行时停止按钮带图标和文字');
 sandbox.state='idle';await nextTick();
 await new Promise(resolve=>setTimeout(resolve,250));
 check(!document.querySelector('#sandbox-sample .actions .btn:not(.primary)'),'停止按钮在运行结束后退出');
 if(matchMedia('(prefers-reduced-motion: reduce)').matches){
   check(shells.every(el=>getComputedStyle(el).transitionDuration==='0s'),'减少动态效果时取消外框过渡');
 }
 check(document.documentElement.scrollWidth<=innerWidth,'当前视口无横向溢出');
 window.composerChecks=checks;document.querySelector('#result').textContent=JSON.stringify({passed:true,checks},null,2);
 document.documentElement.dataset.verified='true';
}catch(error){document.querySelector('#result').textContent=error.stack;document.documentElement.dataset.verified='false'}
</script>`)

const server = await createServer({ server: { host: '127.0.0.1', port: 5190, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/workspace-context-20261125/profile-*/**'] } } })
await server.listen()
let browser, socket
try {
  browser = spawn(browserExecutable(), [
    '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + fs.mkdtempSync(path.join(out, 'profile-')), '--remote-debugging-port=18740', 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' })
  let page
  for (let i = 0; i < 80; i++) {
    try { page = await (await fetch('http://127.0.0.1:18740/json/new?about:blank', { method: 'PUT' })).json(); break }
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
    await call('Page.navigate', { url: 'http://127.0.0.1:5190/.artifacts/verify/workspace-context-20261125/index.html?case=' + name })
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
