import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { createServer } from 'vite'

// node scripts/verify/problem-title-browser.mjs <真实题目 PDF> <预期题名>
const [input, expected] = process.argv.slice(2)
if (!input || !expected) throw Error('需要题目 PDF 路径和预期题名')
const out = path.resolve('.artifacts/verify/problem-title')
fs.mkdirSync(out, { recursive: true })
fs.copyFileSync(input, path.join(out, 'paper.pdf'))
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><div id="app"></div><pre id="result"></pre><script type="module">
import { createApp } from 'vue';
import { createRouter, createMemoryHistory } from 'vue-router';
import WorkTaskSwitcher from '/src/components/workbench/WorkTaskSwitcher.vue';
import { problemFileTitle } from '/src/utils/problemFileTitle.ts';
import { holdFiles, resetHeld, prepareAttachments, syncProblemTitle, resolveCase } from '/src/stores/analysis.ts';
import { beginTask, setTaskCase, setTaskThread, getTask, captureTask, tasks } from '/src/stores/tasks.ts';
import { refreshTaskScope } from '/src/stores/taskScope.ts';
import { workTaskTitle } from '/src/utils/workTaskTitle.ts';
const assert = (ok, msg) => { if (!ok) throw Error(msg) };
try {
 const bytes = await (await fetch('./paper.pdf')).arrayBuffer();
 const file = new File([bytes], 'C题.pdf', {type:'application/pdf'});
 const title = await problemFileTitle(file);
 assert(title === ${JSON.stringify(expected)}, 'PDF题名错误: ' + title);
 const input = '请开始解答 2026 国赛 C 题 · ' + title + '，题目与数据见附件。';
 const jwt = 'header.' + btoa(JSON.stringify({sub:'title-probe',exp:4102444800})) + '.fixture';
 localStorage.setItem('access_token',jwt); localStorage.setItem('agent_access_token',jwt);
 refreshTaskScope();
 const task = beginTask({title:input,protoId:'',fromDetail:false,paperNames:['C题.pdf']});
 const ref = resolveCase('',input,false,false,['C题.pdf']);
 setTaskCase(task.id,ref.caseId); setTaskThread(task.id,'browser-title');
 const handle = captureTask(task.id);
 assert(workTaskTitle(task)===title,'未读题前应从明确解题指令提取题名');
 let remoteTitle = '这是站点「数模演易」的会话预热说明…';
 const events = [];
 window.fetch = async (url, init) => {
  if (String(url).includes('/sessions?')) return Response.json([{sessionId:'browser-title',title:remoteTitle}]);
  if (String(url).endsWith('/title')) {remoteTitle=JSON.parse(init.body).title;return new Response(null,{status:204});}
  if (String(url).includes('/agui/run/')) {
   events.push(JSON.parse(init.body).messages[0].content[0].text);
   return new Response('data: {"type":"RUN_FINISHED"}\\n\\n', {headers:{'Content-Type':'text/event-stream'}});
  }
  assert(String(url).endsWith('/attachments'), '意外请求: ' + url);
  events.push('upload'); return Response.json({fileName:'C题.pdf',ref:'@uploads/paper.pdf',size:bytes.byteLength});
 };
 resetHeld(); holdFiles('home', [file], 'problem');
 const result = await prepareAttachments(ref.caseId, 'browser-title', input, true, handle);
 assert(!result.failed.length, '附件上传失败');
 assert(events[0].startsWith(title + '\\n\\n'), '首次消息未使用真实PDF题名');
 assert(events[1] === 'upload', '应先初始化再上传');
 await syncProblemTitle(ref,handle,'browser-title',title);
 assert(remoteTitle===title,'平台旧站点说明标题没有修正');
 assert(workTaskTitle(getTask(task.id))===title,'工作台没有显示纯赛题名');
 assert(getTask(task.id).title===input && ref.text===input,'原始提问被修改');
 const router = createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{template:'<div />'}}]});
 await router.push('/'); await router.isReady();
 createApp(WorkTaskSwitcher,{tasks:tasks.value,currentId:task.id,busyTask:'',dropAsk:'',taskMeta:()=>'',taskLive:()=>false}).use(router).mount('#app');
 await new Promise(resolve=>setTimeout(resolve,100));
 assert(document.querySelector('.task-trigger-title').textContent===title,'实际任务标题组件显示错误');
 assert(await problemFileTitle(new File(['broken'], 'broken.pdf')) === '', '损坏PDF应回退');
 document.querySelector('#result').textContent = 'PASS: ' + title + '\\n完整解题指令不影响真实 PDF 题名预读；平台旧标题修正；工作台组件显示纯题名；原文保留；损坏 PDF 回退';
 document.documentElement.dataset.verified = 'true';
} catch(e) { document.querySelector('#result').textContent = e.stack; document.documentElement.dataset.verified = 'false'; }
</script>`)
const server = await createServer({ plugins: [{name:'title-test-export', transform(code, id) {
  if (id.replaceAll('\\', '/').endsWith('/src/stores/analysis.ts')) return code + '\nexport { prepareAttachments, syncProblemTitle };'
} }], server: {host:'127.0.0.1', port:5188, strictPort:true, open:false, hmr:false} })
await server.listen()
const browser = spawn(browserExecutable(), [
 '--headless=new', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
 '--user-data-dir=' + fs.mkdtempSync(path.join(tmpdir(),'cdp-problem-title-')), '--remote-debugging-port=18741', 'about:blank',
], { windowsHide:true, stdio:'ignore' })
let socket
const timer = setTimeout(() => browser.kill(), 45000)
try {
 let page
 for (let i=0; i<100; i++) {
  try { page=await (await fetch('http://127.0.0.1:18741/json/new?about:blank',{method:'PUT',signal:AbortSignal.timeout(1000)})).json(); break }
  catch { await new Promise(r=>setTimeout(r,100)) }
 }
 if (!page) throw Error('Edge 调试连接未就绪');
 socket=new WebSocket(page.webSocketDebuggerUrl)
 await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject})
 let id=0; const pending=new Map()
 socket.onmessage=({data})=>{const m=JSON.parse(data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result)}}
 const call=(method,params={})=>new Promise((resolve,reject)=>{const seq=++id;pending.set(seq,{resolve,reject});socket.send(JSON.stringify({id:seq,method,params}))})
 await call('Page.navigate',{url:'http://127.0.0.1:5188/.artifacts/verify/problem-title/index.html'})
 let verified
 for(let i=0;i<300;i++) {
  verified=(await call('Runtime.evaluate',{expression:'document.documentElement.dataset.verified',returnByValue:true})).result.value
  if(verified)break
  await new Promise(r=>setTimeout(r,100))
 }
 const result=(await call('Runtime.evaluate',{expression:'document.querySelector("#result")?.textContent',returnByValue:true})).result.value
 fs.writeFileSync(path.join(out,'result.txt'),result || 'No result')
 if(verified!=='true')throw Error(result || '浏览器验证超时')
 console.log(result)
 const shot=await call('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync(path.join(out,'title.png'),Buffer.from(shot.data,'base64'));
 await call('Browser.close')
} finally {clearTimeout(timer);socket?.close();browser.kill();await server.close()}
