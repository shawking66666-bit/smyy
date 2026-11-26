/**
 * 手机端覆盖层注入器（案例复现 / 可视化演示）
 *
 * 为什么需要它：这些界面不在主文档里，主站挂的 mobile.scss 摸不到。
 * 一共三种容器，三种注入位置：
 *
 *   ① 案例复现 iframe（public/cases/p3/replay/*.html）
 *      → 注入 embedMobile.scss 到它的 <head>（复现页自己的 .afs 顶栏就在这层）
 *   ② 复现页里的动画：`#afs-stage > .anim-host` 的 **Shadow DOM**
 *      → 注入 deckMobile.scss 到它的 shadowRoot（父文档 / 复现页文档都进不去）
 *   ③ 独立的动画 iframe（public/cases/<题>/animation|anims/*.html）
 *      → 注入 deckMobile.scss 到它的 <head>
 *
 * 边界：
 *   · 同源才可注入（静态资源 / srcdoc / blob 都同源）。跨域时 contentDocument 为
 *     null 或抛异常 —— 一律 catch 掉，绝不影响演示本身能不能跑。
 *   · 两份样式自己都带 @media (max-width:768px) 闸门，桌面端注入等于空跑。
 *   · 幂等：用 style 的 id 标记，重复 load / 反复 mount 只插一次。
 */

import embedCss from './embedMobile.scss?inline'
import deckCss from './deckMobile.scss?inline'

const MARK = 'smyy-embed-mobile'
const DECK_MARK = 'smyy-deck-mobile'

/** 往某个文档的 <head> 里补一层样式（失败静默、按 id 幂等） */
function injectIntoDoc(
  doc: Document | null | undefined,
  css: string,
  id: string,
): void {
  if (!doc || !doc.head) return
  try {
    if (doc.getElementById(id)) return
    const style = doc.createElement('style')
    style.id = id
    style.textContent = css
    doc.head.appendChild(style)
  } catch {
    /* 跨域 / 文档还没就绪：跳过，不影响演示 */
  }
}

/**
 * 把覆盖层样式直接写进 HTML 字符串。
 *
 * 给「要加 sandbox、拿不到 contentDocument」的 iframe 用：沙箱化之后
 * `frame.contentDocument === null`，`injectEmbedMobileCss` / `injectDeckCss`
 * 全都注入不进去 —— 手机端样式会静默消失。在生成 Blob / srcdoc 之前拼进去，
 * 就不依赖同源访问。
 */
export function withMobileCss(html: string, kind: 'embed' | 'deck'): string {
  if (kind === 'deck' && html.includes('whole-problem-v1')) return html
  const css = kind === 'deck' ? deckCss : embedCss
  const id = kind === 'deck' ? DECK_MARK : MARK
  const tag = `<style id="${id}">${css}</style>`
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `${tag}</head>`)
  if (/<head(\s[^>]*)?>/i.test(html)) return html.replace(/<head(\s[^>]*)?>/i, (m) => `${m}${tag}`)
  return `${tag}${html}`
}

/**
 * 把 deck 覆盖层补进复现页里**每一个**动画 Shadow Root。
 * 复现页的 mountAnim 是 `host.attachShadow()` + template 克隆，
 * 外部 CSS 一律不穿透 shadow 边界 —— 只能拿到 shadowRoot 往里塞 <style>。
 */
