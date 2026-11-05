import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'

// node scripts/verify/problem-title-browser.mjs <真实题目 PDF> <预期题名>
const [input, expected] = process.argv.slice(2)
if (!input || !expected) throw Error('需要题目 PDF 路径和预期题名')
const out = path.resolve('.artifacts/verify/problem-title')
fs.mkdirSync(out, { recursive: true })
fs.copyFileSync(input, path.join(out, 'paper.pdf'))
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><pre id="result"></pre><script type="module">
import { problemFileTitle } from '/src/utils/problemFileTitle.ts';
import { holdFiles, resetHeld, prepareAttachments } from '/src/stores/analysis.ts';
const assert = (ok, msg) => { if (!ok) throw Error(msg) };
try {
 const bytes = await (await fetch('./paper.pdf')).arrayBuffer();
 const file = new File([bytes], 'C题.pdf', {type:'application/pdf'});
 const title = await problemFileTitle(file);
 assert(title === ${JSON.stringify(expected)}, 'PDF题名错误: ' + title);
 const events = [];
 window.fetch = async (url, init) => {
  if (String(url).includes('/agui/run/')) {
   events.push(JSON.parse(init.body).messages[0].content[0].text);
   return new Response('data: {"type":"RUN_FINISHED"}\\n\\n', {headers:{'Content-Type':'text/event-stream'}});
  }
  assert(String(url).endsWith('/attachments'), '意外请求: ' + url);
  events.push('upload'); return Response.json({fileName:'C题.pdf',ref:'@uploads/paper.pdf',size:bytes.byteLength});
 };
 resetHeld(); holdFiles('home', [file], 'problem');
 const result = await prepareAttachments('test-title', 'browser-title', 'C题', true);
 assert(!result.failed.length, '附件上传失败');
 assert(events[0].startsWith(title + '\\n\\n'), '首次消息未使用真实PDF题名');
 assert(events[1] === 'upload', '应先初始化再上传');
 assert(await problemFileTitle(new File(['broken'], 'broken.pdf')) === '', '损坏PDF应回退');
 document.querySelector('#result').textContent = 'PASS: ' + title + '\\n首次预热使用完整题名，之后正常上传；损坏 PDF 回退';
 document.documentElement.dataset.verified = 'true';
} catch(e) { document.querySelector('#result').textContent = e.stack; document.documentElement.dataset.verified = 'false'; }
</script>`)
const server = await createServer({ plugins: [{name:'title-test-export', transform(code, id) {
  if (id.replaceAll('\\', '/').endsWith('/src/stores/analysis.ts')) return code + '\nexport { prepareAttachments };'
} }], server: {host:'127.0.0.1', port:5188, strictPort:true, open:false, hmr:false} })
await server.listen()
const browser = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
 '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
 '--user-data-dir=' + path.join(out,'profile'), '--remote-debugging-port=18740', 'about:blank',
], { windowsHide:true, stdio:'ignore' })
let socket
const timer = setTimeout(() => browser.kill(), 45000)
try {
 let page
 for (let i=0; i<100; i++) {
  try { page=await (await fetch('http://127.0.0.1:18740/json/new?about:blank',{method:'PUT'})).json(); break }
  catch { await new Promise(r=>setTimeout(r,100)) }
 }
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
 await call('Browser.close')
} finally {clearTimeout(timer);socket?.close();browser.kill();await server.close()}
