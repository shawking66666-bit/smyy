import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'.artifacts/verify/paper-acceptance')
const packageRoot=path.join(root,'outputs/paper-acceptance-20261103')
const plan=JSON.parse(fs.readFileSync(path.join(packageRoot,'sync-plan.json'),'utf8'))
const hash=s=>crypto.createHash('sha256').update(s.replace(/\r\n/g,'\n')).digest('hex')
const files=plan.changes.map(change=>{
 const content=fs.readFileSync(path.join(packageRoot,'payload',change.path),'utf8')
 if(hash(content)!==change.after_sha256_lf)throw new Error('审查后文件改变：'+change.path)
 return {...change,content}
})
const targets=await(await fetch('http://127.0.0.1:18734/json/list')).json()
const target=targets.find(t=>t.type==='page'&&t.url.startsWith('http://127.0.0.1:5181/'))
if(!target)throw new Error('验收登录页不存在')
const socket=new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r,j)=>{socket.addEventListener('open',r);socket.addEventListener('error',j)})
let id=0;const pending=new Map()
socket.addEventListener('message',e=>{const m=JSON.parse(String(e.data)),p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result)}})
const send=(method,params)=>new Promise((resolve,reject)=>{const key=++id;const timer=setTimeout(()=>{pending.delete(key);reject(new Error('CDP timeout'))},45000);pending.set(key,{resolve,reject,timer});socket.send(JSON.stringify({id:key,method,params}))})
try{
 const expression=`(async()=>{
  const {rawFetchWithAuth}=await import('/src/api/http.ts');const base='/api/agents/'+${JSON.stringify(plan.agent_id)};
  const files=${JSON.stringify(files)},actions=[];
  const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text.replace(/\\r\\n/g,'\\n'))))).map(b=>b.toString(16).padStart(2,'0')).join('');
  const request=async(suffix,method='GET',body)=>{const response=await rawFetchWithAuth(base+suffix,{method,timeoutMs:20000,...(body?{body}:{})});const text=await response.text();let data;try{data=JSON.parse(text)}catch{data=null}return {status:response.status,data};};
  const definition=await request('/file-definition');if(definition.status!==200||definition.data.hasDraft)throw new Error('远端不可读或存在新草稿，停止覆盖');
  const current=definition.data;
  const subKey=name=>Object.keys(current.subagents).find(k=>k.replace(/\\.md$/,'')===name.replace(/\\.md$/,''));
  for(const file of files){
   let content=null,status=200;
   if(file.path==='AGENTS.md')content=current.agentsMd;
   else if(file.path.startsWith('subagents/'))content=current.subagents[subKey(file.path.split('/').at(-1))];
   else {const read=await request('/skills/file?path='+encodeURIComponent(file.path.slice(7)));status=read.status;content=read.data?.content;}
   if(file.operation==='create'){if(status!==404)throw new Error('新增目标已改变：'+file.path);}
   else if(typeof content!=='string'||await digest(content)!==file.before_sha256_lf)throw new Error('远端在审查后改变：'+file.path);
  }
  const subagents={...current.subagents};for(const file of files.filter(f=>f.path.startsWith('subagents/')))subagents[subKey(file.path.split('/').at(-1))]=file.content;
  const draft=await request('/file-draft','PUT',{agentsMd:files.find(f=>f.path==='AGENTS.md').content,subagents});
  if(draft.status!==200)throw new Error('保存草稿失败 HTTP '+draft.status);actions.push({action:'save-draft',status:draft.status});
  for(const file of files.filter(f=>f.path.startsWith('skills/'))){const result=await request('/skills/file?path='+encodeURIComponent(file.path.slice(7)),'PUT',{content:file.content});actions.push({action:'write-skill',path:file.path,status:result.status});if(result.status<200||result.status>=300)return {complete:false,actions,error:'技能写入失败'};}
  const publish=await request('/file-publish','POST',{});actions.push({action:'publish',status:publish.status,version:publish.data?.version});
  if(publish.status<200||publish.status>=300)return {complete:false,actions,error:'发布失败'};
  const reload=await request('/reload','POST',{});actions.push({action:'reload',status:reload.status,done:reload.data?.done});
  const verified=await request('/file-definition');const checks=[];
  for(const file of files){let content;if(file.path==='AGENTS.md')content=verified.data.agentsMd;else if(file.path.startsWith('subagents/'))content=verified.data.subagents[subKey(file.path.split('/').at(-1))];else content=(await request('/skills/file?path='+encodeURIComponent(file.path.slice(7)))).data?.content;checks.push({path:file.path,matches:typeof content==='string'&&await digest(content)===file.after_sha256_lf});}
  return {complete:checks.every(c=>c.matches)&&reload.status===200,actions,checks,hasDraft:verified.data.hasDraft};
 })()`
 const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
 if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails))
 fs.writeFileSync(path.join(out,'deployment.json'),JSON.stringify(result.result.value,null,2))
 console.log(JSON.stringify(result.result.value,null,2))
 if(!result.result.value.complete)process.exitCode=1
}finally{socket.close()}