export function injectShadowDeck(doc: Document | null | undefined): void {
  if (!doc) return
  let hosts: Element[] = []
  try {
    hosts = Array.from(doc.querySelectorAll('.afs-stage .anim-host'))
  } catch {
    return
  }
  for (const host of hosts) {
    try {
      const root = (host as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot
      if (!root || root.querySelector('#' + DECK_MARK)) continue
      const style = doc.createElement('style')
      style.id = DECK_MARK
      style.textContent = deckCss
      root.appendChild(style)
    } catch {
      /* 老浏览器没有 shadowRoot / 已被拆掉：跳过 */
    }
  }
}

/**
 * 盯住 `#afs-stage`：切 tab 时复现页会先 `innerHTML=''` 再重建 shadow host，
 * 旧的 <style> 随 host 一起没了，得重新注入一次。
 */
function watchShadowDeck(doc: Document): void {
  const stage = doc.getElementById('afs-stage')
  if (!stage || stage.dataset.smyyDeckWatch === '1') return
  stage.dataset.smyyDeckWatch = '1'
  try {
    const mo = new MutationObserver(() => injectShadowDeck(doc))
    mo.observe(stage, { childList: true, subtree: true })
  } catch {
    /* 没有 MutationObserver（极老环境）：只靠上面的即时注入 */
  }
}

/** ① 案例复现 iframe：文档层 + 它内部的动画 shadowRoot 一起处理 */
export function injectEmbedMobileCss(frame: HTMLIFrameElement | null | undefined): void {
  if (!frame) return
  try {
    const doc = frame.contentDocument
    if (!doc || !doc.head) return
    injectIntoDoc(doc, embedCss, MARK)
    injectShadowDeck(doc)
    watchShadowDeck(doc)
  } catch {
    /* 跨域 / 还没就绪：跳过 */
  }
}

/** ③ 独立动画 iframe（主站演示 / 外置动画页）：只补 deck 那套 */
export function injectDeckCss(frame: HTMLIFrameElement | null | undefined): void {
  if (!frame) return
  try {
    if (frame.contentDocument?.getElementById('s2-metadata')?.textContent?.includes('whole-problem-v1')) return
    injectIntoDoc(frame.contentDocument, deckCss, DECK_MARK)
  } catch {
    /* 跨域：跳过 */
  }
}

/**
 * 把 deck 覆盖层**直接织进 HTML 字符串**（而不是用上面的 iframe 注入器）。
 *
 * 什么时候必须用这条：
 *   iframe 一旦带了 `sandbox` 且**不含 allow-same-origin**（详情页的分段演示
 *   `.case-animation-frame` 就是 `sandbox="allow-scripts allow-forms allow-downloads"`
 *   + data: URL），它就是一个「不透明源」—— contentDocument 恒为 null，
 *   injectDeckCss / watchDeckFrame 全部静默失效，���面的那份 deckMobile
 *   一份也进不去。改 src 时顺便把 CSS 拼进 HTML，是从外面唯一能生效的做法。
 *
 *   ⚠ 反过来：不要为了让注入器能工作，就去给 data: URL 的 iframe 加
 *     allow-same-origin —— allow-scripts + allow-same-origin 组合下，
 *     框内脚本能改掉自己的 sandbox 属性直接逃出沙箱，这是公认的坑。
 *
 * @param html 原始 HTML（案例托管的演示页全文）
 * @returns 追加了 <style id="smyy-deck-mobile"> 的 HTML；幂等，重复调用只织一次
 */
export function withDeckCss(html: string): string {
  if (!html) return html
  if (html.includes('whole-problem-v1')) return html
  /* 已经织过 / 页面本来就带了同一份：不重复塞 */
  if (html.indexOf(DECK_MARK) >= 0) return html
  const style = '<style id="' + DECK_MARK + '">' + deckCss + '</style>'
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, style + '</head>')
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html([^>]*)>/i, '<html$1><head>' + style + '</head>')
  if (/<body[^>]*>/i.test(html)) return html.replace(/<body([^>]*)>/i, '<body$1>' + style)
  return style + html
}

/** 同上，但织的是复现页那套（暂无调用方，留作对称 API） */
export function withEmbedCss(html: string): string {
  if (!html) return html
  if (html.indexOf(MARK) >= 0) return html
  const style = '<style id="' + MARK + '">' + embedCss + '</style>'
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, style + '</head>')
  return style + html
}

/**
 * 给 iframe 挂一次性 load 监听，之后每次 load 都会补样式。
 * 已经加载完的（src 没变、走缓存）由调用方在设置完 src 后直接再调一次
 * injectEmbedMobileCss / injectDeckCss 兜住。
 *
 * 两个 watch 分开，是为了不把 deck 那套（h1 / .card / .lead 等裸标签与通用类）
 * 误注入到复现页文档里 —— 那会连带把复现页自己的标题、卡片缩小一圈。
 */
export function watchEmbedFrame(frame: HTMLIFrameElement | null | undefined): void {
  if (!frame) return
  if (frame.dataset.smyyEmbedWatch === '1') return
  frame.dataset.smyyEmbedWatch = '1'
  frame.addEventListener('load', () => injectEmbedMobileCss(frame))
}

/** 同上，但只补 deck 覆盖层（独立动画页 iframe 用） */
export function watchDeckFrame(frame: HTMLIFrameElement | null | undefined): void {
  if (!frame) return
  if (frame.dataset.smyyDeckWatch === '1') return
  frame.dataset.smyyDeckWatch = '1'
  frame.addEventListener('load', () => injectDeckCss(frame))
}
