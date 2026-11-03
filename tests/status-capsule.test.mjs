import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const { parse, compileScript } = createRequire(require.resolve('vue'))('@vue/compiler-sfc')
const root = path.resolve(import.meta.dirname, '..')
const storage = new Map()
globalThis.localStorage = globalThis.sessionStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
}
globalThis.window = { location: { origin: 'http://localhost:5181' }, addEventListener() {} }
const bundle = await build({
  stdin: { contents: `import Badge from '@/components/workbench/AgentStateBadge.vue';
    import {createSSRApp,h} from 'vue'; import {renderToString} from 'vue/server-renderer';
    export const render = () => renderToString(createSSRApp({render:()=>h(Badge)}));
    export * from '@/stores/workbenchAgent'; export {workbenchProgress} from '@/stores/analysis';
    export {beginTask,taskExecutions} from '@/stores/tasks';
    export {refreshTaskScope} from '@/stores/taskScope';`, resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', write: false,
  loader: { '.scss': 'text' },
  banner: { js: "import {createRequire as moduleRequire} from 'node:module';const require=moduleRequire(process.cwd() + '/package.json');" },
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'actual-vue-component', setup(api) {
    api.onResolve({ filter: /^@\// }, ({path: name}) => {
      const base = path.join(root, 'src', name.slice(2))
      return {path: [base, base + '.ts', path.join(base, 'index.ts')].find(p => fs.existsSync(p) && fs.statSync(p).isFile())}
    })
    api.onLoad({filter: /\.vue$/}, ({path: file}) => {
      const {descriptor} = parse(fs.readFileSync(file, 'utf8'), {filename: file})
      return {contents: compileScript(descriptor, {id: 'capsule-test', inlineTemplate: true}).content, loader: 'ts'}
    })
  }}],
})
const M = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const token = 'header.' + Buffer.from(JSON.stringify({userId: 'capsule-test', exp: 4000000000})).toString('base64url') + '.signature'
localStorage.setItem('access_token', token)
localStorage.setItem('agent_access_token', token)
M.refreshTaskScope()

test('真实 Vue 胶囊无观测数据时显示待同步，不从任务快照猜完成', async () => {
  const html = await M.render()
  assert.match(html, /状态待同步/)
  assert.doesNotMatch(html, /100%|全部完成/)
})

test('真实阶段台账和运行事件改变胶囊，等待确认停止旋转', async () => {
  const task = M.beginTask({title: '胶囊测试', protoId: '', fromDetail: false})
  Object.assign(M.workbenchProgress, {taskId: task.id, phase: 'S5a'})
  M.agentConnect('analysis')
  M.agentTouch('analysis')
  let html = await M.render()
  assert.match(html, /论文初稿框架/)
  assert.match(html, /正在处理/)
  assert.match(html, /spinning/)
  M.agentWaiting('analysis', '请选择建模路线')
  html = await M.render()
  assert.match(html, /等待确认/)
  assert.doesNotMatch(html, /spinning/)
  M.agentClearAll(); M.agentClearHistory()
})

test('其他任务的台账不作为当前阶段，运行失败不会显示完成', async () => {
  Object.assign(M.workbenchProgress, {taskId: 'other-task', phase: 'S5b'})
  M.agentConnect('chat', {label: '对话任务'})
  M.agentFailed('chat', '服务暂不可用')
  const html = await M.render()
  assert.match(html, /运行失败/)
  assert.doesNotMatch(html, /标准化论文|本轮结束/)
  M.agentClearAll(); M.agentClearHistory()
})
