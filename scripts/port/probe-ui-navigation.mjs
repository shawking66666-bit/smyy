import { browserExecutable } from '../browser-paths.mjs'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'

const base = process.argv[2] || 'http://localhost:5181'
const noViewTransitions = process.argv.includes('--no-view-transitions')
const out = resolve('.artifacts/verify/ui-navigation-20261125', process.argv[3] || 'current')
mkdirSync(out, { recursive: true })
const port = 18729
const profile = mkdtempSync(resolve('.artifacts/verify/ui-navigation-20261125/chrome-'))
const browser = spawn(browserExecutable(), [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--window-size=1440,1000', 'about:blank',
], { stdio: 'ignore', windowsHide: true })
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const pending = new Map()
const exceptions = []
const results = []
let ws, id = 0
function send(method, params = {}) {
  const key = ++id
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(key); reject(Error(`CDP timeout: ${method}`)) }, 20000)
    pending.set(key, { resolve, reject, timer })
    ws.send(JSON.stringify({ id: key, method, params }))
  })
}
async function evaluate(expression) {
  const value = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (value.exceptionDetails) throw Error(JSON.stringify(value.exceptionDetails))
  return value.result.value
}
async function wait(expression) {
  for (let i = 0; i < 100; i++) {
    if (await evaluate(expression)) return
    await sleep(80)
  }
  throw Error(`Timed out: ${expression}`)
}
async function navigate(path) {
  await evaluate(`document.querySelector('#app').__vue_app__.config.globalProperties.$router.push(${JSON.stringify(path)})`)
  await wait(`location.hash === ${JSON.stringify('#' + path)}`)
  await sleep(250)
}
async function check(name, expression) {
  const state = await evaluate(`({hash:location.hash, views:[...document.querySelectorAll('.view')].map(e=>({id:e.id,on:e.classList.contains('on'),visible:!!e.getClientRects().length,text:e.innerText.length})),styles:document.querySelectorAll('[data-smyy="prototype-css"]').length,errors:window.__errors})`)
  const ok = await evaluate(expression)
  results.push({ name, ok, state })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`, JSON.stringify(state))
}
async function screenshot(name) {
  const image = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(out, `${name}.png`), Buffer.from(image.data, 'base64'))
}

try {
  let ready = false
  for (let i = 0; i < 60; i++) {
    try { await fetch(`http://127.0.0.1:${port}/json/version`); ready = true; break } catch { await sleep(150) }
  }
  assert.ok(ready, 'Chrome CDP ready')
  const page = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()
  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject) })
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data)
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails)
    const request = pending.get(message.id)
    if (!request) return
    clearTimeout(request.timer)
    pending.delete(message.id)
    if (message.error) request.reject(Error(JSON.stringify(message.error)))
    else request.resolve(message.result)
  })
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.bringToFront')
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
  // Only transport responses are substituted; router, views, stores and rendering are real.
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    ${noViewTransitions ? "Object.defineProperty(document,'startViewTransition',{value:undefined});" : ''}
    const user={userId:'ui-navigation-probe',username:'nav_probe',name:'导航验证',role:'user',permissions:['member:menu','achievement:menu','team:menu','sandbox:menu','sandbox:workspace']};
    const token='header.'+btoa(JSON.stringify({userId:user.userId,exp:4000000000}))+'.signature';
    localStorage.setItem('smyy:user',JSON.stringify(user));
    localStorage.setItem('access_token',token);localStorage.setItem('agent_access_token',token);
    localStorage.setItem('user_id',user.userId);localStorage.setItem('agent_user_id',user.userId);
    window.__errors=[];
    addEventListener('unhandledrejection',e=>window.__errors.push(String(e.reason)));
    addEventListener('error',e=>window.__errors.push(e.message));
    const original=fetch.bind(window);
    const cases=['p1','p2','p3'].map((protoId,i)=>({id:protoId,protoId,title:['城市交通流量预测','生产计划优化','微网电力调控'][i],status:'PUBLISHED',category:'国赛',year:2026,problemType:'优化',pinned:true,viewCount:12,codeFilesJson:'[]',resultFilesJson:'[]'}));
    window.fetch=async(input,options)=>{
      const url=new URL(typeof input==='string'?input:input.url,location.origin);
      if(!/^\\/(api|agent-auth|agui)\\//.test(url.pathname))return original(input,options);
      let body=[];
      if(/\\/(me|login|refresh)$/.test(url.pathname))body={...user,accessToken:token,refreshToken:'probe'};
      else if(url.pathname.endsWith('/overview'))body={balance:1000,earned:1000,spent:0,frozen:0,inviteCode:'PROBE',pricePaper:50,priceNew:800,ownedPapers:['p1','p2','p3'],chargedWorks:[],pointsGating:false};
      else if(url.pathname.endsWith('/cases'))body={items:cases,total:cases.length};
      else if(/\\/cases\\/p\\d+$/.test(url.pathname)){
        if(window.__detailDelay)await new Promise(resolve=>setTimeout(resolve,window.__detailDelay));
        body=cases.find(c=>url.pathname.endsWith('/'+c.protoId));
      }
      else if(url.pathname.endsWith('/case-dicts'))body={categories:[],problemTypes:[],problemCodes:[],yearMin:1985,yearMax:2026};
      else if(/\\/(ledger|orders|achievements)$/.test(url.pathname))body={items:[],total:0,page:0,size:20};
      else if(url.pathname.endsWith('/rules'))body={points_per_cny:10,price_paper:50,price_new:800};
      else if(url.pathname.endsWith('/tree'))body=[];
      else if(url.pathname.endsWith('/transcript'))body={messages:[]};
      else if(url.pathname.endsWith('/invite'))body={code:'PROBE',invited:0,monthInvited:0,monthCap:10,monthRemaining:10,bonusPerPerson:100,registerUrl:location.origin,shareText:''};
      else if(url.pathname.includes('/my-team'))body=null;
      return new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json'}});
    };
  ` })
  await send('Page.navigate', { url: base + '/#/' })
  await wait(`!!document.querySelector('#grid .gcard')`)
  await evaluate(`window.__siteMotionResults=[];
    if(document.startViewTransition){
      const start=document.startViewTransition.bind(document);
      document.startViewTransition=update=>{
        const record={kind:document.documentElement.dataset.siteMotion||'route',ready:false};
        window.__siteMotionResults.push(record);
        const transition=start(update);
        transition.ready.then(()=>{record.ready=true},error=>{record.error=String(error)});
        return transition;
      };
    }`)
  await evaluate(`(()=>{const button=[...document.querySelectorAll('#filters button')].find(b=>b.getAttribute('onclick')===\"setYear('2026')\");button.focus();button.click()})()`)
  await wait(`!document.documentElement.dataset.siteMotion && document.activeElement?.getAttribute('onclick')===\"setYear('2026')\"`)
  await check('筛选后保留键盘焦点与正确结果', `document.querySelectorAll('#grid .gcard').length===3`)
  await evaluate(`window.setYear('2026');window.setYear('全部')`)
  await wait(`!document.documentElement.dataset.siteMotion && [...document.querySelectorAll('#filters .frow')].at(-1).querySelector('.on').textContent==='全部'`)
  await check('快速筛选以最后一次选择为准', `document.querySelectorAll('#grid .gcard').length===3`)
  await evaluate(`(()=>{const card=document.querySelector('#grid .gcard');card.focus();card.click()})()`)
  await wait(`location.hash==='#/p/p1' && document.querySelector('#d-title')?.textContent.includes('城市交通') && !document.documentElement.dataset.siteMotion`)
  await check('标题过渡完成后清理名称并聚焦详情', `!document.querySelector('[style*="view-transition-name"]') && document.activeElement?.id==='d-title'`)
  if(!noViewTransitions) await check('标题形变实际创建成功', `window.__siteMotionResults.some(r=>r.kind==='case-title'&&r.ready)`)
  await evaluate(`document.querySelector('#d-tabs [data-tab="code"]').click()`)
  await wait(`document.querySelector('#panel-code.on') && !document.documentElement.dataset.siteMotion`)
  await check('详情标签切换仅保留一个可见面板', `document.querySelectorAll('#view-detail .panel.on').length===1 && getComputedStyle(document.querySelector('#panel-guide')).display==='none'`)
  if(!noViewTransitions) await check('筛选与标签内容过渡实际创建成功', `window.__siteMotionResults.filter(r=>r.kind==='site-content'&&r.ready).length>=2`)
  await navigate('/')
  await screenshot('home')
  await check('首次首页可见', `!!document.querySelector('#view-home.on')?.getClientRects().length`)
  for (const path of ['/member', '/member/team', '/sandbox/artifacts/navigation-probe', '/sandbox/editor/navigation-probe']) {
    await navigate(path)
    await check(`进入 ${path} 清理主站样式`, `!document.querySelector('[data-smyy="prototype-css"]') && document.body.innerText.length > 30`)
    await navigate('/')
    await check(`${path} 返回首页`, `!!document.querySelector('#view-home.on')?.getClientRects().length && document.querySelectorAll('#grid .gcard').length > 0`)
  }
  await navigate('/p/p1')
  await wait(`document.querySelector('#d-title')?.textContent.includes('城市交通')`)
  await screenshot('detail')
  for (const path of ['/member', '/sandbox/artifacts/navigation-probe']) {
    await navigate(path)
    await navigate('/p/p1')
    await check(`${path} 返回同一题详情`, `!!document.querySelector('#view-detail.on')?.getClientRects().length && document.querySelector('#d-title').textContent.includes('城市交通')`)
  }
  await navigate('/')
  await evaluate(`window.startWork('导航回归验证题目',false)`)
  await wait(`!!document.querySelector('#view-work.on')`)
  await evaluate(`document.querySelector('#work-input').focus()`)
  await check('输入框聚焦没有内部横线且保留外框提示', `getComputedStyle(document.querySelector('#work-input')).outlineStyle==='none' && getComputedStyle(document.querySelector('#work-input').closest('.composer')).boxShadow!=='none'`)
  await screenshot('work-focused')
  const composer = await evaluate(`(()=>{const r=document.querySelector('#work-input').closest('.composer').getBoundingClientRect();return {x:r.x-5,y:r.y-5,width:r.width+10,height:r.height+10,scale:1}})()`)
  const focused = await send('Page.captureScreenshot', { format: 'png', clip: composer })
  writeFileSync(join(out,'composer-focused.png'),Buffer.from(focused.data,'base64'))
  await evaluate(`(document.querySelector('#stream-in [data-work-task]') || document.querySelector('#stream-in')).insertAdjacentHTML('beforeend','<p data-navigation-message>保留这条工作台对话</p>')`)
  await screenshot('work')
  for (const path of ['/member', '/sandbox/artifacts/navigation-probe', '/mine', '/']) {
    await navigate(path)
    await navigate('/work')
    await check(`${path} 返回工作台保留正文`, `!!document.querySelector('#view-work.on')?.getClientRects().length && document.querySelector('#stream-in').textContent.includes('保留这条工作台对话')`)
  }
  await navigate('/mine')
  await wait(`document.querySelector('#view-mine')?.innerText.includes('我的成果')`)
  await screenshot('mine')
  await navigate('/member')
  await evaluate('history.back()')
  await wait(`location.hash === '#/mine'`)
  await wait(`!!document.querySelector('#view-mine.on .mine-head h1')?.getClientRects().length`)
  await check('后退恢复成果页', `!!document.querySelector('#view-mine.on')?.getClientRects().length && document.querySelector('#view-mine').innerText.length > 10`)
  await evaluate('history.forward()')
  await wait(`location.hash === '#/member'`)
  await check('前进恢复积分中心', `!!document.querySelector('.member-page')?.getClientRects().length`)
  await navigate('/')
  for (let i=0;i<3;i++) { await navigate('/member'); await navigate('/mine'); await navigate('/') }
  await check('连续往返后唯一可见视图且样式只有一份', `document.querySelectorAll('.view.on').length===1 && document.querySelectorAll('[data-smyy="prototype-css"]').length===1 && !!document.querySelector('#view-home.on')?.getClientRects().length`)
  await navigate('/work')
  await send('Page.reload')
  await wait(`!!document.querySelector('#view-work.on')?.getClientRects().length && document.querySelector('#stream-in')?.textContent.includes('保留这条工作台对话')`)
  await check('刷新工作台恢复题目与已存对话', `document.querySelector('#w-title').textContent.includes('导航回归') && document.querySelector('#stream-in').textContent.includes('保留这条工作台对话')`)
  await navigate('/')
  await evaluate('window.__detailDelay=800')
  await navigate('/p/p2')
  await navigate('/member')
  await sleep(1000)
  await check('慢详情读取期间离开页面不会迟到重绘或跳回', `location.hash==='#/member' && !!document.querySelector('.member-page')?.getClientRects().length && !window.__errors.length`)
  await navigate('/p/p3')
  await navigate('/member')
  await navigate('/p/p3')
  await wait(`document.querySelector('#d-title')?.textContent.includes('微网电力')`)
  await check('详情尚未读完就离开再返回同题仍能恢复', `!!document.querySelector('#view-detail.on')?.getClientRects().length && !window.__errors.length`)
  await evaluate('window.__detailDelay=0')
  await navigate('/')
  await send('Emulation.setDeviceMetricsOverride', { width: 768, height: 1024, deviceScaleFactor: 1, mobile: false })
  await sleep(250)
  await screenshot('home-tablet')
  await check('平板首页无横向溢出', `document.documentElement.scrollWidth <= innerWidth`)
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await sleep(300)
  await screenshot('home-mobile')
  await check('手机首页无横向溢出', `document.documentElement.scrollWidth <= innerWidth`)
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await navigate('/member'); await navigate('/')
  await check('减少动态效果模式仍可返回', `!!document.querySelector('#view-home.on')?.getClientRects().length && getComputedStyle(document.querySelector('#view-home')).opacity==='1'`)
  results.push({ name: '无未捕获浏览器异常', ok: exceptions.length === 0, exceptions })
} catch (error) {
  results.push({ name: '浏览器流程', ok: false, error: error.stack })
  console.error(error)
  if (ws) await screenshot('failure').catch(() => {})
} finally {
  writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 2))
  if (ws) { await send('Browser.close').catch(() => {}); ws.close() }
  browser.kill()
}
assert.ok(results.every(result => result.ok), `Navigation failures: ${results.filter(result=>!result.ok).map(result=>result.name).join(', ')}`)
