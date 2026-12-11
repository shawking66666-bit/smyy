import { browserExecutable } from '../browser-paths.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'

const root = path.resolve(import.meta.dirname, '../..')
const out = path.join(root, '.artifacts/verify/connection-fix-20261207/browser')
fs.mkdirSync(out, { recursive: true })
const backend = { runs: 0, runId: '', threadId: '', receivedAt: 0, disconnected: false, interrupts: 0, completed: false }
const now = () => Date.now() - backend.receivedAt
const events = () => !backend.receivedAt || now() < 23_000 ? [] : [
  { eventSequence: 1, payload: { type: 'RUN_STARTED', runId: backend.runId } },
  ...(!backend.completed ? [] : [
    { eventSequence: 2, payload: { type: 'TEXT_MESSAGE_CONTENT', messageId: 'browser-reply', delta: '后台完成后的真实接回正文' } },
    { eventSequence: 3, payload: { type: 'RUN_FINISHED', runId: backend.runId, outcome: { type: 'success' } } },
  ]),
]
const html = `<!doctype html><meta charset="utf-8"><title>连接恢复回归</title>
<div id="status"></div><div id="host"><div class="msg ai"><div class="lv-stream"></div></div></div>
<script type="module">
import {askAgent,reconnectConversation,liveMount} from '/src/stores/analysis.ts';
import {createMessageOutbox} from '/src/utils/analysis/messageOutbox.ts';
import {refreshTaskScope} from '/src/stores/taskScope.ts';
const token='header.'+btoa(JSON.stringify({userId:'connection-browser',exp:4000000000}))+'.signature';
localStorage.setItem('access_token',token);localStorage.setItem('agent_access_token',token);
refreshTaskScope();
const ref={caseId:'browser-case',title:'浏览器延迟回执回归',text:'浏览器延迟回执回归题面',attachments:[]};
const box=document.querySelector('.lv-stream');liveMount(box);
window.fixture={outbox:null};
if(location.search.includes('reload')){
  reconnectConversation(ref,box);
  document.querySelector('#status').textContent='刷新后只读接回';
}else{
  const outbox=createMessageOutbox({ready:async()=>'ready',upload:async()=>{throw Error('unexpected upload')},
    send:(text,signal,onAccepted)=>askAgent(ref,text,{signal,onAccepted,follow:false}),
    interrupt:async()=>{throw Error('unexpected interrupt')},
  });
  window.fixture.outbox=outbox;outbox.enqueue('继续任务',[]);
  setInterval(()=>{document.querySelector('#status').textContent=JSON.stringify(outbox.state)},100);
}
</script>`
fs.writeFileSync(path.join(out, 'index.html'), html)
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const fixture = await build({ stdin: {
  contents: html.match(/<script type="module">([\s\S]*)<\/script>/)[1].replaceAll("'/src/", "'@/"),
  resolveDir: root, loader: 'ts',
}, bundle: true, write: false, platform: 'browser', format: 'esm',
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{"VITE_AUTH_MODE":"real","VITE_ANALYSIS_MODE":"real"}' },
  plugins: [{ name: 'source-alias', setup(api) {
    api.onResolve({ filter: /^@\// }, ({ path: name }) => {
      const base = path.join(root, 'src', name.slice(2))
      return { path: [`${base}.ts`, path.join(base, 'index.ts')].find(fs.existsSync) }
    })
  } }],
})
const server = createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost')
      if (url.pathname === '/fixture.js') {
        res.setHeader('Content-Type', 'text/javascript'); res.end(fixture.outputFiles[0].text); return
      }
      if (url.pathname.endsWith('/browser/index.html')) {
        res.setHeader('Content-Type', 'text/html')
        res.end(html.replace(/<script type="module">[\s\S]*<\/script>/, '<script type="module" src="/fixture.js"></script>')); return
      }
      if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/agui/')) { res.writeHead(404); res.end(); return }
      const json = body => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)) }
      if (url.pathname.startsWith('/agui/run/')) {
        let body = ''
        req.on('data', chunk => { body += chunk })
        req.on('end', () => {
          const input = JSON.parse(body)
          Object.assign(backend, { runs: backend.runs + 1, runId: input.runId, threadId: input.threadId, receivedAt: Date.now() })
          res.on('close', () => { backend.disconnected = true })
          // 后台工作不依赖此响应；故意让首个物理连接超过回执期限。
        })
      } else if (url.pathname.endsWith('/notify/stream')) {
        res.setHeader('Content-Type', 'text/event-stream'); res.write(': connected\n\n')
      } else if (url.pathname === '/api/agui-events') {
        const rows = events()
        json(url.searchParams.get('latest') === 'true'
          ? { latest: true, lastRunStartSequence: rows.length ? 1 : 0, nextAfterSequence: rows.at(-1)?.eventSequence ?? 0 }
          : { events: rows.filter(row => row.eventSequence > Number(url.searchParams.get('afterSequence'))), nextAfterSequence: rows.at(-1)?.eventSequence ?? 0 })
      } else if (url.pathname.endsWith('/run-status')) {
        const running = !!backend.receivedAt && !backend.completed
        json({ running, backgroundBusy: running })
      } else if (url.pathname.endsWith('/progress')) json({ nextAction: backend.receivedAt && !backend.completed ? 'CONTINUE' : 'DONE' })
      else if (url.pathname.endsWith('/transcript')) json({ messages: !backend.receivedAt || now() < 23_000 ? [] : [
        { id: 'u-' + backend.runId, role: 'user', content: [{ type: 'text', text: '继续任务' }] },
        ...(!backend.completed ? [] : [{ id: 'browser-reply', role: 'assistant', content: [{ type: 'text', text: '后台完成后的真实接回正文' }] }]),
      ] })
      else if (/interrupt$/.test(url.pathname)) { backend.interrupts++; json({}) }
      else json([])
})
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(5197, '127.0.0.1', resolve) })
let browser, socket
let closeBrowser
const checks = []
const errors = []
try {
  const profile = fs.mkdtempSync(path.join(out, 'profile-'))
  browser = spawn(browserExecutable(), [
    '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
    '--user-data-dir=' + profile, '--window-size=1100,850', '--remote-debugging-port=18747', 'about:blank',
  ], { windowsHide: true, stdio: 'ignore' })
  let page
  for (let i = 0; i < 80; i++) {
    try { page = await (await fetch('http://127.0.0.1:18747/json/new?about:blank', { method: 'PUT' })).json(); break }
    catch { await new Promise(resolve => setTimeout(resolve, 100)) }
  }
  assert.ok(page?.webSocketDebuggerUrl, 'Browser debugging endpoint unavailable')
  socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  let id = 0
  const pending = new Map()
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Runtime.exceptionThrown' ||
      (message.method === 'Network.loadingFailed' && !message.params.canceled)) errors.push(message.params)
    if (!message.id) return
    const waiter = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) waiter.reject(Error(JSON.stringify(message.error)))
    else waiter.resolve(message.result)
  }
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const sequence = ++id; pending.set(sequence, { resolve, reject })
    socket.send(JSON.stringify({ id: sequence, method, params }))
  })
  closeBrowser = () => call('Browser.close')
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true })
    if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails))
    return result.result.value
  }
  const waitFor = async (expression, timeoutMs = 30_000) => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (await evaluate(expression)) return
      if (errors.length) throw Error(JSON.stringify(errors))
      await new Promise(resolve => setTimeout(resolve, 200))
    }
    fs.writeFileSync(path.join(out, 'failure.html'), await evaluate('document.documentElement.outerHTML'))
    throw Error('Timeout waiting for ' + expression + ' backend=' + JSON.stringify(backend))
  }
  await call('Page.enable')
  await call('Runtime.enable')
  await call('Network.enable')
  const url = 'http://127.0.0.1:5197/.artifacts/verify/connection-fix-20261207/browser/index.html'
  await call('Page.navigate', { url })
  await waitFor('window.fixture?.outbox?.state.items[0]?.status === "confirming"')
  assert.ok(now() >= 20_000)
  assert.equal(backend.runs, 1)
  checks.push({ check: 'real-20-second-timeout', status: 'confirming', elapsedMs: now() })
  console.log(JSON.stringify(checks.at(-1)))
  await waitFor('window.fixture?.outbox?.state.items[0]?.status === "sent"', 15_000)
  assert.equal(backend.runs, 1)
  assert.equal(backend.completed, false, '确认受理不必等待后台完成')
  checks.push({ check: 'late-receipt-without-resend', elapsedMs: now() })
  console.log(JSON.stringify(checks.at(-1)))
  await call('Page.navigate', { url: url + '?reload=1' })
  await waitFor('document.getElementById("status")?.textContent === "刷新后只读接回"')
  backend.completed = true
  await waitFor('document.querySelector("#host")?.textContent.includes("后台完成后的真实接回正文")', 25_000)
  assert.equal(backend.runs, 1)
  assert.equal(backend.interrupts, 0)
  assert.equal(backend.disconnected, true)
  checks.push({ check: 'refresh-reconnects-running-task', elapsedMs: now(), runs: backend.runs, interrupts: backend.interrupts })
  fs.writeFileSync(path.join(out, 'browser.html'), await evaluate('document.documentElement.outerHTML'))
  const shot = await call('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(out, 'browser.png'), Buffer.from(shot.data, 'base64'))
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ passed: true, checks }, null, 2))
  console.log(JSON.stringify({ passed: true, checks }, null, 2))
} finally {
  if (socket?.readyState === WebSocket.OPEN) await Promise.race([
    closeBrowser().catch(() => {}), new Promise(resolve => setTimeout(resolve, 2000)),
  ])
  socket?.close(); browser?.kill()
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
}
