import DOMPurify from 'dompurify'
import { caseDocumentBody, renderCaseHtmlMath } from './documentMath'
import mathCss from '@/styles/caseDocumentMath'

const legacyDocumentClasses = new Set([
  'wrap', 'kicker', 'chips', 'kpis', 'kpi', 'k', 'v', 'd', 'cards3', 'ch', 'chh', 'no', 'fc', 'tn',
  'fx', 'formula', 'tp', 'wn', 'gd', 'c3', 'chk', 'n', 'toc', 'contents', 'catalog', 'mulu',
  'cn', 'tt', 'fn', 'c', 's', 'dim', 'out',
])

const dxDocumentClasses = new Set([
  'dx-prompt', 'dx-prompt-head', 'dx-prompt-badge', 'dx-prompt-summary', 'dx-prompt-meta',
  'dx-prompt-toggle', 'when-open', 'when-closed', 'dx-prompt-body', 'dx-prompt-seg',
  'dx-prompt-seg-tag', 'dx-prompt-text',
  'dx-out', 'dx-out-k', 'dx-out-v', 'dx-note', 'dx-sub', 'dx-prep-grid', 'dx-prep-card',
  'dx-prep-card-head', 'dx-prep-tag', 'rp-sec', 'md-table-wrap', 'md-table',
  'prompt-card', 'badge', 'card-title', 'card-sub', 'prompt-body', 'prompt-text',
])

export function caseResultFrameSandbox(source: string, name: string) {
  if (/\.(?:md|markdown|txt)$/i.test(name)) return null
  const document = new DOMParser().parseFromString(source, 'text/html')
  if (document.querySelector(
    'script:not([type]), script[src], script[type=""], script[type="module"], script[type*="javascript" i], ' +
    'script[type*="ecmascript" i], iframe, canvas, [onclick], [onload]',
  )) return 'allow-scripts'
  if (/\.html?$/i.test(name) && document.querySelector('style, link[rel~="stylesheet" i], [style]')) return ''
  return null
}

export function caseDocumentFrameHtml(source: string) {
  const document = new DOMParser().parseFromString(source, 'text/html')
  const legacyNav = document.body.querySelector(':scope > .tb > .nvs')
  const links = legacyNav ? Array.from(legacyNav.children) : []
  const removeLegacyNav = links.length === 3 &&
    ['复现页', '动画总览'].every(label => links.some(link => link.matches('a[href]') && link.textContent?.trim() === label)) &&
    ['实训指导书', '实训教程'].some(label => links.some(link => link.matches('a[href]') && link.textContent?.trim() === label))
  if (removeLegacyNav) legacyNav?.remove()
  const renderedMath = renderCaseHtmlMath(document.body)
  if (renderedMath) {
    const style = document.createElement('style')
    style.textContent = mathCss
    document.head.append(style)
  }
  if (removeLegacyNav || renderedMath) {
    return '<!doctype html>' + document.documentElement.outerHTML
  }
  return source
}

export function caseDocumentFrameUrl(source: string) {
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(caseDocumentFrameHtml(source))
}

export function renderCaseDocument(source: string, name: string, guide = false) {
  const markdown = /\.(?:md|markdown)$/i.test(name)
  const document = new DOMParser().parseFromString(caseDocumentBody(source, name), 'text/html')
  const body = document.body
  if (!markdown) {
    const main = body.querySelector('main, [role="main"]')
    if (main) {
      body.replaceChildren(main)
    } else if (body.querySelector(':scope > .topbar + .wrap')) {
      // Older standalone guides include links to sibling deliverables above the body.
      body.querySelectorAll(':scope > #bar, :scope > .topbar').forEach(node => node.remove())
    }
    const content = DOMPurify.sanitize(body.innerHTML, {
      RETURN_DOM_FRAGMENT: true,
      ALLOW_DATA_ATTR: false,
      FORBID_TAGS: ['style', 'form', 'iframe', 'input', 'button', 'select', 'textarea'],
      FORBID_ATTR: ['style', 'autofocus', 'target'],
    })
    body.replaceChildren(content)
    for (const element of body.querySelectorAll('[class]')) {
      const classes: string[] = []
      const isPromptCard = element.classList.contains('dx-prompt') || element.classList.contains('prompt-card')
      for (const cls of element.classList) {
        if (dxDocumentClasses.has(cls) || cls === 'case-doc-text') classes.push(cls)
        else if (cls === 'open' && isPromptCard) classes.push('open')
        else if (legacyDocumentClasses.has(cls)) classes.push('case-legacy-' + cls)
      }
      if (classes.length) element.setAttribute('class', classes.join(' '))
      else element.removeAttribute('class')
    }
    renderCaseHtmlMath(body, true)
  }

  if (guide) {
    removeInlineOutline(body)
    enhanceGuidePrompts(body)
  }
  for (const image of body.querySelectorAll('img')) {
    if (!image.hasAttribute('loading')) image.setAttribute('loading', 'lazy')
    if (!image.hasAttribute('decoding')) image.setAttribute('decoding', 'async')
  }
  for (const codeBlock of body.querySelectorAll('pre')) {
    if (codeBlock.classList.contains('dx-prompt-text')) continue
    const figure = codeBlock.parentElement
    const isCodeFigure = figure?.tagName === 'FIGURE'
    const caption = isCodeFigure ? figure.querySelector(':scope > figcaption')?.textContent?.trim() : ''
    if (isCodeFigure) figure.classList.add('case-document-code-figure')
    codeBlock.tabIndex = 0
    codeBlock.setAttribute('role', 'region')
    codeBlock.setAttribute('aria-label', caption || '预格式化文本')
  }
  for (const table of body.querySelectorAll('table')) {
    const parent = table.parentElement
    if (parent?.classList.contains('md-table-wrap')) {
      parent.classList.add('case-document-table')
      parent.tabIndex = 0
      parent.setAttribute('role', 'region')
      parent.setAttribute('aria-label', table.caption?.textContent?.trim() || '数据表格')
      continue
    }
    const wrapper = document.createElement('div')
    wrapper.className = 'case-document-table'
    wrapper.tabIndex = 0
    wrapper.setAttribute('role', 'region')
    wrapper.setAttribute('aria-label', table.caption?.textContent?.trim() || '数据表格')
    table.before(wrapper)
    wrapper.append(table)
  }
  return body
}

