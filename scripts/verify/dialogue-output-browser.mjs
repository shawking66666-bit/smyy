import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createServer } from 'vite'
const out = path.resolve(import.meta.dirname, '../../.artifacts/verify/dialogue-output')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'index.html'), String.raw`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>对话输出验证</title>
<style>body{margin:24px;background:white;color:#111827;font-family:'Microsoft YaHei',sans-serif}main{max-width:760px;margin:auto}#result{white-space:pre-wrap}</style><main><h1>数模解答</h1><div id="stream"></div><pre id="result">正在验证</pre></main><script type="module">
import * as live from '/src/utils/analysis/live/index.ts';
const box=document.querySelector('#stream'), checks=[];
const assert=(condition,label)=>{if(!condition)throw Error(label);checks.push(label)};
const feed=events=>{for(const event of events)live.liveFeedOn(box,event);live.liveRender(box)};
const thought=(id,text)=>[{type:'REASONING_MESSAGE_START',messageId:id},{type:'REASONING_MESSAGE_CONTENT',messageId:id,delta:text},{type:'REASONING_MESSAGE_END',messageId:id}];
const say=(id,text)=>[{type:'TEXT_MESSAGE_START',messageId:id},{type:'TEXT_MESSAGE_CONTENT',messageId:id,delta:text},{type:'TEXT_MESSAGE_END',messageId:id}];
const drain=async()=>{const until=Date.now()+3000;while(live.liveBlocks(box).some(b=>b.kind==='text'&&b.text!==b.raw)){if(Date.now()>until)throw Error('打字机超时');await new Promise(r=>setTimeout(r,20))}live.liveRender(box)};
try {
 live.liveMount(box);live.liveBegin();live.liveRender(box);
 const fold=box.querySelector('details'),summary=fold.querySelector('summary'),spin=summary.querySelector('.lv-spin');fold.open=true;
 feed(thought('r1','核对题目与附件'));
 assert(box.querySelector('details')===fold,'初始等待与思考使用同一个折叠节点');
 feed(say('internal','<analysis>内部计算过程</analysis>'));await drain();
 feed(say('progress','[进度] 阶段=S1a 状态=执行中'));await drain();
 feed([{type:'TOOL_CALL_START',toolCallId:'read',toolCallName:'read_file'},{type:'TOOL_CALL_END',toolCallId:'read'}]);
 feed(thought('r2','核对模型适用条件'));
 assert(box.querySelectorAll('details').length===1,'无正文的消息不拆分思考区');
 assert(box.querySelectorAll('.lv-spin').length===1,'工具结束与思考交替仍只有一个转圈');
 assert(box.querySelector('summary')===summary&&box.querySelector('.lv-spin')===spin,'过程更新保留摘要和转圈 DOM');
 assert(fold.open,'更新过程不关闭用户已展开的详情');
 fold.open=false;
 feed(say('answer','第一问建议采用线性规划。目标是最小化总成本，同时满足需求与供给上限。\n\n目前完成模型分析，尚未运行求解，因此没有可报告的最优成本。'));await drain();
 feed(thought('r3','核对后续输入'));
 assert(box.querySelectorAll('details').length===2,'可见正文之后才开始下一段思考');
 assert(box.querySelectorAll('.lv-spin').length===1,'前段已结束，仅后段保留转圈');
 feed([{type:'RUN_FINISHED'}]);live.liveClose(box);live.liveRender(box);
 assert(box.querySelectorAll('.lv-spin').length===0,'运行结束停止全部转圈');
 assert(box.querySelector('.lv-answer').textContent.includes('线性规划'),'正常讲解保留');
 assert(!box.querySelector('.lv-answer').textContent.includes('内部计算过程'),'过程内容不混入讲解');
 assert(document.documentElement.scrollWidth<=innerWidth,'页面无横向溢出');
 document.querySelector('#result').textContent=checks.join('\n');document.documentElement.dataset.verified='true';
}catch(error){live.liveClose(box);document.querySelector('#result').textContent=error.stack;document.documentElement.dataset.verified='false'}
</script>`)
const server = await createServer({ server: { host: '127.0.0.1', port: 5181, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/dialogue-output/profile-*/**'] } } })
await server.listen()
try {
  for (const [name, size, extra] of [['desktop', '1000,900', []], ['mobile', '420,1000', []],
    ['reduced', '1000,900', ['--force-prefers-reduced-motion']]]) {
    const debugPort = { desktop: 18735, mobile: 18736, reduced: 18737 }[name]
    const browser = spawn(browserExecutable(), [
      '--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check',
      '--user-data-dir=' + path.join(out, 'profile-' + name), '--window-size=' + size,
      '--remote-debugging-port=' + debugPort, ...extra, 'about:blank',
    ], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let stderr = ''
    browser.stderr.on('data', data => { stderr += data })
    const timer = setTimeout(() => browser.kill(), 35000)
    let socket
    try {
      let page
      for (let i = 0; i < 80; i++) {
        try { page = await (await fetch('http://127.0.0.1:' + debugPort + '/json/new?about:blank', { method: 'PUT' })).json(); break }
        catch { await new Promise(resolve => setTimeout(resolve, 100)) }
      }
      if (!page?.webSocketDebuggerUrl) throw Error('Browser debugging endpoint unavailable')
      socket = new WebSocket(page.webSocketDebuggerUrl)
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
      let id = 0
      const pending = new Map()
      socket.onclose = () => { for (const waiter of pending.values()) waiter.reject(Error('Browser closed')); pending.clear() }
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data)
        if (!message.id) return
        const waiter = pending.get(message.id)
        pending.delete(message.id)
        if (message.error) waiter.reject(Error(JSON.stringify(message.error)))
        else waiter.resolve(message.result)
      }
      const call = (method, params = {}) => new Promise((resolve, reject) => {
        const sequence = ++id
        pending.set(sequence, { resolve, reject })
        socket.send(JSON.stringify({ id: sequence, method, params }))
      })
      const evaluate = async expression => (await call('Runtime.evaluate', { expression, returnByValue: true })).result.value
      await call('Page.enable')
      const [width, height] = size.split(',').map(Number)
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: name === 'mobile' })
      if (name === 'reduced') await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
      await call('Page.navigate', { url: 'http://127.0.0.1:5181/.artifacts/verify/dialogue-output/index.html' })
      let verified
      for (let i = 0; i < 200; i++) {
        verified = await evaluate('document.documentElement.dataset.verified')
        if (verified) break
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      const dom = await evaluate('document.documentElement.outerHTML')
      fs.writeFileSync(path.join(out, name + '.html'), dom)
      const screenshot = await call('Page.captureScreenshot', { format: 'png' })
      fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(screenshot.data, 'base64'))
      fs.writeFileSync(path.join(out, name + '.log'), stderr)
      if (verified !== 'true') throw Error('Browser verification failed: ' + name)
      if (await evaluate('innerWidth') !== width) throw Error('Incorrect browser viewport: ' + name)
      console.log(name + ': PASS (' + width + 'px)')
    } finally { socket?.close(); browser.kill(); clearTimeout(timer) }
  }
} finally { await server.close() }
