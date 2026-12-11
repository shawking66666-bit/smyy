import { browserExecutable } from '../browser-paths.mjs'
/** Main /work interaction probe. API responses are fixtures; no authenticated backend or model run. */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = browserExecutable()
const PORT = 18740
const BASE = process.argv[2] || 'http://127.0.0.1:5197'

const profile = mkdtempSync(join(tmpdir(), 'cdp-chat-outbox-'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function launch() {
  return spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--no-sandbox',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
}

class CDP {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    this.events = []
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString())
      if (msg.method) this.events.push(msg)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id)
        clearTimeout(timer)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error)))
        else resolve(msg.result)
      }
    })
  }
  send(method, params = {}) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id)
          reject(new Error(`CDP 超时：${method}`))
        }
      }, 30000)
      this.pending.set(id, { resolve, reject, timer })
      this.ws.send(JSON.stringify({ id, method, params }))
    })
  }
}

async function getBrowserWs() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      const j = await res.json()
      if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl
    } catch {
      /* retry */
    }
    await sleep(250)
  }
  throw new Error('Chrome CDP 未就绪')
}

async function newPage(url) {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  const t = await res.json()
  const ws = new WebSocket(t.webSocketDebuggerUrl)
  await new Promise((r, j) => {
    ws.addEventListener('open', r)
    ws.addEventListener('error', j)
  })
  const cdp = new CDP(ws)
  await cdp.send('Runtime.enable')
  await cdp.send('Page.enable')
  return cdp
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error('页面求值异常：' + JSON.stringify(r.exceptionDetails).slice(0, 300))
  return r.result.value
}

function pageErrors(cdp) {
  const out = []
  for (const e of cdp.events) {
    if (e.method === 'Runtime.exceptionThrown') {
      const d = e.params?.exceptionDetails
      out.push('uncaught: ' + (d?.exception?.description || d?.text || '').split('\n')[0])
    }
    if (e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error') {
      out.push('console.error: ' + (e.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 160))
    }
  }
  return out
}

