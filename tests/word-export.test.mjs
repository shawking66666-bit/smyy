import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const JSZip = require('jszip')
const root = path.resolve(import.meta.dirname, '..')
const bundle = await build({
  stdin: { contents: `export * from './src/utils/analysis/wordDocument'; export * from './src/utils/analysis/docExport'`, resolveDir: root, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'browser', write: false,
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"test"' },
  plugins: [{ name: 'alias', setup(api) { api.onResolve({ filter: /^@\// }, ({ path: p }) => {
    const file = path.join(root, 'src', p.slice(2))
    return { path: [file + '.ts', path.join(file, 'index.ts')].find(fs.existsSync) }
  }) } }],
})
const M = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const unzip = async blob => JSZip.loadAsync(await blob.arrayBuffer())
const xmlOf = async blob => (await unzip(blob)).file('word/document.xml').async('string')
const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ1sAAAAASUVORK5CYII=', 'base64'))

test('显式数学转换为原生分数/上下标/矩阵，代码及金额不被猜测转换', async () => {
  const xml = await xmlOf(await M.markdownToDocx(String.raw`# 模型

行内 $x_i^2$ 与金额 $100

$$
\frac{a}{b}+\sqrt{x}\tag{1}
$$

$$\begin{pmatrix}a&b\\c&d\end{pmatrix}$$

` + '\n```python\nprice = "$100"\n# 原始代码\n```'))
  assert.match(xml, /<m:f>/)
  assert.match(xml, /<m:sSubSup>/)
  assert.match(xml, /<m:rad>/)
  assert.match(xml, /<m:m>/)
  assert.match(xml, /<m:d>/)
  assert.match(xml, /<m:grow m:val="1"/)
  assert.match(xml, /\(1\)/)
  assert.match(xml, /金额 \$100/)
  assert.match(xml, /price = &quot;\$100&quot;/)
  assert.match(xml, /# 原始代码/)
  assert.doesNotMatch(xml, /\\frac|\\sqrt/)
})

test('原生编号、嵌套缩进、重复表头、单元格内公式和论文分页', async () => {
  const doc = await unzip(await M.markdownToDocx('# 题目\n\n## 摘要\n\n摘要\n\n关键词：模型\n\n## 一、问题重述\n\n3. 第一\n   - 子项\n4. 第二\n\n| 符号 | 值 |\n| --- | --- |\n| $x_i$ | 2 |', { kind: 'paper' }))
  const xml = await doc.file('word/document.xml').async('string')
  const numbering = await doc.file('word/numbering.xml').async('string')
  assert.equal((xml.match(/<w:pageBreakBefore\/>/g) ?? []).length, 1)
  assert.match(xml, /<w:tblHeader\/>/)
  assert.match(xml, /<m:sSub>/)
  assert.equal((xml.match(/<w:numPr>/g) ?? []).length, 3)
  assert.match(numbering, /w:start w:val="3"/)
  assert.match(numbering, /w:left="840"/)
  assert.match(xml, /w:pgSz w:w="11906" w:h="16838"/)
  assert.doesNotMatch(await xmlOf(await M.markdownToDocx('## 摘要\n\n文\n\n## 分析')), /<w:pageBreakBefore/)
})

test('论文版式按用户格式表：小二题目、小四正文、黑体关键词标签、五号参考文献与页脚页码', async () => {
  const doc = await unzip(await M.markdownToDocx('# 题目\n\n**作者：** 张三\n\n**单位：** 某大学\n\n## 摘要\n\n摘要正文\n\n**关键词：** 甲；乙；丙\n\n<!-- toc -->\n\n# 一、问题重述\n\n正文\n\n# 参考文献\n\n[1] 作者. 题名[M]. 北京: 出版社, 2024: 1-2.', { kind: 'paper' }))
  const xml = await doc.file('word/document.xml').async('string')
  const styles = await doc.file('word/styles.xml').async('string')
  assert.match(styles, /w:styleId="Title"[\s\S]*?w:sz w:val="36"/)
  assert.match(styles, /w:styleId="Body"[\s\S]*?w:sz w:val="24"/)
  assert.match(styles, /w:styleId="Heading1"[\s\S]*?w:sz w:val="30"/)
  assert.match(styles, /w:styleId="Heading3"[\s\S]*?w:sz w:val="24"/)
  assert.match(styles, /w:styleId="Reference"[\s\S]*?w:sz w:val="21"/)
  assert.match(xml, /w:pStyle w:val="Author"/)
  assert.match(xml, /w:pStyle w:val="Affiliation"/)
  assert.match(xml, /w:pStyle w:val="Keywords"/)
  assert.match(xml, /w:pStyle w:val="Reference"/)
  assert.match(xml, /w:fldSimple w:instr="TOC \\o &quot;1-2&quot;/)
  const keywordAt = xml.indexOf('关键词：')
  assert.ok(keywordAt > 0)
  assert.match(xml.slice(keywordAt - 300, keywordAt), /eastAsia="黑体"/)
  assert.ok(doc.file('word/footer1.xml'))
  assert.match(await doc.file('word/footer1.xml').async('string'), /PAGE/)
  assert.match(xml, /w:footerReference/)
})

test('SEM 正文中的直立指标名称可带原生下标导出', async () => {
  const xml = await xmlOf(await M.markdownToDocx(String.raw`每点击成本 $\mathrm{CPC}_k$，每注册成本 $\mathrm{CPA}^{W}_u$`))
  assert.match(xml, /<m:sSub>/)
  assert.match(xml, /<m:sSubSup>/)
  assert.match(xml, />CPC<\/m:t>/)
  assert.match(xml, />CPA<\/m:t>/)
  assert.doesNotMatch(xml, /\\mathrm|mpadded/)
})

test('论文目标函数的多字符直立上标保留原生上下标及求和', async () => {
  const xml = await xmlOf(await M.markdownToDocx(String.raw`$$\min\ Z_3^{\mathrm{plan}}=\sum_{d,t} P(t)\,p(d,t)+\varepsilon\sum_{d,t}c(d,t)$$`, { kind: 'paper' }))
  const { DOMParser } = require('@xmldom/xmldom')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const script = doc.getElementsByTagName('m:sSubSup')[0]
  assert.ok(script)
  assert.equal(script.getElementsByTagName('m:e')[0].textContent, 'Z')
  assert.equal(script.getElementsByTagName('m:sub')[0].textContent, '3')
  assert.equal(script.getElementsByTagName('m:sup')[0].textContent, 'plan')
  assert.equal((xml.match(/∑/g) ?? []).length, 2)
  const sums = Array.from(doc.getElementsByTagName('m:nary'))
  assert.equal(sums.length, 2)
  for (const sum of sums) assert.equal(sum.getElementsByTagName('m:sub')[0].textContent, 'd,t')
  assert.doesNotMatch(xml, /mpadded|tml-med-pad|\\mathrm/)
})

test('行内与块级直立上标兼容 Temml 间距类，真实偏移仍报错', async () => {
  for (const formula of [String.raw`x^{\mathrm{plan}}`, String.raw`Z_3^{\mathrm{plan}}`, String.raw`f^{\mathrm{plan}}`, String.raw`x^{\mathrm{a}}`]) {
    for (const delimiter of ['$', '$$']) {
      const xml = await xmlOf(await M.markdownToDocx(delimiter + formula + delimiter))
      assert.match(xml, /<m:s(?:Sup|SubSup)>/)
      assert.doesNotMatch(xml, /mpadded|tml-(sml|med|lrg)-pad/)
    }
  }
  await assert.rejects(M.markdownToDocx(String.raw`$$\raisebox{1em}{x}$$`), /暂不支持带排版偏移的 mpadded/)
})

test('分段函数保留覆盖完整矩阵的单侧大括号', async () => {
  for (const suffix of ['', '+z']) {
    const xml = await xmlOf(await M.markdownToDocx(String.raw`$$\begin{cases}a,&x>0\\b,&x\leq0\end{cases}` + suffix + '$$'))
    assert.match(xml, /<m:begChr m:val="\{"/)
    assert.match(xml, /<m:endChr m:val=""/)
    assert.match(xml, /<m:grow m:val="1"/)
    const { DOMParser } = require('@xmldom/xmldom')
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    const delimiter = doc.getElementsByTagName('m:d')[0]
    assert.equal(delimiter.getElementsByTagName('m:m').length, 1)
    assert.equal(delimiter.getElementsByTagName('m:mr').length, 2)
    if (suffix) {
      assert.doesNotMatch(delimiter.textContent, /z/)
      assert.match(doc.documentElement.textContent, /z/)
    }
  }
})

test('图片按真字节内嵌并去重，重复绘图 ID 唯一，图片描述正确转义', async () => {
  let calls = 0
  const doc = await unzip(await M.markdownToDocx('![图 & 一](figures/a.png)\n\n![重复](figures/a.png)', { resolveImage: async s => { calls++; assert.equal(s, 'figures/a.png'); return png } }))
  assert.equal(calls, 1)
  assert.deepEqual(await doc.file('word/media/image1.png').async('uint8array'), png)
  const xml = await doc.file('word/document.xml').async('string')
  assert.equal((xml.match(/<w:drawing>/g) ?? []).length, 2)
  assert.match(xml, /descr="图 &amp; 一"/)
  assert.match(xml, /wp:docPr id="1"/)
  assert.match(xml, /wp:docPr id="2"/)
  assert.match(await doc.file('word/_rels/document.xml.rels').async('string'), /Target="media\/image1.png"/)
})

test('图片失败、格式不支持及未知公式明确失败', async () => {
  await assert.rejects(M.markdownToDocx('![缺图](missing.png)'), /missing.png/)
  await assert.rejects(M.markdownToDocx('![缺图](missing.png)', { resolveImage: async () => { throw new Error('HTTP 404') } }), /missing.png.*404/)
  await assert.rejects(M.markdownToDocx('![SVG](a.svg)', { resolveImage: async () => new TextEncoder().encode('<svg/>') }), /PNG\/JPEG/)
  await assert.rejects(M.markdownToDocx('$$\\notARealCommand{x}$$'), /公式转换失败/)
  await assert.rejects(M.markdownToDocx('$$\na=b'), /缺少/)
})

test('同来源图片路径保留子会话、中文文件名和合法上级目录', () => {
  const source = 'sub-abc/artifacts/case/paper/paper_v1.0.md'
  assert.equal(M.imageArtifactPath(source, 'figures/%E5%9B%BE1.png'), 'sub-abc/artifacts/case/paper/figures/图1.png')
  assert.equal(M.imageArtifactPath(source, '../results/a.png'), 'sub-abc/artifacts/case/results/a.png')
  assert.equal(M.imageArtifactPath(source, 'artifacts/case/paper/figures/a.png'), 'sub-abc/artifacts/case/paper/figures/a.png')
  assert.throws(() => M.imageArtifactPath(source, '../../../../../other.png'), /越出/)
  assert.throws(() => M.imageArtifactPath(source, 'https://example.com/a.png'), /当前会话/)
})
