// @ts-nocheck
import { outsourcedCaseApi } from '@/api/outsourcedCases'

const BATCH_SIZE = 10
const PEEK = 96

/** Keeps only the current carousel neighbourhood in the DOM and fetches pinned cards in batches. */
export function createPagedCarousel({ toProblem, cardHTML, loadCovers, isHome, onState, onCards }) {
  let total = 0, index = 0, step = 312, per = 3, moving = false, ready = false
  let disposed = false
  let initFailed = false
  let initializing = false
  let timer = null
  let listenerAbort = null
  const pages = new Map()
  const pending = new Map()
  const controllers = new Map()
  const nodes = new Map()

  const wrap = value => total ? (value % total + total) % total : 0
  // The viewport includes partial cards on both sides. A short catalogue must
  // use its actual cards, otherwise loop buffers repeat a case in plain sight.
  const loops = () => total > per + 2
  const maxIndex = () => loops() ? total - 1 : Math.max(0, total - per)
  const navigationIndex = value => {
    const count = maxIndex() + 1
    return (value % count + count) % count
  }
  const pageOf = value => Math.floor(wrap(value) / BATCH_SIZE) + 1
  const cardAt = value => pages.get(pageOf(value))?.[wrap(value) % BATCH_SIZE] || null
  const view = () => document.getElementById('car-view')
  const track = () => document.getElementById('car-track')

  async function loadPage(page) {
    if (disposed) return
    if (pages.has(page)) return
    if (pending.has(page)) return pending.get(page)
    const controller = new AbortController()
    controllers.set(page, controller)
    const job = outsourcedCaseApi.featuredPage(page, BATCH_SIZE, controller.signal).then(response => {
      if (disposed) return
      const nextTotal = Number(response.total) || 0
      if (total && nextTotal !== total) {
        pages.clear()
        nodes.clear()
        index = nextTotal ? Math.min(index, nextTotal - 1) : 0
      }
      total = nextTotal
      onCards(response.items)
      pages.delete(page)
      pages.set(page, response.items.map(toProblem))
      while (pages.size > 4) pages.delete(pages.keys().next().value)
    }).finally(() => { pending.delete(page); controllers.delete(page) })
    pending.set(page, job)
    return job
  }

  function measure() {
    const tr = track(), viewport = view()
    if (!viewport) return
    const first = tr?.firstElementChild
    const gap = tr ? parseFloat(getComputedStyle(tr).columnGap) || 16 : 16
    if (first) step = first.offsetWidth + gap
    per = Math.max(1, Math.floor((viewport.clientWidth + gap - PEEK) / step))
    index = Math.min(index, maxIndex())
    onState(index, maxIndex(), per, step)
  }

  async function ensureAround(position) {
    if (!total) return
    const needed = new Set()
    for (let offset = -2; offset <= per + 2; offset++) needed.add(pageOf(position + offset))
    await Promise.all([...needed].map(loadPage))
  }

  function nodeFor(position) {
    const problem = cardAt(position)
    if (!problem) return null
    const key = wrap(position)
    let node = nodes.get(key)
    if (!node) {
      const template = document.createElement('template')
      template.innerHTML = cardHTML(problem, true)
      node = template.content.firstElementChild
    }
    if (!node) return null
    nodes.delete(key)
    nodes.set(key, node)
    while (nodes.size > 30) nodes.delete(nodes.keys().next().value)
    return node
  }

  function renderDots() {
    const dots = document.getElementById('car-dots')
    if (!dots) return
    if (total > 12) {
      dots.innerHTML = '<span class="car-position">' + (index + 1) + ' / ' + total + '</span>'
    } else {
      dots.innerHTML = Array.from({ length: total > per ? maxIndex() + 1 : 0 }, (_, i) =>
        '<i class="' + (i === index ? 'on' : '') + '" onclick="carGo(' + i + ')"></i>').join('')
    }
    for (const id of ['car-prev', 'car-next']) {
      const button = document.getElementById(id)
      if (button) button.disabled = total <= per
    }
  }

  function render() {
    if (disposed) return
    const tr = track(), box = document.querySelector('.hero-reco')
    if (!tr) return
    if (box) box.style.display = total ? '' : 'none'
    if (!total) { tr.replaceChildren(); renderDots(); return }
    index = wrap(index)
    // 首次加载时容器可能仍隐藏；先显示并测量真实卡片，再计算视口所需数量。
    if (!tr.firstElementChild) {
      const first = nodeFor(index)
      if (first) tr.replaceChildren(first)
    }
    measure()
    const positions = !loops()
      ? Array.from({ length: total }, (_, i) => i)
      : Array.from({ length: per + 5 }, (_, i) => index + i - 2)
    const used = new Set()
    const children = []
    for (const position of positions) {
      const key = wrap(position)
      const node = nodeFor(position)
      if (!node) continue
      if (used.has(key)) {
        children.push(node.cloneNode(true))
      } else {
        used.add(key)
        children.push(node)
      }
    }
    tr.replaceChildren(...children)
    const focus = loops() ? 2 : index
    const base = loops() ? -2 * step + PEEK : -index * step
    tr.style.transition = 'none'
    tr.style.transform = 'translateX(' + base + 'px)'
    for (let i = 0; i < tr.children.length; i++) {
      const depth = Math.max(0, Math.min(1, Math.abs(i - focus)))
      tr.children[i].style.setProperty('--carousel-depth', depth)
      tr.children[i].style.setProperty('--carousel-shift', Math.max(-1, Math.min(1, i - focus)))
    }
    loadCovers(tr, focus, per)
    tr.offsetHeight
    tr.style.removeProperty('transition')
    renderDots()
  }

  function prefetch() {
    if (!total || total <= per) return
    const nextPage = pageOf(index + per + 3)
    void loadPage(nextPage).catch(() => undefined)
  }

  async function go(target) {
    if (disposed || !ready || moving || total <= per) return
    stop()
    const next = navigationIndex(target)
    if (next === index) { start(); return }
    moving = true
    try {
      try {
        await ensureAround(next)
      } catch {
        return
      }
      const tr = track()
      if (!tr) return
      const direction = loops()
        ? next === wrap(index + 1) ? 1 : next === wrap(index - 1) ? -1 : 0
        : next - index
      if (direction) {
        const destination = loops() ? -2 * step + PEEK - direction * step : -next * step
        await new Promise(resolve => {
          const done = () => { tr.removeEventListener('transitionend', done); resolve() }
          tr.addEventListener('transitionend', done, { once: true })
          tr.style.transform = 'translateX(' + destination + 'px)'
          setTimeout(done, 650)
        })
      }
      index = next
      render()
      prefetch()
    } finally {
      moving = false
      start()
    }
  }

  function start() {
    stop()
    if (disposed || !isHome()) return
    if (initFailed) {
      void init()
      return
    }
    if (!ready || total <= per || document.querySelector('.member-payment-confirm')) return
    const hoverRegion = document.querySelector('.hero-reco') || view()
    if (hoverRegion?.matches(':hover')) return
    timer = setInterval(() => {
      const viewport = view()
      if (!viewport || document.hidden || hoverRegion?.matches(':hover')) return
      const rect = viewport.getBoundingClientRect()
      if (rect.bottom < 0 || rect.top > window.innerHeight) return
      void go(index + 1)
    }, 3800)
  }

  function stop() { if (timer) clearInterval(timer); timer = null }

  async function init() {
    if (disposed || initializing) return
    initializing = true
    initFailed = false
    pages.clear(); pending.clear(); nodes.clear(); total = 0; index = 0; ready = false
    try {
      await loadPage(1)
      measure()
      await ensureAround(index)
      ready = true
      render()
      prefetch()
      start()
    } catch {
      initFailed = true
      ready = false
      total = 0
      render()
    } finally {
      initializing = false
    }
  }

  function install() {
    if (disposed) return
    const viewport = view()
    if (!viewport) return
    listenerAbort?.abort()
    listenerAbort = new AbortController()
    const { signal } = listenerAbort
    let startX = null
    const hoverRegion = document.querySelector('.hero-reco') || viewport
    hoverRegion.addEventListener('mouseenter', stop, { signal })
    hoverRegion.addEventListener('mouseleave', start, { signal })
    viewport.addEventListener('pointerdown', event => {
      if (!event.isPrimary) return
      startX = event.clientX
      stop()
    }, { signal })
    viewport.addEventListener('pointerup', event => {
      if (startX !== null && Math.abs(event.clientX - startX) > 40) {
        void go(index + (event.clientX < startX ? 1 : -1))
      }
      startX = null
      start()
    }, { signal })
    window.addEventListener('resize', () => {
      if (disposed) return
      measure()
      void ensureAround(index).then(render).catch(() => undefined)
      start()
    }, { signal })
  }

  function destroy() {
    disposed = true
    stop()
    listenerAbort?.abort()
    listenerAbort = null
    controllers.forEach(controller => controller.abort())
    controllers.clear()
    pages.clear()
    nodes.clear()
  }

  return {
    init,
    retryIfFailed: () => (!disposed && initFailed && !initializing ? init() : undefined),
    install,
    render,
    measure,
    go,
    move: direction => go(index + direction),
    start,
    stop,
    destroy,
  }
}
