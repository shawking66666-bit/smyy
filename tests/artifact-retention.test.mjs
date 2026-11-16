import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const bundle = await build({ entryPoints: ['src/utils/analysis/artifact/render.ts'], bundle: true, write: false, format: 'esm', platform: 'node' })
const M = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)
const file = (path, updatedAt = 100) => ({ path, name: path.split('/').at(-1), updatedAt, size: 20 })

test('动画文件以原名落盘，整套离线包出现在动画分类', () => {
  const names = ['01_全局问题分析.html', '02_问题一分析.html', 'animation-offline.zip']
  const files = names.map(name => file(`custom/case/animation/${name}`))
  const shown = M.pickMainFiles(files)
  assert.deepEqual(new Set(shown.map(f => f.dlName)), new Set(names))
  assert.equal(shown.find(f => f.dlName.endsWith('.zip')).label, '整套离线动画')
  assert.ok(shown.every(f => M.categoryOf(f) === 'anim'))
  assert.match(M.wallHTML({ files, loaded: true, loading: false, error: '', filter: 'anim' }),
    /data-dl="01_全局问题分析\.html"/)
})

test('合并目录链确定逻辑位置，不猜测会话前缀；预览仍使用原路径', () => {
  const own = file('custom/case/questions/q01/analysis_v1.0.md')
  const child = { ...file('delegated-session/custom/case/questions/q01/analysis_v1.1.md'), name: 'analysis_v1.1.md · child' }
  const tree = [{ name: 'custom', type: 'dir', children: [{ name: 'case', type: 'dir', children: [
    { name: 'questions', type: 'dir', children: [{ name: 'q01', type: 'dir', children: [own, child].map(f => ({ ...f, type: 'file' })) }] },
  ] }] }]
  const flattened = M.flattenFiles(tree)
  assert.equal(flattened[1].logicalPath, 'custom/case/questions/q01/analysis_v1.1.md')
  assert.deepEqual(M.pickMainFiles(flattened).map(f => f.path), [child.path])
  assert.match(M.wallHTML({ files: flattened, loaded: true, loading: false, error: '' }), /data-path="delegated-session\/custom\/case/)
  assert.equal(M.artifactIdentity(flattened[0]), M.artifactIdentity(flattened[1]))
})

test('全局及逐问分析跨目录副本归并，不合并不同问题或格式', () => {
  const paths = ['custom/case/analysis/analysis_v1.0.md', 'custom/case/analysis_v1.1.md',
    'custom/case/questions/q01/analysis/analysis_v1.0.md', 'custom/case/questions/q01/analysis_v1.1.md',
    'custom/case/questions/q02/analysis_v1.1.md', 'custom/case/questions/q01/analysis_v1.1.docx']
  assert.deepEqual(new Set(M.pickMainFiles(paths.map(p => file(p))).map(f => f.path)), new Set([paths[1], paths[3], paths[4], paths[5]]))
})

test('同一问不同目录仅选主代码，写表模块和公共模块不上屏，run_q04 识别为第四问', () => {
  const paths = ['custom/case/code/q01_model.py', 'custom/case/questions/q01/code/q01_model.py',
    'custom/case/code/q02_model.py', 'custom/case/code/q02_write.py', 'custom/case/code/lib/units.py',
    'custom/case/code/run_q04.py', 'custom/case/code/q04/main.py', 'custom/another/code/q01_model.py']
  const input = paths.map((p, i) => file(p, i + 1))
  for (const files of [input, [...input].reverse()]) {
    const shown = M.pickMainFiles(files)
    assert.deepEqual(new Set(shown.map(f => f.path)), new Set([paths[1], paths[2], paths[5], paths[7]]))
    assert.equal(shown.find(f => f.path === paths[5]).label, '问题四代码')
  }
  assert.equal(M.labelOf(file(paths[5])), '问题四代码')
  assert.deepEqual(M.pickMainFiles([file(paths[4])]), [])
})

test('运行目录结果副本归并，保留不同结果和格式，计数使用最终清单', () => {
  const paths = ['custom/case/results/result1.xlsx', 'custom/case/code/results/result1.xlsx',
    'sub-new/custom/case/results/result1_v2.xlsx', 'custom/case/results/result2.xlsx',
    'custom/case/results/result1.csv', 'custom/case/results/fig1.png']
  const files = paths.map((p, i) => file(p, i + 1))
  const shown = M.pickMainFiles(files)
  assert.deepEqual(new Set(shown.map(f => f.path)), new Set(paths.slice(2)))
  assert.match(M.wallHTML({ files, loaded: true, loading: false, error: '', filter: 'result' }), /4 项/)
  assert.deepEqual(M.pickMainFiles(['custom/case/code/data/result1.xlsx',
    'custom/case/code/data/attachment1.xlsx'].map(p => file(p))), [])
  assert.equal(M.pickMainFiles([file('code/results/result1.xlsx'), file('results/result1.xlsx')]).length, 1)
})

test('五类产物跨子会话替换旧版本，三段版本和状态后缀正确比较', () => {
  const paths = ['analysis/analysis', 'animation/q01_demo', 'code/q01/main', 'results/q01/curve', 'paper/paper']
  const formats = ['md', 'html', 'py', 'png', 'docx']
  const current = paths.map((p, i) => file(`sub-new/custom/root/case/${p}_v1.10.2${i === 4 ? '_SELFTEST' : ''}.${formats[i]}`, 1))
  const old = paths.map((p, i) => file(`sub-old/custom/root/case/${p}_v1.9.9${i === 4 ? '_PARTIAL' : ''}.${formats[i]}`, 999))
  const shown = M.pickMainFiles([...old, ...current])
  assert.deepEqual(shown.map(f => f.path), current.map(f => f.path))
  assert.deepEqual(shown.map(M.categoryOf), Object.keys(M.ARTIFACT_CATEGORIES))
  assert.deepEqual(M.pickMainFiles([...current, ...old]).map(f => f.path), current.map(f => f.path))
})

test('同名更新按时间替换，不合并不同案例、小问、图表、论文框架与格式', () => {
  const paths = ['custom/case/results/q01/chart.png', 'custom/case/results/q01/table.csv',
    'custom/case/results/q02/chart.png', 'custom/another/results/q01/chart.png',
    'custom/case/paper/paper_v2.0.md', 'custom/case/paper/paper_v2.0.docx', 'custom/case/paper/paper_outline_v1.0.md',
    'custom/case/results/conv1.png', 'custom/case/results/conv2.png']
  const current = paths.map(p => file('sub-current/' + p, 200))
  const before = structuredClone(current)
  const shown = M.pickMainFiles([...paths.map(p => file(p)), ...current])
  assert.equal(shown.length, paths.length)
  assert.deepEqual(new Set(shown.map(f => f.path)), new Set(current.map(f => f.path)))
  assert.deepEqual(current, before)
})

test('分析台账指针优先于版本号，入口不被辅助模块或自检代码挤掉', () => {
  const official = { ...file('custom/case/questions/q01/analysis_v1.0.md'), analysisVisibility: 'complete' }
  const others = [file('sub-copy/custom/case/questions/q01/analysis_v9.0.md', 999),
    file('custom/case/code/q01/main_v1.0.py'), file('sub-new/custom/case/code/q01/main_v2.0.py'),
    file('sub-helper/custom/case/code/q01/helper.py', 999), file('custom/case/code/selftest/main.py', 999)]
  const shown = M.pickMainFiles([official, ...others])
  assert.deepEqual(shown.map(f => f.path), [official.path, others[2].path])
})

test('质量、盘点、日志和未知文件不通过空列表兜底；筛选数量来自去重后清单', () => {
  const noise = ['analysis/inventory_v2.0.md', 'analysis/input_digest.md', 'qa/qa_paper.json', 'other.bin',
    'paper/draft_spec.json', 'uploads/chart.png', 'process/scratch.html'].map(p => file('custom/case/' + p))
  assert.deepEqual(M.pickMainFiles(noise), [])
  const files = [...noise, file('custom/case/analysis/analysis_v1.0.md'), file('custom/case/code/q01/main.py')]
  const html = M.wallHTML({ files, loaded: true, loading: false, error: '', filter: 'code' })
  assert.match(html, /data-art-filter="code" aria-pressed="true"/)
  assert.match(html, /2 项/)
  assert.match(html, /data-path="custom\/case\/code\/q01\/main.py"/)
  assert.doesNotMatch(html, /data-path="custom\/case\/analysis/)
  assert.match(html, /过程文件或旧版本/)
})

test('Markdown 筛选展示最新版文件及其真实路径，其他格式仍在全部产物', () => {
  const latest = file('sub-current/custom/case/notes/模型说明_v1.10.markdown', 10)
  const files = [
    file('sub-old/custom/case/notes/模型说明_v1.9.md', 999),
    latest,
    file('custom/case/paper/paper_v2.md'),
    file('custom/case/paper/paper_v2.docx'),
    file('custom/case/paper/paper_v2.pdf'),
    file('custom/case/notes/README.markdown'),
    file('custom/case/qa/结论.md'),
    file('custom/case/uploads/原题.md'),
  ]
  assert.deepEqual(new Set(M.pickMainFiles(files).map(f => f.path)), new Set(files.slice(1, 5).map(f => f.path)))
  const html = M.wallHTML({ files, loaded: true, loading: false, error: '', filter: 'markdown' })
  assert.match(html, /data-art-filter="markdown" aria-pressed="true">Markdown 文件<span>2<\/span>/)
  assert.ok(html.includes(`data-path="${latest.path}"`))
  assert.match(html, /data-path="custom\/case\/paper\/paper_v2.md"/)
  assert.doesNotMatch(html, /v1\.9|\.docx|\.pdf|README|原题|结论/)
})

test('成稿润色版与同版原稿分别展示实际版本号，内部候选稿不上屏', () => {
  const raw = file('artifacts/case/analysis/analysis_v1.0.md');
  const polished = file('sub-polish/artifacts/case/analysis/analysis_v1.0_polished.md');
  const rawPaper = file('artifacts/case/paper/paper_v2.docx');
  const polishedPaper = file('artifacts/case/paper/paper_v2_polished.docx');
  const files = [raw, polished, rawPaper, polishedPaper, file('artifacts/case/polish/polished.md'), file('artifacts/case/paper/draft_v2.md')];
  const shown = M.pickMainFiles(files);
  const byPath = f => shown.find(item => item.path === f.path);
  assert.equal(shown.length, 4);
  assert.equal(byPath(raw).revisionLabel, 'v1.0');
  assert.equal(byPath(polished).revisionLabel, 'v1.0');
  assert.equal(byPath(rawPaper).revisionLabel, '');
  assert.match(byPath(polishedPaper).dlName, /v2.*_polished\.docx$/);
  const html = M.wallHTML({ files, loaded: true, loading: false, error: '' });
  assert.ok(html.includes(polished.path));
  assert.match(html, /class="art-status">v1\.0<\/span>/);
  assert.doesNotMatch(html, /class="art-status">[^<]*(未标注润色|润色版|原稿|当前版)/);
});

test('当前与历史版本保留各自的预览路径，题面指定名可由目录提供版本', () => {
  const old = file('artifacts/case/results/v1/result1.xlsx', 200);
  const current = file('sub-new/artifacts/case/results/v2/result1.xlsx', 100);
  const files = [old, current, file('artifacts/case/results/v2/result2.xlsx')];
  assert.equal(M.pickMainFiles(files).find(item => item.path === current.path).revisionLabel, 'v2');
  const history = M.pickMainFiles(files, true);
  assert.deepEqual(history.map(item => item.path), [old.path]);
  assert.equal(history[0].revisionLabel, 'v1');
  const html = M.wallHTML({ files, loaded: true, loading: false, error: '', filter: 'history' });
  assert.ok(html.includes(old.path));
  assert.ok(!html.includes(current.path));
  assert.match(html, /class="art-status">v1<\/span>/);
  assert.doesNotMatch(html, /class="art-status">历史版本/);
});
