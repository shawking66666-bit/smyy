import { browserExecutable } from '../browser-paths.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

const out = path.resolve(import.meta.dirname, '../../.artifacts/verify/transcript-reconcile-20261125')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'index.html'), String.raw`<!doctype html><meta charset="utf-8"><title>对话快照对账验证</title>
<main id="host"></main><pre id="result">正在验证</pre><script type="module">
import * as live from '/src/utils/analysis/live/index.ts';
import { reconcileWorkbenchTranscript as reconcile, ASK_PROMPT_BOUNDARY } from '/src/utils/analysis/live/workbenchTranscript.ts';
const checks=[], host=document.querySelector('#host');
const check=(condition,label)=>{if(!condition)throw Error(label);checks.push(label)};
const assistant=(id,...parts)=>({id,role:'assistant',content:parts.map(text=>({type:'text',text}))});
const user=(id,text,metadata)=>({id,role:'user',content:[{type:'text',text:text+ASK_PROMPT_BOUNDARY+'约束'}],metadata});
const message=(role,text='')=>{
 const row=document.createElement('div');row.className='msg '+role;
 const bubble=document.createElement('div');bubble.className='bubble';
 const box=document.createElement('div');box.className='txt';box.textContent=text;
 bubble.append(box);row.append(bubble);host.append(row);return box;
};
try {
 const box=message('ai');box.closest('.msg').id='live';
 live.liveBeginOn(box);
 live.liveFeed({type:'RUN_STARTED',runId:'run-active'},box);
 live.liveFeed({type:'TEXT_MESSAGE_CONTENT',messageId:'current',delta:'未补齐'},box);
 live.liveClose(box);
 const messages=[assistant('old-1','相同历史文字'),assistant('old-2','相同历史文字'),
   user('u-run-active','请分析'),assistant('current','本轮第一段','本轮第二段'),assistant('next','后台回复'),
   user('synthetic','内部唤醒',{synthetic:true}),{id:'opening',role:'user',content:[{type:'text',text:'系统开场'}]}];
 const original=JSON.stringify(messages);
 const recovery={mode:'reconnect',host};
 reconcile(box,messages,recovery);
 check(JSON.stringify([...host.children].map(row=>row.dataset.transcriptId||row.id))===
   JSON.stringify(['old-1','old-2','u-run-active','live','next']),'历史、当前用户输入、实时气泡和后续回复顺序正确');
 check(live.liveBlocks(box).filter(block=>block.kind==='text').length===1,'历史回复不塞进当前实时容器');
 check(box.querySelectorAll('.lv-answer p').length===2,'多内容块恢复为两个段落');
 check(!host.textContent.includes('内部唤醒')&&!host.textContent.includes('系统开场'),'不恢复 synthetic 和框架开场用户消息');
 const rows=[...host.children];
 reconcile(box,messages,recovery);
 check(rows.length===host.children.length&&rows.every((row,index)=>row===host.children[index]),'重复快照保留原节点且不重复建气泡');
 check(host.querySelectorAll('[data-transcript-id="old-1"], [data-transcript-id="old-2"]').length===2,'不同历史 ID 的相同正文各保留一次');
 messages[4]=assistant('next','后台回复已补齐');
 reconcile(box,messages,recovery);
 check(host.querySelector('[data-transcript-id="next"]').textContent.includes('已补齐'),'已恢复历史气泡按 ID 更新正文');
 check(host.children.length===5,'历史正文补全不新增气泡');
 live.liveFeed({type:'TEXT_MESSAGE_CONTENT',messageId:'next',delta:'后台回复已补齐'},box);
 live.liveClose(box);
 live.liveRender(box);
 reconcile(box,messages,recovery);
 check(host.querySelectorAll('[data-transcript-id="next"]').length===1,'事件接回同 ID 后移除已补建的历史副本');
 check(!host.contains(rows[4]),'移除的是恢复副本，保留实时节点');
 check(JSON.stringify(messages.slice(0,4))===JSON.stringify(JSON.parse(original).slice(0,4)),'对账不改写原始转录');

 live.liveClose(box);host.replaceChildren();
 const legacyUser=message('me','重复问题');
 const empty=message('ai');empty.closest('.msg').id='empty-live';live.liveBeginOn(empty);
 const repeatUsers=[user('user-1','重复问题'),user('user-2','重复问题'),assistant('reply','历史回答')];
 reconcile(empty,repeatUsers,{mode:'reconnect',host});
 check(legacyUser.dataset.transcriptId==='user-2','旧版无 ID 用户气泡匹配最近的相同输入');
 check(host.querySelectorAll('.msg.me').length===2,'重复输入按不同 ID 保留，不按正文吞掉消息');
 check(host.lastElementChild.id==='empty-live','空实时容器之前补齐历史');
 reconcile(empty,repeatUsers,{mode:'reconnect',host});
 check(host.children.length===4,'旧气泡认领 ID 后重复恢复不增加节点');
 live.liveClose(empty);
 document.querySelector('#result').textContent=JSON.stringify({passed:true,checks},null,2);
 document.documentElement.dataset.verified='true';
} catch(error) {
 document.querySelector('#result').textContent=error.stack;
 document.documentElement.dataset.verified='false';
}
</script>`)

const server = await createServer({ server: { host: '127.0.0.1', port: 5189, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/transcript-reconcile-20261125/profile-*/**'] } } })
await server.listen()
let browser, socket
try {
  const profile = fs.mkdtempSync(path.join(out, 'profile-'))
  browser = spawn(browserExecutable(), [
    '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + profile, '--window-size=1000,900', '--remote-debugging-port=18739', 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' })
  let page
  for (let i = 0; i < 80; i++) {
    try { page = await (await fetch('http://127.0.0.1:18739/json/new?about:blank', { method: 'PUT' })).json(); break }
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
  await call('Page.navigate', { url: 'http://127.0.0.1:5189/.artifacts/verify/transcript-reconcile-20261125/index.html' })
  let verified
  for (let i = 0; i < 200; i++) {
    verified = await evaluate('document.documentElement.dataset.verified')
    if (verified) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  const result = await evaluate('document.querySelector("#result")?.textContent')
  fs.writeFileSync(path.join(out, 'browser.log'), result ?? 'No result')
  fs.writeFileSync(path.join(out, 'browser.html'), await evaluate('document.documentElement.outerHTML'))
  assert.equal(verified, 'true', result)
  console.log(result)
} finally { socket?.close(); browser?.kill(); await server.close() }
