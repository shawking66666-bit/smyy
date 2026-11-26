import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const {build}=require(require.resolve('esbuild',{paths:[require.resolve('vite')]}))
const bundled=await build({entryPoints:['src/engine/jupyterRunner.ts'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{
 name:'controlled-network', setup(api){
  api.onResolve({filter:/^@\/api\/(http|sandboxWorkspace)$/},a=>({path:a.path,namespace:'test-network'}))
  api.onLoad({filter:/.*/,namespace:'test-network'},a=>({contents:a.path.endsWith('/http')
   ? 'export const httpStream=(...a)=>globalThis.sandboxTest.run(...a); export const http={post:(...a)=>globalThis.sandboxTest.post(...a)};'
   : 'export const sandboxWorkspaceApi={download:(...a)=>globalThis.sandboxTest.download(...a)};',loader:'js'}))
 }
}]})
const {JupyterRunner}=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'))
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
const done=()=>new Response('data: {"type":"done","status":"ok"}\n')
const runner=(proto=()=> 'case')=>new JupyterRunner({output(){},status(){},ready(){}},proto)

test('stop waits for acknowledgement and blocks a new request until acknowledged',async()=>{
 const reply=deferred(),ack=deferred();let calls=0
 globalThis.sandboxTest={run:()=>{calls++;return reply.promise},post:()=>ack.promise}
 const r=runner(),first=r.run('print(1)','entry.py',[]).catch(e=>e)
 const stopping=r.stop()
 await assert.rejects(r.run('print(2)','entry.py',[]),/停止/)
 assert.equal(calls,1);assert.equal(r.needsStop,true)
 ack.resolve({});await stopping;assert.equal(r.needsStop,false)
 reply.resolve(done());assert.equal((await first).name,'AbortError')
})
test('an old aborted request finishing cannot clear the next request owner',async()=>{
 const oldReply=deferred(),nextReply=deferred();let calls=0
 globalThis.sandboxTest={run:()=> (++calls===1?oldReply:nextReply).promise,post:async()=>({})}
 const r=runner(),old=r.run('old','entry.py',[]).catch(e=>e)
 await r.stop();const next=r.run('new','entry.py',[])
 oldReply.resolve(done());assert.equal((await old).name,'AbortError')
 await assert.rejects(r.run('third','entry.py',[]),/正在执行/)
 nextReply.resolve(done());assert.equal((await next).exitCode,0)
})
test('failed stop remains recoverable and keeps the original case identity',async()=>{
 const reply=deferred();let proto='original',calls=0;const urls=[]
 globalThis.sandboxTest={run:()=>reply.promise,post:async url=>{urls.push(url);if(++calls===1)throw Error('offline');return {}}}
 const r=runner(()=>proto),pending=r.run('print(1)','entry.py',[]).catch(e=>e)
 proto='other';await assert.rejects(r.stop(),/offline/);assert.equal(r.needsStop,true)
 await r.stop();assert.equal(r.needsStop,false);assert.ok(urls.every(u=>u.includes('/original/interrupt')))
 reply.resolve(done());await pending
})
test('a broken stream is not reported as successful completion and can be stopped',async()=>{
 globalThis.sandboxTest={run:async()=>new Response('data: {"type":"stdout","text":"hello"}\n'),post:async()=>({})}
 const r=runner();await assert.rejects(r.run('print(1)','entry.py',[]),/完成确认/)
 assert.equal(r.needsStop,true);await r.stop();assert.equal(r.needsStop,false)
})
test('a normal Python error with a completion event releases the owner',async()=>{
 globalThis.sandboxTest={run:async()=>new Response('data: {"type":"error","ename":"ImportError","evalue":"bad"}\ndata: {"type":"done","status":"error"}\n'),post:async()=>({})}
 const r=runner();assert.equal((await r.run('bad','entry.py',[])).exitCode,1);assert.equal(r.needsStop,false)
})

test('server preparation progress is shown in both the status and the terminal', async () => {
 const stage = '正在核对 2 个已保存的产物…'
 globalThis.sandboxTest = {
  run: async () => new Response(`data: ${JSON.stringify({type:'status', text:stage})}\ndata: {"type":"done","status":"ok"}\n`),
 }
 const statuses = [], output = []
 const r = new JupyterRunner({status(text){ statuses.push(text) }, output(...line){ output.push(line) }, ready(){}}, () => 'case')
 await r.run('print(1)', 'entry.py', [])
 assert.deepEqual(statuses, [stage])
 assert.deepEqual(output, [['system', `${stage}\n`]])
})

test('only this run’s acknowledged paths are fetched, and persisted files win over display aliases', async () => {
 const downloaded = []
 globalThis.sandboxTest = {
  run: async () => new Response([
   {type:'display', data:{'image/png':'AQ=='}},
   {type:'done', status:'ok', outputs:['output/display_0.png', 'output/new.csv', 'output/new.csv']},
  ].map(event => `data: ${JSON.stringify(event)}\n`).join('')),
  download: async (_case, path) => { downloaded.push(path); return Uint8Array.of(2) },
 }
 const result = await runner().run('print(1)', 'entry.py', [])
 assert.deepEqual(downloaded, ['output/display_0.png', 'output/new.csv'])
 assert.deepEqual(result.files.map(file => [file.path, file.bytes[0], file.persisted]), [
  ['output/display_0.png', 2, true], ['output/new.csv', 2, true],
 ])
})
