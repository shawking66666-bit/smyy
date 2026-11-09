const TOKENS = /(`+)|<\s*(\/?)\s*[|｜]\s*DSML\s*[|｜]\s*(calls|function_calls|tool_calls|invoke|parameter)\b[^>\n]*(?:>|$)/gim

/** 外层标签只隐藏标记本身，避免缺少闭合标签时吞掉后续正文。 */
export class DsmlFilter {
  private inParameter = false
  private ticks = 0
  formInvocation = false

  get active(): boolean { return this.inParameter }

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
      } else if (!this.ticks) {
        if (!this.active && !closing && name.toLowerCase() === 'invoke' && mark.endsWith('>')
          && /\sname\s*=\s*(["'])(?:ui_form_advanced|ui_gate)\1(?=\s|\/?>)/i.test(mark)) {
          this.formInvocation = true
        }
        if (!this.inParameter) start = at
        this.inParameter = !closing && name.toLowerCase() === 'parameter' && mark.endsWith('>')
        if (!this.inParameter) {
          ranges.push([start, end])
        }
      }
    }
    if (this.active) ranges.push([start, text.length])
    return ranges
  }
}

export function hasDsmlFormInvocation(text: string): boolean {
  const filter = new DsmlFilter()
  filter.ranges(text)
  return filter.formInvocation
}

/** 已保存的气泡只有渲染后的 HTML，用 DOM 范围删除协议以保留相邻正文的格式。 */
export function cleanDsmlSnapshot(host: HTMLElement): void {
  for (const answer of host.querySelectorAll<HTMLElement>('.msg.ai .lv-answer')) {
    if (!/DSML/i.test(answer.textContent ?? '')) continue
    const nodes: Array<{ node: Text; start: number; end: number }> = []
    const walker = answer.ownerDocument.createTreeWalker(answer, NodeFilter.SHOW_TEXT)
    let source = ''
    let previousBlock: Element | null = null
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      if (!node.length) continue
      const block = node.parentElement?.closest('p, li, tr, pre, h3, h4, h5, h6') ?? null
      if (source && block !== previousBlock) source += '\n'
      previousBlock = block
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
