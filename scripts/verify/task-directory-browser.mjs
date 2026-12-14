import { browserExecutable } from '../browser-paths.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'
const out=path.resolve('.artifacts/verify/task-directory-20261211')
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'index.html'),String.raw`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>任务目录回归</title>
<div id="fixture" class="smyy-proto"></div><pre id="result" hidden></pre>
<style>body{margin:0;padding:24px;background:#f8fafc}#fixture{max-width:1100px;margin:auto}.switcher-fixture{position:relative;z-index:120;padding:16px;margin-bottom:16px;background:white;border-radius:16px}.mine{padding:20px!important;background:white;border-radius:16px}.mine-head h1{margin-top:0}@media(max-width:600px){body{padding:12px}}</style>
<script type="module">
import {createApp,h,nextTick} from 'vue';
import {createAnalysisHooks} from '/src/legacy/bridge/analysisHooks.ts';
import {buildAnalysisPrompt} from '/src/api/analysisRun.ts';
import {createPinia} from 'pinia';
import {createRouter,createMemoryHistory} from 'vue-router';
import MineLibrary from '/src/components/MineLibrary.vue';
import Switcher from '/src/components/workbench/WorkTaskSwitcher.vue';
import History from '/src/components/workbench/SessionHistoryPanel.vue';
import {refreshTaskScope} from '/src/stores/taskScope.ts';
import {beginTask,setTaskThread,tasks,currentId,selectTask} from '/src/stores/tasks.ts';
import {taskDirectory,directoryLoading} from '/src/stores/taskDirectory.ts';
import {mountPrototypeCss} from '/src/styles/prototypeCss.ts';
import '/src/styles/global.scss';
const checks=[],failures=[],requests=[];
const check=(value,label)=>{if(!value)throw Error(label);checks.push(label);console.log('CHECK '+label)};
const until=async(predicate,label)=>{for(let i=0;i<400;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,25))}throw Error('等待超时 '+label)};
addEventListener('error',event=>failures.push(event.message));
addEventListener('unhandledrejection',event=>failures.push(String(event.reason)));
localStorage.clear();refreshTaskScope();
const jwt=sub=>'header.'+btoa(JSON.stringify({sub,exp:4000000000})).replace(/=/g,'')+'.signature';
localStorage.setItem('access_token',jwt('business-fixture'));localStorage.setItem('agent_access_token',jwt('directory-fixture'));refreshTaskScope();
const sessions=Array.from({length:15},(_,i)=>({sessionId:'main-'+i,title:'同名独立任务',summary:'',updatedAt:'2026-12-'+String(i+1).padStart(2,'0'),archivedAt:null}));
const saved=['analysis','code'].map(category=>({id:'saved-'+category,sessionId:'main-0',title:'同名独立任务',category,savedAt:'2026-12-01',deletedAt:null}));
saved.push({id:'gone',sessionId:'main-gone',title:'原会话已清理的成果',category:'paper',savedAt:'2026-11-01',deletedAt:null});
const nativeFetch=fetch.bind(window);
window.fetch=async(raw,options={})=>{
 if(/^(?:blob|data):/.test(String(raw)))return nativeFetch(raw,options);
 const url=new URL(raw,location.origin),p=url.pathname;requests.push([options.method||'GET',p]);
 if(p.endsWith('/saved'))return Response.json(url.searchParams.get('trash')==='true'?[]:saved);
 if(p.endsWith('/sessions'))return Response.json(sessions);
 if(p.endsWith('/extensions'))return Response.json({entries:[{key:'smyy.workbench',value:JSON.stringify({v:1,updatedAt:100,title:'同名独立任务',displayTitle:'同名独立任务',stream:'<p>历史对话</p>'})}]});
 if(p.endsWith('/artifacts'))return p.includes('/main-14/')?Response.json({message:'测试产物读取失败'},{status:503}):Response.json([]);
 if(p.endsWith('/run-status'))return Response.json({running:false,backgroundBusy:false});
 if(p.endsWith('/progress'))return Response.json({phase:'阶段=S1a（建模）',progressLine:'不可展示的台账'.repeat(80),nextAction:'CONTINUE'});
 if(p.endsWith('/transcript'))return Response.json({messages:[],total:0});
 throw Error('Unexpected fixture request '+p);
};
try{
 const edited='重新编辑后的城市交通调度模型与高峰期拥堵预测研究'.repeat(3);
 const problem=createAnalysisHooks().resolveCase('p3',edited,false,true,['旧题目.pdf']);
 check(problem.title===edited&&problem.text===edited&&!problem.protoId,'编辑后的完整题名和题面优先于旧案例及附件名称');
 check(buildAnalysisPrompt({problem,attachments:[],case_id:problem.caseId}).includes(edited),'真实分析提示词保留编辑后的题面');
 const local=beginTask({title:'同名独立任务',protoId:'',fromDetail:false});setTaskThread(local.id,'main-0');
 beginTask({title:'尚未执行的本地任务',protoId:'',fromDetail:false});
 mountPrototypeCss();
 const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}},{path:'/work',component:{render:()=>null}}]});await router.push('/');await router.isReady();
 createApp({render:()=>h('div',[
 h('div',{class:'switcher-fixture'},[h(Switcher,{tasks:tasks.value,currentId:currentId.value,busyTask:'',dropAsk:'',taskMeta:()=> '状态待核实',taskLive:()=>false,onSelect:selectTask})]),h(MineLibrary),h(History)
 ])}).use(createPinia()).use(router).mount('#fixture');
 await until(()=>taskDirectory.value.length===17&&!directoryLoading.value,'任务目录');
 await until(()=>!document.querySelector('.achievement-library')?.textContent.includes('正在同步成果'),'成果读取结束');
 await until(()=>[...document.querySelectorAll('.ach-stage')].some(el=>el.textContent==='阶段二·建模分析'),'标准阶段徽章');
 check(!document.querySelector('.achievement-library').textContent.includes('不可展示的台账'),'长台账不进入徽章');
 check(taskDirectory.value.length===17,'15条远端任务、1条独立归档和1条草稿均保留');
 check(taskDirectory.value.filter(item=>item.sessionId==='main-0').length===1,'保存包、本地绑定及远端会话仅出现一次');
 check(taskDirectory.value.filter(item=>item.title==='同名独立任务').length===15,'同名独立任务不误合并');
 document.querySelector('.task-trigger').click();await until(()=>document.querySelectorAll('.task-row').length===17&&!directoryLoading.value,'工作台任务列表');
 check(document.querySelector('.task-panel header').textContent.includes('17'),'工作台目录超过本机12条缓存限制');
 const missing=[...document.querySelectorAll('.task-row')].find(row=>row.textContent.includes('原会话已清理的成果'));
 check(missing.querySelector('.task-select').disabled,'原对话已清理的归档不冒充可继续执行');
 const remote=[...document.querySelectorAll('.task-row')].find(row=>row.textContent.includes('历史任务'));
 remote.querySelector('.task-select').click();await until(()=>!document.querySelector('.task-panel'),'选取远端任务');
 check(tasks.value.some(task=>task.id===currentId.value&&task.threadId),'选取远端任务按现有绑定流程认领');
 await until(()=>[...document.querySelectorAll('.ach-stage')].some(el=>el.textContent==='阶段二·建模分析'),'标准阶段徽章');
 check(!document.querySelector('.achievement-library').textContent.includes('不可展示的台账'),'长台账不进入徽章');
 check(taskDirectory.value.length===17,'认领不会复制目录项');
 const card=[...document.querySelectorAll('.ach-card')].find(row=>row.textContent.includes('部分成果或进度暂时无法读取'));
 check(!!card,'产物读取失败保留卡片并展示错误');
 document.querySelector('.history-launch').click();await until(()=>document.querySelectorAll('.history-session').length===17&&!directoryLoading.value,'历史任务');
 check(document.querySelectorAll('.history-session').length===17,'历史弹窗与任务目录数量相同');
 const gone=[...document.querySelectorAll('.history-session')].find(row=>row.textContent.includes('原会话已清理的成果'));
 gone.click();await nextTick();check(document.querySelector('.history-notice').textContent.includes('原对话已清理'),'历史记录显示原对话不可用原因');
 check(requests.every(([method])=>method==='GET'),'读取目录、选取任务及浏览历史均未启动模型、计费或删除');
 document.querySelector('.el-dialog__headerbtn').click();await new Promise(resolve=>setTimeout(resolve,250));
 document.querySelector('.task-trigger').click();await until(()=>!!document.querySelector('.task-panel'),'重新打开列表');
 check(document.documentElement.scrollWidth<=innerWidth,'当前视口无页面横向溢出');
 check(failures.length===0,'无未捕获错误：'+failures.join(';'));
 document.querySelector('#result').textContent=JSON.stringify({passed:true,checks},null,2);document.documentElement.dataset.verified='true';
}catch(error){document.querySelector('#result').textContent=error.stack;document.documentElement.dataset.verified='false'}
</script>`)
const server = await createServer({ server: { host: '127.0.0.1', port: 5197, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/task-directory-20261211/profile-*/**'] } } })
await server.listen()
let browser, socket
try {
  browser = spawn(browserExecutable(), [
    '--headless=new', '--disable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + fs.mkdtempSync(path.join(out, 'profile-')), '--remote-debugging-port=18747', 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' })
  let page
  for (let i = 0; i < 80; i++) {
    try { page = await (await fetch('http://127.0.0.1:18747/json/new?about:blank', { method: 'PUT' })).json(); break }
    catch { await new Promise(resolve => setTimeout(resolve, 100)) }
  }
  assert.ok(page?.webSocketDebuggerUrl, 'Browser debugging endpoint unavailable')
  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  let id = 0
  const pending = new Map()
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Runtime.consoleAPICalled') console.log(message.params.args.map(item=>item.value||item.description||'').join(' '))
    if (message.method === 'Runtime.exceptionThrown') console.log(JSON.stringify(message.params.exceptionDetails))
    if (!message.id) return
    const waiter = pending.get(message.id)
    pending.delete(message.id)
    if (!waiter) return
    if (message.error) waiter.reject(Error(JSON.stringify(message.error)))
    else waiter.resolve(message.result)
  }
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const sequence = ++id
    const timer = setTimeout(() => { pending.delete(sequence); reject(Error('CDP timeout: ' + method)) }, 30000)
    pending.set(sequence, { resolve: value => { clearTimeout(timer); resolve(value) }, reject: error => { clearTimeout(timer); reject(error) } })
    socket.send(JSON.stringify({ id: sequence, method, params }))
  })
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true })
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  await call('Runtime.enable')
  await call('Page.enable')
  await call('Page.bringToFront')
  for (const [name, width, reduced] of [['desktop', 1440, false], ['mobile', 390, false], ['reduced', 768, true]]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height: 1050, deviceScaleFactor: 1, mobile: width < 600 })
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] })
    await call('Page.navigate', { url: 'http://127.0.0.1:5197/.artifacts/verify/task-directory-20261211/index.html?case=' + name })
    let verified
    for (let i = 0; i < 450; i++) {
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
