import type { Router } from 'vue-router'

export function createInviteRegisterUrl(router: Router, code: string): string {
  // 复用路由基路径和浏览器入口，避免后端默认 localhost 地址进入分享链接。
  const { href } = router.resolve({ path: '/login', query: { mode: 'register', invite: code } })
  return new URL(href, window.location.href).href
}
