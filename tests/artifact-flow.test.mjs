import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const bundle = await build({ entryPoints: ['src/utils/sandbox/flowGraph.ts'], bundle: true, write: false, format: 'esm', platform: 'node' })
const { analyzeCode, buildFlow, stripRoot, naturalCompare } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
)

test('嵌套 open 按独立 mode 参数识别，不能把 result 文件名或 encoding 当作模式', () => {
  const source = `
OUT_DIR = os.path.join(HERE, "output")
with open(os.path.join(OUT_DIR, "result.json"), "w", encoding="utf-8") as f:
    json.dump(result, f)
with open(os.path.join(OUT_DIR, "summary.txt"), mode="w", encoding="utf-8") as f:
    f.write("done")
with open("report.csv", encoding="utf-8") as f:
    pass
with open("actual-input.csv", mode="r", encoding="utf-8") as f:
    pass
`
  const analysis = analyzeCode(source)
  assert.deepEqual([...analysis.writes].sort(), ['result.json', 'summary.txt'])
  assert.deepEqual([...analysis.reads].sort(), ['actual-input.csv', 'report.csv'])
})

test('多行 open 支持变量 mode，不分析注释和字符串中的伪调用', () => {
  const analysis = analyzeCode(`
MODE = "wb"
with open(
    os.path.join(BASE, "folder,with,comma", "result.bin"),
    mode=MODE,
) as f:
    pass
# open("fake.csv", "w")
example = 'open("example.csv", "w")'
`)
  assert.deepEqual([...analysis.writes], ['result.bin'])
  assert.deepEqual([...analysis.reads], [])
})

test('示例脚本的数据输入和两个结果正确归类，回收的 output/data 仍属于数据', () => {
  const source = `
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "output")
os.makedirs(OUT_DIR, exist_ok=True)
data_path = os.path.join(os.getcwd(), "data", "sample.csv")
if not os.path.exists(data_path):
    with open(data_path, "w", encoding="utf-8", newline="") as f:
        pass
with open(data_path, "r", encoding="utf-8") as f:
    rows = list(csv.DictReader(f))
with open(os.path.join(OUT_DIR, "result.json"), "w", encoding="utf-8") as f:
    json.dump(result, f)
with open(os.path.join(OUT_DIR, "summary.txt"), "w", encoding="utf-8") as f:
    f.write("done")
`
  const graph = buildFlow([
    { path: 'output/data/sample.csv', size: 40 },
    { path: 'output/result.json', size: 245 },
    { path: 'output/summary.txt', size: 38 },
  ], [{ path: '新建文本文档.py', text: source }])
  assert.equal(graph.steps.length, 1)
  assert.deepEqual(graph.steps[0].inputs.map(f => f.name), ['sample.csv'])
  assert.ok(graph.steps[0].outputs.some(f => f.name === 'result.json'))
  assert.ok(graph.steps[0].outputs.some(f => f.name === 'summary.txt'))
  assert.deepEqual(graph.datasets.map(f => f.name), ['sample.csv'])
  assert.deepEqual(graph.finals.map(f => f.name).sort(), ['result.json', 'summary.txt'])
  assert.equal(graph.steps[0].inputs[0].path, 'output/data/sample.csv')
})

test('后端产物前缀按配置剥离，不改动其余层级', () => {
  assert.equal(stripRoot('artifacts/output/2/result2.xlsx'), 'output/2/result2.xlsx')
  assert.equal(stripRoot('output/2/result2.xlsx'), 'output/2/result2.xlsx')
  assert.equal(stripRoot('custom/root/data/附件1.xlsx', 'custom/root'), 'data/附件1.xlsx')
  assert.equal(stripRoot('./output/1/a.png'), 'output/1/a.png')
})

test('自然序：output/2 在 output/10 之前，4 在 4.3 之前', () => {
  const list = ['output/10', 'output/4.3', 'output/2', 'output/4']
  assert.deepEqual(list.sort(naturalCompare), ['output/2', 'output/4', 'output/4.3', 'output/10'])
})

test('读写在变量间接引用时也能认出来', () => {
  const code = [
    'import pandas as pd',
    'file1 = "output/1/附件1_预处理后.xlsx"',
    'df = pd.read_excel(file1, sheet_name="预处理数据")',
    'CACHE_FILE = "output/3/forecast_cache_full.pkl"',
    'with open(CACHE_FILE, "wb") as f:',
    '    pickle.dump(cache, f)',
    'plt.savefig("output/2/月度购电统计.png", dpi=300)',
    'print("已保存：output/2/月度购电统计.png")',
  ].join('\n')
  const a = analyzeCode(code)
  // 同一段代码既读又写同名文件时按「写」算，避免步骤自环
  assert.deepEqual([...a.reads], ['附件1_预处理后.xlsx'])
  assert.deepEqual([...a.writes].sort(), ['forecast_cache_full.pkl', '月度购电统计.png'].sort())
  // 纯 print 里出现的路径不该被当成写出
  assert.equal(a.writes.size, 2)
})

