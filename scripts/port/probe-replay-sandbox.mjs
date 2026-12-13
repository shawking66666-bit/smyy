import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'

const root = path.resolve(import.meta.dirname, '../..')
const out = path.join(root, '.artifacts/verify/replay-sandbox')
const caseRoot = process.argv[3] || process.env.SMYY_REPLAY_CASE_ROOT
if (!caseRoot) throw new Error('请通过第三个参数或 SMYY_REPLAY_CASE_ROOT 指定含 verification.json 的案例目录')
const plan = JSON.parse(fs.readFileSync(path.join(caseRoot, 'verification.json'), 'utf8'))
const replayPath = path.join(caseRoot, plan.replay)
const html = fs.readFileSync(replayPath, 'utf8')
const codes = Object.fromEntries(plan.inputs.filter(p => p.startsWith('代码/') && p.endsWith('.py')).map(p =>
  [p.slice(3), fs.readFileSync(path.join(caseRoot, p), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')]))
fs.mkdirSync(out, { recursive: true })
const chrome = spawn(process.env.SMYY_PROBE_BROWSER || browserExecutable(), [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-pipe',
  '--user-data-dir=' + path.join(out, 'profile'), 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true })
let sequence = 0, buffer = '', session
const pending = new Map(), exceptions = [], checks = []
chrome.stdio[4].on('data', data => {
  buffer += data.toString()
  let cut
  while ((cut = buffer.indexOf('\0')) >= 0) {
    const message = JSON.parse(buffer.slice(0, cut)); buffer = buffer.slice(cut + 1)
    if (message.id) {
      const request = pending.get(message.id)
      if (request) { pending.delete(message.id); message.error ? request.reject(message.error) : request.resolve(message.result) }
    } else if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails.text)
  }
})
function send(method, params = {}, sessionId) {
  const id = ++sequence
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0') })
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session)
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails))
  return r.result.value
}
async function until(expression) {
  const end = Date.now() + 25000
  while (Date.now() < end) { if (await evaluate(expression)) return; await new Promise(resolve => setTimeout(resolve, 100)) }
  throw new Error('Browser condition failed: ' + expression)
}
async function screenshot(name) {
  const shot = await send('Page.captureScreenshot', { format: 'png' }, session)
  fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(shot.data, 'base64'))
}
async function replaySession() {
  const end = Date.now() + 15000
  while (Date.now() < end) {
    const targets = await send('Target.getTargets')
    for (const target of targets.targetInfos.filter(t => t.type === 'iframe')) {
      const child = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId
      const probe = await send('Runtime.evaluate', { expression: "typeof openReplaySandbox==='function'", returnByValue: true }, child)
      if (probe.result.value) return child
      await send('Target.detachFromTarget', { sessionId: child })
    }
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error('Sandboxed replay target did not load')
}
try {
  const target = await send('Target.createTarget', { url: 'about:blank' })
  session = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId
  await send('Runtime.enable', {}, session)
  await send('Page.enable', {}, session)
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, session)
  await send('Page.navigate', { url: pathToFileURL(replayPath).href }, session)
  await until("typeof openReplaySandbox==='function' && typeof codeBody==='function'")
  await until("phase==='globalReview'")
  await evaluate('new Promise(resolve=>setTimeout(resolve,800))')
  await evaluate("openDrawer('code','可运行代码','源码与运行入口');showCode('case_config.py')")
  assert.equal(await evaluate("document.querySelectorAll('[data-replay-sandbox]').length"), 1)
  await evaluate("document.querySelector('[data-replay-sandbox]').click()")
  assert.match(await evaluate("document.querySelector('#toast').textContent"), /请在数模演易平台/)
  checks.push('真实案例离线代码抽屉和离线提示')
  await evaluate('new Promise(resolve=>setTimeout(resolve,300))')
  await screenshot('offline-desktop')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false }, session)
  await evaluate('new Promise(resolve=>setTimeout(resolve,400))')
  await screenshot('offline-mobile')
  await until("(()=>{const r=document.querySelector('[data-replay-sandbox]').getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth})()")
  await screenshot('offline-mobile'); checks.push('390px 入口不溢出')

  // 实际 srcdoc 隔离窗口点击；宿主按公共桥接协议接收整批文件。
  const base = process.argv[2] || 'http://127.0.0.1:18785'
  fs.writeFileSync(path.join(out, 'fixture.html'), '<!doctype html><meta charset="utf-8"><iframe id="replay" sandbox="allow-scripts allow-forms allow-downloads" style="width:100%;height:95vh;border:0"></iframe><script type="module">import {bindReplaySandbox} from "/src/utils/replaySandbox.ts"; window.payloads=[];window.unbind=bindReplaySandbox(document.querySelector("iframe"),request=>payloads.push(request));window.READY=true</script>')
  await send('Page.navigate', { url: base + '/.artifacts/verify/replay-sandbox/fixture.html' }, session)
  await until('window.READY===true')
  await evaluate('document.querySelector("iframe").srcdoc=' + JSON.stringify(html))
  const childSession = await replaySession()
  const child = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, childSession)
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails))
    return r.result.value
  }
  await child('new Promise(resolve=>setTimeout(resolve,1700))')
  await child("openDrawer('code','可运行代码','源码与运行入口');showCode('q2.py');document.querySelector('[data-replay-sandbox]').click()")
  await until('payloads.length===1')
  const payload = await evaluate('payloads[0]')
  assert.equal(payload.codeName, 'run_all.py')
  assert.deepEqual(Object.fromEntries(payload.files.map(f => [f.path, f.content])), codes)
  checks.push('隔离 iframe 真实点击带入全部 8 个文件和 run_all.py')
  await screenshot('embedded-mobile')
  await evaluate('window.payloads=[]')
  await child("showCode('case_config.py');document.querySelector('[data-replay-sandbox]').click()")
  await until('payloads.length===1')
  assert.equal(await evaluate('payloads[0].codeName'), 'run_all.py')
  checks.push('切到配置文件仍打开运行入口')
  await evaluate('unbind()')
  await child("new Promise(resolve=>setTimeout(resolve,100))")
  await child("document.querySelector('[data-replay-sandbox]').click();new Promise(resolve=>setTimeout(resolve,3200))")
  assert.match(await child("document.querySelector('#toast').textContent"), /平台尚未接入/)
  assert.equal(await child("document.querySelector('[data-replay-sandbox]').disabled"), false)
  checks.push('未接入宿主提示原因并恢复按钮')

  // 实际站点外壳、消息接收桥、交接单、路由与编辑器；只隔离后端案例 API。
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false }, session)
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('smyy:user',JSON.stringify({username:'admin',name:'体验账号'}));` }, session)
  await send('Page.navigate', { url: base + '/#/' }, session)
  await until('window.__smyyPrototype?.installed===true')
  await evaluate(`(async()=>{
    const api=await import('/src/api/outsourcedCases.ts');
    api.outsourcedCaseApi.get=async()=>({protoId:'p9',title:'体育赛事管理',status:'PUBLISHED',replayHtml:${JSON.stringify(html)},attachmentFilesJson:JSON.stringify([{name:'wnba_schedule_master.csv',url:'/case-files/p9/attachments/wnba_schedule_master.csv',size:42}])});
    const store=await import('/src/stores/outsourcedCases.ts');await store.ensureCaseDetail('p9');
    const core=await import('/src/legacy/prototype/core.ts');core.state.detailId='p9';
    core.openMicrogridReplay(await store.ensureCaseReplay('p9'));
  })()`)
  const platformReplay = await replaySession()
  await send('Runtime.evaluate', { expression: "openDrawer('code','可运行代码','源码与运行入口');showCode('case_config.py');new Promise(resolve=>setTimeout(resolve,300))", awaitPromise:true }, platformReplay)
  await screenshot('platform-entry')
  await send('Runtime.evaluate', { expression: "document.querySelector('[data-replay-sandbox]').click()" }, platformReplay)
  await until("location.hash.includes('/sandbox/editor/')")
  const request = await evaluate("(async()=> (await import('/src/data/runHandoff.ts')).readRequest())()")
  assert.equal(request.protoId, 'p9')
  assert.equal(request.codeName, 'run_all.py')
  assert.deepEqual(Object.fromEntries(request.files.map(f=>[f.path,f.content])), codes)
  assert.equal(request.dataFiles[0].name, 'wnba_schedule_master.csv')
  assert.equal(await evaluate("document.body.style.overflow"), '')
  checks.push('实际站点自动交接、案例附件、沙箱路由和滚动恢复')
  await until("document.body.innerText.includes('run_all.py')")
  await screenshot('platform-editor')
  checks.push('沙箱编辑器呈现交接代码')
  assert.equal(exceptions.length, 0, JSON.stringify(exceptions))
  fs.writeFileSync(path.join(out, 'browser.json'), JSON.stringify({ checks, exceptions, codeName: request.codeName, files: request.files.map(f=>f.path), route: await evaluate('location.hash') }, null, 2))
  console.log(JSON.stringify({ passed: checks.length, checks }, null, 2))
} finally { chrome.kill() }
