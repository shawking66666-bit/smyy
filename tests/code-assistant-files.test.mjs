import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const bundle = await build({ entryPoints: ['src/utils/sandbox/locateCodeFiles.ts'], bundle: true, write: false, format: 'esm' })
const { locateCodeFiles } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)

const files = ['case/code/src/run_q01.py', 'case/code/src/q01/model.py', 'case/code/src/q02/model.py']

test('matches project frames and preserves line numbers without mistaking library frames for project code', () => {
  const trace = [
    '  File "/workspace/case/code/src/run_q01.py", line 24, in main',
    '  File "src/q01/model.py", line 42, in fit',
    '  File "/opt/site-packages/model.py", line 57, in fail',
  ].join('\n')
  assert.deepEqual(locateCodeFiles(trace, [...files, 'model.py']), [
    { reference: '/workspace/case/code/src/run_q01.py:24', candidates: [files[0]] },
    { reference: 'src/q01/model.py:42', candidates: [files[1]] },
  ])
})

test('matches explicit filenames, keeps same-name candidates and ignores non-matching names', () => {
  assert.deepEqual(locateCodeFiles('请检查 model.py 和 q02\\model.py，old_model.py 无关', files), [
    { reference: 'model.py', candidates: files.slice(1) },
    { reference: 'q02\\model.py', candidates: [files[2]] },
  ])
})
