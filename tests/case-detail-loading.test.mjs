import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const motionSource = fs.readFileSync(new URL('../src/utils/siteMotion.ts', import.meta.url), 'utf8')
const motionCode = ts.transpileModule(motionSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const { transitionCaseDetail } = new Function('exports', 'document', motionCode + '; return exports')({}, {
  querySelectorAll: () => [], getElementById: () => null, activeElement: null,
})

function implementation(file, start, end, dependencies) {
  const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8')
  const code = source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)))
  const name = /function (\w+)/.exec(code)[1]
  return new Function(...Object.keys(dependencies), ts.transpile(code.replace('export ', ''), { target: ts.ScriptTarget.ES2022 }) + '; return ' + name)(...Object.values(dependencies))
}

function detailEntry(overrides = {}) {
  const events = []
  const open = implementation('../src/legacy/prototype/core.ts', 'export function openDetail(', 'function renderDetail(', {
    detailGateId: '',
    detailGateHost: null,
    detailGateNavigation: '',
    currentNavigationKey: () => '/p/p12',
    $: () => null,
    recordCaseView: async () => 0,
    setProblemViews() {},
    guardDetail: async () => true,
    ensureCaseDetail: async id => events.push(['load', id]),
    renderDetail: id => events.push(['render', id]),
    transitionCaseDetail,
    toast: message => events.push(['error', message]),
    ...overrides,
  })
  return { open, events }
}

test('详情入口在获取完整案例后才渲染，适用于任意案例编号', async () => {
  const { open, events } = detailEntry()
  for (const id of ['p9', 'p12', 'p14']) await open(id)
  assert.deepEqual(events, ['p9', 'p12', 'p14'].flatMap(id => [['load', id], ['render', id]]))
})

test('案例读取失败时提示原因且不渲染默认题，允许再次打开', async () => {
  let attempts = 0
  const { open, events } = detailEntry({ ensureCaseDetail: async () => { attempts++; throw new Error('HTTP 404') } })
  await open('p12')
  await open('p12')
  assert.equal(attempts, 2)
  assert.deepEqual(events, [['error', '案例内容读取失败：HTTP 404'], ['error', '案例内容读取失败：HTTP 404']])
})

test('访问闸门拒绝时不加载正文也不渲染', async () => {
  const { open, events } = detailEntry({ guardDetail: async () => false })
  await open('p14')
  assert.deepEqual(events, [])
})

test('详情读取中切换页面，迟到的成功和失败都不再改写页面', async () => {
  for (const failed of [false, true]) {
    let key = '/p/p12', finish
    const response = new Promise((resolve, reject) => { finish = () => failed ? reject(Error('HTTP 503')) : resolve() })
    const { open, events } = detailEntry({ currentNavigationKey: () => key, ensureCaseDetail: () => response })
    const pending = open('p12')
    await Promise.resolve()
    key = '/member'
    finish()
    await pending
    assert.deepEqual(events, [])
  }
})

test('离开后回到相同路径，新 DOM 不接收旧详情请求', async () => {
  let host = {}, finish
  const response = new Promise(resolve => { finish = resolve })
  const { open, events } = detailEntry({ $: () => host, ensureCaseDetail: () => response })
  const pending = open('p12')
  await Promise.resolve()
  host = {}
  finish()
  await pending
  assert.deepEqual(events, [])
})

test('同题旧请求尚未完成，重新挂载后的请求仍可正常呈现', async () => {
  let host = {}
  const responses = []
  const { open, events } = detailEntry({
    $: () => host,
    ensureCaseDetail: () => new Promise(resolve => responses.push(resolve)),
  })
  const previous = open('p12')
  await Promise.resolve()
  host = {}
  const current = open('p12')
  await Promise.resolve()
  assert.equal(responses.length, 2)
  responses[0]()
  await previous
  assert.deepEqual(events, [])
  responses[1]()
  await current
  assert.deepEqual(events, [['render', 'p12']])
})

test('无关题目的空板块不回退到微网；已上传文件进入案例渲染分支', () => {
  for (const uploaded of [false, true]) {
    const nodes = Object.fromEntries(['original', 'guide', 'anim', 'code', 'result'].map(key => ['panel-' + key, { innerHTML: '' }]))
    const managed = { protoId: 'p12', status: 'PUBLISHED', ...(uploaded ? { codeFilesJson: '[{"name":"logistics.py","text":"logistics_model"}]' } : {}) }
    const render = implementation('../src/legacy/prototype/detail/index.ts', 'export function renderDetailPanels(', 'export function openMicrogridReplay(', {
      caseDetail: () => managed, outsourcedCaseError: () => '',
      matchingBuiltinCase: () => undefined,
      $: id => nodes[id], esc: String, hl: String, ICON: { code: '' },
      window: {}, CASE_CODE_FILES: [], codeStepMeta: () => '',
      document: { querySelector: () => null }, state: {},
      readCaseAnimationSegments: () => [],
      groupCaseCodeFiles: files => [{ label: '代码', files }],
      renderOriginalPanel: () => ({ html: '', hasFiles: false }),
      wireOriginalPanel() {},
      renderGuideBook: () => '指导书未录入', wireGuideBook() {},
      renderCaseAnimationViewer: () => '', wireCaseAnimationViewer() {},
      renderCaseDataCard: () => '', renderUnifiedResultPanel: () => '成果未录入', wireResultFiles() {},
      renderCodePanel: () => { throw new Error('不应使用微网代码') },
    })
    render({ id: 'p12', title: '城市绿色物流配送调度' })
    assert.match(nodes['panel-code'].innerHTML, uploaded ? /logistics_model/ : /代码尚未录入/)
  }
})
