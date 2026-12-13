import { browserExecutable } from '../browser-paths.mjs'
/**
 * pulp 兼容层探针（CDP，无第三方依赖）
 *
 * 为什么要有这一步：兼容层把 pulp 的建模语法翻译成 GLPK，翻译错了不会报错，
 * 只会给出错的解 —— 这比直接崩更危险。所以必须用真实浏览器 worker 跑：
 *   1. 小 MILP，已知最优解 x=1.5 / y=0 / obj=1.5（y 必须是整数，不能是 LP 松弛）；
 *   2. 24 时段储能调度（dicts + lpSum + 二元充放互斥），验证规模与约束写法都成立；
 *   3. 终值约束 soc[T]==5000 成立，证明等式约束真的进了模型。
 *
 * 运行：node scripts/sandbox/probe-pulp-shim.mjs [baseUrl]
 *   默认 http://127.0.0.1:5181
 */

import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = browserExecutable()
const PORT = 18737
const BASE = process.argv.slice(2).find((arg) => arg.startsWith('http')) || 'http://127.0.0.1:5181'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const profile = mkdtempSync(join(tmpdir(), 'cdp-pulpshim-'))

const CODE = String.raw`
import pulp

print('shim', pulp.__version__)

prob = pulp.LpProblem('tiny', pulp.LpMinimize)
x = pulp.LpVariable('x', lowBound=0, upBound=10)
y = pulp.LpVariable('y', lowBound=0, upBound=10, cat='Integer')
prob += x + 2 * y
prob += x + y <= 7
prob += x - y >= 1.5
prob.solve(pulp.PULP_CBC_CMD(msg=0))
print('tiny', pulp.LpStatus[prob.status])
print('xy', round(x.value(), 4), round(y.value(), 4))
print('obj', round(pulp.value(prob.objective), 4))

T = 24
price = [0.3 if (t < 7 or t >= 22) else 1.2 for t in range(T)]
load = [3000 + 400 * ((t * 7) % 5) for t in range(T)]
CAP = 2000.0

day = pulp.LpProblem('day', pulp.LpMinimize)
g = pulp.LpVariable.dicts('buy', range(T), lowBound=0)
chg = pulp.LpVariable.dicts('chg', range(T), lowBound=0, upBound=CAP)
dis = pulp.LpVariable.dicts('dis', range(T), lowBound=0, upBound=CAP)
soc = pulp.LpVariable.dicts('soc', range(T + 1), lowBound=0, upBound=10000)
flag = pulp.LpVariable.dicts('flag', range(T), cat='Binary')

day += pulp.lpSum(price[t] * g[t] for t in range(T))
for t in range(T):
    day += g[t] + dis[t] == load[t] + chg[t]
    day += chg[t] <= CAP * flag[t]
    day += dis[t] <= CAP * (1 - flag[t])
    day += soc[t + 1] == soc[t] + chg[t] - dis[t]
day += soc[0] == 5000
day += soc[T] == 5000
day.solve()

print('day', pulp.LpStatus[day.status])
print('day_obj', round(pulp.value(day.objective), 2))
print('soc_end', round(soc[T].value(), 2))
print('flags_binary', int(all(abs(flag[t].value()) < 1e-6 or abs(flag[t].value() - 1) < 1e-6 for t in range(T))))

# 案例代码要读附件 xlsx、写 result1.xlsx，Pyodide 默认不带 openpyxl，这里一并验证
import openpyxl
import pandas as pd
sheet = pd.DataFrame({'a': [1, 2], 'b': [3.5, 4.5]})
sheet.to_excel('probe.xlsx', index=False)
back = pd.read_excel('probe.xlsx')
print('openpyxl', openpyxl.__version__)
print('excel', len(back), round(float(back['b'].sum()), 1))
`.trim()

