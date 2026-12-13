import { browserExecutable } from '../browser-paths.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const out = path.resolve('.artifacts/verify/chat-queue-reconnect-20261210')
fs.mkdirSync(out, { recursive: true })
// Exercise the production composer, bridge and queue; simulate only the remote agent boundary.
fs.writeFileSync(path.join(out, 'index.html'), String.raw`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>工作台消息与恢复连接验证</title><div id="fixture"></div><pre id="result">正在验证</pre>
<style>body{margin:0;padding:20px;background:#f1f9f9}#fixture{max-width:1000px;margin:auto}.sample .composer-bar{position:static!important;margin:0!important;padding:0!important}.sample .cw{max-width:100%!important}.sample #stream-in{min-height:100px}#result{white-space:pre-wrap;font-size:12px}@media(max-width:600px){body{padding:8px}}</style>
<script type="module">
import {createApp,h,nextTick} from 'vue';
import {createRouter,createMemoryHistory} from 'vue-router';
import Composer from '/src/components/workbench/WorkChatComposer.vue';
import {createAnalysisHooks} from '/src/legacy/bridge/analysisHooks.ts';
import {setPrototypeAnalysisHooks} from '/src/legacy/prototype/hooks.ts';
import {beginTask,setTaskThread,setTaskCase} from '/src/stores/tasks.ts';
import {refreshTaskScope} from '/src/stores/taskScope.ts';
import {state} from '/src/legacy/prototype/shared/state.ts';
import {resolveCase} from '/src/stores/analysis.ts';
import {mountPrototypeCss} from '/src/styles/prototypeCss.ts';
import '/src/styles/global.scss';
const checks=[],check=(ok,label)=>{if(!ok)throw Error(label);checks.push(label)};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn){for(let i=0;i<80;i++){if(fn())return;await wait(50)}throw Error('等待组件状态超时')}
const remote={mode:'busy',interrupts:0,sent:[],recoveries:0,requests:[],fail:false,loseAck:false,revision:0,items:[],commands:new Map()};
const fetchOriginal=window.fetch.bind(window);
window.fetch=async(input,init={})=>{
 const url=new URL(typeof input==='string'?input:input.url,location.href),p=url.pathname;
 if(!p.startsWith('/api/')&&!p.startsWith('/agui/'))return fetchOriginal(input,init);
 remote.requests.push([init.method||'GET',p]);
 if(remote.fail)throw Error('模拟网络断开');
 const json=data=>new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}});
 const snapshot=()=>({revision:remote.revision,autoDrain:true,pauseReason:null,items:remote.items});
 if(p.endsWith('/input-queue'))return json(snapshot());
 if(p.endsWith('/input-queue/commands')){
  const cmd=JSON.parse(init.body);
  if(remote.commands.has(cmd.commandId))return json({ack:'duplicate',snapshot:snapshot()});
  if(cmd.baseRevision!==remote.revision)return json({ack:'stale',snapshot:snapshot()});
  const id=cmd.payload.queueItemId;
  if(cmd.type==='enqueue')remote.items.push({queueItemId:cmd.commandId,text:cmd.payload.blocks.map(b=>b.text).join('\n'),blocks:cmd.payload.blocks,dispatchState:'queued'});
  if(cmd.type==='edit')remote.items.find(i=>i.queueItemId===id).text=cmd.payload.text;
  if(cmd.type==='remove')remote.items=remote.items.filter(i=>i.queueItemId!==id);
  remote.revision++;remote.commands.set(cmd.commandId,cmd);
  if(remote.loseAck){remote.loseAck=false;throw Error('提交成功但回执断开')}
  return json({ack:'accepted',snapshot:snapshot()});
 }
 if(p.endsWith('/attachments')&&init.method==='POST')return json({fileName:'补充.csv',ref:'@uploads/supplement.csv',size:3});
 if(p.endsWith('/run-status'))return json({running:remote.mode==='busy',pendingWork:remote.mode!=='idle',backgroundBusy:remote.mode!=='idle'});
 if(p.endsWith('/interrupt')){remote.interrupts++;remote.mode='idle';return json({interrupted:true})}
 if(p.endsWith('/transcript'))return json({messages:[],running:remote.mode==='busy'});
 if(p.endsWith('/progress'))return json({});
 if(p==='/api/agui-events')return json(url.searchParams.has('latest')?{lastRunStartSequence:0,nextAfterSequence:0}:{events:[],nextAfterSequence:0});
 if(p.endsWith('/notify/stream'))return new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode(': connected\n\n'))}}),{headers:{'Content-Type':'text/event-stream'}});
 if(p.includes('/extensions'))return json({});
 return json([]);
};
try{
 location.hash='/workbench';
 const token='header.'+btoa(JSON.stringify({userId:'queue-browser',exp:4000000000}))+'.signature';
 localStorage.setItem('access_token',token);localStorage.setItem('agent_access_token',token);localStorage.setItem('smyy:user',JSON.stringify({username:'queue-browser'}));refreshTaskScope();
 state.workTitle='工作台服务端队列与恢复连接验证 使用同一个会话保留正在运行的任务';
 const task=beginTask({title:state.workTitle,protoId:'',fromDetail:false});
 const ref=resolveCase('',state.workTitle,false);setTaskCase(task.id,ref.caseId);check(setTaskThread(task.id,'main-queue-browser-'+task.id),'测试任务绑定独立会话');
 const hooks=createAnalysisHooks(),recover=hooks.reconnect;
 hooks.ask=async(_ref,text,options)=>{remote.sent.push(text);options.onAccepted();return new Promise(()=>{})};
 hooks.reconnect=(ref,host)=>{remote.recoveries++;recover(ref,host)};
 setPrototypeAnalysisHooks(hooks);mountPrototypeCss();
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/workbench',component:{render:()=>null}}]});await router.push('/workbench');await router.isReady();
 let app;
 const mount=()=>{app=createApp({render:()=>h('section',{id:'view-work',class:'sample smyy-proto'},[h('div',{id:'stream-in'}),h(Composer)])}).use(router);app.mount('#fixture')};mount();await nextTick();
 const button=selector=>document.querySelector(selector),input=()=>button('#work-input');
 const type=text=>{input().value=text;input().dispatchEvent(new Event('input',{bubbles:true}))};
 const enter=()=>input().dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
 const action=text=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes(text));
 await until(()=>button('.primary-action.stop-button')?.getAttribute('aria-label')==='暂停当前任务');
 check(button('.primary-action').textContent.trim()===''&&button('.primary-action svg'),'暂停按钮只显示图标');
 check(!document.querySelector('.composer-caption').textContent.includes('忙时消息保存到服务端'),'移除底部队列说明');
 check(!button('.interrupt-button'),'发送和暂停合并为单一按钮');
 type('补充要求');await until(()=>button('.primary-action .queued-send-icon'));
 check(button('.primary-action').textContent.trim()===''&&button('.primary-action').getAttribute('aria-label')==='发送消息','忙时输入文字只显示向上箭头 保留发送标签');
 const queuedIconPath=button('.queued-send-icon path').getAttribute('d');enter();
 await until(()=>remote.items.length===1&&button('.server-queue-item'));
 check(remote.interrupts===0&&remote.sent.length===0,'忙时消息进入服务端队列 不停止不另开运行');
 check(input().value==='','队列受理后草稿转入已保存消息');
 app.unmount();mount();await until(()=>button('.server-queue-item'));
 check(button('.server-queue-item').textContent.includes('补充要求'),'重新挂载恢复服务端队列');
 action('编辑').click();await nextTick();const edit=button('.edit-input');edit.value='修正后的要求';edit.dispatchEvent(new Event('input',{bubbles:true}));action('保存').click();
 await until(()=>remote.items[0]?.text==='修正后的要求');check(true,'编辑调用服务端队列命令');
 action('取消发送').click();await until(()=>remote.items.length===0);check(true,'取消发送移除服务端排队消息');
 const picker=button('input[type=file]'),dt=new DataTransfer();dt.items.add(new File(['a,b'],'补充.csv',{type:'text/csv'}));picker.files=dt.files;picker.dispatchEvent(new Event('change',{bubbles:true}));await nextTick();
 await until(()=>button('.primary-action .queued-send-icon'));check(button('.primary-action').textContent.trim()==='','忙时只有附件也显示无文字的发送箭头');button('.primary-action').click();await until(()=>remote.items.length===1);
 check(remote.items[0].text.includes('@uploads/supplement.csv'),'先上传附件再把真实引用提交服务端队列');
 remote.items=[];remote.revision++;
 remote.loseAck=true;type('核对原命令');enter();await until(()=>action('核对提交'));
 const commandCount=remote.commands.size;action('核对提交').click();await until(()=>!action('核对提交'));
 check(remote.commands.size===commandCount&&remote.items.length===1,'回执丢失后使用原 commandId 核对 不重复入队');
 type('保留的草稿');const before=remote.commands.size;button('.reconnect-button').click();await until(()=>remote.recoveries>0);
 check(input().value==='保留的草稿'&&remote.commands.size===before&&remote.interrupts===0,'恢复连接保留草稿 不发送不停止');
 remote.fail=true;button('.reconnect-button').click();await until(()=>button('.composer-note.error'));check(input().value==='保留的草稿','恢复失败保留草稿');remote.fail=false;
 type('');await nextTick();button('.primary-action').click();await until(()=>remote.interrupts===1);check(remote.commands.size===before,'空输入暂停只调用停止 不派发消息');
 remote.items=[];remote.revision++;remote.mode='idle';await wait(2100);type('空闲时直发');await until(()=>button('.primary-action span')&&button('.primary-action svg:not(.queued-send-icon)'));
 check(button('.primary-action').textContent.trim()==='发送'&&button('.primary-action svg path').getAttribute('d')!==queuedIconPath&&!button('.primary-action.icon-only'),'空闲状态保留原发送文字 图标和按钮尺寸');
 enter();await until(()=>remote.sent.includes('空闲时直发'));check(remote.interrupts===1,'空闲消息复用原直发路径');
 remote.mode='busy';type('原始长流未结束仍可补充');enter();await until(()=>remote.items.some(i=>i.text==='原始长流未结束仍可补充'));check(remote.interrupts===1,'原始长流保持打开时 后续消息立即提交服务端队列');
 type('继续补充');await until(()=>button('.primary-action .queued-send-icon'));
 for(const el of document.querySelectorAll('.cbar button,.reconnect-button')){const rect=el.getBoundingClientRect();check(rect.left>=0&&rect.right<=innerWidth,'按钮在视口内 '+el.textContent.trim())}
 check(document.documentElement.scrollWidth<=innerWidth,'无横向溢出');
 if(matchMedia('(prefers-reduced-motion: reduce)').matches)check(!getComputedStyle(button('.primary-action')).transitionProperty.includes('transform'),'减少动态效果不执行位移动画');
 document.querySelector('#result').textContent=JSON.stringify({passed:true,checks},null,2);document.documentElement.dataset.verified='true';
}catch(error){document.querySelector('#result').textContent=error.stack;document.documentElement.dataset.verified='false'}
</script>`)

