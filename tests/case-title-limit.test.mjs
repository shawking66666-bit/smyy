import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

const mocks = {
  '@/data/problemStatement': 'export function builtinProblem() { return null }',
  '@/stores/outsourcedCases': 'export function outsourcedCase() { return null } export function publicCaseTitle() { return "" }',
}

const bundled = await build({
  stdin: {
    contents: `
      export {
        CASE_TITLE_MAX_LENGTH,
        CASE_TITLE_MAX_UNITS,
        caseTitleUnits,
        caseTitleLength,
        isCaseTitleOverLimit,
        caseTitleLimitMessage,
      } from '@/utils/caseTitle';
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  plugins: [
    {
      name: 'alias',
      setup(api) {
        api.onResolve({ filter: /^@\// }, (args) =>
          mocks[args.path]
            ? { path: args.path, namespace: 'mock' }
            : { path: path.join(root, 'src', args.path.slice(2)) + '.ts' },
        )
        api.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ contents: mocks[args.path], loader: 'js' }))
      },
    },
  ],
})

const mod = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))

test('案例名称按 1 个汉字 = 1 字、2 个英文/半角字符 = 1 字折算，上限 20 个汉字', () => {
  assert.equal(mod.CASE_TITLE_MAX_LENGTH, 20)
  assert.equal(mod.CASE_TITLE_MAX_UNITS, 40)

  const twentyHanzi = '一二三四五六七八九十一二三四五六七八九十'
  assert.equal(mod.caseTitleUnits(twentyHanzi), 40)
  assert.equal(mod.caseTitleLength(twentyHanzi), 20)
  assert.equal(mod.isCaseTitleOverLimit(twentyHanzi), false)
  assert.equal(mod.isCaseTitleOverLimit(`  ${twentyHanzi}  `), false)

  const twentyOneHanzi = `${twentyHanzi}一`
  assert.equal(mod.caseTitleUnits(twentyOneHanzi), 42)
  assert.equal(mod.caseTitleLength(twentyOneHanzi), 21)
  assert.equal(mod.isCaseTitleOverLimit(twentyOneHanzi), true)

  const fortyAscii = 'A'.repeat(40)
  assert.equal(mod.caseTitleUnits(fortyAscii), 40)
  assert.equal(mod.caseTitleLength(fortyAscii), 20)
  assert.equal(mod.isCaseTitleOverLimit(fortyAscii), false)

  const fortyOneAscii = 'A'.repeat(41)
  assert.equal(mod.caseTitleUnits(fortyOneAscii), 41)
  assert.equal(mod.caseTitleLength(fortyOneAscii), 20.5)
  assert.equal(mod.isCaseTitleOverLimit(fortyOneAscii), true)

  const mixedOk = '一二三四五六七八九十一二三四五六七八九AB'
  assert.equal(mod.caseTitleUnits(mixedOk), 40)
  assert.equal(mod.isCaseTitleOverLimit(mixedOk), false)

  const mixedOver = '一二三四五六七八九十一二三四五六七八九ABC'
  assert.equal(mod.caseTitleUnits(mixedOver), 41)
  assert.equal(mod.isCaseTitleOverLimit(mixedOver), true)

  const message = mod.caseTitleLimitMessage(mixedOver)
  assert.match(message, /20 个汉字/)
  assert.match(message, /20\.5/)
})

test('CaseManagementView 案例名称无小字提醒、无 maxlength 截断且含超限弹窗', () => {
  const viewSource = fs.readFileSync(path.join(root, 'src', 'views', 'CaseManagementView.vue'), 'utf8')
  const titleFieldMatch = viewSource.match(/<label class="field">\s*<span class="field-label">案例名称<\/span>[\s\S]*?<\/label>/)
  assert.ok(titleFieldMatch, '未找到案例名称表单字段')
  const titleField = titleFieldMatch[0]
  assert.doesNotMatch(titleField, /maxlength/i)
  assert.doesNotMatch(titleField, /<small\b/i)
  assert.match(titleField, /@input="onTitleInput"/)
  assert.match(viewSource, /role="alertdialog"/)
  assert.match(viewSource, /titleLimitModalMessage/)
})
