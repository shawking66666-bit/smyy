import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const bundle = await build({ entryPoints: ['src/utils/solutionCodePresentation.ts'], bundle: true, write: false, format: 'esm', platform: 'node' })
const { solutionCodeLabel, solutionCodeDisplayName } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)
const file = path => ({ name: path.split('/').at(-1), path, type: 'file' })

test('Sandbox entries share artifact labels across questions and child sessions', () => {
  for (const [n, cn] of [[1, '一'], [2, '二'], [3, '三'], [4, '四']]) {
    const entry = file(`sub-owner/artifacts/20261112_D_k7m2q4/code/src/run_q0${n}_solve.py`)
    assert.equal(solutionCodeDisplayName(entry), `问题${cn}代码`)
    assert.equal(solutionCodeDisplayName(entry), solutionCodeLabel(entry))
  }
})
test('Explicit selected label is retained and helper filenames stay recognizable', () => {
  const entry = file('artifacts/case/code/src/run_q01_conflict_detect.py')
  assert.equal(solutionCodeDisplayName(entry, entry.path, '时频冲突检测'), '时频冲突检测')
  assert.equal(solutionCodeDisplayName(entry, 'other.py', '其他代码'), '问题一代码')
  assert.equal(solutionCodeDisplayName(file('artifacts/case/code/src/common/dtf_core.py')), 'dtf_core.py')
})
