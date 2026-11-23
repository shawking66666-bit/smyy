import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const bundle = await build({ entryPoints: ['src/engine/pythonWorkspace.ts'], bundle: true, write: false, format: 'esm', platform: 'node' })
const { flattenArtifacts, workspacePath, pythonSnapshot, solutionArtifacts } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)
const file = (path, updatedAt = 0) => ({ name: path.split('/').at(-1), path, type: 'file', updatedAt })
test('Python workspace preserves backend paths and rejects traversal', () => {
  assert.equal(workspacePath('generated/q01/solve.py'), 'generated/q01/solve.py')
  for (const path of ['../x.py', '/x.py', 'a/../x.py', 'C:\\x.py', 'a//x.py', 'a/./x.py']) assert.throws(() => workspacePath(path))
})
test('Nested Python modules are included with editor contents replacing the entry', async () => {
  const tree = [{ name: 'src', path: 'custom/src', type: 'dir', children: [
    { name: 'main.py', path: 'custom/src/main.py', type: 'file' },
    { name: 'helper.py', path: 'custom/src/helper.py', type: 'file' },
  ] }, { name: 'data.csv', path: 'custom/data.csv', type: 'file' }]
  assert.equal(flattenArtifacts(tree).length, 3)
  const reads = []
  const result = await pythonSnapshot(tree, 'custom/src/main.py', 'print("edited")', async node => { reads.push(node.path); return node.path.endsWith('.py') ? 'import numpy' : 'a,b\n1,2' })
  assert.equal(result[0].content, 'print("edited")')
  assert.deepEqual(reads, ['custom/src/helper.py'])
})
test('Shared data module and contracts travel with their question entry from the same package', async () => {
  const root = 'sub-owner/artifacts/current-case/code/'
  const entry = `${root}src/run_q01_水量计算.py`
  const shared = `${root}src/code1_data_prep.py`
  const quality = `${root}quality_contract.json`
  const tree = [entry, shared, quality,
    'artifacts/other-case/code/src/code1_data_prep.py',
    'artifacts/other-case/code/quality_contract.json'].map(path => file(path))
  const snapshot = await pythonSnapshot(tree, entry, 'from code1_data_prep import load_problem_data', async node => node.path)
  assert.deepEqual(snapshot, [
    { path: entry, content: 'from code1_data_prep import load_problem_data' },
    { path: shared, content: shared },
    { path: quality, content: quality },
  ])
})
test('Source read failures and size limits stop execution rather than silently dropping dependencies', async () => {
  const node = file('helper.py')
  await assert.rejects(pythonSnapshot([node], 'main.py', 'print(1)', async () => { throw new Error('HTTP 401') }), /401/)
  await assert.rejects(pythonSnapshot([{ ...node, size: 21 * 1024 * 1024 }], 'main.py', 'print(1)', async () => ''), /20 MB/)
})
test('Session artifacts and code copies do not consume the Python import budget', async () => {
  const root = 'custom-artifacts/user-case/code'
  const entry = `${root}/src/q01_model.py`
  const modules = [`${root}/src/common/__init__.py`, `${root}/src/common/validate.py`, `${root}/main.py`]
  const tree = [
    file(entry), ...modules.map(path => file(path)),
    file(`sub-other/${entry}`, 100),
    file(`custom-artifacts/user-case/source/code/src/q01_model.py`),
    file(`${root}/selftest/run_q01_selftest.py`),
    file(`${root}/src/test_model.py`),
    file(`custom-artifacts/user-case/animation/render.py`),
    file(`custom-artifacts/another-case/code/src/solve.py`),
    ...Array.from({ length: 260 }, (_, i) => file(`custom-artifacts/user-case/results/item-${i}.json`)),
  ]
  const reads = []
  const snapshot = await pythonSnapshot(tree, entry, 'editor contents', async node => {
    reads.push(node.path)
    return 'source'
  })
  assert.deepEqual(reads, modules)
  assert.deepEqual(snapshot, [{ path: entry, content: 'editor contents' }, ...modules.map(path => ({ path, content: 'source' }))])
  const list = solutionArtifacts(tree).map(node => node.path)
  assert.deepEqual(list, [entry, ...modules, 'custom-artifacts/another-case/code/src/solve.py'])
  assert.equal(solutionArtifacts(tree, `sub-other/${entry}`)[0].path, `sub-other/${entry}`)
})

test('Explicit child-session entry uses the helper from the same package', async () => {
  const root = 'sub-owner/artifacts/case/code/q01_m01_a01'
  const entry = `${root}/main.py`
  const helper = `${root}/src/helper.py`
  const snapshot = await pythonSnapshot([file(entry), file(helper), file(helper.replace('sub-owner/', ''))], entry, 'entry', async node => node.path)
  assert.deepEqual(snapshot, [{ path: entry, content: 'entry' }, { path: helper, content: helper }])
})

test('Legacy and descriptive question scripts load their own package configuration', async () => {
  for (const [root, script] of [
    ['sub-owner/artifacts/case/code/', 'run_q01.py'],
    ['', 'run_q01_样例计算.py'],
  ]) {
    const entry = `${root}src/${script}`
    const config = [`${root}quality_contract.json`, `${root}config/params.json`]
    const tree = [entry, ...config, `${root}expected_outputs.json`,
      'artifacts/other/code/quality_contract.json', 'artifacts/other/code/config/params.json'].map(path => file(path))
    const snapshot = await pythonSnapshot(tree, entry, 'entry', async node => node.path)
    assert.deepEqual(snapshot.map(item => item.path), [entry, ...config])
  }
})
