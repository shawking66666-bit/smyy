import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const motionSource = fs.readFileSync(new URL('../src/utils/siteMotion.ts', import.meta.url), 'utf8')
const motionCode = ts.transpileModule(motionSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const { transitionCaseDetail } = new Function('exports', 'document', motionCode + '; return exports')({}, {
  querySelectorAll: () => [], getElementById: () => null, activeElement: null,
})

test('编辑仅在正文及复现读取成功后打开，任一失败不回填空表单', async () => {
  for (const failure of ['section', 'replay', null]) {
    const dialogOpen = { value: false }, state = { error: { value: '' } }
    const detail = { protoId: 'p1', replayUrl: '/case-files/p1/replay/演示.html', replayFileName: 'p1/replay/演示.html' }
    let filled = null
    const open = implementation('../src/views/CaseManagementView.vue', 'async function openEdit(', 'function checkTitleLimitOnInput(', {
      canOrAdmin: () => true, PERM: { CASE_UPDATE: 'case:update' }, dialogOpen, state,
      ensureCaseSections: async () => { if (failure === 'section') throw Error('分段读取失败'); return detail },
      outsourcedCaseApi: { getReplay: async () => { if (failure === 'replay') throw Error('复现读取失败'); return '<html>真实复现</html>' } },
      resetForm: value => { filled = value },
    })
    await open({ protoId: 'p1' })
    assert.equal(dialogOpen.value, failure === null)
    if (failure) {
      assert.equal(filled, null)
      assert.match(state.error.value, /加载案例详情失败/)
    } else {
      assert.equal(filled.replayHtml, '<html>真实复现</html>')
      assert.equal(filled.replayFileName, 'p1/replay/演示.html')
    }
  }
})

function implementation(file, start, end, dependencies) {
  const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8')
  const code = source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)))
  const name = /function (\w+)/.exec(code)[1]
  return new Function(...Object.keys(dependencies), ts.transpile(code.replace('export ', ''), { target: ts.ScriptTarget.ES2022 }) + '; return ' + name)(...Object.values(dependencies))
}

