import temml from 'temml'
import { documentMarkdown as md } from './documentMarkdown'

interface PreviewImage { url?: string; error?: string }
interface PreviewEnvironment { images: Map<string, PreviewImage> }
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

md.renderer.rules.word_math = (tokens, index) => renderMath(tokens[index].content, false)
md.renderer.rules.table_open = () => '<div class="art-document-table" role="region" aria-label="文档表格 可横向滚动" tabindex="0"><table>\n'
md.renderer.rules.table_close = () => '</table></div>\n'
md.renderer.rules.word_math_block = (tokens, index) => `<div class="art-math" role="region" aria-label="数学公式" tabindex="0">${renderMath(tokens[index].content, true)}</div>`
md.renderer.rules.image = (tokens, index, _options, environment: PreviewEnvironment) => {
  const token = tokens[index], image = environment.images.get(token.attrGet('src')!)!
  return image.url
    ? `<img class="art-pv-img" src="${escape(image.url)}" alt="${escape(token.content)}" loading="lazy" decoding="async">`
    : `<span class="art-pv-note">图片无法读取：${escape(token.attrGet('src')!)} · ${escape(image.error!)}</span>`
}

function renderMath(source: string, displayMode: boolean): string {
  try {
    const tag = /\\tag\{([^{}]+)\}/.exec(source)
    return temml.renderToString(source.replace(/\\tag\{[^{}]+\}/g, ''), { displayMode, throwOnError: true, trust: false, xml: true, annotate: false }) +
      (tag ? `<span class="art-equation-number">(${escape(tag[1])})</span>` : '')
  } catch {
    return `<code class="art-math-error">公式预览失败：${escape(source)}</code>`
  }
}

export async function renderDocumentPreview(content: string, resolveImage: (source: string) => Promise<string>) {
  const tokens = md.parse(content, {}), images = new Map<string, PreviewImage>()
  const urls: string[] = []
  for (const token of tokens) for (const child of token.children ?? []) {
    if (child.type !== 'image') continue
    const source = child.attrGet('src')!
    if (images.has(source)) continue
    try {
      const url = await resolveImage(source)
      images.set(source, { url }); urls.push(url)
    } catch (error) { images.set(source, { error: error instanceof Error ? error.message : String(error) }) }
  }
  return {
    html: `<div class="art-document-view"><article class="art-document">${md.renderer.render(tokens, md.options, { images })}</article></div>`,
    dispose: () => urls.forEach(url => URL.revokeObjectURL(url)),
  }
}
