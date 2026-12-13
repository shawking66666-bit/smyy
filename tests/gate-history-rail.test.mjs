import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

const store = new Map()
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
}

function makeFakeDom() {
  const byId = new Map()
  let innerHtmlWrites = 0

  function makeEl(tag) {
    const attrs = new Map()
    const children = []
    let html = ''
    let listEl = null
    let headEl = null
    const el = {
      tagName: tag.toUpperCase(),
      attrs,
      children,
      scrollTop: 0,
      textContent: '',
      set id(v) {
        attrs.set('id', String(v))
        if (v) byId.set(String(v), el)
      },
      get id() { return attrs.get('id') || '' },
      setAttribute(k, v) {
        attrs.set(k, String(v))
        if (k === 'id' && v) byId.set(String(v), el)
      },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null },
      removeAttribute(k) { attrs.delete(k) },
      appendChild(child) {
        children.push(child)
        return child
      },
      addEventListener() {},
      querySelector(sel) {
        if (sel === '.gh-list') return listEl
        if (sel === '.gh-head') return headEl
        return null
      },
      querySelectorAll() { return [] },
      get innerHTML() { return html },
      set innerHTML(v) {
        innerHtmlWrites++
        html = String(v)
        if (html.includes('class="gh-list"')) {
          listEl = makeEl('div')
          headEl = makeEl('button')
        } else {
          listEl = null
          headEl = null
        }
      },
    }
    return el
  }

  const head = makeEl('head')
  const paneGate = makeEl('div')
  paneGate.id = 'rail-pane-gate'
  const extraStyle = makeEl('style')
  extraStyle.id = 'rail-extra-style'

  globalThis.document = {
    head,
    getElementById: (id) => byId.get(id) ?? null,
    createElement: (tag) => makeEl(tag),
    querySelector: () => null,
    querySelectorAll: () => [],
  }

  return {
    paneGate,
    getInnerHtmlWrites: () => innerHtmlWrites,
    resetInnerHtmlWrites: () => { innerHtmlWrites = 0 },
  }
}

const dom = makeFakeDom()

