import { nextTick } from 'vue'
import type { Router } from 'vue-router'
import { hasSiteMotion } from '@/utils/siteMotion'

interface PageTransition {
  ready: Promise<void>
  finished: Promise<void>
  skipTransition(): void
}

/** 在路由提交前截取旧页面，提交和 Vue 更新完成后再截取新页面。 */
export function installPageMotion(router: Router): void {
  let active: PageTransition | undefined
  const pageDocument = document as Document & { startViewTransition?: (update: () => Promise<void>) => PageTransition }
  const startTransition = pageDocument.startViewTransition?.bind(pageDocument)
  router.afterEach(async (to, from, failure) => {
    if (failure || to.path === from.path) return
    const deadline = performance.now() + 1500
    while (performance.now() < deadline) {
      await nextTick()
      if (router.currentRoute.value.fullPath !== to.fullPath) return
      const heading = document.querySelector<HTMLElement>(
        '.view.on h1, .member-page h1, .team-page h1, .admin-page h1, .case-admin h1, .app-body h1, .mine h1',
      )
      if (!heading) {
        await new Promise<void>(resolve => window.setTimeout(resolve, 16))
        continue
      }
      heading.tabIndex = -1
      heading.focus({ preventScroll: true })
      if (document.activeElement === heading) return
      await new Promise<void>(resolve => window.setTimeout(resolve, 16))
    }
  })
  router.beforeResolve((to, from) => {
    if (!from.matched.length || to.path === from.path || !startTransition || hasSiteMotion()
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    active?.skipTransition()
    return new Promise<void>(continueNavigation => {
      const committed = new Promise<void>(resolve => {
        const remove = router.afterEach(() => { remove(); resolve() })
      })
      const transition = startTransition(async () => {
        continueNavigation()
        await committed
        await nextTick()
      })
      active = transition
      void transition.ready.catch(() => undefined)
      void transition.finished.catch(() => undefined).then(() => {
        if (active !== transition) return
        active = undefined
      })
    })
  })
}
