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
const bundle = await build({
  stdin: {
    contents: `${inputs}
      export function createLoader({ ApiError, outsourcedCaseApi, outsourcedCase, caseDataList, handoff, protoId, fetch, append }) {
        ${runtime}
        return { currentCaseInputs, loadCaseData }
      }
      export function createEntrySync({ protoId, handoff, sandboxWorkspaceApi, append }) {
        ${entrySync}
        return { syncCaseAttachments, pending: () => attachmentSync }
      }
    `,
    loader: 'ts',
  },
  write: false,
  format: 'esm',
})
const { createLoader, createEntrySync } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)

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
    outsourcedCaseApi: {
      get: async (caseId, requestSignal) => {
        assert.equal(caseId, 'p3')
        assert.equal(requestSignal, signal)
        return { attachmentFilesJson: JSON.stringify([{ name, url: freshUrl, size: bytes.length }]) }
      },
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
    outsourcedCaseApi: { get: async () => { throw new ApiError() } },
  })
  assert.deepEqual(await currentCaseInputs(new AbortController().signal), files)
})
