import JSZip from 'jszip'
import { documentMarkdown as md } from './documentMarkdown'
import type Token from 'markdown-it/lib/token.mjs'
import temml from 'temml'
import { mml2omml } from 'mathml2omml'
import { DOMParser, XMLSerializer, type Node as XmlNode } from '@xmldom/xmldom'

export interface WordOptions {
  kind?: 'analysis' | 'paper'
  resolveImage?: (source: string) => Promise<Uint8Array>
}


const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const p = (body: string, style = 'Body', extra = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${body}</w:p>`
const r = (text: string, properties = '') => `<w:r><w:rPr>${properties}</w:rPr><w:t xml:space="preserve">${esc(text)}</w:t></w:r>`
const MATH_TAGS = new Set('math semantics mrow mi mn mo ms mtext mspace mstyle mfrac msqrt mroot msub msup msubsup munder mover munderover mtable mtr mtd mmultiscripts mprescripts none menclose'.split(' '))

function equation(source: string, displayMode = false): string {
  try {
    const mathml = wordMathml(temml.renderToString(source, { throwOnError: true, displayMode, xml: true, annotate: false }))
    return sizedDelimiters(mml2omml(mathml))
  } catch (error) {
    throw new Error(`公式转换失败「${source.slice(0, 90)}」：${error instanceof Error ? error.message : String(error)}`)
  }
}

function wordMathml(mathml: string): string {
  const doc = new DOMParser().parseFromString(mathml, 'application/xml')
  for (const padded of Array.from(doc.getElementsByTagName('mpadded'))) {
    // Temml wraps upright scripted names such as CPC_k in zero-offset padding; mathml2omml has no mpadded handler.
    if (padded.attributes.length !== 1 || padded.getAttribute('lspace') !== '0') throw new Error('暂不支持带排版偏移的 mpadded')
    const row = doc.createElementNS(padded.namespaceURI, 'mrow')
    while (padded.firstChild) row.appendChild(padded.firstChild)
    padded.parentNode!.replaceChild(row, padded)
  }
  // The converter otherwise warns and flattens unknown MathML nodes, which can change the formula.
  for (const element of Array.from(doc.getElementsByTagName('*'))) {
    if (!MATH_TAGS.has(element.tagName)) throw new Error(`暂不支持 ${element.tagName}`)
  }
  return new XMLSerializer().serializeToString(doc.documentElement!)
}

function sizedDelimiters(omml: string): string {
  const doc = new DOMParser().parseFromString(omml, 'application/xml')
  const ns = 'http://schemas.openxmlformats.org/officeDocument/2006/math'
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}', '|': '|', '‖': '‖' }
  const wrap = (opening: XmlNode, closing: XmlNode | null, endChar: string) => {
    const parent = opening.parentNode!
    const delimiter = doc.createElementNS(ns, 'm:d')
    const properties = doc.createElementNS(ns, 'm:dPr')
    for (const [name, value] of [['begChr', opening.textContent ?? ''], ['endChr', endChar], ['grow', '1']]) {
      const element = doc.createElementNS(ns, 'm:' + name)
      element.setAttributeNS(ns, 'm:val', value)
      properties.appendChild(element)
    }
    delimiter.appendChild(properties)
    const expression = doc.createElementNS(ns, 'm:e')
    delimiter.appendChild(expression)
    parent.insertBefore(delimiter, opening)
    let current = opening.nextSibling
    while (current && current !== closing) {
      const next = current.nextSibling
      expression.appendChild(current)
      current = next
    }
    parent.removeChild(opening)
    if (closing) parent.removeChild(closing)
  }
  const visit = (parent: XmlNode) => {
    const children = Array.from(parent.childNodes)
    children.forEach(visit)
    const stack: { node: XmlNode; char: string }[] = []
    for (const child of children) {
      const char = child.nodeName === 'm:r' ? child.textContent ?? '' : ''
      const opening = stack.at(-1)
      if (opening && pairs[opening.char] === char) {
        stack.pop()
        wrap(opening.node, child, char)
      } else if (pairs[char]) stack.push({ node: child, char })
    }
    for (const opening of stack) {
      const matrix = opening.node.nextSibling
      if (opening.char === '{' && matrix?.nodeName === 'm:m' && !matrix.nextSibling) wrap(opening.node, null, '')
    }
  }
  visit(doc.documentElement!)
  return new XMLSerializer().serializeToString(doc.documentElement!)
}

interface Media { bytes: Uint8Array; ext: string; width: number; height: number; id: number }

function readImage(bytes: Uint8Array, source: string, id: number): Media {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let width = 0, height = 0, ext = ''
  if (bytes.length >= 24 && bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
    width = data.getUint32(16); height = data.getUint32(20); ext = 'png'
  } else if (bytes[0] === 255 && bytes[1] === 216) {
    let offset = 2
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 255) break
      const marker = bytes[offset + 1]
      if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker)) {
        height = data.getUint16(offset + 5); width = data.getUint16(offset + 7); ext = 'jpeg'; break
      }
      offset += 2 + data.getUint16(offset + 2)
    }
  }
  if (!width || !height) throw new Error(`图片 ${source} 不是可读取的 PNG/JPEG，请先转换图片格式`)
  return { bytes, ext, width, height, id }
}

function drawing(image: Media, alt: string, drawingId: number): string {
  const scale = Math.min(1, 550 / image.width, 720 / image.height)
  const cx = Math.round(image.width * scale * 9525), cy = Math.round(image.height * scale * 9525)
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${drawingId}" name="图 ${drawingId}" descr="${esc(alt)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${drawingId}" name="image${image.id}.${image.ext}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="image${image.id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
}

function inline(token: Token, media: Map<string, Media>, nextDrawingId: () => number): string {
  let bold = false, italic = false
  return (token.children ?? []).map(child => {
    if (child.type === 'strong_open') { bold = true; return '' }
    if (child.type === 'strong_close') { bold = false; return '' }
    if (child.type === 'em_open') { italic = true; return '' }
    if (child.type === 'em_close') { italic = false; return '' }
    if (child.type === 'word_math') return equation(child.content)
    if (child.type === 'image') return drawing(media.get(child.attrGet('src')!)!, child.content, nextDrawingId())
    if (['softbreak', 'hardbreak'].includes(child.type)) return '<w:r><w:br/></w:r>'
    if (child.type.endsWith('_open') || child.type.endsWith('_close')) return ''
    return r(child.content, (bold ? '<w:b/>' : '') + (italic ? '<w:i/>' : '') + (child.type === 'code_inline' ? '<w:rFonts w:ascii="Consolas"/>' : ''))
  }).join('')
}

function bodyXml(tokens: Token[], media: Map<string, Media>, paper: boolean) {
  const result: string[] = [], lists: { id: number; firstParagraph: boolean }[] = []
  const definitions: { id: number; ordered: boolean; start: number; depth: number }[] = []
  let drawingId = 0
  const textXml = (token: Token) => inline(token, media, () => ++drawingId)
  let quote = false, abstract = false, bodyStarted = false, seenAbstract = false
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    switch (t.type) {
      case 'heading_open': {
        const content = tokens[++i], text = content.content.trim(), level = Number(t.tag.slice(1))
        const isAbstract = /^(?:摘\s*要|abstract)$/i.test(text)
        const pageBreak = paper && seenAbstract && !bodyStarted && !isAbstract
        if (pageBreak) bodyStarted = true
        abstract = isAbstract
        seenAbstract ||= isAbstract
        const style = level === 1 && result.length === 0 ? 'Title' : isAbstract ? 'AbstractTitle' : `Heading${Math.min(3, level - 1 || 1)}`
        result.push(p(textXml(content), style, pageBreak ? '<w:pageBreakBefore/>' : ''))
        break
      }
      case 'paragraph_open': {
        const content = tokens[++i]
        const imageOnly = content.children?.every(c => c.type === 'image' || (c.type === 'text' && !c.content.trim()))
        const caption = /^(?:图|表)\s*\d+/.test(content.content)
        let style = imageOnly ? 'Figure' : caption ? (/^表/.test(content.content) ? 'TableCaption' : 'Caption') : abstract ? 'Abstract' : 'Body'
        let extra = quote ? '<w:ind w:left="420"/>' : ''
        const list = lists.at(-1)
        if (list) {
          style = 'List'
          extra += list.firstParagraph
            ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${list.id}"/></w:numPr>`
            : `<w:ind w:left="${420 * lists.length}"/>`
          list.firstParagraph = false
        }
        result.push(p(textXml(content), style, extra))
        break
      }
      case 'word_math_block': {
        const tag = /\\tag\{([^{}]+)\}/.exec(t.content)
        const source = t.content.replace(/\\tag\{[^{}]+\}/g, '').trim()
        result.push(p(equation(source, true) + (tag ? r(`  (${tag[1]})`) : ''), 'Equation'))
        break
      }
      case 'bullet_list_open':
      case 'ordered_list_open': {
        const id = definitions.length + 1
        definitions.push({ id, ordered: t.type === 'ordered_list_open', start: Number(t.attrGet('start') ?? 1), depth: lists.length + 1 })
        lists.push({ id, firstParagraph: true }); break
      }
      case 'bullet_list_close':
      case 'ordered_list_close': lists.pop(); break
      case 'list_item_open': lists[lists.length - 1].firstParagraph = true; break
      case 'blockquote_open': quote = true; break
      case 'blockquote_close': quote = false; break
      case 'fence':
      case 'code_block':
        for (const line of t.content.replace(/\n$/, '').split('\n')) result.push(p(r(line || ' ', '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>'), 'Code'))
        break
      case 'table_open': {
        const rows: string[] = []
        let cells: string[] = [], header = true
        for (++i; i < tokens.length && tokens[i].type !== 'table_close'; i++) {
          const item = tokens[i]
          if (item.type === 'tbody_open') header = false
          if (item.type === 'tr_open') cells = []
          if (item.type === 'inline') cells.push(`<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/><w:vAlign w:val="center"/></w:tcPr>${p(textXml(item), 'Table')}</w:tc>`)
          if (item.type === 'tr_close') rows.push(`<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells.join('')}</w:tr>`)
        }
        const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => `<w:${s} w:val="single" w:sz="4" w:color="D9D9D9"/>`).join('')
        result.push(`<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${borders}</w:tblBorders><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>${rows.join('')}</w:tbl>${p('')}`)
        break
      }
    }
  }
  const numbering = definitions.map(d => `<w:abstractNum w:abstractNumId="${d.id}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="${d.start}"/><w:numFmt w:val="${d.ordered ? 'decimal' : 'bullet'}"/><w:lvlText w:val="${d.ordered ? '（%1）' : '•'}"/><w:pPr><w:ind w:left="${420 * d.depth}" w:hanging="420"/></w:pPr></w:lvl></w:abstractNum>`).join('') + definitions.map(d => `<w:num w:numId="${d.id}"><w:abstractNumId w:val="${d.id}"/></w:num>`).join('')
  return { body: result.join(''), numbering }
}

