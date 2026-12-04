import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const sourcePath = new URL('../src/legacy/prototype/caseGridLayout.ts', import.meta.url)

function loadLayout() {
  assert.ok(fs.existsSync(sourcePath), '首页网格布局模块尚未实现')
  const source = fs.readFileSync(sourcePath, 'utf8')
  const compiled = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })
  const exports = {}
  new Function('exports', compiled)(exports)
  return exports
}

test('自动模式按容器宽度排四行且每行最多五列', () => {
  const { computeCaseGridLayout } = loadLayout()
  assert.deepEqual(computeCaseGridLayout(1600, 'auto'), { columns: 5, rows: 4, pageSize: 20, requestedColumns: 5, visibleColumns: 5, gridWidth: 1600 })
  assert.deepEqual(computeCaseGridLayout(1170, 'auto'), { columns: 4, rows: 4, pageSize: 16, requestedColumns: 4, visibleColumns: 4, gridWidth: 1170 })
  assert.deepEqual(computeCaseGridLayout(600, 'auto'), { columns: 2, rows: 4, pageSize: 8, requestedColumns: 2, visibleColumns: 2, gridWidth: 600 })
  assert.deepEqual(computeCaseGridLayout(250, 'auto'), { columns: 1, rows: 4, pageSize: 4, requestedColumns: 1, visibleColumns: 1, gridWidth: 250 })
})

test('手动规格在窄屏仍保持选定列数和每页容量', () => {
  const { computeCaseGridLayout } = loadLayout()
  assert.deepEqual(computeCaseGridLayout(1600, '3x4'), { columns: 3, rows: 4, pageSize: 12, requestedColumns: 3, visibleColumns: 3, gridWidth: 1600 })
  assert.deepEqual(computeCaseGridLayout(1600, '4x4'), { columns: 4, rows: 4, pageSize: 16, requestedColumns: 4, visibleColumns: 4, gridWidth: 1600 })
  assert.deepEqual(computeCaseGridLayout(600, '5x4'), { columns: 5, rows: 4, pageSize: 20, requestedColumns: 5, visibleColumns: 2, gridWidth: 1524 })
  assert.deepEqual(computeCaseGridLayout(1170, '5x4'), { columns: 5, rows: 4, pageSize: 20, requestedColumns: 5, visibleColumns: 4, gridWidth: 1466.5 })
  assert.deepEqual(computeCaseGridLayout(250, '3x4'), { columns: 3, rows: 4, pageSize: 12, requestedColumns: 3, visibleColumns: 1, gridWidth: 782 })
  assert.deepEqual(computeCaseGridLayout(1600, '5x4'), { columns: 5, rows: 4, pageSize: 20, requestedColumns: 5, visibleColumns: 5, gridWidth: 1600 })
})

test('切换网格布局保留页码，超出新总页数时落到最后一页', () => {
  const { clampCasePage } = loadLayout()
  assert.equal(clampCasePage(2, 51, 20), 2)
  assert.equal(clampCasePage(5, 51, 20), 3)
  assert.equal(clampCasePage(2, 10, 20), 1)
  assert.equal(clampCasePage(4, 0, 20), 1)
})

test('仅恢复有效手动规格，切回自动会清除本机偏好', () => {
  const { CASE_LAYOUT_STORAGE_KEY, readCaseLayoutPreference, saveCaseLayoutPreference } = loadLayout()
  const values = new Map()
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  }
  assert.equal(readCaseLayoutPreference(storage), 'auto')
  saveCaseLayoutPreference('5x4', storage)
  assert.equal(values.get(CASE_LAYOUT_STORAGE_KEY), '5x4')
  assert.equal(readCaseLayoutPreference(storage), '5x4')
  values.set(CASE_LAYOUT_STORAGE_KEY, '4x5')
  assert.equal(readCaseLayoutPreference(storage), 'auto')
  values.set(CASE_LAYOUT_STORAGE_KEY, '100x100')
  assert.equal(readCaseLayoutPreference(storage), 'auto')
  saveCaseLayoutPreference('auto', storage)
  assert.equal(values.has(CASE_LAYOUT_STORAGE_KEY), false)
  const blocked = { getItem() { throw Error('blocked') }, setItem() { throw Error('blocked') }, removeItem() { throw Error('blocked') } }
  assert.equal(readCaseLayoutPreference(blocked), 'auto')
  assert.doesNotThrow(() => saveCaseLayoutPreference('3x4', blocked))
})
