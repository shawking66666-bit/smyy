import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
const root = path.resolve(import.meta.dirname, '../..')
const out = path.join(root, '.artifacts/verify/paper-acceptance')
// Full private artifacts/backups are opt-in and require the user's explicit authorization.
const capturePrivate = process.argv.includes('--capture-private')
fs.mkdirSync(out, { recursive: true })
const targets = await (await fetch('http://127.0.0.1:18734/json/list')).json()
const target = targets.find(t => t.type === 'page' && t.url.startsWith('http://127.0.0.1:5181/'))
if (!target) throw new Error('独立验收浏览器中没有本地工作台页面')
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { socket.addEventListener('open', resolve); socket.addEventListener('error', reject) })
let sequence = 0
const pending = new Map()
socket.addEventListener('message', event => {
  const message = JSON.parse(String(event.data)), entry = pending.get(message.id)
  if (!entry) return
  clearTimeout(entry.timer); pending.delete(message.id)
  message.error ? entry.reject(new Error(JSON.stringify(message.error))) : entry.resolve(message.result)
})
const send = (method, params) => new Promise((resolve, reject) => {
  const id = ++sequence
  const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout ' + method)) }, 25000)
  pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }))
})
const hash = s => crypto.createHash('sha256').update(s.replace(/\r\n/g, '\n')).digest('hex')
const definitionRoot = path.join(root, 'agent/数学建模解答助手')
const localFiles = ['AGENTS.md', 'subagents/论文生成智能体.md', 'subagents/质检智能体.md', 'skills/mm-5-CUMCM论文模板/SKILL.md', 'skills/mm-5-CUMCM论文模板/references/逐问写作与审核.md', 'skills/mm-5-CUMCM论文模板/references/结构篇幅与图文编排.md', 'skills/mm-5-CUMCM论文模板/references/来源与适用边界.md']
try {
  const expression = `(async()=>{
    const {rawFetchWithAuth}=await import('/src/api/http.ts');
    const {AGENT_ID}=await import('/src/config/index.ts');
    const read=async suffix=>{const response=await rawFetchWithAuth('/api/agents/'+AGENT_ID+suffix,{method:'GET',timeoutMs:20000});return {status:response.status,body:await response.json()}};
    const definition=await read('/file-definition');
    const rules={};
    for(const file of ${JSON.stringify(localFiles.filter(p => p.startsWith('skills/')))}){
      rules[file]=await read('/skills/file?path='+encodeURIComponent(file.slice('skills/'.length)));
    }
    const sessions=await read('/sessions?includeArchived=false');
    const sessionId='main-11c2beb0-7584-40de-8cb0-7e1868523b4a';
    const tree=${capturePrivate} ? await read('/sessions/'+sessionId+'/artifacts') : {status:null,body:[]};
    const files=[];const walk=nodes=>{for(const node of nodes){if(node.type==='dir')walk(node.children||[]);else files.push(node)}};
    if(tree.status===200&&Array.isArray(tree.body))walk(tree.body);
    const required=/\\/(?:facts\\.json|problem_contract\\.json|solution_map\\.json|analysis_result\\.json|spec\\.json|expected_outputs\\.json|claims\\.json|results_manifest\\.json|qa_return\\.json|qa_paper\\.json|analysis_v[\\d.]+\\.md|paper_v[\\w.]+\\.md|supporting_files\\.json|README_RUN\\.md)$/i;
    const inputs=[];
    for(const file of files.filter(f=>f.path.includes('/20261030_E_7k2m9x/')&&required.test(f.path))){
      const result=await read('/sessions/'+sessionId+'/artifacts/content?path='+encodeURIComponent(file.path));
      inputs.push({path:file.path,status:result.status,content:result.body?.content,reason:result.body?.reason});
    }
    return {agentId:AGENT_ID,definition,rules,sessions,inputs,treeStatus:tree.status,sourceSession:sessionId,artifactPaths:files.map(f=>f.path)};
  })()`
  const evaluated = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (evaluated.exceptionDetails) throw new Error('浏览器只读核对失败：' + JSON.stringify(evaluated.exceptionDetails))
  const value = evaluated.result.value
  const remote = value.definition.status === 200 ? value.definition.body : {}
  const comparisons = localFiles.map(file => {
    let content, status = value.definition.status
    if (file === 'AGENTS.md') content = remote.agentsMd
    else if (file.startsWith('subagents/')) content = remote.subagents?.[file.slice('subagents/'.length)] ?? remote.subagents?.[path.basename(file, '.md')]
    else { const result = value.rules[file]; status = result.status; content = result.body?.content }
    const local = fs.readFileSync(path.join(definitionRoot, file), 'utf8')
    if (capturePrivate && typeof content === 'string') {
      const backup = path.join(out, 'remote-definition', file)
      fs.mkdirSync(path.dirname(backup), { recursive: true }); fs.writeFileSync(backup, content)
    }
    return { file, httpStatus: status, localHash: hash(local), remoteHash: typeof content === 'string' ? hash(content) : null, matches: typeof content === 'string' && hash(local) === hash(content) }
  })
  const report = {
    agentId: value.agentId, definitionStatus: value.definition.status,
    hasDraft: remote.hasDraft ?? null, version: remote.version ?? null,
    ruleFiles: comparisons,
    sessionStatus: value.sessions.status,
    sessions: value.sessions.status === 200 && Array.isArray(value.sessions.body) ? value.sessions.body.map(s => ({ sessionId: s.sessionId, title: s.title, updatedAt: s.updatedAt })) : [],
    sourceSession: value.sourceSession, treeStatus: value.treeStatus,
    artifactPaths: value.artifactPaths,
    inputs: value.inputs.map((item, index) => {
      let savedAs = null
      if (typeof item.content === 'string') {
        const name = String(index).padStart(2, '0') + '-' + item.path.split('/').at(-1)
        savedAs = path.join('inputs', name)
        fs.mkdirSync(path.join(out, 'inputs'), { recursive: true })
        fs.writeFileSync(path.join(out, savedAs), item.content)
      }
      return { path: item.path, status: item.status, sha256: typeof item.content === 'string' ? hash(item.content) : null, savedAs, reason: item.reason ?? null }
    }),
    mutationPerformed: false,
  }
  fs.writeFileSync(path.join(out, 'live-readiness.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ agentId: report.agentId, ruleFiles: report.ruleFiles, sourceSession: report.sourceSession, treeStatus: report.treeStatus, savedInputCount: report.inputs.filter(i => i.savedAs).length, mutationPerformed: false }, null, 2))
} finally { socket.close() }
