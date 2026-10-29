import {createServer} from 'vite'
import {spawn} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
const root=process.cwd(),profile=`${root}/.tmpaudit/artifact-sandbox-chrome-${Date.now()}`
mkdirSync(profile,{recursive:true})
const server=await createServer({root,server:{port:18778,strictPort:true,host:'127.0.0.1',open:false}});await server.listen()
const chrome=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--remote-debugging-port=18779',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check','--disable-extensions','--window-size=1440,1000','about:blank'],{stdio:'ignore',windowsHide:true})
let ws,sequence=0;const pending=new Map(),exceptions=[]
function send(method,params={}){return new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}))})}
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value}
async function until(expression){for(let i=0;i<150;i++){if(await evaluate(expression))return;await sleep(100)}throw Error('未等到 '+expression)}
try{
 let target;for(let i=0;i<60;i++){try{target=(await(await fetch('http://127.0.0.1:18779/json/list')).json()).find(x=>x.type==='page');if(target)break}catch{}await sleep(250)}assert.ok(target)
 ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject})
 ws.onmessage=event=>{const m=JSON.parse(event.data);if(m.method==='Runtime.exceptionThrown')exceptions.push(m.params.exceptionDetails);const w=pending.get(m.id);if(!w)return;pending.delete(m.id);m.error?w.reject(Error(m.error.message)):w.resolve(m.result)}
 await send('Runtime.enable');await send('Page.enable');await send('Page.navigate',{url:'http://127.0.0.1:18778/.tmpaudit/artifact-sandbox-preview.html'})
 await until('window.__ready')
 assert.equal(await evaluate('document.querySelectorAll(".art-sandbox").length'),3)
 assert.equal(await evaluate('document.querySelectorAll("button button").length'),0)
 await evaluate('document.querySelector(".art-item").click()');await until('window.__previews.length === 1')
 assert.equal(await evaluate('window.__previews[0]'), 'artifacts/case/analysis/analysis.md')
 await evaluate('document.querySelector(".art-refresh").click()');await until('document.querySelectorAll(".art-sandbox").length === 3')
 await sleep(200);writeFileSync(`${root}/.tmpaudit/artifact-sandbox-desktop.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await sleep(250)
 assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'),true)
 writeFileSync(`${root}/.tmpaudit/artifact-sandbox-mobile.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'))
 await send('Emulation.clearDeviceMetricsOverride')
 await evaluate('Array.from(document.querySelectorAll(".art-sandbox")).find(b=>b.dataset.path === window.__test.paths.q2).querySelector("svg path").dispatchEvent(new MouseEvent("click",{bubbles:true}))')
 await until('window.__test.sandbox.selectedPath === window.__test.paths.q2 && !!document.querySelector(".cm-content")')
 assert.equal(await evaluate('window.__test.sandbox.sessionId'),'main-code-entry')
 assert.equal(await evaluate('window.__test.handoff.readRequest().artifactPath'), 'artifacts/case/code/q02_m01/main.py')
 assert.equal(await evaluate('window.__previews.length'),1)
 assert.equal(await evaluate('window.__test.sandbox.content.content'),"print('问题二')")
 assert.equal(await evaluate('window.__test.handoff.takeStreamSnapshot(window.__test.task.id)'),'<p>原工作台对话</p>')
 await evaluate('window.__test.router.push("/fixture")');await until('!document.getElementById("fixture").hidden')
 await evaluate('Array.from(document.querySelectorAll(".art-sandbox")).find(b=>b.dataset.path === window.__test.paths.q1).click()')
 await until('window.__test.sandbox.selectedPath === window.__test.paths.q1 && !!document.querySelector(".cm-content")')
 assert.equal(await evaluate('window.__test.sandbox.content.content'),"print('问题一')")
 await evaluate('window.__test.router.push("/fixture")');await until('!document.getElementById("fixture").hidden')
 await evaluate('Array.from(document.querySelectorAll(".art-sandbox")).find(b=>b.dataset.path === window.__test.paths.js).click()')
 await until('window.__test.sandbox.selectedPath === window.__test.paths.js && !!document.querySelector(".cm-content")')
 assert.equal(await evaluate('document.querySelectorAll(".solution-choice").length'),3)
 await evaluate('window.__test.router.push("/fixture")');await until('!document.getElementById("fixture").hidden')
 await evaluate('(()=>{const b=document.querySelector(".art-sandbox");b.focus();})()')
 assert.equal(await evaluate('document.activeElement.classList.contains("art-sandbox")'),true)
 await evaluate('(()=>{const b=document.querySelector(".art-sandbox");b.dataset.path="artifacts/case/code/missing.py";b.click();})()')
 await until('document.querySelector(".status-message")?.textContent.includes("未找到指定代码文件")')
 assert.equal(await evaluate('window.__test.sandbox.selectedPath'),'')
 assert.equal(await evaluate('window.__requests.some(r=>r.method !== "GET")'),false)
 assert.equal(await evaluate('window.__test.tasks.tasks.value.length'),1)
 assert.deepEqual(exceptions,[])
 console.log(JSON.stringify({result:'PASS',checks:['仅代码有入口','没有嵌套按钮','预览','刷新后按钮仍可用','SVG点击','原会话','原始完整路径','同名代码精确打开','旧选择不抢占','JS代码','对话快照','无run或写请求','桌面与手机','键盘焦点','指定文件缺失提示']}))
}catch(error){console.log(JSON.stringify({error:String(error),exceptions,diagnostic:ws?await evaluate(`({ready:window.__ready,url:location.href,text:document.body.innerText.slice(0,1000),path:window.__test?.sandbox.selectedPath,contentError:window.__test?.sandbox.contentError})`):null}));throw error}finally{ws?.close();chrome.kill();await server.close()}

