/* 在 Node 里跑真实的 Pyodide，验证路径兼容层 + sklearn/lightgbm 是否真的可用。
   用法：node scripts/sandbox/probe-local-paths.mjs [entry.py]
   这不是长期测试，是一次性验证脚本，保留下来方便以后回归。 */
import { readFile, mkdtemp, mkdir, writeFile, cp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadPyodide } from 'pyodide'

const root = fileURLToPath(new URL('../../', import.meta.url))
const runtimeDir = path.join(root, 'public/python')
const shimPath = path.join(root, 'public/python-worker.js')

const source = await readFile(shimPath, 'utf8')
const start = source.indexOf('const LOCALPATH_SHIM = String.raw`') + 'const LOCALPATH_SHIM = String.raw`'.length
const end = source.indexOf('`;', start)
const shim = source.slice(start, end)

/* node 会把 public/python/*.js 当成 ESM（仓库 package.json 是 type: module），
   pyodide.asm.js 里 require + 顶层 await 混用会直接报 ERR_AMBIGUOUS_MODULE_SYNTAX。
   所以复制一份运行时到临时目录，并塞一个 {"type":"commonjs"} 的 package.json。 */
const stage = await mkdtemp(path.join(tmpdir(), 'pyodide-node-'))
await writeFile(path.join(stage, 'package.json'), '{"type":"commonjs"}')
await cp(runtimeDir, path.join(stage, 'python'), { recursive: true })
const py = await loadPyodide({ indexURL: path.join(stage, 'python') })
py.setStderr({ batched: text => process.stdout.write('[stderr] ' + text + '\n') })
py.setStdout({ batched: text => process.stdout.write(text + '\n') })

py.FS.mkdirTree('/workspace/data')
py.FS.mkdirTree('/workspace/output')
py.FS.mkdirTree('/pyshim')
py.FS.chdir('/workspace')
py.runPython("import sys\nsys.path.insert(0, '/pyshim')")
py.FS.writeFile('/pyshim/localpaths.py', shim)
/* 对应 worker 里的 installExtras：openpyxl / et_xmlfile 是纯 Python wheel，解包到 /pyshim */
for (const name of ['openpyxl-3.1.2-py2.py3-none-any.whl', 'et_xmlfile-1.1.0-py3-none-any.whl']) {
  py.FS.writeFile('/pyshim/' + name, new Uint8Array(await readFile(path.join(runtimeDir, name))))
  py.runPython(`import zipfile\nzipfile.ZipFile('/pyshim/${name}').extractall('/pyshim')`)
}

/* 真实案例数据：1.xlsx 就是被改名成 附件1.xlsx 的那一份 */
const dataDir = path.join(root, 'public/cases/p3/result/data')
for (const name of ['1.xlsx', '2.xlsx', '3.xlsx']) {
  py.FS.writeFile('/workspace/data/' + name, new Uint8Array(await readFile(path.join(dataDir, name))))
}

py.runPython('import localpaths')
/* 模拟「用户已选本机目录」：worker 会在每次运行时写这个环境变量，提示语据此改写 */
py.runPython("import os\nos.environ['SMYY_LOCAL_DIR'] = 'C题 微网与外部电网电力调控策略'")

const entry = process.argv[2] ?? path.join(root, 'public/cases/p3/code/p3_case_code_01_v15.py')
const code = (await readFile(entry, 'utf8')).replace(/E:\\\\Desktop\\\\竞赛题目\\\\C题\\\\附件\\\\/g, 'D:\\Desktop\\')
py.FS.writeFile('/workspace/' + path.basename(entry), code)
py.globals.set('__file__', '/workspace/' + path.basename(entry))

console.log('--- loadPackagesFromImports ---')
try {
  await py.loadPackagesFromImports(code, { errorCallback: text => console.log('pkg error:', text) })
  console.log('packages ok')
} catch (error) {
  console.log('packages FAILED:', String(error).slice(0, 300))
}

console.log('--- run entry ---')
const dir = path.posix.dirname('/workspace/' + path.basename(entry))
py.FS.chdir(dir)
try {
  await py.runPythonAsync(`exec(compile(${JSON.stringify(code)}, '/workspace/${path.basename(entry)}', 'exec'))`)
  console.log('RUN OK')
} catch (error) {
  console.log('RUN ERROR:', String(error).slice(0, 600))
}

console.log('--- 产出文件 ---')
const walk = dir => py.FS.readdir(dir).filter(n => n !== '.' && n !== '..').flatMap(name => {
  const full = dir + '/' + name
  return py.FS.isDir(py.FS.stat(full).mode) ? walk(full) : [full]
})
for (const file of walk('/workspace/output')) console.log(file, py.FS.stat(file).size, 'bytes')

console.log('--- sklearn / lightgbm 冒烟 ---')
try {
  await py.loadPackage(['scikit-learn', 'lightgbm'])
  py.runPython(`
import numpy as np
from sklearn.ensemble import RandomForestRegressor
import lightgbm as lgb
X = np.random.rand(60, 3); y = X @ [1.0, 2.0, 3.0]
rf = RandomForestRegressor(n_estimators=5, random_state=0).fit(X, y)
booster = lgb.LGBMRegressor(n_estimators=5, verbose=-1).fit(X, y)
print('sklearn score:', round(rf.score(X, y), 3))
print('lightgbm pred:', round(float(booster.predict(X[:1])[0]), 3))
`)
  console.log('smoke ok')
} catch (error) {
  console.log('smoke FAILED:', String(error).slice(0, 400))
}
await rm(stage, { recursive: true, force: true })
