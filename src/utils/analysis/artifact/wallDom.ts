/** 用逻辑身份保留未变卡片，更新和筛选时从原位置平滑衔接。 */
export function updateArtifactWall(box: HTMLElement, html: string): void {
  const template = document.createElement('template')
  template.innerHTML = html
  const previous = new Map([...box.querySelectorAll<HTMLElement>('.art-grid > [data-art-key]')]
    .map(node => [node.dataset.artKey!, { node, rect: node.getBoundingClientRect() }]))
  const focused = document.activeElement instanceof HTMLElement && box.contains(document.activeElement)
    ? document.activeElement.dataset.artFilter : undefined
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const next = [...template.content.querySelectorAll<HTMLElement>('.art-grid > [data-art-key]')]
  const changes: Array<{ node: HTMLElement; rect?: DOMRect; changed: boolean }> = []
  for (let node of next) {
    const old = previous.get(node.dataset.artKey!)
    const changed = !old || node.outerHTML !== old.node.outerHTML
    if (old && !changed) {
      node.replaceWith(old.node)
      node = old.node
    }
    changes.push({ node, rect: old?.rect, changed })
    previous.delete(node.dataset.artKey!)
  }
  const origin = box.getBoundingClientRect()
  box.replaceChildren(template.content)
  if (focused) box.querySelector<HTMLElement>(`[data-art-filter="${focused}"]`)?.focus({ preventScroll: true })
  if (reduced) return
  for (const { node, rect, changed } of changes) {
    const current = node.getBoundingClientRect()
    if (!rect || changed || current.x !== rect.x || current.y !== rect.y) {
      node.animate([
        { opacity: changed ? .35 : 1, transform: rect ? `translate(${rect.x - current.x}px, ${rect.y - current.y}px)` : 'translateY(6px)' },
        { opacity: 1, transform: 'translate(0, 0)' },
      ], { duration: 180, easing: 'ease-out' })
    }
  }
  for (const { node, rect } of previous.values()) {
    const ghost = node.cloneNode(true) as HTMLElement
    ghost.removeAttribute('data-art-key')
    ghost.setAttribute('aria-hidden', 'true')
    ghost.inert = true
    Object.assign(ghost.style, { position: 'absolute', pointerEvents: 'none', margin: '0',
      left: `${rect.x - origin.x}px`, top: `${rect.y - origin.y}px`, width: `${rect.width}px`, height: `${rect.height}px` })
    box.appendChild(ghost)
    ghost.animate([{ opacity: .7 }, { opacity: 0, transform: 'scale(.97)' }],
      { duration: 120, easing: 'ease-in', fill: 'forwards' }).finished.finally(() => ghost.remove())
  }
}
