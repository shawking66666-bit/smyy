import {createServer} from 'vite'
import {spawn} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
const root=process.cwd(),profile=`${root}/.tmpaudit/demo-backup-chrome-${Date.now()}`
mkdirSync(profile,{recursive:true})
const server=await createServer({root,server:{port:18768,strictPort:true,host:'127.0.0.1',open:false}})
await server.listen()
const chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=18769',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check','--window-size=1440,1000','about:blank'],{stdio:'ignore',windowsHide:true})
let ws,sequence=0;const pending=new Map(),exceptions=[]
function send(method,params={}){return new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))})}
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value}
async function until(expression){for(let i=0;i<100;i++){if(await evaluate(expression))return;await sleep(100)}throw Error('未等到 '+expression)}
try{
 let target;for(let i=0;i<60;i++){try{target=(await(await fetch('http://127.0.0.1:18769/json/list')).json()).find(x=>x.type==='page');if(target)break}catch{}await sleep(250)}assert.ok(target)
 ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject})
 ws.onmessage=event=>{const m=JSON.parse(event.data);if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails);const w=pending.get(m.id);if(!w)return;pending.delete(m.id);m.error?w.reject(Error(m.error.message)):w.resolve(m.result)}
 await send('Runtime.enable');await send('Page.enable');await send('Page.navigate',{url:'http://127.0.0.1:18768/.tmpaudit/demo-backup-preview.html'})
 await until('window.__ready && window.__demo.backup.demoBackup.value')
 assert.ok(await evaluate('window.__demo.backup.demoBackup.value.task.stream.length > 180000'))
 assert.equal(await evaluate('window.__demo.backup.demoBackup.value.draft'),'继续验证资源约束')
 await evaluate('document.querySelector(".demo-launch").click()');await until('document.querySelector(".demo-record")')
 await sleep(300)
 writeFileSync(`${root}/.tmpaudit/demo-backup-desktop.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 const savedAt=await evaluate('window.__demo.backup.demoBackup.value.savedAt')
 await send('Page.reload');await until('window.__ready && window.__demo.backup.demoBackup.value')
 assert.equal(await evaluate('window.__demo.backup.demoBackup.value.savedAt'),savedAt)
 await evaluate(`(()=>{window.__demo.tasks.beginTask({title:'另一条当前任务',protoId:'',fromDetail:false});document.getElementById('work-input').value='另一任务的草稿';})()`)
 await evaluate('document.querySelector(".demo-launch").click()');await until('document.querySelector(".demo-primary")')
 await evaluate('document.querySelector(".demo-primary").click()')
 await until('window.__demo.tasks.currentId.value === window.__demo.backup.demoBackup.value.task.id')
 assert.equal(await evaluate('document.getElementById("work-input").value'),'继续验证资源约束')
 await evaluate(`(()=>{const {tasks,runtime}=window.__demo;for(let i=0;i<13;i++)tasks.beginTask({title:'其他任务'+i,protoId:'',fromDetail:false});document.getElementById('stream-in').innerHTML='';runtime.workHosts={};runtime.workHostId='';document.getElementById('work-input').value='';})()`)
 assert.equal(await evaluate('window.__demo.tasks.getTask(window.__demo.backup.demoBackup.value.task.id)'),null)
 await evaluate('document.querySelector(".demo-launch").click()');await until('document.querySelector(".demo-primary")')
 await evaluate('document.querySelector(".demo-primary").click()')
 await until('window.__demo.runtime.workHostId === window.__demo.backup.demoBackup.value.task.id')
 assert.equal(await evaluate('window.__demo.tasks.currentTask().threadId'),'main-demo-ui')
 assert.equal(await evaluate('document.getElementById("work-input").value'),'继续验证资源约束')
 assert.ok(await evaluate('document.querySelector("#stream-in [data-work-task]").innerHTML.length > 180000'))
 await evaluate('document.querySelector(".demo-launch").click()');await until('document.querySelector(".demo-record")')
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await sleep(400)
 const mobile=await evaluate(`(()=>{const r=document.querySelector('.el-dialog').getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom,viewport:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth}})()`)
 assert.ok(mobile.left>=0 && mobile.right<=mobile.viewport && mobile.bottom<=mobile.height && mobile.scroll<=mobile.viewport)
 writeFileSync(`${root}/.tmpaudit/demo-backup-mobile.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 assert.deepEqual(exceptions,[])
 console.log(JSON.stringify({result:'PASS',mobile,checks:['初次自动保存','完整长对话','草稿','刷新保留检查点','淘汰后恢复原任务与会话','桌面','手机']}))
}catch(error){console.log(JSON.stringify({error:String(error),exceptions,diagnostic:ws?await evaluate(`({ready:window.__ready,location:location.href,text:document.body.innerText.slice(0,2000),backup:window.__demo?.backup.demoBackup.value,error:window.__demo?.backup.demoBackupError.value})`):null}));throw error}finally{ws?.close();chrome.kill();await server.close()}


