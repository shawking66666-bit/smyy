/**
 * 团队成员批量导入模板生成（.xlsx）。
 *
 * 与认证平台 `GET /api/users/importConfig` 的字段一一对应：
 * 用户名* / 手机号* / 邮箱* / 密码* / 别名。列顺序必须与
 * `MemberTeamView.vue` 的 `parseImportRows` 表头识别保持一致。
 *
 * 用 jszip 手写最小 OOXML：项目里 xlsx 解析（sheetPreview）也是这么做的，
 * 不额外引入 xlsx / exceljs（省 ~1MB 体积）。模板只需「能被 Excel 正常打开 + 表头可读」，
 * 用 inlineStr 写字符串、不写 sharedStrings 与样式，兼容性足够。
 */
import JSZip from 'jszip'

/** 表头（带必填星号，与认证平台导入配置一致） */
const HEADERS = ['用户名*', '手机号*', '邮箱*', '密码*', '别名']

/** 示例行：导入前删除，仅用于说明格式 */
const SAMPLE_ROWS = [
  ['20230001', '13900000001', 's20230001@example.com', 'Abcd1234!', '张三'],
  ['20230002', '13900000002', 's20230002@example.com', 'Abcd1234!', '李四'],
]

/** XML 文本转义（模板内容固定，这里只防御性处理） */
function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 0 基列号 → Excel 列字母（0→A, 26→AA） */
function colName(index: number): string {
  let n = index + 1
  let out = ''
  while (n > 0) {
    const r = (n - 1) % 26
    out = String.fromCharCode(65 + r) + out
    n = Math.floor((n - 1) / 26)
  }
  return out
}

/** 一行单元格 XML（inlineStr，避免 sharedStrings 依赖） */
function rowXml(rowIndex: number, values: string[], bold: boolean): string {
  const cells = values
    .map((v, c) => {
      const ref = `${colName(c)}${rowIndex}`
      const style = bold ? ' s="1"' : ''
      return `<c r="${ref}" t="inlineStr"${style}><is><t>${esc(v)}</t></is></c>`
    })
    .join('')
  return `<row r="${rowIndex}">${cells}</row>`
}

/**
 * 生成并下载团队批量导入模板。
 *
 * @param fileName 下载文件名，默认「团队成员批量导入模板.xlsx」
 */
export async function downloadMemberImportTemplate(
  fileName = '团队成员批量导入模板.xlsx',
): Promise<void> {
  const zip = new JSZip()

  const sheetRows = [
    rowXml(1, HEADERS, true),
    ...SAMPLE_ROWS.map((r, i) => rowXml(i + 2, r, false)),
  ].join('')

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<cols>
<col min="1" max="1" width="16" customWidth="1"/>
<col min="2" max="2" width="16" customWidth="1"/>
<col min="3" max="3" width="30" customWidth="1"/>
<col min="4" max="4" width="16" customWidth="1"/>
<col min="5" max="5" width="14" customWidth="1"/>
</cols>
<sheetData>${sheetRows}</sheetData>
</worksheet>`

  // 表头加粗：只有 styles.xml 定义 cellXfs[1] 才生效
  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2">
<font><sz val="11"/><name val="宋体"/></font>
<font><b/><sz val="11"/><name val="宋体"/></font>
</fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
</styleSheet>`

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="成员名单" sheetId="1" r:id="rId1"/></sheets>
</workbook>`

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

  zip.file('[Content_Types].xml', contentTypes)
  zip.folder('_rels')?.file('.rels', rootRels)
  const xl = zip.folder('xl')
  xl?.file('workbook.xml', workbookXml)
  xl?.file('styles.xml', stylesXml)
  xl?.folder('_rels')?.file('workbook.xml.rels', workbookRels)
  xl?.folder('worksheets')?.file('sheet1.xml', sheetXml)

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })

  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}
