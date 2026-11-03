import MarkdownIt from 'markdown-it'

export const documentMarkdown = new MarkdownIt({ html: false, breaks: false })
documentMarkdown.inline.ruler.before('escape', 'word_math', (state, silent) => {
  const start = state.pos
  const open = ['\\(', '\\[', '$$', '$'].find(delimiter => state.src.startsWith(delimiter, start)) ?? ''
  if (!open) return false
  const close = open === '\\(' ? '\\)' : open === '\\[' ? '\\]' : open
  const end = state.src.indexOf(close, start + open.length)
  if (end < 0 || state.src.slice(start, end).includes('\n')) return false
  if (open === '$' && (/\s/.test(state.src[start + 1] ?? '') || /\s/.test(state.src[end - 1] ?? '') || /\d/.test(state.src[end + 1] ?? ''))) return false
  if (!silent) {
    const token = state.push('word_math', '', 0)
    token.content = state.src.slice(start + open.length, end)
  }
  state.pos = end + close.length
  return true
})
documentMarkdown.block.ruler.before('fence', 'word_math_block', (state, start, end, silent) => {
  const line = state.src.slice(state.bMarks[start] + state.tShift[start], state.eMarks[start]).trim()
  const open = line.startsWith('$$') ? '$$' : line.startsWith('\\[') ? '\\[' : ''
  if (!open) return false
  const close = open === '$$' ? '$$' : '\\]'
  let content = line.slice(open.length), next = start + 1
  if (content.endsWith(close)) content = content.slice(0, -close.length)
  else {
    let found = false
    for (; next < end; next++) {
      const row = state.src.slice(state.bMarks[next] + state.tShift[next], state.eMarks[next])
      const at = row.indexOf(close)
      if (at >= 0) { content += '\n' + row.slice(0, at); next++; found = true; break }
      content += '\n' + row
    }
    if (!found) throw new Error(`第 ${start + 1} 行数学块缺少 ${close}`)
  }
  if (!silent) {
    const token = state.push('word_math_block', '', 0)
    token.content = content.trim()
    token.map = [start, next]
  }
  state.line = next
  return true
}, { alt: ['paragraph', 'reference', 'blockquote', 'list'] })

