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
    if (uploaded) assert.doesNotMatch(nodes['panel-code'].innerHTML, /<h3>代码<\/h3>/)
  }
})

test('代码卡片默认折叠并在点击标题栏时切换展开状态', () => {
  const nodes = Object.fromEntries(['original', 'guide', 'anim', 'code', 'result'].map(key => ['panel-' + key, { innerHTML: '' }]))
  const managed = { protoId: 'p12', status: 'PUBLISHED', codeFilesJson: '[{"name":"logistics.py","text":"print(1)"}]' }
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
  })
  render({ id: 'p12', title: '城市绿色物流配送调度' })
  const html = nodes['panel-code'].innerHTML
  assert.match(html, /class="card case-code-card"/)
  assert.match(html, /aria-expanded="false"/)
  assert.match(html, /onclick="toggleCaseCode\(this\)"/)
  assert.match(html, /onclick="event\.stopPropagation\(\);copyCaseCode\(this\)"/)
  assert.match(html, /onclick="event\.stopPropagation\(\);openCaseCodeSandbox\(this\)"/)
  assert.match(html, /<div class="case-code-body" hidden>/)

  const toggleCaseCode = implementation('../src/legacy/prototype/detail/index.ts', 'export function toggleCaseCode(', '/* 详情页「代码」面板', {})
  const body = { hidden: true }
  const classes = new Set()
  const attrs = new Map([['aria-expanded', 'false']])
  const card = {
    classList: {
      contains: name => classes.has(name),
      toggle: (name, force) => (force ? classes.add(name) : classes.delete(name)),
    },
    querySelector: sel => (sel === '.case-code-body' ? body : null),
  }
  const head = {
    closest: sel => (sel === '.case-code-card' ? card : null),
    setAttribute: (k, v) => attrs.set(k, v),
  }

  toggleCaseCode(head)
  assert.equal(classes.has('is-open'), true)
  assert.equal(attrs.get('aria-expanded'), 'true')
  assert.equal(body.hidden, false)

  toggleCaseCode(head)
  assert.equal(classes.has('is-open'), false)
  assert.equal(attrs.get('aria-expanded'), 'false')
  assert.equal(body.hidden, true)
})

test('下滑后切换详情导航不再强制滚回页顶，仅在深滚时对齐导航吸顶位置', () => {
  const scrollCalls = []
  const win = {
    scrollY: 120,
    scrollTo: arg => {
      scrollCalls.push(arg)
      if (typeof arg?.top === 'number') win.scrollY = arg.top
    },
  }
  const state = { detailTab: 'guide', detailId: 'p12' }
  const makeClassList = (initial = []) => {
    const set = new Set(initial)
    return {
      contains: name => set.has(name),
      toggle: (name, force) => (force ? set.add(name) : set.delete(name)),
    }
  }
  const tabEls = ['video', 'original', 'guide', 'anim', 'code', 'result'].map(name => ({
    getAttribute: attr => (attr === 'data-tab' ? name : null),
    classList: makeClassList(name === 'guide' ? ['on'] : []),
  }))
  const panels = Object.fromEntries(['video', 'original', 'guide', 'anim', 'code', 'result'].map(name => [
    'panel-' + name,
    { classList: makeClassList(name === 'guide' ? ['on'] : []) },
  ]))
  const dtopEl = { getBoundingClientRect: () => ({ bottom: 286 - win.scrollY }) }
  const tabsEl = { top: '66px' }
  const tabScrollSource = fs.readFileSync(new URL('../src/utils/tabScroll.ts', import.meta.url), 'utf8')
  const tabScrollCode = ts.transpileModule(tabScrollSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const { preserveStickyNavScroll } = new Function('exports', 'window', 'getComputedStyle', tabScrollCode + '; return exports')(
    {},
    win,
    el => el,
  )
  const setDetailTab = implementation('../src/legacy/prototype/detail/index.ts', 'export function setDetailTab(', 'export function toggleCaseCode(', {
    state,
    preserveStickyNavScroll,
    $: id => (id === 'd-tabs' ? { querySelectorAll: () => tabEls } : panels[id]),
    document: {
      querySelector: sel => {
        if (sel === '#view-detail.on .dbody') return {}
        if (sel === '#view-detail .dtop') return dtopEl
        if (sel === '#view-detail .tabs') return tabsEl
        return null
      },
    },
    transitionSiteContent: (_el, update) => update(),
    resetDlvTab() {},
    PROBLEMS: [],
    caseDetail: () => null,
    renderUnifiedResultPanel: () => '',
  })

  win.scrollY = 120
  setDetailTab('code')
  assert.deepEqual(scrollCalls, [])
  assert.equal(win.scrollY, 120)

  win.scrollY = 220
  setDetailTab('anim')
  assert.deepEqual(scrollCalls, [])
  assert.equal(win.scrollY, 220)

  win.scrollY = 1800
  setDetailTab('result')
  assert.deepEqual(scrollCalls, [{ top: 220, behavior: 'instant' }])
  assert.equal(win.scrollY, 220)
})

test('打开详情页时默认加载第一个可见导航页', () => {
  const cases = [
    { hasOriginal: true, hasVideo: true, expected: 'original' },
    { hasOriginal: true, hasVideo: false, expected: 'original' },
    { hasOriginal: false, hasVideo: true, expected: 'video' },
    { hasOriginal: false, hasVideo: false, expected: 'guide' },
  ]
  for (const scenario of cases) {
    const tabButtons = ['original', 'video', 'guide', 'anim', 'code', 'result'].map(name => ({
      hidden: name === 'original' || name === 'video',
      getAttribute: attr => (attr === 'data-tab' ? name : null),
    }))
    const tabBar = {
      querySelector: sel => {
        const match = /data-tab="([^"]+)"/.exec(sel)
        return match ? tabButtons.find(btn => btn.getAttribute('data-tab') === match[1]) || null : null
      },
      querySelectorAll: sel => (sel === '.tab' ? tabButtons : []),
    }
    const nodes = Object.fromEntries(
      ['original', 'video', 'guide', 'anim', 'code', 'result'].map(key => [
        'panel-' + key,
        { innerHTML: '', querySelector: () => null },
      ]),
    )
    const state = { detailTab: 'result', detailId: 'p12' }
    const managed = {
      protoId: 'p12',
      status: 'PUBLISHED',
      videoFile: scenario.hasVideo ? { name: '讲解.mp4', path: 'p12/video/demo.mp4' } : null,
    }
    const render = implementation('../src/legacy/prototype/detail/index.ts', 'export function renderDetailPanels(', 'export function openMicrogridReplay(', {
      caseDetail: () => managed, outsourcedCaseError: () => '',
      matchingBuiltinCase: () => undefined,
      $: id => (id === 'd-tabs' ? tabBar : nodes[id]),
      esc: String, hl: String, ICON: { code: '' },
      window: {}, CASE_CODE_FILES: [], codeStepMeta: () => '',
      document: { querySelector: () => null }, state,
      readCaseAnimationSegments: () => [],
      groupCaseCodeFiles: files => [{ label: '代码', files }],
      renderOriginalPanel: () => ({ html: scenario.hasOriginal ? '<div>原题</div>' : '', hasFiles: scenario.hasOriginal }),
      wireOriginalPanel() {},
      renderCaseVideo: () => '', wireCaseVideo() {},
      renderGuideBook: () => '指导书', wireGuideBook() {},
      renderCaseAnimationViewer: () => '', wireCaseAnimationViewer() {},
      renderCaseDataCard: () => '', renderUnifiedResultPanel: () => '成果', wireResultFiles() {},
    })
    render({ id: 'p12', title: '测试赛题' })
    assert.equal(state.detailTab, scenario.expected)
  }
})

