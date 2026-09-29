/**
 * 原型逻辑 ↔ 路由/登录/沙箱 之间的接缝
 *
 * 背景：原型是单页四视图，`go(v)` 直接切 DOM 类名，没有「路由」「登录」
 * 「真沙箱」这三个概念。搬进站点之后它们必须补上，但**不是**去重写原型那套流程，
 * 而是只在少数几处开口子（见 core.ts 里标注 `~迁移改动` 与桥接层的那几个函数）。
 *
 * 为什么用注册表而不是直接 import：
 *   core.ts（原型逻辑）需要问「登录了吗」「切个路由」「这道题有沙箱吗」，
 *   而路由、登录态与沙箱映射又是由 Vue 组件提供的。直接互相 import 会形成
 *   core → router → 视图组件 → core 的循环。这里只留一个可替换的钩子表，
 *   谁提供实现谁注册，依赖方向单向。
 *   钩子未注册时全部放行 / 返回「没有」—— 这样单独跑原型逻辑（脚本、测试）不会卡住。
 */

export interface PrototypeNavHooks {
  /** 当前是否已登录 */
  isLogged: () => boolean
  /** 要求登录：由接入方决定跳哪里，并记下登录后要回到哪个视图 */
  requireLogin: (redirectView: string) => void
  /** 把当前视图同步到 URL（刷新与分享不丢位置） */
  syncRoute: (view: string) => void
  /** 当前这道题在真沙箱里有没有环境 —— 决定「进入沙箱运行」按钮出不出现 */
  sandboxReady?: () => boolean
  /** 把这一问的代码交给真沙箱去跑（跳哪、怎么记交接单，由接入方决定） */
  gotoSandboxRun?: (qn: number) => void
  /** 跳到沙箱的产物浏览页 */
  gotoSandboxArtifacts?: (sandboxId: string) => void
}

/* ==================================================================
   真实分析通道（本轮新增）

   原型那条对话的「分析 → 候选模型」是写死的剧本。这里给它开一个口子：
   接入方注册一个实现，core 在相应步骤优先取**智能体实时生成**的内容，
   取不到（未注册、未登录、跑失败、用户点了跳过）就用原来的剧本。

   为什么和沙箱钩子一样走注册表：core.ts 是生成物，不该 import 业务模块；
   而这条通路要读 token、要发网络请求 —— 都在核心之外。方向仍是单向：
   core → hooks → 业务模块。注册表为空时全部返回「没有」，流程自动回落，
   单跑原型逻辑（脚本 / 测试）不会因为缺依赖而卡住。

   类型用 `import type` 引入 —— 编译期擦除，运行时两边没有依赖关系，
   也就不会形成 core ↔ 业务模块的环。
   ================================================================== */

import type { AnalysisContent, CaseRef } from '@/modules/analysis/flow'
import type { AnalysisPick } from '@/modules/analysis/render'

export interface PrototypeAnalysisHooks {
  /** 这道题该用哪份题面；没有可用题面返回 null（→ 不启用真实通道） */
  resolveCase: (protoId: string, title: string, fromDetail: boolean) => CaseRef | null
  /** 是否具备真实通道（题面 + 登录 + 非 mock） */
  available: (protoId: string, title: string, fromDetail: boolean) => boolean
  /** 发起一次分析（幂等） */
  start: (ref: CaseRef) => void
  /** 用已存在的产物接回结果（刷新后免重跑）；成功返回 true */
  reuse: (ref: CaseRef) => Promise<boolean>
  /** idle | running | done | failed */
  status: () => string
  /** 进度文案（已用时 / 工具调用次数） */
  progressText: () => string
  /** 失败或回落原因 */
  failureText: () => string
  /** 取某一步的内容；未就绪返回 null */
  takeContent: (
    scope: 'global' | 'question',
    qi: number,
    opts: { step?: number; cnAt?: (i: number) => string },
  ) => AnalysisContent | null
  /** 取候选模型卡片；未就绪返回 null */
  takePicks: (qi: number, opts: { step?: number; cnAt?: (i: number) => string }) => AnalysisPick[] | null
  /** picks 卡片上方的来源说明 */
  picksNote: () => string
  /** 代码那一步的说明（分析真实、代码仍内置，要如实写出来） */
  codeNote: () => string
  /** 产物抽屉里的真实分析文档；没有返回空串 */
  liveDoc: (type: string) => string
  /** 用户点「跳过等待」 */
  skip: () => void
  /** 清掉结果，强制重新生成 */
  reset: () => void
}

let analysisHooks: PrototypeAnalysisHooks | null = null

export function setPrototypeAnalysisHooks(hooks: PrototypeAnalysisHooks | null): void {
  analysisHooks = hooks
}

/** 取真实分析通道；没注册返回 null（调用方据此走内置剧本） */
export function getAnalysisHooks(): PrototypeAnalysisHooks | null {
  return analysisHooks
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

/**
 * 这道题的沙箱环境就绪没有。
 * 未注册时返回 false —— 按钮不出现，比出现一个点了没反应的按钮好。
 */
export function sandboxReady(): boolean {
  return navHooks?.sandboxReady?.() ?? false
}

/** 把第 qn 问的代码交给真沙箱；未注册时什么也不做 */
export function gotoSandboxRun(qn: number): void {
  navHooks?.gotoSandboxRun?.(qn)
}

/** 跳到沙箱产物浏览；未注册时什么也不做 */
export function gotoSandboxArtifacts(sandboxId: string): void {
  navHooks?.gotoSandboxArtifacts?.(sandboxId)
}

export const PROTECTED_VIEW_LIST = [...PROTECTED_VIEWS]
