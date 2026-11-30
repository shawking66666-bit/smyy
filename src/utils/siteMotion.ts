interface SiteTransition {
  ready: Promise<void>
  updateCallbackDone: Promise<void>
  finished: Promise<void>
  skipTransition(): void
}

let active: SiteTransition | undefined

export function hasSiteMotion(): boolean { return !!active }

/** 在真实 DOM 更新处截取快照，避免原型先切页面、路由随后又播放一次过渡。 */
export function transitionSiteContent(target: HTMLElement | null, update: () => void, destination?: HTMLElement | null): Promise<void> {
  const page = document as Document & { startViewTransition?: (update: () => void) => SiteTransition }
  const focused = document.activeElement as HTMLElement | null
  const action = target?.contains(focused) ? focused?.getAttribute('onclick') : null
  const commit = () => {
    update()
    if (destination?.getClientRects().length) {
      destination.tabIndex = -1
      destination.focus({ preventScroll: true })
    } else if (action && !focused?.isConnected) {
      Array.from(target!.querySelectorAll<HTMLElement>('[onclick]'))
        .find(element => element.getAttribute('onclick') === action)?.focus({ preventScroll: true })
    }
  }
  if (active) {
    active.skipTransition()
    return active.updateCallbackDone.then(commit)
  }
  if (!target?.getClientRects().length || !page.startViewTransition
    || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    commit()
    return Promise.resolve()
  }
  const name = destination ? 'case-title' : 'site-content'
  target.style.setProperty('view-transition-name', name)
  destination?.style.setProperty('view-transition-name', name)
  document.documentElement.dataset.siteMotion = name
  const transition = page.startViewTransition(commit)
  active = transition
  void transition.ready.catch(() => undefined)
  void transition.finished.catch(() => undefined).then(() => {
    target.style.removeProperty('view-transition-name')
    destination?.style.removeProperty('view-transition-name')
    delete document.documentElement.dataset.siteMotion
    active = undefined
  })
  return transition.updateCallbackDone
}

export function transitionCaseDetail(id: string, update: () => void): Promise<void> {
  const cards = Array.from(document.querySelectorAll<HTMLElement>('#view-home.on [data-pay-case]'))
    .filter(card => card.dataset.payCase === id && card.getClientRects().length)
  const card = cards.find(item => item === document.activeElement) || cards[0]
  return transitionSiteContent(card?.querySelector<HTMLElement>('h3, h4') || null, update, document.getElementById('d-title'))
}
