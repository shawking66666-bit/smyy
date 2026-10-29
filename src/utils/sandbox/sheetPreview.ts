/**
 * 表格预览解析（2026-10-28）
 *
 * 「本站产物」里点开一个 `.xlsx` 只能下载看，跑完一问最想确认的恰恰是这张表。
 * 加个解析库（xlsx / exceljs）要多 1MB 体积，而运行产物大多是 pandas 写出的
 * 规整小表，用不上合并单元格、样式、公式那些能力。
 *
 * 这里用已有的 jszip 直接读 OOXML：workbook.xml 拿工作表、sharedStrings 拿共享
 * 字符串、styles.xml 拿数字格式（判断是不是日期）。够看，且没有新增依赖。
 *
 * 纯函数 + 只依赖 jszip，单测见 tests/sheet-preview.test.mjs。
 */
import JSZip from 'jszip'

export interface SheetTable {
  name: string
  /** 二维表；空单元格是空串 */
  rows: string[][]
}

export interface SheetPreview {
  sheets: SheetTable[]
  /** 行列被截断了 —— 界面要说清楚「只显示前 N 行」 */
  truncated: boolean
}

export interface SheetPreviewOptions {
  maxRows?: number
  maxCols?: number
  maxSheets?: number
}

const DEFAULTS = { maxRows: 300, maxCols: 40, maxSheets: 3 }

/** Excel 内置的日期/时间格式编号 */
const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, '&')
}

/** 把 `A1` / `BC12` 里的列字母转成 0 基列号 */
export function columnIndex(ref: string): number {
  const letters = /^([A-Z]+)/.exec(ref.toUpperCase())
  if (!letters) return 0
  let index = 0
  for (const ch of letters[1]) index = index * 26 + (ch.charCodeAt(0) - 64)
  return index - 1
}

/**
 * Excel 序列日期 → 可读文本。
 *
 * 序列号 25569 对应 1970-01-01；用 UTC 计算，避免本地时区把 `2024-01-01` 算成前一天。
 *
 * 小于 1 的是**纯时间**：赛题数据里「时段」列存的就是 0.00694 这种小数，套日期
 * 会显示成 `1899-12-30 00:10` —— 那不是用户写在表里的东西，只输出时分即可。
 */
