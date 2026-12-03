function previousVisibleSibling(el: Element): HTMLElement | null {
  let prev = el.previousElementSibling as HTMLElement | null
  while (prev) {
    if (!prev.hidden && typeof prev.getBoundingClientRect === 'function') {
      const style = typeof getComputedStyle === 'function' ? getComputedStyle(prev) : null
      if (!style || style.display !== 'none') return prev
    }
    prev = prev.previousElementSibling as HTMLElement | null
  }
  return null
}

/**
 * Compute the document scrollY where a sticky in-page sub-nav bar reaches its
 * sticky `top` offset. Uses the previous visible sibling (or parent top) instead
 * of the sticky element's own rect, which stops moving once stuck.
 */
export function stickyNavScrollTop(
  navEl: HTMLElement | null | undefined,
  anchorEl?: HTMLElement | null,
): number | null {
  if (!navEl) return null
  const getStyle = typeof getComputedStyle === 'function' ? getComputedStyle : null
  const navStyle = getStyle ? getStyle(navEl) : null
  const stickyTop = parseFloat(navStyle?.top ?? '0') || 0
  const navMarginTop = parseFloat(navStyle?.marginTop ?? '0') || 0

  const prev = anchorEl ?? previousVisibleSibling(navEl)
  if (prev) {
    const prevStyle = getStyle ? getStyle(prev) : null
    const prevMarginBottom = parseFloat(prevStyle?.marginBottom ?? '0') || 0
    const gap = Math.max(prevMarginBottom, navMarginTop)
    const prevBottom = prev.getBoundingClientRect().bottom + window.scrollY
    return Math.max(0, Math.round(prevBottom + gap - stickyTop))
  }

  const parent = navEl.parentElement
  if (parent && typeof parent.getBoundingClientRect === 'function') {
    const parentStyle = getStyle ? getStyle(parent) : null
    const parentPadTop = parseFloat(parentStyle?.paddingTop ?? '0') || 0
    const parentTop = parent.getBoundingClientRect().top + window.scrollY
    return Math.max(0, Math.round(parentTop + parentPadTop + navMarginTop - stickyTop))
  }

  return null
}

/**
 * Preserve scroll position when switching tabs on an in-page sub-nav bar:
 * - Never pull the page back to top: 0.
 * - If scrollY <= stickyY, do nothing.
 * - If scrollY > stickyY (scrolled deep into content), align instantly to stickyY
 *   so the sub-nav stays stationary and the new tab content starts right below it.
 */
export function preserveStickyNavScroll(
  navEl: HTMLElement | null | undefined,
  anchorEl?: HTMLElement | null,
): boolean {
  const stickyY = stickyNavScrollTop(navEl, anchorEl)
  if (stickyY === null || window.scrollY <= stickyY) return false
  window.scrollTo({ top: stickyY, behavior: 'instant' })
  return true
}
