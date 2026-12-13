import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy, PageViewport, RenderTask, TextLayer } from 'pdfjs-dist'
import { saveAs } from 'file-saver'
import { pdfjsDocumentAssets } from '../../../utils/pdfjsAssets'

const styles = `
  :host{display:block;min-width:0;color:#22484f;font-family:var(--font-sans,'Microsoft YaHei',sans-serif)}
  *{box-sizing:border-box}
  .reader{overflow:hidden;border:1px solid #dce9e9;border-radius:14px;background:#f2f7f8;animation:appear .22s ease}
  .toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:12px 16px;background:#fff;border-bottom:1px solid #e3eded}
  .group{display:flex;align-items:center;gap:5px;min-width:0}
  .tools{margin-left:auto}
  button,a{font:inherit;font-size:13px}
  button,a{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:6px 10px;border:1px solid transparent;border-radius:8px;color:inherit;background:transparent;cursor:pointer;text-decoration:none;white-space:nowrap;transition:background .18s,color .18s,transform .18s,opacity .18s}
  button:hover:not(:disabled),a:hover{background:#edf7f7;color:#087f84;transform:translateY(-1px)}
  button:active:not(:disabled),a:active{transform:scale(.97)}
  button:focus-visible,a:focus-visible{outline:2px solid #14a6ad;outline-offset:2px}
  button:disabled{opacity:.35;cursor:default}
  .download{color:#fff;background:#119ca4;padding-inline:14px}
  .download:hover:not(:disabled){background:#0b858e;color:#fff}
  svg{width:16px;height:16px;flex-shrink:0}
  .total,.zoom{font-size:13px;color:#718d97;font-variant-numeric:tabular-nums;white-space:nowrap}
  .zoom{min-width:42px;text-align:center}
  .divider{height:20px;width:1px;background:#e3eded;margin-inline:4px}
  .viewport{overflow-x:auto;padding:24px;scrollbar-color:#c1dcdc transparent;scrollbar-width:thin}
  :host([contained]) .reader{height:100%;display:flex;flex-direction:column;border:0;border-radius:0}
  :host([contained]) .toolbar{flex-shrink:0;gap:8px;padding:8px 16px}
  :host([contained]) .viewport{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain}
  .pages{display:flex;flex-direction:column;align-items:center;gap:20px;width:max-content;min-width:100%}
  .status{padding:16px;text-align:center;color:#718d97;font-size:14px;animation:appear .2s ease}
  .status[hidden]{display:none}
  .paper{position:relative;margin:0 auto;background:white;box-shadow:0 3px 22px #244a5412;animation:appear .2s ease}
  .page-placeholder{position:absolute;inset:0;display:grid;place-items:center;color:#91a6ad;font-size:13px}
  canvas{display:block;animation:appear .2s ease}
  /* TextLayer layout follows the installed PDF.js viewer CSS (Apache-2.0). */
  .textLayer{position:absolute;inset:0;overflow:clip;line-height:1;text-align:initial;letter-spacing:normal;word-spacing:normal;text-size-adjust:none;forced-color-adjust:none;transform-origin:0 0;--min-font-size:1;--text-scale-factor:calc(var(--total-scale-factor) * var(--min-font-size));--min-font-size-inv:calc(1 / var(--min-font-size))}
  .textLayer :is(span,br){color:transparent;position:absolute;white-space:pre;cursor:text;transform-origin:0 0;user-select:text}
  .textLayer > :not(.markedContent),.textLayer .markedContent span:not(.markedContent){z-index:1;--font-height:0;font-size:calc(var(--text-scale-factor) * var(--font-height));--scale-x:1;--rotate:0deg;transform:rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv))}
  .textLayer .markedContent{display:contents}
  .textLayer ::selection{background:#0da6b044}
  :host(:fullscreen){background:#f2f7f8;padding:16px}
  :host(:fullscreen) .reader{height:100%;display:flex;flex-direction:column}
  :host(:fullscreen) .viewport{overflow:auto;flex:1;min-height:0}
  @keyframes appear{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:translateY(0)}}
  @media(max-width:600px){.toolbar{gap:8px;padding:10px}.toolbar>.group{flex:0 0 100%;width:100%;flex-wrap:wrap}.tools{margin-left:0;justify-content:space-between}.viewport{padding:12px}button,a{padding-inline:7px}.divider{display:none}.zoom-controls{margin-left:0}}
  @media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
`