test('首页隐藏的案例通过直链打开详情与切换成果页仍可正常展示', () => {
  const hiddenDetail = {
    protoId: 'p18',
    title: '仅直链可看案例',
    tag: '2026国赛A题',
    category: '国赛',
    year: '2026',
    viewCount: 5,
    visible: false,
  }
  const dom = {
    'd-title': { textContent: '' },
    'd-meta': { innerHTML: '' },
  }
  const state = { detailId: '', detailTab: 'guide' }
  const events = []
  const renderDetail = implementation('../src/legacy/prototype/core.ts', 'function renderDetail(', 'export function openWorkFromDetail(', {
    state,
    runtime: { animFull: false },
    setAnimSet: id => events.push(['anim', id]),
    PROBLEMS: [],
    caseDetail: id => (id === 'p18' ? hiddenDetail : null),
    $: id => dom[id],
    ICON: { guide: '<svg width="16" height="16"></svg>' },
    esc: String,
    mainContestName: value => value,
    fmt: String,
    renderDetailPanels: p => events.push(['panels', p.id, p.title]),
    setDetailTab: tab => events.push(['tab', tab]),
    go: view => events.push(['go', view]),
  })

  renderDetail('p18')
  assert.equal(dom['d-title'].textContent, '仅直链可看案例')
  assert.match(dom['d-meta'].innerHTML, /2026国赛A题/)
  assert.deepEqual(events, [
    ['anim', 'p18'],
    ['panels', 'p18', '仅直链可看案例'],
    ['tab', 'guide'],
    ['go', 'detail'],
  ])

  const resultPanel = {
    innerHTML: '',
    classList: { contains: () => false, toggle() {} },
  }
  const setDetailTab = implementation('../src/legacy/prototype/detail/index.ts', 'export function setDetailTab(', 'export function toggleCaseCode(', {
    state: { detailTab: 'guide', detailId: 'p18' },
    preserveStickyNavScroll() {},
    $: id => (id === 'd-tabs' ? { querySelectorAll: () => [] } : resultPanel),
    document: { querySelector: () => null },
    transitionSiteContent: (_el, update) => update(),
    resetDlvTab() {},
    PROBLEMS: [],
    caseDetail: id => (id === 'p18' ? hiddenDetail : null),
    renderUnifiedResultPanel: (problem, detail) => `${problem.title}:${detail?.protoId}`,
  })
  setDetailTab('result')
  assert.equal(resultPanel.innerHTML, '仅直链可看案例:p18')
})
