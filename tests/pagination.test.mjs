import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/utils/pagination.ts', import.meta.url), 'utf8')
const js = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })
const exports = {}
new Function('exports', js)(exports)
const { buildPageTokens, parseJumpPage } = exports

test('总页数不超过 7 页时完整展示全部页码', () => {
  assert.deepEqual(buildPageTokens(1, 1), [1])
  assert.deepEqual(buildPageTokens(3, 7), [1, 2, 3, 4, 5, 6, 7])
})

test('页数较多时按当前页生成带省略号的紧凑页码窗格', () => {
  assert.deepEqual(buildPageTokens(1, 28), [1, 2, 3, 4, 5, 6, 'ellipsis-next', 28])
  assert.deepEqual(buildPageTokens(4, 28), [1, 2, 3, 4, 5, 6, 'ellipsis-next', 28])
  assert.deepEqual(buildPageTokens(10, 28), [1, 'ellipsis-prev', 8, 9, 10, 11, 12, 'ellipsis-next', 28])
  assert.deepEqual(buildPageTokens(26, 28), [1, 'ellipsis-prev', 23, 24, 25, 26, 27, 28])
})

test('页码跳转输入正确解析并钳制到有效范围（0-based）', () => {
  assert.equal(parseJumpPage('1', 28), 0)
  assert.equal(parseJumpPage(' 15 ', 28), 14)
  assert.equal(parseJumpPage('0', 28), 0)
  assert.equal(parseJumpPage('-3', 28), 0)
  assert.equal(parseJumpPage('999', 28), 27)
  assert.equal(parseJumpPage('', 28), null)
  assert.equal(parseJumpPage('abc', 28), null)
})