export function excelSerialToText(serial: number): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  let minutes = Math.round((serial % 1) * 24 * 60)
  if (minutes >= 1440) minutes = 0
  if (serial < 1) return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`

  const ms = Math.round((serial - 25569) * 86400 * 1000)
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return String(serial)
  const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`
  if (!minutes) return day
  return `${day} ${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
}

/** 这个格式编号是不是日期/时间 */
function isDateFormat(numFmtId: number, custom: Map<number, string>): boolean {
  if (BUILTIN_DATE_FMTS.has(numFmtId)) return true
  const code = custom.get(numFmtId)
  if (!code) return false
  /* 去掉引号里的字面量（`"年"` 这种），再判断有没有日期占位符。
     只有 [Red] 之类的条件段和 0.00 数字格式不算日期。 */
  const bare = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '')
  return /[ymdhs]/i.test(bare) && !/^[#0.,%\s]+$/.test(bare)
}

interface StylesInfo {
  /** cellXfs 里每个 xf 的 numFmtId，下标就是单元格的 s 属性 */
  xfFmt: number[]
  custom: Map<number, string>
}

function parseStyles(xml: string): StylesInfo {
  const custom = new Map<number, string>()
  for (const match of xml.matchAll(/<numFmt\b[^>]*?numFmtId="(\d+)"[^>]*?formatCode="([^"]*)"/g)) {
    custom.set(Number(match[1]), unescapeXml(match[2]))
  }
  const xfFmt: number[] = []
  const block = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)
  if (block) {
    for (const xf of block[1].matchAll(/<xf\b([^>]*?)(?:\/>|>)/g)) {
      const id = /numFmtId="(\d+)"/.exec(xf[1])
      xfFmt.push(id ? Number(id[1]) : 0)
    }
  }
  return { xfFmt, custom }
}

/** sharedStrings.xml → 字符串数组（富文本的多个 <t> 要拼起来） */
function parseSharedStrings(xml: string): string[] {
  const out: string[] = []
  for (const si of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    let text = ''
    for (const t of si[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) text += t[1]
    out.push(unescapeXml(text))
  }
  return out
}

/** r:id → 工作表文件路径 */
function parseRels(xml: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const rel of xml.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const id = /Id="([^"]+)"/.exec(rel[1])
    const target = /Target="([^"]+)"/.exec(rel[1])
    if (!id || !target) continue
    map.set(id[1], target[1].replace(/^\/?xl\//, '').replace(/^\//, ''))
  }
  return map
}

interface CellRef {
  col: number
  row: number
}

function parseRef(ref: string): CellRef {
  const row = /(\d+)/.exec(ref)
  return { col: columnIndex(ref), row: row ? Number(row[1]) : 0 }
}

/** 单元格原始值 → 显示文本 */
function cellText(raw: string, type: string, styleIndex: number, styles: StylesInfo, shared: string[]): string {
  if (type === 's') {
    const index = Number(raw)
    return Number.isInteger(index) ? (shared[index] ?? '') : ''
  }
  if (type === 'inlineStr' || type === 'str') return unescapeXml(raw)
  if (type === 'b') return raw === '1' ? 'TRUE' : 'FALSE'
  if (type === 'e') return raw
  if (!raw) return ''
  const number = Number(raw)
  if (!Number.isFinite(number)) return unescapeXml(raw)
  const fmt = styles.xfFmt[styleIndex] ?? 0
  if (fmt && isDateFormat(fmt, styles.custom)) return excelSerialToText(number)
  /* 原样返回 <v> 会带出双精度噪声（0.42480000000000001）。Number→String 取最短
     往返表示，正好还原成 Excel 显示的样子。 */
  return String(number)
}

function parseSheet(
  xml: string,
  shared: string[],
  styles: StylesInfo,
  limits: { maxRows: number; maxCols: number },
): { rows: string[][]; truncated: boolean } {
  let truncated = false
  const byRow = new Map<number, string[]>()
  let maxCol = 0
  let maxRow = 0

  /* 空行在 xlsx 里是自闭合的 `<row r="4"/>` —— 不认它就会把后面的行整体前移一格 */
  for (const rowBlock of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rowAttr = /r="(\d+)"/.exec(rowBlock[1])
    const rowIndex = rowAttr ? Number(rowAttr[1]) : maxRow + 1
    const cells: string[] = []
    for (const cell of (rowBlock[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cell[1]
      const inner = cell[2] ?? ''
      const ref = /r="([A-Z]+\d+)"/.exec(attrs)
      const col = ref ? columnIndex(ref[1]) : cells.length
      if (col >= limits.maxCols) {
        truncated = true
        continue
      }
      const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? 'n'
      const styleIndex = Number(/s="(\d+)"/.exec(attrs)?.[1] ?? 0)
      /* 值可能在 <v> 里，也可能在 <is><t> 里（inlineStr） */
      const valueTag = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)
      const inlineTag = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(inner)
      const raw = valueTag ? valueTag[1] : inlineTag ? inlineTag[1].replace(/<[^>]+>/g, '') : ''
      const text = cellText(raw, type, styleIndex, styles, shared)
      while (cells.length < col) cells.push('')
      cells[col] = text
      maxCol = Math.max(maxCol, col + 1)
    }
    if (rowIndex > limits.maxRows) {
      truncated = true
      continue
    }
    maxRow = Math.max(maxRow, rowIndex)
    if (cells.some((value) => value !== '')) byRow.set(rowIndex, cells)
  }

  const rows: string[][] = []
  for (let index = 1; index <= maxRow; index += 1) {
    const cells = byRow.get(index)
    if (!cells) {
      rows.push([])
      continue
    }
    const line = cells.slice(0, maxCol)
    while (line.length < maxCol) line.push('')
    rows.push(line)
  }
  /* 末尾连续空行没意义 */
  while (rows.length && rows[rows.length - 1].every((value) => value === '')) rows.pop()
  return { rows, truncated }
}

/**
 * 读 `.xlsx`。
 *
 * 非 zip / 缺 workbook.xml 时抛错 —— 调用方据此退回「下载查看」，
 * 而不是给一张空表让人以为文件坏了。
 */
export async function readXlsxPreview(bytes: Uint8Array, options: SheetPreviewOptions = {}): Promise<SheetPreview> {
  const limits = {
    maxRows: options.maxRows ?? DEFAULTS.maxRows,
    maxCols: options.maxCols ?? DEFAULTS.maxCols,
    maxSheets: options.maxSheets ?? DEFAULTS.maxSheets,
  }
  const zip = await JSZip.loadAsync(bytes)
  const workbook = await zip.file('xl/workbook.xml')?.async('string')
  if (!workbook) throw new Error('不是有效的 xlsx 文件')

  const relsXml = (await zip.file('xl/_rels/workbook.xml.rels')?.async('string')) ?? ''
  const rels = parseRels(relsXml)
  const stylesXml = (await zip.file('xl/styles.xml')?.async('string')) ?? ''
  const styles = parseStyles(stylesXml)
  const sharedXml = (await zip.file('xl/sharedStrings.xml')?.async('string')) ?? ''
  const shared = parseSharedStrings(sharedXml)

  const sheets: SheetTable[] = []
  let truncated = false
  let index = 0
  for (const sheet of workbook.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const attrs = sheet[1]
    if (/state="hidden"/.test(attrs)) continue
    if (sheets.length >= limits.maxSheets) {
      truncated = true
      break
    }
    const name = /name="([^"]*)"/.exec(attrs)?.[1] ?? `Sheet${index + 1}`
    const rid = /r:id="([^"]+)"/.exec(attrs)?.[1]
    /* 关系表缺失时按常见命名兜底：sheet1.xml、sheet2.xml … */
    const target = (rid ? rels.get(rid) : undefined) ?? `worksheets/sheet${index + 1}.xml`
    const path = target.startsWith('xl/') ? target : `xl/${target}`
    const xml = await zip.file(path)?.async('string')
    index += 1
    if (!xml) continue
    const parsed = parseSheet(xml, shared, styles, limits)
    if (parsed.truncated) truncated = true
    sheets.push({ name: unescapeXml(name), rows: parsed.rows })
  }
  if (!sheets.length) throw new Error('这个 xlsx 里没有可读的工作表')
  return { sheets, truncated }
}

/* ── CSV / TSV ────────────────────────────────────────────────────
   一行一条记录、可能带引号包裹的换行。用状态机而不是 split(',')，
   因为产物里的 csv 常见 `"a,b"` 这种带逗号的字段。 */

export function parseDelimited(text: string, delimiter: string, maxRows = 300): { rows: string[][]; truncated: boolean } {
  const rows: string[][] = []
  let field = ''
  let row: string[] = []
  let quoted = false

  const pushField = () => {
    row.push(field)
    field = ''
  }
  const pushRow = () => {
    pushField()
    rows.push(row)
    row = []
  }

  const source = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"'
          i += 1
        } else quoted = false
      } else field += ch
      continue
    }
    if (ch === '"' && field === '') {
      quoted = true
      continue
    }
    if (ch === delimiter) {
      pushField()
      continue
    }
    if (ch === '\n') {
      pushRow()
      if (rows.length > maxRows) return { rows: rows.slice(0, maxRows), truncated: true }
      continue
    }
    if (ch === '\r') continue
    field += ch
  }
  if (field !== '' || row.length) pushRow()
  const truncated = rows.length > maxRows
  return { rows: truncated ? rows.slice(0, maxRows) : rows, truncated }
}
