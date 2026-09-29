/**
 * 原型逻辑 ↔ 路由/登录 之间的接缝
 *
 * 背景：原型是单页四视图，`go(v)` 直接切 DOM 类名，没有「路由」也没有「登录」
 * 这两个概念。搬进站点之后这两件事必须补上，但**不是**去重写原型那套流程，
 * 而是只在 `go()` 这一处开个口子（见 core.ts 里标注 `~迁移改动` 的两行）。
 *
 * 为什么用注册表而不是直接 import：
 *   core.ts（原型逻辑）需要问「登录了吗」「切个路由」，
 *   而路由与登录态又是由 Vue 组件提供的。直接互相 import 会形成
 *   core → router → 视图组件 → core 的循环。这里只留一个可替换的钩子表，
 *   谁提供实现谁注册，依赖方向单向。
 *   钩子未注册时全部放行 —— 这样单独跑原型逻辑（脚本、测试）不会卡住。
 */

export interface PrototypeNavHooks {
  /** 当前是否已登录 */
  isLogged: () => boolean
  /** 要求登录：由接入方决定跳哪里，并记下登录后要回到哪个视图 */
  requireLogin: (redirectView: string) => void
  /** 把当前视图同步到 URL（刷新与分享不丢位置） */
  syncRoute: (view: string) => void
}

/** 需要登录才能进入的视图（其余视图任何人可看） */
const PROTECTED_VIEWS = new Set(['mine', 'work'])

let navHooks: PrototypeNavHooks | null = null

export function setPrototypeNavHooks(hooks: PrototypeNavHooks | null): void {
  navHooks = hooks
}

/**
 * 进入某视图前的闸门。返回 false 表示已拦截（调用方必须中止切换）。
 * 钩子没注册时一律放行。
 */
export function guardView(view: string): boolean {
  if (!navHooks) return true
  if (!PROTECTED_VIEWS.has(view)) return true
  if (navHooks.isLogged()) return true
  navHooks.requireLogin(view)
  return false
}

/** 视图切好后同步 URL；钩子没注册时什么也不做 */
export function syncViewRoute(view: string): void {
  navHooks?.syncRoute(view)
}

export const PROTECTED_VIEW_LIST = [...PROTECTED_VIEWS]
