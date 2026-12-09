import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const view = await readFile('src/views/FileEditorView.vue', 'utf8')
const inputs = await readFile('src/data/caseInputs.ts', 'utf8')
const runtime = view.slice(view.indexOf('async function currentCaseInputs('), view.indexOf('async function runConsole('))
const entrySync = view.slice(view.indexOf('let attachmentSyncController:'), view.lastIndexOf('/**', view.indexOf('const caseDataList =')))
const executeRun = view.slice(view.indexOf('async function executeRun('), view.lastIndexOf('/**', view.indexOf('function diagnoseFailure(')))
const bundle = await build({
  stdin: {
    contents: `${inputs}
      export function createLoader({ ApiError, ensureCaseInputs, outsourcedCase, caseDataList, handoff, protoId, fetch, append }) {
        ${runtime}
        return { currentCaseInputs, loadCaseData }
      }
      export function createEntrySync({ protoId, handoff, sandboxWorkspaceApi, append }) {
        ${entrySync}
        return { syncCaseAttachments, pending: () => attachmentSync }
      }
      export function runFile({ JupyterRunner, runner, loadPrevOutput, pythonSnapshot,
          clock = globalThis, onOutput = () => {} }) {
        let execution = 0, lifecycle = 0, snapshotController, lastTerminalOutputAt = 0
        const { setInterval, clearInterval, performance } = clock
        const pythonBusy = {}, runtimeStatus = {}, files = { value: [] }, editingDraft = {}, sandbox = {}
        const currentCaseInputs = async () => []
        const ensureRunner = async () => runner
        const attachmentSync = undefined
        const noop = () => {}
        const loadCaseData = noop, receiveFiles = noop, landOutputs = noop, diagnoseFailure = noop
        const append = (stream, text) => { lastTerminalOutputAt = performance.now(); onOutput(text) }
        const showRunStage = (text) => { runtimeStatus.value = text; append('system', text + '\\n') }
        const stopError = {}
        ${executeRun}
        return executeRun('print(1)', 'main.py', 'session', 0)
      }
    `,
    loader: 'ts',
  },
  write: false,
  format: 'esm',
})
const { createLoader, createEntrySync, runFile } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)

test('run reports how long input preparation is waiting and stops the timer on completion', async () => {
  class JupyterRunner {}
  let now = 0, tick, release, cleared
  const output = []
  const originalRun = runFile({
    JupyterRunner,
    runner: { run: async () => ({ exitCode: 0, elapsedMs: 1, files: [] }) },
    loadPrevOutput: async () => {},
    pythonSnapshot: () => new Promise(resolve => { release = resolve }),
    clock: {
      performance: { now: () => now },
      setInterval: (check, interval) => { assert.equal(interval, 1000); tick = check; return 7 },
      clearInterval: timer => { cleared = timer },
    },
    onOutput: text => output.push(text),
  })
  assert.match(output[0], /正在准备代码与附件/)
  now = 9000; tick()
  assert.equal(output.length, 1)
  now = 10000; tick()
  assert.match(output[1], /已等待 10 秒 · 正在准备代码与附件/)
  now = 11000; tick()
  assert.equal(output.length, 2)
  release([])
  await originalRun
  assert.equal(cleared, 7)
  assert.ok(output.some(line => line?.includes('正在提交运行请求')))
})
test('run sends historical files from the browser only for an engine without server restore', async () => {
  class JupyterRunner {}
  const savedFile = { path: 'output/4/prior.xlsx', content: new Uint8Array([42]) }
  for (const mode of ['jupyter', 'old-jupyter', 'pyodide']) {
    const runner = mode === 'pyodide' ? {} : new JupyterRunner()
    runner.restoresSavedOutputs = mode !== 'old-jupyter'
    let uploads
    let restored = 0
    runner.run = async (code, path, files) => {
      uploads = files.slice()
      return { exitCode: 0, elapsedMs: 1, files: [] }
    }
    await runFile({
      JupyterRunner,
      runner,
      pythonSnapshot: async (_, path, content) => [{ path, content }],
      loadPrevOutput: async (snapshot) => { restored++; snapshot.push(savedFile) },
    })
    const entry = { path: 'main.py', content: 'print(1)' }
    assert.deepEqual(uploads, mode === 'jupyter' ? [entry] : [entry, savedFile])
    assert.equal(restored, mode === 'jupyter' ? 0 : 1)
  }
})

