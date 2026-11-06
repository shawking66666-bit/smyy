import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
const root=path.resolve(import.meta.dirname,'../..'),out=path.join(root,'.artifacts/verify/paper-acceptance')
// agent 目录名 → agentId（等价 Java UUID.nameUUIDFromBytes；不写死任何具体 UUID，防泄漏）
const nameUUIDFromBytes=(input)=>{const b=Buffer.from(crypto.createHash('md5').update(Buffer.from(input,'utf8')).digest());b[6]=(b[6]&0x0f)|0x30;b[8]=(b[8]&0x3f)|0x80;const h=b.toString('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`}
const AGENT_NAME=(process.env.VITE_TJDC_AGENT_NAME||'市场调查').trim()||'市场调查'
const metadataPath=path.join(out,'run.json'),mode=process.argv[2]||'status'
const targets=await(await fetch('http://127.0.0.1:18734/json/list')).json()
const target=targets.find(t=>t.type==='page'&&t.url.startsWith('http://127.0.0.1:5181/'))
if(!target)throw new Error('独立已登录验收页不存在')
const socket=new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r,j)=>{socket.addEventListener('open',r);socket.addEventListener('error',j)})
let id=0;const pending=new Map()
socket.addEventListener('message',event=>{const m=JSON.parse(String(event.data)),p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result)}})
const send=expression=>new Promise((resolve,reject)=>{const key=++id;const timer=setTimeout(()=>{pending.delete(key);reject(new Error('CDP timeout'))},25000);pending.set(key,{resolve,reject,timer});socket.send(JSON.stringify({id:key,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}}))})
try{
 let meta=fs.existsSync(metadataPath)?JSON.parse(fs.readFileSync(metadataPath,'utf8')):null
 if(mode==='stage-inputs'){
  if(!meta)throw new Error('缺少第一次试运行记录')
  const live=JSON.parse(fs.readFileSync(path.join(out,'live-readiness.json'),'utf8'))
  const snapshot={},mapping=[]
  for(const input of live.inputs){
   if(!input.savedAs||input.path.includes('/selftest/')||input.path.includes('/_probe/')||input.path.includes('/paper/'))continue
   const content=fs.readFileSync(path.join(out,input.savedAs),'utf8');snapshot[input.path]=content
   mapping.push({sourcePath:input.path,sha256:crypto.createHash('sha256').update(content).digest('hex')})
  }
  const sourcePaths=live.artifactPaths.filter(p=>/\/code\/(?:src\/.*\.py|main\.py|manifest\.json|quality_contract\.json)$/.test(p)&&!p.includes('/selftest/'))
  sourcePaths.push('artifacts/20261030_E_7k2m9x/analysis/input_digest.md')
  const read=await send(`(async()=>{const {rawFetchWithAuth}=await import('/src/api/http.ts');const rows=[];for(const path of ${JSON.stringify(sourcePaths)}){const response=await rawFetchWithAuth('/api/agents/'+${JSON.stringify(meta.agentId)}+'/sessions/'+${JSON.stringify(meta.sourceSession)}+'/artifacts/content?path='+encodeURIComponent(path),{method:'GET',timeoutMs:20000});const body=await response.json();if(response.ok&&typeof body.content==='string')rows.push({path,content:body.content});else throw new Error('输入读取失败 '+path+' HTTP '+response.status);}return rows;})()`)
  if(read.exceptionDetails)throw new Error(JSON.stringify(read.exceptionDetails))
  for(const input of read.result.value){snapshot[input.path]=input.content;mapping.push({sourcePath:input.path,sha256:crypto.createHash('sha256').update(input.content).digest('hex')})}
  snapshot['source_lineage.json']=JSON.stringify({sourceSession:meta.sourceSession,sourceCase:'20261030_E_7k2m9x',files:mapping,solverExecuted:false},null,2)
  const bytes=Buffer.from(JSON.stringify({files:snapshot}),'utf8')
  fs.writeFileSync(path.join(out,'acceptance-inputs.json'),bytes)
  const extractor="from pathlib import Path\nimport json, sys\nbundle=Path(sys.argv[1]); destination=Path(sys.argv[2]); destination.mkdir(parents=True,exist_ok=True)\nfor name,content in json.loads(bundle.read_text(encoding='utf-8'))['files'].items():\n    target=destination/name\n    target.parent.mkdir(parents=True,exist_ok=True)\n    target.write_text(content,encoding='utf-8')\nprint(str(destination.resolve()))\n"
  const next={...meta,sessionId:'main-'+crypto.randomUUID(),runId:crypto.randomUUID(),staged:true,previousSession:meta.sessionId,startedAt:null}
  const result=await send(`(async()=>{const {uploadAttachment}=await import('/src/api/attachment.ts');const {rawFetchWithAuth}=await import('/src/api/http.ts');const status=await rawFetchWithAuth('/api/agents/'+${JSON.stringify(meta.agentId)}+'/sessions/'+${JSON.stringify(meta.sessionId)}+'/run-status',{method:'GET'});const state=await status.json();if(state.running)throw new Error('旧试运行尚未停止');const files=[];for(const [name,content,type] of [['s5-acceptance-inputs.json',Uint8Array.from(atob(${JSON.stringify(bytes.toString('base64'))}),c=>c.charCodeAt(0)),'application/json'],['extract_acceptance.py',${JSON.stringify(extractor)},'text/plain']]){files.push(await uploadAttachment(${JSON.stringify(next.agentId)},${JSON.stringify(next.sessionId)},new File([content],name,{type})));}return files;})()`)
  if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails))
  next.attachments=result.result.value
  fs.writeFileSync(path.join(out,'run-attempt-1.json'),JSON.stringify(meta,null,2));fs.writeFileSync(metadataPath,JSON.stringify(next,null,2))
  console.log(JSON.stringify({sessionId:next.sessionId,inputFiles:mapping.length,attachments:next.attachments},null,2))
 }else if(mode==='stage-author-inputs'||mode==='stage-qa-inputs'){
  const status=JSON.parse(fs.readFileSync(path.join(out,'run-status.json'),'utf8'))
  const role=mode==='stage-author-inputs'?'论文生成智能体':'质检智能体'
  const author=status.subagents.body.find(a=>a.agentId===role&&a.status==='BLOCKED')
  if(!author)throw new Error('没有已核实的阻断子会话：'+role)
  const inputs=Object.entries(JSON.parse(fs.readFileSync(path.join(out,'acceptance-inputs.json'),'utf8')).files).map(([sourcePath,content],i)=>({sourcePath,content,name:'s5-'+String(i).padStart(2,'0')+'-'+path.posix.basename(sourcePath)}))
  if(mode==='stage-qa-inputs'){
   const generated=JSON.parse(fs.readFileSync(path.join(out,'generated-manifest.json'),'utf8'))
   for(const file of generated.files.filter(f=>/\.(md|json)$/.test(f.path))){
    const bytes=fs.readFileSync(path.join(out,file.savedAs));if(crypto.createHash('sha256').update(bytes).digest('hex')!==file.sha256)throw new Error('待审文件快照改变')
    inputs.push({sourcePath:file.path.replace(/^sub-[^/]+\//,''),content:bytes.toString('utf8'),name:'s5-'+String(inputs.length).padStart(2,'0')+'-'+path.posix.basename(file.path)})
   }
  }
  const result=await send(`(async()=>{const {uploadAttachment}=await import('/src/api/attachment.ts');const rows=[];for(const input of ${JSON.stringify(inputs)}){const file=await uploadAttachment(${JSON.stringify(meta.agentId)},${JSON.stringify(author.sessionId)},new File([input.content],input.name,{type:'text/plain'}));rows.push({sourcePath:input.sourcePath,...file});}return rows;})()`)
  if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails))
  const record={sessionId:author.sessionId,files:result.result.value}
  fs.writeFileSync(path.join(out,mode==='stage-author-inputs'?'author-attachments.json':'qa-attachments.json'),JSON.stringify(record,null,2))
  console.log(JSON.stringify({sessionId:author.sessionId,count:record.files.length},null,2))
 }else if(mode==='capture'){
  const result=await send(`(async()=>{const {fetchArtifactTree,fetchArtifactContent,fetchArtifactBytes}=await import('/src/api/artifact.ts');const tree=await fetchArtifactTree(${JSON.stringify(meta.agentId)},${JSON.stringify(meta.sessionId)}),paths=[];const walk=nodes=>{for(const n of nodes){if(n.type==='dir')walk(n.children||[]);else if(/\\/(paper|qa)\\//.test(n.path)&&/\\.(md|json|svg|png)$/.test(n.path))paths.push(n.path)}};walk(tree);const rows=[];for(const path of paths){if(path.endsWith('.png')){const bytes=await fetchArtifactBytes(${JSON.stringify(meta.agentId)},${JSON.stringify(meta.sessionId)},path);let binary='';for(const b of bytes)binary+=String.fromCharCode(b);rows.push({path,base64:btoa(binary)});}else{const file=await fetchArtifactContent(${JSON.stringify(meta.agentId)},${JSON.stringify(meta.sessionId)},path);if(file.content!==null)rows.push({path,content:file.content});}}return rows;})()`)
  if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails))
  const rows=[]
  for(const file of result.result.value){
   const bytes=file.base64?Buffer.from(file.base64,'base64'):Buffer.from(file.content,'utf8'),sha256=crypto.createHash('sha256').update(bytes).digest('hex')
   const savedAs=path.join('generated',sha256.slice(0,16)+'-'+path.posix.basename(file.path))
   fs.mkdirSync(path.join(out,'generated'),{recursive:true});fs.writeFileSync(path.join(out,savedAs),bytes)
   rows.push({path:file.path,sha256,savedAs,size:bytes.length})
  }
  fs.writeFileSync(path.join(out,'generated-manifest.json'),JSON.stringify({sessionId:meta.sessionId,capturedAt:new Date().toISOString(),files:rows},null,2))
  console.log(JSON.stringify(rows,null,2))
 }else if(mode==='interrupt'){
  if(!meta)throw new Error('尚无验收运行')
  const result=await send(`(async()=>{const {interruptSession}=await import('/src/api/taskSync.ts');return {interrupted:await interruptSession(${JSON.stringify(meta.sessionId)})};})()`)
  if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails))
  console.log(JSON.stringify(result.result.value,null,2))
 }else if(mode==='start'||mode==='continue'){
  if(mode==='start'&&meta&&!meta.staged)throw new Error('验收运行已登记，不能重复发起；改用 status')
  if(mode==='continue'&&!meta)throw new Error('缺少原验收会话')
  const deployment=JSON.parse(fs.readFileSync(path.join(out,'deployment.json'),'utf8'))
  if(!deployment.complete)throw new Error('新版规则未校验通过')
  meta=mode==='continue'?{...meta,runId:crypto.randomUUID(),continuedAt:new Date().toISOString()}:meta?.staged?{...meta,staged:false,startedAt:new Date().toISOString()}:{agentId:nameUUIDFromBytes(AGENT_NAME),sessionId:'main-'+crypto.randomUUID(),runId:crypto.randomUUID(),startedAt:new Date().toISOString(),sourceSession:'main-11c2beb0-7584-40de-8cb0-7e1868523b4a'}
  fs.writeFileSync(metadataPath,JSON.stringify(meta,null,2))
  let prompt=fs.readFileSync(mode==='continue'?path.resolve(root,process.argv[3]):path.join(root,'outputs/paper-acceptance-20261103/独立验收任务.md'),'utf8')
  if(mode==='start'&&meta.attachments){
   const archive=meta.attachments.find(a=>a.fileName.endsWith('.json')).ref.replace(/^@/,'')
   const extractor=meta.attachments.find(a=>a.fileName.endsWith('.py')).ref.replace(/^@/,'')
   const start=prompt.indexOf('读取跨会话输入时'),end=prompt.indexOf('\n\n## 已知结果缺口',start)
   prompt=prompt.slice(0,start)+`原材料已通过正式附件接口复制到你当前会话，不要再读取原会话根目录。JSON 文件集合 ${archive}，只负责按原路径还原文本的标准库脚本 ${extractor}。先用文件工具核对这两个相对路径；该运行器实际使用 POSIX 会话目录，第一次隔离试运行已确认文件工具拒绝跨会话绝对路径。不要借 shell 越出允许根，不再探测系统目录或查找其他会话。仅在当前会话还原输入：sh "$TJDC_SKILLS_DIR/mm-2-Web动画实现规范/scripts/run.sh" "$TJDC_SESSION_DIR/${extractor}" "$TJDC_SESSION_DIR/${archive}" "$TJDC_SESSION_DIR/acceptance_input"。如包装脚本路径不可用，报告准确缺项，不用猜测盘符或 Windows 命令。还原后全部输入位于当前会话 acceptance_input/artifacts/20261030_E_7k2m9x/，source_lineage.json 记录原会话和每个文件 SHA256。所有上面的原会话路径均只作来源说明，读取时以还原后的会话内副本为准，内容未变。优先由论文作者在 shared 工作区读取，不要重复求解或盘点数据。`+prompt.slice(end)
  }
  const result=await send(`(async()=>{
   const {runAgui,parseAguiStream,userMessage}=await import('/src/api/agui.ts');
   const metadata=${JSON.stringify(meta)};
   const {rawFetchWithAuth}=await import('/src/api/http.ts');
   const activity=await rawFetchWithAuth('/api/agents/'+metadata.agentId+'/sessions/'+metadata.sessionId+'/run-status',{method:'GET'});
   if(!activity.ok||(await activity.json()).running)throw new Error('会话状态未知或上次运行尚未停止');
   window.__paperAcceptanceHistory??=[];if(window.__paperAcceptance)window.__paperAcceptanceHistory.push(window.__paperAcceptance);
   window.__paperAcceptance={...metadata,status:'starting',events:[],error:null};
   void(async()=>{const job=window.__paperAcceptance;try{const response=await runAgui(metadata.agentId,{threadId:metadata.sessionId,runId:metadata.runId,messages:[userMessage(crypto.randomUUID(),${JSON.stringify(prompt)})]});job.status='streaming';await parseAguiStream(response,event=>{job.events.push(event);job.lastEvent=event.type;if(event.type==='RUN_ERROR')job.error=event.message||event.error||'RUN_ERROR';});job.status=job.error?'error':'stream-ended';}catch(error){job.status='error';job.error=error.message;}})();
   return {started:true,sessionId:metadata.sessionId,runId:metadata.runId};
  })()`)
  if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails))
  console.log(JSON.stringify(result.result.value,null,2))
 }else{
  if(!meta)throw new Error('尚无验收运行')
  const result=await send(`(async()=>{
   const job=window.__paperAcceptance;
   const {rawFetchWithAuth}=await import('/src/api/http.ts');const base='/api/agents/'+${JSON.stringify(meta.agentId)}+'/sessions/'+${JSON.stringify(meta.sessionId)};
   const read=async suffix=>{const response=await rawFetchWithAuth(base+suffix,{method:'GET',timeoutMs:15000});return {status:response.status,body:await response.json()}};
   const [tree,activity,subagents,transcript,progress]=await Promise.all([read('/artifacts'),read('/run-status'),read('/subagents'),read('/transcript?limit=8'),read('/progress')]);
   if(transcript.body?.messages)transcript.body.messages=transcript.body.messages.map(m=>({...m,content:m.content.filter(b=>b.type!=='thinking')}));
   let authorTranscript=null;const author=subagents.body?.find?.(a=>a.agentId==='论文生成智能体');
   if(author){const response=await rawFetchWithAuth('/api/agents/'+${JSON.stringify(meta.agentId)}+'/sessions/'+author.sessionId+'/transcript?limit=3',{method:'GET'});authorTranscript={status:response.status,body:await response.json()};if(authorTranscript.body?.messages)authorTranscript.body.messages=authorTranscript.body.messages.map(m=>({...m,content:m.content.filter(b=>b.type!=='thinking')}));}
   return {status:job?.status||'page-reloaded',error:job?.error,eventCount:job?.events.length,lastEvent:job?.lastEvent,events:job?.events||[],tree,activity,subagents,transcript,progress,authorTranscript};
  })()`)
  if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails))
  const value=result.result.value
  fs.writeFileSync(path.join(out,'run-status.json'),JSON.stringify(value,null,2))
  const files=[];const walk=nodes=>{for(const n of nodes){if(n.type==='dir')walk(n.children||[]);else files.push({path:n.path,size:n.size})}}
  if(value.tree.status===200&&Array.isArray(value.tree.body))walk(value.tree.body)
  const text=value.events.filter(e=>e.type==='TEXT_MESSAGE_CONTENT').map(e=>e.delta||'').join('')
  const messages=value.transcript?.body?.messages?.slice(-3).map(m=>({id:m.id,role:m.role,createdAt:m.createdAt,content:m.content.map(b=>({type:b.type,name:b.name,text:b.text?.slice(-1200),output:b.output?.slice(-1200),input:b.input?.slice(0,1200)}))}))
  const authorMessages=value.authorTranscript?.body?.messages?.map(m=>({createdAt:m.createdAt,content:m.content.map(b=>({type:b.type,name:b.name,text:b.text?.slice(-800),output:b.output?.slice(0,800),input:b.input?.slice(0,400)}))}))
  console.log(JSON.stringify({status:value.status,error:value.error,eventCount:value.eventCount,lastEvent:value.lastEvent,activity:value.activity,files,subagents:value.subagents,latestText:text.slice(-2000),messages,progress:value.progress,authorMessages},null,2))
 }
}finally{socket.close()}
