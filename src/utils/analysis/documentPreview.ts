import { documentMarkdown as md } from './documentMarkdown'
import { mdToHtml } from './live/render'
import { escMathHtml, renderDisplayMathBlock, renderPlainMathInText, renderTexCached } from '@/utils/mathRender'

interface PreviewImage { url?: string; error?: string }
interface PreviewEnvironment { images: Map<string, PreviewImage>; linkDepth?: number }
const escape = escMathHtml

md.renderer.rules.word_math = (tokens, index) => renderMath(tokens[index].content, false)
md.renderer.rules.table_open = () => '<div class="art-document-table" role="region" aria-label="文档表格 可横向滚动" tabindex="0"><table>\n'
md.renderer.rules.table_close = () => '</table></div>\n'
md.renderer.rules.word_math_block = (tokens, index) => renderDisplayMathBlock(tokens[index].content, {
  wrapperClass: 'art-math',
  errorClass: 'art-math-error',
  tag: true,
})
const defaultLinkOpen = md.renderer.rules.link_open ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
const defaultLinkClose = md.renderer.rules.link_close ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
md.renderer.rules.link_open = (tokens, index, options, environment: PreviewEnvironment, self) => {
  if (environment) environment.linkDepth = (environment.linkDepth ?? 0) + 1
  return defaultLinkOpen(tokens, index, options, environment, self)
}
md.renderer.rules.link_close = (tokens, index, options, environment: PreviewEnvironment, self) => {
  if (environment) environment.linkDepth = Math.max(0, (environment.linkDepth ?? 1) - 1)
  return defaultLinkClose(tokens, index, options, environment, self)
}
md.renderer.rules.text = (tokens, index, _options, environment: PreviewEnvironment) => {
  const raw = tokens[index].content
  return (environment?.linkDepth ?? 0) > 0 ? escape(raw) : renderPlainMathInText(raw)
}
md.renderer.rules.image = (tokens, index, _options, environment: PreviewEnvironment) => {
  const token = tokens[index], image = environment.images.get(token.attrGet('src')!)!
  return image.url
    ? `<img class="art-pv-img" src="${escape(image.url)}" alt="${escape(token.content)}" loading="lazy" decoding="async">`
    : `<span class="art-pv-note">图片无法读取：${escape(token.attrGet('src')!)} · ${escape(image.error!)}</span>`
}

function renderMath(source: string, displayMode: boolean): string {
  const rendered = renderTexCached(source, displayMode, { errorClass: 'art-math-error', tag: true })
  return rendered.startsWith('<code class="art-math-error">')
    ? `<code class="art-math-error">公式预览失败：${escape(source)}</code>`
    : rendered
}

export async function renderDocumentPreview(content: string, resolveImage: (source: string) => Promise<string>) {
  let tokens
  try {
    tokens = md.parse(content, {})
  } catch {
    return {
      html: `<div class="art-document-view"><article class="art-document lv-answer">${mdToHtml(content)}</article></div>`,
      dispose: () => {},
    }
  }
  const images = new Map<string, PreviewImage>()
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
    html: `<div class="art-document-view"><article class="art-document">${md.renderer.render(tokens, md.options, { images, linkDepth: 0 })}</article></div>`,
    dispose: () => urls.forEach(url => URL.revokeObjectURL(url)),
  }
}
