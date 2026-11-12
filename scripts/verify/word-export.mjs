import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '../..')
const out = path.join(root, '.artifacts/verify/word-export/samples')
fs.mkdirSync(out, { recursive: true })
const bundled = await build({ entryPoints: [path.join(root, 'src/utils/analysis/wordDocument.ts')], bundle: true, platform: 'browser', format: 'esm', write: false })
const { markdownToDocx } = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))
const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ1sAAAAASUVORK5CYII=', 'base64'))
const image = process.argv[3] ? new Uint8Array(fs.readFileSync(process.argv[3])) : png
const fixture = String.raw`# Word 导出功能验证

## 摘要

本文验证文档转换功能。图片、公式和表格均为格式测试，图片中的数据为虚构测试数据，不代表真实建模结果。

关键词：文档导出；公式；图片

## 一、公式与列表

行内公式 $x_i^2$，正文中保留金额 $100。

$$
f(x)=\frac{a+b}{c}+\sqrt{x}\tag{1}
$$

$$
A=\begin{pmatrix}1&2\\3&4\end{pmatrix}
$$

$$
g(x)=\begin{cases}x^2,&x>0\\-x,&x\leq0\end{cases}
$$

1. 第一项
   - 说明一
   - 说明二
2. 第二项

表 1 格式验证

| 符号 | 含义 |
| --- | --- |
| $x_i$ | 测试变量 |
| $a+b$ | 测试表达式 |

![格式测试图片](figures/test.png)

图 1 图片内嵌传输测试
`
fs.writeFileSync(path.join(out, 'feature-fixture.md'), fixture)
fs.writeFileSync(path.join(out, 'feature-fixture.docx'), new Uint8Array(await (await markdownToDocx(fixture, { kind: 'paper', resolveImage: async () => image })).arrayBuffer()))
const sample = process.argv[2]
if (sample) {
  const markdown = fs.readFileSync(sample, 'utf8')
  fs.writeFileSync(path.join(out, 'sem-source-preserved.docx'), new Uint8Array(await (await markdownToDocx(markdown, { kind: 'paper' })).arrayBuffer()))
}
console.log('Generated samples with the real exporter:', out)