const WAIT_READY = `(async()=>{for(let i=0;i<80;i++){if(window.__smyyPrototype?.installed)return true;await new Promise(r=>setTimeout(r,200));}return false;})()`
const { mkdirSync, writeFileSync } = await import('node:fs')
const assert = (condition, message) => { if (!condition) throw Error(message); console.log('PASS ' + message) }
const chrome = launch()
let cdp
try {
  await getBrowserWs()
  cdp = await newPage('about:blank')
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('smyy:user', JSON.stringify({username:'outbox-probe',name:'交互测试'}));
    const token='e30.'+btoa(JSON.stringify({sub:'probe',exp:4102444800}))+'.fixture';
    localStorage.setItem('access_token',token); localStorage.setItem('agent_access_token',token);
    window.__outboxProbe={busy:false,gate:true,failStop:false,failUpload:false,requests:[]};
    const originalFetch=window.fetch.bind(window);
    window.fetch=async (input,init={})=>{
      const parsed=new URL(String(input),location.href),url=parsed.pathname+parsed.search, p=window.__outboxProbe;
      if(!/^(\\/api\\/|\\/agui\\/|\\/agent-auth)/.test(url)) return originalFetch(input,init);
      p.requests.push({url,method:init.method||'GET',body:typeof init.body==='string'?init.body:''});
      const json=(data,status=200)=>Promise.resolve(new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}}));
      if(url.includes('/notify/stream')) return new Response('',{headers:{'Content-Type':'text/event-stream'}});
      if(url.endsWith('/run-status')) return json({running:p.busy,pendingWork:p.busy});
      if(url.endsWith('/interrupt')) {if(p.failStop)return json({message:'fixture stop failed'},503);p.busy=false;return json({interrupted:true});}
      if(url.endsWith('/attachments')&&init.method==='POST'){
        if(p.failUpload)return json({message:'fixture upload failed'},400);
        const file=init.body.get('file');return json({fileName:file.name,ref:'@uploads/'+file.name,size:file.size});
      }
      if(url.startsWith('/agui/')){
        const body=JSON.parse(init.body),id='reply-'+p.requests.length;
        const events=[{type:'RUN_STARTED',threadId:body.threadId,runId:body.runId},{type:'TEXT_MESSAGE_START',messageId:id,role:'assistant'},{type:'TEXT_MESSAGE_CONTENT',messageId:id,delta:'已收到本条消息和附件引用'},{type:'RUN_FINISHED',outcome:{type:'success'}}];
        if(p.slow){p.busy=true;return new Response(new ReadableStream({start(controller){for(const event of events.slice(0,3))controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\\n\\n'));},cancel(){p.slow=false;}}),{headers:{'Content-Type':'text/event-stream'}});}
        return new Response(events.map(e=>'data: '+JSON.stringify(e)+'\\n\\n').join(''),{headers:{'Content-Type':'text/event-stream'}});
      }
      if(url.endsWith('/live-interrupts'))return json(p.gate?['reply:probe-gate']:[]);
      if(/\\/(interrupts|form-interrupts)$/.test(url))return json([]);
      if(url.includes('/transcript'))return json({messages:[]});
      if(url.endsWith('/progress'))return json({nextAction:'DONE'});
      if(url.endsWith('/extensions'))return json({});
      if(url.includes('/agui-events'))return json({items:[],nextAfterSequence:0,latest:true});
      if(url.includes('/artifacts'))return json([]);
      if(url.includes('/me'))return json({userId:'probe',username:'outbox-probe',role:'USER'});
      if(url==='/api/smyy/cases')return json({items:[],total:0});
      return json([]);
    };
  ` })
  await cdp.send('Page.navigate', { url: BASE })
  assert(await evaluate(cdp, WAIT_READY), '主站桥接层挂载')
  await evaluate(cdp, `(async()=>{
    const T=await import('/src/stores/tasks.ts'), S=await import('/src/legacy/prototype/shared/state.ts');
    const task=T.beginTask({title:'测试多份数据附件与逐问模型分析的工作台对话',protoId:'',fromDetail:false});
    T.setTaskThread(task.id,'main-outbox-probe');
    S.state.workTitle=task.title; S.runtime.analysisFromDetail=false;
    window.go('work');
    window.__probeTasks=T;
  })()`)
  await sleep(1200)
  assert(await evaluate(cdp, `!!document.querySelector('.work-chat-composer') && !document.getElementById('work-input').disabled`), '主工作台统一输入框可用')
  assert(await evaluate(cdp, `document.querySelectorAll('.work-chat-composer .btn-send').length===1 && !document.querySelector('.interrupt-button') && document.querySelector('.work-chat-composer .btn-send').textContent.trim()==='发送'`), '只保留蓝色发送按钮')
  await evaluate(cdp, `(async()=>{const component=(await import('/src/components/workbench/WorkChatComposer.vue')).default;window.__VUE_HMR_RUNTIME__.reload(component.__hmrId,{...component});await new Promise(r=>setTimeout(r,250));})()`)
  await evaluate(cdp, `(()=>{const ta=document.getElementById('work-input');ta.value='输入法选词';ta.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}));ta.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true}));})()`)
  assert(await evaluate(cdp, `document.querySelectorAll('.outbox-item').length===0 && document.getElementById('work-input').value==='输入法选词'`), '输入法选词与 Shift+Enter 不发送')
  await evaluate(cdp, `(()=>{const dt=new DataTransfer();dt.items.add(new File(['x'],'拖拽.csv'));document.querySelector('.work-chat-composer').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));const clip=new DataTransfer();clip.items.add(new File(['png'],'粘贴.png',{type:'image/png'}));document.getElementById('work-input').dispatchEvent(new ClipboardEvent('paste',{clipboardData:clip,bubbles:true,cancelable:true}));})()`)
  assert(await evaluate(cdp, `document.querySelectorAll('.draft-file').length===2`), '拖拽文件和粘贴图片进入草稿')
  await evaluate(cdp, `(async()=>{while(document.querySelector('.draft-file button')){document.querySelector('.draft-file button').click();await new Promise(r=>setTimeout(r,0));}})()`)
  await sleep(50)
  await evaluate(cdp, `(()=>{const ta=document.getElementById('work-input');ta.value='第一条检查数据';ta.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));ta.value='第二条稍后处理';ta.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));})()`)
  await sleep(350)
  assert(await evaluate(cdp, `document.querySelectorAll('.outbox-item[data-status="queued"]').length===2 && !__outboxProbe.requests.some(r=>r.url.startsWith('/agui/'))`), '确认卡等待期间消息排队且没有提前发出')
  await evaluate(cdp, `(()=>{const items=document.querySelectorAll('.outbox-item');[...items[0].querySelectorAll('button')].find(b=>b.textContent.includes('编辑')).click();})()`)
  await evaluate(cdp, `(()=>{const ta=document.querySelector('.edit-input');ta.value='第一条更新后的要求';ta.dispatchEvent(new Event('input',{bubbles:true}));[...document.querySelectorAll('.queue-actions button')].find(b=>b.textContent==='保存').click();const items=document.querySelectorAll('.outbox-item');[...items[1].querySelectorAll('button')].find(b=>b.textContent.includes('取消')).click()})()`)
  await sleep(250)
  assert(await evaluate(cdp, `document.querySelectorAll('.outbox-item').length===1 && document.querySelector('.queued-text').textContent.includes('更新后')`), '队列编辑保存和取消生效')
  await evaluate(cdp, `(()=>{const dt=new DataTransfer();dt.items.add(new File(['a,b\\n1,2'],'测试数据.csv',{type:'text/csv'}));const input=document.querySelector('.file-picker');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));document.getElementById('work-input').value='请读取这份数据';document.querySelector('.work-chat-composer .btn-send').click()})()`)
  assert(await evaluate(cdp, `document.querySelectorAll('.outbox-item').length===2 && document.querySelector('.queue-files').textContent.includes('测试数据.csv')`), '文件和文字进入同一队列项')
  await evaluate(cdp, `__outboxProbe.gate=false;__outboxProbe.busy=false`)
  await sleep(5500)
  const calls = await evaluate(cdp, `__outboxProbe.requests.filter(r=>r.url.startsWith('/agui/')||r.method==='POST'&&r.url.endsWith('/attachments'))`)
  assert(calls.length===3 && calls[0].url.startsWith('/agui/') && calls[1].url.endsWith('/attachments') && calls[2].body.includes('@uploads/测试数据.csv'), '串行发送并先上传附件后提交引用')
  assert(await evaluate(cdp, `document.querySelectorAll('.outbox-item').length===0`), '实际受理后自动隐藏已发送提示')
  await evaluate(cdp, `(()=>{__outboxProbe.busy=true;__outboxProbe.failStop=true;document.getElementById('work-input').value='打断失败后不能发出';document.querySelector('.work-chat-composer .btn-send').click()})()`)
  await sleep(500)
  assert(await evaluate(cdp, `document.querySelector('.composer-note').textContent.includes('停止失败') && __outboxProbe.requests.filter(r=>r.url.startsWith('/agui/')).length===2`), '停止失败保留队列且不抢发')
  await evaluate(cdp, `(()=>{__outboxProbe.failStop=false;document.getElementById('work-input').value='优先处理新要求';document.querySelector('.work-chat-composer .btn-send').click()})()`)
  await sleep(5000)
  const afterStop=await evaluate(cdp, `__outboxProbe.requests.filter(r=>r.url.startsWith('/agui/')).map(r=>JSON.parse(r.body).messages[0].content[0].text)`)
  assert(afterStop[2]?.includes('优先处理新要求'), '打断成功后优先发送新要求')
  const beforeUploadFailure=await evaluate(cdp, `__outboxProbe.requests.filter(r=>r.url.startsWith('/agui/')).length`)
  await evaluate(cdp, `(()=>{__outboxProbe.failUpload=true;const dt=new DataTransfer();dt.items.add(new File(['data'],'重试数据.csv'));const input=document.querySelector('.file-picker');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));document.getElementById('work-input').value='附件失败请保留';document.querySelector('.work-chat-composer .btn-send').click()})()`)
  await sleep(2000)
  assert(await evaluate(cdp, `document.querySelector('.outbox-item[data-status="failed"]')?.textContent.includes('重试数据.csv') && __outboxProbe.requests.filter(r=>r.url.startsWith('/agui/')).length===`+beforeUploadFailure), '附件上传失败保留队列且不发送正文')
  await evaluate(cdp, `(()=>{__outboxProbe.failUpload=false;[...document.querySelectorAll('.outbox-item[data-status="failed"] button')].find(b=>b.textContent.includes('重试')).click()})()`)
  await sleep(2500)
  assert(await evaluate(cdp, `__outboxProbe.requests.filter(r=>r.url.startsWith('/agui/')).length===`+(beforeUploadFailure+1)), '附件失败后手动重试成功')
  const beforeActiveStop=await evaluate(cdp, `__outboxProbe.requests.filter(r=>r.url.startsWith('/agui/')).length`)
  await evaluate(cdp, `(()=>{__outboxProbe.slow=true;document.getElementById('work-input').value='长任务停止验证';document.querySelector('.work-chat-composer .btn-send').click()})()`)
  await sleep(800)
  await evaluate(cdp, `(()=>{document.getElementById('work-input').value='流式执行时改方向';document.getElementById('work-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))})()`)
  await sleep(3500)
  assert(await evaluate(cdp, `__outboxProbe.requests.filter(r=>r.url.startsWith('/agui/')).length===`+(beforeActiveStop+2)), 'Enter 在流式执行中打断并发送新要求')
  await evaluate(cdp, `document.querySelector('.stop-button').click()`)
  await sleep(600)
  assert(await evaluate(cdp, `document.querySelector('.composer-note').textContent.includes('排队消息已暂停')`), '独立停止按钮仍然可用')
  await evaluate(cdp, `(()=>{__outboxProbe.busy=true;document.getElementById('work-input').value='切台不能串过去';document.querySelector('.work-chat-composer .btn-send').click();__probeTasks.beginTask({title:'另一道测试题目需要独立会话和上下文',protoId:'',fromDetail:false})})()`)
  await sleep(250)
  assert(await evaluate(cdp, `document.querySelectorAll('.outbox-item').length===0`), '切换任务清理旧队列')
  const outDir='outputs/work-chat-outbox';mkdirSync(outDir,{recursive:true})
  await evaluate(cdp, `(()=>{const ta=document.getElementById('work-input');ta.value='检查第二问的模型 然后读取刚上传的数据';const dt=new DataTransfer();dt.items.add(new File(['preview'],'样例数据.csv',{type:'text/csv'}));document.querySelector('.file-picker').files=dt.files;document.querySelector('.file-picker').dispatchEvent(new Event('change',{bubbles:true}));})()`)
  let shot=await cdp.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});writeFileSync(outDir+'/desktop.png',Buffer.from(shot.data,'base64'))
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
  assert(await evaluate(cdp, `getComputedStyle(document.querySelector('.work-chat-composer .cbar')).paddingLeft==='112px' && document.body.getBoundingClientRect().left===0`), '手机操作区避开浮钮且不偏移页面')
  await sleep(250);shot=await cdp.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});writeFileSync(outDir+'/mobile.png',Buffer.from(shot.data,'base64'))
  const errors=pageErrors(cdp);writeFileSync(outDir+'/browser-evidence.json',JSON.stringify({calls,afterStop,errors},null,2))
  assert(!errors.length,'浏览器无未捕获异常')
 } catch(error) {
  if(cdp) console.log('DEBUG',JSON.stringify(await evaluate(cdp, `({items:[...document.querySelectorAll('.outbox-item')].map(e=>e.textContent),note:document.querySelector('.composer-note')?.textContent,requests:__outboxProbe.requests,errors:document.body.innerText.slice(-1200)})`)));
  console.log('ERRORS',JSON.stringify(cdp&&pageErrors(cdp)));throw error;
} finally { cdp?.ws.close();chrome.kill() }