const server = await createServer({ server: { host: '127.0.0.1', port: 5198, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/**'] } } })
await server.listen()
let browser, socket, closeBrowser
try {
  browser = spawn(browserExecutable(), [
    '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + fs.mkdtempSync(path.join(out, 'profile-')), '--remote-debugging-port=18748', 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' })
  let page
  for (let i = 0; i < 80; i++) {
    try { page = await (await fetch('http://127.0.0.1:18748/json/new?about:blank', { method: 'PUT' })).json(); break }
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
    const waiter = pending.get(message.id); pending.delete(message.id)
    if (message.error) waiter.reject(Error(JSON.stringify(message.error)))
    else waiter.resolve(message.result)
  }
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const sequence = ++id; pending.set(sequence, { resolve, reject })
    socket.send(JSON.stringify({ id: sequence, method, params }))
  })
  closeBrowser = () => call('Browser.close')
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true })
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  await call('Page.enable')
  for (const [name, width, reduced] of [['desktop', 1440, false], ['mobile', 390, false], ['reduced', 768, true]]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 1050, deviceScaleFactor: 1, mobile: width < 600 })
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] })
    await call('Page.navigate', { url: 'http://127.0.0.1:5198/.artifacts/verify/chat-queue-reconnect-20261210/index.html?case=' + name })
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
} finally {
  if (socket?.readyState === WebSocket.OPEN) await Promise.race([closeBrowser().catch(() => {}), new Promise(resolve => setTimeout(resolve, 2000))])
  socket?.close(); browser?.kill(); await server.close()
}