function detailEntry(overrides = {}) {
  const events = []
  const detailRequestState = { abort: null, timer: null, navigation: '' }
  const open = implementation('../src/legacy/prototype/core.ts', 'export function openDetail(', 'function renderDetail(', {
    detailGateId: '',
    detailGateHost: null,
    detailGateNavigation: '',
    detailRequestState,
    abortPendingDetail() {
      detailRequestState.abort?.abort()
      detailRequestState.abort = null
    },
    watchDetailNavigation() {},
    setTimeout: () => 1,
    clearTimeout() {},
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
  return { open, events, detailRequestState }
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

function detailModule(overrides = {}) {
  const source = fs.readFileSync(new URL('../src/legacy/prototype/detail/index.ts', import.meta.url), 'utf8')
  const start = source.indexOf('let detailContext = null;')
  const end = source.indexOf('let unbindReplaySandbox', start)
  const code = source.slice(start, end).replace(/export\s+(?=function|let)/g, '')
  const deps = {
    transitionSiteContent: (_el, update) => update(),
    document: { querySelector: () => null },
    state: { detailTab: 'guide', detailId: '' },
    $: () => null,
    preserveStickyNavScroll() {},
    runtime: { pyCodeCur: '' },
    toast() {},
    performCaseCodeCopy() {},
    esc: String,
    hl: String,
    ICON: { code: '' },
    caseDetail: () => null,
    ensureCaseSection: undefined,
    PROBLEMS: [],
    resetDlvTab() {},
    renderUnifiedResultPanel: () => '',
    wireResultFiles() {},
    cleanupSupportPreviews() {},
    renderOriginalPanel: () => ({ html: '', hasFiles: false }),
    wireOriginalPanel() {},
    renderCaseVideo: () => '',
    wireCaseVideo() {},
    releaseCaseVideo() {},
    outsourcedCaseError: () => '',
    renderGuideBook: () => '',
    wireGuideBook() {},
    readCaseAnimationSegments: () => [],
    renderCaseAnimationViewer: () => '',
    wireCaseAnimationViewer() {},
    groupCaseCodeFiles: files => [{ label: '代码', files }],
    renderCaseDataCard: () => '',
    window: {},
    ...overrides,
  }
  const transpiled = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  return new Function(...Object.keys(deps), transpiled + '; return { setDetailTab, toggleCaseCode, renderDetailPanels, getCodeFiles: () => CASE_CODE_FILES }')(...Object.values(deps))
}

function makePanelNodes(initialActive = 'guide') {
  const makeClassList = (initial = []) => {
    const set = new Set(initial)
    return {
      contains: name => set.has(name),
      toggle: (name, force) => (force ? set.add(name) : set.delete(name)),
    }
  }
  const nodes = Object.fromEntries(['original', 'video', 'guide', 'anim', 'code', 'result'].map(key => [
    'panel-' + key,
    { innerHTML: '', classList: makeClassList(key === initialActive ? ['on'] : []), querySelector: () => null },
  ]))
  const tabButtons = ['original', 'video', 'guide', 'anim', 'code', 'result'].map(name => ({
    hidden: name === 'original' || name === 'video',
    getAttribute: attr => (attr === 'data-tab' ? name : null),
    classList: makeClassList(name === initialActive ? ['on'] : []),
  }))
  nodes['d-tabs'] = {
    querySelector: sel => {
      const match = /data-tab="([^"]+)"/.exec(sel)
      return match ? tabButtons.find(btn => btn.getAttribute('data-tab') === match[1]) || null : null
    },
    querySelectorAll: sel => (sel === '.tab' || !sel ? tabButtons : []),
  }
  return { nodes, tabButtons }
}

test('无关题目的空板块不回退到微网；已上传文件进入案例渲染分支并按标签页和代码卡片懒加载', () => {
  for (const uploaded of [false, true]) {
    const { nodes } = makePanelNodes('guide')
    const managed = { protoId: 'p12', status: 'PUBLISHED', ...(uploaded ? { codeFilesJson: '[{"name":"logistics.py","text":"logistics_model"}]' } : {}) }
    const { renderDetailPanels, setDetailTab, toggleCaseCode, getCodeFiles } = detailModule({
      caseDetail: () => managed,
      $: id => nodes[id],
      renderGuideBook: () => '实训教程未录入',
      renderUnifiedResultPanel: () => '成果未录入',
      renderCodePanel: () => { throw new Error('不应使用微网代码') },
    })
    renderDetailPanels({ id: 'p12', title: '城市绿色物流配送调度' })
    assert.equal(nodes['panel-guide'].innerHTML, '实训教程未录入')
    assert.equal(nodes['panel-code'].innerHTML, '')
    assert.equal(nodes['panel-anim'].innerHTML, '')
    assert.equal(nodes['panel-result'].innerHTML, '')

    setDetailTab('code')
    if (!uploaded) {
      assert.match(nodes['panel-code'].innerHTML, /代码尚未录入/)
      continue
    }
    assert.doesNotMatch(nodes['panel-code'].innerHTML, /logistics_model/)
    assert.doesNotMatch(nodes['panel-code'].innerHTML, /<h3>代码<\/h3>/)
    assert.equal(getCodeFiles()[0].text, 'logistics_model')

    const body = { hidden: true, dataset: {}, innerHTML: '', getAttribute: attr => (attr === 'data-code-idx' ? '0' : null) }
    const classes = new Set()
    const card = {
      classList: { contains: name => classes.has(name), toggle: (name, force) => (force ? classes.add(name) : classes.delete(name)) },
      querySelector: sel => (sel === '.case-code-body' ? body : null),
    }
    const head = { closest: sel => (sel === '.case-code-card' ? card : null), setAttribute() {} }
    toggleCaseCode(head)
    assert.match(body.innerHTML, /logistics_model/)
    assert.equal(body.hidden, false)
  }
})

test('代码卡片默认折叠并在点击标题栏时懒渲染并切换展开状态', () => {
  const { nodes } = makePanelNodes('guide')
  const managed = { protoId: 'p12', status: 'PUBLISHED', codeFilesJson: '[{"name":"logistics.py","text":"print(1)"}]' }
  const { renderDetailPanels, setDetailTab, toggleCaseCode } = detailModule({
    caseDetail: () => managed,
    $: id => nodes[id],
    renderGuideBook: () => '实训教程未录入',
    renderUnifiedResultPanel: () => '成果未录入',
  })
  renderDetailPanels({ id: 'p12', title: '城市绿色物流配送调度' })
  setDetailTab('code')
  const html = nodes['panel-code'].innerHTML
  assert.match(html, /class="card case-code-card"/)
  assert.match(html, /aria-expanded="false"/)
  assert.match(html, /onclick="toggleCaseCode\(this\)"/)
  assert.match(html, /onclick="event\.stopPropagation\(\);copyCaseCode\(this\)"/)
  assert.match(html, /onclick="event\.stopPropagation\(\);openCaseCodeSandbox\(this\)"/)
  assert.match(html, /<div class="case-code-body" data-code-idx="0" hidden><\/div>/)
  assert.doesNotMatch(html, /print\(1\)/)

  const body = { hidden: true, dataset: {}, innerHTML: '', getAttribute: attr => (attr === 'data-code-idx' ? '0' : null) }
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
  assert.match(body.innerHTML, /logistics\.py/)
  assert.match(body.innerHTML, /print\(1\)/)
  assert.equal(body.dataset.codeRendered, '1')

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
  const { nodes } = makePanelNodes('guide')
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
  const { setDetailTab } = detailModule({
    state,
    preserveStickyNavScroll,
    $: id => nodes[id],
    document: {
      querySelector: sel => {
        if (sel === '#view-detail.on .dbody') return {}
        if (sel === '#view-detail .dtop') return dtopEl
        if (sel === '#view-detail .tabs') return tabsEl
        return null
      },
    },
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

test('打开详情页时只渲染第一个可见导航页，其余板块保持未渲染直到切换', () => {
  const cases = [
    { hasOriginal: true, hasVideo: true, expected: 'original' },
    { hasOriginal: true, hasVideo: false, expected: 'original' },
    { hasOriginal: false, hasVideo: true, expected: 'video' },
    { hasOriginal: false, hasVideo: false, expected: 'guide' },
  ]
  for (const scenario of cases) {
    const { nodes } = makePanelNodes('result')
    const state = { detailTab: 'result', detailId: 'p12' }
    const managed = {
      protoId: 'p12',
      status: 'PUBLISHED',
      originalFilesJson: scenario.hasOriginal ? '[{"name":"q.pdf","url":"/case-files/q.pdf"}]' : '[]',
      videoFile: scenario.hasVideo ? { name: '讲解.mp4', path: 'p12/video/demo.mp4' } : null,
    }
    const { renderDetailPanels } = detailModule({
      $: id => nodes[id],
      state,
      caseDetail: () => managed,
      renderOriginalPanel: () => ({ html: '<div>原题</div>', hasFiles: true }),
      renderCaseVideo: () => '<div>视频</div>',
      renderGuideBook: () => '实训教程',
      renderCaseAnimationViewer: () => '<div>动画</div>',
      renderUnifiedResultPanel: () => '成果',
    })
    renderDetailPanels({ id: 'p12', title: '测试赛题' })
    assert.equal(state.detailTab, scenario.expected)
    for (const tab of ['original', 'video', 'guide', 'anim', 'code', 'result']) {
      if (tab === scenario.expected) assert.ok(nodes['panel-' + tab].innerHTML.length > 0, tab)
      else assert.equal(nodes['panel-' + tab].innerHTML, '', tab)
    }
  }
})

test('首页隐藏的案例通过直链打开详情与切换成果页仍可正常展示并绑定成果文件', () => {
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

  const { nodes } = makePanelNodes('guide')
  let wiredPanel = null
  const { setDetailTab } = detailModule({
    state: { detailTab: 'guide', detailId: 'p18' },
    $: id => nodes[id],
    caseDetail: id => (id === 'p18' ? hiddenDetail : null),
    renderUnifiedResultPanel: (problem, detail) => `${problem.title}:${detail?.protoId}`,
    wireResultFiles: panel => { wiredPanel = panel },
  })
  setDetailTab('result')
  assert.equal(nodes['panel-result'].innerHTML, '仅直链可看案例:p18')
  assert.equal(wiredPanel, nodes['panel-result'])
})

test('分段接口异步到位后使用最新 caseDetail 渲染，且切走后切回仍可补绘', async () => {
  const { nodes } = makePanelNodes('original')
  const state = { detailTab: 'original', detailId: 'p1' }
  let currentDetail = {
    protoId: 'p1',
    status: 'PUBLISHED',
    hasOriginal: true,
    hasResult: true,
    hasGuide: true,
    originalFilesJson: null,
    resultFilesJson: null,
    guideHtml: null,
  }
  const resolvers = new Map()
  const { renderDetailPanels, setDetailTab } = detailModule({
    state,
    $: id => nodes[id],
    caseDetail: id => (id === 'p1' ? currentDetail : null),
    ensureCaseSection: (_id, section) => new Promise(resolve => {
      resolvers.set(section, value => {
        currentDetail = { ...currentDetail, ...value }
        resolve(currentDetail)
      })
    }),
    renderOriginalPanel: (_p, managed) => ({
      html: managed?.originalFilesJson ? `<div>${managed.originalFilesJson}</div>` : '',
      hasFiles: !!managed?.hasOriginal,
    }),
    renderUnifiedResultPanel: (_p, managed) => (
      managed?.resultFilesJson ? `<div>${managed.resultFilesJson}</div>` : '<div class="result-empty">暂无论文初稿</div>'
    ),
    renderGuideBook: (_p, managed, sectionCard) => sectionCard('实训教程', managed?.guideHtml, 'guide'),
  })

  renderDetailPanels({ id: 'p1', title: '药材的烘干问题' })
  assert.equal(nodes['panel-original'].innerHTML, '')
  resolvers.get('original')({ originalFilesJson: '[{"name":"A题.pdf"}]' })
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(nodes['panel-original'].innerHTML, '<div>[{"name":"A题.pdf"}]</div>')

  setDetailTab('guide')
  assert.equal(nodes['panel-guide'].innerHTML, '')
  setDetailTab('result')
  resolvers.get('guide')({ guideHtml: '<p>教程正文</p>' })
  resolvers.get('result')({ resultFilesJson: '[{"name":"main.pdf","category":"paper"}]' })
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(nodes['panel-guide'].innerHTML, '')
  assert.equal(nodes['panel-result'].innerHTML, '<div>[{"name":"main.pdf","category":"paper"}]</div>')

  setDetailTab('guide')
  assert.match(nodes['panel-guide'].innerHTML, /教程正文/)
})