test('只读不写的缓存文件算输入', () => {
  const code = [
    'CACHE_FILE = "output/3/forecast_cache_full.pkl"',
    'with open(CACHE_FILE, "rb") as f:',
    '    cache = pickle.load(f)',
  ].join('\n')
  const a = analyzeCode(code)
  assert.deepEqual([...a.reads], ['forecast_cache_full.pkl'])
  assert.deepEqual([...a.writes], [])
})

test('f-string 拼出的文件名不参与分析（拼不出真实名字）', () => {
  const a = analyzeCode('fname = f"output/2/图2_{d}_储能充放电.png"\nplt.savefig(fname)')
  assert.deepEqual([...a.writes], [])
})

test('步骤顺序按「谁写谁读」拓扑排序，而不是文件名顺序', () => {
  const files = [
    { path: 'artifacts/data/附件1.xlsx', name: '附件1.xlsx' },
    { path: 'artifacts/output/1/clean.xlsx', name: 'clean.xlsx' },
    { path: 'artifacts/output/2/final.xlsx', name: 'final.xlsx' },
  ]
  const codes = [
    // 故意倒着给：即便数组顺序反了，也应该先清洁后建模
    { path: 'artifacts/model.py', name: 'model.py', text: 'df = pd.read_excel("output/1/clean.xlsx")\ndf.to_excel("output/2/final.xlsx")' },
    { path: 'artifacts/clean.py', name: 'clean.py', text: 'df = pd.read_excel("data/附件1.xlsx")\ndf.to_excel("output/1/clean.xlsx")' },
  ]
  const graph = buildFlow(files, codes)
  assert.equal(graph.byDir, false)
  assert.deepEqual(graph.steps.map((s) => s.title), ['clean', 'model'])
  assert.deepEqual(graph.steps[1].inputs.map((f) => f.name), ['clean.xlsx'])
  assert.deepEqual(graph.datasets.map((f) => f.name), ['附件1.xlsx'])
  assert.deepEqual(graph.finals.map((f) => f.name), ['final.xlsx'])
})

test('引用了但还没生成的文件标成 missing，不当成数据源', () => {
  const files = [{ path: 'artifacts/output/2/final.xlsx', name: 'final.xlsx' }]
  const codes = [{ path: 'artifacts/model.py', name: 'model.py', text: 'pd.read_excel("output/1/clean.xlsx")' }]
  const graph = buildFlow(files, codes)
  assert.equal(graph.steps[0].inputs[0].exists, false)
  assert.equal(graph.steps[0].inputs[0].name, 'clean.xlsx')
  assert.deepEqual(graph.datasets, [])
})

test('没有代码可分析时退化成按 output/ 目录分组', () => {
  const files = [
    { path: 'artifacts/data/附件1.xlsx', name: '附件1.xlsx' },
    { path: 'artifacts/output/2/a.png', name: 'a.png' },
    { path: 'artifacts/output/10/b.png', name: 'b.png' },
  ]
  const graph = buildFlow(files, [])
  assert.equal(graph.byDir, true)
  assert.deepEqual(graph.steps.map((s) => s.title), ['output/2', 'output/10'])
})

/* ── 附件 vs 未生成（2026-10-28）────────────────────────────────────
   案例提交时就上传的原始数据永远不会出现在产物树里。
   以前一律标「未生成」，读者以为流程断在第一步。 */

test('data/ 下读到的原始数据按案例附件算，不标未生成', () => {
  const codes = [
    { path: 'artifacts/q1.py', name: 'q1.py', text: 'df = pd.read_excel("data/附件1.xlsx")\ndf.to_excel("output/1/a.xlsx")' },
  ]
  const graph = buildFlow([], codes, 'artifacts', [], [
    { name: '附件1.xlsx', size: 2048, url: '/case-files/p3/attachments/附件1.xlsx' },
  ])
  const input = graph.steps[0].inputs[0]
  assert.equal(input.state, 'attachment')
  assert.equal(input.url, '/case-files/p3/attachments/附件1.xlsx')
  assert.deepEqual(graph.datasets.map((f) => f.name), ['附件1.xlsx'])
})