function styles(paper: boolean): string {
  const style = (id: string, size: number, extra: string, bold = false) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${id}"/><w:basedOn w:val="Normal"/><w:pPr>${extra}</w:pPr><w:rPr>${bold ? '<w:b/><w:rFonts w:eastAsia="黑体"/>' : ''}<w:color w:val="000000"/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`
  return `<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/><w:color w:val="000000"/><w:sz w:val="21"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:widowControl/><w:spacing w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>` +
    style('Title', 32, '<w:keepNext/><w:jc w:val="center"/><w:spacing w:after="180"/>', true) +
    [1, 2, 3].map((n) => style(`Heading${n}`, n === 1 ? 28 : 24, `<w:keepNext/><w:keepLines/><w:outlineLvl w:val="${n - 1}"/><w:spacing w:before="180" w:after="100"/>`, true)).join('') +
    style('Body', 21, `<w:spacing w:after="${paper ? 0 : 100}"/><w:ind w:firstLine="420"/><w:jc w:val="both"/>`) +
    style('AbstractTitle', 28, '<w:keepNext/><w:jc w:val="center"/>', true) +
    style('Abstract', 21, '<w:ind w:firstLine="420"/><w:jc w:val="both"/><w:spacing w:after="0"/>') +
    style('Figure', 21, '<w:keepNext/><w:keepLines/><w:jc w:val="center"/>') +
    style('Caption', 21, '<w:keepLines/><w:jc w:val="center"/>') +
    style('TableCaption', 21, '<w:keepNext/><w:keepLines/><w:jc w:val="center"/>') +
    style('Equation', 21, '<w:keepLines/><w:jc w:val="center"/>') +
    style('Table', 20, '<w:spacing w:line="280" w:lineRule="auto" w:after="0"/>') +
    style('List', 21, '') + style('Code', 18, '<w:spacing w:line="240" w:lineRule="auto" w:after="0"/>') + '</w:styles>'
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

export async function markdownToDocx(markdown: string, options: WordOptions = {}): Promise<Blob> {
  const tokens = md.parse(markdown, {}), media = new Map<string, Media>()
  for (const token of tokens) for (const child of token.children ?? []) {
    if (child.type !== 'image') continue
    const source = child.attrGet('src')!
    if (media.has(source)) continue
    if (!options.resolveImage) throw new Error(`无法读取图片 ${source}，请从工作台导出包含图片的 Word`)
    try { media.set(source, readImage(await options.resolveImage(source), source, media.size + 1)) }
    catch (error) { throw new Error(`图片 ${source} 导出失败：${error instanceof Error ? error.message : String(error)}`) }
  }
  const { body, numbering } = bodyXml(tokens, media, options.kind === 'paper')
  const zip = new JSZip()
  const put = (name: string, data: string | Uint8Array) => zip.file(name, typeof data === 'string' ? xml + data : data, { createFolders: false })
  put('word/document.xml', `<w:document xmlns:w="${W}" xmlns:r="${REL}" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1701" w:bottom="1440" w:left="1701" w:header="851" w:footer="992"/></w:sectPr></w:body></w:document>`)
  put('word/styles.xml', styles(options.kind === 'paper'))
  put('word/settings.xml', `<w:settings xmlns:w="${W}"><w:compat><w:doNotExpandShiftReturn/></w:compat></w:settings>`)
  put('word/numbering.xml', `<w:numbering xmlns:w="${W}">${numbering}</w:numbering>`)
  put('_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="doc" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`)
  put('word/_rels/document.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${['styles', 'numbering', 'settings'].map(name => `<Relationship Id="${name}" Type="${REL}/${name}" Target="${name}.xml"/>`).join('')}${[...media.values()].map(m => `<Relationship Id="image${m.id}" Type="${REL}/image" Target="media/image${m.id}.${m.ext}"/>`).join('')}</Relationships>`)
  put('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>${['document', 'styles', 'numbering', 'settings'].map(name => `<Override PartName="/word/${name}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${name === 'document' ? 'document.main' : name}+xml"/>`).join('')}</Types>`)
  for (const image of media.values()) put(`word/media/image${image.id}.${image.ext}`, image.bytes)
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', compression: 'DEFLATE' })
}
