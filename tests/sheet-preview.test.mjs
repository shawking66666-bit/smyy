import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const bundle = await build({
  entryPoints: ['src/utils/sandbox/sheetPreview.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
})
const { columnIndex, excelSerialToText, readXlsxPreview, parseDelimited } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
)
const JSZip = require('jszip')

/**
 * 造一个最小可用的 xlsx —— 只用 OOXML 必需的那几个部件，
 * 覆盖共享字符串 / 数字 / 日期格式 / inlineStr / 布尔 / 空单元格。
 */
async function makeXlsx() {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  )
  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>
      <sheet name="调度结果" sheetId="1" r:id="rId1"/>
      <sheet name="隐藏页" sheetId="2" state="hidden" r:id="rId2"/>
      <sheet name="费用" sheetId="3" r:id="rId3"/>
    </sheets></workbook>`,
  )
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0"?><Relationships>
      <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId3" Target="/xl/worksheets/sheet3.xml"/>
    </Relationships>`,
  )
  zip.file(
    'xl/sharedStrings.xml',
    `<?xml version="1.0"?><sst><si><t>时段</t></si><si><r><t>购电</t></r><r><t>量</t></r></si></sst>`,
  )
  /* s=1 → numFmtId 14（内置日期），s=2 → 自定义 yyyy-mm-dd hh:mm */
  zip.file(
    'xl/styles.xml',
    `<?xml version="1.0"?><styleSheet>
      <numFmts><numFmt numFmtId="176" formatCode="yyyy-mm-dd hh:mm"/></numFmts>
      <cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="176"/></cellXfs>
    </styleSheet>`,
  )
  zip.file(
    'xl/worksheets/sheet1.xml',
    `<?xml version="1.0"?><worksheet><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="inlineStr"><is><t>备注</t></is></c></row>
      <row r="2"><c r="A2"><v>1</v></c><c r="B2"><v>1234.5</v></c><c r="C2" t="b"><v>1</v></c></row>
      <row r="3"><c r="A3" s="1"><v>45292</v></c><c r="C3" s="2"><v>45292.5</v></c></row>
      <row r="4"/>
      <row r="5"><c r="A5"><v>7</v></c></row>
    </sheetData></worksheet>`,
  )
  zip.file(
    'xl/worksheets/sheet3.xml',
    `<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>费用</t></is></c></row></sheetData></worksheet>`,
  )
  return zip.generateAsync({ type: 'uint8array' })
}

test('列号换算', () => {
  assert.equal(columnIndex('A1'), 0)
  assert.equal(columnIndex('Z9'), 25)
  assert.equal(columnIndex('AA1'), 26)
  assert.equal(columnIndex('BC12'), 54)
})

test('Excel 日期序列号按 UTC 换算，不因时区差一天', () => {
  assert.equal(excelSerialToText(45292), '2024-01-01')
  assert.equal(excelSerialToText(45292.5), '2024-01-01 12:00')
  assert.equal(excelSerialToText(45322), '2024-01-31')
})

test('小于 1 的序列号是纯时间，不带 1899 那个假日期', () => {
  assert.equal(excelSerialToText(10 / 1440), '00:10')
  assert.equal(excelSerialToText(0.5), '12:00')
  assert.equal(excelSerialToText(1439 / 1440), '23:59')
  assert.equal(excelSerialToText(0), '00:00')
})

test('数值不带双精度噪声', async () => {
  const zip = new JSZip()
  zip.file('xl/workbook.xml', '<?xml version="1.0"?><workbook><sheets><sheet name="S" sheetId="1"/></sheets></workbook>')
  zip.file(
    'xl/worksheets/sheet1.xml',
    '<worksheet><sheetData><row r="1"><c r="A1"><v>0.42480000000000001</v></c><c r="B1"><v>3439.8465999999999</v></c></row></sheetData></worksheet>',
  )
  const preview = await readXlsxPreview(await zip.generateAsync({ type: 'uint8array' }))
  assert.deepEqual(preview.sheets[0].rows[0], ['0.4248', '3439.8466'])
})

test('xlsx：读工作表名、逐格取值、跳过隐藏页、日期按格式渲染', async () => {
  const bytes = await makeXlsx()
  const preview = await readXlsxPreview(bytes)
  assert.deepEqual(preview.sheets.map((s) => s.name), ['调度结果', '费用'])
  assert.equal(preview.truncated, false)

  const rows = preview.sheets[0].rows
  assert.deepEqual(rows[0], ['时段', '购电量', '备注'])
  assert.deepEqual(rows[1], ['1', '1234.5', 'TRUE'])
  /* A 列数字格式 14 → 日期；C 列自定义格式 → 日期+时分 */
  assert.deepEqual(rows[2], ['2024-01-01', '', '2024-01-01 12:00'])
  /* 第 4 行整行空：保留为空行，行号不塌陷 */
  assert.deepEqual(rows[3], [])
  assert.deepEqual(rows[4], ['7', '', ''])
})

test('xlsx：缺 sheet 文件时不会伪造空表', async () => {
  const zip = new JSZip()
  zip.file(
    'xl/workbook.xml',
    '<?xml version="1.0"?><workbook><sheets><sheet name="A" sheetId="1" r:id="rId9"/></sheets></workbook>',
  )
  const bytes = await zip.generateAsync({ type: 'uint8array' })
  await assert.rejects(() => readXlsxPreview(bytes), /没有可读的工作表/)
})

test('xlsx：不是 zip 时明确报错，好让界面退回「下载查看」', async () => {
  await assert.rejects(() => readXlsxPreview(new Uint8Array([1, 2, 3, 4])))
})

test('xlsx：行列上限生效并标记截断', async () => {
  const zip = new JSZip()
  zip.file('xl/workbook.xml', '<?xml version="1.0"?><workbook><sheets><sheet name="S" sheetId="1"/></sheets></workbook>')
  const rows = Array.from({ length: 12 }, (_, r) => {
    const cells = Array.from(
      { length: 5 },
      (_, c) => `<c r="${String.fromCharCode(65 + c)}${r + 1}"><v>${r * 10 + c}</v></c>`,
    ).join('')
    return `<row r="${r + 1}">${cells}</row>`
  }).join('')
  zip.file('xl/worksheets/sheet1.xml', `<worksheet><sheetData>${rows}</sheetData></worksheet>`)
  const bytes = await zip.generateAsync({ type: 'uint8array' })
  const preview = await readXlsxPreview(bytes, { maxRows: 5, maxCols: 3 })
  assert.equal(preview.truncated, true)
  assert.equal(preview.sheets[0].rows.length, 5)
  assert.deepEqual(preview.sheets[0].rows[0], ['0', '1', '2'])
})

test('csv：引号里的逗号与换行不切分，双引号转义', () => {
  const csv = 'a,b,c\n"x,1","y\n2","he said ""hi"""\n,,\n'
  const { rows, truncated } = parseDelimited(csv, ',')
  assert.deepEqual(rows[0], ['a', 'b', 'c'])
  assert.deepEqual(rows[1], ['x,1', 'y\n2', 'he said "hi"'])
  assert.deepEqual(rows[2], ['', '', ''])
  assert.equal(truncated, false)
})

test('csv：BOM 被去掉，空文件不出行', () => {
  assert.deepEqual(parseDelimited('\uFEFFa,b\n', ',').rows, [['a', 'b']])
  assert.deepEqual(parseDelimited('', ',').rows, [])
})

test('tsv 按制表符切分', () => {
  assert.deepEqual(parseDelimited('a\tb\n1\t2\n', '\t').rows, [
    ['a', 'b'],
    ['1', '2'],
  ])
})
