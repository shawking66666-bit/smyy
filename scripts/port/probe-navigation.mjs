import { browserExecutable } from '../browser-paths.mjs'
/**
 * 导航浏览器回归，沿用站点 CDP 探针方式，无新增依赖。
 * 使用临时测试账号和模拟 API 响应，不连接真实认证/生成服务。
 * 运行：node scripts/port/probe-navigation.mjs http://localhost:5181
 */

import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = browserExecutable()
const PORT = 18709 // 避开本机动态端口区（1024–15001，实测 9347 绑不上）
const BASE = process.argv[2] || 'http://localhost:5181'

const profile = mkdtempSync(join(tmpdir(), 'cdp-site-'))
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
    { stdio: 'ignore' },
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

const results=[];
const check=(name,ok,detail='')=>{results.push({name,ok,detail});console.log(`${ok?'PASS':'FAIL'} ${name} ${detail}`)};
const chrome=launch();
let cdp;
try {
  await getBrowserWs();
  cdp=await newPage('about:blank');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument',{source:`
    if(window===window.top){localStorage.clear(); sessionStorage.clear();}
    window.__caseCalls = 0; window.__caseFinished = false; window.__caseDelay = 2000; window.__caseItems = [];
    window.__taskDelay = 0; window.__taskPending = 0;
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, options) => {
      const url = new URL(typeof input === 'string' ? input : input.url, location.origin);
      if (/^\\/(api|agent-auth|agui)\\//.test(url.pathname)) {
        if (url.pathname.endsWith('/cases')) {
          window.__caseCalls++; window.__caseFinished = false;
          await new Promise(resolve => setTimeout(resolve, window.__caseDelay));
          window.__caseFinished = true;
        }
        if (url.pathname.endsWith('/extensions') && (!options?.method || options.method === 'GET')) {
          window.__taskPending++;
          await new Promise(resolve => setTimeout(resolve, window.__taskDelay));
          window.__taskPending--;
        }
        const jwt = 'header.'+btoa(JSON.stringify({userId:'navigation-probe',exp:4000000000}))+'.signature';
        const user = {accessToken:jwt,refreshToken:'probe',userId:'navigation-probe',username:'nav_user',role:'user',permissions:[]};
        const body = url.pathname.endsWith('/login') || url.pathname.endsWith('/me') ? user : url.pathname.endsWith('/cases') ? {items:window.__caseItems,total:window.__caseItems.length} : url.pathname.endsWith('/case-dicts') ? {categories:[],problemTypes:[],problemCodes:[],yearMin:1985,yearMax:2026} : [];
        return new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json'}});
      }
      return originalFetch(input,options);
    };
  `});
  await cdp.send('Page.navigate',{url:BASE+'/#/'});
  const wait=async expression=>{
    for(let i=0;i<80;i++) {if(await evaluate(cdp,expression)) return; await sleep(100)}
    throw Error('Timed out: '+expression+' STATE '+JSON.stringify(await evaluate(cdp,`({hash:location.hash,auth:!!document.querySelector('.auth'),user:localStorage.getItem('smyy:user'),body:document.body.innerText.slice(0,100)})`))); 
  };
  const run=code=>evaluate(cdp,`(async()=>{${code}})()`);
  const at=path=>wait(`location.hash===${JSON.stringify('#'+path)}`);
  await wait(`!!document.querySelector('#grid .gcard')`);
  check('首次首页不等待慢案例接口即可呈现内容',await evaluate(cdp,`!window.__caseFinished`));
  await run(`window.openDetail('p1')`);await at('/p/p1');await sleep(150);
  const firstTitle=await evaluate(cdp,`document.querySelector('#d-title').textContent`);
  await run(`window.openDetail('p2')`);await at('/p/p2');await sleep(150);
  const secondTitle=await evaluate(cdp,`document.querySelector('#d-title').textContent`);
  check('详情切换保留各自内容',firstTitle!==secondTitle);
  await run('history.back()');await at('/p/p1');await sleep(150);
  check('后退到上一题同步详情内容',await evaluate(cdp,`document.querySelector('#d-title').textContent===${JSON.stringify(firstTitle)}`));
  await run('history.back()');await at('/');
  check('后退回首页显示首页',await evaluate(cdp,`!!document.querySelector('#view-home.on')`));
  await run('history.forward()');await at('/p/p1');await sleep(150);
  check('前进恢复详情',await evaluate(cdp,`!!document.querySelector('#view-detail.on') && document.querySelector('#d-title').textContent===${JSON.stringify(firstTitle)}`));
  await run('history.back()');await at('/');
  await run(`const r=document.querySelector('#app').__vue_app__.config.globalProperties.$router;await r.push('/mine')`);
  await wait(`location.hash.startsWith('#/login') && !!document.querySelector('.auth input')`);
  check('未登录受保护页面跳登录且携带回跳地址',await evaluate(cdp,`location.hash.includes('redirect=/mine')`));
  await run(`const inputs=document.querySelectorAll('.auth input');inputs[0].value='nav_user';inputs[0].dispatchEvent(new Event('input',{bubbles:true}));inputs[1].value='probe-password';inputs[1].dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.btn-submit').click()`);
  await at('/mine');await wait(`!!document.querySelector('#view-mine.on')`);
  check('登录成功返回原目标',true);
  await run('history.back()');await at('/');await wait(`!!document.querySelector('#view-home.on')`);
  check('登录后浏览器返回首页',true);
  await run('history.forward()');await at('/mine');
  check('登录后前进不经过登录页',true);
  await run(`const r=document.querySelector('#app').__vue_app__.config.globalProperties.$router;await r.push('/login')`);await at('/');
  check('已登录访问旧登录地址转首页',true);
  await run(`const r=document.querySelector('#app').__vue_app__.config.globalProperties.$router;await r.push('/login?mode=forgot')`);await at('/login?mode=forgot');
  await wait(`document.querySelector('.card-title')?.textContent.includes('重置密码')`);
  check('已登录仍可打开找回密码',true);
  await run(`const r=document.querySelector('#app').__vue_app__.config.globalProperties.$router;await r.push('/')`);await at('/');await wait(`!!document.querySelector('#view-home.on')`);
  check('本地演示存档入口已移除',await evaluate(cdp,`!document.querySelector('.demo-widget') && !document.querySelector('.demo-launch')`));
  await run(`window.startWork('导航测试题目',false)`);
  await at('/work');await wait(`!!document.querySelector('#view-work.on')`);
  await run('history.back()');await at('/');await wait(`!!document.querySelector('#view-home.on')`);
  await run('history.forward()');await at('/work');await wait(`!!document.querySelector('#view-work.on')`);
  check('工作台后退回首页和前进恢复任务',true);

  await run("await document.querySelector('#app').__vue_app__.config.globalProperties.$router.push('/')");await at('/');
  await wait("!!document.querySelector('.nav-user')");
  check('顶栏显示当前用户名',await evaluate(cdp,"document.querySelector('.nav-user').textContent.includes('nav_user')"));
  check('个人中心入口已移除',await evaluate(cdp,"!document.querySelector('a[href=\"#/account\"]')"));
  await run("document.querySelector('.nav-right .btn-ghost').click()");await at('/');await wait("!!document.querySelector('.btn-login')");
  check('退出清除登录并返回首页',await evaluate(cdp,"!localStorage.getItem('access_token') && !localStorage.getItem('smyy:user')"));
  const exceptions=cdp.events.filter(e=>e.method==='Runtime.exceptionThrown');
  check('浏览器无未捕获异常',exceptions.length===0,JSON.stringify(exceptions).slice(0,200));
} catch(error) {check('浏览器流程',false,error.stack)}
finally {if(cdp) await cdp.send('Browser.close').catch(()=>{});chrome.kill()}
console.log(JSON.stringify(results,null,2));
process.exit(results.some(r=>!r.ok)?1:0);
