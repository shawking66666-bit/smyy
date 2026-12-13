import { browserExecutable } from '../browser-paths.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {spawn} from 'node:child_process'
import {createServer} from 'vite'
const out=path.resolve(import.meta.dirname,'../../.artifacts/verify/work-task-delete')
fs.mkdirSync(out,{recursive:true})
fs.writeFileSync(path.join(out,'index.html'),"<!doctype html><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><div id=\"app\"></div><pre id=\"result\" style=\"white-space:pre-wrap;overflow-wrap:anywhere\"></pre><script type=\"module\">\nimport {createApp} from 'vue';import {createPinia} from 'pinia';import {createRouter,createMemoryHistory} from 'vue-router';import Shell from '/src/views/PrototypeShell.vue';import '/src/styles/global.scss';\nimport {refreshTaskScope} from '/src/stores/taskScope.ts';import {beginTask,setTaskThread,tasks} from '/src/stores/tasks.ts';import {useUserStore} from '/src/stores/user.ts';\nconst token='header.'+btoa(JSON.stringify({sub:'delete-probe-'+crypto.randomUUID(),exp:4000000000}))+'.signature';localStorage.clear();localStorage.setItem('access_token',token);localStorage.setItem('agent_access_token',token);refreshTaskScope();\nlet clears=[];const originalFetch=window.fetch;window.fetch=async(raw,o={})=>{const u=new URL(raw,location.origin);if(!u.pathname.startsWith('/api/')&&!u.pathname.startsWith('/agent-auth/'))return originalFetch(raw,o);if(u.pathname.endsWith('/clear')){clears.push(u.pathname);return new Response(null,{status:204})}if(u.pathname.endsWith('/run-status'))return Response.json({running:false,pendingWork:false});if(u.pathname.endsWith('/extensions'))return Response.json({entries:[]});if(u.pathname.includes('/outsourced-cases'))return Response.json([]);if(u.pathname.endsWith('/sessions'))return Response.json([]);if(u.pathname.endsWith('/deleted'))return Response.json([]);if(u.pathname.endsWith('/artifacts'))return Response.json([]);return Response.json({});};\nconst pinia=createPinia();const user=useUserStore(pinia);user.user={id:'delete-probe',username:'probe',nickname:'测试'};\nconst task=beginTask({title:'待删除任务',protoId:'',fromDetail:false});setTaskThread(task.id,'main-delete-probe');\nconst router=createRouter({history:createMemoryHistory(),routes:[...['mine','case-admin','member-center','member-team','member-admin','login','sandbox-work','artifacts','editor','problem'].map(name=>({path:'/'+name,name,component:{template:'<div/>'}})),{path:'/work',name:'work',component:Shell},{path:'/',name:'home',component:Shell}]});await router.push('/work');await router.isReady();createApp(Shell).use(pinia).use(router).mount('#app');\nwindow.probe={clears,tasks};window.probeReady=true;\n</script>");
const server = await createServer({ server: { host: '127.0.0.1', port: 5188, strictPort: true, open: false,
  hmr: false, watch: { ignored: ['**/.artifacts/verify/work-task-delete/profile-*/**'] } } })
await server.listen()
try {
  for (const [name, size, extra] of [['desktop', '1000,900', []], ['mobile', '420,1000', []],
    ['reduced', '1000,900', ['--force-prefers-reduced-motion']]]) {
    const debugPort = name === 'desktop' ? 18747 : name === 'mobile' ? 18748 : 18749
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
      const browserErrors=[]
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data)
        if (message.method === 'Runtime.exceptionThrown') browserErrors.push(message.params.exceptionDetails)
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
      await call('Runtime.enable')
      await call('Page.enable')
      const [width, height] = size.split(',').map(Number)
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: name === 'mobile' })
      if (name === 'reduced') await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
      await call('Page.navigate', { url: 'http://127.0.0.1:5188/.artifacts/verify/work-task-delete/index.html' })
      await call('Runtime.enable')
      const wait = ms => new Promise(resolve => setTimeout(resolve,ms))
      const pointer = async selector => {
        const point=await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el)throw Error('Missing '+${JSON.stringify(selector)});el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return {x,y,hit:el.contains(document.elementFromPoint(x,y))}})()`)
        if(!point?.hit){fs.writeFileSync(path.join(out,'failure.html'),await evaluate('document.documentElement.outerHTML'));fs.writeFileSync(path.join(out,'failure.json'),JSON.stringify(browserErrors,null,2));fs.writeFileSync(path.join(out,'failure.png'),Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'));throw Error('Pointer blocked: '+selector+' '+JSON.stringify(point))}
        await call('Input.dispatchMouseEvent',{type:'mousePressed',x:point.x,y:point.y,button:'left',clickCount:1})
        await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x,y:point.y,button:'left',clickCount:1})
        await wait(250)
      }
      for(let i=0;i<80&&!await evaluate('window.probeReady');i++)await wait(100)
      await wait(1800)
      await pointer('.task-trigger')
      await pointer('.task-row .icon-button')
      await pointer('.task-actions .danger')
      const confirmation=await evaluate(`!!document.querySelector('.delete-warning') && document.querySelector('.task-trigger').getAttribute('aria-expanded') === 'true' && probe.clears.length === 0`)
      if(!confirmation) throw Error('删除确认区未保持展开或提前发送请求')
      await pointer('.task-actions button:not(.danger)')
      if(!await evaluate(`!document.querySelector('.delete-warning') && probe.tasks.value.length === 1 && probe.clears.length === 0`)) throw Error('取消删除失败 '+JSON.stringify(await evaluate("({warning:!!document.querySelector('.delete-warning'),tasks:probe.tasks.value.length,clears:probe.clears})")))
      await pointer('.task-actions .danger')
      fs.writeFileSync(path.join(out,name+'-confirmation.png'),Buffer.from((await call('Page.captureScreenshot',{format:'png'})).data,'base64'))
      await pointer('.task-trigger')
      if(await evaluate(`!!document.querySelector('.task-panel')`)) throw Error('标题按钮无法收起')
      await pointer('.task-trigger')
      await pointer('.task-row .icon-button')
      await pointer('.task-actions .danger')
      await call('Input.dispatchMouseEvent',{type:'mousePressed',x:10,y:300,button:'left',clickCount:1})
      await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:10,y:300,button:'left',clickCount:1})
      await wait(250)
      if(await evaluate(`!!document.querySelector('.task-panel')`)) throw Error('外部点击未关闭')
      await pointer('.task-trigger')
      await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
      await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27})
      await wait(250)
      if(await evaluate(`!!document.querySelector('.task-panel')`)) throw Error('Escape 未关闭')
      await pointer('.task-trigger')
      await pointer('.task-row .icon-button')
      await pointer('.task-actions .danger')
      await pointer('.task-actions .danger')
      await wait(250)
      const removed=await evaluate(`probe.tasks.value.length === 0 && probe.clears.length === 1 && probe.clears[0].includes('/main-delete-probe/clear')`)
      if(!removed) throw Error('确认后未删除指定任务和会话')
      await evaluate(`document.documentElement.dataset.verified='true';document.querySelector('#result').textContent='通过 真实鼠标删除确认 取消 外部点击 Escape 指定会话清理'`)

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
      await call('Browser.close')
    } finally { socket?.close(); browser.kill(); clearTimeout(timer) }
  }
} finally { await server.close() }