test('附件清单没配上时，data/ 前缀仍然按附件算', () => {
  const codes = [{ path: 'artifacts/q1.py', name: 'q1.py', text: 'df = pd.read_excel("data/附件3.xlsx")' }]
  const graph = buildFlow([], codes)
  assert.equal(graph.steps[0].inputs[0].state, 'attachment')
})

test('output/ 下没人写过的才算未生成', () => {
  const codes = [{ path: 'artifacts/q2.py', name: 'q2.py', text: 'df = pd.read_excel("output/1/a.xlsx")' }]
  const graph = buildFlow([], codes)
  const input = graph.steps[0].inputs[0]
  assert.equal(input.state, 'pending')
  assert.equal(input.exists, false)
})

test('裸文件名：附件清单里有就是附件，没有就还是未生成', () => {
  const text = 'df = pd.read_excel("附件X.xlsx")'
  const withList = buildFlow([], [{ path: 'artifacts/a.py', name: 'a.py', text }], 'artifacts', [], [{ name: '附件X.xlsx' }])
  assert.equal(withList.steps[0].inputs[0].state, 'attachment')
  const without = buildFlow([], [{ path: 'artifacts/a.py', name: 'a.py', text }])
  assert.equal(without.steps[0].inputs[0].state, 'pending')
})

test('附件进数据区但不会被算成最终产物', () => {
  const files = [{ path: 'artifacts/output/1/a.xlsx', name: 'a.xlsx' }]
  const codes = [
    { path: 'artifacts/q1.py', name: 'q1.py', text: 'df = pd.read_excel("data/附件1.xlsx")\ndf.to_excel("output/1/a.xlsx")' },
  ]
  const graph = buildFlow(files, codes, 'artifacts', [], [{ name: '附件1.xlsx' }, { name: '附件2.xlsx' }])
  assert.deepEqual(graph.datasets.map((f) => f.name), ['附件1.xlsx', '附件2.xlsx'])
  assert.deepEqual(graph.finals.map((f) => f.name), ['a.xlsx'])
})

test('附件里放了同名参考结果，代码的写出仍然是未生成', () => {
  const codes = [
    { path: 'artifacts/q2.py', name: 'q2.py', text: 'df.to_excel("output/2/result2.xlsx")\nprint("ok")' },
  ]
  const graph = buildFlow([], codes, 'artifacts', [], [
    { name: 'result2.xlsx', url: '/case-files/p3/attachments/result2.xlsx' },
  ])
  assert.equal(graph.steps[0].outputs[0].state, 'pending')
  assert.equal(graph.steps[0].outputs[0].url, undefined)
})

test('读 output/ 下与附件同名的文件，仍然算未生成而不是附件', () => {
  const codes = [{ path: 'artifacts/q3.py', name: 'q3.py', text: 'pd.read_excel("output/2/result2.xlsx")' }]
  const graph = buildFlow([], codes, 'artifacts', [], [
    { name: 'result2.xlsx', url: '/case-files/p3/attachments/result2.xlsx' },
  ])
  assert.equal(graph.steps[0].inputs[0].state, 'pending')
})

test('路径当函数实参传出去（save_result(df, "output/…")）也算写出', () => {
  const codes = [
    {
      path: 'artifacts/q1.py',
      name: 'q1.py',
      text: 'save_result(res, "output/1/result1_自由初始电量.xlsx")\nsave_result(res, "output/1/result1_固定6000.xlsx")',
    },
  ]
  const files = [
    { path: 'output/1/result1_自由初始电量.xlsx', name: 'result1_自由初始电量.xlsx', size: 100 },
    { path: 'output/1/result1_固定6000.xlsx', name: 'result1_固定6000.xlsx', size: 200 },
  ]
  const graph = buildFlow(files, codes, 'artifacts')
  const names = graph.steps[0].outputs.map((f) => f.name)
  assert.equal(names.length, 2)
  assert.ok(names.includes('result1_自由初始电量.xlsx'))
  assert.ok(names.includes('result1_固定6000.xlsx'))
  assert.ok(graph.steps[0].outputs.every((f) => f.state === 'ready'))
  assert.equal(graph.finals.length, 2)
})

test('本站产物有同名文件时，读 output/ 的那一步算已生成（含体积）', () => {
  const codes = [{ path: 'artifacts/q2.py', name: 'q2.py', text: 'xls = pd.ExcelFile("output/2/result2.xlsx")' }]
  const files = [{ path: 'output/2/result2.xlsx', name: 'result2.xlsx', size: 4096 }]
  const graph = buildFlow(files, codes, 'artifacts')
  assert.equal(graph.steps[0].inputs[0].state, 'ready')
  assert.equal(graph.steps[0].inputs[0].exists, true)
  assert.equal(graph.steps[0].inputs[0].size, 4096)
})