test('entering the sandbox syncs only a case handoff into its case workspace', async () => {
  const handoff = { value: { source: 'case' } }
  const url = '/case-files/p3/attachments/订单明细.bin'
  const calls = []
  const { syncCaseAttachments, pending } = createEntrySync({
    protoId: { value: 'p3' },
    handoff,
    sandboxWorkspaceApi: {
      async syncAttachments(caseId, signal) {
        calls.push({ caseId, signal })
        return { files: [{ url }] }
      },
    },
    append: (channel, message) => assert.fail(`${channel}: ${message}`),
  })
  syncCaseAttachments()
  assert.deepEqual(await pending(), new Set([url]))
  assert.equal(calls[0].caseId, 'p3')
  handoff.value = { source: 'assistant' }
  syncCaseAttachments()
  assert.equal(calls[0].signal.aborted, true)
  assert.equal(calls.length, 1)
  assert.equal(pending(), undefined)
})

test('case execution loads replacement attachment bytes at its original filename', async () => {
  const signal = new AbortController().signal
  const name = '附件1.csv'
  const oldFile = { name, url: '/case-files/p3/attachments/old.bin', size: 3 }
  const freshUrl = '/case-files/p3/attachments/replaced.bin'
  const bytes = new Uint8Array([0xef, 0xbb, 0xbf, 0x31])
  const { currentCaseInputs, loadCaseData } = createLoader({
    protoId: { value: 'p3' },
    handoff: { value: { source: 'case' } },
    caseDataList: { value: [oldFile, { name: '已删除.csv', url: '/deleted', size: 1 }] },
    outsourcedCase: () => ({ attachmentFilesJson: JSON.stringify([oldFile]) }),
    ensureCaseInputs: async (caseId, requestSignal) => {
      assert.equal(caseId, 'p3')
      assert.equal(requestSignal, signal)
      return { attachmentFilesJson: JSON.stringify([{ name, url: freshUrl, size: bytes.length }]) }
    },
    fetch: async (url, options) => {
      assert.equal(url, freshUrl)
      assert.equal(options.signal, signal)
      return new Response(bytes)
    },
    append: (channel, message) => assert.fail(`${channel}: ${message}`),
  })
  const snapshot = [{ path: 'main.py', content: 'open("data/附件1.csv", "rb").read()' }]
  await loadCaseData(snapshot, await currentCaseInputs(signal), signal)
  assert.deepEqual(snapshot.slice(1), [{ path: 'data/附件1.csv', content: bytes }])
})

test('built-in case uses its handoff if the case library returns 404', async () => {
  class ApiError extends Error {
    status = 404
  }
  const files = [{ name: 'input.csv', url: '/input.csv', size: 1 }]
  const { currentCaseInputs } = createLoader({
    ApiError,
    protoId: { value: 'p1' },
    handoff: { value: { source: 'case' } },
    caseDataList: { value: files },
    outsourcedCase: () => null,
    ensureCaseInputs: async () => { throw new ApiError() },
  })
  assert.deepEqual(await currentCaseInputs(new AbortController().signal), files)
})

test('case outside the loaded grid page still resolves its current attachment list', async () => {
  const files = [{ name: 'remote.csv', url: '/case-files/p39/remote.csv', size: 3 }]
  const requested = []
  const { currentCaseInputs } = createLoader({
    protoId: { value: 'p39' },
    handoff: { value: { source: 'assistant' } },
    caseDataList: { value: [] },
    outsourcedCase: () => null,
    ensureCaseInputs: async id => { requested.push(id); return { attachmentFilesJson: JSON.stringify(files) } },
  })
  assert.deepEqual(await currentCaseInputs(new AbortController().signal), [{ ...files[0], origin: 'attachment' }])
  assert.deepEqual(requested, ['p39'])
})