const STRESS = String.raw`
import time
T2 = 144
price2 = [0.35 + (0.85 if 8 <= (t % 24) < 22 else 0.0) for t in range(T2)]
load2 = [3000.0 + 300 * ((t * 7) % 9) for t in range(T2)]
pv2 = [max(0.0, 1200.0 * (((t % 24) - 6) / 6.0)) if 6 <= (t % 24) <= 18 else 0.0 for t in range(T2)]
big = pulp.LpProblem('big', pulp.LpMinimize)
bg = pulp.LpVariable.dicts('bg', range(T2), lowBound=0)
bc = pulp.LpVariable.dicts('bc', range(T2), lowBound=0, upBound=833.33)
bd = pulp.LpVariable.dicts('bd', range(T2), lowBound=0, upBound=833.33)
bs = pulp.LpVariable.dicts('bs', range(T2 + 1), lowBound=1200, upBound=10800)
bf = pulp.LpVariable.dicts('bf', range(T2), cat='Binary')
big += pulp.lpSum(price2[t] * bg[t] for t in range(T2))
for t in range(T2):
    big += bg[t] + pv2[t] + bd[t] == load2[t] + bc[t]
    big += bc[t] <= 833.33 * bf[t]
    big += bd[t] <= 833.33 * (1 - bf[t])
    big += bs[t + 1] == bs[t] + 0.9 * bc[t] - bd[t] / 0.9
big += bs[0] == 6000
big += bs[T2] == 6000
started = time.time()
big.solve()
print('stress_sec', round(time.time() - started, 1))
print('stress', pulp.LpStatus[big.status])
`.trim()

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
      '--window-size=1280,800',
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
      }, 300000)
    })
  }
}

async function getBrowserWs() {
  for (let i = 0; i < 80; i++) {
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

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

const RUN = `(async () => {
  const code = ${JSON.stringify(CODE + (process.argv.includes('--stress') ? '\n\n' + STRESS : ''))}
  const indexURL = new URL('python/', location.href).href
  return await new Promise((resolve) => {
    const log = []
    let settled = false
    const w = new Worker(new URL('python-worker.js', location.href))
    const finish = (payload) => { if (settled) return; settled = true; clearTimeout(timer); w.terminate(); resolve(payload) }
    const timer = setTimeout(() => finish({ ok: false, log, timeout: true }), 280000)
    w.onerror = (e) => log.push('worker.onerror: ' + (e.message || ''))
    w.onmessage = ({ data }) => {
      if (data.type === 'output') log.push(data.stream + ': ' + String(data.text).trim())
      else if (data.type === 'status') log.push('status: ' + data.text)
      else if (data.type === 'done') finish({ ok: data.exitCode === 0, exitCode: data.exitCode, log })
    }
    w.postMessage({ type: 'run', code, path: 'main.py', indexURL, files: [{ path: 'main.py', content: code }] })
  })
})()`

async function main() {
  const chrome = launch()
  let cdp
  try {
    await getBrowserWs()
    cdp = await newPage(BASE + '/')
    await sleep(2000)
    const result = await evaluate(cdp, RUN)
    const log = (result?.log || []).join('\n')

    check('import pulp 走的是兼容层', /shim 2\.7\.0\+pyodide-shim/.test(log), (log.match(/shim \S+/) || ['未加载'])[0])
    check('小模型求得 Optimal', /tiny Optimal/.test(log), (log.match(/tiny .*/) || ['无状态'])[0])
    check('整数变量 y=0（真 MILP，不是 LP 松弛）', /stdout: xy 1\.5 0(\.0+)?/.test(log), (log.match(/xy .*/) || ['无解'])[0])
    check('小模型目标值 1.5', /obj 1\.5(?![\d.])/.test(log), (log.match(/obj .*/) || ['无目标值'])[0])
    check('24 时段储能模型求得 Optimal', /day Optimal/.test(log), (log.match(/day \S+/) || ['无状态'])[0])
    check('终值约束 soc[T]==5000 成立', /stdout: soc_end 5000(\.0+)?/.test(log), (log.match(/soc_end .*/) || ['无终值'])[0])
    check('充放标志保持 0/1 二进制', /flags_binary 1/.test(log), (log.match(/flags_binary .*/) || ['未检查'])[0])
    check('openpyxl 可 import（Excel 读写依赖）', /openpyxl 3\./.test(log), (log.match(/openpyxl \S+/) || ['未加载'])[0])
    check('pandas 写 xlsx 再读回一致', /excel 2 8\.0/.test(log), (log.match(/excel .*/) || ['无结果'])[0])
    check('脚本退出码 0', result?.ok === true, `exitCode=${result?.exitCode}${result?.timeout ? ' 超时' : ''}`)

    if (result?.ok !== true) console.log('\n--- worker 输出 ---\n' + log.slice(-3000))

    const stressSec = (log.match(/stress_sec ([\d.]+)/) || [])[1]
    if (stressSec) console.log(`
144 时段 MILP 求解耗时：${stressSec}s（wasm GLPK）`)

    const failed = results.filter((r) => !r.ok)
    console.log(`\n${results.length - failed.length}/${results.length} 通过`)
    if (failed.length) process.exitCode = 1
  } finally {
    cdp?.ws?.close?.()
    chrome.kill()
  }
}

main().catch((e) => {
  console.error('探针异常：' + e.message)
  process.exitCode = 1
})
