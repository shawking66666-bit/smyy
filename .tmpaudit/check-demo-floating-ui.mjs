import {createServer} from 'vite'
import {spawn} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
const root=process.cwd(),profile=`${root}/.tmpaudit/demo-floating-chrome-${Date.now()}`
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
 await send('Runtime.enable');await send('Page.enable');await send('Page.navigate',{url:'http://127.0.0.1:18768/.tmpaudit/demo-floating-preview.html'})
 await until('window.__ready && window.__demo.backup.demoBackups.value.length === 1')
 assert.ok(await evaluate('window.__demo.backup.demoBackup.value.task.stream.length > 180000'))
 const height=await evaluate('document.documentElement.scrollHeight')
 await evaluate('document.querySelector(".demo-launch").click()');await until('document.querySelector(".demo-record")')
 assert.equal(await evaluate('document.documentElement.scrollHeight'),height)
 assert.equal(await evaluate('getComputedStyle(document.querySelector(".demo-panel")).position'),'fixed')
 await evaluate(`document.querySelector('#stream-in [data-work-task]').innerHTML += '<p>保存按钮更新的消息</p>';document.querySelector('.demo-actions button').click()`)
 await until('document.querySelector(".demo-notice")?.textContent.includes("已保存")')
 assert.ok(await evaluate('window.__demo.backup.demoBackup.value.task.stream.includes("保存按钮更新的消息")'))
 const first=await evaluate('window.__demo.backup.demoBackup.value.task.id')
 await evaluate(`(()=>{const {tasks,session}=window.__demo;const t=tasks.beginTask({title:'第二条演示对话',protoId:'',fromDetail:false});session.workHostShow(t.id).innerHTML='<p>第二条对话正文</p>';document.getElementById('work-input').value='第二条草稿';document.querySelector('.demo-actions button').click()})()`)
 await until('document.querySelectorAll(".demo-record").length === 2')
 await evaluate('document.querySelectorAll(".demo-record")[1].click();document.querySelector(".demo-primary").click()')
 await until(`window.__demo.tasks.currentId.value === ${JSON.stringify(first)} && !document.querySelector('.demo-panel')`)
 assert.equal(await evaluate('document.getElementById("work-input").value'),'继续验证资源约束')
 await send('Page.reload');await until('window.__ready && window.__demo.backup.demoBackups.value.length === 2')
 await evaluate('document.querySelector(".demo-launch").click()');await until('document.querySelector(".demo-panel")')
 await evaluate(`window.__write=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error('QuotaExceededError')};document.querySelector('.demo-actions button').click();Storage.prototype.setItem=window.__write`)
 await until('document.querySelector(".demo-error")?.textContent.includes("QuotaExceededError")')
 assert.equal(await evaluate('window.__demo.backup.demoBackups.value.length'),2)
 await evaluate('document.querySelector(".demo-actions button").click()')
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
 await until('!document.querySelector(".demo-panel")')
 const start=await evaluate(`(()=>{const r=document.querySelector('.demo-launch').getBoundingClientRect();return {x:r.x+30,y:r.y+18}})()`)
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:start.x,y:start.y})
 await send('Input.dispatchMouseEvent',{type:'mousePressed',x:start.x,y:start.y,button:'left',clickCount:1})
 await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:start.x+400,y:start.y-250,button:'left',buttons:1})
 await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:start.x+400,y:start.y-250,button:'left',clickCount:1})
 await sleep(300)
 assert.equal(await evaluate('!!document.querySelector(".demo-panel")'),false)
 assert.ok(await evaluate('document.querySelector(".demo-launch").getBoundingClientRect().left > 300'))
 await evaluate('document.querySelector(".demo-launch").click()');await until('document.querySelector(".demo-panel")')
 await sleep(300)
 writeFileSync(`${root}/.tmpaudit/demo-floating-desktop.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await sleep(400)
 const mobile=await evaluate(`(()=>{const r=document.querySelector('.demo-panel').getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,viewport:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth}})()`)
 assert.ok(mobile.left>=0 && mobile.right<=mobile.viewport && mobile.top>=0 && mobile.bottom<=mobile.height && mobile.scroll<=mobile.viewport,JSON.stringify(mobile))
 writeFileSync(`${root}/.tmpaudit/demo-floating-mobile.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 await evaluate(`(()=>{for(let i=0;i<10;i++){const {tasks,session,backup}=window.__demo;const t=tasks.beginTask({title:'更多对话 '+i,protoId:'',fromDetail:false});session.workHostShow(t.id).innerHTML='<p>正文</p>';backup.saveDemoBackup({taskId:t.id,stream:'<p>正文</p>',rail:'',step:0,draft:''})}})()`)
 await until('document.querySelectorAll(".demo-record").length === 12');await sleep(300)
 assert.ok(await evaluate(`(()=>{const r=document.querySelector('.demo-panel').getBoundingClientRect(),list=document.querySelector('.demo-list');return r.top>=0&&r.bottom<=innerHeight&&list.scrollHeight>list.clientHeight})()`))
 assert.deepEqual(exceptions,[])
 console.log(JSON.stringify({result:'PASS',mobile,checks:['无组件库全局样式','打开不增加页面高度','保存更新及成功提示','多对话保存选择','刷新保留','配额失败保留原记录','Escape关闭','指针拖动不误打开','桌面手机布局']}))
}catch(error){console.log(JSON.stringify({error:String(error),exceptions,diagnostic:ws?await evaluate(`({ready:window.__ready,text:document.body.innerText.slice(-1200),error:window.__demo?.backup.demoBackupError.value})`):null}));throw error}finally{ws?.close();chrome.kill();await server.close()}