export function registerCasePdfReader() {
  if (customElements.get('case-pdf-reader')) return

  // 原成果面板通过 innerHTML 切换；custom element 的卸载回调负责释放 worker 和渲染任务。
  class CasePdfReader extends HTMLElement {
    private root = this.attachShadow({ mode: 'open' })
    private loading?: PDFDocumentLoadingTask
    private pdf?: PDFDocumentProxy
    private renderTasks = new Set<RenderTask>()
    private textLayers = new Set<TextLayer>()
    private observer?: ResizeObserver
    private pageObserver?: IntersectionObserver
    private visibilityObserver?: IntersectionObserver
    private zoom = 1
    private revision = 0
    private width = 0
    private loadStarted = false
    private get label() {
      return this.getAttribute('label') || '论文'
    }
    private get allowDownload() {
      return !this.hasAttribute('no-download')
    }

    connectedCallback() {
      const downloadTools = this.allowDownload
        ? `<a target="_blank" rel="noopener noreferrer">新窗口打开</a>
            <button type="button" class="download" data-action="download"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg><span>下载 PDF</span></button>`
        : ''
      this.root.innerHTML = `<style>${styles}</style><section class="reader" aria-label="PDF 阅读器">
        <div class="toolbar" role="toolbar" aria-label="PDF 阅读工具">
          <span class="total">连续阅读</span>
          <span class="divider"></span>
          <div class="group zoom-controls">
            <button type="button" data-action="out" aria-label="缩小" disabled>−</button><span class="zoom">100%</span>
            <button type="button" data-action="in" aria-label="放大" disabled>＋</button>
            <button type="button" data-action="fit" disabled>适应宽度</button>
          </div>
          <div class="group tools"><button type="button" data-action="fullscreen">全屏</button>
            ${downloadTools}
          </div>
        </div><div class="viewport"><div class="status" role="status"></div><div class="pages"></div></div>
      </section>`
      this.loadStarted = false
      const link = this.root.querySelector('a')
      if (link) link.href = this.getAttribute('src')!
      this.addEventListener('fullscreenchange', this.onFullscreenChange)
      this.root.querySelector('.toolbar')!.addEventListener('click', event => {
        const action = (event.target as Element).closest<HTMLButtonElement>('button[data-action]')?.dataset.action
        if (action === 'download') { if (this.allowDownload) void this.download(); return }
        if (action === 'fullscreen') { void this.toggleFullscreen(); return }
        if (!action || !this.pdf) return
        if (action === 'in') this.zoom = Math.min(2.5, this.zoom + .25)
        if (action === 'out') this.zoom = Math.max(.5, this.zoom - .25)
        if (action === 'fit') this.zoom = 1
        void this.renderPages()
      })
      const viewport = this.root.querySelector<HTMLElement>('.viewport')!
      this.observer = new ResizeObserver(() => {
        const width = viewport.clientWidth
        if (width === this.width) return
        this.width = width
        if (width && this.pdf) void this.renderPages()
      })
      this.observer.observe(viewport)
      if (typeof IntersectionObserver !== 'undefined') {
        this.status('滚动到此处后加载' + this.label)
        this.visibilityObserver = new IntersectionObserver(entries => {
          if (entries.some(entry => entry.isIntersecting)) this.startLoad()
        }, { rootMargin: '400px 0px' })
        this.visibilityObserver.observe(this)
      } else {
        this.startLoad()
      }
    }

    private startLoad() {
      if (this.loadStarted || !this.isConnected) return
      this.loadStarted = true
      this.visibilityObserver?.disconnect()
      this.visibilityObserver = undefined
      this.status('正在加载' + this.label)
      void this.load()
    }

    disconnectedCallback() {
      this.visibilityObserver?.disconnect()
      this.visibilityObserver = undefined
      this.loadStarted = false
      this.stopRendering()
      this.observer?.disconnect()
      this.removeEventListener('fullscreenchange', this.onFullscreenChange)
      this.pdf = undefined
      void this.loading?.destroy()
    }

    private async load() {
      try {
        const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
        if (!this.isConnected) return
        GlobalWorkerOptions.workerSrc = new URL('../../../../node_modules/pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).href
        this.loading = getDocument({ url: this.getAttribute('src')!, useSystemFonts: true, ...pdfjsDocumentAssets() })
        this.loading.onPassword = () => {
          this.status(this.allowDownload ? '此 PDF 需要密码 请在新窗口打开或下载后阅读' : '此 PDF 需要密码，暂无法在线预览')
          void this.loading?.destroy()
        }
        this.pdf = await this.loading.promise
        if (!this.isConnected) return
        await this.renderPages()
      } catch {
        if (this.isConnected) this.status(this.allowDownload ? '预览暂时无法加载 可在新窗口打开或下载 PDF' : '预览暂时无法加载，请稍后重试')
      }
    }

    private async renderPages() {
      const pdf = this.pdf!
      this.stopRendering()
      const revision = this.revision
      this.updateControls()
      try {
        const scroller = this.root.querySelector<HTMLElement>('.viewport')!
        const padding = parseFloat(getComputedStyle(scroller).paddingLeft) * 2
        if (scroller.clientWidth <= padding) return
        const width = Math.min(900, scroller.clientWidth - padding) * this.zoom
        const pages = document.createDocumentFragment()
        const previews = new Map<Element, { page: PDFPageProxy; viewport: PageViewport }>()
        for (let number = 1; number <= pdf.numPages; number++) {
          const page = await pdf.getPage(number)
          if (revision !== this.revision) return
          const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width })
          const paper = document.createElement('div')
          paper.className = 'paper'
          paper.dataset.page = String(number)
          paper.setAttribute('role', 'group')
          paper.setAttribute('aria-label', `${this.label}第 ${number} 页`)
          paper.style.width = `${viewport.width}px`
          paper.style.height = `${viewport.height}px`
          paper.innerHTML = `<div class="page-placeholder">第 ${number} 页</div>`
          pages.append(paper)
          previews.set(paper, { page, viewport })
        }
        this.root.querySelector('.pages')!.replaceChildren(pages)
        this.status('')
        // 先预留所有页面的位置，滚动接近时才创建画布，避免长论文一次绘制全部页面。
        this.pageObserver = new IntersectionObserver(entries => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue
            this.pageObserver!.unobserve(entry.target)
            const { page, viewport } = previews.get(entry.target)!
            void this.renderPage(page, viewport, entry.target as HTMLElement, revision)
          }
        }, { rootMargin: '800px 0px' })
        for (const paper of previews.keys()) this.pageObserver.observe(paper)
      } catch {
        if (revision === this.revision) this.status(this.allowDownload ? '预览暂时无法加载 可在新窗口打开或下载 PDF' : '预览暂时无法加载，请稍后重试')
      }
    }

    private async renderPage(page: PDFPageProxy, viewport: PageViewport, paper: HTMLElement, revision: number) {
      let renderTask: RenderTask | undefined
      let textLayer: TextLayer | undefined
      try {
        const canvas = document.createElement('canvas')
        canvas.setAttribute('aria-label', `${this.label}第 ${page.pageNumber} 页`)
        const ratio = Math.min(window.devicePixelRatio || 1, 2)
        canvas.width = Math.ceil(viewport.width * ratio)
        canvas.height = Math.ceil(viewport.height * ratio)
        canvas.style.width = `${viewport.width}px`
        canvas.style.height = `${viewport.height}px`
        renderTask = page.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] })
        this.renderTasks.add(renderTask)
        await renderTask.promise
        if (revision !== this.revision) return
        paper.replaceChildren(canvas)
        const { TextLayer } = await import('pdfjs-dist')
        if (revision !== this.revision) return
        const text = document.createElement('div')
        text.className = 'textLayer'
        text.style.setProperty('--total-scale-factor', String(viewport.scale * page.userUnit))
        paper.append(text)
        textLayer = new TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport })
        this.textLayers.add(textLayer)
        await textLayer.render()
      } catch (error) {
        if (revision !== this.revision || (error as Error).name === 'RenderingCancelledException') return
        paper.innerHTML = this.allowDownload
          ? '<div class="page-placeholder">此页预览失败 可下载 PDF 阅读</div>'
          : '<div class="page-placeholder">此页预览失败</div>'
      } finally {
        if (renderTask) this.renderTasks.delete(renderTask)
        if (textLayer) this.textLayers.delete(textLayer)
      }
    }

    private stopRendering() {
      this.revision++
      this.pageObserver?.disconnect()
      for (const task of this.renderTasks) task.cancel()
      this.renderTasks.clear()
      for (const layer of this.textLayers) layer.cancel()
      this.textLayers.clear()
    }

    private updateControls() {
      this.root.querySelector('.total')!.textContent = `连续阅读 · 共 ${this.pdf!.numPages} 页`
      this.root.querySelector('.zoom')!.textContent = `${Math.round(this.zoom * 100)}%`
      for (const button of this.root.querySelectorAll<HTMLButtonElement>('button')) {
        const action = button.dataset.action
        if (action === 'download' || action === 'fullscreen') continue
        button.disabled = action === 'out' && this.zoom <= .5 || action === 'in' && this.zoom >= 2.5
      }
    }

    private status(message: string) {
      const status = this.root.querySelector<HTMLElement>('.status')!
      status.textContent = message
      status.hidden = !message
    }

    private async toggleFullscreen() {
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else await this.requestFullscreen()
      } catch {
        this.status(this.allowDownload ? `浏览器暂不支持全屏 可在新窗口打开${this.label}` : '浏览器暂不支持全屏')
      }
    }

    private onFullscreenChange = () => {
      this.root.querySelector('[data-action="fullscreen"]')!.textContent = document.fullscreenElement === this ? '退出全屏' : '全屏'
    }

    private async download() {
      const button = this.root.querySelector<HTMLButtonElement>('[data-action="download"]')!
      const label = button.querySelector('span')!
      button.disabled = true
      label.textContent = '下载中'
      try {
        let blob: Blob
        if (this.pdf) blob = new Blob([new Uint8Array(await this.pdf.getData()).buffer], { type: 'application/pdf' })
        else {
          const response = await fetch(this.getAttribute('src')!)
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          blob = await response.blob()
        }
        saveAs(blob, this.getAttribute('file-name') || `${this.label}.pdf`)
      } catch {
        this.status('下载失败 请重试或在新窗口打开 PDF')
      } finally {
        button.disabled = false
        label.textContent = '下载 PDF'
      }
    }
  }

  customElements.define('case-pdf-reader', CasePdfReader)
}
