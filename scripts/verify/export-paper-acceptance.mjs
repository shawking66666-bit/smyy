import fs from 'node:fs'
import path from 'node:path'
const root=path.resolve(import.meta.dirname,'../..'),evidence=path.join(root,'.artifacts/verify/paper-acceptance')
const meta=JSON.parse(fs.readFileSync(path.join(evidence,'run.json'),'utf8'))
const manifest=JSON.parse(fs.readFileSync(path.join(evidence,'generated-manifest.json'),'utf8'))
const paper=manifest.files.filter(f=>/\/paper\/paper_.*ACCEPTANCE_PARTIAL\.md$/.test(f.path)).sort((a,b)=>b.path.localeCompare(a.path,'en',{numeric:true}))[0]
if(!paper)throw new Error('没有实际作者论文')
const downloads=path.join(root,'outputs/paper-acceptance-20261103/word',paper.sha256.slice(0,12))
fs.mkdirSync(downloads,{recursive:true})
const targets=await(await fetch('http://127.0.0.1:18734/json/list')).json()
const target=targets.find(t=>t.type==='page'&&t.url.startsWith('http://127.0.0.1:5181/'))
if(!target)throw new Error('已登录验收页不可用')
const socket=new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r,j)=>{socket.addEventListener('open',r);socket.addEventListener('error',j)})
let id=0;const pending=new Map()
socket.addEventListener('message',event=>{const m=JSON.parse(String(event.data)),p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result)}})
const send=(method,params)=>new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(new Error('CDP timeout'))},45000);pending.set(key,{resolve,reject,timer});socket.send(JSON.stringify({id:key,method,params}))})
try{
 await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads,eventsEnabled:true})
 const result=await send('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`(async()=>{
  const {fetchArtifactContent}=await import('/src/api/artifact.ts');const {exportDocLocal}=await import('/src/utils/analysis/docExport.ts');const {saveBlob}=await import('/src/api/exportDoc.ts');
  const agent=${JSON.stringify(meta.agentId)},session=${JSON.stringify(meta.sessionId)},path=${JSON.stringify(paper.path)};
  const digest=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))).map(b=>b.toString(16).padStart(2,'0')).join('');
  const before=await fetchArtifactContent(agent,session,path);if(await digest(before.content)!==${JSON.stringify(paper.sha256)})throw new Error('作者源稿仍在变化，重新采集后再导出');
  const doc=await exportDocLocal(agent,session,path,'paper');const after=await fetchArtifactContent(agent,session,path);if(await digest(after.content)!==${JSON.stringify(paper.sha256)})throw new Error('导出期间源稿变化');
  saveBlob(doc.blob,doc.fileName);return {fileName:doc.fileName,size:doc.size};
 })()`})
 if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails))
 const exported=result.result.value,docxPath=path.join(downloads,exported.fileName)
 const end=Date.now()+15000
 while(Date.now()<end&&(!fs.existsSync(docxPath)||fs.statSync(docxPath).size!==exported.size))await new Promise(r=>setTimeout(r,150))
 if(!fs.existsSync(docxPath)||fs.statSync(docxPath).size!==exported.size)throw new Error('浏览器实际下载未完成')
 const record={...exported,docxPath,sourceSession:meta.sessionId,sourcePath:paper.path,sourceSha256:paper.sha256,exportedAt:new Date().toISOString(),method:'production exportDocLocal + saveBlob, authenticated live API, no mocks'}
 fs.writeFileSync(path.join(downloads,'download.json'),JSON.stringify(record,null,2))
 fs.writeFileSync(path.join(evidence,'word-download.json'),JSON.stringify(record,null,2))
 console.log(JSON.stringify(record,null,2))
}finally{socket.close()}
