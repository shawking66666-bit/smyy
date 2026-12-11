import { browserExecutable } from '../browser-paths.mjs'
/**
 * 导航与个人中心浏览器回归，沿用站点 CDP 探针方式，无新增依赖。
 * 使用临时测试账号和模拟 API 响应，不连接真实认证/生成服务。
 * 运行：node scripts/port/probe-navigation.mjs http://localhost:5197
 */

import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const CHROME = browserExecutable()
const PORT = 18729 // 避开本机动态端口区（1024–15001，实测 9347 绑不上）
const BASE = process.argv[2] || 'http://localhost:5197'

const output = resolve(import.meta.dirname, '../../.artifacts/verify/achievement-library')
mkdirSync(output, { recursive: true })
const profile = mkdtempSync(join(output, 'cdp-library-'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function launch() {
  return spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  )
}

class CDP {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    this.events = []
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString())
      if (msg.method) this.events.push(msg)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error)))
        else resolve(msg.result)
      }
    })
  }
  send(method, params = {}) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id)
          reject(new Error(`CDP 超时：${method}`))
        }
      }, 30000)
    })
  }
}

async function getBrowserWs() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      const j = await res.json()
      if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl
    } catch {
      /* retry */
    }
    await sleep(250)
  }
  throw new Error('Chrome CDP 未就绪')
}

async function newPage(url) {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  const t = await res.json()
  const ws = new WebSocket(t.webSocketDebuggerUrl)
  await new Promise((r, j) => {
    ws.addEventListener('open', r)
    ws.addEventListener('error', j)
  })
  const cdp = new CDP(ws)
  await cdp.send('Runtime.enable')
  await cdp.send('Page.enable')
  return cdp
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error('页面求值异常：' + JSON.stringify(r.exceptionDetails).slice(0, 300))
  return r.result.value
}

