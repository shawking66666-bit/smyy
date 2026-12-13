import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import assert from 'node:assert/strict'

const root = path.resolve(import.meta.dirname, '../..')
const out = path.join(root, '.artifacts/verify/status-capsule')
fs.mkdirSync(out, { recursive: true })
const fixture = `import {createApp,nextTick} from 'vue';
import Badge from '/src/components/workbench/AgentStateBadge.vue';
import * as A from '/src/stores/workbenchAgent';
import * as T from '/src/stores/tasks';
import {refreshTaskScope} from '/src/stores/taskScope';
import {workbenchProgress} from '/src/stores/analysis';
import {railBind} from '/src/legacy/prototype/workbench/rail';
import '/src/styles/tokens.scss';
const token='header.'+btoa(JSON.stringify({userId:'capsule-test',exp:4000000000}))+'.signature';
localStorage.setItem('access_token',token);localStorage.setItem('agent_access_token',token);refreshTaskScope();
const task=T.beginTask({title:'新能源系统优化建模',protoId:'',fromDetail:false});
T.setTaskCase(task.id,'capsule-test');
Object.assign(workbenchProgress,{taskId:task.id,phase:'S1b',nextAction:'CONTINUE'});
createApp(Badge).mount('#badge');railBind();
A.agentConnect('analysis',{label:'问题二',detail:'正在整理问题二的输入与约束'});
A.agentTouch('analysis','正在整理问题二的输入与约束');
window.probe={A,T,workbenchProgress,nextTick,task};window.READY=true;`
fs.writeFileSync(path.join(out, 'fixture.ts'), fixture)
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><meta charset="utf-8"><title>状态胶囊实际组件验收</title>
<style>body{margin:0;font-family:'Microsoft YaHei',sans-serif;background:var(--c-bg);color:var(--c-ink)}*{box-sizing:border-box}button{font:inherit;cursor:pointer}header.top{height:76px;background:var(--c-surface);border-bottom:1px solid var(--c-line);display:flex;align-items:center;gap:20px;padding:20px 28px}h1{font-size:18px;flex:1}#badge{flex:none}main{padding:32px;display:grid;grid-template-columns:1fr 280px;gap:24px}article{background:var(--c-surface);border:1px solid var(--c-line);border-radius:14px;padding:24px;min-height:400px}h2{font-size:16px}p{font-size:13px;line-height:1.8}#rail-pane-gate{display:none}#rail-pane-gate.on{display:block}svg{display:block}button{border:0;background:none;color:inherit}</style>
<header class="top"><h1>新能源系统优化建模</h1><div id="badge"></div></header><main><article><h2>建模对话</h2><p>正在整理问题二的输入与约束</p></article><article id="wrail"><button class="rail-tab" data-rail="gate">待确认</button><div id="rail-pane-gate" class="rail-pane"><div id="rail-gate-list"><div class="rail-gate-card"><input aria-label="选择模型" placeholder="选择建模路线"></div></div></div></article></main><script type="module" src="./fixture.ts"></script>`)

// Pipe transport avoids dependence on a local remote-debugging TCP port.
const chrome = spawn(process.env.SMYY_PROBE_BROWSER || browserExecutable(), [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-pipe', '--user-data-dir=' + path.join(out, 'profile'), 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true })
let sequence = 0, buffer = ''
const pending = new Map(), exceptions = [], checks = []
chrome.stdio[4].on('data', data => {
  buffer += data.toString()
  let cut
  while ((cut = buffer.indexOf('\0')) >= 0) {
    const message = JSON.parse(buffer.slice(0, cut)); buffer = buffer.slice(cut + 1)
    if (message.method === 'Runtime.exceptionThrown') exceptions.push(message)
    const request = pending.get(message.id)
    if (request) { clearTimeout(request.timer); pending.delete(message.id); message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result) }
  }
})
function send(method, params = {}, sessionId) {
  const id = ++sequence
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout ' + method)) }, 20000)
    pending.set(id, { resolve, reject, timer })
    chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
  })
}
let session
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session)
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails))
  return result.result.value
}
async function until(expression) {
  const end = Date.now() + 20000
  while (Date.now() < end) { if (await evaluate(expression)) return; await new Promise(resolve => setTimeout(resolve, 120)) }
  throw new Error('未满足浏览器条件 ' + expression)
}
async function screenshot(name) {
  const result = await send('Page.captureScreenshot', { format: 'png' }, session)
  fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(result.data, 'base64'))
}
try {
  const target = await send('Target.createTarget', { url: 'about:blank' })
  session = (await send('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId
  await send('Page.enable', {}, session)
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }, session)
  await send('Page.navigate', { url: (process.argv[2] || 'http://127.0.0.1:18731') + '/.artifacts/verify/status-capsule/index.html' }, session)
  await until('window.READY===true')
  assert.match(await evaluate('document.querySelector(".as-chip").textContent'), /逐问分析.*正在处理/)
  await screenshot('collapsed'); checks.push('真实阶段与执行事件驱动胶囊')
  await evaluate('document.querySelector(".as-chip").click()'); await until('!!document.querySelector(".as-panel")')
  await screenshot('expanded')
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".as-state-label")).color'), 'rgb(11, 110, 104)')
  checks.push('展开记录与青绿主题令牌')
  await evaluate('probe.A.agentWaiting("analysis","请选择问题二的建模路线");probe.nextTick()')
  await until('!!document.querySelector(".as-action")')
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".as-state-label")).color'), 'rgb(138, 99, 19)')
  await screenshot('waiting'); checks.push('等待确认暖金状态')
  await evaluate('document.querySelector(".as-action").click()')
  assert.equal(await evaluate('document.activeElement.getAttribute("aria-label")'), '选择模型')
  checks.push('确认入口直达既有闸门并聚焦')
  await evaluate('document.querySelector(".as-chip").click();document.querySelector(".as-icon-button").click()')
  assert.equal(await evaluate('document.activeElement.classList.contains("as-chip")'), true)
  checks.push('关闭恢复触发按钮焦点')
  await evaluate('document.querySelector(".as-chip").click();document.querySelector(".as-chip").dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}));probe.nextTick()')
  assert.equal(await evaluate('document.querySelector(".as-chip").getAttribute("aria-expanded")'), 'false')
  checks.push('Escape 关闭')
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false }, session)
  await evaluate('document.querySelector(".as-chip").click()'); await until('!!document.querySelector(".as-panel")')
  assert.equal(await evaluate('(()=>{const r=document.querySelector(".as-panel").getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})()'), true)
  await screenshot('mobile'); checks.push('390px 窄屏弹层不溢出')
  await evaluate('probe.T.beginTask({title:"另一条任务",protoId:"",fromDetail:false});probe.nextTick()')
  assert.equal(await evaluate('document.querySelector(".as-chip").getAttribute("aria-expanded")'), 'false')
  assert.equal(await evaluate('probe.A.agentHistory.length'), 0)
  checks.push('切任务关闭并清空旧活动')
  assert.equal(exceptions.length, 0, JSON.stringify(exceptions))
  fs.writeFileSync(path.join(out, 'browser.json'), JSON.stringify({ checks, exceptions }, null, 2))
  console.log(JSON.stringify({ passed: checks.length, checks }, null, 2))
} finally { chrome.kill() }
