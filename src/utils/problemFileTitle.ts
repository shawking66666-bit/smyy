import { pdfjsDocumentAssets } from './pdfjsAssets'

/** 自动题名仅去除明确的赛事与题号前缀，手动名称不经过这里。 */
export function cleanProblemTitle(title: string): string {
  return title.trim()
    .replace(/^(?:赛题|题目)(?:名称|标题)?\s*[:：]\s*/, '')
    .replace(/^(?:20\d{2}\s*年?\s*)?(?:国赛|(?:高教社杯\s*)?全国(?:大学生)?数学建模竞赛|中国研究生数学建模竞赛|美赛|美国大学生数学建模竞赛)\s*[·•:：\-—]?\s*/i, '')
    .replace(/^(?:20\d{2}\s*年?\s*)?[A-FＡ-Ｆ]\s*题\s*[·•:：、.．\-—]?\s*/i, '')
    .trim()
}

/** 只取题面中明确的标题行，不用题号或正文概括题意。 */
export function problemTitleFromText(text: string): string {
  const lines = text.split(/\r?\n/).map(line => line.replace(/^\s*#{1,6}\s*/, '').trim()).filter(Boolean).slice(0, 30)
  for (const [index, line] of lines.entries()) {
    const match = line.match(/^(?:[A-FＡ-Ｆ]\s*题|(?:赛题|题目)(?:名称|标题)|题名)\s*[:：、.．]?\s*(.*)$/i)
    const named = cleanProblemTitle(line)
    if (!match && (!named || named === line)) continue
    const title = cleanProblemTitle(match ? match[1] || lines[index + 1] || '' : named)
    if (title.length >= 4 && title.length <= 100 && !/^(?:问题|附件|摘要|目录|请|要求|第\s*\d+\s*页)/.test(title)) return title
  }
  return ''
}

export function problemTitleFromInput(input: string): string {
  const heading = input.trim().replace(/^请(?:开始)?(?:解答|分析|求解)\s*/, '').split(/[，,。；;\n]/, 1)[0] || ''
  return problemTitleFromText(heading)
}

export async function problemFileTitle(file: File): Promise<string> {
  try {
    if (/\.(?:txt|md)$/i.test(file.name)) return problemTitleFromText(await file.text())
    if (!/\.pdf$/i.test(file.name)) return ''
    const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
    GlobalWorkerOptions.workerSrc = new URL('../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href
    const loading = getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true, ...pdfjsDocumentAssets() })
    // 加密题面不弹出密码流程，交回原有的分析通道处理。
    loading.onPassword = () => { void loading.destroy() }
    try {
      const pdf = await loading.promise
      const page = await pdf.getPage(1)
      const content = await page.getTextContent()
      let text = ''
      let previousY: number | undefined
      for (const item of content.items) {
        if (!('str' in item)) continue
        const y = item.transform[5]
        if (previousY !== undefined && Math.abs(y - previousY) > 3) text += '\n'
        text += item.str
        if (item.hasEOL) text += '\n'
        previousY = y
      }
      return problemTitleFromText(text)
    } finally {
      await loading.destroy()
    }
  } catch (cause) {
    console.warn('[analysis] 题名预读取失败，沿用文件名并继续上传', cause instanceof Error ? cause.message : String(cause))
    return ''
  }
}
