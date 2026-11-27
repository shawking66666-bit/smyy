import type JSZip from 'jszip'

export function savedRelativePath(from: string, reference: string): string | null {
  if (/^(?:[a-z]+:|\/\/|#)/i.test(reference)) return null
  const parts = reference.startsWith('/') ? [] : from.split('/').slice(0, -1)
  let decoded: string
  try { decoded = decodeURI(reference.split(/[?#]/)[0]) } catch { return null }
  for (const part of decoded.split('/')) {
    if (part === '..') { if (!parts.length) return null; parts.pop() }
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

export function savedMime(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  return ({ html: 'text/html', htm: 'text/html', js: 'text/javascript', mjs: 'text/javascript',
    css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
    woff: 'font/woff', woff2: 'font/woff2', mp4: 'video/mp4', pdf: 'application/pdf' } as Record<string, string>)[ext] || 'application/octet-stream'
}

function textDataUrl(text: string, mime: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return `data:${mime};base64,${btoa(binary)}`
}

/** data URL 可被不带 allow-same-origin 的 iframe 读取，避免本地 blob fetch 的跨源失败。 */
export async function savedHtmlDocument(zip: JSZip, entry: string, signal?: AbortSignal): Promise<string> {
  const urls = new Map<string, string>()
  const visiting = new Set<string>()
  async function resource(path: string): Promise<string> {
    signal?.throwIfAborted()
    if (urls.has(path)) return urls.get(path)!
    const file = zip.file(path)
    if (!file) throw new Error(`成果包缺少资源 ${path}`)
    const mime = savedMime(path)
    let url: string
    if (/\.(?:css|m?js)$/i.test(path) && !visiting.has(path)) {
      visiting.add(path)
      url = textDataUrl(await rewrite(await file.async('string'), path), mime)
      visiting.delete(path)
    } else url = `data:${mime};base64,${await file.async('base64')}`
    urls.set(path, url)
    return url
  }
  async function rewrite(text: string, path: string): Promise<string> {
    const matches = [...text.matchAll(/(["'])([^"'\r\n<>]+)\1|url\(\s*([^\s)'"<>]+)\s*\)/g)]
    const edits: { start: number; end: number; value: string }[] = []
    for (const match of matches) {
      const ref = match[2] ?? match[3]
      const resolved = savedRelativePath(path, ref)
      if (!resolved || !zip.file(resolved) || resolved === entry) continue
      const url = await resource(resolved)
      edits.push({ start: match.index!, end: match.index! + match[0].length,
        value: match[2] ? match[1] + url + match[1] : `url("${url}")` })
    }
    for (const edit of edits.reverse()) text = text.slice(0, edit.start) + edit.value + text.slice(edit.end)
    return text
  }
  const main = zip.file(entry)
  if (!main) throw new Error('成果包内找不到 HTML 主文件')
  const page = await main.async('string')
  const document = new DOMParser().parseFromString(page, 'text/html')
  for (const element of document.querySelectorAll('script[src],link[rel="stylesheet"][href]')) {
    const ref = element.getAttribute('src') ?? element.getAttribute('href')!
    const path = savedRelativePath(entry, ref)
    if (path && !zip.file(path)) throw new Error(`成果包缺少 ${ref}，请更新成果重新保存`)
  }
  let html = await rewrite(page, entry)
  // 动态拼接的 fetch 路径仍按 HTML 原目录查找归档文件，不访问主站的同名路由。
  for (const path of Object.keys(zip.files)) if (!zip.files[path].dir && path !== entry) await resource(path)
  const bootstrap = `<script>(()=>{const files=${JSON.stringify(Object.fromEntries(urls)).replace(/</g, '\\u003c')};const root=${JSON.stringify(entry)};const original=window.fetch;window.fetch=(input,options)=>{const value=typeof input==='string'?input:input instanceof URL?input.href:input.url;if(!/^[a-z]+:|^\\/\\//i.test(value)){const parts=value.startsWith('/')?[]:root.split('/').slice(0,-1);for(const p of value.split(/[?#]/)[0].split('/')){if(p==='..')parts.pop();else if(p&&p!=='.')parts.push(p)}const file=files[decodeURI(parts.join('/'))];if(file)return original(file,options);return Promise.reject(new Error('成果包缺少本地资源 '+value))}return original(input,options)}})();<\/script>`
  html = /<head(?:\s[^>]*)?>/i.test(html) ? html.replace(/<head(?:\s[^>]*)?>/i, match => match + bootstrap) : bootstrap + html
  signal?.throwIfAborted()
  return html
}

export async function savedWordBody(blob: Blob): Promise<string> {
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(blob)
  const xml = await zip.file('word/document.xml')?.async('string')
  if (!xml) throw new Error('Word 文件缺少正文')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const article = document.createElement('article')
  const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  for (const paragraph of Array.from(doc.getElementsByTagNameNS(ns, 'p'))) {
    const p = document.createElement('p')
    p.textContent = Array.from(paragraph.getElementsByTagNameNS(ns, 't'), node => node.textContent).join('')
    if (p.textContent) article.append(p)
  }
  return article.innerHTML
}
