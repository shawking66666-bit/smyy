import DOMPurify from 'dompurify'
import { caseDocumentBody, renderCaseHtmlMath } from './documentMath'
import mathCss from '@/styles/caseDocumentMath'

const legacyDocumentClasses = new Set([
  'wrap', 'kicker', 'chips', 'kpis', 'kpi', 'k', 'v', 'd', 'cards3', 'ch', 'chh', 'no', 'fc', 'tn',
  'fx', 'formula', 'tp', 'wn', 'gd', 'c3', 'chk', 'n', 'toc', 'contents', 'catalog', 'mulu',
  'cn', 'tt', 'fn', 'c', 's', 'dim', 'out',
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
  const removeLegacyNav = links.length === 3 && ['实训指导书', '复现页', '动画总览'].every(
    label => links.some(link => link.matches('a[href]') && link.textContent?.trim() === label),
  )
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
      const classes = Array.from(element.classList)
        .filter(name => legacyDocumentClasses.has(name))
        .map(name => 'case-legacy-' + name)
      if (element.classList.contains('case-doc-text')) classes.push('case-doc-text')
      element.setAttribute('class', classes.join(' '))
    }
    renderCaseHtmlMath(body, true)
  }

  if (guide) removeInlineOutline(body)
  for (const image of body.querySelectorAll('img')) {
    if (!image.hasAttribute('loading')) image.setAttribute('loading', 'lazy')
    if (!image.hasAttribute('decoding')) image.setAttribute('decoding', 'async')
  }
  for (const codeBlock of body.querySelectorAll('pre')) {
    const figure = codeBlock.parentElement
    const isCodeFigure = figure?.tagName === 'FIGURE'
    const caption = isCodeFigure ? figure.querySelector(':scope > figcaption')?.textContent?.trim() : ''
    if (isCodeFigure) figure.classList.add('case-document-code-figure')
    codeBlock.tabIndex = 0
    codeBlock.setAttribute('role', 'region')
    codeBlock.setAttribute('aria-label', caption || '预格式化文本')
  }
  for (const table of body.querySelectorAll('table')) {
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
