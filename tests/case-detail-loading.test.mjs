import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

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
    recordCaseView: async () => 0,
    setProblemViews() {},
    guardDetail: async () => true,
    refreshCaseMaterials: async id => events.push(['load', id]),
    renderDetail: id => events.push(['render', id]),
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
  const { open, events } = detailEntry({ refreshCaseMaterials: async () => { attempts++; throw new Error('HTTP 404') } })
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

test('无关题目的空板块不回退到微网；已上传文件进入案例渲染分支', () => {
  for (const uploaded of [false, true]) {
    const nodes = Object.fromEntries(['guide', 'anim', 'code', 'result'].map(key => ['panel-' + key, { innerHTML: '' }]))
    const managed = { protoId: 'p12', status: 'PUBLISHED', ...(uploaded ? { codeFilesJson: '[{"name":"logistics.py","text":"logistics_model"}]' } : {}) }
    const render = implementation('../src/legacy/prototype/detail/index.ts', 'export function renderDetailPanels(', 'export function openMicrogridReplay(', {
      outsourcedCase: () => managed, outsourcedCaseError: () => '',
      matchingBuiltinCase: () => undefined,
      $: id => nodes[id], esc: String, hl: String, ICON: { code: '' },
      window: {}, CASE_CODE_FILES: [], codeStepMeta: () => '',
      readCaseAnimationSegments: () => [],
      groupCaseCodeFiles: files => [{ label: '代码', files }],
      renderGuideBook: () => '指导书未录入', wireGuideBook() {},
      renderCaseAnimationViewer: () => '', wireCaseAnimationViewer() {},
      renderCaseDataCard: () => '', renderUnifiedResultPanel: () => '成果未录入', wireResultFiles() {},
      renderCodePanel: () => { throw new Error('不应使用微网代码') },
    })
    render({ id: 'p12', title: '城市绿色物流配送调度' })
    assert.match(nodes['panel-code'].innerHTML, uploaded ? /logistics_model/ : /代码尚未录入/)
  }
})
