import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
const root = path.resolve('.')
const out = path.join(root, '.artifacts/verify/explanation-p3-retest')
fs.mkdirSync(out, { recursive: true })
const targets = await (await fetch('http://127.0.0.1:18734/json/list')).json()
const target = targets.find(t => t.type === 'page' && t.url.startsWith('http://127.0.0.1:5181/'))
if (!target) throw Error('独立验收页不存在')
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { socket.addEventListener('open', resolve); socket.addEventListener('error', reject) })
let id = 0
const pending = new Map()
socket.addEventListener('message', e => { const m = JSON.parse(String(e.data)), p = pending.get(m.id); if (p) { clearTimeout(p.timer); pending.delete(m.id); m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result) } })
const evaluate = expression => new Promise((resolve, reject) => { const key = ++id, timer = setTimeout(() => { pending.delete(key); reject(Error('CDP timeout')) }, 45000); pending.set(key, { resolve, reject, timer }); socket.send(JSON.stringify({ id: key, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })) })
try {
  const mode = process.argv[2] || 'readiness'
  let expression
  if (mode === 'readiness') {
    expression = `(async()=>{const {rawFetchWithAuth}=await import('/src/api/http.ts');const {AGENT_ID}=await import('/src/config/index.ts');const read=async s=>{const r=await rawFetchWithAuth('/api/agents/'+AGENT_ID+s,{method:'GET',timeoutMs:20000});return {status:r.status,text:await r.text()}};return {agentId:AGENT_ID,definition:await read('/file-definition'),wrapper:await read('/skills/file?path='+encodeURIComponent('mm-2-Web动画实现规范/scripts/run.sh')),css:await read('/skills/file?path='+encodeURIComponent('mm-2-Web动画实现规范/templates/teaching_motion.css'))};})()`
  } else if (mode === 'start-probe') {
    const ready = JSON.parse(fs.readFileSync(path.join(out, 'readiness.json'), 'utf8'))
    const definition = JSON.parse(ready.definition.text)
    if (ready.definition.status !== 200 || definition.hasDraft) throw Error('已有草稿或未授权，停止覆盖')
    const subs = { ...definition.subagents }
    const name = Object.keys(subs).find(n => n.replace(/\.md$/, '') === '分析动画智能体')
    const before = subs[name]
    const deliveryProbe = process.argv.includes('--delivery-tools')
    subs[name] = deliveryProbe ? before.replace('tools: [', 'tools: [submit_result, report_progress, ') : before.replace(/(workspace:\r?\n\s+mode:) shared/, '$1 isolated')
    if (subs[name] === before) throw Error('候选工作区配置未改变')
    const meta = { agentId: ready.agentId, sessionId: 'main-' + crypto.randomUUID(), runId: crypto.randomUUID(), startedAt: new Date().toISOString() }
    fs.writeFileSync(path.join(out, 'probe-run.json'), JSON.stringify(meta, null, 2))
    fs.writeFileSync(path.join(out, 'candidate-animation-agent.md'), subs[name])
    const prompt = '这是P3交接诊断的隔离工程测试，不是比赛求解，不生成动画或表单。只派发一次分析动画智能体，timeout_seconds=60，任务：加载路径与交接Skill后，在自己的会话工作区写artifacts/p3_context_probe/probe.json，内容为{"probe":true,"purpose":"session-context-and-path"}。文件写出后实际调用submit_result一次，声明该文件，complete=true；如果返回缺少标识或其他失败，不重复调用、不伪造成功，保留错误并按既有TASK_RESULT回报实际产物路径。子智能体自己写文件与交接；总控禁止代写、禁止代提交、禁止兜底。父任务只报告子任务标识、回执和缺项；异步运行时按现有协议结束流等待通知，不取消或重复派发。禁止扫盘、find /或反推宿主路径；正常相对路径不可读时立即报告阻断。'
    expression = `(async()=>{const {rawFetchWithAuth}=await import('/src/api/http.ts');const {runAgui,parseAguiStream,userMessage}=await import('/src/api/agui.ts');const meta=${JSON.stringify(meta)};const base='/api/agents/'+meta.agentId;const r=await rawFetchWithAuth(base+'/file-definition',{method:'GET'});const current=await r.json();if(!r.ok||current.hasDraft||current.subagents[${JSON.stringify(name)}]!==${JSON.stringify(before)})throw Error('远端定义已改变');const saved=await rawFetchWithAuth(base+'/file-draft',{method:'PUT',body:{agentsMd:current.agentsMd,subagents:${JSON.stringify(subs)}}});if(!saved.ok)throw Error('保存调试草稿失败 HTTP '+saved.status);window.__explanationRetest={...meta,status:'starting',events:[],error:null};void(async()=>{const job=window.__explanationRetest;try{const response=await runAgui(meta.agentId,{threadId:meta.sessionId,runId:meta.runId,forwardedProps:{debug:true},messages:[userMessage(crypto.randomUUID(),${JSON.stringify(prompt)})]});job.status='streaming';await parseAguiStream(response,e=>{job.events.push(e);if(e.type==='RUN_ERROR')job.error=e.message||e.error;});job.status=job.error?'error':'stream-ended';}catch(e){job.status='error';job.error=e.message;}})();return {started:true,...meta,draftStatus:saved.status,published:false};})()`
  } else if (mode === 'discard-probe') {
    const ready = JSON.parse(fs.readFileSync(path.join(out, 'readiness.json'), 'utf8'))
    const expected = fs.readFileSync(path.join(out, 'candidate-animation-agent.md'), 'utf8')
    expression = `(async()=>{const {rawFetchWithAuth}=await import('/src/api/http.ts');const base='/api/agents/'+${JSON.stringify(ready.agentId)};const r=await rawFetchWithAuth(base+'/file-definition',{method:'GET'});const d=await r.json();const name=Object.keys(d.subagents||{}).find(n=>n.replace(/\\.md$/,'')==='分析动画智能体');if(!r.ok||!d.hasDraft||d.subagents[name]!==${JSON.stringify(expected)})throw Error('当前草稿与本轮候选不一致，停止清理');const removed=await rawFetchWithAuth(base+'/file-draft',{method:'DELETE'});const check=await rawFetchWithAuth(base+'/file-definition',{method:'GET'});const verified=await check.json();return {status:removed.status,hasDraft:verified.hasDraft,published:false};})()`
  } else if (mode === 'probe-status') {
    const meta = JSON.parse(fs.readFileSync(path.join(out, 'probe-run.json'), 'utf8'))
    expression = `(async()=>{const {rawFetchWithAuth}=await import('/src/api/http.ts');const base='/api/agents/'+${JSON.stringify(meta.agentId)}+'/sessions/'+${JSON.stringify(meta.sessionId)};const read=async s=>{const r=await rawFetchWithAuth(base+s,{method:'GET',timeoutMs:20000});return {status:r.status,body:await r.json()}};const [activity,subagents,tree,transcript]=await Promise.all([read('/run-status'),read('/subagents'),read('/artifacts'),read('/transcript?limit=5')]);const job=window.__explanationRetest;return {status:job?.status,error:job?.error,eventCount:job?.events.length,activity,subagents,tree,messages:transcript.body?.messages?.map(m=>({role:m.role,content:m.content?.map(b=>({type:b.type,name:b.name,text:b.text?.slice(-1800),output:b.output?.slice?.(0,700)}))})),toolEvents:job?.events.filter(e=>/TOOL_CALL_(START|RESULT)/.test(e.type)).slice(-8)};})()`
  } else {
    expression = fs.readFileSync(process.argv[3], 'utf8')
  }
  const result = await evaluate(expression)
  if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails))
  const value = result.result.value
  fs.writeFileSync(path.join(out, mode + '.json'), JSON.stringify(value, null, 2))
  if (mode === 'readiness') {
    const definition = JSON.parse(value.definition.text)
    const wrapper = value.wrapper.status === 200 ? JSON.parse(value.wrapper.text).content : null
    console.log(JSON.stringify({agentId:value.agentId,definitionStatus:value.definition.status,hasDraft:definition.hasDraft,version:definition.version,wrapperStatus:value.wrapper.status,shellLfValid:typeof wrapper==='string'&&!wrapper.includes('\r'),cssStatus:value.css.status,subagents:Object.keys(definition.subagents||{})}))
  } else if (mode === 'probe-status') {
    console.log(JSON.stringify({status:value.status,error:value.error,eventCount:value.eventCount,activity:value.activity,subagents:value.subagents,tree:value.tree,messages:value.messages?.map(m=>({role:m.role,content:m.content?.filter(b=>b.type==='text').map(b=>b.text?.slice(-900))})),toolEvents:value.toolEvents?.map(e=>({...e,content:e.content?.slice(0,450)}))}))
  } else console.log(JSON.stringify(value))
} finally { socket.close() }
