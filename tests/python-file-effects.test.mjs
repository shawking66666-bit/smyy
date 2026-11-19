import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const {build}=require(require.resolve('esbuild',{paths:[require.resolve('vite')]}))
const bundle=await build({entryPoints:['src/utils/sandbox/pythonFileEffects.ts'],bundle:true,write:false,format:'esm',platform:'node'})
const {analyzePythonProject}=await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)
const moduleSource=`from pathlib import Path
import pandas as pd
from openpyxl import Workbook
ITEMS = {"red": "alpha.xlsx", "blue": "beta.xlsx"}
def location():
    return Path("output")
def arbitrary_read():
    folder = Path("data")
    return pd.read_csv(folder / "samples.csv")
def arbitrary_emit(key):
    target = location() / ITEMS[key]
    book = Workbook()
    book.save(target)
    return target
if __name__ == "__main__":
    Path("should-not-run.txt").write_text("hello")
`
const names=paths=>[...paths].map(p=>p.split('/').at(-1)).sort()

test('syntax analysis follows arbitrary functions, variables, dictionaries and pathlib without task names',()=>{
 const effects=analyzePythonProject([{path:'services/storage.py',text:moduleSource}]).get('services/storage.py')
 assert.deepEqual(names(effects.reads),['samples.csv'])
 assert.deepEqual(names(effects.writes),['alpha.xlsx','beta.xlsx','should-not-run.txt'])
})
test('cross-file calls specialize arguments and do not execute imported main blocks',()=>{
 const entry={path:'package/job.py',text:'from services import storage as repo\nrepo.arbitrary_read()\nrepo.arbitrary_emit("blue")'}
 const effects=analyzePythonProject([entry,{path:'package/services/storage.py',text:moduleSource}]).get(entry.path)
 assert.deepEqual(names(effects.reads),['samples.csv'])
 assert.deepEqual(names(effects.writes),['beta.xlsx'])
})
test('renaming the module, functions, keys and filenames preserves analysis behavior',()=>{
 const source=moduleSource.replaceAll('arbitrary_emit','fn_823').replaceAll('arbitrary_read','fn_617').replaceAll('blue','chosen').replaceAll('beta.xlsx','renamed.xlsx')
 const entry={path:'other/work.py',text:'from tools import archive as any_name\nany_name.fn_617()\nany_name.fn_823(key="chosen")'}
 const effects=analyzePythonProject([entry,{path:'other/tools/archive.py',text:source}]).get(entry.path)
 assert.deepEqual(names(effects.writes),['renamed.xlsx'])
 assert.deepEqual(names(effects.reads),['samples.csv'])
})
test('relative imports resolve function bindings within their own package',()=>{
 const effects=analyzePythonProject([
  {path:'a/core/worker.py',text:'from .paths import construct as arbitrary\narbitrary("out.txt")'},
  {path:'a/core/paths.py',text:'from pathlib import Path\ndef construct(value):\n    (Path("output") / value).write_text("hi")'},
  {path:'b/core/paths.py',text:'from pathlib import Path\nPath("wrong.txt").write_text("no")'},
 ]).get('a/core/worker.py')
 assert.deepEqual(names(effects.writes),['out.txt'])
})
test('comments, docstrings and an uncalled imported function do not supply caller effects',()=>{
 const effects=analyzePythonProject([
  {path:'job.py',text:'import helper\n# open("fake.csv")\nexample = \'open("example.txt", "w")\'\n'},
  {path:'helper.py',text:'def absent():\n    open("uncalled.txt", "w")'},
 ]).get('job.py')
 assert.equal(effects.writes.size,0)
 assert.equal(effects.reads.size,0)
})
test('dynamic operations and recursion remain unresolved with finite work',()=>{
 const effects=analyzePythonProject([{path:'job.py',text:'from pathlib import Path\ndef loop():\n    return loop()\np = Path(get_runtime_path())\np.write_text("body")\nloop()'}]).get('job.py')
 assert.equal(effects.writes.size,0)
 assert.ok(effects.unresolved.has('Path.write_text'))
 assert.equal(effects.limited,true)
})
test('supplied shared-core fixture identifies indirect operations without special rules',()=>{
 const text=fs.readFileSync('tests/fixtures/python-flow/shared_core.py','utf8')
 const entry={path:'artifacts/run/code/src/run_q01.py',text:'from common import dtf_core as core\ncore.load_params()\ncore.load_contract()\ncore.load_plans()\ncore.write_result("q01", [], {})\ncore.write_validation_report("q01", {})'}
 const effects=analyzePythonProject([entry,{path:'artifacts/run/code/src/common/dtf_core.py',text}]).get(entry.path)
 assert.ok(names(effects.reads).includes('params.json'))
 assert.ok(names(effects.reads).includes('quality_contract.json'))
 assert.ok(names(effects.reads).includes('附件1.xlsx'))
 assert.ok(names(effects.writes).includes('result1.xlsx'))
 assert.ok(names(effects.writes).includes('运行校验报告.json'))
 assert.ok(!names(effects.writes).includes('result2.xlsx'))
})

test('known conditional return paths do not leak the fallback output',()=>{
 const effects=analyzePythonProject([{path:'job.py',text:'from pathlib import Path\ndef pick(kind):\n    if kind == "first":\n        return Path("output") / "selected.txt"\n    return Path("output") / "fallback.txt"\ndef emit(kind):\n    pick(kind).write_text("body")\nemit("first")'}]).get('job.py')
 // Standalone functions are summarized as potential entry points, so isolate the caller from its library.
 const caller=analyzePythonProject([
  {path:'caller.py',text:'from library import emit\nemit("first")'},
  {path:'library.py',text:'from pathlib import Path\ndef pick(kind):\n    if kind == "first":\n        return Path("output") / "selected.txt"\n    return Path("output") / "fallback.txt"\ndef emit(kind):\n    pick(kind).write_text("body")'},
 ]).get('caller.py')
 assert.ok(effects.writes.size>0)
 assert.deepEqual(names(caller.writes),['selected.txt'])
})
test('annotated paths and formatted names use bound function parameters',()=>{
 const effects=analyzePythonProject([
  {path:'caller.py',text:'from library import action\naction("renamed")'},
  {path:'library.py',text:'from pathlib import Path\ndef action(name):\n    target: Path = Path("output") / f"{name}.json"\n    target.write_text("body")'},
 ]).get('caller.py')
 assert.deepEqual(names(effects.writes),['renamed.json'])
})
