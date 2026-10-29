import { createServer } from 'vite'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'

const root = process.cwd()
const profile = `${root}/.tmpaudit/session-history-chrome-${Date.now()}`
mkdirSync(profile, { recursive: true })
const server = await createServer({ root, server: { port: 18758, strictPort: true, host: '127.0.0.1', open: false } })
await server.listen()
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=18759', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--window-size=1440,1000', 'about:blank',
], { stdio: 'ignore', windowsHide: true })
let ws
let sequence = 0
const pending = new Map()
const exceptions = []
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
  return result.result?.value
}
async function until(expression) {
  for (let i = 0; i < 100; i++) {
    if (await evaluate(expression)) return
    await sleep(100)
  }
  throw Error('未等到 ' + expression)
}
try {
  let target
  for (let i = 0; i < 60; i++) {
    try {
      target = (await (await fetch('http://127.0.0.1:18759/json/list')).json()).find(item => item.type === 'page')
      if (target) break
    } catch {}
    await sleep(250)
  }
  assert.ok(target, 'Chrome 启动')
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  ws.onmessage = event => {
    const message = JSON.parse(event.data)
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message.params.exceptionDetails)
    const waiter = pending.get(message.id)
    if (!waiter) return
    pending.delete(message.id)
    message.error ? waiter.reject(Error(message.error.message)) : waiter.resolve(message.result)
  }
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.navigate', { url: 'http://127.0.0.1:18758/.tmpaudit/session-history-preview.html' })
  await until('window.__ready')
  await evaluate('document.querySelector(".history-launch").click()')
  await until('document.querySelectorAll(".history-session").length === 2')
  await evaluate('document.querySelector(".history-session").click()')
  await until('document.querySelectorAll(".history-message").length === 2')
  assert.equal(await evaluate('document.querySelectorAll(".history-text img").length'), 0, '消息按文字展示')
  assert.ok(await evaluate('document.querySelector(".history-text").textContent.includes("<img")'), '保留原始文本')
  await evaluate('document.querySelector(".history-earlier").click()')
  await until('document.querySelectorAll(".history-message").length === 3')
  assert.match(await evaluate('document.querySelector(".history-message").textContent'), /更早/)
  await sleep(300)
  const desktop = await evaluate(`(() => { const r=document.querySelector('.history-layout').getBoundingClientRect(); return {width:r.width,height:r.height,x:r.x,right:r.right,viewport:innerWidth}; })()`)
  assert.ok(desktop.width > 800 && desktop.x >= 0 && desktop.right <= desktop.viewport, '桌面窗口在视口内')
  writeFileSync(`${root}/.tmpaudit/session-history-desktop.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await sleep(400)
  const mobile = await evaluate(`(() => { const r=document.querySelector('.history-layout').getBoundingClientRect(); const d=document.querySelector('.el-dialog').getBoundingClientRect(); return {x:r.x,right:r.right,bottom:d.bottom,viewport:innerWidth,height:innerHeight,scroll:document.documentElement.scrollWidth}; })()`)
  assert.ok(mobile.x >= 0 && mobile.right <= mobile.viewport && mobile.scroll <= mobile.viewport, '手机无横向溢出')
  writeFileSync(`${root}/.tmpaudit/session-history-mobile.png`, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'))
  await evaluate('document.querySelectorAll(".history-session")[1].click()')
  await until('document.querySelector(".history-messages")?.textContent.includes("未返回")')
  await evaluate('document.querySelector(".el-dialog__headerbtn").click()')
  await sleep(400)
  assert.equal(await evaluate('document.querySelectorAll(".history-message").length'), 0, '关闭清空记录')
  assert.equal(await evaluate('window.__requests.every(item => item.method === "GET")'), true, '只有只读请求')
  assert.deepEqual(exceptions, [], '无页面脚本异常')
  console.log(JSON.stringify({ result: 'PASS', desktop, mobile, checks: ['列表', '归档', '读取', '文本转义', '前翻', '空记录', '关闭', '只读', '桌面', '手机'] }))
} finally {
  ws?.close()
  chrome.kill()
  await server.close()
}