const chrome = launch(); let cdp;
const results = [];
const check = (name, ok) => { results.push({name,ok}); console.log(`${ok?'PASS':'FAIL'} ${name}`); if(!ok) throw Error(name) };
try {
  await getBrowserWs(); cdp = await newPage('about:blank');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {source: `
    if(window===window.top){localStorage.clear(); sessionStorage.clear();}
    const nativeFetch=window.fetch.bind(window); window.__downloads=0; window.__deleted=new Set(); window.__deleteCalls=0;
    window.fetch=async(input,options)=>{
      const u=new URL(typeof input==='string'?input:input.url,location.origin);
      if(!/^\\/(api|agent-auth|agui)\\//.test(u.pathname))return nativeFetch(input,options);
      const jwt='header.'+btoa(JSON.stringify({userId:'library-probe',exp:4000000000}))+'.signature';
      const user={accessToken:jwt,refreshToken:'probe',userId:'library-probe',username:'library_user',role:'user',permissions:[]};
      let body=[];
      if(u.pathname.endsWith('/login')||u.pathname.endsWith('/me'))body=user;
      else if(u.pathname.endsWith('/achievements/deleted'))body=[...window.__deleted];
      else if(u.pathname.endsWith('/achievements') && options?.method==='DELETE'){window.__deleteCalls++;window.__deleted.add(u.searchParams.get('sessionId'));return new Response(null,{status:204})}
      else if(u.pathname.endsWith('/sessions'))body=[{sessionId:'main-library',title:'成果归档测试',summary:'',updatedAt:'2026-10-30T08:00:00Z',archivedAt:null}];
      else if(u.pathname.endsWith('/artifacts'))body=[{type:'dir',name:'case-a',path:'artifacts/case-a',children:[['state.json',''],['analysis.md','analysis/'],['demo.html','animation/'],['model.py','code/src/'],['paper.docx','paper/'],['qa_paper.json','qa/']].map(([name,dir])=>({type:'file',name,path:'artifacts/case-a/'+dir+name,size:100,updatedAt:100}))}];
      else if(u.pathname.endsWith('/extensions'))body={entries:[{key:'smyy.workbench',value:JSON.stringify({v:1,updatedAt:100,title:['请分析以下赛题','2026年全国大学生数学建模竞赛','C题 微网与外部电网电力调控策略','题面正文'].join(String.fromCharCode(10)),fromDetail:false})}]};
      else if(u.pathname.endsWith('/content')){const path=u.searchParams.get('path');body={path,content:path.endsWith('/state.json')?JSON.stringify({case_id:'case-a',stage:'S5',status:'DELIVERED'}):path.endsWith('/qa_paper.json')?JSON.stringify({case_id:'case-a',status:'PASS',blocking:[]}):'print("真实代码预览")'}}
      else if(u.pathname.endsWith('/download')){window.__downloads++;return new Response('<html><body><h1>动画预览</h1></body></html>',{headers:{'Content-Type':'text/html'}})}
      else if(u.pathname.endsWith('/transcript'))body={messages:[{id:'m1',role:'assistant',content:[{type:'text',text:'对话分析结果'}]}],total:1};
      else if(u.pathname.endsWith('/cases'))body={items:[],total:0};
      return Response.json(body);
    };
  `});
  const wait=async expr=>{for(let i=0;i<100;i++){if(await evaluate(cdp,expr))return;await sleep(100)}throw Error('Timeout '+expr)};
  const run=code=>evaluate(cdp,`(async()=>{${code}})()`);
  await cdp.send('Page.navigate',{url:BASE+'/#/mine'});
  await wait(`!!document.querySelector('.auth input')`);
  await run(`const a=document.querySelectorAll('.auth input');a[0].value='library_user';a[0].dispatchEvent(new Event('input',{bubbles:true}));a[1].value='probe-password';a[1].dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.btn-submit').click()`);
  await wait(`document.querySelector('.achievement-row')?.textContent.includes('微网与外部电网电力调控策略')`);
  check('提取题面标题且默认收起',await evaluate(cdp,`document.querySelector('.achievement-row').getAttribute('aria-expanded')==='false' && !document.querySelector('.achievement-library .wmore')`));
  check('复用原有成果卡片和主题，无全局文件工具栏',await evaluate(cdp,`!!document.querySelector('.mine .wcard .wrow .wico') && !document.querySelector('.library-tools') && getComputedStyle(document.querySelector('.mine-head h1')).color==='rgb(11, 110, 104)'`));
  const {writeFileSync,mkdirSync}=await import('node:fs');
  mkdirSync('.artifacts/achievement-library',{recursive:true});
  const shot=async name=>{const r=await cdp.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});writeFileSync('.artifacts/achievement-library/'+name+'.png',Buffer.from(r.data,'base64'))};
  await shot('original-collapsed');
  await run(`document.querySelector('.achievement-row').click()`);
  await wait(`document.querySelector('.text-preview')?.textContent.includes('真实代码预览')`);
  check('展开后四类成果在卡片内显示',await evaluate(cdp,`['分析','动画','代码','论文'].every(label=>document.querySelector('.mini-tabs').textContent.includes(label)) && !document.querySelector('.el-dialog')`));
  await shot('original-expanded');
  const tab=async label=>{await run(`Array.from(document.querySelectorAll('.mini-tab')).find(x=>x.textContent.startsWith('${label}')).click()`);await sleep(350)};
  await tab('代码'); await wait(`document.querySelector('.achievement-file-name')?.textContent.includes('model.py')`);
  check('代码页签自动预览实际内容',await evaluate(cdp,`document.querySelector('.text-preview').textContent.includes('真实代码预览')`));
  await tab('动画'); await wait(`!!document.querySelector('.animation-preview')`);
  check('动画内联安全预览',await evaluate(cdp,`document.querySelector('.animation-preview').getAttribute('sandbox')==='allow-scripts'`));
  await run(`document.querySelector('.achievement-file>button:last-child').click()`);await wait(`window.__downloads===2`);check('原始文件下载',true);
  await tab('论文'); await wait(`document.querySelector('.achievement-file-name')?.textContent.includes('paper.docx')`);check('论文页签展示对应产物',true);
  await tab('分析'); await run(`document.querySelector('.analysis-link').click()`);
  await wait(`document.querySelector('.analysis-message')?.textContent.includes('对话分析结果')`);check('对话分析内联查看',true);
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await sleep(400);
  check('手机无横向溢出',await evaluate(cdp,`document.documentElement.scrollWidth<=innerWidth`));
  await shot('original-mobile');
  await run(`document.querySelector('.achievement-row').click()`);await sleep(350);
  check('再次点击收起内容',await evaluate(cdp,`!document.querySelector('.achievement-library .wmore') && document.querySelector('.achievement-row').getAttribute('aria-expanded')==='false'`));
  await run(`document.querySelector('.achievement-delete').click()`);await wait(`!!document.querySelector('.achievement-delete-confirm')`);
  check('删除前说明保留对话原文件',await evaluate(cdp,`document.querySelector('.achievement-delete-confirm').textContent.includes('工作台对话和原始文件会保留')`));
  await run(`document.querySelector('.achievement-delete-confirm button').click()`);await sleep(200);
  check('取消删除不发请求',await evaluate(cdp,`window.__deleteCalls===0 && !!document.querySelector('.achievement-row')`));
  await run(`document.querySelector('.achievement-delete').click()`);await sleep(200);
  await shot('delete-confirm');
  await run(`document.querySelector('.achievement-delete-confirm button:last-child').click()`);await wait(`!document.querySelector('.achievement-row')`);
  check('确认删除成功才移除卡片',await evaluate(cdp,`window.__deleteCalls===1 && document.querySelector('.achievement-library').textContent.includes('还没有完整成果')`));
  await run(`document.querySelector('.mine-head button').click()`);await sleep(500);
  check('刷新后删除项不重新收录',await evaluate(cdp,`!document.querySelector('.achievement-row')`));  check('无浏览器未捕获异常',cdp.events.filter(e=>e.method==='Runtime.exceptionThrown').length===0);} catch(e){console.error(e);if(cdp)console.log(await evaluate(cdp,`({hash:location.hash,body:document.body.innerText.slice(0,2000)})`));process.exitCode=1}
finally{if(cdp)await cdp.send('Browser.close').catch(()=>{});chrome.kill()}
console.log(JSON.stringify(results));
