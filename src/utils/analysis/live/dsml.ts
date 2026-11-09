const TOKENS = /(`+)|<\s*(\/?)\s*[|｜]\s*DSML\s*[|｜]\s*(function_calls|tool_calls|invoke|parameter)\b[^>\n]*(?:>|$)/gi

/** 只识别 DSML 边界，工具参数可以跨行，最外层结束后恢复显示。 */
export class DsmlFilter {
  private tag = ''
  private ticks = 0

  get active(): boolean { return !!this.tag }

  ranges(text: string, markdown = true): Array<[number, number]> {
    const ranges: Array<[number, number]> = []
    let start = 0
    for (const token of text.matchAll(TOKENS)) {
      const [mark, ticks, closing, name] = token
      const at = token.index!
      const end = at + mark.length
      if (ticks) {
        if (markdown && !this.active) {
          if (!this.ticks) this.ticks = ticks.length
          else if (this.ticks === ticks.length) this.ticks = 0
        }
      } else if (this.active) {
        if (closing && name.toLowerCase() === this.tag) {
          ranges.push([start, end])
          this.tag = ''
        }
      } else if (!this.ticks) {
        if (closing) ranges.push([at, end])
        else {
          start = at
          this.tag = name.toLowerCase()
        }
      }
    }
    if (this.active) ranges.push([start, text.length])
    return ranges
  }
}

/** 已保存的气泡只有渲染后的 HTML，用 DOM 范围删除协议以保留相邻正文的格式。 */
export function cleanDsmlSnapshot(host: HTMLElement): void {
  for (const answer of host.querySelectorAll<HTMLElement>('.msg.ai .lv-answer')) {
    if (!/DSML/i.test(answer.textContent ?? '')) continue
    const nodes: Array<{ node: Text; start: number; end: number }> = []
    const walker = answer.ownerDocument.createTreeWalker(answer, NodeFilter.SHOW_TEXT)
    let source = ''
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      if (!node.length) continue
      const start = source.length
      source += node.parentElement?.closest('code, pre') ? ' '.repeat(node.length) : node.data
      nodes.push({ node, start, end: source.length })
    }
    const ranges = new DsmlFilter().ranges(source, false)
    if (!ranges.length) continue
    for (const [start, end] of ranges.reverse()) {
      const first = nodes.find(part => part.end > start)!
      const last = nodes.find(part => part.end >= end)!
      const range = answer.ownerDocument.createRange()
      range.setStart(first.node, start - first.start)
      range.setEnd(last.node, end - last.start)
      range.deleteContents()
    }
    for (const paragraph of answer.querySelectorAll('p:empty')) paragraph.remove()
    if (!answer.textContent?.trim()) answer.remove()
  }
}