export interface PromptSegment {
  tag: string
  body: string
}

/**
 * Split raw prompt text by Chinese bracketed section tags such as `【角色】`, `【任务】`, etc.
 */
export function splitPromptSegments(text: string): PromptSegment[] {
  const parts: PromptSegment[] = []
  let currentTag: string | null = null
  let currentLines: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const match = /^【([^】]+)】(.*)$/.exec(line)
    if (match) {
      if (currentTag !== null) {
        parts.push({ tag: currentTag, body: currentLines.join('\n').trim() })
      }
      currentTag = match[1].trim()
      const rest = match[2].trim()
      currentLines = rest ? [rest] : []
    } else {
      currentLines.push(line)
    }
  }
  if (currentTag !== null) {
    parts.push({ tag: currentTag, body: currentLines.join('\n').trim() })
  } else if (text.trim()) {
    parts.push({ tag: '', body: text.trim() })
  }
  return parts
}

/**
 * Upgrade sanitized `.dx-prompt` and `<details class="prompt-card">` blocks into
 * collapsible segmented Prompt cards with segment/character stats and a copy button.
 */
export function enhanceGuidePrompts(body: HTMLElement): void {
  const doc = body.ownerDocument

  // Normalize `<details class="prompt-card">` (from standalone prompt sheets) into `<details class="dx-prompt">`
  for (const details of Array.from(body.querySelectorAll('details.prompt-card'))) {
    const wrapper = doc.createElement('details')
    wrapper.className = 'dx-prompt'
    if (details.hasAttribute('open')) wrapper.setAttribute('open', '')
    const badgeText = details.querySelector('.badge')?.textContent?.trim() || 'Prompt'
    const titleText = details.querySelector('.card-title')?.textContent?.trim() || ''
    const subText = details.querySelector('.card-sub')?.textContent?.trim() || ''
    const summaryText = [titleText, subText].filter(Boolean).join('：') || badgeText
    const rawText = details.querySelector('.prompt-text, pre')?.textContent?.trim() || ''

    const head = doc.createElement('summary')
    head.className = 'dx-prompt-head'
    const badge = doc.createElement('span')
    badge.className = 'dx-prompt-badge'
    badge.textContent = badgeText
    const summary = doc.createElement('span')
    summary.className = 'dx-prompt-summary'
    summary.textContent = summaryText
    head.append(badge, summary)

    const promptBody = doc.createElement('div')
    promptBody.className = 'dx-prompt-body'
    const pre = doc.createElement('pre')
    pre.className = 'dx-prompt-text'
    pre.textContent = rawText
    promptBody.append(pre)

    wrapper.append(head, promptBody)
    details.replaceWith(wrapper)
  }

  for (const rawCard of Array.from(body.querySelectorAll('.dx-prompt'))) {
    const isOpen = rawCard.hasAttribute('open') || rawCard.classList.contains('open')
    const badgeText = rawCard.querySelector('.dx-prompt-badge')?.textContent?.trim() || 'Prompt'
    const summaryText = rawCard.querySelector('.dx-prompt-summary')?.textContent?.trim() || badgeText

    let card = rawCard
    if (card.tagName !== 'DETAILS') {
      const detailsCard = doc.createElement('details')
      detailsCard.className = 'dx-prompt'
      if (card.getAttribute('id')) detailsCard.setAttribute('id', card.getAttribute('id')!)
      detailsCard.append(...Array.from(card.childNodes))
      card.replaceWith(detailsCard)
      card = detailsCard
    }
    card.classList.remove('open')
    if (isOpen) card.setAttribute('open', '')
    else card.removeAttribute('open')

    let promptBody = card.querySelector('.dx-prompt-body')
    if (!promptBody) {
      promptBody = doc.createElement('div')
      promptBody.className = 'dx-prompt-body'
      card.append(promptBody)
    }

    const existingSegs = Array.from(promptBody.querySelectorAll('.dx-prompt-seg'))
    let segments: PromptSegment[] = []
    if (existingSegs.length) {
      segments = existingSegs.map(seg => ({
        tag: seg.querySelector('.dx-prompt-seg-tag')?.textContent?.trim() || '',
        body: seg.querySelector('.dx-prompt-text, pre')?.textContent?.trim() || seg.textContent?.trim() || '',
      })).filter(seg => seg.tag || seg.body)
    } else {
      const rawText = promptBody.querySelector('.dx-prompt-text, pre')?.textContent?.trim()
        || promptBody.textContent?.trim() || ''
      segments = splitPromptSegments(rawText)
      promptBody.replaceChildren()
      for (const seg of segments) {
        const segEl = doc.createElement('div')
        segEl.className = 'dx-prompt-seg'
        if (seg.tag) {
          const tagEl = doc.createElement('span')
          tagEl.className = 'dx-prompt-seg-tag'
          tagEl.textContent = seg.tag
          segEl.append(tagEl)
        }
        const preEl = doc.createElement('pre')
        preEl.className = 'dx-prompt-text'
        preEl.textContent = seg.body
        segEl.append(preEl)
        promptBody.append(segEl)
      }
    }

    const combinedText = segments
      .map(seg => (seg.tag ? `【${seg.tag}】\n${seg.body}` : seg.body))
      .join('\n\n')
    const charCount = combinedText.replace(/\s+/g, '').length
    const segCount = Math.max(segments.length, 1)

    let head = card.querySelector('.dx-prompt-head')
    if (!head || head.tagName !== 'SUMMARY') {
      const summaryHead = doc.createElement('summary')
      summaryHead.className = 'dx-prompt-head'
      if (head) head.replaceWith(summaryHead)
      else card.prepend(summaryHead)
      head = summaryHead
    }

    const badgeEl = doc.createElement('span')
    badgeEl.className = 'dx-prompt-badge'
    badgeEl.textContent = badgeText

    const summaryEl = doc.createElement('span')
    summaryEl.className = 'dx-prompt-summary'
    summaryEl.textContent = summaryText

    const metaEl = doc.createElement('span')
    metaEl.className = 'dx-prompt-meta'
    metaEl.textContent = `${segCount} 段 · ${charCount} 字`

    const copyBtn = doc.createElement('button')
    copyBtn.type = 'button'
    copyBtn.className = 'dx-prompt-copy'
    copyBtn.setAttribute('aria-label', `复制 ${badgeText} 提示词`)
    copyBtn.textContent = '复制'

    const toggleEl = doc.createElement('span')
    toggleEl.className = 'dx-prompt-toggle'
    const closedSpan = doc.createElement('span')
    closedSpan.className = 'when-closed'
    closedSpan.textContent = '展开全文'
    const openSpan = doc.createElement('span')
    openSpan.className = 'when-open'
    openSpan.textContent = '收起'
    toggleEl.append(closedSpan, openSpan)

    head.replaceChildren(badgeEl, summaryEl, metaEl, copyBtn, toggleEl)
  }
}