const out = await build({
  stdin: {
    contents: `
      export { gateHistPush, gateHistRender, gateHistLoad } from '@/legacy/prototype/workbench/rail';
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  plugins: [{
    name: 'alias',
    setup(api) {
      api.onResolve({ filter: /^\.\.\/(data\/ui|shared\/state)$/ }, (args) => ({ path: args.path, namespace: 'mock-shared' }))
      api.onResolve({ filter: /^\.\/(attachments|channels|chat|gates|session|state)$/ }, (args) => ({ path: args.path, namespace: 'mock-wb' }))
      api.onResolve({ filter: /^@\// }, ({ path: name }) => {
        const base = path.join(root, 'src', name.slice(2))
        return { path: [`${base}.ts`, path.join(base, 'index.ts')].find(fs.existsSync) }
      })
      api.onLoad({ filter: /.*/, namespace: 'mock-shared' }, () => ({
        contents: `
          export const IC_WARN = '';
          export const STEPS = ['审题', '建模', '求解', '动画', '代码', '论文'];
          export const runtime = { curStep: 0 };
          export const state = {};
        `,
        loader: 'js',
      }))
      api.onLoad({ filter: /.*/, namespace: 'mock-wb' }, () => ({
        contents: `
          export function workKey(){ return globalThis.__gateHistTaskId || ''; }
          export function workHostEl(){ return null; }
          export function attachStripRender(){}
          export function animRailBadge(){}
          export function sendInWork(){}
          export function renderSteps(){}
          export function gateInterruptKey(id){
            const s = String(id || '').trim();
            const i = s.indexOf(':');
            return i > 0 ? s.slice(i + 1) : s;
          }
          export function gateReadValues(card){
            const vals = {};
            const nodes = card.querySelectorAll('[data-key]') || [];
            for (const el of nodes) {
              const k = el.getAttribute('data-key');
              if (k) vals[k] = el.value;
            }
            return vals;
          }
        `,
        loader: 'js',
      }))
    },
  }],
})

const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

globalThis.__gateHistTaskId = 'task-1'

function makeCard(gateId, title, value) {
  return {
    getAttribute: (name) => (name === 'data-gate' ? gateId : null),
    querySelector: (sel) => (sel === '.gate-t' ? { textContent: title } : null),
    querySelectorAll: (sel) => {
      if (sel !== '.gate-field') return []
      return [{
        querySelector: (s) => (s === 'span' ? { textContent: '模型选择' } : null),
        querySelectorAll: (s) => (s === '[data-key]'
          ? [{ getAttribute: (a) => (a === 'data-key' ? 'model' : null), tagName: 'INPUT', type: 'text', value }]
          : []),
      }]
    },
  }
}

test('BUG-015：gateHistPush 按归一闸门 ID 去重，同一张闸门重复提交不增加历史计数', () => {
  store.clear()
  globalThis.__gateHistTaskId = 'task-dedup'

  M.gateHistPush(makeCard('reply:call_same_1', '问题二选模', 'M-UNC-002'), '已提交，智能体继续处理…')
  M.gateHistPush(makeCard('call_same_1', '问题二选模', 'M-UNC-002'), '已提交，智能体继续处理…')

  let list = M.gateHistLoad()
  assert.equal(list.length, 1)
  assert.equal(list[0].gateKey, 'call_same_1')

  M.gateHistPush(makeCard('reply:call_next_2', '问题三选模', 'M-OPT-001'), '已提交，智能体继续处理…')
  list = M.gateHistLoad()
  assert.equal(list.length, 2)
})

test('右下角闸门记录渲染在内容未变时不重建 DOM，重绘时保持滑杆滚动位置', () => {
  store.clear()
  globalThis.__gateHistTaskId = 'task-scroll'
  M.gateHistPush(makeCard('reply:call_scroll_1', '问题一选模', 'M-OPT-001'), '已提交')

  const host = globalThis.document.getElementById('rail-gate-hist')
  assert.ok(host)
  host.setAttribute('data-fold', '0')
  M.gateHistRender()

  const listEl = host.querySelector('.gh-list')
  assert.ok(listEl)
  listEl.scrollTop = 180
  dom.resetInnerHtmlWrites()

  // 周期性 railSync 重复调用时，内容未变应直接跳过重绘，保持 DOM 引用与 scrollTop
  M.gateHistRender()
  M.gateHistRender()
  assert.equal(dom.getInnerHtmlWrites(), 0)
  assert.equal(host.querySelector('.gh-list'), listEl)
  assert.equal(host.querySelector('.gh-list').scrollTop, 180)

  // 新增记录触发重绘时，新生成的 .gh-list 继承之前的 scrollTop
  M.gateHistPush(makeCard('reply:call_scroll_2', '问题二选模', 'M-UNC-002'), '已提交')
  assert.equal(dom.getInnerHtmlWrites(), 1)
  const rebuiltList = host.querySelector('.gh-list')
  assert.notEqual(rebuiltList, listEl)
  assert.equal(rebuiltList.scrollTop, 180)

  // 切换到另一条任务时重置滚动位置
  globalThis.__gateHistTaskId = 'task-other'
  M.gateHistPush(makeCard('reply:call_other_1', '另一条任务', 'A'), '已提交')
  assert.equal(host.querySelector('.gh-list').scrollTop, 0)
})

test('planApproval 卡片写入闸门记录时保留计划摘要与拒绝状态', () => {
  store.clear()
  globalThis.__gateHistTaskId = 'task-plan'
  const planCard = {
    hasAttribute: (name) => name === 'data-plan-approval',
    getAttribute: (name) => (name === 'data-gate' ? 'reply:plan_1' : null),
    querySelector: (sel) => {
      if (sel === '.gate-t') return { textContent: '执行计划需要你的确认' }
      if (sel === '.gate-m') return { textContent: '按 S1a 结果推进第一问' }
      return null
    },
    querySelectorAll: () => [],
  }
  M.gateHistPush(planCard, '已拒绝，等待智能体回应')
  const list = M.gateHistLoad()
  assert.equal(list.length, 1)
  assert.equal(list[0].status, 'cancelled')
  assert.deepEqual(list[0].items, [
    { label: '执行计划', value: '按 S1a 结果推进第一问' },
    { label: '审批结果', value: '已拒绝' },
  ])
})