/**
 * Extract full segmented text from a `.dx-prompt` card for clipboard copying.
 */
export function extractPromptText(card: Element): string {
  const segs = Array.from(card.querySelectorAll('.dx-prompt-seg'))
  if (!segs.length) {
    const raw = card.querySelector('.dx-prompt-text, pre')
    return raw?.textContent?.trim() ?? ''
  }
  return segs.map(seg => {
    const tag = seg.querySelector('.dx-prompt-seg-tag')?.textContent?.trim() ?? ''
    const body = seg.querySelector('.dx-prompt-text, pre')?.textContent?.trim() ?? ''
    if (!tag) return body
    return body ? `【${tag}】\n${body}` : `【${tag}】`
  }).filter(Boolean).join('\n\n')
}

/**
 * Copy a `.dx-prompt` card's prompt text to clipboard and show brief feedback on the copy button.
 */
export function copyPromptCard(card: Element, button?: Element | null): void {
  const text = extractPromptText(card)
  if (!text) return
  const markCopied = () => {
    if (!button) return
    const original = button.textContent || '复制'
    button.classList.add('copied')
    button.textContent = '已复制'
    setTimeout(() => {
      button.classList.remove('copied')
      button.textContent = original
    }, 1400)
  }
  const fallback = () => {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.top = '-9999px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand('copy') } catch { /* ignore */ }
    document.body.removeChild(ta)
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(markCopied).catch(() => {
      fallback()
      markCopied()
    })
  } else {
    fallback()
    markCopied()
  }
}

function removeInlineOutline(body: HTMLElement) {
  body.querySelectorAll('[role="doc-toc"], .case-legacy-toc, .case-legacy-contents, .case-legacy-catalog, .case-legacy-mulu')
    .forEach(node => node.remove())
  for (const heading of body.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    if (!/^(目\s*录|(?:table\s+of\s+)?contents)$/i.test(heading.textContent?.trim() ?? '')) continue
    const outline = heading.nextElementSibling
    if (outline?.matches('ol, ul, nav')) {
      outline.remove()
      heading.remove()
    }
  }
}
